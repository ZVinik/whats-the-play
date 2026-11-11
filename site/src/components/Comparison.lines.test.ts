import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import { timeline } from "../lib/reveal";
import { start } from "../lib/walk";
import { fixture } from "../test/fixture";
import Comparison from "./Comparison.svelte";

// A row can carry a grading reason and "Not Counted" together, which no small fixture reaches, so the row is given.
vi.mock("../lib/compare", async (orig) => {
  const real = await orig<typeof import("../lib/compare")>();
  return { ...real, compare: (...a: Parameters<typeof real.compare>) => {
    const r = real.compare(...a);
    r.rows[0] = { ...r.rows[0], why: "Involves a card the real game didn't show\nNot Counted: it came after different blocks from the expert's" };
    return r;
  } };
});

it("a two-line why renders as text with its line break, never as markup", () => {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(Comparison, { target, props: { walk: { ...start(fixture), path: [1, 1, 0] }, t: timeline(fixture, [1, 1, 0]), result: compare(fixture, [1, 1, 0]) } });
  flushSync();
  const why = target.querySelector(".why")!;
  expect(why.textContent).toBe("Involves a card the real game didn't show\nNot Counted: it came after different blocks from the expert's");
  expect(why.children.length).toBe(0);
  unmount(app);
  target.remove();
});
