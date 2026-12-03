import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Puzzle } from "../lib/puzzle";
import { card, info, land, node, puzzle, view } from "../test/fixture";
import { settle } from "../lib/motion";
import Card from "./Card.svelte";
import source from "./Card.svelte?raw";

describe("Card styles", () => {
  // A filter on an element also filters its own box-shadow, and the playable, target and gold edges are box-shadows on
  // .face (gold's ring on .copy). A tapped card's dim on those boxes hid the blue edge of a tapped creature with an
  // ability (a real creature attacking), so the dim goes on what is inside them.
  it("no rule filters the boxes that carry the edges", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1].replace(/\/\*[\s\S]*?\*\//g, "");
    const rules = [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => [sel.trim(), body] as const);
    const boxes = rules.filter(([sel]) => sel.split(",").some((s) => /\.(face|copy)(:[\w-]+(\([^)]*\))?)*$/.test(s.trim())));
    expect(boxes.length).toBeGreaterThan(3);
    expect(boxes.filter(([, body]) => /(^|[;\s])filter\s*:/.test(body)).map(([sel]) => sel)).toEqual([]);
  });
});

// The flash runs on .face through the Web Animations API (no style attribute, so the CSP holds); jsdom has neither
// animate nor matchMedia, so a stub records it.
describe("Card damage flash", () => {
  const flashes: Element[] = [];
  const done = vi.fn();
  beforeEach(() => {
    flashes.length = 0;
    done.mockClear();
    Element.prototype.animate = vi.fn(function (this: Element) {
      flashes.push(this);
      return { finish: done } as unknown as Animation;
    }) as unknown as Element["animate"];
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
    delete (window as Partial<Window>).matchMedia;
  });

  // A reactive map stands in for the parent's state, as in Board.test.
  const show = (damage: number) => {
    const held = new SvelteMap([["card", card(1, "Bear", { damage })]]);
    const p = puzzle([node(0, "end", view())]);
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, get card() { return held.get("card")!; } } });
    flushSync();
    return { set: (d: number) => (held.set("card", card(1, "Bear", { damage: d })), flushSync()), done: () => (unmount(app), target.remove()) };
  };

  it("flashes when damage rises, not when the card first appears or damage is healed", () => {
    const { set, done } = show(0);
    expect(flashes.length).toBe(0);
    set(2);
    expect(flashes.length).toBe(1);
    expect(flashes[0].classList.contains("face")).toBe(true);
    set(0);
    expect(flashes.length).toBe(1);
    done();
  });

  it("the board's next frame finishes the flash", () => {
    const { set, done: gone } = show(0);
    settle(); // an earlier test's flash is still kept
    done.mockClear();
    set(2);
    settle();
    expect(done).toHaveBeenCalledOnce();
    gone();
  });

  it("a card that appears already damaged does not flash", () => {
    show(3).done();
    expect(flashes.length).toBe(0);
  });
});

// A card that moves between rows is a new element (the front row and a fight's column key differently), and an async
// decode painted its face solid black for the whole slide in Edge: the face decodes synchronously.
describe("Card face image", () => {
  it("decodes synchronously so a moving card never slides as a black box", () => {
    expect(source).toMatch(/<img decoding="sync" src=\{image\.src\} alt=\{card\.name\}/);
  });
});

// A split Reveal board draws cards at about 0.6 of play's size, where the image's own printed P/T is too small to read:
// compact adds the P/T badge to every creature in play, and sets the badges at a text size that doesn't scale with the card.
describe("Card in a compact board", () => {
  const mountCard = (props: { compact?: boolean; inPlay?: boolean }) => {
    const p = puzzle([node(0, "end", view())], { cards: { Bear: info("Bear") } });
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, card: card(1, "Bear"), inPlay: true, ...props } });
    flushSync();
    const pt = target.querySelector(".mark.pt")?.textContent ?? null;
    unmount(app);
    target.remove();
    return pt;
  };

  it("shows an unmodified creature's P/T only when compact", () => {
    expect(mountCard({})).toBeNull();
    expect(mountCard({ compact: true })).toBe("2/2");
    expect(mountCard({ compact: true, inPlay: false })).toBeNull();
  });

  it("keeps a named px floor for its badges", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/--mark-text:\s*var\(--text-badge\)/);
    expect(style).toMatch(/\.compact\s+\.mark\s*\{[^}]*font-size:\s*var\(--mark-text\)/);
  });
});

