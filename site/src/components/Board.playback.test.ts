import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPEEDS } from "../lib/play";
import { type Walk } from "../lib/walk";
import { card, fixture, hidden, info, land, node, puzzle, view } from "../test/fixture";
import type { Option, Puzzle, PuzzleNode, RunStep } from "../lib/puzzle";
import { button, cardEl, cleanup, click, render, target } from "../test/board";

afterEach(cleanup);

describe("Board playback", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // The opponent's life tells which frame shows: each step sets a new total.
  const life = () => target.querySelector('[aria-label^="The opponent\'s life"]')!.getAttribute("aria-label")!.replace(/\D+/g, "");
  // jsdom has no `inert` and Svelte sets the property, so read it back as an expando.
  const inert = (sel: string) => (target.querySelector(sel) as HTMLElement & { inert?: boolean }).inert;
  const after = (ms: number) => {
    vi.advanceTimersByTime(ms);
    flushSync();
  };
  const step = (kind: RunStep["kind"], oppLife: number, extra: Partial<RunStep> = {}): RunStep => ({
    kind,
    ...extra,
    diff: { opponent: { life: oppLife }, ...extra.diff },
  });
  const cards = { Bears: info("Bears"), Wolf: info("Wolf"), Shock: info("Shock") };
  const board = (extra: Parameters<typeof view>[0] = {}) =>
    view({ expert: { hand: [card(3, "Shock")], battlefield: [card(4, "Bears")] }, ...extra, opponent: { battlefield: [card(20, "Wolf")], ...extra.opponent } });
  // Node 0 passes into node 1 (life 16, main 2, one extra action) through `steps`; opponent life starts at 20. Node 0
  // has a second option, so the opening doesn't take it as a forced root.
  const run = (steps: RunStep[], extra: Partial<Puzzle> = {}) => {
    const next = node(1, "priority", board({ phase: "MAIN2", opponent: { life: 16 } }), [
      [0, { action: "pass" }, 2],
      [1, { action: "activate", card: 4, ability: "x" }, 2],
      [2, { action: "activate", card: 99, ability: "x" }, 2],
    ]);
    const p = puzzle([node(0, "priority", board({ opponent: { life: 20 } }), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 4, ability: "x" }, 1]]), next, node(2, "end", board())], { cards, ...extra });
    p.nodes[0].options[0].steps = steps;
    return p;
  };
  const resolves = [step("resolve", 19, { card: 3 }), step("resolve", 18, { card: 4, ability: true })];
  const attack = [
    step("attackers", 19, { diff: { combat: [{ attacker: 4, blockers: [] }] } }),
    step("blockers", 18, { diff: { combat: [{ attacker: 4, blockers: [20] }] } }),
    step("damage", 17, { diff: { combat: [] } }),
  ];
  const pass = () => click([...target.querySelectorAll(".go-btn")].at(-1)!);
  // The middle hint no longer names the phase: the step ladder does.
  const ladder = () => target.querySelector(".now")!.textContent;

  it("a pass plays its steps one per second", () => {
    const r = render([], run(resolves));
    pass();
    expect(life()).toBe("19");
    after(SPEEDS.Normal - 1);
    expect(life()).toBe("19");
    after(1);
    expect(life()).toBe("18");
    after(SPEEDS.Normal);
    expect(life()).toBe("16");
    expect(r.walk.path).toEqual([0]);
  });

  it("pauses before blocks until Continue", () => {
    render([], run(attack));
    pass();
    const go = button("Continue to blocks") as HTMLButtonElement;
    expect(go.disabled).toBe(false);
    expect(go.closest("[inert]")).toBeNull();
    after(5000);
    expect(life()).toBe("19");
    click(go);
    expect(life()).toBe("18");
    click(button("Continue to combat damage"));
    expect(life()).toBe("17");
    after(SPEEDS.Normal);
    expect(life()).toBe("16");
    expect(ladder()).toBe("Main 2");
  });

  describe("Undo mid-run", () => {
    // The attackers edge carries the run, so Undo crosses the edge whose blocks the run has not shown yet.
    const attacking = () => {
      const p = run(attack);
      p.nodes[0] = node(0, "attackers", board({ opponent: { life: 20 } }), [[0, { attackers: [4] }, 1], [1, { attackers: [] }, 1]]);
      p.nodes[0].options[0].steps = attack;
      return p;
    };
    const declare = (r: { walk: Walk }) => {
      click(cardEl(4).querySelector("button"));
      click(button("Attack"));
      expect(r.walk.path).toEqual([0]);
    };

    it("at the pause before blocks needs no confirmation and flags nothing", () => {
      const r = render([], attacking());
      declare(r);
      expect(button("Continue to blocks")).not.toBeNull();
      click(button("Undo"));
      expect(target.textContent).not.toContain("Going back will flag");
      expect(r.walk.path).toEqual([]);
      expect(r.walk.explored.size).toBe(0);
    });

    it("once the blockers frame has shown still confirms and flags blocks", () => {
      const r = render([], attacking());
      declare(r);
      click(button("Continue to blocks"));
      click(button("Undo"));
      expect(target.textContent).toContain("You've seen the blocks. Going back will flag this attempt.");
      click(button("Go back"));
      expect(r.walk.path).toEqual([]);
      expect([...r.walk.explored]).toEqual(["blocks"]);
    });
  });

  it("prompts are hidden mid-run", () => {
    render([], run(resolves));
    pass();
    expect(target.textContent).not.toContain("Other actions");
    after(SPEEDS.Normal);
    after(SPEEDS.Normal);
    expect(target.textContent).toContain("Other actions");
  });

  it("undo then the same option plays the run again", () => {
    const r = render([], run(resolves));
    pass();
    after(SPEEDS.Normal);
    after(SPEEDS.Normal);
    click(button("Undo"));
    expect(life()).toBe("20");
    pass();
    expect(r.walk.path).toEqual([0]);
    expect(life()).toBe("19");
    after(SPEEDS.Normal);
    expect(life()).toBe("18");
  });

  it("skip jumps to the node", () => {
    render([], run(attack));
    pass();
    click(button("Skip"));
    expect(life()).toBe("16");
    expect(ladder()).toBe("Main 2");
    expect((button("Skip") as HTMLButtonElement).disabled).toBe(true);
  });

  it("speed changes the pace", () => {
    const pick = (v: string) => {
      const sel = target.querySelector('select[aria-label="Speed"]') as HTMLSelectElement;
      sel.value = v;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      flushSync();
    };
    render([], run(resolves));
    expect((target.querySelector('select[aria-label="Speed"]') as HTMLSelectElement).value).toBe("Normal");
    pick("Fast");
    pass();
    after(SPEEDS.Fast - 1);
    expect(life()).toBe("19");
    after(1);
    expect(life()).toBe("18");
    click(button("Undo"));
    pick("Slow");
    pass();
    after(SPEEDS.Slow - 1);
    expect(life()).toBe("19");
    after(1);
    expect(life()).toBe("18");
  });

  it("the board is inert mid-run", () => {
    const r = render([], run(resolves));
    pass();
    expect(inert(".main")).toBe(true);
    expect(inert(".zones.expert")).toBe(true);
    // jsdom has no hit-testing, so a click gets through that a browser's inert would stop; the handler holds too.
    cardEl(4).querySelector("button")?.click();
    flushSync();
    expect(r.walk.path).toEqual([0]);
    after(SPEEDS.Normal);
    after(SPEEDS.Normal);
    expect(inert(".main")).toBe(false);
  });

  it("undo mid-run cancels the timer", () => {
    const r = render([], run(resolves));
    pass();
    click(button("Undo"));
    after(5000);
    expect(r.walk.path).toEqual([]);
    expect(life()).toBe("20");
  });

  it("lock in mid-run finishes the run", () => {
    const onlock = vi.fn();
    render([], run(resolves), onlock);
    pass();
    click(button("Lock in now"));
    expect(onlock).toHaveBeenCalledOnce();
    expect(life()).toBe("16");
  });

  it("opening a puzzle with root steps plays them", () => {
    const p = run([], { root_start: board({ phase: "UNTAP", opponent: { life: 20 } }), root_steps: resolves });
    p.nodes[0].state = board({ opponent: { life: 17 } });
    render([], p);
    expect(life()).toBe("20");
    after(SPEEDS.Normal);
    expect(life()).toBe("19");
    after(SPEEDS.Normal);
    expect(life()).toBe("18");
    after(SPEEDS.Normal);
    expect(life()).toBe("17");
  });

  it("a move from the root does not replay the root steps", () => {
    const p = run(resolves, { root_start: board({ phase: "UNTAP" }), root_steps: [step("resolve", 21, { card: 3 })] });
    render([], p);
    click(button("Skip"));
    pass();
    expect(life()).toBe("19");
    after(SPEEDS.Normal);
    expect(life()).toBe("18");
  });

  it("an edge without steps shows the node at once", () => {
    const r = render([], run([]));
    pass();
    expect(life()).toBe("16");
    expect(r.walk.path).toEqual([0]);
    expect(inert(".main")).toBe(false);
  });

  it("the log grows with the frames", () => {
    render([], run(resolves));
    pass();
    const log = () => target.querySelector(".log")!.textContent!;
    expect(log()).toContain("Shock resolves");
    expect(log()).not.toContain("Bears' ability resolves");
    after(SPEEDS.Normal);
    expect(log()).toContain("Bears' ability resolves");
  });
  // A step that changed only the phase has no frame of its own, so a forward run starts on the next frame and never
  // offers a Continue for the empty phase.
  it("a forward run starts on the frame after a phase-only first step", () => {
    const steps = [
      { kind: "phase" as const, phase: "COMBAT_BEGIN", diff: { phase: "COMBAT_BEGIN" } },
      step("attackers", 19, { diff: { combat: [{ attacker: 4, blockers: [] }] } }),
    ];
    render([], run(steps));
    pass();
    expect(button("Continue to attackers")).toBeNull();
    expect(life()).toBe("19"); // the phase-only step has no frame, so the first beat is the attackers frame
  });

  it("the root run does not pause on its first frame either", () => {
    const rootSteps = [{ kind: "phase" as const, phase: "UPKEEP", diff: { phase: "UPKEEP", opponent: { life: 19 } } }];
    render([], run([], { root_start: board({ phase: "UNTAP", opponent: { life: 20 } }), root_steps: rootSteps }));
    expect(button("Continue to upkeep")).toBeNull();
    after(SPEEDS.Normal);
    expect(life()).toBe("19");
    after(SPEEDS.Normal);
    expect(life()).toBe("20");
  });

  it("an old run's timer does not fire early in the next run (Undo)", () => {
    render([], run(resolves));
    pass();
    after(SPEEDS.Normal / 2);
    click(button("Undo"));
    pass();
    after(SPEEDS.Normal / 2);
    expect(life()).toBe("19");
    after(SPEEDS.Normal / 2);
    expect(life()).toBe("18");
  });

  it("Reset mid-turn asks first, and confirming returns to the root", () => {
    // Past the blocks, so going back is a flagged attempt: the same guard Undo has, taken for the whole turn.
    const r = render([1, 0, 2, 0, 0, 0, 0, 0, 0, 2]);
    click(button("Reset"));
    expect(target.textContent).toContain("You've seen the blocks. Going back will flag this attempt.");
    click(button("Cancel"));
    expect(r.walk.path.length).toBe(10);
    click(button("Reset"));
    click(button("Go back"));
    expect(r.walk.path).toEqual([]);
    expect([...r.walk.explored]).toEqual(["blocks"]);
    expect(target.textContent).not.toContain("Going back will flag");
  });

  it("an old run's timer does not fire early in the next run (Reset, confirmed)", () => {
    // A card was drawn, and the first frame shows it, so going back asks first.
    const p = run([step("resolve", 19, { card: 3, diff: { expert: { library_count: 29 } } }), resolves[1]]);
    p.nodes[1].state.expert.library_count = 29;
    render([], p);
    pass();
    after(SPEEDS.Normal / 2);
    click(button("Reset"));
    click(button("Go back"));
    pass();
    after(SPEEDS.Normal / 2);
    expect(life()).toBe("19");
    after(SPEEDS.Normal / 2);
    expect(life()).toBe("18");
  });

  // After an opponent's targeted play the run resumes into its resolution, not into the next boundary.
  it("Continue names a boundary only when the next frame is one", () => {
    const stack = [{ name: "Shock", controller: "opponent" as const, targets: [4] }];
    const steps = [
      step("cast", 20, { player: "opponent", card: 20, diff: { stack } }),
      step("resolve", 20, { card: 20, diff: { stack: [] } }),
      step("attackers", 19, { diff: { combat: [{ attacker: 4, blockers: [] }] } }),
    ];
    render([], run(steps));
    pass();
    expect(button("Continue")).not.toBeNull();
    expect(target.querySelector(".go-btn")!.textContent!.trim()).toBe("Continue");
  });

  // A death trigger shares the damage frame, so the boundary the next frame carries is the merged damage step.
  it("Continue names a boundary merged into the next frame", () => {
    const steps = [
      step("resolve", 19, { card: 3 }),
      step("damage", 18, { diff: { combat: [] } }),
      step("trigger", 18, { fired: { player: "opponent", card: "Wolf" }, diff: { stack: [{ name: "Wolf", controller: "opponent" as const, targets: [] }] } }),
    ];
    render([], run(steps));
    pass();
    expect(button("Continue to combat damage")).not.toBeNull();
  });

  it("numbers the log's events without counting its phase headings", () => {
    const steps = [{ kind: "phase" as const, phase: "COMBAT_BEGIN", diff: { phase: "COMBAT_BEGIN" } }, ...resolves];
    render([], run(steps));
    pass();
    click(button("Skip"));
    const items = [...target.querySelectorAll<HTMLLIElement>(".log li")];
    expect(items.some((li) => li.classList.contains("heading"))).toBe(true);
    const numbered = items.filter((li) => !li.classList.contains("heading"));
    expect(numbered.map((li) => li.value)).toEqual(numbered.map((_, i) => i + 1));
  });
});

