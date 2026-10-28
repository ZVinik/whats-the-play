"""The Forge starting position for an expert turn: the board as their first main phase began.

17Lands records end-of-turn hands and battlefields, but no graveyards, exile, counters, lasting
effects or library order. A position that guessed at those would let Forge offer plays the expert
never had, or hide ones they did, and the turn would teach the wrong play. So `position_gap`
rejects every turn where one of them could matter, by name, and the position leaves them empty;
plan 3b rebuilds these zones:

- `layout:<name>`: a multi-face mechanic whose 17Lands naming and Forge side no test has pinned
  could be matched against the wrong face.
- `mulligan`: the opening hand column holds the seven cards drawn, so the ones put on the bottom
  of the library are unknown.
- `no_start_board`: the replay has no board for the start of the turn.
- `library_mismatch`: the deck can't account for the cards seen, so the library is wrong.
- `hidden_zone`: graveyards are empty and the opponent's hand and library are placeholders, so a
  card that reads them (or a mill that filled them) would see a different game, and a card that
  may be in the graveyard and acts from there (flashback) would be missing.
- `exile_unknown`: the card a battlefield permanent exiled "until" it leaves isn't recorded,
  nor is which copy stayed on an adventure when another copy of the card was cast as a creature.
- `counters`: counters are neither in the end-of-turn columns nor reliably in the ability log.
- `lingering_effect`: an impulse draw or a "until your next turn" restriction outlives its
  source, and the position has nowhere to put it.
- `upkeep_trigger`: the position starts in the first main phase, so upkeep and draw-step
  triggers would never happen.
"""

import random
import re
from collections import Counter
from collections.abc import Iterator
from itertools import count
from typing import NamedTuple

from wtp.board import Board, board_at_end, start_board
from wtp.filters import Lookups, opponent_creature_tapped, permanents_of, user_creature_tapped
from wtp.oracle import _REMINDER
from wtp.replay import Game, Ids, Side, TurnSummary, turn_order

# A layout joins only when a test pins its Forge side and real data confirms its 17Lands naming.
VERIFIED_LAYOUTS = frozenset({"adventure"})
# Placeholders: only a card that reads the opponent's library could tell, and hidden_zone
# rejects those.
OPPONENT_LIBRARY = 20

