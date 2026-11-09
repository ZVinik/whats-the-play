import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playDiffers, timeline, type Timeline } from "../lib/reveal";
import { fixture } from "../test/fixture";
import { phaseGroup, phaseStep, STEPS } from "../lib/text";
import Branches from "./Branches.svelte";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

// Each stop beat is a row, as the graph draws them.
const stopsOf = (t: Timeline) => t.beats.flatMap((b, i) => (b.pause === "stop" || i === 0 ? [i] : []));
function render(path: number[], beat = 0, onjump = vi.fn(), tweak?: (t: Timeline) => void) {
  const t = timeline(fixture, path);
  tweak?.(t);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Branches, { target, props: { t, beat, onjump } });
  flushSync();
  return { t, rows: stopsOf(t), onjump };
}
const all = (sel: string) => [...target.querySelectorAll(sel)];
const dots = (row: number) => all(`.dot[data-row="${row}"]`);
const hit = (row: number) => target.querySelector<SVGElement>(`.hit[data-row="${row}"]`)!;
const lanesTo = (row: number) => all(`path.lane[data-to="${row}"]`).map((p) => p.classList[1]).sort();
const SHOCK_FIRST = [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0];
const rowStep = (t: Timeline, i: number) => Math.max(...(["you", "expert"] as const).map((s) => phaseStep(t[s][t.beats[i][s]].view.phase)));

