# Plan 6: FRA support (prepare and Room of Refuge) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Reality Fracture (FRA) from 4 pinned turns in 500 into a set the site can use, by supporting the prepare mechanic and the land Room of Refuge, then measuring what's left.

**Architecture:**
- **Prepare is handled the way Adventures are.** Forge makes three linked objects when a creature becomes prepared (vendor `AlterAttributeEffect.java` ~lines 65–89): a copy of the card in exile in its `PreparedSpell` state (a token, `CopyPermanentEffect.java` ~line 310), a command-zone effect that lets its controller cast that copy and unprepares the creature when they do, and a leaves-play lambda `() -> gameCard.setPrepared(null)` (~line 87). Unpreparing (`Card.setPrepared(null)`, ~line 6567) removes the copy and the effect but not the lambda, which stays until the creature leaves (`runLeavesPlayCommands`, ~line 3598). `GameState` writes none of it. The helper's view hides the effect and the copy and marks the creature `"prepared": true`; the export accepts these objects only in that shape; `Games.load` re-prepares a flagged creature with Forge's own ability. A cast of the copy is labelled with the creature's ID and the spell's face, so the pipeline matches it by face and the site offers it from the creature.
- **Room of Refuge's color is given, never a choice, and guessed realistically when the record doesn't settle it (user, 2026-11-27 and 2026-11-28).** Its two replacement effects (enters tapped; as it enters, choose a color) are ordered tap-first: order doesn't matter (user, 2026-11-28). Only that kind of choice, an "as it enters, choose a color" replacement, becomes a `color` decision in the helper; every other color choice keeps today's behaviour. The history rebuild enumerates it and the record prunes the colors that couldn't have paid for what the expert cast, so every remaining color fits the expert's real line. Of those, the pipeline keeps the first, in realistic order (demand per source: the color the deck is short on, usually the splash), under which the expert can cast everything they really cast on the puzzle turn (user, 2026-11-28). The site shows it as recorded when only one color fit, and "(not recorded)" otherwise. Task 2 states the rule. A Room in play from an earlier turn carries the color in its saved `|ChosenColor:` (vendor `GameState.java` ~line 350); a Room played on the puzzle turn gets it through `choice_overrides`, beside `block_overrides`, so the player is never asked.

**Tech Stack:** Java 21 (helper, JUnit 5, Maven), Python 3 (pipeline, pytest), Svelte 5 + TypeScript (site, vitest).

**Spec:** the project [design](../specs/2026-10-23-whats-the-play-design.md), sections Puzzle selection and Comparison; docs/pipeline-notes.md, "Card mechanics (user rules)": never reject a mechanic wholesale, match by face, trust only verified layouts; "User rulings on puzzle selection": held-up plays.

