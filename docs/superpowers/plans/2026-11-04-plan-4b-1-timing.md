# Plan 4b-1: Timing graded where proven, and 3d's Gate 2 fixes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grade *when* the expert cast each spell (main 1, combat before blocks, after blocks, main 2, end step) wherever every line that fits the record agrees, and fix four Gate 2 bugs (HOB-023, HOB-025, HOB-029, HOB-031).

**Architecture:**
- **The timing pass:** a new pass in `matching.py` walks a graph as `match_lines` does. It keeps every state that can reach a matching end and collects, for each of the expert's plays, the set of *slots* it is taken in across all of those lines. The ability log's order prunes the lines this pass counts, and only these.
- **Feeding the puzzle:** `lines.expert_line` runs the pass over every graph it counted lines from and unions the sets. It turns the result into `timed`: the positions in `expert_path` whose slot is proven. `timed` travels row → puzzle file → site, like `uncompared`.
- **The site:** it grades a proven slot and labels the rest "timing not recorded: not compared".
- **The bugs:** found test-first in the site (and the helper only if a cause lands there).

**Tech Stack:** Python 3 (pipeline, pytest); Svelte 5 + TypeScript (site, vitest). Java only if Task 4's or Task 5's cause is in the helper.

**Spec:** [docs/superpowers/specs/2026-11-04-plan-4b-part-1-design.md](../specs/2026-11-04-plan-4b-part-1-design.md), section "4b-1" and "Claude's calls" (read both first). Project spec: Comparison, Timing, in [the design](../specs/2026-10-23-whats-the-play-design.md).

## Global Constraints

- **CLAUDE.md:** tests test-first with small synthetic fixtures (set code `TST`), never reading `data/`; no set code in source; anything random takes an explicit seed. Comments explain why, never restate the code. Standard library only, no new dependency.
- **Site:** renders puzzle content as text only (no `innerHTML` or similar).
- **Line endings:** the repo is LF. Write files with `write_bytes` or `newline="\n"`; `cli._write_lf` does it for JSON.
- **Full samples only at gates** (docs/workflow.md). Between tasks, run only the tests and the turns a change can touch.
- **Models:** implementers and per-task reviewers run on Sonnet; the plan reviews and the final review on Opus.
- **Puzzle format:** stays `"format": 1`. `timed` is additive, and a file without it means "no timing proven". It is documented in docs/puzzle-format.md.
- **Pins never change.** No task may change which turns pin or which line is pinned. The ability-log order is used for timing only (design, "Claude's calls").
- **Wording:**
  - Slot names in data: `main1`, `before_blocks`, `after_blocks`, `main2`, `end`.
  - Shown on the site as: "main 1", "combat, before blocks", "combat, after blocks", "main 2", "end step".
  - The unproven label: "timing not recorded: not compared" (spec wording).

## Review Focus

1. **A trick cast before blocks must not read as proven when a line casting it after blocks fits under another block declaration.** The two lines sit under different checkpoints, and possibly in different hypothesis graphs. Task 2: `test_timing_unions_every_counted_graph`.
2. **Two copies of one card.** Bear in main 1 and Bear in main 2 are two plays, keyed by their place in the recorded list. A line that swaps them must not make either look proven. Task 1: `test_two_copies_are_two_plays`.
3. **A creature that was cast but didn't attack proves nothing** about main 1 against main 2. Both lines fit, so neither slot is proven. Task 1: `test_unattacked_creature_is_unproven`.
4. **The order filter must be lenient.** Firings on one edge are unordered among themselves, and a firing that credits two logged texts (a card with two triggers) is skipped. A filter that removes every line leaves the plays unproven, never crashes. Task 1: `test_same_edge_firings_are_unordered`, `test_two_text_firing_is_skipped`, `test_order_filter_removing_everything_proves_nothing`.
5. **Old puzzle files** without `timed` load, and every cast reads "timing not recorded". Task 3: `a file without timed proves nothing`.

---

### Task 1: The timing pass (`matching.py`)

**Files:**
- Modify: `pipeline/src/wtp/matching.py`:
  - `Recorded` (~line 73): new field `log`;
  - `recorded_turn` (~line 301): fill it;
  - new functions after `match_lines` (~line 595).
- Test: `pipeline/tests/test_matching.py`

