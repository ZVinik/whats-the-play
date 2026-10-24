# Plan 1: Importer and Candidate Finder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A set-agnostic Python pipeline that downloads 17Lands and Scryfall data, parses replay games, and writes the phase-1 candidate turns (expert player, opponent provably tapped out, at least two decisions) with a funnel report of how many turns survive each filter.

**Architecture:** A `wtp` package under `pipeline/`. Small focused modules: data downloads, card/ability/oracle lookups, a streaming replay reader, board snapshots and diffs, filters, and candidate extraction, tied together by a CLI (`python -m wtp ...`). No Forge yet: this plan produces the input that Plan 3 (history rebuild and expert-line matching) consumes.

**Tech Stack:** Python 3.12 (standard library only at runtime: `csv`, `gzip`, `json`, `urllib`, `dataclasses`, `argparse`), pytest for tests. Virtual environment at the repo root `.venv/` (already gitignored).

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md). Read its "Replay data", "Offline pipeline", and "Puzzle selection" sections, and [CLAUDE.md](../../../CLAUDE.md).

**Where this plan sits:** Plan 1 of 4. Plan 2: Forge Java helper (load position, legal actions, turn graph, opponent blocks). Plan 3: history rebuild and expert-line matching, including the real yield measurement. Plan 4: puzzle file, annotation, and website.

## Global Constraints

- **Set-agnostic:** no set code (e.g. `HOB`, `FRA`) appears as a literal anywhere under `pipeline/src/`. The set is always a parameter. Tests use the fake set code `TST`.
- **Expert filter (exact):** rank in `{"diamond", "mythic"}` **and** `user_game_win_rate_bucket >= 0.60` **and** `user_n_games_bucket >= 100`.
- **Opponent tapped out must be proven, not estimated** (spec, Puzzle selection 2). When in doubt, reject with a reason code.
- **Scryfall:** card data comes from the `oracle_cards` bulk file only. Every Scryfall request sends `User-Agent: WhatsThePlay/0.1` and `Accept: application/json` (CLAUDE.md).
- **17Lands data is CC BY 4.0.** Raw downloads live in `data/raw/` and derived files in `data/candidates/`; `data/` is gitignored and must never be committed.
- **No dependency** on the throwaway spike scripts or on any Arena bot code.
- Runtime code uses only the standard library. Dev dependencies, pinned: `pytest==9.1.1`, `ruff==0.17.2`, `pyright[nodejs]==1.1.414`.
- Every commit passes the pre-commit hook: `ruff check .`, `ruff format --check .`, `pyright` (standard mode), and the tests. Never bypass it with `--no-verify`; fix the code instead. Run `.venv/Scripts/python -m ruff format .` before committing.
- Follow the "Code conventions" section of CLAUDE.md: comments explain architecture and implications, code stays short, and tests come first.

## Review Focus

1. **Truncated or malformed CSV rows** (wrong column count): skipped and counted in the funnel as `malformed_rows`, never a crash. Test: Task 3, `test_malformed_rows_skipped_and_counted`.
2. **Arena IDs missing from `cards.csv` or the oracle file** (new prints, unmapped tokens): the turn is rejected with reason `unknown_card`, never a crash. Test: Task 5, `test_unknown_card_rejected`.
3. **Duplicate copies of a card** (two Bears, one attacked; one of two copies leaves play): diffs and tapped-state use multiset logic. Tests: Task 4, `test_zone_diff_multiset`; Task 5, `test_tapped_state_duplicates`.
4. **Turns that didn't happen and empty cells** (`""` vs `"0"`/`"0.0"`, turns beyond `num_turns`): treated as absent or empty, not as zero-valued turns. Test: Task 3, `test_turn_absent_when_no_life`.
5. **Play/draw turn order** (turn 1 on the play has no previous opponent turn): previous-turn mapping is correct for both. Test: Task 3, `test_previous_turn_on_play_and_draw`.

---

## File Structure

```
pipeline/
  pyproject.toml
  src/wtp/
    __init__.py
    __main__.py        # runs cli.main()
    paths.py           # data directory layout
    fetch.py           # 17Lands + Scryfall downloads
    cards.py           # CardDb (cards.csv), AbilityDb (abilities.csv)
    oracle.py          # OracleDb (Scryfall oracle_cards) + card-text predicates
    replay.py          # GameMeta, TurnSummary, Game, iter_games, turn order
    board.py           # Board snapshots, ZoneDiff, TurnDiff
    filters.py         # expert, tapped-out proof, tapped state, decisions, rebuild notes
    candidates.py      # Candidate, Funnel, find_candidates, JSON output
    cli.py             # argparse entry point
  tests/
    conftest.py        # fixture builders (replay CSV, cards.csv, abilities.csv, oracle JSONL)
    test_fetch.py  test_cards.py  test_oracle.py  test_replay.py
    test_board.py  test_filters.py  test_candidates.py  test_cli.py
```

Commands used throughout (from the repo root, Git Bash):

- Test: `.venv/Scripts/python -m pytest pipeline/tests -q`
- Run: `.venv/Scripts/python -m wtp <command>`

---

### Task 1: Package scaffold, paths, and card/ability lookups

**Files:**
- Create: `pipeline/pyproject.toml`, `pipeline/src/wtp/__init__.py`, `pipeline/src/wtp/__main__.py`, `pipeline/src/wtp/paths.py`, `pipeline/src/wtp/cards.py`
- Test: `pipeline/tests/conftest.py`, `pipeline/tests/test_cards.py`

