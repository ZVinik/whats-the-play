# Plan 3c: evidence — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settle more of the turns 3b rejects as `ambiguous` or `ambiguous_history`. Two kinds of evidence do it: every logged trigger must have fired on the line, and the two turns after the puzzle turn must fit the record. Grade the mana the expert left up only where the opponent's next turn proves it. Then measure what that wins back on HOB.

**Architecture:**
- **Ends no longer merge over the mana a player left up.** 3b merged the ends of a turn that differ only in which lands paid, keeping Forge's first path as the representative. That was a silent guess about which mana the active player held up for the other player's turn.
  - The helper's `merge_key` now keeps the active player's lands as a multiset of (name, tapped).
  - It still ignores the taps of the other player's lands, which that player's next untap step clears.
  - The variants re-merge at the next turn's root when the player who left mana up has no recorded play on that turn. Any mana payment by that player then rejects by name.
- **The Java helper reports the triggers that went on the stack between two decisions:** as `fired` on `step` replies and graph options, and as `root_fired` on a graph. Python's one matching rule (`matching.option_progress` and `end_matches`) then requires every logged trigger text to have been fired by a card that owns it. That covers histories (`history.replay_turn`) and the puzzle turn (`matching.match_lines`).
- **A new `history.fits_later` replays a hypothesis forward from a start position,** turn by turn, with 3b's own machinery: `replay_turn`, `export` and `next_position`. It answers "fits", "killed" (with each kill's turn, reason and failed record field), or an inconclusive reason. `_choose` picks the single survivor, and accepts it only if every kill is attributable to how the hypotheses differ. It serves three callers:
  - **The puzzle turn's `ambiguous` Outcomes:** `expert_line`'s `settle` callback (`settle_outcomes`).
  - **The mana the expert left up on a pinned turn** (`settle_mana`), graded only when the opponent's next turn proves it.
  - **`ambiguous_history`:** `rebuild_game` tries each root over the puzzle turn and the next 2 turns.

**Tech Stack:** Python 3 (stdlib only), pytest; Java 21 + Forge 2.0.15, TestNG.

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md). The parts it implements:
- Replay data: the ability log, the killed lists;
- Offline pipeline steps 2 and 5;
- "Left to the builder": the open question "use later turns as evidence".

Roadmap: [docs/roadmap.md](../../roadmap.md), the 3c outline and its "What 3b changes" bullets. Previous plan: [plan 3b](2026-10-27-plan-3b-history-rebuild.md).

## User decisions (2026-10-28)

- **Split.** 3c is the evidence half. The "real decision" signal becomes plan 3d, planned after 3c.
- **Mana held up is a real choice.** Holding up instants is common and important. So ends never merge over which of the active player's lands are left untapped. (Task 9: what that mana holds up is graded as `held_up`.) Treating such kills as inconclusive, or picking a representative payment, are both rejected.
- **Grading mana** (amended 2026-10-30, Task 9):
  - On the puzzle turn, payment is never graded: neither which lands paid, nor any colour used mid-turn.
  - The only thing graded is the plays the expert held up going into the opponent's turn, not the colours and amount of mana: did they keep it castable, not did they cast it. Each play counts at the cheapest it could cost there. Ends holding the same plays are one group (`determined`); several are told apart only by a held play the expert made on the opponent's next turn (`proven`).
  - This replaces the 2026-10-28 rule "graded only when the opponent's next turn proves it" (Task 6c).
- **Horizon.** Later-turn evidence replays at most 2 turns after the puzzle turn: the opponent's next turn and the expert's next turn (`HORIZON = 2`).
- **Still in force:**
  - never guess silently: an approximation may only drop a game, and anything else rejects by name;
  - keep up to 8 consistent histories;
  - decisions over sampled cards are `uncompared` and never graded;
  - mill during the puzzle turn stays simulated.
- **The counter-target fallback is undecided.** The fallback would pin the turn and leave the counter target ungraded. 3c measures how many counter-target ambiguities the evidence settles, and does not build the fallback.
- **No relaxed re-check of kills, and no rule for cards both players run.**
  - Every spell is in the cast lists, and activations are logged per player (`user_abilities` / `oppo_abilities`). The only measured log gap is a counter-putting spell's effect missing from the ability log.
  - 3b's pins already rely on this, and a gap shows up as a `no_match`, never as a silent wrong pin.

## Global Constraints

