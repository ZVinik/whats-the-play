"""Command line: `python -m wtp fetch|candidates|show|forge-coverage|expert-lines|history
--set SET`, and `python -m wtp graph POSITION_JSON --seed N`, and
`python -m wtp grade --puzzles DIR`, and `python -m wtp publish`, and
`python -m wtp remove-worktree PATH`. The set is always an argument; nothing here knows any
particular set."""

import argparse
import io
import json
import re
import shutil
import statistics
import sys
from collections import Counter
from contextlib import closing
from itertools import islice
from pathlib import Path

from wtp import paths
from wtp.candidates import find_candidates, write_candidates
from wtp.cards import CardDb
from wtp.fetch import NotPublished, fetch_17lands, fetch_scryfall
from wtp.forge import (
    ForgeHelper,
    HelperError,
    build_graph,
    missing_cards,
)
from wtp.grade import Grade, grade_puzzle, with_grade
from wtp.held import play_text
from wtp.oracle import OracleDb
from wtp.position import VERIFIED_LAYOUTS
from wtp.puzzle import PuzzleError, add_held, build_puzzle
from wtp.runs import expert_lines_command, history_command, lookups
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


def _show(args: argparse.Namespace) -> int:
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")  # card names like Fíli on Windows consoles
    lk = lookups(args)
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
    lk = lookups(args)
    funnel: Counter[str] = Counter()
    out_dir = paths.candidates_dir(d)
    with closing(find_candidates(paths.replay_file(args.set, d), args.set, lk, funnel)) as cands:
        write_candidates(islice(cands, args.limit), out_dir / f"{args.set}.jsonl")
    report = json.dumps(dict(funnel), indent=2, sort_keys=True)
    (out_dir / f"{args.set}-funnel.json").write_text(report + "\n", encoding="utf-8")
    print(report)
    return 0


def _forge_coverage(args: argparse.Namespace) -> int:
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")  # card names like Fíli on Windows consoles
    cards = CardDb.from_csv(paths.cards_csv(args.data_dir)).set_cards(args.set)
    oracle = OracleDb.from_jsonl_gz(paths.oracle_file(args.data_dir))
    names = sorted({c.name for c in cards})
    with ForgeHelper() as helper:
        missing = missing_cards(helper, names)
    print(f"{len(missing)} of {len(names)} cards missing from Forge")
    for name in missing:
        print(name)
    # A set's new multi-face mechanic shows up here before a run rejects its turns by layout.
    layouts: dict[str, set[str]] = {}
    for name in names:
        if (o := oracle.get(name)) is not None and len(o.faces) > 1:
            layouts.setdefault(o.layout, set()).add(o.name)
    print(f"{len(layouts)} multi-face layouts; turns with an unverified one are rejected")
    for layout, cards_of in sorted(layouts.items()):
        flag = "" if layout in VERIFIED_LAYOUTS else " (unverified)"
        print(f"{layout}{flag}: {', '.join(sorted(cards_of))}")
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


def _write_lf(path: Path, value: object) -> None:
    # Bytes, so Windows doesn't turn the repo's LF into CRLF.
    path.write_bytes((json.dumps(value) + "\n").encode())


def _price_ends(helper, row: dict, graph: dict) -> dict[int, tuple[list[str], list[str]] | None]:
    """The plays held up at each end node, or None where the helper's answer can't be trusted.
    A dead helper propagates: the caller skips the puzzle rather than ship it half priced."""
    ov = row["block_overrides"] or None
    choice = row.get("choice_overrides") or None
    held: dict[int, tuple[list[str], list[str]] | None] = {}
    for end in (n for n in graph["nodes"] if n["kind"] == "end"):
        try:
            r = helper.request(
                "step", position=row["position"], seed=row["seed"], path=end["path"],
                held_up=True, **({"block_overrides": ov} if ov else {}),
                **({"choice_overrides": choice} if choice else {}),
            )  # fmt: skip
        except HelperError as e:
            if e.code == "helper_died":
                raise
            held[end["id"]] = None
            continue
        h = r["held_up"]
        if r["fingerprint"] != end["fingerprint"] or isinstance(h, str):
            held[end["id"]] = None
        else:
            held[end["id"]] = (
                sorted(play_text(p) for p in h["plays"]),
                sorted(play_text(p) for p in h["unpriced"]),
            )
    return held