**Interfaces:**
- Produces:
  - `paths.DATA_DIR: Path` (repo root `/data`), `paths.raw_dir() -> Path`, `paths.candidates_dir() -> Path`, `paths.replay_file(set_code: str) -> Path` (`data/raw/replay_data_public.{SET}.PremierDraft.csv.gz`), `paths.cards_csv() -> Path`, `paths.abilities_csv() -> Path`, `paths.oracle_file() -> Path` (`data/raw/scryfall-oracle-cards.jsonl.gz`). All take an optional `data_dir: Path | None` override.
  - `@dataclass(frozen=True) class CardInfo: arena_id: int; name: str; expansion: str; rarity: str; types: str; mana_value: int` with property `is_token -> bool` (`rarity == "token"`).
  - `class CardDb`: `from_csv(path: Path) -> CardDb`, `get(arena_id: int) -> CardInfo | None`, `name(arena_id: int) -> str | None`, `set_cards(set_code: str) -> list[CardInfo]` (non-token rows with that expansion).
  - `class AbilityDb`: `from_csv(path: Path) -> AbilityDb`, `text(ability_id: int) -> str | None`.
  - conftest fixtures: `write_cards_csv(path, rows: list[tuple[int, str, str, str, str, int]]) -> Path` (id, expansion, name, rarity, types, mana_value), `write_abilities_csv(path, rows: list[tuple[int, str]]) -> Path`.

- [ ] **Step 1: Create `pipeline/pyproject.toml`**

Project `wtp`, `requires-python = ">=3.12"`, src layout (`[tool.setuptools.packages.find] where = ["src"]`), optional dependency group `dev = ["pytest==9.1.1", "ruff==0.17.2", "pyright[nodejs]==1.1.414"]` (pinned to the versions already in `.venv`), `[tool.pytest.ini_options] testpaths = ["tests"]`. Style and type settings already live at the repo root (`ruff.toml`, `pyrightconfig.json`); don't duplicate them in this file.

- [ ] **Step 2: Install into the existing virtual environment**

`.venv/` already exists with ruff, pyright, and pytest installed. The repo's pre-commit hook (`.githooks/pre-commit`, enabled with `git config core.hooksPath .githooks`) runs `ruff check`, `ruff format --check`, `pyright`, and `pytest` on every commit once `pipeline/` exists.

Run: `.venv/Scripts/python -m pip install -e "pipeline[dev]"`
Expected: ends with `Successfully installed ... wtp-...`

- [ ] **Step 3: Write the failing tests**

```python
# pipeline/tests/test_cards.py
def test_card_db_lookup(tmp_path):
    p = write_cards_csv(tmp_path / "cards.csv", [
        (1, "TST", "Forest", "basic", "Land - Forest", 0),
        (10, "TST", "Bear", "common", "Creature - Bear", 2),
        (20, "TTST", "Treasure", "token", "Artifact - Treasure", 0),
        (99, "OLD", "Other Set Card", "common", "Creature - Elf", 1),
    ])
    db = CardDb.from_csv(p)
    assert db.name(10) == "Bear"
    assert db.get(20).is_token is True
    assert db.get(10).mana_value == 2
    assert db.get(12345) is None
    assert [c.name for c in db.set_cards("TST")] == ["Forest", "Bear"]

def test_ability_db_lookup(tmp_path):
    p = write_abilities_csv(tmp_path / "abilities.csv", [(205208, "Ferocious — put a +1/+1 counter on CARDNAME.")])
    db = AbilityDb.from_csv(p)
    assert "+1/+1 counter" in db.text(205208)
    assert db.text(1) is None

def test_paths_layout(tmp_path):
    assert paths.replay_file("TST", data_dir=tmp_path) == tmp_path / "raw" / "replay_data_public.TST.PremierDraft.csv.gz"
    assert paths.oracle_file(data_dir=tmp_path).name == "scryfall-oracle-cards.jsonl.gz"
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_cards.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'wtp.cards'` (or import errors)

- [ ] **Step 5: Implement `paths.py` and `cards.py`**

`cards.csv` columns: `id,expansion,name,rarity,color_identity,mana_value,types,is_booster`. `abilities.csv` columns: `id,text`. Parse with `csv.DictReader`; `mana_value` may be a float string, so store `int(float(...))`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: `3 passed`