// Until the image loads, a named frame in the text face's look shows in its place. Frame and image share one grid
// cell, so DOM order decides the painting and a loaded image covers the frame; a positioned frame would paint over the
// art and its artist line for good (a Scryfall rule).
describe("Card loading frame", () => {
  const render = (c: ReturnType<typeof card>, cards: Puzzle["cards"] = { Bear: info("Bear") }) => {
    const p = puzzle([node(0, "end", view())], { cards });
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, card: c } });
    flushSync();
    const out = { frame: target.querySelector(".face .loading"), img: target.querySelector(".face img:not(.back)"), after: target.querySelector(".face .loading + img") };
    return Object.assign(out, { done: () => (unmount(app), target.remove()) });
  };
  const rule = (sel: string) => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1].replace(/\/\*[\s\S]*?\*\//g, "");
    return [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, s]) => s.split(",").some((x) => x.trim() === sel)).map(([, , body]) => body).join(";");
  };

  it("an image card shows its name under the image until it loads", () => {
    const r = render(card(1, "Bear"));
    expect(r.frame!.textContent).toContain("Bear");
    expect(r.frame!.getAttribute("aria-hidden")).toBe("true");
    expect(r.after).toBe(r.img);
    r.done();
    expect(rule(".loading")).not.toMatch(/position\s*:\s*absolute/);
    expect(rule(".loading")).toMatch(/grid-area:\s*1\s*\/\s*1/);
    expect(rule(".face img")).toMatch(/grid-area:\s*1\s*\/\s*1/);
  });

  it("the face's grid is fixed to its box, so an image can't push the artist line out", () => {
    expect(rule(".face")).toMatch(/grid-template:\s*minmax\(0,\s*1fr\)\s*\/\s*minmax\(0,\s*1fr\)/);
  });

  it("a creature's loading frame shows its P/T", () => {
    const creature = render(card(1, "Bear"));
    expect(creature.frame!.textContent).toContain("2/2");
    creature.done();
    const plain = render(land(2), { Mountain: info("Mountain", "", "") });
    expect(plain.frame!.textContent).not.toMatch(/\d\/\d/);
    plain.done();
  });

  it("a text-only card has no loading frame", () => {
    const r = render(card(1, "Bear"), {});
    expect(r.frame).toBeNull();
    r.done();
  });

  it("a hidden card has no loading frame", () => {
    const r = render({ id: 3, hidden: true } as never);
    expect(r.frame).toBeNull();
    r.done();
  });
});

