import type { Puzzle, PuzzleNode, View } from "./puzzle";
import { isCreature } from "./text";

type Reveal = "blocks" | "library";

// One node has many parents (the graph merges positions), so the walk is the stack of option indices taken,
// never a parent link. `explored` outlives Undo and Reset: once an attempt has seen blocks or library cards
// and gone back, the comparison flags it.
export type Walk = { puzzle: Puzzle; path: number[]; explored: Set<Reveal> };

const indexes = new WeakMap<Puzzle, Map<number, PuzzleNode>>();

function node(p: Puzzle, id: number): PuzzleNode {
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

export const start = (puzzle: Puzzle): Walk => ({ puzzle, path: [], explored: new Set() });

export const current = (w: Walk): PuzzleNode => nodesOf(w.puzzle, w.path).at(-1)!;

export function choose(w: Walk, index: number): Walk {
  follow(current(w), index, w.puzzle);
  return { ...w, path: [...w.path, index] };
}

const sampledIds = (v: View) =>
  new Set([v.expert, v.opponent].flatMap((p) => [p.hand, p.battlefield, p.graveyard, p.exile, p.library]).flat().filter((c) => c.sampled).map((c) => c.id));

const hasUntappedCreature = (v: View) => v.opponent.battlefield.some((c) => isCreature(c) && !c.tapped);

// What going back `steps` steps would unsee. Library cards are the expert's own: the opponent's are never shown.
export function crossesReveal(w: Walk, steps: number): Set<Reveal> {
  const nodes = nodesOf(w.puzzle, w.path);
  const found = new Set<Reveal>();
  for (let i = Math.max(0, w.path.length - steps); i < w.path.length; i++) {
    const [before, after] = [nodes[i], nodes[i + 1]];
    const attackers = before.options.find((o) => o.index === w.path[i])?.label.attackers;
    if (before.kind === "attackers" && attackers?.length && hasUntappedCreature(before.state)) found.add("blocks");
    const [b, a] = [before.state, after.state];
    const seen = sampledIds(b);
    if (
      a.expert.library_count < b.expert.library_count ||
      a.expert.library.length > 0 ||
      [...sampledIds(a)].some((id) => !seen.has(id))
    )
      found.add("library");
  }
  return found;
}

function back(w: Walk, steps: number): Walk {
  const explored = new Set([...w.explored, ...crossesReveal(w, steps)]);
  return { ...w, path: w.path.slice(0, w.path.length - steps), explored };
}

export const undo = (w: Walk): Walk => back(w, Math.min(1, w.path.length));
export const reset = (w: Walk): Walk => back(w, w.path.length);