**Read first:**
- The design's 4b-1 section.
- `matching.py`: the module docstring and lines 32–106 (`Progress`, `_PAST_ATTACKS`, `Recorded`), `logged_activations`/`logged_triggers`/`recorded_turn` (~252–350), `option_progress`/`fired_progress` (~447–535), `end_matches` (~566), `match_lines` (~595–647: the walker to mirror).
- `pipeline/tests/test_matching.py`'s graph fixtures, to copy their style.

**Interfaces:**
- **Produces:**
  - `Recorded.log: Names | None = None`: the active player's logged ability texts (triggers and activations), normalised as `logged_triggers` and `logged_activations` normalise them, in game-log order (the order of `t.<side>_abilities`), duplicates kept. `None` means no order evidence; hand-built test records keep `None`.
  - `SLOTS: dict[str, str]`, from node `phase` to slot:
    - `MAIN1` → `main1`;
    - `COMBAT_BEGIN`, `COMBAT_DECLARE_ATTACKERS` → `before_blocks`;
    - `COMBAT_DECLARE_BLOCKERS`, `COMBAT_FIRST_STRIKE_DAMAGE`, `COMBAT_DAMAGE`, `COMBAT_END` → `after_blocks`;
    - `MAIN2` → `main2`;
    - `END_OF_TURN` → `end`.
  - `Play = tuple`, a play's identity:
    - a cast or land is `("list", i, k)`: the k-th entry (0-based) of `_lists(rec)[i]`, read from the progress before the option;
    - a counted activation is `("act", text, k)`: the k-th use of that logged text on the line;
    - an uncounted activation (`rec.activations is None`) is `("act", card name, ability)`.
    - Lands get a key but are never timed (Task 2 drops them).
  - `play_slots(graph: dict, rec: Recorded, lk: Lookups, outcome: Outcome, counts: Callable[[tuple[int, ...] | None], bool]) -> dict[Play, frozenset[str]]`:
    - **What it collects:** for each play on any line whose end passes `end_matches(..., triggers=False)` with `outcome(state, lk) == outcome` and `counts(checkpoint)` true, and that the order filter keeps, the slots it is taken in.
    - **Walk:** the same transitions as `match_lines` (`option_progress`, then `fired_progress`, the same checkpoint rule).
    - **Memo:** states keyed `(nid, progress, attacked, checkpoint, seen)`, where `seen` is the frozenset of log texts met on earlier edges.
    - **Two phases, never path enumeration:** a forward pass collects the states and edges; a backward pass marks the states that reach a counted end. Only plays on edges between marked states count.
  - `path_plays(graph: dict, path: tuple[int, ...], rec: Recorded, lk: Lookups) -> list[tuple[int, Play, str] | None]`: for each position of `path`, `(position, play, slot)` when the option there is a priority `cast` or `activate`, else `None`. It uses the same keying as `play_slots`, so Task 2 can look the play up.
- **The order filter:**
  - An edge's *events* are its activation's logged text, plus each firing's newly credited logged text: the difference of the trigger multisets from `fired_progress`. A firing that credits two or more texts gives no event.
  - With `first[t]` = the first index of `t` in `rec.log`, an event `t` not yet in `seen` contradicts the log if some `s` in `seen` has `first[s] > first[t]`. A contradicting edge is not followed.
  - After the edge, `seen |= events`. Events on one edge are checked only against earlier edges.
  - Texts not in `rec.log` are ignored. `rec.log is None` disables the filter.

