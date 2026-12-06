"""The expert's line and the opponent's real blocks, found by driving the Forge helper
(forge-helper/README.md: Graph, Block overrides).

Forge's AI blocks however it likes, but 17Lands records which attackers were blocked and by what. So
the graph with the AI's blocks only locates the block declarations (the checkpoints of lines that
agree with the record); `blocks` lists what the opponent could declare at each; and the graphs
rebuilt with the recorded-consistent blocks as overrides decide the turn. A turn is used only if all
of that leaves exactly one outcome (spec, Puzzle selection 3). The pinned graph then keeps the
recorded blocks only at the expert's own declaration: every other one gets the AI's, because the
real opponent never faced those boards (the site labels them simulated)."""

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field, replace
from typing import Any

from wtp.filters import Lookups
from wtp.forge import Helper, HelperError
from wtp.matching import (
    Line,
    Outcome,
    Recorded,
    blocks_consistent,
    card_names,
    chosen_colors,
    match_lines,
    outcome_differs,
    varying_colors,
)
from wtp.oracle import OracleCard, color_order
from wtp.slots import SLOT_ORDER, path_plays, play_slots

# Each hypothesis is one more graph; past this many the turn costs more than it is likely worth.
MAX_HYPOTHESES = 16


@dataclass(frozen=True)
class Verdict:
    reason: str
    outcome: Outcome | None
    path: tuple[int, ...]
    block_overrides: dict
    nodes: int
    root_options: int
    # The helper's reply the verdict came from: the batch rebuilds it in a fresh process to check
    # Forge replays it identically.
    graph: dict
    # Positions in `path` of decisions over guessed cards (sampled or hidden in the node's view):
    # the puzzle shows them but never grades them. Lines that differ only there differ in the
    # library or graveyards, which no Outcome holds, or in the hand, where `end_matches` keeps
    # only the line the record proves; so they never make a turn ambiguous.
    uncompared: tuple[int, ...] = ()
    # Some end on the turn's counted lines (the overridden lines on an attacking turn) that fit
    # the record otherwise was removed only by the logged trigger check, so the audit can look at
    # what that check decided.
    trigger_pruned: bool = False
    # `later_turns` when a later turn's record settled an ambiguous turn, `later_turns:<why>` when
    # it couldn't. `differs` is what the first two Outcomes of an ambiguous turn differ in, and
    # `kills` the later-turn evidence that removed hypotheses.
    detail: str | None = None
    differs: tuple[str, ...] | None = None
    kills: tuple[str, ...] = ()
    # The plays the expert held up going into the opponent's turn (they could make them there and
    # kept the mana to), as text; `None` means ungraded, `held_detail` saying why. `held_unpriced`
    # are plays the helper couldn't price, in neither list. Plan 4 grades only what this names and
    # treats every payment as ungraded.
    held_up: tuple[str, ...] | None = None
    held_unpriced: tuple[str, ...] = ()
    held_detail: str | None = None
    # Per position in `path` of a cast or activation, the timing slots it fits on any line that
    # fits the record (slots.play_slots), in SLOT_ORDER; only where that includes the pinned
    # line's own slot. `timing_conflicts` are the positions whose set lacks it (the log's order
    # filter cut the pinned line's own slot): left out of `timing`, listed for the audit.
    # `order_narrowed` are the positions the order filter made smaller; it hasn't been measured,
    # so the audit looks at these first.
    timing: tuple[tuple[int, tuple[str, ...]], ...] = ()
    timing_conflicts: tuple[int, ...] = ()
    order_narrowed: tuple[int, ...] = ()
    # A land's "choose a color" is given, never graded: `color_given` lists each such land on the
    # pinned board with the color the expert's line needs and whether the record settled it
    # (exactly one color fit), else it is the most realistic of those that fit. For a land in
    # play the start `position` is the color's own; for one played this turn `choice_overrides`
    # names the color the graph, `blocks` and the verification must all be asked with.
    position: dict | None = None
    choice_overrides: dict = field(default_factory=dict)
    color_given: tuple[dict, ...] = ()
    # The defender maps that fit the record, `{attacker ID: planeswalker ID | "player"}` in the
    # pinned graph's IDs, one per option of the attack node whose map some line on the pinned
    # Outcome has; empty when the record leaves one map (17Lands records the attackers, not what
    # they attacked).
    attack_at: tuple[dict, ...] = ()


