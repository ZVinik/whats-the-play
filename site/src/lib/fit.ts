import { boards } from "./play";
import type { Puzzle, View, ViewCard, ViewPlayer } from "./puzzle";
import { cardText, isCreature, SEATS, type Seat } from "./text";

export type Pile = { card: ViewCard; ids: number[] };
export type Lay = { lands: Pile[]; others: ViewCard[]; front: ViewCard[] };
export type Fight = View["combat"][number] & { span: number };
export type Measure = { width: number; tall: number; pills: number; front: number };
export type Fit = { cols: number; rows: Record<Seat, number>; edges: Record<Seat, number> };

const isLand = (puzzle: Puzzle, c: ViewCard) => !!c.name && !!puzzle.cards[c.name]?.land;

// The back row holds what isn't a creature: lands, piled by name and state, then the rest. A land that hosts an
// attachment stays a single card so the attachment can tuck under it. A card attached to a host in the other seat's
// row has nothing to tuck under, so it is drawn on its own. Creatures (animated lands too) face the centre line; those
// in combat are drawn in their fight's column instead, so a blocker sits opposite its attacker. `held` is the lands
// tapped by hand, which only the shown board has.
// Piles never key on the hover or drag glow: a glow that moved or resized the board would end the hover under the
// pointer and loop (in Chromium it once dropped the whole board). Only the user's own actions may change the layout.
export function layout(puzzle: Puzzle, p: ViewPlayer, v: View, held: number[]): Lay {
  const ids = new Set(p.battlefield.map((c) => c.id));
  const hosts = new Set(p.battlefield.map((c) => c.attached_to));
  const fighting = new Set(v.combat.flatMap((c) => [c.attacker, ...c.blockers]));
  const loose = p.battlefield.filter((c) => c.attached_to == null || !ids.has(c.attached_to));
  const back = loose.filter((c) => !isCreature(c) && !fighting.has(c.id));
  const piled = (c: ViewCard) => isLand(puzzle, c) && c.attached_to == null && !hosts.has(c.id);
  const piles = new Map<string, Pile>();
  for (const c of back.filter(piled)) {
    // cardText holds everything that sets a land apart (tapped, counters, damage); options match on it too.
    const key = cardText(puzzle, v, c.id) + (held.includes(c.id) ? "|pool" : "");
    // The newest copy is the pile's top (ids[0]), so a land just played lands on top, where its slide shows.
    piles.set(key, { card: c, ids: [c.id, ...(piles.get(key)?.ids ?? [])] });
  }
  const front = loose.filter((c) => isCreature(c) && !fighting.has(c.id));
  return { lands: [...piles.values()], others: back.filter((c) => !piled(c)), front };
}

export const byId = (v: View, id: number) => SEATS.flatMap((s) => v[s].battlefield.map((c) => ({ c, s }))).find((x) => x.c.id === id);
export const attachedTo = (v: View, s: Seat, id: number) => v[s].battlefield.filter((x) => x.attached_to === id);

// The fit: one card width for the whole battlefield, as big as the window allows without a play ever changing it
// (user, 2026-11-06; docs/design-system.md, Layout rules: "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum"). Every row is as wide and as tall as it gets anywhere in the puzzle (`wholeOf`,
// over every board it can show), so nothing resizes on a play, and a row only takes room its board can use; the room
// a board leaves shows between its lands and creatures, with at least ROW_GAP there. Land piles never widen the
// board: they overlap in their half when it is full (Lands.svelte), so a half of lands counts only its widest pile.
// Creatures and the other permanents are never overlapped, so they count at full width. Widths and heights are in
// card widths, so resizing the window still rescales. FRAME, STRIP and SHIFT mirror Card.svelte's --h, --step and
// --dx (5px on a card about 88px wide) and GAP the rows' gap in Board's CSS. Change them together. Combat takes
// no height: an attacker steps into the centre line's strip.
// `rows` is each side's height, which its half of the table is drawn at (see .side in Board.svelte's CSS), so the opponent's
// half takes only what their board needs and the centre line holds still. Your hand isn't counted: it has its own
// size (--hand), never the battlefield's. EDGE is the life emblem's column at the centre of each back row, and
// `edges` its height per seat, which Edge.svelte's CSS draws from (--edge, --edge-h): everything in it is sized in em of a
// font that is 0.12 card widths (an emblem about 1 card width across), so it scales with the cards and always fits.
// EDGE + 2 GAP puts each half's inner card 1 card width from the centre, as in Arena.
// - Your column ends BAND below your tallest back-row card (the cards hang from the row's top), with the emblem at its
//   bottom, its top about halfway up a card. The band holds your facts and step ladder left of the emblem and the pool
//   slot right of it, wider than the column: BAND_W is their span, centred.
// - The opponent's column is the strip of their hand's backs (BACKS of it visible), the emblem pulled up over it, and
//   two lines of facts: OPP_EDGE after the strip.
// PILL is one more pill (a floating pool, an effect), three lines at most.
const FRAME = 680 / 488, STRIP = 0.11, SHIFT = 0.06, GAP = 0.14, TUCK = 0.2;
const ROW_GAP = 0.25;
export const EDGE = 1.72, BACKS = 0.5;
const BAND = 0.3, BAND_W = 5.8, OPP_EDGE = 0.98, PILL = 0.45;
const turned = (c: ViewCard, held: number[]) => !!c.tapped || held.includes(c.id);
const across = (c: ViewCard, held: number[], n = 1) => (turned(c, held) ? FRAME + STRIP * (n - 1) : 1 + SHIFT * (n - 1));
const down = (c: ViewCard, held: number[], n = 1) => (turned(c, held) ? 1 + SHIFT * (n - 1) : FRAME + STRIP * (n - 1));
const row = (ws: number[]) => ws.reduce((a, b) => a + b, 0) + GAP * Math.max(0, ws.length - 1);

