<script lang="ts">
  import { onMount } from "svelte";
  import { size } from "../lib/tokens";

  // The real play screen at each window size the sizing work is judged at (same list as scripts/visual/baseline.mjs),
  // with the card widths fit.mjs would report. Same-origin iframes are readable on the dev server only: `vite preview`
  // and the deployed site send frame-ancestors 'none', and the style page never ships.
  const SIZES = [[2000, 1064], [1600, 1000], [1280, 720], [1000, 900], [2560, 1440]];
  // The panel's gap is --space-4 (the CSS below), read from tokens.css so the frames' scale matches it.
  const GAP = size("--space-4").n;

  let id = $state<string | null>(null);
  let failed = $state(false);
  let panel = $state(0);
  let captions = $state(SIZES.map(([w, h]) => `${w}×${h} · loading`));
  const timers = new Set<ReturnType<typeof setTimeout>>();

  // fit.mjs's selectors and measure: the first battlefield card's width, and your hand's. The layout width, because a
  // tapped card turns by CSS `rotate` and its bounding box would be its height; `.face` is the card's own box.
  const width = (doc: Document, selector: string) => {
    const el = doc.querySelector<HTMLElement>(selector);
    return el ? `${el.offsetWidth}px` : "none";
  };
  const measure = (i: number, frame: HTMLIFrameElement) => {
    const [w, h] = SIZES[i];
    try {
      const doc = frame.contentDocument;
      captions[i] = doc?.querySelector(".arena .table")
        ? `${w}×${h} · battlefield ${width(doc, ".side .face")} · hand ${width(doc, '[data-zone="expert-hand"] .face')}`
        : `${w}×${h} · couldn't measure`;
    } catch {
      captions[i] = `${w}×${h} · couldn't measure`;
    }
  };
  // The board settles after its first frame and its own fetch, so the first reading can be early.
  const loaded = (i: number, frame: HTMLIFrameElement) => {
    measure(i, frame);
    timers.add(setTimeout(() => measure(i, frame), 2000));
  };

  onMount(() => {
    fetch("/puzzles/index.json")
      .then((r) => r.json())
      .then((list: { id: string }[]) => (id = list[0].id))
      .catch(() => (failed = true));
    return () => timers.forEach(clearTimeout);
  });

  const scale = (w: number) => ((panel || 1000) / 4 - GAP) / w;
</script>

<div class="sizing" bind:clientWidth={panel}>
  {#if failed}
    <p class="text-note alert sizing-error">Couldn't load the puzzle list</p>
  {:else if id}
    {#each SIZES as [w, h], i}
      {@const s = scale(w)}
      <figure>
        <div class="box" style:width="{w * s}px" style:height="{h * s}px">
          <iframe title="Play screen at {w}×{h}" src="/#/p/{id}" width={w} height={h} style:scale={s} onload={(e) => loaded(i, e.currentTarget as HTMLIFrameElement)}></iframe>
        </div>
        <figcaption class="text-note fine">{captions[i]}</figcaption>
      </figure>
    {/each}
  {/if}
</div>

<style>
  .sizing { display: flex; gap: var(--space-4); align-items: flex-start; }
  figure { margin: 0; }
  /* A scaled iframe still takes its full w×h of layout, so the box holds the scaled size. */
  .box { overflow: hidden; border: 1px solid var(--line-strong); }
  iframe { display: block; border: 0; transform-origin: 0 0; }
</style>
