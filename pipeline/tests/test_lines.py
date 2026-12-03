from collections.abc import Callable
from dataclasses import replace

import pytest
from test_matching import (
    END,
    FOREST,
    FOREST2,
    GAIN,
    HAWK,
    OPPO_BEAR,
    PASS,
    START,
    TAPPED_END,
    UNTAPPED_END,
    Graph,
    S,
    activate,
    attack,
    card,
    cast,
    chain,
    firing,
    land,
    owl_rec,
    rec,
    two_lines,
    view,
)
from test_matching import OWL as OWL_CAST
from wtp.forge import HelperError
from wtp.lines import (
    MAX_HYPOTHESES,
    _at_map,
    _attack_option,
    _with_attack_at,
    expert_line,
    label_ids,
)
from wtp.matching import card_names, match_lines, outcome
from wtp.oracle import OracleCard

POSITION = {"stub": True}
BLOCKED = {"5": [21]}


def hawk(**kw) -> dict:
    return view(hand=START["expert"]["hand"], bf=(FOREST, FOREST2, {**HAWK, **kw}))


# One end board, two outcomes: the end-of-turn record can't tell them apart, the puzzle can.
AI_END, REAL_END, OTHER_END = hawk(), hawk(tapped=True), hawk(power=3)
ATTACKED = rec(START, attackers=("Hawk",), blocked=("Hawk",), blocking=("Bear",))


def done(g: Graph) -> dict:
    return g.dict() | {"root_options": len(g.nodes[0]["options"])}


def attacks(*ends: dict) -> dict:
    """The Hawk attacks, then either passes straight to blocks (checkpoint (0, 0)) or acts in the
    declare-attackers step first (checkpoint (0, 1, 0)), each line ending on its own board."""
    g = Graph(phase="COMBAT_DECLARE_ATTACKERS")
    g.nodes[0]["kind"] = "attackers"
    x = g.opt(0, attack(5), g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    g.opt(x, PASS, g.end(ends[0]))
    if len(ends) > 1:
        y = g.opt(x, activate(5), g.node(phase="COMBAT_DECLARE_ATTACKERS"))
        g.opt(y, PASS, g.end(ends[1]))
    return done(g)


def blocks(fp: str, *assignments: dict, key: str | None = None) -> dict:
    """The reply for a position; `key` is its block_key, which defaults to the fingerprint."""
    return {
        "state": START,
        "fingerprint": fp,
        "block_key": key or fp,
        "assignments": [{"blocks": a} for a in assignments],
    }


class Helper:
    """Canned replies: `ai` for a graph without overrides, `real` for one with them (or a function
    of the overrides, to answer the narrowed request differently), and `blocks` by path."""

    def __init__(
        self,
        ai: dict,
        blocks: dict | None = None,
        real: dict | Callable[[dict], dict] | None = None,
    ):
        self.ai, self.blocks, self.real = ai, blocks or {}, real
        self.calls: list[tuple[str, dict]] = []

    def request(self, cmd: str, **fields) -> dict:
        self.calls.append((cmd, fields))
        if cmd == "blocks":
            reply = self.blocks[tuple(fields["path"])]
            if isinstance(reply, HelperError):
                raise reply
            return reply
        graph = self.real if "block_overrides" in fields else self.ai
        assert graph is not None
        return graph if isinstance(graph, dict) else graph(fields["block_overrides"])

    def overrides(self) -> list[dict]:
        return [f["block_overrides"] for c, f in self.calls if "block_overrides" in f]


def test_pinned_without_attack_makes_no_blocks_call(lk):
    g = Graph()
    g.opt(0, PASS, g.end(START))
    h = Helper(done(g))
    v = expert_line(h, POSITION, rec(START), lk, 7, 100)
    assert (v.reason, v.outcome, v.path, v.block_overrides) == (
        "pinned",
        outcome(START, lk),
        (0,),
        {},
    )
    assert (v.nodes, v.root_options) == (2, 1)
    assert v.graph == done(g)
    assert h.calls == [("graph", {"position": POSITION, "seed": 7, "max_nodes": 100})]


def test_pinned_with_attack_uses_the_consistent_block(lk):
    h = Helper(attacks(AI_END), {(0, 0): blocks("fpA", {}, BLOCKED)}, attacks(REAL_END))
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.outcome, v.path) == ("pinned", outcome(REAL_END, lk), (0, 0))
    assert v.block_overrides == {"fpA": {"blocks": BLOCKED}}
    assert h.calls[1] == ("blocks", {"position": POSITION, "seed": 7, "path": [0, 0]})
    assert h.overrides() == [v.block_overrides]
    # The graph the line came from, so the caller can check a fresh process rebuilds it.
    assert v.graph == attacks(REAL_END)


def test_checkpoints_sharing_a_block_key_share_overrides(lk):
    # Two paths that differ only in which land was tapped: different fingerprints, one block_key.
    h = Helper(
        attacks(AI_END, AI_END),
        {
            (0, 0): blocks("fpA", {}, BLOCKED, key="kk"),
            (0, 1, 0): blocks("fpB", {}, BLOCKED, key="kk"),
        },
        attacks(REAL_END, REAL_END),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert v.reason == "pinned"
    assert v.block_overrides == {"kk": {"blocks": BLOCKED}}
    assert all(set(o) == {"kk"} for o in h.overrides())


def test_ambiguous_when_two_outcomes_match(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        attacks(REAL_END, OTHER_END),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.outcome) == ("ambiguous", None)


def test_lines_with_unoverridden_blocks_do_not_count(lk):
    # The acting line's blocks can't be the recorded ones, so its AI-blocked outcome is no evidence.
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", {})},
        attacks(REAL_END, OTHER_END),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.outcome) == ("pinned", outcome(REAL_END, lk))
    assert h.overrides() == [{"fpA": {"blocks": BLOCKED}}]


def bears(fp: str, *blockers: int) -> dict:
    """Blockers all named Bear, as 17Lands would name them: each assignment is consistent."""
    reply = blocks(fp, *({"5": [b]} for b in blockers))
    reply["state"] = view(obf=[card(i, "Bear", power=2) for i in (21, 22, 23)])
    return reply


def test_hypotheses_zip_not_product(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): bears("fpA", 21, 22, 23), (0, 1, 0): bears("fpB", 21, 22, 23)},
        attacks(REAL_END, REAL_END),
    )
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "pinned"
    assert h.overrides()[:-1] == [
        {"fpA": {"blocks": {"5": [b]}}, "fpB": {"blocks": {"5": [b]}}} for b in (21, 22, 23)
    ]
    assert list(h.overrides()[-1]) == ["fpA"]