- [ ] **Step 1: Write the failing tests** in `pipeline/tests/test_matching.py`, on small synthetic graphs (`TST` names):
  - `test_slots_from_phases`: `SLOTS["COMBAT_DECLARE_BLOCKERS"] == "after_blocks"`, `SLOTS["MAIN1"] == "main1"`.
  - `test_unattacked_creature_is_unproven`: a graph where Bear can be cast in MAIN1 or MAIN2, with no attack and both ends equal to the record. `play_slots(...)[("list", 1, 0)] == frozenset({"main1", "main2"})`.
  - `test_attacker_cast_first_is_proven`: a haste creature that the record shows attacking. Only the main-1 line attacks with it, so the set is `{"main1"}`.
  - `test_two_copies_are_two_plays`: two Bears, record `creatures=("Bear", "Bear")`. Lines cast the first in MAIN1 and the second in MAIN2, or both in MAIN1. `("list", 1, 0)` gives `{"main1"}`, and `("list", 1, 1)` gives `{"main1", "main2"}`.
  - `test_counts_filters_checkpoints`: the same play under two checkpoints, with `counts` accepting only one, gives only that checkpoint's slots.
  - `test_unfired_ends_count`: an end that fails only the trigger check still contributes its slots.
  - `test_log_order_prunes_late_cast`:
    - The HOB-009 shape: `rec.log == ("enters text", "combat damage text")`. Casting Instructor in MAIN1 fires its enters trigger before the attacker's combat-damage firing; casting it in MAIN2 fires it after.
    - Expected: `{"main1"}`. With `log=None`: `{"main1", "main2"}`.
  - `test_same_edge_firings_are_unordered`: two firings on one edge in either order never prune.
  - `test_two_text_firing_is_skipped`: a firing of a card with two logged trigger texts never prunes.
  - `test_order_filter_removing_everything_proves_nothing`: a log no line can satisfy gives `{}`, with no error.
  - `test_path_plays_keys_match`: for each line in `test_two_copies_are_two_plays`, `path_plays` gives the keys `play_slots` uses.
  - `test_recorded_log_keeps_order`: `recorded_turn` on a fixture game whose `user_abilities` lists trigger B, then activation A, then trigger B gives `log == (B, A, B)`, normalised. Use `test_matching.py`'s existing `recorded_turn` fixtures.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest tests/test_matching.py -q`
  Expected: the new tests FAIL (`SLOTS`/`play_slots` not defined); the existing tests pass.

- [ ] **Step 3: Implement** `Recorded.log`, `recorded_turn`'s filling of it, `SLOTS`, `play_slots` and `path_plays`, as specified in Interfaces.
  - **Leave the shared walkers alone:** `option_progress`, `fired_progress`, `Progress` and `match_lines` don't change, since `history.replay_turn` shares them.
  - **Why the docstring matters:** the backward pass is what keeps this linear on a 700-node graph, so `play_slots`' docstring says so.

- [ ] **Step 4: Run the tests to verify they pass**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest -q`
  Expected: all pass, including `test_history.py` unchanged.

- [ ] **Step 5: Commit**
  `git commit -m "feat: collect each play's timing slots across every fitting line"`

### Task 2: `timed` from the pin to the puzzle file

**Files:**
- Modify: `pipeline/src/wtp/lines.py`:
  - `Verdict` (~line 33): new fields after `uncompared`;
  - `expert_line` (~line 213): keep the counted graphs and compute timing on each `pinned` return.
- Modify: `pipeline/src/wtp/cli.py`:
  - `_blank_row` (~line 126): `"timed": []`, `"timing_conflicts": []`;
  - `_expert_turn`'s row (~line 233): both fields.
- Modify: `pipeline/src/wtp/puzzle.py` (`build_puzzle`, ~line 136): `"timed": row.get("timed", [])`, right after `"uncompared"`.
- Modify: `docs/puzzle-format.md`: document `timed` beside `uncompared`.
- Test: `pipeline/tests/test_lines.py`, `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_cli.py`

**Read first:**
- Task 1's Interfaces.
- `lines.py` lines 20–80 and 121–313: `expert_line`, `_narrow`, and how `found` collects `(line, graph, hyp)`, counting only lines whose checkpoint's `block_key` is in `hyp`.
- `pipeline/tests/test_lines.py`'s fake-helper fixtures (`pipeline/tests/fake_helper.py`).

**Interfaces:**
- **Consumes:** `play_slots`, `path_plays`, `SLOTS` (Task 1).
- **Produces:**
  - `Verdict.timed: tuple[int, ...] = ()`: positions in `path` whose play is a cast or activation (never a land) with `slots == {its own slot}`.
  - `Verdict.timing_conflicts: tuple[int, ...] = ()`: positions whose set has one slot, but not the pinned line's own (possible only through the order filter). These are not timed. The gate lists them.
  - Row fields `timed` and `timing_conflicts` (lists), and the puzzle field `timed`.
- **Which graphs count** (the design's "Which lines count"):
  - Without attackers: the AI graph, with `counts = lambda cp: True`.
  - With attackers: every hypothesis graph `g` built in the loop, with `counts = lambda cp: block_key.get(cp or ()) in hyp`, the same rule `found` uses.
  - Union the sets per play over all counted graphs, using the pinned outcome.
  - The positions come from walking the pinned `path` with `path_plays` on the verdict's final graph. Option indices survive `_narrow`, so the path walks there.
- **Timing never changes a verdict's `reason`, `path` or `block_overrides`.** Compute it once per `pinned` return in a helper: `_with_timing(v: Verdict, graphs: list[tuple[dict, Callable]], rec, lk) -> Verdict`.

- [ ] **Step 1: Write the failing tests**
  - `test_lines.py`:
    - `test_pinned_verdict_has_timed`: a no-attack fake graph where only one line fits gives `v.timed == (<its cast position>,)`.
    - `test_timing_unions_every_counted_graph`: an attacking turn with two block keys. The pump is cast before blocks under one checkpoint and after blocks under the other, each in its own hypothesis graph. The pinned line casts it before blocks. Expected: `v.timed == ()`.
    - `test_timing_conflict_is_listed`: an order log that rules out the pinned line's slot gives `v.timing_conflicts == (pos,)` and `v.timed == ()`. `v.reason`, `v.path` and `v.block_overrides` equal those of the same call with `log=None`.
    - `test_land_is_never_timed`.
  - `test_puzzle.py`: `test_timed_copied_after_uncompared` checks key order and value. `test_row_without_timed` gives `[]`.
  - `test_cli.py`: the `expert-lines` row test sees `timed` and `timing_conflicts`; `_blank_row` has both as `[]`.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest tests/test_lines.py tests/test_puzzle.py tests/test_cli.py -q`
  Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the Verdict fields, `_with_timing`, the bookkeeping of counted graphs in `expert_line` (all three `pinned` returns, including the counter fallback and `later_turns` ones), the row fields, the puzzle field and the puzzle-format.md paragraph.
  - **Wording for the paragraph:** `timed` holds positions in `expert_path` whose play's step of the turn (main 1, before blocks, after blocks, main 2, end) every line fitting the record agrees on; the site grades the step of those plays only.

