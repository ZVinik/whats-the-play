<script lang="ts">
  import type { Snippet } from "svelte";
  import { blocksStep, decisions, realBlocks } from "../lib/compare";
  import { events } from "../lib/events";
  import { attackOption, autoOption, boardChoice, cardOptions, castOptions, choiceOptions, imageFor, otherOptions, passOption, selectable } from "../lib/interact";
  import { autoPay, payable, payPreview, poolSymbol, spends, tappable } from "../lib/mana";
  import type { Option, ViewCard, ViewPlayer } from "../lib/puzzle";
  import { cardName, cardText, describe, find, firingText, isCreature, phaseStep, prompt, SEATS, STEPS, type Seat } from "../lib/text";
  import { choose, chooseAuto, current, nodesOf, type Walk } from "../lib/walk";
  import Card from "./Card.svelte";
  import ChoicePanel from "./ChoicePanel.svelte";
  import Controls from "./Controls.svelte";

  // `children` is the page title: App passes it in so the top bar is one row, with the controls inside the
  // fieldset that Lock in disables.
  let { walk = $bindable(), onlock, children }: { walk: Walk; onlock: () => void; children?: Snippet } = $props();

  const SIMULATED = "Blocks simulated by Forge's AI: the real opponent never faced this board";

  const puzzle = $derived(walk.puzzle);
  const node = $derived(current(walk));
  const view = $derived(node.state);
  const nodes = $derived(nodesOf(puzzle, walk.path));
  // Combat lines can't carry the label (a no-blocks declaration adds none), so it is a line of its own after the step
  // into blocks, computed once per path.
  const simulated = $derived.by(() => {
    const attack = decisions(puzzle, walk.path).find((d) => d.kind === "attack");
    return attack && realBlocks(puzzle, walk.path) === false ? blocksStep(nodes, attack) : -1;
  });
  const log = $derived(
    nodes.slice(1).flatMap((n, i) => [
      ...events(nodes[i].state, n.state),
      ...(i === simulated ? [SIMULATED] : []),
      // Option indices skip numbers (see walk.ts), so the step is found by `index`.
      ...(nodes[i].options.find((o) => o.index === walk.path[i])?.fired ?? []).map(firingText),
    ]),
  );

  // A selection or menu belongs to the node it was made on, so each is stored with the path it was made at and
  // reads as empty once the walk has moved. An effect that cleared them would race a click made right after mount.
  type Menu = { options: Option[]; x: number; y: number; above: boolean; tap?: number }; // `tap`: a card that also taps for mana
  type Picked = number | string; // a card ID, or "expert" / "opponent" for a life circle
  let picked = $state({ at: "", ids: [] as Picked[], menu: null as Menu | null });
  const here = $derived(walk.path.join());
  const selected = $derived(picked.at === here ? picked.ids : []);
  const menu = $derived(picked.at === here ? picked.menu : null);
  let open: string[] = $state([]);
  // The dragged hand card lives here, not in dataTransfer: a drop reads the options of the node it lands on.
  let dragging: number | null = $state(null);
  let table: HTMLElement | undefined = $state();
  // Kept with its path like `picked`: mouseleave never fires on a card that leaves the DOM (cast, played), so a
  // preview from an earlier node must read as gone.
  let hovered = $state<{ at: string; src: string; left: boolean } | null>(null);
  const preview = $derived(hovered?.at === here ? hovered : null);

  // The lands the user tapped by hand (card IDs), kept with the priority node they were tapped at, and not with `here`:
  // the cast's own targets nodes must keep them. `cast` says a spell was taken from that node, after which the pool lives
  // only along that cast's choices, so an Undo back to the node finds the lands untapped.
  let tapped = $state({ at: "", ids: [] as number[], cast: false });
  let notice = $state({ at: "", text: "" });
  const pool = $derived.by(() => {
    const base = tapped.at ? tapped.at.split(",").length : 0;
    const along = walk.path.slice(0, base).join() === tapped.at && nodes.slice(base + 1).every((n) => n.kind !== "priority");
    return (tapped.cast ? along && walk.path.length > base : here === tapped.at) ? tapped.ids : [];
  });
  const note = $derived(notice.at === here ? notice.text : "");

  // A spell or ability is the one move that spends the pool; any other priority option untaps it. The payment node a
  // cast reaches is never shown: the site takes autoPay's pick and marks the step, so Undo takes it back with the cast.
  function take(o: Option) {
    const held = pool; // marking the cast below makes `pool` read empty until the walk moves
    const priority = node.kind === "priority";
    const spending = priority && spends(o);
    if (priority && held.length && spending) {
      if (!payable(puzzle, node, o, held)) return;
      tapped = { ...tapped, cast: true };
    }
    let w = choose(walk, o.index);
    for (let n = current(w); n.kind === "payment"; n = current(w)) w = chooseAuto(w, (autoPay(puzzle, n, held) ?? autoPay(puzzle, n, []))!.index);
    const untap = priority && held.length > 0 && !spending;
    if (untap) tapped = { at: "", ids: [], cast: false }; // else an Undo to this node would tap them again
    notice = untap ? { at: w.path.join(), text: "Unspent mana: lands untapped" } : { at: "", text: "" };
    walk = w;
  }
  const step = $derived(phaseStep(view.phase));
  const isLand = (c: ViewCard) => !!c.name && !!puzzle.cards[c.name]?.land;

  const pass = $derived(passOption(node));
  const attack = $derived(node.kind === "attackers" ? attackOption(puzzle, node, selected as number[]) : undefined);
  const noAttack = $derived(node.kind === "attackers" ? attackOption(puzzle, node, []) : undefined);
  const others = $derived(node.kind === "priority" ? otherOptions(puzzle, node) : []);
  // A choice the board can show is answered by clicking cards and life circles; any other keeps the panel's list.
  const board = $derived(boardChoice(node));
  const sel = $derived(board ? selectable(puzzle, node) : new Set<Picked>());
  const matches = $derived(board ? choiceOptions(puzzle, node, selected) : []);
  const items = $derived.by(() => {
    if (["priority", "attackers", "end", "payment"].includes(node.kind)) return [];
    if (!board) return node.options.map((o) => ({ text: describe(o, node, puzzle), run: () => take(o) }));
    const none = choiceOptions(puzzle, node, [])[0];
    return [
      ...(none ? [{ text: node.kind === "targets" ? "Done – no target" : "Choose nothing", run: () => take(none) }] : []),
      ...(selected.length ? [{ text: `Confirm (${selected.length} chosen)`, disabled: !matches.length, run: confirm }] : []),
    ];
  });
  const hint = $derived(
    node.kind === "priority" ? `${STEPS[step]?.bar ?? "Your turn"} · your move`
    : node.kind === "end" ? "The turn is over · lock in your play"
    : node.kind === "attackers" ? "Choose attackers · click your creatures"
    : prompt(node),
  );

  // A menu opens by the card, placed in the table's coordinates: below a card in the top half, above one lower down.
  function anchor(e: MouseEvent): Pick<Menu, "x" | "y" | "above"> {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const t = table?.getBoundingClientRect() ?? { left: 0, top: 0, height: 0 };
    const above = r.top + r.height / 2 - t.top > t.height / 2;
    return { x: r.left + r.width / 2 - t.left, y: (above ? r.top : r.bottom) - t.top, above };
  }

  function choosePick(group: Picked[]) {
    const next = group.find((id) => !selected.includes(id));
    const ids = next === undefined ? selected.filter((id) => !group.includes(id)) : [...selected, next];
    const auto = autoOption(puzzle, node, ids);
    if (auto) take(auto);
    else picked = { at: here, ids, menu: null };
  }

  const confirm = (e: MouseEvent) =>
    matches.length === 1 ? take(matches[0]) : (picked = { at: here, ids: selected, menu: { options: matches, ...anchor(e) } });

  // A card is clickable when a click can do something: toggle an attacker, take its only option, or open a menu of its options.
  function pick(seat: Seat, c: ViewCard, group: Picked[] = [c.id]): ((e: MouseEvent) => void) | undefined {
    if (node.kind === "attackers")
      return seat === "expert" && isCreature(c)
        ? () => (picked = { at: here, menu: null, ids: selected.includes(c.id) ? selected.filter((id) => id !== c.id) : [...selected, c.id] })
        : undefined;
    if (board) return sel.has(c.id) ? () => choosePick(group) : undefined;
    const options = cardOptions(puzzle, node, c.id);
    const mana = node.kind === "priority" && seat === "expert" && view.expert.battlefield.some((x) => x.id === c.id) && tappable(puzzle, c);
    if (!options.length) return mana ? () => tapLand(group[0] as number) : undefined;
    return (e) =>
      options.length === 1 && !mana ? take(options[0]) : (picked = { at: here, ids: [], menu: { options, ...anchor(e), tap: mana ? (group[0] as number) : undefined } });
  }

  // A second click on a tapped land untaps it. Identical lands in a pile are interchangeable, so the pile's first stands in.
  function tapLand(id: number) {
    tapped = { at: here, cast: false, ids: pool.includes(id) ? pool.filter((x) => x !== id) : [...pool, id] };
    picked = { at: here, ids: [], menu: null };
  }

  // Lands the hovered or dragged card would tap beyond the pool, and the card the pool can't pay for.
  let aimed = $state<{ at: string; id: number } | null>(null);
  const spenders = (id: number) => (node.kind === "priority" ? cardOptions(puzzle, node, id).filter(spends) : []);
  const glow = $derived.by(() => {
    const id = dragging ?? (aimed?.at === here ? aimed.id : null);
    const o = id === null ? undefined : spenders(id).find((x) => payable(puzzle, node, x, pool));
    return new Set(o ? payPreview(puzzle, node, o, pool) : []);
  });
  const badTip = "Your tapped mana can't pay for this. Click a tapped land to untap it.";
  const unpayable = (id: number) => {
    const own = pool.length ? spenders(id) : [];
    return own.length > 0 && !own.some((o) => payable(puzzle, node, o, pool));
  };

  const frozen = () => !!table?.closest("fieldset[disabled]");

  // Only a hand card with a cast or a land play can be dragged; an activate stays a click.
  const drag = (c: ViewCard) =>
    node.kind === "priority" && castOptions(puzzle, node, c.id).length
      ? {
          draggable: true,
          ondragstart: (e: DragEvent) => {
            if (frozen()) return e.preventDefault();
            dragging = c.id;
            e.dataTransfer?.setData("text/plain", "card");
          },
          ondragend: () => (dragging = null),
        }
      : {};

  const dropzone = {
    ondragover: (e: DragEvent) => dragging !== null && e.preventDefault(),
    ondrop: (e: DragEvent) => {
      e.preventDefault();
      const id = dragging;
      dragging = null;
      const options = id === null || frozen() ? [] : castOptions(puzzle, node, id);
      if (options.length === 1) return take(options[0]);
      if (!options.length) return;
      const t = table!.getBoundingClientRect();
      const [x, y] = [(e.clientX || 0) - t.left, (e.clientY || 0) - t.top];
      picked = { at: here, ids: [], menu: { options, x, y, above: y > t.height / 2 } };
    },
  };

  // The preview goes on the side of the screen away from the card, so it never covers what is being read.
  function hover(large: string | null, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    hovered = large ? { at: here, src: large, left: r.left + r.width / 2 > innerWidth / 2 } : null;
  }

  const toggle = (key: string) => (open = open.includes(key) ? open.filter((k) => k !== key) : [key]);
  const exileTag = (c: ViewCard) =>
    c.on_adventure ? "on an adventure" : c.until_leaves != null ? `until ${cardName(view, c.until_leaves)} leaves` : undefined;

  // Lands pile by name and state; a land that hosts an attachment stays a single card so the attachment can overlap it.
  // A card attached to a host in the other seat's row has nothing to overlap, so it is drawn on its own.
  function layout(p: ViewPlayer) {
    const hosts = new Set(p.battlefield.map((c) => c.attached_to));
    const blockers = new Set(view.combat.flatMap((c) => c.blockers));
    // An animated land in combat must be drawn with its attacker or blocker, not in the pile.
    const fighting = new Set(view.combat.flatMap((c) => [c.attacker, ...c.blockers]));
    const back = (c: ViewCard) => isLand(c) && c.attached_to == null && !hosts.has(c.id) && !fighting.has(c.id);
    const piles = new Map<string, { card: ViewCard; ids: number[] }>();
    for (const c of p.battlefield.filter(back)) {
      // cardText holds everything that sets a land apart (tapped, counters, damage); options match on it too.
      const key = cardText(puzzle, view, c.id) + (pool.includes(c.id) ? "|pool" : glow.has(c.id) ? "|glow" : "");
      piles.set(key, { card: piles.get(key)?.card ?? c, ids: [...(piles.get(key)?.ids ?? []), c.id] });
    }
    const ids = new Set(p.battlefield.map((c) => c.id));
    const front = p.battlefield.filter((c) => !back(c) && !blockers.has(c.id) && (c.attached_to == null || !ids.has(c.attached_to)));
    return { lands: [...piles.values()], front, attached: (id: number) => p.battlefield.filter((c) => c.attached_to === id) };
  }
  const blockersOf = (id: number) => view.combat.find((c) => c.attacker === id)?.blockers ?? [];
  const byId = (id: number) => SEATS.flatMap((s) => view[s].battlefield.map((c) => ({ c, s }))).find((x) => x.c.id === id);
  const attachedTo = (s: Seat, id: number) => view[s].battlefield.filter((x) => x.attached_to === id);
  const dropText = (n: number) => (n ? `${n} land${n > 1 ? "s" : ""} played` : "No land played");
