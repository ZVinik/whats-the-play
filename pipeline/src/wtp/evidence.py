"""The turns after a puzzle turn as evidence between its hypotheses, and the roots of a requested
turn grouped and capped (`MAX_HISTORIES`) before they are replayed.

`fits_later` replays one hypothesis over the turns after a puzzle turn, as evidence: a hypothesis
is removed only by a `KILLS` reason, and `_choose` accepts the removal only when the killed
field is one the hypotheses' difference can change (`_RELEVANT`)."""

import json
from collections import Counter
from collections.abc import Callable
from typing import Any, NamedTuple

from wtp.carry import export_end, lands_tapped, next_position, start_root
from wtp.filters import Lookups
from wtp.forge import Helper
from wtp.matching import (
    FIELDS,
    Outcome,
    card_names,
    chosen_colors,
    outcome,
    outcome_differs,
    recorded_turn,
    varying_colors,
)
from wtp.oracle import OracleCard, color_order
from wtp.position import acts_from_graveyard
from wtp.replay import Game, Side, next_turn, previous_turn, turn_order
from wtp.turn_replay import allow_lists, game_over_reason, replay_turn

MAX_HISTORIES = 8
# Roots that differ only by the color a land chose, or where unseen cards went (`_seen`), count
# once toward MAX_HISTORIES, since the record's later turns tell the colors apart cheaply and a
# placement is picked (`history.PICKED`); all roots together are capped here.
MAX_COLOR_VARIANTS = 25
# The reasons that drop one history as inconsistent with the record. Any other reason means a
# history was never compared, so the rebuild ends there.
KILLS = frozenset({"no_match", "trigger_unfired", "library_mismatch", "reveal_mismatch"})
# The kills that come from a sampled library, so a second seed must reproduce them.
_SAMPLED = frozenset({"library_mismatch", "reveal_mismatch"})
# How many turns after the puzzle turn can serve as evidence: the opponent's next and the expert's.
HORIZON = 2


def view_differences(a: dict, b: dict) -> frozenset[str]:
    """The aspects in which two root views differ, `other` only when none of the rest do."""

    def aspects(view: dict) -> dict[str, list]:
        names = card_names(view)

        def per(zone: str, key: Callable[[dict], Any] = lambda c: "") -> list:
            return [
                sorted((c.get("name", ""), key(c)) for c in view[who][zone])
                for who in ("expert", "opponent")
            ]

        return {
            "attachments": per("battlefield", lambda c: names.get(c.get("attached_to") or 0, "")),
            "counters": per("battlefield", lambda c: sorted(c.get("counters", {}).items())),
            "tapped": per("battlefield", lambda c: bool(c.get("tapped"))),
            "graveyard": per("graveyard"),
            "exile": per("exile"),
            "chosen_color": per("battlefield", lambda c: c.get("chosen_colors", [])),
        }

    x, y = aspects(a), aspects(b)
    return frozenset(k for k in x if x[k] != y[k]) or frozenset({"other"})


class Kill(NamedTuple):
    reason: str
    side: Side
    n: int
    field: str
    # The turn is the game's last recorded one, where a concession can cut the record short.
    final: bool

    def __str__(self) -> str:
        return f"killed:{self.reason}@{self.side}{self.n}:{self.field}"


class Fit(NamedTuple):
    """Whether one hypothesis fits the turns after it: `None` is inconclusive, for `why`. `kills`
    are its dead continuations when it does not fit; `over` is whether every fitting end on the
    game's last recorded turn is game over."""

    fits: bool | None
    kills: tuple[Kill, ...] = ()
    why: str | None = None
    over: bool = False


class Played(NamedTuple):
    """One turn played from several positions: the exports of every fitting end, the kills, the
    first fatal reason (one not in `KILLS`, which stops the walk), the steps, and how many ends
    fit and how many of those were game over. A game-over end is never exported."""

    exports: list[dict]
    kills: list[Kill]
    fatal: str | None
    steps: int
    fitting: int = 0
    ended: int = 0


_POWER = frozenset({"attackers", "blocks", "triggers", "user_battlefield", "oppo_battlefield",
                    "user_life", "oppo_life"})  # fmt: skip
