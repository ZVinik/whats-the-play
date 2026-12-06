import copy
from collections import Counter

import pytest
from test_history import DECK, OPENING, export, game
from wtp.carry import OPPONENT_LIBRARY, kept_hand, next_position, opening_position


def at(tmp_path, side: str, n: int, **columns: str):
    """A game with one turn record, `(side, n)`, from its column suffixes."""
    cols = {"eot_user_life": "20.0", "eot_oppo_life": "20.0"} | columns
    return game(tmp_path, **{f"{side}_turn_{n}_{k}": v for k, v in cols.items()})


def named(cards: list[dict]) -> list[tuple[str | None, bool]]:
    return [(c.get("name"), bool(c.get("sampled"))) for c in cards]


def test_kept_hand_on_the_play_and_on_the_draw(lk, tmp_path):
    # One mulligan; turn 1 plays a Forest and draws a Mana Elf, which stays in hand.
    play = game(
        tmp_path,
        opening_hand=OPENING,
        num_mulligans="1",
        user_turn_1_lands_played="1",
        user_turn_1_cards_drawn="13",
        user_turn_1_eot_user_cards_in_hand="1|1|10|11|13|2",
        user_turn_1_eot_user_life="20.0",
    )
    assert kept_hand(play, lk) == Counter(Forest=3, Bear=1, Hawk=1, Swamp=1)
    draw = game(
        tmp_path,
        on_play="False",
        opening_hand=OPENING,
        oppo_turn_1_eot_user_cards_in_hand=OPENING,
        oppo_turn_1_eot_user_life="20.0",
    )
    assert kept_hand(draw, lk) == Counter(Forest=3, Bear=2, Hawk=1, Swamp=1)


TURN_1 = {"user_turn_1_eot_user_life": "20.0"}


@pytest.mark.parametrize(
    "columns",
    [
        TURN_1 | {"user_turn_1_eot_user_cards_in_hand": "1|1|1|10|10|11|13"},  # an Elf from nowhere
        TURN_1 | {"user_turn_1_eot_user_cards_in_hand": OPENING, "num_mulligans": "1"},  # 7 kept
        # A recorded draw the hand doesn't hold.
        TURN_1
        | {"user_turn_1_eot_user_cards_in_hand": "1|1|1|10|10|11", "user_turn_1_cards_drawn": "2"},
        {"user_turn_2_eot_user_cards_in_hand": OPENING, "user_turn_2_eot_user_life": "20.0"},
    ],
)
def test_kept_hand_unknown_rejects(lk, tmp_path, columns):
    g = game(tmp_path, opening_hand=OPENING, **columns)
    assert kept_hand(g, lk) is None
    assert opening_position(g, lk, 1) == "mulligan_unknown"


def test_opening_library_puts_bottomed_cards_last(lk, tmp_path):
    g = game(
        tmp_path,
        opening_hand=OPENING,
        num_mulligans="1",
        opp_num_mulligans="1",
        user_turn_1_eot_user_cards_in_hand="1|1|1|10|11|2",
        user_turn_1_eot_user_life="20.0",
        **DECK,
    )
    p = opening_position(g, lk, 3)
    assert isinstance(p, dict) and p == opening_position(g, lk, 3)
    assert (p["turn"], p["active"], p["phase"]) == (1, "expert", "UNTAP")
    assert p["expert"]["life"] == p["opponent"]["life"] == 20
    hand = ["Bear", "Forest", "Forest", "Forest", "Hawk", "Swamp"]
    assert named(p["expert"]["hand"]) == [(n, False) for n in hand]
    library = p["expert"]["library"]
    assert all(c["sampled"] for c in library)
    # The bottomed Bear goes under the deck's other eleven cards.
    assert library[-1]["name"] == "Bear"
    assert Counter(c["name"] for c in library[:-1]) == Counter(Forest=6, Bear=2, Hawk=1, Swamp=2)
    o = p["opponent"]
    assert len(o["hand"]) == 6 and len(o["library"]) == OPPONENT_LIBRARY + 1
    assert all(c == {"id": c["id"], "hidden": True} for c in o["hand"] + o["library"])
    ids = [
        c["id"] for who in ("expert", "opponent") for z in ("hand", "library") for c in p[who][z]
    ]
    assert len(set(ids)) == len(ids)


