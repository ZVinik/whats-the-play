"""A predicted 1-5 grade for a puzzle, from its decision graph (plan 3d design, approach A).

A plan is what the expert does on one path from the root to an end: the spells cast, abilities
activated (with counts), attacks that are a real choice, and cards or targets chosen. Order,
payments and which land was played are ignored. The grade counts distinct plans and the
features that make them matter; it screens out the clear 1s and ranks the rest for the user's
review, which decides 2 versus 3.

Known blind spots, all left to the user's review: timing (a pump before or after blocks; 4b
grades it), a land that matters only next turn (a land drop adds no item of its own, though a
land that changes what can be cast shows as different cast sets), and a clearly worse option
(a plunder nobody would take) still counts as a plan. An opposing vehicle with a crew, a manland,
flash creatures and tricks can block though they are not creatures or not on the board. A discard
payoff can make a cleanup discard the play. Evasion or "can't block" granted this turn (view
keywords from a pump) is not read from text.

A5 (amendment 2) grades 1 when one play spends the mana, it is the play the expert made, and
nothing else is contested (a racing attack is allowed); it needs
every end priced (`wtp puzzles --held-up`), so a puzzle built without that never gets it. Blind
spots, each of which makes A5 fire less: extra land drops are not seen as unspent mana; an MDFC
whose land face is the back is not seen as a land in hand (its `land` flag is the front's);
`mana` joins every face's lines, so a DFC's other face can look like a mana source."""

import json
import re
from typing import Any, NamedTuple

from wtp.lines import label_ids
from wtp.matching import normalise_face, view_name
from wtp.oracle import OracleCard, OracleDb

# Calibration (Gate 1) may change these and nothing else.
ONE_MAX_PLANS = 3  # a grade of 1 needs at most this many plans (a removal spell with two targets)
BASE_GRADE = 2
SPELLS_MIN = 2  # this many maximal cast sets adds a grade
MAX_GRADE = 5
CONTESTED_WEIGHT = 2  # grades added by an attack into blockers that could kill or trade
RACING_WEIGHT = 1  # grades added by an attack that gives up a blocker
# Placeholder equal to RACING_WEIGHT, awaiting the user's calibration: grades added by an attack
# whose defender is a choice (an option has `at`) when nothing else is contested. Only when the
# record pins the defenders: with `attack_at` the site accepts any of them (user, 2026-11-30).
PLANESWALKER_WEIGHT = RACING_WEIGHT

_ZONES = ("hand", "battlefield", "graveyard", "exile", "library")
# Kinds whose options name cards but are compared another way: the site compares a cast by name
# and an attack by its own details, so a group there would do nothing.
_NOT_CARD_CHOICES = frozenset({"priority", "attackers", "payment"})
_CHOOSING = frozenset({"targets", "discard", "cost"})
_ID_FIELDS = ("card", "targets", "cards", "top", "bottom", "graveyard", "order")
_SET_FIELDS = ("cards", "targets")  # unordered; `top`, `bottom` and `order` are ordered

WHY_CONTESTED = "an attack into blockers that could kill or trade"
WHY_RACING = "attack or hold back to block"
WHY_PLANESWALKER = "an attack that could go at a planeswalker"
WHY_CHOSEN = "a choice of target or card"
WHY_ONE_PLAY = "one play uses all the mana"


class Grade(NamedTuple):
    grade: int
    why: tuple[str, ...]
    plans: int


def with_grade(puzzle: dict, g: Grade) -> dict:
    """Placed after `held_unpriced` so `wtp puzzles` and `wtp grade` write identical bytes."""
    out: dict = {}
    for k, v in puzzle.items():
        if k in ("grade", "grade_why"):
            continue
        out[k] = v
        if k == "held_unpriced":
            out["grade"], out["grade_why"] = g.grade, list(g.why)
    out.setdefault("grade", g.grade)
    out.setdefault("grade_why", list(g.why))
    return out


