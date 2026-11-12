import "../test/resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import * as motion from "../lib/motion";
import { SPEEDS, type Speed } from "../lib/play";
import { beatOf, LOCKED, MATCHED, MERGED, SPLIT, timeline, UNTIMED } from "../lib/reveal";
import { start, type Walk } from "../lib/walk";
import { card, fixture, info, movedPlay, node, puzzle, view } from "../test/fixture";
import Reveal, { clip, FLOOR, lane, NARROW, rail, SIDE, splitWidth, stacks } from "./Reveal.svelte";
import source from "./Reveal.svelte?raw";
import branches from "./Branches.svelte?raw";
import tokenCss from "../tokens.css?raw";

// Only `snap` is watched: Board calls it for a slide and for nothing else, so a call means a beat animated.
vi.mock("../lib/motion", async (orig) => {
  const m = await orig<typeof import("../lib/motion")>();
  return { ...m, snap: vi.fn(m.snap) };
});

let target: HTMLElement;
let app: { measure: (w: number, floor?: number, wide?: boolean) => void };
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  unmount(app);
  target.remove();
  vi.useRealTimers();
  vi.mocked(motion.snap).mockClear();
});

const title = createRawSnippet(() => ({ render: () => "<h1>Page title</h1>" }));
function render(path: number[], p = fixture, speed: Speed = "Fast") {
  const walk: Walk = { ...start(p), path };
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Reveal, { target, props: { walk, speed, children: title } }) as unknown as typeof app;
  flushSync();
  return timeline(p, path);
}
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
// Next plays to the next stop when paused and lands on it at once when playing, so a jump to it is one or two clicks.
const toNext = () => {
  click(button("Next"));
  if (button("Pause")) click(button("Next"));
};
const beat = () => Number(target.querySelector(".reveal")!.getAttribute("data-beat"));
const boards = () => [...target.querySelectorAll(".reveal-board")];
const titles = () => boards().map((b) => b.querySelector("h2")!.textContent);
const heads = () => boards().map((b) => b.querySelector(".board-head")!.textContent!);
// The graph's rows carry each beat's notes as their label.
const graphLabels = () => [...target.querySelectorAll(".graph [aria-label]")].map((e) => e.getAttribute("aria-label")!);
const results = () => [...target.querySelectorAll(".decisions .result")].map((e) => e.textContent);
const advance = (ms: number) => {
  vi.advanceTimersByTime(ms);
  flushSync();
};

// The expert casts Bears (steps: cast, resolve) and passes; you pass at once. Both then play main 2 and the end step, so the
// lines have step beats between their stops.
const bears = card(4, "Grizzly Bears");
const late = () => [
  { kind: "phase" as const, diff: { phase: "MAIN2", opponent: { life: 19 } } },
  { kind: "phase" as const, diff: { phase: "END_OF_TURN", opponent: { life: 18 } } },
];
const stepped = puzzle(
  [
    node(0, "priority", view({ expert: { hand: [bears] } }), [[0, { action: "cast", card: 4 }, 1], [1, { action: "pass" }, 3]]),
    node(1, "priority", view({ expert: { battlefield: [bears] } }), [[0, { action: "pass" }, 2], [1, { action: "pass" }, 2]]),
    node(2, "end", view({ phase: "END_OF_TURN", expert: { battlefield: [bears] }, opponent: { life: 18 } })),
    node(3, "end", view({ phase: "END_OF_TURN", expert: { hand: [bears] }, opponent: { life: 18 } })),
  ],
  { cards: { "Grizzly Bears": info("Grizzly Bears") }, expert_path: [0, 0] },
);
stepped.nodes[0].options[0].steps = [
  { kind: "cast", diff: { stack: [{ name: "Grizzly Bears", controller: "expert", targets: [] }], expert: { hand: [] } }, player: "expert", card: 4 },
  { kind: "resolve", diff: { stack: [], expert: { battlefield: [bears] } }, card: 4 },
];
stepped.nodes[0].options[1].steps = late();
stepped.nodes[1].options[0].steps = late();

