from dataclasses import replace

from conftest import qualifying_row, write_replay
from test_matching import (
    DRAW,
    END,
    FOREST,
    FOREST2,
    GAIN,
    GAIN_LOG,
    HAWK,
    LYNX_ATTACKS,
    LYNX_ENTERS,
    OWL,
    OWL_ENTERS,
    OWL_LOG,
    PASS,
    PUMP,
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
    owl_rec,
    rec,
    view,
)
from wtp.matching import (
    Recorded,
    match_lines,
    normalise,
    outcome,
    recorded_turn,
)
from wtp.replay import iter_games
from wtp.slots import SLOT_ORDER, SLOTS, path_plays, play_slots

CREATURE, TAPPER_PLAY = ("list", 1, 0), ("list", 3, 0)
ATTACKS = "COMBAT_DECLARE_ATTACKERS"


def slots(g: Graph, r: Recorded, lk, outcomes=None, counts=lambda cp: True, **kw):
    outs = outcomes or frozenset({outcome(END, lk)})
    return play_slots(g.dict(), r, lk, outs, counts, **kw)


def test_slots_from_phases():
    assert SLOT_ORDER == (
        "main1", "before_blocks", "blocks", "first_strike", "after_damage", "main2", "end"
    )  # fmt: skip
    assert SLOTS == {
        "MAIN1": "main1",
        "COMBAT_BEGIN": "before_blocks",
        "COMBAT_DECLARE_ATTACKERS": "before_blocks",
        "COMBAT_DECLARE_BLOCKERS": "blocks",
        "COMBAT_FIRST_STRIKE_DAMAGE": "first_strike",
        "COMBAT_DAMAGE": "after_damage",
        "COMBAT_END": "after_damage",
        "MAIN2": "main2",
        "END_OF_TURN": "end",
    }
    assert set(SLOTS.values()) == set(SLOT_ORDER)


def test_unattacked_creature_is_unproven(lk):
    g = Graph()
    chain(g, [S(cast(2, "Bear")), S(PASS, phase="MAIN2"), S(PASS)])
    chain(g, [S(PASS, phase="MAIN2"), S(cast(2, "Bear")), S(PASS)])
    assert slots(g, rec(END, creatures=("Bear",)), lk) == {CREATURE: {"main1", "main2"}}


def test_attacker_cast_first_is_proven(lk):
    out = view(bf=(FOREST, FOREST2, HAWK, card(2, "Bear")))
    g = Graph()
    att = chain(g, [S(cast(2, "Bear")), S(PASS, phase=ATTACKS, kind="attackers", state=out)],
                end=None)  # fmt: skip
    chain(g, [S(attack(2), phase=ATTACKS), S(PASS, phase="MAIN2"), S(PASS)], at=att)
    # Cast after combat, the Bear can't have attacked.
    chain(g, [S(PASS, phase=ATTACKS, kind="attackers"), S(attack(), phase="MAIN2"),
              S(cast(2, "Bear")), S(PASS)])  # fmt: skip
    r = rec(END, creatures=("Bear",), attackers=("Bear",))
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def test_removal_before_blocks_gives_two_slots(lk):
    g = Graph()
    chain(g, [S(cast(10, "Tapper")), S(PASS, phase=ATTACKS, kind="attackers"),
              S(attack(5), phase=ATTACKS), S(PASS, phase="MAIN2"), S(PASS)])  # fmt: skip
    chain(g, [S(PASS, phase=ATTACKS, kind="attackers"), S(attack(5), phase=ATTACKS),
              S(cast(10, "Tapper"), phase=ATTACKS), S(PASS, phase="MAIN2"), S(PASS)])  # fmt: skip
    r = rec(END, attackers=("Hawk",), spells=("Tapper",))
    assert slots(g, r, lk) == {TAPPER_PLAY: {"main1", "before_blocks"}}


def two_bears() -> Graph:
    g = Graph()
    a = chain(g, [S(cast(2, "Bear"))], end=None)
    chain(g, [S(cast(6, "Bear")), S(PASS, phase="MAIN2"), S(PASS)], at=a)
    chain(g, [S(PASS, phase="MAIN2"), S(cast(6, "Bear")), S(PASS)], at=a)
    return g


SECOND = ("list", 1, 1)


def test_two_copies_are_two_plays(lk):
    r = rec(END, creatures=("Bear", "Bear"))
    assert slots(two_bears(), r, lk) == {CREATURE: {"main1"}, SECOND: {"main1", "main2"}}


