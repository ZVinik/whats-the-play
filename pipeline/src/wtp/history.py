"""Rebuilds the start position of each requested user turn by replaying the game, both sides,
turn by turn (`turn_replay`, `carry`, `evidence`).

`rebuild_game` chains the turns. Each turn's end is exported as a position, and the next turn
starts from it with what that turn's record proves put where the turn will look for it. Every
consistent history is carried, up to `evidence.MAX_HISTORIES`; a puzzle turn is used only if all
of them start it the same way. What the record can't say (library order, the opponent's hidden
cards) is sampled or hidden, never guessed into a kept position: a wrong guess fails a later check.
Histories that differ only by where unseen cards went (a surveil or mill of earlier turns) are
one history, and the puzzle turn starts from the first the later turns don't kill (`PICKED`,
ruling R7); its card stays hidden and `position.rebuilt_gaps` rejects what the pick decided.

Ends of a turn merge (the helper's `merge_key`) only over the taps of the non-active player's
lands that will untap: the mana the active player left up is a real choice the next turn can
prove. The next turn's roots may merge over the taps of the player who was just active too, but
only while that player has no recorded play on it, since then the merged histories differ only
in mana nothing spends. A payment of theirs (a ward tax, an "unless you pay") would spend it, so
that turn is replayed with `no_mana` and such a payment rejects as `land_profile_payment`."""

import copy
from collections.abc import Iterable
from dataclasses import dataclass, replace

from wtp.carry import explained_cards, lands_tapped, next_position, opening_position, start_for_turn
from wtp.evidence import (
    HORIZON,
    colors_of_roots,
    distinct_roots,
    fits_later,
    merged_taps,
    placed_can_act,
    placement_picked,
    placements,
    replay_roots,
    root_groups,
    settle_roots,
    too_many_roots,
    view_differences,
)
from wtp.filters import Lookups
from wtp.forge import Helper
from wtp.position import identities
from wtp.replay import Game, Side, turn_order
from wtp.turn_replay import allow_lists, game_over_reason

# The detail of a rebuild whose start is one of several histories that differ only by where unseen
# cards went (a surveil or mill of the sampled library, ruling R7). `position.rebuilt_gaps` hides
# what that placement decided.
PICKED = "picked:graveyard"


@dataclass(frozen=True)
class Rebuilt:
    reason: str | None
    position: dict | None
    histories: int
    turns: int
    steps: int
    # For ambiguous_history and too_many_histories: the aspects in which the first two
    # histories' root views differ, so the cap can be tuned on data.
    differs: tuple[str, ...] | None = None
    # For the audit: "killed:<reason>@<side><n>:<field>" for each history `fits_later` or a replayed
    # root dropped with a kill reason while another survived, up to the turn this rebuild is for.
    # Starts that `next_position` drops (library_mismatch, reveal_mismatch) aren't recorded, and
    # unlike a `fits_later` kill they aren't re-checked with `seed + 1`.
    kills: tuple[str, ...] = ()
    # For a requested turn with several roots: "later_turns" if the later turns' record chose one,
    # else "later_turns:<why>" for why they could not.
    detail: str | None = None
    # When the kept roots differ only by the color a land chose (Room of Refuge) and the record
    # leaves several colors: each remaining color with its position, most realistic first, and
    # `position` is the first's. `lines.expert_line` keeps the first color the expert's line fits.
    color_roots: tuple[tuple[str, dict], ...] = ()


# A root's key to its start, its view and the indexes of the kept starts that reach it.
_Roots = dict[str, tuple[dict, dict, list[int]]]


class _Stop(Exception):
    """Ends the chain: every requested turn not yet settled gets `rebuilt`."""

    def __init__(self, rebuilt: Rebuilt):
        super().__init__(rebuilt.reason)
        self.rebuilt = rebuilt


@dataclass
class _Chain:
    """What one turn hands the next: its exports, the kills so far and the turns and steps
    replayed. A stop reports `played` and `steps` as they stand, so a failed replay counts."""

    exports: list[dict]
    kills: list[str]
    played: int = 0
    steps: int = 0

    def dead(self, reason: str, histories: int = 0, differs: tuple[str, ...] | None = None):
        return _Stop(Rebuilt(reason, None, histories, self.played, self.steps, differs))


