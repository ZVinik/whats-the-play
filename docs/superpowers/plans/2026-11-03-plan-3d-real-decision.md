# Plan 3d: "Real decision" signal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every pinned turn a predicted 1-to-5 grade from its graph, so turns with no decision are dropped and the rest reach the user's review best first; plus the counter-target fallback and "either is reasonable" for near-identical choices.

**Architecture:** A new pipeline module, `wtp/grade.py`, reads a puzzle file (the trimmed graph) and the oracle, and computes the turn's distinct *plans* (what was cast, attacked and chosen, ignoring order, payment and which land was played), a few features, and a grade with a short `grade_why`. `wtp puzzles` writes the grade and the near-identical groups (`alike`) into each puzzle file; a new `wtp grade` command re-grades existing files without Forge, which is what calibration iterates on. The fallback is a narrow new branch in `lines.expert_line`. The site reads `alike` so a near-identical pick compares as the same decision.

**Tech Stack:** Python 3 (pipeline, pytest), Svelte 5 + TypeScript (site, vitest). No Java change.

**Spec:** [docs/superpowers/specs/2026-11-03-plan-3d-real-decision-design.md](../specs/2026-11-03-plan-3d-real-decision-design.md) (read it first: the user's grades, the revised promise and the bars are there). Project spec: Puzzle selection 4, 5 and 8 of [the design](../specs/2026-10-23-whats-the-play-design.md).

## Global Constraints

- CLAUDE.md applies: tests test-first with small synthetic fixtures (set code `TST`), never reading `data/`; no set code in source; anything random takes an explicit seed (the grade uses no randomness).
- Comments explain why, never restate the code. Standard library only: no new dependency.
- The site renders puzzle content as text only (no `innerHTML` or similar).
- Repo is LF: write files with `write_bytes` or `newline="\n"` (docs/workflow.md, Line endings). Existing `_write_lf` in `cli.py` does it for JSON.
- Full 50-turn sample runs only at the gates (docs/workflow.md). Between tasks, re-run only the turns a change can touch.
- Implementers and per-task reviewers run on Sonnet; the plan reviews and final review on Opus (docs/workflow.md).
- Puzzle format stays `"format": 1`; new fields are additive and documented in docs/puzzle-format.md.

## Review Focus

1. **A grade must never drop a good turn.** A turn whose only interest is an attack choice or a target choice, with a single spell to cast, must not be predicted 1 (HOB-006 is that shape: one spell, a target choice, an attack). Tests in Task 1: `test_one_spell_with_a_target_choice_is_not_dropped`, `test_one_removal_two_targets_is_not_dropped`.
2. **Sampled and hidden cards never make a choice look real.** A discard or look-at-top over sampled cards adds no plan (they are `uncompared`). Test in Task 1: `test_choices_over_sampled_cards_add_no_plan`.
3. **Same-name cards are already one option** (the helper merges by description), so `alike` must never group options that differ in state: a tapped and an untapped copy, a token and a card, different counters. Test in Task 1: `test_alike_requires_every_field`.
4. **The fallback must not pin a turn whose lines differ in more than the counter.** Two outcomes that also differ in what attacked or in a different decision position stay `ambiguous`. Test in Task 4: `test_fallback_needs_a_single_divergence`.
5. **Grading old puzzle files.** Files without `alike` or `grade` (from 4a) still load on the site and in `wtp grade`. Test in Task 3: `alike is optional`; Task 1's CLI test grades a file without `alike`.

---

### Task 1: The grade (pipeline) and `wtp grade`

**Files:**
- Create: `pipeline/src/wtp/grade.py`
- Modify: `pipeline/src/wtp/cli.py` (new `grade` subparser beside `puzzles`, ~line 637; a `_grade` function beside `_puzzles`, ~line 527)
- Create: `docs/grades/HOB.json` (the user's and the second grader's grades, from the design doc's tables)
- Test: `pipeline/tests/test_grade.py`, `pipeline/tests/test_cli.py`

Read first: the design doc (whole), docs/puzzle-format.md, `pipeline/src/wtp/puzzle.py` (whole, 152 lines: the file shape this reads), `pipeline/tests/test_puzzle.py` lines 1–60 (fixture style to copy), `matching.normalise` (`pipeline/src/wtp/matching.py` ~line 153), `OracleDb`/`OracleCard` fields (`pipeline/src/wtp/oracle.py`). The throwaway spike that produced the design's measurement is the shape of `plans`: memoised over node IDs, a plan is a frozenset of items, an end contributes the empty plan.

**Interfaces:**
- Produces:
  - `with_grade(puzzle: dict, g: Grade) -> dict` — the puzzle with `grade` and `grade_why` placed after `held_unpriced`, so `wtp grade` and `wtp puzzles` write identical bytes.
  - `alike_key(view: dict, card_id: int, oracle: OracleDb) -> tuple | None` — the near-identical key of a card in a view. From the view: the side (`expert`/`opponent`) and zone it is in, `token`, `power`, `toughness`, `counters` (as sorted items), `damage`, `tapped`, `sick`, and the sorted names of cards attached to it. From the oracle (`OracleCard`): the full `type_line`, mana cost per face, colours (from the costs' symbols if the oracle has no colour field), sorted `keywords`, and the face texts with the card's own name normalised away (`matching.normalise`). `None` when the card is hidden, sampled, or not in the oracle (then it is alike only to itself). Every element is a string, int or bool, or a tuple of them, with `None` replaced by `""`, so keys compare and sort without `TypeError`.
  - `alike_groups(node: dict, oracle: OracleDb) -> list[list[int]]` — lists of option `index` values (not array positions), each of 2+ options whose labels are equal once every card ID (`lines.label_ids`) is replaced by its `alike_key`, and which name different cards. Sorted, deterministic. Only card-choice nodes (`targets`, `discard`, `cost`, and other kinds whose labels name cards, but never `priority`, `attackers` or `payment`): the site compares a cast by name and an attack by its own details, so groups there would do nothing. The grade separately treats two alike cards in a `cast` as one item (below).
  - `class Grade(NamedTuple): grade: int; why: tuple[str, ...]; plans: int`
  - `grade_puzzle(puzzle: dict, oracle: OracleDb) -> Grade`
  - CLI: `python -m wtp grade [--data-dir D] --puzzles DIR [--grades FILE]` (the oracle from `paths.oracle_file(data_dir)`, as `_puzzles` does) — writes `grade` and `grade_why` into each `DIR/*.json` (not `index.json`), rewrites `index.json` as `[{"id", "grade"}]`, prints one line per puzzle; with `--grades`, prints a table of predicted vs graded and `PASS`/`FAIL` for each of the design's calibration bars (`FAIL (no data)` when a group is empty; the 1s bar is `caught * 2 >= ones` at both gates), exit code 0 either way.
- `docs/grades/HOB.json` shape: `{"HOB-001": {"user": 4, "second": 2}, ...}`; `second` absent where she didn't grade; her ranges ("3 to 4") stored as the lower number with `"second_note": "3–4"`.

**The grade, as built here (calibration at Gate 1 may change the constants only):**
- Plan items, per option on the way from the root to an end:
  - `cast`: `("cast", face)`, the face name replaced by the alike class (its `alike_key`, or the name) so two alike creatures are one item.
  - `activate`: `("activate", card name, ability text)`.
  - `activate` is counted per activation, so activating once and three times are different plans: a plan is a multiset, held as a frozenset of `(item, count)` pairs.
  - `attackers`: `("attack", sorted attacker names)` **only when the attack is a choice** (user, 2026-11-03), which is either:
    - **contested**: some opponent creature at that node is untapped, could legally block one of the node's possible attackers, and could kill or trade with it (its power at least the attacker's toughness, or it has deathtouch). A `flying` attacker needs a blocker with flying or reach; a `menace` attacker needs two such blockers; a creature whose oracle text says it can't block is no blocker. Safe attacks (HOB-017) are not contested.
    - **racing**: not contested, but the opponent controls a creature (tapped or not) and some possible attacker lacks `vigilance`: attacking means it can't block on their turn.
    Otherwise the attack adds no item: with no opposing creatures, or only vigilance attackers, attacking is free. "No attack" adds no item either.
  - `targets`, `discard`, `cost` with `cards`: `("choose", node kind, chosen entries)`, each entry tagged so mixed kinds sort: `(0, player string)`, `(1, card name)`, or `(2, alike_key)` when the card has one; entries sorted.
  - Any option whose label names a sampled or hidden card adds no item. `play_land`, `pass`, `payment`, `confirm`, `order`, `trigger_order` add none.
- Features: `plans` = number of distinct plans; `spells` = number of maximal cast sets (sets of `cast`/`activate` items no other plan's set strictly contains); `contested` and `racing` as above, for any `attackers` node; `chosen` = some node of kind `targets`/`discard`/`cost` has 2+ options giving different items.
- Initial mapping (constants at the top of `grade.py`): predicted 1 only when `plans <= 3 and not contested and not racing and not chosen` (a removal spell with two targets is 3 plans and a real decision); otherwise 2, +1 if `spells >= 2`, +1 if `contested or racing`, +1 if `chosen`, capped at 5. `why` lists each counted feature in words, in this fixed order: `"N plans"`, `"N different spells to cast"`, `"an attack into blockers that could kill or trade"` or `"attack or hold back to block"`, `"a choice of target or card"`. The review order sorts by grade, then `plans` (more first).
- Land drops add no item (HOB-005, a 1, is only a land choice); a land that changes what can be cast already shows as different cast sets. Order and timing (a pump before or after blocks) are ignored too: 4b grades timing. Both are known blind spots, written in `grade.py`'s module docstring.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_grade.py`, with a small synthetic puzzle builder (`_puzzle(nodes, expert_path)`, cards from a `TST` oracle like `test_puzzle.py`'s):
  - `test_one_spell_and_a_land_choice_is_two_plans`: root offers two lands then one creature; `grade_puzzle(...)` is `Grade(1, ("2 plans",), 2)` (cast or not).
  - `test_two_spells_alone_are_still_one`: root offers Bear and Shock, mana for one, nothing else: `.plans == 3`, `.grade == 1` (HOB-010 and HOB-013 have this shape).
  - `test_two_spells_and_a_contested_attack`: the same (Shock with a single legal target, so `chosen` stays false) plus an attack into an untapped opposing creature: `.plans == 6`, `.grade == 4`, and `.why` holds `"2 different spells to cast"` and `"an attack into possible blockers"`.
  - `test_one_removal_two_targets_is_not_dropped`: one Shock, two different opposing creatures to target, nothing to attack with: `.plans == 3`, `.grade >= 2`.
  - `test_repeated_activation_is_its_own_plan`: a pump activatable once or twice: `.plans == 3`.
  - `test_free_attack_adds_no_plan`: one creature, the opponent controls no creature: `.plans` equals the same graph without the attackers node.
  - `test_racing_attack_counts`: one creature without vigilance, the opponent's only creature tapped: `"attack or hold back to block"` in `.why`; with `vigilance` it adds no plan.
  - `test_safe_attack_is_not_contested`: a 3/3 attacker, the opponent's untapped 1/1 (no deathtouch): not contested (racing instead); a 1/1 deathtouch blocker or a 3/3 blocker: `"an attack into blockers that could kill or trade"` in `.why`.
  - `test_flyer_is_contested_only_by_flying_or_reach`: opponent's untapped 3/3 without flying/reach vs a 2/2 `flying` attacker → not contested; with `reach` → contested.
  - `test_menace_needs_two_blockers`: a 2/2 `menace` attacker against one untapped opposing 3/3 → not contested; against two → contested. A creature whose oracle text has "can't block" is no blocker.
  - `test_one_spell_with_a_target_choice_is_not_dropped` (Review Focus 1): one spell, a targets node with two different opposing creatures, a contested attack → `.grade >= 2`.
  - `test_choices_over_sampled_cards_add_no_plan` (Review Focus 2): a discard node whose two options name `sampled` cards → same `.plans` as without it.
  - `test_alike_groups_cards_differing_only_in_name`: two different-named vanilla 2/2 Dwarf creatures in the oracle, a targets node naming each → `alike_groups(node, oracle) == [[0, 1]]`.
  - `test_alike_requires_every_field` (Review Focus 3): parametrised over a token vs a card, tapped vs untapped, a +1/+1 counter, different `type_line` (Dwarf vs Elf), a keyword, an attached Aura, a different mana cost ({1}{R} vs {3}{R}), a different colour, the other player's identical card, and the same card in another zone → `[]`.
  - `test_why_and_groups_are_stable`: `why` is in the fixed order above whatever the graph's option order, and `alike_groups` on a node with three alike options listed out of order returns `[[0, 1, 2]]`.
- [ ] **Step 2: Run them to verify they fail.** Run: `.venv/Scripts/python.exe -m pytest pipeline/tests/test_grade.py -v`. Expected: FAIL, `ModuleNotFoundError: wtp.grade`.
- [ ] **Step 3: Implement `grade.py`** with the interfaces and rules above. `plans` is memoised per node ID (`functools.cache` on an inner function); a plan is a `frozenset` of items.
- [ ] **Step 4: Run them to verify they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Write the failing CLI test** in `test_cli.py`: `test_grade_writes_grade_and_index`: two synthetic puzzle files (one without `alike` or `grade`, as 4a wrote them) and a grades file in `tmp_path`; after `cli.main(["grade", "--data-dir", ..., "--puzzles", ..., "--grades", ...])` each file has `grade` and `grade_why`, `index.json` is `[{"id": "TST-001", "grade": ...}, ...]`, the output has a `PASS` or `FAIL` line for each of the three bars, and the files end in `\n` with no `\r`. Follow the existing `_puzzles` tests for the oracle fixture.
- [ ] **Step 6: Run it to verify it fails**, then implement `_grade` and its subparser, then run it to verify it passes. Run: `.venv/Scripts/python.exe -m pytest pipeline/tests/test_cli.py -k grade -v`.
- [ ] **Step 7: Write `docs/grades/HOB.json`** from the design doc's two tables.
- [ ] **Step 8: Run the whole suite and commit.** Run: `.venv/Scripts/python.exe -m pytest pipeline -q`. Expected: all pass.

```bash
git add pipeline/src/wtp/grade.py pipeline/src/wtp/cli.py pipeline/tests/test_grade.py pipeline/tests/test_cli.py docs/grades/HOB.json
git commit -m "feat: grade pinned turns from their plans (wtp grade)"
```

### Amendment 1 (Gate 1, 2026-11-03, approved by the user)

Gate 1 as built failed two bars (1s: 1 of 3; medians 4 vs 4). Measured causes and the changes (ledger, Gate 1):

- **A1. A discard in the cleanup step adds no item.** A `discard` node whose `phase` is `"CLEANUP"` (discarding to hand size) gives no item and never sets `chosen`. Discards a card causes (any other phase: HOB-004's and HOB-009's) still count. Why: HOB-005 and HOB-008, both graded 1, are 1s except for the end-of-turn discard to seven (HOB-005: 10 plans with it, 2 without); the design's measurement counted no discards. Test: `test_cleanup_discard_adds_no_plan` (a cleanup discard over two known cards: same `.plans` and `.grade` as without the node; the same node in `MAIN2` sets `chosen`).
- **A2. Only creatures are creatures.** Contested and racing read only opposing battlefield cards that are creatures: the oracle `type_line` contains `Creature`; a token not in the oracle counts if its toughness is at least 1. Not every card with a `power` field: lands carry power 0 in views, so "the opponent controls a creature" held with only lands. **Racing also needs an opposing creature that could attack next turn**: one without `defender` and whose text has no "can't attack" (holding back to block a 0/4 wall changes nothing). Tests: `test_lands_are_not_creatures` (the opponent controls only an untapped land, or a Treasure token: the attack adds no item); `test_defender_does_not_make_racing` (the opponent's only creature has defender: no item). Changes no grade on the 19.
- **A3. An attacker that can't be blocked is never contested.** Only the bare sentence: the attacker's own face text, normalised (`matching.normalise`, so its name is `~`), has `~ can't be blocked.` at the start of a line or sentence. "Can't be blocked this turn", "except by", "as long as ...", and "other creatures you control can't be blocked" stay as today. Such an attacker has no blockers; it can still be racing. Why: Bilbo, Luckwearer (HOB-007, HOB-019) was read as attacking into blockers. Test: `test_unblockable_attacker_is_not_contested` (with a TST card; plus a conditional "As long as you control an artifact, ~ can't be blocked." attacker that stays contested).
- **A4. Constants: a contested attack weighs +2, a racing one +1** (`CONTESTED_WEIGHT = 2`, `RACING_WEIGHT = 1`; spells and choice stay +1, cap 5). Provisional: on the 19 with A1–A3 it is the setting nearest the plan that passes all three bars (3+ median 5 vs 2s 4; no attack on the 19 is racing, so racing's weight is untested), and one puzzle moving would flip it, so Gate 2's blind grades are its real test. `test_two_spells_and_a_contested_attack` becomes `(6, 5)`; new `test_attack_weights` pins both below the cap: one spell plus a contested attack is 4, plus a racing attack is 3.
- **Docstring blind spots** (one line each, no code): an opposing vehicle with a crew, a manland, flash creatures and tricks can block though not creatures or not on the board; a discard payoff can make a cleanup discard the play; evasion or "can't block" granted this turn (view keywords from a pump) is not read from text.

Review Focus 1 still holds: A1 removes only cleanup discards, and A2–A3 only narrow when an attack counts. Reviewed 2026-11-03 by a technical and a Limited reviewer; their findings are folded in above.

### Gate 1: Calibration on the 19 (stop)

- [ ] Run: `.venv/Scripts/python.exe -m wtp grade --puzzles site/public/puzzles --grades docs/grades/HOB.json`. (Writes `grade` into the 19 local, gitignored puzzle files: harmless.)
- [ ] Bars (design doc, Calibration on the 19): no user 3+ predicted 1; at least 2 of the user's three 1s predicted 1; the user's 3+ median predicted grade above the 2s' median.
- [ ] If a bar fails, tune only the constants of the mapping (thresholds and increments), at most three tries, each recorded in the ledger with its table. Changing which features exist is an amendment (two reviewers).
- [ ] **Stop.** Show the user the table (puzzle, user grade, second grade, predicted, `why`) and the bar results; the user decides whether to go on. Record the final constants and table in the ledger.

### Task 2: Grade and `alike` in the puzzle files

**Files:**
- Modify: `pipeline/src/wtp/puzzle.py` (`build_puzzle`, ~line 99: add `alike` per node; it needs the untrimmed graph's views, which it already reads)
- Modify: `pipeline/src/wtp/cli.py` (`_puzzles`, ~lines 560–574: call `grade_puzzle` after `add_held` and write it with `with_grade`, and write `index.json` with `grade` by reading each written file's `grade`, or `null` for files without one)
- Modify: `docs/puzzle-format.md` (document `grade`, `grade_why`, node `alike`, and the index's `grade`)
- Test: `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_cli.py`

**Interfaces:**
- Consumes: `alike_groups(node, oracle)`, `grade_puzzle(puzzle, oracle) -> Grade`, `with_grade` (Task 1).
- Produces: puzzle file fields `"grade": int`, `"grade_why": [str]` (top level, after `held_unpriced`), and on a node `"alike": [[optionIndex, ...], ...]`, left off when empty. Index entries `{"id": str, "grade": int | null}`.

- [ ] **Step 1: Write the failing tests:** `test_build_puzzle_marks_alike_options` (a targets node over two alike cards gets `"alike": [[0, 1]]`; a node without gets no key) in `test_puzzle.py`; extend the existing `_puzzles` CLI test so written files carry `grade` and the index carries `grade`.
- [ ] **Step 2: Run to verify they fail.** Run: `.venv/Scripts/python.exe -m pytest pipeline/tests/test_puzzle.py pipeline/tests/test_cli.py -v`. Expected: FAIL on the new assertions.
- [ ] **Step 3: Implement**, and document the fields in docs/puzzle-format.md (one bullet each, in that file's style; say the grade only screens and ranks, and the published difficulty tag is the user's review grade).
- [ ] **Step 4: Run the suite to verify it passes**, then commit.

```bash
git add pipeline/src/wtp/puzzle.py pipeline/src/wtp/cli.py pipeline/tests/test_puzzle.py pipeline/tests/test_cli.py docs/puzzle-format.md
git commit -m "feat: puzzle files carry the grade and near-identical option groups"
```

### Task 3: "Either is reasonable" on the site

**Files:**
- Modify: `site/src/lib/puzzle.ts` (`PuzzleNode`, ~line 58: `alike?: number[][]`)
- Modify: `site/src/lib/compare.ts` (`Decision`, ~line 6: `alike?: boolean`; `decisions()`, ~lines 128–137 where `details`/`shown` are set; `makeRow` in `compare()`, ~lines 249–257)
- Test: `site/src/lib/compare.test.ts`

Visual reference: the existing comparison panel (`site/src/components/Comparison.svelte`); only the note text changes, no styling.

**Interfaces:**
- Consumes: node `alike` (Task 2).
- Produces: in `decisions()`, an option in an `alike` group pushes the `details` of the group's first option (so `equal()` holds across the group) and sets `alike = true`; `shown` stays the option's own text. In `makeRow`, a `same` pair where either side is `alike` and the two `shown` differ gets the note `"Either is reasonable: these are alike"`; it still counts as matched.

- [ ] **Step 1: Write the failing tests** in `compare.test.ts`, on a fixture puzzle with a targets node over two alike cards and `alike: [[0, 1]]`: `an alike pick compares as the same decision` (user path takes option 1, expert option 0: the row is `same`, counted, with the note above); `alike is optional` (the same fixture without `alike`: the row is `different`, as today).
- [ ] **Step 2: Run to verify they fail.** Run: `cd site; npx vitest run src/lib/compare.test.ts`. Expected: FAIL on the first test.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run check` in `site/`** (svelte-check and all vitest). Expected: 0 errors, all pass.
- [ ] **Step 5: Screenshot check.** No HOB puzzle has an alike group today (same-name cards are already merged), so build a local copy of one puzzle with an added `alike` group in `site/public/puzzles/` (gitignored), play the alike pick, and look at the comparison panel in headless Edge beside the current panel: the note shows, nothing else moves. Delete the copy after.
- [ ] **Step 6: Commit.**

```bash
git add site/src/lib/puzzle.ts site/src/lib/compare.ts site/src/lib/compare.test.ts
git commit -m "feat(site): near-identical picks compare as the same decision"
```

### Task 4: Counter-target fallback, and `expert-lines --turns`

**Files:**
- Modify: `pipeline/src/wtp/lines.py` (`expert_line`, the `len(outcomes) > 1` branch, ~lines 248–262, where `settle` returns a string)
- Modify: `pipeline/src/wtp/cli.py` (`expert-lines` subparser ~line 602: `--turns FILE` and `--out FILE`; `_expert_lines` ~line 352 uses `--turns` instead of `_sample_turns` when given, and writes rows to `--out` instead of `paths.expert_lines_dir(...)/SET.jsonl` when given; `_expert_turn` ~line 189, where the fresh-helper recheck runs only for `v.detail == "later_turns"`: run it for `counter_fallback` pins too, since they also rest on settle's result)
- Modify: `pipeline/src/wtp/puzzle.py` (`build_puzzle`, ~line 99: `guessed`), `site/src/components/Comparison.svelte`, `site/src/lib/puzzle.ts`, `docs/puzzle-format.md`
- Modify: `docs/roadmap.md` (tick the `expert-lines --turns` item under "From plan 3c")
- Test: `pipeline/tests/test_lines.py`, `pipeline/tests/test_cli.py`

Read first: `expert_line` (~lines 180–275), `outcome_differs` (`matching.py` ~line 410), the tests around `test_settled_ambiguity_is_pinned_with_detail` (`test_lines.py` ~line 382) and their fixtures (`two_counter_outcomes`, `attacks`).

**The rule:** when `settle` returns the string `"several"` with no kills (`kills == ()`), pin instead of rejecting only if all of these hold. Any other string (`"none"`, `"mode_mismatch"`, `"too_many_outcomes"`, `"unattributed:…"`, `"final_turn@…"`, `"too_large@…"`, replay errors) or any kill means the evidence was missing or contradicts a line, so the turn stays `ambiguous`:
- every pair of outcomes differs only within `{"counters", "power"}` (`outcome_differs`);
- taking the first found line of each outcome: all of them are from the same graph `g`, and their paths have equal length and differ from the first one's path at exactly one position, the same position for all;
- the node at that position is not `priority` or `attackers`.

Then pin the first of those lines with `detail = "counter_fallback:several"`, passing `differs` and `kills` to `_verdict` as the `later_turns` pin does, add that position to `uncompared` (sorted, no duplicate), and narrow as the pinned branch does (`_narrow`). Otherwise the verdict stays `ambiguous` as today.

**The expert's end board on such a puzzle shows the counter on the pinned line's creature, a guess.** So the puzzle file says so: `build_puzzle` copies a row's `counter_fallback` detail into a top-level `"guessed": ["counter_target"]`, and the site's end-state panel (`site/src/components/Comparison.svelte`, where `endSummary` is shown, ~line 18; add `guessed?: string[]` to `Puzzle` in `site/src/lib/puzzle.ts`) adds the line "Where the expert's +1/+1 counter went isn't recorded." Document `guessed` in docs/puzzle-format.md. `Verdict` is a frozen dataclass (`lines.py` ~line 32): set `uncompared` with `dataclasses.replace`.

**Interfaces:**
- Produces: rows with `reason: "pinned"`, `detail: "counter_fallback:<why>"`, and the counter decision's position in `uncompared`.
- CLI: `--turns FILE`, a JSON object `{game_key: [turn, ...]}`.

- [ ] **Step 1: Write the failing tests** in `test_lines.py`: `test_unsettled_counter_target_is_pinned_ungraded` (one graph, two outcomes differing in which creature has a +1/+1 counter, paths differing only at a `targets` node at position 2: `reason == "pinned"`, `detail == "counter_fallback:several"`, `2 in v.uncompared`, `v.path` is the first line's); `test_fallback_needs_a_single_divergence` (Review Focus 4: the same but paths also differ at an `attackers` position → `ambiguous`); `test_fallback_needs_counters_only` (outcomes also differ in `tapped` → `ambiguous`). `test_fallback_needs_several_and_no_kills`: settle returning `"none"`, and `"several"` with a non-empty `kills`, both stay `ambiguous`. Keep `test_unsettled_ambiguity_keeps_the_reason` passing unchanged: it stays ambiguous because its paths, `(0, 0)` and `(0, 1, 0)`, differ in length. `test_puzzle.py`: `test_counter_fallback_marks_the_end_guessed`; `site`: a vitest that the end panel shows the line when `guessed` holds `counter_target`. In `test_cli.py`: `test_expert_lines_turns_runs_only_those` (with the fake helper, a turns file naming one game and turn: exactly one row, written to `--out`, and `paths.expert_lines_dir` untouched); `test_counter_fallback_pin_is_rechecked` (the fresh-helper recheck runs for a `counter_fallback` row).
- [ ] **Step 2: Run to verify they fail.** Run: `.venv/Scripts/python.exe -m pytest pipeline/tests/test_lines.py pipeline/tests/test_cli.py -v`. Expected: FAIL on the new tests only.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the suite to verify it passes.**
- [ ] **Step 5: Targeted re-run.** The three `ambiguous` rows in `data/expert-lines/HOB.jsonl` (`088b9853…` t3, `ed7b6262…` t4, `07faa424…` t6; full keys from the file) are the turns this can change. Run them with `--turns <file> --out <scratch file> --seed 1` (the seed the old rows used), never without `--out`. Expected: rows identical to the old ones except any that become `pinned` with `counter_fallback`. Record each in the ledger; for each new pin, `wtp show` it for the Limited check at the end.
- [ ] **Step 6: Commit.**

```bash
git add pipeline/src/wtp/lines.py pipeline/src/wtp/cli.py pipeline/src/wtp/puzzle.py pipeline/tests/test_lines.py pipeline/tests/test_cli.py pipeline/tests/test_puzzle.py site/src docs/puzzle-format.md docs/roadmap.md
git commit -m "feat: pin an unsettled counter target with it ungraded; expert-lines --turns"
```

### Gate 2: Fresh sample (3d's last gate, stop)

- [ ] Run the all-candidates sample on a new seed: `expert-lines --set HOB --sample 50 --seed 2 --jobs 6 --out data/expert-lines/3d/seed2.jsonl` (~27 min wall), so `HOB.jsonl` keeps the seed-1 rows.
- [ ] Build its puzzles: `wtp puzzles --set HOB --from <that rows file> --held-up`. New IDs continue from HOB-019 (the ID map in `data/puzzles/HOB-ids.json`); the site lists them, and does not show grades, so the user grades blind.
- [ ] Report: yield (pinned of 50), how many are `counter_fallback`, each new puzzle's ID (not its grade).
- [ ] **Stop.** The user plays and grades every new puzzle 1–5 on the same scale; add them to `docs/grades/HOB.json`, then run `wtp grade --grades` over all puzzles.
- [ ] Bars (design doc, Fresh-sample gate): no turn the user grades 3+ is predicted 1; at least half the turns the user grades 1 are predicted 1; the user's 3+ median predicted grade above the 2s'. A miss is an amendment (two reviewers).
- [ ] Update docs/roadmap.md (3d's row: results) and commit `docs/grades/HOB.json`.

### Amendment 2 (Gate 2, 2026-11-04, proposed by the user)

Gate 2 passed all three bars (43 puzzles: no 3+ predicted 1; 1s caught 9 of 11; medians 5 vs 4). The user's diagnosis of the misses: a turn where only one play uses all your mana is a 1, because that play is looked at first and is clearly right (HOB-039: three lands, only Ori, Keeper of Songs at {2}{W} uses all three; graded 1, predicted 5). The count that matters is the plays that (a) spend all your mana, or (b) spend mana while holding up mana for an instant.

- **A5. One efficient play and no contested attack is a 1.** A *spend set* is the set of `cast` and `activate` items on a path (the `_maximal` sets' items, counts ignored; attacks and choices left out). A spend set is *efficient* if some end it reaches has:
  - (a) **the least unspent mana**: its unspent count equals the least of any end in the puzzle (not zero: with 5 lands and two 2-drops and a 4-drop, every line leaves 1, and "two bodies or one threat" is a real choice; Limited review). Unspent counts each untapped permanent on the expert's battlefield with a bare-tap mana ability (an entry of the puzzle's `cards[name]["mana"]` that starts with `{T}:`; a `{1}, {T}:` filter like Giant's Boulder or a `{T}, Sacrifice` Treasure doesn't count, since keeping a Treasure isn't wasting mana); a summoning-sick creature (`sick` and `_is_creature` with the oracle, grade.py ~168; no haste in the view's keywords) doesn't count, but a mana rock cast this turn does; mana left in the end's `pool` counts, one per entry (floating mana is wasted); and, if `lands_played` is 0 and a land is in hand, one more unspent (skipping a free land drop wastes it, a tapland included); or
  - (b) **mana held for a play**: the end's `held` is non-empty. The set may be empty: passing with an instant up is a real alternative to tapping out (user, 2026-11-04, option A: tapping out for a creature against holding instant removal must never be a 1).

  If at most one spend set is efficient (with (a) as the least, there is always at least one), no attack is contested, and all paths with that spend set (efficient end or not) carry at most one distinct multiset of `choose` items (counted as `plans` counts them), the grade is 1, whatever else (racing, and choices on other plays: HOB-039 has both, a choice of target for Stone by Sunlight, not for Ori). The last condition keeps Review Focus 1: one removal spell with two real targets is one efficient play with two choices, so it is not dropped (`test_one_removal_two_targets_is_not_dropped` must pass with `held` priced). `why` gets "one play uses all the mana". **Off when anything is unknown**: if any end lacks `held` or has a non-empty `held_unpriced` (puzzle.py `add_held`, ~152; unpriced plays could make more sets efficient, so guessing "not held" is the unsafe direction), A5 doesn't apply. A puzzle built without `--held-up` therefore never gets A5; the docstring says so. A tapland played this turn shows tapped in the end state (Forge plays it), so it adds no unspent mana: checked on HOB-021, -030 and -033.
  - Measured (scratch prototype, 43 puzzles): changes no grade. HOB-039 (user 1, predicted 5) stays a known miss: its held Stone by Sunlight can only protect (the destroy mode needs power 4+, the opponent has a 1/3), but `held` records only that a play is castable, not what it can hit, so passing with it up counts. With (b) requiring a non-empty set, HOB-039 dropped to 1 and nothing else moved; the user chose safety for tap-out-versus-removal boards over that one catch. Bars unchanged: 3+ predicted 1: 0; 1s caught 9 of 11; medians 5 vs 4. Without the contested exception, HOB-001 (user 4) and HOB-006 (user 3) drop to 1.
  - Known simplifications: (b) checks "a play is still castable", not "exactly enough mana for it". Left as a risk (Limited review): an untapped mana creature held back to block counts as unspent mana. It only screens 1s: efficient-set counts don't separate the user's 3+ from 2s (median 2 vs 2–3).
  - Code: `grade.py`, `grade_puzzle` (~line 252): a second memoised walk carries `(plan, efficient_end: bool)` pairs, with `efficient(end)` computed once per end node (not end IDs: at most 2 × plans per node; `plans` itself stays unchanged, since `n_plans` reads it), the early return for 1 (~line 281) gains the A5 branch; helper `_unspent(puzzle, end)` beside `_maximal` (~line 246). Mana lines come from `puzzle["cards"]` (built by `puzzle._card_entry`, ~line 81), so grade and site read mana the same way; a card absent from `cards` is no mana source.
  - Tests (`pipeline/tests/test_grade.py`; TST fixtures, the puzzle gains a `cards` dict with `mana`): `test_one_efficient_play_is_a_one` (two untapped Mountains; hand a 2-mana and a 1-mana spell, with a target choice so plans > 3: only the 2-mana spell spends all → grade 1, why has the new reason); `test_two_efficient_plays_are_not_a_one` (two 2-mana spells → not 1); `test_unplayed_land_is_unspent` (a land in hand with `lands_played` 0 makes the end unspent; the same end with the land played tapped is spent); `test_filters_and_treasures_are_not_unspent` (an untapped `{1}, {T}:` filter and a Treasure leave the end spent); `test_held_play_counts_as_efficient` (spend one, end's `held` non-empty → efficient); `test_passing_with_removal_held_is_not_a_one` (3 lands; a 3-mana creature spends all; passing holds a 2-mana instant removal spell: two efficient sets → not 1); `test_unpriced_end_turns_a5_off` (one end lacks `held` → old grade); `test_contested_attack_turns_a5_off`; `test_efficient_play_with_a_target_choice_is_not_a_one` (Review Focus 1: the one efficient play is a removal spell with two known targets, every end priced → not 1). `test_unplayed_land_is_unspent` also checks `lands_played` 1 with a land in hand stays spent; `test_mana_creatures` (an attacked, tapped mana creature: spent; a sick one: not unspent; a mana rock cast this turn, untapped: unspent); `test_floating_mana_is_unspent` (an end with a `pool` entry); `test_held_unpriced_turns_a5_off`; `test_least_unspent_is_efficient` (5 lands, two 2-mana and one 4-mana spell, nothing held: two efficient sets → not 1). Existing tests whose fixtures lack `held` keep their grades by the unknown rule.
  - Docstring blind spots (one line each): extra land drops and an MDFC whose land face is the back (its `land` flag is the front's) are not seen as unspent; `mana` joins every face's lines, so a DFC's other face can look like a mana source. All three make A5 fire less, never more.
- **Re-run:** `wtp grade --puzzles site/public/puzzles --grades docs/grades/HOB.json`. Expected: no grade changes, all three bars pass. Any change is a stop.

Review Focus 1 still holds: A5 only lowers grades, only where at most one play spends the mana, and never where that play has a real choice or an attack is contested. Reviewed 2026-11-04 by a technical and a Limited reviewer; their findings are folded in above. Re-measured with all of them (scratchpad `a5.py`, before option A): only HOB-039 changed; every end of the 43 is priced; the four with leftover mana everywhere (006, 013, 018, 020) now have one or two efficient sets.

After Gate 2: the final whole-branch review in two parts (engineering, Limited), then the joint review with the user, then the PR (docs/workflow.md, steps 5 and 6).
