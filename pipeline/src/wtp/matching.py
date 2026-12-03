"""Which lines of a Forge turn graph (forge-helper/README.md, Graph) agree with the recorded turn.

17Lands keeps each category's casts in game-log order but not the order across categories, nor
targets, payment or timing (spec, Replay data). So a line matches when it takes each recorded list
in order, attacks with the recorded attackers and ends on the recorded board; anything else it does
is free. Names are compared as each source names a face (a cast by the face cast, a permanent by
its current face), so an Adventure's two halves never stand in for each other, and as multisets,
since two Bears are two cards.

One rule drives both walkers: `match_lines` over a 3a graph (the expert's turn, nodes without a
`player`) and `history.replay_turn` over `step` replies on either player's turn. `option_progress`
is that rule, so a change to what counts as consistent changes both. Logged triggers prune lines as
logged activations do (`fired_progress`, `end_matches`), and both walkers share that rule too.

Task 4 asks Forge for the real blocks at each line's checkpoint and rebuilds the graph with them,
so a line's checkpoint is part of its identity here: two lines with one outcome but different
block declarations are two hypotheses to test, not one.
"""

import functools
import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, NamedTuple

from wtp.board import board_at_end
from wtp.filters import Lookups
from wtp.oracle import OracleCard
from wtp.replay import Game, Ids, Side, turn_order

Names = tuple[str, ...]


class Progress(NamedTuple):
    """How far a line is into lands, creatures, noncreatures, spells and other_spells, which
    logged activations (the active player's, the other's) it has used, as sorted multisets, and
    which logged triggers its firings have satisfied, as sorted multisets (a text credited once per
    firing, up to its required count). Being part of the progress, the satisfied triggers are part
    of every memo key."""

    lists: tuple[int, ...] = (0, 0, 0, 0, 0)
    acts: Names = ()
    other_acts: Names = ()
    trigs: Names = ()
    other_trigs: Names = ()


# The steps a block declaration has already passed: the first option on an attacking line whose
# child is in one of them ends the run the `blocks` command replays.
_PAST_ATTACKS = frozenset(
    {
        "COMBAT_DECLARE_BLOCKERS",
        "COMBAT_FIRST_STRIKE_DAMAGE",
        "COMBAT_DAMAGE",
        "COMBAT_END",
        "MAIN2",
        "END_OF_TURN",
        "CLEANUP",
    }
)
_ZONES = ("hand", "battlefield", "graveyard", "exile", "library")


@dataclass(frozen=True)
class EndState:
    user_hand: Names
    user_battlefield: Names
    oppo_battlefield: Names
    user_life: int
    oppo_life: int
    oppo_hand_count: int


@dataclass(frozen=True)
class Recorded:
    """One turn's record, the active player's lists unprefixed; `other_spells` is the other
    player's instants and sorceries.

    `activations` (the active player's) and `other_activations` are logged activations as
    normalised texts, sorted. `None` means not counted: an `activate` is free, as in 3a, which
    keeps 3a's hand-built records and their tests meaning what they did. `recorded_turn`, the
    only production source, always gives a tuple, possibly empty, so no real turn skips the
    check.

    `triggers` and `other_triggers` are the required trigger texts, normalised, as sorted multisets,
    with the same `None`: a text logged k times is required k times, except a multi-target one,
    required once (`recorded_turn` decides; everything else only reads).

    `log` is the active player's logged ability texts (triggers and activations) as `(owner card
    name, normalised text)` in game-log order, duplicates kept: the only order evidence 17Lands
    has, used for timing only (`play_slots`), never for pinning. A text that more than one card
    could own is left out, since it orders nothing. `None` means no order evidence.

    `rejected` names why the record can't be replayed at all (`ambiguous_activation`: a logged
    text is both an activation and a trigger). It lives here, not as an exception, so every
    walker given the record reports it as its reason."""

    lands: Names
    creatures: Names
    noncreatures: Names
    spells: Names
    attackers: Names
    blocked: Names
    blocking: Names
    end: EndState
    other_spells: Names = ()
    activations: Names | None = None
    other_activations: Names | None = None
    rejected: str | None = None
    triggers: Names | None = None
    other_triggers: Names | None = None
    log: tuple[tuple[str, str], ...] | None = None


class Permanent(NamedTuple):
    name: str
    tapped: bool
    counters: tuple[tuple[str, int], ...]
    attached_to: str
    power: int
    toughness: int


@dataclass(frozen=True)
class Outcome:
    end: EndState
    user_permanents: tuple[Permanent, ...]
    oppo_permanents: tuple[Permanent, ...]


@dataclass(frozen=True)
class Line:
    outcome: Outcome
    path: tuple[int, ...]
    checkpoint: tuple[int, ...] | None


@dataclass(frozen=True)
class Match:
    lines: tuple[Line, ...]
    checkpoints: tuple[tuple[int, ...], ...]
    # The checkpoints of the ends that matched only once the trigger check was left out, so a
    # caller counting only some checkpoints' lines can count only theirs; empty is false.
    unfired: tuple[tuple[int, ...] | None, ...] = ()


def _names(ids: Ids, lk: Lookups) -> Names:
    return tuple(lk.cards.name(i) or f"arena:{i}" for i in ids)


