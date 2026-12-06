# Plan 8c: pipeline split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make pipeline tasks cheaper to read: `history.py` split by part with no private names crossing modules, `rebuild_game` untangled, `cli.py` and `matching.py` split where a seam is real, TypedDicts for positions and views. No behaviour change, shown rather than asserted.

**Architecture:** `history.py` (1,425 lines) splits along its sections into `turn_replay.py` (one turn's walk), `carry.py` (positions between turns), `evidence.py` (roots, later-turn evidence, settling) and `held.py` (held-up mana). `history.py` keeps `Rebuilt`, `PICKED` and `rebuild_game`, which is rewritten as a per-turn loop that stops through a private exception carrying the `Rebuilt`. The module order is one-way: `turn_replay ← carry ← evidence ← held`, and `history` imports from all of them. `cli.py`'s expert-lines and history runs move to `runs.py`. `matching.py`'s play slots (the timing proofs) move to `slots.py`. `state.py` holds the TypedDicts. Three runs prove nothing changed, each before and after: the HOB and FRA 50-turn samples (rows identical apart from `seconds`; FRA reaches the mill/surveil-placement, flashback and choose-a-color paths HOB's sample doesn't) and a rebuild of the 43 HOB puzzles (byte-identical).

**Tech Stack:** Python 3.12, pytest, ruff, pyright (standard mode). The pre-commit hook runs all four. `python -m wtp` from the repo root, venv in `.venv/`.

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8c)

## Global Constraints

- **No behaviour change.** Same rows, same puzzle files, same wording. A bug found on the way goes to the roadmap's Next pile, not into this plan.
- **Moves are moves.** Moved code keeps its body, its comments and its docstring. The only edits allowed are the renames this plan lists and the imports. Each move task proves this with a line-multiset check (Task 3, Step 4).
- **No private name crosses a module.** A name used outside its module loses its leading underscore. It also gets a new name where the bare one would clash with a local variable or parameter in a caller (the tables below). Tests may still import privates of the module they test.
- **Module order is one-way:** `turn_replay ← carry ← evidence ← held ← history`. No module imports one to its right.
- **Tests:** a test keeps its name and its assertions. It may move to the test file of the module it exercises. No assertion is weakened or deleted, and the test count is the same or higher (801 passed, 22 skipped at the start). Tests use small synthetic fixtures (fake set `TST`) and never read files under `data/`.
- **A monkeypatch targets every module that reads the name on the test's path.** `monkeypatch.setattr(module, "X", …)` (string or module-object form) is retargeted to each module whose functions, under that test, look `X` up; when that is two modules, the test patches both. A patch on a module that merely imports `X` still succeeds but changes nothing. Known two-reader names after the split: `fits_later` (`evidence.settle_roots`/`settle_outcomes` and `history.rebuild_game`) and `next_position` (`evidence._fits` and `history.rebuild_game`); e.g. `test_color_only_roots_count_once` (~1796) counts calls from both, so `color_run` (~1788) and `evidence()` (~906) patch both modules.
- Comments and docs that point at moved code (`history._groups`, "history.py sends…") follow it to its new home, Java and site comments included (editing them runs Maven or the site check in the pre-commit hook).
- No new dependencies. No set code in source. Comments explain why. Delete dead code.
- Repo is LF: write files with `newline="\n"` or `write_bytes`, and check with `file`. Commits use the GitHub noreply email (set in this clone) and end with the session's `Co-Authored-By` line.
- Ledger: `.superpowers/sdd/2026-12-05-plan-8c-pipeline-split/` (gitignored): `progress.md`, `before/`, `after/`. Kept after the plan (workflow.md).

## Review Focus

