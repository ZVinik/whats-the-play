import { describe, expect, it } from "vitest";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import type { Option, Puzzle, View } from "./puzzle";
import { loadPuzzle } from "./puzzle";
import { applyStep, frames, logLines, pausesAfter, type Diff, type RunStep } from "./play";

const step = (kind: RunStep["kind"], diff: Diff, extra: Partial<RunStep> = {}): RunStep => ({ kind, diff, ...extra });
const item = (name: string, targets: (number | string)[] = [], controller: "expert" | "opponent" = "expert") => ({ name, controller, targets });
const text = (p: Puzzle, path: number[]) => logLines(p, path).map((l) => l.text);

// A pass edge from node 0 to node 1 carrying `steps`; the child is `end`, the board the last step reaches.
function edge(start: View, steps: RunStep[], end: View, opt: Partial<Option> = {}, extra: Partial<Puzzle> = {}): Puzzle {
  const p = puzzle([node(0, "priority", start, [[0, { action: "pass" }, 1]]), node(1, "priority", end)], extra);
  p.nodes[0].options[0] = { ...p.nodes[0].options[0], steps, ...opt };
  return p;
}

const bears = card(4, "Bears");
const shock = card(3, "Shock", { power: 0, toughness: 0 });

describe("applyStep", () => {
  it("keeps unchanged cards by ID, whichever zone or player held them", () => {
    const lib = card(9, "Elk");
    const before = view({ expert: { hand: [shock], battlefield: [bears], library: [lib] }, opponent: { graveyard: [card(20, "Wolf")] } });
    const after = applyStep(before, step("resolve", { expert: { hand: [], battlefield: [4, 3, 9] }, opponent: { graveyard: [], exile: [20] } }));
    expect(after.expert.battlefield).toEqual([bears, shock, lib]);
    expect(after.opponent.exile).toEqual([card(20, "Wolf")]);
  });

  it("replaces only changed keys and leaves the input alone", () => {
    const before = view({ expert: { battlefield: [bears] } });
    const copy = structuredClone(before);
    const after = applyStep(before, step("phase", { phase: "MAIN2", expert: { life: 17 } }));
    expect(after).toEqual({ ...before, phase: "MAIN2", expert: { ...before.expert, life: 17 } });
    expect(before).toEqual(copy);
  });
});

describe("frames", () => {
  const start = view({ stack: [item("Bears")] });
  const resolved = view({ expert: { battlefield: [bears] } });
  const steps = [step("resolve", { stack: [], expert: { battlefield: [bears] } }, { card: 4 })];

  it("of a pass that resolves a creature are the steps' views, then the child, final only on the last", () => {
    const fs = frames(edge(start, steps, resolved), [0], 0);
    expect(fs.map((f) => f.view)).toEqual([resolved, resolved]);
    expect(fs.map((f) => [f.step?.kind, f.edge, f.final])).toEqual([["resolve", 0, false], [undefined, 0, true]]);
  });

  it("of an edge without steps is the child node alone", () => {
    expect(frames(edge(start, [], resolved), [0], 0)).toEqual([{ view: resolved, edge: 0, final: true }]);
  });

  it("from 0 start at root_start, then root_steps; a later start leaves them out", () => {
    const p = edge(start, steps, resolved, {}, { root_start: view({ phase: "UNTAP" }), root_steps: [step("phase", { phase: "UPKEEP" }, { phase: "UPKEEP" })] });
    expect(frames(p, [0], 0).map((f) => [f.view.phase, f.edge, f.final])).toEqual([["UNTAP", -1, false], ["UPKEEP", -1, false], ["MAIN1", 0, false], ["MAIN1", 0, true]]);
    expect(frames(p, [0], 1).map((f) => [f.edge, f.final])).toEqual([[0, true]]); // the edge before `from` is not replayed
    expect(frames(p, [], 0).map((f) => [f.edge, f.final])).toEqual([[-1, false], [-1, false], [-1, true]]);
  });

  it("give a payment the site chose no frame of its own", () => {
    const onStack = view({ stack: [item("Shock")] });
    const p = puzzle([
      node(0, "priority", view({ expert: { hand: [shock] } }), [[0, { action: "cast", card: 3 }, 1]]),
      node(1, "payment", onStack, [[0, { action: "pay" }, 2]]),
      node(2, "priority", onStack, [[0, { action: "pass" }, 3]]),
      node(3, "priority", view({ expert: { graveyard: [shock] } })),
    ]);
    p.nodes[0].options[0].steps = [step("cast", { expert: { hand: [] }, stack: [item("Shock")] }, { player: "expert", card: 3 })];
    p.nodes[2].options[0].steps = [step("resolve", { stack: [], expert: { graveyard: [shock] } }, { card: 3 })];
    expect(frames(p, [0, 0, 0], 0).map((f) => [f.step?.kind, f.edge, f.final])).toEqual([["cast", 0, false], ["resolve", 2, false], [undefined, 2, true]]);
  });
});

