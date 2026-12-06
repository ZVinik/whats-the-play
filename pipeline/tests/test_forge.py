import ctypes
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
import wtp
from conftest import (
    game_row,
    write_abilities_csv,
    write_cards_csv,
    write_oracle_jsonl,
    write_replay,
)
from wtp import cli, forge, paths
from wtp.cards import AbilityDb, CardDb
from wtp.filters import Lookups
from wtp.forge import ForgeHelper, HelperError, TooSlow, build_graph, deadline, missing_cards
from wtp.history import rebuild_game
from wtp.matching import card_abilities, normalise
from wtp.oracle import OracleDb
from wtp.replay import iter_games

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


windows_only = pytest.mark.skipif(os.name != "nt", reason="the javapath launcher is Windows-only")

OWNER = """
import sys, time
sys.path.insert(0, sys.argv[1])
from pathlib import Path
from wtp.forge import ForgeHelper
h = ForgeHelper([sys.executable, "-I", sys.argv[2], "spawn"], Path.cwd()).__enter__()
print(h.request("ping")["child"], flush=True)
time.sleep(60)
"""


def _watch(pid: int) -> int:
    # SYNCHRONIZE on the live grandchild, so a reused pid can't fool _gone.
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
    kernel32.OpenProcess.restype = ctypes.c_void_p
    handle = kernel32.OpenProcess(0x00100000, False, pid)
    assert handle
    return handle


def _gone(handle: int, within: float = 5) -> bool:
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
    kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    done = kernel32.WaitForSingleObject(handle, int(within * 1000)) == 0
    kernel32.CloseHandle(handle)
    return done


def _times_out_once(wait):
    # How the 5 s grace wait expires, so __exit__ takes its kill fallback.
    calls = []

    def wrapper(*args, **kwargs):
        if not calls:
            calls.append(1)
            raise subprocess.TimeoutExpired("fake", 5)
        return wait(*args, **kwargs)

    return wrapper


@windows_only
def test_a_killed_helper_takes_its_children(fake):
    with fake("spawn", timeout=1) as h:
        child = _watch(h.request("ping")["child"])
        h._die("test")
    assert _gone(child)


@windows_only
def test_exit_fallback_takes_its_children(fake, monkeypatch):
    h = fake("spawn")
    with h:
        child = _watch(h.request("ping")["child"])
        monkeypatch.setattr(h._proc, "wait", _times_out_once(h._proc.wait))
    assert _gone(child)


@windows_only
def test_normal_exit_takes_its_children(fake):
    with fake("spawn-exit") as h:
        child = _watch(h.request("ping")["child"])
    assert _gone(child)


@windows_only
def test_helpers_die_with_python(tmp_path):
    # A Python that owns a helper is killed outright, as a closed terminal or a stopped run does.
    script = tmp_path / "owner.py"
    script.write_text(OWNER, encoding="utf-8")
    src = Path(wtp.__file__).parents[1]  # this checkout, not the editable install
    argv = [sys.executable, "-I", str(script), str(src), str(FAKE)]
    owner = subprocess.Popen(argv, stdout=subprocess.PIPE, text=True)
    assert owner.stdout
    child = _watch(int(owner.stdout.readline()))
    owner.kill()
    owner.wait()
    assert _gone(child)


@windows_only
def test_a_killed_helper_exits_quietly(fake):
    # _die then __exit__ (every restart path does both) must not close the job twice.
    h = fake("spawn")
    h.__enter__()
    h._die("test")
    with fake("echo") as other:
        h.__exit__(None, None, None)
        assert other.request("ping")["ok"]


def soon(seconds: float) -> float:
    return time.monotonic() + seconds


def test_deadline_stops_a_slow_request(fake):
    with fake("hang", timeout=10) as h, deadline(soon(1)):
        proc, start = h._proc, time.monotonic()
        with pytest.raises(TooSlow):
            h.request("ping")
        assert time.monotonic() - start < 3
        assert proc.poll() is not None


def test_a_spent_deadline_sends_nothing(fake):
    with fake("echo") as h:
        with deadline(soon(0)), pytest.raises(TooSlow):
            h.request("ping")
        assert h.request("ping")["ok"]  # outside the budget the helper still answers


def test_deadlines_nest_and_restore(fake):
    with fake("echo") as h, deadline(soon(0)):
        with deadline(soon(60)):
            assert h.request("ping")["ok"]
        with pytest.raises(TooSlow):
            h.request("ping")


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


PASSAGE_TEXT = (
    "{T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto "
    "the battlefield tapped, then shuffle. You may behold an Elf. If you do, untap that land."
)