def _index(view: dict) -> dict[int, tuple[str, str, dict]]:
    return {
        c["id"]: (side, zone, c)
        for side in ("expert", "opponent")
        for zone in _ZONES
        for c in view[side].get(zone, ())
    }


def _num(v) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def _known(index: dict, card_id: int) -> dict | None:
    """The card, unless it is hidden or sampled (its identity is a guess) or not in the view."""
    card = index[card_id][2] if card_id in index else None
    return None if card is None or card.get("hidden") or card.get("sampled") else card


def _keywords(card: dict) -> set[str]:
    return {k.lower() for k in card.get("keywords", ())}


def _key(index: dict, card_id: int, oracle: OracleDb) -> tuple | None:
    card = _known(index, card_id)
    oc = oracle.get(view_name(card)) if card is not None else None
    if card is None or oc is None:
        return None
    side, zone, _ = index[card_id]
    attached = sorted(view_name(c) for _, _, c in index.values() if c.get("attached_to") == card_id)
    texts = oc.face_texts or (oc.oracle_text,)
    names = oc.faces or (oc.name,)
    return (
        side, zone, bool(card.get("token")), str(card.get("power") or ""),
        str(card.get("toughness") or ""), tuple(sorted(card.get("counters", {}).items())),
        card.get("damage") or 0, bool(card.get("tapped")), bool(card.get("sick")),
        tuple(attached), oc.type_line, oc.face_mana_costs or (oc.mana_cost,),
        tuple(sorted(oc.keywords)), tuple(sorted(card.get("keywords", ()))),
        tuple(normalise_face(t, names[min(i, len(names) - 1)], oc) for i, t in enumerate(texts)),
    )  # fmt: skip


def alike_key(view: dict, card_id: int, oracle: OracleDb) -> tuple | None:
    """Two cards with equal keys are interchangeable to a player choosing between them. None for
    a card that is hidden, sampled or unknown to the oracle: it is alike only to itself. Colour is
    no field of its own: it is the mana cost's symbols, already in the key. The view's keywords
    are in too, so a creature that was granted flying is not alike to one that wasn't."""
    return _key(_index(view), card_id, oracle)


def _canon(label: dict, index: dict, oracle: OracleDb) -> str:
    """The label with every card ID replaced by its alike key (or by the ID itself, with none)."""

    def sub(v):
        if isinstance(v, int) and not isinstance(v, bool):
            return _key(index, v, oracle) or ("id", v)
        if isinstance(v, list):
            return [sub(x) for x in v]
        if isinstance(v, dict) and "card" in v:  # a trigger_order entry
            return {**v, "card": sub(v["card"])}
        return v

    out: dict[str, Any] = {k: sub(v) if k in _ID_FIELDS else v for k, v in label.items()}
    for k in _SET_FIELDS:
        if k in out:
            out[k] = sorted(out[k], key=repr)
    return json.dumps(out, sort_keys=True)


def alike_groups(node: dict, oracle: OracleDb) -> list[list[int]]:
    """Option `index` values (not positions) of options that differ only by cards alike in every
    way but name. Same-name cards in one state are already one option (the helper merges them)."""
    if node["kind"] in _NOT_CARD_CHOICES:
        return []
    index = _index(node["state"])
    groups: dict[str, list[tuple[int, tuple]]] = {}
    for o in node["options"]:
        ids = label_ids(o["label"])
        if ids:
            names = tuple(sorted(view_name(index[i][2]) for i in ids if i in index))
            groups.setdefault(_canon(o["label"], index, oracle), []).append((o["index"], names))
    return sorted(
        sorted(i for i, _ in g) for g in groups.values() if len({names for _, names in g}) >= 2
    )


