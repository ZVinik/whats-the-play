import json
from copy import deepcopy

import pytest
from wtp.oracle import OracleCard, OracleDb
from wtp.puzzle import (
    PuzzleError,
    _card_entry,
    _trim_view,
    _view_cards,
    add_held,
    apply_step,
    build_puzzle,
    encode_steps,
)

SECRETS = ("Secret Alpha", "Secret Beta", "Secret Gamma", "Secret Delta")


def _view_card(id: int, name: str, **extra) -> dict:
    return {"id": id, "name": name, "tapped": False, "sick": False, "counters": {},
            "damage": 0, "token": False, "keywords": [], **extra}  # fmt: skip


def _view(node_id: int) -> dict:
    # The expert's library holds card 41 (which the root's option names) and four more; the
    # opponent holds two hidden cards. Tokens: the oracle has "Soldier", not "Goblin".
    library = [_view_card(40, "Secret Alpha"), _view_card(41, "Lib Bear"),
               _view_card(42, "Secret Beta"), _view_card(43, "Secret Gamma"),
               _view_card(44, "Secret Delta")]  # fmt: skip
    return {
        "turn": 3, "phase": "MAIN1", "active": "expert", "stack": [], "combat": [],
        "expert": {"life": 20, "lands_played": 0, "pool": [], "command": [], "exile": [],
                   "graveyard": [], "library": library,
                   "hand": [_view_card(12, "Bear", abilities=["Vanilla text"])],
                   "battlefield": [
                       _view_card(20, "Soldier Token", token=True, abilities=["Soldier text"]),
                       _view_card(21, "Goblin Token", token=True, abilities=["Goblin text"])]},
        "opponent": {"life": 20, "lands_played": 0, "pool": [], "command": [], "exile": [],
                     "graveyard": [], "battlefield": [], "library": [],
                     "hand": [{"id": 30, "hidden": True}, {"id": 31, "hidden": True}]},
    }  # fmt: skip


def synthetic_graph() -> dict:
    """Four nodes: priority root (cast index 0, pass index 2), targets, and two ends."""

    def end(i):
        return {"id": i, "path": [], "kind": "end", "phase": "CLEANUP", "fingerprint": "ff",
                "state": _view(i), "options": []}  # fmt: skip

    root = {"id": 0, "path": [], "kind": "priority", "phase": "MAIN1", "fingerprint": "aa",
            "state": _view(0),
            "options": [
                {"label": {"action": "cast", "card": 12, "face": "Bear", "top": [41]},
                 "index": 0, "child": 1, "fired": []},
                {"label": {"action": "pass"}, "index": 2, "child": 3, "fired": []}]}  # fmt: skip
    targets = {"id": 1, "path": [0], "kind": "targets", "phase": "MAIN1", "fingerprint": "bb",
               "state": _view(1),
               "options": [{"label": {"action": "target", "targets": [20]}, "index": 0,
                            "child": 2, "fired": []}]}  # fmt: skip
    return {"status": "complete", "seed": 1, "root": 0, "root_options": 2, "root_fired": [],
            "nodes": [root, targets, end(2), end(3)]}  # fmt: skip


def synthetic_row() -> dict:
    return {"game_key": "GAMEKEY-17L", "turn": 3, "seed": 1, "path": [0, 0], "uncompared": [0],
            "held_up": ["Cast Bear"], "held_detail": "determined", "held_unpriced": [],
            "nodes": 4, "block_overrides": {}, "position": {}, "reason": "pinned"}  # fmt: skip


def synthetic_oracle(extra=()) -> OracleDb:
    def card(name, image_side, power, toughness, layout="normal"):
        url = f"https://cards.scryfall.io/normal/{image_side}/{name}.jpg"
        return OracleCard(name, "", "Creature", "", (), layout, (name,),
                          images=(url,), large_images=(url.replace("normal", "large"),),
                          face_power=(power,), face_toughness=(toughness,))  # fmt: skip

    return OracleDb([card("Bear", "front", "2", "2"), card("Lib Bear", "front", "3", "3"),
                     card("Soldier", "front", "1", "1", "token"),
                     # The oracle knows the unnamed library cards, as it does in real data, so
                     # only building `cards` from trimmed views keeps them out.
                     *(card(n, "front", "1", "1") for n in SECRETS), *extra])  # fmt: skip


