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
- **Mana held up is a real choice.** Holding up instants is common and important. So ends never merge over which of the active player's lands are left untapped. Treating such kills as inconclusive, or picking a representative payment, are both rejected.
- **Grading mana:**
  - On the puzzle turn, payment is never graded: neither which lands paid, nor any colour used mid-turn.
  - The only mana ever graded is what the expert left up at the end of the puzzle turn, as colours and amount, never land identity.
  - It is graded only when the opponent's next turn proves it (Task 6c).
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
- **Evidence only removes hypotheses.** In `fits_later`, a hypothesis is killed only by `KILLS` = `no_match`, `trigger_unfired`, `library_mismatch` or `reveal_mismatch`, and only if all three of these hold:
  - **(a)** Each kill's failed record field is one that the way the killed hypothesis differs from the survivor can change (`_RELEVANT`, Task 6a).
  - **(b)** A `library_mismatch` or `reveal_mismatch` kill reproduces with seed `seed + 1`.
  - **(c)** A kill on the game's last recorded turn counts only if the survivor's matched end on that turn is game over. A concession can cut that turn's record short.

  Any other failure, or a kill failing (a)-(c), leaves the turn rejected with the cause named in `detail`.
- **Logged triggers:** a logged trigger means a trigger fired. A trigger that fired need not be logged.
  - Only distinct logged texts count, never how many times each was logged.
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
   - One firing satisfies a distinct logged text, so duplicate logging never kills the real line.
   - A card that fired once satisfies a logged text of either of its triggers.
   - A logged text that only sits *inside* the firing card's trigger text is not satisfied.
   - Owner: Task 4 (`test_one_firing_satisfies_a_text_logged_twice`, `test_one_firing_of_a_two_trigger_card_satisfies_either_text`, `test_a_firing_whose_trigger_contains_the_logged_text_does_not_satisfy_it`).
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
  - `pipeline/src/wtp/history.py` (root merging in `rebuild_game`, `no_mana` on `step`/`export`).
- Test: `forge-helper/src/test/java/wtp/helper/ReplayTest.java`, `ExportTest.java`, `pipeline/tests/test_history.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`).
  - Add Island to `REAL_CARDS` and `REAL_ORACLE`, plus a {U} instant with a creature target and no draw, such as Shore Up; confirm Forge has it with `check_cards`.
  - `_quiet` gains `expert_lands: str | None = None`: the expert's end-of-turn lands as an ID list, overriding `forests` × `land`.

**Interfaces:**
- **`merge_key`** (end replies, and now every `step` decision reply too): the fingerprint with `tapped` cleared only on the non-active player's lands that will untap at that player's next untap step.
  - The active player's lands keep `tapped`. `View.canon` already replaces IDs with descriptions and sorts each zone, so the key holds the active lands as a multiset. Tapping Forest A or Forest B gives one key. Write that in the Javadoc; no new code does it.
  - **A non-active land keeps `tapped`** when any of these holds:
    - `!c.canUntap(c.getController(), true)`, which covers exert, the "doesn't untap during your next untap step" keyword and Untap replacement effects (Card.java:4694; Untap.java:118);
    - it has a `STUN` counter;
    - its controller has an `UntapAdjust` or `OnlyUntapChosen` keyword (Untap.java:102-112).

    Keeping the tap only costs histories.
- **`export_unsupported:next_untap`:** refused unconditionally for any battlefield card with the keyword "This card doesn't untap during your next untap step." or `isExertedBy(any player)`. Forge's GameState saves neither.
- **Root merging, which bounds the growth.**
  - At the start of turn `(side, n)`, the player who was active last turn is the non-active one. If their `allow` list for this turn is empty, `rebuild_game` merges roots by the root reply's `merge_key` instead of its `fingerprint`, and replays that turn with `no_mana: <that player>`.
  - Otherwise roots merge by `fingerprint`, as today.
- **`no_mana: "expert"|"opponent"`** is an optional field of `step` and `export`. In replay mode, a mana payment by that player rejects the run as `land_profile_payment` (`EnumeratingController.payManaCost`). Examples: a ward tax, an "unless you pay", an attack tax.
  - In `rebuild_game` it is a fatal reason, `unsupported:land_profile_payment@<side><n>`, by name.
  - The `history.py` docstring says why: the merged histories differ only in the mana that payment would use.
