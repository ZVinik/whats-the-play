<script lang="ts">
  import Board from "./components/Board.svelte";
  import Comparison from "./components/Comparison.svelte";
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

{#snippet title()}<h1><a href="#/">What's the Play?</a></h1>{/snippet}

<main>
  {#if route.page === "puzzle" && walk && !error}
    <!-- A disabled fieldset disables every button inside, so Lock in freezes the board without Board knowing. -->
    <fieldset disabled={locked}>
      <Board bind:walk bind:speed {locked} onlock={() => (locked = true)}>{@render title()}</Board>
    </fieldset>
    {#if locked}<Comparison {walk} />{/if}
  {:else}
    <header class="topbar">{@render title()}</header>
    {#if route.page === "list"}
      <section class="list">
        <h2>Puzzles</h2>
        <p class="lede">Each puzzle is one turn from a recorded game. Play it out, lock in, and compare your line with the expert's.</p>
        {#await list}
          <p class="quiet">Loading puzzles</p>
        {:then puzzles}
          <ul>
            {#each puzzles ?? [] as id}<li><a href="#/p/{id}">{id}</a></li>{/each}
          </ul>
        {:catch}
          <p class="quiet">Couldn't load the puzzle list. Reload the page to try again.</p>
        {/await}
      </section>
    {:else if error}
      <p class="quiet">Couldn't load {route.id}: {error}. <a href="#/">Back to the puzzles</a></p>
    {:else}
      <p class="quiet">Loading</p>
    {/if}
  {/if}
  <Credits />
</main>

<style>
  /* No max width: on a puzzle the board's width is what lets its cards grow (Board's `fit`). The puzzle list keeps
     its own (.list). */
  main {
    margin: 0 auto;
    padding: 8px 20px 24px;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .topbar {
    display: flex;
    align-items: center;
    min-height: 40px;
  }
  /* The title is rendered here and, on a puzzle, inside Board's top bar: :global reaches it in both. */
  main :global(h1) {
    margin: 0 12px 0 0;
    font: 700 24px/1 var(--display);
  }
  main :global(h1 a) {
    color: var(--ink);
    text-decoration: none;
  }
  .list {
    max-width: 52rem;
    margin: 24px auto 0;
  }
  .list h2 {
    margin: 0 0 4px;
    font: 700 30px/1.1 var(--display);
  }
  .lede,
  .quiet {
    color: var(--muted);
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 10px;
    margin: 18px 0 0;
    padding: 0;
    list-style: none;
  }
  li a {
    display: block;
    padding: 18px 12px;
    border: 1px solid #2a4a3e;
    border-radius: 12px;
    background: radial-gradient(ellipse at 50% 40%, #2d5446, #14231f);
    color: var(--ink);
    font-weight: 700;
    text-align: center;
    text-decoration: none;
    box-shadow: inset 0 0 30px #0008;
  }
  li a:hover {
    border-color: var(--gold);
  }
</style>
