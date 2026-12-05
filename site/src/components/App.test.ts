import appSource from "../App.svelte?raw";
import "../test/resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import { fixture, manaPuzzle, withStops } from "../test/fixture";
import App from "../App.svelte";

// The fixture's attackers node 35 as the root: the expert attacks with Bears A and Giant, assigns Giant's damage, passes.
const puzzle = { ...fixture, root: 35, expert_path: [2, 0, 0] };
const FAN = "What's the Play? is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.";

let target: HTMLElement;
let app: object;
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith("index.json") ? [{ id: "TST-001" }] : puzzle),
  }));
});
afterEach(() => {
  unmount(app);
  target.remove();
  vi.unstubAllGlobals();
});

async function render(hash: string) {
  location.hash = hash;
  target = document.body.appendChild(document.createElement("div"));
  app = mount(App, { target });
  await vi.waitFor(() => expect(target.querySelector("main")?.textContent).toMatch(/TST-001|Attack/));
}
const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const cardButton = (id: number) => target.querySelector(`[data-card="${id}"] button`);

describe("App", () => {
  it("lists the puzzles with a link to each", async () => {
    await render("");
    const a = target.querySelector("li a")!;
    expect(a.getAttribute("href")).toBe("#/p/TST-001");
    expect(a.textContent).toBe("TST-001");
    expect(target.textContent).toContain(FAN);
  });

  it("shows the Fan Content sentence on the puzzle page, with the 17Lands license link", async () => {
    await render("#/p/TST-001");
    expect(target.textContent).toContain(FAN);
    expect(target.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]')).not.toBeNull();
  });

  it("a puzzle page is capped at --board-max-w; the list is not", async () => {
    await render("#/p/TST-001");
    expect(target.querySelector("main")!.classList.contains("puzzle")).toBe(true);
    unmount(app);
    target.remove();
    await render("#/");
    expect(target.querySelector("main")!.classList.contains("puzzle")).toBe(false);
    expect(appSource).toContain("max-width: var(--board-max-w)");
  });

  it("the expert's own line matches in full", async () => {
    await render("#/p/TST-001");
    click(cardButton(8));
    click(cardButton(4));
    click(button("Attack"));
    click(target.querySelector(".choices button"));
    click(button("Lock in my play"));
    const { total } = compare(puzzle, puzzle.expert_path);
    expect(target.textContent).toContain(`Matched ${total} of ${total}`);
    expect(target.textContent).toContain("Same final position");
  });

  it("a different attack says the blocks were simulated", async () => {
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Lock in my play"));
    expect(target.textContent).toContain("The opponent's blocks were simulated: your attack, the blocks or how combat ended differed from the real game's");
  });

  it("says when you went back after seeing the blocks", async () => {
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Undo"));
    click(button("Go back"));
    click(button("Lock in now"));
    expect(target.textContent).toContain("You went back after seeing the blocks");
  });

  // mouseleave never fires on a card that leaves the DOM (cast from hand), so the preview must not outlive the move.
  it("drops the hover preview when a click casts the hovered card", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => fixture }));
    await render("#/p/TST-001");
    target.querySelector('[data-card="3"]')!.dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
    expect(target.querySelector(".preview")).not.toBeNull();
    click(cardButton(3)); // Shock: its one option, the cast
    expect(target.querySelector('[data-card="3"]')).toBeNull();
    expect(target.querySelector(".preview")).toBeNull();
  });

  // Fetched puzzle files are untrusted: a bad one must end in a message, never a page stuck on "Loading".
  it("shows an error for a puzzle of an unsupported format", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ format: 1 }) }));
    location.hash = "#/p/TST-001";
    target = document.body.appendChild(document.createElement("div"));
    app = mount(App, { target });
    await vi.waitFor(() => expect(target.textContent).toContain("Couldn't load TST-001"));
    expect(target.textContent).not.toContain("Loading");
  });

  it("shows an error when the puzzle file is missing", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 404 }));
    location.hash = "#/p/TST-001";
    target = document.body.appendChild(document.createElement("div"));
    app = mount(App, { target });
    await vi.waitFor(() => expect(target.textContent).toContain("Couldn't load TST-001"));
  });
});

