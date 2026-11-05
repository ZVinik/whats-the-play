# Plan 4b-2: Step-by-step play — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything that happens inside one click (a spell resolving, its triggers, an opponent's choice, a whole combat) plays on the board one step at a time, at a watchable pace. It stops at every phase change and combat step. "What happened" lists the steps in event order, including the triggers before the first decision. Cards move between steps.

**Architecture:**
- **Helper:** on request, each graph option gets `steps`: one board view per event in the run after the option's choice (a cast, a trigger, a resolution, deaths, a combat step, a phase). The graph gets `root_start` and `root_steps` for the run up to the first decision. Steps are evidence, like `fired`: they never touch the view, `fingerprint`, `merge_key` or which nodes exist.
- **Pipeline:** only `wtp puzzles` asks for steps, so `expert-lines` and every measurement stay as they are. The puzzle file stores each step as a difference from the board before it. The format goes to 2.
- **Site:** a pure module turns a walk into *frames* (one board per step, then the node). The board plays new frames on a timer, pausing before each phase or combat step and at the node. The log is built from the same frames. Motion is FLIP between consecutive frames.

**Tech Stack:** Java 21 + Forge 2.0.15 (helper, TestNG); Python 3 (pipeline, pytest); Svelte 5 + TypeScript (site, vitest + jsdom).

**Spec:** [docs/superpowers/specs/2026-11-04-plan-4b-part-1-design.md](../specs/2026-11-04-plan-4b-part-1-design.md): Goals 2–4, Anti-goals, Constraints, section "4b-2", and "Claude's calls" (read all of them first). Project spec: Board and interaction, in [the design](../specs/2026-10-23-whats-the-play-design.md).

**Plan reviews (2026-11-05), both "ready after fixes", all folded in:**
- **Technical:** 4 blockers.
  - No Forge event marks the point after combat damage and its state-based actions, so the plan now spells out a mark-and-flush hook.
  - An UNTAP load's view at load is the previous turn's cleanup.
  - Two helper tests couldn't pass as written.
  - The Continue button sat inside the inert board.
- **Limited:** 3 blockers.
  - A log test's order was wrong: life is gained as the spell resolves, before the trigger.
  - Nothing told a cast from an activation.
  - A countered spell would read "resolves". A spell with no legal target doesn't resolve, and is not "countered" (CR 608.2b).
- **User's rulings (2026-11-05):**
  - Combat damage and its deaths are one step.
  - There is no separate pause at end of combat.
  - Pause after an opponent's targeted play.
  - Skip a mid-run pause where nothing but the phase changed; always stop where the player can act.
  - Label the opponent's choices Forge's AI made as simulated only once the player's line has left the expert's. On the expert's line, the end-board match already rules out an AI choice that contradicts the record. Like simulated blocks.

## Global Constraints

- **CLAUDE.md:**
  - Tests first, with small synthetic fixtures (set code `TST`); tests never read `data/`.
  - No set code in source. Anything random takes an explicit seed.
  - Comments explain why, never restate the code.
  - No new dependency: animation is the Web Animations API and FLIP, as 4a's cast slide.
  - The helper stays GPL-3.0 and offline.
