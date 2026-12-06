from collections import Counter

from test_history import _fit, game, quiet_game
from wtp import evidence
from wtp.evidence import Kill, _choose, view_differences


def _board(*cards: dict) -> dict:
    side = {"battlefield": list(cards), "graveyard": [], "exile": []}
    return {"expert": side, "opponent": {"battlefield": [], "graveyard": [], "exile": []}}


def test_differs_returns_every_differing_aspect():
    bear = {"id": 1, "name": "Bear"}
    sword = {"id": 2, "name": "Short Sword"}
    a = _board(bear | {"counters": {"P1P1": 1}}, sword | {"attached_to": 1})
    b = _board(bear, sword)
    assert view_differences(a, b) == {"counters", "attachments"}
    assert view_differences(a, a) == {"other"}


def _kill(field: str, final=False) -> Kill:
    return Kill("no_match", "user", 4, field, final)


def _aspects(*names: str):
    return lambda killed, survivor: frozenset(names)


def test_choose_picks_the_one_survivor():
    fits = [_fit(False, [_kill("oppo_life")]), _fit()]
    assert _choose(fits, _aspects("counters")) == 1


def test_choose_unions_the_aspects():
    fits = [_fit(), _fit(False, [_kill("other_activations")])]
    assert _choose(fits, _aspects("power", "attachments")) == 0


def test_choose_rejects_an_unattributed_kill():
    fits = [_fit(False, [_kill("user_hand")]), _fit()]
    assert _choose(fits, _aspects("power")) == "unattributed:killed:no_match@user4:user_hand"


def test_kill_on_the_final_turn_needs_a_game_over_survivor():
    kill = _kill("oppo_life", final=True)
    assert _choose([_fit(False, [kill]), _fit(over=False)], _aspects("power")) == "final_turn@user4"
    assert _choose([_fit(False, [kill]), _fit(over=True)], _aspects("power")) == 1


def test_choose_reports_none_and_several():
    assert _choose([_fit(False, [_kill("oppo_life")])] * 2, _aspects("power")) == "none"
    assert _choose([_fit(), _fit()], _aspects("power")) == "several"
    assert (
        _choose([_fit(), _fit(None, why="too_large@oppo4")], _aspects("power")) == "too_large@oppo4"
    )


def test_an_opponents_room_uses_the_cards_seen_of_theirs(lk, tmp_path):
    life = {f"{t}_eot_{who}_life": "20.0" for t in ("oppo_turn_1", "user_turn_2", "oppo_turn_2")
            for who in ("user", "oppo")}  # fmt: skip
    g = game(
        tmp_path,
        **life,
        oppo_turn_1_lands_played="2",
        oppo_turn_1_creatures_cast="10",
        oppo_turn_1_oppo_instants_sorceries_cast="15",
        oppo_turn_1_eot_oppo_lands_in_play="2|2",
        oppo_turn_1_eot_oppo_creatures_in_play="10",
        user_turn_2_eot_oppo_lands_in_play="2|2",
        user_turn_2_eot_oppo_creatures_in_play="10",
        # After puzzle turn 2: not yet seen.
        oppo_turn_2_creatures_cast="11",
        oppo_turn_2_eot_oppo_creatures_in_play="10|11",
    )
    names = Counter(c.name for c in evidence.seen_cards(g, 2, lk))
    assert names == Counter(Swamp=2, Bear=1, Tapper=1)


def test_roots_group_only_when_a_color_tells_them_apart():
    def root(color: str | None) -> tuple[dict, dict, list[int]]:
        land = {"id": 1, "name": "Forest", **({"chosen_colors": [color]} if color else {})}
        return {}, {"expert": {"battlefield": [land]}, "opponent": {"battlefield": []}}, []

    roots = {"a": root("Green"), "b": root("Black"), "c": root("Green"), "d": root(None)}
    # The second Green has a view the first one's group already holds: its own group.
    assert evidence.root_groups(roots) == [[0, 1, 3], [2]]