# Text on a card the expert can use this turn that reads the empty graveyards or the opponent's
# placeholder hand and library. Only the opponent's library: the expert's own is rebuilt.
# Keywords that spend the graveyard are named because their reminder text is dropped. The parts
# are shared with `rebuilt_gaps`, whose graveyards are no longer empty.
_GRAVEYARD_TEXT = r"graveyard|\b(?:delve|dredge|forage|collect evidence|craft)\b"
_OPPONENT_TEXT = (
    r"\breveals? (?:their|his or her) hand|\blooks? at (?:target|an|each|that) \w+'s hand"
    r"|\b(?:looks? at|reveals?|exiles?)\b[^.]*\btop\b[^.]*\b(?:player's|opponent's|their) library"
)
_HIDDEN = re.compile(rf"{_GRAVEYARD_TEXT}|\bmill|{_OPPONENT_TEXT}", re.I)
_READS_GRAVEYARD = re.compile(_GRAVEYARD_TEXT, re.I)
_READS_OPPONENT = re.compile(_OPPONENT_TEXT, re.I)
# Counting a graveyard's cards (threshold) doesn't care what the hidden ones are, as long as the
# sentence names no card type, quality or "from" (`_QUALITY`) and the word before "cards" is a
# count's (subtypes are too many to list). Both fail closed: an unknown wording reads the cards.
_COUNTS = re.compile(
    r"\bcards? in (?:a|your|each|their|that player's) graveyards?\b"
    r"|graveyards? with \w+ or more cards",
    re.I,
)
_COUNT_WORD = re.compile(
    r"\d+|more|fewer|each|of|many|one|two|three|four|five|six|seven|eight|nine|ten|twenty", re.I
)
# The opponent's placeholders are all lands, so a discard from their hand (a looter of theirs)
# would always throw away a land.
_OPPONENT_DISCARD = re.compile(r"\bdiscard", re.I)
_QUALITY = re.compile(
    r"\b(?:artifact|creature|enchantment|instant|sorcery|sorceries|land|planeswalker|battle"
    r"|legendary|basic|token|non\w+|with|that|named|mana value|power|toughness|white|blue|black"
    r"|red|green|colorless|multicolou?red|from)s?\b",
    re.I,
)
# The card's own self-reference (Scryfall's wording) names no graveyard card's type.
_THIS = re.compile(r"\bthis (?:creature|artifact|enchantment|land|permanent|card|spell)\b", re.I)
# A card's text about casting or returning itself from a graveyard matters only once it could be
# there, and the graveyard check covers that. Only the card acting on itself there: a cost reducer
# ("This spell costs {1} less ... in your graveyard") or a cast trigger reads it from hand.
_SELF_GRAVEYARD = re.compile(
    r"\b(?:cast|return|exile|put) this (?:card|spell) from (?:your|a) graveyard"
    r"|\bif this spell was cast from a graveyard",
    re.I,
)
# Casting a Saga triggers chapter I alone; a Saga already in play is a noncreature permanent,
# which simple turns exclude.
_LATER_CHAPTER = re.compile(r"^(?:II|III|IV|V|VI)\b.*$", re.M)
# Text that acts from a graveyard. Keywords are named because their reminder text is dropped.
_GRAVEYARD_KEYWORDS = (
    r"\b(?:flashback|escape|unearth|embalm|eternalize|disturb|retrace|jump-start"
    r"|aftermath|scavenge|encore|dredge|delve|harmonize)\b"
)
_FROM_GRAVEYARD = re.compile(rf"graveyard|{_GRAVEYARD_KEYWORDS}", re.I)
# A graveyard card that can itself be cast or used from there, so a rebuilt position's known
# graveyard cards are usable too.
_ACTS_FROM_GRAVEYARD = re.compile(_GRAVEYARD_KEYWORDS, re.I)
_MILL = re.compile(r"\bmill", re.I)
# The TurnSummary fields that hold card IDs. Ability IDs share the number space, so reading those
# fields too would name unrelated cards.
_CARD_FIELDS = (
    "cards_drawn", "cards_tutored", "cards_discarded", "lands_played", "creatures_cast",
    "non_creatures_cast", "user_instants_sorceries_cast", "oppo_instants_sorceries_cast",
    "creatures_attacked", "creatures_blocked", "creatures_unblocked", "creatures_blocking",
    "user_creatures_killed_combat", "oppo_creatures_killed_combat",
    "user_creatures_killed_non_combat", "oppo_creatures_killed_non_combat",
    "eot_user_cards_in_hand", "eot_user_lands_in_play", "eot_oppo_lands_in_play",
    "eot_user_creatures_in_play", "eot_oppo_creatures_in_play",
    "eot_user_non_creatures_in_play", "eot_oppo_non_creatures_in_play",
)  # fmt: skip
_LINGERING = re.compile(r"next turn|exile the top card", re.I)
_UPKEEP = re.compile(r"beginning of (?:your |each |each player's )?upkeep|draw step", re.I)


def card_identity(name: str, lk: Lookups) -> str:
    """The whole card a face belongs to. Used only where a source doesn't record the face: the
    decklist, the library, and cards on an adventure."""
    o = lk.oracle.get(name)
    return o.name if o is not None else name


def _name(arena_id: int, lk: Lookups) -> str:
    # An ID 17Lands doesn't know names no deck card, so counting it can only fail the deck check.
    return lk.cards.name(arena_id) or f"arena:{arena_id}"


def _front(name: str, lk: Lookups) -> str:
    return card_identity(name, lk).split(" // ")[0]


def _text(name: str, lk: Lookups) -> str:
    o = lk.oracle.get(name)
    return o.oracle_text if o is not None else ""


def _usable_text(text: str) -> str:
    """The part of a card's text that can act while it is in hand, on the battlefield or on an
    adventure, without reminder text."""
    text = _LATER_CHAPTER.sub("", _REMINDER.sub("", text))
    return ".".join(s for s in re.split(r"[.\n]", text) if not _SELF_GRAVEYARD.search(s))


def _adventure_half(name: str, lk: Lookups) -> bool:
    o = lk.oracle.get(name)
    return o is not None and o.layout == "adventure" and name != o.faces[0]


def _identities(ids: Ids, lk: Lookups) -> Counter[str]:
    # Tokens never were in the library.
    return Counter(
        card_identity(_name(i, lk), lk)
        for i in ids
        if (c := lk.cards.get(i)) is None or not c.is_token
    )


def _earlier(game: Game, n: int) -> list[tuple[Side, TurnSummary]]:
    """Every turn before user turn `n`, in game order."""
    keys = sorted(
        (k for k in game.turns if turn_order(game.meta, *k) < turn_order(game.meta, "user", n)),
        key=lambda k: turn_order(game.meta, *k),
    )
    return [(k[0], game.turns[k]) for k in keys]