_REMINDER = re.compile(r"\([^)]*\)")
_SELF = r"cardname|this (?:creature|artifact|enchantment|land|permanent)"
# Keyword abilities that are activated, so their whole line is the logged text ("Crew 1"). Typed
# cycling ("Halflingcycling {2}", "Basic landcycling {1}{G}") is cycling too.
_ACTIVATED_KEYWORD = re.compile(
    r"(?:equip|crew|(?:basic )?\w*cycling|reconfigure|unearth|outlast|fortify|level up|ninjutsu"
    r"|scavenge)\b"
)


# Words that open a legendary's name but are no name: "Whenever" or "Add" would turn rules text
# into the card, and a wrongly matched word costs more than a missed short name.
_STOP_WORDS = frozenset({"the", "a", "an", "at", "when", "whenever", "add", "target", "of"})
_NAME_CUT = re.compile(r", | the | of ")


def short_names(face: str, type_line: str) -> tuple[str, ...]:
    """What a legendary's own text may call it besides its full name: the name up to its earliest
    ", ", " the " or " of " ("Bilbo, Luckwearer" is "Bilbo"; "Bolg of the North" is "Bolg"), and
    its first word. Only a legendary shortens its own name, so a non-legendary face (the
    Adventure half of a legend) gets none. `type_line` is this face's own, not the joined one."""
    if "Legendary" not in type_line:
        return ()
    cut = _NAME_CUT.search(face)
    words = face.split()
    candidates = (
        face[: cut.start()] if cut else "",
        words[0].rstrip(",") if len(words) > 1 else "",
    )
    return tuple(
        c
        for c in dict.fromkeys(candidates)
        if c
        and c != face
        and not c.startswith("The")
        and not c.endswith("'s")
        and c.lower() not in _STOP_WORDS
    )


def card_short_names(o: OracleCard | None, face: str) -> tuple[str, ...]:
    """`short_names` of one face of an oracle entry. A multi-face type line lists the faces' types
    in face order, as `_is_land` reads it."""
    if o is None:
        return ()
    types = dict(zip(o.faces, o.type_line.split(" // "), strict=False))
    return short_names(face, types[face]) if face in types else ()


# Pure on hashable arguments and called per card pattern: uncached, re-gates ran ~20% slower.
@functools.cache
def normalise(text: str, card_name: str, short: tuple[str, ...] = ()) -> str:
    """17Lands writes CARDNAME where Scryfall writes the name or "this creature" (as
    filters._treasure_clauses notes), so every self-reference becomes one token.

    The full name goes first and the short names after it, longest first, so "Sting, Bilbo's
    Sword" is one self-reference even when "Bilbo" is a short name. Short names match
    case-sensitively, before lower-casing: "Lord" is a card, "lord" is a word. `short` is the
    owner's own, so a card is never normalised with another card's."""
    t = re.sub(rf"(?<!\w){re.escape(card_name)}(?!\w)", "~", _REMINDER.sub("", text), flags=re.I)
    for name in sorted(short, key=len, reverse=True):
        t = re.sub(rf"(?<!\w){re.escape(name)}(?!\w)", "~", t)
    t = re.sub(rf"(?<!\w)(?:{_SELF})(?!\w)", "~", t.lower())
    return " ".join(t.split())


def normalise_face(text: str, face: str, o: OracleCard | None) -> str:
    """`normalise` with the face's own short names, which every caller holding the oracle entry
    uses so that no caller can forget them."""
    return normalise(text, face, card_short_names(o, face))


# A Saga's chapter ("i — ", "iii, iv — ") is a triggered ability too (CR 714.2b).
_CHAPTER = re.compile(r"[ivx]+(?:, [ivx]+)* — ")
_TRIGGER = re.compile(rf"{_CHAPTER.pattern}|(?:[^—]*— )?(?:when|whenever|at)\b")

# 17Lands logs a saga chapter's effect and a reflexive "when you do" effect as their own abilities,
# without the trigger's condition: the tail alone is the text.
_SUB_ABILITY = re.compile(rf"^{_CHAPTER.pattern}|\bwhen you do\b")
# Lines with a mode list, a "you may" clause or an intervening "if": measured over 1,500 games of
# each of two sets, 17Lands logged none of their tails (docs/pipeline-notes.md, plan 6 Task 13), so
# their tails are no evidence. Every other shape logged some tails and keeps them. An intervening
# "if" after a comma inside the condition is missed, which only keeps tails (they can only reject).
_NO_TAILS = re.compile(
    r"\bchoose (?:one|two|three|up to|any number)\b"
    r"|, you may\b"
    r"|^(?:[^—]*— )?(?:when|whenever|at)\b[^,]*, if\b"
)


def _activated(whole: str) -> set[str]:
    """The texts 17Lands may log for a non-mana activated ability line, empty for any other."""
    cost, colon, effect = whole.partition(":")
    if colon and cost and '"' not in cost and not effect.strip().startswith("add"):
        return {whole, effect.strip()}
    return {whole} if _ACTIVATED_KEYWORD.match(whole) else set()


def _trigger_lines(name: str, lk: Lookups) -> list[tuple[str, set[str]]]:
    """Each trigger line of the card, normalised, with the texts 17Lands may log for it: the whole
    line and every tail after a comma, which covers its effect however long the condition is
    (no tails for the shapes `_NO_TAILS` names)."""
    o = lk.oracle.get(name)
    out = []
    for line in o.oracle_text.splitlines() if o else ():
        whole = normalise_face(line, name, o)
        if not _activated(whole) and _TRIGGER.match(whole):
            chapter = _CHAPTER.match(whole)
            tails = _tails(whole) | (_tails(whole[chapter.end() :]) if chapter else set())
            if _NO_TAILS.search(whole) and not _SUB_ABILITY.search(whole):
                tails = {whole}
            out.append((whole, tails))
    return out