def build(row=None, graph=None):
    return build_puzzle(
        row or synthetic_row(), graph or synthetic_graph(), synthetic_oracle(), "TST-001"
    )


def _keys(v):
    if isinstance(v, dict):
        for k, x in v.items():
            yield k
            yield from _keys(x)
    elif isinstance(v, list):
        for x in v:
            yield from _keys(x)


def test_puzzle_has_no_17lands_ids():
    puzzle = build()
    assert "GAMEKEY-17L" not in json.dumps(puzzle)
    assert not {"game_key", "fingerprint", "path"} & set(_keys(puzzle))
    assert list(puzzle) == [
        "format",
        "id",
        "seed",
        "root",
        "expert_path",
        "uncompared",
        "timing",
        "color_given",
        "held_up",
        "held_detail",
        "held_unpriced",
        "cards",
        "nodes",
    ]
    assert (puzzle["format"], puzzle["id"], puzzle["expert_path"]) == (2, "TST-001", [0, 0])


def test_library_trimmed_to_named_cards():
    root, targets = build()["nodes"][:2]
    assert root["state"]["expert"]["library_count"] == 5
    assert [c["id"] for c in root["state"]["expert"]["library"]] == [41]
    assert targets["state"]["expert"]["library_count"] == 5
    assert targets["state"]["expert"]["library"] == []
    text = json.dumps(build())
    assert not any(name in text for name in SECRETS)


def test_abilities_kept_only_on_text_cards():
    battlefield = build()["nodes"][0]["state"]["expert"]["battlefield"]
    soldier, goblin = battlefield
    assert "abilities" not in soldier  # the oracle has the Soldier token
    assert goblin["abilities"] == ["Goblin text"]
    assert "abilities" not in build()["nodes"][0]["state"]["expert"]["hand"][0]


def test_cards_cover_every_view_name():
    cards = build()["cards"]
    assert set(cards) == {"Bear", "Lib Bear", "Soldier Token"}
    assert not set(SECRETS) & set(cards)
    assert cards["Soldier Token"] == {
        "names": ["Soldier"],
        "faces": ["https://cards.scryfall.io/normal/front/Soldier.jpg"],
        "large": ["https://cards.scryfall.io/large/front/Soldier.jpg"],
        "power": ["1"], "toughness": ["1"],
            "keywords": [], "mana": [], "costs": [], "instant": [False],
    }  # fmt: skip


@pytest.mark.parametrize("path", [[0], [0, 1], [2, 0]])
def test_expert_path_must_reach_an_end(path):
    with pytest.raises(PuzzleError):
        build(row=synthetic_row() | {"path": path})


def test_options_keep_index_and_child():
    options = build()["nodes"][0]["options"]
    assert [(o["index"], o["child"]) for o in options] == [(0, 1), (2, 3)]
    assert options[0]["label"]["card"] == 12


def test_row_fields_come_through_unchanged():
    puzzle = build()
    assert (puzzle["uncompared"], puzzle["held_up"], puzzle["held_detail"]) == (
        [0],
        ["Cast Bear"],
        "determined",
    )
    assert puzzle["held_unpriced"] == []


def test_timing_copied_after_uncompared():
    timing = {"1": ["main1", "main2"]}
    puzzle = build({**synthetic_row(), "timing": timing})
    keys = list(puzzle)
    assert keys.index("timing") == keys.index("uncompared") + 1
    assert puzzle["timing"] == timing


def test_row_without_timing():
    assert build()["timing"] == {}


def test_building_leaves_the_graph_alone():
    graph = synthetic_graph()
    build(graph=graph)
    assert graph == synthetic_graph()


def test_add_held_sets_only_end_nodes():
    graph = synthetic_graph()
    puzzle = build_puzzle(synthetic_row(), graph, synthetic_oracle(), "TST-001")
    held = {0: (["Nope"], []), 2: (["Cast Bear"], []), 3: (["Cast Bear"], ["Mystery"])}
    assert add_held(puzzle, graph, held) is puzzle
    by_id = {n["id"]: n for n in puzzle["nodes"]}
    assert "held" not in by_id[0] and "held" not in by_id[1]
    assert by_id[2]["held"] == ["Cast Bear"] and "held_unpriced" not in by_id[2]
    assert by_id[3]["held_unpriced"] == ["Mystery"]
    # Unknown stays missing: [] would claim the user holds up nothing.
    puzzle = build_puzzle(synthetic_row(), graph, synthetic_oracle(), "TST-001")
    add_held(puzzle, graph, {2: None})
    assert all("held" not in n for n in puzzle["nodes"])


