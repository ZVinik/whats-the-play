from dataclasses import replace

import pytest
from conftest import game_row, write_replay
from wtp.board import Board, start_board, turn_diff, zone_diff
from wtp.replay import iter_games


def test_zone_diff_multiset():
    d = zone_diff([10, 10, 11], [10, 12])
    assert d.entered == (12,) and d.left == (10, 11)


@pytest.mark.parametrize(
    "drawn,hand",
    [
        ("12", [1, 10, 12]),
        ("12|13", [1, 10, 12]),  # cards_drawn is in draw order: 13 came mid-turn
        ("13|12", [1, 10, 13]),
        ("12|12", [1, 10, 12]),
        ("", [1, 10]),
    ],
)
def test_start_board_adds_the_draw_step_card(tmp_path, drawn, hand):
    row = game_row(
        on_play="False",
        oppo_turn_3_eot_user_life="20.0",
        oppo_turn_3_eot_oppo_life="19.0",
        oppo_turn_3_eot_user_cards_in_hand="1|10",
        oppo_turn_3_eot_oppo_cards_in_hand="4.0",
        oppo_turn_3_eot_oppo_creatures_in_play="11",
        user_turn_3_eot_user_life="20.0",
        user_turn_3_cards_drawn=drawn,
    )
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    b = start_board(g, 3)
    assert b is not None
    assert sorted(b.user_hand) == hand
    assert b.oppo_creatures == (11,) and b.oppo_hand_count == 4 and b.oppo_life == 19


def test_exiled_creature_shows_as_left():
    start = Board(
        user_hand=(30,),
        user_lands=(1, 1),
        user_creatures=(10,),
        user_other=(),
        oppo_lands=(2,),
        oppo_creatures=(11, 13),
        oppo_other=(),
        oppo_hand_count=3,
        user_life=20,
        oppo_life=20,
    )
    end = replace(start, user_hand=(), oppo_creatures=(13,))
    d = turn_diff(start, end)
    assert d.oppo_creatures.left == (11,) and d.user_hand.left == (30,)


def test_start_board_none_without_previous_turn(tmp_path):
    rows = [game_row(user_turn_1_eot_user_life="20.0")]
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", rows)))
    assert start_board(g, 1) is None
