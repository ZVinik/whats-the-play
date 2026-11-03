<script lang="ts" module>
  export type Extra = { group?: number[]; tag?: string; hand?: boolean };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ViewCard } from "../lib/puzzle";
  import type { Seat } from "../lib/text";

  // One side's back row: land piles to the left, the life emblem (`edge`) at the centre of the side's edge, and the
  // other permanents that aren't creatures to its right, as in Arena. Board draws every card through its own snippets
  // (`card` for a pile, `place` for a permanent with its attachments), so clicks, drags, picks and glows stay in Board;
  // this component only places them. Board's `fit` counts this row as the emblem's column between two halves as wide as
  // the wider of the lands and the rest, so the column always sits at the board's centre.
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
  <div class="lands" data-pack="end">{#each piles as pile (pile.card.id)}{@render card(seat, pile.card, { group: pile.ids })}{/each}</div>
  {@render edge(seat)}
  <div class="others" data-pack="start">{#each others as c (c.id)}{@render place(seat, c)}{/each}</div>
</div>

<style>
  /* --w comes from the board, as for creatures: lands are full-size. */
  .row {
    flex: 1;
    display: grid;
    /* Equal halves keep the emblem's column at the board's centre whatever they hold; `fit` makes both fit. */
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
  [data-pack="start"] {
    justify-content: flex-start;
  }
</style>