// The route switch: App keeps the speed, and each puzzle starts its own attempt.
describe("App, moving between pages", () => {
  const go = async (hash: string, seen: RegExp) => {
    location.hash = hash;
    dispatchEvent(new HashChangeEvent("hashchange"));
    flushSync();
    await vi.waitFor(() => expect(target.textContent).toMatch(seen));
  };
  const speed = () => target.querySelector('select[aria-label="Speed"]') as HTMLSelectElement;

  it("a hash change from a puzzle back to the list shows the list", async () => {
    await render("#/p/TST-001");
    await go("#/", /Puzzles/);
    await vi.waitFor(() => expect(target.querySelector("li a")).not.toBeNull());
    expect(target.querySelector("li a")!.getAttribute("href")).toBe("#/p/TST-001");
    expect(target.querySelector("main")!.classList.contains("puzzle")).toBe(false);
  });

  it("a hash change between two puzzles loads the second and drops the first's lock", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (urls.push(url), { ok: true, json: async () => puzzle }));
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Lock in my play"));
    expect(target.querySelector(".reveal")).not.toBeNull();
    await go("#/p/TST-002", /Attack/);
    expect(urls).toContain("puzzles/TST-002.json");
    expect(target.querySelector(".reveal")).toBeNull();
    expect(button("Attack")).not.toBeNull();
  });

  it("the speed chosen on one puzzle holds on the next", async () => {
    await render("#/p/TST-001");
    speed().value = "Fast";
    speed().dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
    await go("#/p/TST-002", /Attack/);
    expect(speed().value).toBe("Fast");
  });
});

describe("App choices on the board", () => {
  // Node 5 (Shock on the stack) offers a second option, or the site would pass it and Shock would never show.
  beforeEach(() => vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => withStops(fixture, 5) })));

  it("Shock, then a click on the opponent's Bears, puts Shock on the stack", async () => {
    await render("#/p/TST-001");
    click(cardButton(3));
    expect(target.querySelectorAll(".choices button").length).toBe(0);
    click(cardButton(20));
    expect(target.querySelector(".stack")!.textContent).toContain("Shock");
    expect(button("Resolve Shock")).not.toBeNull();
  });
});

describe("App mana", () => {
  // The nodes with a cast on the stack get a second option, or the site would pass them and no "Resolve" button shows.
  beforeEach(() => vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => withStops(manaPuzzle, 3, 4, 7, 8, 10) })));
  // Mountains 1 and 2 pile together with the newest, 2, on top, so an untapped Mountain 1 is drawn as that pile. Piles
  // split by tapped state, so the top shows a hidden card's state, and a click on it taps a Mountain that stands in.
  const land = (id: number) => target.querySelector(`[data-card="${id}"]`) ?? (id === 1 ? target.querySelector('[data-card="2"]') : null);
  const tapped = (id: number) => land(id)!.classList.contains("tapped");
  const tapLand = (id: number) => click(land(id)!.querySelector("button"));

  it("Shock, then its target, pays by itself with the basic Mountain", async () => {
    await render("#/p/TST-001");
    click(cardButton(10));
    click(cardButton(20));
    expect(button("Resolve Shock")).not.toBeNull();
    expect(tapped(1)).toBe(true);
    expect(tapped(5)).toBe(false);
    expect(target.querySelector(".choice")).toBeNull();
  });

  it("a land tapped first pays instead", async () => {
    await render("#/p/TST-001");
    tapLand(5);
    click(cardButton(10));
    expect(tapped(5)).toBe(true); // held through the targets node
    click(cardButton(20));
    expect(button("Resolve Shock")).not.toBeNull();
    expect(tapped(5)).toBe(true);
    expect(tapped(1)).toBe(false);
  });

  it("passing with lands tapped untaps them and says so; the notice ends with the next step", async () => {
    await render("#/p/TST-001");
    click(cardButton(5));
    click(button("Go to combat"));
    expect(tapped(5)).toBe(false);
    expect(target.querySelector(".expert .pool")!.textContent).toBe("");
    expect(target.querySelector(".expert .note")!.textContent).toBe("Unspent mana: lands untapped");
    click(button("Undo"));
    expect(target.textContent).not.toContain("Unspent mana");
    expect(tapped(5)).toBe(false);
  });

  it("Undo after the auto-paid Shock returns to its targets node", async () => {
    await render("#/p/TST-001");
    click(cardButton(10));
    click(cardButton(20));
    click(button("Undo"));
    expect(target.textContent).toContain("Shock: choose targets");
    expect(tapped(1)).toBe(false);
  });

  // Review Focus 10: each payment option is reached by tapping exactly its lands, then casting. The child views differ
  // by which land is tapped, so the land tapped afterwards names the option taken.
  const options = manaPuzzle.nodes
    .filter((n) => n.kind === "payment")
    .flatMap((n) => n.options.map((o) => ({ spell: n.id === 2 ? 10 : 12, id: o.index, lands: (o.label.use as { card: number }[]).map((u) => u.card) })));

  it.each(options)("tapping $lands then casting $spell takes payment option $id", async ({ spell, lands }) => {
    await render("#/p/TST-001");
    for (const id of lands) tapLand(id);
    click(cardButton(spell));
    if (spell === 10) click(cardButton(20));
    expect(button("Resolve " + (spell === 10 ? "Shock" : "Cub"))).not.toBeNull();
    for (const id of [1, 3, 5]) expect(tapped(id)).toBe(lands.includes(id));
  });
});

