import copy
import json
from collections import Counter
from dataclasses import replace
from itertools import count

import pytest
from conftest import game_row, write_replay
from test_lines import Helper
from test_matching import GAIN, PASS, START, Graph, activate, card, cast, firing, rec, view
from wtp import history
from wtp.carry import export_end, next_position, opening_position
from wtp.evidence import (
    HORIZON,
    MAX_COLOR_VARIANTS,
    MAX_HISTORIES,
    Fit,
    Kill,
    fits_later,
    settle_outcomes,
)
from wtp.forge import HelperError
from wtp.held import Held, settle_mana
from wtp.history import rebuild_game
from wtp.lines import expert_line
from wtp.matching import Progress, match_lines, normalise, option_progress, outcome, recorded_turn
from wtp.replay import Side, iter_games, turn_order

PUMP = normalise("CARDNAME gets +1/+1 until end of turn.", "Pump Bear")
PUMP_BEAR = card(12, "Pump Bear", power=2)
PUMPS = view(bf=(PUMP_BEAR,))
_fps = count()


def decision(
    *options: dict, kind="priority", player="expert", state=START, fp=None, key=None, fired=()
) -> dict:
    fp = fp or f"fp{next(_fps)}"
    return {"kind": kind, "player": player, "phase": "MAIN1", "state": state, "fingerprint": fp,
            "merge_key": key or fp, "fired": list(fired), "options": list(options)}  # fmt: skip


def end(state: dict, merge_key: str, fp: str | None = None, fired=()) -> dict:
    return {"kind": "end", "state": state, "fingerprint": fp or merge_key, "merge_key": merge_key,
            "fired": list(fired)}  # fmt: skip


ALLOW = {"expert": [], "opponent": []}


def game(tmp_path, **columns: str):
    (g,) = iter_games(write_replay(tmp_path / "g.csv.gz", [game_row(**columns)]))
    return g


def test_recorded_opponent_turn_swaps_the_lists(lk, tmp_path):
    g = game(
        tmp_path,
        on_play="False",
        oppo_turn_3_lands_played="2",
        oppo_turn_3_creatures_cast="10",
        oppo_turn_3_non_creatures_cast="17",
        oppo_turn_3_oppo_instants_sorceries_cast="15",
        oppo_turn_3_user_instants_sorceries_cast="37",
        oppo_turn_3_creatures_attacked="10",
        oppo_turn_3_eot_user_life="18.0",
        oppo_turn_3_eot_oppo_life="20.0",
        oppo_turn_3_eot_oppo_creatures_in_play="10",
        user_turn_3_user_instants_sorceries_cast="37",
        user_turn_3_oppo_instants_sorceries_cast="15",
        user_turn_3_eot_user_life="18.0",
        user_turn_3_eot_oppo_life="20.0",
    )
    r = recorded_turn(g, 3, lk, "oppo")
    assert (r.lands, r.creatures, r.noncreatures) == (("Swamp",), ("Bear",), ("Ice Aura",))
    assert (r.spells, r.other_spells, r.attackers) == (("Tapper",), ("Bounce",), ("Bear",))
    assert r.end.oppo_battlefield == ("Bear",) and r.end.user_life == 18
    # Counted even when nothing is logged: a real turn never skips the activation check.
    assert (r.activations, r.other_activations) == ((), ())
    u = recorded_turn(g, 3, lk)
    assert (u.spells, u.other_spells) == (("Bounce",), ("Tapper",))


def test_uncounted_activations_are_free_but_counted_ones_prune(lk):
    # 3a's hand-built records leave activations uncounted (None); recorded_turn always counts.
    g = Graph(PUMPS)
    g.opt(0, activate(12), g.end(PUMPS))
    assert len(match_lines(g.dict(), rec(PUMPS), lk).lines) == 1
    assert match_lines(g.dict(), rec(PUMPS, activations=()), lk).lines == ()
    assert len(match_lines(g.dict(), rec(PUMPS, activations=(PUMP,)), lk).lines) == 1
    # A counted activation must also be used by the end.
    g = Graph(PUMPS)
    g.opt(0, PASS, g.end(PUMPS))
    assert match_lines(g.dict(), rec(PUMPS, activations=(PUMP,)), lk).lines == ()


def test_a_trigger_containing_the_logged_text_spends_no_activation(lk):
    r = rec(START, activations=(PUMP,))
    names = {12: "Pump Bear", 13: "Rage Bear"}
    assert option_progress(activate(13), "expert", "expert", names, Progress(), r, lk) is None
    assert option_progress(activate(12), "expert", "expert", names, Progress(), r, lk) == Progress(
        acts=(PUMP,)
    )


def test_logged_trigger_texts_are_recorded(lk, tmp_path):
    g = game(
        tmp_path,
        oppo_turn_2_eot_user_life="20.0",
        oppo_turn_2_eot_oppo_life="20.0",
        oppo_turn_2_eot_user_lands_in_play="2",
        oppo_turn_2_eot_user_creatures_in_play="83",
        user_turn_3_user_abilities="315|1003",  # Pridemate's trigger, the Swamp's mana ability
        user_turn_3_eot_user_life="20.0",
        user_turn_3_eot_oppo_life="20.0",
    )
    r = recorded_turn(g, 3, lk)
    assert (r.triggers, r.activations) == ((GAIN,), ())
    assert (r.other_triggers, r.rejected) == ((), None)


def test_expert_line_rejects_an_ambiguous_record_before_any_graph(lk):

    h = Helper(ai={})
    v = expert_line(h, {}, replace(rec(START), rejected="ambiguous_activation"), lk, 7, 100)
    assert (v.reason, v.outcome, h.calls) == ("ambiguous_activation", None, [])


# Forest x3, Bear x2, Hawk, Swamp.
OPENING = "1|1|1|10|10|11|2"
DECK = {"deck_Forest": "9", "deck_Bear": "4", "deck_Hawk": "2", "deck_Swamp": "3"}


def export(hand=(), library=(), ohand=1, olibrary=3) -> dict:
    """An exported cleanup: the expert's named cards (the library's sampled), the opponent's
    hidden ones, IDs from 100 in that order."""
    ids = count(100)

    def cards(names, **flags) -> list[dict]:
        return [{"id": next(ids), "name": n, **flags} for n in names]

    def hidden(k: int) -> list[dict]:
        return [{"id": next(ids), "hidden": True} for _ in range(k)]

    def player(hand: list[dict], library: list[dict]) -> dict:
        return {"life": 20, "lands_played": 1, "hand": hand, "battlefield": [], "graveyard": [],
                "exile": [], "library": library}  # fmt: skip

    expert = player(cards(hand), cards(library, sampled=True))
    return {"turn": 2, "active": "opponent", "expert": expert,
            "opponent": player(hidden(ohand), hidden(olibrary))}  # fmt: skip


def _view(p: dict) -> dict:
    return {who: {k: v for k, v in p[who].items() if k != "lands_played"}
            for who in ("expert", "opponent")}  # fmt: skip


def _without_ids(x):
    if isinstance(x, dict):
        return {k: _without_ids(v) for k, v in x.items() if k != "id"}
    return [_without_ids(v) for v in x] if isinstance(x, list) else x


