# Plan 3b: history rebuild — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build each candidate turn's starting position by replaying the game in Forge from turn 1, both sides, keeping only histories consistent with every recorded turn. Then run 3a's expert-line search on all candidates, not just the simple ones, and win back as many of 3a's rejects as possible.

**Architecture:**
- The Java helper learns three things:
  - start a turn at its untap step, with either player active;
  - a *replay mode*, where both players' decisions are enumerated (blocks included) and each player may only make the plays the record allows;
  - export the state at the end of a turn as Position JSON, checked by a reload round trip.
- A new `history.py` drives the replay one decision at a time (`step`). It walks only the choices consistent with the turn's record (the 3a matching rule, now for either side), exports each distinct consistent end, and carries up to 8 histories forward. Later turns kill the histories that stop fitting.
- The puzzle turn's position is the surviving histories' common start. If they differ, the turn is rejected.
- 3a's `expert_line` then runs unchanged on that position. Its old gap checks shrink to what a replay can't know.

**Tech Stack:** Python 3 (stdlib only), pytest; Java 21 + Forge 2.0.15, TestNG.

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md): Offline pipeline step 2 (and 3, 5), Puzzle selection 1 and 7, Risks (history rebuild errors), "Left to the builder" (decisions before the main phase). Roadmap: [docs/roadmap.md](../../roadmap.md), plan 3b outline.

## User decisions (2026-10-27)

- **Forge replays every turn, both sides,** from turn 1 (spec step 2). No Python bookkeeping of counters or tokens.
- **Ambiguity:** keep up to `MAX_HISTORIES = 8` consistent histories, and let later turns before the puzzle turn kill the ones that stop fitting. Reject the turn (`ambiguous_history`) only if the survivors' starting positions differ.
- **Sagas and other start-of-main-phase triggers:** the puzzle starts before the trigger. The position starts at the untap step, so the chapter trigger and its choice are part of the graph. A decision *before* the main phase (an upkeep trigger with a choice) still rejects the turn, as spec Puzzle selection 1 says.
- **Decisions over sampled cards** (a look-at-top pick, a scry, a surveil, a "draw two, discard one" during the puzzle turn) keep the turn. Each such decision on the pinned line is marked *not compared*, for plan 4 to show as "not recorded: not compared", and the user is never graded on it. Whenever the record proves which card the expert took, that card is among the options: it is put where the effect looks (Task 6).
- **Graveyards:** every recorded card that died, was cast, was discarded or was sacrificed is in the graveyard (Forge puts it there). A card milled from an unknown library on an earlier turn is a hidden card. A turn is rejected only if a card usable on it reads a graveyard that holds a hidden card. Mill *during* the puzzle turn is allowed: it mills sampled cards, which the site labels simulated.

## Global Constraints

- No set code in source (`test_no_set_code_in_source`). Tests use synthetic fixtures (set `TST`) and never read `data/`.
- Anything random takes an explicit seed: the same game, turn and seed give a byte-identical rebuilt position.
- Use a game only if it is very clear what happened: every consistent history must give the same starting position, or the turn is rejected.
- Never guess silently. Every approximation in the rebuild can only drop a game (a later record check fails), never change a kept position. Where that isn't true, reject by name.
- Downloaded data is parsed, never executed. Forge runs only offline. The Java helper stays GPL-3.0-or-later with SPDX headers.
- Multi-face cards are matched by face. Only `VERIFIED_LAYOUTS` are trusted (3a's rules carry over unchanged).
- Reuse what exists: `recorded_turn`, `match_lines`, `end_state`, `outcome`, `view_name`, `expert_line`, `card_identity`, `start_board`, `turn_order`, `previous_turn`, `Lookups`, `ForgeHelper.request`, `Combat.legalBlocks`, `TurnRunner`, Forge's `GameState`.
- After any Java change, rebuild the jar: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`. Real-Forge Python tests run with `WTP_FORGE=1`.

## Review Focus

1. **Payment variants at a turn's end** (which lands paid) give many end fingerprints. They must collapse to one history (the `merge_key` ignores only lands' `tapped`), or every game with a few lands hits the cap. Every other difference (graveyard, exile, effects, chosen types) stays a separate history. The kept representative's land taps only matter to instant-speed plays on the next turn, where a wrong pick can only drop a game.
2. **A spell cast on the other player's turn** (the expert's instant on the opponent's turn) must advance the non-active player's list (`other_spells`), never the active player's.
3. **A card that leaves the expert's sampled library unseen** (mill, surveil, a scry to the graveyard) must be hidden in the next position, never kept under its sampled name.
4. **The expert draws on the opponent's turn** (unrecorded): the card that arrives in hand is put on the library top for that turn. If the guess is wrong, the end-of-turn hand check drops the game. The moved copy stays `sampled`, because the card may really have come back from the graveyard or a bounce, so the guess never becomes known.
5. **Determinism:** the same seed gives the same rebuilt position bytes, even across a helper restart mid-game.

---

### Task 1: Start a turn at its untap step, for either player

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/Position.java`, `Games.java`, `TurnRunner.java`, `View.java`, `forge-helper/README.md` (Position section)
- Test: `forge-helper/src/test/java/wtp/helper/PositionTest.java`, `GraphTest.java`

**Interfaces:**
- Produces, in Position JSON:
  - `"active": "expert"|"opponent"` (default `"expert"`) and `"phase": "UNTAP"|"MAIN1"` (default `"MAIN1"`).
    - `turn` is the game-wide turn number (`turn_order`), since Forge skips turn 1's draw by it.
    - `MAIN1` loads as today.
    - **`UNTAP` doesn't load at the untap step.** `devModeSet` never runs a phase's start (PhaseHandler.java:1205), so the untap, sickness and draw work would be skipped. Instead it loads the *other* player at `CLEANUP` of turn `turn - 1`, with the phase handler's `givePriorityToPlayer` false (the field TurnRunner already reads by reflection). Forge's own turn change then runs: `incrementTurn`, untap, clearing summoning sickness, the turn-1 draw skip, upkeep and draw.
  - Card `"hidden": true`: a placeholder (`Wastes`) in any zone of either player.
  - Card `"sampled": true`: the expert's card whose identity was drawn from the seeded library, not seen.
  - **Forge numbers cards itself.** A position's `id` only links attachments (GameState's `Id:` fills a lookup table; RunnerTest.java:42), so neither flag can be tracked by ID across loads. At load, each Position card is mapped to the Forge card it became (in each zone, Forge keeps the listed order). Flagged cards go into `Loaded.hiddenIds` and `Loaded.sampledIds` as Forge cards, so the flags follow a card across zones within a run.
  - The view shows a hidden card as `{"id","hidden":true}` and adds `"sampled": true` to a sampled card.
  - Card `"extra": "<text>"`: appended verbatim to the card's GameState text. For GameState fields the Position doesn't model, such as `|ExiledWith:7|ChosenType:Goblin`. It must start with `|` and contain no `;` or newline (`bad_request` otherwise).