describe("Reveal", () => {
  it("shows one board, Both of you, then splits into Your turn and Expert's turn", () => {
    render([1, 1, 0]);
    expect(titles()).toEqual(["Both of you"]);
    toNext();
    expect(titles()).toEqual(["Both of you"]); // the decision board, still joined
    toNext();
    expect(titles()).toEqual(["Your turn", "Expert's turn"]);
    expect(results()).toContain("Only the expert");
  });

  it("plays at the chosen speed and stops at a stop", () => {
    render([1, 1, 0]);
    expect(beat()).toBe(0);
    advance(SPEEDS.Fast);
    expect(beat()).toBe(1);
    expect(button("Play")).not.toBeNull();
    advance(10 * SPEEDS.Fast);
    expect(beat()).toBe(1);
  });

  it("starts paused on a lone beat, and Restart does too, so it never steps past the end; a decision board at beat 0 still plays", () => {
    const lone = puzzle([node(0, "end", view())], { expert_path: [] });
    const t = render([], lone);
    expect(t.beats).toHaveLength(1);
    expect(button("Play")).not.toBeNull();
    advance(10 * SPEEDS.Fast);
    expect(beat()).toBe(0);
    expect(titles()).toEqual(["Both of you"]);
    click(button("Restart"));
    expect(button("Play")).not.toBeNull();
    advance(10 * SPEEDS.Fast);
    expect(beat()).toBe(0);
  });

  it("names each split board's count buttons by whose pile and how many", () => {
    render([1, 1, 0]);
    toNext();
    toNext();
    const names = [...target.querySelectorAll(".counts .count")].map((e) => e.getAttribute("aria-label"));
    expect(names.slice(0, 3)).toEqual(["The opponent's library: 30", "The opponent's graveyard: 0", "The opponent's exile: 0"]);
    expect(names).toContainEqual(expect.stringMatching(/^Your graveyard: /));
  });

  it("Next and Back jump between stops; Restart goes to the start and plays", () => {
    const t = render([1, 1, 0]);
    const stops = t.beats.flatMap((b, i) => (b.pause === "stop" ? [i] : []));
    toNext();
    expect(beat()).toBe(stops.find((i) => i > 0));
    toNext();
    click(button("Back"));
    expect(beat()).toBe(stops.find((i) => i > 0));
    click(button("Back"));
    expect(beat()).toBe(0);
    toNext();
    click(button("Restart"));
    expect(beat()).toBe(0);
    expect(button("Pause")).not.toBeNull();
    advance(SPEEDS.Fast);
    expect(beat()).toBe(1);
  });

  it("Next plays through the step beats to the next stop, each drawn in turn; playing, it lands on the stop at once", () => {
    const t = render([1], stepped);
    const stops = t.beats.flatMap((b, i) => (b.pause === "stop" ? [i] : []));
    const from = stops.at(-2)!; // the split stop; the joined decision board and the beat before it stop earlier
    const to = stops.at(-1)!;
    expect(to - from).toBeGreaterThan(1); // step beats between the two stops
    click(button("Pause"));
    while (beat() < from) toNext(); // the earlier stops
    expect(button("Play")).not.toBeNull();
    click(button("Next"));
    expect(beat()).toBe(from);
    expect(button("Pause")).not.toBeNull();
    vi.mocked(motion.snap).mockClear();
    const seen: number[] = [];
    for (let i = 0; i < 20 && beat() < to; i++) {
      advance(SPEEDS.Fast);
      seen.push(beat());
    }
    // A hold lingers past one tick, so a beat can be seen more than once.
    expect([...new Set(seen)]).toEqual(Array.from({ length: to - from }, (_, i) => from + i + 1));
    expect(vi.mocked(motion.snap)).toHaveBeenCalled();
    expect(button("Play")).not.toBeNull();
    click(button("Back"));
    expect(beat()).toBe(from);
    click(button("Next"));
    click(button("Next"));
    expect(beat()).toBe(to);
  });

  it("a dot in the branch graph jumps there at once and pauses", () => {
    render([1, 1, 0]);
    advance(0);
    target.querySelector('.hit[data-row="3"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(beat()).toBe(3);
    expect(button("Play")).not.toBeNull();
    expect(motion.snap).not.toHaveBeenCalled();
  });

  it("the graph scrolls to the current stop after a jump but not under a drag", () => {
    render([1, 1, 0]);
    const scroller = target.querySelector<HTMLElement>(".scroller")!;
    let top = 0;
    Object.defineProperties(scroller, { clientHeight: { value: 60 }, scrollTop: { get: () => top, set: (v) => (top = v) } });
    const svg = target.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ top: 0, left: 0, width: 200, height: 400, right: 200, bottom: 400, x: 0, y: 0, toJSON() {} });
    svg.setPointerCapture = () => {}; // jsdom has none, and a drag needs it
    const press = (type: string, row: number) => svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 108, clientY: 18 + 34 * row, button: 0 }));
    press("pointerdown", 0);
    press("pointermove", 4);
    flushSync();
    expect(beat()).toBe(4);
    expect(top).toBe(0);
    press("pointerup", 6);
    flushSync();
    expect(top).toBeGreaterThan(0);
  });

  it("the table's chips are plain text: clicking one moves nothing (the graph's dots move the boards)", () => {
    const path = [1, 1, 0];
    render(path);
    expect(target.querySelectorAll(".decisions button").length).toBe(0);
    click(target.querySelector(".decisions .chip")!);
    expect(beat()).toBe(0);
  });

  // jsdom has no Web Animations, so a slide can't be seen; Board only asks for one (`snap`) when it is told to animate.
  it("animates a beat the timer advances, and no jump", () => {
    const path = [1, 1, 0];
    render(path);
    expect(motion.snap).not.toHaveBeenCalled();
    advance(SPEEDS.Fast);
    const timed = vi.mocked(motion.snap).mock.calls.length;
    expect(timed).toBeGreaterThan(0);
    toNext();
    click(button("Back"));
    expect(vi.mocked(motion.snap).mock.calls.length).toBe(timed);
  });

  it("a fully matched turn never splits and says so", () => {
    const t = render(fixture.expert_path);
    for (let i = 0; i < t.beats.length; i++) {
      expect(boards().length).toBe(1);
      toNext();
    }
    expect(boards().length).toBe(1);
    expect(graphLabels().some((l) => l.includes(MATCHED))).toBe(true);
  });

  it("merges back into one board where the lines meet", () => {
    render([0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
    for (let i = 0; i < 10 && beat() < 2; i++) toNext();
    expect(beat()).toBe(2);
    expect(titles()).toEqual(["Both of you"]);
    expect(boards().length).toBe(1);
    expect(graphLabels().some((l) => l.includes(MERGED))).toBe(true);
  });

  it("labels: You locked in here, Timing not recorded", () => {
    const p = { ...fixture, timing: { "1": ["main1", "main2"] } };
    const t = render([1], p);
    const seen = new Set<string>();
    for (let i = 0; i < t.beats.length; i++) {
      heads().forEach((h, k) => k && seen.add(h));
      toNext();
    }
    expect(heads()[0]).toContain("Your turn");
    expect(heads()[0]).toContain(LOCKED);
    expect([...seen].join()).toContain(UNTIMED);
  });

  it("keeps the page title and the puzzle as a crumb, not a pill", () => {
    render([1, 1, 0]);
    const bar = target.querySelector(".reveal .topbar")!;
    expect(bar.textContent).toContain("Page title");
    const crumb = bar.querySelector(".crumb")!;
    expect(crumb.textContent).toMatch(/^TST-001 · Turn \d+, /);
    expect(crumb.classList.contains("pill")).toBe(false);
    expect(crumb.getAttribute("title")).toBe(crumb.textContent);
    expect([...bar.querySelectorAll(".pill")].some((p) => p.textContent!.includes("TST-001"))).toBe(false);
  });

  it("a reveal board has no card buttons", () => {
    render([1, 1, 0]);
    toNext();
    toNext(); // past the joined decision board
    expect(boards().length).toBe(2);
    expect(target.querySelector(".reveal-board [data-card] button")).toBeNull();
  });

  it("the split stop says Lines split here, on both heads, at that stop only", () => {
    render([1, 1, 0]);
    expect(heads().join()).not.toContain(SPLIT);
    toNext();
    expect(heads().join()).not.toContain(SPLIT); // the joined decision board
    toNext();
    expect(heads().map((h) => h.includes(SPLIT))).toEqual([true, true]);
    toNext();
    expect(boards().length).toBe(2);
    expect(heads().join()).not.toContain(SPLIT);
  });

  it("while split, each board shows only its own tags", () => {
    const p = { ...fixture, timing: { "1": ["main1", "main2"] } };
    const t = render([1], p);
    let both = 0;
    for (let i = 0; i < t.beats.length; i++) {
      if (boards().length === 2) {
        const [mine, theirs] = heads();
        expect(mine).not.toContain(UNTIMED);
        expect(theirs).not.toContain(LOCKED);
        both += Number(mine.includes(LOCKED)) + Number(theirs.includes(UNTIMED));
      }
      toNext();
    }
    expect(both).toBeGreaterThan(0);
  });

  it("the side column holds only the graph (and the preview): no note box", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).not.toMatch(/\.note\b/);
    const t = render([1, 1, 0]);
    for (let i = 0; i < t.beats.length; i++) {
      expect(target.querySelector(".side-col .note")).toBeNull();
      expect([...target.querySelector(".side-col")!.children].map((e) => e.classList[0])).toEqual(["graph"]);
      toNext();
    }
  });

  it("the side column is the same element, joined and split", () => {
    render([1, 1, 0]);
    const col = target.querySelector(".side-col");
    expect(col).not.toBeNull();
    expect(target.querySelector(".stage > .side-col")).toBe(col);
    toNext();
    toNext();
    expect(boards().length).toBe(2);
    expect(target.querySelector(".side-col")).toBe(col);
  });

  it("board heads and captions have fixed heights; past 2 captions, +N more, focusable", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.board-head\s*\{[^}]*(?<![-\w])height:/);
    expect(style).toMatch(/\.board-head\s*\{[^}]*white-space:\s*nowrap/);
    expect(style).toMatch(/\.captions\s*\{[^}]*(?<![-\w])height:/);
    expect(style).toMatch(/\.captions\s*\{[^}]*height:\s*34px/);
    expect(clip(["a", "b"])).toEqual(["a", "b"]);
    expect(clip(["a", "b", "c", "d", "e"])).toEqual(["a", "+4 more"]);
    // What a resolution did beats the line that says it resolved (the stack lane shows that), but only when lines fold.
    const trigger = ["Patient Instructor's trigger resolves", "You drew Island", "You discarded Island", "Your Human Soldier was created"];
    expect(clip(trigger)).toEqual(["You drew Island", "+2 more"]);
    expect(clip(trigger.slice(0, 2))).toEqual(trigger.slice(0, 2));
    expect(clip(["Shock resolves", "Grizzly Bears died", "Wolf died"])).toEqual(["Grizzly Bears died", "Wolf died"]);
    expect(clip(["You drew Island", "Shock resolves", "Bilbo's trigger resolves"])).toEqual(["You drew Island", "+2 more"]);
    expect(source).toMatch(/shown\.length < lines\.length/);
    expect(source).toMatch(/tabindex="0"/);
    render([1, 1, 0]);
    expect(target.querySelectorAll(".captions").length).toBe(boards().length);
  });

  it("hovering a card on either board opens one preview in the side column", () => {
    render([1, 1, 0]);
    toNext();
    toNext();
    const hover = (side: number, on: boolean) => {
      boards()[side].querySelector("[data-card]:has(img:not(.back))")!.dispatchEvent(new MouseEvent(on ? "mouseenter" : "mouseleave"));
      flushSync();
    };
    expect(target.querySelector(".side-col .preview")).toBeNull();
    hover(0, true);
    expect(target.querySelectorAll(".side-col .preview").length).toBe(1);
    expect(target.querySelector(".reveal-board .preview")).toBeNull();
    hover(0, false);
    hover(1, true);
    expect(target.querySelectorAll(".side-col .preview").length).toBe(1);
    hover(1, false);
    expect(target.querySelector(".side-col .preview")).toBeNull();
  });

  // The width caps from the CSS: .stage is the window less 40px of page padding and a ~15px scrollbar.
  it("side by side or stacked by the floor", () => {
    const stage = (w: number) => w - 55;
    expect(FLOOR).toBe(0.55);
    expect(stacks(stage(1600), 1000, true, FLOOR)).toBe(false);
    // The count buttons widened the lane: 1280x720 is about 0.54 and stacks at 0.55 (the user sets FLOOR at Gate A).
    expect(stacks(stage(1280), 720, true, FLOOR)).toBe(true);
    expect(stacks(stage(2000), 1064, true, FLOOR)).toBe(false);
    expect(stacks(stage(1000), 900, false, FLOOR)).toBe(true);
    expect(stacks(stage(1200), 800, false, FLOOR)).toBe(true);
    expect(stacks(stage(1100), 700, false, FLOOR)).toBe(true);
    render([1, 1, 0]);
    app.measure(stage(1000), 0.9, false);
    flushSync();
    expect(target.querySelector(".boards")!.classList.contains("stacked")).toBe(true);
    app.measure(stage(1000), 0.1, false);
    flushSync();
    expect(target.querySelector(".boards")!.classList.contains("stacked")).toBe(false);
  });

  it("the side-by-side width reserves the column that is there: SIDE when wide, NARROW otherwise", () => {
    expect(NARROW).toBe(14 * 16);
    expect(SIDE).toBe(18 * 16);
    // 1100x800 side by side is ~0.40 of a stacked board's width with the narrow column (0.36 had it reserved SIDE).
    expect(stacks(1100, 800, false, 0.38)).toBe(false);
    expect(stacks(1100, 800, false, 0.42)).toBe(true);
  });

  it("up to 1200px the graph stays in a narrow right column: two stage columns, no band, the preview hangs left", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    const narrow = style.slice(style.indexOf("@media (max-width: 1200px)"));
    expect(narrow).toMatch(/\.stage\s*{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) var\(--side-col-narrow\)/);
    expect(narrow).not.toMatch(/order:\s*-1/);
    expect(narrow).not.toMatch(/height:\s*9rem/);
    expect(narrow).not.toMatch(/flex-direction:\s*row/);
    expect(narrow).toMatch(/z-index:\s*20/);
    expect(narrow).toMatch(/\.side-col \.preview\s*{[^}]*right:\s*calc\(100% \+ 8px\)/);
    expect(narrow).toMatch(/\.side-col \.preview\s*{[^}]*max-width:\s*none/);
    expect(narrow).not.toMatch(/pointer-events/);
    expect(style).toMatch(/\.preview\s*{[^}]*pointer-events:\s*none/);
  });

  it("a count that differs between the boards is marked", () => {
    const t = render([1, 1, 0]);
    let marked = 0;
    for (let i = 0; i < t.beats.length; i++) {
      toNext();
      const [a, b] = boards().map((x) => [...x.querySelectorAll(".lane .diff")].map((e) => e.getAttribute("data-zone")));
      if (boards().length === 2) {
        expect(a).toEqual(b);
        marked += a.length;
      }
    }
    expect(marked).toBeGreaterThan(0);
  });
});

