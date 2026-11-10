import type { Frame } from "./play";
import type { Option, Puzzle, PuzzleNode, RunStep, View, ViewCard } from "./puzzle";
import { isCreature, SEATS, ZONES } from "./text";

// A step's view is the one before it with the diff's keys replaced, so the stored form stays small. A bare ID is a card
// unchanged from `before`, looked up across both players' zones, library included: a node's state keeps named library
// cards. Mirrors pipeline/src/wtp/puzzle.py `apply_step`.
export function applyStep(before: View, s: RunStep): View {
  const known = new Map<number, ViewCard>(SEATS.flatMap((seat) => ZONES.flatMap((zone) => before[seat][zone])).map((c) => [c.id, c]));
  const { expert: _e, opponent: _o, ...top } = s.diff;
  const out: View = { ...before, ...top };
  for (const seat of SEATS) {
    const { hand, battlefield, graveyard, exile, ...whole } = s.diff[seat] ?? {};
    const zones = Object.entries({ hand, battlefield, graveyard, exile }).flatMap(([zone, list]) =>
      list ? [[zone, list.map((c) => (typeof c === "number" ? known.get(c) ?? fail(c) : c))]] : [],
    );
    out[seat] = { ...before[seat], ...whole, ...Object.fromEntries(zones) };
  }
  return out;
}

function fail(id: number): never {
  throw new Error(`a step names card ${id}, which the view before it lacks`);
}

type Reveal = "blocks" | "library";

// One node has many parents (the graph merges positions), so the walk is the stack of option indices taken,
// never a parent link. `auto` marks the positions in `path` the site took by itself (a payment it chose for the user),
// which Undo takes back together with the user's step they belong to. `explored` outlives Undo and Reset: once an attempt has seen blocks or library cards
// and gone back, the comparison flags it.
export type Walk = { puzzle: Puzzle; path: number[]; auto: number[]; explored: Set<Reveal> };

const indexes = new WeakMap<Puzzle, Map<number, PuzzleNode>>();

export function node(p: Puzzle, id: number): PuzzleNode {
  let byId = indexes.get(p);
  if (!byId) indexes.set(p, (byId = new Map(p.nodes.map((n) => [n.id, n]))));
  const n = byId.get(id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
}

// Option indices skip numbers where Forge rolled a play back, so a step follows `index`, not array position.
function follow(n: PuzzleNode, index: number, p: Puzzle): PuzzleNode {
  const option = n.options.find((o) => o.index === index);
  if (!option) throw new Error(`node ${n.id} has no option ${index}`);
  return node(p, option.child);
}

export function nodesOf(p: Puzzle, path: number[]): PuzzleNode[] {
  const nodes = [node(p, p.root)];
  for (const index of path) nodes.push(follow(nodes[nodes.length - 1], index, p));
  return nodes;
}

export const start = (puzzle: Puzzle): Walk => ({ puzzle, path: [], auto: [], explored: new Set() });

export const current = (w: Walk): PuzzleNode => nodesOf(w.puzzle, w.path).at(-1)!;

export function choose(w: Walk, index: number): Walk {
  follow(current(w), index, w.puzzle);
  return { ...w, path: [...w.path, index] };
}

// Its own function, not a flag on choose: callers pass choose to reduce, which would hand it an array index as the flag.
export const chooseAuto = (w: Walk, index: number): Walk => ({ ...choose(w, index), auto: [...w.auto, w.path.length] });

// The option to take when the player has nothing to decide: a lone pass, or a lone empty attack. A must-attack
// declaration or a single legal target is still shown: the player should see what was chosen. A node offering any play
// (a land, a spell) has a second option, so holding priority is never skipped past.
export function forced(n: PuzzleNode): Option | undefined {
  const [only] = n.options;
  if (n.options.length !== 1) return undefined;
  return (n.kind === "priority" && only.label.action === "pass") || (n.kind === "attackers" && only.label.attackers?.length === 0) ? only : undefined;
}

const sampledIds = (v: View) =>
  new Set([v.expert, v.opponent].flatMap((p) => [p.hand, p.battlefield, p.graveyard, p.exile, p.library]).flat().filter((c) => c.sampled).map((c) => c.id));

const hasUntappedCreature = (v: View) => v.opponent.battlefield.some((c) => isCreature(c) && !c.tapped);

// A run in progress: its frames shown so far, and the path position `from` its first edge sits at.
export type Shown = { from: number; frames: Frame[] };

const sawLibrary = (b: View, a: View) => {
  const seen = sampledIds(b);
  return a.expert.library_count < b.expert.library_count || a.expert.library.length > 0 || [...sampledIds(a)].some((id) => !seen.has(id));
};

// What going back `steps` steps would unsee. Library cards are the expert's own: the opponent's are never shown.
// Edges a run is still playing (from `shown.from` on) are judged by the frames the player has actually seen: a pause
// before the blocks has revealed none of them, whatever the edge holds.
export function crossesReveal(w: Walk, steps: number, shown?: Shown): Set<Reveal> {
  const nodes = nodesOf(w.puzzle, w.path);
  const found = new Set<Reveal>();
  const first = Math.max(0, w.path.length - steps);
  for (let i = first; i < w.path.length && !(shown && i >= shown.from); i++) {
    const [before, after] = [nodes[i], nodes[i + 1]];
    const attackers = before.options.find((o) => o.index === w.path[i])?.label.attackers;
    if (before.kind === "attackers" && attackers?.length && hasUntappedCreature(before.state)) found.add("blocks");
    if (sawLibrary(before.state, after.state)) found.add("library");
  }
  // A frame's view follows the step before it in its edge, the first the edge's source node.
  let [edge, before] = [NaN, undefined as View | undefined];
  for (const f of shown?.frames ?? []) {
    if (f.edge !== edge) [edge, before] = [f.edge, nodes[f.edge]?.state];
    if (edge >= first && before) {
      if ([f.step, ...(f.merged ?? [])].some((s) => s?.kind === "blockers") && nodes[edge].kind === "attackers" && hasUntappedCreature(nodes[edge].state)) found.add("blocks");
      if (sawLibrary(before, f.view)) found.add("library");
    }
    before = f.view;
  }
  return found;
}

function back(w: Walk, steps: number, shown?: Shown): Walk {
  const explored = new Set([...w.explored, ...crossesReveal(w, steps, shown)]);
  const length = w.path.length - steps;
  return { ...w, path: w.path.slice(0, length), auto: w.auto.filter((i) => i < length), explored };
}

// The site's own steps at the start: the opening takes a forced root by itself, and nothing re-takes it, so Undo and Reset
// stop here rather than land on a node the player can't act at.
export function lead(w: Walk): number {
  let n = 0;
  while (w.auto.includes(n)) n++;
  return n;
}

// The site's own steps at the end go with the user's step before them; Controls asks the reveal check about the same count.
export function undoSteps(w: Walk): number {
  let steps = 0;
  while (steps < w.path.length && w.auto.includes(w.path.length - 1 - steps)) steps++;
  return Math.min(steps + 1, w.path.length - lead(w));
}

export const undo = (w: Walk, shown?: Shown): Walk => back(w, undoSteps(w), shown);
export const reset = (w: Walk, shown?: Shown): Walk => back(w, w.path.length - lead(w), shown);