- [ ] **Step 7: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): scaffold wtp package with card and ability lookups"
```

---

### Task 2: Oracle lookups and card-text predicates

**Files:**
- Create: `pipeline/src/wtp/oracle.py`
- Modify: `pipeline/tests/conftest.py` (add `write_oracle_jsonl`)
- Test: `pipeline/tests/test_oracle.py`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `@dataclass(frozen=True) class OracleCard: name: str; mana_cost: str; type_line: str; oracle_text: str; keywords: tuple[str, ...]`. For multi-face cards (adventures, DFCs) `oracle_text` is the faces' texts joined with `"\n"` and `mana_cost` is the front face's.
  - `class OracleDb`: `from_jsonl_gz(path: Path) -> OracleDb`, `get(name: str) -> OracleCard | None`. Looks up by full name (`"A // B"`) and by front-face name (`"A"`).
  - `is_nonland_mana_source(card: OracleCard) -> bool`
  - `enters_tapped(card: OracleCard) -> Literal["always", "never", "conditional"]`
  - `has_free_activated_ability(card: OracleCard, *, ignore_tap_abilities: bool) -> bool`
  - `has_vigilance(card: OracleCard) -> bool`
  - `is_free_instant_speed(card: OracleCard) -> bool`
  - conftest: `write_oracle_jsonl(path, cards: list[dict]) -> Path` writing gzip JSON lines in Scryfall's shape (`name`, `mana_cost`, `type_line`, `oracle_text`, `keywords`, optional `card_faces`).

- [ ] **Step 1: Write the failing tests**

```python
# pipeline/tests/test_oracle.py
CARDS = [
    {"name": "Forest", "mana_cost": "", "type_line": "Basic Land — Forest", "oracle_text": "({T}: Add {G}.)", "keywords": []},
    {"name": "Tapland", "mana_cost": "", "type_line": "Land", "oracle_text": "This land enters tapped.\n{T}: Add {B}.", "keywords": []},
    {"name": "Checkland", "mana_cost": "", "type_line": "Land", "oracle_text": "This land enters tapped unless you control a Swamp.\n{T}: Add {B}.", "keywords": []},
    {"name": "Painland", "mana_cost": "", "type_line": "Land", "oracle_text": "As this land enters, you may pay 2 life. If you don't, it enters tapped.", "keywords": []},
    {"name": "Mana Elf", "mana_cost": "{G}", "type_line": "Creature — Elf", "oracle_text": "{T}: Add {G}.", "keywords": []},
    {"name": "Treasure", "mana_cost": "", "type_line": "Token Artifact — Treasure", "oracle_text": "{T}, Sacrifice this artifact: Add one mana of any color.", "keywords": []},
    {"name": "Sac Imp", "mana_cost": "{1}{B}", "type_line": "Creature — Imp", "oracle_text": "Sacrifice this creature: Target creature gets -1/-1 until end of turn.", "keywords": []},
    {"name": "Pinger", "mana_cost": "{2}{R}", "type_line": "Creature — Goblin", "oracle_text": "{T}: This creature deals 1 damage to any target.", "keywords": []},
    {"name": "Pump Bear", "mana_cost": "{1}{G}", "type_line": "Creature — Bear", "oracle_text": "{2}{G}: This creature gets +1/+1 until end of turn.", "keywords": []},
    {"name": "Hawk", "mana_cost": "{1}{W}", "type_line": "Creature — Bird", "oracle_text": "Flying, vigilance", "keywords": ["Flying", "Vigilance"]},
    {"name": "Free Bolt", "mana_cost": "{0}", "type_line": "Instant", "oracle_text": "Free Bolt deals 1 damage to any target.", "keywords": []},
    {"name": "Hero // Quest", "type_line": "Creature — Human // Sorcery — Adventure", "keywords": [],
     "card_faces": [{"name": "Hero", "mana_cost": "{1}{W}", "oracle_text": "Lifelink"}, {"name": "Quest", "mana_cost": "{W}", "oracle_text": "Draw a card."}]},
]

def db(tmp_path):
    return OracleDb.from_jsonl_gz(write_oracle_jsonl(tmp_path / "o.jsonl.gz", CARDS))

def test_lookup_full_and_front_face(tmp_path):
    d = db(tmp_path)
    assert d.get("Hero").name == "Hero // Quest"
    assert d.get("Hero // Quest").mana_cost == "{1}{W}"
    assert "Draw a card." in d.get("Hero").oracle_text
    assert d.get("Nope") is None

def test_nonland_mana_source(tmp_path):
    d = db(tmp_path)
    assert is_nonland_mana_source(d.get("Mana Elf"))
    assert is_nonland_mana_source(d.get("Treasure"))
    assert not is_nonland_mana_source(d.get("Forest"))
    assert not is_nonland_mana_source(d.get("Pump Bear"))

def test_enters_tapped(tmp_path):
    d = db(tmp_path)
    assert enters_tapped(d.get("Tapland")) == "always"
    assert enters_tapped(d.get("Checkland")) == "conditional"
    assert enters_tapped(d.get("Painland")) == "conditional"
    assert enters_tapped(d.get("Forest")) == "never"

def test_free_activated_ability(tmp_path):
    d = db(tmp_path)
    assert has_free_activated_ability(d.get("Sac Imp"), ignore_tap_abilities=False)
    assert has_free_activated_ability(d.get("Pinger"), ignore_tap_abilities=False)
    assert not has_free_activated_ability(d.get("Pinger"), ignore_tap_abilities=True)
    assert not has_free_activated_ability(d.get("Mana Elf"), ignore_tap_abilities=False)  # mana ability
    assert not has_free_activated_ability(d.get("Pump Bear"), ignore_tap_abilities=False)  # costs mana

def test_vigilance_and_free_spells(tmp_path):
    d = db(tmp_path)
    assert has_vigilance(d.get("Hawk"))
    assert is_free_instant_speed(d.get("Free Bolt"))
    assert not is_free_instant_speed(d.get("Pump Bear"))
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_oracle.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `oracle.py`**

