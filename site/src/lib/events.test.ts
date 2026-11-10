import { describe, expect, it } from "vitest";
import { card, fixture, hidden, land, view } from "../test/fixture";
import { events, steps } from "./events";

const at = (id: number) => fixture.nodes.find((n) => n.id === id)!.state;

describe("events", () => {
  it("reports a death and life; blocks come only from the step's option", () => {
    const before = view({
      expert: { battlefield: [card(1, "Giant", { power: 4, toughness: 4 }), card(2, "Grizzly Bears")] },
      opponent: { battlefield: [card(10, "Goblin")] },
    });
    const after = view({
      expert: { battlefield: [card(1, "Giant", { power: 4, toughness: 4 }), card(2, "Grizzly Bears")] },
      opponent: { life: 17, graveyard: [card(10, "Goblin")] },
      combat: [
        { attacker: 1, blockers: [10] },
        { attacker: 2, blockers: [] },
      ],
    });
    expect(steps(before, after, { blocks: { 1: [10], 2: [] } }).combat).toEqual([
      "Your Giant blocked by the opponent's Goblin",
      "Your Grizzly Bears unblocked",
    ]);
    expect(events(before, after)).toEqual([
      "The opponent's Goblin died",
      "The opponent: 20 → 17",
    ]);
  });

  it("says nothing about a card that is identical on both sides", () => {
    const v = view({ expert: { battlefield: [land(1)] } });
    expect(events(v, view({ expert: { battlefield: [land(7)] } }))).toEqual([]);
    expect(events(v, v)).toEqual([]);
  });

  it("reads no combat lines from the views, which are empty on most attack edges", () => {
    const bare = view({ expert: { battlefield: [card(1, "Giant")] } });
    const v = view({ expert: { battlefield: [card(1, "Giant")] }, combat: [{ attacker: 1, blockers: [] }] });
    expect(steps(bare, v).combat).toEqual([]);
  });

  it("names a blocked attacker's several blockers from the option's blocks", () => {
    const v = view({ expert: { battlefield: [card(1, "Large Bear")] }, opponent: { battlefield: [card(10, "Attercop"), card(11, "Goblin")] } });
    expect(steps(v, v, { attackers: [1], blocks: { 1: [10, 11] } }).combat).toEqual([
      "Your Large Bear blocked by the opponent's Attercop and the opponent's Goblin",
    ]);
  });

  it("matches a token across a merged node's different IDs", () => {
    const notes = events(at(43), at(19));
    expect(notes.filter((n) => n.includes("Soldier"))).toEqual([]);
    expect(notes).toContain("The opponent: 20 → 18");
  });

  it("reports one change for a card that stayed, not left plus entered", () => {
    const before = view({ expert: { battlefield: [card(1, "Grizzly Bears")] } });
    const after = view({ expert: { battlefield: [card(1, "Grizzly Bears", { counters: { P1P1: 1 }, power: 3, toughness: 3 })] } });
    expect(events(before, after)).toEqual(["Your Grizzly Bears gets a +1/+1 counter"]);
  });

  it("reports a pump, tapping, damage, keywords and attachment", () => {
    const before = view({ expert: { battlefield: [card(1, "Grizzly Bears"), card(2, "Pacifism", { power: 0, toughness: 0 })] } });
    const after = view({
      expert: {
        battlefield: [
          card(1, "Grizzly Bears", { power: 5, toughness: 5, tapped: true, damage: 2, keywords: ["Flying"] }),
          card(2, "Pacifism", { power: 0, toughness: 0, attached_to: 1 }),
        ],
      },
    });
    expect(events(before, after)).toEqual([
      "Your Grizzly Bears gets +3/+3, gains Flying, has 2 damage, taps",
      "Your Pacifism is attached to your Grizzly Bears",
    ]);
  });

  it("a declared attacker attacks rather than taps, ahead of the blocks and the damage", () => {
    const before = view({ expert: { battlefield: [card(1, "Giant", { power: 4, toughness: 4 }), card(2, "Grizzly Bears")] } });
    const after = view({
      expert: { battlefield: [card(1, "Giant", { power: 4, toughness: 4, tapped: true }), card(2, "Grizzly Bears", { tapped: true })] },
      opponent: { life: 16 },
    });
    expect(steps(before, after, { attackers: [1], blocks: { 1: [] } })).toEqual({
      attacks: ["Your Giant attacks"],
      combat: ["Your Giant unblocked"],
      rest: ["Your Grizzly Bears taps", "The opponent: 20 → 16"],
    });
  });

  it("does not report a land tapping", () => {
    expect(events(view({ expert: { battlefield: [land(1)] } }), view({ expert: { battlefield: [land(1, "Mountain", { tapped: true })] } }))).toEqual([]);
  });

  it("words a gained keyword as printed and drops Forge-internal ones", () => {
    const before = view({ expert: { battlefield: [card(1, "Saga", { power: 0, toughness: 0 })] } });
    const after = view({ expert: { battlefield: [card(1, "Saga", { power: 0, toughness: 0, keywords: ["Chapter:4:DBA", "Equip:1"] })] } });
    expect(events(before, after)).toEqual(["Your Saga gains Equip {1}"]);
  });

  it("a land or token that is not a creature goes to the graveyard or leaves without dying", () => {
    expect(events(view({ expert: { battlefield: [land(1)] } }), view({ expert: { graveyard: [land(1)] } }))).toEqual(["Your Mountain went to the graveyard"]);
    const treasure = card(2, "Treasure", { token: true, power: 0, toughness: 0 });
    expect(events(view({ expert: { battlefield: [treasure] } }), view())).toEqual(["Your Treasure left the battlefield"]);
  });

  it("a cast card that left the hand for the graveyard was resolved, not discarded; another card still is", () => {
    const [spell, other] = [card(5, "Rage", { power: 0, toughness: 0 }), card(6, "Wolf")];
    const before = view({ expert: { hand: [spell, other] } });
    const after = view({ expert: { graveyard: [spell, other] } });
    expect(steps(before, after).rest).toEqual(["You discarded Rage, Wolf"]);
    expect(steps(before, after, { cast: 5 }).rest).toEqual(["You discarded Wolf"]);
  });

  it("an effect wearing off at the end of the turn reads as ending; elsewhere a P/T drop is a change", () => {
    const [up, down] = [card(1, "Attercop", { power: 3, toughness: 3 }), card(1, "Attercop")];
    const [b, a] = [view({ opponent: { battlefield: [up] } }), view({ opponent: { battlefield: [down] } })];
    expect(steps(b, a, { ending: true }).rest).toEqual(["The opponent's Attercop's +1/+1 ends"]);
    expect(steps(b, a).rest).toEqual(["The opponent's Attercop gets -1/-1"]);
    // A counter removed is no ended effect.
    const counter = card(1, "Attercop", { power: 3, toughness: 3, counters: { P1P1: 1 } });
    expect(steps(view({ opponent: { battlefield: [counter] } }), a, { ending: true }).rest).toEqual(["The opponent's Attercop loses a +1/+1 counter"]);
  });

  it("takes a +1/+1 counter out of a P/T change only as far as it explains it", () => {
    const [b, a] = [view({ expert: { battlefield: [card(1, "Army")] } }), view({ expert: { battlefield: [card(1, "Army", { counters: { P1P1: 1 }, power: 4, toughness: 3 })] } })];
    expect(events(b, a)).toEqual(["Your Army gets a +1/+1 counter, gets +1/+0"]);
  });

  it("gives a zero P/T component the other's sign, in a change and in an effect ending", () => {
    const [up, down] = [card(1, "Attercop", { power: 3, toughness: 2 }), card(1, "Attercop")];
    const [b, a] = [view({ opponent: { battlefield: [up] } }), view({ opponent: { battlefield: [down] } })];
    expect(steps(b, a).rest).toEqual(["The opponent's Attercop gets -1/-0"]);
    expect(steps(b, a, { ending: true }).rest).toEqual(["The opponent's Attercop's +1/+0 ends"]);
    expect(steps(a, b).rest).toEqual(["The opponent's Attercop gets +1/+0"]);
  });

  it("says a creature that dropped to 0/0 died when the caller knows its name is a creature", () => {
    const [zero, land0] = [card(1, "Pair", { power: 0, toughness: 0 }), card(2, "Forest", { power: 0, toughness: 0 })];
    const [b, a] = [view({ expert: { battlefield: [zero, land0] } }), view({ expert: { graveyard: [zero, land0] } })];
    expect(steps(b, a).rest).toEqual(["Your Pair went to the graveyard", "Your Forest went to the graveyard"]);
    expect(steps(b, a, { creatures: new Set(["Pair"]) }).rest).toEqual(["Your Pair died", "Your Forest went to the graveyard"]);
  });

  it("lists discards before the tokens a discard made", () => {
    const [wolf, token] = [card(5, "Wolf"), card(9, "Goblin Army Token", { token: true })];
    const [b, a] = [view({ expert: { hand: [wolf] } }), view({ expert: { graveyard: [wolf], battlefield: [token] } })];
    expect(steps(b, a).rest).toEqual(["You discarded Wolf", "Your Goblin Army was created"]);
  });

  it("follows a card across zones", () => {
    const g = card(1, "Giant");
    const away = (zone: "hand" | "exile") => events(view({ expert: { battlefield: [g] } }), view({ expert: { [zone]: [g] } }));
    expect(away("hand")).toEqual(["Your Giant returned to hand"]);
    expect(away("exile")).toEqual(["Your Giant was exiled"]);
    const host = card(2, "Fae Adventurer");
    const held = events(
      view({ opponent: { battlefield: [card(10, "Goblin")] }, expert: { battlefield: [host] } }),
      view({ opponent: { exile: [card(10, "Goblin", { until_leaves: 2 })] }, expert: { battlefield: [host] } }),
    );
    expect(held).toEqual(["The opponent's Goblin was exiled until your Fae Adventurer leaves"]);
  });

  it("reports a destroyed non-creature, a vanished token and new permanents", () => {
    const relic = card(1, "Relic", { power: 0, toughness: 0 });
    expect(events(view({ expert: { battlefield: [relic] } }), view({ expert: { graveyard: [relic] } }))).toEqual(["Your Relic went to the graveyard"]);
    expect(events(view({ expert: { battlefield: [card(1, "Soldier", { token: true })] } }), view())).toEqual(["Your Soldier died"]);
    expect(events(view(), view({ expert: { battlefield: [card(1, "Soldier", { token: true }), card(2, "Elk")] } }))).toEqual([
      "Your Soldier was created",
      "Your Elk entered the battlefield",
    ]);
  });

  it("counts hidden draws and discards, and tags a sampled draw", () => {
    const before = view({ opponent: { hand: [hidden(1), hidden(2)], library_count: 30 } });
    const drew = view({ opponent: { hand: [hidden(1), hidden(2), hidden(3), hidden(4)], library_count: 28 } });
    expect(events(before, drew)).toEqual(["The opponent drew 2 cards"]);
    const sampled = view({ expert: { hand: [card(5, "Island", { sampled: true })], library_count: 29 } });
    expect(events(view(), sampled)).toEqual(["You drew Island (simulated)"]);
    const discarded = view({ opponent: { hand: [hidden(1)], graveyard: [card(9, "Wolf")] } });
    expect(events(before, discarded)).toEqual(["The opponent discarded Wolf"]);
    const milled = view({ expert: { graveyard: [card(8, "Wolf")], library_count: 29 } });
    expect(events(view(), milled)).toEqual(["You milled Wolf"]);
  });

  it("words life and names seatlessly for the Reveal: Life, no seat on the player's cards, hidden discards counted", () => {
    const before = view({ expert: { battlefield: [card(1, "Giant")] }, opponent: { hand: [hidden(11), hidden(12)] } });
    const after = view({ expert: { life: 18, graveyard: [card(1, "Giant")] }, opponent: { life: 17, hand: [hidden(11)], graveyard: [hidden(12)] } });
    expect(steps(before, after).rest).toEqual(["Your Giant died", "The opponent discarded 1 card", "You: 20 → 18", "The opponent: 20 → 17"]);
    expect(steps(before, after, { seatless: true }).rest).toEqual(["Giant died", "The opponent discarded 1 card", "Life: 20 → 18", "The opponent: 20 → 17"]);
  });

  it("does not call a resolved spell a mill", () => {
    expect(events(view(), view({ expert: { graveyard: [card(3, "Shock")] } }))).toEqual([]);
  });
});
