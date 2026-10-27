"""Which lines of a Forge turn graph (forge-helper/README.md, Graph) agree with the recorded turn.

17Lands keeps each category's casts in game-log order but not the order across categories, nor
targets, payment or timing (spec, Replay data). So a line matches when it takes each recorded list
in order, attacks with the recorded attackers and ends on the recorded board; anything else it does
is free. Names are compared as each source names a face (a cast by the face cast, a permanent by
its current face), so an Adventure's two halves never stand in for each other, and as multisets,
since two Bears are two cards.

Task 4 asks Forge for the real blocks at each line's checkpoint and rebuilds the graph with them,
so a line's checkpoint is part of its identity here: two lines with one outcome but different
block declarations are two hypotheses to test, not one.
"""

from dataclasses import dataclass
from typing import NamedTuple

from wtp.board import board_at_end
from wtp.filters import Lookups
from wtp.replay import Game, Ids

Names = tuple[str, ...]
Progress = tuple[int, ...]  # how far into lands, creatures, noncreatures, spells

# The steps a block declaration has already passed: the first option on an attacking line whose
# child is in one of them ends the run the `blocks` command replays.
_PAST_ATTACKS = frozenset(
    {
        "COMBAT_DECLARE_BLOCKERS",
        "COMBAT_FIRST_STRIKE_DAMAGE",
        "COMBAT_DAMAGE",
        "COMBAT_END",
        "MAIN2",
        "END_OF_TURN",
        "CLEANUP",
    }
)
_ZONES = ("hand", "battlefield", "graveyard", "exile", "library")


@dataclass(frozen=True)
class EndState:
    user_hand: Names
    user_battlefield: Names
    oppo_battlefield: Names
    user_life: int
    oppo_life: int
    oppo_hand_count: int


@dataclass(frozen=True)
class Recorded:
    lands: Names
    creatures: Names
    noncreatures: Names
    spells: Names
    attackers: Names
    blocked: Names
    blocking: Names
    end: EndState


class Permanent(NamedTuple):
    name: str
    tapped: bool
    counters: tuple[tuple[str, int], ...]
    attached_to: str
    power: int
    toughness: int


@dataclass(frozen=True)
class Outcome:
    end: EndState
    user_permanents: tuple[Permanent, ...]
    oppo_permanents: tuple[Permanent, ...]


@dataclass(frozen=True)
class Line:
    outcome: Outcome
    path: tuple[int, ...]
    checkpoint: tuple[int, ...] | None


@dataclass(frozen=True)
class Match:
    lines: tuple[Line, ...]
    checkpoints: tuple[tuple[int, ...], ...]


def _names(ids: Ids, lk: Lookups) -> Names:
    return tuple(lk.cards.name(i) or f"arena:{i}" for i in ids)


def recorded_turn(game: Game, n: int, lk: Lookups) -> Recorded:
    t = game.turns[("user", n)]
    b = board_at_end(t)

    def bag(ids: Ids) -> Names:
        return tuple(sorted(_names(ids, lk)))

    return Recorded(
        lands=_names(t.lands_played, lk),
        creatures=_names(t.creatures_cast, lk),
        noncreatures=_names(t.non_creatures_cast, lk),
        spells=_names(t.user_instants_sorceries_cast, lk),
        attackers=bag(t.creatures_attacked),
        blocked=bag(t.creatures_blocked),
        blocking=bag(t.creatures_blocking),
        end=EndState(
            user_hand=bag(b.user_hand),
            user_battlefield=bag(b.user_lands + b.user_creatures + b.user_other),
            oppo_battlefield=bag(b.oppo_lands + b.oppo_creatures + b.oppo_other),
            user_life=b.user_life,
            oppo_life=b.oppo_life,
            oppo_hand_count=b.oppo_hand_count,
        ),
    )


def view_name(card: dict) -> str:
    """A view card's name as 17Lands writes it: Forge calls a token "Soldier Token", 17Lands'
    token row says "Soldier"."""
    return card["name"].removesuffix(" Token") if card.get("token") else card["name"]


def end_state(view: dict) -> EndState:
    e, o = view["expert"], view["opponent"]

    def bag(cards: list[dict]) -> Names:
        return tuple(sorted(map(view_name, cards)))

    return EndState(
        user_hand=bag(e["hand"]),
        user_battlefield=bag(e["battlefield"]),
        oppo_battlefield=bag(o["battlefield"]),
        user_life=e["life"],
        oppo_life=o["life"],
        oppo_hand_count=len(o["hand"]),
    )


