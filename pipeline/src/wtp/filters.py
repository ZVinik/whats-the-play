"""Turn filters: who counts as an expert, the tapped-out proof, and flags for the history rebuild.

The tapped-out check is a proof, not an estimate (spec, Puzzle selection 2): every step either
shows the opponent can't act or rejects the turn with a reason code. The reason codes feed the
funnel report, so their order is part of the contract — the first failing check names the reject.
"""

import re
from collections import Counter
from dataclasses import dataclass

from wtp.board import Board, board_at_end, start_board
from wtp.cards import AbilityDb, CardDb
from wtp.oracle import (
    OracleCard,
    OracleDb,
    enters_tapped,
    grants_haste,
    grants_mana_ability,
    has_free_activated_ability,
    has_haste,
    has_response_ability,
    has_vigilance,
    is_free_instant_speed,
    is_nonland_mana_source,
    land_mana,
    makes_mana_on_trigger,
    mana_output,
    mana_produced,
    treasures_created,
)
from wtp.replay import Game, GameMeta, Side, TurnSummary, previous_turn, turn_order

EXPERT_RANKS = frozenset({"diamond", "mythic"})
MIN_WIN_RATE = 0.60
MIN_GAMES = 100


def is_expert(meta: GameMeta) -> bool:
    return (
        meta.rank in EXPERT_RANKS
        and meta.win_rate_bucket is not None
        and meta.win_rate_bucket >= MIN_WIN_RATE
        and meta.n_games_bucket is not None
        and meta.n_games_bucket >= MIN_GAMES
    )


@dataclass(frozen=True)
class Lookups:
    cards: CardDb
    abilities: AbilityDb
    oracle: OracleDb
    # A set with free instant-speed spells makes any opponent card in hand a possible response.
    set_has_free_spells: bool

    @classmethod
    def load(
        cls, set_code: str, cards: CardDb, abilities: AbilityDb, oracle: OracleDb
    ) -> "Lookups":
        free = any(
            (o := oracle.get(c.name)) is not None and is_free_instant_speed(o)
            for c in cards.set_cards(set_code)
        )
        return cls(cards, abilities, oracle, free)

    def oracle_of(self, arena_id: int) -> OracleCard | None:
        name = self.cards.name(arena_id)
        return self.oracle.get(name) if name is not None else None

    def ability_texts(self, ids: tuple[int, ...]) -> list[str]:
        return [t for i in ids if (t := self.abilities.text(i)) is not None]


@dataclass(frozen=True)
class Check:
    ok: bool
    reason: str


def _reject(reason: str) -> Check:
    return Check(False, reason)