def _expert_cards(b: Board) -> Ids:
    return b.user_hand + b.user_lands + b.user_creatures + b.user_other


class History(NamedTuple):
    recorded: Counter[str]  # copies of each card out of the library, by the recorded draws
    observed: Counter[str]  # the most copies seen out of the library at once
    adventures: Counter[str]
    # A creature cast while one copy was on an adventure and another in hand: 17Lands doesn't say
    # which was cast, so which one is still in exile is unknown.
    exile_unknown: bool


def _history(game: Game, n: int, lk: Lookups) -> History | None:
    """The History as turn `n` begins.

    17Lands misses draws (the opponent's turns have only a count) and doesn't call a land fetched
    onto the battlefield a tutor, so the recorded draws undercount. The most copies seen out of
    the library at once is a second lower bound, and the caller takes the larger."""
    board = start_board(game, n)
    if board is None:
        return None
    turn = game.turns[("user", n)]
    recorded = _identities(game.opening_hand + turn.cards_drawn[:1], lk)
    observed, spells, adventures = Counter[str](), Counter[str](), Counter[str]()
    hand, exile_unknown = game.opening_hand, False
    for side, t in _earlier(game, n):
        recorded += _identities(t.cards_drawn + t.cards_tutored, lk)
        casts = [
            _name(i, lk)
            for i in (t.creatures_cast + t.non_creatures_cast if side == "user" else ())
            + t.user_instants_sorceries_cast
        ]
        # A cast's order within a turn isn't recorded; adventures go first, since a card can go
        # on an adventure and come back as a creature in one turn.
        went = Counter(card_identity(c, lk) for c in casts if _adventure_half(c, lk))
        adventures += went
        in_hand = _identities(hand + t.cards_drawn + t.cards_tutored, lk) - went
        for c in casts:
            if not _adventure_half(c, lk) and adventures[k := card_identity(c, lk)] > 0:
                exile_unknown |= in_hand[k] > 0
                adventures[k] -= 1
        # An adventure is counted while in exile, not as a spell: the same card later shows on
        # the battlefield.
        spells += Counter(
            card_identity(c, lk)
            for i in t.user_instants_sorceries_cast
            if not _adventure_half(c := _name(i, lk), lk)
        )
        end = board_at_end(t)
        hand = end.user_hand
        observed |= _identities(_expert_cards(end), lk) + spells + adventures
    observed |= _identities(_expert_cards(board), lk) + spells + adventures
    return History(recorded, observed, +adventures, exile_unknown)


def library_contents(game: Game, n: int, lk: Lookups) -> Counter[str] | None:
    """The expert's library as user turn `n` begins, by card identity; None if the deck can't
    account for the cards seen. A card that left unseen and never showed again still counts as
    in the library, which only affects sampled draws and searches."""
    h = _history(game, n, lk)
    return None if h is None else _library(game, h, lk)


def _library(game: Game, h: History, lk: Lookups) -> Counter[str] | None:
    out = h.recorded | h.observed
    deck = Counter[str]()
    for name, k in game.meta.deck.items():
        deck[card_identity(name, lk)] += k
    if any(out[c] > deck[c] for c in out):
        return None
    return deck - out


def observed_exceeds_recorded(game: Game, n: int, lk: Lookups) -> bool | None:
    """Whether the copies seen out of the library outnumber the recorded draws; None without a
    start board."""
    h = _history(game, n, lk)
    return None if h is None else any(h.observed[c] > h.recorded[c] for c in h.observed)


def position_gap(game: Game, n: int, lk: Lookups) -> str | None:
    """Why turn `n`'s position can't be built faithfully, or None: the first of its gaps, which
    names the reject."""
    return next(_gaps(game, n, lk), None)


def position_gaps(game: Game, n: int, lk: Lookups) -> tuple[str, ...]:
    """Every reason (module docstring) turn `n`'s position can't be built faithfully, in order,
    so a report can count how many turns each reason alone rejects."""
    return tuple(dict.fromkeys(_gaps(game, n, lk)))


def _layouts(game: Game, n: int, lk: Lookups) -> Iterator[str]:
    upto = turn_order(game.meta, "user", n)
    # Turn n's own record counts too: its later draws and the board it ends on are matched.
    seen = game.opening_hand + tuple(
        i
        for (side, k), t in game.turns.items()
        if turn_order(game.meta, side, k) <= upto
        for f in _CARD_FIELDS
        for i in getattr(t, f)
    )
    for name in [*game.meta.deck, *(_name(i, lk) for i in seen)]:
        o = lk.oracle.get(name)
        if o is not None and len(o.faces) > 1 and o.layout not in VERIFIED_LAYOUTS:
            yield f"layout:{o.layout}"


