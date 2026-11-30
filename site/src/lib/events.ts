import type { View, ViewCard } from "./puzzle";
import { SEATS, cap, cardName, counterText, defenderName, isCreature, keywordText, planeswalkers, possessive, type Seat, type Zone } from "./text";

type Entry = { card: ViewCard; seat: Seat; zone: Zone; desc: string; group: string };

// A card's whole state without its ID, which differs between runs. References to other cards (attached, exiled
// until) go by name for the same reason.
export function entries(v: View): Entry[] {
  const ref = (id: number | null | undefined) => (id == null ? null : cardName(v, id));
  return SEATS.flatMap((seat) =>
    (["hand", "battlefield", "graveyard", "exile", "library"] as const).flatMap((zone) =>
      v[seat][zone].map((card) => {
        const { id, attached_to, until_leaves, counters, ...rest } = card;
        const state = { ...rest, counters, on: ref(attached_to), until: ref(until_leaves) };
        return { card, seat, zone, desc: JSON.stringify(Object.entries(state).sort()), group: `${seat}|${zone}|${card.name ?? ""}` };
      }),
    ),
  );
}

const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

// Magic writes a zero component with the other's sign: "+1/+0", "-1/-0".
const pt = (p: number, t: number) => {
  const zero = (other: number) => (other < 0 ? "-0" : "+0");
  return `${p ? sign(p) : zero(t)}/${t ? sign(t) : zero(p)}`;
};

// The parts of one note for a card that stayed. The +1/+1 counter shift is taken out of the P/T change so a counter
// isn't reported twice; what a counter doesn't explain (a +1/+0 equipment beside it) still shows.
function changes(before: View, after: View, b: ViewCard, a: ViewCard, attacking: boolean, ending: boolean, paid: boolean, nameOf: (v: View, id: number) => string): { parts: string[]; ended?: string } {
  const parts: string[] = [];
  let shift = 0;
  for (const k of [...new Set([...Object.keys(b.counters ?? {}), ...Object.keys(a.counters ?? {})])].sort()) {
    const d = (a.counters?.[k] ?? 0) - (b.counters?.[k] ?? 0);
    if (paid && k === "LOYALTY") continue;
    if (k === "P1P1") shift += d;
    if (k === "M1M1") shift -= d;
    if (d) parts.push(`${d > 0 ? "gets" : "loses"} ${Math.abs(d) === 1 ? "a " : ""}${counterText(k, Math.abs(d))}`);
  }
  const [dp, dt] = [(a.power ?? 0) - (b.power ?? 0), (a.toughness ?? 0) - (b.toughness ?? 0)];
  // At the end of the turn a drop no counter explains is an effect wearing off (a landfall +1/+1), said as the effect.
  let ended: string | undefined;
  const [rp, rt] = [dp - shift, dt - shift];
  if (rp || rt) {
    if (ending && rp <= 0 && rt <= 0) ended = pt(-rp, -rt);
    else parts.push(`gets ${pt(rp, rt)}`);
  }
  const [kb, ka] = [b.keywords ?? [], a.keywords ?? []];
  const said = (k: string) => keywordText(k, a.name ?? "");
  for (const k of ka.filter((k) => !kb.includes(k) && said(k))) parts.push(`gains ${said(k)}`);
  for (const k of kb.filter((k) => !ka.includes(k) && said(k))) parts.push(`loses ${said(k)}`);
  if ((a.damage ?? 0) !== (b.damage ?? 0)) parts.push(a.damage ? `has ${a.damage} damage` : "is healed");
  const host = (v: View, c: ViewCard) => (c.attached_to == null ? null : nameOf(v, c.attached_to));
  if (host(after, a) !== host(before, b)) parts.push(a.attached_to == null ? "is unattached" : `is attached to ${host(after, a)}`);
  if (isCreature(a) && !!a.tapped !== !!b.tapped && !attacking) parts.push(a.tapped ? "taps" : "untaps");
  return { parts, ended };
}

// The two views may come from different runs (a merged node keeps the first path's view), so cards are matched by
// description, never by ID. Notes state only what the views show and never guess a cause.
export const events = (before: View, after: View): string[] => Object.values(steps(before, after)).flat();

// What the step's option adds to what the views show, with IDs in `before`. `attackers` is the attack the step declared:
// one step can hold a whole combat, and the end view no longer shows who attacked, so they read "attacks", never
// "taps". `blocks` is the option's block declaration; the views' `combat` is empty on most attack edges, so it is
// never read. `land` is the card the option plays: the Reveal (seatless) says it was played, not that it entered. `cast` is the card the option casts: whatever it did in its own edge, it was not discarded. `loyalty`: the planeswalker whose loyalty ability this step activates, whose cost the line already says, so its LOYALTY counter loss gets no note. `ending`: the step runs into the end of the turn, where a pump wearing off shows as a P/T drop.
// `at`: the planeswalker each attacker attacks (absent: the opponent), named in `before`. `creatures`: names seen with a power or toughness anywhere in the walk. A creature shrunk to 0/0 reads as a land in its
// own view (isCreature), so its death is told by name; the views carry no types.
export type Step = { attackers?: number[]; blocks?: Record<string, number[]>; cast?: number; land?: number; ending?: boolean; loyalty?: number; at?: Record<string, number>; creatures?: Set<string>; seatless?: boolean };