def test_pinned_verdict_keeps_the_first_agreeing_hypothesis(lk):
    # Every hypothesis reaches the same outcome; the verdict names the first, so a rerun of the
    # batch replays the same overrides.
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): bears("fpA", 21, 22, 23), (0, 1, 0): bears("fpB", 21, 22, 23)},
        attacks(REAL_END, REAL_END),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (0, 0))
    assert v.block_overrides == {"fpA": h.overrides()[0]["fpA"]}
    assert h.overrides()[0] != h.overrides()[1]


def test_a_short_assignment_list_repeats_its_first(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): bears("fpA", 21, 22, 23), (0, 1, 0): bears("fpB", 21, 22)},
        attacks(REAL_END, REAL_END),
    )
    expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert [o["fpB"]["blocks"]["5"] for o in h.overrides()[:-1]] == [[21], [22], [21]]
    assert len(h.overrides()[-1]) == 1


@pytest.mark.parametrize("code", ["not_at_blocks", "rejected"])
def test_blocks_error_becomes_the_reason(lk, code):
    h = Helper(attacks(AI_END), {(0, 0): HelperError(code, "detail")})
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == f"blocks:{code}"


def test_dead_helper_is_not_a_turn_reason(lk):
    h = Helper(attacks(AI_END), {(0, 0): HelperError("helper_died")})
    with pytest.raises(HelperError, match="helper_died"):
        expert_line(h, POSITION, ATTACKED, lk, 7, 100)


def test_attack_recorded_but_unreachable_is_no_match(lk):
    g = Graph()
    g.opt(0, PASS, g.end(START))
    h = Helper(done(g))
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "no_match"
    assert [c for c, _ in h.calls] == ["graph"]


def test_no_consistent_blocks(lk):
    h = Helper(attacks(AI_END), {(0, 0): blocks("fpA", {}, {"5": [99]})})
    h.blocks[(0, 0)]["state"] = view(obf=(card(21, "Bear"), card(99, "Hawk")))
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "no_consistent_blocks"
    assert h.overrides() == []


def test_too_many_block_hypotheses(lk):
    reply = blocks("fpA", *[BLOCKED] * (MAX_HYPOTHESES + 1))
    h = Helper(attacks(AI_END), {(0, 0): reply})
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "too_many_block_hypotheses"
    assert h.overrides() == []


@pytest.mark.parametrize(
    ("status", "why", "reason"),
    [
        ("too_large", None, "too_large"),
        ("unsupported", "chooseSomeType", "unsupported:chooseSomeType"),
    ],
)
def test_graph_status_becomes_the_reason(lk, status, why, reason):
    stopped = attacks(AI_END) | {"status": status, "reason": why}
    assert expert_line(Helper(stopped), POSITION, ATTACKED, lk, 7, 100).reason == reason
    h = Helper(attacks(AI_END), {(0, 0): blocks("fpA", BLOCKED)}, stopped)
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == reason


def test_unfollowable_line_is_no_match(lk):
    # The expert acts before blocks: the blocks come from that line's own checkpoint, and with the
    # real blocks the line no longer reaches the recorded board.
    h = Helper(
        attacks(view(olife=1), AI_END),
        {(0, 0): blocks("fpA", {}), (0, 1, 0): blocks("fpB", BLOCKED)},
        attacks(view(olife=1), view(olife=2)),
    )
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "no_match"
    assert [f["path"] for c, f in h.calls if c == "blocks"] == [[0, 0], [0, 1, 0]]


def test_real_blocks_found_when_the_ai_blocks_miss_the_record(lk):
    h = Helper(attacks(view(olife=1)), {(0, 0): blocks("fpA", {}, BLOCKED)}, attacks(REAL_END))
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.outcome) == ("pinned", outcome(REAL_END, lk))
    assert v.block_overrides == {"fpA": {"blocks": BLOCKED}}


def test_token_blocker_is_named_as_17lands_names_it(lk):
    reply = blocks("fpA", BLOCKED)
    reply["state"] = view(obf=(card(21, "Soldier Token", token=True),))
    h = Helper(attacks(AI_END), {(0, 0): reply}, attacks(REAL_END))
    soldier = rec(START, attackers=("Hawk",), blocked=("Hawk",), blocking=("Soldier",))
    assert expert_line(h, POSITION, soldier, lk, 7, 100).reason == "pinned"


def test_upkeep_decision_rejects(lk):
    # A decision before the main phase means the puzzle would start mid-turn.
    g = Graph(phase="UPKEEP")
    g.nodes[0]["kind"] = "targets"
    g.opt(0, {"targets": [5]}, g.end(START))
    assert expert_line(Helper(done(g)), POSITION, rec(START), lk, 7, 100).reason == (
        "upkeep_decision"
    )


def test_main_phase_trigger_is_allowed(lk):
    # A Saga's chapter trigger goes on the stack in the first main phase.
    g = Graph()
    g.nodes[0]["kind"] = "targets"
    g.opt(0, {"targets": [5]}, g.end(START))
    v = expert_line(Helper(done(g)), POSITION, rec(START), lk, 7, 100)
    assert (v.reason, v.uncompared) == ("pinned", ())


def test_choice_over_sampled_cards_is_uncompared(lk):
    # The record proved the drawn Hawk, so it is on top and known; the cards below are guesses.
    known, guesses = card(30, "Hawk"), [card(31, "Bear", sampled=True), {"id": 32, "hidden": True}]
    top = {**START, "expert": {**START["expert"], "library": [known, *guesses]}}
    g = Graph()
    choice = g.opt(0, PASS, g.node("cards", state=top))
    for c in (known, *guesses):
        g.opt(choice, {"cards": [c["id"]]}, g.end(START))
    v = expert_line(Helper(done(g)), POSITION, rec(START), lk, 7, 100)
    # The lines differ only in the library, so they share one outcome.
    assert (v.reason, v.path, v.uncompared) == ("pinned", (0, 0), (1,))


def test_sampled_card_taken_into_hand_is_filtered_by_the_record(lk):
    # A look-at-top that puts one card into hand: the record's end hand proves the known Hawk,
    # so the line taking the sampled Bear never matches and the turn pins.
    known, guess = card(30, "Hawk"), card(31, "Bear", sampled=True)
    top = {**START, "expert": {**START["expert"], "library": [known, guess]}}
    g = Graph()
    choice = g.opt(0, PASS, g.node("cards", state=top))
    ends = {c["id"]: view(hand=[*START["expert"]["hand"], c]) for c in (known, guess)}
    for i, end in ends.items():
        g.opt(choice, {"cards": [i]}, g.end(end))
    v = expert_line(Helper(done(g)), POSITION, rec(ends[30]), lk, 7, 100)
    assert (v.reason, v.path, v.uncompared) == ("pinned", (0, 0), (1,))
    assert v.outcome == outcome(ends[30], lk)