Rules the tests don't fully pin (apply to each line of `oracle_text` after removing parenthesized reminder text):
- An **activated ability** is a line `COST: EFFECT` where `COST` contains no `"` and the line doesn't start with a loyalty marker (`+N`, `−N`, `-N`, `0`).
- A **mana ability** is an activated ability whose `EFFECT` starts with `Add`.
- **Free** means `COST` contains no `{...}` symbol other than `{T}` and `{Q}`. With `ignore_tap_abilities=True`, abilities whose cost contains `{T}` don't count.
- `is_nonland_mana_source`: the type line has no `Land`, and the card has a mana ability.
- `enters_tapped`: find sentences (case-insensitive) containing `enters tapped` or `enters the battlefield tapped`. None → `"never"`; any such sentence also containing `unless` or the word `if` → `"conditional"`; else `"always"`.
- `is_free_instant_speed`: `mana_cost` is `""` or `"{0}"`, the type line is not a land, and (the type line contains `Instant` or `"Flash"` is in keywords).

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): add Scryfall oracle lookups and card-text predicates"
```

---

### Task 3: Streaming replay reader

**Files:**
- Create: `pipeline/src/wtp/replay.py`
- Modify: `pipeline/tests/conftest.py` (add `game_row`, `write_replay`)
- Test: `pipeline/tests/test_replay.py`

**Interfaces:**
- Produces:
  - `Side = Literal["user", "oppo"]`
  - `@dataclass(frozen=True) class GameMeta: expansion: str; event_type: str; draft_id: str; match_number: int; game_number: int; rank: str; win_rate_bucket: float | None; n_games_bucket: int | None; on_play: bool; num_turns: int; won: bool; deck: dict[str, int]` with property `key -> str` = `f"{draft_id}:{match_number}:{game_number}"`.
  - `@dataclass(frozen=True) class TurnSummary` with one field per per-turn column suffix. Id-list columns are `tuple[int, ...]` (default `()`); numeric columns are `float` (default `0.0`). The fields: `cards_drawn, cards_tutored, cards_discarded, lands_played, creatures_cast, non_creatures_cast, user_instants_sorceries_cast, oppo_instants_sorceries_cast, user_abilities, oppo_abilities, creatures_attacked, creatures_blocked, creatures_unblocked, creatures_blocking, user_creatures_killed_combat, oppo_creatures_killed_combat, user_creatures_killed_non_combat, oppo_creatures_killed_non_combat, eot_user_cards_in_hand, eot_user_lands_in_play, eot_oppo_lands_in_play, eot_user_creatures_in_play, eot_oppo_creatures_in_play, eot_user_non_creatures_in_play, eot_oppo_non_creatures_in_play` (id lists); `oppo_combat_damage_taken, user_combat_damage_taken, user_mana_spent, oppo_mana_spent, eot_oppo_cards_in_hand, eot_user_life, eot_oppo_life, cards_drawn_or_tutored` (numbers).
  - `@dataclass class Game: meta: GameMeta; opening_hand: tuple[int, ...]; turns: dict[tuple[Side, int], TurnSummary]`
  - `@dataclass class ReadStats: rows: int = 0; malformed_rows: int = 0`
  - `iter_games(path: Path, keep: Callable[[GameMeta], bool] | None = None, stats: ReadStats | None = None) -> Iterator[Game]`. Turn columns are parsed only for games that `keep` accepts.
  - `previous_turn(meta: GameMeta, side: Side, n: int) -> tuple[Side, int] | None`: the turn that happened just before `(side, n)`.
  - conftest: `game_row(**overrides: str) -> dict[str, str]`, a meta-only row with defaults `expansion="TST", event_type="PremierDraft", draft_id="d1", match_number="1", game_number="1", rank="mythic", user_game_win_rate_bucket="0.62", user_n_games_bucket="100", on_play="True", num_turns="4", won="True", opening_hand="1|10"`; `write_replay(path, rows: list[dict[str, str]], extra_raw_lines: list[str] = []) -> Path` writing a gzip CSV whose header is the union of keys (missing cells empty), then any raw lines.

- [ ] **Step 1: Write the failing tests**

```python
# pipeline/tests/test_replay.py
def test_iter_games_parses_meta(tmp_path):
    p = write_replay(tmp_path / "r.csv.gz", [game_row(**{"deck_Azog  Moria's Ruin": "1", "deck_Forest": "8"})])
    (g,) = list(iter_games(p))
    assert g.meta.rank == "mythic" and g.meta.win_rate_bucket == 0.62 and g.meta.n_games_bucket == 100
    assert g.meta.on_play is True and g.meta.key == "d1:1:1"
    assert g.meta.deck == {"Azog, Moria's Ruin": 1, "Forest": 8}
    assert g.opening_hand == (1, 10)

def test_parse_turn_lists_and_numbers(tmp_path):
    row = game_row(user_turn_3_creatures_cast="10|10", user_turn_3_eot_oppo_cards_in_hand="5.0",
                   user_turn_3_eot_user_life="18.0", user_turn_3_oppo_mana_spent="0.0")
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    t = g.turns[("user", 3)]
    assert t.creatures_cast == (10, 10)
    assert t.eot_oppo_cards_in_hand == 5.0 and t.eot_user_life == 18.0
    assert t.lands_played == ()

def test_turn_absent_when_no_life(tmp_path):
    row = game_row(user_turn_2_lands_played="1", user_turn_2_eot_user_life="")
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    assert ("user", 2) not in g.turns

def test_malformed_rows_skipped_and_counted(tmp_path):
    stats = ReadStats()
    p = write_replay(tmp_path / "r.csv.gz", [game_row()], extra_raw_lines=["TST,PremierDraft,truncated"])
    assert len(list(iter_games(p, stats=stats))) == 1
    assert stats.rows == 2 and stats.malformed_rows == 1

def test_keep_filter_skips_games(tmp_path):
    p = write_replay(tmp_path / "r.csv.gz", [game_row(rank="bronze"), game_row(draft_id="d2")])
    assert [g.meta.draft_id for g in iter_games(p, keep=lambda m: m.rank == "mythic")] == ["d2"]

def test_previous_turn_on_play_and_draw():
    on_play = GameMeta(**META_DEFAULTS, on_play=True)
    on_draw = GameMeta(**META_DEFAULTS, on_play=False)
    assert previous_turn(on_play, "user", 1) is None
    assert previous_turn(on_play, "user", 3) == ("oppo", 2)
    assert previous_turn(on_play, "oppo", 3) == ("user", 3)
    assert previous_turn(on_draw, "user", 3) == ("oppo", 3)
    assert previous_turn(on_draw, "oppo", 1) is None
```

(`META_DEFAULTS` is a conftest dict of every `GameMeta` field except `on_play`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_replay.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `replay.py`**

- Open with `gzip.open(path, "rt", newline="", encoding="utf-8", errors="replace")`, set `csv.field_size_limit(2**31 - 1)`, and build a header→index map once.
- A row whose length differs from the header counts as malformed and is skipped.
- Deck columns: `deck_<suffix>` with a non-empty, non-zero count. Restore the name by replacing `"  "` (two spaces) with `", "`.
- A turn `(side, n)` exists only if `{side}_turn_{n}_eot_user_life` is non-empty. Scan `n` from 1 to 30, the largest turn column in the data.
- Id lists split on `|`; empty cells give `()`. Numbers are `float(cell)`; empty gives `0.0`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): add streaming 17Lands replay reader"
```

---

### Task 4: Board snapshots and zone diffs

