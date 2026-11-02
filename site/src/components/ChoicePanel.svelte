<script lang="ts">
  import type { Option, Puzzle, PuzzleNode } from "../lib/puzzle";
  import { describe, prompt } from "../lib/text";

  let { puzzle, node, take }: { puzzle: Puzzle; node: PuzzleNode; take: (o: Option) => void } = $props();
</script>

<section class="choices">
  <p>{prompt(node)}</p>
  {#each node.options as o (o.index)}
    <button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>
  {/each}
</section>

<style>
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  p {
    flex-basis: 100%;
    margin: 0;
    font-weight: bold;
  }
</style>
