import type { Option, Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { cardText, find, isCreature } from "./text";
import { node as nodeById } from "./walk";

// The site holds no rules, but Arena's payment is the interaction: the site picks the lands for the user the way Forge
// would have offered them. Forge asks about payment only when the ways to pay differ, so a payment node is the one place
// a choice exists; everything else a cast taps is read off the views.

// One entry per ability the hand can tap for: the colours it makes, one mana of any of them ("{T}: Add {B} or {R}." is
// "BR"). Only a bare {T} cost counts: a sacrifice or a life payment is not a tap.
export function manaOf(p: Puzzle, c: ViewCard): string[] {
  return ((c.name && p.cards[c.name]?.mana) || []).flatMap((line) => {
    const add = /^\{T\}:\s*Add (.*)$/.exec(line)?.[1];
    if (!add) return [];
    if (/any (color|type)/i.test(add)) return ["WUBRG"];
    const colours = [...new Set(add.match(/(?<=\{)[WUBRGC](?=\})/g))].join("");
    return colours ? [colours] : [];
  });
}

const colours = (p: Puzzle, c: ViewCard) => [...new Set(manaOf(p, c).join(""))].join("");
export const poolSymbol = (p: Puzzle, c: ViewCard) => `{${[...colours(p, c)].join("/")}}`;

// A summoning-sick creature can't tap; a tapped permanent already has.
export const tappable = (p: Puzzle, c: ViewCard) => !c.tapped && !(c.sick && isCreature(c)) && manaOf(p, c).length > 0;

export const spends = (o: Option) => o.label.action === "cast" || o.label.action === "activate";

const uses2 = (o: Option) => (o.label.use as { card: number; ability?: string }[] | undefined) ?? [];
const uses = (o: Option): number[] => uses2(o).map((u) => u.card);

// `a` inside `b` as multisets. Identical lands are interchangeable (options name one of them), so everything compares by cardText.
function within(a: string[], b: string[]): boolean {
  const left = [...b];
  return a.every((t) => {
    const i = left.indexOf(t);
    return i >= 0 && !!left.splice(i, 1);
  });
}

// Whether the sources (each a colour set, one mana) can pay the cost: X is 0, a hybrid symbol takes either colour.
function affordable(cost: string, sources: string[]): boolean {
  const need: string[] = [];
  let generic = 0;
  for (const [, s] of cost.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(s)) generic += Number(s);
    else if (/[WUBRGC]/.test(s)) need.push(s.replace(/[^WUBRGC]/g, ""));
  }
  const fit = (i: number, left: string[]): boolean =>
    i === need.length ||
    left.some((src, j) => [...src].some((c) => need[i].includes(c)) && fit(i + 1, left.toSpliced(j, 1)));
  return fit(0, sources) && sources.length >= need.length + generic;
}

const BASIC = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest)$/;

// Forge writes a Flashback cost as "Flashback:3 U"; anything that is not plain mana (a sacrifice) is no cost to protect.
function flashbackCost(c: ViewCard): string | undefined {
  const words = c.keywords?.find((k) => k.startsWith("Flashback:"))?.slice(10).split(" ");
  return words?.every((w) => /^(\d+|[WUBRGCX](\/[WUBRG])?)$/.test(w)) ? words.map((w) => `{${w}}`).join("") : undefined;
}