describe("pausesAfter", () => {
  const run = (steps: RunStep[]) => {
    const fs = frames(edge(view(), steps, view({ phase: "MAIN2", opponent: { life: 18 } })), [0], 0);
    return fs.map((_, k) => pausesAfter(fs, k));
  };

  it("comes before every boundary but the first frame, and not at combat end", () => {
    const steps = [
      step("attackers", { combat: [{ attacker: 4, blockers: [] }] }),
      step("trigger", { stack: [item("Sword")] }, { fired: { player: "expert", card: "Sword" } }),
      step("blockers", { stack: [], combat: [{ attacker: 4, blockers: [20] }] }),
      step("damage", { opponent: { life: 18 } }),
      step("combat_end", { phase: "COMBAT_END" }),
      step("phase", { phase: "MAIN2" }, { phase: "MAIN2" }),
    ];
    expect(run(steps)).toEqual([false, true, true, false, true, false, false]);
  });

  it("follows an opponent's targeted trigger, not an untargeted one or the expert's", () => {
    const trig = (who: "expert" | "opponent", targets: number[]) => [step("trigger", { stack: [item("Wolf", targets, who)] }, { fired: { player: who, card: "Wolf" } }), step("resolve", { stack: [] })];
    expect(run(trig("opponent", [4]))).toEqual([true, false, false]);
    expect(run(trig("opponent", []))).toEqual([false, false, false]);
    expect(run(trig("expert", [20]))).toEqual([false, false, false]);
  });

  it("compares a run's first pause with the board it started from", () => {
    const first = view({ phase: "MAIN1" });
    const p = edge(first, [step("phase", { phase: "COMBAT_BEGIN" }, { phase: "COMBAT_BEGIN" }), step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })], view({ phase: "MAIN2" }));
    const fs = frames(p, [0], 0);
    expect(pausesAfter(fs, 0)).toBe(true); // no known start: never skipped
    expect(pausesAfter(fs, 0, first)).toBe(false);
  });

  it("follows an opponent's targeted cast", () => {
    const cast = [step("cast", { stack: [item("Shock", [4], "opponent")] }, { player: "opponent", card: 3 }), step("resolve", { stack: [] })];
    expect(run(cast)).toEqual([true, false, false]);
  });

  it("skips a pause where only the phase changed", () => {
    const p = edge(view(), [], view(), {}, {
      root_start: view({ phase: "UNTAP" }),
      root_steps: [
        step("phase", { phase: "UPKEEP" }, { phase: "UPKEEP" }),
        step("phase", { phase: "DRAW", expert: { hand: [shock] } }, { phase: "DRAW" }),
        step("phase", { phase: "MAIN1" }, { phase: "MAIN1" }),
      ],
    });
    const fs = frames(p, [], 0);
    expect(fs.map((_, k) => pausesAfter(fs, k))).toEqual([false, false, true, false, false]);
  });
});

