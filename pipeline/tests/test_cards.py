from conftest import write_abilities_csv, write_cards_csv
from wtp import paths
from wtp.cards import AbilityDb, CardDb


def test_card_db_lookup(tmp_path):
    p = write_cards_csv(
        tmp_path / "cards.csv",
        [
            (1, "TST", "Forest", "basic", "Land - Forest", 0),
            (10, "TST", "Bear", "common", "Creature - Bear", 2),
            (20, "TTST", "Treasure", "token", "Artifact - Treasure", 0),
            (99, "OLD", "Other Set Card", "common", "Creature - Elf", 1),
        ],
    )
    db = CardDb.from_csv(p)
    treasure, bear = db.get(20), db.get(10)
    assert treasure is not None and bear is not None
    assert db.name(10) == "Bear"
    assert treasure.is_token is True
    assert bear.mana_value == 2
    assert db.get(12345) is None
    assert [c.name for c in db.set_cards("TST")] == ["Forest", "Bear"]


def test_ability_db_lookup(tmp_path):
    p = write_abilities_csv(
        tmp_path / "abilities.csv", [(205208, "Ferocious — put a +1/+1 counter on CARDNAME.")]
    )
    db = AbilityDb.from_csv(p)
    assert "+1/+1 counter" in (db.text(205208) or "")
    assert db.text(1) is None


def test_ability_symbols_normalized(tmp_path):
    # 17Lands writes {T} as {oT} and {2}{B} as {o2oB}; predicates expect Scryfall's notation.
    p = write_abilities_csv(
        tmp_path / "abilities.csv",
        [(1, "{oT}: Add {oRoR}."), (2, "{o1o(W/B)}, Sacrifice CARDNAME: Draw a card. {Cost}")],
    )
    db = AbilityDb.from_csv(p)
    assert db.text(1) == "{T}: Add {R}{R}."
    assert db.text(2) == "{1}{W/B}, Sacrifice CARDNAME: Draw a card. {Cost}"


def test_paths_layout(tmp_path):
    assert (
        paths.replay_file("TST", data_dir=tmp_path)
        == tmp_path / "raw" / "replay_data_public.TST.PremierDraft.csv.gz"
    )
    assert paths.oracle_file(data_dir=tmp_path).name == "scryfall-oracle-cards.jsonl.gz"