def test_known_draws_move_to_the_top_in_order(lk, tmp_path):
    e = export(hand=["Forest"], library=["Forest", "Bear", "Hawk", "Bear"])
    e["expert"]["battlefield"] = [{"id": 1, "name": "Bear", "tapped": True, "damage": 1}]
    g = at(tmp_path, "user", 2, cards_drawn="10|11", eot_user_cards_in_hand="1|10|11")
    p = next_position(e, g, "user", 2, lk, 7)
    assert isinstance(p, dict)
    assert (p["turn"], p["active"], p["phase"]) == (3, "expert", "UNTAP")
    assert p["expert"]["lands_played"] == p["opponent"]["lands_played"] == 0
    # An UNTAP load skips the cleanup that would remove marked damage.
    assert p["expert"]["battlefield"] == [{"id": 1, "name": "Bear", "tapped": True}]
    library = p["expert"]["library"]
    assert named(library[:2]) == [("Bear", False), ("Hawk", False)]
    assert sorted(named(library[2:])) == [("Bear", True), ("Forest", True)]
    missing = at(tmp_path, "user", 2, cards_drawn="13", eot_user_cards_in_hand="1|13")
    assert next_position(e, missing, "user", 2, lk, 7) == "library_mismatch"


def test_unrecorded_hand_arrival_goes_on_top_still_sampled(lk, tmp_path):
    # The expert drew on the opponent's turn, which records no card: the Bear in hand at its end
    # is guessed to be the draw, and stays a guess.
    e = export(hand=["Forest"], library=["Forest", "Hawk", "Bear"])
    g = at(tmp_path, "oppo", 2, eot_user_cards_in_hand="1|10")
    p = next_position(e, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict) and named(p["expert"]["library"][:1]) == [("Bear", True)]


def test_tutored_and_unexplained_hand_cards_go_on_top_still_sampled(lk, tmp_path):
    e = export(hand=["Forest"], library=["Bear", "Hawk", "Forest", "Swamp"])
    g = at(tmp_path, "user", 2, cards_drawn="1", cards_tutored="11",
           eot_user_cards_in_hand="1|1|11|10")  # fmt: skip
    p = next_position(e, g, "user", 2, lk, 7)
    assert isinstance(p, dict)
    assert named(p["expert"]["library"]) == [
        ("Forest", False), ("Hawk", True), ("Bear", True), ("Swamp", True),
    ]  # fmt: skip


def test_recruit_draw_then_discard_goes_on_top(lk, tmp_path):
    e = export(hand=["Forest"], library=["Bear", "Forest", "Hawk"])
    g = at(tmp_path, "oppo", 2, cards_discarded="11", eot_user_cards_in_hand="1")
    p = next_position(e, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict) and named(p["expert"]["library"][:1]) == [("Hawk", True)]


def test_opponent_reveals_replace_hidden_hand_then_library(lk, tmp_path):
    e = export(ohand=2, olibrary=3)
    g = at(tmp_path, "oppo", 2, lands_played="2", creatures_cast="10|10")
    p = next_position(e, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict)
    o = p["opponent"]
    assert o["hand"] == [{"id": 100, "name": "Swamp"}, {"id": 101, "name": "Bear"}]
    assert o["library"] == [{"id": 102, "name": "Bear"}, {"id": 103, "hidden": True},
                            {"id": 104, "hidden": True}]  # fmt: skip
    assert next_position(export(ohand=0, olibrary=2), g, "oppo", 2, lk, 7) == "reveal_mismatch"


def test_opponent_fetched_land_is_revealed_from_the_library(lk, tmp_path):
    e = export(ohand=1, olibrary=3)
    e["opponent"]["battlefield"] = [{"id": 1, "name": "Swamp"}]
    # A Swamp played, a Forest searched for, and a Treasure token, which no library holds.
    g = at(tmp_path, "oppo", 2, lands_played="2", eot_oppo_lands_in_play="2|2|1",
           eot_oppo_non_creatures_in_play="20")  # fmt: skip
    p = next_position(e, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict)
    o = p["opponent"]
    assert o["hand"] == [{"id": 100, "name": "Swamp"}]
    # From the bottom: the draw step takes the top, and the search still finds the card.
    assert o["library"] == [{"id": 101, "hidden": True}, {"id": 102, "hidden": True},
                            {"id": 103, "name": "Forest"}]  # fmt: skip


def test_opponent_discard_on_the_experts_turn_is_revealed(lk, tmp_path):
    # The expert discards their own Forest; the Bear can only be the opponent's.
    e = export(hand=["Forest"], ohand=3)
    g = at(tmp_path, "user", 2, cards_discarded="1|10", oppo_instants_sorceries_cast="15")
    p = next_position(e, g, "user", 2, lk, 7)
    assert isinstance(p, dict)
    assert named(p["opponent"]["hand"]) == [("Tapper", False), ("Bear", False), (None, False)]