def test_expert_line_reports_trigger_unfired(lk):
    g = Graph()
    g.opt(0, PASS, g.end(START))
    v = expert_line(Helper(done(g)), POSITION, rec(START, triggers=(GAIN,)), lk, 7, 100)
    assert (v.reason, v.outcome, v.trigger_pruned) == ("trigger_unfired", None, True)
    # An end that fails on more than the triggers is still no_match.
    v = expert_line(Helper(done(g)), POSITION, rec(view(olife=19), triggers=(GAIN,)), lk, 7, 100)
    assert (v.reason, v.trigger_pruned) == ("no_match", False)


def test_trigger_pruned_is_set(lk):
    g = two_lines([firing()]) | {"root_options": 2}
    v = expert_line(Helper(g), POSITION, rec(UNTAPPED_END, triggers=(GAIN,)), lk, 7, 100)
    assert (v.reason, v.path, v.trigger_pruned) == ("pinned", (0,), True)
    v = expert_line(Helper(g), POSITION, rec(UNTAPPED_END), lk, 7, 100)
    assert (v.reason, v.trigger_pruned) == ("ambiguous", False)


def test_ai_blocked_ends_raise_no_trigger_flag(lk):
    # Lines played with the AI's blocks never count, so an end the trigger check alone removed
    # there says nothing about the turn: the real-blocks graph's plain mismatch is the reason.
    logged = replace(ATTACKED, triggers=(GAIN,))
    h = Helper(
        attacks(AI_END),
        {(0, 0): blocks("fpA", BLOCKED)},
        attacks(hawk(tapped=True) | {"opponent": {**START["opponent"], "life": 19}}),
    )
    v = expert_line(h, POSITION, logged, lk, 7, 100)
    assert (v.reason, v.trigger_pruned) == ("no_match", False)


def test_an_unfired_end_counts_only_on_an_overridden_line(lk):
    # The acting line (checkpoint (0, 1, 0)) got no override, so its blocks are the AI's and its
    # end, unfired or not, says nothing; the overridden line's own end decides the reason.
    logged = replace(ATTACKED, triggers=(GAIN,))
    consistent = {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", {})}
    off = view(olife=1)
    h = Helper(attacks(AI_END, AI_END), consistent, attacks(off, REAL_END))
    v = expert_line(h, POSITION, logged, lk, 7, 100)
    assert (v.reason, v.trigger_pruned) == ("no_match", False)
    h = Helper(attacks(AI_END, AI_END), consistent, attacks(REAL_END, off))
    v = expert_line(h, POSITION, logged, lk, 7, 100)
    assert (v.reason, v.trigger_pruned) == ("trigger_unfired", True)


COUNTERED = hawk(counters={"P1P1": 1})


def two_counter_outcomes() -> Helper:
    return Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        attacks(AI_END, COUNTERED),
    )


def test_settled_ambiguity_is_pinned_with_detail(lk):
    asked = []

    def settle(position, outcomes):
        asked.append(outcomes)
        return outcome(COUNTERED, lk), ("killed:no_match@user4:oppo_life",)

    v = expert_line(two_counter_outcomes(), POSITION, ATTACKED, lk, 7, 100, settle)
    assert asked == [frozenset({outcome(AI_END, lk), outcome(COUNTERED, lk)})]
    assert (v.reason, v.outcome, v.detail) == ("pinned", outcome(COUNTERED, lk), "later_turns")
    assert (v.differs, v.kills) == (("counters",), ("killed:no_match@user4:oppo_life",))
    # The first found line with the settled Outcome: its graph and block overrides.
    assert v.path == (0, 1, 0) and v.block_overrides == {"fpB": {"blocks": BLOCKED}}
    assert v.graph == attacks(AI_END, COUNTERED)


def test_unsettled_ambiguity_keeps_the_reason(lk):
    v = expert_line(
        two_counter_outcomes(), POSITION, ATTACKED, lk, 7, 100, lambda p, o: ("several", ())
    )
    assert (v.reason, v.outcome, v.detail, v.differs) == (
        "ambiguous", None, "later_turns:several", ("counters",),
    )  # fmt: skip


def test_without_settle_ambiguous_is_unchanged(lk):
    v = expert_line(two_counter_outcomes(), POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.outcome, v.detail, v.differs, v.kills) == (
        "ambiguous", None, None, ("counters",), (),
    )  # fmt: skip
    pinned = expert_line(
        Helper(attacks(AI_END), {(0, 0): blocks("fpA", BLOCKED)}, attacks(REAL_END)),
        POSITION, ATTACKED, lk, 7, 100, lambda p, o: pytest.fail("settled a pinned turn"),
    )  # fmt: skip
    assert (pinned.reason, pinned.detail, pinned.differs) == ("pinned", None, None)


def test_only_the_expert_lines_declaration_keeps_real_blocks(lk):
    both = attacks(REAL_END, REAL_END)
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        lambda o: both if len(o) == 2 else attacks(REAL_END, OTHER_END),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (0, 0))
    assert v.block_overrides == {"fpA": {"blocks": BLOCKED}}
    assert h.overrides()[-1] == v.block_overrides
    assert v.graph == attacks(REAL_END, OTHER_END)


def test_one_declaration_needs_no_rebuild(lk):
    h = Helper(attacks(AI_END), {(0, 0): blocks("fpA", BLOCKED)}, attacks(REAL_END))
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100)
    assert h.overrides() == [v.block_overrides]


def test_no_attack_is_not_narrowed(lk):
    g = Graph()
    g.opt(0, PASS, g.end(START))
    h = Helper(done(g))
    expert_line(h, POSITION, rec(START), lk, 7, 100)
    assert [c for c, _ in h.calls] == ["graph"]


def test_rebuild_that_loses_the_line_rejects(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        lambda o: attacks(REAL_END, REAL_END) if len(o) == 2 else attacks(OTHER_END, OTHER_END),
    )
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "blocks_rebuild"


def test_narrowed_graph_status_becomes_the_reason(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        lambda o: (
            attacks(REAL_END, REAL_END)
            | ({} if len(o) == 2 else {"status": "too_large", "reason": None})
        ),
    )
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).reason == "too_large"