def _targets_with(*fired: list) -> dict:
    graph = synthetic_graph()
    node = graph["nodes"][1]
    template = node["options"][0]
    node["options"] = [template | {"index": i, "fired": f} for i, f in enumerate(fired)]
    return graph


BEARS = {"player": "expert", "card": "Bear"}


def test_choice_node_names_the_trigger_all_its_options_fired():
    node = build(graph=_targets_with([BEARS], [BEARS]))["nodes"][1]
    assert node["source"] == BEARS


def test_options_keep_their_firings_and_drop_empty_ones():
    token = BEARS | {"token": True}
    options = build(graph=_targets_with([BEARS, token], []))["nodes"][1]["options"]
    assert options[0]["fired"] == [BEARS, token]
    assert "fired" not in options[1]
    assert all("fired" not in o for o in build()["nodes"][0]["options"])


def test_token_flag_comes_through():
    token = BEARS | {"token": True}
    assert build(graph=_targets_with([token], [token, BEARS]))["nodes"][1]["source"] == token


@pytest.mark.parametrize(
    "fired",
    [
        ([BEARS], []),
        ([BEARS], [{"player": "opponent", "card": "Bear"}]),
    ],
)
def test_no_source_unless_every_option_shares_a_firing(fired):
    assert "source" not in build(graph=_targets_with(*fired))["nodes"][1]


def test_priority_nodes_get_no_source():
    graph = synthetic_graph()
    for o in graph["nodes"][0]["options"]:
        o["fired"] = [BEARS]
    assert "source" not in build(graph=graph)["nodes"][0]


def test_land_flag_follows_the_face_the_view_shows():
    def card(name, type_line, faces):
        return OracleCard(name, "", type_line, "", (), "normal", faces)

    oracle = OracleDb([
        card("Forest", "Basic Land — Forest", ("Forest",)),
        card("Bear", "Creature — Bear", ("Bear",)),
        card("Day // Night", "Creature — Scout // Land", ("Day", "Night")),
    ])  # fmt: skip

    def entry(name):
        found = _card_entry({"id": 1, "name": name}, oracle)
        assert found is not None
        return found

    assert entry("Forest")["land"] is True
    assert "land" not in entry("Bear")
    assert "land" not in entry("Day")
    assert entry("Night")["land"] is True


def test_entry_carries_keywords_mana_costs_and_instant_speed():
    def card(name, cost, type_line, text, keywords=()):
        return OracleCard(name, cost, type_line, text, keywords, "normal", (name,),
                          face_texts=(text,))  # fmt: skip

    oracle = OracleDb([
        card("Forest", "", "Basic Land — Forest", "({T}: Add {G}.)"),
        card("Dual", "", "Land", "Dual enters tapped.\n{T}: Add {B} or {R}."),
        card("Bird", "{1}{U}", "Creature — Bird", "Flying", ("Flying", "Flash")),
        card("Bear", "{1}{G}", "Creature — Bear", "", ()),
        OracleCard("Hero // Quest", "{1}{G}", "Creature — Elf // Instant — Adventure", "", (),
                   "adventure", ("Hero", "Quest"), face_texts=("", ""),
                   face_mana_costs=("{1}{G}", "{G}")),
    ])  # fmt: skip

    def entry(name):
        found = _card_entry({"id": 1, "name": name}, oracle)
        assert found is not None
        return found

    assert entry("Forest")["mana"] == ["{T}: Add {G}."]
    assert entry("Dual")["mana"] == ["{T}: Add {B} or {R}."]
    assert entry("Bear")["mana"] == [] and entry("Bear")["keywords"] == []
    assert entry("Bird")["keywords"] == ["Flying", "Flash"]
    assert entry("Bird")["instant"] == [True] and entry("Bear")["instant"] == [False]
    assert entry("Hero")["costs"] == ["{1}{G}", "{G}"]
    assert entry("Hero")["instant"] == [False, True]


