import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, land, movedPlay, node, puzzle, view } from "../test/fixture";
import { endKey, type Decision, type Row } from "./compare";
import { logLines, type Diff, type RunStep } from "./play";
import { applyStep } from "./walk";
import type { Option, Puzzle, View } from "./puzzle";
import { AI_BLOCKS, AI_CHOICE, beatOf, columns, dropEmpty, frameOf, hoverOf, inStep, lineFrames, LOCKED, MATCHED, MERGED, rankStep, partsOf, rowSaid, saidText, seatless, SIMULATED, stepOf, timeline, UNTIMED, type Beat, type LineFrame, type Side, type Timeline } from "./reveal";
import { phaseStep, STEPS } from "./text";

// The graded rows a beat carries (its columns' rows).
const rowsOn = (x: Timeline, i: number) => x.beats[i].rows.map((c) => c.row);
const step = (kind: RunStep["kind"], diff: Diff, extra: Partial<RunStep> = {}): RunStep => ({ kind, diff, ...extra });
const item = (name: string, targets: (number | string)[] = [], controller: "expert" | "opponent" = "expert") => ({ name, controller, targets });

// A pass edge from node 0 to node 1 carrying `steps`; the child is `end`, the board the last step reaches.
function edge(start: View, steps: RunStep[], end: View, opt: Partial<Option> = {}, extra: Partial<Puzzle> = {}): Puzzle {
  const p = puzzle([node(0, "priority", start, [[0, { action: "pass" }, 1]]), node(1, "priority", end)], extra);
  p.nodes[0].options[0] = { ...p.nodes[0].options[0], steps, ...opt };
  return p;
}

const bears = card(4, "Bears");
const state = (id: number) => fixture.nodes.find((n) => n.id === id)!.state; // fixture.ts's `node` is a builder

// root_start UPKEEP; root_steps: DRAW (draws Elk), MAIN1 (phase only). Node 0 (MAIN1, pass or activate) passes to the
// end node 1 with steps MAIN2 (your life 19) and END_OF_TURN (life 18).
const elk = card(7, "Elk");
const stepsPuzzle: Puzzle = puzzle(
  [
    node(0, "priority", view({ phase: "MAIN1", expert: { hand: [elk] } }), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 7, ability: "x" }, 1]]),
    node(1, "end", view({ phase: "END_OF_TURN", expert: { life: 18, hand: [elk] } })),
  ],
  {
    root_start: view({ phase: "UPKEEP" }),
    root_steps: [step("phase", { phase: "DRAW", expert: { hand: [elk] } }, { phase: "DRAW" }), step("phase", { phase: "MAIN1" }, { phase: "MAIN1" })],
  },
);
stepsPuzzle.nodes[0].options[0].steps = [step("phase", { phase: "MAIN2", expert: { life: 19 } }, { phase: "MAIN2" }), step("phase", { phase: "END_OF_TURN", expert: { life: 18 } }, { phase: "END_OF_TURN" })];

// A pass that resolves Bears.
const castPuzzle = edge(
  view({ stack: [item("Bears")] }),
  [step("resolve", { stack: [], expert: { battlefield: [bears] } }, { card: 4 })],
  view({ expert: { battlefield: [bears] } }),
);

const lf = (phase: string, kind?: RunStep["kind"], extra: Partial<LineFrame> = {}): LineFrame => ({
  view: view({ phase }),
  edge: 0,
  final: false,
  ...(kind && { step: step(kind, {}) }),
  pause: "step",
  caption: [],
  said: [],
  ...extra,
});

// Forge announces a spell, takes its targets and costs, then stacks it: the nodes between have an empty stack and no
// board of their own. Node 0 casts Shock at the Wolf (targets node 1, cost node 2); node 3, the stacked spell, is a lone pass.
const wolf = card(20, "Wolf");
const shock = card(3, "Shock", { power: 0, toughness: 0 });
const castShock = () => {
  const p = puzzle([
    node(0, "priority", view({ expert: { hand: [shock] }, opponent: { battlefield: [wolf] } }), [[0, { action: "cast", card: 3 }, 1], [1, { action: "pass" }, 5]]),
    node(1, "targets", view({ opponent: { battlefield: [wolf] } }), [[0, { targets: [20] }, 2]]),
    node(2, "cost", view({ opponent: { battlefield: [wolf] } }), [[0, { action: "pay" }, 3]]),
    node(3, "priority", view({ stack: [item("Shock", [20])], opponent: { battlefield: [wolf] } }), [[0, { action: "pass" }, 4]]),
    node(4, "end", view({ opponent: { graveyard: [wolf] } })),
    node(5, "end", view()),
  ]);
  p.nodes[2].options[0].steps = [step("cast", { stack: [item("Shock", [20])] }, { player: "expert", card: 3 })];
  p.nodes[3].options[0].steps = [step("resolve", { stack: [] }, { card: 3 }), step("deaths", { opponent: { battlefield: [], graveyard: [wolf] } })];
  return p;
};

describe("lineFrames", () => {
  it("gives each decision node its own frame, at the position decided there, and each run its decision", () => {
    const fs = lineFrames(fixture, fixture.expert_path);
    expect(fs.map((f) => f.at)).toEqual([0, 1, 5, 9, 10, undefined]); // positions 2 and 7 are targets nodes: no frame
    expect(fs.map((f) => f.decision)).toEqual([undefined, 0, 1, 5, 9, 10]);
    expect(fs.at(-1)!.view).toBe(state(20));
    expect(fs.map((f) => f.pause)).toEqual(Array(6).fill("stop"));
  });

  it("plays the steps before each decision board, pausing as play does, and holds in watched runs", () => {
    const fs = lineFrames(stepsPuzzle, [0]);
    expect(fs.map((f) => f.view.phase)).toEqual(["UPKEEP", "DRAW", "MAIN1", "MAIN2", "END_OF_TURN", "END_OF_TURN"]);
    expect(fs.map((f) => f.at)).toEqual([undefined, undefined, 0, undefined, undefined, undefined]);
    expect(fs.map((f) => f.pause)).toEqual(["step", "step", "stop", "hold", "step", "stop"]);
  });

  it("captions each frame with the log lines new at it, and all of them together are the whole log", () => {
    const fs = lineFrames(castPuzzle, [0]);
    expect(fs.flatMap((f) => f.caption)).toEqual(logLines(castPuzzle, [0]).filter((l) => !l.heading).map((l) => l.text));
    expect(fs.find((f) => f.step?.kind === "resolve")!.caption).toContain("Bears resolves");
  });

  const cast = [0, 0, 0, 0];

  it("gives a spell's target and cost nodes no frame: the cast frame answers them, and always stops", () => {
    const fs = lineFrames(castShock(), cast);
    expect(fs.map((f) => f.step?.kind)).toEqual([undefined, "cast", "deaths", undefined]);
    expect(fs.map((f) => f.at)).toEqual([0, 2, undefined, undefined]);
    expect(fs.map((f) => f.pause)).toEqual(["stop", "stop", "step", "stop"]);
    expect(fs.map((f) => f.decision)).toEqual([undefined, 0, 0, 0]);
    expect([1, 2].map((n) => frameOf(fs, n))).toEqual([1, 1]);
  });

  it("keeps a targets node whose stack isn't empty as a board of its own", () => {
    const p = castShock();
    p.nodes[1].state = view({ stack: [item("Shock")] });
    expect(lineFrames(p, cast).map((f) => f.at)).toEqual([0, 1, 2, undefined, undefined]);
  });

  it("answers a trigger's target with the trigger's frame, which holds the cast it absorbed", () => {
    const p = castShock();
    p.nodes[2].options[0].steps = [step("cast", { stack: [item("Shock")] }, { player: "expert", card: 3 }), step("trigger", { stack: [item("Wolf")] }, { fired: { player: "expert", card: "Shock" } })];
    const fs = lineFrames(p, cast);
    expect(fs[1].step?.kind).toBe("trigger");
    expect(fs[1].merged?.map((m) => m.kind)).toEqual(["cast"]);
    expect([fs[1].at, fs[1].pause]).toEqual([2, "stop"]);
  });
});

describe("inStep", () => {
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

  // Frames of one step group, MAIN1 throughout: `d` is the decision whose run the frame plays.
  const run = (d: number | undefined, ...extra: Partial<LineFrame>[]) => extra.map((e) => lf("MAIN1", undefined, { decision: d, ...e }));

  it("pairs run by run: cast with cast, resolve with resolve, and the shorter run holds while the other plays on", () => {
    const you = [...run(undefined, { at: 0, pause: "stop" }), ...run(0, {}, {}, { at: 1, pause: "stop" })];
    const expert = [...run(undefined, { at: 0, pause: "stop" }), ...run(0, {}, { at: 1, pause: "stop" }), ...run(1, {}, { at: 2, pause: "stop" })];
    const out = inStep(you, expert);
    expect(out.map((x) => [x.you, x.expert])).toEqual([[0, 0], [1, 1], [2, 2], [3, 2], [3, 3], [3, 4]]);
    expect(out.map((x) => x.pause)).toEqual(["stop", "step", "stop", "stop", "step", "stop"]);
  });

  it("doesn't stop every later rank for a line that finished early", () => {
    const you = [lf("MAIN1"), lf("MAIN1", undefined, { pause: "stop" })]; // locked in: its last frame stops
    const expert = [lf("MAIN1"), lf("MAIN1"), lf("BEGIN_COMBAT", "phase"), lf("MAIN2", "phase"), lf("MAIN2")];
    expect(inStep(you, expert).map((x) => x.pause)).toEqual(["step", "stop", "step", "step", "stop"]);
  });
});