# Decides between a turn's Outcomes from the turns after it, replaying from `position` (the color
# roots' start that was tried) and, when a color was fixed, with it as `choice=`: the settled
# Outcome or why not, and the kills that decided it.
Settle = Callable[..., tuple[Outcome | str, tuple[str, ...]]]


# Before the main phase the puzzle has no position to show; in these steps the helper stops only
# for real decisions (triggers), never for priority.
_BEFORE_MAIN = frozenset({"UNTAP", "UPKEEP", "DRAW"})
# forge-helper's label fields that hold card IDs (EnumeratingController.CARD_FIELDS, and the
# `blocks` labels). `assign` and `blocks` are keyed by ID; `assign`'s values are damage.
_ID_FIELDS = ("card", "targets", "cards", "top", "bottom", "graveyard", "attackers", "order")


def label_ids(label: dict) -> set[int]:
    ids: set[int] = set()

    def walk(v: Any) -> None:
        if isinstance(v, int) and not isinstance(v, bool):
            ids.add(v)
        elif isinstance(v, list):
            for x in v:
                walk(x)
        elif isinstance(v, dict):
            walk(v.get("card"))  # an `order` entry

    for k in _ID_FIELDS:
        walk(label.get(k))
    for k in ("assign", "blocks", "at"):
        for key, v in label.get(k, {}).items():
            if key.isdigit():
                ids.add(int(key))
            if k != "assign":  # `at` and `blocks` map an attacker to IDs
                walk(v)
    return ids


def _uncompared(graph: dict, path: tuple[int, ...]) -> tuple[int, ...]:
    nodes = {n["id"]: n for n in graph["nodes"]}
    node, out = nodes[graph["root"]], []
    for i, index in enumerate(path):
        view = node["state"]
        guessed = {
            c["id"]
            for side in (view["expert"], view["opponent"])
            for zone in ("hand", "battlefield", "graveyard", "exile", "library")
            for c in side.get(zone, ())
            if c.get("sampled") or c.get("hidden")
        }
        if any(label_ids(o["label"]) & guessed for o in node["options"]):
            out.append(i)
        node = nodes[next(o["child"] for o in node["options"] if o["index"] == index)]
    return tuple(out)


def _xs(nodes: dict, root: int, line: Line) -> tuple[int, ...]:
    """The X values the line announces, in order: the same X in another play order is no second X,
    and a line that never announces one is none either."""
    node, xs = nodes[root], []
    for index in line.path:
        taken = next(o for o in node["options"] if o["index"] == index)
        if "x" in taken["label"]:
            xs.append(taken["label"]["n"])
        node = nodes[taken["child"]]
    return tuple(xs)


