"""Client for the Forge helper (forge-helper/): a JVM subprocess speaking one JSON object per line.
Everything that needs Forge (graphs, blocks) goes through `ForgeHelper.request`; a hung or dead JVM
must surface as `HelperError("helper_died")` rather than stalling a batch run."""

import json
import queue
import subprocess
import threading
from pathlib import Path
from typing import Any, Self

from wtp import paths


class HelperError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class ForgeHelper:
    def __init__(
        self, cmd: list[str] | None = None, cwd: Path | None = None, timeout: float = 600.0
    ):
        self._cmd = cmd or ["java", "-jar", str(paths.helper_jar())]
        # Forge locates res/ relative to its working directory.
        self._cwd = cwd or paths.forge_checkout() / "forge-gui"
        self._timeout = timeout
        self._next_id = 1
        self._lines: queue.Queue[str | None] = queue.Queue()

    def __enter__(self) -> Self:
        # Forge's stderr is voluminous; an undrained pipe would eventually block the JVM.
        self._proc = subprocess.Popen(
            self._cmd,
            cwd=self._cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
        )
        # A reader thread feeding a queue is what makes the timeout possible: a blocking readline
        # on a pipe cannot be interrupted portably, but queue.get can.
        threading.Thread(target=self._read, args=(self._proc,), daemon=True).start()
        return self

    def _read(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout
        for line in proc.stdout:
            self._lines.put(line)
        self._lines.put(None)

    def __exit__(self, *exc: object) -> None:
        assert self._proc.stdin
        try:
            self._proc.stdin.close()
            self._proc.wait(timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            self._proc.kill()
            self._proc.wait()

    def _die(self, why: str) -> HelperError:
        self._proc.kill()
        self._proc.wait()
        return HelperError("helper_died", why)

    def request(self, cmd: str, **fields: Any) -> dict[str, Any]:
        msg = {"id": self._next_id, "cmd": cmd, **fields}
        self._next_id += 1
        assert self._proc.stdin
        try:
            self._proc.stdin.write(json.dumps(msg) + "\n")
            self._proc.stdin.flush()
        except (OSError, ValueError):  # ValueError: stdin already closed
            raise self._die("helper closed its input") from None
        try:
            line = self._lines.get(timeout=self._timeout)
        except queue.Empty:
            raise self._die(f"no reply to {cmd} within {self._timeout}s") from None
        if line is None:
            raise self._die("helper exited")
        # Requests are strictly sequential, so any reply that isn't ours means the stream is out of
        # step and every later reply would be misattributed: the helper can't be trusted again.
        try:
            reply = json.loads(line)
            if reply["id"] != msg["id"]:
                raise self._die(f"reply id {reply['id']} for request {msg['id']}")
            ok = reply["ok"]
        except (ValueError, KeyError, TypeError):
            raise self._die(f"bad reply: {line[:200]!r}") from None
        if not ok:
            raise HelperError(reply["error"], reply.get("detail", ""))
        return reply


def missing_cards(helper: ForgeHelper, names: list[str]) -> list[str]:
    return helper.request("check_cards", names=names)["missing"]
