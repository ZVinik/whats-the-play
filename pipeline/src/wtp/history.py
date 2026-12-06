"""Replays one recorded turn, either player's, by driving the helper's `step` command
(forge-helper/README.md: step, Replay mode).

The walk asks for one decision at a time from Python instead of a whole graph from Java. The record
prunes nearly every option, so Forge only ever builds the nodes that are still consistent, and the
matching rule stays in one place (`matching.option_progress`), shared with 3a's `match_lines`.

`rebuild_game` chains the turns. Each turn's end is exported as a position, and the next turn
starts from it with what that turn's record proves put where the turn will look for it. Every
consistent history is carried, up to MAX_HISTORIES; a puzzle turn is used only if all of them
start it the same way. What the record can't say (library order, the opponent's hidden cards)
is sampled or hidden, never guessed into a kept position: a wrong guess fails a later check.
Histories that differ only by where unseen cards went (a surveil or mill of earlier turns) are
one history, and the puzzle turn starts from the first the later turns don't kill (`PICKED`,
ruling R7); its card stays hidden and `position.rebuilt_gaps` rejects what the pick decided.

Ends of a turn merge (the helper's `merge_key`) only over the taps of the non-active player's
lands that will untap: the mana the active player left up is a real choice the next turn can
prove. The next turn's roots may merge over the taps of the player who was just active too, but
only while that player has no recorded play on it, since then the merged histories differ only
in mana nothing spends. A payment of theirs (a ward tax, an "unless you pay") would spend it, so
that turn is replayed with `no_mana` and such a payment rejects as `land_profile_payment`.

`fits_later` replays one hypothesis over the turns after a puzzle turn, as evidence: a hypothesis
is removed only by a `KILLS` reason, and `_choose` accepts the removal only when the killed
field is one the hypotheses' difference can change (`_RELEVANT`)."""

import copy
import json
import random
import re
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from itertools import count
from typing import Any, NamedTuple

from wtp.board import Board, board_at_end
from wtp.filters import TAP_MANA_ABILITY, UNTAPS, Lookups
from wtp.forge import Helper, HelperError
from wtp.matching import (
    FIELDS,
    Names,
    Outcome,
    Progress,
    Recorded,
    activated_texts,
    card_names,
    chosen_colors,
    end_failure,
    end_matches,
    fired_progress,
    is_land,
    logged_activations,
    normalise_face,
    option_progress,
    outcome,
    outcome_differs,
    pruned_field,
    recorded_turn,
    varying_colors,
)
from wtp.oracle import (
    OracleCard,
    color_order,
    grants_mana_ability,
    is_nonland_mana_source,
    makes_mana_on_trigger,
    mana_produced,
    treasures_created,
)
from wtp.position import acts_from_graveyard, arena_name, card_identity, front_face, identities
from wtp.replay import Game, Side, TurnSummary, next_turn, previous_turn, turn_order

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
                **_no_mana(no_mana),
                **({"held_up": True} if held_up else {}),
                **_choice(choice),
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


MAX_HISTORIES = 8
# Roots that differ only by the color a land chose, or where unseen cards went (`_seen`), count
# once toward MAX_HISTORIES, since the record's later turns tell the colors apart cheaply and a
# placement is picked (`PICKED`); all roots together are capped here.
MAX_COLOR_VARIANTS = 25
# The detail of a rebuild whose start is one of several histories that differ only by where unseen
# cards went (a surveil or mill of the sampled library, ruling R7). `position.rebuilt_gaps` hides
# what that placement decided.
PICKED = "picked:graveyard"
# The reasons that drop one history as inconsistent with the record. Any other reason means a
# history was never compared, so the rebuild ends there.
KILLS = frozenset({"no_match", "trigger_unfired", "library_mismatch", "reveal_mismatch"})
# The kills that come from a sampled library, so a second seed must reproduce them.
_SAMPLED = frozenset({"library_mismatch", "reveal_mismatch"})
# How many turns after the puzzle turn can serve as evidence: the opponent's next and the expert's.
HORIZON = 2
# A 40-card deck minus a 7-card hand. Each opponent mulligan bottoms one more card.
OPPONENT_LIBRARY = 33
_ZONES = ("hand", "battlefield", "graveyard", "exile", "library")
# What a hidden card keeps (forge-helper/README.md, Card flags): its state, never its identity.
_HIDDEN_STATE = ("id", "tapped", "counters", "attached_to", "extra")
# The zones `matching.end_state` compares by name.
_PROVEN = ("hand", "battlefield")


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


def _named(cards: list[dict], lk: Lookups) -> Counter[str]:
    return Counter(card_identity(c["name"], lk) for c in cards if "name" in c)