def _turn_roots(
    helper: Helper, game: Game, side: Side, n: int, k: int, opening: dict, chain: _Chain,
    requested: bool, lk: Lookups, seed: int,
) -> tuple[_Roots, list[tuple[int, dict]], dict, str | None]:  # fmt: skip
    """The distinct roots a turn starts from (the previous exports' next positions), the kept
    starts' indexes in `chain.exports`, the turn's allow lists and its `no_mana`. Stops when the
    turn has no record or a consistent history could not be compared."""
    if (side, n) not in game.turns:
        raise chain.dead(f"no_record@{side}{n}")
    allow = allow_lists(game, side, n, lk)
    starts = (
        [start_for_turn(copy.deepcopy(opening), game, side, n, lk)]
        if k == 1
        else [next_position(e, game, side, n, lk, seed) for e in chain.exports]
    )
    # Only an inconsistency drops one history. Any other failure means a consistent
    # history was never compared, so the rebuild ends there.
    reasons = [s for s in starts if isinstance(s, str)]
    if "hidden_until_leaves" in reasons:
        raise chain.dead(f"hidden_until_leaves@{side}{n}")
    # A requested turn keeps its graph-mode start, where `lands_tapped` already evens the
    # opponent's land taps out, and is compared in the mode the puzzle's graph runs in;
    # between turns, in the turn's replay mode.
    no_mana = None if requested else merged_taps(game, side, n, allow)
    kept = [(i, p) for i, p in enumerate(starts) if not isinstance(p, str)]
    ps = [lands_tapped(p, lk) if requested else p for _, p in kept]
    roots = distinct_roots(helper, ps, seed, None if requested else allow, no_mana)
    if isinstance(roots, str):
        raise chain.dead(f"{roots}@{side}{n}")
    if (too_many := too_many_roots(roots)) is not None:
        raise chain.dead("too_many_histories", len(roots), too_many)
    if not roots:
        raise chain.dead(f"{reasons[0]}@{side}{n}")
    return roots, kept, allow, no_mana


def _puzzle_start(
    helper: Helper, game: Game, n: int, roots: _Roots,
    kept: list[tuple[int, dict]], chain: _Chain, lk: Lookups, seed: int, max_steps: int,
) -> Rebuilt:  # fmt: skip
    """The start of requested user turn `n`: the common start of its roots, settled by the later
    turns when there are several."""
    t = game.turns[("user", n)]
    views = [v for _, v, _ in roots.values()]
    chosen: int | str = 0
    found: tuple[str, ...] = ()
    differs = tuple(sorted(view_differences(*views[:2]))) if len(roots) > 1 else None
    entries = list(roots.values())
    groups = root_groups(roots)
    # A placed card that could act from the graveyard makes the placements real
    # differences: they stay apart, for the later turns to tell apart or not.
    if any(
        placed_can_act(game, n, vs, lk)
        for g in groups
        if placement_picked(vs := [views[i] for i in g])
    ):
        groups = root_groups(roots, placed=False)
    picked = False
    everyone = alive = entries

    def exported(js: list[int], exports=chain.exports, kept=kept) -> list[dict]:
        return [exports[kept[j][0]] for j in js]

    if len(groups) > 1:
        members = [
            (
                placements([views[i] for i in g]),
                exported([j for i in g for j in entries[i][2]]),
            )
            for g in groups
        ]
        chosen, found = settle_roots(helper, game, n, members, lk, seed, max_steps)
    if not isinstance(chosen, str):
        everyone = [entries[i] for i in groups[chosen]]
        picked = placement_picked([v for _, v, _ in everyone])
        alive = everyone
        if len(alive) > 1:
            # The kept history's colors and placements: the later turns kill the ones the
            # record rules out. A killed placement is never the pick; colors keep all
            # of theirs when none fits alone.
            fits = [
                fits_later(
                    helper, game, exported(js), "user", n, 1 + HORIZON, lk, seed,
                    max_steps, tap_opponent=True,
                )
                for _, _, js in alive
            ]  # fmt: skip
            found += tuple(str(k) for f in fits for k in f.kills)
            alive = [a for a, f in zip(alive, fits, strict=True) if f.fits is not False] or (
                [] if picked else alive
            )
        chosen = chosen if alive else "none"
    detail = None if len(roots) == 1 else PICKED if picked else "later_turns"
    if isinstance(chosen, str):
        r, detail = (
            Rebuilt("ambiguous_history", None, len(roots), chain.played, chain.steps),
            f"later_turns:{chosen}",
        )
    else:
        color_roots = colors_of_roots(
            game, n, [(p, v) for p, v, _ in everyone], [everyone.index(a) for a in alive], lk
        )
        start = color_roots[0][1] if color_roots else alive[0][0]
        # A discard the expert's cards can't explain was revealed into the opponent's
        # hand, and no export hides it again before the puzzle shows it.
        if identities(t.cards_discarded, lk) - explained_cards(
            start["expert"]["hand"], t, True, lk
        ):
            r = Rebuilt("discard_unattributed", None, 1, chain.played, chain.steps)
        else:
            r = Rebuilt(None, start, 1, chain.played, chain.steps, color_roots=color_roots)
    return replace(r, differs=differs, kills=(*chain.kills, *found), detail=detail)


