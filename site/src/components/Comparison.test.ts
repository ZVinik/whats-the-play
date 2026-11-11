import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { compare } from "../lib/compare";
import type { Puzzle } from "../lib/puzzle";
import { columns, timeline } from "../lib/reveal";
import { start } from "../lib/walk";
import { card, fixture, movedPlay, node, puzzle, view } from "../test/fixture";
import Comparison from "./Comparison.svelte";
import source from "./Comparison.svelte?raw";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

function mountChips(p: Puzzle, path: number[], tweak?: (t: ReturnType<typeof timeline>) => void) {
  const t = timeline(p, path);
  tweak?.(t);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Comparison, { target, props: { walk: { ...start(p), path }, t, result: compare(p, path) } });
  flushSync();
  return [...target.querySelectorAll(".decisions tbody tr")];
}
// The held-up row of a turn where neither side held anything up is left out of the table; every other row shows.
const shown = ({ row }: { row: { you?: unknown; expert?: unknown; status: string; counted: boolean } }) => !(!row.you && !row.expert && row.status === "same" && !row.counted);
// A chip's words, without its small side label ("You", "Expert", "Both").
const chipText = (el: Element) => el.textContent!.slice(el.querySelector(".who")!.textContent!.length).trim();

// A trigger that draws, then stops for a discard (the discard-trigger shape): the lines part at the discard.
const swamp = card(5, "Swamp", { power: 0, toughness: 0 });
const pup = card(6, "Wolf");
const stack = [{ name: "Instructor", controller: "expert" as const, targets: [] }];
function discarding(expertPick: number, alike = false): Puzzle {
  const p = puzzle(
    [
      node(0, "priority", view({ expert: { library_count: 31, hand: [pup] } }), [[0, { action: "pass" }, 1]]),
      node(1, "discard", view({ stack, expert: { hand: [swamp, pup] } }), [[0, { cards: [6] }, 2], [1, { cards: [5] }, 3]]),
      node(2, "end", view({ expert: { hand: [swamp], graveyard: [pup] } })),
      node(3, "end", view({ expert: { hand: [pup], graveyard: [swamp] } })),
    ],
    { expert_path: [0, expertPick] },
  );
  p.nodes[0].options[0].steps = [{ kind: "trigger", diff: { stack }, card: 9, fired: { player: "expert", card: "Instructor" } }];
  p.nodes[1].options[0].steps = [{ kind: "resolve", diff: { stack: [], expert: { hand: [swamp], graveyard: [pup] } }, card: 9, trigger: true }];
  p.nodes[1].options[1].steps = [{ kind: "resolve", diff: { stack: [], expert: { hand: [pup], graveyard: [swamp] } }, card: 9, trigger: true }];
  if (alike) p.nodes[1].alike = [[0, 1]];
  return p;
}

