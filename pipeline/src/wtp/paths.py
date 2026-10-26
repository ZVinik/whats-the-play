"""Data directory layout. Every path takes a `data_dir` override so tests and other checkouts can
point the pipeline elsewhere; data/ itself is gitignored and never committed."""

from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[3] / "data"


def repo_root() -> Path:
    return DATA_DIR.parent


def forge_checkout() -> Path:
    return repo_root() / "vendor" / "forge"


def helper_jar() -> Path:
    return repo_root() / "forge-helper" / "target" / "forge-helper.jar"


def _root(data_dir: Path | None) -> Path:
    return DATA_DIR if data_dir is None else data_dir


def raw_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "raw"


def candidates_dir(data_dir: Path | None = None) -> Path:
    return _root(data_dir) / "candidates"


def replay_file(set_code: str, data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / f"replay_data_public.{set_code}.PremierDraft.csv.gz"


def cards_csv(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "cards.csv"


def abilities_csv(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "abilities.csv"


def oracle_file(data_dir: Path | None = None) -> Path:
    return raw_dir(data_dir) / "scryfall-oracle-cards.jsonl.gz"
