import pytest
from conftest import ORACLE_CARDS, write_oracle_jsonl
from wtp.oracle import (
    OracleCard,
    OracleDb,
    color_order,
    enters_tapped,
    has_free_activated_ability,
    has_vigilance,
    is_free_instant_speed,
    is_nonland_mana_source,
    makes_mana_on_trigger,
    mana_produced,
    treasures_created,
)


class Db:
    def __init__(self, tmp_path):
        self.db = OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", ORACLE_CARDS))

    def __call__(self, name: str) -> OracleCard:
        card = self.db.get(name)
        assert card is not None, name
        return card


def test_lookup_full_and_front_face(tmp_path):
    d = Db(tmp_path)
    assert d("Hero").name == "Hero // Quest"
    assert d("Hero // Quest").mana_cost == "{1}{W}"
    assert "Draw a card." in d("Hero").oracle_text
    assert d.db.get("Nope") is None


def test_art_cards_are_not_cards(tmp_path):
    # The art-series entry comes first in the fixture, as in Scryfall's file; it must neither
    # claim the face name nor be found at all.
    d = Db(tmp_path)
    assert d("Hero").layout == "adventure"
    assert d.db.get("Hero // Hero") is None
    treasure = OracleCard("Treasure", "", "Token Artifact", "", (), "token", ("Treasure",))
    assert OracleDb([treasure]).get("Treasure") == treasure


def test_jumpstart_front_cards_are_not_cards(tmp_path):
    # Scryfall's Jumpstart theme cards reuse real names; listed after the real card, one would
    # replace it by full name, and one named like a face would win over the face alias.
    def front(name: str) -> dict:
        return {"name": name, "layout": "front_card", "type_line": "Card",
                "oracle_text": "(Theme color: {R})", "keywords": []}  # fmt: skip

    cards = [*ORACLE_CARDS, front("Treasure"), front("Quest")]
    db = OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", cards))
    # The fixture's Treasure token has no layout, so it reads as normal.
    assert [c and c.layout for c in map(db.get, ["Treasure", "Quest"])] == ["normal", "adventure"]


def test_lookup_by_back_face(tmp_path):
    # 17Lands names an Adventure cast by its adventure half.
    assert Db(tmp_path)("Quest").name == "Hero // Quest"


def test_nonland_mana_source(tmp_path):
    d = Db(tmp_path)
    assert is_nonland_mana_source(d("Mana Elf"))
    assert is_nonland_mana_source(d("Treasure"))
    assert not is_nonland_mana_source(d("Forest"))
    assert not is_nonland_mana_source(d("Pump Bear"))


def test_enters_tapped(tmp_path):
    d = Db(tmp_path)
    assert enters_tapped(d("Tapland")) == "always"
    assert enters_tapped(d("Checkland")) == "conditional"
    assert enters_tapped(d("Painland")) == "conditional"
    assert enters_tapped(d("Forest")) == "never"


def test_free_activated_ability(tmp_path):
    d = Db(tmp_path)
    assert has_free_activated_ability(d("Sac Imp"), ignore_tap_abilities=False)
    assert has_free_activated_ability(d("Pinger"), ignore_tap_abilities=False)
    assert not has_free_activated_ability(d("Pinger"), ignore_tap_abilities=True)
    assert not has_free_activated_ability(d("Mana Elf"), ignore_tap_abilities=False)  # mana ability
    assert not has_free_activated_ability(d("Pump Bear"), ignore_tap_abilities=False)  # costs mana


def test_mana_filter_is_not_a_source(tmp_path):
    # Paying {1} to make one mana adds nothing when every land is tapped.
    assert not is_nonland_mana_source(Db(tmp_path)("Boulder"))


def test_own_turn_abilities_are_not_responses(tmp_path):
    d = Db(tmp_path)
    assert not has_free_activated_ability(d("Turn Hunter"), ignore_tap_abilities=False)
    assert not has_free_activated_ability(d("Sorcery Imp"), ignore_tap_abilities=False)


