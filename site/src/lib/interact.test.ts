import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, node, puzzle, view } from "../test/fixture";
import { attackOption, cardOptions, imageFor, otherOptions, passOption } from "./interact";
import { SEATS, ZONES } from "./text";

const at = (id: number) => fixture.nodes.find((n) => n.id === id)!;
const root = at(0);

describe("cardOptions", () => {
  it("finds Shock's cast and the Adventure creature's cast from exile", () => {
    expect(cardOptions(fixture, root, 3).map((o) => o.index)).toEqual([0]);
    expect(cardOptions(fixture, root, 9).map((o) => o.index)).toEqual([2]);
  });

  it("gives Mountain B Mountain A's play_land, as options are deduplicated by description", () => {
    expect(cardOptions(fixture, root, 2).map((o) => o.label)).toEqual([{ action: "play_land", card: 1 }]);
  });

  it("finds nothing for a card in another zone or with no play", () => {
    expect(cardOptions(fixture, root, 11)).toEqual([]);
    expect(cardOptions(fixture, root, 4)).toEqual([]);
  });

  it("every priority option is reachable", () => {
    for (const n of fixture.nodes.filter((n) => n.kind === "priority")) {
      const ids = SEATS.flatMap((s) => ZONES.flatMap((z) => n.state[s][z].map((c) => c.id)));
      const reached = new Set([...ids.flatMap((id) => cardOptions(fixture, n, id)), ...otherOptions(fixture, n)].map((o) => o.index));
      for (const o of n.options) if (o !== passOption(n)) expect(reached.has(o.index)).toBe(true);
    }
  });
});

describe("otherOptions", () => {
  it("lists options whose card is in a zone the board doesn't click, or that name a player", () => {
    const v = view({ expert: { library: [card(5, "Island")] } });
    const n = node(1, "priority", v, [
      [0, { action: "pass" }, 2],
      [3, { action: "cast", card: 5 }, 3],
      [7, { action: "activate", card: 9, ability: "x" }, 4],
    ]);
    expect(otherOptions(fixture, n).map((o) => o.index)).toEqual([3, 7]);
  });
});

describe("passOption", () => {
  it("finds the pass by its action", () => {
    expect(passOption(root)?.index).toBe(4);
    expect(passOption(at(4))).toBeUndefined();
    expect(passOption(at(3))?.label).toEqual({ action: "pass" });
  });
});

describe("attackOption", () => {
  const n = at(35);
  const attacking = (ids: number[]) => attackOption(fixture, n, ids)?.label.attackers;

  it("returns the option with exactly that attacker set", () => {
    expect(attacking([])).toEqual([]);
    expect(attacking([4, 8])).toEqual([4, 8]);
  });

  it("lets an identical Bears stand in, but not the countered one", () => {
    expect(attacking([5])).toEqual([4]);
    expect(attacking([6])).toBeUndefined();
  });

  it("matches a granted keyword as a different creature", () => {
    const v = view({ expert: { battlefield: [card(1, "Bears"), card(2, "Bears", { keywords: ["Flying"] })] } });
    const p = puzzle([node(1, "attackers", v, [[0, { attackers: [1] }, 2]])], { cards: { Bears: info("Bears") } });
    expect(attackOption(p, p.nodes[0], [2])).toBeUndefined();
  });

  it("returns undefined for an illegal set", () => {
    expect(attacking([7])).toBeUndefined();
    expect(attacking([4, 5])).toBeUndefined();
  });
});

describe("imageFor", () => {
  const p = fixture;
  it("returns the face and large image of a known card", () => {
    expect(imageFor(p, card(4, "Grizzly Bears"))).toEqual({
      src: "https://cards.scryfall.io/normal/front/Grizzly Bears.jpg",
      large: "https://cards.scryfall.io/large/front/Grizzly Bears.jpg",
    });
  });

  it("is null for hidden, unknown and non-Scryfall cards", () => {
    expect(imageFor(p, hidden(1))).toBeNull();
    expect(imageFor(p, card(1, "Nope"))).toBeNull();
    const bad = puzzle([root], { cards: { X: { ...info("X"), faces: ["http://evil.example/x.jpg"] } } });
    expect(imageFor(bad, card(1, "X"))).toBeNull();
    const badLarge = puzzle([root], { cards: { X: { ...info("X"), large: ["https://cards.scryfall.io.evil.example/x.jpg"] } } });
    expect(imageFor(badLarge, card(1, "X"))).toBeNull();
  });

  it("picks the back face of a transformed card", () => {
    const two = { ...info("Day"), names: ["Day", "Night"], faces: ["https://cards.scryfall.io/a.jpg", "https://cards.scryfall.io/b.jpg"], large: ["https://cards.scryfall.io/la.jpg", "https://cards.scryfall.io/lb.jpg"] };
    const dn = puzzle([root], { cards: { Night: two, Day: two } });
    expect(imageFor(dn, card(1, "Night"))?.src).toBe("https://cards.scryfall.io/b.jpg");
    expect(imageFor(dn, card(1, "Day"))?.large).toBe("https://cards.scryfall.io/la.jpg");
  });
});