class Forge:
    """The helper for whole-game tests. Each turn is one choice among `branches(start)`, the ends
    it can reach (no choice for one end), and `export` gives the end chosen, or raises the error
    `export_error` names for it. Like Forge's, the fingerprint leaves card IDs out, and the root's
    merge key leaves out the taps of the non-active player's basic lands. A turn whose `allow`
    holds a play first offers its cast, the one option, and then plays out as above. `fired`
    gives an end's firings and `held` its `held_up`."""

    def __init__(
        self,
        branches=lambda p: [p],
        export_error=lambda end: None,
        fired=lambda end: [],
        held=lambda end: {"plays": [], "unpriced": []},
    ):
        self.branches, self.export_error, self.fired, self.held = (
            branches,
            export_error,
            fired,
            held,
        )
        self.calls: list[tuple[str, int, tuple[int, ...], bool]] = []
        self.no_mana: list[tuple[str, int, str | None]] = []

    def request(self, cmd: str, position: dict, seed: int, path: list[int], **fields) -> dict:
        self.calls.append((cmd, position["turn"], tuple(path), "allow" in fields))
        self.no_mana.append((cmd, position["turn"], fields.get("no_mana")))
        plays = [n for names in fields.get("allow", {}).values() for n in names]
        ends = self.branches(position)
        chosen = ends[path[-1]] if path else ends[0]
        if cmd == "export":
            if error := self.export_error(chosen):
                raise HelperError(error)
            return {"position": copy.deepcopy(chosen)}

        def fp(p: dict) -> str:
            return json.dumps(_without_ids(_view(p)), sort_keys=True)

        def key(p: dict) -> str:
            other = "opponent" if p.get("active", "expert") == "expert" else "expert"
            lands = [
                {k: v for k, v in c.items() if k != "tapped"} if c.get("name") in BASICS else c
                for c in p[other]["battlefield"]
            ]
            return fp({**p, other: {**p[other], "battlefield": lands}})

        if plays and not path:
            return decision(
                cast(0, plays[0]), state=_view(position), fp=fp(position), key=key(position)
            )
        if len(path) > bool(plays) or len(ends) == 1:
            merge_key = str(path) if path else key(chosen)
            r = end(_view(chosen), merge_key, fp(chosen), self.fired(chosen))
            return r | ({"held_up": self.held(chosen)} if fields.get("held_up") else {})
        return decision(
            *[PASS] * len(ends), state=_view(position), fp=fp(position), key=key(position)
        )


BASICS = ("Forest", "Swamp")

QUIET = (("user", 1), ("oppo", 1), ("user", 2))


def quiet_game(tmp_path, **columns: str):
    """On the play: three turns where nothing happens, the expert holding the opening hand."""
    eot = {"eot_user_cards_in_hand": OPENING, "eot_user_life": "20.0", "eot_oppo_life": "20.0",
           "eot_oppo_cards_in_hand": "7.0"}  # fmt: skip
    cols = {f"{s}_turn_{n}_{k}": v for s, n in QUIET for k, v in eot.items()}
    return game(tmp_path, opening_hand=OPENING, **DECK, **(cols | columns))


def on_turn(turn: int, *changes):
    """Branches: each change applied to a copy of the start of game turn `turn`."""

    def branches(p: dict) -> list[dict]:
        if p["turn"] != turn:
            return [p]
        out = []
        for change in changes:
            q = copy.deepcopy(p)
            change(q)
            out.append(q)
        return out

    return branches


def test_same_seed_same_rebuilt_position(lk, tmp_path):
    g = quiet_game(tmp_path)

    def run(seed: int) -> str:
        r = rebuild_game(Forge(), g, [2], lk, seed, 100)[2]
        assert r.reason is None
        return json.dumps(r.position)

    assert run(5) == run(5)
    assert run(5) != run(6)


def test_requested_turn_is_compared_without_allow_and_opponent_lands_tapped(lk, tmp_path):
    lands = {"oppo_turn_1_eot_oppo_lands_in_play": "2", "user_turn_2_eot_oppo_lands_in_play": "2"}
    swamp = on_turn(2, lambda q: q["opponent"]["battlefield"].append({"id": 900, "name": "Swamp"}))
    forge = Forge(swamp)
    r = rebuild_game(forge, quiet_game(tmp_path, **lands), [2], lk, 5, 100)[2]
    assert r.reason is None and (r.turns, r.histories) == (2, 1)
    assert r.position is not None
    assert r.position["opponent"]["battlefield"] == [{"id": 900, "name": "Swamp", "tapped": True}]
    roots = {(turn, allowed) for _, turn, path, allowed in forge.calls if not path}
    assert roots == {(1, True), (2, True), (3, False)}