// Node 0 (MAIN1, Bears in hand) casts Bears (steps: cast, resolve) or passes. The cast leads to a pass-only node, then the
// end. Both lines then pass through MAIN2 and END_OF_TURN steps that each take 1 of the opponent's life, so each keeps its frame.
const grizzly = card(4, "Grizzly Bears");
const lateSteps = () => [step("phase", { phase: "MAIN2", opponent: { life: 19 } }, { phase: "MAIN2" }), step("phase", { phase: "END_OF_TURN", opponent: { life: 18 } }, { phase: "END_OF_TURN" })];
const twoLines: Puzzle = puzzle(
  [
    node(0, "priority", view({ expert: { hand: [grizzly] } }), [[0, { action: "cast", card: 4 }, 1], [1, { action: "pass" }, 3]]),
    node(1, "priority", view({ expert: { battlefield: [grizzly] } }), [[0, { action: "pass" }, 2]]),
    node(2, "end", view({ phase: "END_OF_TURN", expert: { battlefield: [grizzly] }, opponent: { life: 18 } })),
    node(3, "end", view({ phase: "END_OF_TURN", expert: { hand: [grizzly] }, opponent: { life: 18 } })),
  ],
  { cards: { "Grizzly Bears": info("Grizzly Bears") } },
);
twoLines.nodes[0].options[0].steps = [step("cast", { stack: [item("Grizzly Bears")], expert: { hand: [] } }, { card: 4 }), step("resolve", { stack: [], expert: { battlefield: [grizzly] } }, { card: 4 })];
twoLines.nodes[0].options[1].steps = lateSteps();
twoLines.nodes[1].options[0].steps = lateSteps();

const t = (path: number[]) => timeline(fixture, path);
const sides = (x: Timeline) => x.beats.map((b) => [b.you, b.expert, b.split]);

describe("timeline", () => {
  it("splits a spell with different targets at the two cast frames, with no decision boards before them", () => {
    const p = castShock();
    const elk = card(21, "Elk");
    for (const n of p.nodes.slice(0, 3)) n.state.opponent.battlefield.push(elk);
    // The expert's target is the Wolf (option 0) and yours the Elk (option 1): the lines differ at the targets node.
    p.nodes[1].options.push({ index: 1, label: { targets: [21] }, child: 6 });
    p.nodes.push(node(6, "cost", p.nodes[2].state, [[0, { action: "pay" }, 3]]));
    // The Elk line also differs in the opponent's life, so the lines are not the same board when they cast.
    p.nodes[6].options[0].steps = [step("cast", { stack: [item("Shock", [21])], opponent: { life: 18 } }, { player: "expert", card: 3 })];
    const x = timeline({ ...p, expert_path: [0, 0, 0, 0] }, [0, 1, 0, 0]);
    expect(x.beats.map((b) => [b.you, b.expert, b.split]).slice(0, 2)).toEqual([[0, 0, false], [1, 1, true]]);
    expect([x.you[1].step?.kind, x.expert[1].step?.kind]).toEqual(["cast", "cast"]);
  });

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
    expect(sides(x)).toEqual([[0, 0, false], [1, 1, false], [1, 2, true], [2, 3, true], [2, 4, true], [3, 5, true]]);
    expect(x.beats[2].pause).toBe("stop");
    expect(rowsOn(x, 2).map((r) => r.status)).toEqual(["only_expert"]);
    expect(rowsOn(x, 2)[0].expert!.name).toMatch(/Shock/);
  });

  it("opens joined on a puzzle with an opening run", () => {
    // stepsPuzzle (Task 1) with the expert's line through node 0's second option: they split at node 0, after the opening.
    const x = timeline({ ...stepsPuzzle, expert_path: [1] }, [0]);
    expect(x.beats.findIndex((b) => b.split)).toBe(2); // the opening is joined (main 1's empty entry board is dropped); the first differing frame splits
    expect(beatOf(x, "expert", 0)).toBe(2);
  });

  it("splits on an order swap, names both moves, and merges where the lines meet", () => {
    const x = t([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]); // Shock, then Mountain: both reach node 9
    expect(sides(x)).toEqual([[0, 0, false], [1, 1, true], [2, 2, false], [3, 3, false], [4, 4, false], [5, 5, false]]);
    // Swapped plays are Same rows, which land on no beat: the split beat says what each side did from its captions.
    expect(x.beats[1].rows).toEqual([]);
    expect(partsOf(x, 1)).toEqual([{ you: [expect.stringMatching(/^Cast .*Shock/), expect.any(String)], expert: ["Played Mountain"], both: false }]);
    expect(x.beats[2].notes).toEqual([MERGED]);
  });

  it("locks in early: your board holds its last board, labelled, while the expert's plays on", () => {
    const x = t([1]);
    const last = x.beats.at(-1)!;
    expect([last.you, last.expert]).toEqual([1, 5]);
    expect(last.tags.you).toContain(LOCKED);
  });

  it("finds each side's decision beat", () => {
    const x = t([1, 1, 0]);
    expect(beatOf(x, "expert", 5)).toBe(2); // the Adventure cast at node 9
    expect(beatOf(x, "you", 2)).toBe(3); // no attack, at node 45
  });

  it("tags the expert's unproven timing from the play until its last fitting slot has passed", () => {
    const p = { ...fixture, timing: { "1": ["main1", "before_blocks"] } }; // the Shock
    const x = timeline(p, [1, 1, 0]);
    const tagged = x.beats.filter((b) => b.tags.expert.includes(UNTIMED)).map((b) => b.expert);
    expect(new Set(tagged)).toEqual(new Set([2, 3])); // nodes 9 and 35; node 14 is at blocks
  });

  it("never gives a reason in any note", () => {
    for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]])
      for (const b of t(path).beats) for (const n of b.notes) expect(n).not.toMatch(/\b(so|because|too late|was the difference|better|should)\b/i);
  });
});

describe("stops", () => {
  it("never show a blank note, and filling it adds no stop", () => {
    for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0], [0, 2, 0, 0, 0, 0, 0, 0, 1], [0, 2, 0, 0, 0, 0, 1, 0, 2, 1, 0]]) {
      const x = t(path);
      const stops = x.beats.filter((b) => b.pause === "stop");
      expect(stops.length).toBeGreaterThan(0);
      for (const b of stops) expect(b.notes.length + b.rows.length, path.join()).toBeGreaterThan(0);
    }
  });

  // twoLines with the expert's line casting Bears, yours passing: the lines split at once, then play main 2 and the end step.
  const lines = () => timeline({ ...twoLines, expert_path: [0, 0] }, [1]);

  it("stops where the plays differ, at the merge and the end, not where only the boards' differences change", () => {
    const x = lines();
    expect(x.beats.map((b) => b.pause)).toEqual(["stop", "stop", "stop", "hold", "stop"]); // the empty end beat is dropped, the one before it ends the playback
    expect(x.beats[3].notes).toEqual([]); // main 2: the boards differ here as they did a beat before
  });

  it("states a stop no rule spoke for as what the side that moved did, or the step it is in", () => {
    const x = lines();
    expect(x.beats[2].notes).toEqual(["Main 1"]);
    expect(partsOf(x, 2)).toEqual([{ you: [], expert: ["Grizzly Bears resolves: Grizzly Bears entered the battlefield"], both: false }]); // your board holds, so it says nothing new
    expect(x.beats).toHaveLength(5); // the end step adds nothing the beat before it didn't (Amendment 17)
    const joined = t(fixture.expert_path).beats.slice(0, -1).filter((b) => b.pause === "stop");
    expect(joined.length).toBeGreaterThan(0);
    for (const b of joined) expect(b.notes.join()).not.toMatch(/^You:|The expert:/);
  });

  it("names a step as the graph does: the later phase, first-strike damage by its own name", () => {
    expect(stepOf([lf("MAIN1"), lf("MAIN2")]).name).toBe("Main 2");
    expect(stepOf([lf("COMBAT_DAMAGE", "damage", { step: step("damage", {}, { first_strike: true }) })]).name).toBe("First-strike damage");
  });
});

// Review fixes: the branches the first tests left unpinned. Each puzzle is the smallest that reaches its branch.