- [ ] **Step 4: Run the tests to verify they pass**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest -q`
  Expected: all pass.

- [ ] **Step 5: Pin simulated blocks after an early trick** (design: already true, so this is a test only).
  - **The test:** in `forge-helper/src/test/java/wtp/helper/CombatTest.java`, next to `blockKeyIgnoresWhichLandIsTapped` (~line 332), add `blockKeyChangesWithAPumpBeforeBlocks`. A pump instant cast in the declare-attackers step changes `View.blockKey` from the unpumped declaration's, and an override keyed on the unpumped key isn't applied (the AI blocks).
  - **Before writing it:** read forge-helper/NOTES.md. Append "Plan 4b-1 Task 2 findings" if anything is learned.
  - **Run:** `cd forge-helper && mvn -q test -Dtest=CombatTest`. Expected: pass with no code change. If it fails, stop and report: the design assumed this.

- [ ] **Step 6: Commit**
  `git commit -m "feat: the pinned line's proven timings reach the puzzle file (timed)"`

### Task 3: The site grades proven timing (and HOB-025's label)

**Files:**
- Modify: `site/src/lib/puzzle.ts` (`Puzzle` type, ~line 84): `timed?: number[]`.
- Modify: `site/src/lib/text.ts`, beside `phaseStep` (~line 159): `slotOf(phase: string): string | undefined` and `SLOT_TEXT: Record<string, string>`, mirroring the pipeline's `SLOTS` and the Global Constraints wording.
- Modify: `site/src/lib/compare.ts`:
  - `makeRow` (~lines 284–302): the `phase` note at ~line 293 is replaced by the timing rule below.
  - `Decision` (~line 6): gains `timed?: boolean`, set in `decisions` (~line 80) for expert decisions whose `step` is in `p.timed`.
- Test: `site/src/lib/compare.test.ts`

**Read first:**
- `compare.ts` lines 1–60 and 270–330.
- `compare.test.ts`'s fixture helpers (top of file).
- `text.ts` `STEPS`/`phaseStep` (~144–160).

**Interfaces:**
- **Consumes:** puzzle field `timed` (Task 2).
- **The rule**, for a row pairing your cast or activation with the expert's:
  - **Proven** (`expert.timed`): if your slot differs from the expert's, the row is `different`, counted, with the note `You: <slot text>. Expert: <slot text>`. It is appended to any other note, the way the current phase note is.
  - **Not proven, slots differ:** status as today. The note gains `(timing not recorded: not compared)`.
  - **Same slot:** no timing note.
  - **Only one side made the play:** no timing.
- **HOB-025:** a pair where either side is `ungraded` stays `ungraded` and reads "Not graded". Commit 7d2d747 should already do this, so this task only pins it with a test. If the test fails, fix the cause.

- [ ] **Step 1: Write the failing tests** in `compare.test.ts`:
  - `proven timing in a different slot is different`: the expert cast in MAIN1 with `timed: [k]`, you in MAIN2. Expected: status `different`, `counted` true, note contains `You: main 2. Expert: main 1`.
  - `proven timing in the same slot is same`.
  - `unproven timing is labelled, not graded`: the same without `timed`. Expected: status `same`, note contains `timing not recorded: not compared`.
  - `a file without timed proves nothing`: a fixture with no `timed` key behaves as above.
  - `before and after blocks are different slots`: MAIN1/COMBAT phases map as `SLOTS`; COMBAT_DECLARE_ATTACKERS against COMBAT_DECLARE_BLOCKERS with `timed` is `different`.
  - `an uncompared scry row reads not graded` (HOB-025's shape): the expert's `order` choice is in `uncompared`, and you kept different cards on top. Expected: status `ungraded`.

- [ ] **Step 2: Run them to verify they fail**
  Run: `cd site && npx vitest run src/lib/compare.test.ts`
  Expected: the timing tests FAIL. The HOB-025 test may already pass; record which.

- [ ] **Step 3: Implement** `slotOf`, `SLOT_TEXT`, `Decision.timed` and the rule.

- [ ] **Step 4: Run the site's checks**
  Run: `cd site && npm run check`
  Expected: svelte-check 0 errors, all vitest tests pass.

- [ ] **Step 5: Commit**
  `git commit -m "feat: the site grades a proven cast timing, labels the rest not recorded"`

### Gate A: Timing on the 43 puzzles (stop)

- [ ] **Step 1: Re-run the turns behind the 43 puzzles.**
  - **Turns files:** build two, one per seed, from `data/puzzles/HOB-ids.json` and each puzzle file's `seed` (21 use seed 1, 22 seed 2).
  - **Run:** `python -m wtp expert-lines --set HOB --turns <file> --seed <s> --out <scratch>/seed<s>.jsonl --jobs 6`, never without `--out`.
  - **Compare** with the rows the puzzles were built from (the controller finds them under `data/expert-lines/`: `4a/HOB-all.jsonl` and `3d/task4-counter-fallback.jsonl` for seed 1, `3d/seed2.jsonl` for seed 2). Ignore `seconds`, `timed` and `timing_conflicts`.
  - **Expected:** identical. Any other difference stops the gate.
- [ ] **Step 2: Report:**
  - how many plays are timed, out of how many casts and activations on the 43 expert lines, per slot;
  - every `timing_conflicts` entry (expected none);
  - the HOB-009 check: is Patient Instructor's cast timed `main1`?
- [ ] **Step 3: Regenerate the puzzles** with `wtp puzzles --held-up` from the new rows into `site/public/puzzles/`. Compare them with the current files: identical except `timed`.
- [ ] **Step 4: The user audits** the timed plays on real puzzles (`wtp show`, or the site's comparison). Record the rulings in the ledger. Stop.

### Task 4: HOB-023, Desolation Prowler's pump after attacks (site)

**Files (expected; the debugging decides):**
- Modify: `site/src/lib/interact.ts` and/or `site/src/components/Board.svelte`
- Test: `site/src/lib/interact.test.ts` or `site/src/components/Board.test.ts`

**Read first:** superpowers:systematic-debugging, and `interact.ts` (`cardOptions`, `castOptions`, `otherOptions`, `selectable`; 128 lines).

**What's known:**
- The graph offers the pump. In HOB-023, after attacking with an unpumped Prowler (card 39), the child is a `priority` node in `COMBAT_DECLARE_ATTACKERS` with options `activate`, `pass`. Passing reaches a `priority` node in `COMBAT_DECLARE_BLOCKERS` with `activate` again.
- So the fault is in how the site offers an `activate` on an attacking creature during combat. One suspect: a creature drawn in its attack position isn't clickable for its abilities.

- [ ] **Step 1: Reproduce** with a synthetic `TST` puzzle of that shape. A failing test asserts that at the combat priority node the attacking creature's `activate` option is reachable through the board's click handling (`cardOptions` for its ID non-empty, and the Board test's click on it takes the option).
- [ ] **Step 2: Find the cause** and fix it at the source. Name the cause in the commit message.
- [ ] **Step 3: Verify:** `cd site && npm run check` passes. A headless screenshot of HOB-023 after attacking shows the pump reachable (docs/workflow.md, UI check).
- [ ] **Step 4: Commit** `git commit -m "fix: <cause>, so an attacking creature's ability can be activated in combat"`

### Task 5: HOB-031's 4/3 in hand, and HOB-029's castable exile card (site, one implementer)

Both touch `Card.svelte` and `Board.svelte`'s hand, so they share one implementer and one review.

**Files:**
- Modify: `site/src/components/Card.svelte` (badge rule, ~lines 28–41)
- Modify: `site/src/components/Board.svelte` (the hand fan, and `zones` ~lines 495–540)
- Possibly modify: `forge-helper/src/main/java/wtp/helper/View.java`, if HOB-031's cause is the helper's view. If so, read forge-helper/NOTES.md first and append "Plan 4b-1 Task 5 findings".
- Test: `site/src/components/Board.test.ts`

**Read first:** superpowers:systematic-debugging; `Card.svelte` lines 1–70; `Board.svelte`'s hand snippet and `zones` (~495–540); `docs/mockups/arena/` (visual reference).

**HOB-031:**
- **What's known:** in HOB-031's root view, Bard's Company (printed 2/3, "Other creatures you control get +1/+1") is in the expert's hand with `power: 4, toughness: 3`, and the site badges it 4/3.
- **Find:** why Forge reports 4. Possibly a battlefield static applied to a hand card, or Forge's hand view of a card with an anthem.
- **Rule regardless of cause** (Claude's call): the P/T badge shows only on the battlefield and the stack. P/T changes don't apply in hand, graveyard or exile, except rare "creature cards in your hand" effects HOB lacks.
- **If the helper's view is wrong**, also fix it there with a Java test, since the pipeline's matching reads view P/T too.

**HOB-029:**
- **Rule** (Claude's call): a card the player can cast from exile (on an adventure) or the graveyard (Flashback) at this node also sits at the right end of the hand fan. It is set slightly apart, with its tag ("On an adventure", "Flashback"), and is clickable and draggable like a hand card.
- **The pile:** it keeps the card and its glow. This is how Arena shows castable cards outside the hand.

- [ ] **Step 1: Failing tests** in `Board.test.ts`:
  - `no P/T badge on a hand card whose view P/T differs from printed`;
  - `a battlefield card still gets its badge`;
  - `a castable adventure card in exile is shown beside the hand with its tag`, and clicking it takes the cast option;
  - `an exiled card that can't be cast is not beside the hand`.
