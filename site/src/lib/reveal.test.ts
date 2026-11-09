import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, land, node, puzzle, view } from "../test/fixture";
import { endKey } from "./compare";
import { logLines, type Diff, type RunStep } from "./play";
import type { Option, Puzzle, View } from "./puzzle";
import { beatOf, boardNotes, ELSEWHERE, inStep, lineFrames, LOCKED, MATCHED, MERGED, playDiffers, rankStep, SIMULATED, timeline, UNTIMED, type LineFrame, type Note, type Timeline } from "./reveal";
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
const text = (n: Note) => (typeof n === "string" ? n : `${n.you} ${n.fact} ${n.expert}`);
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
    expect(x.beats[2].notes).toContainEqual({ fact: "Grizzly Bears", you: "—", expert: "on the board" });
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
      for (const b of t(path).beats) for (const n of b.notes) expect(text(n)).not.toMatch(/\b(so|because|too late|was the difference|better|should)\b/i);
  });
});

describe("playDiffers", () => {
  it("is true on the split row and where a decision differs, false on a joined row and a split row whose plays match", () => {
    const x = t([1, 1, 0]);
    expect(x.beats.map((_, i) => playDiffers(x, i))).toEqual([false, true, false, true, true, false, true, false]);
    expect(playDiffers(x, beatOf(x, "expert", 5))).toBe(true); // the Adventure cast, a play only the expert made
    expect(x.beats.some((b, i) => b.split && !playDiffers(x, i))).toBe(true);
  });
});

describe("stops", () => {
  it("never show a blank note, and filling it adds no stop", () => {
    for (const path of [fixture.expert_path, [1, 1, 0], [1], [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0], [0, 2, 0, 0, 0, 0, 0, 0, 1], [0, 2, 0, 0, 0, 0, 1, 0, 2, 1, 0]]) {
      const x = t(path);
      const stops = x.beats.filter((b) => b.pause === "stop");
      expect(stops.length).toBeGreaterThan(0);
      for (const b of stops) expect(b.notes.length, path.join()).toBeGreaterThan(0);
    }
  });

  it("a split stop with identical boards says so", () => {
    const x = timeline(libLines, [0]);
    expect(x.beats.at(-1)!.notes).toEqual([ELSEWHERE]);
    const same = timeline(twin, [1]);
    expect(same.beats.filter((b) => b.pause === "stop").every((b) => b.notes.length > 0)).toBe(true);
  });
});

describe("boardNotes", () => {
  it("words the boards' differences as facts side by side", () => {
    const cards = { "Grizzly Bears": info("Grizzly Bears"), "Patient Instructor": info("Patient Instructor", "1", "3") };
    const p = puzzle([node(0, "end", view())], { cards });
    const you = view({ opponent: { life: 18 }, expert: { battlefield: [card(4, "Grizzly Bears")] } });
    const expert = view({ opponent: { life: 17 }, expert: { battlefield: [card(4, "Grizzly Bears", { counters: { P1P1: 1 }, power: 3, toughness: 3 }), card(7, "Patient Instructor", { power: 1, toughness: 3 })] } });
    expect(boardNotes(p, you, expert)).toEqual([
      { fact: "The opponent's life", you: "18", expert: "17" },
      { fact: "Grizzly Bears", you: "as printed", expert: "+1/+1 counter, 3/3" },
      { fact: "Patient Instructor", you: "—", expert: "on the board" },
    ]);
  });

  it("words counts, zones and a creature that stayed home", () => {
    const cards = { "Grizzly Bears": info("Grizzly Bears"), Shock: { ...info("Shock"), power: [""], toughness: [""] } };
    const p = puzzle([node(0, "end", view())], { cards });
    const shock = card(3, "Shock", { power: 0, toughness: 0 });
    const you = view({ expert: { battlefield: [card(4, "Grizzly Bears"), card(5, "Grizzly Bears")], hand: [shock] } });
    const expert = view({ expert: { battlefield: [card(4, "Grizzly Bears")], graveyard: [shock] } });
    expect(boardNotes(p, you, expert)).toEqual([
      { fact: "Grizzly Bears", you: "2", expert: "1" },
      { fact: "Shock, in hand", you: "on the board", expert: "—" },
      { fact: "Shock, in the graveyard", you: "—", expert: "on the board" },
    ]);
    const tapped = view({ expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true })] } });
    expect(boardNotes(p, tapped, view({ expert: { battlefield: [card(4, "Grizzly Bears")] } }))).toEqual([{ fact: "Grizzly Bears", you: "tapped", expert: "untapped" }]);
  });

  it("counts untapped lands but never words which land is tapped, and caps the note at four lines", () => {
    const p = puzzle([node(0, "end", view())], { cards: { Mountain: { ...info("Mountain"), land: true }, Forest: { ...info("Forest"), land: true } } });
    const lands = (tapped: number) => view({ expert: { battlefield: [land(11, "Mountain", { tapped: tapped === 11 }), land(12, "Forest", { tapped: tapped === 12 })] } });
    expect(boardNotes(p, lands(11), lands(12))).toEqual([]);
    expect(boardNotes(p, lands(11), lands(0))).toEqual([{ fact: "Untapped lands", you: "1", expert: "2" }]);
    const six = view({ expert: { battlefield: ["A", "B", "C", "D", "E", "F"].map((n, i) => card(30 + i, n)) } });
    const notes = boardNotes(p, six, view());
    expect(notes).toHaveLength(5);
    expect(notes[0]).toEqual({ fact: "A", you: "on the board", expert: "—" });
    expect(notes[4]).toBe("And 2 more differences");
  });

  it("leaves sampled and hidden cards out of the notes", () => {
    const p = puzzle([node(0, "end", view())]);
    const you = view({ expert: { exile: [card(41, "Island", { sampled: true })] }, opponent: { hand: [hidden(21)] } });
    expect(boardNotes(p, you, view({ opponent: { hand: [hidden(21)] } }))).toEqual([]);
  });
});

