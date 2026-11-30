"""Command line: `python -m wtp fetch|candidates|show|forge-coverage|expert-lines|history
--set SET`, and `python -m wtp graph POSITION_JSON --seed N`, and
`python -m wtp grade --puzzles DIR`, and `python -m wtp publish`, and
`python -m wtp remove-worktree PATH`. The set is always an argument; nothing here knows any
particular set."""

import argparse
import io
import json
import random
import re
import shutil
import statistics
import sys
import threading
import time
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from contextlib import closing
from dataclasses import asdict, replace
from itertools import islice
from pathlib import Path
from types import SimpleNamespace

from wtp import paths
from wtp.candidates import Funnel, find_candidates, write_candidates
from wtp.cards import AbilityDb, CardDb
from wtp.fetch import NotPublished, fetch_17lands, fetch_scryfall
from wtp.filters import Lookups
from wtp.forge import (
    ForgeHelper,
    HelperError,
    TooSlow,
    build_graph,
    deadline,
    missing_cards,
    without_envelope,
)
from wtp.grade import Grade, grade_puzzle, with_grade
from wtp.history import (
    PICKED,
    Held,
    Rebuilt,
    _play_text,
    deck_cards,
    rebuild_game,
    settle_mana,
    settle_outcomes,
)
from wtp.lines import expert_line
from wtp.matching import recorded_turn
from wtp.oracle import OracleDb
from wtp.position import VERIFIED_LAYOUTS, rebuilt_gaps
from wtp.puzzle import PuzzleError, add_held, build_puzzle
from wtp.replay import Game, iter_games, previous_turn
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


def _blank_row(key: str, n: int, seed: int) -> dict:
    """An expert-lines row for a turn that never reached Forge; the caller adds the reason."""
    row = {"game_key": key, "turn": n, "seed": seed, "position": None, "block_overrides": {}}
    row |= {
        "choice_overrides": {},
        "color_given": [],
        "gaps": [],
        "histories": 0,
        "history_turns": 0,
        "history_steps": 0,
    }
    row |= {
        "history_kills": [],
        "trigger_pruned": False,
        "detail": None,
        "differs": [],
        "kills": [],
        "held_up": None,
        "held_unpriced": [],
        "held_detail": None,
        "history_detail": None,
        "timing": {},
        "timing_conflicts": [],
        "order_narrowed": [],
    }
    return row | {"end": None, "path": [], "uncompared": [], "nodes": 0, "root_options": 0,
                  "seconds": 0.0}  # fmt: skip


