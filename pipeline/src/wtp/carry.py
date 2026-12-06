"""What one turn's end carries into the next turn's start: the opening position, the next
turn's start from the previous turn's export with what that turn's record proves put where the
turn will look for it (`next_position`), and each replayed end exported as such a start."""

import random
from collections import Counter
from itertools import count

from wtp.filters import Lookups
from wtp.forge import Helper, HelperError
from wtp.matching import is_land
from wtp.position import arena_name, card_identity, front_face, identities
from wtp.replay import Game, Side, TurnSummary, turn_order
from wtp.turn_replay import choice_request, no_mana_request

# A 40-card deck minus a 7-card hand. Each opponent mulligan bottoms one more card.
OPPONENT_LIBRARY = 33
_ZONES = ("hand", "battlefield", "graveyard", "exile", "library")
# What a hidden card keeps (forge-helper/README.md, Card flags): its state, never its identity.
_HIDDEN_STATE = ("id", "tapped", "counters", "attached_to", "extra")
# The zones `matching.end_state` compares by name.
_PROVEN = ("hand", "battlefield")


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
    return start_for_turn(p, game, side, n, lk)


def start_for_turn(p: dict, game: Game, side: Side, n: int, lk: Lookups) -> dict | str:
    """Puts what the record of turn `(side, n)` proves where the turn will look for it: the
    expert's known library top, and the opponent's cards in place of hidden ones. Changes the
    cards of `p`, which must be the caller's own copy."""
    t = game.turns[(side, n)]
    mine = side == "user"
    e = p["expert"]
    drawn, tutored = (t.cards_drawn, t.cards_tutored) if mine else ((), ())
    explained = explained_cards(e["hand"], t, mine, lk)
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


def explained_cards(hand: list[dict], t: TurnSummary, mine: bool, lk: Lookups) -> Counter[str]:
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


def start_root(
    helper: Helper, p: dict, seed: int, allow: dict | None, no_mana: str | None
) -> dict | str:
    fields = ({} if allow is None else {"allow": allow}) | no_mana_request(no_mana)
    try:
        r = helper.request("step", position=p, seed=seed, path=[], **fields)
    except HelperError as e:
        if e.code == "helper_died":
            raise
        return f"step:{e.code}"
    return f"unsupported:{r['reason']}" if r["kind"] == "rejected" else r


def export_end(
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
            "export", position=p, seed=seed, path=list(path), allow=allow,
            **no_mana_request(no_mana), **choice_request(choice),
        )  # fmt: skip
    except HelperError as e:
        if e.code == "helper_died":
            raise
        named = e.code == "export_mismatch" or e.code.startswith("export_unsupported:")
        return e.code if named else f"export:{e.code}"
    return r["position"]


def lands_tapped(p: dict, lk: Lookups) -> dict:
    """`opponent_provably_tapped_out` proved every opponent land tapped at a candidate turn, but
    a history the replay kept can show one untapped: the record never says which lands paid."""
    battlefield = [
        {**c, "tapped": True} if "name" in c and is_land(c["name"], lk) else c
        for c in p["opponent"]["battlefield"]
    ]
    return {**p, "opponent": {**p["opponent"], "battlefield": battlefield}}