def opponent_provably_tapped_out(game: Game, n: int, lk: Lookups) -> Check:
    prev_key = previous_turn(game.meta, "user", n)
    board = start_board(game, n)
    if prev_key is None or board is None:
        return _reject("no_previous_turn")
    prev, turn = game.turns[prev_key], game.turns[("user", n)]

    before = _board_before(game, prev_key)
    if before is None:
        return _reject("no_previous_turn")
    permanents = board.oppo_creatures + board.oppo_other
    lands_seen = before.oppo_lands + prev.lands_played + board.oppo_lands
    oracle = {i: lk.oracle_of(i) for i in lands_seen + permanents}
    if any(o is None for o in oracle.values()):
        return _reject("unknown_card")
    known: dict[int, OracleCard] = {i: o for i, o in oracle.items() if o is not None}

    if not board.oppo_lands:
        return _reject("no_lands")

    # Lands are proven tapped when the lands must have made at least what they can make:
    # mana spent minus the most that other sources could have made. Mana made but not spent
    # leaves a land tapped yet uncounted, which only makes the proof fail, never wrongly pass.
    # Every land there during the turn counts, including ones that left after paying (bounced
    # by Mirkwood Nurturer): their mana is in the spend too. A land that only might enter
    # tapped ("unless you control ...") counts as untapped, which only raises the bar.
    present = Counter(before.oppo_lands) + Counter(prev.lands_played) | Counter(board.oppo_lands)
    entered_tapped = [i for i in prev.lands_played if enters_tapped(known[i]) == "always"]
    capacity = [land_mana(known[i]) for i in _minus(tuple(present.elements()), entered_tapped)]
    other = _other_mana(game, prev_key, lk)
    if other is None or any(c is None for c in capacity):
        open_lands: str | None = "other_mana_unbounded"
    elif prev.oppo_mana_spent - other < sum(c for c in capacity if c is not None):
        open_lands = "mana_unspent"
    else:
        open_lands = None
    sources = _usable_sources(game, prev_key, board, lk)
    reason = "nonland_mana_source" if sources is None or sources else open_lands
    # With an empty hand and nothing on or off the battlefield to spend it on, open mana is
    # harmless (spec, Puzzle selection 2).
    if reason is not None and (board.oppo_hand_count > 0 or _could_use_mana(game, n, board, lk)):
        return _reject(reason)

    if turn.oppo_mana_spent > 0:
        return _reject("spent_during_turn")
    during = [lk.abilities.text(i) for i in turn.oppo_abilities]
    if turn.oppo_instants_sorceries_cast or any(
        t is None or mana_produced(t) != 0 or treasures_created(t) != 0 or _UNTAPS.search(t)
        for t in during
    ):
        return _reject("acted_during_turn")  # including triggers that gave them mana
    if any(
        has_free_activated_ability(known[i], ignore_tap_abilities=False) for i in permanents
    ) or any(
        has_free_activated_ability(known[i], ignore_tap_abilities=True) for i in board.oppo_lands
    ):
        return _reject("free_ability")
    if board.oppo_hand_count > 0 and (
        lk.set_has_free_spells or any(_CHEAPENS.search(known[i].oracle_text) for i in permanents)
    ):
        return _reject("free_spell_possible")
    seen = [lk.oracle_of(i) for i in _opponent_cards_seen(game, n)]
    if any(o is None or _CASTS_FREE.search(o.oracle_text) for o in seen):
        return _reject("free_spell_possible")  # a card exiled to cast free (Thranduil's Decree)
    return Check(True, "ok")


_EMPTY_BOARD = Board((), (), (), (), (), (), (), 0, 20, 20)
# An effect that untaps a land or permanent lets it make mana twice in a turn.
_UNTAPS = re.compile(r"(?<!doesn't )(?<!don't )\buntap\b[^.]*\b(?:lands?|permanents?)\b", re.I)


def _blinks(text: str) -> bool:
    """Exile-and-return, which brings a permanent back untapped; returning a card from the
    graveyard, or a creature that died, brings back nothing that was tapped."""
    if not re.search(r"\bexile\b", text, re.I):
        return False
    return any(
        re.search(r"\breturn\b.*\bto the battlefield\b", s, re.I) and "graveyard" not in s.lower()
        for s in re.split(r"[.\n]", text)
    )


def _texts_of(cards: list[OracleCard | None]) -> list[str]:
    return [o.oracle_text for o in cards if o is not None]


_REMINDER = re.compile(r"\([^)]*\)")
_TAP_MANA_ABILITY = re.compile(r"[^:]*\{[TQ]\}[^:]*:\s*Add\b")
# Ways a card outside the hand can be cast; reminder text is stripped first, since every
# Adventure's reminder mentions casting from exile and only Flash ones matter (checked apart).
_OUTSIDE_HAND = re.compile(
    r"from your graveyard|from exile|you may play|you may cast (?:it|that card|those cards|them)",
    re.I,
)
_GRAVEYARD_KEYWORDS = frozenset(
    {"Flashback", "Escape", "Unearth", "Disturb", "Embalm", "Eternalize", "Jump-start",
     "Retrace", "Aftermath", "Foretell", "Plot", "Encore", "Scavenge"}
)  # fmt: skip
# A permanent that lowers costs or grants flash (Radagast) can make a card in hand free at
# instant speed; a card's own "cast this spell as though it had flash" is about the hand.
_CHEAPENS = re.compile(
    r"\bcosts? (?:\{[^}]+\})+ less\b|(?<!this spell )(?<!as though it )\b(?:has|have) flash\b"
    r"|\bas though (?:it|they) had flash\b(?<!this spell as though it had flash)",
    re.I,
)
_CASTS_FREE = re.compile(r"without paying (?:its|their) mana costs?", re.I)
# The user's own cards can hand an empty-handed opponent a use for open mana: a draw, a card
# bounced to their hand, or a tax they may pay.
_GIVES_CARDS = re.compile(
    r"(?:each player|target player|opponent|that player|its controller)s? draws?"
    r"|\bowner's hand\b|\bunless\b[^.]*\bpays?\b",
    re.I,
)