def test_settled_ambiguity_is_narrowed_too(lk):
    h = Helper(
        attacks(AI_END, AI_END),
        {(0, 0): blocks("fpA", BLOCKED), (0, 1, 0): blocks("fpB", BLOCKED)},
        attacks(AI_END, COUNTERED),
    )
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100, lambda p, o: (outcome(COUNTERED, lk), ()))
    assert h.overrides()[-1] == v.block_overrides == {"fpB": {"blocks": BLOCKED}}


OWL = card(6, "Owl", power=1)


def counter_end(on: str, **kw) -> dict:
    """The Hawk and the Owl, with the +1/+1 counter on one of them."""
    return view(bf=(FOREST, FOREST2, *(
        {**c, "counters": {"P1P1": 1} if c["name"] == on else {}, **kw} for c in (HAWK, OWL)
    )))  # fmt: skip


def counter_target_graph(first_kind: str = "priority", second_end: dict | None = None) -> dict:
    """Two lines to the same end but for where the counter went. Their paths, (0, 0, 0) and
    (0, 0, 1), differ at position 2, a `targets` node. With `first_kind` "attackers" the root's
    two options lead to separate targets nodes, so the paths (0, 0) and (1, 0) differ at position 0,
    the attackers root."""
    g = Graph()
    g.nodes[0]["kind"] = first_kind
    ends = (counter_end("Hawk"), second_end or counter_end("Owl"))
    if first_kind == "priority":
        mid = g.opt(0, PASS, g.node())
        t = g.opt(mid, PASS, g.node(kind="targets"))
        g.opt(t, {"action": "target", "targets": [5]}, g.end(ends[0]))
        g.opt(t, {"action": "target", "targets": [6]}, g.end(ends[1]))
    else:
        for end in ends:
            t = g.opt(0, PASS, g.node(kind="targets"))
            g.opt(t, {"action": "target", "targets": [5]}, g.end(end))
            g.opt(t, {"action": "target", "targets": [6]}, g.end(end))
    return done(g)


def two_target_graph() -> dict:
    """Paths (0, 0, 0) and (0, 1, 1) differ at positions 1 and 2, both `targets` nodes: the counter
    went where it did by two choices, not one."""
    g = Graph()
    a = g.opt(0, PASS, g.node(kind="targets"))
    target = lambda n: {"action": "target", "targets": [n]}  # noqa: E731
    for first, ends in ((5, ("Hawk", "Hawk")), (6, ("Hawk", "Owl"))):
        b = g.opt(a, target(first), g.node(kind="targets"))
        for second, on in zip((5, 6), ends, strict=True):
            g.opt(b, target(second), g.end(counter_end(on)))
    return done(g)


def run_unsettled(lk, graph: dict, settle=lambda p, o: ("several", ())):
    return expert_line(Helper(graph), POSITION, rec(counter_end("Hawk")), lk, 7, 100, settle)


def test_unsettled_counter_target_is_pinned_ungraded(lk):
    v = run_unsettled(lk, counter_target_graph())
    assert (v.reason, v.detail, v.differs) == ("pinned", "counter_fallback:several", ("counters",))
    assert v.path == (0, 0, 0) and v.outcome == outcome(counter_end("Hawk"), lk)
    assert 2 in v.uncompared


def test_fallback_needs_a_single_divergence(lk):
    v = run_unsettled(lk, counter_target_graph("attackers"))
    assert (v.reason, v.detail) == ("ambiguous", "later_turns:several")


def test_fallback_needs_a_single_divergence_among_targets(lk):
    v = run_unsettled(lk, two_target_graph())
    assert (v.reason, v.detail) == ("ambiguous", "later_turns:several")


def test_fallback_needs_counters_only(lk):
    v = run_unsettled(lk, counter_target_graph(second_end=counter_end("Owl", tapped=True)))
    assert (v.reason, v.detail) == ("ambiguous", "later_turns:several")


@pytest.mark.parametrize(
    "answer", [("none", ()), ("several", ("killed:no_match@user4:oppo_life",))]
)
def test_fallback_needs_several_and_no_kills(lk, answer):
    v = run_unsettled(lk, counter_target_graph(), lambda p, o: answer)
    assert (v.reason, v.outcome, v.detail) == ("ambiguous", None, f"later_turns:{answer[0]}")


# --- timing ---

ATTACKS = "COMBAT_DECLARE_ATTACKERS"
TAPPER = cast(10, "Tapper")


def tapper_turn(early: bool, late: bool) -> dict:
    """The Hawk attacks; the Tapper is cast either in the declare-attackers step (checkpoint
    (0, 0, 0)) or in the blocks step (checkpoint (0, 1)). A branch left out keeps its option but
    leads nowhere, so option indices and checkpoints are the same in every variant."""
    g = Graph(phase=ATTACKS)
    g.nodes[0]["kind"] = "attackers"
    x = g.opt(0, attack(5), g.node(phase=ATTACKS))
    before = g.opt(x, TAPPER, g.node(phase=ATTACKS))
    after = g.opt(x, PASS, g.node(phase="COMBAT_DECLARE_BLOCKERS"))
    if early:
        g.opt(before, PASS, g.end(REAL_END))
    if late:
        g.opt(after, TAPPER, g.end(REAL_END))
    return done(g)


def test_timing_unions_every_counted_graph(lk):
    # Each hypothesis graph fits the record on a different line: the Tapper before blocks under
    # the first block assignment, during blocks under the second. The pinned line is the first.
    early, late = tapper_turn(True, False), tapper_turn(False, True)
    h = Helper(
        tapper_turn(True, True),
        {(0, 0, 0): bears("fpA", 21, 22), (0, 1): bears("fpB", 21, 22)},
        lambda o: early if o["fpA"]["blocks"]["5"] == [21] else late,
    )
    r = replace(ATTACKED, spells=("Tapper",))
    v = expert_line(h, POSITION, r, lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (0, 0, 0))
    assert v.timing == ((1, ("before_blocks", "blocks")),)
    assert (v.timing_conflicts, v.order_narrowed) == ((), ())


def no_attack(*steps, end=END):
    g = Graph()
    chain(g, steps, end=end)
    return Helper(done(g))


def test_pinned_verdict_has_timing(lk):
    h = no_attack(S(cast(2, "Bear")), S(PASS))
    v = expert_line(h, POSITION, rec(END, creatures=("Bear",)), lk, 7, 100)
    assert (v.reason, v.path, v.timing) == ("pinned", (0, 0), ((0, ("main1",)),))


def test_land_is_never_timed(lk):
    h = no_attack(S(land(1)), S(PASS))
    v = expert_line(h, POSITION, rec(END, lands=("Forest",)), lk, 7, 100)
    assert (v.reason, v.timing, v.timing_conflicts, v.order_narrowed) == ("pinned", (), (), ())