def _face_lines(card: dict, oc: OracleCard | None) -> list[str]:
    """The rules text lines of the face in play, lowercased and with its own name as ~."""
    if oc is None:
        return []
    face = oc.faces.index(card["name"]) if card.get("name") in oc.faces else 0
    texts = oc.face_texts or (oc.oracle_text,)
    name = oc.faces[face] if oc.faces else oc.name
    return [
        normalise_face(line, name, oc) for line in texts[min(face, len(texts) - 1)].splitlines()
    ]


_UNBLOCKABLE = re.compile(r"(?:^|\. )~ can't be blocked\.")


def _is_creature(card: dict, oc: OracleCard | None) -> bool:
    # Lands carry power 0 in views, so a power field says nothing. A token the oracle lacks has
    # its toughness to go by (a Treasure has none).
    return "Creature" in oc.type_line if oc else _num(card.get("toughness")) >= 1


def _attack_kind(node: dict, oracle: OracleDb) -> str | None:
    """ "contested", "racing", "planeswalker" or None: whether attacking is a choice here."""
    view = node["state"]
    ids = {i for o in node["options"] for i in o["label"].get("attackers", ())}
    attackers = [c for c in view["expert"].get("battlefield", ()) if c["id"] in ids]
    opp = [
        c
        for c in view["opponent"].get("battlefield", ())
        if _is_creature(c, oracle.get(view_name(c)))
    ]

    def lines(c: dict) -> list[str]:
        return _face_lines(c, oracle.get(view_name(c)))

    def can_block(b: dict, a: dict) -> bool:
        if b.get("tapped") or any("can't block" in ln for ln in lines(b)):
            return False
        return "flying" not in _keywords(a) or bool(_keywords(b) & {"flying", "reach"})

    for a in attackers:
        unblockable = any(_UNBLOCKABLE.search(ln) for ln in lines(a))
        blockers = [] if unblockable else [b for b in opp if can_block(b, a)]
        deadly = any(
            _num(b["power"]) >= _num(a.get("toughness")) or "deathtouch" in _keywords(b)
            for b in blockers
        )
        if deadly and blockers and len(blockers) >= (2 if "menace" in _keywords(a) else 1):
            return "contested"
    # Holding back to block only matters against a creature that could attack next turn.
    threat = any(
        "defender" not in _keywords(b) and not any("can't attack" in ln for ln in lines(b))
        for b in opp
    )
    if threat and any("vigilance" not in _keywords(a) for a in attackers):
        return "racing"
    return "planeswalker" if any("at" in o["label"] for o in node["options"]) else None


def _defender(index: dict, at: dict, attacker: int) -> str:
    d = at.get(str(attacker))
    return index[d][2]["name"] if d in index else ""


def _item(node: dict, option: dict, attack: str | None, oracle: OracleDb):
    label, index = option["label"], _index(node["state"])
    match node["kind"], label.get("action"):
        case "priority", "cast":
            face, key = label.get("face", ""), _key(index, label["card"], oracle)
            oc = oracle.get(view_name(index[label["card"]][2])) if key else None
            if key is None or oc is None:
                return ("cast", face)
            return ("cast", (key, oc.faces.index(face) if face in oc.faces else 0))
        case "priority", "activate":
            card = index.get(label["card"])
            return ("activate", card[2].get("name", "") if card else "", label.get("ability", ""))
        case "attackers", _:
            at = label.get("at")
            # With `at` the item names each attacker's defender (the player is ""), so the same
            # attackers at another defender are another plan; without it, names alone as before.
            names = sorted(
                index[i][2]["name"]
                if at is None
                else (index[i][2]["name"], _defender(index, at, i))
                for i in label.get("attackers", ())
                if i in index
            )
            return ("attack", tuple(names)) if names and attack else None
        case "discard", _ if node.get("phase") == "CLEANUP":
            return None  # discarding to hand size is forced, not a play
        case kind, _ if kind in _CHOOSING:
            entries = []
            for ref in [*label.get("targets", ()), *label.get("cards", ())]:
                if isinstance(ref, str):
                    entries.append((0, ref))
                    continue
                if _known(index, ref) is None:
                    return None
                key = _key(index, ref, oracle)
                entries.append((2, key) if key else (1, index[ref][2]["name"]))
            return ("choose", kind, tuple(sorted(entries))) if entries else None
    return None