def _minus(xs: tuple[int, ...], ys: list[int]) -> tuple[int, ...]:
    return tuple((Counter(xs) - Counter(ys)).elements())


def _board_before(game: Game, key: tuple[Side, int]) -> Board | None:
    """The board as turn `key` began: the end of the turn before it, or empty at game start."""
    before = previous_turn(game.meta, *key)
    if before is None:
        return _EMPTY_BOARD
    t = game.turns.get(before)
    return board_at_end(t) if t is not None else None


def _is_treasure(lk: Lookups, arena_id: int) -> bool:
    return lk.cards.name(arena_id) == "Treasure"


def _treasure_clauses(text: str) -> list[str]:
    """Each Treasure-making clause, from "create" to the end of its sentence. Self-references
    differ between sources (17Lands logs CARDNAME, Scryfall writes "Dori" or "this creature"),
    so the clause is what a logged ability and its card's text share."""
    sentences = re.split(r"[.\n]", _REMINDER.sub("", text).lower())
    found = (re.search(r"\bcreate\b.*treasure", s) for s in sentences)
    return [m.string[m.start() :].strip() for m in found if m]


def _unlogged(cards: list[str], logged: list[str]) -> list[str]:
    """The texts of cast cards whose Treasures no logged ability records. 17Lands logs triggers
    and resolved spells, so a logged ability is the record when present; each one covers one
    card. A card whose own trigger went unlogged while another source with the same clause was
    logged would be undercounted; resolved triggers are logged, so that is accepted."""
    free = [c for t in logged for c in _treasure_clauses(t)]
    out = []
    for text in cards:
        match = next((c for c in _treasure_clauses(text) if c in free), None)
        if match is None:
            out.append(text)
        else:
            free.remove(match)
    return out


def _other_mana(game: Game, prev_key: tuple[Side, int], lk: Lookups) -> int | None:
    """Upper bound on mana the opponent made on their turn from anything but lands."""
    prev, before = game.turns[prev_key], _board_before(game, prev_key)
    texts = [lk.abilities.text(i) for i in prev.oppo_abilities]
    cast = [lk.oracle_of(i) for i in prev.creatures_cast + prev.non_creatures_cast]
    spells = [lk.oracle_of(i) for i in prev.oppo_instants_sorceries_cast]
    if before is None or None in texts or None in cast or None in spells:
        return None  # an unknown ability or card could have made mana
    # A logged {T} mana ability is a land's (17Lands logs even basics' as abilities 1001-1005)
    # or a permanent's, and both are already counted, so only the rest is other mana.
    logged = [t for t in texts if t is not None and not _TAP_MANA_ABILITY.match(t)]
    cards = [o.oracle_text for o in cast + spells if o is not None]
    made = [mana_produced(t) for t in logged] + [
        mana_produced(o.oracle_text) for o in spells if o is not None
    ]
    created = [treasures_created(t) for t in logged + _unlogged(cards, logged)]
    if None in made or None in created:
        return None
    # A land untapped, or blinked back untapped, can make mana twice. Only what happened
    # counts: spells resolved and abilities logged, not abilities printed on a cast permanent.
    if any(_UNTAPS.search(t) or _blinks(t) for t in logged + _texts_of(spells)):
        return None
    end = board_at_end(prev)
    around = [lk.oracle_of(i) for i in before.oppo_other + before.oppo_creatures]
    around += [lk.oracle_of(i) for i in end.oppo_other + end.oppo_creatures]
    if any(o is None or _UNTAPS.search(o.oracle_text) or grants_mana_ability(o) for o in around):
        return None
    haste = any(o is not None and grants_haste(o) for o in around)
    treasures_used = max(
        0,
        sum(_is_treasure(lk, i) for i in before.oppo_other)
        + sum(c for c in created if c is not None)
        - sum(_is_treasure(lk, i) for i in end.oppo_other),
    )
    total = sum(m for m in made if m is not None) + treasures_used
    start = Counter(before.oppo_creatures + before.oppo_other)
    ended = Counter(end.oppo_creatures + end.oppo_other)
    entered = Counter(prev.creatures_cast + prev.non_creatures_cast)
    for i in start | ended | entered:
        o = lk.oracle_of(i)
        if o is None:
            return None
        sick = "Creature" in o.type_line and not (haste or has_haste(o))
        copies = start[i] if sick else max(ended[i], start[i] + entered[i])
        if copies == 0 or _is_treasure(lk, i):
            continue
        # Mana filters count too, though in game terms Giant's Boulder ("{1}, {T}: Add one mana
        # of any color") only converts a land's mana. 17Lands' mana spent also counts the {1}
        # paid into it: in the first set measured, on turns where the expert's only logged
        # ability was Boulder's (1962), spent exceeded the cost of spells cast by exactly 1 in 7
        # of 9, against 0.4% of turns with no abilities logged. So one land can show as 2 mana
        # spent, and without this an opponent with a land still open would pass as tapped out.
        out = mana_output(o)
        if out is None:
            return None
        total += out * copies
    return total