describe("Comparison decision rows", () => {
  it("one column per row, the chips plain text: no buttons, no title, no click", () => {
    const path = [1, 1, 0];
    const rows = compare(fixture, path).rows;
    const cols = mountChips(fixture, path);
    expect(cols.length).toBe(rows.length);
    expect(cols.some((c) => c.classList.contains("current"))).toBe(false);
    expect(source).not.toMatch(/current/);
    expect(target.querySelectorAll(".decisions button").length).toBe(0);
    for (const c of target.querySelectorAll(".chip")) {
      expect(c.tagName).toBe("DIV");
      expect(c.hasAttribute("title")).toBe(false);
    }
    rows.forEach((r, i) => {
      if (r.status === "same") return;
      for (const side of ["you", "expert"] as const) {
        const c = cols[i].querySelector(`.chip.${side}`)!;
        expect(c.classList.contains("none")).toBe(!r[side]);
        expect(c.querySelector(".who")!.textContent).toBe(side === "you" ? "You" : "Expert");
        if (!r[side]) expect(chipText(c)).toBe("—");
      }
    });
  });

  it("the discard-trigger shape: one column, two chips with the cause then each side's lines, Different, one Not counted", () => {
    const why = "Not Counted: it came after different blocks from the expert's";
    const cols = mountChips(discarding(1), [0, 0], (t) => (t.rows[0].why = why));
    expect(cols.length).toBe(2); // the discard, and the held-up row
    const chips = [...cols[0].querySelectorAll(".chip")];
    expect(chips.map(chipText)).toEqual(["Instructor's trigger: Drew Swamp; Discarded Wolf", "Instructor's trigger: Drew Swamp; Discarded Swamp"]);
    expect(chips.map((c) => c.querySelector(".who")!.textContent)).toEqual(["You", "Expert"]);
    expect(chips[0].querySelector(".src")!.textContent).toBe("Instructor's trigger");
    expect(cols[0].querySelector(".result")!.textContent).toBe("Different");
    expect(target.textContent!.split("Not Counted").length - 1).toBe(1);
    expect(cols[0].querySelector(".why")!.textContent).toBe(why);
  });

  it("a Same row whose sides read alike is one Both chip", () => {
    const cols = mountChips(discarding(0), [0, 0]);
    const both = cols[0].querySelectorAll(".chip");
    expect(both.length).toBe(1);
    expect(both[0].classList.contains("both")).toBe(true);
    expect(both[0].querySelector(".who")!.textContent).toBe("Both");
    expect(chipText(both[0])).toBe("Instructor's trigger: Drew Swamp; Discarded Wolf");
    expect(cols[0].querySelector(".result")!.textContent).toBe("Same");
  });

  it("a Both row spans the You and Expert columns", () => {
    const cols = mountChips(discarding(0), [0, 0]);
    expect((cols[0].querySelector("td.both") as HTMLTableCellElement).colSpan).toBe(2);
    expect(cols[0].querySelector("td.you")).toBeNull();
    expect(cols[0].querySelector("td.expert")).toBeNull();
  });

  it("lays decisions out as rows with Step, You, Expert and Result", () => {
    const path = [1, 1, 0];
    mountChips(fixture, path);
    expect([...target.querySelectorAll(".decisions thead th")].map((e) => e.textContent)).toEqual(["Step", "You", "Expert", "Result"]);
    expect(target.querySelector("table.decisions")!.classList.contains("data-table")).toBe(true);
    expect(target.querySelectorAll(".decisions tbody tr").length).toBe(columns(timeline(fixture, path)).filter(shown).length);
  });

  it("a Same row whose texts differ (an alike pick) keeps two chips under its Same pill", () => {
    const cols = mountChips(discarding(0, true), [0, 1]);
    expect(cols[0].querySelector(".result")!.textContent).toBe("Same");
    expect(cols[0].querySelector(".chip.both")).toBeNull();
    expect([...cols[0].querySelectorAll(".chip")].map(chipText)).toEqual(["Instructor's trigger: Drew Swamp; Discarded Swamp", "Instructor's trigger: Drew Swamp; Discarded Wolf"]);
  });

  it("the opponent's cards keep the opponent's and no chip says your; an Adventure face cast names the face", () => {
    mountChips(fixture, [1, 1, 0]);
    const texts = [...target.querySelectorAll(".chip")].map(chipText);
    expect(texts.some((x) => x.includes("the opponent's Grizzly Bears"))).toBe(true);
    for (const x of texts) expect(x).not.toMatch(/\b[Yy]our\b/);
    expect(texts.some((x) => /Cast Fae Adventurer\b/.test(x))).toBe(true);
  });
});

