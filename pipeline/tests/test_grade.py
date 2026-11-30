import pytest
from wtp import grade as grade_mod
from wtp.grade import Grade, alike_groups, alike_key, grade_puzzle, with_grade
from wtp.oracle import OracleCard, OracleDb

CONTESTED = "an attack into blockers that could kill or trade"
RACING = "attack or hold back to block"
SPELLS = "2 different spells to cast"


def _oracle() -> OracleDb:
    def card(name, type_line="Creature — Bear", cost="{1}{G}", text="", keywords=()):
        return OracleCard(
            name,
            cost,
            type_line,
            text,
            tuple(keywords),
            "normal",
            (name,),
            face_texts=(text,),
            face_mana_costs=(cost,),
        )

    def dwarf(name, **kw):
        return card(name, "Creature — Dwarf", "{1}{R}", **kw)

    return OracleDb(
        [
            card("Bear"),
            card("Shock", "Instant", "{R}", "Shock deals 2 damage to any target."),
            card("Mountain", "Basic Land — Mountain", ""),
            card("Forest", "Basic Land — Forest", ""),
            card("Ogre", "Creature — Ogre", "{3}{R}"),
            card("Rat", "Creature — Rat", "{B}"),
            card("Wall", "Creature — Wall", "{1}", "Wall can't block."),
            dwarf("Dwarf A", text="Dwarf A is a Dwarf."),
            dwarf("Dwarf B", text="Dwarf B is a Dwarf."),
            dwarf("Dwarf C", text="Dwarf C is a Dwarf."),
            card("Elf B", "Creature — Elf", "{1}{R}", "Elf B is a Dwarf."),
            dwarf("Flier B", keywords=("Flying",), text="Flier B is a Dwarf."),
            card("Costly B", "Creature — Dwarf", "{3}{R}", "Costly B is a Dwarf."),
            card("Green B", "Creature — Dwarf", "{1}{G}", "Green B is a Dwarf."),
            card("Aura", "Enchantment — Aura", "{R}", "Enchant creature"),
            card("Ghost", "Creature — Spirit", "{1}{U}", "Ghost can't be blocked."),
            card(
                "Sneak",
                "Creature — Rogue",
                "{1}{U}",
                "As long as you control an artifact, Sneak can't be blocked.",
            ),
            card("Turtle", "Creature — Turtle", "{1}", "Defender", ("Defender",)),
            card("Pacifist", "Creature — Cat", "{1}", "Pacifist can't attack."),
        ]
    )


def _card(id, name, **extra):
    return {
        "id": id,
        "name": name,
        "tapped": False,
        "sick": False,
        "counters": {},
        "damage": 0,
        "token": False,
        "keywords": [],
        **extra,
    }


def _creature(id, name, power, toughness, **extra):
    return _card(id, name, power=power, toughness=toughness, **extra)


def _view(hand=(), mine=(), theirs=(), opp_zones=None, my_zones=None):
    side = {
        "life": 20,
        "lands_played": 0,
        "pool": [],
        "command": [],
        "exile": [],
        "graveyard": [],
        "library": [],
        "hand": [],
        "battlefield": [],
    }
    return {
        "turn": 3,
        "phase": "MAIN1",
        "active": "expert",
        "stack": [],
        "combat": [],
        "expert": {**side, "hand": list(hand), "battlefield": list(mine), **(my_zones or {})},
        "opponent": {**side, "battlefield": list(theirs), **(opp_zones or {})},
    }


def _node(id, kind, options, view=None, phase="MAIN1"):
    """OPTIONS are (label, child) pairs, indexed by position; no options makes an end."""
    return {
        "id": id,
        "kind": kind if options else "end",
        "phase": phase,
        "state": view or _view(),
        "options": [
            {"index": i, "label": lb, "child": c, "fired": []} for i, (lb, c) in enumerate(options)
        ],
    }


def _puzzle(nodes, expert_path=()):
    return {
        "format": 1,
        "id": "TST-001",
        "root": nodes[0]["id"],
        "expert_path": list(expert_path),
        "uncompared": [],
        "held_up": [],
        "held_detail": "determined",
        "held_unpriced": [],
        "cards": {},
        "nodes": nodes,
    }


def _cast(card, face):
    return {"action": "cast", "card": card, "face": face}


PASS = {"action": "pass"}
TARGET = lambda *t: {"action": "target", "targets": list(t)}  # noqa: E731
ATTACK = lambda *a: {"attackers": list(a)}  # noqa: E731


def _end(id, view=None):
    return _node(id, "end", [], view)


def _attack_graph(attacker, theirs):
    """Root: an attack choice for card 20, then ends."""
    view = _view(mine=[attacker], theirs=theirs)
    return _puzzle(
        [_node(0, "attackers", [(ATTACK(), 1), (ATTACK(20), 2)], view), _end(1), _end(2)]
    )


def _bear(**kw):
    return _creature(20, "Bear", "2", "2", **kw)


def _grade(puzzle):
    return grade_puzzle(puzzle, _oracle())


