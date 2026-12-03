import { describe, expect, it } from "vitest";
import { card, fixture, hidden, info, land, node, puzzle, view } from "../test/fixture";
import { compare, decisions, endSummary, labelIds, realBlocks, type Row } from "./compare";
import type { Label, Puzzle, PuzzleNode, RunStep } from "./puzzle";

// The expert's line: Mountain A, Shock at Bears C (pay Mountain 11), Fae Adventurer and its trigger at Bears C,
// attack with Bears A and Giant, Giant's damage to Bears C, end turn. Variants below change single steps.
const EXPERT = fixture.expert_path;
const withStep = (at: number, index: number, path = EXPERT) => path.map((x, i) => (i === at ? index : x));

const copy = (edit: (p: Puzzle, at: (id: number) => PuzzleNode) => void = () => {}) => {
  const p = structuredClone(fixture);
  edit(p, (id) => p.nodes.find((n) => n.id === id)!);
  return p;
};

const rowFor = (rows: Row[], pick: (r: Row) => boolean) => rows.find(pick)!;
const castShock = (r: Row) => (r.you ?? r.expert)?.name === "your Shock";
const isAttack = (r: Row) => (r.you ?? r.expert)?.kind === "attack";
const held = (rows: Row[]) => rows.at(-1)!;

const pass: Label = { action: "pass" };
const cast = (id: number, face: string): Label => ({ action: "cast", card: id, face });
const noCard = { power: 0, toughness: 0 };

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

describe("Row.why: the grading reason only, not what the chips say", () => {
  it("a one-sided row's why is empty ('Only the expert: ...' repeats the chip)", () => {
    const rows = compare(fixture, [1, 0]).rows.filter((x) => x.status === "only_expert" && !/Not Counted/.test(x.note));
    expect(rows.length).toBeGreaterThan(0);
    for (const x of rows) expect(x.why).toBe("");
  });

  it("a different row's why is empty", () => {
    const r = compare(fixture, [1, 1, 0]);
    const d = r.rows.filter((x) => x.status === "different" && !/^Expert held up/.test(x.note));
    for (const x of d) expect(x.why).toBe("");
  });

  it("the held-up row's why is its full note", () => {
    const rows = compare(fixture, [1, 0]).rows;
    const h = rows[rows.length - 1];
    expect(h.note).not.toBe("");
    expect(h.why).toBe(h.note);
  });

  it("Not Counted is a reason: it sits alone in why, after the chips' text in note", () => {
    const p = structuredClone(fixture);
    p.nodes.find((n) => n.id === 14)!.state.combat = [{ attacker: 8, blockers: [20] }, { attacker: 4, blockers: [23] }];
    const r = compare(p, [1, 0, 2, 0, 0, 0, 0, 1, 0, 2, 0, 0]);
    const late = r.rows.filter((x) => /Not Counted/.test(x.note));
    expect(late.length).toBeGreaterThan(0);
    for (const x of late) expect(x.why).toMatch(/(^|\n)Not Counted: it came after different blocks from the expert's$/);
    for (const x of late) expect(x.note.endsWith(x.why)).toBe(true);
  });
});

describe("compare", () => {
  it("an identical path is all same", () => {
    const r = compare(fixture, EXPERT);
    expect(r.rows.filter((x) => x.counted).every((x) => x.status === "same")).toBe(true);
    expect([r.matched, r.total, r.sameEnd, r.blocksReal]).toEqual([6, 6, true, true]);
  });

  it("a different target is different, with both targets in the note", () => {
    // Land, Shock at your own Bears A instead of Bears C, pass.
    const r = compare(fixture, [1, 0, 0, 0]);
    expect(rowFor(r.rows, castShock)).toMatchObject({
      status: "different",
      note: "Expert: Target the opponent's Grizzly Bears (2/3); you: Target your Grizzly Bears",
    });
  });

  it("your Bears and theirs as targets differ", () => {
    // Bears B (id 5) is yours too, and still not Bears C.
    expect(rowFor(compare(fixture, [1, 0, 1, 0]).rows, castShock).status).toBe("different");
  });

  it("identical Bears A and B as targets count as same", () => {
    const p = { ...fixture, expert_path: [1, 0, 0, 0] }; // the expert shocks Bears A
    const r = compare(p, [1, 0, 1, 0]); // you shock Bears B
    expect(rowFor(r.rows, castShock).status).toBe("same");
  });

  it("a tapped and an untapped target still match", () => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [card(3, "Shock", noCard)], battlefield: [land(11)] } }), [[0, cast(3, "Shock"), 1]]),
        node(1, "targets", view({ expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true }), card(5, "Grizzly Bears")] } }), [
          [0, { targets: [4] }, 2],
          [1, { targets: [5] }, 2],
        ]),
        node(2, "end", view()),
      ],
      { expert_path: [0, 0] },
    );
    expect(compare(p, [0, 1]).rows[0].status).toBe("same");
  });

  it("skipping a spell is only_expert", () => {
    const r = compare(fixture, [4, 0]); // pass at the root, attack with nothing
    expect(rowFor(r.rows, castShock)).toMatchObject({ status: "only_expert", counted: true });
    expect(rowFor(r.rows, castShock).note).toBe("Only the expert: Cast your Shock (Target the opponent's Grizzly Bears (2/3))");
  });

  it("an extra land is only_you", () => {
    const p = { ...fixture, expert_path: [0, 2, 0] }; // the expert casts Shock and plays no land
    const r = compare(p, [0, 2, 0, 0]);
    expect(rowFor(r.rows, (x) => x.status === "only_you")).toMatchObject({ note: "Only you: Play your Mountain", counted: true });
    expect(rowFor(r.rows, castShock).status).toBe("same");
  });

  it("different attackers pair as one different row", () => {
    const r = compare(fixture, withStep(9, 1).slice(0, 10)); // attack with Bears A alone
    const attacks = r.rows.filter(isAttack);
    expect(attacks).toHaveLength(1);
    expect(attacks[0]).toMatchObject({ status: "different", note: "Expert: your Giant, your Grizzly Bears; you: your Grizzly Bears" });
  });

  it("two casts in swapped order still pair same", () => {
    const r = compare(fixture, [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]); // Shock, then the Mountain
    expect(r.rows.filter((x) => x.counted).every((x) => x.status === "same")).toBe(true);
    expect(r.total).toBe(6);
  });

  it("the choice after a resolved spell is paired as its own row", () => {
    const r = compare(fixture, withStep(7, 1, [1, 0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]));
    expect(rowFor(r.rows, (x) => x.expert?.kind === "choice").note).toBe(
      "Expert: Target the opponent's Grizzly Bears (2 damage, 2/3); you: Target the opponent's Wolf (tapped, 3/2)",
    );
  });

  it("damage assigned differently but with the same outcome is same", () => {
    const r = compare(fixture, withStep(10, 1));
    expect(rowFor(r.rows, (x) => x.expert?.kind === "damage").status).toBe("same");
  });

  it("trigger order is graded by outcome", () => {
    const goblin = card(10, "Goblin");
    const dead = view({ opponent: { graveyard: [goblin] } });
    const p = puzzle(
      [
        node(0, "trigger_order", view({ opponent: { battlefield: [goblin] } }), [
          [0, { order: [{ text: "A" }] }, 1],
          [1, { order: [{ text: "B" }] }, 2],
          [2, { order: [{ text: "C" }] }, 3],
        ]),
        node(1, "priority", dead),
        node(2, "priority", dead),
        node(3, "priority", view({ opponent: { battlefield: [goblin] } })),
      ],
      { expert_path: [0] },
    );
    const [order] = decisions(p, [0]);
    expect(order).toMatchObject({ kind: "choice", name: "Trigger order", details: [], outcome: "The opponent's Goblin died" });
    expect(compare(p, [1]).rows[0].status).toBe("same");
    expect(compare(p, [2]).rows[0]).toMatchObject({ status: "different", note: "Expert: The opponent's Goblin died; you: nothing happened" });
  });

  it("payment differences never make a row different", () => {
    // Pay with Mountain A instead of Mountain 11; this off-path trigger node names no source, so give it one.
    const p = copy((_, at) => (at(25).source = { player: "expert", card: "Fae Adventurer" }));
    const r = compare(p, [1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0]);
    expect(r.rows.filter((x) => x.counted).every((x) => x.status === "same")).toBe(true);
    expect([r.total, r.sameEnd, r.blocksReal]).toEqual([6, true, true]);
  });

  it("ends differing only in a tapped Mountain are sameEnd; a creature difference is not", () => {
    const p = copy((_, at) => (at(25).source = { player: "expert", card: "Fae Adventurer" }));
    expect(compare(p, [1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0]).sameEnd).toBe(true);
    expect(compare(fixture, [2, 0]).sameEnd).toBe(false); // no Shock: Bears C lives
  });

  it("a different attack makes later rows on both sides say they aren't counted, on a line of their own", () => {
    // Same attack, but the expert's damage node shows Giant unblocked; you reach the Wolf branch's blocked one.
    const p = copy((_, at) => (at(14).state.combat = [{ attacker: 8, blockers: [20] }, { attacker: 4, blockers: [23] }]));
    const r = compare(p, [1, 0, 2, 0, 0, 0, 0, 1, 0, 2, 0, 0]);
    expect(r.blocksReal).toBe(false);
    const damage = rowFor(r.rows, (x) => x.expert?.kind === "damage");
    expect(damage).toMatchObject({ counted: false });
    expect(damage.note).toMatch(/(^|\n)Not Counted: it came after different blocks from the expert's$/);
    expect(r.rows.filter((x) => /Not Counted/.test(x.note)).every((x) => /(^|\n)Not Counted/.test(x.note))).toBe(true);
    expect(rowFor(r.rows, isAttack).counted).toBe(true);
    expect(r.rows.filter((x) => /Not Counted/.test(x.note)).every((x) => !x.counted)).toBe(true);
  });

  it("a different attack drops the expert's combat damage row, which you never played: it exists only because the expert attacked", () => {
    const r = compare(fixture, [1, 0, 2, 0, 0, 0, 0, 0, 0, 1]); // attack with Bears A alone, ending at node 38
    expect(r.blocksReal).toBe(false);
    expect(rowFor(r.rows, (x) => x.expert?.kind === "damage")).toMatchObject({ status: "only_expert", counted: false });
  });

  it("matched never exceeds total", () => {
    for (const path of [EXPERT, [4, 0], [0, 0], [1, 0], [1, 0, 0, 0], [1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0], withStep(9, 1).slice(0, 10)]) {
      const r = compare(path === EXPERT ? fixture : copy((_, at) => (at(25).source = { player: "expert", card: "Fae Adventurer" })), path);
      expect(r.matched).toBeLessThanOrEqual(r.total);
    }
  });

  it("locking in before the end leaves the expert's later decisions to the expert", () => {
    const r = compare(fixture, [1, 0]); // land, then Shock cast and stopped at its targets
    expect(r.rows.filter((x) => x.status === "only_expert").map((x) => x.expert!.kind)).toEqual(["cast", "choice", "attack", "damage"]);
    expect(rowFor(r.rows, isAttack).status).toBe("only_expert");
    expect(held(r.rows)).toMatchObject({ status: "ungraded", note: "You locked in before the end of the turn" });
    expect(r.sameEnd).toBe(false);
  });
});