def _abilities(name: str, lk: Lookups) -> tuple[set[str], set[str]]:
    """(activated, triggered) normalised texts.

    Each non-mana activated ability is kept as its whole line and as its effect, since 17Lands
    logs either. Mana abilities are payment, never an option, so they never count.

    Each trigger is kept as its whole line and as its comma tails, except for the shapes
    `_NO_TAILS` names. Extra tails can only reject a turn, never keep one."""
    o = lk.oracle.get(name)
    lines = (normalise_face(line, name, o) for line in o.oracle_text.splitlines()) if o else ()
    activated = set().union(*map(_activated, lines))
    triggered = set().union(*(texts for _, texts in _trigger_lines(name, lk)))
    return activated, triggered


def _tails(whole: str) -> set[str]:
    parts = whole.split(", ")
    return {", ".join(parts[i:]) for i in range(len(parts))}


def _two_targets(text: str, owners: list[str], lk: Lookups) -> bool:
    """Whether any owner's whole trigger line giving `text` has two or more targets. The whole
    line decides, since 17Lands may log only a comma tail, and a tail can lack the word."""
    return any(
        len(re.findall(r"\btarget\b", whole)) >= 2
        for m in owners
        for whole, texts in _trigger_lines(m, lk)
        if text in texts
    )


def _spell_texts(face: str, lk: Lookups) -> set[str]:
    """The face's non-trigger lines and their comma tails, normalised."""
    o = lk.oracle.get(face)
    text = dict(zip(o.faces, o.face_texts, strict=False)).get(face, o.oracle_text) if o else ""
    lines = (normalise_face(line, face, o) for line in text.splitlines())
    return set().union(*(_tails(w) for w in lines if not _TRIGGER.match(w)))


def _cards_of(game: Game, side: Side, n: int, player: Side) -> set[int]:
    """Every card known to be `player`'s by the end of turn `(side, n)`. 17Lands has no graveyard
    columns, so this is a superset of the turn's battlefield, hand, graveyard and casts. Too many
    cards can only let a trigger pass for an activation, which no line then uses, so the game
    drops."""
    upto = turn_order(game.meta, side, n)
    ids: set[int] = set()
    for (s, k), t in game.turns.items():
        if turn_order(game.meta, s, k) > upto:
            continue
        b = board_at_end(t)
        if player == "user":
            ids.update(b.user_hand, b.user_lands, b.user_creatures, b.user_other)
        else:
            ids.update(b.oppo_lands, b.oppo_creatures, b.oppo_other)
        ids.update(getattr(t, f"{player}_instants_sorceries_cast"))
        if s == player:
            ids.update(t.lands_played, t.creatures_cast, t.non_creatures_cast, t.cards_discarded)
    return ids


def _player_names(game: Game, side: Side, n: int, player: Side, lk: Lookups) -> list[str]:
    """Names of `player`'s known cards, and of the tokens those cards can create: a token that
    died the turn it was made is on no list, but its abilities are still logged."""
    names = {m for i in _cards_of(game, side, n, player) if (m := lk.cards.name(i))}
    for m in list(names):
        if o := lk.oracle.get(m):
            names.update(o.token_parts)
    return sorted(names)


def _classified(
    game: Game, side: Side, n: int, player: Side, lk: Lookups
) -> list[tuple[bool, str, list[str]]]:
    """`player`'s logged ability texts on turn `(side, n)` in game-log order, each as
    `(is_activation, normalised text, owners)`: the names of the cards it could belong to.
    abilities.csv has no card column, and a trigger's text can sit inside another card's ability,
    so a logged activation counts only if its text equals a whole ability.

    A text that is also an activation is left to `_ambiguous`, which rejects the turn, so it is
    never a trigger here. A text that is a spell's own, of a face `player` cast this turn, is no
    trigger: its effect can equal another card's trigger tail. Leaving it out can only fail to
    kill a wrong line; counting it can kill the real one."""
    t = game.turns[(side, n)]
    names = _player_names(game, side, n, player, lk)
    cast = getattr(t, f"{player}_instants_sorceries_cast")
    if player == side:
        cast += t.creatures_cast + t.non_creatures_cast
    faces = {m for i in cast if (m := lk.cards.name(i))}
    out = []

    def norm(text: str, m: str) -> str:
        return normalise_face(text, m, lk.oracle.get(m))

    for text in lk.ability_texts(getattr(t, f"{player}_abilities")):
        if owners := [m for m in names if norm(text, m) in _abilities(m, lk)[0]]:
            out.append((True, norm(text, owners[0]), owners))
        elif any(norm(text, f) in _spell_texts(f, lk) for f in faces):
            continue
        elif owners := [m for m in names if norm(text, m) in _abilities(m, lk)[1]]:
            out.append((False, norm(text, owners[0]), owners))
    return out


def logged_activations(
    game: Game, side: Side, n: int, player: Side, lk: Lookups
) -> list[tuple[str, list[str]]]:
    """`player`'s logged activations on turn `(side, n)`: each normalised text with the names of
    the cards it could belong to."""
    return [(t, o) for act, t, o in _classified(game, side, n, player, lk) if act]


def logged_triggers(
    game: Game, side: Side, n: int, player: Side, lk: Lookups
) -> list[tuple[str, list[str]]]:
    """`player`'s logged triggers on turn `(side, n)`, as `logged_activations` gives activations."""
    return [(t, o) for act, t, o in _classified(game, side, n, player, lk) if not act]


