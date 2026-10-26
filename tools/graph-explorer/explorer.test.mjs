import test from "node:test";
import assert from "node:assert/strict";
import ex from "./explorer.js";

const card = (id, name, extra = {}) => ({ id, name, tapped: false, sick: false, counters: {}, damage: 0, power: 0, toughness: 0, token: false, ...extra });
const state = {
  turn: 2, phase: "MAIN1", active: "expert",
  expert: { life: 20, lands_played: 1, pool: ["R"], hand: [card(1, "Tst Bear", { power: 2, toughness: 2 })],
    battlefield: [card(2, "Tst Giant", { power: 3, toughness: 3 })], graveyard: [], exile: [], library: [card(9, "Tst Wastes"), card(10, "Tst Wastes")] },
  opponent: { life: 18, lands_played: 0, pool: [], hand: [{ id: 20, hidden: true }], battlefield: [card(3, "Tst Wall")], graveyard: [], exile: [], library: [{ id: 21, hidden: true }] },
  stack: [{ name: "Tst Bolt", controller: "expert", targets: [3, "opponent"] }],
  combat: [{ attacker: 2, blockers: [3] }],
};
const idx = ex.cardIndex(state);

test("labels show card names", () => {
  assert.equal(ex.renderLabel({ action: "cast", card: 1, ability: "Tst Bear - Creature 2 / 2" }, idx), "cast Tst Bear");
  assert.equal(ex.renderLabel({ action: "pass" }, idx), "pass");
  assert.equal(ex.renderLabel({ targets: [3] }, idx), "targets: Tst Wall");
  assert.equal(ex.renderLabel({ attackers: [2, 1] }, idx), "attackers: Tst Giant, Tst Bear");
  assert.equal(ex.renderLabel({ attackers: [] }, idx), "attackers: (none)");
  assert.equal(ex.renderLabel({ assign: { 2: 1, 3: 3, opponent: 2 } }, idx), "assign: Tst Giant 1, Tst Wall 3, opponent 2");
  assert.equal(ex.renderLabel({ use: [{ card: 2, ability: "{T}: Add {R}." }] }, idx), "use: Tst Giant ({T}: Add {R}.)");
});

test("an unknown ID is shown as #id, never dropped", () => {
  assert.equal(ex.renderLabel({ action: "cast", card: 99 }, idx), "cast #99");
  assert.equal(ex.renderLabel({ cards: [99, 1] }, idx), "cards: #99, Tst Bear");
  assert.equal(ex.cardName(idx, 20), "#20");
});

test("card lines", () => {
  assert.equal(ex.cardLine(card(2, "Tst Giant", { power: 3, toughness: 3 })), "Tst Giant 3/3");
  const full = card(2, "Tst Giant", { tapped: true, sick: true, power: 3, toughness: 4, damage: 1, counters: { P1P1: 2 }, keywords: ["Flying", "Reach"], attached_to: 3 });
  assert.equal(ex.cardLine(full, idx), "Tst Giant 3/4 [tapped, sick, damage 1, P1P1 x2, Flying, Reach, attached to Tst Wall]");
  assert.equal(ex.cardLine(card(1, "Tst Land")), "Tst Land");
  assert.equal(ex.cardLine({ id: 5, name: "Tst Rule", text: ["no blocks"], affects: [3, "expert"] }, idx), "Tst Rule [no blocks; affects Tst Wall, expert]");
});

test("attachments and effects show on the host", () => {
  const aura = card(4, "Tst Aura", { attached_to: 2 });
  const s = { ...state, expert: { ...state.expert, battlefield: [state.expert.battlefield[0], aura] } };
  const lines = ex.boardLines(s);
  assert.ok(lines.some((l) => l.includes("Tst Giant 3/3 [with Tst Aura]")));
});

test("board shows counts for hidden zones and the stack and combat", () => {
  const text = ex.boardLines(state).join("\n");
  assert.match(text, /library: 2 cards/);
  assert.match(text, /hand: 1 card\b/);
  assert.doesNotMatch(text, /Tst Wastes/);
  assert.match(text, /life 20/);
  assert.match(text, /pool: R/);
  assert.match(text, /Tst Bolt.*Tst Wall, opponent/);
  assert.match(text, /Tst Giant blocked by Tst Wall/);
});

test("non-complete status warns; empty nodes stop", () => {
  const n = { id: 0, path: [], kind: "end", phase: "END", state, options: [] };
  assert.equal(ex.checkGraph({ status: "complete", reason: null, nodes: [n], root: 0 }).warning, null);
  assert.match(ex.checkGraph({ status: "too_large", reason: "x", nodes: [n], root: 0 }).warning, /debug only: not a complete graph/);
  const stop = ex.checkGraph({ status: "rejected", reason: "bad_request", nodes: [], root: 0 });
  assert.equal(stop.stop, true);
  assert.match(stop.warning, /bad_request/);
  assert.equal(ex.checkGraph({ nodes: [n], root: 5 }).stop, true);
  assert.equal(ex.checkGraph(null).stop, true);
});

test("option rows mark visited and merging children", () => {
  const nodes = [
    { id: 0, options: [{ label: { action: "pass" }, child: 1 }, { label: { action: "pass" }, child: 2 }] },
    { id: 1, options: [{ label: { action: "pass" }, child: 2 }] },
    { id: 2, kind: "end", options: [] },
  ];
  const g = ex.indexGraph(nodes);
  assert.equal(g.indegree.get(2), 2);
  const row = ex.optionRow(g.byId.get(0).options[1], g, idx, new Set([2]));
  assert.match(row, /node 2 \(end\).*visited.*merges/);
});

test("history back and forward", () => {
  let h = ex.newHistory(0);
  h = ex.visit(h, 1);
  h = ex.visit(h, 2);
  assert.equal(ex.current(h), 2);
  h = ex.back(h);
  assert.equal(ex.current(h), 1);
  h = ex.forward(h);
  assert.equal(ex.current(h), 2);
  h = ex.forward(h);
  assert.equal(ex.current(h), 2);
  h = ex.back(ex.back(h));
  h = ex.back(h);
  assert.equal(ex.current(h), 0);
  h = ex.visit(ex.back(ex.visit(h, 5)), 7);
  assert.deepEqual(h.ids, [0, 7]);
  assert.equal(ex.current(ex.visit(h, 7)), 7);
});
