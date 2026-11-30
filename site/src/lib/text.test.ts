import { describe, expect, it } from "vitest";
import { card, fixture, info, node, puzzle, view } from "../test/fixture";
import type { Label, Option, PuzzleNode } from "./puzzle";
import { loyaltyText, cardKey, cardName, cardText, counterText, describe as say, describeKey, firingText, possessive, grantedKeywords, isCreature, keywordText, phaseGroup, phaseStep, printedPT, prompt, stackKind, stackName, STEPS } from "./text";

const at = (id: number) => fixture.nodes.find((n) => n.id === id)!;
const opt = (label: Label): Option => ({ index: 0, label, child: 0 });
const root = at(0);
const rv = root.state;

describe("cardName", () => {
  it("names a token without Forge's ' Token' suffix, and a card with that ending as it is", () => {
    const v = view({ expert: { battlefield: [card(1, "Goblin Army Token", { token: true }), card(2, "Token", { token: false })] } });
    expect(cardName(v, 1)).toBe("your Goblin Army");
    expect(cardName(v, 2)).toBe("your Token");
  });

  it("names players, whose card it is, hidden cards and unknown IDs", () => {
    expect(cardName(rv, "expert")).toBe("you");
    expect(cardName(rv, "opponent")).toBe("the opponent");
    expect(cardName(rv, 4)).toBe("your Grizzly Bears");
    expect(cardName(rv, 20)).toBe("the opponent's Grizzly Bears");
    expect(cardName(rv, 21)).toBe("a hidden card");
    expect(cardName(rv, 99)).toBe("#99");
  });
});

describe("seatless names (the Reveal's lines)", () => {
  it("drop the seat from the player's own cards, keep the opponent's, and name the player yourself", () => {
    expect(cardName(rv, 4, true)).toBe("Grizzly Bears");
    expect(cardName(rv, 20, true)).toBe("the opponent's Grizzly Bears");
    expect(cardName(rv, "expert", true)).toBe("yourself");
    expect(cardName(rv, "opponent", true)).toBe("the opponent");
    expect(cardName(view({ expert: { battlefield: [card(1, "Your Hoard")] } }), 1, true)).toBe("Your Hoard");
    expect(cardText(fixture, rv, 4, true)).toBe("Grizzly Bears");
    expect(firingText({ player: "expert", card: "Stony-Voiced Goblins" }, true)).toBe("Stony-Voiced Goblins' trigger");
    expect(firingText({ player: "opponent", card: "Wolf" }, true)).toBe("The opponent's Wolf's trigger");
  });
});

describe("stackKind", () => {
  const item = (more: object) => ({ name: "Wolf", controller: "opponent" as const, targets: [], ...more });
  it("gives the long and short words for each kind, and null for a spell", () => {
    expect(stackKind(item({ trigger: true }))).toEqual({ long: "Triggered ability", short: "Trigger" });
    expect(stackKind(item({ ability: true }))).toEqual({ long: "Activated ability", short: "Activated" });
    expect(stackKind(item({ copy: true }))).toEqual({ long: "Copy", short: "Copy" });
    expect(stackKind(item({}))).toBeNull();
  });
  it("names the item in the long form", () => {
    expect(stackName(item({ trigger: true }))).toBe("Triggered ability: Wolf");
    expect(stackName(item({ ability: true }))).toBe("Activated ability: Wolf");
    expect(stackName(item({ copy: true }))).toBe("Copy of Wolf");
    expect(stackName(item({}))).toBe("Wolf");
  });
  it("a copied ability keeps its kind and says it is a copy", () => {
    expect(stackKind(item({ trigger: true, copy: true }))).toEqual({ long: "Triggered ability", short: "Trigger" });
    expect(stackName(item({ ability: true, copy: true }))).toBe("Activated ability (copy): Wolf");
  });
});

