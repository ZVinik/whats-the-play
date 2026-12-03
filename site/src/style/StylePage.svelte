<script lang="ts">
  import Card from "../components/Card.svelte";
  import Sizing from "./Sizing.svelte";
  import tokenSource from "../tokens.css?raw";
  import { tokenLines, type TokenLine } from "../lib/tokens";
  import { card, info, node, puzzle, view } from "../test/fixture";

  // The reference for the design system, served only by the dev server (style.html is not a build input). Tokens are read
  // from tokens.css itself and the pieces are real elements with app.css's classes, so the page cannot drift from the CSS;
  // StylePage.test.ts fails when a token or a selector has no sample here.
  const groups: { title: string; tokens: TokenLine[] }[] = [];
  for (const t of tokenLines(tokenSource)) {
    if (groups.at(-1)?.title !== t.group) groups.push({ title: t.group, tokens: [] });
    groups.at(-1)!.tokens.push(t);
  }

  // Which CSS property a token's sample shows it through; colours and gradients are the default.
  const kindOf = (t: TokenLine) =>
    t.name.startsWith("--text-") || t.group === "Type scale" ? "text"
    : t.name.startsWith("--radius-") ? "radius"
    : t.name === "--font-ui" || t.name === "--display" ? "font"
    : t.name === "--card-max" ? "width"
    : t.group === "Board sizing" || t.group === "Spacing" ? "size"
    : /^\d+px \d+px/.test(t.value) ? "shadow"
    : "fill";

  // A real Scryfall image (the fixture's URL is fake and would show a broken frame), set on this sample only.
  const BEAR = "https://cards.scryfall.io/%s/front/5/0/50202288-f433-4b56-8f60-349bda7b4f6b.jpg?1785323294";
  const p = puzzle([node(0, "end", view())], {
    cards: { Bear: { ...info("Bear"), faces: [BEAR.replace("%s", "normal")], large: [BEAR.replace("%s", "large")] } },
  });
  // The fixture's URL never loads, so this card stays on its loading frame.
  const waiting = puzzle([node(0, "end", view())], { cards: { Bear: info("Bear") } });
  const states: [string, Record<string, unknown>][] = [
    ["rest", {}],
    ["playable", { playable: true }],
    ["selected", { selected: true }],
    ["tgt", { tgt: true }],
    ["dim", { dim: true }],
    ["bad", { bad: "Not enough mana" }],
    ["gold", { gold: 1, count: 3 }],
    ["chosen, count", { chosen: 2, count: 3 }],
    ["compact", { compact: true, inPlay: true }],
    ["loading", { puzzle: waiting }],
  ];
  const statuses = ["same", "different", "only_you", "only_expert"];
</script>

