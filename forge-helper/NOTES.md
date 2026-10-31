# Forge notes

Shared orientation for agents working on the helper or reading Forge source. **Read this before searching Forge source**, and **append what you learn** (a short section headed with the plan and task, e.g. "Plan 3c Task 5 findings") before you report. Keep entries to facts with file paths. This file is tracked so findings outlive each plan's gitignored workspace.

## Where things are
- Forge source (pinned 2.0.15): `vendor/forge/`. Engine: `vendor/forge/forge-game/src/main/java/forge/game/`. AI: `vendor/forge/forge-ai/`. Card scripts: `vendor/forge/forge-gui/res/cardsfolder/<letter>/<name>.txt`. Grep a card script to learn how Forge implements it, e.g. Trigger vs Static, `OptionalDecider$` for "may".
- Helper: `forge-helper/src/main/java/wtp/helper/`. Tests: `forge-helper/src/test/java/wtp/helper/`.
- Game events: `forge/game/event/` (e.g. `GameEventSpellAbilityCast.java`). The helper already subscribes to events in `Combat.java` (~line 217: `l.game().subscribeToEvents(this)`). Copy that pattern.
- The helper's controller is split (2026-10-29). `EnumeratingController` holds the decisions it enumerates or routes. `RefusingController`, its base class, holds the overrides that take the only candidate or throw `Unsupported`. Its helpers:
  - `Combinations`: subsets, permutations and `MAX_OPTIONS`.
  - `Labels`: option labels and Decision 5's ID-free form.
  - `Costs`: which cost parts may be paid.
  - `CreatureTypes`: `chooseSomeType`'s options.
  - `Combat.damageSplits`.
- Trigger confirmation: `PlayerController.confirmTrigger` (forge/game/player/PlayerController.java), called through `forge/game/trigger/WrappedAbility.java`. The helper's override is in `EnumeratingController`.

## Commands and timings (measured 2026-10-28)
- Jar rebuild, `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`: 5 s.
- One test class, `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=ReplayTest`: seconds. The whole helper suite: 20 s.
- Python suite with fakes, `.venv/Scripts/python -m pytest pipeline/tests -q`: 5 s.
- Real-Forge suite, `WTP_FORGE=1 .venv/Scripts/python -m pytest pipeline/tests -q`: **3.5 min**, because each test starts its own JVM. While iterating, run only the real tests you touch with `-k`. Run the whole thing **once**, before committing.
- The pre-commit hook runs ruff, pyright and the Python suite, plus the helper suite when `forge-helper/` changes. It does not run the real-Forge tests.
- Check that Forge knows a card: the existing `check_cards` request. The test_forge helpers use it.

## Plan 3c Task 2 findings
- **Untap rules:**
  - `Card.canUntap(controller, true)` (Card.java ~4694) covers exert, "doesn't untap during your next untap step" and Untap replacement effects.
  - Player-level restrictions are the keywords `UntapAdjust` and `OnlyUntapChosen` (Untap.java ~102-118).
  - `STUN` is a counter type.
  - GameState saves neither exert nor the next-untap keyword, so the helper refuses both at export (`export_unsupported:next_untap`).
- **Payments:**
  - Attack and block taxes reach the controller only through `payCombatCost` (from `CombatUtil.checkPropagandaEffects` and `payRequiredBlockCosts`).
  - "Unless pays" and echo reach it only through `payCostToPreventEffect` (from `AbilityUtils.handleUnlessCost` and `SacrificeEffect`).
  - Both go through `EnumeratingController.payable` → `canPay`, which enumerates payments over live lands (`ManaPayments.options`).
  - Whether a cost has an unpaid mana part: `!ComputerUtilMana.calculateManaCost(cost, sa, player, true, 0, true).isPaid()`.
- **Two identical lands:** casting a {G} spell from two Forests gives Forge only one payment option. Decision 5 dedupes identical payments. So a test that needs "Forest A versus Forest B" must load the two states directly.
- **Card availability:** Forge has no instant costing exactly {1}. Forge has Island, Shore Up, Titanic Growth, Dryad Arbor and Rhystic Lightning ("unless pays", used in a ReplayTest).