describe("held-up row", () => {
  it("is ungraded, not missing, when the user's data isn't there", () => {
    const r = compare(fixture, EXPERT);
    expect(r.rows.filter((x) => x.note === "Your held-up plays weren't computed for this puzzle")).toHaveLength(1);
  });

  it("is present and not counted when the expert held nothing", () => {
    const p = copy((_, at) => (at(20).held = []));
    const r = compare(p, EXPERT);
    expect(held(r.rows)).toMatchObject({ status: "same", counted: false });
    expect(r.total).toBe(6);
  });

  it("says so when the pipeline didn't grade it, and lists what it couldn't price", () => {
    const p = copy((q, at) => {
      q.held_up = null;
      q.held_unpriced = ["Bite"];
      at(20).held_unpriced = ["Ambush"];
    });
    expect(held(compare(p, EXPERT).rows)).toMatchObject({
      status: "ungraded",
      note: "Expert's held-up plays not graded. Couldn't price: Bite, Ambush",
      counted: false,
    });
  });

  it("compares when both are known", () => {
    const run = (mine: string[]) =>
      compare(
        copy((q, at) => {
          q.held_up = ["Shock"];
          at(20).held = mine;
        }),
        EXPERT,
      );
    expect(held(run(["Shock"]).rows)).toMatchObject({ status: "same", counted: true });
    expect(held(run([]).rows)).toMatchObject({ status: "different", note: "Expert held up: Shock; you held up: nothing", counted: true });
    expect(held(run(["Shock", "Bite"]).rows)).toMatchObject({ status: "noted", note: "You held up more: Bite", counted: false });
  });
});