def test_histories_with_one_root_fingerprint_merge(lk, tmp_path):
    # Two ends of user turn 1 (a scry): their sampled library orders differ, which the redraw
    # undoes, and so do their IDs, which the fingerprint leaves out.
    def scried(q: dict) -> None:
        q["expert"]["library"].reverse()
        q["expert"]["hand"][0]["id"] = 999

    forge = Forge(on_turn(1, lambda q: None, scried))
    r = rebuild_game(forge, quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert (r.reason, r.histories) == (None, 1)
    # Both ends are exported, then one history plays the opponent's turn: the first kept.
    assert [turn for cmd, turn, _, _ in forge.calls if cmd == "export"] == [1, 1, 2]
    assert r.position is not None and r.position["expert"]["hand"][0]["id"] != 999


def test_roots_merge_over_land_taps_when_the_player_has_no_plays(lk, tmp_path):
    # The expert ends user turn 1 with their Forest tapped or untapped. On the opponent's turn 1
    # those taps can only matter through a payment of the expert's, which `no_mana` rejects.
    def forest(tapped: bool):
        return lambda q: q["expert"]["battlefield"].append(
            {"id": 900, "name": "Forest", "tapped": tapped}
        )

    lands = {f"{s}_turn_{n}_eot_user_lands_in_play": "1" for s, n in QUIET}
    for bounce, histories, reason in (("", 1, None), ("37", 2, "ambiguous_history")):
        g = quiet_game(tmp_path, **lands, oppo_turn_1_user_instants_sorceries_cast=bounce)
        forge = Forge(on_turn(1, forest(True), forest(False)))
        r = rebuild_game(forge, g, [2], lk, 5, 100)[2]
        assert (r.reason, r.histories) == (reason, histories)
        oppo1 = {(cmd, no_mana) for cmd, turn, no_mana in forge.no_mana if turn == 2}
        merged = "expert" if not bounce else None
        assert oppo1 == {("step", merged), ("export", merged)}
        # Other turns of the rebuild are never merged. The ambiguous case's evidence replays the
        # puzzle turn (3), which merges over the opponent's taps on its own terms.
        others = {m for _, turn, m in forge.no_mana if (turn < 2 if bounce else turn != 2)}
        assert others == {None}


def test_a_payment_on_a_merged_turn_names_the_turn(lk, tmp_path):
    class Payer(Forge):
        def request(self, cmd: str, position: dict, seed: int, path: list[int], **fields) -> dict:
            if fields.get("no_mana"):
                return {"kind": "rejected", "reason": "land_profile_payment"}
            return super().request(cmd, position, seed, path, **fields)

    r = rebuild_game(Payer(), quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert (r.reason, r.position) == ("unsupported:land_profile_payment@oppo1", None)


def _bear(counters: int):
    def change(q: dict) -> None:
        bear = {"id": 500, "name": "Bear", "counters": {"P1P1": counters} if counters else {}}
        q["expert"]["battlefield"].append(bear)

    return change


def test_too_many_histories(lk, tmp_path):
    bears = {f"{s}_turn_{n}_eot_user_creatures_in_play": "10" for s, n in QUIET}
    forge = Forge(on_turn(1, *map(_bear, range(MAX_HISTORIES + 1))))
    r = rebuild_game(forge, quiet_game(tmp_path, **bears), [2], lk, 5, 100)[2]
    assert (r.reason, r.position, r.histories, r.differs) == (
        "too_many_histories", None, MAX_HISTORIES + 1, ("counters",),
    )  # fmt: skip


def test_ambiguous_history(lk, tmp_path):
    def sword_on(host: int):
        def change(q: dict) -> None:
            q["expert"]["battlefield"] = [
                {"id": 501, "name": "Bear"},
                {"id": 502, "name": "Hawk"},
                {"id": 503, "name": "Short Sword", "attached_to": host},
            ]

        return change

    board = {}
    for s, n in QUIET:
        board[f"{s}_turn_{n}_eot_user_creatures_in_play"] = "10|11"
        board[f"{s}_turn_{n}_eot_user_non_creatures_in_play"] = "79"
    forge = Forge(on_turn(1, sword_on(501), sword_on(502)))
    r = rebuild_game(forge, quiet_game(tmp_path, **board), [2], lk, 5, 100)[2]
    assert (r.reason, r.position, r.histories, r.differs) == (
        "ambiguous_history", None, 2, ("attachments",),
    )  # fmt: skip


def evidence(lk, tmp_path, monkeypatch, fits, roots=2):
    """User turn 2's rebuild over `roots` ends of user turn 1 (a Bear with 0, 1, ... counters),
    with `fits_later` stubbed to answer from the counters of a root's first export. Returns the
    rebuild and the calls."""
    calls = []

    def fake(helper, game, exports, side, n, horizon, lk, seed, max_steps, tap_opponent=False):
        counters = [e["expert"]["battlefield"][0]["counters"] for e in exports]
        calls.append(((side, n), horizon, counters, tap_opponent))
        return fits(counters[0])

    monkeypatch.setattr(history, "fits_later", fake)
    monkeypatch.setattr("wtp.evidence.fits_later", fake)
    bears = {f"{s}_turn_{n}_eot_user_creatures_in_play": "10" for s, n in QUIET}
    forge = Forge(on_turn(1, *map(_bear, range(roots))))
    r = rebuild_game(forge, quiet_game(tmp_path, **bears), [2], lk, 5, 100)[2]
    return r, calls


def test_later_turns_settle_ambiguous_history(lk, tmp_path, monkeypatch):
    killed = Kill("no_match", "user", 2, "oppo_life", False)
    r, calls = evidence(
        lk, tmp_path, monkeypatch, lambda c: _fit() if not c else _fit(False, [killed])
    )
    h = 1 + HORIZON
    assert calls == [(("user", 2), h, [{}], True), (("user", 2), h, [{"P1P1": 1}], True)]
    assert (r.reason, r.histories, r.differs, r.detail) == (None, 1, ("counters",), "later_turns")
    assert r.position is not None and r.position["expert"]["battlefield"][0]["counters"] == {}
    assert r.kills == (str(killed),)


def test_inconclusive_root_keeps_ambiguous_history(lk, tmp_path, monkeypatch):
    def fits(counters: dict) -> Fit:
        return _fit() if not counters else _fit(None, why="too_large@oppo4")

    r, _ = evidence(lk, tmp_path, monkeypatch, fits)
    assert (r.reason, r.position, r.histories) == ("ambiguous_history", None, 2)
    assert (r.detail, r.differs) == ("later_turns:too_large@oppo4", ("counters",))


def test_two_surviving_roots_stay_ambiguous(lk, tmp_path, monkeypatch):
    r, _ = evidence(lk, tmp_path, monkeypatch, lambda c: _fit())
    assert (r.reason, r.detail) == ("ambiguous_history", "later_turns:several")


def test_a_single_root_needs_no_evidence(lk, tmp_path, monkeypatch):
    r, calls = evidence(lk, tmp_path, monkeypatch, lambda c: _fit(), roots=1)
    assert (r.reason, r.detail, r.differs, calls) == (None, None, None, [])


@pytest.mark.parametrize(
    "columns, export_error, reason",
    [
        ({"oppo_turn_1_eot_oppo_life": "19.0"}, lambda end: None, "no_match@oppo1"),
        ({}, lambda end: "export_mismatch", "export_mismatch@user1"),
    ],
)
def test_failure_reason_names_the_turn(lk, tmp_path, columns, export_error, reason):
    g = quiet_game(tmp_path, **columns)
    out = rebuild_game(Forge(export_error=export_error), g, [1, 2, 3], lk, 5, 100)
    assert {n: r.reason for n, r in out.items()} == {1: None, 2: reason, 3: "no_start_board"}
    assert out[2].position is None


def test_a_turn_with_no_record_ends_every_later_requested_turn(lk, tmp_path):
    # Opponent turn 1 is missing: user turn 1 is replayed (one turn played), then both later
    # requested turns get the same no_record, carrying the turns replayed so far.
    eot = {"eot_user_cards_in_hand": OPENING, "eot_user_life": "20.0", "eot_oppo_life": "20.0",
           "eot_oppo_cards_in_hand": "7.0"}  # fmt: skip
    cols = {f"user_turn_{n}_{k}": v for n in (1, 2, 3) for k, v in eot.items()}
    g = game(tmp_path, opening_hand=OPENING, **DECK, **cols)
    out = rebuild_game(Forge(), g, [1, 2, 3], lk, 5, 100)
    assert out[1].reason is None
    for n in (2, 3):
        assert (out[n].reason, out[n].position, out[n].histories) == ("no_record@oppo1", None, 0)
        assert (out[n].turns, out[n].steps) == (1, 1)


def test_a_fatal_replay_counts_the_turn_it_failed_on(lk, tmp_path):
    g = quiet_game(tmp_path)
    ok = rebuild_game(Forge(), g, [2], lk, 5, 100)[2]
    bad = rebuild_game(Forge(export_error=lambda end: "export_mismatch"), g, [2], lk, 5, 100)[2]
    assert (ok.reason, ok.turns) == (None, 2)
    # Fails on its first turn: that turn is already in both counts.
    assert (bad.reason, bad.turns) == ("export_mismatch@user1", 1)
    assert bad.steps > 0


def test_the_main_loop_never_replays_the_last_requested_turn(lk, tmp_path, monkeypatch):
    real, replayed = history.replay_roots, []

    def spy(helper, roots, game, side, n, *args, **kwargs):
        replayed.append((side, n))
        return real(helper, roots, game, side, n, *args, **kwargs)

    monkeypatch.setattr(history, "replay_roots", spy)
    r = rebuild_game(Forge(), quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert r.reason is None
    assert replayed == [("user", 1), ("oppo", 1)]


def test_a_requested_turns_kills_include_the_earlier_turns_kills(lk, tmp_path, monkeypatch):
    earlier = Kill("no_match", "oppo", 1, "oppo_life", False)
    later = Kill("no_match", "user", 2, "oppo_life", False)
    real = history.replay_roots

    def replay(helper, roots, game, side, n, *args, **kwargs):
        played = real(helper, roots, game, side, n, *args, **kwargs)
        return played._replace(kills=(earlier,)) if (side, n) == ("oppo", 1) else played

    monkeypatch.setattr(history, "replay_roots", replay)
    r, _ = evidence(lk, tmp_path, monkeypatch, lambda c: _fit() if not c else _fit(False, [later]))
    assert (r.reason, r.kills) == (None, (str(earlier), str(later)))


def test_rebuild_drops_a_history_that_missed_a_logged_trigger(lk, tmp_path):
    # User turn 1 ends with a Pridemate with or without a counter, two histories. On user turn 2
    # only the one with the counter fires the logged trigger, so the other is killed there.
    def pridemate(counters: dict):
        def change(q: dict) -> None:
            q["expert"]["battlefield"].append(
                {"id": 700, "name": "Pridemate", "counters": counters}
            )

        return change

    def fired(end: dict) -> list[dict]:
        cats = [c for c in end["expert"]["battlefield"] if c.get("counters")]
        return [firing()] if end["turn"] == 3 and cats else []

    later = (("oppo", 2), ("user", 3))
    eot = {"eot_user_cards_in_hand": OPENING, "eot_user_life": "20.0", "eot_oppo_life": "20.0",
           "eot_oppo_cards_in_hand": "7.0", "eot_user_creatures_in_play": "83"}  # fmt: skip
    cols = {f"{s}_turn_{n}_{k}": v for s, n in QUIET + later for k, v in eot.items()}
    g = quiet_game(tmp_path, **cols, user_turn_2_user_abilities="315")
    forge = Forge(on_turn(1, pridemate({}), pridemate({"P1P1": 1})), fired=fired)
    r = rebuild_game(forge, g, [3], lk, 5, 100)[3]
    assert (r.reason, r.histories) == (None, 1)
    assert r.position is not None
    (cat,) = r.position["expert"]["battlefield"]
    assert cat["counters"] == {"P1P1": 1}
    assert r.kills == ("killed:trigger_unfired@user2:triggers",)


def test_a_history_that_fails_to_export_ends_the_rebuild(lk, tmp_path):
    # Both ends of user turn 1 fit the record; one can't be exported, so the histories were never
    # all compared, and the other alone must not stand for the turn.
    def banished(q: dict) -> None:
        q["expert"]["graveyard"].append({"id": 600, "name": "Hawk"})

    def error(end: dict) -> str | None:
        return "export_unsupported:leaves_play" if end["expert"]["graveyard"] else None

    forge = Forge(on_turn(1, lambda q: None, banished), export_error=error)
    r = rebuild_game(forge, quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert (r.reason, r.position) == ("export_unsupported:leaves_play@user1", None)


def test_a_history_that_cannot_be_hidden_ends_the_rebuild(lk, tmp_path):
    # Dropping only that history would let the other stand for the turn alone.
    def banished(q: dict) -> None:
        hawk = {"id": 600, "name": "Hawk", "sampled": True, "until_leaves": True}
        q["expert"]["exile"].append(hawk | {"extra": "|ExiledWith:1"})

    forge = Forge(on_turn(1, lambda q: None, banished))
    r = rebuild_game(forge, quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert (r.reason, r.position) == ("hidden_until_leaves@oppo1", None)


@pytest.mark.parametrize("discarded, reason", [("13", "discard_unattributed"), ("1", None)])
def test_unexplained_discard_on_the_puzzle_turn_rejects_it(lk, tmp_path, discarded, reason):
    # A Mana Elf the expert never held would be revealed into the opponent's hand of the puzzle
    # position, which no export hides again; a Forest from the expert's hand is theirs.
    g = quiet_game(tmp_path, user_turn_2_cards_discarded=discarded)
    assert rebuild_game(Forge(), g, [2], lk, 5, 100)[2].reason == reason


# The turns fits_later replays after a puzzle turn; the export it starts from is user 3's.
LATER = (("oppo", 4), ("user", 5))


def later_game(tmp_path, turns=LATER, **columns: str):
    eot = {"eot_user_cards_in_hand": OPENING, "eot_user_life": "20.0", "eot_oppo_life": "20.0",
           "eot_oppo_cards_in_hand": "7.0"}  # fmt: skip
    cols = {f"{s}_turn_{n}_{k}": v for s, n in (("user", 1), *turns) for k, v in eot.items()}
    return game(tmp_path, opening_hand=OPENING, num_turns="10", **DECK, **(cols | columns))


def opening(g, lk) -> dict:
    p = opening_position(g, lk, 5)
    assert isinstance(p, dict)
    return p


def later(forge, g, lk, exports=None, turns=2, seed=5, max_steps=100, side: Side = "oppo", n=4):
    exports = exports or [opening(g, lk)]
    return fits_later(forge, g, exports, side, n, turns, lk, seed, max_steps)


def _buried(q: dict) -> None:
    """A second end that differs from the first (the record ignores graveyards), so the walk's
    memo keeps both."""
    q["expert"]["graveyard"].append({"id": 900, "name": "Hawk"})


class NoCast(Forge):
    """A turn whose recorded instant Forge never offers: the first decision is only a pass."""

    def request(self, cmd: str, position: dict, seed: int, path: list[int], **fields) -> dict:
        if cmd == "step" and not path and any(fields["allow"].values()):
            return decision(PASS, state=_view(position))
        return super().request(cmd, position, seed, path, **fields)


class GameOver(Forge):
    """Ends whose merge key is in `over` are game over."""

    def __init__(self, over: set[str], **kw):
        super().__init__(**kw)
        self.over = over

    def request(self, cmd: str, position: dict, seed: int, path: list[int], **fields) -> dict:
        r = super().request(cmd, position, seed, path, **fields)
        if r.get("kind") == "end":
            r["game_over"] = r["merge_key"] in self.over
        return r


class Rejecting(Forge):
    def request(self, cmd: str, position: dict, seed: int, path: list[int], **fields) -> dict:
        return {"kind": "rejected", "reason": "x"}


def test_fits_later_true_when_the_last_turn_has_an_end(lk, tmp_path):
    forge = Forge()
    fit = later(forge, later_game(tmp_path), lk)
    assert fit == Fit(True, (), None, False)
    assert {turn for _, turn, *_ in forge.calls} == {8, 9}


def test_fits_later_kills_carry_turn_reason_and_field(lk, tmp_path):
    g = later_game(tmp_path, oppo_turn_4_user_instants_sorceries_cast="37")
    fit = later(NoCast(), g, lk)
    assert fit.fits is False and fit.why is None
    assert fit.kills == (Kill("no_match", "oppo", 4, "other_spells", False),)
    assert str(fit.kills[0]) == "killed:no_match@oppo4:other_spells"


@pytest.mark.parametrize(
    "forge, max_steps, why",
    [
        (Forge(on_turn(8, lambda q: None, _buried)), 1, "too_large@oppo4"),
        (Rejecting(), 100, "unsupported:x@oppo4"),
    ],
)
def test_fits_later_names_a_failure(lk, tmp_path, forge, max_steps, why):
    fit = later(forge, later_game(tmp_path), lk, max_steps=max_steps)
    assert (fit.fits, fit.kills, fit.why) == (None, (), why)


def test_fits_later_names_too_many_histories_and_a_next_position_failure(lk, tmp_path):
    g = later_game(tmp_path)
    exports = []
    for life in range(MAX_HISTORIES + 1):
        e = opening(g, lk)
        e["expert"]["life"] = life
        exports.append(e)
    fit = later(Forge(), g, lk, exports=exports)
    assert (fit.fits, fit.why) == (None, "too_many_histories@oppo4")
    hidden = opening(g, lk)
    hidden["expert"]["exile"] = [{"id": 3, "name": "Bear", "sampled": True, "until_leaves": True}]
    assert later(Forge(), g, lk, exports=[hidden]).why == "hidden_until_leaves@oppo4"


def test_fits_later_stops_at_a_missing_record(lk, tmp_path):
    g = later_game(tmp_path, turns=(("oppo", 4),))
    forge = Forge()
    assert later(forge, g, lk, turns=2) == Fit(True, (), None, False)
    # user 5 has no record, so oppo 4's ends are never exported.
    assert [cmd for cmd, *_ in forge.calls if cmd == "export"] == []
    nothing = Forge()
    assert later(nothing, g, lk, side="user", n=5).fits is True and nothing.calls == []


def test_fits_later_over_needs_every_fitting_end_game_over(lk, tmp_path):
    g = later_game(tmp_path, turns=(("oppo", 4),))
    two = on_turn(8, lambda q: None, _buried)
    both = GameOver({"[0]", "[1]"}, branches=two)
    assert later(both, g, lk) == Fit(True, (), None, True)
    one = GameOver({"[1]"}, branches=two)
    assert later(one, g, lk) == Fit(True, (), None, False)
    assert [cmd for cmd, *_ in both.calls if cmd == "export"] == []


_REAL_NEXT_POSITION = next_position


def _library_at(monkeypatch, *failures: tuple[int, int]):
    """`next_position` fails with `library_mismatch` for each (seed, game turn)."""
    real = _REAL_NEXT_POSITION

    def fake(export, game, side, n, lk, seed):
        if (seed, turn_order(game.meta, side, n)) in failures:
            return "library_mismatch"
        return real(export, game, side, n, lk, seed)

    monkeypatch.setattr("wtp.evidence.next_position", fake)


def test_library_kill_must_reproduce_under_a_second_seed(lk, tmp_path, monkeypatch):
    g = later_game(tmp_path)
    killed = Kill("library_mismatch", "oppo", 4, "library", False)
    _library_at(monkeypatch, (5, 8))
    assert later(Forge(), g, lk).why == "seed_dependent@oppo4"
    _library_at(monkeypatch, (5, 8), (6, 8))
    assert later(Forge(), g, lk) == Fit(False, (killed,), None, False)
    # The second seed fails too, but on another turn.
    _library_at(monkeypatch, (5, 8), (6, 9))
    assert later(Forge(), g, lk).why == "seed_dependent@oppo4"


def _fit(fits: bool | None = True, kills=(), over=True, why=None) -> Fit:
    return Fit(fits, tuple(kills), why, over)


def test_a_fitting_game_over_end_stops_the_rebuild_by_name(lk, tmp_path):
    # One of user turn 1's two fitting ends is game over; dropping it silently would let the
    # other stand for the turn alone.
    forge = GameOver({"[1]"}, branches=on_turn(1, lambda q: None, _buried))
    r = rebuild_game(forge, quiet_game(tmp_path), [2], lk, 5, 100)[2]
    assert (r.reason, r.position) == ("game_over@user1", None)


def test_fits_later_game_over_before_the_last_record_is_inconclusive(lk, tmp_path):
    two = on_turn(8, lambda q: None, _buried)
    fit = later(GameOver({"[0]", "[1]"}, branches=two), later_game(tmp_path), lk)
    assert (fit.fits, fit.why) == (None, "game_over@oppo4")


def test_kill_on_the_last_recorded_turn_is_final(lk, tmp_path):
    g = later_game(tmp_path, turns=(("oppo", 4),), oppo_turn_4_user_instants_sorceries_cast="37")
    fit = later(NoCast(), g, lk)
    assert fit.kills == (Kill("no_match", "oppo", 4, "other_spells", True),)


# user 3 is the puzzle turn (game turn 5): a Bear on the battlefield, with a counter or without.
def _bear_end(counters: dict):
    def change(q: dict) -> None:
        q["expert"]["battlefield"] = [card(501, "Bear", power=2) | {"counters": counters}]

    return change


COUNTER, PLAIN = _bear_end({"P1P1": 1}), _bear_end({})
KILLED = Kill("no_match", "user", 4, "oppo_life", False)


def settle(lk, tmp_path, monkeypatch, fits, only=None, extra=(), turns=None, forge=None):
    """`settle_outcomes` over a puzzle turn whose two ends are the counter's and the plain Bear's.
    `fits` stands in for `fits_later`, answering from the counters of a group's first export.
    Returns the result, the `fits_later` calls, and the counter's and the plain Bear's Outcomes."""
    calls = []

    def fake(helper, game, exports, side, n, horizon, *rest):
        counters = [e["expert"]["battlefield"][0]["counters"] for e in exports]
        calls.append(((side, n), horizon, counters))
        return fits(counters[0])

    monkeypatch.setattr("wtp.evidence.fits_later", fake)
    turns = turns or (("user", 3), ("oppo", 3), ("user", 4))
    g = later_game(tmp_path, turns=turns, user_turn_3_eot_user_creatures_in_play="10")
    position = opening(g, lk) | {"turn": 5}
    counter, plain = (
        outcome(_view(e), lk) for e in Forge(on_turn(5, COUNTER, PLAIN)).branches(position)
    )
    outcomes = frozenset(only(counter, plain) if only else (counter, plain)) | frozenset(extra)
    forge = forge or Forge(on_turn(5, COUNTER, PLAIN))
    result = settle_outcomes(forge, g, 3, position, outcomes, lk, 5, 100)
    return result, calls, counter, plain


def counter_survives(counters: dict) -> Fit:
    return _fit() if counters else _fit(False, [KILLED])


def test_one_surviving_outcome_settles(lk, tmp_path, monkeypatch):
    result, calls, counter, _ = settle(lk, tmp_path, monkeypatch, counter_survives)
    assert result == (counter, (str(KILLED),))
    assert calls == [
        (("oppo", 3), HORIZON, [{"P1P1": 1}]),
        (("oppo", 3), HORIZON, [{}]),
    ]


def test_no_later_record_leaves_the_turn_ambiguous(lk, tmp_path, monkeypatch):
    turns = (("user", 3),)
    result, calls, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, turns=turns)
    assert result == ("several", ()) and calls == []


def test_inconclusive_hypothesis_blocks_the_pin(lk, tmp_path, monkeypatch):
    def fits(counters: dict) -> Fit:
        return _fit() if counters else _fit(None, why="too_large@oppo3")

    result, *_ = settle(lk, tmp_path, monkeypatch, fits)
    assert result == ("too_large@oppo3", ())


def test_mode_mismatch_rejects(lk, tmp_path, monkeypatch):
    # The graph found an Outcome that replay mode never reaches.
    missing = outcome(view(bf=(card(1, "Hawk", power=2),)), lk)
    result, calls, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, extra=(missing,))
    assert result == ("mode_mismatch", ()) and calls == []


def test_too_many_outcomes_skip_later_turns(lk, tmp_path, monkeypatch):
    monkeypatch.setattr("wtp.evidence.MAX_HISTORIES", 1)
    result, calls, *_ = settle(lk, tmp_path, monkeypatch, counter_survives)
    assert result == ("too_many_outcomes", ()) and calls == []


def test_survivor_outside_the_graph_is_not_pinned(lk, tmp_path, monkeypatch):
    # Replay mode's survivor is the counter, but the graph only found the plain Bear's Outcome.
    only = lambda counter, plain: (plain,)  # noqa: E731
    result, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, only=only)
    assert result == ("several", (str(KILLED),))


def test_a_failed_replay_of_the_puzzle_turn_names_the_turn(lk, tmp_path, monkeypatch):
    result, calls, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, forge=Rejecting())
    assert result == ("unsupported:x@user3", ()) and calls == []


class Every(set[str]):
    def __contains__(self, key: object) -> bool:
        return True


EVERY = Every()


def test_a_replayed_game_over_end_names_the_puzzle_turn(lk, tmp_path, monkeypatch):
    forge = GameOver(EVERY, branches=on_turn(5, COUNTER, PLAIN))
    result, calls, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, forge=forge)
    assert result == ("game_over@user3", ()) and calls == []


