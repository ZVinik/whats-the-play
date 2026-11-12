import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunStep } from "../lib/play";
import { AI_BLOCKS, AI_CHOICE, MERGED, partsOf, stepOf, timeline, type Timeline } from "../lib/reveal";
import type { Puzzle } from "../lib/puzzle";
import { card, fixture, movedPlay, node, puzzle, view } from "../test/fixture";
import { phaseGroup, phaseStep, STEPS } from "../lib/text";
import Branches from "./Branches.svelte";
import source from "./Branches.svelte?raw";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

// Every beat is a row, as the graph draws them; a stop's dot is the larger.
const rowsOf = (t: Timeline) => t.beats.map((_, i) => i);
const isStop = (t: Timeline, i: number) => t.beats[i].pause === "stop" || i === 0;
function render(path: number[], beat = 0, onjump = vi.fn(), tweak?: (t: Timeline) => void) {
  const t = timeline(fixture, path);
  tweak?.(t);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Branches, { target, props: { t, beat, onjump } });
  flushSync();
  return { t, rows: rowsOf(t), onjump };
}
const all = (sel: string) => [...target.querySelectorAll(sel)];
const dots = (row: number) => all(`.dot[data-row="${row}"]`);
const hit = (row: number) => target.querySelector<SVGElement>(`.hit[data-row="${row}"]`)!;
const lanesTo = (row: number) => all(`path.lane[data-to="${row}"]`).map((p) => p.classList[1]).sort();
const SHOCK_FIRST = [0, 2, 0, 0, 0, 0, 0, 0, 2, 0, 0];
const rowStep = (t: Timeline, i: number) => Math.max(...(["you", "expert"] as const).map((s) => phaseStep(t[s][t.beats[i][s]].view.phase)));