def _ambiguous(game: Game, side: Side, n: int, player: Side, lk: Lookups) -> bool:
    """Whether a logged activation's text is also one of the player's triggers. Counting it would
    force an activation the trigger may have stood for, and EndState can't catch the
    difference (it has no counters).

    Only a trigger's whole text and its sub-ability tails count (ruling R8). A planeswalker's
    "Surveil 1." collides with every "When ~ enters, surveil 1.", but that trigger logs its whole
    text under its own ID, so the tail is the activation. Such tails still count as trigger
    evidence in `_classified`, where an activation reading wins first."""
    names = _player_names(game, side, n, player, lk)
    triggers = {
        t
        for m in names
        for whole, texts in _trigger_lines(m, lk)
        for t in (texts if _SUB_ABILITY.search(whole) else {whole})
    }
    return any(a in triggers for a, _ in logged_activations(game, side, n, player, lk))


def recorded_turn(game: Game, n: int, lk: Lookups, side: Side = "user") -> Recorded:
    t = game.turns[(side, n)]
    b = board_at_end(t)
    other: Side = "oppo" if side == "user" else "user"

    def bag(ids: Ids) -> Names:
        return tuple(sorted(_names(ids, lk)))

    def activations(player: Side) -> Names:
        return tuple(sorted(a for a, _ in logged_activations(game, side, n, player, lk)))

    def triggers(player: Side) -> Names:
        """A text logged k times fired at least k times: measured, a text is logged more often
        than it fired on ~0.1-0.2% of its turns, so counting is worth the rare wrong kill. The one
        outlier is the only two-target text (5.1%), required once. The whole trigger line decides,
        since 17Lands may log only a comma tail, and a tail can lack the word."""
        out: list[str] = []
        for text, owners in logged_triggers(game, side, n, player, lk):
            if text in out and _two_targets(text, owners, lk):
                continue
            out.append(text)
        return tuple(sorted(out))

    return Recorded(
        lands=_names(t.lands_played, lk),
        creatures=_names(t.creatures_cast, lk),
        noncreatures=_names(t.non_creatures_cast, lk),
        spells=_names(getattr(t, f"{side}_instants_sorceries_cast"), lk),
        attackers=bag(t.creatures_attacked),
        blocked=bag(t.creatures_blocked),
        blocking=bag(t.creatures_blocking),
        end=EndState(
            user_hand=bag(b.user_hand),
            user_battlefield=bag(b.user_lands + b.user_creatures + b.user_other),
            oppo_battlefield=bag(b.oppo_lands + b.oppo_creatures + b.oppo_other),
            user_life=b.user_life,
            oppo_life=b.oppo_life,
            oppo_hand_count=b.oppo_hand_count,
        ),
        other_spells=_names(getattr(t, f"{other}_instants_sorceries_cast"), lk),
        activations=activations(side),
        other_activations=activations(other),
        rejected="ambiguous_activation"
        if any(_ambiguous(game, side, n, p, lk) for p in (side, other))
        else None,
        triggers=triggers(side),
        other_triggers=triggers(other),
        log=tuple(
            (owners[0], text)
            for _, text, owners in _classified(game, side, n, side, lk)
            if len(owners) == 1
        ),
    )


def view_name(card: dict) -> str:
    """A view card's name as 17Lands writes it: Forge calls a token "Soldier Token", 17Lands'
    token row says "Soldier". A hidden card has none, and "" is no recorded name (those are names
    or `arena:` IDs), so a placeholder that reached a zone compared by name is a mismatch."""
    name = card.get("name", "")
    return name.removesuffix(" Token") if card.get("token") else name


def end_state(view: dict) -> EndState:
    e, o = view["expert"], view["opponent"]

    def bag(cards: list[dict]) -> Names:
        return tuple(sorted(map(view_name, cards)))

    return EndState(
        user_hand=bag(e["hand"]),
        user_battlefield=bag(e["battlefield"]),
        oppo_battlefield=bag(o["battlefield"]),
        user_life=e["life"],
        oppo_life=o["life"],
        oppo_hand_count=len(o["hand"]),
    )


def _is_land(face: str, lk: Lookups) -> bool:
    # A multi-face type line lists the faces' types in face order; a face is a land only if its
    # own types say so (a modal card's spell side is not).
    o = lk.oracle.get(face)
    if o is None:
        return False
    types = dict(zip(o.faces, o.type_line.split(" // "), strict=False))
    return "Land" in types.get(face, o.type_line)


def outcome(view: dict, lk: Lookups) -> Outcome:
    """What a pinned line must agree on. Which lands paid isn't recorded, so lines that differ only
    in that reach different fingerprints but one Outcome; the view has no card types, hence `lk`.
    Only for views that passed `end_matches`, so no battlefield card is hidden (`c["name"]`)."""
    sides = view["expert"]["battlefield"], view["opponent"]["battlefield"]
    names = {c["id"]: view_name(c) for side in sides for c in side}

    def permanents(cards: list[dict]) -> tuple[Permanent, ...]:
        return tuple(
            sorted(
                Permanent(
                    view_name(c),
                    c["tapped"] and not _is_land(c["name"], lk),
                    tuple(sorted(c["counters"].items())),
                    names.get(c.get("attached_to"), ""),
                    c["power"],
                    c["toughness"],
                )
                for c in cards
            )
        )

    return Outcome(end_state(view), permanents(sides[0]), permanents(sides[1]))