## Plan 3c Task 3 findings
- **The trigger event:** `GameEventSpellAbilityCast(SpellAbilityView sa, StackItemView si, int stackIndex, String targetDescription)` is fired only in `MagicStack.push` (forge/game/zone/MagicStack.java ~565), i.e. when anything goes on the stack. `si.isTrigger()` tells triggers apart. The event holds views only.
- **How a trigger reaches the stack:** `TriggerHandler.runSingleTriggerInternal` (forge/game/trigger/TriggerHandler.java ~505-530) wraps it as `new WrappedAbility(regtrig, sa, decider)`. Non-static triggers go to `addSimultaneousStackEntry`, then to the controller's `orderAndPlaySimultaneousSa`. The helper's version (EnumeratingController ~800) calls `play(sa)` → `PlaySpellAbility.playSpellAbility`. `Static$ True` triggers (364 card scripts) go to `playTrigger` → `playSpellAbilityNoStack` and never fire the event.
- **"May" triggers:** `OptionalDecider$` sets `decider` (or a trigger with a non-zero cost does). `confirmTrigger` has one call site, `WrappedAbility.resolve` (~435), **at resolution**. So a "may" trigger is already on the stack, and has fired the event, before it is asked. A declined "may" trigger is therefore reported by the stack event alone. Recording at `confirmTrigger` adds only optional `Static$ True` triggers, whose resolve runs without the stack.
- **No legal target (CR 603.3d):** `EnumeratingController.chooseTargetsFor` returns false, `playSpellAbility` fails, and the trigger never goes on the stack. There is no event and no `confirmTrigger`. In graph mode the opponent is `PlayerControllerAi` (Combat.Opponent), so a hook in `EnumeratingController` alone would not see the opponent's triggers there.
- **Cards:** Forge has Ajani's Pridemate (LifeGained trigger), Chaplain's Blessing ({W} sorcery, gain 5), Phyrexian Arena (upkeep `Mode$ Phase`) and Auriok Champion ("another creature enters, you may gain 1 life", `OptionalDecider$ You`). Leonin Elder is also a match.
- **Event views (as built, commit 02febec):** `StackItemView.isTrigger()` (`SourceTrigger > 0`), `getSourceCard()` → `CardView`, `getActivatingPlayer()` → `PlayerView` (compare `getId()` with the live `Player.getId()`). `CardView.getCurrentState().getOracleName()` is `Card.getName(currentState)`, the name View uses. `CardView.getName()` is the display name, which can be a flavor name. `CardView.isToken()` is available.
- **Subscribing:** Forge's bus is a synchronous Guava `EventBus` (`Game.subscribeToEvents`, Game.java ~1033), so a handler sees `chooser.consumed()` as it stands when the trigger goes on the stack. `TurnRunner.Firings` subscribes in `drive`, which is after `Combat.Opponent` is built, so drive hands the recorder to the Opponent (`o.fired`) for the unasked-blocks stop.
- **Priority:** neither player gets priority while their own trigger is on the stack, and a single-option priority is no node. So a cast, its resolution and the trigger it causes usually fall on one edge.
- **Upkeep:** priority in upkeep is not a graph node, so an UNTAP-start graph's upkeep triggers land in `root_fired`.

