import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import { start } from "../lib/walk";
import { fixture } from "../test/fixture";
import Comparison from "./Comparison.svelte";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

describe("Comparison decision rows", () => {
  it("one column per row, each chip calls onjump with its side and decision", () => {
    const path = [1, 1, 0];
    const rows = compare(fixture, path).rows;
    const onjump = vi.fn();
    target = document.body.appendChild(document.createElement("div"));
    app = mount(Comparison, { target, props: { walk: { ...start(fixture), path }, onjump, current: 1 } });
    flushSync();
    const cols = [...target.querySelectorAll(".decisions .col")];
    expect(cols.length).toBe(rows.length);
    expect(cols[1].classList.contains("current")).toBe(true);
    rows.forEach((r, i) => {
      for (const side of ["you", "expert"] as const) {
        const c = cols[i].querySelector(`.chip.${side}`) as HTMLButtonElement;
        expect(c.disabled).toBe(!r[side]);
        expect(c.title).toBe(r.note);
        if (!r[side]) continue;
        c.click();
        expect(onjump).toHaveBeenLastCalledWith(side, r[side]);
      }
    });
  });
});
