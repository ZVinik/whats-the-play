<script lang="ts">
  import { compare, endSummary, type Decision, type EndSide } from "../lib/compare";
  import type { Side } from "../lib/reveal";
  import { phaseStep, STEPS } from "../lib/text";
  import type { Walk } from "../lib/walk";

  // `onjump` is the Reveal's: a chip names its side and decision. `current` is the column the Reveal is at.
  let { walk, onjump, current }: { walk: Walk; onjump?: (side: Side, d: Decision | undefined) => void; current?: number } = $props();

  const puzzle = $derived(walk.puzzle);
  const result = $derived(compare(puzzle, walk.path));
  const ends = $derived(result.sameEnd ? null : { you: endSummary(puzzle, walk.path), expert: endSummary(puzzle, puzzle.expert_path) });

  const LABEL = {
    same: "Same",
    different: "Different",
    only_you: "Only you",
    only_expert: "Only the expert",
    noted: "Noted",
    ungraded: "Not graded",
  };
  const VERB: Record<string, string> = { land: "Play ", cast: "Cast ", activate: "Activate " };
  const said = (d: Decision) => {
    const what = d.outcome !== undefined ? d.outcome || "nothing happened" : [...d.shown, ...(d.guessed ?? [])].join(", ");
    return `${VERB[d.kind] ?? ""}${d.name}${what ? `: ${what}` : ""}`;
  };
  // The held-up row has no decision: it is about the end of the turn.
  const stepOf = (d?: Decision) => (d ? (STEPS[phaseStep(d.phase)]?.arena ?? d.phase) : "End of turn");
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

<section class="comparison">
  <header>
    <h2>Matched {result.matched} of {result.total}</h2>
    {#if result.sameEnd}<span class="pill same">Same final position{result.blocksReal ? "" : " (blocks simulated)"}</span>{/if}
    {#if walk.explored.has("blocks")}<p class="flag">You went back after seeing the blocks</p>{/if}
    {#if walk.explored.has("library")}<p class="flag">You went back after seeing cards from your library</p>{/if}
    {#if !result.blocksReal}
      <p class="sim">The opponent's blocks were simulated: your attack or board at blocks differed from the real game's</p>
    {/if}
  </header>

  <!-- One column per row on a subgrid, so the step, both chips, the result and the grading note line up across columns whatever a chip's text. -->
  <div class="decisions" role="group" aria-label="Decisions">
    <div class="labels"><span></span><span>You</span><span>Expert</span><span></span><span></span></div>
    {#each result.rows as row, i}
      <div class="col" class:current={i === current}>
        <span class="step">{stepOf(row.you ?? row.expert)}</span>
        {#each ["you", "expert"] as const as side}
          {@const d = row[side]}
          <button type="button" class="chip {side} {row.status}" title={row.note} disabled={!d} onclick={() => onjump?.(side, d)}>{d ? said(d) : "—"}</button>
        {/each}
        <span class="result {row.status}">{LABEL[row.status]}</span>
        <p class="why" class:held={!row.you && !row.expert} title={row.why}>{row.why}</p>
      </div>
    {/each}
  </div>

  {#if ends}
    <h3>Where the turn ended</h3>
    <table class="ends">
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
    <p class="sim">The expert's board shows a guess for where the +1/+1 counter went; the real game didn't record it.</p>
  {/if}

  <h3>The expert's held-up plays</h3>
  <p class="held">{puzzle.held_up?.length ? puzzle.held_up.join(", ") : puzzle.held_up ? "none" : "not graded"}</p>
</section>

<style>
  .comparison {
    margin-top: 14px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    margin-bottom: 12px;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  header p {
    flex-basis: 100%;
    margin: 0;
  }
  .flag {
    color: var(--diff);
    font-weight: 700;
  }
  .sim {
    color: var(--muted);
  }
  h3 {
    margin: 18px 0 6px;
    font-size: 14px;
    color: #e5cf9c;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    padding: 6px 10px;
    background: #11151b;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    text-align: left;
  }
  td,
  tbody th {
    padding: 8px 10px;
    border-top: 1px solid #242a33;
    vertical-align: top;
  }
  tbody th {
    background: none;
    color: var(--ink);
    font-size: 13px;
  }
  .decisions {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(11rem, 1fr);
    grid-template-columns: 3.5rem;
    grid-template-rows: auto auto auto auto auto;
    gap: 6px 8px;
    padding-bottom: 6px;
    overflow-x: auto;
  }
  .labels,
  .col {
    display: grid;
    grid-row: span 5;
    grid-template-rows: subgrid;
  }
  .labels {
    color: var(--muted);
    font-size: 12px;
    align-items: center;
  }
  .col {
    padding: 6px;
    border-radius: 10px;
    outline: 2px solid transparent;
  }
  .col.current {
    outline-color: var(--gold);
  }
  .step {
    color: #e5cf9c;
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }
  .col .chip {
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-left-width: 4px;
    border-radius: 8px;
    background: var(--raised);
    color: var(--ink);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .col .chip:disabled {
    color: var(--muted);
    border-style: dashed;
    cursor: default;
  }
  .chip.same {
    border-left-color: #3fa36b;
  }
  .chip.different {
    border-left-color: var(--diff);
  }
  .chip.only_you,
  .chip.only_expert {
    border-left-color: var(--miss);
  }
  .result {
    justify-self: start;
  }
  /* The grading reason under the column. A line break in it is real (Not Counted has a line of its own); three lines at most
     with the full text in the title, except the held-up row's, which is the only account of the held plays. */
  .why {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.35;
    white-space: pre-line;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .why.held {
    display: block;
    overflow: visible;
  }
  .result,
  .pill.same {
    display: inline-block;
    padding: 1px 9px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .same {
    background: #1d4a31;
    color: #8fe3b0;
  }
  .different {
    background: #4d3a12;
    color: #f2cd78;
  }
  .only_you,
  .only_expert {
    background: #4f1f1e;
    color: #f3a3a0;
  }
  .noted,
  .ungraded {
    background: #2a2f38;
    color: #b9c0cc;
  }
  .ends {
    max-width: 44rem;
  }
  .ends tbody th {
    width: 15rem;
    white-space: nowrap;
  }
  .ends .differs td {
    color: #f2cd78;
  }
  .held {
    margin: 0;
  }
</style>