// Review fixes: the branches the first tests left unpinned. Each puzzle is the smallest that reaches its branch.
const landCards = { Mountain: { ...info("Mountain"), land: true }, Forest: { ...info("Forest"), land: true } };
const use = (card: number) => ({ use: [{ card, ability: "{T}: Add {R}." }] });

// Two paths that read alike (the payment differs) and end with different counts of untapped lands.
const payTwo: Puzzle = puzzle(
  [
    node(0, "priority", view({ expert: { hand: [grizzly], battlefield: [land(11), land(12, "Forest")] } }), [[0, { action: "cast", card: 4 }, 1]]),
    node(1, "payment", view({ expert: { battlefield: [land(11), land(12, "Forest")] } }), [[0, use(11), 2], [1, use(12), 3]]),
    node(2, "end", view({ expert: { battlefield: [land(11, "Mountain", { tapped: true }), land(12, "Forest")] } })),
    node(3, "end", view({ expert: { battlefield: [land(11, "Mountain", { tapped: true }), land(12, "Forest", { tapped: true })] } })),
  ],
  { cards: { ...landCards, "Grizzly Bears": info("Grizzly Bears") }, expert_path: [0, 0] },
);

// The ends differ only in the library's size, which no note words.
const libLines: Puzzle = puzzle(
  [
    node(0, "priority", view({ expert: { hand: [elk] } }), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 7, ability: "x" }, 2]]),
    node(1, "end", view({ expert: { hand: [elk] } })),
    node(2, "end", view({ expert: { hand: [elk], library_count: 29 } })),
  ],
  { expert_path: [1] },
);

// Node 0 declares attackers; option 1 (the user's) goes through declare attackers and blockers, option 0 (the expert's) straight to main 2.
const crew = [grizzly, card(5, "Grizzly Bears")];
const wolf = card(20, "Wolf");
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
  it("reads lands untapped on both seats: a tapped opponent land is no difference", () => {
    const p = puzzle([node(0, "end", view())], { cards: landCards });
    const lands = (tapped: boolean) => view({ opponent: { battlefield: [land(31, "Mountain", { tapped })] } });
    expect(boardNotes(p, lands(true), lands(false))).toEqual([]);
  });

  it("adds the untapped-lands line to the matched note when the end boards' counts differ", () => {
    const x = timeline(payTwo, [0, 1]);
    expect(x.beats.every((b) => !b.split)).toBe(true);
    expect(x.beats.at(-1)!.notes).toEqual([MATCHED, { fact: "Untapped lands", you: "0", expert: "1" }]);
  });

  it("says the boards differ elsewhere when no note words the difference", () => {
    const x = timeline(libLines, [0]);
    expect(x.beats.at(-1)!.notes).toEqual([ELSEWHERE]);
  });

  it("labels the user's blocks simulated from the first frame with a blockers step, and only when they are", () => {
    const x = timeline(attackLines, [1]);
    const first = x.you.findIndex((f) => f.step?.kind === "blockers");
    expect(first).toBe(2);
    expect(x.beats.filter((b) => b.you >= first).every((b) => b.tags.you.includes(SIMULATED))).toBe(true);
    expect(x.beats.filter((b) => b.you < first).some((b) => b.tags.you.includes(SIMULATED))).toBe(false);
    expect(timeline({ ...attackLines, expert_path: [1] }, [1]).beats.some((b) => b.tags.you.includes(SIMULATED))).toBe(false);
  });

  it("captions the board that waits through a step only the other line has", () => {
    const x = timeline(attackLines, [1]);
    expect(x.beats.flatMap((b) => b.captions.expert)).toEqual(["This line skips Declare attackers", "This line skips Declare blockers"]);
    expect(x.beats.flatMap((b) => b.captions.you)).toEqual([]);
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
    const i = beatOf(x, "you", 8);
    expect(i).toBeGreaterThan(0);
    expect(x.beats[i].notes).toContain(row.note);
    expect(x.beats[i].pause).toBe("stop");
    expect(x.beats[0].notes).not.toContain(row.note);
  });

  it("stops again when the list of differences changes, not only the first time", () => {
    const p = structuredClone(twoLines);
    p.nodes[1].options[0].steps = [step("phase", { phase: "MAIN2", opponent: { life: 18 } }, { phase: "MAIN2" }), step("phase", { phase: "END_OF_TURN", opponent: { life: 17 } }, { phase: "END_OF_TURN" })];
    const x = timeline({ ...p, expert_path: [0, 0] }, [1]);
    const life = { fact: "The opponent's life", you: "19", expert: "18" };
    expect(x.beats[2].notes).not.toContainEqual(life);
    expect(x.beats[3].pause).toBe("stop"); // main 2: the opponent's life now differs too
    expect(x.beats[3].notes).toContainEqual(life);
  });

  it("stays split where the boards match but the plays left differ", () => {
    // Shock first, the trigger on the Wolf instead of Bears, and 3 damage to Bears: the boards at node 13 match, the plays after don't.
    const x = t([0, 2, 0, 0, 0, 0, 1, 0, 2, 1, 0]);
    expect(endKey(fixture, x.you[4].view)).toBe(endKey(fixture, x.expert[4].view));
    expect(x.beats.every((b) => b.split)).toBe(true);
    expect(x.beats.some((b) => b.notes.includes(MERGED))).toBe(false);
  });
});