- No set code in source (`test_no_set_code_in_source`). Tests use synthetic fixtures (set `TST`) and never read `data/`.
- Anything random takes an explicit seed: the same game, turn and seed give a byte-identical rebuilt position.
- Use a game only if it is very clear what happened: every consistent history must give the same starting position, or the turn is rejected.
- Never guess silently. Every approximation in the rebuild can only drop a game (a later record check fails), never change a kept position. Where that isn't true, reject by name.
- Downloaded data is parsed, never executed. Forge runs only offline. The Java helper stays GPL-3.0-or-later with SPDX headers.
- Multi-face cards are matched by face. Only `VERIFIED_LAYOUTS` are trusted (3a's rules carry over unchanged).
- Reuse what exists: `recorded_turn`, `match_lines`, `option_progress`, `end_matches`, `outcome`, `_abilities`, `normalise`, `logged_activations`, `replay_turn`, `allow_lists`, `next_position`, `_root`, `_export`, `_differs`, `expert_line`, `previous_turn`, `turn_order`, `TurnRunner`, Forge's game events.
- After any Java change, rebuild the jar: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`. Real-Forge Python tests run with `WTP_FORGE=1`.
- **Ends merge only over what can't matter.** Two ends of a turn are one history only if they differ in nothing but the taps of the non-active player's lands, and only for lands that player's next untap step will untap.
  - Roots of the next turn may also merge over the taps of the player who was active, but only while that player has no recorded play that turn. Any mana that player pays then rejects as `land_profile_payment`.
  - This replaces 3b's Review Focus 1 claim that a wrong land-tap representative "can only drop a game". That was false when several histories exist. No representative is chosen any more, so every kill on the next turn is sound by construction.
- **Graded mana is the plays held up (Task 9).** `held_up` lists what the expert could make on the opponent's turn at its cheapest and paid for from what they left untapped; it is never colours or an amount, and what the opponent's turn does is not played through. Several held sets are told apart only by a held play the expert made there, never when they gained mana there.
- **Evidence only removes hypotheses.** In `fits_later`, a hypothesis is killed only by `KILLS` = `no_match`, `trigger_unfired`, `library_mismatch` or `reveal_mismatch`, and only if all three of these hold (one measured exception: a logged trigger's count, under Logged triggers):
  - **(a)** Each kill's failed record field is one that the ways the killed hypothesis differs from the survivor can change: the union of `_RELEVANT` over the set of differing aspects (Task 6a).
  - **(b)** A `library_mismatch` or `reveal_mismatch` kill reproduces, as the same reason on the same turn, with seed `seed + 1`. That re-run includes the first redraw.
  - **(c)** A kill on the game's last recorded turn (the latest `turn_order` in `game.turns`) counts only if every fitting end of the survivor on that turn is game over. A concession can cut that turn's record short.
    - A concession at the start of a turn that has no record also cuts the turn before it, so valid kills there are dropped too. That cost is accepted.
    - Nobody should "fix" it by trusting a final turn that isn't game over.

  Any other failure, or a kill failing (a)-(c), leaves the turn rejected with the cause named in `detail`.
- **Logged triggers:** a logged trigger means a trigger fired. A trigger that fired need not be logged.
  - A logged text is required as many times as it was logged (Task 4b), except a text whose owning card's trigger line has two or more `\btarget\b` matches, which is required once. Each firing credits each logged text its card owns once, up to the required count; more firings than entries is fine.
  - **Measured exception** to "never guess silently" and "evidence only removes hypotheses": a text logged more often than it fired (~0.1-0.2% of a text's turns, ~1% for Dáin's Company and Iron Hills Blacksmith's Axe) kills the real line, by name (`trigger_unfired`). Task 8's audit lists every kill and pin that a required count above 1 decided, for hand-checking.
  - The match is by equality with one of the firing card's trigger texts, never containment.
  - A declined "may" trigger has fired.
- **Every newly pinned or settled turn is hand-checked by the user** before its numbers count: the audit gates in Tasks 4 and 8.

## Review Focus

1. **Mana left up for the other player's turn.**
   - The expert leaves an Island or a Forest up and casts a {U} instant on the opponent's next turn. Only the history that left the Island up survives, and the game is kept.
   - Two Forests tapped either way are one history.
   - A tapped land that won't untap at its controller's next untap step is never merged over.
   - Owner: Task 2 (`test_real_helper_keeps_the_mana_left_up`, `mergeKeyOneForTwoForestsEitherWay`, `mergeKeyKeepsALandThatWontUntap`).
2. **A trigger logged twice for one firing, or a card with two triggers that fired once.**
   - A text logged k times needs k firings, except a multi-target text, needed once. Task 4b's measured risk: a text logged more often than it fired kills the real line.
   - A card that fired once satisfies a logged text of either of its triggers.
   - A logged text that only sits *inside* the firing card's trigger text is not satisfied.
   - Owner: Task 4 (`test_a_text_logged_twice_needs_two_firings`, `test_a_two_target_text_logged_twice_is_required_once`, `test_one_firing_of_a_two_trigger_card_satisfies_either_text`, `test_a_firing_whose_trigger_contains_the_logged_text_does_not_satisfy_it`).
3. **The game ends before the horizon, or by a concession.**
   - Evidence uses only the turns that have a record, and never exports a game-over end.
   - With no later turn, the turn stays `ambiguous` with detail `later_turns:several`.
   - A kill on the last recorded turn is inconclusive unless the survivor's end there is game over.
   - Owner: Task 6a (`test_fits_later_stops_at_a_missing_record`, `test_kill_on_the_final_turn_needs_a_game_over_survivor`) and Task 6b (`test_no_later_record_leaves_the_turn_ambiguous`).
4. **A later turn fails for a reason that isn't an attributable record mismatch.**
   - Examples: `too_large`, `unsupported:<x>`, `too_many_histories`, `hidden_until_leaves`, an export error, a kill on an unrelated field, a library kill that the second seed doesn't reproduce.
   - The turn stays rejected, with the cause in `detail`, even when another hypothesis fits.
   - Owner: Task 6a (`test_choose_rejects_an_unattributed_kill`, `test_library_kill_must_reproduce_under_a_second_seed`), Task 6b (`test_inconclusive_hypothesis_blocks_the_pin`) and Task 7 (`test_inconclusive_root_keeps_ambiguous_history`).
5. **Replay mode finds an Outcome the graph didn't.** The graph runs the opponent as Forge's AI, with overrides for blocks only; replay mode enumerates both players.
   - If replay mode's Outcomes don't include every Outcome of the ambiguous verdict, the reason is `later_turns:mode_mismatch`.
   - The survivor must be one of the verdict's Outcomes.
   - Owner: Task 6b (`test_mode_mismatch_rejects`, `test_survivor_outside_the_graph_is_not_pinned`).

---

### Task 1: Roadmap split, and the 3b baselines

**Files:**
- Modify: `docs/roadmap.md`
- Data (not committed): `data/expert-lines/baseline-3b/HOB-simple.jsonl`, `data/expert-lines/baseline-3b/HOB-all.jsonl`

**Interfaces:**
- Produces: the two baseline row files that Tasks 2, 4 and 8 compare against, by `(game_key, turn)`. `expert-lines` writes both samples to the same `data/expert-lines/HOB.jsonl`, so each run's rows must be copied away before the next run.

- [ ] **Step 1: Edit the roadmap.**
  - **The 3b row:** "**Done**, merged 2026-10-28 (PR #6)". Keep the yield and the user decisions.
  - **The 3c row** becomes **Evidence**: land profiles, logged triggers, later turns (horizon 2), the mana left up graded where proven, removal pairing measured. Status: "In progress (branch plan-3c)", with a link to this plan.
  - **A new 3d row: "Real decision" signal.** Status: "Not started; planned after 3c". Built from: Puzzle selection 4 and 5.
  - **The plan 3 outline:** the 3c bullet splits into 3c (evidence) and 3d (real decision). The "real decision" text and its "What 3b changes" sub-bullet move to 3d.
  - The question "whether matching may span the next opponent turn" is answered: "2 turns after the puzzle turn (user, 2026-10-28)".
- [ ] **Step 2: Record the baselines** (controller, on this branch before any code change, in the background; about 30 minutes per run):
  - Run `python -m wtp expert-lines --set HOB --sample 50 --seed 1 --simple-only`, then copy `data/expert-lines/HOB.jsonl` to `baseline-3b/HOB-simple.jsonl`.
  - Run the same without `--simple-only`, then copy it to `baseline-3b/HOB-all.jsonl`.
  - Expected funnels: simple 32 pinned; all 16 pinned, 7 `ambiguous_history`, 3 `ambiguous` and 9 `too_large`.
  - If the numbers differ, stop and report before Task 2.
- [ ] **Step 3: Commit** — `docs(roadmap): 3b merged; split 3c (evidence) from 3d (real decision)`

### Task 2: Land profiles in the history merge

`merge_key` lives in the helper, not in Python. `View.mergeKey` (View.java:402) clears `tapped` on every land of both players, and `history.replay_turn` keeps the first path per key (history.py:113).

**Files:**
- Modify:
  - `forge-helper/src/main/java/wtp/helper/View.java` (`mergeKey`), `Main.java` (`merge_key` on decisions; `no_mana`), `EnumeratingController.java` (`payManaCost`, for `no_mana`), `Export.java` (`next_untap`), `TurnRunner.java` (`AtEnd` Javadoc), `forge-helper/README.md`;
  - `pipeline/src/wtp/history.py` (root merging in `rebuild_game`; `no_mana` on `_root`, `replay_turn` and `_export`).
- Test: `forge-helper/src/test/java/wtp/helper/ReplayTest.java`, `ExportTest.java`, `pipeline/tests/test_history.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`).
  - Add Island to `REAL_CARDS` and `REAL_ORACLE`, plus a {U} instant with a creature target and no draw, such as Shore Up; confirm Forge has it with `check_cards`.
  - `_quiet` gains `expert_lands: str | None = None`: the expert's end-of-turn lands as an ID list, overriding `forests` × `land`.

**Interfaces:**
- **`merge_key`** (end replies, and now every `step` decision reply too): the fingerprint with `tapped` cleared only on the non-active player's lands that will untap at that player's next untap step.
  - The active player's lands keep `tapped`. `View.canon` already replaces IDs with descriptions and sorts each zone, so the key holds the active lands as a multiset. Tapping Forest A or Forest B gives one key. Write that in the Javadoc; no new code does it.
  - **A non-active land keeps `tapped`** when any of these holds:
    - `!c.canUntap(c.getController(), true)`, which covers exert, the "doesn't untap during your next untap step" keyword and Untap replacement effects (Card.java:4694; Untap.java:118);
    - it has a `STUN` counter;
    - its controller has an `UntapAdjust` or `OnlyUntapChosen` keyword (Untap.java:102-112);
    - it is a creature (`c.isCreature()`: Dryad Arbor, an awakened land). A tapped land creature can't block on that player's turn.

    Keeping the tap only costs histories.
- **`export_unsupported:next_untap`:** refused unconditionally for any battlefield card with the keyword "This card doesn't untap during your next untap step." or `isExertedBy(any player)`. Forge's GameState saves neither.
- **Root merging, which bounds the growth.**
  - At the start of turn `(side, n)`, the player who was active last turn is the non-active one. If their `allow` list for this turn is empty, `rebuild_game` merges roots by the root reply's `merge_key` instead of its `fingerprint`, and replays that turn with `no_mana: <that player>`.
  - Otherwise roots merge by `fingerprint`, as today.
- **`no_mana: "expert"|"opponent"`** is an optional field of `step` and `export`. Python sends it on every request of the merged turn: `_root` (history.py:351), `replay_turn`'s steps and `_export`. In replay mode, a mana payment by that player rejects the run as `land_profile_payment` (`EnumeratingController.payManaCost`). Examples: a ward tax, an "unless you pay", an attack tax.
  - In `rebuild_game` it is a fatal reason, `unsupported:land_profile_payment@<side><n>`, by name.
  - The `history.py` docstring says why: the merged histories differ only in the mana that payment would use.
- **Unchanged:**
  - the puzzle turn's start (UNTAP roots, with `_lands_tapped` on the opponent);
  - the puzzle turn's graph: its nodes were always fingerprinted with every tap, and `merge_key` only drives replay.
- **The puzzle turn's Outcome still ignores which lands paid.** The record can't tell payments apart on the puzzle turn itself, and the user ruled payment ungraded. The plays held up are graded only by Task 9's `settle_mana`, which reads the opponent's next turn when the ends disagree.

- [ ] **Step 1: Write the failing tests:**
  - `ReplayTest.mergeKeyOneForTwoForestsEitherWay`: the expert has two Forests and casts a {G} spell. Both ends share one `merge_key`.
  - `ReplayTest.mergeKeyKeepsTheActiveSidesLandProfile`: Forest, Forest and Island. Grizzly Bears paid with Forest+Forest or with Forest+Island gives two `merge_key`s.
  - `ReplayTest.mergeKeyIgnoresNonActiveLandTaps`: on the opponent's turn, the expert casts a {1} instant with a Forest or the Island. One `merge_key`.
  - `ReplayTest.mergeKeyKeepsALandThatWontUntap`: as above, but the expert's Island has a `STUN` counter. Two `merge_key`s.
  - `ReplayTest.mergeKeyKeepsALandCreature`: on the opponent's turn, the expert's tapped Dryad Arbor versus an untapped one gives two `merge_key`s.
  - `ReplayTest.decisionRepliesCarryMergeKey`.
  - `ReplayTest.noManaRejectsAPayment`: `no_mana` `"expert"`, and the expert casts a spell. The run is `rejected` with reason `land_profile_payment`.
  - `ExportTest.nextUntapKeywordIsRefused` and `ExportTest.exertedIsRefused`: `export_unsupported:next_untap`.
  - `test_roots_merge_over_land_taps_when_the_player_has_no_plays` (`test_history.py`'s `Forge` fake; Python decides the key, so the fake can fail it): two roots with different `fingerprint`s and one `merge_key`.
    - With an empty `allow` list for the merged player: 1 history. Its root, step and export requests all carry `no_mana`.
    - With a non-empty one: 2 histories, without `no_mana`.
  - `test_real_helper_keeps_the_mana_left_up` (`WTP_FORGE=1`, Review Focus 1), on the play:
    - user turns 1-3: Forest, Forest, Island; on user turn 3, Grizzly Bears;
    - opponent turn 3: the expert casts the {U} instant on the Bears.

    Rebuilding user turn 4 gives `reason` `None` and `histories` 1, and user turn 3's replay has two ends.
  - `test_real_land_profiles_merge_when_the_expert_has_no_plays` (`WTP_FORGE=1`): the same game without the instant. The opponent's turn 3 starts from 1 root, and user turn 4 rebuilds with `histories` 1.
- [ ] **Step 2: Run; expect FAIL.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=ReplayTest,ExportTest` and `.venv/Scripts/python -m pytest pipeline/tests/test_history.py -q`
- [ ] **Step 3: Implement.** Rebuild the jar. The `mergeKey` Javadoc says why the active side's taps are kept: the mana a player leaves up is a real choice that the other player's turn can prove (user, 2026-10-28).
- [ ] **Step 4: Run the whole helper suite, the full Python suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `fix(helper): ends merge only over the non-active player's land taps`
- [ ] **Step 6 (controller): measure this change on its own.**
  - Re-run both samples as in Task 1 Step 2, copying each run's rows to `data/expert-lines/3c-task2/`.
  - Report against the baselines:
    - both funnels;
    - the `too_many_histories` and `land_profile_payment` counts;
    - history steps per turn (median and worst);
    - seconds per turn, and the projected time of a 500-turn run (the per-turn mean × 500);
    - every row that changed reason, with its old reason.
  - **Time-budget gate:** stop for the user if any of these holds:
    - a 50-turn run takes more than 45 minutes (today about 30);
    - `too_many_histories` rises by more than 2 in either sample;
    - a pinned turn was lost.

### Task 3: The helper reports fired triggers

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/TurnRunner.java`, `Combat.java` (it builds `TurnRunner.AtChoice`), `GraphBuilder.java`, `EnumeratingController.java` (`confirmTrigger`), `Main.java` (the `step` reply), `forge-helper/README.md` (step, Graph)
- Test: `forge-helper/src/test/java/wtp/helper/GraphTest.java`, `ReplayTest.java`, `MainTest.java`

**Interfaces:**
- Produces a **firing** label: `{"player":"expert"|"opponent","card":<host card name>,"token":true?}`. `player` is the trigger's controller. `card` is named as view cards are, so `matching.view_name` applies to it.
- **`step`:** every reply except `rolled_back` gains `"fired":[firings]`. These are the triggers that fired after the path's last choice was applied, or since the run started when the path is `[]`, in the order they fired.
- **`graph`:**
  - each option gains `"fired"`: the same list, for the run of the path through that option;
  - the graph gains `"root_fired"`: the firings before the first decision.
- Firings are never part of `fingerprint`, `merge_key` or the view. An edge's firings depend only on its parent position and option.
- **Where firings come from:**
  - `TurnRunner` subscribes for the run, as `Combat` does (`game.subscribeToEvents`). It records each `GameEventSpellAbilityCast` whose `si.isTrigger()`, tagged with the number of path choices applied so far.
    - The event carries views (`SpellAbilityView`, `StackItemView`), not live objects, so the host and controller are read from the views and matched to the loaded expert's `PlayerView`.
    - `Static$ True` triggers never go on the stack and never fire the event. Say so in the README. A logged trigger that Forge scripts as static therefore shows as `trigger_unfired` (Task 4's gate).
  - **A declined "may" trigger counts as fired for `trigger_unfired`.**
    - Where Forge asks `confirmTrigger` before the trigger goes on the stack, the controller records the firing there, whatever the answer. The stack event then doesn't record it a second time (the same `WrappedAbility`).
    - Recording at `confirmTrigger` also covers a targeted trigger with no legal target (CR 603.3d), which never goes on the stack. That can only over-report firings, the safe direction: it can fail to kill a wrong line, never kill the real one.
  - `AtChoice` (in TurnRunner and Combat) and `AtEnd` carry the firings whose tag equals `path.size()`.

- [ ] **Step 1: Write the failing tests:**
  - `GraphTest.firedTriggerIsOnTheEdgeThatCausedIt`:
    - Setup: the expert has Ajani's Pridemate on the battlefield, a one-mana "You gain N life" sorcery in hand (Chaplain's Blessing; confirm with `check_cards`) and a Plains.
    - Along the line that casts and resolves the sorcery, exactly one option's `fired` is `[{"player":"expert","card":"Ajani's Pridemate"}]`.
    - On the pass-only line, every `fired` is `[]`.
  - `GraphTest.rootFiredHoldsUpkeepTriggers`: the expert is active at `UNTAP` with Phyrexian Arena. `root_fired` is `[{"player":"expert","card":"Phyrexian Arena"}]`.
  - `ReplayTest.stepRepliesCarryFired`: the Pridemate setup in replay mode. The reply after the sorcery resolves has the firing, and the path one step later has `fired` `[]`.
  - `ReplayTest.opponentTriggerNamesTheOpponent`: the same, for the opponent's cards on the opponent's turn. The firing's `player` is `"opponent"`.
  - `ReplayTest.declinedMayTriggerStillFires`: a Forge card with a "you may" trigger (such as a "may gain 1 life" enters trigger). On the line that answers no, the firing is reported once; on the yes line, also once.
  - `MainTest.firedIsNotInTheFingerprint`: two paths to one position, only one with a firing, reach the same `fingerprint`.
- [ ] **Step 2: Run them; expect FAIL.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=GraphTest,ReplayTest,MainTest`
- [ ] **Step 3: Implement.** The Javadoc says why firings stay out of the fingerprint: they are evidence about the line, not state, so two lines that reach one position are still one node.
- [ ] **Step 4: Run the whole helper suite; expect PASS.** Rebuild the jar.
- [ ] **Step 5: Commit** — `feat(helper): report the triggers fired between decisions`

### Task 4: Every logged trigger must have fired

**Files:**
- Modify: `pipeline/src/wtp/matching.py`, `pipeline/src/wtp/history.py` (`replay_turn`, `rebuild_game`), `pipeline/src/wtp/lines.py`, `pipeline/src/wtp/cli.py` (row fields)
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_history.py`, `pipeline/tests/test_lines.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`; add Ajani's Pridemate and the lifegain sorcery to `REAL_CARDS` and `REAL_ORACLE`)

**Interfaces:**
- Consumes: Task 3's `fired` and `root_fired`.
- `logged_triggers(game, side, n, player, lk) -> list[tuple[str, list[str]]]`, next to `logged_activations`.
  - It returns `player`'s logged texts on turn `(side, n)` that are not activations and whose normalised form **equals** a text in `_abilities(m, lk)[1]` for at least one of the player's cards `m`. Each comes with those owners.
  - A text that is both an activation and a trigger is already `ambiguous_activation`, unchanged.
- `Recorded` gains `triggers: Names | None = None` and `other_triggers: Names | None = None`: distinct normalised texts, sorted. `None` means not counted, as for activations. `recorded_turn` always fills both.
- `Progress` gains `trigs: Names = ()` and `other_trigs: Names = ()`: the logged texts satisfied so far, sorted and distinct.
- `fired_progress(fired: list[dict], active: str, progress: Progress, rec: Recorded, lk: Lookups) -> Progress`.
  - Each firing satisfies every logged text of its `player` that is in `_abilities(view_name(firing), lk)[1]`.
  - The active player's firings go to `trigs`, the other player's to `other_trigs`. A side whose logged triggers are `None` stays `()`.
  - **Why set semantics** (in the docstring): the log is incomplete, and how often it repeats an entry is unmeasured. Requiring only that each distinct text fired can't kill a real line through a logging quirk. It can only fail to kill a wrong one.
- `end_matches(view, progress, attacked, rec, triggers: bool = True) -> bool`. `triggers=False` skips the trigger check, and only the reason uses it.
- `Match` gains `unfired: bool`: some end matched only with `triggers=False`.
- **The walkers:**
  - `match_lines` applies `root_fired` at the root and each option's `fired` before pushing the child.
  - `replay_turn` applies a reply's `fired` before deciding on it.
  - The satisfied texts live in `Progress`, so memo keys stay sound.
- **New reason `trigger_unfired`:** no end matched, but one would have without the trigger check.
  - `replay_turn` returns it in place of `no_match`.
  - `expert_line` returns it in place of its final `no_match` when any `Match.unfired`.
  - `rebuild_game` treats it as a kill, like `no_match`.
- **For the audit:**
  - `Rebuilt` gains `kills: tuple[str, ...] = ()`: `"killed:<reason>@<side><n>:<field>"` for each history killed by a kill reason while another history survived that turn. `field` is the record field that failed (`"triggers"` for `trigger_unfired`; from Task 6a0 on, `TurnReplay.failed`), or `-` when unknown.
  - `Verdict` gains `trigger_pruned: bool = False`: some matching-shaped end of the puzzle turn was removed only by the trigger check (`any(m.unfired)` over the verdict's `match_lines` calls).
  - Both become row fields, `history_kills` and `trigger_pruned`.

- [ ] **Step 1: Write the failing tests:**
  - `test_logged_trigger_texts_are_recorded` (`test_history.py`, a TST game): a TST Pridemate with its trigger logged as `Whenever you gain life, put a +1/+1 counter on CARDNAME.` is in `rec.triggers`, not in `rec.activations`. A logged basic-land mana ability is in neither.
  - `test_line_without_the_logged_firing_is_pruned` (`test_matching.py`): two lines with one end view; only the one whose option carries the Pridemate firing matches. With `rec.triggers` `None`, both match.
  - `test_root_fired_counts`.
  - `test_one_firing_satisfies_a_text_logged_twice` (Review Focus 2): logged `[t, t]`, one firing. It matches.
  - `test_one_firing_of_a_two_trigger_card_satisfies_either_text` (Review Focus 2): the card has triggers `t1` and `t2` and fired once. With logged `[t1]` it matches, and with logged `[t2]` it matches.
  - `test_a_firing_whose_trigger_contains_the_logged_text_does_not_satisfy_it` (Review Focus 2): the logged text is a strict substring of the card's only trigger line and of none of its comma tails. No match, and `Match.unfired` is `True`.
  - `test_the_other_players_firing_satisfies_only_other_triggers`.
  - `test_replay_turn_reason_trigger_unfired` (stub helper).
  - `test_rebuild_drops_a_history_that_missed_a_logged_trigger` (`Forge` fake): two histories; one gets `trigger_unfired`. One survives, and `kills` is `("killed:trigger_unfired@user2:triggers",)`.
  - `test_expert_line_reports_trigger_unfired`, and `test_trigger_pruned_is_set`.
  - `test_real_helper_pins_by_a_logged_trigger` (`WTP_FORGE=1`, using `_quiet` and `_expert_lines`): on the play, three Plains over three turns. On turn 3 the expert casts Ajani's Pridemate (`creatures_cast`) and the lifegain sorcery (`user_instants_sorceries_cast`).
    - With the trigger logged in `user_turn_3_abilities`: `pinned`, the end's Pridemate has counters `[["P1P1", 1]]`, and `trigger_pruned` is true.
    - Without it: `ambiguous`.
- [ ] **Step 2: Run; expect FAIL.**
  Run: `.venv/Scripts/python -m pytest pipeline/tests/test_matching.py pipeline/tests/test_history.py pipeline/tests/test_lines.py -q`
- [ ] **Step 3: Implement.** `matching.py`'s module docstring gains one line: logged triggers prune lines as logged activations do, and both walkers share the rule.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): every logged trigger must have fired on the line`
- [ ] **Step 6 (controller): measure how reliable trigger logging is, then run the audit gate.**
  - Re-run both samples as in Task 1 Step 2, copying each run's rows to `data/expert-lines/3c-task4/`.
  - Report against Task 2's rows:
    - every turn that changed reason;
    - every `trigger_unfired` row, with its logged text, its card and the turn it failed on (`wtp show`).
  - **Audit:** list every turn newly pinned, or newly ok in the rebuild, with:
    - each entry of `history_kills` (turn, reason) and the logged trigger texts on that turn;
    - `trigger_pruned` and the puzzle turn's logged trigger texts.

    Stop. The user hand-checks each with `wtp show` before the numbers count.
  - **Gate:** if any `trigger_unfired` row was pinned or ok before, the user decides how to treat that trigger before Task 5. It may be a trigger Forge scripts as static, or one 17Lands logs without it firing.

### Task 5: An activation spends the logged text of its own ability

From the roadmap ("From plan 3b's final review"): when several logged ability texts fit, the first sorted one is taken. The failure case: card X has abilities `a` and `b`, card Y has `a`, and the log is `{a, b}`. Activating X's `b` first spends `a`, so Y's real activation can't match.

**Files:**
- Modify: `pipeline/src/wtp/matching.py` (`option_progress`, the `activate` branch)
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- **The `activate` branch prefers the label's own text.** Among the unused logged texts in the card's `own` set, it takes the one equal to `normalise(label["ability"], card name)` or to that text's effect after its first ":". Only when neither is there does it fall back to the first sorted text, as today.
- A label's `ability` is Forge's ability `toString`, not oracle text, so the preference applies only where the two normalise alike. A label without `ability` (3a's hand-built ones) keeps today's rule.

- [ ] **Step 1: Write the failing tests:**
  - `test_activation_spends_its_own_logged_text`: X (abilities `a`, `b`) activates `b` first, then Y activates `a`, with logged `{a, b}`. The line matches; today it doesn't.
  - `test_real_label_ability_normalises_to_the_oracle_text` (`WTP_FORGE=1`): a real Forge creature with one non-mana activated ability (such as Frozen Shade). Its `activate` label's `ability`, normalised with the card's name, equals its oracle line or that line's effect.

    If Forge's text can't be made to normalise alike, stop and report. The fix then needs another key, such as the ability's index in the card's list.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `fix(pipeline): an activation spends the logged text of its own ability`. Tick the roadmap item in the same commit.

### Task 6a0: Which record field a dead branch failed on

Kill attribution (Global Constraints (a)) needs the record field a dead hypothesis failed on. Pruned options can't be that field: every combat turn prunes attack and block options on the way to the real line. If they counted, real kills would come out `unattributed`, and Task 6c would grade almost nothing.

**Files:**
- Modify: `pipeline/src/wtp/matching.py` (`end_failure`, `FIELDS`), `pipeline/src/wtp/history.py` (`TurnReplay.failed`, `ends`)
- Test: `pipeline/tests/test_matching.py`, `pipeline/tests/test_history.py`

**Interfaces:**
- Consumes: Task 4's `end_matches` and its trigger check.
- `FIELDS = ("lands", "creatures", "noncreatures", "spells", "other_spells", "activations", "other_activations", "attackers", "blocks", "triggers", "user_hand", "user_battlefield", "oppo_battlefield", "user_life", "oppo_life", "oppo_hand_count")`, in `matching.py`.
- `end_failure(view, progress, attacked, rec) -> str | None`, next to `end_matches` (matching.py:387), which stays a bool.
  - It returns the first field in `FIELDS` order that the end fails: an unused list or activation multiset, a missing attack, the trigger check, then each `EndState` field.
  - It returns `None` when the end matches. `end_matches(...)` is `end_failure(...) is None` with `triggers=True`, and both share one implementation.
- **`TurnReplay`:**
  - `ends` becomes `tuple[tuple[str, tuple[int, ...], dict], ...]`: `(merge_key, path, end reply)`.
  - It gains `failed: str | None`, for a kill reason. **How it is chosen:**
    - **When any `end` reply was reached:** only end failures count. `failed` is the latest field, in `FIELDS` order, among the reached ends' `end_failure`s.
    - **When no end was reached:** `failed` is the field of a decision where every option was pruned, a dead branch with no matching option left. A cast list, `attackers` or `blocks` counts, by the label kind that was pruned there. The latest such field in `FIELDS` order is taken.
    - `"-"` when neither gives a field.
  - `trigger_unfired` keeps `"triggers"`.
- `Rebuilt.kills` (Task 4) now uses `failed` for the field.

- [ ] **Step 1: Write the failing tests:**
  - `test_end_failure_names_the_first_failing_field`: an end with `other_spells` unused and wrong `oppo_life` gives `"other_spells"`. A matching end gives `None`.
  - `test_failed_ignores_pruned_blocks_when_an_end_was_reached` (stub helper): an opponent's turn whose `blocks` node prunes all but the recorded declaration. Every end reached leaves the expert's recorded instant uncast. `failed` is `"other_spells"`.
  - `test_failed_takes_the_latest_end_failure`: one end fails `other_spells`, another `oppo_life`. `failed` is `"oppo_life"`.
  - `test_failed_uses_a_dead_branch_when_no_end_was_reached`: the only `blocks` node prunes every option. `failed` is `"blocks"`.
- [ ] **Step 2: Run; expect FAIL.**
  Run: `.venv/Scripts/python -m pytest pipeline/tests/test_matching.py pipeline/tests/test_history.py -q`
- [ ] **Step 3: Implement.** `failed`'s comment says why pruned options count only without an end: on a combat turn, the real line prunes them too.
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): name the record field a replay failed on`

### Task 6a: `fits_later`, kills and how they count

**Files:**
- Modify: `pipeline/src/wtp/history.py`, `pipeline/src/wtp/replay.py` (`next_turn`), `forge-helper/src/main/java/wtp/helper/Main.java` (`game_over` on `end`), `forge-helper/README.md`
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_replay.py`, `forge-helper/src/test/java/wtp/helper/MainTest.java`

**Interfaces:**
- Consumes: Task 6a0's `TurnReplay.failed` and `ends`; Task 4's `trigger_unfired`; Task 2's root merging and `no_mana`.
- `replay.next_turn(meta: GameMeta, side: Side, n: int) -> tuple[Side, int]`: the inverse of `previous_turn`.
- The game's **last recorded turn** is the one with the latest `turn_order` in `game.turns`.
- The `step` `end` reply gains `"game_over": bool` (Forge's `game.isGameOver()`).
- **`play_turn`**, extracted from `rebuild_game`'s per-turn replay-and-export block (history.py:487-510, root merging from Task 2 included):

  ```
  play_turn(helper, positions: list[dict], game, side, n, lk, seed, max_steps)
      -> tuple[list[dict], list[Kill], str | None, int]
  ```

  - It returns the exports of every end of every surviving position, the kills, the first fatal reason (anything not in `KILLS`, which stops it), and the steps.
  - `rebuild_game` uses it, and its existing tests pass unchanged.
- `KILLS = frozenset({"no_match", "trigger_unfired", "library_mismatch", "reveal_mismatch"})` and `HORIZON = 2`.
- `Kill(NamedTuple)`: `reason: str`, `side: Side`, `n: int`, `field: str`, `final: bool` (the turn is the game's last recorded one).
  - `str(kill)` is `"killed:<reason>@<side><n>:<field>"`.
  - A `next_position` kill has `field` `"library"`.
- `Fit(NamedTuple)`:
  - `fits: bool | None`: `None` means inconclusive;
  - `kills: tuple[Kill, ...]`: one per dead continuation, when `fits` is `False`;
  - `why: str | None`: the inconclusive reason;
  - `over: bool`: every fitting end on the game's last recorded turn has `game_over`.
- **`fits_later`:**

  ```
  fits_later(helper, game, exports: list[dict], side, n, turns: int, lk, seed, max_steps,
             tap_opponent: bool = False) -> Fit
  ```

  - `exports` are one hypothesis's exports from the turn before `(side, n)`. `fits_later` runs `next_position` itself, so the seed covers the first redraw too.
  - Each turn: `next_position` each export into the turn; root, merge (Task 2's rule) and `play_turn`; then on to the next turn. `tap_opponent` applies `_lands_tapped` to the first turn's positions, as `rebuild_game` does at a requested turn. It replays `turns` turns.
  - **A `next_position` string:**
    - one in `KILLS` (`library_mismatch`, `reveal_mismatch`) kills that continuation, as a `Kill` with `field` `"library"`;
    - any other gives `why="<reason>@<side><n>"`.

    A group all of whose continuations die that way is `fits=False`.
  - It stops with `fits=True` after the last turn, or before any export when the next turn has no record.
  - Over `MAX_HISTORIES` gives `why="too_many_histories@<side><n>"`. Any fatal reason gives `why="<reason>@<side><n>"`.
  - **The second seed (Global Constraints (b)):** when the result is `False` and any kill is `library_mismatch` or `reveal_mismatch`, it re-runs once with `seed + 1`, from the same exports. The re-run must give `False` with the same library or reveal kill (same reason, same turn). Otherwise the result is `why="seed_dependent@<side><n>"`.
- **`_differs`** (3b's) now returns the **set** of differing aspects, as `frozenset[str]` of `attachments`, `counters`, `tapped`, `graveyard`, `exile`, `other`; `other` only when none of the rest differ.
  - `Rebuilt.differs` becomes `tuple[str, ...] | None` (sorted), and rows store it as a list.
  - 3b's `test_ambiguous_history` expects `("attachments",)`.
- **`_RELEVANT: dict[str, frozenset[str]]`:** the record fields a kill may fail on, by aspect. The fields allowed for a pair of hypotheses are the union over their differing aspects.
  - `power`: `attackers`, `blocks`, `triggers`, `user_battlefield`, `oppo_battlefield`, `user_life`, `oppo_life`. That is life and damage, deaths, and that creature's own board state.
  - `counters`: `power`'s set plus both activation fields, both instant fields (`spells`, `other_spells`), `user_hand` and `oppo_hand_count`. Counters are removed as costs, enable abilities and change which spells target what.
  - `attachments`: `power`'s set plus both activation fields (equip, an Aura's granted ability).
  - `tapped`: `power`'s set plus `spells`, `other_spells` and both activation fields ({T} abilities, crew, convoke).
  - `graveyard`, `exile`: the five cast and land lists, both activation fields, `attackers`, `blocks`, `triggers`, `user_hand`, both battlefields, both life fields, `oppo_hand_count`, and `library`. Flashback, escape, delve, graveyard counts and exile-matters cards reach nearly every field.
  - `mana` (Task 6c): every field in `FIELDS`, plus `library`. The groups come from one pinned Outcome and differ only in which lands are untapped. Rules (b) and (c) still apply.
  - `other`: none.
- **`_choose`:**

  ```
  _choose(fits: list[Fit], aspects: Callable[[int, int], frozenset[str]]) -> int | str
  ```

  - It returns the index of the one hypothesis that fits, or a detail.
  - **The detail, in order:**
    1. the first `why`;
    2. `"none"` with no survivor; `"several"` with more than one;
    3. `"unattributed:<kill>"` for a kill whose `field` isn't in the union of `_RELEVANT` over `aspects(killed, survivor)`;
    4. `"final_turn@<side><n>"` for a `final` kill when the survivor's `over` is false.
  - The docstring says why the pin needs every other hypothesis killed, each by a field its difference can change: "fits" is only the record agreeing, not proof of the line.

- [ ] **Step 1: Write the failing tests:**
  - `test_next_turn_inverts_previous_turn` (on the play and on the draw).
  - `MainTest.endReplyHasGameOver`.
  - `test_differs_returns_every_differing_aspect`: two views differing in counters and attachments give `{"counters", "attachments"}`.
  - `fits_later`, using `test_history.py`'s `Forge` fake:
    - `test_fits_later_true_when_the_last_turn_has_an_end`;
    - `test_fits_later_kills_carry_turn_reason_and_field`: `kills` is `(Kill("no_match", "oppo", 4, "other_spells", False),)`;
    - `test_fits_later_names_a_failure` (`too_large`, `unsupported:x`, `too_many_histories`, a non-kill `next_position` string);
    - `test_fits_later_stops_at_a_missing_record` (Review Focus 3): `True`, and no export is requested;
    - `test_fits_later_over_needs_every_fitting_end_game_over`: two fitting ends on the last recorded turn, one with `game_over`, give `over` false;
    - `test_library_kill_must_reproduce_under_a_second_seed` (Review Focus 4):
      - the fake gives `library_mismatch` at `oppo4` only for seed 1: `why` `"seed_dependent@oppo4"`;
      - for both seeds: `False`;
      - for seed 2 at a different turn: `seed_dependent`.
  - `_choose`:
    - `test_choose_picks_the_one_survivor` (aspects `{counters}`, kill field `oppo_life`);
    - `test_choose_unions_the_aspects`: aspects `{power, attachments}`, kill field `other_activations`, picks the survivor;
    - `test_choose_rejects_an_unattributed_kill` (Review Focus 4): aspects `{power}`, kill field `user_hand`, gives `"unattributed:killed:no_match@user4:user_hand"`;
    - `test_kill_on_the_final_turn_needs_a_game_over_survivor` (Review Focus 3): a `final` kill with a survivor whose `over` is false gives `"final_turn@user4"`; with `over` true, the survivor is picked;
    - `test_choose_reports_none_and_several`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar after the `game_over` change.
- [ ] **Step 4: Run the full suite and the helper suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): replay hypotheses over later turns, with attributed kills`

### Task 6b: Later turns settle the puzzle turn's ambiguous Outcomes

**Files:**
- Modify: `pipeline/src/wtp/history.py` (`settle_outcomes`), `pipeline/src/wtp/lines.py`, `pipeline/src/wtp/matching.py` (`outcome_differs`), `pipeline/src/wtp/cli.py`
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_lines.py`, `pipeline/tests/test_matching.py`, `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Consumes: Task 6a's `fits_later`, `_choose`, `Fit`, `next_turn`, `HORIZON`.
- `matching.outcome_differs(a: Outcome, b: Outcome) -> frozenset[str]`: every one of `"counters"`, `"attachments"`, `"tapped"` and `"power"` in which the two Outcomes' permanents differ, compared per side as sorted `(name, field)` pairs. It is `{"other"}` when none of them differ.
- **`settle_outcomes`:**

  ```
  settle_outcomes(helper, game, n: int, position: dict, outcomes: frozenset[Outcome], lk, seed, max_steps)
      -> tuple[Outcome | str, tuple[str, ...]]
  ```

  It returns the settled Outcome or a detail, plus the `str(kill)` of every kill.
  1. Replay user turn `n` from `position` in replay mode. A non-`None` reason gives `f"{reason}@user{n}"`.
  2. Group the ends by `outcome(view, lk)`. If the groups don't include all of `outcomes`, the detail is `"mode_mismatch"`.
  3. If `next_turn` has no record, the detail is `"several"`.
  4. Each group, in first-found order: export its ends and run `fits_later(helper, game, exports, *next_turn(...), HORIZON, ...)`.
  5. Then `_choose`, with `aspects` = `outcome_differs` of the two groups' Outcomes. The chosen Outcome must be in `outcomes`; a survivor outside them gives `"several"`.
- **`expert_line`** gains `settle: Callable[[frozenset[Outcome]], tuple[Outcome | str, tuple[str, ...]]] | None = None`.
- **`Verdict`** gains `detail: str | None = None`, `differs: tuple[str, ...] | None = None` (sorted) and `kills: tuple[str, ...] = ()`.
  - With more than one Outcome, `differs` is `outcome_differs` of the first two found.
  - Without `settle`, the verdict is `ambiguous`.
  - When `settle` returns an Outcome: `pinned` on the first found line with that Outcome (its graph and overrides), `detail` `"later_turns"`, and the kills.
  - When it returns a str: `ambiguous`, with `detail` `f"later_turns:{s}"`.
- **`cli._expert_turn`** passes `settle` bound to `settle_outcomes(helper, game, n, position, …, lk, args.seed, args.max_steps)`.
  - Rows gain `detail`, `differs` and `kills`, all empty in `_blank_row`.
  - **Cold-start check:** a pin whose `detail` is `later_turns` re-runs `settle_outcomes` on a fresh `ForgeHelper`, as the graph's check does. A different result makes it `nondeterministic`.
- **`COUNTER_TARGET_GAME`** (test_forge.py), on the play:
  - user turn 1: Forest;
  - user turn 2: Forest, Grizzly Bears;
  - user turn 3: Forest, then Llanowar Elves (summoning sick, so it can't pay) and Battlegrowth, whose target is the Bears or the Elves;
  - each opponent turn: a Mountain;
  - user turn 4: the Bears attack alone, unblocked, and `eot_oppo_life` is 17;
  - opponent turn 4: quiet, with `num_turns` 4 (replay.py:174). The kill at user turn 4 is then not on the game's last recorded turn, so Global Constraints (c) doesn't make it inconclusive.

  `COUNTER_TARGET_QUIET` is the same with user turn 4 quiet (a land only).

- [ ] **Step 1: Write the failing tests:**
  - `test_outcome_differs_names_counters` and `test_outcome_differs_names_attachments`.
  - `settle_outcomes`, stubbing `fits_later`:
    - `test_one_surviving_outcome_settles`;
    - `test_no_later_record_leaves_the_turn_ambiguous` (Review Focus 3): `"several"`;
    - `test_inconclusive_hypothesis_blocks_the_pin` (Review Focus 4): one `True`, one with `why` `"too_large@oppo4"`, gives `"too_large@oppo4"`;
    - `test_mode_mismatch_rejects` (Review Focus 5);
    - `test_survivor_outside_the_graph_is_not_pinned` (Review Focus 5).
  - `expert_line` (`test_lines.py`):
    - `test_settled_ambiguity_is_pinned_with_detail`: `pinned`, detail `later_turns`, the settled Outcome, `differs` `("counters",)`, and the kills;
    - `test_unsettled_ambiguity_keeps_the_reason`: `ambiguous` with detail `later_turns:several`;
    - `test_without_settle_ambiguous_is_unchanged`.
  - `test_expert_lines_rows_carry_detail_differs_and_kills`, and `test_later_turns_pin_is_rechecked_on_a_fresh_helper` (`test_cli.py`, stubbed).
  - `test_real_helper_settles_a_counter_target` (`WTP_FORGE=1`): on `COUNTER_TARGET_GAME`, turn 3 is `pinned` with `detail` `later_turns`, the end's Bears has `P1P1` 1, and `kills` names `oppo_life` at user turn 4. On `COUNTER_TARGET_QUIET` it is `ambiguous` with `later_turns:several`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): later turns settle the puzzle turn's ambiguous outcomes`

### Task 6c: Grade the mana left up only where the next turn proves it

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/View.java` and `Main.java` (`mana_up` on `end`; the enumeration in a new `ManaUp.java`), `forge-helper/README.md`, `pipeline/src/wtp/history.py` (`settle_mana`), `pipeline/src/wtp/lines.py` (`Verdict`), `pipeline/src/wtp/cli.py`
- Test: `forge-helper/src/test/java/wtp/helper/ManaUpTest.java` (new), `pipeline/tests/test_history.py`, `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Consumes: Task 6a's `fits_later` and `_choose`; Task 6a0's `failed`; Task 6b's settled pins.
- **`mana_up` on the `step` `end` reply:** `{"expert": <profile>, "opponent": <profile>}`. A profile is the **set of maximal mana pools** the player's untapped mana sources can produce together on the next turn, or the string `"too_many_sources"` when more than 10 sources are untapped.
  - **Sources:** every untapped, non-summoning-sick permanent with a mana ability. That includes:
    - lands, horizon lands and Treasures;
    - Signets, filters and {1},{T} rocks, whose activation cost may be paid by other sources' mana.

    Each source is used at most once, through one of its mana abilities or not at all.
  - **A pool** is a sorted list of mana symbols: alphabetical `B C G R U W`, with `"-"` for restricted mana ("spend only on creature spells"), which counts toward the amount but names no colour.
  - **Special sources:**
    - A Treasure is one mana of any colour, so it is one of `B G R U W`, giving one pool per colour.
    - A {C}{C} land adds two symbols.
    - A summoning-sick mana creature adds nothing.
  - **Only maximal pools are kept:** a pool is dropped when another pool contains it as a multiset. The profile is the remaining pools, sorted.
  - It is the mana left up, never land identity, and it is not part of the fingerprint.
  - **It lives in Java.** Forge has each permanent's mana abilities, their costs, their restrictions and summoning sickness (`Card.getManaAbilities`, `canPlay`). Python would need all of that exported in `end`, and its oracle text doesn't say which abilities are mana abilities. The enumeration is brute force over at most 10 sources: each source unused or one of its abilities, costs paid from the other sources' output.
- **No amount invariant.** Ends with one Outcome can differ in the total of their largest pool. Outcome ignores land taps, so leaving a {C}{C} land up instead of a Forest leaves more mana. That was already true without filters, so the old invariant check is dropped. Groups are compared only as whole profiles, and the opponent-turn replay kills them exactly as before.
- **`settle_mana`:**

  ```
  settle_mana(helper, game, n: int, position: dict, pinned: Outcome, lk, seed, max_steps)
      -> tuple[tuple[tuple[str, ...], ...] | None, str]
  ```

  It returns the graded profile (the sorted pools) or `None`, and a detail.
  1. If the opponent's next turn records no expert play (empty `other_spells` and `other_activations` in `recorded_turn(game, m, lk, "oppo")`), return `(None, "ungraded:no_play")`.
  2. Replay user turn `n` in replay mode, and keep the ends whose `outcome` is `pinned`.
     - None kept gives `(None, "ungraded:mode_mismatch")`.
     - Any kept end whose `mana_up["expert"]` is `"too_many_sources"` gives `(None, "ungraded:too_many_sources")`.
     - Otherwise group the ends by their whole `mana_up["expert"]` profile.
  3. For each group: export its ends, then `fits_later(helper, game, exports, "oppo", m, 1, ...)`, the opponent's next turn only.
  4. `_choose(fits, lambda i, j: frozenset({"mana"}))`, with Global Constraints (a)-(c). The one surviving profile gives `(profile, "proven")`. Otherwise the result is `(None, f"ungraded:{detail}")`, as is a replay failure in step 2.

  A single group that fits is proven: the record agrees with the only mana the expert could have left up.
- **`Verdict`** gains `mana_left_up: tuple[tuple[str, ...], ...] | None = None` (the proven pools; `None` means ungraded) and `mana_detail: str | None = None`.
  - `cli._expert_turn` runs `settle_mana` on every pinned verdict. On a pin whose `mana_left_up` is set, it re-runs on a fresh helper, as Task 6b's check does.
  - Rows gain `mana_left_up` (a list of pools, or `null`) and `mana_detail`. Plan 4 grades only what `mana_left_up` names, and treats every payment as ungraded.

- [ ] **Step 1: Write the failing tests:**
  - `ManaUpTest` (Java), with exact profiles for an untapped:
    - Island + Forest: `{("G","U")}`;
    - Island + Forest + an Azorius-Signet-style rock ({1},{T}: Add {W}{U}): `{("G","U","W"), ("U","U","W")}`, since the Signet can be paid with either land;
    - Mountain + a filter land ({T}: Add {R}; {1},{T}: Add {R}{G}): `{("R","R"), ("G","R")}`;
    - Treasure: `{("B",), ("G",), ("R",), ("U",), ("W",)}`;
    - Forest + a summoning-sick Llanowar Elves: `{("G",)}`;
    - Forest + a land whose mana is restricted to creature spells: `{("-","G")}`;
    - 11 untapped lands: `"too_many_sources"`.
  - `test_mana_left_up_ungraded_with_too_many_sources` (`ungraded:too_many_sources`), and `test_mana_left_up_ungraded_when_no_end_has_the_pinned_outcome` (`ungraded:mode_mismatch`).
  - `test_mana_groups_of_different_amounts_are_compared_whole`: two groups, `{("C","C","G")}` and `{("G","G")}`; only the first fits. The result is proven `(("C","C","G"),)`.
  - `test_mana_left_up_is_graded_when_the_next_turn_proves_it` (stubbed `fits_later`): profiles `{("G","U")}` (Forest and Island up) and `{("G","G")}` (Forest and Forest up). The opponent's next turn records the expert's blue instant, and only `{("G","U")}` fits. The result is `((("G","U"),), "proven")`.
  - `test_mana_left_up_ungraded_without_a_recorded_play`: `(None, "ungraded:no_play")`, and no replay is requested.
  - `test_mana_left_up_ungraded_when_two_profiles_fit`: `(None, "ungraded:several")`.
  - `test_mana_kill_is_attributed_to_any_field`: the `{("G","G")}` group's kill field is `oppo_life`, and the result is still proven. `mana` allows every field, because the groups share one Outcome.
  - `test_mana_kill_on_the_final_turn_is_not_proof`: the kill is on the game's last recorded turn and the survivor's end isn't game over. The result is `(None, "ungraded:final_turn@oppo4")`.
  - `test_rows_carry_mana_left_up` (`test_cli.py`).
  - `test_real_helper_grades_the_mana_left_up` (`WTP_FORGE=1`), on the play:
    - user turns 1-4: Forest, Forest, Forest, Island; on turn 4 the expert casts Grizzly Bears, leaving Forest+Island or Forest+Forest up;
    - opponent turn 4: the expert casts the {U} instant on the Bears;
    - user turn 5: quiet, with `num_turns` 5, so the kill at opponent turn 4 isn't on the last recorded turn;
    - user turn 4's row has `mana_left_up` `[["G", "U"]]` and `mana_detail` `proven`.

    The same game without the instant gives `null` and `ungraded:no_play`.

    **A variant where the opponent attacks:** the opponent casts Gray Ogre on their turn 3, and it attacks on their turn 4, unblocked, before the instant. It still gives `[["G", "U"]]` and `proven`. This guards Task 6a0's rule that the blocks pruned on that combat don't become the kill's field.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar. `settle_mana`'s docstring states the user's rule: payment is never graded; only the mana left up, and only when the next turn proves it.
- [ ] **Step 4: Run the whole helper suite, the full Python suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): grade the mana left up only where the next turn proves it`

### Task 7: Later turns settle `ambiguous_history`

**Judgement: it is cheap.** At the requested turn, each root is one hypothesis, made from the previous turn's exports that start it. So `fits_later` on those exports over the puzzle turn and the next 2 turns decides it. No lineage tracking through `rebuild_game`'s main loop is needed. The cost is up to 8 roots × 3 replayed turns, paid only where the turn would otherwise be rejected.

**Files:**
- Modify: `pipeline/src/wtp/history.py` (the requested-turn branch of `rebuild_game`, and `Rebuilt`), `pipeline/src/wtp/cli.py` (the `history` and `expert-lines` rows)
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Consumes: Task 6a's `fits_later`, `_choose`, `HORIZON`; `_differs`.
- `Rebuilt` gains `detail: str | None = None`; Task 4's `kills` gains the evidence kills as `str(Kill)`, the same `killed:<reason>@<side><n>:<field>` format.
- **At a requested turn with more than one root,** each root is tried in root order with `fits_later(helper, game, exports_of_root, "user", n, 1 + HORIZON, lk, seed, max_steps, tap_opponent=True)`.
  - `rebuild_game` keeps, per root fingerprint, the list of previous-turn exports whose `next_position` gave that root.
  - Then `_choose`, with `aspects` = `_differs` of the two roots' views.
  - **An index:** that root's position, with `histories` 1, `differs` (of the first two roots, as today), `detail` `"later_turns"`, and the kills. 3b's `discard_unattributed` check still applies.
  - **A str:** `ambiguous_history`, with `detail` `f"later_turns:{s}"`.
- The main loop goes on exactly as before.
- The `history` rows gain `detail` and `kills`. The `expert-lines` rows take `detail`, `differs` and `kills` from the `Rebuilt` when the rebuild gives the reason. The cold-start re-check from Task 6b applies to rebuilds settled by `later_turns`: `rebuild_game` is re-run on a fresh helper.

- [ ] **Step 1: Write the failing tests:**
  - `test_later_turns_settle_ambiguous_history` (stubbed `fits_later`): two roots differing in `{counters}`, each called with its own exports and `tap_opponent=True`, results `[True, False (kill on oppo_life)]`. The position is the first root's, with detail `later_turns`.
  - `test_inconclusive_root_keeps_ambiguous_history` (Review Focus 4): `[True, why "too_large@oppo4"]` gives `ambiguous_history` with detail `later_turns:too_large@oppo4`.
  - `test_two_surviving_roots_stay_ambiguous`: detail `later_turns:several`.
  - `test_history_rows_carry_detail_and_kills`.
  - `test_real_helper_settles_an_ambiguous_history` (`WTP_FORGE=1`): `COUNTER_TARGET_GAME` with these changes:
    - user turn 4 is quiet;
    - user turn 5 is its turn 4 (the Bears attack alone; life 17);
    - opponent turn 5 is quiet, with `num_turns` 5, so the kill isn't on the last recorded turn.

    Rebuilding user turn 4 gives `reason` `None`, `detail` `later_turns`, and a Bears with `P1P1: 1`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** `rebuild_game`'s docstring gains one sentence: the evidence runs per root, outside the main loop, because each root already is a hypothesis that starts the puzzle turn.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): later turns settle ambiguous histories`

### Task 4b (amendment, user 2026-10-30): a trigger logged k times fired at least k times

**Why.** Task 8's audit turned up `450dc0f0…:4:1` turn 4. A Lakeshore Apothecary was on the battlefield, the expert cast a second one, and Bilbo's combat loot was their second draw. The log shows the Apothecary trigger twice, so the second Apothecary was on the battlefield at the loot: it was cast before combat. The distinct-text rule threw that evidence away. One firing satisfied the text, so the turn stayed `ambiguous`. Later turns then settled it the long way round, and they would have failed if the Apothecaries hadn't attacked the next turn.

**Measured (docs/pipeline-notes.md, "Trigger log counts"; first 40,000 HOB games).** For each text, the measurement counts the turns where the log shows more entries than the firings that can be seen. Enters triggers are checked against casts; "each turn" triggers against the copies on the battlefield.
- Almost every text, targeted or not, is at or below ~0.2%. "When ~ enters, put a +1/+1 counter on target creature." is 0.11%; recruit 0.08%; the Apothecary's text 0.08%.
- The one clear outlier is the only text with two targets: Iron Hills Stalwart's "attach target Equipment you control to up to one target creature you control", at 5.1%. That is not one entry per target, which would be near 100%.
- Two untargeted texts sit near 1%: Dáin's Company's "look at the top four … you may reveal" (0.97%) and Iron Hills Blacksmith's Axe (0.92%). They are accepted as risk below.

**The rule (user, 2026-10-30). It replaces "only distinct logged texts count" in the Global Constraints.**
- A logged trigger text is required as many times as it was logged.
- **Exception: a trigger with two or more targets is required once.** The test reads the whole trigger line of the owning card, not the logged text, because 17Lands may log only a comma tail, and a tail can lack the word. Concretely: the text is required once if any owner's trigger line that produces it (whole line or one of its comma tails, as `_abilities` builds them) has two or more `\btarget\b` matches.
- Each firing credits each logged text of its player that its card owns, by one, up to that text's required count. One firing of a card with two triggers still credits either text, and both. That is lenient: it can only fail to kill a wrong line.
- More firings than entries is fine: a trigger that fired need not be logged.
- Everything that matches through `fired_progress` changes together: the puzzle turn (`match_lines`), histories (`replay_turn`) and later turns (`fits_later`).

**Risk accepted. This is a measured exception to "never guess silently" and to "evidence only removes hypotheses", recorded in the Global Constraints.**
- A text logged more often than it fired kills the real line. That happens on ~0.1–0.2% of a text's turns, and on ~1% for the two texts above. On its own, that rejects by name (`trigger_unfired`).
- It can pin a wrong line only if another history or Outcome fires the trigger that many times and also fits the rest of the record.
- Under a merged graph node, a subtree's firings come from its first parent's run. They are exact for the other parent only if `View.fingerprint` captures every trigger-relevant state, such as "first time each turn" flags and delayed triggers. That exposure already existed under the set rule; counting raises it.
- Limits, documented rather than built: a copied trigger (Panharmonicon-style) credits whatever card Forge names as its source. Delayed and reflexive triggers credit the host card.
- **Safeguard:** Task 8's audit lists every kill and every pin that a count above 1 decided, with the trigger text, so the user hand-checks exactly those. The audit script finds them: a turn whose logged texts include a count of 2 or more that is required more than once.

**Files and code locations** (checked against 827c81c):
- `pipeline/src/wtp/matching.py`:
  - the `Progress` docstring, ~line 32: `trigs`/`other_trigs` become sorted multisets;
  - the `Recorded` docstring, ~line 82: `triggers` are the required texts, as a sorted multiset;
  - `logged_triggers`, ~line 240: already returns each entry, repeats included, with its `owners`;
  - `recorded_turn`'s `triggers()`, ~line 286: replace the set comprehension; texts keep their count, except multi-target ones, kept once;
  - `fired_progress`, ~line 467: credits up to the required count; replace its "Set semantics" paragraph;
  - `_failures`, ~lines 503-504: `done` takes `rec.triggers` as given, with no `set(...)`;
  - `_abilities`/`_tails`, ~lines 162-200: read for the multi-target test; a small helper that gives the whole trigger lines producing a text is fine.
- Tests:
  - `pipeline/tests/test_matching.py`: `test_one_firing_satisfies_a_text_logged_twice`, ~line 453; `test_one_firing_of_a_two_trigger_card_satisfies_either_text`, ~line 495;
  - `pipeline/tests/test_history.py`: near `test_replay_turn_reason_trigger_unfired`, ~line 370;
  - `pipeline/tests/test_forge.py`: next to `_pridemate_game`, ~line 628, and `test_real_helper_pins_by_a_logged_trigger`, ~line 647;
  - `pipeline/tests/conftest.py`: Pridemate's trigger is ability 315, ~line 522. Grave Digger (card 52, ~lines 157 and 462) has a single-target trigger and needs a `LOOKUP_ABILITIES` row. Add a TST card with a two-target trigger and its ability row. Don't reuse 311 (it rejects as `ambiguous_activation`).
- Docs: this plan's Global Constraints (the logged-trigger bullet, plus the carve-out under "Never guess silently" / "Evidence only removes hypotheses") and Review Focus 2; `docs/pipeline-notes.md`, the "Trigger log counts" bullet (it says 3c counts only distinct texts).

- [ ] **Step 1: Write the failing tests:**
  - `test_a_text_logged_twice_needs_two_firings`: Pridemate's trigger logged `315|315`. `recorded_turn(...).triggers == (GAIN, GAIN)`. One firing gives no line and a non-empty `unfired`. Two firings match, and so do three.
  - `test_a_single_target_text_logged_twice_needs_two_firings`: Grave Digger's trigger, the same three cases.
  - `test_a_two_target_text_logged_twice_is_required_once` replaces `test_one_firing_satisfies_a_text_logged_twice`: recorded once, and one firing satisfies it. Add a case where only a target-free comma tail of the two-target line is logged: still recorded once.
  - `test_one_firing_of_a_two_trigger_card_satisfies_either_text` gains a case: both Lynx texts logged once each, one firing, matches (lenient by design).
  - `test_replay_turn_counts_a_trigger` (`test_history.py`): a step-mode replay that fires a logged-twice text once ends `trigger_unfired`, and one that fires it twice fits.
  - `test_real_helper_pins_by_a_trigger_logged_twice` (`WTP_FORGE=1`), a `_pridemate_game` variant:
    - `deck_Ajani's Pridemate: "2"`, opening hand `3|3|3|3|71|71|72`;
    - turn 2: `creatures_cast="71"`, eot battlefield with `71`;
    - turn 3: the second Pridemate and Chaplain's Blessing, eot battlefield `71|71`, trigger logged `901|901`.
    - Result: `pinned`, `trigger_pruned` true, and both Pridemates end with `P1P1: 1`. With `901` logged once, the turn is `ambiguous`, because the turn-2 Pridemate fires in either order.
    - The docstring says the two simultaneous firings sit on the `trigger_order` decision's edges, and only the union over the line is checked. Nobody should "simplify" it to per-edge checks.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement,** and update the docs listed above.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): a trigger logged k times fired k times`

Then Task 8 Step 1 runs again from the new head, and Step 2 audits against that run.

### Task 8a (amendment, user 2026-10-30): at most 8 Outcomes go to later turns

**Why.** In Task 8's run, `07faa424…:5:1` turn 6 had 22 replay-mode Outcomes, one per placement of a +1/+1 counter combined with the turn's other choices. `settle_outcomes` replayed every one of them for 3 turns. That took 2,292 s, 40% of the run's compute, and all 22 were killed, so the turn was rejected anyway. The user's 3b rule ("keep up to 8 consistent histories", `MAX_HISTORIES`) already caps `rebuild_game`'s roots (`settle_roots` never sees more than 8). Here it caps the puzzle turn's Outcomes the same way.

**The rule.** If replay mode gives more than `MAX_HISTORIES` Outcome groups, `settle_outcomes` returns `("too_many_outcomes", ())` before any export or `fits_later` call. The row's detail becomes `later_turns:too_many_outcomes`. Nothing is guessed: the turn stays rejected, by name.

**Measured cost.** In Task 8's samples, every settled or pinned turn had far fewer than 8 Outcomes, so no pin changes. Projected 500-turn compute falls from ~16 h to ~10 h summed.

**Files and code locations** (checked against 009a009):
- `pipeline/src/wtp/history.py`: `MAX_HISTORIES`, ~line 180; `settle_outcomes`, ~lines 746-791. The check goes after the `mode_mismatch`, `several` (no later record) and game-over checks (~770-776), before the export loop (~777).
- `pipeline/tests/test_history.py`: the `settle` helper, ~line 1266, and its tests ~1294-1330.

- [ ] **Step 1: Write the failing test** `test_too_many_outcomes_skip_later_turns`. Monkeypatch `history.MAX_HISTORIES` to 1 and use the two-Outcome `settle` fixture. The result is `("too_many_outcomes", ())`, and `calls == []`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** `settle_outcomes`'s docstring gains one sentence: more Outcomes than `MAX_HISTORIES` reject without replaying, as `rebuild_game` caps its roots.
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): at most 8 outcomes go to later turns`

Then the controller re-runs the all-candidates sample. Every pinned row must be identical, and `07faa424` must read `later_turns:too_many_outcomes`.

### Task 8b (amendment, user 2026-10-30): offer a spell whose target makes it affordable

**Why.** Task 8's slowest turn, `07faa424…:5:1` turn 6, spent ~2,000 s in later turns, and every version died on user turn 7's `other_spells`. On that turn the opponent cast Magnificent End ({4}{W}: "This spell costs {3} less to cast if it targets a tapped creature") for 2 mana on the attacking Bilbo, Luckwearer. The helper never offered it.
- The priority filter offers a spell only if `canPay(sa)` holds (`EnumeratingController`, ~line 207). `canPay` (~lines 231 and 245) prices the spell with `ComputerUtilMana.calculateManaCost` before any target is chosen.
- Forge applies a target-conditioned reduction (`S:Mode$ ReduceCost | ValidTarget$ …`) only once targets exist. So the helper priced {4}{W} against 2 open lands.

**Measured (HOB, 2026-10-30).**
- Two HOB cards have such a cost: Magnificent End and Uneasy Partings ({3}{U}, {1} less if it targets an attacking nontoken creature).
- 3,948 of 9,018 candidate games (44%) have one in the expert's deck.
- One was cast, by either side, on 4,129 turns of those games.
- Every turn where only the reduced cost was affordable loses the real line: `no_match` on the puzzle turn, a dead history, or every version dying in later turns. It costs yield and time. A pinned turn can also have been graded against an option graph missing a legal play, so the gate re-audits those (below).
- Forge has 1,816 card scripts with `ValidTarget$`, but only 76 cost statics use it (technical plan review); other sets bring more.

**The rule** (folds in the technical and Limited plan reviews: `.superpowers/sdd/2026-10-28-plan-3c-evidence/task-8b-plan-review-{technical,limited}.md`, which carry the Forge file:line evidence).
- A play is offered if it can be paid for **some legal choice of targets**, or untargeted as today. CR 601.2c-f: targets are chosen before the total cost is locked, which is how Arena lets these spells be cast.
- **Which plays get the check.** Only a play that targets, whose untargeted `canPay` fails, and where a target-dependent cost exists. That is:
  - a static in the zones `CostAdjustment` scans (battlefield, stack, command, plus the host card) that is a `ReduceCost` with `ValidTarget$` and no `UnlessValidTarget$`, or a `RaiseCost` with `UnlessValidTarget$`;
  - or an ability-level `ReduceCost$` anywhere in the sub-ability chain.
  - A plain `RaiseCost` with `ValidTarget$` is left out: untargeted pricing already under-charges it, so the play is offered and the real cast rolls back if the chosen target can't be paid for.
- **How targets are tried.** For each targeting slot (the root and its targeting sub-abilities), try one `canTarget`-legal candidate at a time, with the same legality as `chooseTargetsFor`. Stop at the first payable one. One candidate is enough because a reduction applies when any target matches and every amount is a constant (`CostAdjustment` ~590-604). This can over-offer but never under-offer for these costs, and an over-offered play is safe (next bullet).
- **The real cast.** Once targets are chosen, payment works as today. A target that doesn't make the play affordable (an untapped creature for Magnificent End with 2 lands) makes `playChosenSpellAbility` roll back (~lines 323-332), and the graph drops that option. A priority option whose every target choice rolls back is pruned.
- **Setting and clearing.** The priority objects are the card's own and go straight into the real cast, so targets are set and cleared in a `finally`, on every slot including sub-abilities, restoring the previous state exactly.
- **Two reducers.** Setting a target can make two reducers apply, and Forge then asks `chooseSingleStaticAbility`, which throws Unsupported (`RefusingController` ~60-61). That play is rejected by name, never guessed.
- **The same check wherever a cost is priced before targets:** the priority filter (~207), `payableAlternateCost` (~242) and `getAbilityToPlay`'s `payable.removeIf` (~749, called from `chooseOptionalAdditionalCosts` before targets are set). Alternative and additional costs are chosen at CR 601.2b, before targets, so each alternative cast gets its own check. One shared target-aware `canPay` serves all three.
- **Activated abilities** go through the same filter, so the check covers them too (Type$ Ability reducers; Equip `ReduceCost$` from the target's power).
- Memoize `ManaPayments.options` by the computed cost within one check.
- It applies to both controllers' enumerated players: the expert in graph mode, and both players in replay mode.
- **Out of scope, recorded in NOTES.md (yield only):** divided and stack targets (`chooseTargetsFor` rejects them anyway); Charm and Spree modes, chosen later inside `playAbility`; X, priced at 0 as today; `COMBAT_STEPS` leaves out combat damage and end of combat, where Uneasy Partings can still be cast against attackers.

**Files and code locations** (checked against d757ac1):
- `forge-helper/src/main/java/wtp/helper/EnumeratingController.java`:
  - the priority filter, ~lines 195-215;
  - `canPay`, ~lines 225-248, and `payableAlternateCost`, ~line 242;
  - `Rollback` / `playChosenSpellAbility`, ~lines 316-345;
  - `chooseTargetsFor`, ~line 349, for how legal targets are listed (`legal`) and assigned;
  - `getAbilityToPlay`, ~lines 735-755;
  - `getCostDecisionMaker`, ~line 830, for how `CostAdjustment.adjust` is already used.
- `forge-helper/src/main/java/wtp/helper/RefusingController.java` ~60-61 (`chooseSingleStaticAbility`).
- `forge-helper/NOTES.md`: read before searching Forge source. Append findings under "Plan 3c Task 8b findings", including the measured counts: 76 cost statics in Forge use `ValidTarget$` (57 ReduceCost, 19 RaiseCost, 1 UnlessValidTarget), plus about 10 ability-level `ReduceCost$` that depend on the target.
- Helper tests: the `forge-helper/src/test/java/wtp/helper/` suite (TestNG). Python real-Forge tests: `pipeline/tests/test_forge.py` (`WTP_FORGE=1`), its `REAL_CARDS` / `REAL_ORACLE` fixtures (~line 178) and the `_quiet` game builder (~line 357, which hard-codes the opponent's lands as Mountains).

- [ ] **Step 1: Write the failing tests:**
  - **Helper (graph mode), Magnificent End:** the expert has Magnificent End.
    - Two Plains; the opponent has one tapped and one untapped creature. Magnificent End is a priority option; its targets node keeps exactly one option, the tapped creature; the untapped choice rolls back and is dropped.
    - Two Plains and only untapped creatures: not offered. Two Plains and a vigilance attacker (untapped): not offered.
    - Two Plains, and the only tapped creature has hexproof or protection from white: not offered.
    - The expert's own tapped creature counts as a target: offered.
    - One Plains: not offered. Five lands: offered, and both targets survive.
    - A priority option whose every target choice rolls back is pruned from the graph.
    - After the check, no targets remain on the card's abilities, and two builds with the same seed are byte-identical.
  - **Helper (replay mode):** the expert attacks with a creature; the opponent has Magnificent End in hand, two untapped Plains and `allow` `{"opponent": ["Magnificent End"]}`. It is not offered precombat; it is offered after attackers are declared, and the attacker dies.
  - **Uneasy Partings (replay mode, the expert attacks):** a nontoken attacker with three Islands: offered; a token attacker with three Islands: not offered; four Islands and no attacker: offered at full cost.
  - **Two reducers** on one play: rejected by name. If no cheap real-card case exists, say so in the report and NOTES.md.
  - **One activated ability** with a target-dependent reduction (a Type$ Ability reducer or Equip `ReduceCost$`), or a NOTES.md line saying why none is tested.
  - **Python (`WTP_FORGE=1`), `test_real_helper_replays_a_target_reduced_spell`:** give `_quiet` an opponent-land parameter; add Magnificent End to `REAL_CARDS` and `REAL_ORACLE`. A game where the opponent casts Magnificent End on the expert's turn against the attacker, for 2 mana. Assert that the opponent's cast matched and the attacker died, not only "not `no_match`". Confirm it fails before the fix.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`. Update forge-helper/README.md where it describes which plays are offered.
- [ ] **Step 4: Run the helper suite, the full Python suite, and the full `WTP_FORGE=1 test_forge.py`; expect PASS.**
- [ ] **Step 5: Commit** — `fix(helper): offer a spell whose target makes it affordable`

**Then (a measurement gate):**
1. The controller re-runs both 50-turn samples. The fix can change 3c's numbers: `07faa424` may now settle its counter target.
2. Task 8's audit repeats for every turn whose status, kept version (path/end/position) or `steps` changed against the cb8d91d rows, not only newly pinned or settled ones, and for every pinned turn where either side held a target-reduced spell. The user hand-checks them.
3. The roadmap's 3c row and the spec's 3c funnel are updated.
4. The roadmap's "one slow, fruitless later-turn check" item is closed or re-measured.

### Task 9 (amendment, user 2026-10-30): grade the held cards the expert kept castable

**Why.** The user clarified the goal of grading mana (2026-10-30), replacing the 2026-10-28 decision "grade the
mana left up, as colours and amount, only when the opponent's next turn proves it" (Task 6c):
- The grade is **did the expert hold this play up going into the opponent's turn**, not "did they cast it
  there". Holding {1}{W} for Magnificent End has value even if the opponent, afraid of it, never attacks.
- Costs that vary count at their real value: End held at {1}{W} for an attacker is the point of the card.
- What happens on the opponent's turn is not graded or played through. What the expert drew there is
  irrelevant (an Opt cast there counts as having been held; the card it drew does not).
- A reactive instant counts at full weight: the credit is for keeping the chance open.
- Scope: the goal is to match the expert, never to evaluate Magic in general.

Task 6c's design cannot express this: it grades a profile only when a replay of the opponent's turn kills every
other profile, so it graded nothing on HOB, and a card drawn on that turn can decide the proof (Limited final
review, Important 1). Plan reviews: `.superpowers/sdd/2026-10-28-plan-3c-evidence/task-9-plan-review-{technical,limited}.md`
(rulings R32-R35 in progress.md).

**User rulings (2026-10-30).**
- Price each play at **the cheapest it could cost on the opponent's turn**.
- A cost or casting condition the opponent's turn could make true counts as met ("if a creature died this
  turn", "only during combat", "only during an opponent's turn", a target-conditioned reduction): it is still
  held up for the option.
- Activated abilities count, including Food, Clue and similar tokens, cycling and channel from hand, and crew.
- X: held if X = 1 is affordable; the entry carries the largest affordable X.
- Convoke, improvise and delve are bounded: priced from the expert's end-of-turn creatures, artifacts and
  graveyard.

**The rule.**
- **Where.** A new `forge-helper/src/main/java/wtp/helper/HeldUp.java`, called from `Main` (~113-119) on every
  `end` reply with the expert's `EnumeratingController` (always the expert's: `TurnRunner` ~141, ~154). It reads
  the end's live game. The reply gains `held_up`: `{"plays": [...], "unpriced": [...]}`, each entry
  `{"name": <playName(sa), the face>, "ability": <the label's ability text> | null, "x": <int> | null}`, sorted
  and deduplicated; or the string `"unsupported_source"` (a `ManaPayments` `mana_source…` Unsupported, which every
  play would hit). Outside the view and the fingerprint.