- **Unchanged:**
  - the puzzle turn's start (UNTAP roots, with `_lands_tapped` on the opponent);
  - the puzzle turn's graph: its nodes were always fingerprinted with every tap, and `merge_key` only drives replay.
- **The puzzle turn's Outcome still ignores which lands paid.** The record can't tell payments apart on the puzzle turn itself, and the user ruled payment ungraded. The mana left up is graded only by Task 6c.

- [ ] **Step 1: Write the failing tests:**
  - `ReplayTest.mergeKeyOneForTwoForestsEitherWay`: the expert has two Forests and casts a {G} spell. Both ends share one `merge_key`.
  - `ReplayTest.mergeKeyKeepsTheActiveSidesLandProfile`: Forest, Forest and Island. Grizzly Bears paid with Forest+Forest or with Forest+Island gives two `merge_key`s.
  - `ReplayTest.mergeKeyIgnoresNonActiveLandTaps`: on the opponent's turn, the expert casts a {1} instant with a Forest or the Island. One `merge_key`.
  - `ReplayTest.mergeKeyKeepsALandThatWontUntap`: as above, but the expert's Island has a `STUN` counter. Two `merge_key`s.
  - `ReplayTest.decisionRepliesCarryMergeKey`.
  - `ReplayTest.noManaRejectsAPayment`: `no_mana` `"expert"`, and the expert casts a spell. The run is `rejected` with reason `land_profile_payment`.
  - `ExportTest.nextUntapKeywordIsRefused` and `ExportTest.exertedIsRefused`: `export_unsupported:next_untap`.
  - `test_roots_merge_over_land_taps_when_the_player_has_no_plays` (`test_history.py`'s `Forge` fake; Python decides the key, so the fake can fail it): two roots with different `fingerprint`s and one `merge_key`.
    - With an empty `allow` list for the merged player: 1 history, replayed with `no_mana`.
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
  - **A declined "may" trigger has fired.** Where Forge asks `confirmTrigger` before the trigger goes on the stack, the controller records the firing there, whatever the answer. The stack event then doesn't record it a second time (the same `WrappedAbility`).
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
  - `Rebuilt` gains `kills: tuple[str, ...] = ()`: `"killed:<reason>@<side><n>:<field>"` for each history killed by a kill reason while another history survived that turn. `field` is the record field that failed (`"triggers"` for `trigger_unfired`; from Task 6a on, `TurnReplay.failed`), or `-` when unknown.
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

### Task 6a: `fits_later`, kills and how they count

**Files:**
- Modify: `pipeline/src/wtp/history.py`, `pipeline/src/wtp/replay.py` (`next_turn`), `forge-helper/src/main/java/wtp/helper/Main.java` (`game_over` on `end`), `forge-helper/README.md`
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_replay.py`, `forge-helper/src/test/java/wtp/helper/MainTest.java`

**Interfaces:**
- Consumes: Task 4's `trigger_unfired`; Task 2's root merging and `no_mana`.
- `replay.next_turn(meta: GameMeta, side: Side, n: int) -> tuple[Side, int]`: the inverse of `previous_turn`.
- The `step` `end` reply gains `"game_over": bool` (Forge's `game.isGameOver()`).
- **`TurnReplay`:**
  - `ends` becomes `tuple[tuple[str, tuple[int, ...], dict], ...]`: `(merge_key, path, end reply)`.
  - It gains `failed: str | None`: for a kill reason, the record field that failed.
  - **How `failed` is chosen:** the latest field, in `FIELDS` order, among every failure the walk saw: pruned options at their list, attack or block field, and each `end` reply at its first failing field. Ends with no failure count as none. `"triggers"` is set for `trigger_unfired`.
  - `FIELDS = ("lands", "creatures", "noncreatures", "spells", "other_spells", "activations", "other_activations", "attackers", "blocks", "triggers", "user_hand", "user_battlefield", "oppo_battlefield", "user_life", "oppo_life", "oppo_hand_count")`.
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
  - `over: bool`: the fitting end on the game's last recorded turn is game over.
- **`fits_later`:**

  ```
  fits_later(helper, game, starts: list[dict], side, n, turns: int, lk, seed, max_steps) -> Fit
  ```

  - `starts` are one hypothesis's positions at the start of turn `(side, n)`. Each turn they are rooted, merged (Task 2's rule) and played with `play_turn`, then `next_position`'d into the next turn. It replays `turns` turns.
  - It stops with `fits=True` after the last turn, or before any export when the next turn has no record.
  - Over `MAX_HISTORIES` gives `why="too_many_histories@<side><n>"`. Any fatal reason or non-kill `next_position` string gives `why="<reason>@<side><n>"`.
  - **The second seed (Global Constraints (b)):** when the result is `False` and any kill is `library_mismatch` or `reveal_mismatch`, it re-runs once with `seed + 1`. Unless that also gives `False`, the result is `why="seed_dependent@<side><n>"`.
- **`_RELEVANT: dict[str, frozenset[str]]`:** the record fields a kill may fail on, by how the hypotheses differ.
  - `counters`, `power`, `attachments`, `tapped`: the fields from `attackers` through `triggers`, plus `user_battlefield`, `oppo_battlefield`, `user_life`, `oppo_life`. These are life and damage, deaths, and that creature's own board state.
  - `mana`: `other_spells`, `other_activations` (the play that needed the mana).
  - `graveyard`, `exile`: the five cast and land lists, `user_hand`, `user_battlefield`, `oppo_battlefield`, `library`.
  - `other`: none.
- **`_choose`:**

  ```
  _choose(fits: list[Fit], aspect: Callable[[int, int], str]) -> int | str
  ```

  - It returns the index of the one hypothesis that fits, or a detail.
  - **The detail, in order:**
    1. the first `why`;
    2. `"none"` with no survivor; `"several"` with more than one;
    3. `"unattributed:<kill>"` for a kill whose `field` isn't in `_RELEVANT[aspect(killed, survivor)]`;
    4. `"final_turn@<side><n>"` for a `final` kill when the survivor's `over` is false.
  - The docstring says why the pin needs every other hypothesis killed, each by a field its difference can change: "fits" is only the record agreeing, not proof of the line.

- [ ] **Step 1: Write the failing tests:**
  - `test_next_turn_inverts_previous_turn` (on the play and on the draw).
  - `MainTest.endReplyHasGameOver`.
  - `test_failed_names_the_latest_failing_field`: one end differs in `oppo_life`, and another was pruned at `attackers`. `failed` is `"oppo_life"`.
  - `fits_later`, using `test_history.py`'s `Forge` fake:
    - `test_fits_later_true_when_the_last_turn_has_an_end`;
    - `test_fits_later_kills_carry_turn_reason_and_field`: `kills` is `(Kill("no_match", "oppo", 4, "other_spells", False),)`;
    - `test_fits_later_names_a_failure` (`too_large`, `unsupported:x`, `too_many_histories`);
    - `test_fits_later_stops_at_a_missing_record` (Review Focus 3): `True`, and no export is requested;
    - `test_library_kill_must_reproduce_under_a_second_seed` (Review Focus 4): the fake gives `library_mismatch` only for seed 1, so the result has `why` `"seed_dependent@oppo4"`. When it gives it for both seeds, the result is `False`.
  - `_choose`:
    - `test_choose_picks_the_one_survivor` (aspect `counters`, kill field `oppo_life`);
    - `test_choose_rejects_an_unattributed_kill` (Review Focus 4): aspect `counters`, kill field `user_hand`, gives `"unattributed:killed:no_match@user4:user_hand"`;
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
- `matching.outcome_differs(a: Outcome, b: Outcome) -> str`: the first of `"counters"`, `"attachments"`, `"tapped"` and `"power"` in which the two Outcomes' permanents differ, compared per side as sorted `(name, field)` pairs; `"other"` otherwise.
- **`settle_outcomes`:**

  ```
  settle_outcomes(helper, game, n: int, position: dict, outcomes: frozenset[Outcome], lk, seed, max_steps)
      -> tuple[Outcome | str, tuple[str, ...]]
  ```

  It returns the settled Outcome or a detail, plus the `str(kill)` of every kill.
  1. Replay user turn `n` from `position` in replay mode. A non-`None` reason gives `f"{reason}@user{n}"`.
  2. Group the ends by `outcome(view, lk)`. If the groups don't include all of `outcomes`, the detail is `"mode_mismatch"`.
  3. If `next_turn` has no record, the detail is `"several"`.
  4. Each group, in first-found order: export its ends, `next_position` them, and run `fits_later(..., turns=HORIZON)`.
  5. Then `_choose`, with `aspect = outcome_differs` of the two groups' Outcomes. The chosen Outcome must be in `outcomes`; a survivor outside them gives `"several"`.
- **`expert_line`** gains `settle: Callable[[frozenset[Outcome]], tuple[Outcome | str, tuple[str, ...]]] | None = None`.
- **`Verdict`** gains `detail: str | None = None`, `differs: str | None = None` and `kills: tuple[str, ...] = ()`.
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
  - user turn 4: the Bears attack alone, unblocked, and `eot_oppo_life` is 17.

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
    - `test_settled_ambiguity_is_pinned_with_detail`: `pinned`, detail `later_turns`, the settled Outcome, `differs` `counters`, and the kills;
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
- Modify: `forge-helper/src/main/java/wtp/helper/View.java` and `Main.java` (`mana_up` on `end`), `forge-helper/README.md`, `pipeline/src/wtp/history.py` (`settle_mana`), `pipeline/src/wtp/lines.py` (`Verdict`), `pipeline/src/wtp/cli.py`
- Test: `forge-helper/src/test/java/wtp/helper/ReplayTest.java`, `pipeline/tests/test_history.py`, `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Consumes: Task 6a's `fits_later` and `_choose`; Task 6b's settled pins.
- **`mana_up` on the `step` `end` reply:** `{"expert":[...],"opponent":[...]}`. It has one entry per mana that player's untapped permanents can make on the next turn, through a mana ability whose cost is at most `{T}` and/or sacrificing itself. Summoning-sick creatures are excluded.
  - Each entry is the sorted colours that mana could be, from `WUBRGC`: a Forest is `"G"`, a dual land `"GU"`, a Treasure `"BGRUW"`. The list is sorted.
  - It is a multiset of colours and amount, never land identity. It is not part of the fingerprint.
- **`settle_mana`:**

  ```
  settle_mana(helper, game, n: int, position: dict, pinned: Outcome, lk, seed, max_steps)
      -> tuple[tuple[str, ...] | None, str]
  ```

  It returns the graded profile or `None`, and a detail.
  1. If the opponent's next turn records no expert play (empty `other_spells` and `other_activations` in `recorded_turn(game, m, lk, "oppo")`), return `(None, "ungraded:no_play")`.
  2. Replay user turn `n` in replay mode. Keep the ends whose `outcome` is `pinned`, and group them by `mana_up["expert"]`.
  3. Each group: export, `next_position`, and `fits_later(..., turns=1)`, the opponent's next turn only.
  4. `_choose` with aspect `"mana"` (Global Constraints (a)-(c)). The one surviving profile gives `(profile, "proven")`. Otherwise `(None, f"ungraded:{detail}")`, as does a failure in step 2.

  A single group that fits is proven: the record agrees with the only mana the expert could have left up.
- **`Verdict`** gains `mana_left_up: tuple[str, ...] | None = None` (`None` means ungraded) and `mana_detail: str | None = None`.
  - `cli._expert_turn` runs `settle_mana` on every pinned verdict. On a pin whose `mana_left_up` is set, it re-runs on a fresh helper, as Task 6b's check does.
  - Rows gain `mana_left_up` (a list, or `null`) and `mana_detail`. Plan 4 grades only what `mana_left_up` names, and treats every payment as ungraded.

- [ ] **Step 1: Write the failing tests:**
  - `ReplayTest.endReplyHasManaUp`: untapped Forest and Island, a sick Llanowar Elves, and a Treasure give `expert` `["BGRUW", "G", "U"]`.
  - `test_mana_left_up_is_graded_when_the_next_turn_proves_it` (stubbed `fits_later`): profiles `("G","U")` (Forest and Island up) and `("G","G")` (Forest and Forest up). The opponent's next turn records the expert's blue instant, and only `("G","U")` fits. The result is `(("G","U"), "proven")`.
  - `test_mana_left_up_ungraded_without_a_recorded_play`: `(None, "ungraded:no_play")`, and no replay is requested.
  - `test_mana_left_up_ungraded_when_two_profiles_fit`: `(None, "ungraded:several")`.
  - `test_mana_kill_on_an_unrelated_field_is_not_proof`: the `("G","G")` group's kill field is `oppo_life`. The result is `(None, "ungraded:unattributed:…")`.
  - `test_rows_carry_mana_left_up` (`test_cli.py`).
  - `test_real_helper_grades_the_mana_left_up` (`WTP_FORGE=1`), on the play:
    - user turns 1-4: Forest, Forest, Forest, Island; on turn 4 the expert casts Grizzly Bears, leaving Forest+Island or Forest+Forest up;
    - opponent turn 4: the expert casts the {U} instant on the Bears;
    - user turn 4's row has `mana_left_up` `["G", "U"]` and `mana_detail` `proven`.

    The same game without the instant gives `null` and `ungraded:no_play`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Rebuild the jar. `settle_mana`'s docstring states the user's rule: payment is never graded; only the mana left up, and only when the next turn proves it.
- [ ] **Step 4: Run the whole helper suite, the full Python suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): grade the mana left up only where the next turn proves it`

### Task 7: Later turns settle `ambiguous_history`

**Judgement: it is cheap.** At the requested turn, each root is one hypothesis that already starts the puzzle turn, so `fits_later(helper, game, [root], "user", n, 1 + HORIZON, ...)` decides it. No lineage tracking through `rebuild_game`'s main loop is needed. The cost is up to 8 roots × 3 replayed turns, paid only where the turn would otherwise be rejected.

**Files:**
- Modify: `pipeline/src/wtp/history.py` (the requested-turn branch of `rebuild_game`, and `Rebuilt`), `pipeline/src/wtp/cli.py` (the `history` and `expert-lines` rows)
- Test: `pipeline/tests/test_history.py`, `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (`WTP_FORGE=1`)

