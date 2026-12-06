from dataclasses import replace

import pytest
from conftest import qualifying_row, write_replay
from wtp.matching import (
    _TRIGGER,
    EndState,
    Line,
    Progress,
    Recorded,
    _player_names,
    card_abilities,
    card_short_names,
    end_failure,
    end_matches,
    end_state,
    fired_progress,
    logged_activations,
    match_lines,
    normalise,
    outcome,
    outcome_differs,
    pruned_field,
    recorded_turn,
    short_names,
)
from wtp.replay import iter_games

PASS = {"action": "pass"}


def land(card: int) -> dict:
    return {"action": "play_land", "card": card, "ability": ""}


def cast(card: int, face: str) -> dict:
    return {"action": "cast", "card": card, "ability": "", "face": face}


def activate(card: int, ability: str = "pump") -> dict:
    return {"action": "activate", "card": card, "ability": ability}


def attack(*cards: int) -> dict:
    return {"attackers": list(cards)}


def card(id: int, name: str, tapped: bool = False, power: int = 0, **kw) -> dict:
    return {"id": id, "name": name, "tapped": tapped, "counters": {}, "power": power,
            "toughness": power, **kw}  # fmt: skip


FOREST, FOREST2, SWAMP = card(3, "Forest"), card(4, "Forest"), card(9, "Swamp")
HAWK = card(5, "Hawk", power=2)
OPPO_BEAR = card(21, "Bear", power=2)


def view(hand=(), bf=(FOREST, FOREST2, HAWK), obf=(OPPO_BEAR,), life=20, olife=20) -> dict:
    return {
        "expert": {"life": life, "hand": list(hand), "battlefield": list(bf)},
        "opponent": {
            "life": olife,
            "hand": [{"id": 90, "hidden": True}, card(91, "Tapper")],
            "battlefield": list(obf),
        },
    }


START = view(hand=[card(1, "Forest"), card(2, "Bear")])


class Graph:
    """Hand-built turn graphs: options get indices in the order they are added."""

    def __init__(self, state: dict = START, phase: str = "MAIN1", root_fired=()):
        self.nodes: list[dict] = []
        self.root_fired = list(root_fired)
        self.node(state=state, phase=phase)

    def node(self, kind="priority", phase="MAIN1", state: dict = START) -> int:
        self.nodes.append(
            {"id": len(self.nodes), "kind": kind, "phase": phase, "state": state, "options": []}
        )
        return len(self.nodes) - 1

    def end(self, state: dict) -> int:
        return self.node("end", "CLEANUP", state)

    def opt(self, parent: int, label: dict, child: int, fired=()) -> int:
        options = self.nodes[parent]["options"]
        options.append({"label": label, "index": len(options), "child": child,
                        "fired": list(fired)})  # fmt: skip
        return child

    def dict(self) -> dict:
        return {"status": "complete", "root": 0, "root_fired": self.root_fired,
                "nodes": self.nodes}  # fmt: skip


def rec(end: dict, **lists: tuple[str, ...]) -> Recorded:
    empty = ("lands", "creatures", "noncreatures", "spells", "attackers", "blocked", "blocking")
    return Recorded(**{k: () for k in empty} | lists, end=end_state(end))  # type: ignore[arg-type]


def firing(card: str = "Pridemate", player: str = "expert") -> dict:
    return {"player": player, "card": card}


GAIN = normalise("Whenever you gain life, put a +1/+1 counter on CARDNAME.", "Pridemate")
LYNX_ENTERS = normalise("When CARDNAME enters, you gain 2 life.", "Twin Lynx")
LYNX_ATTACKS = normalise("Whenever CARDNAME attacks, draw a card.", "Twin Lynx")
# One end board, two outcomes (the Hawk tapped or not), so two lines stay two lines.
UNTAPPED_END, TAPPED_END = view(), view(bf=(FOREST, FOREST2, {**HAWK, "tapped": True}))


def two_lines(fired_on_first: list[dict]) -> dict:
    g = Graph()
    g.opt(0, PASS, g.end(UNTAPPED_END), fired=fired_on_first)
    g.opt(0, PASS, g.end(TAPPED_END))
    return g.dict()


BEAR_DOWN = view(hand=[], bf=(FOREST, FOREST2, card(1, "Forest"), HAWK, card(2, "Bear")))


def test_single_line_matches(lk):
    g = Graph()
    n1 = g.opt(0, land(1), g.node(state=view(hand=[card(2, "Bear")])))
    g.opt(0, PASS, g.end(START))
    n2 = g.opt(n1, cast(2, "Bear"), g.node(state=BEAR_DOWN))
    g.opt(n2, PASS, g.end(BEAR_DOWN))
    m = match_lines(g.dict(), rec(BEAR_DOWN, lands=("Forest",), creatures=("Bear",)), lk)
    assert m.lines == (Line(outcome(BEAR_DOWN, lk), (0, 0, 0), None),)
    assert m.checkpoints == ()