describe("a token's name and a loyalty ability", () => {
  it("drops Forge's ' Token' from the stack item's name", () => {
    expect(stackName({ name: "Jace Token", controller: "expert", targets: [], ability: true })).toBe("Activated ability: Jace");
  });

  it("words a loyalty ability by its cost and effect, without reminder text", () => {
    expect(loyaltyText("-3: Draw a card.")).toBe("−3, draw a card");
    expect(loyaltyText("-1: Surveil 1. (Look at the top card of your library. You may put it into your graveyard.)")).toBe("−1, surveil 1");
    expect(loyaltyText("+2: Scry 2.")).toBe("+2, scry 2");
    expect(loyaltyText("0: Create a 1/1 token.")).toBe("0, create a 1/1 token");
    expect(loyaltyText("-X: Destroy X creatures.")).toBe("−X, destroy X creatures");
  });

  it("is null for an ability with a mana or tap cost", () => {
    expect(loyaltyText("{T}: Add {R}.")).toBeNull();
    expect(loyaltyText("{2}, {T}, Discard a card: Draw a card.")).toBeNull();
    expect(loyaltyText("Equip")).toBeNull();
    expect(loyaltyText("-3: (Reminder text only.)")).toBeNull();
  });

  it("describes a loyalty activation by it, and a token under its plain name", () => {
    const v = view({ expert: { battlefield: [card(5, "Jace Token", { token: true, power: 0, toughness: 0 })] } });
    const n = node(0, "priority", v, [[0, { action: "activate", card: 5, ability: "-3: Draw a card." }, 1]]);
    expect(say(n.options[0], n, fixture)).toBe("Activate Jace: −3, draw a card");
  });
});

describe("printedPT", () => {
  it("reads the face the view shows, and is null with no body or no entry", () => {
    expect(printedPT(fixture, card(8, "Giant"))).toEqual(["4", "4"]);
    expect(printedPT(fixture, card(3, "Shock"))).toBeNull();
    expect(printedPT(fixture, card(9, "Unknown"))).toBeNull();
    const p = puzzle([node(1, "end", rv)], { cards: { Night: { ...info("Day"), names: ["Day", "Night"], power: ["1", "3"], toughness: ["1", "4"] } } });
    expect(printedPT(p, card(1, "Night"))).toEqual(["3", "4"]);
  });
});

describe("cardText", () => {
  it("lists counters, and P/T only when it differs from the printed one", () => {
    expect(cardText(fixture, rv, 4)).toBe("your Grizzly Bears");
    expect(cardText(fixture, rv, 6)).toBe("your Grizzly Bears (+1/+1 counter, 3/3)");
  });

  it("lists tapped, attachments, damage and keywords", () => {
    const v = view({
      expert: { battlefield: [card(1, "Grizzly Bears", { tapped: true, damage: 1, keywords: ["Flying"] }), card(2, "Pacifism", { attached_to: 1, power: 0, toughness: 0 })] },
      opponent: { hand: [{ id: 5, hidden: true }] },
    });
    expect(cardText(fixture, v, 1)).toBe("your Grizzly Bears (tapped, attached: your Pacifism, 1 damage, Flying)");
    expect(cardText(fixture, v, 5)).toBe("a hidden card");
  });
});

describe("cardKey", () => {
  const v = view({
    expert: { battlefield: [card(1, "Grizzly Bears", { tapped: true, damage: 1, keywords: ["Flying"], power: 5 }), card(2, "Grizzly Bears")] },
    opponent: { battlefield: [card(3, "Grizzly Bears")] },
  });
  it("ignores what changes within a turn", () => expect(cardKey(v, 1)).toBe(cardKey(v, 2)));
  it("separates your card from theirs", () => expect(cardKey(v, 2)).not.toBe(cardKey(v, 3)));
  it("keeps counters", () => expect(cardKey(rv, 6)).not.toBe(cardKey(rv, 4)));
});

