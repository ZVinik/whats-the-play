import json
from collections import Counter

from conftest import qualifying_row, write_replay
from wtp.candidates import Funnel, Verdict, examine, find_candidates, write_candidates
from wtp.replay import iter_games


def test_one_qualifying_turn(lk, tmp_path):
    rows = [
        qualifying_row(),  # mythic, on the draw, user turn 3 qualifies
        qualifying_row(draft_id="d2", rank="gold"),
        qualifying_row(draft_id="d3", expansion="OLD"),
    ]
    funnel = Funnel(Counter())
    out = list(find_candidates(write_replay(tmp_path / "r.csv.gz", rows), "TST", lk, funnel))
    assert [(c.game_key, c.turn) for c in out] == [("d1:1:1", 3)]
    assert out[0].opp_creature_tapped == ((10, True),)
    assert out[0].diff.oppo_creatures.left == (10,)
    f = funnel.as_dict()
    assert f["games"] == 2 and f["other_set"] == 1 and f["expert_games"] == 1
    assert f["candidates"] == 1 and f["rows"] == 3


def test_few_decisions_rejected(lk, tmp_path):
    row = qualifying_row(user_turn_3_creatures_cast="", user_turn_3_creatures_attacked="")
    funnel = Funnel(Counter())
    path = write_replay(tmp_path / "r.csv.gz", [row])
    assert list(find_candidates(path, "TST", lk, funnel)) == []
    assert funnel.as_dict()["reject:few_decisions"] == 1


def test_user_tapped_state_recorded_and_unknown_rejected(lk, tmp_path):
    locked = {"oppo_turn_3_eot_oppo_non_creatures_in_play": "24"}  # the opponent's Grip Aura
    rows = [
        qualifying_row(oppo_turn_3_eot_user_creatures_in_play="11", **locked),
        qualifying_row(draft_id="d2", oppo_turn_3_eot_user_creatures_in_play="11|13", **locked),
    ]
    funnel = Funnel(Counter())
    out = list(find_candidates(write_replay(tmp_path / "r.csv.gz", rows), "TST", lk, funnel))
    assert [c.user_creature_tapped for c in out] == [((11, True),)]
    assert funnel.as_dict()["reject:user_tapped_state_unknown"] == 1


def test_json_round_trip(lk, tmp_path):
    path = write_replay(tmp_path / "r.csv.gz", [qualifying_row()])
    (c,) = find_candidates(path, "TST", lk, Funnel(Counter()))
    n = write_candidates([c], tmp_path / "out.jsonl")
    d = json.loads((tmp_path / "out.jsonl").read_text().splitlines()[0])
    assert n == 1 and d["game_key"] == "d1:1:1" and d["start"]["oppo_creatures"] == [10]


def test_lost_games_are_rejected(lk, tmp_path):
    (g,) = iter_games(write_replay(tmp_path / "r.csv.gz", [qualifying_row(won="False")]))
    assert examine(g, 3, lk) == Verdict("expert_lost")


def test_funnel_counts_every_turn_of_a_lost_game(lk, tmp_path):
    funnel = Funnel(Counter())
    path = write_replay(tmp_path / "r.csv.gz", [qualifying_row(won="False")])
    assert list(find_candidates(path, "TST", lk, funnel)) == []
    assert funnel.counts["reject:expert_lost"] == funnel.counts["turns_examined"] > 0
