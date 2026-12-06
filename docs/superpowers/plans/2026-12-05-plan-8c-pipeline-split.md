# Plan 8c: pipeline split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make pipeline tasks cheaper to read: `history.py` split by part with no private names crossing modules, `rebuild_game` untangled, `cli.py` and `matching.py` split where a seam is real, TypedDicts for positions and views. No behaviour change, shown rather than asserted.

**Architecture:** `history.py` (1,425 lines) splits along its sections into `turn_replay.py` (one turn's walk), `carry.py` (positions between turns), `evidence.py` (roots, later-turn evidence, settling) and `held.py` (held-up mana). `history.py` keeps `Rebuilt`, `PICKED` and `rebuild_game`, which is rewritten as a per-turn loop that stops through a private exception carrying the `Rebuilt`. The module order is one-way: `turn_replay ← carry ← evidence ← held`, and `history` imports from all of them. `cli.py`'s expert-lines and history runs move to `runs.py`. `matching.py`'s play slots (the timing proofs) move to `slots.py`. `state.py` holds the TypedDicts. Two runs prove nothing changed, each before and after: the HOB 50-turn sample (rows identical apart from `seconds`) and a rebuild of the 43 HOB puzzles (byte-identical).

**Tech Stack:** Python 3.12, pytest, ruff, pyright (standard mode). The pre-commit hook runs all four. `python -m wtp` from the repo root, venv in `.venv/`.

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8c)

## Global Constraints

- **No behaviour change.** Same rows, same puzzle files, same wording. A bug found on the way goes to the roadmap's Next pile, not into this plan.
- **Moves are moves.** Moved code keeps its body, its comments and its docstring. The only edits allowed are the renames this plan lists and the imports. Each move task proves this with a line-multiset check (Task 3, Step 4).
- **No private name crosses a module.** A name used outside its module loses its leading underscore. It also gets a new name where the bare one would clash with a local variable or parameter in a caller (the tables below). Tests may still import privates of the module they test.
- **Module order is one-way:** `turn_replay ← carry ← evidence ← held ← history`. No module imports one to its right.
- **Tests:** a test keeps its name and its assertions. It may move to the test file of the module it exercises. No assertion is weakened or deleted, and the test count is the same or higher (801 passed, 22 skipped at the start). Tests use small synthetic fixtures (fake set `TST`) and never read files under `data/`.
- **A monkeypatch targets the module that reads the name.** `monkeypatch.setattr(module, "X", …)` and `"wtp.cli.X"` strings are retargeted to the module whose function, under that test, looks `X` up. A patch on a module that merely imports `X` still succeeds but changes nothing.
- Comments and docs that point at moved code (`history._groups`, "history.py sends…") follow it to its new home.
- No new dependencies. No set code in source. Comments explain why. Delete dead code.
- Repo is LF: write files with `newline="\n"` or `write_bytes`, and check with `file`. Commits use the GitHub noreply email (set in this clone) and end with the session's `Co-Authored-By` line.
- Ledger: `.superpowers/sdd/2026-12-05-plan-8c-pipeline-split/` (gitignored): `progress.md`, `before/`, `after/`. Kept after the plan (workflow.md).

## Review Focus

1. **A retargeted monkeypatch that patches nothing.** After a move, `setattr(history, "fits_later", fake)` still succeeds if `history` imports `fits_later`. But a moved caller (say `evidence.settle_roots`) reads its own binding, so the fake is skipped. The test then passes vacuously or reaches the fake Forge differently. Task 3's check lists every patched `(module, name)` and confirms that a function in that module reads the name.
2. **A constant copied at import.** `from wtp.evidence import MAX_HISTORIES` in another module freezes the value, so a test patching `evidence.MAX_HISTORIES` won't reach that copy. This is why every reader of a patched constant stays in the constant's own module (the section split below keeps `MAX_HISTORIES`, `_too_many` and `settle_outcomes` together).
3. **`rebuild_game`'s counts and closures in the rewrite.**
   - A dead `Rebuilt` carries `played` and `steps` as they stand at the stop. After a failed replay, those count that turn: the increment comes before the checks.
   - The last requested turn stops before its own replay.
   - `exported(js, exports=exports, kept=kept)` binds the current turn's exports. A rewrite that closes over a later value changes which histories the later turns test.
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
4. **TypedDicts are pinned by pyright, not by a runtime test.** A signature that would need a `cast` or `# type: ignore` stays `dict`.
5. **Two tests pin the tidy items:** no module in `src/wtp` imports another module's private name, and the reminder pattern is defined once.
6. **The puzzle rebuild uses the 43 rows the live puzzles were built from** (`.superpowers/sdd/2026-11-04-plan-4b-1-timing/gate7/all.jsonl`), with `--held-up`, into the ledger. It rewrites `data/puzzles/HOB-ids.json` with the same content; its hash is checked before and after. Each rebuild takes ~17 min, and the sample ~5 min.
7. **`setuptools`** is pinned to the release `pip index versions setuptools` reports as latest (a single small PyPI query).