def outcome_differs(a: Outcome, b: Outcome) -> frozenset[str]:
    """The aspects of two Outcomes' permanents that differ, in the names `history._RELEVANT` keys
    on, or `other` when none do (the Outcomes then differ only in `end`)."""
    fields = {"tapped": 1, "counters": 2, "attachments": 3, "power": 4}

    def sides(o: Outcome, i: int) -> list[list[tuple[str, Any]]]:
        return [sorted((p[0], p[i]) for p in ps) for ps in (o.user_permanents, o.oppo_permanents)]

    return frozenset(k for k, i in fields.items() if sides(a, i) != sides(b, i)) or frozenset(
        {"other"}
    )


def card_names(view: dict) -> dict[int, str]:
    return {
        c["id"]: view_name(c)
        for side in (view["expert"], view["opponent"])
        for zone in _ZONES
        for c in side.get(zone, ())
        if "name" in c
    }


_CHOSEN_COLOR = re.compile(r"\|ChosenColor:(\w+)")


def _chosen_color(card: dict) -> str | None:
    # Forge writes a color lower-case, in a view as `chosen_colors` and in a position (which
    # round-trips Forge's GameState) as `extra`; the pipeline and the site name it capitalized, as
    # the graph's color choices do, so `color_order` and `color_given` need no other casing.
    if card.get("chosen_colors"):
        return card["chosen_colors"][0].capitalize()
    found = _CHOSEN_COLOR.search(card.get("extra") or "")
    return found[1].capitalize() if found else None


def chosen_colors(view: dict) -> dict[int, str]:
    """Each battlefield card's chosen color (a land that said "choose a color" as it entered),
    read from a view or a position."""
    return {
        c["id"]: color
        for side in (view["expert"], view["opponent"])
        for c in side["battlefield"]
        if (color := _chosen_color(c))
    }


def varying_colors(views: list[dict]) -> list[int]:
    """The cards whose chosen color isn't the same in every one of `views`."""
    chosen = [chosen_colors(v) for v in views]
    return sorted(i for i in set().union(*chosen) if len({c.get(i) for c in chosen}) > 1)


def blocks_consistent(label: dict, names: dict[int, str], rec: Recorded) -> bool:
    blocks = {int(k): v for k, v in label["blocks"].items() if v}
    # One blocker can block several attackers; 17Lands lists it once.
    blockers = dict.fromkeys(b for bs in blocks.values() for b in bs)
    return (
        tuple(sorted(names[i] for i in blocks)) == rec.blocked
        and tuple(sorted(names[b] for b in blockers)) == rec.blocking
    )


def _lists(rec: Recorded) -> tuple[Names, ...]:
    return rec.lands, rec.creatures, rec.noncreatures, rec.spells, rec.other_spells


def option_progress(
    label: dict,
    player: str,
    active: str,
    names: dict[int, str],
    progress: Progress,
    rec: Recorded,
    lk: Lookups,
) -> Progress | None:
    """The progress after `player` takes `label`, or None if no line through it fits `rec`."""
    lists, mine = _lists(rec), player == active

    def advance(name: str, among: tuple[int, ...]) -> Progress | None:
        used = progress.lists
        hits = [i for i in among if used[i] < len(lists[i]) and lists[i][used[i]] == name]
        # A face next in two lists can't be told apart, so neither is guessed.
        if len(hits) != 1:
            return None
        i = hits[0]
        return progress._replace(lists=used[:i] + (used[i] + 1,) + used[i + 1 :])

    action = label.get("action")
    if action == "play_land":
        return advance(names[label["card"]], (0,)) if mine else None
    if action == "cast":
        return advance(label["face"], (1, 2, 3) if mine else (4,))
    if action == "activate":
        logged = rec.activations if mine else rec.other_activations
        if logged is None:
            return progress
        used = progress.acts if mine else progress.other_acts
        # Only the card's own activated abilities: its whole text could contain a trigger's.
        own = _abilities(names.get(label["card"], ""), lk)[0]
        # Each use spends one logged activation, or 0, 1 or 2 pumps would all match one log line.
        # The label's own text goes first: another card's ability may share a fitting text, and
        # spending that one would leave its real activation unmatched. Forge's `ability` is not
        # oracle text, so where it normalises to neither form the first fitting text is taken.
        unused = sorted(Counter(logged) - Counter(used))
        card_name = names.get(label["card"], "")
        mine_text = normalise_face(label.get("ability", ""), card_name, lk.oracle.get(card_name))
        preferred = {mine_text, mine_text.partition(":")[2].strip()}
        hit = next((a for a in unused if a in own and a in preferred), None) or next(
            (a for a in unused if a in own), None
        )
        if hit is None:
            return None
        acts = tuple(sorted((*used, hit)))
        return progress._replace(acts=acts) if mine else progress._replace(other_acts=acts)
    if "attackers" in label:
        ok = sorted(names[i] for i in label["attackers"]) == list(rec.attackers)
        return progress if ok else None
    if "blocks" in label:
        return progress if blocks_consistent(label, names, rec) else None
    return progress


