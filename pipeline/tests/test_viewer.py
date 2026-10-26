from conftest import build_data_dir, qualifying_row, tapped_out_game
from wtp.cli import main
from wtp.viewer import describe


def test_describe_names_cards_and_tapped_state(lk, tmp_path):
    g = tapped_out_game(
        tmp_path,
        oppo_turn_3_creatures_attacked="10",
        oppo_turn_3_eot_user_creatures_in_play="11",
        oppo_turn_3_eot_oppo_non_creatures_in_play="24",  # their lock Aura, on the user's Hawk
    )
    text = describe(g, 3, lk, "ok")
    assert "d1:1:1  user turn 3  on the draw" in text
    assert "your hand:      Bear, Forest" in text
    assert "your creatures: Hawk (TAPPED)" in text
    assert "opp creatures:  Bear (TAPPED)" in text
    assert "opp lands:      Swamp x3" in text


def test_show_command_samples_by_reason(tmp_path, capsys):
    rows = [qualifying_row(), qualifying_row(draft_id="d2", oppo_turn_3_oppo_mana_spent="2.0")]
    data = build_data_dir(tmp_path, rows)
    assert main(["show", "--set", "TST", "--data-dir", str(data), "--reason", "mana_unspent"]) == 0
    out = capsys.readouterr().out
    assert "1 matching turns" in out and "d2:1:1" in out and "d1:1:1" not in out


def test_show_command_one_turn(tmp_path, capsys):
    data = build_data_dir(tmp_path, [qualifying_row(), qualifying_row(draft_id="d2")])
    args = ["show", "--set", "TST", "--data-dir", str(data), "--game", "d2:1:1", "--turn", "3"]
    assert main(args) == 0
    out = capsys.readouterr().out
    assert "d2:1:1  user turn 3" in out and "d1:1:1" not in out
