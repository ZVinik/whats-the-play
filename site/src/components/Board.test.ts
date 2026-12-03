import "../test/resize"; // before Board mounts: bind:clientWidth needs ResizeObserver
import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPEEDS, type Frame } from "../lib/play";
import { choose, start, type Walk } from "../lib/walk";
import { card, fixture, hidden, info, land, manaPuzzle, node, puzzle, view, withStops } from "../test/fixture";
import type { Option, Puzzle, PuzzleNode, RunStep, View, ViewCard } from "../lib/puzzle";
import { CARD_BACK } from "../lib/interact";
import Board from "./Board.svelte";
import source from "./Board.svelte?raw";
import appCss from "../app.css?raw";

let target: HTMLElement;
let app: object;
afterEach(() => {
  unmount(app);
  target.remove();
});

// The Board owns the walk through a bound prop; the getter/setter pair lets a test read what the Board did to it.
// A reactive map holds it, as a parent's $state would, so the board redraws when the walk moves.
function render(path: number[] = [], puzzle: Puzzle = fixture, onlock: () => void = () => {}) {
  const held = new SvelteMap([["walk", path.reduce(choose, start(puzzle))]]);
  target = document.body.appendChild(document.createElement("div"));
  app = mount(Board, {
    target,
    props: {
      get walk() {
        return held.get("walk")!;
      },
      set walk(w: Walk) {
        held.set("walk", w);
      },
      onlock,
    },
  });
  flushSync(); // bind:this (the table a menu is placed against) is set by an effect
  return { get walk() { return held.get("walk")!; }, set walk(w: Walk) { held.set("walk", w); flushSync(); } };
}

