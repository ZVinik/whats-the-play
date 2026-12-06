import pytest
from test_history import ALLOW, PUMP, PUMPS, decision, end, game
from test_matching import GAIN, PASS, START, activate, attack, card, cast, firing, rec, view
from wtp.forge import HelperError
from wtp.matching import Progress, Recorded, option_progress, outcome, recorded_turn
from wtp.turn_replay import TurnReplay, allow_lists, replay_turn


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


OPPONENT_TURN = {"stub": True, "active": "opponent"}


def replay(stub: Stub, r, lk, position=None, max_steps=100) -> TurnReplay:
    return replay_turn(stub, position or {"stub": True}, r, ALLOW, lk, 7, max_steps)


def pairs(t: TurnReplay) -> tuple[tuple[str, tuple[int, ...]], ...]:
    return tuple((key, path) for key, path, _ in t.ends)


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
    assert pairs(replay(stub, r, lk, OPPONENT_TURN)) == (("cast", (1, 0)),)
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
    assert pairs(t) == (("one", (0, 1)),) and t.steps == 4
    assert (0, 0) not in stub.paths


def test_ends_differing_in_graveyard_stay_apart(lk):
    milled = {**START, "expert": {**START["expert"], "graveyard": [card(8, "Bear")]}}
    kept = {**START, "expert": {**START["expert"], "graveyard": []}}
    assert outcome(milled, lk) == outcome(kept, lk)
    stub = Stub({(): decision(PASS, PASS), (0,): end(milled, "m"), (1,): end(kept, "k")})
    assert pairs(replay(stub, rec(START), lk)) == (("m", (0,)), ("k", (1,)))


def test_replay_turn_follows_only_consistent_options(lk):
    stub = Stub(
        {
            (): decision(attack(5), attack(), kind="attackers"),
            (0,): end(START, "attacked"),
        }
    )
    assert pairs(replay(stub, rec(START, attackers=("Hawk",)), lk)) == (("attacked", (0,)),)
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
    assert pairs(t) == (("bear", (0, 0)),) and t.steps == 4


def test_blocks_node_filtered_by_record(lk):
    blocks = ({"blocks": {}}, {"blocks": {"21": [5]}}, {"blocks": {"21": [5, 3]}})
    stub = Stub({(): decision(*blocks, kind="blocks"), (1,): end(START, "blocked")})
    r = rec(START, blocked=("Bear",), blocking=("Hawk",))
    assert pairs(replay(stub, r, lk, OPPONENT_TURN)) == (("blocked", (1,)),)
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


def test_same_view_confirms_on_one_path_are_each_walked(lk):
    # An optional effect asks once per target, and "no" on the first changes nothing: the second
    # confirm has the first one's view and options, but ("no", "yes") is its own line.
    yes_no = ({"yes": True}, {"yes": False})
    stub = Stub(
        {
            (): decision(*yes_no, kind="confirm", fp="may"),
            (0,): decision(*yes_no, kind="confirm", fp="first"),
            (0, 0): end(START, "both"),
            (0, 1): end(START, "first"),
            (1,): decision(*yes_no, kind="confirm", fp="may"),
            (1, 0): end(START, "second"),
            (1, 1): end(START, "neither"),
        }
    )
    assert [k for k, *_ in replay(stub, rec(START), lk).ends] == [
        "both",
        "first",
        "second",
        "neither",
    ]


def test_a_search_repeated_with_fewer_options_is_walked(lk):
    # Forge's two-card search asks once per card, and the first pick moves nothing yet.
    stub = Stub(
        {
            (): decision({"cards": [5]}, {"cards": [6]}, kind="cards", fp="search"),
            (0,): decision({"cards": [6]}, kind="cards", fp="search"),
            (0, 0): end(START, "both"),
            (1,): decision({"cards": [5]}, kind="cards", fp="search"),
            (1, 0): end(START, "both"),
        }
    )
    assert pairs(replay(stub, rec(START), lk)) == (("both", (0, 0)),)