_ACTIVATIONS = frozenset({"activations", "other_activations"})
_INSTANTS = frozenset({"spells", "other_spells"})
# The record fields a kill may fail on, by the aspect in which the killed hypothesis differs from
# the survivor: only a field that difference can change attributes the kill to it.
_RELEVANT: dict[str, frozenset[str]] = {
    # Life and damage, deaths, and that creature's own board state.
    "power": _POWER,
    # Counters are removed as costs, enable abilities and change what spells target.
    "counters": _POWER | _ACTIVATIONS | _INSTANTS | {"user_hand", "oppo_hand_count"},
    # Equip, an Aura's granted ability.
    "attachments": _POWER | _ACTIVATIONS,
    # {T} abilities, crew, convoke.
    "tapped": _POWER | _INSTANTS | _ACTIVATIONS,
    # Flashback, escape, delve, graveyard counts and exile-matters cards reach nearly every field.
    "graveyard": frozenset(FIELDS[:5])
    | _ACTIVATIONS
    | _POWER
    | {"user_hand", "oppo_hand_count", "library"},
    # The groups differ only in which lands are untapped, so any field can fail.
    "mana": frozenset(FIELDS) | {"library"},
    "other": frozenset(),
}
_RELEVANT["exile"] = _RELEVANT["graveyard"]
# The chosen color sets what the land's mana can pay for, as `mana` does.
_RELEVANT["chosen_color"] = _RELEVANT["mana"]


def _choose(fits: list[Fit], aspects: Callable[[int, int], frozenset[str]]) -> int | str:
    """The index of the one hypothesis that fits the later turns, or why none is pinned.

    "Fits" is only the record agreeing, never proof of the line, so the pin needs every other
    hypothesis killed, each by a record field its difference from the survivor can change."""
    if why := next((f.why for f in fits if f.why), None):
        return why
    alive = [i for i, f in enumerate(fits) if f.fits]
    if len(alive) != 1:
        return "several" if alive else "none"
    (survivor,) = alive
    kills = [(i, k) for i, f in enumerate(fits) if i != survivor for k in f.kills]
    for i, k in kills:
        if k.field not in frozenset().union(*(_RELEVANT[a] for a in aspects(i, survivor))):
            return f"unattributed:{k}"
    final = next((k for _, k in kills if k.final), None)
    return f"final_turn@{final.side}{final.n}" if final and not fits[survivor].over else survivor


def merged_taps(game: Game, side: Side, n: int, allow: dict) -> str | None:
    """The player active last turn, when the turn's roots may merge over their land taps: with no
    recorded play this turn, those taps can only matter through a payment, which `no_mana`
    rejects."""
    last = "expert" if side == "oppo" else "opponent"
    return last if previous_turn(game.meta, side, n) and not allow[last] else None


def distinct_roots(
    helper: Helper, ps: list[dict], seed: int, allow: dict | None, no_mana: str | None
) -> dict[str, tuple[dict, dict, list[int]]] | str:
    """The distinct roots of `ps`, each with its first start, its view and the indices in `ps` of
    every start that gave it, or the first root's failure. All share one mode, so their
    fingerprints (or merge keys, under `no_mana`) compare."""
    roots: dict[str, tuple[dict, dict, list[int]]] = {}
    for i, p in enumerate(ps):
        r = start_root(helper, p, seed, allow, no_mana)
        if isinstance(r, str):
            return r
        roots.setdefault(r["merge_key" if no_mana else "fingerprint"], (p, r["state"], []))[
            2
        ].append(i)
    return roots


def _uncolored(x: Any) -> Any:
    if isinstance(x, dict):
        return {k: _uncolored(v) for k, v in x.items() if k != "chosen_colors"}
    return [_uncolored(v) for v in x] if isinstance(x, list) else x


def _unseen(c: dict, zone: str) -> bool:
    # A hidden card with state (a counter, an `exiled_with` link) is a fact, and so is a known one.
    return (zone == "library" and bool(c.get("sampled"))) or (
        bool(c.get("hidden")) and set(c) <= {"id", "hidden"}
    )


def _seen(view: dict) -> dict:
    """A root view without chosen colors and without the cards nobody saw where they could differ:
    stateless hidden cards in graveyards, exile and libraries, and sampled library cards.

    The cards kept there lose their IDs too: Forge numbers cards in zone order, so an unseen card
    in the graveyard instead of the library shifts the IDs of the known cards after it. A card
    elsewhere that names one of them by ID still differs, which only keeps roots apart."""
    view = _uncolored(view)
    for who in ("expert", "opponent"):
        p = view[who]
        view[who] = p | {
            z: [{k: v for k, v in c.items() if k != "id"} for c in p[z] if not _unseen(c, z)]
            for z in ("graveyard", "exile", "library")
            if z in p
        }
    return view


