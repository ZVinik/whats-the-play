"""When each play of a line can happen: `play_slots` gives every cast or activation the set of
timing slots (`SLOTS`) it is taken in across all the lines that still count, and `path_plays` keys
one pinned line's plays the same way. It walks the graph with `matching`'s transitions
(`option_progress`, `fired_progress`), so what counts as a legal line is decided there."""

import re
from collections import Counter
from collections.abc import Callable

from wtp.filters import Lookups
from wtp.matching import (
    PAST_ATTACKS,
    Outcome,
    Progress,
    Recorded,
    card_abilities,
    card_names,
    end_matches,
    fired_progress,
    option_progress,
    outcome,
    view_name,
)

# Phase -> the timing slot a play in it belongs to. Forge gives priority in a damage step only after
# that damage is dealt, which is why everything after blocks is three slots.
# Must agree with SLOTS in site/src/lib/text.ts.
SLOTS = {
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
SLOT_ORDER = ("main1", "before_blocks", "blocks", "first_strike", "after_damage", "main2", "end")
# A play's identity: ("list", i, k), the k-th entry of the i-th recorded list; ("act", text, k),
# the k-th use of a logged activation text; or, with activations uncounted,
# ("act", card name, ability), which lumps a card's uses together (conservative: more uses only
# widen its slot set).
Play = tuple
Event = tuple[str, str]
# Nodes where a decision group ends: the next group starts with an option taken there.
_BOUNDARY = frozenset({"priority", "attackers", "end"})


def _play(label: dict, names: dict[int, str], before: Progress, after: Progress, rec: Recorded):
    """The `Play` an option is, or None for anything but a cast or an activation. Lands are never
    timed, so they get no key."""
    match label.get("action"):
        case "cast":
            i = next(
                i for i, (a, b) in enumerate(zip(before.lists, after.lists, strict=True)) if a != b
            )
            return ("list", i, before.lists[i])
        case "activate" if rec.activations is None:
            return ("act", names.get(label["card"], ""), label["ability"])
        case "activate":
            (text,) = Counter(after.acts) - Counter(before.acts)
            return ("act", text, before.acts.count(text))
    return None


def _take(
    node: dict, o: dict, used: Progress, names: dict, rec: Recorded, lk: Lookups
) -> tuple[Progress, Progress, tuple[Play, str] | None] | None:
    """`match_lines`' transition for option `o`: (progress after the choice, progress after its
    firings, the play with its slot or None), or None if no line through it fits."""
    label = o["label"]
    mid = option_progress(label, node.get("player", "expert"), "expert", names, used, rec, lk)
    if mid is None:
        return None
    after = fired_progress(o["fired"], "expert", mid, rec, lk)
    play = _play(label, names, used, mid, rec) if node["kind"] == "priority" else None
    phase: str = node["phase"]
    # A phase outside SLOTS keeps its own name as its slot, which is in no proven set's vocabulary.
    return mid, after, (play, SLOTS.get(phase, phase)) if play else None


def _firing_events(
    fired: list[dict], cur: Progress, rec: Recorded, lk: Lookups, first: dict[Event, int]
):
    """The log events of `fired`, taken one at a time: the text each firing newly credits to the
    active player, keyed by the firing's card. A card with two or more required trigger texts
    gives none, since a firing names its card, not which of its triggers fired."""
    required = set(rec.triggers or ())
    out = set()
    for f in fired:
        nxt = fired_progress([f], "expert", cur, rec, lk)
        card = view_name({"name": f["card"], "token": f.get("token")})
        # Every required text the card could own, logged or not: a firing credits them all, so
        # with two it can't say which trigger fired, and a text left out of the log as shared
        # would let the logged one be placed on a firing that was really the shared trigger.
        if len(required & card_abilities(card, lk)[1]) < 2:
            out |= {k for t in Counter(nxt.trigs) - Counter(cur.trigs) if (k := (card, t)) in first}
        cur = nxt
    return out


def play_slots(
    graph: dict,
    rec: Recorded,
    lk: Lookups,
    outcomes: frozenset[Outcome],
    counts: Callable[[tuple[int, ...] | None], bool],
    ordered: bool = True,
) -> dict[Play, frozenset[str]]:
    """For each cast or activation, the timing slots it is taken in across every counted line.

    A line is counted when it ends on the record (the logged-trigger check left out, as for
    `Match.unfired`), with an outcome in `outcomes` and a checkpoint `counts` accepts, and, if
    `ordered`, no group of its firings contradicts the ability log. The walk takes `match_lines`'
    transitions. Its memo key also holds the order filter's `seen` events and open `group`; both
    are nearly functions of the progress, so the states stay linear in the graph.

    Two passes keep this linear on a 700-node graph: a forward pass records each memoised state's
    edges, then a backward pass marks the states that reach a counted end, and a play counts when
    its edge leads to a marked state. Enumerating paths would be exponential in stacked splits,
    and the memoised walk alone can't say which edges lie on a counted line.

    The order filter departs from forge-helper/README's "never edge by edge", and is safe because
    it never judges one edge. Simultaneous triggers the helper spreads over trigger_order, targets
    and payment edges fall in one decision group (from a priority option to the next priority,
    attackers or end node with an empty stack), and the events inside a group are unordered.
    A stack and the responses to it stay one group: 17Lands may log an ability when it resolves,
    which would put a pump cast in response to a trigger before that trigger. A group is judged
    whole, against the groups before it, and only on texts one card owns. A group that contradicts
    the log (an event whose every logged copy precedes one already seen) cuts the edge that closes
    it. If that cuts every line nothing is proven; it is never an error."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    # A cut needs an event whose every logged copy precedes something seen, so `last` judges and
    # `first` orders `latest`: 17Lands sometimes logs a trigger more often than it fired. A "may"
    # trigger goes on the stack before it is asked (forge-helper/README), so the graph can credit
    # a declined one at a firing other than the logged one; it is no evidence either way.
    first: dict[Event, int] = {}
    last: dict[Event, int] = {}
    for i, e in enumerate(rec.log or () if ordered else ()):
        if not re.search(r"\bmay\b", e[1]):
            first.setdefault(e, i)
            last[e] = i
    root = fired_progress(graph["root_fired"], "expert", Progress(), rec, lk)
    # `match_lines` names a checkpoint by the first path to reach its (node, progress, attacked,
    # checkpoint) state. The order filter splits such a state, and each half would name its own
    # path, which `lines.py` finds in no hypothesis. So the unfiltered walk, whose states are
    # exactly `match_lines`', names them once and the filtered walk reuses the names.
    canon: dict[tuple, tuple[int, ...]] = {}

    def walk(first: dict[Event, int]):
        # Firings before the first decision come before every group, so they only seed `seen`.
        # Without that, a text they credited again later (logged twice) would be checked.
        seeded = frozenset(_firing_events(graph["root_fired"], Progress(), rec, lk, first))
        start = (graph["root"], root, False, None, seeded, frozenset())
        edges: dict[tuple, list[tuple[tuple, tuple[Play, str] | None]]] = {}
        counted: list[tuple] = []
        stack: list[tuple[tuple, tuple[int, ...]]] = [(start, ())]
        while stack:
            state, path = stack.pop()
            if state in edges:
                continue
            nid, used, attacked, checkpoint, seen, group = state
            node = nodes[nid]
            out = edges[state] = []
            if node["kind"] == "end":
                view = node["state"]
                if (
                    end_matches(view, used, attacked, rec, triggers=False)
                    and outcome(view, lk) in outcomes
                    and counts(checkpoint)
                ):
                    counted.append(state)
                continue
            path = canon.setdefault((nid, used, attacked, checkpoint), path)
            names = card_names(node["state"])
            latest = max((first[e] for e in seen), default=-1)
            for o in reversed(node["options"]):
                step = _take(node, o, used, names, rec, lk)
                if step is None:
                    continue
                mid, after, play = step
                child = nodes[o["child"]]
                now = attacked or "attackers" in o["label"]
                p = path + (o["index"],)
                cp = checkpoint
                past = child["kind"] == "end" or child["phase"] in PAST_ATTACKS
                if now and rec.attackers and cp is None and past:
                    cp = p
                events = set(group)
                if first:
                    events |= _firing_events(o["fired"], mid, rec, lk, first)
                    if mid.acts != used.acts:
                        (text,) = Counter(mid.acts) - Counter(used.acts)
                        if (key := (names.get(o["label"]["card"], ""), text)) in first:
                            events.add(key)
                nseen = seen
                if child["kind"] == "end" or (
                    child["kind"] in _BOUNDARY and not child["state"].get("stack")
                ):
                    if any(last[e] < latest for e in events - seen):
                        continue
                    nseen, events = seen | events, set()
                nxt = (o["child"], after, now, cp, nseen, frozenset(events))
                out.append((nxt, play))
                stack.append((nxt, p))
        return edges, counted

    edges, counted = walk({})
    if first:
        edges, counted = walk(first)

    back: dict[tuple, list[tuple]] = {}
    for state, es in edges.items():
        for nxt, _ in es:
            back.setdefault(nxt, []).append(state)
    marked, todo = set(counted), list(counted)
    while todo:
        for prev in back.get(todo.pop(), ()):
            if prev not in marked:
                marked.add(prev)
                todo.append(prev)
    found: dict[Play, set[str]] = {}
    for es in edges.values():
        for nxt, play in es:
            if play and nxt in marked:
                found.setdefault(play[0], set()).add(play[1])
    return {play: frozenset(slots) for play, slots in found.items()}


def path_plays(
    graph: dict, path: tuple[int, ...], rec: Recorded, lk: Lookups
) -> list[tuple[Play, str] | None]:
    """Per position of `path`, the `(play, slot)` that option is, or None if it is no cast or
    activation. Keyed as `play_slots` keys, so a pinned line's plays find their slot sets.
    The path must come from this graph and record; any other raises ValueError."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    used = fired_progress(graph["root_fired"], "expert", Progress(), rec, lk)
    nid, out = graph["root"], []
    for index in path:
        node = nodes[nid]
        o = next(o for o in node["options"] if o["index"] == index)
        step = _take(node, o, used, card_names(node["state"]), rec, lk)
        if step is None:
            raise ValueError(f"path leaves the record at option {index} of node {nid}")
        _, used, play = step
        out.append(play)
        nid = o["child"]
    return out
