# Plan 6: FRA support (prepare and Room of Refuge) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Reality Fracture (FRA) from 4 pinned turns in 500 into a set the site can use. Two causes reject almost everything: the **prepare** mechanic and the land **Room of Refuge**. Fix both, then measure what's left.

**Why (the baseline, 2026-11-27):** `expert-lines --set FRA --sample 500 --seed 1 --jobs 6` on main at 1f2a23d, rows in `data/expert-lines/FRA.jsonl`, 657 s wall:

| Turns | Reason | Cause |
|---|---|---|
| 172 | `export_unsupported:leaves_play` | Prepare. All 8 re-run with the helper's detail printed failed on a prepare creature (`<name>: command`): Forge's "becomes prepared" registers a leaves-play command the export doesn't recognise. |
| 111 | `no_match` | Unknown; measured at the gate, after prepare stops hiding it. |
| 93 | `layout:prepare` | Prepare is not in `VERIFIED_LAYOUTS`. |
| 54 | `unsupported:chooseSingleReplacementEffect` | Room of Refuge, in all 54 (the card played on the failing turn). It "enters tapped" and "as it enters, choose a color": two replacement effects, and the helper refuses to order them. |
| 66 | other | `stack_targets` 17, `export_mismatch` 9, `ambiguous_activation` 8, `ambiguous_history` 7, `cost:CostDiscard` 6, `cost:hidden` 5, smaller ones. |
| 4 | pinned | |

HOB's 500-turn run pinned 190. Forge knows all 296 FRA cards (`forge-coverage`); FRA has 20,133 candidates (8,096 simple) from 431,627 games.

**Architecture:**
- **Prepare in Forge** (`AlterAttributeEffect`, "Prepared", vendor ~line 65–89): becoming prepared makes three linked objects: a copy of the card in exile in its `PreparedSpell` state, an effect card in the command zone that lets its controller cast that copy and unprepares the creature when they do, and a leaves-play command on the creature that unprepares it. `Card.isPrepared()` / `setPrepared(eff)` hold the link. `GameState` writes none of it.
- **Prepare in our helper:** treated as Adventures are. The view hides the effect and the exiled copy and marks the creature `"prepared": true`; the export accepts the three objects, as a set, only in that shape; `Games.load` re-prepares a flagged creature by running the same `AlterAttribute` ability on it. A cast of the copy is labelled with the creature's ID and the spell's face name, so the pipeline matches it by face and the site can offer it from the creature.
- **Prepare in 17Lands (measured, first 20,000 FRA games):** each prepare spell has its own `cards.csv` row and ID, one per creature (three `Seed Suture` IDs for three creatures). A cast of the copy is in the caster's `*_instants_sorceries_cast` list under the spell's ID (~33,000 casts; the creature on the battlefield or cast that turn in 96%). The ability log has 33 prepare texts, among them `CARDNAME enters prepared.` and each "becomes prepared" trigger, so 3b's logged-trigger check applies unchanged.
- **Room of Refuge's color is given, not a choice (user, 2026-11-27).** `GameState` already saves a chosen color (`|ChosenColor:`, vendor `GameState.java` ~line 350), so a position carries it. The history rebuild enumerates the color like Orcrist's creature type, and the record prunes it. On the puzzle turn the color comes from the evidence as the real blocks do, through a new `choice_overrides` beside `block_overrides`; where the evidence doesn't settle it, the turn is rejected by name.

**Tech Stack:** Java 21 (helper, JUnit), Python 3 (pipeline, pytest), Svelte 5 + TypeScript (site, vitest).

**Spec:** the project spec's Puzzle selection and Comparison sections ([design](../specs/2026-10-23-whats-the-play-design.md)); docs/pipeline-notes.md's Card mechanics rules ("never reject a mechanic wholesale", "match by face", "trust only verified layouts").

## Global Constraints

