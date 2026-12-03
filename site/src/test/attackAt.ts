import type { Label, Puzzle, ViewCard } from "../lib/puzzle";
import { card, info, node, puzzle, view } from "./fixture";

// A planeswalker is a non-creature with a LOYALTY counter, as the views show it.
export const walker = (id: number, loyalty: number, name = "Jace") => card(id, name, { power: 0, toughness: 0, counters: { LOYALTY: loyalty } });

// One attack node (0) whose options all lead to an end node (1), for the planeswalker target picker. `options` are
// [index, label]; the expert takes `expert`.
export function attackPuzzle(mine: ViewCard[], walkers: ViewCard[], options: [number, Label][], expert: number, extra: Partial<Puzzle> = {}): Puzzle {
  const board = view({ expert: { battlefield: mine }, opponent: { battlefield: walkers } });
  const cards = Object.fromEntries([...mine, ...walkers].map((c) => [c.name!, info(c.name!)]));
  return puzzle([node(0, "attackers", board, options.map(([i, l]) => [i, l, 1])), node(1, "end", board, [], { held: [] })], { expert_path: [expert], cards, ...extra });
}
