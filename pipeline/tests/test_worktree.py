import sys

import pytest
from wtp import paths, worktree

junctions = pytest.mark.skipif(sys.platform != "win32", reason="junctions are Windows-only")


def _junction(link, target):
    import _winapi  # the stdlib's only junction maker; os.symlink needs developer mode

    _winapi.CreateJunction(str(target), str(link))


def test_main_checkout_of_a_linked_worktree(tmp_path):
    wt = tmp_path / "main" / ".claude" / "worktrees" / "x"
    wt.mkdir(parents=True)
    (wt / ".git").write_text(f"gitdir: {tmp_path / 'main' / '.git' / 'worktrees' / 'x'}\n")
    assert paths.main_checkout(wt) == tmp_path / "main"


def test_main_checkout_of_the_main_checkout(tmp_path):
    (tmp_path / ".git").mkdir()
    assert paths.main_checkout(tmp_path) == tmp_path


@junctions
def test_links_inside_finds_junctions_without_following_them(tmp_path):
    target = tmp_path / "data"
    (target / "raw").mkdir(parents=True)
    wt = tmp_path / "wt"
    (wt / "sub").mkdir(parents=True)
    _junction(wt / "sub" / "data", target)
    assert worktree.links_inside(wt) == [wt / "sub" / "data"]


@junctions
def test_remove_refuses_a_worktree_with_links(tmp_path, monkeypatch, capsys):
    target = tmp_path / "data"
    target.mkdir()
    (target / "keep.txt").write_text("x")
    wt = tmp_path / "wt"
    wt.mkdir()
    _junction(wt / "data", target)
    monkeypatch.setattr(worktree.subprocess, "run", lambda *a, **k: pytest.fail("git ran"))
    assert worktree.remove_worktree(wt) == 1
    assert (target / "keep.txt").exists()
    assert "data" in capsys.readouterr().err


def test_remove_runs_git_without_force(tmp_path, monkeypatch):
    calls = []

    class Done:
        returncode = 0

    monkeypatch.setattr(worktree.subprocess, "run", lambda args, **k: calls.append(args) or Done)
    assert worktree.remove_worktree(tmp_path) == 0
    assert calls == [["git", "worktree", "remove", str(tmp_path)]]


def test_the_forge_build_lives_beside_data():
    assert paths.forge_checkout() == paths.DATA_DIR.parent / "vendor" / "forge"
