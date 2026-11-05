# Plan 4b-1: Timing graded where the record proves it, and 3d's Gate 2 fixes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For each of the expert's casts and activations, record the steps of the turn that every line fitting the record allows it in. The site then flags a player's play made in a step outside that set. Also fix four Gate 2 bugs: HOB-023, HOB-025, HOB-029 and HOB-031.

**Architecture:**
- **Timing pass:** a new pass in `matching.py` walks a graph as `match_lines` does. It keeps every state that can reach a matching end and collects, for each play, the set of *slots* that play is taken in on those lines. The ability log's order prunes these lines (cautiously), but only here.
- **Into the puzzle file:** `lines.expert_line` runs the pass over every graph it counted lines from and unions the sets. The result is `timing`: per position in `expert_path`, the slots that fit. It travels row → puzzle file → site, like `uncompared`.
- **On the site:** a play in a slot outside the set is a provable difference. One inside a set of two or more is "timing not recorded: not compared".
- **Bugs:** found test-first in the site, and in the helper only if a cause lands there.

**Tech Stack:** Python 3 (pipeline, pytest); Svelte 5 + TypeScript (site, vitest). Java: one test in Task 2, and code only if Task 3's or Task 6's cause is in the helper.

**Spec:** [docs/superpowers/specs/2026-11-04-plan-4b-part-1-design.md](../specs/2026-11-04-plan-4b-part-1-design.md), section "4b-1" and "Claude's calls" (read both first). Project spec: Comparison, Timing, in [the design](../specs/2026-10-23-whats-the-play-design.md).

**Plan reviews (2026-11-04):**
- **Technical:** 3 blockers. Firings must be read per decision group, not per edge. The `counts` lambdas bound late. The counter fallback has several outcomes.
- **Limited:** 2 blockers. A proof only covers timings the graph offers, so HOB-023 comes before Gate A. Grade "outside the set", not only "proven".
- **User's rulings (2026-11-04):**
  - Grade a play outside the fitting set.
  - Split "after blocks" into three slots.

## Global Constraints

- **CLAUDE.md:** tests come first, with small synthetic fixtures (set code `TST`), and never read `data/`. No set code in source. Anything random takes an explicit seed. Comments explain why, never restate the code. Standard library only, no new dependency.
- **Site:** renders puzzle content as text only (no `innerHTML` or similar).
- **Line endings:** the repo is LF. Write files with `write_bytes` or `newline="\n"`; `cli._write_lf` does it for JSON.
- **Full samples only at gates** (docs/workflow.md). Between tasks, run only the tests and the turns a change can touch.
- **Models:** implementers and per-task reviewers run on Sonnet; the final review runs on Opus.
- **Puzzle format:** stays `"format": 1`. `timing` is additive; a file without it means "no timing known". Documented in docs/puzzle-format.md.
- **Pins never change.** No task may change which turns pin or which line is pinned. The ability-log order is used for timing only.
- **Slots**, in turn order. Data names, with the text shown on the site:

  | Slot | Phases | Site text |
  |---|---|---|
  | `main1` | `MAIN1` | "main 1" |
  | `before_blocks` | `COMBAT_BEGIN`, `COMBAT_DECLARE_ATTACKERS` | "combat, before blocks" |
  | `blocks` | `COMBAT_DECLARE_BLOCKERS` | "combat, after blocks, before damage" |
  | `first_strike` | `COMBAT_FIRST_STRIKE_DAMAGE` | "combat, after first-strike damage" |
  | `after_damage` | `COMBAT_DAMAGE`, `COMBAT_END` | "combat, after damage" |
  | `main2` | `MAIN2` | "main 2" |
  | `end` | `END_OF_TURN` | "end step" |

  The unproven label: "timing not recorded: not compared" (spec wording).

## Review Focus

1. **A trick cast before blocks must not be flagged** when a line casting it after blocks fits under another block declaration, in another hypothesis graph. Task 2: `test_timing_unions_every_counted_graph`, whose two graphs' overrides differ for the judged line's key, so a late-bound `hyp` fails it.
2. **Two copies of one card are two plays**, keyed by their place in the recorded list. Task 1: `test_two_copies_are_two_plays`. On the site, `pair()` may pair your Bear with the expert's other copy. Task 4: `two copies in different slots pair by slot`.
3. **The order filter only ever narrows timing, never wrongly.** These cases never prune:
   - simultaneous triggers spread over `trigger_order` and `targets` edges;
   - a card with two logged texts;
   - two cards sharing a text.

   A filter that removes every line proves nothing and never crashes. Task 1: `test_split_simultaneous_firings_are_unordered`, `test_card_with_two_texts_is_skipped`, `test_shared_text_is_skipped`, `test_order_filter_removing_everything_proves_nothing`.
4. **A proof covers only the timings the graph offers.** HOB-023 (Task 3) runs before Gate A, and Gate A checks each narrowed instant or activation against the graph.
5. **Old puzzle files** without `timing` load, and every timing difference reads "timing not recorded". Task 4: `a file without timing proves nothing`.

---

### Task 0: Baseline rows (controller, before any code)

- [ ] **Step 1: Write the turns files.** Build two from `data/puzzles/HOB-ids.json` and each puzzle file's `seed`: 21 puzzles use seed 1, 22 use seed 2. Put them in a scratch folder outside `data/expert-lines/`.
- [ ] **Step 2: Run the baseline** at this branch's base (no code changes yet), once per seed:
  `python -m wtp expert-lines --set HOB --turns <file> --seed <s> --out <scratch>/base-seed<s>.jsonl --jobs 6`
  Never run it without `--out`.
