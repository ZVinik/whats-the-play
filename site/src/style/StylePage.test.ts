import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import app from "../app.css?raw";
import tokens from "../tokens.css?raw";
import StylePage from "./StylePage.svelte";

let page: HTMLElement;
let handle: object;
afterEach(() => {
  unmount(handle);
  page.remove();
});
const render = () => {
  page = document.body.appendChild(document.createElement("div"));
  handle = mount(StylePage, { target: page });
  flushSync();
  return page;
};

// The page is the reference for the design system, so a token or piece added without a sample on it fails here.
describe("StylePage", () => {
  it("lists every token declared in tokens.css", () => {
    const shown = new Set([...render().querySelectorAll(".token-name")].map((e) => e.textContent));
    const names = [...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((n) => !shown.has(n))).toEqual([]);
  });

  it("shows an element for every piece selector in app.css", () => {
    const root = render();
    // Only selector text: drop comments, then each rule's body, and skip @-rules (the font's url(...woff2)).
    const css = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\s*\{[^}]*\}/g, "").replace(/@[^{;]*\{/g, "");
    const selectors = [...css.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap((m) => m[1].split(","));
    const missing = selectors
      .map((s) => s.trim().replace(/:(hover|focus-visible|active|disabled)|:not\([^)]*\)|::(before|after)/g, ""))
      .filter((s) => s.includes("."))
      .filter((s) => !root.querySelector(s));
    expect(selectors.length).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });

  // Each state's prop must reach Card's markup; counting samples would pass with every prop dropped.
  it("renders each card state's marker", () => {
    const root = render();
    const sample = (label: string) => [...root.querySelectorAll(".card-sample")].find((f) => f.querySelector("figcaption")!.textContent === label)!;
    const card = (label: string) => sample(label).querySelector(".card")!;
    expect(["playable", "selected", "tgt", "dim", "bad", "gold", "compact"].filter((s) => card("rest").classList.contains(s))).toEqual([]);
    for (const state of ["playable", "selected", "tgt", "dim", "bad", "gold", "compact"]) {
      expect(card(state).classList.contains(state), state).toBe(true);
    }
    expect(sample("gold").querySelector(".count.glowing")!.textContent).toBe("1 of 3");
    expect(sample("chosen, count").querySelector(".count.picked")!.textContent).toBe("2 picked");
    expect(sample("chosen, count").querySelector(".count:not(.picked)")!.textContent).toBe("x3");
  });

  it("shows a card in each of its states, and a link back to the list", () => {
    const root = render();
    expect(root.querySelectorAll(".card-sample").length).toBeGreaterThanOrEqual(9);
    expect(root.querySelector('a[href="/"]')).not.toBeNull();
  });
});