**Files:**
- Create: `pipeline/src/wtp/board.py`
- Test: `pipeline/tests/test_board.py`

**Interfaces:**
- Consumes: `Game`, `TurnSummary`, `previous_turn` (Task 3).
- Produces:
  - `@dataclass(frozen=True) class Board: user_hand: tuple[int, ...]; user_lands: tuple[int, ...]; user_creatures: tuple[int, ...]; user_other: tuple[int, ...]; oppo_lands: tuple[int, ...]; oppo_creatures: tuple[int, ...]; oppo_other: tuple[int, ...]; oppo_hand_count: int; user_life: int; oppo_life: int`
  - `board_at_end(t: TurnSummary) -> Board`
  - `start_board(game: Game, n: int) -> Board | None`: the board at the start of the user's turn `n` first main phase, i.e. the end of the previous turn plus `cards_drawn` of user turn `n` added to the hand. `None` if there is no previous turn or user turn `n` doesn't exist.
  - `@dataclass(frozen=True) class ZoneDiff: entered: tuple[int, ...]; left: tuple[int, ...]`
  - `zone_diff(before: Sequence[int], after: Sequence[int]) -> ZoneDiff` (multiset difference, results sorted)
  - `@dataclass(frozen=True) class TurnDiff: user_hand: ZoneDiff; user_lands: ZoneDiff; user_creatures: ZoneDiff; user_other: ZoneDiff; oppo_lands: ZoneDiff; oppo_creatures: ZoneDiff; oppo_other: ZoneDiff`
  - `turn_diff(start: Board, end: Board) -> TurnDiff`

- [ ] **Step 1: Write the failing tests**

```python
# pipeline/tests/test_board.py
def test_zone_diff_multiset():
    d = zone_diff([10, 10, 11], [10, 12])
    assert d.entered == (12,) and d.left == (10, 11)

def test_start_board_adds_drawn_cards(tmp_path):
    row = game_row(on_play="False",
                   oppo_turn_3_eot_user_life="20.0", oppo_turn_3_eot_oppo_life="19.0",
                   oppo_turn_3_eot_user_cards_in_hand="1|10", oppo_turn_3_eot_oppo_cards_in_hand="4.0",
                   oppo_turn_3_eot_oppo_creatures_in_play="11",
                   user_turn_3_eot_user_life="20.0", user_turn_3_cards_drawn="12")
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [row])))
    b = start_board(g, 3)
    assert sorted(b.user_hand) == [1, 10, 12]
    assert b.oppo_creatures == (11,) and b.oppo_hand_count == 4 and b.oppo_life == 19

def test_exiled_creature_shows_as_left():
    start = Board(user_hand=(30,), user_lands=(1, 1), user_creatures=(10,), user_other=(),
                  oppo_lands=(2,), oppo_creatures=(11, 13), oppo_other=(), oppo_hand_count=3, user_life=20, oppo_life=20)
    end = replace(start, user_hand=(), oppo_creatures=(13,))
    d = turn_diff(start, end)
    assert d.oppo_creatures.left == (11,) and d.user_hand.left == (30,)

def test_start_board_none_without_previous_turn(tmp_path):
    (g,) = list(iter_games(write_replay(tmp_path / "r.csv.gz", [game_row(user_turn_1_eot_user_life="20.0")])))
    assert start_board(g, 1) is None
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_board.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `board.py`**

Life and hand counts come from the previous turn's `eot_*` fields, cast to `int`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): add board snapshots and multiset zone diffs"
```

---

### Task 5: Filters

**Files:**
- Create: `pipeline/src/wtp/filters.py`
- Test: `pipeline/tests/test_filters.py`

**Interfaces:**
- Consumes: `CardDb`, `AbilityDb` (Task 1); `OracleDb` and the predicates (Task 2); `Game`, `GameMeta`, `previous_turn` (Task 3); `start_board` (Task 4).
- Produces:
  - Constants `EXPERT_RANKS = frozenset({"diamond", "mythic"})`, `MIN_WIN_RATE = 0.60`, `MIN_GAMES = 100`.
  - `is_expert(meta: GameMeta) -> bool`
  - `@dataclass(frozen=True) class Lookups: cards: CardDb; abilities: AbilityDb; oracle: OracleDb; set_has_free_spells: bool`, plus `Lookups.load(set_code: str, cards: CardDb, abilities: AbilityDb, oracle: OracleDb) -> Lookups`, which sets `set_has_free_spells` = any `set_cards(set_code)` card whose oracle entry `is_free_instant_speed`.
  - `@dataclass(frozen=True) class Check: ok: bool; reason: str` (`reason == "ok"` when `ok`).
  - `opponent_provably_tapped_out(game: Game, n: int, lk: Lookups) -> Check`. Reason codes: `no_previous_turn`, `unknown_card`, `no_lands`, `conditional_tapped_land`, `nonland_mana_source`, `mana_unspent`, `spent_during_turn`, `acted_during_turn`, `free_ability`, `free_spell_possible`.
  - `opponent_creature_tapped(game: Game, n: int, lk: Lookups) -> tuple[tuple[int, bool], ...] | None`: one `(arena_id, tapped)` per opponent creature at the start of user turn `n`, in board order. `None` when it can't be proven.
  - `decision_count(t: TurnSummary) -> int`
  - `rebuild_notes(game: Game, n: int, lk: Lookups) -> tuple[str, ...]`: sorted unique codes from `token`, `noncreature_permanent`, `counters`, `amass`.

- [ ] **Step 1: Write the failing tests**