describe("Board playback highlights", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // The child node's own marks (the blue glow of a playable card, a choice's targets and dimming) belong to the board
  // after the run, not to the older board the run is showing.
  const v = (life: number) => view({ expert: { hand: [card(3, "Shock")], battlefield: [card(4, "Bears")] }, opponent: { life } });
  const marked = (child: PuzzleNode, mark: string) => {
    const p = puzzle([node(0, "priority", v(20), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 4, ability: "x" }, 1]]), child, node(2, "end", v(16))], { cards: { Bears: info("Bears"), Shock: info("Shock") } });
    p.nodes[0].options[0].steps = [{ kind: "resolve", card: 3, diff: { opponent: { life: 19 } } }];
    render([], p);
    click([...target.querySelectorAll(".go-btn")].at(-1)!);
    expect(target.querySelector(mark)).toBeNull();
    vi.advanceTimersByTime(SPEEDS.Normal);
    flushSync();
    expect(target.querySelector(mark)).not.toBeNull();
  };

  it("the playable glow waits for the run's end", () => {
    marked(node(1, "priority", v(16), [[0, { action: "cast", card: 3 }, 2]]), ".playable");
  });

  it("a choice's marks wait for the run's end", () => {
    marked(node(1, "discard", v(16), [[0, { cards: [4] }, 2]]), ".tgt");
  });
});