- [ ] **Step 3: Check the baseline against the puzzles.** Each pinned row's `path` must equal its puzzle's `expert_path`. Record any that don't in the ledger. This baseline, not the older 4a/3d files, is what Gate A compares against.

### Task 1: The timing pass (`matching.py`)

**Files:**
- Modify: `pipeline/src/wtp/matching.py`:
  - `Recorded` (~line 73): new field `log`;
  - `logged_activations`/`logged_triggers` (~252–290) and `recorded_turn` (~301): fill `log`;
  - new functions after `match_lines` (~line 595).
- Test: `pipeline/tests/test_matching.py`

**Read first:**
- The design's 4b-1 section.
- `matching.py`:
  - the module docstring, and lines 32–106 (`Progress`, `_PAST_ATTACKS`, `Recorded`);
  - ~252–350 (`logged_activations`, `logged_triggers`, `recorded_turn`);
  - ~447–535 (`option_progress`, `fired_progress`);
  - `end_matches` (~566);
  - `match_lines` (~595–647), the walker to mirror.
- forge-helper/README.md, "Firings" (the union rule).
- `pipeline/tests/test_matching.py`'s graph fixtures, for their style.

**Interfaces:**

*Produces:*
- `Recorded.log: tuple[tuple[str, str], ...] | None = None`. The active player's logged ability texts (triggers and activations) as `(owner card name, normalised text)`, in game-log order (the order of `t.<side>_abilities`), with duplicates kept.
  - **Built in one pass:** `recorded_turn` classifies each raw text as `logged_triggers` and `logged_activations` do, keeping its position.
  - **Only one-owner texts:** a text whose owners (the player's cards that could own it) number more than one is left out. Two cards sharing "When this enters, scry 1" give no order.
  - `None` means no order evidence. Hand-built test records keep `None`.
- `SLOTS: dict[str, str]`: phase → slot, as in Global Constraints.
- `SLOT_ORDER: tuple[str, ...]`: the seven slots in turn order.
- `Play = tuple`: a play's identity.
  - A cast or land is `("list", i, k)`: the k-th entry (0-based) of `_lists(rec)[i]`, read from the progress before the option. On 3a graphs only lists 0–3 occur: every node is the expert's.
  - A counted activation is `("act", text, k)`: the k-th use of that logged text on the line.
  - An uncounted activation (`rec.activations is None`) is `("act", card name, ability)`. It lumps several uses together, which is conservative.
  - Lands get a key but are never timed.
- `play_slots(graph: dict, rec: Recorded, lk: Lookups, outcomes: frozenset[Outcome], counts: Callable[[tuple[int, ...] | None], bool], ordered: bool = True) -> dict[Play, frozenset[str]]`.
  - **What it collects:** for each play on a counted line, the slots it is taken in. A line is counted when its end passes `end_matches(..., triggers=False)`, `outcome(state, lk) in outcomes`, `counts(checkpoint)` is true, and (if `ordered`) the order filter keeps it.
  - **The walk:** the same transitions as `match_lines` (`option_progress`, then `fired_progress`, and the same checkpoint rule), starting from `root_fired`.
  - **Memo:** states keyed `(nid, progress, attacked, checkpoint, seen, group)`. `seen` and `group` are the order filter's (below), and both are nearly functions of `progress`, so the cost stays linear.
  - **Two passes, never path enumeration:** a forward pass collects states and edges, and a backward pass marks the states that reach a counted end. Only plays on edges between marked states count. The docstring says this is what keeps it linear on a 700-node graph.
- `path_plays(graph: dict, path: tuple[int, ...], rec: Recorded, lk: Lookups) -> list[tuple[Play, str] | None]`: per position of `path`, `(play, slot)` when the option is a priority `cast` or `activate`, else `None`. It uses the same keying as `play_slots`.

*The order filter*: a departure from the README's "never edge by edge", so `play_slots`' docstring says why it is safe.

- **Decision groups:** a group runs from one `priority` option through every non-priority edge after it (`trigger_order`, `targets`, `payment`, ...), up to the next `priority` or `attackers` node. Simultaneous triggers that the helper spreads over those edges fall in one group. Events within a group are unordered.
- **Events:**
  - A group's events are its activations' logged texts, plus, for each firing taken one at a time, the active player's newly credited text (diff `fired_progress([f])`'s `trigs`, never `other_trigs`).
  - Each event is keyed `(firing's card, text)`, and only when that pair is in `rec.log`.
  - A firing of a card that owns two or more texts in `rec.log` gives no event, which keeps the design's "either text" rule.
  - `root_fired`'s events seed `seen` before the first group.
