import json
from collections import Counter
from dataclasses import fields

import pytest
from conftest import qualifying_row, write_replay
from wtp.filters import opponent_creature_tapped
from wtp.position import (
    _CARD_FIELDS,
    build_position,
    card_identity,
    library_contents,
    observed_exceeds_recorded,
    position_gap,
    position_gaps,
    rebuilt_gaps,
)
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


def names(cards: list[dict]) -> list[str]:
    return [c["name"] for c in cards]


def test_library_is_deck_minus_seen_cards(lk, tmp_path):
    # Hawk was drawn on turn 2 and is gone (recorded); the third Forest only shows on the
    # battlefield (observed).
    g = game(tmp_path, user_turn_2_cards_drawn="11")
    assert library_contents(g, 3, lk) == Counter(DECK) - Counter(Forest=3, Bear=1, Hawk=1)


def test_library_mismatch_when_a_card_is_seen_twice_too_often(lk, tmp_path):
    g = game(tmp_path, {**DECK, "Bear": 1}, oppo_turn_3_eot_user_creatures_in_play="10")
    assert library_contents(g, 3, lk) is None
    assert position_gap(g, 3, lk) == "library_mismatch"


def test_known_top_is_this_turns_later_draws_in_order(lk, tmp_path):
    g = game(tmp_path, user_turn_3_cards_drawn="11|15|10")
    p = build_position(g, 3, lk, seed=1)
    assert sorted(names(p["expert"]["hand"])) == ["Bear", "Forest", "Hawk"]
    assert names(p["expert"]["library"])[:2] == ["Tapper", "Bear"]
    left = Counter(DECK) - Counter(Forest=3, Bear=1, Hawk=1)
    assert Counter(names(p["expert"]["library"])) == left


def test_same_seed_same_position(lk, tmp_path):
    g = game(tmp_path)
    assert json.dumps(build_position(g, 3, lk, 1)) == json.dumps(build_position(g, 3, lk, 1))


def test_other_seed_other_order(lk, tmp_path):
    g = game(tmp_path, user_turn_3_cards_drawn="11|15")
    a, b = build_position(g, 3, lk, 1), build_position(g, 3, lk, 2)
    assert names(a["expert"]["library"]) != names(b["expert"]["library"])
    assert names(a["expert"]["library"])[0] == names(b["expert"]["library"])[0] == "Tapper"
    assert sorted(names(a["expert"]["library"])) == sorted(names(b["expert"]["library"]))


def test_creature_tapped_states_carry_over(lk, tmp_path):
    g = game(tmp_path, oppo_turn_3_eot_user_creatures_in_play="11")
    p = build_position(g, 3, lk, 1)
    hawk = next(c for c in p["expert"]["battlefield"] if c["name"] == "Hawk")
    assert hawk["tapped"] is False and hawk["sick"] is False
    bear = next(c for c in p["opponent"]["battlefield"] if c["name"] == "Bear")
    assert opponent_creature_tapped(g, 3, lk) == ((10, True),)
    assert bear["tapped"] is True


def test_opponent_lands_are_tapped(lk, tmp_path):
    p = build_position(game(tmp_path), 3, lk, 1)
    expert_lands = [c for c in p["expert"]["battlefield"] if c["name"] == "Forest"]
    assert len(expert_lands) == 2 and not any(c["tapped"] for c in expert_lands)
    oppo_lands = [c for c in p["opponent"]["battlefield"] if c["name"] == "Swamp"]
    assert len(oppo_lands) == 3 and all(c["tapped"] for c in oppo_lands)