# Real card names, since the real helper loads them from Forge's card database.
REAL_CARDS = [
    (1, "TST", "Forest", "basic", "Land - Forest", 0),
    (2, "TST", "Swamp", "basic", "Land - Swamp", 0),
    (3, "TST", "Plains", "basic", "Land - Plains", 0),
    (4, "TST", "Mountain", "basic", "Land - Mountain", 0),
    (5, "TST", "Island", "basic", "Land - Island", 0),
    (60, "TST", "Grizzly Bears", "common", "Creature - Bear", 2),
    (61, "TST", "Attended Knight", "common", "Creature - Human Knight", 3),
    (63, "TST", "Battlegrowth", "common", "Instant", 1),
    (64, "TST", "Evolving Wilds", "common", "Land", 0),
    (65, "TST", "Elven Passage", "common", "Land", 0),
    (66, "TST", "Llanowar Elves", "common", "Creature - Elf Druid", 1),
    (67, "TST", "Gray Ogre", "common", "Creature - Ogre", 3),
    (68, "TST", "Stir Up Trouble", "common", "Sorcery", 1),
    (69, "TST", "Banisher Priest", "uncommon", "Creature - Human Cleric", 3),
    (70, "TST", "Shore Up", "common", "Instant", 1),
    (71, "TST", "Ajani's Pridemate", "uncommon", "Creature - Cat Soldier", 2),
    (72, "TST", "Chaplain's Blessing", "common", "Sorcery", 1),
    (73, "TST", "Frozen Shade", "common", "Creature - Shade", 3),
    (74, "TST", "Magnificent End", "common", "Instant", 5),
    (62, "TTST", "Soldier", "token", "Creature - Soldier", 0),
]
REAL_ORACLE = [
    {"name": n, "mana_cost": "", "type_line": f"Basic Land — {n}", "oracle_text": "",
     "keywords": []} for n in ("Forest", "Swamp", "Plains", "Mountain", "Island")
] + [
    {"name": "Grizzly Bears", "mana_cost": "{1}{G}", "type_line": "Creature — Bear",
     "oracle_text": "", "keywords": []},
    {"name": "Attended Knight", "mana_cost": "{2}{W}", "type_line": "Creature — Human Knight",
     "oracle_text": "First strike\nWhen this creature enters, create a 1/1 white Soldier creature "
                    "token.", "keywords": ["First strike"]},
    {"name": "Battlegrowth", "mana_cost": "{G}", "type_line": "Instant",
     "oracle_text": "Put a +1/+1 counter on target creature.", "keywords": []},
    {"name": "Evolving Wilds", "mana_cost": "", "type_line": "Land",
     "oracle_text": "{T}, Sacrifice this land: Search your library for a basic land card, put it "
                    "onto the battlefield tapped, then shuffle.", "keywords": []},
    {"name": "Elven Passage", "mana_cost": "", "type_line": "Land",
     "oracle_text": PASSAGE_TEXT, "keywords": []},
    {"name": "Llanowar Elves", "mana_cost": "{G}", "type_line": "Creature — Elf Druid",
     "oracle_text": "{T}: Add {G}.", "keywords": []},
    {"name": "Gray Ogre", "mana_cost": "{2}{R}", "type_line": "Creature — Ogre",
     "oracle_text": "", "keywords": []},
    {"name": "Stir Up Trouble", "mana_cost": "{B}", "type_line": "Sorcery",
     "oracle_text": "As an additional cost to cast this spell, sacrifice an artifact or creature "
                    "or pay {4}.\nDestroy target creature.", "keywords": []},
    {"name": "Banisher Priest", "mana_cost": "{1}{W}{W}", "type_line": "Creature — Human Cleric",
     "oracle_text": "When Banisher Priest enters, exile target creature an opponent controls until "
                    "Banisher Priest leaves the battlefield.", "keywords": []},
    {"name": "Shore Up", "mana_cost": "{U}", "type_line": "Instant",
     "oracle_text": "Target creature you control gets +1/+1 and gains hexproof until end of turn. "
                    "Untap it. (It can't be the target of spells or abilities your opponents "
                    "control.)", "keywords": []},
    {"name": "Ajani's Pridemate", "mana_cost": "{1}{W}", "type_line": "Creature — Cat Soldier",
     "oracle_text": "Whenever you gain life, put a +1/+1 counter on Ajani's Pridemate.",
     "keywords": []},
    {"name": "Chaplain's Blessing", "mana_cost": "{W}", "type_line": "Sorcery",
     "oracle_text": "You gain 5 life.", "keywords": []},
    {"name": "Frozen Shade", "mana_cost": "{2}{B}", "type_line": "Creature — Shade",
     "oracle_text": "{B}: Frozen Shade gets +1/+1 until end of turn.", "keywords": []},
    {"name": "Magnificent End", "mana_cost": "{4}{W}", "type_line": "Instant",
     "oracle_text": "This spell costs {3} less to cast if it targets a tapped creature.\n"
                    "Magnificent End deals 5 damage to target creature.", "keywords": []},
]  # fmt: skip


def _expert_lines(tmp_path, cols: dict[str, str], turn: int, abilities=()) -> dict:
    """The expert-lines row for user turn `turn` of a one-game replay, through the real helper."""
    data = build_data_dir_real(tmp_path, [game_row(**cols)], abilities)
    (paths.candidates_dir(data)).mkdir(parents=True)
    row = {"game_key": "d1:1:1", "turn": turn, "rebuild_notes": []}
    (paths.candidates_dir(data) / "TST.jsonl").write_text(json.dumps(row) + "\n", "utf-8")
    assert cli.main(["expert-lines", "--set", "TST", "--data-dir", str(data)]) == 0
    out = paths.expert_lines_dir(data) / "TST.jsonl"
    (result,) = [json.loads(r) for r in out.read_text("utf-8").splitlines()]
    return result


def _real_turn(tmp_path, land: int, creature: int, deck: dict[str, int], **turn3: str) -> dict:
    """The expert's turn 3 on the play. They played a `land` on each turn, cast a `creature` on
    turn 3 (and a Grizzly Bears on turn 2 if `land` is a Forest); the opponent only played
    Mountains."""
    lands, c, old = str(land), str(creature), "60" if land == 1 else ""

    def ids(k: int, *more: str) -> str:
        return "|".join([lands] * k + [m for m in more if m])

    cols = {
        "opening_hand": ids(5, c, old or lands),
        **{f"deck_{k}": str(v) for k, v in deck.items()},
        **_quiet("user", 1, ids(4, c, old or lands), 1, 0, land=lands, lands_played=lands),
        **_quiet("oppo", 1, ids(4, c, old or lands), 1, 1, land=lands, lands_played="4"),
        **_quiet("user", 2, ids(4 if old else 5, c), 2, 1, old, land=lands, cards_drawn=lands,
                 lands_played=lands, creatures_cast=old),
        **_quiet("oppo", 2, ids(4 if old else 5, c), 2, 2, old, land=lands, lands_played="4"),
        **_quiet("user", 3, ids(4 if old else 5), 3, 2, land=lands, cards_drawn=lands,
                 lands_played=lands, creatures_cast=c, **turn3),
    }  # fmt: skip
    return _expert_lines(tmp_path, cols, 3)