Shared fixture `lk` (conftest): cards `1 Forest (Land)`, `2 Swamp (Land)`, `3 Tapland (Land)`, `4 Checkland (Land)`, `10 Bear`, `11 Hawk`, `12 Sac Imp`, `13 Mana Elf`, `14 Pinger`, `20 Treasure (token)`, and the oracle entries from Task 2's `CARDS`, with abilities `205208` = "Ferocious — ... put a +1/+1 counter on CARDNAME.", `205157` = "Whenever you cast a noncreature spell, amass Goblins 1.", `300` = "{T}: CARDNAME deals 1 damage to any target." A helper `tapped_out_game(**overrides)` builds an on-the-draw game whose opponent turn 3 ends with lands `(2, 2, 2)`, mana spent `3.0`, creatures `(10,)`, hand count `4.0`, and whose user turn 3 exists with `oppo_mana_spent` `0.0`; overrides replace any column.

```python
# pipeline/tests/test_filters.py
@pytest.mark.parametrize("rank,wr,ng,expected", [
    ("mythic", 0.60, 100, True), ("diamond", 0.70, 500, True), ("platinum", 0.80, 1000, False),
    ("diamond", 0.58, 100, False), ("diamond", 0.60, 50, False), ("mythic", None, 100, False)])
def test_is_expert(rank, wr, ng, expected):
    assert is_expert(GameMeta(**{**META_DEFAULTS, "on_play": True, "rank": rank, "win_rate_bucket": wr, "n_games_bucket": ng})) is expected

def test_tapped_out_ok(lk, tmp_path):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path), 3, lk) == Check(True, "ok")

@pytest.mark.parametrize("overrides,reason", [
    ({"oppo_turn_3_oppo_mana_spent": "2.0"}, "mana_unspent"),
    ({"oppo_turn_3_eot_oppo_non_creatures_in_play": "20"}, "nonland_mana_source"),
    ({"oppo_turn_3_eot_oppo_creatures_in_play": "13"}, "nonland_mana_source"),
    ({"oppo_turn_3_lands_played": "4", "oppo_turn_3_eot_oppo_lands_in_play": "2|2|4"}, "conditional_tapped_land"),
    ({"user_turn_3_oppo_mana_spent": "1.0"}, "spent_during_turn"),
    ({"user_turn_3_oppo_instants_sorceries_cast": "10"}, "acted_during_turn"),
    ({"oppo_turn_3_eot_oppo_creatures_in_play": "12"}, "free_ability"),
    ({"oppo_turn_3_eot_oppo_lands_in_play": "", "oppo_turn_3_oppo_mana_spent": "0.0"}, "no_lands"),
])
def test_tapped_out_rejections(lk, tmp_path, overrides, reason):
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path, **overrides), 3, lk) == Check(False, reason)

def test_entered_tapped_land_not_counted(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_lands_played="3", oppo_turn_3_eot_oppo_lands_in_play="2|2|3",
                        oppo_turn_3_oppo_mana_spent="2.0")
    assert opponent_provably_tapped_out(g, 3, lk).ok

def test_free_spell_possible(lk, tmp_path):
    lk2 = replace(lk, set_has_free_spells=True)
    assert opponent_provably_tapped_out(tapped_out_game(tmp_path), 3, lk2) == Check(False, "free_spell_possible")

def test_unknown_card_rejected(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="77777")
    assert opponent_provably_tapped_out(g, 3, lk) == Check(False, "unknown_card")

def test_tapped_state_attack_and_vigilance(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="10|11", oppo_turn_3_creatures_attacked="10|11")
    assert opponent_creature_tapped(g, 3, lk) == ((10, True), (11, False))

def test_tapped_state_duplicates(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="10|10", oppo_turn_3_creatures_attacked="10")
    assert sorted(opponent_creature_tapped(g, 3, lk)) == [(10, False), (10, True)]

def test_tapped_state_unknown_after_tap_ability(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_creatures_in_play="14", oppo_turn_3_oppo_abilities="300")
    assert opponent_creature_tapped(g, 3, lk) is None

def test_decision_count():
    t = TurnSummary(lands_played=(1,), creatures_cast=(10,), creatures_attacked=(11, 12), user_abilities=(205208,))
    assert decision_count(t) == 4  # abilities are excluded: the column also logs triggers

def test_rebuild_notes(lk, tmp_path):
    g = tapped_out_game(tmp_path, oppo_turn_3_eot_oppo_non_creatures_in_play="20",
                        user_turn_2_eot_user_life="20.0", user_turn_2_user_abilities="205208|205157")
    assert rebuild_notes(g, 3, lk) == ("amass", "counters", "noncreature_permanent", "token")
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_filters.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `filters.py`**

`opponent_provably_tapped_out`, with checks in this order (the first failure wins, which the parametrized test relies on):
1. `previous_turn(meta, "user", n)` exists, else `no_previous_turn`.
2. Every arena ID on the opponent's start board (lands, creatures, other) resolves in `CardDb` **and** `OracleDb` (by `CardDb` name), else `unknown_card`.
3. The opponent has at least one land, else `no_lands`.
4. Any land in the previous turn's `lands_played` with `enters_tapped == "conditional"` gives `conditional_tapped_land`.
5. Any opponent creature or other permanent that `is_nonland_mana_source` gives `nonland_mana_source`.
6. `usable = len(lands) - count(lands_played with enters_tapped == "always")`. The previous turn's `oppo_mana_spent < usable` gives `mana_unspent`.
7. User turn `n`: `oppo_mana_spent > 0` gives `spent_during_turn`; non-empty `oppo_instants_sorceries_cast` gives `acted_during_turn`.
8. Any opponent creature or other permanent with `has_free_activated_ability(..., ignore_tap_abilities=False)`, or any opponent land with `has_free_activated_ability(..., ignore_tap_abilities=True)` (lands are tapped), gives `free_ability`.
9. `lk.set_has_free_spells` and `oppo_hand_count > 0` gives `free_spell_possible`.

`opponent_creature_tapped`:
- Return `None` if any ability ID in the previous turn's `oppo_abilities` has text containing `{T}`. The data doesn't say which permanent used it.
- Otherwise, match `creatures_attacked` against the creatures as multisets. Each matched creature is tapped unless it `has_vigilance`.

`rebuild_notes`:
- `token`: any card on the start board `is_token`.
- `noncreature_permanent`: either side's `other` zone is non-empty.
- `counters` / `amass`: any ability text logged for either side in turns before `n` contains `counter` / `amass`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): add expert, provable tapped-out, and rebuild filters"
```

