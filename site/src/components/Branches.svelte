<script lang="ts">
  import { untrack } from "svelte";
  import { playDiffers, type Note, type Timeline } from "../lib/reveal";
  import { phaseGroup, phaseStep, STEPS } from "../lib/text";

  // The Reveal's beats as a scroll bar: one row per stop, a dot per line, notes only as the dot's tooltip. Geometry is
  // docs/mockups/reveal-graph.html's. Nothing here changes a board: a jump is Reveal's `jump`, and the graph scrolls
  // itself (`scrollTop`, never `scrollIntoView`, which would scroll the page under the boards).
  let { t, beat, onjump }: { t: Timeline; beat: number; onjump: (beat: number) => void } = $props();

  const ROW = 34, TOP = 18, W = 200, GUTTER = 78, TRACK_X = GUTTER + 14, TRACK_W = 84;
  const X = { joined: GUTTER + 56, you: GUTTER + 30, expert: GUTTER + 82 };
  type Lane = keyof typeof X;
  const SIDES = ["you", "expert"] as const;
  const y = (k: number) => TOP + k * ROW;
  const lanesOf = (split: boolean): Lane[] => (split ? ["you", "expert"] : ["joined"]);
  const noteText = (n: Note) => (typeof n === "string" ? n : `${n.fact}: ${n.you} · ${n.expert}`);

  // A row's step is the later of its two lines' frames: on a split row one side can hold an earlier frame.
  const rows = $derived.by(() => {
    let before: string | null = null;
    return t.beats.flatMap((b, i) => {
      if (b.pause !== "stop" && i) return [];
      const frames = SIDES.map((s) => t[s][b[s]]);
      const step = Math.max(...frames.map((f) => phaseStep(f.view.phase)));
      const group = step < 0 ? null : phaseGroup(step);
      const mark = group && group !== before ? group : null;
      if (group) before = group;
      const name = step < 0 ? "" : frames.some((f) => f.step?.first_strike) ? "First-strike damage" : STEPS[step].arena;
      const head = [name, ...b.notes.map(noteText)].filter(Boolean);
      return [{ beat: i, split: b.split, mark, differs: playDiffers(t, i), head: head[0] ?? "", lines: head.slice(1), label: head.join(". ") }];
    });
  });
  const height = $derived(2 * TOP + ROW * (rows.length - 1));
  // The row the boards are at: the last stop at or before this beat.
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

<div class="legend"><span class="you">You</span><span class="expert">Expert</span><span class="joined">Both</span><span class="diff">Different play</span></div>
<div class="scroller" bind:this={scroller}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    bind:this={svg}
    width={W}
    height={height}
    viewBox="0 0 {W} {height}"
    role="group"
    aria-label="The turn's stops"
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
      {#if r.differs}<rect class="band" x={TRACK_X} y={y(k) - 11} width={TRACK_W} height="22" rx="11" data-row={k} />{/if}
    {/each}
    {#each curves as c}<path class="lane {c.lane}" d={c.d} data-to={c.to} />{/each}
    <circle class="ring {rows[current].split ? 'you' : 'joined'}" cx={X[rows[current].split ? "you" : "joined"]} cy={y(current)} r="10" data-row={current} />
    {#each rows as r, k (r.beat)}
      {#each lanesOf(r.split) as lane}
        <circle class="dot {lane}" cx={X[lane]} cy={y(k)} r="6" data-row={k} />
        <!-- One tab stop per row: the expert's dot is a pointer target only. -->
        {#if lane === "expert"}
          <circle class="hit" cx={X[lane]} cy={y(k)} r="12" data-row={k} onpointerenter={(e) => show(k, e)} onpointerleave={() => (tip = undefined)} />
        {:else}
          <circle
            class="hit"
            cx={X[lane]}
            cy={y(k)}
            r="12"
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
        {/if}
      {/each}
    {/each}
  </svg>
</div>
{#if tip}
  <div class="tip" style:left="{tip.left}px" style:top="{tip.top}px"><b>{rows[tip.row].head}</b>{#each rows[tip.row].lines as line}<div>{line}</div>{/each}</div>
{/if}

<style>
  .legend {
    display: flex;
    flex: none;
    justify-content: center;
    gap: 8px;
    padding: 0 0 6px;
    color: var(--muted);
    font-size: 10.5px;
    white-space: nowrap;
  }
  .legend span::before {
    content: "";
    display: inline-block;
    width: 8px;
    height: 3px;
    margin-right: 3px;
    border-radius: 2px;
    background: var(--c);
    vertical-align: middle;
  }
  .you { --c: var(--tgt); }
  .expert { --c: var(--gold); }
  .joined { --c: #8a93a3; }
  .diff { --c: var(--diff); }
  /* An inner scroller, so the hover preview (the graph box's other child) stays put while this scrolls. */
  .scroller {
    flex: 1;
    min-height: 0;
    padding: 8px 0;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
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
    fill: var(--muted);
    font-size: 10.5px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .lane {
    fill: none;
    stroke: var(--c);
    stroke-width: 3;
    stroke-linecap: round;
  }
  .dot {
    fill: var(--c);
    stroke: var(--panel);
    stroke-width: 2;
  }
  .band {
    fill: var(--diff);
    opacity: 0.16;
  }
  .ring {
    fill: none;
    stroke: var(--c);
    stroke-width: 2;
    pointer-events: none;
  }
  .hit {
    fill: transparent;
    cursor: pointer;
  }
  .hit:focus-visible {
    outline: none;
    stroke: var(--gold);
    stroke-width: 2;
  }
  @media (pointer: coarse) {
    .hit {
      r: 22px;
    }
  }
  .tip {
    position: fixed;
    z-index: 200;
    max-width: 16rem;
    padding: 6px 9px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #000d;
    font-size: 12px;
    pointer-events: none;
    translate: -100% 0;
  }
</style>
