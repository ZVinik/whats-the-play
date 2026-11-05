<script lang="ts">
  import { SPEEDS, type Speed } from "../lib/play";
  import type { PuzzleNode } from "../lib/puzzle";
  import { crossesReveal, reset, undo, undoSteps, type Walk } from "../lib/walk";

  // The top bar's buttons. The phase button (pass, Attack) is the Board's: it sits on the table.
  // `onstop` drops the run: Skip is that alone, and Undo and Reset do it before the walk moves back, since a retaken option
  // recreates the same path and the run could not tell.
  type Props = { walk: Walk; node: PuzzleNode; running: boolean; speed: Speed; onstop: () => void; onlock: () => void };
  let { walk = $bindable(), node, running, speed = $bindable(), onstop, onlock }: Props = $props();

  const LINES = {
    blocks: "You've seen the blocks. Going back will flag this attempt.",
    library: "You've seen cards from your library. Going back will flag this attempt.",
  };
  // undo and reset add the crossed reveals to `explored` themselves, so confirming only has to call them.
  let pending: { go: (w: Walk) => Walk; lines: string[] } | null = $state(null);

  function back(go: (w: Walk) => Walk, steps: number) {
    const lines = [...crossesReveal(walk, steps)].map((k) => LINES[k]);
    if (lines.length) pending = { go, lines };
    else {
      onstop();
      walk = go(walk);
    }
  }
</script>

<div class="controls">
  <button type="button" class="btn" disabled={!walk.path.length} onclick={() => back(undo, undoSteps(walk))}>Undo</button>
  <button type="button" class="btn" disabled={!walk.path.length} onclick={() => back(reset, walk.path.length)}>Reset</button>
  <button type="button" class="btn" disabled={!running} onclick={onstop}>Skip</button>
  <select class="btn" aria-label="Speed" bind:value={speed}>
    {#each Object.keys(SPEEDS) as s}<option value={s}>{s}</option>{/each}
  </select>
  <button type="button" class="btn lock" class:pulse={node.kind === "end"} onclick={onlock}>Lock in my play</button>
  {#if pending}
    <div class="confirm popover" role="alertdialog" aria-label="Going back">
      {#each pending.lines as line}<p>{line}</p>{/each}
      <div class="row">
        <button type="button" class="btn" onclick={() => { onstop(); walk = pending!.go(walk); pending = null; }}>Go back</button>
        <button type="button" class="btn" onclick={() => (pending = null)}>Cancel</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .controls {
    position: relative;
    display: flex;
    gap: 8px;
  }
  .lock {
    padding: 8px 16px;
    border-color: #2a7a4c;
    background: #2a7a4c;
    font-size: 14px;
    font-weight: 700;
  }
  .lock:hover:not(:disabled) {
    background: #319159;
  }
  .pulse {
    background: linear-gradient(#6fe39a, #23955a);
    animation: pulse 1.4s ease-in-out infinite;
  }
  .pulse:disabled {
    animation: none;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 3px #0007, 0 0 26px 6px #3fd47f;
    }
  }
  .confirm {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 80;
    width: 22rem;
    border-color: var(--gold);
  }
  .confirm p {
    margin: 0 0 4px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .confirm .btn {
    padding: 6px 12px;
    border: 1px solid #39404d;
    background: var(--raised);
  }
</style>
