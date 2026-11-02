import { entries, events } from "./events";
import type { Label, Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { SEATS, ZONES, cardKey, cardName, cardText, describe, describeKey, find, isCreature, type Seat } from "./text";
import { nodesOf } from "./walk";

export type Decision = {
  kind: "land" | "cast" | "activate" | "attack" | "damage" | "choice";
  name: string;
  phase: string;
  step: number; // path position of the option that started it
  details: string[]; // describeKey texts: what is compared
  shown: string[]; // the matching describe texts: what is displayed
  outcome?: string; // set for decisions graded by outcome only (damage, trigger order)
  guessed?: string[]; // choices over cards the real game didn't show: displayed, never compared
  ungraded?: "guessed";
};

export type Row = {
  status: "same" | "different" | "only_you" | "only_expert" | "noted" | "ungraded";
  you?: Decision;
  expert?: Decision;
  note: string;
  counted: boolean;
};

// Mirrors the pipeline's lines.label_ids, so a guessed card is judged here by the rule that fills `uncompared`.
const ID_FIELDS = ["card", "targets", "cards", "top", "bottom", "graveyard", "attackers", "order"];

function labelIds(label: Label): Set<number> {
  const l = label as Record<string, any>;
  const ids = new Set<number>();
  const walk = (v: unknown): void => {
    if (typeof v === "number") ids.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") walk((v as { card?: unknown }).card);
  };
  ID_FIELDS.forEach((k) => walk(l[k]));
  for (const k of ["assign", "blocks"])
    for (const [key, v] of Object.entries(l[k] ?? {})) {
      if (/^\d+$/.test(key)) ids.add(Number(key));
      if (k === "blocks") walk(v);
    }
  return ids;
}

const unseen = (v: View) =>
  new Set(SEATS.flatMap((s) => ZONES.flatMap((z) => v[s][z])).filter((c) => c.sampled || c.hidden).map((c) => c.id));

const whose = (player: string) => (player === "expert" ? "your" : "the opponent's");

// Only a firing's `source` says which trigger a choice belongs to; a spell's choice names the stack top before the pass.
function choiceName(n: PuzzleNode, passed: PuzzleNode | null): string {
  if (n.source) return `${whose(n.source.player)} ${n.source.card}'s trigger`;
  const top = passed?.state.stack.at(-1);
  return top ? `${whose(top.controller)} ${top.name}` : n.kind;
}

// Damage and trigger order are graded by what happened, never by the exact split or order.
const DEATH_OR_LIFE = / (died|left the battlefield)$|: \d+ → \d+$/;

function outcomeFrom(nodes: PuzzleNode[], i: number, settled: (n: PuzzleNode) => boolean): string {
  const end = nodes.find((n, k) => k > i && settled(n)) ?? nodes[nodes.length - 1];
  return events(nodes[i].state, end.state).filter((l) => DEATH_OR_LIFE.test(l)).sort().join(", ");
}

const KIND = { cast: "cast", play_land: "land", activate: "activate" } as const;
// Payment is never graded. A `cost` node is a typed sacrifice: payment only when it takes a Treasure (ruled, 2026-11-02:
// Food gains life rather than making mana, so it is a real choice). Named as view_name does: Forge calls it "Treasure Token".
const isTreasure = (c?: ViewCard) => !!c && (c.token ? (c.name ?? "").replace(/ Token$/, "") : c.name) === "Treasure";

export function decisions(p: Puzzle, path: number[]): Decision[] {
  const nodes = nodesOf(p, path);
  const out: Decision[] = [];
  let cur: Decision | null = null;
  let passed: PuzzleNode | null = null; // the node whose pass led here: a resolution choice is named from its stack

  path.forEach((index, i) => {
    const n = nodes[i];
    const v = n.state;
    const option = n.options.find((o) => o.index === index)!;
    const label = option.label;
    const start = (kind: Decision["kind"], name: string) => {
      const d: Decision = { kind, name, phase: n.phase ?? v.phase, step: i, details: [], shown: [] };
      out.push(d);
      return d;
    };
    const guess = [...labelIds(label)].some((id) => unseen(v).has(id));

    if (n.kind === "priority") {
      if (label.action === "pass") {
        [cur, passed] = [null, n];
        return;
      }
      const c = find(v, label.card!)?.card;
      const full = cardName(v, label.card!);
      cur = start(KIND[label.action as keyof typeof KIND], label.face && c?.name ? full.replace(c.name, label.face) : full);
      if (guess) cur.ungraded = "guessed";
      passed = null;
      return;
    }
    if (n.kind === "payment") return;
    if (n.kind === "cost" && ((label.cards as number[] | undefined) ?? []).every((id) => isTreasure(find(v, id)?.card))) return;
    if (n.kind === "damage") {
      const blocker = Number(Object.keys((label.assign as object) ?? {})[0]);
      const attacker = v.combat.find((c) => c.blockers.includes(blocker))?.attacker;
      start("damage", attacker === undefined ? "Combat damage" : cardName(v, attacker)).outcome = outcomeFrom(nodes, i, (x) => x.kind === "priority");
      cur = null;
      return;
    }
    if (n.kind === "trigger_order") {
      start("choice", "Trigger order").outcome = outcomeFrom(nodes, i, (x) => x.kind === "priority" && !x.state.stack.length);
      cur = null;
      return;
    }
    // Anything else after a decision (an exert, a mode) belongs to it; after a pass or a damage step it is a new one.
    const d = n.kind === "attackers" ? (cur = start("attack", "Attack")) : (cur ??= start("choice", choiceName(n, passed)));
    passed = null;

    let [details, shown] = [[describeKey(option, n)], [describe(option, n, p)]];
    if (n.kind === "attackers") {
      const ids = [...(label.attackers ?? [])].sort((a, b) => cardKey(v, a).localeCompare(cardKey(v, b)));
      [details, shown] = ids.length ? [ids.map((id) => cardKey(v, id)), ids.map((id) => cardText(p, v, id))] : [["no attack"], ["no attack"]];
    }
    if (guess) (d.guessed ??= []).push(...shown);
    else [d.details.push(...details), d.shown.push(...shown)];
  });
  return out;
}

const text = (d: Decision) => (d.outcome !== undefined ? d.outcome || "nothing happened" : d.shown.join(", ") || "nothing");

const VERB: Record<string, string> = { land: "Play ", cast: "Cast ", activate: "Activate " };
const onlyNote = (who: string, d: Decision) => `${who}: ${VERB[d.kind] ?? ""}${d.name}${text(d) === "nothing" || text(d) === "nothing happened" ? "" : ` (${text(d)})`}`;

const sameKind = (a: Decision, b: Decision) => a.kind === b.kind && a.name === b.name;
const equal = (a: Decision, b: Decision) =>
  sameKind(a, b) && a.outcome === b.outcome && JSON.stringify(a.details) === JSON.stringify(b.details);

// Pairs by kind and name, never across names. Equal ones first, so two Shocks cast in swapped order still pair
// as "same"; the rest then pair in order.
function pair(us: Decision[], es: Decision[]): Map<Decision, Decision> {
  const paired = new Map<Decision, Decision>();
  const taken = new Set<Decision>();
  for (const match of [equal, sameKind])
    for (const u of us) {
      const e = paired.has(u) ? undefined : es.find((x) => !taken.has(x) && match(u, x));
      if (e) [paired.set(u, e), taken.add(e)];
    }
  return paired;
}

// Blocks are compared as cards, not node IDs, so a different land tapped earlier doesn't make them differ.
function blocksOf(nodes: PuzzleNode[], attack: Decision): string {
  const v = nodes.slice(attack.step + 1).find((x) => x.state.combat.length)?.state;
  return JSON.stringify(v?.combat.flatMap((c) => c.blockers.map((b) => `${cardKey(v, c.attacker)} < ${cardKey(v, b)}`)).sort() ?? []);
}

const minus = (a: string[], b: string[]) => {
  const rest = [...b];
  return a.filter((x) => rest.indexOf(x) < 0 || (rest.splice(rest.indexOf(x), 1), false));
};
const list = (h: string[]) => (h.length ? h.join(", ") : "nothing");

// Never silently absent (user, 2026-11-01): where the user's held-up plays aren't known, the row says so.
function heldRow(p: Puzzle, end: PuzzleNode): Row {
  const row = (status: Row["status"], note: string, counted = false): Row => ({ status, note, counted });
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
function endKey(p: Puzzle, v: View): string {
  const flat = { ...v };
  for (const s of SEATS) {
    const side: Record<string, unknown> = { ...v[s] };
    for (const z of ZONES) side[z] = v[s][z].map((c) => (!isCreature(c) && c.name && p.cards[c.name]?.land ? { ...c, tapped: false } : c));
    flat[s] = side as View["expert"];
  }
  const facts = SEATS.map((s) => [v[s].life, v[s].library_count, [...v[s].pool].sort()]);
  return JSON.stringify([entries(flat).map((e) => `${e.seat}|${e.zone}|${e.desc}`).sort(), facts]);
}

export function compare(p: Puzzle, userPath: number[]) {
  const [us, es] = [decisions(p, userPath), decisions(p, p.expert_path)];
  const [uNodes, eNodes] = [nodesOf(p, userPath), nodesOf(p, p.expert_path)];
  const [uAttack, eAttack] = [us.find((d) => d.kind === "attack"), es.find((d) => d.kind === "attack")];
  // A side that never declared attackers has no blocks to differ: its missing rows already say so.
  const blocksReal = !uAttack || !eAttack || (equal(uAttack, eAttack) && blocksOf(uNodes, uAttack) === blocksOf(eNodes, eAttack));
  const late = (d: Decision | undefined, attack: Decision | undefined) => !blocksReal && !!d && !!attack && d.step > attack.step;

  const makeRow = (you?: Decision, expert?: Decision): Row => {
    let status: Row["status"];
    let note: string;
    if (you && expert) {
      status = you.ungraded || expert.ungraded ? "ungraded" : equal(you, expert) ? "same" : "different";
      note = status === "ungraded" ? "Involves a card the real game didn't show" : status === "same" ? "" : `Expert: ${text(expert)}; you: ${text(you)}`;
      if (you.phase !== expert.phase) note = [note, "(different phase: timing not recorded: not compared)"].filter(Boolean).join(" ");
    } else {
      const d = (you ?? expert)!;
      status = d.ungraded ? "ungraded" : you ? "only_you" : "only_expert";
      note = d.ungraded ? "Involves a card the real game didn't show" : onlyNote(you ? "Only you" : "Only the expert", d);
    }
    const after = late(you, uAttack) || late(expert, eAttack);
    if (after) note = [note, "(after different blocks)"].filter(Boolean).join(" ");
    return { status, you, expert, note, counted: !after && status !== "ungraded" };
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