// Node 0 declares attackers; option 1 (the user's) goes through declare attackers and blockers, option 0 (the expert's) straight to main 2.
const crew = [grizzly, card(5, "Grizzly Bears")];
const combat = (phase: string, blockers: number[] = []) => view({ phase, expert: { battlefield: crew }, opponent: { battlefield: [wolf] }, combat: [{ attacker: 4, blockers }, { attacker: 5, blockers: [] }] });
const attackLines: Puzzle = puzzle(
  [
    node(0, "attackers", view({ phase: "BEGIN_COMBAT", expert: { battlefield: crew }, opponent: { battlefield: [wolf] } }), [[0, { attackers: [4] }, 1], [1, { attackers: [4, 5] }, 2]]),
    node(1, "end", view({ phase: "MAIN2", expert: { battlefield: crew }, opponent: { battlefield: [wolf] } })),
    node(2, "end", view({ phase: "MAIN2", expert: { battlefield: crew }, opponent: { battlefield: [wolf] } })),
  ],
  { cards: { "Grizzly Bears": info("Grizzly Bears"), Wolf: info("Wolf") }, expert_path: [0] },
);
attackLines.nodes[0].options[1].steps = [step("attackers", { phase: "DECLARE_ATTACKERS", combat: combat("").combat }), step("blockers", { phase: "DECLARE_BLOCKERS", combat: combat("", [20]).combat })];

// A phase the step table doesn't know (pipeline data is untrusted), and a step only the user's line has in it.
const oddLines: Puzzle = puzzle(
  [
    node(0, "priority", view({ phase: "ODD", expert: { hand: [elk], battlefield: [grizzly] } }), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 7, ability: "x" }, 2]]),
    node(1, "end", view({ phase: "ODD", expert: { hand: [elk], battlefield: [grizzly] } })),
    node(2, "end", view({ phase: "ODD2", expert: { hand: [elk], battlefield: [grizzly] } })),
  ],
  { expert_path: [0] },
);
oddLines.nodes[0].options[1].steps = [step("attackers", { phase: "ODD2", combat: [{ attacker: 4, blockers: [] }] })];

// Two options that read alike lead to different nodes; the user's ends the walk short of the end.
const twin: Puzzle = puzzle(
  [
    node(0, "priority", view(), [[0, { action: "pass" }, 1], [1, { action: "pass" }, 2]]),
    node(1, "end", view()),
    node(2, "priority", view()),
  ],
  { expert_path: [0] },
);

describe("review fixes", () => {
  it("labels the user's blocks simulated from the first frame with a blockers step until combat ends, and only when they are", () => {
    const x = timeline(attackLines, [1]);
    const first = x.you.findIndex((f) => f.step?.kind === "blockers");
    expect(first).toBe(2);
    const combat = (b: Beat) => phaseStep(x.you[b.you].view.phase) <= phaseStep("COMBAT_END");
    expect(x.beats.filter((b) => b.you >= first && combat(b)).every((b) => b.tags.you.includes(SIMULATED))).toBe(true);
    expect(x.beats.some((b) => b.you >= first && !combat(b))).toBe(true); // the end (main 2) frame
    expect(x.beats.filter((b) => b.you >= first && !combat(b)).some((b) => b.tags.you.includes(SIMULATED))).toBe(false);
    expect(x.beats.filter((b) => b.you < first).some((b) => b.tags.you.includes(SIMULATED))).toBe(false);
    expect(timeline({ ...attackLines, expert_path: [1] }, [1]).beats.some((b) => b.tags.you.includes(SIMULATED))).toBe(false);
  });

  it("captions the board that waits through a step only the other line has", () => {
    const x = timeline(attackLines, [1]);
    expect(x.beats.flatMap((b) => b.captions.expert)).toEqual(["This line skips Declare attackers", "This line skips Declare blockers"]);
    expect(x.beats.flatMap((b) => (b.notes.includes(MERGED) ? [] : b.captions.you))).toEqual([]); // the joined end shows the expert's own lines
  });

  it("leaves out the caption for a step the table doesn't know", () => {
    const x = timeline(oddLines, [1]);
    expect(x.beats.flatMap((b) => b.captions.expert)).toEqual([]);
  });

  it("labels a line that locked in even where the lines never split", () => {
    const x = timeline(twin, [1]);
    expect(x.beats.every((b) => !b.split)).toBe(true);
    expect(x.beats.at(-1)!.tags.you).toContain(LOCKED);
  });

  it("puts a decision's note on its own beat and stops there, after the split beat", () => {
    const x = t([0, 2, 0, 0, 0, 0, 0, 0, 1]); // Shock first, then the smaller attack
    const row = x.rows.find((r) => r.you?.kind === "attack")!;
    expect(row.status).toBe("different");
    const board = beatOf(x, "you", 8); // the decision board; the note waits for the attack's own first frame
    const i = x.beats.findIndex((b) => b.rows.some((c) => c.row === row));
    expect(i).toBeGreaterThan(board);
    // The sides reach the attack on different beats; the row shows once, on the earlier.
    expect(x.beats.filter((b) => b.rows.some((c) => c.row === row))).toHaveLength(1);
    expect(rowsOn(x, board)).not.toContain(row);
    expect(x.beats[i].pause).toBe("stop");
    expect(rowsOn(x, 0)).not.toContain(row);
    expect(x.beats.flatMap((b) => b.notes)).not.toContain(row.note);
  });

  it("says what each side cast on the beat where the plays show, never on the joined decision board before it", () => {
    const x = t([1, 1, 0]);
    const first = x.beats.findIndex((b) => b.split);
    expect(rowsOn(x, first).map((r) => r.status)).toEqual(["only_expert"]);
    expect(partsOf(x, first)[0].expert[0]).toMatch(/^Cast .*Shock/);
    expect(x.beats[first - 1].rows).toEqual([]);
  });

  it("keeps the decision board joined where both lines still show it, and splits at the first frame that differs", () => {
    const x = t([1, 1, 0]); // Mountain, then pass instead of Shock
    const first = x.beats.findIndex((b) => b.split);
    expect(first).toBeGreaterThan(0);
    const [d, c] = [x.beats[first - 1], x.beats[first]];
    expect(JSON.stringify(x.you[d.you].view)).toBe(JSON.stringify(x.expert[d.expert].view)); // the decision board, joined
    expect(JSON.stringify(x.you[c.you].view)).not.toBe(JSON.stringify(x.expert[c.expert].view));
    expect(x.beats.slice(first).every((b) => b.split)).toBe(true);
  });

  it("stays split where the boards match but the plays left differ", () => {
    // Shock first, the trigger on the Wolf instead of Bears, and 3 damage to Bears: the boards at node 13 match, the plays after don't.
    const x = t([0, 2, 0, 0, 0, 0, 1, 0, 2, 1, 0]);
    expect(endKey(fixture, x.you[4].view)).toBe(endKey(fixture, x.expert[4].view));
    // The ends match, so the lines join there and nowhere before.
    expect(x.beats.slice(1, -1).every((b) => b.split)).toBe(true);
    expect(x.beats.flatMap((b, i) => (b.notes.includes(MERGED) ? [i] : []))).toEqual([x.beats.length - 1]);
  });
});

// Amendment 7. Node 0 resolves Bears on the pass; node 1 is the decision after it (two options, so a stop), then the end.
describe("a decision board that shows nothing new", () => {
  const two = (): [number, Option["label"], number][] => [[0, { action: "pass" }, 1], [1, { action: "activate", card: 7, ability: "x" }, 1]];
  const resolved = { stack: [], expert: { battlefield: [bears] } };
  const decide = (after: View) => {
    const p = puzzle([node(0, "priority", view({ stack: [item("Bears")] }), two()), node(1, "priority", after, two()), node(2, "end", after)]);
    p.nodes[0].options[0].steps = [step("resolve", resolved, { card: 4 })];
    p.nodes[1].options[0].child = 2;
    return p;
  };
  const same = () => view(resolved);

  it("gets no frame of its own: the board before it carries its position and its stop", () => {
    const fs = lineFrames(decide(same()), [0, 0]);
    expect(fs.map((f) => f.step?.kind)).toEqual([undefined, "resolve", undefined]);
    expect(fs.map((f) => f.at)).toEqual([0, 1, undefined]);
    expect(fs[1].pause).toBe("stop");
    expect(fs[1].caption).toContain("Bears resolves");
  });

  it("keeps its frame when the board differs, even by the phase alone", () => {
    for (const after of [view({ ...resolved, opponent: { life: 18 } }), view({ ...resolved, phase: "DECLARE_ATTACKERS" })])
      expect(lineFrames(decide(after), [0, 0]).map((f) => f.at)).toEqual([0, undefined, 1, undefined]);
  });

  it("keeps it when the line ends there: a locked-in last run shows its own board", () => {
    expect(lineFrames(decide(same()), [0]).map((f) => f.final)).toEqual([true, false, true]);
  });

  it("keeps the decision frame of a run that goes cast, resolve, phase", () => {
    const phase = step("phase", { phase: "DECLARE_ATTACKERS" }, { phase: "DECLARE_ATTACKERS" });
    const p = decide(view({ ...resolved, phase: "DECLARE_ATTACKERS" }));
    p.nodes[0].options[0].steps = [step("resolve", resolved, { card: 4 }), phase];
    const fs = lineFrames(p, [0, 0]);
    expect(fs.map((f) => f.at)).toEqual([0, undefined, 1, undefined]);
    expect(fs[2].merged).toEqual([phase]);
  });

  const cast4 = [0, 0, 0, 0];

  it("answers a skipped casting node at the first frame at or after its edge, not the run's first", () => {
    const p = castShock();
    p.nodes[0].options[0].steps = [step("phase", { opponent: { life: 19 } }, { phase: "MAIN1" })]; // the priority edge has a step of its own
    const fs = lineFrames(p, cast4);
    expect(fs.map((f) => f.step?.kind)).toEqual([undefined, "phase", "cast", "deaths", undefined]);
    expect(fs.map((f) => f.at)).toEqual([0, undefined, 2, undefined, undefined]);
  });

  it("answers it with the new last frame, not the first, when the dropped frame was the only one at or after its edge", () => {
    const p = castShock();
    const board = { stack: [item("Shock", [20])], opponent: { life: 19 } };
    p.nodes[0].options[0].steps = [step("phase", { opponent: { life: 19 } }, { phase: "MAIN1" }), step("cast", board, { player: "expert", card: 3 })];
    p.nodes[2].options[0].steps = [];
    p.nodes[3].state = applyStep(applyStep(p.nodes[0].state, p.nodes[0].options[0].steps![0]), p.nodes[0].options[0].steps![1]);
    p.nodes[3].options.push({ index: 1, label: { action: "activate", card: 3, ability: "x" }, child: 4 });
    const fs = lineFrames(p, [0, 0, 0, 0]);
    expect(fs.map((f) => f.step?.kind)).toEqual([undefined, "phase", "cast", "deaths", undefined]);
    expect(fs.map((f) => f.at)).toEqual([0, undefined, 3, undefined, undefined]);
  });
});

