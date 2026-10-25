"""Synthetic fixture builders. Tests never read data/; every file here is written in the shape the
real 17Lands and Scryfall downloads have, so the parsers are exercised on the formats they meet."""

import csv
from pathlib import Path


def write_cards_csv(path: Path, rows: list[tuple[int, str, str, str, str, int]]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "id",
                "expansion",
                "name",
                "rarity",
                "color_identity",
                "mana_value",
                "types",
                "is_booster",
            ]
        )
        for arena_id, expansion, name, rarity, types, mana_value in rows:
            w.writerow([arena_id, expansion, name, rarity, "", f"{mana_value}.0", types, "True"])
    return path


def write_abilities_csv(path: Path, rows: list[tuple[int, str]]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "text"])
        w.writerows(rows)
    return path
