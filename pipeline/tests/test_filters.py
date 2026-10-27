from dataclasses import replace

import pytest
from conftest import META_DEFAULTS, tapped_out_game
from wtp.filters import (
    Check,
    _unlogged,
    decision_count,
    is_expert,
    opponent_creature_tapped,
    opponent_provably_tapped_out,
    rebuild_notes,
    user_creature_tapped,
)
from wtp.replay import GameMeta, TurnSummary


@pytest.mark.parametrize(
    "rank,wr,ng,expected",
    [
        ("mythic", 0.60, 100, True),
        ("diamond", 0.70, 500, True),
        ("platinum", 0.80, 1000, False),
        ("diamond", 0.58, 100, False),
        ("diamond", 0.60, 50, False),
        ("mythic", None, 100, False),
    ],
)
def test_is_expert(rank, wr, ng, expected):
    meta = GameMeta(
        **{
            **META_DEFAULTS,
            "on_play": True,
            "rank": rank,
            "win_rate_bucket": wr,
            "n_games_bucket": ng,
        }
    )
    assert is_expert(meta) is expected


def test_tapped_out_ok(lk, tmp_path):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path), 3, lk) == Check(True, "ok")


@pytest.mark.parametrize(
    "overrides,reason",
    [
        ({"oppo_turn_3_oppo_mana_spent": "2.0"}, "mana_unspent"),
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "20"}, "nonland_mana_source"),
        (
            {  # an Elf that was already there, so not summoning sick
                "user_turn_2_eot_oppo_creatures_in_play": "13",
                "oppo_turn_3_eot_oppo_creatures_in_play": "13",
            },
            "nonland_mana_source",
        ),
        (  # a land that may have entered untapped must be shown spent like any other
            {
                "oppo_turn_3_lands_played": "4",
                "oppo_turn_3_eot_oppo_lands_in_play": "2|2|4",
                "oppo_turn_3_oppo_mana_spent": "2.0",
            },
            "mana_unspent",
        ),
        ({"user_turn_3_oppo_mana_spent": "1.0"}, "spent_during_turn"),
        ({"user_turn_3_oppo_instants_sorceries_cast": "10"}, "acted_during_turn"),
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "12"}, "free_ability"),
        (
            {"oppo_turn_3_eot_oppo_lands_in_play": "", "oppo_turn_3_oppo_mana_spent": "0.0"},
            "no_lands",
        ),
    ],
)
def test_tapped_out_rejections(lk, tmp_path, overrides, reason):
    g = tapped_out_game(tmp_path, **overrides)
    assert opponent_provably_tapped_out(g, 3, lk) == Check(False, reason)


def test_entered_tapped_land_not_counted(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_lands_played="3",
        oppo_turn_3_eot_oppo_lands_in_play="2|2|3",
        oppo_turn_3_oppo_mana_spent="2.0",
    )
    assert opponent_provably_tapped_out(g, 3, lk).ok


TREASURE_MAKER = {  # cast on opponent turn 3; its Treasure was made and spent the same turn
    "oppo_turn_3_creatures_cast": "19",
    "oppo_turn_3_oppo_abilities": "302",
    "oppo_turn_3_eot_oppo_creatures_in_play": "10|19",
}

TWO_MAKERS = {
    "oppo_turn_3_creatures_cast": "19|19",
    "oppo_turn_3_oppo_abilities": "302|302",
    "oppo_turn_3_eot_oppo_creatures_in_play": "10|19|19",
}


@pytest.mark.parametrize(
    "oracle",
    [
        "When Treasure Maker enters, create a Treasure token.",
        "When Treasure enters, create a Treasure token.",  # a legend's short name
        "When this creature enters, create a Treasure token. (It's an artifact with \"{T}, "
        'Sacrifice this token: Add one mana of any color.")',
    ],
)
def test_unlogged_skips_cards_whose_treasure_was_logged(oracle):
    assert _unlogged([oracle], ["When CARDNAME enters, create a Treasure token."]) == []


def test_unlogged_keeps_a_different_clause():
    oracle = "When this creature enters, create two Treasure tokens."
    assert _unlogged([oracle], ["When CARDNAME enters, create a Treasure token."]) == [oracle]


