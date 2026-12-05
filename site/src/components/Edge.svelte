<script lang="ts">
  import type { Snippet } from "svelte";
  import { BACKS, EDGE } from "../lib/fit";
  import { poolSymbol } from "../lib/mana";
  import type { Puzzle, View, ViewCard } from "../lib/puzzle";
  import { find, phaseStep, STEPS, type Seat } from "../lib/text";
  import type { Extra } from "./Lands.svelte";

  // One side's emblem column, drawn by Lands at the centre of its back row. Board owns the choices and the mana pool, so
  // it says whether the emblem is a target (`target`), picked (`chosen`) or dimmed (`dim`), and what a click does
  // (`onchoose`); it draws the cards (`card`) and sets the column's height from `fit` (`height`, in card widths).
  type Props = {
    seat: Seat;
    view: View;
    puzzle: Puzzle;
    height: number;
    pool: number[];
    note: string;
    target: boolean;
    chosen: boolean;
    dim: boolean;
    onchoose: () => void;
    card: Snippet<[Seat, ViewCard, Extra?]>;
  };
  let { seat, view, puzzle, height, pool, note, target, chosen, dim, onchoose, card }: Props = $props();

  const step = $derived(phaseStep(view.phase));
  const dropText = (n: number) => (n ? `${n} land${n > 1 ? "s" : ""} played` : "No land played");
  const me = $derived(view[seat]);
  const facts = $derived([`${me.hand.length} in hand`, ...(seat === view.active ? [dropText(me.lands_played)] : [])]);
</script>

