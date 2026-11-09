<script lang="ts" module>
  // The size floor's layout constants mirror CSS. Change them together.
  // - GAP: .stage's and .boards' gap. SIDE: the side column (18rem, as Board's log column in play).
  // - rail: Board's play rail (.table's rail column and its --pile clamp, plus the 12px column gap), at a window `vh` px tall.
  // - lane: Board's `.compact .table` lane (--lane: the wider of the stack card, 0.9 of its --pile clamp, and the count buttons,
  //   COUNT_W = 4.6rem, plus its 8px gap).
  // - PLAY_PAD and SPLIT_PAD: the .table side padding of a play board (2 x 14px) and of a split one (2 x 6px).
  const REM = 16;
  const clamp = (lo: number, x: number, hi: number) => Math.min(hi, Math.max(lo, x));
  export const GAP = 12;
  export const SIDE = 18 * REM;
  const PLAY_PAD = 2 * 14, SPLIT_PAD = 2 * 6;
  export const rail = (vh: number) => Math.max(9.5 * REM, 3 * clamp(3.1 * REM, (vh * 9) / 100, 6.5 * REM) + 16) + 12;
  const COUNT_W = 4.6 * REM;
  export const lane = (vh: number) => Math.max(0.9 * clamp(2.4 * REM, (vh * 6.5) / 100, 4.6 * REM), COUNT_W) + 8;
  // Side by side, a board's cards must be at least FLOOR times the width of a stacked board's (docs/workflow.md, "Card
  // size"): below that the boards stack and keep the play size. Both widths are caps from the window alone, measured on
  // .stage, so the choice never changes with a beat. `wide` is the window above 1200px, where the side column sits right of
  // a stacked board; the side-by-side width reserves it either way (the user's numbers: stacked at 1000x900).
  export const FLOOR = 0.55;
  export const stacks = (width: number, vh: number, wide = true, floor = FLOOR) => {
    const side = (width - SIDE - 2 * GAP) / 2 - SPLIT_PAD - lane(vh);
    const play = width - (wide ? SIDE + GAP : 0) - PLAY_PAD - rail(vh);
    return width > 0 && side < floor * play;
  };
  // A board's captions are a block of 2 lines; past that the second reads "+N more" and the full list is its title. The side's own
  // action is the first caption and is never folded; triggers and the rest fold. When lines must fold, "X resolves" goes first if
  // its results follow it (user, 2026-11-09): what a trigger did matters more than that it resolved, which the stack lane shows.
  const RESOLVES = / resolves$/;
  export function clip(lines: string[], max = 2) {
    if (lines.length <= max) return lines;
    const kept = lines.filter((l, i) => !(RESOLVES.test(l) && i + 1 < lines.length && !RESOLVES.test(lines[i + 1])));
    return kept.length > max ? [...kept.slice(0, max - 1), `+${kept.length - max + 1} more`] : kept;
  }
</script>

<script lang="ts">
  import { onDestroy, untrack, type Snippet } from "svelte";
  import { settle } from "../lib/motion";
  import { SPEEDS, type Speed } from "../lib/play";
  import { beatOf, SPLIT, timeline, type Beat, type Diff, type Note, type Side } from "../lib/reveal";
  import { SEATS } from "../lib/text";
  import type { ViewPlayer } from "../lib/puzzle";
  import type { Decision } from "../lib/compare";
  import type { Walk } from "../lib/walk";
  import Board from "./Board.svelte";
  import Branches from "./Branches.svelte";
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
  const notes = $derived<Note[]>(focus === undefined ? cur.notes : [focus]);
  // The note's lines in order, with each run of board differences one three-column table.
  const parts = $derived(
    notes.reduce<(string | Diff[])[]>((out, n) => {
      if (typeof n === "string") out.push(n);
      else if (Array.isArray(out.at(-1))) (out.at(-1) as Diff[]).push(n);
      else out.push([n]);
      return out;
    }, []),
  );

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

  // The stage's width, for the floor. jsdom has no layout, so `measure` lets a test set it (and the floor).
  let measured = $state(0);
  let forced = $state<{ width: number; floor: number; wide?: boolean }>();
  export function measure(width: number, floor = FLOOR, wide?: boolean) {
    forced = { width, floor, wide };
  }
  let vh = $state(innerHeight);
  let vw = $state(innerWidth);
  const stacked = $derived(stacks(forced?.width ?? measured, vh, forced?.wide ?? vw > 1200, forced?.floor));

  const split = $derived(cur.split);
  const view = $derived(frames.you.view);
  const sides = $derived(split ? (["you", "expert"] as const) : (["you"] as const));
  const heading = (side: Side) => (!split ? "Both of you" : side === "you" ? "Your turn" : "Expert's turn");
  // The first split beat is where the lines part, whichever beat that is (an order swap splits at beat 0).
  const splitHere = $derived(split && !t.beats[beat - 1]?.split);
  // Joined, one board shows both lines' tags; split, each shows only its own.
  const tagsOf = (b: Beat, side: Side) => [...(splitHere ? [SPLIT] : []), ...(split ? b.tags[side] : [...b.tags.you, ...b.tags.expert])];
  const captionsOf = (side: Side) => [...frames[side].caption, ...cur.captions[side]];

  // The zones whose count differs between the two boards, which each board tints in its counts bar.
  const sizeOf = (p: ViewPlayer, zone: "library" | "graveyard" | "exile") => (zone === "library" ? p.library_count : p[zone].length);
  const differs = $derived(
    split ? SEATS.flatMap((s) => (["library", "graveyard", "exile"] as const).filter((z) => sizeOf(frames.you.view[s], z) !== sizeOf(frames.expert.view[s], z)).map((z) => `${s}-${z}`)) : [],
  );

  // The hover preview of either board, drawn in the side column. It belongs to the beat it was hovered at, as Board keeps
  // its own with its node: a board that goes away under the pointer never sends the leave.
  let hovered = $state<{ beat: number; src: string } | null>(null);
  const preview = $derived(hovered?.beat === beat ? hovered.src : null);
  const onpreview = (src: string | null) => (hovered = src ? { beat, src } : null);