def _puzzles(args: argparse.Namespace) -> int:
    rows = [json.loads(line) for line in args.rows.read_text("utf-8").splitlines() if line.strip()]
    rows = sorted(
        (r for r in rows if r["reason"] == "pinned"), key=lambda r: (r["game_key"], r["turn"])
    )
    ids_file = paths.puzzles_dir(args.data_dir) / f"{args.set}-ids.json"
    # The game-key map stays under data/: published files must not link a puzzle to a game.
    ids: dict[str, str] = json.loads(ids_file.read_text("utf-8")) if ids_file.exists() else {}
    oracle = OracleDb.from_jsonl_gz(paths.oracle_file(args.data_dir))
    args.out.mkdir(parents=True, exist_ok=True)
    rows = rows[: args.limit]
    # Numbered from the highest, so IDs never change or get reused. All are assigned and saved
    # before any build: a crash mid-run must not leave written files whose IDs the map forgot.
    for row in rows:
        key = f"{row['game_key']}:{row['turn']}"
        if key not in ids:
            top = max((int(i.rsplit("-", 1)[1]) for i in ids.values()), default=0)
            ids[key] = f"{args.set}-{top + 1:03d}"
    ids_file.parent.mkdir(parents=True, exist_ok=True)
    _write_lf(ids_file, ids)
    for row in rows:
        pid = ids[f"{row['game_key']}:{row['turn']}"]
        try:
            graph = build_graph(
                row["position"],
                row["seed"],
                args.max_nodes,
                block_overrides=row["block_overrides"] or None,
                choice_overrides=row.get("choice_overrides") or None,
                verify=False,
                steps=True,  # the site plays each edge's events; expert-lines never needs them
                helper_factory=ForgeHelper,
            )
            # The node count is a cheap check that this graph is the one the row pinned.
            if graph["status"] != "complete" or len(graph["nodes"]) != row["nodes"]:
                raise PuzzleError(f"graph changed ({graph['status']}, {len(graph['nodes'])} nodes)")
            puzzle = build_puzzle(row, graph, oracle, pid)
            note = ""
            if args.held_up:
                with ForgeHelper() as helper:
                    held = _price_ends(helper, row, graph)
                add_held(puzzle, graph, held)
                unknown = sum(v is None for v in held.values())
                note = f", {len(held) - unknown} ends priced, {unknown} unknown"
        except (HelperError, PuzzleError) as e:
            print(f"{pid}: skipped: {e}", file=sys.stderr)
            continue
        _write_lf(args.out / f"{pid}.json", with_grade(puzzle, grade_puzzle(puzzle, oracle)))
        size = (args.out / f"{pid}.json").stat().st_size / 1024
        print(f"{pid}: {len(puzzle['nodes'])} nodes, {size:.0f} KB{note}")
    _write_index(args.out, [p.stem for p in args.out.glob("*.json") if p.name != "index.json"])
    return 0


def _write_index(folder: Path, ids: list[str]) -> None:
    # The one index writer (puzzles, grade, publish). Grades are read back from the files, since
    # the folder may hold files from earlier runs that lack one.
    index = [
        {"id": i, "grade": json.loads((folder / f"{i}.json").read_text("utf-8")).get("grade")}
        for i in sorted(ids)
    ]
    _write_lf(folder / "index.json", index)