- **Site:**
  - Renders puzzle content as text only (no `innerHTML`, `{@html}` or similar).
  - Images only from `cards.scryfall.io` and `backs.scryfall.io`.
  - The CSP (`site/vite.config.ts`, `style-src 'self'`) holds: style through CSSOM (`el.style`, Svelte's `style:`) and `el.animate`, never a `style` attribute in markup or an injected `<style>`.
- **Line endings:** LF. Python writes with `write_bytes` or `newline="\n"`; `cli._write_lf` does it for JSON.
- **Full samples only at gates** (docs/workflow.md). No task here may change any `expert-lines` row: steps are off unless asked for.
- **Models:** implementers and per-task reviewers run on Sonnet; plan reviews, the Limited review and the final review on Opus.
- **Helper briefs:** read [forge-helper/NOTES.md](../../../forge-helper/NOTES.md) before searching Forge source. Before reporting, append findings under "Plan 4b-2 Task N findings".
- **UI briefs:** visual reference [docs/mockups/arena/](../../mockups/arena/) (the Arena look) and the brainstorm prototype `.superpowers/brainstorm/` (pacing). The implementer and the controller look at headless-Edge screenshots of real puzzles before the user does (docs/workflow.md, Habits).
- **Step kinds** (data names; the site's log text in the last column):

  | `kind` | When | Extra fields | Log line |
  |---|---|---|---|
  | `cast` | A spell or activated ability is put on the stack (not a trigger) | `player`, `card` (host ID), `ability: true` for an activated ability | "You cast Shock on Grizzly Bears" / "The opponent casts …"; an ability: "You activate X's ability" |
  | `trigger` | A trigger is put on the stack | `fired` (the firing, as in `fired`), `card` (host ID) | `firingText(fired)`, as 4a |
  | `resolve` | A stack object has left the stack: resolved, countered, or not resolved because every target is illegal (CR 608.2b; not "countered") | `card` (host ID); `ability: true` / `trigger: true` for those; `countered: true` when a spell or effect countered it; `fizzled: true` only when every target was illegal | "Shock resolves", "X's ability resolves", "X's trigger resolves"; "Shock is countered"; "Shock doesn't resolve (no legal target)" |
  | `deaths` | A state-based-action check outside combat damage moved cards off the battlefield (a -2/-2 resolving) | `cards` (their IDs) | none of its own: the notes say "X died" (a non-creature: "went to the graveyard", as `events.ts` already says) |
  | `attackers` | Attackers are declared. "No attack" gives no step (Forge fires the event with an empty map, PhaseHandler ~line 625) | | the attack lines, as 4a ("X attacks") |
  | `blockers` | Blocks are declared, including Forge's declaration when nothing can block (`GameEventBlockersDeclared` fires either way, PhaseHandler ~line 736) | | "X blocked by Y" / "X unblocked", then the simulated-blocks label when it applies |
  | `damage` | Combat damage has been dealt *and* state-based actions have run until nothing changes (a lord dying, then what it pumped): no player can act in between (user, 2026-11-05), so a creature with lethal damage is never shown alive. A damage step that dealt no damage (a first striker killed its only blocker) gives no step | `first_strike: true` for the first-strike step; `cards`, the IDs that left the battlefield | "First-strike damage" / "Combat damage"; the notes say who died |
  | `combat_end` | End of combat. Not a boundary: the board after damage is the "after combat" view (4b-1's `after_damage` slot covers the damage step and end of combat alike), so one pause after damage serves both (user, 2026-11-05) | | "End of combat" |
  | `phase` | Any other phase or step begins: `UPKEEP`, `DRAW`, `MAIN1`, `COMBAT_BEGIN`, `MAIN2`, `END_OF_TURN`, `CLEANUP`. `GameEventTurnPhase` fires for every step, skipped combat steps included (PhaseHandler ~lines 216–237): combat-step phase events never give a step. `UNTAP` gives none either: it is `root_start` | `phase` | the phase name, from `STEPS` column 2 in `site/src/lib/text.ts` (~line 144) |

  Each step also has `view`, the board just after the event (helper), or `diff` (puzzle file). Each step's log line is followed by its notes: `events.steps(before, after)` between that step's board and the one before it.
- **Boundary kinds:** `phase`, `attackers`, `blockers`, `damage`.
- **Where play pauses:**
  - **Before each boundary step,** except the first frame of a run.
  - **After an opponent's play that targets:** an opponent `cast`, or an opponent `trigger` whose stack item has targets. The player sees what the opponent chose, with its arrow, before it resolves (user, 2026-11-05).
  - **At the node the run reaches, always.** That is wherever the player can act (user, 2026-11-05).
  - **A mid-run pause is skipped** when the board is unchanged since the last stop apart from `phase`. A mid-run pause is never a point where the player can act: a priority window where only passing is possible is no node.
- **Forge's AI's choices are labelled as simulated off the expert's line** (user, 2026-11-05). The helper replaces only the opponent's block declaration, and only where a block override applies. Every other opponent choice is made by Forge's AI (`Combat.Opponent extends PlayerControllerAi`): a target, a sacrifice, a discard, a mode. The record doesn't name those choices, even on the expert's line. A step in which the AI chose one gets `ai_chose: true`. When the edge it belongs to is off the expert's line, its log line ends " (simulated by Forge's AI)". Off the line means the walk's path up to and including that edge is not a prefix of `expert_path`. On the expert's line the label is left off: a pinned line reaches the recorded end board, so an AI choice that contradicts the record can't be on it. Simulated blocks keep their own label.
- **Speeds** (Claude's call, design): Slow 1.6 s, Normal 1.0 s, Fast 0.5 s per step. Normal is the default. The setting is held for the session only, with no storage.
- **Size limit:** stop and revisit if the largest puzzle passes 300 KB gzipped (design).

## Claude's calls in this plan (check these)

- **Steps are opt-in per request** (`"steps": true`). Only `wtp puzzles` asks for them.
  - **Why:** `expert-lines` builds graphs thousands of times, and a view per event would slow every measurement and grow every graph for nothing it uses.
  - **It also makes the gate's equality check direct:** the same graph with and without steps, minus the step fields.
- **Only the last segment is recorded.** Each run replays its path from the root, so a recorder that took views across the whole run would pay for every earlier edge again. Steps are taken only once the run has consumed its whole prefix.
- **The final frame is the node itself**, not a step. A merged node's view may come from another run, with other IDs.
  - **Motion into the final frame:** pairs cards by description (`events.entries`), never by ID. Every other frame pairs by ID.
  - **Interaction:** the node's own state is what the board shows once the run ends, so clicks always use the node's IDs.
- **Root steps play like any run** when the puzzle opens: from `root_start`, pausing at each phase (an `UNTAP` load stops at upkeep, draw, main 1). The design's stops "hold even when the player can't do anything there".
- **Lock in during a run** finishes the run first (as Skip), then locks.
- **Stack items have no IDs** in the view, and adding one would change every fingerprint. So a card going onto or off the stack is paired by name, as 4a's `land()` does.

## Review Focus

1. **A step view must not leak hidden cards.** A step taken while a card is revealed or drawn must not leak the expert's unrevealed library or the opponent's hidden cards into the file. Every step is trimmed as `_trim_view(view, set())` trims a node: the library becomes a count, and `abilities` are dropped where `cards` has the name. Task 2: `test_step_views_are_trimmed`, `test_hidden_cards_stay_hidden_in_steps`.
2. **A merged child with other IDs must not send a card across the board.** If the last step's ID 12 is a Bear and the child's ID 12 is a Forest, pairing by ID flies the Bear to the Forest. Task 5: `final frame pairs by description`.
3. **Undo, Reset or Lock in mid-run.** None may leave a timer advancing a run the walk has left. While a frame other than the node is shown, a click on the board must never choose an option of the child. Task 4: `undo mid-run cancels the timer`, `the board is inert mid-run`.
4. **An edge with no steps** (a target choice, a payment) plays no frames and still logs its notes. A format-1 file shows "unsupported puzzle format", never a blank page. Task 3: `an edge without steps gives one frame`, `format 1 is refused`.
5. **Fast speed shorter than an animation, or reduced motion.**
   - At Fast (0.5 s), a slide from the previous step must be finished or cancelled before the next starts, and no ghost card stays behind.
   - With `prefers-reduced-motion`, steps still play at the chosen pace, without slides.
   - Task 5: `a new frame finishes the last frame's animations`, `reduced motion plays without slides`.

---

### Task 0: Baseline (controller, before any code)

- [ ] Copy today's 43 puzzles (`site/public/puzzles/*.json`, gitignored) to the scratch folder as the baseline. Record each file's gzipped size, and the largest and median.
- [ ] Time `python -m wtp puzzles --set HOB --held-up` on the current jar (wall clock) for the gate's comparison.

### Task 1: The helper records steps

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/TurnRunner.java`:
  - a new nested recorder `StepLog`, beside `Firings` (~lines 72–171);
  - `AtChoice` and `AtEnd` (~lines 41–56) gain `JsonArray steps`;
  - `run`/`drive` (~lines 198–248) take `boolean recordSteps`;
  - the end and choice returns in `steps(...)` (~lines 250–293) pass the log's steps.
  - **Name clash:** `TurnRunner` already has a private method `steps`; the new class is `StepLog`.
- Modify: `forge-helper/src/main/java/wtp/helper/GraphBuilder.java`:
  - `build` (~line 59): an overload with `boolean steps`; the 4-argument form passes `false`.
  - `visit` (~line 129) keeps the run's steps like `fired`. The option assembly (~lines 81–94) adds `"steps"` when recording.
  - The reply (~lines 100–111) adds `root_start` and `root_steps` when recording.
- Modify: `forge-helper/src/main/java/wtp/helper/Main.java`, the `graph` handler (~lines 75–86): a boolean `steps` field, default false; a non-boolean is a `BadRequest`.
- Modify: `forge-helper/src/main/java/wtp/helper/Combat.java`, only if the blockers step needs the same skipped-declaration hook `Firings.declared` uses (`Opponent.unblockable`, and the event subscription ~line 217).
- Modify: `forge-helper/README.md`: a "Steps" section after "Firings" (~line 165).
- Test: a new `forge-helper/src/test/java/wtp/helper/StepsTest.java`. Use `GraphTest.build`, `nodes`, `option` and `firedAlong` (GraphTest ~lines 20–45, 511–520) and `RunnerTest.id`.

**Read first:** NOTES.md ("Where things are", and every 3c Task 4 and 4a Task 2a finding). README "Graph", "Firings" and "Block overrides". `TurnRunner.java` whole (317 lines). `GraphBuilder.java` whole (161 lines). Forge: `zone/MagicStack.java` around lines 498–640 and 760–770 (cast, resolved, removed-from-stack events), `phase/PhaseHandler.java` lines 196–216 (`GameEventTurnPhase`), 490–505 (combat end), 600–830 (declarations), `GameAction.checkStateEffects` (~line 1400).

**Interfaces:**

*Produces* (README "Steps" documents it; Task 2 consumes it):
- Request: `{"cmd":"graph", ..., "steps": true}`.
- Each option gets `"steps": [step, ...]`, possibly `[]`, and only when asked. A step is `{"kind": <kind>, <extra fields>, "view": <View>}`, with kinds and fields from Global Constraints. IDs in steps are the run's own, which are the source node's view IDs (the same argument as `targets`, GraphBuilder ~line 88).
- The graph adds `"root_start"` and `"root_steps": [...]`, the run up to the first decision. Both only when asked.
  - **`root_start` for a MAIN1 load** is the view at load.
  - **For an UNTAP load,** it is the view at `GameEventTurnPhase(UNTAP)`. Such a position loads as the previous turn's cleanup with the other player active (Position.java ~lines 133–138), so the view at load would show the wrong turn.
- **Never:** steps enter `View.of`, `fingerprint`, `merge_key` or `blockKey`; they never change which nodes or options exist, or their order. Steps depend only on the parent position and the option.
- **Which events map to which kinds** is the implementer's call; record the mapping in NOTES. The known hooks:
  - `GameEventSpellAbilityCast` (`isTrigger()` separates `cast` from `trigger`);
  - **`resolve`:** `GameEventSpellResolved` (carrying `hasFizzled`, MagicStack ~line 635) fires *before* `finishResolving` moves the card off the stack. So `resolve` is recorded at the following `GameEventSpellRemovedFromStack` (~line 767), paired with the spell `SpellResolved` named.
    - **Countered:** a removal with no `SpellResolved` before it was countered.
    - **Ignore:** `clear()` fires the removal event with null (~line 997).
  - `GameEventTurnPhase`, `GameEventAttackersDeclared`, `GameEventBlockersDeclared`, `GameEventCombatEnded`.
  - **`damage` and `deaths` have no event of their own** (technical review, 2026-11-05).
    - **Where it happens:** combat damage is dealt in `onPhaseBegin` (PhaseHandler ~lines 321–343). State-based actions run only in the next `mainLoopStep`'s `checkStateBasedEffects` (~lines 1163–1171), and `checkStateEffects` is followed directly by `addAllTriggeredAbilitiesToStack`, with no event between them. `GameEventPlayerPriority` (~line 1045) fires before the check, too early.
    - **So mark and flush:** mark damage pending on `GameEventCardDamaged` or `GameEventPlayerDamaged` (combat) in a damage step. Mark deaths pending likewise when a state-based action could have run.
    - **Record the pending step at the first of:**
      - a trigger's cast event, using its view minus the new top stack item, the only one pushed;
      - entry to `EnumeratingController.chooseSpellAbilityToPlay`;
      - the `NeedChoice` catch in `TurnRunner.steps` (~line 271);
      - the run's end (~line 255), game over included: on lethal damage to a player, `checkStateBasedEffects` returns at game over (~line 1052) and nothing later fires.
    - **`damage` or `deaths`:** compare the battlefield's IDs with the last recorded view.
  - **`deaths`:** one step per other state-based-action check that moved cards off the battlefield, viewed after the check.
- **`ai_chose`:** set on the step during which `Combat.Opponent` (Combat.java ~line 194) made any choice other than `declareBlockers`. Today it overrides only `declareBlockers` (~line 239).
  - **The hook:** override the `PlayerControllerAi` choice methods the opponent can reach (targets, single entity, cards for effect, sacrifice, discard, mode, optional costs, "may" confirmations). Each sets a flag and calls `super`.
  - **The flag** goes on the next step recorded. For a target, that is the `cast` or `trigger` step; for a resolution choice, the `resolve` step.
  - **In NOTES:** list the methods overridden.
  - **AI blocks:** a block declaration made by the AI is not `ai_chose`; the existing simulated-blocks label covers it.
- **A view that throws inside an event** rejects the run with `step_unread`, as `firing_unread` does. It happens only when steps are asked for.

- [ ] **Step 1: Write the failing tests** in `StepsTest.java`, each on a synthetic position (GraphTest's string fixtures, e.g. `PRIDEMATE`, `DOOM_BLADE`):
  - `noStepsUnlessAsked`: `GraphBuilder.build(p, 1, 5000, Map.of())` has no `steps` on any option and no `root_steps`.
  - `stepsChangeNothingElse`: for `PRIDEMATE`, `DOOM_BLADE` and a combat fixture, the graph with steps, with every `steps`, `root_steps` and `root_start` removed, `equals` the graph without.
  - `castAndResolveInOrder`: `PRIDEMATE` has one Plains, so there is no payment node, and the priority window with the trigger on the stack is no node (only pass is possible; NOTES, 3c Task 3, "Priority"). So the root's cast edge's first four kinds are:
    - `cast` (its view's stack top is Chaplain's Blessing, without `ability`);
    - `resolve` (the expert's life is 25 in its view);
    - `trigger` (the Pridemate's, `fired` equal to `PRIDEMATE_FIRED`);
    - `resolve` with `trigger: true` (the Pridemate has a +1/+1 counter in its view).
  - `removalThenDeath`: Doom Blade on Grizzly Bears (`DOOM_BLADE` is a format string: `String.format(DOOM_BLADE, "")`). The resolving edge's steps include `resolve`, and the Bears is in the opponent's graveyard in the view of that step or the next `deaths`, never later.
  - `aCounteredSpellIsCountered`: the expert casts Shock, then Cancel on its own Shock. Shock's `resolve` has `countered: true`; Cancel's has neither flag.
  - `aSpellWithNoLegalTargetDoesNotResolve`: the expert casts Shock on the Bears, then Doom Blade on the Bears in response. Shock's `resolve` has `fizzled: true`, not `countered`.
  - `anActivatedAbilityIsMarked`: an activation's `cast` step has `ability: true`.
  - `anOpponentSacrificeIsTheAIs`: the expert's edict (e.g. Diabolic Edict) against two opposing creatures gives a `resolve` step with `ai_chose: true`. The expert's own Doom Blade's steps have no `ai_chose`.
  - `aRecordedBlockIsNotTheAIs`: under a block override, the `blockers` step has no `ai_chose`.
  - `lethalDamageIsOneStep`: the expert's 3/3 attacks into an untapped opponent 2/2 that blocks (a block override). The steps are `attackers`, `blockers`, `damage`, `combat_end`, `phase` `MAIN2`, in that order. In the `damage` view the 2/2 is already in the opponent's graveyard, and `cards` holds its ID: no step shows it on the battlefield with lethal damage.
  - `lethalDamageToThePlayerStillGivesDamage`: an unblocked attack for the opponent's last life ends the run with a `damage` step whose view shows the opponent at 0 or less.
  - `noAttackGivesNoAttackersStep`: the "no attack" edge has no `attackers` step.
  - `firstStrikeHasItsOwnDamageStep`: a blocked first striker that is in combat gives `damage` with `first_strike: true`, then `damage` without. If the first striker kills its only blocker, there is no second `damage` step.
  - `unblockableCombatStillGivesBlockers`: no untapped opposing creature. Still a `blockers` step, with an empty `combat` blockers list.
  - `rootStepsFromAnUntapLoad`: `rootFiredHoldsUpkeepTriggers`' position (GraphTest ~line 537):
    - `root_start.phase` is `UNTAP`, with the expert active, on the position's turn;
    - `root_steps` hold `phase` `UPKEEP`, the Arena's `trigger` and `resolve`, `phase` `DRAW` and `phase` `MAIN1`, in order, with no `phase` `UNTAP` step.
  - `lastStepMatchesAPriorityChild`: check every option whose child is a priority node built on that run (the child's `path` is the parent's plus `index`) and that has steps. The last step's view equals the child's `state`.
    - **Ends and attackers nodes are left to Gate A's mismatch count.** Cleanup's phase event fires before damage wears off, and an attackers node's phase gives no step.
  - `sameRequestSameBytes`: two builds with steps are byte-identical (as `sameInputSameBytes`, ~line 95).
  - `stepsFieldMustBeBoolean`: in MainTest's style, `"steps": 1` is a `bad_request`.
- [ ] **Step 2: Run them to verify they fail.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=StepsTest`
  Expected: compile failure or FAIL on the new tests.
- [ ] **Step 3: Implement** `StepLog`, the plumbing and the README "Steps" section.
  - **When it records:** `StepLog` records a step only while `chooser.consumed().size() == prefixLength`, so each run pays only for its own edge.
  - **The README section:** the step shape, the kinds table, "evidence like firings", the IDs sentence, and that the last step need not equal the child (a cast's card moves to the stack before payment with no event; a merged child has other IDs).
- [ ] **Step 4: Run the helper suite.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`
  Expected: all pass, the existing graph tests unchanged.
- [ ] **Step 5: Append** "Plan 4b-2 Task 1 findings" to NOTES.md: the event-to-kind mapping, the hook for the damage step's point, and anything surprising.
- [ ] **Step 6: Commit** `git commit -m "feat(helper): graphs record each edge's steps on request"`

### Task 1b (amendment, 2026-11-05): a step's board is taken after its turn-based actions

**Why (user, 2026-11-05: "as close to an actual Magic game as possible"):** Gate A showed that a `phase` step's view is taken at `GameEventTurnPhase`, when the step begins and before its turn-based actions. A real game never shows those moments, since no player gets priority before them:
- the draw step's card is drawn first (CR 504.1), but the `DRAW` step showed the hand without it;
- untap has no priority (CR 502), but an UNTAP load's `root_start` showed last turn's tapped permanents;
- cleanup removes damage and ends "this turn" effects (CR 514.2), but the `CLEANUP` step still showed them. This caused most of Gate A's 1638 end-node mismatches.

It also settles the pre-flight scan's open item: Task 3's `skips a pause where only the phase changed` (pause at draw and main 1, never at upkeep) holds as written.

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/TurnRunner.java`, `StepLog`:
  - `onPhase` (~line 365) stops taking the view at once;
  - `flush` (~line 277) takes a pending phase step;
  - the `start` field and its UNTAP capture (~lines 218, 239, 367).
- Modify: `forge-helper/README.md`, the "Steps" section (the `phase` row and `root_start`).
- Modify: `forge-helper/NOTES.md`, new heading "Plan 4b-2 Task 1b findings".
- Test: `forge-helper/src/test/java/wtp/helper/StepsTest.java`.

**Read first:** `StepLog` whole (TurnRunner ~lines 195–445) and its class comment. NOTES "Plan 4b-2 Task 1 findings". Forge `phase/PhaseHandler.java` `onPhaseBegin` (UNTAP, DRAW, CLEANUP turn-based actions) and the step-advance loop.

**Interfaces (changed):**
- **A `phase` step's view is the board once that step's turn-based actions are done:** the draw drawn, the cleanup's damage removed and "this turn" effects ended. It is the board at the first point a player could get priority in the step, or where the step ends if none does.
  - **How:** mark the phase step pending, as damage and deaths are marked today. The pending step keeps its `phase` from the event.
  - **When it is recorded:** at the first of the existing flush points:
    - a trigger's cast event, using its view minus the pushed item;
    - entry to `chooseSpellAbilityToPlay`;
    - the `NeedChoice` catch;
    - the run's end;
    - any later step's event, recorded before that step: the next phase event, a declaration, a cast, a removal.
  - **`onPhase` order:** it flushes what is pending, then marks the new phase pending.
  - **Both pending at once can't happen** (plan review): combat damage is marked only in combat-damage steps, which never mark a phase step, and deaths only after a priority call has taken the phase. If it ever did, the phase came first, so `flush` records a pending phase before a pending damage or deaths step. The comment says it can't be reached.
  - **Keep `touch()` in `onPhase`:** `anUnreadableViewRejectsTheRun` depends on that read.
  - **`flush`'s inactive branch** clears the pending phase too.
- **`root_start` for an UNTAP load is the board after the untap.** It has the untapped permanents, the expert active and the position's turn.
  - **Its `phase` is `"UNTAP"`.** The start is pending from `GameEventTurnPhase(UNTAP)` and is taken inside `flush`, at the next point the run reaches, normally `GameEventTurnPhase(UPKEEP)` and before anything else runs. That view's `phase` field is set to `"UNTAP"`, so the root frame names the step it shows.
  - **Why inside `flush`:** a `NeedChoice` or game over during the untap (an optional untap) still gets a `root_start` (plan review).
  - **Nothing fires between the untap and the upkeep event** (plan review): `onPhaseEnd(UNTAP)` only clears mana pools.
  - **A MAIN1 load is unchanged:** `root_start` is the view at load.
- **Unchanged:** the kinds and their fields, `NO_PHASE_STEP`, prefix gating, `ai_chose`, `step_unread`, and everything outside steps. Gate A's equality checks must still hold.

- [ ] **Step 1: Write the failing tests** in `StepsTest.java`:
  - `theDrawStepShowsTheDrawnCard`: in `rootStepsFromAnUntapLoad`'s position, compare the `phase` `DRAW` step with the step just before it, the Phyrexian Arena's `resolve` (plan review: the Arena's upkeep trigger draws too, so comparing with `UPKEEP` passes on today's code). The `DRAW` step's expert hand has one more card and `library_count` one fewer. With today's code, the counts are equal.
  - `rootStartIsAfterTheUntap`: an UNTAP-load fixture with a tapped land of the expert's. In `root_start` the land is untapped and `phase` is `UNTAP`.
  - `cleanupShowsDamageGone`: an edge that ends the turn after combat damage to a surviving creature. Its `phase` `CLEANUP` step shows that creature with no damage.
  - `rootStepsFromAnUntapLoad`: the kinds and their order are unchanged. Add two assertions:
    - the `phase` `UPKEEP` step's `stack` is empty;
    - its view equals `root_start` apart from `phase`.
    These pin the "minus the pushed item" path for a phase step, and Task 3's `skips a pause where only the phase changed` relies on the second.
  - Update any existing `StepsTest` assertion that pinned a step-begin view, and say which and why in the report.
- [ ] **Step 2: Run them to verify they fail.**
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=StepsTest`
- [ ] **Step 3: Implement**, then the README "Steps" text: `phase` "the board once the step's turn-based actions are done", and `root_start`.
- [ ] **Step 4: Run the helper suite.** Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`. Expected: all pass.
- [ ] **Step 5: Append** "Plan 4b-2 Task 1b findings" to NOTES.md:
  - where each pending phase step is actually recorded, step by step (the plan review's table: the first priority of each step is the expert's; CLEANUP is taken at the run-end check after `onPhaseBegin`);
  - **a discard to hand size in cleanup:** the `NeedChoice` comes before CR 514.2, so `CLEANUP` still shows damage at the discard node. The edge after the discard has no steps, and its final frame, the end node, shows the damage gone;
  - **known and left:** a skipped turn-1 draw still gives a `phase` `DRAW` step with nothing drawn. Forge fires the event for a skipped step, and `isSkippingPhase` is private;
  - anything else surprising.
- [ ] **Step 6: Commit** `git commit -m "fix(helper): a step's board is taken after its turn-based actions"`

**Then Gate A again (controller):**
- Rebuild the jar and regenerate.
- Re-run `gateA/compare.py` and `gateA/graph_eq.py`. Both checks must still pass.
- **Expected:** end-node mismatches fall well below 1638 of 4656. The rest are explained.

### Task 2: Steps into the puzzle file (format 2)

**Files:**
- Modify: `pipeline/src/wtp/forge.py`, `build_graph` (~lines 185–209): `steps: bool = False`, sent as `"steps": True` only when set.
- Modify: `pipeline/src/wtp/cli.py`, `_puzzles` (~line 567): `steps=True`.
- Modify: `pipeline/src/wtp/puzzle.py`:
  - `build_puzzle` (~lines 100–149): `"format": 2`; each option's `steps` encoded; `root_start` and `root_steps`;
  - the `cards` loop (~lines 117–128) also walks step views;
  - new functions `encode_steps` and `apply_step`.
- Modify: `pipeline/tests/fake_helper.py`, only if a test needs a canned `steps` field.
- Modify: `docs/puzzle-format.md`: title "format 2"; a `steps` paragraph after the option paragraph; `root_start`/`root_steps`.
- Test: `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_cli.py`.

**Read first:** Task 1's Interfaces. `puzzle.py` whole (163 lines). docs/puzzle-format.md.

**Interfaces:**

*Produces* (the site's Task 3 decodes exactly this):
- `encode_steps(before: dict, steps: list[dict], cards: set[str]) -> list[dict]`. `before` is the trimmed view the first step differs from; `cards` is the names with a `cards` entry, whose `abilities` are dropped.
- A stored step: the kind and its extra fields, plus `"diff"`. Each step's view is first trimmed as `_trim_view(view, set())`. Then `diff` holds only what changed from the view before:
  - **Top-level keys** `turn`, `phase`, `active`, `stack`, `combat`: the whole new value.
  - **`"expert"` / `"opponent"`:** an object with only the changed player keys.
    - `life`, `lands_played`, `pool`, `library_count`, `command`, `library`: the whole new value.
    - Zones `hand`, `battlefield`, `graveyard`, `exile`: the whole new list in order. Each element is either the bare card ID (an int: the card is unchanged from the view before, in whichever zone it was) or the full card object.
- `apply_step(before: dict, stored: dict) -> dict`: the inverse. Used by tests and the gate.
- **The option and the root:**
  - The option's `steps` holds the encoded list. It differs from the option's source node's trimmed `state` and is left off when empty.
  - **Order of work:** steps are encoded *after* `abilities` are popped from the node states, so the first diff never records a dropped `abilities` as a change.
  - **`cards`:** the loop walks `root_start` and every step view too.
  - `root_start` is the trimmed start view. `root_steps` is its encoded list and is left off when empty. Both are absent when the graph has none.
- **Unchanged:** `fired` is kept as today; the comparison reads it.

- [ ] **Step 1: Write the failing tests** in `test_puzzle.py`:
  - `test_steps_round_trip`: for a synthetic edge with three steps (a cast, a resolve, a death), applying each stored step in turn to the source's trimmed state gives each step's trimmed view.
  - `test_unchanged_card_is_its_id`: a step that taps one of two lands stores the other as a bare int.
  - `test_step_views_are_trimmed`: a step view whose expert library holds a named card stores `library_count` and `library: []`.
  - `test_hidden_cards_stay_hidden_in_steps`: an opponent hidden card `{"id": 9, "hidden": true}` in a step is stored without a name, and `cards` gains no entry from it.
  - `test_abilities_dropped_in_steps`: a named card's `abilities` are gone in the step; a token the oracle lacks keeps them.
  - `test_card_only_in_a_step_gets_an_entry`: a token created and killed inside one edge appears in `cards`.
  - `test_root_steps`: a graph with `root_start` and `root_steps` gives both.
  - `test_no_steps_no_fields`: a graph without steps gives `format` 2 and no `steps`, `root_start` or `root_steps` keys.
  - In `test_cli.py`: the `puzzles` command asks the (fake) helper for `steps: true`, and `expert-lines` never does.
- [ ] **Step 2: Run them to verify they fail.**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest tests/test_puzzle.py tests/test_cli.py -q`
  Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the functions, the fields and the puzzle-format.md text.
- [ ] **Step 4: Run the Python suite.**
  Run: `cd pipeline && ../.venv/Scripts/python.exe -m pytest -q`
  Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "feat(pipeline): puzzle format 2 stores each edge's steps as differences"`

### Gate A: Regenerate and measure (controller; stop for the user)

- [ ] Rebuild the jar. Regenerate the 43 puzzles with `wtp puzzles --set HOB --held-up`.
- [ ] **Identical graphs apart from steps.** A scratch script builds each pinned row's graph with and without steps (`build_graph(..., steps=True/False)`). It requires equality after removing `steps`, `root_steps` and `root_start`.
- [ ] **Puzzles identical apart from steps.** Each new file, with `format`, `steps`, `root_start` and `root_steps` removed, equals its Task 0 baseline file. The one exception: `cards` may be a superset, since a token can exist only inside a step.
- [ ] **Report:**
  - **Sizes:** largest and median gzipped, against the baseline. Over 300 KB gzipped: stop and revisit with the user. The cheapest lever is dropping unchanged parts of the view.
  - **Wall time:** of `wtp puzzles`, against Task 0's.
  - **Kinds:** the count of each step kind.
  - **Mismatches:** how many settled-child edges end with a last step that differs from the child, compared with IDs removed and zones sorted, with three examples.
- [ ] Stop. The user reviews the numbers before the site work starts.

### Task 3: Frames and the log in event order (site lib)

**Files:**
- Modify: `site/src/lib/puzzle.ts`:
  - `format: 2` (~line 85) and `loadPuzzle` (~line 101), which refuses any other format with the existing message;
  - a new `RunStep` type;
  - `Option.steps?: RunStep[]` (~line 56);
  - `Puzzle.root_start?: View`, `Puzzle.root_steps?: RunStep[]`.
- Create: `site/src/lib/play.ts`.
- Modify: `site/src/components/Board.svelte`: the `log` derivation (~lines 42–52) and `cast()` (~lines 32–40) move into `play.ts`. The log markup (~lines 636–643) shows phase lines as headings.
- Modify: test fixtures in `site/src/components/Board.test.ts` and `site/src/lib/*.test.ts` that build puzzles: `format: 2`.
- Test: a new `site/src/lib/play.test.ts`; the "Board log" groups in `Board.test.ts` (~lines 757–846).

**Read first:** Task 2's Interfaces. `puzzle.ts`, `walk.ts`, `events.ts` whole. `Board.svelte` lines 1–60.
- **Name clash:** `events.ts` already exports a function `steps` and a type `Step` (the notes between two views). Leave them; the new names are `RunStep`, `Frame`, `frames`.

**Interfaces:**

*Produces* (Tasks 4 and 5 consume them):
- `type RunStep = { kind: "cast" | "trigger" | "resolve" | "deaths" | "attackers" | "blockers" | "damage" | "combat_end" | "phase"; diff: Diff; player?: "expert" | "opponent"; card?: number; fired?: Firing; ability?: boolean; trigger?: boolean; countered?: boolean; ai_chose?: boolean; fizzled?: boolean; cards?: number[]; first_strike?: boolean; phase?: string }`. Also `Diff`, as Task 2 stores it.
- `applyStep(before: View, s: RunStep): View`: pure. A bare-int element is looked up by ID across `before`'s zones of both players, `library` included: node states keep named library cards.
- `type Frame = { view: View; step?: RunStep; edge: number; final: boolean }`:
  - `edge` is the path position of the option the frame belongs to, or -1 for the root's;
  - `final` marks a node's own state, the last frame of the walked edges.
- `frames(p: Puzzle, path: number[], from: number): Frame[]`:
  - **The frames:** those of path positions `from` to the end: each walked edge's step views, applied from that edge's source node state, then the last node's state (`final: true`).
  - **`from = 0`** also prefixes the root's frames: `root_start`, then `root_steps`.
  - **Intermediate nodes** (a payment the site chose, a targets node) give no frame of their own.
- `pausesAfter(fs: Frame[], k: number): boolean`: the rule in Global Constraints, "Where play pauses". It is true when either:
  - `fs[k + 1]` is a boundary step;
  - `fs[k]` is an opponent play that targets.

  It is false when `fs[k]`'s view equals the last pause's view, `phase` aside.
- `logLines(p: Puzzle, path: number[], cut?: { from: number; i: number }): { text: string; heading?: boolean }[]`:
  - **What it covers:** the log for the whole walk. With `cut`, the trailing run is shown only up to frame `i` of `frames(p, path, from)`, the run Task 4 is playing. Without it, everything.
  - **A frame with a step:** the step's line (Global Constraints table), then the notes from `events.steps(prevView, frame.view, opts)`. The options:
    - `attackers`: from the step view's `combat` on an `attackers` step;
    - `blocks`: the option's `blocks` on the `blockers` step;
    - `cast`: the option's cast card on its `cast` step and the following `resolve`, so a resolved spell never reads as a discard;
    - `ending`: on an end node's final frame.
  - **A final frame:** the notes from the frame before it.
  - **An edge without steps keeps 4a's composition exactly** (Board.svelte ~lines 42–51): cast, attacks, `fired`, combat, the simulated label, rest. So choice edges and the existing Board log tests read as today.
  - **Wording kept from 4a:** a `cast` step's line is today's `cast()` wording, using the step view's top stack item's targets. The simulated-blocks label follows the `blockers` step of the edge `blocksStep` names.
  - **Phases:** `phase` lines are `heading: true`.

- [ ] **Step 1: Write the failing tests** in `play.test.ts`, on small `TST` puzzles built in the test:
  - `applyStep keeps unchanged cards by ID`, `applyStep replaces only changed keys`.
  - `frames of a pass that resolves a creature`: views equal to the encoded steps' views, then the child node, `final` only on the last.
  - `an edge without steps gives one frame`: the child node alone.
  - `frames from 0 start at root_start`.
  - `a payment the site chose gives no frame of its own`: a cast, auto payment, priority.
  - `pauses before every boundary but the first frame`. The steps `attackers`, `trigger`, `blockers`, `damage`, `combat_end`, `phase MAIN2` (frames 0–5, then the node) pause after frames 1, 2 and 4 (before `blockers`, `damage` and `phase`), and after nothing else: the board after damage holds through end of combat until main 2.
  - `log lines in event order`: Chaplain's Blessing cast with Ajani's Pridemate in play gives these lines, in this order:
    - "You cast Chaplain's Blessing";
    - "Chaplain's Blessing resolves";
    - the life note "You: 20 → 25";
    - the trigger's line;
    - "Ajani's Pridemate's trigger resolves";
    - the +1/+1 counter note.
  - `pauses after an opponent's targeted trigger`, and not after an untargeted one.
  - `skips a pause where only the phase changed`: an untap root with an empty upkeep pauses at draw and main 1, never at upkeep.
  - `the AI's choice is labelled off the expert's line`: a step with `ai_chose` on an edge off `expert_path` logs its line with " (simulated by Forge's AI)"; the same step on the expert's line has no label.
  - `resolve wording`: "is countered" for `countered`, "doesn't resolve (no legal target)" for `fizzled`, and "You activate X's ability" for a `cast` with `ability`.
  - `an edge without steps logs as 4a`: a targets choice and a discard choice give 4a's lines.
  - `the log lists root triggers`: `root_steps` with a trigger give its line before main 1's heading.
  - `the simulated label follows the blockers step`.
  - `format 1 is refused`: `loadPuzzle({format: 1})` throws "unsupported puzzle format".
- [ ] **Step 2: Run them to verify they fail.**
  Run: `cd site && npx vitest run src/lib/play.test.ts`
  Expected: FAIL (no module).
- [ ] **Step 3: Implement** `play.ts`, the types, and the Board's log from `logLines`. Update the `Board log` tests in `Board.test.ts` whose expected order changes, and only those. For each, say in the report what changed and why the new order is the event order.
- [ ] **Step 4: Run the site suite and the type check.**
  Run: `cd site && npx vitest run && npx svelte-check`
  Expected: all pass, 0 errors.
- [ ] **Step 5: Commit** `git commit -m "feat(site): frames from each edge's steps; the log in event order"`

### Task 4: The board plays the steps

**Files:**
- Modify: `site/src/components/Board.svelte`:
  - a `play` state, kept with the path it started on like `picked` (~line 57);
  - `shown`, the frame's view, replaces `view = node.state` (~line 23) everywhere the board draws;
  - the phase button area (~lines 610–625) shows Continue at a pause.
- Modify: `site/src/components/Controls.svelte` (~lines 23–26): Skip and the speed select; `onlock` finishes a run first.
- Modify: `site/src/App.svelte`, only as needed to pass the speed down. It is session state: a module-level `$state`, no storage.
- Test: a new `describe("Board playback")` in `site/src/components/Board.test.ts`, using `vi.useFakeTimers()`.

**Read first:** Task 3's Interfaces. `Board.svelte` lines 1–110 and 600–645. `Controls.svelte` whole. `walk.ts` (`undo`, `reset`, `chooseAuto`).

**Interfaces:**

*Consumes:* `frames`, `pausesAfter`, `logLines` (Task 3).

*Produces* (Task 5 consumes it):
- `play = { at: string; fs: Frame[]; i: number; paused: boolean }`.
  - **Starting:** a forward move (`take`, a board choice) sets `fs = frames(puzzle, walk.path, previousLength)` and `i = 0`. Opening a puzzle sets `fs = frames(puzzle, [], 0)` when it has root steps.
  - **Advancing:** a timer at the chosen speed advances `i`. It sets `paused` where `pausesAfter(fs, i)`.
  - **Ending:** the run ends at the last frame (the node).
- `shown: View`: `play.fs[play.i].view` mid-run, else `node.state`. The log is `logLines(puzzle, walk.path, { from: previousLength, i: play.i })` mid-run.
- `stopRun()`: one function that sets `play` to null and clears the timer. Undo, Reset, a new puzzle and the component's `$effect` teardown all call it. Don't rely on a path mismatch: Undo then retaking the same option recreates the same path string.
- `onframe(before: Map<number, DOMRect>, prev: Frame, next: Frame)`: a hook called after each advance has rendered (after `tick()`). The rects are taken just before the advance. It is a no-op here; Task 5 fills it.

*Behaviour:*
- **Mid-run, the board is `inert`, but not the button:** `.main` and the rail's zones and stack are inert, so no option can be chosen while a frame other than the node shows. The phase button area `.go` sits inside `aside.rail` inside `.table` (Board.svelte ~lines 574–624), so it must stay outside the inert parts.
- **Mid-run, the node's prompts are hidden:** the hint, ChoicePanel, Other actions and the phase button's label come from `node` (~lines 576–578, 609–623). Mid-run they would show the next decision's prompt over an older board.
- **At a pause,** the phase button reads "Continue to <next stop>" ("Continue to blocks", "Continue to combat damage", "Continue to main 2"), named from the next boundary step with `STEPS` column 2 (Limited review). It resumes the run.
- **Skip** jumps to the node, with no pauses.
- **Undo, Reset and a new puzzle** drop the run and clear its timer. Undo never lands mid-run: it goes back over the user's own moves, as today.
- **Lock in** skips, then locks.
- **The speed select** has Slow, Normal and Fast, with Normal the default (Global Constraints). Changing it takes effect at the next step.

- [ ] **Step 1: Write the failing tests** in `Board.test.ts`, "Board playback", on a `TST` puzzle with a two-step pass and an attack with boundaries:
  - `a pass plays its steps one per second`: after the click the board shows frame 0; after 1000 ms frame 1; then the node.
  - `pauses before blocks until Continue`: the button reads "Continue to blocks" and is clickable at the pause (not inert).
  - `prompts are hidden mid-run`: the next node's hint and options don't show until the run ends.
  - `undo then the same option plays the run again`.
  - `skip jumps to the node`.
  - `speed changes the pace`: Fast advances at 500 ms, Slow at 1600 ms.
  - `the board is inert mid-run`: clicking a hand card mid-run changes nothing.
  - `undo mid-run cancels the timer`: after Undo, advancing the clock changes nothing and the parent node shows.
  - `lock in mid-run finishes the run`: `onlock` is called and the node shows.
  - `opening a puzzle with root steps plays them`.
  - `an edge without steps shows the node at once`: a targets choice.
  - `the log grows with the frames`: mid-run, the log holds only the lines up to the shown frame.
- [ ] **Step 2: Run them to verify they fail.**
  Run: `cd site && npx vitest run src/components/Board.test.ts`
  Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The existing `depart`/`land` cast slide (~lines 107–159) stays working until Task 5 replaces it; its "Board motion" tests keep passing.
- [ ] **Step 4: Run the site suite and the type check.**
  Run: `cd site && npx vitest run && npx svelte-check`
  Expected: all pass, 0 errors.
- [ ] **Step 5: Screenshot check.** Headless Edge on HOB-003 (attack with blocks) and HOB-009 (an enters trigger). Capture mid-run at a blocks pause and at the node, at 1600×1000. Compare with docs/mockups/arena/: the board must not jump or resize between frames (4a's layout-stability check, scale 1 and 1.5, still passes).
- [ ] **Step 6: Commit** `git commit -m "feat(site): auto-play each run step by step, pausing at phases and combat steps"`

### Task 5: Motion and targeting arrows

**Files:**
- Create: `site/src/lib/motion.ts`: pure pairing, plus the DOM calls.
- Create: `site/src/components/Arrows.svelte`: an SVG overlay inside `.table`.
- Modify: `site/src/components/Board.svelte`:
  - `onframe` (Task 4) calls `motion.ts`;
  - `depart`/`land` (~lines 107–159) are replaced, keeping their rules: a dragged cast starts at the drop point; stack items are found by name;
  - the zone rail (~lines 540–560) gets `data-zone="<seat>-<zone>"` on each zone's label for ghosts to fly to, the library pile included (~line 525), for draws to start from.
- Modify: `site/src/components/Card.svelte`: a damage flash when `damage` rises between frames, on survivors (the builder's call: a red flash and the number). A creature that died to the damage is gone in the `damage` frame, so its ghost flashes red as it leaves for the graveyard.
- Test: a new `site/src/lib/motion.test.ts`; "Board motion" in `Board.test.ts` (~line 847), with `el.animate` mocked.

**Read first:** Task 4's Interfaces. `Board.svelte` lines 100–160 and 290–360 (layout and combat positions). `events.ts` `entries` (~line 8). docs/mockups/arena/. The design's Anti-goals ("A board that jumps", "Tedium").

**Interfaces:**

*Consumes:* `onframe`, `Frame` (Tasks 3–4); `events.entries`.

*Produces:*
- `pairs(prev: Frame, next: Frame): [number, number][]`. These are `[prevId, nextId]` pairs of cards to slide. By ID when `next.final` is false. By description (`entries`' `desc` and `group`) when it is true, so a merged node's other IDs never pair wrong cards.
- `leaving(prev: View, next: View): { id: number; to: string }[]`: cards gone from the battlefield or hand, with their destination's `data-zone` key. Their ghost (a `cloneNode` of the old element, positioned through `el.style` in an overlay) flies there and fades.
- `drawn(prev: View, next: View): { id: number; seat: "expert" | "opponent" }[]` (user, 2026-11-05): cards new in a hand whose player's `library_count` fell.
  - **How many:** at most as many cards as the count fell, taken from the hand's new IDs in order.
  - **The slide:** each one slides from its seat's library pile (`data-zone="<seat>-library"`) into its hand slot. It is the same FLIP from the pile's rect, with no ghost.
  - **Face:** the card slides as the hand shows it. The expert's card is face up the whole way, with no flip (user: "easy, face up"). An opponent's hidden card is a card back.
  - **Where it plays:** this covers the draw step, a drawing trigger, and a "draw, then discard" resolution (Gate A: 197 discard nodes whose drawn card first shows at the node).
  - **In the final frame,** a node's IDs may differ, so it pairs by description as `pairs` does: a card is drawn when the hand holds more of its description than before.
- `slide(el, from: DOMRect)`: 4a's FLIP (`translate` + `scale`, 350 ms, `ease-out`).
  - **At Fast,** the duration is capped below the step time.
  - **Before a new frame's motion,** the last frame's running animations are finished and their ghosts removed. `motion.ts` keeps the `Animation` objects `animate` returns and calls `finish()` on them. jsdom has no `getAnimations`, and tests track what the mocked `animate` returns.
  - **Ghosts:** a `cloneNode` copies the `style` attribute Svelte's `style:` set. Check the ghosts under the real CSP in Edge (Step 5); jsdom won't show a violation.
  - **Reduced motion:** `prefers-reduced-motion` skips every animation and ghost, and the steps still play.
- **Arrows:** `Arrows.svelte` draws a line from the stack's top item's card to each of its targets (cards by `data-card`; players by their life emblem). It shows whenever the shown view's stack holds an item with targets, mid-run or at a node, and is re-measured on each frame and on resize. Opponent items' arrows are shown too.
- **Combat motion comes from pairing:** attackers stepping forward and blockers moving into place are FLIP of the same IDs into 4a's combat positions. Combat damage shows by the damage flash on survivors, the red-flashing ghosts of those it killed, and the life emblems' change, all in the one `damage` frame.

- [ ] **Step 1: Write the failing tests:**
  - `motion.test.ts`:
    - `pairs by ID mid-run`;
    - `final frame pairs by description`: a last step with Bear 12 and Forest 13, and a node with Bear 40 and Forest 12, pair `[12, 40]` and `[13, 12]`;
    - `a dying creature leaves for its graveyard`;
    - `a bounced card leaves for the hand`;
    - `an exiled card leaves for exile`;
    - `a drawn card comes from the library`: the hand gains ID 30 and `library_count` falls by 1, so `drawn` gives `[{id: 30, seat: "expert"}]`;
    - `a card returned to hand is not drawn`: the hand gains a card and `library_count` is unchanged, so `drawn` gives `[]`;
    - `a draw into the final frame pairs by description`.
  - `Board.test.ts`, "Board motion":
    - `an attacker slides into its combat slot` (`animate` called on its element);
    - `a new frame finishes the last frame's animations`;
    - `no ghost stays behind after two fast frames`;
    - `reduced motion plays without slides` (`animate` never called, frames still advance);
    - `a cast from the hand slides to the stack`;
    - `a dragged cast starts at the drop point`. These replace the depart/land tests they supersede.
    - `a drawn card slides from the library pile`: `animate` is called on the new hand card, starting from the library pile's rect;
    - `an opponent's draw slides a card back`.
  - `Arrows`:
    - `an arrow per target`: Shock on the stack targeting a creature and a player gives two lines;
    - `no arrows without targets`.
- [ ] **Step 2: Run them to verify they fail.**
  Run: `cd site && npx vitest run src/lib/motion.test.ts src/components/Board.test.ts`
  Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the site suite, the type check and the layout-stability check.**
  Run: `cd site && npx vitest run && npx svelte-check`, then the 4a layout-stability check over all 43 puzzles.
  Expected: all pass, 0 errors; the stability check passes at scale 1 and 1.5.
- [ ] **Step 5: Screenshot check:**
  - **Motion:** headless Edge frames mid-slide (a death, an attack, blocks) on HOB-003, plus an arrow on a removal spell's puzzle.
  - **Against the mockups:** compare with docs/mockups/arena/. Ghosts and arrows must never cover the hand or the phase button.
  - **Console:** no CSP errors.
- [ ] **Step 6: Commit** `git commit -m "feat(site): cards move between steps; targeting arrows"`

### Gate B: Play-through (controller, then the user)

- [ ] The controller plays five puzzles (HOB-003, HOB-009, and the three with the most step kinds from Gate A's counts) at each speed. It checks the console, the log order against the steps, and that Undo and Skip never strand a run.
- [ ] The user plays the puzzles they choose. Fixes from it are an amendment, reviewed as usual.

## Amendment 2 (Gate B, 2026-11-05): pacing, autoplay, log fixes

**Why:** the user's Gate B play-through (notes and rulings in the ledger, 2026-11-05). The user wants the turn to flow as a Magic client does: play reaches main 1 by itself, nothing waits on a click where the player can't act, empty phases take no time. The controller's check of the log wording found an Adventure bug on HOB-020, HOB-022 and HOB-025.

**User rulings (2026-11-05):**
1. **Start in main 1.** The opening run (upkeep, draw) plays without pauses into main 1. The draw still slides in, and the log keeps its Upkeep and Draw lines.
2. **Autoplay where the player can't act.**
   - A node whose only option is to pass is taken by the site.
   - A land drop is something to do, so a node that offers one is a real stop.
   - Undo steps back over auto-taken passes along with the move that led to them, as it does over auto-pay.
3. **End of combat:** no pause and no log line, unless something happens there (a trigger). A stop after damage shows the damage frame, so the step ladder reads "Combat damage".
4. **Speeds:** Slow 1.0 s, Normal 0.5 s (the default), Fast 0.3 s.
5. **A trigger caused by a cast or a resolution shows in the same frame as that event,** with no beat between them. The log keeps both lines, in order.
6. **No middle banner.** The middle hint no longer names the phase or "playing"/"paused". The step ladder by the life total and the phase button carry them. Choice prompts ("Choose a target …") and the attackers prompt stay.
7. **Lock in at the end of the turn:** a large pulsing "Lock in my play" button on the board's midline at the end node.
   - It is a button, not a modal: the board stays visible and hoverable, and Undo and Reset stay in the top bar.
   - The top-bar Lock in stays, for locking in early, but no longer pulses.
8. **The card you clicked is the card that moves.** With several identical cards in hand, the slide starts from the card clicked or dragged.
10. **A frame that changes nothing but the phase takes no time.** The ladder moves and the log keeps the heading. A phase where something happens (a draw, a trigger) keeps its beat.

(Note 9 is the controller's Adventure bug, Task 6.)

**Plan reviews (2026-11-05, Opus), both "ready after fixes", folded in below:**
- **Technical:** 2 blockers, both on merged frames.
  - A merged boundary frame lost its pause, and `upNext` named nothing.
  - "The frame before" was ambiguous between `frames(p, path, 0)` and `frames(p, path, from)`, which would put `logLines`' `cut` and Board's `lead` off by one.
  - Also: Task 6 should keep the second removal, whose view shows the card in exile; the dedupe was scoped too wide; the forced root; the clicked card had `from` and `id` backwards; the existing tests that change.
- **Limited:** no blockers. A merged frame must keep the holds it absorbs; the resolve name came from the wrong board; the "no real counter" claim was too strong (ward, CR 117.3c); "and" before the last target; a floor on the hold time; must-attack creatures; Undo to a forced root.

**Claude's calls (check these):**
- **"Autoplay through the rest of the turn" (ruling 2) is read as:** a run whose last node is the end node, reached through auto-passes or not, plays with no Continue clicks.
  - **Instead of a click, a hold:** wherever `pausesAfter` would pause, the frame is held for `max(2 × SPEEDS[speed], 1200)` ms. The 1.2 s floor lets a block declaration be read at Fast.
  - **This covers** the boundaries and the opponent's targeted plays.
  - **A run that stops at a node where the player can act** keeps today's click pauses.
  - **Why:** a pause exists so the player can read the board before acting. When there is nothing left to act on, the player only watches.
- **"Forced" means exactly:**
  - a `priority` node whose only option is a pass (`action: "pass"`);
  - an `attackers` node whose only option is the empty declaration.
  - **Not forced:**
    - an `attackers` node whose single option is a non-empty attack (a creature that must attack). It stops, so the player sees the attack.
    - a target or choice with one legal answer, since the player should see what was chosen;
    - a node offering a castable spell, an activatable ability or a land drop, even when the play is weak.
  - **Why this never hides a decision (Limited review):** holding priority or a response at instant speed would itself be an option, so such a node is never forced.
- **Merged frames (rulings 5, 10 and 3).** `frames` leaves out a frame merged into the next one, and its step's log line stays.
  - **What is compared:** "Changed nothing but the phase" compares a step's view with the board that step was applied to. For an edge's first step, that board is the edge's source node state. It is never compared with the previous entry in the output list, so `frames(p, path, 0)` and `frames(p, path, from)` merge identically.
  - **The frames merged:**
    - a `phase` or `combat_end` frame whose view equals the board it was applied to apart from `phase`;
    - a frame whose next step, in the same edge, is a `trigger`.
  - **A kept frame records the steps merged into it** (`Frame.merged?: RunStep[]`, in order).
    - **As a boundary:** the kept frame counts as one when its own step, or any step merged into it, is `attackers`, `blockers` or `damage`, or when its own step is `phase`. A merged phase-only step never counts.
    - **As an opponent's targeted play:** the same holds when its own or a merged step is one.
    - **Who reads this:** `pausesAfter` and Board's `upNext`. So a `damage` frame followed by a death trigger still pauses or holds after combat damage, and Continue still names the boundary.
  - **Motion:** the kept frame's motion runs from the frame before the merged one. So a creature entering and its trigger going on the stack are one slide.

### Task 6: One resolve per stack object (helper; Adventure bug)

**Root cause (controller and technical review, 2026-11-05):** Meager Meal is the Adventure half of Gollum, Silent Slinker. The double removal goes like this:
- **The exile:** an Adventure spell's resolution exiles the card through a replacement (`CardFactoryUtil` ~line 4082, `ChangeZone Origin$ Stack`). That reaches `ChangeZoneEffect` ~line 578, then `MagicStack.remove(Card)`, then `remove(si)`, which fires the first `GameEventSpellRemovedFromStack`.
- **The second removal:** `finishResolving` (~line 657) then calls `remove(si)` again and fires the second.
- **What `StepLog` makes of it:** `onResolved` fires first (MagicStack ~line 635). `StepLog.onRemoved` (TurnRunner ~line 367) pairs it with the first removal and records the second as `countered`.
- **On the site,** the duplicate is named by host ID: Gollum, by then in exile.

What the log showed: HOB-022's expert line read "#5 resolves", then "Gollum, Silent Slinker is countered". HOB-020 has the same card, and HOB-025 Bilbo Baggins, Burglar's Adventure.

**Puzzles with a `countered` step anywhere:** HOB-010, 015, 016, 019, 020, 022, 025 and 037.
- **Expected:** all are this bug.
- **Not assumed:** a real counter is possible in principle. A ward trigger counters without the opponent's mana, and a player may respond to their own spell (CR 117.3c).
- **So:** the controller check below lists every `countered` step left, with its card, for the user.

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/TurnRunner.java`, `StepLog.onRemoved` (~line 367): one `resolve` step per resolution.
  - **Which removal is kept:** a removal while `e.sa()` equals `resolved` and the host card is still in the Stack zone is ignored, so the step recorded is the later one. Its view shows the card where it went (exile).
  - **The scope:** only this stack object's resolution. An activated ability used twice reuses its `SpellAbilityView` and must give two resolves. So the mark is the pending `resolved`, cleared when the kept removal is recorded, not a run-wide set.
- Modify: `forge-helper/NOTES.md`, new heading "Plan 4b-2 Task 6 findings".
- Test: `forge-helper/src/test/java/wtp/helper/StepsTest.java`.

**Read first:**
- `StepLog.onResolved`/`onRemoved`, and NOTES "Plan 4b-2 Task 1 findings";
- `MagicStack.remove(SpellAbilityStackInstance)` and `remove(Card)` (~lines 763–785), and `finishResolving` (~lines 630–660);
- `ChangeZoneEffect` ~line 578.

- [ ] **Step 1: Write the failing tests:**
  - `anAdventureResolvesOnce`: the expert casts Stomp from a Bonecrusher Giant in hand (as in `HeldUpTest` ~line 352). The edge's steps hold exactly one `resolve` for it, with no `countered`, and that step's view has Bonecrusher Giant in the expert's exile.
  - `anAbilityUsedTwiceResolvesTwice`: an activated ability activated and resolved twice in one edge gives two `resolve` steps.
  - `aCounteredSpellIsCountered` (existing) still passes.
- [ ] **Step 2: Run them to verify they fail.** Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=StepsTest`
- [ ] **Step 3: Implement.** Then run the helper suite: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`.
- [ ] **Step 4: Append the NOTES findings:**
  - the double removal and its call chain (`ChangeZoneEffect` → `remove(Card)`);
  - whether other spells that leave the stack by a zone change as they resolve take the same path: flashback (exiled instead of the graveyard), and spells that exile or shuffle themselves. Say which are covered by the fix.
- [ ] **Step 5: Commit** `git commit -m "fix(helper): an Adventure spell resolves once, not resolved then countered"`

**Then the controller:**
- Rebuild the jar and regenerate the 43 puzzles with `--held-up` into the plan workspace.
- **The check:** a script compares them with Gate A's (gateA/regen) by **decoded** step views. A removed step re-encodes the next step's `diff`, so raw files differ.
  - **Allowed differences:** a `resolve` step with `countered` removed; and in the same edge, the kept `resolve` step's view, which now shows the card in its destination.
  - **Counts:** per puzzle.
  - **Graph equality** must hold (gateA/graph_eq.py).
  - **Every `countered` step left** is listed with its card, for the user.
- Copy the new puzzles to `site/public/puzzles`.

### Task 7: Pacing and the log (site lib)

**Files:**
- Modify: `site/src/lib/play.ts`:
  - `Frame` and `frames` (~line 39): merged frames;
  - `pausesAfter` (~line 66): the boundary rule over `merged`;
  - `stepLine` (~line 91): the resolve name and `combat_end`;
  - `castLine`/`plainEdge` (~lines 115–135) and the `cast` step line: one cast line;
  - `SPEEDS` (~line 188).
- Modify: `site/src/lib/walk.ts`, a `forced(node)` predicate beside `chooseAuto` (~line 45). Board uses it in Task 8.
- Test: `site/src/lib/play.test.ts`, `site/src/lib/walk.test.ts`.

**Read first:** `play.ts` whole (it is short); `walk.ts` `choose`/`chooseAuto`/`undoSteps`; ledger "Gate B user notes" and "User rulings on the Gate B notes"; this amendment's Claude's calls.

**Interfaces:**
- `SPEEDS = { Slow: 1000, Normal: 500, Fast: 300 }`. Normal stays the default name (App.svelte ~line 27; Board's prop default).
- `Frame` gains `merged?: RunStep[]`.
- `frames(p, path, from)`: unchanged signature. A merged frame (Claude's calls) is left out, and its step goes into the next kept frame's `merged`.
- **The log:**
  - `logLines` still lists every step's line, in order.
  - A merged step's lines belong to the kept frame that absorbed it.
  - `cut.i` counts the frames `frames` returns.
- `pausesAfter(fs, k, start?)`: same signature. The boundary and opponent-targets tests read the next frame's own step and its `merged` (Claude's calls). Board uses the same answer as a hold on a run to the end (Task 8), so there is no second function.
- **`stepLine` `resolve`:**
  - **The name:** the stack item that left. That is the item in the stack of the board the step was applied to (the previous *step's* board, not the previous kept frame) that is missing from the step's view stack, matched by name and controller. Failing that, `host`.
  - **When no name is found,** the line reads "A spell resolves", "An ability resolves" or "A trigger resolves", never an `#id`.
  - **The "doesn't resolve" line:** reads "(no legal targets)" when the item had more than one target.
- **`stepLine` `combat_end`:** a line only when the step after it in the same run is neither a `phase` step nor the run's end, or when the run stops at a node in end of combat.
- **One cast line per cast:**
  - **The case:** a cast with several target choices (Meager Meal: a creature, then a player) crosses several `targets` nodes, and today each targets edge logs "You cast …".
  - **The fix:** the line is logged once, on the edge that holds the cast step or, failing that, after the last targets node.
  - **Wording:** it names every target, joined with commas and "and" before the last: "You cast Meager Meal on your Ravening Warg and you".
  - **"on" stays:** 4a's user-reviewed wording. The same join applies to a `cast` step's `targetsOf`.
- `forced(node: PuzzleNode): Option | undefined`: the option to take when the node is forced (Claude's calls), else undefined.
- **Existing tests that change, each to be rewritten with its reason in the report:**
  - `play.test.ts` ~lines 81, 100 and 113: these frame counts change under merging.
  - Any cast-line test that expects ", " before a last target.

- [ ] **Step 1: Write the failing tests:**
  - `play.test.ts`:
    - `a phase-only frame is merged`: a run of `phase MAIN1` (nothing else changed) then a cast gives one frame less, and the log still has the Main 1 heading.
    - `merging is the same from any start`: `frames(p, path, from)` equals the tail of `frames(p, path, 0)` for every `from`.
    - `a draw step keeps its frame`: the phase step whose view adds a hand card stays a frame.
    - `a trigger shares its cause's frame`: a resolve putting a creature onto the battlefield, then its enters `trigger`, give one frame. Both log lines are present, in order.
    - `a damage frame merged with a death trigger still pauses`: `damage`, then a death `trigger` in the same edge, then a phase. `pausesAfter` holds before the damage frame.
    - `an attackers frame merged with an attack trigger is still a boundary`.
    - `end of combat has no line when a phase follows`.
    - `end of combat keeps its line when a trigger follows`.
    - `an adventure's resolve is named by the stack item`: the stack before holds "Meager Meal", and the host ID resolves to another card. The line reads "Meager Meal resolves".
    - `a resolve is named from the previous step's board`: the item left in a step merged after another.
    - `a resolve with no name never shows an ID`.
    - `a cast with two target choices logs one line`: "You cast Meager Meal on your Ravening Warg and you".
    - `speeds`: the SPEEDS values.
  - `walk.test.ts`:
    - `a pass-only priority node is forced`.
    - `a node with a land drop is not forced`.
    - `an attackers node with only no attack is forced`.
    - `a must-attack declaration is not forced`.
    - `a single legal target is not forced`.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd site && npx vitest run src/lib/play.test.ts src/lib/walk.test.ts`
- [ ] **Step 3: Implement.** Then run `cd site && npx vitest run && npx svelte-check`. Board tests that time by SPEEDS will fail here. Leave those to Task 8 and list them in the report.
- [ ] **Step 4: Commit** `git commit -m "feat(site): empty phases and triggers take no beat; log fixes; faster speeds"`

### Task 8: Autoplay, the opening run, Lock in, and the clicked card (Board)

**Files:**
- Modify: `site/src/components/Board.svelte`:
  - **`take` (~line 117):** after the auto-pay loop (~line 132), keep taking `forced` options with `chooseAuto`. Frames from `was` then cover the whole stretch, and one Undo steps back over it.
  - **The opening (root-run effect, ~line 71):** build `w`, the root's chain of forced options taken with `chooseAuto`. Then begin one run, `begin(frames(p, w.path, 0), …)`, with the walk set to `w`. It must not take the root after the run ends.
    - **The opening never click-pauses.** Where `pausesAfter` says, it holds.
    - **Reset and Undo never step back into the leading auto prefix:** `undoSteps`/`reset` stop at it. Otherwise they would land on a forced root that nothing re-takes.
  - **The timer (`begin` / `advance` / the timer effect, ~lines 44–70):** a run whose final node is `end` never pauses. Where `pausesAfter` is true, the timer waits `max(2 × SPEEDS[speed], 1200)` ms. Any other run keeps today's pauses.
  - **`upNext` (~line 80):** reads the next frame's own step and its `merged`, as `pausesAfter` does.
  - **`hint` (~line 217):**
    - mid-run and at a priority node, it is empty: no phase, no playing/paused;
    - at the end node, the hint text is replaced by the centre Lock in;
    - choice prompts and the attackers prompt stay.
  - **The end node:** a `.lock-centre` button reads "Lock in my play", pulses and calls `onlock`.
    - **When it renders:** only when `!run && node.kind === "end"`.
    - **Where:** on the table's midline, where the hint sits (~line 618). `.main` is inert only mid-run, so the button is never inert.
  - **`depart` (~line 159):** only `from` comes from the clicked or dropped card's element.
    - **`move.id` stays `label.card`:** the card Forge moved, which `land()` (~line 187) and `claimed` (~line 139) look for.
    - **Why:** `cardOptions` (interact.ts ~line 13) lends an identical card's option to every copy.
    - **How the rect reaches `take`:** from the click through `pick` (~line 255) and the menu, and from the drop.
- Modify: `site/src/lib/walk.ts`: `undoSteps`/`reset` respect the leading auto prefix (above).
- Modify: `site/src/components/Controls.svelte` (~line 36): the top-bar Lock in drops `class:pulse`.
- Test: `site/src/components/Board.test.ts` ("Board playback", ~line 1026; "Board motion", ~line 847), `Controls.test.ts` if it pins the pulse, `walk.test.ts`.
- **Existing tests that change, each rewritten with its reason in the report:**
  - every Board.test.ts timing by a literal (`after(1000)`, `after(500)`, `go(500)`, ~lines 1053–1462): rewrite against `SPEEDS.Normal`, or the hold;
  - any Board or motion fixture whose next node is pass-only: it now autoplays (Task 5's `a cast from the hand slides to the stack` is one). Either give the fixture a second option or assert the autoplay.

**Read first:**
- Board.svelte lines 18–140, 159–200 and 205–260;
- `walk.ts`;
- the ledger's Gate B rulings and this amendment's Claude's calls;
- docs/mockups/arena/ for the centre button's look: gold like the phase button, larger.

- [ ] **Step 1: Write the failing tests** (Board.test.ts unless named):
  - `the puzzle opens at main 1 without a click`: a root run with upkeep and draw frames reaches the root node with no Continue button ever shown. The log has Upkeep, Draw and the drawn card.
  - `a forced root is passed as part of the opening`: no click, and Reset leaves the walk at the end of the leading auto prefix (walk.test.ts too).
  - `a pass-only node is passed by itself`: after the expert's move the next node offers only a pass, so the walk passes it with no click. One Undo returns to before the move.
  - `a land drop stops autoplay`.
  - `a run to the end plays without Continue`: an attack whose remaining nodes are forced reaches the end node with no Continue, holding `max(2 × step, 1200)` ms at the blocks boundary (fake timers).
  - `a run to a real node still pauses`.
  - `no phase text mid-run`: the hint is empty mid-run and at a priority node.
  - `the end node shows a centre Lock in`: it calls `onlock`, and it is absent mid-run.
  - `the clicked copy slides`: two identical Islands in hand, IDs 21 and 22, and the option names 21. Clicking 22 animates from 22's rect, and the battlefield Island still lands.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd site && npx vitest run src/components/Board.test.ts src/components/Controls.test.ts src/lib/walk.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd site && npx vitest run && npx svelte-check`, then the layout-stability check over all 43 puzzles at scale 1 and 1.5. The stability script must allow for autoplay: a click may now carry the walk several nodes on.
- [ ] **Step 5: Screenshot check (headless Edge, :4180):**
  - HOB-003 opening at main 1;
  - HOB-003's attack playing to the end with no Continue;
  - the centre Lock in at the end node;
  - HOB-019 playing the clicked Island.
  - Compare with docs/mockups/arena/. Console clean.
- [ ] **Step 6: Commit** `git commit -m "feat(site): autoplay where you can't act; open at main 1; centre Lock in; the clicked card moves"`

### Gate C: Play-through again (controller, then the user)

- [ ] **The controller re-runs gateB/gate.mjs** on the five Gate B puzzles plus HOB-019, HOB-020, HOB-022 and HOB-025, at each speed.
  - The script must allow for autoplay and for player targets.
  - It also reads each expert line's log by hand: no "countered", no "#id", no repeated cast line, no "End of combat" before a phase.
  - Check on HOB-003 that a `combat_end` view with `combat` still set doesn't stop it counting as phase-only (technical review).
- [ ] The user plays the puzzles they choose.

### After Gate C

The final whole-branch review in two parts (engineering; Limited specialist), its fix round, and the joint review with the user, per docs/workflow.md. Then the roadmap: tick "Triggers before the first decision" and "'What happened' in event order" under "From plan 4a", update the 4b row, and ship by PR.
