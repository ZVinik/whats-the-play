"""Safe removal of a git worktree. A symlink or junction inside a worktree can point at the main
checkout's files, and a forced removal deletes through it: that is how data/ was lost on
2026-10-26. So removal refuses while any link is inside, and never forces."""

import os
import subprocess
import sys
from pathlib import Path


def links_inside(root: Path) -> list[Path]:
    """Every symlink and junction under `root`, found without following any of them (os.walk
    descends into junctions)."""
    found, todo = [], [root]
    while todo:
        with os.scandir(todo.pop()) as entries:
            for e in entries:
                if e.is_symlink() or e.is_junction():
                    found.append(Path(e.path))
                elif e.is_dir():
                    todo.append(Path(e.path))
    return sorted(found)


def remove_worktree(path: Path) -> int:
    if links := links_inside(path):
        print(
            "refusing: remove these links first (rmdir removes a junction, not its target):",
            file=sys.stderr,
        )
        for link in links:
            print(f"  {link}", file=sys.stderr)
        return 1
    return subprocess.run(["git", "worktree", "remove", str(path)]).returncode
