import { describe, expect, it } from "vitest";
import { card, cast, copy, EXPERT, fixture, land, noCard, node, pass, puzzle, step, view } from "../test/fixture";
import { compare } from "./compare";
import { decisions, labelIds } from "./decisions";

describe("decisions", () => {
  it("a resolution choice is its own Decision, named by the trigger's source", () => {
    const ds = decisions(fixture, EXPERT);
    expect(ds.map((d) => [d.kind, d.name])).toEqual([
      ["land", "your Mountain"],
      ["cast", "your Shock"],
      ["cast", "your Fae Adventurer"],
      ["choice", "your Fae Adventurer's trigger"],
      ["attack", "Attack"],
      ["damage", "your Giant"],
    ]);
    const [, shock, fae, choice, attack] = ds;
    expect(shock.details).toEqual(["Target the opponent's Grizzly Bears"]); // the payment node adds nothing
    expect(fae.details).toEqual([]);
    expect(choice.details).toEqual(["Target the opponent's Grizzly Bears"]);
    expect(choice.step).toBe(7);
    expect(attack.details).toEqual(["your Giant", "your Grizzly Bears"]);
  });

  it("names a choice from the stack top before the pass when there is no source", () => {
    const p = copy((_, at) => delete at(13).source);
    expect(decisions(p, EXPERT)[3].name).toBe("your Fae Adventurer");
  });

  it("grades damage and trigger order by outcome only", () => {
    const damage = decisions(fixture, EXPERT)[5];
    expect(damage).toMatchObject({ kind: "damage", details: [], outcome: "The opponent's Grizzly Bears left the battlefield, The opponent: 20 → 18" });
  });

  it("shows a guessed target as its own ungraded Decision while the cast stays graded", () => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [card(3, "Shock", noCard)], battlefield: [land(11)] } }), [[0, cast(3, "Shock"), 1]]),
        node(1, "targets", view({ opponent: { battlefield: [card(30, "Ogre", { sampled: true }), card(31, "Imp")] } }), [
          [0, { targets: [30] }, 2],
          [1, { targets: [31] }, 2],
        ]),
        node(2, "end", view()),
      ],
      { expert_path: [0, 0], uncompared: [1] },
    );
    const [shock, target] = decisions(p, p.expert_path);
    expect(shock).toMatchObject({ details: [], shown: [] });
    expect(shock.ungraded).toBeUndefined();
    expect(target).toMatchObject({ details: [], guessed: ["Target the opponent's Ogre (2/2)"], ungraded: "uncompared" });
    expect(compare(p, [0, 0]).rows.map((r) => r.status)).toEqual(["same", "ungraded", "ungraded"]);
    expect(compare(p, [0, 1]).rows.map((r) => r.status)).toEqual(["same", "ungraded", "ungraded"]);
  });

  it("makes a priority step over a sampled card ungraded, as uncompared says", () => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [card(40, "Mystery", { ...noCard, sampled: true })] } }), [
          [0, cast(40, "Mystery"), 1],
          [1, pass, 1],
        ]),
        node(1, "end", view()),
      ],
      { expert_path: [0], uncompared: [0] },
    );
    const ds = decisions(p, p.expert_path);
    expect(ds.filter((d) => d.ungraded).map((d) => d.step)).toEqual(p.uncompared);
    const result = compare(p, [0]);
    expect(result.rows[0]).toMatchObject({ status: "ungraded", note: "Involves a card the real game didn't show", why: "Involves a card the real game didn't show", counted: false });
  });
});

describe("labelIds", () => {
  it("reads an attack at a planeswalker: the attacker and the planeswalker", () => {
    expect(labelIds({ attackers: [4, 5], at: { "4": 9 } })).toEqual(new Set([4, 5, 9]));
  });
});
