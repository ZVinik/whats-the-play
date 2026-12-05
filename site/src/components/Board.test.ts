import { flushSync, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { card, fixture, hidden, info, land, node, puzzle, view } from "../test/fixture";
import { CARD_BACK } from "../lib/interact";
import { app, button, cardEl, cleanup, click, compactBoard, render, target } from "../test/board";
import source from "./Board.svelte?raw";
import appCss from "../app.css?raw";

afterEach(cleanup);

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

  it("the opponent's hidden cards take no click", () => {
    // jsdom has no `inert`, so this pins that the backs carry no handler; the attribute test above and stability.mjs in a real browser pin inertness.
    const r = render();
    const before = structuredClone({ path: r.walk.path, auto: r.walk.auto, explored: [...r.walk.explored] });
    for (const id of [21, 22]) {
      expect(cardEl(id).querySelector("button")).toBeNull();
      click(cardEl(id));
      click(cardEl(id).querySelector("img"));
    }
    expect({ path: r.walk.path, auto: r.walk.auto, explored: [...r.walk.explored] }).toEqual(before);
    expect(target.querySelectorAll(".selected, .picked").length).toBe(0);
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

  // Layout rules: "The play screen's actions have fixed places". The DOM places the actions; the CSS fixes the boxes.
  it("the rail and the centre line hold the actions in fixed places", () => {
    const within = (sel: string) => target.querySelector(sel)!;
    render();
    expect([...within(".rail").children].map((e) => [...e.classList].filter((c) => !c.startsWith("svelte-")).join(" "))).toEqual(["zones opponent", "middle", "zones expert", "go"]);
    expect(within(".go").textContent).toContain("Go to combat");
    cleanup();
    render([4]); // the attackers node
    expect([...target.querySelectorAll(".go button")].map((b) => b.textContent?.trim())).toEqual(["Attack", "No attack"]);
    cleanup();
    const hiddenTarget = puzzle([node(0, "targets", view({ opponent: { hand: [hidden(21)] } }), [[0, { targets: [21] }, 1]]), node(1, "priority", view({}))], { cards: {} });
    render([], hiddenTarget);
    expect(within(".centre .hint")).toBeTruthy();
    expect(within(".centre .choice button").textContent).toContain("Target a hidden card");
    cleanup();
    render([], puzzle([node(0, "end", view({}))]));
    expect([...target.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Lock in my play")).toEqual([within(".centre .lock-centre")]);
    const rule = (sel: string) => { const at = source.indexOf(`
  ${sel} {`); return source.slice(at, source.indexOf("}", at)); };
    expect(rule(".go")).toMatch(/justify-content: flex-end/);
    expect(rule(".go")).toMatch(/height: var\(--action-box\)/);
    for (const d of ["position: absolute", "top: 50%", "left: 50%"]) expect(rule(".lock-centre")).toContain(d);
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

  it("an Aura tucked under its host shows below it, one strip per attachment", () => {
    const p = small({ expert: { battlefield: [card(4, "Grizzly Bears"), card(70, "Aura", { power: 0, toughness: 0, attached_to: 4 }), card(71, "Aura", { power: 0, toughness: 0, attached_to: 4 })] } });
    render([], p);
    const host = cardEl(4).closest<HTMLElement>(".host")!;
    // The host pads its bottom by --k strips and each attachment drops --j strips: the CSS reads these two numbers.
    expect(host.style.getPropertyValue("--k")).toBe("2");
    const [first, second] = [70, 71].map((id) => cardEl(id).closest<HTMLElement>(".attachment")!);
    expect([first, second].every((a) => a.parentElement === host)).toBe(true);
    expect([first, second].map((a) => a.style.getPropertyValue("--j")).sort()).toEqual(["1", "2"]);
    expect(first.style.getPropertyValue("--j")).not.toBe(second.style.getPropertyValue("--j"));
    expect(cardEl(4).closest(".top")!.parentElement).toBe(host); // the host itself is on top, not inside an attachment
    expect(target.querySelectorAll(".expert .host").length).toBe(1); // attachments are not hosts of their own
  });

  it("the exile list tags a card on an adventure and one held until its source leaves", () => {
    const p = small({
      expert: { battlefield: [card(4, "Grizzly Bears")], exile: [card(32, "Aura", { on_adventure: true })] },
      opponent: { exile: [card(33, "Aura", { until_leaves: 4 })] },
    });
    render([], p);
    click(target.querySelector('[aria-label="Your exile"]'));
    // The card capitalises its tag; the wording is the list's.
    expect(cardEl(32).textContent).toMatch(/on an adventure/i);
    click(target.querySelector(`[aria-label="The opponent's exile"]`));
    expect(cardEl(33).textContent).toMatch(/until your Grizzly Bears leaves/i);
  });

  it("Other actions lists the node's other options and a click takes one", () => {
    // Card 99 is on no zone a click reaches, so only the menu offers its activation.
    const p = small({ expert: { battlefield: [card(4, "Grizzly Bears")] } }, [[0, { action: "pass" }, 1], [1, { action: "activate", card: 4, ability: "{T}: x" }, 1], [2, { action: "activate", card: 99, ability: "y" }, 1]]);
    const r = render([], p);
    const menu = target.querySelector("details.others")!; // Lands has an `.others` row of its own
    const items = [...menu.querySelectorAll(".popover-item")].map((b) => b.textContent);
    expect(menu.querySelector("summary")!.textContent).toBe("Other actions");
    expect(items.length).toBe(1);
    expect(items[0]).toContain("Activate");
    click(menu.querySelector(".popover-item"));
    expect(r.walk.path).toEqual([2]);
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

  it("one pile list is open at a time across both seats, in the rail and in the lane", () => {
    const lists = () => [...target.querySelectorAll(".zone-head strong")].map((e) => e.textContent);
    const open = (sel: string) => click(target.querySelector(sel));
    const expanded = (sel: string) => target.querySelector(sel)!.getAttribute("aria-expanded");
    render();
    open('[data-zone="expert-exile"]');
    expect(lists()).toEqual(["Your exile"]);
    open('[data-zone="opponent-graveyard"]');
    expect(lists()).toEqual(["The opponent's graveyard"]);
    expect(expanded('[data-zone="expert-exile"]')).toBe("false");
    expect(expanded('[data-zone="opponent-graveyard"]')).toBe("true");
    cleanup();
    compactBoard(fixture.nodes.find((n) => n.id === 9)!.state);
    open('button.count[data-zone="expert-exile"]');
    expect(lists()).toEqual(["Your exile"]);
    open('button.count[data-zone="opponent-graveyard"]');
    expect(lists()).toEqual(["The opponent's graveyard"]);
    expect(expanded('button.count[data-zone="expert-exile"]')).toBe("false");
    expect(expanded('button.count[data-zone="opponent-graveyard"]')).toBe("true");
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