describe("describe", () => {
  const d = (label: Label, n: PuzzleNode = root) => say(opt(label), n, fixture);

  it("passes", () => {
    expect(d({ action: "pass" })).toBe("Go to combat");
    expect(d({ action: "pass" }, at(5))).toBe("Resolve Shock");
    expect(d({ action: "pass" }, at(16))).toBe("End turn");
    expect(d({ action: "pass" }, at(14))).toBe("Go to damage");
    expect(d({ action: "pass" }, at(20))).toBe("Continue");
  });

  it("covers every other label shape", () => {
    expect(d({ action: "cast", card: 9, face: "Unexpected Visit" })).toBe("Cast Unexpected Visit");
    expect(d({ action: "play_land", card: 1 })).toBe("Play Mountain");
    expect(d({ action: "activate", card: 11, ability: "{T}: Add {R}." })).toBe("Activate Mountain: {T}: Add {R}.");
    expect(d({ modes: ["Draw a card", "Gain 2 life"] })).toBe("Choose: Draw a card; Gain 2 life");
    expect(d({ use: [{ card: 11 }, { card: 1 }], float: ["R"] })).toBe("Pay with your Mountain, your Mountain (float R)");
    expect(d({ attackers: [4, 8] })).toBe("Attack with your Grizzly Bears, your Giant");
    expect(d({ attackers: [] })).toBe("No attack");
    expect(d({ assign: { 20: 3, opponent: 1 } })).toBe("3 to the opponent's Grizzly Bears (2/3), 1 to the opponent");
    expect(d({ cards: [4] })).toBe("Choose your Grizzly Bears");
    expect(d({ cards: [] })).toBe("Choose nothing");
    expect(d({ top: [4], bottom: [5] })).toBe("Top: your Grizzly Bears; bottom: your Grizzly Bears");
    expect(d({ top: [4], graveyard: [] })).toBe("Top: your Grizzly Bears; graveyard: none");
    expect(d({ yes: true })).toBe("Yes");
    expect(d({ yes: false })).toBe("No");
    expect(d({ n: 3 })).toBe("3");
    expect(d({ type: "Goblin" })).toBe("Choose Goblin");
    expect(d({ face: "Stir Up", cost: "{B}, Sacrifice an artifact" })).toBe("Pay {B}, Sacrifice an artifact");
    expect(d({ order: [{ card: 4, text: "Draw" }, { card: 5, text: "Scry" }] })).toBe("Order: Draw, Scry");
    expect(d({ counter: "+1/+1" })).toBe("+1/+1");
    expect(d({ pay: [11] })).toBe("pay: [11]");
  });

  it("words a cost choice as a sacrifice and a discard choice as a discard, and keeps Choose elsewhere", () => {
    const on = (kind: string, label: Label) => say(opt(label), node(1, kind, rv), fixture);
    expect(on("cost", { cards: [4] })).toBe("Sacrifice your Grizzly Bears");
    expect(on("discard", { cards: [4] })).toBe("Discard your Grizzly Bears");
    expect(on("discard", { cards: [4, 5] })).toBe("Discard your Grizzly Bears, your Grizzly Bears");
    expect(on("cost", { cards: [] })).toBe("Choose nothing");
    expect(on("search", { cards: [4] })).toBe("Choose your Grizzly Bears");
    expect(describeKey(opt({ cards: [4] }), node(1, "cost", rv))).toBe("Sacrifice your Grizzly Bears");
  });

  it("a yes or no shown beside other text carries its question; the panel button stays Yes", () => {
    const confirm = { ...node(1, "confirm", rv), source: undefined };
    expect(say(opt({ yes: true }), confirm, fixture)).toBe("Yes");
    expect(say(opt({ yes: true }), confirm, fixture, true)).toBe("Pay the cost? Yes");
    expect(say(opt({ yes: false }), confirm, fixture, true)).toBe("Pay the cost? No");
  });

  it("targets say whose card, and a bad ID stays visible", () => {
    expect(d({ targets: [] })).toBe("No target");
    expect(d({ targets: [4] })).toBe("Target your Grizzly Bears");
    expect(d({ targets: [20] })).toBe("Target the opponent's Grizzly Bears (2/3)");
    expect(d({ targets: [99, "opponent"] })).toBe("Target #99, the opponent");
  });

  it("describeKey drops state that changes within a turn", () => {
    const o = opt({ attackers: [23] });
    expect(say(o, root, fixture)).toBe("Attack with the opponent's Wolf (tapped, 3/2)");
    expect(describeKey(o, root)).toBe("Attack with the opponent's Wolf");
  });
});

