"""Board snapshots from end-of-turn columns, and multiset diffs between them.

The replay data has no action order, so what a turn did is recovered by diffing the boards around
it (spec, Replay data). Diffs are multisets because Limited boards routinely hold duplicate copies;
a set diff would hide one of two Bears dying."""

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, fields

from wtp.replay import Game, Ids, TurnSummary, previous_turn


@dataclass(frozen=True)
class Board:
    user_hand: Ids
    user_lands: Ids
    user_creatures: Ids
    user_other: Ids
    oppo_lands: Ids
    oppo_creatures: Ids
    oppo_other: Ids
    oppo_hand_count: int
    user_life: int
    oppo_life: int


def board_at_end(t: TurnSummary) -> Board:
    return Board(
        user_hand=t.eot_user_cards_in_hand,
        user_lands=t.eot_user_lands_in_play,
        user_creatures=t.eot_user_creatures_in_play,
        user_other=t.eot_user_non_creatures_in_play,
        oppo_lands=t.eot_oppo_lands_in_play,
        oppo_creatures=t.eot_oppo_creatures_in_play,
        oppo_other=t.eot_oppo_non_creatures_in_play,
        oppo_hand_count=int(t.eot_oppo_cards_in_hand),
        user_life=int(t.eot_user_life),
        oppo_life=int(t.eot_oppo_life),
    )


def start_board(game: Game, n: int) -> Board | None:
    """The board as user turn `n` reaches its first main phase.

    `cards_drawn` covers the whole turn in draw order, so only its first card, the draw step's, is
    in hand yet; the rest are the library's known top. In the first set measured (2026-10-26), a
    card that drew mid-turn and was itself drawn that turn was listed first in 46,100 of 46,327
    turns. A draw before the main phase other than the draw step (an upkeep trigger) is missed."""
    prev = previous_turn(game.meta, "user", n)
    turn = game.turns.get(("user", n))
    if prev is None or prev not in game.turns or turn is None:
        return None
    b = board_at_end(game.turns[prev])
    return Board(**{**vars(b), "user_hand": b.user_hand + turn.cards_drawn[:1]})


@dataclass(frozen=True)
class ZoneDiff:
    entered: Ids
    left: Ids


def zone_diff(before: Sequence[int], after: Sequence[int]) -> ZoneDiff:
    b, a = Counter(before), Counter(after)
    return ZoneDiff(
        entered=tuple(sorted((a - b).elements())), left=tuple(sorted((b - a).elements()))
    )


@dataclass(frozen=True)
class TurnDiff:
    user_hand: ZoneDiff
    user_lands: ZoneDiff
    user_creatures: ZoneDiff
    user_other: ZoneDiff
    oppo_lands: ZoneDiff
    oppo_creatures: ZoneDiff
    oppo_other: ZoneDiff


def turn_diff(start: Board, end: Board) -> TurnDiff:
    return TurnDiff(
        **{
            f.name: zone_diff(getattr(start, f.name), getattr(end, f.name))
            for f in fields(TurnDiff)
        }
    )