describe("sacrifices, guessed plays and the end board", () => {
  const sacrifice = (pick: number[]) => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [card(3, "Bite", noCard)] } }), [[0, cast(3, "Bite"), 1]]),
        node(1, "cost", view({ expert: { battlefield: [card(4, "Grizzly Bears"), card(5, "Treasure Token", { ...noCard, token: true }), card(6, "Food Token", { ...noCard, token: true })] } }), [
          [0, { cards: [4] }, 2],
          [1, { cards: [5] }, 2],
          [2, { cards: [6] }, 2],
        ]),
        node(2, "end", view()),
      ],
      { expert_path: [0, 0] },
    );
    return [p, decisions(p, [0, ...pick])[0]] as const;
  };

  it("grades a creature sacrifice as a real choice", () => {
    const [p, cast] = sacrifice([0]);
    expect(cast.details).toEqual(["Sacrifice your Grizzly Bears"]);
    expect(compare(p, [0, 1]).rows[0].status).toBe("different");
  });

  it("leaves a Treasure sacrifice ungraded as payment but grades a Food sacrifice", () => {
    expect(sacrifice([1])[1].details).toEqual([]);
    const [p, food] = sacrifice([2]);
    expect(food.details).toEqual(["Sacrifice your Food"]);
    expect(compare(p, [0, 1]).rows[0].status).toBe("different"); // the expert sacrificed the Bears
  });

  it("a yes answer in a note is shown with its question, never bare", () => {
    const hand = view({ expert: { hand: [card(3, "Gollum", noCard)] } });
    const p = puzzle(
      [
        node(0, "priority", hand, [[0, cast(3, "Gollum"), 1], [1, { action: "pass" }, 3]]),
        node(1, "confirm", view(), [[0, { yes: true }, 2], [1, { yes: false }, 2]]),
        node(2, "end", view()),
        node(3, "end", view()),
      ],
      { expert_path: [0, 0] },
    );
    const notes = compare(p, [1]).rows.map((r) => r.note);
    expect(notes).toContain("Only the expert: Cast your Gollum (Pay the cost? Yes)");
  });

  it("marks an unpaired guessed play ungraded and uncounted", () => {
    const mystery = card(40, "Mystery", { ...noCard, sampled: true });
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [mystery] } }), [
          [0, cast(40, "Mystery"), 1],
          [1, pass, 1],
        ]),
        node(1, "end", view()),
      ],
      { expert_path: [1] },
    );
    const r = compare(p, [0]);
    expect(r.rows[0]).toMatchObject({ status: "ungraded", counted: false, note: "Involves a card the real game didn't show" });
  });

  it("ignores a tapped land at the end but not a tapped Treasure", () => {
    const board = (mountainTapped: boolean, treasureTapped: boolean) =>
      view({ expert: { battlefield: [land(1, "Mountain", { tapped: mountainTapped }), card(5, "Treasure", { ...noCard, tapped: treasureTapped })] } });
    const p = puzzle(
      [
        node(0, "priority", view(), [
          [0, pass, 1],
          [1, pass, 2],
          [2, pass, 3],
        ]),
        node(1, "end", board(false, false)),
        node(2, "end", board(true, false)),
        node(3, "end", board(false, true)),
      ],
      { expert_path: [0], cards: { Mountain: { ...info("Mountain"), land: true }, Treasure: info("Treasure") } },
    );
    expect(compare(p, [1]).sameEnd).toBe(true);
    expect(compare(p, [2]).sameEnd).toBe(false);
  });

  it("sees two Mountains tapped differently as one end when the view gives lands 0/0", () => {
    const two = (a: boolean, b: boolean) => view({ expert: { battlefield: [land(1, "Mountain", { tapped: a }), land(2, "Mountain", { tapped: b })] } });
    const p = puzzle(
      [node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]), node(1, "end", two(true, false)), node(2, "end", two(false, true))],
      { expert_path: [0], cards: { Mountain: { ...info("Mountain"), land: true } } },
    );
    expect(compare(p, [1]).sameEnd).toBe(true);
  });
});

describe("endSummary", () => {
  // The Elk is cast and dies within the turn, so only the steps between, never the root against the end, show its death.
  const p = puzzle(
    [
      node(0, "priority", view({
        expert: { hand: [card(5, "Elk")], battlefield: [card(4, "Grizzly Bears"), land(1), land(2)] },
        opponent: { hand: [hidden(21), hidden(22)], battlefield: [card(20, "Wolf")] },
      }), [[0, cast(5, "Elk"), 1]]),
      node(1, "priority", view({
        expert: { battlefield: [card(4, "Grizzly Bears"), land(1), land(2, "Mountain", { tapped: true }), card(5, "Elk", { sick: true })] },
        opponent: { hand: [hidden(21), hidden(22)], battlefield: [card(20, "Wolf")] },
      }), [[0, pass, 2]]),
      node(2, "end", view({
        expert: { hand: [land(3, "Island")], battlefield: [card(4, "Grizzly Bears"), land(1), land(2, "Mountain", { tapped: true })], graveyard: [card(5, "Elk")] },
        opponent: { life: 17, hand: [hidden(21), hidden(22)], graveyard: [card(20, "Wolf")] },
      })),
    ],
    { cards: { Mountain: { ...info("Mountain"), land: true }, Island: { ...info("Island"), land: true } } },
  );

  it("gives each side's life, creatures that died this turn, hand and untapped lands", () => {
    expect(endSummary(p, [0, 0])).toEqual({
      expert: { life: 20, died: ["Elk"], hand: ["Island"], untapped: ["Mountain"] },
      opponent: { life: 17, died: ["Wolf"], hand: ["a hidden card", "a hidden card"], untapped: [] },
    });
  });
});

describe("realBlocks", () => {
  // Shock never cast: Mountain A, pass, then the same attack by the same creatures as the expert's, into the expert's
  // damage node, so even the AI's blocks equal the real ones.
  const noShock = () => copy((_, at) => at(45).options.push({ index: 2, label: { attackers: [4, 8] }, child: 14 }));
  const NO_SHOCK = [1, 1, 2, 0, 0];
  const OTHER_MOUNTAIN = [1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0];
  const withSource = () => copy((_, at) => (at(25).source = { player: "expert", card: "Fae Adventurer" }));

  it("is null until the attack is declared", () => {
    expect(realBlocks(fixture, [1, 0, 2, 0, 0, 0, 0, 0, 0])).toBeNull();
    expect(compare(fixture, [1, 0, 2, 0, 0, 0, 0, 0, 0]).blocksReal).toBe(true);
  });

  it("is true on the expert's path, and when only the Mountain that paid for Shock differs", () => {
    expect(realBlocks(fixture, EXPERT)).toBe(true);
    const p = withSource();
    expect(realBlocks(p, OTHER_MOUNTAIN)).toBe(true);
    expect(compare(p, OTHER_MOUNTAIN).blocksReal).toBe(true);
  });

  it("is true for the same attack on a different board when the blocks and the result come out equal", () => {
    const p = noShock();
    expect(realBlocks(p, NO_SHOCK)).toBe(true);
    expect(compare(p, NO_SHOCK).blocksReal).toBe(true);
  });

  it("is false when the blocks differ", () => {
    const p = copy((_, at) => (at(14).state.combat = [{ attacker: 8, blockers: [] }, { attacker: 4, blockers: [] }]));
    // The user's path reaches node 43, whose Giant is blocked; the expert's node 14 now shows it unblocked.
    expect(realBlocks(p, [1, 0, 2, 0, 0, 0, 0, 1, 0, 2, 0, 0])).toBe(false);
  });

  it("is true when only the untapped lands differ", () => {
    const p = withSource();
    p.nodes.find((n) => n.id === 27)!.state.expert.battlefield.find((c) => c.id === 11)!.tapped = true;
    expect(realBlocks(p, OTHER_MOUNTAIN)).toBe(true);
    expect(compare(p, OTHER_MOUNTAIN).blocksReal).toBe(true);
  });

  it("works when the path goes from the attack straight to the end, with no combat in any view", () => {
    const p = copy((q, at) => {
      at(35).options.find((o) => o.index === 2)!.child = 20;
      q.expert_path = EXPERT.slice(0, 10);
    });
    expect(realBlocks(p, p.expert_path)).toBe(true);
    expect(realBlocks(p, [1, 0, 2, 0, 0, 0, 0, 0, 0, 1])).toBe(false); // a smaller attack
  });

  it("reads blocks from the Blockers step, not the declare-attackers priority node", () => {
    // The expert passes at declare attackers (attackers shown, no blockers yet); the user goes straight to blocks.
    // Both end up with Giant blocked by Bears C, so reading the priority node would make them differ.
    const p = copy((q, at) => {
      const s = structuredClone(at(35).state);
      s.phase = "DECLARE_ATTACKERS";
      s.combat = [{ attacker: 8, blockers: [] }, { attacker: 4, blockers: [] }];
      q.nodes.push(node(70, "priority", s, [[0, pass, 14]]));
      const attack = at(35).options.find((o) => o.index === 2)!;
      at(35).options.push({ index: 3, label: attack.label, child: 14 });
      attack.child = 70;
      q.expert_path = [...EXPERT.slice(0, 10), 0, ...EXPERT.slice(10)];
    });
    expect(realBlocks(p, p.expert_path)).toBe(true);
    expect(realBlocks(p, [...EXPERT.slice(0, 9), 3, 0, 0])).toBe(true);
  });
});