describe("Reveal chrome", () => {
  it("a board's table fits the window under the head and captions", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/--chrome:/);
  });

  it("the side column scrolls with the page and stretches to the boards; the timeline heading's band is --chrome", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    const side = style.match(/\.side-col\s*\{[^}]*\}/)![0];
    expect(side).not.toMatch(/sticky/);
    expect(side).not.toMatch(/(?<![-\w])height:/);
    expect(side).toMatch(/align-self:\s*stretch/);
    expect(style).toMatch(/\.stage\s*\{[^}]*--chrome:/);
    expect(branches).toMatch(/h2\.timeline-head\s*\{[^}]*height:\s*var\(--chrome\)/);
  });
});

describe("Reveal, the score in the top bar", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  // The body of the rule whose selector list names `selector`, comments stripped.
  const rule = (selector: string) =>
    [...style.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, list]) => list.split(",").some((x) => x.trim() === selector)).map((m) => m[2]).join(" ");

  it("shows the score once, in the top bar", () => {
    render([1, 1, 0]);
    const hits = [...target.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && /Matched \d+ of \d+/.test(n.textContent!)));
    expect(hits.length).toBe(1);
    expect(target.querySelector(".topbar")!.contains(hits[0])).toBe(true);
  });

  it("a turn with nothing graded says so instead of 0 of 0", () => {
    const mystery = card(40, "Mystery", { power: 0, toughness: 0, sampled: true });
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand: [mystery] } }), [[0, { action: "cast", card: 40, face: "Mystery" }, 1], [1, { action: "pass" }, 1]]),
        node(1, "end", view()),
      ],
      { expert_path: [0], uncompared: [0] },
    );
    expect(compare(p, [0]).total).toBe(0);
    render([0], p);
    expect(target.querySelector(".topbar .none")!.textContent).toBe("Nothing this turn could be scored against the expert's line.");
    expect(target.textContent).not.toMatch(/Matched 0 of 0/);
  });

  it("the top bar keeps its fixed height, and no band is left in the height budget", () => {
    expect(rule(".topbar")).toMatch(/height:\s*calc\(var\(--topbar\) - 12px\)/);
    expect(style).toMatch(/--chrome:\s*calc\(1\.75rem \+ 4px \+ 34px \+ 4px\)/);
    expect(style + branches + tokenCss).not.toMatch(/score-band|--heads/);
  });

  it("the score is the bar's centre column, between the title group and the pill and controls", () => {
    render(fixture.expert_path);
    const bar = target.querySelector(".reveal .topbar")!;
    const score = bar.querySelector(".score")!;
    expect(score.parentElement).toBe(bar);
    expect(bar.querySelector(".lead")!.contains(bar.querySelector(".crumb"))).toBe(true);
    expect(bar.querySelector(".trail")!.contains(bar.querySelector(".controls"))).toBe(true);
    expect(bar.querySelector(".trail")!.contains(bar.querySelector(".verdict"))).toBe(true);
    expect(rule(".topbar")).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto minmax\(0, 1fr\)/);
    expect(rule(".topbar .score")).toMatch(/grid-column:\s*2/);
  });

  it("the three columns are pinned, so the right group stays in the third when there is no score", () => {
    const p = puzzle([node(0, "priority", view(), [[0, { action: "pass" }, 1]]), node(1, "end", view())], { expert_path: [0], uncompared: [0] });
    render([0], p);
    const bar = target.querySelector(".reveal .topbar")!;
    expect(bar.querySelector(".score")).toBeNull();
    expect(bar.querySelector(".trail")!.contains(bar.querySelector(".none"))).toBe(true);
    expect(rule(".lead")).toMatch(/grid-column:\s*1/);
    expect(rule(".trail")).toMatch(/grid-column:\s*3/);
    expect(rule(".lead") + rule(".trail")).not.toMatch(/row-gap|gap:\s*var\(--space-2\) /);
  });

  it("the bar's rule keeps the height and draws the line inside it", () => {
    expect(rule(".topbar")).toMatch(/height:\s*calc\(var\(--topbar\) - 12px\)/);
    expect(rule(".topbar")).toMatch(/box-sizing:\s*border-box/);
    expect(rule(".topbar")).toMatch(/border-bottom:\s*1px solid var\(--line\)/);
  });

  it("the score and the controls are never cut; the crumb and the pill each give way within their own half", () => {
    expect(rule(".controls")).toMatch(/flex:\s*none/);
    expect(rule(".topbar .score")).toMatch(/white-space:\s*nowrap/);
    for (const sel of [".topbar .crumb", ".topbar .none", ".topbar .verdict"]) {
      expect(rule(sel), sel).toMatch(/flex:\s*0 1 auto/);
      expect(rule(sel), sel).toMatch(/min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap/);
    }
  });

  it("the verdict pill and the NONE line carry their full text as a title, for when they are cut", () => {
    render(fixture.expert_path);
    const pill = target.querySelector(".topbar .verdict")!;
    expect(pill.textContent).toMatch(/^Same final position/);
    expect(pill.getAttribute("title")).toBe(pill.textContent);
    const none = (() => {
      const p = puzzle([node(0, "priority", view(), [[0, { action: "pass" }, 1]]), node(1, "end", view())], { expert_path: [0], uncompared: [0] });
      render([0], p);
      return target.querySelector(".topbar .none")!;
    })();
    expect(none.getAttribute("title")).toBe("Nothing this turn could be scored against the expert's line.");
  });

  it("the Reveal's top bar never wraps", () => {
    expect(rule(".topbar")).toMatch(/grid-auto-flow:\s*column/);
    expect(rule(".lead")).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule(".trail")).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule(".topbar .crumb")).toMatch(/min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis/);
  });
});

