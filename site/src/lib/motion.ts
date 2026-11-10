import { entries } from "./events";
import type { Frame } from "./play";
import type { View } from "./puzzle";
import { find, SEATS, ZONES, type Seat } from "./text";

type Entry = ReturnType<typeof entries>[number];

// Which card of `next` is which card of `prev`: prev ID -> next ID, for the cards that exist in both. IDs are stable
// along a run's steps, so those pair by ID. A node's own view may come from another run (a merged node), with other
// IDs, so it pairs by description (`entries`): first the same state in the same zone, then the same name anywhere (a
// card that changed state or zone), each in order. Otherwise a Bear's ID could now be a Forest's and fly across the board.
function link(prev: View, next: View, byDesc: boolean): Map<number, number> {
  const out = new Map<number, number>();
  const [ps, ns] = [entries(prev), entries(next)];
  if (!byDesc) {
    for (const { card } of ps) if (find(next, card.id)) out.set(card.id, card.id);
    return out;
  }
  const left = new Set(ns);
  const keys: ((e: Entry) => string | undefined)[] = [(e) => e.group + e.desc, (e) => e.card.name && e.group, (e) => e.card.name && `${e.seat}|${e.card.name}`];
  for (const key of keys)
    for (const p of ps) {
      const k = out.has(p.card.id) ? undefined : key(p);
      const n = k === undefined ? undefined : [...left].find((x) => key(x) === k);
      if (n) {
        out.set(p.card.id, n.card.id);
        left.delete(n);
      }
    }
  return out;
}

export const pairs = (prev: Frame, next: Frame): [number, number][] => [...link(prev.view, next.view, next.final)];

// Cards gone from the battlefield or the hand, with the `data-zone` key of where they went, which their ghost flies to.
// A hand card that is nowhere afterwards went to the stack (no ID there), and a hidden one is an opponent's card played:
// neither has a place to fly to. A battlefield card that is nowhere afterwards is a token.
export function leaving(prev: View, next: View, byDesc = false): { id: number; to: string }[] {
  const l = link(prev, next, byDesc);
  return SEATS.flatMap((seat) =>
    (["hand", "battlefield"] as const).flatMap((zone) =>
      prev[seat][zone].flatMap((c) => {
        const now = l.has(c.id) ? find(next, l.get(c.id)!) : undefined;
        if (!now) return zone === "battlefield" && !c.hidden ? [{ id: c.id, to: `${seat}-graveyard` }] : [];
        return now.zone === zone || (zone === "hand" && now.zone === "battlefield") ? [] : [{ id: c.id, to: `${now.seat}-${now.zone}` }];
      }),
    ),
  );
}

// Cards new in a hand, as many as the player's library fell: a card returned to hand leaves the count alone, and a
// card the node had shown from the library (named there) is still a draw, so only the other zones count as "had it".
export function drawn(prev: View, next: View, byDesc = false): { id: number; seat: Seat }[] {
  const l = link(prev, next, byDesc);
  const had = new Set(SEATS.flatMap((s) => ZONES.filter((z) => z !== "library").flatMap((z) => prev[s][z])).map((c) => l.get(c.id)));
  return SEATS.flatMap((seat) =>
    next[seat].hand
      .filter((c) => !had.has(c.id))
      .slice(0, Math.max(0, prev[seat].library_count - next[seat].library_count))
      .map((c) => ({ id: c.id, seat })),
  );
}

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

export const still = () => typeof Element.prototype.animate !== "function" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// What is running from the last frame. A new frame finishes these first and removes their ghosts, so at Fast a slide
// never overlaps the next one and nothing is left behind. jsdom has no getAnimations, so the objects are kept here.
let running: { anim: Animation; ghost?: HTMLElement }[] = [];
export function settle() {
  for (const { anim, ghost } of running.splice(0)) {
    anim.finish();
    ghost?.remove();
  }
}
export function keep(anim: Animation, ghost?: HTMLElement) {
  running.push({ anim, ghost });
  return anim;
}

