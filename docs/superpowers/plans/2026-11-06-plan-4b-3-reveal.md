# Plan 4b-3: The Reveal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After Lock in, the board replays the turn. While your line and the expert's agree, one board plays it ("Both of you"). At the first difference it splits into "Your turn" and "Expert's turn", side by side, moving in step through the phases and combat steps. Play stops wherever the lines differ, with a factual note. Under the boards, both lines' decisions sit as two rows of chips that jump the boards to that decision.

**Architecture:**
- **Site only.** No helper, pipeline or puzzle-format change: 4b-2's steps already hold every board the Reveal shows.
- **A pure module, `lib/reveal.ts`,** turns a puzzle and the user's path into a *timeline*:
  - each line's frames: the frames play would show, plus each decision node's board;
  - a list of *beats*, each naming one frame of each line, whether the boards are split, whether play pauses there, and the notes and labels to show.
- **`Board.svelte` gets a display mode** (`show` prop). It draws a given frame with the same layout, sizing and motion, and takes no clicks.
- **A new `Reveal.svelte`** holds one or two display Boards, the note, the controls and the decision rows. It replaces the play board once the play is locked in.
- **`Comparison.svelte`'s table becomes the decision rows.** The summary, the end-of-turn table and the held-up plays stay.

**Tech Stack:** Svelte 5 + TypeScript (site, vitest + jsdom). Headless Edge for the screenshot and stability checks.

**Spec:** [docs/superpowers/specs/2026-11-04-plan-4b-part-1-design.md](../specs/2026-11-04-plan-4b-part-1-design.md): Goal 5, Anti-goals, section "4b-3", and "Claude's calls" (read all of them first). Project spec: Reveal, in [the design](../specs/2026-10-23-whats-the-play-design.md). Structure prototype: `.superpowers/brainstorm/3699-1793821870/content/reveal-proto.html` ("Split at the difference").

## Claude's calls in this plan (check these)

1. **Where the lines split: the first move that differs, not the first comparison row that isn't "Same".** The lines agree at a path position when both nodes there are payments, or both options read the same (`describeKey`; an `alike` pick counts as its group's first option). The spec said "the first decision row that isn't the same". Rows can't place a difference in time. A "Same" row can also sit on a different board: two plays in swapped order both read "Same", but the boards between them differ. One board can only honestly show both lines while their moves are equal, step for step. A different land tapped never splits (payment isn't graded).
2. **The "Both of you" board shows your line.** Before the split the two lines differ at most in which lands paid.
3. **On Lock in, the Reveal starts playing at once** from the start of the turn, at the session's speed. Controls: Restart, Back, Play/Pause, Next, and the speed. **Next** jumps to the next stop and **Back** to the previous one, without animating. Play resumes from wherever the Reveal is. In play, Continue resumes and Skip finishes the run, so Play and Next are their counterparts here.
4. **The Reveal replaces the play board.** The locked, frozen board of 4a is gone after Lock in. Undo and Reset go with it: Lock in is final, as today.
5. **A caption under each board's title:** the "What happened" lines new at the current frame, e.g. "You cast Shock on Grizzly Bears". Without them, nothing on a replayed board says what a step was.
6. **Cards stay as big as in play wherever possible** (user, 2026-11-06: the board views and card sizing at the end of 4b-2 are what they want; keep cards big and readable).
   - The "Both of you" board is drawn as the play board is, at least as big: it also gets the log's column.
   - Side by side, each board has about half the width, so cards shrink. This is the one place the Reveal may make them smaller, and only once, at the split. Every beat after that keeps the split size, taken from the widest board in the puzzle, as in play.
   - **A size floor decides side by side or stacked.** The boards sit side by side only while their cards stay at least a floor fraction of the play board's card width. Below the floor they stack, each at full width, so they keep the play size. In display mode the rail narrows before the floor is checked, to win back width.
   - The floor is set from Task 4's measurement and the user's look at its screenshots, before Task 4 is committed. Proposed: 75%.