def test_cast_out_of_recorded_order_is_pruned(lk):
    both = view(bf=(FOREST, FOREST2, HAWK, card(2, "Bear"), card(6, "Hawk", power=2)))
    g = Graph(view(hand=[card(2, "Bear"), card(6, "Hawk", power=2)]))
    end = g.end(both)
    g.opt(g.opt(0, cast(6, "Hawk"), g.node()), cast(2, "Bear"), end)
    g.opt(g.opt(0, cast(2, "Bear"), g.node()), cast(6, "Hawk"), end)
    m = match_lines(g.dict(), rec(both, creatures=("Bear", "Hawk")), lk)
    assert [line.path for line in m.lines] == [(1, 0)]


def test_adventure_half_matches_only_its_own_face(lk):
    hero = view(bf=(FOREST, FOREST2, HAWK, card(7, "Hero", power=2)))
    g = Graph(view(hand=[card(7, "Hero")]))
    end = g.end(hero)
    g.opt(g.opt(0, cast(7, "Hero"), g.node()), PASS, end)
    g.opt(g.opt(0, cast(7, "Quest"), g.node()), cast(7, "Hero"), end)
    m = match_lines(g.dict(), rec(hero, creatures=("Hero",), spells=("Quest",)), lk)
    assert [line.path for line in m.lines] == [(1, 0)]


def test_duplicate_names_compare_as_multisets(lk):
    bears = view(bf=(FOREST, card(7, "Bear", power=2), card(8, "Bear", power=2)))
    g = Graph(bears, phase="COMBAT_DECLARE_ATTACKERS")
    g.nodes[0]["kind"] = "attackers"
    end = g.end(bears)
    g.opt(0, attack(7, 8), end)
    g.opt(0, attack(7), end)
    m = match_lines(g.dict(), rec(bears, attackers=("Bear",)), lk)
    assert [line.path for line in m.lines] == [(1,)]
    assert m.checkpoints == ((1,),)


def test_no_attack_matches_empty_attackers_option(lk):
    g = Graph()
    a = g.opt(0, PASS, g.node("attackers", "COMBAT_DECLARE_ATTACKERS"))
    end = g.end(START)
    g.opt(a, attack(5), end)
    g.opt(a, attack(), end)
    m = match_lines(g.dict(), rec(START), lk)
    assert m.lines == (Line(outcome(START, lk), (0, 1), None),)
    assert m.checkpoints == ()


def test_end_state_mismatch_gives_no_match(lk):
    g = Graph()
    g.opt(0, PASS, g.end(START))
    assert match_lines(g.dict(), rec(view(olife=19)), lk).lines == ()


def test_two_lines_two_outcomes_both_reported(lk):
    pumped = {
        **START,
        "expert": {**START["expert"], "battlefield": [FOREST, FOREST2, card(5, "Hawk", power=3)]},
    }
    g = Graph()
    g.opt(0, activate(5), g.end(pumped))
    g.opt(0, PASS, g.end(START))
    m = match_lines(g.dict(), rec(START), lk)
    assert [(line.outcome, line.path) for line in m.lines] == [
        (outcome(pumped, lk), (0,)),
        (outcome(START, lk), (1,)),
    ]


def test_activation_spends_its_own_logged_text(lk):
    # Both dwarves' loot text sorts before Rage Dwarf's pump, so taking the first fitting text
    # would let the pump spend the loot and leave Loot Dwarf's own activation unmatched.
    loot = "{1}, {T}, Discard a card: Draw a card."
    pump = "{2}, Discard a card: Rage Dwarf gets +2/+0 until end of turn."
    dwarves = view(bf=(FOREST, FOREST2, card(6, "Rage Dwarf"), card(7, "Loot Dwarf")))
    g = Graph(state=dwarves)
    n = g.opt(0, activate(6, pump), g.node(state=dwarves))
    g.opt(n, activate(7, loot), g.end(dwarves))
    logged = (normalise(loot, "Loot Dwarf"), normalise(pump, "Rage Dwarf"))
    m = match_lines(g.dict(), rec(dwarves, activations=logged), lk)
    assert [line.path for line in m.lines] == [(0, 0)]