def test_path_plays_keys_match(lk):
    g, r = two_bears(), rec(END, creatures=("Bear", "Bear"))
    both = path_plays(g.dict(), (0, 0, 0, 0), r, lk)
    late = path_plays(g.dict(), (0, 1, 0, 0), r, lk)
    assert both == [(CREATURE, "main1"), (SECOND, "main1"), None, None]
    assert late == [(CREATURE, "main1"), None, (SECOND, "main2"), None]
    proven = slots(g, r, lk)
    assert all(slot in proven[play] for line in (both, late) for play, slot in filter(None, line))


def test_activation_key(lk):
    ability = "{2}{G}: This creature gets +1/+1 until end of turn."
    g = Graph(view(bf=(FOREST, FOREST2, HAWK, card(7, "Pump Bear"))))
    chain(g, [S(activate(7, ability)), S(PASS)])
    r = rec(END, activations=(PUMP,))
    assert slots(g, r, lk) == {("act", PUMP, 0): {"main1"}}
    assert path_plays(g.dict(), (0, 0), r, lk) == [(("act", PUMP, 0), "main1"), None]
    # Uncounted, an activation is keyed by its card and ability: every use is one play.
    assert slots(g, rec(END), lk) == {("act", "Pump Bear", ability): {"main1"}}


def tapper_checkpoints() -> Graph:
    g = Graph(view(hand=[card(10, "Tapper")]))
    a = g.opt(0, PASS, g.node("attackers", ATTACKS))
    da = g.opt(a, attack(5), g.node(phase=ATTACKS))
    end = g.end(START)
    t = g.opt(da, cast(10, "Tapper"), g.node("targets", ATTACKS))
    s = g.opt(t, {"targets": [21]}, g.node(phase=ATTACKS))
    s2 = g.opt(s, PASS, g.node(phase=ATTACKS))
    g.opt(g.opt(s2, PASS, g.node(phase="MAIN2")), PASS, end)
    m2 = g.opt(da, PASS, g.node(phase="MAIN2"))
    g.opt(m2, cast(10, "Tapper"), end)
    return g


def test_counts_filters_checkpoints(lk):
    r = rec(START, attackers=("Hawk",), spells=("Tapper",))
    outs = frozenset({outcome(START, lk)})

    def timed(counts):
        return play_slots(tapper_checkpoints().dict(), r, lk, outs, counts)

    assert timed(lambda cp: True) == {TAPPER_PLAY: {"before_blocks", "main2"}}
    assert timed(lambda cp: cp == (0, 0, 1)) == {TAPPER_PLAY: {"main2"}}
    assert timed(lambda cp: cp == (0, 0, 0, 0, 0, 0)) == {TAPPER_PLAY: {"before_blocks"}}


def test_outcomes_union(lk):
    g = Graph()
    chain(g, [S(cast(2, "Bear")), S(PASS)], end=UNTAPPED_END)
    chain(g, [S(PASS, phase="MAIN2"), S(cast(2, "Bear")), S(PASS)], end=TAPPED_END)
    r = rec(UNTAPPED_END, creatures=("Bear",))
    untapped, tapped = outcome(UNTAPPED_END, lk), outcome(TAPPED_END, lk)
    assert slots(g, r, lk, frozenset({untapped, tapped})) == {CREATURE: {"main1", "main2"}}
    assert slots(g, r, lk, frozenset({untapped})) == {CREATURE: {"main1"}}


def test_unfired_ends_count(lk):
    g = Graph()
    chain(g, [S(cast(2, "Bear")), S(PASS)])
    r = rec(END, creatures=("Bear",), triggers=(GAIN,))
    assert match_lines(g.dict(), r, lk).lines == ()
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def late_owl() -> Graph:
    """The HOB-009 shape: cast in main 1, the enters trigger comes before the combat-damage
    firing; cast in main 2, after it."""
    g = Graph()
    chain(g, [S(OWL), S(PASS, [firing("Owl")], "COMBAT_DAMAGE"),
              S(PASS, [firing()], "MAIN2"), S(PASS)])  # fmt: skip
    chain(g, [S(PASS, [firing()], "MAIN2"), S(OWL, phase="MAIN2"), S(PASS, [firing("Owl")])])
    return g


def test_log_order_prunes_late_cast(lk):
    assert slots(late_owl(), owl_rec(), lk) == {CREATURE: {"main1"}}
    assert slots(late_owl(), owl_rec(), lk, ordered=False) == {CREATURE: {"main1", "main2"}}
    assert slots(late_owl(), owl_rec(log=None), lk) == {CREATURE: {"main1", "main2"}}


