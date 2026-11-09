import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import { start } from "../lib/walk";
import { fixture } from "../test/fixture";
import Comparison from "./Comparison.svelte";
import source from "./Comparison.svelte?raw";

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

describe("Comparison grading notes", () => {
  const mountWith = (path: number[], tweak?: (rows: ReturnType<typeof compare>["rows"]) => void) => {
    target = document.body.appendChild(document.createElement("div"));
    app = mount(Comparison, { target, props: { walk: { ...start(fixture), path } } });
    flushSync();
    return [...target.querySelectorAll(".decisions .col")];
  };

  it("each column shows its row's why as text, and none when it has none", () => {
    const path = [1, 1, 0];
    const rows = compare(fixture, path).rows;
    const cols = mountWith(path);
    expect(rows.some((r) => r.why)).toBe(true);
    expect(rows.some((r) => !r.why)).toBe(true);
    rows.forEach((r, i) => {
      const why = cols[i].querySelector(".why");
      expect(why?.textContent ?? "").toBe(r.why);
      expect(why?.children.length ?? 0).toBe(0);
    });
  });

  it("a different row's why is empty, though its chips' title holds the note", () => {
    const path = [1, 0, 0, 0];
    const rows = compare(fixture, path).rows;
    const i = rows.findIndex((r) => r.status === "different");
    expect(i).toBeGreaterThanOrEqual(0);
    const cols = mountWith(path);
    expect(cols[i].querySelector(".why")?.textContent).toBe("");
    expect((cols[i].querySelector(".chip") as HTMLElement).title).toBe(rows[i].note);
  });

  it("the held-up row shows its note, and why keeps line breaks and clamps", () => {
    const path = [1, 0];
    const rows = compare(fixture, path).rows;
    const cols = mountWith(path);
    const held = cols[rows.length - 1].querySelector(".why")!;
    expect(held.textContent).toBe(rows[rows.length - 1].note);
    expect(held.textContent).not.toBe("");
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.why\s*\{[^}]*white-space:\s*pre-line/);
    expect(style).toMatch(/line-clamp:\s*3/);
  });

  it("every column has five rows: step, two chips, result, why", () => {
    const cols = mountWith([1, 1, 0]);
    expect(cols.every((c) => c.children.length === 5)).toBe(true);
    expect(target.querySelector(".labels")!.children.length).toBe(5);
  });
});