def build_data_dir_real(tmp_path, rows: list[dict[str, str]], abilities=()):
    data = tmp_path / "data"
    paths.raw_dir(data).mkdir(parents=True)
    write_cards_csv(paths.cards_csv(data), REAL_CARDS)
    write_abilities_csv(paths.abilities_csv(data), list(abilities))
    write_oracle_jsonl(paths.oracle_file(data), REAL_ORACLE)
    write_replay(paths.replay_file("TST", data), rows)
    return data


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_label_ability_normalises_to_the_oracle_text(tmp_path):
    # matching.option_progress prefers the logged text equal to the label's own ability, which
    # only works if Forge's ability text normalises like the oracle line or its effect.
    data = build_data_dir_real(tmp_path, [])
    lk = Lookups.load(
        "TST",
        CardDb.from_csv(paths.cards_csv(data)),
        AbilityDb.from_csv(paths.abilities_csv(data)),
        OracleDb.from_jsonl_gz(paths.oracle_file(data)),
    )
    battlefield = [{"id": 1, "name": "Swamp"}, {"id": 2, "name": "Frozen Shade"}]
    expert = {"life": 20, "hand": [], "battlefield": battlefield}
    graph = build_graph({"turn": 3, "expert": expert, "opponent": {"life": 20}}, seed=1)
    (ability,) = {
        o["label"]["ability"]
        for n in graph["nodes"]
        for o in n["options"]
        if o["label"].get("action") == "activate"
    }
    assert normalise(ability, "Frozen Shade") in card_abilities("Frozen Shade", lk)[0]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_pins_a_synthetic_turn(tmp_path):
    r = _real_turn(
        tmp_path,
        land=1,
        creature=60,
        deck={"Forest": 9, "Grizzly Bears": 4},
        creatures_attacked="60",
        creatures_unblocked="60",
        eot_user_creatures_in_play="60|60",
        eot_oppo_life="18.0",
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
        eot_user_creatures_in_play="61|62",
    )
    assert r["reason"] == "pinned"
    assert r["end"]["end"]["user_battlefield"] == [
        "Attended Knight", "Plains", "Plains", "Plains", "Soldier",
    ]  # fmt: skip


def _quiet(side: str, n: int, hand: str, forests: int, mountains: int, bears: str = "",
           land: str = "1", expert_lands: str | None = None, oppo_land: str = "4",
           **plays: str) -> dict[str, str]:  # fmt: skip
    """One turn's columns: the expert has `forests` of their `land` (or the IDs `expert_lands`),
    the opponent `mountains` of their `oppo_land`."""
    p = f"{side}_turn_{n}_"
    eot = {
        "eot_user_cards_in_hand": hand,
        "eot_user_lands_in_play": "|".join([land] * forests)
        if expert_lands is None
        else expert_lands,
        "eot_user_creatures_in_play": bears,
        "eot_oppo_lands_in_play": "|".join([oppo_land] * mountains),
        "eot_oppo_cards_in_hand": "7.0",
        "eot_user_life": "20.0",
        "eot_oppo_life": "20.0",
    }
    return {p + k: v for k, v in (eot | plays).items()}


def _rebuild(tmp_path, cols: dict[str, str], turn: int, abilities=(), calls=None):
    data = build_data_dir_real(tmp_path, [game_row(**cols)], abilities)
    lk = Lookups.load(
        "TST",
        CardDb.from_csv(paths.cards_csv(data)),
        AbilityDb.from_csv(paths.abilities_csv(data)),
        OracleDb.from_jsonl_gz(paths.oracle_file(data)),
    )
    (g,) = iter_games(paths.replay_file("TST", data))
    with ForgeHelper() as h:
        return rebuild_game(h if calls is None else _Recording(h, calls), g, [turn], lk, 1, 3000)[
            turn
        ]


class _Recording:
    """A helper that notes each request's command and the game turn of its position."""

    def __init__(self, helper: ForgeHelper, calls: list[tuple[str, int]]):
        self.helper, self.calls = helper, calls

    def request(self, cmd: str, **fields) -> dict:
        self.calls.append((cmd, fields["position"]["turn"]))
        return self.helper.request(cmd, **fields)


def _mana_left_up(shore_up: bool) -> dict[str, str]:
    """On the play: Forest, Forest, Island, then Grizzly Bears on user turn 3, payable leaving
    the Island or a Forest up. With `shore_up`, the expert casts Shore Up ({U}) on the Bears on
    the opponent's turn 3."""
    held = "|70"
    cast, after = ({"user_instants_sorceries_cast": "70"}, "") if shore_up else ({}, held)
    return {
        "opening_hand": "1|1|1|1|5|60|70",
        "deck_Forest": "16", "deck_Island": "1", "deck_Grizzly Bears": "1", "deck_Shore Up": "1",
        **_quiet("user", 1, "1|1|1|5|60" + held, 1, 0, lands_played="1"),
        **_quiet("oppo", 1, "1|1|1|5|60" + held, 1, 1, lands_played="4"),
        **_quiet("user", 2, "1|1|1|5|60" + held, 2, 1, cards_drawn="1", lands_played="1"),
        **_quiet("oppo", 2, "1|1|1|5|60" + held, 2, 2, lands_played="4"),
        **_quiet("user", 3, "1|1|1|1" + held, 0, 2, "60", expert_lands="1|1|5", cards_drawn="1",
                 lands_played="5", creatures_cast="60"),
        **_quiet("oppo", 3, "1|1|1|1" + after, 0, 3, "60", expert_lands="1|1|5",
                 lands_played="4", **cast),
        **_quiet("user", 4, "1|1|1|1" + after, 0, 3, "60", expert_lands="1|1|1|5",
                 cards_drawn="1", lands_played="1"),
    }  # fmt: skip


# Game turns of user turn 3 and opponent turn 3 on the play.
USER_3, OPPO_3 = 5, 6


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_keeps_the_mana_left_up(tmp_path):
    """Review Focus 1: leaving the Island up and leaving a Forest up are two histories, and only
    the one that left the Island up can cast Shore Up on the opponent's turn."""
    calls: list[tuple[str, int]] = []
    r = _rebuild(tmp_path, _mana_left_up(True), 4, calls=calls)
    assert (r.reason, r.histories) == (None, 1)
    assert calls.count(("export", USER_3)) == 2
    assert calls.count(("export", OPPO_3)) == 1


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_land_profiles_merge_when_the_expert_has_no_plays(tmp_path):
    """Without the instant, which land the expert left up can't matter on the opponent's turn:
    its two starts are one root, so one history is replayed and exported."""
    calls: list[tuple[str, int]] = []
    r = _rebuild(tmp_path, _mana_left_up(False), 4, calls=calls)
    assert (r.reason, r.histories) == (None, 1)
    assert calls.count(("export", USER_3)) == 2
    assert calls.count(("export", OPPO_3)) == 1


