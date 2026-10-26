import json

from conftest import build_data_dir, qualifying_row
from wtp.cli import main
from wtp.fetch import NotPublished


def test_candidates_command_writes_outputs(tmp_path, capsys):
    data = build_data_dir(tmp_path, rows=[qualifying_row()])
    assert main(["candidates", "--set", "TST", "--data-dir", str(data)]) == 0
    assert len((data / "candidates" / "TST.jsonl").read_text().splitlines()) == 1
    funnel = json.loads((data / "candidates" / "TST-funnel.json").read_text())
    assert funnel["candidates"] == 1
    assert "candidates" in capsys.readouterr().out


def test_fetch_command_not_published(tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise NotPublished("17Lands hasn't published replay data for TST yet")

    monkeypatch.setattr("wtp.cli.fetch_17lands", boom)
    assert main(["fetch", "--set", "TST", "--data-dir", str(tmp_path)]) == 1
    assert "hasn't published" in capsys.readouterr().err
