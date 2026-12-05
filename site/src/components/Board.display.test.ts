import { flushSync, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import { app, button, cardEl, cleanup, click, compactBoard, display, framed, target } from "../test/board";

afterEach(cleanup);

describe("Board display mode", () => {
  const stateOf = (id: number) => fixture.nodes.find((n) => n.id === id)!.state;
  const hoverCard = (id: number) => {
    cardEl(id).dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
  };

  it("in display mode draws the given frame and nothing to act with", () => {
    const r = display(framed(stateOf(9)));
    expect(cardEl(8)).not.toBeNull();
    expect(cardEl(20)).not.toBeNull();
    for (const sel of [".controls", ".log", ".go-btn", ".topbar", ".menu", "[data-card] button"]) expect(target.querySelector(sel), sel).toBeNull();
    expect(r.walk.path).toEqual([]);
  });

  it("in display mode shows the hover preview, and drops it on a new frame", () => {
    const r = display(framed(stateOf(9)));
    hoverCard(4);
    expect(target.querySelector(".preview")).not.toBeNull();
    r.show = framed(stateOf(20));
    expect(target.querySelector(".preview")).toBeNull();
  });

  // Reveal rebuilds `show` on every beat, for a board whose frame stayed the same too; the card under the pointer is still there.
  it("in display mode keeps the hover when the same frame comes again", () => {
    const first = framed(stateOf(9));
    const r = display(first);
    hoverCard(4);
    r.show = { frame: first.frame, animate: true };
    expect(target.querySelector(".preview")).not.toBeNull();
  });

  it("in display mode follows a new frame", () => {
    const r = display(framed(stateOf(9)));
    expect(target.querySelector('[data-card="20"]')).not.toBeNull();
    r.show = framed(stateOf(20));
    expect(target.querySelector('[data-card="20"]')).toBeNull();
    expect(target.querySelector('[data-card="60"]')).not.toBeNull();
  });

  it("in display mode keeps a sampled card's mark", () => {
    const v = view({ expert: { exile: [card(70, "Shock", { sampled: true })] } });
    display(framed(v));
    click(target.querySelector('[data-zone="expert-exile"]'));
    expect(cardEl(70).textContent).toContain("simulated");
  });

  it("compact: no rail; the lane holds the opponent's count buttons, the stack, then yours, each with its data-zone", () => {
    display(framed(stateOf(9)));
    expect(target.querySelector(".arena")!.classList.contains("compact")).toBe(false);
    expect(target.querySelector(".rail")).not.toBeNull();
    expect(target.querySelector(".counts")).toBeNull();
    unmount(app);
    target.remove();
    compactBoard(stateOf(9));
    expect(target.querySelector(".arena")!.classList.contains("compact")).toBe(true);
    for (const sel of [".rail", ".zones", ".go", ".pile"]) expect(target.querySelector(sel), sel).toBeNull();
    const lane = target.querySelector(".table > .lane")!;
    const keys = ["opponent-library", "opponent-graveyard", "opponent-exile", "expert-library", "expert-graveyard", "expert-exile"];
    const counts = keys.map((key) => lane.querySelector(`button.count[data-zone="${key}"]`)!);
    counts.forEach((c, i) => expect(c, keys[i]).not.toBeNull());
    expect(counts.map((c) => c.textContent!.replace(/\s+/g, " ").trim().replace(/ \d+$/, ""))).toEqual(["Library", "Graveyard", "Exile", "Library", "Graveyard", "Exile"]);
    const stack = lane.querySelector(".lane-stack")!;
    const before = (x: Element, y: Element) => !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(counts[2], stack) && before(stack, counts[3])).toBe(true);
    expect(target.querySelector(".counts")!.closest(".main")).toBeNull();
  });

  it("compact: a count opens its list", () => {
    compactBoard(view({ expert: { graveyard: [card(70, "Shock")] } }));
    const count = target.querySelector('.lane [data-zone="expert-graveyard"]')!;
    expect(count.textContent).toContain("1");
    expect(target.querySelector(".zone-list")).toBeNull();
    click(count);
    expect(target.querySelector(".lane .zone-list [data-card='70']")).not.toBeNull();
    click(count);
    expect(target.querySelector(".zone-list")).toBeNull();
  });

  it("compact: a count that differs from the other board's is tinted", () => {
    compactBoard(stateOf(9), { differs: ["opponent-graveyard"] });
    expect([...target.querySelectorAll(".lane .diff")].map((e) => e.getAttribute("data-zone"))).toEqual(["opponent-graveyard"]);
  });

  it("the stack lane is present when the stack is empty, and labels each item with its targets", () => {
    compactBoard(view());
    expect(target.querySelector(".lane")).not.toBeNull();
    expect(target.querySelector(".lane .stack-card")).toBeNull();
    unmount(app);
    target.remove();
    const stacked = view({
      stack: [{ name: "Shock", controller: "expert", targets: [20] }, { name: "Fae Adventurer", controller: "expert", targets: [] }],
      opponent: { battlefield: [card(20, "Grizzly Bears")] },
    });
    compactBoard(stacked);
    const items = [...target.querySelectorAll(".lane .lane-item")];
    expect(items.map((i) => i.querySelector(".lane-label")?.textContent ?? null)).toEqual(["→ Grizzly Bears", null]);
    expect(items.map((i) => i.querySelector(".stack-card")!.getAttribute("data-name"))).toEqual(["Shock", "Fae Adventurer"]);
  });

  it("the stack lane shows an item's kind in its own element above the label; spells get none", () => {
    compactBoard(view({
      stack: [
        { name: "Wolf", controller: "opponent", targets: [20], trigger: true },
        { name: "Prodigal Sorcerer", controller: "expert", targets: [], ability: true },
        { name: "Shock", controller: "expert", targets: [] },
      ],
      opponent: { battlefield: [card(20, "Grizzly Bears")] },
    }));
    const items = [...target.querySelectorAll(".lane .lane-item")];
    expect(items.map((i) => i.querySelector(".lane-kind")?.textContent ?? null)).toEqual(["Trigger", "Activated", null]);
    expect(items.map((i) => i.querySelector(".lane-label")?.textContent ?? null)).toEqual(["→ Grizzly Bears", null, null]);
    expect(items[0].querySelector(".lane-label")!.getAttribute("title")).toBe("Triggered ability: Wolf: → Grizzly Bears");
    expect(items[1].querySelector(".lane-kind")!.getAttribute("title")).toBe("Activated ability: Prodigal Sorcerer");
  });

  it("play's stack list says triggered or activated ability, or a copy", () => {
    display(framed(view({
      stack: [
        { name: "Wolf", controller: "opponent", targets: [], trigger: true },
        { name: "Shock", controller: "expert", targets: [20], copy: true },
        { name: "Shock", controller: "expert", targets: [20] },
      ],
      opponent: { battlefield: [card(20, "Grizzly Bears")] },
    })));
    const lines = [...target.querySelectorAll(".stack-text li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim());
    expect(lines).toEqual([
      "Triggered ability: Wolf (opponent's)",
      "Copy of Shock (yours) targeting the opponent's Grizzly Bears",
      "Shock (yours) targeting the opponent's Grizzly Bears",
    ]);
    // The rail clamps an item to two lines, so the full text rides in its title.
    expect([...target.querySelectorAll(".stack-text li")].map((li) => li.getAttribute("title"))).toEqual(lines);
  });

  it("onpreview gets the hovered card, and null on leave and on a new frame; no preview drawn", () => {
    const seen: (string | null)[] = [];
    const r = compactBoard(stateOf(9), { onpreview: (src) => seen.push(src) });
    hoverCard(4);
    expect(seen.length).toBe(1);
    expect(seen[0]).toMatch(/^https:\/\/cards\.scryfall\.io\//);
    expect(target.querySelector(".preview")).toBeNull();
    cardEl(4).dispatchEvent(new MouseEvent("mouseleave"));
    expect(seen.at(-1)).toBeNull();
    hoverCard(4);
    r.show = framed(stateOf(20));
    expect(seen.at(-1)).toBeNull();
    expect(seen.length).toBe(4);
  });

  it("in display mode never starts the opening run", () => {
    vi.useFakeTimers();
    try {
      const p = puzzle([node(0, "priority", view({ phase: "MAIN1" }), [[0, { action: "pass" }, 1], [1, { action: "pass" }, 1]]), node(1, "end", view())], {
        root_start: view({ phase: "UPKEEP" }),
        root_steps: [{ kind: "phase", phase: "MAIN1", diff: { phase: "MAIN1" } }],
      });
      const r = display(framed(p.nodes[0].state), p);
      expect(target.querySelector(".now")!.getAttribute("title")).toBe("Main 1");
      vi.advanceTimersByTime(5000);
      flushSync();
      expect(target.querySelector(".now")!.getAttribute("title")).toBe("Main 1");
      expect(r.walk.path).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