# On the play: Forest; Forest and Grizzly Bears; Battlegrowth on the Bears. The opponent plays a
# Mountain each turn. No 17Lands column records the counter; only the replay knows it.
COUNTER_GAME = {
    "opening_hand": "1|1|1|1|1|60|63",
    "deck_Forest": "16", "deck_Grizzly Bears": "2", "deck_Battlegrowth": "2",
    **_quiet("user", 1, "1|1|1|1|60|63", 1, 0, lands_played="1"),
    **_quiet("oppo", 1, "1|1|1|1|60|63", 1, 1, lands_played="4"),
    **_quiet("user", 2, "1|1|1|1|63", 2, 1, "60", cards_drawn="1", lands_played="1",
             creatures_cast="60"),
    **_quiet("oppo", 2, "1|1|1|1|63", 2, 2, "60", lands_played="4"),
    **_quiet("user", 3, "1|1|1|1|1", 2, 2, "60", cards_drawn="1",
             user_instants_sorceries_cast="63"),
}  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_rebuilds_a_counter(tmp_path):
    cols = {
        **COUNTER_GAME,
        **_quiet("oppo", 3, "1|1|1|1|1", 2, 3, "60", lands_played="4"),
        **_quiet("user", 4, "1|1|1|1|1", 3, 3, "60", cards_drawn="1", lands_played="1"),
    }
    r = _rebuild(tmp_path, cols, 4)
    assert (r.reason, r.histories, r.turns) == (None, 1, 6)
    assert r.position is not None
    (bears,) = [c for c in r.position["expert"]["battlefield"] if c["name"] == "Grizzly Bears"]
    assert bears.get("counters") == {"P1P1": 1} and not bears.get("sick")


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_rebuild_is_deterministic_across_a_restart(tmp_path):
    """A long-lived helper carries Forge's globals (card IDs, the RNG) from game to game; the
    rebuilt position must come out byte-identical on a fresh one."""
    later = {
        **_quiet("oppo", 3, "1|1|1|1|1", 2, 3, "60", lands_played="4"),
        **_quiet("user", 4, "1|1|1|1|1", 3, 3, "60", cards_drawn="1", lands_played="1"),
    }
    rows = [game_row(**COUNTER_GAME), game_row(game_number="2", **COUNTER_GAME, **later)]
    data = build_data_dir_real(tmp_path, rows)
    lk = Lookups.load(
        "TST",
        CardDb.from_csv(paths.cards_csv(data)),
        AbilityDb.from_csv(paths.abilities_csv(data)),
        OracleDb.from_jsonl_gz(paths.oracle_file(data)),
    )
    warm, g = iter_games(paths.replay_file("TST", data))

    def position(h: ForgeHelper) -> bytes:
        r = rebuild_game(h, g, [4], lk, 1, 3000)[4]
        assert r.reason is None, r.reason
        return json.dumps(r.position, sort_keys=True).encode()

    with ForgeHelper() as h:
        assert rebuild_game(h, warm, [3], lk, 1, 3000)[3].reason is None
        used = position(h)
    with ForgeHelper() as h:
        assert position(h) == used


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_pins_a_turn_with_a_counter(tmp_path):
    """3a rejected this turn for the counter. The opponent casts a Gray Ogre, which doesn't block
    the 3/3 Bears; only the counter makes the 3 damage."""
    ogre = {"eot_oppo_creatures_in_play": "67", "eot_oppo_cards_in_hand": "6.0"}
    cols = {
        **COUNTER_GAME,
        **_quiet("oppo", 3, "1|1|1|1|1", 2, 3, "60", lands_played="4", creatures_cast="67",
                 **ogre),
        **_quiet("user", 4, "1|1|1|1|1", 3, 3, "60", cards_drawn="1", lands_played="1",
                 creatures_attacked="60", creatures_unblocked="60", eot_oppo_life="17.0", **ogre),
    }  # fmt: skip
    r = _expert_lines(tmp_path, cols, 4)
    assert (r["reason"], r["histories"], r["history_turns"]) == ("pinned", 1, 6)
    assert r["end"]["end"]["oppo_life"] == 17


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_rebuilds_an_opponent_fetch(tmp_path):
    """The opponent plays Evolving Wilds and cracks it for the Mountain the record shows arriving.
    Their library is placeholders, so the search can only find the Mountain the reveal names."""
    crack = (
        "{oT}, Sacrifice CARDNAME: Search your library for a basic land card, put it onto the "
        "battlefield tapped, then shuffle."
    )
    cols = {
        "opening_hand": "1|1|1|1|1|60|63",
        "deck_Forest": "16", "deck_Grizzly Bears": "2", "deck_Battlegrowth": "2",
        **_quiet("user", 1, "1|1|1|1|60|63", 1, 0, lands_played="1"),
        **_quiet("oppo", 1, "1|1|1|1|60|63", 1, 1, lands_played="64", oppo_abilities="900"),
        **_quiet("user", 2, "1|1|1|1|60|63", 2, 1, cards_drawn="1", lands_played="1"),
    }  # fmt: skip
    r = _rebuild(tmp_path, cols, 2, [(900, crack)])
    assert (r.reason, r.histories, r.turns) == (None, 1, 2)
    assert r.position is not None
    assert [c.get("name") for c in r.position["opponent"]["battlefield"]] == ["Mountain"]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_rebuilds_an_elven_passage_crack(tmp_path):
    """The expert cracks Elven Passage with an Elf in hand. Beholding it or not differs only in
    whether the fetched Forest is untapped, which the merge key ignores: one history."""
    crack = PASSAGE_TEXT.replace("{T}", "{oT}").replace("this land", "CARDNAME")
    life = {"eot_user_life": "19.0"}
    cols = {
        "opening_hand": "65|66|1|1|1|60|63",
        "deck_Forest": "16", "deck_Elven Passage": "1", "deck_Llanowar Elves": "2",
        "deck_Grizzly Bears": "2", "deck_Battlegrowth": "2",
        **_quiet("user", 1, "66|1|1|1|60|63", 1, 0, lands_played="65", user_abilities="900",
                 **life),
        **_quiet("oppo", 1, "66|1|1|1|60|63", 1, 1, lands_played="4", **life),
        **_quiet("user", 2, "66|1|1|1|60|63", 2, 1, cards_drawn="1", lands_played="1", **life),
    }  # fmt: skip
    r = _rebuild(tmp_path, cols, 2, [(900, crack)])
    assert (r.reason, r.histories, r.turns) == (None, 1, 2)
    assert r.position is not None
    assert [c.get("name") for c in r.position["expert"]["battlefield"]] == ["Forest"]
    assert r.position["expert"]["life"] == 19


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_rebuilds_an_alternative_additional_cost(tmp_path):
    """On turn 4 the expert has five mana, Llanowar Elves and Grizzly Bears, and casts Stir Up
    Trouble on the opponent's Gray Ogre. Paying {4} or sacrificing the Elves are histories too;
    only sacrificing the Bears ends the turn as the record does."""
    ogre = {"eot_oppo_creatures_in_play": "67", "eot_oppo_cards_in_hand": "6.0"}
    six = {"eot_oppo_cards_in_hand": "6.0"}
    cols = {
        "opening_hand": "1|1|2|2|66|60|68", "num_turns": "5",
        "deck_Forest": "8", "deck_Swamp": "8", "deck_Llanowar Elves": "1",
        "deck_Grizzly Bears": "1", "deck_Stir Up Trouble": "1",
        **_quiet("user", 1, "1|2|2|60|68", 1, 0, "66", lands_played="1", creatures_cast="66"),
        **_quiet("oppo", 1, "1|2|2|60|68", 1, 1, "66", lands_played="4"),
        **_quiet("user", 2, "2|2|2|68", 2, 1, "66|60", cards_drawn="2", lands_played="1",
                 creatures_cast="60"),
        **_quiet("oppo", 2, "2|2|2|68", 2, 2, "66|60", lands_played="4"),
        **_quiet("user", 3, "2|2|2|68", 2, 2, "66|60", cards_drawn="2", lands_played="2",
                 eot_user_lands_in_play="1|1|2"),
        **_quiet("oppo", 3, "2|2|2|68", 2, 3, "66|60", lands_played="4", creatures_cast="67",
                 eot_user_lands_in_play="1|1|2", **ogre),
        **_quiet("user", 4, "2|2|2", 2, 3, "66", cards_drawn="2", lands_played="2",
                 user_instants_sorceries_cast="68", eot_user_lands_in_play="1|1|2|2", **six),
        **_quiet("oppo", 4, "2|2|2", 2, 4, "66", lands_played="4",
                 eot_user_lands_in_play="1|1|2|2", **six),
        **_quiet("user", 5, "2|2|2", 2, 4, "66", cards_drawn="2", lands_played="2",
                 eot_user_lands_in_play="1|1|2|2|2", **six),
    }  # fmt: skip
    r = _rebuild(tmp_path, cols, 5)
    assert (r.reason, r.histories, r.turns) == (None, 1, 8)
    assert r.position is not None
    e, o = r.position["expert"], r.position["opponent"]
    assert sorted(c["name"] for c in e["battlefield"]) == [
        "Forest", "Forest", "Llanowar Elves", "Swamp", "Swamp",
    ]  # fmt: skip
    assert sorted(c["name"] for c in e["graveyard"]) == ["Grizzly Bears", "Stir Up Trouble"]
    assert [c["name"] for c in o["graveyard"]] == ["Gray Ogre"]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_rebuilds_an_until_leaves_exile(tmp_path):
    """On the play, the expert plays a Plains each turn and casts Banisher Priest on turn 3, which
    exiles the Grizzly Bears the opponent cast on their turn 2 until the Priest leaves."""
    hand, priest, six = "3|3|3|3|3|69", {"bears": "69"}, {"eot_oppo_cards_in_hand": "6.0"}

    def forests(n: int) -> dict[str, str]:
        return {"eot_oppo_lands_in_play": "|".join(["1"] * n)}

    cols = {
        "opening_hand": "3|3|3|3|3|3|69",
        "deck_Plains": "16", "deck_Banisher Priest": "1",
        **_quiet("user", 1, hand, 1, 0, land="3", lands_played="3"),
        **_quiet("oppo", 1, hand, 1, 0, land="3", lands_played="1", **forests(1)),
        **_quiet("user", 2, hand, 2, 0, land="3", cards_drawn="3", lands_played="3", **forests(1)),
        **_quiet("oppo", 2, hand, 2, 0, land="3", lands_played="1", creatures_cast="60",
                 eot_oppo_creatures_in_play="60", **forests(2), **six),
        **_quiet("user", 3, "3|3|3|3|3", 3, 0, land="3", cards_drawn="3", lands_played="3",
                 creatures_cast="69", **priest, **forests(2), **six),
        **_quiet("oppo", 3, "3|3|3|3|3", 3, 0, land="3", lands_played="1", **priest,
                 **forests(3), **six),
        **_quiet("user", 4, "3|3|3|3|3", 4, 0, land="3", cards_drawn="3", lands_played="3",
                 **priest, **forests(3), **six),
    }  # fmt: skip
    r = _rebuild(tmp_path, cols, 4)
    assert (r.reason, r.histories, r.turns) == (None, 1, 6)
    assert r.position is not None
    (bears,) = r.position["opponent"]["exile"]
    (host,) = [c for c in r.position["expert"]["battlefield"] if c["name"] == "Banisher Priest"]
    assert (bears["name"], bears["until_leaves"]) == ("Grizzly Bears", True)
    assert f"|ExiledWith:{host['id']}" in bears["extra"]