---

### Task 6: Candidate extraction and funnel

**Files:**
- Create: `pipeline/src/wtp/candidates.py`
- Test: `pipeline/tests/test_candidates.py`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces:
  - `@dataclass(frozen=True) class Candidate: set_code: str; game_key: str; turn: int; rank: str; win_rate_bucket: float; n_games_bucket: int; on_play: bool; won: bool; start: Board; opp_creature_tapped: tuple[tuple[int, bool], ...]; recorded: TurnSummary; diff: TurnDiff; decisions: int; rebuild_notes: tuple[str, ...]`
  - `@dataclass class Funnel: counts: Counter[str]` with method `as_dict() -> dict[str, int]`. Keys used: `rows`, `malformed_rows`, `other_set`, `games`, `expert_games`, `turns_examined`, `reject:<reason>` (one per `Check` reason, plus `reject:tapped_state_unknown`, `reject:few_decisions`), `candidates`, `candidates_simple` (empty `rebuild_notes`).
  - `find_candidates(path: Path, set_code: str, lk: Lookups, funnel: Funnel) -> Iterator[Candidate]`: for each expert game of the set, each user turn `n >= 2` that exists and has a start board, apply in order: tapped-out check, tapped-state proof, `decision_count >= 2`.
  - `candidate_to_json(c: Candidate) -> dict` (`dataclasses.asdict`, tuples as lists) and `write_candidates(cands: Iterable[Candidate], out: Path) -> int` (JSON lines; returns the count written).

- [ ] **Step 1: Write the failing tests**

```python
# pipeline/tests/test_candidates.py
def test_one_qualifying_turn(lk, tmp_path):
    rows = [
        qualifying_row(),                         # mythic, on the draw, user turn 3 qualifies (conftest helper)
        qualifying_row(draft_id="d2", rank="gold"),
        qualifying_row(draft_id="d3", expansion="OLD"),
    ]
    funnel = Funnel(Counter())
    out = list(find_candidates(write_replay(tmp_path / "r.csv.gz", rows), "TST", lk, funnel))
    assert [(c.game_key, c.turn) for c in out] == [("d1:1:1", 3)]
    assert out[0].opp_creature_tapped == ((10, True),)
    assert out[0].diff.oppo_creatures.left == (10,)
    f = funnel.as_dict()
    assert f["games"] == 2 and f["other_set"] == 1 and f["expert_games"] == 1 and f["candidates"] == 1

def test_few_decisions_rejected(lk, tmp_path):
    row = qualifying_row(user_turn_3_creatures_cast="", user_turn_3_creatures_attacked="")
    funnel = Funnel(Counter())
    assert list(find_candidates(write_replay(tmp_path / "r.csv.gz", [row]), "TST", lk, funnel)) == []
    assert funnel.as_dict()["reject:few_decisions"] == 1

def test_json_round_trip(lk, tmp_path):
    (c,) = find_candidates(write_replay(tmp_path / "r.csv.gz", [qualifying_row()]), "TST", lk, Funnel(Counter()))
    n = write_candidates([c], tmp_path / "out.jsonl")
    d = json.loads((tmp_path / "out.jsonl").read_text().splitlines()[0])
    assert n == 1 and d["game_key"] == "d1:1:1" and d["start"]["oppo_creatures"] == [10]
```

`qualifying_row(**overrides)` (conftest) extends `tapped_out_game`'s columns:
- user turn 3 plays land `1`, casts creature `10`, and attacks with `10`
- the opponent's Bear `10` attacked on opponent turn 3
- user turn 3 ends with the opponent's creatures empty (Bear removed)

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_candidates.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `candidates.py`**

Use `iter_games(path, keep=..., stats=...)`, where `keep` counts `other_set` for rows whose `expansion != set_code`, counts `games` for the rest, and returns `is_expert(meta)`. Copy `ReadStats` into the funnel at the end.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): extract candidate turns with a filter funnel"
```

---

### Task 7: Downloads and CLI

**Files:**
- Create: `pipeline/src/wtp/fetch.py`, `pipeline/src/wtp/cli.py`
- Modify: `pipeline/src/wtp/__main__.py`
- Test: `pipeline/tests/test_fetch.py`, `pipeline/tests/test_cli.py`

**Interfaces:**
- Consumes: `paths` (Task 1), `CardDb`/`AbilityDb` (Task 1), `OracleDb` (Task 2), `Lookups` (Task 5), `find_candidates`/`write_candidates`/`Funnel` (Task 6).
- Produces:
  - `Opener = Callable[[str, dict[str, str]], IO[bytes]]` (URL and headers in, readable byte stream out). The default uses `urllib.request.urlopen(Request(url, headers=headers))`.
  - `SCRYFALL_HEADERS = {"User-Agent": "WhatsThePlay/0.1", "Accept": "application/json"}`
  - `REPLAY_URL = "https://17lands-public.s3.amazonaws.com/analysis_data/replay_data/replay_data_public.{set_code}.PremierDraft.csv.gz"`, `CARDS_URL = "https://17lands-public.s3.amazonaws.com/analysis_data/cards/cards.csv"`, `ABILITIES_URL = "https://17lands-public.s3.amazonaws.com/analysis_data/cards/abilities.csv"`, `SCRYFALL_BULK_INDEX = "https://api.scryfall.com/bulk-data"`
  - `class NotPublished(Exception)`
  - `fetch_17lands(set_code: str, data_dir: Path | None = None, *, force: bool = False, opener: Opener = default_opener) -> list[Path]`: downloads the replay, cards, and abilities files and skips any that already exist unless `force`. HTTP 403/404 on the replay file raises `NotPublished(f"17Lands hasn't published replay data for {set_code} yet")`.
  - `fetch_scryfall(data_dir: Path | None = None, *, force: bool = False, opener: Opener = default_opener) -> Path`: reads the bulk index, takes the entry with `type == "oracle_cards"`, and downloads its `jsonl_download_uri` to `paths.oracle_file()`. Every request uses `SCRYFALL_HEADERS`.
  - Downloads stream to `<target>.part` and are renamed when complete, so an interrupted download never leaves a file that looks finished.
  - `cli.main(argv: list[str] | None = None) -> int` with subcommands:
    - `fetch --set SET [--force]`: runs both fetches. On `NotPublished`, prints the message to stderr and returns `1`.
    - `candidates --set SET [--data-dir DIR] [--limit N]`: writes `data/candidates/{SET}.jsonl` and `data/candidates/{SET}-funnel.json`, and prints the funnel.

- [ ] **Step 1: Write the failing tests**

```python
# pipeline/tests/test_fetch.py
def fake_opener(responses: dict[str, bytes | int], log: list):
    def open_(url, headers):
        log.append((url, headers))
        r = responses[url]
        if isinstance(r, int):
            raise urllib.error.HTTPError(url, r, "err", {}, None)
        return io.BytesIO(r)
    return open_