describe("plan 4a final fix B1", () => {
  const ATT = "COMBAT_DECLARE_ATTACKERS";
  const bears = (extra = {}) => card(4, "Grizzly Bears", extra);
  const sourced = { player: "expert" as const, card: "Bilbo" };
  const isLand = (r: Row) => (r.you ?? r.expert)?.kind === "land";
  const play = (id: number): Label => ({ action: "play_land", card: id });

  it("closes the attack Decision after the attackers node, so a later choice starts its own", () => {
    // Bilbo shape: attackers, then a sourced discard choice with no pass between.
    const board = view({ phase: ATT, expert: { hand: [card(10, "Island"), card(11, "Swamp")], battlefield: [bears()] } });
    const p = puzzle(
      [
        node(0, "attackers", board, [[0, { attackers: [4] }, 1]]),
        node(1, "discard", board, [[0, { cards: [10] }, 2], [1, { cards: [11] }, 2]], { source: sourced }),
        node(2, "end", view({ phase: ATT })),
      ],
      { expert_path: [0, 0] },
    );
    expect(decisions(p, [0, 0]).map((d) => [d.kind, d.name])).toEqual([["attack", "Attack"], ["choice", "your Bilbo's trigger"]]);
    expect(realBlocks(p, [0, 1])).toBe(true);
    const r = compare(p, [0, 1]);
    expect(r.blocksReal).toBe(true);
    expect(r.rows.find(isAttack)!.status).toBe("same");
    expect(r.rows.find((x) => x.expert?.kind === "choice")).toMatchObject({ status: "different", counted: true });
  });

  describe("an attack is graded only on the same board", () => {
    const mk = (counter: boolean) => {
      const state = (c: boolean) => view({ phase: ATT, expert: { battlefield: [bears(c ? { counters: { "+1/+1": 1 } } : {})] } });
      return puzzle(
        [
          node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]),
          node(1, "attackers", state(false), [[0, { attackers: [4] }, 3]]),
          node(2, "attackers", state(counter), [[0, { attackers: [4] }, 3]]),
          node(3, "end", view()),
        ],
        { expert_path: [0, 0] },
      );
    };

    it("compares attackers by identity and is ungraded when the boards differ", () => {
      const p = mk(true);
      expect(decisions(p, [1, 0])[0].details).toEqual(["your Grizzly Bears"]);
      const row = compare(p, [1, 0]).rows.find(isAttack)!;
      expect(row).toMatchObject({ status: "ungraded", counted: false, note: "Your board at the attack differs from the expert's" });
      expect(row.you && row.expert).toBeTruthy();
    });

    it("is graded as before on the same board", () => {
      expect(compare(mk(false), [1, 0]).rows.find(isAttack)).toMatchObject({ status: "same", counted: true });
    });
  });

  describe("a different land drop", () => {
    const hand = [land(1, "Plains"), land(2, "Swamp")];
    const options = (next: number): [number, Label, number][] => [[0, play(1), next], [1, play(2), next]];

    it("is one different row naming both lands", () => {
      const p = puzzle([node(0, "priority", view({ expert: { hand } }), options(1)), node(1, "end", view())], { expert_path: [0] });
      const rows = compare(p, [1]).rows.filter(isLand);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: "different", counted: true, note: "Expert: Plains; you: Swamp" });
    });

    it("pairs two land drops each in order", () => {
      const p = puzzle(
        [node(0, "priority", view({ expert: { hand } }), options(1)), node(1, "priority", view({ expert: { hand } }), options(2)), node(2, "end", view())],
        { expert_path: [0, 1] },
      );
      const rows = compare(p, [1, 0]).rows.filter(isLand);
      expect(rows.map((r) => r.status)).toEqual(["same", "same"]);
    });

    it("keeps different spells as two rows", () => {
      const spells = [card(1, "Shock"), card(2, "Bolt")];
      const p = puzzle(
        [node(0, "priority", view({ expert: { hand: spells } }), [[0, cast(1, "Shock"), 1], [1, cast(2, "Bolt"), 1]]), node(1, "end", view())],
        { expert_path: [0] },
      );
      expect(compare(p, [1]).rows.filter((r) => r.you || r.expert).map((r) => r.status).sort()).toEqual(["only_expert", "only_you"]);
    });
  });

  it("does not count a trigger order whose options order identical triggers", () => {
    const orders = (a: string[], b: string[]) =>
      [[0, { order: a.map((text) => ({ text })) }, 1], [1, { order: b.map((text) => ({ text })) }, 1]] as [number, Label, number][];
    const mk = (a: string[], b: string[]) => puzzle([node(0, "trigger_order", view(), orders(a, b)), node(1, "priority", view())], { expert_path: [0] });
    expect(compare(mk(["Lakeshore Apothecary (40): gain 1", "Lakeshore Apothecary (3): gain 1"], ["Lakeshore Apothecary (3): gain 1", "Lakeshore Apothecary (40): gain 1"]), [0]).rows[0]).toMatchObject({ status: "same", counted: false, note: "" });
    expect(compare(mk(["Apothecary (40): gain 1", "Bear (3): draw"], ["Bear (3): draw", "Apothecary (40): gain 1"]), [0]).rows[0].counted).toBe(true);
  });

  describe("a sourceless choice", () => {
    const mk = (stack: { name: string; controller: "expert"; targets: number[] }[]) =>
      puzzle([node(0, "discard", view({ stack }), [[0, { cards: [10] }, 1]]), node(1, "end", view())], { expert_path: [0] });

    it("is named after the spell on its own stack", () => {
      expect(decisions(mk([{ name: "Mind Rot", controller: "expert", targets: [] }]), [0])[0].name).toBe("your Mind Rot");
    });

    it("falls back to the node kind with an empty stack", () => {
      expect(decisions(mk([]), [0])[0].name).toBe("discard");
    });
  });

  describe("timing", () => {
    const hand = [card(3, "Shock", noCard)];
    const main = (id: number, phase: string) => node(id, "priority", view({ phase, expert: { hand } }), [[0, cast(3, "Shock"), 3]]);
    // The expert casts in `mine`, you in `yours`; `timing` is keyed by the cast's path position (1).
    const shock = (mine: string, yours: string, timing?: Record<string, string[]>) => {
      const p = puzzle(
        [node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]), main(1, mine), main(2, yours), node(3, "end", view())],
        { expert_path: [0, 0], ...(timing ? { timing } : {}) },
      );
      return compare(p, [1, 0]).rows.find((x) => (x.you ?? x.expert)?.kind === "cast")!;
    };
    const [ATT, BLK, FS, DMG] = ["COMBAT_DECLARE_ATTACKERS", "COMBAT_DECLARE_BLOCKERS", "COMBAT_FIRST_STRIKE_DAMAGE", "COMBAT_DAMAGE"];

    it("a timing outside the set is different", () => {
      const row = shock("MAIN1", "MAIN2", { "1": ["main1"] });
      expect(row).toMatchObject({ status: "different", counted: true });
      expect(row.note).toContain("Timing Difference: You cast it in main 2. The expert in main 1");
    });

    it("a timing inside a two-slot set is not compared", () => {
      const row = shock("MAIN1", ATT, { "1": ["main1", "before_blocks"] });
      expect(row.status).toBe("same");
      expect(row.note).toContain("timing not recorded: not compared");
    });

    it("after blocks is outside before-blocks removal", () => {
      const row = shock("MAIN1", BLK, { "1": ["main1", "before_blocks"] });
      expect(row.status).toBe("different");
      expect(row.note).toContain("The expert in main 1 or combat before blocks");
    });

    it("names an activation and reads adjacent combat slots as one span", () => {
      const act: Label = { action: "activate", card: 3, ability: 0 };
      const at = (id: number, phase: string) => node(id, "priority", view({ phase, expert: { battlefield: [card(3, "Prowler")] } }), [[0, act, 3]]);
      const p = puzzle(
        [node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]), at(1, "MAIN1"), at(2, "MAIN2"), node(3, "end", view())],
        { expert_path: [0, 0], timing: { "1": ["main1", "before_blocks", "blocks"] } },
      );
      const row = compare(p, [1, 0]).rows.find((x) => (x.you ?? x.expert)?.kind === "activate")!;
      expect(row.note).toBe("Timing Difference: You activated it in main 2. The expert in main 1 or combat before damage");
    });

    it("spans name their bounds, and a first-strike step between two slots splits them", () => {
      const expertIn = (row: { note: string }) => row.note.split("The expert in ")[1];
      expect(expertIn(shock("MAIN1", "MAIN2", { "1": ["before_blocks", "blocks", "after_damage"] }))).toBe("combat");
      expect(expertIn(shock("MAIN1", "MAIN2", { "1": ["blocks", "after_damage"] }))).toBe("combat after blocks");
      expect(expertIn(shock("MAIN1", "MAIN2", { "1": ["main1", "blocks"] }))).toBe("main 1 or combat between blocks and damage");
      // This puzzle has a first-strike step, and the expert's play didn't fit it.
      expect(expertIn(shock(FS, "MAIN2", { "1": ["before_blocks", "blocks", "after_damage"] }))).toBe("combat before damage or combat after damage");
    });

    it("the three after-blocks slots differ", () => {
      const slots = [[BLK, "blocks"], [FS, "first_strike"], [DMG, "after_damage"]];
      for (const [mine, a] of slots)
        for (const [yours, b] of slots) if (a !== b) expect(shock(mine, yours, { "1": [a] }).status).toBe("different");
    });

    it("a file without timing proves nothing", () => {
      const row = shock("MAIN1", "MAIN2");
      expect(row).toMatchObject({ status: "same", counted: true });
      expect(row.note).toBe("your Shock (timing not recorded: not compared)") // led by the play it is about;
    });

    it("why holds the timing text alone", () => {
      expect(shock("MAIN1", "MAIN2", { "1": ["main1"] }).why).toBe("Timing Difference: You cast it in main 2. The expert in main 1");
      expect(shock("MAIN1", "MAIN2").why).toBe("(timing not recorded: not compared)");
    });

    it("says nothing when the slots are equal", () => {
      expect(shock("MAIN1", "MAIN1", { "1": ["main1", "main2"] }).note).toBe("");
      expect(shock("COMBAT_BEGIN", ATT, { "1": ["before_blocks"] }).note).toBe("");
    });

    it("a phase with no slot gets no timing rule", () => {
      expect(shock("UPKEEP", "MAIN1", { "1": ["main1"] }).status).toBe("same");
    });

    it("keeps the timing note beside the difference of a row already different", () => {
      // A priority decision has no details of its own: the targets chosen inside the cast are what differ.
      const board = view({ expert: { hand }, opponent: { battlefield: [card(30, "Imp"), card(31, "Sprite")] } });
      const at = (id: number, phase: string, next: number) => node(id, "priority", { ...board, phase }, [[0, cast(3, "Shock"), next]]);
      const aim = (id: number, target: number) => node(id, "targets", board, [[0, { targets: [target] }, 5]]);
      const p = puzzle(
        [node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]), at(1, "MAIN1", 3), at(2, "MAIN2", 4), aim(3, 30), aim(4, 31), node(5, "end", view())],
        { expert_path: [0, 0, 0], timing: { "1": ["main1"] } },
      );
      const row = compare(p, [1, 0, 0]).rows.find((x) => (x.you ?? x.expert)?.kind === "cast")!;
      expect(row.status).toBe("different");
      expect(row.note).toMatch(/^Expert: .*; you: .* Timing Difference: You cast it in main 2. The expert in main 1$/);
    });

    it("never overrides ungraded", () => {
      const seen = [card(3, "Shock", noCard), { ...card(9, "Bolt"), sampled: true }];
      const m = (id: number, phase: string) => node(id, "priority", view({ phase, expert: { hand: seen } }), [[0, cast(9, "Bolt"), 3]]);
      const p = puzzle(
        [node(0, "priority", view(), [[0, pass, 1], [1, pass, 2]]), m(1, "MAIN1"), m(2, "MAIN2"), node(3, "end", view())],
        { expert_path: [0, 0], timing: { "1": ["main1"] } },
      );
      const row = compare(p, [1, 0]).rows.find((x) => (x.you ?? x.expert)?.kind === "cast")!;
      expect(row).toMatchObject({ status: "ungraded", counted: false });
    });

    // Two copies of a card cast in different slots: each of your casts pairs with the expert's in its own slot.
    describe("two copies", () => {
      const bears = [card(3, "Bear", noCard), card(4, "Bear", noCard)];
      const at = (id: number, phase: string, c: number, next: number, more: [number, Label, number][] = []) =>
        node(id, "priority", view({ phase, expert: { hand: bears } }), [[0, cast(c, "Bear"), next], ...more]);
      const p = puzzle(
        [at(0, "MAIN1", 3, 1, [[1, pass, 2]]), at(1, "MAIN2", 4, 3), at(2, "MAIN2", 4, 3), node(3, "end", view())],
        { expert_path: [0, 0], timing: { "0": ["main1"], "1": ["main2"] } },
      );
      const casts = (path: number[]) => compare(p, path).rows.filter((r) => (r.you ?? r.expert)?.kind === "cast");

      it("pair by slot", () => expect(casts([0, 0]).map((r) => r.status)).toEqual(["same", "same"]));
      it("pairs your lone main-2 copy with the expert's main-2 copy", () =>
        expect(casts([1, 0]).map((r) => [r.status, r.you ? "you" : "-"])).toEqual([["only_expert", "-"], ["same", "you"]]));
    });
  });

  it("an uncompared scry row reads not graded", () => {
    const p = puzzle(
      [node(0, "scry", view(), [[0, { top: [10], bottom: [11] }, 1], [1, { top: [11], bottom: [10] }, 1]]), node(1, "end", view())],
      { expert_path: [0], uncompared: [0] },
    );
    expect(compare(p, [1]).rows[0]).toMatchObject({ status: "ungraded", counted: false, note: "The real game didn't record this choice" });
  });
});

