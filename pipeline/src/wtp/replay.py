"""Streaming reader for 17Lands replay files (one gzipped CSV row per game, ~2,300 columns).

The files are hundreds of MB, so rows are parsed lazily: game-level columns first, and the costly
per-turn columns only for games the caller's `keep` accepts. Rows are untrusted downloads; any row
whose shape doesn't match the header is counted and skipped rather than trusted or crashed on."""

import csv
import gzip
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Literal

Side = Literal["user", "oppo"]
SIDES: tuple[Side, Side] = ("user", "oppo")
MAX_TURN = 30  # the largest turn number with columns in 17Lands' replay files


@dataclass(frozen=True)
class GameMeta:
    expansion: str
    event_type: str
    draft_id: str
    match_number: int
    game_number: int
    rank: str
    win_rate_bucket: float | None
    n_games_bucket: int | None
    on_play: bool
    num_turns: int
    won: bool
    deck: dict[str, int]
    mulligans: int
    opp_mulligans: int = 0

    @property
    def key(self) -> str:
        return f"{self.draft_id}:{self.match_number}:{self.game_number}"


Ids = tuple[int, ...]


@dataclass(frozen=True)
class TurnSummary:
    """One side's turn. Field names are the column suffixes after `{side}_turn_{n}_`; unprefixed
    fields (lands_played, creatures_cast, ...) describe the active player."""

    cards_drawn: Ids = ()
    cards_tutored: Ids = ()
    cards_discarded: Ids = ()
    lands_played: Ids = ()
    creatures_cast: Ids = ()
    non_creatures_cast: Ids = ()
    user_instants_sorceries_cast: Ids = ()
    oppo_instants_sorceries_cast: Ids = ()
    user_abilities: Ids = ()
    oppo_abilities: Ids = ()
    creatures_attacked: Ids = ()
    creatures_blocked: Ids = ()
    creatures_unblocked: Ids = ()
    creatures_blocking: Ids = ()
    user_creatures_killed_combat: Ids = ()
    oppo_creatures_killed_combat: Ids = ()
    user_creatures_killed_non_combat: Ids = ()
    oppo_creatures_killed_non_combat: Ids = ()
    eot_user_cards_in_hand: Ids = ()
    eot_user_lands_in_play: Ids = ()
    eot_oppo_lands_in_play: Ids = ()
    eot_user_creatures_in_play: Ids = ()
    eot_oppo_creatures_in_play: Ids = ()
    eot_user_non_creatures_in_play: Ids = ()
    eot_oppo_non_creatures_in_play: Ids = ()
    oppo_combat_damage_taken: float = 0.0
    user_combat_damage_taken: float = 0.0
    user_mana_spent: float = 0.0
    oppo_mana_spent: float = 0.0
    eot_oppo_cards_in_hand: float = 0.0
    eot_user_life: float = 0.0
    eot_oppo_life: float = 0.0
    cards_drawn_or_tutored: float = 0.0


_TURN_FIELDS = [(f.name, f.type is float) for f in fields(TurnSummary)]


@dataclass
class Game:
    meta: GameMeta
    opening_hand: Ids
    turns: dict[tuple[Side, int], TurnSummary] = field(default_factory=dict)


@dataclass
class ReadStats:
    rows: int = 0
    malformed_rows: int = 0


def _ids(cell: str) -> Ids:
    return tuple(int(x) for x in cell.split("|")) if cell else ()


def _opt(cell: str) -> str | None:
    return None if cell in ("", "None") else cell