def test_game_over_is_judged_after_several_and_before_too_many_outcomes(lk, tmp_path, monkeypatch):
    forge = GameOver(EVERY, branches=on_turn(5, COUNTER, PLAIN))
    result, *_ = settle(
        lk, tmp_path, monkeypatch, counter_survives, forge=forge, turns=(("user", 3),)
    )
    assert result == ("several", ())
    monkeypatch.setattr("wtp.evidence.MAX_HISTORIES", 1)
    result, *_ = settle(lk, tmp_path, monkeypatch, counter_survives, forge=forge)
    assert result == ("game_over@user3", ())


# Task 9. Puzzle turn user 3 ends with a Bear and two lands, one tapped, so the two ends differ
# only in which land is up. The fake helper's `held_up` follows the tapped land; `settle_mana`
# groups the ends by what they hold, and the opponent's next turn (oppo 3) can say which was real.
LANDS = {
    "user_turn_3_eot_user_creatures_in_play": "10",
    "user_turn_3_eot_user_lands_in_play": "1|2",
}
CAST = {"oppo_turn_3_user_instants_sorceries_cast": "37"}  # Bounce
NEXT = (("user", 3), ("oppo", 3), ("user", 4))
PINGER = "CARDNAME deals 1 damage to any target."
IDS = {
    "Bounce": 37,
    "Peek": 63,
    "Magnificent End": 88,
    "Convoker": 90,
    "Delver": 91,
    "Shore Up": 92,
    "Scaled Bolt": 93,
    "Untapper": 94,
}  # the record's ids for the cards held