def test_checkpoint_extends_through_declare_attackers_pass(lk):
    g = Graph()
    a = g.opt(0, PASS, g.node("attackers", "COMBAT_DECLARE_ATTACKERS"))
    da = g.opt(a, attack(5), g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    g.opt(da, activate(5), g.node(phase="COMBAT_DECLARE_ATTACKERS"))  # dead end
    m2 = g.opt(da, PASS, g.node(phase="MAIN2"))
    g.opt(m2, PASS, g.end(START))
    m = match_lines(g.dict(), rec(START, attackers=("Hawk",)), lk)
    assert m.checkpoints == ((0, 0, 1),)
    assert [(line.path, line.checkpoint) for line in m.lines] == [((0, 0, 1, 0), (0, 0, 1))]


def test_checkpoints_kept_when_the_end_differs(lk):
    # Step 1 builds the graph with the AI's blocks, so the real line's end can differ from the
    # record; its block declaration is still where the real blocks must be asked for.
    g = Graph()
    a = g.opt(0, PASS, g.node("attackers", "COMBAT_DECLARE_ATTACKERS"))
    g.opt(a, attack(5), g.end(view(olife=18)))
    g.opt(a, attack(), g.end(START))
    m = match_lines(g.dict(), rec(START, attackers=("Hawk",)), lk)
    assert m.lines == ()
    assert m.checkpoints == ((0, 0),)


def test_checkpoint_waits_for_an_attack_trigger_target(lk):
    g = Graph()
    a = g.opt(0, PASS, g.node("attackers", "COMBAT_DECLARE_ATTACKERS"))
    t = g.opt(a, attack(5), g.node("targets", "COMBAT_DECLARE_ATTACKERS"))
    s = g.opt(t, {"targets": [21]}, g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    g.opt(s, PASS, g.end(START))
    m = match_lines(g.dict(), rec(START, attackers=("Hawk",)), lk)
    assert m.checkpoints == ((0, 0, 0, 0),)


def test_payment_variants_share_one_outcome(lk):
    hand = view(hand=[card(2, "Bear")], bf=(FOREST, FOREST2, SWAMP))

    def paid(*tapped: int) -> dict:
        lands = [{**c, "tapped": c["id"] in tapped} for c in (FOREST, FOREST2, SWAMP)]
        return view(bf=(*lands, card(2, "Bear", power=2)))

    g = Graph(hand)
    p = g.opt(0, cast(2, "Bear"), g.node("payment"))
    for tapped in [(3, 4), (3, 9)]:
        n = g.opt(p, {"pay": list(tapped)}, g.node(state=paid(*tapped)))
        g.nodes[n]["fingerprint"] = str(tapped)
        g.opt(n, PASS, g.end(paid(*tapped)))
    m = match_lines(g.dict(), rec(paid(3, 4), creatures=("Bear",)), lk)
    assert [line.path for line in m.lines] == [(0, 0, 0)]


def test_cast_before_blocks_gets_its_own_checkpoint(lk):
    g = Graph(view(hand=[card(10, "Tapper")]))
    a = g.opt(0, PASS, g.node("attackers", "COMBAT_DECLARE_ATTACKERS"))
    da = g.opt(a, attack(5), g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    end = g.end(START)
    t = g.opt(da, cast(10, "Tapper"), g.node("targets", "COMBAT_DECLARE_ATTACKERS"))
    s = g.opt(t, {"targets": [21]}, g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    s2 = g.opt(s, PASS, g.node(phase="COMBAT_DECLARE_ATTACKERS"))
    g.opt(g.opt(s2, PASS, g.node(phase="MAIN2")), PASS, end)
    m2 = g.opt(da, PASS, g.node(phase="MAIN2"))
    g.opt(m2, cast(10, "Tapper"), end)
    m = match_lines(g.dict(), rec(START, attackers=("Hawk",), spells=("Tapper",)), lk)
    assert m.checkpoints == ((0, 0, 0, 0, 0, 0), (0, 0, 1))
    assert [line.checkpoint for line in m.lines] == list(m.checkpoints)


def test_cast_whose_face_is_next_in_two_lists_is_pruned(lk):
    # Which list the cast advances can't be told, so neither is guessed.
    g = Graph(view(hand=[card(2, "Bear"), card(6, "Bear")]))
    g.opt(g.opt(0, cast(2, "Bear"), g.node()), cast(6, "Bear"), g.end(START))
    assert match_lines(g.dict(), rec(START, creatures=("Bear",), spells=("Bear",)), lk).lines == ()


class Expansions:
    """Counts the nodes match_lines expands (reads "options" of) and fails past `limit`, so a
    lost memo fails fast instead of walking 2^30 paths."""

    def __init__(self, limit: int):
        self.n, self.limit = 0, limit

    def wrap(self, node: dict) -> dict:
        counter = self

        class Node(dict):
            def __getitem__(self, key):
                if key == "options":
                    counter.n += 1
                    assert counter.n <= counter.limit, "memo lost: nodes expanded repeatedly"
                return super().__getitem__(key)

        return Node(node)


def test_memo_keeps_a_diamond_graph_linear(lk):
    g = Graph()
    split = 0
    for _ in range(30):
        a, b, merge = g.node(), g.node(), g.node()
        g.opt(split, activate(5, "a"), a)
        g.opt(split, activate(5, "b"), b)
        g.opt(a, PASS, merge)
        g.opt(b, PASS, merge)
        split = merge
    g.opt(split, PASS, g.end(START))
    count = Expansions(limit=len(g.nodes))
    graph = g.dict() | {"nodes": [count.wrap(n) for n in g.nodes]}
    assert len(match_lines(graph, rec(START), lk).lines) == 1
    assert count.n < len(g.nodes)  # every non-end node once


def test_outcome_tells_creature_state_apart_but_not_paid_lands(lk):
    def board(hawk: dict, forest: dict = FOREST) -> dict:
        return view(bf=(forest, FOREST2, {**HAWK, **hawk}))

    base = outcome(board({}), lk)
    for hawk in ({"tapped": True}, {"counters": {"P1P1": 1}}, {"attached_to": 21}):
        assert outcome(board(hawk), lk) != base, hawk
    # The end-of-turn record can't say which lands paid.
    assert outcome(board({}, {**FOREST, "tapped": True}), lk) == base


def test_outcome_differs_names_counters(lk):
    def board(**hawk):
        return outcome(view(bf=(FOREST, FOREST2, {**HAWK, **hawk})), lk)

    plus = board(counters={"P1P1": 1}, power=3)
    assert outcome_differs(plus, board()) == {"counters", "power"}
    assert outcome_differs(board(tapped=True), board()) == {"tapped"}
    assert outcome_differs(board(), board()) == {"other"}


def test_outcome_differs_names_attachments(lk):
    sword = card(7, "Sword")
    a = outcome(view(bf=(FOREST, {**sword, "attached_to": 5}, HAWK)), lk)
    b = outcome(view(bf=(FOREST, sword, HAWK)), lk)
    assert outcome_differs(a, b) == {"attachments"}


def test_end_state_names_faces_and_counts_hidden_cards():
    v = view(hand=[card(7, "Quest")], bf=(card(8, "Night Wolf"), FOREST), olife=7)
    assert end_state(v) == EndState(
        user_hand=("Quest",),
        user_battlefield=("Forest", "Night Wolf"),
        oppo_battlefield=("Bear",),
        user_life=20,
        oppo_life=7,
        oppo_hand_count=2,
    )


def test_tokens_are_named_as_17lands_names_them(lk):
    # Forge's view says "Soldier Token"; 17Lands' token row says "Soldier".
    tokens = view(bf=(FOREST, card(6, "Soldier Token", power=1, token=True)))
    assert end_state(tokens).user_battlefield == ("Forest", "Soldier")
    assert [p.name for p in outcome(tokens, lk).user_permanents] == ["Forest", "Soldier"]
    g = Graph(tokens, phase="COMBAT_DECLARE_ATTACKERS")
    g.nodes[0]["kind"] = "attackers"
    g.opt(0, attack(6), g.end(tokens))
    assert len(match_lines(g.dict(), rec(tokens, attackers=("Soldier",)), lk).lines) == 1


def test_recorded_turn_keeps_list_order_and_reads_the_end_board(lk, tmp_path):
    row = qualifying_row(
        user_turn_3_creatures_cast="11|10",
        user_turn_3_user_instants_sorceries_cast="18|15",
        user_turn_3_non_creatures_cast="17",
        user_turn_3_creatures_attacked="11|10|10",
        user_turn_3_creatures_blocked="10",
        user_turn_3_creatures_blocking="10",
        user_turn_3_eot_user_cards_in_hand="47",
        user_turn_3_eot_user_creatures_in_play="11|10",
        user_turn_3_eot_user_non_creatures_in_play="17",
        user_turn_3_eot_oppo_life="17.0",
    )
    (g,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    r = recorded_turn(g, 3, lk)
    assert (r.lands, r.creatures, r.noncreatures, r.spells) == (
        ("Forest",),
        ("Hawk", "Bear"),
        ("Ice Aura",),
        ("Quest", "Tapper"),
    )
    assert (r.attackers, r.blocked, r.blocking) == (("Bear", "Bear", "Hawk"), ("Bear",), ("Bear",))
    assert r.end == EndState(
        user_hand=("Hero",),
        user_battlefield=("Bear", "Forest", "Forest", "Forest", "Hawk", "Ice Aura"),
        oppo_battlefield=("Swamp", "Swamp", "Swamp"),
        user_life=20,
        oppo_life=17,
        oppo_hand_count=4,
    )


def _logged(tmp_path, lk, abilities: str, **columns: str) -> list[tuple[str, list[str]]]:
    row = qualifying_row(user_turn_3_user_abilities=abilities, **columns)
    (g,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    return logged_activations(g, "user", 3, "user", lk)


def test_this_land_activation_is_attributed(lk, tmp_path):
    # Scryfall: "{T}, Sacrifice this land: ..."; 17Lands: "{oT}, Sacrifice CARDNAME: ...".
    (logged,) = _logged(tmp_path, lk, "312", user_turn_3_lands_played="80")
    assert logged[1] == ["Fetch Hole"]
    assert logged[0].startswith("{t}, sacrifice ~: search your library")


def test_typed_cycling_is_activated(lk, tmp_path):
    logged = _logged(tmp_path, lk, "313|314", user_turn_3_cards_discarded="81|82")
    assert logged == [
        ("halflingcycling {2}", ["Halfling Scout"]),
        ("basic landcycling {1}{g}", ["Land Seeker"]),
    ]


def test_nameless_card_is_a_mismatch():
    # A placeholder that reached a zone compared by name can match no recorded name.
    hidden = view(obf=(OPPO_BEAR, {"id": 30, "hidden": True, "tapped": False}))
    r = rec(view(obf=(OPPO_BEAR, card(30, "Forest"))))
    assert not end_matches(hidden, Progress(), False, r)


def test_line_without_the_logged_firing_is_pruned(lk):
    g = two_lines([firing()])
    m = match_lines(g, rec(UNTAPPED_END, triggers=(GAIN,)), lk)
    assert [line.path for line in m.lines] == [(0,)]
    assert m.unfired
    # Uncounted, as for activations: both lines match.
    m = match_lines(g, rec(UNTAPPED_END), lk)
    assert [line.path for line in m.lines] == [(0,), (1,)]
    assert not m.unfired


def test_root_fired_counts(lk):
    def graph(root_fired: list[dict]) -> dict:
        g = Graph(root_fired=root_fired)
        g.opt(0, PASS, g.end(START))
        return g.dict()

    r = rec(START, triggers=(GAIN,))
    assert [line.path for line in match_lines(graph([firing()]), r, lk).lines] == [(0,)]
    assert match_lines(graph([]), r, lk).lines == ()


def _logged_twice(tmp_path, lk, creature: str, ability: str) -> tuple[str, ...] | None:
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play=f"10|{creature}",
        user_turn_3_user_abilities=f"{ability}|{ability}",
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    return recorded_turn(game, 3, lk).triggers


def _needs_two_firings(lk, text: str, card: str) -> None:
    for fired, lines in ((1, 0), (2, 1), (3, 1)):
        g = two_lines([firing(card)] * fired)
        m = match_lines(g, rec(UNTAPPED_END, triggers=(text, text)), lk)
        assert len(m.lines) == lines, fired
        assert lines or m.unfired, fired


def test_a_text_logged_twice_needs_two_firings(lk, tmp_path):
    assert _logged_twice(tmp_path, lk, "83", "315") == (GAIN, GAIN)
    _needs_two_firings(lk, GAIN, "Pridemate")


def test_a_single_target_text_logged_twice_needs_two_firings(lk, tmp_path):
    assert _logged_twice(tmp_path, lk, "52", "318") == (DIGGER, DIGGER)
    _needs_two_firings(lk, DIGGER, "Grave Digger")


def test_a_two_target_text_logged_twice_is_required_once(lk, tmp_path):
    # Measured: the one two-target text is logged on 5.1% of its turns more often than it fired,
    # so counting it would kill real lines. The whole trigger line decides, because 17Lands may
    # log only a comma tail, and a tail can lack the word "target".
    assert _logged_twice(tmp_path, lk, "87", "319") == (RIGGER,)
    assert _logged_twice(tmp_path, lk, "87", "320") == (RIGGER_TAIL,)
    g = two_lines([firing("Rigger")])
    for text in (RIGGER, RIGGER_TAIL):
        m = match_lines(g, rec(UNTAPPED_END, triggers=(text,)), lk)
        assert [line.path for line in m.lines] == [(0,)], text


DIGGER = normalise(
    "When CARDNAME enters, return target creature card from your graveyard to your hand.",
    "Grave Digger",
)
RIGGER = normalise(
    "When CARDNAME enters, attach target Equipment you control to up to one target creature you "
    "control, then draw a card.",
    "Rigger",
)
RIGGER_TAIL = "then draw a card."


DRAW = normalise("Draw a card.", "Owl")


def _turn_triggers(tmp_path, lk, **columns: str) -> tuple[str, ...] | None:
    # The Owl is on the battlefield, and the logged "Draw a card." is its trigger's tail.
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play="10|85", user_turn_3_user_abilities="316", **columns
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    return recorded_turn(game, 3, lk).triggers


def test_a_cast_spells_own_text_is_no_trigger_evidence(lk, tmp_path):
    # Ruling R10: the cantrip's "Draw a card." doesn't say the Owl entered; Quest is the face cast.
    for cantrip in ("63", "18"):
        assert _turn_triggers(tmp_path, lk, user_turn_3_user_instants_sorceries_cast=cantrip) == ()


def test_a_logged_text_with_no_such_spell_cast_is_the_trigger(lk, tmp_path):
    assert _turn_triggers(tmp_path, lk) == (DRAW,)
    # Hero is Quest's card but not its face: Hero's own text is "Lifelink".
    assert _turn_triggers(tmp_path, lk, user_turn_3_creatures_cast="47") == (DRAW,)


def test_a_cast_creatures_own_trigger_still_counts(lk, tmp_path):
    assert _turn_triggers(tmp_path, lk, user_turn_3_creatures_cast="85") == (DRAW,)


def test_one_firing_of_a_two_trigger_card_satisfies_either_text(lk):
    # Review Focus 2: a firing names its card, not which of its triggers fired.
    g = two_lines([firing("Twin Lynx")])
    for logged in (LYNX_ENTERS, LYNX_ATTACKS):
        m = match_lines(g, rec(UNTAPPED_END, triggers=(logged,)), lk)
        assert [line.path for line in m.lines] == [(0,)], logged
    # Both texts logged, one firing: lenient by design, it can only fail to kill a wrong line.
    both = rec(UNTAPPED_END, triggers=(LYNX_ATTACKS, LYNX_ENTERS))
    assert [line.path for line in match_lines(g, both, lk).lines] == [(0,)]


def test_a_firing_whose_trigger_contains_the_logged_text_does_not_satisfy_it(lk):
    # Review Focus 2: Rage Bear's only trigger is "whenever ~ attacks, ~ gets +1/+1 until end of
    # turn."; the logged text sits inside it and inside none of its comma tails.
    inside = normalise("Whenever CARDNAME attacks", "Rage Bear")
    m = match_lines(two_lines([firing("Rage Bear")]), rec(UNTAPPED_END, triggers=(inside,)), lk)
    assert m.lines == ()
    assert m.unfired


def test_the_other_players_firing_satisfies_only_other_triggers(lk):
    theirs = two_lines([firing(player="opponent")])
    mine = two_lines([firing()])
    expert_logged = rec(UNTAPPED_END, triggers=(GAIN,))
    other_logged = rec(UNTAPPED_END, triggers=(), other_triggers=(GAIN,))
    assert match_lines(theirs, expert_logged, lk).lines == ()
    assert [line.path for line in match_lines(theirs, other_logged, lk).lines] == [(0,)]
    assert match_lines(mine, other_logged, lk).lines == ()


def test_on_the_opponents_turn_its_firings_are_the_active_players(lk):
    r = rec(UNTAPPED_END, triggers=(GAIN,), other_triggers=(LYNX_ENTERS,))
    right = [firing(player="opponent"), firing("Twin Lynx")]
    p = fired_progress(right, "opponent", Progress(), r, lk)
    assert (p.trigs, p.other_trigs) == ((GAIN,), (LYNX_ENTERS,))
    # A firing satisfies only its own player's logged texts.
    wrong = [firing(), firing("Twin Lynx", "opponent")]
    p = fired_progress(wrong, "opponent", Progress(), r, lk)
    assert (p.trigs, p.other_trigs) == ((), ())


GAIN_1 = normalise("You gain 1 life.", "Late Saga")


def test_a_sagas_chapters_are_triggers(lk):
    # CR 714.2b: each chapter is kept as its whole line and as its effect.
    activated, triggered = card_abilities("Late Saga", lk)
    assert activated == set()
    assert {"i — you gain 1 life.", GAIN_1} <= triggered
    assert {
        "iii, iv — return target creature card from your graveyard to your hand.",
        "return target creature card from your graveyard to your hand.",
    } <= triggered
    # An ability word before a static ability is still no trigger, and before "whenever" is one.
    assert card_abilities("Threshold Bird", lk)[1] == set()
    assert _TRIGGER.match(normalise("Landfall — Whenever a land you control enters, scry 1.", "x"))


def test_a_sagas_chapter_firing_satisfies_its_logged_effect(lk, tmp_path):
    # The Saga is cast, its chapter I logged, and Life Imp in hand has that effect as a tail.
    row = qualifying_row(
        user_turn_3_non_creatures_cast="61",
        user_turn_3_eot_user_non_creatures_in_play="61",
        user_turn_3_eot_user_cards_in_hand="86",
        user_turn_3_user_abilities="317",
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    assert recorded_turn(game, 3, lk).triggers == (GAIN_1,)
    m = match_lines(two_lines([firing("Late Saga")]), rec(UNTAPPED_END, triggers=(GAIN_1,)), lk)
    assert [line.path for line in m.lines] == [(0,)]


def test_end_failure_names_the_first_failing_field():
    r = rec(START, other_spells=("Bounce",))
    assert end_failure(view(olife=19), Progress(), False, r) == "other_spells"
    assert end_failure(START, Progress((0, 0, 0, 0, 1)), False, r) is None
    drained = {**START, "opponent": {**START["opponent"], "life": 19}}
    assert end_failure(drained, Progress((0, 0, 0, 0, 1)), False, r) == "oppo_life"
    attacking = rec(START, attackers=("Hawk",))
    assert end_failure(START, Progress(), False, attacking) == "attackers"
    assert end_failure(START, Progress(), True, attacking) is None


def test_pruned_field_names_the_list_only_when_the_record_does():
    r = rec(START, creatures=("Bear",), other_spells=("Bounce",))
    assert pruned_field(cast(2, "Bear"), "expert", "expert", r) == "creatures"
    assert pruned_field(cast(7, "Bounce"), "expert", "opponent", r) == "other_spells"
    # A face in no list could be a creature or a spell, so no field is claimed.
    assert pruned_field(cast(9, "Hawk"), "expert", "expert", r) == "-"


# --- timing: play_slots and path_plays ---

END = view()
OWL_ENTERS = normalise("When CARDNAME enters, draw a card.", "Owl")
PUMP = normalise("CARDNAME gets +1/+1 until end of turn.", "Pump Bear")
OWL_LOG, GAIN_LOG = ("Owl", OWL_ENTERS), ("Pridemate", GAIN)
OWL = cast(2, "Owl")


def S(label, fired=(), phase="MAIN1", kind="priority", state=START):
    """One edge of a chain: its label and firings, then the node it leads to."""
    return label, fired, phase, kind, state


def chain(g: Graph, steps, at=0, end=END) -> int:
    """Appends the edges from node `at`; the last leads to an end on `end`, or to a plain node
    if `end` is None (so the chain can be continued)."""
    for i, (label, fired, phase, kind, state) in enumerate(steps):
        last = i == len(steps) - 1
        child = g.end(end) if last and end is not None else g.node(kind, phase, state)
        at = g.opt(at, label, child, fired)
    return at


def owl_rec(log=(OWL_LOG, GAIN_LOG), triggers=(GAIN, OWL_ENTERS)) -> Recorded:
    return rec(END, creatures=("Owl",), triggers=tuple(sorted(triggers)), log=log)


def test_shared_text_is_skipped(lk, tmp_path):
    # Owl's enters trigger and Twin Lynx's attack trigger both end in "draw a card.".
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play="10|85|84", user_turn_3_user_abilities="316"
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    r = recorded_turn(game, 3, lk)
    assert r.triggers == (DRAW,)
    assert r.log == ()


def test_recorded_log_keeps_order(lk, tmp_path):
    # Pridemate's trigger, Pump Bear's pump, Pridemate's trigger again.
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play="83|21", user_turn_3_user_abilities="315|310|315"
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    r = recorded_turn(game, 3, lk)
    assert r.log == (("Pridemate", GAIN), ("Pump Bear", PUMP), ("Pridemate", GAIN))


LEGEND = "Legendary Creature — Human"


@pytest.mark.parametrize(
    ("face", "type_line", "short"),
    [
        ("Tstbo, Luckwearer", LEGEND, ("Tstbo",)),
        ("Tstgol the Abandoned", LEGEND, ("Tstgol",)),
        ("Tstbolg of the North", LEGEND, ("Tstbolg",)),
        ("Tstdul, the Elvenking", LEGEND, ("Tstdul",)),
        # The first word as well as the longer prefix.
        ("Tstdain Ironfoot", LEGEND, ("Tstdain",)),
        ("Tstbo Baggins, Burglar", LEGEND, ("Tstbo Baggins", "Tstbo")),
        ("Tstbo", LEGEND, ()),
        ("The Tstring", LEGEND, ()),
        ("Tstthror's Map", "Legendary Artifact", ()),
        ("Of Tstmen", LEGEND, ()),
        ("Whenever Tstmen", LEGEND, ()),
        # Only a legendary shortens its own name.
        ("Tstbo, Luckwearer", "Creature — Human", ()),
        ("Tstdain Ironfoot", "Creature — Human", ()),
    ],
)
def test_short_names(face, type_line, short):
    assert short_names(face, type_line) == short


def test_legendary_short_name_is_self(lk, tmp_path):
    row = qualifying_row(
        user_turn_3_eot_user_creatures_in_play="10|95", user_turn_3_user_abilities="321"
    )
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    assert recorded_turn(game, 3, lk).triggers == (
        "whenever ~ deals combat damage to a player, draw a card, then discard a card.",
    )


def test_full_name_before_short():
    # "Tstbo" is no short name of "Tstng, Tstbo's Blade", so it stays; "Tstng" is, and the
    # full name goes first so its "Tstbo's" is not read as the possessive of another card.
    name = "Tstng, Tstbo's Blade"
    short = short_names(name, LEGEND)
    assert short == ("Tstng",)
    assert (
        normalise(f"{name} hits Tstbo, and Tstng hits.", name, short) == "~ hits tstbo, and ~ hits."
    )


def test_short_name_is_case_sensitive():
    text = "Lord gets +1/+1 while the lord attacks."
    assert normalise(text, "Tstlord", ("Lord",)) == "~ gets +1/+1 while the lord attacks."


def test_possessive_short_name():
    assert normalise("Tstbo's power", "Tstbo, Luckwearer", ("Tstbo",)) == "~'s power"


def test_adventure_face_gets_no_short_name(lk):
    o = lk.oracle.get("Tstkin, Warden")
    assert card_short_names(o, "Tstkin, Warden") == ("Tstkin",)
    assert card_short_names(o, "Errand of Tstkin") == ()
    assert card_short_names(None, "Tstkin, Warden") == ()


# Prepare. A prepared creature's spell copy is cast under the creature's id with the spell's name
# as its face; 17Lands lists that cast in the instants-and-sorceries list under the spell's own
# card ID (one per creature), which names the spell, not the creature.
PREPPER = card(7, "Tst Prepper", power=2, prepared=True)
SPENT = card(7, "Tst Prepper", power=2)
PREPPED = view(bf=(FOREST, FOREST2, HAWK, PREPPER))
SPENT_END = view(bf=(FOREST, FOREST2, HAWK, SPENT))


def _copy_record(tmp_path, lk, end: dict, **cols: str) -> Recorded:
    quiet = {"user_turn_3_lands_played": "", "user_turn_3_creatures_cast": "",
             "user_turn_3_creatures_attacked": ""}  # fmt: skip
    row = qualifying_row(**quiet | cols)
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    return replace(recorded_turn(game, 3, lk), end=end_state(end))


def test_copy_cast_matches_its_spell_face(lk, tmp_path):
    g = Graph(PREPPED)
    g.opt(0, PASS, g.end(PREPPED))
    g.opt(g.opt(0, cast(7, "Tst Suture"), g.node(state=PREPPED)), PASS, g.end(SPENT_END))
    r = _copy_record(tmp_path, lk, SPENT_END, user_turn_3_user_instants_sorceries_cast="97")
    assert [line.path for line in match_lines(g.dict(), r, lk).lines] == [(1, 0)]


def test_copy_cast_is_not_the_creature(lk, tmp_path):
    # The creature's own cast is the only record: a line that also casts the copy goes beyond it.
    start = view(hand=[card(7, "Tst Prepper", power=2)])
    g = Graph(start)
    cast_it = g.opt(0, cast(7, "Tst Prepper"), g.node(state=PREPPED))
    g.opt(cast_it, PASS, g.end(PREPPED))
    g.opt(g.opt(cast_it, cast(7, "Tst Suture"), g.node(state=PREPPED)), PASS, g.end(SPENT_END))
    r = _copy_record(tmp_path, lk, PREPPED, user_turn_3_creatures_cast="96")
    assert [line.path for line in match_lines(g.dict(), r, lk).lines] == [(0, 0)]


def test_shared_spell_names_the_right_creature(lk, tmp_path):
    # Two creatures' spells are both "Tst Suture", so the name can't tell them apart; the recorded
    # creature on the end board does.
    other = card(8, "Tst Other", power=2, prepared=True)
    g = Graph(view(bf=(FOREST, FOREST2, HAWK, other)))
    spent = view(bf=(FOREST, FOREST2, HAWK, card(8, "Tst Other", power=2)))
    g.opt(g.opt(0, cast(8, "Tst Suture"), g.node()), PASS, g.end(spent))
    cols = {"user_turn_3_user_instants_sorceries_cast": "97"}
    assert match_lines(g.dict(), _copy_record(tmp_path, lk, SPENT_END, **cols), lk).lines == ()
    assert match_lines(g.dict(), _copy_record(tmp_path, lk, spent, **cols), lk).lines != ()


def test_same_name_creatures_are_one_play(lk, tmp_path):
    twin = card(8, "Tst Prepper", power=2, prepared=True)
    both = view(bf=(FOREST, FOREST2, HAWK, PREPPER, twin))
    g = Graph(both)
    ends = [
        view(bf=(FOREST, FOREST2, HAWK, SPENT, twin)),
        view(bf=(FOREST, FOREST2, HAWK, PREPPER, {**SPENT, "id": 8})),
    ]
    for caster, end in zip((7, 8), ends, strict=True):
        g.opt(g.opt(0, cast(caster, "Tst Suture"), g.node(state=both)), PASS, g.end(end))
    cols = {"user_turn_3_user_instants_sorceries_cast": "97"}
    r = _copy_record(tmp_path, lk, ends[0], **cols)
    assert len(match_lines(g.dict(), r, lk).lines) == 1 and r.rejected is None


# Tst Empower's token dies to its own -1 the turn it is made, so no end-of-turn list names it.
EMPOWER = {"user_turn_3_user_instants_sorceries_cast": "102"}


def test_a_dead_tokens_ability_is_attributed_through_the_card_that_made_it(lk, tmp_path):
    assert _logged(tmp_path, lk, "323", **EMPOWER) == [("surveil 1.", ["Tst Walker"])]
    # Without the empowering card the text has no owner, as it had before.
    assert _logged(tmp_path, lk, "323") == []


def test_a_card_without_token_parts_adds_no_names(lk, tmp_path):
    row = qualifying_row(user_turn_3_user_instants_sorceries_cast="63")
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    assert "Tst Walker" not in _player_names(game, "user", 3, "user", lk)


def _both(tmp_path, lk, abilities: str, **columns: str):
    row = qualifying_row(user_turn_3_user_abilities=abilities, **EMPOWER, **columns)
    (game,) = iter_games(write_replay(tmp_path / "g.csv.gz", [row]))
    return recorded_turn(game, 3, lk)


def test_a_plain_triggers_tail_is_no_ambiguity(lk, tmp_path):
    # Ruling R8: the walker's "Surveil 1." is its own activation; the enters-trigger logs its
    # whole text, so a logged tail is not evidence of it.
    r = _both(tmp_path, lk, "323", user_turn_3_creatures_cast="103")
    assert (r.rejected, r.activations, r.triggers) == (None, ("surveil 1.",), ())


def test_an_intervening_if_triggers_tail_is_no_ambiguity(lk, tmp_path):
    r = _both(tmp_path, lk, "316", user_turn_3_creatures_cast="104")
    assert (r.rejected, r.activations) == (None, ("draw a card.",))


def test_a_reflexive_tail_and_a_chapter_still_make_an_activation_ambiguous(lk, tmp_path):
    # 17Lands logs these sub-abilities as the tail alone, so the tail may be the trigger.
    assert _both(tmp_path, lk, "325", user_turn_3_creatures_cast="105").rejected
    assert _both(tmp_path, lk, "317", user_turn_3_non_creatures_cast="61").rejected


def test_a_dying_walker_and_a_surveil_trigger_both_classify(lk, tmp_path):
    r = _both(tmp_path, lk, "323|324", user_turn_3_creatures_cast="103")
    assert (r.rejected, r.activations, r.triggers) == (
        None,
        ("surveil 1.",),
        ("when ~ enters, surveil 1.",),
    )


def test_modal_may_and_intervening_if_lines_keep_no_tails(lk):
    # Measured (pipeline-notes, plan 6 Task 13): 17Lands logged none of their tails.
    assert card_abilities("Tst Chooser", lk)[1] == {"whenever ~ attacks, choose one —"}
    assert card_abilities("Tst Maybe", lk)[1] == {"when ~ enters, you may surveil 1."}
    (sculptor,) = card_abilities("Tst Sculptor", lk)[1]
    assert sculptor.startswith("whenever you activate a loyalty ability, if ")
    assert card_abilities("Tst Seer", lk)[1] == {"when ~ enters, surveil 1.", "surveil 1."}


def test_a_non_modal_choose_keeps_its_tails(lk):
    # Only a mode list ("choose one —") was measured tail-free; "choose a color" is a plain line.
    assert card_abilities("Tst Painter", lk)[1] == {
        "when ~ enters, choose a color.",
        "choose a color.",
    }
