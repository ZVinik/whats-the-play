<script lang="ts">
  import type { Snippet } from "svelte";
  import { CARD_BACK, imageFor } from "../lib/interact";
  import type { Puzzle, View, ViewCard } from "../lib/puzzle";
  import { cardName, type Seat } from "../lib/text";
  import type { Extra } from "./Lands.svelte";

  // One seat's library, graveyard and exile: the rail's piles (`compact` false) or the lane's count buttons (true), both
  // opening the same list of cards. `open` is Board's one list, bound by both seats' Piles, so opening one closes the
  // other; a list opens only through `toggle`. Board draws the cards (`card`), so clicks, drags and glows stay there, and
  // says through `holds` which cards a pile glows for (undefined while the board is not the node's own).
  type Props = {
    seat: Seat;
    view: View;
    puzzle: Puzzle;
    open: string[];
    card: Snippet<[Seat, ViewCard, Extra?]>;
    compact: boolean;
    // The rail's piles only: the lane's count buttons sit in Board's .lane, which is inert as a whole.
    inert?: boolean;
    holds?: (c: ViewCard) => boolean;
    board: boolean;
    differs: string[];
  };
  let { seat, view, puzzle, open = $bindable(), card, compact, inert, holds, board, differs }: Props = $props();

  const toggle = (key: string) => (open = open.includes(key) ? open.filter((k) => k !== key) : [key]);
  const exileTag = (c: ViewCard) =>
    c.on_adventure ? "on an adventure" : c.until_leaves != null ? `until ${cardName(view, c.until_leaves)} leaves` : undefined;
</script>

