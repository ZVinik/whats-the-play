import json
import os
import sys
import time
from pathlib import Path

import pytest
from wtp import cli
from wtp.forge import ForgeHelper, HelperError, build_graph, missing_cards

FAKE = Path(__file__).with_name("fake_helper.py")


@pytest.fixture
def fake():
    def make(mode: str, *args: str, timeout: float = 10.0) -> ForgeHelper:
        return ForgeHelper([sys.executable, "-I", str(FAKE), mode, *args], Path.cwd(), timeout)

    return make


def test_request_round_trip(fake):
    with fake("echo") as h:
        assert h.request("ping") == {"id": 1, "ok": True, "forge": "fake"}
        assert h.request("ping")["id"] == 2


def test_error_reply_raises_with_code(fake):
    with fake("error") as h, pytest.raises(HelperError) as e:
        h.request("check_cards", names=[])
    assert e.value.code == "unknown_card"


def test_hung_helper_times_out(fake):
    with fake("hang", timeout=1) as h:
        proc = h._proc
        start = time.monotonic()
        with pytest.raises(HelperError) as e:
            h.request("ping")
        assert e.value.code == "helper_died"
        assert time.monotonic() - start < 3
        assert proc.poll() is not None


def test_dead_helper_raises(fake):
    with fake("die") as h, pytest.raises(HelperError) as e:
        h.request("ping")
        h.request("ping")  # the first write can race the exit; the second cannot succeed
    assert e.value.code == "helper_died"


@pytest.mark.parametrize("mode", ["garbage", "badid", "nook", "noerror"])
def test_bad_reply_kills_helper(fake, mode):
    with fake(mode) as h:
        proc = h._proc
        with pytest.raises(HelperError) as e:
            h.request("ping")
        assert e.value.code == "helper_died"
        assert proc.poll() is not None


def test_request_after_exit_is_helper_died(fake):
    h = fake("echo")
    with h:
        pass
    with pytest.raises(HelperError) as e:
        h.request("ping")
    assert e.value.code == "helper_died"


def test_missing_cards_sends_names(fake):
    with fake("echo", "Bear") as h:
        assert missing_cards(h, ["Bear", "Forest"]) == ["Bear"]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_ping_and_coverage():
    with ForgeHelper() as h:
        assert h.request("ping")["ok"]
        assert missing_cards(h, ["Grizzly Bears", "Not A Real Card"]) == ["Not A Real Card"]


def _sequential(fake, *root_options: str):
    """A helper factory handing out one fake per call, checking each earlier process has exited."""
    made: list[ForgeHelper] = []

    def factory() -> ForgeHelper:
        assert all(h._proc.poll() is not None for h in made)
        made.append(fake("graph", root_options[len(made)]))
        return made[-1]

    return factory, made


def test_build_graph_verifies_with_a_second_process(fake):
    factory, made = _sequential(fake, "1", "1")
    graph = build_graph({"turn": 1}, seed=7, helper_factory=factory)
    assert len(made) == 2
    assert graph["request"] == {"position": {"turn": 1}, "seed": 7, "max_nodes": 5000}
    assert graph["root_options"] == 1
    assert "id" not in graph and "ok" not in graph


def test_build_graph_sends_cap_and_overrides(fake):
    factory, _ = _sequential(fake, "1")
    overrides = {"ab12": {"blocks": {"3": [4]}}}
    graph = build_graph({}, 2, 9, overrides, verify=False, helper_factory=factory)
    assert graph["request"] == {
        "position": {},
        "seed": 2,
        "max_nodes": 9,
        "block_overrides": overrides,
    }


def test_build_graph_without_verify_uses_one_process(fake):
    factory, made = _sequential(fake, "1")
    assert build_graph({"turn": 1}, seed=7, verify=False, helper_factory=factory)["status"]
    assert len(made) == 1


def test_nondeterminism_raises(fake):
    factory, _ = _sequential(fake, "1", "2")
    with pytest.raises(HelperError) as e:
        build_graph({"turn": 1}, seed=7, helper_factory=factory)
    assert e.value.code == "nondeterministic"


def test_graph_cli_writes_file(tmp_path, fake, monkeypatch, capsys):
    factory, made = _sequential(fake, "1", "1")
    monkeypatch.setattr(cli, "ForgeHelper", factory)
    pos, out = tmp_path / "pos.json", tmp_path / "graph.json"
    pos.write_text(json.dumps({"turn": 1, "expert": {"life": 20}}), encoding="utf-8")
    assert cli.main(["graph", str(pos), "--seed", "3", "--out", str(out)]) == 0
    assert json.loads(out.read_text(encoding="utf-8"))["request"]["seed"] == 3
    err = capsys.readouterr().err
    assert "complete" in err and "2 nodes" in err
    assert len(made) == 2


def test_graph_cli_reports_nondeterminism(tmp_path, fake, monkeypatch, capsys):
    factory, _ = _sequential(fake, "1", "2")
    monkeypatch.setattr(cli, "ForgeHelper", factory)
    pos, out = tmp_path / "pos.json", tmp_path / "graph.json"
    pos.write_text("{}", encoding="utf-8")
    assert cli.main(["graph", str(pos), "--seed", "3", "--out", str(out)]) == 1
    assert "nondeterministic" in capsys.readouterr().err
    assert not out.exists()


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_graph_bears():
    forests = [{"id": i, "name": "Forest"} for i in (1, 2)]
    expert = {"life": 20, "battlefield": forests, "hand": [{"id": 3, "name": "Grizzly Bears"}]}
    graph = build_graph({"turn": 3, "expert": expert, "opponent": {"life": 20}}, seed=1)
    assert (graph["status"], len(graph["nodes"]), graph["root_options"]) == ("complete", 4, 2)
