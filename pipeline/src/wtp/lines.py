"""The expert's line and the opponent's real blocks, found by driving the Forge helper
(forge-helper/README.md: Graph, Block overrides).

Forge's AI blocks however it likes, but 17Lands records which attackers were blocked and by what. So
the graph with the AI's blocks only locates the block declarations (the checkpoints of lines that
agree with the record); `blocks` lists what the opponent could declare at each; and the graphs
rebuilt with the recorded-consistent blocks as overrides decide the turn. A turn is used only if all
of that leaves exactly one outcome (spec, Puzzle selection 3)."""

from dataclasses import dataclass
from typing import Any

from wtp.filters import Lookups
from wtp.forge import HelperError
from wtp.matching import Line, Outcome, Recorded, match_lines, view_name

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


def _graph(helper: Any, position: dict, seed: int, max_nodes: int, **overrides: Any) -> dict:
    return helper.request("graph", position=position, seed=seed, max_nodes=max_nodes, **overrides)


def _verdict(
    reason: str, graph: dict, line: Line | None = None, overrides: dict | None = None
) -> Verdict:
    return Verdict(
        reason,
        line.outcome if line else None,
        line.path if line else (),
        overrides or {},
        len(graph["nodes"]),
        graph["root_options"],
        graph,
    )


def _stopped(graph: dict) -> Verdict | None:
    if graph["status"] == "complete":
        return None
    why = graph["status"] if graph["status"] == "too_large" else f"unsupported:{graph['reason']}"
    return _verdict(why, graph)


def _consistent(reply: dict, rec: Recorded) -> list[dict]:
    view = reply["state"]
    names = {
        c["id"]: view_name(c) for side in ("expert", "opponent") for c in view[side]["battlefield"]
    }
    keep = []
    for a in reply["assignments"]:
        blocks = {int(k): v for k, v in a["blocks"].items() if v}
        # One blocker can block several attackers; 17Lands lists it once.
        blockers = dict.fromkeys(b for bs in blocks.values() for b in bs)
        blocked = tuple(sorted(names[i] for i in blocks))
        if blocked == rec.blocked and tuple(sorted(names[b] for b in blockers)) == rec.blocking:
            keep.append(a)
    return keep


def expert_line(
    helper: Any, position: dict, rec: Recorded, lk: Lookups, seed: int, max_nodes: int
) -> Verdict:
    ai = _graph(helper, position, seed, max_nodes)
    if stop := _stopped(ai):
        return stop
    first = match_lines(ai, rec, lk)
    found: list[tuple[Line, dict, dict]] = []  # line, its graph, that graph's overrides
    if not rec.attackers:
        found = [(ln, ai, {}) for ln in first.lines]
    else:
        if not first.checkpoints:
            return _verdict("no_match", ai)
        options: dict[str, list[dict]] = {}
        fingerprint: dict[tuple[int, ...], str] = {}
        for cp in first.checkpoints:
            try:
                reply = helper.request("blocks", position=position, seed=seed, path=list(cp))
            except HelperError as e:
                # A dead helper is the batch's problem (it restarts it), not this turn's verdict.
                if e.code == "helper_died":
                    raise
                return _verdict(f"blocks:{e.code}", ai)
            fp = fingerprint[cp] = reply["fingerprint"]
            # Two lines reaching one declaration share it: same position, same assignments.
            options.setdefault(fp, _consistent(reply, rec))
        options = {fp: a for fp, a in options.items() if a}
        if not options:
            return _verdict("no_consistent_blocks", ai)
        n = max(map(len, options.values()))
        if n > MAX_HYPOTHESES:
            return _verdict("too_many_block_hypotheses", ai)
        # A line passes one block declaration, so pairing the k-th choices across fingerprints
        # tests every choice for every line in `n` graphs instead of their product.
        for k in range(n):
            hyp = {fp: a[k] if k < len(a) else a[0] for fp, a in options.items()}
            g = _graph(helper, position, seed, max_nodes, block_overrides=hyp)
            if stop := _stopped(g):
                return stop
            # A line whose checkpoint is unknown or got no override was blocked by the AI.
            found += [
                (ln, g, hyp)
                for ln in match_lines(g, rec, lk).lines
                if fingerprint.get(ln.checkpoint or ()) in hyp
            ]
    outcomes = {ln.outcome for ln, _, _ in found}
    if len(outcomes) != 1:
        return _verdict("ambiguous" if outcomes else "no_match", ai)
    ln, g, hyp = found[0]
    return _verdict("pinned", g, ln, hyp)