- **The rule:**
  - `first[e]` is the first index of `e` in `rec.log`.
  - When a group closes, each of its events `e` not yet in `seen` contradicts the log if some `s` in `seen` has `first[s] > first[e]`. A contradicting group's last edge is not followed.
  - Then `seen |= group events`.
  - `rec.log is None` or `ordered=False` disables the filter.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_matching.py`, on small synthetic graphs (`TST` names):
  - `test_slots_from_phases`: every phase in the Global Constraints table maps to its slot, and `SLOT_ORDER` has the seven in turn order.
  - `test_unattacked_creature_is_unproven`: Bear can be cast in MAIN1 or MAIN2, no attack, both ends equal to the record. Expected: `play_slots(...)[("list", 1, 0)] == {"main1", "main2"}`.
  - `test_attacker_cast_first_is_proven`: a haste creature the record shows attacking gives `{"main1"}`.
  - `test_removal_before_blocks_gives_two_slots`: removal on a would-be blocker fits MAIN1 or COMBAT_DECLARE_ATTACKERS. Expected: `{"main1", "before_blocks"}`.
  - `test_two_copies_are_two_plays`: two Bears, record `creatures=("Bear", "Bear")`. Lines cast the first in MAIN1 and the second in MAIN2, or both in MAIN1. Expected: `("list", 1, 0)` gives `{"main1"}` and `("list", 1, 1)` gives `{"main1", "main2"}`.
  - `test_activation_key`: `("act", text, 0)` appears in both `play_slots` and `path_plays`.
  - `test_counts_filters_checkpoints`: one play under two checkpoints, with `counts` accepting one, gives only that checkpoint's slots.
  - `test_outcomes_union`: two outcomes in `outcomes`, each reachable in a different slot, give both slots.
  - `test_unfired_ends_count`: an end failing only the trigger check contributes.
  - `test_log_order_prunes_late_cast`: the HOB-009 shape.
    - Setup: `rec.log == (("Instructor", enters), ("Raider", combat damage))`. A MAIN1 cast fires the enters trigger before the combat-damage firing; a MAIN2 cast fires it after.
    - Expected: `{"main1"}`. With `ordered=False`: `{"main1", "main2"}`.
  - `test_split_simultaneous_firings_are_unordered`: two simultaneous firings spread over a `trigger_order` edge and a `targets` edge, in the order opposite to the log, never prune.
  - `test_card_with_two_texts_is_skipped`: a card with two logged texts never prunes, even when one text is already credited.
  - `test_shared_text_is_skipped`: two cards that can own one logged text leave it out of `log`.
  - `test_repeated_texts`: log (B, A, B) keeps a line that fires B, then A, then B again.
  - `test_delayed_trigger_orders_where_it_fires`: a delayed trigger created in MAIN1 that fires at END_OF_TURN is an event in the end step's group.
  - `test_root_fired_seeds_seen`: a `root_fired` firing logged after a main-phase event prunes nothing.
  - `test_order_filter_removing_everything_proves_nothing`: a log no line can satisfy gives `{}`, without error.
  - `test_path_plays_keys_match`: every line of `test_two_copies_are_two_plays` keys the same as `play_slots`.
  - `test_recorded_log_keeps_order`: `recorded_turn` on a fixture whose `user_abilities` lists trigger B, activation A, trigger B gives `log` in that order, normalised. Use `test_matching.py`'s existing `recorded_turn` fixtures.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest tests/test_matching.py -q`
  Expected: the new tests FAIL; the existing tests pass.

- [ ] **Step 3: Implement** the Interfaces.
  - **What stays unchanged:** `option_progress`, `fired_progress`, `Progress` and `match_lines`, which `history.replay_turn` shares.
  - **Refactor allowed:** `logged_triggers`/`logged_activations` may gain the raw position or share a classifier, if their existing callers' results are unchanged.

