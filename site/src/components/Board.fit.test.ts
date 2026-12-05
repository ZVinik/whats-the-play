import { unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { choose, start } from "../lib/walk";
import { card, info, land, node, puzzle, view } from "../test/fixture";
import type { ViewCard } from "../lib/puzzle";
import { app, cleanup, render, target } from "../test/board";
import source from "./Board.svelte?raw";
import stackSource from "./Stack.svelte?raw";

afterEach(cleanup);

describe("Board edges", () => {
  // Each land its own pile, one card wide; a Relic is a back-row permanent that is neither land nor creature.
  const edges = (lands: number, relics: number) => {
    const names = Array.from({ length: lands }, (_, i) => `Land ${i}`);
    const cards = Object.fromEntries([...names.map((n) => [n, { ...info(n), land: true }]), ["Relic", info("Relic")]]);
    const battlefield = [...names.map((n, i) => land(i + 1, n)), ...Array.from({ length: relics }, (_, i) => land(50 + i, "Relic"))];
    return puzzle([node(0, "end", view({ expert: { battlefield } }))], { cards });
  };
  const cols = (lands: number, relics: number, last = false) => {
    render([], edges(lands, relics));
    const n = Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--cols"));
    if (!last) {
      unmount(app);
      target.remove();
    }
    return n;
  };

  it("the life emblem sits in the back row's centre column, between the lands and the rest, never in their flow", () => {
    render([], edges(2, 1));
    for (const seat of ["expert", "opponent"]) {
      const life = target.querySelector(`.${seat} .back .life`)!;
      const column = life.closest(".edge")!;
      expect(life.closest(".lands, .others, .bottom")).toBeNull();
      expect([...column.parentElement!.children].map((e) => e.className.split(" ")[0])).toEqual(["lands", "edge", "others"]);
    }
  });

  it("land piles squeeze into their half and never shrink the cards; the rest of the row counts at full width, twice", () => {
    expect(cols(5, 0)).toBeCloseTo(cols(1, 0)); // five piles overlap where one fits
    const relics = cols(1, 5);
    expect(relics).toBeCloseTo(2 * (5 + 4 * 0.14) + 1.72 + 2 * 0.14 + 0.1); // both halves as wide as the Relics' half
    expect(cols(5, 5, true)).toBeCloseTo(relics);
  });

  it("each land pile sits in a slot of its own, which is what lets the piles overlap when their half is full", () => {
    render([], edges(3, 0));
    const lands = target.querySelector(".expert .back .lands")!;
    expect([...lands.children].map((e) => [e.className.split(" ")[0], e.querySelectorAll("[data-card]").length])).toEqual([["slot", 1], ["slot", 1], ["slot", 1]]);
  });

  it("each side's rows in card widths are its own battlefield and a gap between its rows: no fixed room, no hand", () => {
    render([], puzzle([node(0, "end", view())]));
    const rows = (seat: string) => Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue(`--rows-${seat}`));
    const FRAME = 680 / 488;
    // Your back row's card and the band under it, the opponent's backs and facts column, each front row's card, and
    // the 0.25 gap between each side's lands and creatures. The opponent's half is only as tall as their board.
    expect(rows("you")).toBeCloseTo(FRAME + 0.3 + 0.25 + FRAME);
    expect(rows("opp")).toBeCloseTo(0.5 + 0.98 + 0.25 + FRAME);
  });

  // Node 0 shows `now` and offers two moves: option 0 reaches `later`, option 1 an end showing `now` again.
  const later = (now: ViewCard[], then: ViewCard[]) => {
    const cards = { Mountain: { ...info("Mountain"), land: true } };
    const pass = [[0, { action: "pass" }, 1], [1, { action: "pass" }, 2]] as [number, { action: string }, number][];
    return puzzle([node(0, "priority", view({ expert: { battlefield: now } }), pass), node(1, "end", view({ expert: { battlefield: then } })), node(2, "end", view({ expert: { battlefield: now } }))], { cards });
  };
  const style = (name: string, sel = ".main") => Number(target.querySelector<HTMLElement>(sel)!.style.getPropertyValue(name));

  it("the rows hold the tallest board anywhere in the puzzle, so an Equipment attaching later changes no size", () => {
    const p = later([card(4, "Bears")], [card(4, "Bears"), land(50, "Mail", { attached_to: 4 })]);
    const r = render([], p);
    const before = style("--rows-you");
    expect(before).toBeCloseTo(2 * (680 / 488) + 0.3 + 0.25 + 0.2); // counts the Mail's strip before it attaches
    r.walk = choose(r.walk, 0);
    expect(style("--rows-you")).toBeCloseTo(before);
  });

  it("combat takes no row height on either side: an attacker steps into the centre line's strip, not into kept room", () => {
    const rows = (combat: { attacker: number; blockers: number[] }[]) => {
      render([], puzzle([node(0, "end", view({ expert: { battlefield: [card(4, "Bears")] }, opponent: { battlefield: [card(20, "Wolf")] }, combat }))]));
      const n = [style("--rows-you"), style("--rows-opp")];
      unmount(app);
      target.remove();
      return n;
    };
    const calm = rows([]);
    expect(rows([{ attacker: 4, blockers: [20] }])).toEqual(calm);
    render([], edges(1, 0)); // for afterEach
  });

  it("your emblem's column holds the tallest pile the puzzle reaches, so a pile growing moves neither your lands nor the emblem", () => {
    const r = render([], later([land(1)], [land(1), land(2), land(3), land(4)]));
    const before = style("--edge-h", ".expert .edge");
    expect(before).toBeCloseTo(680 / 488 + 3 * 0.11 + 0.3);
    r.walk = choose(r.walk, 0);
    expect(style("--edge-h", ".expert .edge")).toBeCloseTo(before);
  });

  it("the width holds the puzzle's widest row from the start, so a play never changes the card size", () => {
    const alone = cols(2, 0);
    const p = edges(2, 0);
    const narrow = p.nodes[0].state;
    const pass = (a: number, b: number) => [[0, { action: "pass" }, a], [1, { action: "pass" }, b]] as [number, { action: string }, number][];
    p.nodes = [node(0, "priority", narrow, pass(1, 3)), node(1, "priority", edges(2, 4).nodes[0].state, pass(2, 3)), node(2, "end", narrow), node(3, "end", narrow)];
    const r = render([], p);
    const at = () => Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--cols"));
    const before = at();
    expect(before).toBeGreaterThan(alone); // node 0 is sized for the four Relics option 0 reaches
    r.walk = choose(r.walk, 0);
    expect(at()).toBeCloseTo(before);
    r.walk = choose(r.walk, 0);
    expect(at()).toBeCloseTo(before);
  });

  it("both halves of each back row pack toward the emblem: lands to its left end, the rest from its right", () => {
    render([], edges(2, 1));
    for (const seat of ["expert", "opponent"]) {
      const pack = (half: string) => target.querySelector(`.${seat} .back .${half}`)!.getAttribute("data-pack");
      expect([pack("lands"), pack("others")]).toEqual(["end", "start"]);
    }
  });

  it("your facts band sits below your tallest back-row card, so a taller pile lowers the emblem and covers no strip", () => {
    const rows = (copies: number) => {
      const battlefield = Array.from({ length: copies }, (_, i) => land(i + 1, "Land 0"));
      render([], puzzle([node(0, "end", view({ expert: { battlefield } }))], { cards: { "Land 0": { ...info("Land 0"), land: true } } }));
      const n = Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--rows-you"));
      unmount(app);
      target.remove();
      return n;
    };
    const one = rows(1);
    expect(rows(4)).toBeCloseTo(one + 3 * 0.11); // three more bottom strips; the band under them keeps its height
    render([], edges(1, 0)); // for afterEach
  });
});