def _other_x_fits(graph: dict, line: Line, rec: Recorded, lk: Lookups) -> bool:
    """Whether a different X also ends on the record with the line's Outcome. `match_lines` keeps
    one line per Outcome, and an X that changes nothing the record shows (lands paid aren't
    recorded) would otherwise pass for the expert's, so the chosen X is taken out and the graph
    matched again. An X that changes the end board is a second Outcome, which already makes the
    turn ambiguous."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    node = nodes[graph["root"]]
    for index in line.path:
        taken = next(o for o in node["options"] if o["index"] == index)
        if "x" in taken["label"]:
            rest = [
                {**n, "options": [o for o in n["options"] if o is not taken]} if n is node else n
                for n in graph["nodes"]
            ]
            m = match_lines({**graph, "nodes": rest}, rec, lk)
            same = (o for o in m.lines if o.outcome == line.outcome)
            mine = _xs(nodes, graph["root"], line)
            if any(xs and xs != mine for o in same if (xs := _xs(nodes, graph["root"], o))):
                return True
        node = nodes[taken["child"]]
    return False


def _graph(
    helper: Helper,
    position: dict,
    seed: int,
    max_nodes: int,
    choice: dict | None = None,
    **overrides: Any,
) -> dict:
    if choice:
        overrides["choice_overrides"] = choice
    return helper.request("graph", position=position, seed=seed, max_nodes=max_nodes, **overrides)


def _verdict(
    reason: str,
    graph: dict,
    line: Line | None = None,
    overrides: dict | None = None,
    pruned: bool = False,
    detail: str | None = None,
    differs: tuple[str, ...] | None = None,
    kills: tuple[str, ...] = (),
) -> Verdict:
    return Verdict(
        reason,
        line.outcome if line else None,
        line.path if line else (),
        overrides or {},
        len(graph["nodes"]),
        graph["root_options"],
        graph,
        _uncompared(graph, line.path) if line else (),
        pruned,
        detail,
        differs,
        kills,
    )


def _stopped(graph: dict) -> Verdict | None:
    if graph["status"] == "complete":
        return None
    why = graph["status"] if graph["status"] == "too_large" else f"unsupported:{graph['reason']}"
    return _verdict(why, graph)


def _narrow(
    helper: Helper,
    position: dict,
    seed: int,
    max_nodes: int,
    line: Line,
    graph: dict,
    hyp: dict,
    block_key: dict[tuple[int, ...], str],
    rec: Recorded,
    lk: Lookups,
    choice: dict | None,
    others: Iterable[tuple[Line, dict]] = (),
) -> tuple[dict, dict] | Verdict:
    """Rebuild the graph with the recorded blocks at the pinned line's declaration only, and at
    that of each `others` line (the first line of every other accepted defender map): a solver
    who picks an equally correct defender still meets the recorded blocks. Option indices depend
    on the position alone and nothing before the checkpoint sees an override, so the path
    survives; the match checks it anyway. `uncompared` may change, since a merged node's view
    comes from the first path found."""
    if not hyp:
        return graph, hyp
    key = block_key[line.checkpoint or ()]
    one = {key: hyp[key]}
    for ln, h in others:
        k = block_key[ln.checkpoint or ()]
        one.setdefault(k, h[k])
    if hyp == one:
        return graph, hyp
    g = _graph(helper, position, seed, max_nodes, choice, block_overrides=one)
    if stop := _stopped(g):
        return stop
    kept = match_lines(g, rec, lk).lines
    if any(ln.path == line.path and ln.outcome == line.outcome for ln in kept):
        return g, one
    return _verdict("blocks_rebuild", g)


def _attack_option(nodes: dict, graph: dict, path: tuple[int, ...]) -> tuple[dict, dict] | None:
    """The attack node on `path` and the option the path takes there."""
    node = nodes[graph["root"]]
    for index in path:
        o = next(o for o in node["options"] if o["index"] == index)
        if "attackers" in o["label"]:
            return node, o
        node = nodes[o["child"]]
    return None


def _at_map(names: dict[int, str], label: dict) -> tuple:
    """An attack as (attacker name, defender) pairs, the defender a planeswalker's ID or 0 for
    the player: same-name attackers are interchangeable, so which goes where is no difference."""
    at = label.get("at", {})
    return tuple(sorted((names[a], at.get(str(a), 0)) for a in label["attackers"]))


def _attack_maps(
    found: list[tuple[Line, dict, dict]], outcomes: frozenset[Outcome], rec: Recorded
) -> dict[tuple, tuple[Line, dict]]:
    """Each defender map of the lines ending on `outcomes`, with the first line carrying it and
    its overrides; callers put the pinned line first. Lines that differ in the map alone share an
    Outcome (`match_lines` keeps them apart by checkpoint), so the record's fit is read off the
    lines: no map is evidence on its own."""
    maps: dict[tuple, tuple[Line, dict]] = {}
    nodes: dict[int, dict] = {}
    for ln, g, hyp in found if rec.attackers else ():
        if ln.outcome in outcomes:
            index = nodes.setdefault(id(g), {n["id"]: n for n in g["nodes"]})
            if hit := _attack_option(index, g, ln.path):
                maps.setdefault(_at_map(card_names(hit[0]["state"]), hit[1]["label"]), (ln, hyp))
    return maps


def _with_attack_at(v: Verdict, maps: dict[tuple, tuple[Line, dict]]) -> Verdict:
    """`v` with each option of its attack node whose map fits the record, in that graph's IDs.
    Counted at the node: a map whose line reached another attack node (a different earlier play)
    has no option here, and one entry alone would tell the site the record left defenders open."""
    if len(maps) < 2:
        return v
    nodes = {n["id"]: n for n in v.graph["nodes"]}
    node = _attack_option(nodes, v.graph, v.path)[0]  # type: ignore[index]
    names = card_names(node["state"])
    at = tuple(
        {str(a): o["label"].get("at", {}).get(str(a), "player") for a in o["label"]["attackers"]}
        for o in node["options"]
        if "attackers" in o["label"] and _at_map(names, o["label"]) in maps
    )
    return replace(v, attack_at=at) if len(at) > 1 else v


def _counter_target(found: list[tuple[Line, dict, dict]], outcomes: list[Outcome]) -> int | None:
    """The position where the first lines of all `outcomes` part, when they differ only in where a
    +1/+1 counter went (`counters`, and `power` with it): one graph, paths of one length that
    differ from the first's at one and the same position, a decision that isn't priority or
    attackers. `None` otherwise: a priority or attack split is a real choice, not a target."""
    if any(outcome_differs(outcomes[0], o) - {"counters", "power"} for o in outcomes[1:]):
        return None
    (line, graph, _), *others = (next(f for f in found if f[0].outcome == o) for o in outcomes)
    parts = set()
    for ln, g, _ in others:
        if g is not graph or len(ln.path) != len(line.path):
            return None
        parts.add(
            tuple(i for i, (a, b) in enumerate(zip(line.path, ln.path, strict=True)) if a != b)
        )
    if len(parts) != 1 or len(position := parts.pop()) != 1:
        return None
    nodes = {n["id"]: n for n in graph["nodes"]}
    node = nodes[graph["root"]]
    for index in line.path[: position[0]]:
        node = nodes[next(o["child"] for o in node["options"] if o["index"] == index)]
    return None if node["kind"] in ("priority", "attackers") else position[0]


def _with_timing(
    v: Verdict,
    graphs: list[tuple[dict, Callable[[tuple[int, ...] | None], bool]]],
    outcomes: frozenset[Outcome],
    rec: Recorded,
    lk: Lookups,
) -> Verdict:
    """`v` with its timing. `graphs` are the graphs whose lines count, each with the checkpoints
    that count in it. Positions come from the pinned path on `v.graph`, and a play's slots are
    the union over every counted graph, so a pinned line is never judged by a narrower set than
    the lines it competed with. Never changes the pin."""
    sets: dict[bool, dict[tuple, set[str]]] = {True: {}, False: {}}
    for g, counts in graphs:
        # Without a log the order filter has nothing to filter, so one pass serves both.
        for ordered in (True, False) if rec.log else (True,):
            for play, slots in play_slots(g, rec, lk, outcomes, counts, ordered).items():
                sets[ordered].setdefault(play, set()).update(slots)
    if not rec.log:
        sets[False] = sets[True]
    timing, conflicts, narrowed = [], [], []
    for i, step in enumerate(path_plays(v.graph, v.path, rec, lk)):
        if step is None or step[1] not in SLOT_ORDER:
            continue
        play, own = step
        fit = sets[True].get(play, set())
        if len(fit) < len(sets[False].get(play, ())):
            narrowed.append(i)
        if own in fit:
            timing.append((i, tuple(s for s in SLOT_ORDER if s in fit)))
        else:
            conflicts.append(i)
    return replace(
        v, timing=tuple(timing), timing_conflicts=tuple(conflicts), order_narrowed=tuple(narrowed)
    )


def _offered_colors(graph: dict) -> set[str]:
    return {
        o["label"]["color"] for n in graph["nodes"] if n["kind"] == "color" for o in n["options"]
    }


def _given_in_play(
    color_roots: tuple[tuple[str, dict], ...], start: dict, root: dict, color: str, recorded: bool
) -> tuple:
    """The land whose color the roots differ by, else every land holding `color`, as ids of the
    pinned graph's `root` view: the puzzle and site use Forge's ids, and Forge renumbers the
    position's cards. A land is found by side, name and the color it holds at `start`; two that
    share all three are interchangeable to the player."""
    views = [p for _, p in color_roots]
    ids = varying_colors(views)[:1] or [i for i, c in chosen_colors(views[0]).items() if c == color]

    def lands(state: dict) -> dict[int, tuple]:
        held = chosen_colors(state)
        return {
            c["id"]: (side, c.get("name"), held[c["id"]])
            for side in ("expert", "opponent")
            for c in state[side]["battlefield"]
            if c["id"] in held
        }

    wanted = {k for i, k in lands(start).items() if i in ids}
    found = sorted(i for i, k in lands(root).items() if k in wanted)
    return tuple({"card": i, "color": color, "recorded": recorded} for i in found)


def _given_played(v: Verdict) -> tuple[dict, ...]:
    """The lands that took a color along the pinned path. Never recorded: only the first color
    that fit was kept, so the others weren't asked."""
    nodes = {n["id"]: n for n in v.graph["nodes"]}
    node = nodes[v.graph["root"]]
    before = chosen_colors(node["state"])
    for index in v.path:
        node = nodes[next(o["child"] for o in node["options"] if o["index"] == index)]
    return tuple(
        {"card": i, "color": c, "recorded": False}
        for i, c in chosen_colors(node["state"]).items()
        if before.get(i) != c
    )


