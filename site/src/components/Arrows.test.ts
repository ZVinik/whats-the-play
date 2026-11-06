import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { card, view } from "../test/fixture";
import type { View } from "../lib/puzzle";
import Arrows from "./Arrows.svelte";

let table: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  table.remove();
});

// A table with just what an arrow is drawn between: the stack's cards, a creature and the opponent's life emblem.
function draw(v: View) {
  table = document.body.appendChild(document.createElement("div"));
  const add = (parent: Element, cls: string, attrs: Record<string, string> = {}) => {
    const el = parent.appendChild(document.createElement("div"));
    el.className = cls;
    for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
    return el;
  };
  for (const _ of v.stack) add(table, "stack-card");
  add(table, "card", { "data-card": "20" });
  add(add(table, "opponent"), "life");
  app = mount(Arrows, { target: table, props: { table, view: v } });
  flushSync();
  return table.querySelectorAll("line");
}

describe("Arrows", () => {
  it("an arrow per target", () => {
    const stack = [{ name: "Shock", controller: "expert" as const, targets: [20, "opponent"] }];
    expect(draw(view({ stack, opponent: { battlefield: [card(20, "Bears")] } })).length).toBe(2);
  });

  it("starts from the stack's top item, index 0, and its targets", () => {
    const stack = [
      { name: "Shock", controller: "expert" as const, targets: ["opponent"] },
      { name: "Bolt", controller: "expert" as const, targets: [20, "opponent"] },
    ];
    expect(draw(view({ stack, opponent: { battlefield: [card(20, "Bears")] } })).length).toBe(1);
  });

  it("no arrows without targets", () => {
    const stack = [{ name: "Shock", controller: "expert" as const, targets: [] }];
    expect(draw(view({ stack })).length).toBe(0);
  });

  it("an arrow from a target that has no card on the board is left out", () => {
    const stack = [{ name: "Shock", controller: "opponent" as const, targets: [99] }];
    expect(draw(view({ stack })).length).toBe(0);
  });

  it("a malformed target string draws nothing and never throws", () => {
    const stack = [{ name: "Shock", controller: "expert" as const, targets: ["x y["] }];
    expect(draw(view({ stack })).length).toBe(0);
  });

  it("is text and presentation attributes only, so the CSP's style-src holds", () => {
    const stack = [{ name: "Shock", controller: "expert" as const, targets: ["opponent"] }];
    draw(view({ stack }));
    expect(table.querySelector("svg [style]")).toBeNull();
  });
});