// 4a's FLIP: the element is already where it ends, and plays from `from` to there. Web Animations set no style
// attribute and inject no style element, so the CSP holds.
export function slide(el: Element, from: Box, ms = 350) {
  if (still()) return;
  const to = el.getBoundingClientRect();
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  keep(el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${to.width ? from.width / to.width : 1})` }, { transform: "none" }], { duration: ms, easing: "ease-out" }));
}
const moved = (el: Element, from: Box) => {
  const to = el.getBoundingClientRect();
  return Math.abs(from.left - to.left) > 0.5 || Math.abs(from.top - to.top) > 0.5 || Math.abs(from.width - to.width) > 0.5;
};

const cardEl = (table: Element, id: number) => table.querySelector(`[data-card="${id}"]`);

// Taken before a frame is shown: where every card is, and a copy of each card that is about to leave (its element
// is gone once the frame renders). A ghost loses its data-card, so no lookup finds it, and is inert.
export type Snap = { rects: Map<number, DOMRect>; ghosts: Map<number, { el: HTMLElement; to: string }> };
export function snap(table: HTMLElement, prev: View, next: Frame): Snap {
  const rects = new Map<number, DOMRect>();
  for (const el of table.querySelectorAll("[data-card]")) {
    const id = Number(el.getAttribute("data-card"));
    if (!rects.has(id)) rects.set(id, el.getBoundingClientRect());
  }
  const ghosts = new Map<number, { el: HTMLElement; to: string }>();
  if (still()) return { rects, ghosts };
  for (const { id, to } of leaving(prev, next.view, next.final)) {
    const el = cardEl(table, id);
    if (!el || to.endsWith("-hand")) continue; // a card back in the hand slides there as itself
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-card");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    ghost.classList.add("ghost");
    // Its footprint and card width are the original's: a card's --w comes from the row it sat in, which the table lacks.
    const [r, t] = [rects.get(id)!, table.getBoundingClientRect()];
    const own = getComputedStyle(el).getPropertyValue("--w");
    if (own) ghost.style.setProperty("--w", own);
    Object.assign(ghost.style, { position: "absolute", margin: "0", zIndex: "50", pointerEvents: "none", left: `${r.left - t.left}px`, top: `${r.top - t.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    ghosts.set(id, { el: ghost, to });
  }
  return { rects, ghosts };
}

// A damage step merged into a death trigger's frame (play.ts `absorbed`) is not `step`, so `merged` is read too.
export const flashesRed = ({ step, merged = [] }: Frame) => [step, ...merged].some((s) => s?.kind === "damage");

// Plays the move from the board `s` was taken on to the one now shown: draws come out of the library pile, cards that
// left fly (as the ghosts) to their zone, and every other card whose place changed slides from where it was. `skip` is
// for cards another animation already moves. A death in the damage step flashes red.
export function glide(table: HTMLElement, s: Snap, prev: View, next: Frame, ms: number, skip = new Set<number>()) {
  if (still()) return;
  const done = new Set(skip);
  const zone = (key: string) => table.querySelector(`[data-zone="${key}"]`);
  // A ghost shrinks to a pile's size; a count is a line of text, so it only travels there (a scale would stretch it).
  const scaleTo = (key: string, from: number, to: number) => (zone(key)?.hasAttribute("data-count") || !from ? 1 : to / from);
  for (const { id, seat } of drawn(prev, next.view, next.final)) {
    const [el, pile] = [cardEl(table, id), zone(`${seat}-library`)];
    if (el && pile) slide(el, pile.getBoundingClientRect(), ms);
    done.add(id);
  }
  for (const [a, b] of link(prev, next.view, next.final)) {
    const [el, from] = [cardEl(table, b), s.rects.get(a)];
    if (el && from && !done.has(b) && moved(el, from)) slide(el, from, ms);
  }
  const red = flashesRed(next);
  for (const [id, { el: ghost, to: key }] of s.ghosts) {
    const dest = zone(key)?.getBoundingClientRect();
    if (!dest) continue;
    table.append(ghost);
    const from = s.rects.get(id)!;
    const dx = dest.left + dest.width / 2 - (from.left + from.width / 2);
    const dy = dest.top + dest.height / 2 - (from.top + from.height / 2);
    const to: Keyframe = { transform: `translate(${dx}px, ${dy}px) scale(${scaleTo(key, from.width, dest.width)})`, opacity: 0 };
    const start: Keyframe = { transform: "none", opacity: 1 };
    if (red) [start.filter, to.filter] = ["none", "sepia(1) saturate(8) hue-rotate(-50deg)"];
    const anim = keep(ghost.animate([start, to], { duration: ms * 1.4, easing: "ease-in", fill: "forwards" }), ghost);
    anim.onfinish = () => ghost.remove();
  }
}
