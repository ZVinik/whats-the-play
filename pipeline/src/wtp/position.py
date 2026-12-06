"""What a rebuilt start position (history.rebuild_game) still can't show, and the card-name
helpers the rebuild shares.

The rebuild replays every turn in Forge, so graveyards, exile, counters and lasting effects are
the replayed game's. Two things stay out of its reach, and `rebuilt_gaps` rejects a turn by name
where either could matter:

- `layout:<name>`: a multi-face mechanic whose 17Lands naming and Forge side no test has pinned
  could be matched against the wrong face.
- `hidden_zone`: the opponent's hand and library stay hidden, and so does a card that reached a
  graveyard unseen (a mill), so a card that reads them would see a different game. A rebuild
  that picked where unseen cards went (history.PICKED, ruling R7) hides more: the graveyards'
  counts and the library tops.
"""

import re
from collections import Counter
from collections.abc import Iterator

from wtp.filters import Lookups
from wtp.oracle import REMINDER
from wtp.replay import Game, Ids, turn_order

# A layout joins only when a test pins its Forge side and real data confirms its 17Lands naming.
# Prepare is pinned by test_matching's copy-cast tests (17Lands lists the copy's cast under the
# spell's own per-creature card ID) and test_history's held-up pair; the helper side by PrepareTest.
VERIFIED_LAYOUTS = frozenset({"adventure", "prepare"})
# Text on a card the expert can use this turn that reads a graveyard or the opponent's hidden hand
# and library. Only the opponent's library: the expert's own is rebuilt. Keywords that spend the
# graveyard are named because their reminder text is dropped.
_GRAVEYARD_TEXT = r"graveyard|\b(?:delve|dredge|forage|collect evidence|craft)\b"
_OPPONENT_TEXT = (
    r"\breveals? (?:their|his or her) hand|\blooks? at (?:target|an|each|that) \w+'s hand"
    r"|\b(?:looks? at|reveals?|exiles?)\b[^.]*\btop\b[^.]*\b(?:player's|opponent's|their) library"
)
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
# The opponent's hidden cards are placeholders, so a discard from their hand (a looter of theirs)
# would throw away a placeholder instead of one of their cards. A discard the opponent's card makes
# the expert pay reads the expert's known hand; "target player" too, since a wrong target changes
# the hands the end check compares. Any other discard wording fails closed. A draw-then-discard
# rejects whatever its subject, even a pass wording ("then target player discards"): the player
# who drew discards, and that may be the opponent.
_DISCARD = re.compile(r"\bdiscard", re.I)
_OWN_DISCARD = re.compile(
    r"\b(?:you|each player)(?: may)? discards?\b|\bdraws?\b[^.]*\bthen\b[^.]*\bdiscards?\b", re.I
)
_THEIR_DISCARD = re.compile(r"\b(?:each opponent|target (?:opponent|player)) discards\b", re.I)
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
# Text that acts from a graveyard. Keywords are named because their reminder text is dropped.
_GRAVEYARD_KEYWORDS = (
    r"\b(?:flashback|escape|unearth|embalm|eternalize|disturb|retrace|jump-start"
    r"|aftermath|scavenge|encore|dredge|delve|harmonize)\b"
)
_FROM_GRAVEYARD = re.compile(rf"graveyard|{_GRAVEYARD_KEYWORDS}", re.I)
# A graveyard card that can itself be cast or used from there, so a rebuilt position's known
# graveyard cards are usable too.
_ACTS_FROM_GRAVEYARD = re.compile(_GRAVEYARD_KEYWORDS, re.I)
# A trigger of a card in a graveyard (`acts_from_graveyard`, with the two above).
_IN_GRAVEYARD = re.compile(r"\bthis card is in (?:your|a) graveyard", re.I)
# What takes cards from a library's top, or reads it: under a pick, that top is the pick's. The
# keywords are named because their reminder text (dropped) is what draws or looks: manifest and
# seek take a card, learn rummages (draws), hideaway and clash look at the top, cycling and blitz
# draw. Not investigate, amass or proliferate: they never touch a library.
_READS_LIBRARY = re.compile(
    r"\b(?:draws?|mills?|surveils?|scry|explores?|connives?|discover|cascade|library|manifest"
    r"|seek|learn|hideaway|clash|\w*cycling|blitz)\b",
    re.I,
)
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


def card_identity(name: str, lk: Lookups) -> str:
    """The whole card a face belongs to. Used only where a source doesn't record the face: the
    decklist, the library, and cards on an adventure."""
    o = lk.oracle.get(name)
    return o.name if o is not None else name


def arena_name(arena_id: int, lk: Lookups) -> str:
    # An ID 17Lands doesn't know names no deck card, so counting it can only fail the deck check.
    return lk.cards.name(arena_id) or f"arena:{arena_id}"


def front_face(name: str, lk: Lookups) -> str:
    return card_identity(name, lk).split(" // ")[0]


def _text(name: str, lk: Lookups) -> str:
    o = lk.oracle.get(name)
    return o.oracle_text if o is not None else ""