describe("Branches", () => {
  it("one row per stop, one lane joined and two split", () => {
    const { t, rows } = render([1, 1, 0]);
    expect(new Set(all(".dot").map((d) => d.getAttribute("data-row"))).size).toBe(rows.length);
    rows.forEach((b, k) => expect(dots(k).length).toBe(t.beats[b].split ? 2 : 1));
    expect(dots(0).length).toBe(1);
    expect(dots(1).length).toBe(2);
  });

  it("merges back to one lane where the lines meet", () => {
    const { rows } = render(SHOCK_FIRST);
    const k = rows.indexOf(3);
    expect(dots(k).length).toBe(1);
    for (let j = 0; j < k; j++) expect(dots(j).length).toBe(2);
  });

  it("split and merge rows draw curves in the side's colour", () => {
    const split = render([1, 1, 0]);
    expect(lanesTo(1)).toEqual(["expert", "you"]); // joined row 0 to split row 1
    expect(lanesTo(2)).toEqual(["expert", "you"]);
    expect(all("path.lane").every((p) => p.getAttribute("d")!.includes("C"))).toBe(true);
    unmount(app);
    target.remove();
    const merge = render(SHOCK_FIRST);
    const k = merge.rows.indexOf(3);
    expect(lanesTo(k)).toEqual(["expert", "you"]); // split row to the joined row
    expect(lanesTo(k + 1)).toEqual(["joined"]);
  });

  it("phase marks: one at each phase's first row, none on other rows", () => {
    const { t, rows } = render([1, 1, 0]);
    const groups = rows.map((b) => rowStep(t, b)).map((s) => (s < 0 ? null : phaseGroup(s)));
    const first = groups.flatMap((g, k) => (g && g !== groups[k - 1] ? [[k, g]] : []));
    expect(all(".phase").map((m) => [Number(m.getAttribute("data-row")), m.textContent])).toEqual(first);
    expect(all(".rule").length).toBe(first.length - (first[0]?.[0] === 0 ? 1 : 0));
  });

  it("a different-play row has a band", () => {
    const { t, rows } = render([1, 1, 0]);
    const banded = rows.flatMap((b, k) => (playDiffers(t, b) ? [k] : []));
    expect(banded.length).toBeGreaterThan(0);
    expect(banded.length).toBeLessThan(rows.length);
    expect(all(".band").map((b) => Number(b.getAttribute("data-row")))).toEqual(banded);
  });

  it("a dot's tooltip and aria-label hold its step name and notes as text; shown on focus, hidden on blur", () => {
    const { t, rows } = render([1, 1, 0]);
    const k = rows.findIndex((b) => t.beats[b].notes.some((n) => typeof n !== "string"));
    const b = t.beats[rows[k]];
    const diff = b.notes.find((n) => typeof n !== "string") as { fact: string; you: string; expert: string };
    const want = `${diff.fact}: ${diff.you} · ${diff.expert}`;
    const label = hit(k).getAttribute("aria-label")!;
    expect(label).toContain(want);
    expect(label).toContain(STEPS[rowStep(t, rows[k])].arena);
    expect(target.querySelector(".tip")).toBeNull();
    hit(k).dispatchEvent(new FocusEvent("focus"));
    flushSync();
    const tip = target.querySelector(".tip")!;
    expect(tip.textContent).toContain(want);
    expect(tip.textContent).toContain(STEPS[rowStep(t, rows[k])].arena);
    expect(tip.querySelector("*")).not.toBeNull();
    hit(k).dispatchEvent(new FocusEvent("blur"));
    flushSync();
    expect(target.querySelector(".tip")).toBeNull();
  });

  it("Enter on a dot jumps to its beat; a split row has one tab stop", () => {
    const { rows, onjump } = render([1, 1, 0]);
    expect(all(`.hit[data-row="1"][tabindex="0"]`).length).toBe(1);
    expect(all(`.hit[data-row="0"][tabindex="0"]`).length).toBe(1);
    hit(1).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onjump).toHaveBeenLastCalledWith(rows[1]);
    hit(2).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(onjump).toHaveBeenLastCalledWith(rows[2]);
  });

  it("pointerdown on the track jumps to the nearest row, and dragging jumps as it crosses rows", () => {
    const { rows, onjump } = render([1, 1, 0]);
    const svg = target.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ top: 100, left: 50, width: 200, height: 400, right: 250, bottom: 500, x: 50, y: 100, toJSON() {} });
    svg.setPointerCapture = vi.fn();
    const at = (type: string, row: number, dy = 0) => svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 50 + 108, clientY: 100 + 18 + 34 * row + dy, button: 0 }));
    at("pointerdown", 0, 5);
    expect(onjump).toHaveBeenLastCalledWith(rows[0]);
    expect(svg.setPointerCapture).toHaveBeenCalled();
    at("pointermove", 0, 10);
    expect(onjump).toHaveBeenCalledTimes(1);
    at("pointermove", 2, -8);
    expect(onjump).toHaveBeenLastCalledWith(rows[2]);
    at("pointermove", 3);
    expect(onjump).toHaveBeenLastCalledWith(rows[3]);
    expect(onjump).toHaveBeenCalledTimes(3);
    at("pointerup", 3);
    at("pointermove", 1);
    expect(onjump).toHaveBeenCalledTimes(3);
  });

  it("a drag ends on cancel or lost capture; other buttons, presses beside the groove and a second finger start none", () => {
    const { rows, onjump } = render([1, 1, 0]);
    const svg = target.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ top: 100, left: 50, width: 200, height: 400, right: 250, bottom: 500, x: 50, y: 100, toJSON() {} });
    svg.setPointerCapture = vi.fn();
    const at = (type: string, row: number, extra = {}) =>
      svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 50 + 108, clientY: 100 + 18 + 34 * row, button: 0, ...extra }));
    at("pointerdown", 0, { button: 2 });
    at("pointerdown", 0, { clientX: 50 + 10 });
    expect(onjump).not.toHaveBeenCalled();
    for (const end of ["pointercancel", "lostpointercapture"]) {
      at("pointerdown", 0);
      at("pointerdown", 2); // a second finger
      expect(onjump).toHaveBeenLastCalledWith(rows[0]);
      at(end, 0);
      at("pointermove", 3);
      expect(onjump).toHaveBeenLastCalledWith(rows[0]);
      onjump.mockClear();
    }
    svg.setPointerCapture = () => {
      throw new Error("no capture");
    };
    at("pointerdown", 1);
    at("pointermove", 3);
    expect(onjump.mock.calls).toEqual([[rows[1]]]);
  });

  it("marks the current row: the earlier stop when the beat falls between two", () => {
    render([1, 1, 0], 2, vi.fn(), (t) => (t.beats[2].pause = "step")); // beats 1 and 3 are stops: rows 1 and 2
    expect(all(".ring").map((r) => r.getAttribute("data-row"))).toEqual(["1"]);
    expect(target.querySelector(".ring")!.getAttribute("class")).toContain("you");
  });
});