- A run ends at the Position's `active` player's cleanup (it ended at the expert's), not at the other player's cleanup that an `UNTAP` load starts from.

- [ ] **Step 1: Write the failing tests:**
  - `untapStartUntapsAndDraws`: the expert is active at `UNTAP`, with a tapped Forest, a sick Grizzly Bears, library `[Mountain, Island]` and turn 3. The graph root is a `MAIN1` priority node; the Forest is untapped, the Bears isn't sick, and the Mountain is in hand.
  - `firstTurnOnThePlaySkipsTheDraw`: turn 1, the expert active at `UNTAP`, library `[Mountain]`. At the root, the hand holds no Mountain.
  - `opponentActiveTurnEndsAtTheirCleanup`: the opponent is active at `UNTAP`, turn 4. The graph is `complete`, and its `end` node's view has `active` `"opponent"` and turn 4.
  - `sagaChapterTriggerIsTheFirstDecision`: a Forge Saga whose chapter II targets a creature, with one lore counter, plus a creature on each side, the expert active at `UNTAP`. The root node's phase is `MAIN1` and its kind is `targets`.
  - `hiddenCardsInAnyZone`: an expert graveyard card with `hidden` is `{"id":…,"hidden":true}` in the view.
  - `sampledFlagFollowsTheCard`: a sampled library top card (Mountain), expert active at `UNTAP`. At the root, the Mountain in hand has `"sampled": true` and no other card does.
  - `extraIsValidated`: an `extra` without a leading `|`, or holding `;`, gets `bad_request`.
- [ ] **Step 2: Run them; expect FAIL.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=PositionTest,GraphTest`
- [ ] **Step 3: Implement.**
  - `TurnRunner.drive` ends at `ph.is(CLEANUP, active)`.
  - The `UNTAP` load skips `drive`'s `onStackResolved()`, which would give priority in the step it loads at. Write down why in the Javadoc.
  - The README says the expert is still player 0, and documents the new fields.
- [ ] **Step 4: Run the whole helper suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(helper): start a turn at its untap step for either player; hidden cards in any zone`

### Task 2: Replay mode and the `step` command

**Files:**
- Modify: `EnumeratingController.java`, `Combat.java`, `TurnRunner.java`, `Choice.java`, `Main.java`, `forge-helper/README.md`
- Test: `forge-helper/src/test/java/wtp/helper/ReplayTest.java` (new), `MainTest.java`, `ControllerCoverageTest.java` (must still pass)

**Interfaces:**
- Request field `"allow": {"expert":[face names], "opponent":[face names]}`. Each list is a **multiset**: a name appears once per play the record allows. When present, the run is in replay mode:
  - Both players get an `EnumeratingController` on the shared `Chooser`.
  - A player's priority options are `pass` plus only the plays whose face still has an unused copy in their list: a cast's `face`, a land's name, or the name of the card an activated ability belongs to. Making a play uses one copy.
  - A player's priority is a decision in **every** step where they get it, not only the main phases, combat and end step. Once their list is used up it is never a node, since one option is no decision. That bounds the non-active player's branching to the plays it still owes.
  - The defending player's block declaration is a choice of kind `blocks`, with `Combat.legalBlocks` labels (as in the `blocks` reply).
- `Choice` gains `player` (`"expert"`/`"opponent"`). Labels name players absolutely: `entity()` and `cardKey`'s `controller` compare with the loaded expert, not with the controller's own player.
- `step {"position","seed","path","allow"?}` replies with one of:
  - `{"kind","player","phase","state","fingerprint","options":[labels]}` at a decision;
  - `{"kind":"end","state","fingerprint","merge_key"}` at the active player's cleanup. `merge_key` is the fingerprint with every land's `tapped` cleared, so ends that differ only in which lands paid share it;
  - `{"kind":"rolled_back"}`;
  - `{"kind":"rejected","reason"}`.

  Without `allow`, the controllers are 3a's: the AI opponent, with the expert enumerated.

- [ ] **Step 1: Write the failing tests** in `ReplayTest`:
  - `allowListHidesUnlistedPlays`: the expert holds Grizzly Bears and Llanowar Elves with mana for both, and `allow.expert` is `["Grizzly Bears"]`. The root's options are casting the Bears, and pass.
  - `emptyAllowListsReachTheEnd`: the expert is active with no creatures and both lists are empty. `step []` is `end`.
  - `opponentDecisionsAreEnumerated`: the opponent is active with Shock in hand and a Mountain, `allow.opponent` `["Shock"]`. A step reaches a priority node with `player` `"opponent"` offering Shock. Its `targets` node offers the expert's Bears, `"expert"` and `"opponent"`.
  - `defenderBlocksAreAChoice`: the opponent is active and attacks with Grizzly Bears into the expert's Grizzly Bears. After the opponent's `attackers` node comes a `blocks` node with `player` `"expert"` and 2 options.
  - `nonActivePlayerGetsEveryStep`: on the opponent's turn, the expert holds Giant Growth (allowed) and a Forest, with a creature in play. The phases of the expert's priority nodes include `UPKEEP` and `END_OF_TURN`.
  - `usedUpAllowListEndsPriorityNodes`: the expert holds two Giant Growths and three Forests, with `allow.expert` `["Giant Growth"]`. After one is cast, no later expert priority node offers the second.
  - `mergeKeyIgnoresLandTaps`: two ends that paid for Grizzly Bears with different Forests have different `fingerprint`s and one `merge_key`.
  - `MainTest.stepRepliesAtDecisionAndEnd`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Write down in `EnumeratingController`'s Javadoc why replay mode widens priority to every step: in a replay, the record, not the puzzle's phase rules, says what happened.
- [ ] **Step 4: Run the whole helper suite; expect PASS.** Rebuild the jar.
- [ ] **Step 5: Commit** — `feat(helper): replay mode enumerates both players under allow-lists; step command`

### Task 3: The `export` command

**Files:**
- Modify: `Main.java`, `Position.java`, `View.java`, `forge-helper/README.md`
- Create: `forge-helper/src/main/java/wtp/helper/Export.java`
- Test: `forge-helper/src/test/java/wtp/helper/ExportTest.java`, `PositionTest.java` (`goldenFingerprint` changes, below)

**Interfaces:**
- `export {"position","seed","path","allow"?}`: the path must reach the `end` (`not_at_end` otherwise). The reply is `{"position":<Position JSON>,"fingerprint":<hex>}`, the game at the active player's cleanup, with the same `turn` and `active`.
- Exported card fields:
  - `id` (Forge's), `name` (front face), `tapped`, `sick`, `counters`, `attached_to`, `damage`, `token`, `back_face`, `on_adventure`;
  - `hidden` and `sampled` for the Forge cards in `hiddenIds` and `sampledIds` (Task 1). That is how Python learns which cards are which, since IDs don't survive a load;
  - `extra` for every other field GameState writes.
- **Tokens are exported by token script** (`T:`), since GameState's `TokenInfo` keeps only name, P/T, cost, colours, types and keywords (TokenInfo.java:47-62), so a reloaded Treasure would lose its sacrifice ability. A token with no script (a copy token) rejects `export_unsupported:token`.
- Every zone is exported, the opponent's hand and library as `hidden` cards.
- **Storied:** each player's enduring story (`Player.hasEnduringStory`, which GameState doesn't write) is exported as `"enduring_story": true` on the player and restored at load with `setEnduringStory`. HOB's Storied Dwarves (Bifur, Bombur, Dáin, Óin, ...) would otherwise drop every game from the moment a player has the story.
- **State GameState doesn't save rejects by name** as `export_unsupported:<what>`, checked before the round trip:
  - any card with leaves-play or change-controller commands (`getLeavesPlayCommands`: Banisher Priest's "until it leaves" return, SpellAbilityEffect.java:999-1005, isn't saved; only the `ExiledWith` link is);
  - pending delayed triggers, or until-commands queued for a later untap step or end of turn;
  - a monarch, initiative, player counters, the Ring's temptation count, or speed not at its default.
- **The view gains ability text:** each view card gets `abilities`, the sorted descriptions of its spell abilities, triggers and statics. A lost ability then fails the round trip.
  - This changes every fingerprint. `goldenFingerprint` is updated, and the 3a `data/expert-lines` rows' block-override keys are stale; Task 9 reruns them.
  - The opponent's hidden cards still show no identity.
- **Round trip:** `Export` reloads the exported position and compares `View.fingerprint` of the two views, with `phase` and `active` excluded. The live view is compared with the export's hiding applied: a revealed card back in the opponent's hand counts as hidden in both. Any difference fails with `export_mismatch`, naming the first differing card in `detail`.

Approach: take `GameState`'s per-zone card strings (`initFromGame`) and split each on `|`. Fields the Position models go to their own keys, and everything else goes to `extra` in GameState's order.

- [ ] **Step 1: Write the failing tests:**
  - `exportRoundTrips`: an expert Grizzly Bears with a `P1P1` counter and an equipped Short Sword, a Treasure token (`c_a_treasure_sac`), two hidden opponent hand cards and a sampled expert library card. `export` with the path to the end of a pass-only turn succeeds, and the export holds:
    - the counter;
    - `attached_to` on the Sword;
    - a token named `c_a_treasure_sac`;
    - 2 hidden hand cards;
    - the sampled flag.
  - `reloadedTreasureCanBeSacrificed`: loading the exported position offers the Treasure's mana ability to pay for a spell.
  - `untilItLeavesRejectsByName`: Banisher Priest cast on an opponent's creature (path through the cast and target), then `export` gives `export_unsupported:leaves_play`. Re-registering the return at load is deferred: Task 7 counts what this reject costs (Celebrate the Mountain-king in HOB), and the user decides.
  - `enduringStoryRoundTrips`: an expert with the story exports `enduring_story`, and reloads with it.
  - `exportAfterAPlayKeepsItsEffects`: the expert casts Battlegrowth on its Bears (path through the cast and target). The export's Bears has `P1P1: 1`.
  - `bouncedRevealedCardDoesNotMismatch`: a named card in the opponent's hand exports as hidden, without `export_mismatch`.
  - `exportOffTheEndIsNotAtEnd`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the whole helper suite; expect PASS.** Rebuild the jar.
- [ ] **Step 5: Commit** — `feat(helper): export a turn's end state as a round-trip-checked Position`

### Task 4: Choose a creature type (Orcrist)

**Files:**
- Modify: `EnumeratingController.java` (`chooseSomeType`), `forge-helper/README.md`, `docs/roadmap.md` (tick the Orcrist item)
- Test: `GraphTest.java`

**Interfaces:**
- Choice kind `type`, label `{"type":<name>}`.
- For `kindOfType` `"Creature"`, the options are:
  - every valid type that appears in the type line or rules text of a card in any zone, either player's. Rules text is matched with plurals ("Dwarves", "Elves", "Goblins" from "Amass Goblins"). Hidden and sampled cards' own types don't count, since their identity isn't real;
  - plus one representative of the rest (the alphabetically first valid type that appears nowhere), since types no known card has all act alike.

  Orcrist's choice only changes how many Treasures the expert gets, so this is exact for it. A future card whose chosen type lasts (a lord that names a type) could care about types only hidden or sampled cards have. Its graph would show options the record can't check, which then match or not like any other choice.
- Options are sorted. Any other `kindOfType` with at most 20 valid types enumerates them all; beyond that it stays `Unsupported("chooseSomeType")`.

- [ ] **Step 1: Write the failing test** `orcristTypeChoiceIsEnumerated`: the expert has Orcrist, Goblin-cleaver equipped on an unblocked attacker, an empty opponent board, and two Goblins in play. The graph is `complete`, and some node has kind `type`, with options including `Goblin` and exactly one type absent from every card.
- [ ] **Step 2: Run; expect FAIL** (`unsupported`, `chooseSomeType`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the whole helper suite; expect PASS.** Rebuild the jar.
- [ ] **Step 5: Commit** — `feat(helper): enumerate a chosen creature type`

### Task 5: Replay one turn against its record

**Files:**
- Modify: `pipeline/src/wtp/matching.py`, `pipeline/src/wtp/lines.py` (move `_consistent` into matching as `blocks_consistent`)
- Create: `pipeline/src/wtp/history.py`
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_history.py` (stub helper replying to `step` from a dict of path → reply)

**Interfaces:**
- `Recorded` gains `other_spells: Names = ()`, the non-active player's instants and sorceries in list order.
- `recorded_turn(game, n, lk, side: Side = "user")`:
  - For `"oppo"`: `lands`, `creatures` and `noncreatures` are the opponent's (the unprefixed fields); `spells` is `oppo_instants_sorceries_cast`; `other_spells` is `user_instants_sorceries_cast`.
  - For `"user"`: `other_spells` is `oppo_instants_sorceries_cast`.
- `blocks_consistent(label: dict, names: dict[int, str], rec: Recorded) -> bool`: 3a's rule, moved.
- `Recorded` also gains `activations: Names` and `other_activations: Names`: the active and the non-active player's logged activations, as normalised ability texts (below), sorted.
- `option_progress(label: dict, player: str, active: str, names: dict[int, str], progress: Progress, rec: Recorded, lk) -> Progress | None`: the one rule both walkers use.
  - `Progress` covers five lists in order (lands, creatures, noncreatures, spells, other_spells), plus two multisets of activations used (the active player's and the other player's).
  - A cast by the active player advances exactly one of creatures, noncreatures or spells. A cast by the other player advances `other_spells`.
  - An `activate` uses one unused logged activation of its player whose text the activated card's normalised oracle text contains; with none it is pruned. Uncounted activations would let 0, 1 or 2 pumps all match.
  - Attackers and blocks are checked by name multisets. Anything else is free.
  - `match_lines` uses it, and an `end` also needs both activation multisets used up. A 3a graph node has no `player`, so its decisions are the active player's. In 3a's graphs `activations` is empty unless logged, which only tightens them.
- **Logged activations:** 17Lands logs activations (on 3,000 HOB expert games, equip appears 4,509 times), alongside triggers and basic lands' mana abilities.
  - A logged text counts as an activation when, normalised, it **equals** one whole activated ability of one of the player's cards this turn: a line with a cost colon, its effect after the colon, or an activated keyword such as Equip. Containment isn't enough, because a trigger's text ("put a +1/+1 counter on target creature") can sit inside another card's ability. 17Lands' `abilities.csv` has only `id,text`, so an ID can't be mapped to its card.
  - The player's cards are those on the battlefield, in hand or in the graveyard at the turn's start or end, plus the turn's casts. Tokens are named as 17Lands names them ("Treasure", never Forge's script name). Mana abilities are excluded, since they are payment, not options.
  - `normalise(text, card_name)` lowercases the text, drops reminder text, and replaces `CARDNAME`, the card's name, "this creature", "this artifact", "this enchantment" and "this permanent" with one token. 17Lands writes `CARDNAME` where Scryfall writes the others (filters.py:221).
  - An activation the log missed drops the game.
- `allow_lists(game, side, n, lk) -> dict[str, list[str]]`, keys `"expert"` and `"opponent"`, each a multiset: each player's cast faces and land plays this turn, plus, for each logged activation, the name of every card it could belong to.
- `TurnReplay`, frozen: `reason: str | None`, `ends: tuple[tuple[str, tuple[int, ...]], ...]` (the first path for each distinct end `merge_key`), `steps: int`.
- `replay_turn(helper, position: dict, rec: Recorded, allow: dict, lk, seed: int, max_steps: int) -> TurnReplay`:
  - Depth-first over `step` replies, following only options `option_progress` accepts.
  - Memoized on `(kind, fingerprint, progress, attacked)` for `priority`, `attackers`, `blocks` and `end` nodes.
  - An `end` matches as in `match_lines`: every list and activation used up, the attack made (or none recorded), and `end_state == rec.end`.
  - Ends that share a `merge_key` are one end (Review Focus 1). Not `Outcome`: it ignores graveyards, exile, effects and chosen types (matching.py:204-228), so a surveil to the graveyard and a keep on top would merge.
  - `reason` is set in these cases: `no_match` (no end), `too_large` (`max_steps` reached), `unsupported:<reason>` (a `rejected` step). A `HelperError` other than `helper_died` gives `step:<code>`; `helper_died` propagates.

- [ ] **Step 1: Write the failing tests:**
  - `test_recorded_opponent_turn_swaps_the_lists`.
  - `test_other_players_cast_advances_other_spells` (Review Focus 2): on an opponent turn, the expert's recorded instant matches only a cast whose node `player` is `"expert"`.
  - `test_match_lines_unchanged_on_3a_graphs`: the existing `test_matching.py` suite passes untouched.
  - `test_allow_lists_take_casts_lands_and_logged_activations`: a TST Pump Bear on the battlefield with its pump ability logged (as `CARDNAME gets +1/+1 until end of turn.`) is allowed; an unlogged one isn't. A logged basic-land mana ability or a trigger is no activation.
  - `test_activations_are_counted`: one logged pump, and a stub offering activate twice. A line with zero or two activations doesn't match; one does.
  - `test_ends_differing_in_graveyard_stay_apart`: two matching ends with one `Outcome` but different `merge_key`s give two ends.
  - `test_replay_turn_follows_only_consistent_options`: a stub where the attackers node offers two sets. Only the recorded one is stepped into (the stub records requested paths).
  - `test_payment_variants_are_one_end` (Review Focus 1).
  - `test_blocks_node_filtered_by_record`.
  - `test_replay_turn_reasons`: `no_match`, `too_large`, `unsupported:x`, `step:forge_exception`.
- [ ] **Step 2: Run; expect FAIL.**
  Run: `.venv/Scripts/python -m pytest pipeline/tests/test_matching.py pipeline/tests/test_history.py pipeline/tests/test_lines.py -q`
- [ ] **Step 3: Implement.** `history.py`'s docstring says why the walk is driven one step at a time from Python: the record prunes nearly every option, so only consistent nodes are ever built, and the matching rule lives in one place.
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): replay one turn against its record, for either side`

### Task 6: Rebuild a game up to its candidate turns

**Files:**
- Modify: `pipeline/src/wtp/history.py`, `pipeline/src/wtp/replay.py` (`GameMeta.opp_mulligans` from `opp_num_mulligans`, default 0)
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_replay.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- `MAX_HISTORIES = 8`, `OPPONENT_LIBRARY = 33` (a 40-card deck minus a 7-card hand; the opponent's mulligans are added to it).
- `kept_hand(game, lk) -> Counter[str] | None`: the hand kept after mulligans, by card identity.
  - On the play: the expert's hand at the end of their first turn, plus that turn's land plays, casts and discards, minus its draws.
  - On the draw: the hand at the end of the opponent's first turn.
  - It is None unless the result is a sub-multiset of `opening_hand` with `7 - mulligans` cards.
- `opening_position(game, lk, seed) -> dict | str`: turn 1, `active` the player on the play, `phase` `UNTAP`, life 20 each.
  - The expert's hand is the kept hand.
  - The expert's library is the deck minus `opening_hand`, `sorted` and shuffled by `random.Random(f"{seed}:{key}:library")`, then the bottomed cards (`opening_hand` minus the kept hand), sorted and shuffled by the same stream. Every library card is `sampled`.
  - The opponent has `7 - opp_mulligans` hidden hand cards and `OPPONENT_LIBRARY + opp_mulligans` hidden library cards.
  - Returns `mulligan_unknown` if `kept_hand` is None.
- `next_position(export: dict, game, side, n, lk, seed: int) -> dict | str`: the position that starts turn `(side, n)`, from the previous turn's export. The `sampled` and `hidden` flags come from the export itself (Task 3), so each history carries its own.
  - `turn` = `turn_order(meta, side, n)`, `active`, `phase` `UNTAP`, `lands_played` 0.
  - **Sampled cards outside the library:** every `sampled` card now in a graveyard or exile becomes `hidden` (Review Focus 3).
  - **The unknown library is redrawn:** the expert's library cards still `sampled`, below any known top, are sorted by name and shuffled by `random.Random(f"{seed}:{key}:{turn}")`. A scry or a seeded shuffle then can't leave histories that differ only in cards nobody has seen, and the order stays one the site labels simulated. A bottomed-card order is lost after turn 1; it was only an order among sampled cards.
  - **The expert's known library top**, moved to the top in this order:
    - on the expert's turns, `cards_drawn` in order. These copies lose `sampled`;
    - then the cards that reached the expert's hand without a recorded draw, so a look-at-top pick or a tutor finds the card the expert really took (the user decision on sampled choices):
      - `cards_tutored` in order;
      - cards that end in the expert's hand and weren't in it at the turn's start, beyond what `cards_drawn` and `cards_tutored` explain;
      - the expert's recorded discards that weren't in hand at the turn's start (a recruit's draw, then discard, on the opponent's turn).

      The last two are sorted by name. These copies **stay** `sampled`, because the card may really have come back from the graveyard or a bounce (Review Focus 4). If the effect looked elsewhere than the top, or before a draw, no line matches and the game drops.

    The copy moved is the first in library order. Returns `library_mismatch` if a recorded draw isn't in the library.
  - **The opponent's reveals:** each card the opponent uses this turn takes the place of a hidden card, first in their hand, then at their library top. Its `id` is kept, its name set and `hidden` dropped. That covers:
    - land plays and casts on their turn, `oppo_instants_sorceries_cast` on either turn, and their discards on either turn (Down, Down to Goblin-town makes them discard on the expert's turn, and placeholders are all lands). The exception is a cast of a card they hold a castable known copy of outside the hidden zones: a creature face on an adventure, or a flashback card (Moment of Glory) in their graveyard;
    - their `cards_tutored`, which take a hidden *library* card (a search into hand, e.g. Hobbit-hole's halflingcycling, can't find a placeholder);
    - cards that enter the opponent's battlefield or hand this turn without a cast, play or tutor (by the board diff, minus tokens): a search for a basic land would otherwise find a placeholder `Wastes` and fail the board check. These take a hidden *library* card.

    Returns `reveal_mismatch` if they run out of hidden cards. The opponent discarding a placeholder instead of the named card is a separate end (Task 5's `merge_key`), so it ends as a dropped or ambiguous history, never a silent swap.
- `Rebuilt`, frozen: `reason: str | None`, `position: dict | None`, `histories: int`, `turns: int`, `steps: int`, `differs: str | None`.
  - `differs`: for `ambiguous_history` and `too_many_histories`, what the first two differing histories differ in, from their root views. It is the first of `attachments`, `counters`, `tapped`, `graveyard`, `exile`, `other` whose comparison differs. This lets Task 7 tune the cap on data: two Equipment on three creatures is already 9 histories.
- `rebuild_game(helper, game, turns: Iterable[int], lk, seed: int, max_steps: int) -> dict[int, Rebuilt]`: replays the game once, up to the last requested user turn, and returns one `Rebuilt` per requested turn.
  - At the start of every turn, each history's next position gets `step []`. Histories with the same root fingerprint are one history, the first kept.
  - More than `MAX_HISTORIES` gives `too_many_histories`.
  - Each history is replayed with `replay_turn` and each of its ends exported (`export`). An `export_mismatch` or `export_unsupported:<what>` error becomes that reason.
  - When no history survives a turn, the reason is `<replay reason>@<side><n>`, for example `no_match@oppo3`, and every later requested turn gets it too.
  - At a requested user turn, the position is the surviving histories' common start if their root fingerprints are all equal, and `ambiguous_history` otherwise. There, `step []` goes without `allow`, the mode the puzzle's graph runs in. Between turns it goes with that turn's `allow`, so every history in a comparison uses the same mode. Every opponent land is set tapped: `opponent_provably_tapped_out` proved it, and a payment representative could show otherwise.
  - A requested turn whose turn record is missing gets `no_start_board`.

- [ ] **Step 1: Write the failing tests:**
  - `test_opp_mulligans_are_parsed`.
  - `test_kept_hand_on_the_play_and_on_the_draw`, and `test_kept_hand_unknown_rejects`.
  - `test_opening_library_puts_bottomed_cards_last`.
  - `test_same_seed_same_rebuilt_position` (Review Focus 5): two runs with fresh stub helpers give equal JSON bytes.
  - `test_known_draws_move_to_the_top_in_order` (they lose `sampled`), and `test_unrecorded_hand_arrival_goes_on_top_still_sampled` (Review Focus 4).
  - `test_opponent_reveals_replace_hidden_hand_then_library`, including two copies of one card in a turn.
  - `test_opponent_fetched_land_is_revealed_from_the_library`, `test_opponent_discard_on_the_experts_turn_is_revealed`, and `test_opponent_flashback_from_graveyard_reveals_nothing`.
  - `test_tutored_and_unexplained_hand_cards_go_on_top_still_sampled`, and `test_recruit_draw_then_discard_goes_on_top`.
  - `test_sampled_card_in_graveyard_becomes_hidden` (Review Focus 3).
  - `test_unknown_library_is_redrawn_from_the_seed`: two exports differing only in the order of sampled library cards give the same next position.
  - `test_histories_with_one_root_fingerprint_merge`, `test_too_many_histories`, `test_ambiguous_history` (with `differs` `"attachments"` for two histories whose Equipment is on different creatures), `test_failure_reason_names_the_turn`.
  - `test_real_helper_rebuilds_a_counter` (`WTP_FORGE=1`): a TST game.
    - User turn 1: the expert plays a Forest.
    - User turn 2: the expert plays a Forest and casts Grizzly Bears.
    - User turn 3: the expert casts Battlegrowth (its only creature is the only target).
    - The opponent plays a Mountain on each of its turns.

    Rebuilding user turn 4 gives a position whose Bears has `P1P1: 1` and isn't sick.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): rebuild a game's history in Forge, carrying consistent histories`

### Task 7: The `history` command and a measurement gate

**Files:**
- Modify: `pipeline/src/wtp/cli.py`, `pipeline/src/wtp/paths.py` (`history_dir(data_dir)`)
- Test: `pipeline/tests/test_cli.py`

**Interfaces:**
- `python -m wtp history --set SET --sample N --seed S [--simple-only] [--max-steps M]` (defaults: N 50, S 1, M 3000).
  - Samples candidates as `expert-lines` does: from all candidates, or only the simple ones with `--simple-only`, which reproduces 3a's sample.
  - Calls `rebuild_game` once per sampled game, with one long-lived helper restarted on `helper_died`, as `expert-lines` does.
  - Writes `data/history/SET.jsonl`, one row per turn: `game_key`, `turn`, `seed`, `reason`, `histories`, `turns`, `steps`, `seconds`.
  - Writes `data/history/SET-funnel.json`, and prints the funnel.

- [ ] **Step 1: Write the failing test** `test_history_command_rebuilds_each_game_once` (stubbed `rebuild_game`: two sampled turns of one game make one call).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite; expect PASS.** Commit — `feat(pipeline): history command with a rebuild funnel`
- [ ] **Step 5: Measure:** `python -m wtp history --set HOB --sample 50 --seed 1`, and again with `--simple-only`, in the background.
- [ ] **Step 6: Stop and report to the user:**
  - both funnels;
  - seconds per game and per turn of history;
  - the three largest reasons, each with one example (`wtp show`, and the turn where it failed);
  - how often `too_many_histories` and `ambiguous_history` hit, split by `differs`;
  - steps per turn replayed (median and worst), the input to tuning `max_steps`;
  - how many `export_unsupported:<what>` rejects each kind caused. `leaves_play` decides whether to build re-registering "exile until it leaves" at load;
  - whether cycling (Hobbit-hole) shows in the ability log. If it doesn't, cycling games drop as unlogged activations.

  One threshold forces the stop whatever the numbers: under half of the simple-only sample rebuilding cleanly means a replay assumption is wrong, so investigate before Task 8. The user decides whether to tune `MAX_HISTORIES` or `max_steps` before going on.

**Measured 2026-10-27 (HOB, seed 1):** simple-only 34 of 50 ok, all candidates 23 of 50. 20 of the 21 `no_match` rows were fetch lands (Hobbit-hole, Elven Passage) whose logged activation was never attributed. User decisions: `MAX_HISTORIES` and `max_steps` stay; re-registering "exile until it leaves" waits (3 rows, all Celebrate the Mountain-king); logged triggers as evidence go to 3c. Task 7a fixes what the measurement found.

### Task 7a: Fixes from the measurement

**Files:**
- Modify: `pipeline/src/wtp/matching.py`, `pipeline/src/wtp/history.py`, the helper's search choice in replay mode (`forge-helper/src/main/java/wtp/helper/EnumeratingController.java`), `forge-helper/README.md`
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_history.py`, the helper's tests

**Fixes:**
- **Self-reference "this land".** `matching._SELF` lacks `this land`, so "{T}, Sacrifice this land: ..." never equals 17Lands' "Sacrifice CARDNAME: ...", and a fetch land's logged activation has no owner. Every game where either player cracks one fails as `no_match`: about 15% of the expert's HOB games, 12% of the opponent's.
- **Typed cycling.** `_ACTIVATED_KEYWORD` matches `cycling` only at the start of the line, so "Halflingcycling {4}" (and "Basic landcycling") is never an activated ability. It must match any `<word>cycling`.
- **Searches and confirms are memoized.** `_MEMO_KINDS` lacks `cards` and `confirm`. An optional search's "find nothing" → confirm no → the same search is a cycle with one fingerprint, which the walk follows until `too_large` (Old Thrush: 3,020 steps; 99 memoized).
- **A search never finds a placeholder.** The opponent's hidden library is `Wastes`, a basic land, so their basic-land search could take a placeholder and leave a nameless permanent (a `KeyError` in `view_name` that kills the batch). In replay mode, a hidden card is never among a search's options. `_reveal` already names the card that arrived, from the board diff, at their library bottom, so the search finds the real card. Where nothing revealed it, no option matches and the game drops.
- **Safety net:** a nameless card in a zone the end check compares by name is a mismatch, never an exception.

- [ ] **Step 1: Write the failing tests:** `test_this_land_activation_is_attributed`, `test_typed_cycling_is_activated`, `test_optional_search_cycle_is_memoized`, a helper test that a replay-mode search lists no hidden card, `test_nameless_card_is_a_mismatch`, and a `WTP_FORGE=1` rebuild where the opponent cracks a fetch land into a revealed basic.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar after the Java change.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.** Commit — `fix(pipeline): attribute fetch-land and typed-cycling activations; searches never find placeholders`
- [ ] **Step 5: Re-measure** both samples as in Task 7 Step 5, and report both funnels against Task 7's.

**Re-measured after 7a:** simple-only 43 of 50 ok, all candidates 27 of 50. User decisions: Task 7b adds "unless" costs (Elven Passage); re-registering "exile until it leaves" (Celebrate the Mountain-king, 4 rows) is Task 10, after Task 9.

### Task 7b: Optional "unless" costs, such as behold

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/EnumeratingController.java` (`payCostToPreventEffect`, today `Unsupported`), the cost payment it uses, `forge-helper/README.md`
- Test: the helper's tests, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Forge asks `payCostToPreventEffect` for every `UnlessCost` a player may pay: Elven Passage's "You may behold an Elf. If you do, untap that land" (`UnlessSwitched`), and "unless its controller pays {X}" taxes. It becomes a `confirm`-style decision (pay or don't) for the paying player, in both modes. It is offered only when Forge says the cost can be paid. The payment's own choices go through the existing decisions: which mana, and, for behold, which Elf to choose or reveal. This holds for any behold quality, not only Elves, and for any cost the helper already pays.
- A cost the helper can't pay stays `unsupported:<cost>`, by name, never a silent refusal.
- In a history, Elven Passage's two answers differ only in a land's `tapped`, which `merge_key` ignores, so they are one history.

- [ ] **Step 1: Write the failing tests:** pay and don't-pay are both offered for a behold-an-Elf rider with an Elf on the battlefield, and with one only in hand (the reveal); for a behold of another quality (a second behold card, any type); only don't-pay without a payable cost; a generic mana "unless pays" tax; a `WTP_FORGE=1` rebuild through an Elven Passage crack.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.** Commit — `feat(helper): enumerate optional unless costs such as behold`

### Task 8: Gaps and the expert's line on rebuilt positions

**Files:**
- Modify: `pipeline/src/wtp/position.py`, `pipeline/src/wtp/lines.py`
- Test: `pipeline/tests/test_position.py`, `pipeline/tests/test_lines.py`

**Interfaces:**
- `rebuilt_gaps(game, n, position: dict, lk) -> tuple[str, ...]`: what a rebuilt position still can't show, in order.
  - `layout:<name>`: as in 3a.
  - `hidden_zone`, in three cases. The usable cards are the expert's hand, battlefield and exile (hidden exiled cards included, since an exile link can let the expert play one), and this turn's `cards_drawn` and `cards_tutored`, plus the opponent's battlefield. A card drawn mid-turn from the sampled library isn't scanned, since it is sampled anyway.
    - A usable card reads the opponent's hand or library: the opponent parts of 3a's `_HIDDEN`. Phase 2 owns those. That includes the opponent's own draw and discard triggers (Lake-town Lookout's recruit), since their placeholders are all lands and would always be the discard.
    - A usable card reads graveyards (`graveyard|\b(?:delve|dredge|forage|collect evidence|craft)\b`, with 3a's `_usable_text` exclusions) while a graveyard in the position holds a hidden card. The exception is a card that only counts a graveyard's cards: every sentence that mentions a graveyard matches `\bcards? in (?:a|your|each|their|that player's) graveyards?\b|graveyards? with \w+ or more cards` and names no card type, quality or "from". Master's Councillors' "seven or more cards" doesn't care what the hidden cards are.
    - The expert's graveyard holds a hidden card while the expert's deck has a card matching `_FROM_GRAVEYARD`, with more copies than the position shows outside the library.

    `\bmill` alone no longer rejects.
- The 3a code the rebuild replaces stays until Task 9, because `cli.py` still imports it (cli.py:26-30, 125-128).
- `expert_line` gains one reject, `upkeep_decision`: the first graph has a node whose phase is `UNTAP`, `UPKEEP` or `DRAW`. A decision before the main phase skips the turn (spec, Puzzle selection 1). A Saga's chapter trigger, in `MAIN1`, doesn't.
- **Decisions over sampled cards are marked, not rejected** (user decision).
  - `Verdict` gains `uncompared: tuple[int, ...]`: the positions in `path` of the decisions whose options name a card the node's view flags `sampled` or `hidden`. The puzzle shows these decisions but never grades them.
  - Lines that differ only at those decisions share an `Outcome` (the library isn't in it), so they never make a turn ambiguous.
  - The card the record proves the expert took is among the options, because Task 6 put it on top.
  - `expert-lines` rows gain `uncompared`.

- [ ] **Step 1: Write the failing tests:**
  - `test_rebuilt_gaps`, parametrized:
    - a graveyard reader with a hidden graveyard card rejects; the same reader with only known graveyard cards doesn't;
    - a usable miller with no hidden cards doesn't reject;
    - a hidden expert graveyard card with an unaccounted-for flashback card in the deck rejects;
    - an opponent-hand reader rejects, and so does an opponent's creature that makes them draw and discard;
    - a graveyard counter that only counts cards (TST "seven or more cards") with a hidden graveyard card doesn't reject; one that counts creature cards does;
    - a clean position gives `()`.
  - `test_upkeep_decision_rejects` and `test_main_phase_trigger_is_allowed` (stub graphs).
  - `test_choice_over_sampled_cards_is_uncompared`: a stub graph whose pinned line passes a look-at-top choice listing one known card and two sampled ones. The verdict is `pinned` with that decision's index in `uncompared`, and the known card is one of its options.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): gaps for rebuilt positions; reject decisions before the main phase`

### Task 9: `expert-lines` on rebuilt positions, and the yield

**Files:**
- Modify: `pipeline/src/wtp/cli.py`, `pipeline/src/wtp/position.py` (deletions), `pipeline/tests/test_position.py`, `docs/roadmap.md`, the spec's Replay data section (the funnel line), memory
- Test: `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- `expert-lines` samples from all candidates (`--simple-only` for 3a's sample).
  - Per sampled game, it calls `rebuild_game` once, then `rebuilt_gaps`, then `expert_line` on each rebuilt position.
  - Rows gain `histories`, `history_turns` and `history_steps`. A rebuild reason becomes the row's `reason`.
  - The fresh-process verification of pinned turns stays.
- `position.py` drops what the rebuild replaces, with its tests: `position_gap`, `position_gaps`, `build_position`, `library_contents`, `observed_exceeds_recorded`, `_history`, `History`, and the `mulligan`, `library_mismatch`, `exile_unknown`, `counters`, `lingering_effect` and `upkeep_trigger` reasons. Its docstring is rewritten for what remains.

- [ ] **Step 1: Write the failing tests:**
  - `test_expert_lines_uses_rebuilt_positions` (stubbed `rebuild_game` and helper);
  - `test_real_helper_pins_a_turn_with_a_counter` (`WTP_FORGE=1`): Task 6's TST game, extended with user turn 4, where the 3/3 Bears attacks into an opponent's 2/2 that doesn't block. It is `pinned`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.** Commit — `feat(pipeline): expert lines on rebuilt positions`
- [ ] **Step 5: Measure:** `python -m wtp expert-lines --set HOB --sample 50 --seed 1`, and with `--simple-only` (3a pinned 11 of these 50).
- [ ] **Step 6: Stop and report to the user:**
  - both funnels next to 3a's;
  - which of 3a's 50 rejects were won back, by old reason;
  - how many pinned turns have `uncompared` decisions, with one example;
  - the three largest remaining reasons, with one example each (`wtp show` plus a graph-explorer file);
  - the time a 500-turn run would take.

  The user picks examples for the joint review.
- [ ] **Step 7:** Write the numbers into the roadmap's 3b row and the spec's Replay data section. Update the project memory. Commit — `docs: plan 3b yield on HOB`

### Task 9a: Fixes from the yield measurement

The user approved these on 2026-10-28, after Task 9's measurement. That measurement was on HOB with seed 1: simple-only pinned 28 of 50, and all candidates pinned 13 of 50.

**Files:**
- Modify: `pipeline/src/wtp/position.py`, `pipeline/src/wtp/cli.py`, `forge-helper/src/main/java/wtp/helper/EnumeratingController.java`, `forge-helper/README.md`
- Test: `pipeline/tests/test_position.py`, `pipeline/tests/test_cli.py`, the helper's tests, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- **(a) Opponent discards: reject only what the opponent's hidden hand would pay.** Today a bare `\bdiscard` on any opponent permanent gives `hidden_zone`. That cost 2 of 3a's 11 pinned turns: Stony-Voiced Goblins ("each opponent discards", which hits the expert) and Óin the Brave (a `{T}` loot while summoning sick).
  The rules apply per sentence of `_usable_text` (it already splits each ability into sentences), in this order:
  1. **The sick exemption comes first.** An activated ability whose cost (the text before ":") includes `{T}` is skipped while its permanent is `sick` in the position.
     - `sick` is written only for creatures on the battlefield (View.java:228, Export.java:183-184).
     - Forge clears sickness only for the active player's permanents, so the opponent's creature from their last turn is still sick on the expert's turn.
     - A noncreature `{T}` ability, or a hasty creature's, gets no exemption. The permanent's other abilities are still checked.
  2. **A reject case wins over a pass case.** A sentence rejects when **the opponent** would discard from their hand:
     - a cost containing "Discard";
     - "discard" or "discards" whose subject is "you" or "each player", including "you may discard";
     - "draw …, then discard", including "target player draws two cards, then discards a card".
  3. **Pass cases**, when the sentence has no other discard wording:
     - "each opponent discards" and "target opponent discards" hit the expert's known hand.
     - "target player discards": on the puzzle turn Forge's AI picks the target, and a wrong self-target changes `user_hand` or `oppo_hand_count`, which the end check compares. In a history, the target is enumerated.
  4. **Any other "discard" rejects** (fail closed). Two wordings over-reject on purpose: "Ward—Discard a card" (the expert pays) and "Whenever you discard".
- **(b) Alternative additional costs become a decision.** Example: Stir Up Trouble, "As an additional cost to cast this spell, sacrifice an artifact or creature or pay {4}". In the 50-turn all-candidates sample, `getAbilityToPlay` rejects 9 turns: 5 on the puzzle turn (at least 4 of them Stir Up Trouble) and 4 in histories.
  - **Where several abilities come from:**
    - In the normal cast path, priority already lists each face, and flashback and the normal cast, as separate abilities (EnumeratingController.java:344-352). There, more than one ability comes only from `AlternateAdditionalCost` (GameActionUtil.java:571-592).
    - Casts made by an effect also call `getAbilityToPlay` (PlayEffect.java:323, DiscoverEffect.java:106, ChangeZoneEffect.java:1551), and they pass every face of the card.
    - So it becomes a decision only when every offered ability has the same `playName`. Otherwise it stays `Unsupported("getAbilityToPlay")`.
  - **The decision:** a new choice kind, `alt_cost`, for the casting player in both modes.
    - One option per offered ability for which `canPay` holds. `getAdditionalCostSpell` filters only with `canPlay()`, and priority pays only the base cost.
    - Label: `{"face": <face>, "cost": <the cost's toSimpleString>}`.
    - A single payable option makes no node; with none, `Rollback`.
  - **Typed sacrifice costs.** The sacrifice can't come through Task 7b's `cost` choice:
    - `getCostDecisionMaker` (EnumeratingController.java:956-964) throws `cost:CostSacrifice` for a typed sacrifice.
    - `AiCostDecision.visit(CostSacrifice)` would pick the card itself (AiCostDecision.java:492-508).

    The fix:
    - `getCostDecisionMaker` returns a subclass of `AiCostDecision` whose `visit(CostSacrifice)` enumerates the valid permanents with `pickSubset("cost", …)`.
    - `choiceFree` and `RESOLVE_PAID` accept a typed `CostSacrifice`.

    This opens every typed sacrifice cost on either side, including "Sacrifice a creature: …" abilities, which is intended: `cost:CostSacrifice` rejected 2 to 3 turns in Task 9's samples.
  - The chosen cost's other choices go through the existing decisions. A choice the helper doesn't enumerate stays `unsupported:cost:<Part>`, by name.
  - In a history, the record's end-of-turn board check keeps only the histories that fit.
  - First, list the cards behind the 4 history rejects (`wtp history` rows) in the report. If any isn't an alternative-additional-cost card, report it rather than widening the fix.
- **(c) `expert-lines --max-nodes` defaults to 1000** (was 2000). Every turn pinned in Task 9's samples had at most 816 nodes. A `too_large` turn cost about 100 s at 2000 nodes. test_cli.py:231 and :263 follow the default. The `graph` command's default stays 5000.

- [ ] **Step 1: Write the failing tests:**
  - (a) `test_rebuilt_gaps` cases:
    - "each opponent discards a card" when it enters doesn't reject;
    - "target player discards a card" doesn't reject;
    - a sick creature with "{1}, {T}, Discard a card: Draw a card" doesn't reject;
    - the same creature not sick rejects;
    - a sick creature with another discard ability that has no `{T}` rejects;
    - "each player discards" rejects;
    - "you may discard" rejects;
    - "target player draws two cards, then discards a card" rejects;
    - an unknown discard wording rejects.
  - (b) Helper tests:
    - a TST alternative-cost spell gives an `alt_cost` decision with two options;
    - paying {4} leaves the creature;
    - sacrificing gives a `cost` choice when two creatures qualify;
    - only one payable option gives no node;
    - the opponent casts it in replay mode;
    - an effect cast offering two faces still rejects as `getAbilityToPlay`;
    - an activated "Sacrifice a creature: …" ability enumerates the creature.
    - Plus a `WTP_FORGE=1` replay through the spell.
  - (c) The expert-lines parser's default is 1000.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.** Commit (a) and (c) as `fix(pipeline): …` and (b) as `feat(helper): …`.
- [ ] **Step 5 (controller):** re-run both Task 9 measurements. Report the funnels next to Task 9's, the time, and any pinned turn that was lost.

### Task 10: "Exile until it leaves" survives a load

After Task 9a, `export_unsupported:leaves_play` rejects 5 of the 50 all-candidate turns (HOB, seed 1), all of them Celebrate the Mountain-king ("exile up to one target nonland permanent ... until this enchantment leaves the battlefield"). This task makes that exile survive export and load, and keeps every other "until" rejected by name.

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/Export.java` (`checkSaved`, `card`), `Position.java` (`CardPos`, `fromJson`), `Games.java` (`load`, `flag`), `View.java` (`player`, `REFS`, `HIDDEN_STATE`), `forge-helper/README.md` (Card flags, Export, View), `pipeline/src/wtp/history.py` (`_HIDDEN_STATE`)
- Test: `forge-helper/src/test/java/wtp/helper/ExportTest.java` (replaces `untilItLeavesRejectsByName`), `PositionTest.java`, `pipeline/tests/test_history.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- **How Forge does it today:**
  - The script says `Duration$ UntilHostLeavesPlay` on a `ChangeZone` (celebrate_the_mountain_king.txt, banisher_priest.txt). After moving the cards, `ChangeZoneEffect` (ChangeZoneEffect.java:865, :1538) and `ChangeZoneAllEffect` (:206) call `SpellAbilityEffect.changeZoneUntilCommand(triggerList, sa)` (SpellAbilityEffect.java:833-916). That method does three things:
    - It adds the moved non-token cards to the host's `untilLeavesBattlefield` list (:841; Card.java:1329-1340). Tokens are filtered out because they cease to exist.
    - It builds a `GameCommand` (:853-906). For each card still on that list whose game state has the same timestamp (:870-872), the command moves it back to the **origin** zone, which is the table's row key (`moveTo(cell.getRowKey(), …)`, :901; `CardZoneTable.put(row = origin, column = destination)`, CardZoneTable.java:77). It also queues the card for a `ChangesZoneAll` trigger (:902, CardZoneTable.java:127-131).
    - With `UntilHostLeavesPlay` it hands the command to `addUntilCommand` (:913), which calls `host.addLeavesPlayCommand` (:999-1000).
  - **The return is immediate, not a trigger.** `GameAction.changeZone` runs `runLeavesPlayCommands` synchronously as the host leaves the battlefield (GameAction.java:529-534, :955-961; Card.java:3598-3603). A returned battlefield card enters through `moveToPlay(c, c.getController())` (GameAction.java:755). An exiled card's controller is its owner, so it returns under its owner's control, as a new object, summoning sick. Its own enters-the-battlefield triggers fire as usual.
  - A card leaving exile some other way calls `cleanupExiledWith` (GameAction.java:577-579), which takes it off the host's list (Card.java:2164-2176). So the list holds only cards still waiting to return.
  - **GameState saves only the link.** It writes `|ExiledWith:<id>` for exiled cards (GameState.java:407-410) and restores `exiledWith`, `exiledBy` and the host's exiled-cards list (GameState.java:772-781). It restores no `untilLeavesBattlefield` entry and no command.
  - Oblivion Ring's own script returns the card with a leaves-the-battlefield **trigger** over `Defined$ ExiledWith` (oblivion_ring.txt), so it already survives a load. Only the `Duration$` form needs this task.
- **Export:** `checkSaved`'s `leaves_play` check (Export.java:70-73) accepts a battlefield card's leaves-play commands only if **every** one of them is a re-registerable return:
  - The command's class is the anonymous command in `changeZoneUntilCommand`: `getEnclosingMethod()` is `SpellAbilityEffect.changeZoneUntilCommand`. It is the only anonymous class in `SpellAbilityEffect` (`javap`: `SpellAbilityEffect$1`).
  - The command's captured fields are read with the existing `field` helper. Their javac names are pinned with the Forge version, as TurnRunner's fields are.
    - `val$sa`'s `Duration` must equal exactly `UntilHostLeavesPlay`, and it must have no `ReturnAbility`. With a `ReturnAbility`, the return registers a delayed trigger built from `sa` (:876-897), which a load can't rebuild.
    - Every cell of `val$triggerList` must be `Battlefield → Exile`.
  - Every card on the host's `getUntilLeavesBattlefield()` must be in an exile zone with `getExiledWith() == host`. `handleExiledWith` can link a card to another source, such as the original host of a granted ability or `ExiledWithEffectSource` (SpellAbilityEffect.java:1087-1112). The loader finds the host only through the link.
  - Anything else stays `export_unsupported:leaves_play`, with `detail` naming the host and what failed (`duration:<D>`, `origin:<zone>`, `return_ability`, `link`, or `command` for a command of another kind, such as Reconfigure's at Card.java:3964). The `change_controller` check and the phase `until` checks (Export.java:73, :87-91) are unchanged. So `UntilHostLeavesPlayOrEOT` and `OrEndOfCombat` still reject, because their command also sits in a phase list (SpellAbilityEffect.java:1001-1006). `UntilLoseControlOfHost` and `AsLongAsControl` also still reject: they fail the duration test, and their change-controller command is there too.
  - A host whose command covers no live card (the exiled card was a token, or it has already left exile) exports. Its command is a no-op (:859-863), and the reload registers nothing, which behaves the same.
  - Each exiled card on a host's list is exported with **`"until_leaves": true`**, next to its `|ExiledWith:<host id>` in `extra`. A hidden card keeps the flag, since it is state, not identity.
- **Position:** `CardPos` gains `untilLeaves` (JSON `until_leaves`). `fromJson` gives `bad_request` unless the card is in an `exile` list and its `extra` holds `|ExiledWith:`.
- **Load:** `Games.load`, after `applyNow` and the setting of the enduring story, re-registers the returns:
  - `flag` maps flagged cards to Forge cards by place, as it does for `hidden` and `sampled`. Exile keeps the listed order.
  - The flagged cards are grouped by `getExiledWith()`. A host that isn't on the battlefield gives `bad_request`.
  - Per host, build a `CardZoneTable` with `put(ZoneType.Battlefield, ZoneType.Exile, card)` for each card. Build `sa = AbilityFactory.getAbility("DB$ ChangeZone | Origin$ Battlefield | Destination$ Exile | Duration$ UntilHostLeavesPlay", host)` (AbilityFactory.java:114) and `sa.setActivatingPlayer(host.getController())`. Then call the protected static `SpellAbilityEffect.changeZoneUntilCommand(table, sa)` by reflection.
  - That is Forge's own code, so the reload gets the same list entries and the same command. With the host on the battlefield and no `ReturnAbility`, the method reads only `Duration`, the host and the table (:833-916, :954-1000).
  - Write down in the Javadoc why the command is rebuilt rather than reimplemented: the return then stays Forge's, including the timestamp check and the `ChangesZoneAll` trigger.
- **View:** each exile card, known or hidden, gains `"until_leaves": <host id>` when its `getExiledWith()` is a card whose `getUntilLeavesBattlefield()` contains it.
  - It is added in `player`, not in `card`, so `describe`'s option labels don't change.
  - It joins `REFS`, so the fingerprint shows the host's description, and `HIDDEN_STATE`.
  - The key is absent otherwise, so no existing fingerprint changes (`goldenFingerprint` stays).
  - The round trip then compares the link. A reload that registered nothing shows as `export_mismatch`.
- **Python:** `history._HIDDEN_STATE` gains `until_leaves`, so a sampled card hidden in exile keeps it (history.py:129, :216-218). Nothing else reads it. `rebuilt_gaps` scans the expert's exile as usable whatever the link. A card the opponent's host exiled can only over-reject there.
- **Stays rejected by name:**
  - other origins: `leaves_play` `origin:Hand` (Brain Maggot style). The opponent's hidden hand is its own problem.
  - `ReturnAbility`: `leaves_play` `return_ability`.
  - every other `Duration`, and every other leaves-play command: `leaves_play`.
  - "until your next turn" and "until the end of your next turn" effects: `until`. One example is Gundabad Opportunist's play permission (Task 9: `UntilTheEndOfYourNextTurn` in the end-of-turn phase lists).
  - `change_controller` and `delayed_trigger`.

- [ ] **Step 1: Write the failing tests.** Helper tests use Forge's real cards, as `ExportTest` does. Python tests use the TST fixtures.
  - `ExportTest`:
    - `untilItLeavesExports` (replaces `untilItLeavesRejectsByName`): Banisher Priest cast on the opponent's Grizzly Bears, as in that test, then `export` succeeds. The opponent's exiled Bears has `until_leaves: true` and `extra` `|ExiledWith:<the Priest's id>`.
    - `untilLeavesIsInTheView`: the run's end view shows the exiled Bears with `until_leaves` equal to the Priest's id. Loading the exported position with `until_leaves` removed from the Bears gives a different fingerprint, so the round trip compares the link.
    - `reloadedHostLeavingReturnsTheCard`: the export also keeps Shock in the expert's hand with an untapped Mountain. Reload it at `MAIN1`, cast Shock at the Priest, and step past its resolution. At the next node, the Bears is on the **opponent's** battlefield and not in exile, with no decision node between Shock resolving and the return.
    - `opponentsHostReturnsTheExpertsCard`: built by hand, with the opponent's Banisher Priest on the battlefield and the expert's Bears in the expert's exile (`until_leaves`, `|ExiledWith:` the Priest). The expert casts Shock at the Priest. The Bears is then on the expert's battlefield and `sick`.
    - `oneHostReturnsTwoCards`: built by hand, with one Banisher Priest and two opponent Bears in exile, each `until_leaves` and linked to it. Shocking the Priest returns both.
    - `exiledTokenExports`: the Priest exiles an opponent's `w_1_1_soldier` token. The export succeeds, and no exile card has `until_leaves`.
    - `untilOtherwiseStillRejects`, one case per row, each checking the exact reason:
      - Brain Maggot taking a card from the opponent's hand gives `export_unsupported:leaves_play`, `detail` containing `origin:Hand`;
      - Goblin Researcher (an `Effect` with `UntilHostLeavesPlay`) gives `export_unsupported:leaves_play`, `detail` containing `command`;
      - Gundabad Opportunist gives `export_unsupported:until`.
  - `PositionTest.untilLeavesIsValidated`: `until_leaves` on a battlefield card, or on an exile card without `|ExiledWith:`, gives `bad_request`. A link to a card that isn't on the battlefield gives `bad_request` at load.
  - `test_history.py::test_hidden_exile_keeps_until_leaves`: a sampled exile card with `until_leaves` and `|ExiledWith:9` becomes `{"id","extra","until_leaves","hidden"}`.
  - `test_forge.py::test_real_helper_rebuilds_an_until_leaves_exile` (`WTP_FORGE=1`):
    - Add Banisher Priest to `REAL_CARDS` and `REAL_ORACLE` (id 69).
    - On the play, the expert plays a Plains each turn. The opponent plays a Forest each turn and casts Grizzly Bears on their turn 2. The expert casts Banisher Priest on turn 3, and the Bears leaves `eot_oppo_creatures_in_play`.
    - Rebuilding user turn 4 gives `reason` `None`, where it was `export_unsupported:leaves_play`. The opponent's exile is one Grizzly Bears with `until_leaves` and an `ExiledWith` link to the Priest on the expert's battlefield.
- [ ] **Step 2: Run them; expect FAIL.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=ExportTest,PositionTest` and `python -m pytest pipeline/tests/test_history.py`.
- [ ] **Step 3: Implement.** Rebuild the jar: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`. In the README:
  - document `until_leaves` under Card flags and View;
  - in Export, replace Banisher Priest as the `leaves_play` example with what still rejects.
- [ ] **Step 4: Run the whole helper suite, the full Python suite and the `WTP_FORGE=1` tests; expect PASS.** Commit: `feat(helper): "exile until the host leaves" survives export and load`
- [ ] **Step 5 (controller):** re-run `python -m wtp expert-lines --set HOB --sample 50 --seed 1`, with and without `--simple-only`. Report next to Task 9a's numbers (simple-only 32/50 pinned, all candidates 16/50 pinned, 5 `leaves_play`):
  - both funnels;
  - where the 5 former `leaves_play` turns went (pinned, or which new reason);
  - any `leaves_play` or `until` rejects that remain, with their `detail`;
  - the time;
  - any pinned turn that was lost.

**Changes from the plan review (2026-10-28). They are part of this task and override the text above where they differ:**
1. **A hidden card linked by `until_leaves` rejects by name.**
   - The problem: a sampled card exiled with `until_leaves` would be hidden and reload as a placeholder (`Wastes`, Position.java:32). If the host leaves during the puzzle, a Wastes would enter the battlefield, silently changing a kept position.
   - The fix: in `history._next_card` (history.py:216-218), a sampled exile card with `until_leaves` rejects the turn as `hidden_until_leaves` instead of being hidden.
   - `Position.fromJson` gives `bad_request` for `until_leaves` on a hidden card.
   - The `test_history.py` hidden-card test expects the rejection.
2. **The export checks the command's host.** The command reads its list from `val$hostCard` (SpellAbilityEffect.java:859), and `addUntilCommand` can swap the host (:965-967). So the export also requires `val$hostCard == host`, and otherwise rejects as `leaves_play` with detail `host`.
3. **Pin `return_ability`.** Add Lagrella, the Magpie (`Duration$ UntilHostLeavesPlay | ReturnAbility$ DBReturn`) to `untilOtherwiseStillRejects`, expecting detail `return_ability`. Add a hand-built `link` case too.
4. **Test the no-target case.** Add `noTargetExports`: Celebrate with no target exports, and no card has `until_leaves`.
5. **Rule 610.3c (the O-Ring trick).** Forge already handles it: `ChangeZoneEffect.resolve` calls `checkValidDuration` first (ChangeZoneEffect.java:450; SpellAbilityEffect.java:1044-1047), so if the host has left, nothing is exiled. Add a test: Shock the Priest while its trigger is on the stack. The Bears stays on the battlefield, and the export has no `until_leaves`.
6. **Return order.** Group hosts in a `LinkedHashMap` in exile-list order, and note in the Javadoc that two cards on one host may return in a different timestamp order than in the original game. It stays deterministic.
7. **Where `until_leaves` is added.** `View.player` adds it after `hide(card(c))` (View.java:126-127), because `hide` copies only the fields `card` already has.