def kept_hand(game: Game, lk: Lookups) -> Counter[str] | None:
    on_play = game.meta.on_play
    t = game.turns.get(("user" if on_play else "oppo", 1))
    if t is None:
        return None
    hand = identities(t.eot_user_cards_in_hand, lk)
    if on_play:
        # Turn 1 on the play has no draw step, so undoing its own record gives the kept hand.
        used = t.lands_played + t.creatures_cast + t.non_creatures_cast
        hand.update(identities(used + t.user_instants_sorceries_cast + t.cards_discarded, lk))
        hand.subtract(identities(t.cards_drawn, lk))
    consistent = all(k >= 0 for k in hand.values()) and hand <= identities(game.opening_hand, lk)
    return hand if consistent and hand.total() == 7 - game.meta.mulligans else None


def opening_position(game: Game, lk: Lookups, seed: int) -> dict | str:
    kept = kept_hand(game, lk)
    if kept is None:
        return "mulligan_unknown"
    opening = identities(game.opening_hand, lk)
    deck = Counter[str]()
    for name, k in game.meta.deck.items():
        deck[card_identity(name, lk)] += k
    # A deck that can't hold the opening hand is the wrong deck, and so is a library built on it.
    if not opening <= deck:
        return "library_mismatch"
    rng = random.Random(f"{seed}:{game.meta.key}:library")
    library = sorted((deck - opening).elements())
    rng.shuffle(library)
    bottom = sorted((opening - kept).elements())
    rng.shuffle(bottom)
    ids = count(1)

    def card(name: str, **flags: bool) -> dict:
        return {"id": next(ids), "name": front_face(name, lk), **flags}

    def hidden(k: int) -> list[dict]:
        return [{"id": next(ids), "hidden": True} for _ in range(k)]

    def player(hand: list[dict], library: list[dict]) -> dict:
        return {"life": 20, "lands_played": 0, "hand": hand, "battlefield": [], "graveyard": [],
                "exile": [], "library": library}  # fmt: skip

    expert = player(
        [card(c) for c in sorted(kept.elements())],
        [card(c, sampled=True) for c in library + bottom],
    )
    om = game.meta.opp_mulligans
    return {
        "turn": 1,
        "active": "expert" if game.meta.on_play else "opponent",
        "phase": "UNTAP",
        "expert": expert,
        "opponent": player(hidden(7 - om), hidden(OPPONENT_LIBRARY + om)),
    }


def _next_card(c: dict, zone: str) -> dict:
    # An UNTAP load skips the cleanup that removes marked damage (Task 1).
    c = {k: v for k, v in c.items() if k != "damage"}
    if zone in _PROVEN:
        # The export passed `end_matches`, which compares these zones by name, so the name is
        # proven. Only its origin was guessed (the library top, Review Focus 4); a wrong guess
        # leaves the sampled library one copy off, which can fail a later check, never invent
        # a public fact.
        c.pop("sampled", None)
    elif c.get("sampled") and zone in ("graveyard", "exile"):
        # It left the library unseen (a mill, a surveil), so its sampled name was never true.
        return {k: v for k, v in c.items() if k in _HIDDEN_STATE} | {"hidden": True}
    return c


def _redraw(library: list[dict], rng: random.Random) -> list[dict]:
    """The sampled cards dealt again into their own places, so histories that differ only in
    cards nobody saw (a scry, a seeded shuffle) are one history. For the same reason the places
    take the cards' IDs in sorted order."""
    slots = [i for i, c in enumerate(library) if c.get("sampled")]
    cards = sorted((library[i] for i in slots), key=lambda c: c["name"])
    ids = sorted(c["id"] for c in cards)
    rng.shuffle(cards)
    out = list(library)
    for i, c, id_ in zip(slots, cards, ids, strict=True):
        out[i] = {**c, "id": id_}
    return out


def next_position(
    export: dict, game: Game, side: Side, n: int, lk: Lookups, seed: int
) -> dict | str:
    """The position that starts turn `(side, n)`, from the previous turn's export."""
    turn = turn_order(game.meta, side, n)
    p = {**export, "turn": turn, "active": "expert" if side == "user" else "opponent",
         "phase": "UNTAP"}  # fmt: skip
    for who in ("expert", "opponent"):
        # A sampled exile card is hidden (`_next_card`), and a hidden card reloads as a
        # placeholder, which its host's leaving would put onto the battlefield in its place.
        if any(c.get("sampled") and c.get("until_leaves") for c in export[who].get("exile", [])):
            return "hidden_until_leaves"
        player = {**export[who], "lands_played": 0}
        for zone in _ZONES:
            player[zone] = [_next_card(c, zone) for c in player.get(zone, [])]
        p[who] = player
    rng = random.Random(f"{seed}:{game.meta.key}:{turn}")
    p["expert"]["library"] = _redraw(p["expert"]["library"], rng)
    return _for_turn(p, game, side, n, lk)


