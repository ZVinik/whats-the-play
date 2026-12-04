<script lang="ts" module>
  import { size } from "../lib/tokens";
  // The size floor's layout constants mirror CSS. Every size comes from tokens.css's Board sizing group, so only the formulas
  // are kept in step with Board's.
  // - GAP: .stage's and .boards' gap. SIDE: the side column (--side-col, as Board's log column in play). NARROW: the same column
  //   up to 1200px (--side-col-narrow; the legend, nowrap, needs ~210px).
  // - rail: Board's play rail (.table's rail column and its --pile clamp, plus its --space-3 column gap), at a window `vh` px tall (capped at the board's maximum plus the top bar).
  // - lane: Board's `.compact .table` lane (--lane: the wider of the stack card, 0.9 of its --pile clamp, and the count buttons,
  //   COUNT_W, plus its --space-2 gap).
  // - PLAY_PAD and SPLIT_PAD: the .table side padding of a play board (2 x --space-3) and of a split one (2 x --space-1).
  const REM = 16;
  // A token's px at a window `vh` px tall: the clamps' fill is a percent of the window's height (capped at the board's maximum plus the top bar), the rest are rem or px.
  // The height is capped here, once, as Board's --room caps it in CSS: the board is never taller than --board-max-h under the bar.
  const px = (name: string, vh = 0): number => {
    const { n, unit } = size(name);
    if (unit !== "percent") return unit === "rem" ? n * REM : n;
    return (Math.min(vh, px("--board-max-h") + px("--topbar")) * n) / 100;
  };
  const clamp = (lo: number, x: number, hi: number) => Math.min(hi, Math.max(lo, x));
  export const GAP = px("--space-3");
  export const SIDE = px("--side-col");
  export const NARROW = px("--side-col-narrow");
  const PLAY_PAD = 2 * px("--space-3"), SPLIT_PAD = 2 * px("--space-1");
  export const rail = (vh: number) => Math.max(px("--rail-min"), 3 * clamp(px("--pile-min"), px("--pile-fill", vh), px("--pile-max")) + px("--space-4")) + px("--space-3");
  const COUNT_W = px("--count-w");
  export const lane = (vh: number) => Math.max(0.9 * clamp(px("--split-pile-min"), px("--split-pile-fill", vh), px("--split-pile-max")), COUNT_W) + px("--space-2");
  // Side by side, a board's cards must be at least FLOOR times the width of a stacked board's (docs/design-system.md, Layout rules:
  // "Cards stay as big as the play screen's"): below that the boards stack and keep the play size. Both widths are caps from the window alone, measured on
  // .stage, so the choice never changes with a beat. `wide` is the window above 1200px; the side column sits right of the
  // boards at every size (SIDE wide, NARROW otherwise) and both widths subtract it, except that play's own board (the
  // baseline) has its log below it up to 1200px and so the full width.
  export const FLOOR = 0.55;
  // The room a split board's battlefield has. The joined board, side by side, caps its card width by it (Board's `box`), so
  // it comes out the split boards' height and the page below never moves when the lines split or merge.
  export const splitWidth = (width: number, vh: number, wide = true) => (width - (wide ? SIDE : NARROW) - 2 * GAP) / 2 - SPLIT_PAD - lane(vh);
  export const stacks = (width: number, vh: number, wide = true, floor = FLOOR) => {
    const side = splitWidth(width, vh, wide);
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
  import { compare } from "../lib/compare";
  import { settle } from "../lib/motion";
  import { SPEEDS, type Speed } from "../lib/play";
  import { SPLIT, timeline, type Beat, type Side } from "../lib/reveal";
  import { SEATS } from "../lib/text";
  import type { ViewPlayer } from "../lib/puzzle";
  import type { Walk } from "../lib/walk";
  import Board from "./Board.svelte";
  import Branches from "./Branches.svelte";
  import Comparison from "./Comparison.svelte";

  // `children` is the page title, as Board takes it. `speed` is the session's pace, held by App.
  let { walk, speed = $bindable("Normal"), children }: { walk: Walk; speed?: Speed; children?: Snippet } = $props();

  const puzzle = $derived(walk.puzzle);
  const t = $derived(timeline(puzzle, walk.path));
  const result = $derived(compare(puzzle, walk.path));
  const verdict = $derived(`Same final position${result.blocksReal ? "" : " (blocks simulated)"}`);
  const NONE = "Nothing this turn could be scored against the expert's line.";
  let beat = $state(0);
  // A lone beat, or lines that part at the first beat, wait for Play: there is nothing to play through to, or the split
  // would pass unseen. A plain decision board at beat 0 still plays on.
  const playsFrom = () => t.beats.length > 1 && !t.beats[0].split;
  let playing = $state(untrack(playsFrom));
  // Only the timer's step slides: Back, a chip and the graph land at once, so a far board never sweeps across. Next plays the
  // beats between (a cast, then its resolve) to the next stop, and when already playing lands on that stop as Skip does.
  let animate = $state(false);

  const cur = $derived(t.beats[beat]);
  const last = $derived(t.beats.length - 1);
  const frames = $derived({ you: t.you[cur.you], expert: t.expert[cur.expert] });
  const stops = $derived(t.beats.flatMap((b, i) => (b.pause === "stop" ? [i] : [])));

  onDestroy(settle);
  function jump(to: number) {
    beat = to;
    animate = false;
    playing = false;
  }
  // A hold lingers as Board's watched runs do. The speed is read untracked: a change takes effect at the next step.
  $effect(() => {
    if (!playing || beat >= last) return;
    const ms = SPEEDS[untrack(() => speed)];
    const id = setTimeout(() => {
      animate = true;
      beat += 1;
      if (beat >= last || t.beats[beat].pause === "stop") playing = false;
    }, cur.pause === "hold" ? Math.max(2 * ms, 1200) : ms);
    return () => clearTimeout(id);
  });

  const back = () => jump(stops.findLast((i) => i < beat) ?? 0);
  const next = () => (playing ? jump(stops.find((i) => i > beat) ?? last) : (playing = true));
  function restart() {
    jump(0);
    playing = playsFrom();
  }
  // The stage's width, for the floor. jsdom has no layout, so `measure` lets a test set it (and the floor).
  let measured = $state(0);
  let forced = $state<{ width: number; floor: number; wide?: boolean }>();
  export function measure(width: number, floor = FLOOR, wide?: boolean) {
    forced = { width, floor, wide };
  }
  let vh = $state(innerHeight);
  let vw = $state(innerWidth);
  const stacked = $derived(stacks(forced?.width ?? measured, vh, forced?.wide ?? vw > 1200, forced?.floor));
  // Side by side the joined board takes a split board's shape (lane, no window-tall table) at the two boards' combined width.
  // Before the stage is measured there is no box, and the joined board is as when stacked.
  const box = $derived(!stacked && (forced?.width ?? measured) > 0 ? splitWidth(forced?.width ?? measured, vh, forced?.wide ?? vw > 1200) : undefined);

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
  const turn = $derived(`${puzzle.id} · Turn ${view.turn}, ${view.active === "expert" ? "your turn" : "the opponent's turn"}`);
  const preview = $derived(hovered?.beat === beat ? hovered.src : null);
  const onpreview = (src: string | null) => (hovered = src ? { beat, src } : null);
</script>

<svelte:window bind:innerHeight={vh} bind:innerWidth={vw} />

<section class="reveal" data-beat={beat}>
  <header class="topbar">
    <div class="lead">
      {@render children?.()}
      <span class="crumb" title={turn}>{turn}</span>
    </div>
    {#if result.total}<h2 class="h-section score">Matched {result.matched} of {result.total}</h2>{/if}
    <div class="trail">
      {#if !result.total}<p class="text-note none" title={NONE}>{NONE}</p>{/if}
      {#if result.sameEnd}<span class="pill verdict same" title={verdict}>{verdict}</span>{/if}
      <div class="controls">
        <button type="button" class="btn" onclick={restart}>Restart</button>
        <button type="button" class="btn" disabled={beat === 0} onclick={back}>Back</button>
        <button type="button" class="btn" disabled={beat >= last} onclick={() => (playing = !playing)}>{playing ? "Pause" : "Play"}</button>
        <button type="button" class="btn" title="Play to the next stop" disabled={beat >= last} onclick={next}>Next</button>
        <select class="btn" aria-label="Speed" bind:value={speed}>
          {#each Object.keys(SPEEDS) as s}<option value={s}>{s}</option>{/each}
        </select>
      </div>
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
            <h2 class="h-display board">{heading(side)}</h2>
            {#each tags as tag}<span class="pill outline tag">{tag}</span>{/each}
          </div>
          <ul class="captions text-note caption">
            {#each shown as line, i}
              {#if shown.length < lines.length && i === shown.length - 1}
                <!-- Focusable, so a keyboard reaches the folded lines; the title is hover-only. -->
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <li tabindex="0" title={lines.join("\n")} aria-label={lines.join(". ")}>{line}</li>
              {:else}<li>{line}</li>{/if}
            {/each}
          </ul>
          <Board {walk} onlock={() => {}} show={{ frame: frames[side], animate }} compact={!stacked && (split || box !== undefined)} box={split ? undefined : box} {onpreview} {differs} />
        </div>
      {/each}
    </div>

    <!-- Never re-created: the same element joined and split, so nothing in it moves at a split. It scrolls with the page and
         stretches to the boards' height; its content is out of the row's sizing (contain), so only the boards set it. The graph fills it; the hover preview is drawn over it. -->
    <aside class="side-col">
      <div class="graph">
        <Branches {t} {beat} onjump={jump} />
        {#if preview}<img class="preview" src={preview} alt="" />{/if}
      </div>
    </aside>
  </div>

  <Comparison {walk} {t} {result} />
</section>

<style>
  /* Layout rules: "The play screen's top bar has one fixed height." */
  .topbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    grid-auto-flow: column;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    height: calc(var(--topbar) - 12px);
    box-sizing: border-box;
    border-bottom: 1px solid var(--line);
    margin-bottom: var(--space-1);
  }
  /* Layout rules: "The Reveal's score sits in its top bar." The score is the middle column, so it sits on the bar's centre line
     whatever the two sides hold; the title and crumb are the left column, the pill and the controls the right. The score and the
     controls are never cut. The columns are pinned (1, 2, 3), so the right group stays right-aligned with no score. The crumb and the
     pill sit in different halves, each giving way within its own half (an ellipsis, the full text as a title), so the bar never wraps
     or overflows the window and its height budget holds. */
  .lead,
  .trail {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    column-gap: var(--space-3);
    min-width: 0;
  }
  .lead {
    grid-column: 1;
  }
  .trail {
    grid-column: 3;
    justify-content: flex-end;
  }
  .lead > :global(:not(.crumb)) {
    flex: none;
  }
  .topbar .crumb,
  .topbar .none,
  .topbar .verdict {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .topbar .score,
  .topbar .none,
  .topbar .verdict {
    margin: 0;
  }
  .topbar .score {
    grid-column: 2;
    white-space: nowrap;
  }
  .controls {
    display: flex;
    flex: none;
    gap: var(--space-2);
  }
  /* Layout rules: "The Reveal's graph stays in that column, right of the boards, at every window size" The same
     two columns as Board's .arena: the boards, then the side column where play has its log. */
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--side-col);
    gap: var(--space-3);
    align-items: start;
    /* The head and the captions sit above a board, so its table fits the window under them: Board takes --chrome off the
       window's height (the table's min-height and the card width's height cap), so the hand row shows whole. The graph's
       legend takes the same band, so its panel starts level with the table. */
    --chrome: calc(1.75rem + 4px + 34px + 4px);
  }
  .boards {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-3);
    min-width: 0;
  }
  .boards.split:not(.stacked) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .reveal-board {
    min-width: 0;
  }
  /* One line of a fixed height, so no beat moves a board; what doesn't fit is cut off, its full text in the title. */
  .board-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 1.75rem;
    margin-bottom: var(--space-1);
    overflow: hidden;
    white-space: nowrap;
  }
  h2 {
    flex: 0 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tag {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Layout rules: "Layout holds still." Two lines, empty or not. */
  .captions {
    height: 34px;
    margin: 0 0 var(--space-1);
    padding: 0;
    overflow: hidden;
    line-height: 17px;
    list-style: none;
  }
  .captions li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Layout rules: "Layout holds still." contain: size keeps the preview and the graph from sizing the column, so its height
     never changes as they change. */
  .side-col {
    align-self: stretch;
    contain: size;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  /* The branch graph's box: the heading, then a panel holding the legend and the scroller; the box itself never scrolls or resizes. */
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
    box-shadow: 0 10px 40px var(--shadow-solid);
    pointer-events: none;
  }

  /* Layout rules: "The Reveal's graph stays in that column, right of the boards, at every window size" Up to
     1200px the side column keeps its place right of the boards but narrows to NARROW (the graph's own width;
     the boards give up that much, which is why the floor above reserves it). Too thin to hold the hover
     preview, so that hangs left of the graph over the boards' right edge, drawn from the column so no board
     moves; .side-col keeps its z-index (a grid item with a z-index is a stacking context) so Board's z-indexed
     piles and stack never paint over the preview, and the preview keeps pointer-events: none so a card under it
     never flickers. Last, so it wins over the rules above. */
  @media (max-width: 1200px) {
    .stage {
      grid-template-columns: minmax(0, 1fr) var(--side-col-narrow);
    }
    .side-col {
      z-index: 20;
    }
    .side-col .preview {
      top: 0;
      left: auto;
      right: calc(100% + 8px);
      max-width: none;
      max-height: min(70vh, 30rem);
      translate: none;
    }
  }
</style>
