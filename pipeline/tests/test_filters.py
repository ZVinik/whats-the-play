from dataclasses import replace

import pytest
from conftest import META_DEFAULTS, tapped_out_game
from wtp.filters import (
    Check,
    decision_count,
    is_expert,
    opponent_creature_tapped,
    opponent_provably_tapped_out,
    rebuild_notes,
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
        ({"oppo_turn_3_eot_oppo_creatures_in_play": "13"}, "nonland_mana_source"),
        (
            {"oppo_turn_3_lands_played": "4", "oppo_turn_3_eot_oppo_lands_in_play": "2|2|4"},
            "conditional_tapped_land",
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


@pytest.mark.parametrize(
    "overrides",
    [
        {"oppo_turn_3_oppo_abilities": "301"},  # crew taps creatures without a {T} symbol
        {"oppo_turn_3_user_instants_sorceries_cast": "15"},  # user tapped one on their turn
        {"user_turn_2_eot_user_life": "20.0", "user_turn_2_non_creatures_cast": "16"},
        {"oppo_turn_3_eot_user_non_creatures_in_play": "17"},  # aura: doesn't untap
    ],
)
def test_tapped_state_unknown_after_tap_effects(lk, tmp_path, overrides):
    g = tapped_out_game(tmp_path, **overrides)
    assert opponent_creature_tapped(g, 3, lk) is None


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