const click = (el: Element | null) => {
  (el as HTMLElement).click();
  flushSync();
};
const button = (text: string) => [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null;
const cardEl = (id: number) => target.querySelector(`[data-card="${id}"]`)!;

describe("Board", () => {
  it("shows a card with an image from Scryfall", () => {
    render();
    const img = cardEl(3).querySelector("img")!;
    expect(img.src.startsWith("https://cards.scryfall.io/")).toBe(true);
  });

  it("shows a text card with rules text for a token missing from cards", () => {
    const { Soldier, ...cards } = fixture.cards;
    // Node 17: the Adventure creature's trigger has resolved and the Soldier (60) is on the battlefield.
    render([0, 2, 0, 0, 0, 0, 0], { ...fixture, cards });
    const soldier = cardEl(60);
    expect(soldier.querySelector("img")).toBeNull();
    expect(soldier.textContent).toContain("Soldier");
    expect(soldier.textContent).toContain("1/1");
  });

  it("draws the opponent's hidden hand as two card backs with no text", () => {
    render();
    for (const id of [21, 22]) {
      const img = cardEl(id).querySelector("img")!;
      expect(cardEl(id).textContent?.trim()).toBe("");
      expect(img.getAttribute("src")).toBe(CARD_BACK);
      expect(img.getAttribute("alt")).toBe("");
      expect(cardEl(id).classList.contains("hidden")).toBe(true);
    }
  });

  it("the opponent's hand is a fan of backs first in their emblem's column, under it and never taking a click", () => {
    render();
    const column = target.querySelector(".opponent .back .edge")!;
    const strip = column.firstElementChild as HTMLElement;
    expect(strip.classList.contains("backs")).toBe(true);
    expect([...strip.querySelectorAll("[data-card]")].map((e) => e.getAttribute("data-card"))).toEqual(["21", "22"]);
    expect(strip.compareDocumentPosition(column.querySelector(".life")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // inert hit-tests as pointer-events: none (HTML spec), so a click on the emblem over a back reaches the emblem.
    expect(strip.hasAttribute("inert")).toBe(true);
  });

  it("shows the card back on both libraries and on a face-down graveyard top", () => {
    render([], puzzle([node(0, "end", view({ expert: { graveyard: [hidden(40)] } }))]));
    const backs = (sel: string) => [...target.querySelectorAll(`${sel} img`)].map((i) => [i.getAttribute("src"), i.getAttribute("alt")]);
    expect(backs(".zones .library")).toEqual([[CARD_BACK, ""], [CARD_BACK, ""]]);
    expect(backs('[aria-label="Your graveyard"]')).toEqual([[CARD_BACK, ""]]);
  });

  it("your zones sit in the rail above the phase button, so your hand row holds only the hand", () => {
    render();
    const classes = (el: Element) => [...el.children].map((e) => [...e.classList].filter((c) => !c.startsWith("svelte-")).join(" "));
    expect(classes(target.querySelector(".rail")!)).toEqual(["zones opponent", "middle", "zones expert", "go"]);
    expect(classes(target.querySelector(".expert .bottom")!)).toEqual(["hand"]);
  });

  it("lists the exiled Adventure card and a click on it casts it", () => {
    const r = render();
    click(target.querySelector('[aria-label="Your exile"]'));
    click(cardEl(9).querySelector("button"));
    expect(r.walk.path).toEqual([2, 0]); // the cast, then the pass the site took (the stack holds only the Adventure)
  });

  it("rotates the tapped opponent creature and marks the summoning-sick one", () => {
    render();
    expect(cardEl(23).classList.contains("tapped")).toBe(true);
    expect(cardEl(20).classList.contains("tapped")).toBe(false);
    expect(cardEl(7).textContent).toContain("summoning sick");
    expect(cardEl(4).textContent).not.toContain("summoning sick");
  });

  it("shows Shock on the stack and offers to resolve it", () => {
    render([0, 2]);
    expect(target.querySelector(".stack")!.textContent).toContain("Shock");
    expect(button("Resolve Shock")).not.toBeNull();
  });

  it("says the opponent can't respond in one line, with the full sentence on hover", () => {
    render();
    const notice = target.querySelector(".notice")!;
    expect(notice.textContent!.trim()).toBe("The opponent can't cast spells or activate abilities this turn.");
    expect(notice.getAttribute("title")).toBe(
      "The opponent can't cast spells or activate abilities this turn. They still block, their triggered abilities still happen, and they make the choices your cards or theirs ask of them.",
    );
  });

  it("the puzzle is a crumb in the top bar, not a pill, and the bar has a line under it inside its height", () => {
    render();
    const crumb = target.querySelector(".topbar .crumb")!;
    expect(crumb.textContent).toMatch(/^TST-001 · Turn \d+, /);
    expect(target.querySelector(".topbar .pill")).toBeNull();
    const rule = source.slice(source.indexOf("<style>")).match(/\.topbar\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/height: calc\(var\(--topbar\) - 12px\);/);
    expect(rule).toMatch(/box-sizing: border-box;/);
    expect(rule).toMatch(/border-bottom: 1px solid var\(--line\);/);
  });

  it("the play top bar never wraps", () => {
    render();
    const styles = source.slice(source.indexOf("<style>"));
    expect(styles).toMatch(/\.topbar\s*\{[^}]*height: calc\(var\(--topbar\) - 12px\);/);
    expect([...target.querySelector(".notice")!.classList]).toEqual(expect.arrayContaining(["text-note", "one-line"]));
    expect(appCss).toMatch(/\.text-note\.one-line\s*\{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/);
    // What keeps the bar to one line: the notice shrinks (min-width: 0 lets its ellipsis engage) and everything else holds its size.
    expect(styles).toMatch(/\.notice\s*\{[^}]*min-width: 0;/);
    expect(styles).toMatch(/\.topbar > :global\(:not\(\.notice\)\)\s*\{[^}]*flex: none;/);
    expect(styles).not.toContain("3.5rem");
    expect(styles).not.toContain("20.25rem");
  });

  it("names the choice in the prompt", () => {
    render([0]);
    expect(target.textContent).toContain("Choose targets");
  });

  it("the phase button takes the pass option", () => {
    const r = render([0, 2]);
    click(button("Resolve Shock"));
    expect(r.walk.path).toEqual([0, 2, 0]);
  });

  it("on an attackers node, Attack waits for a selection that matches an option", () => {
    const r = render([4]);
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(8).querySelector("button"));
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(8).querySelector("button"));
    click(cardEl(4).querySelector("button"));
    expect((button("Attack") as HTMLButtonElement).disabled).toBe(false);
    click(button("Attack"));
    expect(r.walk.path).toEqual([4, 1]);
  });

  it("undo from after the attack asks first; declining changes nothing, confirming flags blocks", () => {
    const r = render([1, 0, 2, 0, 0, 0, 0, 0, 0, 2]);
    click(button("Undo"));
    expect(target.textContent).toContain("You've seen the blocks. Going back will flag this attempt.");
    click(button("Cancel"));
    expect(r.walk.path.length).toBe(10);
    expect(r.walk.explored.size).toBe(0);
    click(button("Undo"));
    click(button("Go back"));
    expect(r.walk.path.length).toBe(9);
    expect([...r.walk.explored]).toEqual(["blocks"]);
    expect(target.textContent).not.toContain("Going back will flag");
  });

  it("undo within the main phase needs no confirmation", () => {
    const r = render([1]);
    click(button("Undo"));
    expect(r.walk.path).toEqual([]);
  });

  it("lists what happened under the board", () => {
    render([1]);
    expect(target.querySelector(".log")!.textContent).toContain("Mountain");
  });

  // Per-test puzzles: the shared fixture has no blockers with attachments, animated lands or marked lands.
  const small = (state: Parameters<typeof view>[0], options: Parameters<typeof node>[3] = []) =>
    puzzle([node(0, "priority", view(state), options), node(1, "priority", view(state))], {
      cards: { Mountain: { ...info("Mountain"), land: true }, "Grizzly Bears": info("Grizzly Bears"), Aura: info("Aura") },
    });

  it("draws and lets you click an Aura on a blocker", () => {
    const p = small(
      {
        expert: { battlefield: [card(4, "Grizzly Bears")] },
        opponent: { battlefield: [card(20, "Grizzly Bears"), card(70, "Aura", { power: 0, toughness: 0, attached_to: 20 })] },
        combat: [{ attacker: 4, blockers: [20] }],
      },
      [[0, { action: "activate", card: 70, ability: "x" }, 1]],
    );
    const r = render([], p);
    expect(target.querySelectorAll('[data-card="70"]').length).toBe(1);
    expect(cardEl(70).closest(".blocker")).not.toBeNull();
    click(cardEl(70).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("draws an animated land in combat with its fight, once", () => {
    const creature = (id: number) => card(id, "Mountain", { power: 2, toughness: 2 });
    render([], small({
      expert: { battlefield: [creature(11)] },
      opponent: { battlefield: [creature(22)] },
      combat: [{ attacker: 11, blockers: [22] }],
    }));
    expect(cardEl(11).closest(".attacking")).not.toBeNull();
    expect(target.querySelectorAll('[data-card="22"]').length).toBe(1);
    expect(cardEl(22).closest(".blocker")).not.toBeNull();
  });

  it("shows a land with no P/T or sickness, and it is no attacker", () => {
    // No CardInfo, so the card is drawn as text, which is where a 0/0 would show.
    const p = puzzle([node(0, "attackers", view({ expert: { battlefield: [land(1, "Forest", { sick: true })] } }), [[0, { attackers: [] }, 1], [1, { attackers: [2] }, 1]]), node(1, "priority", view())]);
    render([], p); // a second option, so the node isn't a forced empty attack the opening would pass
    expect(cardEl(1).textContent).not.toContain("0/0");
    expect(cardEl(1).textContent).not.toContain("summoning sick");
    expect(cardEl(1).querySelector("button")).toBeNull();
  });

  it("shows the land drop for the active player only", () => {
    render();
    expect(target.querySelector(".expert")!.textContent).toContain("No land played");
    expect(target.querySelector(".opponent")!.textContent).not.toContain("land");
  });

  it("puts a loose non-creature permanent in the back row and an animated land in the front row", () => {
    render([], small({
      expert: { battlefield: [land(1), card(11, "Mountain", { power: 2, toughness: 2 }), card(30, "Aura", { power: 0, toughness: 0 })] },
    }));
    expect(cardEl(30).closest(".back")).not.toBeNull();
    expect(cardEl(11).closest(".front")).not.toBeNull();
    expect(cardEl(11).closest(".back")).toBeNull();
  });

  it("marks an attacking creature, and only it", () => {
    render([], small({ expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true }), card(5, "Grizzly Bears")] }, combat: [{ attacker: 4, blockers: [] }] }));
    expect(cardEl(4).closest(".attacking")).not.toBeNull();
    expect(cardEl(5).closest(".attacking")).toBeNull();
  });

  it("lets you activate a tapped attacker's ability at a combat priority node", () => {
    const state = { expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true })] }, combat: [{ attacker: 4, blockers: [] }] };
    const p = small(state, [[0, { action: "activate", card: 4, ability: "Pay 2 life: +2/+2" }, 1]]);
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  // Arena's blue edge marks every card of yours with a play at a priority node, and your untapped lands that can tap for
  // mana; the card being dragged turns gold instead (as the lands it would tap do).
  describe("playable glow", () => {
    const lit = (id: number) => cardEl(id).classList.contains("playable");
    const bears = { expert: { battlefield: [card(4, "Grizzly Bears", { tapped: true }), card(5, "Grizzly Bears", { power: 3 })] }, combat: [{ attacker: 4, blockers: [] }] };
    const pump: Parameters<typeof node>[3] = [[0, { action: "activate", card: 4, ability: "Pay 2 life: +2/+2" }, 1]];
    const cast = (id: number): Parameters<typeof node>[3] => [[0, { action: "cast", card: id, ability: "x" }, 1]];
    const lands = (state: Parameters<typeof view>[0], options: Parameters<typeof node>[3] = []) =>
      puzzle([node(0, "priority", view(state), options), node(1, "priority", view(state))], {
        cards: { Mountain: { ...info("Mountain"), land: true, mana: ["{T}: Add {R}."] }, Aura: info("Aura") },
      });

    it("glows a tapped attacker that has an ability to activate, and not a card with no option", () => {
      render([], small(bears, pump));
      expect(lit(4)).toBe(true);
      expect(lit(5)).toBe(false);
    });

    it("glows a hand card with a cast option, and not one with none", () => {
      render([], small({ expert: { hand: [card(31, "Aura"), card(32, "Wand")] } }, cast(31)));
      expect(lit(31)).toBe(true);
      expect(lit(32)).toBe(false);
    });

    it("glows an untapped land that can tap for mana, and not a tapped one", () => {
      render([], lands({ expert: { battlefield: [land(1), land(2, "Mountain", { tapped: true })] } }));
      expect(lit(1)).toBe(true);
      expect(lit(2)).toBe(false);
    });

    it("glows nothing at an attackers node", () => {
      const p = puzzle([node(0, "attackers", view({ expert: { battlefield: [card(4, "Grizzly Bears")] } }), [[0, { attackers: [4] }, 1]]), node(1, "priority", view())], { cards: { "Grizzly Bears": info("Grizzly Bears") } });
      render([], p);
      expect(target.querySelector(".playable")).toBeNull();
    });

    it("turns the dragged card gold instead of blue, until the drag ends", () => {
      render([], small({ expert: { hand: [card(31, "Aura")] } }, cast(31)));
      const face = cardEl(31).querySelector("button")!;
      face.dispatchEvent(new Event("dragstart", { bubbles: true }));
      flushSync();
      expect(lit(31)).toBe(false);
      expect(cardEl(31).classList.contains("gold")).toBe(true);
      face.dispatchEvent(new Event("dragend", { bubbles: true }));
      flushSync();
      expect(lit(31)).toBe(true);
      expect(cardEl(31).classList.contains("gold")).toBe(false);
    });
  });

// The badge marks a changed P/T on the battlefield only: an anthem or pump doesn't apply in hand, exile or the graveyard
  // (Forge can also carry a script P/T that differs from the printed one). A "*" card is defined by its own text, so
  // Forge's value is right in every zone.
  describe("P/T badge", () => {
    const badge = (id: number) => cardEl(id).querySelector(".mark.pt")?.textContent ?? null;
    const pt = (state: Parameters<typeof view>[0], star = false) => {
      const p = small(state);
      return { ...p, cards: { ...p.cards, Wall: info("Wall", star ? "*" : "2", "3") } };
    };

    it("shows no badge off the battlefield", () => {
      render([], pt({ expert: { hand: [card(31, "Wall", { power: 4, toughness: 3 })], battlefield: [land(1)] } }));
      expect(badge(31)).toBeNull();
    });

    it("still badges a battlefield card whose P/T changed", () => {
      render([], pt({ expert: { battlefield: [card(31, "Wall", { power: 4, toughness: 3 })] } }));
      expect(badge(31)).toBe("4/3");
    });

    it("shows a star P/T card's value in hand", () => {
      render([], pt({ expert: { hand: [card(31, "Wall", { power: 4, toughness: 3 })] } }, true));
      expect(badge(31)).toBe("4/3");
    });
  });

  // A card of yours castable from exile, the graveyard or the library also sits at the hand's right end, set apart and
  // tagged; a graveyard activation is not a cast, so it keeps only its pile's glow.
  describe("castable from another zone", () => {
    const beside = (id: number) => target.querySelector(`.hand .apart [data-card="${id}"]`);
    const play = (action: string, id: number): Parameters<typeof node>[3] => [[0, { action, card: id }, 1]];
    const exiled = (extra = {}, action = "cast") => small({ expert: { hand: [card(31, "Aura")], exile: [card(32, "Aura", extra)] } }, play(action, 32));

    it("shows an adventure card in exile beside the hand with its tag, and a click takes the cast", () => {
      const r = render([], exiled({ on_adventure: true }));
      expect(beside(32)!.textContent).toContain("On an adventure");
      expect(beside(31)).toBeNull();
      click(beside(32)!.querySelector("button"));
      expect(r.walk.path).toEqual([0]);
    });

    it("always shows a card on an adventure beside the hand, unlit where its cast isn't offered", () => {
      render([], small({ expert: { exile: [card(32, "Aura", { on_adventure: true })] } }));
      expect(beside(32)!.textContent).toContain("On an adventure");
      expect(beside(32)!.classList.contains("playable")).toBe(false);
    });

    it("lets it be dragged like a hand card", () => {
      render([], exiled());
      expect(beside(32)!.querySelector("button")!.getAttribute("draggable")).toBe("true");
      expect(beside(32)!.classList.contains("playable")).toBe(true);
    });

    // Prepare: the spell is cast from the creature on the battlefield (the label names the creature, `face` the spell),
    // so the strip shows the spell's face tagged, and a creature in hand offers only itself.
    describe("a prepared creature's spell", () => {
      const prepper = { ...info("Tst Prepper"), names: ["Tst Prepper", "Tst Suture"] };
      const prepared = (state: Parameters<typeof view>[0], options: Parameters<typeof node>[3], after = state) =>
        puzzle([node(0, "priority", view(state), options), node(1, "priority", view(after))], { cards: { "Tst Prepper": prepper } });
      const spell: Parameters<typeof node>[3] = [[0, { action: "cast", card: 32, face: "Tst Suture" }, 1]];

      it("offers the spell from the creature, tagged, and a click takes the cast", () => {
        const r = render([], prepared({ expert: { battlefield: [card(32, "Tst Prepper", { prepared: true })] } }, spell));
        expect(beside(32)!.textContent).toContain("Prepared spell");
        const img = beside(32)!.querySelector("img")!;
        expect(img.getAttribute("alt")).toBe("Tst Suture");
        expect(img.getAttribute("src")).toBe("https://cards.scryfall.io/normal/front/Tst Prepper.jpg");
        click(beside(32)!.querySelector("button"));
        expect(r.walk.path).toEqual([0]);
      });

      // `cards` is keyed by name, and the spell's name sits in every host's entry: the entry named "Tst Suture" is the first host's.
      it("shows the spell's card from its own host's entry, with no P/T badge, in the strip and on the stack", () => {
        const two = (n: string) => ({ ...info(n), names: [n, "Tst Suture"] });
        const cards = { "Tst Prepper": two("Tst Prepper"), "Tst Suture": two("Tst Prepper"), "Tst Other": two("Tst Other") };
        const other = card(33, "Tst Other", { prepared: true, power: 5, toughness: 5 });
        const p = puzzle([
          node(0, "priority", view({ expert: { battlefield: [other] } }), [[0, { action: "cast", card: 33, face: "Tst Suture" }, 1]]),
          node(1, "priority", view({ stack: [{ name: "Tst Suture", controller: "expert", targets: [] }], expert: { battlefield: [{ ...other, prepared: false }] } })),
        ], { cards });
        render([], p);
        const img = beside(33)!.querySelector("img")!;
        expect(img.getAttribute("src")).toBe("https://cards.scryfall.io/normal/front/Tst Other.jpg");
        expect(beside(33)!.querySelector(".pt")).toBeNull();
        unmount(app);
        target.remove();
        render([0], p);
        expect(target.querySelector(".stack-card img")!.getAttribute("src")).toBe("https://cards.scryfall.io/normal/front/Tst Other.jpg");
      });

      it("never offers the spell from the hand: only the creature is castable", () => {
        const r = render([], prepared({ expert: { hand: [card(32, "Tst Prepper")] } }, [[0, { action: "cast", card: 32 }, 1]]));
        expect(target.querySelector(".hand .apart")).toBeNull();
        expect(target.textContent).not.toContain("Prepared");
        click(cardEl(32).querySelector("button"));
        expect(r.walk.path).toEqual([0]);
      });

      it("offers nothing where the spell can't be cast", () => {
        render([], prepared({ expert: { battlefield: [card(32, "Tst Prepper", { prepared: true })] } }, []));
        expect(beside(32)).toBeNull();
      });

      it("drops the tag and the offer after the spell is cast", () => {
        const before = { expert: { battlefield: [card(32, "Tst Prepper", { prepared: true })] } };
        render([0], prepared(before, spell, { expert: { battlefield: [card(32, "Tst Prepper")] } }));
        expect(target.textContent).not.toContain("Prepared");
        expect(beside(32)).toBeNull();
      });
    });

    it("tags the other zones by where the card is", () => {
      render([], small({ expert: { graveyard: [card(32, "Aura")] } }, play("cast", 32)));
      expect(beside(32)!.textContent).toContain("From graveyard");
    });

    it("tags a card on top of the library", () => {
      render([], small({ expert: { library: [card(32, "Aura")] } }, play("cast", 32)));
      expect(beside(32)!.textContent).toContain("From library");
    });

    it("tags a plain exiled card", () => {
      render([], exiled());
      expect(beside(32)!.textContent).toContain("From exile");
    });

    it("shows a land playable from exile beside the hand", () => {
      render([], small({ expert: { exile: [land(32)] } }, play("play_land", 32)));
      expect(beside(32)).not.toBeNull();
    });

    it("keeps the pile's glow too", () => {
      render([], exiled());
      expect(target.querySelector(".expert .pile.tgt")).not.toBeNull();
    });

    it("leaves an exiled card with no option out", () => {
      render([], small({ expert: { exile: [card(32, "Aura")] } }));
      expect(target.querySelector(".hand .apart")).toBeNull();
    });

    it("leaves a graveyard activation out", () => {
      render([], small({ expert: { graveyard: [card(32, "Aura")] } }, play("activate", 32)));
      expect(target.querySelector(".hand .apart")).toBeNull();
      expect(target.querySelector(".expert .pile.tgt")).not.toBeNull();
    });
  });

  it("draws each blocker in its own row, in the column opposite its attacker", () => {
    render([], small({
      expert: { battlefield: [card(4, "Grizzly Bears"), card(5, "Grizzly Bears"), card(6, "Grizzly Bears")] },
      opponent: { battlefield: [card(20, "Grizzly Bears"), card(21, "Grizzly Bears")] },
      combat: [{ attacker: 4, blockers: [] }, { attacker: 5, blockers: [20] }],
    }));
    const column = (id: number, seat: string) => [...target.querySelectorAll(`.${seat} .front .fight`)].indexOf(cardEl(id).closest(".fight")!);
    expect(cardEl(20).closest(".opponent")).not.toBeNull();
    expect(column(20, "opponent")).toBe(1);
    expect(column(5, "expert")).toBe(1);
    expect(target.querySelectorAll(".opponent .front .fight").length).toBe(2);
    expect(cardEl(6).closest(".fight")).toBeNull();
  });

  it("marks summoning sickness on the active player's creatures only", () => {
    render([], small({
      expert: { battlefield: [card(4, "Grizzly Bears", { sick: true })] },
      opponent: { battlefield: [card(20, "Grizzly Bears", { sick: true })] },
    }));
    expect(cardEl(4).textContent).toContain("summoning sick");
    expect(cardEl(20).textContent).not.toContain("summoning sick");
  });

  it("piles only identical lands: a land with a counter stands alone", () => {
    render([], small({ expert: { battlefield: [land(1), land(2), land(3, "Mountain", { counters: { charge: 1 } })] } }));
    expect(target.querySelectorAll(".expert .lands [data-card]").length).toBe(2);
    expect(cardEl(3).textContent).toContain("charge counter");
  });
});