def bear_either_time() -> Helper:
    g = Graph()
    chain(g, [S(cast(2, "Bear")), S(PASS)], end=UNTAPPED_END)
    chain(g, [S(PASS, phase="MAIN2"), S(cast(2, "Bear")), S(PASS)], end=TAPPED_END)
    return Helper(done(g))


def test_later_turns_counts_the_settled_outcome(lk):
    # The main 1 cast ends on the other outcome, which the later turns ruled out.
    settled = outcome(TAPPED_END, lk)
    v = expert_line(
        bear_either_time(), POSITION, rec(UNTAPPED_END, creatures=("Bear",)), lk, 7, 100,
        lambda p, o: (settled, ()),
    )  # fmt: skip
    assert (v.detail, v.path, v.timing) == ("later_turns", (1, 0, 0), ((1, ("main2",)),))


def test_counter_fallback_counts_every_outcome(lk):
    # The outcomes differ only in where the counter went, and each fits the record; the Bear is
    # cast in main 1 after the first counter target and in main 2 after the second.
    g = Graph()
    g.nodes[0]["kind"] = "targets"
    for target, phase, on in ((5, "MAIN1", "Hawk"), (6, "MAIN2", "Owl")):
        step = g.opt(0, {"action": "target", "targets": [target]}, g.node(phase=phase))
        g.opt(step, cast(2, "Bear"), g.end(counter_end(on)))
    v = expert_line(
        Helper(done(g)), POSITION, rec(counter_end("Hawk"), creatures=("Bear",)), lk, 7, 100,
        lambda p, o: ("several", ()),
    )  # fmt: skip
    assert (v.detail, v.path) == ("counter_fallback:several", (0, 0))
    assert v.timing == ((1, ("main1", "main2")),)


def owl_turn(main2_first: bool) -> Helper:
    """An Owl cast in main 1 (its enters trigger before Pridemate's, as the log has them) or in
    main 2 (after it): only the log tells them apart."""
    g = Graph()
    main1 = [S(OWL_CAST), S(PASS, [firing("Owl")], "COMBAT_DAMAGE"), S(PASS, [firing()], "MAIN2"),
             S(PASS)]  # fmt: skip
    main2 = [S(PASS, [firing()], "MAIN2"), S(OWL_CAST, phase="MAIN2"), S(PASS, [firing("Owl")])]
    for steps in (main2, main1) if main2_first else (main1, main2):
        chain(g, steps)
    return Helper(done(g))


def test_timing_conflict_is_listed(lk):
    # The pinned line is the main 2 cast, which the log rules out: no slot is proven for it.
    r = owl_rec()
    v = expert_line(owl_turn(True), POSITION, r, lk, 7, 100)
    plain = expert_line(owl_turn(True), POSITION, replace(r, log=None), lk, 7, 100)
    assert (v.timing, v.timing_conflicts) == ((), (1,))
    assert plain.timing == ((1, ("main1", "main2")),)
    pin = lambda x: (x.reason, x.path, x.block_overrides)  # noqa: E731
    assert pin(v) == pin(plain)


def test_order_narrowed_is_listed(lk):
    v = expert_line(owl_turn(False), POSITION, owl_rec(), lk, 7, 100)
    assert (v.timing, v.timing_conflicts, v.order_narrowed) == (((0, ("main1",)),), (), (0,))
    unordered = expert_line(owl_turn(False), POSITION, replace(owl_rec(), log=None), lk, 7, 100)
    assert (unordered.timing, unordered.order_narrowed) == (((0, ("main1", "main2")),), ())


# Room of Refuge's "choose a color": the pipeline gives the expert the color their recorded line
# needs (history.Rebuilt.color_roots for a Room in play, choice_overrides for one played this turn).
def _spell(cost: str) -> OracleCard:
    return OracleCard("Tst Spell", cost, "Creature", "", (), "normal", ("Tst Spell",))


# Black is scarcer than Green here, so the realistic order is Black, Green.
def _land(subtype: str) -> OracleCard:
    return OracleCard(subtype, "", f"Basic Land — {subtype}", "", (), "normal", (subtype,))


DECK = [_spell("{G}")] * 6 + [_spell("{B}")] * 3 + [_land("Forest")] * 9 + [_land("Swamp")]


# Forge writes a color lower-case: in a view as `chosen_colors`, in a position as `extra`.
def room(color: str) -> dict:
    return {**card(60, "Forest"), "chosen_colors": [color.lower()]}


def room_graph(end: dict = START, colors: tuple[str, ...] = ()) -> dict:
    """One pass to `end`; with `colors`, the choice of one of them comes first (kind `color`)."""
    g = Graph()
    if colors:
        g.nodes[0]["kind"] = "color"
        for c in colors:
            g.opt(0, {"color": c}, g.end(end))
        return done(g)
    g.opt(0, PASS, g.end(end))
    return done(g)


MISSED = view(hand=START["expert"]["hand"], life=17)  # not the record's end


def in_play(color: str) -> dict:
    return {
        "color": color,
        "expert": {
            "battlefield": [{**card(60, "Forest"), "extra": f"|ChosenColor:{color.lower()}"}]
        },
        "opponent": {"battlefield": []},
    }


class RoomHelper:
    """`graph` answers a request from the position's color or the request's override."""

    def __init__(self, ai: dict, by_color: dict[str, dict], real: dict | None = None):
        self.ai, self.by_color, self.real = ai, by_color, real
        self.asked: list[tuple[str, dict]] = []

    def request(self, cmd: str, **fields) -> dict:
        self.asked.append((cmd, fields))
        if cmd == "blocks":
            return blocks("fpA", {}, BLOCKED)
        color = (fields.get("choice_overrides") or {}).get("color") or fields["position"].get(
            "color"
        )
        if "block_overrides" in fields and self.real is not None:
            return self.real
        if not color:
            return self.ai
        g = self.by_color[color]
        if fields.get("choice_overrides"):
            return g
        # A Room in play: Forge renumbers, so it is 60 in the position and 7 in the views.
        room = {**card(7, "Forest"), "chosen_colors": [color.lower()]}
        state = view(bf=(FOREST, FOREST2, HAWK, room))
        return {**g, "nodes": [{**g["nodes"][0], "state": state}, *g["nodes"][1:]]}


def room_roots(*colors: str) -> tuple[tuple[str, dict], ...]:
    return tuple((c, in_play(c)) for c in colors)


