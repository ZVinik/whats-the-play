import { describe, expect, it } from "vitest";
import { attackPuzzle, walker } from "../test/attackAt";
import { card } from "../test/fixture";
import { attackOption, walkersAt } from "./interact";
import { defenderName, describe as say, describeKey } from "./text";

// Bear 1 and Giant 2 against the opponent's Jace (10, loyalty 3). Every defender map is an option.
const BEAR = card(1, "Bear");
const GIANT = card(2, "Giant");
const JACE = walker(10, 3);
const ALL = [
  [0, { attackers: [] }],
  [1, { attackers: [1] }],
  [2, { attackers: [1], at: { 1: 10 } }],
  [3, { attackers: [2] }],
  [4, { attackers: [2], at: { 2: 10 } }],
  [5, { attackers: [1, 2] }],
  [6, { attackers: [1, 2], at: { 1: 10 } }],
  [7, { attackers: [1, 2], at: { 2: 10 } }],
  [8, { attackers: [1, 2], at: { 1: 10, 2: 10 } }],
] as Parameters<typeof attackPuzzle>[2];

const p = attackPuzzle([BEAR, GIANT], [JACE], ALL, 6);
const n = p.nodes[0];
const worded = (index: number) => say(n.options.find((o) => o.index === index)!, n, p);

describe("an attack option's wording with a planeswalker to attack", () => {
  it("names each defender, the opponent last", () => {
    expect(worded(6)).toBe("Attack Jace (3) with your Bear; the opponent with your Giant");
    expect(worded(7)).toBe("Attack Jace (3) with your Giant; the opponent with your Bear");
    expect(worded(8)).toBe("Attack Jace (3) with your Bear, your Giant");
  });

  it("says 'the opponent' when every attacker is at the opponent, though a planeswalker is on board", () => {
    expect(worded(5)).toBe("Attack the opponent with your Bear, your Giant");
    expect(describeKey(n.options[1], n)).toBe("Attack the opponent with your Bear");
  });

  it("keeps today's text for an empty attack and for a board with no planeswalker", () => {
    expect(worded(0)).toBe("No attack");
    const plain = attackPuzzle([BEAR, GIANT], [], [[0, { attackers: [1, 2] }]], 0);
    expect(say(plain.nodes[0].options[0], plain.nodes[0], plain)).toBe("Attack with your Bear, your Giant");
  });

  it("tells same-name planeswalkers apart by loyalty, then by position", () => {
    const [a, b, c] = [walker(10, 3), walker(11, 5), walker(12, 5)];
    const two = attackPuzzle([BEAR], [a, b, c], [[0, { attackers: [1], at: { 1: 11 } }], [1, { attackers: [1], at: { 1: 12 } }], [2, { attackers: [1], at: { 1: 10 } }]], 0);
    const texts = two.nodes[0].options.map((o) => say(o, two.nodes[0], two));
    expect(texts).toEqual(["Attack Jace (5) #1 with your Bear", "Attack Jace (5) #2 with your Bear", "Attack Jace (3) with your Bear"]);
  });
});

describe("defenderName", () => {
  const v = n.state;
  it("is the name with its loyalty, or bare when loyalty isn't asked for", () => {
    expect(defenderName(v, 10, [10])).toBe("Jace (3)");
    expect(defenderName(v, 10, [10], false)).toBe("Jace");
  });

  it("falls back on loyalty when a bare name would be ambiguous", () => {
    const two = attackPuzzle([BEAR], [walker(10, 3), walker(11, 5)], [[0, { attackers: [] }]], 0).nodes[0].state;
    expect(defenderName(two, 11, [10, 11], false)).toBe("Jace (5)");
  });
});

describe("walkersAt", () => {
  it("lists the planeswalkers the node's options offer, in board order, and none on a board without at options", () => {
    expect(walkersAt(n)).toEqual([10]);
    expect(walkersAt(attackPuzzle([BEAR], [], [[0, { attackers: [1] }]], 0).nodes[0])).toEqual([]);
  });
});

describe("attackOption with defenders", () => {
  const pick = (ids: number[], at?: Record<number, number>) => attackOption(p, n, ids, at)?.index;

  it("matches the attacker set and the picked defender map", () => {
    expect(pick([1, 2])).toBe(5);
    expect(pick([1, 2], { 1: 10 })).toBe(6);
    expect(pick([1, 2], { 2: 10 })).toBe(7);
    expect(pick([1, 2], { 1: 10, 2: 10 })).toBe(8);
    expect(pick([1], { 1: 10 })).toBe(2);
    expect(pick([])).toBe(0);
  });

  it("treats an attacker with no defender picked as at the opponent", () => {
    expect(pick([1])).toBe(1);
  });

  it("pairs identical creatures interchangeably across the defenders", () => {
    const twin = attackPuzzle([card(1, "Bear"), card(2, "Bear")], [JACE], [[0, { attackers: [1, 2] }], [1, { attackers: [1, 2], at: { 1: 10 } }], [2, { attackers: [1, 2], at: { 1: 10, 2: 10 } }]], 0);
    const at = (ids: number[], map: Record<number, number>) => attackOption(twin, twin.nodes[0], ids, map)?.index;
    expect(at([1, 2], { 2: 10 })).toBe(1); // the option names Bear 1, the click is Bear 2
    expect(at([1, 2], { 1: 10 })).toBe(1);
    expect(at([1, 2], {})).toBe(0);
  });
});
