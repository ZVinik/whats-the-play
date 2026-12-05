<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ViewCard } from "../lib/puzzle";
  import type { Seat } from "../lib/text";
  import type { Extra } from "./Lands.svelte";

  // Your hand along the table's bottom edge. `beside` are cards from other zones you may play, set slightly apart after
  // the hand; Board draws every card (`card`), so clicks, drags and glows stay there.
  type Props = {
    cards: ViewCard[];
    beside: { c: ViewCard; tag?: string; via?: string }[];
    card: Snippet<[Seat, ViewCard, Extra?]>;
  };
  let { cards, beside, card }: Props = $props();
  const n = $derived(cards.length + beside.length);
</script>

<div class="bottom">
  <div class="hand" data-zone="expert-hand" style:--count={n}>
    {#each cards as c, i (c.id)}
      <div class="fan" style:--o={i - (n - 1) / 2}>{@render card("expert", c, { hand: true })}</div>
    {/each}
    {#each beside as { c, tag, via }, i (c.id)}
      <div class="fan apart" style:--o={cards.length + i - (n - 1) / 2}>{@render card("expert", c, { hand: true, tag, via })}</div>
    {/each}
  </div>
</div>

<style>
  /* The hand runs off the table's bottom edge, as in Arena: .bottom reaches over the table's --space-2 padding to that edge
     and clips what hangs below it, but nothing above, so a hovered card rises clear. */
  :global(.expert) .bottom {
    order: 3;
    height: calc(var(--hand-row) + var(--space-2));
    margin-bottom: calc(-1 * var(--space-2));
    box-sizing: border-box;
    clip-path: inset(-100vh -100vw 0 -100vw);
  }

  /* Your hand along the bottom, alone in its row (your piles are in the rail), so it centres on `.main` and so on your
     emblem. */
  .bottom {
    display: flex;
    justify-content: center;
    padding-top: var(--space-1);
  }
  /* The hand keeps one card size whatever it holds, so it never resizes as it empties or the board splits (the Reveal's
     half-width boards). What doesn't fit overlaps by a negative margin, as Arena fans a big hand and the opponent's backs
     do: each card's left strip (its name) still shows and a hovered card rises whole. --m is that margin, 8px at most (--space-2); the
     row is --width because 100% would be circular on this shrink-to-fit item, and --count includes the cards set apart. */
  :global(.expert) .hand {
    --w: var(--hand);
    --m: min(8px, calc((var(--width) - var(--space-3) - var(--count) * var(--hand)) / (var(--count) - 1)));
    display: flex;
    justify-content: center;
    padding: var(--space-2) 0 0;
  }
  .hand .fan + .fan {
    margin-left: var(--m);
  }
  /* The fan: each card tilts by its distance from the middle and drops a little at the ends. */
  .fan {
    rotate: calc(var(--o) * 2deg);
    translate: 0 calc(var(--o) * var(--o) * 1px);
    transition: translate 0.2s;
  }
  /* Set slightly apart, so a card from another zone never reads as one in hand. */
  .hand .fan + .apart {
    margin-left: calc(var(--m) + var(--space-3));
  }
  /* A hovered hand card rises until all of it shows. */
  .hand .fan:hover {
    z-index: 5;
    translate: 0 calc(var(--hand) * 680 / 488 * -0.38 - var(--space-2));
  }
</style>