def test_granted_abilities_count(tmp_path):
    # Abilities granted in quotes are abilities the opponent can use, so they must not be missed.
    d = Db(tmp_path)
    assert is_nonland_mana_source(d("Elf Lord"))
    assert has_free_activated_ability(d("Sac Lord"), ignore_tap_abilities=False)


@pytest.mark.parametrize(
    "text,mana",
    [
        ("{T}: Add {G}.", 1),
        ("At the beginning of your first main phase, add {R}{R}.", 2),
        ("{T}: Add {W} or {U}.", 1),
        ("{T}: Add {W}, {U}, or {B}.", 1),
        ("{T}: Add {R}{G} or {C}.", 2),
        ("{T}, Sacrifice this artifact: Add one mana of any color.", 1),
        ("{T}: Add X mana of any one color, where X is this creature's power.", None),
        ("{T}: Add {C} for each Halfling you control.", None),
        ("Draw a card.", 0),
    ],
)
def test_mana_produced(text, mana):
    assert mana_produced(text) == mana


@pytest.mark.parametrize(
    "text,count",
    [
        ("When CARDNAME enters, create a Treasure token.", 1),
        ("Create two Treasure tokens.", 2),
        ("Create a Food token and a Treasure token.", 1),
        ("Create a Treasure token for each opponent you attacked.", None),
        ("Draw a card.", 0),
    ],
)
def test_treasures_created(text, count):
    assert treasures_created(text) == count


def test_vigilance_and_free_spells(tmp_path):
    d = Db(tmp_path)
    assert has_vigilance(d("Hawk"))
    assert is_free_instant_speed(d("Free Bolt"))
    assert not is_free_instant_speed(d("Pump Bear"))


def test_a_dies_trigger_that_adds_mana_counts():
    def card(text):
        return OracleCard("Tst Card", "{1}", "Creature", text, (), "normal", ("Tst Card",))

    assert makes_mana_on_trigger(card("When this creature dies, add {B}{B}."))
    assert makes_mana_on_trigger(card("Whenever a creature you control leaves, add {G}."))
    assert not makes_mana_on_trigger(card("When this creature enters, add {B}."))
    assert not makes_mana_on_trigger(card("When this creature dies, draw a card."))


def test_card_keeps_images_and_power(tmp_path):
    def entry(name, layout="normal", **extra):
        return {"name": name, "layout": layout, "type_line": "Creature", "oracle_text": "", **extra}

    def img(side):
        return {"normal": f"https://cards.scryfall.io/normal/{side}/x.jpg",
                "large": f"https://cards.scryfall.io/large/{side}/x.jpg"}  # fmt: skip

    cards = [
        entry("One", image_uris=img("front"), power="2", toughness="3"),
        entry("Flip // Flop", "transform", card_faces=[
            {"name": "Flip", "image_uris": img("front"), "power": "1", "toughness": "1"},
            {"name": "Flop", "image_uris": img("back"), "power": "4", "toughness": "4"}]),
        entry("Hero // Quest", "adventure", image_uris=img("front"), card_faces=[
            {"name": "Hero", "power": "2", "toughness": "2"}, {"name": "Quest"}]),
        entry("Bare"),
    ]  # fmt: skip
    db = OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", cards))

    def get(name: str) -> OracleCard:
        card = db.get(name)
        assert card is not None, name
        return card

    one, flip, hero, bare = map(get, ("One", "Flip", "Hero", "Bare"))
    assert one.images == ("https://cards.scryfall.io/normal/front/x.jpg",)
    assert one.large_images == ("https://cards.scryfall.io/large/front/x.jpg",)
    assert (one.face_power, one.face_toughness) == (("2",), ("3",))
    assert flip.images == tuple(
        f"https://cards.scryfall.io/normal/{s}/x.jpg" for s in ("front", "back")
    )
    assert flip.face_power == ("1", "4")
    assert len(hero.images) == 1 and hero.face_power == ("2", None)
    assert bare.images == bare.large_images == () and bare.face_power == (None,)


