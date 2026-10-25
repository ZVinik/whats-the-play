"""Command line: `python -m wtp fetch|candidates --set SET`. The set is always an argument; nothing
here knows any particular set."""

import argparse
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
from wtp.oracle import OracleDb


def _fetch(args: argparse.Namespace) -> int:
    try:
        fetch_17lands(args.set, args.data_dir, force=args.force)
    except NotPublished as e:
        print(e, file=sys.stderr)
        return 1
    fetch_scryfall(args.data_dir, force=args.force)
    return 0


def _candidates(args: argparse.Namespace) -> int:
    d = args.data_dir
    lk = Lookups.load(
        args.set,
        CardDb.from_csv(paths.cards_csv(d)),
        AbilityDb.from_csv(paths.abilities_csv(d)),
        OracleDb.from_jsonl_gz(paths.oracle_file(d)),
    )
    funnel = Funnel(Counter())
    out_dir = paths.candidates_dir(d)
    with closing(find_candidates(paths.replay_file(args.set, d), args.set, lk, funnel)) as cands:
        write_candidates(islice(cands, args.limit), out_dir / f"{args.set}.jsonl")
    report = json.dumps(funnel.as_dict(), indent=2, sort_keys=True)
    (out_dir / f"{args.set}-funnel.json").write_text(report + "\n", encoding="utf-8")
    print(report)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wtp")
    sub = parser.add_subparsers(dest="command", required=True)
    fetch = sub.add_parser("fetch", help="download 17Lands and Scryfall data")
    fetch.add_argument("--force", action="store_true", help="re-download files already present")
    fetch.set_defaults(run=_fetch)
    cands = sub.add_parser("candidates", help="write candidate turns and the filter funnel")
    cands.add_argument("--limit", type=int, default=None, help="stop after N candidates")
    cands.set_defaults(run=_candidates)
    for p in (fetch, cands):
        p.add_argument("--set", required=True, help="17Lands set code")
        p.add_argument("--data-dir", type=Path, default=None, help="defaults to the repo's data/")
    args = parser.parse_args(argv)
    return args.run(args)