- [ ] **Step 2: Run them** (`cd site && npx vitest run src/components/Board.test.ts`); expected FAIL.
- [ ] **Step 3: Debug HOB-031's cause** (record it in the ledger), then implement both rules.
- [ ] **Step 4: Verify:**
  - `cd site && npm run check` passes.
  - The layout-stability check from 4a Task 14 passes on all puzzles.
  - Headless screenshots of HOB-029 (Bilbo on an adventure) and HOB-031 sit beside the Arena reference, looked at by the implementer and the controller.
- [ ] **Step 5: Commit** `git commit -m "fix: P/T badge only in play; castable exile and graveyard cards beside the hand"`

### Task 6: Docs

**Files:** `docs/roadmap.md`, `docs/pipeline-notes.md` (only if Task 5's cause is a Forge fact).

- [ ] **Step 1: Update the roadmap.**
  - **4b row:** 4b-1 done, with Gate A's numbers.
  - **"For plan 4b":** tick "Prove timing and order" (slot graded; order within a slot not compared).
  - **"From plan 3d's Gate 2":** tick HOB-023, HOB-025, HOB-029 and HOB-031. Rewrite HOB-028 as a known limit: the grade counts weak or nonsensical alternatives (Gathering of Darkness amassing with an empty graveyard; Stir Up Trouble sacrificing Dáin) as real choices, left to the user's review in part 2's select step.
- [ ] **Step 2: Commit** `git commit -m "docs: roadmap, plan 4b-1 done"`

### After Task 6

- **Final whole-branch review** in two parts: an engineering review and a Limited-specialist review. The Limited reviewer checks the slots against combat rules, e.g. a first-strike damage step is "after blocks".
- **Then the joint review with the user** on real puzzles, and the PR (docs/workflow.md, steps 5 and 6).
- **Next:** 4b-2's plan is written once this one is merged.