7. **Note wording**, one fact per line, at most 4 lines and then "And N more differences". The note never says why:
   - "The opponent's life: 18 on your board; 17 on the expert's"
   - "Grizzly Bears: as printed on your board; +1/+1 counter, 3/3 on the expert's"
   - "Patient Instructor: on the expert's battlefield only"
   - "Cards in hand: 2 on your board; 1 on the expert's"

   A decision's note is its comparison row's note, unchanged. Which land is tapped is never a difference.
8. **The decision rows** have one column per comparison row, in the comparison's order, with the step name above. Each column has a You chip, an Expert chip ("—" when that side has none) and the result pill. The row's note is the chips' tooltip. Clicking a chip shows the note under the boards. 4a's "The expert's line" list goes: the Expert row replaces it.
9. **Groups also break where the phase moves on without a boundary step** (an edge with no steps). Real format-2 puzzles always have the steps, so this only keeps the alignment sane on older or synthetic data.

## Global Constraints

- **CLAUDE.md:**
  - Tests first, with small synthetic fixtures (`TST`); tests never read `data/`.
  - No set code in source. Comments explain why, never restate the code.
  - No new dependency.
- **Site safety:**
  - Puzzle content renders as text only (no `innerHTML`, `{@html}` or similar).
  - Images only from `cards.scryfall.io` and `backs.scryfall.io`.
  - The CSP (`site/vite.config.ts`, `style-src 'self'`) holds: style through Svelte's `style:` and `el.animate`, never a `style` attribute in markup.
- **Anti-goals (spec):**
  - Notes state facts side by side, never a cause. No "so", "because", "too late", "was the difference", "better", "should".
  - No timing the data doesn't prove shown as fact. Hence the "Timing not recorded" label.
  - No game rules in the browser.
  - No board that jumps.
  - No tedium: adjustable speed, and Next skips ahead.
