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

1. **A grade must never drop a good turn.** A turn whose only interest is an attack into possible blockers, or a target choice, with a single spell to cast, must not be predicted 1 (HOB-006 is that shape: one spell, a target choice, an attack). Test in Task 1: `test_one_spell_with_a_target_choice_is_not_dropped`.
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
  - `alike_key(view: dict, card_id: int, oracle: OracleDb) -> tuple | None` — the near-identical key of a card in a view: oracle full `type_line`, `token`, `power`, `toughness`, sorted `keywords`, the oracle face texts with the card's own name normalised away (`matching.normalise`), `counters`, `damage`, `tapped`, `sick`, and the sorted names of cards attached to it. `None` when the card is hidden, sampled, or not in the oracle (then it is alike only to itself).
  - `alike_groups(node: dict, oracle: OracleDb) -> list[list[int]]` — option `index` lists, each of 2+ options whose labels are equal once every card ID (`lines.label_ids`) is replaced by its `alike_key`, and which name different cards. Sorted, deterministic. Only non-`priority` nodes plus `cast` options (casting one of two alike creatures).
  - `class Grade(NamedTuple): grade: int; why: tuple[str, ...]; plans: int`
  - `grade_puzzle(puzzle: dict, oracle: OracleDb) -> Grade`
  - CLI: `python -m wtp grade [--data-dir D] --puzzles DIR [--grades FILE]` (the oracle from `paths.oracle_file(data_dir)`, as `_puzzles` does) — writes `grade` and `grade_why` into each `DIR/*.json` (not `index.json`), rewrites `index.json` as `[{"id", "grade"}]`, prints one line per puzzle; with `--grades`, prints a table of predicted vs graded and `PASS`/`FAIL` for each of the design's calibration bars, exit code 0 either way.
- `docs/grades/HOB.json` shape: `{"HOB-001": {"user": 4, "second": 2}, ...}`; `second` absent where she didn't grade; her ranges ("3 to 4") stored as the lower number with `"second_note": "3–4"`.

**The grade, as built here (calibration at Gate 1 may change the constants only):**
- Plan items, per option on the way from the root to an end:
  - `cast`: `("cast", face)`, the face name replaced by the alike class (its `alike_key`, or the name) so two alike creatures are one item.
  - `activate`: `("activate", card name, ability text)`.
  - `attackers`: `("attack", sorted attacker names)` **only when contested**: some opponent creature at that node is untapped and could block one of the node's possible attackers (blocked only by `flying` → the blocker needs flying or reach; nothing else read). An uncontested attack adds no item: attacking an empty board is not a choice.
  - `targets`, `discard`, `cost` with `cards`: `("choose", node kind, sorted names of the chosen cards or players)`, names via the alike class.
  - Any option whose label names a sampled or hidden card adds no item. `play_land`, `pass`, `payment`, `confirm`, `order`, `trigger_order` add none.