// A beat no row speaks for shows each side's new caption lines under its step, one column when the board is joined.
describe("the part of a beat with no row", () => {
  const tl = (you: string[], expert: string[], split: boolean) =>
    ({
      you: [lf("MAIN1", undefined, { said: you })],
      expert: [lf("MAIN1", undefined, { said: expert })],
      beats: [{ you: 0, expert: 0, split, pause: "stop", rows: [], notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } }],
      rows: [],
      starts: { you: [], expert: [] },
    }) as Timeline;

  it("gives each side its lines on a split beat, and says nothing for a side that did nothing new", () => {
    expect(partsOf(tl(["Cast Ravening Warg"], ["Pinecone Strike resolves"], true), 0)).toEqual([{ you: ["Cast Ravening Warg"], expert: ["Pinecone Strike resolves"], both: false }]);
    expect(partsOf(tl([], ["Shock resolves"], true), 0)[0]).toMatchObject({ you: [], expert: ["Shock resolves"] });
    expect(partsOf(tl([], [], true), 0)).toEqual([]);
  });

  it("is one Both of you column on a joined beat", () => {
    expect(partsOf(tl(["Goblin Army attacks"], [], false), 0)).toEqual([{ you: ["Goblin Army attacks"], expert: ["Goblin Army attacks"], both: true }]);
  });

  it("tags a beat once however many untimed plays cover it", () => {
    const p = { ...fixture, timing: { "1": ["main1", "before_blocks"], "5": ["main1", "before_blocks"] } };
    const beats = timeline(p, [1, 1, 0]).beats;
    expect(beats.some((b) => b.tags.expert.includes(UNTIMED))).toBe(true);
    for (const b of beats) expect(b.tags.expert.filter((x) => x === UNTIMED).length).toBeLessThanOrEqual(1);
  });
});

// Final review fixes. A trigger that draws, then stops for a discard; the discard's two choices end in the same turn.
const swamp = card(5, "Swamp", { power: 0, toughness: 0 });
const pup = card(6, "Wolf");
function discarding(same = false, owner: "expert" | "opponent" = "expert") {
  const p = puzzle(
    [
      node(0, "priority", view({ expert: { library_count: 31, hand: [pup] } }), [[0, { action: "pass" }, 1]]),
      node(1, "discard", view({ stack: [item("Instructor", [], owner)], expert: { hand: [swamp, pup] } }), [[0, { cards: [6] }, 2], [1, { cards: [5] }, 3]]),
      node(2, "end", view({ expert: { hand: [swamp], graveyard: [pup] } })),
      node(3, "end", view({ expert: { hand: [pup], graveyard: [swamp] } })),
    ],
    { expert_path: [0, 0] },
  );
  p.nodes[0].options[0].steps = [step("trigger", { stack: [item("Instructor", [], owner)] }, { card: 9, fired: { player: owner, card: "Instructor" } })];
  // `same`: a step both choices share runs first, so the decision's first run frame is the same on both lines.
  const [a, b] = [{ expert: { hand: [swamp], graveyard: [pup] } }, { expert: { hand: [pup], graveyard: [swamp] } }];
  const lead = same ? [step("phase", { stack: [] }, { phase: "MAIN1" })] : [];
  p.nodes[1].options[0].steps = [...lead, step("resolve", { stack: [], ...a }, { card: 9, trigger: true })];
  p.nodes[1].options[1].steps = [...lead, step("resolve", { stack: [], ...b }, { card: 9, trigger: true })];
  return p;
}

describe("final fixes: captions", () => {
  it("a frame after a choice made mid-resolution captions the choice, not the lines the decision board showed", () => {
    const fs = lineFrames(discarding(), [0, 0]);
    // The choice has no beat of its own: its board folds into the resolution, so the draw, the resolve and the discard are one frame.
    expect(fs.find((f) => f.caption.includes("Instructor's trigger resolves"))!.caption).toEqual(["You drew Swamp", "Instructor's trigger resolves", "You discarded Wolf"]);
    expect(fs.flatMap((f) => f.caption).filter((l) => l === "You drew Swamp")).toHaveLength(1);
  });

  it("puts a note once, on the split beat, when the decision's first run frame is the same on both sides", () => {
    const x = timeline(discarding(true), [0, 1]);
    const row = x.rows.find((r) => r.status === "different")!;
    expect(x.beats.map((b, i) => (b.rows.some((c) => c.row === row) ? i : -1)).filter((i) => i >= 0)).toEqual([x.beats.findIndex((b) => b.split)]);
  });
});

// A declare-attackers decision: the expert attacks (steps: attackers, blockers), you don't.
const noAttack = (expertPath: number[] = [0]) => {
  const board = (phase: string) => view({ phase, expert: { battlefield: [grizzly] }, opponent: { battlefield: [wolf] } });
  const p = puzzle(
    [
      node(0, "attackers", board("DECLARE_ATTACKERS"), [[0, { attackers: [4] }, 1], [1, { attackers: [] }, 2]]),
      node(1, "end", board("MAIN2")),
      node(2, "end", board("MAIN2")),
    ],
    { cards: { "Grizzly Bears": info("Grizzly Bears"), Wolf: info("Wolf") }, expert_path: expertPath },
  );
  p.nodes[0].options[0].steps = [step("attackers", { phase: "DECLARE_ATTACKERS", combat: [{ attacker: 4, blockers: [] }] }), step("blockers", { phase: "DECLARE_BLOCKERS", combat: [{ attacker: 4, blockers: [20] }] })];
  return p;
};

describe("final fixes: skip captions", () => {
  it("says No attackers, not a skipped step, on a board that is at the attackers step and declared none", () => {
    const x = timeline(noAttack(), [1]);
    expect(x.beats.flatMap((b) => b.captions.you)).toEqual(["No attackers", "This line skips Declare blockers"]);
  });

  it("gives a side that locked in no skip captions, and a side that already reached the step none either", () => {
    // The expert's line ends in combat damage, yours plays on to main 2: the expert's board waits there, and skips nothing.
    const p = puzzle(
      [
        node(0, "priority", view({ phase: "MAIN1", expert: { hand: [elk] } }), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 7, ability: "x" }, 2]]),
        node(1, "end", view({ phase: "COMBAT_DAMAGE" })),
        node(2, "priority", view({ phase: "MAIN2" })),
      ],
      { expert_path: [0] },
    );
    p.nodes[0].options[0].steps = [step("phase", { phase: "COMBAT_DAMAGE" }, { phase: "COMBAT_DAMAGE" })];
    p.nodes[0].options[1].steps = [step("phase", { phase: "COMBAT_DAMAGE" }, { phase: "COMBAT_DAMAGE" }), step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })];
    const x = timeline(p, [1]);
    expect(x.beats.flatMap((b) => b.captions.expert)).toEqual([]);
    expect(x.beats.at(-1)!.tags.you).toContain(LOCKED);
    const locked = timeline(noAttack(), []);
    expect(locked.beats.flatMap((b) => b.captions.you)).toEqual([]);
  });
});

