import itertools
import json
import random
import re
import sys
import threading
import time
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from conftest import (
    ORACLE_CARDS,
    build_data_dir,
    qualifying_row,
    write_cards_csv,
    write_oracle_jsonl,
)
from test_puzzle import synthetic_graph, synthetic_oracle, synthetic_row
from wtp import cli, forge, paths
from wtp.cli import main
from wtp.fetch import NotPublished
from wtp.forge import ForgeHelper, HelperError, TooSlow
from wtp.held import Held
from wtp.history import PICKED, Rebuilt
from wtp.lines import Verdict
from wtp.matching import EndState, Outcome
from wtp.puzzle import build_puzzle
from wtp.replay import iter_games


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


DECK = {"deck_Forest": "16", "deck_Bear": "4", "deck_Hawk": "3"}
PINNED_GRAPH = {"id": 4, "ok": True, "status": "complete", "nodes": [{}, {}, {}], "root_options": 2}
END = Outcome(EndState(("Bear",), ("Forest",), (), 20, 18, 4), (), ())
OVERRIDES = {"fp": {"blocks": {}}}


class StubHelper:
    """Stands in for ForgeHelper; `log` records each start and exit so a test sees restarts."""

    def __init__(self, log: list):
        self.log = log

    def __enter__(self):
        self.log.append("start")
        return self

    def __exit__(self, *exc):
        self.log.append("exit")


def write_candidates(data: Path, cands: list[dict]) -> None:
    out = paths.candidates_dir(data) / "TST.jsonl"
    out.parent.mkdir(parents=True)
    out.write_text("".join(json.dumps(c) + "\n" for c in cands), encoding="utf-8")


def expert_lines_data(tmp_path, games: int = 6) -> Path:
    """`games` games whose turn 3 is a simple candidate (listed out of order), plus one candidate
    that isn't simple."""
    data = build_data_dir(
        tmp_path, [qualifying_row(game_number=str(g), **DECK) for g in range(1, games + 1)]
    )
    cands = [{"game_key": f"d1:1:{g}", "turn": 3, "rebuild_notes": []} for g in range(games, 0, -1)]
    write_candidates(data, [*cands, {"game_key": "d1:1:1", "turn": 2, "rebuild_notes": ["token"]}])
    return data


def rebuilt_position(hand=(), graveyard=()) -> dict:
    """A rebuilt start position of qualifying_row's turn 3: names are cards, None is hidden."""

    def cards(names) -> list[dict]:
        return [{"id": 90 + i, "hidden": True} if m is None else {"id": 90 + i, "name": m}
                for i, m in enumerate(names)]  # fmt: skip

    def player(hand=(), graveyard=()) -> dict:
        return {"life": 20, "hand": cards(hand), "battlefield": [], "graveyard": cards(graveyard),
                "exile": [], "library": []}  # fmt: skip

    return {"turn": 6, "expert": player(hand, graveyard), "opponent": player()}


def stub_run(monkeypatch, line=None, verified: dict | Exception = PINNED_GRAPH, rebuilt=None):
    """Stubs the helper, rebuild_game (`rebuilt(k, turns)` answers the k-th call), expert_line
    (`line(k)` answers the k-th call) and the verifying build_graph; returns the log of what they
    were asked."""
    log: list = []

    def fake_rebuild(helper, game, turns, lk, seed, max_steps):
        log.append(("rebuild", game.meta.key, list(turns), seed, max_steps))
        if rebuilt:
            return rebuilt(sum(1 for c in log if c[0] == "rebuild"), turns)
        return {n: Rebuilt(None, rebuilt_position(), 1, 5, 40) for n in turns}

    def fake_line(helper, position, rec, lk, seed, max_nodes, settle=None, **_):
        log.append(("line", position["turn"], rec.lands, seed, max_nodes))
        if line:
            return line(sum(1 for c in log if c[0] == "line"))
        return Verdict(
            "pinned", END, (0, 1), OVERRIDES, 3, 2, PINNED_GRAPH, (1,),
            timing=((1, ("main1", "main2")),), timing_conflicts=(0,), order_narrowed=(1,),
        )  # fmt: skip

    def fake_build(position, seed, max_nodes, block_overrides=None, verify=True, **asked):
        assert "steps" not in asked  # only `wtp puzzles` pays for a view per event
        log.append(("verify", seed, max_nodes, block_overrides, verify))
        if isinstance(verified, Exception):
            raise verified
        return {k: v for k, v in verified.items() if k not in ("id", "ok")}

    monkeypatch.setattr("wtp.cli.ForgeHelper", lambda: StubHelper(log))
    monkeypatch.setattr("wtp.cli.rebuild_game", fake_rebuild)
    monkeypatch.setattr("wtp.cli.expert_line", fake_line)
    monkeypatch.setattr("wtp.cli.build_graph", fake_build)
    monkeypatch.setattr("wtp.cli.settle_mana", lambda *a, **k: Held(None, (), "ungraded:several"))
    return log


def run_expert_lines(data: Path, *extra: str) -> tuple[list[dict], dict]:
    assert main(["expert-lines", "--set", "TST", "--data-dir", str(data), *extra]) == 0
    out = paths.expert_lines_dir(data)
    rows = [json.loads(r) for r in (out / "TST.jsonl").read_text("utf-8").splitlines()]
    return rows, json.loads((out / "TST-funnel.json").read_text("utf-8"))