{#snippet list(seat: Seat, zone: "graveyard" | "exile", key: string)}
  {@const p = view[seat]}
  {@const who = seat === "expert" ? "Your" : "The opponent's"}
  <div class="zone-list popover">
    <div class="zone-head">
      <strong>{who} {zone}</strong>
      <button type="button" class="btn small" onclick={() => toggle(key)}>Close</button>
    </div>
    <div class="zone-cards">
      {#each p[zone] as c (c.id)}{@render card(seat, c, { tag: zone === "exile" ? exileTag(c) : undefined })}{:else}<span class="none text-note">Empty</span>{/each}
    </div>
  </div>
{/snippet}

<!-- A split board's piles as buttons in its lane, with each pile's data-zone, so a draw or a death still glides to it
     (data-count: to its centre, without scaling). A library has no list to open, so its button is disabled. -->
{#if compact}
  {@const p = view[seat]}
  <div class="counts" data-seat={seat}>
    {#each ["library", "graveyard", "exile"] as const as zone}
      {@const key = `${seat}-${zone}`}
      <button type="button" class="count btn" class:diff={differs.includes(key)} data-zone={key} data-count disabled={zone === "library"} aria-label="{seat === "expert" ? "Your" : "The opponent's"} {zone}: {zone === "library" ? p.library_count : p[zone].length}" aria-expanded={zone === "library" ? undefined : open.includes(key)} onclick={() => toggle(key)}>
        <span>{zone === "library" ? "Library" : zone === "exile" ? "Exile" : "Graveyard"}</span> <span class="n">{zone === "library" ? p.library_count : p[zone].length}</span>
      </button>
    {/each}
    {#each ["graveyard", "exile"] as const as zone}
      {#if open.includes(`${seat}-${zone}`)}{@render list(seat, zone, `${seat}-${zone}`)}{/if}
    {/each}
  </div>
{:else}
  {@const p = view[seat]}
  {@const who = seat === "expert" ? "Your" : "The opponent's"}
  <div class="zones {seat}" {inert}>
    <div class="zone">
      <div class="library" data-zone="{seat}-library"><img src={CARD_BACK} alt="" /><span>{p.library_count}</span></div>
      <span class="label">Library</span>
    </div>
    {#each ["graveyard", "exile"] as const as zone}
      {@const top = p[zone].at(-1)}
      {@const key = `${seat}-${zone}`}
      {@const glow = !!holds && p[zone].some(holds)}
      {@const shown = open.includes(key) || (board && glow)}
      {@const img = top && imageFor(puzzle, top)}
      <div class="zone">
        <button
          type="button"
          class="pile"
          data-zone={key}
          class:empty={!top}
          class:tgt={glow}
          aria-label="{who} {zone}"
          aria-expanded={shown}
          onclick={() => toggle(key)}
        >
          {#if img}<img src={img.src} alt="" />{:else if top?.hidden}<img src={CARD_BACK} alt="" />{:else if top}<span class="name">{top.name}</span>{/if}
          <span class="n">{p[zone].length}</span>
        </button>
        <span class="label">{zone === "exile" ? "Exile" : "Graveyard"}</span>
      </div>
      {#if shown}{@render list(seat, zone, key)}{/if}
    {/each}
  </div>
{/if}

<style>
  .counts {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  /* The look is .btn.count; two lines, label over number, is the layout. */
  .count {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .count .n {
    font-weight: 700;
  }
  /* The list opens leftward over the board, from its seat's end of the lane. */
  .counts .zone-list {
    --w: 4.5rem;
    left: auto;
    right: calc(100% + 6px);
    max-width: min(26rem, 60vw);
  }
  .counts[data-seat="opponent"] .zone-list {
    top: 0;
    bottom: auto;
  }
  .counts[data-seat="expert"] .zone-list {
    top: auto;
    bottom: 0;
  }
  .zones {
    position: relative;
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-0);
  }
  .label {
    color: var(--board-label);
    font-size: var(--text-label);
  }
  .library,
  .pile {
    position: relative;
    width: var(--pile);
    height: calc(var(--pile) * 680 / 488);
    border-radius: 5px;
  }
  /* The gradient shows until the back loads. */
  .library {
    overflow: hidden;
    background: var(--board-library-back);
    box-shadow: var(--board-library-edge);
  }
  .library span,
  .pile .n {
    position: absolute;
    left: 50%;
    bottom: 4px;
    translate: -50% 0;
    padding: 0 var(--space-1);
    border-radius: 99px;
    background: var(--shadow);
    color: var(--board-count-ink);
    font-size: var(--text-caption);
  }
  .pile {
    display: block;
    padding: 0;
    border: 0;
    background: var(--shadow-solid);
    box-shadow: 0 0 0 1px var(--shadow-solid), 0 4px 10px var(--board-shade);
    cursor: pointer;
    overflow: hidden;
  }
  .pile.tgt {
    box-shadow: 0 0 0 2px var(--glow), 0 0 16px var(--glow);
  }
  .pile.empty {
    background: transparent;
    box-shadow: none;
    border: 1px dashed var(--board-pile-empty);
  }
  .pile:hover:not(:disabled) {
    box-shadow: 0 0 0 2px var(--board-pay);
  }
  /* The count sits on the art; the card's bottom strip stays clear. */
  .pile .n {
    top: 30%;
    bottom: auto;
  }
  .library img,
  .pile img {
    display: block;
    width: 100%;
    height: 100%;
  }
  /* The twin of Stack's .name: the fallback name of a pile card with no image, which a stack card has too. */
  .name {
    display: block;
    padding: var(--space-1);
    color: var(--board-name-ink);
    font-size: var(--text-mark);
    text-align: left;
  }
  .zone-list {
    --w: 6rem;
    position: absolute;
    z-index: 70;
    width: max-content;
    max-width: min(44rem, 80vw);
  }
  .opponent .zone-list {
    top: calc(100% + 6px);
    right: 0;
  }
  .expert .zone-list {
    bottom: calc(100% + 6px);
    right: 0;
  }
  .zone-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
  }
  .zone-head strong {
    font: 700 var(--text-zone)/1.2 var(--display);
  }
  .zone-cards {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    max-height: 70vh;
    padding: var(--space-1);
    overflow-y: auto;
  }
</style>