def acts_from_graveyard(name: str, lk: Lookups) -> bool:
    """Whether a card can be cast, activated or trigger while in a graveyard."""
    text = REMINDER.sub("", _text(name, lk))
    return any(r.search(text) for r in (_ACTS_FROM_GRAVEYARD, _SELF_GRAVEYARD, _IN_GRAVEYARD))


def _usable_text(text: str) -> str:
    """The part of a card's text that can act while it is in hand, on the battlefield or on an
    adventure, without reminder text. Every Saga chapter counts: a rebuilt position starts at
    UNTAP, so a Saga in play can reach any of them this turn."""
    text = REMINDER.sub("", text)
    return ".".join(s for s in re.split(r"[.\n]", text) if not _SELF_GRAVEYARD.search(s))


def identities(ids: Ids, lk: Lookups) -> Counter[str]:
    # Tokens never were in the library.
    return Counter(
        card_identity(arena_name(i, lk), lk)
        for i in ids
        if (c := lk.cards.get(i)) is None or not c.is_token
    )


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
    for name in [*game.meta.deck, *(arena_name(i, lk) for i in seen)]:
        o = lk.oracle.get(name)
        if o is not None and len(o.faces) > 1 and o.layout not in VERIFIED_LAYOUTS:
            yield f"layout:{o.layout}"


def rebuilt_gaps(
    game: Game, n: int, position: dict, lk: Lookups, picked: bool = False
) -> tuple[str, ...]:
    """What a rebuilt start position of user turn `n` (history.rebuild_game) still can't show, in
    order (module docstring). Its graveyards and exile are the replayed game's, so only the cards
    that read what stayed unseen are a `hidden_zone`: the opponent's hand and library, and
    graveyard cards nobody saw. `picked` is a rebuild that picked where unseen cards went."""
    return tuple(dict.fromkeys(_rebuilt_gaps(game, n, position, lk, picked)))


def _rebuilt_gaps(game: Game, n: int, position: dict, lk: Lookups, picked: bool) -> Iterator[str]:
    yield from _layouts(game, n, lk)
    e, o = position["expert"], position["opponent"]
    turn = game.turns[("user", n)]

    def texts(names: list[str]) -> list[str]:
        return [_usable_text(_text(m, lk)) for m in names]

    def named(cards: list[dict]) -> list[str]:
        return [c["name"] for c in cards if "name" in c]

    theirs = texts(named(o["battlefield"]))
    recorded = [arena_name(i, lk) for i in turn.cards_drawn + turn.cards_tutored]
    # Either player's flashback cards: the opponent's instants can be cast on the expert's turn.
    castable = [
        m
        for m in named(e["graveyard"] + o["graveyard"])
        if _ACTS_FROM_GRAVEYARD.search(REMINDER.sub("", _text(m, lk)))
    ]
    # A hidden exiled card has no text to read; one the record names may be playable (an exile
    # link). A card drawn from the sampled library is no fact, so only recorded draws count.
    # A castable graveyard card acts from there, so `_usable_text` mustn't drop its sentences
    # about itself in the graveyard.
    usable = (
        theirs
        + texts(named(e["hand"] + e["battlefield"] + e["exile"]) + recorded)
        + [REMINDER.sub("", _text(m, lk)) for m in castable]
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
    # A pick decided how many cards each graveyard holds and what each library's top is, so the
    # count exemption (`_COUNTS`) doesn't hold, and a draw, mill or surveil past the recorded draws
    # (known, on top) would take a card the pick put there.
    if picked and any(_READS_GRAVEYARD.search(t) or _READS_LIBRARY.search(t) for t in usable):
        yield "hidden_zone"
    if (
        any(_READS_OPPONENT.search(t) for t in usable)
        or any(
            _opponent_discards(_text(c["name"], lk), c.get("sick", False))
            for c in o["battlefield"]
            if "name" in c
        )
        or (
            any(c.get("hidden") for p in (e, o) for c in p["graveyard"])
            and any(_reads_graveyard(t) for t in usable)
        )
        or (
            # A pick may have put the missing card in the graveyard without showing a hidden one.
            (picked or any(c.get("hidden") for c in e["graveyard"]))
            and any(_FROM_GRAVEYARD.search(REMINDER.sub("", _text(c, lk))) for c in missing)
        )
    ):
        yield "hidden_zone"


def _opponent_discards(text: str, sick: bool) -> bool:
    """Whether the opponent's permanent could make them discard from their hidden hand. A sick
    creature can't pay a {T} cost; `sick` is a creature's flag only, so a noncreature's or a hasty
    creature's {T} ability still counts. A quoted ability is granted to other creatures, whose
    sickness this flag doesn't know (the same guard as `matching.card_abilities`)."""
    for ability in REMINDER.sub("", text).split("\n"):
        cost, colon, _ = ability.partition(":")
        if colon and sick and "{T}" in cost and '"' not in cost:
            continue
        if colon and _DISCARD.search(cost):
            return True
        for s in _usable_text(ability).split("."):
            if _OWN_DISCARD.search(s) or _DISCARD.search(_THEIR_DISCARD.sub("", s)):
                return True
    return False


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
