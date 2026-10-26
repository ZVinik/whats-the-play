import os
import sys
import time
from pathlib import Path

import pytest
from wtp.forge import ForgeHelper, HelperError, missing_cards

FAKE = Path(__file__).with_name("fake_helper.py")


@pytest.fixture
def fake():
    def make(mode: str, *args: str, timeout: float = 10.0) -> ForgeHelper:
        return ForgeHelper([sys.executable, "-I", str(FAKE), mode, *args], Path.cwd(), timeout)

    return make


def test_request_round_trip(fake):
    with fake("echo") as h:
        assert h.request("ping") == {"id": 1, "ok": True, "forge": "fake"}
        assert h.request("ping")["id"] == 2


def test_error_reply_raises_with_code(fake):
    with fake("error") as h, pytest.raises(HelperError) as e:
        h.request("check_cards", names=[])
    assert e.value.code == "unknown_card"


def test_hung_helper_times_out(fake):
    with fake("hang", timeout=1) as h:
        proc = h._proc
        start = time.monotonic()
        with pytest.raises(HelperError) as e:
            h.request("ping")
        assert e.value.code == "helper_died"
        assert time.monotonic() - start < 3
        assert proc.poll() is not None


def test_dead_helper_raises(fake):
    with fake("die") as h, pytest.raises(HelperError) as e:
        h.request("ping")
        h.request("ping")  # the first write can race the exit; the second cannot succeed
    assert e.value.code == "helper_died"


@pytest.mark.parametrize("mode", ["garbage", "badid", "nook"])
def test_bad_reply_kills_helper(fake, mode):
    with fake(mode) as h:
        proc = h._proc
        with pytest.raises(HelperError) as e:
            h.request("ping")
        assert e.value.code == "helper_died"
        assert proc.poll() is not None


def test_request_after_exit_is_helper_died(fake):
    h = fake("echo")
    with h:
        pass
    with pytest.raises(HelperError) as e:
        h.request("ping")
    assert e.value.code == "helper_died"


def test_missing_cards_sends_names(fake):
    with fake("echo", "Bear") as h:
        assert missing_cards(h, ["Bear", "Forest"]) == ["Bear"]


@pytest.mark.skipif(os.environ.get("WTP_FORGE") != "1", reason="needs the built helper")
def test_real_helper_ping_and_coverage():
    with ForgeHelper() as h:
        assert h.request("ping")["ok"]
        assert missing_cards(h, ["Grizzly Bears", "Not A Real Card"]) == ["Not A Real Card"]