**Baseline (2026-11-27, main at 1f2a23d):** `expert-lines --set FRA --sample 500 --seed 1 --jobs 6`, 657 s wall, rows in `data/expert-lines/FRA.jsonl`. Pinned 4 (HOB's 500: 190). Forge knows all 296 FRA cards; FRA has 20,133 candidates (8,096 simple).

| Turns | Reason | Cause |
|---|---|---|
| 172 | `export_unsupported:leaves_play` | Prepare: all 8 re-run with the helper's detail printed were `<prepare creature>: command` (Export.java ~line 149). |
| 111 | `no_match` | Unknown; measured at the gate. |
| 93 | `layout:prepare` | `VERIFIED_LAYOUTS` (position.py ~line 23). |
| 54 | `unsupported:chooseSingleReplacementEffect` | Room of Refuge, all 54 (RefusingController.java ~line 55). |
| 66 | other | `stack_targets` 17, `export_mismatch` 9, `ambiguous_activation` 8, `ambiguous_history` 7, smaller ones. |

**17Lands facts this plan relies on (measured 2026-11-27, first 20,000 FRA games):** each prepare spell has its own `cards.csv` row, one ID per creature (three `Seed Suture` IDs for three creatures). A cast of the copy is in the caster's `*_instants_sorceries_cast` list under the spell's ID (~33,000 casts; the creature on the battlefield or cast that turn in 96%). The ability log has 33 prepare texts, including `CARDNAME enters prepared.` and each "becomes prepared" trigger.

**Plan reviews (2026-11-28):** technical: not ready, 6 blockers; Limited: ready after fixes, 3 blockers. All folded in below; the user's ruling on Room's color (guess, never reject) replaced the per-color comparison both reviews faulted. Findings and where each went: [Changes from the reviews](#changes-from-the-reviews-2026-11-28).

## Global Constraints

- Tests first, with small synthetic fixtures (set code `TST` on the Python side); tests never read `data/`. Java tests load real Forge scripts by card name, as existing tests do. No set code in source.
- Anything random takes an explicit seed. The color order is deterministic, not random.
- Comments explain why, never restate the code. No new dependency.
- Helper tasks read [forge-helper/NOTES.md](../../../forge-helper/NOTES.md) before searching Forge source, and append findings headed "Plan 6 Task N findings" before reporting.
- Forge internals the helper recognises (a lambda's class name, its captured fields) are pinned with the Forge version, as `changeZoneUntilCommand` is, with a test that fails if the shape changes.
- HOB rows never change: HOB has no prepare card and no Room of Refuge. Tasks 1–3 each end with the HOB check below; any difference stops the task.
- **HOB check** (controller): `expert-lines --set HOB --sample 50 --seed 1 --jobs 6` with `--out` outside `data/`, compared with the same run on main's jar, rows identical ignoring `seconds` (docs/workflow.md, "Proving a refactor changes nothing").
- Full FRA samples only at the gate; between tasks, `--turns` files from Task 0 with `--out` to the ledger.
- Helper tests: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test [-Dtest=Name]`; rebuild the jar with `package -DskipTests` before any pipeline run. Pipeline: `.venv/Scripts/python -m pytest pipeline/tests -q`. Site: `cd site && npx vitest run`.
- Site renders puzzle content as text only. Card faces only from `cards.scryfall.io`, never cropped. Puzzle format stays `"format": 1`; new fields are additive and documented in docs/puzzle-format.md.
- Files are LF: `cli._write_lf` for JSON, `write_bytes` or `newline="\n"` otherwise.
- Implementers and per-task reviewers on Sonnet; plan reviews, the Limited review and the final review on Opus.

## Review Focus

1. **A prepared instant is held up** (Ancestral Craving, Enroot, Molten Tide): the expert leaves mana for it, so it must be among the held-up plays, priced, never dropped (pipeline-notes' held-up ruling). Test in Task 4.
2. **A creature that cast its spell, then is prepared again** (Paradox Shaper, Stingerquill Voxmancer, Woodwork Prodigy at upkeep): it carries two prepare lambdas, and the export must accept them. Test in Task 3.
3. **A prepared creature leaves and comes back**: it is a new object, unprepared unless it enters prepared again. Test in Task 3.
4. **Two creatures share one spell** (three `Seed Suture` creatures): a recorded cast names the right creature by its spell ID; two prepared creatures *of the same name* are one play, never `ambiguous_activation`. Test in Task 4.
5. **A Room of Refuge in play from an earlier turn, color not recorded**: the puzzle starts with the first color, in realistic order, under which the expert's line fits, marked not recorded when more than one fit, and the history cap isn't spent on color variants. Tests in Task 2.

---

### Task 0: Baseline and FRA re-checks (controller, no code)

- [ ] **Step 1:** copy `data/expert-lines/FRA.jsonl` to `.superpowers/sdd/2026-11-27-plan-6-fra-support/baseline-FRA.jsonl`.
- [ ] **Step 2:** write two `--turns` files there from the baseline: `prepare-turns.json` (rows with `layout:prepare` or `export_unsupported:leaves_play`) and `room-turns.json` (rows with `unsupported:chooseSingleReplacementEffect`).
- [ ] **Step 3:** re-check on FRA, with scratch scripts that are not committed, the facts docs/pipeline-notes.md marks "Re-check these on each new set": per-turn list order (`cards_drawn`, the three cast lists) and the ability log's order within a turn (plan 4b-1 Gate A's measure). Add each result under its note, marked "FRA (2026-11-28)". A fact that fails on FRA stops the plan for the user.
- [ ] **Step 4:** commit: `git commit -m "docs(pipeline-notes): 17Lands facts re-checked on FRA"`.

### Task 1: Room of Refuge in the helper

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/RefusingController.java:54-56` (`chooseSingleReplacementEffect`); `:248-251` (`chooseColor`, payment) and `:260-261` (`chooseColors`, the refusing default) unchanged
- Modify: `forge-helper/src/main/java/wtp/helper/EnumeratingController.java` (a `chooseColors` override beside `chooseSomeType`, ~line 971; constructors ~lines 148–170 take the override)
- Modify: `forge-helper/src/main/java/wtp/helper/Main.java:198-208` (parse `choice_overrides` beside `blockOverrides`), `TurnRunner.java:496-520`, `GraphBuilder.java:41-71,150` (thread it as `blockOverrides` is, on every request that replays a path: `graph`, `step`, `walk`, `blocks`, `export`)
- Modify: `forge-helper/README.md` (protocol: `choice_overrides`), `forge-helper/NOTES.md`
- Test: `forge-helper/src/test/java/wtp/helper/ReplacementOrderTest.java` (new)

**Interfaces:**
- Produces: a decision of kind `"color"`, only for an "as it enters, choose a color" replacement, its options labelled `{"color": "<White|Blue|Black|Red|Green>"}` in WUBRG order. Request field `"choice_overrides": {"color": "<Color>"}`: every such decision in that request offers only that color (absent: all five). `static Map<String, String> Main.choiceOverrides(JsonObject req)`.

- [ ] **Step 1: Write the failing tests** in `ReplacementOrderTest`, with `ReplayTest.step` / `walk` on a position with Room of Refuge (script `cardsfolder/upcoming/room_of_refuge.txt`) in the expert's hand and a Forest on the battlefield:

```java
@Test public void roomOfRefugeOffersFiveColorsAndEntersTapped()
    // play the land: next decision kind "color", options White, Blue, Black, Red, Green;
    // after each, the land is on the battlefield, tapped, chosen_colors == [that color]
@Test public void colorOverrideLeavesOneOption()
    // "choice_overrides": {"color": "Green"}: the color decision has one option, Green
@Test public void overrideDoesNotTouchPayment()
    // with the override set, paying {G} or {R} from "any color" mana still works (chooseColor, untouched)
@Test public void otherColorChoicesStillRefuse()
    // a spell that says "choose a color" (not an enters replacement) still throws Unsupported("chooseColors")
@Test public void twoNonTapReplacersStillRefuse()
    // two replacers, neither the entering card's own enters-tapped: Unsupported("chooseSingleReplacementEffect")
@Test public void badChoiceOverrideIsABadRequest()
    // "choice_overrides": {"color": 3} -> BadRequest
```

- [ ] **Step 2: Run to verify they fail.** `-Dtest=ReplacementOrderTest`. Expected: FAIL, `chooseSingleReplacementEffect` thrown.
- [ ] **Step 3: Implement.**
  - `chooseSingleReplacementEffect`: when exactly one replacer is the entering card's own enters-tapped and every replacer shares that host, return it; otherwise keep throwing. A private `static boolean isOwnEntersTapped(ReplacementEffect re)` reads the parsed ability (`ApiType.Tap`, `Defined$ Self`, `ETB$ True`, host == the moved card), never the SVar's text.
  - `EnumeratingController.chooseColors(String, SpellAbility, int min, int max, ColorSet options)` (Room's choice arrives here: vendor `ChooseColorEffect.java:89`): enumerate only when `min == max == 1` and `sa.getReplacementEffect()` (set at `ReplacementHandler.java:314`) is a `Moved` replacement with `Destination$ Battlefield` whose host is `sa.getHostCard()`; return `ColorSet.fromNames(color)`. Anything else goes to `super.chooseColors` (refuses, as today). Narrow to the override's color when set; an override color not offered throws `Unsupported("color_override")`. `chooseColor` (singular, mana payment) is not touched.
- [ ] **Step 4: Run to verify they pass**, then the whole helper suite; rebuild the jar. Expected: all pass.
- [ ] **Step 5: HOB check.** Expected: identical.
- [ ] **Step 6: Commit.** `git commit -m "feat(helper): Room of Refuge's replacement order and its color decision"`.

### Task 2: Room of Refuge's color, given (pipeline and site)

**The rule (user, 2026-11-28):** the color must let the expert cast every spell they really cast on the puzzle turn. Of the colors the record leaves, try them in realistic order and keep the first under which the expert's real line fits. **Realistic order** ranks colors by demand ÷ (sources + 1): demand is that color's mana symbols among the player's nonland cards (hybrid counts for both), sources are their basics of that type plus other lands that make it (the Room itself not counted); colors with no demand go last unless all have none; ties go to more demand, then WUBRG. The cards are the expert's deck, or for an opponent's Room the opponent's cards seen in the game. Recorded = exactly one color passed; otherwise the color shown is the one kept, marked not recorded. Never a reason to reject.

**Files:**
- Modify: `pipeline/src/wtp/oracle.py` (`color_order`, beside `enters_tapped` ~line 134)
- Modify: `pipeline/src/wtp/history.py` (`_differs` ~line 479: a `chosen_color` aspect; the cap at ~line 1140, `MAX_HISTORIES` ~line 195; the requested-turn exit and `settle_roots` call ~lines 1153–1166; `Rebuilt` ~line 213)
- Modify: `pipeline/src/wtp/lines.py` (`_graph` ~line 133, `expert_line` ~line 261, the `blocks` request ~line 289, the hypotheses loop ~lines 305–318, the outcomes check ~line 331)
- Modify: `site/src/lib/puzzle.ts`, `site/src/components/Card.svelte`, `docs/puzzle-format.md`, `docs/pipeline-notes.md` (User rulings: the rule above)
- Test: `pipeline/tests/test_oracle.py`, `pipeline/tests/test_history.py`, `pipeline/tests/test_lines.py` (with `pipeline/tests/fake_helper.py`), `site/src/components/Card.test.ts`

**Interfaces:**
- Consumes: Task 1's `color` decision, its label, and `choice_overrides`.
- Produces:
  - `def color_order(colors: Iterable[str], cards: Iterable[OracleCard]) -> list[str]` in `oracle.py` (`cards` repeated by count; lands among them are the sources).
  - `MAX_COLOR_VARIANTS = 25` in `history.py`: roots that differ only by `chosen_color` count once toward `MAX_HISTORIES`; all roots together are capped at this, past which `too_many_histories`.
  - `Rebuilt.color_roots: tuple[tuple[str, dict], ...] = ()`: at the requested turn, when the kept roots differ only by a Room's color, each remaining color with its position, in `color_order`; `Rebuilt.position` is the first.
  - Row field and puzzle-file field `color_given: list[{"card": <view id>, "color": "<Color>", "recorded": bool}]` (empty when no Room).

- [ ] **Step 1: Write the failing tests.**

```python
# test_oracle.py
def test_color_order_prefers_the_splash():
    # 14 G symbols with 9 Forest, 3 B symbols with 1 Swamp -> color_order({"Green", "Black"}, cards) == ["Black", "Green"]
def test_color_order_no_demand_last():
    # no W symbols -> White after every color with demand
def test_color_order_ties_more_demand_then_wubrg(): ...

# test_history.py
def test_color_only_roots_count_once():                # Review Focus 5
    # 5 roots differing only by a Room's chosen_colors plus a 2-way counter ambiguity:
    # not too_many_histories (2 distinct, 10 roots <= 25)
def test_later_turns_still_narrow_the_color():
    # roots grouped without chosen_colors go to settle_roots; a later turn where the Room taps for Green
    # leaves only Green's roots -> color_roots == (("Green", ...),)
def test_color_roots_in_color_order():
    # 3 colors survive to the puzzle turn -> not ambiguous_history; color_roots ordered by color_order

# test_lines.py
def test_room_in_play_first_color_that_fits_wins():
    # fake helper: color_roots Black, Green; the expert's line matches only under Green -> pinned on Green's position,
    # color_given [{"color": "Green", "recorded": True}]
def test_room_in_play_several_fit_takes_realistic():
    # both fit -> Black, recorded False
def test_room_on_puzzle_turn_color_branches_are_one_outcome():
    # outcomes differing only by chosen_colors are merged before the ambiguity check (lines.py ~331): not ambiguous
def test_room_on_puzzle_turn_tries_colors_in_order():
    # graphs built with choice_overrides in color_order, stopping at the first whose line matches;
    # the blocks request and every hypothesis graph carry the same override
def test_opponents_room_uses_seen_cards(): ...
```

```ts
// Card.test.ts
it("shows a recorded chosen color", ...)    // "Chosen color: Green"
it("shows a guessed chosen color", ...)     // "Chosen color: Black (not recorded)"
```

- [ ] **Step 2: Run to verify they fail.** `.venv/Scripts/python -m pytest pipeline/tests/test_oracle.py pipeline/tests/test_lines.py pipeline/tests/test_history.py -k color -v`; `cd site && npx vitest run src/components/Card.test.ts`. Expected: FAIL (`color_order` not defined).
- [ ] **Step 3: Implement.**
  - `_differs` gains `chosen_color` (battlefield cards' `chosen_colors`). The cap counts roots by their view with `chosen_colors` removed, plus `MAX_COLOR_VARIANTS` on all roots.
  - At the requested turn, group roots by their view without `chosen_colors`; `settle_roots` runs on the groups when there is more than one, as today. Within the kept group, the roots the later turns kill are dropped; the rest become `color_roots` in `color_order`.
  - `expert_line`: for a Room in play, run the turn on each of `color_roots` in order and keep the first whose expert line fits; if none fits, the first's reason stands. For a Room played on the puzzle turn, merge outcomes that differ only by `chosen_colors`, then build with `choice_overrides` in `color_order`, keeping the first that fits, its override sent on the `blocks` request and every hypothesis graph.
  - Thread `color_given` row → puzzle file → `Card.svelte`, on that land as the existing card notes are.
  - pipeline-notes, User rulings: the rule above, dated 2026-11-28.
- [ ] **Step 4: Run to verify they pass**, then the full pipeline and site suites. Expected: all pass.
- [ ] **Step 5: Room turns** (controller): `expert-lines --set FRA --seed 1 --jobs 6 --turns room-turns.json --out <ledger>/room-rows.jsonl`. Expected: no `chooseSingleReplacementEffect` or `chooseColors` row and no `too_many_histories` from color variants; report each reason's count, how many `color_given` are recorded, and the slowest Room turn's seconds.
- [ ] **Step 6: HOB check.** Expected: identical.
- [ ] **Step 7: Commit.** `git commit -m "feat: Room of Refuge's color given: the expert's line first, then the realistic color"`.

### Task 3: Prepare in the helper

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/View.java:87-148` (beside `isAdventurePermission` / `onAdventure`)
- Modify: `forge-helper/src/main/java/wtp/helper/Export.java:77-135` (command-zone loop ~line 130), `:144-167` (`untilLeavesUnsupported`), `:215-301` (the zone strings paired with cards by index, ~lines 241–242)
- Modify: `forge-helper/src/main/java/wtp/helper/Games.java:70-130` (`load`, `flag`)
- Modify: `forge-helper/src/main/java/wtp/helper/Position.java:54-101` (`CardPos.prepared`, validated as `untilLeaves` is)
- Modify: `forge-helper/src/main/java/wtp/helper/Labels.java` (the copy's cast label)
- Modify: `forge-helper/README.md` (~lines 328, 361, 380, 410), `forge-helper/NOTES.md`
- Test: `forge-helper/src/test/java/wtp/helper/PrepareTest.java` (new)

**Interfaces:**
- Produces: view and position field `"prepared": true` on a battlefield card; `static boolean View.isPreparedEffect(Card e)`; `static boolean Export.isPrepareCommand(GameCommand gc, Card c)`; the copy's cast label carries `"card": <creature's view id>` and `"face": "<spell face name>"`.

- [ ] **Step 1: Write the failing tests** in `PrepareTest`, with Vigorbloom Vanguard (enters prepared; spell Seed Suture) cast from the expert's hand unless noted:

```java
@Test public void entersPreparedIsShownOnTheCreatureOnly()
    // after it resolves: prepared == true on the creature; no command-zone card and no exile card in the view
@Test public void exportReloadKeepsPreparedAndTheCast()
    // export then load: same View.fingerprint; the root offers a cast with face "Seed Suture", card = the creature's id
@Test public void castingTheSpellUnprepares()
    // take that cast: prepared gone, Seed Suture resolved
@Test public void castOnOneTurnExportedTheNext()
    // cast the spell, pass to the next turn, export: ok (the spent lambda is accepted), reloaded creature not prepared
@Test public void preparedAgainCarriesTwoLambdas()      // Review Focus 2
    // Paradox Shaper: cast its spell, next upkeep it becomes prepared again: export ok, reload prepared, one cast offered
@Test public void preparingWhilePreparedIsANoOp()
    // run AlterAttribute Prepared directly on a prepared creature: still one copy, one effect, one cast option
@Test public void leavingUnprepares()                   // Review Focus 3
    // bounce it and recast it: prepared only because it entered prepared again; no leftover copy or effect
@Test public void twoReloadsAreIdentical()
    // export, load, export, load: equal fingerprints
@Test public void prepareLambdaShapeIsPinned()
    // isPrepareCommand recognises AlterAttributeEffect's lambda by class-name prefix and its captured card;
    // fails loudly if Forge's shape changes
@Test public void otherLeavesPlayCommandStillRefused()  // a non-prepare leaves-play command -> leaves_play
@Test public void otherCommandZoneEffectStillRefused()  // a non-prepare command-zone effect -> command_zone
@Test public void preparedOnAHiddenCardIsABadRequest()  // Position rejects prepared on a hidden card
@Test public void prowessTriggersOnTheCopy()            // Pompous Battlemage: casting its spell triggers prowess
@Test public void viciousVerseGivesHaste()              // Whiplash Wordsmith: its spell lets it attack that turn
@Test public void infiniteCourseworkUnprepares()       // the Aura on the opponent's prepared creature: tapped, unprepared, export ok,
                                                       // no leftover copy or effect, a reload doesn't re-prepare it
@Test public void arenaPreparesByActivation()          // Hexhaven Dueling Arena's {4},{T}: the target becomes prepared; export/reload keeps it
@Test public void arenaAfterCombatPreparesAnAttacker() // its {2},{T}: offered in main 2 only, targets only a creature that attacked this turn
@Test public void codieCopiesThePreparedSpell()        // Codie, Ravenous Codex: casting a prepared spell makes a copy;
                                                       // the cast is labelled once (the creature's), the copy is a trigger, not a second cast;
                                                       // the copy's "may choose new targets" is enumerated as a decision, or the line is Unsupported by name
```

- [ ] **Step 2: Run to verify they fail.** `-Dtest=PrepareTest`. Expected: FAIL (`leaves_play: Vigorbloom Vanguard: command`).
- [ ] **Step 3: Implement.**
  - `View.isPreparedEffect(Card e)`: an effect whose `getEffectSource()` is a battlefield card with `getPrepared() == e`, remembering one exiled card in `PreparedSpell` state. The view skips it and that exiled card, and marks the source `prepared`.
  - `Export.isPrepareCommand(GameCommand gc, Card c)`: class name starts with `forge.game.ability.effects.AlterAttributeEffect$$Lambda` and its captured card (`arg$1`) is `c`. `untilLeavesUnsupported` skips any number of these, prepared or not: a spent one does nothing, and a reload re-prepare adds its own.
  - The command-zone loop accepts `isPreparedEffect`. The copy (a token) is removed from both the zone's cards and GameState's card strings at the same index, after the length check and before `card()`.
  - Load: `flag` collects `prepared` cards as it does `untilLeaves`. After it, each is re-prepared: build `DB$ AlterAttribute | Defined$ Self | Attributes$ Prepared` with the card as host, `sa.setActivatingPlayer(c.getController())`, resolve with `AbilityUtils.resolve`, then assert `c.isPrepared()` (an `IllegalStateException` otherwise: a card with no `PreparedSpell` state is skipped silently by Forge).
  - Labels: a cast whose host is a remembered copy names the creature.
- [ ] **Step 4: Run to verify they pass**, then the whole helper suite; rebuild the jar. Expected: all pass.
- [ ] **Step 5: HOB check.** Expected: identical.
- [ ] **Step 6: Commit.** `git commit -m "feat(helper): prepared creatures export, reload and cast their spell"`.

### Task 4: Prepare in the pipeline

**Files:**
- Modify: `pipeline/src/wtp/position.py:23` (`VERIFIED_LAYOUTS`), `:145-146`
- Modify: `pipeline/src/wtp/matching.py` (face matching ~lines 6–7, `_spell_texts` ~line 282) only where a test fails
- Modify: `pipeline/src/wtp/history.py` (held-up, ~lines 1022–1038) only where a test fails
- Modify: `docs/pipeline-notes.md` (Card mechanics: prepare)
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_position.py`, `pipeline/tests/test_history.py`

**Interfaces:**
- Consumes: Task 3's cast label (`card`, `face`).
- Produces: `VERIFIED_LAYOUTS == frozenset({"adventure", "prepare"})`.

- [ ] **Step 1: Write the failing tests** (`TST` oracle entries: `Tst Prepper // Tst Suture` and `Tst Other // Tst Suture`, layout `prepare`, separate spell IDs; `Tst Hasty // Tst Trick`, its spell an instant):

```python
def test_prepare_layout_is_verified():           # test_position.py: no layout:prepare gap for a Tst Prepper position
def test_copy_cast_matches_its_spell_face():      # spell ID in user_instants_sorceries_cast; line casts face "Tst Suture" -> match
def test_copy_cast_is_not_the_creature():         # record lists only the creature cast; the copy-cast line doesn't match
def test_shared_spell_names_the_right_creature(): # Review Focus 4: Tst Prepper's spell ID recorded; Tst Other's copy cast doesn't match
def test_same_name_creatures_are_one_play():      # two prepared Tst Preppers, one cast recorded: both lines fit as one play, not ambiguous_activation
def test_prepared_instant_is_held_up():           # Review Focus 1 (test_history.py): Tst Hasty prepared, mana left for Tst Trick
                                                  # -> Tst Trick among held_up plays, priced
def test_held_up_instant_cast_next_turn_is_proven():  # the opponent's-turn record has Tst Trick's spell ID -> proven
```

- [ ] **Step 2: Run to verify they fail.** `.venv/Scripts/python -m pytest pipeline/tests -k "prepare or prepared or copy_cast or shared_spell or same_name" -v`. Expected: FAIL at least on `VERIFIED_LAYOUTS`; each other failure names where the code must change.
- [ ] **Step 3: Implement** the smallest change that passes: add `"prepare"` with a comment naming these tests; elsewhere only what a failing test requires.
- [ ] **Step 4: Run to verify they pass**, then the full pipeline suite. Expected: all pass.
- [ ] **Step 5: Prepare turns** (controller): `--turns prepare-turns.json --out <ledger>/prepare-rows.jsonl`. Expected: no `layout:prepare` row and no `leaves_play` row naming a prepare creature; report each reason's count.
- [ ] **Step 6: pipeline-notes** gets the prepare entry (17Lands' per-creature spell IDs, where the copy cast is listed, the logged texts; Arc of Fortune and the spells that draw, surveil, rummage, mill or search: their later decisions take the existing sampled path, `uncompared`). **Commit:** `git commit -m "feat(pipeline): prepare verified; the copy cast matched by face"`.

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
it("tags a prepared creature", ...)                    // Card: text "Prepared"
it("offers a prepared creature's spell from the creature", ...)
   // Board: castable strip lists "Tst Suture" tagged "Prepared spell"; clicking it takes the cast edge
it("never offers the spell from the hand", ...)        // a prepare creature in hand: only the creature is castable
it("drops the tag after the spell is cast", ...)
it("names the copy cast with its creature", ...)       // events: "Tst Suture, from Tst Prepper"
it("hovering a prepared creature shows its spell face", ...)  // image from cards.scryfall.io, the spell's face
```

- [ ] **Step 2: Run to verify they fail.** `cd site && npx vitest run src/components/Board.test.ts src/components/Card.test.ts src/lib/events.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the Adventure pattern at `Board.svelte` ~line 391 (`c.on_adventure || offered(c)`), the texts as in the tests; document `prepared` in docs/puzzle-format.md.
- [ ] **Step 4: Run to verify they pass**, then `npx vitest run`. Expected: all pass. Unit tests only; screenshots wait for the gate (docs/workflow.md).
- [ ] **Step 5: Commit.** `git commit -m "feat(site): prepared creatures and their spells"`.

### Task 6: A search that finds nothing ends, in the graph too (added 2026-11-28, user)

Found before the gate: 19 of the prepare-turns run's 36 `too_large` turns (and 8 `hidden_zone`) had a basic landcycler in the expert's hand. "Cancel the search?" after an empty pick was a node in graph mode, and "no" re-asks the same search, an endless chain. Replay mode already answered yes (ce12f18).

- `EnumeratingController.confirmAction` (~line 533): answer the cancel-search prompt yes in both modes.
- Tests: `RunnerTest.searchThatFindsNothingEnds`, `GraphTest.landcyclingGraphCompletes` (Hexhaven Battalion).
- Measure: the cycler turns from the prepare-turns run; HOB check (its one cycler turn may change, for the better).

### Task 7: Empower Jace's abilities replay, and its token reloads (added 2026-11-29, user)

The gate's no_match step: 126 of 200 no_match rows fail on a logged Jace activation. Replay mode offered a play only
by allow-list name, which for an ability was the host's name, "Jace Token", while 17Lands logs "Jace". The export
also reloaded the token from its generic script as "Token" without the Jace type (export_mismatch).

- [x] EmpowerTest: replay offers Jace's ability by its logged name; an exported Jace reloads as Jace Token with its
  loyalty; a reloaded Jace empowered again keeps one token (LOYALTY 4). Each fails first.
- [x] playName drops a token's " Token" (held-up names follow: HeldUpTest's Food); Position `empower` flag, written by
  Export from the token's Empower ability and rebuilt in Games.load.
- [x] Re-run only the gate rows whose game, up to the row's turn, logs a token's activation or an empower, and splice
  them into data/expert-lines/FRA.jsonl (in any other game the fix is a no-op); report the funnel against the gate's.

### Pre-gate amendment: Tasks 8–14 (added 2026-11-29, user; revised after the technical and Limited plan reviews)

From the pre-gate survey of the 500 gate rows after Task 7 (ledger, "Pre-gate survey"; docs/workflow.md "Find the
foreseeable blockers"). Row counts are upper bounds and overlap. Every task is test-first with `TST` fixtures and
ends with a one-line expectation for the targeted re-run. Rulings: R7 (surveil/mill histories, Task 14) and R8
(trigger tails, Task 13). Helper tasks read forge-helper/NOTES.md first and append "Plan 6 Task N findings".
Bundles (same files, one implementer and one review each, run in this order since 8, 10/11 and 12 all edit
EnumeratingController): 8; 9+13 (matching.py, 9 first); 10+11; 12; 14; 15 (after 8). Stop after each bundle's review.
Standing rule for every task: no FRA pinned row is lost, and HOB rows are identical unless the task names why.

#### Task 8: Attacks at planeswalkers, in replay (84 rows `unsupported:attack_target`)
Jace survives now, so a defender can control a planeswalker. 81 of the 84 rows stop on a history turn; 3 on the
puzzle turn. Scope: replay mode (allow-lists) only. In graph mode a planeswalker defender still rejects
`attack_target`, so no puzzle answer has a defender and the site is unchanged (a later plan can add a target
picker: "Attack Jace (opponent's) with A, B; the player with C").
- Helper: `EnumeratingController` attackers ~line 676 enumerates each attacker's defender among Forge's legal
  defenders. Check the full product (P+2 choices per attacker, P planeswalkers) against `MAX_OPTIONS` before
  building the list (`subsets` pre-checks only 2^n).
- Label `{"attackers":[ids],"at":{"<attacker id>":<planeswalker id>}}`, listing only attackers not at the player,
  so labels and fingerprints without planeswalkers are unchanged. `View` combat entries (View.java ~71-83) and
  `canon` (~558-567) gain `at` (absent when at the player), so "at Jace" and "at the player" never share a
  fingerprint or a GraphBuilder merge (~169-171) or a `blockKey`. `at` joins `Labels.CARD_FIELDS` (Labels.java ~27)
  with key and value mapped through `cardKey` (not the damage-number object branch of `idFree`, ~86-95);
  `lines._ID_FIELDS` (lines.py ~101-124) and site `compare.ts` `ID_FIELDS` (~34) learn it.
- The record has no attack targets. A blocked attacker without trample deals its target nothing, so defender life
  and Jace's survival can't tell its target; equal-power unblocked attackers swapped between Jace and the player
  look alike. Jace's loyalty is not in the record (EndState has no counters). So histories that end differing in
  any counter, loyalty included, stay `ambiguous_history` (never R7). A "deals combat damage to a player" trigger
  that fired or didn't is evidence, as any logged trigger is.
- Combat with a planeswalker that leaves mid-combat (removed by an instant, or first-strike damage): attackers at
  it deal no damage; test it.
- Tests: replay with the opponent controlling a Jace token (`u_empower` + `"empower":"Jace"`): an attack at Jace is
  offered and removes loyalty; a record whose defender's life is unchanged keeps only the at-Jace line; two
  histories that differ only by a blocked attacker's target, leaving Jace at 1 or 3, are ambiguous; a position
  without planeswalkers has unchanged labels and fingerprints; graph mode with a planeswalker defender still
  rejects `attack_target`; an empower that adds to a live Jace and one that makes a new Jace after the old one
  died that turn both count loyalty right.
- Expect: most of the 81 history rows move on; some to `ambiguous_history` (`differs:['counters']`), including the
  opponent's attacks at the expert's Jace on later turns.

#### Task 9: An ability of a token that died that turn (~30 no_match)
Jace's −1 can take it to 0 loyalty: 17Lands logs the surveil (ID 208424) but Jace is on no end-of-turn list, so
`matching._cards_of` (~line 290) and `_player_names` (~line 311) give the text no owner, the allow-list lacks Jace,
and Forge's line keeps a Jace the record lacks. Fix: a player's names also include the tokens their known cards
can create, from Scryfall's `all_parts` entries with `component == "token"` (every empower card has
`('token','Jace')`), which `oracle._card` (~line 46) keeps in a new `OracleCard` field defaulting to `()` so
existing fixtures still build. Set-agnostic. Token names also widen `_ambiguous`, so Task 13 measures after this.
- Tests: the oracle keeps a card's token parts; a turn that casts an empowering spell and logs "Surveil 1." with no
  Jace on any list classifies it as Jace's activation; a card with no token parts changes nothing.
- Expect: ~30 no_match rows change.

#### Task 13: "Draw a card" vs a trigger's tail (17 rows `ambiguous_activation`) — ruling R8
Checked (2026-11-29; the user asked to check first): 17Lands logs Jace's −1/−3 under their own IDs, 208424
"Surveil 1." and 208425 "Draw a card.", and the triggers they collide with log their own whole text under other
IDs (Way of the Mind Sculptor 208345, Semester Foreseer 121445, Proctor of Potential 208252). The collision is
ours: `matching._abilities` and `_trigger_lines` (~lines 237–263) keep every comma tail of every trigger, and
`_ambiguous` (~line 362) rejects a turn whose activation text is any tail. Tails are real for some triggers
(1,500 sampled games: FRA 299 tail-only logs, HOB 2,223; e.g. Down, Down to Goblin-town, The Mountain-king's
Return, Primal Witchstalker, Tether Technician). Fix: keep a trigger line's tails only for the line shapes 17Lands
logs as tails. A shape keeps its tails unless a measurement shows zero tail-only logs for it on both HOB and FRA
(conservative default); intervening-"if" and "you may" lines stay in the measured set. The measurement is a
scratch script over `data/`, recorded in pipeline-notes, not a test. No IDs in code.
- Fewer tails also loosen `_classified`, `fired_progress` and `_two_targets` (fewer kills can mean new pins), so
  check FRA pinned rows unchanged besides HOB identical.
- Tests (synthetic copies of the three colliding shapes): a plain "When ~ enters, surveil 1." and Way of the Mind
  Sculptor's "Whenever you activate…, if …, draw a card." no longer make an activation ambiguous; a reflexive
  "when you do" tail and a saga chapter's still match; a turn where a Jace dies to its own −1 and a surveil
  enters-trigger also fires (Tasks 9 and 13 together) classifies both.
- Expect: most of the 17 move on.

#### Task 10: Discard and behold as cast costs (21 rows `cost:CostDiscard`; Countersculpt's behold)
Twinned Vision's flashback (8), Murmuring Volume (5), others. The rejection is `Costs.choiceFree` (Costs.java ~49),
reached through `getCostDecisionMaker` (EnumeratingController ~957). Add `visit(CostDiscard)` to the `Sacrifices`
cost chooser (~964-978): a `cost` decision, label `{"cards":[ids]}`, over the payer's named hand cards only; a
hidden placeholder is never offered (the opponent's discard is named by `history._reveal`, ~line 425, from the
record, as README ~114 allows for effect discards; a cost differs only in being chosen at cast). Only
`Discard<N/Card>` with a number; Hand, Random and X amounts keep rejecting. Widening `choiceFree` also reaches
resolve-time discards through `unpaidPart` (Costs.java ~41): pin that with a test or exclude it. Do the same for a
cast-time `CostBehold` (Countersculpt's "behold a Jace or pay {1}"), offering named cards only.
- The discarded card is part of the expert's answer where it's the puzzle turn, graded like prepare. A cost
  discard is matched to a `cards_discarded` entry no other discard that turn uses, or the line fails.
- Tests: an expert discard cost offers one option per distinct named hand card and the card ends in the
  graveyard; the opponent's recorded discard is offered as its named card; landcycling is unchanged; a turn with a
  flashback discard and a cleanup discard matches each to its own entry; Countersculpt beholding a Jace token and
  paying {1} are both offered.
- Expect: most of the 21 move on; Countersculpt's 4 stack_targets rows need Task 12 too.

#### Task 11: Choosing X (13 rows `number_range:announce_X`)
Fblthp (6) and others. `announceRequirements` (EnumeratingController ~591) calls `Combinations` (~line 69), which
rejects a range of 20 or more. Bound the range only when the variable is X and `sa.costHasManaX()` (ChooseNumber
and BidLife also come here), by the largest X the payer can pay, reusing HeldUp's X loop (HeldUp.java ~442) over
`ManaPayments.payable` (~82). Under `no_mana`, reject `land_profile_payment`. X isn't logged: it is narrowed by
what the record shows (cards found, mana left for later plays). On the puzzle turn, if more than one X fits the
record the answer accepts every X that fits, or the turn rejects `ambiguous_x`; one X is never shown as the
expert's.
- Tests: Fblthp with 4 lands offers X 0..2, X=0 included; a range still over 20 after the bound rejects as
  before; a ChooseNumber effect is unchanged.
- Expect: most of the 13 move on; an X that changes only counters (Guiding Hydra) lands on `ambiguous_history`.

#### Task 12: Spells that target spells (33 rows `stack_targets`; 2 rows "no options for damage")
Icy Reception (19; mode one counters a creature or legendary spell unless its controller pays {3}, mode two is
−5/−0), Countersculpt (4). `EnumeratingController.chooseTargetsFor` ~line 453 rejects any stack-zone target, which
drops the turn even when the other mode was used. Forge targets a spell as its SpellAbility
(TargetSelection.java ~269-277, `canTargetSpellAbility`), not as the card `getAllCandidates` returns, and
`Labels.entity` (Labels.java ~58-61) throws on a SpellAbility: candidates are `game.getStack()` spells that pass
`canTargetSpellAbility`, assigned as the SpellAbility and labelled by the host card id (as `View.ref`, ~264).
- "Unless its controller pays {3}" is a choice of the targeted spell's controller, already a node; the record shows
  which (the spell resolved or is in the graveyard). Which mode was cast is read from the record (a countered spell
  in the graveyard, or the creature's damage); a turn where it can't be told stays ambiguous.
- "No options for damage": Forge skips attackers with power ≤0 (Combat.java ~781-785) but not blockers (~724-746);
  a blocker at negative power (Icy Reception's −5/−0 on it) reaches `assignCombatDamage` (EnumeratingController
  ~712) with damage below 0 and `damageSplits` returns nothing. `assignCombatDamage` returns an empty map when
  damage ≤ 0.
- Tests: an opponent's counterspell on the expert's creature spell is offered with that spell as target and the
  countered spell ends in the graveyard; paying {3} and not paying are both nodes; the −5/−0 mode is offered
  alongside; a blocker given −5/−0 gives no damage node and no crash.
- Expect: most of the 33 move on; the 2 crash rows move on.

#### Task 14: Histories that differ only by an unseen surveil or mill — ruling R7
User ruling (2026-11-29): pick one deterministically. Where: `history._groups` (~line 645, which already merges
colour-only differences), so it applies every turn, before `_too_many` (~661, `too_many_histories` at ~1251) and
`settle_roots`. Roots whose views are equal once hidden graveyard/exile cards and sampled library cards are left
out merge into the first in a stable order. A history the later turns killed entirely (`later_turns:none`) is
never a pick. Histories that differ in any known card or any counter (loyalty included) stay ambiguous.
Guards (a picked placement must never reach the solver):
- R7 applies only to turns before the position; the puzzle turn's own surveil or mill is the expert's decision and
  is never picked.
- A merged rebuild is marked (`detail: "picked:graveyard"`), and `position.rebuilt_gaps` (~150-215) treats any
  graveyard-reading text of either player as `hidden_zone` for it, counts included (the count exemption at
  ~36-46 assumes a known count, which a pick doesn't give): "for each card in your graveyard", threshold,
  delirium, descend and the like.
- A card the pick placed in a graveyard stays `hidden` (never its sampled name), and a pick is refused when a
  placed card could be cast or activated from its zone at the position (flashback).
- If the puzzle turn draws beyond its recorded draws, surveils or mills from a library whose top the pick decided,
  the turn is `hidden_zone`.
- Primal Witchstalker's mill-and-return turns are outside R7 (deferred below).
- Tests: two roots differing only by a hidden card's graveyard/library place merge, with the detail; differing by
  a known card or by a counter stay apart; same inputs and seed give the same pick; a count-reading card on the
  opponent's side makes the picked rebuild `hidden_zone`, both when the pick left the card in the library and when
  it put it in the graveyard; a flashback card placed by the pick refuses the merge.
- Expect: about 12 of the 50 move on directly (detail `later_turns:several` 6, plus `too_many_histories` merges);
  the 17 `later_turns:unsupported:attack_target` ones follow Task 8.

#### Task 15: Attacks at planeswalkers on the puzzle turn, and the site's target picker (added 2026-11-29, user: high priority, moved here from the roadmap's plan 7; revised after the technical and Limited reviews)
Once Task 8 lets histories through, every FRA puzzle turn where the defender controls a Jace would reject
`attack_target` in graph mode, and Jace is in most FRA games. Runs after Task 8 (reuses its `at` label, view,
`canon`, `Labels` and ID-walk changes). Two briefs, one review each: helper+pipeline first (it fixes the puzzle
format), then site. A UI sketch comes first (below) and the user approves it before the site brief.

**The rule: the answer is the set of defender maps that fit the record.** 17Lands records attackers, not their
defenders. An attacker's defender is pinned only when every line that fits the record agrees on it; nothing else
is evidence on its own (unblocked, trample, deathtouch, first strike, lifelink, prevention: all fall out of the
fit). `Outcome` already holds counters (matching.py ~472), so lines whose defender choices change the board end
differently and are `ambiguous` as today (`differs:['counters']`, settled by later turns or rejected). Lines that
differ only in `at` share one Outcome: today `found[0]` is pinned silently (lines.py ~446).
- Pipeline: after pinning, `accepted` = the name-level `at` maps of every line in `found` with the pinned Outcome
  and the pinned attacker names (a map with no planeswalker named is the plain attack). Burn whose target is also
  unrecorded is part of the same fit, so totals that compensate (3 to face + 2 at Jace vs 2 + 3) stay together.
  Later turns already replayed may narrow `accepted` (an opponent's −3 next turn shows Jace kept 3 or more, after
  any empower), never reject. No `ambiguous_attack_target`.
- The puzzle gains `attack_at: [{<attacker id>: <defender id> | "player"}, ...]` in the expert attack node's view
  ids, written only when there are two or more maps (omitted otherwise, so other puzzles stay byte-identical).
  Identical attackers are interchangeable, as same-name creatures already are.
- `lines._narrow` (~203-206) keeps the recorded-block override at the block key of every accepted map's
  checkpoint, so a solver who picks an equally correct defender still meets the recorded blocks (`realBlocks`,
  compare.ts ~285), not simulated ones.
- grade.py has no answer mirror; its changes: `_item` (~234-236) carries sorted (attacker, defender) name pairs when
  the label has `at`; `_attack_kind` (~184-219) returns `planeswalker` when an option at the node has `at` and
  neither contested nor racing applies, with a new WHY and weight beside `RACING_WEIGHT` that the user sets.
- Files: `Verdict` (lines.py ~38) and the cli.py row; puzzle.py `build_puzzle` (~211-225, written like the `guessed`
  spread); `docs/puzzle-format.md` (`attack_at`, `combat[].at`); forge-helper/README.md (~279).
- Helper: the one guard in `declareAttackers` (EnumeratingController ~676) lifts for planeswalkers in graph mode
  too and stays for battles; the option dedupe collapses identical creatures swapped between defenders.
- Site (no rules on the site, puzzle.ts ~1): the picker shows when an option at the attack node has `at`.
  `interact.ts` `attackOption` (~37-44) matches the attacker set and the picked `at` map, pairing each identical
  creature's text with its defender. `compare.ts` `run` (~180-188): the attack's details gain defenders, and
  `equal` (~199) and `realBlocks` accept a map in `attack_at` (or equal to the expert's when absent). `events.ts`
  `steps` (~69, ~153) "A attacks Jace"; `play.ts` (~221, ~270) passes and reads `at`; `text.ts` `describe`
  (~268); `puzzle.ts` types (`View.combat[].at?`, `Label.at?`, `Puzzle.attack_at?`). walk.ts and reveal.ts only
  if a test shows they need it. A solver's accepted alternative continues on the expert's node.
- Wording (Limited review): "Attack Jace (3) with A, B; the opponent with C"; with a planeswalker on board but all at
  the opponent, "Attack the opponent with A, B, C"; boards without one keep today's text exactly. Same-name
  planeswalkers are told apart by loyalty or position.
- UI (sketch first in `docs/mockups/`, user approves): every attacker shows a visible chip "→ Opponent / → Jace (3)",
  defaulting to the opponent, only when the node offers `at`; nothing marks which attackers are open before
  submission. Board.svelte's fight columns (~410-484, ~620-628) need a place for an attacker at Jace.
- Reveal: a pinned defender says why ("The opponent's life fell by 3 and Jace survived, so Grizzly attacked
  Jace"); an accepted alternative says "17Lands doesn't record whether Bear attacked Jace or the opponent, so either
  counts"; interchangeable pairs, "One of your two 2/2s attacked Jace (either counts)". No loyalty math the record
  can't support.
- Tests: graph with an opponent's Jace offers each defender per attacker; two unblocked 2/2s with Jace at 2, the
  opponent down 2 and Jace gone: one-at-Jace (either) accepted, both-at-Jace and both-at-opponent graded different;
  a blocked attacker's defender is accepted either way and meets the recorded blocks; a blocked trampler whose
  spare damage can go to the blocker or Jace stays open; a first striker kills Jace and a second attacker at Jace
  stays open; compensating burn and combat totals stay together; lifelink pins nothing; a board with Jace and a
  second planeswalker (P=2); boards without planeswalkers: every existing test unchanged with no fixture edited,
  plus the "proving a refactor changes nothing" run (HOB `--sample 50 --seed 1`, old and new jar, rows minus
  `seconds`, then `puzzles` and `grade` byte-diffed, all in scratch). Site: the chip appears only with `at`
  options, a click sets a defender, compare accepts a map in `attack_at` and rejects one outside it, the Reveal
  wording for each case.
- Expect: the gate's puzzle-turn `attack_target` count falls to battles only (0 in FRA); some puzzle turns move to
  `too_large` ((P+2)^n options per attack against `MAX_OPTIONS` 5000).

#### Deferred, named
- Lands an effect returns (≤13 no_match, Primal Witchstalker): 17Lands lists the returned land in `lands_played`,
  and the land comes from a mill of the sampled library. Not in this plan unless the user asks; re-surveyed after.
- On a solver's own line, the opponent's responses (a counterspell) are unknown; the Reveal must not suggest the
  counter would have come anyway. Checked at the gate's puzzle review.
- `hidden_zone` (33), `too_large` (18) and the remaining no_match: re-surveyed after Tasks 8–14, before the gate.

#### Re-run and re-survey (controller)
One targeted re-run: every gate row whose `reason` or `detail` names a reason one of Tasks 8–14 fixes (e.g.
`later_turns:unsupported:attack_target`), or whose game a task can touch, spliced into FRA.jsonl; then the same
survey as before. State the expectation before running. If the survey finds a new foreseeable blocker, raise it
before the gate.

### Gate: FRA again (controller; stop for the user)

- [ ] **Step 1:** `expert-lines --set FRA --sample 500 --seed 1 --jobs 6` to `data/expert-lines/FRA.jsonl`. Expect up to ~1.5 h now that most turns reach Forge.
- [ ] **Step 2:** report pinned against 4, every reason against the baseline, and `color_given` recorded / not recorded.
- [ ] **Step 3:** for the 10 most common `no_match` details, re-run one turn each and name the cause. These seed the next plan; none is fixed here.
- [ ] **Step 4:** `puzzles` and `grade` on the pinned rows; pick 5 puzzles with a prepare card or Room of Refuge (at least one held-up prepared instant and one guessed color, if any pinned) for the user to play and the Limited specialist to review. Screenshots of those 5 at the four standard sizes.
- [ ] **Step 5:** roadmap: plan 6's row with the numbers; prepare struck from "layouts to verify". Final whole-branch review (Opus), then the PR, rulings and deferred minors as its comment (docs/workflow.md step 6).

## Changes from the reviews (2026-11-28)

**User's rulings:** Room's replacement order doesn't matter; casting a prepared spell is graded; an unrecorded Room color is guessed realistically, never a reason to reject (replacing `color_unproven` and the per-color builds).

**Technical review (6 blockers, 5 minors):**
- Prepare's leaves-play command is a lambda, which has no enclosing method: recognised by class-name prefix and captured card (Task 3, `isPrepareCommand`, pinned by a test).
- A creature that cast its spell keeps the spent lambda, and one prepared again has two: any number accepted (Task 3, two tests).
- A color override would catch mana payment and every other color choice: only enters-replacement color choices are enumerated; the mono-color return stays first (Task 1, two tests).
- A Room already in play can't be varied by an override; per-color comparison too weak; color variants exhaust the cap: replaced by the ruling, plus `MAX_COLOR_VARIANTS` and color-only roots counting once (Task 2).
- Minors folded in: `blocks` and hypotheses carry the override; where a puzzle-turn Room's colors come from; the re-prepare needs an activating player and an `isPrepared` check; the copy is dropped from both index-paired lists; the enters-tapped check reads the parsed ability, not SVar text.

**Limited review (3 blockers, 8 minors):**
- The Room-in-play and weak-comparison blockers: as above.
- Prepared instants are held-up plays (Review Focus 1, Task 4 tests).
- Minors folded in: the color shown is the deck's, not WUBRG's first (`realistic_color`); a real twice-prepared test; the spell never offered from the hand; prowess on the copy; Vicious Verse's haste; same-name creatures as one play; Arc of Fortune and other library-touching spells through the sampled path.
- Codie, Ravenous Codex (rare), Infinite Coursework (a common Aura that unprepares) and Hexhaven Dueling Arena (a land that prepares by activation) are all in FRA: one Task 3 test each.
- Not folded: a scan of FRA for untap effects or chosen-color readers, no longer needed now that a color is never rejected.

## Re-reviews (2026-11-28)

**User's ruling:** a Room's color must let the expert cast everything they really cast on the puzzle turn; among the colors that do, the realistic one (demand per source, the Limited re-review's rule, replacing "most symbols"); an opponent's Room uses their seen cards. Task 2 states the rule.

**Technical re-review (ready after fixes; 1 blocker, 5 minors):** Room's choice reaches `chooseColors` (plural), not `chooseColor`: the override moved there, detected by `sa.getReplacementEffect()` (Task 1). Folded in: color branches merged before the ambiguity check, colors tried in order; later-turn evidence kept by grouping roots without color before `settle_roots`; an opponent's Room; `color_order` in `oracle.py`, which both pipeline modules import.

**Limited re-review (ready after fixes; minors):** the realistic-color rule as above; Codie's copy's new targets, Infinite Coursework on the opponent's creature, Hexhaven Dueling Arena's {2},{T} after combat (Task 3 tests).