describe("prompt", () => {
  it("asks by node kind and source", () => {
    expect(prompt({ ...at(5), kind: "targets" })).toBe("Shock: choose targets");
    expect(prompt(at(13))).toBe("Your Fae Adventurer's trigger: choose targets");
    expect(prompt({ ...at(13), source: { player: "opponent", card: "Wolf" } })).toBe("The opponent's Wolf's trigger: choose targets");
    expect(prompt({ ...at(13), source: undefined })).toBe("Choose targets");
    expect(prompt(node(1, "cost", rv, [[0, { cards: [4] }, 2]]))).toBe("Sacrifice which?");
    expect(prompt(node(1, "modes", rv))).toBe("Choose modes");
    expect(prompt(node(1, "trigger_order", rv))).toBe("Order triggers");
    expect(prompt(node(1, "confirm", rv))).toBe("Pay the cost?");
    expect(prompt(at(14))).toBe("Assign Giant's damage");
  });
});

describe("isCreature", () => {
  it("is what has power or toughness, whatever the card data says", () => {
    expect(isCreature(card(1, "Mountain", { power: 0, toughness: 0 }))).toBe(false);
    expect(isCreature(card(2, "Treasure", { power: 0, toughness: 0 }))).toBe(false);
    expect(isCreature(card(3, "Bears"))).toBe(true);
    expect(isCreature(card(4, "Mountain", { power: 3, toughness: 3 }))).toBe(true);
    expect(isCreature(card(5, "Spirit", { token: true, power: 1, toughness: 1 }))).toBe(true);
    expect(isCreature(card(6, "Wall", { power: 0, toughness: 4 }))).toBe(true);
    expect(isCreature(card(7, "Shock", { power: null, toughness: null }))).toBe(false);
  });
});

describe("counterText", () => {
  it("words Forge's counter kinds as printed", () => {
    expect(counterText("P1P1", 2)).toBe("2 +1/+1 counters");
    expect(counterText("P1P1", 1)).toBe("+1/+1 counter");
    expect(counterText("M2M2", 1)).toBe("-2/-2 counter");
    expect(counterText("P12P12", 3)).toBe("3 +12/+12 counters");
    expect(counterText("LORE", 1)).toBe("lore counter");
  });
});

describe("keywordText", () => {
  it("words a Forge keyword as printed", () => {
    const k = (raw: string) => keywordText(raw, "Hob");
    expect(k("Flying")).toBe("Flying");
    expect(k("Equip:1")).toBe("Equip {1}");
    expect(k("Flashback:3 R")).toBe("Flashback {3}{R}");
    expect(k("Ward:2")).toBe("Ward {2}");
    expect(k("Kicker:1 G")).toBe("Kicker {1}{G}");
    expect(k("Crew:2")).toBe("Crew 2");
    expect(k("Annihilator:2")).toBe("Annihilator 2");
    expect(k("Toxic:1")).toBe("Toxic 1");
    expect(k("Dredge:3")).toBe("Dredge 3");
    expect(k("Enchant:Creature")).toBe("Enchant creature");
    expect(k("Protection:Red")).toBe("Protection from red");
    expect(k("Hexproof:Black")).toBe("Hexproof from black");
    expect(k("TypeCycling:Halfling:4")).toBe("Halflingcycling {4}");
    expect(k("Chapter:4:DBA,DBB")).toBeNull();
    expect(k("ETBReplacement:Other:DBX")).toBeNull();
    expect(k("AlternateAdditionalCost:Sac<1/Artifact>")).toBeNull();
    expect(k("etbCounter:P1P1:X")).toBeNull();
    expect(k("Mystery:whatever")).toBe("Mystery");
    expect(keywordText("Protection:CARDNAME", "Hob")).toBe("Protection from Hob");
  });
});

