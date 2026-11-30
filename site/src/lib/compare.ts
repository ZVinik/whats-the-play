import { entries, events } from "./events";
import type { Label, Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { SEATS, ZONES, cap, cardKey, cardName, cardText, defenderName, describe, describeKey, find, hasAt, isCreature, phaseStep, planeswalkers, possessive, slotList, slotOf, SLOT_TEXT, top, type Seat } from "./text";
import { applyStep, nodesOf } from "./walk";

export type Decision = {
  kind: "land" | "cast" | "activate" | "attack" | "damage" | "choice";
  name: string;
  phase: string;
  step: number; // path position of the option that started it
  details: string[]; // describeKey texts: what is compared
  shown: string[]; // the matching describe texts: what is displayed
  told: string[]; // the same choices in the Reveal's seatless voice; an attack's is its attackers' names alone, without the keywords `shown` carries
  named?: string; // a play's card in that voice (a land's, a cast's or an activation's)
  outcome?: string; // set for decisions graded by outcome only (damage, trigger order)
  guessed?: string[]; // choices over cards the real game didn't show: displayed, never compared
  ungraded?: "guessed" | "uncompared"; // uncompared: a choice the real game never recorded, whichever side made it
  defenders?: string; // an attack at a node that offers a planeswalker: who each attacker attacked, as sorted "attacker>defender" cardKeys
  accepted?: string[]; // the `defenders` that count as the same attack: the expert's attack_at maps, or its own alone
  atNote?: string; // the expert's attack only: what the Reveal says about its defenders
  board?: string[]; // an attack's: the sorted cardKeys of every creature able to attack, so rows compare only on the same board
  inert?: boolean; // a trigger order whose options order the same triggers: nothing to score
  fits?: string[]; // the expert's cast or activation only: the timing slots it fits on any line that fits the game record
  alike?: boolean; // an option in an alike group was picked: its details are the group's, its `shown` its own
};

export type Row = {
  status: "same" | "different" | "only_you" | "only_expert" | "noted" | "ungraded";
  you?: Decision;
  expert?: Decision;
  note: string;
  why: string; // the grading reasons within `note` alone: what the chips and the label already say is left out
  counted: boolean;
};

// Mirrors the pipeline's lines.label_ids, so a guessed card is judged here by the rule that fills `uncompared`.
const ID_FIELDS = ["card", "targets", "cards", "top", "bottom", "graveyard", "attackers", "order"];

export function labelIds(label: Label): Set<number> {
  const l = label as Record<string, any>;
  const ids = new Set<number>();
  const walk = (v: unknown): void => {
    if (typeof v === "number") ids.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") walk((v as { card?: unknown }).card);
  };
  ID_FIELDS.forEach((k) => walk(l[k]));
  for (const k of ["assign", "blocks", "at"])
    for (const [key, v] of Object.entries(l[k] ?? {})) {
      if (/^\d+$/.test(key)) ids.add(Number(key));
      if (k !== "assign") walk(v);
    }
  return ids;
}

const unseen = (v: View) =>
  new Set(SEATS.flatMap((s) => ZONES.flatMap((z) => v[s][z])).filter((c) => c.sampled || c.hidden).map((c) => c.id));

const whose = (player: string) => (player === "expert" ? "your" : "the opponent's");

// Only a firing's `source` says which trigger a choice belongs to. Else a choice made while casting is the spell's (Forge
// stacks it after its targets, so the node's own stack is empty; `run` ends `casting` at the next priority action, at
// another phase, and at a stack top that is neither the spell nor the item it answered), else a resolution choice names the stack top before the pass, else the
// spell on the node's own stack. grade.py `_choice_key` mirrors this order, so grade and page skip the
// same decisions; change one and the other.
function choiceName(n: PuzzleNode, casting: string | null, passed: PuzzleNode | null): string {
  if (n.source) return `${whose(n.source.player)} ${possessive(n.source.card)} trigger`;
  if (casting) return `your ${casting}`;
  const item = top((passed ?? n).state) ?? top(n.state);
  return item ? `${whose(item.controller)} ${item.name}` : n.kind;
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

const OPPONENT = "the opponent";
const OPEN_BLOCKS = "The blocks shown are the ones the opponent made against the real attack.";

// An attack's defenders as one comparable string. Attackers and planeswalkers go by cardKey (never ID), so a Bear swapped
// with an identical Bear between two defenders is the same attack, and two Jaces differ by loyalty.
const defenderKey = (v: View, pairs: [string, number | "player"][]) =>
  pairs.map(([a, d]) => `${cardName(v, Number(a))}>${d === "player" ? OPPONENT : cardKey(v, d)}`).sort().join("\n");

const NUMBER = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const joinOr = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : xs[0]);

// The Reveal's words on the expert's defenders (user-approved, docs/mockups/attack-targets.html): a defender the record fixes is
// stated; one it leaves open says so; identical creatures at different defenders are either's. The record can't support
// loyalty math, so planeswalkers go by bare name.
function defenderNote(p: Puzzle, v: View, ids: number[], at: Record<string, number>, maps: Record<string, number | "player">[]): string {
  const peers = planeswalkers(v);
  const who = (w: number | "player") => (w === "player" ? OPPONENT : defenderName(v, w, peers, false));
  const name = (id: number) => cardName(v, id, true);
  const sentences: string[] = [];
  const paired = new Set<number>();
  for (const group of [...new Set(ids.map((id) => cardText(p, v, id)))].map((t) => ids.filter((id) => cardText(p, v, id) === t))) {
    const mine: (number | "player")[] = group.map((id) => at[id] ?? "player");
    if (group.length < 2 || new Set(mine).size < 2) continue;
    group.forEach((id) => paired.add(id));
    for (const w of [...new Set(mine)].flatMap((x) => (x === "player" ? [] : [x]))) {
      const k = mine.filter((x) => x === w).length;
      sentences.push(`${cap(NUMBER[k] ?? String(k))} of your ${NUMBER[group.length] ?? group.length} copies of ${name(group[0])} attacked ${who(w)} (either counts)`);
    }
  }
  let open = false;
  const pinned = new Map<number, number[]>();
  for (const id of ids.filter((id) => !paired.has(id))) {
    const options = [...new Set(maps.map((m) => m[id] ?? "player"))].sort((a, b) => Number(a === "player") - Number(b === "player"));
    if (options.length > 1) (open = true) && sentences.push(`17Lands doesn't record whether ${name(id)} attacked ${joinOr(options.map(who))}, so either counts`);
    else if (at[id] !== undefined) pinned.set(at[id], [...(pinned.get(at[id]) ?? []), id]);
  }
  for (const [w, xs] of pinned) sentences.unshift(`The expert attacked ${who(w)} with ${xs.map(name).join(", ")}`);
  if (open) sentences.push(OPEN_BLOCKS);
  return sentences.join(". ");
}

// A choice node is named by its kind and source, plus how many like it came before (a cast's counter target and its
// player target are both "targets"). The expert's uncompared choices name the same choices on the user's path, so the
// user's answer is ungraded too: the expert's was a guess, and nothing real is left to compare it with.
const uncomparedKeys = new WeakMap<Puzzle, Set<string>>();

export function decisions(p: Puzzle, path: number[]): Decision[] {
  let keys = uncomparedKeys.get(p);
  if (!keys) {
    const found = new Set<string>();
    uncomparedKeys.set(p, (keys = found));
    run(p, p.expert_path, (i, key) => p.uncompared.includes(i) && !!found.add(key));
  }
  const known = keys;
  const out = run(p, path, (_, key) => known.has(key));
  // Only the expert's path carries timing: the puzzle file records it for those positions alone.
  if (path === p.expert_path) for (const d of out) d.fits = p.timing?.[String(d.step)];
  return out;
}

function run(p: Puzzle, path: number[], isUncompared: (step: number, key: string) => boolean): Decision[] {
  const seen = new Map<string, number>();
  const nodes = nodesOf(p, path);
  const out: Decision[] = [];
  let cur: Decision | null = null;
  let passed: PuzzleNode | null = null; // the node whose pass led here: a resolution choice is named from its stack
  let casting: string | null = null; // the spell being cast: its targets and costs are named by it until its cast ends
  let castPhase = "";
  let castOver: string | undefined; // the stack top the cast answered: it stays on top while the cast's choices are made

  path.forEach((index, i) => {
    const n = nodes[i];
    const v = n.state;
    const option = n.options.find((o) => o.index === index)!;
    const label = option.label;
    const start = (kind: Decision["kind"], name: string) => {
      const d: Decision = { kind, name, phase, step: i, details: [], shown: [], told: [] };
      out.push(d);
      return d;
    };
    // The cast ends when anything else begins. A spell's own choices never cross these: while it is cast the node's stack
    // is empty, and the permanent's own enter-the-battlefield trigger on the stack bears its name. Checked before
    // `choiceName` on every node, so a later trigger or a combat choice is named by itself. grade.py `_casting` mirrors it.
    const phase = n.phase ?? v.phase;
    const stacked = top(v);
    if (n.kind === "priority" || phase !== castPhase || (stacked && stacked.name !== casting && stacked.name !== castOver)) casting = null;
    const guess = [...labelIds(label)].some((id) => unseen(v).has(id));

    if (n.kind === "priority") {
      if (label.action === "pass") {
        [cur, passed] = [null, n];
        return;
      }
      const c = find(v, label.card!)?.card;
      const full = cardName(v, label.card!);
      cur = start(KIND[label.action as keyof typeof KIND], label.face && c?.name ? full.replace(c.name, label.face) : full);
      cur.named = label.face ?? c?.name ?? cardName(v, label.card!, true);
      if (guess) cur.ungraded = "guessed";
      passed = null;
      if (label.action !== "play_land") [casting, castPhase, castOver] = [label.face ?? c?.name ?? null, phase, top(v)?.name];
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
      // Real order texts embed the card ID ("Name (40): ..."); the ID is dropped so two copies of one card read as the same trigger.
      const same = new Set(n.options.map((o) => JSON.stringify(((o.label.order as { text: string }[] | undefined) ?? []).map((t) => t.text.replace(/ \(\d+\)/, "")))));
      const d = start("choice", "Trigger order");
      d.inert = same.size === 1;
      d.outcome = outcomeFrom(nodes, i, (x) => x.kind === "priority" && !x.state.stack.length);
      cur = null;
      return;
    }
    // Anything else after a decision (an exert, a mode) belongs to it; after a pass or a damage step it is a new one.
    // The attack ends with its attackers node: a choice after combat damage with no pass between is its own Decision.
    const name = choiceName(n, casting, passed);
    const count = (seen.get(`${n.kind}|${name}`) ?? 0) + 1;
    seen.set(`${n.kind}|${name}`, count);
    const key = `${n.kind}|${name}|${count}`;
    // Its own Decision that leaves `cur` alone: the cast or discard it happened inside keeps grading what the real game saw.
    const apart = n.kind !== "attackers" && isUncompared(i, key);
    const d = n.kind === "attackers" ? start("attack", "Attack") : apart ? start("choice", name) : (cur ??= start("choice", name));
    if (apart) d.ungraded = "uncompared";
    if (n.kind === "attackers") cur = null;
    passed = null;

    // Every option of an alike group compares as the first one, so equal() holds across the group; `shown` stays its own.
    const group = n.alike?.find((g) => g.includes(index));
    const keyed = group ? n.options.find((o) => o.index === group[0])! : option;
    let [details, shown, told] = [[describeKey(keyed, n)], [describe(option, n, p, true)], [describe(option, n, p, true, true)]];
    if (group) d.alike = true;
    if (n.kind === "attackers") {
      const ids = [...(label.attackers ?? [])].sort((a, b) => cardKey(v, a).localeCompare(cardKey(v, b)));
      [details, shown, told] = ids.length
        ? [ids.map((id) => cardName(v, id)).sort(), ids.map((id) => cardText(p, v, id)), ids.map((id) => cardName(v, id, true)).sort()]
        : [["no attack"], ["no attack"], ["no attack"]];
      // A guessed counter target would make every attack after it look like a different board.
      const plusOnes = !p.guessed?.includes("counter_target");
      d.board = [...new Set(n.options.flatMap((o) => o.label.attackers ?? []))].map((id) => cardKey(v, id, plusOnes)).sort();
      if (ids.length && hasAt(n)) {
        const at = label.at ?? {};
        const peers = planeswalkers(v);
        const own = ids.map((id): [string, number | "player"] => [String(id), at[id] ?? "player"]);
        d.defenders = defenderKey(v, own);
        // Only the expert's attack has recorded alternatives (docs/puzzle-format.md): a solver's own must match one.
        const maps = path === p.expert_path && p.attack_at ? p.attack_at : [Object.fromEntries(own)];
        d.accepted = maps.map((m) => defenderKey(v, Object.entries(m)));
        if (path === p.expert_path) d.atNote = defenderNote(p, v, ids, at, maps);
        const left = (id: number) => [...new Set(maps.map((m) => m[id] ?? "player"))].sort((a, b) => Number(a === "player") - Number(b === "player"));
        const who = (w: number | "player") => (w === "player" ? OPPONENT : defenderName(v, w, peers));
        const at2 = (id: number, text: string) => (left(id).length > 1 ? `${text} (→ ${joinOr(left(id).map(who))}, not recorded)` : at[id] ? `${text} → ${who(at[id])}` : text);
        shown = ids.map((id, i) => at2(id, shown[i]));
        told = ids.map((id) => at2(id, cardName(v, id, true))).sort();
      }
    }
    if (guess) (d.guessed ??= []).push(...shown);
    else [d.details.push(...details), d.shown.push(...shown), d.told.push(...told)];
  });
  return out;
}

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