def _add(plan: frozenset, item) -> frozenset:
    counts = dict(plan)
    counts[item] = counts.get(item, 0) + 1
    return frozenset(counts.items())


def _maximal(plans: frozenset) -> int:
    sets = {frozenset(i for i, _ in p if i[0] in ("cast", "activate")) for p in plans}
    return sum(not any(s < t for t in sets) for s in sets)


def _unspent(puzzle: dict, end: dict, oracle: OracleDb) -> int:
    """Mana the expert leaves on the table at END: untapped bare-tap mana sources (a `{1}, {T}:`
    filter or a sacrificed Treasure is no waste), floating mana, and a skipped land drop. The site
    reads `puzzle["cards"]` the same way; a card absent from it is no source."""
    side, cards = end["state"]["expert"], puzzle["cards"]

    def ready(c: dict) -> bool:
        lines = cards.get(c.get("name"), {}).get("mana", ())
        sick = c.get("sick") and _is_creature(c, oracle.get(view_name(c)))
        return (
            not c.get("tapped")
            and any(m.startswith("{T}:") for m in lines)
            and not (sick and "haste" not in _keywords(c))
        )

    land_in_hand = not side["lands_played"] and any(
        cards.get(c.get("name"), {}).get("land") for c in side["hand"]
    )
    return sum(map(ready, side["battlefield"])) + len(side["pool"]) + bool(land_in_hand)


def _expert_steps(puzzle: dict, nodes: dict):
    """(node id, option position) for each step of the expert's path. Option `index` can skip
    numbers, so a step is found by it, never by position."""
    node_id = puzzle["root"]
    for index in puzzle["expert_path"]:
        options = nodes[node_id]["options"]
        k = next(k for k, o in enumerate(options) if o["index"] == index)
        yield node_id, k
        node_id = options[k]["child"]


# A choice's name state: (the spell being cast, the top item of the stack at the last pass, where
# the cast was made: its phase and the name of the stack top it answered); the first two are
# `(controller, name)` or None. Mirrors compare.ts `run`'s `casting`, `passed`, `castPhase` and
# `castOver`. The cast's whereabouts stay out of the key (`_choice_key`): the site pairs choices by
# the item alone, and they in the key would split counts it keeps together.
_NameState = tuple[tuple | None, tuple | None, tuple | None]
_NO_STATE: _NameState = (None, None, None)
_UNCOUNTED = frozenset({"priority", "payment", "damage", "trigger_order"})


def _top(stack: list) -> tuple | None:
    """Forge pushes onto the front of its stack: `stack[0]` resolves next (text.ts `top`)."""
    return (stack[0]["controller"], stack[0]["name"]) if stack else None


def _counted(node: dict, option: dict) -> bool:
    """Whether taking OPTION at NODE is a choice the site counts toward an uncompared position:
    not a priority step, a payment, damage or trigger order, nor a `cost` of Treasures alone (an
    empty list too, as `[].every` is true in compare.ts `run`)."""
    if node["kind"] == "cost":
        index = _index(node["state"])
        return not all(
            c in index and view_name(index[c][2]) == "Treasure"
            for c in option["label"].get("cards", ())
        )
    return node["kind"] not in _UNCOUNTED


def _phase(node: dict) -> str:
    return node.get("phase") or node["state"]["phase"]


def _casting(node: dict, state: _NameState) -> tuple | None:
    """The spell still being cast at NODE, as compare.ts `run` clears `casting`: the next priority
    action, another phase, or a stack top that is neither it nor the item it answered ends it. A
    spell's own choices never cross these: its stack is empty while it is cast (or holds only the
    item it answered), and its permanent's own trigger bears its name."""
    casting, _, where = state
    if casting is None or where is None or node["kind"] == "priority" or _phase(node) != where[0]:
        return None
    top = _top(node["state"]["stack"])
    return None if top and top[1] not in (casting[1], where[1]) else casting


