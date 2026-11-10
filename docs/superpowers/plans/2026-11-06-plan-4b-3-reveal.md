# Plan 4b-3: The Reveal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After Lock in, the board replays the turn. While your line and the expert's agree, one board plays it ("Both of you"). At the first difference it splits into "Your turn" and "Expert's turn", side by side, moving in step through the phases and combat steps. They merge back if the lines meet again. Play stops where the differences change, with a factual note. Beside the boards, a branch strip shows where the lines split and meet. Under them, both lines' decisions sit as two rows of chips that jump the boards to that decision.

**Architecture:**
- **Site only.** No helper, pipeline or puzzle-format change: 4b-2's steps already hold every board the Reveal shows.
- **A pure module, `lib/reveal.ts`,** turns a puzzle and the user's path into a *timeline*:
  - each line's frames: the frames play would show, plus each decision node's board;
  - a list of *beats*, each naming one frame of each line, whether the boards are split, whether play pauses there, and the notes and labels to show.
- **`Board.svelte` gets a display mode** (`show` prop). It draws a given frame with the same layout, sizing and motion, and takes no clicks.
- **A new `Reveal.svelte`** holds one or two display Boards, the note, the controls, the branch strip (`Branches.svelte`) and the decision rows. It replaces the play board once the play is locked in.
- **`Comparison.svelte`'s table becomes the decision rows.** The summary, the end-of-turn table and the held-up plays stay.

**Tech Stack:** Svelte 5 + TypeScript (site, vitest + jsdom). Headless Edge for the screenshot and stability checks.

**Spec:** [docs/superpowers/specs/2026-11-04-plan-4b-part-1-design.md](../specs/2026-11-04-plan-4b-part-1-design.md): Goal 5, Anti-goals, section "4b-3", and "Claude's calls" (read all of them first). Project spec: Reveal, in [the design](../specs/2026-10-23-whats-the-play-design.md). Structure prototype: `.superpowers/brainstorm/3699-1793821870/content/reveal-proto.html` ("Split at the difference").

**Plan reviews (2026-11-06), both "ready after fixes", all folded in:**
- **Technical:** 1 blocker, 6 should-fix.
  - The blocker: step frames have no `at`, so the split and the chip jumps landed on beat 0 on every real puzzle. Fixed in `frameOf`, with a test on a puzzle with an opening run.
  - The split note now reads the decision that spans the split, so a different target finds its row.
  - Display mode also gates the hover glow and drops a stale preview.
  - The tests check that a display board has no card buttons.
  - The size floor no longer reaches into Board's private `fit`.
  - The page keeps its title after Lock in.
- **Limited:** 9 should-fix.
  - A stop never shows a blank note.
  - The notes add the graveyard, exile, the opponent's hand, untapped lands and copy counts.
  - "On your board only" replaces "on your battlefield only".
  - A creature that stayed home reads "untapped".
  - An order-swap split names both moves.
  - "Timing not recorded" lasts until the play's latest provable step has passed.
  - Sampled cards stay labelled and are left out of the notes.
  - A waiting board says which step it skips.
