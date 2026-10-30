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

Ends of a turn merge (the helper's `merge_key`) only over the taps of the non-active player's
lands that will untap: the mana the active player left up is a real choice the next turn can
prove. The next turn's roots may merge over the taps of the player who was just active too, but
only while that player has no recorded play on it, since then the merged histories differ only
in mana nothing spends. A payment of theirs (a ward tax, an "unless you pay") would spend it, so
that turn is replayed with `no_mana` and such a payment rejects as `land_profile_payment`."""

import copy
import random
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from itertools import count
from typing import Any

from wtp.filters import Lookups
from wtp.forge import Helper, HelperError
from wtp.matching import (
    FIELDS,
    Progress,
    Recorded,
    _is_land,
    card_names,
    end_failure,
    end_matches,
    fired_progress,
    logged_activations,
    option_progress,
    pruned_field,
    recorded_turn,
)
from wtp.position import _front, _identities, _name, card_identity
from wtp.replay import Game, Side, TurnSummary, turn_order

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
    failed = "triggers" if unfired else max(fields, key=FIELDS.index, default="-")
    return TurnReplay("trigger_unfired" if unfired else "no_match", (), steps, failed)


MAX_HISTORIES = 8
# The reasons that drop one history as inconsistent with the record. Any other reason means a
# history was never compared, so the rebuild ends there.
_KILLS = frozenset({"no_match", "trigger_unfired"})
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
    # For ambiguous_history and too_many_histories: the first aspect in which the first two
    # histories' root views differ, so the cap can be tuned on data.
    differs: str | None = None
    # For the audit: "killed:<reason>@<side><n>:<field>" for each history a kill reason dropped
    # while another history survived that turn, up to the turn this rebuild is for.
    kills: tuple[str, ...] = ()


def _named(cards: list[dict], lk: Lookups) -> Counter[str]:
    return Counter(card_identity(c["name"], lk) for c in cards if "name" in c)


def kept_hand(game: Game, lk: Lookups) -> Counter[str] | None:
    on_play = game.meta.on_play
    t = game.turns.get(("user" if on_play else "oppo", 1))
    if t is None:
        return None
    hand = _identities(t.eot_user_cards_in_hand, lk)
    if on_play:
        # Turn 1 on the play has no draw step, so undoing its own record gives the kept hand.
        used = t.lands_played + t.creatures_cast + t.non_creatures_cast
        hand.update(_identities(used + t.user_instants_sorceries_cast + t.cards_discarded, lk))
        hand.subtract(_identities(t.cards_drawn, lk))
    consistent = all(k >= 0 for k in hand.values()) and hand <= _identities(game.opening_hand, lk)
    return hand if consistent and hand.total() == 7 - game.meta.mulligans else None


def opening_position(game: Game, lk: Lookups, seed: int) -> dict | str:
    kept = kept_hand(game, lk)
    if kept is None:
        return "mulligan_unknown"
    opening = _identities(game.opening_hand, lk)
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
        return {"id": next(ids), "name": _front(name, lk), **flags}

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
    arrived = _identities(t.eot_user_cards_in_hand, lk) - explained
    discarded = _identities(t.cards_discarded, lk) - explained
    library, top = list(e["library"]), []

    def take(name: str, known: bool) -> bool:
        key = card_identity(name, lk)
        i = next((i for i, c in enumerate(library) if _identity(c, lk) == key), None)
        if i is None:
            return False
        c = library.pop(i)
        top.append({k: v for k, v in c.items() if k != "sampled"} if known else c)
        return True

    if not all(take(_name(i, lk), True) for i in drawn):
        return "library_mismatch"
    # The record proves these reached the hand, not that they came from the library (a return
    # from the graveyard, a bounce), so they stay sampled. A wrong guess fails a later check.
    later = [*(_name(i, lk) for i in tutored), *sorted(arrived.elements())]
    for name in later + sorted(discarded.elements()):
        take(name, False)
    e["library"] = top + library
    # On the expert's turn, a discard the expert's hand can't explain is the opponent's.
    theirs = discarded if mine else _identities(t.cards_discarded, lk)
    return p if _reveal(p["opponent"], t, not mine, theirs, lk) else "reveal_mismatch"


def _explained(hand: list[dict], t: TurnSummary, mine: bool, lk: Lookups) -> Counter[str]:
    """The expert's cards a turn's record can account for: the hand it starts with, and on the
    expert's own turn its recorded draws and tutors."""
    return _named(hand, lk) + _identities(t.cards_drawn + t.cards_tutored if mine else (), lk)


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
    from_hand = [_name(i, lk) for i in (t.lands_played if their_turn else ())]
    casts = (t.creatures_cast + t.non_creatures_cast if their_turn else ()) + (
        t.oppo_instants_sorceries_cast
    )
    for face in (_name(i, lk) for i in casts):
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
    entered = _identities(end, lk) - start - _identities(own + tutored, lk)
    from_library = [*(_name(i, lk) for i in tutored), *sorted(entered.elements())]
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
            c["name"] = _front(name, lk)
    return True


def _no_mana(player: str | None) -> dict:
    return {} if player is None else {"no_mana": player}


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
    helper: Helper, p: dict, seed: int, path: tuple[int, ...], allow: dict, no_mana: str | None
) -> dict | str:
    try:
        r = helper.request(
            "export", position=p, seed=seed, path=list(path), allow=allow, **_no_mana(no_mana)
        )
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
        {**c, "tapped": True} if "name" in c and _is_land(c["name"], lk) else c
        for c in p["opponent"]["battlefield"]
    ]
    return {**p, "opponent": {**p["opponent"], "battlefield": battlefield}}