describe("Branches", () => {
  it("one row per beat, one lane joined and two split", () => {
    const { t, rows } = render([1, 1, 0]);
    expect(new Set(all(".dot").map((d) => d.getAttribute("data-row"))).size).toBe(rows.length);
    rows.forEach((b, k) => expect(dots(k).length).toBe(t.beats[b].split ? 2 : 1));
    expect(dots(0).length).toBe(1);
    expect(dots(1).length).toBe(1); // the decision board, still joined
    expect(dots(2).length).toBe(2);
  });

  it("draws a stop's dot larger than a step's or a hold's", () => {
    const { t, rows } = render([1, 1, 0], 0, vi.fn(), (x) => (x.beats[2].pause = "step"));
    expect(rows.some((i) => !isStop(t, i))).toBe(true);
    for (const i of rows) for (const d of dots(i)) expect(d.getAttribute("r")).toBe(isStop(t, i) ? "6" : "4");
  });

  it("merges back to one lane where the lines meet", () => {
    const { rows } = render(SHOCK_FIRST);
    const k = rows.indexOf(2);
    expect(dots(k).length).toBe(1);
    for (let j = 1; j < k; j++) expect(dots(j).length).toBe(2); // row 0 is the joined decision board
  });

  it("split and merge rows draw curves in the side's colour", () => {
    const split = render([1, 1, 0]);
    expect(lanesTo(1)).toEqual(["joined"]); // the decision board stays joined
    expect(lanesTo(2)).toEqual(["expert", "you"]); // joined row 1 to split row 2
    expect(lanesTo(3)).toEqual(["expert", "you"]); // split row to split row
    expect(all("path.lane").every((p) => p.getAttribute("d")!.includes("C"))).toBe(true);
    unmount(app);
    target.remove();
    const merge = render(SHOCK_FIRST);
    const k = merge.rows.indexOf(2);
    expect(lanesTo(k)).toEqual(["expert", "you"]); // split row to the joined row
    expect(lanesTo(k + 1)).toEqual(["joined"]);
  });

  it("phase marks: one at each phase's first row, none on other rows", () => {
    const { t, rows } = render([1, 1, 0]);
    const groups = rows.map((b) => rowStep(t, b)).map((s) => (s < 0 ? null : phaseGroup(s)));
    const first = groups.flatMap((g, k) => (g && g !== groups[k - 1] ? [[k, g]] : []));
    expect(all(".phase").map((m) => [Number(m.getAttribute("data-row")), m.textContent])).toEqual(first);
    expect(all(".rule").length).toBe(first.length - (first[0]?.[0] === 0 ? 1 : 0));
  });

  // A row is banded when a spell was cast since the previous row: the fixture has no steps, so each case plants one.
  const cast = (extra: Partial<RunStep> = {}): RunStep => ({ kind: "cast", diff: {}, player: "expert", card: 3, ...extra });
  const banded = (tweak?: (t: Timeline) => void) => {
    const r = render([1, 1, 0], 0, vi.fn(), tweak);
    const out = { ...r, bands: all(".band").map((b) => Number(b.getAttribute("data-row"))) };
    unmount(app);
    target.remove();
    return out;
  };
  const rowOf = (t: Timeline, rows: number[], side: "you" | "expert", frame: number) => rows.findIndex((b) => t.beats[b][side] >= frame);

  it("bands the row a spell was cast before, whichever line cast it or whether the cast is merged into a frame", () => {
    expect(banded().bands).toEqual([]);
    const own = banded((t) => (t.expert[2].step = cast()));
    expect(own.bands).toEqual([rowOf(own.t, own.rows, "expert", 2)]);
    const mine = banded((t) => (t.you[1].step = cast()));
    expect(mine.bands).toEqual([rowOf(mine.t, mine.rows, "you", 1)]);
    const merged = banded((t) => (t.expert[2].merged = [cast()]));
    expect(merged.bands).toEqual([rowOf(merged.t, merged.rows, "expert", 2)]);
  });

  it("leaves an activated ability and the opponent's cast unbanded", () => {
    expect(banded((t) => (t.expert[2].step = cast({ ability: true }))).bands).toEqual([]);
    expect(banded((t) => (t.expert[2].step = cast({ player: "opponent" }))).bands).toEqual([]);
  });

  it("the cast shows in the hover of the split row, not of the joined decision row before it", () => {
    const { t, rows } = render([1, 1, 0]);
    const k = rows.findIndex((i) => t.beats[i].split);
    expect(hit(k).getAttribute("aria-label")).toMatch(/Cast .*Shock/);
    expect(hit(k - 1).getAttribute("aria-label")).not.toMatch(/You: |Expert: /);
    expect(hit(k - 1).getAttribute("aria-label")).toMatch(/Both: /);
  });

  const hover = (k: number) => {
    hit(k).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    return target.querySelector(".tip")!;
  };
  const combatDamage = (tweak?: (row: Timeline["rows"][number]) => void) => {
    const made = render([1, 1, 0], 0, vi.fn(), (x) => tweak?.(x.rows.find((r) => r.expert?.kind === "damage")!));
    const k = made.rows.findIndex((i) => made.t.beats[i].rows.some((r) => r.row.expert?.kind === "damage"));
    return { ...made, k };
  };

  it("the hover box: the step as the heading, a You and an Expert column with the side that did nothing blank, no grading", () => {
    const made = combatDamage((r) => (r.why = "Not Counted: it came after a different attack from the expert's"));
    const { k } = made;
    const tip = hover(k);
    // The fixture's damage lines land on its last frame, so the heading is that beat's step, whatever the row is called.
    expect(tip.querySelector(".head")!.textContent).toBe(stepOf(["you", "expert"].map((s) => made.t[s as "you" | "expert"][made.t.beats[k][s as "you" | "expert"]])).name);
    expect([...tip.querySelectorAll(".cols .k")].map((e) => e.textContent)).toEqual(["You", "Expert"]);
    const cells = [...tip.querySelectorAll(".cols span:not(.k)")];
    expect(cells.map((e) => e.textContent)).toEqual(["", "The opponent's Grizzly Bears left the battlefield", "", "The opponent: 20 → 18"]);
    expect(tip.textContent).not.toMatch(/not counted/i);
    expect(tip.querySelector(".miss, .nc, .cause")).toBeNull();
    expect(tip.hasAttribute("title")).toBe(false);
    expect(hit(k).getAttribute("aria-label")).toMatch(/. Expert: The opponent's Grizzly Bears left the battlefield, The opponent: 20 → 18$/);
  });

  it("no beat's hover has grading in it, and its heading is always the beat's step", () => {
    for (const path of [fixture.expert_path, [1, 1, 0], SHOCK_FIRST]) {
      const { t, rows } = render(path);
      for (const k of rows) {
        const tip = hover(k);
        expect(tip.textContent, `${path} row ${k}`).not.toMatch(/not counted|\b(Same|Different)\b/);
        expect(tip.querySelector(".head")!.textContent).toBe(stepOf(["you", "expert"].map((s) => t[s as "you" | "expert"][t.beats[k][s as "you" | "expert"]])).name);
        expect(tip.querySelector(".miss, .nc, .cause")).toBeNull();
      }
      unmount(app);
      target.remove();
    }
  });

  it("a joined beat with no row shows one Both column; a split one shows each side's new lines, none blank", () => {
    const { t, rows } = render([1, 1, 0]);
    const tip = hover(1);
    expect(tip.querySelector(".cols")).toBeNull();
    expect(tip.querySelector(".k")!.textContent).toBe("Both");
    expect(tip.textContent).toContain("Played Mountain");
    for (const k of rows) for (const p of partsOf(t, k)) expect(p.you.length + p.expert.length, `row ${k}`).toBeGreaterThan(0);
  });

  it("a split beat whose sides' lines are identical is one Both column with no footnote; where they differ, a footnote sits small below the lines", () => {
    const { rows } = render([1, 1, 0], 0, vi.fn(), (x) => {
      x.you[x.beats[3].you].said = x.expert[x.beats[3].expert].said = ["Cast Shock (simulated by Forge's AI)"];
      x.beats[3].tags.you.push(AI_BLOCKS);
    });
    const tip = hover(rows[3]);
    expect(tip.querySelector(".cols")).toBeNull();
    expect(tip.querySelector(".k")!.textContent).toBe("Both");
    expect(tip.textContent).toContain("Cast Shock");
    expect(tip.textContent).not.toContain("simulated by Forge's AI");
    expect(tip.querySelectorAll(".note")).toHaveLength(0);
    expect(tip.querySelector(".facts")?.textContent ?? "").not.toContain(AI_BLOCKS);
    const split = render([1, 1, 0], 0, vi.fn(), (x) => {
      x.you[x.beats[3].you].said = ["Cast Shock (simulated by Forge's AI)"];
      x.expert[x.beats[3].expert].said = ["Cast Bolt"];
      x.beats[3].tags.you.push(AI_BLOCKS);
    });
    const two = hover(split.rows[3]);
    expect([...two.querySelectorAll(".note")].map((e) => e.textContent)).toEqual([AI_BLOCKS, AI_CHOICE]);
  });

  it("a beat's facts follow the heading as one grey line", () => {
    const { t, rows } = render(SHOCK_FIRST);
    const k = rows.findIndex((i) => t.beats[i].notes.includes(MERGED));
    expect(k).toBeGreaterThan(0);
    expect(hover(k).querySelector(".facts")!.textContent).toContain(MERGED);
  });

  it("is a styled box of text: at most 340px, the meta text size, never a native title", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.tip\s*\{[^}]*max-width:\s*340px/);
    expect(style).toMatch(/\.tip\s*\{[^}]*font-size:\s*var\(--text-meta\)/);
    expect(source).not.toMatch(/\btitle=/);
  });

  it("a row's hit target draws no browser outline; keyboard focus shows the hover pill or band instead", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(style).toMatch(/\.hit\s*\{[^}]*outline:\s*none/);
    expect(style).not.toMatch(/\.hit:focus-visible\s*\{[^}]*stroke/);
    const { t, rows } = render([1, 1, 0]);
    const k = rows.find((i) => i && isStop(t, i))!;
    hit(k).dispatchEvent(new FocusEvent("focus"));
    flushSync();
    expect(target.querySelector(`.row-pill.on, .band.on`)!.getAttribute("data-row")).toBe(String(k));
  });

  it("a dot's tooltip and aria-label hold its step name and notes as text; shown on focus, hidden on blur", () => {
    const { t, rows } = render([1, 1, 0]);
    const k = rows.find((i) => i && isStop(t, i))!;
    const want = t.beats[rows[k]].notes[0];
    const label = hit(k).getAttribute("aria-label")!;
    expect(label).toContain(want);
    expect(label).toContain(STEPS[rowStep(t, rows[k])].arena);
    expect(target.querySelector(".tip")).toBeNull();
    hit(k).dispatchEvent(new FocusEvent("focus"));
    flushSync();
    const tip = target.querySelector(".tip")!;
    expect(tip.textContent).toContain(want);
    expect(tip.textContent).toContain(STEPS[rowStep(t, rows[k])].arena);
    expect(tip.querySelector("*")).not.toBeNull();
    hit(k).dispatchEvent(new FocusEvent("blur"));
    flushSync();
    expect(target.querySelector(".tip")).toBeNull();
  });

  it("Enter on a dot jumps to its beat; only a stop row has a tab stop, one even when split", () => {
    const { t, rows, onjump } = render([1, 1, 0], 0, vi.fn(), (x) => (x.beats[2].pause = "step"));
    for (const i of rows) expect(all(`.hit[data-row="${i}"][tabindex="0"]`).length).toBe(isStop(t, i) ? 1 : 0);
    const [a, b] = rows.filter((i) => isStop(t, i));
    hit(a).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onjump).toHaveBeenLastCalledWith(a);
    hit(b).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    expect(onjump).toHaveBeenLastCalledWith(b);
  });

  it("a step row's hover names its step and what each side did there", () => {
    const { t, rows } = render([1, 1, 0], 0, vi.fn(), (x) => {
      x.beats[3].pause = "step";
      x.beats[3].rows = [];
      x.beats[3].notes = [];
      x.you[x.beats[3].you].said = ["Cast Shock"];
      x.expert[x.beats[3].expert].said = ["Goblin Army attacks"];
    });
    expect(isStop(t, 3)).toBe(false);
    hit(rows[3]).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    const tip = target.querySelector(".tip")!;
    expect(tip.querySelector(".head")!.textContent).toBe(STEPS[rowStep(t, 3)].arena);
    expect(tip.textContent).toContain("Cast Shock");
    expect(tip.textContent).toContain("Goblin Army attacks");
  });

  it("pointerdown on the track jumps to the nearest row, and dragging jumps as it crosses rows", () => {
    const { rows, onjump } = render([1, 1, 0]);
    const svg = target.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ top: 100, left: 50, width: 200, height: 400, right: 250, bottom: 500, x: 50, y: 100, toJSON() {} });
    svg.setPointerCapture = vi.fn();
    const at = (type: string, row: number, dy = 0) => svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 50 + 108, clientY: 100 + 18 + 34 * row + dy, button: 0 }));
    at("pointerdown", 0, 5);
    expect(onjump).toHaveBeenLastCalledWith(rows[0]);
    expect(svg.setPointerCapture).toHaveBeenCalled();
    at("pointermove", 0, 10);
    expect(onjump).toHaveBeenCalledTimes(1);
    at("pointermove", 2, -8);
    expect(onjump).toHaveBeenLastCalledWith(rows[2]);
    at("pointermove", 3);
    expect(onjump).toHaveBeenLastCalledWith(rows[3]);
    expect(onjump).toHaveBeenCalledTimes(3);
    at("pointerup", 3);
    at("pointermove", 1);
    expect(onjump).toHaveBeenCalledTimes(3);
  });

  it("a drag ends on cancel or lost capture; other buttons, presses beside the groove and a second finger start none", () => {
    const { rows, onjump } = render([1, 1, 0]);
    const svg = target.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ top: 100, left: 50, width: 200, height: 400, right: 250, bottom: 500, x: 50, y: 100, toJSON() {} });
    svg.setPointerCapture = vi.fn();
    const at = (type: string, row: number, extra = {}) =>
      svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 50 + 108, clientY: 100 + 18 + 34 * row, button: 0, ...extra }));
    at("pointerdown", 0, { button: 2 });
    at("pointerdown", 0, { clientX: 50 + 10 });
    expect(onjump).not.toHaveBeenCalled();
    for (const end of ["pointercancel", "lostpointercapture"]) {
      at("pointerdown", 0);
      at("pointerdown", 2); // a second finger
      expect(onjump).toHaveBeenLastCalledWith(rows[0]);
      at(end, 0);
      at("pointermove", 3);
      expect(onjump).toHaveBeenLastCalledWith(rows[0]);
      onjump.mockClear();
    }
    svg.setPointerCapture = () => {
      throw new Error("no capture");
    };
    at("pointerdown", 1);
    at("pointermove", 3);
    expect(onjump.mock.calls).toEqual([[rows[1]]]);
  });

  it("marks the row of the beat the boards are at, a step's too", () => {
    render([1, 1, 0], 2, vi.fn(), (t) => (t.beats[2].pause = "step"));
    expect(all(".ring").map((r) => r.getAttribute("data-row"))).toEqual(["2"]);
  });

  it("the current marker is the hover pill's rect, on a split row and on a joined row", () => {
    for (const beat of [2, 0]) {
      render([1, 1, 0], beat);
      const ring = target.querySelector(".ring")!;
      expect(ring.tagName.toLowerCase()).toBe("rect");
      expect(ring.getAttribute("data-row")).toBe(String(beat));
      expect(["x", "width", "height", "rx"].map((a) => Number(ring.getAttribute(a)))).toEqual([92, 84, 24, 12]);
      unmount(app);
      target.remove();
    }
  });

  it("each row has one hit target, the whole row, and hovering it opens that row's tip", () => {
    const { t, rows } = render([1, 1, 0]);
    for (const i of rows) {
      const h = all(`.hit[data-row="${i}"]`);
      expect(h.length).toBe(1);
      expect(h[0].tagName.toLowerCase()).toBe("rect");
      expect([h[0].getAttribute("x"), h[0].getAttribute("width"), h[0].getAttribute("height")]).toEqual(["0", "200", "34"]);
    }
    hit(2).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    expect(target.querySelector(".tip")!.textContent).toContain(STEPS[rowStep(t, 2)].arena);
  });

  it("the hovered row gets its pill, or the band's hover class on a cast row", () => {
    const { t, rows } = render([1, 1, 0], 0, vi.fn(), (x) => (x.expert[2].step = cast()));
    const k = rowOf(t, rows, "expert", 2);
    const other = rows.find((i) => i !== k)!;
    expect(all(".row-pill.on, .band.on").length).toBe(0);
    hit(other).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    expect(all(".row-pill.on").map((p) => p.getAttribute("data-row"))).toEqual([String(other)]);
    expect(all(".band.on").length).toBe(0);
    hit(other).dispatchEvent(new PointerEvent("pointerleave"));
    hit(k).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    expect(all(".band.on").map((p) => p.getAttribute("data-row"))).toEqual([String(k)]);
    expect(all(".row-pill").some((p) => p.getAttribute("data-row") === String(k))).toBe(false);
  });
});

