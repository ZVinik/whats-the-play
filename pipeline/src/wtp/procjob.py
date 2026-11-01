"""Starts and kills a helper together with everything it starts. On Windows the javapath launcher
starts the JVM as a child and waits for it, so killing the launcher alone leaves the JVM running; on
2026-11-01 killing a stuck run's Python left all six JVMs alive. A Job Object with
KILL_ON_JOB_CLOSE fixes both: the OS closes a dead Python's handles, killing the job's members."""

import ctypes
import os
import subprocess
from ctypes import wintypes
from typing import Any

Job = int  # a Win32 job handle; None stands for "no job" (off Windows)

_KILL_ON_JOB_CLOSE = 0x2000
_EXTENDED_LIMIT_INFORMATION = 9
_CREATE_SUSPENDED = 0x4


class _BasicLimits(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_int64),
        ("PerJobUserTimeLimit", ctypes.c_int64),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class _IoCounters(ctypes.Structure):
    _fields_ = [(n, ctypes.c_uint64) for n in ("r", "w", "o", "rb", "wb", "ob")]


class _ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", _BasicLimits),
        ("IoInfo", _IoCounters),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


def _api() -> Any:
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
    h = wintypes.HANDLE
    kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel32.CreateJobObjectW.restype = h
    kernel32.SetInformationJobObject.argtypes = [h, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel32.SetInformationJobObject.restype = wintypes.BOOL
    kernel32.AssignProcessToJobObject.argtypes = [h, h]
    kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
    kernel32.TerminateJobObject.argtypes = [h, ctypes.c_uint]
    kernel32.TerminateJobObject.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = [h]
    kernel32.CloseHandle.restype = wintypes.BOOL
    ntdll = ctypes.WinDLL("ntdll")  # type: ignore[attr-defined]
    ntdll.NtResumeProcess.argtypes = [h]
    ntdll.NtResumeProcess.restype = ctypes.c_long
    return kernel32, ntdll


def _check(ok: object, what: str) -> None:
    if not ok:
        e = ctypes.WinError(ctypes.get_last_error())  # type: ignore[attr-defined]
        raise OSError(e.errno, f"{what}: {e.strerror}")


def start(cmd: list[str], **popen_kwargs: Any) -> tuple[subprocess.Popen[str], Job | None]:
    """Starts `cmd` inside a new job before it runs, so nothing it starts can escape."""
    if os.name != "nt":
        return subprocess.Popen(cmd, **popen_kwargs), None
    kernel32, ntdll = _api()
    job = kernel32.CreateJobObjectW(None, None)
    _check(job, "CreateJobObjectW")
    proc = None
    try:
        limits = _ExtendedLimits()
        limits.BasicLimitInformation.LimitFlags = _KILL_ON_JOB_CLOSE
        _check(
            kernel32.SetInformationJobObject(
                job, _EXTENDED_LIMIT_INFORMATION, ctypes.byref(limits), ctypes.sizeof(limits)
            ),
            "SetInformationJobObject",
        )
        # Suspended, so the launcher can't start its JVM before it is in the job.
        proc = subprocess.Popen(cmd, creationflags=_CREATE_SUSPENDED, **popen_kwargs)
        handle = getattr(proc, "_handle")  # noqa: B009  # private to Popen; pyright rejects the attribute
        _check(kernel32.AssignProcessToJobObject(job, int(handle)), "AssignProcessToJobObject")
        status = ntdll.NtResumeProcess(int(handle))  # an NTSTATUS, not a last error
        if status:
            raise OSError(f"NtResumeProcess failed: NTSTATUS {status & 0xFFFFFFFF:#x}")
    except BaseException:
        if proc:
            proc.kill()
            proc.wait()
        kernel32.CloseHandle(job)
        raise
    return proc, job


def kill(proc: subprocess.Popen[str], job: Job | None) -> None:
    """Kills `proc` and everything it started, then waits for `proc`. The caller must not close or
    kill the same job again: Windows reuses handle values, and closing a reused one would kill
    another thread's helper."""
    if job is None:
        proc.kill()
    else:
        kernel32, _ = _api()
        kernel32.TerminateJobObject(job, 1)
        kernel32.CloseHandle(job)
    proc.wait()


def close(job: Job | None) -> None:
    """Closes the job after a normal exit; KILL_ON_JOB_CLOSE clears anything the helper left."""
    if job is not None:
        _api()[0].CloseHandle(job)