def test_one_view_on_two_branches_is_two_searches(lk):
    # Targets chosen before a sacrifice cost aren't in the view, so the two sacrifice choices
    # share a fingerprint but not a future.
    sac = ({"cards": [5]}, {"cards": [6]})
    stub = Stub(
        {
            (): decision({"targets": [5]}, {"targets": [6]}, kind="targets"),
            (0,): decision(*sac, kind="cards", fp="sacrifice"),
            (0, 0): end(START, "a"),
            (0, 1): end(START, "a"),
            (1,): decision(*sac, kind="cards", fp="sacrifice"),
            (1, 0): end(START, "b"),
            (1, 1): end(START, "b"),
        }
    )
    assert [k for k, *_ in replay(stub, rec(START), lk).ends] == ["a", "b"]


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
    assert pairs(replay(stub, r, lk, OPPONENT_TURN)) == (("cast", (0, 0)),)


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

    r = logged("78", "311")  # Counter Elf: its ability and its reflexive trigger read the same
    assert r.rejected == "ambiguous_activation"
    stub = Stub({})
    assert replay(stub, r, lk) == TurnReplay("ambiguous_activation", (), 0)
    assert stub.paths == []
    assert logged("21", "310").rejected is None


def test_replay_turn_reason_trigger_unfired(lk):
    def stub(fired: list[dict]) -> Stub:
        return Stub({(): decision(PASS), (0,): end(START, "x", fired=fired)})

    r = rec(START, triggers=(GAIN,))
    assert replay(stub([]), r, lk) == TurnReplay("trigger_unfired", (), 2, "triggers")
    assert pairs(replay(stub([firing()]), r, lk)) == (("x", (0,)),)
    # A firing reported at the root counts for every line.
    root = Stub({(): decision(PASS, fired=[firing()]), (0,): end(START, "x")})
    assert pairs(replay(root, r, lk)) == (("x", (0,)),)
    # An end that fails on more than the triggers is still no_match.
    off = Stub({(): decision(PASS), (0,): end(view(olife=19), "x")})
    assert replay(off, r, lk).reason == "no_match"


def test_replay_turn_counts_a_trigger(lk):
    def stub(n: int) -> Stub:
        fired = [firing()] * n
        return Stub({(): decision(PASS), (0,): end(START, "x", fired=fired)})

    r = rec(START, triggers=(GAIN, GAIN))
    assert replay(stub(1), r, lk) == TurnReplay("trigger_unfired", (), 2, "triggers")
    assert pairs(replay(stub(2), r, lk)) == (("x", (0,)),)


def test_on_the_opponents_turn_the_active_players_firing_satisfies_triggers(lk):
    def stub(player: str) -> Stub:
        fired = [firing(player=player)]
        return Stub({(): decision(PASS, player="opponent"), (0,): end(START, "x", fired=fired)})

    r = rec(START, triggers=(GAIN,))
    assert pairs(replay(stub("opponent"), r, lk, OPPONENT_TURN)) == (("x", (0,)),)
    assert replay(stub("expert"), r, lk, OPPONENT_TURN).reason == "trigger_unfired"
    other = rec(START, other_triggers=(GAIN,))
    assert pairs(replay(stub("expert"), other, lk, OPPONENT_TURN)) == (("x", (0,)),)
    assert replay(stub("opponent"), other, lk, OPPONENT_TURN).reason == "trigger_unfired"


def test_failed_ignores_pruned_blocks_when_an_end_was_reached(lk):
    # The real line prunes the other block declarations too, so they can't be what failed.
    blocks = ({"blocks": {}}, {"blocks": {"21": [5]}})
    stub = Stub({(): decision(*blocks, kind="blocks"), (1,): end(START, "x")})
    r = rec(START, blocked=("Bear",), blocking=("Hawk",), other_spells=("Bounce",))
    t = replay(stub, r, lk, OPPONENT_TURN)
    assert (t.reason, t.failed) == ("no_match", "other_spells")


def test_failed_takes_the_latest_end_failure(lk):
    drained = {**START, "opponent": {**START["opponent"], "life": 19}}
    stub = Stub(
        {
            (): decision(PASS, cast(7, "Bounce")),
            (0,): end(START, "uncast"),
            (1,): end(drained, "cast"),
        }
    )
    t = replay(stub, rec(START, other_spells=("Bounce",)), lk, OPPONENT_TURN)
    assert (t.reason, t.failed) == ("no_match", "oppo_life")


def test_failed_uses_a_dead_branch_when_no_end_was_reached(lk):
    blocks = ({"blocks": {}}, {"blocks": {"21": [5]}})
    stub = Stub({(): decision(*blocks, kind="blocks")})
    t = replay(stub, rec(START, blocked=("Bear",)), lk, OPPONENT_TURN)
    assert (t.reason, t.ends, t.failed) == ("no_match", (), "blocks")
