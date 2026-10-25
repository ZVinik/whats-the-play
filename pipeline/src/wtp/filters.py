"""Turn filters: who counts as an expert, the tapped-out proof, and flags for the history rebuild.

The tapped-out check is a proof, not an estimate (spec, Puzzle selection 2): every step either
shows the opponent can't act or rejects the turn with a reason code. The reason codes feed the
funnel report, so their order is part of the contract — the first failing check names the reject.
"""

import re
from collections import Counter
from dataclasses import dataclass

from wtp.board import Board, start_board
from wtp.cards import AbilityDb, CardDb
from wtp.oracle import (
    OracleCard,
    OracleDb,
    enters_tapped,
    has_free_activated_ability,
    has_vigilance,
    is_free_instant_speed,
    is_nonland_mana_source,
)
from wtp.replay import Game, GameMeta, TurnSummary, previous_turn, turn_order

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
    if any(is_nonland_mana_source(known[i]) for i in permanents):
        return _reject("nonland_mana_source")
    if prev.oppo_mana_spent < len(board.oppo_lands) - played.count("always"):
        return _reject("mana_unspent")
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
