import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { card, info, land, manaPuzzle, node, puzzle, view } from "../test/fixture";
import type { Puzzle } from "../lib/puzzle";
import { button, cardEl, cleanup, click, render, target } from "../test/board";

afterEach(cleanup);

describe("Board mana", () => {
  const tapped = (id: number) => cardEl(id).classList.contains("tapped");
  const hover = (id: number) => {
    cardEl(id).dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
  };

  it("a click on an untapped land taps it into the pool, under the life total; a second click untaps it", () => {
    render([], manaPuzzle);
    click(cardEl(5).querySelector("button"));
    expect(tapped(5)).toBe(true);
    expect(target.querySelector(".expert .pool")!.textContent).toContain("{B/R}");
    click(cardEl(5).querySelector("button"));
    expect(tapped(5)).toBe(false);
    expect(target.querySelector(".expert .pool")!.textContent).toBe("");
  });

  it("the pool and the notice keep their space by the emblem while empty, so tapping a land moves nothing", () => {
    render([], manaPuzzle);
    for (const slot of [".pool", ".note"]) {
      expect(target.querySelector(`.expert .edge ${slot}`)!.textContent).toBe("");
    }
  });

  it("a land the view shows tapped can't be tapped again", () => {
    render([0, 0, 0], manaPuzzle);
    expect(cardEl(1).querySelector("button")).toBeNull();
  });

  it("taps a pile of identical lands one land at a time, from the top", () => {
    render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    expect(target.querySelectorAll(".expert .pool span").length).toBe(1);
    expect(tapped(2)).toBe(true);
    expect(tapped(1)).toBe(false);
  });

  it("a payment node is never a list: the site takes the payment after the target", () => {
    const r = render([0], manaPuzzle);
    click(cardEl(20).querySelector("button"));
    expect(r.walk.path).toEqual([0, 0, 0, 0]);
    expect(r.walk.auto).toEqual([2, 3]); // the payment, then the lone pass that resolves the spell
  });

  it("a payment node reached by a path shows no list", () => {
    render([0, 0], manaPuzzle);
    expect(target.textContent).not.toContain("Pay with");
    expect(target.querySelector(".choice")).toBeNull();
  });

  it("hovering Shock glows the one Mountain it will tap, and the pile stays whole", () => {
    render([], manaPuzzle);
    const count = () => target.querySelectorAll("[data-card]").length;
    const before = count();
    hover(10);
    expect(count()).toBe(before);
    expect(target.querySelectorAll(".gold").length).toBe(1);
    expect(cardEl(2).classList.contains("gold")).toBe(true);
    expect(target.querySelectorAll(".copy.lit").length).toBe(0);
  });

  it("a pile of three where the cast taps two lights its face and one copy", () => {
    const lands = [1, 2, 3].map((id) => land(id, "Mountain"));
    const hand = [card(10, "Twin", { power: 0, toughness: 0 })];
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand, battlefield: lands } }), [[0, { action: "cast", card: 10, face: "Twin" }, 1]]),
        node(1, "priority", view({ expert: { battlefield: [land(1, "Mountain", { tapped: true }), land(2, "Mountain", { tapped: true }), lands[2]] } })),
      ],
      { cards: { Mountain: { ...info("Mountain"), land: true, mana: ["{T}: Add {R}."] }, Twin: { ...info("Twin"), costs: ["{R}{R}"] } } },
    );
    render([], p);
    const badge = () => target.querySelector(".count")!;
    expect(badge().textContent).toBe("x3");
    hover(10);
    expect(target.querySelectorAll(".gold").length).toBe(1);
    expect(target.querySelectorAll(".copy.lit").length).toBe(1);
    expect(badge().textContent).toBe("2 of 3");
    expect(badge().classList.contains("glowing")).toBe(true);
    cardEl(10).dispatchEvent(new MouseEvent("mouseleave"));
    flushSync();
    expect(badge().textContent).toBe("x3");
  });

  it("a hover never resizes the board", () => {
    render([], manaPuzzle);
    const fit = () => target.querySelector<HTMLElement>(".main")!.getAttribute("style");
    const before = fit();
    hover(10);
    expect(fit()).toBe(before);
  });

  it("the preview closes when a drag starts and does not open during one", () => {
    render([], manaPuzzle);
    hover(10);
    expect(target.querySelector(".preview")).not.toBeNull();
    cardEl(10).querySelector("button")!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    flushSync();
    expect(target.querySelector(".preview")).toBeNull();
    hover(11);
    expect(target.querySelector(".preview")).toBeNull();
  });

  it("the preview opens in the rail's middle, between the piles, wherever the hovered card is", () => {
    render([], manaPuzzle);
    hover(10);
    const preview = target.querySelector(".preview")!;
    expect(preview.closest(".rail .middle")).not.toBeNull();
  });

  it("sizes cards from the board's measured width, not a container query", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    render([], manaPuzzle);
    expect(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--width")).toBe("1000px");
    width.mockRestore();
  });

  it("with a land already tapped, the preview glows only what is still to tap", () => {
    render([], manaPuzzle);
    click(cardEl(5).querySelector("button"));
    hover(10);
    expect(target.querySelectorAll(".gold").length).toBe(0);
  });

  it("a hover on a card with nothing to cast glows nothing", () => {
    render([], manaPuzzle);
    hover(3);
    expect(target.querySelectorAll(".gold").length).toBe(0);
  });

  it("an over-tapped pool outlines Shock red with a tooltip, and a click does nothing", () => {
    const r = render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    click(cardEl(1).querySelector("button"));
    expect(cardEl(10).classList.contains("bad")).toBe(true);
    expect(cardEl(10).querySelector("button")!.title).toBe("Your tapped mana can't pay for this. Click a tapped land to untap it.");
    click(cardEl(10).querySelector("button"));
    expect(r.walk.path).toEqual([]);
  });

  it("a pool the spells can use outlines nothing", () => {
    render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    expect(target.querySelectorAll(".bad").length).toBe(0);
  });

  // A mana creature: the Elf (sick or not) taps for {G}; its other ability is an activate option.
  const elves = (sick: boolean, activate: boolean): Puzzle =>
    puzzle(
      [
        node(0, "priority", view({ expert: { battlefield: [card(31, "Elf", { sick })] } }), activate ? [[0, { action: "activate", card: 31, ability: "{1}: Draw" }, 1]] : []),
        node(1, "priority", view()),
      ],
      { cards: { Elf: { ...info("Elf", "1", "1"), mana: ["{T}: Add {G}."] } } },
    );

  it("a permanent with its own activate option opens a menu with Tap for mana beside it", () => {
    const r = render([], elves(false, true));
    click(cardEl(31).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Tap for mana"));
    expect(tapped(31)).toBe(true);
    expect(target.querySelector(".menu")).toBeNull();
  });

  it("a summoning-sick creature can't be tapped for mana", () => {
    render([], elves(true, false));
    expect(cardEl(31).querySelector("button")).toBeNull();
  });

  it("Undo after a cast paid from the pool finds the lands untapped", () => {
    const r = render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    expect(target.querySelectorAll(".expert .back .tapped").length).toBe(1);
    click(cardEl(12).querySelector("button"));
    expect(r.walk.path).not.toEqual([]);
    click(button("Undo"));
    expect(r.walk.path).toEqual([]);
    // The pool was spent by the cast, so Undo must not tap the lands back into it.
    expect(target.querySelectorAll(".expert .back .tapped").length).toBe(0);
    expect(target.querySelector(".expert .pool")!.textContent).toBe("");
  });

  // Mountain 2 is the top of the Mountains' pile; option 0 names Mountain 1, which it stands in for.
  it.each([[2, 0], [3, 1]])("tapping land %i then casting Cub records payment option %i as the auto step", (land, index) => {
    const r = render([], manaPuzzle);
    click(cardEl(land).querySelector("button"));
    click(cardEl(12).querySelector("button"));
    expect(r.walk.path).toEqual([2, index, 0]);
    expect(r.walk.auto).toEqual([1, 2]); // the payment, then the lone pass that resolves the spell
  });
});