def root_groups(
    roots: dict[str, tuple[dict, dict, list[int]]], placed: bool = True
) -> list[list[int]]:
    """Indices of `roots` grouped by their view without chosen colors and, with `placed`, without
    unseen cards (`_seen`): roots in a group differ only by the color a land chose or where unseen
    cards went, which the cap on histories counts once. Roots with equal views never share a group
    (their fingerprints differ for a reason the view doesn't show), so only a color or a placement
    tells roots apart within one."""
    by: dict[str, list[tuple[set[str], list[int]]]] = {}
    key = _seen if placed else _uncolored
    for i, (_, view, _) in enumerate(roots.values()):
        slots = by.setdefault(json.dumps(key(view), sort_keys=True), [])
        full = json.dumps(view, sort_keys=True)
        if (slot := next((s for s in slots if full not in s[0]), None)) is None:
            slots.append(slot := (set(), []))
        slot[0].add(full)
        slot[1].append(i)
    return [ids for slots in by.values() for _, ids in slots]


def too_many_roots(roots: dict[str, tuple[dict, dict, list[int]]]) -> tuple[str, ...] | None:
    """The aspects the first two histories differ in when there are too many roots, else None."""
    # Groups are counted before refusing: a pick's placements are one history, so many placements
    # of one unseen card don't make a game too_many.
    groups = root_groups(roots)
    if len(roots) <= MAX_COLOR_VARIANTS and len(groups) <= MAX_HISTORIES:
        return None
    views = [v for _, v, _ in roots.values()]
    reps = [views[g[0]] for g in groups]
    return tuple(sorted(view_differences(*(reps if len(reps) > 1 else views)[:2])))


def _key(view: Any) -> str:
    return json.dumps(view, sort_keys=True)


def placement_picked(views: list[dict]) -> bool:
    """Whether the views differ by more than a chosen color: by where unseen cards went."""
    return len({_key(_uncolored(v)) for v in views}) > 1


def placements(views: list[dict]) -> list[dict]:
    """The first of `views` with each placement of unseen cards: a group's colors stay one view,
    the first, as the cap counts them."""
    first: dict[str, dict] = {}
    for v in views:
        first.setdefault(_key(_uncolored(v)), v)
    return list(first.values())


def placed_can_act(game: Game, n: int, views: list[dict], lk: Lookups) -> bool:
    """Whether a card a pick among `views` placed could be one that acts from the graveyard
    (flashback): the puzzle would hide a play the real game had, or offer one it didn't. The
    expert's placed card is one of their sampled library cards; the opponent's, one of their cards
    the record has shown (an unseen one is as unknown as any hidden card the rebuild keeps)."""
    differ = [w for w in ("expert", "opponent") if placement_picked([{w: v[w]} for v in views])]
    names = {c["name"] for v in views for c in v["expert"].get("library", []) if c.get("sampled")}
    cards = {
        "expert": names,
        "opponent": {o.name for o in seen_cards(game, n, lk)},
    }
    return any(acts_from_graveyard(m, lk) for w in differ for m in cards[w])


def deck_cards(game: Game, lk: Lookups) -> list[OracleCard]:
    """The expert's deck, a card for each copy."""
    return [o for name, k in game.meta.deck.items() if (o := lk.oracle.get(name)) for _ in range(k)]


def seen_cards(game: Game, n: int, lk: Lookups) -> list[OracleCard]:
    """The opponent's cards the record shows through user turn `n`, that turn's own record
    included: what they cast and played, and each turn's board. A card on the board turn after
    turn is one card, so the board counts by its largest turn, and casts add up."""
    cast, board = Counter[int](), Counter[int]()
    for (side, m), t in game.turns.items():
        if turn_order(game.meta, side, m) > turn_order(game.meta, "user", n):
            continue
        cast.update(t.oppo_instants_sorceries_cast)
        if side == "oppo":
            cast.update(t.lands_played + t.creatures_cast + t.non_creatures_cast)
        board |= Counter(
            t.eot_oppo_lands_in_play
            + t.eot_oppo_creatures_in_play
            + t.eot_oppo_non_creatures_in_play
        )
    return [o for i, k in (cast | board).items() if (o := lk.oracle_of(i)) for _ in range(k)]


