<script lang="ts">
  import { compare, endSummary, type Decision, type EndSide } from "../lib/compare";
  import { describe, phaseStep, STEPS } from "../lib/text";
  import { nodesOf, type Walk } from "../lib/walk";

  let { walk }: { walk: Walk } = $props();

  const puzzle = $derived(walk.puzzle);
  const result = $derived(compare(puzzle, walk.path));
  const line = $derived.by(() => {
    const nodes = nodesOf(puzzle, puzzle.expert_path);
    return puzzle.expert_path.map((index, i) => ({
      text: describe(nodes[i].options.find((o) => o.index === index)!, nodes[i], puzzle),
      // `uncompared` holds positions in expert_path, the steps the real game never showed.
      simulated: puzzle.uncompared.includes(i),
    }));
  });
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

  <table>
    <thead><tr><th>Step</th><th>You</th><th>Expert</th><th>Result</th><th>Note</th></tr></thead>
    <tbody>
      {#each result.rows as row}
        <tr>
          <td class="step">{stepOf(row.you ?? row.expert)}</td>
          <td>{row.you ? said(row.you) : "—"}</td>
          <td>{row.expert ? said(row.expert) : "—"}</td>
          <td><span class="result {row.status}">{LABEL[row.status]}</span></td>
          <td class="note">{row.note}</td>
        </tr>
      {/each}
    </tbody>
  </table>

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

  <div class="expert">
    <div>
      <h3>The expert's line</h3>
      <ol>
        {#each line as step}
          <li>{step.text}{#if step.simulated}<span class="tag">simulated: unknown in the real game</span>{/if}</li>
        {/each}
      </ol>
    </div>
    <div>
      <h3>The expert's held-up plays</h3>
      <p>{puzzle.held_up?.length ? puzzle.held_up.join(", ") : puzzle.held_up ? "none" : "not graded"}</p>
    </div>
  </div>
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
  .step {
    color: #e5cf9c;
    font-weight: 700;
    white-space: nowrap;
  }
  .note {
    color: #aeb6c4;
    white-space: pre-line;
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
  .expert {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 24px;
  }
  .expert ol {
    margin: 0;
    padding-left: 1.3rem;
  }
  .expert p {
    margin: 0;
  }
  .tag {
    margin-left: 8px;
    color: var(--muted);
    font-size: 12px;
  }
</style>
