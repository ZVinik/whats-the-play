import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPEEDS } from "../lib/play";
import { card, fixture, hidden, info, land, node, puzzle, view, withStops } from "../test/fixture";
import type { RunStep, ViewCard } from "../lib/puzzle";
import { CARD_BACK } from "../lib/interact";
import { button, cardEl, cleanup, click, render, target } from "../test/board";

afterEach(cleanup);

// jsdom has no Web Animations, no matchMedia and no layout: the stubs record each animation (and whether finish() was
// called on it), say whether motion is reduced, and give rects by where a card sits: in a fight's column, at a library
// pile, or anywhere else.
describe("Board arrows", () => {
  it("a targeted stack item in the shown view draws an arrow to its target", () => {
    render([0, 2]);
    expect(target.querySelectorAll("svg.arrows line").length).toBe(1);
    click(button("Resolve Shock"));
    expect(target.querySelectorAll("svg.arrows line").length).toBe(0);
  });
});

describe("Board motion", () => {
  let calls: { el: Element; frames: Keyframe[]; done: ReturnType<typeof vi.fn> }[] = [];
  let reduced = false;
  const rect = (left: number, top = 0) => ({ left, top, right: left + 10, bottom: top + 10, width: 10, height: 10, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  const rectOf = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    calls = [];
    reduced = false;
    Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[]) {
      const done = vi.fn();
      calls.push({ el: this, frames, done });
      return { finish: done } as unknown as Animation;
    }) as unknown as Element["animate"];
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return this.closest(".fights") ? rect(100) : this.getAttribute("data-zone")?.endsWith("-library") ? rect(500) : rect(0);
    };
    window.matchMedia = vi.fn((q: string) => ({ matches: reduced && q.includes("reduce") })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
    Element.prototype.getBoundingClientRect = rectOf;
    delete (window as Partial<Window>).matchMedia;
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const press = async (el: Element | null) => {
    click(el);
    await settle();
  };

  it("playing a Mountain slides it onto the top of its pile", async () => {
    render();
    await press(cardEl(1).querySelector("button"));
    expect(calls.length).toBe(1);
    expect(calls[0].el.getAttribute("data-card")).toBe("1");
    expect(calls[0].el.closest(".lands")).not.toBeNull();
    expect(calls[0].frames[0].transform).not.toBe("none");
  });

  it("a cast from the hand slides to the stack", async () => {
    render([], withStops(fixture, 5));
    await press(cardEl(3).querySelector("button"));
    expect(calls.length).toBe(0);
    await press(cardEl(20).querySelector("button"));
    expect(calls.length).toBe(1);
    expect(calls[0].el.matches(".stack-card")).toBe(true);
    expect(calls[0].el.getAttribute("data-name")).toBe("Shock");
  });

  it("Fae Adventurer slides to its stack card", async () => {
    render();
    click(target.querySelector('[aria-label="Your exile"]'));
    await press(cardEl(9).querySelector("button"));
    expect(calls.length).toBe(1);
    expect(calls[0].el.getAttribute("data-name")).toBe("Fae Adventurer");
  });

  it("passing to resolve your creature spell slides it from the stack to the battlefield", async () => {
    render([2]);
    await press(button("Resolve Fae Adventurer"));
    expect(calls.length).toBe(1);
    expect(calls[0].el.getAttribute("data-card")).toBe("9");
  });

  // Shock leaves no permanent to slide, and the 2/3 Bears it hits survives: it only flashes red.
  it("resolving Shock slides no card; its target flashes", async () => {
    render([0, 2]);
    await press(button("Resolve Shock"));
    expect(calls.map((c) => c.el.closest("[data-card]")?.getAttribute("data-card"))).toEqual(["20"]);
    expect(calls[0].el.classList.contains("face")).toBe(true);
  });

  it("a trigger of a permanent already in play resolving animates nothing", async () => {
    const board = view({ expert: { battlefield: [card(4, "Grizzly Bears")] }, stack: [{ name: "Grizzly Bears", controller: "expert", targets: [] }] });
    const after = view({ expert: { battlefield: [card(4, "Grizzly Bears")] } });
    render([], puzzle([node(0, "priority", board, [[0, { action: "pass" }, 1], [1, { action: "activate", card: 4, ability: "x" }, 1]]), node(1, "priority", after)], { cards: { "Grizzly Bears": info("Grizzly Bears") } }));
    await press(button("Resolve Grizzly Bears"));
    expect(calls.length).toBe(0);
  });

  it("a cast card a choice node still shows in hand waits for its stack card", async () => {
    const p = withStops(fixture, 5);
    p.nodes.find((n) => n.id === 1)!.state.expert.hand.push(card(3, "Shock", { power: 0, toughness: 0 }));
    render([], p);
    await press(cardEl(3).querySelector("button"));
    expect(calls.length).toBe(0);
    await press(target.querySelector('.opponent [data-card="20"] button'));
    expect(calls.length).toBe(1);
    expect(calls[0].el.matches(".stack-card")).toBe(true);
  });

  it("Undo animates nothing, and drops a move still pending", async () => {
    const r = render();
    await press(cardEl(3).querySelector("button"));
    await press(button("Undo"));
    expect(r.walk.path).toEqual([]);
    await press(button("Go to combat"));
    expect(calls.length).toBe(0);
  });

  it("an unpayable cast leaves no departure for the next move to animate", async () => {
    const bear = (id: number) => card(id, "Bear");
    const lands = [land(1, "Mountain"), land(2, "Forest")];
    const at = (hand: ViewCard[], phase = "MAIN1") => view({ phase, expert: { hand, battlefield: [...lands, bear(9)] } });
    const cards = {
      Bear: { ...info("Bear"), costs: ["{1}"], instant: [false], mana: [] },
      Mountain: { ...info("Mountain"), land: true, mana: ["{T}: Add {R}."] },
      Forest: { ...info("Forest"), land: true, mana: ["{T}: Add {G}."] },
    };
    render([], puzzle([
      node(0, "priority", at([bear(5)]), [[0, { action: "cast", card: 5, face: "Bear" }, 2], [1, { action: "pass" }, 1]]),
      node(1, "priority", at([bear(5)], "BEGIN_COMBAT"), []),
      node(2, "priority", at([]), []),
    ], { cards }));
    click(cardEl(1).querySelector("button"));
    click(cardEl(2).querySelector("button"));
    await press(cardEl(5).querySelector("button")); // two lands tapped for a {1} spell
    expect(target.querySelector(".log li")).toBeNull(); // rejected: nothing happened
    await press(button("Go to combat"));
    expect(calls.length).toBe(0);
  });

  it("a dragged cast starts at the drop point", async () => {
    render();
    cardEl(2).querySelector("button")!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    target.querySelector(".expert .front")!.dispatchEvent(new MouseEvent("drop", { bubbles: true, cancelable: true, clientX: 300, clientY: 400 }));
    flushSync();
    await settle();
    expect(calls.length).toBe(1);
    expect(calls[0].frames[0].transform).toContain("translate(295px, 395px)"); // dropped centre 300,400 against a land at 5,5
  });

  // cardOptions lends the option that names Island 21 to its identical copy 22: the slide starts at the card clicked,
  // and the Island Forge moved (21) is the one that lands: 222 (clicked) minus 121 (landing) is 101.
  it("the clicked copy slides", async () => {
    const hand = [land(21, "Island"), land(22, "Island")];
    const cards = { Island: { ...info("Island"), land: true, mana: ["{T}: Add {U}."] } };
    render([], puzzle([
      node(0, "priority", view({ expert: { hand } }), [[0, { action: "play_land", card: 21 }, 1], [1, { action: "pass" }, 1]]),
      node(1, "priority", view({ expert: { hand: [hand[1]], battlefield: [hand[0]] } }), [[0, { action: "pass" }, 1], [1, { action: "play_land", card: 22 }, 1]]),
    ], { cards }));
    const at = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const id = this.getAttribute("data-card");
      return id === "22" ? rect(222) : id === "21" ? rect(121) : at.call(this);
    };
    await press(cardEl(22).querySelector("button"));
    const slid = calls.filter((c) => c.el.getAttribute("data-card") === "21");
    expect(slid).toHaveLength(1);
    expect(slid[0].el.closest(".lands")).not.toBeNull();
    expect(slid[0].frames[0].transform).toContain("translate(101px");
  });

  describe("between frames", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const cards = { Bears: info("Bears"), Wolf: info("Wolf"), Shock: info("Shock") };
    const at = (extra: Parameters<typeof view>[0] = {}) =>
      view({ expert: { hand: [card(3, "Shock")], battlefield: [card(4, "Bears")] }, ...extra, opponent: { battlefield: [card(20, "Wolf")], ...extra.opponent } });
    const step = (kind: RunStep["kind"], diff: RunStep["diff"], extra: Partial<RunStep> = {}): RunStep => ({ kind, diff, ...extra });
    const run = (steps: RunStep[]) => {
      // Both priority nodes offer a second option: a pass-only one is passed by the site, and the run would not wait.
      const act = { action: "activate" as const, card: 4, ability: "x" };
      const p = puzzle([node(0, "priority", at(), [[0, { action: "pass" }, 1], [1, act, 1]]), node(1, "priority", at({ phase: "MAIN2" }), [[0, { action: "pass" }, 2], [1, act, 2]]), node(2, "end", at())], { cards });
      p.nodes[0].options[0].steps = steps;
      return p;
    };
    const attackers = step("attackers", { combat: [{ attacker: 4, blockers: [] }] });
    const blockers = step("blockers", { combat: [{ attacker: 4, blockers: [20] }] });
    const damage = step("damage", { combat: [], opponent: { life: 17 } });
    const go = async (ms = 0) => {
      flushSync();
      await vi.advanceTimersByTimeAsync(ms);
      flushSync();
    };
    const pass = () => click([...target.querySelectorAll(".go-btn")].at(-1)!);
    const life = () => target.querySelector('[aria-label^="The opponent\'s life"]')!.getAttribute("aria-label")!.replace(/\D+/g, "");
    const ghosts = () => target.querySelectorAll(".ghost").length;

    it("an attacker slides into its combat slot", async () => {
      render([], run([attackers]));
      pass();
      await go();
      expect(calls.map((c) => c.el.getAttribute("data-card"))).toEqual(["4"]);
      expect(calls[0].frames[0].transform).toContain("translate(-100px");
    });

    it("blockers move into place too", async () => {
      render([], run([attackers, blockers]));
      pass();
      await go();
      click(button("Continue to blocks"));
      await go();
      expect(calls.map((c) => c.el.getAttribute("data-card"))).toContain("20");
    });

    it("a new frame finishes the last frame's animations", async () => {
      render([], run([attackers, blockers]));
      pass();
      await go();
      const first = calls[0];
      expect(first.done).not.toHaveBeenCalled();
      click(button("Continue to blocks"));
      await go();
      expect(first.done).toHaveBeenCalledOnce();
    });

    it("no ghost stays behind after two fast frames", async () => {
      const dies = step("deaths", { opponent: { battlefield: [], graveyard: [card(20, "Wolf")] } }, { cards: [20] });
      render([], run([dies, step("resolve", { opponent: { life: 19 } }, { card: 3 })]));
      const speed = target.querySelector('select[aria-label="Speed"]') as HTMLSelectElement;
      speed.value = "Fast";
      speed.dispatchEvent(new Event("change", { bubbles: true }));
      flushSync();
      pass();
      await go();
      expect(ghosts()).toBe(1);
      expect(calls.at(-1)!.frames.length).toBeGreaterThan(1);
      await go(SPEEDS.Normal);
      expect(life()).toBe("19");
      expect(ghosts()).toBe(0);
      await go(SPEEDS.Normal);
      expect(ghosts()).toBe(0);
      expect(calls[0].done).toHaveBeenCalled();
    });

    it("the ghost of a creature that died in combat damage flashes red", async () => {
      render([], run([attackers, blockers, step("damage", { combat: [], opponent: { battlefield: [], graveyard: [card(20, "Wolf")] } })]));
      pass();
      await go();
      click(button("Continue to blocks"));
      await go();
      click(button("Continue to combat damage"));
      await go();
      const ghost = calls.find((c) => c.el.classList.contains("ghost"))!;
      expect(ghost.frames.some((f) => String(f.filter ?? "").includes("sepia"))).toBe(true);
    });

    it("reduced motion plays without slides", async () => {
      reduced = true;
      render([], run([attackers, blockers, damage]));
      pass();
      await go();
      click(button("Continue to blocks"));
      await go();
      click(button("Continue to combat damage"));
      await go();
      expect(life()).toBe("17");
      expect(calls.length).toBe(0);
      expect(ghosts()).toBe(0);
    });

    it("a drawn card slides from the library pile", async () => {
      render([], run([step("phase", { phase: "DRAW", expert: { hand: [3, card(30, "Bears")], library_count: 29 } }, { phase: "DRAW" })]));
      pass();
      await go();
      expect(calls.map((c) => c.el.getAttribute("data-card"))).toEqual(["30"]);
      expect(calls[0].frames[0].transform).toContain("translate(500px, 0px)"); // the pile is at 500, the hand card at 0
    });

    it("an opponent's draw slides a card back", async () => {
      render([], run([step("phase", { phase: "DRAW", opponent: { hand: [hidden(31)], library_count: 29 } }, { phase: "DRAW" })]));
      pass();
      await go();
      expect(calls.map((c) => c.el.getAttribute("data-card"))).toEqual(["31"]);
      expect(calls[0].el.querySelector("img")!.getAttribute("src")).toBe(CARD_BACK);
      expect(calls[0].frames[0].transform).toContain("translate(500px, 0px)");
    });
  });

  it("reduced motion animates nothing", async () => {
    reduced = true;
    render();
    await press(cardEl(1).querySelector("button"));
    expect(calls.length).toBe(0);
  });
});