describe("Board autoplay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const cards = { Bears: info("Bears"), Wolf: info("Wolf"), Shock: info("Shock"), Mountain: { ...info("Mountain"), land: true, mana: ["{T}: Add {R}."] } };
  const at = (extra: Parameters<typeof view>[0] = {}) =>
    view({ expert: { hand: [card(3, "Shock")], battlefield: [card(4, "Bears")] }, ...extra, opponent: { battlefield: [card(20, "Wolf")], ...extra.opponent } });
  const step = (kind: RunStep["kind"], oppLife: number, extra: Partial<RunStep> = {}): RunStep => ({ kind, ...extra, diff: { opponent: { life: oppLife }, ...extra.diff } });
  const life = () => target.querySelector("[aria-label^=\"The opponent's life\"]")!.getAttribute("aria-label")!.replace(/\D+/g, "");
  const after = (ms: number) => {
    vi.advanceTimersByTime(ms);
    flushSync();
  };
  const log = () => target.querySelector(".log")!.textContent!;
  const hold = (speed: number) => Math.max(2 * speed, 1200);
  const something: Option["label"] = { action: "activate", card: 4, ability: "x" };
  const go = () => click([...target.querySelectorAll(".go-btn")].at(-1)!);
  const attack = [
    step("attackers", 19, { diff: { combat: [{ attacker: 4, blockers: [] }] } }),
    step("blockers", 18, { diff: { combat: [{ attacker: 4, blockers: [20] }] } }),
    step("damage", 17, { diff: { combat: [] } }),
  ];
  // Node 0 passes (through the attack) to node 1, which is `next`; opponent life starts at 20.
  const attackTo = (next: PuzzleNode) => {
    const p = puzzle([node(0, "priority", at({ opponent: { life: 20 } }), [[0, { action: "pass" }, 1], [1, something, 1]]), next, node(2, "end", at({ phase: "END_TURN", opponent: { life: 17 } }))], { cards });
    p.nodes[0].options[0].steps = attack;
    return p;
  };
  const forcedNext = () => node(1, "priority", at({ phase: "MAIN2", opponent: { life: 17 } }), [[0, { action: "pass" }, 2]]);
  const realNext = () => node(1, "priority", at({ phase: "MAIN2", opponent: { life: 17 } }), [[0, { action: "pass" }, 2], [1, something, 2]]);

  const root = (options: [number, Option["label"], number][]) =>
    puzzle([node(0, "priority", at({ phase: "MAIN1" }), options), node(1, "priority", at({ phase: "MAIN1" }), [[0, { action: "pass" }, 2], [1, something, 2]]), node(2, "end", at())], {
      cards,
      root_start: at({ phase: "UNTAP", expert: { hand: [] } }),
      root_steps: [
        { kind: "phase", phase: "UPKEEP", diff: { phase: "UPKEEP" } },
        { kind: "phase", phase: "DRAW", diff: { phase: "DRAW", expert: { hand: [card(3, "Shock")] } } },
        { kind: "phase", phase: "MAIN1", diff: { phase: "MAIN1" } },
      ],
    });

  it("the puzzle opens at main 1 without a click", () => {
    render([], root([[0, { action: "pass" }, 1], [1, something, 1]]));
    const clicks = () => [...target.querySelectorAll(".go-btn")].filter((b) => b.textContent!.includes("Continue"));
    for (let t = 0; t < 4; t++) {
      expect(clicks()).toHaveLength(0);
      after(SPEEDS.Normal);
    }
    expect(target.querySelector(".main[inert]")).toBeNull();
    expect(log()).toContain("Upkeep");
    expect(log()).toContain("Draw");
    expect(log()).toContain("Shock");
    expect(target.querySelector(".go-btn")!.textContent!.trim()).toBe("Go to combat");
  });

  it("a forced root is passed as part of the opening", () => {
    const r = render([], root([[0, { action: "pass" }, 1]]));
    after(10 * SPEEDS.Normal);
    expect(r.walk.path).toEqual([0]);
    expect(r.walk.auto).toEqual([0]);
    expect((button("Undo") as HTMLButtonElement).disabled).toBe(true);
    expect((button("Reset") as HTMLButtonElement).disabled).toBe(true);
    expect(log()).toContain("Draw");
  });

  it("a pass-only node is passed by itself", () => {
    const p = puzzle([
      node(0, "priority", at(), [[0, something, 1], [1, { action: "pass" }, 1]]),
      node(1, "priority", at({ phase: "MAIN2" }), [[0, { action: "pass" }, 2]]),
      node(2, "priority", at({ phase: "MAIN2", opponent: { life: 15 } }), [[0, { action: "pass" }, 2], [1, something, 2]]),
    ], { cards });
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([0, 0]);
    expect(r.walk.auto).toEqual([1]);
    click(button("Undo"));
    expect(r.walk.path).toEqual([]);
  });

  it("a land drop stops autoplay", () => {
    const p = puzzle([
      node(0, "priority", at(), [[0, something, 1], [1, { action: "pass" }, 1]]),
      node(1, "priority", at({ expert: { hand: [land(1)] } }), [[0, { action: "play_land", card: 1 }, 2], [1, { action: "pass" }, 2]]),
      node(2, "priority", at(), [[0, { action: "pass" }, 2]]),
    ], { cards });
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
    expect(r.walk.auto).toEqual([]);
  });

  it("a run to the end plays without Continue, holding at a boundary", () => {
    const r = render([], attackTo(forcedNext()));
    go();
    expect(r.walk.path).toEqual([0, 0]);
    expect(life()).toBe("19");
    expect(button("Continue to blocks")).toBeNull();
    after(hold(SPEEDS.Normal) - 1);
    expect(life()).toBe("19");
    after(1);
    expect(life()).toBe("18");
    after(hold(SPEEDS.Normal));
    expect(life()).toBe("17");
    expect(target.querySelector(".lock-centre")).toBeNull();
    after(SPEEDS.Normal);
    expect(target.querySelector(".lock-centre")).not.toBeNull();
    expect(target.querySelector(".go-btn")).toBeNull();
  });

  it("a run to the end holds at least 1.2 s even at Fast", () => {
    render([], attackTo(forcedNext()));
    const speed = target.querySelector('select[aria-label="Speed"]') as HTMLSelectElement;
    speed.value = "Fast";
    speed.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
    go();
    after(1199);
    expect(life()).toBe("19");
    after(1);
    expect(life()).toBe("18");
  });

  it("a run to a real node still pauses", () => {
    render([], attackTo(realNext()));
    go();
    expect(button("Continue to blocks")).not.toBeNull();
    after(10_000);
    expect(life()).toBe("19");
  });

  it("shows no phase text mid-run or at a priority node", () => {
    render([], attackTo(realNext()));
    expect(target.querySelector(".hint")).toBeNull();
    go();
    expect(target.querySelector(".hint")).toBeNull();
    expect(target.textContent).not.toMatch(/playing|paused|your move/i);
  });

  it("keeps the attackers prompt", () => {
    render([4]);
    expect(target.querySelector(".hint")!.textContent).toContain("Choose attackers");
  });

  it("the end node shows a centre Lock in that calls onlock", () => {
    const onlock = vi.fn();
    render([0, 0], attackTo(forcedNext()), onlock);
    const centre = target.querySelector(".lock-centre") as HTMLElement;
    expect(centre.textContent!.trim()).toBe("Lock in my play");
    expect(centre.closest("[inert]")).toBeNull();
    expect(target.querySelector(".controls .pulse")).toBeNull();
    click(centre);
    expect(onlock).toHaveBeenCalledOnce();
  });

  const lockIns = () => [...target.querySelectorAll("button")].filter((b) => b.textContent!.includes("Lock in"));

  it("one Lock in at the end step", () => {
    render([0, 0], attackTo(forcedNext()));
    expect(lockIns().map((b) => b.textContent!.trim())).toEqual(["Lock in my play"]);
    expect([...target.querySelectorAll(".btn-go")]).toEqual(lockIns());
  });

  it("early lock in before the end", () => {
    const onlock = vi.fn();
    render([], fixture, onlock);
    expect(lockIns().map((b) => b.textContent!.trim())).toEqual(["Lock in now"]);
    click(lockIns()[0]);
    expect(onlock).toHaveBeenCalledOnce();
  });
});