def _expert_turn(
    helper: ForgeHelper, game: Game, n: int, r: Rebuilt, lk: Lookups, args: argparse.Namespace
) -> dict:
    """One expert-lines row from turn `n`'s rebuild, less its seconds. A helper error is the
    turn's reason; the caller restarts a dead helper."""
    row = _blank_row(game.meta.key, n, args.seed)
    row |= {"histories": r.histories, "history_turns": r.turns, "history_steps": r.steps}
    # The rebuild's own detail stays apart from the verdict's, so a history settled by later turns
    # and then pinned is still visible to the audit.
    row |= {"history_kills": list(r.kills), "history_detail": r.detail}
    if r.position is None:
        if r.reason == "too_slow":
            row |= _board(game, n)
        return row | {"reason": r.reason, "detail": r.detail, "differs": list(r.differs or ())}
    position = r.position
    # The position is kept even when a gap rejects it, so a reject can be opened and looked at.
    gaps = rebuilt_gaps(game, n, position, lk, picked=r.detail == PICKED)
    row |= {"position": position, "gaps": list(gaps)}
    if gaps:
        return row | {"reason": gaps[0]}
    settled: list[tuple[dict, frozenset, tuple]] = []
    # The stubs of the fresh-helper checks ask for the color only when one was fixed.
    asked = lambda c: {"choice": c} if c else {}  # noqa: E731

    def settle(at: dict, outcomes: frozenset, choice: dict | None = None) -> tuple:
        result = settle_outcomes(
            helper, game, n, at, outcomes, lk, args.seed, args.max_steps, **asked(choice)
        )
        settled.append((at, outcomes, result))
        return result

    try:
        v = expert_line(
            helper, position, recorded_turn(game, n, lk), lk, args.seed, args.max_nodes, settle,
            color_roots=r.color_roots, deck=deck_cards(game, lk),
        )  # fmt: skip
    except HelperError as e:
        return row | {"reason": e.code}
    # A Room in play pins the start of the color whose line fit; the checks below replay from it.
    position = v.position or position
    reason = v.reason
    if reason == "pinned":
        # The long-lived helper has played many games; a puzzle must replay from a cold start.
        # No overrides means the graph was asked for without any, so ask the same way again.
        try:
            again = build_graph(
                position,
                args.seed,
                args.max_nodes,
                block_overrides=v.block_overrides or None,
                choice_overrides=v.choice_overrides or None,
                verify=False,
                helper_factory=ForgeHelper,
            )
            reason = "pinned" if again == without_envelope(v.graph) else "nondeterministic"
            if reason == "pinned" and (v.detail or "").split(":")[0] in (
                "later_turns",
                "counter_fallback",
            ):
                # A settled turn, or a counter fallback after a `several`, rests on replay-mode
                # replays too, which the graph check above doesn't cover.
                _, outcomes, result = next(s for s in reversed(settled) if s[0] is position)
                with ForgeHelper() as fresh:
                    args_ = (fresh, game, n, position, outcomes, lk, args.seed, args.max_steps)
                    redone = settle_outcomes(*args_, **asked(v.choice_overrides))
                    reason = "pinned" if redone == result else "nondeterministic"
            if reason == "pinned" and r.detail in ("later_turns", PICKED):
                # The rebuild settled the history (or the pick among placements) by replaying
                # later turns, which the checks above don't cover.
                with ForgeHelper() as fresh:
                    again_ = rebuild_game(fresh, game, [n], lk, args.seed, args.max_steps)[n]
                if (again_.reason, again_.position, again_.color_roots) != (
                    r.reason,
                    r.position,
                    r.color_roots,
                ):
                    reason = "nondeterministic"
            if reason == "pinned" and (pinned := v.outcome):
                try:
                    mana = settle_mana(
                        helper, game, n, position, pinned, lk, args.seed, args.max_steps,
                        **asked(v.choice_overrides),
                    )  # fmt: skip
                except HelperError as e:
                    # The game's long-lived helper died, so `_play_game` must see a bare
                    # `helper_died` to restart it; the fresh-helper checks keep `verify:`.
                    reason, mana = e.code, Held(None, (), None)
                v = replace(
                    v, held_up=mana.plays, held_unpriced=mana.unpriced, held_detail=mana.detail
                )
                if mana.plays is not None and (mana.plays or mana.detail != "determined"):
                    # The proof rests on replay-mode replays that the checks above don't cover.
                    # An empty determined set is skipped: nearly every pinned turn lands there,
                    # each re-run costs 10-20 s, and the fresh-helper pin checks above already
                    # replayed the turn. Given up: a nondeterministic replay of an empty
                    # determined set goes unnoticed.
                    with ForgeHelper() as fresh:
                        args_ = (fresh, game, n, position, pinned, lk, args.seed, args.max_steps)
                        redone = settle_mana(*args_, **asked(v.choice_overrides))
                        reason = "pinned" if redone == mana else "nondeterministic"
        except HelperError as e:
            reason = f"verify:{e.code}"
    return row | {
        "reason": reason,
        "position": position,
        "block_overrides": v.block_overrides,
        "choice_overrides": v.choice_overrides,
        "color_given": list(v.color_given),
        "end": asdict(v.outcome) if v.outcome else None,
        "path": list(v.path),
        "uncompared": list(v.uncompared),
        "timing": {str(i): list(slots) for i, slots in v.timing},
        "timing_conflicts": list(v.timing_conflicts),
        "order_narrowed": list(v.order_narrowed),
        "trigger_pruned": v.trigger_pruned,
        "detail": v.detail,
        "differs": [] if v.differs is None else list(v.differs),
        "kills": list(v.kills),
        "held_up": None if v.held_up is None else list(v.held_up),
        "held_unpriced": list(v.held_unpriced),
        "held_detail": v.held_detail,
        "nodes": v.nodes,
        "root_options": v.root_options,
        **({"attack_at": list(v.attack_at)} if v.attack_at else {}),
    }