def _usable_sources(
    game: Game, prev_key: tuple[Side, int], board: Board, lk: Lookups
) -> list[int] | None:
    """Opponent mana sources that can tap on the user's turn. A creature that entered on the
    opponent's last turn is still summoning sick, since that turn began before it arrived."""
    before = _board_before(game, prev_key)
    if before is None:
        return None
    start = Counter(before.oppo_creatures + before.oppo_other)
    now = Counter(board.oppo_creatures + board.oppo_other)
    cards = {i: lk.oracle_of(i) for i in now}
    if any(o is None or grants_mana_ability(o) or makes_mana_on_trigger(o) for o in cards.values()):
        return None  # mana that no single card's own ability accounts for
    haste = any(o is not None and grants_haste(o) for o in cards.values())
    out = []
    for i, k in now.items():
        o = cards[i]
        if o is None or not is_nonland_mana_source(o):
            continue
        sick = "Creature" in o.type_line and not (haste or has_haste(o))
        out += [i] * (min(k, start[i]) if sick else k)
    return out


def _opponent_cards_seen(game: Game, n: int) -> set[int]:
    """Opponent cards revealed before user turn `n`: anything they cast, controlled, or
    discarded. Those are the cards that can be in their graveyard or exile."""
    before = turn_order(game.meta, "user", n)
    seen: set[int] = set()
    for (side, k), t in game.turns.items():
        if turn_order(game.meta, side, k) < before:
            seen.update(t.oppo_instants_sorceries_cast)
            seen.update(t.eot_oppo_creatures_in_play + t.eot_oppo_non_creatures_in_play)
            if side == "oppo":
                seen.update(t.creatures_cast + t.non_creatures_cast + t.cards_discarded)
    return seen


def _could_use_mana(game: Game, n: int, board: Board, lk: Lookups) -> bool:
    """Whether an opponent with an empty hand could spend open mana on the user's turn."""
    for i in board.oppo_lands + board.oppo_creatures + board.oppo_other:
        o = lk.oracle_of(i)
        if o is None or has_response_ability(o):
            return True
        if re.search(r"you may pay|\bdraws?\b", o.oracle_text, re.I):
            return True  # a payment, or a card drawn mid-turn, is something to spend mana on
    for i in _opponent_cards_seen(game, n):
        o = lk.oracle_of(i)
        if o is None or _GRAVEYARD_KEYWORDS & set(o.keywords):
            return True
        if _OUTSIDE_HAND.search(_REMINDER.sub("", o.oracle_text)):
            return True
        if "Adventure" in o.type_line and "Flash" in o.keywords:
            return True
    for i in board.user_hand + board.user_creatures + board.user_other:
        o = lk.oracle_of(i)
        if o is None or _GIVES_CARDS.search(o.oracle_text):
            return True
    return False