describe("alike options", () => {
  // A targets node over two near-identical cards; the expert took option 0, the user takes option 1.
  const alikePuzzle = (alike?: number[][]) =>
    puzzle(
      [
        node(0, "priority", view({ expert: { hand: [card(3, "Shock", noCard)], battlefield: [land(11)] } }), [[0, cast(3, "Shock"), 1]]),
        node(1, "targets", view({ opponent: { battlefield: [card(30, "Imp"), card(31, "Sprite")] } }), [[0, { targets: [30] }, 2], [1, { targets: [31] }, 2]], alike ? { alike } : {}),
        node(2, "end", view()),
      ],
      { expert_path: [0, 0] },
    );

  it("an alike pick compares as the same decision", () => {
    const result = compare(alikePuzzle([[0, 1]]), [0, 1]);
    expect(result.rows[0]).toMatchObject({ status: "same", counted: true, note: "Either is reasonable: these are alike" });
    expect(result.matched).toBe(1);
  });

  it("alike is optional", () => {
    expect(compare(alikePuzzle(), [0, 1]).rows[0].status).toBe("different");
  });
});

describe("uncompared choices", () => {
  const ATT = "COMBAT_DECLARE_ATTACKERS";
  const [bears, wolf] = [(extra = {}) => card(4, "Grizzly Bears", extra), (extra = {}) => card(5, "Wolf", extra)];
  const attackers = (id: number, on: number, next: number) =>
    node(id, "attackers", view({ phase: ATT, expert: { battlefield: [bears(on === 4 ? { counters: { P1P1: 1 } } : {}), wolf(on === 5 ? { counters: { P1P1: 1 } } : {})] } }), [[0, { attackers: [4, 5] }, next]]);
  const both = view({ expert: { hand: [card(3, "Meal", noCard)], battlefield: [bears(), wolf()] } });
  // Meager Meal's shape: the counter target is a targets node inside the cast; the expert put it on the Bears (option 0).
  const meal = (extra: Partial<Puzzle> = {}) =>
    puzzle(
      [
        node(0, "priority", both, [[0, cast(3, "Meal"), 1]]),
        node(1, "targets", both, [[0, { targets: [4] }, 2], [1, { targets: [5] }, 3]]),
        attackers(2, 4, 4),
        attackers(3, 5, 4),
        node(4, "end", view()),
      ],
      { expert_path: [0, 0, 0], uncompared: [1], guessed: ["counter_target"], ...extra },
    );

  it("splits the expert's uncompared choice out of the cast and pairs the user's with it, ungraded", () => {
    const p = meal();
    expect(decisions(p, [0, 0, 0]).map((d) => [d.name, d.ungraded])).toEqual([["your Meal", undefined], ["your Meal", "uncompared"], ["Attack", undefined]]);
    const r = compare(p, [0, 1, 0]);
    expect(r.rows.map((x) => [x.status, x.counted])).toEqual([["same", true], ["ungraded", false], ["same", true], ["ungraded", false]]);
    expect(r.rows[1]).toMatchObject({ note: "The real game didn't record this choice" });
    expect(r.rows[1].you && r.rows[1].expert).toBeTruthy();
  });

  it("keeps the attack ungraded after a different counter unless the puzzle guessed the counter", () => {
    expect(compare(meal({ guessed: undefined }), [0, 1, 0]).rows[2].status).toBe("ungraded");
  });

  it("is ungraded, not Only you, when one side has no such choice", () => {
    const p = meal();
    const r = compare(p, [0]);
    expect(r.rows.map((x) => x.status)).toEqual(["same", "ungraded", "only_expert", "ungraded"]);
  });

  // A choice made while casting is named by the spell: Forge stacks the spell after its targets, so the node's own stack
  // is empty, and the nth "targets" of any spell would otherwise pair across lines.
  it("names a casting-time choice by its spell, so another spell's target stays graded", () => {
    const s = view({ expert: { hand: [card(3, "Meal", noCard), card(4, "Shock", noCard)], battlefield: [land(11)] }, opponent: { battlefield: [card(30, "Imp"), card(31, "Sprite")] } });
    const aim = (next: number) => [[0, { targets: [30] }, next], [1, { targets: [31] }, next]] as [number, Label, number][];
    const p = puzzle(
      [
        node(0, "priority", s, [[0, cast(3, "Meal"), 1], [1, cast(4, "Shock"), 2]]),
        node(1, "targets", s, aim(9)),
        node(2, "targets", s, aim(3)),
        node(3, "priority", s, [[0, cast(3, "Meal"), 4]]),
        node(4, "targets", s, [[0, { targets: [30] }, 9]]),
        node(9, "end", view()),
      ],
      { expert_path: [0, 0], uncompared: [1] },
    );
    const ds = decisions(p, [1, 0, 0, 0]);
    expect(ds.map((d) => [d.name, d.ungraded])).toEqual([["your Shock", undefined], ["your Meal", undefined], ["your Meal", "uncompared"]]);
    expect(ds[0].details).toEqual(["Target the opponent's Imp"]);
  });

  it("names a resolution choice by the item that resolved, not the bottom of the stack", () => {
    const stack = (...names: [string, "expert" | "opponent"][]) => names.map(([name, controller]) => ({ name, controller, targets: [] }));
    const at = (...names: [string, "expert" | "opponent"][]) => view({ stack: stack(...names), expert: { hand: [land(10)] }, opponent: { battlefield: [card(30, "Imp")] } });
    const aim = (next: number) => [[0, { targets: [30] }, next]] as [number, Label, number][];
    const p = puzzle(
      [
        node(0, "priority", at(["Shock", "expert"], ["Bolt", "opponent"]), [[0, pass, 1], [1, pass, 2], [2, { action: "play_land", card: 10 }, 3]]),
        node(1, "targets", at(["Bolt", "opponent"]), aim(9)),
        node(2, "targets", at(["Bolt", "opponent"]), aim(9)),
        node(3, "targets", at(["Bolt", "opponent"]), aim(9)),
        node(9, "end", view()),
      ],
      { expert_path: [0, 0], uncompared: [1] },
    );
    expect(decisions(p, [0, 0]).map((d) => [d.name, d.ungraded])).toEqual([["your Shock", "uncompared"]]);
    expect(decisions(p, [1, 0]).map((d) => [d.name, d.ungraded])).toEqual([["your Shock", "uncompared"]]);
    expect(decisions(p, [2, 0]).map((d) => [d.name, d.ungraded])).toEqual([["your Mountain", undefined]]); // not split out: the choice stays with the land play
  });

  it("leaves the discard it followed graded: a different counter is no difference, a different discard is", () => {
    // Long Lake Nuisance's shape: the cast takes a discard, then the trigger's counter target.
    const s = view({ expert: { hand: [card(3, "Nuisance", noCard), card(6, "Island"), card(7, "Swamp")], battlefield: [bears(), wolf()] } });
    const p = puzzle(
      [
        node(0, "priority", s, [[0, cast(3, "Nuisance"), 1]]),
        node(1, "discard", s, [[0, { cards: [6] }, 2], [1, { cards: [7] }, 2]]),
        node(2, "targets", s, [[0, { targets: [4] }, 3], [1, { targets: [5] }, 3]], { source: { player: "expert", card: "Bard" } }),
        node(3, "end", view()),
      ],
      { expert_path: [0, 0, 0], uncompared: [2], guessed: ["counter_target"] },
    );
    expect(compare(p, [0, 0, 1]).rows.slice(0, 2).map((x) => x.status)).toEqual(["same", "ungraded"]);
    expect(compare(p, [0, 1, 0]).rows.slice(0, 2).map((x) => x.status)).toEqual(["different", "ungraded"]);
  });
});