- [ ] **Step 4: Run the tests to verify they pass**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest -q`
  Expected: all pass; `test_history.py` is unchanged.

- [ ] **Step 5: Commit**
  `git commit -m "feat: collect each play's timing slots across every fitting line"`

### Task 2: `timing` from the pin to the puzzle file

**Files:**
- Modify: `pipeline/src/wtp/lines.py`:
  - `Verdict` (~line 33): new fields after `uncompared`;
  - `expert_line` (~line 200–313): keep the counted graphs and compute timing on each `pinned` return.
- Modify: `pipeline/src/wtp/cli.py`:
  - `_blank_row` (~line 126): `"timing": {}`, `"timing_conflicts": []`, `"order_narrowed": []`;
  - `_expert_turn`'s row (~line 233): the same three fields.
- Modify: `pipeline/src/wtp/puzzle.py` (`build_puzzle`, ~line 136): `"timing": row.get("timing", {})`, right after `"uncompared"`. This keeps `grade.with_grade`'s byte identity.
- Modify: `docs/puzzle-format.md`: document `timing` beside `uncompared`.
- Modify: `forge-helper/src/test/java/wtp/helper/CombatTest.java`: one test (Step 5).
- Test: `pipeline/tests/test_lines.py`, `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_cli.py`.

**Read first:**
- Task 1's Interfaces.
- `lines.py` lines 20–80 and 121–313:
  - `expert_line` and `_narrow`;
  - how `found` collects `(line, graph, hyp)`, counting only lines whose checkpoint's `block_key` is in `hyp`;
  - the three `pinned` returns: plain, `counter_fallback`, `later_turns`.
- `pipeline/tests/test_lines.py`'s fixtures and `pipeline/tests/fake_helper.py`.

**Interfaces:**

*Consumes:* `play_slots`, `path_plays`, `SLOT_ORDER` (Task 1).

*Produces:*
- `Verdict.timing: tuple[tuple[int, tuple[str, ...]], ...] = ()`: per position in `path` of a cast or activation (never a land), the slots that fit, in `SLOT_ORDER`. Only positions whose set contains the pinned line's own slot.
- `Verdict.timing_conflicts: tuple[int, ...] = ()`: positions whose set lacks the pinned line's own slot (possible only through the order filter). Left out of `timing`; the gate lists them.
- `Verdict.order_narrowed: tuple[int, ...] = ()`: positions whose set with `ordered=True` is smaller than with `ordered=False`. The order filter hasn't been measured, so Gate A audits these first.
- Row fields:
  - `timing`: an object `{"<position>": [slots]}`;
  - `timing_conflicts`, `order_narrowed`: lists.
- Puzzle field: `timing`.

*Which graphs and outcomes count* (design, "Which lines count"):
- **Without attackers:** the AI graph, with `counts = lambda cp: True`.
- **With attackers:** every hypothesis graph built in the loop, each with its *own* `hyp`. Store `(g, hyp)` pairs, or bind at definition (`lambda cp, hyp=hyp: block_key.get(cp or ()) in hyp`); a late-bound `hyp` judges every graph by the last one.
- **Outcomes:**
  - the plain pin: `{its outcome}`;
  - `later_turns`: `{settled}`;
  - `counter_fallback`: all of `outcomes`, since they differ only in where the counter went and all fit the record.
- **Union and positions:** union the per-play sets over the counted graphs. The positions come from walking the pinned `path` with `path_plays` on the verdict's final graph. Option indices survive `_narrow`.

*Timing never changes* a verdict's `reason`, `path` or `block_overrides`. One helper computes it per `pinned` return: `_with_timing(v: Verdict, graphs: list[tuple[dict, Callable]], outcomes: frozenset[Outcome], rec, lk) -> Verdict`.

- [ ] **Step 1: Write the failing tests**
  - In `test_lines.py`:
    - `test_pinned_verdict_has_timing`: a no-attack fake graph where the cast fits MAIN1 only gives `v.timing == ((pos, ("main1",)),)`.
    - `test_timing_unions_every_counted_graph`: an attacking turn with two block keys and two hypothesis graphs whose overrides differ for the judged line's key.
      - The pump fits before blocks under one graph's counted checkpoint and after blocks under the other's; the pinned line casts it before blocks.
      - Expected: `v.timing == ((pos, ("before_blocks", "blocks")),)`.
      - A late-bound `hyp` must fail this test.
    - `test_counter_fallback_counts_every_outcome`: two outcomes that differ only in where the counter went, each with a different slot for a cast, give both slots.
    - `test_later_turns_counts_the_settled_outcome`.
    - `test_timing_conflict_is_listed`: a log that rules out the pinned line's slot gives `v.timing_conflicts == (pos,)` and no entry in `timing`. `v.reason`, `v.path` and `v.block_overrides` equal those of the same call with `log=None`.
    - `test_order_narrowed_is_listed`.
    - `test_land_is_never_timed`.
  - In `test_puzzle.py`:
    - `test_timing_copied_after_uncompared`: checks key order and value;
    - `test_row_without_timing` gives `{}`.
  - In `test_cli.py`: the `expert-lines` row test sees the three fields, and `_blank_row` has their empty values.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest tests/test_lines.py tests/test_puzzle.py tests/test_cli.py -q`
  Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the Verdict fields, `_with_timing`, the counted-graph bookkeeping in `expert_line` (all three `pinned` returns), the row fields, the puzzle field and the puzzle-format.md paragraph.
  - **The paragraph's wording:** `timing` maps a position in `expert_path` (a cast or activation) to the steps of the turn the play fits in on every line that fits the record. The site flags a play the user made in a step outside that set, and compares nothing within it.