def test_position_shape(lk, tmp_path):
    p = build_position(game(tmp_path), 3, lk, 1)
    assert p["turn"] == 6  # the expert's third turn, on the draw
    assert p["expert"]["life"] == 20 and p["expert"]["lands_played"] == 0
    assert p["opponent"] == {
        "life": 20,
        "hand_count": 4,
        "library_count": 20,
        "battlefield": p["opponent"]["battlefield"],
    }
    e = p["expert"]
    ordered = e["hand"] + e["battlefield"] + e["exile"] + e["library"]
    ordered += p["opponent"]["battlefield"]
    assert [c["id"] for c in ordered] == list(range(1, len(ordered) + 1))


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        ({"deck_Day Wolf": "1"}, "layout:transform"),
        ({"num_mulligans": "1"}, "mulligan"),
        ({"deck_Bear": "0"}, "library_mismatch"),
        ({"user_turn_3_cards_drawn": "1|46"}, "library_mismatch"),  # top card not in the deck
        (
            {"oppo_turn_3_eot_user_cards_in_hand": "1|10|52", "deck_Grave Digger": "1"},
            "hidden_zone",
        ),
        ({"oppo_turn_3_oppo_instants_sorceries_cast": "53"}, "hidden_zone"),  # milled earlier
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "10|54"}, "exile_unknown"),
        ({"oppo_turn_3_oppo_instants_sorceries_cast": "55"}, "counters"),
        ({"oppo_turn_3_oppo_instants_sorceries_cast": "29"}, "lingering_effect"),
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "10|56"}, "upkeep_trigger"),
        # Ability IDs share a number space with cards; this one isn't Night Wolf.
        ({"user_turn_2_user_abilities": "49", "oppo_turn_3_oppo_abilities": "49"}, None),
        ({}, None),
    ],
)
def test_gap_reasons(lk, tmp_path, overrides, reason):
    assert position_gap(game(tmp_path, **overrides), 3, lk) == reason


def test_turn_without_a_start_board_has_its_own_reason(lk, tmp_path):
    assert position_gap(game(tmp_path), 9, lk) == "no_start_board"


def in_hand(card: str, arena_id: int, **overrides: str) -> dict:
    """Overrides that put one copy of `card` in the expert's hand as turn 3 begins."""
    return {
        f"deck_{card}": "1",
        "oppo_turn_3_eot_user_cards_in_hand": f"1|10|{arena_id}",
    } | overrides


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        # A card's own graveyard text can't matter while it is in hand.
        (in_hand("Plunder", 57), None),
        (in_hand("Rescue Aura", 58), None),
        # Putting a card into a library reads nothing hidden.
        (in_hand("Partings", 59), None),
        # Casting a Saga triggers only chapter I.
        (in_hand("Late Saga", 61), None),
        (in_hand("Hand Saga", 60), "hidden_zone"),
        (in_hand("Inside Peek", 62), "hidden_zone"),
        (in_hand("Peek", 63), "hidden_zone"),
        (in_hand("Threshold Bird", 64), "hidden_zone"),
        (in_hand("Mill Spell", 53), "hidden_zone"),
        # "This spell" before "graveyard" isn't the card acting on itself there: these read the
        # graveyard from hand.
        (in_hand("Terror", 65), "hidden_zone"),
        (in_hand("Marauder", 66), "hidden_zone"),
        (in_hand("Cast Digger", 67), "hidden_zone"),
        # Inflected verbs: a player other than the reader reveals, exiles or looks.
        (in_hand("Parley", 68), "hidden_zone"),
        (in_hand("Kanzashi", 69), "hidden_zone"),
        (in_hand("Cylix", 70), "hidden_zone"),
        (in_hand("Subcontract", 71), "hidden_zone"),
        # Keywords whose only graveyard wording is reminder text: forage and collect evidence
        # spend the graveyard from hand; harmonize, like flashback, only matters once there.
        (in_hand("Forager", 72), "hidden_zone"),
        (in_hand("Inspector", 73), "hidden_zone"),
        (in_hand("Rhythm", 75), None),
        # Usable from outside the hand: a card on an adventure and the known top of the library.
        ({"deck_Snoop": "1", "user_turn_2_user_instants_sorceries_cast": "77"}, "hidden_zone"),
        ({"deck_Peek": "1", "user_turn_3_cards_drawn": "11|63"}, "hidden_zone"),
    ],
)
def test_hidden_zone_reads_only_hidden_cards(lk, tmp_path, overrides, reason):
    assert position_gap(game(tmp_path, **overrides), 3, lk) == reason


