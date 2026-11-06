import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, land, node, puzzle, view } from "../test/fixture";
import { logLines, type Diff, type RunStep } from "./play";
import type { Option, Puzzle, View } from "./puzzle";
import { beatOf, boardNotes, inStep, lineFrames, LOCKED, MATCHED, MERGED, rankStep, timeline, UNTIMED, type LineFrame, type Timeline } from "./reveal";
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

  it("never gives a reason in any note", () => {
    for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]])
      for (const b of t(path).beats) for (const n of b.notes) expect(n).not.toMatch(/\b(so|because|too late|was the difference|better|should)\b/i);
  });
});

describe("boardNotes", () => {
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
});
