<script lang="ts">
  import { SPEEDS, type Speed } from "../lib/play";
  import { crossesReveal, lead, reset, undo, undoSteps, type Shown, type Walk } from "../lib/walk";

  // The top bar's buttons. The phase button (pass, Attack) is the Board's: it sits on the table.
  // `onstop` drops the run: Skip is that alone, and Undo and Reset do it before the walk moves back, since a retaken option
  // recreates the same path and the run could not tell. `shown` is the run's frames on screen: Undo and Reset flag only
  // the reveals those held.
  // `early` is true before the end step, where Lock in now is quiet and sits here; at the end step the Board's gold centre
  // button is the only Lock in.
  type Props = { walk: Walk; running: boolean; shown?: Shown; speed: Speed; early: boolean; onstop: () => void; onlock: () => void };
  let { walk = $bindable(), running, shown, speed = $bindable(), early, onstop, onlock }: Props = $props();

  const LINES = {
    blocks: "You've seen the blocks. Going back will flag this attempt.",
    library: "You've seen cards from your library. Going back will flag this attempt.",
  };
  // undo and reset add the crossed reveals to `explored` themselves, so confirming only has to call them.
  let pending: { go: (w: Walk) => Walk; lines: string[] } | null = $state(null);

  function back(go: typeof undo, steps: number) {
    const seen = shown; // the dialog may stay open while the run moves on, so the frames it judged are the ones it goes back with
    const goBack = (w: Walk) => go(w, seen);
    const lines = [...crossesReveal(walk, steps, seen)].map((k) => LINES[k]);
    if (lines.length) pending = { go: goBack, lines };
    else {
      onstop();
      walk = goBack(walk);
    }
  }
</script>

<div class="controls">
  <button type="button" class="btn" disabled={!undoSteps(walk)} onclick={() => back(undo, undoSteps(walk))}>Undo</button>
  <div class="btn-group">
    <button type="button" class="btn" disabled={walk.path.length === lead(walk)} onclick={() => back(reset, walk.path.length - lead(walk))}>Reset</button>
    <button type="button" class="btn" disabled={!running} onclick={onstop}>Skip</button>
    <select class="btn" aria-label="Speed" bind:value={speed}>
      {#each Object.keys(SPEEDS) as s}<option value={s}>{s}</option>{/each}
    </select>
  </div>
  <!-- `lock` is the visual scripts' hook (site/scripts/visual/cdp.mjs lockIn), not a style: keep it. -->
  <div class="btn-group">
    {#if early}<button type="button" class="btn quiet lock" title="Lock in your play so far. The rest of the turn isn't played." onclick={onlock}>Lock in now</button>
    {:else}<span class="btn quiet lock-slot" aria-hidden="true">Lock in now</span>{/if}
  </div>
  {#if pending}
    <div class="confirm popover" role="alertdialog" aria-label="Going back">
      {#each pending.lines as line}<p>{line}</p>{/each}
      <div class="row">
        <button type="button" class="btn alt" onclick={() => { onstop(); walk = pending!.go(walk); pending = null; }}>Go back</button>
        <button type="button" class="btn" onclick={() => (pending = null)}>Cancel</button>
      </div>
    </div>
  {/if}
</div>

<style>
  /* Layout rules: "The play screen's actions have fixed places." Undo first, then the secondary group (Reset, Skip, Speed), then a divider (a second .btn-group) and Lock in now, at the right of the top bar. */
  .controls {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  /* Layout rules: "The play screen's actions have fixed places." The hidden twin of Lock in now: same pieces and text inside the same divider, so same
     width, and the bar's controls do not slide when the button leaves at the end step. A span, so it is no second Lock in. */
  .lock-slot {
    visibility: hidden;
  }
  .confirm {
    position: absolute;
    top: calc(100% + var(--space-2));
    right: 0;
    z-index: 80;
    width: 22rem;
    border-color: var(--line-strong);
  }
  .confirm p {
    margin: 0 0 var(--space-1);
  }
  .row {
    display: flex;
    gap: var(--space-2);
  }
</style>