// A Reveal board sits under the page's bar, a head and a captions block: it passes their height as --chrome, which the table's
// height and its card width's height cap take off (so the hand shows whole). Play sets none, so nothing changes there.
describe("Board in a Reveal's window", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  const stackStyle = stackSource.match(/<style>([\s\S]*)<\/style>/)![1];
  it("takes --chrome off the table's height and the card width's height cap, defaulting to none", () => {
    expect(style).toMatch(/\.table\s*\{[^}]*min-height:\s*calc\(var\(--room\) - var\(--chrome, 0px\)\)/);
    expect(style).toMatch(/\.side\s*\{[^}]*var\(--room\) - var\(--chrome, 0px\)/);
  });
  // At stop 2->3 of a stacked split (a real puzzle at 1280x720) the Expert's board grew 664 -> 731px: a spell on the stack made
  // .stack-cards 192px, taller than the 177px of rail the table's chrome-reduced height left it, and an auto-height row
  // grows to its rail's content. The stack's width cap assumed a window-tall table, so it must take --chrome off too.
  it("the stack's card width takes --chrome off the window height, as the table does", () => {
    expect(stackStyle).toMatch(/\.stack-cards\s*\{[^}]*var\(--room\) - var\(--chrome, 0px\) - var\(--action-box\) - \(var\(--space-1\) \+ var\(--space-2\) \+ var\(--space-1\)\) - 7rem/);
  });
  it("a split board's table is as tall as its rows, and its stack is centred between the piles", () => {
    expect(style).toMatch(/\.compact \.table\s*\{[^}]*min-height:\s*0/);
    expect(stackStyle).toMatch(/\.lane-stack > :first-child\s*\{[^}]*margin-top:\s*auto/);
    expect(stackStyle).toMatch(/\.lane-stack > :last-child\s*\{[^}]*margin-bottom:\s*auto/);
  });
});

// Your hand keeps one card width at any count (Arena), and overlaps by a negative margin when the row can't hold it, as the
// opponent's backs do. 100% would be circular on the shrink-to-fit .hand, so the row is measured with --width.
describe("your hand's size", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("is --hand whatever the count, and overlaps instead of shrinking", () => {
    expect(style).toMatch(/\.expert \.hand\s*\{[^}]*--w:\s*var\(--hand\);/);
    expect(style).toMatch(/\.expert \.hand\s*\{[^}]*--m:\s*min\(8px, calc\(\(var\(--width\) - var\(--space-3\) - var\(--count\) \* var\(--hand\)\) \/ \(var\(--count\) - 1\)\)\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.fan\s*\{[^}]*margin-left:\s*var\(--m\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.apart\s*\{[^}]*margin-left:\s*calc\(var\(--m\) \+ var\(--space-3\)\)/);
  });
});

// The Reveal holds still at a split: the joined board's --box is Reveal's exact splitWidth, while a split board's --width
// comes from bind:clientWidth, which rounds. Rounding the box the same way keeps the card width (and every row's height)
// identical across a split. And a deep stack must not size the rail's auto-height row, or a stacked board grows.
describe("the Reveal holds still", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("rounds the joined board's --box to whole pixels, as clientWidth rounds a split board's width", () => {
    expect(style).toMatch(/\.side\s*\{\s*--w:[^;]*min\(var\(--width\), round\(var\(--box, var\(--width\)\), 1px\)\)/);
  });
  it("keeps the stack out of the rail's row height", () => {
    expect(style).toMatch(/\.middle\s*\{[^}]*contain:\s*size;/);
  });
});