def test_clause_starts_at_the_word_create():
    oracle = "If a creature was created this turn, create a Treasure token."
    assert _unlogged([oracle], ["If CARDNAME created a creature, create a Treasure token."]) == []


def test_each_logged_text_covers_one_card():
    oracle = "When this creature enters, create a Treasure token."
    logged = ["When CARDNAME enters, create a Treasure token."]
    assert _unlogged([oracle, oracle], logged) == [oracle]


@pytest.mark.parametrize(
    "overrides,expected",
    [
        # 3 spent, 1 of it from the Treasure (its logged trigger; the card's own text is the same
        # Treasure), so as little as 2 came from the 3 lands.
        ({**TREASURE_MAKER}, Check(False, "mana_unspent")),
        ({**TREASURE_MAKER, "oppo_turn_3_oppo_mana_spent": "4.0"}, Check(True, "ok")),
        (  # two makers, two logged triggers: two Treasures
            {**TWO_MAKERS, "oppo_turn_3_oppo_mana_spent": "5.0"},
            Check(True, "ok"),
        ),
        ({**TWO_MAKERS, "oppo_turn_3_oppo_mana_spent": "4.0"}, Check(False, "mana_unspent")),
        (  # two makers, one trigger logged: the other counts from its card text
            {
                **TWO_MAKERS,
                "oppo_turn_3_oppo_abilities": "302",
                "oppo_turn_3_oppo_mana_spent": "4.0",
            },
            Check(False, "mana_unspent"),
        ),
        # a logged Treasure from a permanent that wasn't cast this turn still counts
        ({"oppo_turn_3_oppo_abilities": "302"}, Check(False, "mana_unspent")),
        (
            {"oppo_turn_3_oppo_abilities": "302", "oppo_turn_3_oppo_mana_spent": "4.0"},
            Check(True, "ok"),
        ),
        ({"oppo_turn_3_oppo_abilities": "303"}, Check(False, "mana_unspent")),  # add {R}{R}
        (
            {"oppo_turn_3_oppo_abilities": "303", "oppo_turn_3_oppo_mana_spent": "5.0"},
            Check(True, "ok"),
        ),
        ({"oppo_turn_3_oppo_abilities": "304"}, Check(False, "other_mana_unbounded")),
        ({"oppo_turn_3_oppo_abilities": "99999"}, Check(False, "other_mana_unbounded")),
    ],
)
def test_mana_from_other_sources(lk, tmp_path, overrides, expected):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path, **overrides), 3, lk) == expected


@pytest.mark.parametrize(
    "overrides",
    [
        {"oppo_turn_3_oppo_abilities": "1003|1003|1003"},  # the lands' own logged mana
        {  # a dual land still makes one mana
            "oppo_turn_3_lands_played": "5",
            "oppo_turn_3_eot_oppo_lands_in_play": "2|2|5",
        },
    ],
)
def test_land_mana_is_not_other_mana(lk, tmp_path, overrides):
    g = tapped_out_game(tmp_path, **overrides)
    assert opponent_provably_tapped_out(g, 3, lk) == Check(True, "ok")


