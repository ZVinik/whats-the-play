"""Rules about how the `wtp` modules relate, read from their source. A private name imported
across modules hides a dependency that a later split or rename breaks silently; a pattern copied
into several modules drifts apart."""

import ast
from pathlib import Path

SRC = Path(__file__).parents[1] / "src" / "wtp"


def _trees() -> dict[str, ast.Module]:
    return {p.stem: ast.parse(p.read_text(encoding="utf-8")) for p in sorted(SRC.glob("*.py"))}


def test_no_module_imports_another_modules_private_name():
    crossings = [
        f"{name} <- {(node.module or '').removeprefix('wtp.')}: "
        + ", ".join(a.name for a in node.names if a.name.startswith("_"))
        for name, tree in _trees().items()
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        and (node.module or "").startswith("wtp.")
        and any(a.name.startswith("_") for a in node.names)
    ]
    assert not crossings, "\n".join(crossings)


def test_reminder_pattern_is_defined_once():
    homes = [
        name
        for name, tree in _trees().items()
        for node in tree.body
        if isinstance(node, ast.Assign)
        for t in node.targets
        if isinstance(t, ast.Name) and t.id in ("REMINDER", "_REMINDER")
    ]
    assert homes == ["oracle"]
