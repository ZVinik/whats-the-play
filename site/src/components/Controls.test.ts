import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { start } from "../lib/walk";
import { fixture } from "../test/fixture";
import Controls from "./Controls.svelte";
import controlsSource from "./Controls.svelte?raw";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

function render(early: boolean, onlock: () => void = () => {}) {
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Controls, { target, props: { walk: start(fixture), running: false, speed: "Normal", early, onstop: () => {}, onlock } });
  flushSync();
}
const locks = () => [...target.querySelectorAll("button")].filter((b) => b.textContent!.includes("Lock in"));

describe("Controls", () => {
  it("early lock in shows only when asked", () => {
    const onlock = vi.fn();
    render(true, onlock);
    expect(locks().map((b) => b.textContent!.trim())).toEqual(["Lock in now"]);
    expect(locks()[0].title).toBe("Lock in your play so far. The rest of the turn isn't played.");
    locks()[0].click();
    expect(onlock).toHaveBeenCalledOnce();
    unmount(app);
    target.remove();
    render(false);
    expect(locks()).toEqual([]);
  });

  // Hiding Lock in now must not slide Undo, Reset, Skip and Speed right, so its slot stays as an invisible non-button.
  it("keeps Lock in now's slot, hidden, at the end step", () => {
    render(false);
    expect(locks()).toEqual([]);
    const slot = [...target.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent === "Lock in now")!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.tagName).not.toBe("BUTTON");
    expect(controlsSource).toMatch(/\.lock-slot\s*\{[^}]*visibility:\s*hidden/);
  });

  it("groups Reset, Skip and Speed after Undo", () => {
    render(true);
    const group = target.querySelector(".btn-group")!;
    expect([...group.children].map((e) => e.tagName)).toEqual(["BUTTON", "BUTTON", "SELECT"]);
    expect(group.children[0].textContent).toBe("Reset");
    expect(group.previousElementSibling!.textContent).toBe("Undo");
  });

  // Lock in now is irreversible, so a divider (the secondary group's look) sets it apart from Skip and Speed, hidden or not.
  it("puts a divider before Lock in now, also when its slot is hidden", () => {
    render(true);
    const check = () => {
      const [first, lockGroup] = target.querySelectorAll(".btn-group");
      expect(lockGroup.previousElementSibling).toBe(first);
      expect(lockGroup.textContent!.trim()).toBe("Lock in now");
    };
    check();
    unmount(app);
    target.remove();
    render(false);
    check();
  });
});