- [ ] **Step 4: Run the tests to verify they pass**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest -q`
  Expected: all pass.

- [ ] **Step 5: Pin simulated blocks after an early trick.** The design says this is already true, so this step adds a test only.
  - **The test:** in `CombatTest.java`, beside `blockKeyIgnoresWhichLandIsTapped` (~line 332), add `blockKeyChangesWithAPumpBeforeBlocks`. A pump instant cast in the declare-attackers step changes `View.blockKey` from the unpumped declaration's, and an override keyed on the unpumped key isn't applied (the AI blocks).
  - **Before writing it:** read forge-helper/NOTES.md, and append "Plan 4b-1 Task 2 findings" if anything is learned.
  - **Run:** `cd forge-helper && mvn -q test -Dtest=CombatTest`. Expected: pass with no code change. If it fails, stop and report: the design assumed it.

- [ ] **Step 6: Commit**
  `git commit -m "feat: the pinned line's fitting timings reach the puzzle file"`

### Task 3: HOB-023, Desolation Prowler's pump after attacks (site)

This runs before Gate A: a timing proof covers only the priority windows the graph offers.

**Files (expected; the debugging decides):**
- Modify: `site/src/lib/interact.ts` and/or `site/src/components/Board.svelte`
- Test: `site/src/lib/interact.test.ts` or `site/src/components/Board.test.ts`

**Read first:** superpowers:systematic-debugging, and `interact.ts` (`cardOptions`, `castOptions`, `otherOptions`, `selectable`; 128 lines).

**What's known:**
- **The graph offers the pump.** In HOB-023, attacking with an unpumped Prowler (card 39) leads to a `priority` node in `COMBAT_DECLARE_ATTACKERS` with `activate` and `pass`. Passing reaches a `priority` node in `COMBAT_DECLARE_BLOCKERS`, which offers `activate` again.
- **So the fault is in the site:** something stops it offering `activate` on an attacking creature in combat. One suspect: a creature drawn in its attack position isn't clickable for its abilities.
- **If the cause turns out to be in the helper** (a combat window missing in some other shape), stop and report. That would change what Gate A can prove.

- [ ] **Step 1: Reproduce** with a synthetic `TST` puzzle of that shape. A failing test asserts that at the combat priority node the attacking creature's `activate` is reachable through the board's click handling: `cardOptions` for its ID is non-empty, and the Board test's click on it takes the option.
- [ ] **Step 2: Find the cause and fix it at the source.** Name the cause in the commit message.
- [ ] **Step 3: Verify.**
  - `cd site && npm run check` passes.
  - A headless screenshot of HOB-023 after attacking shows the pump reachable (docs/workflow.md, UI check).
- [ ] **Step 4: Commit**
  `git commit -m "fix: <cause>, so an attacking creature's ability can be activated in combat"`

### Task 4: The site flags a timing outside the set (and HOB-025's label)

**Files:**
- Modify: `site/src/lib/puzzle.ts` (`Puzzle` type, ~line 84): `timing?: Record<string, string[]>`.
- Modify: `site/src/lib/text.ts`, beside `phaseStep` (~line 159): `slotOf(phase: string): string | undefined` and `SLOT_TEXT`. `slotOf` matches phases the way `STEPS` does (~line 144), so the long and short names (`COMBAT_DECLARE_ATTACKERS`, `DECLARE_ATTACKERS`) both work.
- Modify: `site/src/lib/compare.ts`:
  - `Decision` (~line 6) gains `fits?: string[]`. `decisions` (~line 80) sets it only on the expert's path, for steps in `p.timing`. `decisions` is also called for the user's path and from `realBlocks`.
  - `makeRow` (~lines 284–302): the phase note at ~line 293 is replaced by the rule below.
- Test: `site/src/lib/compare.test.ts`

**Read first:**
- `compare.ts` lines 1–60, 170–200 (`pair`) and 270–330;
- `compare.test.ts`'s fixture helpers;
- `text.ts`'s `STEPS`/`phaseStep` (~144–160).

**Interfaces:**

*Consumes:* the puzzle field `timing` (Task 2).

*The rule* applies only to a row pairing your cast or activation with the expert's, and only when its status is already `same` or `different`. It never touches `ungraded`. Your slot is `u`; the expert's set is `S` (`expert.fits`).
- **`S` known and `u ∉ S`:** the row is `different`, counted. The note `You: <u text>. Expert: <S texts joined " or ">` is appended to any other note.
- **`S` known and `u ∈ S`:** no timing difference. If your slot differs from the expert's own, add `(timing not recorded: not compared)`.
- **`S` unknown** (no `timing` entry, or an old file): if the slots differ, add `(timing not recorded: not compared)`. Status as today.
- **Only one side made the play:** no timing.

*HOB-025:* a pair where either side is `ungraded` stays `ungraded` and reads "Not graded". Commit 7d2d747 should already do this, so this task pins it with a test. If the test fails, fix the cause.

- [ ] **Step 1: Write the failing tests** in `compare.test.ts`:
  - `a timing outside the set is different`: the expert in MAIN1 with `timing: {k: ["main1"]}`, you in MAIN2. Expected: `different`, `counted`, note contains `You: main 2. Expert: main 1`.
  - `a timing inside a two-slot set is not compared`: `timing: {k: ["main1", "before_blocks"]}`, you in COMBAT_DECLARE_ATTACKERS. Expected: `same`, note contains `timing not recorded: not compared`.
  - `after blocks is outside before-blocks removal`: the same set, you in COMBAT_DECLARE_BLOCKERS. Expected: `different`, note contains `Expert: main 1 or combat, before blocks`.
  - `the three after-blocks slots differ`: `blocks`, `first_strike` and `after_damage` against each other, with singleton sets, are `different`.
  - `a file without timing proves nothing`: no `timing` key, slots differ. Expected: `same`, labelled.
  - `timing never overrides ungraded`: an `ungraded` pair with a `timing` entry stays `ungraded`.
  - `two copies in different slots pair by slot`: the expert casts Bear in MAIN1 and Bear in MAIN2 (both timed); you do the same. Expected: both rows `same`.
  - `an uncompared scry row reads not graded` (HOB-025's shape): the expert's `order` choice is in `uncompared`, and you kept different cards on top. Expected: `ungraded`.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd site && npx vitest run src/lib/compare.test.ts`
  Expected: the timing tests FAIL. Record whether the HOB-025 test already passes.

- [ ] **Step 3: Implement** `slotOf`, `SLOT_TEXT`, `Decision.fits` and the rule.
  - **Two copies:** `pair` should prefer, among equal decisions, the one in the same slot.

- [ ] **Step 4: Run the site's checks**
  Run: `cd site && npm run check`
  Expected: svelte-check reports 0 errors, and all vitest tests pass.

- [ ] **Step 5: Commit**
  `git commit -m "feat: the site flags a play made outside the expert's fitting timings"`

### Gate A: Timing on the 43 puzzles (stop)

- [ ] **Step 1: Re-run.** Use Task 0's turns files, with `--out <scratch>/seed<s>.jsonl`.
  - **Compare with the baseline,** ignoring `seconds`, `timing`, `timing_conflicts` and `order_narrowed`.
  - **Expected:** identical. Any other difference stops the gate.
- [ ] **Step 2: Report.**
  - **Coverage:**
    - casts and activations on the 43 expert lines;
    - how many have a one-slot set, per slot;
    - how many have a smaller set than all seven, and the commonest sets.
  - **Conflicts:** every `timing_conflicts` entry (none expected).
  - **The filter's effect:** every `order_narrowed` entry, with the puzzle, the play and both sets. The user audits these first.
  - **HOB-009:** is Patient Instructor's cast `["main1"]`?
- [ ] **Step 3: Check the graph offers the alternatives.** For each instant or activation whose set has fewer slots than the card could legally be played in: from the expert's path, does the graph offer that card or ability in each missing slot where it was castable and affordable? A missing offer means the proof is the graph's gap, not the record's. List any.
- [ ] **Step 4: Measure the log order** (scratch script; `data/` may be read here). On the seed-1 50-turn all-candidates rows' games, count turns where `user_abilities` puts:
  - an upkeep, draw-step or Saga chapter trigger after a main-phase activation;
  - a creature's enters trigger after its own attack trigger.

  Report both counts. These should be near 0. If they aren't, the filter is off (`ordered=False`) until the user rules.
