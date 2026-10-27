import json
import re
import sys
from pathlib import Path

from conftest import build_data_dir, qualifying_row, write_cards_csv
from wtp import paths
from wtp.cli import main
from wtp.fetch import NotPublished
from wtp.forge import ForgeHelper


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


def test_forge_coverage_cli(tmp_path, monkeypatch, capsys):
    data = tmp_path / "data"
    paths.raw_dir(data).mkdir(parents=True)
    write_cards_csv(
        paths.cards_csv(data),
        [
            (1, "TST", "Bear", "common", "Creature - Bear", 2),
            (2, "TST", "Forest", "basic", "Land", 0),
        ],
    )
    fake = Path(__file__).with_name("fake_helper.py")
    monkeypatch.setattr(
        "wtp.cli.ForgeHelper",
        lambda: ForgeHelper([sys.executable, "-I", str(fake), "echo", "Bear"], Path.cwd()),
    )
    assert main(["forge-coverage", "--set", "TST", "--data-dir", str(data)]) == 1
    out = capsys.readouterr().out
    assert "1 of 2 cards missing from Forge" in out
    assert "Bear" in out


def test_remove_worktree_command(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr("wtp.cli.remove_worktree", lambda p: seen.append(p) or 1)
    assert main(["remove-worktree", str(tmp_path)]) == 1
    assert seen == [tmp_path]


def test_no_set_code_in_source():
    # CLAUDE.md: the pipeline is set-agnostic. These are the sets the project has touched so far.
    src = Path(__file__).parents[1] / "src" / "wtp"
    hits = [p.name for p in src.glob("*.py") if re.search(r"\b(?:HOB|FRA)\b", p.read_text("utf-8"))]
    assert hits == []
