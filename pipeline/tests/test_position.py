from dataclasses import fields

import pytest
from conftest import qualifying_row, write_replay
from wtp.position import _CARD_FIELDS, card_identity, rebuilt_gaps
from wtp.replay import Game, TurnSummary, iter_games

# qualifying_row's expert turn 3 (on the draw) starts with Forest and Bear in hand and two Forests
# on the battlefield, against a tapped Bear and three Swamps.
DECK = {"Forest": 16, "Bear": 4, "Hawk": 3, "Tapper": 2, "Pinger": 2, "Mana Elf": 2, "Sac Imp": 2}


def game(tmp_path, deck: dict[str, int] = DECK, **overrides: str) -> Game:
    cols = {f"deck_{name}": str(k) for name, k in deck.items()}
    (g,) = iter_games(
        write_replay(tmp_path / "g.csv.gz", [qualifying_row(**{**cols, **overrides})])
    )
    return g


def test_card_identity_resolves_every_face(lk):
    assert card_identity("Day Wolf", lk) == "Day Wolf // Night Wolf"
    assert card_identity("Night Wolf", lk) == "Day Wolf // Night Wolf"
    assert card_identity("Hero", lk) == card_identity("Quest", lk) == "Hero // Quest"
    assert card_identity("Ice", lk) == "Fire // Ice"
    assert card_identity("Goblin Token", lk) == "Goblin Token"


def test_layout_scan_reads_every_card_field():
    ids = {f.name for f in fields(TurnSummary) if f.type is not float}
    assert set(_CARD_FIELDS) == ids - {"user_abilities", "oppo_abilities"}


def rebuilt(
    hand=(),
    graveyard=(),
    oppo_graveyard=(),
    oppo_battlefield=(),
    battlefield=("Forest",),
    oppo_sick=False,
) -> dict:
    """A rebuilt start position: names are cards, None is a hidden card. `oppo_sick` makes the
    opponent's battlefield summoning sick."""
    ids = iter(range(1, 100))

    def cards(names) -> list[dict]:
        return [
            {"id": next(ids), "hidden": True} if m is None else {"id": next(ids), "name": m}
            for m in names
        ]

    def player(hand, graveyard, battlefield) -> dict:
        return {"life": 20, "hand": cards(hand), "battlefield": cards(battlefield),
                "graveyard": cards(graveyard), "exile": [], "library": []}  # fmt: skip

    opponent = player((None,), oppo_graveyard, oppo_battlefield)
    for c in opponent["battlefield"]:
        c["sick"] = oppo_sick
    return {"expert": player(hand, graveyard, battlefield), "opponent": opponent}


@pytest.mark.parametrize(
    ("overrides", "position", "gaps"),
    [
        ({}, rebuilt(hand=("Grave Digger",), graveyard=(None,)), ("hidden_zone",)),
        ({}, rebuilt(hand=("Grave Digger",), oppo_graveyard=(None,)), ("hidden_zone",)),
        ({}, rebuilt(hand=("Grave Digger",), graveyard=("Bear",)), ()),
        # Milled cards are in the rebuilt graveyard, so milling reads nothing unseen.
        ({}, rebuilt(hand=("Mill Spell",)), ()),
        # The hidden card may be the flashback card the position shows nowhere else.
        ({"deck_Echo Bolt": "1"}, rebuilt(graveyard=(None,)), ("hidden_zone",)),
        ({"deck_Echo Bolt": "1"}, rebuilt(hand=("Echo Bolt",), graveyard=(None,)), ()),
        ({}, rebuilt(hand=("Peek",)), ("hidden_zone",)),
        ({"deck_Peek": "1", "user_turn_3_cards_drawn": "11|63"}, rebuilt(), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Looter Imp",)), ("hidden_zone",)),
        # The opponent's discard reads their placeholder hand, the expert's discard a known one.
        ({}, rebuilt(oppo_battlefield=("Rant Goblin",)), ()),
        # Forge's AI or the history's enumeration picks the target, and the end check catches
        # a wrong one.
        ({}, rebuilt(oppo_battlefield=("Spite Imp",)), ()),
        # A sick creature can't pay {T}; its other abilities still count.
        ({}, rebuilt(oppo_battlefield=("Loot Dwarf",), oppo_sick=True), ()),
        ({}, rebuilt(oppo_battlefield=("Loot Dwarf",)), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Rage Dwarf",), oppo_sick=True), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Loot Lord",), oppo_sick=True), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Grim Tithe",)), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Choice Imp",)), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Wheel Imp",)), ("hidden_zone",)),
        ({}, rebuilt(oppo_battlefield=("Wheel Twin",)), ("hidden_zone",)),
        # An unknown wording fails closed, even where the expert would pay.
        ({}, rebuilt(oppo_battlefield=("Ward Wall",)), ("hidden_zone",)),
        # The expert's own looter discards from a hand the position knows.
        ({}, rebuilt(hand=("Looter Imp",)), ()),
        # Only how many cards, not which: a hidden card counts as well as any.
        ({}, rebuilt(hand=("Threshold Bird",), graveyard=(None,)), ()),
        ({}, rebuilt(hand=("Grave Counter",), graveyard=(None,)), ("hidden_zone",)),
        ({}, rebuilt(hand=("Value Bird",), graveyard=(None,)), ("hidden_zone",)),
        # A flashback card in either graveyard is usable; the opponent's on the expert's turn.
        ({}, rebuilt(graveyard=("Grave Echo", None)), ("hidden_zone",)),
        ({}, rebuilt(oppo_graveyard=("Grave Echo", None)), ("hidden_zone",)),
        ({}, rebuilt(graveyard=("Grave Echo", "Bear")), ()),
        # A graveyard card that can't leave it reads nothing.
        ({}, rebuilt(graveyard=("Grave Digger", None)), ()),
        # This turn's recorded draw is known, so it can't be the hidden graveyard card.
        (
            {"deck_Echo Bolt": "1", "user_turn_3_cards_drawn": "11|22"},
            rebuilt(graveyard=(None,)),
            (),
        ),
        # A rebuilt position starts at UNTAP, so a Saga in play can reach any chapter this turn:
        # Late Saga's chapter I is harmless, but its chapter II reveals the opponent's hand.
        ({}, rebuilt(battlefield=("Forest", "Late Saga")), ("hidden_zone",)),
        ({"deck_Day Wolf": "1"}, rebuilt(), ("layout:transform",)),
        ({"deck_Spell Side": "1"}, rebuilt(), ("layout:modal_dfc",)),
        # The opponent's cards are in no decklist; the turn records are the only place they show.
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "10|49"}, rebuilt(), ("layout:transform",)),
        # Ability IDs share a number space with cards; this one isn't Night Wolf.
        ({"user_turn_2_user_abilities": "49", "oppo_turn_3_oppo_abilities": "49"}, rebuilt(), ()),
        # Craft cards transform, so the layout rejects them first; the hidden zone must too, so the
        # turn stays out when transform is verified.
        (
            {"deck_Stonetree": "1"},
            rebuilt(hand=("Stonetree",), graveyard=(None,)),
            ("layout:transform", "hidden_zone"),
        ),
        ({}, rebuilt(), ()),
    ],
)
def test_rebuilt_gaps(lk, tmp_path, overrides, position, gaps):
    assert rebuilt_gaps(game(tmp_path, **overrides), 3, position, lk) == gaps


