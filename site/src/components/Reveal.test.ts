import "../test/resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import * as motion from "../lib/motion";
import { SPEEDS, type Speed } from "../lib/play";
import { beatOf, LOCKED, MATCHED, MERGED, timeline, UNTIMED } from "../lib/reveal";
import { start, type Walk } from "../lib/walk";
import { fixture } from "../test/fixture";
import Reveal, { FLOOR, GAP, rail } from "./Reveal.svelte";
import source from "./Reveal.svelte?raw";

// Only `snap` is watched: Board calls it for a slide and for nothing else, so a call means a beat animated.
vi.mock("../lib/motion", async (orig) => {
  const m = await orig<typeof import("../lib/motion")>();
  return { ...m, snap: vi.fn(m.snap) };
});

let target: HTMLElement;
let app: { measure: (w: number, floor?: number) => void };
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  unmount(app);
  target.remove();
  vi.useRealTimers();
  vi.mocked(motion.snap).mockClear();
});

const title = createRawSnippet(() => ({ render: () => "<h1>Page title</h1>" }));
function render(path: number[], p = fixture, speed: Speed = "Fast") {
  const walk: Walk = { ...start(p), path };
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Reveal, { target, props: { walk, speed, children: title } }) as unknown as typeof app;
  flushSync();
  return timeline(p, path);
}
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const beat = () => Number(target.querySelector(".reveal")!.getAttribute("data-beat"));
const boards = () => [...target.querySelectorAll(".reveal-board")];
const titles = () => boards().map((b) => b.querySelector("h2")!.textContent);
const heads = () => boards().map((b) => b.querySelector(".board-head")!.textContent!);
const note = () => target.querySelector(".reveal > .note")?.textContent ?? "";
const advance = (ms: number) => {
  vi.advanceTimersByTime(ms);
  flushSync();
};
const chip = (side: "you" | "expert", step: number, path: number[]) => {
  const i = compare(fixture, path).rows.findIndex((r) => r[side]?.step === step);
  return target.querySelectorAll(".decisions .col")[i].querySelector(`.chip.${side}`);
};

describe("Reveal", () => {
  it("shows one board, Both of you, then splits into Your turn and Expert's turn", () => {
    render([1, 1, 0]);
    expect(titles()).toEqual(["Both of you"]);
    click(button("Next"));
    expect(titles()).toEqual(["Your turn", "Expert's turn"]);
    expect(note()).toContain("Only the expert");
  });

  it("plays at the chosen speed and stops at a stop", () => {
    render([1, 1, 0]);
    expect(beat()).toBe(0);
    advance(SPEEDS.Fast);
    expect(beat()).toBe(1);
    expect(button("Play")).not.toBeNull();
    advance(10 * SPEEDS.Fast);
    expect(beat()).toBe(1);
  });

  it("Next and Back jump between stops; Restart goes to the start and plays", () => {
    const t = render([1, 1, 0]);
    const stops = t.beats.flatMap((b, i) => (b.pause === "stop" ? [i] : []));
    click(button("Next"));
    expect(beat()).toBe(stops.find((i) => i > 0));
    click(button("Next"));
    click(button("Back"));
    expect(beat()).toBe(stops.find((i) => i > 0));
    click(button("Back"));
    expect(beat()).toBe(0);
    click(button("Next"));
    click(button("Restart"));
    expect(beat()).toBe(0);
    expect(button("Pause")).not.toBeNull();
    advance(SPEEDS.Fast);
    expect(beat()).toBe(1);
  });

  it("a chip jumps to its decision at once, and Play goes on from there", () => {
    const path = [1, 1, 0];
    const t = render(path);
    click(chip("expert", 5, path));
    const at = beatOf(t, "expert", 5);
    expect(beat()).toBe(at);
    const row = compare(fixture, path).rows.find((r) => r.expert?.step === 5)!;
    expect(note()).toBe(row.note);
    const drawn = [...boards()[1].querySelectorAll("[data-card]")].map((e) => Number(e.getAttribute("data-card")));
    const node9 = t.expert[t.beats[at].expert].view;
    expect(node9.expert.battlefield.length).toBeGreaterThan(0);
    for (const c of node9.expert.battlefield) expect(drawn).toContain(c.id);
    click(button("Play"));
    advance(SPEEDS.Fast);
    expect(beat()).toBe(at + 1);
    expect(note()).not.toBe(row.note);
  });

  // jsdom has no Web Animations, so a slide can't be seen; Board only asks for one (`snap`) when it is told to animate.
  it("animates a beat the timer advances, and no jump", () => {
    const path = [1, 1, 0];
    render(path);
    expect(motion.snap).not.toHaveBeenCalled();
    advance(SPEEDS.Fast);
    const timed = vi.mocked(motion.snap).mock.calls.length;
    expect(timed).toBeGreaterThan(0);
    click(button("Next"));
    click(chip("expert", 5, path));
    click(button("Back"));
    expect(vi.mocked(motion.snap).mock.calls.length).toBe(timed);
  });

  it("a fully matched turn never splits and says so", () => {
    const t = render(fixture.expert_path);
    for (let i = 0; i < t.beats.length; i++) {
      expect(boards().length).toBe(1);
      click(button("Next"));
    }
    expect(boards().length).toBe(1);
    expect(note()).toContain(MATCHED);
  });

  it("merges back into one board where the lines meet", () => {
    render([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
    for (let i = 0; i < 10 && beat() < 3; i++) click(button("Next"));
    expect(beat()).toBe(3);
    expect(titles()).toEqual(["Both of you"]);
    expect(note()).toBe(MERGED);
  });

  it("labels: You locked in here, Timing not recorded", () => {
    const p = { ...fixture, timing: { "1": ["main1", "main2"] } };
    const t = render([1], p);
    const seen = new Set<string>();
    for (let i = 0; i < t.beats.length; i++) {
      heads().forEach((h, k) => k && seen.add(h));
      click(button("Next"));
    }
    expect(heads()[0]).toContain("Your turn");
    expect(heads()[0]).toContain(LOCKED);
    expect([...seen].join()).toContain(UNTIMED);
  });

  it("keeps the page title and the puzzle pill", () => {
    render([1, 1, 0]);
    const bar = target.querySelector(".reveal .topbar")!;
    expect(bar.textContent).toContain("Page title");
    expect(bar.textContent).toContain("TST-001");
  });

  it("the note keeps its line breaks", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.note\s*\{[^}]*white-space:\s*pre-line/);
  });

  it("a reveal board has no card buttons", () => {
    render([1, 1, 0]);
    click(button("Next"));
    expect(boards().length).toBe(2);
    expect(target.querySelector(".reveal-board [data-card] button")).toBeNull();
  });

  it("stacks below the size floor", () => {
    render([1, 1, 0]);
    const W = 1600;
    const [side, full] = [(W - GAP) / 2 - rail(innerHeight, true), W - rail(innerHeight, false)];
    expect(side).toBeLessThan(FLOOR * full); // the default floor fails here
    app.measure(W);
    flushSync();
    expect(target.querySelector(".boards")!.classList.contains("stacked")).toBe(true);
    app.measure(W, side / full - 0.01); // a floor the side-by-side width clears
    flushSync();
    expect(target.querySelector(".boards")!.classList.contains("stacked")).toBe(false);
  });
});
