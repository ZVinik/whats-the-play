import "./resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { flushSync, mount, unmount } from "svelte";
import type { ComponentProps } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type { Frame } from "../lib/play";
import type { Puzzle, View } from "../lib/puzzle";
import { choose, start, type Walk } from "../lib/walk";
import Board from "../components/Board.svelte";
import { fixture } from "./fixture";

export let target: HTMLElement;
export let app: object;

// The one place that sets target and app: an importer can't assign an imported `let`.
export function mountBoard(props: ComponentProps<typeof Board>) {
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Board, { target, props });
  flushSync(); // bind:this (the table a menu is placed against) is set by an effect
}

export function cleanup() {
  unmount(app);
  target.remove();
}

// The Board owns the walk through a bound prop; the getter/setter pair lets a test read what the Board did to it.
// A reactive map holds it, as a parent's $state would, so the board redraws when the walk moves.
export function render(path: number[] = [], puzzle: Puzzle = fixture, onlock: () => void = () => {}) {
  const held = new SvelteMap([["walk", path.reduce(choose, start(puzzle))]]);
  mountBoard({
    get walk() {
      return held.get("walk")!;
    },
    set walk(w: Walk) {
      held.set("walk", w);
    },
    onlock,
  });
  return { get walk() { return held.get("walk")!; }, set walk(w: Walk) { held.set("walk", w); flushSync(); } };
}
export const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
export const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
export const cardEl = (id: number) => target.querySelector(`[data-card="${id}"]`)!;

export type Show = { frame: Frame; animate: boolean };
export const framed = (v: View, animate = false): Show => ({ frame: { view: v, edge: 0, final: true }, animate });

// Mounted as Reveal will: the walk stays the one the page holds, and `show` moves under a live Board.
export function display(shown: Show, p: Puzzle = fixture, extra: { compact?: boolean; onpreview?: (src: string | null) => void; differs?: string[] } = {}) {
  const held = new SvelteMap<string, unknown>([["walk", start(p)], ["show", shown]]);
  mountBoard({
    get walk() { return held.get("walk") as Walk; },
    set walk(w: Walk) { held.set("walk", w); },
    get show() { return held.get("show") as Show; },
    onlock: () => {},
    ...extra,
  });
  return { get walk() { return held.get("walk") as Walk; }, set show(s: Show) { held.set("show", s); flushSync(); } };
}

// A split Reveal board has no rail: its lane holds the opponent's piles as buttons, the stack, then yours.
export const compactBoard = (v: View, extra: { onpreview?: (src: string | null) => void; differs?: string[] } = {}) => display(framed(v), fixture, { compact: true, ...extra });