def _pridemate_game(logged: bool) -> dict[str, str]:
    """On the play, a Plains each turn; on turn 3 the expert casts Ajani's Pridemate and
    Chaplain's Blessing. 17Lands keeps no order across the two lists, so only a logged trigger
    says the Pridemate came first and got the counter."""
    hand = "3|3|3|3|71|72"
    return {
        "opening_hand": "3|3|3|3|3|71|72",
        "deck_Plains": "16", "deck_Ajani's Pridemate": "1", "deck_Chaplain's Blessing": "1",
        **_quiet("user", 1, hand, 1, 0, land="3", lands_played="3"),
        **_quiet("oppo", 1, hand, 1, 1, land="3", lands_played="4"),
        **_quiet("user", 2, hand, 2, 1, land="3", cards_drawn="3", lands_played="3"),
        **_quiet("oppo", 2, hand, 2, 2, land="3", lands_played="4"),
        **_quiet("user", 3, "3|3|3|3", 3, 2, "71", land="3", cards_drawn="3", lands_played="3",
                 creatures_cast="71", user_instants_sorceries_cast="72", eot_user_life="25.0",
                 **({"user_abilities": "901"} if logged else {})),
    }  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_pins_by_a_logged_trigger(tmp_path):
    gain = [(901, "Whenever you gain life, put a +1/+1 counter on CARDNAME.")]
    r = _expert_lines(tmp_path / "logged", _pridemate_game(True), 3, gain)
    assert (r["reason"], r["trigger_pruned"]) == ("pinned", True)
    (cat,) = [p for p in r["end"]["user_permanents"] if p[0] == "Ajani's Pridemate"]
    assert cat[2] == [["P1P1", 1]]
    r = _expert_lines(tmp_path / "unlogged", _pridemate_game(False), 3, gain)
    assert r["reason"] == "ambiguous"


