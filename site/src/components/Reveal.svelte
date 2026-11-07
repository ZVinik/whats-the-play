<script lang="ts" module>
  // The size floor's layout constants mirror Board's CSS (.arena's gap, .table's rail column and column gap, and the
  // --pile clamps behind the rail). Change them together. `rail` is the width a board gives up to its right-hand rail,
  // plus the 12px between the rail and the battlefield, at a window `vh` px tall.
  const REM = 16;
  const clamp = (lo: number, x: number, hi: number) => Math.min(hi, Math.max(lo, x));
  export const GAP = 12;
  export const rail = (vh: number, compact: boolean) => {
    const [lo, per, hi, least] = compact ? [2.4, 6.5, 4.6, 7] : [3.1, 9, 6.5, 9.5];
    return Math.max(least * REM, 3 * clamp(lo * REM, (vh * per) / 100, hi * REM) + 16) + 12;
  };
  // Side by side, a board's cards must be at least FLOOR times the width of a stacked board's (docs/workflow.md, "Card
  // size"): below that the boards stack and keep the play size. 0.75 is the proposal; the card-size gate sets the final value.
  export const FLOOR = 0.75;
  export const stacks = (width: number, vh: number, floor = FLOOR) => width > 0 && (width - GAP) / 2 - rail(vh, true) < floor * (width - rail(vh, false));
</script>

<script lang="ts">
  import { onDestroy, untrack, type Snippet } from "svelte";
  import { settle } from "../lib/motion";
  import { SPEEDS, type Speed } from "../lib/play";
  import { beatOf, timeline, type Beat, type Side } from "../lib/reveal";
  import type { Decision } from "../lib/compare";
  import type { Walk } from "../lib/walk";
  import Board from "./Board.svelte";
  import Comparison from "./Comparison.svelte";

  // `children` is the page title, as Board takes it. `speed` is the session's pace, held by App.
  let { walk, speed = $bindable("Normal"), children }: { walk: Walk; speed?: Speed; children?: Snippet } = $props();

  const puzzle = $derived(walk.puzzle);
  const t = $derived(timeline(puzzle, walk.path));
  let beat = $state(0);
  let playing = $state(true);
  // Only the timer's step slides: every jump (Next, Back, a chip) lands at once, so a far board never sweeps across.
  let animate = $state(false);
  // A jumped-to decision's note, shown in place of the beat's own until the next beat.
  let focus = $state<string>();

  const cur = $derived(t.beats[beat]);
  const last = $derived(t.beats.length - 1);
  const frames = $derived({ you: t.you[cur.you], expert: t.expert[cur.expert] });
  const stops = $derived(t.beats.flatMap((b, i) => (b.pause === "stop" ? [i] : [])));
  const lines = $derived(focus ?? cur.notes.join("\n"));

  onDestroy(settle);
  function jump(to: number) {
    beat = to;
    animate = false;
    playing = false;
    focus = undefined;
  }
  // A hold lingers as Board's watched runs do. The speed is read untracked: a change takes effect at the next step.
  $effect(() => {
    if (!playing) return;
    const ms = SPEEDS[untrack(() => speed)];
    const id = setTimeout(() => {
      animate = true;
      focus = undefined;
      beat += 1;
      if (beat >= last || t.beats[beat].pause === "stop") playing = false;
    }, cur.pause === "hold" ? Math.max(2 * ms, 1200) : ms);
    return () => clearTimeout(id);
  });

  const back = () => jump(stops.findLast((i) => i < beat) ?? 0);
  const next = () => jump(stops.find((i) => i > beat) ?? last);
  function restart() {
    jump(0);
    playing = true;
  }
  function onjump(side: Side, d: Decision | undefined) {
    jump(d ? beatOf(t, side, d.step) : last);
    focus = d ? t.rows.find((r) => r[side]?.step === d.step)?.note : undefined;
  }
  // The row the boards are at: the one whose earliest chip is the latest at or before this beat.
  const at = $derived.by(() => {
    let best = -1, from = -1;
    t.rows.forEach((r, i) => {
      const ks = (["you", "expert"] as const).flatMap((s) => (r[s] ? [beatOf(t, s, r[s].step)] : []));
      const k = ks.length ? Math.min(...ks) : -1;
      if (k >= 0 && k <= beat && k >= from) [best, from] = [i, k];
    });
    return best;
  });

  // The boards' area width, for the floor. jsdom has no layout, so `measure` lets a test set it (and the floor).
  let measured = $state(0);
  let forced = $state<{ width: number; floor: number }>();
  export function measure(width: number, floor = FLOOR) {
    forced = { width, floor };
  }
  let vh = $state(innerHeight);
  const stacked = $derived(stacks(forced?.width ?? measured, vh, forced?.floor));

  const split = $derived(cur.split);
  const view = $derived(frames.you.view);
  const sides = $derived(split ? (["you", "expert"] as const) : (["you"] as const));
  const heading = (side: Side) => (!split ? "Both of you" : side === "you" ? "Your turn" : "Expert's turn");
  const tagsOf = (b: Beat, side: Side) => (split ? b.tags[side] : [...b.tags.you, ...b.tags.expert]);
  const captionsOf = (side: Side) => [...frames[side].caption, ...cur.captions[side]];