def fired_progress(
    fired: list[dict], active: str, progress: Progress, rec: Recorded, lk: Lookups
) -> Progress:
    """The progress after `fired`: each firing satisfies every logged text of its player that is
    one of its card's trigger texts. A firing names its card, not which trigger fired, so a card
    with two triggers satisfies either.

    A text is credited once per firing, up to the times `rec` requires it. One firing of a card
    with two triggers credits both texts, which is lenient: it can only fail to kill a wrong line.
    More firings than entries is fine. Firings belong to the whole line (the helper may tag one
    on a later decision's edge), so only the union over the line is ever checked."""
    trigs, other_trigs = Counter(progress.trigs), Counter(progress.other_trigs)
    for f in fired:
        mine = f["player"] == active
        have = trigs if mine else other_trigs
        need = Counter(rec.triggers if mine else rec.other_triggers)
        own = _abilities(view_name({"name": f["card"], "token": f.get("token")}), lk)[1]
        for t in need:
            if t in own and have[t] < need[t]:
                have[t] += 1
    return progress._replace(
        trigs=tuple(sorted(trigs.elements())), other_trigs=tuple(sorted(other_trigs.elements()))
    )


# The record fields a turn can fail on, in the order `end_failure` reports them. History's
# `_RELEVANT` names fields from here, so a rename must reach both.
FIELDS = (
    "lands", "creatures", "noncreatures", "spells", "other_spells", "activations",
    "other_activations", "attackers", "blocks", "triggers", "user_hand", "user_battlefield",
    "oppo_battlefield", "user_life", "oppo_life", "oppo_hand_count",
)  # fmt: skip


def _failures(view: dict, progress: Progress, attacked: bool, rec: Recorded) -> list[str]:
    """Every field the end fails, in `FIELDS` order. `blocks` is checked at the declaration
    (`option_progress`), never at the end, so it is not among them."""
    done = Progress(
        tuple(map(len, _lists(rec))),
        tuple(sorted(rec.activations or ())),
        tuple(sorted(rec.other_activations or ())),
        tuple(sorted(rec.triggers or ())),
        tuple(sorted(rec.other_triggers or ())),
    )
    failed = [f for f, a, b in zip(FIELDS, progress.lists, done.lists, strict=False) if a != b]
    failed += [
        f
        for f, bad in (
            ("activations", progress.acts != done.acts),
            ("other_activations", progress.other_acts != done.other_acts),
            ("attackers", bool(rec.attackers) and not attacked),
            ("triggers", progress[3:] != done[3:]),
        )
        if bad
    ]
    got = end_state(view)
    return failed + [f for f in FIELDS[10:] if getattr(got, f) != getattr(rec.end, f)]


def end_failure(view: dict, progress: Progress, attacked: bool, rec: Recorded) -> str | None:
    """The first field of `FIELDS` a line's end fails on the record, or None if it matches."""
    return next(iter(_failures(view, progress, attacked, rec)), None)


def end_matches(
    view: dict, progress: Progress, attacked: bool, rec: Recorded, triggers: bool = True
) -> bool:
    """Whether a line ends on the record. `triggers=False` leaves out the logged-trigger check,
    only to tell `trigger_unfired` from `no_match`."""
    return all(f == "triggers" and not triggers for f in _failures(view, progress, attacked, rec))


def pruned_field(label: dict, player: str, active: str, rec: Recorded) -> str | None:
    """The record field an option that `option_progress` pruned failed on, `None` for a label
    kind it never prunes."""
    mine = player == active
    match label.get("action"):
        case "play_land":
            return "lands"
        case "cast":
            held = [
                f
                for f in ("creatures", "noncreatures", "spells")
                if label["face"] in getattr(rec, f)
            ]
            # A face in no list could be a creature or a spell: claiming one could wrongly
            # attribute a kill, so none is.
            return (held or ["-"])[-1] if mine else "other_spells"
        case "activate":
            return "activations" if mine else "other_activations"
    return "attackers" if "attackers" in label else "blocks" if "blocks" in label else None


def match_lines(graph: dict, rec: Recorded, lk: Lookups) -> Match:
    nodes = {n["id"]: n for n in graph["nodes"]}
    found: dict[tuple[Outcome, tuple[int, ...] | None], Line] = {}
    # Every consistent line that reaches a block declaration, whatever its end: the graph Task 4
    # searches first has the AI's blocks, so the real line's end may only match once the real
    # blocks are put in. The memo key includes the checkpoint, so none is skipped before it lands.
    checkpoints: dict[tuple[int, ...], None] = {}
    unfired: dict[tuple[int, ...] | None, None] = {}
    seen: set[tuple] = set()
    # Depth-first with an explicit stack, options pushed in reverse so the first path found is
    # Forge's order. The memo key leaves out the path: a merged node with the same progress has
    # the same future, which keeps stacked splits (payment variants) linear instead of exponential.
    root = fired_progress(graph["root_fired"], "expert", Progress(), rec, lk)
    stack: list[tuple[int, tuple[int, ...], Progress, bool, tuple[int, ...] | None]] = [
        (graph["root"], (), root, False, None)
    ]
    while stack:
        nid, path, used, attacked, checkpoint = stack.pop()
        if (key := (nid, used, attacked, checkpoint)) in seen:
            continue
        seen.add(key)
        if checkpoint is not None:
            checkpoints.setdefault(checkpoint)
        node = nodes[nid]
        state = node["state"]
        if node["kind"] == "end":
            if end_matches(state, used, attacked, rec):
                line = Line(outcome(state, lk), path, checkpoint)
                found.setdefault((line.outcome, checkpoint), line)
            elif end_matches(state, used, attacked, rec, triggers=False):
                unfired.setdefault(checkpoint)
            continue
        names = card_names(state)
        # A 3a graph is the expert's turn, and its nodes are the expert's decisions.
        player = node.get("player", "expert")
        for o in reversed(node["options"]):
            label = o["label"]
            step = option_progress(label, player, "expert", names, used, rec, lk)
            if step is None:
                continue
            step = fired_progress(o["fired"], "expert", step, rec, lk)
            now = attacked or "attackers" in label
            p = path + (o["index"],)
            child = nodes[o["child"]]
            # Attack triggers, casts and passes with something on the stack stay in the declare-
            # attackers step, so a line that acts before blocks gets its own block declaration.
            cp = checkpoint
            past = child["kind"] == "end" or child["phase"] in _PAST_ATTACKS
            if now and rec.attackers and cp is None and past:
                cp = p
            stack.append((o["child"], p, step, now, cp))

    return Match(tuple(found.values()), tuple(checkpoints), tuple(unfired))


