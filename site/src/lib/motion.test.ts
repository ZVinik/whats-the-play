import { describe, expect, it } from "vitest";
import { card, hidden, land, view } from "../test/fixture";
import { drawn, flashesRed, glide, leaving, pairs } from "./motion";
import type { Frame } from "./play";

const frame = (v: ReturnType<typeof view>, final = false): Frame => ({ view: v, edge: 0, final });
const board = (battlefield = [card(12, "Bear"), land(13, "Forest")], rest: NonNullable<Parameters<typeof view>[0]>["expert"] = {}) =>
  view({ expert: { battlefield, ...rest } });

describe("pairs", () => {
  it("pairs by ID mid-run", () => {
    const [a, b] = [board(), board([card(12, "Bear", { tapped: true }), land(13, "Forest"), card(14, "Elk")])];
    expect(pairs(frame(a), frame(b))).toEqual([[12, 12], [13, 13]]);
  });

  // The node a run ends on may come from another run with other IDs, so a Bear is never sent to a Forest by its ID.
  it("final frame pairs by description", () => {
    const next = board([card(40, "Bear"), land(12, "Forest")]);
    expect(pairs(frame(board()), frame(next, true))).toEqual([[12, 40], [13, 12]]);
  });
});

describe("pairs, in the final frame", () => {
  // `entries` lists the hand before the battlefield, so a name-only pass would hand the old Bear's place to the new one.
  it("a tapped Bear in play does not pair with a Bear just drawn", () => {
    const prev = board([card(12, "Bear")]);
    const next = board([card(40, "Bear", { tapped: true })], { hand: [card(41, "Bear")], library_count: 29 });
    expect(pairs(frame(prev), frame(next, true))).toEqual([[12, 40]]);
    expect(drawn(prev, next, true)).toEqual([{ id: 41, seat: "expert" }]);
  });
});

describe("leaving", () => {
  it("a dying creature leaves for its graveyard", () => {
    const next = board([land(13, "Forest")], { graveyard: [card(12, "Bear")] });
    expect(leaving(board(), next)).toEqual([{ id: 12, to: "expert-graveyard" }]);
  });

  it("a bounced card leaves for the hand", () => {
    const next = board([land(13, "Forest")], { hand: [card(12, "Bear")] });
    expect(leaving(board(), next)).toEqual([{ id: 12, to: "expert-hand" }]);
  });

  it("an exiled card leaves for exile", () => {
    const next = view({ expert: { battlefield: [land(13, "Forest")] }, opponent: { exile: [card(12, "Bear")] } });
    expect(leaving(board(), next)).toEqual([{ id: 12, to: "opponent-exile" }]);
  });

  it("a token that vanishes leaves for the graveyard, a spell that left the hand for the stack does not", () => {
    const prev = board([card(12, "Soldier", { token: true })], { hand: [card(3, "Shock")] });
    expect(leaving(prev, board([]))).toEqual([{ id: 12, to: "expert-graveyard" }]);
  });
});

describe("drawn", () => {
  const hand = (...cards: ReturnType<typeof card>[]) => view({ expert: { hand: cards, library_count: 30 - cards.length } });

  it("a drawn card comes from the library", () => {
    const prev = view({ expert: { hand: [card(3, "Shock")], library_count: 30 } });
    const next = view({ expert: { hand: [card(3, "Shock"), card(30, "Bear")], library_count: 29 } });
    expect(drawn(prev, next)).toEqual([{ id: 30, seat: "expert" }]);
  });

  it("a card returned to hand is not drawn", () => {
    const next = board([land(13, "Forest")], { hand: [card(12, "Bear")] });
    expect(drawn(board(), next)).toEqual([]);
  });

  it("takes at most as many cards as the library fell, in order", () => {
    const prev = view({ expert: { library_count: 30 } });
    const next = view({ expert: { hand: [card(31, "A"), card(32, "B")], library_count: 29 } });
    expect(drawn(prev, next)).toEqual([{ id: 31, seat: "expert" }]);
  });

  it("an opponent's hidden draw counts for the opponent", () => {
    const prev = view({ opponent: { library_count: 30 } });
    const next = view({ opponent: { hand: [hidden(21)], library_count: 29 } });
    expect(drawn(prev, next)).toEqual([{ id: 21, seat: "opponent" }]);
  });

  it("a card the library named is still a draw", () => {
    const prev = view({ expert: { library: [card(30, "Bear")], library_count: 30 } });
    const next = view({ expert: { hand: [card(30, "Bear")], library_count: 29 } });
    expect(drawn(prev, next)).toEqual([{ id: 30, seat: "expert" }]);
  });

  it("a draw into the final frame pairs by description", () => {
    const prev = hand(card(12, "Bear"));
    const next = hand(card(40, "Bear"), card(41, "Forest"));
    expect(drawn(prev, next, true)).toEqual([{ id: 41, seat: "expert" }]);
  });
});

describe("flashesRed", () => {
  const step = (kind: "damage" | "trigger" | "resolve") => ({ kind, diff: {} });
  it("is a damage step's frame, or one a damage step merged into", () => {
    expect(flashesRed({ ...frame(view()), step: step("damage") })).toBe(true);
    expect(flashesRed({ ...frame(view()), step: step("trigger"), merged: [step("damage")] })).toBe(true);
    expect(flashesRed({ ...frame(view()), step: step("resolve") })).toBe(false);
    expect(flashesRed(frame(view()))).toBe(false);
  });
});

// A pile is a card-sized box a ghost shrinks into; a split board's count is a line of text, which a scale would stretch.
describe("glide to a count", () => {
  const fly = (counted: boolean) => {
    const calls: Keyframe[][] = [];
    Element.prototype.animate = function (frames: Keyframe[]) {
      calls.push(frames);
      return { finish() {}, onfinish: null } as unknown as Animation;
    } as unknown as Element["animate"];
    window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    const table = document.createElement("div");
    const dest = table.appendChild(document.createElement("span"));
    dest.setAttribute("data-zone", "opponent-graveyard");
    if (counted) dest.setAttribute("data-count", "");
    dest.getBoundingClientRect = () => new DOMRect(300, 0, 80, 16);
    const ghost = document.createElement("div");
    const s = { rects: new Map([[20, new DOMRect(100, 100, 40, 56)]]), ghosts: new Map([[20, { el: ghost, to: "opponent-graveyard" }]]) };
    glide(table, s, view(), frame(view()), 100);
    delete (Element.prototype as Partial<Element>).animate;
    delete (window as Partial<Window>).matchMedia;
    return calls[0][1].transform as string;
  };

  it("travels to a count's centre without scaling, and scales into a pile", () => {
    expect(fly(true)).toBe("translate(220px, -120px) scale(1)");
    expect(fly(false)).toBe("translate(220px, -120px) scale(2)");
  });
});
