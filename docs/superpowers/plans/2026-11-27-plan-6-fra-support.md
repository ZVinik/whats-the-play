# Plan 6: FRA support (prepare and Room of Refuge) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Reality Fracture (FRA) from 4 pinned turns in 500 into a set the site can use, by supporting the prepare mechanic and the land Room of Refuge, then measuring what's left.

**Architecture:**
- **Prepare is handled the way Adventures are.** Forge makes three linked objects when a creature becomes prepared (vendor `AlterAttributeEffect.java` ~lines 65–89): a copy of the card in exile in its `PreparedSpell` state, a command-zone effect that lets its controller cast that copy (and unprepares the creature when they do), and a leaves-play command that unprepares it. `GameState` writes none of it. The helper's view hides the effect and the copy and marks the creature `"prepared": true`; the export accepts the three objects only in that shape; `Games.load` re-prepares a flagged creature with Forge's own ability. A cast of the copy is labelled with the creature's ID and the spell's face, so the pipeline matches it by face and the site offers it from the creature.
- **Room of Refuge's color is given, never a choice (user, 2026-11-27).** Its two replacement effects (enters tapped; as it enters, choose a color) are ordered tap-first, since order doesn't matter (user, 2026-11-28). The color is a `color` decision in the helper, pruned by the record during the history rebuild; `GameState` already saves it (`|ChosenColor:`, vendor `GameState.java` ~line 350). Where the record leaves more than one color, the land enters tapped, so the color usually changes nothing in the puzzle: the pipeline builds the puzzle turn once per remaining color (`choice_overrides`, beside `block_overrides`) and keeps the turn when every build offers the same plays and the same held-up plays, using the first remaining color in WUBRG order and showing it as not recorded. Only a color that changes the puzzle is rejected (`color_unproven`).

**Tech Stack:** Java 21 (helper, JUnit 5, Maven), Python 3 (pipeline, pytest), Svelte 5 + TypeScript (site, vitest).

**Spec:** the project [design](../specs/2026-10-23-whats-the-play-design.md), sections Puzzle selection and Comparison; docs/pipeline-notes.md, "Card mechanics (user rules)": never reject a mechanic wholesale, match by face, trust only verified layouts.