// A trigger that draws, then stops for a discard; the two lines discard different cards.
describe("Branches, the discard-trigger shape", () => {
  const swamp = card(5, "Swamp", { power: 0, toughness: 0 });
  const pup = card(6, "Wolf");
  const stack = [{ name: "Instructor", controller: "expert" as const, targets: [] }];
  const discarding = (): Puzzle => {
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { library_count: 31, hand: [pup] } }), [[0, { action: "pass" }, 1]]),
        node(1, "discard", view({ stack, expert: { hand: [swamp, pup] } }), [[0, { cards: [6] }, 2], [1, { cards: [5] }, 3]]),
        node(2, "end", view({ expert: { hand: [swamp], graveyard: [pup] } })),
        node(3, "end", view({ expert: { hand: [pup], graveyard: [swamp] } })),
      ],
      { expert_path: [0, 1] },
    );
    p.nodes[0].options[0].steps = [{ kind: "trigger", diff: { stack }, card: 9, fired: { player: "expert", card: "Instructor" } }];
    p.nodes[1].options[0].steps = [{ kind: "resolve", diff: { stack: [], expert: { hand: [swamp], graveyard: [pup] } }, card: 9, trigger: true }];
    p.nodes[1].options[1].steps = [{ kind: "resolve", diff: { stack: [], expert: { hand: [pup], graveyard: [swamp] } }, card: 9, trigger: true }];
    return p;
  };

  it("a trigger's draw and discard are one beat, headed by its step and not by the trigger", () => {
    const t = timeline(discarding(), [0, 0]);
    target = document.body.appendChild(document.createElement("div"));
    app = mount(Branches, { target, props: { t, beat: 0, onjump: vi.fn() } });
    flushSync();
    const lines = (k: number) => partsOf(t, k).flatMap((p) => (p.both ? p.you : [...p.you, ...p.expert]));
    const k = t.beats.findIndex((_, i) => lines(i).some((l) => l.includes("Drew Swamp")));
    expect(lines(k)).toEqual(["Instructor's trigger resolves: Drew Swamp; Discarded Wolf", "Instructor's trigger resolves: Drew Swamp; Discarded Swamp"]);
    hit(k).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    const tip = target.querySelector(".tip")!;
    expect(tip.querySelector(".head")!.textContent).not.toMatch(/Instructor/);
    expect(tip.textContent).toContain("Drew Swamp");
    expect(tip.textContent).toContain("Discarded Wolf");
  });
});