- **Layout stability (docs/workflow.md):** after the split, no beat changes the card size. Check at 2000×1064, 1600×1000, 1280×720, 1000×900, and at scale 1.5.
- **Card size (user, 2026-11-06):** the play board's look and card sizing from the end of 4b-2 stay exactly as they are. Task 3 must not change them (its stability check proves it). The Reveal's boards are as big as the size floor allows (Claude's call 6). Readability beats fitting two boards on one screen.
- **Line endings:** LF.
- **Models:** implementers and per-task reviewers on Sonnet. Plan reviews, the Limited review and the final review on Opus.
- **UI briefs:** the visual references are the prototype above (structure) and [docs/mockups/arena/](../../mockups/arena/) (the look). The implementer and the controller look at headless-Edge screenshots of real puzzles before the user does.
- **Run the site checks with** `cd site && npx vitest run && npx svelte-check`. Expected: all pass, 0 errors.

## Review Focus

The inputs most likely to break the Reveal that no task's main tests exercise. Each one's test is added to the task that owns it.

1. **You locked in before the end of the turn.** Your board holds its last board, labelled "You locked in here", while the expert's plays on. *Task 2: `locks in early`.*
2. **The same plays with another land tapped.** The Reveal never splits, and says the lines matched. *Task 2: `never splits over a payment`.*
3. **The expert attacked and you didn't** (combat steps on one side only). Your board waits through attackers, blocks and damage, and both meet at the next shared step. *Task 1: `inStep` test.*
4. **The same plays in another order.** It splits at the first move, and the note says "Your line and the expert's split here", since no row differs. *Task 2: `splits on an order swap`.*
5. **A chip jump, then Play.** The boards jump with no slide from a far board, and Play goes on from there. *Task 4: `a chip jumps to its decision at once, and Play goes on from there`, plus the screenshot step for the slide.*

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
  export type Paired = { you: number; expert: number; pause: Pause; end: boolean };
  export function inStep(you: LineFrame[], expert: LineFrame[], differ: (a: View, b: View) => boolean): Paired[];
  ```

**`lineFrames`:**
- A position is *auto* when its node is a `payment` or `forced(node)` returns an option; every other position is a *decision*. This is the same rule for both lines: the site takes exactly these by itself in play.
- With decision positions d₀ < d₁ < …, the line is a sequence of runs, as play shows them:
  - run 0 is `frames(p, path.slice(0, d₀), 0)`;
  - run k is `frames(p, path.slice(0, d_k), d_{k−1})`;
  - the last run is `frames(p, path, d_last)`.
  
  A run from position 0 other than the first drops the root's frames, as `take` does: `.slice(lead)` with `lead = frames(p, [], 0).length - 1`.
  
  With no decisions at all, the line is one run, `frames(p, path, 0)`.
- **Fields:**
  - `at`: run k's last frame (a node's own board) gets `at = d_k`. The path's last frame has none.
  - `decision`: every frame of run k > 0 gets `decision = d_{k−1}`.
- **`pause`:** a run's last frame is `"stop"`. Any other frame j is `pausesAfter(run, j, start)`, with `start` the run's source node's state (undefined for run 0). It is `"stop"` where that holds, else `"step"`. The opening run, and a last run that ends at an `end` node, are *watched* runs, as in play: their `"stop"`s become `"hold"`, except their last frame.
- **`caption`:** the non-heading lines of the line's log at this frame that the previous frame's log lacked, past their longest common prefix.
  - The log at run k's frame j is `logLines(p, prefix_k, { from: d_{k−1}, i: j + lead })`.
  - At run k's last frame it is `logLines(p, prefix_k)`.

**`inStep`** (both lists start at the boards where the lines split):
- **Groups:** a frame j > 0 starts a new group when `boundaryStep(f)` is set or `phaseStep(f.view.phase)` is later than the previous frame's.
- **Rank:** a group's rank is its first frame's, `4 * phaseStep(view.phase) + sub`. `sub` is 1 for an `attackers` boundary, 2 for `blockers` or a first-strike `damage`, 3 for other `damage`, and 0 otherwise. A group whose rank isn't above the one before it joins that one.
- **Merging by rank:**
  - A rank both lines have pairs their frames one by one. The shorter side holds its last frame.
  - A rank only one side has pairs its frames with the other side's current frame.
- **`end`:** the last pair of each merged rank.
- **`pause` of pair k:**
  - `"stop"` if a side that moved at k reached a frame whose own `pause` is `"stop"`, and that frame is a decision board (`at` set) or not the last of its line's group. A line's stop before a boundary waits for the other line.
  - `"stop"` if `end` holds and either side's current frame's `pause` is `"stop"`, or `differ(youView, expertView)`.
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
  const out = inStep(you, expert, () => false);
  expect(out.map((x) => [x.you, x.expert])).toEqual([[0, 0], [1, 1], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 3], [7, 3], [7, 4]]);
  expect(out.map((x) => x.end)).toEqual([false, false, true, true, true, true, true, false, true, true]);
});

it("moves a line's stop before a boundary to the end of the group, where both wait", () => {
  const you = [lf("MAIN1"), lf("MAIN1", undefined, { pause: "stop" }), lf("MAIN2", "phase")];
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("MAIN1"), lf("MAIN2", "phase")];
  expect(inStep(you, expert, () => false).map((x) => x.pause)).toEqual(["step", "step", "stop", "stop"]);
});

it("stops at a decision board mid-group, and at every group end where the boards differ", () => {
  const you = [lf("MAIN1"), lf("MAIN1", undefined, { at: 3, pause: "stop" }), lf("MAIN1"), lf("MAIN2", "phase"), lf("MAIN2")];
  const expert = [lf("MAIN1"), lf("MAIN1"), lf("MAIN1"), lf("MAIN2", "phase"), lf("MAIN2")];
  expect(inStep(you, expert, () => false).map((x) => x.pause)).toEqual(["step", "stop", "step", "step", "stop"]);
  expect(inStep(you, expert, () => true).map((x) => x.pause)).toEqual(["step", "stop", "stop", "step", "stop"]);
});
```

`stepsPuzzle` and `castPuzzle` are built in the test file, as described in the comments, with play.test.ts's `step` and `edge` helpers copied locally. Node 0 of `stepsPuzzle` gets a second option (`activate`) so it is a decision.

- [ ] **Step 2: Run** `cd site && npx vitest run src/lib/reveal.test.ts`. Expected: FAIL (no module `./reveal`).
- [ ] **Step 3: Implement `lineFrames` and `inStep`** in `site/src/lib/reveal.ts`. Comment why runs mirror `take` (the Reveal shows the boards play showed). Also comment why a line's stop before a boundary is deferred.
- [ ] **Step 4: Run the site checks** (Global Constraints). Expected: all pass.
- [ ] **Step 5: Commit** `feat(site): each line's Reveal frames and the two lines in step`.

### Task 2: The timeline: split, notes, labels, jumps

**Files:**
- Modify: `site/src/lib/reveal.ts`; `site/src/lib/compare.ts` (export `endKey`, ~line 242, unchanged).
- Test: `site/src/lib/reveal.test.ts`
- Read:
  - `site/src/lib/compare.ts`: `decisions` ~81, `compare` ~295 (`rows`, `blocksReal`), `Row`, `Decision` (`step`, `fits`).
  - `site/src/lib/text.ts`: `describeKey` ~263, `cardText` ~124, `find`.

**Interfaces:**
- Consumes: Task 1's `lineFrames`, `inStep`, `LineFrame`, `Pause`; `compare`, `decisions`, `endKey`, `type Row`, `type Decision` (compare.ts).
- Produces:
  ```ts
  export type Side = "you" | "expert";
  export type Beat = { you: number; expert: number; split: boolean; pause: Pause; notes: string[]; tags: Record<Side, string[]> };
  export type Timeline = { you: LineFrame[]; expert: LineFrame[]; beats: Beat[]; rows: Row[] };
  export function timeline(p: Puzzle, userPath: number[]): Timeline;
  export function boardNotes(p: Puzzle, you: View, expert: View): string[];
  export function beatOf(t: Timeline, side: Side, step: number): number; // a decision's beat; `step` is Decision.step
  export const MATCHED = "You and the expert made the same plays all turn";
  export const SPLIT = "Your line and the expert's split here";
  export const LOCKED = "You locked in here", SIMULATED = "Blocks simulated", UNTIMED = "Timing not recorded";
  ```

**`timeline`:**
- **The split position** `s`: the first position where the paths disagree (Claude's call 1). If one path is a prefix of the other, `s` is the shorter path's length. If both paths have the same length and agree throughout, the lines never split.
- **The split frames:**
  - `uS` is the first index in `you` whose `(at ?? Infinity) >= s`, or its last index if none; `eS` likewise in `expert`.
  - For k < uS, beat k is `{ you: k, expert: min(k, eS), split: false }`, with the frame's own pause.
  - Beat uS is the first split beat. Its pause is `"stop"`; its notes are the notes of the rows whose `you` or `expert` decision has `step === s` and status `"same"` excluded, else `[SPLIT]`.
  - From there, `inStep(you.slice(uS), expert.slice(eS), (a, b) => endKey(p, a) !== endKey(p, b))` gives the beats after it, with indexes shifted back.
- **A timeline that never splits** is the `you` frames alone, each beat `{ you: k, expert: min(k, last expert index), split: false }`. The last beat's notes are `[MATCHED]`.
- **Notes after the split:**
  - Where a side reaches `frameOf(side, d.step)` for one of its decisions `d`, that decision's row note (status not `"same"`, note not empty). `frameOf` is the first frame index whose `(at ?? Infinity) >= step`. A forced empty attack has no frame of its own, so its note goes with the next decision board.
  - At a stop that is a group's `end` with differing boards, `boardNotes(p, youView, expertView)`.
  - Duplicate lines are dropped.
- **Tags:**
  - `tags.you` gets `LOCKED` on beats where `you` is the line's last frame and the user's last node isn't `end`.
  - `tags.you` gets `SIMULATED` when `compare(...).blocksReal` is false, from the first `you` frame with a `blockers` step (its own or merged) on.
  - `tags.expert` gets `UNTIMED` where the expert frame's `decision` belongs to a cast or activation with `fits.length >= 2`. The decision is the last of `decisions(p, p.expert_path)` with `step <= decision`.
- **`beatOf(t, side, step)`:** the first beat whose `side` index is `frameOf(side, step)`.

**`boardNotes`:**
- **What is compared:**
  - lands are read untapped (as `endKey`);
  - the seat `expert` is the player in both games ("your board" is the user's line, "the expert's" the expert's line).
- **Lines, in this order:**
  1. **Life:** "Life: A on your board; B on the expert's", then "The opponent's life: …".
  2. **Your hand size:** "Cards in hand: A on your board; B on the expert's".
  3. **Battlefield cards, by name, your seat then the opponent's, names sorted.** An opponent's card is prefixed "The opponent's ".
     - On one board only: "Name: on the expert's battlefield only" / "Name: on your battlefield only".
     - On both, with different states: "Name: X on your board; Y on the expert's". X and Y are each copy's `cardText` details (the part in parentheses, else "as printed"), sorted and joined with " and ".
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
  expect(x.beats[1].notes.join("\n")).toMatch(/^Only the expert: Cast .*Shock/m);
});

it("splits on an order swap, with the plain split note", () => {
  const x = t([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]); // Shock, then Mountain: every row "Same"
  expect(x.beats[0].split).toBe(true);
  expect(x.beats[0].notes).toEqual([SPLIT]);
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

it("tags the expert's unproven timing on that play's run only", () => {
  const p = { ...fixture, timing: { "1": ["main1", "main2"] } }; // the Shock
  const x = timeline(p, [1, 1, 0]);
  const tagged = x.beats.filter((b) => b.tags.expert.includes(UNTIMED)).map((b) => x.expert[b.expert].decision);
  expect(new Set(tagged)).toEqual(new Set([1, 2])); // the cast and its target belong to one decision
});

it("words the boards' differences as facts side by side", () => {
  const cards = { "Grizzly Bears": info("Grizzly Bears"), "Patient Instructor": info("Patient Instructor", "1", "3") };
  const p = puzzle([node(0, "end", view())], { cards });
  const you = view({ opponent: { life: 18 }, expert: { battlefield: [card(4, "Grizzly Bears")] } });
  const expert = view({ opponent: { life: 17 }, expert: { battlefield: [card(4, "Grizzly Bears", { counters: { P1P1: 1 }, power: 3, toughness: 3 }), card(7, "Patient Instructor", { power: 1, toughness: 3 })] } });
  expect(boardNotes(p, you, expert)).toEqual([
    "The opponent's life: 18 on your board; 17 on the expert's",
    "Grizzly Bears: as printed on your board; +1/+1 counter, 3/3 on the expert's",
    "Patient Instructor: on the expert's battlefield only",
  ]);
});

it("never words a tapped land as a difference, and caps the note at four lines", () => {
  const p = puzzle([node(0, "end", view())], { cards: { Mountain: { ...info("Mountain"), land: true } } });
  const mountain = (tapped: boolean) => view({ expert: { battlefield: [land(11, "Mountain", { tapped })] } });
  expect(boardNotes(p, mountain(true), mountain(false))).toEqual([]);
  const six = view({ expert: { battlefield: ["A", "B", "C", "D", "E", "F"].map((n, i) => card(30 + i, n)) } });
  const notes = boardNotes(p, six, view());
  expect(notes).toHaveLength(5);
  expect(notes[0]).toBe("A: on your battlefield only");
  expect(notes[4]).toBe("And 2 more differences");
});

it("never gives a reason in any note", () => {
  for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]])
    for (const b of t(path).beats) for (const n of b.notes) expect(n).not.toMatch(/\b(so|because|too late|was the difference|better|should)\b/i);
});
```

- [ ] **Step 2: Run** `cd site && npx vitest run src/lib/reveal.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `timeline`, `boardNotes`, `beatOf` and the constants. Export `endKey` from compare.ts, unchanged. (The Shock-first path walks nodes 0, 1, 5, 7, 9, 12, 13, 17, 35, 14, 19 to 20; the payment path walks 0, 2, 6, 8, 11, 23, 24, 25, 26, 27, 15, 16 to 44.)
- [ ] **Step 4: Run the site checks.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(site): the Reveal's timeline, split, notes and labels`.