- **Which plays.** The expert's cards in hand, graveyard, exile and command zone, and the permanents they control
  (as `ComputerUtilAbility.getAvailableCards` ~69-81, without any library). Their abilities from
  `c.getAllPossibleAbilities(expert, false)` (Card.java ~7376-7462; includes flashback-style alternative costs),
  minus mana abilities and land plays. For each:
  - `getRestrictions().isPlayerTurn()` ("only during your turn"): not held.
  - Sorcery speed (equip, loyalty, "activate only as a sorcery", a sorcery without a flash grant): not held.
    `sa.canPlay()` at the end point answers this correctly for instants, flash, `CastWithFlash` statics and
    activated abilities (SpellAbility.java ~2596-2624).
  - **Conditions the opponent's turn could make true count as met (R33).** `OpponentTurn$`, `ActivationPhases$`
    and the per-turn activation limit would fail at the expert's cleanup (SpellAbilityRestriction.java
    ~286-297; per-turn counts reset only after the end point, Game.java ~1226-1241). Evaluate them as met by
    removing the param (`CardTraitBase.removeParam` / `putParam`, ~103-107) in a `try`/`finally`, or by the
    equivalent for the limit. Any condition that can't be forced this way makes the play **unpriced**, never
    not held.
  - **Target legality is not checked.** A counterspell with an empty stack, or End with no creature on the
    board, can still be held.
