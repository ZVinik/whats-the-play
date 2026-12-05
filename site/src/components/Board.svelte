<script lang="ts">
  import { onDestroy, tick, untrack, type Snippet } from "svelte";
  import { attackOption, autoOption, boardChoice, CARD_BACK, cardOptions, castOptions, choiceOptions, imageFor, otherOptions, passOption, selectable, stackHost, walkersAt } from "../lib/interact";
  import { autoPay, payable, payPreview, spends, tappable } from "../lib/mana";
  import { attachedTo, byId, fitOf, layout, spans, wholeOf } from "../lib/fit";
  import { glide, settle, slide, snap, type Snap } from "../lib/motion";
  import { boundaryStep, frames, logLines, pausesAfter, SPEEDS, type Frame, type Speed } from "../lib/play";
  import type { Option, View, ViewCard } from "../lib/puzzle";
  import { cardName, cardText, defenderName, describe, find, isCreature, phaseStep, planeswalkers, prompt, stackKind, stackName, STEPS, top, type Seat } from "../lib/text";
  import { choose, chooseAuto, current, forced, nodesOf, type Walk } from "../lib/walk";
  import Arrows from "./Arrows.svelte";
  import Card from "./Card.svelte";
  import ChoicePanel from "./ChoicePanel.svelte";
  import Controls from "./Controls.svelte";
  import Edge from "./Edge.svelte";
  import Hand from "./Hand.svelte";
  import Lands, { type Extra } from "./Lands.svelte";
  import Log from "./Log.svelte";
  import Piles from "./Piles.svelte";
  import Stack from "./Stack.svelte";

  // `children` is the page title: App passes it in so the top bar is one row.
  // `speed` is the session's pace, held by App so it outlives a puzzle.
  // Reveal's boards pass `show`. `compact` is a split board (or a joined one side by side, whose `box` is a split board's width: its cards are capped as a split board's, so the two come out the same height): no rail, but a lane at the right edge: your opponent's piles as buttons, the stack, yours.
  // `onpreview` takes the hover preview out of the board (Reveal draws it in its side column); `differs` names the counts
  // that differ from the other board's.
  let { walk = $bindable(), onlock, speed = $bindable("Normal"), show, compact = false, box, onpreview, differs = [], children }: { walk: Walk; onlock: () => void; speed?: Speed; show?: { frame: Frame; animate: boolean }; compact?: boolean; box?: number; onpreview?: (src: string | null) => void; differs?: string[]; children?: Snippet } = $props();

  const puzzle = $derived(walk.puzzle);
  const node = $derived(current(walk));
  const nodes = $derived(nodesOf(puzzle, walk.path));

  // A run plays the steps between the board the player acted at and the node a move reached, one frame at a time. It is
  // kept with the path it started on like `picked`, but a path can't tell a run from one that Undo dropped and a retake
  // recreated, so every way out goes through stopRun. `from` and `lead` place its frames among `logLines`' frames: a move
  // from the root skips the root run's frames, which played when the puzzle opened. `start` is the board the run began
  // from, which `pausesAfter` needs to skip a pause over a phase-only change. A `watch` run never waits for a click: it
  // is the opening, or one that ends at the end node, where nothing is left to act on. Where `pausesAfter` says to
  // pause, it `hold`s for a longer beat instead.
  type Run = { at: string; fs: Frame[]; i: number; paused: boolean; hold: boolean; watch: boolean; from: number; lead: number; start?: View };
  let play = $state<Run | null>(null);
  // The frame on screen is a copy of `show`'s, set by the effect below: a slide measures the old board (`snap`) before
  // the new one renders, which reading `show` straight into `view` would not allow. Raw: a deep proxy over a View is
  // slow and breaks the identity the motion code compares.
  let shown = $state.raw<Frame | undefined>(untrack(() => show?.frame));
  const run = $derived(play?.at === walk.path.join() ? play : null);
  // What the board draws: the run's frame, else the node. The final frame is the node's own state, so a node's clicks
  // always use the node's IDs.
  // In display mode (Reveal) the frame comes from `show`, via `shown`. A run is never started then, so `run` stays null.
  const view = $derived(shown ? shown.view : run ? run.fs[run.i].view : node.state);
  // Everything that acts on the node, or shows its prompts, is off while the board is not the node's own: mid-run, or
  // showing a frame. `inert` stays on `run` alone, so hover and the piles' lists work in display mode.
  const busy = $derived(!!run || !!show);
  const log = $derived(logLines(puzzle, walk.path, run ? { from: run.from, i: run.i + run.lead } : undefined));

  // The timer is an effect on the run, so dropping `play` (Undo, Skip, a new puzzle, unmount) clears it. `speed` is read
  // untracked: a change takes effect at the next step, not by restarting this one.
  function stopRun() {
    play = null;
    settle();
  }
  onDestroy(settle);
  const gate = (fs: Frame[], i: number, watch: boolean, start?: View) => {
    const stop = pausesAfter(fs, i, start);
    return { paused: stop && !watch, hold: stop && watch };
  };
  function begin(fs: Frame[], at: string, from: number, lead: number, watch: boolean, start?: View) {
    play = fs.length > 1 ? { at, fs, i: 0, ...gate(fs, 0, watch, start), watch, from, lead, start } : null;
  }
  // A slide is shorter than a step, so at Fast it is done before the next frame starts.
  const ms = () => Math.min(350, SPEEDS[speed] * 0.6);
  // Motion into a frame: the last frame's animations are finished and the cards measured before the frame shows
  // (`snap`), and played once it has rendered (`glide`). The final frame is the node, which pairs by description.
  async function moveTo(prev: View, next: Frame, show: () => void, skip?: Set<number>) {
    settle();
    const s: Snap | undefined = table && snap(table, prev, next);
    show();
    await tick();
    if (s && table) glide(table, s, prev, next, ms(), skip);
  }
  function advance() {
    const r = play;
    if (!r) return;
    const i = r.i + 1;
    return moveTo(r.fs[r.i].view, r.fs[i], () => (play = i === r.fs.length - 1 ? null : { ...r, i, ...gate(r.fs, i, r.watch, r.start) }));
  }
  $effect(() => {
    if (!run || run.paused) return;
    const beat = SPEEDS[untrack(() => speed)];
    const id = setTimeout(advance, run.hold ? Math.max(2 * beat, 1200) : beat);
    return () => clearTimeout(id);
  });
  // A puzzle opens with its root run, if it has steps, taking a forced root on from it in the same run so it ends at
  // the first node the player can act at. A new puzzle drops the old run. The site's own steps lead the walk (see
  // `lead`), so Undo and Reset never land on a root nothing re-takes.
  $effect.pre(() => {
    const p = puzzle;
    untrack(() => {
      if (show) return;
      let w = walk;
      if (w.path.length) return stopRun();
      for (let o; (o = forced(current(w))); ) w = chooseAuto(w, o.index);
      if (w !== walk) walk = w;
      begin(frames(p, w.path, 0), w.path.join(), 0, 0, true);
    });
  });

  // A new frame clears the hover: its card may have left the board, and mouseleave never fires then. The same frame
  // again (Reveal rebuilds `show` on every beat, for a board that did not move too) leaves it.
  $effect(() => {
    const next = show;
    if (!next) return;
    untrack(() => {
      if (next.frame === shown) return;
      hovered = null;
      onpreview?.(null);
      if (next.animate && shown) void moveTo(shown.view, next.frame, () => (shown = next.frame));
      else {
        settle();
        shown = next.frame;
      }
    });
  });

  // What the Continue button says the run is going on to: the next frame's boundary, named as the log and bar name it. A
  // pause after an opponent's targeted play resumes into the resolution, so it names nothing.
  const upNext = $derived.by(() => {
    const s = run && boundaryStep(run.fs[run.i + 1]);
    if (!s) return "";
    if (s.kind === "phase") return (STEPS[phaseStep(s.phase ?? "")]?.arena ?? "").toLowerCase();
    return s.kind === "attackers" ? "attackers" : s.kind === "blockers" ? "blocks" : s.first_strike ? "first-strike damage" : "combat damage";
  });

  // A selection or menu belongs to the node it was made on, so each is stored with the path it was made at and
  // reads as empty once the walk has moved. An effect that cleared them would race a click made right after mount.
  // `tap`: a card that also taps for mana. `from`: where the card the player clicked or dropped was, for its slide.
  type Menu = { options: Option[]; x: number; y: number; above: boolean; tap?: number; from?: Box };
  type Picked = number | string; // a card ID, or "expert" / "opponent" for a life circle
  let picked = $state({ at: "", ids: [] as Picked[], menu: null as Menu | null });
  const here = $derived(walk.path.join());
  const selected = $derived(picked.at === here ? picked.ids : []);
  // The planeswalker each selected attacker is aimed at (absent: the opponent), kept like `picked` by the node it was made at.
  let aimed_at = $state({ at: "", to: {} as Record<number, number> });
  const to = $derived(aimed_at.at === here ? aimed_at.to : {});
  // The target picker shows only where the node offers a planeswalker, so every other board is exactly as before.
  const targets = $derived(!busy && node.kind === "attackers" ? walkersAt(node) : []);
  // A chip is on every creature some option attacks with, or one identical to it (options are deduplicated), so the default
  // target is never hidden.
  const attackable = $derived(new Set(targets.length ? node.options.flatMap((o) => (o.label.attackers ?? []).map((id) => cardText(puzzle, node.state, id))) : []));
  // Two attackers with one name are told apart by their place on the row, for a screen reader.
  const alikeName = (c: ViewCard) => {
    const same = view.expert.battlefield.filter((x) => x.name === c.name && attackable.has(cardText(puzzle, view, x.id)));
    return same.length > 1 ? `${c.name} #${same.findIndex((x) => x.id === c.id) + 1}` : (c.name ?? "Creature");
  };
  const aim = (id: number, walker?: number) => {
    const { [id]: _, ...rest } = to;
    aimed_at = { at: here, to: walker === undefined ? rest : { ...rest, [id]: walker } };
    // Choosing a planeswalker for a creature is choosing to attack with it.
    if (walker !== undefined && !selected.includes(id)) picked = { at: here, menu: null, ids: [...selected, id] };
  };
  const menu = $derived(picked.at === here ? picked.menu : null);
  let open: string[] = $state([]);
  // The dragged hand card lives here, not in dataTransfer: a drop reads the options of the node it lands on.
  let dragging: number | null = $state(null);
  let table: HTMLElement | undefined = $state();
  // The board's width, measured: as a size container (100cqi), Chromium lost the layout of every card inside it when a
  // hover split a land pile.
  let width = $state(0);
  // Kept with its path like `picked`: mouseleave never fires on a card that leaves the DOM (cast, played), so a
  // preview from an earlier node must read as gone.
  let hovered = $state<{ at: string; src: string } | null>(null);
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
  function take(o: Option, from?: Box) {
    if (busy) return; // inert stops a click in a browser; this stops one that reaches a handler some other way
    const held = pool; // marking the cast below makes `pool` read empty until the walk moves
    const priority = node.kind === "priority";
    const spending = priority && spends(o);
    if (priority && held.length && spending) {
      if (!payable(puzzle, node, o, held)) return;
      tapped = { ...tapped, cast: true };
    }
    depart(o, from); // after the guard: a rejected click must leave no departure for a later move to animate
    let w = choose(walk, o.index);
    // The site's own steps: a payment it chooses, then every node where the only thing to do is pass.
    for (let n = current(w); ; n = current(w)) {
      const next = n.kind === "payment" ? (autoPay(puzzle, n, held) ?? autoPay(puzzle, n, []))! : forced(n);
      if (!next) break;
      w = chooseAuto(w, next.index);
    }
    const untap = priority && held.length > 0 && !spending;
    if (untap) tapped = { at: "", ids: [], cast: false }; // else an Undo to this node would tap them again
    notice = untap ? { at: w.path.join(), text: "Unspent mana: lands untapped" } : { at: "", text: "" };
    const [source, was] = [node.state, walk.path.length];
    const lead = was ? 0 : frames(puzzle, [], 0).length - 1;
    const fs = frames(puzzle, w.path, was).slice(lead);
    const claimed = new Set(move?.id == null ? [] : [move.id]); // the cast or land play `land` slides itself
    void moveTo(source, fs[0], () => {
      walk = w;
      begin(fs, w.path.join(), was, lead, current(w).kind === "end", source);
    }, claimed);
    if (move) move.at ??= w.path;
    land();
  }

  // Card motion. A card the user plays or casts slides from where it left (the hand card, or the drop point) to where
  // it lands, and a permanent spell of theirs that resolves slides from its stack card to the battlefield. The move
  // waits through the cast's own choices (targets), where the card shows nowhere, and lands at the first board that
  // shows it. `at` is the path the move set out on: an Undo or Reset leaves it, which drops the move. Web Animations
  // set no style attribute and inject no style element, so the CSP holds.
  type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;
  // `before`: on a resolution, your permanents of that name already in play. Triggers and abilities go on the stack too,
  // under their source's name, so only a permanent that wasn't there before the pass is the spell that resolved.
  type Move = { id?: number; name: string; from: Box; at?: number[]; before?: number[] };
  let move: Move | null = null; // nothing renders from it, so it isn't state

  // Only `from` is the clicked card's: `id` stays the card Forge moved, which `claimed` and `land` look for. cardOptions
  // lends an identical card's option to every copy, so the option's card may be another copy of the one clicked.
  function depart(o: Option, from?: Box) {
    const l = o.label;
    if (node.kind !== "priority" || !table) return;
    if ((l.action === "cast" || l.action === "play_land") && l.card != null) {
      const box = from ?? table.querySelector(`[data-card="${l.card}"]`)?.getBoundingClientRect();
      const name = l.face ?? find(view, l.card)?.card.name;
      if (box && name) move = { id: l.card, name, from: box };
    } else if (l.action === "pass" && top(view)?.controller === "expert") {
      const el = table.querySelector(".stack-card");
      const name = top(view)!.name;
      const before = view.expert.battlefield.filter((c) => c.name === name).map((c) => c.id);
      if (el) move = { name, from: el.getBoundingClientRect(), before };
    }
  }

  // Found first by ID, anywhere but the hand (a choice node may still show the card there); failing that, by name, on
  // the stack and then the newest on your battlefield, since a merged node can give the card another ID. A resolving
  // spell has no ID and looks only for a new permanent on your battlefield.
  async function land() {
    await tick();
    const m = move;
    if (!m?.at || !table) return;
    const on = walk.path;
    if (on.length < m.at.length || m.at.some((x, i) => on[i] !== x)) return void (move = null);
    const named = (sel: string) => [...table!.querySelectorAll(sel)].filter((e) => e.getAttribute("data-name") === m.name);
    const field = named(".expert .back [data-name], .expert .front [data-name]")
      .filter((e) => !m.before?.includes(Number(e.getAttribute("data-card"))))
      .sort((a, b) => Number(b.getAttribute("data-card")) - Number(a.getAttribute("data-card")));
    const found = [...table.querySelectorAll(`[data-card="${m.id}"]`)].find((e) => !e.closest(".hand"));
    const el = m.id != null ? (found ?? named(".stack-card")[0] ?? field[0]) : field[0];
    if (!el) {
      if (node.kind === "priority") move = null;
      return;
    }
    move = null;
    slide(el, m.from, ms());
  }

  // Mid-run the node's prompts would sit over an older board, so none of them show.
  const pass = $derived(busy ? undefined : passOption(node));
  const attack = $derived(!busy && node.kind === "attackers" ? attackOption(puzzle, node, selected as number[], to) : undefined);
  const noAttack = $derived(!busy && node.kind === "attackers" ? attackOption(puzzle, node, []) : undefined);
  const others = $derived(!busy && node.kind === "priority" ? otherOptions(puzzle, node) : []);
  // A choice the board can show is answered by clicking cards and life circles; any other keeps the panel's list.
  const board = $derived(!busy && boardChoice(node));
  const sel = $derived(board ? selectable(puzzle, node) : new Set<Picked>());
  // Which cards a pile glows for: undefined while the board is not the node's own.
  const holds = $derived(busy ? undefined : (c: ViewCard) => (board ? sel.has(c.id) : cardOptions(puzzle, node, c.id).length > 0));
  const matches = $derived(board ? choiceOptions(puzzle, node, selected) : []);
  const items = $derived.by(() => {
    if (busy || ["priority", "attackers", "end", "payment"].includes(node.kind)) return [];
    if (!board) return node.options.map((o) => ({ text: describe(o, node, puzzle), run: () => take(o) }));
    const none = choiceOptions(puzzle, node, [])[0];
    return [
      ...(none ? [{ text: node.kind === "targets" ? "Done – no target" : "Choose nothing", run: () => take(none) }] : []),
      ...(selected.length ? [{ text: `Confirm (${selected.length} chosen)`, disabled: !matches.length, run: confirm }] : []),
    ];
  });
  // Only what the player is asked to decide: the step ladder and phase button carry the phase, and the end node has its
  // own centre button.
  const hint = $derived(
    busy || node.kind === "priority" || node.kind === "end" ? ""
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
    if (busy) return;
    if (node.kind === "attackers")
      return seat === "expert" && isCreature(c)
        ? () => {
            if (selected.includes(c.id)) aim(c.id);
            picked = { at: here, menu: null, ids: selected.includes(c.id) ? selected.filter((id) => id !== c.id) : [...selected, c.id] };
          }
        : undefined;
    if (board) return sel.has(c.id) ? () => choosePick(group) : undefined;
    const options = cardOptions(puzzle, node, c.id);
    const mana = node.kind === "priority" && seat === "expert" && view.expert.battlefield.some((x) => x.id === c.id) && tappable(puzzle, c);
    if (!options.length) return mana ? () => tapLand(group[0] as number) : undefined;
    return (e) => {
      const from = (e.currentTarget as HTMLElement).closest("[data-card]")?.getBoundingClientRect();
      if (options.length === 1 && !mana) take(options[0], from);
      else picked = { at: here, ids: [], menu: { options, ...anchor(e), tap: mana ? (group[0] as number) : undefined, from } };
    };
  }

  // A second click on a tapped land untaps it. Identical lands in a pile are interchangeable, so the pile's first stands in.
  function tapLand(id: number) {
    if (busy) return;
    tapped = { at: here, cast: false, ids: pool.includes(id) ? pool.filter((x) => x !== id) : [...pool, id] };
    picked = { at: here, ids: [], menu: null };
  }

  // Lands the hovered or dragged card would tap beyond the pool, and the card the pool can't pay for.
  let aimed = $state<{ at: string; id: number } | null>(null);
  const spenders = (id: number) => (node.kind === "priority" ? cardOptions(puzzle, node, id).filter(spends) : []);
  const glow = $derived.by(() => {
    const id = dragging ?? (aimed?.at === here ? aimed.id : null);
    const o = id === null || busy ? undefined : spenders(id).find((x) => payable(puzzle, node, x, pool));
    return new Set(o ? payPreview(puzzle, node, o, pool) : []);
  });
  // Arena's blue edge on every card of yours the player can use at this node: one with a play (hand, battlefield, graveyard),
  // or an untapped land that can tap for mana (the `mana` path of pick). A shadow, so nothing moves and no pile re-keys.
  // Gold wins: the dragged card, and the lands its pay preview taps, are gold instead.
  const playable = (seat: Seat, c: ViewCard, group: Picked[]) =>
    !busy && node.kind === "priority" && seat === "expert" && dragging !== c.id && !group.some((id) => glow.has(id as number)) &&
    (group.some((id) => cardOptions(puzzle, node, id as number).length > 0) ||
      (view.expert.battlefield.some((x) => x.id === c.id) && tappable(puzzle, c) && !group.every((id) => pool.includes(id as number))));
  const badTip = "Your tapped mana can't pay for this. Click a tapped land to untap it.";
  const unpayable = (id: number) => {
    const own = pool.length && !busy ? spenders(id) : [];
    return own.length > 0 && !own.some((o) => payable(puzzle, node, o, pool));
  };

  const frozen = () => !!table?.closest("fieldset[disabled]");

  // Only a hand card with a cast or a land play can be dragged; an activate stays a click.
  const drag = (c: ViewCard) =>
    !busy && node.kind === "priority" && castOptions(puzzle, node, c.id).length
      ? {
          draggable: true,
          ondragstart: (e: DragEvent) => {
            if (frozen()) return e.preventDefault();
            dragging = c.id;
            hovered = null;
            onpreview?.(null);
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
      // The slide starts where the card was dropped, so it never snaps back to the hand first.
      const r = id === null ? undefined : table?.querySelector(`[data-card="${id}"]`)?.getBoundingClientRect();
      const box = r && { left: e.clientX - r.width / 2, top: e.clientY - r.height / 2, width: r.width, height: r.height };
      if (options.length === 1) return take(options[0], box);
      if (!options.length) return;
      const t = table!.getBoundingClientRect();
      const [x, y] = [(e.clientX || 0) - t.left, (e.clientY || 0) - t.top];
      picked = { at: here, ids: [], menu: { options, x, y, above: y > t.height / 2, from: box } };
    },
  };

  // A drag closes the preview and keeps it shut, so it never shows a card other than the one being played.
  function hover(large: string | null) {
    hovered = large && dragging === null ? { at: here, src: large } : null;
    onpreview?.(hovered?.src ?? null);
  }

  // A card of yours castable from exile, the graveyard or the library (an adventure, flashback, impulse draw, plot, escape, the
  // top of the library) also sits at the hand's right end, tagged by where it is. Read from the graph's options, not from
  // keywords; a graveyard activation is no cast, so it keeps only its pile's glow. The pile keeps the card too.
  // A card on an adventure is there always, castable or not (user, 2026-11-09: in a real puzzle a card on an adventure vanished when the mana ran
  // short, so it never read as a card you could cast); the view says it is on an adventure, so no option is needed.
  const offered = (c: ViewCard) => !busy && node.kind === "priority" && castOptions(puzzle, node, c.id).length > 0;
  // A prepared creature's spell is cast from the creature, so the strip shows it as the spell's own card (named by the
  // option's `face`, so its image is the spell's) while the creature stays on the battlefield; a creature in hand never has one.
  const spells = $derived(
    view.expert.battlefield.flatMap((c) => {
      const face = c.prepared && offered(c) ? castOptions(puzzle, node, c.id).find((o) => o.label.face)?.label.face : undefined;
      return face ? [{ c: { ...c, name: face, prepared: false, power: 0, toughness: 0 }, tag: "Prepared spell", via: c.name }] : [];
    }),
  );
  const beside = $derived([
    ...(["exile", "graveyard", "library"] as const).flatMap((zone) =>
      view.expert[zone]
        .filter((c) => c.on_adventure || offered(c))
        .map((c) => ({ c, tag: c.on_adventure ? "On an adventure" : `From ${zone}`, via: undefined as string | undefined })),
    ),
    ...spells,
  ]);

  const lays = $derived({ expert: layout(puzzle, view.expert, view, pool), opponent: layout(puzzle, view.opponent, view, pool) });

  const fights = $derived(spans(view, pool));
  const whole = $derived(wholeOf(puzzle));
  const fit = $derived(fitOf(puzzle, view, pool, whole));
