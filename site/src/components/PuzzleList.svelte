<script lang="ts">
  import type { Snippet } from "svelte";
  import PageHead from "./PageHead.svelte";
  import { parseRoute } from "../lib/route";
  import { getJson } from "../lib/puzzle";

  let { title }: { title: Snippet } = $props();

  const ids = (json: unknown) =>
    (Array.isArray(json) ? json : []).map((x) => x?.id).filter((id): id is string => typeof id === "string" && parseRoute(`#/p/${id}`).page === "puzzle");
  const list = getJson("puzzles/index.json").then(ids);
</script>

<PageHead>{@render title()}</PageHead>
<section class="list">
  <h2 class="h-display list">Puzzles</h2>
  <p class="lede text-note">Each puzzle is one turn from a recorded game. Play it out, lock in, and compare your line with the expert's.</p>
  {#await list}
    <p class="quiet text-note">Loading puzzles</p>
  {:then puzzles}
    <ul>
      {#each puzzles as id}<li><a class="tile" href="#/p/{id}">{id}</a></li>{/each}
    </ul>
  {:catch}
    <p class="quiet text-note">Couldn't load the puzzle list. Reload the page to try again.</p>
  {/await}
</section>

<style>
  .list {
    max-width: 52rem;
    margin: var(--space-5) auto 0;
  }
  .list h2 {
    margin: 0 0 var(--space-1);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: var(--space-3);
    margin: var(--space-4) 0 0;
    padding: 0;
    list-style: none;
  }
</style>
