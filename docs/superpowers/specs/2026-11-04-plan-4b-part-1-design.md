# Plan 4b, part 1: timing, the step-by-step stack, the Reveal — design

Brainstormed with the user 2026-11-04. Builds on the [spec](2026-10-23-whats-the-play-design.md) (Board and interaction, Reveal, Comparison: Timing) and the [roadmap](../../roadmap.md) (4b row, "For plan 4b", "From plan 4a", "From plan 3d's Gate 2").

## Intent and why

4a's board lets a player click through a puzzle, but one click can hide a lot: a "pass" resolves a spell, fires and resolves its triggers, and an "Attack" click runs the whole combat and lands in main 2. The user, playing the puzzles, "doesn't even really get to see what was blocked". The comparison never grades *when* a spell was cast, though combat-trick timing is the classic Limited skill and the user's must-do before the site goes live. And after Lock in there is only a table: the expert's turn is never shown on the board.

Part 1 makes the turn readable as it happens, grades timing wherever the record proves it, and replays your turn beside the expert's so the differences are seen, not just listed. Part 2 (select, publish, hosting) follows, fed by 3d's filter and a 500-turn HOB run.

## Goals

1. **Timing graded where the record proves it.** For each of the expert's casts and activations, the pipeline records the steps of the turn that some line fitting the record allows (main 1, before blocks, after blocks, after first-strike damage, after damage, main 2, end). A player's play outside that set is a provable difference. Inside a set of two or more it's labelled "timing not recorded: not compared" (user, 2026-11-04, after the plan reviews).
2. **The turn plays step by step.** Everything that happens without a choice from the player plays by itself, one step at a time, at a watchable pace: a spell or ability going on the stack, resolving, a trigger going on and resolving, an opponent's choice, a creature dying.
   - **Where it stops:** the board stops wherever the player can act. It also stops at every phase change and at every combat step: after attackers and their triggers, with the blocks on the board, after damage and deaths, and at end of combat. These stops hold even when the player can't do anything there (user, 2026-11-04).
3. **"What happened" in event order**, including the triggers that fire before the first decision (`root_fired`: a Saga chapter, a draw-step trigger).
4. **Motion.** Cards dying, bouncing and being exiled; attackers stepping forward; the opponent's blockers moving into place; combat damage resolving visibly; targeting arrows from a spell on the stack to each target. 4a only slides a cast from hand to stack to battlefield.
5. **The Reveal.** After Lock in, the board replays the turn:
   - **While your line and the expert's agree**, one full-size board ("Both of you") plays it, stopping as in play.
   - **At the first difference** the board splits into two, "Your turn" and "Expert's turn", side by side. From there both move in step, meeting at the same phase and combat steps however many actions each took.
   - **Play stops at every step where the lines differ** (user, 2026-11-04), with a factual note.
   - **Under the boards, both lines' decisions sit as two rows**, lined up where they match. This replaces 4a's comparison table. Clicking a decision jumps both boards there. The end-of-turn table stays below.
   - **A fully matched turn** never splits; the Reveal says so.
6. **3d's Gate 2 fixes** (user, 2026-11-04): HOB-023, HOB-025's label, HOB-028, HOB-029, HOB-031 (below).

## Non-goals

- Select, publish and hosting (4b part 2).
- "Why" explanations of any kind (After phase 1, AI explanations).
- Opponent spells, and what other players chose.
- Grading timing by a rule of thumb ("pump after blocks"). The expert's play is the answer, and where the record can't say what it was, nothing is graded.

## Anti-goals (a failure even if it works)

- **Reasoning in the notes.** Notes state facts side by side ("Bear 3/3 / Bear 2/2", "Opponent 17 / 18") and never a cause ("so", "too late", "was the difference"). The site can't know which difference mattered; the player draws the conclusion. (In the brainstorm prototype Claude's hand-written notes slipped into reasoning; the user flagged it.)
- **A timing the data doesn't prove, shown as fact.** The pinned line casts nearly everything in main 1 because Forge searches main 1 first, not because the expert did. A Reveal that silently shows that order teaches a guess.
- **Game rules in the browser.** The site shows what Forge did; it never works out what a spell does.
- **A board that jumps.** 4a's layout-stability rules hold: animation never moves or covers the board unexpectedly (4a Tasks 14–16).
- **Tedium.** One second a step is fine the first time and slow by the tenth puzzle, so speed is adjustable and a run can be skipped.

