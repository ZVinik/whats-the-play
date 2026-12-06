"""Replays one recorded turn, either player's, by driving the helper's `step` command
(forge-helper/README.md: step, Replay mode).

The walk asks for one decision at a time from Python instead of a whole graph from Java. The record
prunes nearly every option, so Forge only ever builds the nodes that are still consistent, and the
matching rule stays in one place (`matching.option_progress`), shared with 3a's `match_lines`."""

from dataclasses import dataclass

from wtp.filters import Lookups
from wtp.forge import Helper, HelperError
from wtp.matching import (
    FIELDS,
    Progress,
    Recorded,
    card_names,
    end_failure,
    end_matches,
    fired_progress,
    logged_activations,
    option_progress,
    pruned_field,
)
from wtp.replay import Game, Side

# The kinds whose fingerprint fixes the future given the progress. Decisions inside a cast or
# resolution (targets, payment, cards, confirm) are never memoized: part of their state is the
# half-built spell or the effect's own loop, which the view doesn't show, so one view can have
# different futures (Forge's per-card search asks again before the first pick moves; an optional
# effect asks once per target, and "no" changes nothing). They are short and come between
# memoized nodes. The one same-view cycle, a search re-asked after finding nothing, the helper
# never branches on (forge-helper/README.md, Replay mode).
_MEMO_KINDS = frozenset({"priority", "attackers", "blocks", "end"})


@dataclass(frozen=True)
class TurnReplay:
    reason: str | None
    # The first path to each distinct end `merge_key`. Variants that differ only in which of the
    # non-active player's lands paid share one, so they are one history. `Outcome` would merge
    # too much: it ignores graveyards, exile and effects.
    # with the end's `step` reply, for its `game_over`.
    ends: tuple[tuple[str, tuple[int, ...], dict], ...]
    steps: int
    # The record field a kill reason failed on. Pruned options count only when no end was reached:
    # on a combat turn the real line prunes attack and block options too, so counting them would
    # leave nearly every real kill with no field a later turn's evidence could be attributed to.
    failed: str | None = None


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
    helper: Helper,
    position: dict,
    rec: Recorded,
    allow: dict,
    lk: Lookups,
    seed: int,
    max_steps: int,
    no_mana: str | None = None,
    held_up: bool = False,
    choice: dict | None = None,
) -> TurnReplay:
    if rec.rejected:
        return TurnReplay(rec.rejected, (), 0)
    active = position.get("active", "expert")
    ends: dict[str, tuple[tuple[int, ...], dict]] = {}
    unfired = False
    # The fields the ends that were reached failed on, and those of decisions that pruned every
    # option, for `TurnReplay.failed`.
    end_fails: list[str] = []
    dead_fields: list[str] = []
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
            r = helper.request(
                "step",
                position=position,
                seed=seed,
                path=list(path),
                allow=allow,
                **no_mana_request(no_mana),
                **({"held_up": True} if held_up else {}),
                **choice_request(choice),
            )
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
        used = fired_progress(r["fired"], active, used, rec, lk)
        if kind in _MEMO_KINDS:
            # The view has no priority holder: after a pass that changes nothing, the other
            # player's decision has the same fingerprint, so the player is part of the key.
            if (key := (kind, r.get("player"), r["fingerprint"], used, attacked)) in seen:
                continue
            seen.add(key)
        if kind == "end":
            if (failure := end_failure(r["state"], used, attacked, rec)) is None:
                ends.setdefault(r["merge_key"], (path, r))
            else:
                end_fails.append(failure)
                unfired = unfired or end_matches(r["state"], used, attacked, rec, triggers=False)
            continue
        names = card_names(r["state"])
        pruned = []
        for i in reversed(range(len(r["options"]))):
            label = r["options"][i]
            step = option_progress(label, r["player"], active, names, used, rec, lk)
            if step is not None:
                stack.append((path + (i,), step, attacked or "attackers" in label))
            else:
                pruned.append(pruned_field(label, r["player"], active, rec))
        if len(pruned) == len(r["options"]) and None not in pruned:
            dead_fields += pruned
    if ends:
        return TurnReplay(None, tuple((k, p, e) for k, (p, e) in ends.items()), steps)
    fields = end_fails or dead_fields
    failed = (
        "triggers"
        if unfired
        else "-"
        if "-" in fields
        else max(fields, key=FIELDS.index, default="-")
    )
    return TurnReplay("trigger_unfired" if unfired else "no_match", (), steps, failed)


def no_mana_request(player: str | None) -> dict:
    return {} if player is None else {"no_mana": player}


def choice_request(choice: dict | None) -> dict:
    # The color a pinned puzzle turn was built with: a replay without it meets the decision the
    # pinned graph never had.
    return {} if not choice else {"choice_overrides": choice}


def game_over_reason(side: Side, n: int) -> str:
    """The reason for a fitting end that is game over on a turn the record says went on: the end
    contradicts the record rather than one hypothesis, and exporting around it would drop its
    history without a name."""
    return f"game_over@{side}{n}"