def _gaps(game: Game, n: int, lk: Lookups) -> Iterator[str]:
    turn = game.turns.get(("user", n))
    yield from _layouts(game, n, lk)
    if game.meta.mulligans > 0:
        yield "mulligan"

    board = start_board(game, n)
    h = _history(game, n, lk)
    library = None if h is None else _library(game, h, lk)
    if turn is None or board is None or h is None:
        yield "no_start_board"
        return
    if library is None or not _identities(turn.cards_drawn[1:], lk) <= library:
        yield "library_mismatch"

    def texts(ids: Ids) -> list[str]:
        return [_text(_name(i, lk), lk) for i in ids]

    permanents = texts(permanents_of(board))
    earlier = _earlier(game, n)
    cast = texts(
        tuple(
            i
            for _, t in earlier
            for i in t.lands_played
            + t.creatures_cast
            + t.non_creatures_cast
            + t.user_instants_sorceries_cast
            + t.oppo_instants_sorceries_cast
        )
    )
    activated = [
        a for _, t in earlier for a in lk.ability_texts(t.user_abilities + t.oppo_abilities)
    ]
    # Cards on an adventure are castable this turn too.
    usable = (
        texts(board.user_hand + turn.cards_drawn[1:])
        + permanents
        + [_text(c, lk) for c in h.adventures]
    )
    # Every copy out of the library and not seen elsewhere may be in the graveyard: 17Lands
    # records no graveyard, and a spell cast earlier or an unseen discard both end there.
    graveyard = (h.recorded | h.observed) - _identities(_expert_cards(board), lk) - h.adventures
    if (
        any(_HIDDEN.search(_usable_text(t)) for t in usable)
        or any(_MILL.search(t) for t in cast)
        or any(_FROM_GRAVEYARD.search(_REMINDER.sub("", _text(c, lk))) for c in graveyard)
    ):
        yield "hidden_zone"
    if h.exile_unknown or any(
        re.search("exile", t, re.I) and re.search("until", t, re.I) for t in permanents
    ):
        yield "exile_unknown"
    if any(re.search("counter", t, re.I) for t in cast + permanents):
        yield "counters"
    if any(_LINGERING.search(t) for t in cast + activated):
        yield "lingering_effect"
    if any(_UPKEEP.search(t) for t in permanents):
        yield "upkeep_trigger"


def rebuilt_gaps(game: Game, n: int, position: dict, lk: Lookups) -> tuple[str, ...]:
    """What a rebuilt start position of user turn `n` (history.rebuild_game) still can't show, in
    order. Its graveyards and exile are the replayed game's, so of 3a's gaps only an unverified
    layout and the cards that read what stayed unseen remain (`hidden_zone`): the opponent's hand
    and library, and graveyard cards nobody saw."""
    return tuple(dict.fromkeys(_rebuilt_gaps(game, n, position, lk)))


def _rebuilt_gaps(game: Game, n: int, position: dict, lk: Lookups) -> Iterator[str]:
    yield from _layouts(game, n, lk)
    e, o = position["expert"], position["opponent"]
    turn = game.turns[("user", n)]

    def texts(names: list[str]) -> list[str]:
        return [_usable_text(_text(m, lk)) for m in names]

    def named(cards: list[dict]) -> list[str]:
        return [c["name"] for c in cards if "name" in c]

    theirs = texts(named(o["battlefield"]))
    recorded = [_name(i, lk) for i in turn.cards_drawn + turn.cards_tutored]
    # Either player's flashback cards: the opponent's instants can be cast on the expert's turn.
    castable = [
        m
        for m in named(e["graveyard"] + o["graveyard"])
        if _ACTS_FROM_GRAVEYARD.search(_REMINDER.sub("", _text(m, lk)))
    ]
    # A hidden exiled card has no text to read; one the record names may be playable (an exile
    # link). A card drawn from the sampled library is no fact, so only recorded draws count.
    # A castable graveyard card acts from there, so `_usable_text` mustn't drop its sentences
    # about itself in the graveyard.
    usable = (
        theirs
        + texts(named(e["hand"] + e["battlefield"] + e["exile"]) + recorded)
        + [_REMINDER.sub("", _text(m, lk)) for m in castable]
    )
    # This turn's recorded draws are on top of the library, known, so they are accounted for.
    shown = Counter(
        card_identity(m, lk)
        for z in ("hand", "battlefield", "graveyard", "exile")
        for m in named(e[z])
    ) + Counter(card_identity(m, lk) for m in recorded)
    deck = Counter[str]()
    for name, k in game.meta.deck.items():
        deck[card_identity(name, lk)] += k
    # A copy the position doesn't show outside the library may be the hidden graveyard card.
    missing = [c for c, k in deck.items() if k > shown[c]]
    if (
        any(_READS_OPPONENT.search(t) for t in usable)
        or any(_OPPONENT_DISCARD.search(t) for t in theirs)
        or (
            any(c.get("hidden") for p in (e, o) for c in p["graveyard"])
            and any(_reads_graveyard(t) for t in usable)
        )
        or (
            any(c.get("hidden") for c in e["graveyard"])
            and any(_FROM_GRAVEYARD.search(_REMINDER.sub("", _text(c, lk))) for c in missing)
        )
    ):
        yield "hidden_zone"