# Tapping paid as a cost taps the payer's own creatures; tapping as an effect is assumed to hit
# the other side's (spec, Puzzle selection 2). Spells only tap as a cost through convoke-style
# additional costs; a permanent's own {T} abilities count only once logged as used.
_SPELL_TAP_COST = (
    r"\bconvoke\b|\bsaddle\b|\bstation\b"
    r"|\btap (?:an?|another|one|two|three|four|five|x|any number of|\w+ other) untapped\b"
)
_ABILITY_TAP_COST = re.compile(r"\{T\}[^:.]*:|\bcrew\b|" + _SPELL_TAP_COST, re.I)
_TAP = re.compile(r"\btap\b", re.I)
_LOCK = re.compile(r"\b(?:doesn't|don't) untap\b", re.I)

Named = list[tuple[str, str]]  # (card name, rules text); logged abilities say CARDNAME


def _named(lk: Lookups, cards: tuple[int, ...], abilities: tuple[int, ...]) -> Named | None:
    """Rules text of the cards and logged abilities; None if any of it is unknown."""
    oracle = [lk.oracle_of(c) for c in cards]
    texts = [lk.abilities.text(a) for a in abilities]
    if None in oracle or None in texts:
        return None
    return [(o.name, o.oracle_text) for o in oracle if o is not None] + [
        ("CARDNAME", t) for t in texts if t is not None
    ]


def _taps_as_effect(text: str) -> bool:
    return bool(_TAP.search(_ABILITY_TAP_COST.sub("", _REMINDER.sub("", text))))


def _lock(name: str, text: str) -> str | None:
    """What a "doesn't untap" text holds down: the card itself ("self"), one creature it
    targets or enchants ("one"), or more ("many"); None if the text has no such clause."""
    kinds = set()
    own = {name.lower(), name.split(" // ")[0].split(",")[0].lower(), "this creature", "cardname"}
    for sentence in re.split(r"[.\n]", _REMINDER.sub("", text)):
        m = _LOCK.search(sentence)
        if m is None:
            continue
        subject = sentence[: m.start()].strip().lower()
        if subject in own:
            kinds.add("self")
        elif re.search(r"\b(?:enchanted|equipped|target|that|it)\b", subject):
            kinds.add("one")
        else:
            kinds.add("many")
    return next((k for k in ("many", "one", "self") if k in kinds), None)


def _ever_tapped(game: Game, n: int, side: Side, creature: int, lk: Lookups) -> bool:
    """Whether a creature that never untaps by itself might have been tapped before turn `n`:
    it attacked, its side paid a tap cost, or the other side used a tap effect (assumed to hit
    this side)."""
    before = turn_order(game.meta, "user", n)
    for (s, k), t in game.turns.items():
        if turn_order(game.meta, s, k) >= before:
            continue
        if s == side and creature in t.creatures_attacked:
            return True
        own = _named(lk, (), t.oppo_abilities if side == "oppo" else t.user_abilities)
        theirs = (
            _named(lk, t.user_instants_sorceries_cast, t.user_abilities)
            if side == "oppo"
            else _named(lk, t.oppo_instants_sorceries_cast, t.oppo_abilities)
        )
        if own is None or theirs is None:
            return True
        if any(_taps_as_effect(text) for _, text in theirs) or any(
            _ABILITY_TAP_COST.search(_REMINDER.sub("", text)) for _, text in own
        ):
            return True
    return False


def _creatures(board: Board, side: Side) -> Counter[int]:
    return Counter(board.oppo_creatures if side == "oppo" else board.user_creatures)


def _held_all_turn(game: Game, key: tuple[Side, int], side: Side, mine: Counter[int]) -> bool:
    """Whether `side` had exactly the creatures `mine` from the start to the end of turn `key`,
    so an effect during that turn can only have hit one of them."""
    if key not in game.turns:
        return False
    start = _board_before(game, key)
    end = board_at_end(game.turns[key])
    return start is not None and _creatures(start, side) == mine == _creatures(end, side)


