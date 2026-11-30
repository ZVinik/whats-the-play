"""Client for the Forge helper (forge-helper/): a JVM subprocess speaking one JSON object per line.
Everything that needs Forge (graphs, blocks) goes through `ForgeHelper.request`; a hung or dead JVM
must surface as `HelperError("helper_died")` rather than stalling a batch run."""

import contextlib
import json
import queue
import subprocess
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any, Protocol, Self

from wtp import paths, procjob


class HelperError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class TooSlow(Exception):
    """The game's wall-clock budget ran out. Not a `HelperError`: the `except HelperError` sites
    record a per-turn reason and carry on with the same game, and a spent budget ends the game."""


class _Local(threading.local):
    deadline: float | None = None


_local = _Local()


@contextlib.contextmanager
def deadline(end: float) -> Iterator[None]:
    """Every `request` on this thread inside the body stops at `end`, an absolute `time.monotonic()`
    value, so one game's budget can be computed once and applied around each call separately."""
    before, _local.deadline = _local.deadline, end
    try:
        yield
    finally:
        _local.deadline = before


class Helper(Protocol):
    """What the pipeline asks of a helper. Tests drive the pipeline with stand-ins instead of a JVM,
    and only a declared interface lets pyright check that they still match `ForgeHelper`."""

    def request(self, cmd: str, **fields: Any) -> dict[str, Any]: ...


_patches_ok = False


def check_patches(checkout: Path, patches: Path) -> None:
    """The helper's card data must include Card-Forge's fix commits (forge-helper/patches/): a
    checkout set up before a patch landed would silently simulate wrong cards, and setup-forge.sh
    only runs when someone remembers to. A fixed argument list, never a shell: patch names are
    file names, not commands."""
    for patch in sorted(patches.glob("*.patch")):
        try:
            applied = subprocess.run(
                ["git", "-C", str(checkout), "apply", "--reverse", "--check", str(patch)],
                capture_output=True,
            )
        except FileNotFoundError as e:
            raise HelperError("forge_patch_unchecked", "git not found on PATH") from e
        if applied.returncode:
            raise HelperError(
                "forge_patch_missing",
                f"Forge patch {patch.name} not applied: re-run forge-helper/setup-forge.sh",
            )


class ForgeHelper:
    def __init__(
        self, cmd: list[str] | None = None, cwd: Path | None = None, timeout: float = 600.0
    ):
        self._real = cmd is None and cwd is None
        self._cmd = cmd or ["java", "-jar", str(paths.helper_jar())]
        # Forge locates res/ relative to its working directory.
        self._cwd = cwd or paths.forge_checkout() / "forge-gui"
        self._timeout = timeout
        self._next_id = 1
        self._lines: queue.Queue[str | None] = queue.Queue()

    def __enter__(self) -> Self:
        # Only the real checkout is checked: tests' fake helpers pass their own cmd or cwd.
        global _patches_ok
        if not _patches_ok and self._real:
            check_patches(self._cwd.parent, paths.forge_patches())
            _patches_ok = True
        # Forge's stderr is voluminous; an undrained pipe would eventually block the JVM.
        self._proc, self._job = procjob.start(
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
            self._kill()
        else:
            self._release()

    def _kill(self) -> None:
        # Every kill goes through here. Restart paths call _die and then __exit__ on the same
        # helper, and Windows reuses handle values: a second close could kill another thread's
        # helper, so the job is dropped (None) the moment it is closed.
        procjob.kill(self._proc, self._job)
        self._job = None

    def _release(self) -> None:
        procjob.close(self._job)
        self._job = None

    def _die(self, why: str) -> HelperError:
        self._kill()
        return HelperError("helper_died", why)

    def request(self, cmd: str, **fields: Any) -> dict[str, Any]:
        end = _local.deadline
        if end is not None and end <= time.monotonic():
            raise TooSlow  # before sending, so the helper stays in step and usable
        msg = {"id": self._next_id, "cmd": cmd, **fields}
        self._next_id += 1
        assert self._proc.stdin
        try:
            self._proc.stdin.write(json.dumps(msg) + "\n")
            self._proc.stdin.flush()
        except (OSError, ValueError):  # ValueError: stdin already closed
            raise self._die("helper closed its input") from None
        wait = self._timeout if end is None else min(self._timeout, end - time.monotonic())
        try:
            line = self._lines.get(timeout=max(wait, 0))
        except queue.Empty:
            if wait < self._timeout:  # the deadline cut the wait short, not the helper's silence
                self._kill()
                raise TooSlow from None
            raise self._die(f"no reply to {cmd} within {self._timeout}s") from None
        if line is None:
            raise self._die("helper exited")
        # Requests are strictly sequential, so any reply that isn't ours means the stream is out of
        # step and every later reply would be misattributed: the helper can't be trusted again.
        try:
            reply = json.loads(line)
            if reply["id"] != msg["id"]:
                raise self._die(f"reply id {reply['id']} for request {msg['id']}")
            error = None if reply["ok"] else (reply["error"], reply.get("detail", ""))
        except (ValueError, KeyError, TypeError):
            raise self._die(f"bad reply: {line[:200]!r}") from None
        if error:
            raise HelperError(*error)
        return reply


def without_envelope(reply: dict[str, Any]) -> dict[str, Any]:
    """A reply minus `id` and `ok`, which differ between processes without the graph differing."""
    return {k: v for k, v in reply.items() if k not in ("id", "ok")}


def missing_cards(helper: ForgeHelper, names: list[str]) -> list[str]:
    return helper.request("check_cards", names=names)["missing"]


def build_graph(
    position: dict[str, Any],
    seed: int,
    max_nodes: int = 5000,
    block_overrides: dict[str, Any] | None = None,
    choice_overrides: dict[str, Any] | None = None,
    verify: bool = True,
    steps: bool = False,
    helper_factory: Callable[[], ForgeHelper] = ForgeHelper,
) -> dict[str, Any]:
    """The expert's turn from `position` as the helper's graph reply, without `id` and `ok`."""
    fields = {"position": position, "seed": seed, "max_nodes": max_nodes}
    if steps:
        fields["steps"] = True
    if block_overrides is not None:
        fields["block_overrides"] = block_overrides
    if choice_overrides is not None:
        fields["choice_overrides"] = choice_overrides

    def run() -> dict[str, Any]:
        with helper_factory() as helper:
            return without_envelope(helper.request("graph", **fields))

    graph = run()
    # The spec's guard against Forge nondeterminism: a second, fresh JVM (started only after the
    # first has exited, so no state carries over) must give the identical graph, or no puzzle built
    # on it can be trusted to replay.
    if verify and run() != graph:
        raise HelperError("nondeterministic", f"seed {seed}")
    return graph
