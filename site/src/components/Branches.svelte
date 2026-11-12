<script lang="ts">
  import { untrack } from "svelte";
  import type { RunStep } from "../lib/play";
  import { hoverOf, stepOf, type Beat, type Timeline } from "../lib/reveal";
  import { phaseGroup } from "../lib/text";

  // The Reveal's beats as a scroll bar: one row per beat, a dot per line, what each side did only as the dot's hover box. Geometry is
  // docs/mockups/reveal-graph.html's. Nothing here changes a board: a jump is Reveal's `jump`, and the graph scrolls
  // itself (`scrollTop`, never `scrollIntoView`, which would scroll the page under the boards).
  let { t, beat, onjump }: { t: Timeline; beat: number; onjump: (beat: number) => void } = $props();

  const ROW = 34, TOP = 18, W = 200, GUTTER = 78, TRACK_X = GUTTER + 14, TRACK_W = 84;
  const X = { joined: GUTTER + 56, you: GUTTER + 30, expert: GUTTER + 82 };
  type Lane = keyof typeof X;
  const SIDES = ["you", "expert"] as const;
  const y = (k: number) => TOP + k * ROW;
  const lanesOf = (split: boolean): Lane[] => (split ? ["you", "expert"] : ["joined"]);

  // A spell the player cast: an activated ability is a `cast` step too, and an opponent's cast is not the player's play.
  const casts = (f: { step?: RunStep; merged?: RunStep[] }) => [f.step, ...(f.merged ?? [])].some((s) => s?.kind === "cast" && !s.ability && s.player === "expert");

  // A row's step is the later of its two lines' frames: on a split row one side can hold an earlier frame. A row is banded
  // when a spell was cast in the frames this beat newly shows. The hover box says what happened on that beat: its heading is
  // the step, the beat's facts follow in one grey line, then each side's lines and the footnotes (hoverOf). Grading is the table's, never the hover's.
  const flat = ({ head, facts, parts, footnotes }: ReturnType<typeof hoverOf>) =>
    [head, ...facts, ...parts.map((p) => (p.both ? `Both: ${p.you.join(", ")}` : [["You", p.you], ["Expert", p.expert]].filter(([, ls]) => ls.length).map(([who, ls]) => `${who}: ${(ls as string[]).join(", ")}`).join("; "))), ...footnotes].join(". ");
  const rows = $derived.by(() => {
    let before: string | null = null;
    let prev: Beat | undefined;
    return t.beats.flatMap((b, i) => {
      const frames = SIDES.map((s) => t[s][b[s]]);
      const { step, name } = stepOf(frames);
      const group = step < 0 ? null : phaseGroup(step);
      const mark = group && group !== before ? group : null;
      if (group) before = group;
      const cast = SIDES.some((s) => t[s].slice(prev ? prev[s] + 1 : 0, b[s] + 1).some(casts));
      prev = b;
      const hover = hoverOf(t, i);
      return [{ beat: i, stop: b.pause === "stop" || !i, split: b.split, mark, cast, ...hover, label: flat(hover) }];
    });
  });
  const height = $derived(2 * TOP + ROW * (rows.length - 1));
  // The row the boards are at: Next plays to a stop, but the marker rides every beat on the way.
  const current = $derived(rows.findLastIndex((r) => r.beat <= beat));

  // Within a lane the line is straight; where the lines split or meet it is a curve that takes the side's colour.
  const curves = $derived(
    rows.slice(1).flatMap((r, j) => {
      const [a, b] = [lanesOf(rows[j].split), lanesOf(r.split)];
      const pairs = a.length === b.length ? a.map((k, n) => [k, b[n]]) : a.length === 1 ? b.map((k) => ["joined", k]) : a.map((k) => [k, "joined"]);
      const [y1, y2] = [y(j), y(j + 1)];
      return pairs.map(([from, to]) => ({ to: j + 1, lane: from === "joined" ? to : from, d: `M${X[from as Lane]},${y1} C${X[from as Lane]},${(y1 + y2) / 2} ${X[to as Lane]},${(y1 + y2) / 2} ${X[to as Lane]},${y2}` }));
    }),
  );

  // Under a drag the pointer steers: scrolling then would move the rows from under it. The stop is scrolled to at release.
  let scroller: HTMLElement | undefined = $state();
  function follow() {
    const at = y(current);
    if (dragging || !scroller?.clientHeight) return;
    const [top, view] = [scroller.scrollTop, scroller.clientHeight];
    if (at - ROW < top || at + ROW > top + view) scroller.scrollTop = at - view / 2;
  }
  $effect(() => {
    current;
    untrack(follow);
  });

  let tip = $state<{ row: number; left: number; top: number }>();
  const show = (row: number, e: Event) => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    tip = { row, left: r.left - 10, top: r.top - 4 };
  };

  // The jump happens on pointerdown: once the pointer is captured the click goes to the svg, not the dot. Only the track
  // scrubs, so a finger beside it scrolls the graph. A drag needs the capture: without it a missed pointerup would leave
  // hovering jumping the boards. A second finger never restarts one.
  let svg: SVGSVGElement | undefined = $state();
  let dragging = false, dragRow = -1;
  function scrub(e: PointerEvent, start = false) {
    const r = svg!.getBoundingClientRect();
    if (start && (dragging || e.isPrimary === false || e.button !== 0 || e.clientX < r.left + TRACK_X || e.clientX > r.left + TRACK_X + TRACK_W)) return;
    const k = Math.max(0, Math.min(rows.length - 1, Math.round((e.clientY - r.top - TOP) / ROW)));
    if (start)
      try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        dragging = true;
      } catch {
        // no capture: the press still jumps, but starts no drag
      }
    if (start || k !== dragRow) onjump(rows[k].beat);
    dragRow = k;
  }
  const stop = () => ((dragging = false), follow());
  const press = (e: KeyboardEvent, to: number) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onjump(to));
