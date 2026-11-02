<script lang="ts">
  import { imageFor } from "../lib/interact";
  import type { Puzzle, ViewCard } from "../lib/puzzle";
  import { counterText, grantedKeywords, isCreature, printedPT } from "../lib/text";

  type Props = {
    puzzle: Puzzle;
    card: ViewCard;
    count?: number; // a pile of identical lands
    tag?: string; // why an exiled card is there
    selected?: boolean;
    onclick?: () => void;
  };
  let { puzzle, card, count = 1, tag, selected = false, onclick }: Props = $props();

  let hovered = $state(false);
  const image = $derived(imageFor(puzzle, card));
  const creature = $derived(isCreature(card));
  // The image already prints the base P/T; only a changed value (a counter, a pump) needs a badge.
  const printed = $derived(printedPT(puzzle, card));
  const changed = $derived(
    creature && (!printed || printed[0] !== String(card.power) || printed[1] !== String(card.toughness)),
  );
  const granted = $derived(grantedKeywords(puzzle, card));
  const counters = $derived(Object.entries(card.counters ?? {}).filter(([, n]) => n > 0));
</script>

{#snippet face()}
  {#if card.hidden}
    <span class="back"></span>
  {:else}
    {#if image}
      <img src={image.src} alt={card.name} />
    {:else}
      <span class="text">
        <strong>{card.name}</strong>
        {#if creature}<span>{card.power}/{card.toughness}</span>{/if}
        {#each card.abilities ?? [] as line}<span>{line}</span>{/each}
      </span>
    {/if}
    <span class="marks">
      {#if image && changed}<span class="mark">{card.power}/{card.toughness}</span>{/if}
      {#each counters as [kind, n]}<span class="mark">{counterText(kind, n)}</span>{/each}
      {#if card.damage}<span class="mark">{card.damage} damage</span>{/if}
      {#if card.sick && creature}<span class="mark">summoning sick</span>{/if}
      {#if granted.length}<span class="mark">{granted.join(", ")}</span>{/if}
      {#if card.sampled}<span class="mark">simulated</span>{/if}
      {#if tag}<span class="mark">{tag}</span>{/if}
      {#if count > 1}<span class="mark">x{count}</span>{/if}
    </span>
  {/if}
{/snippet}

<div
  class="card"
  class:tapped={card.tapped}
  class:hidden={card.hidden}
  class:selected
  data-card={card.id}
  role="presentation"
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => (hovered = false)}
>
  {#if onclick && !card.hidden}
    <button type="button" class="face" {onclick}>{@render face()}</button>
  {:else}
    <div class="face">{@render face()}</div>
  {/if}
  {#if hovered && image}<img class="large" src={image.large} alt="" />{/if}
</div>

<style>
  .card {
    position: relative;
    width: 6.5rem;
    transition: transform 0.2s;
  }
  .tapped {
    transform: rotate(90deg);
    margin: 0 1.6rem;
  }
  .face {
    display: block;
    width: 100%;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 6px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  button.face {
    cursor: pointer;
  }
  .selected .face {
    border-color: gold;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
  }
  .hidden .face {
    aspect-ratio: 488 / 680;
    background: #445;
    border-radius: 6px;
  }
  .back {
    display: block;
    min-height: 1rem;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.4rem;
    min-height: 8rem;
    box-sizing: border-box;
    border: 1px solid #889;
    border-radius: 6px;
    background: #fff;
    color: #111;
    font-size: 0.75rem;
  }
  .marks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem;
    margin-top: 0.15rem;
  }
  .mark {
    padding: 0 0.3rem;
    border-radius: 3px;
    background: #222;
    color: #fff;
    font-size: 0.65rem;
  }
  .large {
    position: absolute;
    z-index: 10;
    top: 0;
    left: 100%;
    width: 18rem;
    pointer-events: none;
  }
</style>