def colors_of_roots(
    game: Game, n: int, roots: list[tuple[dict, dict]], alive: list[int], lk: Lookups
) -> tuple[tuple[str, dict], ...]:
    """When the (position, view) `roots` differ by the color a land chose: the colors of the
    `alive` ones, each with the first position that has it, in `color_order` of the Room's
    player's deck, or for the opponent's Room the cards of theirs seen. Empty when no color
    varied, even if the record has since left one root."""
    chosen = [chosen_colors(v) for _, v in roots]
    # Only the first land whose color varies is the Room: a second one's colors ride along with
    # whichever root had the first's color first. Two such lands in one history is not expected.
    varying = varying_colors([v for _, v in roots])
    if not varying or any(varying[0] not in c for c in chosen):
        return ()
    first: dict[str, dict] = {}
    for i in alive:
        first.setdefault(chosen[i][varying[0]], roots[i][0])
    mine = any(c["id"] == varying[0] for c in roots[0][1]["expert"]["battlefield"])
    cards = deck_cards(game, lk) if mine else seen_cards(game, n, lk)
    return tuple((color, first[color]) for color in color_order(first, cards))


def _last_turn(game: Game) -> tuple[Side, int]:
    return max(game.turns, key=lambda t: turn_order(game.meta, *t))


def replay_roots(
    helper: Helper,
    roots: dict[str, tuple[dict, dict, list[int]]],
    game: Game,
    side: Side,
    n: int,
    lk: Lookups,
    seed: int,
    max_steps: int,
    allow: dict,
    no_mana: str | None,
    export: bool = True,
) -> Played:
    rec = recorded_turn(game, n, lk, side)
    final = _last_turn(game) == (side, n)
    played = Played([], [], None, 0)
    for p, *_ in roots.values():
        replayed = replay_turn(helper, p, rec, allow, lk, seed, max_steps, no_mana)
        played = played._replace(steps=played.steps + replayed.steps)
        if replayed.reason is not None and replayed.reason not in KILLS:
            return played._replace(fatal=replayed.reason)
        if replayed.reason:
            field = replayed.failed or "-"
            played.kills.append(Kill(replayed.reason, side, n, field, final))
        for _, path, end in replayed.ends:
            over = bool(end.get("game_over"))
            played = played._replace(fitting=played.fitting + 1, ended=played.ended + over)
            if over or not export:
                continue
            x = export_end(helper, p, seed, path, allow, no_mana)
            if isinstance(x, str):
                return played._replace(fatal=x)
            played.exports.append(x)
    return played


def play_turn(
    helper: Helper,
    positions: list[dict],
    game: Game,
    side: Side,
    n: int,
    lk: Lookups,
    seed: int,
    max_steps: int,
    export: bool = True,
) -> Played:
    """Roots the turn's start `positions`, merges the roots, and replays and exports each. A
    root's failure or `too_many_histories` is the fatal reason. `export=False` leaves the ends of
    the last turn that will be looked at unexported."""
    allow = allow_lists(game, side, n, lk)
    no_mana = merged_taps(game, side, n, allow)
    roots = distinct_roots(helper, positions, seed, allow, no_mana)
    if isinstance(roots, str):
        return Played([], [], roots, 0)
    if too_many_roots(roots) is not None:
        return Played([], [], "too_many_histories", 0)
    return replay_roots(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana, export)


def _fits(
    helper: Helper,
    game: Game,
    exports: list[dict],
    side: Side,
    n: int,
    turns: int,
    lk: Lookups,
    seed: int,
    max_steps: int,
    tap_opponent: bool,
) -> Fit:
    last = _last_turn(game)
    kills: list[Kill] = []
    over = False
    for i in range(turns):
        if (side, n) not in game.turns:
            break
        starts = []
        for e in exports:
            p = next_position(e, game, side, n, lk, seed)
            if not isinstance(p, str):
                starts.append(p)
            elif p in KILLS:
                kills.append(Kill(p, side, n, "library", (side, n) == last))
            else:
                return Fit(None, why=f"{p}@{side}{n}")
        if not starts:
            return Fit(False, tuple(kills))
        if tap_opponent and i == 0:
            starts = [lands_tapped(p, lk) for p in starts]
        # The ends of a turn nobody reads next are never exported.
        more = i + 1 < turns and next_turn(game.meta, side, n) in game.turns
        played = play_turn(helper, starts, game, side, n, lk, seed, max_steps, more)
        kills += played.kills
        if played.fatal:
            return Fit(None, why=f"{played.fatal}@{side}{n}")
        if not played.fitting:
            return Fit(False, tuple(kills))
        # A fitting game over before the last record contradicts the record, not a hypothesis.
        if played.ended and (side, n) != last:
            return Fit(None, why=game_over_reason(side, n))
        over = played.ended == played.fitting
        if not more:
            break
        exports, (side, n) = played.exports, next_turn(game.meta, side, n)
    return Fit(True, over=over)


