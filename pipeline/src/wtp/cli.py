"""Command line: `python -m wtp fetch|candidates|show|forge-coverage --set SET`, and
`python -m wtp graph POSITION_JSON --seed N`, and `python -m wtp remove-worktree PATH`. The set
is always an argument; nothing here knows any particular set."""

import argparse
import io
import json
import sys
from collections import Counter
from contextlib import closing
from itertools import islice
from pathlib import Path

from wtp import paths
from wtp.candidates import Funnel, find_candidates, write_candidates
from wtp.cards import AbilityDb, CardDb
from wtp.fetch import NotPublished, fetch_17lands, fetch_scryfall
from wtp.filters import Lookups
from wtp.forge import ForgeHelper, HelperError, build_graph, missing_cards
from wtp.oracle import OracleDb
from wtp.viewer import describe, sample_turns
from wtp.worktree import remove_worktree


def _fetch(args: argparse.Namespace) -> int:
    try:
        fetch_17lands(args.set, args.data_dir, force=args.force)
    except NotPublished as e:
        print(e, file=sys.stderr)
        return 1
    fetch_scryfall(args.data_dir, force=args.force)
    return 0


def _lookups(args: argparse.Namespace) -> Lookups:
    d = args.data_dir
    return Lookups.load(
        args.set,
        CardDb.from_csv(paths.cards_csv(d)),
        AbilityDb.from_csv(paths.abilities_csv(d)),
        OracleDb.from_jsonl_gz(paths.oracle_file(d)),
    )


def _show(args: argparse.Namespace) -> int:
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")  # card names like Fíli on Windows consoles
    lk = _lookups(args)
    seen, sample = sample_turns(
        paths.replay_file(args.set, args.data_dir),
        args.set,
        lk,
        reason=args.reason,
        count=args.n,
        seed=args.seed,
        game_key=args.game,
        turn=args.turn,
    )
    print(f"{seen} matching turns; showing {len(sample)}")
    for game, n, verdict in sample:
        print(describe(game, n, lk, verdict))
    return 0


def _candidates(args: argparse.Namespace) -> int:
    d = args.data_dir
    lk = _lookups(args)
    funnel = Funnel(Counter())
    out_dir = paths.candidates_dir(d)
    with closing(find_candidates(paths.replay_file(args.set, d), args.set, lk, funnel)) as cands:
        write_candidates(islice(cands, args.limit), out_dir / f"{args.set}.jsonl")
    report = json.dumps(funnel.as_dict(), indent=2, sort_keys=True)
    (out_dir / f"{args.set}-funnel.json").write_text(report + "\n", encoding="utf-8")
    print(report)
    return 0


def _forge_coverage(args: argparse.Namespace) -> int:
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")  # card names like Fíli on Windows consoles
    cards = CardDb.from_csv(paths.cards_csv(args.data_dir)).set_cards(args.set)
    names = sorted({c.name for c in cards})
    with ForgeHelper() as helper:
        missing = missing_cards(helper, names)
    print(f"{len(missing)} of {len(names)} cards missing from Forge")
    for name in missing:
        print(name)
    return 1 if missing else 0


def _graph(args: argparse.Namespace) -> int:
    position = json.loads(args.position.read_text(encoding="utf-8"))
    try:
        graph = build_graph(
            position, args.seed, args.max_nodes, verify=args.verify, helper_factory=ForgeHelper
        )
    except HelperError as e:
        print(e, file=sys.stderr)
        return 1
    text = json.dumps(graph) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    reason = f" ({graph['reason']})" if graph["reason"] else ""
    print(
        f"{graph['status']}{reason}: {len(graph['nodes'])} nodes, "
        f"root_options {graph['root_options']}",
        file=sys.stderr,
    )
    return 0 if graph["status"] == "complete" else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wtp")
    sub = parser.add_subparsers(dest="command", required=True)
    fetch = sub.add_parser("fetch", help="download 17Lands and Scryfall data")
    fetch.add_argument("--force", action="store_true", help="re-download files already present")
    fetch.set_defaults(run=_fetch)
    cands = sub.add_parser("candidates", help="write candidate turns and the filter funnel")
    cands.add_argument("--limit", type=int, default=None, help="stop after N candidates")
    cands.set_defaults(run=_candidates)
    show = sub.add_parser("show", help="print sampled expert turns, readably, to check by hand")
    show.add_argument(
        "--reason",
        default="ok",
        help="ok (accepted), a reject reason from the funnel, or user_creature_tapped",
    )
    show.add_argument("--n", type=int, default=3, help="how many turns to show")
    show.add_argument("--seed", type=int, default=1, help="sampling seed")
    show.add_argument("--game", help="a game key (draft:match:game); needs --turn")
    show.add_argument("--turn", type=int, help="the user turn to show from --game")
    show.set_defaults(run=_show)
    cover = sub.add_parser("forge-coverage", help="list the set's cards Forge doesn't know")
    cover.set_defaults(run=_forge_coverage)
    for p in (fetch, cands, show, cover):
        p.add_argument("--set", required=True, help="17Lands set code")
        p.add_argument("--data-dir", type=Path, default=None, help="defaults to the repo's data/")
    graph = sub.add_parser("graph", help="build the expert's turn graph for a position, via Forge")
    graph.add_argument("position", type=Path, help="a position JSON file (forge-helper/README.md)")
    graph.add_argument("--seed", type=int, required=True, help="seeds the opponent's blocks")
    graph.add_argument("--max-nodes", type=int, default=5000, help="give up as too_large past N")
    graph.add_argument("--out", type=Path, default=None, help="write here instead of stdout")
    graph.add_argument(
        "--no-verify", dest="verify", action="store_false", help="skip the second-process check"
    )
    graph.set_defaults(run=_graph)
    rm = sub.add_parser("remove-worktree", help="remove a git worktree, refusing if it holds links")
    rm.add_argument("path", type=Path)
    rm.set_defaults(run=lambda a: remove_worktree(a.path))
    args = parser.parse_args(argv)
    return args.run(args)
