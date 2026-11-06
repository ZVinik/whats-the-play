import { describe, expect, it } from "vitest";
import { card, fixture, land, manaPuzzle, node, puzzle, view } from "../test/fixture";
import { loadPuzzle } from "./puzzle";
import { choose, chooseAuto, crossesReveal, current, forced, lead, nodesOf, reset, start, undo, undoSteps, type Walk } from "./walk";

const follow = (w: Walk, ...indices: number[]) => indices.reduce(choose, w);
const root = () => start(fixture);

describe("walk", () => {
  it("choose follows option.index, not array position", () => {
    // The root's options are indexed 0, 1, 2, 4: the gap is a rolled-back play.
    expect(current(choose(root(), 4)).id).toBe(4);
    expect(() => choose(root(), 3)).toThrow();
  });

  it("undo pops one step from a merged node", () => {
    const viaShockFirst = follow(root(), 0, 2, 0, 0);
    const viaMountainFirst = follow(root(), 1, 0, 2, 0, 0);
    expect(current(viaShockFirst).id).toBe(9);
    expect(current(viaMountainFirst).id).toBe(9);
    expect(current(undo(viaShockFirst)).id).toBe(7);
    expect(current(undo(viaMountainFirst)).id).toBe(10);
  });

  it("reset returns to the root and undo at the root stays there", () => {
    const w = follow(root(), 1, 0);
    expect(reset(w).path).toEqual([]);
    expect(undo(root()).path).toEqual([]);
  });

  it("undo pops the steps the site took itself along with the last step the user took", () => {
    // Shock first (user), the target (user), then a step the site took by itself.
    const w = chooseAuto(follow(root(), 0, 2), 0);
    expect(w.auto).toEqual([2]);
    expect(undoSteps(w)).toBe(2);
    expect(undo(w).path).toEqual([0]);
    expect(undo(undo(w)).path).toEqual([]);
    expect(undoSteps(follow(root(), 0, 2))).toBe(1);
    expect(undoSteps(root())).toBe(0);
    expect(reset(w).auto).toEqual([]);
  });

  // The opening takes a forced root by itself: nothing re-takes it, so going back must never land on it.
  it("undo and reset stop at the leading auto prefix", () => {
    const v = view();
    const p = puzzle([
      node(0, "priority", v, [[0, { action: "pass" }, 1]]),
      node(1, "priority", v, [[0, { action: "pass" }, 3], [1, { action: "play_land", card: 1 }, 2]]),
      node(2, "priority", v, [[0, { action: "pass" }, 3]]),
      node(3, "end", v),
    ]);
    const opened = chooseAuto(start(p), 0);
    expect(lead(opened)).toBe(1);
    expect(undoSteps(opened)).toBe(0);
    expect(undo(opened).path).toEqual([0]);
    expect(reset(opened).path).toEqual([0]);
    const moved = choose(opened, 1);
    expect(undoSteps(moved)).toBe(1);
    expect(reset(moved).path).toEqual([0]);
    expect(reset(moved).auto).toEqual([0]);
    // An auto step after the user's first is not part of the prefix.
    const later = chooseAuto(moved, 0);
    expect(lead(later)).toBe(1);
    expect(undoSteps(later)).toBe(2);
    expect(undo(later).path).toEqual([0]);
  });

  it("undoing across an auto step still counts what the popped steps revealed", () => {
    const w = chooseAuto(follow(root(), 1, 0, 2, 0, 0, 0, 0, 0, 0, 2), 0);
    expect([...crossesReveal(w, undoSteps(w))]).toEqual(["blocks"]);
    expect([...undo(w).explored]).toEqual(["blocks"]);
  });

  it("the expert path ends at an end node", () => {
    const nodes = nodesOf(fixture, fixture.expert_path);
    expect(nodes.at(-1)?.kind).toBe("end");
  });

  it("loadPuzzle rejects format 1", () => {
    expect(() => loadPuzzle({ ...fixture, format: 1 })).toThrow("unsupported puzzle format");
    expect(loadPuzzle(fixture)).toBe(fixture);
  });
});