def _board(game: Game, n: int) -> dict:
    """What a dropped turn's size was, for judging whether the budget drops big boards. `board` is
    [expert, opponent] creature counts at the end of user turn `n`, which an alpha strike shrinks.
    `attackers` is the expert's count at the end of the opponent's turn before it: the creatures
    that begin the turn under their control, so the able attackers apart from haste, and what
    the declaration's cost grows with. It is None when that turn isn't in the record (turn 1 on
    the play)."""
    t = game.turns.get(("user", n))
    before = previous_turn(game.meta, "user", n)
    p = game.turns.get(before) if before else None
    return {
        "board": None
        if t is None
        else [len(t.eot_user_creatures_in_play), len(t.eot_oppo_creatures_in_play)],
        "attackers": None if p is None else len(p.eot_user_creatures_in_play),
    }


def _too_slow_row(game: Game, n: int, seed: int) -> dict:
    return _blank_row(game.meta.key, n, seed) | {"reason": "too_slow"} | _board(game, n)


def _rebuild(
    helper: ForgeHelper, game: Game, ns: list[int], lk: Lookups, args: argparse.Namespace
) -> tuple[ForgeHelper, dict[int, Rebuilt]]:
    """`rebuild_game` for a batch: a helper that dies is replaced, and the game's turns say so."""
    try:
        return helper, rebuild_game(helper, game, ns, lk, args.seed, args.max_steps)
    except (HelperError, TooSlow) as e:
        if isinstance(e, HelperError) and e.code != "helper_died":
            raise
        reason = "too_slow" if isinstance(e, TooSlow) else "helper_died"
        helper.__exit__()
        return ForgeHelper().__enter__(), {n: Rebuilt(reason, None, 0, 0, 0) for n in ns}


def _sample_turns(args: argparse.Namespace, simple_only: bool) -> dict[str, list[int]]:
    """The sampled candidate turns by game. `expert-lines` and `history` must draw the same sample
    from the same seed and `--simple-only`, so both go through here."""
    with (paths.candidates_dir(args.data_dir) / f"{args.set}.jsonl").open(encoding="utf-8") as f:
        cands = [json.loads(line) for line in f]
    pool = sorted(
        (c["game_key"], c["turn"]) for c in cands if not (simple_only and c["rebuild_notes"])
    )
    picked = random.Random(args.seed).sample(pool, min(args.sample, len(pool)))
    wanted: dict[str, list[int]] = {}
    for key, n in sorted(picked):
        wanted.setdefault(key, []).append(n)
    return wanted


def _finish(rows: list[dict], out: Path, set_code: str, wall: float) -> int:
    """Rewrites a run's rows in key order, then writes and prints the funnel by reason. It reads
    only `reason` and `seconds`, so every command whose rows carry both can share it. `seconds`
    sums the rows' own time, which parallel games overlap, so `wall` is the run's elapsed time."""
    rows.sort(key=lambda r: (r["game_key"], r["turn"]))
    out.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    # A rebuild reason ends `@<side><n>`, the turn it failed on; the rows keep it, but one cause
    # must be one funnel bucket.
    funnel = Counter(r["reason"].split("@")[0] for r in rows)
    report = json.dumps(
        {**funnel, "seconds": round(sum(r["seconds"] for r in rows), 1),
         "wall_seconds": round(wall, 1)}, indent=2, sort_keys=True
    )  # fmt: skip
    (out.parent / f"{set_code}-funnel.json").write_text(report + "\n", encoding="utf-8")
    print(report)
    return 0


