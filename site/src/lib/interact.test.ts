import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, node, puzzle, view } from "../test/fixture";
import { attackOption, boardChoice, CARD_BACK, cardOptions, choiceOptions, imageFor, otherOptions, passOption, selectable, stackHost } from "./interact";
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

  it("the card back is one fixed image on Scryfall's card-back host", () => {
    expect(CARD_BACK.startsWith("https://backs.scryfall.io/")).toBe(true);
  });

  it("picks the back face of a transformed card", () => {
    const two = { ...info("Day"), names: ["Day", "Night"], faces: ["https://cards.scryfall.io/a.jpg", "https://cards.scryfall.io/b.jpg"], large: ["https://cards.scryfall.io/la.jpg", "https://cards.scryfall.io/lb.jpg"] };
    const dn = puzzle([root], { cards: { Night: two, Day: two } });
    expect(imageFor(dn, card(1, "Night"))?.src).toBe("https://cards.scryfall.io/b.jpg");
    expect(imageFor(dn, card(1, "Day"))?.large).toBe("https://cards.scryfall.io/la.jpg");
  });

  // A prepare spell's name is in every host's entry (five FRA spells have three hosts), and `cards` is keyed by name, so the name alone
  // finds whichever entry came first; the host's own entry has the right printed card.
  it("finds a shared prepared spell under its host's own entry", () => {
    const two = (n: string) => ({ ...info(n), names: [n, "Tst Spell"] });
    const p = puzzle([root], { cards: { "Tst A": two("Tst A"), "Tst Spell": two("Tst A"), "Tst B": two("Tst B") } });
    expect(imageFor(p, { id: -1, name: "Tst Spell" }, "Tst B")?.src).toBe("https://cards.scryfall.io/normal/front/Tst B.jpg");
    expect(imageFor(p, { id: -1, name: "Tst Spell" })?.src).toBe("https://cards.scryfall.io/normal/front/Tst A.jpg");
    expect(imageFor(p, { id: -1, name: "Tst Spell" }, "Tst Nope")?.src).toBe("https://cards.scryfall.io/normal/front/Tst A.jpg");
  });

  it("finds the stack host of a shared spell from the battlefield, only when one entry fits", () => {
    const two = (n: string) => ({ ...info(n), names: [n, "Tst Spell"] });
    const p = puzzle([root], { cards: { "Tst A": two("Tst A"), "Tst Spell": two("Tst A"), "Tst B": two("Tst B") } });
    const board = (...names: string[]) => view({ expert: { battlefield: names.map((n, i) => card(i + 1, n)) } });
    expect(stackHost(p, board("Tst B"), "Tst Spell")).toBe("Tst B");
    expect(stackHost(p, board("Tst B", "Tst B"), "Tst Spell")).toBe("Tst B");
    expect(stackHost(p, board("Tst A", "Tst B"), "Tst Spell")).toBeUndefined();
    expect(stackHost(p, board("Tst B"), "Tst B")).toBeUndefined();
  });

  it("finds an Adventure spell on the stack, named by its face, under its card's one image", () => {
    const adv = { ...info("Bear Keeper"), names: ["Bear Keeper", "Snack"], faces: ["https://cards.scryfall.io/k.jpg"], large: ["https://cards.scryfall.io/lk.jpg"] };
    const p = puzzle([root], { cards: { "Bear Keeper": adv } });
    expect(imageFor(p, { id: -1, name: "Snack" })).toEqual({ src: "https://cards.scryfall.io/k.jpg", large: "https://cards.scryfall.io/lk.jpg" });
  });
});

// Per-test choice nodes: Bears 4 and 5 are identical, 6 carries a counter, 20 is the opponent's.
const choiceNode = (kind: string, state: NonNullable<Parameters<typeof view>[0]>, options: Parameters<typeof node>[3]) =>
  node(1, kind, view({
    expert: { battlefield: [card(4, "Grizzly Bears"), card(5, "Grizzly Bears"), card(6, "Grizzly Bears", { counters: { P1P1: 1 }, power: 3, toughness: 3 })], ...state.expert },
    opponent: { battlefield: [card(20, "Grizzly Bears")], ...state.opponent },
    ...state,
  }), options);
const bears = { "Grizzly Bears": info("Grizzly Bears") };
const ids = (os: { index: number }[]) => os.map((o) => o.index);