def test_fetch_17lands_downloads_and_skips_existing(tmp_path):
    log = []
    resp = {REPLAY_URL.format(set_code="TST"): b"r", CARDS_URL: b"c", ABILITIES_URL: b"a"}
    fetch_17lands("TST", tmp_path, opener=fake_opener(resp, log))
    assert paths.replay_file("TST", data_dir=tmp_path).read_bytes() == b"r"
    log.clear()
    fetch_17lands("TST", tmp_path, opener=fake_opener(resp, log))
    assert log == []

def test_fetch_17lands_not_published(tmp_path):
    with pytest.raises(NotPublished, match="TST"):
        fetch_17lands("TST", tmp_path, opener=fake_opener({REPLAY_URL.format(set_code="TST"): 403}, []))

def test_fetch_scryfall_uses_bulk_and_headers(tmp_path):
    log = []
    index = json.dumps({"data": [{"type": "rulings", "jsonl_download_uri": "https://x/r"},
                                 {"type": "oracle_cards", "jsonl_download_uri": "https://x/o.jsonl.gz"}]}).encode()
    fetch_scryfall(tmp_path, opener=fake_opener({SCRYFALL_BULK_INDEX: index, "https://x/o.jsonl.gz": b"o"}, log))
    assert paths.oracle_file(data_dir=tmp_path).read_bytes() == b"o"
    assert all(h == SCRYFALL_HEADERS for _, h in log)
    assert [u for u, _ in log] == [SCRYFALL_BULK_INDEX, "https://x/o.jsonl.gz"]
```

```python
# pipeline/tests/test_cli.py
def test_candidates_command_writes_outputs(tmp_path, capsys):
    data = build_data_dir(tmp_path, rows=[qualifying_row()])  # conftest: raw files under tmp_path/raw
    assert main(["candidates", "--set", "TST", "--data-dir", str(data)]) == 0
    assert len((data / "candidates" / "TST.jsonl").read_text().splitlines()) == 1
    funnel = json.loads((data / "candidates" / "TST-funnel.json").read_text())
    assert funnel["candidates"] == 1
    assert "candidates" in capsys.readouterr().out

def test_fetch_command_not_published(tmp_path, monkeypatch, capsys):
    def boom(*a, **k): raise NotPublished("17Lands hasn't published replay data for TST yet")
    monkeypatch.setattr("wtp.cli.fetch_17lands", boom)
    assert main(["fetch", "--set", "TST", "--data-dir", str(tmp_path)]) == 1
    assert "hasn't published" in capsys.readouterr().err
```

(`fetch` also accepts `--data-dir`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/Scripts/python -m pytest pipeline/tests/test_fetch.py pipeline/tests/test_cli.py -q`
Expected: FAIL with import errors

- [ ] **Step 3: Implement `fetch.py`, `cli.py`, and `__main__.py`**

The default opener for the 17Lands requests sends `User-Agent: WhatsThePlay/0.1`. Copy in 64 KB chunks.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/Scripts/python -m pytest pipeline/tests -q`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add pipeline/
git commit -m "feat(pipeline): add data downloads and CLI"
```

---

### Task 8: Run on real HOB data

No code changes unless a step fails. Data files are never committed.

- [ ] **Step 1: Fetch**

Run: `.venv/Scripts/python -m wtp fetch --set HOB`
Expected: the replay, `cards.csv`, and `abilities.csv` are skipped if already present in `data/raw/` from the spike, and `data/raw/scryfall-oracle-cards.jsonl.gz` is downloaded (about 25 MB).

- [ ] **Step 2: Extract candidates**

Run: `.venv/Scripts/python -m wtp candidates --set HOB`
Expected:
- `rows` ≈ 323,114 complete games plus `malformed_rows`
- `expert_games` = **15,676** (the spike used the same expert filter on the same file)
- `candidates` > 0 and below the spike's 12,978, since the tapped-out proof is stricter
- the funnel prints rejection counts per reason

- [ ] **Step 3: Check FRA fails cleanly**

Run: `.venv/Scripts/python -m wtp fetch --set FRA`
Expected: a clear `17Lands hasn't published replay data for FRA yet` message and exit code 1. This step confirms the set-agnostic path works.

- [ ] **Step 4: Record the funnel in the spec**

Add a line under "Spike results" in the spec with the date and the funnel's `expert_games`, `candidates`, and `candidates_simple`.

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-10-23-whats-the-play-design.md
git commit -m "docs: record HOB candidate funnel from the importer"
```
