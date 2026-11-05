import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { card, node, puzzle, view } from "../test/fixture";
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
  beforeEach(() => {
    flashes.length = 0;
    Element.prototype.animate = vi.fn(function (this: Element) {
      flashes.push(this);
      return {} as Animation;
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

  it("a card that appears already damaged does not flash", () => {
    show(3).done();
    expect(flashes.length).toBe(0);
  });
});