@pytest.mark.parametrize(
    "overrides,expected",
    [
        (  # a Swamp left after paying: its mana is in the spend, so one remaining may be open
            {
                "user_turn_2_eot_oppo_lands_in_play": "2|2|2",
                "oppo_turn_3_lands_played": "",
                "oppo_turn_3_eot_oppo_lands_in_play": "2|2",
                "oppo_turn_3_oppo_mana_spent": "2.0",
            },
            "mana_unspent",
        ),
        ({"oppo_turn_3_oppo_instants_sorceries_cast": "26"}, "other_mana_unbounded"),  # blink
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "27"}, "nonland_mana_source"),
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "28"}, "nonland_mana_source"),
        (  # a lord grants {T}: Add {G} to Elves that aren't sick, even though it is
            {"oppo_turn_3_creatures_cast": "32", "oppo_turn_3_eot_oppo_creatures_in_play": "10|32"},
            "nonland_mana_source",
        ),
        (
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|34",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|34",
            },
            "other_mana_unbounded",
        ),
        (  # haste from another card means a fresh Mana Elf can tap
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|35",
                "oppo_turn_3_creatures_cast": "13",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|35|13",
            },
            "nonland_mana_source",
        ),
        ({"user_turn_3_oppo_abilities": "303"}, "acted_during_turn"),  # mana on the user's turn
        (  # a conditionally tapped land counts as untapped, and here all three were spent
            {"oppo_turn_3_lands_played": "4", "oppo_turn_3_eot_oppo_lands_in_play": "2|2|4"},
            "ok",
        ),
        (  # a summoning-sick mana creature, even one with unbounded output
            {"oppo_turn_3_creatures_cast": "39", "oppo_turn_3_eot_oppo_creatures_in_play": "10|39"},
            "ok",
        ),
    ],
)
def test_mana_proof_edge_cases(lk, tmp_path, overrides, expected):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path, **overrides), 3, lk).reason == (
        expected
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"oppo_turn_3_oppo_abilities": "309"},  # reanimation brings back no land
        (  # a blink ability on a card cast this turn, never activated
            {"oppo_turn_3_creatures_cast": "40", "oppo_turn_3_eot_oppo_creatures_in_play": "10|40"}
        ),
        (  # haste for itself only, so the fresh Mana Elf is still sick
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|41",
                "oppo_turn_3_creatures_cast": "13",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|41|13",
            }
        ),
        (  # mentions Treasure in a trigger that makes no mana
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|42",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|42",
            }
        ),
    ],
)
def test_text_that_only_looks_like_mana(lk, tmp_path, overrides):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path, **overrides), 3, lk).ok


def test_flash_for_itself_grants_nothing(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        user_turn_2_eot_oppo_creatures_in_play="10|46",
        oppo_turn_3_eot_oppo_creatures_in_play="10|46",
    )
    assert opponent_provably_tapped_out(g, 3, lk).ok


@pytest.mark.parametrize(
    "overrides,expected",
    [
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "31"}, "free_ability"),  # crew to block
        (
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|33",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|33",
            },
            "free_ability",  # a {0}: ability
        ),
        (  # makes a two-mana creature free, with flash
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|30",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|30",
            },
            "free_spell_possible",
        ),
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "44"}, "free_spell_possible"),  # flash
        (  # a colored cost reduction can make a card free too
            {
                "user_turn_2_eot_oppo_creatures_in_play": "10|45",
                "oppo_turn_3_eot_oppo_creatures_in_play": "10|45",
            },
            "free_spell_possible",
        ),
        (  # an exiled card they may still cast for free
            {"oppo_turn_2_eot_user_life": "20.0", "oppo_turn_2_oppo_instants_sorceries_cast": "29"},
            "free_spell_possible",
        ),
    ],
)
def test_free_actions(lk, tmp_path, overrides, expected):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path, **overrides), 3, lk).reason == (
        expected
    )


def test_summoning_sick_mana_creature_is_not_a_source(lk, tmp_path):
    g = tapped_out_game(
        tmp_path, oppo_turn_3_creatures_cast="13", oppo_turn_3_eot_oppo_creatures_in_play="10|13"
    )
    assert opponent_provably_tapped_out(g, 3, lk) == Check(True, "ok")


EMPTY_HAND_ONE_OPEN = {
    "oppo_turn_3_eot_oppo_cards_in_hand": "0.0",
    "oppo_turn_3_oppo_mana_spent": "2.0",
}


@pytest.mark.parametrize(
    "overrides,expected",
    [
        ({}, Check(True, "ok")),  # one land open, but nothing to spend it on
        (
            {  # Pump Bear's {2}{G} ability could use open mana
                "user_turn_2_eot_oppo_creatures_in_play": "21",
                "oppo_turn_3_eot_oppo_creatures_in_play": "21",
            },
            Check(False, "mana_unspent"),
        ),
        (
            {  # Echo Bolt went to the graveyard and can be flashed back
                "oppo_turn_2_eot_user_life": "20.0",
                "oppo_turn_2_oppo_instants_sorceries_cast": "22",
            },
            Check(False, "mana_unspent"),
        ),
        ({"oppo_turn_2_cards_discarded": "22"}, Check(False, "mana_unspent")),  # discarded
        # The user's own cards can give them something to spend it on.
        ({"oppo_turn_3_eot_user_cards_in_hand": "1|37"}, Check(False, "mana_unspent")),
        ({"oppo_turn_3_eot_user_cards_in_hand": "1|38"}, Check(False, "mana_unspent")),
    ],
)
def test_open_mana_with_empty_hand(lk, tmp_path, overrides, expected):
    g = tapped_out_game(tmp_path, **{**EMPTY_HAND_ONE_OPEN, **overrides})
    assert opponent_provably_tapped_out(g, 3, lk) == expected