def _non_auras(lk: Lookups, ids: tuple[int, ...]) -> tuple[int, ...]:
    # A lock Aura still holds a creature only while on the battlefield, which the board loop
    # checks; one cast and gone (its creature died) holds nothing.
    return tuple(i for i in ids if (o := lk.oracle_of(i)) is None or "Aura" not in o.type_line)


_UNTAP_EFFECT = re.compile(r"(?<!doesn't )(?<!don't )\buntap\b(?! step)(?! during)", re.I)
Window = tuple[Side, int] | None  # the turn an effect happened in; None if still on the board


def _side_tapped(
    game: Game, n: int, lk: Lookups, side: Side
) -> tuple[tuple[int, bool], ...] | None:
    """Each of one side's creatures with whether it is tapped as user turn `n` begins, or None
    when that can't be proven.

    The data records attacks but neither other tapping nor which creature a tap or "doesn't
    untap" effect hit. Effects are assumed to hit the other side's creatures; one that hits this
    side pins down the state only when this side has exactly one creature and had only that one
    while the effect happened, so it can't have hit a creature that has since gone."""
    prev_key = previous_turn(game.meta, "user", n)
    board = start_board(game, n)
    if prev_key is None or board is None:
        return None
    prev = game.turns[prev_key]
    last_key = previous_turn(game.meta, *prev_key)
    last = game.turns.get(last_key, TurnSummary()) if last_key else TurnSummary()
    mine = board.oppo_creatures if side == "oppo" else board.user_creatures
    known = {i: lk.oracle_of(i) for i in permanents_of(board)}
    if None in known.values():
        return None
    oracle: dict[int, OracleCard] = {i: o for i, o in known.items() if o is not None}

    pins: list[Window] = []  # effects that leave one of this side's creatures tapped
    if side == "oppo":
        # Only the opponent's creatures can still be tapped from the opponent's own turn.
        spells = _named(
            lk,
            prev.creatures_cast + prev.non_creatures_cast + prev.oppo_instants_sorceries_cast,
            (),
        )
        logged = _named(lk, (), prev.oppo_abilities)
        user_effects = _named(lk, prev.user_instants_sorceries_cast, prev.user_abilities)
        if spells is None or logged is None or user_effects is None:
            return None
        if any(re.search(_SPELL_TAP_COST, t, re.I) for _, t in spells) or any(
            _ABILITY_TAP_COST.search(_REMINDER.sub("", t)) for _, t in logged
        ):
            return None
        # Attackers that kept or regained their untapped state: vigilance from anything but
        # the creature's own keyword, untap effects, and blinks (which return untapped).
        theirs = [oracle[i] for i in board.oppo_creatures + board.oppo_other]
        resolved = _named(lk, prev.oppo_instants_sorceries_cast, ())
        if resolved is None:
            return None
        if (
            any("vigilance" in t.lower() for _, t in resolved + logged)
            or any(_UNTAP_EFFECT.search(t) for _, t in resolved + logged)
            or any(_blinks(t) for _, t in resolved + logged + user_effects)
            or any(
                "vigilance" in o.oracle_text.lower() and "Vigilance" not in o.keywords
                for o in theirs
            )
        ):
            return None
        before = _board_before(game, prev_key)
        start = Counter(before.oppo_creatures) if before is not None else None
        if start is None or any(mana_output(oracle[c]) != 0 and start[c] for c in mine):
            return None  # a mana creature may have tapped for mana, logged or not
        pins += [prev_key] * sum(_taps_as_effect(t) for _, t in user_effects)
        casts = last.creatures_cast + last.non_creatures_cast + last.user_instants_sorceries_cast
        cast_locks = [(last_key, _named(lk, _non_auras(lk, casts), last.user_abilities))]
    else:
        casts = prev.creatures_cast + prev.non_creatures_cast + prev.oppo_instants_sorceries_cast
        cast_locks = [
            (prev_key, _named(lk, _non_auras(lk, casts), prev.oppo_abilities)),
            (
                last_key,
                _named(lk, _non_auras(lk, last.oppo_instants_sorceries_cast), last.oppo_abilities),
            ),
        ]
    for key, locks in cast_locks:
        if locks is None:
            return None
        for name, text in locks:
            kind = _lock(name, text)
            if kind == "many" or (kind == "one" and not _taps_as_effect(text)):
                return None
            if kind == "one":
                pins.append(key if key is not None else prev_key)

    zones = {"user": board.user_creatures + board.user_other,
             "oppo": board.oppo_creatures + board.oppo_other}  # fmt: skip
    creatures = {"user": board.user_creatures, "oppo": board.oppo_creatures}
    for controller, ids in zones.items():
        target = "oppo" if controller == "user" else "user"
        if not creatures[target]:
            target = controller  # nothing to hit on the other side, so it holds down its own
        for i in ids:
            kind = _lock(oracle[i].name, oracle[i].oracle_text)
            if kind in (None, "self") or target != side:
                continue
            if kind == "many" or not _taps_as_effect(oracle[i].oracle_text):
                return None
            pins.append(None)

    attacked = Counter(prev.creatures_attacked) if side == "oppo" else Counter()
    out = []
    for c in mine:
        o = oracle[c]
        if _lock(o.name, o.oracle_text) == "self" and _ever_tapped(game, n, side, c, lk):
            return None
        out.append((c, attacked[c] > 0 and not has_vigilance(o)))
        attacked[c] -= 1
    if pins:
        held = Counter(mine)
        if len(mine) != 1 or not all(
            k is None or _held_all_turn(game, k, side, held) for k in pins
        ):
            return None
        out = [(mine[0], True)]
    if side == "user":
        # A creature shown tapped that then attacks means an assumption failed somewhere.
        # Copies cast this turn (with haste) may account for an attacker.
        turn = game.turns[("user", n)]
        free = Counter(c for c, t in out if not t) + Counter(turn.creatures_cast)
        if any(k > free[c] for c, k in Counter(turn.creatures_attacked).items()):
            return None
    return tuple(out)