def test_options_keep_the_blocks_and_targets_the_helper_recorded():
    graph = synthetic_graph()
    opt = graph["nodes"][0]["options"][0]
    opt["blocks"] = {"12": [30], "13": []}
    opt["targets"] = [20]
    kept = build(graph=graph)["nodes"][0]["options"]
    assert kept[0]["blocks"] == {"12": [30], "13": []}
    assert kept[0]["targets"] == [20]
    assert "blocks" not in kept[1] and "targets" not in kept[1]


def test_build_puzzle_marks_alike_options():
    def dwarf(name):
        return OracleCard(name, "{1}{R}", "Creature — Dwarf", f"{name} is a Dwarf.", (), "normal",
                          (name,), face_texts=(f"{name} is a Dwarf.",),
                          face_mana_costs=("{1}{R}",))  # fmt: skip

    oracle = synthetic_oracle([dwarf("Dwarf A"), dwarf("Dwarf B")])
    graph = synthetic_graph()
    targets = graph["nodes"][1]
    targets["state"]["opponent"]["battlefield"] = [
        _view_card(50, "Dwarf A", power="2", toughness="2"),
        _view_card(51, "Dwarf B", power="2", toughness="2"),
    ]
    targets["options"] = [
        {"label": {"action": "target", "targets": [i]}, "index": n, "child": 2, "fired": []}
        for n, i in enumerate((50, 51))
    ]
    puzzle = build_puzzle(synthetic_row(), graph, oracle, "TST-001")
    assert puzzle["nodes"][1]["alike"] == [[0, 1]]
    assert all("alike" not in n for n in puzzle["nodes"] if n["id"] != 1)


def test_counter_fallback_marks_the_end_guessed():
    assert build(synthetic_row() | {"detail": "counter_fallback:several"})["guessed"] == [
        "counter_target"
    ]
    assert "guessed" not in build(synthetic_row() | {"detail": "later_turns"})
    assert "guessed" not in build()


def _step(kind: str, view: dict, **extra) -> dict:
    return {"kind": kind, **extra, "view": view}


def _with(view: dict, **top) -> dict:
    return {**deepcopy(view), **top}


def _expected(view: dict, cards) -> dict:
    """What a stored step must decode to: the view trimmed as a node, abilities gone where `cards`
    has the name."""
    out = _trim_view(view, set())
    for c in _view_cards(out):
        if c.get("name") in cards:
            c.pop("abilities", None)
    return out


def _graph_with_steps(steps: list[dict]) -> dict:
    graph = synthetic_graph()
    graph["nodes"][0]["options"][0]["steps"] = steps
    return graph


def test_steps_round_trip():
    v0 = _view(0)
    cast = _with(v0, stack=[{"card": "Bear", "player": "expert"}])
    cast["expert"]["hand"] = []
    resolved = _with(cast, stack=[])
    resolved["expert"]["battlefield"].append(_view_card(12, "Bear", abilities=["Vanilla text"]))
    died = _with(resolved, phase="MAIN2")
    died["expert"]["graveyard"] = [died["expert"]["battlefield"].pop(0)]
    steps = [
        _step("cast", cast, player="expert", card=12),
        _step("resolve", resolved, card=12),
        _step("deaths", died, cards=[20]),
    ]
    puzzle = build(graph=_graph_with_steps(steps))
    node = puzzle["nodes"][0]
    stored = node["options"][0]["steps"]
    assert [(s["kind"], s.get("card"), s.get("player")) for s in stored] == [
        ("cast", 12, "expert"), ("resolve", 12, None), ("deaths", None, None)
    ]  # fmt: skip
    assert stored[2]["cards"] == [20] and all("view" not in s for s in stored)
    state = node["state"]
    for s, raw in zip(stored, steps, strict=True):
        state = apply_step(state, s)
        assert state == _expected(raw["view"], puzzle["cards"])
    assert "steps" not in node["options"][1]


def test_unchanged_card_is_its_id():
    # The helper's views carry the library; the stored diff is against trimmed ones.
    before, after = _trim_view(_view(0), set()), _view(0)
    after["expert"]["battlefield"][0]["tapped"] = True
    (stored,) = encode_steps(before, [_step("phase", after, phase="MAIN1")], set())
    battlefield = stored["diff"]["expert"]["battlefield"]
    assert battlefield[0] == after["expert"]["battlefield"][0] and battlefield[1] == 21
    assert stored["diff"] == {"expert": {"battlefield": battlefield}}