@pytest.mark.parametrize(
    "overrides",
    [
        {"deck_Echo Bolt": "1", "user_turn_2_user_instants_sorceries_cast": "22"},
        {"deck_Plunder": "1", "user_turn_2_user_instants_sorceries_cast": "57"},
        {"deck_Echo Bolt": "1", "opening_hand": "1|10|22", "user_turn_2_cards_discarded": "22"},
        {"deck_Rhythm": "1", "user_turn_2_user_instants_sorceries_cast": "75"},
    ],
)
def test_graveyard_card_that_uses_the_graveyard_rejects(lk, tmp_path, overrides):
    assert position_gap(game(tmp_path, **overrides), 3, lk) == "hidden_zone"


def test_craft_reads_the_graveyard(lk, tmp_path):
    # Craft cards transform, so the layout rejects them first; the hidden zone must too, so the
    # turn stays out when transform is verified.
    g = game(tmp_path, **in_hand("Stonetree", 74))
    assert position_gaps(g, 3, lk) == ("layout:transform", "hidden_zone")


def test_fetched_land_counts_as_out_of_library(lk, tmp_path):
    g = game(tmp_path, oppo_turn_3_eot_user_lands_in_play="1|1|1")
    assert library_contents(g, 3, lk) == Counter(DECK) - Counter(Forest=4, Bear=1)
    assert observed_exceeds_recorded(g, 3, lk)
    drawn = game(tmp_path, opening_hand="1|1|1|10")
    assert not observed_exceeds_recorded(drawn, 3, lk)


def test_card_identity_resolves_every_face(lk):
    assert card_identity("Day Wolf", lk) == "Day Wolf // Night Wolf"
    assert card_identity("Night Wolf", lk) == "Day Wolf // Night Wolf"
    assert card_identity("Hero", lk) == card_identity("Quest", lk) == "Hero // Quest"
    assert card_identity("Ice", lk) == "Fire // Ice"
    assert card_identity("Goblin Token", lk) == "Goblin Token"


def test_unverified_layout_rejects_by_name(lk, tmp_path):
    assert position_gap(game(tmp_path, {**DECK, "Spell Side": 1}), 3, lk) == "layout:modal_dfc"


def test_unverified_layout_seen_only_in_turn_records_rejects(lk, tmp_path):
    # The opponent's cards are in no decklist; the turn records are the only place they show.
    g = game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="10|49")
    assert position_gap(g, 3, lk) == "layout:transform"


ADVENTURE = {**DECK, "Hero": 1}
TURN_1 = {"user_turn_1_eot_user_life": "20.0", "user_turn_1_eot_oppo_life": "20.0"}


def test_adventure_cast_earlier_waits_in_exile(lk, tmp_path):
    g = game(tmp_path, ADVENTURE, user_turn_2_user_instants_sorceries_cast="18")
    assert position_gap(g, 3, lk) is None
    p = build_position(g, 3, lk, 1)
    assert p["expert"]["exile"] == [{"id": 5, "name": "Hero", "on_adventure": True}]
    assert "Hero" not in names(p["expert"]["library"])


def test_adventure_later_cast_as_creature_leaves_exile(lk, tmp_path):
    # Quest on turn 1, then Hero from exile on turn 2, still on the battlefield: one card, seen
    # once out of the library, so a one-copy deck still fits.
    g = game(
        tmp_path,
        ADVENTURE,
        **TURN_1,
        user_turn_1_user_instants_sorceries_cast="18",
        user_turn_2_creatures_cast="47",
        oppo_turn_3_eot_user_creatures_in_play="47",
    )
    assert position_gap(g, 3, lk) is None
    p = build_position(g, 3, lk, 1)
    assert p["expert"]["exile"] == []
    assert "Hero" in names(p["expert"]["battlefield"])