describe("Reveal, a play moved between phases", () => {
  it("no decision column is ever current", () => {
    const t = render([1, 0, 0], movedPlay());
    click(button("Restart"));
    for (let i = 0; i < t.beats.length; i++) {
      expect(target.querySelectorAll(".decisions tbody tr").length).toBeGreaterThan(0);
      expect(target.querySelector(".decisions .current")).toBeNull();
      toNext();
    }
  });
});

describe("Reveal, the joined board's box", () => {
  const main = () => target.querySelector<HTMLElement>(".reveal-board .main")!;
  const arena = () => target.querySelector(".reveal-board .arena")!;

  it("side by side, the joined board is a split board's box: the same lane and the split cards' width cap", () => {
    render([1, 1, 0]);
    app.measure(2000 - 55, 0.1, true);
    flushSync();
    expect(titles()).toEqual(["Both of you"]);
    expect(arena().classList.contains("compact")).toBe(true);
    expect(main().style.getPropertyValue("--box")).toBe(`${splitWidth(2000 - 55, innerHeight, true)}px`);
  });

  it("stacked, the joined board is as before", () => {
    render([1, 1, 0]);
    app.measure(1000 - 55, 0.9, false);
    flushSync();
    expect(arena().classList.contains("compact")).toBe(false);
    expect(main().style.getPropertyValue("--box")).toBe("");
  });

  it("a split board's width is what stacks() judges", () => {
    expect(splitWidth(1000, 800, true)).toBe((1000 - SIDE - 2 * 12) / 2 - 8 - lane(800));
  });
});