def test_room_in_play_first_color_that_fits_wins(lk):
    h = RoomHelper(room_graph(), {"Black": room_graph(MISSED), "Green": room_graph()})
    v = expert_line(h, POSITION, rec(START), lk, 7, 100, color_roots=room_roots("Black", "Green"))
    assert (v.reason, v.position) == ("pinned", in_play("Green"))
    assert v.color_given == ({"card": 7, "color": "Green", "recorded": True},)
    assert v.choice_overrides == {}


def test_room_in_play_and_another_in_hand_orders_the_hands_colors_by_the_deck(lk):
    class Hand(RoomHelper):
        def request(self, cmd: str, **fields) -> dict:
            if cmd == "graph" and not fields.get("choice_overrides"):
                self.asked.append((cmd, fields))
                return self.ai
            return super().request(cmd, **fields)

    h = Hand(
        room_graph(colors=("Green", "Black")), {"Black": room_graph(MISSED), "Green": room_graph()}
    )
    # Green is the scarcer color here (WUBRG would try Black first).
    green_first = (
        [_spell("{G}")] * 6 + [_spell("{B}")] * 3 + [_land("Swamp")] * 9 + [_land("Forest")]
    )
    v = expert_line(
        h, POSITION, rec(START), lk, 7, 100,
        color_roots=room_roots("Green"), deck=green_first,
    )  # fmt: skip
    asked = [f["choice_overrides"]["color"] for c, f in h.asked if f.get("choice_overrides")]
    assert asked == ["Green"]
    assert v.reason == "pinned"


def test_room_in_play_several_fit_takes_realistic(lk):
    h = RoomHelper(room_graph(), {"Black": room_graph(), "Green": room_graph()})
    v = expert_line(h, POSITION, rec(START), lk, 7, 100, color_roots=room_roots("Black", "Green"))
    assert (v.reason, v.position) == ("pinned", in_play("Black"))
    assert v.color_given == ({"card": 7, "color": "Black", "recorded": False},)


def test_room_in_play_none_fit_keeps_the_first_reason(lk):
    h = RoomHelper(room_graph(), {"Black": room_graph(MISSED), "Green": room_graph(UNTAPPED_END)})
    v = expert_line(h, POSITION, rec(START), lk, 7, 100, color_roots=room_roots("Black", "Green"))
    assert (v.reason, v.position, v.color_given) == ("no_match", None, ())


def test_room_in_play_one_color_left_is_recorded(lk):
    h = RoomHelper(room_graph(), {"Green": room_graph()})
    v = expert_line(h, POSITION, rec(START), lk, 7, 100, color_roots=room_roots("Green"))
    assert v.color_given == ({"card": 7, "color": "Green", "recorded": True},)


def test_room_in_play_settles_each_color_at_its_own_position(lk):
    # A settled turn replays from the position that was tried, not from the first color's.
    asked = []

    def settle(position, outcomes):
        asked.append(position["color"])
        return outcome(COUNTERED, lk), ()

    g = Graph()
    g.opt(0, PASS, g.end(AI_END))
    g.opt(0, PASS, g.end(COUNTERED))
    h = RoomHelper(done(g), {"Black": done(g), "Green": done(g)})
    v = expert_line(
        h, POSITION, rec(AI_END), lk, 7, 100, settle, color_roots=room_roots("Black", "Green")
    )
    assert (v.reason, v.detail, v.position) == ("pinned", "later_turns", in_play("Black"))
    assert asked == ["Black", "Green"]


def played_room(color: str) -> dict:
    return view(hand=START["expert"]["hand"], bf=(FOREST, FOREST2, HAWK, room(color)))


def room_turn(fits: str | None = None, colors=("Black", "Green")) -> RoomHelper:
    """A turn playing a Room from hand: unoverridden, the choice of a color; overridden, a pass to
    the board with that color's Room. `fits` is the one color whose end is the record's."""
    ends = {c: room_graph(played_room(c) if c == fits else MISSED) for c in colors}
    return RoomHelper(room_graph(colors=colors), ends)


def test_room_on_puzzle_turn_tries_colors_in_order(lk):
    h = room_turn("Green")
    v = expert_line(h, POSITION, rec(played_room("Green")), lk, 7, 100, deck=DECK)
    assert v.reason == "pinned"
    assert [f.get("choice_overrides") for c, f in h.asked if c == "graph"] == [
        None, {"color": "Black"}, {"color": "Green"},
    ]  # fmt: skip
    assert v.choice_overrides == {"color": "Green"}
    # Guessed, since the first color to fit was kept without asking about the rest.
    assert v.color_given == ({"card": 60, "color": "Green", "recorded": False},)


def test_room_on_puzzle_turn_stops_at_the_first_fit(lk):
    h = room_turn("Black")
    v = expert_line(h, POSITION, rec(played_room("Black")), lk, 7, 100, deck=DECK)
    assert v.choice_overrides == {"color": "Black"}
    assert [f.get("choice_overrides") for c, f in h.asked if c == "graph"] == [
        None,
        {"color": "Black"},
    ]


def test_room_on_puzzle_turn_none_fit_keeps_the_first_reason(lk):
    v = expert_line(room_turn(None), POSITION, rec(played_room("Green")), lk, 7, 100, deck=DECK)
    assert (v.reason, v.choice_overrides, v.color_given) == ("no_match", {}, ())


def test_room_on_puzzle_turn_override_rides_every_request(lk):
    # An attacking turn: the blocks request and every graph after the first carry the color.
    h = RoomHelper(room_graph(colors=("Black", "Green")), {}, attacks(REAL_END))
    h.by_color = {c: attacks(AI_END) for c in ("Black", "Green")}
    v = expert_line(h, POSITION, ATTACKED, lk, 7, 100, deck=DECK)
    assert v.reason == "pinned" and v.choice_overrides == {"color": "Black"}
    later = [(c, f) for c, f in h.asked][1:]
    assert {c for c, _ in later} == {"graph", "blocks"}
    assert all(f["choice_overrides"] == {"color": "Black"} for _, f in later)


def test_room_on_puzzle_turn_color_branches_are_one_outcome(lk):
    # Boards that differ only in the Room's chosen color are one Outcome, not an ambiguity.
    g = Graph()
    g.opt(0, PASS, g.end(played_room("Black")))
    g.opt(0, PASS, g.end(played_room("Green")))
    h = RoomHelper(room_graph(colors=("Black", "Green")), {"Black": done(g), "Green": done(g)})
    v = expert_line(h, POSITION, rec(played_room("Black")), lk, 7, 100, deck=DECK)
    assert v.reason == "pinned"


