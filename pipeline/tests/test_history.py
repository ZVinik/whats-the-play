from dataclasses import replace
from itertools import count

import pytest
from conftest import game_row, write_replay
from test_lines import Helper
from test_matching import PASS, START, Graph, activate, attack, card, cast, rec, view
from wtp.forge import HelperError
from wtp.history import TurnReplay, allow_lists, replay_turn
from wtp.lines import expert_line
from wtp.matching import (
    Progress,
    Recorded,
    match_lines,
    normalise,
    option_progress,
    outcome,
    recorded_turn,
)
from wtp.replay import iter_games

PUMP = normalise("CARDNAME gets +1/+1 until end of turn.", "Pump Bear")
PUMP_BEAR = card(12, "Pump Bear", power=2)
PUMPS = view(bf=(PUMP_BEAR,))
_fps = count()


def decision(*options: dict, kind="priority", player="expert", state=START, fp=None) -> dict:
    return {"kind": kind, "player": player, "phase": "MAIN1", "state": state,
            "fingerprint": fp or f"fp{next(_fps)}", "options": list(options)}  # fmt: skip


def end(state: dict, merge_key: str, fp: str | None = None) -> dict:
    return {"kind": "end", "state": state, "fingerprint": fp or merge_key, "merge_key": merge_key}


class Stub:
    """`step` replies by path; records every path asked for."""

    def __init__(self, replies: dict[tuple[int, ...], dict | HelperError]):
        self.replies, self.paths = replies, []

    def request(self, cmd: str, **fields) -> dict:
        assert cmd == "step" and fields["allow"] == ALLOW
        path = tuple(fields["path"])
        self.paths.append(path)
        reply = self.replies[path]
        if isinstance(reply, HelperError):
            raise reply
        return reply


ALLOW = {"expert": [], "opponent": []}
OPPONENT_TURN = {"stub": True, "active": "opponent"}


def replay(stub: Stub, r, lk, position=None, max_steps=100) -> TurnReplay:
    return replay_turn(stub, position or {"stub": True}, r, ALLOW, lk, 7, max_steps)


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


def test_other_players_cast_advances_other_spells(lk):
    r = rec(START, other_spells=("Bounce",))
    bounce = cast(7, "Bounce")
    begin = Progress()
    assert option_progress(bounce, "expert", "opponent", {}, begin, r, lk) == Progress(
        (0, 0, 0, 0, 1)
    )
    assert option_progress(bounce, "opponent", "opponent", {}, begin, r, lk) is None
    stub = Stub(
        {
            (): decision(bounce, PASS, player="opponent"),
            (1,): decision(bounce, PASS),
            (1, 0): end(START, "cast"),
            (1, 1): end(START, "passed"),
        }
    )
    assert replay(stub, r, lk, OPPONENT_TURN).ends == (("cast", (1, 0)),)
    assert (0,) not in stub.paths


def test_allow_lists_take_casts_lands_and_logged_activations(lk, tmp_path):
    columns = dict(
        oppo_turn_2_eot_user_life="20.0",
        oppo_turn_2_eot_oppo_life="20.0",
        oppo_turn_2_eot_user_lands_in_play="2",
        oppo_turn_2_eot_user_creatures_in_play="21|19|13",
        user_turn_3_lands_played="1",
        user_turn_3_creatures_cast="10",
        user_turn_3_user_instants_sorceries_cast="15",
        user_turn_3_oppo_instants_sorceries_cast="37",
        user_turn_3_eot_user_life="20.0",
        user_turn_3_eot_oppo_life="20.0",
    )
    # 1003 is the Swamp's mana ability, 302 Treasure Maker's trigger: neither is an option.
    logged = game(tmp_path, **columns, user_turn_3_user_abilities="310|1003|302")
    allow = allow_lists(logged, "user", 3, lk)
    assert sorted(allow["expert"]) == ["Bear", "Forest", "Pump Bear", "Tapper"]
    assert allow["opponent"] == ["Bounce"]
    assert recorded_turn(logged, 3, lk).activations == (PUMP,)
    unlogged = game(tmp_path, **columns, user_turn_3_user_abilities="1003|302")
    assert sorted(allow_lists(unlogged, "user", 3, lk)["expert"]) == ["Bear", "Forest", "Tapper"]
    assert recorded_turn(unlogged, 3, lk).activations == ()


def test_activations_are_counted(lk):
    stub = Stub(
        {
            (): decision(activate(12), PASS, state=PUMPS),
            (0,): decision(activate(12), PASS, state=PUMPS),
            (0, 0): end(PUMPS, "two"),
            (0, 1): end(PUMPS, "one"),
            (1,): end(PUMPS, "zero"),
        }
    )
    t = replay_turn(stub, {}, rec(PUMPS, activations=(PUMP,)), ALLOW, lk, 7, 100)
    assert t == TurnReplay(None, (("one", (0, 1)),), 4)
    assert (0, 0) not in stub.paths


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