describe("crossesReveal", () => {
  const attacked = () => follow(root(), 1, 0, 2, 0, 0, 0, 0, 0, 0, 2);

  it("undoing past an attack the opponent could block flags blocks", () => {
    expect([...crossesReveal(attacked(), 1)]).toEqual(["blocks"]);
  });

  it("undoing within the main phase flags nothing", () => {
    expect(crossesReveal(follow(root(), 1), 1).size).toBe(0);
  });

  it("an untapped land on the other side is not a possible blocker", () => {
    const p = puzzle([
      node(0, "attackers", view({ expert: { battlefield: [card(1, "Bears")] }, opponent: { battlefield: [land(5)] } }), [[0, { attackers: [1] }, 1]]),
      node(1, "priority", view()),
    ]);
    expect(crossesReveal(follow(start(p), 0), 1).size).toBe(0);
  });

  it("an empty attack shows no blocks", () => {
    expect(crossesReveal(follow(root(), 4, 0), 1).size).toBe(0);
  });

  it("undo records the flag; flags survive later undo and reset", () => {
    const w = undo(undo(attacked()));
    expect([...w.explored]).toEqual(["blocks"]);
    expect([...reset(w).explored]).toEqual(["blocks"]);
  });

  it("an edge still running flags only what the frames shown so far reveal", () => {
    const p = puzzle([node(0, "priority", view({ expert: { library_count: 30 } }), [[0, { action: "pass" }, 1]]), node(1, "priority", view({ expert: { library_count: 29 } }))]);
    const w = follow(start(p), 0);
    const draw = { kind: "phase" as const, diff: { expert: { library_count: 29 } } };
    const frame = (v: ReturnType<typeof view>, step?: typeof draw) => ({ view: v, step, edge: 0, final: false });
    expect([...crossesReveal(w, 1)]).toEqual(["library"]);
    expect(crossesReveal(w, 1, { from: 0, frames: [frame(view({ expert: { library_count: 30 } }))] }).size).toBe(0);
    expect([...crossesReveal(w, 1, { from: 0, frames: [frame(view({ expert: { library_count: 29 } }), draw)] })]).toEqual(["library"]);
  });

  it("reset counts every step it pops", () => {
    expect([...crossesReveal(attacked(), 99)]).toEqual(["blocks"]);
  });

  const hand = (...names: string[]) => names.map((n, i) => card(i + 1, n));
  const turn = (v: Parameters<typeof view>[0]) => view(v);

  it("a scry flags library, a bounce to hand does not", () => {
    const scry = puzzle([
      node(0, "priority", turn({ expert: { library_count: 30 } }), [[0, { action: "pass" }, 1]]),
      node(1, "scry", turn({ expert: { library_count: 30, library: [card(41, "Island")] } }), [[0, { top: [41] }, 2]]),
      node(2, "priority", turn({ expert: { library_count: 30 } }), []),
    ]);
    expect([...crossesReveal(follow(start(scry), 0, 0), 2)]).toEqual(["library"]);
    expect(crossesReveal(follow(start(scry), 0, 0), 1).size).toBe(0);

    const bounce = puzzle([
      node(0, "priority", turn({ expert: { battlefield: [land(1)], hand: [] } }), [[0, { action: "activate", card: 1 }, 1]]),
      node(1, "priority", turn({ expert: { battlefield: [], hand: [land(1)] } })),
    ]);
    expect(crossesReveal(follow(start(bounce), 0), 1).size).toBe(0);
  });

  it("a draw flags library, and so does a newly shown sampled card", () => {
    const draw = puzzle([
      node(0, "priority", turn({ expert: { library_count: 30, hand: hand("A") } }), [[0, { action: "pass" }, 1]]),
      node(1, "priority", turn({ expert: { library_count: 29, hand: hand("A", "B") } })),
    ]);
    expect([...crossesReveal(follow(start(draw), 0), 1)]).toEqual(["library"]);

    const sampled = puzzle([
      node(0, "priority", turn({ opponent: { hand: [] } }), [[0, { action: "pass" }, 1]]),
      node(1, "priority", turn({ opponent: { hand: [card(50, "Shock", { sampled: true })] } })),
    ]);
    expect([...crossesReveal(follow(start(sampled), 0), 1)]).toEqual(["library"]);
  });
});

describe("undo across an auto payment", () => {
  const w = start(manaPuzzle);

  it("an auto-paid Shock goes back to its targets node, never onto the payment node", () => {
    const paid = chooseAuto(follow(w, 0, 0), 0);
    expect(current(paid).id).toBe(4);
    const back = undo(paid);
    expect(current(back).id).toBe(1);
  });

  it("a spell without targets goes back before the cast", () => {
    const paid = chooseAuto(follow(w, 2), 0);
    expect(current(undo(paid)).id).toBe(0);
  });
});

describe("forced", () => {
  const option = (n: ReturnType<typeof node>) => forced(n)?.index;

  it("a pass-only priority node is forced", () => {
    expect(option(node(0, "priority", view(), [[3, { action: "pass" }, 1]]))).toBe(3);
  });

  it("a node with a land drop is not forced", () => {
    expect(forced(node(0, "priority", view(), [[0, { action: "play_land", card: 1 }, 1], [1, { action: "pass" }, 2]]))).toBeUndefined();
    expect(forced(node(0, "priority", view(), [[0, { action: "play_land", card: 1 }, 1]]))).toBeUndefined();
  });

  it("an attackers node with only no attack is forced", () => {
    expect(option(node(0, "attackers", view(), [[0, { attackers: [] }, 1]]))).toBe(0);
  });

  it("a must-attack declaration is not forced", () => {
    expect(forced(node(0, "attackers", view(), [[0, { attackers: [1] }, 1]]))).toBeUndefined();
  });

  it("a single legal target is not forced", () => {
    expect(forced(node(0, "targets", view(), [[0, { targets: [4] }, 1]]))).toBeUndefined();
  });
});