describe("final fixes: notes", () => {
  it("puts a no-attack decision's note on the attackers beat, once, not again in main 2", () => {
    const x = timeline(noAttack(), [1]);
    const row = x.rows.find((r) => r.status === "different")!;
    expect(x.beats.map((b, i) => (b.rows.some((c) => c.row === row) ? i : -1)).filter((i) => i >= 0)).toEqual([1]);
  });

  it("a split beat with a row carries no You/The expert note: the row says it", () => {
    const x = timeline(noAttack(), [1]);
    expect(x.beats[1].notes).toEqual([]);
    expect(x.beats[1].rows).toHaveLength(1);
    expect(partsOf(x, 1)[0]).toMatchObject({ you: ["No attackers"], expert: ["Grizzly Bears attacks"] }); // the frames' lines, not the row's chips
  });

  it("captions the expert's own lines on a merge beat, which the joined board shows once", () => {
    const x = t([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
    for (const [i, b] of x.beats.entries()) {
      if (b.split || i === 0 || !x.beats[i - 1].split) continue;
      const shown = [...x.you[b.you].caption, ...b.captions.you];
      for (const l of x.expert[b.expert].caption) expect(shown).toContain(l);
    }
  });
});

describe("final fixes: casting", () => {
  it("answers a trigger's target chosen over another item on the stack, as it does over an empty one", () => {
    const p = castShock();
    for (const n of p.nodes.slice(0, 3)) n.state.stack = [item("Other")];
    p.nodes[3].state.stack = [item("Other"), item("Shock", [20])];
    expect(lineFrames(p, [0, 0, 0, 0]).map((f) => f.at)).toEqual([0, 2, undefined, undefined]);
  });
});

// Amendment 12: what each side did, in the seatless past tense, as the table's chips and the graph's hover read it.
describe("seatless", () => {
  it("turns a leading You <verb> into what the side did, and leaves everything else alone", () => {
    const said = ["You drew Elk", "You discarded Elk", "You milled Elk", "You cast Shock on Wolf", "You activate Axe's ability", "You play Island", "Your Axe attacks", "The opponent's Wolf died", "You: 20 → 18", "Life: 20 → 18"].map(seatless);
    expect(said).toEqual(["Drew Elk", "Discarded Elk", "Milled Elk", "Cast Shock on Wolf", "Activated Axe's ability", "Played Island", "Your Axe attacks", "The opponent's Wolf died", "You: 20 → 18", "Life: 20 → 18"]);
  });
});

describe("a frame's seatless lines", () => {
  it("say the same lines as the caption with the player's cards plain and the leading You in the past tense", () => {
    const fs = lineFrames(discarding(), [0, 0]);
    expect(fs.map((f) => f.said.length)).toEqual(fs.map((f) => f.caption.length));
    expect(fs.flatMap((f) => f.said)).toEqual(expect.arrayContaining(["Drew Swamp", "Instructor's trigger", "Instructor's trigger resolves", "Discarded Wolf"]));
    expect(fs.flatMap((f) => f.caption)).toContain("You discarded Wolf"); // the play page's wording is untouched
  });
});

describe("rowSaid", () => {
  const row = (x: Timeline) => x.rows.find((r) => r.you)!;

  it("the discard-trigger shape: the trigger is the cause once, the combat draw comes first, then the discard", () => {
    const x = timeline(discarding(), [0, 0]);
    const d = row(x).you!;
    expect(rowSaid(x, "you", d)).toEqual({ cause: "Instructor's trigger", lines: ["Drew Swamp", "Discarded Wolf"] });
    expect(saidText(rowSaid(x, "you", d))).toBe("Instructor's trigger: Drew Swamp; Discarded Wolf");
  });

  it("two discards of one trigger differ only in the card, and the opponent's trigger keeps its controller", () => {
    const x = timeline(discarding(), [0, 1]);
    const r = x.rows.find((r) => r.status === "different")!;
    expect(rowSaid(x, "you", r.you!).lines).toEqual(["Drew Swamp", "Discarded Swamp"]);
    expect(rowSaid(x, "expert", r.expert!).lines).toEqual(["Drew Swamp", "Discarded Wolf"]);
    const o = timeline(discarding(false, "opponent"), [0, 0]);
    expect(rowSaid(o, "you", row(o).you!).cause).toBe("The opponent's Instructor's trigger");
  });

  it("stops at the end of its item's resolution frame: a later life change is not pulled under the cause", () => {
    const d = { kind: "choice", name: "your Bilbo's trigger", phase: "COMBAT_DAMAGE", step: 1, details: [], shown: [], told: ["Discard Y"] } as Decision;
    const fr = (extra: Partial<LineFrame>) => lf("COMBAT_DAMAGE", undefined, extra);
    const x = {
      you: [fr({ at: 1, said: ["Drew X"] }), fr({ decision: 1, said: ["Bilbo's trigger resolves", "Discarded Y"] }), fr({ decision: 1, said: ["Life: 20 → 18"] })],
      expert: [],
      beats: [],
      rows: [],
      starts: { you: [1], expert: [] },
    } as unknown as Timeline;
    expect(rowSaid(x, "you", d)).toEqual({ cause: "Bilbo's trigger", lines: ["Drew X", "Discarded Y"] });
  });

  it("a choice made inside a cast that no line shows is added in the past tense", () => {
    const d = { kind: "cast", name: "your Elk", phase: "MAIN1", step: 0, details: [], shown: [], told: ["Discard Wolf", "Sacrifice Bears"] } as Decision;
    const x = { you: [lf("MAIN1", undefined, { decision: 0, said: ["Cast Elk"] })], expert: [], beats: [], rows: [], starts: { you: [0], expert: [] } } as unknown as Timeline;
    expect(rowSaid(x, "you", d)).toEqual({ cause: "Cast Elk", lines: ["Discarded Wolf", "Sacrificed Bears"] });
  });

  it("names a land, a cast and a no-attack by the play, an attack by its attackers without their keywords, and never says your", () => {
    const x = t([1, 1, 0]);
    const said = x.rows.flatMap((r) => [r.you && rowSaid(x, "you", r.you), r.expert && rowSaid(x, "expert", r.expert)]).filter(Boolean);
    const causes = said.map((s) => s!.cause);
    expect(causes).toEqual(expect.arrayContaining(["Played Mountain", "No attack", "Attacked with Giant, Grizzly Bears"]));
    expect(causes.some((c) => /^Cast .*Shock on the opponent's Grizzly Bears$/.test(c))).toBe(true);
    for (const s of said) expect(JSON.stringify(s)).not.toMatch(/\b[Yy]our\b/);
  });

  it("a Combat damage row holds the deaths and life only, and an equip reads as an activation", () => {
    const x = t([1, 1, 0]);
    const dmg = x.rows.find((r) => r.expert?.kind === "damage")!;
    expect(rowSaid(x, "expert", dmg.expert!)).toEqual({ cause: "Combat damage", lines: ["The opponent's Grizzly Bears left the battlefield", "The opponent: 20 → 18"] });
    const axe = card(7, "Axe");
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { battlefield: [axe, bears] } }), [[0, { action: "activate", card: 7, ability: "Equip" }, 1], [1, { action: "pass" }, 1]]),
        node(1, "end", view({ stack: [item("Axe", [4])], expert: { battlefield: [axe, bears] } })),
      ],
      { expert_path: [0] },
    );
    p.nodes[0].options[0].steps = [step("cast", { stack: [item("Axe", [4])] }, { player: "expert", card: 7, ability: true })];
    const y = timeline(p, [1]);
    expect(rowSaid(y, "expert", y.rows[0].expert!)).toEqual({ cause: "Activated Axe's ability on Bears", lines: [] });
  });

  it("always shows the graded choice: a mode no line names is added, so two modes never read alike", () => {
    const charm = card(3, "Charm", { power: 0, toughness: 0 });
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [charm] } }), [[0, { action: "cast", card: 3 }, 1], [1, { action: "pass" }, 3]]),
        node(1, "modes", view(), [[0, { modes: ["Draw a card"] }, 2], [1, { modes: ["Gain 3 life"] }, 2]]),
        node(2, "end", view({ stack: [item("Charm")] })),
        node(3, "end", view({ expert: { hand: [charm] } })),
      ],
      { expert_path: [0, 0] },
    );
    p.nodes[1].options[0].steps = [step("cast", { stack: [item("Charm")] }, { player: "expert", card: 3 })];
    p.nodes[1].options[1].steps = p.nodes[1].options[0].steps;
    const [x, y] = [timeline(p, [0, 0]), timeline(p, [0, 1])];
    const [u, e] = [rowSaid(x, "you", x.rows[0].you!), rowSaid(y, "you", y.rows[0].you!)];
    expect(u).toEqual({ cause: "Cast Charm", lines: ["Choose: Draw a card"] });
    expect(e).toEqual({ cause: "Cast Charm", lines: ["Choose: Gain 3 life"] });
  });
});

