import json
import re
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import (
    ORACLE_CARDS,
    build_data_dir,
    qualifying_row,
    write_cards_csv,
    write_oracle_jsonl,
)
from test_puzzle import synthetic_graph, synthetic_oracle, synthetic_row
from wtp import paths
from wtp.cli import main
from wtp.fetch import NotPublished
from wtp.forge import ForgeHelper, HelperError
from wtp.puzzle import build_puzzle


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
            (3, "TST", "Hero", "common", "Creature - Human", 2),
            (4, "TST", "Quest", "common", "Sorcery - Adventure", 1),
            (5, "TST", "Day Wolf", "common", "Creature - Wolf", 2),
        ],
    )
    write_oracle_jsonl(paths.oracle_file(data), ORACLE_CARDS)
    fake = Path(__file__).with_name("fake_helper.py")
    monkeypatch.setattr(
        "wtp.cli.ForgeHelper",
        lambda: ForgeHelper([sys.executable, "-I", str(fake), "echo", "Bear"], Path.cwd()),
    )
    assert main(["forge-coverage", "--set", "TST", "--data-dir", str(data)]) == 1
    out = capsys.readouterr().out
    assert "1 of 5 cards missing from Forge" in out
    assert "Bear" in out
    # Both halves of the Adventure are one card; the transform card is flagged before any run.
    assert "adventure: Hero // Quest\n" in out
    assert "transform (unverified): Day Wolf // Night Wolf\n" in out


OVERRIDES = {"fp": {"blocks": {}}}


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


def puzzle_run(monkeypatch, tmp_path, rows, graph=None, builds=None, extra=()):
    """Run `wtp puzzles` on ROWS with Forge and the oracle stubbed; returns (exit code, out dir)."""
    graph = graph or synthetic_graph()
    monkeypatch.setattr(
        "wtp.cli.build_graph",
        lambda *a, **k: (builds.append((a, k)), graph)[1] if builds is not None else graph,
    )
    monkeypatch.setattr(
        "wtp.cli.OracleDb", SimpleNamespace(from_jsonl_gz=lambda p: synthetic_oracle())
    )
    src = tmp_path / "rows.jsonl"
    src.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    out = tmp_path / "out"
    argv = [
        "puzzles",
        "--set",
        "TST",
        "--from",
        str(src),
        "--data-dir",
        str(tmp_path),
        "--out",
        str(out),
        *extra,
    ]
    return main(argv), out


def puzzle_rows(*keys):
    return [synthetic_row() | {"game_key": k} for k in keys]


def test_puzzles_writes_files_and_private_map(tmp_path, monkeypatch, capsys):
    rows = puzzle_rows("g2", "g1") + [synthetic_row() | {"game_key": "g0", "reason": "too_large"}]
    builds: list = []
    (tmp_path / "out").mkdir()
    # An older file in the out dir has no grade; the index reports it as null.
    (tmp_path / "out" / "TST-009.json").write_text('{"id": "TST-009"}', encoding="utf-8")
    code, out = puzzle_run(monkeypatch, tmp_path, rows, builds=builds)
    assert code == 0
    assert sorted(p.name for p in out.iterdir()) == [
        "TST-001.json", "TST-002.json", "TST-009.json", "index.json",
    ]  # fmt: skip
    written = json.loads((out / "TST-001.json").read_text())
    assert isinstance(written["grade"], int) and isinstance(written["grade_why"], list)
    keys = list(written)
    assert keys[keys.index("held_unpriced") + 1] == "grade"
    assert json.loads((out / "index.json").read_text()) == [
        {"id": "TST-001", "grade": written["grade"]},
        {"id": "TST-002", "grade": written["grade"]},
        {"id": "TST-009", "grade": None},
    ]
    assert (paths.puzzles_dir(tmp_path) / "TST-ids.json").exists()
    ids = json.loads((paths.puzzles_dir(tmp_path) / "TST-ids.json").read_text())
    assert ids == {"g1:3": "TST-001", "g2:3": "TST-002"}
    assert all("g1" not in p.read_text() and "g2" not in p.read_text() for p in out.iterdir())
    ids_file = paths.puzzles_dir(tmp_path) / "TST-ids.json"
    assert all(b"\r" not in p.read_bytes() for p in [*out.iterdir(), ids_file])
    assert builds[0][1]["block_overrides"] is None and builds[0][1]["verify"] is False
    assert "TST-001: 4 nodes" in capsys.readouterr().out