def iter_games(
    path: Path,
    keep: Callable[[GameMeta], bool] | None = None,
    stats: ReadStats | None = None,
) -> Iterator[Game]:
    stats = stats if stats is not None else ReadStats()
    csv.field_size_limit(2**31 - 1)
    with gzip.open(path, "rt", newline="", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        header = next(reader)
        col = {name: i for i, name in enumerate(header)}
        # Deck columns are named by card; 17Lands has written a comma in a name as two spaces.
        deck_cols = [
            (i, name.removeprefix("deck_").replace("  ", ", "))
            for i, name in enumerate(header)
            if name.startswith("deck_")
        ]
        turn_cols = {
            (side, n): [
                (name, is_num, col.get(f"{side}_turn_{n}_{name}")) for name, is_num in _TURN_FIELDS
            ]
            for side in SIDES
            for n in range(1, MAX_TURN + 1)
            if f"{side}_turn_{n}_eot_user_life" in col
        }

        for row in reader:
            stats.rows += 1
            if len(row) != len(header):
                stats.malformed_rows += 1
                continue
            try:
                game = _parse(row, col, deck_cols, turn_cols, keep)
            except ValueError:  # a non-numeric cell where a number belongs
                stats.malformed_rows += 1
                continue
            if game is not None:
                yield game


def _parse(row, col, deck_cols, turn_cols, keep) -> Game | None:
    def get(name: str) -> str:
        i = col.get(name)
        return row[i] if i is not None else ""

    win_rate, n_games = _opt(get("user_game_win_rate_bucket")), _opt(get("user_n_games_bucket"))
    meta = GameMeta(
        expansion=get("expansion"),
        event_type=get("event_type"),
        draft_id=get("draft_id"),
        match_number=int(get("match_number")),
        game_number=int(get("game_number")),
        rank=get("rank"),
        win_rate_bucket=float(win_rate) if win_rate else None,
        n_games_bucket=int(float(n_games)) if n_games else None,
        on_play=get("on_play") == "True",
        num_turns=int(get("num_turns") or 0),
        won=get("won") == "True",
        deck={name: int(row[i]) for i, name in deck_cols if row[i] not in ("", "0")},
        mulligans=int(get("num_mulligans") or 0),
        opp_mulligans=int(get("opp_num_mulligans") or 0),
    )
    if keep is not None and not keep(meta):
        return None
    turns = {}
    for key, cols in turn_cols.items():
        if key[1] > meta.num_turns or not row[col[f"{key[0]}_turn_{key[1]}_eot_user_life"]]:
            continue  # the turn didn't happen
        values = {}
        for name, is_num, i in cols:
            cell = row[i] if i is not None else ""
            values[name] = (float(cell) if cell else 0.0) if is_num else _ids(cell)
        turn = TurnSummary(**values)
        if not _is_placeholder(turn):
            turns[key] = turn
    return Game(meta, _ids(get("opening_hand")), turns)


_EOT_ZONES = [name for name, is_num in _TURN_FIELDS if name.startswith("eot_") and not is_num]


def _is_placeholder(t: TurnSummary) -> bool:
    """17Lands fills turns that never happened (past the end of the game, or the second player's
    last turn when the game ended first) with zero lives and empty zones rather than empty cells.
    A real turn always leaves a card somewhere or a player alive, so this can't drop one."""
    return (
        t.eot_user_life == 0 and t.eot_oppo_life == 0 and not any(getattr(t, z) for z in _EOT_ZONES)
    )


def turn_order(meta: GameMeta, side: Side, n: int) -> int:
    """Position of turn `(side, n)` in the game, counting from 1."""
    first: Side = "user" if meta.on_play else "oppo"
    return 2 * n - 1 if side == first else 2 * n


def _turn_at(meta: GameMeta, order: int) -> tuple[Side, int]:
    first: Side = "user" if meta.on_play else "oppo"
    second: Side = "oppo" if meta.on_play else "user"
    return (first, (order + 1) // 2) if order % 2 else (second, order // 2)


def previous_turn(meta: GameMeta, side: Side, n: int) -> tuple[Side, int] | None:
    order = turn_order(meta, side, n) - 1
    return _turn_at(meta, order) if order else None


def next_turn(meta: GameMeta, side: Side, n: int) -> tuple[Side, int]:
    return _turn_at(meta, turn_order(meta, side, n) + 1)