def _reads_graveyard(text: str) -> bool:
    """Whether some sentence of `text` cares which cards are in a graveyard, not only how many."""

    def uncounted(m: re.Match[str]) -> str:
        before = m.string[: m.start()].split()[-1:]
        count = m[0].lower().startswith("graveyard") or (
            bool(before) and _COUNT_WORD.fullmatch(before[0]) is not None
        )
        return "" if count else m[0]

    def reads(s: str) -> bool:
        rest = _COUNTS.sub(uncounted, s)
        return bool(_READS_GRAVEYARD.search(rest) or _QUALITY.search(_THIS.sub("", rest)))

    return any(_READS_GRAVEYARD.search(s) and reads(s) for s in re.split(r"[.\n]", text))


def build_position(game: Game, n: int, lk: Lookups, seed: int) -> dict:
    """Position JSON (forge-helper/README.md) for user turn `n`. The library below the known top
    is shuffled from `seed`, the game and the turn, so the same inputs give the same bytes."""
    board = start_board(game, n)
    h = _history(game, n, lk)
    library = None if h is None else _library(game, h, lk)
    user_tapped = user_creature_tapped(game, n, lk)
    oppo_tapped = opponent_creature_tapped(game, n, lk)
    if board is None or h is None or library is None or user_tapped is None or oppo_tapped is None:
        raise ValueError(f"turn {n} of {game.meta.key} has no faithful position")
    # Neither has a Position form yet: noncreature permanents would be dropped, and a token needs
    # its Forge script name. Callers keep only turns rebuild_notes finds simple.
    if board.user_other or board.oppo_other:
        raise ValueError(f"turn {n} of {game.meta.key} has noncreature permanents")
    if any((c := lk.cards.get(i)) is not None and c.is_token for i in permanents_of(board)):
        raise ValueError(f"turn {n} of {game.meta.key} has tokens")

    ids = count(1)

    def card(name: str, **state: bool) -> dict:
        # Forge loads a card by its front face and the flags turn it.
        return {"id": next(ids), "name": _front(name, lk), **state}

    def permanent(arena_id: int, **state: bool) -> dict:
        # 17Lands names a permanent by its current face.
        name = _name(arena_id, lk)
        o = lk.oracle.get(name)
        back = {"back_face": True} if o is not None and name in o.faces[1:] else {}
        return card(name, **state, **back)

    hand = [card(_name(i, lk)) for i in board.user_hand]
    battlefield = [permanent(i, tapped=False) for i in board.user_lands] + [
        permanent(i, tapped=t, sick=False) for i, t in user_tapped
    ]
    exile = [card(c, on_adventure=True) for c in sorted(h.adventures.elements())]
    top = [_name(i, lk) for i in game.turns[("user", n)].cards_drawn[1:]]
    rest = sorted((library - Counter(card_identity(c, lk) for c in top)).elements())
    random.Random(f"{seed}:{game.meta.key}:{n}").shuffle(rest)
    expert_library = [card(c) for c in top + rest]
    oppo_battlefield = [permanent(i, tapped=True) for i in board.oppo_lands] + [
        permanent(i, tapped=t) for i, t in oppo_tapped
    ]
    return {
        "turn": turn_order(game.meta, "user", n),
        "expert": {
            "life": board.user_life,
            "lands_played": 0,
            "hand": hand,
            "battlefield": battlefield,
            "graveyard": [],
            "exile": exile,
            "library": expert_library,
        },
        "opponent": {
            "life": board.oppo_life,
            "hand_count": board.oppo_hand_count,
            "library_count": OPPONENT_LIBRARY,
            "battlefield": oppo_battlefield,
        },
    }