def test_expert_lines_samples_simple_candidates_deterministically(tmp_path, monkeypatch, capsys):
    data = expert_lines_data(tmp_path)
    log = stub_run(monkeypatch)
    args = ("--sample", "3", "--seed", "5", "--max-nodes", "77", "--simple-only")
    rows, funnel = run_expert_lines(data, *args)
    keys = sorted((f"d1:1:{g}", 3) for g in range(1, 7))
    assert [(r["game_key"], r["turn"]) for r in rows] == sorted(random.Random(5).sample(keys, 3))
    r = rows[0]
    assert set(r) == {
        "game_key", "turn", "seed", "reason", "position", "block_overrides", "end", "path",
        "nodes", "root_options", "seconds", "gaps", "histories", "history_turns", "history_steps",
        "uncompared", "history_kills", "trigger_pruned", "detail", "differs", "kills",
        "held_up", "held_unpriced", "held_detail", "history_detail", "timing",
        "timing_conflicts", "order_narrowed", "choice_overrides", "color_given",
    }  # fmt: skip
    assert (r["reason"], r["seed"], r["path"], r["nodes"], r["root_options"]) == (
        "pinned", 5, [0, 1], 3, 2,
    )  # fmt: skip
    assert r["end"]["end"]["user_hand"] == ["Bear"] and r["block_overrides"] == OVERRIDES
    assert r["position"]["turn"] == 6
    assert (r["timing"], r["timing_conflicts"], r["order_narrowed"]) == (
        {"1": ["main1", "main2"]}, [0], [1],
    )  # fmt: skip
    # One long-lived helper for every turn; each pinned turn is rebuilt once, unverified, in a
    # fresh process with the same seed, cap and overrides.
    assert [e for e in log if isinstance(e, str)] == ["start", "exit"]
    assert ("line", 6, ("Forest",), 5, 77) in log
    assert log.count(("verify", 5, 77, OVERRIDES, False)) == 3
    assert funnel["pinned"] == 3 and funnel["seconds"] >= 0
    assert '"pinned": 3' in capsys.readouterr().out
    again, _ = run_expert_lines(data, *args)
    assert [{**a, "seconds": 0} for a in again] == [{**a, "seconds": 0} for a in rows]


