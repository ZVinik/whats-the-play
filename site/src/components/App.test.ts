import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compare } from "../lib/compare";
import { fixture } from "../test/fixture";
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

  it("the expert's own line matches in full, and Lock in freezes the board", async () => {
    await render("#/p/TST-001");
    click(cardButton(8));
    click(cardButton(4));
    click(button("Attack"));
    click(target.querySelector(".choices button"));
    click(target.querySelector(".controls button")); // the pass
    click(button("Lock in my play"));
    const { total } = compare(puzzle, puzzle.expert_path);
    expect(target.textContent).toContain(`matched ${total} of ${total}`);
    expect(target.textContent).toContain("Same final position");
    expect([...target.querySelectorAll(".board button, .controls button")].every((b) => (b as HTMLButtonElement).matches(":disabled"))).toBe(true);
  });

  it("a different attack says the blocks were simulated", async () => {
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Lock in my play"));
    expect(target.textContent).toContain("Your blocks were simulated: your attack or board at blocks differed from the real game's");
  });

  it("says when you went back after seeing the blocks", async () => {
    await render("#/p/TST-001");
    click(cardButton(4));
    click(button("Attack"));
    click(button("Undo"));
    click(button("Go back"));
    click(button("Lock in my play"));
    expect(target.textContent).toContain("You went back after seeing the blocks");
  });
});
