"""Scryfall oracle data and the card-text predicates the tapped-out proof is built on.

The predicates read rules text, so they are conservative by construction: anything they can't
classify as harmless leaves the opponent "possibly able to act", and the filters reject the turn.
A predicate that errs the other way would let a puzzle claim the opponent was tapped out when it
wasn't, which is the one thing the spec forbids."""

import gzip
import json
import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal


@dataclass(frozen=True)
class OracleCard:
    name: str
    mana_cost: str
    type_line: str
    oracle_text: str
    keywords: tuple[str, ...]
    layout: str
    faces: tuple[str, ...]
    # Per face, in `faces` order: a cast names its face, so the text it carries is that face's.
    face_texts: tuple[str, ...] = ()
    # Scryfall's `normal` and `large` images, one per face when the faces have their own (transform,
    # modal DFC), else the one top-level image (adventure, split, flip). The site shows these.
    images: tuple[str, ...] = ()
    large_images: tuple[str, ...] = ()
    face_power: tuple[str | None, ...] = ()
    face_toughness: tuple[str | None, ...] = ()
    # Per face, unlike `mana_cost` (the front face's, which the tapped-out filters read).
    face_mana_costs: tuple[str, ...] = ()
    # Names of the tokens the card can create (Scryfall's all_parts, component "token"). A token
    # that leaves the battlefield the turn it is made (a planeswalker at 0 loyalty) is on no
    # end-of-turn list, so its logged abilities find their owner through the card that made it.
    token_parts: tuple[str, ...] = ()


def _images(entry: dict, faces: list[dict], size: str) -> tuple[str, ...]:
    if faces != [entry] and all("image_uris" in f for f in faces):
        return tuple(f["image_uris"].get(size, "") for f in faces)
    uri = entry.get("image_uris", {}).get(size)
    return (uri,) if uri else ()


def _card(entry: dict) -> OracleCard:
    # Multi-face entries carry a combined top-level cost ("{1}{W} // {W}"); the front face's is
    # the one that matters for casting from hand.
    faces = entry.get("card_faces") or [entry]
    return OracleCard(
        name=entry["name"],
        mana_cost=faces[0].get("mana_cost", ""),
        type_line=entry.get("type_line", ""),
        oracle_text="\n".join(f.get("oracle_text", "") for f in faces),
        keywords=tuple(entry.get("keywords", ())),
        layout=entry.get("layout", "normal"),
        faces=tuple(f.get("name", entry["name"]) for f in faces),
        face_texts=tuple(f.get("oracle_text", "") for f in faces),
        images=_images(entry, faces, "normal"),
        large_images=_images(entry, faces, "large"),
        face_power=tuple(f.get("power") for f in faces),
        face_toughness=tuple(f.get("toughness") for f in faces),
        face_mana_costs=tuple(f.get("mana_cost", "") for f in faces),
        token_parts=tuple(
            p["name"] for p in entry.get("all_parts", ()) if p.get("component") == "token"
        ),
    )


# Scryfall entries that are not game cards. An art card or a Jumpstart theme card (front_card)
# shares its names with real cards and can come before or after them in the file, so kept, it
# would claim their names. Tokens stay, double-faced ones too: the filters read Treasure's text.
# reversible_card stays: its faces are whole printed cards, so its "A // A" name could at worst
# claim a face alias, which rejects the turn as an unverified layout rather than hiding the card.
_NOT_GAME_CARDS = frozenset({"art_series", "front_card", "vanguard", "scheme", "planar", "emblem"})


class OracleDb:
    def __init__(self, cards: list[OracleCard]):
        # Full names win over face aliases. 17Lands names a permanent by its front face but a cast
        # Adventure by its adventure half, so every face must resolve to the whole card.
        cards = [c for c in cards if c.layout not in _NOT_GAME_CARDS]
        self._by_name = {c.name: c for c in cards}
        for c in cards:
            for face in c.name.split(" // "):
                self._by_name.setdefault(face, c)

    @classmethod
    def from_jsonl_gz(cls, path: Path) -> "OracleDb":
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return cls([_card(json.loads(line)) for line in f if line.strip()])

    def get(self, name: str) -> OracleCard | None:
        return self._by_name.get(name)


_REMINDER = re.compile(r"\([^)]*\)")
_SYMBOL = re.compile(r"\{([^}]*)\}")
_LOYALTY = re.compile(r"[+−-]?\d+")


_QUOTED = re.compile(r'"([^"]*)"')


