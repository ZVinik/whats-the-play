"""Candidate turns for phase-1 puzzles, with a funnel of how many turns each filter removes.

The output is plan 3's input (history rebuild and expert-line matching). It stays in data/ and
carries 17Lands game keys so plan 3 can find the game again; published puzzles never do."""

import json
from collections import Counter
from collections.abc import Generator, Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

from wtp.board import Board, TurnDiff, board_at_end, start_board, turn_diff
from wtp.filters import (
    Lookups,
    decision_count,
    is_expert,
    opponent_creature_tapped,
    opponent_provably_tapped_out,
    rebuild_notes,
    user_creature_tapped,
)
from wtp.replay import Game, GameMeta, ReadStats, TurnSummary, iter_games

MIN_DECISIONS = 2


@dataclass(frozen=True)
class Candidate:
    set_code: str
    game_key: str
    turn: int
    rank: str
    win_rate_bucket: float
    n_games_bucket: int
    on_play: bool
    won: bool
    start: Board
    opp_creature_tapped: tuple[tuple[int, bool], ...]
    user_creature_tapped: tuple[tuple[int, bool], ...]
    recorded: TurnSummary
    diff: TurnDiff
    decisions: int
    rebuild_notes: tuple[str, ...]


@dataclass
class Funnel:
    counts: Counter[str]

    def as_dict(self) -> dict[str, int]:
        return dict(self.counts)


@dataclass(frozen=True)
class Verdict:
    """One examined turn: "ok" or the first filter that rejected it, with what was proven."""

    reason: str
    opp_creature_tapped: tuple[tuple[int, bool], ...] = ()
    user_creature_tapped: tuple[tuple[int, bool], ...] = ()
    decisions: int = 0


def examinable_turns(game: Game) -> list[int]:
    """User turns that have a board to start from: all but turn 1 on the play, which has no
    turn before it."""
    return [n for side, n in sorted(game.turns) if side == "user" and start_board(game, n)]


def examine(game: Game, n: int, lk: Lookups) -> Verdict:
    """Every filter, in funnel order; the funnel, the viewer, and the candidates all use it."""
    if not game.meta.won:
        # A losing expert's line is weak evidence of the right play (user decision 2026-10-26).
        return Verdict("expert_lost")
    check = opponent_provably_tapped_out(game, n, lk)
    if not check.ok:
        return Verdict(check.reason)
    tapped = opponent_creature_tapped(game, n, lk)
    if tapped is None:
        return Verdict("tapped_state_unknown")
    user_tapped = user_creature_tapped(game, n, lk)
    if user_tapped is None:
        return Verdict("user_tapped_state_unknown")
    decisions = decision_count(game.turns[("user", n)])
    if decisions < MIN_DECISIONS:
        return Verdict("few_decisions")
    return Verdict("ok", tapped, user_tapped, decisions)


def find_candidates(path: Path, set_code: str, lk: Lookups, funnel: Funnel) -> Generator[Candidate]:
    counts, stats = funnel.counts, ReadStats()

    def keep(meta: GameMeta) -> bool:
        if meta.expansion != set_code:
            counts["other_set"] += 1
            return False
        counts["games"] += 1
        return is_expert(meta)

    try:
        for game in iter_games(path, keep=keep, stats=stats):
            counts["expert_games"] += 1
            meta = game.meta
            assert meta.win_rate_bucket is not None and meta.n_games_bucket is not None
            for n in examinable_turns(game):
                counts["turns_examined"] += 1
                v = examine(game, n, lk)
                if v.reason != "ok":
                    counts[f"reject:{v.reason}"] += 1
                    continue
                start = start_board(game, n)
                assert start is not None
                recorded = game.turns[("user", n)]
                notes = rebuild_notes(game, n, lk)
                counts["candidates"] += 1
                counts["candidates_simple"] += not notes
                yield Candidate(
                    set_code=set_code,
                    game_key=meta.key,
                    turn=n,
                    rank=meta.rank,
                    win_rate_bucket=meta.win_rate_bucket,
                    n_games_bucket=meta.n_games_bucket,
                    on_play=meta.on_play,
                    won=meta.won,
                    start=start,
                    opp_creature_tapped=v.opp_creature_tapped,
                    user_creature_tapped=v.user_creature_tapped,
                    recorded=recorded,
                    diff=turn_diff(start, board_at_end(recorded)),
                    decisions=v.decisions,
                    rebuild_notes=notes,
                )
    finally:
        # In `finally` so a caller that stops early (--limit) still gets the rows read so far.
        counts["rows"] = stats.rows
        counts["malformed_rows"] = stats.malformed_rows


def candidate_to_json(c: Candidate) -> dict:
    return asdict(c)  # tuples serialize as JSON lists


def write_candidates(cands: Iterable[Candidate], out: Path) -> int:
    out.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with out.open("w", encoding="utf-8") as f:
        for c in cands:
            f.write(json.dumps(candidate_to_json(c)) + "\n")
            n += 1
    return n