def _play_game(
    slot: SimpleNamespace, game: Game, ns: list[int], lk: Lookups, args: argparse.Namespace
) -> Iterator[dict]:
    """One game's rows: its rebuild, then its turns. `slot.helper` is the caller's helper and is
    replaced in place when one dies, so a restart stays with whoever owns the slot."""
    start = time.monotonic()
    # The user chose a wall-clock budget per game (2026-11-01) over a step count: a hung or
    # pathological game must cost a bounded time. The trade-off is that a slower machine or a
    # busier `--jobs` run drops games a faster one would finish, so a `too_slow` count is only
    # comparable between runs on the same load. The `with` blocks never span a `yield`, so nothing
    # outside a call runs under the budget.
    end = start + args.game_seconds
    with deadline(end):
        slot.helper, rebuilt = _rebuild(slot.helper, game, ns, lk, args)
    # The game's one rebuild is shared evenly by its turns, as in `history`.
    each = (time.monotonic() - start) / len(ns)
    for i, n in enumerate(ns):
        start = time.monotonic()
        try:
            with deadline(end):
                row = _expert_turn(slot.helper, game, n, rebuilt[n], lk, args)
        except TooSlow:
            # The turns that finished keep their rows. This one spent the budget, so it keeps its
            # own time; the rest never ran and are marked so, since their `each` is only a share.
            slot.helper.__exit__()
            slot.helper = ForgeHelper().__enter__()
            ran = round(each + time.monotonic() - start, 2)
            yield _too_slow_row(game, n, args.seed) | {"seconds": ran}
            for m in ns[i + 1 :]:
                skipped = {"seconds": round(each, 2), "detail": "skipped"}
                yield _too_slow_row(game, m, args.seed) | skipped
            return
        yield row | {"seconds": round(each + time.monotonic() - start, 2)}
        # A rebuild's death was `_rebuild`'s to restart, and its rows carry no position.
        if row["reason"] == "helper_died" and rebuilt[n].position is not None:
            slot.helper.__exit__()
            slot.helper = ForgeHelper().__enter__()


def _expert_lines(args: argparse.Namespace) -> int:
    d = args.data_dir
    lk = _lookups(args)
    if args.turns:
        with args.turns.open(encoding="utf-8") as f:
            wanted = {key: list(ns) for key, ns in json.load(f).items()}
    else:
        wanted = _sample_turns(args, args.simple_only)
    # A chosen list of turns is a re-check of a change, so its rows go where `--out` says and
    # never over the sample's.
    out = args.out or paths.expert_lines_dir(d) / f"{args.set}.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = []
    run_start = time.monotonic()
    # A run takes hours, so each row goes to disk as soon as it exists: a crash or Ctrl-C keeps
    # the turns already run. The file is rewritten in key order once the run completes.
    with out.open("w", encoding="utf-8") as f:

        def add(row: dict) -> None:
            rows.append(row)
            f.write(json.dumps(row) + "\n")
            f.flush()

        def games() -> Iterator[tuple[Game, list[int]]]:
            # Popping the game's turns means a game repeated in the file is run once.
            for game in iter_games(paths.replay_file(args.set, d), keep=lambda m: m.key in wanted):
                yield game, wanted.pop(game.meta.key)

        if args.jobs == 1:
            slot = SimpleNamespace(helper=ForgeHelper().__enter__())
            try:
                for game, ns in games():
                    for row in _play_game(slot, game, ns, lk, args):
                        add(row)
            finally:
                slot.helper.__exit__()
        else:
            # Threads, not processes: a worker mostly waits on its helper's pipe, and nothing is
            # pickled. A game is the unit of work, and rows are keyed by game and turn, so the
            # order games finish in can't change a result; `_finish` restores key order.
            local, slots = threading.local(), []

            def work(game: Game, ns: list[int]) -> list[dict]:
                if not hasattr(local, "slot"):
                    local.slot = SimpleNamespace(helper=ForgeHelper().__enter__())
                    slots.append(local.slot)
                return list(_play_game(local.slot, game, ns, lk, args))

            pool = ThreadPoolExecutor(args.jobs)
            pending: set[Future] = set()

            def drain(room: int) -> None:
                # Finished games hit disk while the scan goes on, and at most `jobs` games are in
                # flight, so the replay is never held whole in memory.
                while len(pending) > room:
                    done, _ = wait(pending, return_when=FIRST_COMPLETED)
                    pending.difference_update(done)
                    for fut in done:
                        for row in fut.result():
                            add(row)

            try:
                for game, ns in games():
                    pending.add(pool.submit(work, game, ns))
                    drain(args.jobs - 1)
                drain(0)
            finally:
                pool.shutdown(cancel_futures=True)
                for slot in slots:
                    slot.helper.__exit__()
        # Every sampled turn gets a row, so the funnel adds up to the sample.
        for key, ns in wanted.items():
            for n in ns:
                add(_blank_row(key, n, args.seed) | {"reason": "not_in_replay"})
    return _finish(rows, out, args.set, time.monotonic() - run_start)