// Amendment 15: the hover says what happened on that beat. A beat's step is its heading (the graph's), its body each side's new
// lines, and nothing about grading.
describe("partsOf", () => {
  const frame = (said: string[]) => lf("MAIN2", undefined, { said });
  // Beat 0 splits, beat 1 is joined again (the merge), the next beat after it too.
  const merged = (you: string[], expert: string[]) =>
    ({
      you: [frame(["Cast Elk"]), frame(you), frame([])],
      expert: [frame(["Cast Wolf"]), frame(expert), frame([])],
      beats: [
        { you: 0, expert: 0, split: true, pause: "stop", rows: [], notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } },
        { you: 1, expert: 1, split: false, pause: "stop", rows: [], notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } },
        { you: 2, expert: 2, split: false, pause: "stop", rows: [], notes: [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } },
      ],
      rows: [],
      starts: { you: [], expert: [] },
    }) as Timeline;

  it("a merge beat whose lines only you had shows them under You, with Expert blank, never as Both of you", () => {
    expect(partsOf(merged(["Elk's trigger resolves", "Drew Swamp"], []), 1)).toEqual([{ you: ["Elk's trigger resolves: Drew Swamp"], expert: [], both: false }]);
    expect(partsOf(merged([], ["Wolf's trigger resolves"]), 1)).toEqual([{ you: [], expert: ["Wolf's trigger resolves"], both: false }]);
  });

  it("from the merge on, a joined beat shows the lines each side newly has; a beat neither changed says nothing", () => {
    expect(partsOf(merged(["A"], ["B"]), 1)).toEqual([{ you: ["A"], expert: ["B"], both: false }]);
    expect(partsOf(merged(["A"], ["B"]), 2)).toEqual([]);
  });

  it("never reads a row: a graded row on the beat changes neither the lines nor the heading source", () => {
    const x = timeline(discarding(), [0, 1]);
    const i = x.beats.findIndex((b) => b.rows.some((c) => c.row.status === "different"));
    const before = JSON.stringify(partsOf(x, i));
    x.beats[i].rows = [];
    expect(JSON.stringify(partsOf(x, i))).toBe(before);
    expect(before).not.toMatch(/notCounted|cause/);
  });

  it("a trigger's draw and discard are one beat", () => {
    const x = timeline(discarding(), [0, 1]);
    const beatsWith = (re: RegExp) => x.beats.flatMap((_, i) => (partsOf(x, i).some((p) => [...p.you, ...p.expert].some((l) => re.test(l))) ? [i] : []));
    expect(beatsWith(/Drew Swamp/)).toHaveLength(1);
    expect(beatsWith(/Discarded Wolf/)).toEqual(beatsWith(/Drew Swamp/));
  });

  it("a Same row lands on no beat", () => {
    const x = t(fixture.expert_path);
    expect(x.beats.every((b) => b.rows.length === 0)).toBe(true);
  });
});

// A cast whose enters-the-battlefield trigger draws, then asks for a discard: on the stack; resolves with its trigger on the
// stack; the trigger resolves with the draw, the discard and the rest.
describe("a choice made while an item resolves", () => {
  const castDrawDiscard = () => {
    const elkCard = card(7, "Elk", { sick: true });
    const trig = [item("Elk")];
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [elk, pup], library_count: 31 } }), [[0, { action: "cast", card: 7, face: "Elk" }, 1]]),
        node(1, "priority", view({ stack: [item("Elk")], expert: { hand: [pup], library_count: 31 } }), [[0, { action: "pass" }, 2]]),
        node(2, "discard", view({ stack: trig, expert: { hand: [swamp, pup], battlefield: [elkCard], library_count: 30 } }), [[0, { cards: [6] }, 3], [1, { cards: [5] }, 4]]),
        node(3, "end", view({ expert: { hand: [swamp], graveyard: [pup], battlefield: [elkCard], library_count: 30 } })),
        node(4, "end", view({ expert: { hand: [pup], graveyard: [swamp], battlefield: [elkCard], library_count: 30 } })),
      ],
      { expert_path: [0, 0, 0] },
    );
    p.nodes[0].options[0].steps = [step("cast", { stack: [item("Elk")], expert: { hand: [pup] } }, { player: "expert", card: 7 })];
    p.nodes[1].options[0].steps = [step("trigger", { stack: trig, expert: { battlefield: [elkCard] } }, { card: 7, fired: { player: "expert", card: "Elk" } })];
    p.nodes[2].options[0].steps = [step("resolve", { stack: [], expert: { hand: [swamp], graveyard: [pup] } }, { card: 7, trigger: true })];
    p.nodes[2].options[1].steps = [step("resolve", { stack: [], expert: { hand: [pup], graveyard: [swamp] } }, { card: 7, trigger: true })];
    return p;
  };

  it("folds the choice's board into the resolution: three beats, the discard on the third", () => {
    const p = castDrawDiscard();
    const fs = lineFrames(p, [0, 0, 0]);
    const named = fs.filter((f) => f.said.length);
    expect(named).toHaveLength(3);
    const last = named[2];
    expect(last.said).toEqual(["Drew Swamp", "Elk's trigger resolves", "Discarded Wolf"]);
    expect(last.at).toBe(2); // the folded frame keeps the board's `at`
    expect(last.pause).toBe("stop");
    expect(named.slice(0, 2).flatMap((f) => f.said).some((l) => /Discarded|Drew/.test(l))).toBe(false);
  });

  // A choice made with another item under it on the stack folds only into the resolution of the stack's top.
  const underneath = (kind: string) => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [pup], library_count: 31 } }), [[0, { action: "pass" }, 1]]),
        node(1, kind, view({ stack: [item("Under")], expert: { hand: [pup], library_count: 31 } }), [[0, { cards: [6] }, 2]]),
        node(2, "end", view({ stack: [item("Under"), item("Over")], expert: { hand: [], library_count: 31 } })),
      ],
      { expert_path: [0, 0] },
    );
    p.nodes[0].options[0].steps = [step("trigger", { stack: [item("Under")] }, { card: 9, fired: { player: "expert", card: "Under" } })];
    p.nodes[1].options[0].steps = [step("cast", { stack: [item("Under"), item("Over")], expert: { hand: [] } }, { player: "expert", card: 6 })];
    return p;
  };

  it("a choice with an unrelated item on the stack, not resolving next, stays its own beat", () => {
    const fs = lineFrames(underneath("discard"), [0, 0]);
    expect(fs.some((f) => f.at === 1 && f.folded === undefined)).toBe(true);
  });

  it("targets chosen as a spell goes on the stack stay unfolded", () => {
    const fs = lineFrames(underneath("targets"), [0, 0]);
    expect(fs.some((f) => f.folded !== undefined)).toBe(false);
  });

  it("a cast's chip names its own trigger when the row holds the trigger's choice", () => {
    // No pass between the cast and the discard: Forge's trigger asks while the cast is still the open decision, so the discard joins its row.
    const elkCard = card(7, "Elk", { sick: true });
    const trig = [item("Elk")];
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [elk, pup], library_count: 31 } }), [[0, { action: "cast", card: 7, face: "Elk" }, 1]]),
        node(1, "discard", view({ stack: trig, expert: { hand: [swamp, pup], battlefield: [elkCard], library_count: 30 } }), [[0, { cards: [6] }, 2], [1, { cards: [5] }, 3]]),
        node(2, "end", view({ expert: { hand: [swamp], graveyard: [pup], battlefield: [elkCard], library_count: 30 } })),
        node(3, "end", view({ expert: { hand: [pup], graveyard: [swamp], battlefield: [elkCard], library_count: 30 } })),
      ],
      { expert_path: [0, 0] },
    );
    p.nodes[0].options[0].steps = [
      step("cast", { stack: [item("Elk")], expert: { hand: [pup] } }, { player: "expert", card: 7 }),
      step("resolve", { stack: [], expert: { battlefield: [elkCard] } }, { card: 7 }),
      step("trigger", { stack: trig }, { card: 7, fired: { player: "expert", card: "Elk" } }),
    ];
    p.nodes[1].options[0].steps = [step("resolve", { stack: [], expert: { hand: [swamp], graveyard: [pup] } }, { card: 7, trigger: true })];
    p.nodes[1].options[1].steps = [step("resolve", { stack: [], expert: { hand: [pup], graveyard: [swamp], life: 22 } }, { card: 7, trigger: true })];
    // The trigger's life gain comes after the discard: the chip ends at the choice, as the choice's own row does.
    const x = timeline(p, [0, 1]);
    const cast = x.rows.find((r) => r.you?.kind === "cast")!;
    expect(cast.you!.told).toEqual(["Discard Swamp"]);
    expect(saidText(rowSaid(x, "you", cast.you!))).toBe("Cast Elk. Elk's trigger: Drew Swamp; Discarded Swamp");
  });

  it("lands the discard's row note on the folded beat", () => {
    const x = timeline(castDrawDiscard(), [0, 0, 1]);
    const row = x.rows.find((r) => r.status === "different")!;
    const i = x.beats.findIndex((b) => b.rows.some((c) => c.row === row));
    expect(x.beats[i].pause).toBe("stop");
    expect(x.you[x.beats[i].you].said).toContain("Discarded Swamp");
  });
});

