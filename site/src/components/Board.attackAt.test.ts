import "../test/resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { choose, start, type Walk } from "../lib/walk";
import type { Label, Puzzle } from "../lib/puzzle";
import { attackPuzzle, walker } from "../test/attackAt";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import Board from "./Board.svelte";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

function render(path: number[], pz: Puzzle) {
  const held = new SvelteMap([["walk", path.reduce(choose, start(pz))]]);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Board, {
    target,
    props: {
      get walk() {
        return held.get("walk")!;
      },
      set walk(w: Walk) {
        held.set("walk", w);
      },
      onlock: () => {},
    },
  });
  flushSync();
  return { get walk() { return held.get("walk")!; } };
}

const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const cardButton = (id: number) => target.querySelector(`[data-card="${id}"] button`);
const chips = (id: number) => [...target.querySelectorAll(`[data-aim="${id}"] button`)].map((b) => b.textContent?.trim());

const BEAR = card(1, "Bear");
const GIANT = card(2, "Giant");
const options: [number, Label][] = [
  [0, { attackers: [] }],
  [1, { attackers: [1] }],
  [2, { attackers: [1], at: { 1: 10 } }],
  [3, { attackers: [2] }],
  [4, { attackers: [2], at: { 2: 10 } }],
  [5, { attackers: [1, 2] }],
  [6, { attackers: [1, 2], at: { 1: 10 } }],
  [7, { attackers: [1, 2], at: { 2: 10 } }],
  [8, { attackers: [1, 2], at: { 1: 10, 2: 10 } }],
];
const pz = () => attackPuzzle([BEAR, GIANT], [walker(10, 3)], options, 0);

describe("the attack target picker", () => {
  it("shows a chip on every creature that can attack, selected or not, defaulting to the opponent", () => {
    render([], pz());
    expect(chips(1)).toEqual(["→ Opponent", "→ Jace (3)"]);
    expect(chips(2)).toEqual(["→ Opponent", "→ Jace (3)"]);
    expect(target.querySelector('[data-aim="1"] [aria-pressed="true"]')!.textContent).toBe("→ Opponent");
    click(cardButton(1));
    click(cardButton(1));
    expect(chips(1)).toHaveLength(2);
  });

  it("gives each chip button a name that says who attacks whom", () => {
    render([], pz());
    expect([...target.querySelectorAll('[data-aim="1"] button')].map((b) => b.getAttribute("aria-label"))).toEqual(["Bear attacks the opponent", "Bear attacks Jace (3)"]);
  });

  it("choosing Jace on an unselected creature selects it as an attacker", () => {
    const r = render([], pz());
    click(target.querySelector('[data-aim="2"] button:nth-child(2)'));
    click(button("Attack"));
    expect(r.walk.path).toEqual([4]);
  });

  it("a chip is not shown on a creature no option names", () => {
    const sick = attackPuzzle([BEAR, card(3, "Elk", { sick: true })], [walker(10, 3)], options.slice(0, 3), 0);
    render([], sick);
    expect(target.querySelector('[data-aim="3"]')).toBeNull();
    expect(chips(1)).toHaveLength(2);
  });

  it("a defender picked for an attacker that was deselected doesn't leak into the next attack", () => {
    const r = render([], pz());
    click(cardButton(1));
    click(target.querySelector('[data-aim="1"] button:nth-child(2)'));
    click(cardButton(1)); // deselect: back to the opponent
    click(cardButton(2));
    click(button("Attack"));
    expect(r.walk.path).toEqual([3]);
  });

  it("a click on a chip sets the defender and Attack takes the option with that map", () => {
    const r = render([], pz());
    click(cardButton(1));
    click(cardButton(2));
    click(target.querySelector('[data-aim="2"] button:nth-child(2)'));
    expect(target.querySelector('[data-aim="2"] [aria-pressed="true"]')!.textContent).toBe("→ Jace (3)");
    expect(target.querySelector('[data-aim="1"] [aria-pressed="true"]')!.textContent).toBe("→ Opponent");
    click(button("Attack"));
    expect(r.walk.path).toEqual([7]);
  });

  it("Attack with every attacker at the opponent takes the option without an at", () => {
    const r = render([], pz());
    click(cardButton(1));
    click(button("Attack"));
    expect(r.walk.path).toEqual([1]);
  });

  it("a deselected attacker starts at the opponent again", () => {
    const r = render([], pz());
    click(cardButton(1));
    click(target.querySelector('[data-aim="1"] button:nth-child(2)'));
    click(cardButton(1));
    click(cardButton(1));
    click(button("Attack"));
    expect(r.walk.path).toEqual([1]);
  });

  it("shows no chip on a board whose attack node offers no planeswalker", () => {
    render([4], fixture);
    click(cardButton(4));
    expect(target.querySelector("[data-aim]")).toBeNull();
    expect(target.textContent).not.toContain("→ Opponent");
  });
});

describe("a declared attacker at a planeswalker", () => {
  it("is marked in its fight column, and an attacker at the player is not", async () => {
    vi.useFakeTimers();
    const board = (combat: { attacker: number; blockers: number[]; at?: number }[]) =>
      view({ expert: { battlefield: [BEAR, GIANT] }, opponent: { battlefield: [walker(10, 3)] }, combat });
    const p = puzzle([node(0, "priority", board([]), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 1, ability: "x" }, 1]]), node(1, "end", board([]))], { cards: attackPuzzle([BEAR, GIANT], [walker(10, 3)], [], 0).cards });
    p.nodes[0].options[0].steps = [{ kind: "attackers", diff: { combat: [{ attacker: 1, blockers: [], at: 10 }, { attacker: 2, blockers: [] }] } }];
    render([], p);
    click([...target.querySelectorAll(".go-btn")].at(-1)!);
    flushSync();
    await vi.advanceTimersByTimeAsync(0);
    flushSync();
    expect([...target.querySelectorAll("[data-at]")].map((e) => [e.closest(".host")?.querySelector("[data-card]")?.getAttribute("data-card"), e.textContent?.trim()])).toEqual([["1", "→ Jace (3)"]]);
    vi.useRealTimers();
  });
});