// Pinned before the sizes moved into tokens.css: the stack decision must hold through the move.
describe("Reveal, the board's height cap", () => {
  it("rail, lane and stacks at a window 1440 tall equal those at 1136 (1080 + the 56px top bar)", () => {
    expect(rail(1440)).toBe(rail(1136));
    expect(lane(1440)).toBe(lane(1136));
    expect([1500, 2560].map((w) => stacks(w, 1440))).toEqual([1500, 2560].map((w) => stacks(w, 1136)));
  });
});

describe("Reveal, the stack decision is unchanged", () => {
  it("rail, lane, SIDE and NARROW at three window heights", () => {
    expect([SIDE, NARROW]).toEqual([288, 224]);
    expect([720, 900, 1064].map(rail)).toEqual([222.39999999999998, 271, 315.28000000000003]);
    expect([720, 900, 1064].map(lane)).toEqual([81.6, 81.6, 81.6]);
  });

  it("stacks at four widths and three heights, wide and narrow", () => {
    const got = [1000, 1280, 1600, 2000].map((w) => [720, 900, 1064].map((vh) => [stacks(w, vh), stacks(w, vh, false)]));
    expect(got).toEqual([
      [[false, true], [false, true], [false, true]],
      [[true, true], [false, true], [false, true]],
      [[true, true], [false, true], [false, true]],
      [[true, true], [true, true], [false, true]],
    ]);
  });
});
