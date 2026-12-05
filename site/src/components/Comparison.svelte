<script lang="ts">
  import { endSummary, type compare, type EndSide, type Row } from "../lib/compare";
  import type { Decision } from "../lib/decisions";
  import { columns, rowSaid, saidText, type Side, type Timeline } from "../lib/reveal";
  import { phaseStep, slotOf, SLOT_TEXT, STEPS } from "../lib/text";
  import type { Walk } from "../lib/walk";

  // `t` is the Reveal's timeline: its rows and the chips' words (rowSaid) are the ones the graph's hover reads, so the two
  // can't disagree. The chips are plain text: moving through the Reveal is the graph's.
  let { walk, t, result }: { walk: Walk; t: Timeline; result: ReturnType<typeof compare> } = $props();

  const puzzle = $derived(walk.puzzle);
  const cols = $derived(columns(t));
  const ends = $derived(result.sameEnd ? null : { you: endSummary(puzzle, walk.path), expert: endSummary(puzzle, puzzle.expert_path) });

  const LABEL = {
    same: "Same",
    different: "Different",
    only_you: "Only you",
    only_expert: "Only the expert",
    noted: "Noted",
    ungraded: "Not graded",
  };
  const SIDES: [Side, string][] = [["you", "You"], ["expert", "Expert"]];
  // The held-up row has no decision: it is about the end of the turn.
  const stepOf = (d?: Decision) => (d ? (STEPS[phaseStep(d.phase)]?.arena ?? d.phase) : "End of turn");
  // The earlier half of a moved play says where the other side made it, in compare's timing-note wording; the later half has
  // the grading reason. It is the only link between the halves.
  const VERB: Record<string, string> = { cast: "cast it in", activate: "activated it in", land: "played it in", attack: "attacked in" };
  const whereElse = (row: Row, side: Side) => {
    const [other, d] = side === "you" ? (["expert", row.expert!] as const) : (["you", row.you!] as const);
    return `${other === "you" ? "You" : "The expert"} ${VERB[d.kind] ?? "made this choice in"} ${SLOT_TEXT[slotOf(d.phase) ?? ""] ?? d.phase}`;
  };
  // A moved half is earlier when its phase comes first (a phase the table lacks is last, as columns sorts it).
  const early = (row: Row, side: Side) => {
    const k = (d: Decision) => (phaseStep(d.phase) < 0 ? Infinity : phaseStep(d.phase));
    return k(row[side]!) < k(row[side === "you" ? "expert" : "you"]!);
  };
  const list = (xs: string[]) => (xs.length ? xs.join(", ") : "none");
  const END_ROWS: [string, (s: { expert: EndSide; opponent: EndSide }) => string][] = [
    ["Your life", (s) => String(s.expert.life)],
    ["Opponent's life", (s) => String(s.opponent.life)],
    ["Your creatures that died", (s) => list(s.expert.died)],
    ["Opponent's creatures that died", (s) => list(s.opponent.died)],
    ["Cards in your hand", (s) => `${s.expert.hand.length} (${list(s.expert.hand)})`],
    ["Your untapped lands", (s) => list(s.expert.untapped)],
  ];
</script>