def _for_turn(p: dict, game: Game, side: Side, n: int, lk: Lookups) -> dict | str:
    """Puts what the record of turn `(side, n)` proves where the turn will look for it: the
    expert's known library top, and the opponent's cards in place of hidden ones. Changes the
    cards of `p`, which must be the caller's own copy."""
    t = game.turns[(side, n)]
    mine = side == "user"
    e = p["expert"]
    drawn, tutored = (t.cards_drawn, t.cards_tutored) if mine else ((), ())
    explained = _explained(e["hand"], t, mine, lk)
    arrived = identities(t.eot_user_cards_in_hand, lk) - explained
    discarded = identities(t.cards_discarded, lk) - explained
    library, top = list(e["library"]), []

    def take(name: str, known: bool) -> bool:
        key = card_identity(name, lk)
        i = next((i for i, c in enumerate(library) if _identity(c, lk) == key), None)
        if i is None:
            return False
        c = library.pop(i)
        top.append({k: v for k, v in c.items() if k != "sampled"} if known else c)
        return True

    if not all(take(arena_name(i, lk), True) for i in drawn):
        return "library_mismatch"
    # The record proves these reached the hand, not that they came from the library (a return
    # from the graveyard, a bounce), so they stay sampled. A wrong guess fails a later check.
    later = [*(arena_name(i, lk) for i in tutored), *sorted(arrived.elements())]
    for name in later + sorted(discarded.elements()):
        take(name, False)
    e["library"] = top + library
    # On the expert's turn, a discard the expert's hand can't explain is the opponent's.
    theirs = discarded if mine else identities(t.cards_discarded, lk)
    return p if _reveal(p["opponent"], t, not mine, theirs, lk) else "reveal_mismatch"


def _explained(hand: list[dict], t: TurnSummary, mine: bool, lk: Lookups) -> Counter[str]:
    """The expert's cards a turn's record can account for: the hand it starts with, and on the
    expert's own turn its recorded draws and tutors."""
    return _named(hand, lk) + identities(t.cards_drawn + t.cards_tutored if mine else (), lk)


def _identity(c: dict, lk: Lookups) -> str | None:
    return card_identity(c["name"], lk) if "name" in c else None


def _flashback(name: str, lk: Lookups) -> bool:
    o = lk.oracle.get(name)
    return o is not None and "Flashback" in o.keywords


def _reveal(
    o: dict, t: TurnSummary, their_turn: bool, discarded: Counter[str], lk: Lookups
) -> bool:
    """Names one of the opponent's hidden cards for each card they use this turn. Hidden cards
    are `Wastes` placeholders Forge never offers, so an unrevealed play could never be made."""
    own = t.lands_played + t.creatures_cast + t.non_creatures_cast if their_turn else ()
    # A copy they can cast from outside the hidden zones needs no reveal.
    known = Counter(c["name"] for c in o["exile"] if c.get("on_adventure")) + Counter(
        c["name"] for c in o["graveyard"] if "name" in c and _flashback(c["name"], lk)
    )
    from_hand = [arena_name(i, lk) for i in (t.lands_played if their_turn else ())]
    casts = (t.creatures_cast + t.non_creatures_cast if their_turn else ()) + (
        t.oppo_instants_sorceries_cast
    )
    for face in (arena_name(i, lk) for i in casts):
        if known[face] > 0:
            known[face] -= 1
        else:
            from_hand.append(face)
    from_hand += sorted(discarded.elements())
    # A card that entered their battlefield unplayed (a searched-for basic) came from the
    # library, and in replay mode a search never finds a placeholder, so it must be named.
    # On the expert's turn the reveal stays in a puzzle position (no export hides the library
    # again), at the bottom of the opponent's library: nothing the turn can do reads it unless
    # a card reads their library, which the position's gaps reject.
    tutored = t.cards_tutored if their_turn else ()
    end = t.eot_oppo_lands_in_play + t.eot_oppo_creatures_in_play + t.eot_oppo_non_creatures_in_play
    start = _named([c for c in o["battlefield"] if not c.get("token")], lk)
    entered = identities(end, lk) - start - identities(own + tutored, lk)
    from_library = [*(arena_name(i, lk) for i in tutored), *sorted(entered.elements())]
    hand = [c for c in o["hand"] if c.get("hidden")]
    library = [c for c in o["library"] if c.get("hidden")]
    # A search looks through the whole library but a draw takes the top, so searched-for cards
    # go at the bottom, out of reach of this turn's draws.
    for names, pool in ((from_hand, hand + library), (from_library, library[::-1])):
        for name in names:
            c = next((c for c in pool if c.get("hidden")), None)
            if c is None:
                return False
            del c["hidden"]
            c["name"] = front_face(name, lk)
    return True