def _advance(
    helper: Helper, roots: _Roots, game: Game, side: Side,
    n: int, lk: Lookups, seed: int, max_steps: int, allow: dict, no_mana: str | None,
    chain: _Chain,
) -> None:  # fmt: skip
    """Replays the turn from its roots into `chain`. The turn is counted before the checks, so a
    stop at it reports it played."""
    result = replay_roots(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana)
    chain.steps, chain.played = chain.steps + result.steps, chain.played + 1
    if result.fatal:
        raise chain.dead(f"{result.fatal}@{side}{n}")
    if result.ended:
        raise chain.dead(game_over_reason(side, n))
    if not result.exports:
        raise chain.dead(f"{result.kills[0].reason}@{side}{n}")
    chain.exports = result.exports
    chain.kills += map(str, result.kills)


def rebuild_game(
    helper: Helper, game: Game, turns: Iterable[int], lk: Lookups, seed: int, max_steps: int
) -> dict[int, Rebuilt]:
    """Replays the game once, both sides, up to the last of the user turns `turns`, and gives
    each its starting position: the common start of every history consistent with the record.

    The caller must already have proven `opponent_provably_tapped_out` for every turn in
    `turns`: their positions tap every opponent land.

    A requested turn with several roots is settled outside the main loop, because each root already
    is a hypothesis that starts the puzzle turn: `settle_roots` replays that turn and the next two
    from the exports that gave each root."""
    wanted = sorted(set(turns))
    out = {
        n: Rebuilt("no_start_board", None, 0, 0, 0) for n in wanted if ("user", n) not in game.turns
    }
    todo = [n for n in wanted if n not in out]
    if not todo:
        return out
    opening = opening_position(game, lk, seed)
    if isinstance(opening, str):
        return {n: out.get(n) or Rebuilt(opening, None, 0, 0, 0) for n in wanted}
    first, second = ("user", "oppo") if game.meta.on_play else ("oppo", "user")
    chain = _Chain([], [])
    try:
        for k in range(1, turn_order(game.meta, "user", todo[-1]) + 1):
            side, n = (first, (k + 1) // 2) if k % 2 else (second, k // 2)
            requested = side == "user" and n in todo
            roots, kept, allow, no_mana = _turn_roots(
                helper, game, side, n, k, opening, chain, requested, lk, seed
            )
            if requested:
                out[n] = _puzzle_start(helper, game, n, roots, kept, chain, lk, seed, max_steps)
                if n == todo[-1]:
                    break
            _advance(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana, chain)
    except _Stop as stop:
        out |= {n: stop.rebuilt for n in todo if n not in out}
    return {n: out[n] for n in wanted}