<main>
  <h1 class="h-display page">Style page</h1>
  <p class="text-note">Dev only. Every token and piece below is read from tokens.css and app.css. Back to <a href="/">the puzzle list</a>.</p>

  <section>
    <h2 class="h-display list">Tokens</h2>
    {#each groups as g}
      <h3 class="h-section">{g.title}</h3>
      {#if g.title === "Base palette"}
        <ul class="palette-row">
          {#each g.tokens as t}
            <li><span class="sample swatch" style:background={`var(${t.name})`}></span><code class="token-name">{t.name}</code><span class="text-note fine">{t.note}</span></li>
          {/each}
        </ul>
      {:else}
        <ul class="tokens">
          {#each g.tokens as t}
            {@const kind = kindOf(t)}
            <li>
              {#if kind === "width"}
                <figure class="max-sample"><div class="frame" style:--w="var(--card-max)"><Card puzzle={p} card={card(1, "Bear")} /></div><figcaption class="text-note fine">{t.name}: {t.value}</figcaption></figure>
              {:else if kind === "size"}
                {#if !/(rem|px)$/.test(t.value)}<span class="text-note fine">{t.value}</span>{:else}<span class="size" style:width={`var(${t.name})`}></span>{/if}
              {:else}
              <span class="sample" class:swatch={kind !== "text" && kind !== "font"}
                style:background={kind === "fill" ? `var(${t.name})` : null}
                style:border-radius={kind === "radius" ? `var(${t.name})` : null}
                style:box-shadow={kind === "shadow" ? `var(${t.name})` : null}
                style:font-size={kind === "text" ? `var(${t.name})` : null}
                style:font-family={kind === "font" ? `var(${t.name})` : null}>{kind === "text" || kind === "font" ? "Aa" : ""}</span>
              {/if}
              <code class="token-name">{t.name}</code>
              <span class="text-note fine">{t.note}</span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if g.title === "Board sizing"}
        <p class="text-note fine">The first puzzle on the list at the five check sizes, with the card widths fit.mjs would measure. Change a token above and the frames follow. Works under npm run dev only.</p>
        <Sizing />
      {/if}
    {/each}
  </section>

  <section>
    <h2 class="h-display list">Pieces</h2>
    <p class="text-note fine">Tab or hover to see the focus ring and hover fills: they are live, not copied.</p>

    <h3 class="h-section">Buttons (.btn)</h3>
    <div class="row">
      <button class="btn">Rest</button><button class="btn" disabled>Disabled</button>
      <button class="btn small">small</button><button class="btn small" disabled>small disabled</button>
      <button class="btn quiet">quiet</button><button class="btn quiet" disabled>quiet disabled</button>
      <button class="btn alt">alt</button><button class="btn alt" disabled>alt disabled</button>
    </div>

    <h3 class="h-section">Secondary group (.btn-group)</h3>
    <div class="row">
      <div class="btn-group"><button class="btn">Reset</button><button class="btn" disabled>Skip</button><select class="btn" aria-label="Speed"><option>Normal</option></select></div>
    </div>

    <h3 class="h-section">Crumb (.crumb)</h3>
    <div class="row"><span class="crumb">TST-001 · Turn 5, your turn</span></div>

    <h3 class="h-section">Pills and verdicts (.pill, .verdict)</h3>
    <div class="row">
      <span class="pill">pill</span><span class="pill outline">outline</span>
      {#each statuses as s}<span class="verdict {s}">{s}</span>{/each}
      <span class="verdict noted">noted</span><span class="verdict ungraded">ungraded</span>
    </div>

    <h3 class="h-section">Chips (.chip)</h3>
    <div class="row">
      <div class="chip none"><span class="eyebrow">none</span>No play</div>
      {#each statuses as s}<div class="chip {s}"><span class="eyebrow">{s}</span>Cast a spell</div>{/each}
    </div>

    <h3 class="h-section">Popover (.popover, .popover-item)</h3>
    <div class="popover narrow">
      <button class="btn small">header</button>
      <button class="popover-item">Item</button><button class="popover-item" disabled>Disabled item</button>
      <button class="popover-item dim">dim item</button>
    </div>

    <h3 class="h-section">Panel (.panel)</h3>
    <div class="row">
      <div class="panel pad">panel</div><div class="panel snug pad">panel snug</div>
      <div class="tooltip">tooltip</div>
    </div>

    <h3 class="h-section">Tile (.tile)</h3>
    <a class="tile narrow" href="/">tile</a>

    <h3 class="h-section">Text and headings</h3>
    <p class="text-note">text-note</p>
    <p class="text-note warn">warn</p><p class="text-note alert">alert</p><p class="text-note fine">fine</p>
    <p class="text-note caption">caption</p><p class="text-note legal">legal</p>
    <p class="text-note one-line narrow">one-line: cut with an ellipsis when the text is longer than its room</p>
    <p class="h-display page"><a href="/">h-display page</a></p>
    <p class="h-display list">h-display list</p><p class="h-display board">h-display board</p><p class="h-display board soft">h-display soft</p>
    <p class="h-section">h-section</p><p class="h-section small">h-section small</p><p class="h-section score">h-section score</p>
    <span class="eyebrow">eyebrow</span>

    <h3 class="h-section">Table (.data-table)</h3>
    <table class="data-table">
      <thead><tr><th></th><th>You</th><th>Expert</th></tr></thead>
      <tbody>
        <tr><th>Life</th><td>20</td><td>20</td></tr>
        <tr class="differs"><th>Cards in hand</th><td>3</td><td>2</td></tr>
      </tbody>
    </table>

  </section>

  <section>
    <h2 class="h-display list">Pieces on the board</h2>
    <p class="text-note fine">The same pieces inside the table, where the board's own roles replace the page's, and the pieces that live only there: the primary action, the pile buttons, the hint and the turn steps.</p>
    <div class="table board-sample">
      <div class="row">
        <button class="btn">Rest</button><button class="btn" disabled>Disabled</button>
        <button class="btn quiet">quiet</button><button class="btn quiet" disabled>quiet disabled</button>
        <button class="btn alt">alt</button><button class="btn alt" disabled>alt disabled</button>
        <button class="btn count">Library<br />30</button><button class="btn count diff">Library<br />29</button><button class="btn count" disabled>Disabled<br />0</button>
      </div>
      <div class="row">
        <button class="btn-go">Go</button><button class="btn-go" disabled>Disabled</button>
        <button class="btn-go attack">Attack</button><button class="btn-go attack" disabled>Disabled</button>
      </div>
      <div class="row">
        <span class="pill">pill</span><span class="pill mana">Mana: G G</span><span class="hint-pill">hint-pill</span>
        <p class="text-note">text-note</p>
      </div>
      <div class="popover narrow">
        <button class="popover-item">Item</button><button class="popover-item dim">dim item</button>
      </div>
      <ol class="ladder row">
        <li class="done"><span>Main</span></li><li class="now"><span>Combat</span></li><li><span>End</span></li>
      </ol>
    </div>
  </section>

  <section>
    <h2 class="h-display list">Card</h2>
    <p class="text-note fine">Each state of Card.svelte. The sample is a real card image from Scryfall, so it needs a network connection.</p>
    <div class="row">
      {#each states as [label, props]}
        <figure class="card-sample">
          <div class="frame"><Card puzzle={p} card={card(1, "Bear")} {...props} /></div>
          <figcaption class="text-note fine">{label}</figcaption>
        </figure>
      {/each}
    </div>
  </section>

</main>

<style>
  main { max-width: 64rem; margin: 0 auto; padding: var(--space-4); }
  section { margin-bottom: var(--space-6); }
  .row { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: center; padding: 0; list-style: none; }
  .tokens { display: grid; grid-template-columns: auto auto 1fr; gap: var(--space-2) var(--space-3); align-items: center; padding: 0; list-style: none; }
  .tokens li { display: contents; }
  .palette-row { display: flex; flex-wrap: wrap; gap: var(--space-3); padding: 0; list-style: none; }
  .palette-row li { display: flex; flex-direction: column; gap: var(--space-1); width: 9rem; }
  .sample { min-width: 2.5rem; }
  .swatch { display: inline-block; width: 2.5rem; height: 1.5rem; border: 1px solid var(--line-strong); }
  .narrow { width: 12rem; }
  .board-sample { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-4); border-radius: var(--radius-xl); background: var(--board-felt); color: var(--board-text); }
  .pad { padding: var(--space-4); }
  .card-sample { width: 9rem; margin: 0; }
  .frame { position: relative; height: 12.5rem; }
  .size { display: block; height: 0.75rem; border: 1px solid var(--muted); box-sizing: border-box; }
  .one-line.narrow { max-width: 16rem; }
  .max-sample { margin: 0; }
  .max-sample .frame { width: var(--card-max); height: calc(var(--card-max) * 680 / 488); }
</style>
