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
    has_free_activated_ability,
    has_haste,
    has_response_ability,
    has_vigilance,
    is_free_instant_speed,
    is_nonland_mana_source,
    land_mana,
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

    permanents = board.oppo_creatures + board.oppo_other
    oracle = {i: lk.oracle_of(i) for i in board.oppo_lands + permanents + prev.lands_played}
    if any(o is None for o in oracle.values()):
        return _reject("unknown_card")
    known: dict[int, OracleCard] = {i: o for i, o in oracle.items() if o is not None}

    if not board.oppo_lands:
        return _reject("no_lands")
    played = [enters_tapped(known[i]) for i in prev.lands_played]
    if "conditional" in played:
        return _reject("conditional_tapped_land")

    # Lands are proven tapped when the lands must have made at least what they can make:
    # mana spent minus the most that other sources could have made. Mana made but not spent
    # leaves a land tapped yet uncounted, which only makes the proof fail, never wrongly pass.
    entered_tapped = [i for i, e in zip(prev.lands_played, played, strict=True) if e == "always"]
    capacity = [land_mana(known[i]) for i in _minus(board.oppo_lands, entered_tapped)]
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
    if turn.oppo_instants_sorceries_cast:
        return _reject("acted_during_turn")
    if any(
        has_free_activated_ability(known[i], ignore_tap_abilities=False) for i in permanents
    ) or any(
        has_free_activated_ability(known[i], ignore_tap_abilities=True) for i in board.oppo_lands
    ):
        return _reject("free_ability")
    if lk.set_has_free_spells and board.oppo_hand_count > 0:
        return _reject("free_spell_possible")
    return Check(True, "ok")


_EMPTY_BOARD = Board((), (), (), (), (), (), (), 0, 20, 20)
# An effect that untaps a land or permanent lets it make mana twice in a turn.
_UNTAPS = re.compile(r"(?<!doesn't )(?<!don't )\buntap\b[^.]*\b(?:lands?|permanents?)\b", re.I)
_REMINDER = re.compile(r"\([^)]*\)")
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
_GIVES_CARDS = re.compile(r"(?:each player|target player|opponent|that player)s? draws?", re.I)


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


def _other_mana(game: Game, prev_key: tuple[Side, int], lk: Lookups) -> int | None:
    """Upper bound on mana the opponent made on their turn from anything but lands."""
    prev, before = game.turns[prev_key], _board_before(game, prev_key)
    texts = [lk.abilities.text(i) for i in prev.oppo_abilities]
    cast = [lk.oracle_of(i) for i in prev.creatures_cast + prev.non_creatures_cast]
    spells = [lk.oracle_of(i) for i in prev.oppo_instants_sorceries_cast]
    if before is None or None in texts or None in cast or None in spells:
        return None  # an unknown ability or card could have made mana
    logged = [t for t in texts if t is not None]
    cards = [o.oracle_text for o in cast + spells if o is not None]
    made = [mana_produced(t) for t in logged] + [
        mana_produced(o.oracle_text) for o in spells if o is not None
    ]
    # Each Treasure is counted from both its creating card's text and the logged trigger:
    # double counting only tightens the bound.
    created = [treasures_created(t) for t in logged + cards]
    if None in made or None in created or any(_UNTAPS.search(t) for t in logged + cards):
        return None
    end = board_at_end(prev)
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
        out = mana_output(o)
        if out is None:
            return None
        if out == 0 or _is_treasure(lk, i):
            continue
        sick = "Creature" in o.type_line and not has_haste(o)
        total += out * (start[i] if sick else max(ended[i], start[i] + entered[i]))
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
    out = []
    for i, k in Counter(board.oppo_creatures + board.oppo_other).items():
        o = lk.oracle_of(i)
        if o is None or not is_nonland_mana_source(o):
            continue
        sick = "Creature" in o.type_line and not has_haste(o)
        out += [i] * (min(k, start[i]) if sick else k)
    return out


def _could_use_mana(game: Game, n: int, board: Board, lk: Lookups) -> bool:
    """Whether an opponent with an empty hand could spend open mana on the user's turn."""
    for i in board.oppo_lands + board.oppo_creatures + board.oppo_other:
        o = lk.oracle_of(i)
        if o is None or has_response_ability(o):
            return True
        if re.search(r"you may pay|\bdraws?\b", o.oracle_text, re.I):
            return True  # a payment, or a card drawn mid-turn, is something to spend mana on
    before = turn_order(game.meta, "user", n)
    seen: list[int] = []
    for (side, k), t in game.turns.items():
        if turn_order(game.meta, side, k) < before:
            seen += t.oppo_instants_sorceries_cast
            seen += t.eot_oppo_creatures_in_play + t.eot_oppo_non_creatures_in_play
            if side == "oppo":
                seen += t.creatures_cast + t.non_creatures_cast
    for i in set(seen):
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


_TAPS = re.compile(r"\{T\}|\btap\b", re.IGNORECASE)
_LOCKS = re.compile(r"\b(doesn't|don't) untap\b", re.IGNORECASE)


def _texts(lk: Lookups, cards: tuple[int, ...], abilities: tuple[int, ...]) -> list[str] | None:
    """Oracle text of the cards plus logged ability text; None if a card's text is unknown."""
    oracle = [lk.oracle_of(c) for c in cards]
    if any(o is None for o in oracle):
        return None
    return [o.oracle_text for o in oracle if o is not None] + lk.ability_texts(abilities)


def opponent_creature_tapped(
    game: Game, n: int, lk: Lookups
) -> tuple[tuple[int, bool], ...] | None:
    """Which opponent creatures are still tapped from attacking on their previous turn.

    The data records attacks but not other tapping, nor which permanent a tap or untap effect hit.
    So any effect that could have tapped an opponent creature, or kept one from untapping, makes
    the state unknowable: the opponent's tap costs and the user's tap effects on the opponent's
    turn, "doesn't untap" effects from the user's last turn, and any on the battlefield."""
    prev_key = previous_turn(game.meta, "user", n)
    board = start_board(game, n)
    if prev_key is None or board is None:
        return None
    prev = game.turns[prev_key]
    last_key = previous_turn(game.meta, *prev_key)
    last = game.turns.get(last_key, TurnSummary()) if last_key else TurnSummary()
    taps = _texts(lk, prev.user_instants_sorceries_cast, prev.oppo_abilities + prev.user_abilities)
    locks = _texts(
        lk,
        last.creatures_cast + last.non_creatures_cast + last.user_instants_sorceries_cast
        + _battlefield(board),
        last.user_abilities,
    )  # fmt: skip
    if taps is None or locks is None:
        return None
    if any(_TAPS.search(t) for t in taps) or any(_LOCKS.search(t) for t in locks):
        return None
    attacked = Counter(prev.creatures_attacked)
    out = []
    for c in board.oppo_creatures:
        o = lk.oracle_of(c)
        if o is None:
            return None
        tapped = attacked[c] > 0 and not has_vigilance(o)
        attacked[c] -= 1
        out.append((c, tapped))
    return tuple(out)


def decision_count(t: TurnSummary) -> int:
    # Abilities are left out: the ability column also logs triggers, which aren't decisions.
    return (
        len(t.lands_played)
        + len(t.creatures_cast)
        + len(t.non_creatures_cast)
        + len(t.user_instants_sorceries_cast)
        + len(t.creatures_attacked)
    )


def _battlefield(b: Board) -> tuple[int, ...]:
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
    if any((c := lk.cards.get(i)) is not None and c.is_token for i in _battlefield(board)):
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
