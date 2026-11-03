import { expect, it } from "vitest";
import { nodesOf } from "../lib/walk";
import { fixture } from "./fixture";

it("every option leads to a node, and the expert path ends at an end node", () => {
  const ids = new Set(fixture.nodes.map((n) => n.id));
  expect(ids.size).toBe(fixture.nodes.length);
  for (const n of fixture.nodes) for (const o of n.options) expect(ids.has(o.child)).toBe(true);
  expect(nodesOf(fixture, fixture.expert_path).at(-1)?.kind).toBe("end");
});

it("library holds only cards an option label names", () => {
  for (const n of fixture.nodes) {
    const named = n.options.flatMap((o) => (o.label.top as number[] | undefined) ?? []);
    for (const c of [...n.state.expert.library, ...n.state.opponent.library]) expect(named).toContain(c.id);
  }
});

it("the expert path shows no library card", () => {
  expect(nodesOf(fixture, fixture.expert_path).every((n) => n.state.expert.library.length === 0)).toBe(true);
});

it("the two parents of the MAIN2 merge show different Soldier IDs", () => {
  const soldier = (id: number) =>
    fixture.nodes.find((n) => n.id === id)!.state.expert.battlefield.find((c) => c.name === "Soldier")?.id;
  expect([soldier(14), soldier(43)]).toEqual([60, 61]);
});