def _two_pridemates_game(logged: str) -> dict[str, str]:
    """Turn 2: a Pridemate. Turn 3: the second Pridemate and Chaplain's Blessing, with the
    trigger logged as `logged`."""
    return {
        "opening_hand": "3|3|3|3|71|71|72",
        "deck_Plains": "16", "deck_Ajani's Pridemate": "2", "deck_Chaplain's Blessing": "1",
        **_quiet("user", 1, "3|3|3|71|71|72", 1, 0, land="3", lands_played="3"),
        **_quiet("oppo", 1, "3|3|3|71|71|72", 1, 1, land="3", lands_played="4"),
        **_quiet("user", 2, "3|3|3|71|72", 2, 1, "71", land="3", cards_drawn="3",
                 lands_played="3", creatures_cast="71"),
        **_quiet("oppo", 2, "3|3|3|71|72", 2, 2, "71", land="3", lands_played="4"),
        **_quiet("user", 3, "3|3|3", 3, 2, "71|71", land="3", cards_drawn="3", lands_played="3",
                 creatures_cast="71", user_instants_sorceries_cast="72", eot_user_life="25.0",
                 user_abilities=logged),
    }  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_pins_by_a_trigger_logged_twice(tmp_path):
    """The gain makes both Pridemates fire at once, so the two firings sit on the edges of the
    `trigger_order` decision, and only the union over the line is checked. Nobody should
    "simplify" this to per-edge checks. Logged twice, the second Pridemate was out first and both
    got a counter; logged once, the turn-2 Pridemate fires in either order."""
    gain = [(901, "Whenever you gain life, put a +1/+1 counter on Ajani's Pridemate.")]
    r = _expert_lines(tmp_path / "twice", _two_pridemates_game("901|901"), 3, gain)
    assert (r["reason"], r["trigger_pruned"]) == ("pinned", True)
    cats = [p for p in r["end"]["user_permanents"] if p[0] == "Ajani's Pridemate"]
    assert [p[2] for p in cats] == [[["P1P1", 1]]] * 2
    r = _expert_lines(tmp_path / "once", _two_pridemates_game("901"), 3, gain)
    assert r["reason"] == "ambiguous"


# On the play: Forest; Forest and Grizzly Bears; a Forest, a Llanowar Elves (summoning sick, so it
# can't pay) and a Battlegrowth on the Bears or the Elves. The opponent plays a Mountain each turn.
# The record can't tell the targets apart; user turn 4 can: only the Bears with the counter hits for
# 3. Opponent turn 4 is recorded, so user turn 4 isn't the game's last recorded turn.
COUNTER_TARGET_QUIET = {
    "opening_hand": "1|1|1|1|60|66|63",
    "deck_Forest": "16", "deck_Grizzly Bears": "2", "deck_Llanowar Elves": "2",
    "deck_Battlegrowth": "2",
    **_quiet("user", 1, "1|1|1|60|66|63", 1, 0, lands_played="1"),
    **_quiet("oppo", 1, "1|1|1|60|66|63", 1, 1, lands_played="4"),
    **_quiet("user", 2, "1|1|1|66|63", 2, 1, "60", cards_drawn="1", lands_played="1",
             creatures_cast="60"),
    **_quiet("oppo", 2, "1|1|1|66|63", 2, 2, "60", lands_played="4"),
    **_quiet("user", 3, "1|1|1", 3, 2, "60|66", cards_drawn="1", lands_played="1",
             creatures_cast="66", user_instants_sorceries_cast="63"),
    **_quiet("oppo", 3, "1|1|1", 3, 3, "60|66", lands_played="4"),
    **_quiet("user", 4, "1|1|1", 4, 3, "60|66", cards_drawn="1", lands_played="1"),
    **_quiet("oppo", 4, "1|1|1", 4, 4, "60|66", lands_played="4"),
}  # fmt: skip
COUNTER_TARGET_GAME = COUNTER_TARGET_QUIET | _quiet(
    "user", 4, "1|1|1", 4, 3, "60|66", cards_drawn="1", lands_played="1",
    creatures_attacked="60", creatures_unblocked="60", eot_oppo_life="17.0",
)  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_settles_a_counter_target(tmp_path):
    """The Bears and the Elves are both legal targets; the Bears' 3 damage on user turn 4 kills the
    Elves' hypothesis, and with a quiet turn 4 nothing settles it."""
    r = _expert_lines(tmp_path / "hit", COUNTER_TARGET_GAME, 3)
    assert (r["reason"], r["detail"], r["differs"]) == (
        "pinned", "later_turns", ["counters", "power"],
    )  # fmt: skip
    counters = {p[0]: dict(p[2]) for p in r["end"]["user_permanents"]}
    assert counters["Grizzly Bears"] == {"P1P1": 1}
    assert "killed:no_match@user4:oppo_life" in r["kills"]
    quiet = _expert_lines(tmp_path / "quiet", COUNTER_TARGET_QUIET, 3)
    assert (quiet["reason"], quiet["detail"]) == ("ambiguous", "later_turns:several")