def test_room_on_puzzle_turn_too_large_unoverridden_graph_still_tries_the_colors(lk):
    # A Room in hand multiplies the graph by its colors, so it can overflow the node budget where
    # the one-color graphs fit: the size stop must not end the turn before they are tried.
    big = room_graph(colors=("Black", "Green")) | {"status": "too_large", "reason": None}
    h = RoomHelper(big, {"Black": room_graph(MISSED), "Green": room_graph(played_room("Green"))})
    v = expert_line(h, POSITION, rec(played_room("Green")), lk, 7, 100, deck=DECK)
    assert (v.reason, v.choice_overrides) == ("pinned", {"color": "Green"})


def test_too_large_without_a_color_decision_is_still_too_large(lk):
    h = RoomHelper(room_graph() | {"status": "too_large", "reason": None}, {})
    assert expert_line(h, POSITION, rec(START), lk, 7, 100, deck=DECK).reason == "too_large"


def test_settle_is_told_the_fixed_color(lk):
    asked = []

    def settle(position, outcomes, choice=None):
        asked.append(choice)
        return outcome(COUNTERED, lk), ()

    # Two outcomes (counters differ), so the turn settles; Black fits first.
    two = Graph()
    two.opt(0, PASS, two.end(AI_END))
    two.opt(0, PASS, two.end(COUNTERED))
    h = RoomHelper(room_graph(colors=("Black", "Green")), {"Black": done(two), "Green": done(two)})
    expert_line(h, POSITION, rec(AI_END), lk, 7, 100, settle, deck=DECK)
    assert asked == [{"color": "Black"}]


def test_label_ids_reads_an_attack_at_a_planeswalker():
    label = {"attackers": [4, 5], "at": {"4": 9}}
    assert label_ids(label) == {4, 5, 9}


def x_graph(*ends: dict) -> dict:
    """An X announcement: option n takes X=n and ends on `ends[n]`."""
    g = Graph()
    g.nodes[0]["kind"] = "number"
    for n, end in enumerate(ends):
        g.opt(0, {"n": n, "x": True}, g.end(end))
    return done(g)


def test_two_x_values_fitting_the_record_reject_ambiguous_x(lk):
    # Plan 6 Task 11: lands paid and counters-free X leave one Outcome, so the record can't say
    # which X the expert chose and one is never shown as theirs.
    v = expert_line(Helper(x_graph(START, START)), POSITION, rec(START), lk, 7, 100)
    assert (v.reason, v.outcome, v.path) == ("ambiguous_x", None, ())


def test_a_line_that_never_announces_x_is_not_another_x(lk):
    # With the chosen X taken out, a line that shares the Outcome without any X announcement is no
    # second X: only a line through an X node means the record can't say which X was chosen.
    g = Graph()
    announce = g.node("number")
    g.opt(0, PASS, announce)
    g.opt(announce, {"n": 0, "x": True}, g.end(START))
    g.opt(0, {"action": "pass", "again": True}, g.end(START))
    v = expert_line(Helper(done(g)), POSITION, rec(START), lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (0, 0))


def test_the_same_x_in_another_play_order_is_not_another_x(lk):
    # "Land, then X=1" and "X=1, then land" differ only in order, so they are one X.
    g = Graph()
    announce = g.node("number")
    g.opt(0, {"action": "land"}, announce)
    g.opt(announce, {"n": 1, "x": True}, g.end(START))
    first = g.node("number")
    g.opt(0, PASS, first)
    land = g.node("play")
    g.opt(first, {"n": 1, "x": True}, land)
    g.opt(land, {"action": "land"}, g.end(START))
    v = expert_line(Helper(done(g)), POSITION, rec(START), lk, 7, 100)
    assert v.reason == "pinned"


def test_one_x_value_fitting_the_record_pins_it(lk):
    v = expert_line(Helper(x_graph(view(hand=[]), START)), POSITION, rec(START), lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (1,))


def _without(hand: list[dict], gone: tuple[int, ...]) -> dict:
    return view(hand=[c for c in hand if c["id"] not in gone])


def test_a_cost_discard_is_pinned_by_the_end_hand(lk):
    # Plan 6 Task 10: the discarded card is a graph option like any other choice, and the end hand
    # (17Lands' eot hand) already grades it, so no discard-specific matching exists.
    hand = [card(1, "Forest"), card(2, "Bear")]
    g = Graph(view(hand=hand))
    for ids in ((1,), (2,)):
        g.opt(0, {"cards": list(ids)}, g.end(_without(hand, ids)))
    m = match_lines(g.dict(), rec(_without(hand, (1,))), lk)
    assert [line.path for line in m.lines] == [(0,)]


def test_a_flashback_discard_and_a_cleanup_discard_use_two_different_cards(lk):
    # Both discards must leave the hand, so the end hand matches only when the two cards are the
    # recorded ones, in either order (one Outcome: which discard was which isn't graded).
    hand = [card(1, "Forest"), card(2, "Bear"), card(6, "Hawk")]
    g = Graph(view(hand=hand))
    for first in hand:
        mid = g.node("cost")
        g.opt(0, {"cards": [first["id"]]}, mid)
        for second in hand:
            if second is not first:
                gone = (first["id"], second["id"])
                g.opt(mid, {"cards": [second["id"]]}, g.end(_without(hand, gone)))
    m = match_lines(g.dict(), rec(_without(hand, (1, 2))), lk)
    assert [line.outcome.end.user_hand for line in m.lines] == [("Hawk",)]


# Plan 6 Task 15: attacks at a planeswalker. 17Lands records the attackers, not their defenders, so
# the defenders that fit the record are every map whose line ends on the pinned Outcome.
CAT, DOG, JACE = (
    card(5, "Cat", power=2),
    card(6, "Dog", power=2),
    card(9, "Jace", counters={"LOYALTY": 2}),
)


def at(attacker: int, *others: int, jace: tuple[int, ...] = ()) -> dict:
    """An attack by `attacker` and `others` where those in `jace` go at Jace (the helper's `at`)."""
    label = attack(attacker, *others)
    return label | ({"at": {str(i): JACE["id"] for i in jace}} if jace else {})


def jace_turn(ends: list[tuple[dict, dict]], bf=(FOREST, FOREST2, CAT, DOG), obf=(JACE,)) -> tuple:
    """A graph with one attack option and one end per entry of `ends` (label, end board), the
    blocks replies for their checkpoints, and the start board."""
    start = view(bf=bf, obf=obf)
    g = Graph(start, phase="COMBAT_DECLARE_ATTACKERS")
    g.nodes[0]["kind"] = "attackers"
    for label, end in ends:
        x = g.opt(0, label, g.node(phase="COMBAT_DECLARE_ATTACKERS", state=start))
        g.opt(x, PASS, g.end(end))
    replies = {(i, 0): blocks(f"fp{i}", {}) for i in range(len(ends))}
    return done(g), replies