def _differs(a: dict, b: dict) -> str:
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
        }

    x, y = aspects(a), aspects(b)
    return next((k for k in x if x[k] != y[k]), "other")


def rebuild_game(
    helper: Helper, game: Game, turns: Iterable[int], lk: Lookups, seed: int, max_steps: int
) -> dict[int, Rebuilt]:
    """Replays the game once, both sides, up to the last of the user turns `turns`, and gives
    each its starting position: the common start of every history consistent with the record.

    The caller must already have proven `opponent_provably_tapped_out` for every turn in
    `turns`: their positions tap every opponent land."""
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
        # The player active last turn. With no recorded play this turn, their land taps can't
        # matter except through a payment, which `no_mana` rejects, so roots merge over them. A
        # requested turn keeps its graph-mode start, where `_lands_tapped` already evens them out.
        last = "expert" if side == "oppo" else "opponent"
        no_mana = last if k > 1 and not requested and not allow[last] else None
        roots: dict[str, tuple[dict, dict]] = {}
        for p in starts:
            if isinstance(p, str):
                continue
            if requested:
                p = _lands_tapped(p, lk)
            # At a requested turn the roots are compared in the mode the puzzle's graph runs in;
            # between turns, in the turn's replay mode. Either way all histories share one mode.
            r = _root(helper, p, seed, None if requested else allow, no_mana)
            if isinstance(r, str):
                dead = Rebuilt(f"{r}@{side}{n}", None, 0, played, steps)
                break
            roots.setdefault(r["merge_key" if no_mana else "fingerprint"], (p, r["state"]))
        if dead:
            break
        views = [v for _, v in roots.values()]
        if len(roots) > MAX_HISTORIES:
            dead = Rebuilt(
                "too_many_histories", None, len(roots), played, steps, _differs(*views[:2])
            )
            break
        if not roots:
            dead = Rebuilt(f"{reasons[0]}@{side}{n}", None, 0, played, steps)
            break
        if requested:
            t = game.turns[(side, n)]
            # A discard the expert's cards can't explain was revealed into the opponent's hand,
            # and no export hides it again before the puzzle shows it.
            unattributed = any(
                _identities(t.cards_discarded, lk) - _explained(p["expert"]["hand"], t, True, lk)
                for p, _ in roots.values()
            )
            out[n] = replace(
                Rebuilt("ambiguous_history", None, len(roots), played, steps, _differs(*views[:2]))
                if len(roots) > 1
                else Rebuilt("discard_unattributed", None, 1, played, steps)
                if unattributed
                else Rebuilt(None, next(iter(roots.values()))[0], 1, played, steps),
                kills=tuple(kills),
            )
            if n == todo[-1]:
                break
        rec = recorded_turn(game, n, lk, side)
        exports, replay_kills = [], []
        for p, _ in roots.values():
            replayed = replay_turn(helper, p, rec, allow, lk, seed, max_steps, no_mana)
            steps += replayed.steps
            if replayed.reason is not None and replayed.reason not in _KILLS:
                dead = Rebuilt(f"{replayed.reason}@{side}{n}", None, 0, played + 1, steps)
                break
            if replayed.reason:
                replay_kills.append((replayed.reason, replayed.failed))
            for _, path, _ in replayed.ends:
                x = _export(helper, p, seed, path, allow, no_mana)
                if isinstance(x, str):
                    dead = Rebuilt(f"{x}@{side}{n}", None, 0, played + 1, steps)
                    break
                exports.append(x)
            if dead:
                break
        played += 1
        if dead:
            break
        if not exports:
            dead = Rebuilt(f"{replay_kills[0][0]}@{side}{n}", None, 0, played, steps)
            break
        kills += [f"killed:{x}@{side}{n}:{field}" for x, field in replay_kills]
    for n in todo:
        if n not in out and dead is not None:
            out[n] = dead
    return {n: out[n] for n in wanted}