</script>

<!-- `group` is a pile of identical lands: a click picks its next unpicked one. Summoning sickness only matters to the
     player whose turn it is, so only their creatures show it. -->
{#snippet card(seat: Seat, c: ViewCard, extra: Extra = {})}
  {@const group = extra.group ?? [c.id]}
  {@const n = group.filter((id) => selected.includes(id)).length}
  <Card
    {puzzle}
    card={c.hidden ? c : { ...c, tapped: c.tapped || pool.includes(c.id), sick: c.sick && seat === view.active }}
    gold={group.filter((id) => glow.has(id) || id === dragging).length}
    playable={playable(seat, c, group)}
    bad={unpayable(c.id) ? badTip : undefined}
    onaim={(on) => (aimed = on ? { at: here, id: c.id } : null)}
    count={group.length}
    tag={extra.tag}
    via={extra.via}
    inPlay={find(view, c.id)?.zone === "battlefield"}
    {compact}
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
{#snippet host(seat: Seat, c: ViewCard, role: "" | "attacking" | "blocker" = "", at?: number)}
  {@const attached = attachedTo(view, seat, c.id)}
  {@const who = alikeName(c)}
  <div class="host {role}" style:--k={attached.length}>
    {#each attached.toReversed() as a, i (a.id)}
      <div class="attachment" style:--j={attached.length - i}>{@render card(seat, a)}</div>
    {/each}
    <div class="top">{@render card(seat, c)}</div>
    {#if targets.length && seat === "expert" && attackable.has(cardText(puzzle, view, c.id))}
      <!-- Hangs below the card without taking room in the row, so choosing a target never resizes the board. It stays clear of
           the card's bottom edge, where the artist and copyright line are. -->
      <div class="aim" data-aim={c.id} role="group" aria-label="{who} attacks">
        {#each [undefined, ...targets] as w}
          <button type="button" class="aim-pick" aria-label="{who} attacks {w === undefined ? "the opponent" : defenderName(view, w, planeswalkers(view))}" aria-pressed={to[c.id] === w} onclick={() => aim(c.id, w)}>{w === undefined ? "→ Opponent" : `→ ${defenderName(view, w, planeswalkers(view))}`}</button>
        {/each}
      </div>
    {:else if at !== undefined}
      <div class="aim fixed" data-at={at}>→ {find(view, at) ? defenderName(view, at, planeswalkers(view)) : "a planeswalker"}</div>
    {/if}
  </div>
{/snippet}

{#snippet place(seat: Seat, c: ViewCard)}{@render host(seat, c)}{/snippet}

<!-- The emblem's column, which Lands draws at the centre of each back row. -->
{#snippet edge(seat: Seat)}
  <Edge {seat} {view} {puzzle} height={fit.edges[seat]} {pool} {note} target={board && sel.has(seat)} chosen={selected.includes(seat)} dim={board} onchoose={() => choosePick([seat])} {card} />
{/snippet}

{#snippet side(seat: Seat)}
  {@const lay = lays[seat]}
  {@const p = view[seat]}
  <section class="side {seat}" aria-label={seat === "expert" ? "Your side" : "The opponent's side"}>
    <div class="back" {...dropzone}><Lands {seat} piles={lay.lands} others={lay.others} {card} {place} {edge} /></div>
    <div class="front" class:combat={fights.length > 0} {...dropzone}>
      {#if fights.length}
        <div class="rest">{#each lay.front as c (c.id)}{@render place(seat, c)}{/each}</div>
        <div class="fights">
          {#each fights as f (f.attacker)}
            <div class="fight" style:--span={f.span}>
              {#each [f.attacker, ...f.blockers] as id (id)}
                {@const x = byId(view, id)}
                {#if x && x.s === seat}{@render host(seat, x.c, id === f.attacker ? "attacking" : "blocker", id === f.attacker ? f.at : undefined)}{/if}
              {/each}
            </div>
          {/each}
        </div>
      {:else}
        {#each lay.front as c (c.id)}{@render place(seat, c)}{/each}
      {/if}
    </div>
    {#if seat === "expert"}<Hand cards={p.hand} {beside} {card} />{/if}
  </section>
{/snippet}

{#if !show}
<header class="topbar">
  {@render children?.()}
  <span class="crumb">{puzzle.id} · Turn {view.turn}, {view.active === "expert" ? "your turn" : "the opponent's turn"}</span>
  <p class="notice text-note one-line" title="The opponent can't cast spells or activate abilities this turn. They still block, their triggered abilities still happen, and they make the choices your cards or theirs ask of them.">The opponent can't cast spells or activate abilities this turn.</p>
  <Controls bind:walk bind:speed running={!!run} shown={run ? { from: run.from, frames: run.fs.slice(0, run.i + 1) } : undefined} early={busy || node.kind !== "end"} onstop={stopRun} onlock={() => { stopRun(); onlock(); }} />
</header>
{/if}

<div class="arena" class:display={!!show} class:compact>
  <div class="table" bind:this={table}>
    <div class="main" inert={!!run} bind:clientWidth={width} style:--width="{width}px" style:--box={box === undefined ? undefined : `${box}px`} style:--cols={fit.cols} style:--rows-you={fit.rows.expert} style:--rows-opp={fit.rows.opponent}>
      {@render side("opponent")}
      <div class="centre" class:combat={fights.length > 0}>
        {#if hint}<span class="hint hint-pill">{hint}</span>{/if}
        {#if !busy && node.kind === "end"}<button type="button" class="lock-centre btn-go" onclick={() => { stopRun(); onlock(); }}>Lock in my play</button>{/if}
        {#if items.length}<div class="choice"><ChoicePanel {items} /></div>{/if}
      </div>
      {@render side("expert")}
    </div>

    {#if compact}
      <!-- Present whether or not the stack is empty, so the board's width never depends on it. Arrows reads the first
           .stack-card; the label says what the item targets. -->
      <aside class="lane" aria-label="The stack and piles" inert={!!run}>
        <Piles seat="opponent" {view} {puzzle} bind:open {card} compact inert={!!run} {holds} {board} {differs} />
        <Stack {puzzle} {view} compact />
        <Piles seat="expert" {view} {puzzle} bind:open {card} compact inert={!!run} {holds} {board} {differs} />
      </aside>
    {:else}
    <aside class="rail">
      <Piles seat="opponent" {view} {puzzle} bind:open {card} compact={false} inert={!!run} {holds} {board} {differs} />
      <!-- The hover preview opens here, between the piles, over the stack while it shows: never over the board. -->
      <div class="middle" inert={!!run}>
        {#if preview && !onpreview}<img class="preview" src={preview.src} alt="" />{/if}
      <Stack {puzzle} {view} compact={false} />
      </div>
      <Piles seat="expert" {view} {puzzle} bind:open {card} compact={false} inert={!!run} {holds} {board} {differs} />
      <div class="go">
        {#if !show}
          {#if others.length}
            <details class="others">
              <summary class="btn">Other actions</summary>
              <div class="popover">
                {#each others as o (o.index)}<button type="button" class="popover-item" onclick={() => take(o)}>{describe(o, node, puzzle)}</button>{/each}
              </div>
            </details>
          {/if}
          {#if run}
            <!-- Outside the inert parts: the one thing a click can do mid-run. -->
            <button type="button" class="go-btn btn-go" disabled={!run.paused} onclick={() => advance()}>{run.paused ? `Continue${upNext ? ` to ${upNext}` : ""}` : "Playing…"}</button>
          {:else if node.kind === "attackers"}
            <button type="button" class="go-btn btn-go attack" disabled={!selected.length || !attack} onclick={() => attack && take(attack)}>Attack</button>
            <button type="button" class="sub btn alt" disabled={!noAttack} onclick={() => noAttack && take(noAttack)}>No attack</button>
          {:else if pass}
            <button type="button" class="go-btn btn-go" onclick={() => take(pass)}>{describe(pass, node, puzzle)}</button>
          {/if}
        {/if}
      </div>
    </aside>
    {/if}

    <Arrows {table} {view} />

    {#if menu}
      <div class="menu popover" class:above={menu.above} style:left="{menu.x}px" style:top="{menu.y}px">
        {#each menu.options as o (o.index)}<button type="button" class="popover-item" onclick={() => take(o, menu.from)}>{describe(o, node, puzzle)}</button>{/each}
        {#if menu.tap !== undefined}<button type="button" class="popover-item" onclick={() => tapLand(menu.tap!)}>Tap for mana</button>{/if}
        <button type="button" class="close popover-item dim" onclick={() => (picked = { at: here, ids: selected, menu: null })}>Close</button>
      </div>
    {/if}
  </div>

  {#if !show}
  <Log {log} />
  {/if}
</div>


<style>
  /* Layout rules: "The play screen's top bar has one fixed height." */
  .topbar {
    display: flex;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    height: calc(var(--topbar) - 12px);
    box-sizing: border-box;
    border-bottom: 1px solid var(--line);
    margin-bottom: var(--space-1);
  }
  /* global: the title and the controls come from other components, which this component's scoped class can't reach. */
  .topbar > :global(:not(.notice)) {
    flex: none;
  }
  .notice {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: var(--text-meta);
    line-height: 1.3;
  }
  /* Layout rules: "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum" */
  /* The board's height cap, read here once: every height below (the table, the card widths' height caps, the hand and pile
     fills) starts from --room, never from the window's raw height. Below the cap it is the window less the top bar, so nothing changes size.
     Reveal's TS mirrors it in px(); a Reveal's --chrome is set on an ancestor and taken off where --room is used. */
  .arena {
    --room: min(100vh - var(--topbar), var(--board-max-h));
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--side-col);
    gap: var(--space-3);
    align-items: start;
  }
  /* Display mode has no log, so the table takes its column. */
  .arena.display {
    grid-template-columns: minmax(0, 1fr);
  }
  /* A split Reveal board has no rail. A lane of fixed width at its right edge mirrors play's rail: the opponent's piles at the
     top, the stack, yours at the bottom, all from the window alone. Its width is the stack card's or the buttons' (COUNT_W),
     whichever is wider: Reveal's TS mirrors it (`lane`) with the --space-2 gap and the --space-1 side padding (SPLIT_PAD). Change them together. */
  .compact .table {
    --pile: clamp(var(--split-pile-min), calc(var(--split-pile-fill) * (var(--room) + var(--topbar)) / 100), var(--split-pile-max));
    --stack-w: calc(var(--pile) * 0.9);
    --lane: max(var(--stack-w), var(--count-w));
    grid-template-columns: minmax(0, 1fr) var(--lane);
    gap: 0 var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-2);
    /* No slack to share: the cards are about 0.6 of play's, so the window-tall table would leave the rows (in card
       widths, from `fit`) room that played out as a gap in each half. The table is as tall as its rows, which only grow
       over the puzzle, so it still holds still. */
    min-height: 0;
  }
  /* The row is the board's, not the lane's content: contain: size keeps a deep stack from making the board taller. */
  .lane {
    contain: size;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  @media (max-width: 1200px) {
    .arena {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* The playmat: flat forest, darker toward a vignette, lit warm on the battlefield's midline (.centre::after), with a faint line where the halves meet.
     isolation keeps that glow's z-index -1 inside the table, behind the cards and above the felt. It sits here, not on .main: .main holds the choice, Lock in and the hand's
     hover, which must stay above the arrows (a sibling of .main). */
  /* The table fills the board's height (capped) whatever it holds, so the battlefield's cards resizing never moves the
     table's edges, your hand or the piles. It only grows when the cards are at their smallest and still don't fit.
     --room is the window under --topbar, capped at --board-max-h. */
  .table {
    position: relative;
    min-height: calc(var(--room) - var(--chrome, 0px));
    box-sizing: border-box;
    display: grid;
    /* The piles take their size from the window, like your hand, so the rail is three of them wide. */
    --pile: clamp(var(--pile-min), calc(var(--pile-fill) * (var(--room) + var(--topbar)) / 100), var(--pile-max));
    grid-template-columns: minmax(0, 1fr) max(var(--rail-min), calc(3 * var(--pile) + var(--space-4)));
    gap: 0 var(--space-3);
    padding: var(--space-1) var(--space-3) var(--space-2);
    border-radius: 14px;
    background:
      radial-gradient(ellipse 125% 95% at 50% 50%, transparent 52%, var(--board-vignette) 100%),
      var(--board-felt);
    color: var(--board-text);
    isolation: isolate;
    box-shadow: inset 0 0 0 1px var(--board-rim), inset 0 0 60px var(--board-inner-shade), 0 1px 2px var(--board-drop), 0 6px 18px var(--board-drop);
    user-select: none;
  }
  /* The battlefield's card width (--w) is the largest that fits both the board's width (--width) against its widest
     row (--cols) and the table above your hand against both sides' rows (--rows-you, --rows-opp), all in card widths
     from `fit`. The fixed term is the table's padding (top and bottom), the centre line's padding and its 28.4px (the
     hint's line plus 0.2px of slack) and both back rows' padding (--space-0 above and below each, four terms). Each term names
     the token its padding does, so a change to a padding changes its term in the same edit. --card-max
     only stops a huge window from stretching cards past the sharpness of Scryfall's normal images (488px wide, so
     244px at 2x). Your hand's card width (--hand) comes from the window alone, as in Arena, and its row (--hand-row)
     is the 62% of the card that shows above the table's edge (name, art and type line; the hover preview shows the
     rest), with .bottom's and .hand's padding. */
  .main {
    --hand: clamp(var(--hand-min), calc(var(--hand-fill) * (var(--room) + var(--topbar)) / 100), var(--hand-max));
    --hand-row: calc(var(--hand) * 680 / 488 * 0.62 + var(--space-2) + var(--space-1));
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  /* The Reveal's joined board gets --box as an exact splitWidth (x.9px), a split board's --width from bind:clientWidth,
     which rounds. Rounding the box too keeps the card width, so every row's height, the same across a split. Play has
     no --box and a whole-pixel --width: unchanged. */
  .side {
    --w: max(var(--card-min), min(var(--card-max), calc(min(var(--width), round(var(--box, var(--width)), 1px)) / var(--cols)), calc((var(--room) - var(--chrome, 0px) - (var(--space-1) + var(--space-2) + var(--space-1) * 2 + 28.4px + var(--space-0) * 4) - var(--hand-row)) / (var(--rows-you) + var(--rows-opp)))));
    --gap: calc(var(--w) * 0.14);
    --wfield: var(--w);
    display: flex;
    flex-direction: column;
  }
  /* Each side starts from its own rows (yours with the hand's row) and any room the width leaves is shared equally,
     so the opponent's half is only as tall as it needs and, since `fit`'s rows only grow, the centre line holds still.
     That room goes between each side's rows: creatures stay at the centre line, lands at the edges. */
  .opponent.side {
    flex: 1 1 calc(var(--w) * var(--rows-opp));
  }
  .opponent .front {
    margin-top: auto;
  }
  .expert .front {
    order: 1;
  }
  .expert .back {
    order: 2;
    margin-top: auto;
  }
  .expert.side {
    flex: 1 1 calc(var(--w) * var(--rows-you) + var(--hand-row));
  }
  /* The rows: cards hang from each side's outer edge and step toward the centre line. */
  .back,
  .front {
    display: flex;
    gap: var(--gap);
    min-height: calc(var(--w) * 680 / 488);
  }
  /* Both back rows hang their cards from the row's top: yours so the band under them is clear for the facts. */
  .back {
    align-items: flex-start;
    padding: var(--space-0) 0;
  }
  .front {
    justify-content: center;
  }
  .opponent .front {
    align-items: flex-start;
  }
  .expert .front {
    align-items: flex-end;
  }
  /* In combat each fight is a column of the same width on both sides of the line, so a blocker sits opposite its
     attacker; the creatures not in combat wait to the left. */
  .front.combat {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }
  .rest,
  .fights {
    display: flex;
    gap: var(--gap);
    align-items: inherit;
  }
  .rest {
    justify-content: flex-end;
  }
  .opponent .rest,
  .opponent .fights,
  .opponent .fight {
    align-items: flex-start;
  }
  .expert .rest,
  .expert .fights,
  .expert .fight {
    align-items: flex-end;
  }
  .fight {
    flex: none;
    display: flex;
    justify-content: center;
    gap: var(--gap);
    width: calc(var(--span) * var(--w));
  }
  .host {
    position: relative;
    padding-bottom: calc(var(--k) * var(--w) * 0.2);
  }
  .top {
    position: relative;
    z-index: 1;
  }
  /* The target chip hangs under its attacker (a fight's, or one just selected), so no row keeps room for it. */
  .aim {
    position: absolute;
    top: 100%;
    left: 50%;
    z-index: 3;
    display: flex;
    translate: -50% 2px;
    white-space: nowrap;
    border: 1px solid var(--hint-line);
    border-radius: var(--radius-pill);
    background: var(--hint-bg);
    color: var(--hint-ink);
    font-size: var(--text-badge);
    overflow: hidden;
  }
  .aim-pick {
    all: unset;
    display: flex;
    align-items: center;
    min-height: calc(var(--space-4) + var(--space-2));
    cursor: pointer;
    padding: 0 var(--space-1);
  }
  .aim-pick:focus-visible {
    outline: 2px solid var(--board-focus);
    outline-offset: -2px;
  }
  .aim-pick[aria-pressed="true"] {
    background: var(--atk);
    color: var(--attack-ink);
    font-weight: 600;
  }
  .aim.fixed {
    padding: 0 var(--space-1);
  }
  .attachment {
    position: absolute;
    left: 0;
    top: calc(var(--j) * var(--w) * 0.2);
  }
  /* An attacker steps forward into the centre line's strip, stopping short of the line (the strip is 40px, half each
     side), under a red chevron that points the way. Nothing else moves, and no row keeps room for it. */
  .attacking {
    --toward: -1;
  }
  .opponent .attacking {
    --toward: 1;
  }
  .attacking {
    translate: 0 calc(var(--toward) * min(var(--w) * 0.3, 1.1rem));
  }
  .attacking::before {
    content: "";
    position: absolute;
    left: 50%;
    z-index: 2;
    width: 1.7rem;
    height: 0.65rem;
    translate: -50% 0;
    background: var(--board-chevron);
    clip-path: polygon(50% 0, 100% 70%, 100% 100%, 50% 30%, 0 100%, 0 70%);
    filter: drop-shadow(0 0 4px var(--atk));
  }
  .expert .attacking::before {
    top: -0.85rem;
  }
  .opponent .attacking::before {
    bottom: -0.85rem;
    rotate: 180deg;
  }

  /* The strip holds a one-line hint (28.2px) between --space-1 paddings, but the hint is empty at priority, at the end and mid-run.
     Without the reserved height the two halves would jump 28px whenever an attackers or choice prompt appeared. */
  .centre {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-1) 0;
    min-height: calc(28.2px + var(--space-1) * 2);
  }
  .centre::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--board-highlight) 35%, transparent) 20%, color-mix(in srgb, var(--board-highlight) 35%, transparent) 80%, transparent);
  }
  /* The warm glow is centred on the battlefield's midline and sized from the battlefield (--width is .main's), never the table, so it
     doesn't drift with the rail. z-index -1 puts it behind every card inside .table's isolated stack. */
  .centre::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 50%;
    z-index: -1;
    width: var(--width);
    height: calc((var(--room) - var(--chrome, 0px)) * 0.68);
    translate: -50% -50%;
    background: radial-gradient(closest-side, var(--board-warmth), transparent);
    pointer-events: none;
  }
  /* In combat the fights fill the strip's middle, so the hint moves to its right end, clear of a stepping attacker. */
  .centre.combat {
    align-items: flex-end;
    padding-right: var(--space-4);
  }
  /* Layout rules: "The play screen's actions have fixed places." */
  .hint {
    position: relative;
    white-space: nowrap; /* one line, so the strip never grows (see .centre) */
  }
  .choice {
    position: absolute;
    top: 100%;
    left: 50%;
    z-index: 60;
    translate: -50% 0;
  }

  /* The rail at the right edge: the opponent's piles at the top, the stack, your piles above the phase button. */
  .rail {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-1);
  }
  /* Never taller than the room the piles leave (min-height 0), so a deep stack overhangs the piles below rather than
     moving them. min-height alone doesn't do that: the rail sits in an auto-height grid row, so the stack's own height
     would still size it. contain: size takes the content out of that sizing. */
  .middle {
    position: relative;
    flex: 1;
    min-height: 0;
    contain: size;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  /* Layout rules: "The play screen's actions have fixed places." The phase button: Arena's place at the bottom
     right, in the display face. */
  .go {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: stretch;
    gap: var(--space-2);
    padding-bottom: var(--space-1);
    /* One height whatever it holds (Continue on three lines, Attack and No attack, Other actions, nothing), so the zones
       above it never move between frames. Its content hangs from the bottom, where the button always sat. */
    height: var(--action-box);
  }
  /* Layout rules: "The play screen's actions have fixed places." On the midline where the hint sits, out of
     flow so appearing never moves a card. At the end of the turn it is all there is to do, so it is the phase
     button's gold, larger, and pulses. */
  .lock-centre {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 61;
    translate: -50% -50%;
    padding: var(--space-3) var(--space-6) var(--space-3);
    font-size: var(--text-banner);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 2px var(--action-edge), 0 0 0 3.5px var(--action-ring), 0 0 30px 8px var(--action-glow);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .lock-centre {
      animation: none;
    }
  }
  .others summary {
    list-style: none;
    text-align: center;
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

  /* Upright and whole in the rail's middle, between the piles, as large as that space allows: beside the board, so it
     never covers a card at any window size, and out of flow, so it never moves anything. */
  .preview {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 100;
    max-width: 100%;
    max-height: 100%;
    translate: -50% -50%;
    border-radius: 4.5% / 3.2%;
    box-shadow: 0 10px 40px var(--shadow-solid);
    pointer-events: none;
  }
</style>