## Constraints

- CLAUDE.md throughout: puzzle content rendered as text (no `innerHTML` with data); images only from `cards.scryfall.io` and `backs.scryfall.io`; no new dependency unless the standard library or the platform can't do it (animation is CSS and FLIP, as 4a's cast slide); set-agnostic code; explicit seeds; tests first with synthetic `TST` fixtures; the helper stays GPL-3.0 and offline.
- docs/workflow.md: each sub-plan written just before it starts, interrogated by the user, then a technical and a Limited reviewer; UI tasks name a visual reference and get a screenshot check of real puzzles beside it; full sample runs only at gates.
- **Puzzle size.** Today's largest file is HOB-003: 726 nodes, 1,454 edges, 3.5 MB raw, 56 KB gzipped. The median is 3 KB gzipped. Board views compress about 60 to 1.

## Approaches

How the site learns what happens inside one click (an edge of the graph):

- **A. The helper records a board view after each step inside an edge** (chosen, user 2026-11-04). The pipeline stores each as a difference from the one before; the site plays them in order and animates by card ID.
  - For: exact, and no rules in the browser. Event order and the combat stops come for free.
  - Against: bigger files (estimate 2–4×: HOB-003 about 150–200 KB gzipped, median about 10 KB), and Java work in the helper.
- **B. The helper records a list of events per edge** and the site applies them. Smallest files, but the site would need bookkeeping for how each event changes the board, and every event type mapped exactly or the board drifts from Forge's. More work for no visible gain.
- **C. Graph nodes at each combat step** (a "continue" decision). No new format, but it grows every graph, touches matching, block keys and 3d's grade, and still can't order a resolution against its triggers. Ruled out.

The Reveal's shape was chosen from three clickable prototypes (`.superpowers/brainstorm/`, `reveal-proto.html`):

- **Split at the difference** (chosen): one board until the lines differ, then two in step.
- **One board, two tracks:** you watch one line at a time and switch.
- **Two boards in lockstep from the start:** half-size boards even where nothing differs.

Side-by-side wins because comparing two worked solutions at the same time teaches more than studying them one after the other (Rittle-Johnson & Star 2007). Chess-style arrows can't show a Magic turn that diverges over several steps.

## The work, in three sub-plans

Each gets its own plan, reviews and gates. The 500-turn HOB run is independent of all three: the user starts it when convenient.

### 4b-1: Timing and the Gate 2 fixes (pipeline and site; no helper change expected)