### Task 3: Board's display mode

**Files:**
- Modify: `site/src/components/Board.svelte`
- Test: `site/src/components/Board.test.ts`
- Code locations in Board.svelte:
  - props ~line 20;
  - `run`/`view`/`log` ~33–39;
  - `moveTo` ~59;
  - the opening `$effect.pre` ~81–90;
  - `take` ~136;
  - the option deriveds ~222–245;
  - `pick` ~267, `playable` ~301, `drag` ~314, `beside` ~355;
  - `zones` ~612–655 (`inert` ~615, `holds` ~623);
  - top bar ~657–664;
  - `.main` `inert` ~668, the centre ~670–674, `.middle` `inert` ~681, `.go` ~705–723;
  - the log ~737–747;
  - `.arena` CSS ~766.

**Interfaces:**
- Consumes: `type Frame` (play.ts).
- Produces: Board's props `show?: { frame: Frame; animate: boolean }` and `compact?: boolean` (a narrower rail, display mode only; Task 4 sets it). When `show` is set:
  - Board draws `frame.view` with the same layout, `fit` and motion;
  - it renders no top bar, Controls, centre prompts, `.go` buttons or log, and the table takes the log's column;
  - it never calls `take`, and no card has a click handler or drag;
  - card hover and the hover preview work, and the graveyard and exile piles open their lists (reading cards in a replay).

  `walk` is still passed (Reveal passes `start(puzzle)`) and is never changed.