def play(name: str, ability: str | None = None, x: int | None = None) -> dict:
    return {"name": name, "ability": ability, "x": x}


def held(*plays: dict, unpriced=()) -> dict:
    return {"plays": list(plays), "unpriced": [play(n) for n in unpriced]}


def _tapped(p: dict) -> str:
    return next(c["name"] for c in p["expert"]["battlefield"] if c.get("tapped"))


def _lands_end(tapped: str, hand=(), graveyard=(), board=()):
    def change(q: dict) -> None:
        q["expert"]["battlefield"] = [
            card(501, "Bear", power=2),
            card(502, "Forest", tapped == "Forest"),
            card(503, "Swamp", tapped == "Swamp"),
            *board,
        ]
        q["expert"]["hand"] = [card(600 + i, n) for i, n in enumerate(hand)]
        q["expert"]["graveyard"] = [card(700 + i, n) for i, n in enumerate(graveyard)]

    return change


def settle_held(
    lk, tmp_path, by_land, hand=("Bounce",), graveyard=(), board=(), forge=None, pinned=None,
    turns=NEXT, **cols,
):  # fmt: skip
    """`settle_mana` over two ends, the Swamp tapped and the Forest tapped, holding `by_land`'s
    `held_up` for the land left up."""
    in_hand = {"user_turn_3_eot_user_cards_in_hand": "|".join(str(IDS[n]) for n in hand)}
    g = later_game(tmp_path, turns=turns, **(LANDS | CAST | in_hand | cols))
    position = opening(g, lk) | {"turn": 5}
    ends = (_lands_end(t, hand, graveyard, board) for t in ("Swamp", "Forest"))
    branches = on_turn(5, *ends)
    forge = forge or Forge(branches, held=lambda p: by_land[_tapped(p)])
    pinned = pinned or outcome(_view(branches(position)[0]), lk)
    return settle_mana(forge, g, 3, position, pinned, lk, 5, 100)