def test_ends_differing_in_graveyard_stay_apart(lk):
    milled = {**START, "expert": {**START["expert"], "graveyard": [card(8, "Bear")]}}
    kept = {**START, "expert": {**START["expert"], "graveyard": []}}
    assert outcome(milled, lk) == outcome(kept, lk)
    stub = Stub({(): decision(PASS, PASS), (0,): end(milled, "m"), (1,): end(kept, "k")})
    assert replay(stub, rec(START), lk).ends == (("m", (0,)), ("k", (1,)))


def test_replay_turn_follows_only_consistent_options(lk):
    stub = Stub(
        {
            (): decision(attack(5), attack(), kind="attackers"),
            (0,): end(START, "attacked"),
        }
    )
    assert replay(stub, rec(START, attackers=("Hawk",)), lk).ends == (("attacked", (0,)),)
    assert stub.paths == [(), (0,)]


def test_payment_variants_are_one_end(lk):
    bear = view(bf=(card(2, "Bear", power=2),))
    stub = Stub(
        {
            (): decision(cast(2, "Bear"), state=view(hand=[card(2, "Bear")])),
            (0,): decision({"pay": [3, 4]}, {"pay": [3, 9]}, kind="payment"),
            (0, 0): end(bear, "bear", fp="tapped 3 4"),
            (0, 1): end(bear, "bear", fp="tapped 3 9"),
        }
    )
    t = replay(stub, rec(bear, creatures=("Bear",)), lk)
    assert t.ends == (("bear", (0, 0)),) and t.steps == 4


def test_blocks_node_filtered_by_record(lk):
    blocks = ({"blocks": {}}, {"blocks": {"21": [5]}}, {"blocks": {"21": [5, 3]}})
    stub = Stub({(): decision(*blocks, kind="blocks"), (1,): end(START, "blocked")})
    r = rec(START, blocked=("Bear",), blocking=("Hawk",))
    assert replay(stub, r, lk, OPPONENT_TURN).ends == (("blocked", (1,)),)
    assert stub.paths == [(), (1,)]


@pytest.mark.parametrize(
    "replies, max_steps, reason",
    [
        ({(): decision(PASS), (0,): end(view(olife=19), "x")}, 100, "no_match"),
        ({(): decision(PASS), (0,): {"kind": "rolled_back"}}, 100, "no_match"),
        ({(): decision(PASS), (0,): end(START, "x")}, 1, "too_large"),
        ({(): decision(PASS), (0,): {"kind": "rejected", "reason": "x"}}, 100, "unsupported:x"),
        ({(): HelperError("forge_exception", "boom")}, 100, "step:forge_exception"),
    ],
)
def test_replay_turn_reasons(lk, replies, max_steps, reason):
    t = replay(Stub(replies), rec(START), lk, max_steps=max_steps)
    assert (t.reason, t.ends) == (reason, ())


def test_dead_helper_propagates(lk):
    with pytest.raises(HelperError):
        replay(Stub({(): HelperError("helper_died")}), rec(START), lk)


def test_both_players_priority_on_one_view_are_two_decisions(lk):
    # The view has no priority holder, so the opponent's pass leaves the expert a node with the
    # opponent's fingerprint; it must still be walked.
    r = rec(START, other_spells=("Bounce",))
    stub = Stub(
        {
            (): decision(PASS, player="opponent", fp="same"),
            (0,): decision(cast(7, "Bounce"), PASS, fp="same"),
            (0, 0): end(START, "cast"),
            (0, 1): end(START, "passed"),
        }
    )
    assert replay(stub, r, lk, OPPONENT_TURN).ends == (("cast", (0, 0)),)


def test_logged_text_that_is_also_a_trigger_rejects_the_turn(lk, tmp_path):
    def logged(creature: str, ability: str) -> Recorded:
        g = game(
            tmp_path,
            oppo_turn_2_eot_user_life="20.0",
            oppo_turn_2_eot_oppo_life="20.0",
            oppo_turn_2_eot_user_creatures_in_play=creature,
            user_turn_3_user_abilities=ability,
            user_turn_3_eot_user_life="20.0",
            user_turn_3_eot_oppo_life="20.0",
        )
        return recorded_turn(g, 3, lk)

    r = logged("78", "311")  # Counter Elf: its ability and its trigger read the same
    assert r.rejected == "ambiguous_activation"
    stub = Stub({})
    assert replay(stub, r, lk) == TurnReplay("ambiguous_activation", (), 0)
    assert stub.paths == []
    assert logged("21", "310").rejected is None


def test_a_trigger_containing_the_logged_text_spends_no_activation(lk):
    r = rec(START, activations=(PUMP,))
    names = {12: "Pump Bear", 13: "Rage Bear"}
    assert option_progress(activate(13), "expert", "expert", names, Progress(), r, lk) is None
    assert option_progress(activate(12), "expert", "expert", names, Progress(), r, lk) == Progress(
        acts=(PUMP,)
    )


def test_expert_line_rejects_an_ambiguous_record_before_any_graph(lk):

    h = Helper(ai={})
    v = expert_line(h, {}, replace(rec(START), rejected="ambiguous_activation"), lk, 7, 100)
    assert (v.reason, v.outcome, h.calls) == ("ambiguous_activation", None, [])
