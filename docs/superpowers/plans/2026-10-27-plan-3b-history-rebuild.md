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

1. **Payment variants at a turn's end** (which lands paid) give many end fingerprints with one `Outcome`. They must collapse to one history, or every game with a few lands hits the cap. The kept representative's land taps only matter to instant-speed plays on the next turn, where a wrong pick can only drop a game.
2. **A spell cast on the other player's turn** (the expert's instant on the opponent's turn) must advance the non-active player's list (`other_spells`), never the active player's.
3. **A card that leaves the expert's sampled library unseen** (mill, surveil, a scry to the graveyard) must be hidden in the next position, never kept under its sampled name.
4. **The expert draws on the opponent's turn** (unrecorded): the card that arrives in hand is put on the library top for that turn. If the guess is wrong, the end-of-turn hand check drops the game; it never changes the position.
5. **Determinism:** the same seed gives the same rebuilt position bytes, even across a helper restart mid-game.

---

### Task 1: Start a turn at its untap step, for either player

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/Position.java`, `Games.java`, `TurnRunner.java`, `View.java`, `forge-helper/README.md` (Position section)
- Test: `forge-helper/src/test/java/wtp/helper/PositionTest.java`, `GraphTest.java`

**Interfaces:**
- Produces, in Position JSON:
  - `"active": "expert"|"opponent"` (default `"expert"`) and `"phase": "UNTAP"|"MAIN1"` (default `"MAIN1"`), written as GameState's `activeplayer=` and `activephase=`.
  - Card `"hidden": true`: a placeholder (`Wastes`) in any zone of either player. Its ID joins `Loaded.hiddenIds`, and the view shows it as `{"id","hidden":true}`.
  - Card `"extra": "<text>"`: appended verbatim to the card's GameState text. For GameState fields the Position doesn't model, such as `|ExiledWith:7|ChosenType:Goblin`. It must start with `|` and contain no `;` or newline (`bad_request` otherwise).
- A run ends at the *active* player's cleanup (it ended at the expert's).

- [ ] **Step 1: Write the failing tests:**
  - `untapStartUntapsAndDraws`: the expert is active at `UNTAP`, with a tapped Forest, a sick Grizzly Bears, library `[Mountain, Island]` and turn 3. The graph root is a `MAIN1` priority node; the Forest is untapped, the Bears isn't sick, and the Mountain is in hand.
  - `firstTurnOnThePlaySkipsTheDraw`: turn 1, the expert active at `UNTAP`, library `[Mountain]`. At the root, the hand holds no Mountain.
  - `opponentActiveTurnEndsAtTheirCleanup`: the opponent is active at `UNTAP`, turn 4. The graph is `complete`, and its `end` node's view has `active` `"opponent"` and turn 4.
  - `sagaChapterTriggerIsTheFirstDecision`: a Forge Saga whose chapter II targets a creature, with one lore counter, plus a creature on each side, the expert active at `UNTAP`. The root node's phase is `MAIN1` and its kind is `targets`.
  - `hiddenCardsInAnyZone`: an expert graveyard card with `hidden` is `{"id":…,"hidden":true}` in the view.
  - `extraIsValidated`: an `extra` without a leading `|`, or holding `;`, gets `bad_request`.
- [ ] **Step 2: Run them; expect FAIL.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=PositionTest,GraphTest`
- [ ] **Step 3: Implement.**
  - `TurnRunner.drive` ends at `ph.is(CLEANUP, active)`.
  - If Forge doesn't run the untap and draw turn-based actions when a state is loaded at `UNTAP`, start the loop so that it does. Write down why in the Javadoc.
  - The README says the expert is still player 0, and documents the new fields.