def _next_state(node: dict, option: dict, state: _NameState) -> _NameState:
    """The name state after OPTION, as compare.ts `run` carries `casting` and `passed`: a pass
    names what the next choice resolves; a cast or activation names the choices inside it, until
    `_casting` ends it; a counted choice clears `passed`; the nodes `_counted` skips keep it."""
    casting, passed = _casting(node, state), state[1]
    label = option["label"]
    if node["kind"] == "priority":
        match label.get("action"):
            case "pass":
                return None, _top(node["state"]["stack"]), None
            case "cast" | "activate":
                card = _index(node["state"]).get(label["card"])
                name = label.get("face", card[2]["name"] if card else None)
                over = _top(node["state"]["stack"])
                return (("expert", name) if name else None), None, (_phase(node), over and over[1])
        return _NO_STATE
    return (casting, None if _counted(node, option) else passed, state[2])


def _choice_key(node: dict, state: _NameState) -> tuple:
    """Which choice a node is: its kind and what it belongs to, in compare.ts `choiceName`'s order:
    a trigger's source, the spell being cast, the stack top at the pass (the resolving item is off
    the node's own stack), the node's own top. Both sides skip the same decisions."""
    if source := node.get("source"):
        return node["kind"], ("source", source["player"], source["card"])
    item = _casting(node, state) or state[1] or _top(node["state"]["stack"])
    return node["kind"], ("item", *item) if item else ()


def _uncompared_nodes(puzzle: dict, nodes: dict) -> set[int]:
    """Nodes whose choice the real game never showed: the expert path's `uncompared` positions,
    and the same choice on any other line (the nth counted node of that key from the root, as the
    site pairs them; a cast's counter target and its player target share a kind). The name state
    and the count both depend on the option taken, so the walk carries them per edge."""
    wanted: dict[tuple, set[int]] = {}
    seen: dict[tuple, int] = {}
    state = _NO_STATE
    for i, (node_id, k) in enumerate(_expert_steps(puzzle, nodes)):
        node, option = nodes[node_id], nodes[node_id]["options"][k]
        if _counted(node, option):
            key = _choice_key(node, state)
            seen[key] = seen.get(key, 0) + 1
            if i in puzzle["uncompared"]:
                wanted.setdefault(key, set()).add(seen[key])
        state = _next_state(node, option, state)
    marked: set[int] = set()
    visited: set[tuple] = set()
    todo: list[tuple[int, frozenset, _NameState]] = (
        [(puzzle["root"], frozenset(), _NO_STATE)] if wanted else []
    )
    while todo:
        node_id, counts, state = todo.pop()
        if (node_id, counts, state) in visited:
            continue
        visited.add((node_id, counts, state))
        node = nodes[node_id]
        key = _choice_key(node, state)
        for option in node["options"]:
            now = counts
            if key in wanted and _counted(node, option):
                bumped = dict(counts)
                bumped[key] = bumped.get(key, 0) + 1
                now = frozenset(bumped.items())
                if bumped[key] in wanted[key]:
                    marked.add(node_id)
            todo.append((option["child"], now, _next_state(node, option, state)))
    return marked


def _expert_plan(puzzle: dict, nodes: dict, items: dict) -> frozenset:
    """The items on the path the expert took. A5 grades 1 only if his spend set is the efficient
    one: otherwise the puzzle asks which play to make, whatever the efficient play is."""
    plan: frozenset = frozenset()
    for node_id, k in _expert_steps(puzzle, nodes):
        if items[node_id][k] is not None:
            plan = _add(plan, items[node_id][k])
    return plan


