import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { card, info, node, puzzle, view } from "../test/fixture";
import { settle } from "../lib/motion";
import Card from "./Card.svelte";
import source from "./Card.svelte?raw";

describe("Card styles", () => {
  // A filter on an element also filters its own box-shadow, and the playable, target and gold edges are box-shadows on
  // .face (gold's ring on .copy). A tapped card's dim on those boxes hid the blue edge of a tapped creature with an
  // ability (HOB-023's Desolation Prowler attacking), so the dim goes on what is inside them.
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
    expect(style).toMatch(/--mark-text:\s*11px/);
    expect(style).toMatch(/\.compact\s+\.mark\s*\{[^}]*font-size:\s*var\(--mark-text\)/);
  });
});
