<script lang="ts">
  import Credits from "./components/Credits.svelte";
  import PuzzleList from "./components/PuzzleList.svelte";
  import PuzzlePage from "./components/PuzzlePage.svelte";
  import { parseRoute } from "./lib/route";
  import type { Speed } from "./lib/play";

  let route = $state(parseRoute(location.hash));
  $effect(() => {
    const on = () => (route = parseRoute(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  });

  // Kept here, not in a page, so the speed chosen on one puzzle holds on the next.
  let speed: Speed = $state("Normal");
</script>

{#snippet title()}<h1 class="h-display page"><a href="#/">What's the Play?</a></h1>{/snippet}

<!-- To add a page: a `Route` variant in lib/route.ts, one branch below, and a component under components/. -->
<main class:puzzle={route.page === "puzzle"}>
  {#if route.page === "puzzle"}
    <PuzzlePage id={route.id} bind:speed {title} />
  {:else}
    <PuzzleList {title} />
  {/if}
  <Credits />
</main>

<style>
  /* On a puzzle the board's width is what lets its cards grow (Board's `fit`), so the cap is a token, not a literal.
     Board's `.main` and the Reveal's `.stage` both sit inside main, so one cap covers play and the Reveal. The puzzle
     list keeps its own (PuzzleList.svelte's .list). */
  main {
    margin: 0 auto;
    padding: var(--space-2) var(--space-5) var(--space-5);
  }
  /* Layout rules: "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum" */
  main.puzzle {
    max-width: var(--board-max-w);
  }
  /* The title is defined here and rendered by PageHead or, on a puzzle, inside Board's or the Reveal's top bar: :global
     reaches it in all three. */
  main :global(h1) {
    margin: 0 var(--space-3) 0 0;
  }
</style>
