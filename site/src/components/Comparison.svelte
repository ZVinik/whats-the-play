<script lang="ts">
  import { compare } from "../lib/compare";
  import { describe } from "../lib/text";
  import { nodesOf, type Walk } from "../lib/walk";

  let { walk }: { walk: Walk } = $props();

  const puzzle = $derived(walk.puzzle);
  const result = $derived(compare(puzzle, walk.path));
  const line = $derived.by(() => {
    const nodes = nodesOf(puzzle, puzzle.expert_path);
    return puzzle.expert_path.map((index, i) => ({
      text: describe(nodes[i].options.find((o) => o.index === index)!, nodes[i], puzzle),
      // `uncompared` holds positions in expert_path, the steps the real game never showed.
      simulated: puzzle.uncompared.includes(i),
    }));
  });
  const LABEL = {
    same: "Same",
    different: "Different",
    only_you: "Only you",
    only_expert: "Only the expert",
    noted: "Noted",
    ungraded: "Not graded",
  };
</script>

<section class="comparison">
  <h2>Compared with the expert</h2>
  {#if walk.explored.has("blocks")}<p class="flag">You went back after seeing the blocks</p>{/if}
  {#if walk.explored.has("library")}<p class="flag">You went back after seeing cards from your library</p>{/if}
  {#if !result.blocksReal}
    <p>Your blocks were simulated: your attack or board at blocks differed from the real game's</p>
  {/if}
  <ul class="rows">
    {#each result.rows as row}
      <li class={row.status}><strong>{LABEL[row.status]}</strong>: {row.note}</li>
    {/each}
  </ul>
  <p>matched {result.matched} of {result.total}</p>
  {#if result.sameEnd}<p>Same final position</p>{/if}

  <h3>The expert's line</h3>
  <ol>
    {#each line as step}
      <li>{step.text}{#if step.simulated} (simulated: unknown in the real game){/if}</li>
    {/each}
  </ol>
  <h3>The expert's held-up plays</h3>
  <p>{puzzle.held_up?.length ? puzzle.held_up.join(", ") : puzzle.held_up ? "none" : "not graded"}</p>
</section>

<style>
  .rows {
    padding-left: 1rem;
  }
  .flag {
    font-weight: bold;
  }
</style>