# Phase -> the timing slot a play in it belongs to. Forge gives priority in a damage step only after
# that damage is dealt, which is why everything after blocks is three slots.
# Must agree with SLOTS in site/src/lib/text.ts.
SLOTS = {
    "MAIN1": "main1",
    "COMBAT_BEGIN": "before_blocks",
    "COMBAT_DECLARE_ATTACKERS": "before_blocks",
    "COMBAT_DECLARE_BLOCKERS": "blocks",
    "COMBAT_FIRST_STRIKE_DAMAGE": "first_strike",
    "COMBAT_DAMAGE": "after_damage",
    "COMBAT_END": "after_damage",
    "MAIN2": "main2",
    "END_OF_TURN": "end",
}
SLOT_ORDER = ("main1", "before_blocks", "blocks", "first_strike", "after_damage", "main2", "end")
# A play's identity: ("list", i, k), the k-th entry of `_lists(rec)[i]`; ("act", text, k), the k-th
# use of a logged activation text; or, with activations uncounted, ("act", card name, ability),
# which lumps a card's uses together (conservative: more uses only widen its slot set).
Play = tuple
Event = tuple[str, str]
# Nodes where a decision group ends: the next group starts with an option taken there.
_BOUNDARY = frozenset({"priority", "attackers", "end"})


def _play(label: dict, names: dict[int, str], before: Progress, after: Progress, rec: Recorded):
    """The `Play` an option is, or None for anything but a cast or an activation. Lands are never
    timed, so they get no key."""
    match label.get("action"):
        case "cast":
            i = next(
                i for i, (a, b) in enumerate(zip(before.lists, after.lists, strict=True)) if a != b
            )
            return ("list", i, before.lists[i])
        case "activate" if rec.activations is None:
            return ("act", names.get(label["card"], ""), label["ability"])
        case "activate":
            (text,) = Counter(after.acts) - Counter(before.acts)
            return ("act", text, before.acts.count(text))
    return None


def _take(
    node: dict, o: dict, used: Progress, names: dict, rec: Recorded, lk: Lookups
) -> tuple[Progress, Progress, tuple[Play, str] | None] | None:
    """`match_lines`' transition for option `o`: (progress after the choice, progress after its
    firings, the play with its slot or None), or None if no line through it fits."""
    label = o["label"]
    mid = option_progress(label, node.get("player", "expert"), "expert", names, used, rec, lk)
    if mid is None:
        return None
    after = fired_progress(o["fired"], "expert", mid, rec, lk)
    play = _play(label, names, used, mid, rec) if node["kind"] == "priority" else None
    phase: str = node["phase"]
    # A phase outside SLOTS keeps its own name as its slot, which is in no proven set's vocabulary.
    return mid, after, (play, SLOTS.get(phase, phase)) if play else None


def _firing_events(
    fired: list[dict], cur: Progress, rec: Recorded, lk: Lookups, first: dict[Event, int]
):
    """The log events of `fired`, taken one at a time: the text each firing newly credits to the
    active player, keyed by the firing's card. A card with two or more required trigger texts
    gives none, since a firing names its card, not which of its triggers fired."""
    required = set(rec.triggers or ())
    out = set()
    for f in fired:
        nxt = fired_progress([f], "expert", cur, rec, lk)
        card = view_name({"name": f["card"], "token": f.get("token")})
        # Every required text the card could own, logged or not: a firing credits them all, so
        # with two it can't say which trigger fired, and a text left out of the log as shared
        # would let the logged one be placed on a firing that was really the shared trigger.
        if len(required & _abilities(card, lk)[1]) < 2:
            out |= {k for t in Counter(nxt.trigs) - Counter(cur.trigs) if (k := (card, t)) in first}
        cur = nxt
    return out