**Approach:**
- A derived `busy = !!run || !!show` replaces `run` in every guard that hides prompts, glows and handlers:
  - `pass`, `attack`, `noAttack`, `others`, `board`, `items`, `hint`;
  - `playable`, `beside`, `drag`, the zones' `holds`;
  - `take`'s early return;
  - `pick`, which returns undefined.
- `inert` on `.main`, `.middle` and the zones stays `!!run`, so hover works in display mode.
- The opening `$effect.pre` returns at once when `show` is set.
- The shown frame is internal state. An effect on `show` does one of two things:
  - with `animate` true and a frame already shown, `moveTo(shownView, frame, () => (shown = frame))`;
  - otherwise `settle()` and set it directly.
  
  `view` reads it when `show` is set. Comment why the frame is copied into state: the snap must measure the old board before it re-renders.

- [ ] **Step 1: Write the failing tests** in Board.test.ts, mounting as the file's existing tests do:
  - `"in display mode draws the given frame and nothing to act with"`:
    - with `show = { frame: { view: <node 9's state>, edge: 0, final: true }, animate: false }`, Giant `[data-card="8"]` and the opponent's Bears C `[data-card="20"]` are drawn;
    - there is no `.controls`, `.log`, `.go-btn` or `.topbar`;
    - clicking `[data-card="4"] button` leaves the passed `walk` unchanged and opens no `.menu`.
  - `"in display mode shows the hover preview"`: `mouseenter` on `[data-card="4"]` gives a `.preview`.
  - `"in display mode follows a new frame"`: changing `show` to node 20's state removes `[data-card="20"]` (Bears C died) and draws the Soldier `[data-card="60"]`.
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
- Consumes: Tasks 1–2's `timeline`, `beatOf`, `Beat`, `Timeline`, `Side`; Task 3's `show` prop; `SPEEDS`, `type Speed` (play.ts); `start` (walk.ts).
- Produces:
  - `Reveal.svelte` props `{ walk: Walk; speed: Speed (bindable) }`.
  - `Comparison.svelte` props `{ walk: Walk; onjump?: (side: Side, d: Decision | undefined) => void; current?: number }`. `d` is undefined for the held-up column, which jumps to the last beat. `current` is the highlighted column's index into `rows`.