def fits_later(
    helper: Helper,
    game: Game,
    exports: list[dict],
    side: Side,
    n: int,
    turns: int,
    lk: Lookups,
    seed: int,
    max_steps: int,
    tap_opponent: bool = False,
) -> Fit:
    """Whether one hypothesis's `exports` (from the turn before `(side, n)`) fit the record of the
    next `turns` turns. It stops at the first turn with no record. `tap_opponent` taps the
    opponent's lands at the first turn, as a requested turn's start does.

    A library or reveal kill rests on a sampled library, so it counts only if the same kill comes
    again under `seed + 1`, redraw included; otherwise the result is inconclusive."""
    args = (helper, game, exports, side, n, turns, lk)

    def sampled(fit: Fit) -> list[Kill]:
        return [k for k in fit.kills if k.reason in _SAMPLED]

    fit = _fits(*args, seed, max_steps, tap_opponent)
    if fit.fits is not False or not sampled(fit):
        return fit
    again = _fits(*args, seed + 1, max_steps, tap_opponent)
    if again.fits is False and set(sampled(fit)) <= set(sampled(again)):
        return fit
    first = min(sampled(fit), key=lambda k: turn_order(game.meta, k.side, k.n))
    return Fit(None, why=f"seed_dependent@{first.side}{first.n}")


def settle_outcomes(
    helper: Helper,
    game: Game,
    n: int,
    position: dict,
    outcomes: frozenset[Outcome],
    lk: Lookups,
    seed: int,
    max_steps: int,
    choice: dict | None = None,
) -> tuple[Outcome | str, tuple[str, ...]]:
    """Which of an ambiguous puzzle turn's `outcomes` the later turns' record leaves standing, or
    why none does, and every kill the evidence made.

    The graph that found `outcomes` runs the opponent as Forge's AI, but later turns are replayed
    from replay mode's ends, which enumerate both players. So a replay-mode Outcome the graph
    missed is harmless, but one the graph found and replay mode didn't means the two modes disagree
    about the turn, and a survivor the graph never found can't be the puzzle's line: both reject.
    More Outcomes than `MAX_HISTORIES` reject without replaying, as `history.rebuild_game` caps
    roots."""
    allow = allow_lists(game, "user", n, lk)
    replayed = replay_turn(
        helper, position, recorded_turn(game, n, lk), allow, lk, seed, max_steps, choice=choice
    )
    if replayed.reason is not None:
        return f"{replayed.reason}@user{n}", ()
    groups: dict[Outcome, list[tuple[tuple[int, ...], dict]]] = {}
    for _, path, end in replayed.ends:
        groups.setdefault(outcome(end["state"], lk), []).append((path, end))
    if not outcomes <= groups.keys():
        return "mode_mismatch", ()
    later = next_turn(game.meta, "user", n)
    if later not in game.turns:
        return "several", ()
    if any(end.get("game_over") for _, end in sum(groups.values(), [])):
        return game_over_reason("user", n), ()
    if len(groups) > MAX_HISTORIES:
        return "too_many_outcomes", ()
    fits = []
    for ends in groups.values():
        exports = []
        for path, _ in ends:
            x = export_end(helper, position, seed, path, allow, None, choice)
            if isinstance(x, str):
                return f"{x}@user{n}", ()
            exports.append(x)
        fits.append(fits_later(helper, game, exports, *later, HORIZON, lk, seed, max_steps))
    keys = list(groups)
    kills = tuple(str(k) for f in fits for k in f.kills)
    chosen = _choose(fits, lambda i, j: outcome_differs(keys[i], keys[j]))
    if isinstance(chosen, str):
        return chosen, kills
    return (keys[chosen], kills) if keys[chosen] in outcomes else ("several", kills)


def settle_roots(
    helper: Helper,
    game: Game,
    n: int,
    roots: list[tuple[list[dict], list[dict]]],
    lk: Lookups,
    seed: int,
    max_steps: int,
) -> tuple[int | str, tuple[str, ...]]:
    """Which of requested turn `n`'s `roots` (each with its views and the previous turn's exports
    that start it) the record of the puzzle turn and the turns after it leaves standing, or why
    none does, and every kill the evidence made.

    A root with several views is one placement each (`root_groups`), any of which may be the real
    one, so a kill must be attributable whichever they are: the aspects every pair differs in."""
    fits = [
        fits_later(helper, game, ex, "user", n, 1 + HORIZON, lk, seed, max_steps, tap_opponent=True)
        for _, ex in roots
    ]
    kills = tuple(str(k) for f in fits for k in f.kills)

    def aspects(i: int, j: int) -> frozenset[str]:
        return frozenset.intersection(
            *(view_differences(a, b) for a in roots[i][0] for b in roots[j][0])
        )

    return _choose(fits, aspects), kills
