"""Readable dumps of replay turns for checking the filters by hand (`python -m wtp show`).

Output carries 17Lands game keys so a turn can be looked up again; it is a local developer
tool and its output is never published."""

import random
from collections import Counter
from collections.abc import Sequence
from pathlib import Path

from wtp.board import start_board
from wtp.filters import (
    Lookups,
    is_expert,
    opponent_creature_tapped,
    opponent_provably_tapped_out,
    rebuild_notes,
    user_creature_tapped,
)
from wtp.replay import Game, GameMeta, iter_games, previous_turn

Tapped = tuple[tuple[int, bool], ...] | None


def _names(lk: Lookups, ids: Sequence[int]) -> str:
    counts = Counter(lk.cards.name(i) or f"?{i}" for i in ids)
    return ", ".join(f"{n} x{k}" if k > 1 else n for n, k in sorted(counts.items())) or "-"


def _creatures(lk: Lookups, ids: Sequence[int], tapped: Tapped) -> str:
    if tapped is None:
        return f"{_names(lk, ids)}  (tapped state UNKNOWN)"
    shown = (f"{lk.cards.name(c) or f'?{c}'}{' (TAPPED)' if t else ''}" for c, t in tapped)
    return ", ".join(shown) or "-"


def _abilities(lk: Lookups, label: str, ids: Sequence[int]) -> list[str]:
    return [f"  {label} [{i}] {lk.abilities.text(i) or '(unknown ability)'}" for i in ids]


def describe(game: Game, n: int, lk: Lookups, verdict: str) -> str:
    """User turn `n` of `game`: the opponent's turn before it, the starting board, and what the
    expert did. The turn must have a starting board."""
    m = game.meta
    prev_key = previous_turn(m, "user", n)
    b = start_board(game, n)
    assert prev_key is not None and b is not None
    prev, turn = game.turns[prev_key], game.turns[("user", n)]
    play = "on the play" if m.on_play else "on the draw"
    yours = _creatures(lk, b.user_creatures, user_creature_tapped(game, n, lk))
    theirs = _creatures(lk, b.oppo_creatures, opponent_creature_tapped(game, n, lk))
    return "\n".join(
        [
            "=" * 100,
            f"{m.key}  user turn {n}  {play}  {m.rank} wr={m.win_rate_bucket} "
            f"games={m.n_games_bucket}  won={m.won}",
            f"VERDICT: {verdict}   rebuild notes: {', '.join(rebuild_notes(game, n, lk)) or '-'}",
            "",
            f"OPPONENT'S PREVIOUS TURN ({prev_key[0]} {prev_key[1]}):",
            f"  lands played: {_names(lk, prev.lands_played)}",
            f"  mana spent: {prev.oppo_mana_spent:g}  (lands at end: {len(b.oppo_lands)})",
            f"  cast: {_names(lk, prev.creatures_cast + prev.non_creatures_cast)}"
            f" | instants/sorceries: {_names(lk, prev.oppo_instants_sorceries_cast)}",
            f"  attacked with: {_names(lk, prev.creatures_attacked)}",
            f"  user cast on opp's turn: {_names(lk, prev.user_instants_sorceries_cast)}",
            *_abilities(lk, "opp ability", prev.oppo_abilities),
            "",
            f"START OF USER TURN {n}:  life you {b.user_life} / opp {b.oppo_life}"
            f"   opp hand: {b.oppo_hand_count} cards",
            f"  your hand:      {_names(lk, b.user_hand)}",
            f"  your lands:     {_names(lk, b.user_lands)}",
            f"  your creatures: {yours}",
            f"  your other:     {_names(lk, b.user_other)}",
            f"  opp lands:      {_names(lk, b.oppo_lands)}",
            f"  opp creatures:  {theirs}",
            f"  opp other:      {_names(lk, b.oppo_other)}",
            "",
            "WHAT THE EXPERT DID:",
            f"  land: {_names(lk, turn.lands_played)}",
            f"  creatures cast: {_names(lk, turn.creatures_cast)}",
            f"  other cast: {_names(lk, turn.non_creatures_cast)}"
            f" | instants/sorceries: {_names(lk, turn.user_instants_sorceries_cast)}",
            f"  attacked: {_names(lk, turn.creatures_attacked)}"
            f"  | blocked: {_names(lk, turn.creatures_blocked)}"
            f"  | opp blockers: {_names(lk, turn.creatures_blocking)}",
            f"  mana spent: {turn.user_mana_spent:g}   opp spent: {turn.oppo_mana_spent:g}",
            *_abilities(lk, "ability/trigger", turn.user_abilities),
            f"  end of turn: life you {turn.eot_user_life:g} / opp {turn.eot_oppo_life:g}",
            f"  your creatures after: {_names(lk, turn.eot_user_creatures_in_play)}",
            f"  opp creatures after:  {_names(lk, turn.eot_oppo_creatures_in_play)}",
            f"  your hand after:      {_names(lk, turn.eot_user_cards_in_hand)}",
        ]
    )


def _matches(game: Game, n: int, lk: Lookups, reason: str, verdict: str) -> bool:
    """`reason` is a tapped-out reason code ("ok" for accepted), a tapped-state reject, or
    "user_creature_tapped" for accepted turns where one of the user's creatures starts tapped."""
    if reason == "tapped_state_unknown":
        return verdict == "ok" and opponent_creature_tapped(game, n, lk) is None
    if reason == "user_tapped_state_unknown":
        return verdict == "ok" and user_creature_tapped(game, n, lk) is None
    if reason == "user_creature_tapped":
        ut = user_creature_tapped(game, n, lk) if verdict == "ok" else None
        return any(t for _, t in ut or ())
    return verdict == reason


def sample_turns(
    path: Path,
    set_code: str,
    lk: Lookups,
    *,
    reason: str = "ok",
    count: int = 3,
    seed: int = 1,
    game_key: str | None = None,
    turn: int | None = None,
) -> tuple[int, list[tuple[Game, int, str]]]:
    """A uniform random sample of expert user turns (reservoir sampling, one streaming pass),
    with how many turns matched. With `game_key` and `turn`, that one turn."""
    rng = random.Random(seed)
    sample: list[tuple[Game, int, str]] = []
    seen = 0

    def keep(meta: GameMeta) -> bool:
        if meta.expansion != set_code:
            return False
        return meta.key == game_key if game_key is not None else is_expert(meta)

    for g in iter_games(path, keep=keep):
        for side, n in sorted(g.turns):
            if side != "user" or n < 2 or start_board(g, n) is None:
                continue
            verdict = opponent_provably_tapped_out(g, n, lk).reason
            if not (n == turn if game_key is not None else _matches(g, n, lk, reason, verdict)):
                continue
            seen += 1
            if len(sample) < count:
                sample.append((g, n, verdict))
            elif (j := rng.randrange(seen)) < count:
                sample[j] = (g, n, verdict)
    return seen, sample