def test_expert_lines_defaults_take_every_candidate_when_fewer(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    stub_run(monkeypatch)
    rows, funnel = run_expert_lines(data)
    assert [(r["game_key"], r["turn"], r["seed"]) for r in rows] == [
        ("d1:1:1", 2, 1), ("d1:1:1", 3, 1), ("d1:1:2", 3, 1),
    ]  # fmt: skip
    assert set(funnel) == {"pinned", "seconds", "wall_seconds"}


def test_unreproduced_graph_is_nondeterministic(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch, verified=PINNED_GRAPH | {"root_options": 3})
    (row,), funnel = run_expert_lines(data, "--simple-only")
    assert row["reason"] == "nondeterministic" and funnel["nondeterministic"] == 1


def test_failed_verification_is_the_reason_and_the_batch_goes_on(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    stub_run(monkeypatch, verified=HelperError("helper_died"))
    rows, _ = run_expert_lines(data, "--simple-only")
    assert [r["reason"] for r in rows] == ["verify:helper_died"] * 2


KILLS = ("killed:trigger_unfired@user2:triggers",)


def test_expert_lines_rows_carry_detail_differs_and_kills(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    settled = Verdict("pinned", END, (0,), {}, 1, 1, PINNED_GRAPH, (), False, "later_turns",
                      ("counters",), KILLS)  # fmt: skip
    plain = Verdict("pinned", END, (0,), {}, 1, 1, PINNED_GRAPH)
    stub_run(monkeypatch)
    monkeypatch.setattr("wtp.cli.settle_outcomes", lambda *a: (END, KILLS))
    verdicts = iter([settled, plain])

    def line(helper, position, rec, lk, seed, max_nodes, settle, **_):
        v = next(verdicts)
        if v is settled:
            settle(position, frozenset({END}))
        return v

    monkeypatch.setattr("wtp.cli.expert_line", line)
    rows, _ = run_expert_lines(data, "--simple-only")
    assert [(r["detail"], r["differs"], r["kills"]) for r in rows] == [
        ("later_turns", ["counters"], list(KILLS)), (None, [], []),
    ]  # fmt: skip


def test_later_turns_pin_is_rechecked_on_a_fresh_helper(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    log = stub_run(monkeypatch)
    answers = iter([(END, KILLS), (END, KILLS)])

    def settle_outcomes(helper, game, n, position, outcomes, lk, seed, max_steps):
        log.append(("settle", n, position["turn"], outcomes, seed, max_steps))
        return next(answers)

    def line(helper, position, rec, lk, seed, max_nodes, settle, **_):
        outcome, kills = settle(position, frozenset({END}))
        return Verdict("pinned", outcome, (0,), {}, 1, 1, PINNED_GRAPH, (), False, "later_turns",
                       (), kills)  # fmt: skip

    monkeypatch.setattr("wtp.cli.settle_outcomes", settle_outcomes)
    monkeypatch.setattr("wtp.cli.expert_line", line)
    (row,), _ = run_expert_lines(data, "--simple-only", "--seed", "4", "--max-steps", "99")
    assert row["reason"] == "pinned"
    # The turn is settled on the long-lived helper, then again on a fresh one.
    asked = ("settle", 3, 6, frozenset({END}), 4, 99)
    assert [e for e in log if e[0] == "settle"] == [asked, asked]
    events = [e if isinstance(e, str) else e[0] for e in log]
    assert events == ["start", "rebuild", "settle", "verify", "start", "settle", "exit", "exit"]
    # A fresh process that settles differently is a Forge nondeterminism.
    answers = iter([(END, KILLS), ("several", ())])
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert row["reason"] == "nondeterministic"


def test_rows_keep_the_history_detail_apart_from_the_verdicts(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    seen = Rebuilt(None, rebuilt_position(), 1, 5, 40, ("counters",), KILLS, "later_turns")
    stub_run(monkeypatch, rebuilt=lambda k, turns: {n: seen for n in turns})
    monkeypatch.setattr("wtp.cli.settle_outcomes", lambda *a: (END, ()))
    rows, _ = run_expert_lines(data, "--simple-only")
    assert [(r["history_detail"], r["detail"], r["history_kills"], r["kills"]) for r in rows] == [
        ("later_turns", None, list(KILLS), [])
    ] * 2
    # A rebuild that gives only the reason brings its detail and differs onto the row.
    gave = Rebuilt("ambiguous_history", None, 2, 5, 40, ("counters",), (), "later_turns:several")
    stub_run(monkeypatch, rebuilt=lambda k, turns: {n: gave for n in turns})
    rows, _ = run_expert_lines(data, "--simple-only")
    assert [(r["reason"], r["detail"], r["differs"], r["history_detail"]) for r in rows] == [
        ("ambiguous_history", "later_turns:several", ["counters"], "later_turns:several")
    ] * 2


@pytest.mark.parametrize("detail", ["later_turns", PICKED])
def test_a_history_settled_by_later_turns_is_rebuilt_on_a_fresh_helper(
    tmp_path, monkeypatch, detail
):
    data = expert_lines_data(tmp_path, games=1)
    settled = Rebuilt(None, rebuilt_position(), 1, 5, 40, ("counters",), (), detail)
    moved = replace(settled, position=rebuilt_position() | {"turn": 7})
    answers = iter([settled, moved])
    log = stub_run(monkeypatch, rebuilt=lambda k, turns: {n: next(answers) for n in turns})
    (row,), _ = run_expert_lines(data, "--simple-only", "--seed", "4", "--max-steps", "99")
    assert row["reason"] == "nondeterministic"
    assert [e if isinstance(e, str) else e[0] for e in log].count("start") == 2
    assert [e for e in log if e[0] == "rebuild"][1] == ("rebuild", "d1:1:1", [3], 4, 99)
    # The same rebuild twice is a pin; a history not settled by later turns isn't rebuilt again.
    answers = iter([settled, settled])
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert row["reason"] == "pinned"
    log = stub_run(monkeypatch)
    run_expert_lines(data, "--simple-only")
    assert len([e for e in log if e[0] == "rebuild"]) == 1


def test_a_picked_history_hides_its_graveyard_counts(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    position = rebuilt_position(hand=("Threshold Bird",), graveyard=(None,))
    for detail, reason in (("later_turns", "pinned"), (PICKED, "hidden_zone")):
        stub_run(
            monkeypatch,
            rebuilt=lambda k, turns, d=detail: {
                n: Rebuilt(None, position, 1, 5, 40, detail=d) for n in turns
            },  # fmt: skip
        )
        (row,), _ = run_expert_lines(data, "--simple-only")
        assert row["reason"] == reason


HELD = Held(("Magnificent End",), ("Gut Shot",), "proven")
UNGRADED = Held(None, (), "ungraded:several")


def test_rows_carry_the_held_plays(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    log = stub_run(monkeypatch)
    answers = iter([HELD, HELD, UNGRADED])

    def settle_mana(helper, game, n, position, pinned, lk, seed, max_steps):
        log.append(("mana", n, pinned, seed, max_steps))
        return next(answers)

    monkeypatch.setattr("wtp.cli.settle_mana", settle_mana)
    rows, _ = run_expert_lines(data, "--simple-only", "--seed", "4", "--max-steps", "99")
    assert [(r["reason"], r["held_up"], r["held_unpriced"], r["held_detail"]) for r in rows] == [
        ("pinned", ["Magnificent End"], ["Gut Shot"], "proven"),
        ("pinned", None, [], "ungraded:several"),
    ]  # fmt: skip
    # A graded pin is proven again on a fresh helper; an ungraded one isn't.
    assert [e[:4] for e in log if e[0] == "mana"] == [("mana", 3, END, 4)] * 3
    assert [e if isinstance(e, str) else e[0] for e in log].count("start") == 2


@pytest.mark.parametrize(
    ("held", "calls"),
    [
        (Held((), (), "determined"), 1),
        (Held(("Magnificent End",), (), "determined"), 2),
        (HELD, 2),
    ],
)
def test_only_an_empty_determined_held_set_skips_the_fresh_recheck(
    tmp_path, monkeypatch, held, calls
):
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch)
    n = []
    monkeypatch.setattr("wtp.cli.settle_mana", lambda *a: n.append(a) or held)
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert (row["reason"], len(n)) == ("pinned", calls)


def test_a_held_grade_a_fresh_helper_disagrees_with_is_nondeterministic(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch)
    answers = iter([HELD, UNGRADED])
    monkeypatch.setattr("wtp.cli.settle_mana", lambda *a: next(answers))
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert row["reason"] == "nondeterministic"


def test_expert_lines_uses_rebuilt_positions(tmp_path, monkeypatch):
    rows = [qualifying_row(game_number=str(g), **DECK) for g in (1, 2)]
    data = build_data_dir(tmp_path, rows)
    cands = [{"game_key": "d1:1:1", "turn": n, "rebuild_notes": []} for n in (2, 3)]
    write_candidates(data, [*cands, {"game_key": "d1:1:2", "turn": 3, "rebuild_notes": []}])
    digger = rebuilt_position(hand=("Grave Digger",), graveyard=(None,))

    def rebuilt(k: int, turns):
        if k == 1:
            # Game 1 rebuilds turn 2, then fails on the opponent's turn 2.
            return {2: Rebuilt(None, rebuilt_position(), 1, 3, 30, kills=KILLS),
                    3: Rebuilt("no_match@oppo2", None, 0, 3, 35, kills=KILLS)}  # fmt: skip
        return {3: Rebuilt(None, digger, 2, 5, 50)}

    def line(k: int) -> Verdict:
        return Verdict("pinned", END, (0, 1), OVERRIDES, 3, 2, PINNED_GRAPH, (1,), True)

    log = stub_run(monkeypatch, line=line, rebuilt=rebuilt)
    out, funnel = run_expert_lines(data, "--seed", "4", "--max-steps", "99")
    # One rebuild per game, for all its sampled turns; Forge plays only the clean rebuilt turn.
    assert [c for c in log if c[0] in ("rebuild", "line")] == [
        ("rebuild", "d1:1:1", [2, 3], 4, 99),
        ("line", 6, (), 4, 1000),
        ("rebuild", "d1:1:2", [3], 4, 99),
    ]
    assert [(r["reason"], r["gaps"]) for r in out] == [
        ("pinned", []), ("no_match@oppo2", []), ("hidden_zone", ["hidden_zone"]),
    ]  # fmt: skip
    assert [(r["histories"], r["history_turns"], r["history_steps"]) for r in out] == [
        (1, 3, 30), (0, 3, 35), (2, 5, 50),
    ]  # fmt: skip
    assert [r["position"] for r in out] == [rebuilt_position(), None, digger]
    assert [r["uncompared"] for r in out] == [[1], [], []]
    assert [(r["history_kills"], r["trigger_pruned"]) for r in out] == [
        (list(KILLS), True), (list(KILLS), False), ([], False),
    ]  # fmt: skip
    assert (funnel["pinned"], funnel["no_match"], funnel["hidden_zone"]) == (1, 1, 1)


def test_dead_helper_is_restarted(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=3)

    def line(k: int) -> Verdict:
        if k < 3:
            raise HelperError(["helper_died", "unknown_card"][k - 1])
        return Verdict("pinned", END, (0,), {}, 1, 1, PINNED_GRAPH)

    log = stub_run(monkeypatch, line)
    rows, _ = run_expert_lines(data, "--simple-only")
    assert [r["reason"] for r in rows] == ["helper_died", "unknown_card", "pinned"]
    # Only the dead helper is replaced; one that answered with an error is still in step.
    events = [e if isinstance(e, str) else e[0] for e in log]
    assert events == [
        "start", "rebuild", "line", "exit", "start", "rebuild", "line", "rebuild", "line", "verify",
        "exit",
    ]  # fmt: skip
    # No overrides (no attack) means the verifying graph is built without any, as expert_line did.
    assert log[-2] == ("verify", 1, 1000, None, False)


def without_time(rows_or_funnel):
    drop = ("seconds", "wall_seconds")
    if isinstance(rows_or_funnel, dict):
        return {k: v for k, v in rows_or_funnel.items() if k not in drop}
    return [without_time(r) for r in rows_or_funnel]


def test_jobs_give_the_same_rows_as_serial(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path)
    stub_run(monkeypatch)
    serial, serial_funnel = run_expert_lines(data, "--jobs", "1")
    parallel, parallel_funnel = run_expert_lines(data, "--jobs", "3")
    assert len(serial) == 7
    assert without_time(parallel) == without_time(serial)
    assert without_time(parallel_funnel) == without_time(serial_funnel)


def test_jobs_use_one_helper_per_thread(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path)
    stub_run(monkeypatch)
    made: list = []
    users: dict[int, set] = {}

    class Helper:
        closed = False

        def __init__(self):
            made.append(self)

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            self.closed = True

    # Two calls meet at the barrier, so two distinct threads must hold helpers at once.
    barrier = threading.Barrier(2, timeout=5)
    calls = itertools.count()

    def fake_rebuild(helper, game, turns, lk, seed, max_steps):
        assert not helper.closed
        users.setdefault(id(helper), set()).add(threading.get_ident())
        if next(calls) < 2:
            barrier.wait()
        return {n: Rebuilt(None, rebuilt_position(), 1, 5, 40) for n in turns}

    monkeypatch.setattr("wtp.cli.ForgeHelper", Helper)
    monkeypatch.setattr("wtp.cli.rebuild_game", fake_rebuild)
    run_expert_lines(data, "--jobs", "2")
    assert len(made) == 2 and all(h.closed for h in made)
    assert len(users) == 2 and all(len(t) == 1 for t in users.values())
    assert len({t for ts in users.values() for t in ts}) == 2


def test_jobs_write_rows_while_the_replay_is_still_scanned(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path)
    stub_run(monkeypatch)
    out = paths.expert_lines_dir(data) / "TST.jsonl"
    on_disk: list[int] = []
    real = cli.iter_games

    def watching(*a, **k):
        for game in real(*a, **k):
            on_disk.append(len(out.read_text("utf-8").splitlines()))
            yield game

    monkeypatch.setattr("wtp.cli.iter_games", watching)
    run_expert_lines(data, "--simple-only", "--jobs", "2")
    # At most 2 games are in flight, so when the 6th is read at least 4 are done and on disk.
    assert len(on_disk) == 6 and on_disk[-1] >= 3


def test_jobs_restart_a_dead_helper(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=3)

    def line(k: int) -> Verdict:
        raise HelperError("helper_died")

    stub_run(monkeypatch, line)
    serial, _ = run_expert_lines(data, "--simple-only")
    log = stub_run(monkeypatch, line)
    parallel, _ = run_expert_lines(data, "--simple-only", "--jobs", "2")
    assert without_time(parallel) == without_time(serial)
    assert [r["reason"] for r in parallel] == ["helper_died"] * 3
    # Each of the 3 deaths replaces a helper, so starts and exits balance with the restarts in.
    assert log.count("start") == log.count("exit") >= 4


def test_funnel_has_wall_seconds(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=2)
    stub_run(monkeypatch)
    _, funnel = run_expert_lines(data)
    assert funnel["wall_seconds"] >= 0
    stub_history(monkeypatch)
    _, funnel = run_history(data)
    assert funnel["wall_seconds"] >= 0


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


def test_rows_before_a_crash_are_kept(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=3)

    def line(k: int) -> Verdict:
        if k == 2:
            raise RuntimeError("a bug in turn 2")
        return Verdict("pinned", END, (0,), {}, 1, 1, PINNED_GRAPH)

    log = stub_run(monkeypatch, line)
    with pytest.raises(RuntimeError):
        main(["expert-lines", "--set", "TST", "--data-dir", str(data)])
    out = paths.expert_lines_dir(data) / "TST.jsonl"
    (row,) = [json.loads(r) for r in out.read_text("utf-8").splitlines()]
    assert (row["game_key"], row["reason"]) == ("d1:1:1", "pinned")
    assert log[-1] == "exit"


def test_sampled_game_missing_from_the_replay_is_a_reason(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    cands = paths.candidates_dir(data) / "TST.jsonl"
    gone = {"game_key": "d1:1:0", "turn": 3, "rebuild_notes": []}
    cands.write_text(cands.read_text("utf-8") + json.dumps(gone) + "\n", encoding="utf-8")
    stub_run(monkeypatch)
    rows, funnel = run_expert_lines(data, "--simple-only")
    assert [(r["game_key"], r["reason"]) for r in rows] == [
        ("d1:1:0", "not_in_replay"),
        ("d1:1:1", "pinned"),
    ]
    assert set(rows[0]) == set(rows[1])
    assert (rows[0]["gaps"], rows[0]["histories"], rows[0]["uncompared"]) == ([], 0, [])
    assert (rows[0]["timing"], rows[0]["timing_conflicts"], rows[0]["order_narrowed"]) == (
        {}, [], [],
    )  # fmt: skip
    assert (funnel["not_in_replay"], funnel["pinned"]) == (1, 1)


def history_data(tmp_path) -> Path:
    """Two games with candidates at turns 2 and 3 (game 1 also at 3 with a rebuild note), so
    `--simple-only` drops exactly one of the five."""
    data = build_data_dir(tmp_path, [qualifying_row(game_number=str(g), **DECK) for g in (1, 2)])
    cands = [
        {"game_key": f"d1:1:{g}", "turn": n, "rebuild_notes": []} for g in (1, 2) for n in (2, 3)
    ]
    write_candidates(data, [*cands, {"game_key": "d1:1:1", "turn": 4, "rebuild_notes": ["token"]}])
    return data


def stub_history(monkeypatch, answer=None) -> list:
    """Stubs the helper and `rebuild_game`; the log holds each start/exit and each call."""
    log: list = []

    def fake_rebuild(helper, game, turns, lk, seed, max_steps):
        log.append(("rebuild", game.meta.key, list(turns), seed, max_steps))
        if answer:
            return answer(len([c for c in log if c[0] == "rebuild"]), turns)
        return {n: Rebuilt(None, {"turn": n}, 1, 2, 10, ("root",)) for n in turns}

    monkeypatch.setattr("wtp.cli.ForgeHelper", lambda: StubHelper(log))
    monkeypatch.setattr("wtp.cli.rebuild_game", fake_rebuild)
    return log


def run_history(data: Path, *extra: str) -> tuple[list[dict], dict]:
    assert main(["history", "--set", "TST", "--data-dir", str(data), *extra]) == 0
    out = paths.history_dir(data)
    rows = [json.loads(r) for r in (out / "TST.jsonl").read_text("utf-8").splitlines()]
    return rows, json.loads((out / "TST-funnel.json").read_text("utf-8"))


def test_helper_dead_in_the_rebuild_is_restarted_once(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)

    def rebuilt(k: int, turns):
        raise HelperError("helper_died")

    log = stub_run(monkeypatch, rebuilt=rebuilt)
    rows, _ = run_expert_lines(data)
    assert [r["reason"] for r in rows] == ["helper_died"] * 2
    # `_rebuild` replaced it; the game's rows only report that death.
    assert [e for e in log if isinstance(e, str)] == ["start", "exit", "start", "exit"]


def test_history_command_rebuilds_each_game_once(tmp_path, monkeypatch, capsys):
    data = history_data(tmp_path)
    log = stub_history(monkeypatch)
    rows, funnel = run_history(data, "--seed", "4", "--max-steps", "99")
    # Every candidate is sampled, not just the simple one, and a game's turns share one replay.
    calls = [c for c in log if c[0] == "rebuild"]
    assert calls == [
        ("rebuild", "d1:1:1", [2, 3, 4], 4, 99),
        ("rebuild", "d1:1:2", [2, 3], 4, 99),
    ]
    assert [e for e in log if isinstance(e, str)] == ["start", "exit"]
    assert set(rows[0]) == {
        "game_key", "turn", "seed", "reason", "histories", "turns", "steps", "seconds", "differs",
        "detail", "kills",
    }  # fmt: skip
    assert (rows[0]["reason"], rows[0]["histories"], rows[0]["steps"], rows[0]["differs"]) == (
        "ok", 1, 10, ["root"],
    )  # fmt: skip
    assert funnel["ok"] == 5 and funnel["seconds"] >= 0
    assert '"ok": 5' in capsys.readouterr().out


def test_history_rows_carry_detail_and_kills(tmp_path, monkeypatch):
    data = history_data(tmp_path)
    r = Rebuilt(None, {"turn": 2}, 1, 2, 10, ("counters",), KILLS, "later_turns")
    stub_history(monkeypatch, lambda k, turns: {n: r for n in turns})
    rows, _ = run_history(data)
    assert {(x["detail"], tuple(x["kills"])) for x in rows} == {("later_turns", KILLS)}


def test_history_simple_only_reproduces_the_expert_lines_sample(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path)
    stub_history(monkeypatch)
    rows, _ = run_history(data, "--sample", "3", "--seed", "5", "--simple-only")
    keys = sorted((f"d1:1:{g}", 3) for g in range(1, 7))
    assert [(r["game_key"], r["turn"]) for r in rows] == sorted(random.Random(5).sample(keys, 3))


def test_history_dead_helper_is_restarted_and_game_rows_say_so(tmp_path, monkeypatch):
    data = history_data(tmp_path)

    def answer(k: int, turns):
        if k == 1:
            raise HelperError("helper_died")
        return {n: Rebuilt("ambiguous_history", None, 2, 1, 5, ("hand",)) for n in turns}

    log = stub_history(monkeypatch, answer)
    rows, funnel = run_history(data)
    assert [r["reason"] for r in rows] == ["helper_died"] * 3 + ["ambiguous_history"] * 2
    assert [e for e in log if isinstance(e, str)] == ["start", "exit", "start", "exit"]
    assert funnel["helper_died"] == 3


def test_history_game_missing_from_the_replay_is_a_reason(tmp_path, monkeypatch):
    data = history_data(tmp_path)
    cands = paths.candidates_dir(data) / "TST.jsonl"
    gone = {"game_key": "d1:1:0", "turn": 3, "rebuild_notes": []}
    cands.write_text(cands.read_text("utf-8") + json.dumps(gone) + "\n", encoding="utf-8")
    stub_history(monkeypatch)
    rows, funnel = run_history(data)
    assert (rows[0]["game_key"], rows[0]["reason"]) == ("d1:1:0", "not_in_replay")
    assert funnel["not_in_replay"] == 1


def test_history_funnel_counts_a_reason_once_whatever_turn_it_failed_on(tmp_path, monkeypatch):
    data = history_data(tmp_path)

    def answer(k: int, turns):
        return {n: Rebuilt(f"step:x@user{n}", None, 0, 1, 5) for n in turns}

    stub_history(monkeypatch, answer)
    rows, funnel = run_history(data)
    assert {r["reason"] for r in rows} == {"step:x@user2", "step:x@user3", "step:x@user4"}
    assert funnel["step:x"] == 5 and set(funnel) == {"step:x", "seconds", "wall_seconds"}


def test_helper_dead_in_settle_mana_is_restarted_for_the_next_turn(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    log = stub_run(monkeypatch)
    calls = []

    def settle_mana(helper, *a):
        calls.append(helper)
        if len(calls) == 1:
            raise HelperError("helper_died")
        return UNGRADED

    monkeypatch.setattr("wtp.cli.settle_mana", settle_mana)
    rows, _ = run_expert_lines(data)
    # A bare `helper_died` (not `verify:`) is what makes `_play_game` restart the helper.
    assert [r["reason"] for r in rows] == ["helper_died", "pinned"]
    assert rows[0]["held_detail"] is None  # not "": the turn never reached a grade
    assert [e for e in log if isinstance(e, str)] == ["start", "exit", "start", "exit"]
    assert calls[0] is not calls[1]


def board_of(data: Path, key: str, n: int) -> list[int] | None:
    """The record's creature counts at the end of user turn `n`: [expert's, opponent's], or None
    for a turn the record lacks."""
    (game,) = iter_games(paths.replay_file("TST", data), keep=lambda m: m.key == key)
    t = game.turns.get(("user", n))
    return t and [len(t.eot_user_creatures_in_play), len(t.eot_oppo_creatures_in_play)]


def slow_once(k: int) -> Verdict:
    if k == 1:
        raise TooSlow
    return Verdict("pinned", END, (0,), {}, 1, 1, PINNED_GRAPH)


def test_a_too_slow_game_is_named_and_the_next_runs(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=3)
    log = stub_run(monkeypatch, slow_once)
    rows, funnel = run_expert_lines(data, "--simple-only")
    assert sorted(r["reason"] for r in rows) == ["pinned", "pinned", "too_slow"]
    assert funnel["too_slow"] == 1
    assert log.count("start") == log.count("exit") >= 2
    (slow,) = [r for r in rows if r["reason"] == "too_slow"]
    assert slow["board"] == board_of(data, slow["game_key"], 3)
    # Which game makes the first call depends on thread timing, so only the reasons are compared.
    log = stub_run(monkeypatch, slow_once)
    rows, _ = run_expert_lines(data, "--simple-only", "--jobs", "2")
    assert sorted(r["reason"] for r in rows) == ["pinned", "pinned", "too_slow"]
    assert log.count("start") == log.count("exit")


def test_too_slow_inside_a_cold_start_check(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch, verified=TooSlow())
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert row["reason"] == "too_slow"  # not verify:...


def test_too_slow_in_the_rebuild(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)

    def rebuilt(k: int, turns):
        raise TooSlow

    stub_run(monkeypatch, rebuilt=rebuilt)
    rows, funnel = run_expert_lines(data)
    assert [r["reason"] for r in rows] == ["too_slow"] * 2 and funnel["too_slow"] == 2
    assert all(r["board"] == board_of(data, r["game_key"], r["turn"]) for r in rows)
    stub_history(monkeypatch, lambda k, turns: rebuilt(k, turns))
    hdata = history_data(tmp_path / "h")
    rows, funnel = run_history(hdata)
    assert {r["reason"] for r in rows} == {"too_slow"} and funnel["too_slow"] == 5
    assert all(r["board"] == board_of(hdata, r["game_key"], r["turn"]) for r in rows)


def fake_game(on_play: bool) -> Any:
    """Creature counts as the record gives them: a turn's `eot_user_creatures_in_play` is the
    expert's at that turn's end, whoever's turn it was."""

    def turn(mine: int, theirs: int) -> SimpleNamespace:
        return SimpleNamespace(
            eot_user_creatures_in_play=(1,) * mine, eot_oppo_creatures_in_play=(1,) * theirs
        )

    turns = {("user", 3): turn(2, 4), ("oppo", 2): turn(7, 0), ("oppo", 3): turn(5, 0)}
    return SimpleNamespace(meta=SimpleNamespace(on_play=on_play), turns=turns)


def test_board_logs_the_able_attackers_apart_from_the_end_board():
    # On the play the opponent's turn 2 precedes user turn 3; on the draw, its turn 3 does.
    assert cli._board(fake_game(True), 3) == {"board": [2, 4], "attackers": 7}
    assert cli._board(fake_game(False), 3) == {"board": [2, 4], "attackers": 5}
    # Turn 1 on the play has no opponent turn before it, and a turn the record lacks has no board.
    assert cli._board(fake_game(True), 1) == {"board": None, "attackers": None}
    assert cli._board(fake_game(False), 4) == {"board": None, "attackers": None}


def test_the_turn_that_ran_out_keeps_its_time_and_the_rest_are_marked_skipped(
    tmp_path, monkeypatch
):
    data = build_data_dir(tmp_path, [qualifying_row(**DECK)])
    cands = [{"game_key": "d1:1:1", "turn": n, "rebuild_notes": []} for n in (3, 4, 5)]
    write_candidates(data, cands)
    monkeypatch.setattr("wtp.cli.rebuilt_gaps", lambda *a, **k: ())
    monkeypatch.setattr("wtp.cli.recorded_turn", lambda *a: SimpleNamespace(lands=()))

    def line(k: int) -> Verdict:
        time.sleep(0.05)
        return slow_once(1)

    stub_run(monkeypatch, line)
    rows, _ = run_expert_lines(data)
    ran, *skipped = rows
    assert ran["detail"] is None and ran["seconds"] >= 0.05
    assert [r["detail"] for r in skipped] == ["skipped"] * 2
    assert all(r["seconds"] < 0.05 for r in skipped)


def test_the_rest_of_a_too_slow_game_is_skipped(tmp_path, monkeypatch):
    data = build_data_dir(tmp_path, [qualifying_row(**DECK)])
    cands = [{"game_key": "d1:1:1", "turn": n, "rebuild_notes": []} for n in (3, 4, 5)]
    write_candidates(data, cands)
    # The synthetic record has no turns 4 and 5; the position and record checks aren't under test.
    monkeypatch.setattr("wtp.cli.rebuilt_gaps", lambda *a, **k: ())
    monkeypatch.setattr("wtp.cli.recorded_turn", lambda *a: SimpleNamespace(lands=()))
    log = stub_run(monkeypatch)
    run_expert_lines(data)
    normal_starts = log.count("start")
    log = stub_run(monkeypatch, slow_once)
    rows, _ = run_expert_lines(data)
    assert [r["reason"] for r in rows] == ["too_slow"] * 3
    assert len([c for c in log if c[0] == "line"]) == 1
    assert log.count("start") == normal_starts + 1


def test_game_seconds_sets_the_history_budget_too(tmp_path, monkeypatch):
    data = history_data(tmp_path)
    left: list[float | None] = []

    def answer(k: int, turns):
        d = forge._local.deadline
        left.append(None if d is None else d - time.monotonic())
        return {n: Rebuilt(None, {"turn": n}, 1, 2, 10) for n in turns}

    stub_history(monkeypatch, answer)
    run_history(data, "--game-seconds", "50")
    assert len(left) == 2 and all(v is not None and 0 < v <= 50 for v in left)
    assert forge._local.deadline is None


def test_game_seconds_sets_each_games_budget(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=3)
    seen: dict[str, list[float | None]] = {"line": [], "rebuild": [], "finish": []}

    def left() -> float | None:
        return None if forge._local.deadline is None else forge._local.deadline - time.monotonic()

    def line(k: int) -> Verdict:
        seen["line"].append(left())
        return slow_once(2)

    def rebuilt(k: int, turns):
        seen["rebuild"].append(left())
        return {n: Rebuilt(None, rebuilt_position(), 1, 5, 40) for n in turns}

    real_finish = cli._finish

    def finish(*a):
        seen["finish"].append(left())
        return real_finish(*a)

    monkeypatch.setattr("wtp.cli._finish", finish)
    for extra, low, high in ((["--game-seconds", "50"], 0, 50), ([], 1799, 1800)):
        stub_run(monkeypatch, line, rebuilt=rebuilt)
        for v in seen.values():
            v.clear()
        run_expert_lines(data, "--simple-only", *extra)
        assert seen["finish"] == [None] and forge._local.deadline is None
        recorded = [*seen["line"], *seen["rebuild"]]
        # `deadline - monotonic()` can round above the budget when no time has passed.
        assert len(recorded) == 6
        assert all(v is not None and low < v <= high + 1e-6 for v in recorded)
        second = seen["line"][1]
        assert second is not None and second > high - 1  # the second game got a fresh budget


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


def test_expert_lines_turns_runs_only_those(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path)
    log = stub_run(monkeypatch)
    turns, out = tmp_path / "turns.json", tmp_path / "scratch" / "rows.jsonl"
    turns.write_text(json.dumps({"d1:1:2": [3]}), encoding="utf-8")
    out.parent.mkdir()
    args = ["--turns", str(turns), "--out", str(out), "--seed", "4"]
    assert main(["expert-lines", "--set", "TST", "--data-dir", str(data), *args]) == 0
    (row,) = [json.loads(r) for r in out.read_text("utf-8").splitlines()]
    assert (row["game_key"], row["turn"], row["seed"], row["reason"]) == ("d1:1:2", 3, 4, "pinned")
    assert [e[1] for e in log if e[0] == "rebuild"] == ["d1:1:2"]
    # A scratch run must never touch the sample's rows.
    assert not paths.expert_lines_dir(data).exists()


def test_counter_fallback_pin_is_rechecked(tmp_path, monkeypatch):
    data = expert_lines_data(tmp_path, games=1)
    log = stub_run(monkeypatch)
    answers = iter([(END, KILLS), ("several", ())])

    def settle_outcomes(helper, game, n, position, outcomes, lk, seed, max_steps):
        log.append(("settle", n))
        return next(answers)

    def line(helper, position, rec, lk, seed, max_nodes, settle, **_):
        outcome, kills = settle(position, frozenset({END}))
        return Verdict("pinned", outcome, (0,), {}, 1, 1, PINNED_GRAPH, (), False,
                       "counter_fallback:several", (), kills)  # fmt: skip

    monkeypatch.setattr("wtp.cli.settle_outcomes", settle_outcomes)
    monkeypatch.setattr("wtp.cli.expert_line", line)
    (row,), _ = run_expert_lines(data, "--simple-only")
    # The fresh helper settled differently, so the pin rested on a nondeterministic replay.
    assert [e for e in log if e[0] == "settle"] == [("settle", 3)] * 2
    assert (row["reason"], row["detail"]) == ("nondeterministic", "counter_fallback:several")


def test_puzzles_ask_the_helper_for_steps(tmp_path, monkeypatch):
    builds: list = []
    puzzle_run(monkeypatch, tmp_path, puzzle_rows("g1"), builds=builds)
    assert builds[0][1]["steps"] is True


GIVEN = [{"card": 60, "color": "Green", "recorded": False}]
CHOICE = {"color": "Green"}


def test_a_given_color_reaches_the_row_and_the_check(tmp_path, monkeypatch):
    # The color's own start, the override and `color_given` come from the verdict; the fresh-helper
    # check asks for the same graph, so it carries the override too.
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch)
    green = rebuilt_position() | {"color": "Green"}

    def line(helper, position, rec, lk, seed, max_nodes, settle=None, **_):
        return Verdict("pinned", END, (0, 1), {}, 3, 2, PINNED_GRAPH, color_given=tuple(GIVEN),
                       choice_overrides=CHOICE, position=green)  # fmt: skip

    asked = []

    def build(position, seed, max_nodes, **kw):
        asked.append((position, kw["choice_overrides"]))
        return {k: v for k, v in PINNED_GRAPH.items() if k not in ("id", "ok")}

    monkeypatch.setattr("wtp.cli.expert_line", line)
    monkeypatch.setattr("wtp.cli.build_graph", build)
    priced = []
    monkeypatch.setattr(
        "wtp.cli.settle_mana",
        lambda *a, **k: (priced.append(k), Held(None, (), "ungraded:several"))[1],
    )
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert priced == [{"choice": CHOICE}]
    assert row["reason"] == "pinned"
    assert (row["position"], row["color_given"], row["choice_overrides"]) == (green, GIVEN, CHOICE)
    assert asked == [(green, CHOICE)]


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


def test_attack_at_reaches_the_row_only_when_the_record_leaves_two_maps(tmp_path, monkeypatch):
    maps = ({"5": 9, "6": "player"}, {"5": "player", "6": 9})
    data = expert_lines_data(tmp_path, games=1)
    stub_run(monkeypatch, line=lambda k: Verdict("pinned", END, (0, 1), {}, 3, 2, PINNED_GRAPH,
                                                 attack_at=maps))  # fmt: skip
    (row,), _ = run_expert_lines(data, "--simple-only")
    assert row["attack_at"] == [dict(m) for m in maps]
    plain = expert_lines_data(tmp_path / "plain", games=1)
    stub_run(monkeypatch)
    (row,), _ = run_expert_lines(plain, "--simple-only")
    assert "attack_at" not in row  # every other row stays byte-identical