def test_puzzle_ids_are_stable(tmp_path, monkeypatch):
    puzzle_run(monkeypatch, tmp_path, puzzle_rows("g1", "g3"))
    code, out = puzzle_run(monkeypatch, tmp_path, puzzle_rows("g1", "g2", "g3"))
    ids = json.loads((paths.puzzles_dir(tmp_path) / "TST-ids.json").read_text())
    assert ids == {"g1:3": "TST-001", "g3:3": "TST-002", "g2:3": "TST-003"}
    assert [e["id"] for e in json.loads((out / "index.json").read_text())] == [
        "TST-001", "TST-002", "TST-003",
    ]  # fmt: skip


def test_puzzles_skips_a_bad_row(tmp_path, monkeypatch, capsys):
    bad = synthetic_row() | {"game_key": "g1", "path": [0]}
    code, out = puzzle_run(monkeypatch, tmp_path, [bad] + puzzle_rows("g2"))
    assert code == 0
    assert "TST-001" in capsys.readouterr().err
    assert sorted(p.name for p in out.iterdir()) == ["TST-002.json", "index.json"]


@pytest.mark.parametrize("change", [{"nodes": 5}, {"status": "too_large"}])
def test_puzzles_skips_a_changed_graph(tmp_path, monkeypatch, capsys, change):
    row = synthetic_row() | {"nodes": change.get("nodes", 4)}
    graph = synthetic_graph() | {"status": change.get("status", "complete")}
    code, out = puzzle_run(monkeypatch, tmp_path, [row], graph=graph)
    assert code == 0
    assert "TST-001" in capsys.readouterr().err
    assert [p.name for p in out.iterdir()] == ["index.json"]


def test_puzzles_saves_the_id_map_when_a_run_crashes(tmp_path, monkeypatch):
    calls = []

    def build(*a, **k):
        calls.append(1)
        if len(calls) == 2:
            raise RuntimeError("boom")
        return synthetic_graph()

    monkeypatch.setattr(
        "wtp.cli.OracleDb", SimpleNamespace(from_jsonl_gz=lambda p: synthetic_oracle())
    )
    monkeypatch.setattr("wtp.cli.build_graph", build)
    src = tmp_path / "rows.jsonl"
    src.write_text("".join(json.dumps(r) + "\n" for r in puzzle_rows("g1", "g2")), encoding="utf-8")
    argv = ["puzzles", "--set", "TST", "--from", str(src), "--data-dir", str(tmp_path)]
    with pytest.raises(RuntimeError):
        main([*argv, "--out", str(tmp_path / "out")])
    ids = json.loads((paths.puzzles_dir(tmp_path) / "TST-ids.json").read_text("utf-8"))
    assert ids == {"g1:3": "TST-001", "g2:3": "TST-002"}


def play(name, ability=None, x=None) -> dict:
    return {"name": name, "ability": ability, "x": x}


class HeldHelper:
    """Fake ForgeHelper: `replies` maps a path (as a tuple) to a reply, or an exception to raise."""

    replies: dict = {}
    requests: list = []
    started = 0

    def __enter__(self):
        HeldHelper.started += 1
        return self

    def __exit__(self, *exc):
        pass

    def request(self, cmd, **fields):
        HeldHelper.requests.append((cmd, fields))
        r = HeldHelper.replies[tuple(fields["path"])]
        if isinstance(r, Exception):
            raise r
        return r