// A cast's name covers only the choices made inside it. Whatever comes after is named by its own item.
describe("a choice is named by its own item once its cast has ended", () => {
  const [DAMAGE, END, MAIN] = ["COMBAT_DAMAGE", "END_OF_TURN", "MAIN1"];
  const item = (name: string) => ({ name, controller: "expert" as const, targets: [] });
  const aim = (next: number) => [[0, { targets: [4] }, next]] as [number, Label, number][];
  const at = (phase: string, ...stack: ReturnType<typeof item>[]) =>
    view({ phase, stack, expert: { hand: [card(3, "Meal", noCard), land(10), card(6, "Island"), card(7, "Swamp")], battlefield: [card(4, "Grizzly Bears")] } });

  it("names a combat discard after an attack by its trigger, not the main 1 spell", () => {
    const [m, d] = [at(MAIN), at(DAMAGE, item("Bilbo"))];
    const p = puzzle(
      [
        node(0, "priority", m, [[0, cast(3, "Meal"), 1]]),
        node(1, "discard", m, [[0, { cards: [6] }, 2]]),
        node(2, "attackers", at("COMBAT_DECLARE_ATTACKERS"), [[0, { attackers: [] }, 3]]),
        node(3, "discard", d, [[0, { cards: [6] }, 9], [1, { cards: [7] }, 9]]),
        node(9, "end", view()),
      ],
      { expert_path: [0, 0, 0, 0] },
    );
    expect(decisions(p, [0, 0, 0, 0]).map((x) => x.name)).toEqual(["your Meal", "Attack", "your Bilbo"]);
    const row = compare(p, [0, 0, 0, 1]).rows.find((r) => (r.you ?? r.expert)?.name === "your Bilbo")!;
    expect([row.status, !!row.you, !!row.expert]).toEqual(["different", true, true]);
  });

  // The expert's choice after the cast is uncompared. A second choice of the cast on the user's line shares the
  // cast's name, so it must stay graded: the first one's key is its own item's.
  const uncompared = (later: PuzzleNode, between: PuzzleNode[]) =>
    puzzle(
      [
        node(0, "priority", at(MAIN), [[0, cast(3, "Meal"), 1]]),
        node(1, "targets", at(MAIN), [[0, { targets: [4] }, between.length ? 2 : 4], [1, { targets: [4] }, 5]]),
        ...between,
        later,
        node(5, "targets", at(MAIN), aim(9)),
        node(9, "end", view()),
      ],
      { expert_path: between.length ? [0, 0, 0, 0] : [0, 0, 0], uncompared: [between.length ? 3 : 2] },
    );
  const userSecond = (p: Puzzle) => decisions(p, [0, 1, 0]).map((x) => [x.name, x.ungraded]);

  it("names a landfall choice by its trigger, since a land play ends the cast", () => {
    const p = uncompared(node(4, "targets", at(MAIN, item("Landfall")), aim(9)), [node(2, "priority", at(MAIN), [[0, { action: "play_land", card: 10 }, 4]])]);
    expect(decisions(p, [0, 0, 0, 0]).map((x) => [x.name, x.ungraded])).toEqual([["your Meal", undefined], ["your Mountain", undefined], ["your Landfall", "uncompared"]]);
    expect(userSecond(p)).toEqual([["your Meal", undefined]]);
  });

  it("names an end-step trigger's choice by itself, since the phase moved on", () => {
    const p = uncompared(node(4, "targets", at(END, item("Delayed")), aim(9)), []);
    expect(decisions(p, [0, 0, 0]).map((x) => [x.name, x.ungraded])).toEqual([["your Meal", undefined], ["your Delayed", "uncompared"]]);
    expect(userSecond(p)).toEqual([["your Meal", undefined]]);
  });

  it("keeps a creature's own enter-the-battlefield choice in its cast, in the same phase", () => {
    const p = puzzle(
      [
        node(0, "priority", at(MAIN), [[0, cast(3, "Meal"), 1]]),
        node(1, "discard", at(MAIN, item("Meal")), [[0, { cards: [6] }, 9], [1, { cards: [7] }, 9]]),
        node(9, "end", view()),
      ],
      { expert_path: [0, 0] },
    );
    expect(decisions(p, [0, 0]).map((x) => x.name)).toEqual(["your Meal"]);
    expect(compare(p, [0, 1]).rows[0].status).toBe("different");
  });
});