// A fight's column is as wide as its attacker or its blockers side by side, the same on both sides of the line.
export const spans = (v: View, held: number[]): Fight[] =>
  v.combat.map((f) => {
    const width = (ids: number[]) => row(ids.flatMap((id) => byId(v, id) ?? []).map((x) => across(x.c, held)));
    return { ...f, span: Math.max(1, width([f.attacker]), width(f.blockers)) };
  });

// Per side, in card widths: the widest row, the back row's cards (`tall`), the emblem's column and the front row.
export function measure(puzzle: Puzzle, v: View, held: number[]): Measure[] {
  const fights = spans(v, held);
  return SEATS.map((s) => {
    const { lands, others, front } = layout(puzzle, v[s], v, held);
    const tuck = (c: ViewCard) => TUCK * attachedTo(v, s, c.id).length;
    const fronts = row(front.map((c) => across(c, held)));
    // Both halves are as wide as the wider, so the column stays at the centre. Lands count their widest pile only.
    const halves = 2 * Math.max(0, ...lands.map((p) => across(p.card, held, p.ids.length)), row(others.map((c) => across(c, held)))) + EDGE + 2 * GAP;
    const backW = Math.max(halves, s === "expert" ? BAND_W : 0);
    const frontW = fights.length ? 2 * fronts + row(fights.map((f) => f.span)) + 2 * GAP : fronts;
    const tall = Math.max(FRAME, ...lands.map((p) => down(p.card, held, p.ids.length)), ...others.map((c) => down(c, held) + tuck(c)));
    const pills = PILL * ((v[s].pool.length ? 1 : 0) + v[s].command.length);
    const fighters = v.combat.flatMap((f) => [f.attacker, ...f.blockers]).flatMap((id) => byId(v, id) ?? []).filter((x) => x.s === s).map((x) => x.c);
    return {
      width: Math.max(backW, frontW),
      tall,
      pills,
      front: Math.max(FRAME, ...[...front, ...fighters].map((c) => down(c, held) + tuck(c))),
    };
  });
}

const most = (ms: Measure[]): Measure => ({
  width: Math.max(...ms.map((m) => m.width)),
  tall: Math.max(...ms.map((m) => m.tall)),
  pills: Math.max(...ms.map((m) => m.pills)),
  front: Math.max(...ms.map((m) => m.front)),
});

export function wholeOf(puzzle: Puzzle): Measure[] {
  const all = boards(puzzle).map((b) => measure(puzzle, b, []));
  return SEATS.map((_, i) => most(all.map((m) => m[i])));
}

export function fitOf(puzzle: Puzzle, v: View, held: number[], whole: Measure[]): Fit {
  // The shown board counts too: lands tapped by hand are on no stored board.
  const sides = measure(puzzle, v, held).map((m, i) => most([m, whole[i]]));
  // Your column ends BAND below the tallest back row; the opponent's is their backs and facts.
  const edges = sides.map((x, i) => (SEATS[i] === "expert" ? x.tall + BAND : BACKS + OPP_EDGE) + x.pills);
  const heights = sides.map((x, i) => Math.max(x.tall, edges[i]) + ROW_GAP + x.front);
  // A little slack, so rounding never squeezes a fight column and breaks its line-up with the other side.
  return {
    cols: Math.max(1, ...sides.map((x) => x.width)) + 0.1,
    rows: Object.fromEntries(SEATS.map((s, i) => [s, heights[i]])) as Record<Seat, number>,
    edges: Object.fromEntries(SEATS.map((s, i) => [s, edges[i]])) as Record<Seat, number>,
  };
}
