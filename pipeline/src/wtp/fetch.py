"""Downloads from 17Lands' public data host and Scryfall's bulk data.

Card data comes only from Scryfall's bulk files, never per-card API calls, and every Scryfall
request carries the User-Agent and Accept headers their API terms require (CLAUDE.md). Files land
in data/raw/ under the names `paths` gives, which is how the rest of the pipeline finds them."""

import json
import os
import shutil
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import IO

from wtp import paths

Opener = Callable[[str, dict[str, str]], IO[bytes]]

USER_AGENT = "WhatsThePlay/0.1"
LANDS_HEADERS = {"User-Agent": USER_AGENT}


def scryfall_headers() -> dict[str, str]:
    # Scryfall asks for an identifiable User-Agent, so theirs carries the owner's contact (their
    # choice, 2026-10-25); nobody else gets it. It comes from the environment, never the repo.
    contact = os.environ.get("WTP_SCRYFALL_CONTACT")
    agent = f"{USER_AGENT} ({contact})" if contact else USER_AGENT
    return {"User-Agent": agent, "Accept": "application/json"}


# The host www.17lands.com/api/public_datasets links to; their old S3 bucket now denies everything.
_LANDS = "https://data.17landscapes.com/analysis_data"
REPLAY_URL = _LANDS + "/replay_data/replay_data_public.{set_code}.PremierDraft.csv.gz"
CARDS_URL = _LANDS + "/cards/cards.csv"
ABILITIES_URL = _LANDS + "/cards/abilities.csv"
SCRYFALL_BULK_INDEX = "https://api.scryfall.com/bulk-data"


class NotPublished(Exception):
    pass


def default_opener(url: str, headers: dict[str, str]) -> IO[bytes]:
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers))


def _download(url: str, target: Path, headers: dict[str, str], opener: Opener) -> Path:
    # Stream to a .part file and rename at the end: an interrupted download must never leave a
    # file the skip-if-present check would mistake for a finished one.
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    try:
        with opener(url, headers) as src, part.open("wb") as dst:
            shutil.copyfileobj(src, dst, 64 * 1024)
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    return target


def fetch_17lands(
    set_code: str,
    data_dir: Path | None = None,
    *,
    force: bool = False,
    opener: Opener = default_opener,
) -> list[Path]:
    files = [
        (REPLAY_URL.format(set_code=set_code), paths.replay_file(set_code, data_dir)),
        (CARDS_URL, paths.cards_csv(data_dir)),
        (ABILITIES_URL, paths.abilities_csv(data_dir)),
    ]
    out = []
    for url, target in files:
        if target.exists() and not force:
            out.append(target)
            continue
        try:
            out.append(_download(url, target, LANDS_HEADERS, opener))
        except urllib.error.HTTPError as e:
            # S3 answers 403, not 404, for a key that doesn't exist yet.
            if url == files[0][0] and e.code in (403, 404):
                raise NotPublished(
                    f"17Lands hasn't published replay data for {set_code} yet"
                ) from e
            raise
    return out


def fetch_scryfall(
    data_dir: Path | None = None, *, force: bool = False, opener: Opener = default_opener
) -> Path:
    target = paths.oracle_file(data_dir)
    if target.exists() and not force:
        return target
    headers = scryfall_headers()
    with opener(SCRYFALL_BULK_INDEX, headers) as f:
        index = json.load(f)
    (entry,) = [e for e in index["data"] if e.get("type") == "oracle_cards"]
    url = entry["jsonl_download_uri"]
    if not url.startswith("https://"):
        raise ValueError(f"unexpected Scryfall download URL: {url!r}")
    return _download(url, target, headers, opener)