**Timing.**
- **Collect timing across all fitting lines.** `matching.match_lines` keeps one line per distinct outcome and checkpoint, so it never sees whether all fitting lines cast a spell in the same step. It must collect, for each of the expert's plays (a cast or activation, identified by its place in the recorded lists), the set of steps it is taken in across *every* line that reaches a matching end, and its order among the other plays. The search memoises on node and progress so it stays linear; the collection must keep that property, e.g. a backward pass over nodes that can reach a matched end, not path enumeration.
- **Which lines count** (Claude's call, from the anti-goals): every line that fits the record, across *every* checkpoint (each block declaration the pipeline rebuilt with real blocks) and including ends that matched only with the trigger check left out. A pump cast before blocks usually sits under a different checkpoint from one cast after, so counting only the pinned checkpoint's lines would "prove" a timing the record can't. Expect few proven combat tricks; the user knows (brainstorm, 2026-11-04).
- **Timing slots:** main 1; before blocks (beginning of combat, declare attackers); blocks (declare blockers, before damage); first strike (after first-strike damage); after damage (combat damage, end of combat); main 2; end. The three combat slots after blocks are split because Forge gives priority in a damage step only after that damage is dealt (user, 2026-11-04).
- **What is graded:** the slot set itself. A player's slot outside it is a difference no fitting line allows; inside a set of two or more nothing is compared (user, 2026-11-04). E.g. removal that cleared a blocker fits main 1 or before blocks, so casting it after blocks is flagged.
- **Order** (Claude's call): 4b-1 grades the slot only. Order across slots follows from the slots. Order within one slot (two tricks after blocks, swapped) is shown but not compared. 17Lands keeps no order across its categories, so within-slot order is rarely provable, and an order that changes the outcome already shows as a different end. Only casts and activations get a slot; the land drop is compared as today.
- **Ability-log order is extra evidence** (roadmap, For plan 4b). The per-turn `user_abilities` list is in game-log order, so a line whose firings come in an order the log contradicts doesn't fit (HOB-009: Patient Instructor's enters trigger is logged before the attacker's combat-damage loot, so it was cast in main 1).
  - **Where it applies** (Claude's call): a separate filter on the puzzle turn's fitting lines, run after matching and used only for timing. It is not part of the shared `Progress` (so `history.replay_turn` and the memo keys don't change) and never changes which turns pin.
  - **Strength:** it uses before/after pairs, not a strict sequence. Two logged firings in log order rule out a line that fires them the other way round. A card with two triggers keeps today's "either text" rule.
  - **At the gate:** pins and pinned lines must be identical to the current puzzles. The user audits the proven timings on real puzzles.
- **Puzzle file:** each `expert_path` position that is a play gets its proven slot, or none. The exact field is the builder's call; puzzle-format.md documents it.
- **Site:** a slot outside the set is "Different", with a note such as "You: main 2. Expert: main 1 or combat, before blocks". Inside the set, or with no set, the label "timing not recorded: not compared". The Reveal (4b-3) tags an expert step whose set has two or more slots "timing not recorded".
- **Simulated blocks after an early trick.** A pump cast before blocks changes the board at blocks, so the real blocks' key doesn't match and Forge's AI blocks, labelled simulated. That is already true (the block key is the whole board at the declaration minus which lands are tapped). Pin it with a test and check the label shows.

**Gate 2 fixes** (docs/grades/HOB.json notes):
- **HOB-023:** Desolation Prowler's ability should be offered after attacks. Cause unknown: find it first (it may be the helper, collapsing a combat priority window).
- **HOB-025:** an `uncompared` row (the scry) reads "Same". Ungraded rows must read as not compared, never Same or Different.
- **HOB-028:** the user graded it 1 because "Gathering of Darkness has no targets; nobody would cast Stir Up Trouble here", and 3d's grade counted those options. **No code change (user, 2026-11-04).** A first proposal, that the grade ignore plays that do nothing, was dropped once the puzzle showed it would change nothing. With an empty graveyard, Gathering of Darkness still amasses 3, and Stir Up Trouble on Gollum is a real but senseless trade. The grade counts weak or nonsensical alternatives as real choices. That stays a known limit, recorded in the roadmap, for the user's review in part 2's select step (with "how close the alternatives are").
- **HOB-029:** a card on an adventure (in exile, castable) needs to be more obvious on the board.
- **HOB-031:** Bard's Company shows as a 4/3. Find where the P/T comes from.

**Gate:** re-run the pinned turns behind the 43 puzzles (`expert-lines --turns`), require identical rows apart from the new timing fields, regenerate the puzzles and report how many plays are timing-proven. The 500-turn run later says how many turns have proven trick timing, for part 2's select step.

### 4b-2: Step-by-step play (helper, pipeline, site)

**Helper.**
- **What it records:** on each option, an ordered list of steps for the run after the option's choice, each a board view plus what the step was:
  - a spell or ability put on the stack;
  - a resolution;
  - a trigger put on the stack, with its firing;
  - creatures dying to state-based actions;
  - a combat step reached: attackers declared, blocks declared, damage dealt, end of combat;
  - a phase reached.
- **Before the first decision**, the graph gets the same list for the run up to it (alongside `root_fired`).
- **Steps are evidence, like firings:** never part of the view, `fingerprint` or `merge_key`, and they depend only on the parent position and the option.
- **Card IDs:** the steps' IDs are those of the edge's own run, and the last step equals the child's view up to IDs. A merged child's view may come from another run, so the site matches the last step to the child by description, as 4a's events do.
- **Where the hooks are:** Forge's event bus (the helper already subscribes to `GameEventSpellAbilityCast` and `GameEventTurnPhase` in `TurnRunner` and `Combat`).

**Pipeline.**
- **Storage:** each step is stored as a difference from the previous board, in a small format of its own. The format goes to 2 and puzzle-format.md documents it.
- **Size check:** largest and median gzipped size on the 43 puzzles. If the largest passes 300 KB gzipped, stop and revisit: the cheapest lever is dropping unchanged parts of the view.

**Site.**
- **Pacing and stops:** auto-play at about one second a step, stopping as in Goals 2: at decisions, phase changes and combat steps. The speed setting (my call: slow, normal, fast; held for the session only, no storage) and a "skip ahead" that finishes the current run at once sit with the controls.
- **"What happened"** lists the steps in order, `root_fired` included, replacing 4a's grouping by kind (roadmap, From plan 4a).
- **Motion:** the moves in Goals 2 and 4, by card ID between consecutive steps (FLIP). Reduced motion (`prefers-reduced-motion`) shows each step without the slide (my call).
- **Undo** still steps back over the player's own moves, never into the middle of an auto-play run.

**Gate:** helper tests pin each step kind on synthetic positions, and that the last step equals the child view. All 43 puzzles regenerate with identical graphs apart from steps. Sizes are reported. Then a screenshot check and the user's play-through of real puzzles.

### 4b-3: The Reveal (site)

- **Where the lines split:** the first decision row that isn't the same (4a's `compare` rows, which already pair decisions by kind within phases, never forced). Once split, the boards stay split (my call: simpler, and a line that converges again is rare and still readable).
- **In step:** each line's steps are grouped by phase and combat step. At each boundary both boards wait for the other, and within a group each plays its own steps.
- **Stops:** Play stops at every group where the lines differ, plus everywhere play would stop. Back, Next and Restart work as in play.
- **Notes:** one factual line per differing step, built from the two boards and decisions (the existing `events` and `compare` wording), never reasoning.
- **Labels on the board where they apply:** "simulated" on the user's blocks, "timing not recorded" on the expert's unproven steps, "simulated: unknown in the real game" on sampled cards.
- **Decision rows** replace 4a's comparison table. Each chip jumps both boards to its step. The end-of-turn table stays.
- **Narrow windows:** below about 1200 px wide, the two boards stack (my call; a toggle is the fallback if stacking makes the page too tall).
- **Visual reference:** the brainstorm prototype for structure, and docs/mockups/arena/ for the look.

## Left to the builder

- **Timing data:** the exact timing field and its name; how the backward pass is built.
- **Step data:** the step-difference format; which Forge events map to which step kinds; how a step is labelled for "What happened".
- **Animation:** timing curves and durations within "about one second a step".
- **Damage display:** how combat damage is shown (numbers, flashes).

## Claude's calls (check these)

- **Timing evidence:** every fitting line across every checkpoint counts, unfired-only ends included.
- **Timing grading:** slot sets only. Order within a slot is not compared, and only casts and activations get a slot. The ability-log order filter is cautious (decision groups, one-owner texts only) and its effect is audited at the gate.
- **Ability-log order:** a separate before/after filter on the puzzle turn, used only for timing; never shared with the history walker and never changes pins.
- **Speed setting:** slow, normal, fast, held for the session only.
- **Reduced motion:** steps without slides.
- **The Reveal:** once split, the boards stay split. Below about 1200 px wide, they stack.
- **Size:** stop and revisit above 300 KB gzipped.