// Amendment 13. A play made in different phases on the two lines gets a column per phase; the lines join at the first
// identical board whatever the phases; "Blocks simulated" ends with combat.
describe("a play moved between phases", () => {
  const yours = [1, 0, 0];
  const x = () => timeline(movedPlay(), yours);
  const phaseOf = (c: { row: Row; sides: Side[] }) => c.row[c.sides[0]]?.phase;

  it("columns follow the turn: the expert's main 1 half, your main 2 half, then the end; an unmoved row keeps one column", () => {
    expect(columns(x()).map((c) => c.sides.join("+"))).toEqual(["expert", "you", ""]);
    expect(columns(x()).map(phaseOf)).toEqual(["MAIN1", "MAIN2", undefined]);
    expect(columns(timeline(movedPlay(), [0, 0])).map((c) => c.sides.join("+"))).toEqual(["you+expert", ""]);
  });

  it("puts each half on its own side's beat, with the other side's line empty", () => {
    const t = x();
    const [e, u] = columns(t).slice(0, 2);
    const at = (c: typeof e) => t.beats.findIndex((b) => b.rows.some((k) => k.row === c.row && k.sides.join() === c.sides.join()));
    expect(at(e)).toBeGreaterThanOrEqual(0);
    expect(at(u)).toBeGreaterThan(at(e));
    expect(partsOf(t, at(e))[0]).toMatchObject({ you: [] });
    expect(partsOf(t, at(u))[0]).toMatchObject({ expert: [] });
    expect(t.beats[at(u)].pause).toBe("stop");
  });

  it("a moved row graded Same still gets both halves a beat", () => {
    const t = timeline({ ...movedPlay(), timing: undefined }, yours);
    expect(t.rows[0].status).toBe("same");
    expect(t.beats.filter((b) => b.rows.some((k) => k.row === t.rows[0]))).toHaveLength(2);
  });

  it("joins at the first identical board, though the phases differ", () => {
    const t = timeline(movedPlay({ cross: true }), [1, 0, 1]);
    const i = t.beats.findIndex((b) => b.notes.includes(MERGED));
    expect(i).toBeGreaterThan(0);
    expect(columns(t).map((c) => c.sides.join())).toEqual(["expert", "expert", "you", "you", ""]);
    expect([t.you[t.beats[i].you].view.phase, t.expert[t.beats[i].expert].view.phase]).toEqual(["MAIN2", "MAIN1"]);
    expect(t.beats[i - 1].split).toBe(true);
    expect(t.beats.slice(i).every((b) => !b.split)).toBe(true);
  });

  it("joins at a shared end when the boards before it differ", () => {
    const t = timeline(movedPlay({ mid: { opponent: { life: 19 } } }), yours);
    const i = t.beats.findIndex((b) => b.notes.includes(MERGED));
    expect(i).toBe(t.beats.length - 1);
    expect(t.beats.slice(0, i).every((b) => b.split || b.you === 0)).toBe(true);
    expect(t.beats[i].split).toBe(false);
  });

  it("stays split while one line still has a different play, or the ends differ", () => {
    const t = timeline(movedPlay({ last: 1 }), yours); // the expert activates where you pass, and ends elsewhere
    expect(t.beats.slice(1).every((b) => b.split)).toBe(true);
    expect(t.beats.some((b) => b.notes.includes(MERGED))).toBe(false);
  });
});

describe("blocks simulated, merged frames", () => {
  it("tags a damage-trigger frame that absorbed the blockers step, not the main 2 after it", () => {
    const p = structuredClone(attackLines);
    p.nodes[0].options[1].steps = [
      step("attackers", { phase: "DECLARE_ATTACKERS", combat: combat("").combat }),
      step("blockers", { phase: "DECLARE_BLOCKERS", combat: combat("", [20]).combat }),
      step("trigger", { stack: [item("Wolf")] }, { fired: { player: "expert", card: "Wolf" } }),
    ];
    const x = timeline(p, [1]);
    const f = x.you.findIndex((fr) => fr.merged?.some((m) => m.kind === "blockers"));
    expect(f).toBeGreaterThan(0);
    expect(x.you[f].step?.kind).toBe("trigger");
    const tagged = x.beats.filter((b) => b.tags.you.includes(SIMULATED)).map((b) => b.you);
    expect(tagged).toContain(f);
    expect(tagged.every((j) => phaseStep(x.you[j].view.phase) <= STEPS.findIndex((s) => s.arena === "End of combat"))).toBe(true);
    expect(x.beats.at(-1)!.tags.you).not.toContain(SIMULATED);
  });
});

