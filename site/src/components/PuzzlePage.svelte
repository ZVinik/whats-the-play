<script lang="ts">
  import type { Snippet } from "svelte";
  import Board from "./Board.svelte";
  import Reveal from "./Reveal.svelte";
  import PageHead from "./PageHead.svelte";
  import { getJson, loadPuzzle } from "../lib/puzzle";
  import type { Speed } from "../lib/play";
  import { start, type Walk } from "../lib/walk";

  // `id` has passed parseRoute's check: it goes into the fetch URL.
  let { id, speed = $bindable(), title }: { id: string; speed: Speed; title: Snippet } = $props();

  // Raw: a walk is never changed in place (every move makes a new one), and a deep proxy would put every read of the
  // puzzle, which Board reads thousands of times to size its rows, through Svelte's proxy.
  let walk: Walk | null = $state.raw(null);
  let locked = $state(false);
  let error = $state("");

  // A new puzzle starts a new attempt: its walk, its lock and its error.
  $effect(() => {
    walk = null;
    locked = false;
    error = "";
    let stale = false;
    getJson(`puzzles/${id}.json`)
      .then((j) => !stale && (walk = start(loadPuzzle(j))))
      .catch((e) => !stale && (error = String(e.message ?? e)));
    return () => (stale = true);
  });
</script>

{#if walk && !error}
  {#if locked}
    <!-- Lock in is final: the Reveal replays the turn in the board's place and holds the Comparison. -->
    <Reveal {walk} bind:speed>{@render title()}</Reveal>
  {:else}
    <Board bind:walk bind:speed onlock={() => (locked = true)}>{@render title()}</Board>
  {/if}
{:else}
  <PageHead>{@render title()}</PageHead>
  {#if error}
    <p class="quiet text-note">Couldn't load {id}: {error}. <a href="#/">Back to the puzzles</a></p>
  {:else}
    <p class="quiet text-note">Loading</p>
  {/if}
{/if}