def _one_play(puzzle: dict, nodes: dict, items: dict, root: int, oracle: OracleDb) -> bool:
    """A5: at most one set of casts and activations is efficient, and the paths through it carry at
    most one multiset of choices. Efficient: some end it reaches leaves the least mana unspent in
    the puzzle (not zero: "two bodies or one threat" is a real choice) or holds a play up (passing
    with an instant up is a real alternative). Off when any end is unpriced: an unpriced play could
    make more sets efficient."""
    ends = [n for n in nodes.values() if not n["options"]]
    if any("held" not in n or n.get("held_unpriced") for n in ends):
        return False
    unspent = {n["id"]: _unspent(puzzle, n, oracle) for n in ends}
    least = min(unspent.values())
    efficient = {n["id"]: bool(n["held"]) or unspent[n["id"]] == least for n in ends}
    cache: dict[int, frozenset] = {}

    def walk(node_id: int) -> frozenset:
        if node_id not in cache:
            options = nodes[node_id]["options"]
            cache[node_id] = (
                frozenset(
                    (p if item is None else _add(p, item), e)
                    for o, item in zip(options, items[node_id], strict=True)
                    for p, e in walk(o["child"])
                )
                if options
                else frozenset({(frozenset(), efficient[node_id])})
            )
        return cache[node_id]

    def spend(plan: frozenset) -> frozenset:
        return frozenset(i for i, _ in plan if i[0] in ("cast", "activate"))

    pairs = walk(root)
    sets = {spend(p) for p, e in pairs if e}
    if len(sets) > 1 or spend(_expert_plan(puzzle, nodes, items)) not in sets:
        return False
    choices = {frozenset(x for x in p if x[0][0] == "choose") for p, _ in pairs if spend(p) in sets}
    return len(choices) <= 1


def grade_puzzle(puzzle: dict, oracle: OracleDb) -> Grade:
    nodes = {n["id"]: n for n in puzzle["nodes"]}
    attack = {i: _attack_kind(n, oracle) for i, n in nodes.items() if n["kind"] == "attackers"}
    items = {
        i: [_item(n, o, attack.get(i), oracle) for o in n["options"]] for i, n in nodes.items()
    }
    for i in _uncompared_nodes(puzzle, nodes):
        if nodes[i]["kind"] in _CHOOSING:
            items[i] = [None] * len(items[i])  # the grade ignores the decision
    cache: dict[int, frozenset] = {}

    def plans(node_id: int) -> frozenset:
        if node_id not in cache:
            options = nodes[node_id]["options"]
            cache[node_id] = (
                frozenset(
                    p if item is None else _add(p, item)
                    for o, item in zip(options, items[node_id], strict=True)
                    for p in plans(o["child"])
                )
                if options
                else frozenset({frozenset()})
            )
        return cache[node_id]

    root = plans(puzzle["root"])
    n_plans, spells = len(root), _maximal(root)
    contested, racing = "contested" in attack.values(), "racing" in attack.values()
    walker = "planeswalker" in attack.values() and not puzzle.get("attack_at")
    chosen = any(
        n["kind"] in _CHOOSING and len({repr(x) for x in items[i]}) >= 2 for i, n in nodes.items()
    )
    why = [f"{n_plans} plans"]
    if n_plans <= ONE_MAX_PLANS and not (contested or racing or walker or chosen):
        return Grade(1, tuple(why), n_plans)
    if not contested and _one_play(puzzle, nodes, items, puzzle["root"], oracle):
        return Grade(1, (*why, WHY_ONE_PLAY), n_plans)
    grade = BASE_GRADE
    if spells >= SPELLS_MIN:
        grade += 1
        why.append(f"{spells} different spells to cast")
    if contested or racing or walker:
        grade += CONTESTED_WEIGHT if contested else RACING_WEIGHT if racing else PLANESWALKER_WEIGHT
        why.append(WHY_CONTESTED if contested else WHY_RACING if racing else WHY_PLANESWALKER)
    if chosen:
        grade += 1
        why.append(WHY_CHOSEN)
    return Grade(min(grade, MAX_GRADE), tuple(why), n_plans)