// Amendment 16 (user, 2026-11-09): the hover reads as play. One test per ruling.
describe("Amendment 16: the hover reads as play", () => {
  const one = (you: string[], expert: string[], split: boolean, captions: Record<Side, string[]> = { you: [], expert: [] }, tags: Record<Side, string[]> = { you: [], expert: [] }) =>
    ({
      you: [lf("MAIN1", undefined, { said: you })],
      expert: [lf("MAIN1", undefined, { said: expert })],
      beats: [{ you: 0, expert: 0, split, pause: "stop", rows: [], notes: [], tags, captions }],
      rows: [],
      starts: { you: [], expert: [] },
    }) as Timeline;

  it("1: a land reads Played X in the Reveal's lines; the play page keeps its own wording", () => {
    const x = t([1, 1, 0]);
    expect(x.you.flatMap((f) => f.said)).toContain("Played Mountain");
    expect(x.you.flatMap((f) => f.said)).not.toContain("Your Mountain entered the battlefield");
    expect(x.you.flatMap((f) => f.caption)).toContain("Your Mountain entered the battlefield");
  });

  it("2: identical new lines on a split beat are one Both column; different lines stay two, and the board stays split", () => {
    const same = one(["Goblin Army attacks"], ["Goblin Army attacks"], true);
    expect(partsOf(same, 0)).toEqual([{ you: ["Goblin Army attacks"], expert: ["Goblin Army attacks"], both: true }]);
    expect(same.beats[0].split).toBe(true);
    expect(partsOf(one(["A"], ["B"], true), 0)[0].both).toBe(false);
    expect(partsOf(one(["A"], [], true), 0)[0].both).toBe(false);
  });

  it("3: a resolution leads with its cause: a plain spell, a cast kept apart, and a folded trigger's draw and discard", () => {
    expect(partsOf(one(["Bears resolves", "Bears entered the battlefield"], [], false), 0)[0].you).toEqual(["Bears resolves: Bears entered the battlefield"]);
    expect(partsOf(one(["Cast Bears", "Bears resolves", "Bears entered the battlefield", "Bears' trigger"], [], false), 0)[0].you).toEqual(["Cast Bears", "Bears resolves: Bears entered the battlefield; Bears' trigger"]);
    expect(partsOf(one(["Drew Swamp", "Elk's trigger resolves", "Discarded Wolf"], ["Shock resolves"], true), 0)).toEqual([
      { you: ["Elk's trigger resolves: Drew Swamp; Discarded Wolf"], expert: ["Shock resolves"], both: false },
    ]);
    const x = timeline(discarding(), [0, 0]);
    const lines = x.beats.flatMap((_, i) => partsOf(x, i).flatMap((p) => p.you));
    expect(lines).toContain("Instructor's trigger resolves: Drew Swamp; Discarded Wolf");
    expect(lines.filter((l) => /^Drew|^Discarded/.test(l))).toEqual([]);
  });

  it("4: the hover's facts leave out the timing and simulated tags; they stay on the beats", () => {
    const x = one(["A"], ["B"], true, undefined, { you: [LOCKED, SIMULATED], expert: [UNTIMED] });
    x.beats[0].notes = ["Lines split here"];
    expect(hoverOf(x, 0).facts).toEqual(["Lines split here", LOCKED]);
    expect(x.beats[0].tags.you).toContain(SIMULATED);
  });

  it("4: the AI's choice loses its suffix in the lines and gives the beat a footnote", () => {
    const x = one(["Crude's trigger resolves (simulated by Forge's AI)", "Goblin died"], ["Crude's trigger resolves", "Goblin died"], true);
    expect(hoverOf(x, 0).parts[0].you).toEqual(["Crude's trigger resolves: Goblin died"]);
    expect(hoverOf(x, 0).parts[0].both).toBe(true); // the suffix was the only difference
    expect(hoverOf(one(["Crude's trigger resolves"], [], true), 0).footnotes).toEqual([]);
  });

  // Amendment 17, item 2: a footnote explains a difference between the sides, so it never sits under a Both column.
  it("A17-2: a footnote shows only when the sides' lines differ", () => {
    const same = one(["Crude's trigger resolves (simulated by Forge's AI)"], ["Crude's trigger resolves"], true, undefined, { you: [AI_BLOCKS], expert: [] });
    expect(hoverOf(same, 0).footnotes).toEqual([]);
    const differ = one(["Crude's trigger resolves (simulated by Forge's AI)", "Goblin died"], ["Crude's trigger resolves"], true, undefined, { you: [AI_BLOCKS], expert: [] });
    expect(hoverOf(differ, 0).footnotes).toEqual([AI_BLOCKS, AI_CHOICE]);
  });

  it("A17-1: the Combat damage line is the heading's, so it isn't repeated in the lines", () => {
    expect(partsOf(one(["Combat damage", "The opponent: 20 → 19", "Bilbo's trigger"], [], false), 0)[0].you).toEqual(["The opponent: 20 → 19", "Bilbo's trigger"]);
    expect(partsOf(one(["First-strike damage", "The opponent: 20 → 18"], [], false), 0)[0].you).toEqual(["The opponent: 20 → 18"]);
    expect(partsOf(one(["Combat damage"], [], false), 0)).toEqual([]);
  });

  describe("4: the blocks footnote", () => {
    // Root: pass is the expert's line (option 0), the activation is yours (option 1). Each then attacks with the Bears; the
    // opponent's Wolf blocks on `blockers` and the combat ends with `life` for the opponent.
    const [bears4, wolf30] = [card(4, "Bears"), card(30, "Wolf")];
    const board = (phase: string, blockers: number[] | null, life = 20) =>
      view({ phase, combat: blockers ? [{ attacker: 4, blockers }] : [], expert: { battlefield: [bears4] }, opponent: { life, battlefield: [wolf30] } });
    const chain = (base: number, blockers: number[], life: number) => {
      const ns = [
        node(base, "attackers", board("BEGIN_COMBAT", null), [[0, { attackers: [4] }, base + 1]]),
        node(base + 1, "priority", board("DECLARE_BLOCKERS", blockers), [[0, { action: "pass" }, base + 2]]),
        node(base + 2, "end", board("MAIN2", null, life)),
      ];
      Object.assign(ns[0].options[0], { steps: [step("attackers", { phase: "DECLARE_ATTACKERS", combat: [{ attacker: 4, blockers: [] }] }), step("blockers", { phase: "DECLARE_BLOCKERS", combat: [{ attacker: 4, blockers }] })] });
      return ns;
    };
    const build = (blockers: number[], life: number) =>
      puzzle(
        [node(0, "priority", board("MAIN1", null), [[0, { action: "pass" }, 100], [1, { action: "activate", card: 4, ability: "x" }, 200]]), ...chain(100, [], 20), ...chain(200, blockers, life)],
        { expert_path: [0, 0, 0], cards: { Bears: info("Bears"), Wolf: info("Wolf") } },
      );
    const noted = (x: Timeline) => x.beats.flatMap((b, i) => (hoverOf(x, i).footnotes.includes(AI_BLOCKS) ? [i] : []));

    it("shows on the Declare blockers beat only, when the blocks differ from the real ones", () => {
      const x = timeline(build([30], 20), [1, 0, 0]);
      const [i, ...rest] = noted(x);
      expect(rest).toEqual([]);
      expect(x.you[x.beats[i].you].step?.kind).toBe("blockers");
    });

    it("does not show when the blocks match and only the outcome differs", () => {
      const x = timeline(build([], 16), [1, 0, 0]);
      expect(x.beats.some((b) => b.tags.you.includes(SIMULATED))).toBe(true);
      expect(noted(x)).toEqual([]);
    });
  });

  it("5: a line that didn't attack says No attackers on the Declare attackers beat", () => {
    const x = timeline(noAttack(), [1]);
    expect(hoverOf(x, 1).parts[0].you).toEqual(["No attackers"]);
    expect(hoverOf(x, 1).parts[0].expert).toEqual(["Grizzly Bears attacks"]);
  });

  describe("6: no empty phase beats", () => {
    const names = ["UNTAP", "DRAW", "MAIN1", "MAIN1", "DECLARE_ATTACKERS", "DECLARE_ATTACKERS", "COMBAT_DAMAGE", "MAIN2", "MAIN2", "CLEANUP"];
    const lines: Record<number, string[]> = { 1: ["Drew Elk"], 3: ["Played Island"], 5: ["Bears attacks"], 6: ["Combat damage"], 8: ["Cast Shock"] };
    const made = () => {
      const fs = names.map((p, k) => lf(p, undefined, { said: lines[k] ?? [] }));
      const beats = names.map((_, k) => ({ you: k, expert: k, split: k >= 3 && k < 8, pause: "step", rows: [], notes: k === 8 ? [MERGED] : [], tags: { you: [], expert: [] }, captions: { you: [], expert: [] } }) as Beat);
      beats[7].rows = [{ row: { status: "different", note: "", why: "", counted: true }, sides: ["you"] }];
      beats[7].pause = "hold";
      return { you: fs, expert: fs.map((f) => ({ ...f })), beats, rows: [], starts: { you: [], expert: [] } } as Timeline;
    };

    it("drops the entry board of a main phase with nothing new, keeps the first, the last and the split and merge beats", () => {
      const x = made();
      const [split, merge] = [x.beats[3], x.beats[8]];
      dropEmpty(x);
      expect(x.beats.map((b) => b.you)).toEqual([0, 1, 3, 4, 5, 6, 8, 9]);
      expect(x.beats.find((b) => b.split)).toBe(split);
      expect(x.beats.find((b) => b.notes.includes(MERGED))).toBe(merge);
    });

    it("moves a dropped beat's rows to the next kept beat, which is a stop", () => {
      const x = made();
      dropEmpty(x);
      const at = x.beats.find((b) => b.you === 8)!;
      expect(at.rows).toHaveLength(1);
      expect(at.pause).toBe("stop");
    });

    it("heads the board just before attackers are declared Beginning of combat, and the beat that declares them Declare attackers", () => {
      const x = made();
      dropEmpty(x);
      const heads = x.beats.map((_, i) => hoverOf(x, i).head);
      expect(heads).toEqual(["Untap", "Draw", "Main 1", "Beginning of combat", "Declare attackers", "Combat damage", "Main 2", "Cleanup"]);
    });

    // Amendment 17, item 3.
    it("A17-3: the last beat goes when it adds no line and no fact and the beat before is in the same step", () => {
      const x = made();
      x.you.push(lf("CLEANUP")), x.expert.push(lf("CLEANUP"));
      x.beats.push({ ...x.beats[9], you: 10, expert: 10, pause: "stop", rows: [] });
      x.beats[9].pause = "step";
      dropEmpty(x);
      expect(x.beats.map((b) => b.you).at(-1)).toBe(9);
      expect(x.beats.at(-1)!.pause).toBe("stop");
    });

    it("A17-3: the last beat stays when it has a line or a fact, or is alone in its step", () => {
      const lined = made();
      lined.you.push(lf("CLEANUP", undefined, { said: ["Attercop's +1/+1 ends"] })), lined.expert.push(lf("CLEANUP"));
      lined.beats.push({ ...lined.beats[9], you: 10, expert: 10, pause: "stop", rows: [] });
      expect(dropEmpty(lined).beats.at(-1)!.you).toBe(10);
      const locked = made();
      locked.you.push(lf("CLEANUP")), locked.expert.push(lf("CLEANUP"));
      locked.beats.push({ ...locked.beats[9], you: 10, expert: 10, pause: "stop", rows: [], tags: { you: [LOCKED], expert: [] } });
      expect(dropEmpty(locked).beats.at(-1)!.you).toBe(10);
      expect(dropEmpty(made()).beats.at(-1)!.you).toBe(9);
    });

    it("timeline drops a main 1 entry beat that nothing happens on", () => {
      const p = puzzle(
        [
          node(0, "priority", view({ phase: "MAIN1", expert: { hand: [elk] } }), [[0, { action: "pass" }, 1], [1, { action: "pass" }, 2]]),
          node(1, "end", view({ phase: "MAIN2", opponent: { life: 19 } })),
          node(2, "end", view({ phase: "MAIN2", opponent: { life: 18 } })),
        ],
        { root_start: view({ phase: "UNTAP" }), root_steps: [step("phase", { phase: "DRAW", expert: { hand: [elk] } }, { phase: "DRAW" }), step("phase", { phase: "MAIN1" }, { phase: "MAIN1" })], expert_path: [0] },
      );
      const x = timeline(p, [1]);
      expect(x.beats.map((_, i) => hoverOf(x, i).head)).not.toContain("Main 1");
      expect(x.beats[0].you).toBe(0);
      expect(x.beats.at(-1)!.pause).toBe("stop");
    });
  });
});

describe("Amendment 16: a land played on an edge with steps", () => {
  it("reads Played X in the Reveal's lines and keeps the play page's wording in the caption", () => {
    const island = card(11, "Island", { power: 0, toughness: 0 });
    const p = puzzle(
      [
        node(0, "priority", view({ phase: "MAIN1", expert: { hand: [island] } }), [[0, { action: "play_land", card: 11 }, 1]]),
        node(1, "end", view({ phase: "MAIN2", expert: { battlefield: [island] } })),
      ],
      { expert_path: [0] },
    );
    p.nodes[0].options[0].steps = [step("phase", { phase: "MAIN2", expert: { hand: [], battlefield: [island] } }, { phase: "MAIN2" })];
    const fs = lineFrames(p, [0]);
    expect(fs.flatMap((f) => f.said)).toContain("Played Island");
    expect(fs.flatMap((f) => f.said).join()).not.toMatch(/entered the battlefield/);
    expect(fs.flatMap((f) => f.caption)).toContain("Your Island entered the battlefield");
  });
});