---

### Task 1: The "before" captures

No code. The branch equals `main` here.

**Files:** none in the repo; the ledger's `before/`.

- [ ] **Step 1: Tests.** From the repo root: `.venv/Scripts/python -m pytest pipeline/tests -q`. Record the counts (expected `801 passed, 22 skipped`) in `progress.md`.
- [ ] **Step 2: The sample.** `.venv/Scripts/python -m wtp expert-lines --set HOB --sample 50 --seed 1 --jobs 6 --out .superpowers/sdd/2026-12-05-plan-8c-pipeline-split/before/HOB.jsonl`. Record the funnel it prints.
- [ ] **Step 3: The puzzles.** Record `sha256sum data/puzzles/HOB-ids.json`. Then run `.venv/Scripts/python -m wtp puzzles --set HOB --from .superpowers/sdd/2026-11-04-plan-4b-1-timing/gate7/all.jsonl --held-up --out .superpowers/sdd/2026-12-05-plan-8c-pipeline-split/before/puzzles`. Record how many were built and how many skipped (each skip and its reason). The ids hash must be unchanged.
- [ ] **Step 4: Sizes.** Record `wc -l` of `history.py`, `cli.py`, `matching.py`, `test_history.py`, `test_cli.py`, `test_matching.py`.

**Stop:** report to the user (counts, funnel, puzzles built).

---

### Task 2: Private names made public, and the tidy items