</script>

<h2 class="h-display board timeline-head">Turn timeline</h2>
<div class="graph-panel panel snug">
<div class="legend"><span class="you">You</span><span class="expert">Expert</span><span class="joined">Both</span><span class="cast">Spell cast</span></div>
<div class="scroller" bind:this={scroller}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    bind:this={svg}
    width={W}
    height={height}
    viewBox="0 0 {W} {height}"
    role="group"
    aria-label="The turn's beats"
    onpointerdown={(e) => scrub(e, true)}
    onpointermove={(e) => dragging && scrub(e)}
    onpointerup={stop}
    onpointercancel={stop}
    onlostpointercapture={stop}
  >
    <rect class="track" x={TRACK_X} y="4" width={TRACK_W} height={height - 8} rx="42" />
    {#each rows as r, k (r.beat)}
      {#if r.mark}
        {#if k}<line class="rule" x1="6" x2={W - 6} y1={y(k) - ROW / 2} y2={y(k) - ROW / 2} />{/if}
        <text class="phase" x="8" y={y(k) + 4} data-row={k}>{r.mark}</text>
      {/if}
      {#if r.cast}
        <rect class="band" class:on={tip?.row === k} x={TRACK_X} y={y(k) - 12} width={TRACK_W} height="24" rx="12" data-row={k} />
      {:else}
        <rect class="row-pill" class:on={tip?.row === k} x={TRACK_X} y={y(k) - 12} width={TRACK_W} height="24" rx="12" data-row={k} />
      {/if}
    {/each}
    {#each curves as c}<path class="lane {c.lane}" d={c.d} data-to={c.to} />{/each}
    <!-- The current row's marker is the hover pill's shape, split or joined, so neither line owns it. -->
    <rect class="ring both" x={TRACK_X} y={y(current) - 12} width={TRACK_W} height="24" rx="12" data-row={current} />
    {#each rows as r, k (r.beat)}
      {#each lanesOf(r.split) as lane}
        <circle class="dot {lane}" cx={X[lane]} cy={y(k)} r={r.stop ? 6 : 4} data-row={k} />
      {/each}
    {/each}
    <!-- One hover target per row, the whole row, so either dot or the gap opens the same tip. A keyboard user steps stop to stop, as Next does: a tab stop only on a stop row. -->
    {#each rows as r, k (r.beat)}
      {#if r.stop}
        <rect
          class="hit"
          x="0"
          y={y(k) - ROW / 2}
          width={W}
          height={ROW}
          data-row={k}
          role="button"
          tabindex="0"
          aria-label={r.label}
          onclick={() => onjump(r.beat)}
          onkeydown={(e) => press(e, r.beat)}
          onpointerenter={(e) => show(k, e)}
          onpointerleave={() => (tip = undefined)}
          onfocus={(e) => show(k, e)}
          onblur={() => (tip = undefined)}
        />
      {:else}
        <rect class="hit" x="0" y={y(k) - ROW / 2} width={W} height={ROW} data-row={k} onpointerenter={(e) => show(k, e)} onpointerleave={() => (tip = undefined)} />
      {/if}
    {/each}
  </svg>
</div>
</div>
{#if tip}
  {@const r = rows[tip.row]}
  <div class="tip tooltip" style:left="{tip.left}px" style:top="{tip.top}px">
    <b class="head">{r.head}</b>
    {#if r.facts.length}<div class="facts">{r.facts.join(" · ")}</div>{/if}
    {#each r.parts as part}
      {#if part.both}
        <div class="k eyebrow">Both</div>
        {#each part.you as line}<div>{line}</div>{/each}
      {:else}
        <div class="cols">
          <span class="k eyebrow">You</span><span class="k eyebrow">Expert</span>
          {#each { length: Math.max(part.you.length, part.expert.length) } as _, n}
            <span>{part.you[n] ?? ""}</span>
            <span>{part.expert[n] ?? ""}</span>
          {/each}
        </div>
      {/if}
    {/each}
    {#each r.footnotes as note}<div class="note">{note}</div>{/each}
  </div>
{/if}

<style>
  /* Layout rules: "The Reveal's graph stays in that column, right of the boards, at every window size" The heading is a board
     heading's piece and box: --chrome is the band a board's head and captions take, so the panel below starts level with the
     board's table and the title with "Both of you". The legend is the panel's first line; only the scroller below it scrolls. */
  h2.timeline-head {
    flex: none;
    box-sizing: border-box;
    height: var(--chrome);
    margin: 0;
    line-height: 1.75rem;
  }
  .graph-panel {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  .legend {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-1) var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-1);
    color: var(--ink-soft);
    font-size: var(--text-meta);
    white-space: nowrap;
  }
  .legend span::before {
    content: "";
    display: inline-block;
    width: 8px;
    height: 3px;
    margin-right: var(--space-1);
    border-radius: 2px;
    background: var(--c);
    vertical-align: middle;
  }
  .you { --c: var(--you); }
  .expert { --c: var(--expert); }
  .joined, .both { --c: var(--graph-both); }
  .cast { --c: var(--cast-band); }
  /* The Expert marker is dashed like its lane, so the two lines differ by more than a colour. */
  .legend .expert::before {
    background: repeating-linear-gradient(90deg, var(--c) 0 3px, transparent 3px 5px);
  }
  /* An inner scroller, so the hover preview (the graph box's other child) stays put while this scrolls. */
  .scroller {
    flex: 1;
    min-height: 0;
    padding: var(--space-2) 0;
    overflow-y: auto;
  }
  svg {
    display: block;
    margin: 0 auto;
    cursor: grab;
    user-select: none; /* a drag would otherwise select the phase marks */
  }
  svg:active {
    cursor: grabbing;
  }
  /* Only the groove blocks touch panning, so a finger beside it scrolls the graph. */
  .track {
    fill: var(--raised);
    touch-action: none;
  }
  .rule {
    stroke: var(--line);
  }
  .phase {
    fill: var(--ink-soft);
    font-size: var(--text-meta);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .lane {
    fill: none;
    stroke: var(--c);
    stroke-width: 3;
    stroke-linecap: round;
  }
  /* A dash means Expert; You's lane stays solid. Butt caps keep the dashes square. */
  .lane.expert {
    stroke-dasharray: 6 5;
    stroke-linecap: butt;
  }
  .dot {
    fill: var(--c);
    stroke: var(--panel);
    stroke-width: 2;
  }
  .band {
    fill: var(--cast-band);
    transition: fill 140ms ease-out;
  }
  .ring {
    fill: none;
    stroke: var(--graph-both);
    stroke-width: 2;
    pointer-events: none;
  }
  /* The hover pill is the cast band's shape; a cast row brightens its band instead of stacking a second shape. */
  .row-pill {
    fill: var(--graph-hover-fill);
    fill-opacity: 0.09;
    stroke: var(--graph-both);
    stroke-opacity: 0.8;
    stroke-width: 1.2;
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease-out;
  }
  .row-pill.on {
    opacity: 1;
  }
  .band.on {
    fill: var(--cast-band-on);
  }
  /* No browser focus box on the full-width rect. Focus sets the tip, which turns on the same pill or band the pointer does, so
     keyboard focus needs no ring of its own. */
  .hit {
    fill: transparent;
    cursor: pointer;
    outline: none;
  }
  /* The row is already 34px tall, so a finger needs nothing larger. */
  .tip {
    position: fixed;
    z-index: 200;
    width: max-content;
    max-width: 340px;
    font-size: var(--text-meta);
    line-height: 1.35;
    pointer-events: none;
    translate: -100% 0;
    animation: fade 140ms ease-out;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .head {
    color: var(--heading);
  }
  .facts {
    color: var(--muted);
  }
  /* The look is .eyebrow; the tip's rows are spaced by its own layout, not the eyebrow's bottom margin. */
  .k {
    margin-bottom: 0;
  }
  .note {
    margin-top: var(--space-1);
    color: var(--muted);
    font-size: var(--text-label);
  }
  .cols {
    display: grid;
    grid-template-columns: auto auto;
    column-gap: var(--space-4);
  }
</style>
