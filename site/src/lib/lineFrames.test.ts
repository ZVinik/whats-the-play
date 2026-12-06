import { describe, expect, it } from "vitest";
import { bears, castShock, discarding, edge, fixture, item, lf, node, state, step, stepsPuzzle, view } from "../test/fixture";
import { inStep, lineFrames, rankStep, seatless, type LineFrame } from "./lineFrames";
import { logLines } from "./play";
import { frameOf } from "./reveal";
import { phaseStep } from "./text";

// A pass that resolves Bears.
const castPuzzle = edge(
  view({ stack: [item("Bears")] }),
  [step("resolve", { stack: [], expert: { battlefield: [bears] } }, { card: 4 })],
  view({ expert: { battlefield: [bears] } }),
);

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