BOUNCE = held(play("Bounce"))
NOTHING = held()
ONLY_SWAMP = {"Swamp": BOUNCE, "Forest": NOTHING}
NO_CAST = {"oppo_turn_3_user_instants_sorceries_cast": ""}


def test_held_up_is_determined_when_every_payment_agrees(lk, tmp_path):
    result = settle_held(lk, tmp_path, {"Swamp": BOUNCE, "Forest": BOUNCE}, **NO_CAST)
    assert result == Held(("Bounce",), (), "determined")


def test_held_up_is_proven_by_a_held_play_on_the_next_turn(lk, tmp_path):
    # Magnificent End held, then cast on the opponent's turn: only the end that held it fits. Its
    # own "costs {3} less" is the price the end already counted, so it voids nothing.
    end = held(play("Magnificent End"))
    result = settle_held(
        lk, tmp_path, {"Swamp": end, "Forest": NOTHING}, hand=("Magnificent End",),
        oppo_turn_3_user_instants_sorceries_cast="88",
    )  # fmt: skip
    assert result == Held(("Magnificent End",), (), "proven"), result


def test_an_activation_is_evidence(lk, tmp_path):
    by_land = {"Swamp": held(play("Pinger", PINGER)), "Forest": NOTHING}
    result = settle_held(
        lk, tmp_path, by_land, hand=(), board=(card(504, "Pinger", power=1),),
        oppo_turn_3_user_instants_sorceries_cast="", oppo_turn_3_user_abilities="300",
        oppo_turn_3_eot_user_creatures_in_play="14", user_turn_3_eot_user_creatures_in_play="10|14",
    )  # fmt: skip
    assert result == Held((f"Pinger: {PINGER}",), (), "proven")


def test_a_play_drawn_on_the_next_turn_is_not_evidence(lk, tmp_path):
    # Peek is held; Bounce, drawn by Peek on the opponent's turn, is cast too, but was never held.
    by_land = {"Swamp": held(play("Peek")), "Forest": NOTHING}
    result = settle_held(
        lk, tmp_path, by_land, hand=("Peek",), oppo_turn_3_user_instants_sorceries_cast="63|37"
    )
    assert result == Held(("Peek",), (), "proven")


def test_evidence_is_void_when_a_permanent_with_mana_entered(lk, tmp_path):
    # A Treasure made on the opponent's turn could have paid for the cast, so it proves no price.
    result = settle_held(lk, tmp_path, ONLY_SWAMP, oppo_turn_3_eot_user_non_creatures_in_play="20")
    assert result == Held(None, (), "ungraded:mana_gained")


def test_evidence_is_void_when_a_play_that_turn_adds_mana(lk, tmp_path):
    result = settle_held(lk, tmp_path, ONLY_SWAMP, oppo_turn_3_user_abilities="304")
    assert result == Held(None, (), "ungraded:mana_gained")


def test_a_treasure_made_by_a_play_voids_evidence(lk, tmp_path):
    result = settle_held(lk, tmp_path, ONLY_SWAMP, oppo_turn_3_user_abilities="302")
    assert result == Held(None, (), "ungraded:mana_gained")


# Untapping a creature makes no mana unless the expert has a mana ability for it to use.
UNTAP_IT = {"oppo_turn_3_user_abilities": "307"}


def test_untapping_a_creature_voids_evidence_when_the_expert_has_a_mana_source(lk, tmp_path):
    elf = {"user_turn_3_eot_user_creatures_in_play": "10|13"}
    result = settle_held(
        lk, tmp_path, ONLY_SWAMP, board=(card(505, "Mana Elf"),), **UNTAP_IT, **elf
    )
    assert result == Held(None, (), "ungraded:mana_gained")


def test_untapping_a_creature_voids_evidence_when_the_expert_has_a_granter(lk, tmp_path):
    lord = {"user_turn_3_eot_user_creatures_in_play": "10|32"}
    result = settle_held(
        lk, tmp_path, ONLY_SWAMP, board=(card(505, "Elf Lord"),), **UNTAP_IT, **lord
    )
    assert result == Held(None, (), "ungraded:mana_gained")


def test_untapping_a_creature_stays_gradeable_with_no_mana_source(lk, tmp_path):
    assert settle_held(lk, tmp_path, ONLY_SWAMP, **UNTAP_IT) == Held(("Bounce",), (), "proven")


def test_a_permanent_whose_treasure_trigger_can_fire_on_their_turn_voids_evidence(lk, tmp_path):
    cols = {"user_turn_3_eot_user_non_creatures_in_play": "27"}  # Splendor, on an opponent's draw
    result = settle_held(lk, tmp_path, ONLY_SWAMP, board=(card(505, "Splendor"),), **cols)
    assert result == Held(None, (), "ungraded:mana_gained")


def test_an_enters_trigger_already_spent_voids_nothing(lk, tmp_path):
    cols = {"user_turn_3_eot_user_creatures_in_play": "10|19"}  # Treasure Maker, on entering
    result = settle_held(lk, tmp_path, ONLY_SWAMP, board=(card(505, "Treasure Maker"),), **cols)
    assert result == Held(("Bounce",), (), "proven")


def test_a_permanent_that_untaps_on_a_trigger_voids_evidence(lk, tmp_path):
    cols = {"user_turn_3_eot_user_creatures_in_play": "10|94"}  # Untapper
    result = settle_held(lk, tmp_path, ONLY_SWAMP, board=(card(505, "Untapper"),), **cols)
    assert result == Held(None, (), "ungraded:mana_gained")


def test_a_plays_own_untap_does_not_void_its_own_evidence(lk, tmp_path):
    # Shore Up's "Untap it" could not have paid for Shore Up, whatever a mana creature does with it.
    result = settle_held(
        lk, tmp_path, {"Swamp": held(play("Shore Up")), "Forest": NOTHING}, hand=("Shore Up",),
        board=(card(505, "Mana Elf"),), user_turn_3_eot_user_creatures_in_play="10|13",
        oppo_turn_3_user_instants_sorceries_cast="92",
    )  # fmt: skip
    assert result == Held(("Shore Up",), (), "proven")


def test_a_plays_untap_still_voids_another_plays_evidence(lk, tmp_path):
    result = settle_held(
        lk, tmp_path, {"Swamp": held(play("Bounce")), "Forest": NOTHING}, hand=("Bounce",),
        board=(card(505, "Mana Elf"),), user_turn_3_eot_user_creatures_in_play="10|13",
        oppo_turn_3_user_instants_sorceries_cast="37|92",
    )  # fmt: skip
    assert result == Held(None, (), "ungraded:mana_gained")


@pytest.mark.parametrize("name", ["Convoker", "Delver"])
def test_a_convoke_or_delve_cast_is_no_evidence(lk, tmp_path, name):
    # Their cost can fall with no mana gained: tapped creatures, a fuller graveyard.
    result = settle_held(
        lk, tmp_path, {"Swamp": held(play(name)), "Forest": NOTHING}, hand=(name,),
        oppo_turn_3_user_instants_sorceries_cast=str(IDS[name]),
    )  # fmt: skip
    assert result == Held(None, (), "ungraded:several")


KNIFE = {
    "user_turn_3_eot_user_creatures_in_play": "10|89",
    "oppo_turn_3_user_instants_sorceries_cast": "",
    "oppo_turn_3_user_abilities": "300",  # the first of its two abilities
    "oppo_turn_3_eot_user_creatures_in_play": "89",
}


def test_an_unmatched_activation_is_no_evidence_for_a_card_with_two_abilities(lk, tmp_path):
    by_land = {"Swamp": held(play("Knife", "Forge's own wording")), "Forest": NOTHING}
    result = settle_held(
        lk, tmp_path, by_land, hand=(), board=(card(504, "Knife", power=1),), **KNIFE
    )
    assert result == Held(None, (), "ungraded:several")