1. **A retargeted monkeypatch that patches nothing.** After a move, `setattr(history, "fits_later", fake)` still succeeds if `history` imports `fits_later`. But a moved caller (say `evidence.settle_roots`) reads its own binding, so the fake is skipped. The test then passes vacuously or reaches the fake Forge differently. Task 3's check lists, for every patched name, every module that reads it, and each must be patched by the test or explained.
2. **A constant copied at import.** `from wtp.evidence import MAX_HISTORIES` in another module freezes the value, so a test patching `evidence.MAX_HISTORIES` won't reach that copy. This is why every reader of a patched constant stays in the constant's own module (the section split below keeps `MAX_HISTORIES`, `_too_many` and `settle_outcomes` together).
3. **`rebuild_game`'s counts and closures in the rewrite.**
   - A dead `Rebuilt` carries `played` and `steps` as they stand at the stop. After a failed replay, those count that turn: the increment comes before the checks.
   - The last requested turn stops before its own replay.
   - `exported(js, exports=exports, kept=kept)` is called only within its iteration; the default binding exists for ruff's B023. Keep it B023-clean; no behaviour depends on it.
   - The discard check (`discard_unattributed`) keeps reading the start the puzzle shows (the first color root when a land's color varied, else `alive[0][0]`).
   - A requested turn that isn't the last goes on to `_advance` with its graph-mode roots (opponent lands tapped, no allow lists, `no_mana=None`), as today. Don't "fix" that.
   - Task 4 pins each of these with a test before the rewrite.
4. **Import cycles that show only in one import order.** Task 3 imports each new module alone in a fresh interpreter.
5. **`_REMINDER` copies that aren't identical.** Task 2 checks that the three patterns are byte-equal before merging them. If they aren't, it stops and reports.

---

## Questions for the user (before Task 1)

Claude's calls, for you to check:

1. **The split of `history.py`:**
   - `turn_replay.py`, ~150 lines: `replay_turn`, `allow_lists`, `TurnReplay` and the request builders.
   - `carry.py`, ~300 lines: the opening hand and position, `next_position`, what each turn's record puts in place, exports, `_differs`.
   - `evidence.py`, ~480 lines: roots, grouping, colors, `fits_later`, `settle_outcomes`, `settle_roots`.
   - `held.py`, ~250 lines: `settle_mana` and its mana-text rules.
   - `history.py`, ~200 lines: `rebuild_game`.

   Roots and evidence stay one file: `MAX_HISTORIES` is read by both halves and patched in tests (Review Focus 2).
2. **`cli.py`:** the expert-lines and history runs (~390 lines: `_expert_turn`, `_play_game`, `_finish`, …) move to `runs.py`. Puzzles, publish and grade stay in `cli.py`, which keeps ~450 lines.
3. **`matching.py`:** only the play slots (~220 lines, the timing proofs, imported only by `lines.py`) move to `slots.py`. The record reader (`recorded_turn`, text normalising) stays, since `history` uses both halves together.
4. **TypedDicts are pinned by pyright, not by a runtime test, and adopted only at read-only boundaries** (`rebuilt_gaps`, `Rebuilt.position`, `opening_position`'s return). The code builds positions by spreading dicts, which pyright won't accept as TypedDicts, and pyright also checks the tests' partial fixtures; wider adoption is left to the roadmap.
5. **Two tests pin the tidy items:** no module in `src/wtp` imports another module's private name, and the reminder pattern is defined once.
6. **The puzzle rebuild uses the 43 rows the live puzzles were built from** (`.superpowers/sdd/2026-11-04-plan-4b-1-timing/gate7/all.jsonl`), with `--held-up`, into the ledger. It rewrites `data/puzzles/HOB-ids.json` with the same content; its hash is checked before and after. Each rebuild takes ~17 min, and each sample ~5 min.
7. **`setuptools`** is pinned to the release `pip index versions setuptools` reports as latest (a single small PyPI query).

---

### Task 1: The "before" captures

No code. The branch equals `main` here.

**Files:** none in the repo; the ledger's `before/`.

- [ ] **Step 1: Tests.** From the repo root: `.venv/Scripts/python -m pytest pipeline/tests -q`. Record the counts (expected `801 passed, 22 skipped`) in `progress.md`.
- [ ] **Step 2: The samples.** `.venv/Scripts/python -m wtp expert-lines --set HOB --sample 50 --seed 1 --jobs 6 --out .superpowers/sdd/2026-12-05-plan-8c-pipeline-split/before/HOB.jsonl`, then the same with `--set FRA` into `before/FRA.jsonl`. Record each funnel, the helper jar's sha256, and which paths the rows hit: counts of each `history_detail` value, rows with `color_roots` or `chosen_colors`, and `discard_unattributed` rows. Don't regenerate `data/candidates/` before Task 7.
- [ ] **Step 3: The puzzles.** Record `sha256sum data/puzzles/HOB-ids.json`. Then run `.venv/Scripts/python -m wtp puzzles --set HOB --from .superpowers/sdd/2026-11-04-plan-4b-1-timing/gate7/all.jsonl --held-up --out .superpowers/sdd/2026-12-05-plan-8c-pipeline-split/before/puzzles`. Record how many were built and how many skipped (each skip and its reason). The ids hash must be unchanged.
- [ ] **Step 4: Sizes.** Record `wc -l` of `history.py`, `cli.py`, `matching.py`, `test_history.py`, `test_cli.py`, `test_matching.py`.

**Stop:** report to the user (counts, funnel, puzzles built).

---

### Task 2: Private names made public, and the tidy items

Bundled with Task 3 (same files): one implementer on Opus (the move is ~1,400 source and ~2,100 test lines), a review after each. The moves are done by a script that moves top-level definitions by name (`ast` line ranges), kept in the ledger, not by hand.

**Files:**
- Create: `pipeline/tests/test_modules.py`
- Modify:
  - `pipeline/src/wtp/oracle.py` (~101 `_REMINDER` becomes `REMINDER`)
  - `filters.py` (~154 `_UNTAPS`, ~172 `_REMINDER`, ~173 `_TAP_MANA_ABILITY`)
  - `matching.py` (~152 `_REMINDER`, ~242 `_activated`, ~483 `_is_land`)
  - `position.py` (~117 `_name`, ~122 `_front`, ~145 `_identities`, ~21 import)
  - `puzzle.py` (~12 import)
  - `history.py` (imports ~39–72; ~1030 `_play_text`)
  - `cli.py` (~45, ~577)
  - `candidates.py` (~47 `Funnel`, ~90)
  - `cli.py` (~104–108)
  - `pipeline/pyproject.toml` (line 2)
  - the tests that use these names (`test_forge.py`, `test_cli.py`, `test_candidates.py`; the latter's `Funnel(Counter())`, `.as_dict()["x"]` and `.counts` become a plain `Counter`, the one wording change to assertions this plan allows)

**Interfaces (renames, every use updated):**

| Old | New | Home |
|---|---|---|
| `oracle._REMINDER` (and the copies in `filters`, `matching`) | `REMINDER` | `oracle.py` only |
| `filters._UNTAPS`, `filters._TAP_MANA_ABILITY` | `UNTAPS`, `TAP_MANA_ABILITY` | `filters.py` |
| `matching._is_land`, `matching._activated` | `is_land`, `activated_texts` | `matching.py` |
| `position._name`, `_front`, `_identities` | `arena_name`, `front_face`, `identities` | `position.py` |
| `history._play_text` | `play_text` | `history.py` (moves to `held.py` in Task 3) |
| `candidates.Funnel` | removed: `find_candidates(path, set_code, lk, funnel: Counter[str])`; `cli` writes `dict(funnel)` | |

- [ ] **Step 1: Write the failing tests** in `test_modules.py`. They read only `pipeline/src/wtp/*.py`, using `ast`.
  - `test_no_module_imports_another_modules_private_name`: for every `from wtp.X import a, b` in `src/wtp`, no imported name starts with `_`. On failure, the message lists `file <- module: names`.
  - `test_reminder_pattern_is_defined_once`: across `src/wtp`, exactly one module-level assignment named `REMINDER` or `_REMINDER`, and it is in `oracle.py`.
- [ ] **Step 2: Run them.** `.venv/Scripts/python -m pytest pipeline/tests/test_modules.py -q`. Expected: both FAIL, the first listing `cli <- history: _play_text`, `history <- filters/matching/position`, `position/puzzle <- oracle`.
- [ ] **Step 3: Check the three `_REMINDER` patterns are identical** (`re.compile(r"\([^)]*\)")`). If they differ, stop and report.
- [ ] **Step 4: Apply the renames.**
  - The table's renames, everywhere they're used.
  - `Funnel` is gone. `find_candidates` counts into the `Counter` it is given. `cli._candidates` passes `Counter()` and dumps `dict(funnel)` exactly as before (same keys, `sort_keys=True`).
  - `pyproject.toml`: `requires = ["setuptools==<latest>"]`, the version from `pip index versions setuptools`.
- [ ] **Step 5: Check.** `test_modules.py` passes. Pyright and ruff are clean. The full suite has the same counts plus 2 passed. `git grep -n "_REMINDER\|_play_text\|_is_land\|_identities\|_front\b\|Funnel" pipeline/` is empty.
- [ ] **Step 6: Commit** `refactor(pipeline): no private names across modules; one reminder pattern; Counter for the funnel; pin setuptools (plan 8c)`.

---

### Task 3: `history.py` split by part

**Files:**
- Create:
  - `pipeline/src/wtp/turn_replay.py`, `carry.py`, `evidence.py`, `held.py`
  - `pipeline/tests/test_turn_replay.py`, `test_carry.py`, `test_evidence.py`, `test_held.py`
- Modify:
  - `pipeline/src/wtp/history.py` (whole file)
  - `cli.py` (imports ~41–50)
  - `pipeline/tests/test_history.py` (whole file), `test_cli.py` (~26), `test_forge.py` (~22)

**Where each top-level name goes** (current line numbers; anything unlisted stays with its section's neighbours):

| Module | Names |
|---|---|
| `turn_replay.py` | `_MEMO_KINDS`, `TurnReplay`, `allow_lists`, `replay_turn` (82–202); `_no_mana` (458), `_choice` (462); `_game_over` (785) |
| `carry.py` | `OPPONENT_LIBRARY`, `_ZONES`, `_HIDDEN_STATE`, `_PROVEN`, `_named`, `kept_hand`, `opening_position`, `_next_card`, `_redraw`, `next_position`, `_for_turn`, `_explained`, `_identity`, `_flashback`, `_reveal`, `_root`, `_export`, `_lands_tapped` (204–536 less the rows below and `_differs`) |
| `evidence.py` | `MAX_HISTORIES`, `MAX_COLOR_VARIANTS`, `KILLS`, `_SAMPLED`, `HORIZON` (from 204–221); `_differs` (513); `Kill` … `settle_roots` (538–1017) less `_game_over` |
| `held.py` | `Held`, `play_text`, the mana regexes, `settle_mana` (1019–1268) |
| `history.py` | module docstring (each paragraph about a moved part goes to that module's docstring), `PICKED`, `Rebuilt`, `rebuild_game` |

**Renames for names that now cross modules** (each clashes with a caller's local or parameter, or is too bare as a public name):

| Old | New | Module |
|---|---|---|
| `_no_mana`, `_choice`, `_game_over` | `no_mana_request`, `choice_request`, `game_over_reason` | `turn_replay` |
| `_for_turn`, `_explained`, `_root`, `_export`, `_lands_tapped` | `start_for_turn`, `explained_cards`, `start_root`, `export_end`, `lands_tapped` | `carry` |
| `_differs` | `view_differences` | `evidence` |
| `_roots`, `_groups`, `_too_many`, `_picked`, `_placements`, `_placed_can_act`, `_color_roots`, `_merged_taps`, `_replay_roots` | `distinct_roots`, `root_groups`, `too_many_roots`, `placement_picked`, `placements`, `placed_can_act`, `colors_of_roots`, `merged_taps`, `replay_roots` | `evidence` |

Every other name used outside its new module drops only its underscore. Find them with `test_modules.py`.

- [ ] **Step 1: Move the tests first.** A test goes to `test_<module>.py` when everything it calls from the old `history` now lives in that module. Tests that call `rebuild_game`, or names from several modules, stay in `test_history.py`. A test helper used by one file moves with its tests. One used by several stays in `test_history.py` and is imported from there, as `test_history` already imports from `test_lines` and `test_matching`. `history.X` attribute uses and `monkeypatch.setattr(history, …)` targets follow the Global Constraints rule; the patches today are at `test_history.py` ~906 (`evidence()`: evidence and history), 1179 (`next_position`: evidence), 1278 (evidence), 1326 and 1363 (`MAX_HISTORIES`: evidence), 1788 (`color_run`: evidence and history), 1840 (`color_order`: evidence), 1950 (history), 1977 (evidence and history). Run them: the moved files fail on import (modules missing).
- [ ] **Step 2: Move the code** per the tables. Update the importers (`cli.py`, `test_cli.py`, `test_forge.py`, docstrings and comments naming `history.X`).
- [ ] **Step 3: Check.**
  - The suite has the same counts.
  - Pyright and ruff are clean, and `test_modules.py` passes.
  - Each of `wtp.turn_replay`, `wtp.carry`, `wtp.evidence`, `wtp.held`, `wtp.history` imports alone: `.venv/Scripts/python -c "import wtp.<m>"`, five separate runs.
  - No module imports one to its right in the module order.
- [ ] **Step 4: Mechanical-move checks** (the implementer writes the script into the ledger, not the repo):
  - **Source:** the multiset of stripped, non-blank lines of the old `history.py` equals that of the five new files, apart from import lines, docstring lines, lines whose only change is a rename from the tables, and comment lines edited to follow moved code. Print the leftover lines on each side; there must be none outside those four kinds.
  - **Tests:** the same check for the old `test_history.py` against the five test files.
  - **Patches:** for each patched name in the tests, print every module in `src/wtp` whose functions read it, and which of those the test patches. Each reader on the test's path must be patched; any unpatched reader is explained in the report.
- [ ] **Step 5: Commit** `refactor(pipeline): history.py split into turn_replay, carry, evidence and held (plan 8c)`.

---

### Task 4: `rebuild_game` per turn

**Files:**
- Modify: `pipeline/src/wtp/history.py` (`rebuild_game`, today ~1270–1425 before Task 3; the controller re-checks lines), `pipeline/tests/test_history.py`

**Interfaces:**
- Produces, all private to `history.py`:
  - `class _Stop(Exception)`, holding `rebuilt: Rebuilt`. It ends the chain, and every requested turn not yet settled gets `rebuilt`.
  - `@dataclass class _Chain`: `exports: list[dict]`, `kills: list[str]`, `played: int = 0`, `steps: int = 0`. It is what one turn hands the next.
  - `_turn_roots(helper, game, side, n, k, opening, chain, requested: bool, lk, seed) -> tuple[dict[str, tuple[dict, dict, list[int]]], list[tuple[int, dict]], dict, str | None]`. It returns the roots, `kept`, `allow` and `no_mana`, and raises `_Stop` for `no_record`, `hidden_until_leaves`, a roots failure, `too_many_histories` and no roots.
  - `_puzzle_start(helper, game, n, roots, kept, chain, lk, seed, max_steps) -> Rebuilt`. This is today's `if requested:` block. It returns the turn's `Rebuilt` with `differs`, `kills` and `detail` set.
  - `_advance(helper, roots, game, side, n, lk, seed, max_steps, allow, no_mana, chain) -> None`. It replays the turn into `chain`, and raises `_Stop` for fatal, game over or no exports, after counting the turn.
- `rebuild_game`'s signature and results are unchanged.

- [ ] **Step 1: Pin today's behaviour.** Write these; each passes on the current code.
  - `test_a_turn_with_no_record_ends_every_later_requested_turn`: `no_record@<side><n>`, with `played` equal to the turns replayed so far.
  - `test_a_fatal_replay_counts_the_turn_it_failed_on`: `played` and `steps` include the failing turn.
  - `test_the_main_loop_never_replays_the_last_requested_turn`: on a single-root fixture, patch `history.replay_roots` and assert it is never called for that turn. (`settle_roots` and `fits_later` replay it on purpose when there are several roots.)
  - `test_a_requested_turns_kills_include_the_earlier_turns_kills` (`(*kills, *found)`), unless an existing test already pins it; if one does, name it in `progress.md`.

  Already pinned, named in `progress.md` and not rewritten: several requested turns with a later one dying, and a requested turn without a record (`test_failure_reason_names_the_turn`, ~951); R7's pick, the flashback refusal, killed placements and kill attribution (~1900–1966); the color paths (~1796–1853); `discard_unattributed` (~1012); several roots settled by later turns (~913–934).
- [ ] **Step 2: Rewrite** `rebuild_game` as setup, then a `try` over `range(1, last + 1)` that calls `_turn_roots`, `_puzzle_start` (requested turns), then `if n == todo[-1]: break`, then `_advance`, with `except _Stop` filling the unsettled turns. `_Chain.kills` grows only after a successful advance. Comments and docstring move with their code. The `dead` flag is gone.
- [ ] **Step 3: Check.** The suite has the same counts plus Step 1's new tests. Pyright, ruff and `test_modules.py` are clean. `rebuild_game`'s body, docstring excluded, is under 40 lines.
- [ ] **Step 4: Commit** `refactor(pipeline): rebuild_game turn by turn, stopping through _Stop (plan 8c)`.

---

### Task 5: `runs.py` out of `cli.py`, `slots.py` out of `matching.py`

**Files:**
- Create: `pipeline/src/wtp/runs.py`, `pipeline/src/wtp/slots.py`, `pipeline/tests/test_runs.py`, `pipeline/tests/test_slots.py`
- Modify: `cli.py` (137–525 move; parser ~732–840 keeps its arguments), `matching.py` (792–1012 move), `lines.py` (imports), `test_cli.py`, `test_matching.py`, `test_forge.py` (~23 `_abilities`)

**Interfaces:**
- `runs.py`:
  - `expert_lines_command(args: argparse.Namespace) -> int` (today's `_expert_lines`) and `history_command(args) -> int` (`_history`; `run_*` names are taken by test helpers in `test_cli.py` ~166, ~625), with their helpers `_blank_row`, `_expert_turn`, `_board`, `_too_slow_row`, `_rebuild`, `_sample_turns`, `_finish` and `_play_game`.
  - `cli`'s parser binds `run=expert_lines_command` and `run=history_command`. `_lookups` is used by both files (`show` and `candidates` too), so it becomes `lookups` in `runs.py`, and `cli` imports it. `_write_lf` is used only by puzzles and grade, so it stays in `cli.py`.
- `slots.py`:
  - `SLOTS`, `SLOT_ORDER`, `Play`, `Event`, `_BOUNDARY`, `_play`, `_take`, `_firing_events`, `play_slots`, `path_plays`.
  - From `matching` it needs `_PAST_ATTACKS` (which stays in `matching`: `match_lines` reads it) and `_abilities`, which become `PAST_ATTACKS` and `card_abilities`. The comment naming `_lists(rec)` (~804) is reworded so it names no other module's private.
- `lines.py` imports `SLOT_ORDER`, `path_plays` and `play_slots` from `slots`.

- [ ] **Step 1: Move the tests first.**
  - To `test_runs.py`: every `test_cli.py` test that runs `expert-lines` or `history`, or patches a name `runs.py` will read. Those patch strings become `"wtp.runs.X"`, per the monkeypatch rule. Today's targets are `rebuild_game`, `settle_mana`, `settle_outcomes`, `expert_line`, `build_graph`, `_finish`, `recorded_turn`, `rebuilt_gaps`, `iter_games`, `ForgeHelper` and `OracleDb`. `ForgeHelper` (forge-coverage, puzzles), `build_graph` (graph, puzzles), `OracleDb`, `fetch_17lands` and `remove_worktree` stay on `cli` where those commands read them, including `test_forge.py`'s `monkeypatch.setattr(cli, "ForgeHelper", …)` (~269, ~281).
  - To `test_slots.py`: the `test_matching.py` tests that call only slot names.
  - Run them: the moved files fail on import.
- [ ] **Step 2: Move the code;** update the importers.
- [ ] **Step 3: Check.**
  - The suite has the same counts. Pyright, ruff and `test_modules.py` are clean.
  - Task 3's move script, run over `cli.py` → `cli.py` + `runs.py`, `matching.py` → `matching.py` + `slots.py`, and their tests, leaves no unexplained lines.
  - The patch check is done for every `"wtp.runs.X"` and `"wtp.cli.X"`.
  - `python -m wtp --help` and `python -m wtp expert-lines --help` print the same text as before (save both outputs before Step 2).
- [ ] **Step 4: Commit** `refactor(pipeline): expert-lines runs in runs.py, play slots in slots.py (plan 8c)`.

---

### Task 6: TypedDicts for positions and views

**Files:**
- Create: `pipeline/src/wtp/state.py`
- Modify: `position.py` (`rebuilt_gaps`, `_rebuilt_gaps`), `history.py` (`Rebuilt.position`), `carry.py` (`opening_position`'s return)

**Interfaces** (`state.py`; fields from forge-helper/README.md, sections Position, Export and View):
- `Seat = Literal["expert", "opponent"]`
- `Zone = Literal["hand", "battlefield", "graveyard", "exile", "library"]`
- `class Card(TypedDict, total=False)` is a position card: `id: Required[int]`, `name`, `tapped`, `sick`, `counters`, `attached_to`, `damage`, `token`, `hidden`, `sampled`, `extra`, `back_face`, `on_adventure`, `until_leaves: bool`, `prepared`, `empower`.
- `class ViewCard(TypedDict, total=False)` is a view card: `id: Required[int]`, plus the view's fields (`power`, `toughness`, `keywords`, `abilities`, `until_leaves: int` (the host's id), `exiled_with`, `chosen_colors` and the other `extra` keys the README lists).
- `class Player(TypedDict, total=False)`: `life`, `lands_played`, the five zones as `list[Card]`, `hand_count`, `library_count`, `enduring_story`. `ViewPlayer` is the same with `list[ViewCard]`, plus `pool` and `command`.
- `class Position(TypedDict, total=False)`: `turn: Required[int]`, `expert: Required[Player]`, `opponent: Required[Player]`, `active: Seat`, `phase: str`. `View` is the same over `ViewPlayer`, plus `stack` and `combat`.

- [ ] **Step 1: Write `state.py`.** No test file: pyright in the pre-commit hook is the check (Question 4).
- [ ] **Step 2: Adopt the types at the read-only boundaries only:** `rebuilt_gaps`/`_rebuilt_gaps(position: Position)`, `Rebuilt.position: Position | None`, `opening_position(...) -> Position | str`. Tests are type-checked too: a signature whose test fixtures or callers would need changing stays `dict`. Time-box: if these produce more than ~5 pyright errors outside the lines adopted, stop and report the count; wider adoption goes to the roadmap's Keep pile.
- [ ] **Step 3: Check.** Pyright has 0 errors; the suite has the same counts; no runtime line changed (`git diff` shows only annotations, imports and `state.py`).
- [ ] **Step 4: Commit** `refactor(pipeline): TypedDicts for positions and views (plan 8c)`.

---

### Task 7: The "after" gate, docs and roadmap

**Files:**
- Modify:
  - `docs/pipeline-notes.md` (~32, `history._groups`)
  - `forge-helper/NOTES.md` (~48, 49, 74, 157)
  - `forge-helper/README.md` (~98, ~399)
  - `docs/roadmap.md` ("Do in 8c" items removed, row 8, Next)
  - `docs/workflow.md` ("Pipeline runs": `--out` works with `--sample` too, so the wrapper is needed only to swap the jar)
  - anything else that `git grep -n "history\.\|history\.py\|matching\.\|SLOTS\|cli\._\|_play_text\|Funnel"` finds pointing at moved code, including `site/src/lib/text.ts` ~235, `lines.py` ~72, `position.py` ~248 and the Java comments (EnumeratingController, Export, TurnRunner, View, ReplayTest)
- Ledger: `after/`

- [ ] **Step 1: The samples after.** The same commands as Task 1 Step 2, into `after/HOB.jsonl` and `after/FRA.jsonl`, with the same jar (sha256 checked). Compare each pair with a script that reads both files, drops `seconds` from every row, and compares the rows keyed by `(game_key, turn)`. They must be identical. A `too_slow` row is the only allowed difference, and only if `seconds` shows the game near its budget. If any other row differs, re-run that game alone with `--turns` on both the old code (a worktree of `main`, via `PYTHONPATH`) and the new before blaming the code: `--jobs 6` threads share helpers in scheduling order. Report each difference.
- [ ] **Step 2: The puzzles after.** The same command as Task 1 Step 3, into `after/puzzles`. Then `diff -r before/puzzles after/puzzles` must be empty, the build and skip counts must match, and the ids hash must be unchanged.
- [ ] **Step 3: Sizes.** Record in `progress.md` the line counts of every file Task 1 Step 4 listed and of each new module, and the test counts.
- [ ] **Step 4: Docs.** Update the pointers listed above to the moved code's new module and name. In `roadmap.md`, remove the four "Do in 8c" items and the section; update row 8 and Next (8c done on branch, awaiting review and PR).
- [ ] **Step 5: Commit** `docs: pointers follow plan 8c's moves; roadmap`.

**Stop (gate):** report the comparisons to the user. Then the final whole-branch review (senior engineer only: nothing a player sees changed), PR, and the merge question per workflow.md.
