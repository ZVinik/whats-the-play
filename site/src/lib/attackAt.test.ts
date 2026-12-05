import { describe, expect, it } from "vitest";
import { attackPuzzle, walker } from "../test/attackAt";
import { card } from "../test/fixture";
import { compare, realBlocks } from "./compare";
import { decisions } from "./decisions";
import type { Label, Puzzle } from "./puzzle";
import { steps } from "./events";
import { attackOption, walkersAt } from "./interact";
import { logLines } from "./play";
import { rowSaid, timeline } from "./reveal";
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

  it("ignores a defender kept for an attacker that is not selected", () => {
    expect(pick([1], { 2: 10 })).toBe(1);
    expect(pick([], { 1: 10 })).toBe(0);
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

describe("compare with defender maps", () => {
  const ONE: [number, Label][] = [[0, { attackers: [] }], [1, { attackers: [1] }], [2, { attackers: [1], at: { 1: 10 } }]];
  const attackRow = (pz: Puzzle, path: number[]) => compare(pz, path).rows.find((r) => (r.you ?? r.expert)?.kind === "attack")!;

  it("accepts the solver's map when attack_at lists it, and says 17Lands doesn't record it", () => {
    const pz = attackPuzzle([BEAR], [JACE], ONE, 2, { attack_at: [{ 1: "player" }, { 1: 10 }] });
    for (const mine of [1, 2]) {
      const row = attackRow(pz, [mine]);
      expect(row.status).toBe("same");
      expect(row.note).toBe("17Lands doesn't record whether Bear attacked Jace or the opponent, so either counts. The blocks shown are the ones the opponent made against the real attack.");
      expect(row.why).toBe(row.note);
    }
    expect(realBlocks(pz, [1])).toBe(true);
  });

  it("never reads an open attack as pinned: the expert's side says the defender wasn't recorded, even on a different row", () => {
    const pz = attackPuzzle([BEAR], [JACE], ONE, 2, { attack_at: [{ 1: "player" }, { 1: 10 }] });
    const row = attackRow(pz, [0]);
    expect(row.status).toBe("different");
    expect(row.note).toBe(`Expert: your Bear (→ Jace (3) or the opponent, not recorded); you: no attack. ${"17Lands doesn't record whether Bear attacked Jace or the opponent, so either counts. The blocks shown are the ones the opponent made against the real attack."}`);
    expect(row.why).toBe("17Lands doesn't record whether Bear attacked Jace or the opponent, so either counts. The blocks shown are the ones the opponent made against the real attack.");
    expect(row.expert!.told).toEqual(["Bear (→ Jace (3) or the opponent, not recorded)"]);
  });

  it("an attacker the maps agree on is stated plainly beside an open one", () => {
    const two = attackPuzzle([BEAR, GIANT], [JACE], ALL, 6, { attack_at: [{ 1: 10, 2: "player" }, { 1: "player", 2: "player" }] });
    const row = attackRow(two, [3]);
    expect(row.expert!.shown).toEqual(["your Bear (→ Jace (3) or the opponent, not recorded)", "your Giant"]);
  });

  it("rejects a map outside attack_at", () => {
    const pz = attackPuzzle([BEAR, GIANT], [JACE], ALL, 6, { attack_at: [{ 1: 10, 2: "player" }, { 1: "player", 2: 10 }] });
    expect(attackRow(pz, [6]).status).toBe("same");
    expect(attackRow(pz, [7]).status).toBe("same");
    for (const mine of [5, 8]) expect(attackRow(pz, [mine])).toMatchObject({ status: "different" });
    expect(realBlocks(pz, [8])).toBe(false);
  });

  it("with attack_at absent only the expert's own map is equal, and it states the pinned defender", () => {
    const pz = attackPuzzle([BEAR], [JACE], ONE, 2);
    expect(attackRow(pz, [1]).status).toBe("different");
    expect(attackRow(pz, [1]).note).toBe("Expert: your Bear → Jace (3); you: your Bear");
    const same = attackRow(pz, [2]);
    expect(same.status).toBe("same");
    expect(same.note).toBe("The expert attacked Jace with Bear");
  });

  it("an expert's attack all at the opponent says nothing about defenders, though Jace is on board", () => {
    const pz = attackPuzzle([BEAR], [JACE], ONE, 1);
    expect(attackRow(pz, [1])).toMatchObject({ status: "same", note: "" });
    expect(attackRow(pz, [2]).status).toBe("different");
  });

  it("swapping identical creatures between defenders is equal, and the note says either counts", () => {
    const twins = [card(1, "Bear"), card(2, "Bear")];
    const opts: [number, Label][] = [[0, { attackers: [1, 2] }], [1, { attackers: [1, 2], at: { 1: 10 } }], [2, { attackers: [1, 2], at: { 1: 10, 2: 10 } }]];
    const pz = attackPuzzle(twins, [JACE], opts, 1);
    const swapped = structuredClone(pz);
    swapped.nodes[0].options[1].label.at = { 2: 10 };
    const [d, e] = [decisions(swapped, [1]), decisions(pz, [1])].map((ds) => ds.find((x) => x.kind === "attack")!);
    expect(d.defenders).toEqual(e.defenders);
    const row = attackRow(pz, [1]);
    expect(row.status).toBe("same");
    expect(row.note).toBe("One of your two copies of Bear attacked Jace (either counts)");
    expect(attackRow(pz, [2]).status).toBe("different");
  });

  it("names the group sizes of identical creatures without pluralising a name", () => {
    const three = attackPuzzle([card(1, "Wolf"), card(2, "Wolf"), card(3, "Wolf")], [JACE], [[0, { attackers: [1, 2, 3], at: { 1: 10, 2: 10 } }]], 0);
    expect(attackRow(three, [0]).note).toBe("Two of your three copies of Wolf attacked Jace (either counts)");
  });

  it("a board whose node offers no defender compares and words as before", () => {
    const pz = attackPuzzle([BEAR, GIANT], [], [[0, { attackers: [1, 2] }], [1, { attackers: [1] }]], 0);
    const row = attackRow(pz, [1]);
    expect(row).toMatchObject({ status: "different", note: "Expert: your Bear, your Giant; you: your Bear" });
    const d = decisions(pz, [0]).find((x) => x.kind === "attack")!;
    expect(d.defenders).toBeUndefined();
    expect(d.atNote).toBeUndefined();
  });
});

describe("the log says who an attacker attacks", () => {
  const text = (pz: Puzzle, path: number[]) => logLines(pz, path).map((l) => l.text);

  it("steps names the planeswalker after the attacker, bare unless two planeswalkers share the name", () => {
    const before = n.state;
    expect(steps(before, before, { attackers: [1, 2], at: { 1: 10 } }).attacks).toEqual(["Your Bear attacks Jace", "Your Giant attacks"]);
    expect(steps(before, before, { attackers: [1], at: { 1: 10 }, seatless: true }).attacks).toEqual(["Bear attacks Jace"]);
    const two = attackPuzzle([BEAR], [walker(10, 3), walker(11, 5)], [[0, { attackers: [1], at: { 1: 11 } }]], 0).nodes[0].state;
    expect(steps(two, two, { attackers: [1], at: { 1: 11 } }).attacks).toEqual(["Your Bear attacks Jace (5)"]);
  });

  it("an edge without steps reads the option's at", () => {
    expect(text(p, [6])).toContain("Your Bear attacks Jace");
    expect(text(p, [6])).toContain("Your Giant attacks");
    expect(text(p, [5])).toEqual(["Your Bear attacks", "Your Giant attacks"]);
  });

  it("an edge with steps reads the combat entry's at", () => {
    const pz = structuredClone(p);
    pz.nodes[0].options.find((o) => o.index === 2)!.steps = [{ kind: "attackers", diff: { combat: [{ attacker: 1, blockers: [], at: 10 }] } }];
    expect(text(pz, [2])).toContain("Your Bear attacks Jace");
  });

  it("the Reveal's row says the attackers and defenders, and leaves the attack lines out of its detail", () => {
    const pz = attackPuzzle([BEAR], [JACE], [[0, { attackers: [] }], [1, { attackers: [1], at: { 1: 10 } }]], 1);
    pz.nodes[0].phase = pz.nodes[0].state.phase = "DECLARE_ATTACKERS";
    pz.nodes[0].options[1].steps = [{ kind: "attackers", diff: { phase: "DECLARE_ATTACKERS", combat: [{ attacker: 1, blockers: [], at: 10 }] } }];
    const tl = timeline(pz, [1]);
    const row = tl.rows.find((r) => r.expert?.kind === "attack")!;
    expect(rowSaid(tl, "expert", row.expert!)).toEqual({ cause: "Attacked with Bear → Jace (3)", lines: [] });
  });
});