Bundled with Task 3 (same files): one implementer, a review after each.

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
  - the tests that import these names (`test_forge.py`, `test_cli.py`)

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
| `carry.py` | `OPPONENT_LIBRARY`, `_ZONES`, `_HIDDEN_STATE`, `_PROVEN`, `_named`, `kept_hand`, `opening_position`, `_next_card`, `_redraw`, `next_position`, `_for_turn`, `_explained`, `_identity`, `_flashback`, `_reveal`, `_root`, `_export`, `_lands_tapped`, `_differs` (204–536 less the rows below) |
| `evidence.py` | `MAX_HISTORIES`, `MAX_COLOR_VARIANTS`, `KILLS`, `_SAMPLED`, `HORIZON` (from 204–221); `Kill` … `settle_roots` (538–1017) less `_game_over` |
| `held.py` | `Held`, `play_text`, the mana regexes, `settle_mana` (1019–1268) |
| `history.py` | module docstring (each paragraph about a moved part goes to that module's docstring), `PICKED`, `Rebuilt`, `rebuild_game` |

**Renames for names that now cross modules** (each clashes with a caller's local or parameter, or is too bare as a public name):

| Old | New | Module |
|---|---|---|
| `_no_mana`, `_choice`, `_game_over` | `no_mana_request`, `choice_request`, `game_over_reason` | `turn_replay` |
| `_for_turn`, `_explained`, `_root`, `_export`, `_lands_tapped`, `_differs` | `start_for_turn`, `explained_cards`, `start_root`, `export_end`, `lands_tapped`, `view_differences` | `carry` |
| `_roots`, `_groups`, `_too_many`, `_picked`, `_placements`, `_placed_can_act`, `_color_roots`, `_merged_taps`, `_replay_roots` | `distinct_roots`, `root_groups`, `too_many_roots`, `placement_picked`, `placements`, `placed_can_act`, `colors_of_roots`, `merged_taps`, `replay_roots` | `evidence` |

Every other name used outside its new module drops only its underscore. Find them with `test_modules.py`.

- [ ] **Step 1: Move the tests first.** A test goes to `test_<module>.py` when everything it calls from the old `history` now lives in that module. Tests that call `rebuild_game`, or names from several modules, stay in `test_history.py`. A test helper used by one file moves with its tests. One used by several stays in `test_history.py` and is imported from there, as `test_history` already imports from `test_lines` and `test_matching`. `history.X` attribute uses and `monkeypatch.setattr(history, …)` targets follow the Global Constraints rule; the patches today are at `test_history.py` ~906, 1179, 1278, 1326, 1363, 1788, 1840, 1950, 1977. Run them: the moved files fail on import (modules missing).
- [ ] **Step 2: Move the code** per the tables. Update the importers (`cli.py`, `test_cli.py`, `test_forge.py`, docstrings and comments naming `history.X`).
- [ ] **Step 3: Check.**
  - The suite has the same counts.
  - Pyright and ruff are clean, and `test_modules.py` passes.
  - Each of `wtp.turn_replay`, `wtp.carry`, `wtp.evidence`, `wtp.held`, `wtp.history` imports alone: `.venv/Scripts/python -c "import wtp.<m>"`, five separate runs.
  - No module imports one to its right in the module order.
- [ ] **Step 4: Mechanical-move checks** (the implementer writes the script into the ledger, not the repo):
  - **Source:** the multiset of stripped, non-blank lines of the old `history.py` equals that of the five new files, apart from import lines, docstring lines, and lines whose only change is a rename from the tables. Print the leftover lines on each side; there must be none outside those three kinds.
  - **Tests:** the same check for the old `test_history.py` against the five test files.
  - **Patches:** for each `monkeypatch.setattr(<module>, "<name>", …)` in the tests, print the function in `<module>` that reads `<name>`. There must be one for every patch.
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

- [ ] **Step 1: Pin today's behaviour.** For each case below, find an existing test in `test_history.py` and name it in `progress.md`. Write the case only if none exists. Each new test passes on the current code.
  - `test_a_turn_with_no_record_ends_every_later_requested_turn`: `no_record@<side><n>`, with `played` equal to the turns replayed so far.
  - `test_a_fatal_replay_counts_the_turn_it_failed_on`: `played` and `steps` include the failing turn.
  - `test_an_earlier_requested_turn_keeps_its_start_when_a_later_one_dies`: the earlier turn's `Rebuilt` keeps its start, and only the later one gets the dead reason.
  - `test_the_last_requested_turn_is_not_replayed`: the fake helper is never asked to replay that turn past its roots.
  - `test_a_requested_turn_without_a_record_is_no_start_board_and_the_rest_still_run`.
- [ ] **Step 2: Rewrite** `rebuild_game` as setup, then a `try` over `range(1, last + 1)` that calls `_turn_roots`, `_puzzle_start` (requested turns) and `_advance`, with `except _Stop` filling the unsettled turns. Comments and docstring move with their code. The `dead` flag is gone.
- [ ] **Step 3: Check.** The suite has the same counts plus Step 1's new tests. Pyright, ruff and `test_modules.py` are clean. `rebuild_game` itself is under 40 lines.
- [ ] **Step 4: Commit** `refactor(pipeline): rebuild_game turn by turn, stopping through _Stop (plan 8c)`.

---

### Task 5: `runs.py` out of `cli.py`, `slots.py` out of `matching.py`

**Files:**
- Create: `pipeline/src/wtp/runs.py`, `pipeline/src/wtp/slots.py`, `pipeline/tests/test_runs.py`, `pipeline/tests/test_slots.py`
- Modify: `cli.py` (137–525 move; parser ~732–840 keeps its arguments), `matching.py` (792–1012 move), `lines.py` (imports), `test_cli.py`, `test_matching.py`, `test_forge.py` (~23 `_abilities`)

**Interfaces:**
- `runs.py`:
  - `run_expert_lines(args: argparse.Namespace) -> int` (today's `_expert_lines`) and `run_history(args) -> int` (`_history`), with their helpers `_blank_row`, `_expert_turn`, `_board`, `_too_slow_row`, `_rebuild`, `_sample_turns`, `_finish` and `_play_game`.
  - `cli`'s parser binds `run=run_expert_lines` and `run=run_history`. `_lookups` is used by both files (`show` and `candidates` too), so it becomes `lookups` in `runs.py`, and `cli` imports it. `_write_lf` is used only by puzzles and grade, so it stays in `cli.py`.
- `slots.py`:
  - `SLOTS`, `SLOT_ORDER`, `Play`, `Event`, `_BOUNDARY`, `_play`, `_take`, `_firing_events`, `play_slots`, `path_plays`.
  - From `matching` it needs `_PAST_ATTACKS` and `_abilities`, which become `PAST_ATTACKS` and `card_abilities`.
- `lines.py` imports `SLOT_ORDER`, `path_plays` and `play_slots` from `slots`.

- [ ] **Step 1: Move the tests first.**
  - To `test_runs.py`: every `test_cli.py` test that runs `expert-lines` or `history`, or patches a name `runs.py` will read. Those patch strings become `"wtp.runs.X"`, per the monkeypatch rule. Today's targets are `rebuild_game`, `settle_mana`, `settle_outcomes`, `expert_line`, `build_graph`, `_finish`, `recorded_turn`, `rebuilt_gaps`, `iter_games`, `ForgeHelper` and `OracleDb`. Some of those may still be read in `cli.py` for `puzzles` and `graph`; check each one.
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
- Modify: signatures in `turn_replay.py`, `carry.py`, `evidence.py`, `history.py`, `position.py` (`rebuilt_gaps`, `_rebuilt_gaps`)

**Interfaces** (`state.py`; fields from forge-helper/README.md, sections Position, Export and View):
- `Seat = Literal["expert", "opponent"]`
- `Zone = Literal["hand", "battlefield", "graveyard", "exile", "library"]`
- `class Card(TypedDict, total=False)` is a position card: `id: Required[int]`, `name`, `tapped`, `sick`, `counters`, `attached_to`, `damage`, `token`, `hidden`, `sampled`, `extra`, `back_face`, `on_adventure`, `until_leaves: bool`, `prepared`, `empower`.
- `class ViewCard(TypedDict, total=False)` is a view card: `id: Required[int]`, plus the view's fields (`power`, `toughness`, `keywords`, `abilities`, `until_leaves: int` (the host's id), `exiled_with`, `chosen_colors` and the other `extra` keys the README lists).
- `class Player(TypedDict, total=False)`: `life`, `lands_played`, the five zones as `list[Card]`, `hand_count`, `library_count`, `enduring_story`. `ViewPlayer` is the same with `list[ViewCard]`, plus `pool` and `command`.
- `class Position(TypedDict, total=False)`: `turn: Required[int]`, `expert: Required[Player]`, `opponent: Required[Player]`, `active: Seat`, `phase: str`. `View` is the same over `ViewPlayer`, plus `stack` and `combat`.

- [ ] **Step 1: Write `state.py`.** No test file: pyright in the pre-commit hook is the check (Question 4).
- [ ] **Step 2: Adopt the types** in the listed modules' signatures: a parameter or return that is a position or view today typed `dict` becomes `Position`, `View`, `Card` or `ViewCard`. Constants iterated as keys (`_ZONES`) are typed `tuple[Zone, ...]`. Where adopting a type would need a `cast` or `# type: ignore`, that signature stays `dict`; list each such place in the report.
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
  - any other doc that `git grep -n "history\.\|history\.py\|_play_text\|Funnel"` finds pointing at moved code
- Ledger: `after/`

- [ ] **Step 1: The sample after.** The same command as Task 1 Step 2, into `after/HOB.jsonl`. Compare with a script that reads both files, drops `seconds` from every row, and compares the rows keyed by `(game_key, turn)`. They must be identical. A `too_slow` row is the only allowed difference, and only if `seconds` shows the game near its budget. Report each one.
- [ ] **Step 2: The puzzles after.** The same command as Task 1 Step 3, into `after/puzzles`. Then `diff -r before/puzzles after/puzzles` must be empty, the build and skip counts must match, and the ids hash must be unchanged.
- [ ] **Step 3: Sizes.** Record in `progress.md` the line counts of every file Task 1 Step 4 listed and of each new module, and the test counts.
- [ ] **Step 4: Docs.** Update the pointers listed above to the moved code's new module and name. In `roadmap.md`, remove the four "Do in 8c" items and the section; update row 8 and Next (8c done on branch, awaiting review and PR).
- [ ] **Step 5: Commit** `docs: pointers follow plan 8c's moves; roadmap`.

**Stop (gate):** report the comparisons to the user. Then the final whole-branch review (senior engineer only: nothing a player sees changed), PR, and the merge question per workflow.md.
