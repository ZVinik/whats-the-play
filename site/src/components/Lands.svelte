<script lang="ts" module>
  export type Extra = { group?: number[]; tag?: string; hand?: boolean };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ViewCard } from "../lib/puzzle";
  import type { Seat } from "../lib/text";

  // One side's back row: land piles on the left, then the other permanents that aren't creatures, as in Arena. Board
  // draws each card through its own snippets (`card` for a pile, `place` for a permanent with its attachments), so
  // clicks, drags, picks and glows stay in Board; this component only places them.
  type Props = {
    seat: Seat;
    piles: { card: ViewCard; ids: number[] }[];
    others: ViewCard[];
    card: Snippet<[Seat, ViewCard, Extra?]>;
    place: Snippet<[Seat, ViewCard]>;
  };
  let { seat, piles, others, card, place }: Props = $props();
</script>

<div class="lands">
  {#each piles as pile (pile.card.id)}{@render card(seat, pile.card, { group: pile.ids })}{/each}
  {#if others.length}<span class="gap"></span>{/if}
  {#each others as c (c.id)}{@render place(seat, c)}{/each}
</div>

<style>
  /* --w comes from the board, as for creatures: lands are full-size. Cards hang from the row's outer edge, so a
     deeper pile grows toward the centre line on both sides and the edges stay level. */
  .lands {
    display: flex;
    align-items: flex-start;
    gap: calc(var(--w) * 0.14);
    min-height: calc(var(--w) * 680 / 488);
  }
  .gap {
    width: calc(var(--w) * 0.2);
  }
</style>
