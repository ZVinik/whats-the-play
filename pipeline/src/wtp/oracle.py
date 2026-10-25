"""Scryfall oracle data and the card-text predicates the tapped-out proof is built on.

The predicates read rules text, so they are conservative by construction: anything they can't
classify as harmless leaves the opponent "possibly able to act", and the filters reject the turn.
A predicate that errs the other way would let a puzzle claim the opponent was tapped out when it
wasn't, which is the one thing the spec forbids."""

import gzip
import json
import re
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
    )


class OracleDb:
    def __init__(self, cards: list[OracleCard]):
        # Full names win over face aliases. 17Lands names a permanent by its front face but a cast
        # Adventure by its adventure half, so every face must resolve to the whole card.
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


def is_nonland_mana_source(card: OracleCard) -> bool:
    return "Land" not in card.type_line and any(_is_mana_ability(e) for _, e in _activated(card))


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


def has_free_activated_ability(card: OracleCard, *, ignore_tap_abilities: bool) -> bool:
    for cost, effect in _activated(card):
        symbols = set(_SYMBOL.findall(cost))
        if _is_mana_ability(effect) or not symbols <= {"T", "Q"}:
            continue
        if ignore_tap_abilities and "T" in symbols:
            continue
        return True
    return False


def has_vigilance(card: OracleCard) -> bool:
    return "Vigilance" in card.keywords


def is_free_instant_speed(card: OracleCard) -> bool:
    return (
        card.mana_cost in ("", "{0}")
        and "Land" not in card.type_line
        and ("Instant" in card.type_line or "Flash" in card.keywords)
    )