def test_face_mana_costs_per_face_else_the_entrys(tmp_path):
    cards = [
        {"name": "Hero // Quest", "layout": "adventure", "mana_cost": "{1}{G} // {G}",
         "card_faces": [{"name": "Hero", "mana_cost": "{1}{G}"},
                        {"name": "Quest", "mana_cost": "{G}"}]},
        {"name": "Plain", "layout": "normal", "mana_cost": "{2}"},
    ]  # fmt: skip
    db = OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", cards))
    assert db.get("Hero").face_mana_costs == ("{1}{G}", "{G}")  # type: ignore[union-attr]
    assert db.get("Plain").face_mana_costs == ("{2}",)  # type: ignore[union-attr]


def _spell(cost: str) -> OracleCard:
    return OracleCard("Tst Spell", cost, "Creature", "", (), "normal", ("Tst Spell",))


def _land(subtype: str, text: str = "") -> OracleCard:
    type_line = f"Basic Land \u2014 {subtype}" if subtype else "Land"
    return OracleCard(f"Tst {subtype or 'Land'}", "", type_line, text, (), "normal", ("Tst",))


def test_color_order_prefers_the_splash():
    # Green is cast more but has nine sources; the lone Swamp makes Black the scarcer color.
    cards = [_spell("{G}")] * 14 + [_spell("{B}")] * 3 + [_land("Forest")] * 9 + [_land("Swamp")]
    assert color_order({"Green", "Black"}, cards) == ["Black", "Green"]


def test_color_order_no_demand_last():
    cards = [_spell("{1}{G}"), _spell("{U}{U}"), _land("Forest")]
    assert color_order({"White", "Green", "Blue"}, cards) == ["Blue", "Green", "White"]
    assert color_order({"Red", "White"}, [_land("Forest")]) == ["White", "Red"]


def test_color_order_ties_more_demand_then_wubrg():
    # Red 2/(1+1) and Blue 4/(3+1) tie at 1, so the larger demand wins; equal demand goes to WUBRG.
    cards = [_spell("{R}")] * 2 + [_spell("{U}")] * 4 + [_land("Mountain")] + [_land("Island")] * 3
    assert color_order({"Red", "Blue"}, cards) == ["Blue", "Red"]
    assert color_order({"Red", "White", "Black"}, [_spell("{R}{W}{B}")]) == [
        "White",
        "Black",
        "Red",
    ]


def test_color_order_counts_hybrid_only_for_colors_the_deck_makes():
    # A W/G spell in a G/U deck is cast with Forests: it is no reason to choose White (user,
    # 2026-11-30), so with White's demand gone White goes last.
    cards = [_spell("{W/G}")] * 3 + [_spell("{U}"), _land("Forest"), _land("Island")]
    assert color_order({"White", "Green", "Blue"}, cards) == ["Green", "Blue", "White"]
    # With a source of neither color the symbol says nothing either way: it counts for both.
    assert color_order({"Blue", "Green"}, [_spell("{G/U}{G/U}")]) == ["Blue", "Green"]


def test_color_order_counts_other_lands_as_sources():
    cards = [_spell("{G}{G}"), _spell("{U}{U}"), _land("", "{T}: Add {U} or {B}.")]
    # Both colors have demand 2; Blue has a source, Green none.
    assert color_order({"Blue", "Green"}, cards) == ["Green", "Blue"]
    # The Room itself makes no fixed color, so it never counts as a source.
    room = _land("", "As this land enters, choose a color.\n{T}: Add one mana of the chosen color.")
    assert color_order({"Blue", "Green"}, [*cards, room]) == ["Green", "Blue"]


def test_card_keeps_its_token_parts(tmp_path):
    # Only `token` components: a meld or combo partner is a card, not something the card creates.
    cards = [
        {"name": "Maker", "type_line": "Sorcery", "oracle_text": "", "all_parts": [
            {"component": "combo_piece", "name": "Maker"},
            {"component": "token", "name": "Spirit"}, {"component": "token", "name": "Walker"}]},
        {"name": "Plain", "type_line": "Sorcery", "oracle_text": ""},
    ]  # fmt: skip
    db = OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", cards))
    assert (maker := db.get("Maker")) and maker.token_parts == ("Spirit", "Walker")
    assert (plain := db.get("Plain")) and plain.token_parts == ()