## Plan 3c Task 4 findings
- **Python reads `fired` strictly:** `match_lines` reads `graph["root_fired"]` and every option's `o["fired"]`; `replay_turn` reads `r["fired"]` on decision and end replies (after the `rolled_back`/`rejected` checks). A helper reply or hand-built test graph without them raises `KeyError`. Test fixtures: `test_matching.Graph.opt(..., fired=...)`, `Graph(root_fired=...)`, `test_history.decision(..., fired=...)`, `end(..., fired=...)`, `Forge(fired=lambda end: [...])`.
- **Satisfied texts are in `Progress.trigs` / `other_trigs`** (sorted sets), so every memo key (`match_lines`' `(nid, used, ...)`, `replay_turn`'s `(kind, player, fp, used, attacked)`) already separates lines by which logged triggers they have satisfied.
- **Real Forge, Ajani's Pridemate + Chaplain's Blessing** (`test_real_helper_pins_by_a_logged_trigger`): with the trigger logged the turn pins with `P1P1` 1 and `trigger_pruned`; without it the two cast orders are `ambiguous`. 17Lands' Pridemate text `Whenever you gain life, put a +1/+1 counter on CARDNAME.` normalises equal to Scryfall's whole trigger line.
- **Kill fields:** `history._KILLS` maps each kill reason to its record field (`no_match` → `-`, `trigger_unfired` → `triggers`). Task 6a0's `TurnReplay.failed` should replace that map's fixed field.
- **`trigger_unfired` in `expert_line` counts only ends on lines that can count** (427d1c6): on a no-attack turn every end; on an attacking turn only override-graph ends whose checkpoint fingerprint is in `hyp`, the same filter as `found`.

## Plan 3c Task 4 fix 2 findings
- **No Saga in `test_forge.REAL_CARDS`.** Cheap Forge Sagas with a decision-free chapter I are few: most chapter I's scry, make a token (needs a token row), or sit on a transform DFC (Kumano Faces Kakkazan). Grep `Types:.*Saga` in `cardsfolder/` with `ManaCost:` to list them.
- **Chapter lines can carry a name:** "I, II, III — Pain — You draw a card and you lose 1 life." `_abilities` keeps the whole line and "pain — you draw ...", not the bare effect after the second dash.

