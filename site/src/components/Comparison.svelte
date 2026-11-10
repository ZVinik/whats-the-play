<script lang="ts">
  import { compare, endSummary, type Decision, type EndSide, type Row } from "../lib/compare";
  import { columns, rowSaid, saidText, type Side, type Timeline } from "../lib/reveal";
  import { phaseStep, slotOf, SLOT_TEXT, STEPS } from "../lib/text";
  import type { Walk } from "../lib/walk";

  // `t` is the Reveal's timeline: its rows and the chips' words (rowSaid) are the ones the graph's hover reads, so the two
  // can't disagree. `current` is the column the Reveal is at. The chips are plain text: moving through the Reveal is the graph's.
  let { walk, t, current }: { walk: Walk; t: Timeline; current?: number } = $props();

  const puzzle = $derived(walk.puzzle);
  const result = $derived(compare(puzzle, walk.path));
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

<section class="comparison">
  <header>
    <h2>Matched {result.matched} of {result.total}</h2>
    {#if result.sameEnd}<span class="pill same">Same final position{result.blocksReal ? "" : " (blocks simulated)"}</span>{/if}
    {#if walk.explored.has("blocks")}<p class="flag">You went back after seeing the blocks</p>{/if}
    {#if walk.explored.has("library")}<p class="flag">You went back after seeing cards from your library</p>{/if}
    {#if !result.blocksReal}
      <p class="sim">The opponent's blocks were simulated: your attack, the blocks or how combat ended differed from the real game's</p>
    {/if}
  </header>

  <!-- One column per row on a subgrid, so the step, both chips, the result and the grading note line up across columns whatever a chip's text. -->
  <div class="decisions" role="group" aria-label="Decisions">
    {#each cols as { row, sides }, i}
      {@const said = SIDES.map(([side]) => (sides.includes(side) ? rowSaid(t, side, row[side]!) : undefined))}
      {@const half = row.you && row.expert && sides.length === 1 ? sides[0] : undefined}
      <div class="col" class:current={i === current}>
        <span class="step">{stepOf(row[sides[0]])}</span>
        <!-- A Same row whose sides read alike is one chip across both chip rows; an alike pick or a different draw keeps two. -->
        {#if row.status === "same" && !half && said[0] && said[1] && saidText(said[0]) === saidText(said[1])}
          <div class="chip both {row.status}"><span class="who">Both</span><span class="src">{said[0].cause}</span>{said[0].lines.length ? `: ${said[0].lines.join("; ")}` : ""}</div>
        {:else}
          {#each SIDES as [side, label], k}
            <div class="chip {side} {row.status}" class:none={!said[k]}>
              <span class="who">{label}</span>{#if said[k]}<span class="src">{said[k].cause}</span>{said[k].lines.length ? `: ${said[k].lines.join("; ")}` : ""}{:else}—{/if}
            </div>
          {/each}
        {/if}
        <span class="result {row.status}">{LABEL[row.status]}</span>
        {#if half && early(row, half)}
          <p class="why">{whereElse(row, half)}</p>
        {:else}
          <p class="why" class:held={!row.you && !row.expert} title={row.why}>{row.why}</p>
        {/if}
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
    grid-template-rows: auto auto auto auto auto;
    gap: 6px 8px;
    padding-bottom: 6px;
    overflow-x: auto;
  }
  .col {
    display: grid;
    grid-row: span 5;
    grid-template-rows: subgrid;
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
    line-height: 1.4;
  }
  .col .chip.none {
    color: var(--muted);
    border-style: dashed;
  }
  /* The Both chip spans the You and Expert chip rows of the column's subgrid, so the pill and the reason still line up across columns. */
  .chip.both {
    grid-row: span 2;
  }
  .who {
    display: block;
    margin-bottom: 2px;
    color: var(--muted);
    font-size: 10.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .src {
    color: #c9d1db;
  }
  .chip.same,
  .chip.both {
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