def test_an_unmatched_activation_is_evidence_for_a_card_with_one_ability(lk, tmp_path):
    by_land = {"Swamp": held(play("Pinger", "Forge's own wording")), "Forest": NOTHING}
    cols = KNIFE | {"user_turn_3_eot_user_creatures_in_play": "10|14"}
    cols["oppo_turn_3_eot_user_creatures_in_play"] = "14"
    result = settle_held(
        lk, tmp_path, by_land, hand=(), board=(card(504, "Pinger", power=1),), **cols
    )
    assert result == Held(("Pinger: Forge's own wording",), (), "proven")


def test_an_end_that_leaves_the_evidence_play_unpriced_may_have_held_it(lk, tmp_path):
    # The Forest end couldn't price Bounce, so it may hold it: the cast can't rule that end out.
    by_land = {"Swamp": BOUNCE, "Forest": held(unpriced=["Bounce"])}
    assert settle_held(lk, tmp_path, by_land) == Held(None, ("Bounce",), "ungraded:several")


def test_a_graveyard_only_name_is_not_evidence(lk, tmp_path):
    # A copy drawn on the opponent's turn could have cost less than the graveyard one.
    result = settle_held(lk, tmp_path, ONLY_SWAMP, hand=(), graveyard=("Bounce",))
    assert result == Held(None, (), "ungraded:several")


def test_held_up_ungraded_when_groups_disagree_without_evidence(lk, tmp_path):
    result = settle_held(lk, tmp_path, ONLY_SWAMP, **NO_CAST)
    assert result == Held(None, (), "ungraded:several")


def test_held_up_ungraded_when_groups_disagree_on_x_alone(lk, tmp_path):
    by_land = {"Swamp": held(play("Bounce", x=1)), "Forest": held(play("Bounce", x=2))}
    assert settle_held(lk, tmp_path, by_land) == Held(None, (), "ungraded:several")


def test_held_up_ungraded_without_a_next_turn_record(lk, tmp_path):
    result = settle_held(lk, tmp_path, ONLY_SWAMP, turns=(("user", 3),))
    assert result == Held(None, (), "ungraded:several")


def test_held_up_ungraded_when_evidence_kills_every_group(lk, tmp_path):
    by_land = {"Swamp": BOUNCE, "Forest": held(play("Peek"))}
    result = settle_held(
        lk, tmp_path, by_land, hand=("Bounce", "Peek"),
        oppo_turn_3_user_instants_sorceries_cast="37|63",
    )  # fmt: skip
    assert result == Held(None, (), "ungraded:none")


def test_ends_differing_only_in_unpriced_plays_are_one_group(lk, tmp_path):
    by_land = {
        "Swamp": held(play("Bounce"), unpriced=["Peek"]),
        "Forest": held(play("Bounce"), unpriced=["Tax"]),
    }
    result = settle_held(lk, tmp_path, by_land)
    assert result == Held(("Bounce",), ("Peek", "Tax"), "determined")


def test_held_plays_are_written_with_their_ability_and_x(lk, tmp_path):
    h = held(play("Stroke of Genius", x=3), play("Pinger", PINGER))
    result = settle_held(lk, tmp_path, {"Swamp": h, "Forest": h})
    assert result == Held((f"Pinger: {PINGER}", "Stroke of Genius (X=3)"), (), "determined")


def test_held_up_ungraded_with_a_named_unsupported_source(lk, tmp_path):
    by_land = {"Swamp": "unsupported_source", "Forest": NOTHING}
    result = settle_held(lk, tmp_path, by_land)
    assert result == Held(None, (), "ungraded:unsupported_source")


def test_held_up_ungraded_with_a_pricing_error(lk, tmp_path):
    by_land = {"Swamp": "held_up_error:IllegalStateException", "Forest": NOTHING}
    result = settle_held(lk, tmp_path, by_land)
    assert result == Held(None, (), "ungraded:held_up_error:IllegalStateException")


def test_only_settle_mana_asks_for_held_up(lk, tmp_path):
    sent: list[dict] = []

    class Spy(Forge):
        def request(self, cmd, position, seed, path, **fields):
            sent.append(fields)
            return super().request(cmd, position, seed, path, **fields)

    settle_held(
        lk,
        tmp_path,
        {"Swamp": BOUNCE, "Forest": BOUNCE},
        forge=Spy(
            on_turn(5, *(_lands_end(t, ("Bounce",), (), ()) for t in ("Swamp", "Forest"))),
            held=lambda p: BOUNCE,
        ),
        **NO_CAST,
    )
    assert sent and all(f.get("held_up") is True for f in sent)


def test_held_up_ungraded_when_no_end_has_the_pinned_outcome(lk, tmp_path):
    other = outcome(view(bf=(card(1, "Hawk", power=2),)), lk)
    result = settle_held(lk, tmp_path, ONLY_SWAMP, pinned=other)
    assert result == Held(None, (), "ungraded:mode_mismatch")


def test_held_up_ungraded_when_a_kept_end_is_game_over(lk, tmp_path):
    branches = on_turn(5, _lands_end("Swamp", ("Bounce",)), _lands_end("Forest", ("Bounce",)))
    forge = GameOver(EVERY, branches=branches, held=lambda p: BOUNCE)
    result = settle_held(lk, tmp_path, ONLY_SWAMP, forge=forge)
    assert result == Held(None, (), "ungraded:game_over@user3")


def test_held_up_ungraded_when_the_puzzle_turn_fails_to_replay(lk, tmp_path):
    result = settle_held(lk, tmp_path, ONLY_SWAMP, forge=Rejecting())
    assert result == Held(None, (), "ungraded:unsupported:x@user3")


COLORS = ("White", "Blue", "Black", "Red", "Green")


def _room(color: str):
    def change(q: dict) -> None:
        q["expert"]["battlefield"].append(
            {"id": 900, "name": "Forest", "chosen_colors": [color.lower()]}
        )

    return change


def _both(*changes):
    def change(q: dict) -> None:
        for c in changes:
            c(q)

    return change


def color_run(lk, tmp_path, monkeypatch, fits, colors=COLORS, bears=(0,)):
    """User turn 2's rebuild over one end of user turn 1 per (counters on a Bear, Room color),
    with `fits_later` answering from that pair, and the (counters, color) of each call. The Room
    is a Forest named like a land the record has, with a chosen color."""
    calls = []

    def fake(helper, game, exports, side, n, horizon, lk, seed, max_steps, tap_opponent=False):
        bf = exports[0]["expert"]["battlefield"]
        key = (bf[0]["counters"].get("P1P1", 0), bf[1]["chosen_colors"][0].capitalize())
        calls.append(key)
        return fits(*key)

    monkeypatch.setattr(history, "fits_later", fake)
    monkeypatch.setattr("wtp.evidence.fits_later", fake)
    cols = {f"{s}_turn_{n}_eot_user_creatures_in_play": "10" for s, n in QUIET}
    cols |= {f"{s}_turn_{n}_eot_user_lands_in_play": "1" for s, n in QUIET}
    forge = Forge(on_turn(1, *[_both(_bear(k), _room(c)) for k in bears for c in colors]))
    r = rebuild_game(forge, quiet_game(tmp_path, **cols), [2], lk, 5, 100)[2]
    return r, calls


def test_color_only_roots_count_once(lk, tmp_path, monkeypatch):
    # Ten roots, two of them distinct: the colors are one history for the cap on histories.
    killed = Kill("no_match", "user", 2, "oppo_life", False)
    r, calls = color_run(
        lk,
        tmp_path,
        monkeypatch,
        lambda b, c: _fit() if not b else _fit(False, [killed]),
        bears=(0, 1),
    )
    assert (r.reason, r.detail) == (None, "later_turns")
    assert sorted(c for c, _ in r.color_roots) == sorted(COLORS)
    # The two groups, then the kept group's colors one by one.
    assert len(calls) == 2 + len(COLORS)


def test_more_roots_than_the_color_cap_are_too_many(lk, tmp_path, monkeypatch):
    # Six distinct histories pass the cap on histories, but 30 roots are past MAX_COLOR_VARIANTS.
    r, _ = color_run(lk, tmp_path, monkeypatch, lambda b, c: _fit(), bears=range(6))
    assert (r.reason, r.histories, r.position) == ("too_many_histories", 30, None)
    assert MAX_COLOR_VARIANTS == 25 and r.differs == ("counters",)