describe("grantedKeywords", () => {
  const cards = { Bird: { ...info("Bird"), keywords: ["Flying", "Typecycling"] }, Elf: { ...info("Elf"), keywords: ["Halflingcycling"] } };
  const p = puzzle([node(1, "end", rv)], { cards });
  it("drops printed keywords and keeps granted ones", () => {
    expect(grantedKeywords(p, card(1, "Bird", { keywords: ["Flying", "Haste"] }))).toEqual(["Haste"]);
    expect(grantedKeywords(p, card(2, "Bird", { keywords: ["TypeCycling:Halfling:4"] }))).toEqual([]);
    expect(grantedKeywords(p, card(3, "Elf", { keywords: ["TypeCycling:Halfling:4"] }))).toEqual([]);
  });
  it("shows all of them for a token or an old file without keywords", () => {
    expect(grantedKeywords(p, card(4, "Spirit", { keywords: ["Flying"] }))).toEqual(["Flying"]);
    const old = puzzle([node(1, "end", rv)], { cards: { Bird: info("Bird") } });
    expect(grantedKeywords(old, card(5, "Bird", { keywords: ["Flying"] }))).toEqual(["Flying"]);
  });
  it("never shows a keyword that has no wording", () => {
    expect(grantedKeywords(p, card(6, "Bird", { keywords: ["Chapter:4:X"] }))).toEqual([]);
  });
});

describe("phaseStep", () => {
  it("finds the step for Forge's phase names and the fixture's shorter ones", () => {
    const name = (phase: string) => STEPS[phaseStep(phase)];
    expect(name("MAIN1")).toMatchObject({ bar: "Main 1", arena: "Main 1" });
    expect(name("COMBAT_DECLARE_ATTACKERS").arena).toBe("Declare attackers");
    expect(name("DECLARE_BLOCKERS").arena).toBe("Declare blockers");
    expect(name("BEGIN_COMBAT").bar).toBe("Begin combat");
    expect(name("COMBAT_FIRST_STRIKE_DAMAGE").bar).toBe("Damage");
    expect(name("COMBAT_END").bar).toBe("End combat");
    expect(name("END_OF_TURN").arena).toBe("End step");
    expect(phaseStep("SOMETHING_NEW")).toBe(-1);
  });
});

describe("phaseGroup", () => {
  it("groups every step into the five phase marks", () => {
    const group = (bar: string) => phaseGroup(STEPS.findIndex((s) => s.bar === bar));
    expect(["Untap", "Upkeep", "Draw"].map(group)).toEqual(Array(3).fill("Beginning"));
    expect(group("Main 1")).toBe("Main 1");
    expect(["Begin combat", "Attackers", "Blockers", "Damage", "End combat"].map(group)).toEqual(Array(5).fill("Combat"));
    expect(group("Main 2")).toBe("Main 2");
    expect(["End", "Cleanup"].map(group)).toEqual(["End", "End"]);
  });
});

describe("possessive", () => {
  it("takes a bare apostrophe after an s", () => {
    expect(possessive("Wolf")).toBe("Wolf's");
    expect(possessive("Front Porch Sentries")).toBe("Front Porch Sentries'");
    expect(firingText({ player: "expert", card: "Stony-Voiced Goblins" })).toBe("Your Stony-Voiced Goblins' trigger");
    expect(prompt(node(1, "targets", view(), [], { source: { player: "opponent", card: "Sentries" } }))).toBe("The opponent's Sentries' trigger: choose targets");
  });
});

describe("firingText", () => {
  it("names the trigger's host by seat, and a token host without Forge's Token suffix", () => {
    expect(firingText({ player: "expert", card: "Nighthowl Pursuer" })).toBe("Your Nighthowl Pursuer's trigger");
    expect(firingText({ player: "opponent", card: "Goblin Army Token", token: true })).toBe("The opponent's Goblin Army's trigger");
  });
});

describe("cardText off the battlefield", () => {
  it("is the bare name in hand and keeps its notes on the battlefield", () => {
    const wolf = (extra: object) => card(1, "Wolf", { power: 0, toughness: 0, keywords: ["Vigilance"], ...extra });
    const v = view({ expert: { hand: [wolf({})], battlefield: [wolf({ id: 2 })] } });
    expect(cardText(fixture, v, 1)).toBe("your Wolf");
    expect(cardText(fixture, v, 2)).toBe("your Wolf (Vigilance)");
  });
});