<section class="comparison panel">
  {#if walk.explored.has("blocks") || walk.explored.has("library") || !result.blocksReal}
  <header>
    {#if walk.explored.has("blocks")}<p class="flag text-note warn">You went back after seeing the blocks</p>{/if}
    {#if walk.explored.has("library")}<p class="flag text-note warn">You went back after seeing cards from your library</p>{/if}
    {#if !result.blocksReal}
      <p class="sim text-note">The opponent's blocks were simulated: your attack, the blocks or how combat ended differed from the real game's</p>
    {/if}
  </header>
  {/if}

  <h3 class="h-section">Decisions</h3>
  <!-- One row per decision in turn order, so the eye reads across a play and down the turn; a moved play is two rows, its verdict on the later one. -->
  <table class="decisions data-table">
    <thead><tr><th>Step</th><th>You</th><th>Expert</th><th>Result</th></tr></thead>
    <tbody>
      {#each cols as { row, sides }}
        {@const said = SIDES.map(([side]) => (sides.includes(side) ? rowSaid(t, side, row[side]!) : undefined))}
        {@const half = row.you && row.expert && sides.length === 1 ? sides[0] : undefined}
        {@const earlier = half && early(row, half)}
        <!-- Both sides held nothing up: that row has no decisions and adds no point, and "The expert's held-up plays: none" below says so. -->
        {#if row.you || row.expert || row.status !== "same" || row.counted}
        <tr class={row.status}>
          <th scope="row" class="step">{stepOf(row[sides[0]])}</th>
          <!-- A Same row whose sides read alike is one chip across both columns; an alike pick or a different draw keeps two. -->
          {#if row.status === "same" && !half && said[0] && said[1] && saidText(said[0]) === saidText(said[1])}
            <td class="both" colspan="2"><div class="chip both {row.status}"><span class="who eyebrow">Both</span><span class="src">{said[0].cause}</span>{said[0].lines.length ? `: ${said[0].lines.join("; ")}` : ""}</div></td>
          {:else}
            {#each SIDES as [side, label], k}
              <td class={side}>
                <div class="chip {side} {row.status}" class:none={!said[k]}>
                  <span class="who eyebrow">{label}</span>{#if said[k]}<span class="src">{said[k].cause}</span>{said[k].lines.length ? `: ${said[k].lines.join("; ")}` : ""}{:else}—{/if}
                </div>
              </td>
            {/each}
          {/if}
          <td class="result-cell">
            {#if !earlier}
              <!-- Only a row that counts (or is ungraded, a word of its own) carries its status; the rest say they aren't counted, so the labelled rows add up to the score. -->
              {#if row.counted || row.status === "ungraded"}
                <span class="result verdict {row.status}">{LABEL[row.status]}</span>
              {:else}
                <span class="result verdict ungraded">Not counted</span>
              {/if}
            {/if}
            {#if earlier}
              <p class="why text-note fine">{whereElse(row, half!)}</p>
            {:else}
              <p class="why text-note fine">{row.why}</p>
            {/if}
          </td>
        </tr>
        {/if}
      {/each}
    </tbody>
  </table>

  {#if ends}
    <h3 class="h-section">Where the turn ended</h3>
    <table class="ends data-table">
      <thead><tr><th></th><th>You</th><th>Expert</th></tr></thead>
      <tbody>
        {#each END_ROWS as [label, value]}
          {@const [you, expert] = [value(ends.you), value(ends.expert)]}
          <tr class:differs={you !== expert}><th scope="row">{label}</th><td>{you}</td><td>{expert}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
  {#if puzzle.guessed?.includes("counter_target")}
    <p class="sim text-note">The expert's board shows a guess for where the +1/+1 counter went; the real game didn't record it.</p>
  {/if}

  <h3 class="h-section">The expert's held-up plays</h3>
  <p class="held">{puzzle.held_up?.length ? puzzle.held_up.join(", ") : puzzle.held_up ? "none" : "not graded"}</p>
</section>

<style>
  .comparison {
    margin-top: var(--space-4);
    padding: var(--space-4) var(--space-4);
  }
  header {
    display: grid;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }
  header p {
    margin: 0;
  }
  h3 {
    margin: var(--space-4) 0 var(--space-2);
  }
  .comparison > :first-child {
    margin-top: 0;
  }
  /* Layout rules: "Decisions read as rows." Under table-layout: fixed only Step (a fixed 7rem, enough for most phase names) and
     Result (30%, room for its reason) are sized; You and Expert split what is left equally, so the widths can never sum past
     100%. Text wraps in its cell, so nothing is clamped or scrolled sideways. */
  .decisions {
    table-layout: fixed;
  }
  .decisions th,
  .decisions td {
    overflow-wrap: anywhere;
  }
  .decisions th:first-child {
    width: 7rem;
  }
  .decisions th:last-child {
    width: 30%;
  }
  .src {
    color: var(--ink-soft);
  }
  .result {
    display: block;
    width: fit-content;
  }
  /* The grading reason under the label. A line break in it is real (Not Counted has a line of its own). */
  .why {
    margin: 0;
    white-space: pre-line;
  }
  .result + .why {
    margin-top: var(--space-1);
  }
  .ends {
    max-width: 44rem;
  }
  .ends tbody th {
    width: 15rem;
    white-space: nowrap;
  }
  .held {
    margin: 0;
  }
</style>