def _no_mana(player: str | None) -> dict:
    return {} if player is None else {"no_mana": player}


def _choice(choice: dict | None) -> dict:
    # The color a pinned puzzle turn was built with: a replay without it meets the decision the
    # pinned graph never had.
    return {} if not choice else {"choice_overrides": choice}


def _root(
    helper: Helper, p: dict, seed: int, allow: dict | None, no_mana: str | None
) -> dict | str:
    fields = ({} if allow is None else {"allow": allow}) | _no_mana(no_mana)
    try:
        r = helper.request("step", position=p, seed=seed, path=[], **fields)
    except HelperError as e:
        if e.code == "helper_died":
            raise
        return f"step:{e.code}"
    return f"unsupported:{r['reason']}" if r["kind"] == "rejected" else r


def _export(
    helper: Helper,
    p: dict,
    seed: int,
    path: tuple[int, ...],
    allow: dict,
    no_mana: str | None,
    choice: dict | None = None,
) -> dict | str:
    try:
        r = helper.request(
            "export", position=p, seed=seed, path=list(path), allow=allow, **_no_mana(no_mana),
            **_choice(choice),
        )  # fmt: skip
    except HelperError as e:
        if e.code == "helper_died":
            raise
        named = e.code == "export_mismatch" or e.code.startswith("export_unsupported:")
        return e.code if named else f"export:{e.code}"
    return r["position"]


def _lands_tapped(p: dict, lk: Lookups) -> dict:
    """`opponent_provably_tapped_out` proved every opponent land tapped at a candidate turn, but
    a history the replay kept can show one untapped: the record never says which lands paid."""
    battlefield = [
        {**c, "tapped": True} if "name" in c and is_land(c["name"], lk) else c
        for c in p["opponent"]["battlefield"]
    ]
    return {**p, "opponent": {**p["opponent"], "battlefield": battlefield}}


def _differs(a: dict, b: dict) -> frozenset[str]:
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


def _merged_taps(game: Game, side: Side, n: int, allow: dict) -> str | None:
    """The player active last turn, when the turn's roots may merge over their land taps: with no
    recorded play this turn, those taps can only matter through a payment, which `no_mana`
    rejects."""
    last = "expert" if side == "oppo" else "opponent"
    return last if previous_turn(game.meta, side, n) and not allow[last] else None


def _roots(
    helper: Helper, ps: list[dict], seed: int, allow: dict | None, no_mana: str | None
) -> dict[str, tuple[dict, dict, list[int]]] | str:
    """The distinct roots of `ps`, each with its first start, its view and the indices in `ps` of
    every start that gave it, or the first root's failure. All share one mode, so their
    fingerprints (or merge keys, under `no_mana`) compare."""
    roots: dict[str, tuple[dict, dict, list[int]]] = {}
    for i, p in enumerate(ps):
        r = _root(helper, p, seed, allow, no_mana)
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


def _groups(roots: dict[str, tuple[dict, dict, list[int]]], placed: bool = True) -> list[list[int]]:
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


def _too_many(roots: dict[str, tuple[dict, dict, list[int]]]) -> tuple[str, ...] | None:
    """The aspects the first two histories differ in when there are too many roots, else None."""
    # Groups are counted before refusing: a pick's placements are one history, so many placements
    # of one unseen card don't make a game too_many.
    groups = _groups(roots)
    if len(roots) <= MAX_COLOR_VARIANTS and len(groups) <= MAX_HISTORIES:
        return None
    views = [v for _, v, _ in roots.values()]
    reps = [views[g[0]] for g in groups]
    return tuple(sorted(_differs(*(reps if len(reps) > 1 else views)[:2])))


def _key(view: Any) -> str:
    return json.dumps(view, sort_keys=True)


def _picked(views: list[dict]) -> bool:
    """Whether the views differ by more than a chosen color: by where unseen cards went."""
    return len({_key(_uncolored(v)) for v in views}) > 1


def _placements(views: list[dict]) -> list[dict]:
    """The first of `views` with each placement of unseen cards: a group's colors stay one view,
    the first, as the cap counts them."""
    first: dict[str, dict] = {}
    for v in views:
        first.setdefault(_key(_uncolored(v)), v)
    return list(first.values())


def _placed_can_act(game: Game, n: int, views: list[dict], lk: Lookups) -> bool:
    """Whether a card a pick among `views` placed could be one that acts from the graveyard
    (flashback): the puzzle would hide a play the real game had, or offer one it didn't. The
    expert's placed card is one of their sampled library cards; the opponent's, one of their cards
    the record has shown (an unseen one is as unknown as any hidden card the rebuild keeps)."""
    differ = [w for w in ("expert", "opponent") if _picked([{w: v[w]} for v in views])]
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


