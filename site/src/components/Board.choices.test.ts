import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { choose } from "../lib/walk";
import { card, hidden, info, land, node, puzzle, view } from "../test/fixture";
import { button, cardEl, cleanup, click, render, target } from "../test/board";

afterEach(cleanup);

// Per-test puzzles whose first node is a choice (or a priority node) over the given board.
describe("Board choices", () => {
  const kinds = (kind: string, state: Parameters<typeof view>[0], options: Parameters<typeof node>[3]) =>
    puzzle([node(0, kind, view(state), options), node(1, "priority", view(state)), node(2, "priority", view(state))], {
      cards: { Mountain: { ...info("Mountain"), land: true }, "Grizzly Bears": info("Grizzly Bears"), Shock: info("Shock"), Elk: info("Elk") },
    });
  const bearsAB = [card(4, "Grizzly Bears"), card(5, "Grizzly Bears"), card(6, "Elk")];
  const choices = () => target.querySelectorAll(".choices button");
  const drag = (id: number, zone = ".expert .front") => {
    cardEl(id).querySelector("button")!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    target.querySelector(zone)!.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    flushSync();
  };

  it("takes a target by a click on the permanent: no target buttons, and what can't be chosen is dimmed", () => {
    const r = render([0]);
    expect(choices().length).toBe(0);
    expect(cardEl(20).classList.contains("tgt")).toBe(true);
    expect(cardEl(7).classList.contains("dim")).toBe(true);
    expect(cardEl(7).querySelector("button")).toBeNull();
    click(cardEl(20).querySelector("button"));
    expect(r.walk.path).toEqual([0, 2, 0]); // then the pass the site took
  });

  it("takes a player target by the life circle", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: ["opponent"] }, 1], [1, { targets: ["expert"] }, 2]]);
    const r = render([], p);
    expect(target.querySelector(".expert .life")!.classList.contains("tgt")).toBe(true);
    click(target.querySelector(".opponent button.life"));
    expect(r.walk.path).toEqual([0]);
  });

  it("lets Bears B stand for the option that names Bears A", () => {
    const r = render([], kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4] }, 1]]));
    expect(cardEl(6).classList.contains("dim")).toBe(true);
    click(cardEl(5).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("two targets: the picks in click order choose the option, with no menu", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1], [1, { targets: [6, 4] }, 2]]);
    const r = render([], p);
    click(cardEl(6).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    expect((button("Confirm (1 chosen)") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([1]);
    expect(target.querySelector(".menu")).toBeNull();
  });

  it("a click on a picked card removes it", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1]]);
    const r = render([], p);
    click(cardEl(6).querySelector("button"));
    expect(cardEl(6).classList.contains("selected")).toBe(true);
    click(cardEl(6).querySelector("button"));
    expect(cardEl(6).classList.contains("selected")).toBe(false);
    expect(r.walk.path).toEqual([]);
  });

  it("a longer option keeps the shorter one behind Confirm", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4] }, 1], [1, { targets: [4, 6] }, 2]]);
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Confirm (1 chosen)"));
    expect(r.walk.path).toEqual([0]);
  });

  it("a true tie opens a menu of the options' texts", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1], [1, { targets: [4, 6] }, 2]]);
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    click(cardEl(6).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Confirm (2 chosen)"));
    expect(target.querySelectorAll(".menu button").length).toBe(3);
  });

  it("an option naming nothing is a panel button", () => {
    const r = render([], kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [] }, 1], [1, { targets: [4] }, 2]]));
    click(button("Done – no target"));
    expect(r.walk.path).toEqual([0]);
  });

  it("a cost naming nothing reads Choose nothing", () => {
    const r = render([], kinds("cost", { expert: { battlefield: bearsAB } }, [[0, { cards: [] }, 1], [1, { cards: [4] }, 2]]));
    click(button("Choose nothing"));
    expect(r.walk.path).toEqual([0]);
  });

  it("two picks from one pile, which shows how many are picked", () => {
    const p = kinds("cost", { expert: { battlefield: [land(11), land(12), land(13)] } }, [[0, { cards: [11, 12] }, 1]]);
    const r = render([], p);
    // The pile's top is its newest land, 13.
    click(cardEl(13).querySelector("button"));
    expect(cardEl(13).textContent).toContain("1 picked");
    expect(r.walk.path).toEqual([]);
    click(cardEl(13).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("opens a graveyard that holds a target by itself, and a click there takes it", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB, graveyard: [card(30, "Shock", { power: 0, toughness: 0 })] } }, [[0, { targets: [30] }, 1]]);
    const r = render([], p);
    expect(target.querySelector('[aria-label="Your graveyard"]')!.classList.contains("tgt")).toBe(true);
    click(cardEl(30).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("keeps the list for a node that names a hidden card", () => {
    const r = render([], kinds("targets", { opponent: { hand: [hidden(21)] } }, [[0, { targets: [21] }, 1]]));
    expect(choices().length).toBe(1);
    click(button("Target a hidden card"));
    expect(r.walk.path).toEqual([0]);
  });

  it("lights the pile of a castable graveyard card (Flashback) and casts from it", () => {
    const shock = card(30, "Shock", { power: 0, toughness: 0 });
    const p = kinds("priority", { expert: { graveyard: [shock] } }, [[0, { action: "cast", card: 30, face: "Shock" }, 1]]);
    const r = render([], p);
    expect(target.querySelector('[aria-label="Your graveyard"]')!.classList.contains("tgt")).toBe(true);
    expect(target.querySelector('[aria-label="Your exile"]')!.classList.contains("tgt")).toBe(false);
    click(target.querySelector('[aria-label="Your graveyard"]'));
    click(cardEl(30).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("dragging Shock onto the battlefield casts it", () => {
    const r = render();
    drag(3);
    expect(r.walk.path).toEqual([0]);
  });

  it("dragging a land plays it", () => {
    const r = render();
    drag(2, ".opponent .front");
    expect(r.walk.path).toEqual([1]);
  });

  it("a drop never takes an activate", () => {
    const p = kinds("priority", { expert: { hand: [card(31, "Elk")] } }, [[0, { action: "activate", card: 31, ability: "cycle" }, 1]]);
    const r = render([], p);
    drag(31);
    expect(r.walk.path).toEqual([]);
  });

  it("several casts of one dragged card open a menu", () => {
    const two = kinds("priority", { expert: { hand: [card(31, "Elk")] } }, [
      [0, { action: "cast", card: 31, face: "Elk" }, 1],
      [1, { action: "cast", card: 31, face: "Elk Visit" }, 2],
    ]);
    const r = render([], two);
    drag(31);
    expect(r.walk.path).toEqual([]);
    expect(target.querySelectorAll(".menu button").length).toBe(3);
  });
});