def test_later_turns_still_narrow_the_color(lk, tmp_path, monkeypatch):
    killed = Kill("no_match", "user", 2, "oppo_life", False)
    r, calls = color_run(
        lk, tmp_path, monkeypatch, lambda b, c: _fit() if c == "Green" else _fit(False, [killed])
    )
    assert r.reason is None and r.position is not None
    assert [c for c, _ in r.color_roots] == ["Green"]
    assert r.color_roots[0][1] == r.position
    assert r.position["expert"]["battlefield"][1]["chosen_colors"] == ["green"]
    # One group, so no settle_roots; each color is asked on its own.
    assert calls == [(0, c) for c in COLORS]
    assert r.kills == (str(killed),) * 4


def test_color_roots_in_color_order(lk, tmp_path, monkeypatch):
    asked = []

    def order(colors, cards):
        asked.append((set(colors), Counter(c.name for c in cards)))
        return sorted(colors, reverse=True)

    monkeypatch.setattr("wtp.evidence.color_order", order)
    r, _ = color_run(
        lk, tmp_path, monkeypatch, lambda b, c: _fit(), colors=("Blue", "Red", "Green")
    )
    assert r.reason is None  # three colors survive, and that isn't an ambiguous history
    assert [c for c, _ in r.color_roots] == ["Red", "Green", "Blue"]
    assert r.position == r.color_roots[0][1] and r.histories == 1
    # The expert's Room: their deck, every copy.
    assert asked == [({"Blue", "Red", "Green"}, Counter(Forest=9, Bear=4, Hawk=2, Swamp=3))]


def test_a_room_that_never_varied_has_no_color_roots(lk, tmp_path, monkeypatch):
    r, _ = color_run(lk, tmp_path, monkeypatch, lambda b, c: _fit(), colors=("Green",))
    assert (r.reason, r.color_roots) == (None, ())


def _surveiled(q: dict) -> None:
    # The sampled top card put into the graveyard: the next start hides it (`_next_card`).
    q["expert"]["graveyard"].append(q["expert"]["library"].pop(0))


def picked_run(lk, tmp_path, *changes, **columns):
    """User turn 2's rebuild over one end of user turn 1 per change."""
    g = quiet_game(tmp_path, **columns)
    return rebuild_game(Forge(on_turn(1, *changes)), g, [2], lk, 5, 100)[2]


def test_histories_differing_only_by_an_unseen_placement_are_one_pick(lk, tmp_path):
    r = picked_run(lk, tmp_path, _surveiled, lambda q: None)
    assert (r.reason, r.histories, r.detail) == (None, 1, history.PICKED)
    # The first history, its placed card hidden: the pick never names it.
    assert r.position is not None
    assert [sorted(c) for c in r.position["expert"]["graveyard"]] == [["hidden", "id"]]
    assert r == picked_run(lk, tmp_path, _surveiled, lambda q: None)


BEARS = {f"{s}_turn_{n}_eot_user_creatures_in_play": "10" for s, n in QUIET}


@pytest.mark.parametrize(
    ("other", "columns", "differs"),
    [
        (_buried, {}, ("graveyard",)),
        (_bear(1), BEARS, ("counters", "graveyard")),
    ],
)
def test_a_known_card_or_a_counter_keeps_placements_apart(lk, tmp_path, other, columns, differs):
    first = _both(_surveiled, _bear(0)) if columns else _surveiled
    r = picked_run(lk, tmp_path, first, other, **columns)
    assert (r.reason, r.detail, r.differs) == ("ambiguous_history", "later_turns:several", differs)


def test_a_placed_card_that_could_act_from_the_graveyard_refuses_the_pick(lk, tmp_path):
    # Echo Bolt is in the sampled library, so it may be the card the surveil put there.
    r = picked_run(lk, tmp_path, _surveiled, lambda q: None, **{"deck_Echo Bolt": "1"})
    assert (r.reason, r.detail, r.differs) == ("ambiguous_history", "later_turns:several",
                                               ("graveyard",))  # fmt: skip


@pytest.mark.parametrize("killed", [{True}, {True, False}])
def test_a_history_the_later_turns_killed_is_never_the_pick(lk, tmp_path, monkeypatch, killed):
    def fake(helper, game, exports, side, n, horizon, lk, seed, max_steps, tap_opponent=False):
        return _fit(False) if bool(exports[0]["expert"]["graveyard"]) in killed else _fit()

    monkeypatch.setattr(history, "fits_later", fake)
    r = picked_run(lk, tmp_path, _surveiled, lambda q: None)
    if len(killed) == 2:
        assert (r.reason, r.position, r.detail) == ("ambiguous_history", None, "later_turns:none")
    else:
        assert (r.reason, r.detail) == (None, history.PICKED)
        assert r.position is not None and r.position["expert"]["graveyard"] == []


@pytest.mark.parametrize(
    ("field", "reason", "detail"),
    [
        ("oppo_life", None, history.PICKED),
        # Only the surveiled placement differs from the killed history in its graveyard, and the
        # other may be the real one.
        ("library", "ambiguous_history", "later_turns:unattributed:killed:no_match@user2:library"),
    ],
)
def test_a_kill_must_be_attributable_whichever_placement_is_real(
    lk, tmp_path, monkeypatch, field, reason, detail
):
    def fake(helper, game, exports, side, n, horizon, lk, seed, max_steps, tap_opponent=False):
        bear = exports[0]["expert"]["battlefield"][0]
        return (
            _fit(False, [Kill("no_match", "user", 2, field, False)]) if bear["counters"] else _fit()
        )

    monkeypatch.setattr(history, "fits_later", fake)
    monkeypatch.setattr("wtp.evidence.fits_later", fake)
    first = _both(_surveiled, _bear(0))
    r = picked_run(lk, tmp_path, first, _bear(0), _bear(1), **BEARS)
    assert (r.reason, r.detail) == (reason, detail)


class Recorder:
    def __init__(self):
        self.asked: list[tuple[str, dict]] = []

    def request(self, cmd: str, **fields) -> dict:
        self.asked.append((cmd, fields))
        if cmd == "export":
            return {"position": {}}
        return {"kind": "rejected", "reason": "stop"}


def test_the_fixed_color_rides_the_settling_replays(lk, tmp_path):
    g = game(tmp_path, user_turn_2_eot_user_life="20.0", user_turn_2_eot_oppo_life="20.0")
    color = {"color": "Green"}
    pinned = outcome(START, lk)
    for run in (
        lambda h, c: settle_outcomes(h, g, 2, {}, frozenset({pinned}), lk, 7, 10, c),
        lambda h, c: settle_mana(h, g, 2, {}, pinned, lk, 7, 10, c),
    ):
        h = Recorder()
        run(h, color)
        assert [f["choice_overrides"] for _, f in h.asked] == [color]
        h = Recorder()
        run(h, None)
        assert all("choice_overrides" not in f for _, f in h.asked)
    h = Recorder()
    export_end(h, {}, 7, (0,), ALLOW, None, color)
    assert h.asked[0][1]["choice_overrides"] == color


# Prepare: a prepared instant's spell is cast from its creature, so the helper prices it by the
# spell's name. A cast of it is recorded under the spell's own card ID, and the creature (not the
# spell) is what the end holds.
HASTY = {"user_turn_3_eot_user_creatures_in_play": "10|100",
         "oppo_turn_3_eot_user_creatures_in_play": "10|100"}  # fmt: skip
TRICK = held(play("Tst Trick"))


def test_prepared_instant_is_held_up(lk, tmp_path):
    result = settle_held(
        lk, tmp_path, {"Swamp": TRICK, "Forest": TRICK}, hand=(), board=(card(504, "Tst Hasty"),),
        **NO_CAST, **HASTY,
    )  # fmt: skip
    assert result == Held(("Tst Trick",), (), "determined")


def test_held_up_instant_cast_next_turn_is_proven(lk, tmp_path):
    result = settle_held(
        lk, tmp_path, {"Swamp": TRICK, "Forest": NOTHING}, hand=(), board=(card(504, "Tst Hasty"),),
        **HASTY | {"oppo_turn_3_user_instants_sorceries_cast": "101"},
    )  # fmt: skip
    assert result == Held(("Tst Trick",), (), "proven")