describe("Branches, a half of a moved play", () => {
  it("shows its side's lines and nothing marked: the other side's play isn't on this beat", () => {
    const t = timeline(movedPlay(), [1, 0, 0]);
    target = document.body.appendChild(document.createElement("div"));
    app = mount(Branches, { target, props: { t, beat: 0, onjump: vi.fn() } });
    flushSync();
    const k = t.beats.findIndex((b) => b.rows.some((c) => c.sides.join() === "expert"));
    hit(k).dispatchEvent(new PointerEvent("pointerenter"));
    flushSync();
    const tip = target.querySelector(".tip")!;
    expect([...tip.querySelectorAll(".cols span:not(.k)")].some((e) => e.textContent)).toBe(true);
    expect(tip.querySelectorAll(".miss").length).toBe(0);
  });
});

describe("Branches, the heading and legend", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  const rule = (sel: string) => style.match(new RegExp(sel.replace(".", String.raw`\.`) + String.raw`\s*\{[^}]*\}`))![0];

  it("heads the graph Turn timeline", () => {
    render([1, 1, 0]);
    const head = target.querySelector(".timeline-head")!;
    expect(head.tagName).toBe("H2");
    expect(head.textContent).toBe("Turn timeline");
  });

  it("the legend sits inside the graph's panel, outside its scroller", () => {
    render([1, 1, 0]);
    expect(target.querySelector(".graph-panel .legend")).not.toBeNull();
    expect(target.querySelector(".scroller .legend")).toBeNull();
    expect(target.querySelector(".scroller")!.classList.contains("panel")).toBe(false);
    expect(all(".legend span").map((e) => e.textContent)).toEqual(["You", "Expert", "Both", "Spell cast"]);
  });

  it("phase marks and the legend are readable", () => {
    for (const sel of [".phase", ".legend"]) {
      expect(rule(sel)).toMatch(/font-size:\s*var\(--text-meta\)/);
      expect(rule(sel)).toMatch(/var\(--ink-soft\)/);
      expect(rule(sel)).not.toMatch(/10\.5px|--muted/);
    }
  });

  it("Expert's lane is dashed and You's solid", () => {
    expect(rule(".lane.expert")).toMatch(/stroke-dasharray/);
    expect(rule(".lane")).not.toMatch(/stroke-dasharray/);
    expect(rule(".legend .expert::before")).toMatch(/repeating-linear-gradient/);
  });
});