def test_split_simultaneous_firings_are_unordered(lk):
    # Pridemate's firing sits on the trigger_order edge and Owl's on the targets edge, the
    # reverse of the log, but both are one decision's simultaneous triggers.
    g = Graph()
    chain(g, [S(OWL), S(PASS, kind="trigger_order"), S({"order": []}, [firing()], kind="targets"),
              S({"targets": [21]}, [firing("Owl")]), S(PASS)])  # fmt: skip
    assert slots(g, owl_rec(), lk) == {CREATURE: {"main1"}}


def test_card_with_two_texts_is_skipped(lk):
    # One Lynx firing credits both its texts, and the log has Pridemate between them.
    g = Graph()
    chain(g, [S(cast(2, "Twin Lynx")), S(PASS, [firing("Twin Lynx")]), S(PASS, [firing()]),
              S(PASS)])  # fmt: skip
    log = (("Twin Lynx", LYNX_ENTERS), GAIN_LOG, ("Twin Lynx", LYNX_ATTACKS))
    triggers = tuple(sorted((GAIN, LYNX_ENTERS, LYNX_ATTACKS)))
    r = replace(rec(END, creatures=("Twin Lynx",), triggers=triggers), log=log)
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def test_repeated_texts(lk):
    # Log (Owl, Pridemate, Owl): Owl, Pridemate, Owl fits. So does Pridemate, Owl, Owl, since the
    # log's last Owl copy follows Pridemate and 17Lands may log a trigger more often than it fired.
    g = Graph()
    chain(g, [S(OWL), S(PASS, [firing("Owl")]), S(PASS, [firing()]), S(PASS, [firing("Owl")]),
              S(PASS)])  # fmt: skip
    chain(g, [S(PASS, [firing()], "MAIN2"), S(OWL, phase="MAIN2"), S(PASS, [firing("Owl")]),
              S(PASS, [firing("Owl")]), S(PASS)])  # fmt: skip
    r = owl_rec(log=(OWL_LOG, GAIN_LOG, OWL_LOG), triggers=(GAIN, OWL_ENTERS, OWL_ENTERS))
    assert slots(g, r, lk) == {CREATURE: {"main1", "main2"}}


def test_delayed_trigger_orders_where_it_fires(lk):
    # The Owl text is set up in main 1 but fires at the end step, after Pridemate's.
    g = Graph()
    chain(g, [S(OWL), S(PASS, [firing()], "END_OF_TURN"), S(PASS, [firing("Owl")]), S(PASS)])
    r = owl_rec(log=(GAIN_LOG, OWL_LOG))
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def test_root_fired_seeds_seen(lk):
    # Pridemate fired before the first decision and is logged again after the Owl text. Its
    # second credit is no new event, or the log's last entry would contradict the Owl text.
    g = Graph(root_fired=[firing()])
    chain(g, [S(OWL), S(PASS, [firing("Owl")]), S(PASS, [firing()]), S(PASS)])
    r = owl_rec(log=(GAIN_LOG, OWL_LOG, GAIN_LOG), triggers=(GAIN, GAIN, OWL_ENTERS))
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def test_order_filter_removing_everything_proves_nothing(lk):
    g = Graph()
    chain(g, [S(PASS, [firing()], "MAIN2"), S(OWL, phase="MAIN2"), S(PASS, [firing("Owl")])])
    assert slots(g, owl_rec(), lk) == {}
    assert slots(g, owl_rec(), lk, ordered=False) == {CREATURE: {"main2"}}


def test_filter_split_keeps_match_lines_checkpoints(lk):
    # Owl's firing credits "draw a card." as a logged event, Twin Lynx's credits the same text but
    # is no event, so one match-style state splits in two before the block declaration.
    g = Graph()
    merge = g.node()
    g.opt(0, PASS, merge, [firing("Owl")])
    g.opt(0, PASS, merge, [firing("Twin Lynx")])
    chain(g, [S(PASS, phase=ATTACKS, kind="attackers"), S(attack(5), phase=ATTACKS),
              S(PASS, phase="MAIN2"), S(PASS)], at=merge)  # fmt: skip
    r = replace(rec(END, attackers=("Hawk",), triggers=(DRAW,)), log=(("Owl", DRAW),))
    given: list = []
    play_slots(g.dict(), r, lk, frozenset({outcome(END, lk)}), lambda cp: given.append(cp) or True)
    assert given
    assert set(given) <= set(match_lines(g.dict(), r, lk).checkpoints)