def test_one_spell_and_a_land_choice_is_two_plans():
    view = _view(hand=[_card(10, "Mountain"), _card(11, "Forest"), _card(12, "Bear")])
    land = lambda i: {"action": "play_land", "card": i}  # noqa: E731
    after = [_cast(12, "Bear"), PASS]
    nodes = [
        _node(0, "priority", [(land(10), 1), (land(11), 2)], view),
        _node(1, "priority", [(after[0], 3), (after[1], 4)], view),
        _node(2, "priority", [(after[0], 3), (after[1], 4)], view),
        _end(3),
        _end(4),
    ]
    assert _grade(_puzzle(nodes)) == Grade(1, ("2 plans",), 2)


def _two_spells(attack=False, targets=("opponent",), theirs=(), reverse=False):
    """Bear, Shock (targets as given) or pass; then, when ATTACK, an attack with the 2/2 Bear."""
    view = _view(
        hand=[_card(12, "Bear"), _card(13, "Shock")],
        mine=[_bear()] if attack else [],
        theirs=theirs,
    )
    done = 9 if attack else 10
    nodes = [
        _node(
            0, "priority", [(_cast(12, "Bear"), done), (_cast(13, "Shock"), 1), (PASS, done)], view
        ),
        _node(1, "targets", [(TARGET(t), done) for t in targets], view),
        _end(10),
        _end(11),
    ]
    if attack:
        nodes.append(_node(9, "attackers", [(ATTACK(), 10), (ATTACK(20), 11)], view))
    if reverse:
        for n in nodes:
            n["options"].reverse()
    return _puzzle(nodes)


def test_two_spells_alone_are_still_one():
    g = _grade(_two_spells())
    assert (g.plans, g.grade) == (3, 1)


def test_two_spells_and_a_contested_attack():
    g = _grade(_two_spells(attack=True, theirs=[_creature(30, "Ogre", "3", "3")]))
    assert (g.plans, g.grade) == (6, 5)
    assert SPELLS in g.why and CONTESTED in g.why