</script>

<svelte:window bind:innerHeight={vh} bind:innerWidth={vw} />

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

  <div class="stage" bind:clientWidth={measured}>
    <div class="boards" class:stacked class:split>
      {#each sides as side (side)}
        {@const tags = tagsOf(cur, side)}
        {@const lines = captionsOf(side)}
        {@const shown = clip(lines)}
        <div class="reveal-board" data-side={side}>
          <div class="board-head" title={[heading(side), ...tags].join(" · ")}>
            <h2>{heading(side)}</h2>
            {#each tags as tag}<span class="pill tag">{tag}</span>{/each}
          </div>
          <ul class="captions">
            {#each shown as line, i}
              {#if shown.length < lines.length && i === shown.length - 1}
                <!-- Focusable, so a keyboard reaches the folded lines; the title is hover-only. -->
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <li tabindex="0" title={lines.join("\n")} aria-label={lines.join(". ")}>{line}</li>
              {:else}<li>{line}</li>{/if}
            {/each}
          </ul>
          <Board {walk} onlock={() => {}} show={{ frame: frames[side], animate }} compact={split && !stacked} {onpreview} {differs} />
        </div>
      {/each}
    </div>

    <!-- Never re-created: the same element joined and split, so nothing in it moves at a split. Sticky, so it stays in view
         while the page scrolls. The graph fills the lower box; the hover preview is drawn over it. -->
    <aside class="side-col">
      <div class="note">
        {#each parts as part}
          {#if typeof part === "string"}
            <p>{part}</p>
          {:else}
            <div class="grid">
              <span class="h you">Your board</span><span></span><span class="h">Expert's</span>
              {#each part as d}<span class="you">{d.you}</span><span class="fact">{d.fact}</span><span>{d.expert}</span>{/each}
            </div>
          {/if}
        {/each}
      </div>
      <div class="graph">
        <Branches {t} {beat} onjump={jump} />
        {#if preview}<img class="preview" src={preview} alt="" />{/if}
      </div>
    </aside>
  </div>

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
  /* The same two columns as Board's .arena: the boards, then the side column where play has its log. */
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 18rem;
    gap: 12px;
    align-items: start;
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
  /* The head and the captions sit above a board, so its table fits the window under them: Board takes --chrome off the
     window's height (the table's min-height and the card width's height cap), so the hand row shows whole. */
  .reveal-board {
    --chrome: calc(1.75rem + 4px + 34px + 4px);
    min-width: 0;
  }
  /* One line of a fixed height, so no beat moves a board; what doesn't fit is cut off, its full text in the title. */
  .board-head {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 1.75rem;
    margin-bottom: 4px;
    overflow: hidden;
    white-space: nowrap;
  }
  h2 {
    flex: 0 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--gold);
    font: 700 18px/1.2 var(--display);
    text-overflow: ellipsis;
  }
  .tag {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    color: var(--muted);
    text-overflow: ellipsis;
  }
  /* Two lines, empty or not. */
  .captions {
    height: 34px;
    margin: 0 0 4px;
    padding: 0;
    overflow: hidden;
    color: #aeb6c4;
    font-size: 13px;
    line-height: 17px;
    list-style: none;
  }
  .captions li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .side-col {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: min(calc(100vh - 1rem), 42rem);
    min-width: 0;
  }
  /* About 5 lines: the header row, 4 facts and "And N more". More scrolls inside, so nothing under it moves. */
  .note {
    box-sizing: border-box;
    flex: none;
    height: 7.5rem;
    padding: 8px 10px;
    overflow-y: auto;
    border: 1px solid var(--gold);
    border-radius: 8px;
    background: #000a;
    font-size: 13px;
    line-height: 17px;
  }
  .note p {
    margin: 0;
    white-space: pre-line;
  }
  /* Your value, the fact, the expert's value. */
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 4fr) minmax(0, 7fr) minmax(0, 4fr);
    gap: 0 8px;
  }
  .grid > span {
    overflow-wrap: anywhere;
  }
  .grid .you {
    text-align: right;
  }
  .grid .fact {
    color: var(--muted);
    text-align: center;
  }
  .grid .h {
    color: var(--gold);
    font-size: 11px;
  }
  /* The branch graph's box: its legend above and its panel (the scroller) below; the box itself never scrolls or resizes. */
  .graph {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  .preview {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 100;
    max-width: 100%;
    max-height: 100%;
    translate: -50% -50%;
    border-radius: 4.5% / 3.2%;
    box-shadow: 0 10px 40px #000;
    pointer-events: none;
  }

  /* Up to 1200px the side column is a sticky band above the boards (the note and the graph side by side), so the boards
     keep the window's width. Last, so it wins over the column's own rules above. */
  @media (max-width: 1200px) {
    .stage {
      grid-template-columns: minmax(0, 1fr);
    }
    .side-col {
      order: -1;
      z-index: 20;
      flex-direction: row;
      height: 9rem;
      padding: 4px 0;
      background: var(--bg);
    }
    .note {
      flex: 1;
      height: auto;
    }
    /* The legend included, about 3 rows showing; the rest scrolls inside. */
    .graph {
      flex: none;
      width: 220px;
    }
    /* From the band's top right, so it is in view whatever the scroll, and hangs over the boards' right edge. */
    .side-col .preview {
      top: 0;
      left: auto;
      right: 0;
      max-height: min(70vh, 30rem);
      translate: none;
    }
  }
</style>
