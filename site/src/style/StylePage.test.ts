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

  it("shows a card in each of its states, and a link back to the list", () => {
    const root = render();
    expect(root.querySelectorAll(".card-sample").length).toBeGreaterThanOrEqual(9);
    expect(root.querySelector('a[href="/"]')).not.toBeNull();
  });
});