## Plan 3c Task 6a findings
- **`game_over` on the `step` `end` reply** is `end.game().game().isGameOver()` (`TurnRunner.AtEnd` holds the `Games.Loaded`, whose `game()` is Forge's `Game`). `TurnRunner.steps` already ends the run at `l.game().isGameOver()` (TurnRunner.java ~183), so a game that ends mid-turn returns an `end` there rather than at cleanup.
- **A cheap real game over for a test:** a position with `"phase":"UNTAP"` and an empty expert library. The draw step loses the game and `step` replies `end` with `game_over: true` (`MainTest.endReplyHasGameOver`). A position that starts in MAIN1 never draws, so `BEARS` ends with `game_over: false`.
- **`Export` refuses a game-over end** (`export_unsupported:game_over`, Export.java ~54), so history.py never exports one and skips it before asking.
- **Python `fits_later` fakes:** `test_history.Forge` has no `game_over`; its subclass `GameOver` sets it by merge key. `next_position`'s `library_mismatch` / `reveal_mismatch` come from Python, not Forge, so seed-dependence tests monkeypatch `history.next_position`.

## Plan 3c Task 6c findings
- **`ManaUp`** (`ManaUp.java`) lists a player's mana sources with `Card.getManaAbilities()`, kept when `ma.canPlay()` and `CostPayment.canPayAdditionalCosts(ma.getPayCosts(), ma, false)` hold. `CostTap.canPay` is `source.canTap() && !source.isAbilitySick()`, so tapped and summoning-sick sources drop out. At the expert's cleanup an expert creature cast this turn is still sick, which is what the opponent's turn sees.
- **Acts:** it reuses `ManaPayments.acts(card, ma, null)`; a null spell skips `meetsManaRestrictions`. A restriction is `AbilityManaPart.getManaRestrictions()` (the `RestrictValid$` param) or `getExtraManaRestriction()`, non-empty. Special mana (Reflecting Pool), non-`Mana` APIs and costs other than tap, sacrifice-self, mana and life throw `Unsupported`, which `of` turns into the string `"unsupported_source"`.
- **Filter costs:** `ManaCostShard.canBePaidWithManaOfColor(byte)` is true for any colour on a generic shard and false for restricted mana here (restricted mana is not offered to pay an activation).
- **Real cards for the shapes:** Azorius Signet (`{1},{T}: Add {W}{U}`), Rugged Prairie (`{T}: Add {C}` and `{R/W},{T}: Add two of R and W`, the Mountain-plus-filter shape), the Treasure token script `c_a_treasure_sac`, Sol Ring for `{C}{C}`, Llanowar Elves, Ancient Ziggurat (`{T}: any colour, spend only on creature spells`). Mossfire Valley has only `{1},{T}: Add {R}{G}`. Eldrazi Temple's `{C}{C}` is restricted, so it gives `["-","-","G"]` beside `["C","G"]` with a Forest.
- **A creature that can attack stops `step` at `attackers`:** a test of an unsick creature must path `[0]` to reach `end`.

## Plan 3c Task 8b findings
- **The gap:** `EnumeratingController.canPay` prices through `ComputerUtilMana.calculateManaCost` (`CostAdjustment.adjust`), whose `checkRequirement` reads `ValidTarget$` from `curSa.getTargets()` across the sub-ability chain (CostAdjustment.java ~590-604). Before targets exist the reduction never applies. `PlaySpellAbility.playAbility` chooses targets (`setupTargets`, ~677) before it pays (~683), so a real cast gets the reduction.
- **What is built:** `affordable(sa)` = `canPay(sa)` or (`targetCanLowerCost` and `payableWithATarget`), used at the priority filter, `payableAlternateCost` and `getAbilityToPlay`'s `removeIf`. The gate: a targeting slot in the chain, and either an ability-level `ReduceCost` param in the chain or a static (battlefield, stack, command, plus the host: the zones `CostAdjustment` scans) that is `ReduceCost` with `ValidTarget` and no `UnlessValidTarget`, or `RaiseCost` with `UnlessValidTarget` (Mavinda). A plain `RaiseCost` with `ValidTarget` is left out. `payableWithATarget` tries one `canTarget`-legal candidate per slot (no subsets: every amount is a constant), resets targets in a `finally`, and memoizes `ManaPayments.options` by the priced cost string.
- **Counts (Forge 2.0.15):** 1,816 card scripts mention `ValidTarget$`, but only 76 cost statics use it (57 `ReduceCost`, 19 `RaiseCost`, 1 with `UnlessValidTarget`), plus about 10 ability-level `ReduceCost$` that depend on the target.
- **Real cards used:** Magnificent End ({4}{W}, {3} less if it targets a tapped creature), Uneasy Partings ({3}{U}, {1} less for an attacking nontoken creature), Ghostfire Blade (Equip {3}, {2} less for a colorless creature; a `ReduceCost` static with `ValidSpell$ Activated.Equip`), Killian, Ink Duelist ("spells you cast that target a creature cost {2} less", a cheap second reducer: with Magnificent End on a tapped target both apply and the run rejects as `chooseSingleStaticAbility`). Black Knight (protection from white) and Gladecover Scout (hexproof) are tapped-but-untargetable cases. Token scripts: `g_2_2_bear`, `w_1_1_soldier`.
- **Tests:** `TargetCostTest` (graph mode and replay mode). A case where every target choice of an offered play rolls back has no cheap real card (the check only offers a play some single legal target pays for, and every target of these spells prices the same), so the dead-end pruning stays pinned by its older tests.
- **Python side:** the expert's puzzle turn forces the opponent's lands tapped (`history._lands_tapped`), so the End scenario is tested as a replayed earlier turn through `rebuild_game` (`test_real_helper_replays_a_target_reduced_spell`), where the opponent's lands are not forced. Its opponent hand count per turn must follow the record (6 after the cast) or the end state mismatches.
- **Out of scope (yield only):** divided and stack targets (`chooseTargetsFor` rejects them anyway); Charm and Spree modes, chosen inside `playAbility` after priority; X costs, priced at 0; `COMBAT_STEPS` leaves out combat damage and end of combat, where Uneasy Partings can still be cast against attackers.