def _publish(args: argparse.Namespace) -> int:
    hidden = json.loads(args.hidden.read_text("utf-8"))
    files = {p.stem: p for p in args.puzzles.glob("*.json") if p.name != "index.json"}
    if not files:
        print(f"publish: no puzzle files in {args.puzzles}", file=sys.stderr)
        return 1
    if unknown := sorted(set(hidden) - set(files)):
        print(f"publish: hidden ids with no puzzle file: {', '.join(unknown)}", file=sys.stderr)
        return 1
    # rmtree below must never reach the source: --out may not be --puzzles or any parent of it.
    src = args.puzzles.resolve()
    if args.out.resolve() in (src, *src.parents):
        print(f"publish: --out {args.out} would delete --puzzles {args.puzzles}", file=sys.stderr)
        return 1
    # A mistyped --out (site/src, docs) must not be wiped: only a folder of top-level puzzle JSON,
    # which is all a previous publish leaves, is replaced.
    if args.out.exists() and not all(
        p.is_file() and p.suffix == ".json" for p in args.out.iterdir()
    ):
        print(
            f"publish: --out {args.out} holds more than puzzle json; not replacing it",
            file=sys.stderr,
        )
        return 1
    kept = {i: files[i].read_bytes() for i in sorted(set(files) - set(hidden))}
    # A draft ID is 32 hex digits. Scryfall UUIDs are hyphenated, so their runs stay under 13.
    if leaky := [i for i, b in kept.items() if re.search(rb"[0-9a-fA-F]{32}", b)]:
        print(f"publish: possible 17Lands id in {', '.join(leaky)}", file=sys.stderr)
        return 1
    # Gitignored build output holding only what publish and Vite wrote, so a clean slate is safe
    # and no hidden or stale file can survive into a release.
    if args.out.exists():
        shutil.rmtree(args.out)
    args.out.mkdir(parents=True)
    for i, data in kept.items():
        (args.out / f"{i}.json").write_bytes(data)
    _write_index(args.out, list(kept))
    print(f"published {len(kept)} of {len(files)} puzzles ({len(hidden)} hidden) to {args.out}")
    return 0


def _bars(graded: list[tuple[int, int]]) -> list[str]:
    """PASS/FAIL for the design's calibration bars over (user grade, predicted) pairs. An empty
    group fails: a bar that nothing tests proves nothing."""
    high = [p for u, p in graded if u >= 3]
    twos = [p for u, p in graded if u == 2]
    ones = [p for u, p in graded if u == 1]

    def verdict(ok: bool, empty: bool) -> str:
        return "FAIL (no data)" if empty else "PASS" if ok else "FAIL"

    caught = ones.count(1)
    higher = bool(high and twos) and statistics.median(high) > statistics.median(twos)
    return [
        f"{verdict(1 not in high, not high)}: no puzzle the user graded 3+ predicted 1",
        f"{verdict(caught * 2 >= len(ones), not ones)}: at least half the user's 1s predicted 1"
        f" ({caught} of {len(ones)})",
        f"{verdict(higher, not (high and twos))}: user's 3+ median predicted grade is above the "
        "2s' median",
    ]