def expert_line(
    helper: Helper,
    position: dict,
    rec: Recorded,
    lk: Lookups,
    seed: int,
    max_nodes: int,
    settle: Settle | None = None,
    color_roots: tuple[tuple[str, dict], ...] = (),
    deck: Iterable[OracleCard] = (),
) -> Verdict:
    """The expert's line from `position`. The color a land chose is never graded, so it is chosen
    here: of the colors the record leaves, the first (in `color_order`) under which the expert's
    real line fits. A land in play has `color_roots` (history.Rebuilt), each color's start, and all
    are tried so the verdict can say whether exactly one fit; one played this turn offers its
    colors in the graph, and each is tried as an override until one fits, with `deck` for the
    order. No color fitting leaves the first's reason."""
    if not color_roots:
        return _turn(helper, position, rec, lk, seed, max_nodes, settle, tuple(deck))
    runs = [
        (c, p, _turn(helper, p, rec, lk, seed, max_nodes, settle, tuple(deck)))
        for c, p in color_roots
    ]
    fits = [(c, p, v) for c, p, v in runs if v.reason == "pinned"]
    if not fits:
        return runs[0][2]
    color, start, v = fits[0]
    return replace(
        v,
        position=start,
        color_given=_given_in_play(
            color_roots,
            start,
            next(n["state"] for n in v.graph["nodes"] if n["id"] == v.graph["root"]),
            color,
            len(fits) == 1,
        ),
    )