def test_a_card_that_changed_zone_is_still_its_id():
    before, after = _trim_view(_view(0), set()), _view(0)
    after["expert"]["graveyard"] = [after["expert"]["battlefield"].pop(0)]
    (stored,) = encode_steps(before, [_step("deaths", after, cards=[20])], set())
    assert stored["diff"]["expert"]["graveyard"] == [20]
    assert apply_step(before, stored) == _trim_view(after, set())


def test_step_views_are_trimmed():
    before = _trim_view(_view(0), set())
    before["expert"]["library"] = [_view_card(41, "Lib Bear")]
    before["expert"]["library_count"] = 0
    (stored,) = encode_steps(before, [_step("phase", _view(0), phase="DRAW")], set())
    assert stored["diff"]["expert"]["library_count"] == 5
    assert stored["diff"]["expert"]["library"] == []
    assert not any(name in json.dumps(stored) for name in SECRETS)


def test_hidden_cards_stay_hidden_in_steps():
    view = _view(0)
    view["opponent"]["hand"] = [{"id": 9, "hidden": True}]
    puzzle = build(graph=_graph_with_steps([_step("phase", view, phase="DRAW")]))
    (stored,) = puzzle["nodes"][0]["options"][0]["steps"]
    assert stored["diff"]["opponent"]["hand"] == [{"id": 9, "hidden": True}]
    assert set(puzzle["cards"]) == {"Bear", "Lib Bear", "Soldier Token"}


def test_abilities_dropped_in_steps():
    view = _view(0)
    view["expert"]["battlefield"] += [
        _view_card(22, "Bear", abilities=["Vanilla text"]),
        _view_card(23, "Goblin Token", token=True, abilities=["Goblin text"]),
    ]
    puzzle = build(graph=_graph_with_steps([_step("resolve", view, card=12)]))
    (stored,) = puzzle["nodes"][0]["options"][0]["steps"]
    _, _, bear, goblin = stored["diff"]["expert"]["battlefield"]
    assert "abilities" not in bear and goblin["abilities"] == ["Goblin text"]


def test_card_only_in_a_step_gets_an_entry():
    spirit = OracleCard("Spirit", "", "Creature", "", (), "token", ("Spirit",),
                        images=("https://cards.scryfall.io/normal/front/Spirit.jpg",),
                        large_images=("https://cards.scryfall.io/large/front/Spirit.jpg",),
                        face_power=("1",), face_toughness=("1",))  # fmt: skip
    made = _view(0)
    made["expert"]["battlefield"].append(_view_card(60, "Spirit Token", token=True))
    steps = [_step("resolve", made, card=12), _step("deaths", _view(0), cards=[60])]
    puzzle = build_puzzle(
        synthetic_row(), _graph_with_steps(steps), synthetic_oracle([spirit]), "TST-001"
    )
    assert "Spirit Token" in puzzle["cards"]
    assert "Spirit Token" not in json.dumps(puzzle["nodes"][0]["state"])


def test_root_steps():
    start = _view(0)
    start["phase"] = "UNTAP"
    start["expert"]["hand"][0]["abilities"] = ["Vanilla text"]
    upkeep = _with(start, phase="UPKEEP")
    steps = [_step("phase", upkeep, phase="UPKEEP")]
    puzzle = build(graph=synthetic_graph() | {"root_start": start, "root_steps": steps})
    assert puzzle["root_start"] == _expected(start, puzzle["cards"])
    (stored,) = puzzle["root_steps"]
    assert stored["phase"] == "UPKEEP" and stored["diff"] == {"phase": "UPKEEP"}
    assert apply_step(puzzle["root_start"], stored) == _expected(upkeep, puzzle["cards"])


def test_no_steps_no_fields():
    puzzle = build()
    assert puzzle["format"] == 2
    assert not {"steps", "root_start", "root_steps"} & set(_keys(puzzle))


def test_attack_at_is_copied_from_the_row_only_when_present():
    maps = [{"12": 9, "13": "player"}, {"12": "player", "13": 9}]
    assert build(synthetic_row() | {"attack_at": maps})["attack_at"] == maps
    assert "attack_at" not in build()