describe("Comparison grading notes", () => {
  const mountWith = (path: number[], tweak?: (rows: ReturnType<typeof compare>["rows"]) => void) => {
    return mountChips(fixture, path);
  };

  it("each column shows its row's why as text, and none when it has none", () => {
    const path = [1, 1, 0];
    const rows = compare(fixture, path).rows;
    const cols = mountWith(path);
    expect(rows.some((r) => r.why)).toBe(true);
    expect(rows.some((r) => !r.why)).toBe(true);
    rows.forEach((r, i) => {
      const why = cols[i].querySelector(".why");
      expect(why?.textContent ?? "").toBe(r.why);
      expect(why?.children.length ?? 0).toBe(0);
    });
  });

  it("a different row's why is empty, and its chips carry no title", () => {
    const path = [1, 0, 0, 0];
    const rows = compare(fixture, path).rows;
    const i = rows.findIndex((r) => r.status === "different");
    expect(i).toBeGreaterThanOrEqual(0);
    const cols = mountWith(path);
    expect(cols[i].querySelector(".why")?.textContent).toBe("");
    expect(cols[i].querySelector(".chip")!.hasAttribute("title")).toBe(false);
  });

  it("the held-up row shows its note", () => {
    const path = [1, 0];
    const rows = compare(fixture, path).rows;
    const cols = mountWith(path);
    const held = cols[rows.length - 1].querySelector(".why")!;
    expect(held.textContent).toBe(rows[rows.length - 1].note);
    expect(held.textContent).not.toBe("");
  });

  it("long reasons wrap and are never clamped", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
    expect(source).not.toMatch(/line-clamp/);
    expect(style).not.toMatch(/overflow-x:\s*auto/);
    expect(style).toMatch(/\.why\s*\{[^}]*white-space:\s*pre-line/);
    expect(style).toMatch(/\.decisions th,\s*\.decisions td\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it("Step and Result have set widths; You and Expert split the rest, and Step may wrap in its narrow column", () => {
    const style = source.match(/<style>([\s\S]*)<\/style>/)![1].replace(/\/\*[\s\S]*?\*\//g, "");
    expect(style).toMatch(/th:first-child\s*\{[^}]*width:\s*7rem/);
    expect(style).toMatch(/th:last-child\s*\{[^}]*width:\s*30%/);
    expect(style).not.toMatch(/35%|nth-child/);
    expect(style).not.toMatch(/\.step\s*\{[^}]*white-space/);
  });
});

describe("Comparison, a play made in different phases", () => {
  const path = [1, 0, 0];
  const stepsOf = () => [...target.querySelectorAll(".decisions tbody .step")].map((e) => e.textContent);

  it("is a column per phase in turn order: the earlier half names where the other side played it, the later half has the grading reason", () => {
    const cols = mountChips(movedPlay(), path);
    expect(stepsOf()).toEqual(["Main 1", "Main 2", "End of turn"]);
    const [early, late] = cols;
    expect(early.querySelector(".chip.you")!.classList.contains("none")).toBe(true);
    expect(chipText(early.querySelector(".chip.you")!)).toBe("—");
    expect(chipText(early.querySelector(".chip.expert")!)).toMatch(/^Cast Elk/);
    expect(early.querySelector(".why")!.textContent).toBe("You cast it in main 2");
    expect(chipText(late.querySelector(".chip.expert")!)).toBe("—");
    expect(chipText(late.querySelector(".chip.you")!)).toMatch(/^Cast Elk/);
    const why = late.querySelector(".why")!;
    expect(why.textContent).toMatch(/^Timing Difference: You cast it in main 2\. The expert in main 1$/);
    expect(why.hasAttribute("title")).toBe(false);
  });

  it("a moved play shows its verdict once, on its later row", () => {
    const cols = mountChips(movedPlay(), path);
    expect(cols[0].querySelector(".result")).toBeNull();
    expect(cols[0].querySelector(".why")!.textContent).toBe("You cast it in main 2");
    expect(cols[1].querySelector(".result")!.textContent).toBe("Different");
    expect(cols[1].querySelector(".why")!.textContent).toMatch(/^Timing Difference/);
    expect(cols[2].querySelector(".result")!.textContent).toBe("Not graded");
  });

  it("a moved row graded Same shows two halves and one Same pill, never a Both chip; the earlier half's why is its only hint", () => {
    const cols = mountChips({ ...movedPlay(), timing: undefined }, path);
    expect(cols.map((c) => c.querySelector(".result")?.textContent)).toEqual([undefined, "Same", "Not graded"]);
    expect(target.querySelector(".chip.both")).toBeNull();
    expect(cols[0].querySelector(".why")!.textContent).toBe("You cast it in main 2");
  });

  it("a row played in the same phase keeps one column, and the Both chip shows for a Same row with equal texts", () => {
    const cols = mountChips(movedPlay(), [0, 0]);
    expect(stepsOf()).toEqual(["Main 1", "End of turn"]);
    expect(cols[0].querySelector(".chip.both")).not.toBeNull();
  });
});

describe("Comparison, rows that don't count", () => {
  const afterAttack = () => {
    const p = structuredClone(fixture);
    p.nodes.find((n) => n.id === 14)!.state.combat = [{ attacker: 8, blockers: [20] }, { attacker: 4, blockers: [23] }];
    return [p, [1, 0, 2, 0, 0, 0, 0, 1, 0, 2, 0, 0]] as [Puzzle, number[]];
  };
  const bothHeldNothing = () => {
    const p = discarding(0);
    p.nodes[2].held = [];
    p.nodes[3].held = [];
    return [p, [0, 0]] as [Puzzle, number[]];
  };
  const noted = () => {
    const p = discarding(0);
    p.held_up = [];
    p.nodes[2].held = ["Shock"];
    return [p, [0, 0]] as [Puzzle, number[]];
  };
  const stepsOf = () => [...target.querySelectorAll(".decisions tbody .step")].map((e) => e.textContent);
  const labels = () => [...target.querySelectorAll(".decisions tbody .result")].map((e) => e.textContent);

  it("a row that doesn't count says Not counted", () => {
    const [p1, a] = afterAttack();
    const cs = columns(timeline(p1, a));
    const rows1 = mountChips(p1, a);
    const out = rows1.filter((_, i) => !cs[i].row.counted && cs[i].row.status !== "ungraded");
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((r) => r.querySelector(".result")!.textContent === "Not counted")).toBe(true);
    expect(out.every((r) => r.querySelector(".result")!.classList.contains("ungraded"))).toBe(true);
    unmount(app);
    target.remove();

    const [p3, c] = noted();
    expect(compare(p3, c).rows.at(-1)).toMatchObject({ status: "noted", counted: false });
    expect(mountChips(p3, c).at(-1)!.querySelector(".result")!.textContent).toBe("Not counted");
  });

  it("when neither side held anything up there is no End of turn row; when the expert did, its row shows", () => {
    const [p2, b] = bothHeldNothing();
    expect(compare(p2, b).rows.at(-1)).toMatchObject({ status: "same", counted: false });
    expect(columns(timeline(p2, b)).some((c) => !shown(c))).toBe(true);
    mountChips(p2, b);
    expect(stepsOf()).not.toContain("End of turn");
    unmount(app);
    target.remove();
    const [p3, c] = noted();
    mountChips(p3, c);
    expect(stepsOf()).toContain("End of turn");
  });

  it("a counted Same row, an Only the expert row and an ungraded row keep their labels", () => {
    mountChips(fixture, [1, 1, 0]);
    expect(labels()).toContain("Only the expert");
    expect(labels()).toContain("Not graded");
    unmount(app);
    target.remove();
    mountChips(discarding(0), [0, 0]);
    expect(labels()[0]).toBe("Same");
  });

  it("the rows that count add up to the score", () => {
    const cases: [Puzzle, number[]][] = [afterAttack(), bothHeldNothing(), noted(), [movedPlay(), [1, 0, 0]], [fixture, [1, 1, 0]], [fixture, [1, 0, 2, 1, 0, 0, 0, 0, 0, 2, 0, 0]]];
    for (const [p, path] of cases) {
      const r = compare(p, path);
      mountChips(p, path);
      const counted = labels().filter((l) => ["Same", "Different", "Only you", "Only the expert"].includes(l!));
      expect(counted.length).toBe(r.total);
      expect(counted.filter((l) => l === "Same").length).toBe(r.matched);
      unmount(app);
      target.remove();
    }
  });
});

it("has no score of its own", () => {
  mountChips(fixture, [1, 1, 0]);
  expect(target.querySelector(".score")).toBeNull();
  expect(target.textContent).not.toMatch(/Matched/);
});