describe("a cast made in response", () => {
  it("names its own targets by the spell, though the answered item is still the stack top", () => {
    const s = view({ stack: [{ name: "Goblin", controller: "opponent", targets: [] }], expert: { hand: [card(3, "Meal", noCard)], battlefield: [card(4, "Grizzly Bears")] } });
    const p = puzzle(
      [
        node(0, "priority", s, [[0, cast(3, "Meal"), 1]]),
        node(1, "targets", s, [[0, { targets: [4] }, 9]]),
        node(9, "end", view()),
      ],
      { expert_path: [0, 0], uncompared: [1] },
    );
    expect(decisions(p, [0, 0]).map((d) => [d.name, d.ungraded])).toEqual([["your Meal", undefined], ["your Meal", "uncompared"]]);
  });
});

describe("simulated blocks that match the real ones count as real", () => {
  const [ATT, BLK] = ["BEGIN_COMBAT", "DECLARE_BLOCKERS"];
  const [ATTACKER, BLOCKER, ELK] = [4, 30, 10];
  type Line = { cast?: "main1" | "main2"; blockers?: number[]; oppLife?: number; blockerDies?: boolean };
  const elk = () => card(ELK, "Elk", { sick: true });
  // One chain per line: [main 1 node (+ the cast's own node)], attackers, blockers, main 2, end. The elk is in hand until cast, so
  // a line that cast it before combat has a different board at the attack than one that casts it after.
  function chain(base: number, line: Line): PuzzleNode[] {
    const board = (phase: string, inPlay: boolean, extra: Partial<ReturnType<typeof view>> = {}, dies = false, over = dies) =>
      view({
        phase,
        ...extra,
        expert: { hand: inPlay ? [] : [elk()], battlefield: [card(ATTACKER, "Bears"), ...(inPlay ? [elk()] : [])] },
        opponent: { life: over ? line.oppLife ?? 20 : 20, battlefield: dies ? [] : [card(BLOCKER, "Wolf")], graveyard: dies ? [card(BLOCKER, "Wolf")] : [] },
      });
    const play = (n: number, phase: string, to: number, doCast: boolean) =>
      node(n, "priority", board(phase, false), [[0, doCast ? cast(ELK, "Elk") : pass, to]]);
    const pre = line.cast === "main1";
    const post = line.cast === "main2";
    const [att, blk, m2, end] = [base + 2, base + 3, base + 4, base + 5];
    const blockers = line.blockers ?? [];
    return [
      play(base, "MAIN1", pre ? base + 1 : att, pre),
      node(base + 1, "priority", board("MAIN1", true), [[0, pass, att]]),
      node(att, "attackers", board(ATT, pre), [[0, { attackers: [ATTACKER] }, blk]]),
      node(blk, "priority", board(BLK, pre, { combat: [{ attacker: ATTACKER, blockers }] }), [[0, pass, m2]]),
      node(m2, "priority", board("MAIN2", pre, {}, line.blockerDies, true), [[0, post ? cast(ELK, "Elk") : pass, end]]),
      node(end, "end", board("CLEANUP", pre || post, {}, line.blockerDies, true)),
    ];
  }
  // Root passes into the expert's chain (option 0) or the user's (option 1). The expert's cast, when it has one, is path position 1.
  function build(expert: Line, you: Line, fits?: string[]) {
    const p = puzzle(
      [node(0, "priority", view(), [[0, pass, 100], [1, pass, 200]]), ...chain(100, expert), ...chain(200, you)],
      { expert_path: expert.cast === "main1" ? [0, 0, 0, 0, 0, 0] : [0, 0, 0, 0, 0], ...(fits ? { timing: { "1": fits } } : {}) },
    );
    const path = you.cast === "main1" ? [1, 0, 0, 0, 0, 0] : [1, 0, 0, 0, 0];
    return { p, path, r: compare(p, path) };
  }
  const notCounted = (rows: Row[]) => rows.filter((x) => /Not Counted/.test(x.note));
  const castRow = (rows: Row[]) => rows.find((x) => (x.you ?? x.expert)?.kind === "cast")!;

  it("the board at the attack differs but the attack, the blocks and how combat ended match: real, and nothing is Not Counted", () => {
    const { p, path, r } = build({ cast: "main1" }, { cast: "main2" }, ["main1"]);
    expect(realBlocks(p, path)).toBe(true);
    expect(r.blocksReal).toBe(true);
    expect(notCounted(r.rows)).toEqual([]);
    expect(castRow(r.rows)).toMatchObject({ status: "different", counted: true });
    expect([r.matched, r.total]).toEqual([1, 2]);
  });

  it("the same board and blocks but a different life total is simulated", () => {
    const { p, path } = build({ cast: "main1" }, { cast: "main1", oppLife: 14 });
    expect(realBlocks(p, path)).toBe(false);
  });

  it("the same board and blocks but a different creature dying is simulated", () => {
    const { p, path } = build({ cast: "main1" }, { cast: "main1", blockerDies: true });
    expect(realBlocks(p, path)).toBe(false);
  });

  it("different blocks are simulated", () => {
    const { p, path } = build({}, { blockers: [BLOCKER] });
    expect(realBlocks(p, path)).toBe(false);
  });

  it("different attackers are simulated", () => {
    const p = build({}, {}).p;
    p.nodes.find((n) => n.id === 202)!.options[0].label = { attackers: [] };
    expect(realBlocks(p, [1, 0, 0, 0, 0])).toBe(false);
  });

  it("Not Counted blames the attack, not the blocks, when the two lines attacked differently", () => {
    const { p } = build({ cast: "main2" }, { cast: "main2" });
    p.nodes.find((n) => n.id === 202)!.options[0].label = { attackers: [] };
    const late = castRow(compare(p, [1, 0, 0, 0, 0]).rows);
    expect(late.counted).toBe(false);
    expect(late.why).toMatch(/(^|\n)Not Counted: it came after a different attack from the expert's$/);
  });

  describe("when the blocks differ, a row drops out only if both lines played it after the attack", () => {
    const diff = { blockers: [BLOCKER], oppLife: 20 };
    it("expert before combat, you after: counted, and Different on a proven timing", () => {
      const { r } = build({ cast: "main1" }, { cast: "main2", ...diff }, ["main1"]);
      expect(castRow(r.rows)).toMatchObject({ status: "different", counted: true });
      expect(notCounted(r.rows)).toEqual([]);
    });

    it("both after: Not Counted", () => {
      const { r } = build({ cast: "main2" }, { cast: "main2", ...diff }, ["main2"]);
      expect(castRow(r.rows)).toMatchObject({ counted: false });
      expect(castRow(r.rows).note).toMatch(/(^|\n)Not Counted: it came after different blocks from the expert's$/);
    });

    it("you before combat, the expert after: counted", () => {
      const { r } = build({ cast: "main2" }, { cast: "main1", ...diff }, ["main2"]);
      expect(castRow(r.rows).counted).toBe(true);
    });

    it("a play on one side only: counted", () => {
      const { r } = build({}, { cast: "main2", ...diff });
      expect(castRow(r.rows)).toMatchObject({ status: "only_you", counted: true });
    });

    // A cast at the blockers step (node base + 3) is a play during combat: after the attack, before main 2.
    const duringCombat = (side: "you" | "expert", line: Line) => {
      const { p, path, r } = build({}, { ...line, ...diff });
      const n = p.nodes.find((x) => x.id === (side === "you" ? 203 : 103))!;
      n.options[0] = { ...n.options[0], label: { action: "cast", card: ELK } };
      return compare(p, side === "you" ? path : [1, 0, 0, 0, 0]);
    };

    it("a play on one side only, made during combat: Not Counted", () => {
      const mine = duringCombat("you", {});
      const row = mine.rows.find((x) => x.status === "only_you")!;
      expect(row).toMatchObject({ counted: false });
      expect(row.note).toMatch(/(^|\n)Not Counted: it came after different blocks from the expert's$/);
      const theirs = duringCombat("expert", {});
      expect(theirs.rows.find((x) => x.status === "only_expert" && x.expert?.phase === BLK)).toMatchObject({ counted: false });
    });

    it("a play on one side only, made during combat, counts when the blocks were real", () => {
      const { p, path } = build({}, {});
      const n = p.nodes.find((x) => x.id === 203)!;
      n.options[0] = { ...n.options[0], label: { action: "cast", card: ELK } };
      expect(compare(p, path).rows.find((x) => x.status === "only_you")).toMatchObject({ counted: true });
    });
  });
});

describe("real blocks are read from the steps", () => {
  it("a line that ends at its attack has its blocks only in the attack edge's steps; different ones are simulated", () => {
    const [A, W, W2] = [4, 30, 31];
    const board = (phase: string) => view({ phase, expert: { battlefield: [card(A, "Bears")] }, opponent: { battlefield: [card(W, "Wolf"), card(W2, "Elk")] } });
    const p = puzzle(
      [node(0, "attackers", board("BEGIN_COMBAT"), [[0, { attackers: [A] }, 1], [1, { attackers: [A] }, 1]]), node(1, "end", board("COMBAT_END"))],
      { expert_path: [0] },
    );
    const blockedBy = (id: number): RunStep[] => [{ kind: "blockers", diff: { phase: "DECLARE_BLOCKERS", combat: [{ attacker: A, blockers: [id] }] } }];
    p.nodes[0].options[0].steps = blockedBy(W);
    p.nodes[0].options[1].steps = blockedBy(W2);
    expect(realBlocks(p, [1])).toBe(false);
    p.nodes[0].options[1].steps = blockedBy(W);
    expect(realBlocks(p, [1])).toBe(true);
  });
});

describe("labelIds", () => {
  it("reads an attack at a planeswalker: the attacker and the planeswalker", () => {
    expect(labelIds({ attackers: [4, 5], at: { "4": 9 } })).toEqual(new Set([4, 5, 9]));
  });
});