def _activated(card: OracleCard) -> list[tuple[str, str]]:
    """(cost, effect) for each activated ability, including ones the card grants in quotes
    ('Elves you control have "{T}: Add {G}."'): the opponent can use those too."""
    out = []
    text = _REMINDER.sub("", card.oracle_text)
    for line in text.splitlines() + _QUOTED.findall(text):
        cost, colon, effect = line.partition(":")
        cost = cost.strip()
        if colon and cost and '"' not in cost and not _LOYALTY.fullmatch(cost):
            out.append((cost, effect.strip()))
    return out


def _is_mana_ability(effect: str) -> bool:
    return effect.startswith("Add")


def _free(cost: str) -> bool:
    # {0} and energy {E} cost no mana either.
    return set(_SYMBOL.findall(cost)) <= {"T", "Q", "0", "E"}


def _on_opponents_turn(effect: str) -> bool:
    return not re.search(r"activate only (during your turn|as a sorcery)", effect, re.IGNORECASE)


def is_nonland_mana_source(card: OracleCard) -> bool:
    # A mana ability that costs mana (Giant's Boulder: "{1}, {T}: Add one mana") only converts
    # mana, so with every land tapped it has nothing to convert.
    return "Land" not in card.type_line and any(
        _is_mana_ability(e) and _free(c) for c, e in _activated(card)
    )


def enters_tapped(card: OracleCard) -> Literal["always", "never", "conditional"]:
    sentences = [
        s
        for s in re.split(r"[.\n]", card.oracle_text.lower())
        if "enters tapped" in s or "enters the battlefield tapped" in s
    ]
    if not sentences:
        return "never"
    if any("unless" in s or re.search(r"\bif\b", s) for s in sentences):
        return "conditional"
    return "always"


_COLORS = {"W": "White", "U": "Blue", "B": "Black", "R": "Red", "G": "Green"}
_BASIC_TYPES = {"Plains": "W", "Island": "U", "Swamp": "B", "Mountain": "R", "Forest": "G"}


def color_order(colors: Iterable[str], cards: Iterable[OracleCard]) -> list[str]:
    """`colors` from the one a player most likely chose to the least, for a land that lets them
    pick (Room of Refuge): the pipeline tries them in this order and keeps the first under which
    the expert's recorded line fits, so only the order of the rest ever shows.

    A color's score is demand / (sources + 1): its mana symbols among the nonland `cards` over the
    lands among them that make it, so a splash with one source
    outranks a main color with nine. Colors nothing in the deck needs go last, the Room itself is
    no source (it makes only the chosen color), and ties go to more demand, then WUBRG.
    A hybrid symbol counts for those of its colors the deck has a source of, or for all of them
    if none: a W/G spell in a G/U deck is cast with Forests, no reason to choose White
    (user, 2026-11-30)."""
    demand, sources, hybrid = Counter[str](), Counter[str](), list[set[str]]()
    for c in cards:
        if "Land" in c.type_line:
            made = {_BASIC_TYPES[t] for t in c.type_line.split() if t in _BASIC_TYPES}
            for _, effect in _activated(c):
                if _is_mana_ability(effect):
                    made |= {s for s in _SYMBOL.findall(effect) if s in _COLORS}
                    if "any color" in effect:
                        made |= set(_COLORS)
            sources.update(made)
        else:
            for symbol in _SYMBOL.findall(c.mana_cost):
                hybrid.append({p for p in symbol.split("/") if p in _COLORS})
    for parts in hybrid:
        demand.update({p for p in parts if sources[p]} or parts)
    wanted = {k for k, name in _COLORS.items() if name in set(colors)}
    scored = [
        (-demand[k] / (sources[k] + 1) if demand[k] else 1, -demand[k], i, _COLORS[k])
        for i, k in enumerate(_COLORS)
        if k in wanted
    ]
    return [name for *_, name in sorted(scored)]


def has_free_activated_ability(card: OracleCard, *, ignore_tap_abilities: bool) -> bool:
    # Crew has no colon once its reminder text is gone, but it is a free activated ability:
    # the opponent can crew to block, a decision beyond blocks (spec, Puzzle selection 2).
    if "Crew" in card.keywords:
        return True
    for cost, effect in _activated(card):
        if _is_mana_ability(effect) or not _free(cost) or not _on_opponents_turn(effect):
            continue
        if ignore_tap_abilities and "{T}" in cost:
            continue
        return True
    return False


_NUMBERS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
_UNBOUNDED = re.compile(r"\bx\b|for each|equal to|that much|an amount", re.IGNORECASE)