def test_free_spell_possible(lk, tmp_path):
    lk2 = replace(lk, set_has_free_spells=True)
    g = tapped_out_game(tmp_path)
    assert opponent_provably_tapped_out(g, 3, lk2) == Check(False, "free_spell_possible")


def test_unknown_card_rejected(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="77777")
    assert opponent_provably_tapped_out(g, 3, lk) == Check(False, "unknown_card")


def test_tapped_state_attack_and_vigilance(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_eot_oppo_creatures_in_play="10|11",
        oppo_turn_3_creatures_attacked="10|11",
    )
    assert opponent_creature_tapped(g, 3, lk) == ((10, True), (11, False))


def test_tapped_state_duplicates(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_eot_oppo_creatures_in_play="10|10",
        oppo_turn_3_creatures_attacked="10",
    )
    assert sorted(opponent_creature_tapped(g, 3, lk) or ()) == [(10, False), (10, True)]


def test_tapped_state_unknown_after_tap_ability(lk, tmp_path):
    g = tapped_out_game(
        tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="14", oppo_turn_3_oppo_abilities="300"
    )
    assert opponent_creature_tapped(g, 3, lk) is None


TWO_OPP_CREATURES = {
    "user_turn_2_eot_oppo_creatures_in_play": "10|11",
    "oppo_turn_3_eot_oppo_creatures_in_play": "10|11",
}


@pytest.mark.parametrize(
    "overrides,expected",
    [
        ({"oppo_turn_3_oppo_abilities": "301"}, None),  # crew taps creatures without a {T}
        # The user's tap effects are assumed to hit the opponent's creatures: with one creature
        # that one is tapped, with two it's unknown which.
        ({"oppo_turn_3_user_instants_sorceries_cast": "15"}, ((10, True),)),
        ({**TWO_OPP_CREATURES, "oppo_turn_3_user_instants_sorceries_cast": "15"}, None),
        ({"user_turn_2_non_creatures_cast": "16"}, ((10, True),)),  # tap, no untap next step
        ({**TWO_OPP_CREATURES, "user_turn_2_non_creatures_cast": "16"}, None),
        ({"oppo_turn_3_eot_user_non_creatures_in_play": "24"}, ((10, True),)),  # tapping lock
        ({"oppo_turn_3_eot_user_non_creatures_in_play": "17"}, None),  # lock that doesn't tap
        # The opponent's own tap effects are assumed to hit the user's creatures.
        ({"oppo_turn_3_oppo_abilities": "305"}, ((10, False),)),
        (  # their lock Aura is on the user's creature...
            {
                "oppo_turn_3_eot_oppo_non_creatures_in_play": "24",
                "oppo_turn_3_eot_user_creatures_in_play": "11",
            },
            ((10, False),),
        ),
        # ...unless the user has none, so it must be on their own
        ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "24"}, ((10, True),)),
        # A card that only keeps itself tapped doesn't touch anyone else's creatures.
        ({"oppo_turn_3_eot_user_creatures_in_play": "23"}, ((10, False),)),
    ],
)
def test_opponent_tapped_state_after_tap_effects(lk, tmp_path, overrides, expected):
    assert opponent_creature_tapped(tapped_out_game(tmp_path, **overrides), 3, lk) == expected


BEAR_ATTACKED = {"oppo_turn_3_creatures_attacked": "10"}