def opponent_creature_tapped(
    game: Game, n: int, lk: Lookups
) -> tuple[tuple[int, bool], ...] | None:
    """Which opponent creatures are tapped as user turn `n` begins: attackers from their turn
    (without vigilance), plus what tap effects pin down."""
    return _side_tapped(game, n, lk, "oppo")


def user_creature_tapped(game: Game, n: int, lk: Lookups) -> tuple[tuple[int, bool], ...] | None:
    """Which of the user's creatures are tapped as their turn `n` begins. They untap in their
    untap step, so only "doesn't untap" effects leave one tapped."""
    return _side_tapped(game, n, lk, "user")


def decision_count(t: TurnSummary) -> int:
    # Abilities are left out: the ability column also logs triggers, which aren't decisions.
    return (
        len(t.lands_played)
        + len(t.creatures_cast)
        + len(t.non_creatures_cast)
        + len(t.user_instants_sorceries_cast)
        + len(t.creatures_attacked)
    )


def permanents_of(b: Board) -> tuple[int, ...]:
    return (
        b.user_lands
        + b.user_creatures
        + b.user_other
        + b.oppo_lands
        + b.oppo_creatures
        + b.oppo_other
    )


def rebuild_notes(game: Game, n: int, lk: Lookups) -> tuple[str, ...]:
    """What the history rebuild (plan 3) must reconstruct beyond the end-of-turn columns."""
    board = start_board(game, n)
    if board is None:
        return ()
    notes = set()
    if any((c := lk.cards.get(i)) is not None and c.is_token for i in permanents_of(board)):
        notes.add("token")
    if board.user_other or board.oppo_other:
        notes.add("noncreature_permanent")
    before = turn_order(game.meta, "user", n)
    texts = [
        t.lower()
        for (side, k), turn in game.turns.items()
        if turn_order(game.meta, side, k) < before
        for t in lk.ability_texts(turn.user_abilities + turn.oppo_abilities)
    ]
    if any("counter" in t for t in texts):
        notes.add("counters")
    if any("amass" in t for t in texts):
        notes.add("amass")
    return tuple(sorted(notes))
