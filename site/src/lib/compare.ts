import { decisions, OPPONENT, type Decision } from "./decisions";
import { entries, events } from "./events";
import type { Puzzle, PuzzleNode, View } from "./puzzle";
import { SEATS, ZONES, cardKey, isCreature, phaseStep, slotList, slotOf, SLOT_TEXT, type Seat } from "./text";
import { applyStep, nodesOf } from "./walk";

export type Row = {
  status: "same" | "different" | "only_you" | "only_expert" | "noted" | "ungraded";
  you?: Decision;
  expert?: Decision;
  note: string;
  why: string; // the grading reasons within `note` alone: what the chips and the label already say is left out
  counted: boolean;
};

const landName = (d: Decision) => d.name.replace(/^(Play )?(your |the opponent's )?/, "");
const text = (d: Decision) => (d.outcome !== undefined ? d.outcome || "nothing happened" : d.shown.join(", ") || "nothing");

const VERB: Record<string, string> = { land: "Play ", cast: "Cast ", activate: "Activate " };
const onlyNote = (who: string, d: Decision) => `${who}: ${VERB[d.kind] ?? ""}${d.name}${text(d) === "nothing" || text(d) === "nothing happened" ? "" : ` (${text(d)})`}`;

const sameKind = (a: Decision, b: Decision) => a.kind === b.kind && a.name === b.name;
// A different land drop is one row: the land played is the whole decision, so names needn't match.
const sameLand = (a: Decision, b: Decision) => a.kind === "land" && b.kind === "land";
// An attack's defenders count when one side's accepted maps hold the other's own. A side with no defenders (its node offered
// no planeswalker) attacked the opponent with all of them.
const sameDefenders = (a: Decision, b: Decision) => {
  if (!a.defenders && !b.defenders) return true;
  const own = (d: Decision) => d.defenders ?? d.details.map((x) => `${x}>${OPPONENT}`).sort().join("\n");
  return (a.accepted ?? [own(a)]).includes(own(b)) || (b.accepted ?? [own(b)]).includes(own(a));
};
const equal = (a: Decision, b: Decision) =>
  sameKind(a, b) && a.outcome === b.outcome && JSON.stringify(a.details) === JSON.stringify(b.details) && sameDefenders(a, b);
const equalInSlot = (a: Decision, b: Decision) => equal(a, b) && slotOf(a.phase) === slotOf(b.phase);

const bothUncompared = (a: Decision, b: Decision) => a.ungraded === "uncompared" && b.ungraded === "uncompared" && a.name === b.name;

// Pairs by kind and name, never across names (except land drops). Equal ones first, preferring the same timing slot so
// two copies cast in different slots each find their own; two Shocks cast in swapped order still pair as "same". The
// rest then pair in order.
function pair(us: Decision[], es: Decision[]): Map<Decision, Decision> {
  const paired = new Map<Decision, Decision>();
  const taken = new Set<Decision>();
  for (const match of [bothUncompared, equalInSlot, equal, sameKind, sameLand])
    for (const u of us) {
      const e = paired.has(u) ? undefined : es.find((x) => !taken.has(x) && match(u, x));
      if (e) [paired.set(u, e), taken.add(e)];
    }
  return paired;
}

const [ATTACKERS, BLOCKERS] = [phaseStep("DECLARE_ATTACKERS"), phaseStep("DECLARE_BLOCKERS")];
const phaseOf = (n: PuzzleNode) => phaseStep(n.phase ?? n.state.phase);

// Blocks are compared as cards, not node IDs, so a different land tapped earlier doesn't make them differ. A line that ends at its attack has no node past the blocks, only the attack edge's blockers step, so the blocks are read
// from the steps' views, as the Reveal's footnote reads them from its frames (`blockKey` is the one reading both).
export const blockKey = (v?: View) => JSON.stringify(v?.combat.flatMap((c) => c.blockers.map((b) => `${cardKey(v, c.attacker)} < ${cardKey(v, b)}`)).sort() ?? []);

// The steps come first; a puzzle whose edges carry none falls back on the first node at the blockers step or later (the
// declare-attackers node can show attackers with `blockers: []` before any block exists).
function blocksOf(nodes: PuzzleNode[], path: number[], attack: Decision): string {
  for (let i = attack.step; i < path.length; i++) {
    let v = nodes[i].state;
    for (const s of nodes[i].options.find((o) => o.index === path[i])?.steps ?? []) if (((v = applyStep(v, s)), s.kind === "blockers")) return blockKey(v);
  }
  return blockKey(nodes.slice(attack.step + 1).find((x) => phaseOf(x) >= BLOCKERS && x.state.combat.length)?.state);
}

const minus = (a: string[], b: string[]) => {
  const rest = [...b];
  return a.filter((x) => rest.indexOf(x) < 0 || (rest.splice(rest.indexOf(x), 1), false));
};
const list = (h: string[]) => (h.length ? h.join(", ") : "nothing");

// Never silently absent (user, 2026-11-01): where the user's held-up plays aren't known, the row says so.
function heldRow(p: Puzzle, end: PuzzleNode): Row {
  const row = (status: Row["status"], note: string, counted = false): Row => ({ status, note, why: note, counted });
  const expert = p.held_up;
  if (expert === null) {
    const unpriced = [...new Set([...p.held_unpriced, ...(end.held_unpriced ?? [])])];
    return row("ungraded", `Expert's held-up plays not graded${unpriced.length ? `. Couldn't price: ${unpriced.join(", ")}` : ""}`);
  }
  if (end.kind !== "end") return row("ungraded", "You locked in before the end of the turn");
  if (!end.held) return row("ungraded", "Your held-up plays weren't computed for this puzzle");
  // "Both held nothing" adds no free point.
  const counted = expert.length > 0;
  const [more, fewer] = [minus(end.held, expert), minus(expert, end.held)];
  if (!more.length && !fewer.length) return row("same", "", counted);
  // Holding up more is not wrong (user, 2026-11-02): the cast the user didn't make is what gets marked.
  if (!fewer.length) return row("noted", `You held up more: ${more.join(", ")}`);
  return row("different", `Expert held up: ${list(expert)}; you held up: ${list(end.held)}`, counted);
}

// A tapped land is ignored (which land paid is payment); a creature, mana rock or Treasure still counts. The view has
// no types, so the card data says what is a land; an animated land (it has power) still counts.
export function endKey(p: Puzzle, v: View): string {
  const flat = { ...v };
  for (const s of SEATS) {
    const side: Record<string, unknown> = { ...v[s] };
    for (const z of ZONES) side[z] = v[s][z].map((c) => (!isCreature(c) && c.name && p.cards[c.name]?.land ? { ...c, tapped: false } : c));
    flat[s] = side as View["expert"];
  }
  const facts = SEATS.map((s) => [v[s].life, v[s].library_count, [...v[s].pool].sort()]);
  return JSON.stringify([entries(flat).map((e) => `${e.seat}|${e.zone}|${e.desc}`).sort(), facts]);
}

// The step (nodes[i] to nodes[i + 1]) after which the attack has been declared and blocks are next, or the path's
// last step if it never gets past the Attackers step. The board at blocks is nodes[i]. Real nodes say
// COMBAT_DECLARE_ATTACKERS and the fixture's shorter names, so it reads phaseStep and never a phase string.
export function blocksStep(nodes: PuzzleNode[], attack: Decision): number {
  const next = nodes.findIndex((n, i) => i > attack.step && phaseOf(n) > ATTACKERS);
  return next < 0 ? nodes.length - 1 : next - 1;
}

const [END_COMBAT, MAIN2] = [phaseStep("COMBAT_END"), phaseStep("MAIN2")];

// How combat ended: who died and both life totals, read at the first node past the end of combat (main 2 or later,
// before any main 2 play). The end of the turn would let a main 2 drain or recast change what the combat did.
function combatEnd(nodes: PuzzleNode[], attack: Decision): string {
  const end = nodes.find((n, i) => i > attack.step && phaseOf(n) > END_COMBAT) ?? nodes[nodes.length - 1];
  const died = events(nodes[attack.step].state, end.state).filter((l) => / died$/.test(l)).sort();
  return JSON.stringify([died, SEATS.map((s) => end.state[s].life)]);
}

// Whether the opponent's blocks on this path count as the recorded ones (user, 2026-11-09): the same attack, each
// attacker blocked by the same cards, and the same creatures dead and the same life totals when combat ends. The rest of
// the board at blocks (hand, summoning-sick creatures, open mana) does not matter: when the blocks and their result
// match, it is the real game's combat whatever else differed. Null while there is no attack to judge, or none on the
// expert's line to compare with.
export function realBlocks(p: Puzzle, path: number[]): boolean | null {
  const attack = decisions(p, path).find((d) => d.kind === "attack");
  const expert = decisions(p, p.expert_path).find((d) => d.kind === "attack");
  if (!attack || !expert) return null;
  const [mine, theirs] = [path, p.expert_path].map((x) => nodesOf(p, x));
  return equal(attack, expert) && blocksOf(mine, path, attack) === blocksOf(theirs, p.expert_path, expert) && combatEnd(mine, attack) === combatEnd(theirs, expert);
}

const unrecorded = (...ds: Decision[]) => (ds.some((d) => d.ungraded === "uncompared") ? "The real game didn't record this choice" : "Involves a card the real game didn't show");

const UNRECORDED = "(timing not recorded: not compared)";

// A cast or activation made outside every slot the expert's play fits is a difference; one inside the set, or with no
// set recorded, is only labelled when its slot differs from the expert's own, since then nothing was compared.
function timingNote(p: Puzzle, you: Decision, expert: Decision): { note: string; outside?: true } {
  const [u, e] = [slotOf(you.phase), slotOf(expert.phase)];
  if (!["cast", "activate"].includes(you.kind) || !u || !e || u === e) return { note: "" };
  const fits = expert.fits;
  if (!fits || fits.includes(u)) return { note: UNRECORDED };
  const expertIn = slotList(fits, p.nodes.some((n) => slotOf(n.state.phase) === "first_strike"));
  return { note: `Timing Difference: You ${you.kind === "cast" ? "cast" : "activated"} it in ${SLOT_TEXT[u]}. The expert in ${expertIn}`, outside: true };
}

export function compare(p: Puzzle, userPath: number[]) {
  const [us, es] = [decisions(p, userPath), decisions(p, p.expert_path)];
  const [uNodes, eNodes] = [nodesOf(p, userPath), nodesOf(p, p.expert_path)];
  const [uAttack, eAttack] = [us.find((d) => d.kind === "attack"), es.find((d) => d.kind === "attack")];
  // A side that never declared attackers has no blocks to differ: its missing rows already say so.
  const blocksReal = realBlocks(p, userPath) ?? true;
  const sameAttack = !!uAttack && !!eAttack && equal(uAttack, eAttack);
  const late = (d: Decision | undefined, attack: Decision | undefined) => !blocksReal && !!d && !!attack && d.step > attack.step;

  const makeRow = (you?: Decision, expert?: Decision): Row => {
    let status: Row["status"];
    let note: string;
    let why = "";
    if (you && expert) {
      const boards = you.kind === "attack" && expert.kind === "attack" && JSON.stringify(you.board) !== JSON.stringify(expert.board);
      status = you.ungraded || expert.ungraded || boards ? "ungraded" : equal(you, expert) ? "same" : "different";
      why = boards ? "Your board at the attack differs from the expert's" : status === "ungraded" ? unrecorded(you, expert) : "";
      note = why || (status === "same" ? "" : `Expert: ${text(expert)}; you: ${text(you)}`);
      if (you.kind === "land" && status === "different") note = `Expert: ${landName(expert)}; you: ${landName(you)}`;
      // A defender the record leaves open is said on every row; one it pins is said where the expert's own text doesn't already.
      if (expert.atNote && (status === "same" || (status === "different" && expert.accepted!.length > 1))) {
        note = status === "same" ? expert.atNote : `${note}. ${expert.atNote}`;
        why = expert.atNote;
      }
      if (status === "same" && (you.alike || expert.alike) && JSON.stringify(you.shown) !== JSON.stringify(expert.shown)) why = note = "Either is reasonable: these are alike";
      const timing = status === "ungraded" ? { note: "" } : timingNote(p, you, expert);
      if (timing.outside) status = "different";
      // The label alone would float free of its play on a Reveal beat, so the play leads it.
      note = [note || (timing.note === UNRECORDED && you.name), timing.note].filter(Boolean).join(" ");
      why = [why, timing.note].filter(Boolean).join(" ");
    } else {
      const d = (you ?? expert)!;
      status = d.ungraded ? "ungraded" : you ? "only_you" : "only_expert";
      note = d.ungraded ? unrecorded(d) : onlyNote(you ? "Only you" : "Only the expert", d);
      if (d.ungraded) why = note;
    }
    // A row both lines played after the attack is beyond comparison. A play on one side only is dropped too when it came during
    // combat (user, 2026-11-09): it exists because that line attacked or blocked differently (a combat-damage trigger's choice).
    // One before combat on either side is graded (a proven timing difference counts against the line that played later), and
    // so is a one-sided play from main 2 on.
    const during = (d: Decision | undefined, attack: Decision | undefined) => late(d, attack) && phaseStep(d!.phase) < MAIN2;
    const after = you && expert ? late(you, uAttack) && late(expert, eAttack) : during(you, uAttack) || during(expert, eAttack);
    // Its own line: it says why the row isn't counted, not something about either side's play.
    const notCounted = (x: string) => [x, `Not Counted: it came after ${sameAttack ? "different blocks" : "a different attack"} from the expert's`].filter(Boolean).join("\n");
    if (after) [note, why] = [notCounted(note), notCounted(why)];
    return { status, you, expert, note, why, counted: !after && status !== "ungraded" && !you?.inert && !expert?.inert };
  };

  const paired = pair(us, es);
  const userOf = new Map([...paired].map(([u, e]) => [e, u]));
  const main = es.map((e) => makeRow(userOf.get(e), e));
  // A row only the user has sits right after the row of the user's previous decision.
  const rowOf = new Map<Decision, Row>(main.filter((r) => r.you).map((r) => [r.you!, r]));
  const extras = new Map<Row | null, Row[]>();
  us.forEach((u, k) => {
    if (paired.has(u)) return;
    const row = makeRow(u);
    rowOf.set(u, row);
    const anchor = k ? rowOf.get(us[k - 1])! : null;
    extras.set(anchor, [...(extras.get(anchor) ?? []), row]);
  });
  const flatten = (r: Row): Row[] => [r, ...(extras.get(r) ?? []).flatMap(flatten)];
  const [uEnd, eEnd] = [uNodes[uNodes.length - 1], eNodes[eNodes.length - 1]];
  const rows = [...(extras.get(null) ?? []).flatMap(flatten), ...main.flatMap(flatten), heldRow(p, uEnd)];

  const counted = rows.filter((r) => r.counted);
  return {
    rows,
    sameEnd: uEnd.kind === "end" && eEnd.kind === "end" && endKey(p, uEnd.state) === endKey(p, eEnd.state),
    blocksReal,
    matched: counted.filter((r) => r.status === "same").length,
    total: counted.length,
  };
}

export type EndSide = { life: number; died: string[]; hand: string[]; untapped: string[] };

// What the end-state panel sets side by side when the final positions differ. Deaths are read step by step, as
// the log reads them: the root against the end would miss a creature cast and killed within the turn.
export function endSummary(p: Puzzle, path: number[]): Record<Seat, EndSide> {
  const nodes = nodesOf(p, path);
  const v = nodes[nodes.length - 1].state;
  const died = nodes
    .slice(1)
    .flatMap((n, i) => events(nodes[i].state, n.state))
    .map((l) => /^(Your|The opponent's) (.+) died$/.exec(l))
    .filter((m) => m !== null);
  const side = (s: Seat): EndSide => ({
    life: v[s].life,
    died: died.filter((m) => (m[1] === "Your") === (s === "expert")).map((m) => m[2]),
    hand: v[s].hand.map((c) => (c.hidden || !c.name ? "a hidden card" : c.name)),
    untapped: v[s].battlefield.filter((c) => !c.tapped && !!c.name && !!p.cards[c.name]?.land).map((c) => c.name!).sort(),
  });
  return { expert: side("expert"), opponent: side("opponent") };
}