def test_opponent_flashback_from_graveyard_reveals_nothing(lk, tmp_path):
    e = export(ohand=2)
    e["opponent"]["graveyard"] = [{"id": 1, "name": "Echo Bolt"}]
    e["opponent"]["exile"] = [{"id": 2, "name": "Hero", "on_adventure": True}]
    g = at(tmp_path, "oppo", 2, creatures_cast="47", oppo_instants_sorceries_cast="22")
    p = next_position(e, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict) and named(p["opponent"]["hand"]) == [(None, False)] * 2
    # Only one copy is known: a second cast came from their hand.
    twice = at(tmp_path, "oppo", 2, oppo_instants_sorceries_cast="22|22")
    p = next_position(e, twice, "oppo", 2, lk, 7)
    assert isinstance(p, dict) and named(p["opponent"]["hand"]) == [("Echo Bolt", False),
                                                                    (None, False)]  # fmt: skip


def test_sampled_card_in_graveyard_becomes_hidden(lk, tmp_path):
    e = export()
    e["expert"]["graveyard"] = [
        {"id": 1, "name": "Bear", "sampled": True},
        {"id": 2, "name": "Hawk"},
    ]
    e["expert"]["exile"] = [{"id": 3, "name": "Forest", "sampled": True, "extra": "|ExiledWith:9"}]
    p = next_position(e, at(tmp_path, "oppo", 2), "oppo", 2, lk, 7)
    assert isinstance(p, dict)
    assert p["expert"]["graveyard"] == [{"id": 1, "hidden": True}, {"id": 2, "name": "Hawk"}]
    assert p["expert"]["exile"] == [{"id": 3, "extra": "|ExiledWith:9", "hidden": True}]


def test_hidden_exile_card_with_until_leaves_rejects(lk, tmp_path):
    # Hidden, it would reload as a placeholder, which the host's leaving would put onto the
    # battlefield in its place.
    e = export()
    e["expert"]["exile"] = [{"id": 3, "name": "Bear", "sampled": True, "until_leaves": True,
                             "extra": "|ExiledWith:9"}]  # fmt: skip
    assert next_position(e, at(tmp_path, "oppo", 2), "oppo", 2, lk, 7) == "hidden_until_leaves"
    e["expert"]["exile"][0].pop("sampled")
    p = next_position(e, at(tmp_path, "oppo", 2), "oppo", 2, lk, 7)
    assert isinstance(p, dict) and p["expert"]["exile"][0]["until_leaves"] is True


def test_unknown_library_is_redrawn_from_the_seed(lk, tmp_path):
    a = export(library=["Bear", "Hawk", "Forest", "Swamp", "Forest"])
    a["expert"]["library"].insert(0, {"id": 1, "name": "Hawk"})  # a known top card stays first
    b = copy.deepcopy(a)
    b["expert"]["library"][1:] = b["expert"]["library"][:0:-1]
    assert a != b
    g = at(tmp_path, "oppo", 2)
    p = next_position(a, g, "oppo", 2, lk, 7)
    assert p == next_position(b, g, "oppo", 2, lk, 7)
    assert isinstance(p, dict) and p["expert"]["library"][0] == {"id": 1, "name": "Hawk"}


def test_proven_hand_card_loses_sampled(lk, tmp_path):
    # The Bear and the Hawk reached hand and battlefield unrecorded, so they were sampled; the
    # end-of-turn check compared both zones by name, which proves them.
    e = export(hand=["Forest"])
    e["expert"]["hand"].append({"id": 1, "name": "Bear", "sampled": True})
    e["expert"]["battlefield"] = [{"id": 2, "name": "Hawk", "sampled": True}]
    p = next_position(e, at(tmp_path, "user", 2, cards_discarded="10"), "user", 2, lk, 7)
    assert isinstance(p, dict)
    assert {"id": 1, "name": "Bear"} in p["expert"]["hand"]
    assert p["expert"]["battlefield"] == [{"id": 2, "name": "Hawk"}]
    # Discarded on that turn, it stays named in the graveyard.
    p["expert"]["graveyard"] = [p["expert"]["hand"].pop()]
    q = next_position(p, at(tmp_path, "oppo", 2), "oppo", 2, lk, 7)
    assert isinstance(q, dict) and q["expert"]["graveyard"] == [{"id": 1, "name": "Bear"}]