def test_a_placed_card_acts_by_its_players_cards(lk, tmp_path):
    def view(expert: int, opponent: int) -> dict:
        def player(hidden: int) -> dict:
            return {"graveyard": [{"id": 1, "hidden": True}] * hidden,
                    "library": [{"id": 2, "name": "Bear", "sampled": True}]}  # fmt: skip

        return {"expert": player(expert), "opponent": player(opponent)}

    # The opponent cast an Echo Bolt, so their unseen card may be another.
    g = quiet_game(tmp_path, oppo_turn_1_oppo_instants_sorceries_cast="22")
    assert evidence.placed_can_act(g, 2, [view(0, 0), view(0, 1)], lk)
    assert not evidence.placed_can_act(g, 2, [view(0, 0), view(1, 0)], lk)
    assert not evidence.placed_can_act(quiet_game(tmp_path), 2, [view(0, 0), view(0, 1)], lk)


def test_roots_whose_colors_and_placements_vary_together_group_by_what_they_show():
    def root(color: str, hidden: int = 0, known: int = 0) -> tuple[dict, dict, list[int]]:
        land = {"id": 1, "name": "Forest", "chosen_colors": [color]}
        grave = [{"id": 90 + k, "hidden": True} for k in range(hidden)]
        grave += [{"id": 80 + k, "name": "Hawk"} for k in range(known)]
        expert = {"battlefield": [land], "graveyard": grave}
        return {}, {"expert": expert, "opponent": {"battlefield": []}}, []

    roots = {
        "a": root("Green"),
        "b": root("Black"),
        "c": root("Green", hidden=1),
        "d": root("Black", hidden=1),
        # The same view as "a": its own group, as with colors alone.
        "e": root("Green"),
        # A known graveyard card is a fact, never an unseen placement.
        "f": root("Green", known=1),
    }
    assert evidence.root_groups(roots) == [[0, 1, 2, 3], [4], [5]]
    # Without placements only colors group: the hidden card tells "c" and "d" from "a" and "b".
    assert evidence.root_groups(roots, placed=False) == [[0, 1], [4], [2, 3], [5]]


def test_an_unseen_placement_that_shifts_known_cards_ids_still_groups():
    # Forge numbers cards in zone order, so an unseen card milled into the graveyard in one root
    # gives the known Hawk after it another ID than the root that left the card in the library.
    def root(grave: list[dict], library: list[dict]) -> tuple[dict, dict, list[int]]:
        expert = {"battlefield": [], "graveyard": grave, "library": library}
        return {}, {"expert": expert, "opponent": {"battlefield": []}}, []

    roots = {
        "kept": root([{"id": 80, "name": "Hawk"}], [{"id": 81, "hidden": True}]),
        "milled": root([{"id": 80, "hidden": True}, {"id": 81, "name": "Hawk"}], []),
    }
    assert evidence.root_groups(roots) == [[0, 1]]


def test_only_the_first_varying_land_is_the_room(lk, tmp_path):
    def root(a: str, b: str) -> tuple[dict, dict]:
        bf = [
            {"id": 1, "name": "Forest", "chosen_colors": [a.lower()]},
            {"id": 2, "name": "Forest", "chosen_colors": [b.lower()]},
        ]
        view = {"expert": {"battlefield": bf}, "opponent": {"battlefield": []}}
        return {"start": (a, b)}, view

    roots = [root("Green", "White"), root("Black", "White"), root("Black", "Blue")]
    found = evidence.colors_of_roots(quiet_game(tmp_path), 2, roots, [0, 1, 2], lk)
    # Land 1 decides the colors, and each color keeps the first start that has it.
    assert sorted((c, p["start"]) for c, p in found) == [
        ("Black", ("Black", "White")), ("Green", ("Green", "White")),
    ]  # fmt: skip
