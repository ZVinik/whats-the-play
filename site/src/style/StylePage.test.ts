import "../test/resize"; // before the sizing panel mounts: bind:clientWidth needs ResizeObserver
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../app.css?raw";
import { tokenLines } from "../lib/tokens";
import tokens from "../tokens.css?raw";
import StylePage from "./StylePage.svelte";

let page: HTMLElement;
let handle: object;
// Every mount includes the sizing panel, which fetches the puzzle list.
beforeEach(() => {
  vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => [{ id: "TST-001" }] }));
});
afterEach(() => {
  unmount(handle);
  page.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const render = async () => {
  page = document.body.appendChild(document.createElement("div"));
  handle = mount(StylePage, { target: page });
  await vi.waitFor(() => expect(page.querySelector("iframe, .sizing-error")).not.toBeNull());
  flushSync();
  return page;
};

// The page is the reference for the design system, so a token or piece added without a sample on it fails here.
describe("StylePage", () => {
  it("lists every token declared in tokens.css", async () => {
    const shown = new Set([...(await render()).querySelectorAll(".token-name")].map((e) => e.textContent));
    const names = [...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((n) => !shown.has(n))).toEqual([]);
  });

  it("shows the base palette as one row of swatches", async () => {
    const row = (await render()).querySelectorAll(".palette-row");
    const base = tokenLines(tokens).filter((t) => t.group === "Base palette").map((t) => t.name);
    expect(base.length).toBeGreaterThan(20);
    expect(row.length).toBe(1);
    expect([...row[0].querySelectorAll(".swatch + .token-name")].map((e) => e.textContent)).toEqual(base);
  });

  it("shows an element for every piece selector in app.css", async () => {
    const root = await render();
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
  it("renders each card state's marker", async () => {
    const root = await render();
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

  it("shows a card in each of its states, and a link back to the list", async () => {
    const root = await render();
    expect(root.querySelectorAll(".card-sample").length).toBeGreaterThanOrEqual(9);
    expect(root.querySelector('a[href="/"]')).not.toBeNull();
  });

  // Same list as scripts/visual/baseline.mjs.
  const SIZES = [[2000, 1064], [1600, 1000], [1280, 720], [1000, 900], [2560, 1440]];
  const frames = (root: HTMLElement) => [...root.querySelectorAll<HTMLIFrameElement>(".sizing iframe")];

  it("sizing panel shows the first puzzle at the check sizes", async () => {
    const got = frames(await render()).map((f) => [f.getAttribute("src")!.endsWith("#/p/TST-001"), +f.getAttribute("width")!, +f.getAttribute("height")!]);
    expect(got).toEqual(SIZES.map(([w, h]) => [true, w, h]));
  });

  it("a sizing frame reads loading until it loads", async () => {
    // Drop the frames' load listeners so "never loaded" is set here, not left to jsdom's habit of not loading iframes.
    vi.spyOn(HTMLIFrameElement.prototype, "addEventListener").mockImplementation(() => {});
    const root = await render();
    // A load that reaches the page would change the captions, so this fails if the stub above stops holding the listeners back.
    frames(root).forEach((f) => f.dispatchEvent(new Event("load")));
    flushSync();
    const caps = [...root.querySelectorAll(".sizing figcaption")].map((c) => c.textContent);
    SIZES.forEach(([w, h], i) => expect(caps[i]).toContain(`${w}×${h} · loading`));
  });

  it("a frame with no board reads couldn't measure", async () => {
    const root = await render();
    frames(root)[0].dispatchEvent(new Event("load"));
    flushSync();
    expect(root.querySelector(".sizing figcaption")!.textContent).toContain("2000×1064 · couldn't measure");
  });

  it("reads the card widths when the frame has a board", async () => {
    const root = await render();
    const f = frames(root)[1];
    const html = '<div class="arena"><div class="table"><div class="side"><div class="face"></div></div></div></div>';
    Object.defineProperty(f, "contentDocument", { value: new DOMParser().parseFromString(html, "text/html") });
    f.dispatchEvent(new Event("load"));
    flushSync();
    expect(root.querySelectorAll(".sizing figcaption")[1].textContent).toContain("1600×1000 · battlefield 0px · hand none");
  });

  it("reports a tapped card's unrotated width, not its rotated bounding box", async () => {
    const root = await render();
    const f = frames(root)[1];
    const html = '<div class="arena"><div class="table"><div class="side"><div class="face"></div></div></div></div>';
    const doc = new DOMParser().parseFromString(html, "text/html");
    const face = doc.querySelector(".face")!;
    Object.defineProperty(face, "offsetWidth", { value: 112 });
    face.getBoundingClientRect = () => ({ width: 156 }) as DOMRect;
    Object.defineProperty(f, "contentDocument", { value: doc });
    f.dispatchEvent(new Event("load"));
    flushSync();
    expect(root.querySelectorAll(".sizing figcaption")[1].textContent).toContain("battlefield 112px");
  });

  it("says so when the puzzle list can't be fetched", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    const root = await render();
    expect(root.querySelector(".sizing-error")!.textContent).toBe("Couldn't load the puzzle list");
    expect(frames(root)).toEqual([]);
  });

  it("--card-max is drawn as a card", async () => {
    const sample = [...(await render()).querySelectorAll("li")].find((li) => li.querySelector(".token-name")?.textContent === "--card-max")!;
    expect(sample.querySelector(".card")).not.toBeNull();
    expect(sample.textContent).toMatch(/--card-max: \S/);
    // The card's width comes from --w, so the sample only shows --card-max if it is passed in.
    expect(sample.querySelector<HTMLElement>(".frame")!.style.getPropertyValue("--w")).toBe("var(--card-max)");
  });

  it("--topbar is drawn as a bar of its size, not a colour swatch", async () => {
    const sample = [...(await render()).querySelectorAll("li")].find((li) => li.querySelector(".token-name")?.textContent === "--topbar")!;
    expect(sample.querySelector(".size")).not.toBeNull();
    expect(sample.querySelector(".swatch")).toBeNull();
  });

  it("a percent token shows its number as text, not a bar", async () => {
    const sample = [...(await render()).querySelectorAll("li")].find((li) => li.querySelector(".token-name")?.textContent === "--pile-fill")!;
    expect(sample.querySelector(".size")).toBeNull();
    expect(sample.querySelector(".swatch")).toBeNull();
    expect(sample.textContent).toContain(tokenLines(tokens).find((t) => t.name === "--pile-fill")!.value);
  });

  it("board sizing tokens show as sizes, not colours", async () => {
    const group = tokenLines(tokens).filter((t) => t.group === "Board sizing").map((t) => t.name);
    expect(group.length).toBeGreaterThan(10);
    for (const li of (await render()).querySelectorAll("li")) {
      const name = li.querySelector(".token-name")?.textContent ?? "";
      if (!group.includes(name)) continue;
      expect([...li.querySelectorAll<HTMLElement>("[style]")].filter((e) => e.style.background), name).toEqual([]);
    }
  });
});