- **Price (R33).**
  - A target-conditioned `ReduceCost` static (`ValidTarget$`, no `UnlessValidTarget$`) hosted on the play's own
    card (44 of Forge's 57): remove `ValidTarget` in a `try`/`finally`, then price with `calculateManaCost`, so
    Forge's own requirement check and `Amount$` apply. End is {1}{W}, Uneasy Partings {2}{U}.
  - One hosted elsewhere ("spells that target CARDNAME"), and ability-level `ReduceCost$`: the existing
    current-board `payableWithATarget` (its target is a permanent that exists now; the ability-level amount
    needs a target).
  - `RaiseCost` + `UnlessValidTarget$` (Mavinda only): unpriced.
  - X: `ComputerUtilMana.calculateManaCost(cost, sa, p, true, X, false)` for X = 1, 2, … while affordable.
  - Alternative costs (flashback, 601.2b) each priced; kicker unkicked; Phyrexian, `{2/W}`, snow and anything
    `ManaPayments` refuses: unpriced.
- **Affordable (R32)** iff `ManaPayments.options(expert, price, sa)` is non-empty on the live game, as
  `EnumeratingController.canPay` (~314-317), so restrictions are checked against the real spell and a mana
  creature can't pay its own `{T}` ability (`hostBusy`, ManaPayments.java ~155-161). Non-mana costs:
  `CostPayment.canPayAdditionalCosts` (summoning-sick creatures can't pay `{T}`; one that entered this turn is
  still sick on the opponent's turn).
- **Convoke, improvise, delve, crew and other tap or sacrifice costs (R35).** A pricing-mode flag on the
  controller, set in a `try`/`finally`; outside it `RefusingController` keeps throwing (~155-162), so graph runs
  and pins don't change.
  - Delve: return `min(generic, graveyard size)` graveyard cards.
  - Convoke and improvise: `HeldUp` tries subsets of the untapped creatures or artifacts (summoning-sick
    creatures may convoke), at most 6 candidates, else unpriced; each chosen card pays an unpaid coloured shard
    of its colour if there is one, else generic.
  - `ManaPayments.options` gains an excluded-cards parameter, skipped in `groups` beside `hostBusy`, so a
    creature or artifact used for convoke, improvise, crew or a tap/sacrifice cost can't also make mana. Crew and
    "tap an untapped creature you control" use the same subset search; a sacrifice cost that needs a mana source
    (a lone Treasure for "sacrifice an artifact") excludes it the same way.
  - Any `Unsupported` while pricing one play makes that play alone unpriced.
- **Python (`settle_mana`, history.py ~817-869).** Replay turn `n` and keep the ends whose Outcome is the pinned
  one (as today). Delete the `no_play` early return and the export / `fits_later` loop.
  1. Any kept end's `held_up` a string: `ungraded:<it>`. Keep `mode_mismatch`, `game_over@user{n}` and the
     replay-failure `@user{n}` details.
  2. Group the ends by `frozenset(plays)`. One group: graded, detail `determined`.
  3. Several: evidence from the opponent's next turn (`recorded_turn(game, m, lk, "oppo")`, `m` per R2). A spell
     in `other_spells` matches a held play by name; an activation in `other_activations` matches by
     `normalise(ability, card)`, as matching.py ~483-488. Only plays some group lists count. A group lacking an
     evidence play is impossible; exactly one left: `proven`. Otherwise `ungraded:several` (also with no next-turn
     record), or `ungraded:none` (pricing missed something, or mana gained on that turn).
  4. **Evidence is void (R34), `ungraded:mana_gained`,** when on that opponent turn a permanent with a mana
     ability entered under the expert's control (a Treasure made there), or any expert play that turn adds mana,
     untaps, or reduces costs (oracle text). The turn's record is unordered, so such a cast can't prove the held
     price.
  5. Evidence counts only for names held in hand or on the battlefield at the end of turn `n`; a name held only in
     the graveyard or exile gives none (a drawn hand copy could have cost less).
  6. Flash permanents give no evidence (`other_spells` is instants and sorceries only, matching.py ~340), and
     groups differing only in X can't be split: both `ungraded:several` when they disagree.
- **Verdict and rows.** `lines.py` `Verdict` (~55-60): `mana_left_up` / `mana_detail` become
  `held_up: tuple[str, ...] | None`, `held_unpriced: tuple[str, ...]` (the union over the kept ends) and
  `held_detail: str | None`. Python builds the strings: `"Opt"`, `"Stroke of Genius (X=3)"`,
  `"Gideon's Lawkeeper: <ability text>"`. cli.py: `_blank_row` ~122-123, the `settle_mana` call and its
  `helper_died` ~192-199 (leaves `held_detail` `None`, not `""`), the fresh-helper re-check ~200-204 (stays; a
  mismatch sets the row `nondeterministic`, which unpins the turn), rows ~215-216.
- **Delete the dead code.** `ManaUp.java`, `ManaUpTest`, the `mana_up` reply field and its README text have no
  reader once `settle_mana` prices from `held_up` (R32). Delete Task 6c's obsolete Python tests by name:
  `…without_a_recorded_play`, `…when_two_profiles_fit`, `…compared_whole`, `…kill_is_attributed_to_any_field`,
  `…kill_on_the_final_turn_is_not_proof`, `…too_many_sources`; keep and rename the mode_mismatch and game_over
  ones.
- **Limited final-review minor 5.** Until-end-of-turn effects end before the end point (PhaseHandler.java ~406),
  so granted haste is already gone: pin it with a test. Skip `isPlayerTurn` mana abilities in
  `ManaPayments.groups`. Write the remaining gaps in NOTES.md: `Condition$ PlayerTurn` haste and flash statics
  (Bello, Blacksmith's Talent) still apply at cleanup and over-credit; an opponent's "can't cast spells during
  your turn" static doesn't apply at cleanup.
- **Docs.** forge-helper/README.md (`end` reply), forge-helper/NOTES.md ("Plan 3c Task 9 findings"),
  docs/pipeline-notes.md, roadmap line ~62 (the 2026-10-28 decision, superseded), this plan's User decisions and
  Global Constraints.

- [ ] **Step 1: Write the failing tests** (real cards, all in Forge's cardsfolder):
  - Helper (`HeldUpTest`), the expert at the end of their turn:
    - Opt with an Island up: held; with a Forest: not. A counterspell with an empty stack: held.
    - Magnificent End over Plains + one land, no creature anywhere: held; one Plains: not.
    - Ambush Viper (flash creature): held. A sorcery: not; with Leyline of Anticipation: held.
    - Think Twice in the graveyard: 2 Islands not held (flashback {2}{U}), 3 held.
    - Sprout Swarm ({1}{G}, convoke): one Forest + one untapped creature held; a lone Llanowar Elves doesn't hold
      it (it can't make mana and convoke both); Elves + another creature does; a summoning-sick creature can
      convoke.
    - Murderous Cut (delve): Swamp + 4 graveyard cards held, 3 not.
    - Stroke of Genius: 6 Islands gives X=3; 3 Islands not held.
    - Gideon's Lawkeeper ({W},{T}: tap target creature): untapped held, tapped not, cast this turn not. A mana
      creature's own other `{T}` ability isn't paid by its own mana.
    - Tranquil Thicket cycling from hand: held. A Food's {2}, sacrifice: held with {2}, and a Treasure may pay it;
      "Sacrifice an artifact" against a lone Treasure that must also pay the mana: not held.
    - A crew ability with an untapped non-mana creature of enough power: held.
    - An "only during combat" instant and an "activate only once each turn" pump already used this turn: held.
    - Cinderhaze Wretch (`{T}`, only during your turn): not held.
    - Ancient Ziggurat + Forest: Ambush Viper held, Plummet ({1}{G}) not.
    - Gut Shot ({R/P}): unpriced.
    - Expedite on a Llanowar Elves cast this turn: the Elves adds nothing.
    - Determinism: after `held_up`, `View.of` and the fingerprint are unchanged, targets and params restored, and
      two runs byte-identical.
  - Python (`test_history.py`, stubbed replies):
    - `test_held_up_is_determined_when_every_payment_agrees`;
    - `test_held_up_is_proven_by_a_held_play_on_the_next_turn` (End);
    - `test_an_activation_is_evidence` (by normalised text);
    - `test_a_play_drawn_on_the_next_turn_is_not_evidence` (the user's Opt example: Opt alone gives `proven`);
    - `test_evidence_is_void_when_mana_was_gained` (a Treasure made that turn: `ungraded:mana_gained`);
    - `test_a_graveyard_only_name_is_not_evidence`;
    - `test_held_up_ungraded_when_groups_disagree_without_evidence`, and on X alone;
    - `test_held_up_ungraded_when_evidence_kills_every_group` (`ungraded:none`);
    - ends differing only in unpriced plays are one group; `held_unpriced` is their union;
    - the renamed mode_mismatch and game_over tests; `held_detail` is `None` on `helper_died`.
  - `test_cli.py`: rows carry `held_up`, `held_unpriced`, `held_detail`.
  - `WTP_FORGE=1`, through the fresh-helper re-check: user lands Forest, Forest, Plains, Plains; on turn 4 the
    expert casts Grizzly Bears (leaving Plains+Plains or Forest+Plains up) with Magnificent End in hand; the
    opponent never attacks: `["Magnificent End"]`, `determined`. Task 6c's Forest/Island game with the {U}
    instant cast on the opponent's turn: the instant is held, `determined` or `proven` as the payments allow.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar (`vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`).
  Memoize `options` by price string within one end.
- [ ] **Step 4: Run the helper suite, the full Python suite and `WTP_FORGE=1`; expect PASS.**
- [ ] **Step 5: Commit** — `feat: grade the held plays the expert kept castable`

**Then (a measurement gate):** both 50-turn samples. Pins must be unchanged, except a turn the fresh re-check
makes `nondeterministic` (report it). Report how many pinned turns get a graded set, how many `determined` /
`proven` / ungraded by reason, the unpriced plays by name, and the time per turn against Task 8b's (`held_up`
runs on every `end` of every replay; if it is noticeably slower, compute it only when the step request asks).
List every pinned turn with a non-empty graded set or an unpriced play for the user to hand-check.

### Task 8: The yield, the audit, and the removal-pairing gate

**Files:**
- Modify: `docs/roadmap.md` (the 3c row and outline; tick "Use later turns as evidence"), the spec (the "Left to the builder" open question on later turns, now decided; the Replay data funnel line), memory
- Data: `data/expert-lines/3c/HOB-simple.jsonl`, `data/expert-lines/3c/HOB-all.jsonl`

- [ ] **Step 1 (controller): Measure.** Run `python -m wtp expert-lines --set HOB --sample 50 --seed 1`, with and without `--simple-only`, in the background. Copy each run's rows to `data/expert-lines/3c/`.
- [ ] **Step 2: Audit (stop for the user).** List every turn newly pinned against the baselines, every turn settled (`detail` `later_turns`) and every turn with `mana_left_up` set. For each, give:
  - every kill, from `kills` and `history_kills`: its turn, reason, failed field, and that turn's logged trigger texts;
  - `trigger_pruned`, and the puzzle turn's logged trigger texts.

  The user hand-checks each with `wtp show`. Only turns the user accepts count in Step 3. A rejected one is a bug to fix before the numbers are written.
- [ ] **Step 3: Report to the user:**
  - **Both funnels next to the baselines.** Simple: 32/50 pinned. All: 16/50 pinned, with 7 `ambiguous_history`, 3 `ambiguous` and 9 `too_large`. Also Task 2's and Task 4's runs, so each step's effect shows.
  - **Where each former `ambiguous` and `ambiguous_history` turn went:** its new reason, `detail`, `differs` and kills. Say which evidence settled it: a logged trigger (no `detail`, `trigger_pruned` or a `trigger_unfired` history kill), or `later_turns`.
  - **Counter targets (the user's fallback decision).** The "before" count is the 3c rows whose `differs` includes `counters` (the baseline rows have no `differs`). Report how many of those evidence settled, and how many remain with which `detail`.
  - **Every pin lost against the baseline, explained.** It should be none.
  - **`too_many_histories` and `land_profile_payment`,** before Task 2, after Task 2, and now.
  - **The mana left up:** how many pinned turns are graded (`proven`), and how many are ungraded by `mana_detail`.
  - **Seconds per turn next to the baseline,** the extra time in `fits_later`, `settle_mana` and the fresh-helper re-checks, and the projected 500-turn time.
  - **Removal pairing (decision gate).** For each turn still `ambiguous` or `ambiguous_history`, look at it (`wtp show`) and say whether the open choice is which removal spell hit which creature, with the deaths recorded. Build the pairing only if this count makes it worth it. 3c builds nothing for it, and the user decides between a follow-up task and leaving it on the roadmap.
- [ ] **Step 4: Write the numbers** into the roadmap's 3c row and the spec's Replay data line.
  - Record the user's decisions on removal pairing and the counter-target fallback.
  - The roadmap item on payment grading says that 3c grades only the proven mana left up (`mana_left_up`), never payment, and that plan 4 shows the rest as ungraded.
  - Update the project memory.
  - Commit — `docs: plan 3c yield on HOB`
