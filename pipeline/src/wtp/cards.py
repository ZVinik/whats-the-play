"""17Lands' card and ability tables. Replay rows name cards by Arena ID and abilities by ability ID;
these map them to names (the join key into Scryfall's oracle data) and rules text."""

import csv
import re
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CardInfo:
    arena_id: int
    name: str
    expansion: str
    rarity: str
    types: str
    mana_value: int

    @property
    def is_token(self) -> bool:
        return self.rarity == "token"


class CardDb:
    def __init__(self, cards: dict[int, CardInfo]):
        self._cards = cards

    @classmethod
    def from_csv(cls, path: Path) -> "CardDb":
        with path.open(newline="", encoding="utf-8") as f:
            cards = {
                int(r["id"]): CardInfo(
                    arena_id=int(r["id"]),
                    name=r["name"],
                    expansion=r["expansion"],
                    rarity=r["rarity"],
                    types=r["types"],
                    mana_value=int(float(r["mana_value"] or 0)),
                )
                for r in csv.DictReader(f)
            }
        return cls(cards)

    def get(self, arena_id: int) -> CardInfo | None:
        return self._cards.get(arena_id)

    def name(self, arena_id: int) -> str | None:
        card = self._cards.get(arena_id)
        return card.name if card else None

    def set_cards(self, set_code: str) -> list[CardInfo]:
        return [c for c in self._cards.values() if c.expansion == set_code and not c.is_token]


# 17Lands writes a run of mana symbols as one brace group of `o`-prefixed tokens: {o2oB} for
# {2}{B}, {o(W/B)} for {W/B}. Every predicate matches Scryfall's notation, so convert at load.
_GROUP = re.compile(r"\{((?:o(?:\([^)]*\)|[^o}(]+))+)\}")
_TOKEN = re.compile(r"o(?:\(([^)]*)\)|([^o}(]+))")


def _scryfall_symbols(text: str) -> str:
    return _GROUP.sub(
        lambda m: "".join(f"{{{a or b}}}" for a, b in _TOKEN.findall(m.group(1))), text
    )


class AbilityDb:
    def __init__(self, texts: dict[int, str]):
        self._texts = texts

    @classmethod
    def from_csv(cls, path: Path) -> "AbilityDb":
        with path.open(newline="", encoding="utf-8") as f:
            return cls({int(r["id"]): _scryfall_symbols(r["text"]) for r in csv.DictReader(f)})

    def text(self, ability_id: int) -> str | None:
        return self._texts.get(ability_id)