def two_cats_end(olife: int, jace: bool) -> dict:
    return view(bf=(FOREST, FOREST2, CAT, DOG), obf=(JACE,) if jace else (), olife=olife)


def test_attacks_that_fit_the_record_either_way_are_all_accepted(lk):
    # Jace at 2, two 2/2s, the opponent down 2 and Jace gone: one attacker at Jace, either one.
    # Both at Jace leaves the opponent at 20, both at the opponent leaves Jace alive: neither fits.
    one = two_cats_end(18, False)
    g, replies = jace_turn(
        [
            (at(5, 6), two_cats_end(16, True)),
            (at(5, 6, jace=(5,)), one),
            (at(5, 6, jace=(6,)), one),
            (at(5, 6, jace=(5, 6)), two_cats_end(20, False)),
        ]
    )  # fmt: skip
    h = Helper(g, replies, g)
    v = expert_line(h, POSITION, rec(one, attackers=("Cat", "Dog")), lk, 7, 100)
    assert (v.reason, v.path) == ("pinned", (1, 0))
    assert v.attack_at == ({"5": 9, "6": "player"}, {"5": "player", "6": 9})


def test_interchangeable_attackers_make_one_map_and_no_attack_at(lk):
    twin = card(6, "Cat", power=2)
    one = view(bf=(FOREST, FOREST2, CAT, twin), obf=(), olife=18)
    g, replies = jace_turn(
        [(at(5, 6), view(bf=(FOREST, FOREST2, CAT, twin), olife=16)), (at(5, 6, jace=(5,)), one)],
        bf=(FOREST, FOREST2, CAT, twin),
    )  # fmt: skip
    v = expert_line(Helper(g, replies, g), POSITION, rec(one, attackers=("Cat", "Cat")), lk, 7, 100)
    assert (v.reason, v.path, v.attack_at) == ("pinned", (1, 0), ())


def test_a_plain_attack_with_no_planeswalker_has_no_attack_at(lk):
    h = Helper(attacks(AI_END), {(0, 0): blocks("fpA", BLOCKED)}, attacks(REAL_END))
    assert expert_line(h, POSITION, ATTACKED, lk, 7, 100).attack_at == ()


def test_a_planeswalker_the_record_proves_untouched_is_one_map(lk):
    # Life down 4 with Jace alive: only the plain attack fits.
    plain = two_cats_end(16, True)
    g, replies = jace_turn([(at(5, 6), plain), (at(5, 6, jace=(5,)), two_cats_end(18, False))])
    v = expert_line(
        Helper(g, replies, g), POSITION, rec(plain, attackers=("Cat", "Dog")), lk, 7, 100
    )
    assert (v.reason, v.path, v.attack_at) == ("pinned", (0, 0), ())


def test_loyalty_differing_ends_are_separate_outcomes_not_accepted_maps(lk):
    # The record shows the board's names and life, not loyalty (a trampler's spare damage): lines
    # that end with different loyalty stay two Outcomes, so the turn is ambiguous as ever.
    hurt = view(
        bf=(FOREST, FOREST2, CAT, DOG), obf=(card(9, "Jace", counters={"LOYALTY": 1}),), olife=18
    )
    g, replies = jace_turn(
        [(at(5, 6, jace=(5,)), two_cats_end(18, True)), (at(5, 6, jace=(6,)), hurt)]
    )  # fmt: skip
    v = expert_line(
        Helper(g, replies, g), POSITION, rec(hurt, attackers=("Cat", "Dog")), lk, 7, 100
    )
    assert (v.reason, v.differs, v.attack_at) == ("ambiguous", ("counters",), ())


def test_two_planeswalkers_are_told_apart_by_id(lk):
    # One 2/2 kills either Jace and the record shows one Jace gone, so which one is two maps.
    jace2 = card(10, "Jace", counters={"LOYALTY": 2})
    left = view(bf=(FOREST, FOREST2, CAT, DOG), obf=(jace2,), olife=18)
    right = view(bf=(FOREST, FOREST2, CAT, DOG), obf=(JACE,), olife=18)
    g, replies = jace_turn(
        [
            ({"attackers": [5, 6], "at": {"5": 9}}, left),
            ({"attackers": [5, 6], "at": {"5": 10}}, right),
        ],
        obf=(JACE, jace2),
    )  # fmt: skip
    v = expert_line(
        Helper(g, replies, g), POSITION, rec(left, attackers=("Cat", "Dog")), lk, 7, 100
    )
    assert v.attack_at == ({"5": 9, "6": "player"}, {"5": 10, "6": "player"})


def test_every_accepted_maps_recorded_blocks_survive_the_rebuild(lk):
    # A blocked non-trampler deals Jace nothing, so at Jace or at the player is one Outcome; each
    # map has its own block declaration, and a solver who picks the other still meets real blocks.
    blocked = view(bf=(FOREST, FOREST2, CAT, DOG), obf=(JACE, OPPO_BEAR))
    g, replies = jace_turn(
        [(attack(5), blocked), (at(5, jace=(5,)), blocked)], obf=(JACE, OPPO_BEAR)
    )  # fmt: skip
    replies = {cp: blocks(f"fp{cp[0]}", BLOCKED) | {"state": blocked} for cp in replies}
    h = Helper(g, replies, g)
    r = rec(blocked, attackers=("Cat",), blocked=("Cat",), blocking=("Bear",))
    v = expert_line(h, POSITION, r, lk, 7, 100)
    assert v.reason == "pinned"
    assert v.attack_at == ({"5": "player"}, {"5": 9})
    assert v.block_overrides == {"fp0": {"blocks": BLOCKED}, "fp1": {"blocks": BLOCKED}}


def test_a_map_with_no_option_at_the_pinned_node_writes_no_attack_at(lk):
    # A map carried by a line whose earlier play led to another attack node has no option here:
    # it must not count toward the two, or a one-entry attack_at would claim the record is open.
    one = two_cats_end(18, False)
    g, replies = jace_turn([(at(5, 6, jace=(5,)), one), (at(5, 6), two_cats_end(16, True))])
    v = expert_line(Helper(g, replies, g), POSITION, rec(one, attackers=("Cat", "Dog")), lk, 7, 100)
    nodes = {n["id"]: n for n in v.graph["nodes"]}
    node, o = _attack_option(nodes, v.graph, v.path)  # type: ignore[misc]
    own = _at_map(card_names(node["state"]), o["label"])
    assert _with_attack_at(v, {own: None, (("Elsewhere", 0),): None}).attack_at == ()  # type: ignore[arg-type]