**Reveal.svelte:**
- **State:** `t = timeline(puzzle, walk.path)` (derived once); `beat` (index); `playing` (starts true); `animate`; and `focus` (a jumped-to row's note, cleared on the next beat).
- **Timer:** an effect as Board's. While `playing`, after `SPEEDS[speed]`, or `max(2 × beat, 1200)` on a `"hold"`, it moves to beat + 1 with `animate = true`. It stops playing on reaching a `"stop"` beat or the last one.
- **Boards:**
  - unsplit: one display Board titled "Both of you" on the `you` frame;
  - split: "Your turn" on the `you` frame and "Expert's turn" on the `expert` frame, in a two-column grid.
  
  Each title is followed by its tags as pills: both sides' tags on the "Both" board. The current frame's `caption` sits under the title as text lines.
- **Side by side or stacked:** by the size floor (Claude's call 6), not a fixed breakpoint.
  - Reveal measures its width (`bind:clientWidth`, as Board's `.main`).
  - It stacks the split boards when a half-width board's card width (that width ÷ Board's `fit.cols`, minus the narrowed rail) would fall below `FLOOR` × the full-width card width.
  - `FLOOR` is one named constant, with a comment pointing at docs/workflow.md.
- **Display mode's narrow rail:** when split side by side, Board takes a `compact` prop. The rail's piles and stack card shrink, so the table gets the width. Play mode never sets it.
- **The note** (`focus`, else the beat's `notes`) shows between the boards and the controls, as text with `white-space: pre-line`.
- **Controls:** Restart (beat 0, playing), Back (the previous `"stop"` beat before the current one, else 0), Play/Pause, Next (the next `"stop"` beat after the current one, else the last), and the speed `<select>` bound to `speed`. Back, Next, Restart and a chip jump set `animate = false` and stop playing, except Restart, which plays.
- **Under the controls:** `<Comparison {walk} onjump current />`. `onjump(side, d)` sets `beat = beatOf(t, side, d.step)` (or the last beat), `focus = that row's note`, `animate = false`, `playing = false`. `current` is the last row whose earliest chip beat is at or before `beat`.

**Comparison.svelte:**
- The header, the end-of-turn table, the counter-target note and the held-up plays stay.
- The `<table>` of rows becomes the decision rows: a horizontally scrolling grid with one column per row and a step name on top (`stepOf`, as now). Under it:
  - a You chip and an Expert chip: buttons whose text is `said(d)`, `title` the row's note, class the row's status; "—" and disabled when that side has none;
  - the result pill (`LABEL`).
  
  The `current` column gets a gold outline.
- "The expert's line" block goes. Its "simulated" tag is covered by the chip's "Not graded" pill and its note.
- Comparison.test.ts's `.note` pre-line test moves to Reveal.test.ts, as the note's style there.

**App.svelte:** when `locked`, render `<Reveal {walk} bind:speed />` in place of the fieldset and Board. Comparison now renders inside Reveal. The fieldset stays for the unlocked board: 4a's freeze-on-lock tests no longer apply.

- [ ] **Step 1: Write the failing tests.**
  - Reveal.test.ts (fixture walk with path `[1, 1, 0]`, fake timers):
    - `"shows one board, Both of you, then splits into Your turn and Expert's turn"`: beat 0 has one `.reveal-board` whose title is "Both of you". After Next, two, titled "Your turn" and "Expert's turn", and the note contains "Only the expert".
    - `"plays at the chosen speed and stops at a stop"`: the Reveal's root `.reveal` carries `data-beat`. It starts at 0. With speed Fast, `vi.advanceTimersByTime(SPEEDS.Fast)` makes it 1. Every fixture beat is a stop (the fixture has no steps), so the Play button then reads "Play", and advancing again leaves it at 1.
    - `"Next and Back jump between stops; Restart goes to the start and plays"`: `data-beat` after each matches the stop indexes of `timeline(fixture, [1, 1, 0]).beats`.
    - `"a chip jumps to its decision at once, and Play goes on from there"`:
      - Clicking the Expert chip of the Adventure cast sets `data-beat` to `beatOf(t, "expert", 5)`, with no timer advanced.
      - The expert board draws node 9's cards, and the note is the row's note.
      - Play then advances to the next beat.
      - jsdom has no Web Animations, so whether the jump slides is checked in the screenshot step (the code passes `animate: false`).
    - `"a fully matched turn never splits and says so"`: on `fixture.expert_path`, Next to the last beat. There is one board throughout, and the note is `MATCHED`.
    - `"labels: You locked in here, Timing not recorded"`: on path `[1]` the last beat's "Your turn" title shows "You locked in here". With `timing: { "1": ["main1", "main2"] }`, the expert's Shock run shows "Timing not recorded".
    - `"the note keeps its line breaks"`: Reveal.svelte's `?raw` style has `white-space: pre-line` on the note.
    - `"a reveal board takes no clicks"`: clicking any `[data-card] button` in a `.reveal-board` changes no beat and opens no `.menu`.
  - App.test.ts:
    - Replace "Lock in freezes the board", "Lock in refuses a drop", "Lock in freezes the lands" and "drops the centre Lock in once the play is locked" with one test, `"Lock in replaces the board with the Reveal"`. After Lock in there are no Undo, Reset or "Lock in my play" buttons, a `.reveal` section shows, and "Matched N of M" still shows.
    - Keep "the expert's own line matches in full" with its Matched check.
  - Comparison.test.ts: `"one column per row, each chip calls onjump with its side and decision"`, mounting Comparison with a spy.
- [ ] **Step 2: Run** `cd site && npx vitest run`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** Reveal.svelte, the Comparison changes and App's switch. Style from docs/mockups/arena/ and Board's tokens (`--panel`, `--gold`, `--line`, `--diff`). Titles and tags follow the prototype's board headers.
- [ ] **Step 4: Run the site checks.** Expected: all pass, 0 errors.
- [ ] **Step 5: Screenshot check (implementer, then controller).** Headless Edge at 1600×1000 on HOB-009 and HOB-003, locked in at once (the user's line ends at the first decision, so it splits there). Capture:
  - the first beat;
  - the split beat;
  - a combat stop;
  - the last beat.
  
  Compare with the prototype and docs/mockups/arena/. Then at 1000×900: the boards are stacked and nothing overlaps.
- [ ] **Step 5b: Card-size measurement and the user's look (stop point).**
  - **Measure:** on HOB-003 (the widest board) and HOB-009, at the four window sizes, the median battlefield `[data-card]` width on:
    - the play board;
    - the "Both of you" board;
    - a split board side by side (rail narrowed);
    - a split board stacked.
  - **Report** the table and screenshots to the user with the proposed floor's effect: which sizes go side by side.
  - The user sets `FLOOR`. Nothing is committed before that.
- [ ] **Step 6: Reveal stability check (controller).** Extend the scratch stability script.
  - For all 43 puzzles, lock in at once, Next to the split beat, then Next through every stop.
  - At each, record every `[data-card]` box's width in each board.
  - Passes when the width is the same at every beat after the split, at the four window sizes and scale 1.5.
- [ ] **Step 7: Commit** `feat(site): the Reveal replays both lines after Lock in`.

### Gate: the user's look

Stop. The user locks in a few real puzzles, some with a different line, and watches the Reveal. Fixes they rule go in as amendments with the two plan reviewers (docs/workflow.md). Then come the final whole-branch review (engineering and Limited), the joint review, and the PR. The roadmap's 4b row is updated when the plan starts, at the gate, and when it lands.