// A step's notes in Magic's order, in parts so the log can put an attack's triggers and the simulated-blocks label
// between them.
export function steps(before: View, after: View, { attackers = [], blocks = {}, cast, land, ending = false, loyalty, at = {}, creatures, seatless = false }: Step = {}) {
  const nameOf = (v: View, id: number) => cardName(v, id, seatless);
  const [bs, as] = [entries(before), entries(after)];
  let left: Entry[] = [];
  let entered: Entry[] = [];
  const stayed: [Entry, Entry][] = [];
  for (const group of new Set([...bs, ...as].map((e) => e.group))) {
    const [lb, la] = [bs.filter((e) => e.group === group), as.filter((e) => e.group === group)];
    for (const e of [...lb]) {
      const j = la.findIndex((x) => x.desc === e.desc);
      if (j < 0) continue;
      la.splice(j, 1);
      lb.splice(lb.indexOf(e), 1);
    }
    const n = Math.min(lb.length, la.length);
    for (let i = 0; i < n; i++) stayed.push([lb[i], la[i]]);
    left.push(...lb.slice(n));
    entered.push(...la.slice(n));
  }

  const moves: [Entry, Entry][] = [];
  for (const from of [...left]) {
    const to = entered.find((e) => from.card.name && e.card.name === from.card.name && e.seat === from.seat && e.zone !== from.zone);
    if (!to) continue;
    moves.push([from, to]);
    left = left.filter((e) => e !== from);
    entered = entered.filter((e) => e !== to);
  }

  const combat = Object.entries(blocks).map(([a, bs]) => `${cap(nameOf(before, Number(a)))} ${bs.length ? `blocked by ${bs.map((b) => nameOf(before, b)).join(" and ")}` : "unblocked"}`);
  const out: string[] = [];

  const gone: [Entry, Entry | undefined][] = [
    ...moves.filter(([f]) => f.zone === "battlefield"),
    ...left.filter((e) => e.zone === "battlefield").map((e): [Entry, undefined] => [e, undefined]),
  ];
  for (const [from, to] of gone) {
    const creature = isCreature(from.card) || creatures?.has(from.card.name ?? "") === true;
    const fate = !to
      ? from.card.token && creature ? "died" : "left the battlefield"
      : to.zone === "graveyard" ? (creature ? "died" : "went to the graveyard")
      : to.zone === "hand" ? "returned to hand"
      : to.zone === "exile" ? (to.card.until_leaves != null ? `was exiled until ${nameOf(after, to.card.until_leaves)} leaves` : "was exiled")
      : "went to the library";
    out.push(`${cap(nameOf(before, from.card.id))} ${fate}`);
  }

  for (const seat of SEATS) {
    const who = seat === "expert" ? "You" : "The opponent";
    const what = (es: Entry[]) => {
      const unseen = es.filter((e) => e.card.hidden).length;
      const named = es.filter((e) => !e.card.hidden).map((e) => `${e.card.name}${e.card.sampled ? " (simulated)" : ""}`);
      return [...named, ...(unseen ? [`${unseen} card${unseen > 1 ? "s" : ""}`] : [])].join(", ");
    };
    const movedTo = (from: Zone, to: Zone) => moves.filter(([f, t]) => f.seat === seat && f.zone === from && t.zone === to && f.card.id !== cast).map(([, t]) => t);
    const drawn = entered.filter((e) => e.seat === seat && e.zone === "hand");
    const graveyard = entered.filter((e) => e.seat === seat && e.zone === "graveyard");
    // Unseen cards leaving a hand pair with graveyard arrivals as discards; arrivals the library count explains are
    // mills; the rest (a spell resolving) the views can't attribute, so it gets no note.
    const unseenOut = left.filter((e) => e.seat === seat && e.zone === "hand" && e.card.hidden).length;
    const room = Math.max(0, before[seat].library_count - after[seat].library_count - drawn.length);
    const discarded = [...movedTo("hand", "graveyard"), ...graveyard.slice(0, unseenOut)];
    const milled = [...movedTo("library", "graveyard"), ...graveyard.slice(unseenOut, unseenOut + room)];
    if (drawn.length) out.push(`${who} drew ${what(drawn)}`);
    if (discarded.length) out.push(`${who} discarded ${what(discarded)}`);
    if (milled.length) out.push(`${who} milled ${what(milled)}`);
  }

  const arrived = [...moves.map(([, t]) => t), ...entered].filter((e) => e.zone === "battlefield");
  for (const e of arrived) out.push(seatless && e.card.id === land ? `Played ${cap(nameOf(after, e.card.id))}` : `${cap(nameOf(after, e.card.id))} ${e.card.token ? "was created" : "entered the battlefield"}`);

  for (const [b, a] of stayed.filter(([b]) => b.zone === "battlefield")) {
    const { parts, ended } = changes(before, after, b.card, a.card, attackers.includes(b.card.id), ending, b.card.id === loyalty, nameOf);
    const name = cap(nameOf(after, a.card.id));
    if (parts.length) out.push(`${name} ${parts.join(", ")}`);
    if (ended) out.push(`${possessive(name)} ${ended} ends`);
  }

  for (const seat of SEATS)
    if (before[seat].life !== after[seat].life) out.push(`${seat === "expert" ? (seatless ? "Life" : "You") : "The opponent"}: ${before[seat].life} → ${after[seat].life}`);
  return { attacks: attackers.map((id) => `${cap(nameOf(before, id))} attacks${at[id] === undefined ? "" : ` ${defenderName(before, at[id], planeswalkers(before), false)}`}`), combat, rest: out };
}