def _is_land(face: str, lk: Lookups) -> bool:
    # A multi-face type line lists the faces' types in face order; a face is a land only if its
    # own types say so (a modal card's spell side is not).
    o = lk.oracle.get(face)
    if o is None:
        return False
    types = dict(zip(o.faces, o.type_line.split(" // "), strict=False))
    return "Land" in types.get(face, o.type_line)


def outcome(view: dict, lk: Lookups) -> Outcome:
    """What a pinned line must agree on. Which lands paid isn't recorded, so lines that differ only
    in that reach different fingerprints but one Outcome; the view has no card types, hence `lk`."""
    sides = view["expert"]["battlefield"], view["opponent"]["battlefield"]
    names = {c["id"]: view_name(c) for side in sides for c in side}

    def permanents(cards: list[dict]) -> tuple[Permanent, ...]:
        return tuple(
            sorted(
                Permanent(
                    view_name(c),
                    c["tapped"] and not _is_land(c["name"], lk),
                    tuple(sorted(c["counters"].items())),
                    names.get(c.get("attached_to"), ""),
                    c["power"],
                    c["toughness"],
                )
                for c in cards
            )
        )

    return Outcome(end_state(view), permanents(sides[0]), permanents(sides[1]))


def match_lines(graph: dict, rec: Recorded, lk: Lookups) -> Match:
    nodes = {n["id"]: n for n in graph["nodes"]}
    lists = (rec.lands, rec.creatures, rec.noncreatures, rec.spells)
    done = tuple(map(len, lists))

    def advance(used: Progress, name: str, among: tuple[int, ...]) -> Progress | None:
        hits = [i for i in among if used[i] < done[i] and lists[i][used[i]] == name]
        if len(hits) != 1:
            return None
        i = hits[0]
        return used[:i] + (used[i] + 1,) + used[i + 1 :]

    found: dict[tuple[Outcome, tuple[int, ...] | None], Line] = {}
    # Every consistent line that reaches a block declaration, whatever its end: the graph Task 4
    # searches first has the AI's blocks, so the real line's end may only match once the real
    # blocks are put in. The memo key includes the checkpoint, so none is skipped before it lands.
    checkpoints: dict[tuple[int, ...], None] = {}
    seen: set[tuple] = set()
    # Depth-first with an explicit stack, options pushed in reverse so the first path found is
    # Forge's order. The memo key leaves out the path: a merged node with the same progress has
    # the same future, which keeps stacked splits (payment variants) linear instead of exponential.
    stack: list[tuple[int, tuple[int, ...], Progress, bool, tuple[int, ...] | None]] = [
        (graph["root"], (), (0, 0, 0, 0), False, None)
    ]
    while stack:
        nid, path, used, attacked, checkpoint = stack.pop()
        if (key := (nid, used, attacked, checkpoint)) in seen:
            continue
        seen.add(key)
        if checkpoint is not None:
            checkpoints.setdefault(checkpoint)
        node = nodes[nid]
        state = node["state"]
        if node["kind"] == "end":
            if used == done and (attacked or not rec.attackers) and end_state(state) == rec.end:
                line = Line(outcome(state, lk), path, checkpoint)
                found.setdefault((line.outcome, checkpoint), line)
            continue
        names = {
            c["id"]: view_name(c)
            for side in (state["expert"], state["opponent"])
            for zone in _ZONES
            for c in side.get(zone, ())
            if "name" in c
        }
        for o in reversed(node["options"]):
            label, step, now = o["label"], used, attacked
            action = label.get("action")
            if action == "play_land":
                step = advance(used, names[label["card"]], (0,))
            elif action == "cast":
                step = advance(used, label["face"], (1, 2, 3))
            elif "attackers" in label:
                if sorted(names[i] for i in label["attackers"]) != list(rec.attackers):
                    continue
                now = True
            if step is None:
                continue
            p = path + (o["index"],)
            child = nodes[o["child"]]
            # Attack triggers, casts and passes with something on the stack stay in the declare-
            # attackers step, so a line that acts before blocks gets its own block declaration.
            cp = checkpoint
            past = child["kind"] == "end" or child["phase"] in _PAST_ATTACKS
            if now and rec.attackers and cp is None and past:
                cp = p
            stack.append((o["child"], p, step, now, cp))

    return Match(tuple(found.values()), tuple(checkpoints))