{#snippet emblem(seat: Seat)}
  {@const p = view[seat]}
  {@const label = `${seat === "expert" ? "Your" : "The opponent's"} life: ${p.life}`}
  {#if target}
    <button type="button" class="life tgt" class:selected={chosen} aria-label={label} onclick={onchoose}>
      <span class="disc"></span><span class="num">{p.life}</span>
    </button>
  {:else}
    <div class="life" class:dim role="img" aria-label={label}><span class="disc"></span><span class="num">{p.life}</span></div>
  {/if}
{/snippet}

{#snippet pills(seat: Seat)}
  {@const p = view[seat]}
  {#if p.pool.length}<span class="pill mana">Mana: {p.pool.join(" ")}</span>{/if}
  {#each p.command as effect (effect.id)}
    {@const text = effect.text.filter(Boolean).join(" ")}
    <span class="pill" title={text}>{text}</span>
  {/each}
{/snippet}

<!-- The life emblem's column at the centre of each side's edge, in the back row between the lands and the other
     permanents. The column's size is fixed by `fit` (--edge, --edge-h) and each slot in it has a fixed size, so nothing
     that comes or goes here moves a card. The opponent's hand hangs from the table's top edge behind their emblem, as in
     Arena; it is inert (hit-tested as pointer-events: none), so it never takes a click meant for the emblem. Your facts,
     ladder and pool slot sit in the band below your back row's cards, beside your emblem. -->
<div class="edge" style:--edge={EDGE} style:--edge-h={height} style:--backs={BACKS}>
  {#if seat === "opponent"}
    <div class="backs" data-zone="opponent-hand" inert style:--count={me.hand.length}>
      {#each me.hand as c, i (c.id)}
        <div class="fan" style:--o={i - (me.hand.length - 1) / 2}>{@render card(seat, c, { hand: true })}</div>
      {/each}
    </div>
    {@render emblem(seat)}
    <div class="facts">{#each facts as f}<span class="who">{f}</span>{/each}</div>
    {@render pills(seat)}
  {:else}
    {@render pills(seat)}
    {@render emblem(seat)}
    <div class="status">
      <div class="facts">{#each facts as f}<span class="who">{f}</span>{/each}</div>
      <ol class="phases ladder" aria-label="Steps of the turn">
        {#each STEPS as s, i}<li class:now={i === step} class:done={i < step} title={s.bar}><span>{s.bar}</span></li>{/each}
      </ol>
    </div>
    <!-- One slot for both: the notice explains lands that came untapped, so tapping one again retires it. -->
    <div class="slot">
      <div class="pool" aria-label="Mana pool">{#each pool as id}<span>{poolSymbol(puzzle, find(view, id)!.card)}</span>{/each}</div>
      <span class="note text-note alert">{pool.length ? "" : note}</span>
    </div>
  {/if}
</div>

<style>
  /* The emblem's column: fixed in card widths by `fit`, with everything in it in em of a font 0.12 card widths tall,
     so its contents scale with the cards and always fit the space `fit` counted. Each slot has a fixed size. */
  .edge {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3em;
    width: calc(var(--w) * var(--edge));
    height: calc(var(--w) * var(--edge-h));
    font-size: calc(var(--w) * 0.12);
    line-height: 1.2;
    text-align: center;
  }
  /* Your emblem at the column's bottom, so its badge rests on the hand row's top edge; pills above it. */
  :global(.expert) .edge {
    justify-content: flex-end;
  }
  .facts {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    height: 2.4em;
  }
  /* The band under your back row's cards (BAND in lib/fit.ts, 2.5em): the facts and ladder end 0.6em left of the emblem
     (8.4em across) and the pool slot starts 0.6em right of it, out of the column's flow and fixed in size, so the pool
     or the notice appearing moves nothing. BAND_W in lib/fit.ts is twice the left group's reach. */
  .status,
  .slot {
    position: absolute;
    bottom: 0;
    height: 2.5em;
  }
  .status {
    right: calc(50% + 4.8em);
    display: flex;
    align-items: flex-end;
    gap: 0.8em;
  }
  .status .facts {
    align-items: flex-end;
    width: 8em;
  }
  .who {
    color: var(--board-who);
    font-size: 0.95em;
    white-space: nowrap;
  }
  .mana {
    color: var(--board-mana);
  }
  .edge .pill {
    display: -webkit-box;
    flex: none;
    max-width: 100%;
    padding: 0.15em 0.5em;
    border-radius: 0.8em;
    font-size: 0.85em;
    white-space: normal;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  /* A hovered hand card lifts over the slot and the emblem, as in Arena, so its name and cost stay readable. */
  .slot {
    left: calc(50% + 4.8em);
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    width: 9em;
    text-align: left;
  }
  .pool {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5em;
    color: var(--board-mana);
    font-weight: 700;
  }
  /* The opponent's hand: a fan of backs 0.7 card widths wide hanging from the table's top edge, only their lower
     BACKS showing. Within the column's width, overlapping as they must, so the fan never covers a land's name. It
     tilts and drops the other way from your hand's fan, since it hangs from the top. */
  .backs {
    --w: calc(var(--wfield) * 0.7);
    flex: none;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    width: 100%;
    height: calc(var(--wfield) * var(--backs));
    overflow: clip;
  }
  /* Hand.svelte's .fan base also gives the backs their transition; its tilt and drop are overridden here, the other way. */
  .backs .fan {
    rotate: calc(var(--o) * -2deg);
    translate: 0 calc(var(--o) * var(--o) * -1px);
    transition: translate 0.2s;
  }
  .backs .fan + .fan {
    margin-left: min(0.25em, calc((100% - var(--count) * var(--w)) / (var(--count) - 1)));
  }

  /* A round emblem in a gold rim, CSS only, with the life total on a dark badge across its lower edge. Its font is
     1.5 of the column's, so it is 8.4em of the column (about 1 card width) across. */
  .life {
    --seat: var(--board-seat-you);
    position: relative;
    flex: none;
    width: 5.6em;
    height: 5.4em;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-size: 1.5em;
  }
  /* Pulled up over the backs (OPP_EDGE in lib/fit.ts counts the overlap) and painted above them. */
  :global(.opponent) .life {
    --seat: var(--board-seat-opp);
    z-index: 1;
    margin-top: -2em;
  }
  button.life {
    cursor: pointer;
  }
  .disc {
    position: absolute;
    left: 50%;
    top: 0;
    width: 4.6em;
    height: 4.6em;
    translate: -50% 0;
    border-radius: 50%;
    background:
      radial-gradient(circle at 50% 36%, var(--board-disc-shine) 0, transparent 34%),
      repeating-conic-gradient(var(--board-disc-rays) 0 6deg, transparent 6deg 12deg),
      radial-gradient(circle at 50% 50%, var(--seat) 0%, var(--board-disc-edge) 74%);
    box-shadow:
      0 0 0 2px var(--board-emblem-dark),
      0 0 0 4px var(--board-highlight),
      0 0 0 5px var(--board-emblem-halo),
      inset 0 0 0 5px var(--board-well),
      inset 0 0 0 6px color-mix(in srgb, var(--board-highlight) 33.33%, transparent),
      0 8px 20px var(--shadow);
    transition: box-shadow 0.2s, filter 0.2s;
  }
  .num {
    position: absolute;
    left: 50%;
    bottom: 0;
    min-width: 1.85em;
    padding: 0.03em 0.4em 0;
    translate: -50% 0;
    border: 0.06em solid var(--board-badge-rim);
    border-radius: 99px;
    background: var(--board-badge-fill);
    box-shadow: 0 3px 10px var(--shadow);
    color: var(--board-badge-ink);
    font: 700 2em/1.15 var(--display);
    text-align: center;
  }
  .life.tgt .disc {
    box-shadow: 0 0 0 2px var(--board-tgt-dark), 0 0 0 4px var(--glow), 0 0 26px 4px var(--glow), inset 0 0 0 5px var(--board-well);
  }
  .life.selected .disc {
    box-shadow: 0 0 0 2px var(--board-atk-dark), 0 0 0 4px var(--atk), 0 0 26px 4px var(--atk), inset 0 0 0 5px var(--board-well);
  }
  .life.dim {
    filter: brightness(0.5);
  }

  /* The steps of the turn as a small ladder by your emblem: a diamond each, the current one lit and named above. */
  .phases {
    position: relative;
    flex: none;
    display: flex;
    align-items: flex-end;
    gap: 0.35em;
    height: 2.1em;
    margin: 0;
    padding: 0 0 0.1em;
    list-style: none;
  }
  .phases li::before {
    content: "";
    display: block;
    width: 0.5em;
    height: 0.5em;
    rotate: 45deg;
  }
  .phases li span {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .phases .now span {
    top: 0;
    left: 50%;
    width: auto;
    height: auto;
    translate: -50% 0;
    clip-path: none;
    padding: 0.05em 0.7em 0;
    white-space: nowrap;
  }
</style>
