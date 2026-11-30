import type { Option, Puzzle, PuzzleNode, View, ViewCard } from "./puzzle";
import { cardText, find, planeswalkers, SEATS, ZONES, type Zone } from "./text";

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

// The planeswalkers an attack at this node can name: those some option's `at` holds, in board order. Empty on a board
// without any, which is also what keeps the target picker off it.
export function walkersAt(node: PuzzleNode): number[] {
  const offered = new Set(node.options.flatMap((o) => Object.values(o.label.at ?? {})));
  return planeswalkers(node.state).filter((id) => offered.has(id));
}

// Identical creatures are interchangeable, so a click on Bears B may stand for the option that names Bears A; the
// multiset of cardText keeps a countered or granted-Flying Bears from standing in for a plain one. `at` maps an attacker
// to the planeswalker picked for it (absent: the opponent); the option must have the same defender map, an identical
// creature's defender travelling with its text.
export function attackOption(p: Puzzle, node: PuzzleNode, selected: number[], at: Record<number, number> = {}): Option | undefined {
  const attackers = (o: Option) => o.label.attackers ?? [];
  const defender = (o: Option, id: number) => o.label.at?.[id] ?? 0;
  const pairs = (ids: number[], to: (id: number) => number) => ids.map((id) => `${cardText(p, node.state, id)}|${to(id)}`).sort().join("\n");
  const want = pairs(selected, (id) => at[id] ?? 0);
  return (
    node.options.find((o) => sameSet(attackers(o), selected) && attackers(o).every((id) => defender(o, id) === (at[id] ?? 0))) ??
    node.options.find((o) => attackers(o).length === selected.length && pairs(attackers(o), (id) => defender(o, id)) === want)
  );
}

// A drop on the battlefield casts or plays; an activate (cycling, channel) is click only.
export const castOptions = (p: Puzzle, node: PuzzleNode, cardId: number) =>
  cardOptions(p, node, cardId).filter((o) => o.label.action === "cast" || o.label.action === "play_land");

type Named = number | string; // a card ID, or "expert" / "opponent" for a player

// Which label key holds the IDs a choice node's options name. Payments and library searches are not here: they
// keep the panel's list.
const NAMES: Record<string, "targets" | "cards"> = { targets: "targets", cost: "cards", discard: "cards" };
const BOARD_ZONES: Zone[] = ["hand", "battlefield", "graveyard", "exile"];

const named = (node: PuzzleNode, o: Option): Named[] => {
  const ids = o.label[NAMES[node.kind]];
  return Array.isArray(ids) ? ids : [];
};

// True when the board can show every answer: each ID is a player or a visible card. An ID the board lacks (a
// hidden card, a library card, a stack object) would leave its option unreachable, so the whole node keeps the list.
export const boardChoice = (node: PuzzleNode): boolean =>
  node.kind in NAMES &&
  node.options.length > 0 &&
  node.options.every((o) => Array.isArray(o.label[NAMES[node.kind]]) && named(node, o).every((id) => {
    const f = find(node.state, id);
    return typeof id === "string" ? id === "expert" || id === "opponent" : !!f && !f.card.hidden && BOARD_ZONES.includes(f.zone);
  }));

// Options are deduplicated, so a card identical to a named one (same zone, same cardText) stands in for it.
export function selectable(p: Puzzle, node: PuzzleNode): Set<Named> {
  const out = new Set<Named>();
  for (const id of node.options.flatMap((o) => named(node, o))) {
    out.add(id);
    const here = find(node.state, id);
    if (!here) continue;
    const text = cardText(p, node.state, id);
    for (const seat of SEATS)
      for (const c of node.state[seat][here.zone]) if (cardText(p, node.state, c.id) === text) out.add(c.id);
  }
  return out;
}

// The options the picks could mean. Stages, first that matches wins: the IDs in click order, the IDs as a multiset,
// then the same by cardText (a Bears for a Bears). `ordered` says the match respects the click order.
function stage(p: Puzzle, node: PuzzleNode, picked: Named[]) {
  const texts = (ids: Named[]) => ids.map((id) => (typeof id === "string" ? id : cardText(p, node.state, id)));
  const stages: [(ids: Named[]) => string[], boolean][] = [
    [(ids) => ids.map(String), true],
    [(ids) => ids.map(String).sort(), false],
    [texts, true],
    [(ids) => texts(ids).sort(), false],
  ];
  for (const [form, ordered] of stages) {
    const want = JSON.stringify(form(picked));
    const options = node.options.filter((o) => JSON.stringify(form(named(node, o))) === want);
    if (options.length) return { options, ordered, texts };
  }
  return { options: [], ordered: false, texts };
}

export const choiceOptions = (p: Puzzle, node: PuzzleNode, picked: Named[]): Option[] => stage(p, node, picked).options;

// The one option a click can take at once: the picks name it in click order, and no option wants more targets after them.
export function autoOption(p: Puzzle, node: PuzzleNode, picked: Named[]): Option | undefined {
  const { options, ordered, texts } = stage(p, node, picked);
  const head = JSON.stringify(texts(picked));
  const longer = node.options.some((o) => {
    const ids = named(node, o);
    return ids.length > picked.length && JSON.stringify(texts(ids.slice(0, picked.length))) === head;
  });
  return picked.length && ordered && options.length === 1 && !longer ? options[0] : undefined;
}

const SCRYFALL = "https://cards.scryfall.io/";
// Every hidden card shows this, the standard Magic back (the card_back_id the bulk data gives every card). It is a
// constant, not puzzle data, so it needs no host check; imageFor stays null for hidden cards, so they open no preview.
export const CARD_BACK = "https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg";

// A prepare spell's name is in every host creature's entry (five FRA spells have three hosts) and `cards` is keyed by name,
// so the name alone reaches whichever entry came first. `host` is the creature's own entry key, whose card is the right one.
export function imageFor(p: Puzzle, card: ViewCard, host?: string): { src: string; large: string } | null {
  // The pipeline keys `cards` by the names views show, so a spell cast from its Adventure face reaches the stack under
  // a name with no entry of its own (Meager Meal, under Gollum, Silent Slinker).
  const name = card.hidden ? undefined : card.name;
  const own = host && name && p.cards[host]?.names.includes(name) ? p.cards[host] : undefined;
  const info = own ?? (name ? (p.cards[name] ?? Object.values(p.cards).find((c) => c.names.includes(name))) : undefined);
  if (!info) return null;
  const i = info.faces.length === 1 ? 0 : info.names.indexOf(card.name!);
  const [src, large] = [info.faces[i], info.large[i]];
  return src?.startsWith(SCRYFALL) && large?.startsWith(SCRYFALL) ? { src, large } : null;
}

// A stack item carries no host, so a shared spell's host is the one creature entry on your battlefield that holds its name
// as a second face; with two different hosts there is no telling, and the name's own entry stands.
export function stackHost(p: Puzzle, v: View, name: string): string | undefined {
  if (p.cards[name]?.names[0] === name) return undefined;
  const hosts = new Set(v.expert.battlefield.flatMap((c) => (c.name && c.name !== name && p.cards[c.name]?.names.includes(name) ? [c.name] : [])));
  return hosts.size === 1 ? [...hosts][0] : undefined;
}
