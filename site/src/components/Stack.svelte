<script lang="ts">
  import { imageFor, stackHost } from "../lib/interact";
  import type { Puzzle, View } from "../lib/puzzle";
  import { cardName, stackKind, stackName } from "../lib/text";

  // The stack, top item first, in the rail's middle (`compact` false: the cards fanned down, then their text) or in the split
  // board's lane (true: one column of cards, each with what it is and what it targets). Arrows finds the stack's top by the
  // first `.stack-card`, so the order here is the view's.
  let { puzzle, view, compact }: { puzzle: Puzzle; view: View; compact: boolean } = $props();
</script>

{#if compact}
    <div class="lane-stack" aria-label="The stack">
    {#each view.stack as item}
      {@const img = imageFor(puzzle, { id: -1, name: item.name }, stackHost(puzzle, view, item.name))}
      {@const label = item.targets.length ? `→ ${item.targets.map((t) => cardName(view, t).replace(/^(your|the opponent's) /, "")).join(", ")}` : ""}
      {@const kind = stackKind(item)}
      <div class="lane-item">
        <div class="stack-card" data-name={item.name}>
          {#if img}<img src={img.src} alt="" />{:else}<span class="name">{item.name}</span>{/if}
        </div>
        {#if kind}<span class="lane-kind" title={stackName(item)}>{kind.short}</span>{/if}
        {#if label}<span class="lane-label" title="{stackName(item)}: {label}">{label}</span>{/if}
      </div>
    {/each}
    </div>
{:else if view.stack.length}
  <div class="stack" aria-label="The stack">
    <div class="stack-cards" style:--n={view.stack.length - 1}>
      {#each view.stack as item, i}
        {@const img = imageFor(puzzle, { id: -1, name: item.name }, stackHost(puzzle, view, item.name))}
        <div class="stack-card" data-name={item.name} style:--d={i}>
          {#if img}<img src={img.src} alt="" />{:else}<span class="name">{item.name}</span>{/if}
        </div>
      {/each}
    </div>
    <ol class="stack-text">
      {#each view.stack as item}
        {@const text = `${stackName(item)} (${item.controller === "expert" ? "yours" : "opponent's"})${item.targets.length ? ` targeting ${item.targets.map((t) => cardName(view, t)).join(", ")}` : ""}`}
        <li title={text}>{text}</li>
      {/each}
    </ol>
  </div>
{/if}

<style>
  .lane-stack {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    overflow-y: auto;
    scrollbar-width: thin;
  }
  /* Centred between the two seats' piles, as play's rail centres the stack. The auto margins (not justify-content) keep a
     deep stack scrollable from its top. */
  .lane-stack > :first-child {
    margin-top: auto;
  }
  .lane-stack > :last-child {
    margin-bottom: auto;
  }
  .lane-item {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-0);
  }
  .lane-stack .stack-card {
    position: relative;
    top: auto;
    z-index: auto;
    width: var(--stack-w);
    height: calc(var(--stack-w) * 680 / 488);
  }
  .lane-kind {
    font-size: var(--text-caption);
    line-height: 13px;
    font-weight: 600;
    text-align: center;
    max-width: 100%;
  }
  .lane-label {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
    max-width: 100%;
    font-size: var(--text-caption);
    line-height: 13px;
    text-align: center;
    overflow-wrap: anywhere;
  }
  /* The twin of Piles' .name: the fallback name of a stack card with no image, which a pile card has too. */
  .name {
    display: block;
    padding: var(--space-1);
    color: var(--board-name-ink);
    font-size: var(--text-mark);
    text-align: left;
  }
  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
  }
  /* The stack's top is index 0, first in the DOM, so z-index (not paint order) puts it in front; each card below it sits lower and behind, its bottom strip showing. */
  /* Sized from the piles, as the rail is, so the stack fills most of the rail's width like the preview does, but no
     wider than lets two items and their text (1.56 card widths and about 3.2rem) fit the rail's middle, which is the
     board's height (capped) less a Reveal's --chrome, the paddings and gaps, the phase button and two zones (the action box, the table's
     and the rail's top paddings, 7rem for the rest, and 2.79 piles). The 7rem stays literal: the rail's three --space-2 gaps, the zones' --space-0 gaps and
     --text-label (11px) labels, and room for the stack's text, tuned together. Without --chrome a stack taller than the rail's room made a stacked Reveal board grow, since an auto-height row grows to the rail's content. */
  .stack-cards {
    --w: min(calc(var(--pile) * 2.4), calc((var(--room) - var(--chrome, 0px) - var(--action-box) - (var(--space-1) + var(--space-2) + var(--space-1)) - 7rem - var(--pile) * 2.79) / 1.56));
    --h: calc(var(--w) * 680 / 488);
    --step: calc(var(--w) * 0.165);
    position: relative;
    width: var(--w);
    height: calc(var(--h) + var(--n) * var(--step));
  }
  .stack-card {
    position: absolute;
    left: 0;
    top: calc(var(--d) * var(--step));
    z-index: calc(var(--n) - var(--d));
    width: 100%;
    height: var(--h);
    border-radius: 4.5% / 3.2%;
    background: var(--board-stack-back);
    box-shadow: 0 0 0 2px var(--board-stack-ring), 0 0 30px color-mix(in srgb, var(--board-highlight) 53.33%, transparent);
    overflow: hidden;
  }
  .stack-card img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .stack-text {
    margin: 0;
    padding: var(--space-1) var(--space-2);
    border-radius: 8px;
    background: var(--board-shade);
    font-size: var(--text-meta);
    list-style: none;
  }
  /* A long trigger's text would wrap to a third line and grow the middle row between frames (a stacked split board at a
     stop); two lines is the most the row is sized for. The title holds the full text. */
  .stack-text li {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
</style>
