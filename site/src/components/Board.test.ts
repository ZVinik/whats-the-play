import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { choose, start, type Walk } from "../lib/walk";
import { card, fixture, info, land, node, puzzle, view } from "../test/fixture";
import type { Puzzle } from "../lib/puzzle";
import Board from "./Board.svelte";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

// The Board owns the walk through a bound prop; the getter/setter pair lets a test read what the Board did to it.
function render(path: number[] = [], puzzle: Puzzle = fixture) {
  let walk: Walk = path.reduce(choose, start(puzzle));
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Board, {
    target,
    props: {
      get walk() {
        return walk;
      },
      set walk(w: Walk) {
        walk = w;
      },
      onlock: () => {},
    },
  });
  return { get walk() { return walk; } };
}

const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const cardEl = (id: number) => target.querySelector(`[data-card="${id}"]`)!;

describe("Board", () => {
  it("shows a card with an image from Scryfall", () => {
    render();
    const img = cardEl(3).querySelector("img")!;
    expect(img.src.startsWith("https://cards.scryfall.io/")).toBe(true);
  });

  it("shows a text card with rules text for a token missing from cards", () => {
    const { Soldier, ...cards } = fixture.cards;
    // Node 17: the Adventure creature's trigger has resolved and the Soldier (60) is on the battlefield.
    render([0, 2, 0, 0, 0, 0, 0], { ...fixture, cards });
    const soldier = cardEl(60);
    expect(soldier.querySelector("img")).toBeNull();
    expect(soldier.textContent).toContain("Soldier");
    expect(soldier.textContent).toContain("1/1");
  });

  it("draws the opponent's hidden hand as two face-down boxes with no text and no image", () => {
    render();
    for (const id of [21, 22]) {
      expect(cardEl(id).textContent?.trim()).toBe("");
      expect(cardEl(id).querySelector("img")).toBeNull();
      expect(cardEl(id).classList.contains("hidden")).toBe(true);
    }
  });

  it("lists the exiled Adventure card and a click on it casts it", () => {
    const r = render();
    click(target.querySelector('[aria-label="Your exile"]'));
    click(cardEl(9).querySelector("button"));
    expect(r.walk.path).toEqual([2]);
  });

  it("rotates the tapped opponent creature and marks the summoning-sick one", () => {
    render();
    expect(cardEl(23).classList.contains("tapped")).toBe(true);
    expect(cardEl(20).classList.contains("tapped")).toBe(false);
    expect(cardEl(7).textContent).toContain("summoning sick");
    expect(cardEl(4).textContent).not.toContain("summoning sick");
  });

  it("shows Shock on the stack and offers to resolve it", () => {
    render([0, 2]);
    expect(target.querySelector(".stack")!.textContent).toContain("Shock");
    expect(button("Resolve Shock")).not.toBeNull();
  });

  it("says the opponent can't respond", () => {
    render();
    expect(target.textContent).toContain(
      "The opponent can't cast spells or activate abilities this turn. Their only choices are blocks and choices your cards or theirs ask them to make.",
    );
  });

  it("offers a choice node's options as buttons under its prompt", () => {
    const r = render([0]);
    expect(target.textContent).toContain("Choose targets");
    click(button("Target the opponent's Grizzly Bears (2/3)"));
    expect(r.walk.path).toEqual([0, 2]);
  });

  it("the phase button takes the pass option", () => {
    const r = render([0, 2]);
    click(button("Resolve Shock"));
    expect(r.walk.path).toEqual([0, 2, 0]);
  });

  it("on an attackers node, Attack waits for a selection that matches an option", () => {
    const r = render([4]);
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(8).querySelector("button"));
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(8).querySelector("button"));
    click(cardEl(4).querySelector("button"));
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(false);
    click(button("Attack"));
    expect(r.walk.path).toEqual([4, 1]);
  });

  it("undo from after the attack asks first; declining changes nothing, confirming flags blocks", () => {
    const r = render([1, 0, 2, 0, 0, 0, 0, 0, 0, 2]);
    click(button("Undo"));
    expect(target.textContent).toContain("You've seen the blocks. Going back will flag this attempt.");
    click(button("Cancel"));
    expect(r.walk.path.length).toBe(10);
    expect(r.walk.explored.size).toBe(0);
    click(button("Undo"));
    click(button("Go back"));
    expect(r.walk.path.length).toBe(9);
    expect([...r.walk.explored]).toEqual(["blocks"]);
    expect(target.textContent).not.toContain("Going back will flag");
  });

  it("undo within the main phase needs no confirmation", () => {
    const r = render([1]);
    click(button("Undo"));
    expect(r.walk.path).toEqual([]);
  });

  it("lists what happened under the board", () => {
    render([1]);
    expect(target.querySelector(".log")!.textContent).toContain("Mountain");
  });

  // Per-test puzzles: the shared fixture has no blockers with attachments, animated lands or marked lands.
  const small = (state: Parameters<typeof view>[0], options: Parameters<typeof node>[3] = []) =>
    puzzle([node(0, "priority", view(state), options), node(1, "priority", view(state))], {
      cards: { Mountain: { ...info("Mountain"), land: true }, "Grizzly Bears": info("Grizzly Bears"), Aura: info("Aura") },
    });

  it("draws and lets you click an Aura on a blocker", () => {
    const p = small(
      {
        expert: { battlefield: [card(4, "Grizzly Bears")] },
        opponent: { battlefield: [card(20, "Grizzly Bears"), card(70, "Aura", { power: 0, toughness: 0, attached_to: 20 })] },
        combat: [{ attacker: 4, blockers: [20] }],
      },
      [[0, { action: "activate", card: 70, ability: "x" }, 1]],
    );
    const r = render([], p);
    expect(target.querySelectorAll('[data-card="70"]').length).toBe(1);
    expect(cardEl(70).closest(".blocker")).not.toBeNull();
    click(cardEl(70).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("draws an animated land in combat with its fight, once", () => {
    const creature = (id: number) => card(id, "Mountain", { power: 2, toughness: 2 });
    render([], small({
      expert: { battlefield: [creature(11)] },
      opponent: { battlefield: [creature(22)] },
      combat: [{ attacker: 11, blockers: [22] }],
    }));
    expect(cardEl(11).closest(".unit")!.classList.contains("forward")).toBe(true);
    expect(target.querySelectorAll('[data-card="22"]').length).toBe(1);
    expect(cardEl(22).closest(".blocker")).not.toBeNull();
  });

  it("shows a land with no P/T or sickness, and it is no attacker", () => {
    // No CardInfo, so the card is drawn as text, which is where a 0/0 would show.
    const p = puzzle([node(0, "attackers", view({ expert: { battlefield: [land(1, "Forest", { sick: true })] } }), [[0, { attackers: [] }, 1]]), node(1, "priority", view())]);
    render([], p);
    expect(cardEl(1).textContent).not.toContain("0/0");
    expect(cardEl(1).textContent).not.toContain("summoning sick");
    expect(cardEl(1).querySelector("button")).toBeNull();
  });

  it("piles only identical lands: a land with a counter stands alone", () => {
    render([], small({ expert: { battlefield: [land(1), land(2), land(3, "Mountain", { counters: { charge: 1 } })] } }));
    expect(target.querySelectorAll(".expert .lands [data-card]").length).toBe(2);
    expect(cardEl(3).textContent).toContain("charge counter");
  });
});