</script>

<!-- `group` is a pile of identical lands: a click picks its next unpicked one. -->
{#snippet card(seat: Seat, c: ViewCard, extra: { group?: number[]; tag?: string; hand?: boolean } = {})}
  {@const group = extra.group ?? [c.id]}
  {@const n = group.filter((id) => selected.includes(id)).length}
  <Card
    {puzzle}
    card={pool.includes(c.id) ? { ...c, tapped: true } : c}
    gold={group.some((id) => glow.has(id))}
    bad={unpayable(c.id) ? badTip : undefined}
    onaim={(on) => (aimed = on ? { at: here, id: c.id } : null)}
    count={group.length}
    tag={extra.tag}
    selected={n > 0}
    chosen={group.length > 1 ? n : 0}
    tgt={board && sel.has(c.id)}
    dim={board && !sel.has(c.id)}
    onclick={pick(seat, c, group)}
    onhover={hover}
    {...extra.hand && seat === "expert" ? drag(c) : {}}
  />
{/snippet}

<!-- A host on top with its Auras and Equipment tucked under it, each showing its bottom strip below the host. -->
{#snippet host(seat: Seat, c: ViewCard, attached: ViewCard[], blocker = false)}
  <div class="host" class:blocker style:--k={attached.length}>
    {#each attached.toReversed() as a, i (a.id)}
      <div class="attachment" style:--j={attached.length - i}>{@render card(seat, a)}</div>
    {/each}
    <div class="top">{@render card(seat, c)}</div>
  </div>
{/snippet}

{#snippet side(seat: Seat)}
  {@const p = view[seat]}
  {@const lay = layout(p)}
  <section class="side {seat}" aria-label={seat === "expert" ? "Your side" : "The opponent's side"}>
    <div class="hand" style:--count={p.hand.length}>
      {#each p.hand as c, i (c.id)}
        <div class="fan" style:--o={i - (p.hand.length - 1) / 2}>{@render card(seat, c, { hand: true })}</div>
      {/each}
    </div>
    <div class="back" {...dropzone}>
      <div class="lands">{#each lay.lands as pile (pile.card.id)}{@render card(seat, pile.card, { group: pile.ids })}{/each}</div>
      <div class="player">
        {#if board && sel.has(seat)}
          <button type="button" class="life tgt" class:selected={selected.includes(seat)} onclick={() => choosePick([seat])}>{p.life}</button>
        {:else}
          <div class="life" class:dim={board}>{p.life}</div>
        {/if}
        <div class="who">{seat === "expert" ? "You" : "Opponent"} · {p.hand.length} in hand</div>
        <div class="who">{dropText(p.lands_played)}</div>
        {#if seat === "expert" && pool.length}
          <div class="pool" aria-label="Mana pool">{#each pool as id}<span>{poolSymbol(puzzle, find(view, id)!.card)}</span>{/each}</div>
        {/if}
        {#if seat === "expert" && note}<span class="note">{note}</span>{/if}
        {#if p.pool.length}<span class="pill mana">Mana: {p.pool.join(" ")}</span>{/if}
        {#each p.command as effect (effect.id)}<span class="pill">{effect.text.join(" ")}</span>{/each}
      </div>
    </div>
    <div class="front" {...dropzone}>
      {#each lay.front as c (c.id)}
        <div class="unit" class:forward={view.combat.some((x) => x.attacker === c.id)}>
          {@render host(seat, c, lay.attached(c.id))}
          {#each blockersOf(c.id) as id (id)}
            {@const b = byId(id)}
            {#if b}{@render host(b.s, b.c, attachedTo(b.s, b.c.id), true)}{/if}
          {/each}
        </div>
      {/each}
    </div>
  </section>
{/snippet}

{#snippet zones(seat: Seat)}
  {@const p = view[seat]}
  {@const who = seat === "expert" ? "Your" : "The opponent's"}
  <div class="zones {seat}">
    <div class="zone">
      <div class="library"><span>{p.library_count}</span></div>
      <span class="label">Library</span>
    </div>
    {#each ["graveyard", "exile"] as const as zone}
      {@const top = p[zone].at(-1)}
      {@const key = `${seat}-${zone}`}
      {@const holds = p[zone].some((c) => (board ? sel.has(c.id) : cardOptions(puzzle, node, c.id).length > 0))}
      {@const shown = open.includes(key) || (board && holds)}
      {@const img = top && imageFor(puzzle, top)}
      <div class="zone">
        <button
          type="button"
          class="pile"
          class:empty={!top}
          class:tgt={holds}
          aria-label="{who} {zone}"
          aria-expanded={shown}
          onclick={() => toggle(key)}
        >
          {#if img}<img src={img.src} alt="" />{:else if top?.hidden}<span class="facedown"></span>{:else if top}<span class="name">{top.name}</span>{/if}
          <span class="n">{p[zone].length}</span>
        </button>
        <span class="label">{zone === "exile" ? "Exile" : "Graveyard"}</span>
      </div>
      {#if shown}
        <div class="zone-list popover">
          <div class="zone-head">
            <strong>{who} {zone}</strong>
            <button type="button" class="btn" onclick={() => toggle(key)}>Close</button>
          </div>
          <div class="zone-cards">
            {#each p[zone] as c (c.id)}{@render card(seat, c, { tag: zone === "exile" ? exileTag(c) : undefined })}{:else}<span class="none">Empty</span>{/each}
          </div>
        </div>
      {/if}
    {/each}
  </div>
{/snippet}

<header class="topbar">
  {@render children?.()}
  <span class="pill">{puzzle.id} · Turn {view.turn}, {view.active === "expert" ? "your turn" : "the opponent's turn"}</span>
  <span class="spacer"></span>
  <Controls bind:walk {node} {onlock} />
</header>

<p class="notice">
  The opponent can't cast spells or activate abilities this turn. Their only choices are blocks and choices your cards or theirs ask them to make.
</p>

<div class="arena">
  <div class="table" bind:this={table}>
    <div class="main">
      {@render side("opponent")}
      <div class="centre">
        <span class="hint">{hint}</span>
        <ol class="phases">
          {#each STEPS as s, i}<li class:now={i === step} class:done={i < step}>{s.bar}</li>{/each}
        </ol>
        {#if items.length}<div class="choice"><ChoicePanel {items} /></div>{/if}
      </div>
      {@render side("expert")}
    </div>

    <aside class="rail">
      {@render zones("opponent")}
      <div class="middle">
        {#if view.stack.length}
          <div class="stack" aria-label="The stack">
            <div class="stack-cards" style:--n={view.stack.length - 1}>
              {#each view.stack as item, i}
                {@const img = imageFor(puzzle, { id: -1, name: item.name })}
                <div class="stack-card" style:--d={view.stack.length - 1 - i}>
                  {#if img}<img src={img.src} alt="" />{:else}<span class="name">{item.name}</span>{/if}
                </div>
              {/each}
            </div>
            <ol class="stack-text">
              {#each view.stack.toReversed() as item}
                <li>
                  {item.name} ({item.controller === "expert" ? "yours" : "opponent's"}){#if item.targets.length}
                    targeting {item.targets.map((t) => cardName(view, t)).join(", ")}{/if}
                </li>
              {/each}
            </ol>
          </div>
        {/if}
      </div>
      <div class="go">
        {#if others.length}
          <details class="others">
            <summary class="btn">Other actions</summary>
            <div class="popover">
              {#each others as o (o.index)}<button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>{/each}
            </div>
          </details>
        {/if}
        {#if node.kind === "attackers"}
          <button type="button" class="go-btn attack" disabled={!selected.length || !attack} onclick={() => attack && take(attack)}>Attack</button>
          <button type="button" class="btn" disabled={!noAttack} onclick={() => noAttack && take(noAttack)}>No attack</button>
        {:else if pass}
          <button type="button" class="go-btn" onclick={() => take(pass)}>{describe(pass, node, puzzle)}</button>
        {/if}
      </div>
      {@render zones("expert")}
    </aside>

    {#if menu}
      <div class="menu popover" class:above={menu.above} style:left="{menu.x}px" style:top="{menu.y}px">
        {#each menu.options as o (o.index)}<button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>{/each}
        {#if menu.tap !== undefined}<button type="button" onclick={() => tapLand(menu.tap!)}>Tap for mana</button>{/if}
        <button type="button" class="close" onclick={() => (picked = { at: here, ids: selected, menu: null })}>Close</button>
      </div>
    {/if}
  </div>

  <section class="log" aria-label="What happened">
    <h2>What happened</h2>
    {#if log.length}
      <ol>{#each log as line}<li>{line}</li>{/each}</ol>
    {:else}
      <p class="none">Nothing yet. Your plays show up here.</p>
    {/if}
  </section>
</div>

{#if preview}<img class="preview" class:left={preview.left} src={preview.src} alt="" />{/if}

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
  }
  .spacer {
    flex: 1;
  }
  .notice {
    margin: 2px 0 8px;
    color: var(--muted);
    font-size: 12px;
  }
  .arena {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 15rem;
    gap: 12px;
    align-items: start;
  }
  @media (max-width: 1200px) {
    .arena {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* The felt. */
  .table {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 13.5rem;
    gap: 0 12px;
    padding: 10px 14px;
    border-radius: 16px;
    background: radial-gradient(ellipse 70% 55% at 50% 50%, #2d5446 0%, #1c3530 45%, #10191b 100%);
    box-shadow: inset 0 0 120px #000a;
    user-select: none;
  }
  .main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .side.expert {
    flex-direction: column-reverse;
  }
  .back {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-height: 6rem;
  }
  .lands {
    --w: 4rem;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 14px 16px;
    padding: 8px 0 0 8px;
  }
  .expert .lands {
    align-items: flex-end;
  }
  .player {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .life {
    padding: 0;
    color: inherit;
    font-family: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 76px;
    height: 76px;
    border: 3px solid var(--gold);
    border-radius: 50%;
    background: radial-gradient(circle at 50% 35%, #4a5262, #1a1d24);
    box-shadow: 0 0 0 4px #0006, 0 6px 18px #000a;
    font-size: 28px;
    font-weight: 800;
    text-shadow: 0 2px 4px #000;
  }
  button.life {
    cursor: pointer;
  }
  .life.tgt {
    border-color: var(--tgt);
    box-shadow: 0 0 0 4px #0006, 0 0 22px var(--tgt);
  }
  .life.selected {
    border-color: var(--atk);
    box-shadow: 0 0 0 4px #0006, 0 0 22px var(--atk);
  }
  .life.dim {
    filter: brightness(0.5);
  }
  .who {
    color: #ffffffb0;
    font-size: 11.5px;
  }
  .mana {
    color: #9fe39f;
  }
  .pool {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 2px 6px;
    color: #ffd27a;
    font-size: 12px;
    font-weight: 700;
  }
  .note {
    color: #ffb4a8;
    font-size: 11.5px;
  }

  .front {
    --w: 6.25rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
    min-height: calc(6.25rem * 680 / 488);
  }
  .opponent .front {
    align-items: flex-end;
    padding-bottom: 1rem;
  }
  .expert .front {
    align-items: flex-start;
    padding-top: 1rem;
  }
  .unit {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    transition: translate 0.25s;
  }
  /* Attackers step toward the centre line, their blockers beside them. */
  .opponent .forward {
    translate: 0 1rem;
  }
  .expert .forward {
    translate: 0 -1rem;
  }
  .host {
    position: relative;
    padding-bottom: calc(var(--k) * 1.4rem);
  }
  .top {
    position: relative;
    z-index: 1;
  }
  .attachment {
    position: absolute;
    left: 0;
    top: calc(var(--j) * 1.4rem);
  }
  .blocker {
    padding-left: 8px;
    border-left: 2px dashed #ff5a3c88;
  }

  .opponent .hand {
    --w: 2.6rem;
    display: flex;
    justify-content: center;
    gap: 4px;
  }
  .expert .hand {
    --w: clamp(4.5rem, calc(56rem / var(--count, 8)), 7rem);
    display: flex;
    justify-content: center;
    gap: 8px;
    padding-top: 1.4rem;
  }
  /* The fan: each card tilts by its distance from the middle and drops a little at the ends. */
  .expert .fan {
    rotate: calc(var(--o) * 2.5deg);
    translate: 0 calc(var(--o) * var(--o) * 2px);
    transition: translate 0.2s;
  }
  .expert .fan:hover {
    z-index: 5;
    translate: 0 -1.2rem;
  }

  .centre {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 4px 0;
  }
  .centre::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 2px;
    background: linear-gradient(90deg, transparent, #c8a45a99, transparent);
  }
  .hint {
    position: relative;
    padding: 5px 14px;
    border-radius: 99px;
    background: #000b;
    color: #d6e4ff;
    font-size: 13px;
  }
  .phases {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .phases li {
    padding: 2px 6px;
    border-radius: 4px;
    background: #0009;
    color: #ffffff70;
    font-size: 10.5px;
  }
  .phases .done {
    color: #ffffff38;
  }
  .phases .now {
    background: var(--gold);
    color: #111;
    font-weight: 700;
  }
  .choice {
    position: absolute;
    top: 100%;
    left: 50%;
    z-index: 60;
    translate: -50% 0;
  }

  /* The rail: piles at each end, the stack and the phase button between. */
  .rail {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .middle {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .zones {
    position: relative;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }
  .label {
    color: #ffffff80;
    font-size: 10.5px;
  }
  .library,
  .pile,
  .facedown {
    position: relative;
    width: 3.6rem;
    height: calc(3.6rem * 680 / 488);
    border-radius: 5px;
  }
  .library,
  .facedown {
    display: block;
    border: 2px solid #0008;
    background: repeating-linear-gradient(45deg, #2a3140, #2a3140 5px, #323b4d 5px, #323b4d 10px);
  }
  .library {
    box-shadow: 2px 2px 0 #161b25, 4px 4px 0 #10141b;
  }
  .library span,
  .pile .n {
    position: absolute;
    left: 50%;
    bottom: 4px;
    translate: -50% 0;
    padding: 0 6px;
    border-radius: 99px;
    background: #000c;
    color: #fff;
    font-size: 11px;
  }
  .pile {
    display: block;
    padding: 0;
    border: 0;
    background: #000;
    box-shadow: 0 0 0 1px #000, 0 4px 10px #000a;
    cursor: pointer;
    overflow: hidden;
  }
  .pile.tgt {
    box-shadow: 0 0 0 2px var(--tgt), 0 0 16px var(--tgt);
  }
  .pile.empty {
    background: transparent;
    box-shadow: none;
    border: 1px dashed #ffffff40;
  }
  .pile:hover:not(:disabled) {
    box-shadow: 0 0 0 2px #ffd27a;
  }
  /* The count sits on the art; the card's bottom strip stays clear. */
  .pile .n {
    top: 30%;
    bottom: auto;
  }
  .pile img,
  .pile .facedown {
    display: block;
    width: 100%;
    height: 100%;
  }
  .name {
    display: block;
    padding: 4px;
    color: #ddd;
    font-size: 10px;
    text-align: left;
  }
  .zone-list {
    --w: 6rem;
    position: absolute;
    right: 0;
    z-index: 70;
    width: max-content;
    max-width: min(44rem, 80vw);
  }
  .opponent .zone-list {
    top: calc(100% + 6px);
  }
  .expert .zone-list {
    bottom: calc(100% + 6px);
  }
  .zone-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .zone-head .btn {
    padding: 3px 10px;
    border: 1px solid #39404d;
    background: var(--raised);
    text-align: center;
  }
  .zone-cards {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    max-height: 70vh;
    padding: 4px;
    overflow-y: auto;
  }
  .none {
    color: var(--muted);
  }

  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  /* Newest on top and highest; each older card lower and behind, its bottom strip showing. */
  .stack-cards {
    --w: 10.5rem;
    --h: calc(var(--w) * 680 / 488);
    --step: 1.5rem;
    position: relative;
    width: var(--w);
    height: calc(var(--h) + var(--n) * var(--step));
  }
  .stack-card {
    position: absolute;
    left: 0;
    top: calc(var(--d) * var(--step));
    width: 100%;
    height: var(--h);
    border-radius: 4.5% / 3.2%;
    background: #222;
    box-shadow: 0 0 0 2px #9fd4ff, 0 0 30px #4fa8ff88;
    overflow: hidden;
  }
  .stack-card img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .stack-text {
    margin: 0;
    padding: 6px 10px;
    border-radius: 8px;
    background: #000a;
    font-size: 12px;
    list-style: none;
  }

  .go {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
  }
  .go-btn {
    padding: 12px 24px;
    border: 0;
    border-radius: 22px;
    background: linear-gradient(#ffd27a, #e59a2c);
    box-shadow: 0 0 0 3px #0007, 0 6px 18px #000;
    color: #1b1306;
    font-size: 15px;
    font-weight: 800;
    cursor: pointer;
  }
  .go-btn:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .go-btn.attack {
    background: linear-gradient(#ff8a6a, #d8442a);
    color: #fff;
  }
  .go-btn:disabled {
    filter: grayscale(1) brightness(0.6);
    cursor: default;
  }
  .others summary {
    list-style: none;
  }
  .others summary::-webkit-details-marker {
    display: none;
  }
  .others .popover {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6px);
    z-index: 70;
    width: max-content;
    max-width: 22rem;
  }

  .menu {
    position: absolute;
    z-index: 75;
    translate: -50% 6px;
    max-width: 22rem;
  }
  .menu.above {
    translate: -50% calc(-100% - 6px);
  }
  .menu .close {
    color: var(--muted);
  }

  .log {
    max-height: 80vh;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
    font-size: 12.5px;
    overflow-y: auto;
  }
  .log h2 {
    margin: 0 0 6px;
    font-size: 13px;
    color: #e5cf9c;
  }
  .log ol {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding-left: 1.2rem;
  }

  /* Upright and whole, fixed on the screen's far side from the card. */
  .preview {
    position: fixed;
    top: 50%;
    right: 16px;
    z-index: 100;
    height: min(26.5rem, 90vh);
    border-radius: 4.5% / 3.2%;
    box-shadow: 0 10px 40px #000;
    translate: 0 -50%;
    pointer-events: none;
  }
  .preview.left {
    left: 16px;
    right: auto;
  }
</style>