- [ ] **Step 5: Regenerate the puzzles** from the new rows with `wtp puzzles --held-up` into `site/public/puzzles/`. Compare them with the current files: identical except `timing`.
- [ ] **Step 6: The user audits** the narrowed plays on real puzzles (`wtp show`, or the site's comparison). Record the rulings in the ledger. Stop.

### Task 4b: A legendary's short name is the card itself (amendment, from Gate A)

**Why:** Gate A's order filter narrowed nothing, and HOB-009's Patient Instructor came out `main1, main2`, not `main1`. Bilbo, Luckwearer's loot trigger reads "Whenever **Bilbo** deals combat damage…", but `normalise` only turns the full name and "this creature" into `~`, so the logged text matches no card. The trigger check (`fired_progress`) skips it, which is lenient, and the order filter loses it. The user ruled to fix it now (2026-11-04).

**Amendment reviews (2026-11-04), both "ready with changes", folded in below:**
- **Technical:**
  - where the short names are computed;
  - multi-face names;
  - stop-words;
  - the full name before the short one;
  - the funnel needs the 50-turn samples, not only the 43 turns.
- **Limited:**
  - cut at the earliest separator ("Bolg of the North" holds " the ");
  - no possessive short names;
  - match short names case-sensitively;
  - limit it to legendaries (non-legendary cards never shorten their own name);
  - a list of short names for the user to look over.

**Files:**
- Modify: `pipeline/src/wtp/matching.py`:
  - `normalise` (~line 160), whose signature changes;
  - a new `short_names`;
  - every caller of `normalise` (grep `normalise(`): `matching.py` (~187, 204, 230, 279–284, 501), `history.py` (~991, 993) and `grade.py` (~115, 170).
- Test: `pipeline/tests/test_matching.py`; `test_history.py` and `test_grade.py` where a caller's behaviour is pinned.

**The rule.**
- **The helper:** `short_names(face: str, type_line: str) -> tuple[str, ...]`, a pure function. `face` is one face's name and `type_line` that face's own type line. For a multi-face card, split them as `matching.py` ~397 does (`zip(o.faces, o.type_line.split(" // "))`), and never use the joined "A // B" name.
- **Not legendary:** it returns `()`.
- **Candidates for a legendary:**
  - the part before the earliest of ", ", " the " and " of ", taken by position in the name: Bilbo, Luckwearer → Bilbo; Gollum the Abandoned → Gollum; Bolg of the North → Bolg; Thranduil, the Elvenking → Thranduil;
  - the first word, when the name has two or more words: Dáin Ironfoot → Dáin; Bilbo Baggins, Burglar → Bilbo, as well as "Bilbo Baggins".
- **Dropped candidates:**
  - one equal to the full name;
  - one starting with "The";
  - one ending in "'s" (Thrór's Map);
  - one whose lower-case form is a stop-word: the, a, an, at, when, whenever, add, target, of.
- **`normalise(text, card_name, short=())`:**
  - The full name is replaced first, then each short name, longest first. So "Sting, Bilbo's Sword" matches as a whole.
  - Short names match **case-sensitively** and before lower-casing, so "Lord" never matches the word "lord".
  - Whole-word matching as today: "Bilbo's" becomes "~'s".
  - Accents are kept on both sides.
  - Callers pass the owner's short names; each candidate owner is normalised only with its own.
- **Ambiguity:** a wrong extra owner only adds to `owners`, which can reject a turn (`_ambiguous`) but never wrongly keep one.

- [ ] **Step 1: Write the failing tests** (TST names):
  - `test_legendary_short_name_is_self`: a legendary "Tstbo, Luckwearer" whose oracle reads "Whenever Tstbo deals combat damage to a player, draw a card, then discard a card." Its logged "Whenever CARDNAME deals combat damage…" classifies as that card's trigger.
  - `test_short_names` covers the forms:
    - the comma, " the " and " of " forms;
    - Bolg's shape (" of " before " the ");
    - the first word, alongside the longer prefix;
    - a one-word name gives `()`;
    - a "The" name, a possessive and a stop-word first word are dropped;
    - a non-legendary card, with or without a comma, gives `()`.
  - `test_full_name_before_short`: "Tstng, Tstbo's Blade" with text "Tstbo" keeps "Tstbo", and "Tstng" becomes `~`.
  - `test_short_name_is_case_sensitive`: the short name "Lord" leaves the word "lord" alone.
  - `test_possessive_short_name`: "Tstbo's" becomes "~'s".
  - `test_adventure_face_gets_no_short_name`: the non-legendary face of a legendary creature.
  - `test_log_order_prunes_with_short_name`: the HOB-009 shape with a short-name owner gives `{"main1"}`.
  - `history._shows` matches a Forge ability text that uses the short name.
- [ ] **Step 2:** Run them to see them fail. Implement. Run the full pipeline suite.
- [ ] **Step 3: Commit:** `fix: a legendary's short name in its own text is the card itself`.
- [ ] **Step 4: Re-gate (controller).**
  - **Baselines:** before Task 4b's code, run the seed-1 50-turn samples (simple and all) at the current head, into the scratch folder.
  - **After:** re-run Gate A's Step 1 (the 43 turns, against Task 0's baseline) and both 50-turn samples (against their new baselines).
  - **Expected:** the rows are identical apart from the four timing fields. Any changed pin, path or reject reason stops the gate, and the user rules on it. The trigger check is now stricter and correct, so a change can be a real improvement.
  - **Short-name list:** every legendary in the set, with its short names and the number of times each appears in its own oracle text, for the user to look over.
  - Repeat Gate A's Steps 2, 3 and 5.

### Task 5: Castable cards beside the hand (HOB-029) and the P/T badge (HOB-031) (site, one implementer)

Both touch `Card.svelte` and `Board.svelte`'s hand, so they share one implementer and one review.

**Files:**
- Modify: `site/src/components/Card.svelte` (the badge rule, ~lines 28–41).
- Modify: `site/src/components/Board.svelte` (the hand fan, and `zones` ~lines 495–540).
- Possibly modify: `forge-helper/src/main/java/wtp/helper/View.java`, if HOB-031's cause is the helper's view. In that case read forge-helper/NOTES.md first, and append "Plan 4b-1 Task 5 findings".
- Test: `site/src/components/Board.test.ts`

**Read first:**
- superpowers:systematic-debugging;
- `Card.svelte` lines 1–70;
- `Board.svelte`'s hand snippet and `zones` (~495–540);
- `docs/mockups/arena/`, the visual reference.

**HOB-031: the P/T badge.**
- **What's known:** in HOB-031's root view, Bard's Company (printed 2/3, "Other creatures you control get +1/+1") is in the expert's hand with `power: 4, toughness: 3`, and the site badges it 4/3.
- **Find** why Forge reports 4.
- **The rule, whatever the cause:** the badge shows on the battlefield only. Anthems and pumps don't apply in hand, graveyard, exile or on the stack.
  - **Exception:** a card whose printed P/T in `cards` contains `*` (defined by its own text, such as "power equal to the cards in your hand") shows Forge's value in any zone.
- **If the helper's view is wrong,** also fix it there, with a Java test, since the pipeline's matching reads view P/T too.

**HOB-029: castable cards beside the hand.**
- **The rule is based on the graph's options, not on keywords.** A card that has a `cast` or `play_land` option at this priority node, and sits in exile, the graveyard or the library, also sits at the right end of the hand fan. That covers adventure, flashback, impulse draw (lands too), plot, escape and casting from the top of the library.
  - It is set slightly apart, tagged by where it is: "On an adventure" (`on_adventure`), "From exile", "From graveyard", "From library".
  - It is clickable and draggable like a hand card.
- **Its pile** keeps it, with the glow.
- **Graveyard activations** (unearth, scavenge) are not casts. They keep only the graveyard pile's glow, so they don't read as cards in hand.
- **Visual check:** a screenshot beside the Arena reference.

- [ ] **Step 1: Write the failing tests** in `Board.test.ts`:
  - `no P/T badge off the battlefield`: a hand card and a stack card whose view P/T differs from printed;
  - `a battlefield card still gets its badge`;
  - `a star P/T card shows its value in hand`;
  - `a castable adventure card in exile is shown beside the hand with its tag`, and clicking it takes the cast option;
  - `a land playable from exile is shown beside the hand`;
  - `an exiled card with no option is not beside the hand`;
  - `a graveyard activation is not beside the hand`.
- [ ] **Step 2: Run them**
  Run: `cd site && npx vitest run src/components/Board.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Debug HOB-031's cause** (record it in the ledger), then implement both rules.
- [ ] **Step 4: Verify.**
  - `cd site && npm run check` passes.
  - The layout-stability check from 4a Task 14 passes on all puzzles.
  - Headless screenshots of HOB-029 (Bilbo on an adventure) and HOB-031 are looked at beside the Arena reference by the implementer and the controller.
- [ ] **Step 5: Commit**
  `git commit -m "fix: P/T badge only in play; cards castable from other zones beside the hand"`

### Task 6: Docs

**Files:** `docs/roadmap.md`; `docs/pipeline-notes.md` (Gate A's log-order measurement, and Task 5's cause if it is a Forge fact).

- [ ] **Step 1: Update the roadmap.**
  - **The 4b row:** 4b-1 done, with Gate A's numbers.
  - **"For plan 4b":** tick "Prove timing and order". The fitting slots are graded, and order within a slot is not compared.
  - **"From plan 3d's Gate 2":**
    - tick HOB-023, HOB-025, HOB-029 and HOB-031;
    - rewrite HOB-028 as a known limit: the grade counts weak or nonsensical alternatives as real choices (Gathering of Darkness amassing with an empty graveyard; Stir Up Trouble sacrificing Dáin), left to the user's review in part 2's select step.
- [ ] **Step 2: Commit**
  `git commit -m "docs: roadmap, plan 4b-1 done"`

### Task 7: Forge's upstream fix for Bard's Company (amendment, from Task 5)

**Why:** Task 5 found HOB-031's cause. Forge 2.0.15's script `forge-gui/res/cardsfolder/b/bards_company.txt` says `PT:4/3`; the printed card is 2/3. Forge plays it as a 4/3, so every simulated combat with it in play is wrong, including the history rebuild's replay of earlier turns. It is Forge issue #12150, fixed upstream by commit `2f90918a90204b4fa20221920b0afe5b3dceb4f9` (2026-10-06, "fix(cards): correct three scripts that disagree with the printed card (#12153)"). Our pin, `forge-2.0.15`, is from 2026-09-28, and no release has come out since. The user ruled (2026-11-04) to apply the official fix on top of the pinned release.

**Amendment reviews (2026-11-04), both "ready with changes", folded in below:**
- **Technical:** no rebuild is needed (confirmed: `CardStorageReader` reads `cardsfolder.zip` only if it exists, and neither the jars nor `~/.m2` embed card scripts); the reverse check sits in an `if` under `set -e`, before the `mvn` line; a startup guard in Python, since an existing `vendor/forge` on another computer never gets the patch otherwise; take the patch from git by its hash, not GitHub's `.patch` page; regenerate into scratch first.
- **Limited:** the history rebuild replays earlier turns, so rows can change in any game where the card was in play for either player, up to the puzzle turn plus 2; any unexplained change stops the gate; the user also sees new pins and unpins and changed expert lines; a two-creature test; check the other two patched cards are absent from HOB.

**Files:**
- Create: `forge-helper/patches/2f90918a90-card-scripts.patch`, the upstream commit verbatim. It touches three card scripts: Bard's Company (`PT:2/3`), Voice of Victory (type Bard) and Yip Yip! (targets a creature you control). Take the whole commit, not just one hunk, so the patch is exactly what Card-Forge published.
- Modify: `forge-helper/setup-forge.sh`, after the commit check (~line 31) and before the `mvn` line: apply every `forge-helper/patches/*.patch` in name order with `git -C vendor/forge apply`. Skip a patch already applied (`git apply --reverse --check` succeeds, tested inside an `if` so `set -e` doesn't abort). Fail loudly if a patch applies neither way.
- Modify: `pipeline/src/wtp/forge.py`, `ForgeHelper.__enter__` (~line 65), and `paths.py` if a `forge_patches()` path helps: when the helper runs against the real checkout (default `cwd`), check each patch is applied with `git -C <checkout> apply --reverse --check <patch>` (fixed argument list, no shell), once per process (cache the result). If one isn't, raise `HelperError` saying "Forge patch <name> not applied: re-run forge-helper/setup-forge.sh". A custom `cmd`/`cwd` (tests' fake helpers) skips the check.
- Modify: `CLAUDE.md`, the Forge line under Security and safety: "Get Forge only from the official Card-Forge repository at a pinned release, built from source, plus official Card-Forge fix commits kept as patches in `forge-helper/patches/` (each named by its upstream commit); never use prebuilt engine bundles from third-party projects."
- Modify: `forge-helper/README.md` (the setup section, ~line 18) and `forge-helper/NOTES.md` (the source line, ~line 6): the pinned release carries these patches; after pulling a new patch, re-run `setup-forge.sh` on every computer.
- Test: `forge-helper/src/test/java/wtp/helper/PositionTest.java` (or a sibling `ForgeTest`): Bard's Company and a Grizzly Bears on the expert's battlefield; the view shows Bard's Company 2/3 and the Bears 3/3 (the lord pumps others, not itself). `pipeline/tests/test_forge.py`: the guard, against a temporary git repo with a synthetic patch, raises when unapplied and passes when applied.

**Getting the patch.** `git -C vendor/forge fetch --depth 2 origin 2f90918a90204b4fa20221920b0afe5b3dceb4f9`, then `git -C vendor/forge format-patch -1 --stdout 2f90918a90204b4fa20221920b0afe5b3dceb4f9 > forge-helper/patches/2f90918a90-card-scripts.patch`. The hash guarantees the content is what Card-Forge published. Read it in full and check that it touches only the three `.txt` card scripts. It is data: never execute it or pass its text to a shell. The fetch must not move `vendor/forge`'s HEAD (check `rev-parse HEAD` after).

- [ ] **Step 1: Write the failing tests** and run them: the Java test fails with Bard's Company at 4/3; the guard test fails (no guard yet).
- [ ] **Step 2: Add the patch, the setup step and the guard.** Run `bash forge-helper/setup-forge.sh` (Maven and the clone are already there), then the tests again: they pass. Run the script a second time: it skips the patch and succeeds.
- [ ] **Step 3: Docs.** CLAUDE.md, README.md and NOTES.md as above.
- [ ] **Step 4: Commit:** `fix(helper): apply Card-Forge's fix for Bard's Company's P/T on top of 2.0.15`.
- [ ] **Step 5: Re-gate (controller).**
  - **Check** that neither Voice of Victory nor Yip Yip! appears in the HOB card list or any sampled game, so their changes have no effect here.
  - **Re-run** the 43 turns (Gate A's Step 1, against `gateA/re-seed<s>.jsonl`, the rows at fcb7cf3) and both seed-1 50-turn samples (against `gateA/sample-simple-re.jsonl` and `sample-all-re.jsonl`), into a new scratch folder.
  - **Expected:** rows change only in games where Bard's Company was on the battlefield, for either player, from turn 1 through the puzzle turn plus 2. List every changed row: puzzle or turn, and what changed (pin, path, real blocks, `held_up`, reject reason including `ambiguous_history` and `too_many_histories`, grade). A change in a game without the card is listed separately and stops the gate. Any changed pin or path stops the gate for the user.
  - **Regenerate** the puzzles with `wtp puzzles --held-up` into `gateA/puzzles3`, keeping `data/puzzles/HOB-ids.json`'s IDs; compare with `site/public/puzzles/`, then install.
  - **The user audits** HOB-005, HOB-009, HOB-018, HOB-027 and HOB-031 on the site, plus every turn that newly pins or unpins and every puzzle whose expert line, real blocks or `held_up` changed. Stop.

### After Task 7

- **Final whole-branch review,** in two parts: engineering, and a Limited specialist who checks the slots against combat rules.
- **Then** the joint review with the user on real puzzles, and the PR (docs/workflow.md, steps 5 and 6).
- **Next:** 4b-2's plan is written once this one is merged.