def held_run(monkeypatch, tmp_path, replies, rows=None, flag=True):
    """Runs `wtp puzzles` on a graph whose two ends have distinct paths and fingerprints."""
    graph = synthetic_graph()
    graph["nodes"][2] |= {"path": [0, 0], "fingerprint": "f2"}
    graph["nodes"][3] |= {"path": [2], "fingerprint": "f3"}
    HeldHelper.replies, HeldHelper.requests, HeldHelper.started = replies, [], 0
    monkeypatch.setattr("wtp.cli.ForgeHelper", HeldHelper)
    extra = ["--held-up"] if flag else []
    return puzzle_run(monkeypatch, tmp_path, rows or puzzle_rows("g1"), graph=graph, extra=extra)


def ok(plays, unpriced=(), fp="f2"):
    return {"fingerprint": fp, "held_up": {"plays": plays, "unpriced": list(unpriced)}}


def end_nodes(out):
    return {n["id"]: n for n in json.loads((out / "TST-001.json").read_text())["nodes"]
            if n["kind"] == "end"}  # fmt: skip


def test_held_up_unpriced_play_is_listed(tmp_path, monkeypatch, capsys):
    replies = {
        (0, 0): ok([play("Zed", "Ping"), play("Bear", x=2)], [play("Mystery")]),
        (2,): ok([], fp="f3"),
    }
    code, out = held_run(monkeypatch, tmp_path, replies)
    ends = end_nodes(out)
    assert ends[2]["held"] == ["Bear (X=2)", "Zed: Ping"]
    assert ends[2]["held_unpriced"] == ["Mystery"]
    assert ends[3]["held"] == [] and "held_unpriced" not in ends[3]
    assert "2 ends priced, 0 unknown" in capsys.readouterr().out


@pytest.mark.parametrize(
    "bad", [ok([], fp="other"), {"fingerprint": "f2", "held_up": "no_position"}]
)
def test_held_up_unusable_reply_has_no_held(tmp_path, monkeypatch, capsys, bad):
    replies = {(0, 0): bad, (2,): ok([play("Bear")], fp="f3")}
    code, out = held_run(monkeypatch, tmp_path, replies)
    ends = end_nodes(out)
    assert "held" not in ends[2] and ends[3]["held"] == ["Bear"]
    assert "1 ends priced, 1 unknown" in capsys.readouterr().out


def test_held_up_non_fatal_helper_error_has_no_held(tmp_path, monkeypatch):
    replies = {(0, 0): HelperError("bad_path"), (2,): ok([], fp="f3")}
    code, out = held_run(monkeypatch, tmp_path, replies)
    assert "held" not in end_nodes(out)[2] and end_nodes(out)[3]["held"] == []


@pytest.mark.parametrize("overrides", [{}, OVERRIDES])
def test_held_up_passes_block_overrides(tmp_path, monkeypatch, overrides):
    replies = {(0, 0): ok([]), (2,): ok([], fp="f3")}
    held_run(monkeypatch, tmp_path, replies, [synthetic_row() | {"block_overrides": overrides}])
    assert len(HeldHelper.requests) == 2 and HeldHelper.started == 1
    for cmd, f in HeldHelper.requests:
        assert cmd == "step" and f["held_up"] is True and f["seed"] == 1 and f["position"] == {}
        assert ("block_overrides" in f) == bool(overrides)
        assert f.get("block_overrides") == (overrides or None)


def test_held_up_helper_died_skips_the_puzzle(tmp_path, monkeypatch, capsys):
    replies = {(0, 0): HelperError("helper_died"), (2,): ok([], fp="f3")}
    code, out = held_run(monkeypatch, tmp_path, replies)
    assert code == 0 and "TST-001: skipped" in capsys.readouterr().err
    assert [p.name for p in out.iterdir()] == ["index.json"]


