import { events } from "./events";
import type { Label, Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { SEATS, ZONES, cap, cardKey, cardName, cardText, defenderName, describe, describeKey, find, hasAt, planeswalkers, possessive, top } from "./text";
import { nodesOf } from "./walk";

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

export const OPPONENT = "the opponent";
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