def _turn(
    helper: Helper,
    position: dict,
    rec: Recorded,
    lk: Lookups,
    seed: int,
    max_nodes: int,
    settle: Settle | None,
    deck: tuple[OracleCard, ...],
    choice: dict | None = None,
) -> Verdict:
    # A record that can't be replayed (an activation that may have been a trigger) could pin a
    # wrong line, since the end board can't tell them apart; no graph is worth building for it.
    if rec.rejected:
        return _verdict(rec.rejected, {"nodes": [], "root_options": 0})
    ai = _graph(helper, position, seed, max_nodes, choice)
    # Before the size stop: a land in hand multiplies the unoverridden graph by its colors, and an
    # overridden one has no such decision, so a color is never why a turn is rejected.
    if choice is None and (offered := _offered_colors(ai)):
        tried = []
        for color in color_order(offered, deck):
            v = _turn(helper, position, rec, lk, seed, max_nodes, settle, deck, {"color": color})
            if v.reason == "pinned":
                return replace(v, choice_overrides={"color": color}, color_given=_given_played(v))
            tried.append(v)
        return tried[0]
    if stop := _stopped(ai):
        return stop
    if any(n.get("phase") in _BEFORE_MAIN for n in ai["nodes"]):
        return _verdict("upkeep_decision", ai)
    first = match_lines(ai, rec, lk)
    # Only ends on lines that can count may label the turn: on an attacking turn the AI's blocks
    # are a guess, so only the override graphs' overridden lines count, as for `found`.
    pruned = not rec.attackers and bool(first.unfired)
    block_key: dict[tuple[int, ...], str] = {}
    found: list[tuple[Line, dict, dict]] = []  # line, its graph, that graph's overrides
    # The graphs whose lines `found` counts, each with the checkpoints that count in it.
    counted: list[tuple[dict, Callable[[tuple[int, ...] | None], bool]]] = []
    if not rec.attackers:
        found = [(ln, ai, {}) for ln in first.lines]
        counted = [(ai, lambda cp: True)]
    else:
        if not first.checkpoints:
            return _verdict("no_match", ai)
        options: dict[str, list[dict]] = {}
        for cp in first.checkpoints:
            try:
                reply = helper.request(
                    "blocks", position=position, seed=seed, path=list(cp),
                    **({"choice_overrides": choice} if choice else {}),
                )  # fmt: skip
            except HelperError as e:
                # A dead helper is the batch's problem (it restarts it), not this turn's verdict.
                if e.code == "helper_died":
                    raise
                return _verdict(f"blocks:{e.code}", ai)
            fp = block_key[cp] = reply["block_key"]
            # Lines reaching one declaration, or differing only in which lands are tapped, share
            # its key: same assignments.
            names = card_names(reply["state"])
            options.setdefault(
                fp, [a for a in reply["assignments"] if blocks_consistent(a, names, rec)]
            )
        options = {fp: a for fp, a in options.items() if a}
        if not options:
            return _verdict("no_consistent_blocks", ai)
        n = max(map(len, options.values()))
        if n > MAX_HYPOTHESES:
            return _verdict("too_many_block_hypotheses", ai)
        # A line passes one block declaration, so pairing the k-th choices across block keys
        # tests every choice for every line in `n` graphs instead of their product.
        for k in range(n):
            hyp = {fp: a[k] if k < len(a) else a[0] for fp, a in options.items()}
            g = _graph(helper, position, seed, max_nodes, choice, block_overrides=hyp)
            if stop := _stopped(g):
                return stop
            m = match_lines(g, rec, lk)
            # A line whose checkpoint is unknown or got no override was blocked by the AI.
            found += [(ln, g, hyp) for ln in m.lines if block_key.get(ln.checkpoint or ()) in hyp]
            pruned = pruned or any(block_key.get(cp or ()) in hyp for cp in m.unfired)
            # Bound now: each graph counts the checkpoints of its own overrides.
            counted.append((g, lambda cp, hyp=hyp: block_key.get(cp or ()) in hyp))
    outcomes = list(dict.fromkeys(ln.outcome for ln, _, _ in found))
    if not outcomes:
        return _verdict("trigger_unfired" if pruned else "no_match", ai, pruned=pruned)
    if len(outcomes) > 1:
        differs = tuple(sorted(outcome_differs(*outcomes[:2])))
        if settle is None:
            return _verdict("ambiguous", ai, pruned=pruned, differs=differs)
        settled, kills = settle(
            position, frozenset(outcomes), **({"choice": choice} if choice else {})
        )
        if (
            settled == "several"
            and not kills
            and (at := _counter_target(found, outcomes)) is not None
        ):
            # The record can't say which creature got the counter, and the lines parting there
            # differ in nothing else: pin the first, show the counter target without grading it.
            ln, g, hyp = found[0]
            maps = _attack_maps(found, frozenset(outcomes), rec)
            narrowed = _narrow(
                helper, position, seed, max_nodes, ln, g, hyp, block_key, rec, lk, choice,
                maps.values(),
            )  # fmt: skip
            if isinstance(narrowed, Verdict):
                return narrowed
            g, hyp = narrowed
            v = _verdict("pinned", g, ln, hyp, pruned, "counter_fallback:several", differs, kills)
            v = _with_attack_at(v, maps)
            v = replace(v, uncompared=tuple(sorted({*v.uncompared, at})))
            # The outcomes differ only in where the counter went and all fit the record.
            return _with_timing(v, counted, frozenset(outcomes), rec, lk)
        if isinstance(settled, str):
            detail = f"later_turns:{settled}"
            return _verdict(
                "ambiguous", ai, pruned=pruned, detail=detail, differs=differs, kills=kills
            )
        ln, g, hyp = next(f for f in found if f[0].outcome == settled)
        if _other_x_fits(g, ln, rec, lk):
            return _verdict("ambiguous_x", ai, pruned=pruned, differs=differs, kills=kills)
        maps = _attack_maps([(ln, g, hyp), *found], frozenset({settled}), rec)
        narrowed = _narrow(
            helper, position, seed, max_nodes, ln, g, hyp, block_key, rec, lk, choice,
            maps.values(),
        )  # fmt: skip
        if isinstance(narrowed, Verdict):
            return narrowed
        g, hyp = narrowed
        v = _verdict("pinned", g, ln, hyp, pruned, "later_turns", differs, kills)
        return _with_timing(_with_attack_at(v, maps), counted, frozenset({settled}), rec, lk)
    ln, g, hyp = found[0]
    if _other_x_fits(g, ln, rec, lk):
        return _verdict("ambiguous_x", ai, pruned=pruned)
    maps = _attack_maps(found, frozenset(outcomes), rec)
    narrowed = _narrow(
        helper, position, seed, max_nodes, ln, g, hyp, block_key, rec, lk, choice, maps.values()
    )
    if isinstance(narrowed, Verdict):
        return narrowed
    g, hyp = narrowed
    v = _with_attack_at(_verdict("pinned", g, ln, hyp, pruned), maps)
    return _with_timing(v, counted, frozenset(outcomes), rec, lk)