# The counter's target is settled for user turn 4 by what follows it: the opponent's quiet turn 4,
# then the expert's turn 5, where only the Bears with the counter hit for 3. Opponent turn 5 is
# recorded, so the hit isn't on the game's last recorded turn.
LATER_TURNS = COUNTER_TARGET_QUIET | {
    **_quiet("user", 5, "1|1|1|1", 4, 4, "60|66", cards_drawn="1", creatures_attacked="60",
             creatures_unblocked="60", eot_oppo_life="17.0"),
    **_quiet("oppo", 5, "1|1|1|1", 4, 5, "60|66", lands_played="4"),
    "num_turns": "5",
}  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_settles_an_ambiguous_history(tmp_path):
    """Battlegrowth on the Bears or the Elves (user turn 3) leaves two histories at the start of
    user turn 4; the Bears' 3 damage on user turn 5 settles it."""
    r = _rebuild(tmp_path, LATER_TURNS, 4)
    assert (r.reason, r.detail) == (None, "later_turns")
    assert r.position is not None
    bears = [c for c in r.position["expert"]["battlefield"] if c["name"] == "Grizzly Bears"]
    assert [c.get("counters") for c in bears] == [{"P1P1": 1}]
    assert r.kills == ("killed:no_match@user5:oppo_life",)
    # With a quiet turn 5 nothing tells the targets apart.
    calm = {"user_turn_5_creatures_attacked": "", "user_turn_5_creatures_unblocked": "",
            "user_turn_5_eot_oppo_life": "20.0"}  # fmt: skip
    quiet = _rebuild(tmp_path / "quiet", LATER_TURNS | calm, 4)
    assert (quiet.reason, quiet.detail) == ("ambiguous_history", "later_turns:several")


def _mana_game(instant: bool, attack: bool = False) -> dict[str, str]:
    """On the play: Forests on turns 1-3, an Island and a Grizzly Bears on turn 4, which leaves
    Forest and Island or two Forests up. On opponent turn 4 the expert casts Shore Up ({U}) on the
    Bears if `instant`. With `attack`, the opponent's Gray Ogre (cast on their turn 3) first hits
    the expert unblocked on opponent turn 4. User turn 5 is recorded and quiet, so opponent turn 4
    isn't the game's last recorded turn."""
    ogre = {"eot_oppo_creatures_in_play": "67", "eot_oppo_cards_in_hand": "6.0"} if attack else {}
    hit = {"creatures_attacked": "67", "creatures_unblocked": "67"} if attack else {}
    life = "18.0" if attack else "20.0"
    f4 = "1|1|1|5"
    return {
        "num_turns": "5",
        "opening_hand": "1|1|1|1|5|60|70",
        "deck_Forest": "9", "deck_Island": "2", "deck_Grizzly Bears": "2", "deck_Shore Up": "2",
        "deck_Gray Ogre": "2",
        **_quiet("user", 1, "1|1|1|5|60|70", 1, 0, lands_played="1"),
        **_quiet("oppo", 1, "1|1|1|5|60|70", 1, 1, lands_played="4"),
        **_quiet("user", 2, "1|1|1|5|60|70", 2, 1, cards_drawn="1", lands_played="1"),
        **_quiet("oppo", 2, "1|1|1|5|60|70", 2, 2, lands_played="4"),
        **_quiet("user", 3, "1|1|1|5|60|70", 3, 2, cards_drawn="1", lands_played="1"),
        **_quiet("oppo", 3, "1|1|1|5|60|70", 3, 3, lands_played="4",
                 **({"creatures_cast": "67"} | ogre if attack else {})),
        **_quiet("user", 4, "1|1|1|1|70", 4, 3, "60", expert_lands=f4, cards_drawn="1",
                 lands_played="5", creatures_cast="60", **ogre),
        **_quiet("oppo", 4, "1|1|1|1" if instant else "1|1|1|1|70", 4, 4, "60", expert_lands=f4,
                 lands_played="4", eot_user_life=life, **ogre, **hit,
                 **({"user_instants_sorceries_cast": "70"} if instant else {})),
        **_quiet("user", 5, "1|1|1|1" if instant else "1|1|1|1|70", 5, 4, "60",
                 expert_lands="1|1|1|1|5", cards_drawn="1", lands_played="1",
                 eot_user_life=life, **ogre),
    }  # fmt: skip


def _held(r: dict) -> tuple:
    return r["reason"], r["held_up"], r["held_unpriced"], r["held_detail"]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
@pytest.mark.parametrize("attack", [False, True])
def test_real_helper_grades_the_held_instant(tmp_path, attack):
    """Bears paid from two of Forest, Forest, Forest and Island leaves Forest and Island or two
    Forests up. Only the first holds Shore Up ({U}), and the record shows it cast next turn, which
    proves that end; the opponent's unblocked attacker before it mustn't change that. Without the
    cast nothing says which end was real."""
    r = _expert_lines(tmp_path / "instant", _mana_game(True, attack), 4)
    assert _held(r) == ("pinned", ["Shore Up"], [], "proven")
    r = _expert_lines(tmp_path / "none", _mana_game(False, attack), 4)
    assert _held(r) == ("pinned", None, [], "ungraded:several")