def play_slots(
    graph: dict,
    rec: Recorded,
    lk: Lookups,
    outcomes: frozenset[Outcome],
    counts: Callable[[tuple[int, ...] | None], bool],
    ordered: bool = True,
) -> dict[Play, frozenset[str]]:
    """For each cast or activation, the timing slots it is taken in across every counted line.

    A line is counted when it ends on the record (the logged-trigger check left out, as for
    `Match.unfired`), with an outcome in `outcomes` and a checkpoint `counts` accepts, and, if
    `ordered`, no group of its firings contradicts the ability log. The walk takes `match_lines`'
    transitions. Its memo key also holds the order filter's `seen` events and open `group`; both
    are nearly functions of the progress, so the states stay linear in the graph.

    Two passes keep this linear on a 700-node graph: a forward pass records each memoised state's
    edges, then a backward pass marks the states that reach a counted end, and a play counts when
    its edge leads to a marked state. Enumerating paths would be exponential in stacked splits,
    and the memoised walk alone can't say which edges lie on a counted line.

    The order filter departs from forge-helper/README's "never edge by edge", and is safe because
    it never judges one edge. Simultaneous triggers the helper spreads over trigger_order, targets
    and payment edges fall in one decision group (from a priority option to the next priority,
    attackers or end node with an empty stack), and the events inside a group are unordered.
    A stack and the responses to it stay one group: 17Lands may log an ability when it resolves,
    which would put a pump cast in response to a trigger before that trigger. A group is judged
    whole, against the groups before it, and only on texts one card owns. A group that contradicts
    the log (an event whose every logged copy precedes one already seen) cuts the edge that closes
    it. If that cuts every line nothing is proven; it is never an error."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    # A cut needs an event whose every logged copy precedes something seen, so `last` judges and
    # `first` orders `latest`: 17Lands sometimes logs a trigger more often than it fired. A "may"
    # trigger goes on the stack before it is asked (forge-helper/README), so the graph can credit
    # a declined one at a firing other than the logged one; it is no evidence either way.
    first: dict[Event, int] = {}
    last: dict[Event, int] = {}
    for i, e in enumerate(rec.log or () if ordered else ()):
        if not re.search(r"\bmay\b", e[1]):
            first.setdefault(e, i)
            last[e] = i
    root = fired_progress(graph["root_fired"], "expert", Progress(), rec, lk)
    # `match_lines` names a checkpoint by the first path to reach its (node, progress, attacked,
    # checkpoint) state. The order filter splits such a state, and each half would name its own
    # path, which `lines.py` finds in no hypothesis. So the unfiltered walk, whose states are
    # exactly `match_lines`', names them once and the filtered walk reuses the names.
    canon: dict[tuple, tuple[int, ...]] = {}

    def walk(first: dict[Event, int]):
        # Firings before the first decision come before every group, so they only seed `seen`.
        # Without that, a text they credited again later (logged twice) would be checked.
        seeded = frozenset(_firing_events(graph["root_fired"], Progress(), rec, lk, first))
        start = (graph["root"], root, False, None, seeded, frozenset())
        edges: dict[tuple, list[tuple[tuple, tuple[Play, str] | None]]] = {}
        counted: list[tuple] = []
        stack: list[tuple[tuple, tuple[int, ...]]] = [(start, ())]
        while stack:
            state, path = stack.pop()
            if state in edges:
                continue
            nid, used, attacked, checkpoint, seen, group = state
            node = nodes[nid]
            out = edges[state] = []
            if node["kind"] == "end":
                view = node["state"]
                if (
                    end_matches(view, used, attacked, rec, triggers=False)
                    and outcome(view, lk) in outcomes
                    and counts(checkpoint)
                ):
                    counted.append(state)
                continue
            path = canon.setdefault((nid, used, attacked, checkpoint), path)
            names = card_names(node["state"])
            latest = max((first[e] for e in seen), default=-1)
            for o in reversed(node["options"]):
                step = _take(node, o, used, names, rec, lk)
                if step is None:
                    continue
                mid, after, play = step
                child = nodes[o["child"]]
                now = attacked or "attackers" in o["label"]
                p = path + (o["index"],)
                cp = checkpoint
                past = child["kind"] == "end" or child["phase"] in _PAST_ATTACKS
                if now and rec.attackers and cp is None and past:
                    cp = p
                events = set(group)
                if first:
                    events |= _firing_events(o["fired"], mid, rec, lk, first)
                    if mid.acts != used.acts:
                        (text,) = Counter(mid.acts) - Counter(used.acts)
                        if (key := (names.get(o["label"]["card"], ""), text)) in first:
                            events.add(key)
                nseen = seen
                if child["kind"] == "end" or (
                    child["kind"] in _BOUNDARY and not child["state"].get("stack")
                ):
                    if any(last[e] < latest for e in events - seen):
                        continue
                    nseen, events = seen | events, set()
                nxt = (o["child"], after, now, cp, nseen, frozenset(events))
                out.append((nxt, play))
                stack.append((nxt, p))
        return edges, counted

    edges, counted = walk({})
    if first:
        edges, counted = walk(first)

    back: dict[tuple, list[tuple]] = {}
    for state, es in edges.items():
        for nxt, _ in es:
            back.setdefault(nxt, []).append(state)
    marked, todo = set(counted), list(counted)
    while todo:
        for prev in back.get(todo.pop(), ()):
            if prev not in marked:
                marked.add(prev)
                todo.append(prev)
    found: dict[Play, set[str]] = {}
    for es in edges.values():
        for nxt, play in es:
            if play and nxt in marked:
                found.setdefault(play[0], set()).add(play[1])
    return {play: frozenset(slots) for play, slots in found.items()}


def path_plays(
    graph: dict, path: tuple[int, ...], rec: Recorded, lk: Lookups
) -> list[tuple[Play, str] | None]:
    """Per position of `path`, the `(play, slot)` that option is, or None if it is no cast or
    activation. Keyed as `play_slots` keys, so a pinned line's plays find their slot sets.
    The path must come from this graph and record; any other raises ValueError."""
    nodes = {n["id"]: n for n in graph["nodes"]}
    used = fired_progress(graph["root_fired"], "expert", Progress(), rec, lk)
    nid, out = graph["root"], []
    for index in path:
        node = nodes[nid]
        o = next(o for o in node["options"] if o["index"] == index)
        step = _take(node, o, used, card_names(node["state"]), rec, lk)
        if step is None:
            raise ValueError(f"path leaves the record at option {index} of node {nid}")
        _, used, play = step
        out.append(play)
        nid = o["child"]
    return out