def mana_produced(text: str) -> int | None:
    """Mana made by the "add" clauses in `text`; None when the amount isn't a fixed number.
    Of alternatives ("add {W}, {U}, or {B}") the largest counts."""
    total = 0
    for m in re.finditer(r"\badd\b([^.]*)", text, re.IGNORECASE):
        clause = m.group(1).strip()
        symbols = _SYMBOL.findall(clause)
        word = re.match(r"(\w+) mana\b", clause)
        if not symbols and not word:
            continue  # "add" in some other sense
        if _UNBOUNDED.search(clause):
            return None
        if symbols:
            options = re.split(r",?\s+or\s+|,\s*", clause)
            total += max(len(_SYMBOL.findall(o)) for o in options)
        elif word and (k := _NUMBERS.get(word.group(1).lower())) is not None:
            total += k
        else:
            return None
    return total


def treasures_created(text: str) -> int | None:
    total = 0
    for sentence in re.split(r"[.\n]", text):
        if not re.search(r"\bcreate\b", sentence, re.IGNORECASE):
            continue
        for m in re.finditer(r"\b(\w+)(?: tapped)? treasure tokens?\b", sentence, re.IGNORECASE):
            k = _NUMBERS.get(m.group(1).lower())
            if k is None or _UNBOUNDED.search(sentence):
                return None
            total += k
    return total


def grants_mana_ability(card: OracleCard) -> bool:
    """Whether the card gives other permanents a mana ability ('Elves you control have
    "{T}: Add {G}."'), which they can use whether or not the granter is summoning sick."""
    return any(
        _is_mana_ability(effect.strip())
        # Reminder text is dropped: a Treasure's "(It's an artifact with "{T}, ...: Add ...")"
        # describes the token, not an ability given to anything.
        for _, colon, effect in (
            q.partition(":") for q in _QUOTED.findall(_REMINDER.sub("", card.oracle_text))
        )
        if colon
    )


def makes_mana_on_trigger(card: OracleCard) -> bool:
    """Whether a repeatable trigger adds mana or makes a Treasure, possibly on another
    player's turn ("Whenever an opponent draws ..., create a Treasure token")."""
    for sentence in re.split(r"[.\n]", card.oracle_text.lower()):
        s = sentence.strip()
        if re.match(
            r"(whenever|at the beginning of each|when [^,]*\b(?:dies|leaves))\b", s
        ) and re.search(r"\badds?\b[^.]*(?:\{|\bmana\b)|\bcreate\b[^.]*\btreasure\b", s):
            return True
    return False


def grants_haste(card: OracleCard) -> bool:
    # Haste for other creatures; a card's haste for itself is has_haste's business.
    return bool(
        re.search(
            r"\b(?:other creatures|creatures you control|each creature)\b[^.]*\bhaste\b",
            card.oracle_text,
            re.I,
        )
    )


def mana_output(card: OracleCard) -> int | None:
    """Upper bound on mana one copy of a permanent can make in a turn; None if unbounded, as
    when a mana ability has no {T} or {Q} in its cost and so can be activated repeatedly."""
    total = 0
    for cost, effect in _activated(card):
        if not _is_mana_ability(effect):
            continue
        made = mana_produced("Add " + effect.removeprefix("Add"))
        if made is None or not re.search(r"\{[TQ]\}", cost):
            return None
        total += made
    return total


def land_mana(card: OracleCard) -> int | None:
    """Mana one tap of a land makes. Basic lands' abilities are reminder text, which `_activated`
    drops, so a land with no parsed mana ability makes one."""
    outputs = [
        mana_produced("Add " + e.removeprefix("Add"))
        for _, e in _activated(card)
        if _is_mana_ability(e)
    ]
    if any(o is None for o in outputs):
        return None
    return max([1, *[o for o in outputs if o is not None]])


def has_haste(card: OracleCard) -> bool:
    # Any mention counts ("has haste as long as you control another Goblin"): conservative.
    return "Haste" in card.keywords or "haste" in card.oracle_text.lower()


def has_response_ability(card: OracleCard) -> bool:
    """A non-mana activated ability usable on the opponent's turn, at any cost."""
    return any(not _is_mana_ability(e) and _on_opponents_turn(e) for _, e in _activated(card))


def has_vigilance(card: OracleCard) -> bool:
    return "Vigilance" in card.keywords


def is_free_instant_speed(card: OracleCard) -> bool:
    return (
        card.mana_cost in ("", "{0}")
        and "Land" not in card.type_line
        and ("Instant" in card.type_line or "Flash" in card.keywords)
    )