@pytest.mark.parametrize(
    ("deck", "overrides", "reason"),
    [
        # Hero in hand or drawn while the other is on an adventure: either could be the one cast.
        (2, {"oppo_turn_2_eot_user_cards_in_hand": "47"}, "exile_unknown"),
        (2, {"user_turn_2_cards_drawn": "47"}, "exile_unknown"),
        # The only Hero in hand goes on an adventure and comes back in the same turn.
        (
            1,
            {
                "user_turn_1_user_instants_sorceries_cast": "",
                "oppo_turn_2_eot_user_cards_in_hand": "47",
                "user_turn_2_user_instants_sorceries_cast": "18",
            },
            None,
        ),
    ],
)
def test_creature_cast_beside_an_adventure_is_ambiguous(lk, tmp_path, deck, overrides, reason):
    g = game(
        tmp_path,
        {**DECK, "Hero": deck},
        **{
            **TURN_1,
            "user_turn_1_user_instants_sorceries_cast": "18",
            "user_turn_2_creatures_cast": "47",
            "oppo_turn_3_eot_user_creatures_in_play": "47",
            **overrides,
        },
    )
    assert position_gap(g, 3, lk) == reason


def test_back_face_permanent_loads_on_its_back_face(lk, tmp_path):
    g = game(tmp_path, {**DECK, "Day Wolf": 1}, oppo_turn_3_eot_user_creatures_in_play="49")
    wolf = build_position(g, 3, lk, 1)["expert"]["battlefield"][-1]
    assert wolf == {"id": wolf["id"], "name": "Day Wolf", "tapped": False, "sick": False,
                    "back_face": True}  # fmt: skip


def test_adventure_creature_is_not_a_back_face(lk, tmp_path):
    # Adventure, the only verified layout, has no back face: its second face is a spell, never a
    # permanent. The creature is its front face, though its card has two.
    g = game(tmp_path, ADVENTURE, oppo_turn_3_eot_user_creatures_in_play="47")
    hero = build_position(g, 3, lk, 1)["expert"]["battlefield"][-1]
    assert hero == {"id": hero["id"], "name": "Hero", "tapped": False, "sick": False}


@pytest.mark.parametrize(
    ("overrides", "match"),
    [
        ({"oppo_turn_3_eot_user_non_creatures_in_play": "44", "deck_Orrery": "1"}, "noncreature"),
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "10|20"}, "tokens"),
    ],
)
def test_unsupported_permanents_raise(lk, tmp_path, overrides, match):
    with pytest.raises(ValueError, match=match):
        build_position(game(tmp_path, **overrides), 3, lk, 1)


def test_layout_scan_reads_every_card_field():
    ids = {f.name for f in fields(TurnSummary) if f.type is not float}
    assert set(_CARD_FIELDS) == ids - {"user_abilities", "oppo_abilities"}


def test_every_gap_is_listed_in_order(lk, tmp_path):
    g = game(tmp_path, num_mulligans="1", **in_hand("Grave Digger", 52))
    assert position_gaps(g, 3, lk) == ("mulligan", "hidden_zone")
    assert position_gap(g, 3, lk) == "mulligan"
    assert position_gaps(game(tmp_path), 3, lk) == ()
    assert position_gaps(game(tmp_path), 9, lk) == ("no_start_board",)


def test_observed_exceeds_recorded_is_none_without_a_start_board(lk, tmp_path):
    assert observed_exceeds_recorded(game(tmp_path), 9, lk) is None


def rebuilt(hand=(), graveyard=(), oppo_graveyard=(), oppo_battlefield=()) -> dict:
    """A rebuilt start position: names are cards, None is a hidden card."""
    ids = iter(range(1, 100))

    def cards(names) -> list[dict]:
        return [
            {"id": next(ids), "hidden": True} if m is None else {"id": next(ids), "name": m}
            for m in names
        ]

    def player(hand, graveyard, battlefield) -> dict:
        return {"life": 20, "hand": cards(hand), "battlefield": cards(battlefield),
                "graveyard": cards(graveyard), "exile": [], "library": []}  # fmt: skip

    return {
        "expert": player(hand, graveyard, ("Forest",)),
        "opponent": player((None,), oppo_graveyard, oppo_battlefield),
    }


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
        ({"deck_Day Wolf": "1"}, rebuilt(), ("layout:transform",)),
        ({}, rebuilt(), ()),
    ],
)
def test_rebuilt_gaps(lk, tmp_path, overrides, position, gaps):
    assert rebuilt_gaps(game(tmp_path, **overrides), 3, position, lk) == gaps