describe("App, simulated blocks", () => {
  it("the end pill says so when the final position matches but the blocks were simulated", async () => {
    // The expert's attack reaches the same end through a node that shows Giant unblocked, so the user's blocked one differs.
    const p = structuredClone(puzzle);
    const unblocked = structuredClone(p.nodes.find((n) => n.id === 14)!);
    unblocked.id = 71;
    unblocked.state.combat = [{ attacker: 8, blockers: [] }, { attacker: 4, blockers: [] }];
    p.nodes.push(unblocked);
    p.nodes.find((n) => n.id === 35)!.options.push({ index: 3, label: { attackers: [4, 8] }, child: 71 });
    p.expert_path = [3, 0, 0];
    vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => (url.endsWith("index.json") ? [{ id: "TST-001" }] : p) }));
    await render("#/p/TST-001");
    click(cardButton(8));
    click(cardButton(4));
    click(button("Attack"));
    click(target.querySelector(".choices button")); // the lone pass after it is the site's
    click(button("Lock in my play"));
    expect(target.textContent).toContain("Same final position (blocks simulated)");
  });
});

describe("App, locked in", () => {
  it("Lock in replaces the board with the Reveal", async () => {
    vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => (url.endsWith("index.json") ? [{ id: "TST-001" }] : puzzle) }));
    await render("#/p/TST-001");
    click(cardButton(8));
    click(cardButton(4));
    click(button("Attack"));
    click(target.querySelector(".choices button"));
    click(target.querySelector(".lock-centre"));
    for (const name of ["Undo", "Reset", "Lock in my play", "Lock in now"]) expect(button(name), name).toBeNull();
    expect(target.querySelector(".lock-centre")).toBeNull();
    expect(target.querySelector(".reveal")).not.toBeNull();
    const { total } = compare(puzzle, puzzle.expert_path);
    expect(target.textContent).toContain(`Matched ${total} of ${total}`);
  });
});

describe("App, a guessed counter target", () => {
  const lockedIn = async (guessed?: string[]) => {
    const p = { ...puzzle, guessed };
    vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => (url.endsWith("index.json") ? [{ id: "TST-001" }] : p) }));
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Lock in my play"));
  };
  const LINE = "The expert's board shows a guess for where the +1/+1 counter went; the real game didn't record it.";

  it("says where the expert's counter went isn't recorded", async () => {
    await lockedIn(["counter_target"]);
    expect(target.textContent).toContain("Where the turn ended");
    expect(target.textContent).toContain(LINE);
  });

  it("says it when the ends match too", async () => {
    const p = { ...puzzle, guessed: ["counter_target"] };
    vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => (url.endsWith("index.json") ? [{ id: "TST-001" }] : p) }));
    await render("#/p/TST-001");
    click(cardButton(8));
    click(cardButton(4));
    click(button("Attack"));
    click(target.querySelector(".choices button")); // the lone pass after it is the site's
    click(button("Lock in my play"));
    expect(target.textContent).toContain("Same final position");
    expect(target.textContent).toContain(LINE);
  });

  it("leaves the line off a puzzle with nothing guessed", async () => {
    await lockedIn();
    expect(target.textContent).not.toContain(LINE);
  });
});
