import "./resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Board from "../components/Board.svelte";
import Reveal from "../components/Reveal.svelte";
import { frames } from "../lib/play";
import type { Puzzle } from "../lib/puzzle";
import { choose, current, start, type Walk } from "../lib/walk";
import { card, fixture, manaPuzzle, node, puzzle, view } from "./fixture";

// Temporary (plan 8b): pins the rendered DOM of the site before the split, so each task can prove it changed nothing.
// Deleted in Task 9. Run with DOM_GATE=1; `-u` rewrites the snapshots, which live in the plan's ledger folder.
const DIR = "../../../.superpowers/sdd/2026-12-03-plan-8b-site-split/dom/";

// A walker, not the HTML getter the safety test bans. Whitespace in text nodes is kept: a change between inline
// elements moves pixels. `inert` is set as a property by Svelte and jsdom never reflects it.
function serialise(n: Node, depth = 0): string {
  const pad = "  ".repeat(depth);
  // An empty text node is a Svelte block anchor (an {#if} or {#each} branch ends in one), like the comments dropped below: it has no box.
  if (n.nodeType === Node.TEXT_NODE) return n.textContent === "" ? "" : `${pad}${JSON.stringify(n.textContent)}\n`;
  if (!(n instanceof HTMLElement)) return "";
  const attrs = [...n.attributes].map((a): [string, string] => [a.name, a.name === "class" ? a.value.split(/\s+/).filter((c) => c && !c.startsWith("svelte-")).join(" ") : a.value]);
  if ((n as HTMLElement & { inert?: boolean }).inert) attrs.push(["inert", ""]);
  const shown = attrs.filter(([k, v]) => k !== "class" || v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const open = `${pad}<${n.localName}${shown.map(([k, v]) => ` ${k}=${JSON.stringify(v)}`).join("")}>\n`;
  return open + [...n.childNodes].map((c) => serialise(c, depth + 1)).join("");
}

let target: HTMLElement;
let app: object;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  unmount(app);
  target.remove();
  vi.useRealTimers();
});

// The opening run's next step is armed by an effect that re-arms only after a flush, and it never waits for a click.
function settle() {
  flushSync();
  for (let i = 0; i < 500 && vi.getTimerCount(); i++) {
    vi.runOnlyPendingTimers();
    flushSync();
  }
}

type Props = Record<string, unknown>;
function mountBoard(p: Puzzle, path: number[], extra: Props = {}) {
  const held = new SvelteMap<string, unknown>([["walk", path.reduce(choose, start(p))]]);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Board, {
    target,
    props: {
      get walk() { return held.get("walk") as Walk; },
      set walk(w: Walk) { held.set("walk", w); },
      onlock: () => {},
      ...extra,
    },
  });
  settle();
}
const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const cardEl = (id: number) => target.querySelector(`[data-card="${id}"]`)!;

// Depth-first, an option's child before its siblings, so the walk reaches deep states within the cap.
function paths(p: Puzzle, cap = 30): number[][] {
  const out: number[][] = [];
  const go = (w: Walk) => {
    if (out.length >= cap) return;
    out.push(w.path);
    for (const o of current(w).options) go(choose(w, o.index));
  };
  go(start(p));
  return out;
}

describe.runIf(!!import.meta.env.DOM_GATE)("DOM gate", () => {
  for (const path of paths(fixture)) {
    it(`play ${path.join("-") || "root"}`, async () => {
      mountBoard(fixture, path);
      await expect(serialise(target)).toMatchFileSnapshot(`${DIR}play-${path.join("-") || "root"}.html`);
    });
  }

  // Opens a pile and checks it did open: a selector that matched nothing must fail here, not as a vague TypeError.
  const openPile = (zone: string) => {
    const pile = target.querySelector(`button.pile[data-zone="${zone}"]`);
    expect(pile, zone).not.toBeNull();
    click(pile);
    expect(pile!.getAttribute("aria-expanded")).toBe("true");
  };

  it("opponent graveyard list open", async () => {
    mountBoard(fixture, []);
    openPile("opponent-graveyard");
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}opp-graveyard.html`);
  });

  // The fixture's piles are empty at every node, so the card rows of an open list need a board of their own.
  it("non-empty graveyard list open", async () => {
    const v = view({ expert: { graveyard: [card(30, "Shock"), card(31, "Bears")] } });
    mountBoard(puzzle([node(0, "end", v)], { cards: fixture.cards }), []);
    openPile("expert-graveyard");
    expect(target.querySelectorAll(".zone-cards [data-card]").length).toBe(2);
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}graveyard-open.html`);
  });

  it("option menu open", async () => {
    // The fixture has no card with two options, so a card of its own with a cast and an activation.
    const end = node(1, "end", view());
    mountBoard(puzzle([node(0, "priority", view({ expert: { hand: [card(3, "Shock")] } }), [[0, { action: "cast", card: 3, face: "Shock" }, 1], [1, { action: "activate", card: 3, ability: "{T}: Shock." }, 1]]), end], { cards: fixture.cards }), []);
    click(cardEl(3).querySelector("button"));
    expect(target.querySelector(".menu")).not.toBeNull();
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}menu.html`);
  });

  it("hovered card preview", async () => {
    mountBoard(fixture, []);
    cardEl(4).dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}hover.html`);
  });

  it("mana puzzle root", async () => {
    mountBoard(manaPuzzle, []);
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}mana-root.html`);
  });

  it("mana puzzle after a land is tapped", async () => {
    mountBoard(manaPuzzle, []);
    click(cardEl(5).querySelector("button"));
    await expect(serialise(target)).toMatchFileSnapshot(`${DIR}mana-tapped.html`);
  });

  const expert = frames(fixture, fixture.expert_path, 0);
  for (const [name, extra] of [["display", {}], ["compact", { compact: true, box: 600, differs: ["expert-graveyard"] }]] as const) {
    expert.forEach((frame, i) => {
      it(`${name} frame ${i}`, async () => {
        mountBoard(fixture, [], { show: { frame, animate: false }, ...extra });
        await expect(serialise(target)).toMatchFileSnapshot(`${DIR}${name}-${String(i).padStart(3, "0")}.html`);
      });
    });
  }

  const other = paths(fixture)[8];
  for (const [name, path] of [["expert", fixture.expert_path], ["other", other]] as const) {
    it(`reveal ${name}`, async () => {
      const walk: Walk = { ...start(fixture), path };
      target = document.body.appendChild(document.createElement("div"));
      app = mount(Reveal, { target, props: { walk, speed: "Fast", children: createRawSnippet(() => ({ render: () => "<h1>Page title</h1>" })) } });
      settle();
      await expect(serialise(target)).toMatchFileSnapshot(`${DIR}reveal-${name}.html`);
    });
  }
});