**Baseline (2026-11-27, main at 1f2a23d):** `expert-lines --set FRA --sample 500 --seed 1 --jobs 6`, 657 s wall, rows in `data/expert-lines/FRA.jsonl`. Pinned 4 (HOB's 500: 190). Forge knows all 296 FRA cards; FRA has 20,133 candidates (8,096 simple).

| Turns | Reason | Cause |
|---|---|---|
| 172 | `export_unsupported:leaves_play` | Prepare: all 8 re-run with the helper's detail printed were `<prepare creature>: command` (Export.java ~line 149). |
| 111 | `no_match` | Unknown; measured at the gate. |
| 93 | `layout:prepare` | `VERIFIED_LAYOUTS` (position.py ~line 23). |
| 54 | `unsupported:chooseSingleReplacementEffect` | Room of Refuge, all 54 (RefusingController.java ~line 55). |
| 66 | other | `stack_targets` 17, `export_mismatch` 9, `ambiguous_activation` 8, `ambiguous_history` 7, smaller ones. |

**17Lands facts this plan relies on (measured 2026-11-27, first 20,000 FRA games):** each prepare spell has its own `cards.csv` row, one ID per creature (three `Seed Suture` IDs for three creatures). A cast of the copy is in the caster's `*_instants_sorceries_cast` list under the spell's ID (~33,000 casts; the creature on the battlefield or cast that turn in 96%). The ability log has 33 prepare texts, including `CARDNAME enters prepared.` and each "becomes prepared" trigger.

## Global Constraints

- Tests first, with small synthetic fixtures (set code `TST` on the Python side); tests never read `data/`. Java tests load real Forge scripts by card name, as existing tests do. No set code in source.
- Anything random takes an explicit seed. The color pick is deterministic (WUBRG order), not random.
- Comments explain why, never restate the code. No new dependency.
- Helper tasks read [forge-helper/NOTES.md](../../../forge-helper/NOTES.md) before searching Forge source, and append findings headed "Plan 6 Task N findings" before reporting.
- HOB rows never change: HOB has no prepare card and no Room of Refuge. Tasks 1–3 each end with the HOB check below; any difference stops the task.
- **HOB check** (controller): `expert-lines --set HOB --sample 50 --seed 1 --jobs 6` with `--out` outside `data/`, compared with the same run on main's jar, rows identical ignoring `seconds` (docs/workflow.md, "Proving a refactor changes nothing").
- Full FRA samples only at the gate; between tasks, `--turns` files from Task 0 with `--out` to the ledger.
- Site renders puzzle content as text only. Card faces only from `cards.scryfall.io`, never cropped. Puzzle format stays `"format": 1`; new fields are additive and documented in docs/puzzle-format.md.
- Files are LF: `cli._write_lf` for JSON, `write_bytes` or `newline="\n"` otherwise.
- Implementers and per-task reviewers on Sonnet; plan reviews, the Limited review and the final review on Opus.

## Review Focus

1. **A prepared creature leaves and comes back** (flicker, bounce and recast): it must not stay prepared unless it enters prepared again. Test in Task 3.
2. **Two creatures share one spell** (three `Seed Suture` creatures): a recorded cast names the right creature by its spell ID, and the copy cast from one never matches the other. Test in Task 4.
3. **A prepared creature is prepared again before it casts** (Paradox Shaper's upkeep "if it isn't prepared"): a second prepare is a no-op, never a second copy. Test in Task 3.
4. **Room of Refuge with an untap effect on the puzzle turn**: the color now matters this turn, so per-color builds differ and the turn is `color_unproven`, never shown with a guessed color. Test in Task 2.
5. **A position reloaded twice** (export, load, export, load): the view is identical each time, the copy's and the effect's IDs included only as the view shows them. Test in Task 3.

---

### Task 0: Baseline and FRA re-checks (controller, no code)

- [ ] **Step 1:** copy `data/expert-lines/FRA.jsonl` to `.superpowers/sdd/2026-11-27-plan-6-fra-support/baseline-FRA.jsonl`.
- [ ] **Step 2:** write two `--turns` files there from the baseline: `prepare-turns.json` (rows with `layout:prepare` or `export_unsupported:leaves_play`) and `room-turns.json` (rows with `unsupported:chooseSingleReplacementEffect`).
- [ ] **Step 3:** re-check on FRA, with scratch scripts that are not committed, the facts docs/pipeline-notes.md marks "Re-check these on each new set": per-turn list order (`cards_drawn`, the three cast lists) and the ability log's order within a turn (plan 4b-1 Gate A's measure). Add each result under its note, marked "FRA (2026-11-28)". A fact that fails on FRA stops the plan for the user.
- [ ] **Step 4:** commit the docs change: `git commit -m "docs(pipeline-notes): 17Lands facts re-checked on FRA"`.

### Task 1: Room of Refuge's replacement order and color decision (helper)

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/RefusingController.java:54-56` (`chooseSingleReplacementEffect`)
- Modify: `forge-helper/src/main/java/wtp/helper/EnumeratingController.java` (a `chooseColor` override beside `chooseSomeType`, ~line 971; constructors ~lines 148–170 take the override)
- Modify: `forge-helper/src/main/java/wtp/helper/Main.java:198-208` (parse `choice_overrides` beside `blockOverrides`), `TurnRunner.java:496-520` and `GraphBuilder.java:41-71,150` (thread it as `blockOverrides` is)
- Modify: `forge-helper/README.md` (protocol: `choice_overrides`)
- Test: `forge-helper/src/test/java/wtp/helper/ReplacementOrderTest.java` (new)

**Interfaces:**
- Produces: a decision of kind `"color"` whose options are labelled `{"color": "<White|Blue|Black|Red|Green>"}`; request field `"choice_overrides": {"color": "<Color>"}` on `graph`, `step` and `walk` requests, which makes every `color` decision in that request offer only that color (absent: all). `static Map<String, String> Main.choiceOverrides(JsonObject req)`.

- [ ] **Step 1: Write the failing tests** in `ReplacementOrderTest`, using `ReplayTest.step` / `walk` on a position with Room of Refuge in the expert's hand and a Forest on the battlefield:

```java
@Test public void roomOfRefugeOffersFiveColorsAndEntersTapped()
    // play the land: the next decision is kind "color" with 5 options;
    // after each option the land is on the battlefield, tapped, with chosen_colors == [that color]
@Test public void colorOverrideLeavesOneOption()
    // same position, request with "choice_overrides": {"color": "Green"}: the color decision has 1 option, Green
@Test public void twoNonTapReplacersStillRefuse()
    // chooseSingleReplacementEffect with two replacers, neither the entering card's own enters-tapped:
    // throws Unsupported("chooseSingleReplacementEffect")
@Test public void badChoiceOverrideIsABadRequest()
    // "choice_overrides": {"color": 3} -> BadRequest, as blockOverrides rejects a non-object
```

- [ ] **Step 2: Run to verify they fail.** `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=ReplacementOrderTest`. Expected: FAIL, `chooseSingleReplacementEffect` thrown.
- [ ] **Step 3: Implement.** In `chooseSingleReplacementEffect(List<ReplacementEffect>)`: when exactly one replacer is the entering card's own enters-tapped (`ReplaceWith` an SVar whose ability is `DB$ Tap | Defined$ Self | ETB$ True`, on the same host as every other replacer), return it; otherwise keep throwing. A private `static boolean isOwnEntersTapped(ReplacementEffect re)`. In `EnumeratingController.chooseColor(String, SpellAbility, ColorSet)`: the offered colors in WUBRG order, narrowed to the override's color when set (an override color not offered throws `Unsupported("color_override")`), picked with `pick("color", …, c -> label("color", new JsonPrimitive(name)))`.
- [ ] **Step 4: Run to verify they pass**, then the whole helper suite: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`, and rebuild the jar (`package -DskipTests`) before any pipeline run. Expected: all pass.
- [ ] **Step 5: HOB check** (controller, Global Constraints). Expected: identical.
- [ ] **Step 6: Commit.** `git commit -m "feat(helper): Room of Refuge's replacement order and a color decision"`.

### Task 2: The color given (pipeline)

**Files:**
- Modify: `pipeline/src/wtp/history.py` (`_differs` ~line 479: a `chosen_color` aspect; the ambiguity exit ~lines 1155–1166)
- Modify: `pipeline/src/wtp/lines.py` (`_graph` ~line 133, `expert_line` ~line 261)
- Modify: `site/src/lib/puzzle.ts`, `site/src/components/Card.svelte`, `docs/puzzle-format.md`
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_lines.py` (with `pipeline/tests/fake_helper.py`), `site/src/components/Card.test.ts`

**Interfaces:**
- Consumes: Task 1's `color` decision and `choice_overrides`.
- Produces: `def given_color(builds: dict[str, tuple[frozenset[str], frozenset]]) -> str | None` in `lines.py`: from each remaining color to (the play names on every edge of its graph, its held-up groups), the first color in WUBRG order if all builds are equal, else `None`. Row field `color_given: {"color": "<Color>", "recorded": bool} | None`. Puzzle-file field `color_given` on the puzzle, same shape. New reject reason `color_unproven`. `history.Rebuilt` (~line 213) gains `colors_left: tuple[str, ...] = ()`: the chosen colors of the roots that differed only by `chosen_color`, WUBRG order, the kept root's first.

- [ ] **Step 1: Write the failing tests.**

```python
# test_lines.py
def test_given_color_same_builds_takes_wubrg_first():
    same = (frozenset({"Grizzly Bears"}), frozenset())
    assert given_color({"Green": same, "Black": same}) == "Black"

def test_given_color_different_plays_is_none():
    assert given_color({"Green": (frozenset({"A"}), frozenset()),
                        "Black": (frozenset({"B"}), frozenset())}) is None

def test_given_color_different_held_up_is_none(): ...  # same plays, held-up groups differ -> None

def test_one_fitting_color_is_recorded():
    # fake helper: the pinned line's end check fits only Green
    # -> row color_given == {"color": "Green", "recorded": True}, the final graph built with choice_overrides {"color": "Green"}

def test_untap_effect_makes_color_unproven():  # Review Focus 4
    # fake helper: two fitting colors whose builds offer different plays -> reason "color_unproven"

# test_history.py
def test_histories_differing_only_by_chosen_color_are_kept():
    # two roots whose views differ only in a land's chosen_colors -> _differs == {"chosen_color"};
    # not ambiguous_history: the rebuilt position carries the colors left for lines.py to try
```

```ts
// Card.test.ts
it("shows a given color and whether it was recorded", ...)
// "Chosen color: Green" when recorded; "Chosen color: Green (not recorded)" when not
```

- [ ] **Step 2: Run to verify they fail.** `.venv/Scripts/python -m pytest pipeline/tests/test_lines.py pipeline/tests/test_history.py -k "color" -v` and `cd site && npx vitest run src/components/Card.test.ts`. Expected: FAIL (`given_color` not defined; no chosen-color note).
- [ ] **Step 3: Implement.** `_differs` gains `chosen_color` (per battlefield card, `chosen_colors`). At the ambiguity exit, roots that differ only by `chosen_color` are not `ambiguous_history`: keep the first root and set `colors_left`. In `expert_line`, when the pinned turn has a `color` decision on the expert's line or remaining colors from the history, build the graph once per remaining color with `choice_overrides`, call `given_color`, and either rebuild with the chosen override or reject `color_unproven`. `recorded` is true when only one color remained. Thread `color_given` row → puzzle file → `Card.svelte` (on that land, as the existing card notes are).
- [ ] **Step 4: Run to verify they pass**, then the full suites: `.venv/Scripts/python -m pytest pipeline/tests -q` and `cd site && npx vitest run`. Expected: all pass.
- [ ] **Step 5: Room turns** (controller): `expert-lines --set FRA --seed 1 --jobs 6 --turns room-turns.json --out <ledger>/room-rows.jsonl`. Expected: no `chooseSingleReplacementEffect` row; report each reason's count and how many `color_given` rows are `recorded`.
- [ ] **Step 6: HOB check.** Expected: identical.
- [ ] **Step 7: Commit.** `git commit -m "feat: Room of Refuge's color given from the record"`.

### Task 3: Prepare in the helper

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/View.java:87-148` (beside `isAdventurePermission` / `onAdventure`)
- Modify: `forge-helper/src/main/java/wtp/helper/Export.java:77-135` (command-zone loop ~line 130), `:144-167` (`untilLeavesUnsupported`), the exile export (~lines 241–301)
- Modify: `forge-helper/src/main/java/wtp/helper/Games.java:70-130` (`load`, `flag`)
- Modify: `forge-helper/src/main/java/wtp/helper/Position.java:54-101` (`CardPos.prepared`, validated as `untilLeaves` is)
- Modify: `forge-helper/src/main/java/wtp/helper/Labels.java` (the copy's cast label)
- Modify: `forge-helper/README.md` (~lines 328, 361, 380, 410), `forge-helper/NOTES.md`
- Test: `forge-helper/src/test/java/wtp/helper/PrepareTest.java` (new)

**Interfaces:**
- Produces: view and position field `"prepared": true` on a battlefield card; `static boolean View.isPreparedEffect(Card e)`; the copy's cast label carries `"card": <creature's view id>` and `"face": "<spell face name>"`.

- [ ] **Step 1: Write the failing tests** in `PrepareTest`, with Vigorbloom Vanguard (enters prepared; its spell is Seed Suture) cast from the expert's hand:

```java
@Test public void entersPreparedIsShownOnTheCreatureOnly()
    // after it resolves: battlefield card has prepared == true; no command-zone card and no exile card in the view
@Test public void exportReloadKeepsPreparedAndTheCast()
    // export then load: same View.fingerprint; the root offers a cast labelled face "Seed Suture", card = the creature's id
@Test public void castingTheSpellUnprepares()
    // take that cast: the creature's prepared is gone, Seed Suture resolved
@Test public void leavingUnprepares()          // Review Focus 1: bounce it, recast it: prepared only from entering again
@Test public void preparingTwiceIsANoOp()      // Review Focus 3: Paradox Shaper at upkeep while prepared: still one cast option
@Test public void twoReloadsAreIdentical()     // Review Focus 5: export, load, export, load: equal fingerprints
@Test public void otherLeavesPlayCommandStillRefused()
    // a leaves-play command that isn't prepare's -> export_unsupported:leaves_play, as today
@Test public void otherCommandZoneEffectStillRefused()
    // a command-zone effect that isn't a prepared creature's -> export_unsupported:command_zone
```

- [ ] **Step 2: Run to verify they fail.** `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=PrepareTest`. Expected: FAIL (`leaves_play: Vigorbloom Vanguard: command`).
- [ ] **Step 3: Implement.** `View.isPreparedEffect(Card e)`: an effect whose `getEffectSource()` is a battlefield card with `getPrepared() == e`, remembering one exiled card in `PreparedSpell` state; the view skips it and that exiled card, and marks the source `prepared`. Export: `untilLeavesUnsupported` allows one extra leaves-play command when `c.isPrepared()`, recognised by its enclosing method in `AlterAttributeEffect` (pinned with the Forge version, as `changeZoneUntilCommand` is); the command-zone loop accepts `isPreparedEffect`; the copy is left out of exported exile. Load: `flag` collects `prepared` cards as it does `untilLeaves`; after it, each is re-prepared by running `DB$ AlterAttribute | Defined$ Self | Attributes$ Prepared` with the card as host. Labels: a cast whose host is a remembered copy names the creature.
- [ ] **Step 4: Run to verify they pass**, then the whole helper suite, and rebuild the jar. Expected: all pass.
- [ ] **Step 5: HOB check.** Expected: identical.
- [ ] **Step 6: Commit.** `git commit -m "feat(helper): prepared creatures export, reload and cast their spell"`.

### Task 4: Prepare in the pipeline

**Files:**
- Modify: `pipeline/src/wtp/position.py:23` (`VERIFIED_LAYOUTS`), `:145-146`
- Modify: `pipeline/src/wtp/matching.py` (face matching ~lines 6–7, `_spell_texts` ~line 282) only if a test fails
- Modify: `docs/pipeline-notes.md` (Card mechanics: prepare)
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_position.py`

**Interfaces:**
- Consumes: Task 3's cast label (`card`, `face`).
- Produces: `VERIFIED_LAYOUTS == frozenset({"adventure", "prepare"})`.

- [ ] **Step 1: Write the failing tests** (`TST` oracle entries: a creature `Tst Prepper // Tst Suture` with layout `prepare`, a second creature `Tst Other // Tst Suture`):

```python
def test_prepare_layout_is_verified():          # test_position.py
    assert "prepare" in VERIFIED_LAYOUTS        # and no layout:prepare gap for a Tst Prepper position

def test_copy_cast_matches_its_spell_face():     # test_matching.py
    # record: Tst Suture's spell ID in user_instants_sorceries_cast; line casts face "Tst Suture" from Tst Prepper -> match

def test_copy_cast_is_not_the_creature():
    # record lists the creature cast only; a line casting the copy does not match

def test_shared_spell_names_the_right_creature():  # Review Focus 2
    # Tst Prepper's spell ID recorded; the line casting Tst Other's copy does not match, Tst Prepper's does
```

- [ ] **Step 2: Run to verify they fail.** `.venv/Scripts/python -m pytest pipeline/tests/test_position.py pipeline/tests/test_matching.py -k prepare -v`. Expected: FAIL at least on `VERIFIED_LAYOUTS`; a matching failure shows where `matching.py` must change.
- [ ] **Step 3: Implement** the smallest change that passes: add `"prepare"` with a comment naming these tests; in `matching.py`, only what a failing test requires (the spell's ID resolves to its creature through `cards.csv`'s per-creature rows).
- [ ] **Step 4: Run to verify they pass**, then `.venv/Scripts/python -m pytest pipeline/tests -q`. Expected: all pass.
- [ ] **Step 5: Prepare turns** (controller): `--turns prepare-turns.json --out <ledger>/prepare-rows.jsonl`. Expected: no `layout:prepare` row and no `leaves_play` row naming a prepare creature; report each reason's count.
- [ ] **Step 6: pipeline-notes** gets the prepare entry (17Lands' per-creature spell IDs, where the copy cast is listed, the logged texts). **Commit:** `git commit -m "feat(pipeline): prepare verified; the copy cast matched by face"`.

### Task 5: Prepare on the site

**Files:**
- Modify: `site/src/lib/puzzle.ts:18` (`prepared?: boolean` beside `on_adventure`)
- Modify: `site/src/components/Board.svelte:388-396` (the castable strip outside the hand)
- Modify: `site/src/components/Card.svelte`, `site/src/lib/events.ts` (the Reveal's cast text)
- Modify: `docs/puzzle-format.md`
- Test: `site/src/components/Board.test.ts`, `site/src/components/Card.test.ts`, `site/src/lib/events.test.ts`

**Interfaces:**
- Consumes: puzzle-file `prepared` on battlefield cards; Task 3's cast label.

- [ ] **Step 1: Write the failing tests.**

```ts
it("tags a prepared creature", ...)                   // Card: text "Prepared"
it("offers a prepared creature's spell from the creature", ...)
   // Board: castable strip lists "Tst Suture" tagged "Prepared spell"; clicking it takes the cast edge
it("drops the tag after the spell is cast", ...)
it("names the copy cast with its creature", ...)      // events: "Tst Suture, from Tst Prepper"
it("hovering a prepared creature shows its spell face", ...)  // image from cards.scryfall.io, the spell's face
```

- [ ] **Step 2: Run to verify they fail.** `cd site && npx vitest run src/components/Board.test.ts src/components/Card.test.ts src/lib/events.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the Adventure pattern at `Board.svelte` ~line 391 (`c.on_adventure || offered(c)`), the tag text as in the tests; document `prepared` in docs/puzzle-format.md.
- [ ] **Step 4: Run to verify they pass**, then `npx vitest run`. Expected: all pass. Unit tests only; screenshots wait for the gate (docs/workflow.md).
- [ ] **Step 5: Commit.** `git commit -m "feat(site): prepared creatures and their spells"`.

### Gate: FRA again (controller; stop for the user)

- [ ] **Step 1:** `expert-lines --set FRA --sample 500 --seed 1 --jobs 6` to `data/expert-lines/FRA.jsonl`. Expect up to ~1.5 h now that most turns reach Forge.
- [ ] **Step 2:** report pinned against 4, every reason against the baseline, `color_unproven`, and `color_given` recorded / not recorded.
- [ ] **Step 3:** for the 10 most common `no_match` details, re-run one turn each and name the cause. These seed the next plan; none is fixed here.
- [ ] **Step 4:** `puzzles` and `grade` on the pinned rows; pick 5 puzzles with a prepare card or Room of Refuge for the user to play and the Limited specialist to review. Screenshots of those 5 at the four standard sizes.
- [ ] **Step 5:** roadmap: plan 6's row with the numbers; prepare struck from "layouts to verify". Final whole-branch review (Opus), then the PR, rulings and deferred minors as its comment (docs/workflow.md step 6).
