import { describe, expect, it } from "vitest";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import { logLines, type Diff, type RunStep } from "./play";
import type { Option, Puzzle, View } from "./puzzle";
import { inStep, lineFrames, rankStep, type LineFrame } from "./reveal";
import { phaseStep } from "./text";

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
  ...extra,
});

describe("lineFrames", () => {
  it("gives each decision node its own frame, at the position decided there, and each run its decision", () => {
    const fs = lineFrames(fixture, fixture.expert_path);
    expect(fs.map((f) => f.at)).toEqual([0, 1, 2, 5, 7, 9, 10, undefined]);
    expect(fs.map((f) => f.decision)).toEqual([undefined, 0, 1, 2, 5, 7, 9, 10]);
    expect(fs.at(-1)!.view).toBe(state(20));
    expect(fs.map((f) => f.pause)).toEqual(Array(8).fill("stop"));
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

  it("doesn't stop every later rank for a line that finished early", () => {
    const you = [lf("MAIN1"), lf("MAIN1", undefined, { pause: "stop" })]; // locked in: its last frame stops
    const expert = [lf("MAIN1"), lf("MAIN1"), lf("BEGIN_COMBAT", "phase"), lf("MAIN2", "phase"), lf("MAIN2")];
    expect(inStep(you, expert).map((x) => x.pause)).toEqual(["step", "stop", "step", "step", "stop"]);
  });
});