def _grade(args: argparse.Namespace) -> int:
    oracle = OracleDb.from_jsonl_gz(paths.oracle_file(args.data_dir))
    predicted: dict[str, Grade] = {}
    for path in sorted(args.puzzles.glob("*.json")):
        if path.name == "index.json":
            continue
        puzzle = json.loads(path.read_text("utf-8"))
        g = grade_puzzle(puzzle, oracle)
        _write_lf(path, with_grade(puzzle, g))
        predicted[puzzle["id"]] = g
        print(f"{puzzle['id']}: grade {g.grade} ({', '.join(g.why)})")
    _write_index(args.puzzles, list(predicted))
    if args.grades:
        given = json.loads(args.grades.read_text("utf-8"))
        both = {i: given[i] for i in predicted if i in given}
        print("puzzle  user  second  predicted  why")
        for i, v in both.items():
            print(f"{i}  {v['user']}  {v.get('second', '-')}  {predicted[i].grade}  "
                  f"{'; '.join(predicted[i].why)}")  # fmt: skip
        print(*_bars([(v["user"], predicted[i].grade) for i, v in both.items()]), sep="\n")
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
    lines = sub.add_parser("expert-lines", help="find sampled candidates' lines via Forge")
    lines.add_argument("--sample", type=int, default=50, help="how many candidate turns to run")
    lines.add_argument("--seed", type=int, default=1, help="seeds the sample, libraries and blocks")
    lines.add_argument("--simple-only", action="store_true", help="sample only simple candidates")
    lines.add_argument("--max-steps", type=int, default=3000, help="give up a turn past N steps")
    lines.add_argument("--max-nodes", type=int, default=1000, help="give up as too_large past N")
    lines.add_argument(
        "--jobs", type=int, default=1, help="games run at once, one Forge helper each"
    )
    lines.add_argument(
        "--turns", type=Path, help='run these turns, a JSON file {"game_key": [turn, ...]}'
    )
    lines.add_argument("--out", type=Path, help="write the rows here, not to the data dir")
    lines.set_defaults(run=expert_lines_command)
    hist = sub.add_parser("history", help="rebuild sampled candidates' game histories via Forge")
    hist.add_argument("--sample", type=int, default=50, help="how many candidate turns to run")
    hist.add_argument("--seed", type=int, default=1, help="seeds the sample and the libraries")
    hist.add_argument("--simple-only", action="store_true", help="sample only simple candidates")
    hist.add_argument("--max-steps", type=int, default=3000, help="give up a turn past N steps")
    hist.set_defaults(run=history_command)
    for p in (lines, hist):
        p.add_argument(
            "--game-seconds",
            type=float,
            default=1800,
            help="give up a game past N seconds of wall time",
        )
    for p in (fetch, cands, show, cover, lines, hist):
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
    puzzles = sub.add_parser("puzzles", help="write puzzle files for the site from pinned rows")
    puzzles.add_argument("--set", required=True, help="17Lands set code")
    puzzles.add_argument("--data-dir", type=Path, default=None, help="defaults to the repo's data/")
    puzzles.add_argument("--from", dest="rows", type=Path, required=True, help="expert-lines rows")
    puzzles.add_argument(
        "--out",
        type=Path,
        default=paths.repo_root() / "site" / "public" / "puzzles",
        help="where the site reads puzzles",
    )
    puzzles.add_argument("--max-nodes", type=int, default=1000, help="as expert-lines")
    puzzles.add_argument("--limit", type=int, default=None, help="build only the first N rows")
    puzzles.add_argument(
        "--held-up", action="store_true", help="price the plays held up at each end (starts Forge)"
    )
    puzzles.set_defaults(run=_puzzles)
    pub = sub.add_parser("publish", help="copy the kept puzzles into the site's build folder")
    pub.add_argument(
        "--puzzles",
        type=Path,
        default=paths.repo_root() / "site" / "public" / "puzzles",
        help="the full set of puzzle files",
    )
    pub.add_argument(
        "--hidden",
        type=Path,
        default=paths.repo_root() / "docs" / "publish" / "hidden.json",
        help="a JSON object {puzzle_id: reason} of puzzles to leave out",
    )
    pub.add_argument(
        "--out",
        type=Path,
        default=paths.repo_root() / "site" / "dist" / "puzzles",
        help="the build folder, emptied and rewritten",
    )
    pub.set_defaults(run=_publish)
    grade = sub.add_parser("grade", help="write each puzzle's predicted grade and the index")
    grade.add_argument("--data-dir", type=Path, default=None, help="defaults to the repo's data/")
    grade.add_argument("--puzzles", type=Path, required=True, help="a directory of puzzle files")
    grade.add_argument(
        "--grades", type=Path, default=None, help="the user's grades, to check the bars"
    )
    grade.set_defaults(run=_grade)
    rm = sub.add_parser("remove-worktree", help="remove a git worktree, refusing if it holds links")
    rm.add_argument("path", type=Path)
    rm.set_defaults(run=lambda a: remove_worktree(a.path))
    args = parser.parse_args(argv)
    return args.run(args)
