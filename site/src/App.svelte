<script lang="ts">
  import Board from "./components/Board.svelte";
  import Reveal from "./components/Reveal.svelte";
  import Credits from "./components/Credits.svelte";
  import { parseRoute } from "./lib/route";
  import { loadPuzzle } from "./lib/puzzle";
  import type { Speed } from "./lib/play";
  import { start, type Walk } from "./lib/walk";

  let route = $state(parseRoute(location.hash));
  $effect(() => {
    const on = () => (route = parseRoute(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  });

  // Fetched files are untrusted: ids and puzzles are only ever rendered as text, and an id is checked before use.
  async function get(url: string): Promise<unknown> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }
  const ids = (json: unknown) =>
    (Array.isArray(json) ? json : []).map((x) => x?.id).filter((id): id is string => typeof id === "string" && parseRoute(`#/p/${id}`).page === "puzzle");

  // Raw: a walk is never changed in place (every move makes a new one), and a deep proxy would put every read of the
  // puzzle, which Board reads thousands of times to size its rows, through Svelte's proxy.
  let walk: Walk | null = $state.raw(null);
  let speed: Speed = $state("Normal");
  let locked = $state(false);
  let error = $state("");
  const list = $derived(route.page === "list" ? get("puzzles/index.json").then(ids) : null);

  // A new puzzle starts a new attempt: its walk, its lock and its error.
  $effect(() => {
    walk = null;
    locked = false;
    error = "";
    if (route.page !== "puzzle") return;
    let stale = false;
    get(`puzzles/${route.id}.json`)
      .then((j) => !stale && (walk = start(loadPuzzle(j))))
      .catch((e) => !stale && (error = String(e.message ?? e)));
    return () => (stale = true);
  });
</script>

{#snippet title()}<h1 class="h-display page"><a href="#/">What's the Play?</a></h1>{/snippet}

<main class:puzzle={route.page === "puzzle"}>
  {#if route.page === "puzzle" && walk && !error}
    {#if locked}
      <!-- Lock in is final: the Reveal replays the turn in the board's place and holds the Comparison. -->
      <Reveal {walk} bind:speed>{@render title()}</Reveal>
    {:else}
      <Board bind:walk bind:speed onlock={() => (locked = true)}>{@render title()}</Board>
    {/if}
  {:else}
    <header class="topbar">{@render title()}</header>
    {#if route.page === "list"}
      <section class="list">
        <h2 class="h-display list">Puzzles</h2>
        <p class="lede text-note">Each puzzle is one turn from a recorded game. Play it out, lock in, and compare your line with the expert's.</p>
        {#await list}
          <p class="quiet text-note">Loading puzzles</p>
        {:then puzzles}
          <ul>
            {#each puzzles ?? [] as id}<li><a class="tile" href="#/p/{id}">{id}</a></li>{/each}
          </ul>
        {:catch}
          <p class="quiet text-note">Couldn't load the puzzle list. Reload the page to try again.</p>
        {/await}
      </section>
    {:else if error}
      <p class="quiet text-note">Couldn't load {route.id}: {error}. <a href="#/">Back to the puzzles</a></p>
    {:else}
      <p class="quiet text-note">Loading</p>
    {/if}
  {/if}
  <Credits />
</main>

<style>
  /* On a puzzle the board's width is what lets its cards grow (Board's `fit`), so the cap is a token, not a literal.
     Board's `.main` and the Reveal's `.stage` both sit inside main, so one cap covers play and the Reveal. The puzzle
     list keeps its own (.list). */
  main {
    margin: 0 auto;
    padding: var(--space-2) var(--space-5) var(--space-5);
  }
  /* Layout rules: "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum" */
  main.puzzle {
    max-width: var(--board-max-w);
  }
  .topbar {
    display: flex;
    align-items: center;
    min-height: 40px;
  }
  /* The title is rendered here and, on a puzzle, inside Board's or the Reveal's top bar: :global reaches it in both. */
  main :global(h1) {
    margin: 0 var(--space-3) 0 0;
  }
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