// A Room's color is given, never graded: the view shows it once the Room is in play (lower case, as Forge writes it), and the
// pipeline's color_given says whether the record showed it, and which Rooms were played on the puzzle turn, where the solver is
// given the color instead of choosing (docs/puzzle-format.md, color_given).
describe("Card's chosen color", () => {
  // `atStart`: the Room is already on the battlefield of the root view (a Room played on the puzzle turn is not).
  const marks = (o: { given?: Puzzle["color_given"]; seen?: string[]; atStart?: boolean; inPlay?: boolean }) => {
    const room = card(7, "Room", { chosen_colors: o.seen });
    const root = view({ expert: { battlefield: o.atStart ? [room] : [] } });
    const p = puzzle([node(0, "end", root)], { cards: { Room: info("Room") }, color_given: o.given });
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, card: room, inPlay: o.inPlay ?? true } });
    flushSync();
    const out = [...target.querySelectorAll(".mark")].map((m) => m.textContent);
    unmount(app);
    target.remove();
    return out;
  };

  it("shows the color the view holds, capitalized, on a Room already in play", () => {
    expect(marks({ seen: ["white"], atStart: true })).toEqual(["Chosen color: White"]);
  });

  it("shows a recorded and a guessed color of a Room in play at the start", () => {
    expect(marks({ seen: ["green"], atStart: true, given: [{ card: 7, color: "Green", recorded: true }] })).toEqual(["Chosen color: Green"]);
    expect(marks({ seen: ["black"], atStart: true, given: [{ card: 7, color: "Black", recorded: false }] })).toEqual(["Chosen color: Black (not recorded)"]);
  });

  it("says a Room played this turn had its color set for the solver, not graded", () => {
    expect(marks({ seen: ["green"], given: [{ card: 7, color: "Green", recorded: false }] })).toEqual(["Color set for you: Green (not graded)"]);
    expect(marks({ given: [{ card: 7, color: "Green", recorded: false }] })).toEqual(["Color set for you: Green (not graded)"]);
    // Files written before the pipeline capitalized `color_given` hold "green".
    expect(marks({ given: [{ card: 7, color: "green", recorded: false }] })).toEqual(["Color set for you: Green (not graded)"]);
  });

  it("shows nothing for another card, no color, or a card not in play", () => {
    expect(marks({ given: [{ card: 8, color: "Black", recorded: true }] })).toEqual([]);
    expect(marks({})).toEqual([]);
    expect(marks({ seen: ["white"], given: [{ card: 7, color: "Green", recorded: true }], inPlay: false })).toEqual([]);
  });
});

// A prepared creature carries its spell: the view says so with `prepared`. A prepare card is printed as one card, so its
// `cards` entry has both names and one image (like an Adventure), which shows the creature and its spell together.
describe("Card prepared", () => {
  const prep = { ...info("Tst Prepper"), names: ["Tst Prepper", "Tst Suture"] };
  const show = (extra: Parameters<typeof card>[2], onhover?: (large: string | null) => void) => {
    const p = puzzle([node(0, "end", view())], { cards: { "Tst Prepper": prep } });
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, card: card(7, "Tst Prepper", extra), inPlay: true, onhover } });
    flushSync();
    return { target, done: () => (unmount(app), target.remove()) };
  };

  it("tags a prepared creature", () => {
    const r = show({ prepared: true });
    expect([...r.target.querySelectorAll(".mark")].map((m) => m.textContent)).toContain("Prepared");
    r.done();
  });

  it("tags nothing on a creature that is not prepared", () => {
    const r = show({});
    expect(r.target.textContent).not.toContain("Prepared");
    r.done();
  });

  it("hovers the host's own card for its spell, with no P/T", () => {
    const seen: (string | null)[] = [];
    const two = (n: string) => ({ ...info(n), names: [n, "Tst Suture"] });
    const p = puzzle([node(0, "end", view())], { cards: { "Tst Prepper": two("Tst Prepper"), "Tst Suture": two("Tst Prepper"), "Tst Other": two("Tst Other") } });
    const target = document.body.appendChild(document.createElement("div"));
    const app = mount(Card, { target, props: { puzzle: p, card: card(7, "Tst Suture", { power: 0, toughness: 0 }), via: "Tst Other", onhover: (l: string | null) => seen.push(l) } });
    flushSync();
    target.querySelector(".card")!.dispatchEvent(new MouseEvent("mouseenter"));
    expect(seen).toEqual(["https://cards.scryfall.io/large/front/Tst Other.jpg"]);
    unmount(app);
    target.remove();
  });

  it("hovering a prepared creature shows the whole printed card, spell included", () => {
    const seen: (string | null)[] = [];
    const r = show({ prepared: true }, (l) => seen.push(l));
    r.target.querySelector(".card")!.dispatchEvent(new MouseEvent("mouseenter"));
    expect(seen).toEqual(["https://cards.scryfall.io/large/front/Tst Prepper.jpg"]);
    r.done();
  });

});
