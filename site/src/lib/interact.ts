import type { Option, Puzzle, PuzzleNode, ViewCard } from "./puzzle";
import { cardText, find, SEATS, ZONES } from "./text";

// Zones the board makes clickable. A card elsewhere (the library) never reaches its options by a click, so
// otherOptions lists them: no option may be unreachable.
const CLICKABLE = ZONES.filter((z) => z !== "library");

const isPass = (o: Option) => o.label.action === "pass";
const plays = (n: PuzzleNode) => (n.kind === "priority" ? n.options.filter((o) => !isPass(o)) : []);

// Options are deduplicated by description, so only one of two identical cards (Mountain A, not B) carries the
// play; the same cardText in the same zone stands in for it. The puzzle is needed for cardText's printed P/T.
export function cardOptions(p: Puzzle, node: PuzzleNode, cardId: number): Option[] {
  const options = plays(node);
  const own = options.filter((o) => o.label.card === cardId);
  const here = find(node.state, cardId);
  if (own.length || !here) return own;
  const text = cardText(p, node.state, cardId);
  return options.filter((o) => {
    const there = o.label.card === undefined ? undefined : find(node.state, o.label.card);
    return there?.zone === here.zone && cardText(p, node.state, there.card.id) === text;
  });
}

export const passOption = (node: PuzzleNode): Option | undefined => node.options.find(isPass);

export function otherOptions(p: Puzzle, node: PuzzleNode): Option[] {
  const ids = SEATS.flatMap((s) => CLICKABLE.flatMap((z) => node.state[s][z].map((c) => c.id)));
  const reached = new Set(ids.flatMap((id) => cardOptions(p, node, id)));
  return plays(node).filter((o) => !reached.has(o));
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

// Identical creatures are interchangeable, so a click on Bears B may stand for the option that names Bears A; the
// multiset of cardText keeps a countered or granted-Flying Bears from standing in for a plain one.
export function attackOption(p: Puzzle, node: PuzzleNode, selected: number[]): Option | undefined {
  const texts = (ids: number[]) => ids.map((id) => cardText(p, node.state, id)).sort().join("\n");
  const attackers = (o: Option) => o.label.attackers ?? [];
  return (
    node.options.find((o) => sameSet(attackers(o), selected)) ??
    node.options.find((o) => attackers(o).length === selected.length && texts(attackers(o)) === texts(selected))
  );
}

const SCRYFALL = "https://cards.scryfall.io/";

export function imageFor(p: Puzzle, card: ViewCard): { src: string; large: string } | null {
  const info = card.hidden || !card.name ? undefined : p.cards[card.name];
  if (!info) return null;
  const i = info.faces.length === 1 ? 0 : info.names.indexOf(card.name!);
  const [src, large] = [info.faces[i], info.large[i]];
  return src?.startsWith(SCRYFALL) && large?.startsWith(SCRYFALL) ? { src, large } : null;
}
