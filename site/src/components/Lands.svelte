<script lang="ts" module>
  export type Extra = { group?: number[]; tag?: string; via?: string; hand?: boolean };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ViewCard } from "../lib/puzzle";
  import type { Seat } from "../lib/text";

  // One side's back row: land piles to the left, the life emblem (`edge`) at the centre of the side's edge, and the
  // other permanents that aren't creatures to its right, as in Arena. Board draws every card through its own snippets
  // (`card` for a pile, `place` for a permanent with its attachments), so clicks, drags, picks and glows stay in Board;
  // this component only places them. `fit` in lib/fit.ts counts this row as the emblem's column between two halves as wide as
  // the wider of the lands and the rest, so the column always sits at the board's centre. The lands' half counts only
  // its widest pile: when its piles don't fit they overlap, as in Arena, rather than shrink every card on the board
  // (user, 2026-11-06). Only lands do: the other permanents are never covered.
  type Props = {
    seat: Seat;
    piles: { card: ViewCard; ids: number[] }[];
    others: ViewCard[];
    card: Snippet<[Seat, ViewCard, Extra?]>;
    place: Snippet<[Seat, ViewCard]>;
    edge: Snippet<[Seat]>;
  };
  let { seat, piles, others, card, place, edge }: Props = $props();
</script>

<div class="row">
  <div class="lands" data-pack="end">{#each piles as pile (pile.card.id)}<div class="slot">{@render card(seat, pile.card, { group: pile.ids })}</div>{/each}</div>
  {@render edge(seat)}
  <div class="others" data-pack="start">{#each others as c (c.id)}{@render place(seat, c)}{/each}</div>
</div>

<style>
  /* --w comes from the board, as for creatures: lands are full-size. */
  .row {
    flex: 1;
    display: grid;
    /* Equal halves keep the emblem's column at the board's centre whatever they hold; `fitOf` makes both fit. */
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: inherit;
    gap: calc(var(--w) * 0.14);
    min-height: calc(var(--w) * 680 / 488);
  }
  /* Both halves pack toward the emblem, a gap from it on each side, so the row reads as one board; the outer ends stay
     empty until a half is full (user, 2026-11-03). The packing is read from data-pack, which a test can see. */
  .lands,
  .others {
    display: flex;
    align-items: inherit;
    gap: calc(var(--w) * 0.14);
  }
  [data-pack="end"] {
    justify-content: flex-end;
  }
  /* A slot can shrink below its pile, which then overhangs the next slot and is drawn under it (later slots paint on
     top), so each pile keeps its left part, count badge included, in view. The last pile, by the emblem, never shrinks:
     its overhang would cover the emblem's column. Hovering a pile lifts it above its neighbours. */
  .slot {
    flex: 0 1 auto;
    min-width: 0;
  }
  .slot:last-child {
    flex-shrink: 0;
  }
  .slot:hover {
    z-index: 3;
  }
  [data-pack="start"] {
    justify-content: flex-start;
  }
</style>
