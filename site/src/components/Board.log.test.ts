import { unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { card, fixture, node, puzzle, view } from "../test/fixture";
import type { Option, Puzzle, PuzzleNode } from "../lib/puzzle";
import { app, cardEl, cleanup, click, render, target } from "../test/board";

afterEach(cleanup);

// A damage node like the expert's whose Giant is unblocked: the blocks differ from the real ones, which is what makes them simulated.
const unblocked = (p: Puzzle) => {
  const real = p.nodes.find((n) => n.id === 14)!;
  p.nodes.push({ ...structuredClone(real), id: 90, state: { ...structuredClone(real.state), combat: real.state.combat.map((c) => ({ ...c, blockers: [] })) } });
  return 90;
};
describe("Board log, simulated blocks", () => {
  const SIM = "Blocks simulated by Forge's AI: the real opponent never faced this board";
  const noShock = structuredClone(fixture);
  noShock.nodes.find((n) => n.id === 45)!.options.push({ index: 2, label: { attackers: [4, 8] }, child: unblocked(noShock), blocks: { 4: [], 8: [20] } });
  const lines = () => [...target.querySelectorAll(".log li")].map((li) => li.textContent);

  it("says so once, right after the attack step, when the user's board at blocks was never the real one", () => {
    render([1, 1, 2, 0, 0], noShock);
    const at = lines().indexOf(SIM);
    expect(at).toBeGreaterThan(0);
    expect(lines().filter((l) => l === SIM).length).toBe(1);
    // The label follows the blocks it qualifies, and the combat's results follow it.
    expect(lines().indexOf("Your Giant blocked by the opponent's Grizzly Bears")).toBeGreaterThan(-1);
    expect(lines().indexOf("Your Giant blocked by the opponent's Grizzly Bears")).toBeLessThan(at);
    expect(lines().filter((l) => l.includes("unblocked") || l.includes("blocked by")).length).toBe(2); // said once each
    expect(lines().findIndex((l) => l.includes("left the battlefield"))).toBeGreaterThan(at);
  });

  it("is absent on the expert's own line", () => {
    render(fixture.expert_path);
    expect(lines()).not.toContain(SIM);
  });
});

describe("Board log, fired triggers", () => {
  it("lists each trigger the taken option fired right after that step's events", () => {
    const p = structuredClone(fixture);
    p.nodes.find((n) => n.id === 0)!.options.find((o) => o.index === 0)!.fired = [{ player: "expert", card: "Nighthowl Pursuer" }];
    render([0], p);
    const lines = [...target.querySelectorAll(".log li")].map((li) => li.textContent);
    expect(lines.at(-1)).toBe("Your Nighthowl Pursuer's trigger");
  });

  it("lists an attack's triggers right after the attackers, before the blocks and the damage", () => {
    const p = structuredClone(fixture);
    const attack = { index: 2, label: { attackers: [4, 8] }, child: 14, blocks: { 4: [], 8: [20] }, fired: [{ player: "expert" as const, card: "Nighthowl Pursuer" }] };
    attack.child = unblocked(p);
    p.nodes.find((n) => n.id === 45)!.options.push(attack);
    render([1, 1, 2, 0, 0], p);
    const lines = [...target.querySelectorAll(".log li")].map((li) => li.textContent!);
    const trigger = lines.indexOf("Your Nighthowl Pursuer's trigger");
    expect(lines.slice(trigger - 2, trigger).every((l) => l.endsWith(" attacks"))).toBe(true);
    expect(lines.some((l) => / taps$/.test(l) || l.includes(", taps"))).toBe(false);
    expect(lines.findIndex((l) => l.includes("blocked by"))).toBeGreaterThan(trigger);
    expect(lines.findIndex((l) => l.startsWith("Blocks simulated"))).toBeGreaterThan(trigger);
  });
});

describe("Board log, several firings", () => {
  const lines = () => [...target.querySelectorAll(".log li")].map((li) => li.textContent);
  const fired = [{ player: "expert" as const, card: "Nighthowl Pursuer" }, { player: "opponent" as const, card: "Grizzly Bears" }];
  const at = (phase: string) => view({ phase, expert: { hand: [card(3, "Shock")] } });

  it("lists two triggers from one step in the order they fired", () => {
    const p = puzzle([node(0, "priority", at("MAIN1"), [[0, { action: "pass" }, 1], [1, { action: "pass" }, 1]]), node(1, "end", at("MAIN2"))]);
    p.nodes[0].options[0].fired = fired;
    render([0], p);
    expect(lines()).toEqual(["Your Nighthowl Pursuer's trigger", "The opponent's Grizzly Bears' trigger"]);
    // Reversed in the data means reversed in the log: the order is the data's, not an alphabetical or per-seat one.
    unmount(app);
    target.remove();
    p.nodes[0].options[0].fired = [...fired].reverse();
    render([0], p);
    expect(lines()).toEqual(["The opponent's Grizzly Bears' trigger", "Your Nighthowl Pursuer's trigger"]);
  });

  it("lists a trigger fired on an autoplayed step", () => {
    // Node 1 has only a pass, so the walk takes it by itself (`auto`); the trigger it fired still reads in the log.
    const p = puzzle([
      node(0, "priority", at("MAIN1"), [[0, { action: "pass" }, 1], [1, { action: "activate", card: 3, ability: "x" }, 1]]),
      node(1, "priority", at("MAIN2"), [[0, { action: "pass" }, 2]]),
      node(2, "end", at("END_TURN")),
    ]);
    p.nodes[1].options[0].fired = [fired[0]];
    const r = render([], p);
    click(cardEl(3).querySelector("button"));
    expect(r.walk.auto).toEqual([1]);
    expect(lines()).toContain("Your Nighthowl Pursuer's trigger");
  });
});

describe("Board log, a yes/no confirm choice", () => {
  it("reads as what answering did, never as a bare Yes or No", () => {
    const bears = card(4, "Grizzly Bears");
    const p = puzzle([
      node(0, "priority", view({ expert: { hand: [bears] } }), [[0, { action: "pass" }, 1]]),
      node(1, "confirm", view({ expert: { hand: [bears] } }), [[0, { yes: true }, 2], [1, { yes: false }, 3]]),
      node(2, "end", view({ expert: { battlefield: [bears] } })),
      node(3, "end", view({ expert: { hand: [bears] } })),
    ]);
    render([0, 0], p);
    expect([...target.querySelectorAll(".log li")].map((li) => li.textContent)).toEqual(["Your Grizzly Bears entered the battlefield"]);
  });
});

describe("Board log, a cast", () => {
  const lines = () => [...target.querySelectorAll(".log li")].map((li) => li.textContent);
  // Shock (3) resolves in its own edge, so the next view has it in the graveyard.
  const shock = (extra: PuzzleNode[], opt: Partial<Option>, label: Option["label"] = { action: "cast", card: 3 }) => {
    const spell = card(3, "Shock", { power: 0, toughness: 0 });
    const opponent = { battlefield: [card(20, "Grizzly Bears")] };
    return puzzle([
      { ...node(0, "priority", view({ expert: { hand: [spell] }, opponent }), []), options: [{ index: 0, label, child: extra[0]?.id ?? 1, ...opt }] },
      ...extra,
      node(1, "end", view({ expert: { graveyard: [spell] }, opponent })),
    ]);
  };

  it("says what was cast and on what, from the option's own targets, never a discard", () => {
    render([0], shock([], { targets: [20] }));
    expect(lines()).toEqual(["You cast Shock on the opponent's Grizzly Bears"]);
  });

  it("takes the targets from the next targets node on the path when the option has none", () => {
    const pick = node(2, "targets", view({ opponent: { battlefield: [card(20, "Grizzly Bears")] } }), [[0, { targets: ["opponent"] }, 1], [1, { targets: [20] }, 1]]);
    render([0, 1], shock([pick], {}));
    expect(lines()[0]).toBe("You cast Shock on the opponent's Grizzly Bears");
  });

  it("is just 'You cast X' without targets, and names an Adventure face", () => {
    render([0], shock([], {}));
    expect(lines()).toEqual(["You cast Shock"]);
    unmount(app);
    target.remove();
    render([0], shock([], {}, { action: "cast", card: 3, face: "Shock Face" }));
    expect(lines()).toEqual(["You cast Shock Face"]);
  });
});

describe("Board log, an effect ending", () => {
  it("reads a pump wearing off on the step into the end node as ending", () => {
    const at = (power: number) => view({ expert: { battlefield: [card(1, "Attercop", { power, toughness: power })] } });
    render([0], puzzle([node(0, "priority", at(3), [[0, { action: "pass" }, 1]]), node(1, "end", at(2))]));
    expect([...target.querySelectorAll(".log li")].map((li) => li.textContent)).toEqual(["Your Attercop's +1/+1 ends"]);
  });
});
