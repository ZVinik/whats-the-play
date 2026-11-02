<script lang="ts">
  import { events } from "../lib/events";
  import { cardOptions, otherOptions } from "../lib/interact";
  import type { Option, ViewCard, ViewPlayer } from "../lib/puzzle";
  import { cardName, cardText, describe, isCreature, SEATS, type Seat } from "../lib/text";
  import { choose, current, nodesOf, type Walk } from "../lib/walk";
  import Card from "./Card.svelte";
  import ChoicePanel from "./ChoicePanel.svelte";
  import Controls from "./Controls.svelte";

  let { walk = $bindable(), onlock }: { walk: Walk; onlock: () => void } = $props();

  const puzzle = $derived(walk.puzzle);
  const node = $derived(current(walk));
  const view = $derived(node.state);
  const nodes = $derived(nodesOf(puzzle, walk.path));
  const log = $derived(nodes.slice(1).flatMap((n, i) => events(nodes[i].state, n.state)));

  // A selection or menu belongs to the node it was made on, so each is stored with the path it was made at and
  // reads as empty once the walk has moved. An effect that cleared them would race a click made right after mount.
  let picked = $state({ at: "", ids: [] as number[], menu: null as Option[] | null });
  const here = $derived(walk.path.join());
  const selected = $derived(picked.at === here ? picked.ids : []);
  const menu = $derived(picked.at === here ? picked.menu : null);
  let open: string[] = $state([]);

  const take = (o: Option) => (walk = choose(walk, o.index));
  const who = (s: Seat) => (s === "expert" ? "Your" : "The opponent's");

  const STEPS: [string, RegExp][] = [
    ["Beginning", /UNTAP|UPKEEP|DRAW/],
    ["Main 1", /MAIN1/],
    ["Combat", /COMBAT|DECLARE|DAMAGE|BLOCK/],
    ["Main 2", /MAIN2/],
    ["End", /END|CLEANUP/],
  ];
  const step = $derived(STEPS.find(([, re]) => re.test(view.phase))?.[0]);

  const isLand = (c: ViewCard) => !!c.name && !!puzzle.cards[c.name]?.land;

  // A card is clickable when a click can do something: toggle an attacker, take its only option, or open a menu of its options.
  function pick(seat: Seat, c: ViewCard): (() => void) | undefined {
    if (node.kind === "attackers")
      return seat === "expert" && isCreature(c)
        ? () => (picked = { at: here, menu: null, ids: selected.includes(c.id) ? selected.filter((id) => id !== c.id) : [...selected, c.id] })
        : undefined;
    const options = cardOptions(puzzle, node, c.id);
    if (!options.length) return undefined;
    return () => (options.length === 1 ? take(options[0]) : (picked = { at: here, ids: [], menu: options }));
  }

  const toggle = (key: string) => (open = open.includes(key) ? open.filter((k) => k !== key) : [...open, key]);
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
    const piles = new Map<string, { card: ViewCard; count: number }>();
    for (const c of p.battlefield.filter(back)) {
      // cardText holds everything that sets a land apart (tapped, counters, damage); options match on it too.
      const key = cardText(puzzle, view, c.id);
      piles.set(key, { card: piles.get(key)?.card ?? c, count: (piles.get(key)?.count ?? 0) + 1 });
    }
    const ids = new Set(p.battlefield.map((c) => c.id));
    const front = p.battlefield.filter((c) => !back(c) && !blockers.has(c.id) && (c.attached_to == null || !ids.has(c.attached_to)));
    return { lands: [...piles.values()], front, attached: (id: number) => p.battlefield.filter((c) => c.attached_to === id) };
  }
  const blockersOf = (id: number) => view.combat.find((c) => c.attacker === id)?.blockers ?? [];
  const byId = (id: number) => SEATS.flatMap((s) => view[s].battlefield.map((c) => ({ c, s }))).find((x) => x.c.id === id);
  const others = $derived(node.kind === "priority" ? otherOptions(puzzle, node) : []);
</script>