describe("boardChoice", () => {
  it("is true for the fixture's targets node and false for a confirm", () => {
    expect(boardChoice(at(1))).toBe(true);
    expect(boardChoice(node(1, "confirm", view(), [[0, { yes: true }, 2]]))).toBe(false);
  });

  it("is true for a player target, a graveyard card, a cost and a discard", () => {
    expect(boardChoice(choiceNode("targets", {}, [[0, { targets: ["opponent"] }, 2], [1, { targets: [] }, 2]]))).toBe(true);
    expect(boardChoice(choiceNode("targets", { expert: { graveyard: [card(30, "Shock")] } }, [[0, { targets: [30] }, 2]]))).toBe(true);
    expect(boardChoice(choiceNode("cost", {}, [[0, { cards: [4] }, 2]]))).toBe(true);
    expect(boardChoice(choiceNode("discard", { expert: { hand: [card(31, "Shock")] } }, [[0, { cards: [31] }, 2]]))).toBe(true);
  });

  it("keeps the list for a hidden card, a library card, a stack object and an exert", () => {
    expect(boardChoice(choiceNode("targets", { opponent: { hand: [hidden(21)] } }, [[0, { targets: [21] }, 2]]))).toBe(false);
    expect(boardChoice(choiceNode("targets", { expert: { library: [card(41, "Island")] } }, [[0, { targets: [41] }, 2]]))).toBe(false);
    expect(boardChoice(choiceNode("targets", { stack: [{ name: "Shock", controller: "expert", targets: [] }] }, [[0, { targets: [99] }, 2]]))).toBe(false);
    expect(boardChoice(choiceNode("exert", {}, [[0, { yes: true }, 2]]))).toBe(false);
    expect(boardChoice(choiceNode("scry", {}, [[0, { cards: [4] }, 2]]))).toBe(false);
  });
});

describe("selectable", () => {
  const n = choiceNode("targets", {}, [[0, { targets: [4] }, 2], [1, { targets: ["expert"] }, 2]]);
  it("holds the named cards and players and the cards identical to them, but not a countered one", () => {
    expect([...selectable({ ...fixture, cards: bears }, n)].sort()).toEqual([4, 5, "expert"].sort());
  });
});

describe("choiceOptions", () => {
  const p = { ...fixture, cards: bears };
  const n = choiceNode("targets", { expert: { hand: [card(31, "Shock")] } }, [
    [0, { targets: [4, 20] }, 2],
    [1, { targets: [20, 4] }, 2],
    [2, { targets: [6] }, 2],
    [3, { targets: [] }, 2],
  ]);

  it("matches the picks in click order first", () => {
    expect(ids(choiceOptions(p, n, [4, 20]))).toEqual([0]);
    expect(ids(choiceOptions(p, n, [20, 4]))).toEqual([1]);
  });

  it("falls back to a multiset, then to cardText", () => {
    const m = choiceNode("cost", {}, [[0, { cards: [4, 6] }, 2]]);
    expect(ids(choiceOptions(p, m, [6, 4]))).toEqual([0]);
    expect(ids(choiceOptions(p, m, [5, 6]))).toEqual([0]);
    expect(ids(choiceOptions(p, m, [6, 5]))).toEqual([0]);
  });

  it("matches nothing for picks no option names; an empty option matches no picks", () => {
    expect(choiceOptions(p, n, [5, 6])).toEqual([]);
    expect(ids(choiceOptions(p, n, []))).toEqual([3]);
    expect(choiceOptions(p, n, [20])).toEqual([]);
  });

  it("matches a player by ID and lists a true tie", () => {
    const t = choiceNode("targets", {}, [[0, { targets: ["opponent"] }, 2], [1, { targets: ["opponent"] }, 3]]);
    expect(ids(choiceOptions(p, t, ["opponent"]))).toEqual([0, 1]);
    expect(choiceOptions(p, t, ["expert"])).toEqual([]);
  });

  it("reaches every option of every board choice in the fixture by clicking what it names", () => {
    for (const x of fixture.nodes.filter(boardChoice)) {
      for (const o of x.options) {
        const named = (o.label.targets ?? o.label.cards) as (number | string)[];
        expect(choiceOptions(fixture, x, named)).toContain(o);
      }
    }
  });
});