- Features: `plans` = number of distinct plans; `spells` = number of maximal cast sets (sets of `cast`/`activate` items no other plan's set strictly contains); `contested` = some plan has an attack item; `chosen` = some node of kind `targets`/`discard`/`cost` has 2+ options giving different items.
- Initial mapping (constants at the top of `grade.py`): `plans <= 3` → 1; otherwise 2, +1 if `spells >= 2`, +1 if `contested`, +1 if `chosen`, capped at 5. `why` lists each counted feature in words: `"3 plans"`, `"2 different spells to cast"`, `"an attack into possible blockers"`, `"a choice of target or card"`.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_grade.py`, with a small synthetic puzzle builder (`_puzzle(nodes, expert_path)`, cards from a `TST` oracle like `test_puzzle.py`'s):
  - `test_one_spell_and_a_land_choice_is_one_plan`: root offers two lands then one creature; `grade_puzzle(...)` is `Grade(1, ("2 plans",), 2)` (cast or not).
  - `test_two_spells_alone_are_still_one`: root offers Bear and Shock, mana for one, nothing else: `.plans == 3`, `.grade == 1` (HOB-010 and HOB-013 have this shape).
  - `test_two_spells_and_a_contested_attack`: the same plus an attack into an untapped opposing creature: `.plans == 6`, `.grade == 4`, and `.why` holds `"2 different spells to cast"` and `"an attack into possible blockers"`.
  - `test_uncontested_attack_adds_no_plan`: one creature, opponent has no untapped creature: `.plans` equals the same graph without the attackers node.
  - `test_flyer_is_contested_only_by_flying_or_reach`: opponent's untapped creature without flying/reach vs an attacker with `flying` → uncontested; with `reach` → contested.
  - `test_one_spell_with_a_target_choice_is_not_dropped` (Review Focus 1): one spell, a targets node with two different opposing creatures, a contested attack → `.grade >= 2`.
  - `test_choices_over_sampled_cards_add_no_plan` (Review Focus 2): a discard node whose two options name `sampled` cards → same `.plans` as without it.
  - `test_alike_groups_cards_differing_only_in_name`: two different-named vanilla 2/2 Dwarf creatures in the oracle, a targets node naming each → `alike_groups(node, oracle) == [[0, 1]]`.
  - `test_alike_requires_every_field` (Review Focus 3): parametrised over a token vs a card, tapped vs untapped, a +1/+1 counter, different `type_line` (Dwarf vs Elf), a keyword, an attached Aura → `[]`.
  - `test_grade_is_deterministic`: the same puzzle graded twice, and with its option lists in another order, gives the same `Grade`.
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

### Gate 1: Calibration on the 19 (stop)

- [ ] Run: `.venv/Scripts/python.exe -m wtp grade --puzzles site/public/puzzles --grades docs/grades/HOB.json`. (Writes `grade` into the 19 local, gitignored puzzle files: harmless.)
- [ ] Bars (design doc, Calibration on the 19): no user 3+ predicted 1; at least 2 of the user's three 1s predicted 1; the user's 3+ median predicted grade above the 2s' median.
- [ ] If a bar fails, tune only the constants of the mapping (thresholds and increments), at most three tries, each recorded in the ledger with its table. Changing which features exist is an amendment (two reviewers).
- [ ] **Stop.** Show the user the table (puzzle, user grade, second grade, predicted, `why`) and the bar results; the user decides whether to go on. Record the final constants and table in the ledger.

### Task 2: Grade and `alike` in the puzzle files

**Files:**
- Modify: `pipeline/src/wtp/puzzle.py` (`build_puzzle`, ~line 99: add `alike` per node; it needs the untrimmed graph's views, which it already reads)
- Modify: `pipeline/src/wtp/cli.py` (`_puzzles`, ~lines 560–574: call `grade_puzzle` after `add_held`, write `grade`/`grade_why`, and write `index.json` with `grade` by reading each written file's `grade`, or `null` for files without one)
- Modify: `docs/puzzle-format.md` (document `grade`, `grade_why`, node `alike`, and the index's `grade`)
- Test: `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_cli.py`

**Interfaces:**
- Consumes: `alike_groups(node, oracle)`, `grade_puzzle(puzzle, oracle) -> Grade` (Task 1).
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
- Modify: `pipeline/src/wtp/cli.py` (`expert-lines` subparser ~line 602: `--turns FILE`; `_expert_lines` ~line 352 uses it instead of `_sample_turns` when given; it must still write to `paths.expert_lines_dir`, so the gate's `--out`-style care below applies)
- Modify: `docs/roadmap.md` (tick the `expert-lines --turns` item under "From plan 3c")
- Test: `pipeline/tests/test_lines.py`, `pipeline/tests/test_cli.py`

Read first: `expert_line` (~lines 180–275), `outcome_differs` (`matching.py` ~line 410), the tests around `test_settled_ambiguity_is_pinned_with_detail` (`test_lines.py` ~line 382) and their fixtures (`two_counter_outcomes`, `attacks`).

**The rule:** when `settle` returns a string (unsettled), pin instead of rejecting only if all of these hold:
- every pair of outcomes differs only within `{"counters", "power"}` (`outcome_differs`);
- all found lines with those outcomes come from one graph (the same `hyp`), and have paths of equal length that differ from the first line's path at exactly one position, the same position for all;
- the node at that position is not `priority` or `attackers`.

Then pin the first found line (graph order) with `detail = "counter_fallback:" + <settle's string>`, add that position to `uncompared` (sorted, no duplicate), and narrow as the pinned branch does (`_narrow`). Otherwise the verdict stays `ambiguous` as today. `Verdict` is a frozen dataclass (`lines.py` ~line 32): set `uncompared` with `dataclasses.replace`.

**Interfaces:**
- Produces: rows with `reason: "pinned"`, `detail: "counter_fallback:<why>"`, and the counter decision's position in `uncompared`.
- CLI: `--turns FILE`, a JSON object `{game_key: [turn, ...]}`.

- [ ] **Step 1: Write the failing tests** in `test_lines.py`: `test_unsettled_counter_target_is_pinned_ungraded` (one graph, two outcomes differing in which creature has a +1/+1 counter, paths differing only at a `targets` node at position 2: `reason == "pinned"`, `detail == "counter_fallback:several"`, `2 in v.uncompared`, `v.path` is the first line's); `test_fallback_needs_a_single_divergence` (Review Focus 4: the same but paths also differ at an `attackers` position → `ambiguous`); `test_fallback_needs_counters_only` (outcomes also differ in `tapped` → `ambiguous`). Keep `test_unsettled_ambiguity_keeps_the_reason` passing unchanged: its two outcomes come from different block hypotheses. In `test_cli.py`: `test_expert_lines_turns_runs_only_those` (with the fake helper, a turns file naming one game and turn: exactly one row).
- [ ] **Step 2: Run to verify they fail.** Run: `.venv/Scripts/python.exe -m pytest pipeline/tests/test_lines.py pipeline/tests/test_cli.py -v`. Expected: FAIL on the new tests only.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the suite to verify it passes.**
- [ ] **Step 5: Targeted re-run.** The three `ambiguous` rows in `data/expert-lines/HOB.jsonl` (`088b9853…` t3, `ed7b6262…` t4, `07faa424…` t6; full keys from the file) are the turns this can change. Run them with `--turns` and a scratch wrapper that points `paths.expert_lines_dir` outside `data/` (docs/workflow.md: it would overwrite `HOB.jsonl` otherwise). Expected: rows identical to the old ones except any that become `pinned` with `counter_fallback`. Record each in the ledger; for each new pin, `wtp show` it for the Limited check at the end.
- [ ] **Step 6: Commit.**

```bash
git add pipeline/src/wtp/lines.py pipeline/src/wtp/cli.py pipeline/tests/test_lines.py pipeline/tests/test_cli.py docs/roadmap.md
git commit -m "feat: pin an unsettled counter target with it ungraded; expert-lines --turns"
```

### Gate 2: Fresh sample (3d's last gate, stop)

- [ ] Run the all-candidates sample on a new seed, outside `data/expert-lines/HOB.jsonl` (wrapper as in Task 4, or copy the file first): `expert-lines --set HOB --sample 50 --seed 2 --jobs 6` (~27 min wall).
- [ ] Build its puzzles: `wtp puzzles --set HOB --from <that rows file> --held-up`. New IDs continue from HOB-019 (the ID map in `data/puzzles/HOB-ids.json`); the site lists them, and does not show grades, so the user grades blind.
- [ ] Report: yield (pinned of 50), how many are `counter_fallback`, each new puzzle's ID (not its grade).
- [ ] **Stop.** The user plays and grades every new puzzle 1–5 on the same scale; add them to `docs/grades/HOB.json`, then run `wtp grade --grades` over all puzzles.
- [ ] Bars (design doc, Fresh-sample gate): no turn the user grades 3+ is predicted 1; at least half the turns the user grades 1 are predicted 1; the user's 3+ median predicted grade above the 2s'. A miss is an amendment (two reviewers).
- [ ] Update docs/roadmap.md (3d's row: results) and commit `docs/grades/HOB.json`.

After Gate 2: the final whole-branch review in two parts (engineering, Limited), then the joint review with the user, then the PR (docs/workflow.md, steps 5 and 6).