@pytest.mark.parametrize(
    ("position", "gaps"),
    [
        # A pick gives no known graveyard count, whether it left the card in the library or put
        # it in the graveyard, so even a count of either player's graveyard reads the pick.
        (rebuilt(oppo_battlefield=("Threshold Bird",), graveyard=(None,)), ("hidden_zone",)),
        (rebuilt(oppo_battlefield=("Threshold Bird",)), ("hidden_zone",)),
        (rebuilt(hand=("Grave Digger",)), ("hidden_zone",)),
        # A draw beyond the recorded ones takes the library top the pick decided.
        (rebuilt(hand=("Owl",)), ("hidden_zone",)),
        (rebuilt(hand=("Mill Spell",)), ("hidden_zone",)),
        # Keywords whose reminder text, dropped before the read, is what draws or takes the top.
        (rebuilt(hand=("Manifester",)), ("hidden_zone",)),
        (rebuilt(hand=("Cycler",)), ("hidden_zone",)),
        (rebuilt(hand=("Bear",), graveyard=(None,)), ()),
    ],
)
def test_a_picked_rebuild_hides_what_the_pick_decided(lk, tmp_path, position, gaps):
    assert rebuilt_gaps(game(tmp_path), 3, position, lk, picked=True) == gaps
    # Unpicked, the replayed graveyard and the sampled library are the rebuild's to show.
    assert rebuilt_gaps(game(tmp_path), 3, position, lk) == ()


def test_a_picked_rebuild_may_have_put_the_flashback_card_in_the_graveyard(lk, tmp_path):
    # The pick may have put the missing Echo Bolt into a graveyard the position shows no hidden
    # card in, so a picked rebuild reads it where an unpicked one, whose graveyard is real, doesn't.
    extra: dict[str, str] = {"deck_Echo Bolt": "1"}
    g = game(tmp_path, DECK, **extra)
    assert rebuilt_gaps(g, 3, rebuilt(), lk, picked=True) == ("hidden_zone",)
    assert rebuilt_gaps(g, 3, rebuilt(), lk) == ()


def test_prepare_layout_is_verified(lk, tmp_path):
    g = game(tmp_path, {**DECK, "Tst Prepper": 1}, user_turn_3_user_instants_sorceries_cast="97")
    assert rebuilt_gaps(g, 3, rebuilt(hand=("Tst Prepper",)), lk) == ()


@pytest.mark.parametrize(
    ("card", "gaps"),
    [
        # A card's own graveyard text can't matter while it is in hand.
        ("Plunder", ()),
        ("Rescue Aura", ()),
        # Putting a card into a library reads nothing hidden.
        ("Partings", ()),
        # A Saga's later chapters count even from hand: the gaps don't ask where a card is.
        ("Late Saga", ("hidden_zone",)),
        ("Hand Saga", ("hidden_zone",)),
        ("Inside Peek", ("hidden_zone",)),
        # "This spell" before "graveyard" isn't the card acting on itself there: these read the
        # graveyard from hand.
        ("Terror", ("hidden_zone",)),
        ("Marauder", ("hidden_zone",)),
        ("Cast Digger", ("hidden_zone",)),
        # Inflected verbs: a player other than the reader reveals, exiles or looks.
        ("Parley", ("hidden_zone",)),
        ("Kanzashi", ("hidden_zone",)),
        ("Cylix", ("hidden_zone",)),
        ("Subcontract", ("hidden_zone",)),
        # Keywords whose only graveyard wording is reminder text: forage and collect evidence
        # spend the graveyard from hand; harmonize, like flashback, only matters once there.
        ("Forager", ("hidden_zone",)),
        ("Inspector", ("hidden_zone",)),
        ("Rhythm", ()),
    ],
)
def test_rebuilt_hidden_zone_reads_only_hidden_cards(lk, tmp_path, card, gaps):
    position = rebuilt(hand=(card,), graveyard=(None,))
    assert rebuilt_gaps(game(tmp_path), 3, position, lk) == gaps
