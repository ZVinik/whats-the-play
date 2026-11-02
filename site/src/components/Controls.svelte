<script lang="ts">
  import { attackOption, passOption } from "../lib/interact";
  import type { Option, PuzzleNode } from "../lib/puzzle";
  import { describe } from "../lib/text";
  import { choose, crossesReveal, reset, undo, type Walk } from "../lib/walk";

  type Props = { walk: Walk; node: PuzzleNode; selected: number[]; onlock: () => void };
  let { walk = $bindable(), node, selected, onlock }: Props = $props();

  const pass = $derived(passOption(node));
  const attack = $derived(node.kind === "attackers" ? attackOption(walk.puzzle, node, selected) : undefined);
  const noAttack = $derived(node.kind === "attackers" ? attackOption(walk.puzzle, node, []) : undefined);
  const take = (o: Option) => (walk = choose(walk, o.index));

  const LINES = {
    blocks: "You've seen the blocks. Going back will flag this attempt.",
    library: "You've seen cards from your library. Going back will flag this attempt.",
  };
  // undo and reset add the crossed reveals to `explored` themselves, so confirming only has to call them.
  let pending: { go: (w: Walk) => Walk; lines: string[] } | null = $state(null);

  function back(go: (w: Walk) => Walk, steps: number) {
    const lines = [...crossesReveal(walk, steps)].map((k) => LINES[k]);
    if (lines.length) pending = { go, lines };
    else walk = go(walk);
  }
</script>

<div class="controls">
  {#if pass}<button type="button" onclick={() => take(pass)}>{describe(pass, node, walk.puzzle)}</button>{/if}
  {#if node.kind === "attackers"}
    <button type="button" disabled={!selected.length || !attack} onclick={() => attack && take(attack)}>Attack</button>
    <button type="button" disabled={!noAttack} onclick={() => noAttack && take(noAttack)}>No attack</button>
  {/if}
  <button type="button" disabled={!walk.path.length} onclick={() => back(undo, 1)}>Undo</button>
  <button type="button" disabled={!walk.path.length} onclick={() => back(reset, walk.path.length)}>Reset</button>
  <button type="button" class:pulse={node.kind === "end"} onclick={onlock}>Lock in my play</button>
</div>

{#if pending}
  <div class="confirm" role="alertdialog" aria-label="Going back">
    {#each pending.lines as line}<p>{line}</p>{/each}
    <button type="button" onclick={() => { walk = pending!.go(walk); pending = null; }}>Go back</button>
    <button type="button" onclick={() => (pending = null)}>Cancel</button>
  </div>
{/if}

<style>
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .pulse {
    animation: pulse 1.2s infinite;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0.8rem gold;
    }
  }
  .confirm {
    padding: 0.6rem;
    border: 2px solid gold;
    background: #222;
    color: #fff;
  }
</style>