def _end_game() -> dict[str, str]:
    """On the play: Forests on turns 1-2, Plains on turns 3-4 and a Grizzly Bears on turn 4,
    which leaves two Plains or a Forest and a Plains up. Magnificent End stays in hand and the
    opponent never attacks, so it is never cast."""
    old, p4 = "1|1|3|3|60|74", "1|1|3|3"
    return {
        "num_turns": "5",
        "opening_hand": "1|1|3|3|60|74|1",
        "deck_Forest": "9", "deck_Plains": "9", "deck_Grizzly Bears": "2",
        "deck_Magnificent End": "2",
        **_quiet("user", 1, old, 1, 0, lands_played="1"),
        **_quiet("oppo", 1, old, 1, 1, lands_played="4"),
        **_quiet("user", 2, old, 2, 1, cards_drawn="1", lands_played="1"),
        **_quiet("oppo", 2, old, 2, 2, lands_played="4"),
        **_quiet("user", 3, "1|1|1|3|60|74", 0, 2, expert_lands="1|1|3", cards_drawn="1",
                 lands_played="3"),
        **_quiet("oppo", 3, "1|1|1|3|60|74", 0, 3, expert_lands="1|1|3", lands_played="4"),
        **_quiet("user", 4, "1|1|1|1|74", 0, 3, "60", expert_lands=p4, cards_drawn="1",
                 lands_played="3", creatures_cast="60"),
        **_quiet("oppo", 4, "1|1|1|1|74", 0, 4, "60", expert_lands=p4, lands_played="4"),
        **_quiet("user", 5, "1|1|1|1|74", 0, 4, "60", expert_lands=p4 + "|1", cards_drawn="1",
                 lands_played="1"),
    }  # fmt: skip


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_holds_magnificent_end_whichever_lands_paid(tmp_path):
    """Both ways to pay for the Bears leave {1}{W} up, so the End is held either way: the grade
    is that it was held, not that it was cast, and needs no help from the opponent's turn."""
    r = _expert_lines(tmp_path, _end_game(), 4)
    assert _held(r) == ("pinned", ["Magnificent End"], [], "determined")


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_replays_a_target_reduced_spell(tmp_path):
    """On the expert's turn 3 the opponent kills the attacking Bears with Magnificent End for {1}{W}
    from two Plains. Forge prices the {3} reduction only once the tapped target is chosen, so
    without the target-aware check the cast is never offered and the record has no match."""
    cols = {
        "opening_hand": "1|1|1|1|1|60|60",
        "deck_Forest": "16", "deck_Grizzly Bears": "2", "deck_Magnificent End": "2",
        **_quiet("user", 1, "1|1|1|1|60|60", 1, 0, lands_played="1"),
        **_quiet("oppo", 1, "1|1|1|1|60|60", 1, 1, lands_played="3", oppo_land="3"),
        **_quiet("user", 2, "1|1|1|1|60", 2, 1, "60", cards_drawn="1", lands_played="1",
                 creatures_cast="60", oppo_land="3"),
        **_quiet("oppo", 2, "1|1|1|1|60", 2, 2, "60", lands_played="3", oppo_land="3"),
        **_quiet("user", 3, "1|1|1|1|60", 3, 2, "", cards_drawn="1", lands_played="1",
                 creatures_attacked="60", oppo_land="3", oppo_instants_sorceries_cast="74",
                 eot_oppo_cards_in_hand="6.0"),
        **_quiet("oppo", 3, "1|1|1|1|60", 3, 3, "", lands_played="3", oppo_land="3",
                 eot_oppo_cards_in_hand="6.0"),
        **_quiet("user", 4, "1|1|1|1|1", 4, 3, "", cards_drawn="1", lands_played="1",
                 oppo_land="3", eot_oppo_cards_in_hand="6.0"),
    }  # fmt: skip
    r = _rebuild(tmp_path, cols, 4)
    assert (r.reason, r.histories) == (None, 1)
    assert r.position is not None
    assert [c["name"] for c in r.position["expert"]["battlefield"]] == ["Forest"] * 3
    assert [c["name"] for c in r.position["expert"]["graveyard"]] == ["Grizzly Bears"]
    assert [c["name"] for c in r.position["opponent"]["graveyard"]] == ["Magnificent End"]


def test_helper_jar_env_var_overrides_the_default(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("WTP_HELPER_JAR", raising=False)
    assert paths.helper_jar() == paths.repo_root() / "forge-helper" / "target" / "forge-helper.jar"
    monkeypatch.setenv("WTP_HELPER_JAR", "copy.jar")
    # Absolute, so the helper's working directory can't change which jar it names.
    assert paths.helper_jar() == (tmp_path / "copy.jar").resolve()
    assert ForgeHelper()._cmd == ["java", "-jar", str((tmp_path / "copy.jar").resolve())]


def _git(repo: Path, *args: str) -> str:
    # Under the pre-commit hook, `git commit -a` exports GIT_INDEX_FILE (our repo's index), which
    # would make the scratch repo commit our whole tree; GIT_* must not leak in.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    out = subprocess.run(
        ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *args],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )
    return out.stdout


def _patched_repo(tmp_path: Path) -> tuple[Path, Path]:
    """A TST checkout with one patch (a.txt: old -> new) that is not applied yet."""
    repo = tmp_path / "forge"
    repo.mkdir()
    _git(repo, "init", "-q")
    (repo / "a.txt").write_text("old\n")
    _git(repo, "add", "a.txt")
    _git(repo, "commit", "-qm", "base")
    (repo / "a.txt").write_text("new\n")
    patches = tmp_path / "patches"
    patches.mkdir()
    (patches / "abc123-tst.patch").write_text(_git(repo, "diff"), newline="\n")
    _git(repo, "checkout", "--", "a.txt")
    return repo, patches


def test_patch_guard_raises_when_a_patch_is_not_applied(tmp_path):
    repo, patches = _patched_repo(tmp_path)
    with pytest.raises(
        HelperError, match=r"Forge patch abc123-tst\.patch not applied.*setup-forge\.sh"
    ):
        forge.check_patches(repo, patches)


def test_patch_guard_names_a_missing_git(tmp_path, monkeypatch):
    repo, patches = _patched_repo(tmp_path)

    def no_git(*a, **k):
        raise FileNotFoundError("git")

    monkeypatch.setattr(forge.subprocess, "run", no_git)
    with pytest.raises(HelperError, match=r"git.*not found"):
        forge.check_patches(repo, patches)


def test_patch_guard_passes_when_applied(tmp_path):
    repo, patches = _patched_repo(tmp_path)
    _git(repo, "apply", str(patches / "abc123-tst.patch"))
    forge.check_patches(repo, patches)


def test_patch_guard_runs_once_per_process_for_the_real_checkout(monkeypatch):
    calls = []
    monkeypatch.setattr(forge, "_patches_ok", False)
    monkeypatch.setattr(forge, "check_patches", lambda *a: calls.append(a))
    monkeypatch.setattr(forge.procjob, "start", lambda *a, **k: (_Dead(), None))
    monkeypatch.setattr(forge.threading, "Thread", lambda *a, **k: _Dead())
    for _ in range(2):
        ForgeHelper().__enter__()
    assert len(calls) == 1


def test_a_custom_helper_skips_the_patch_guard(monkeypatch, fake):
    monkeypatch.setattr(forge, "_patches_ok", False)
    monkeypatch.setattr(forge, "check_patches", lambda *a: pytest.fail("guard ran"))
    with fake("echo"):
        pass


class _Dead:
    def start(self) -> None: ...


def test_build_graph_asks_for_steps_only_when_told(fake):
    factory, _ = _sequential(fake, "1", "1")
    assert "steps" not in build_graph({}, 2, verify=False, helper_factory=factory)["request"]
    asked = build_graph({}, 2, verify=False, steps=True, helper_factory=factory)["request"]
    assert asked["steps"] is True
