import { describe, expect, it } from "vitest";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import type { Option, Puzzle, View } from "./puzzle";
import { loadPuzzle } from "./puzzle";
import { boards, frames, logLines, pausesAfter, SPEEDS, type Diff, type RunStep } from "./play";
import { applyStep } from "./walk";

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

describe("boards", () => {
  it("is every board the puzzle can show: the root's run, each node, and each step of each option, branches untaken too", () => {
    const relic = card(50, "Relic", { power: 0, toughness: 0 });
    const p = edge(view(), [step("resolve", { expert: { battlefield: [relic] } })], view({ expert: { battlefield: [] } }), {}, {
      root_start: view({ turn: 2 }),
      root_steps: [step("phase", { phase: "UPKEEP" })],
    });
    p.nodes[0].options.push({ index: 1, label: { action: "pass" }, child: 1, steps: [step("phase", { phase: "END" })] });
    expect(boards(p).map((b) => [b.turn, b.phase, b.expert.battlefield.length])).toEqual([
      [2, "MAIN1", 0], [2, "UPKEEP", 0], // the root's run
      [3, "MAIN1", 0], [3, "MAIN1", 1], [3, "END", 0], // node 0 and its two options' steps
      [3, "MAIN1", 0], // node 1
    ]);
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

  it("from 0 start at root_start, then its root_steps that show something; a later start leaves them out", () => {
    const p = edge(start, steps, resolved, {}, { root_start: view({ phase: "UNTAP" }), root_steps: [step("phase", { phase: "UPKEEP" }, { phase: "UPKEEP" })] });
    // The empty upkeep step changes nothing but the phase, so it has no frame of its own: the next one carries it.
    expect(frames(p, [0], 0).map((f) => [f.view.phase, f.edge, f.final])).toEqual([["UNTAP", -1, false], ["MAIN1", 0, false], ["MAIN1", 0, true]]);
    expect(frames(p, [0], 1).map((f) => [f.edge, f.final])).toEqual([[0, true]]); // the edge before `from` is not replayed
    expect(frames(p, [], 0).map((f) => [f.edge, f.final])).toEqual([[-1, false], [-1, true]]);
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

describe("merged frames", () => {
  const sourceView = view({ phase: "DRAW" });
  const cast = step("cast", { stack: [item("Shock")] }, { player: "expert", card: 3 });
  const main1 = step("phase", { phase: "MAIN1" }, { phase: "MAIN1" });

  it("leaves out a phase-only frame and keeps its heading in the log", () => {
    const p = edge(sourceView, [main1, cast], view({ stack: [item("Shock")] }));
    const fs = frames(p, [0], 0);
    expect(fs).toHaveLength(2); // the cast and the child; unmerged there would be three
    expect(fs[0].merged).toEqual([main1]);
    expect(text(p, [0])).toEqual(["Main 1", "You cast Shock"]);
  });

  it("is the same from any start", () => {
    const p = puzzle([
      node(0, "priority", sourceView, [[0, { action: "pass" }, 1]]),
      node(1, "priority", view({ stack: [item("Shock")] }), [[0, { action: "pass" }, 2]]),
      node(2, "priority", view({ phase: "MAIN2" })),
    ]);
    p.nodes[0].options[0].steps = [main1, cast];
    p.nodes[1].options[0].steps = [step("resolve", { stack: [] }, { card: 3 }), step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })];
    const all = frames(p, [0, 0], 0);
    expect(all).toHaveLength(3);
    for (const from of [0, 1, 2]) {
      const got = frames(p, [0, 0], from);
      expect(got).toEqual(all.slice(all.length - got.length)); // `merged` too: from 2, the final frame still holds MAIN2
    }
  });

  it("keeps the frame of a draw", () => {
    const draw = step("phase", { phase: "DRAW", expert: { hand: [shock] } }, { phase: "DRAW" });
    const fs = frames(edge(view({ phase: "UPKEEP" }), [draw], view({ phase: "DRAW" })), [0], 0);
    expect(fs.map((f) => f.step?.kind)).toEqual(["phase", undefined]);
  });

  const resolveThenTrigger = () =>
    edge(
      view({ stack: [item("Bears")] }),
      [step("resolve", { stack: [], expert: { battlefield: [bears] } }, { card: 4 }), step("trigger", { stack: [item("Bears")] }, { card: 4, fired: { player: "expert", card: "Bears" } })],
      view({ stack: [item("Bears")], expert: { battlefield: [bears] } }),
    );

  it("shares a trigger's frame with its cause and logs both lines in order", () => {
    const p = resolveThenTrigger();
    expect(frames(p, [0], 0).map((f) => f.step?.kind)).toEqual(["trigger", undefined]);
    const lines = text(p, [0]);
    expect(lines.indexOf("Bears resolves")).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf("Your Bears' trigger")).toBeGreaterThan(lines.indexOf("Bears resolves"));
  });

  const gone = card(20, "Wolf");
  const dies = step("deaths", { opponent: { battlefield: [], graveyard: [gone] } });
  const resolveShock = step("resolve", { stack: [] }, { card: 3 });
  const onWolf = view({ stack: [item("Shock", [20])], opponent: { battlefield: [gone] } });

  it("shows a spell's resolve with the deaths it caused on one board, so the creature leaves with the spell", () => {
    const p = edge(onWolf, [resolveShock, dies], view({ opponent: { graveyard: [gone] } }));
    const fs = frames(p, [0], 0);
    expect(fs.map((f) => f.step?.kind)).toEqual(["deaths", undefined]);
    expect(fs[0].merged).toEqual([resolveShock]);
    expect(text(p, [0])).toEqual(expect.arrayContaining(["Shock resolves"]));
  });

  it("folds removal, deaths and a dies trigger into one board", () => {
    const trigger = step("trigger", { stack: [item("Wolf")] }, { card: 20, fired: { player: "opponent", card: "Wolf" } });
    const fs = frames(edge(onWolf, [resolveShock, dies, trigger], view({ stack: [item("Wolf")] })), [0], 0);
    expect(fs.map((f) => f.step?.kind)).toEqual(["trigger", undefined]);
    expect(fs[0].merged).toEqual([resolveShock, dies]);
  });

  it("folds end of combat into the next frame even when it changes the board", () => {
    const attack = { combat: [{ attacker: 4, blockers: [] }] };
    const ending = step("combat_end", { phase: "COMBAT_END", combat: [] });
    const p = edge(view({ phase: "COMBAT_DAMAGE", ...attack }), [ending, step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })], view({ phase: "MAIN2" }));
    const fs = frames(p, [0], 0);
    expect(fs.map((f) => f.step?.kind)).toEqual([undefined]);
    expect(fs[0].merged?.map((m) => m.kind)).toEqual(["combat_end", "phase"]);
  });

  it("keeps combat damage and its deaths as they are: two frames, no pause between", () => {
    const damage = step("damage", { opponent: { life: 18 } });
    const p = edge(view({ phase: "COMBAT_DAMAGE", opponent: { battlefield: [gone] } }), [damage, dies], view());
    const fs = frames(p, [0], 0);
    expect(fs.map((f) => f.step?.kind)).toEqual(["damage", "deaths", undefined]);
    expect(pausesAfter(fs, 0)).toBe(false);
  });

  it("counts a cut in the frames returned: the absorbed step's line shows with its frame", () => {
    const shown = logLines(resolveThenTrigger(), [0], { from: 0, i: 0 }).map((l) => l.text);
    expect(shown).toEqual(expect.arrayContaining(["Bears resolves", "Your Bears' trigger"]));
    // From a later start the count is of that run's frames: the earlier edge shows whole, then the run's frames up to i.
    const two = edge(view(), [step("resolve", { stack: [] }, { card: 3 })], view());
    two.nodes[1].options.push({ index: 0, label: { action: "pass" }, child: 2, steps: [step("resolve", { stack: [] }, { card: 3 })] });
    two.nodes.push(node(2, "priority", view()));
    expect(logLines(two, [0, 0], { from: 1, i: 1 }).map((l) => l.text)).toEqual(["A spell resolves", "A spell resolves"]);
    expect(logLines(two, [0, 0], { from: 1, i: 0 }).map((l) => l.text)).toEqual(["A spell resolves", "A spell resolves"]);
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
    // The attackers step joins the trigger's frame; the empty combat end and Main 2 join the last frame, which is no boundary.
    expect(run(steps)).toEqual([true, true, false, false]);
  });

  it("follows an opponent's targeted trigger, not an untargeted one or the expert's", () => {
    const trig = (who: "expert" | "opponent", targets: number[]) => [step("trigger", { stack: [item("Wolf", targets, who)] }, { fired: { player: who, card: "Wolf" } }), step("resolve", { stack: [] })];
    expect(run(trig("opponent", [4]))).toEqual([true, false, false]);
    expect(run(trig("opponent", []))).toEqual([false, false, false]);
    expect(run(trig("expert", [20]))).toEqual([false, false, false]);
  });

  it("compares a run's first pause with the board it started from", () => {
    const first = view({ phase: "MAIN1" });
    // The first step is a resolve that changed only the phase, so it keeps its frame; the second shows a draw.
    const p = edge(first, [step("resolve", { phase: "COMBAT_BEGIN" }), step("phase", { phase: "MAIN2", expert: { hand: [shock] } }, { phase: "MAIN2" })], view({ phase: "MAIN2" }));
    const fs = frames(p, [0], 0);
    expect(pausesAfter(fs, 0)).toBe(true); // no known start: never skipped
    expect(pausesAfter(fs, 0, first)).toBe(false);
  });

  it("follows an opponent's targeted cast", () => {
    const cast = [step("cast", { stack: [item("Shock", [4], "opponent")] }, { player: "opponent", card: 3 }), step("resolve", { stack: [] })];
    expect(run(cast)).toEqual([true, false, false]);
  });

  it("reads the opponent's targets from the stack's top, index 0", () => {
    const cast = (stack: ReturnType<typeof item>[]) => [step("cast", { stack }, { player: "opponent", card: 3 }), step("resolve", { stack: [] })];
    expect(run(cast([item("Shock", [], "opponent"), item("Bolt", [4], "opponent")]))).toEqual([false, false, false]);
    expect(run(cast([item("Bolt", [4], "opponent"), item("Shock", [], "opponent")]))).toEqual([true, false, false]);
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
    // The upkeep and Main 1 steps change only the phase and join the next frame, so nothing is left to pause for.
    expect(fs).toHaveLength(3);
    expect(fs.map((_, k) => pausesAfter(fs, k))).toEqual([false, false, false]);
  });

  const cut = (steps: RunStep[]) => {
    const fs = frames(edge(view(), steps, view({ phase: "MAIN2" })), [0], 0);
    return fs.map((_, k) => pausesAfter(fs, k));
  };

  it("holds before a damage frame merged with a death trigger", () => {
    const steps = [
      step("blockers", { combat: [{ attacker: 4, blockers: [20] }] }),
      step("damage", { opponent: { life: 18 } }),
      step("trigger", { stack: [item("Wolf")] }, { fired: { player: "opponent", card: "Wolf" } }),
      step("phase", { stack: [], phase: "MAIN2" }, { phase: "MAIN2" }),
    ];
    expect(cut(steps)).toEqual([true, true, false, false]);
  });

  it("still counts an attackers frame merged with an attack trigger as a boundary", () => {
    const steps = [
      step("resolve", { expert: { life: 19 } }),
      step("attackers", { combat: [{ attacker: 4, blockers: [] }] }),
      step("trigger", { stack: [item("Sword")] }, { fired: { player: "expert", card: "Sword" } }),
      step("resolve", { stack: [] }),
    ];
    expect(cut(steps)).toEqual([true, false, false, false]);
  });

  it("counts a merged phase step that changed more than the phase as a boundary", () => {
    const steps = [
      step("resolve", { expert: { life: 19 } }),
      step("phase", { phase: "COMBAT_BEGIN", expert: { life: 18 } }, { phase: "COMBAT_BEGIN" }),
      step("trigger", { stack: [item("Sword")] }, { fired: { player: "expert", card: "Sword" } }),
      step("resolve", { stack: [] }),
    ];
    expect(cut(steps)).toEqual([true, false, false, false]);
  });

  it("counts a merged phase-only step as no boundary", () => {
    expect(cut([step("resolve", { expert: { life: 19 } }), step("phase", { phase: "COMBAT_BEGIN" }, { phase: "COMBAT_BEGIN" })])).toEqual([false, false]);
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
      "You activate Bears' ability",
      "Bears' ability resolves",
      "Shock is countered",
      "Shock doesn't resolve (no legal target)",
      "The opponent casts Shock",
    ]);
  });

  // Forge names the planeswalker token "Jace Token" and the loyalty cost is a counter change the views show: the line says the
  // ability by its cost and effect and leaves the counter note out, which would only repeat the cost.
  it("words a token planeswalker's loyalty activation by its cost and effect, not the counters", () => {
    const jace = (loyalty: number) => card(83, "Jace Token", { token: true, power: 0, toughness: 0, counters: { LOYALTY: loyalty } });
    const start = view({ expert: { battlefield: [jace(3)] } });
    const p = edge(start, [step("cast", { stack: [{ ...item("Jace Token"), ability: true }], expert: { battlefield: [jace(0)] } }, { player: "expert", card: 83, ability: true })], view({ expert: { battlefield: [jace(0)] } }), {}, {});
    p.nodes[0].options = [{ index: 0, label: { action: "activate", card: 83, ability: "-3: Draw a card." }, child: 1, steps: p.nodes[0].options[0].steps }];
    expect(text(p, [0])).toEqual(["You activate Jace: −3, draw a card"]);
  });

  it("keeps a loyalty loss no activation caused, and words an ordinary ability as before", () => {
    const jace = (loyalty: number) => card(83, "Jace Token", { token: true, power: 0, toughness: 0, counters: { LOYALTY: loyalty } });
    const p = edge(view({ expert: { battlefield: [jace(3)] } }), [step("damage", { expert: { battlefield: [jace(1)] } })], view({ expert: { battlefield: [jace(1)] } }));
    expect(text(p, [0])).toContain("Your Jace loses 2 loyalty counters");
  });

  it("leaves out end of combat when a phase follows, and keeps it when a trigger or a stop follows", () => {
    const dmg = step("damage", { opponent: { life: 18 } });
    const ending = step("combat_end", { phase: "COMBAT_END" });
    const trig = step("trigger", { stack: [item("Wolf")] }, { fired: { player: "expert", card: "Wolf" } });
    const to = view({ phase: "MAIN2" });
    expect(text(edge(view(), [dmg, ending, step("phase", { phase: "MAIN2" }, { phase: "MAIN2" })], to), [0])).not.toContain("End of combat");
    expect(text(edge(view(), [dmg, ending, trig], to), [0])).toContain("End of combat");
    expect(text(edge(view(), [dmg, ending], view({ phase: "COMBAT_END", opponent: { life: 18 } })), [0])).toContain("End of combat");
    expect(text(edge(view(), [dmg, ending], to), [0])).not.toContain("End of combat");
  });

  it("names an Adventure's resolve by the stack item, not the host card", () => {
    const gollum = card(5, "Gollum, Silent Slinker");
    const p = edge(view({ stack: [item("Meager Meal")], expert: { exile: [gollum] } }), [step("resolve", { stack: [] }, { card: 5 })], view({ expert: { exile: [gollum] } }));
    expect(text(p, [0])).toEqual(["Meager Meal resolves"]);
  });

  it("names a resolve from the previous step's board, not the previous frame's", () => {
    const wolf = step("trigger", { stack: [item("Shock"), item("Wolf")] }, { card: 9, fired: { player: "expert", card: "Wolf" } });
    const p = edge(
      view(),
      [step("cast", { stack: [item("Shock")] }, { player: "expert", card: 3 }), wolf, step("resolve", { stack: [item("Shock")] }, { card: 9, trigger: true }), step("resolve", { stack: [] }, { card: 3 })],
      view(),
    );
    expect(text(p, [0])).toEqual(["You cast Shock", "Your Wolf's trigger", "Wolf's trigger resolves", "Shock resolves"]);
  });

  it("never shows an ID for a resolve with no name", () => {
    const steps = [step("resolve", { stack: [] }, { card: 99 }), step("resolve", { stack: [] }, { card: 98, ability: true }), step("resolve", { stack: [] }, { card: 97, trigger: true }), step("resolve", { stack: [] }, { card: 96, countered: true })];
    expect(text(edge(view(), steps, view()), [0])).toEqual(["A spell resolves", "An ability resolves", "A trigger resolves", "A spell is countered"]);
  });

  it("says targets in the plural when a fizzled item had several", () => {
    const wolf = card(20, "Wolf");
    const p = edge(view({ stack: [item("Quarrel", [4, 20])], expert: { battlefield: [bears] }, opponent: { battlefield: [wolf] } }), [step("resolve", { stack: [] }, { card: 6, fizzled: true })], view());
    expect(text(p, [0])[0]).toBe("Quarrel doesn't resolve (no legal targets)");
  });

  const meal = card(5, "Meager Meal", { power: 0, toughness: 0 });
  const warg = card(40, "Ravening Warg");
  const twoTargets = (withStep: boolean) => {
    const base = { expert: { hand: [meal], battlefield: [warg] } };
    const p = puzzle([
      node(0, "priority", view(base), [[0, { action: "cast", card: 5, face: "Meager Meal" }, 1]]),
      node(1, "targets", view(base), [[0, { targets: [40] }, 2]]),
      node(2, "targets", view(base), [[0, { targets: ["expert"] }, 3]]),
      node(3, "priority", view({ stack: [item("Meager Meal", [40, "expert"])], expert: { battlefield: [warg] } })),
    ]);
    if (withStep) p.nodes[2].options[0].steps = [step("cast", { expert: { hand: [] }, stack: [item("Meager Meal", [40, "expert"])] }, { player: "expert", card: 5 })];
    return p;
  };

  it("names a prepared creature's spell cast with its creature", () => {
    const p = puzzle([
      node(0, "priority", view({ expert: { battlefield: [card(8, "Tst Prepper", { prepared: true })] } }), [[0, { action: "cast", card: 8, face: "Tst Suture" }, 1]]),
      node(1, "priority", view({ stack: [item("Tst Suture")], expert: { battlefield: [card(8, "Tst Prepper")] } })),
    ]);
    expect(text(p, [0])).toEqual(["You cast Tst Suture, from Tst Prepper"]);
  });

  it("logs a cast with two target choices once, naming both targets", () => {
    for (const withStep of [true, false]) expect(text(twoTargets(withStep), [0, 0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg and you"]);
    expect(text(twoTargets(false), [0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg"]);
    expect(text(twoTargets(false), [0])).toEqual(["You cast Meager Meal"]);
  });

  it("joins three targets with commas and 'and' before the last", () => {
    const p = twoTargets(true);
    p.nodes[2].options[0].steps![0].diff.stack = [item("Meager Meal", [40, "expert", "opponent"])];
    expect(text(p, [0, 0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg, you and the opponent"]);
  });

  // Forge asks for targets, then payment, before the spell is on the stack: the cast step lands on whichever edge is last.
  const castChain = (kinds: ("targets" | "cost" | "payment")[], castOn: number) => {
    const base = { expert: { hand: [meal], battlefield: [warg] } };
    const onStack = view({ stack: [item("Meager Meal", kinds[0] === "targets" ? [40] : [])], expert: { battlefield: [warg] } });
    const nodes = [
      node(0, "priority", view(base), [[0, { action: "cast", card: 5, face: "Meager Meal" }, 1]]),
      ...kinds.map((k, j) => node(j + 1, k, j + 1 <= castOn ? view(base) : onStack, [[0, k === "targets" ? { targets: [40] } : k === "cost" ? { cards: [41] } : { use: [1] }, j + 2]])),
      node(kinds.length + 1, "priority", onStack),
    ];
    const p = puzzle(nodes);
    p.nodes[castOn].options[0].steps = [
      step("cast", { expert: { hand: [] }, stack: onStack.stack }, { player: "expert", card: 5 }),
      step("trigger", { stack: [item("Wolf"), ...onStack.stack] }, { fired: { player: "expert", card: "Wolf" } }),
    ];
    return p;
  };

  it("logs one cast line when the cast step is on the payment edge, before the triggers it caused", () => {
    expect(text(castChain(["payment"], 1), [0, 0])).toEqual(["You cast Meager Meal", "Your Wolf's trigger"]);
    expect(text(castChain(["targets", "payment"], 2), [0, 0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg", "Your Wolf's trigger"]);
  });

  it("logs a cast once whatever nodes sit between the choice and the stack, a cost included", () => {
    for (const castOn of [1, 2, 3]) expect(text(castChain(["targets", "cost", "payment"], castOn), [0, 0, 0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg", "Your Wolf's trigger"]);
    expect(text(castChain(["targets", "cost"], 1), [0, 0, 0])).toEqual(["You cast Meager Meal on your Ravening Warg", "Your Wolf's trigger"]);
  });

  const ph = (phase: string, diff: Diff = {}) => step("phase", { phase, ...diff }, { phase });

  it("puts all of combat under one Combat heading, and shows Cleanup only when something happens in it", () => {
    const steps = ["BEGIN_COMBAT", "COMBAT_DECLARE_ATTACKERS", "COMBAT_DECLARE_BLOCKERS", "COMBAT_DAMAGE", "COMBAT_END", "MAIN2", "END_OF_TURN", "CLEANUP"].map((x) => ph(x));
    const p = edge(view({ phase: "MAIN1" }), steps, view({ phase: "CLEANUP" }));
    expect(logLines(p, [0]).filter((l) => l.heading).map((l) => l.text)).toEqual(["Combat", "Main 2", "End step"]);
    const bare = edge(view({ phase: "MAIN2" }), [ph("CLEANUP")], view({ phase: "CLEANUP" }));
    expect(logLines(bare, [0])).toEqual([]);
  });

  const plains = card(7, "Plains", { power: 0, toughness: 0 });
  const landEdge = (steps: RunStep[], end: View) => {
    const p = puzzle([node(0, "priority", view({ expert: { hand: [plains] }, phase: "MAIN2" }), [[0, { action: "play_land", card: 7 }, 1]]), node(1, "priority", end)]);
    p.nodes[0].options[0].steps = steps;
    return p;
  };

  it("logs a land play before the landfall trigger it caused", () => {
    const wolf = card(8, "Wolf");
    const onBf = { expert: { hand: [], battlefield: [wolf, plains] } };
    const p = landEdge(
      [step("trigger", { ...onBf, stack: [item("Wolf")] }, { card: 8, fired: { player: "expert", card: "Wolf" } }), step("resolve", { stack: [] }, { card: 8, trigger: true })],
      view(onBf),
    );
    p.nodes[0].state.expert.battlefield = [wolf];
    expect(text(p, [0])).toEqual(["Your Plains entered the battlefield", "Your Wolf's trigger", "Wolf's trigger resolves"]);
  });

  it("logs a land play before the phase steps that follow it", () => {
    const end = view({ expert: { battlefield: [plains] }, phase: "END_OF_TURN" });
    const p = landEdge([ph("END_OF_TURN", { expert: { hand: [], battlefield: [plains] } })], end);
    expect(text(p, [0])).toEqual(["Your Plains entered the battlefield", "End step"]);
  });

  it("shows a land on its own frame in the source phase when the edge holds only the phase step that follows it", () => {
    const end = view({ expert: { battlefield: [plains] }, phase: "END_OF_TURN" });
    const p = landEdge([ph("END_OF_TURN", { expert: { hand: [], battlefield: [plains] } })], end);
    const fs = frames(p, [0], 0);
    expect(fs.map((f) => [f.view.phase, f.view.expert.battlefield.length, f.step?.kind, f.final])).toEqual([["MAIN2", 1, undefined, false], ["END_OF_TURN", 1, "phase", false], ["END_OF_TURN", 1, undefined, true]]);
    expect(logLines(p, [0], { from: 0, i: 0 }).map((l) => l.text)).toEqual(["Your Plains entered the battlefield"]);
    expect(pausesAfter(fs, 0)).toBe(true);
    expect(boards(p).some((b) => b.phase === "MAIN2" && b.expert.battlefield.length === 1)).toBe(true);
  });

  it("says an effect wearing off at cleanup ends, not gets", () => {
    const [up, down] = [card(4, "Bears", { power: 3, toughness: 3 }), card(4, "Bears")];
    const p = edge(view({ phase: "END_OF_TURN", expert: { battlefield: [up] } }), [ph("CLEANUP", { expert: { battlefield: [down] } })], view({ phase: "CLEANUP", expert: { battlefield: [down] } }));
    expect(text(p, [0])).toEqual(["Cleanup", "Your Bears' +1/+1 ends"]);
  });

  it("drops an empty Cleanup heading before the next heading, and shows it mid-run only with its first line", () => {
    const quiet = edge(view({ phase: "MAIN2" }), ["END_OF_TURN", "CLEANUP", "UPKEEP"].map((x) => ph(x)), view({ phase: "UPKEEP" }));
    expect(text(quiet, [0])).not.toContain("Cleanup");
    const [bears, gone] = [card(4, "Bears"), card(4, "Bears")];
    const p = edge(
      view({ phase: "END_OF_TURN", expert: { battlefield: [bears] } }),
      [step("resolve", { stack: [] }, { card: 9 }), ph("CLEANUP"), step("deaths", { expert: { battlefield: [], graveyard: [gone] } })],
      view({ phase: "CLEANUP", expert: { graveyard: [gone] } }),
    );
    p.nodes[0].state.stack = [item("Shock")];
    expect(logLines(p, [0], { from: 0, i: 0 }).map((l) => l.text)).not.toContain("Cleanup");
    expect(logLines(p, [0]).map((l) => l.text).slice(-2)).toEqual(["Cleanup", "Your Bears died"]);
  });

  it("tells a creature at 0/0 died, by its name seen elsewhere in the walk with a power", () => {
    const [pair, flat] = [card(4, "Pair"), card(4, "Pair", { power: 0, toughness: 0 })];
    const p = edge(view({ expert: { battlefield: [pair] } }), [step("deaths", { expert: { battlefield: [flat] } }), step("deaths", { expert: { battlefield: [], graveyard: [flat] } })], view({ expert: { graveyard: [flat] } }));
    expect(text(p, [0])).toEqual(["Your Pair gets -2/-2", "Your Pair died"]);
  });

  it("says a trigger resolves before the choice it stops for", () => {
    const [drawn, extra] = [card(5, "Swamp", { power: 0, toughness: 0 }), card(6, "Wolf")];
    const p = puzzle([
      node(0, "priority", view({ expert: { library_count: 31, hand: [extra] } }), [[0, { action: "pass" }, 1]]),
      node(1, "discard", view({ stack: [item("Instructor")], expert: { hand: [drawn, extra] } }), [[0, { card: 6 }, 2]]),
      node(2, "priority", view({ expert: { hand: [drawn], graveyard: [extra] } })),
    ]);
    p.nodes[0].options[0].steps = [step("trigger", { stack: [item("Instructor")] }, { card: 9, fired: { player: "expert", card: "Instructor" } })];
    p.nodes[1].options[0].steps = [step("resolve", { stack: [], expert: { hand: [drawn], graveyard: [extra] } }, { card: 9, trigger: true })];
    expect(text(p, [0, 0])).toEqual(["Your Instructor's trigger", "Instructor's trigger resolves", "You drew Swamp", "You discarded Wolf"]);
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

  it("names a cast by the stack's top, index 0, and its targets", () => {
    const wolf = card(20, "Wolf");
    const bear = card(21, "Bear");
    const start = view({ expert: { hand: [shock] }, opponent: { battlefield: [wolf, bear] } });
    const p = edge(start, [step("cast", { stack: [item("Shock", [20]), item("Giant Growth", [21])] }, { player: "expert", card: 3 })], start);
    expect(text(p, [0])).toEqual(["You cast Shock on the opponent's Wolf"]);
  });

  it("names a cast's target that the cost removed from the view, never by ID", () => {
    const token = card(40, "Goblin Army Token", { token: true });
    const start = view({ expert: { hand: [shock], battlefield: [token] } });
    const p = edge(start, [step("cast", { expert: { hand: [], battlefield: [] }, stack: [item("Shock", [40])] }, { player: "expert", card: 3 })], view({ stack: [item("Shock", [40])] }));
    expect(text(p, [0])).toEqual(["You cast Shock on your Goblin Army", "Your Goblin Army died"]);
  });

  it("names a resolve by the item that left the top", () => {
    const p = edge(view({ stack: [item("Shock"), item("Giant Growth")] }), [step("resolve", { stack: [item("Giant Growth")] })], view({ stack: [item("Giant Growth")] }));
    expect(text(p, [0])).toEqual(["Shock resolves"]);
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
    // Giant unblocked in the blockers step (grading reads the steps): the blocks differ from the real ones.
    const real = p.nodes.find((n) => n.id === 14)!;
    p.nodes.push({ ...structuredClone(real), id: 90, state: { ...structuredClone(real.state), combat: bare } });
    p.nodes.find((n) => n.id === 45)!.options.push({
      index: 2,
      label: { attackers: [4, 8] },
      child: 90,
      blocks: { 4: [], 8: [20] },
      steps: [step("attackers", { combat: bare }), step("blockers", { combat: bare })],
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

describe("SPEEDS", () => {
  it("are the pacing the player asked for", () => {
    expect(SPEEDS).toEqual({ Slow: 1000, Normal: 500, Fast: 300 });
  });
});

describe("loadPuzzle", () => {
  it("refuses format 1", () => {
    expect(() => loadPuzzle({ format: 1 })).toThrow("unsupported puzzle format");
  });
});
