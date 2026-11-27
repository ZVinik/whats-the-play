import io
import json
import urllib.error
from email.message import Message

import pytest
from wtp import paths
from wtp.fetch import (
    ABILITIES_URL,
    CARDS_URL,
    LANDS_HEADERS,
    REPLAY_URL,
    SCRYFALL_BULK_INDEX,
    NotPublished,
    fetch_17lands,
    fetch_scryfall,
    scryfall_headers,
)


def fake_opener(responses: dict[str, bytes | int], log: list):
    def open_(url: str, headers: dict[str, str]):
        log.append((url, headers))
        r = responses[url]
        if isinstance(r, int):
            raise urllib.error.HTTPError(url, r, "err", Message(), None)
        return io.BytesIO(r)

    return open_


def test_scryfall_user_agent_carries_contact_from_env(monkeypatch):
    # Scryfall asks for an identifiable User-Agent; the contact goes only to Scryfall.
    monkeypatch.setenv("WTP_SCRYFALL_CONTACT", "someone@example.test")
    assert scryfall_headers() == {
        "User-Agent": "WhatsThePlay/0.1 (someone@example.test)",
        "Accept": "application/json",
    }
    assert "@" not in LANDS_HEADERS["User-Agent"]


def test_scryfall_user_agent_without_contact(monkeypatch):
    monkeypatch.delenv("WTP_SCRYFALL_CONTACT", raising=False)
    assert scryfall_headers()["User-Agent"] == "WhatsThePlay/0.1"


def test_17lands_urls_use_their_data_host():
    # 17Lands moved off S3 in Nov 2026; the old bucket answers 403 for everything, which
    # fetch_17lands would misreport as "not published".
    base = "https://data.17landscapes.com/analysis_data/"
    assert REPLAY_URL.format(set_code="TST") == (
        base + "replay_data/replay_data_public.TST.PremierDraft.csv.gz"
    )
    assert base + "cards/cards.csv" == CARDS_URL
    assert base + "cards/abilities.csv" == ABILITIES_URL


def test_fetch_17lands_downloads_and_skips_existing(tmp_path):
    log = []
    resp: dict[str, bytes | int] = {
        REPLAY_URL.format(set_code="TST"): b"r",
        CARDS_URL: b"c",
        ABILITIES_URL: b"a",
    }
    fetch_17lands("TST", tmp_path, opener=fake_opener(resp, log))
    assert paths.replay_file("TST", data_dir=tmp_path).read_bytes() == b"r"
    assert not list(paths.raw_dir(tmp_path).glob("*.part"))
    log.clear()
    fetch_17lands("TST", tmp_path, opener=fake_opener(resp, log))
    assert log == []


def test_fetch_17lands_not_published(tmp_path):
    resp: dict[str, bytes | int] = {REPLAY_URL.format(set_code="TST"): 403}
    with pytest.raises(NotPublished, match="TST"):
        fetch_17lands("TST", tmp_path, opener=fake_opener(resp, []))
    assert not paths.replay_file("TST", data_dir=tmp_path).exists()


def test_fetch_scryfall_uses_bulk_and_headers(tmp_path):
    log = []
    index = json.dumps(
        {
            "data": [
                {"type": "rulings", "jsonl_download_uri": "https://x/r"},
                {"type": "oracle_cards", "jsonl_download_uri": "https://x/o.jsonl.gz"},
            ]
        }
    ).encode()
    resp: dict[str, bytes | int] = {SCRYFALL_BULK_INDEX: index, "https://x/o.jsonl.gz": b"o"}
    fetch_scryfall(tmp_path, opener=fake_opener(resp, log))
    assert paths.oracle_file(data_dir=tmp_path).read_bytes() == b"o"
    assert all(h == scryfall_headers() for _, h in log)
    assert [u for u, _ in log] == [SCRYFALL_BULK_INDEX, "https://x/o.jsonl.gz"]