def test_without_held_up_flag_the_helper_is_never_started(tmp_path, monkeypatch):
    code, out = held_run(monkeypatch, tmp_path, {}, flag=False)
    assert HeldHelper.started == 0 and HeldHelper.requests == []
    assert all("held" not in n for n in json.loads((out / "TST-001.json").read_text())["nodes"])


def test_grade_writes_grade_and_index(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(
        "wtp.cli.OracleDb", SimpleNamespace(from_jsonl_gz=lambda p: synthetic_oracle())
    )
    out = tmp_path / "out"
    out.mkdir()
    for name in ("TST-002", "TST-001"):
        puzzle = build_puzzle(synthetic_row(), synthetic_graph(), synthetic_oracle(), name)
        (out / f"{name}.json").write_text(json.dumps(puzzle), encoding="utf-8")
    (out / "index.json").write_text('[{"id": "TST-001"}]', encoding="utf-8")
    grades = tmp_path / "grades.json"
    grades.write_text(json.dumps({"TST-001": {"user": 3, "second": 2}, "TST-002": {"user": 1}}))
    code = main(
        ["grade", "--data-dir", str(tmp_path), "--puzzles", str(out), "--grades", str(grades)]
    )
    assert code == 0
    written = {n: json.loads((out / f"{n}.json").read_text()) for n in ("TST-001", "TST-002")}
    assert all(isinstance(p["grade"], int) and p["grade_why"] for p in written.values())
    index = json.loads((out / "index.json").read_text())
    assert index == [{"id": n, "grade": written[n]["grade"]} for n in ("TST-001", "TST-002")]
    shown = capsys.readouterr().out
    assert len([ln for ln in shown.splitlines() if ln.startswith(("PASS", "FAIL"))]) == 3
    assert all(
        b"\r" not in p.read_bytes() and p.read_bytes().endswith(b"\n") for p in out.iterdir()
    )


def publish_fixture(tmp_path, hide, note=None):
    src, out, hidden = tmp_path / "src", tmp_path / "out", tmp_path / "hidden.json"
    src.mkdir()
    ids = ["TST-001", "TST-002", "TST-003"]
    for n, name in enumerate(ids, 1):
        puzzle = build_puzzle(synthetic_row(), synthetic_graph(), synthetic_oracle(), name)
        puzzle["grade"] = n
        if note and name == "TST-003":
            puzzle["note"] = note
        (src / f"{name}.json").write_bytes((json.dumps(puzzle) + "\n").encode())
    (src / "index.json").write_text(json.dumps([{"id": i, "grade": 1} for i in ids]))
    hidden.write_text(json.dumps(hide))
    return src, out, hidden


def publish(src, out, hidden):
    return main(["publish", "--puzzles", str(src), "--hidden", str(hidden), "--out", str(out)])


def test_publish_writes_only_kept_puzzles(tmp_path, capsys):
    src, out, hidden = publish_fixture(tmp_path, hide={"TST-002": "graded 1"})
    assert publish(src, out, hidden) == 0
    assert sorted(p.name for p in out.iterdir()) == ["TST-001.json", "TST-003.json", "index.json"]
    assert (out / "TST-001.json").read_bytes() == (src / "TST-001.json").read_bytes()
    index = json.loads((out / "index.json").read_text())
    assert [(e["id"], e["grade"]) for e in index] == [("TST-001", 1), ("TST-003", 3)]
    assert "2 of 3" in capsys.readouterr().out
    assert all(b"\r" not in p.read_bytes() for p in out.iterdir())


def test_publish_drops_stale_files(tmp_path):
    src, out, hidden = publish_fixture(tmp_path, hide={"TST-002": "graded 1"})
    out.mkdir()
    (out / "TST-002.json").write_text("{}")
    (out / "index.json").write_text("[]")
    assert publish(src, out, hidden) == 0
    assert sorted(p.name for p in out.iterdir()) == ["TST-001.json", "TST-003.json", "index.json"]
    assert len(json.loads((out / "index.json").read_text())) == 2


def test_publish_refuses_an_unknown_hidden_id(tmp_path, capsys):
    src, out, hidden = publish_fixture(tmp_path, hide={"TST-02": "typo"})
    assert publish(src, out, hidden) == 1
    assert "TST-02" in capsys.readouterr().err and not out.exists()


@pytest.mark.parametrize(
    "draft_id", ["0123456789abcdef0123456789abcdef", "0123456789ABCDEF0123456789ABCDEF"]
)
def test_publish_refuses_a_17lands_id(tmp_path, capsys, draft_id):
    src, out, hidden = publish_fixture(tmp_path, hide={}, note=draft_id)
    assert publish(src, out, hidden) == 1
    assert "TST-003" in capsys.readouterr().err and not out.exists()


def test_publish_accepts_scryfall_uuids(tmp_path):
    uuid = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d"
    src, out, hidden = publish_fixture(tmp_path, hide={}, note=uuid)
    assert publish(src, out, hidden) == 0


@pytest.mark.parametrize("where", ["same", "parent"])
def test_publish_never_deletes_its_source(tmp_path, capsys, where):
    src, _, hidden = publish_fixture(tmp_path, hide={})
    before = sorted(p.name for p in src.iterdir())
    assert publish(src, src if where == "same" else tmp_path, hidden) == 1
    assert capsys.readouterr().err.strip()
    assert sorted(p.name for p in src.iterdir()) == before


def test_publish_refuses_an_empty_puzzles_folder(tmp_path, capsys):
    _, out, hidden = publish_fixture(tmp_path, hide={"TST-001": "x"})
    out.mkdir()
    (out / "keep.txt").write_text("x")
    empty = tmp_path / "empty"
    empty.mkdir()
    assert publish(empty, out, hidden) == 1
    assert "no puzzle files" in capsys.readouterr().err and (out / "keep.txt").exists()


@pytest.mark.parametrize("stray", ["notes.txt", "sub"])
def test_publish_only_replaces_a_folder_of_puzzle_json(tmp_path, capsys, stray):
    src, out, hidden = publish_fixture(tmp_path, hide={})
    out.mkdir()
    (out / "TST-009.json").write_text("{}")
    (out / stray).mkdir() if stray == "sub" else (out / stray).write_text("x")
    before = sorted(p.name for p in out.iterdir())
    assert publish(src, out, hidden) == 1
    assert capsys.readouterr().err.strip()
    assert sorted(p.name for p in out.iterdir()) == before


def test_puzzles_ask_the_helper_for_steps(tmp_path, monkeypatch):
    builds: list = []
    puzzle_run(monkeypatch, tmp_path, puzzle_rows("g1"), builds=builds)
    assert builds[0][1]["steps"] is True


GIVEN = [{"card": 60, "color": "Green", "recorded": False}]
CHOICE = {"color": "Green"}


def test_puzzles_carry_the_given_color_and_its_override(tmp_path, monkeypatch):
    builds: list = []
    row = synthetic_row() | {"color_given": GIVEN, "choice_overrides": CHOICE}
    _, out = puzzle_run(monkeypatch, tmp_path, [row], builds=builds)
    assert json.loads((out / "TST-001.json").read_text())["color_given"] == GIVEN
    assert builds[0][1]["choice_overrides"] == CHOICE
    # A file from before the color was given reads as none.
    (tmp_path / "old").mkdir()
    _, out = puzzle_run(monkeypatch, tmp_path / "old", [synthetic_row()], builds=builds)
    assert json.loads((out / "TST-001.json").read_text())["color_given"] == []
    assert builds[1][1]["choice_overrides"] is None


def test_held_up_passes_the_color_override(tmp_path, monkeypatch):
    replies = {(0, 0): ok([]), (2,): ok([], fp="f3")}
    held_run(monkeypatch, tmp_path, replies, [synthetic_row() | {"choice_overrides": CHOICE}])
    assert [f.get("choice_overrides") for _, f in HeldHelper.requests] == [CHOICE, CHOICE]