{#snippet card(seat: Seat, c: ViewCard, extra: { count?: number; tag?: string } = {})}
  <Card {puzzle} card={c} {...extra} selected={selected.includes(c.id)} onclick={pick(seat, c)} />
{/snippet}

{#snippet side(seat: Seat)}
  {@const p = view[seat]}
  {@const lay = layout(p)}
  <section class="side {seat}">
    <div class="info">
      <span>{who(seat)} life: {p.life}</span>
      <span>Library: {p.library_count}</span>
      <span>Hand: {p.hand.length}</span>
      <span>Land drop: {p.lands_played} played</span>
      {#if p.pool.length}<span>Mana: {p.pool.join(" ")}</span>{/if}
      {#each p.command as effect (effect.id)}<span class="effect">{effect.text.join(" ")}</span>{/each}
      {#each ["graveyard", "exile"] as const as zone}
        <button type="button" aria-label="{who(seat)} {zone}" onclick={() => toggle(`${seat}-${zone}`)}>
          {zone === "exile" ? "Exile" : "Graveyard"} ({p[zone].length})
        </button>
      {/each}
    </div>
    {#each ["graveyard", "exile"] as const as zone}
      {#if open.includes(`${seat}-${zone}`)}
        <div class="row pile-list">
          {#each p[zone] as c (c.id)}{@render card(seat, c, { tag: zone === "exile" ? exileTag(c) : undefined })}{/each}
        </div>
      {/if}
    {/each}
    <div class="row hand">{#each p.hand as c (c.id)}{@render card(seat, c)}{/each}</div>
    <div class="row lands">{#each lay.lands as pile (pile.card.id)}{@render card(seat, pile.card, { count: pile.count })}{/each}</div>
    <div class="row front">
      {#each lay.front as c (c.id)}
        <div class="unit" class:forward={view.combat.some((x) => x.attacker === c.id)}>
          <div class="host">
            {@render card(seat, c)}
            {#each lay.attached(c.id) as a (a.id)}<div class="attachment">{@render card(seat, a)}</div>{/each}
          </div>
          {#each blockersOf(c.id) as id (id)}
            {@const b = byId(id)}
            {#if b}
              <div class="blocker host">
                {@render card(b.s, b.c)}
                {#each view[b.s].battlefield.filter((x) => x.attached_to === b.c.id) as a (a.id)}<div class="attachment">{@render card(b.s, a)}</div>{/each}
              </div>
            {/if}
          {/each}
        </div>
      {/each}
    </div>
  </section>
{/snippet}

<p class="notice">
  The opponent can't cast spells or activate abilities this turn. Their only choices are blocks and choices your cards or theirs ask them to make.
</p>

<div class="board">
  {@render side("opponent")}
  <div class="middle">
    <ol class="phases">
      {#each STEPS as [name]}<li class:current={name === step}>{name}</li>{/each}
    </ol>
    {#if view.stack.length}
      <ul class="stack">
        {#each view.stack as item}
          <li>
            {item.name} ({item.controller === "expert" ? "yours" : "opponent's"}){#if item.targets.length}
              targeting {item.targets.map((t) => cardName(view, t)).join(", ")}{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
  {@render side("expert")}
</div>

{#if menu}
  <div class="menu">
    {#each menu as o (o.index)}<button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>{/each}
    <button type="button" onclick={() => (picked = { at: here, ids: selected, menu: null })}>Close</button>
  </div>
{/if}

{#if others.length}
  <div class="menu">
    <span>Other actions</span>
    {#each others as o (o.index)}<button type="button" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>{/each}
  </div>
{/if}

{#if !["priority", "attackers", "end"].includes(node.kind)}<ChoicePanel {puzzle} {node} {take} />{/if}
<Controls bind:walk {node} {selected} {onlock} />

<ul class="log">
  {#each log as line}<li>{line}</li>{/each}
</ul>

<style>
  .board {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .expert {
    flex-direction: column-reverse;
  }
  .info {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    font-size: 0.85rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    min-height: 1rem;
  }
  .unit {
    display: flex;
    gap: 0.4rem;
    transition: transform 0.2s;
  }
  .opponent .forward {
    transform: translateY(1.5rem);
  }
  .expert .forward {
    transform: translateY(-1.5rem);
  }
  .host {
    position: relative;
  }
  .attachment {
    position: absolute;
    top: 1.4rem;
    left: 1.4rem;
  }
  .middle {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .phases {
    display: flex;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .phases li {
    padding: 0.1rem 0.5rem;
    border-radius: 4px;
    opacity: 0.5;
  }
  .phases .current {
    background: gold;
    color: #111;
    opacity: 1;
  }
  .stack {
    margin: 0.3rem 0;
    padding: 0.3rem 0.8rem;
    border: 1px solid gold;
    list-style: none;
  }
  .menu {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.5rem 0;
  }
</style>