**Interfaces:**
- Consumes: Task 6a's `fits_later`, `_choose`, `HORIZON`; `_differs`.
- `Rebuilt` gains `detail: str | None = None`; Task 4's `kills` gains the evidence kills as `str(Kill)`, the same `killed:<reason>@<side><n>:<field>` format.
- **At a requested turn with more than one root,** each root `p` (after `_lands_tapped`) is tried with `fits_later(helper, game, [p], "user", n, 1 + HORIZON, lk, seed, max_steps)`, in root order. Then `_choose`, with `aspect` = `_differs` of the two roots' views.
  - **An index:** that root's position, with `histories` 1, `differs` (of the first two roots, as today), `detail` `"later_turns"`, and the kills. 3b's `discard_unattributed` check still applies.
  - **A str:** `ambiguous_history`, with `detail` `f"later_turns:{s}"`.
- The main loop goes on exactly as before.
- The `history` rows gain `detail` and `kills`. The `expert-lines` rows take `detail`, `differs` and `kills` from the `Rebuilt` when the rebuild gives the reason. The cold-start re-check from Task 6b applies to rebuilds settled by `later_turns`: `rebuild_game` is re-run on a fresh helper.

- [ ] **Step 1: Write the failing tests:**
  - `test_later_turns_settle_ambiguous_history` (stubbed `fits_later`): two roots differing in `counters`, results `[True, False (kill on oppo_life)]`. The position is the first root's, with detail `later_turns`.
  - `test_inconclusive_root_keeps_ambiguous_history` (Review Focus 4): `[True, why "too_large@oppo4"]` gives `ambiguous_history` with detail `later_turns:too_large@oppo4`.
  - `test_two_surviving_roots_stay_ambiguous`: detail `later_turns:several`.
  - `test_history_rows_carry_detail_and_kills`.
  - `test_real_helper_settles_an_ambiguous_history` (`WTP_FORGE=1`): `COUNTER_TARGET_GAME` with user turn 4 quiet, and user turn 5 as its turn 4 (the Bears attack alone; life 17). Rebuilding user turn 4 gives `reason` `None`, `detail` `later_turns`, and a Bears with `P1P1: 1`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** `rebuild_game`'s docstring gains one sentence: the evidence runs per root, outside the main loop, because each root already is a hypothesis that starts the puzzle turn.
- [ ] **Step 4: Run the full suite and the `WTP_FORGE=1` tests; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): later turns settle ambiguous histories`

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
  - **Counter targets (the user's fallback decision).** The "before" count is the 3c rows whose `differs` is `counters` (the baseline rows have no `differs`). Report how many of those evidence settled, and how many remain with which `detail`.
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
