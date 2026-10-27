import json
import os
import sys
import time
from pathlib import Path

import pytest
from conftest import (
    game_row,
    write_abilities_csv,
    write_cards_csv,
    write_oracle_jsonl,
    write_replay,
)
from wtp import cli, paths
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


# Real card names, since the real helper loads them from Forge's card database.
REAL_CARDS = [
    (1, "TST", "Forest", "basic", "Land - Forest", 0),
    (2, "TST", "Swamp", "basic", "Land - Swamp", 0),
    (3, "TST", "Plains", "basic", "Land - Plains", 0),
    (60, "TST", "Grizzly Bears", "common", "Creature - Bear", 2),
    (61, "TST", "Attended Knight", "common", "Creature - Human Knight", 3),
    (62, "TTST", "Soldier", "token", "Creature - Soldier", 0),
]
REAL_ORACLE = [
    {"name": n, "mana_cost": "", "type_line": f"Basic Land — {n}", "oracle_text": "",
     "keywords": []} for n in ("Forest", "Swamp", "Plains")
] + [
    {"name": "Grizzly Bears", "mana_cost": "{1}{G}", "type_line": "Creature — Bear",
     "oracle_text": "", "keywords": []},
    {"name": "Attended Knight", "mana_cost": "{2}{W}", "type_line": "Creature — Human Knight",
     "oracle_text": "First strike\nWhen this creature enters, create a 1/1 white Soldier creature "
                    "token.", "keywords": ["First strike"]},
]  # fmt: skip


def _eot(side: str, n: int, hand: str, lands: str, creatures: str = "", oppo_lands: str = "2|2",
         olife: str = "20.0") -> dict[str, str]:  # fmt: skip
    p = f"{side}_turn_{n}_eot_"
    return {
        p + "user_cards_in_hand": hand,
        p + "user_lands_in_play": lands,
        p + "user_creatures_in_play": creatures,
        p + "oppo_lands_in_play": oppo_lands,
        p + "oppo_cards_in_hand": "6.0",
        p + "user_life": "20.0",
        p + "oppo_life": olife,
    }


def _real_turn(tmp_path, land: int, creature: int, deck: dict[str, int], **turn3: str) -> dict:
    """The expert's turn 3 on the play, through the expert-lines command and the real helper. They
    played a `land` on each turn, cast a `creature` on turn 3 (and a Grizzly Bears on turn 2 if
    `land` is a Forest); the opponent only played Swamps."""
    old = "60" if land == 1 else ""
    hand = f"{land}|{land}|{creature}" + (f"|{old}" if old else "")
    cols = {
        "opening_hand": f"{land}|{hand}",
        **{f"deck_{k}": str(v) for k, v in deck.items()},
        "user_turn_1_lands_played": str(land),
        **_eot("user", 1, hand, str(land), oppo_lands=""),
        "oppo_turn_1_lands_played": "2",
        **_eot("oppo", 1, hand, str(land), oppo_lands="2"),
        "user_turn_2_lands_played": str(land),
        "user_turn_2_creatures_cast": old,
        **_eot("user", 2, f"{land}|{creature}", f"{land}|{land}", old, oppo_lands="2"),
        "oppo_turn_2_lands_played": "2",
        **_eot("oppo", 2, f"{land}|{creature}", f"{land}|{land}", old),
        "user_turn_3_lands_played": str(land),
        "user_turn_3_creatures_cast": str(creature),
        **turn3,
    }
    data = build_data_dir_real(tmp_path, [game_row(**cols)])
    (paths.candidates_dir(data)).mkdir(parents=True)
    row = {"game_key": "d1:1:1", "turn": 3, "rebuild_notes": []}
    (paths.candidates_dir(data) / "TST.jsonl").write_text(json.dumps(row) + "\n", "utf-8")
    assert cli.main(["expert-lines", "--set", "TST", "--data-dir", str(data)]) == 0
    out = paths.expert_lines_dir(data) / "TST.jsonl"
    (result,) = [json.loads(r) for r in out.read_text("utf-8").splitlines()]
    return result


def build_data_dir_real(tmp_path, rows: list[dict[str, str]]):
    data = tmp_path / "data"
    paths.raw_dir(data).mkdir(parents=True)
    write_cards_csv(paths.cards_csv(data), REAL_CARDS)
    write_abilities_csv(paths.abilities_csv(data), [])
    write_oracle_jsonl(paths.oracle_file(data), REAL_ORACLE)
    write_replay(paths.replay_file("TST", data), rows)
    return data


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_pins_a_synthetic_turn(tmp_path):
    r = _real_turn(
        tmp_path,
        land=1,
        creature=60,
        deck={"Forest": 9, "Grizzly Bears": 4},
        user_turn_3_creatures_attacked="60",
        user_turn_3_creatures_unblocked="60",
        **_eot("user", 3, "", "1|1|1", "60|60", olife="18.0"),
    )
    assert r["reason"] == "pinned"
    # Nothing could block: every block declaration the attacking lines reach is overridden empty.
    assert r["block_overrides"] and all(o == {"blocks": {}} for o in r["block_overrides"].values())
    assert sorted(p["name"] for p in r["position"]["expert"]["battlefield"]) == [
        "Forest", "Forest", "Grizzly Bears",
    ]  # fmt: skip
    assert r["end"]["end"]["oppo_life"] == 18


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_token_names_match(tmp_path):
    # 17Lands names the token by its card row ("Soldier"); Forge's view says "Soldier Token".
    r = _real_turn(
        tmp_path,
        land=3,
        creature=61,
        deck={"Plains": 9, "Attended Knight": 4},
        **_eot("user", 3, "", "3|3|3", "61|62"),
    )
    assert r["reason"] == "pinned"
    assert r["end"]["end"]["user_battlefield"] == [
        "Attended Knight", "Plains", "Plains", "Plains", "Soldier",
    ]  # fmt: skip
