import { describe, expect, it } from "vitest";
import { card, info, land, node, puzzle, view } from "../test/fixture";
import type { ViewCard } from "./puzzle";
import { fitOf, layout, spans, wholeOf } from "./fit";

const FRAME = 680 / 488;
const cards = { Mountain: { ...info("Mountain"), land: true }, Relic: info("Relic") };
const one = (battlefield: ViewCard[] = [], combat: ReturnType<typeof view>["combat"] = []) =>
  puzzle([node(0, "end", view({ expert: { battlefield }, combat }))], { cards });
const lay = (battlefield: ViewCard[], held: number[] = []) => {
  const p = one(battlefield);
  return layout(p, p.nodes[0].state.expert, p.nodes[0].state, held);
};
const fit = (p: ReturnType<typeof one>, held: number[] = []) => fitOf(p, p.nodes[0].state, held, wholeOf(p));

describe("layout", () => {
  it("piles untapped identical lands, the newer id first", () => {
    const { lands } = lay([land(1), land(2)]);
    expect(lands.map((p) => p.ids)).toEqual([[2, 1]]);
  });

  it("keeps a land with a counter on its own", () => {
    expect(lay([land(1), land(2, "Mountain", { counters: { P1P1: 1 } })]).lands).toHaveLength(2);
  });

  it("does not pile a land that hosts an Aura", () => {
    const { lands, others } = lay([land(1), land(2), card(3, "Relic", { attached_to: 1 })]);
    expect(lands.map((p) => p.ids)).toEqual([[2]]);
    expect(others.map((c) => c.id)).toEqual([1]);
  });

  it("puts an animated land, a creature, in the front row", () => {
    const { lands, front } = lay([land(1, "Mountain", { power: 2, toughness: 2 })]);
    expect([lands.length, front.map((c) => c.id)]).toEqual([0, [1]]);
  });
});

describe("fitOf", () => {
  it("sizes an empty board's rows from its back row, band, gap and front row", () => {
    const f = fit(one());
    expect(f.rows.expert).toBeCloseTo(FRAME + 0.3 + 0.25 + FRAME);
    expect(f.rows.opponent).toBeCloseTo(0.5 + 0.98 + 0.25 + FRAME);
  });

  it("counts the Relics' half twice, with the emblem's column and gaps", () => {
    const relics = Array.from({ length: 5 }, (_, i) => card(50 + i, "Relic", { power: 0, toughness: 0 }));
    expect(fit(one([land(1), ...relics])).cols).toBeCloseTo(2 * (5 + 4 * 0.14) + 1.72 + 2 * 0.14 + 0.1);
  });

  it("counts a card tapped by hand as turned, so it is wider", () => {
    const relics = Array.from({ length: 6 }, (_, i) => card(50 + i, "Relic", { power: 0, toughness: 0 }));
    const p = one(relics);
    expect(fit(p, [50]).cols - fit(p).cols).toBeCloseTo(2 * (FRAME - 1));
  });
});

describe("spans", () => {
  it("makes a fight as wide as its blockers side by side", () => {
    const v = view({
      expert: { battlefield: [card(1, "Bears")] },
      opponent: { battlefield: [card(2, "Bears"), card(3, "Bears")] },
      combat: [{ attacker: 1, blockers: [2, 3] }],
    } as never);
    expect(spans(v, [])[0].span).toBeCloseTo(2 + 0.14);
  });
});
