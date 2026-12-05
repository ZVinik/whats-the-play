<script lang="ts">
  import type { View } from "../lib/puzzle";
  import { top } from "../lib/text";

  // Targeting arrows: from the stack's top item to each of its targets, in the table's own coordinates. It measures the
  // rendered board, so it re-measures whenever the shown view changes (an effect runs after the DOM has updated) and on
  // resize, when the cards change size. A target with nothing drawn (a card in a graveyard, a hidden card) gets no arrow.
  // `table` is undefined before the board mounts and again while it unmounts.
  let { table, view }: { table: HTMLElement | undefined; view: View } = $props();

  type Line = { x1: number; y1: number; x2: number; y2: number };
  let lines = $state<Line[]>([]);
  let resized = $state(0);

  function measure(): Line[] {
    const item = top(view);
    const source = table?.querySelector(".stack-card"); // Stack renders the stack top first, like the view
    if (!table || !item?.targets.length || !source) return [];
    const t = table.getBoundingClientRect();
    const centre = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2 - t.left, r.top + r.height / 2 - t.top];
    };
    const [x1, y1] = centre(source);
    return item.targets.flatMap((id) => {
      const el = typeof id === "number" ? table.querySelector(`[data-card="${id}"]`) : id === "expert" || id === "opponent" ? table.querySelector(`.${id} .life`) : null;
      if (!el) return [];
      const [x2, y2] = centre(el);
      return [{ x1, y1, x2, y2 }];
    });
  }
  $effect(() => {
    void resized;
    void view;
    lines = measure();
  });
</script>

<svelte:window onresize={() => resized++} />

{#if lines.length}
  <svg class="arrows" aria-hidden="true">
    <defs>
      <marker id="arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" class="head" />
      </marker>
    </defs>
    {#each lines as l}
      <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} class="shaft" stroke-width="4" stroke-linecap="round" marker-end="url(#arrowhead)" />
    {/each}
  </svg>
{/if}

<style>
  /* Over the cards, under every popover, the card preview and the ghosts. Never takes a click. */
  .arrows {
    position: absolute;
    inset: 0;
    z-index: 40;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    filter: drop-shadow(0 0 4px var(--shadow-solid));
  }
  /* Classes, not presentation attributes: those don't reliably take var(). */
  .head {
    fill: var(--board-target-arrow);
  }
  .shaft {
    stroke: var(--board-target-arrow);
  }
</style>