- **CLAUDE.md:** tests first, small synthetic fixtures (set code `TST`), never reading `data/`. No set code in source. Anything random takes an explicit seed. Comments explain why, never restate the code. No new dependency.
- **Helper tasks:** read [forge-helper/NOTES.md](../../../forge-helper/NOTES.md) before searching Forge source, and append findings headed "Plan 6 Task N findings" before reporting.
- **Card names in tests.** Java tests load real Forge scripts by name, as existing tests do (Bard's Company). No set code appears; card names are fine.
- **Pins never change on HOB.** Every task re-runs the HOB turns its change can touch and requires identical rows ignoring `seconds` (docs/workflow.md, "Proving a refactor changes nothing"). HOB has no prepare card and no Room of Refuge, so its rows must not move at all; the controller runs `expert-lines --set HOB --sample 50 --seed 1 --jobs 6` once after Task 3, writing outside `data/`.
- **Full FRA samples only at the gate.** Between tasks, run only the turns a change can touch, with `--turns` and `--out` to a scratch folder.
- **Site:** puzzle content as text only (no `innerHTML`). Puzzle format stays `"format": 1`; `prepared` is additive and documented in docs/puzzle-format.md.
- **Line endings:** LF. `cli._write_lf` for JSON; `write_bytes` or `newline="\n"` otherwise.
- **Models:** implementers and per-task reviewers on Sonnet; plan reviews, the Limited review and the final review on Opus.

## Review Focus

- **Technical reviewer:** whether re-preparing on load gives Forge exactly the state a live "becomes prepared" gives (effect timestamp, the copy's ID, a second prepare while prepared being a no-op); whether the export's shape check can accept anything else as prepare; whether ordering Room's two replacement effects is safe as narrowed in Task 1.
- **Limited specialist:** whether "color given" is right everywhere it applies (Task 2's rejection when unproven); whether a prepared creature reads correctly on the site, and whether casting its spell from the creature is how a player expects to do it; which prepare cards could make the copy cast a *real* decision worth grading (it always is graded: it's a cast).

## Tasks

### Task 0: Baseline (controller, before any code)

- [ ] Copy `data/expert-lines/FRA.jsonl` (the 500-turn baseline above) to the ledger, `.superpowers/sdd/2026-11-27-plan-6-fra-support/baseline-FRA.jsonl`.
- [ ] Write two `--turns` files from it for the between-task checks: `prepare-turns.json` (every `layout:prepare` and `export_unsupported:leaves_play` row) and `room-turns.json` (every `chooseSingleReplacementEffect` row).
- [ ] Re-check the 17Lands facts docs/pipeline-notes.md marks "Re-check these on each new set" on FRA, with scratch scripts (not committed): per-turn list order (`cards_drawn`, the cast lists) and the ability log's order within a turn (Gate A's measure). Record each result under the note it checks, marked "FRA (2026-11-27)". A fact that fails on FRA stops the plan for the user.

### Task 1: Room of Refuge in the helper (Java)

**Files:** `RefusingController.chooseSingleReplacementEffect` (~line 54); `EnumeratingController` (a `chooseColor` override beside `chooseSomeType`, ~line 971); `RefusingController.chooseColor` (~line 248) stays the refusing default.

- [ ] **Test first** (`EnumeratingControllerTest` or a new `ReplacementOrderTest`): Room of Refuge played from hand gives one `color` decision with five options, and the land ends tapped with the chosen color, on every option.
- [ ] **Order narrowly.** When the replacers are exactly one self "enters tapped" effect (the entering card's own `ETBTapped`: `ReplaceWith` a `Tap` of `Self` with `ETB$ True`) plus others from the same card, apply the tap first: tapping on entry commutes with any "as it enters" choice (rules 614.12, 616.1a: the entering permanent's controller orders its self-replacement effects). Any other set still throws `Unsupported("chooseSingleReplacementEffect")`. Test: a card with two non-tap replacers still throws.
- [ ] **Enumerate the color** in `EnumeratingController.chooseColor` with `pick("color", …)` over the colors offered, labelled `label("color", …)`, as `chooseSomeType` does. Honour `choice_overrides` (Task 2) when one names this card's color.
- [ ] HOB check: rows identical (no HOB card chooses a color as it enters; any change stops the task).

### Task 2: Room of Refuge's color, given (pipeline + `choice_overrides`)

**Files:** helper `Main.blockOverrides` (~line 198) and `GraphBuilder` (~lines 41–71, 150), beside which `choice_overrides` is parsed and threaded to `TurnRunner.run`; pipeline `lines.py` (`_graph` ~line 133, `expert_line` ~line 261) and `history.py`.

- [ ] **Before the puzzle turn** nothing new is needed: Task 1's `color` decision is enumerated in the history replay, and wrong colors die where a cast can't be paid. Two surviving colors that differ at the puzzle turn are `ambiguous_history`, as today. Test (pipeline, `TST` fixture with a fake helper): two histories differing only by a chosen color give `ambiguous_history`.
- [ ] **On the puzzle turn** the graph would offer the color as the expert's decision. Instead, after `expert_line` pins the turn, take the expert's color from the pinned path (the end check and the later turns prune the rest, as for counter targets). If exactly one color fits, rebuild the graph with `choice_overrides` `{"<card key>": {"color": "<Color>"}}`, so the decision has one option and no step in the puzzle shows it. If more than one fits, reject `color_unproven`. Tests: one fitting color gives an override and a graph with no `color` decision; two give `color_unproven`.
- [ ] The site shows the chosen color as a note on the land (`chosen_colors` is already in the view, `View.java` ~line 173): "Chosen color: Green". Test in `Card.test.ts`.

### Task 3: Prepare in the helper (Java)

**Files:** `View.java` (the Adventure pattern, `isAdventurePermission` ~lines 87–148: hide the effect, mark the card); `Export.checkSaved` (~lines 77–135: the command-zone loop ~line 130, `untilLeavesUnsupported` ~lines 144–167); `Games.load` (~lines 70–103) and `Games.flag` (~lines 112–130); `Position.CardPos` (~line 54, a `prepared` field beside `onAdventure` ~line 64, validated as `untilLeaves` is ~line 97); `Labels.java` (the cast label of the copy); forge-helper/README.md (Position and view sections, ~lines 328, 361, 380, 410).

- [ ] **Tests first:**
  - A prepare creature (one that "enters prepared") cast and resolved: the view shows it with `"prepared": true`, and shows neither the effect nor the exiled copy.
  - Export then load gives the same view, and the reloaded creature can cast its spell (the option exists, and after the cast it is unprepared).
  - The cast option's label names the creature's ID and the spell's face (`face`), not the hidden copy.
  - A creature that leaves the battlefield while prepared: the copy and the effect are gone, as Forge does live.
  - Export still refuses a lone leaves-play command that isn't prepare's (`leaves_play`), and a command-zone effect that isn't one of a prepared creature's (`command_zone`).
- [ ] **View:** a `isPreparedEffect(Card e)` test by shape (an effect whose source `getPrepared() == e`, remembering one exiled card in `PreparedSpell` state), skipped in the command list as the Adventure permission is; the exiled copy skipped in exile; `prepared` on the creature.
- [ ] **Export:** in `untilLeavesUnsupported`, a creature's leaves-play commands may include exactly one more, prepare's, when `c.isPrepared()` (identified as the lambda `AlterAttributeEffect` registers; pin its class shape with the Forge version as `changeZoneUntilCommand` is). The command-zone loop accepts a prepared creature's effect. The exiled copy is left out of the exported exile zone.
- [ ] **Load:** after `flag`, each flagged creature is re-prepared by running `DB$ AlterAttribute | Defined$ Self | Attributes$ Prepared` on it, so the effect, the copy and the command are Forge's own. `flag` gains the `prepared` list as it has `untilLeaves`.
- [ ] **NOTES.md:** what prepare is in Forge, and the shape the export trusts.
- [ ] HOB check (controller): 50 all-candidate turns identical ignoring `seconds`.

### Task 4: Prepare in the pipeline (Python)

**Files:** `position.py` (`VERIFIED_LAYOUTS` ~line 23, the `layout:` gap ~lines 145–146); `matching.py` (face matching, module docstring ~lines 6–7, `_spell_texts` ~line 282); `history.py` (~line 400, exile counts that read `on_adventure`); docs/pipeline-notes.md.

- [ ] **Tests first** (`TST` fixtures):
  - A turn whose record has the spell face's ID in the instant/sorcery list matches a line that casts the copy (label face = spell face). It never matches a line that casts the creature, nor a line where a *different* prepared creature with the same spell (two creatures sharing `Seed Suture`) casts it if the record's ID says which creature it was. Where the record can't tell them apart (same spell, same creature name), both lines fit and the existing ambiguity rules decide.
  - `history.py`'s exile count skips nothing new: the copy never appears in an exported position.
- [ ] Add `"prepare"` to `VERIFIED_LAYOUTS`, with a comment naming the tests that pin it (pipeline-notes' rule: a layout joins only once a Forge test and real data pin it; the data side is this plan's measurement above).
- [ ] pipeline-notes: a Card mechanics entry for prepare (how 17Lands names the copy cast, the per-creature spell IDs, the logged texts).
- [ ] Between-task check (controller): `--turns prepare-turns.json` to scratch. Report the new reason counts; no row may now carry `layout:prepare` or a prepare `leaves_play`.

### Task 5: Prepare on the site (Svelte)

**Files:** `site/src/lib/puzzle.ts` (card fields ~line 18, beside `on_adventure`); `site/src/components/Board.svelte` (castable cards outside the hand, ~lines 391–396); `Card.svelte`; docs/puzzle-format.md; docs/design-system.md if a new look is added.

- [ ] **Tests first:** a prepared creature shows a "Prepared" tag; its spell is offered from the creature as an Adventure's creature half is from exile (the castable strip, tag "Prepared spell"), and after casting it the tag is gone; the Reveal names the cast by the spell's face ("Seed Suture, from Vigorbloom Vanguard").
- [ ] Hover or tap on the prepared creature shows the spell's card face (Scryfall's image of that face, never cropped, CLAUDE.md).
- [ ] Puzzle format doc: `prepared` on a battlefield card.
- [ ] Unit tests only (a small UI change, docs/workflow.md); screenshots wait for the gate.

### Gate: the FRA sample again (controller, stop for the user)

- [ ] `expert-lines --set FRA --sample 500 --seed 1 --jobs 6` to `data/expert-lines/FRA.jsonl` (the baseline is in the ledger). Expect it to take much longer than the baseline's 11 minutes, since far more turns reach Forge (HOB's took ~1.5 h).
- [ ] Report: pinned count against 4; every reason against the baseline; `color_unproven` and any prepare-related reason by name.
- [ ] **`no_match`:** for its 10 most common detail strings, re-run one turn each and name the cause (a card, a mechanic or a record gap). These are the next plan's candidates; none is fixed here.
- [ ] Build puzzles from the pinned rows (`puzzles`, `grade`), and pick 5 that use a prepare card or Room of Refuge for the user to play, plus the Limited specialist's review of the same 5.
- [ ] Roadmap: plan 6's row with the numbers.

### Task 6: Docs and the final review

- [ ] docs/roadmap.md: plan 6's row, the FRA to-do lines updated, prepare struck from the "layouts to verify" list.
- [ ] Final whole-branch review (Opus), then the PR with rulings and deferred minors as a comment (docs/workflow.md, step 6).
