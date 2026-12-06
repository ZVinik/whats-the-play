<script lang="ts">
  import { untrack } from "svelte";
  import { CARD_BACK, imageFor } from "../lib/interact";
  import { keep, still } from "../lib/motion";
  import type { Puzzle, ViewCard } from "../lib/puzzle";
  import { colorMark, counterText, grantedKeywords, isCreature, printedPT } from "../lib/text";

  type Props = {
    puzzle: Puzzle;
    card: ViewCard;
    count?: number; // a pile of identical lands
    tag?: string; // why an exiled card is there
    via?: string; // a prepared spell's host creature: its own `cards` entry holds the printed card
    inPlay?: boolean; // on the battlefield, where a counter, anthem or pump applies
    compact?: boolean; // on a split Reveal board: P/T on every creature, badges at a fixed text size
    selected?: boolean;
    tgt?: boolean; // a choice on the board can take this card
    dim?: boolean; // a choice is open and this card is not an answer
    playable?: boolean; // a click on it does something here: the blue edge glow
    gold?: number; // how many of a pile the hovered or dragged spell will tap, counted from the top
    bad?: string; // why the pool can't pay for this card, shown as its tooltip
    chosen?: number; // how many of a pile are picked
    draggable?: boolean;
    ondragstart?: (e: DragEvent) => void;
    ondragend?: () => void;
    onclick?: (e: MouseEvent) => void;
    onhover?: (large: string | null) => void; // the Board draws the preview, outside any rotation
    onaim?: (on: boolean) => void; // the pointer is on the card: the Board glows the lands it would tap
  };
  let { puzzle, card, count = 1, tag, via, inPlay = false, compact = false, selected = false, tgt = false, dim = false, playable = false, gold = 0, bad, chosen = 0, draggable = false, ondragstart, ondragend, onclick, onhover, onaim }: Props = $props();

  const image = $derived(imageFor(puzzle, card, via));
  const creature = $derived(isCreature(card));
  // The image already prints the base P/T; only a changed value (a counter, a pump) needs a badge, and only in play:
  // Forge can carry a script P/T that differs from the printed one, and an anthem doesn't reach a hand card. A star
  // P/T is defined by the card's own text, so Forge's value is right in any zone.
  const printed = $derived(printedPT(puzzle, card));
  const changed = $derived(
    creature &&
      (inPlay || !!printed?.some((v) => v.includes("*"))) &&
      (!printed || printed[0] !== String(card.power) || printed[1] !== String(card.toughness)),
  );
  const granted = $derived(grantedKeywords(puzzle, card));
  const color = $derived(inPlay ? colorMark(puzzle, card) : null);
  const counters = $derived(Object.entries(card.counters ?? {}).filter(([, n]) => n > 0));
  // The copies under a pile's top card: deepest first, so each paints under the one after it.
  const under = $derived(Array.from({ length: count - 1 }, (_, i) => count - 1 - i));

  // A red flash on the face when damage rises while the card is shown, as a step deals it. A card that appears already
  // damaged does not flash: `seen` starts at its damage. Through Web Animations, so no style attribute is written.
  let box: HTMLElement | undefined;
  let seen = untrack(() => card.damage ?? 0);
  $effect(() => {
    const d = card.damage ?? 0;
    const face = d > seen && !still() ? box?.querySelector(".face") : null;
    // Kept like the board's slides, so the next frame finishes it.
    if (face) keep(face.animate([{ boxShadow: "0 0 0 3px var(--card-hit), 0 0 26px 8px var(--card-hit)" }, { boxShadow: "0 0 0 0 color-mix(in srgb, var(--card-hit) 0%, transparent), 0 0 0 0 color-mix(in srgb, var(--card-hit) 0%, transparent)" }], { duration: 700, easing: "ease-out" }));
    seen = d;
  });
</script>