- **User's rulings (2026-11-06):**
  - Stop only where the differences change; where the boards differ the same way as at the last stop, play goes on.
  - The lines merge back into one board where they meet again. A branch strip beside the boards shows the split and the merge, like a git branch graph.
  - "Timing not recorded" stays on until the latest step the play could have been cast in has passed.
  - Cards stay as big as in play wherever possible (Claude's call 6).

## Claude's calls in this plan (check these)

1. **Where the lines split: the first move that differs, not the first comparison row that isn't "Same".**
   - The lines agree at a path position when both nodes there are payments, or both options read the same (`describeKey`; an `alike` pick counts as its group's first option). A different land tapped never splits, since payment isn't graded.
   - The spec said "the first decision row that isn't the same". Rows can't place a difference in time, and a "Same" row can sit on a different board: two plays in swapped order both read "Same", but the boards between them differ.
   - **They merge back** (user's ruling, replacing the spec's "once split, stay split"). That happens at the first pair of decision boards where the boards match (`endKey`) and the rest of both paths agree move for move. After that they never split again.
2. **The "Both of you" board shows your line.** While joined, the two lines differ at most in which lands paid.
3. **On Lock in, the Reveal starts playing at once** from the start of the turn, at the session's speed.
   - Controls: Restart, Back, Play/Pause, Next, and the speed.
   - **Next** jumps to the next stop and **Back** to the previous one, without animating. (Amendment 6: Next now plays to the next stop.) Play resumes from wherever the Reveal is.
   - In play, Continue resumes and Skip finishes the run, so Play and Next are their counterparts here.
4. **The Reveal replaces the play board.** The locked, frozen board of 4a is gone after Lock in, and Undo and Reset go with it: Lock in is final, as today. The page keeps a top bar with the title, the puzzle pill and the Reveal's controls.
5. **A caption under each board's title:** the "What happened" lines new at the current frame, e.g. "You cast Shock on Grizzly Bears". Without them, nothing on a replayed board says what a step was.
   - The opponent's choices Forge's AI made off the real line keep the log's "(simulated by Forge's AI)" there. That covers what the "Blocks simulated" tag doesn't.
   - A board waiting while the other line plays a step it never reaches reads "This line skips Declare attackers" (the step's name).
6. **Cards stay as big as in play wherever possible** (user, 2026-11-06: the board views and card sizing at the end of 4b-2 are what they want; keep cards big and readable).
   - The branch strip takes the place of play's log column, so the "Both of you" board is exactly as big as the play board.
   - Side by side, each board gets about half the width, so cards shrink. This is the one place the Reveal may make them smaller, and only at a split. While split, every beat keeps the same size, taken from the widest board in the puzzle, as in play.
   - **A size floor decides side by side or stacked.** The boards sit side by side only while their cards stay at least `FLOOR` × the play board's card width. Below the floor they stack, each at full width, so they keep the play size. Side by side, the boards' rails narrow (`compact`) to win back width.
   - `FLOOR` starts at the proposed 0.75. The card-size gate measures it on real puzzles, and the user sets the final value.
   - **Superseded by Amendment 1** (after Task 4): split boards side by side with no rail, a side column (note, graph, preview) that never moves, `FLOOR` 0.55; split and merge stay.
7. **Note wording:** one fact per line, at most 4 lines and then "And N more differences". The note never says why. "Your board" is your line's board and "the expert's" is the expert's; the player's seat is "you" on one and the expert on the other.
   - "Life: 20 on your board; 18 on the expert's" / "The opponent's life: 18 on your board; 17 on the expert's"
   - "Untapped lands: 3 on your board; 1 on the expert's" (held-up mana)
   - "The opponent's cards in hand: 2 on your board; 1 on the expert's"
   - "Grizzly Bears: as printed on your board; +1/+1 counter, 3/3 on the expert's"
   - "Grizzly Bears: tapped on your board; untapped on the expert's"
   - "Grizzly Bears: 2 on your board; 1 on the expert's"
   - "Patient Instructor: on the expert's board only"
   - "Shock, in the graveyard: on the expert's board only"
   - When the boards differ only where no line names (the library, the pool): "The boards also differ in the library or mana pool".

   A decision's note is its comparison row's note, unchanged. Which land is tapped is never a difference, though how many are untapped is. Sampled and hidden cards are left out (the board marks sampled cards "simulated").
8. **The decision rows** have one column per comparison row, in the comparison's order, with the step name above.
   - Each column has a You chip, an Expert chip ("—" when that side has none) and the result pill.
   - The row's note is the chips' tooltip, and clicking a chip shows the note under the boards.
   - 4a's "The expert's line" list goes: the Expert row replaces it.
9. **Groups also break where the phase moves on without a boundary step** (an edge with no steps). Real format-2 puzzles always have the steps, so this only keeps the alignment sane on synthetic data.
10. **The branch strip** has one dot per stop, top to bottom in turn order: one lane while joined, two after a split (yours left, the expert's right), meeting again where the lines merge. Each dot is labelled with its step's name, its notes are its tooltip, and clicking it jumps there. The current dot is highlighted. The strip scrolls on its own and is drawn with plain Svelte SVG markup.

## Global Constraints

- **CLAUDE.md:**
  - Tests first, with small synthetic fixtures (`TST`); tests never read `data/`.
  - No set code in source. Comments explain why, never restate the code.
  - No new dependency.
- **Site safety:**
  - Puzzle content renders as text only (no `innerHTML`, `{@html}` or similar).
  - Images only from `cards.scryfall.io` and `backs.scryfall.io`.
  - The CSP (`site/vite.config.ts`, `style-src 'self'`) holds: style through Svelte's `style:` and `el.animate`, never a `style` attribute in markup. SVG geometry attributes (`cx`, `y1`) are attributes, not style.
- **Anti-goals (spec):**
  - Notes state facts side by side, never a cause. No "so", "because", "too late", "was the difference", "better", "should".
  - No timing the data doesn't prove shown as fact. Hence the "Timing not recorded" label.
  - No game rules in the browser.
  - No board that jumps.
  - No tedium: adjustable speed, Next skips ahead, and a difference that hasn't changed doesn't stop play.
- **Layout stability (docs/workflow.md):** no beat changes any board's size, position or card width except a split or a merge, and the side column never moves (Amendment 1). Check at 2000×1064, 1600×1000, 1280×720, 1000×900, and at scale 1.5.
- **Card size (user, 2026-11-06; docs/workflow.md):**
  - The play board's look and card sizing from the end of 4b-2 stay exactly as they are; Task 3 must not change them, and its stability check proves it.
  - The Reveal's boards are as big as the size floor allows. Readability beats fitting two boards on one screen.
- **Line endings:** LF.
- **Models:** implementers and per-task reviewers on Sonnet. Plan reviews, the Limited review and the final review on Opus.
- **UI briefs:** the visual references are the prototype above (structure) and [docs/mockups/arena/](../../mockups/arena/) (the look). The implementer and the controller look at headless-Edge screenshots of real puzzles before the user does.
- **Run the site checks with** `cd site && npx vitest run && npx svelte-check`. Expected: all pass, 0 errors.

## Review Focus

The inputs most likely to break the Reveal that no task's main tests exercise. Each one's test is added to the task that owns it.

1. **A real puzzle's opening run.** Step frames carry no decision, and the Reveal must still open joined and split only at the first differing move. *Task 2: `opens joined on a puzzle with an opening run`.*
2. **You locked in before the end of the turn.** Your board holds its last board, labelled "You locked in here", while the expert's plays on. *Task 2: `locks in early`.*
3. **The same plays in another order.** It splits at the first move, the note names both moves, and the boards merge once the lines meet. *Task 2: `splits on an order swap, names both moves, and merges where the lines meet`.*
4. **A difference that persists.** A creature cast in main 1 on one line only differs at every later step; play stops once, not at each. *Task 2: `stops where the differences change, not at every step`.*
5. **A chip or dot jump, then Play.** The boards jump with no slide from a far board, and Play goes on from there. *Task 4: `a chip jumps to its decision at once, and Play goes on from there`; the slide in the screenshot step.*

---

### Task 1: Each line's frames, and the two lines in step

**Files:**
- Create: `site/src/lib/reveal.ts`
- Test: `site/src/lib/reveal.test.ts`
- Read:
  - `site/src/lib/play.ts`: `frames` ~line 99, `boundaryStep` ~108, `pausesAfter` ~118, `logLines` ~234.
  - `site/src/lib/walk.ts`: `forced` ~180, `nodesOf` ~159.
  - `site/src/components/Board.svelte`: `take` ~136–166, which slices a run's frames and passes `lead`. `lineFrames` mirrors it, run by run.

**Interfaces:**
- Consumes: `frames`, `pausesAfter`, `boundaryStep`, `logLines`, `type Frame` (play.ts); `forced`, `nodesOf` (walk.ts); `phaseStep` (text.ts).
- Produces:
  ```ts
  export type Pause = "step" | "hold" | "stop";
  // `at`: on the board of a node where the line decides, that node's path position. `decision`: the path position of
  // the decision whose run this frame plays (undefined in the opening). `caption`: "What happened" lines new at this frame.
  export type LineFrame = Frame & { at?: number; decision?: number; pause: Pause; caption: string[] };
  export function lineFrames(p: Puzzle, path: number[]): LineFrame[];
  // `end`: the pair is its merged rank's last. `rank`: that rank, so the timeline can name a step one side skips.
  export type Paired = { you: number; expert: number; pause: Pause; end: boolean; rank: number };
  export function inStep(you: LineFrame[], expert: LineFrame[]): Paired[];
  export const rankStep = (rank: number) => Math.floor(rank / 4); // the STEPS index a rank is in
  ```

**`lineFrames`:**
- A position is *auto* when its node is a `payment` or `forced(node)` returns an option; every other position is a *decision*. This is the same rule for both lines: the site takes exactly these by itself in play.
- With decision positions d₀ < d₁ < …, the line is a sequence of runs, as play shows them:
  - run 0 is `frames(p, path.slice(0, d₀), 0)`;
  - run k is `frames(p, path.slice(0, d_k), d_{k−1})`;
  - the last run is `frames(p, path, d_last)`.

  A run from position 0 other than the first drops the root's frames, as `take` does: `.slice(lead)` with `lead = frames(p, [], 0).length - 1`. Elsewhere `lead` is 0.

  With no decisions at all, the line is one run, `frames(p, path, 0)`.
- **Fields:**
  - `at`: run k's last frame (a node's own board) gets `at = d_k`. The path's last frame has none.
  - `decision`: every frame of run k > 0 gets `decision = d_{k−1}`.
- **`pause`:** a run's last frame is `"stop"`. Any other frame j is `pausesAfter(run, j, start)`, with `start` the run's source node's state (undefined for run 0). It is `"stop"` where that holds, else `"step"`. The opening run, and a last run that ends at an `end` node, are *watched* runs, as in play: their `"stop"`s become `"hold"`, except their last frame.
- **`caption`:** the non-heading lines of the line's log at this frame that the previous frame's log lacked, past their longest common prefix.
  - The log at run 0's frame j is `logLines(p, prefix_0, { from: 0, i: j })`.
  - The log at run k's frame j is `logLines(p, prefix_k, { from: d_{k−1}, i: j + lead })`.
  - At any run's last frame, it is `logLines(p, prefix_k)`.

**`inStep`** (both lists start at the boards where the lines split):
- **Groups:** a frame j > 0 starts a new group when `boundaryStep(f)` is set or `phaseStep(f.view.phase)` is later than the previous frame's.
- **Rank:** a group's rank is its first frame's, `4 * phaseStep(view.phase) + sub`. `sub` is 1 for an `attackers` boundary, 2 for `blockers` or a first-strike `damage`, 3 for other `damage`, and 0 otherwise. A group whose rank isn't above the one before it joins that one. "Group" below means after this joining.
- **Merging by rank:**
  - A rank both lines have pairs their frames one by one. The shorter side holds its last frame.
  - A rank only one side has pairs its frames with the other side's current frame.
- **`end`:** the last pair of each merged rank.
- **`pause` of pair k** (from the frames alone; the timeline adds difference stops):
  - `"stop"` if a side that moved at k reached a frame whose own `pause` is `"stop"`, and that frame is a decision board (`at` set) or not the last of its line's group.
  - `"stop"` if `end` holds and a side that reached its current frame within this rank has that frame at `"stop"`. A line's stop before a boundary waits for the other line. A line that finished earlier doesn't stop every later rank.
  - Otherwise `"hold"` if a side that moved reached a `"hold"` frame, else `"step"`.
  - The last pair is always `"stop"`.

- [ ] **Step 1: Write the failing tests** in `site/src/lib/reveal.test.ts`. A local `lf(phase, kind?, extra?)` builds a `LineFrame`: `view({ phase })`, `step` of that kind with `diff: {}`, `pause: "step"`, `caption: []`.

```ts
const state = (id: number) => fixture.nodes.find((n) => n.id === id)!.state; // fixture.ts's `node` is a builder

it("gives each decision node its own frame, at the position decided there, and each run its decision", () => {
  const fs = lineFrames(fixture, fixture.expert_path);
  expect(fs.map((f) => f.at)).toEqual([0, 1, 2, 5, 7, 9, 10, undefined]);
  expect(fs.map((f) => f.decision)).toEqual([undefined, 0, 1, 2, 5, 7, 9, 10]);
  expect(fs.at(-1)!.view).toBe(state(20));
  expect(fs.map((f) => f.pause)).toEqual(Array(8).fill("stop"));
});

// root_start UPKEEP; root_steps: DRAW (draws Elk), MAIN1 (phase only). Node 0 (MAIN1, pass or activate) passes to the
// end node 1 with steps MAIN2 (your life 19) and END_OF_TURN (life 18).
it("plays the steps before each decision board, pausing as play does, and holds in watched runs", () => {
  const fs = lineFrames(stepsPuzzle, [0]);
  expect(fs.map((f) => f.view.phase)).toEqual(["UPKEEP", "DRAW", "MAIN1", "MAIN2", "END_OF_TURN", "END_OF_TURN"]);
  expect(fs.map((f) => f.at)).toEqual([undefined, undefined, 0, undefined, undefined, undefined]);
  expect(fs.map((f) => f.pause)).toEqual(["step", "step", "stop", "hold", "step", "stop"]);
});

it("captions each frame with the log lines new at it, and all of them together are the whole log", () => {
  const fs = lineFrames(castPuzzle, [0]); // a pass that resolves Bears (play.test.ts's `edge` shape)
  expect(fs.flatMap((f) => f.caption)).toEqual(logLines(castPuzzle, [0]).filter((l) => !l.heading).map((l) => l.text));
  expect(fs.find((f) => f.step?.kind === "resolve")!.caption).toContain("Bears resolves");
});

it("pairs the lines by step: a combat only you had waits on the expert's board, and both meet at main 2", () => {
  const you = [lf("MAIN1"), lf("MAIN1"), lf("BEGIN_COMBAT", "phase"), lf("DECLARE_ATTACKERS", "attackers"), lf("DECLARE_BLOCKERS", "blockers"), lf("COMBAT_DAMAGE", "damage"), lf("MAIN2", "phase"), lf("MAIN2")];
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("MAIN1"), lf("MAIN2", "phase"), lf("END_OF_TURN", "phase")];
  const out = inStep(you, expert);
  expect(out.map((x) => [x.you, x.expert])).toEqual([[0, 0], [1, 1], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 3], [7, 3], [7, 4]]);
  expect(out.map((x) => x.end)).toEqual([false, false, true, true, true, true, true, false, true, true]);
  expect(rankStep(out[4].rank)).toBe(phaseStep("DECLARE_ATTACKERS"));
});

it("moves a line's stop before a boundary to the end of the group, where both wait", () => {
  const you = [lf("MAIN1"), lf("MAIN1", undefined, { pause: "stop" }), lf("MAIN2", "phase")];
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("MAIN1"), lf("MAIN2", "phase")];
  expect(inStep(you, expert).map((x) => x.pause)).toEqual(["step", "step", "stop", "stop"]);
});

it("stops at a decision board mid-group", () => {
  const you = [lf("MAIN1"), lf("MAIN1", undefined, { at: 3, pause: "stop" }), lf("MAIN1"), lf("MAIN2", "phase"), lf("MAIN2")];
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("MAIN1"), lf("MAIN2", "phase"), lf("MAIN2")];
  expect(inStep(you, expert).map((x) => x.pause)).toEqual(["step", "stop", "step", "step", "stop"]);
});

it("doesn't stop every later rank for a line that finished early", () => {
  const you = [lf("MAIN1"), lf("MAIN1", undefined, { pause: "stop" })]; // locked in: its last frame stops
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("BEGIN_COMBAT", "phase"), lf("MAIN2", "phase"), lf("MAIN2")];
  expect(inStep(you, expert).map((x) => x.pause)).toEqual(["step", "stop", "step", "step", "stop"]);
});
```

`stepsPuzzle` and `castPuzzle` are built in the test file, as described in the comments, with play.test.ts's `step` and `edge` helpers copied locally. Node 0 of `stepsPuzzle` gets a second option (`activate`, to the same end node) so it is a decision.

- [ ] **Step 2: Run** `cd site && npx vitest run src/lib/reveal.test.ts`. Expected: FAIL (no module `./reveal`).
- [ ] **Step 3: Implement `lineFrames` and `inStep`** in `site/src/lib/reveal.ts`. Comment why runs mirror `take` (the Reveal shows the boards play showed). Also comment why a line's stop before a boundary is deferred.
- [ ] **Step 4: Run the site checks** (Global Constraints). Expected: all pass.
- [ ] **Step 5: Commit** `feat(site): each line's Reveal frames and the two lines in step`.

### Task 2: The timeline: split, merge, notes, labels, jumps

**Files:**
- Modify:
  - `site/src/lib/reveal.ts`;
  - `site/src/lib/compare.ts`: export `endKey`, ~line 242, unchanged;
  - `site/src/lib/text.ts`: export `SLOT_ORDER = SLOTS.map(([slot]) => slot)`, ~line 172.
- Test: `site/src/lib/reveal.test.ts`
- Read:
  - `site/src/lib/compare.ts`: `decisions` ~81, `compare` ~295 (`rows`, `blocksReal`), `Row`, `Decision` (`step`, `fits`).
  - `site/src/lib/text.ts`: `describeKey` ~263, `describe` ~261, `cardText` ~124, `slotOf` ~204, `STEPS` ~150, `find`.

**Interfaces:**
- Consumes: Task 1's `lineFrames`, `inStep`, `rankStep`, `LineFrame`, `Pause`; `compare`, `decisions`, `endKey`, `type Row`, `type Decision` (compare.ts); `describe`, `describeKey`, `cardText`, `slotOf`, `SLOT_ORDER`, `STEPS` (text.ts).
- Produces:
  ```ts
  export type Side = "you" | "expert";
  // `captions`: extra caption lines for a board that waits (a step it skips).
  export type Beat = { you: number; expert: number; split: boolean; pause: Pause; notes: string[]; tags: Record<Side, string[]>; captions: Record<Side, string[]> };
  export type Timeline = { you: LineFrame[]; expert: LineFrame[]; beats: Beat[]; rows: Row[] };
  export function timeline(p: Puzzle, userPath: number[]): Timeline;
  export function boardNotes(p: Puzzle, you: View, expert: View): string[];
  export function frameOf(frames: LineFrame[], step: number): number;
  export function beatOf(t: Timeline, side: Side, step: number): number; // a decision's beat; `step` is Decision.step
  export const MATCHED = "You and the expert made the same plays all turn";
  export const MERGED = "Your line and the expert's meet again here";
  export const ELSEWHERE = "The boards also differ in the library or mana pool";
  export const LOCKED = "You locked in here", SIMULATED = "Blocks simulated", UNTIMED = "Timing not recorded";
  ```

**`frameOf(frames, step)`:** the first index whose `at` is defined and `>= step`, else the last index. Step frames carry no `at`, so only decision boards count.

**`timeline`:**
- **Agreement** at position i (Claude's call 1):
  - both nodes are payments; or
  - both options' `describeKey` (an `alike` pick read as its group's first option) are equal.
- **The split position** `s`: the first position where the paths disagree. If one path is a prefix of the other, `s` is the shorter path's length. If both paths have the same length and agree throughout, the lines never split.
- **Joined beats before the split:** with `uS = frameOf(you, s)` and `eS = frameOf(expert, s)`, beat k < uS is `{ you: k, expert: min(k, eS), split: false }`, with the `you` frame's pause.
- **The split beat** is beat uS. Its pause is `"stop"`.
  - **Its notes** start with the two moves, `You: ${describe(your option at s)}. The expert: ${describe(theirs)}`. A side whose path ended there reads `locked in`.
  - Then come the notes of the rows whose decision on either side spans `s`: the last decision on that side with `step <= s`. Rows with status `"same"` and empty notes are skipped.
- **The split beats:** from there, `inStep(you.slice(uS), expert.slice(eS))`, with indexes shifted back.
- **Merging:** check each split pair `(iu, ie)` in order. The lines merge there if:
  - both frames are decision boards (`at` set);
  - `endKey(p, youView) === endKey(p, expertView)`;
  - `userPath.slice(at_u)` and `p.expert_path.slice(at_e)` have equal length and agree at every position.

  If so, that beat and every one after are joined (`split: false`), walking both lines' remaining frames one by one: `you` from `iu`, `expert` from `ie`, the shorter holding its last frame. The merge beat stops with notes `[MERGED]`. The lines never split again after a merge.
- **A timeline that never splits** is the `you` frames alone, each beat `{ you: k, expert: min(k, last expert index), split: false }`. The last beat's notes are `[MATCHED]`, plus an "Untapped lands" line when the end boards' untapped-land counts differ.
- **Difference stops while split** (user's ruling): at a pair that ends a rank, where `endKey` differs, compute `boardNotes`.
  - The beat becomes `"stop"` only if that list differs from the notes of the last difference stop (none before the first). Otherwise it keeps `inStep`'s pause.
  - A stop's notes are never empty. If `endKey` differs but `boardNotes` is empty, the line is `[ELSEWHERE]`.
- **Decision notes:**
  - A side reaching `frameOf(side, d.step)` for one of its decisions `d` adds that decision's row note (status not `"same"`, note not empty).
  - A forced empty attack has no frame of its own, so `frameOf` gives its note to the next decision board.
  - A decision note makes the beat `"stop"`.
  - Duplicate lines in one beat are dropped.
- **Captions:** `captions[side]` gets `This line skips ${STEPS[rankStep(rank)].arena}` on beats where that side holds through a rank only the other side has.
- **Tags:**
  - **`LOCKED`** (on `tags.you`): beats where `you` is the line's last frame and the user's last node isn't `end`.
  - **`SIMULATED`** (on `tags.you`): when `compare(...).blocksReal` is false, from the first `you` frame with a `blockers` step (its own or merged) on.
  - **`UNTIMED`** (on `tags.expert`; user's ruling): for each of the expert's casts and activations D with `fits.length >= 2`, it goes on the expert beats:
    - starting at the first expert frame whose `decision` is `D.step`, or a position D folds in (a target) before the next priority choice;
    - ending at the first expert frame whose slot comes after D's last fitting slot, in `SLOT_ORDER`. A frame with no slot (cleanup) counts as after.
- **`beatOf(t, side, step)`:** the first beat whose `side` index is `>= frameOf(t[side], step)`.

**`boardNotes`:**
- **What is compared:**
  - lands are read untapped (as `endKey`), though the untapped-land count is its own line;
  - sampled and hidden cards are left out;
  - the seat `expert` is the player in both games (Claude's call 7).
- **Lines, in this order:**
  1. **Life:** "Life: A on your board; B on the expert's", then "The opponent's life: …".
  2. **Your untapped lands:** "Untapped lands: A on your board; B on the expert's". These are non-creature lands, by the card data's `land`.
  3. **The opponent's hand size:** "The opponent's cards in hand: …".
  4. **Cards by name and zone:** your seat then the opponent's; names sorted; zones in the order battlefield, hand, graveyard, exile.
     - **Labels:** an opponent's card is prefixed "The opponent's ". A zone other than the battlefield is added as ", in hand", ", in the graveyard" or ", in exile".
     - **On one board only:** "Name[, zone]: on your board only" / "…: on the expert's board only".
     - **Different counts:** "Name[, zone]: 2 on your board; 1 on the expert's".
     - **Same count, different states** (battlefield only): "Name: X on your board; Y on the expert's".
       - Each copy reads as its `cardText` details, the part in parentheses.
       - A copy with none reads "untapped" if some copy of that name on either board is tapped, else "as printed".
       - Several copies are sorted and joined with " and ".
- **Cap:** more than 4 lines become the first 4 plus "And N more differences".

- [ ] **Step 1: Write the failing tests** in `reveal.test.ts`:

```ts
const t = (path: number[]) => timeline(fixture, path);
const sides = (x: Timeline) => x.beats.map((b) => [b.you, b.expert, b.split]);

it("never splits on the expert's own line, and says the plays matched", () => {
  const x = t(fixture.expert_path);
  expect(x.beats.every((b) => !b.split)).toBe(true);
  expect(x.beats.at(-1)!.notes).toEqual([MATCHED]);
});

it("never splits over a payment: the same plays with the other Mountain tapped", () => {
  const x = t([1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0]);
  expect(x.beats.every((b) => !b.split)).toBe(true);
  expect(x.beats.at(-1)!.notes).toEqual([MATCHED]);
});

it("splits at the first move that differs and moves the lines in step after it", () => {
  const x = t([1, 1, 0]); // Mountain, then pass instead of Shock, then no attack
  expect(sides(x)).toEqual([[0, 0, false], [1, 1, true], [1, 2, true], [1, 3, true], [1, 4, true], [2, 5, true], [2, 6, true], [3, 7, true]]);
  expect(x.beats[1].pause).toBe("stop");
  expect(x.beats[1].notes[0]).toMatch(/^You: .*\. The expert: .*Shock/);
  expect(x.beats[1].notes.join("\n")).toMatch(/^Only the expert: Cast .*Shock/m);
});

it("opens joined on a puzzle with an opening run", () => {
  // stepsPuzzle (Task 1) with the expert's line through node 0's second option: they split at node 0, after the opening.
  const x = timeline({ ...stepsPuzzle, expert_path: [1] }, [0]);
  expect(x.beats.findIndex((b) => b.split)).toBe(2); // the opening's two frames are joined; node 0's board splits
  expect(beatOf(x, "expert", 0)).toBe(2);
});

it("splits on an order swap, names both moves, and merges where the lines meet", () => {
  const x = t([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]); // Shock, then Mountain: both reach node 9
  expect(sides(x)).toEqual([[0, 0, true], [1, 1, true], [2, 2, true], [3, 3, false], [4, 4, false], [5, 5, false], [6, 6, false], [7, 7, false]]);
  expect(x.beats[0].notes[0]).toMatch(/^You: .*Shock.*\. The expert: .*Mountain/);
  expect(x.beats[3].notes).toEqual([MERGED]);
});

it("stops where the differences change, not at every step", () => {
  // twoLines: node 0 (MAIN1, Bears in hand) casts Bears (steps: cast, resolve), or passes. Both lines then pass through
  // MAIN2 and END_OF_TURN steps that each take 1 of the opponent's life, so each keeps its frame.
  const x = timeline({ ...twoLines, expert_path: [0, 0] }, [1]);
  expect(x.beats[2].pause).toBe("stop"); // Bears resolved: the first difference
  expect(x.beats[2].notes).toContain("Grizzly Bears: on the expert's board only");
  expect(x.beats[3].pause).not.toBe("stop"); // main 2: the same difference
});

it("locks in early: your board holds its last board, labelled, while the expert's plays on", () => {
  const x = t([1]);
  const last = x.beats.at(-1)!;
  expect([last.you, last.expert]).toEqual([1, 7]);
  expect(last.tags.you).toContain(LOCKED);
});

it("finds each side's decision beat", () => {
  const x = t([1, 1, 0]);
  expect(beatOf(x, "expert", 5)).toBe(3); // the Adventure cast at node 9
  expect(beatOf(x, "you", 2)).toBe(5); // no attack, at node 45
});

it("tags the expert's unproven timing from the play until its last fitting slot has passed", () => {
  const p = { ...fixture, timing: { "1": ["main1", "before_blocks"] } }; // the Shock
  const x = timeline(p, [1, 1, 0]);
  const tagged = x.beats.filter((b) => b.tags.expert.includes(UNTIMED)).map((b) => b.expert);
  expect(new Set(tagged)).toEqual(new Set([2, 3, 4, 5])); // nodes 6, 9, 13, 35; node 14 is at blocks
});

it("words the boards' differences as facts side by side", () => {
  const cards = { "Grizzly Bears": info("Grizzly Bears"), "Patient Instructor": info("Patient Instructor", "1", "3") };
  const p = puzzle([node(0, "end", view())], { cards });
  const you = view({ opponent: { life: 18 }, expert: { battlefield: [card(4, "Grizzly Bears")] } });
  const expert = view({ opponent: { life: 17 }, expert: { battlefield: [card(4, "Grizzly Bears", { counters: { P1P1: 1 }, power: 3, toughness: 3 }), card(7, "Patient Instructor", { power: 1, toughness: 3 })] } });
  expect(boardNotes(p, you, expert)).toEqual([
    "The opponent's life: 18 on your board; 17 on the expert's",
    "Grizzly Bears: as printed on your board; +1/+1 counter, 3/3 on the expert's",
    "Patient Instructor: on the expert's board only",
  ]);
});

it("words counts, zones and a creature that stayed home", () => {
  const cards = { "Grizzly Bears": info("Grizzly Bears"), Shock: { ...info("Shock"), power: [""], toughness: [""] } };
  const p = puzzle([node(0, "end", view())], { cards });
  const shock = card(3, "Shock", { power: 0, toughness: 0 });
  const you = view({ expert: { battlefield: [card(4, "Grizzly Bears"), card(5, "Grizzly Bears")], hand: [shock] } });
  const expert = view({ expert: { battlefield: [card(4, "Grizzly Bears")], graveyard: [shock] } });
  expect(boardNotes(p, you, expert)).toEqual([
    "Grizzly Bears: 2 on your board; 1 on the expert's",
    "Shock, in hand: on your board only",
    "Shock, in the graveyard: on the expert's board only",
  ]);
  const tapped = view({ expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true })] } });
  expect(boardNotes(p, tapped, view({ expert: { battlefield: [card(4, "Grizzly Bears")] } }))).toEqual(["Grizzly Bears: tapped on your board; untapped on the expert's"]);
});

it("counts untapped lands but never words which land is tapped, and caps the note at four lines", () => {
  const p = puzzle([node(0, "end", view())], { cards: { Mountain: { ...info("Mountain"), land: true }, Forest: { ...info("Forest"), land: true } } });
  const lands = (tapped: number) => view({ expert: { battlefield: [land(11, "Mountain", { tapped: tapped === 11 }), land(12, "Forest", { tapped: tapped === 12 })] } });
  expect(boardNotes(p, lands(11), lands(12))).toEqual([]);
  expect(boardNotes(p, lands(11), lands(0))).toEqual(["Untapped lands: 1 on your board; 2 on the expert's"]);
  const six = view({ expert: { battlefield: ["A", "B", "C", "D", "E", "F"].map((n, i) => card(30 + i, n)) } });
  const notes = boardNotes(p, six, view());
  expect(notes).toHaveLength(5);
  expect(notes[0]).toBe("A: on your board only");
  expect(notes[4]).toBe("And 2 more differences");
});

it("leaves sampled and hidden cards out of the notes", () => {
  const p = puzzle([node(0, "end", view())]);
  const you = view({ expert: { exile: [card(41, "Island", { sampled: true })] }, opponent: { hand: [hidden(21)] } });
  expect(boardNotes(p, you, view({ opponent: { hand: [hidden(21)] } }))).toEqual([]);
});

it("never gives a reason in any note", () => {
  for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]])
    for (const b of t(path).beats) for (const n of b.notes) expect(n).not.toMatch(/\b(so|because|too late|was the difference|better|should)\b/i);
});
```

`twoLines` is built in the test file as its comment says, with a Grizzly Bears card entry. The pass is option 1 of node 0, and node 0's cast leads to a pass-only node, then the end.

- [ ] **Step 2: Run** `cd site && npx vitest run src/lib/reveal.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `timeline`, `boardNotes`, `frameOf`, `beatOf` and the constants. Export `endKey` and `SLOT_ORDER` unchanged in behaviour. The Shock-first path walks nodes 0, 1, 5, 7, 9, 12, 13, 17, 35, 14, 19 to 20; the payment path walks 0, 2, 6, 8, 11, 23, 24, 25, 26, 27, 15, 16 to 44.
- [ ] **Step 4: Run the site checks.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(site): the Reveal's timeline: split, merge, notes and labels`.

### Task 3: Board's display mode

**Files:**
- Modify: `site/src/components/Board.svelte`
- Test: `site/src/components/Board.test.ts`
- Code locations in Board.svelte:
  - props ~line 20;
  - `run`/`view`/`log` ~33–39;
  - `moveTo` ~59;
  - the opening `$effect.pre` ~81–90;
  - `hovered`/`preview` ~119;
  - `take` ~136;
  - the option deriveds ~222–245;
  - `pick` ~267;
  - `glow` ~293, `playable` ~301, `unpayable` ~306, `drag` ~314, `beside` ~355;
  - `zones` ~612–655 (`inert` ~615, `holds` ~623);
  - top bar ~657–664;
  - `.main` `inert` ~668, the centre ~670–674, `.middle` `inert` ~681, `.go` ~705–723;
  - the log ~737–747;
  - `.arena` CSS ~766.

**Interfaces:**
- Consumes: `type Frame` (play.ts).
- Produces: Board's props `show?: { frame: Frame; animate: boolean }` and `compact?: boolean`. `compact` is a narrower rail, used in display mode only; Task 4 sets it. When `show` is set:
  - Board draws `frame.view` with the same layout, `fit` and motion;
  - it renders no top bar, Controls, centre prompts, `.go` buttons or log, and the table takes the log's column;
  - it never calls `take`, and no card has a click handler, drag or gold glow (so Card renders no `<button>` in it);
  - card hover and the hover preview work, and the graveyard and exile piles open their lists (reading cards in a replay);
  - sampled cards keep their "simulated" mark.

  `walk` is still passed (Reveal passes `start(puzzle)`) and is never changed. `speed` is passed too, so slides keep the session's pace.

**Approach:**
- A derived `busy = !!run || !!show` replaces `run` in every guard that hides prompts, glows and handlers:
  - `pass`, `attack`, `noAttack`, `others`, `board`, `items`, `hint`;
  - `glow` and `unpayable` (empty when busy);
  - `playable`, `beside`, `drag`, the zones' `holds`;
  - `take`'s early return;
  - `pick`, which returns undefined.
- `inert` on `.main`, `.middle` and the zones stays `!!run`, so hover works in display mode.
- The opening `$effect.pre` returns at once when `show` is set.
- **The shown frame** is internal `$state.raw`. Raw, because a deep proxy over a View is slow and breaks the identity the motion code compares.
  - An effect on `show` reads the shown frame untracked, clears `hovered` (a hovered card may have left the board, and mouseleave never fires then), and does one of two things:
    - with `animate` true and a frame already shown, `moveTo(shownView, frame, () => (shown = frame))`;
    - otherwise `settle()` and set it directly.
  - `view` reads it when `show` is set. Comment why the frame is copied into state: the snap must measure the old board before it re-renders.

- [ ] **Step 1: Write the failing tests** in Board.test.ts, mounting as the file's existing tests do:
  - `"in display mode draws the given frame and nothing to act with"`:
    - with `show = { frame: { view: <node 9's state>, edge: 0, final: true }, animate: false }`, Giant `[data-card="8"]` and the opponent's Bears C `[data-card="20"]` are drawn;
    - there is no `.controls`, `.log`, `.go-btn`, `.topbar` or `.menu`, and no `[data-card] button`;
    - the passed `walk`'s path is still `[]`.
  - `"in display mode shows the hover preview, and drops it on a new frame"`: `mouseenter` on `[data-card="4"]` gives a `.preview`, and changing `show` to another frame removes it.
  - `"in display mode follows a new frame"`: changing `show` to node 20's state removes `[data-card="20"]` (Bears C died) and draws the Soldier `[data-card="60"]`.
  - `"in display mode keeps a sampled card's mark"`: a frame with a sampled library card shown in exile draws its "simulated" mark.
  - `"compact narrows only the rail"`: the `compact` class is on the board root only when the prop is set, and Board.svelte's `?raw` style narrows the rail's piles and stack card under it.
  - `"in display mode never starts the opening run"`:
    - setup: the fixture with `root_start: view({ phase: "UPKEEP" })` and one `root_steps` phase step to `MAIN1`, shown at node 0's state;
    - with fake timers advanced 5 s, the step ladder's `.now` item is still titled "Main 1", and `walk.path` is still `[]`.
- [ ] **Step 2: Run** `cd site && npx vitest run src/components/Board.test.ts`. Expected: the new tests FAIL, the old ones pass.
- [ ] **Step 3: Implement** the display mode as above.
- [ ] **Step 4: Run the site checks,** then the layout-stability check on the play board over all 43 puzzles at the four window sizes and scale 1.5. Expected: unchanged from 4b-2 (play mode must not move).
- [ ] **Step 5: Commit** `feat(site): Board draws a given frame in display mode`.

### Task 4: The Reveal on the page

**Files:**
- Create: `site/src/components/Reveal.svelte`, `site/src/components/Reveal.test.ts`
- Modify:
  - `site/src/App.svelte`: the puzzle block ~51–56.
  - `site/src/components/Comparison.svelte`: `said`, `stepOf` and `LABEL` ~20–34; the table ~57–70; "The expert's line" ~88–101; styles ~104 on.
- Test: `site/src/components/App.test.ts`, `site/src/components/Comparison.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2's `timeline`, `beatOf`, `Beat`, `Timeline`, `Side`; Task 3's `show` and `compact` props; `SPEEDS`, `type Speed` (play.ts); `start` (walk.ts).
- Produces:
  - `Reveal.svelte` props `{ walk: Walk; speed: Speed (bindable); children?: Snippet }`, with `children` the page title, as Board takes it. Inside, a `jump(beat: number)` function (no slide, stops playing) serves the controls, the chips and Task 5's strip.
  - `Comparison.svelte` props `{ walk: Walk; onjump?: (side: Side, d: Decision | undefined) => void; current?: number }`. `d` is undefined for the held-up column, which jumps to the last beat. `current` is the highlighted column's index into `rows`.

**Reveal.svelte:**
- **Top bar:** the title (`children`), the puzzle pill as Board's ("HOB-009 · Turn 5, your turn"), and the controls.
- **State:**
  - `t = timeline(puzzle, walk.path)`, derived once;
  - `beat` (an index);
  - `playing` (starts true);
  - `animate`;
  - `focus`: a jumped-to row's note, cleared on the next beat.
- **Timer:** an effect as Board's. While `playing`, it waits `SPEEDS[speed]` (on a `"hold"`, `max(2 × SPEEDS[speed], 1200)`), then moves to beat + 1 with `animate = true`. It stops playing on reaching a `"stop"` beat or the last one.
- **Boards:**
  - joined: one display Board titled "Both of you" on the `you` frame;
  - split: "Your turn" on the `you` frame and "Expert's turn" on the `expert` frame.

  Each title is followed by its tags as pills: both sides' tags on the "Both" board. Under the title sit the current frame's `caption`, then the beat's `captions` for that side, as text lines.
- **Side by side or stacked:** by the size floor (Claude's call 6), not a fixed breakpoint.
  - Reveal measures its boards' area width `W` (`bind:clientWidth`).
  - It stacks the split boards when `(W − GAP) / 2 − RAIL_COMPACT < FLOOR × (W − RAIL_FULL)`. Both sides divide by the same column count, so card widths compare as table widths. When stacked, each board gets the full width `W − RAIL_FULL`.
  - `GAP`, `RAIL_FULL` and `RAIL_COMPACT` mirror Board's CSS, as Board's own layout constants do, with a comment saying to change them together.
  - `FLOOR = 0.75`, one named constant, with a comment pointing at docs/workflow.md. The card-size gate sets its final value.
  - Side by side, both Boards get `compact`.
- **The note** (`focus`, else the beat's `notes`) shows between the boards and the controls, as text with `white-space: pre-line`.
- **Controls:**
  - **Restart:** beat 0, and plays.
  - **Back:** the previous `"stop"` beat before the current one, else 0.
  - **Play/Pause.**
  - **Next:** the next `"stop"` beat after the current one, else the last.
  - **Speed:** the `<select>`, bound to `speed`.

  Back, Next, a chip jump and a strip jump set `animate = false` and stop playing.
- **Under the controls:** `<Comparison {walk} onjump current />`.
  - `onjump(side, d)` sets `beat = beatOf(t, side, d.step)` (or the last beat), `focus = that row's note`, `animate = false` and `playing = false`.
  - `current` is the row whose earliest chip beat is the largest one at or before `beat`.

**Comparison.svelte:**
- The header, the end-of-turn table, the counter-target note and the held-up plays stay.
- The `<table>` of rows becomes the decision rows: a horizontally scrolling grid with one column per row and a step name on top (`stepOf`, as now). Under it:
  - a You chip and an Expert chip: buttons whose text is `said(d)`, `title` the row's note, class the row's status; "—" and disabled when that side has none;
  - the result pill (`LABEL`).

  The `current` column gets a gold outline.
- "The expert's line" block goes. Its "simulated" tag is covered by the chip's "Not graded" pill and its note.
- Comparison.test.ts's `.note` pre-line test moves to Reveal.test.ts, as the note's style there.

**App.svelte:** when `locked`, render `<Reveal {walk} bind:speed>{@render title()}</Reveal>` in place of the fieldset and Board. Comparison now renders inside Reveal. The fieldset stays for the unlocked board; 4a's freeze-on-lock tests no longer apply.

- [ ] **Step 1: Write the failing tests.**
  - Reveal.test.ts (fixture walk with path `[1, 1, 0]`, fake timers):
    - `"shows one board, Both of you, then splits into Your turn and Expert's turn"`: beat 0 has one `.reveal-board` whose title is "Both of you". After Next, there are two, titled "Your turn" and "Expert's turn", and the note contains "Only the expert".
    - `"plays at the chosen speed and stops at a stop"`: the Reveal's root `.reveal` carries `data-beat`. It starts at 0. With speed Fast, `vi.advanceTimersByTime(SPEEDS.Fast)` makes it 1. Every fixture beat is a stop (the fixture has no steps), so the Play button then reads "Play", and advancing again leaves it at 1.
    - `"Next and Back jump between stops; Restart goes to the start and plays"`: `data-beat` after each matches the stop indexes of `timeline(fixture, [1, 1, 0]).beats`.
    - `"a chip jumps to its decision at once, and Play goes on from there"`:
      - clicking the Expert chip of the Adventure cast sets `data-beat` to `beatOf(t, "expert", 5)`, with no timer advanced;
      - the expert board draws node 9's cards, and the note is the row's note;
      - Play then advances to the next beat.
      - jsdom has no Web Animations, so whether the jump slides is checked in the screenshot step (the code passes `animate: false`).
    - `"a fully matched turn never splits and says so"`: on `fixture.expert_path`, Next to the last beat. There is one board throughout, and the note is `MATCHED`.
    - `"merges back into one board where the lines meet"`: on the Shock-first path, Next until `data-beat` is 3. There is one board, titled "Both of you", and the note is `MERGED`.
    - `"labels: You locked in here, Timing not recorded"`: on path `[1]`, the last beat's "Your turn" title shows "You locked in here". With `timing: { "1": ["main1", "main2"] }`, the expert's Shock run shows "Timing not recorded".
    - `"keeps the page title and the puzzle pill"`: the title snippet and "TST-001" show in `.reveal`'s top bar.
    - `"the note keeps its line breaks"`: Reveal.svelte's `?raw` style has `white-space: pre-line` on the note.
    - `"a reveal board has no card buttons"`: no `.reveal-board [data-card] button` exists.
    - `"stacks below the size floor"`: `.boards` gets the `stacked` class when `W` is set (by a test hook on the measured width) so the floor fails, and not when it holds. Compute both widths from the constants in the test.
  - App.test.ts:
    - Replace "Lock in freezes the board", "Lock in refuses a drop", "Lock in freezes the lands" and "drops the centre Lock in once the play is locked" with one test, `"Lock in replaces the board with the Reveal"`. After Lock in there are no Undo, Reset or "Lock in my play" buttons, a `.reveal` section shows, and "Matched N of M" still shows.
    - Keep "the expert's own line matches in full" with its Matched check.
  - Comparison.test.ts: `"one column per row, each chip calls onjump with its side and decision"`, mounting Comparison with a spy.
- [ ] **Step 2: Run** `cd site && npx vitest run`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** Reveal.svelte, the Comparison changes and App's switch. Style from docs/mockups/arena/ and Board's tokens (`--panel`, `--gold`, `--line`, `--diff`). Titles and tags follow the prototype's board headers. Leave the strip's column empty at its final width (Task 5 fills it), so the floor math is already final.
- [ ] **Step 4: Run the site checks.** Expected: all pass, 0 errors.
- [ ] **Step 5: Screenshot check (implementer, then controller).** Headless Edge at 1600×1000 on HOB-009 and HOB-003, locked in at once (the user's line ends at the first decision, so it splits there). Capture:
  - the first beat;
  - the split beat;
  - a combat stop;
  - the last beat.

  Compare with the prototype and docs/mockups/arena/. Check that a Next or chip jump doesn't slide. Then at 1000×900: stacked or side by side as the floor says, and nothing overlaps.
- [ ] **Step 6: Commit** `feat(site): the Reveal replays both lines after Lock in`.

### Amendment 1 (2026-11-06, after Task 4): side by side, and a layout that holds still

**Why.** Task 4 built call 6 as written, and it can't do what the mockup does: side by side, each board kept a narrowed rail and got about 0.44× the play card width, so `FLOOR = 0.75` never held and every split stacked. Stacked, the note sat about a screen and a half below the first board. **User, 2026-11-06:** side by side, as in the mockup; win the width back from the rail and the empty room, and move the hover preview out of the board. Same goals as before: card size as stable as possible, and **a board's size and layout stable at all times unless the window changes** (now in docs/workflow.md, "Battlefield cards as big as possible").

**Reviews (2026-11-06), both "ready after fixes", folded in below.** Technical: 1 blocker (the floor math left out `.table`'s padding and the lane's gap, so 1280×720 fell under 0.55), 8 should-fix (LANE circular, stacked width at ≤1200px, heads and captions moving boards, the counts line over the battlefield, motion's `data-zone` keys, the preview off-screen and stale, the measured element, the tests that break). Limited: 6 should-fix (heads and captions, the note's height, targets on the stack, legibility at about 0.57×, graveyard and exile, tags per side).

**What changes (replaces call 6's last three bullets and Task 4's "Side by side or stacked"):**

1. **Split and merge stay (user, 2026-11-06, answering the reviews).** While the lines are joined, one "Both of you" board at the play size; at the split it becomes "Your turn" and "Expert's turn" side by side; where the lines meet it merges back into one. The two boards' cards are smaller (about 0.6×) and the joined board's are play size (user: "big when joined"), so **card size changes at a split and a merge, and nowhere else**.
   - The split stop's heads carry "Lines split here"; the merge keeps its `MERGED` note.
   - **Tags per side** while split: each board shows only its own side's tags (`LOCKED` on yours, `UNTIMED` on the expert's). The joined board shows both sides' tags, as now.
   - At the split, the expert's tapped lands can change though nothing else did: while joined, the board shows your land taps (call 2). Expected; payment isn't graded.
   - While split, the two boards share one card width for every split beat, from the widest board in the puzzle, as in play.
2. **The side column stays at the right, 18rem, joined or split:** `[board]  [side]` joined, `[Your turn][Expert's turn]  [side]` split, so the note and the graph never move. The side column is `position: sticky; top: 0`, so it stays in view while the page scrolls. It holds, top to bottom: the note, then the branch graph (Task 5, which scrolls and pans on its own), with the hover preview drawn over the graph. The graph's left lane is yours and its right lane the expert's, matching the boards.
   - **The note in three columns (user, 2026-11-06):** a board difference reads as a row "your value · the fact · the expert's value", e.g. "20 · Life · 18", "untapped · Grizzly Bears · tapped", "— · Patient Instructor · on the board", under a header row "Your board · · Expert's". This changes call 7's wording for board differences only: `boardNotes` returns structured rows (`{ fact, you, expert }`) and the note renders them as a three-column grid, text only; the "And N more differences" line, `ELSEWHERE`, `MATCHED`, `MERGED` and a decision's row note stay single lines. reveal.ts's note tests change with it (each row's three parts, same facts as now).
   - **The note** has a fixed height of about 5 lines (4 facts and "And N more") and scrolls inside, so nothing under it moves. A chip's note (call 8) lands in this same box.
3. **The hover preview moves to the side column**, for every Reveal board (joined or split). Board gets `onpreview?: (src: string | null) => void`; with it, Board reports the hovered card and draws no preview of its own, and calls `onpreview(null)` wherever it drops `hovered` today (a new frame, Board.svelte ~100–110, and on leave). The opened lists of the counts line (item 4) feed the preview too.
4. **While split, the boards (`compact`) drop the rail.** The joined board keeps play's rail.
   - **Counts line:** library, graveyard and exile for each seat become a counts bar of fixed height above Board's table (the opponent's then yours: "Opponent: Library 31 · Graveyard 2 · Exile 0", "You: …"), outside the battlefield so `fit` is unchanged. Each count opens its list on click (a compact variant of `.zone-list`'s CSS). Each count keeps its zone's `data-zone` key (`{seat}-library`, `{seat}-graveyard`, `{seat}-exile`), so draws, deaths and exiles still glide (motion.ts `glide` ~136–148); a ghost flying to a count travels to its centre without scaling (a text span would stretch it).
   - A count whose value differs from the other board's at the same beat is tinted `--diff` (Reveal passes the differing zone keys, e.g. `differs: string[]`), so a difference past the note's 4 rows still shows. The note already names graveyard and exile cards.
   - **Stack lane:** a lane of fixed width at each board's right edge, present on every split beat whether or not the stack is empty. It exists so the stack shows and Arrows (Arrows.svelte ~17 reads `.stack-card`) keeps its source; display mode's motion follows `[data-card]` only. Each stack item shows its card and a short text label under it: "→ Ravening Warg" (its targets, by name), or "Trigger" for an ability with no target. `LANE` is set from the window alone, `calc(var(--pile) * 0.9)` of the compact `--pile` (`clamp(2.4rem, 6.5vh, 4.6rem)`), plus an 8px gap; Reveal's TS mirrors it as a function of `vh`, as `rail` does.
   - Compact `.table` side padding is 6px (play's is 14px).
5. **Legibility at about 0.6× (Limited).** In `compact`, these overlays keep a minimum size that doesn't scale with the card (a named px floor, about 11px text): current P/T on every creature, counter badges, copy counts ("x2"), attacking and blocking markers, and damage marked. The tapped rotation and attached Auras and Equipment stay as in play. Where an overlay doesn't exist yet (e.g. P/T on an unmodified creature), add it in compact only.
6. **Split boards side by side, or stacked below the floor.** Measured on `.stage` (whose width doesn't depend on the outcome), with W its width and `SIDE` the side column (18rem, play's log column):
   - side by side: `side = (W − SIDE − 2·GAP)/2 − 2·6 − LANE(vh)`;
   - play: `play = W − SIDE − GAP − 2·14 − rail(vh)` above 1200px, `W − 2·14 − rail(vh)` at or below.

   Side by side when `side ≥ FLOOR × play`. By the CSS (W = window − 40 − ~15 scrollbar) that gives about 0.58 at 1600×1000 and 1280×720, 0.56 at 2000×1064 and 0.39 at 1000×900. **`FLOOR` starts at 0.55**: side by side at the first three, stacked at 1000×900. This compares width caps only; where play is height-capped the real ratio is higher, and Gate A's measurement decides. Gate A reports absolute card px as well as the ratio; the user may add an absolute minimum.
   - **Stacked:** each split board full width with its rail (play size), so a stacked split changes no card size. Above 1200px the side column stays right. At 1200px or less (joined or split) it sits above the boards as a sticky band of fixed height (the note and the graph side by side, the graph scrolling), so the boards keep play's width.
   - The choice depends on the window alone, so it is the same at every split of the Reveal and changes only when the window does.
7. **Board heads hold still.** The head (title and pills) is one line of fixed height: no wrap, overflow ellipsis, the full text in `title`. The captions are a block of fixed height, 3 lines: past 3, the third reads "+N more" and the full list is its `title`. So no beat moves a board but a split or a merge.
8. **Layout stability, restated** (the Global Constraint stands, made exact): **no beat changes any board's size, position or card width except a split or a merge**; the side column never moves; only the window changes anything else. The stability check (Gate A) records every `[data-card]` width and every `.reveal-board`, `.board-head`, `.captions` and side-column box at every stop and passes when they change only at a split or merge beat.

**Task 4b: Side by side (before Task 5)**

**Files:**
- Modify: `site/src/lib/reveal.ts`'s `boardNotes` (~147) and its tests: structured rows `{ fact, you, expert }` (item 2's three-column note); the beat's `notes` keep their single-line entries for everything else.
- Modify: `site/src/components/Reveal.svelte`:
  - module script 1–15 (`GAP`, `rail`, `FLOOR`, `stacks`): item 6's math; `SIDE`, `lane(vh)`, padding constants, with a comment saying which CSS each mirrors;
  - the boards loop and `sides`/`split`/`heading`/`tagsOf` (~100–136): "Lines split here", per-side tags while split, `differs`, `lane`;
  - `bind:clientWidth` (~123): onto `.stage`;
  - `<aside class="strip">` and the note (~138–141): the side column (sticky; the note box first, then the graph's place, the preview over it);
  - styles `.stage`, `.boards`, `.board-head`, `.captions`, `.note` (~165–215): the side column right, the ≤1200px band, fixed heights, the note's three-column grid.
- Modify: `site/src/components/Board.svelte`:
  - props, line 18: `compact` now means "a split board": no rail; add `onpreview`, `differs`;
  - `hovered`/`preview` ~142–143, the drop on a new frame ~100–110, the hover set ~372: report through `onpreview` when given;
  - `zones` snippet ~636: the counts-bar form when `compact`, keeping `data-zone`;
  - markup ~692–735: no rail when `compact`; the counts bar above the table; the stack lane at the right edge, with item labels;
  - CSS `.compact` rules ~807–815: replaced; compact `.table` padding; the overlay px floor;
  - Card.svelte if the P/T overlay must be added (item 5), compact only.
  - `motion.ts` `glide` ~136–148: no scale when the destination is a count.
- Test: `reveal.test.ts`, `Reveal.test.ts`, `Board.test.ts`.

**Steps:**
- [ ] **Step 1: Failing tests.**
  - **Change:** reveal.test.ts's board-note tests to the structured rows (the same facts as now, each as `{ fact, you, expert }`); Reveal.test.ts ~174 "stacks below the size floor" (replaced by the floor test below) and the `note()` helper ~46 (selects `.reveal > .note`; the note moves into the side column); Board.test.ts ~1834 "compact narrows only the rail" (replaced). The split and merge tests (~57, ~135) stand.
  - Reveal, new:
    - `"the split stop says Lines split here"`;
    - `"while split, each board shows only its own tags"` (LOCKED on yours only, UNTIMED on the expert's only);
    - `"the note sits in the side column, fixed height, board differences in three columns"` (`?raw` style for the height; the grid's cells for "20 · Life · 18");
    - `"the side column is the same element, joined and split"` (it isn't re-created at a split: same node before and after Next);
    - `"board heads and captions have fixed heights; past 3 captions, +N more"`;
    - `"hovering a card on either board opens one preview in the side column"`;
    - `"side by side or stacked by the floor"`: widths from the module's constants for 1600×1000 and 1280×720 (side by side) and 1000×900 (stacked) at `FLOOR`;
    - `"a count that differs between the boards is marked"`.
  - Board, new:
    - `"compact: no rail, a counts bar with each zone's data-zone, the stack lane"`;
    - `"compact: a count opens its list"`;
    - `"the stack lane is present when the stack is empty, and labels each item with its targets"`;
    - `"onpreview gets the hovered card, and null on leave and on a new frame; no preview drawn"`.
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3:** implement. The play board (no `show`) must not change: the non-compact markup and `fit` stay as they are, and Task 3's rect snapshot (`.superpowers/sdd/2026-11-06-plan-4b-3-reveal/task3/rects.mjs`) on HOB-003, HOB-009 and HOB-040 at 1600×1000 must match its baseline exactly.
- [ ] **Step 4:** site checks.
- [ ] **Step 5: Screenshots** (implementer, then controller) of HOB-009 and HOB-003 at 2000×1064, 1600×1000, 1280×720 and 1000×900: first beat, split, a combat stop, last; plus one hover after scrolling down. Check:
  - split side by side at the first three, stacked at 1000×900, nothing overlapping;
  - the counts bar readable; the stack lane visible mid-resolution, with its labels;
  - P/T and counters readable at 1280×720 on HOB-003 (the Goblin Army, 4/4 with counters);
  - the note's three columns readable in 18rem; the preview in view after scrolling;
  - the side column's box the same in all four captures; board boxes changing only between joined and split captures.
- [ ] **Step 6: Commit** `feat(site): the Reveal's split boards side by side, with a side column`.

**Task 5 changes:**
- The graph goes in the side column under the note, at the side column's width (in the ≤1200px band, beside the note). It scrolls on its own; dragging scrubs (Task 5, rewritten).
- **Labelled by turn phase (user, 2026-11-06):** a phase label beside the first row of each phase: "Beginning" (Untap, Upkeep, Draw), "Main 1", "Combat" (Begin combat to End combat), "Main 2", "End" (End step, Cleanup), a small grouping of text.ts's `STEPS` indexes (~150) next to it, with a faint rule between phases; each row keeps its own step in its `<title>`. Replaces "each row is labelled with its step's name"; the test `"labels rows with the step name …"` becomes `"labels the graph by phase: one label at each phase's first row"`.
- Everything else stands.

**User's calls (2026-11-06, answering the reviews):** split and merge stay, big when joined (item 1); the graph in the side column, labelled by turn phase (Task 5); the note in three columns (item 2). Open for Gate A: `FLOOR` and any absolute minimum card size.

### Amendment 2 (2026-11-06, after Task 4b): stack items say triggered or activated ability

**Why.** On a split board's stack lane, Bilbo, Luckwearer's loot trigger showed as Bilbo's card with nothing to say it was an ability, not the creature being cast. **User, 2026-11-06:** label stack items by kind, triggered ability and activated ability as two separate labels. The puzzle files can't tell them apart today: a stack item is `{name, controller, targets}` (View.java ~57), so the helper must write the kind and the 43 puzzles be regenerated.

**Claude's calls:**
- **Two flags, as the `resolve` step has them:** a stack item carries `trigger: true` for a triggered ability, `ability: true` for an activated ability, and neither for a spell. Same rule and names as `TurnRunner` ~339 (`isTrigger()`; `!isSpell() && !isTrigger()`) and README's `resolve` row (~218), so one rule says what an ability is everywhere. Absent on a spell, as every flag in the format is left off when false, so spells' bytes and the site's test fixtures don't change.
  - **Plus `copy: true` on a copy** (Limited review): Forge reports a copied spell as a spell, with the original's name and image, so a player can't tell it from the original (and a copied permanent spell becomes a token). From `si.getSpellAbility().isCopied()` (SpellAbility ~1741), on spells and abilities alike.
  - Checked by the reviewers: delayed and reflexive triggers, Ward and cast triggers come out as triggers (WrappedAbility ~44, ~270); Adventure halves are spells; loyalty abilities and granted abilities are activated; mana abilities and special actions (morph, plot, foretell) never use the stack. A face-down spell's name is its face-down state's (empty), so it doesn't leak the card; the implementer pins that in NOTES.md, and checks whether an Adventure spell on the stack is named by its half (players expect the half's name; report, don't change `name` here).
- **The flags join the fingerprint.** `View.canon` (~506) copies every stack key through `strip`, so two positions that differ only in whether the same card's item with the same targets is a trigger or an activated ability no longer merge. That is correct (they resolve differently); none is expected in the 43, and Step 5 would show it.
- **Labels.** Play's stack list (Board.svelte ~767): "Triggered ability: Bilbo, Luckwearer (yours) targeting …", "Activated ability: …", "Copy of Lightning Bolt (yours) …", a spell as now. The split boards' lane (~740), 11px in about 74px ("Activated" is ~55px): the kind ("Trigger", "Activated", "Copy") is its own element above `.lane-label`, so the targets keep the label's 3 clamped lines; an untargeted ability still shows its kind (the `{#if label}` guard changes); the `title` holds the long form ("Triggered ability: Bilbo, Luckwearer: → …"). Spells get no kind line. One helper in text.ts gives both forms, so they can't drift. Arena shows no kind label, only the ability's text; the reviewers kept these words.

**Task 4c: stack items' kind (helper, docs, site, regenerated puzzles)**

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/View.java`, `of` ~53–63: the flags from `si.isTrigger()` and `si.isSpell()` (SpellAbilityStackInstance ~104, the calls TurnRunner ~339 makes), and `copy` from `si.getSpellAbility().isCopied()`.
- Test: `forge-helper/src/test/java/wtp/helper/StepsTest.java` (Pridemate: `castAndResolveInOrder` ~113 has a spell then a trigger on the stack) and the activated ability already on the stack at StepsTest ~226 (`edgeWith(... flag(s, "ability"))`); a copied spell (any Forge card that copies a spell without targeting the stack, e.g. storm or casualty; report if none is practical); a `View` canon test: two synthetic views differing only in one stack item's flag have different fingerprints.
- Modify: `forge-helper/README.md` (the stack example ~392 shows a `"trigger":true` item, the text ~413 explains the three flags); `docs/puzzle-format.md` (~23: name the flags).
- Modify: `site/src/lib/puzzle.ts` ~37 (`StackItem` gains `trigger?: true; ability?: true; copy?: true`); `site/src/lib/text.ts` (a `stackKind(item)` giving `{ long: "Triggered ability", short: "Trigger" }`, the activated pair, the copy pair, or null); `site/src/components/Board.svelte` lane ~740 and play's `.stack-text` ~767.
- Test: `site/src/lib/text.test.ts`, `site/src/components/Board.test.ts` (next to ~1881, the lane-label test).
- No pipeline code: `puzzle.py` passes `stack` whole (`_TOP` ~44) into `state` and step diffs.

Every helper brief says: read forge-helper/NOTES.md before searching Forge source, and append findings headed "Plan 4b-3 Task 4c findings" before reporting.

**Steps:**
- [ ] **Step 1: Failing tests.**
  - Java: Pridemate's trigger on the stack has `trigger: true` and no `ability`; Chaplain's Blessing has neither; an activated ability has `ability: true` and no `trigger`; a copied spell has `copy: true`; the canon test.
  - Site: `stackKind` for each kind; the lane's kind element and label checked as separate elements: "Trigger" and "→ Grizzly Bears" for a targeted trigger, "Activated" and no label for an untargeted ability, neither for an untargeted spell; play's stack list reads "Triggered ability: Wolf (opponent's)", "Copy of Shock (yours) targeting …", and a spell as now.
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3:** implement; rebuild the jar (forge-helper/README.md's build command); run the helper tests, `cd pipeline && pytest`, and the site checks (vitest, svelte-check).
- [ ] **Step 4: Commit** `feat: stack items say whether they are a triggered or an activated ability, or a copy`.
- [ ] **Step 5: Regenerate (controller; the user's go-ahead first, ~17 min).** `python -m wtp puzzles --set HOB --from .superpowers/sdd/2026-11-04-plan-4b-1-timing/gate7/all.jsonl --held-up --out .superpowers/sdd/2026-11-06-plan-4b-3-reveal/task4c/regen`, after backing up `data/puzzles/HOB-ids.json`. **Baseline first:** `site/public/puzzles/` is gitignored, so check it is this branch's (4b-2's Task 6 regen, `.superpowers/sdd/2026-11-05-plan-4b-2-step-by-step/task6/regen`, byte-identical); if not, rebuild the baseline with the jar before 4c. Compare with `site/public/puzzles/`: every file identical once `trigger`, `ability` and `copy` are deleted from items inside `stack` arrays only (`state.stack` and steps' `diff.stack`; a step's own top-level `ability`/`trigger` stay compared); a changed node count or numbering means fingerprints merged differently and is reported as that; list how many items of each kind each puzzle has, and check that a Bilbo, Luckwearer trigger is flagged `trigger`. Any other difference stops the step for the user. HOB-ids.json unchanged. Then install into `site/public/puzzles/` (gitignored) and screenshot a split board's lane and play's stack list with a trigger on the stack at 1600×1000.

**Out of scope (found while writing this):** `grade._choice_key` (~303) names a choice by `stack[-1]`, the bottom of the stack, while compare.ts's `choiceName` (~58) uses the top (`stack[0]`), though its docstring says they match; and compare.ts names by the *passed* node's stack first, where grade reads the node's own. They agree with one item on the stack and no pass between; otherwise they can disagree. Put to the user, not fixed here.

**Reviews (2026-11-06, Opus), both "ready after fixes", folded in above.** Technical: `si.isSpell()`; the existing activated fixture; the lane's kind as its own element; Step 5 strips only inside `stack` and checks its baseline; docs. Limited: the `copy` flag; face-down and Adventure names checked. Deferred (Limited, optional): the ability's text on the stack (Forge's `getStackDescription()`), X and kicker on spells: a later amendment, as it publishes Forge-generated text.

### Amendment 3 (2026-11-06, after Task 4c): the branch graph as a scroll bar

**Why.** Looking at Task 4's stand-in in the side column, the user (2026-11-06) wanted the graph to look like GitHub's branch graph, and to be "much more a scroll than full information": the note above it already says what happened, so the graph must not repeat it. A mockup was drawn and approved ("I love this"): **docs/mockups/reveal-graph.html** is Task 5's visual reference. Its stops are illustrative; take its layout, geometry and CSS, not its script (Branches.svelte draws the same SVG as Svelte markup, text through `{…}` and `title`, never `{@html}`).

**Replaces Task 5's Approach "Labels and states" and Amendment 1's "Task 5 changes" where they differ:**
- **No text on the rows.** Each stop is a dot; its notes are the dot's tooltip (on hover and on keyboard focus) and its `aria-label`, never a row label.
- **Lanes, GitHub-style.** One lane in the centre while joined (grey, "Both"); at a split, curves (cubic Béziers, as the mockup's `path`) into two lanes, yours left in `--tgt` blue and the expert's right in `--gold`; where the lines meet, curves back into one. Each split or merge curve takes its side's colour. A small legend above the graph: You · Expert · Both · Boards differ.
- **A track** (a rounded groove in `--raised`) behind the lanes, so it reads as a scroll bar.
- **Phase marks** at the left edge (Beginning, Main 1, Combat, Main 2, End, as Amendment 1 grouped them), one at each phase's first row, with a faint `--line` rule across the graph where a phase starts.
- **Boards differ:** a faint `--diff` band across the track on a different-boards stop (opacity about 0.16), not a ring on the dot (a `--diff` ring read as the expert's gold).
- **Current stop:** a ring around the current dot (on a split row, around your dot), in the lane's colour; scrolled into view when it changes.
- **Scrubbing:** clicking a dot, or Enter or Space on it, jumps there (`onjump`); dragging along the graph (pointer capture) jumps to the nearest row's beat as the pointer moves. Every jump lands at once (`animate = false`), as call 8 says.
- **Sizes:** rows 34px apart, the graph about 200px wide, centred in the 18rem side column, which scrolls when the graph is taller than its box.

**Tests change:** `"labels rows with the step name …"` becomes `"phase marks: one at each phase's first row, none on other rows"` and `"a dot's tooltip and aria-label hold its notes as text"`; add `"a different-boards stop has a band"`, `"split and merge rows draw curves in the side's colour"` (path count and stroke per lane), and `"dragging along the graph jumps to the nearest row"` (pointer events in jsdom, `getBoundingClientRect` stubbed). Step 4's screenshots are checked beside the mockup.

### Task 5: The branch graph (rewritten 2026-11-06 for Amendment 3 and its reviews)

**Reviews of Amendment 3 (2026-11-06, Opus), both "ready after fixes", folded in here; this Task 5 replaces the old one and Amendment 1's "Task 5 changes" wherever they differ (no "drag to pan": drag scrubs).** Technical: per-side notes don't exist (one tooltip per row); the differ flag and phase per row defined; pointer handling and jsdom stubs; no `scrollIntoView` (it scrolls the page, breaking Amendment 1 item 8); one custom tooltip, no `<title>`; an inner scroller so the preview stays put; the ≤1200px band; `onjump` naming; Comparison stays. Limited: the band marks where the plays differed, not where the boards differ (after a split the boards differ almost everywhere); combat steps named in tooltips; touch scrolling.

**Files:**
- Create: `site/src/components/Branches.svelte`, `site/src/components/Branches.test.ts`
- Modify: `site/src/lib/reveal.ts` (a `playDiffers(t, i)` helper), `site/src/lib/text.ts` (a `phaseGroup(step)` helper: Beginning, Main 1, Combat, Main 2, End), and their tests.
- Modify: `site/src/components/Reveal.svelte`: the side column's empty `.graph` box (~191–193, the "Task 5's graph takes this box" comment ~325) and the ≤1200px band styles (~347–362). Comparison (below the stage, ~197) stays as it is.

**Interfaces:**
- Consumes: `Timeline`, `Beat`, `Note`/`Diff` (reveal.ts); Reveal's `jump(beat)`; `STEPS`, `phaseStep` (text.ts).
- Produces: `Branches.svelte` props `{ t: Timeline; beat: number; onjump: (beat: number) => void }`. Reveal passes `onjump={jump}` (not its own Comparison callback `onjump(side, Decision)`, ~95).

**Look:** docs/mockups/reveal-graph.html (user-approved). Take its layout, geometry and CSS, not its script: Svelte markup, text through `{…}`, never `{@html}`.

**Approach:**
- **Rows:** one per `"stop"` beat, plus beat 0, 34px apart; the SVG about 200px wide, centred in the side column. A joined row has one dot in the centre lane; a split row two, yours left and the expert's right.
- **Lanes:** grey while joined; at the split, cubic-Bézier curves into `--tgt` blue (yours) and `--gold` (the expert's); where the lines meet, curves back. A split or merge curve takes its side's colour. A track (rounded groove in `--raised`) behind the lanes. A legend above: You · Expert · Both · Different play.
- **Phase marks** at the left edge, one at each phase's first row, a faint `--line` rule where a phase starts. A row's step is `max(phaseStep(you frame), phaseStep(expert frame))` (one side can hold an earlier frame on a split row, reveal.ts ~80); `phaseGroup` maps it to the five marks; a row whose step is -1 gets no mark and no rule.
- **Different play band:** a faint `--diff` band (opacity about 0.16) across the track on a row where the two lines' plays differed: `playDiffers(t, i)` is true when a `t.rows` row with status `different`, `only_you` or `only_expert` matches the beat's frames, as reveal.ts ~233 matches rows to beats for notes. Always true on the split row. Not a board comparison.
- **Tooltip:** one `position: fixed` div in Branches, text only, shown on a dot's hover and on keyboard focus, hidden on leave and blur. Its heading is the row's step name (`STEPS[step].arena`, e.g. "Declare blockers", "First-strike damage"), so combat steps are named; then the beat's notes, a `Diff` written `"Life: 20 · 18"` (fact: yours · the expert's). No SVG `<title>` (it would double the tip). The dot's `aria-label` holds the same text.
- **Dots as buttons:** on a split row one tab stop, on your dot (`role="button"`, `tabindex="0"`, r=12 hit circle); the expert's dot is a pointer target only. Enter or Space calls `onjump(i)`.
- **Current:** a ring on the current row (the row at or before `beat`), on your dot when split, in the lane's colour. When it changes and the row is outside the scroller's view, set the inner scroller's `scrollTop` directly; never `scrollIntoView` (it scrolls the page and moves the boards).
- **Scrubbing:** `pointerdown` on the track (primary button only) jumps to the nearest row and captures the pointer (`setPointerCapture?.()`); `pointermove` while captured jumps as it crosses rows; `pointerup`, `pointercancel` and `lostpointercapture` end it. Rows come from the SVG's own `getBoundingClientRect()` (it includes the scroll). The jump happens in `pointerdown`, since once captured the click goes to the SVG, not the dot. `touch-action: none` only on the track groove, so a finger outside it scrolls the graph; on a coarse pointer the hit circles grow to 22px radius. Every jump lands at once (Reveal's `jump`, `animate = false`).
- **Layout:** `.graph` holds an inner scroller (the SVG) and the hover preview as its sibling, so the preview doesn't scroll away. In the ≤1200px band the graph is `flex: none; width: 220px`, legend included (about 3 rows show in the band's 9rem). Nothing in Branches changes any board or the side column's box (Amendment 1 item 8).

- [ ] **Step 1: Write the failing tests:**
  - text.test.ts: `phaseGroup` for every step (Untap, Upkeep, Draw are Beginning; Begin combat to End combat are Combat; End step and Cleanup are End).
  - reveal.test.ts: `playDiffers` true on the split row and on a later row whose decisions differ, false on a joined row and on a split row whose plays match.
  - Branches.test.ts:
    - `"one row per stop, one lane joined and two split"`: on `timeline(fixture, [1, 1, 0])`, the row count equals the stop beats (beat 0 included); row 0 has one dot, the split row and after two.
    - `"merges back to one lane where the lines meet"`: on the Shock-first path, the row of beat 3 has one dot, the rows before it two.
    - `"split and merge rows draw curves in the side's colour"`: path count and stroke per lane.
    - `"phase marks: one at each phase's first row, none on other rows"`.
    - `"a different-play row has a band"`.
    - `"a dot's tooltip and aria-label hold its step name and notes as text"` (a `Diff` as "Life: 20 · 18"); shown on focus, hidden on blur.
    - `"Enter on a dot jumps to its beat; a split row has one tab stop"`.
    - `"pointerdown on the track jumps to the nearest row, and dragging jumps as it crosses rows"` (stub `getBoundingClientRect` and `setPointerCapture`).
    - `"marks the current row"`: with `beat` between two stops, the earlier stop's row has the ring.
- [ ] **Step 2: Run** `cd site && npx vitest run src/components/Branches.test.ts src/lib/reveal.test.ts src/lib/text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** Branches.svelte, the two helpers, and its place in Reveal's side column.
- [ ] **Step 4: Run the site checks,** then screenshots of HOB-003 and HOB-009 at 1600×1000 (graph in the side column) and 1000×900 (graph in the band above the boards), checked beside the mockup; a hover tooltip; a drag from top to bottom (boards and side column boxes unchanged except at split and merge beats).
- [ ] **Step 5: Commit** `feat(site): the Reveal's branch graph, a scroll bar of its stops`.

### Amendment 4 (2026-11-06, written 2026-11-09): grade and site name a choice the same way

**Why.** `grade._uncompared_nodes` (pipeline/src/wtp/grade.py ~307) finds, on every line, the choices the real game never showed, so the grade ignores them; compare.ts's `run` (~95) marks the same choices "not graded" on the page. Both pair a choice across lines by a key: its kind, its name, and how many choices of that kind and name came before it on the line (the nth). The names differ today:
- grade.py `_choice_key` (~296): `(kind, json(source), stack[-1].name)`, the **bottom** of the node's own stack, and the stack name even when `source` is set.
- compare.ts `choiceName` (~57): a trigger's choice by its `source` alone (`player`, `card`); otherwise the **top** (`stack[0]`, text.ts `top` ~19) of the stack of the *passed* node (the priority node whose pass led here, ~100) first, then the node's own, with the item's controller; otherwise the kind.

They agree with at most one item on the stack and no pass between. With two items (38 nodes in the 43 have 2+), the grade can ignore a different choice than the page shows as "not graded", so a puzzle's grade and its Reveal disagree. **User, 2026-11-06: fix in this plan.**

**Measured (2026-11-09, the 43 installed puzzles):** `source` is always exactly `{card, player}` (161 nodes); uncompared positions exist in 3 puzzles (HOB-020, HOB-021, HOB-025), kinds `targets` (2) and `order` (1). The grade blanks only `_CHOOSING` kinds (~44: targets, discard, cost), so at most HOB-020/021/025 can change grade.

**Claude's calls:**
- **grade.py follows compare.ts, not the reverse.** The page's naming is what the user sees, and it is the one that says why (`passed`: a resolution choice belongs to the item that resolved, which is gone from the node's own stack).
- **Plus one fix on both sides (user, 2026-11-09, from the Limited review):** a choice made *while casting* is named by the card being cast. Measured: every casting-time `targets` node in the 43 (413) has an empty stack, since Forge stacks the spell after its targets, so both sides name it by its kind alone ("targets") and the nth target of *any* spell pairs across lines: the expert's unrecorded Meager Meal counter target makes the user's Shock target "not graded". `discard`/`confirm`/`order` nodes inside a cast already have the cast on top (113 of 117). New field `casting` beside `passed` in compare.ts `run`: set by a `cast`/`activate` priority option to `{controller: "expert", name: label.face ?? the card's name}`, cleared by a `pass`, kept across every other node, so a cast's targets and then its discard both name it.
- **The name, both sides, in this order:** a trigger's `source` (`player`, `card`); else `casting`; else the top (`stack[0]`) of `passed`'s stack, then of the node's own; else the kind. The site's string stays `whose(controller) + name` (a cast reads "your Meager Meal"), so a casting name and a stack item with the same controller and name count together; harmless, since a cast's choices come before its resolution's and the nth tells them apart. grade.py's key is the tuple `(kind, ("source", player, card) | ("item", controller, name) | ())`, the same information without the display wording.
- **`passed` follows compare.ts `run` exactly:** a priority node's `pass` option sets it; it survives `payment`, `damage` and `trigger_order` nodes and a `cost` option whose `cards` are all Treasures (an empty or missing list counts as all Treasures, as `[].every` does: read `label.get("cards", [])`; a Treasure by `matching.view_name(c) == "Treasure"`, matching.py ~427; a card id missing from the view is not one); every other node clears it. The grade's nth count skips exactly the nodes compare.ts never counts (those, and `priority`), so an uncompared position landing on one adds no key on either side.
- **Per edge, not per node.** `passed`, `casting` and the Treasure skip depend on the option taken, so `_uncompared_nodes`' walk carries `(node, counts, name_state)` and computes the next state per option, where `name_state` is the pair (casting name, passed's top `(controller, name)` or None): all the key reads (technical review: fewer states than a node id). `_expert_steps`' loop applies the same rule.
- **Known limit, measured not fixed (technical review's blocker):** the site decides "uncompared" per line, but the grade ignores a node on every line once any line reaches it at the marked count, and lines merge (HOB-021: 687 nodes, 212 with more than one parent). A node reached as the nth such choice on one line and the (n+1)th on another is ignored by the grade on both lines, by the page on one. Making the grade per-line means dropping its per-node cache; Step 6 counts how often it happens first.
- **Not in scope:** the site's `decisions` grouping (`cur`, `apart`). Deferred (Limited review, both sides alike): an opponent's response after your pass (the passed top may not have resolved; Forge gives you priority again, so a second pass normally renames it); two abilities of one card share a name; a typed "Sacrifice an artifact" paid with a Treasure when a Clue was legal is never graded (the 2026-11-02 ruling; note it in pipeline-notes).

**Task 4d: grade and site name a choice the same way, and a casting-time choice by its spell (pipeline + site)**

**Files:**
- Modify: `pipeline/src/wtp/grade.py`: `_choice_key` ~296 (takes the node and the name state), `_uncompared_nodes` ~307–333 (carry the name state, skip the uncounted nodes, apply the rule on the expert's path too), a small `_next_state(node, option, state)` beside it holding the rule above; docstrings say "as compare.ts `run` / `choiceName`".
- Modify: `site/src/lib/compare.ts`: `run` ~95–155 (`casting` beside `passed`), `choiceName` ~57 (takes `casting`); its comment ~55 says grade.py mirrors it.
- Test: `pipeline/tests/test_grade.py`, next to `test_uncompared_choice_is_skipped_on_the_other_lines_too` (~683), with the file's helpers (`_node`, `_view`, `_puzzle`, `PASS`, `TARGET`, `_cast`). `site/src/lib/compare.test.ts` "uncompared choices" (~720): the Meal test's expected name changes from `"targets"` to `"your Meal"`; new tests as below, the same fixtures as the pipeline's where they overlap.
- Read only: text.ts `top` ~19, matching.py `view_name` ~427.

**Steps:**
- [ ] **Step 1: Failing tests (pipeline).** Each has a decoy: another line whose node collides under today's key `(kind, json(source), stack[-1].name)` and not under the new one, or the reverse. Assert `_uncompared_nodes`' set of node ids first, the grade second.
  - *Top, not bottom:* the expert's Shock on top of the opponent's spell; after a pass, a choice for the resolving Shock, uncompared on the expert's path. The other line's same choice is ignored; a decoy choice named by the bottom item is not.
  - *Passed node first:* the resolving item is gone from the node's own stack; the key reads the passed node's top (decoy: a choice whose own stack top is the bottom item).
  - *Source alone:* two trigger choices with the same `source` but different stacks pair as one key.
  - *Uncounted nodes:* a `payment` node and a Treasure-only `cost` option between the pass and the choice keep `passed` and are not counted; a non-Treasure `cost` clears it.
  - *Casting:* the expert casts Meal (uncompared counter target); the other line casts Shock first, then Meal: Shock's target is graded, Meal's ignored. Today both are "targets" #1, so Shock's is wrongly ignored.
- [ ] **Step 2: Failing tests (site):** the same *casting* fixture (the Shock row graded, the Meal row "not graded"), and the top-not-bottom fixture (which should already pass: the site is the reference there; if it fails, stop and report).
- [ ] **Step 3:** run, expect FAIL.
- [ ] **Step 4:** implement; `cd pipeline && pytest`; site `npx vitest run` and svelte-check.
- [ ] **Step 5: Commit** `fix(grade, compare): name a choice the same way on both sides, a casting-time choice by its spell`.
- [ ] **Step 6: Re-grade and measure (controller).** Copy `site/public/puzzles/` to `.superpowers/sdd/2026-11-06-plan-4b-3-reveal/task4d/before/` and `after/`; run `python -m wtp grade --puzzles .../after` (rewrites in place and writes `index.json`); diff each file's `grade` and `grade_why`, and `index.json`. List every change for the user (only HOB-020/021/025 can change; any other stops the step). Then the known limit: for each node the grade ignores in those three, list every line (root to end) that reaches it and whether its count there matches the marked one; report how many mismatch. Look at the three puzzles' "not graded" rows before and after on the site. Install `after/` into `site/public/puzzles/` (gitignored; nothing else writes there: the 500-turn run wrote `data/expert-lines/500/` and has ended).

**Reviews (2026-11-09, Opus).** Technical: ready after fixes (1 blocker, the merged-lines limit, now measured in Step 6; 4 should-fix: empty `cards`, the expert-path rule, decoys, `grade_why` and `index.json`; optional: the name state instead of a node id). Limited: ready (the casting-time naming, taken in by the user's call; the rest deferred above). All folded in.

### Amendment 5 (2026-11-09, from Gate A): the hand holds its size, 2-line captions, a stacked board that grows

**Why.** Gate A (ledger; `.superpowers/sdd/2026-11-06-plan-4b-3-reveal/gateA/report.md`) passed everywhere except two moves. **(1) Your hand resizes on split boards:** `.expert .hand` sizes its cards `min(var(--hand), var(--width) / var(--count) - 8px)` (Board.svelte ~1391–1393), so on a half-width board the cards grow as the hand empties (79 → 97 → 100 px; 40 of 43 puzzles at 1600×1000, 21 at 2000×1064 and 1000×900). **(2) On a stacked split the Expert's board grows taller** at a beat with no split or merge (664 → 731 px at 1280×720, 611 → 682 at scale 1.5; HOB-004, 007, 009, 012, 014, 019, 021, 025, around stops 2→3); its head and captions don't move, the Board inside does. Cause not found.

**User's rulings (2026-11-09, at Gate A):**
- `FLOOR` stays 0.55: 2000×1064 and 1600×1000 go side by side, 1280×720 and smaller stack.
- **The hand keeps one size and overlaps when it doesn't fit**, as Arena fans a big hand and as land rows already squeeze. This reverses the comment at ~1392 ("never overlapped, since overlap would cover strips"): each card's left strip (its name) still shows, and the hovered card already rises whole (~1410).
- **Captions cut to 2 lines** (from 3), to win back card size on Reveal boards (joined cards are 0.84–0.90 of play's).

**Claude's calls:**
- **One hand rule for play and Reveal.** Card width is `var(--hand)` always; when `count × (--hand + gap)` exceeds the row, cards overlap by a negative margin, `min(8px gap, (100% − count × --hand) / (count − 1))`, the same form as the opponent's backs (`.backs .fan + .fan` ~1165). Play's hand never overflowed at the four sizes, so play is unchanged there; the play stability run proves it.
- **Captions 2 lines:** `.captions` height 51px → 2 lines (~34px), `clip` keeps 2 lines (the second reads "+N more"), `--chrome`'s 51px follows (Reveal.svelte ~26, ~171, ~235, ~266). The full list stays the block's `title`.
- **The growing board is a bug, debugged before it's fixed** (superpowers:systematic-debugging): reproduce on HOB-009 at 1280×720 stop 2→3, find which of the Board's boxes grows and why (an input of `fit` that changes between beats on one line, e.g. rows counted from the current frame instead of the puzzle-wide max), fix at the cause, with a test.

**Reviews of Amendment 5 (2026-11-09, Opus), both "ready after fixes"; these override the calls above where they differ:**
- **Hand CSS (technical, blocker):** `100%` inside `.hand` is circular (`.hand` is a shrink-to-fit flex item in `.bottom`, ~1386–1396; `.backs` works only because it sets `width: 100%`, ~1157). Measure the row with `var(--width)` (~722). Set `--w: var(--hand)` at ~1393 and replace its comment; drop `gap: 8px` (it would add to the margin); the beside cards keep their separation with a `.fan + .apart` rule that adds 0.8rem, and the 0.8rem comes off the row in the margin's sum (`--count` already includes the beside cards, ~628). Rotation and translate don't affect layout.
- **Play does change for big hands (technical):** play's `.main` is about 950px at 1600×1000 (hand cards 100px), 680px at 1000×900 (90px), 700px at 1280×720 (72px), so 7+ cards at 1000×900 and 9+ at the others used to shrink and now overlap. That is the user's ruling; Step 4 runs play's stability at all four sizes, not 1600 alone, and reports the largest hand in the 43.
- **What shows of an overlapped card (Limited):** the left strip shows the name only (the mana cost is top-right, hidden past ~15% overlap, as in Arena). Step 4 reports the smallest visible strip per size with 10 cards; it must stay at least 30px.
- **Captions (both):** the side's own action comes first and is never folded; triggers and the rest fold into "+N more". The title condition at ~171 becomes `clip(lines).length < lines.length`; update the comments at ~26 and ~265 and the test at Reveal.test.ts ~254–260 (pins 3 lines and "+3 more"). "+N more" becomes focusable (`tabindex="0"`, its full list as `title` and `aria-label`), so a keyboard reaches it. No floor math uses the 51px (`stacks()`, `lane()`); Board.test.ts ~1957–1963 checks only `--chrome`.
- **Where to start debugging (technical):** a stacked board isn't compact (`compact={split && !stacked}`, Reveal ~172), so it keeps play's rail; `.stack-cards`' `--w` (Board ~1606) assumes a window-tall table (`100vh - 20.25rem`) and ignores `--chrome` (87px), and in an auto-height row `.middle`'s `flex: 1; min-height: 0` (~1466) doesn't stop the stack adding height. The Expert's cast at stop 2→3 and short windows only both fit. Next suspects: `.centre`'s hint (~1417–1424), `.go` (8.5rem). Confirm before fixing; pin the cause with a test.
- **Closing Gate A (technical):** after Step 4, the new card-size table and screenshots go to the user, who closes Gate A.
- **Deferred:** tap-to-rise for touch on hand cards and a touch way to read folded captions (Limited): the hover preview is hover-only site-wide today; a touch pass is its own item. Bold card names in captions (optional).


**Task 5b: the three Gate A fixes (site only)**

**Files:**
- Modify: `site/src/components/Board.svelte` `.expert .hand` ~1391–1397 (and the hand's `--count` ~628–630 if the margin needs it); whatever the debugging finds for (2).
- Modify: `site/src/components/Reveal.svelte` captions ~26, ~171, ~235, ~266–280.
- Test: `site/src/components/Board.test.ts` (the hand rule: card width is `--hand` at any count, the overlap margin's CSS, as the existing CSS-rule tests do since jsdom has no layout); `site/src/components/Reveal.test.ts` (2 caption lines, "+N more"); a test for (2) at its cause.
- Tools: `.superpowers/sdd/2026-11-06-plan-4b-3-reveal/gateA/reveal.mjs` and `stability.mjs` (Gate A's, already fixed to wait for the opening run).

**Steps:**
- [ ] **Step 1:** debug (2) to its cause; write it in the report before any fix.
- [ ] **Step 2:** failing tests for (1), (2) and the captions; run, expect FAIL.
- [ ] **Step 3:** implement; site checks (vitest, svelte-check).
- [ ] **Step 4: Re-run Gate A's stability** (gateA/reveal.mjs, all 43, four sizes and scale 1.5, serially) and play's (gateA/stability.mjs, 1600×1000): 0 failures expected in both, hand cards included. Re-measure the card-size table on HOB-003 and HOB-009 (joined cards should gain from the shorter captions) and screenshot a split board with a full hand at 1600×1000 beside the old shot.
- [ ] **Step 5: Commit** `fix(site): the hand holds its size and overlaps, captions in 2 lines, a stacked board no longer grows`.

### Amendment 6 (2026-11-09, from Gate B): the two boards play by play

**Why.** At Gate B the user played HOB-003 with a different line (Ravening Warg first; the expert cast Pinecone Strike on the opponent's creature 82) and saw Pinecone Strike leave the expert's hand without ever reaching the stack or drawing its arrow, and its target die later. Root cause (ledger, Gate B finding 1): **Next jumps from stop to stop** (line 52 above: "without animating"), skipping the `step` beats between. The beats were:

| beat | your board | expert's board | pause |
|---|---|---|---|
| 3 | Warg on the stack | the targets node: Pinecone out of the hand, stack empty (Forge stacks a spell after its targets) | stop |
| 4 | Warg resolves | Pinecone on the stack, target 82 | step (Next skips it) |
| 5 | your next decision | Pinecone resolved, 82 still on the battlefield | stop |
| 6 | | 82 dies (exiled) | step (Next skips it) |

The data is all there; three things put it on the wrong beats: the targets node's limbo board, the resolve and its death on two boards, and pairing by frame position within a step (Warg resolving beside Pinecone being cast).

**User's rulings (2026-11-09, Gate B):**
- **The boards compare play by play:** your cast beside the expert's cast (theirs on the stack with its target and arrow), your resolve beside theirs (the damage and the creature leaving, in one board), then each side's next play.
- **A death folds into the resolve that caused it, in play too.** One board-building rule for both.
- **The user never clicks between combat damage and its deaths:** they keep their own beat, which plays on by itself.

**Claude's calls:**
- **Next plays to the next stop** at the session's speed, as play's Continue does; Next while playing lands on that stop at once, as play's Skip does. Back, a chip and the graph still jump without animating (a far board never slides across). This replaces line 52's Next; Back is unchanged. Without it, the cast row of the user's table is skipped as before.
- **A casting-time targets node ends no run in the Reveal.** In `lineFrames` (reveal.ts ~17–46), a `targets` node whose state's stack is empty (Forge hasn't stacked the spell or trigger yet) is not in `decisions` for building runs: its run goes on into the next edge's steps. Measured on the 43 (all nodes, 2026-11-09): of options at empty-stack targets nodes, 1,104 start with a `cast`, 257 with a `trigger` (a trigger's target is chosen before it is stacked) and 326 with no step (another choice node follows, e.g. a second target or a payment); targets nodes with a non-empty stack (38 options, all `trigger`) keep their own board. Its decision is answered by the first frame after it, the spell or trigger on the stack, which carries its `at` (so `frameOf`/`beatOf`, the chips and the graph land there) and pauses `stop`. Play is unchanged: the player choosing the target has the prompt.
- **Resolve and its deaths, one frame** (play.ts `absorbed`, ~63): a `resolve` step whose next step in the edge is `deaths` is absorbed into the deaths frame, as a step before a trigger already is. Combat damage is not (its deaths keep their own beat); nothing between damage and deaths stops (no boundary, same rank group), which a test pins. Motion needs no change: it diffs the boards before and after (motion.ts `leaving`, `drawn`), so the spell going to the graveyard and the creature to exile animate together; `flashesRed` already reads `merged`.
- **Pairing decision by decision** (reveal.ts `inStep`, ~71–95): within a rank's group, each side's frames split further into runs by `decision` (consecutive frames with the same value); run k pairs with the other side's run k frame by frame, the shorter run holding its last board, and a side with fewer runs holds its last board while the other plays on. The stop rules (`decisive`, a rank's end) are unchanged. On HOB-003 this gives: decision boards; Warg cast | Pinecone cast with arrow; Warg resolved | Pinecone resolved and 82 exiled; your next decision | the expert's next decision; your board held | Crude Bent Blade and its trigger.

**Limited review of Amendment 6 (2026-11-09, Opus): ready after one fix; overrides the calls above where they differ.**
- **Blocker: cost nodes.** Forge announces a spell, takes its targets, then its costs, then stacks it. 100 options at empty-stack targets nodes lead (no steps) to a `cost` node, also with an empty stack and a real choice (e.g. HOB-014 node 6 Stir Up Trouble → 7 targets → 8 cost, which creature to sacrifice → cast, resolve). Folding only targets nodes leaves node 8's limbo board and shifts the runs by one: the Gate B bug again. **The rule becomes: any node with an empty stack reached while casting (a `targets` or `cost` node after a cast or activate choice, before its `cast` step) ends no run.** The `cast` step's diff already moves the sacrificed creature and stacks the spell with its target, so nothing is lost. A test pins a cast with both a target and a cost.
- **Should-fix: removal → deaths → a dies trigger is one board** (6 edges on the 43): `absorbed` folds the resolve into the deaths and the deaths into the trigger, so the resolve, the creature leaving and the trigger on the stack with its arrow show at once; the caption lists all three. Accepted; a test pins it. A trigger whose target is chosen at its own targets node (an edge ending in deaths) keeps two beats, since `absorbed` looks within one edge.
- **Should-fix: an opponent's response on one line only shifts the frame pairing within a run** (your resolve beside the expert's opponent response). Known limit, recorded; matching by step kind within a run is deferred.
- Checked fine: every `resolve` → `damage` (130) is combat damage; burn and -X/-X deaths fold into their resolve; a spell killing several creatures is one deaths step; the 257 trigger targets and the 38 non-empty-stack targets nodes; a combat trick against a precombat play stays in its own step.

**Technical review of Amendment 6 (2026-11-09, Opus): ready after fixes; overrides the above where they differ.**
- **Which frame gets `at`** (reveal.ts ~38, today only `last && k < decisions.length`): the first frame of the run with `edge >= t`, t the skipped casting node's index (not `run[0]`: the priority edge before t may have steps). Where several casting nodes are skipped in a row, or none has a step frame before the run's final, `at` is the largest skipped index on that frame; `frameOf`'s `>=` (~117) lands every skipped index there. That frame's pause is forced to `"stop"` (overriding ~35's expression). Tested, including the 38 options whose cast is absorbed into a trigger (`[cast, trigger, …]`: the `at` frame is the trigger frame with `merged: [cast]`).
- **Next in tests and tools:** the Reveal mounts playing (Reveal.svelte ~56), so Next now lands only while playing; paused, it starts playback. About 15 Next clicks in Reveal.test.ts (~60, 78–85, 148, 158, 166, 178, 194, 202–204, 220, 239, 249, 276, 314) and gateA/reveal.mjs ~65–72 assume a jump: give the tests a helper (`toNextStop`: click Next, then Next again while playing, or advance fake timers) and make the tool wait for the stop. Next: `playing ? jump(nextStop) : (focus = undefined, playing = true)` (~98); its title reads "Play to the next stop".
- **`inStep` sub-runs** (~77–90), done inside `inStep` by splitting each rank group's index range by `fs[j].decision`; `groups` (~55) is not touched. `n` is the sum over k of the longer run k's length; `end` stays the rank group's last pair; each side's index is `run.from + min(i, len − 1)`; a side with no group (or no run k) keeps `s.at`. The first sub-run of a group can continue a decision from an earlier rank on one side and start a fresh one on the other: they pair by position, as stated here. At the split, `frameOf(·, s)` is a decision board whose `decision` is the earlier one (undefined in the opening), so each side's first sub-run is that single board: the "decision boards" row. A shorter run's held last board is a decision board (`at`, stop), so `decisive` stops at that pair while the other side plays on, as today. Tests: the pairing above, and a split at a targets node (same spell, different target), where the split lands on the two cast frames and there is no decision-boards row.
- **Combat deaths (correction):** on the 43, `deaths` follows only `resolve` (370 times, all within one edge); `damage` is never followed by `deaths` (combat deaths are in the damage step's own board). So the user's "no click between combat damage and its deaths" already holds, and the fold is exactly `step.kind === "resolve" && next?.kind === "deaths"`; its comment says nothing of a damage → deaths beat. A synthetic guard test (damage then deaths: two frames, no pause) stays. The fold's test goes in play.test.ts `describe("merged frames")` ~92.
- Checked sound: `pausesAfter` (a resolve is no boundary or opponent play), `logLines` (cuts via `owner`), `boards()` sizing, UNTIMED's `folded`, `meets` at a cast frame with `at`.

**Amendment 6, part 2 (user, 2026-11-09, Gate B): the note and the graph.** From a screenshot of HOB-003's side column:
- **The note's differences table goes** ("extremely hard to read, and not super needed": every fact is on the boards). `Diff`, `boardNotes`, `versus`, `landsLine`, `ELSEWHERE` and `SAME` go (reveal.ts ~100–175, ~205, ~283–289), with the note's grid (Reveal.svelte ~68–75, ~197–205, its CSS) and Branches' `noteText` Diff branch (~17); `Note` becomes `string`. The counts bar's tint on a differing zone count stays (Reveal.svelte ~138–142).
- **The stops that list made go** (user: "drop those stops"): the `else if (x.end && endKey(...))` branch and `lastStop` (reveal.ts ~224, ~233–243). Playback still stops at decisions, where the plays differ, at the merge and at the end.
- **A stop with no note** (the rule at ~283) states the step and each side's action: `"<step name>. You: <your first caption line>. The expert: <the expert's>"` on a split beat, `"<step name>. <first caption line>"` on a joined one; a side with no caption at that beat is left out. The step name is the graph row's (`STEPS[…].arena`, "First-strike damage" as Branches ~29 reads it); one helper serves both.
- **The graph's bands mark spell casts** (user: "highlight when a spell is cast on either you or the expert"), not `playDiffers` rows (which fall at phase starts). A row is banded when either side has a frame with a `cast` step (own or `merged`) in the beats since the previous row, up to and including its own. Activated abilities don't count (user). Legend "Different play" → "Spell cast" (Branches ~90). `playDiffers` goes if nothing else uses it (reveal.ts ~295).
- **The current-row marker spans both lanes** on a split row: one rounded outline (a `rect`, `rx` half its height) around both dots, the shape of today's band, replacing the per-lane `.ring` circle (Branches ~115, CSS ~221); on a joined row it stays a ring around the one dot. Stroke in the neutral "Both" colour so neither side owns it.
- Tests: reveal.test.ts (no Diff notes; no stop where only the difference list changes; the fallback text on split and joined beats), Branches.test.ts ~69–82 (bands on cast rows only, not on an Equip activation; the Diff tooltip test goes) and ~158 (the marker on a split row is one shape spanning both lane x's), Reveal.test.ts ~230 and ~310 (no grid; the count tint stays).

**Limited review of part 2 (2026-11-09, Opus): ready after small fixes.**
- **Bands count only the player's casts** (`player === "expert"`, the seat both lines play): an opponent's cast on one line never bands a row. Tested, plus a fixture with a `cast` from a non-hand zone (flashback, adventure, exile), which bands.
- **The fallback's action line** is the first caption line from the side's own `cast`, `resolve`, `attackers` or `blockers` step, else its first caption line; a "This line skips …" line counts as no caption, so that side is left out.
- **Off-board differences:** the counts bar already tints a differing library count (Reveal.svelte ~140), the only signal now that `ELSEWHERE` goes; a library-order difference shows nowhere (deferred). The mana pool empties between the beats shown.
- Fine as written: untapped lands read from rotated cards; dropping the list's stops; casts only (a land isn't a spell; flashback, adventure, from exile are casts; a copy isn't); the neutral marker.

**Technical review of part 2 (2026-11-09, Opus): ready after fixes; these settle the details above.**
- **The fallback note leaves the step name out**: Branches already heads each row with it (~29–31), so the note is `"You: <action>. The expert: <action>"` (split) or `"<action>"` (joined), and the Reveal's note box shows it under the graph's tooltip name. No shared helper needed. If neither side has an action, the note is the step name, read as Branches reads it (the later `phaseStep` of the two frames; "First-strike damage" when either frame's step has `first_strike`).
- **A side's action counts only if its frame moved since the previous beat** (a held board isn't re-announced); `beat.captions[side]` (the "This line skips" lines, ~229) never counts.
- **Cast band predicate:** a frame whose `[f.step, ...(f.merged ?? [])]` holds a step with `kind === "cast" && !ability && player === "expert"` (activations are `cast` steps with `ability`, play.ts ~177; opponent casts excluded: Claude's reading of the user's "you or the expert", the Limited reviewer's advice). Range: each side's frames after the previous row's beat (exclusive) up to this row's beat (inclusive); rows are the stop beats plus beat 0 (Branches ~23).
- **The marker:** a `rect` from `X.you − 12` to `X.expert + 12`, height 24, `rx 12`, `fill: none`, stroke in the Both colour, class `ring both`, `data-row` kept; drawn above the band. A joined row keeps the circle `ring joined`. Branches.test.ts ~158–162 is rewritten (it expects class `you`).
- **Tests that go or change:** reveal.test.ts ~195–201 (`playDiffers`), ~214–217 and ~341–344 (ELSEWHERE), ~222–265 and ~333 (`boardNotes`), ~336–339 (MATCHED alone, no lands Diff); Branches.test.ts ~69–75 (band = `playDiffers`) and ~77+ (the Diff tooltip); Reveal.test.ts ~233 (the grid). Reveal.test.ts ~315 (the count tint) stays. The "never a blank note" test (~205–212) holds through the fallback.
- **Dead code that goes with `boardNotes`:** reveal.ts ~126–175 (`isLand`, `untappedLands`, `settle`, `copies`, `SHOWN`, `IN_ZONE`, `ABSENT`/`PRESENT`) and any import left unused (`cardText`, `isCreature`); `endKey` stays (`meets`). `add`'s dedupe becomes `includes`.

**Task 5c: the boards play by play (site only)**

**Files:**
- Modify: `site/src/lib/play.ts` `absorbed` ~63 and its comment ~60–62.
- Modify: `site/src/lib/reveal.ts` `lineFrames` ~17–46, `inStep` ~71–95 (and `groups` ~55–69 only if the runs need it); the comment above `frameOf` ~113.
- Modify: `site/src/components/Reveal.svelte` `next` ~96, `jump` ~78, the timer `$effect` ~85–94; the Next button's label or title if it says "jump".
- Test: `site/src/lib/play.test.ts` `describe("frames")` ~55 (a resolve followed by deaths is one frame with `merged: [resolve]`; combat damage then deaths stays two frames, with no pause between in `pausesAfter`); `site/src/lib/reveal.test.ts` `lineFrames` ~54 (a casting-time targets node gives no frame; the cast frame carries its `at` and `stop`) and `inStep` ~77 (cast pairs with cast and resolve with resolve when one side's spell has a targets node and the other's doesn't; the shorter run holds); `site/src/components/Reveal.test.ts` ~75 (Next plays through the step beats to the next stop, each beat drawn in turn; Next while playing lands on the stop; Back still jumps). Existing tests whose frame counts change are updated, each change explained in the report.
- Tools: `.superpowers/sdd/2026-11-06-plan-4b-3-reveal/gateA/reveal.mjs` (~72 clicks Next): wait until playback stops at the next stop before measuring.

**Steps:**
- [ ] **Step 1:** failing tests as above; run, expect FAIL.
- [ ] **Step 2:** implement; site checks (vitest, svelte-check).
- [ ] **Step 3:** on HOB-003 with the user's line (Ravening Warg first, then pass), print the beats (as the ledger's Gate B dump did): they read as the user's table. Screenshot the cast beat (Pinecone on the stack with its arrow beside Warg on the stack) and the resolve beat at 1600×1000.
- [ ] **Step 4: Stability:** Reveal (gateA/reveal.mjs, all 43, four sizes and scale 1.5) and play (gateA/stability.mjs, four sizes): 0 failures expected. Report how many frames the resolve fold removed across the 43 expert lines, and that every expert line still self-compares (the site's `compare` tests).
- [ ] **Step 5: Commit** `fix(site): the Reveal's boards play by play; Next plays to the next stop; a death shows with its resolve`.

### Amendment 7 (2026-11-09, Gate B, after Task 5c): a dot for every beat, and no beat where nothing happens

**Why.** After Task 5c the user saw Crude Bent Blade's cast "with no nodes": the graph draws a row only at a stop (Branches ~23), and Task 5c dropped the difference-list stops that used to give those beats rows. Listing HOB-003's 16 beats for the user's line (Ravening Warg, Crude Bent Blade, attack with the Goblin Army into the AI's Warg block; path `[1, 1, 2, 1]`), the user found every beat sensible except two where nothing happens:
- **Beat 5:** both lines' decision boards after the first spell resolved, the same boards as beat 4's (the node's state is the last step's view). Its fallback note was just "Main 1".
- **Beat 14:** the expert's `combat_end` frame (the attackers step back) beside the user's held damage board.

The dump also showed the fallback reading "You: You cast Ravening Warg. The expert: You cast Pinecone Strike…" (captions are in the player's voice) and the expert's tag "Timing not recorded" pushed twice (two untimed plays; Reveal.svelte ~127 renders the list as is).

**User's rulings (2026-11-09):**
- **Every beat is a row in the graph** (a dot on each lane), not only the stops. Playback is unchanged: Next plays to the next stop and the marker moves down the rows.
- **No beat where nothing happens:** beats 5 and 14 go.
- **Verification is light this time:** the Reveal and play stability checks run on a handful of puzzles at 1600×1000 only (HOB-003, HOB-009, HOB-014, HOB-020, HOB-025), not all 43 at every size; the final whole-branch review's checks cover the rest.

**Claude's calls:**
- **Rows (Branches ~19–33):** drop the `b.pause !== "stop"` filter; every beat is a row. A stop row's dot is the full dot; a step or hold row's dot is smaller (r 4 against 6) so the stops still read as stops. Phase marks, the cast band and the spanning marker work per row as now. `ROW` stays 34px unless a 40-beat line makes the graph unreadable; the graph already scrolls.
- **A decision board identical to the board before it gets no frame of its own in the Reveal** (`lineFrames`, reveal.ts): when a run's last frame (the node's state, carrying `at`) shows the same board as the frame before it (play.ts's `sameBoard`, phase ignored), that last frame is dropped and the frame before it carries its `at` and its `"stop"`. Play is unchanged (its run ends on the node's own board, where the player acts). Where the decision board differs (a new phase, as at the attack declaration), it stays.
- **`combat_end` never gets a frame of its own** (play.ts `absorbed`): it folds into the next frame always, not only when the board is unchanged, so the attackers step back with the next board (main 2 or the end). Play and Reveal alike (the user ruled one rule for both in Amendment 6).
- **The fallback note drops the player's voice:** a leading "You " is cut ("You cast X" → "cast X") and a leading "Your " too ("Your Goblin Army attacks" → "Goblin Army attacks"), so the note reads "You: cast Ravening Warg. The expert: cast Pinecone Strike on the opponent's Ravening Warg".
- **Tags are pushed once:** `UNTIMED`, `SIMULATED`, `LOCKED` are added only if absent (reveal.ts ~222–235).

**Technical review of Amendment 7 (2026-11-09, Opus): ready after fixes; overrides the calls above.**
- **Blocker, fixed: compare whole views, phase included** (`JSON.stringify(a) === JSON.stringify(b)`), not `sameBoard` (which ignores phase, play.ts ~40): a declare-attackers decision board must keep its frame so the ladder shows combat. Beat 5 (Main 1 → Main 1) still drops. Exact equality also keeps the node state's own card IDs on the kept frame, so motion's `pairs()` (motion.ts ~33), `meets`' `endKey`, `frameOf` and `decisive` are unaffected. If key order ever differed between a node state and an `applyStep` result the rule would silently never fire: Step 3's 14 beats is a hard check.
- **Where:** in `lineFrames` (reveal.ts ~32–53) drop the frame from `run` right after it is built, before `answers` and the `forEach`, so the existing `last` logic gives the new last frame `at = end`, `"stop"` and the full `logLines(p, prefix)` caption (nothing lost: the full log covers the dropped frame's lines). Only when `run.length > 1`, the last frame has no `merged`, and the run ends at a decision (`k < decisions.length`); the end-of-turn run and a locked-in last run keep theirs. Guard `answers` (~36): a casting node whose only frame was the dropped one gets the new last frame, not frame 0.
- **Comments now false, to update:** play.ts ~38 ("node states are never compared") and reveal.ts ~19 ("draws the boards play drew").
- **Fallback wording:** the "You "/"Your " cut applies only on split beats, inside the `You:` / `The expert:` strings (~253); a joined beat's note keeps the caption as is.
- **Branches:** rows are ~22–39 (the stop filter ~28). Reword comment ~7 ("one row per stop"), `aria-label` ~105 ("The turn's beats"), the band comment ~22–23 ("the frames this beat newly shows"), and the test title at Branches.test.ts ~34. **Tab stops only on stop rows** (Claude's call: a keyboard user steps stop to stop, as Next does); every row keeps its pointer target and tooltip, and a step row's tooltip is the step name plus each side's action, from the same helper as the fallback note.
- Checked sound: folding `combat_end` (not a boundary; `keepEnd` reads steps, so the "End of combat" and Cleanup log lines are unchanged; attackers step back with the next frame); a "This line skips End of Combat" caption may disappear (report it); scrub, `onjump`, `current` and `follow` work with rows = beats; only UNTIMED can push twice.

**Limited review of Amendment 7 (2026-11-09, Opus): not ready until the phase blocker (the same one, fixed above) — ~400 HOB edges into an `attackers` node run cast → resolve → phase, and a phase-blind compare would put the attack declaration on a main 1 board.** Also:
- A reveal.test case: cast → resolve → phase into an attackers node keeps its decision frame (the phase step stays in its `merged`, its `boundaryStep` and phase mark kept).
- The voice cut skips life lines ("You: 20 → 16", "The opponent: …"): the action helper never takes a line matching `/^(You|The opponent): \d/` (rare, since it prefers cast and resolve lines).
- End of combat: all 1,582 HOB `combat_end` diffs hold only `combat` or nothing, so nothing is lost; in 204 edges the next kept frame is Cleanup, where attackers step back and end-of-turn effects end in one board (correct, noted in the report). Deferred: recheck when a set brings until-end-of-combat effects.
- Rows per beat with smaller step dots: reads right. Dropping a same-phase decision board: fine (same board, empty stack).

**From Task 5c's stability run (Claude's call):** on stacked split boards (1280×720: HOB-015, 021, 022, 033; scale 1.5: also 006, 040) the second board grows 4px at a stop on a trigger frame: the trigger's text wraps to 3 lines in the rail's stack and overflows `.middle`. Task 5d clamps a rail stack item's text to 2 lines (`-webkit-line-clamp`, full text in its `title`); card size is untouched. Step 4 adds the Reveal check on those six puzzles at 1280×720 and scale 1.5.

**Task 5d: a dot for every beat (site only)**

**Files:**
- Modify: `site/src/components/Branches.svelte` rows ~19–33, dots and CSS.
- Modify: `site/src/lib/reveal.ts` `lineFrames`, the fallback note (~253), the tag pushes (~222–235).
- Modify: `site/src/lib/play.ts` `absorbed` (~65) and its comment.
- Test: Branches.test.ts (a row per beat; stop rows' dots larger), reveal.test.ts (a decision board equal to the frame before it gives no frame and that frame carries `at` and stop; one that differs keeps its frame; the fallback text without "You"/"Your"; a tag once), play.test.ts `merged frames` (combat_end folds into the next frame even when it changes the board). Existing tests whose counts change are updated, each explained in the report.

**Steps:**
- [ ] **Step 1:** failing tests; run, expect FAIL.
- [ ] **Step 2:** implement; site checks (vitest, svelte-check).
- [ ] **Step 3:** print HOB-003's beats on the user's line (path `[1, 1, 2, 1]`, then pass or the first option): 14 beats, the old beats 5 and 14 gone; every beat a graph row.
- [ ] **Step 4: Light stability** (user, 2026-11-09): gateA/reveal.mjs and gateA/stability.mjs on HOB-003, HOB-009, HOB-014, HOB-020, HOB-025 at 1600×1000 only: 0 failures. Screenshot HOB-003's side column at 1600×1000.
- [ ] **Step 5: Commit** `fix(site): a graph row for every beat; no beat where nothing happens`.

### Amendment 8 (2026-11-09, Gate B, after Task 5d): no note box; grading notes in the comparison

**Why.** With the differences table gone (Amendment 6), the side column's note box repeats what the page already shows: each side's action (the boards' captions), "Lines split here" (a tag), the merge (the boards join as "Both of you"), a matched turn ("Matched N of N" in the comparison), a decision's status (the comparison's label). The only thing it alone shows in view is a decision's **grading note** (`row.note`: why a timing was or wasn't graded, why a choice isn't compared), which the comparison shows only as a chip's hover `title` (Comparison.svelte ~59) and the graph only in its tooltip.

**User's ruling (2026-11-09):** remove the note box; show each decision's grading note as text under its column in the comparison, where the grading is. The graph takes the side column's full height.

**Claude's calls:**
- **Reveal.svelte:** remove the `.note` box (~188–190) and its CSS (~290–306, the narrow-window rules ~342–346), and `focus` with everything that sets it (~61, 67, 74, 82, 90, 97): a chip jump just lands on its beat; the comparison's `current` column already marks the decision. `.graph` (~307, ~347) fills the side column; the hover preview stays drawn over it (~352).
- **reveal.ts keeps building `beat.notes`**: the graph's tooltips read them (Branches head lines), and the stop rules don't depend on the box. No pipeline change.
- **Comparison.svelte:** a `<p class="why">` after the `.result` label in each column (~60) holding `row.note` when it has one, as text (never `{@html}`), in a small muted style; the subgrid (~150, ~159) gains a fifth row (`auto auto auto auto auto`) so the notes line up across columns. The chips keep `title={row.note}`. Rows without a note leave the cell empty.
- **Tests:** Reveal.test.ts `note()` (~51) and its uses (~90, 183, 191, 215, 223) move to what each test means: the split's "Only the expert" and a row note to the comparison's `.why`; MATCHED to the comparison's matched count or the graph's tooltip; MERGED to the single "Both of you" board; the side-column note test (~279–287) becomes "the side column holds only the graph (and the preview)". Comparison.test.ts (~30): each row with a note shows it as `.why` text; one without has none.

**Reviews of Amendment 8 (2026-11-09, Opus; technical and Limited both ready after fixes). These override the calls above:**
- **Comparison grid (Comparison.svelte):** line ~150 `grid-template-rows` gets five `auto`s; `.col`'s `grid-row: span 4` (~158) becomes `span 5` (159's `subgrid` stays); `.labels` (~53) gets a fifth empty `<span>`. With no note anywhere the empty row adds one row-gap (accepted).
- **Line breaks:** a note can hold `\n` ("Not Counted: …", compare.ts ~327): `.why` gets `white-space: pre-line`; a test pins a two-line note.
- **Only the grading reason shows, not a repeat of the chips (Limited; Claude's call, cost if wrong: one field):** compare.ts gives each Row a `why` beside `note`. `why` holds the grading reasons only: the attack-board difference, `unrecorded(...)` (not compared / didn't show a card), "Either is reasonable", the timing note, "Not Counted"; it leaves out the "Expert: X; you: Y", land and "Only you / Only the expert" texts that repeat the chips and label. **The held-up row's `why` is its full note** (its chips are "—", so it is the only place the held plays show). Chips keep `title={row.note}`; `.why` shows `row.why`. Tests: a `different` row has an empty `.why`; a timing row's `.why` holds only the timing text; the held-up row's `.why` is its note.
- **Clamp:** `.why` clamps to 3 lines (`-webkit-line-clamp`, full text in its `title`), except the held-up row's, which never clamps.
- **Narrow windows (Reveal.svelte ~346–350):** the ≤1200px override `.graph { flex: none; width: 220px }` goes, so the graph fills the band; check the preview (~352–358) still reads over it.
- **Also remove** the `notes` derived (~67, it reads `focus`); `onjump` (~95–98) shrinks to `jump(...)`. Reword the comments at ~185–186 ("the graph fills the lower box") and ~328 ("the note and the graph side by side").
- **Play mode:** the comparison is mounted only in the Reveal (Reveal.svelte ~198), so nothing changes before Lock in.
- **Tests:** Reveal.test.ts ~191 (`not.toBe(row.note)` after Play) is dropped, not replaced; MATCHED is pinned through the graph row's tooltip/`title`; the side-column test (~279–289, style regexes ~281–282) checks the side column holds only the graph and the preview.
- **Step 3's screenshots** add HOB-020 or HOB-025 (an uncompared choice) and a puzzle with a timing note, beside HOB-003.
- Not taken: sentence case for "Timing Difference:" / "Not Counted:" (the user approved that wording at 4b-2's joint review).

**Task 5e: the note box goes (site only)**

**Files:** `site/src/components/Reveal.svelte` (as above), `site/src/components/Comparison.svelte` (~51–62, CSS ~150–210), `site/src/lib/compare.ts` (`Row` ~23–26, `heldRow`'s `row` ~228, `makeRow` ~308–329); tests `Reveal.test.ts`, `Comparison.test.ts`, `compare.test.ts`.

**Steps:**
- [ ] **Step 1:** failing tests (Comparison `.why`; no `.note` in the side column); run, expect FAIL.
- [ ] **Step 2:** implement; site checks (vitest, svelte-check).
- [ ] **Step 3: Light check** (as Amendment 7): gateA/reveal.mjs on HOB-003, HOB-009, HOB-020 at 1600×1000 and HOB-003 at 1280×720: 0 failures (the side column never moves). Screenshot HOB-003 at 1600×1000 (side column and comparison) and look at it.
- [ ] **Step 4: Commit** `fix(site): the Reveal's note box goes; grading notes show under their comparison column`.

### Amendment 9 (2026-11-09, Gate B, after Task 5e): the graph on the right at every window size

**Why.** At 1200px and below the side column is a sticky band above the boards (Amendment 1, from its technical review: so the boards keep play's full width). With the note box gone (Amendment 8) the band holds only the graph, laid across the page: about 3 rows show and most of the band is empty (task5e/shots/HOB-003-1100x800-end-top.png). **User, 2026-11-09:** "when it's on top, it looks terrible"; the graph goes on the right of the boards at every window size, a tall narrow column, as above 1200px.

**What it costs:** at 1200px and below play's log drops below the board (Board.svelte `.arena` ~983), so play's board has the window's full width; the Reveal's boards lose the graph's column (~200px + the 12px gap) there, so a joined or stacked board's cards are smaller than play's in narrow windows (estimate up to ~15% at 1000–1100px, partly won back since the band's 9rem of height goes). docs/workflow.md: a view that shrinks cards is measured and shown to the user before it lands; Step 3 does that.

**Claude's calls:**
- **Above 1200px nothing changes** (18rem side column, Gate A's measured sizes and FLOOR).
- **At 1200px and below** (Reveal.svelte ~300–321): the band rules go. `.stage` keeps two columns, `minmax(0, 1fr) NARROW`, where `NARROW` is the graph's own width (Branches `W` = 200px, ~line 12); the side column stays sticky, right, at its full height (`min(calc(100vh - 1rem), 42rem)`). One CSS custom property or constant for the column width, mirrored in the module script as the floor constants already are (~3–11).
- **The size floor (`stacks`, ~21–25):** the side-by-side width subtracts the column that is actually there: `SIDE` when `wide`, `NARROW` otherwise; `play` stays play's real board (unchanged). Update the comment at ~16–19. Reveal.test.ts ~344–348: 1000×900 must still stack (it was 0.345); add a 1200-wide case.
- **The hover preview at 1200px and below** (~313–320): the column is too thin to hold it, so it hangs left of the graph over the boards' right edge (`right: calc(100% + 8px)`, `top: 0`, `max-height: min(70vh, 30rem)`, no translate), still drawn from the side column so no board moves. Above 1200px unchanged.
- **Branches is unchanged** (its legend fits 200px; check in the screenshot).

**Reviews of Amendment 9 (2026-11-09, Opus; technical and Limited both ready after fixes). These override the calls above:**
- **`NARROW` = 14rem (224px), not 200px:** the scroller's 1px border and Edge's ~17px scrollbar would overflow a 200px column (Branches ~185–193), and the legend (nowrap, 10.5px) is ~205–210px. The floor stays under 0.55 for every window 1000–1200 wide (~0.41 at 1200×800): all stack. Tests: 1000×900 and 1200×800 stack.
- **The preview:** the ≤1200px rule adds `max-width: none` (the base rule's `max-width: 100%` would cap it at the column's width, ~292); the base rule's `pointer-events: none` (~297) must stay, so a card under the preview never flickers. `.side-col` keeps `z-index: 20` (sticky makes it a stacking context, and Board's z-indexed piles and stack, Board ~1185–1623, would paint over the preview at the boards' right edge).
- **Comments:** the constants comment (~3, add NARROW), the floor comment (~16–19) and the ≤1200px block's (~300–301).
- **Step 1 runs** gateA/reveal.mjs (`node reveal.mjs <label> <W> <H> 1 3,9 0`, with a vite dev server on its `PORT`, default 4194, as gateA/runall.sh did); its "split" entry is the stacked board at these widths.
- **A hard check (Limited):** at 1000×900 the joined and stacked card widths must stay at least the split widths the user accepted at Gate A (1600×1000 side by side: HOB-003 63px, HOB-009 86px). Below that, stop and ask the user before committing.
- **The report says plainly** that at 1200px and below the joined "Both of you" board's cards are no longer play's size: lock-in resizes them there (against "big when joined", docs/workflow.md), so the user rules on it with the table.
- **More in Step 3:** add 1100×700 (the END row and legend in view, the preview not clipped); a screenshot hovering a card under the preview's footprint (the top-right piles or an opponent permanent) at 1000×900, preview shown and steady; check in the smallest screenshots that counters overlays, P/T, the x2/x4 pile badges, pile counts, life totals, the stack and arrow ends stay readable; the legend's wrap.

**Measured, and the user's ruling (2026-11-09):** the hard check failed at 1000×900 (joined and stacked cards 77.5 → 49px on HOB-003, HOB-009's largest 93 → 68px); at 1100×800 HOB-003 71.5 → 64px; 1200×800 and 1100×700 unchanged (the window's height limits the cards there). Offered: the band below 1100px, or a Graph button there. **User: the graph on the right everywhere**, accepting the shrink at about 1000px wide. Task 5f commits as implemented, after its stability runs and screenshots.

**Task 5f: the graph stays on the right (site only)**

**Files:** `site/src/components/Reveal.svelte` (module constants and `stacks` ~1–25, `.stage` ~205, `.side-col` ~269, the ≤1200px block ~300–321); `site/src/components/Reveal.test.ts` (~344–348, and any test reading the band).

**Steps:**
- [ ] **Step 1: Measure before** (at HEAD before the change): on HOB-003 and HOB-009 at 1000×900, 1100×800 and 1200×800, the median battlefield `[data-card]` width on the play board, the joined "Both of you" board, and a split board (stacked). gateA's measuring scripts did this at Gate A (gateA/report.md).
- [ ] **Step 2:** failing tests (`stacks` with `wide = false` reserves `NARROW`; the ≤1200px CSS keeps two `.stage` columns and has no band; the preview rule), run, expect FAIL.
- [ ] **Step 3:** implement; site checks (vitest, svelte-check); measure after, same table; gateA/reveal.mjs on HOB-003, HOB-009, HOB-020 at 1000×900 and 1100×800: 0 failures (the side column never moves). Screenshots: HOB-003 at 1100×800 (joined and split) and 1000×900 with a hover preview open; look at them.
- [ ] **Step 4: Commit** `fix(site): the Reveal's graph stays right of the boards in narrow windows`. The controller shows the user the before/after table and the screenshots before Gate B goes on; the user can still choose the band back.

### Amendment 10 (2026-11-09, Gate B, after Task 5f): the lines part at the first frame that differs

**Why.** HOB-029 (the user casting Ori, the expert Bilbo): the graph and the boards split at main 1's start, the decision board both lines still show, a beat before the two spells go on the stack. **User, 2026-11-09:** it should branch one later.

**Claude's calls:**
- `timeline` (reveal.ts, the parted pairs' loop ~216–232): a leading pair whose two frames show the same view (`JSON.stringify` equal, phase included) is a joined beat; the first pair that differs is the split beat, and every pair after it stays split (boards that happen to match later don't join and part again). The split's stop and its note ("You: …. The expert: …" and the decision's row notes) move to that first differing beat, where the plays show side by side; the decision board keeps its own pause. If no pair differs before the merge, the first pair keeps them, as before.
- **The graph's "You: … The expert: …" tooltip goes with it (user, 2026-11-09):** it sits on the split row, where the spells are on the stack, never on the joined decision row before it. A test pins both.
- Chip jumps (`beatOf`) still land on the decision board, now joined.
- **Verification (user, 2026-11-09): unit tests only, no screenshots or stability runs** for a change this size. Tests whose beat indices shift are updated, each named in the report.
- One combined review (technical and Limited) instead of two (Claude's call: a rule of a few lines; cost if wrong: a missed edge case, caught at the joint review).

### Amendment 11 (2026-11-09, Gate B): a card on an adventure is always beside the hand

**Why.** HOB-029: Bilbo, Baggins, Burglar is on an adventure in exile. Play puts it at the hand's right end (Board.svelte `beside` ~385–392) only at a priority node where its cast is offered, so with too little mana it vanishes from the hand row and it isn't clear it can ever be cast. **User, 2026-11-09:** it is always there, castable or not; no label, frame or pile badge (a labelled group was offered, then dropped).

**Claude's calls:**
- `beside` takes every card of yours in exile with `on_adventure`, at every node and frame (play and the Reveal), plus today's options-read cards from other zones (flashback, impulse draw), which still show only when their cast is offered. The per-card chip "On an adventure" stays. It glows and can be cast only when the node offers its cast; otherwise it is drawn plain.
- The hand's `--count` already includes `beside`, so the overlap rule (Amendment 5) keeps card size; a card that joins or leaves the row changes only the overlap, as a draw does.
- **Verification (user's rule): unit tests only** (Board.test.ts: an adventure card shows beside the hand at a node with no cast option, unglowed; with the option, glowing). Reviewed by the controller.

### Amendment 12 (2026-11-09, joint review, HOB-009): the decision table and the graph hover say who did what

**Why and what:** [design](../specs/2026-11-09-reveal-rows-wording-design.md) (approved by the user 2026-11-09, with Claude's calls 1–4 in it), mockup [docs/mockups/reveal-rows.html](../../mockups/reveal-rows.html). In HOB-009 both lines' Bilbo, Luckwearer triggers drew Lakeshore Apothecary and then discarded (you Patient Instructor, the expert Belladonna Took). The page showed two unrelated columns, "your" on the expert's side, "(Vigilance)" on a card in hand, and "Not Counted" twice. Two tasks: 5g fixes the two bugs and re-grades; 5h reworks the table and the graph hover.

**Reviews of Amendment 12 (2026-11-09, Opus; technical and Limited both "ready after fixes"). These override the tasks above where they differ.**

**Task 5g, the naming rule:**
- **When `casting` ends.** It ends:
  - at the next priority action of any kind, `play_land` included (compare.ts ~129 today keeps it across a land);
  - at a choice node whose own stack top is a different item from the cast. While the cast is being made the node's stack is empty, and the cast permanent's own ETB trigger has the cast's name, so neither of those ends it;
  - at a node whose phase differs from the cast's.

  The attackers clause is redundant (attackers is a new phase) and goes.
- **Where it's checked.** In `run`, clear `casting` before `choiceName` on every node, attackers included.
- **`grade.py`.** It keeps the cast's phase in `_NameState` but out of the key tuple, since `("item", *item)` must not split counts the site keeps together. It checks at use time in `_next_state` / `_choice_key`, with phase = `node.get("phase") or node["state"]["phase"]`.
- **Real data:** in the 43 puzzles every non-priority node in a cast's chain shares the cast's phase, except attackers/end nodes and 6 combat-damage discards in HOB-019 (cast in declare attackers or blockers). Expect HOB-019 and delayed end-step triggers in the re-grade list.
- **The 5g tests must fail today.**
  - The user's main 1 differs from the expert's, so today the combat discard gives only_you / only_expert. The combat discard node has no `source`.
  - Plus four cases:
    - a same-phase resolution choice inside the cast (a creature's ETB discard) stays in the cast's row;
    - a land with a landfall trigger choice after a cast in the same phase is named by the trigger;
    - a delayed end-step trigger after a main 2 cast is named by itself;
    - in `test_grade.py`, the same shapes.
- **`cardText` battlefield-only.** It is shared with `interact.ts` (`cardOptions` / highlight matching), `mana.ts` and Board.svelte's stack key. Off the battlefield those now match on names only. Run their tests and say so in the report.

**Task 5h, the data path:**
- **Comparison gets the Timeline.** Reveal passes `{t}`, and Comparison renders `t.rows`, so the table and the hover read the same rows. `walk` stays for the summary and the held-up row. Drop the now-unused `Decision` and `beatOf` imports in Reveal.svelte.
- **A row's frames.** These are that side's frames with `decision` in [d.step, the side's next Decision's step). A `choice` Decision adds the caption of `frameOf(t[side], d.step)` first: the decision board, whose caption holds the draw before the choice. An attack row stops at its first boundary step.
- **The cause** comes out of the lines, matched by `DID`, a firing "X's trigger" or "Combat damage". It is:
  - for a cast or activation: its line;
  - for a resolution choice: "X's trigger resolves" becomes "X trigger" (a spell: its name);
  - for a land: "Played " + `d.name`;
  - for an attack: "Attacked with " + `d.details` joined (not `shown`, which carries keywords), or "No attack";
  - for damage rows: "Combat damage", with lines = the outcome lines (died, life);
  - for trigger order: "Trigger order", the same way.
- **The opponent's cause keeps its controller:** "The opponent's X trigger", the same as `choiceName`'s `whose(item.controller)`.
- **Lines stop at the end of the item's resolution frame.** A state-based death or a life change after it isn't pulled under the cause.
- **The graded choice is always shown.** If no line contains the decision's `shown` text (a mode, an empty "up to one" target, an alike pick, an exert), append `shown` as a line, so two different modes never give identical chips under "Different". Test it with a modal TST spell.
- **Real captions, from HOB-009.** The combat draw is on the decision board's frame and the resolve line comes after it: `["You drew Bard's Company"]`, then `["Bilbo, Luckwearer's trigger resolves", "You discarded Belladonna Took"]`. The TST fixture for Review Focus 1 has that shape, and its expected value is `{ cause: "Bilbo, Luckwearer trigger", lines: ["Drew <card>", "Discarded <card>"] }`. (The plan's "Lakeshore Apothecary" was the main 1 draw.)

**Task 5h, wording:**
- **Seatless names come from the source, not a regex:**
  - pass a `seatless` flag through `cardName` / `possessive` (text.ts) where the Reveal's lines are built, rather than rewriting finished text (a card named "Your…" would break);
  - leading "You <verb>" maps to past tense: activate → "Activated", cast → "Cast", discard → "Discarded", draw → "Drew", play → "Played";
  - the life line "You: 20 → 18" (events.ts ~151) becomes "Life: 20 → 18". The opponent's stays "The opponent: …";
  - a player target `cardName("expert")` = "you" becomes "yourself" in seatless text.
- **Equip pinned:** HOB-028's shape (an equip activation) reads "Activated Axe: …" (TST).
- **Hidden info:** an opponent's discard of a hidden card reads "The opponent discarded 1 card" in both the chip and the hover (TST).

**Task 5h, the timeline and the hover:**
- **The fallback fires only on beats with no rows.** reveal.ts ~313 tests `b.rows.length` as well as `b.notes.length`, and `says` no longer goes into `notes`. Branches `head` (~36) stops adding `says`.
- **`partsOf` covers every beat with no rows**, stops, step rows and hold rows alike, with the `says`-based part. `Beat.notes` keeps only `MERGED`, the split fact and the matched-turn line.
- **"Both of you" in the hover** comes only from joined beats with no rows: Same rows never land on beats (the loop skips `same`). Both labels stay ("Both" on the chip, "Both of you" in the hover); the chip's aria text is "Both".
- **`notCounted` is parsed from `row.why`** with `/Not Counted: it came after (different blocks|a different attack)/`, giving "Not counted: after different blocks" / "Not counted: after a different attack". The table keeps "Not Counted: …" (Review Focus 1 means that text).
- **The chip** renders its cause in a `.src` span, then ": " and the lines, as in the mockup.

**Fixes to refs and checks:**
- `timeline` is lines 186–319: the row-note loop is 290–307, the fallback 313–317.
- Removing `.labels` also removes its `grid-template-columns: 3.5rem` column.
- Step 3: `gateA/reveal.mjs` doesn't measure the table. Add the `.decisions` box's height to what it checks, or the "table height never changes" claim is untested.

**Task 5g: a choice's name ends with its cast; card notes only on the battlefield (site + pipeline)**

**Files:**
- `site/src/lib/compare.ts` `run` (~98–165): `casting` (~105) is set at a cast or activation (~129) and cleared only at a pass (~121).
- `pipeline/src/wtp/grade.py` `_next_state` (~320–335): it mirrors `casting`, as does `_choice_key` (~338).
- `site/src/lib/text.ts` `cardText` (~139–152).
- Tests: `compare.test.ts`, `pipeline/tests/test_grade.py`, `text.test.ts`.

**Rule (Claude's call):** `casting` ends at an `attackers` node, and at any node whose phase differs from the phase of the node where the cast was made. A cast's own choices (targets, costs, the discard of a creature cast in main 1) never cross either. `grade.py` keeps the cast's phase in its name state to do the same. The comment above `choiceName` (~56–59) and the `_NameState` docstring say so.

`cardText` adds tapped, damage, P/T and keywords only when `find(view, id).zone === "battlefield"`. Elsewhere it returns the plain name: a card in hand, a graveyard or exile has no state worth naming.

- [x] **Step 1: failing tests.**
  - `compare.test.ts` "a choice after an attack with no pass between is named by its own stack, not the cast before it": TST, main 1 cast with a discard choice inside it; then `attackers` with no priority pass between; then a combat-damage discard with a trigger item on the stack. The user's path discards a different card at the combat discard. Expect one row for the combat discard, both sides paired, `status: "different"`, `name` = the trigger item's name (not the main 1 spell's).
  - `test_grade.py`: the same shape gives `_choice_key` the trigger item's key at the combat node.
  - `text.test.ts`: `cardText` of a card in hand with `keywords: ["Vigilance"]` is the bare name; on the battlefield it keeps "(Vigilance)".
  - Run, expect FAIL.
- [x] **Step 2: implement.** Run `cd site && npx vitest run && npx svelte-check` and `.venv/Scripts/python -m pytest -q pipeline` (all pass).
- [x] **Step 3: re-grade on a copy** (as Task 4d Step 6):
  - Copy `site/public/puzzles` to a scratch folder and run `wtp grade --puzzles <copy>`.
  - Diff the copy's files against the originals, ignoring nothing.
  - List each changed puzzle with its grade and plan count, before and after. Do not install. The controller shows the list to the user, and the copy is installed into `site/public/puzzles` only after the user says yes.
- [x] **Step 4: commit** `fix: a choice after an attack is named by its own item; card notes only on the battlefield`. Commit the regenerated puzzles separately, after the user's yes.

**Task 5h: the decision table reads what happened; the graph hover is a You | Expert box (site only)**

**Interfaces:**
- **Produces in `site/src/lib/reveal.ts`:**
  - `export type Said = { cause: string; lines: string[] }`.
  - `export function rowSaid(t: Timeline, side: Side, d: Decision): Said`. It returns what one side's decision did, in the seatless past tense below.
  - `export const seatless: (line: string) => string`.
  - `Beat` gains `rows: Row[]`, the rows whose note used to land on it. `Beat.notes` keeps only the facts: `MERGED`, the split's "Lines split here", the matched-turn line, and the fallback.
  - `export type Part = { cause: string; you: string[]; expert: string[]; both: boolean; notCounted?: string }` and `export function partsOf(t: Timeline, i: number): Part[]`, what the hover shows for beat `i`.
- **Consumes:** `Row` / `Decision` from compare.ts (unchanged shape), `Timeline` and `lineFrames` captions (Task 1, as amended by the final review's part A).

**Wording (from the design; exact):**
- `seatless`:
  - "You drew X" → "Drew X". "You discarded X" → "Discarded X". Any leading "You " is cut and the verb capitalised.
  - "Your X" or "your X" → "X", anywhere in the line.
  - "The opponent's …" is unchanged.
- **The cause:**
  - a cast or activation: its log line seatless ("Cast Shock on the opponent's Grizzly Bears", "Activated Axe: …");
  - a choice while an item resolves: "<card> trigger" for a triggered item, else the spell's name ("Bilbo, Luckwearer trigger");
  - a land: "Played Island";
  - an attack: "Attacked with A, B", or "No attack".
- **The lines:** the seatless log lines of that event after the cause, through the choice and what it did. They stop at the next cause line (a cast, a resolve) or a boundary step. HOB-009's shape must give `{ cause: "Bilbo, Luckwearer trigger", lines: ["Drew Lakeshore Apothecary", "Discarded Patient Instructor"] }`. The builder cuts these from that side's frame captions around `frameOf(t[side], d.step)` (the decision board's caption holds the lines before the choice; the run's frames hold the rest). Read `lineFrames` (~20–70) and `logLines` (play.ts ~254) first.
- **Chip text:** `cause` + (`lines.length ? ": " + lines.join(". ") : ""`).

**Comparison.svelte (~51–62, CSS ~150–210):**
- **Chips are plain elements.** Use `<div class="chip …">`, not buttons: no `title`, no click. Remove the `onjump` prop. In Reveal.svelte, `onjump` (~96) and its pass-through (~193) go; Branches keeps its own `onjump`.
- **A "Both" chip** replaces the two when `row.status === "same"` and both sides' chip texts are equal. It is labelled "Both" and spans both chip rows (`grid-row: span 2` inside the column's subgrid, so the step, the pill and `.why` rows still line up across columns).
- Otherwise two chips as today. "—" is a plain chip too.
- Each chip shows its side label ("You", "Expert", "Both") as a small caption above the text, as in the mockup. The `.labels` header column (~53) goes.
- **`.why`** stays under the pill (Amendment 8). "Not Counted" appears there once per column, as today. The held-up row is unchanged.
- The table's "Not Counted: it came after …" wording is unchanged; only the hover shortens it.

**Branches.svelte (rows ~30–38, the tip ~155–156, CSS ~252):**
- **The tip renders `partsOf(t, beat)`.** First a heading: the first part's cause, or the step name when there are no parts. Then one grey line of facts (the beat's `notes` and both sides' `tags`, joined by " · ").
- **Each part** follows:
  - its cause (bold) when it differs from the heading;
  - a two-column grid, You and Expert, with lines missing from the other side in red;
  - or, when `both`, one column headed "Both of you";
  - then `notCounted` as one short italic line ("Not counted: after different blocks" / "Not counted: after a different attack").
- **A stop with no rows:** one part whose `you` and `expert` are those sides' new caption lines (seatless). `cause` is the step name.
- **Size:** 12px text, `max-width: 340px`, positioned with `style:` directives as today.
- **The dot's `aria-label`** (~142) is the same content flattened: "Heading. You: …; Expert: …".

**reveal.ts `timeline` (~280–330):**
- The row-note loop pushes `r` onto `beats[k].rows` instead of `add(b, r.note)`. The split stop pushes its `spoken` rows the same way (~244–252).
- The split's "You: … The expert: …" fallback note goes. `partsOf` covers it.
- `says` (~171) stays for the fallback when there are no rows, and its output is cut into the stop's part.
- The stop rules are unchanged: a beat with rows is a stop, as a beat with notes was.

**Review Focus (tests in Task 5h):**
1. **HOB-009's shape** (TST): one column, two chips "Bilbo, Luckwearer trigger: Drew …. Discarded Patient Instructor" / "… Discarded Belladonna Took", the pill "Different", one "Not counted" line. The hover box has the cause once and "Discarded …" red on both sides.
2. **A Same row whose texts differ** (an alike pick): two chips and the "Same" pill, no Both chip.
3. **The opponent's cards:** a target on the opponent's creature reads "the opponent's Grizzly Bears" on both chips. No chip contains "your" or "Your".
4. **An Adventure face cast** names the face ("Cast Meager Meal …"), and the held-up row renders as before.
5. **A stop with no row:** the box shows each side's new caption lines and no blank part. A joined stop shows one "Both of you" column.

**Steps:**
- [x] **Step 1:** failing tests:
  - `reveal.test.ts`: `seatless`, `rowSaid`, `partsOf`, and `Beat.rows` placement (same beats as the old notes);
  - `Comparison.test.ts`: chips are not buttons, the Both chip, chip text, no `title`;
  - `Branches.test.ts`: the tip's parts, columns, red lines, Both of you, facts line, aria-label;
  - `Reveal.test.ts`: the chip-jump tests are removed, and the graph's jumps still work.

  Run, expect FAIL.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3: light check** (layout changed; docs/workflow.md): screenshot HOB-009 at 1600×1000, the table, and the graph tip open on the combat-damage dot, beside `docs/mockups/reveal-rows.html`. Run `gateA/reveal.mjs` on HOB-003, HOB-009 and HOB-020 at 1600×1000: 0 failures (the table's height never changes while the Reveal plays).
- [x] **Step 4: commit** `feat(site): the Reveal's table says what each side did; the graph hover compares them side by side`.

### Amendment 13 (2026-11-09, joint review, HOB-009 with a moved play): turn-order columns, a narrower "Blocks simulated", a join at the end

**Why:** the user's line in HOB-009 was: Main 1 pass; attack with Bilbo, Luckwearer, discard Lake-town Toymaker to its trigger; Main 2 Island, Patient Instructor, discard Belladonna Took. Path `[1, 1, 1, 0, 0, 2]`, with the expert's `[0, 0, 0, 1, 2]`. Three faults:
1. **The table pairs a play across phases.** `compare` pairs the same play wherever it happened, and grades the move as "Timing Difference". Comparison then heads the column with your phase (`row.you ?? row.expert`) but keeps the expert's order. The columns read Main 2, Main 2, Declare attackers, Combat damage, End: no Main 1, and Main 2 before combat.
2. **"Blocks simulated" spreads.** reveal.ts ~349 tags every beat of yours from the first blockers frame to the end of the turn, so the hover shows it in Main 2 and Cleanup.
3. **No join at the end.** Both paths end at the same node (8). `meets` (~295) needs a decision board (`at` defined), and the end frame has none, so the lines never meet again.

**User's ruling (2026-11-09):** the table follows the turn. A play made in different phases on the two lines gets two columns, each at its own place in the turn, with "—" on the other side. The grading (`compare`'s rows, "Matched N of M") is unchanged.

**Reviews of Amendment 13 (2026-11-09, Opus, technical and Limited, both "ready after fixes"), and the user's join rule. These override Task 5i where they differ.**

**The join (user, 2026-11-09):** "there is no concept of the expert being in a different spot". After your Patient Instructor trigger resolves, the two boards are identical: the expert's line just passes through main 2 with nothing to do. So item 3 becomes a general rule, and the end-frame case is one instance of it.
- **A frame's position.** It is `f.at` when the frame is a decision board. Otherwise it is `(f.decision ?? -1) + 1`, the next decision after the run the frame belongs to.
- **When two frames meet.** `meets` takes any pair of frames whose positions `a` and `b` give equal remaining play counts (`userPath.length - a === expertPath.length - b`), whose remaining plays all `agree`, and whose views are equal under `endKey(p, view)`. `endKey` ignores the phase. Today's rule, decision boards only, is the special case where both frames are decision boards.
- **Where they merge.** At the first such pair. The joined beats show your frames, as the merge loop does today. In HOB-009 this is your board after the trigger resolves (main 2) with the expert's after Bilbo's trigger resolves, so the lines join for the end step.
- **The last frames.** With both lines at an `end` node and equal views, the last frames are positions `path.length` and meet. The merge loop then runs once and adds MERGED.
- **The stop's name.** The joined stop keeps MERGED only, as merges do today.
- **Tests.**
  - HOB-009's shape (TST): the lines join at the first identical board, though the phases differ.
  - Two paths whose boards match but where one still has a play left (for example an attack) stay split.

**The data path (technical):**
- **`Beat.rows` becomes `Column[]`.** A beat then says which half it shows. Non-moved rows carry both sides, as today. `partsOf` reads `sides`.
- **A `Part` gains `half?: Side`.** Branches.svelte (~173) shows no `.miss` red on a half.
- **The split beat (~322–328).** It takes a moved row's half only for the side whose run starts there. The other half goes through the per-side placement, so `placed` tracks halves (row and side), not rows.
- **Moved halves always get placed.** They are exempt from the placement loop's skip of `same` rows and empty notes, so the Island's main 2 half shows in the hover.
- **The current column.** Reveal.svelte (~96–104) computes `at` over `columns(t)`, using `beatOf` for each column's own `sides`, and `current` is a column index. Add Reveal.svelte and Branches.svelte to Files. Test: in HOB-009's shape, the Main 2 half is current at your main 2 beat.

**The table:**
- **Order.** Ties in phase are broken by each column's side's decision `step` (the expert's step for a both-sides column), so your own plays keep your order within a phase (Limited 1, technical minor). A column whose `phaseStep` is -1 sorts last. A both-sides column can't show two different in-phase orders. That trade-off is accepted.
- **The earlier half's `.why`** is the other side's sentence in compare's timing-note wording:
  - "You cast it in <SLOT_TEXT>" / "The expert cast it in <SLOT_TEXT>";
  - "activated" for an activation;
  - "played it" for a land;
  - "attacked" / "made this choice" otherwise.

  Use `SLOT_TEXT[slotOf(phase)]` ("main 2", "combat before blocks"), never the STEPS name in lower case. This is the only link between the halves. Rulings: no "moved" mark, and no extra line under "Matched" (cost if wrong: one line of copy).
- **The later half.** It has `row.why`, the `held` class and the `title`.
- **Headers.** The end column reads "End of turn" (`stepOf(undefined)`). Step 3's list ends with "End of turn".
- **A moved row graded Same** (HOB-009's Island) shows two halves with the "Same" pill. The earlier half's `.why` is its only hint that the play moved. Pin it with a test.

**"Blocks simulated"** is a range. Tag `b.you >= firstBlocks && phaseStep(you[b.you].view.phase) <=` the index of end of combat in `STEPS`. This covers first-strike damage and a damage trigger's resolution. Test a merged frame whose `merged` holds the blockers step. Your main 2 and end beats get no tag. The user ruled this ("only post blocks in combat"); the graded rows' "Not counted: after different blocks" still marks main 2's plays.

**Existing tests to update (Step 1):**
- reveal tests that pin a moved row's note on the earlier beat only;
- Comparison tests that count columns as `t.rows.length`;
- gateA/reveal.mjs's fixed table height: the column count is still fixed for a given path, so it should still hold. Re-run it on HOB-003, HOB-009 and HOB-020 at 1600×1000.

### Task 5i (site only)

**Files:**
- `site/src/lib/reveal.ts`: `timeline` (~265–394): the merge's `meets` (~295), the SIMULATED tag (~348–349), the row placement loop (~364–385); `partsOf` (~242).
- `site/src/components/Comparison.svelte`: `stepOf` (~25), the rows loop (~50–70).
- Tests: `reveal.test.ts`, `Comparison.test.ts`.

**1. Columns in turn order.**
- **The helper.** Add `export type Column = { row: Row; sides: Side[] }` and `export function columns(t: Timeline): Column[]` to reveal.ts.
- **Which rows split.** A row with both sides is "moved" when `phaseStep(row.you.phase) !== phaseStep(row.expert.phase)`. A moved row gives two columns, `{ row, sides: ["expert"] }` and `{ row, sides: ["you"] }`. Every other row gives one column with both sides, or with the side it has.
- **Order.** Sort the columns stably by `phaseStep` of the phase they show (a moved half by its own side's phase). Ties keep `t.rows` order. A row with no decision on either side (the end row) goes last.
- **Comparison.svelte.** Renders `columns(t)`.
  - A side not in `sides` shows the "—" chip.
  - The header is the phase of the column's side or sides.
  - The pill is the row's status on both halves.
  - `.why` (the grading reason, Timing Difference included) goes under the later half only. The earlier half's `.why` reads "You made this play in <phase>" / "The expert made this play in <phase>", naming where the other half is, with the phase in lower case as compare's timing note writes it.
  - The Both chip never shows on a moved half.
- **The hover.**
  - A moved row's halves land on each side's own beat, through the placement loop's per-side beat (the `at` list), instead of the earlier one only. Each beat shows only that side's part.
  - `partsOf` gives a moved row's part with the other side empty. No line is red on a moved half: red marks lines missing from the other side, and the other side's play isn't on this beat.
  - Every other row keeps the "one note per row, on the earlier beat" rule.

**2. "Blocks simulated" only in combat after blocks.** Tag your beats whose frame is at or after the first blockers frame, but only while that frame's `phaseStep` is a combat step: declare blockers, combat damage or end of combat (`STEPS`). Your main 2 and end-of-turn beats lose the tag.

**3. A join at the end.**
- **When the lines meet at the end.** In `meets`, a pair of the two lines' last frames also counts when both paths end at an `end` node and those nodes' `endKey` views are equal. The same node, as in HOB-009, is the usual case. Nothing is left to agree on, since both sides have no remaining plays.
- **What the join shows.** The merge code adds that final beat joined, with `MERGED`.
- **What doesn't join.** No board earlier than that joins. Two boards in different phases (your Main 2 against the expert's combat) are not the same state.

**Review Focus (tests):**
1. **HOB-009's moved-play shape** (TST): the expert casts X in main 1 and you cast it in main 2.
   - `columns` order: the expert's main 1 cast half, the attack, your main 2 cast half, the end.
   - The headers: Main 1, Declare attackers, Main 2.
   - Under the Main 1 half: "—" for you, and "You made this play in main 2".
   - Under the Main 2 half: the Timing Difference note.
2. **A row in the same phase** on both sides keeps one column, as today, and the Both chip still shows for a Same row with equal texts.
3. **SIMULATED:** on a line with simulated blocks, the tag is on the blockers and damage beats, and not on a main 2 or end beat.
4. **Merge at the end:** two paths reaching the same end node with different earlier plays end on a joined beat carrying `MERGED`. Two paths whose ends differ stay split.

**Steps:**
- [x] **Step 1:** failing tests (above). Run, expect FAIL.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3:** print HOB-009's beats and columns on the user's path `[1, 1, 1, 0, 0, 2]` (a probe as in Task 5h's report; delete it after). Check the columns read Main 1, Main 1, Declare attackers, Combat damage, Main 2, Main 2, End, and the last beat is joined. No screenshots: the user looks at the joint review.
- [x] **Step 4: commit** `fix(site): the Reveal's table follows the turn; simulated blocks tagged in combat only; lines join at a shared end`.

### Amendment 14 (2026-11-09, joint review, HOB-009): when simulated blocks count as real, and which rows a simulated combat drops

**Why:** on the user's HOB-009 line (path `[1, 1, 1, 0, 0, 2]`) the score was "Matched 1 of 1".
- **The board didn't match.** Their board at the attack lacked the expert's summoning-sick Patient Instructor and Human Soldier, so the helper's block key missed and Forge's AI blocked.
- **The blocks did match.** The AI left Bilbo, Luckwearer unblocked, as the real opponent had.
- **Today's rule** (`realBlocks`, compare.ts ~286) wants the whole board equal at blocks. Once it fails, `late` (~322) drops every row with a play after the attack on either line. That includes the main 1 Patient Instructor the user only cast in main 2.

**Design (user, 2026-11-09; short note per docs/workflow.md):**
1. **Real for the grade.** The user's line counts as having the real blocks when all three hold:
   - the attack equals the expert's (`equal(attack, expert)`, as today);
   - the blocks are the same: each attacker blocked by the same creatures, compared by card (`blocksOf`, as today);
   - the combat ends the same way: the same creatures died in combat, and both players' life totals are equal at the end of combat.

   The rest of the board (hand, summoning-sick creatures, untapped lands) no longer matters. The end of combat is the user's call; it is not the end of the turn, since main 2 plays (a drain) would change the totals. When the line counts as real, nothing is "Not Counted", and the "Blocks simulated" tag and caption don't show.
2. **When the blocks or the outcome differ,** a row drops out of the score only when both plays came after the attack: the user's after the simulated combat, the expert's after the real one. Every other row is graded:
   - the expert played before combat and the user only after: graded, and a proven timing difference makes it Different (user: "you should be penalized that you didn't make the play in the first place");
   - the user played before combat and the expert after: graded;
   - a play on one side only: graded, as today.
3. **Unchanged:** the attack row's own grading, the pipeline (grade.py's puzzle grade, the helper's block key), the puzzle files, and Task 5i's split columns.

**Expected on HOB-009's line:** "Matched 2 of 4". The attack and the Island are Same. Patient Instructor is Different (main 2 against a proven main 1, and a different discard). The Bilbo discard is Different.

**Approaches:** one sensible way: the two rules in compare.ts (`realBlocks`, `late`). Everything that shows "simulated" reads `blocksReal`. The other ways considered:
- a pipeline change (key the helper's block overrides on combat only): it would change every fingerprint and regenerate all puzzles for the same effect on the score;
- a separate "same blocks" flag beside `blocksReal`: two flags for one fact.

### Task 5j (site only; after Task 5i)

**Files:**
- `site/src/lib/compare.ts`: `realBlocks` (~286–298), `compare`'s `late` / `after` (~318–350), and the outcome helper near ~75 (`DEATH_OR_LIFE` events).
- Wherever the "Blocks simulated by Forge's AI" caption is written (play.ts / events.ts: find it). It shows only when `blocksReal` is false.
- reveal.ts reads `blocksReal` already (SIMULATED tag).
- Tests: `compare.test.ts`, `reveal.test.ts`.

**Review Focus (tests, TST):**
1. **HOB-009's shape.** The boards differ at the attack, and the attack, the blocks (none) and the outcome are the same. `realBlocks` is true, no row is Not Counted, the score is 2 of 4 as above, and there is no SIMULATED tag.
2. **The same blocks, a different outcome.** A pump before combat on the user's line makes a creature die on the other side, or a life total differ. The line is simulated.
3. **Different blocks.**
   - Expert before combat, user after: counted, and Different on a proven timing.
   - Both after: Not Counted.
   - User before, expert after: counted.
4. **Different attackers:** simulated, as today.

**Steps:**
- [x] **Step 1:** failing tests. Run, expect FAIL.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3: measure.** Over the 43 puzzles, take every user path the earlier Limited probe enumerated (all paths through each puzzle's graph, or a capped sample per puzzle; say which). Count:
  - how many paths change from simulated to real;
  - how many rows change from Not Counted to counted;
  - how the scores move (a histogram of old against new).

  List HOB-009's line, and three others where the score changed, for the user.
- [x] **Step 4: commit** `fix(site): simulated blocks that match the real ones and their outcome count as real; a simulated combat drops only rows both lines played after it`.

### Amendment 15 (2026-11-09, joint review, HOB-009): the graph hover says what happened on that beat, nothing else

**Why:** on the user's HOB-009 line (`[1, 1, 1, 0, 0, 2]`) the hover was wrong on most beats. The full table is in the ledger.
- A play's whole result showed on its first beat: the discard appeared on the cast beat.
- Headings named the play instead of the step.
- A draw and its discard were two beats.
- The user's lone main 2 resolution read "Both of you".

**The cause:** Amendment 12 had the hover read the table's rows. A row describes a whole play, and a beat shows one moment of it.

**Design (user, 2026-11-09; approach A, short note per docs/workflow.md):**
1. **The heading** is the beat's step (`stepOf`'s name: Main 1, Declare attackers, Combat damage, Main 2, …), always.
2. **The body** is a You | Expert table.
   - Each column holds that side's lines that are new on this beat: the frame's caption, seatless.
   - A side with nothing new is blank, which is correct.
   - On a joined beat before the lines part, one "Both of you" column.
   - From the merge on, the joined beat shows the lines each side newly has. In HOB-009 the merge beat is the user's main 2 trigger resolving: You has those lines, Expert is blank.
   - The beat's facts (MERGED, the split, "Blocks simulated", "You locked in here") stay as the grey line.
3. **No grading in the hover.** No `notCounted`, no row text: grading is the table's. `partsOf` stops reading `Beat.rows`. The table keeps `rowSaid`, the rows and the columns.
4. **A choice made while an item resolves has no beat of its own in the Reveal.** This covers a discard, a scry or a "choose" at a node whose stack top is the resolving item.
   - Its decision board's frame folds into the resolution frame that follows. The captions join: the draw, then the discard and the rest. The folded frame keeps the board's `at`.
   - A cast is then three beats: on the stack; resolves with its trigger on the stack; the trigger resolves with draw, discard and token.
   - Targets chosen as a spell or trigger goes on the stack are not folded.
   - The beat the row note lands on is now the folded beat, which is a stop.
   - Play mode is untouched: `lineFrames` is the Reveal's.

**Acceptance (user, 2026-11-09): the beat tables, checked in chat before anyone opens the site.** For each line, print one row per beat with these columns:
- beat number;
- stop or step;
- joined or split;
- each line's step;
- the heading;
- the facts;
- the You lines;
- the Expert lines.

The lines:
- HOB-009 `[1, 1, 1, 0, 0, 2]` (the user's);
- HOB-003 `[1, 1, 2, 1]` (Ravening Warg first);
- one HOB-020 path that differs from the expert's in main 1;
- one puzzle whose lines part at the first beat.

The controller checks every row against 1–4, then shows the tables to the user. No screenshots or stability runs for this task.

### Task 5k (site only; with Task 5j in one dispatch)

**Files:**
- `site/src/lib/reveal.ts`:
  - `lineFrames` (~23–70): the fold;
  - `partsOf` (~242): per-beat lines only;
  - `timeline`'s merge loop: merge-beat captions.
- `site/src/components/Branches.svelte`: the tip's heading is the step; no `notCounted` line; `half` red-marking goes.
- Tests: `reveal.test.ts`, `Branches.test.ts`. Remove or rewrite the Task 5h/5i tests that pin row-based hover parts.

**Review Focus (tests, TST):**
1. **A cast with an ETB draw-then-discard** gives three beats, and the discard is on the third, not the first.
2. **A trigger's draw and discard** are one beat.
3. **A beat where one side does nothing** has a blank column, not a missing table.
4. **A merge beat** whose lines only one side had shows them under that side, never as "Both of you".
5. **No hover contains "Not counted"**, a pill, or a row's cause as its heading.

**Steps:**
- [x] **Step 1:** failing tests. Run, expect FAIL.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3:** the acceptance tables (above), written to the report.
- [x] **Step 4: commit** `fix(site): the graph hover says what happened on that beat; a choice during a resolution folds into it`.

### Amendment 16 (2026-11-09, joint review of the beat tables): the hover's wording, Both, footnotes, no empty phase beats; one-sided combat plays dropped

**The user's rulings on Task 5k's acceptance tables (2026-11-09):**
1. **Lands read "Played <land>"** in the Reveal's lines, not "<land> entered the battlefield".
2. **On a split beat, identical lines show once.** When both sides' new lines are identical, the hover shows one column headed "Both", as the table's Both chip does. The board stays split.
3. **A resolution leads with its cause.** "Patient Instructor's trigger resolves: Drew Lakeshore Apothecary; Discarded Lake-town Toymaker; Human Soldier was created". Every frame with a resolve line works this way, the folded choice frames included: the resolve line first, then a colon, then its effects in order, joined by "; ". This is the hover's and the table's text for the beat. The board's own caption may keep its lines.
4. **The hover is what happened, not grading.**
   - "Timing not recorded" and "Blocks simulated" leave the hover's facts. "You locked in here", the split and MERGED stay.
   - **A footnote**, small and below the table, reads "Forge's AI chose these blocks: the real opponent never faced this board". It shows only on the Declare blockers beat, and only when that side's blocks differ from the real ones (`blocksOf` differs). It does not show merely because the outcome differed.
   - The "(simulated by Forge's AI)" suffix comes off the hover's lines. Where it was, the same beat gets a footnote: "Forge's AI made the opponent's choice here".
5. **"No attackers" comes back** as that side's line on the Declare attackers beat of a line that didn't attack.
6. **No empty phase beats.**
   - A beat where neither side has a new line is dropped from the Reveal, with its graph dot, when it is the entry board of a main phase (HOB-009's beats 2 and 12 in Task 5k's table).
   - The board just before attackers are declared is kept and headed **"Beginning of combat"**.
   - The final beat is kept (Cleanup, the end of the turn).
   - The split and merge points must not move. Rows that landed on a dropped beat move to the next kept beat, which is a stop.
7. **Grading: the outcome rule stays** (user: "different life totals is a different outcome"). HOB-020's line, the same blocks and life 16 against 15, stays simulated for the grade. It gets no hover footnote, since its blocks match.
8. **Grading: one-sided plays during combat are dropped.** When the user's combat is not real (different attack, blocks or outcome), a row only one line has is Not Counted when its play came during combat: after its side's attack, before main 2. This covers, for example, the expert's combat-damage trigger choices that exist only because it attacked. One-sided main 2 and end-step plays stay graded.

### Task 5l (site only)

**Files:**
- `reveal.ts`: `lineFrames` (the fold), `partsOf`, `timeline` (beat drop, Beginning of combat, No attackers).
- `text.ts` / `events.ts` / `play.ts`: seatless land and resolve wording, where the Reveal's lines are built.
- `Branches.svelte`: Both column, footnote.
- `compare.ts`: rule 8.
- Tests beside each.

**Review Focus (tests, TST):** one test per numbered ruling. Rule 3 on a folded trigger and a plain spell. Rule 6 on HOB-009's shape, checking that the merge beat and the split beat are unchanged.

**Steps:**
- [x] **Step 1:** failing tests. Run, expect FAIL.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3: the acceptance tables again,** in full, every beat, the same columns plus a Footnote column. Same four lines (HOB-009 `[1,1,1,0,0,2]`, HOB-003 `[1,1,2,1]`, HOB-020 `[0,0,0,3]`, HOB-001 `[1,0,0]`), no abbreviation. Also give HOB-009's and HOB-001's Matched X of Y, and Task 5j's measure re-run for rule 8 (the same 3773 paths).
- [x] **Step 4: commit** `fix(site): the Reveal hover reads as play: Played X, X resolves: …, Both, footnotes, no empty phase beats; one-sided combat plays dropped from the score`.

### Amendment 17 (2026-11-09, joint review of Task 5l's tables): four wording fixes and the blocks blind spot

**The user's rulings (2026-11-09):**
1. **The "Combat damage" line goes** from the hover's lines. It repeats the heading: the beat reads "The opponent: 20 → 19; Bilbo, Luckwearer's trigger".
2. **A footnote shows only on a side whose lines differ from the other side's.** It never shows under a "Both" column. In HOB-003's beat 6, Forge chose the opponent's sacrifice on the user's line, and the result equals the real one.
3. **The final beat is kept only when it adds something.** If the last beat has no new lines and no fact, and the beat before it is in the same step, it is dropped. HOB-001's second Cleanup beat is such a case.
4. **The table chips (Claude's call, user agreed):** a resolution's cause reads "<card>'s trigger: …", with the possessive, and its lines are joined by "; ". For example: "Patient Instructor's trigger: Drew Lakeshore Apothecary; Discarded Lake-town Toymaker". The hover keeps "<card>'s trigger resolves: …", since there "resolves" tells the resolution beat from the beat the trigger went on the stack.
5. **Bug (Task 5l's concern 1):** `realBlocks` reads blocks with `blocksOf`, which sees only decision nodes. When a line's last decision is the attack, its blocks exist only in the attack edge's steps, so different blocks can compare equal. The fix: read the blocks from the steps' views, as the 5l footnote does, and share one helper between the footnote and `realBlocks`. Test: a TST line ending at its attack, with blocks different from the expert's, gives `realBlocks` false.

### Task 5m (site only)
- **Step 1:** failing tests, one per item 1–5. Run, expect FAIL.
- **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- **Step 3:** re-print the four acceptance tables in full (same lines and columns as Task 5l), plus each line's table chips (header, You chip, Expert chip, pill, why), and the 3773-path measure re-run for item 5 (how many paths changed between real and simulated).
- **Step 4:** commit `fix(site): the hover drops the repeated step line, footnotes only on a differing side, no empty last beat; chips read <card>'s trigger; real blocks read from the steps`.

### Amendment 18 (2026-11-09, joint review): one hover per graph row, a soft pill, the current-row marker the same shape

**The user's design (2026-11-09), from the mockup docs/mockups/reveal-graph-hover.html ("Soft pill, grey edge"):**
1. **One hover target per row.** A transparent rect, the full row (x 0, width W, height ROW, centred on the row), replaces the per-dot hit circles. Hovering either dot or the gap opens the same tooltip. Keyboard focus and the touch size (`pointer: coarse`) keep working on that one target per row.
2. **The hover pill.** It has the cast band's geometry, over the track only (x `TRACK_X`, width `TRACK_W`, height 24, rx 12). Its fill is white at 0.09 and its edge `#8a93a3` at 0.8 opacity, 1.2px. It fades in over 140ms ease-out and has no pointer events. On a cast row the band itself brightens (opacity 0.16 → 0.3) instead of a pill being drawn. The tooltip fades with it.
3. **The current-row marker is the pill's shape.** It is the same rect, on split and joined rows alike, replacing the two-dot ring and the joined circle. Its edge is a solid grey (`#8a93a3`), 2px, with no fill.

### Task 5n (site only; Branches.svelte, ~114–160 markup and the CSS)
- [x] **Step 1:** failing tests in Branches.test.ts:
  - each row has exactly one hit target, and hovering it opens that row's tip;
  - the hovered row gets its pill (or the band's hover class on a cast row);
  - the current marker is a rect with the pill's x, width, height and rx on a split row and on a joined row.
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors. No screenshots or stability runs (a small change; docs/workflow.md).
- [x] **Step 3: commit** `feat(site): one hover per graph row with a soft pill; the current-row marker matches it`.

### Amendment 19 (2026-11-09, joint review): the graph lines up with the boards; no current-column outline in the table

**The user's rulings (2026-11-09):**
1. **The graph lines up with the boards and scrolls with them.**
   - **Not sticky.** The side column (Reveal.svelte `.side-col`, ~274) loses `position: sticky` and its `min(100vh − 1rem, 42rem)` height. It scrolls with the page: "it looks a bit strange that it moves as I scroll". This supersedes Amendment 1's "sticky, so it stays in view".
   - **Top.** The graph panel (the scroller) starts at the same y as the board's table, below the board head and the captions, not at the head's top. The legend sits in the band the head and captions take: `--chrome`, as `.reveal-board` defines it.
   - **Bottom.** The panel ends where the boards end. `.side-col` stretches in the `.stage` grid row (`align-self: stretch`), so the graph is as tall as the boards column: one board when joined or side by side, both when stacked.
   - **Height changes.** The graph's height then changes only when the boards column does, at a stacked split or merge. That is the same moment the boards themselves change.
   - **The preview.** The hover preview is still drawn over the graph box.
   - **Narrow windows.** The narrow-window rules (≤1200px, Amendment 9) keep their column width.
2. **No current-column outline in the decision table.** Comparison's `current` prop, the `.col.current` outline (~66, ~184–187) and Reveal's `at` (~96–105), which only feeds it, all go. Delete them, don't hide them.

### Task 5o (site only; after Task 5n)
- [x] **Step 1:** failing tests:
  - Reveal.test.ts: the side column's CSS has no `position: sticky` and stretches; the legend's band equals `--chrome`.
  - Comparison.test.ts: no column ever has the `current` class, and the prop is gone.
  - Update any test that pins the current column (Task 5i's "the Main 2 half is current at your main 2 beat").
- [x] **Step 2:** implement. Site checks: vitest, svelte-check, 0 errors.
- [x] **Step 3: light check** (a layout change): screenshot HOB-009 at 1600×1000 joined, at a split beat, and scrolled down to the table, plus 1100×800 at a split. The graph panel's top must equal the board table's top within 2px, and its bottom the boards' bottom. Run gateA/reveal.mjs on HOB-003, HOB-009 and HOB-020 at 1600×1000, and report what it says about the side column (its box should move only at split or merge beats).
- [x] **Step 4: commit** `fix(site): the Reveal's graph lines up with the boards and scrolls with them; no current-column outline`.

### Gate A: card size (stop point)

- **Measure:** on HOB-003 (the widest board) and HOB-009, at the four window sizes, the median battlefield `[data-card]` width on:
  - the play board;
  - a matched turn's "Both of you" board (must equal play's);
  - a split board side by side (no rail; Amendment 1);
  - a split board stacked (must equal play's).
- **Stability (Amendment 1, item 8):** extend the scratch stability script, first making it wait for the opening run to end instead of a fixed sleep, and running sizes serially (ledger, Task 3). For all 43 puzzles, lock in at once, then Next through every stop. At each stop, record every `[data-card]` width and every `.reveal-board`, `.board-head`, `.captions` and side-column box. It passes when they change only at a split or merge beat (the side column never), at the four window sizes and scale 1.5.
- **Report** the table (ratios and absolute card px) and screenshots to the user, with the proposed floor's effect: which window sizes go side by side. The user sets `FLOOR`; a one-line commit changes it if needed.

### Gate B: the user's look

Stop. The user locks in a few real puzzles, some with a different line, and watches the Reveal. Fixes they rule go in as amendments with the two plan reviewers (docs/workflow.md). Then come the final whole-branch review (engineering and Limited), the joint review, and the PR. The roadmap's 4b row is updated when the plan starts, at each gate, and when it lands.