@pytest.mark.parametrize(
    "overrides,expected",
    [
        (  # vigilance that isn't a keyword (Ori with an enduring story)
            {
                "user_turn_2_eot_oppo_creatures_in_play": "36",
                "oppo_turn_3_eot_oppo_creatures_in_play": "36",
                "oppo_turn_3_creatures_attacked": "36",
            },
            None,
        ),
        ({**BEAR_ATTACKED, "oppo_turn_3_oppo_abilities": "306"}, None),  # vigilance granted
        ({**BEAR_ATTACKED, "oppo_turn_3_oppo_instants_sorceries_cast": "43"}, None),  # by a spell
        ({**BEAR_ATTACKED, "oppo_turn_3_oppo_abilities": "307"}, None),  # untapped after combat
        ({**BEAR_ATTACKED, "oppo_turn_3_oppo_instants_sorceries_cast": "26"}, None),  # blinked
        ({"oppo_turn_3_oppo_abilities": "308"}, None),  # "tap another untapped creature" cost
        # The user's lock Aura from last turn is gone, so it isn't on anything now.
        ({"user_turn_2_non_creatures_cast": "24"}, ((10, False),)),
        (  # the user's tap hit a creature that has since died; the Bear arrived after
            {
                "user_turn_2_eot_oppo_creatures_in_play": "11",
                "oppo_turn_3_user_instants_sorceries_cast": "15",
            },
            None,
        ),
    ],
)
def test_opponent_tapped_state_review_cases(lk, tmp_path, overrides, expected):
    assert opponent_creature_tapped(tapped_out_game(tmp_path, **overrides), 3, lk) == expected


ONE_USER_CREATURE = {"oppo_turn_3_eot_user_creatures_in_play": "11"}
USER_HAWK_ALL_ALONG = {
    "oppo_turn_2_eot_user_creatures_in_play": "11",
    "user_turn_2_eot_user_creatures_in_play": "11",
    "oppo_turn_3_eot_user_creatures_in_play": "11",
}


@pytest.mark.parametrize(
    "overrides,expected",
    [
        (  # pinned by their lock Aura, yet it attacked: the inference is wrong somewhere
            {
                **ONE_USER_CREATURE,
                "oppo_turn_3_eot_oppo_non_creatures_in_play": "24",
                "user_turn_3_creatures_attacked": "11",
            },
            None,
        ),
        (  # their tap-and-lock instant, cast on the user's previous turn
            {**USER_HAWK_ALL_ALONG, "user_turn_2_oppo_instants_sorceries_cast": "16"},
            ((11, True),),
        ),
    ],
)
def test_user_tapped_state_review_cases(lk, tmp_path, overrides, expected):
    assert user_creature_tapped(tapped_out_game(tmp_path, **overrides), 3, lk) == expected


@pytest.mark.parametrize(
    "overrides,expected",
    [
        ({}, ()),
        (ONE_USER_CREATURE, ((11, False),)),
        ({**ONE_USER_CREATURE, "oppo_turn_3_eot_oppo_non_creatures_in_play": "24"}, ((11, True),)),
        (
            {
                "oppo_turn_3_eot_user_creatures_in_play": "11|10",
                "oppo_turn_3_eot_oppo_non_creatures_in_play": "24",
            },
            None,
        ),
        ({"oppo_turn_3_eot_user_creatures_in_play": "23"}, ((23, False),)),  # never attacked
        (
            {
                "oppo_turn_3_eot_user_creatures_in_play": "23",
                "user_turn_2_creatures_attacked": "23",
            },
            None,  # attacked, so it may still be tapped
        ),
    ],
)
def test_user_tapped_state(lk, tmp_path, overrides, expected):
    assert user_creature_tapped(tapped_out_game(tmp_path, **overrides), 3, lk) == expected


def test_tapped_state_known_after_adventure_half(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_creatures_attacked="10",
        user_turn_2_eot_user_life="20.0",
        user_turn_2_non_creatures_cast="18",  # Quest, the adventure half of Hero // Quest
    )
    assert opponent_creature_tapped(g, 3, lk) == ((10, True),)


def test_decision_count():
    t = TurnSummary(
        lands_played=(1,),
        creatures_cast=(10,),
        creatures_attacked=(11, 12),
        user_abilities=(205208,),
    )
    assert decision_count(t) == 4  # abilities are excluded: the column also logs triggers


def test_rebuild_notes(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_eot_oppo_non_creatures_in_play="20",
        user_turn_2_eot_user_life="20.0",
        user_turn_2_user_abilities="205208|205157",
    )
    assert rebuild_notes(g, 3, lk) == ("amass", "counters", "noncreature_permanent", "token")