def test_one_removal_two_targets_is_not_dropped():
    view = _view(
        hand=[_card(13, "Shock")],
        theirs=[_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")],
    )
    nodes = [
        _node(0, "priority", [(_cast(13, "Shock"), 1), (PASS, 4)], view),
        _node(1, "targets", [(TARGET(30), 4), (TARGET(31), 4)], view),
        _end(4),
    ]
    g = _grade(_puzzle(nodes))
    assert g.plans == 3 and g.grade >= 2


def test_repeated_activation_is_its_own_plan():
    view = _view(mine=[_bear()])
    pump = {"action": "activate", "card": 20, "ability": "{R}: +1/+0"}
    nodes = [
        _node(0, "priority", [(pump, 1), (PASS, 3)], view),
        _node(1, "priority", [(pump, 3), (PASS, 3)], view),
        _end(3),
    ]
    assert _grade(_puzzle(nodes)).plans == 3


def test_free_attack_adds_no_plan():
    view = _view(hand=[_card(12, "Bear")], mine=[_bear()])
    nodes = [
        _node(0, "priority", [(_cast(12, "Bear"), 1), (PASS, 1)], view),
        _node(1, "attackers", [(ATTACK(), 2), (ATTACK(20), 3)], view),
        _end(2),
        _end(3),
    ]
    plain = [_node(0, "priority", [(_cast(12, "Bear"), 1), (PASS, 1)], view), _end(1)]
    assert _grade(_puzzle(nodes)).plans == _grade(_puzzle(plain)).plans == 2


def test_racing_attack_counts():
    theirs = [_creature(30, "Ogre", "3", "3", tapped=True)]
    g = _grade(_attack_graph(_bear(), theirs))
    assert RACING in g.why and g.plans == 2
    g = _grade(_attack_graph(_bear(keywords=["vigilance"]), theirs))
    assert g.plans == 1 and RACING not in g.why


@pytest.mark.parametrize(
    "blocker, contested",
    [
        (_creature(30, "Rat", "1", "1"), False),
        (_creature(30, "Rat", "1", "1", keywords=["deathtouch"]), True),
        (_creature(30, "Ogre", "3", "3"), True),
    ],
)
def test_safe_attack_is_not_contested(blocker, contested):
    g = _grade(_attack_graph(_creature(20, "Bear", "3", "3"), [blocker]))
    assert (CONTESTED in g.why) is contested
    assert (RACING in g.why) is (not contested)


@pytest.mark.parametrize("keyword, contested", [("", False), ("reach", True), ("flying", True)])
def test_flyer_is_contested_only_by_flying_or_reach(keyword, contested):
    blocker = _creature(30, "Ogre", "3", "3", keywords=[keyword] if keyword else [])
    g = _grade(_attack_graph(_bear(keywords=["flying"]), [blocker]))
    assert (CONTESTED in g.why) is contested


def test_menace_needs_two_blockers():
    ogre, other = _creature(30, "Ogre", "3", "3"), _creature(31, "Ogre", "3", "3")
    wall = _creature(31, "Wall", "3", "3")
    for theirs, contested in (([ogre], False), ([ogre, other], True), ([ogre, wall], False)):
        g = _grade(_attack_graph(_bear(keywords=["menace"]), theirs))
        assert (CONTESTED in g.why) is contested, theirs


def test_one_spell_with_a_target_choice_is_not_dropped():
    view = _view(
        hand=[_card(13, "Shock")],
        mine=[_bear()],
        theirs=[_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")],
    )
    nodes = [
        _node(0, "priority", [(_cast(13, "Shock"), 1), (PASS, 2)], view),
        _node(1, "targets", [(TARGET(30), 2), (TARGET(31), 2)], view),
        _node(2, "attackers", [(ATTACK(), 3), (ATTACK(20), 4)], view),
        _end(3),
        _end(4),
    ]
    assert _grade(_puzzle(nodes)).grade >= 2


def test_choices_over_sampled_cards_add_no_plan():
    hand = [_card(40, "Bear", sampled=True), _card(41, "Shock", sampled=True)]
    discard = {"cards": [40]}, {"cards": [41]}
    nodes = [_node(0, "discard", [(discard[0], 1), (discard[1], 1)], _view(hand=hand)), _end(1)]
    g = _grade(_puzzle(nodes))
    assert g.plans == _grade(_puzzle([_end(0)])).plans == 1 and g.grade == 1


def _alike_node(second="Dwarf B", extra=(), **second_fields):
    """Targets node naming Dwarf A (30) and SECOND (31, with fields changed or placed elsewhere)."""
    where = second_fields.pop("where", ("opponent", "battlefield"))
    first = _creature(30, "Dwarf A", "2", "2")
    other = _creature(31, second, "2", "2", **second_fields)
    view = _view(theirs=[first, *extra])
    side, zone = where
    view[side][zone] = [*view[side][zone], other]
    return _node(0, "targets", [(TARGET(30), 1), (TARGET(31), 1)], view)


def test_alike_groups_cards_differing_only_in_name():
    assert alike_groups(_alike_node(), _oracle()) == [[0, 1]]
    assert alike_key(_alike_node()["state"], 30, _oracle()) is not None


@pytest.mark.parametrize(
    "case",
    [
        dict(second="Dwarf B Token", token=True),
        dict(tapped=True),
        dict(counters={"P1P1": 1}),
        dict(second="Elf B"),
        dict(second="Flier B"),
        dict(extra=[_card(60, "Aura", attached_to=30)]),
        dict(second="Costly B"),
        dict(second="Green B"),
        dict(where=("expert", "battlefield")),
        dict(where=("opponent", "graveyard")),
        dict(damage=1),
        dict(sick=True),
        dict(keywords=["flying"]),
    ],
    ids=[
        "token",
        "tapped",
        "counters",
        "type",
        "keyword",
        "aura",
        "cost",
        "colour",
        "side",
        "zone",
        "damage",
        "sick",
        "granted",
    ],
)
def test_alike_requires_every_field(case):
    second = case.get("second", "Dwarf B")
    node = _alike_node(second, **{k: v for k, v in case.items() if k != "second"})
    # A token has no oracle entry here unless it names one; "Dwarf B Token" resolves to Dwarf B.
    assert alike_groups(node, _oracle()) == []


def test_unknown_hidden_and_sampled_cards_are_alike_only_to_themselves():
    for odd in (
        {"id": 31, "hidden": True},
        _creature(31, "Dwarf B", "2", "2", sampled=True),
        _creature(31, "Mystery", "2", "2"),
    ):
        node = _alike_node()
        node["state"]["opponent"]["battlefield"][1] = odd
        assert alike_groups(node, _oracle()) == []
        assert alike_key(node["state"], 31, _oracle()) is None


def test_priority_and_attackers_have_no_groups():
    node = _alike_node()
    for kind in ("priority", "attackers", "payment"):
        assert alike_groups({**node, "kind": kind}, _oracle()) == []


def test_why_and_groups_are_stable():
    theirs = [_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")]
    forward = _grade(_two_spells(attack=True, targets=(30, 31), theirs=theirs))
    backward = _grade(_two_spells(attack=True, targets=(30, 31), theirs=theirs, reverse=True))
    assert forward == backward
    assert forward.why[1:] == (SPELLS, CONTESTED, "a choice of target or card")
    view = _view(
        theirs=[_creature(i, f"Dwarf {n}", "2", "2") for i, n in ((30, "A"), (31, "B"), (32, "C"))]
    )
    node = _node(0, "targets", [(TARGET(32), 1), (TARGET(30), 1), (TARGET(31), 1)], view)
    assert alike_groups(node, _oracle()) == [[0, 1, 2]]


def test_with_grade_places_the_fields_after_held_unpriced():
    p = _puzzle([_end(0)])
    done = with_grade(p, Grade(2, ("3 plans",), 3))
    keys = list(done)
    assert keys[keys.index("held_unpriced") + 1 : keys.index("held_unpriced") + 3] == [
        "grade",
        "grade_why",
    ]
    assert with_grade(done, Grade(4, ("x",), 1))["grade"] == 4
    assert list(with_grade(done, Grade(4, ("x",), 1))) == keys


def _attack_after_cast(attacker, theirs):
    view = _view(hand=[_card(12, "Bear")], mine=[attacker], theirs=theirs)
    return _puzzle(
        [
            _node(0, "priority", [(_cast(12, "Bear"), 1), (PASS, 1)], view),
            _node(1, "attackers", [(ATTACK(), 2), (ATTACK(20), 3)], view),
            _end(2),
            _end(3),
        ]
    )


def test_cleanup_discard_adds_no_plan():
    hand = [_card(12, "Bear"), _card(13, "Shock")]
    options = [({"cards": [12]}, 1), ({"cards": [13]}, 1)]
    cleanup = _puzzle([_node(0, "discard", options, _view(hand=hand), phase="CLEANUP"), _end(1)])
    none = _puzzle([_end(0)])
    assert _grade(cleanup) == _grade(none)
    main2 = _puzzle([_node(0, "discard", options, _view(hand=hand), phase="MAIN2"), _end(1)])
    assert _grade(main2).plans == 2 and "a choice of target or card" in _grade(main2).why
    old = _node(0, "discard", options, _view(hand=hand))
    del old["phase"]
    assert "a choice of target or card" in _grade(_puzzle([old, _end(1)])).why


def test_lands_are_not_creatures():
    land = _creature(30, "Mountain", "0", "0", tapped=False)
    treasure = _creature(30, "Treasure Token", "0", "0", token=True)
    for theirs in ([land], [treasure]):
        assert _grade(_attack_graph(_bear(), theirs)).plans == 1
    token = _creature(30, "Soldier Token", "1", "1", token=True)
    assert _grade(_attack_graph(_bear(), [token])).plans == 2


@pytest.mark.parametrize("name, kw", [("Turtle", ["defender"]), ("Pacifist", [])])
def test_defender_does_not_make_racing(name, kw):
    theirs = [_creature(30, name, "0", "4", tapped=True, keywords=kw)]
    assert _grade(_attack_graph(_bear(), theirs)).plans == 1


def test_unblockable_attacker_is_not_contested():
    ogre = [_creature(30, "Ogre", "3", "3")]
    g = _grade(_attack_graph(_creature(20, "Ghost", "2", "2"), ogre))
    assert CONTESTED not in g.why and RACING in g.why
    g = _grade(_attack_graph(_creature(20, "Sneak", "2", "2"), ogre))
    assert CONTESTED in g.why


def test_attack_weights():
    ogre = [_creature(30, "Ogre", "3", "3")]
    assert _grade(_attack_after_cast(_bear(), ogre)).grade == 4
    assert (
        _grade(_attack_after_cast(_bear(), [_creature(30, "Ogre", "3", "3", tapped=True)])).grade
        == 3
    )


# Amendment 2 (A5): one efficient play and no contested attack is a 1.
ONE_PLAY = "one play uses all the mana"
_TAP = {"mana": ["{T}: Add {R}."]}


def _land(id, **kw):
    return _card(id, "Mountain", **kw)


def _stop(id, mine=(), hand=(), held=(), pool=(), lands_played=0):
    """An end node with its state and priced `held` (None leaves it unpriced)."""
    view = _view(hand=hand, mine=mine, my_zones={"pool": list(pool), "lands_played": lands_played})
    node = _end(id, view)
    if held is not None:
        node["held"] = list(held)
    return node


def _mana_puzzle(options, ends, hand=(), mine=()):
    root = _node(0, "priority", options, _view(hand=hand, mine=mine))
    puzzle = _puzzle([root, *ends])
    puzzle["cards"] = {"Mountain": {**_TAP, "land": True}}
    return puzzle


def _tapped(n):
    return [_land(100 + i, tapped=True) for i in range(n)]


def _untapped(n):
    return [_land(100 + i) for i in range(n)]


def _spells_puzzle(costs, lands=2, held=(), expert=0):
    """COSTS are (card name, mana spent) pairs; each leaves LANDS minus that many lands untapped.
    The expert casts the EXPERT-th."""
    hand = [_card(10 + i, name) for i, (name, _) in enumerate(costs)]
    options = [(_cast(10 + i, name), 1 + i) for i, (name, _) in enumerate(costs)]
    ends = [
        _stop(1 + i, mine=_tapped(c) + _untapped(lands - c), held=held)
        for i, (_, c) in enumerate(costs)
    ]
    ends.append(_stop(50, mine=_untapped(lands), held=held))
    puzzle = _mana_puzzle([*options, (PASS, 50)], ends, hand=hand, mine=_untapped(lands))
    puzzle["expert_path"] = [expert]
    return puzzle


def test_one_efficient_play_is_a_one():
    puzzle = _spells_puzzle([("Bear", 2), ("Rat", 1)])
    # Rat has a target choice, which makes plans > 3 and a real choice off the efficient play.
    rat = next(n for n in puzzle["nodes"] if n["id"] == 0)["options"][1]
    rat["child"] = 60
    puzzle["nodes"].append(_node(60, "targets", [(TARGET("a"), 2), (TARGET("b"), 2)]))
    g = _grade(puzzle)
    assert g.plans == 4 and g.grade == 1 and ONE_PLAY in g.why


def test_expert_off_the_efficient_play_is_not_a_one():
    # 3 lands: only the Bear spends them all, but the expert cast a 2-drop.
    puzzle = _spells_puzzle([("Bear", 3), ("Rat", 2), ("Dwarf A", 2)], lands=3, expert=1)
    g = _grade(puzzle)
    assert g.grade > 1 and ONE_PLAY not in g.why
    puzzle["expert_path"] = [0]
    assert ONE_PLAY in _grade(puzzle).why


def test_racing_attack_still_allows_a_one():
    # A5 bars only a contested attack (an unblockable Ghost gives up a blocker: racing).
    puzzle = _spells_puzzle([("Bear", 2), ("Rat", 1), ("Dwarf A", 1)])
    view = _view(mine=[_creature(20, "Ghost", "2", "2")], theirs=[_creature(30, "Ogre", "3", "3")])
    puzzle["nodes"].append(_node(70, "attackers", [(ATTACK(), 1), (ATTACK(20), 1)], view))
    puzzle["nodes"][0]["options"][0]["child"] = 70
    puzzle["expert_path"] = [0, 1]
    g = _grade(puzzle)
    assert RACING not in g.why and g.grade == 1 and ONE_PLAY in g.why


def test_two_efficient_plays_are_not_a_one():
    g = _grade(_spells_puzzle([("Bear", 2), ("Dwarf A", 2), ("Green B", 2)]))
    assert g.grade > 1 and ONE_PLAY not in g.why


def test_least_unspent_is_efficient():
    # 5 lands, two 2-drops and a 4-drop: every line leaves 1, so the pair and the 4-drop are both
    # efficient.
    puzzle = _spells_puzzle([("Bear", 2), ("Dwarf A", 2), ("Ogre", 4)], lands=5)
    both = _stop(61, mine=_tapped(4) + _untapped(1))
    after = _node(
        60, "priority", [(_cast(11, "Dwarf A"), 61), (PASS, 1)], puzzle["nodes"][0]["state"]
    )
    puzzle["nodes"] += [after, both]
    puzzle["nodes"][0]["options"][0]["child"] = 60
    g = _grade(puzzle)
    assert g.grade > 1 and ONE_PLAY not in g.why


def _hold_on_pass(puzzle):
    next(n for n in puzzle["nodes"] if n["id"] == 50)["held"] = ["Shock"]
    return puzzle


def test_held_play_counts_as_efficient():
    # Casting the Bear spends all; passing holds a Shock. Two efficient sets, so not a one.
    puzzle = _hold_on_pass(_spells_puzzle([("Bear", 2), ("Dwarf A", 1), ("Rat", 1)]))
    g = _grade(puzzle)
    assert g.grade > 1 and ONE_PLAY not in g.why


def test_passing_with_removal_held_is_not_a_one():
    puzzle = _hold_on_pass(_spells_puzzle([("Bear", 3), ("Dwarf A", 1), ("Rat", 1)], lands=3))
    g = _grade(puzzle)
    assert g.grade > 1 and ONE_PLAY not in g.why


def test_unpriced_end_turns_a5_off():
    base = _spells_puzzle([("Bear", 2), ("Rat", 1), ("Dwarf A", 1)])
    assert ONE_PLAY in _grade(base).why
    del next(n for n in base["nodes"] if n["id"] == 50)["held"]
    assert ONE_PLAY not in _grade(base).why


def test_held_unpriced_turns_a5_off():
    base = _spells_puzzle([("Bear", 2), ("Rat", 1), ("Dwarf A", 1)])
    assert ONE_PLAY in _grade(base).why
    next(n for n in base["nodes"] if n["id"] == 50)["held_unpriced"] = ["Pump"]
    assert ONE_PLAY not in _grade(base).why


def test_contested_attack_turns_a5_off():
    puzzle = _spells_puzzle([("Bear", 2), ("Rat", 1), ("Dwarf A", 1)])
    assert ONE_PLAY in _grade(puzzle).why
    view = _view(mine=[_bear()], theirs=[_creature(30, "Ogre", "3", "3")])
    puzzle["nodes"].append(_node(70, "attackers", [(ATTACK(), 1), (ATTACK(20), 1)], view))
    puzzle["nodes"][0]["options"][0]["child"] = 70
    g = _grade(puzzle)
    assert CONTESTED in g.why and ONE_PLAY not in g.why


def test_efficient_play_with_a_target_choice_is_not_a_one():
    # Review Focus 1: one removal spell with two real targets, every end priced.
    view = _view(
        hand=[_card(13, "Shock")],
        mine=_untapped(1),
        theirs=[_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")],
    )
    nodes = [
        _node(0, "priority", [(_cast(13, "Shock"), 1), (PASS, 4)], view),
        _node(1, "targets", [(TARGET(30), 3), (TARGET(31), 3)], view),
        _stop(3, mine=_tapped(1)),
        _stop(4, mine=_untapped(1)),
    ]
    puzzle = _puzzle(nodes)
    puzzle["cards"] = {"Mountain": {**_TAP, "land": True}}
    g = _grade(puzzle)
    assert g.plans == 3 and g.grade >= 2 and ONE_PLAY not in g.why


def _unspent(mine=(), hand=(), pool=(), lands_played=0, cards=None):
    puzzle = {"cards": {"Mountain": {**_TAP, "land": True}, **(cards or {})}}
    end = _stop(1, mine=mine, hand=hand, pool=pool, lands_played=lands_played)
    return grade_mod._unspent(puzzle, end, _oracle())


def test_unplayed_land_is_unspent():
    assert _unspent(hand=[_card(10, "Mountain")]) == 1
    assert _unspent(hand=[_card(10, "Mountain")], lands_played=1) == 0
    assert _unspent(mine=[_land(10, tapped=True)], lands_played=1) == 0


def test_filters_and_treasures_are_not_unspent():
    cards = {
        "Boulder": {"mana": ["{1}, {T}: Add {R}{R}."]},
        "Treasure": {"mana": ["{T}, Sacrifice ~: Add one mana of any color."]},
    }
    mine = [_card(10, "Boulder"), _card(11, "Treasure", token=True)]
    assert _unspent(mine=mine, cards=cards) == 0
    assert _unspent(mine=[*mine, _land(12)], cards=cards) == 1


def test_mana_creatures():
    cards = {"Bear": _TAP, "Rock": _TAP}
    assert _unspent(mine=[_creature(10, "Bear", "2", "2", tapped=True)], cards=cards) == 0
    assert _unspent(mine=[_creature(10, "Bear", "2", "2", sick=True)], cards=cards) == 0
    haste = _creature(10, "Bear", "2", "2", sick=True, keywords=["haste"])
    assert _unspent(mine=[haste], cards=cards) == 1
    assert _unspent(mine=[_card(11, "Rock", sick=True)], cards=cards) == 1


def test_floating_mana_is_unspent():
    assert _unspent(pool=["R", "R"]) == 2


def _shock_puzzle(lines):
    """One Shock per line, each into its own targets node (30 or 31) and then an end."""
    view = _view(
        hand=[_card(13, "Shock"), _card(14, "Shock")],
        mine=_untapped(1),
        theirs=[_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")],
    )
    nodes = [
        _node(
            0,
            "priority",
            [(_cast(13 + i, "Shock"), 1 + i) for i in range(lines)] + [(PASS, 9)],
            view,
        )
    ]
    for i in range(lines):
        nodes.append(_node(1 + i, "targets", [(TARGET(30), 20 + i), (TARGET(31), 20 + i)], view))
        nodes.append(_end(20 + i))
    nodes.append(_end(9))
    return nodes


def test_uncompared_choice_is_not_graded():
    # The expert's counter target was a guess (uncompared position 1): no real choice of target.
    nodes = _shock_puzzle(1)
    puzzle = _puzzle(nodes, expert_path=[0, 0])
    assert _grade(puzzle).grade > 1
    puzzle["uncompared"] = [1]
    assert _grade(puzzle).grade == 1


def test_uncompared_choice_is_skipped_on_the_other_lines_too():
    puzzle = _puzzle(_shock_puzzle(2), expert_path=[0, 0])
    puzzle["uncompared"] = [1]
    assert _grade(puzzle).grade == 1


def _item_of(name, controller="opponent"):
    return {"name": name, "controller": controller, "targets": []}


def _at(*stack, hand=(), mine=()):
    """The shock puzzle's board with STACK (top first); the targets are cards 30 and 31."""
    view = _view(
        hand=hand,
        mine=mine,
        theirs=[_creature(30, "Ogre", "3", "3"), _creature(31, "Rat", "1", "1")],
    )
    return {**view, "stack": list(stack)}


def _aims(child):
    return [(TARGET(30), child), (TARGET(31), child)]


def _uncompared(puzzle, positions):
    nodes = {n["id"]: n for n in puzzle["nodes"]}
    puzzle["uncompared"] = list(positions)
    return grade_mod._uncompared_nodes(puzzle, nodes)


LAND = {"action": "play_land", "card": 10}
SHOCK_OVER_BOLT = (_item_of("Shock", "expert"), _item_of("Bolt"))


def test_a_choice_is_named_by_the_top_of_the_stack_not_the_bottom():
    # Node 3 shares node 1's bottom item (Bolt) and not its top: only the old key pairs them.
    over_bolt = _at(*SHOCK_OVER_BOLT)
    nodes = [
        _node(0, "priority", [(LAND, 1), (LAND, 2), (LAND, 3)], _at(hand=[_card(10, "Mountain")])),
        _node(1, "targets", _aims(9), over_bolt),
        _node(2, "targets", _aims(9), over_bolt),
        _node(3, "targets", _aims(9), _at(_item_of("Wall"), _item_of("Bolt"))),
        _end(9),
    ]
    puzzle = _puzzle(nodes, expert_path=[0, 0])
    assert _uncompared(puzzle, [1]) == {1, 2}
    assert _grade(puzzle).grade > 1  # node 3 is a real choice


def test_a_resolution_choice_is_named_by_the_item_that_resolved():
    # After the pass the resolving Shock is off the node's own stack; node 3 has Bolt on top.
    resolved = _at(_item_of("Bolt"))
    nodes = [
        _node(0, "priority", [(PASS, 1), (PASS, 2), (LAND, 3)], _at(*SHOCK_OVER_BOLT)),
        _node(1, "targets", _aims(9), resolved),
        _node(2, "targets", _aims(9), resolved),
        _node(3, "targets", _aims(9), resolved),
        _end(9),
    ]
    puzzle = _puzzle(nodes, expert_path=[0, 0])
    assert _uncompared(puzzle, [1]) == {1, 2}
    assert _grade(puzzle).grade > 1


def test_a_trigger_choice_is_named_by_its_source_alone():
    bard = {"player": "expert", "card": "Bard"}
    nodes = [
        _node(0, "priority", [(LAND, 1), (LAND, 2)], _at()),
        _node(1, "targets", _aims(9), _at(_item_of("Shock", "expert"))) | {"source": bard},
        _node(2, "targets", _aims(9), _at(_item_of("Wall"), _item_of("Bolt"))) | {"source": bard},
        _end(9),
    ]
    puzzle = _puzzle(nodes, expert_path=[0, 0])
    assert _uncompared(puzzle, [1]) == {1, 2}
    assert _grade(puzzle).grade == 1


def _after_pass(between):
    """Expert: pass over Shock on Bolt, BETWEEN's nodes, then a targets node (uncompared). Other
    lines: a pass straight to targets (node 4), and a land play to targets with Bolt on top (5)."""
    resolved = _at(_item_of("Bolt"))
    chain = [_node(10 + i, k, [(lb, 11 + i)], resolved) for i, (k, lb) in enumerate(between)]
    nodes = [
        _node(0, "priority", [(PASS, 10), (PASS, 4), (LAND, 5)], _at(*SHOCK_OVER_BOLT)),
        *chain,
        _node(10 + len(between), "targets", _aims(9), resolved),
        _node(4, "targets", _aims(9), resolved),
        _node(5, "targets", _aims(9), resolved),
        _end(9),
    ]
    return _puzzle(nodes, expert_path=[0] * (2 + len(between))), 10 + len(between)


def test_payment_and_treasure_costs_keep_the_pass_and_are_not_counted():
    treasure = _card(11, "Treasure Token", token=True)
    puzzle, last = _after_pass([("payment", {"mana": "R"}), ("cost", {"cards": [11]})])
    for n in puzzle["nodes"]:
        n["state"]["expert"]["battlefield"] = [treasure]
    # Shock is the key on the expert's line and on the direct pass (4); the land line (5) is Bolt's.
    assert _uncompared(puzzle, [3]) == {last, 4}
    assert _grade(puzzle).grade > 1  # node 5 is graded


def test_a_cost_that_is_not_all_treasure_clears_the_pass():
    puzzle, last = _after_pass([("cost", {"cards": [12]})])
    for n in puzzle["nodes"]:
        n["state"]["expert"]["battlefield"] = [_card(12, "Bear")]
    # Bolt is the key now: the direct pass (4) is Shock's and stays graded.
    assert _uncompared(puzzle, [2]) == {last, 5}
    assert _grade(puzzle).grade > 1


def test_a_casting_time_choice_is_named_by_its_spell():
    # The expert's Meal counter target (node 1) is uncompared. Node 2 is a Shock's target on another
    # line and node 4 a Meal's after it: with empty stacks all three are "targets", and the old key
    # ignores the Shock's and grades the Meal's.
    hand = [_card(12, "Meal"), _card(13, "Shock")]
    view = _at(hand=hand)
    nodes = [
        _node(0, "priority", [(_cast(12, "Meal"), 1), (_cast(13, "Shock"), 2)], view),
        _node(1, "targets", _aims(9), view),
        _node(2, "targets", _aims(3), view),
        _node(3, "priority", [(_cast(12, "Meal"), 4)], view),
        _node(4, "targets", [(TARGET(30), 9)], view),
        _end(9),
    ]
    puzzle = _puzzle(nodes, expert_path=[0, 0])
    assert _uncompared(puzzle, [1]) == {1, 4}
    assert _grade(puzzle).grade > 1  # the Shock's target is graded


# A cast names only the choices made inside it: the next priority action, another phase or another
# stack top ends it (compare.ts `run`). Each shape has a second targets choice on another line whose
# key is the cast's, so only a cast that wrongly lives on pairs it with the expert's uncompared one.
BILBO = _item_of("Bilbo", "expert")


def _after_cast(*between, later_phase, later_stack):
    """Expert: cast Meal (main 1), its targets (node 1), BETWEEN's nodes, then a targets node at
    LATER_PHASE (uncompared). Node 1 also leads to node 5, a second targets of the cast on the
    user's line."""
    view = _at(hand=[_card(12, "Meal"), _card(10, "Mountain")])
    last = 20
    nodes = [
        _node(0, "priority", [(_cast(12, "Meal"), 1)], view),
        _node(1, "targets", [(TARGET(30), 10 if between else last), (TARGET(31), 5)], view),
        *[
            _node(10 + i, k, [(lb, 11 + i if i + 1 < len(between) else last)], view, phase=ph)
            for i, (k, lb, ph) in enumerate(between)
        ],
        _node(last, "targets", _aims(9), _at(*later_stack, hand=[_card(12, "Meal")]), later_phase),
        _node(5, "targets", _aims(9), view),
        _end(9),
    ]
    return _puzzle(nodes, expert_path=[0] * (3 + len(between))), 2 + len(between)


@pytest.mark.parametrize(
    "between,phase,stack",
    [
        ([("attackers", ATTACK(), "COMBAT_DECLARE_ATTACKERS")], "COMBAT_DAMAGE", [BILBO]),
        ([("priority", LAND, "MAIN1")], "MAIN1", [_item_of("Landfall", "expert")]),
        ([], "END_OF_TURN", [_item_of("Delayed", "expert")]),
        ([], "MAIN1", [_item_of("Landfall", "expert")]),
    ],
    ids=["combat", "land", "end step", "stack top"],
)
def test_a_choice_after_the_cast_ends_is_named_by_its_own_item(between, phase, stack):
    puzzle, position = _after_cast(*between, later_phase=phase, later_stack=stack)
    assert _uncompared(puzzle, [position]) == {20}


def test_a_creatures_own_trigger_choice_stays_in_its_cast():
    puzzle, position = _after_cast(later_phase="MAIN1", later_stack=[_item_of("Meal", "expert")])
    assert _uncompared(puzzle, [position]) == {20, 5}


def test_a_cast_made_in_response_keeps_its_choices_under_the_item_it_answered():
    # Node 1 is the Shock's target while the opponent's Bolt is still on top: the pass line's
    # targets (node 5) are Bolt's, so only the cast's own key leaves it out.
    bolt = _item_of("Bolt")
    view = _at(bolt, hand=[_card(12, "Shock")])
    nodes = [
        _node(0, "priority", [(_cast(12, "Shock"), 1), (PASS, 5)], view),
        _node(1, "targets", _aims(9), view),
        _node(5, "targets", _aims(9), _at(bolt)),
        _end(9),
    ]
    assert _uncompared(_puzzle(nodes, expert_path=[0, 0]), [1]) == {1}


PLANESWALKER = "an attack that could go at a planeswalker"


def _jace_graph(attacker, theirs=(), at=("Bear",)):
    """Root: no attack, an attack at the player, an attack at Jace (card 30)."""
    jace = _card(30, "Jace", counters={"LOYALTY": 3})
    view = _view(mine=[attacker], theirs=[jace, *theirs])
    options = [(ATTACK(), 1), (ATTACK(20), 2), ({**ATTACK(20), "at": {"20": 30}}, 3)]
    return _puzzle([_node(0, "attackers", options, view), _end(1), _end(2), _end(3)])


def test_an_attack_at_a_planeswalker_is_its_own_plan():
    g = _grade(_jace_graph(_bear()))
    assert g.plans == 3 and PLANESWALKER in g.why
    assert g.grade == grade_mod.BASE_GRADE + grade_mod.PLANESWALKER_WEIGHT


def test_an_unrecorded_defender_adds_no_planeswalker_weight():
    # attack_at: the record leaves the defender open, so the site accepts either (user, 2026-11-30).
    puzzle = {**_jace_graph(_bear()), "attack_at": [{"20": "player"}, {"20": 30}]}
    g = _grade(puzzle)
    assert PLANESWALKER not in g.why and g.grade == 1


def test_contested_and_racing_take_the_why_before_a_planeswalker():
    ogre = _creature(31, "Ogre", "3", "3")
    g = _grade(_jace_graph(_bear(), [ogre]))
    assert CONTESTED in g.why and PLANESWALKER not in g.why
    g = _grade(_jace_graph(_bear(), [_creature(31, "Ogre", "3", "3", tapped=True)]))
    assert RACING in g.why and PLANESWALKER not in g.why


def test_the_same_attackers_at_different_defenders_are_two_items():
    puzzle = _jace_graph(_bear())
    node = puzzle["nodes"][0]
    items = [grade_mod._item(node, o, "planeswalker", _oracle()) for o in node["options"]]
    assert items[0] is None and items[1] != items[2]
    assert items[2] == ("attack", (("Bear", "Jace"),))


def test_no_planeswalker_option_keeps_the_attack_item_and_kind():
    puzzle = _attack_graph(_bear(), [])
    node = puzzle["nodes"][0]
    assert grade_mod._attack_kind(node, _oracle()) is None
    assert grade_mod._item(node, node["options"][1], "racing", _oracle()) == ("attack", ("Bear",))