// Smaller wins, left to right: the user's rulings in order (fewest sacrifices, so Treasures stay the last thing spent;
// then the most instants still castable, from the hand or by Flashback from the graveyard, even if that taps a mana
// creature rather than a land; then fewest creatures tapped, basics before other lands; then the most colours left; then
// the fewest sources), the option's index last.
function score(p: Puzzle, v: View, o: Option): number[] {
  const ids = uses(o);
  const used = uses2(o).flatMap((u) => { const card = find(v, u.card)?.card; return card ? [{ card, ability: u.ability }] : []; });
  const left = v.expert.battlefield.filter((c) => tappable(p, c) && !ids.includes(c.id)).map((c) => colours(p, c));
  const castable =
    v.expert.hand.filter((h) => {
      const info = h.name ? p.cards[h.name] : undefined;
      return info?.instant?.some((instant, face) => instant && info.costs?.[face] !== undefined && affordable(info.costs[face], left));
    }).length +
    v.expert.graveyard.filter((g) => {
      const cost = flashbackCost(g);
      return cost && g.name && p.cards[g.name]?.instant?.some(Boolean) && affordable(cost, left);
    }).length;
  const isLand = (c: ViewCard) => !!c.name && !!p.cards[c.name]?.land;
  const sacrifice = (u: (typeof used)[number]) => !isLand(u.card) && !isCreature(u.card) || /sacrifice/i.test(u.ability ?? "");
  return [
    used.filter(sacrifice).length,
    -castable,
    used.filter((u) => isCreature(u.card) && !sacrifice(u)).length,
    used.filter((u) => isLand(u.card) && !BASIC.test(u.card.name ?? "")).length,
    -new Set(left.join("")).size,
    ids.length,
    o.index,
  ];
}

const before = (a: number[], b: number[]) => (a.find((x, i) => x !== b[i]) ?? 0) < (b.find((x, i) => x !== a[i]) ?? 0);

// The option the site takes at a payment node for a pool of lands the user already tapped (card IDs of the node's view),
// or undefined when no option uses them all.
export function autoPay(p: Puzzle, node: PuzzleNode, pool: number[]): Option | undefined {
  if (!pool.length && !node.options.length) throw new Error(`payment node ${node.id} has no option`);
  const v = node.state;
  const text = (ids: number[]) => ids.map((id) => cardText(p, v, id));
  const best = node.options.filter((o) => within(text(pool), text(uses(o)))).map((o) => ({ o, s: score(p, v, o) }));
  return best.reduce<(typeof best)[number] | undefined>((a, b) => (a && !before(b.s, a.s) ? a : b), undefined)?.o;
}

// Where a cast ends up: past its own targets (the first option, since the payment options are the same for every
// target), at the payment node or whatever else comes first.
function reach(p: Puzzle, option: Option): PuzzleNode {
  let n = nodeById(p, option.child);
  while (n.kind === "targets" && n.options.length) n = nodeById(p, n.options[0].child);
  return n;
}

// The lands a cast taps: autoPay's pick at its payment node, else the lands the next view shows newly tapped.
export function taps(p: Puzzle, node: PuzzleNode, option: Option): number[] {
  const next = reach(p, option);
  if (next.kind === "payment") return uses(autoPay(p, next, [])!);
  return node.state.expert.battlefield.filter((c) => !c.tapped && find(next.state, c.id)?.card.tapped).map((c) => c.id);
}

// Tapping more than the cost is not payable: the graph has no floating mana to hold the rest.
export function payable(p: Puzzle, node: PuzzleNode, option: Option, pool: number[]): boolean {
  if (!pool.length) return true;
  const next = reach(p, option);
  if (next.kind === "payment") return !!autoPay(p, next, pool);
  const text = (ids: number[]) => ids.map((id) => cardText(p, node.state, id));
  return within(text(pool), text(taps(p, node, option)));
}

// The lands the cast will tap beyond the pool, as this node's card IDs.
export function payPreview(p: Puzzle, node: PuzzleNode, option: Option, pool: number[]): number[] {
  const next = reach(p, option);
  const rest = next.kind === "payment" ? uses(autoPay(p, next, pool) ?? { index: 0, label: {}, child: 0 }) : taps(p, node, option);
  const text = (id: number) => cardText(p, node.state, id);
  for (const id of pool) {
    const i = rest.includes(id) ? rest.indexOf(id) : rest.findIndex((r) => text(r) === text(id));
    if (i >= 0) rest.splice(i, 1);
  }
  return rest;
}
