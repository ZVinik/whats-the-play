import { describe, expect, it } from "vitest";
import source from "./Card.svelte?raw";

describe("Card styles", () => {
  // A filter on an element also filters its own box-shadow, and the playable, target and gold edges are box-shadows on
  // .face (gold's ring on .copy). A tapped card's dim on those boxes hid the blue edge of a tapped creature with an
  // ability (HOB-023's Desolation Prowler attacking), so the dim goes on what is inside them.
  it("no rule filters the boxes that carry the edges", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1].replace(/\/\*[\s\S]*?\*\//g, "");
    const rules = [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => [sel.trim(), body] as const);
    const boxes = rules.filter(([sel]) => sel.split(",").some((s) => /\.(face|copy)(:[\w-]+(\([^)]*\))?)*$/.test(s.trim())));
    expect(boxes.length).toBeGreaterThan(3);
    expect(boxes.filter(([, body]) => /(^|[;\s])filter\s*:/.test(body)).map(([sel]) => sel)).toEqual([]);
  });
});
