<script lang="ts" module>
  export type Extra = { group?: number[]; tag?: string; hand?: boolean };
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ViewCard } from "../lib/puzzle";
  import type { Seat } from "../lib/text";

  // One side's back row. Board draws each card through its own `card` snippet, so clicks, drags, picks and glows
  // stay in Board; this component only places them.
  type Props = { seat: Seat; piles: { card: ViewCard; ids: number[] }[]; card: Snippet<[Seat, ViewCard, Extra?]> };
  let { seat, piles, card }: Props = $props();
</script>

<div class="lands">{#each piles as pile (pile.card.id)}{@render card(seat, pile.card, { group: pile.ids })}{/each}</div>

<style>
  .lands {
    --w: 4rem;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 14px 16px;
    padding: 8px 0 0 8px;
  }
  :global(.expert) .lands {
    align-items: flex-end;
  }
</style>
