<script lang="ts">
  import type { Option, Puzzle, PuzzleNode } from "../lib/puzzle";
  import { describe } from "../lib/text";

  // The prompt is the Board's prompt pill; this holds only the answers.
  let { puzzle, node, take }: { puzzle: Puzzle; node: PuzzleNode; take: (o: Option) => void } = $props();
</script>

<div class="choices popover">
  {#each node.options as o (o.index)}
    <button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>
  {/each}
</div>

<style>
  .choices {
    max-width: 36rem;
    max-height: 16rem;
    overflow-y: auto;
  }
</style>