// Per-test puzzles whose first node is a choice (or a priority node) over the given board.
describe("Board choices", () => {
  const kinds = (kind: string, state: Parameters<typeof view>[0], options: Parameters<typeof node>[3]) =>
    puzzle([node(0, kind, view(state), options), node(1, "priority", view(state)), node(2, "priority", view(state))], {
      cards: { Mountain: { ...info("Mountain"), land: true }, "Grizzly Bears": info("Grizzly Bears"), Shock: info("Shock"), Elk: info("Elk") },
    });
  const bearsAB = [card(4, "Grizzly Bears"), card(5, "Grizzly Bears"), card(6, "Elk")];
  const choices = () => target.querySelectorAll(".choices button");
  const drag = (id: number, zone = ".expert .front") => {
    cardEl(id).querySelector("button")!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    target.querySelector(zone)!.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    flushSync();
  };

  it("takes a target by a click on the permanent: no target buttons, and what can't be chosen is dimmed", () => {
    const r = render([0]);
    expect(choices().length).toBe(0);
    expect(cardEl(20).classList.contains("tgt")).toBe(true);
    expect(cardEl(7).classList.contains("dim")).toBe(true);
    expect(cardEl(7).querySelector("button")).toBeNull();
    click(cardEl(20).querySelector("button"));
    expect(r.walk.path).toEqual([0, 2, 0]); // then the pass the site took
  });

  it("takes a player target by the life circle", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: ["opponent"] }, 1], [1, { targets: ["expert"] }, 2]]);
    const r = render([], p);
    expect(target.querySelector(".expert .life")!.classList.contains("tgt")).toBe(true);
    click(target.querySelector(".opponent button.life"));
    expect(r.walk.path).toEqual([0]);
  });

  it("lets Bears B stand for the option that names Bears A", () => {
    const r = render([], kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4] }, 1]]));
    expect(cardEl(6).classList.contains("dim")).toBe(true);
    click(cardEl(5).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("two targets: the picks in click order choose the option, with no menu", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1], [1, { targets: [6, 4] }, 2]]);
    const r = render([], p);
    click(cardEl(6).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    expect((button("Confirm (1 chosen)") as HTMLButtonElement).disabled).toBe(true);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([1]);
    expect(target.querySelector(".menu")).toBeNull();
  });

  it("a click on a picked card removes it", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1]]);
    const r = render([], p);
    click(cardEl(6).querySelector("button"));
    expect(cardEl(6).classList.contains("selected")).toBe(true);
    click(cardEl(6).querySelector("button"));
    expect(cardEl(6).classList.contains("selected")).toBe(false);
    expect(r.walk.path).toEqual([]);
  });

  it("a longer option keeps the shorter one behind Confirm", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4] }, 1], [1, { targets: [4, 6] }, 2]]);
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Confirm (1 chosen)"));
    expect(r.walk.path).toEqual([0]);
  });

  it("a true tie opens a menu of the options' texts", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [4, 6] }, 1], [1, { targets: [4, 6] }, 2]]);
    const r = render([], p);
    click(cardEl(4).querySelector("button"));
    click(cardEl(6).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Confirm (2 chosen)"));
    expect(target.querySelectorAll(".menu button").length).toBe(3);
  });

  it("an option naming nothing is a panel button", () => {
    const r = render([], kinds("targets", { expert: { battlefield: bearsAB } }, [[0, { targets: [] }, 1], [1, { targets: [4] }, 2]]));
    click(button("Done – no target"));
    expect(r.walk.path).toEqual([0]);
  });

  it("a cost naming nothing reads Choose nothing", () => {
    const r = render([], kinds("cost", { expert: { battlefield: bearsAB } }, [[0, { cards: [] }, 1], [1, { cards: [4] }, 2]]));
    click(button("Choose nothing"));
    expect(r.walk.path).toEqual([0]);
  });

  it("two picks from one pile, which shows how many are picked", () => {
    const p = kinds("cost", { expert: { battlefield: [land(11), land(12), land(13)] } }, [[0, { cards: [11, 12] }, 1]]);
    const r = render([], p);
    // The pile's top is its newest land, 13.
    click(cardEl(13).querySelector("button"));
    expect(cardEl(13).textContent).toContain("1 picked");
    expect(r.walk.path).toEqual([]);
    click(cardEl(13).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("opens a graveyard that holds a target by itself, and a click there takes it", () => {
    const p = kinds("targets", { expert: { battlefield: bearsAB, graveyard: [card(30, "Shock", { power: 0, toughness: 0 })] } }, [[0, { targets: [30] }, 1]]);
    const r = render([], p);
    expect(target.querySelector('[aria-label="Your graveyard"]')!.classList.contains("tgt")).toBe(true);
    click(cardEl(30).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("keeps the list for a node that names a hidden card", () => {
    const r = render([], kinds("targets", { opponent: { hand: [hidden(21)] } }, [[0, { targets: [21] }, 1]]));
    expect(choices().length).toBe(1);
    click(button("Target a hidden card"));
    expect(r.walk.path).toEqual([0]);
  });

  it("lights the pile of a castable graveyard card (Flashback) and casts from it", () => {
    const shock = card(30, "Shock", { power: 0, toughness: 0 });
    const p = kinds("priority", { expert: { graveyard: [shock] } }, [[0, { action: "cast", card: 30, face: "Shock" }, 1]]);
    const r = render([], p);
    expect(target.querySelector('[aria-label="Your graveyard"]')!.classList.contains("tgt")).toBe(true);
    expect(target.querySelector('[aria-label="Your exile"]')!.classList.contains("tgt")).toBe(false);
    click(target.querySelector('[aria-label="Your graveyard"]'));
    click(cardEl(30).querySelector("button"));
    expect(r.walk.path).toEqual([0]);
  });

  it("dragging Shock onto the battlefield casts it", () => {
    const r = render();
    drag(3);
    expect(r.walk.path).toEqual([0]);
  });

  it("dragging a land plays it", () => {
    const r = render();
    drag(2, ".opponent .front");
    expect(r.walk.path).toEqual([1]);
  });

  it("a drop never takes an activate", () => {
    const p = kinds("priority", { expert: { hand: [card(31, "Elk")] } }, [[0, { action: "activate", card: 31, ability: "cycle" }, 1]]);
    const r = render([], p);
    drag(31);
    expect(r.walk.path).toEqual([]);
  });

  it("several casts of one dragged card open a menu", () => {
    const two = kinds("priority", { expert: { hand: [card(31, "Elk")] } }, [
      [0, { action: "cast", card: 31, face: "Elk" }, 1],
      [1, { action: "cast", card: 31, face: "Elk Visit" }, 2],
    ]);
    const r = render([], two);
    drag(31);
    expect(r.walk.path).toEqual([]);
    expect(target.querySelectorAll(".menu button").length).toBe(3);
  });
});

describe("Board mana", () => {
  const tapped = (id: number) => cardEl(id).classList.contains("tapped");
  const hover = (id: number) => {
    cardEl(id).dispatchEvent(new MouseEvent("mouseenter"));
    flushSync();
  };

  it("a click on an untapped land taps it into the pool, under the life total; a second click untaps it", () => {
    render([], manaPuzzle);
    click(cardEl(5).querySelector("button"));
    expect(tapped(5)).toBe(true);
    expect(target.querySelector(".expert .pool")!.textContent).toContain("{B/R}");
    click(cardEl(5).querySelector("button"));
    expect(tapped(5)).toBe(false);
    expect(target.querySelector(".expert .pool")!.textContent).toBe("");
  });

  it("the pool and the notice keep their space by the emblem while empty, so tapping a land moves nothing", () => {
    render([], manaPuzzle);
    for (const slot of [".pool", ".note"]) {
      expect(target.querySelector(`.expert .edge ${slot}`)!.textContent).toBe("");
    }
  });

  it("a land the view shows tapped can't be tapped again", () => {
    render([0, 0, 0], manaPuzzle);
    expect(cardEl(1).querySelector("button")).toBeNull();
  });

  it("taps a pile of identical lands one land at a time, from the top", () => {
    render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    expect(target.querySelectorAll(".expert .pool span").length).toBe(1);
    expect(tapped(2)).toBe(true);
    expect(tapped(1)).toBe(false);
  });

  it("a payment node is never a list: the site takes the payment after the target", () => {
    const r = render([0], manaPuzzle);
    click(cardEl(20).querySelector("button"));
    expect(r.walk.path).toEqual([0, 0, 0, 0]);
    expect(r.walk.auto).toEqual([2, 3]); // the payment, then the lone pass that resolves the spell
  });

  it("a payment node reached by a path shows no list", () => {
    render([0, 0], manaPuzzle);
    expect(target.textContent).not.toContain("Pay with");
    expect(target.querySelector(".choice")).toBeNull();
  });

  it("hovering Shock glows the one Mountain it will tap, and the pile stays whole", () => {
    render([], manaPuzzle);
    const count = () => target.querySelectorAll("[data-card]").length;
    const before = count();
    hover(10);
    expect(count()).toBe(before);
    expect(target.querySelectorAll(".gold").length).toBe(1);
    expect(cardEl(2).classList.contains("gold")).toBe(true);
    expect(target.querySelectorAll(".copy.lit").length).toBe(0);
  });

  it("a pile of three where the cast taps two lights its face and one copy", () => {
    const lands = [1, 2, 3].map((id) => land(id, "Mountain"));
    const hand = [card(10, "Twin", { power: 0, toughness: 0 })];
    const p = puzzle(
      [
        node(0, "priority", view({ expert: { hand, battlefield: lands } }), [[0, { action: "cast", card: 10, face: "Twin" }, 1]]),
        node(1, "priority", view({ expert: { battlefield: [land(1, "Mountain", { tapped: true }), land(2, "Mountain", { tapped: true }), lands[2]] } })),
      ],
      { cards: { Mountain: { ...info("Mountain"), land: true, mana: ["{T}: Add {R}."] }, Twin: { ...info("Twin"), costs: ["{R}{R}"] } } },
    );
    render([], p);
    const badge = () => target.querySelector(".count")!;
    expect(badge().textContent).toBe("x3");
    hover(10);
    expect(target.querySelectorAll(".gold").length).toBe(1);
    expect(target.querySelectorAll(".copy.lit").length).toBe(1);
    expect(badge().textContent).toBe("2 of 3");
    expect(badge().classList.contains("glowing")).toBe(true);
    cardEl(10).dispatchEvent(new MouseEvent("mouseleave"));
    flushSync();
    expect(badge().textContent).toBe("x3");
  });

  it("a hover never resizes the board", () => {
    render([], manaPuzzle);
    const fit = () => target.querySelector<HTMLElement>(".main")!.getAttribute("style");
    const before = fit();
    hover(10);
    expect(fit()).toBe(before);
  });

  it("the preview closes when a drag starts and does not open during one", () => {
    render([], manaPuzzle);
    hover(10);
    expect(target.querySelector(".preview")).not.toBeNull();
    cardEl(10).querySelector("button")!.dispatchEvent(new Event("dragstart", { bubbles: true }));
    flushSync();
    expect(target.querySelector(".preview")).toBeNull();
    hover(11);
    expect(target.querySelector(".preview")).toBeNull();
  });

  it("the preview opens in the rail's middle, between the piles, wherever the hovered card is", () => {
    render([], manaPuzzle);
    hover(10);
    const preview = target.querySelector(".preview")!;
    expect(preview.closest(".rail .middle")).not.toBeNull();
  });

  it("sizes cards from the board's measured width, not a container query", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    render([], manaPuzzle);
    expect(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--width")).toBe("1000px");
    width.mockRestore();
  });

  it("with a land already tapped, the preview glows only what is still to tap", () => {
    render([], manaPuzzle);
    click(cardEl(5).querySelector("button"));
    hover(10);
    expect(target.querySelectorAll(".gold").length).toBe(0);
  });

  it("a hover on a card with nothing to cast glows nothing", () => {
    render([], manaPuzzle);
    hover(3);
    expect(target.querySelectorAll(".gold").length).toBe(0);
  });

  it("an over-tapped pool outlines Shock red with a tooltip, and a click does nothing", () => {
    const r = render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    click(cardEl(1).querySelector("button"));
    expect(cardEl(10).classList.contains("bad")).toBe(true);
    expect(cardEl(10).querySelector("button")!.title).toBe("Your tapped mana can't pay for this. Click a tapped land to untap it.");
    click(cardEl(10).querySelector("button"));
    expect(r.walk.path).toEqual([]);
  });

  it("a pool the spells can use outlines nothing", () => {
    render([], manaPuzzle);
    click(cardEl(2).querySelector("button"));
    expect(target.querySelectorAll(".bad").length).toBe(0);
  });

  // A mana creature: the Elf (sick or not) taps for {G}; its other ability is an activate option.
  const elves = (sick: boolean, activate: boolean): Puzzle =>
    puzzle(
      [
        node(0, "priority", view({ expert: { battlefield: [card(31, "Elf", { sick })] } }), activate ? [[0, { action: "activate", card: 31, ability: "{1}: Draw" }, 1]] : []),
        node(1, "priority", view()),
      ],
      { cards: { Elf: { ...info("Elf", "1", "1"), mana: ["{T}: Add {G}."] } } },
    );

  it("a permanent with its own activate option opens a menu with Tap for mana beside it", () => {
    const r = render([], elves(false, true));
    click(cardEl(31).querySelector("button"));
    expect(r.walk.path).toEqual([]);
    click(button("Tap for mana"));
    expect(tapped(31)).toBe(true);
    expect(target.querySelector(".menu")).toBeNull();
  });

  it("a summoning-sick creature can't be tapped for mana", () => {
    render([], elves(true, false));
    expect(cardEl(31).querySelector("button")).toBeNull();
  });

  // Mountain 2 is the top of the Mountains' pile; option 0 names Mountain 1, which it stands in for.
  it.each([[2, 0], [3, 1]])("tapping land %i then casting Cub records payment option %i as the auto step", (land, index) => {
    const r = render([], manaPuzzle);
    click(cardEl(land).querySelector("button"));
    click(cardEl(12).querySelector("button"));
    expect(r.walk.path).toEqual([2, index, 0]);
    expect(r.walk.auto).toEqual([1, 2]); // the payment, then the lone pass that resolves the spell
  });
});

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

describe("Board edges", () => {
  // Each land its own pile, one card wide; a Relic is a back-row permanent that is neither land nor creature.
  const edges = (lands: number, relics: number) => {
    const names = Array.from({ length: lands }, (_, i) => `Land ${i}`);
    const cards = Object.fromEntries([...names.map((n) => [n, { ...info(n), land: true }]), ["Relic", info("Relic")]]);
    const battlefield = [...names.map((n, i) => land(i + 1, n)), ...Array.from({ length: relics }, (_, i) => land(50 + i, "Relic"))];
    return puzzle([node(0, "end", view({ expert: { battlefield } }))], { cards });
  };
  const cols = (lands: number, relics: number, last = false) => {
    render([], edges(lands, relics));
    const n = Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--cols"));
    if (!last) {
      unmount(app);
      target.remove();
    }
    return n;
  };

  it("the life emblem sits in the back row's centre column, between the lands and the rest, never in their flow", () => {
    render([], edges(2, 1));
    for (const seat of ["expert", "opponent"]) {
      const life = target.querySelector(`.${seat} .back .life`)!;
      const column = life.closest(".edge")!;
      expect(life.closest(".lands, .others, .bottom")).toBeNull();
      expect([...column.parentElement!.children].map((e) => e.className.split(" ")[0])).toEqual(["lands", "edge", "others"]);
    }
  });

  it("land piles squeeze into their half and never shrink the cards; the rest of the row counts at full width, twice", () => {
    expect(cols(5, 0)).toBeCloseTo(cols(1, 0)); // five piles overlap where one fits
    const relics = cols(1, 5);
    expect(relics).toBeCloseTo(2 * (5 + 4 * 0.14) + 1.72 + 2 * 0.14 + 0.1); // both halves as wide as the Relics' half
    expect(cols(5, 5, true)).toBeCloseTo(relics);
  });

  it("each land pile sits in a slot of its own, which is what lets the piles overlap when their half is full", () => {
    render([], edges(3, 0));
    const lands = target.querySelector(".expert .back .lands")!;
    expect([...lands.children].map((e) => [e.className.split(" ")[0], e.querySelectorAll("[data-card]").length])).toEqual([["slot", 1], ["slot", 1], ["slot", 1]]);
  });

  it("each side's rows in card widths are its own battlefield and a gap between its rows: no fixed room, no hand", () => {
    render([], puzzle([node(0, "end", view())]));
    const rows = (seat: string) => Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue(`--rows-${seat}`));
    const FRAME = 680 / 488;
    // Your back row's card and the band under it, the opponent's backs and facts column, each front row's card, and
    // the 0.25 gap between each side's lands and creatures. The opponent's half is only as tall as their board.
    expect(rows("you")).toBeCloseTo(FRAME + 0.3 + 0.25 + FRAME);
    expect(rows("opp")).toBeCloseTo(0.5 + 0.98 + 0.25 + FRAME);
  });

  // Node 0 shows `now` and offers two moves: option 0 reaches `later`, option 1 an end showing `now` again.
  const later = (now: ViewCard[], then: ViewCard[]) => {
    const cards = { Mountain: { ...info("Mountain"), land: true } };
    const pass = [[0, { action: "pass" }, 1], [1, { action: "pass" }, 2]] as [number, { action: string }, number][];
    return puzzle([node(0, "priority", view({ expert: { battlefield: now } }), pass), node(1, "end", view({ expert: { battlefield: then } })), node(2, "end", view({ expert: { battlefield: now } }))], { cards });
  };
  const style = (name: string, sel = ".main") => Number(target.querySelector<HTMLElement>(sel)!.style.getPropertyValue(name));

  it("the rows hold the tallest board anywhere in the puzzle, so an Equipment attaching later changes no size", () => {
    const p = later([card(4, "Bears")], [card(4, "Bears"), land(50, "Mail", { attached_to: 4 })]);
    const r = render([], p);
    const before = style("--rows-you");
    expect(before).toBeCloseTo(2 * (680 / 488) + 0.3 + 0.25 + 0.2); // counts the Mail's strip before it attaches
    r.walk = choose(r.walk, 0);
    expect(style("--rows-you")).toBeCloseTo(before);
  });

  it("combat takes no row height on either side: an attacker steps into the centre line's strip, not into kept room", () => {
    const rows = (combat: { attacker: number; blockers: number[] }[]) => {
      render([], puzzle([node(0, "end", view({ expert: { battlefield: [card(4, "Bears")] }, opponent: { battlefield: [card(20, "Wolf")] }, combat }))]));
      const n = [style("--rows-you"), style("--rows-opp")];
      unmount(app);
      target.remove();
      return n;
    };
    const calm = rows([]);
    expect(rows([{ attacker: 4, blockers: [20] }])).toEqual(calm);
    render([], edges(1, 0)); // for afterEach
  });

  it("your emblem's column holds the tallest pile the puzzle reaches, so a pile growing moves neither your lands nor the emblem", () => {
    const r = render([], later([land(1)], [land(1), land(2), land(3), land(4)]));
    const before = style("--edge-h", ".expert .edge");
    expect(before).toBeCloseTo(680 / 488 + 3 * 0.11 + 0.3);
    r.walk = choose(r.walk, 0);
    expect(style("--edge-h", ".expert .edge")).toBeCloseTo(before);
  });

  it("the width holds the puzzle's widest row from the start, so a play never changes the card size", () => {
    const alone = cols(2, 0);
    const p = edges(2, 0);
    const narrow = p.nodes[0].state;
    const pass = (a: number, b: number) => [[0, { action: "pass" }, a], [1, { action: "pass" }, b]] as [number, { action: string }, number][];
    p.nodes = [node(0, "priority", narrow, pass(1, 3)), node(1, "priority", edges(2, 4).nodes[0].state, pass(2, 3)), node(2, "end", narrow), node(3, "end", narrow)];
    const r = render([], p);
    const at = () => Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--cols"));
    const before = at();
    expect(before).toBeGreaterThan(alone); // node 0 is sized for the four Relics option 0 reaches
    r.walk = choose(r.walk, 0);
    expect(at()).toBeCloseTo(before);
    r.walk = choose(r.walk, 0);
    expect(at()).toBeCloseTo(before);
  });

  it("both halves of each back row pack toward the emblem: lands to its left end, the rest from its right", () => {
    render([], edges(2, 1));
    for (const seat of ["expert", "opponent"]) {
      const pack = (half: string) => target.querySelector(`.${seat} .back .${half}`)!.getAttribute("data-pack");
      expect([pack("lands"), pack("others")]).toEqual(["end", "start"]);
    }
  });

  it("your facts band sits below your tallest back-row card, so a taller pile lowers the emblem and covers no strip", () => {
    const rows = (copies: number) => {
      const battlefield = Array.from({ length: copies }, (_, i) => land(i + 1, "Land 0"));
      render([], puzzle([node(0, "end", view({ expert: { battlefield } }))], { cards: { "Land 0": { ...info("Land 0"), land: true } } }));
      const n = Number(target.querySelector<HTMLElement>(".main")!.style.getPropertyValue("--rows-you"));
      unmount(app);
      target.remove();
      return n;
    };
    const one = rows(1);
    expect(rows(4)).toBeCloseTo(one + 3 * 0.11); // three more bottom strips; the band under them keeps its height
    render([], edges(1, 0)); // for afterEach
  });
});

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

describe("Board display mode", () => {
  type Show = { frame: Frame; animate: boolean };
  const stateOf = (id: number) => fixture.nodes.find((n) => n.id === id)!.state;
  const framed = (v: View, animate = false): Show => ({ frame: { view: v, edge: 0, final: true }, animate });

  // Mounted as Reveal will: the walk stays the one the page holds, and `show` moves under a live Board.
  function display(shown: Show, p: Puzzle = fixture, extra: { compact?: boolean; onpreview?: (src: string | null) => void; differs?: string[] } = {}) {
    const held = new SvelteMap<string, unknown>([["walk", start(p)], ["show", shown]]);
    target = document.body.appendChild(document.createElement("div"));
    app = mount(Board, {
      target,
      props: {
        get walk() { return held.get("walk") as Walk; },
        set walk(w: Walk) { held.set("walk", w); },
        get show() { return held.get("show") as Show; },
        onlock: () => {},
        ...extra,
      },
    });
    flushSync();
    return { get walk() { return held.get("walk") as Walk; }, set show(s: Show) { held.set("show", s); flushSync(); } };
  }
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

  // A split Reveal board has no rail: its lane holds the opponent's piles as buttons, the stack, then yours.
  const compactBoard = (v: View, extra: { onpreview?: (src: string | null) => void; differs?: string[] } = {}) => display(framed(v), fixture, { compact: true, ...extra });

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

// A Reveal board sits under the page's bar, a head and a captions block: it passes their height as --chrome, which the table's
// height and its card width's height cap take off (so the hand shows whole). Play sets none, so nothing changes there.
describe("Board in a Reveal's window", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("takes --chrome off the table's height and the card width's height cap, defaulting to none", () => {
    expect(style).toMatch(/\.table\s*\{[^}]*min-height:\s*calc\(var\(--room\) - var\(--chrome, 0px\)\)/);
    expect(style).toMatch(/\.side\s*\{[^}]*var\(--room\) - var\(--chrome, 0px\)/);
  });
  // At stop 2->3 of a stacked split (a real puzzle at 1280x720) the Expert's board grew 664 -> 731px: a spell on the stack made
  // .stack-cards 192px, taller than the 177px of rail the table's chrome-reduced height left it, and an auto-height row
  // grows to its rail's content. The stack's width cap assumed a window-tall table, so it must take --chrome off too.
  it("the stack's card width takes --chrome off the window height, as the table does", () => {
    expect(style).toMatch(/\.stack-cards\s*\{[^}]*var\(--room\) - var\(--chrome, 0px\) - var\(--action-box\) - \(var\(--space-1\) \+ var\(--space-2\) \+ var\(--space-1\)\) - 7rem/);
  });
  it("a split board's table is as tall as its rows, and its stack is centred between the piles", () => {
    expect(style).toMatch(/\.compact \.table\s*\{[^}]*min-height:\s*0/);
    expect(style).toMatch(/\.lane-stack > :first-child\s*\{[^}]*margin-top:\s*auto/);
    expect(style).toMatch(/\.lane-stack > :last-child\s*\{[^}]*margin-bottom:\s*auto/);
  });
});

// Your hand keeps one card width at any count (Arena), and overlaps by a negative margin when the row can't hold it, as the
// opponent's backs do. 100% would be circular on the shrink-to-fit .hand, so the row is measured with --width.
describe("your hand's size", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("is --hand whatever the count, and overlaps instead of shrinking", () => {
    expect(style).toMatch(/\.expert \.hand\s*\{[^}]*--w:\s*var\(--hand\);/);
    expect(style).toMatch(/\.expert \.hand\s*\{[^}]*--m:\s*min\(8px, calc\(\(var\(--width\) - var\(--space-3\) - var\(--count\) \* var\(--hand\)\) \/ \(var\(--count\) - 1\)\)\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.fan\s*\{[^}]*margin-left:\s*var\(--m\)/);
    expect(style).toMatch(/\.hand \.fan \+ \.apart\s*\{[^}]*margin-left:\s*calc\(var\(--m\) \+ var\(--space-3\)\)/);
  });
});

// The Reveal holds still at a split: the joined board's --box is Reveal's exact splitWidth, while a split board's --width
// comes from bind:clientWidth, which rounds. Rounding the box the same way keeps the card width (and every row's height)
// identical across a split. And a deep stack must not size the rail's auto-height row, or a stacked board grows.
describe("the Reveal holds still", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  it("rounds the joined board's --box to whole pixels, as clientWidth rounds a split board's width", () => {
    expect(style).toMatch(/\.side\s*\{\s*--w:[^;]*min\(var\(--width\), round\(var\(--box, var\(--width\)\), 1px\)\)/);
  });
  it("keeps the stack out of the rail's row height", () => {
    expect(style).toMatch(/\.middle\s*\{[^}]*contain:\s*size;/);
  });
});

// The table is flat forest with lighting laid over it, and its text and focus are the board's own roles, not the page's.
// isolation goes on .table, not .main: .main holds the choice (z 60), Lock in (z 61) and the hand's hover, which must stay
// above the arrows (z 40, a sibling of .main) and an isolated .main would trap them under it.
describe("the table's look", () => {
  const style = source.match(/<style>([\s\S]*)<\/style>/)![1];
  const body = (sel: string) => style.match(new RegExp(String.raw`(?:^|\})\s*${sel}\s*\{([^}]*)\}`, "m"))?.[1] ?? "";

  it("the table is flat, isolated and its text is the board's", () => {
    const table = body(String.raw`\.table`);
    expect(table).toMatch(/color:\s*var\(--board-text\)/);
    expect(table).toMatch(/isolation:\s*isolate/);
    expect(table).not.toMatch(/repeating-linear-gradient|--board-warmth/);
    expect(table.match(/var\(--board-felt\)/g)).toHaveLength(1);
    expect(table).toMatch(/radial-gradient\([^)]*var\(--board-vignette\)/);
    expect(body(String.raw`\.main`)).not.toMatch(/isolation/);
  });

  it("the table's shadow is soft and made of board roles", () => {
    const table = body(String.raw`\.table`);
    expect(table).toMatch(/inset 0 0 60px var\(--board-inner-shade\)/);
    expect(table).toMatch(/0 1px 2px var\(--board-drop\), 0 6px 18px var\(--board-drop\)/);
    expect(table).not.toMatch(/--shadow/);
  });

  it("the centre glow sits on the battlefield's midline", () => {
    const glow = body(String.raw`\.centre::after`);
    expect(glow).toMatch(/radial-gradient\(closest-side, var\(--board-warmth\), transparent\)/);
    expect(glow).toMatch(/height:\s*calc\(\(var\(--room\) - var\(--chrome, 0px\)\) \* 0\.68\)/);
    expect(glow).toMatch(/z-index:\s*-1/);
    expect(glow).toMatch(/pointer-events:\s*none/);
    expect(glow).toMatch(/width:\s*var\(--width\)/);
    const rules = style.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]*\{[^}]*--board-warmth[^}]*\}/g)!;
    expect(rules.every((rule) => /^\s*\.centre/.test(rule))).toBe(true);
  });
});