{#snippet marks()}
  <span class="marks">
    {#if image && (changed || (compact && inPlay && creature))}<span class="mark pt">{card.power}/{card.toughness}</span>{/if}
    {#each counters as [kind, n]}<span class="mark">{counterText(kind, n)}</span>{/each}
    {#if card.damage}<span class="mark hurt">{card.damage} damage</span>{/if}
    {#if card.sick && creature}<span class="mark">summoning sick</span>{/if}
    {#if granted.length}<span class="mark">{granted.join(", ")}</span>{/if}
    {#if card.sampled}<span class="mark">simulated</span>{/if}
    {#if card.prepared}<span class="mark">Prepared</span>{/if}
    {#if color}<span class="mark">{color}</span>{/if}
    {#if tag}<span class="mark">{tag}</span>{/if}
  </span>
{/snippet}

{#snippet face()}
  {#if card.hidden}
    <img class="back" src={CARD_BACK} alt="" />
  {:else if image}
    <span class="loading" aria-hidden="true"><span>{card.name}</span>{#if creature}<span>{card.power}/{card.toughness}</span>{/if}</span>
    <img decoding="sync" src={image.src} alt={card.name} />
    {@render marks()}
  {:else}
    <span class="text">
      <strong>{card.name}</strong>
      {#if creature}<span>{card.power}/{card.toughness}</span>{/if}
      {#each card.abilities ?? [] as line}<span>{line}</span>{/each}
      {@render marks()}
    </span>
  {/if}
{/snippet}

<!-- The box takes the card's footprint, rotated when tapped; .turn turns inside it, so neighbours never overlap a
     tapped card. Each copy under a pile's top card sits a few pixels left and exactly one bottom strip lower, so every
     artist and © line shows; tapped, the same offsets turn with the pile, and the strips show along its side. -->
<div
  class="card"
  class:tapped={card.tapped}
  class:compact
  class:hidden={card.hidden}
  class:selected
  class:tgt
  class:dim
  class:gold={gold > 0}
  class:playable
  class:bad={!!bad}
  class:clickable={!!onclick && !card.hidden}
  style:--n={count - 1}
  data-card={card.id}
  bind:this={box}
  data-name={card.name}
  role="presentation"
  onmouseenter={() => {
    onhover?.(image?.large ?? null);
    onaim?.(true);
  }}
  onmouseleave={() => {
    onhover?.(null);
    onaim?.(false);
  }}
>
  <div class="turn">
    {#each under as depth (depth)}
      <span class="copy" class:lit={depth < gold} style:--i={depth}>{#if image}<img src={image.src} alt="" />{/if}</span>
    {/each}
    {#if onclick && !card.hidden}
      <button type="button" class="face" title={bad} {draggable} {ondragstart} {ondragend} {onclick}>{@render face()}</button>
    {:else}
      <div class="face">{@render face()}</div>
    {/if}
  </div>
  {#if count > 1}<span class="count" class:glowing={gold > 0}>{gold > 0 ? `${gold} of ${count}` : `x${count}`}</span>{/if}
  {#if chosen}<span class="count picked">{chosen} picked</span>{/if}
</div>

<style>
  /* --w (the card's width) comes from where the card sits: hand, battlefield, stack. lib/fit.ts's arithmetic
     (FRAME, STRIP, SHIFT) mirrors --h, --step and --dx: change them together. */
  .card {
    --h: calc(var(--w, 6rem) * 680 / 488);
    --step: calc(var(--w, 6rem) * 0.11);
    --dx: 5px;
    --tall: calc(var(--h) + var(--n) * var(--step));
    --wide: calc(var(--w, 6rem) + var(--n) * var(--dx));
    position: relative;
    flex: none;
    width: var(--wide);
    height: var(--tall);
  }
  .tapped {
    width: var(--tall);
    height: var(--wide);
  }
  .turn {
    position: absolute;
    left: 50%;
    top: 50%;
    width: var(--wide);
    height: var(--tall);
    translate: -50% -50%;
    transition: rotate 0.25s;
  }
  .tapped .turn {
    rotate: 90deg;
  }
  .face,
  .copy {
    position: absolute;
    width: var(--w, 6rem);
    height: var(--h);
    padding: 0;
    border: 0;
    border-radius: 4.5% / 3.2%;
    background: var(--shadow-solid);
    box-shadow: 0 0 0 1px var(--shadow-solid), 0 4px 10px var(--board-shade);
    overflow: hidden;
  }
  .face {
    top: 0;
    left: calc(var(--n) * var(--dx));
    display: grid;
    /* Fixed to the face's box: an auto row could outgrow --h, and overflow: hidden would clip the artist line. */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    color: inherit;
    font: inherit;
    text-align: left;
    transition: box-shadow 0.2s;
  }
  .face > * {
    transition: filter 0.25s;
  }
  .copy {
    top: calc(var(--i) * var(--step));
    left: calc((var(--n) - var(--i)) * var(--dx));
  }
  /* The dims go on what a box holds, never the box: a filter would also dim the box's own edge (Card.test.ts). */
  .tapped .face > *,
  .tapped .copy > * {
    filter: brightness(0.72) saturate(0.8);
  }
  button.face {
    cursor: pointer;
  }
  .clickable:hover button.face:not(:disabled) {
    box-shadow: 0 0 0 2px var(--board-highlight), 0 0 16px var(--card-hover-glow);
  }
  /* Arena's playable edge. A shadow only, so no box moves; it must beat the hover rule above, and the amber pay preview
     (Board never sets playable while gold applies) wins by that. */
  .playable.clickable:hover button.face:not(:disabled),
  .playable .face {
    box-shadow: 0 0 0 1px var(--card-playable-ring), 0 0 9px 1px color-mix(in srgb, var(--glow) 40%, transparent);
  }
  .tgt .face {
    box-shadow: 0 0 0 2px var(--glow), 0 0 18px var(--glow);
  }
  .gold .face {
    box-shadow: 0 0 0 2px var(--board-pay), 0 0 12px color-mix(in srgb, var(--board-pay) 53.33%, transparent);
  }
  /* Only a thin ring, no blur: a blur would haze the deeper copies' artist lines. */
  .copy.lit {
    box-shadow: 0 0 0 2px var(--board-highlight);
  }
  .count.glowing {
    background: var(--board-highlight);
    color: var(--card-count-bg);
  }
  .bad .face,
  .bad:hover button.face {
    box-shadow: 0 0 0 3px var(--card-bad), 0 0 14px color-mix(in srgb, var(--card-bad) 60%, transparent);
  }
  .dim .face > * {
    filter: brightness(0.45) saturate(0.6);
  }
  .selected .face,
  .selected:hover .face {
    box-shadow: 0 0 0 3px var(--atk), 0 0 22px var(--atk);
  }
  /* The frame and the image share one grid cell and neither is positioned, so DOM order paints the image over the frame.
     A positioned frame would paint above the image for good and cover the art and its artist line. */
  .face img,
  .loading {
    grid-area: 1 / 1;
  }
  .loading {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: center;
  }
  .loading > :last-child:not(:first-child) {
    align-self: flex-end;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
  }
  /* Shown until the back loads. */
  .back {
    background: var(--board-library-back);
  }
  /* The loading frame is the text face's look, so the two share one rule and can't drift. */
  .text,
  .loading {
    display: flex;
    flex-direction: column;
    gap: var(--space-0);
    height: 100%;
    padding: var(--space-1);
    border: 2px solid var(--card-text-edge);
    border-radius: inherit;
    background: var(--card-text-bg);
    color: var(--card-text-ink);
    font-size: var(--text-caption);
    line-height: 1.25;
  }
  /* Over the art, never the bottom strip: the box stops well above the artist and © line. */
  .marks {
    position: absolute;
    top: 12%;
    left: 4%;
    right: 4%;
    bottom: 14%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-0);
    overflow: hidden;
    pointer-events: none;
  }
  .text .marks {
    position: static;
    margin-top: auto;
  }
  .mark {
    max-width: 100%;
    padding: 0 var(--space-1);
    border-radius: 8px;
    background: var(--shadow);
    color: var(--card-mark-ink);
    font-size: var(--text-mark);
    line-height: 14px;
  }
  /* A split board's cards are about 0.6 of play's, and the image's printed P/T would shrink with them: the badges keep a
     fixed text size instead (the board's attack chevron is in rem already). */
  .compact {
    --mark-text: var(--text-badge);
  }
  .compact .mark {
    font-size: var(--mark-text);
    line-height: 16px;
  }
  .mark.pt {
    background: var(--card-pt-fill);
    font-weight: 700;
  }
  .mark.hurt {
    background: var(--card-hurt-fill);
  }
  /* On the pile's top left corner, over the frame and name, never the art's marks or the bottom strip. */
  .count {
    position: absolute;
    left: -7px;
    top: -9px;
    z-index: 2;
    padding: 0 var(--space-1) 0;
    border: 1px solid var(--board-highlight);
    border-radius: 99px;
    background: var(--card-count-bg);
    box-shadow: 0 2px 6px var(--shadow);
    color: var(--card-count-ink);
    font: 700 var(--text-count)/1.1 var(--display);
  }
  .picked {
    left: auto;
    right: -7px;
  }
</style>
