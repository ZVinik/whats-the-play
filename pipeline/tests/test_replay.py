from conftest import META_DEFAULTS, game_row, write_replay
from wtp.replay import GameMeta, ReadStats, Side, iter_games, next_turn, previous_turn


def test_iter_games_parses_meta(tmp_path):
    p = write_replay(
        tmp_path / "r.csv.gz", [game_row(**{"deck_Azog  Moria's Ruin": "1", "deck_Forest": "8"})]
    )
    (g,) = list(iter_games(p))
    assert g.meta.rank == "mythic" and g.meta.win_rate_bucket == 0.62
    assert g.meta.n_games_bucket == 100
    assert g.meta.on_play is True and g.meta.key == "d1:1:1"
    assert g.meta.deck == {"Azog, Moria's Ruin": 1, "Forest": 8}
    assert g.opening_hand == (1, 10)


def test_mulligans_are_parsed(tmp_path):
    rows = [game_row(num_mulligans="1"), game_row(draft_id="d2")]  # d2's cell is empty
    games = list(iter_games(write_replay(tmp_path / "r.csv.gz", rows)))
    assert [g.meta.mulligans for g in games] == [1, 0]


def test_opp_mulligans_are_parsed(tmp_path):
    rows = [game_row(opp_num_mulligans="2"), game_row(draft_id="d2")]
    games = list(iter_games(write_replay(tmp_path / "r.csv.gz", rows)))
    assert [g.meta.opp_mulligans for g in games] == [2, 0]


def test_parse_turn_lists_and_numbers(tmp_path):
    row = game_row(
        user_turn_3_creatures_cast="10|10",
        user_turn_3_eot_oppo_cards_in_hand="5.0",
        user_turn_3_eot_user_life="18.0",
        user_turn_3_oppo_mana_spent="0.0",
    )
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    t = g.turns[("user", 3)]
    assert t.creatures_cast == (10, 10)
    assert t.eot_oppo_cards_in_hand == 5.0 and t.eot_user_life == 18.0
    assert t.lands_played == ()


def test_turn_absent_when_no_life(tmp_path):
    row = game_row(user_turn_2_lands_played="1", user_turn_2_eot_user_life="")
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    assert ("user", 2) not in g.turns


def test_placeholder_turns_absent(tmp_path):
    # Real files fill turns that never happened with zeros, not empty cells.
    blank = {"eot_user_life": "0.0", "eot_oppo_life": "0.0"}
    row = game_row(
        num_turns="4",
        **{f"user_turn_5_{k}": v for k, v in blank.items()},  # beyond num_turns
        **{f"user_turn_4_{k}": v for k, v in blank.items()},  # game ended before it
        oppo_turn_4_eot_user_life="0.0",  # the user died this turn: real, despite 0 life
        oppo_turn_4_eot_oppo_life="7.0",
        oppo_turn_4_eot_oppo_lands_in_play="2",
    )
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    assert set(g.turns) == {("oppo", 4)}


def test_malformed_rows_skipped_and_counted(tmp_path):
    stats = ReadStats()
    p = write_replay(
        tmp_path / "r.csv.gz", [game_row()], extra_raw_lines=["TST,PremierDraft,truncated"]
    )
    assert len(list(iter_games(p, stats=stats))) == 1
    assert stats.rows == 2 and stats.malformed_rows == 1


def test_keep_filter_skips_games(tmp_path):
    p = write_replay(tmp_path / "r.csv.gz", [game_row(rank="bronze"), game_row(draft_id="d2")])
    kept = iter_games(p, keep=lambda m: m.rank == "mythic")
    assert [g.meta.draft_id for g in kept] == ["d2"]


def test_previous_turn_on_play_and_draw():
    on_play = GameMeta(**META_DEFAULTS, on_play=True)
    on_draw = GameMeta(**META_DEFAULTS, on_play=False)
    assert previous_turn(on_play, "user", 1) is None
    assert previous_turn(on_play, "user", 3) == ("oppo", 2)
    assert previous_turn(on_play, "oppo", 3) == ("user", 3)
    assert previous_turn(on_draw, "user", 3) == ("oppo", 3)
    assert previous_turn(on_draw, "oppo", 1) is None


def test_next_turn_inverts_previous_turn():
    for on_play in (True, False):
        meta = GameMeta(**META_DEFAULTS, on_play=on_play)
        turns: list[tuple[Side, int]] = [("user", 1), ("oppo", 1), ("user", 4), ("oppo", 4)]
        for side, n in turns:
            after = next_turn(meta, side, n)
            assert previous_turn(meta, *after) == (side, n)
    on_play = GameMeta(**META_DEFAULTS, on_play=True)
    assert next_turn(on_play, "user", 1) == ("oppo", 1)
    assert next_turn(on_play, "oppo", 1) == ("user", 2)
    on_draw = GameMeta(**META_DEFAULTS, on_play=False)
    assert next_turn(on_draw, "oppo", 1) == ("user", 1)
