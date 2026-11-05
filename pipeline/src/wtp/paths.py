"""Data directory layout. Every path takes a `data_dir` override so tests and other checkouts can
point the pipeline elsewhere; data/ itself is gitignored and never committed.

data/ always lives in the main checkout, and a linked worktree reads it from there. Never link
data/ into a worktree instead: removing the worktree then deletes the real data through the link
(it did, on 2026-10-26)."""

import os
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[3]


def main_checkout(root: Path) -> Path:
    """The main checkout of the repo at `root`. A linked worktree's `.git` is a file pointing at
    `<main>/.git/worktrees/<name>`."""
    git = root / ".git"
    if not git.is_file():
        return root
    return (root / git.read_text().removeprefix("gitdir:").strip()).parents[2]


DATA_DIR = main_checkout(_REPO_ROOT) / "data"
# Same for the Forge build: one per machine, in the main checkout, never linked into worktrees.
VENDOR_DIR = main_checkout(_REPO_ROOT) / "vendor"


def repo_root() -> Path:
    """This checkout, where its own helper build lives (unlike data/ and vendor/)."""
    return _REPO_ROOT


def forge_checkout() -> Path:
    return VENDOR_DIR / "forge"


def forge_patches() -> Path:
    return repo_root() / "forge-helper" / "patches"


def helper_jar() -> Path:
    # A sample run can use a copied jar while the real one is rebuilt. Absolute, so a different
    # working directory can't change which jar a relative override names.
    if override := os.environ.get("WTP_HELPER_JAR"):
        return Path(override).resolve()
    return repo_root() / "forge-helper" / "target" / "forge-helper.jar"


def _root(data_dir: Path | None) -> Path:
    return DATA_DIR if data_dir is None else data_dir


def raw_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "raw"


def candidates_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "candidates"


def expert_lines_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "expert-lines"


def history_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "history"


def puzzles_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "puzzles"


def replay_file(set_code: str, data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / f"replay_data_public.{set_code}.PremierDraft.csv.gz"


def cards_csv(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "cards.csv"


def abilities_csv(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "abilities.csv"


def oracle_file(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "scryfall-oracle-cards.jsonl.gz"