describe("logLines", () => {
  it("lists a spell's events in event order", () => {
    const pride = card(4, "Ajani's Pridemate");
    const grown = card(4, "Ajani's Pridemate", { counters: { P1P1: 1 }, power: 3, toughness: 3 });
    const blessing = card(3, "Chaplain's Blessing", { power: 0, toughness: 0 });
    const p = edge(
      view({ expert: { hand: [blessing], battlefield: [pride] } }),
      [
        step("cast", { expert: { hand: [] }, stack: [item("Chaplain's Blessing")] }, { player: "expert", card: 3 }),
        step("resolve", { stack: [], expert: { life: 25, graveyard: [blessing] } }, { card: 3 }),
        step("trigger", { stack: [item("Ajani's Pridemate")] }, { card: 4, fired: { player: "expert", card: "Ajani's Pridemate" } }),
        step("resolve", { stack: [], expert: { battlefield: [grown] } }, { card: 4, trigger: true }),
      ],
      view({ expert: { life: 25, graveyard: [blessing], battlefield: [grown] } }),
      { label: { action: "cast", card: 3 } },
    );
    expect(text(p, [0])).toEqual([
      "You cast Chaplain's Blessing",
      "Chaplain's Blessing resolves",
      "You: 20 → 25",
      "Your Ajani's Pridemate's trigger",
      "Ajani's Pridemate's trigger resolves",
      "Your Ajani's Pridemate gets a +1/+1 counter",
    ]);
  });

  it("labels the AI's choice as simulated only off the expert's line", () => {
    const v = view({ expert: { graveyard: [shock] } });
    const steps = [step("resolve", { stack: [] }, { card: 3, ai_chose: true })];
    const p = edge(v, steps, v, {}, { expert_path: [0] });
    p.nodes[0].options.push({ index: 1, label: { action: "pass" }, child: 1, steps });
    expect(text(p, [0])).toEqual(["Shock resolves"]);
    expect(text(p, [1])).toEqual(["Shock resolves (simulated by Forge's AI)"]);
  });

  it("words a resolve, an ability's cast and a countered spell", () => {
    const v = view({ expert: { graveyard: [shock], battlefield: [bears] } });
    const steps = [
      step("cast", { stack: [item("Bears")] }, { player: "expert", card: 4, ability: true }),
      step("resolve", { stack: [] }, { card: 4, ability: true }),
      step("resolve", { stack: [] }, { card: 3, countered: true }),
      step("resolve", { stack: [] }, { card: 3, fizzled: true }),
      step("cast", { stack: [item("Shock", [], "opponent")] }, { player: "opponent", card: 3 }),
    ];
    expect(text(edge(v, steps, v), [0])).toEqual([
      "You activate Bears's ability",
      "Bears's ability resolves",
      "Shock is countered",
      "Shock doesn't resolve (no legal target)",
      "The opponent casts Shock",
    ]);
  });

  it("logs an edge without steps as 4a did", () => {
    const wolf = card(20, "Wolf");
    const targeted = puzzle([
      node(0, "priority", view({ expert: { hand: [shock] }, opponent: { battlefield: [wolf] } }), [[0, { action: "cast", card: 3 }, 1]]),
      node(1, "targets", view({ stack: [item("Shock")], opponent: { battlefield: [wolf] } }), [[0, { targets: [20] }, 2]]),
      node(2, "end", view({ expert: { graveyard: [shock] }, opponent: { battlefield: [wolf] } })),
    ]);
    expect(text(targeted, [0, 0])).toEqual(["You cast Shock on the opponent's Wolf"]);
    const discard = puzzle([node(0, "discard", view({ expert: { hand: [shock] } }), [[0, { card: 3 }, 1]]), node(1, "priority", view({ expert: { graveyard: [shock] } }))]);
    expect(text(discard, [0])).toEqual(["You discarded Shock"]);
  });

  it("logs a cast once when its targets edge carries the cast step", () => {
    const wolf = card(20, "Wolf");
    const onStack = view({ stack: [item("Shock", [20])], opponent: { battlefield: [wolf] } });
    const p = puzzle([
      node(0, "priority", view({ expert: { hand: [shock] }, opponent: { battlefield: [wolf] } }), [[0, { action: "cast", card: 3 }, 1]]),
      node(1, "targets", view({ opponent: { battlefield: [wolf] } }), [[0, { targets: [20] }, 2]]),
      node(2, "priority", onStack),
    ]);
    p.nodes[1].options[0].steps = [step("cast", { stack: [item("Shock", [20])] }, { player: "expert", card: 3 })];
    expect(text(p, [0, 0])).toEqual(["You cast Shock on the opponent's Wolf"]);
  });

  it("lists root triggers before main 1's heading", () => {
    const p = edge(view(), [], view(), {}, {
      root_start: view({ phase: "UPKEEP" }),
      root_steps: [
        step("trigger", { stack: [item("Wolf", [], "opponent")] }, { fired: { player: "opponent", card: "Wolf" } }),
        step("phase", { stack: [], phase: "MAIN1" }, { phase: "MAIN1" }),
      ],
    });
    expect(logLines(p, [])).toEqual([{ text: "The opponent's Wolf's trigger" }, { text: "Main 1", heading: true }]);
  });

  it("shows a trailing run only up to the cut frame", () => {
    const v = view({ expert: { graveyard: [shock] } });
    const p = edge(v, [step("resolve", { stack: [] }, { card: 3 }), step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })], v);
    expect(logLines(p, [0], { from: 0, i: 0 }).map((l) => l.text)).toEqual(["Shock resolves"]);
    expect(logLines(p, [0], { from: 0, i: 1 }).map((l) => l.text)).toEqual(["Shock resolves", "Main 2"]);
  });

  it("puts the simulated label right after the blockers step", () => {
    const p = structuredClone(fixture);
    const bare = [{ attacker: 4, blockers: [] }, { attacker: 8, blockers: [] }];
    p.nodes.find((n) => n.id === 45)!.options.push({
      index: 2,
      label: { attackers: [4, 8] },
      child: 14,
      blocks: { 4: [], 8: [20] },
      steps: [step("attackers", { combat: bare }), step("blockers", { combat: [bare[0], { attacker: 8, blockers: [20] }] })],
    });
    const lines = text(p, [1, 1, 2, 0, 0]);
    const at = lines.indexOf("Blocks simulated by Forge's AI: the real opponent never faced this board");
    expect(lines.slice(at - 4, at + 1)).toEqual([
      "Your Grizzly Bears attacks",
      "Your Giant attacks",
      "Your Grizzly Bears unblocked",
      "Your Giant blocked by the opponent's Grizzly Bears",
      lines[at],
    ]);
    expect(at).toBeGreaterThan(3);
  });
});

describe("loadPuzzle", () => {
  it("refuses format 1", () => {
    expect(() => loadPuzzle({ format: 1 })).toThrow("unsupported puzzle format");
  });
});