def _color_roots(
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


def _game_over(side: Side, n: int) -> str:
    """The reason for a fitting end that is game over on a turn the record says went on: the end
    contradicts the record rather than one hypothesis, and exporting around it would drop its
    history without a name."""
    return f"game_over@{side}{n}"


def _last_turn(game: Game) -> tuple[Side, int]:
    return max(game.turns, key=lambda t: turn_order(game.meta, *t))


def _replay_roots(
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
            x = _export(helper, p, seed, path, allow, no_mana)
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
    no_mana = _merged_taps(game, side, n, allow)
    roots = _roots(helper, positions, seed, allow, no_mana)
    if isinstance(roots, str):
        return Played([], [], roots, 0)
    if _too_many(roots) is not None:
        return Played([], [], "too_many_histories", 0)
    return _replay_roots(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana, export)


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
            starts = [_lands_tapped(p, lk) for p in starts]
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
            return Fit(None, why=_game_over(side, n))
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
    More Outcomes than `MAX_HISTORIES` reject without replaying, as `rebuild_game` caps roots."""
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
        return _game_over("user", n), ()
    if len(groups) > MAX_HISTORIES:
        return "too_many_outcomes", ()
    fits = []
    for ends in groups.values():
        exports = []
        for path, _ in ends:
            x = _export(helper, position, seed, path, allow, None, choice)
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

    A root with several views is one placement each (`_groups`), any of which may be the real
    one, so a kill must be attributable whichever they are: the aspects every pair differs in."""
    fits = [
        fits_later(helper, game, ex, "user", n, 1 + HORIZON, lk, seed, max_steps, tap_opponent=True)
        for _, ex in roots
    ]
    kills = tuple(str(k) for f in fits for k in f.kills)

    def aspects(i: int, j: int) -> frozenset[str]:
        return frozenset.intersection(*(_differs(a, b) for a in roots[i][0] for b in roots[j][0]))

    return _choose(fits, aspects), kills


class Held(NamedTuple):
    """What the expert held up going into the opponent's turn: `plays` as text ("Opt", "Stroke of
    Genius (X=3)", "Gideon's Lawkeeper: <ability>"), or `None` when it can't be graded, and the
    `unpriced` plays the helper couldn't price. `detail` is `determined` or `proven` when graded,
    else `ungraded:<why>`; `None` only where the turn never reached a grade."""

    plays: tuple[str, ...] | None
    unpriced: tuple[str, ...]
    detail: str | None


def play_text(p: dict) -> str:
    x = f" (X={p['x']})" if p["x"] is not None else ""
    return f"{p['name']}: {p['ability']}{x}" if p["ability"] is not None else f"{p['name']}{x}"


# What could make a cast on the opponent's turn cost less than the price the end of the puzzle turn
# leaves: mana added, lands or permanents untapped (a creature untapped, like Shore Up's, makes no
# mana unless it has a mana ability, and its entering is checked apart), or costs reduced.
_LESS = re.compile(r"\bcosts?\b[^.]*\bless\b", re.I)


# Any untap: of a creature or artifact it makes mana only if the expert has a mana ability to reuse.
_UNTAP_ANY = re.compile(r"(?<!doesn't )(?<!don't )\buntap\b(?! step)", re.I)

# A cast whose own cost fell by a count (attackers, graveyard cards, affinity, harmonize) shows
# nothing about the price held: the opponent's turn sets the count.
_SCALED_COST = re.compile(
    r"\bcosts?\b[^.]*\bless\b[^.]*\b(?:for each|where X is|equal to)\b|\b(?:affinity|harmonize)\b",
    re.I,
)


def _gains_mana(text: str, name: str = "", reuse: bool = False) -> bool:
    """Whether `text` (of the card called `name`; 17Lands writes CARDNAME) adds mana, makes a
    Treasure, untaps (any permanent when `reuse`) or reduces costs. A card's reduction of its own
    cost is the price the puzzle turn's end already counted, so it isn't a gain; "this turn costs
    {1} less" is another spell's reduction, and is."""
    me = "|" + re.escape(name) if name else ""
    own = re.sub(
        rf"(?:this (?!turn\b)\w+|cardname{me})"
        r" costs?\b[^.]*",
        "",
        text,
        flags=re.I,
    )
    return (
        mana_produced(text) != 0
        or treasures_created(text) != 0
        or bool(UNTAPS.search(text) or (reuse and _UNTAP_ANY.search(text)) or _LESS.search(own))
    )


def _user_permanents(b: Board) -> tuple[int, ...]:
    return b.user_lands + b.user_creatures + b.user_other


def _their_turn_gain(o: OracleCard) -> bool:
    """Whether a permanent the expert kept makes mana or Treasures, or untaps lands or permanents,
    on a trigger or an ability that the opponent's turn can use. A trigger that fires only on the
    expert's side (entering, "your upkeep", this creature attacking or dealing combat damage) is
    spent by then, but only when that event is the whole condition ("enters or dies" is not).
    Modal bullets are read as sentences of their own."""
    me = re.escape(o.name.lower())
    own_side = re.compile(
        rf"(?:when|whenever) (?:this \w+|{me}) (?:enters(?: the battlefield)?|attacks"
        r"|deals combat damage to a player),|at the beginning of your\b"
    )
    for sentence in re.split(r"[.\n•]", o.oracle_text):
        s = sentence.strip().lower()
        triggered = re.match(r"(?:when|whenever|at the beginning of)\b", s)
        if (
            treasures_created(s) != 0
            or makes_mana_on_trigger(replace(o, oracle_text=s))
            or (triggered and UNTAPS.search(s))
        ) and not own_side.match(s):
            return True
    return False


def _mana_gained(
    game: Game, key: tuple[Side, int], lk: Lookups, own: tuple[str, str | None] | None = None
) -> bool:
    """Whether the expert gained mana, or could have, on turn `key` (the opponent's, after the
    puzzle turn): a permanent with a mana ability entered under their control (a Treasure made
    there), or one of their plays adds mana, untaps or reduces costs. The record is unordered, so
    a cast there can't prove the price the end of the puzzle turn left: it may have paid less.
    Anything unknown counts as gained. `own` is the (name, ability) play being proven: what it
    gains alone doesn't count, since mana it makes can't have paid for it."""
    t, before = game.turns[key], previous_turn(game.meta, *key)
    if before not in game.turns:
        return True
    # What the expert had at the end of the puzzle turn: a permanent that makes mana or Treasures
    # where the opponent's turn can use it voids the evidence, and a mana ability makes an untap
    # of anything count.
    around = [lk.oracle_of(i) for i in _user_permanents(board_at_end(game.turns[before]))]
    if any(o is None or _their_turn_gain(o) for o in around):
        return True
    reuse = any(is_nonland_mana_source(o) or grants_mana_ability(o) for o in around if o)
    entered = Counter(_user_permanents(board_at_end(t))) - Counter(
        _user_permanents(board_at_end(game.turns[before]))
    )
    mine = lk.oracle.get(own[0]) if own else None
    treasures = (treasures_created(mine.oracle_text) or 0) if mine else 0
    for i in entered:
        o = lk.oracle_of(i)
        if o is None or "Land" in o.type_line:
            return True
        if lk.cards.name(i) == "Treasure":
            spent = min(entered[i], treasures)
            treasures -= spent
            if entered[i] > spent:
                return True
            continue
        if is_nonland_mana_source(o) or grants_mana_ability(o) or makes_mana_on_trigger(o):
            return True
        if _gains_mana(o.oracle_text, o.name, reuse):
            return True
    spells = [lk.oracle_of(i) for i in t.user_instants_sorceries_cast]
    logged = [lk.abilities.text(i) for i in t.user_abilities]
    if None in spells or None in logged:
        return True
    texts = []
    skipping = own is not None and own[1] is None
    for o in spells:
        if o is not None and skipping and o.name == own[0]:  # type: ignore[index]
            skipping = False
            continue
        if o is not None:
            texts.append((o.oracle_text, o.name))
    for x in logged:
        # A tapped land's or permanent's own mana ability is logged too, and is already priced.
        if x is None or TAP_MANA_ABILITY.match(x):
            continue
        if own and own[1] is not None and _shows(own[0], own[1], Counter(), (x,), lk):
            continue
        texts.append((x, ""))
    return any(_gains_mana(x, name, reuse) for x, name in texts)


_FLEXIBLE_COST = re.compile(r"\b(?:convoke|improvise|delve)\b", re.I)


def _shows(
    name: str, ability: str | None, spells: Counter[str], activations: Names, lk: Lookups
) -> bool:
    """Whether the opponent's turn shows the expert making this held play. A cast matches by name
    in `other_spells`, which holds instants and sorceries only, so a flash permanent never does. An
    activation matches the logged text of the card's ability it names, whole line or effect (17Lands
    logs either); Forge's wording that matches none of them takes any of the card's."""
    o = lk.oracle.get(name)
    if ability is None:
        # Their cost can fall with no mana gained: more creatures to tap, a fuller graveyard.
        flexible = o and (
            _FLEXIBLE_COST.search(o.oracle_text) or _SCALED_COST.search(o.oracle_text)
        )
        return spells[name] > 0 and not flexible
    lines = (normalise_face(x, name, o) for x in o.oracle_text.splitlines()) if o else ()
    abilities = [a for line in lines if (a := activated_texts(line))]
    text = normalise_face(ability, name, o)
    mine = [a for a in abilities if a & {text, text.partition(":")[2].strip()}]
    # With several abilities, wording that names none of them can't say which was activated.
    only = abilities if len(abilities) == 1 else []
    return any(x in a for x in activations for a in mine or only)


def settle_mana(
    helper: Helper,
    game: Game,
    n: int,
    position: dict,
    pinned: Outcome,
    lk: Lookups,
    seed: int,
    max_steps: int,
    choice: dict | None = None,
) -> Held:
    """What the expert held up at the end of puzzle turn `n`, as the plays they kept castable.

    The user's rule: the grade is that the expert held a play up going into the opponent's turn,
    not that they cast it, and a play counts at the cheapest it could cost there. Payment is never
    graded. The helper prices every play on each end that reaches `pinned` (Outcome ignores which
    lands paid, so several can). Ends holding the same plays are one group, and one group is
    `determined`. With several, the opponent's next turn can show which was real: a held play the
    expert made there, unless they gained mana there, which could have paid for it for less. The
    real group holds every such play; one left is `proven`."""
    allow = allow_lists(game, "user", n, lk)
    # Pricing every play at every end is slow, so only this replay asks for it.
    replayed = replay_turn(
        helper, position, recorded_turn(game, n, lk), allow, lk, seed, max_steps, held_up=True,
        choice=choice,
    )  # fmt: skip
    if replayed.reason is not None:
        return Held(None, (), f"ungraded:{replayed.reason}@user{n}")
    kept = [end for _, _, end in replayed.ends if outcome(end["state"], lk) == pinned]
    if not kept:
        return Held(None, (), "ungraded:mode_mismatch")
    if named := next((e["held_up"] for e in kept if isinstance(e["held_up"], str)), None):
        return Held(None, (), f"ungraded:{named}")
    if any(end.get("game_over") for end in kept):
        return Held(None, (), f"ungraded:{_game_over('user', n)}")
    unpriced = tuple(sorted({play_text(p) for e in kept for p in e["held_up"]["unpriced"]}))
    groups: dict[frozenset[tuple], set[tuple]] = {}
    for end in kept:
        key = frozenset((p["name"], p["ability"], p["x"]) for p in end["held_up"]["plays"])
        groups.setdefault(key, set()).update(
            (p["name"], p["ability"]) for p in end["held_up"]["unpriced"]
        )

    def graded(key: frozenset[tuple], how: str) -> Held:
        plays = (dict(zip(("name", "ability", "x"), p, strict=True)) for p in key)
        return Held(tuple(sorted(play_text(p) for p in plays)), unpriced, how)

    if len(groups) == 1:
        return graded(next(iter(groups)), "determined")
    later = next_turn(game.meta, "user", n)
    if later not in game.turns:
        return Held(None, unpriced, "ungraded:several")
    rec = recorded_turn(game, later[1], lk, later[0])
    # Only names held in hand or on the battlefield: a card drawn on that turn shows nothing about
    # the price held, and neither does a graveyard copy, which a drawn one could have undercut.
    owned = {
        card_identity(c["name"], lk)
        for e in kept
        for zone in ("hand", "battlefield")
        for c in e["state"]["expert"][zone]
        if "name" in c
    }
    spells, activations = Counter(rec.other_spells), rec.other_activations or ()
    shown = {
        (name, ability)
        for key in groups
        for name, ability, _ in key
        if card_identity(name, lk) in owned and _shows(name, ability, spells, activations, lk)
    }
    if not shown:
        return Held(None, unpriced, "ungraded:several")
    shown = {p for p in shown if not _mana_gained(game, later, lk, p)}
    if not shown:
        return Held(None, unpriced, "ungraded:mana_gained")
    # A group lacking a play the expert made couldn't have been the real one, unless one of its ends
    # couldn't price that play. Groups differing only in X hold the same (name, ability), so
    # evidence can't split them.
    alive = [k for k, maybe in groups.items() if shown <= {(n, a) for n, a, _ in k} | maybe]
    if not alive:
        return Held(None, unpriced, "ungraded:none")
    return (
        graded(alive[0], "proven") if len(alive) == 1 else Held(None, unpriced, "ungraded:several")
    )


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
    meta = game.meta
    first, second = ("user", "oppo") if meta.on_play else ("oppo", "user")
    exports: list[dict] = []
    kills: list[str] = []
    played = steps = 0
    dead: Rebuilt | None = None
    for k in range(1, turn_order(meta, "user", todo[-1]) + 1):
        side, n = (first, (k + 1) // 2) if k % 2 else (second, k // 2)
        if (side, n) not in game.turns:
            dead = Rebuilt(f"no_record@{side}{n}", None, 0, played, steps)
            break
        requested = side == "user" and n in todo
        allow = allow_lists(game, side, n, lk)
        starts = (
            [_for_turn(copy.deepcopy(opening), game, side, n, lk)]
            if k == 1
            else [next_position(e, game, side, n, lk, seed) for e in exports]
        )
        # Only an inconsistency drops one history. Any other failure means a consistent
        # history was never compared, so the rebuild ends there.
        reasons = [s for s in starts if isinstance(s, str)]
        if "hidden_until_leaves" in reasons:
            dead = Rebuilt(f"hidden_until_leaves@{side}{n}", None, 0, played, steps)
            break
        # A requested turn keeps its graph-mode start, where `_lands_tapped` already evens the
        # opponent's land taps out, and is compared in the mode the puzzle's graph runs in;
        # between turns, in the turn's replay mode.
        no_mana = None if requested else _merged_taps(game, side, n, allow)
        kept = [(i, p) for i, p in enumerate(starts) if not isinstance(p, str)]
        ps = [_lands_tapped(p, lk) if requested else p for _, p in kept]
        roots = _roots(helper, ps, seed, None if requested else allow, no_mana)
        if isinstance(roots, str):
            dead = Rebuilt(f"{roots}@{side}{n}", None, 0, played, steps)
            break
        views = [v for _, v, _ in roots.values()]
        if (too_many := _too_many(roots)) is not None:
            dead = Rebuilt("too_many_histories", None, len(roots), played, steps, too_many)
            break
        if not roots:
            dead = Rebuilt(f"{reasons[0]}@{side}{n}", None, 0, played, steps)
            break
        if requested:
            t = game.turns[(side, n)]
            chosen: int | str = 0
            found: tuple[str, ...] = ()
            differs = tuple(sorted(_differs(*views[:2]))) if len(roots) > 1 else None
            entries = list(roots.values())
            groups = _groups(roots)
            # A placed card that could act from the graveyard makes the placements real
            # differences: they stay apart, for the later turns to tell apart or not.
            if any(
                _placed_can_act(game, n, vs, lk)
                for g in groups
                if _picked(vs := [views[i] for i in g])
            ):
                groups = _groups(roots, placed=False)
            picked = False
            everyone = alive = entries

            def exported(js: list[int], exports=exports, kept=kept) -> list[dict]:
                return [exports[kept[j][0]] for j in js]

            if len(groups) > 1:
                members = [
                    (
                        _placements([views[i] for i in g]),
                        exported([j for i in g for j in entries[i][2]]),
                    )
                    for g in groups
                ]
                chosen, found = settle_roots(helper, game, n, members, lk, seed, max_steps)
            if not isinstance(chosen, str):
                everyone = [entries[i] for i in groups[chosen]]
                picked = _picked([v for _, v, _ in everyone])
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
                    alive = [
                        a for a, f in zip(alive, fits, strict=True) if f.fits is not False
                    ] or ([] if picked else alive)
                chosen = chosen if alive else "none"
            detail = None if len(roots) == 1 else PICKED if picked else "later_turns"
            if isinstance(chosen, str):
                r, detail = (
                    Rebuilt("ambiguous_history", None, len(roots), played, steps),
                    f"later_turns:{chosen}",
                )
            else:
                color_roots = _color_roots(
                    game,
                    n,
                    [(p, v) for p, v, _ in everyone],
                    [everyone.index(a) for a in alive],
                    lk,
                )
                start = color_roots[0][1] if color_roots else alive[0][0]
                # A discard the expert's cards can't explain was revealed into the opponent's
                # hand, and no export hides it again before the puzzle shows it.
                if identities(t.cards_discarded, lk) - _explained(
                    start["expert"]["hand"], t, True, lk
                ):
                    r = Rebuilt("discard_unattributed", None, 1, played, steps)
                else:
                    r = Rebuilt(None, start, 1, played, steps, color_roots=color_roots)
            out[n] = replace(r, differs=differs, kills=(*kills, *found), detail=detail)
            if n == todo[-1]:
                break
        result = _replay_roots(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana)
        steps, played = steps + result.steps, played + 1
        if result.fatal:
            dead = Rebuilt(f"{result.fatal}@{side}{n}", None, 0, played, steps)
            break
        if result.ended:
            dead = Rebuilt(_game_over(side, n), None, 0, played, steps)
            break
        if not result.exports:
            dead = Rebuilt(f"{result.kills[0].reason}@{side}{n}", None, 0, played, steps)
            break
        exports = result.exports
        kills += map(str, result.kills)
    for n in todo:
        if n not in out and dead is not None:
            out[n] = dead
    return {n: out[n] for n in wanted}
