"""Puzzle files (docs/puzzle-format.md): a pinned expert-lines row and its graph, trimmed to
what the site may show. The site is a static page that holds the whole file, so anything left in
it is public: the opponent's hidden cards stay IDs only, and a library card appears only when an
option of the node names it (a look-at-top choice)."""

import re
from copy import deepcopy

from wtp.grade import alike_groups
from wtp.lines import label_ids
from wtp.matching import view_name
from wtp.oracle import _REMINDER, OracleDb

# Graph bookkeeping that would identify a position in the pipeline's data, not the puzzle.
_DROPPED_NODE_KEYS = ("path", "fingerprint")


class PuzzleError(Exception):
    pass


def _walk_path(row: dict, graph: dict) -> None:
    nodes = {n["id"]: n for n in graph["nodes"]}
    node = nodes[graph["root"]]
    for index in row["path"]:
        child = next((o["child"] for o in node["options"] if o["index"] == index), None)
        if child is None:
            raise PuzzleError(f"{row['path']}: no option {index} at node {node['id']}")
        node = nodes[child]
    if node["kind"] != "end":
        raise PuzzleError(f"{row['path']} stops at a {node['kind']} node, not an end")


def _trim_view(view: dict, named: set[int]) -> dict:
    out = deepcopy(view)  # the caller's graph keeps its cards: `abilities` is popped later
    for side in ("expert", "opponent"):
        s = out[side]
        library = s.get("library", [])
        s["library_count"] = len(library)
        s["library"] = [c for c in library if c["id"] in named]
    return out


def _view_cards(view: dict):
    for side in ("expert", "opponent"):
        for zone in ("hand", "battlefield", "graveyard", "exile", "library"):
            yield from view[side].get(zone, ())


_MANA_ABILITY = re.compile(r'[^:"]*\{T\}[^:"]*:\s*Add\b')


def _mana_lines(text: str) -> list[str]:
    # A basic land's ability is only reminder text, wrapped whole in parentheses; elsewhere
    # reminders trail real text and are cut.
    lines = [
        line[1:-1]
        if line.startswith("(") and line.endswith(")")
        else _REMINDER.sub("", line).strip()
        for line in text.splitlines()
    ]
    return [line for line in lines if _MANA_ABILITY.match(line)]


def _card_entry(view_card: dict, oracle: OracleDb) -> dict | None:
    card = oracle.get(view_name(view_card))
    if card is None:
        return None
    entry = {"names": list(card.faces), "faces": list(card.images),
             "large": list(card.large_images), "power": list(card.face_power),
             "toughness": list(card.face_toughness)}  # fmt: skip
    # The site can't tell a land from the view (no types), and needs it to ignore which land paid.
    # A token's name isn't a face name, so it falls back to the first face.
    parts = card.type_line.split(" // ")
    face = card.faces.index(view_card.get("name")) if view_card.get("name") in card.faces else 0
    if "Land" in parts[min(face, len(parts) - 1)]:
        entry["land"] = True
    # Printed keywords let the site show only granted ones (the view can't tell them apart). Mana
    # comes from the text: Forge asks about payment only when the ways to pay differ.
    entry["keywords"] = list(card.keywords)
    entry["mana"] = [m for t in card.face_texts for m in _mana_lines(t)]
    entry["costs"] = list(card.face_mana_costs)
    entry["instant"] = [
        "Instant" in parts[min(i, len(parts) - 1)] or "Flash" in card.keywords
        for i in range(len(card.faces))
    ]
    return entry


def _source(node: dict) -> dict | None:
    """The trigger a choice node belongs to, for the site's prompt. A firing is reported on the edge
    where the trigger reaches the stack, so on a resolution choice (an enters trigger's target)
    every option carries it; otherwise the choice isn't known to belong to a trigger."""
    if node["kind"] == "priority" or not node["options"]:
        return None
    firsts = [o["fired"][0] if o.get("fired") else None for o in node["options"]]
    return firsts[0] if firsts[0] and all(f == firsts[0] for f in firsts) else None


def build_puzzle(row: dict, graph: dict, oracle: OracleDb, puzzle_id: str) -> dict:
    _walk_path(row, graph)
    nodes = []
    for n in graph["nodes"]:
        named = set().union(*(label_ids(o["label"]) for o in n["options"]))
        node = {k: v for k, v in n.items() if k not in _DROPPED_NODE_KEYS}
        node["state"] = _trim_view(n["state"], named)
        # Empty firings are left off so most options stay small; "What happened" lists the rest.
        node["options"] = [{k: v for k, v in o.items() if k != "fired" or v} for o in n["options"]]
        if source := _source(n):
            node["source"] = source
        # From the untrimmed node: the groups compare the full views, which trimming cuts down.
        if alike := alike_groups(n, oracle):
            node["alike"] = alike
        nodes.append(node)

    # Built from the trimmed views, so a library card nothing names never gets an entry.
    cards: dict[str, dict] = {}
    for n in nodes:
        for c in _view_cards(n["state"]):
            name = c.get("name")
            if name and name not in cards and (entry := _card_entry(c, oracle)):
                cards[name] = entry
    # A card the board draws as an image needs no rules text; one it draws as text (a token the
    # oracle lacks) does.
    for n in nodes:
        for c in _view_cards(n["state"]):
            if c.get("name") in cards:
                c.pop("abilities", None)

    return {
        "format": 1,
        "id": puzzle_id,
        "seed": row["seed"],
        "root": graph["root"],
        "expert_path": row["path"],
        "uncompared": row["uncompared"],
        "timing": row.get("timing", {}),
        "held_up": row["held_up"],
        "held_detail": row["held_detail"],
        "held_unpriced": row["held_unpriced"],
        # The pinned line's counter went on a creature the record couldn't name (lines.py).
        **(
            {"guessed": ["counter_target"]}
            if (row.get("detail") or "").startswith("counter_fallback")
            else {}
        ),
        "cards": cards,
        "nodes": nodes,
    }


def add_held(
    puzzle: dict, graph: dict, held: dict[int, tuple[list[str], list[str]] | None]
) -> dict:
    """Sets each priced end node's `held` (and `held_unpriced`, when non-empty). A missing `held`
    means not known, which the site must not read as "holds up nothing"."""
    ends = {n["id"] for n in graph["nodes"] if n["kind"] == "end"}
    for node in puzzle["nodes"]:
        if node["id"] in ends and (priced := held.get(node["id"])):
            node["held"], unpriced = priced
            if unpriced:
                node["held_unpriced"] = unpriced
    return puzzle