def _history(args: argparse.Namespace) -> int:
    lk = _lookups(args)
    wanted = _sample_turns(args, args.simple_only)
    out_dir = paths.history_dir(args.data_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{args.set}.jsonl"
    rows = []
    run_start = time.monotonic()

    def row_for(key: str, n: int, r: Rebuilt, seconds: float, game: Game | None = None) -> dict:
        row = {"game_key": key, "turn": n, "seed": args.seed, "reason": r.reason or "ok"}
        if game and r.reason == "too_slow":
            row |= _board(game, n)
        row |= {"histories": r.histories, "turns": r.turns, "steps": r.steps}
        row["differs"] = None if r.differs is None else list(r.differs)
        row |= {"detail": r.detail, "kills": list(r.kills)}
        return row | {"seconds": seconds}

    # Rows go to disk as each game finishes, as in expert-lines: a run takes hours.
    with out.open("w", encoding="utf-8") as f:

        def add(new: list[dict]) -> None:
            rows.extend(new)
            f.writelines(json.dumps(r) + "\n" for r in new)
            f.flush()

        helper = ForgeHelper().__enter__()
        try:
            for game in iter_games(
                paths.replay_file(args.set, args.data_dir), keep=lambda m: m.key in wanted
            ):
                key, ns = game.meta.key, wanted.pop(game.meta.key)
                start = time.monotonic()
                # the same per-game budget as expert-lines
                with deadline(start + args.game_seconds):
                    helper, results = _rebuild(helper, game, ns, lk, args)
                # A game's wall time is split evenly over its rows, so the sum of a game's rows is
                # its time and the sum of all rows is the run's.
                each = round((time.monotonic() - start) / len(ns), 2)
                add([row_for(key, n, results[n], each, game) for n in ns])
        finally:
            helper.__exit__()
        # Every sampled turn gets a row, so the funnel adds up to the sample.
        gone = Rebuilt("not_in_replay", None, 0, 0, 0)
        add([row_for(k, n, gone, 0.0) for k, ns in wanted.items() for n in ns])
    return _finish(rows, out, args.set, time.monotonic() - run_start)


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
                sorted(_play_text(p) for p in h["plays"]),
                sorted(_play_text(p) for p in h["unpriced"]),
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
    lines.set_defaults(run=_expert_lines)
    hist = sub.add_parser("history", help="rebuild sampled candidates' game histories via Forge")
    hist.add_argument("--sample", type=int, default=50, help="how many candidate turns to run")
    hist.add_argument("--seed", type=int, default=1, help="seeds the sample and the libraries")
    hist.add_argument("--simple-only", action="store_true", help="sample only simple candidates")
    hist.add_argument("--max-steps", type=int, default=3000, help="give up a turn past N steps")
    hist.set_defaults(run=_history)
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