A_LOG = ("Pump Bear", PUMP)
PUMP_BEAR_VIEW = view(bf=(FOREST, FOREST2, HAWK, card(7, "Pump Bear")))
IMP_ATTACKS = normalise(
    "Whenever this creature attacks, you may discard a card. If you do, draw a card.", "Choice Imp"
)


def pump_then_gain(stack=()) -> Graph:
    """Pump Bear's activation, then Pridemate's trigger fires. A non-empty `stack` is what the
    activation's child node holds, so the activation is a response."""
    g = Graph(PUMP_BEAR_VIEW)
    held = {**PUMP_BEAR_VIEW, "stack": list(stack)}
    chain(g, [S(activate(7, "pump"), state=held), S(PASS, [firing()]), S(PASS)])
    return g


def pump_rec(log) -> Recorded:
    return replace(rec(END, activations=(PUMP,), triggers=(GAIN,)), log=log)


def test_extra_early_copy_of_a_trigger_cuts_nothing(lk):
    # Logged twice, fired once: only a text whose every copy precedes something seen is a
    # contradiction, since 17Lands over-logs a trigger now and then.
    r = pump_rec((("Pridemate", GAIN), A_LOG, ("Pridemate", GAIN)))
    assert slots(pump_then_gain(), r, lk) == {("act", PUMP, 0): {"main1"}}


def test_may_trigger_is_no_evidence(lk):
    # A "may" trigger goes on the stack before it is asked, so the graph may credit it at a
    # firing other than the logged one.
    g = Graph(PUMP_BEAR_VIEW)
    chain(g, [S(activate(7, "pump")), S(PASS, [firing("Choice Imp")]), S(PASS)])
    log = (("Choice Imp", IMP_ATTACKS), A_LOG)
    r = replace(rec(END, activations=(PUMP,), triggers=(IMP_ATTACKS,)), log=log)
    assert slots(g, r, lk) == {("act", PUMP, 0): {"main1"}}


def test_a_stack_and_its_responses_are_one_group(lk):
    # Whether 17Lands logs an ability on the stack or on resolution is unknown, so a response
    # and the trigger it answers may be logged in either order.
    stack = [{"id": 99}]
    for log in ((A_LOG, ("Pridemate", GAIN)), (("Pridemate", GAIN), A_LOG)):
        assert slots(pump_then_gain(stack), pump_rec(log), lk) == {("act", PUMP, 0): {"main1"}}


def test_group_closes_at_an_empty_stack(lk):
    gain = ("Pridemate", GAIN)
    assert slots(pump_then_gain(), pump_rec((A_LOG, gain)), lk) == {("act", PUMP, 0): {"main1"}}
    assert slots(pump_then_gain(), pump_rec((gain, A_LOG)), lk) == {}


def test_card_with_an_unlogged_shared_text_is_skipped(lk):
    # Twin Lynx's attack text is shared, so the log omits it; its enters text is logged. A firing
    # credits both, so it can't place the enters text after Pridemate's.
    g = Graph()
    chain(g, [S(cast(2, "Twin Lynx")), S(PASS, [firing()]), S(PASS, [firing("Twin Lynx")]),
              S(PASS)])  # fmt: skip
    triggers = tuple(sorted((GAIN, LYNX_ENTERS, LYNX_ATTACKS)))
    log = (("Twin Lynx", LYNX_ENTERS), GAIN_LOG)
    r = replace(rec(END, creatures=("Twin Lynx",), triggers=triggers), log=log)
    assert slots(g, r, lk) == {CREATURE: {"main1"}}


def test_log_order_prunes_with_short_name(lk, tmp_path):
    # The HOB-009 shape with a short-name owner: Tstbo's trigger, written with its short name in
    # oracle, comes before Pridemate's in the log, so the cast in main 2 cannot be the line.
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play="10|95|83", user_turn_3_user_abilities="321|315"
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    r = recorded_turn(game, 3, lk)
    assert r.log is not None and r.triggers is not None
    assert [o for o, _ in r.log] == ["Tstbo, Luckwearer", "Pridemate"]
    name = "Tstbo, Luckwearer"
    g = Graph()
    chain(g, [S(cast(2, name)), S(PASS, [firing(name)], "COMBAT_DAMAGE"),
              S(PASS, [firing()], "MAIN2"), S(PASS)])  # fmt: skip
    chain(g, [S(PASS, [firing()], "MAIN2"), S(cast(2, name), phase="MAIN2"),
              S(PASS, [firing(name)])])  # fmt: skip
    r = replace(rec(END, creatures=(name,), triggers=r.triggers), log=r.log)
    assert slots(g, r, lk) == {CREATURE: {"main1"}}
