"""Replays one recorded turn, either player's, by driving the helper's `step` command
(forge-helper/README.md: step, Replay mode).

The walk asks for one decision at a time from Python instead of a whole graph from Java. The record
prunes nearly every option, so Forge only ever builds the nodes that are still consistent, and the
matching rule stays in one place (`matching.option_progress`), shared with 3a's `match_lines`."""

from dataclasses import dataclass
from typing import Any

from wtp.filters import Lookups
from wtp.forge import HelperError
from wtp.matching import (
    Progress,
    Recorded,
    card_names,
    end_matches,
    logged_activations,
    option_progress,
)
from wtp.replay import Game, Side

# The kinds whose fingerprint fixes the future given the progress. Other decisions (targets,
# payment) are left unmemoized: they are short and come between memoized nodes.
_MEMO_KINDS = frozenset({"priority", "attackers", "blocks", "end"})


@dataclass(frozen=True)
class TurnReplay:
    reason: str | None
    # The first path to each distinct end `merge_key`. Payment variants share one, so they are one
    # history. `Outcome` would merge too much: it ignores graveyards, exile and effects.
    ends: tuple[tuple[str, tuple[int, ...]], ...]
    steps: int


def allow_lists(game: Game, side: Side, n: int, lk: Lookups) -> dict[str, list[str]]:
    """The plays Forge may offer each player on turn `(side, n)`, as `step`'s `allow` multisets."""
    t = game.turns[(side, n)]

    def plays(player: Side) -> list[str]:
        ids = t.lands_played + t.creatures_cast + t.non_creatures_cast if player == side else ()
        ids += getattr(t, f"{player}_instants_sorceries_cast")
        names = [lk.cards.name(i) or f"arena:{i}" for i in ids]
        return names + [
            m for _, owners in logged_activations(game, side, n, player, lk) for m in owners
        ]

    return {"expert": plays("user"), "opponent": plays("oppo")}


def replay_turn(
    helper: Any,
    position: dict,
    rec: Recorded,
    allow: dict,
    lk: Lookups,
    seed: int,
    max_steps: int,
) -> TurnReplay:
    if rec.rejected:
        return TurnReplay(rec.rejected, (), 0)
    active = position.get("active", "expert")
    ends: dict[str, tuple[int, ...]] = {}
    seen: set[tuple] = set()
    # Depth-first, options pushed in reverse so the first path to each end is Forge's order.
    stack: list[tuple[tuple[int, ...], Progress, bool]] = [((), Progress(), False)]
    steps = 0
    while stack:
        if steps == max_steps:
            return TurnReplay("too_large", (), steps)
        path, used, attacked = stack.pop()
        steps += 1
        try:
            r = helper.request("step", position=position, seed=seed, path=list(path), allow=allow)
        except HelperError as e:
            # A dead helper is the batch's problem (it restarts it), not this turn's verdict.
            if e.code == "helper_died":
                raise
            return TurnReplay(f"step:{e.code}", (), steps)
        kind = r["kind"]
        if kind == "rolled_back":
            continue
        if kind == "rejected":
            return TurnReplay(f"unsupported:{r['reason']}", (), steps)
        if kind in _MEMO_KINDS:
            # The view has no priority holder: after a pass that changes nothing, the other
            # player's decision has the same fingerprint, so the player is part of the key.
            if (key := (kind, r.get("player"), r["fingerprint"], used, attacked)) in seen:
                continue
            seen.add(key)
        if kind == "end":
            if end_matches(r["state"], used, attacked, rec):
                ends.setdefault(r["merge_key"], path)
            continue
        names = card_names(r["state"])
        for i in reversed(range(len(r["options"]))):
            label = r["options"][i]
            step = option_progress(label, r["player"], active, names, used, rec, lk)
            if step is not None:
                stack.append((path + (i,), step, attacked or "attackers" in label))
    return TurnReplay(None if ends else "no_match", tuple(ends.items()), steps)