- [ ] **Step 4: Run the whole helper suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(helper): start a turn at its untap step for either player; hidden cards in any zone`

### Task 2: Replay mode and the `step` command

**Files:**
- Modify: `EnumeratingController.java`, `Combat.java`, `TurnRunner.java`, `Choice.java`, `Main.java`, `forge-helper/README.md`
- Test: `forge-helper/src/test/java/wtp/helper/ReplayTest.java` (new), `MainTest.java`, `ControllerCoverageTest.java` (must still pass)

**Interfaces:**
- Request field `"allow": {"expert":[face names], "opponent":[face names]}`. When present, the run is in replay mode:
  - Both players get an `EnumeratingController` on the shared `Chooser`.
  - A player's priority options are `pass` plus only the plays whose face is in their list: a cast's `face`, a land's name, or the name of the card an activated ability belongs to.
  - A player's priority is a decision in **every** step where they get it, not only the main phases, combat and end step. With an empty list it is never a node, since one option is no decision.
  - The defending player's block declaration is a choice of kind `blocks`, with `Combat.legalBlocks` labels (as in the `blocks` reply).
- `Choice` gains `player` (`"expert"`/`"opponent"`). Labels name players absolutely: `entity()` and `cardKey`'s `controller` compare with the loaded expert, not with the controller's own player.
- `step {"position","seed","path","allow"?}` replies with one of:
  - `{"kind","player","phase","state","fingerprint","options":[labels]}` at a decision;
  - `{"kind":"end","state","fingerprint"}` at the active player's cleanup;
  - `{"kind":"rolled_back"}`;
  - `{"kind":"rejected","reason"}`.

  Without `allow`, the controllers are 3a's: the AI opponent, with the expert enumerated.

- [ ] **Step 1: Write the failing tests** in `ReplayTest`:
  - `allowListHidesUnlistedPlays`: the expert holds Grizzly Bears and Llanowar Elves with mana for both, and `allow.expert` is `["Grizzly Bears"]`. The root's options are casting the Bears, and pass.
  - `emptyAllowListsReachTheEnd`: the expert is active with no creatures and both lists are empty. `step []` is `end`.
  - `opponentDecisionsAreEnumerated`: the opponent is active with Shock in hand and a Mountain, `allow.opponent` `["Shock"]`. A step reaches a priority node with `player` `"opponent"` offering Shock. Its `targets` node offers the expert's Bears, `"expert"` and `"opponent"`.
  - `defenderBlocksAreAChoice`: the opponent is active and attacks with Grizzly Bears into the expert's Grizzly Bears. After the opponent's `attackers` node comes a `blocks` node with `player` `"expert"` and 2 options.
  - `nonActivePlayerGetsEveryStep`: on the opponent's turn, the expert holds Giant Growth (allowed) and a Forest, with a creature in play. The phases of the expert's priority nodes include `UPKEEP` and `END_OF_TURN`.
  - `MainTest.stepRepliesAtDecisionAndEnd`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Write down in `EnumeratingController`'s Javadoc why replay mode widens priority to every step: in a replay, the record, not the puzzle's phase rules, says what happened.
- [ ] **Step 4: Run the whole helper suite; expect PASS.** Rebuild the jar.
- [ ] **Step 5: Commit** — `feat(helper): replay mode enumerates both players under allow-lists; step command`

### Task 3: The `export` command

**Files:**
- Modify: `Main.java`, `Position.java`, `forge-helper/README.md`
- Create: `forge-helper/src/main/java/wtp/helper/Export.java`
- Test: `forge-helper/src/test/java/wtp/helper/ExportTest.java`

**Interfaces:**
- `export {"position","seed","path","allow"?}`: the path must reach the `end` (`not_at_end` otherwise). The reply is `{"position":<Position JSON>,"fingerprint":<hex>}`, the game at the active player's cleanup, with the same `turn` and `active`.
- Exported card fields:
  - `id` (Forge's), `name` (front face; a token's GameState `TokenInfo` text), `tapped`, `sick`, `counters`, `attached_to`, `damage`, `token`, `back_face`, `on_adventure`;
  - `hidden` for every ID in `hiddenIds`, which follows the card across zones;
  - `extra` for every other field GameState writes.
- Every zone is exported, the opponent's hand and library as `hidden` cards. Position learns to load a token by `TokenInfo` text through GameState's `t:` prefix; a script name still loads through `T:`.
- **Round trip:** `Export` reloads the exported position and compares `View.fingerprint` of the two views, with `phase` and `active` excluded. Any difference fails with `export_mismatch`, naming the first differing card in `detail`. So a state the Position can't carry (a lost effect, link or flag) is a named reject, never a silent loss.

Approach: take `GameState`'s per-zone card strings (`initFromGame`) and split each on `|`. Fields the Position models go to their own keys, and everything else goes to `extra` in GameState's order.

- [ ] **Step 1: Write the failing tests:**
  - `exportRoundTrips`: an expert Grizzly Bears with a `P1P1` counter and an equipped Short Sword, a Treasure token (`c_a_treasure_sac`), a Banisher Priest whose exiled opponent creature carries `extra` `|ExiledWith:<priest id>`, and two hidden opponent hand cards. `export` with the path to the end of a pass-only turn succeeds, and the export holds:
    - the counter;
    - `attached_to` on the Sword;
    - a token;
    - `ExiledWith` in the exiled card's `extra`;
    - 2 hidden hand cards.
  - `exportAfterAPlayKeepsItsEffects`: the expert casts Battlegrowth on its Bears (path through the cast and target). The export's Bears has `P1P1: 1`.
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
  - every valid type that appears in the type line or rules text of a card in any zone, either player's;
  - plus one representative of the rest (the alphabetically first valid type that appears nowhere), since types no card has all act alike.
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
- `option_progress(label: dict, player: str, active: str, names: dict[int, str], progress: Progress, rec: Recorded) -> Progress | None`: the one rule both walkers use.
  - `Progress` covers five lists: lands, creatures, noncreatures, spells, other_spells.
  - A cast by the active player advances exactly one of creatures, noncreatures or spells. A cast by the other player advances `other_spells`.
  - Attackers and blocks are checked by name multisets. Anything else is free.
  - `match_lines` uses it; a 3a graph node has no `player`, so its decisions are the active player's.
- `allow_lists(game, side, n, lk) -> dict[str, list[str]]`, keys `"expert"` and `"opponent"`:
  - each player's cast faces and land plays this turn;
  - plus every card name that player has on the battlefield or in hand at the turn's start or end whose oracle text contains one of that player's logged ability texts this turn. 17Lands logs activations: on 3,000 HOB expert games, equip appears 4,509 times. An activation the log missed drops the game.
- `TurnReplay`, frozen: `reason: str | None`, `ends: tuple[tuple[Outcome, tuple[int, ...]], ...]` (the first path for each distinct `Outcome`), `steps: int`.
- `replay_turn(helper, position: dict, rec: Recorded, allow: dict, lk, seed: int, max_steps: int) -> TurnReplay`:
  - Depth-first over `step` replies, following only options `option_progress` accepts.
  - Memoized on `(kind, fingerprint, progress, attacked)` for `priority`, `attackers`, `blocks` and `end` nodes.
  - An `end` matches as in `match_lines`: every list used up, the attack made (or none recorded), and `end_state == rec.end`.
  - Ends that share an `Outcome` (it ignores which lands are tapped) are one end (Review Focus 1).
  - `reason` is set in these cases: `no_match` (no end), `too_large` (`max_steps` reached), `unsupported:<reason>` (a `rejected` step). A `HelperError` other than `helper_died` gives `step:<code>`; `helper_died` propagates.

- [ ] **Step 1: Write the failing tests:**
  - `test_recorded_opponent_turn_swaps_the_lists`.
  - `test_other_players_cast_advances_other_spells` (Review Focus 2): on an opponent turn, the expert's recorded instant matches only a cast whose node `player` is `"expert"`.
  - `test_match_lines_unchanged_on_3a_graphs`: the existing `test_matching.py` suite passes untouched.
  - `test_allow_lists_take_casts_lands_and_logged_activations`: a TST Pump Bear on the battlefield with its pump ability logged is allowed; an unlogged one isn't.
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
- `MAX_HISTORIES = 8`, `OPPONENT_LIBRARY = 33`.
- `kept_hand(game, lk) -> Counter[str] | None`: the hand kept after mulligans, by card identity.
  - On the play: the expert's hand at the end of their first turn, plus that turn's land plays, casts and discards, minus its draws.
  - On the draw: the hand at the end of the opponent's first turn.
  - It is None unless the result is a sub-multiset of `opening_hand` with `7 - mulligans` cards.
- `opening_position(game, lk, seed) -> dict | str`: turn 1, `active` the player on the play, `phase` `UNTAP`, life 20 each.
  - The expert's hand is the kept hand.
  - The expert's library is the deck minus `opening_hand`, `sorted` and shuffled by `random.Random(f"{seed}:{key}:library")`, then the bottomed cards (`opening_hand` minus the kept hand), sorted and shuffled by the same stream.
  - The opponent has `7 - opp_mulligans` hidden hand cards and `OPPONENT_LIBRARY` hidden library cards.
  - Returns `mulligan_unknown` if `kept_hand` is None.
- `next_position(export: dict, game, side, n, lk, sampled: set[int]) -> dict | str`: the position that starts turn `(side, n)`, from the previous turn's export.
  - `turn`, `active`, `phase` `UNTAP`, `lands_played` 0.
  - **The expert's known library top**, moved to the top in this order:
    - on the expert's turns, `cards_drawn` in order;
    - on the opponent's turns, the cards that end in the expert's hand without being in it at the turn's start, if they are in the library, sorted by name (Review Focus 4).

    The copies moved are the lowest IDs of that card, and they leave `sampled`. Returns `library_mismatch` if a recorded draw isn't in the library.
  - **The opponent's reveals:** each card the opponent uses this turn takes the place of a hidden card, first in their hand, then at their library top. That covers land plays, casts and discards on their turn, and `oppo_instants_sorceries_cast` on either turn. Its `id` is kept and its name set. The exception is a creature-face cast of a card the opponent has on an adventure. Returns `reveal_mismatch` if they run out of hidden cards.
  - **Sampled cards:** every ID in `sampled` that is now in a graveyard or exile becomes `hidden` (Review Focus 3).
- `Rebuilt`, frozen: `reason: str | None`, `position: dict | None`, `histories: int`, `turns: int`, `steps: int`.
- `rebuild_game(helper, game, turns: Iterable[int], lk, seed: int, max_steps: int) -> dict[int, Rebuilt]`: replays the game once, up to the last requested user turn, and returns one `Rebuilt` per requested turn.
  - At the start of every turn, each history's next position gets `step []`. Histories with the same root fingerprint are one history, the first kept.
  - More than `MAX_HISTORIES` gives `too_many_histories`.
  - Each history is replayed with `replay_turn` and each of its ends exported (`export`). An `export_mismatch` gives `export_mismatch`.
  - When no history survives a turn, the reason is `<replay reason>@<side><n>`, for example `no_match@oppo3`, and every later requested turn gets it too.
  - At a requested user turn, the position is the surviving histories' common start if their root fingerprints are all equal, and `ambiguous_history` otherwise. There, `step []` goes without `allow`, the mode the puzzle's graph runs in. Between turns it goes with that turn's `allow`, so every history in a comparison uses the same mode. Every opponent land is set tapped: `opponent_provably_tapped_out` proved it, and a payment representative could show otherwise.
  - A requested turn whose turn record is missing gets `no_start_board`.

- [ ] **Step 1: Write the failing tests:**
  - `test_opp_mulligans_are_parsed`.
  - `test_kept_hand_on_the_play_and_on_the_draw`, and `test_kept_hand_unknown_rejects`.
  - `test_opening_library_puts_bottomed_cards_last`.
  - `test_same_seed_same_rebuilt_position` (Review Focus 5): two runs with fresh stub helpers give equal JSON bytes.
  - `test_known_draws_move_to_the_top_in_order`, and `test_unrecorded_hand_arrival_goes_on_top` (Review Focus 4).
  - `test_opponent_reveals_replace_hidden_hand_then_library`, including two copies of one card in a turn.
  - `test_sampled_card_in_graveyard_becomes_hidden` (Review Focus 3).
  - `test_histories_with_one_root_fingerprint_merge`, `test_too_many_histories`, `test_ambiguous_history`, `test_failure_reason_names_the_turn`.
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
  - how often `too_many_histories` and `ambiguous_history` hit.

  One threshold forces the stop whatever the numbers: under half of the simple-only sample rebuilding cleanly means a replay assumption is wrong, so investigate before Task 8. The user decides whether to tune `MAX_HISTORIES` or `max_steps` before going on.

### Task 8: Gaps and the expert's line on rebuilt positions

**Files:**
- Modify: `pipeline/src/wtp/position.py`, `pipeline/src/wtp/lines.py`
- Test: `pipeline/tests/test_position.py`, `pipeline/tests/test_lines.py`

**Interfaces:**
- `rebuilt_gaps(game, n, position: dict, lk) -> tuple[str, ...]`: what a rebuilt position still can't show, in order.
  - `layout:<name>`: as in 3a.
  - `hidden_zone`, in three cases. The usable cards are the expert's hand, battlefield, exile and this turn's `cards_drawn`, plus the opponent's battlefield.
    - A usable card reads the opponent's hand or library: the opponent parts of 3a's `_HIDDEN`. Phase 2 owns those.
    - A usable card reads graveyards (`graveyard|\b(?:delve|dredge|forage|collect evidence|craft)\b`, with 3a's `_usable_text` exclusions) while a graveyard in the position holds a hidden card.
    - The expert's graveyard holds a hidden card while the expert's deck has a card matching `_FROM_GRAVEYARD`, with more copies than the position shows outside the library.

    `\bmill` alone no longer rejects.
- `position.py` drops what the rebuild replaces: `position_gap`, `position_gaps`, `build_position`, `library_contents`, `observed_exceeds_recorded`, `_history`, `History`, and the `mulligan`, `library_mismatch`, `exile_unknown`, `counters`, `lingering_effect` and `upkeep_trigger` reasons. Its docstring is rewritten for what remains.
- `expert_line` gains one reject, `upkeep_decision`: the first graph has a node whose phase is `UNTAP`, `UPKEEP` or `DRAW`. A decision before the main phase skips the turn (spec, Puzzle selection 1). A Saga's chapter trigger, in `MAIN1`, doesn't.

- [ ] **Step 1: Write the failing tests:**
  - `test_rebuilt_gaps`, parametrized:
    - a graveyard reader with a hidden graveyard card rejects; the same reader with only known graveyard cards doesn't;
    - a usable miller with no hidden cards doesn't reject;
    - a hidden expert graveyard card with an unaccounted-for flashback card in the deck rejects;
    - an opponent-hand reader rejects;
    - a clean position gives `()`.
  - `test_upkeep_decision_rejects` and `test_main_phase_trigger_is_allowed` (stub graphs).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement,** deleting the superseded code and its tests.
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): gaps for rebuilt positions; reject decisions before the main phase`

### Task 9: `expert-lines` on rebuilt positions, and the yield

**Files:**
- Modify: `pipeline/src/wtp/cli.py`, `docs/roadmap.md`, the spec's Replay data section (the funnel line), memory
- Test: `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- `expert-lines` samples from all candidates (`--simple-only` for 3a's sample).
  - Per sampled game, it calls `rebuild_game` once, then `rebuilt_gaps`, then `expert_line` on each rebuilt position.
  - Rows gain `histories`, `history_turns` and `history_steps`. A rebuild reason becomes the row's `reason`.
  - The fresh-process verification of pinned turns stays.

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
  - the three largest remaining reasons, with one example each (`wtp show` plus a graph-explorer file);
  - the time a 500-turn run would take.

  The user picks examples for the joint review.
- [ ] **Step 7:** Write the numbers into the roadmap's 3b row and the spec's Replay data section. Update the project memory. Commit — `docs: plan 3b yield on HOB`
