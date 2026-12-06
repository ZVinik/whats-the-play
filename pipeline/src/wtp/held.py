"""What the expert held up going into the opponent's turn (`settle_mana`): the plays every end of
the puzzle turn left castable, graded by what the opponent's turn shows."""

import re
from collections import Counter
from dataclasses import replace
from typing import NamedTuple

from wtp.board import Board, board_at_end
from wtp.filters import TAP_MANA_ABILITY, UNTAPS, Lookups
from wtp.forge import Helper
from wtp.matching import Names, Outcome, activated_texts, normalise_face, outcome, recorded_turn
from wtp.oracle import (
    OracleCard,
    grants_mana_ability,
    is_nonland_mana_source,
    makes_mana_on_trigger,
    mana_produced,
    treasures_created,
)
from wtp.position import card_identity
from wtp.replay import Game, Side, next_turn, previous_turn
from wtp.turn_replay import allow_lists, game_over_reason, replay_turn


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
        return Held(None, (), f"ungraded:{game_over_reason('user', n)}")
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
