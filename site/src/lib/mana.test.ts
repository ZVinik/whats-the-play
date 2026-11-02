import { describe, expect, it } from "vitest";
import { card, info, land, manaPuzzle, node, puzzle, view } from "../test/fixture";
import type { Option, Puzzle, ViewCard } from "./puzzle";
import { autoPay, manaOf, payable, payPreview, taps } from "./mana";
import { nodesOf } from "./walk";

const R = "{T}: Add {R}.";
const G = "{T}: Add {G}.";
const lands = { Mountain: [R], Forest: [G] };
const cards: Puzzle["cards"] = {
  ...Object.fromEntries(Object.entries(lands).map(([n, mana]) => [n, { ...info(n), land: true, mana }])),
  Elf: { ...info("Elf", "1", "1"), mana: [G], costs: ["{G}"], instant: [false] },
  Gust: { ...info("Gust"), mana: [], costs: ["{G}{G}"], instant: [true] },
  Rock: { ...info("Rock"), mana: [], costs: ["{2}"], instant: [false] },
};
const spell = (id: number, name: string) => card(id, name, { power: 0, toughness: 0 });
const m = (id: number) => land(id, "Mountain");
const f = (id: number) => land(id, "Forest");
const elf = (id: number) => card(id, "Elf", { power: 1, toughness: 1 });

// A payment node whose options each use the listed cards.
function pay(hand: ViewCard[], battlefield: ViewCard[], ...options: number[][]) {
  const n = node(1, "payment", view({ expert: { hand, battlefield } }), options.map((ids, i) => [i, { use: ids.map((c) => ({ card: c, ability: R })) }, 2]));
  return { p: puzzle([n], { cards }), n };
}

describe("manaOf", () => {
  it("reads the colours of each mana ability", () => {
    const p = manaPuzzle;
    expect(manaOf(p, land(5, "Cavern"))).toEqual(["BR"]);
    expect(manaOf(p, m(1))).toEqual(["R"]);
    expect(manaOf(p, spell(10, "Shock"))).toEqual([]);
    expect(manaOf(p, card(99, "Unknown"))).toEqual([]);
  });

  it("any colour is all five; a cost besides {T} is not a hand tap", () => {
    const p = puzzle([node(0, "end", view())], { cards: { Ore: { ...info("Ore"), mana: ["{T}: Add one mana of any color.", "{T}, Sacrifice Ore: Add {C}{C}."] } } });
    expect(manaOf(p, card(1, "Ore"))).toEqual(["WUBRG"]);
  });
});

describe("autoPay", () => {
  it("keeps two Forests open for a {G}{G} instant in hand rather than the Mountain (rule 2)", () => {
    const { p, n } = pay([spell(10, "Gust")], [m(1), f(2), f(3)], [2], [1]);
    expect(autoPay(p, n, [])?.index).toBe(1);
  });

  it("keeps a second colour open when no instant cares (rule 3)", () => {
    const { p, n } = pay([spell(10, "Rock")], [m(1), f(2), f(3)], [1], [2]);
    expect(autoPay(p, n, [])?.index).toBe(1);
  });

  it("avoids a mana creature while lands suffice (rule 1)", () => {
    const { p, n } = pay([], [elf(4), f(2)], [4], [2]);
    expect(autoPay(p, n, [])?.index).toBe(1);
  });

  it("prefers a creature to a Treasure, and a basic to another land", () => {
    const t = card(6, "Treasure", { power: 0, toughness: 0, token: true });
    const a = pay([], [elf(4), t], [6], [4]);
    expect(autoPay(a.p, a.n, [])?.index).toBe(1);
    const b = pay([], [{ ...f(2), name: "Cavern" }, m(1)], [2], [1]);
    b.p.cards.Cavern = { ...info("Cavern"), land: true, mana: [R] };
    expect(autoPay(b.p, b.n, [])?.index).toBe(1);
  });

  it("uses a creature when nothing else pays", () => {
    const { p, n } = pay([], [elf(4)], [4]);
    expect(autoPay(p, n, [])?.index).toBe(0);
  });

  it("honours a pool, matching a land by its text", () => {
    const { p, n } = pay([], [m(1), f(2), f(3)], [1], [2]);
    expect(autoPay(p, n, [3])?.index).toBe(1);
  });

  it("is undefined for a pool no option can use", () => {
    const { p, n } = pay([], [m(1), f(2)], [2]);
    expect(autoPay(p, n, [1])).toBeUndefined();
    expect(autoPay(p, n, [2, 2])).toBeUndefined();
  });

  it("throws when there is no option at all", () => {
    const { p, n } = pay([], [m(1)]);
    expect(() => autoPay(p, n, [])).toThrow();
  });
});

describe("taps, payPreview and payable", () => {
  const p = manaPuzzle;
  const root = nodesOf(p, [])[0];
  const opt = (i: number): Option => root.options.find((o) => o.index === i)!;
  const [shock, rock] = [opt(0), opt(1)];

  it("a cast with a payment node taps autoPay's pick, through the targets node", () => {
    expect(taps(p, root, shock)).toEqual([1]);
  });

  it("a cast without one taps what the next view shows tapped", () => {
    expect(taps(p, root, rock)).toEqual([1]);
  });

  it("the preview is what is left beyond the pool", () => {
    expect(payPreview(p, root, shock, [])).toEqual([1]);
    expect(payPreview(p, root, shock, [2])).toEqual([]);
    expect(payPreview(p, root, shock, [5])).toEqual([]);
    expect(payPreview(p, root, rock, [])).toEqual([1]);
    expect(payPreview(p, root, rock, [2])).toEqual([]);
  });

  it("an over-tapped or wrong pool is not payable", () => {
    expect(payable(p, root, shock, [])).toBe(true);
    expect(payable(p, root, shock, [2])).toBe(true);
    expect(payable(p, root, shock, [1, 2])).toBe(false);
    expect(payable(p, root, shock, [3])).toBe(false);
    expect(payable(p, root, rock, [2])).toBe(true);
    expect(payable(p, root, rock, [1, 2])).toBe(false);
    expect(payable(p, root, rock, [3])).toBe(false);
  });

  it("every payment option is reachable by tapping exactly its lands", () => {
    for (const n of p.nodes.filter((x) => x.kind === "payment"))
      for (const o of n.options) {
        const ids = (o.label.use as { card: number }[]).map((u) => u.card);
        expect(autoPay(p, n, ids)?.index).toBe(o.index);
      }
  });
});
