<script lang="ts">
  import Board from "./components/Board.svelte";
  import Comparison from "./components/Comparison.svelte";
  import Credits from "./components/Credits.svelte";
  import { parseRoute } from "./lib/route";
  import { loadPuzzle } from "./lib/puzzle";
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

  let walk: Walk | null = $state(null);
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

<main>
  <h1><a href="#/">What's the Play?</a></h1>
  {#if route.page === "list"}
    {#await list}
      <p>Loading puzzles</p>
    {:then puzzles}
      <ul>
        {#each puzzles ?? [] as id}<li><a href="#/p/{id}">{id}</a></li>{/each}
      </ul>
    {:catch}
      <p>Couldn't load the puzzle list.</p>
    {/await}
  {:else if error}
    <p>Couldn't load {route.id}: {error}</p>
  {:else if walk}
    <h2>{route.id}</h2>
    <!-- A disabled fieldset disables every button inside, so Lock in freezes the board without Board knowing. -->
    <fieldset disabled={locked}>
      <Board bind:walk onlock={() => (locked = true)} />
    </fieldset>
    {#if locked}<Comparison {walk} />{/if}
  {:else}
    <p>Loading</p>
  {/if}
  <Credits />
</main>

<style>
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
</style>