</script>

<svelte:window bind:innerHeight={vh} />

<section class="reveal" data-beat={beat}>
  <header class="topbar">
    {@render children?.()}
    <span class="pill">{puzzle.id} · Turn {view.turn}, {view.active === "expert" ? "your turn" : "the opponent's turn"}</span>
    <div class="controls">
      <button type="button" class="btn" onclick={restart}>Restart</button>
      <button type="button" class="btn" disabled={beat === 0} onclick={back}>Back</button>
      <button type="button" class="btn" disabled={beat >= last} onclick={() => (playing = !playing)}>{playing ? "Pause" : "Play"}</button>
      <button type="button" class="btn" disabled={beat >= last} onclick={next}>Next</button>
      <select class="btn" aria-label="Speed" bind:value={speed}>
        {#each Object.keys(SPEEDS) as s}<option value={s}>{s}</option>{/each}
      </select>
    </div>
  </header>

  <!-- The strip's column (Task 5) takes the place of play's log column, so the joined board is as big as the play board. -->
  <div class="stage">
    <div class="boards" class:stacked class:split bind:clientWidth={measured}>
      {#each sides as side (side)}
        <div class="reveal-board" data-side={side}>
          <div class="board-head">
            <h2>{heading(side)}</h2>
            {#each tagsOf(cur, side) as tag}<span class="pill tag">{tag}</span>{/each}
          </div>
          {#if captionsOf(side).length}
            <ul class="captions">{#each captionsOf(side) as line}<li>{line}</li>{/each}</ul>
          {/if}
          <Board {walk} onlock={() => {}} show={{ frame: frames[side], animate }} compact={split && !stacked} />
        </div>
      {/each}
    </div>
    <aside class="strip"></aside>
  </div>

  {#if lines}<p class="note">{lines}</p>{/if}

  <Comparison {walk} {onjump} current={at} />
</section>

<style>
  .topbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 14px;
    min-height: 40px;
    margin-bottom: 4px;
  }
  .controls {
    display: flex;
    gap: 8px;
    margin-left: auto;
  }
  /* The same two columns as Board's .arena: the boards, then the strip where play has its log. */
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 18rem;
    gap: 12px;
    align-items: start;
  }
  @media (max-width: 1200px) {
    .stage {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .boards {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    min-width: 0;
  }
  .boards.split:not(.stacked) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .reveal-board {
    min-width: 0;
  }
  .board-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    margin-bottom: 4px;
  }
  h2 {
    margin: 0;
    color: var(--gold);
    font: 700 18px/1.2 var(--display);
  }
  .tag {
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .captions {
    margin: 0 0 4px;
    padding: 0;
    color: #aeb6c4;
    font-size: 13px;
    list-style: none;
  }
  .note {
    margin: 10px 0;
    padding: 8px 12px;
    border: 1px solid var(--gold);
    border-radius: 8px;
    background: #000a;
    font-size: 14px;
    white-space: pre-line;
  }
</style>
