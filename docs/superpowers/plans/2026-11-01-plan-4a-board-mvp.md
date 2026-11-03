# Plan 4a: Board MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn pinned expert-lines rows into puzzle files, and play them in a local Svelte site: click through the whole turn, Lock in, and see your decisions beside the expert's.

**Architecture:** A new `wtp puzzles` command rebuilds each pinned turn's graph from its row (position, seed, block overrides), trims every node's view to what the board shows, adds Scryfall image URLs, and writes one JSON file per puzzle under our own puzzle IDs. The site, in `site/`, is Svelte 5 + Vite + TypeScript. It holds no rules: it renders the current node, offers that node's options, and keeps the path walked as a stack, so Undo pops one step. The comparison and the "what happened" notes are pure TypeScript functions of the puzzle and two paths, computed in the browser. The spec's step 7 says to precompute notes per node. Computing them from the two paths gives the same notes without multiplying the file size by the node count.

**Tech Stack:** Python 3 (pipeline, existing), Svelte 5, Vite, TypeScript, svelte-check, Vitest, jsdom. Versions are pinned exactly in Task 3.

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md): Offline pipeline steps 6–7, Front end, Board and interaction, Comparison, Opponent decisions. The options and decisions are in the roadmap's 4a row (user, 2026-11-01).

## Global Constraints

- CLAUDE.md applies throughout. In particular:
  - The site renders puzzle content as text: no `innerHTML`, `{@html}`, `outerHTML`, `insertAdjacentHTML`, or `document.write`.
  - No third-party scripts. Images come only from `https://cards.scryfall.io`.
  - Published puzzle files hold no 17Lands identifiers: no `game_key`, no draft or match ID, no 17Lands row or turn index. The game's own turn number (`state.turn`) is board information, not an identifier, and stays (plan review ruling, 2026-11-02). Our own puzzle IDs are `<SET>-<NNN>`, e.g. `TST-001`. The game-key ↔ ID map lives only in `data/puzzles/`.
  - Pinned dependency versions. A dependency only when the standard library can't do the job.
  - Tests are test-first, use the fake set `TST`, and never read `data/`. No set code in source.
  - Every page shows, verbatim: "What's the Play? is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC."
  - Credit Scryfall without implying endorsement. Credit 17Lands with a link to https://creativecommons.org/licenses/by/4.0/ and state that the data was transformed.
  - Never crop or cover a card image's artist or copyright line. Cards on the board are whole images, scaled, never clipped.
- No deploy in 4a. The site runs with `npm run dev` or `npm run preview`.
- The opponent's hidden cards and the expert's unrevealed library never reach the puzzle file by name.
- Payments are shown and chosen but never graded on their own (roadmap, 2026-10-30). They count only through the plays held up going into the opponent's turn, which are graded.
- Timing is shown but labelled "timing not recorded: not compared". Proving timing (spec, Timing) is deferred to 4b (user, 2026-11-01), so 4a errs lenient: it never marks a timing difference wrong.
- Held-up grading is never silently absent (user, 2026-11-01). Where the user's held-up plays aren't known, the comparison says so.
- Every helper or Java question: read forge-helper/README.md and forge-helper/NOTES.md first, and append findings to NOTES.md headed "Plan 4a Task N findings" before reporting. The only Java change is Task 2a (user, 2026-11-02): real blocks keyed without land taps, and `step` honouring them.
- The opponent can't respond: puzzle selection is meant to guarantee it (tapped out, or an empty hand with nothing that uses open mana). The puzzle page says so in one line (user, 2026-11-02): "The opponent can't cast spells or activate abilities this turn. Their only choices are blocks and choices your cards or theirs ask them to make." Selection doesn't yet rule out a non-mana ability usable without mana (a sacrifice outlet, a tap ability on an untapped creature); Gate A checks the pinned turns for one.
- **Plan review rulings (user, 2026-11-02):**
  - Undo or Reset back past a block declaration or past seen library cards (a draw, scry, mill) asks first, and if confirmed the attempt is flagged in the comparison. It is not blocked.
  - Combat-trick timing (pump before or after blocks) stays ungraded in 4a. It is a must-do for 4b, not optional.
  - Holding up more than the expert: the held-up row shows the difference but is not marked wrong. The cast the user didn't make is what the comparison marks.
  - Trigger order and damage splits are graded only by outcome (which creatures die, damage to each player), never by the exact split.
  - Sacrificing a Treasure to pay is payment: ungraded. The different end board still shows. A Food sacrifice is graded like any other (user, 2026-11-02: Food gains life, it doesn't make mana).

## Review Focus

1. **One node, many paths.** The graph merges positions, so a node has no single parent. Undo must pop the walked path, never follow a parent link. Test in Task 3.
2. **Option indices skip numbers.** A rolled-back play leaves a gap. The site must follow `option.index`, never the array position. Tests in Tasks 3 and 6a.
3. **Identical cards.** Options are deduplicated by card description, so clicking Forest B or toggling Bears B may need the option that names Forest A or Bears A. Clicks and attack selection fall back to the card description when IDs miss. Tests in Task 6a.
4. **Cards with no image.** A Forge token name the oracle lacks, a hidden card, or a sampled card renders as a text card, never a broken image. Tests in Tasks 1 and 6b.
5. **Lock in before the end.** The expert's remaining decisions show as "only the expert". Test in Task 5.
6. **Whose card.** Every card mention in text says whose it is ("your Bears", "the opponent's Bears"), and the comparison compares that text, so your Bears and theirs never match. Tests in Tasks 4 and 5.
7. **A pass with something on the stack resolves it.** The button says "Resolve {top}", never "Go to combat". Test in Task 4.
8. **Choices during resolution** (an enters trigger's target, a look-at-top pick) come after a pass and are their own Decision. Test in Task 5.
9. **IDs differ across merged nodes.** A merged node's view comes from the first path found, so card IDs are compared only within one node; across nodes, cards are compared by description. Tests in Tasks 4 and 5.
10. **Every option is reachable by clicking.** Test in Task 6a.

---

## Puzzle file (format 1)

Task 1 writes this down in `docs/puzzle-format.md`, and both sides test against it:

```json
{"format": 1, "id": "TST-001", "seed": 1, "root": 0,
 "expert_path": [0, 2, 1], "uncompared": [], "held_up": [], "held_detail": "determined",
 "held_unpriced": [],
 "cards": {"Grizzly Bears": {"names": ["Grizzly Bears"],
                             "faces": ["https://cards.scryfall.io/normal/front/..."],
                             "large": ["https://cards.scryfall.io/large/front/..."],
                             "power": ["2"], "toughness": ["2"]}},
 "nodes": [{"id": 0, "kind": "priority", "phase": "MAIN1", "state": {"...": "trimmed view"},
            "options": [{"index": 0, "label": {"action": "cast", "card": 12, "face": "Shock"}, "child": 1}]}]}
```

- `nodes` are the graph's nodes, minus `path`, `fingerprint` and every `fired`. Node and option order is kept.
- `state` is the helper's view (forge-helper/README.md, View) with three changes:
  - Each player's `library` becomes `library_count`, plus a `library` holding only the cards some option label of that node names, such as a look-at-top choice.
  - Card `abilities` are dropped, except on cards whose name has no `cards` entry (tokens the oracle lacks), which render as text cards and need their rules text.
  - Everything else is kept: `exile`, `graveyard` contents, `pool`, `lands_played`, `command`, `stack`, `combat`, and every card's `tapped`, `sick`, `counters`, `attached_to`, `damage`, `keywords`, `sampled`.
- `uncompared`, `held_up`, `held_detail` and `held_unpriced` come from the row unchanged. `uncompared` holds positions in `expert_path`; `held_up` is the held plays as text, or null when the pipeline didn't grade them.
- An `end` node may carry `"held": [plays as text]`, which is what the user holds up if their line ends there. A missing `held` means not computed. It may also carry `held_unpriced`, the plays that couldn't be priced. Task 1 never writes either; Task 2b does, if Gate A says it's affordable.
- `cards` is built from the trimmed views (so an unnamed library card's name never reaches the file), keyed by the view name, once per name. A Forge token's name is looked up as `matching.view_name` gives it ("Soldier Token" → "Soldier"), but keyed by the view's own name. Names the oracle lacks are omitted. `names`, `power` and `toughness` are per face in oracle order; `faces`/`large` are per face when the faces have their own `image_uris` (transform, modal DFC), otherwise the one top-level image (adventure, split, flip). The board picks the face whose name the view shows. Images are `oracle_cards` printings, so the art may be a reprint's rather than the puzzle set's.

---

### Task 1: Puzzle builder (Python)

**Files:**
- Modify: `pipeline/src/wtp/oracle.py`: `OracleCard` (~line 17) and `_card` (~line 29).
- Create: `pipeline/src/wtp/puzzle.py`
- Create: `docs/puzzle-format.md` (the section above, as the reference).
- Test: `pipeline/tests/test_oracle.py`, `pipeline/tests/test_puzzle.py`

**Interfaces:**
- Produces:
  - `OracleCard.images: tuple[str, ...]` and `OracleCard.large_images: tuple[str, ...]`: Scryfall `image_uris.normal` and `.large`, one per face when the faces have their own `image_uris`, else the single top-level one. They are empty when absent.
  - `OracleCard.face_power`, `face_toughness: tuple[str | None, ...]`, per face in oracle order (one entry for a one-faced card). Face names are the existing `OracleCard.faces` (oracle.py ~line 24), and `OracleDb.get` already resolves a back face's name to its card.
  - `lines.label_ids` (renamed from `_label_ids`, lines.py ~line 78; its one caller is `_uncompared`, ~line 113): `puzzle.py` uses it to find the library cards an option label names.
  - `build_puzzle(row: dict, graph: dict, oracle: OracleDb, puzzle_id: str) -> dict` in `puzzle.py`.
  - `PuzzleError(Exception)`.

- [ ] **Step 1: Write the failing tests.** In `test_oracle.py`, `test_card_keeps_images_and_power` covers two cases:
  - A synthetic one-faced entry with `image_uris` gives `images == ("https://cards.scryfall.io/normal/front/x.jpg",)` and `face_power == ("2",)`.
  - A `transform` entry with per-face `image_uris` gives two images and two `face_power` entries, in face order.
  - An `adventure` entry with `card_faces` but only top-level `image_uris` gives one image.

  In `test_puzzle.py`, build a synthetic graph by hand: TST cards, a root `priority` node with a `cast` option at index 0 and `pass` at index 2 (a gap), a `targets` node, two `end` nodes, an opponent with two `hidden` hand cards, a "Soldier Token" (`token: true`, with `abilities`) on the battlefield, and a 5-card expert library where one option label names library card 41. Then:
  - `test_puzzle_has_no_17lands_ids`: `json.dumps(puzzle)` contains neither the row's `game_key` nor the key `"game_key"`, and has no `"fingerprint"`, `"path"` or `"fired"` key at any depth.
  - `test_library_trimmed_to_named_cards`: the root's expert `library_count == 5` and `library` holds only card 41. The `targets` node's `library == []`. The names of the other four library cards occur nowhere in `json.dumps(puzzle)`.
  - `test_abilities_kept_only_on_text_cards`: the token the oracle lacks keeps `abilities`; a card with a `cards` entry has none.
  - `test_cards_cover_every_view_name`: `set(puzzle["cards"])` is the names seen in trimmed views that the oracle knows. A token whose `view_name` the oracle knows ("Soldier") is keyed "Soldier Token"; one the oracle lacks is absent and raises nothing.
  - `test_expert_path_must_reach_an_end`: a row whose `path` stops at the `targets` node raises `PuzzleError`. So does one with an index no option has.
  - `test_options_keep_index_and_child`: the root's options are `[{"index":0,...,"child":1},{"index":2,...}]`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_oracle.py pipeline/tests/test_puzzle.py -q`. Expected: they FAIL, `ImportError` on `wtp.puzzle`, and an `AttributeError` for `images`.
- [ ] **Step 3: Implement.** Add the `OracleCard` fields with defaults so existing constructors still work. `build_puzzle` walks `row["path"]` from `graph["root"]` by `option.index`. It raises `PuzzleError` unless the walk ends on a `kind == "end"` node. It trims every view first and builds `cards` from the trimmed views. Output keys are exactly the format above.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command. Expected: PASS. Then run the full `pytest pipeline/tests -q` and confirm it still passes.
- [ ] **Step 5: Commit.** Message: `feat(puzzle): build format-1 puzzle files from pinned rows`.

### Task 2: `wtp puzzles` command

**Files:**
- Modify: `pipeline/src/wtp/paths.py`: add `puzzles_dir(data_dir=None) -> Path` (`data/puzzles`, private), next to `history_dir` (~line 60).
- Modify: `pipeline/src/wtp/cli.py`: add `_puzzles(args)` beside `_graph` (~line 471), plus a `puzzles` subparser in `main`, after the `graph` subparser (~line 542).
- Modify: `.gitignore`: add `site/public/puzzles/`.
- Test: `pipeline/tests/test_cli.py`

**Interfaces:**
- Consumes: `build_puzzle`, `PuzzleError` (Task 1), `build_graph(position, seed, max_nodes, block_overrides=..., verify=False, helper_factory=ForgeHelper)` (forge.py ~157), and `OracleDb.from_jsonl_gz(paths.oracle_file(...))`.
- Produces:
  - `python -m wtp puzzles --set SET --from ROWS.jsonl [--data-dir DIR] [--out DIR] [--max-nodes N] [--limit N]`. The default `--out` is `site/public/puzzles` under `paths.repo_root()`. The default `--max-nodes` is expert-lines' default (1000; real pinned graphs reach 816).
  - `DIR/<id>.json` for each puzzle written by this run.
  - `DIR/index.json` as `[{"id": "TST-001"}, ...]`, in ID order, listing every `<id>.json` in `--out` (earlier runs' files included). Stale files are never deleted.
  - `paths.puzzles_dir()/<SET>-ids.json` as `{"<game_key>:<turn>": "<id>"}`. It is never written under `--out`. Parse keys with `rsplit(":", 1)`, since game keys contain colons.

- [ ] **Step 1: Write the failing tests.** Patch `wtp.cli.build_graph` to return the Task 1 synthetic graph (`status: "complete"`), as `test_cli.py` already patches `build_graph` (~line 155). The oracle needs no patch: conftest's `write_oracle_jsonl` plus `--data-dir tmp_path` does it. Every test passes `--out tmp_path/...`, because the default writes into the checkout. Write three ROWS rows: two pinned and one `too_large`.
  - `test_puzzles_writes_files_and_private_map`: two files `TST-001.json` and `TST-002.json` are written, in `(game_key, turn)` order. `index.json` lists both. The ID map is in the `--data-dir` puzzles directory, and no file under `--out` contains either game key.
  - `test_puzzle_ids_are_stable`: a second run with one more pinned row keeps the first two IDs and gives the new row `TST-003`.
  - `test_puzzles_skips_a_bad_row`: a row whose rebuilt graph makes `build_puzzle` raise is reported on stderr with its ID, not written, and the run exits 0.
  - `test_puzzles_skips_a_changed_graph`: a rebuilt graph whose node count differs from the row's `nodes`, or whose `status` isn't `"complete"`, is reported and skipped.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_cli.py -q -k puzzles`. Expected: FAIL, with an unknown subcommand.
- [ ] **Step 3: Implement `_puzzles`.** It reads only rows with `reason == "pinned"`. For each one it calls `build_graph` with the row's `position`, `seed`, `block_overrides or None` (no overrides means the graph was asked for without any, cli.py ~178–183) and `verify=False`. It skips and reports the row unless `graph["status"] == "complete"` and `len(graph["nodes"]) == row["nodes"]`, a cheap determinism check. It prints each puzzle's node count and file size in KB. IDs are numbered from the highest in the map, zero-padded to 3 digits.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(cli): wtp puzzles writes puzzle files under our own IDs`.

### Task 2a: Real blocks keyed without land taps, and `step` honours them (Java + pipeline)

Two problems, one task, since both are about block overrides (user approved both, 2026-11-02):
- **`step` ignores overrides.** 7 of the 19 pinned HOB turns have `block_overrides`. The helper's `step` reads none (Main.java `register("step", ...)`, ~line 87: `TurnRunner.run(p, seed, path)`), so stepping an end node's `path` past combat gets the AI's blocks instead and can reach a different end, roll back, or fail. Gate A's held-up pricing and Task 2b step those paths.
- **Land taps change the key.** Overrides are looked up by the fingerprint of the position at the block declaration (Combat.java `declareBlockers`, ~line 241–247), which includes which lands are tapped. A user who paid for a main-1 spell with Mountain B instead of Mountain A reaches a different blocks position and gets Forge's AI blocks instead of the real ones. User ruling: the real blocks don't care which lands are untapped.

**The block key.** `View.blockKey(l, view)`: the fingerprint of the view with `tapped` removed from the active player's (the expert's) non-creature lands, found in the live game as `View.mergeKey` (~line 413) does. It keeps creature-lands' taps (a tapped creature-land can't attack or block) and the opponent's lands' taps (they pay block costs). Which lands the expert left untapped can't change the real opponent's blocks, since the opponent can't respond this turn.

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/View.java`: add `blockKey` beside `mergeKey` (~line 413).
- Modify: `forge-helper/src/main/java/wtp/helper/Combat.java`: `declareBlockers` (~line 241) looks overrides up by `View.blockKey`. The AI's seed (`TurnRunner.nodeSeed(seed, fp)`, ~line 251) keeps the fingerprint, so AI blocks elsewhere are unchanged.
- Modify: `forge-helper/src/main/java/wtp/helper/Main.java`:
  - the `blocks` reply (~line 55–70) adds `block_key` beside `fingerprint`;
  - the `step` handler (~line 87–93) passes `blockOverrides(req)` (~line 190) to `TurnRunner.run(p, seed, path, overrides)` (TurnRunner.java ~line 129) when there is no `allow`. Replay mode (`allow`) is unchanged.
- Modify: `forge-helper/README.md`: "Block overrides" (~line 198): keys are `block_key`s from `blocks` replies, what the key ignores and why, and that `step` accepts overrides too.
- Modify: `pipeline/src/wtp/lines.py`: the override search (~line 185–216) keys `options` and the checkpoint map by `reply["block_key"]` instead of `reply["fingerprint"]` (rename the `fingerprint` dict to `block_key`). Two checkpoints that differ only in land taps now share one key and one list of assignments.
- Test: `forge-helper/src/test/java/wtp/helper/CombatTest.java`, following `blocksCommandListsAssignments` (~line 323) and its `request` helper (~line 308); `pipeline/tests/test_lines.py`, whose `blocks` helper (~line 55) fakes the reply.

- [ ] **Step 1: Write the failing tests.**
  - `CombatTest.stepHonoursBlockOverrides`, on `TWO_ATTACKERS` (~line 29):
    - Walk to the attack with both creatures, serve a `blocks` request for that path, and build an override keyed by its `block_key` where the opponent's Grizzly Bears blocks Hill Giant.
    - Extend the path with passes until the first choice whose `phase` is after the declare-blockers step (assert the phase).
    - Serve a `step` request for that path: copy `request` (~line 308) with `cmd` set to `"step"`, and add `block_overrides`.
    - Assert the reply's `state.combat` pairs Hill Giant with the Bears. Serve the same request without `block_overrides` and assert its `state.combat` differs. If the AI happens to make the same block, override with no blocks instead.
  - `CombatTest.blockKeyIgnoresWhichLandIsTapped`: a board where the expert has two Mountains and a 1-mana spell before combat. Paying with either Mountain reaches blocks positions with different `fingerprint`s and the same `block_key`, and one override keyed by it applies on both paths.
  - `CombatTest.blockKeyKeepsCreatureLandTaps` only if Forge has a creature-land card in the helper's test card pool; otherwise a `View.blockKey` unit test on two views that differ in a creature-land's tap.
  - `test_lines.py`: the `blocks` helper's reply gets `block_key`, and `test_checkpoints_sharing_a_block_key_share_overrides`: two checkpoints whose replies share a `block_key` (different `fingerprint`s) give one key in the pinned row's `block_overrides`.
- [ ] **Step 2: Run them and confirm they fail.** `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=CombatTest`, and `.venv/Scripts/python -m pytest pipeline/tests/test_lines.py -q`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the whole helper suite and rebuild the jar.** `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test`, then `vendor/maven/bin/mvn -q -f forge-helper/pom.xml package -DskipTests`, then `WTP_FORGE=1 .venv/Scripts/python -m pytest pipeline/tests/test_forge.py -q` and the full `pytest pipeline/tests -q`.
- [ ] **Step 5: Append "Plan 4a Task 2a findings" to forge-helper/NOTES.md, and commit.** Message: `feat(helper): real blocks keyed without land taps; step honours them`.

**GATE A (stop): measure.**

First, regenerate the all-candidates sample, since existing rows' override keys are fingerprints and no longer match: `python -m wtp expert-lines --set HOB --sample 50 --seed 1 --jobs 6` (~30 min wall), copied to `data/expert-lines/4a/HOB-all.jsonl`. Compare with `data/expert-lines/stall/HOB-all.jsonl`: every turn pinned there must still be pinned, with the same `path`. A lost pin is a stop. A new pin or a changed reason is recorded, with its cause.

Then run `python -m wtp puzzles --set HOB --from data/expert-lines/4a/HOB-all.jsonl`. Record in the ledger: files written, failures, total and largest size (raw, and `gzip -9` size), largest node count, and run time. If any file is over 2 MB gzipped, stop and bring it to the user before Task 3; the next step would be deduplicating repeated states. Then spot-check one file by hand against `wtp show` for the same turn, using the private ID map.

Also measure held-up pricing, using a scratch script outside `data/expert-lines/`. For each pinned graph, `step` each `end` node's `path` with `"held_up": true` and the row's `block_overrides`. Check that each reply's `fingerprint` equals the end node's, and count mismatches (a mismatch means the step didn't reproduce the graph; any is a stop). Price the expert's own end too, and compare it with the row's `held_up` (graph mode and `settle_mana`'s replay mode are different runs). A mismatch is a stop only where `held_detail == "determined"`; with "proven", `settle_mana` grouped several replay ends and the graph's end may sit in another group, so report it as data. "Untapped mana source" means an untapped permanent with a mana ability the expert controls (lands, Treasures and mana creatures alike), or mana in `pool`. Record:
- the number of end nodes per puzzle, and how many leave the expert an untapped mana source;
- seconds per priced end;
- the projected total, both for pricing every end and for pricing only the ends with untapped mana;
- the fingerprint mismatches, and whether each expert end reproduced `held_up`;
- **land taps and blocks (checks Task 2a):** for each graph with overrides, count the `attackers` nodes that differ from the expert's only in land taps, and check every one of them gets the real blocks. Any that doesn't is a stop;
- **opponent abilities:** for each pinned turn, the opponent's untapped permanents with a non-mana activated ability usable without mana (from the oracle text). Any found goes to the user, since the "can't respond" line would be wrong there.

Bring the numbers to the user, who decides one of two outcomes:
- **Affordable:** run Task 2b.
- **Too slow:** add a roadmap item, "Grade the user's held-up plays (deferred from 4a at Gate A: <measured cost>); 4b must close it", and skip 2b.

### Task 2b (only if Gate A says affordable): held-up plays per end

**Files:** `pipeline/src/wtp/puzzle.py`, `pipeline/src/wtp/cli.py` (`_puzzles`), and their tests.

**Interfaces:**
- Produces:
  - `add_held(puzzle: dict, graph: dict, held: dict[int, list[str] | None]) -> dict`: it sets `held` on the end nodes it has an entry for.
  - `wtp puzzles --held-up`: it prices each end (only the ends with untapped mana, if Gate A chose that; the others get `[]` without a call) with the helper's `step`, `"held_up": true` and the row's `block_overrides`. Each play becomes text with `history._play_text` (history.py ~line 845, as `settle_mana` ~line 1000 uses it). A reply whose `fingerprint` differs from the end node's, or an error string, leaves `held` missing on that node, never `[]`. `unpriced` plays are handled as the pipeline handles the expert's: `held` is the priced plays and the node also gets `held_unpriced`, shown as "Couldn't price: …", so both sides are graded the same way.

- [ ] **Step 1: Write the failing tests.**
  - `test_add_held_sets_only_end_nodes`.
  - `test_unpriced_play_is_listed`: a stubbed `step` reply with a non-empty `unpriced` gives `held` (the priced plays) and `held_unpriced`.
  - `test_fingerprint_mismatch_has_no_held`: a stubbed reply whose `fingerprint` differs from the end node's gives no `held` key.
  - `test_no_mana_end_is_empty_without_a_call`, if Gate A chose that rule.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_puzzle.py pipeline/tests/test_cli.py -q -k held`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(puzzle): held-up plays on each end node`.

### Task 3: Site scaffold, puzzle types and the walk

**Files:**
- Create: `site/package.json`, `site/package-lock.json`, `site/vite.config.ts`, `site/tsconfig.json`, `site/svelte.config.js`, `site/index.html`, `site/src/main.ts`
- Create: `site/src/lib/puzzle.ts` (types + `loadPuzzle`), `site/src/lib/walk.ts`
- Create: `site/src/test/fixture.ts`. It exports a hand-written TST puzzle in format 1, the **main fixture** (about 15 nodes), plus small builder helpers (`node`, `card`, `puzzle`) that later tasks use for **per-test puzzles** when a case needs something the main fixture lacks. Later tasks add cases as per-test puzzles, not by growing the main fixture. The main fixture has:
  - Board: the expert has two Mountains in hand (A, B), Shock in hand, Bears A and Bears B (identical, untapped), Bears D (with a +1/+1 counter), Elk (`sick`) and Giant on the battlefield, and an Adventure card in exile `on_adventure`. The opponent has Bears C, two `hidden` hand cards, and a tapped creature. `cards` has a `transform` entry with two faces, and a library card 41 shown in a look-at-top label.
  - Root priority (MAIN1): cast Shock (index 0), play Mountain A (1), cast the Adventure's creature from exile (2), pass (4, a gap).
  - Shock's `targets` node (your Bears A, your Bears B, the opponent's Bears C), then a `payment` node, then a MAIN1 priority node with Shock on the `stack`, whose pass resolves it.
  - The Adventure creature's cast, whose pass resolves it, then a `targets` node for its enters trigger (a resolution choice), which creates a Soldier token.
  - An `attackers` node with options `[]`, `[Bears A]` and `[Bears A, Giant]`; after the attack, the opponent's Bears C blocks Giant, then a `damage` node for Giant with two `assign` options that kill Bears C either way.
  - A MAIN2 priority node that two paths merge into (Shock then Mountain, or Mountain then Shock), where the Soldier token has different IDs on the two paths' parents.
  - Three `end` nodes: the expert's, one that differs only in which Mountain is tapped, and one that differs in a creature.
  - `expert_path`: Mountain A, Shock targeting the opponent's Bears C, its payment, resolve, cast the Adventure creature, resolve, its trigger's target, attack with Bears A and Giant, damage, end turn. Written out as indices in the file.
  - `held_up: []` (the expert casts Shock, so nothing is held), no `held` on any end. Tests needing a non-empty `held_up` use a per-test copy.

  Per-test puzzles cover: a `sampled` card and an option naming it, a `trigger_order` node, a draw, a scry (`library` shown, `library_count` dropping), and the `describe` labels the main fixture doesn't reach (modes, top/bottom, type, n, counter, face+cost, order). Each later test names the fixture or per-test puzzle it uses.
- Create: `site/src/test/safety.test.ts`
- Modify: `.githooks/pre-commit`: add a `site/` block like the graph explorer's.
- Modify: `.gitignore`: add `site/node_modules/` and `site/dist/`.

**Interfaces:**
- Produces:
  - `Puzzle`, `PuzzleNode`, `Option`, `View`, `ViewCard`, `CardInfo` types in `puzzle.ts`, mirroring format 1.
  - `loadPuzzle(json: unknown): Puzzle`. It throws `Error("unsupported puzzle format")` unless `format === 1`.
  - `walk.ts` provides:
    - `type Walk = {puzzle: Puzzle; path: number[]; explored: Set<"blocks" | "library">}`, with `path` as option indices. A flag is added when the user confirms an Undo or Reset back past blocks or past seen library cards, and flags survive later Undo and Reset.
    - `start(p): Walk`
    - `current(w): PuzzleNode`
    - `choose(w, index): Walk`: throws if the current node has no option with that `index`.
    - `undo(w): Walk`
    - `reset(w): Walk`
    - `crossesReveal(w, steps): Set<"blocks" | "library">`: what undoing `steps` steps (Reset is all of them) would go back past (user, 2026-11-02). The site warns before such an Undo and flags the attempt.
      - "blocks": a popped step chose a non-empty attack at an `attackers` node, and the opponent then had an untapped creature (so blocks were shown).
      - "library": a node reached by a popped step has a lower expert `library_count` than the node before it (a draw or mill), a non-empty expert `library` (cards looked at: scry, surveil, look-at-top), or a `sampled` card that the node before it didn't show. A card returned to hand from the battlefield or graveyard is none of these.
    - `nodesOf(p, path): PuzzleNode[]`: the nodes visited, root first.

- [ ] **Step 1 (STOP POINT): Pin the dependencies (ask first).** For each of `svelte`, `vite`, `@sveltejs/vite-plugin-svelte`, `typescript`, `svelte-check`, `vitest` and `jsdom`, take the newest stable version published at least 14 days ago. Check with `npm view <pkg> time --json`. Report those versions, the installed Node version and the expected `node_modules` size to the user, and **wait for a yes** (docs/workflow.md, large downloads). Then write them exact (no `^` or `~`) as devDependencies, pin Node in `engines` and `site/.nvmrc`, run `npm install`, and commit the lockfile.
  - Scripts: `dev`, `build`, `preview`, `check` (`svelte-check && vitest run`).
  - `vite.config.ts` sets Vitest's `environment: "jsdom"` and, for tests only (`process.env.VITEST`, as Svelte's docs do, since on Vite 6+ it replaces the default conditions), `resolve.conditions: ["browser"]` (Svelte 5's `mount` fails under Vitest without it). It sets `build.assetsInlineLimit: 0`, since inlined `data:` assets would break `img-src`.
  - In the build only, `index.html` gets this meta CSP, added by a `transformIndexHtml` hook with `apply: "build"`, because Vite's dev server injects inline scripts:
    `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cards.scryfall.io; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`
- [ ] **Step 2: Write the failing tests.**
  - `site/src/lib/walk.test.ts`:
    - `choose follows option.index, not array position`: at the root, `choose(w, 3)` reaches the pass child, and `choose(w, 2)` throws.
    - `undo pops one step from a merged node`: from MAIN2 reached by path X, `undo` returns to X's previous node, not to the other parent.
    - `reset returns to root`.
    - `loadPuzzle rejects format 2`.
    - `crossesReveal`: undoing from after the attack declaration gives `{"blocks"}`; undoing within MAIN1 gives the empty set; undoing past the per-test scry gives `{"library"}`, and past a bounce to hand gives the empty set.
  - `site/src/test/safety.test.ts`, `no HTML sinks in source`: read every file under `site/src` (Node `fs`) except this test, and assert that none matches `/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\{@html/`. A second case, `no inline styles or transitions in components`: no `.svelte` file matches `/\s(style=|(transition|animate|in|out):\w)/` (Svelte directives have no space after the colon; a CSS `transition: transform` property in a `<style>` block does and is allowed). Scan only the markup, with `<script>` and `<style>` blocks removed, so prose like "sold out:x" in code can't trip it. The CSP's `style-src 'self'` blocks inline `style="…"` attributes and the style elements Svelte transitions inject; use classes and `style:` directives.
  - `site/src/test/csp.test.ts` (with `// @vitest-environment node`), `build adds the CSP`: run Vite's `build()` into a temp `outDir` and assert that the written `index.html` contains the exact CSP string above and no inline `<script>` or `<style>` element (every script has a `src`).
- [ ] **Step 3: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL, because the modules are missing.
- [ ] **Step 4: Implement `puzzle.ts`, `walk.ts`, `main.ts`** (mounts an empty `App.svelte` placeholder) and the CSP hook.
- [ ] **Step 5: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS, and svelte-check reports 0 errors.
- [ ] **Step 6: Update the pre-commit hook.** When staged files match `^site/`, run `npm --prefix site run check`. If `site/node_modules` is missing, fail with "run npm --prefix site ci first".
- [ ] **Step 7: Commit.** Message: `feat(site): Svelte scaffold, puzzle types, and the walk`.

### Task 4: Labels as text, and what happened between nodes

**Files:**
- Create: `site/src/lib/text.ts`, `site/src/lib/events.ts`
- Test: `site/src/lib/text.test.ts`, `site/src/lib/events.test.ts`

**Interfaces:**
- Consumes: the types and `nodesOf` from Task 3.
- Produces:
  - `cardName(view: View, id: number | string): string`: `"expert"` and `"opponent"` become "you" and "the opponent". A card becomes "your {name}" or "the opponent's {name}" by the zone list it is in. A hidden card becomes "a hidden card", and an unknown ID becomes `#<id>` so a bad label stays visible, as in `tools/graph-explorer/explorer.js` (`cardName`, ~line 18).
  - `printedPT(p: Puzzle, card: ViewCard): [string, string] | null`: the P/T of the face the view shows (`cards[name]`, face by name).
  - `cardText(p: Puzzle, view: View, id): string`: `cardName` plus the card's current description: tapped, counters, attached cards, marked damage, and P/T when it differs from `printedPT`, e.g. "your Bears (tapped, +1/+1 counter)". It is for display and for `attackOption` matching (Task 6a). `describe` uses it for card mentions in `targets`, `attackers`, `cost` and `cards` labels.
  - `cardKey(view: View, id): string`: the card's stable identity for comparing across moments: name, controller, counters, attachments. Not tapped, damage, P/T or keywords, which change within a turn, so comparing by them would grade timing (a pump before or after combat), which 4a never grades. Two cards with the same `cardKey` are interchangeable in the comparison.
  - `describeKey(option, node): string`: `describe` with `cardKey` in place of `cardText`. The comparison compares these.
  - `prompt(node: PuzzleNode): string`: the question a non-priority node asks, from `node.kind` and its source (the top of the `stack`, or the spell being cast): "Shock: choose targets", "Bears' enters trigger: choose a target", "Pay {cost} or …?" for `confirm`, "Sacrifice which?" for a sacrifice `cost`, "Choose modes", "Order triggers", "Assign Giant's damage".
  - `describe(option: Option, node: PuzzleNode): string`: one line per label shape (forge-helper/README.md, Graph and Combat choices, and `Labels.java`):

    | Label | Text |
    |---|---|
    | `pass` with a non-empty `stack` | "Resolve {top of stack's name}" |
    | `pass` in MAIN1 | "Go to combat" |
    | `pass` in MAIN2 | "End turn" |
    | `pass` in a combat step | "Go to {next step}": blocks, damage, main 2 |
    | `pass` anywhere else | "Continue" |
    | `cast` | "Cast {face}" |
    | `play_land` | "Play {name}" |
    | `activate` | "Activate {name}: {ability}" |
    | `targets` | "Target {names}" |
    | `modes` | "Choose: {modes joined by '; '}" |
    | `payment` `use` | "Pay with {names}", plus " (float {colors})" when `float` is present |
    | `attackers` | "Attack with {names}", or "No attack" when empty |
    | `assign` | "{n} to {name}, ..." |
    | `cards` | "Choose {names}", or "Choose nothing" |
    | `top`/`bottom`/`graveyard` | "Top: {names}; bottom: {names}" |
    | `yes` | "Yes" or "No" |
    | `n` | "{n}" |
    | `type` | "Choose {type}" |
    | `face` + `cost` | "Pay {cost}" |
    | `order` | "Order: {texts}" |
    | `counter` | "{counter}" |
    | anything else | the label's keys and values, as text |

  - `events(before: View, after: View): string[]`. The two views may come from different runs (a merged node's view is the first path's), so cards are matched without IDs:
    1. Group each side's cards by (zone, name, controller), and cancel cards whose whole description (all state) is equal on both sides.
    2. Within a group, pair the leftover before and after cards in order: each pair is a card that stayed and changed.
    3. Leftovers that match a leftover of the same (name, controller) in another zone moved there (the destination notes).
    4. The rest entered or left (a token that left vanishes from every zone).

    Factual notes, in this order, each naming whose card it is:
    - Combat pairs from `after.combat`: "Your Giant blocked by the opponent's Bears", "Your Bears unblocked".
    - Cards that left a battlefield, by destination: "The opponent's Goblin died" (a creature to a graveyard, or a creature token that vanished), "… went to the graveyard" (a non-creature: destroyed and sacrificed look the same), "returned to hand", "exiled", "exiled until {host} leaves" (`until_leaves`).
    - Cards that entered a battlefield, including tokens created.
    - Changes to a card that stayed: counters added or removed, damage marked, P/T or keywords changed ("Your Bears gets +3/+3"), attached or unattached, tapped or untapped (non-lands).
    - Cards drawn, discarded or milled, by count for hidden cards; a drawn `sampled` card is tagged "(simulated)".
    - Life changes: "The opponent: 20 → 17".
- [ ] **Step 1: Write the failing tests.** One `describe` case per table row, using the fixture's views where it reaches them and synthetic options otherwise. A `#99` case for an ID not in the view. "Target your Bears" and "Target the opponent's Bears" differ. The pass on the node with Shock on the stack is "Resolve Shock". A `prompt` case for the enters-trigger `targets` node. For `events`: a before/after pair where blocks are declared, a creature dies and opponent life drops, expecting the three notes in that order; a pair with an identical Mountain on both sides expects no note; the merged MAIN2 node, reached by the path whose parent's token has a different ID, expects no made-up "entered" or "left" note; a per-test pair where Bears gets a +1/+1 counter expects one "changed" note, not "left" plus "entered". `cardKey` is equal for a tapped and an untapped Bears, and differs for your Bears and theirs.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement both.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): option text and between-node events`.

### Task 5: The comparison

**Files:**
- Create: `site/src/lib/compare.ts`
- Test: `site/src/lib/compare.test.ts`

**Interfaces:**
- Consumes: `nodesOf`, `describe`, `describeKey`, `cardName`, `cardKey`, `prompt`, `events`.
- Produces:
  - `type Decision = {kind: "land"|"cast"|"activate"|"attack"|"damage"|"choice"; name: string; phase: string; step: number; details: string[]; shown: string[]; outcome?: string; guessed?: string[]; ungraded?: "guessed"}`. `step` is the path position that started it; `details` are `describeKey` texts (compared), `shown` the matching `describe` texts (displayed).
  - `decisions(p: Puzzle, path: number[]): Decision[]`
  - `type Row = {status: "same"|"different"|"only_you"|"only_expert"|"noted"|"ungraded"; you?: Decision; expert?: Decision; note: string; counted: boolean}`
  - `compare(p: Puzzle, userPath: number[]): {rows: Row[]; sameEnd: boolean; blocksReal: boolean; matched: number; total: number}`

**Rules** (spec, Comparison, narrowed for 4a):
- `decisions` walks the path:
  - A priority `cast`, `play_land` or `activate` starts a Decision, named by `face` or card name, with whose card it is (`cardName`).
  - The non-priority nodes that follow it, until the next priority or attackers node, add to its `details`. Payment text is kept out of `details`, and its presence sets nothing (payment is never graded, Treasure and Food sacrifices included).
  - A non-priority node reached right after a `pass` is a resolution choice: a Decision of kind "choice", named by the source its `prompt` names ("Bears' enters trigger"), else by the top `stack` object of the node before the pass, else by the node's `kind`.
  - A `trigger_order` node is a "choice" Decision named "Trigger order". It is graded by outcome only (user, 2026-11-02): `outcome` is the deaths and life changes in `events` from it to the first priority node with an empty stack; `details` is empty.
  - An `attackers` node is its own Decision, named "Attack". Its `details` are the attackers' `cardKey`s, sorted, or `["no attack"]`. An `exert` node adds to them.
  - A `damage` node is a Decision of kind "damage", named by the attacker's `cardName`. Graded by outcome only: `outcome` is the deaths and life changes (lifelink included) in `events` from it to the next priority node, never marked damage on a survivor; `details` is empty.
  - **Guessed cards**, the same rule on both sides, from the *chosen* option only: a card is guessed if it is `sampled` or hidden in that node's view (`label_ids` semantics: any card ID in the label).
    - A priority step whose chosen label names a guessed card makes its Decision `ungraded: "guessed"`.
    - A non-priority step whose chosen label names one puts its text in `guessed` instead of `details`: shown, never compared. The cast itself stays graded.
    - The puzzle's `uncompared` is not used here; a test checks the rule agrees with it on the fixture.
  - Pass options make no Decision.
- `compare` pairs Decisions of the same kind and name. It never pairs across names (spec: never forced into a pairing). Pairing runs in two rounds: first pairs whose `details` and `outcome` are equal, then the remaining ones in order. So two Shocks cast in swapped order still pair as "same".
  - Paired with equal `details` and `outcome` (identical cards match; your Bears never matches theirs; a tapped and an untapped Bears match): "same".
  - Paired otherwise: "different", with the note "Expert: {shown}; you: {shown}".
  - Unpaired: "only_you" or "only_expert", with the note "Only you: …" or "Only the expert: …".
  - Guessed on either side: "ungraded", with the note "Involves a card the real game didn't show".
  - The two Attack Decisions always pair. A user who locked in before the attackers node has none, so the expert's is `only_expert`.
  - Every row whose two Decisions are in different phases appends "(different phase: timing not graded yet)". Combat-trick timing is a must-do for 4b.
- `blocksReal`: true when the user chose the same attack (equal attack `details`) and the blocks that followed (`after.combat` of the node after the attack, as a multiset of `cardKey` pairs) equal the expert's. Comparing the blocks themselves, not node IDs, means a different land tapped earlier doesn't by itself make the blocks simulated. When the blocks really did differ (Gate A measures how often a land tap causes that), it is false.
- When `blocksReal` is false, every row where either side's Decision comes after that side's attack declaration has the note suffix "(after different blocks)" and is not counted.
- **The held-up row** is always added (user, 2026-11-01: never silently absent). Its status depends on what is known:
  - The puzzle's `held_up` is null (ungraded in the pipeline): "ungraded", with the note "Expert's held-up plays not graded". A non-empty `held_unpriced` (the puzzle's, or the user's end node's) adds "Couldn't price: …".
  - The user locked in before an `end` node: "ungraded", with the note "You locked in before the end of the turn".
  - The user's end node has no `held`: "ungraded", with the note "Your held-up plays weren't computed for this puzzle".
  - Both known and equal (both `[]` included): "same".
  - The user held up everything the expert did, and more: "noted", with "You held up more: …". Not marked wrong (user, 2026-11-02): the cast the user didn't make is what the comparison marks.
  - Otherwise "different", with the note "Expert held up: …; you held up: …".
  - It is counted only when the expert's `held_up` is non-empty, so "both held nothing" adds no free point.
- `sameEnd`: the two end views compared field by field: each zone as a multiset of whole card descriptions without IDs, except that a non-creature land's `tapped` is ignored; plus life, `library_count`, hand counts and `pool`. `phase`, `lands_played` and IDs are ignored. So leaving a different land untapped never turns it off; a creature tapped for mana or a Treasure sacrificed instead of a land does, and that difference stays visible.
- `counted` is false for "ungraded" and "noted" rows, rows after different blocks, and the held-up row when the expert held nothing. `total` counts the counted rows, and `matched` the counted rows that are "same", so `matched <= total`.

- [ ] **Step 1: Write the failing tests** on the main fixture unless a per-test puzzle is named:
  - `identical path is all same`: every counted row is "same", and `sameEnd`.
  - `different target is different`, with the expert's and your target in the note.
  - `your Bears and theirs as targets differ`.
  - `identical Bears A and B as targets count as same`.
  - `tapped vs untapped target still same` (per-test): timing through card state isn't graded.
  - `skipping a spell is only_expert`.
  - `extra land is only_you`.
  - `different attackers pair as one different row`.
  - `swapped order of two casts still pairs same`: Shock then Mountain against Mountain then Shock.
  - `resolution choice is its own Decision`: the enters trigger's target is a "choice" Decision named "… enters trigger", not a detail of the cast before it.
  - `damage graded by outcome`: the two `assign` options both kill Bears C and are "same".
  - `trigger order graded by outcome` (per-test).
  - `user choice over a sampled card is ungraded` (per-test), and `a guessed detail stays out of details while the cast is graded` (per-test). The guessed rule agrees with the puzzle's `uncompared` on that per-test puzzle.
  - `payment differences never make a row different`.
  - `ends differing only in a tapped Mountain are sameEnd`, and the end differing in a creature isn't.
  - `different attack: later rows on both sides say after different blocks, blocksReal is false, and they are not counted`.
  - `matched never exceeds total`.
  - `lock in before end`: the user path stops at Shock's targets node, the expert's later Decisions (the Attack included) are `only_expert`, and the held-up row says "You locked in before the end of the turn".
  - `held-up row without user data is ungraded, not missing`: the fixture has `held_up: []` and no `held` on any end, so exactly one row has the note "Your held-up plays weren't computed for this puzzle".
  - `held-up row with held_up [] is present and not counted`.
  - `held-up row compares when known` (a per-test copy with `held_up: ["Shock"]`): with `held: ["Shock"]` on the user's end it is "same", with `held: []` it is "different", and with `held: ["Shock", "Bite"]` it is "noted".
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): decision-by-decision comparison`.

### Task 6a: Interaction helpers

**Files:**
- Create: `site/src/lib/interact.ts`
- Test: `site/src/lib/interact.test.ts`

**Interfaces:**
- Consumes: Tasks 3–4 (`cardText`, `printedPT` from Task 4).
- Produces:
  - `cardOptions(node: PuzzleNode, cardId: number): Option[]`: the priority options whose `label.card` is the card. When none name it, the options whose card has the same `cardText` in the same zone (options are deduplicated by description, so only Mountain A carries the `play_land`).
  - `attackOption(node: PuzzleNode, selected: number[]): Option | undefined`. It returns the option whose attacker set equals `selected`. Failing that, the option whose attackers have the same multiset of `cardText` (name, controller, P/T, counters, attachments, keywords, tapped).
  - `passOption(node): Option | undefined`
  - `otherOptions(node): Option[]`: the priority options no board card reaches with `cardOptions` (a card in a zone the board doesn't make clickable, a player as the source). The board lists them under "Other actions", so no option is ever unreachable.
  - `imageFor(p: Puzzle, card: ViewCard): {src: string; large: string} | null`. It picks the face whose `names` entry is the card's view name (or the only image). It is null for a hidden card or a name not in `cards`. Every `src` must start with `https://cards.scryfall.io/`, or null is returned.

- [ ] **Step 1: Write the failing tests.** In `interact.test.ts`:
  - `cardOptions` finds Shock's cast, and the Adventure creature's cast from exile.
  - `cardOptions` on Mountain B returns Mountain A's `play_land`.
  - `every priority option is reachable`: for each priority node in the fixture, every non-pass option is in some `cardOptions` of a card in its view or in `otherOptions`.
  - `attackOption` on `[Bears B]` returns the `[Bears A]` option only when the two have the same `cardText`; the countered Bears doesn't stand in for the plain one.
  - `attackOption` on an illegal set returns undefined.
  - `imageFor` returns null for hidden, unknown and non-Scryfall URLs, and the back face's image for a transformed card.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): interaction helpers`.

### Task 6b: The board

**Files:**
- Create: `site/src/components/Board.svelte`, `Card.svelte`, `ChoicePanel.svelte`, `Controls.svelte`
- Test: `site/src/components/Board.test.ts`

**Interfaces:**
- Consumes: Tasks 3–6a.
- Components (Svelte 5 runes):
  - `Board`: an Arena layout, opponent on top. The opponent can't respond this turn, and a line above the board says so, in the Global Constraints wording. Each side has:
    - Lands in the back row, piled by name and state with "x3", tapped ones rotated.
    - Creatures and other permanents in the front row, tapped ones rotated, with Auras and Equipment drawn overlapping the card they are `attached_to` (offset, so both stay whole).
    - Life, library count, hand count (the opponent's hand face down), the land drop used (`lands_played`), floating mana (`pool`) when non-empty, and lasting effects from `command` as text ("Bears can't block this turn").
    - Graveyard and exile as piles that open into a list of whole cards; exile cards on an adventure or `until_leaves` are tagged.
    - The stack, when non-empty, at the centre: each object's name, controller and targets.
    - A phase bar (Beginning, Main 1, Combat, Main 2, End) with the current step lit.
    - In combat, attackers pushed forward and each blocker drawn beside its attacker (`combat`).
    - Clicking a card with options takes the option when there is one, or opens a small menu of `describe` texts when there are several. "Other actions" lists `otherOptions`, if any.
  - `Card`: the whole image, scaled, never clipped. It shows a P/T badge only when it differs from `printedPT`, counters, marked `damage`, a "summoning sick" mark on `sick` creatures, keywords not printed on the card, and a "simulated" tag on sampled cards. Hover shows `large`. With no image it shows a text card (name, P/T, keywords, `abilities`), and a hidden card is a plain face-down box with no card-back artwork.
  - `ChoicePanel`: for any node that is not priority, attackers or end, the `prompt` line and the options as buttons (`describe` text).
  - `Controls`:
    - The phase button is the pass option's `describe` text.
    - On an attackers node: toggle creatures, then an "Attack" button that uses `attackOption` and is disabled when it returns undefined, and "No attack".
    - Undo, Reset, and "Lock in my play", which pulses on an end node. When `crossesReveal` is non-empty, a confirm dialog says "You've seen the blocks. Going back will flag this attempt." or "You've seen cards from your library. Going back will flag this attempt." (both lines when both apply). Confirming adds the flags to the walk's `explored`, which the comparison shows.
  - The events log from Task 4 sits under the board.
- [ ] **Step 1: Write the failing tests.** In `Board.test.ts`, `mount` the Board with the fixture and check:
  - An `img` whose `src` starts with `https://cards.scryfall.io/` for Shock.
  - A text card, with its rules text, for the token missing from `cards`.
  - The opponent's two hidden hand cards render as two face-down boxes with no text and no `img`. (Their names never reach the file; Task 1 tests that.)
  - The exiled Adventure card is visible and clicking it takes its cast option.
  - The tapped opponent creature has the tapped class, and the summoning-sick creature its mark.
  - On the node with Shock on the stack, the stack shows "Shock" and the phase button reads "Resolve Shock".
  - The "can't respond" line is present.
  - Undo from after the attack asks to confirm, and confirming adds "blocks" to `explored`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep layout CSS in the components' `<style>` blocks (Svelte extracts it at build, so `style-src 'self'` holds). Use classes and `style:` directives; no `style=` attributes and no Svelte `transition:`/`animate:` directives (safety test, Task 3). Plain hand-written CSS is enough: no motion beyond a CSS `transition` on the tapped rotation. Smooth zone moves are 4b.
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): the board, choices and controls`.

### Task 7: App shell: puzzle list, Lock in, reveal panel, credits

**Files:**
- Create: `site/src/App.svelte`, `site/src/components/Comparison.svelte`, `site/src/components/Credits.svelte`, `site/src/lib/route.ts`
- Test: `site/src/lib/route.test.ts`, `site/src/components/App.test.ts`

**Interfaces:**
- Consumes: everything above. Puzzles are fetched from `puzzles/index.json` and `puzzles/<id>.json`, relative to the page.
- Produces:
  - `parseRoute(hash: string): {page: "list"} | {page: "puzzle"; id: string}`, with `#/p/TST-001` as a puzzle. An ID not matching `/^[A-Z0-9]+-\d{3,}$/` is the list.
  - `App`: the list page, then the puzzle page.
    - Lock in freezes the board and shows `Comparison` below it.
    - `Comparison` shows:
      - One row per `Row`, as same, different, only you, only the expert, noted, or ungraded, with the note. Rows are in the expert's line order, with "only you" rows placed where they happened on the user's path.
      - The small "matched X of Y" summary.
      - "Same final position" when `sameEnd`.
      - The expert's whole line as a numbered list of `describe` texts, with simulated steps labelled "simulated: unknown in the real game".
      - The expert's held-up plays (or "none").
      - When the walk's `explored` is non-empty: "You went back after seeing the blocks" and/or "You went back after seeing cards from your library" at the top.
    - When `blocksReal` is false, a line says "Your blocks were simulated: your attack or board at blocks differed from the real game's" (spec, Opponent decisions).
  - `Credits` is on every page. It has the Fan Content sentence verbatim (Global Constraints), "Card images and data from Scryfall. Not produced by or endorsed by Scryfall.", and "Game data from 17Lands, used under CC BY 4.0, transformed into puzzles.", with the license link.
- [ ] **Step 1: Write the failing tests.**
  - The `route` cases: a valid ID, an invalid ID, and an empty hash.
  - `App.test.ts` checks:
    - With `fetch` stubbed to the fixture, the puzzle page renders, and after walking the expert path and clicking Lock in, it shows "matched N of N", N being `compare(fixture, fixture.expert_path).total`.
    - Walking a different attack and locking in shows the simulated-blocks line.
    - The Fan Content sentence is present verbatim on both pages.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS. Then run `npm --prefix site run build`, and the CSP test passes on the real build.
- [ ] **Step 5: Commit.** Message: `feat(site): puzzle list, Lock in, comparison panel and credits`.

### Amendment after the user's first look (2026-11-02): Tasks 8a–9b

The user's first look, before Gate B: the page is unstyled (white, default fonts) and far from the validated mockup; there's no dragging; a tapped card's hover preview is rotated; non-creatures show P/T; the comparison needs a proper table; and choosing a trigger's target from a list of buttons is wrong: like Arena, you click the permanent itself. The controller's screenshot (headless Edge) also showed "0/0" on every land and spell, raw Forge keywords ("Chapter:4:DBTreasure,…", "Equip:1"), and "P1P1 counter".

Cause: no 4a task referenced the mockup the spec cites (`board-v5.html`), it lived only in the gitignored `.superpowers/brainstorm/`, and no task looked at the page in a browser. The mockup and its screenshot are now in `docs/mockups/` (`board-v5.html`, `board-v5.png`). The mockup builds its DOM with `innerHTML`; take its layout and CSS, never its code (CLAUDE.md).

Still 4b: targeting arrows, card motion between zones, the expert's turn replayed on the board. (Land highlights while dragging and the mana pool moved into 4a, Task 9b, user 2026-11-02.)

Every UI task from here has a **visual check**: build, `npm --prefix site run preview`, screenshot real puzzles with headless Edge at 1600×1000, e.g. `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --window-size=1600,1000 --virtual-time-budget=8000 --screenshot=<scratch>/hob-008.png "http://localhost:4173/#/p/HOB-008"`, look at the PNG, compare it with `docs/mockups/board-v5.png`, and name the screenshot paths in the report. Screenshots are a check, not a test: tests still use only the fixture. (A headless screenshot shows the starting position only; states after clicks are checked by tests.)

Data facts from the 19 HOB puzzles (controller survey, 2026-11-02): every non-creature in the view has `power: 0, toughness: 0`; counter kinds are Forge's (`P1P1`, `LORE`); keywords are Forge's strings: plain (`Flying`, `First Strike`) or `Name:args` (`Crew:2`, `Equip:1`, `Flashback:3 R`, `Enchant:Creature`, `TypeCycling:Halfling:4`) or internal (`Chapter:…`, `ETBReplacement:…`, `AlternateAdditionalCost:…`). Non-priority choice kinds by count: `targets` 286, `payment` 211, `discard` 193, `confirm` 96, `cost` 27, `trigger_order` 13, `order` 11.

### Task 8a: Card facts the site needs in the puzzle file (Python)

**Files:**
- Modify: `pipeline/src/wtp/oracle.py`: `OracleCard` (~line 16) gains `face_mana_costs: tuple[str, ...] = ()` (per face, from `card_faces[i].mana_cost`, else the entry's), filled in `_card` (~line 42). `mana_cost` stays the front face's (its users, ~line 277, are unchanged).
- Modify: `pipeline/src/wtp/puzzle.py`: `_card_entry` (~line 48).
- Modify: `docs/puzzle-format.md` (the `cards` entry), `site/src/lib/puzzle.ts` (`CardInfo`, all new fields optional: old files lack them).
- Test: `pipeline/tests/test_puzzle.py`, `pipeline/tests/test_oracle.py`.

**Interfaces:** `CardInfo` gains, always present:
- `keywords: string[]`: Scryfall's `keywords` (`OracleCard.keywords`), as printed, e.g. `["Flying", "Ward"]`, `[]` when none. The view can't tell a printed keyword from a granted one; this lets the site show only granted ones (Task 8b).
- `mana: string[]` per face: the face's mana abilities, the lines of its oracle text (`face_texts`) that read "{T}…: Add …" with any reminder parentheses removed, e.g. `["{T}: Add {B} or {R}."]`, `["{T}: Add {G}."]` for a Forest. Task 9b reads a permanent's mana from this: most casts never reach a `payment` node (Forge asks only when the ways to pay differ), so payment labels can't be the source.
- `costs: string[]` per face: the face's mana cost, e.g. `["{1}{G}", "{G}"]` for an Adventure card.
- `instant: boolean[]` per face: the face can be cast at instant speed (its type line part has "Instant", or the card's `keywords` has "Flash"). Task 9b's auto-pay keeps these castable.
- [ ] **Step 1: Write the failing tests.** `face_mana_costs` per face for an Adventure entry. `_card_entry`: keywords as printed and `[]`; a dual land's `mana` (`["{T}: Add {B} or {R}."]`), a basic's from its reminder text, `[]` for a creature; an Adventure card's two `costs` and `instant` `[false, true]` for an instant adventure; a Flash creature's `instant` `[true]`.
- [ ] **Step 2: Run them and confirm they fail.** `.venv/Scripts/python.exe -m pytest pipeline/tests/test_puzzle.py pipeline/tests/test_oracle.py`.
- [ ] **Step 3: Implement,** and document the fields in `docs/puzzle-format.md`.
- [ ] **Step 4: Run the tests and confirm they pass** (the pre-commit hook runs the whole suite).
- [ ] **Step 5: Commit.** Message: `feat(puzzle): printed keywords, mana abilities, costs and instant speed per card`.

**After 8a (controller):** regenerate the HOB puzzles (`wtp puzzles --set HOB --from data/expert-lines/4a/HOB-all.jsonl --held-up`, ~8 min, reruns Forge) so the screenshots in 8b–9b carry the new fields.

### Task 8b: Card facts as a player reads them: creatures, counters, keywords

Real views give every non-creature `power: 0, toughness: 0` (never null); the fixture gives them `null`, so tests missed that "has a power" is used as "is a creature" across the site. On real data that is a **grading bug**: `endKey` (compare.ts ~line 189) never sets real tapped lands aside, so "Same final position" fails whenever the user paid with different lands.

**Files:**
- Modify: `site/src/lib/text.ts` (`printedPT` ~39, `counterText` ~45, `cardText` ~61–74), `compare.ts` (`endKey` ~189), `walk.ts` (`hasUntappedCreature` ~45), `events.ts` (counters ~32–33, keywords ~39–40, taps ~46, "died" ~87), `site/src/components/Board.svelte` (attack toggle ~44), `Card.svelte` (`creature` ~18, marks ~36–48), `site/src/test/fixture.ts` (non-creatures carry `power: 0, toughness: 0`, as real data does; counters keyed `P1P1`, ~line 129).
- Test: `text.test.ts`, `compare.test.ts`, `events.test.ts`, `walk.test.ts`, `Board.test.ts`.

**Interfaces:**
- `isCreature(card): boolean` = power or toughness isn't 0 (`(power ?? 0) !== 0 || (toughness ?? 0) !== 0`). It needs only the card, so events.ts and walk.ts can use it. A land, instant, Equipment, Saga, Treasure or Food is not one; an animated land, a token creature and a Vehicle are (Forge reports a Vehicle's printed P/T crewed or not, so it shows P/T as in Arena; walk's blocks check may count an uncrewed Vehicle: harmless, it only asks before Undo). Every "has power means creature" test above uses it, and Card shows P/T, "summoning sick" and the attack toggle only for creatures.
- `counterText(kind, n)`: Forge kinds as printed: `P<a>P<b>` → "+a/+b", `M<a>M<b>` → "-a/-b" (any digits), any other kind lower case (`LORE` → "lore"; lore counters stay visible). It feeds `cardKey` too, so both sides of the comparison change alike. events.ts compares against `P1P1`/`M1M1`, not "+1/+1".
- `keywordText(raw, cardName): string | null`: a Forge keyword as printed. `Name:args`: args that read as a mana cost (`/^[\dWUBRGCX\/ ]+$/`) become symbols (`Equip:1` → "Equip {1}", `Flashback:3 R` → "Flashback {3}{R}", `Ward:2` → "Ward {2}", likewise Kicker, Cycling, Madness, Plot); `Crew:2` → "Crew 2"; `Enchant:Creature` → "Enchant creature"; `Protection`/`Hexproof` with their quality ("Protection from red"); `TypeCycling:Halfling:4` → "Halflingcycling {4}". Null (never shown) for `Chapter`, `ETBReplacement`, `AlternateAdditionalCost`. Another `Name:args` shows its name alone. `CARDNAME` in a keyword becomes the card's name. events.ts's gained/lost keywords and `cardText` go through it (nulls dropped), so no raw Forge string reaches the page.
- `grantedKeywords(p, card): string[]`: the card's `keywordText`s that aren't printed. A keyword counts as printed when Forge's raw name (before the first `:`, e.g. `TypeCycling`) or the shown name ("Halflingcycling") matches one of `CardInfo.keywords` case-insensitively. A token the oracle lacks, or an old file without `keywords`, shows them all. Card's keyword mark shows only these; `cardText` keeps every keyword (attack matching, Task 6a).
- [ ] **Step 1: Write the failing tests.** `isCreature`: a 0/0 land false, a 2/2 true, an oracle-less 1/1 token true, a 0/0 Treasure false, an animated 3/3 land true. `endKey`: two ends differing only in which Mountain is tapped, with real-data `power: 0`, are the same end. `hasUntappedCreature` ignores an untapped 0/0 land. events: a land tapping is not reported as a creature event; a +1/+1 counter `P1P1` reads "gets a +1/+1 counter" once, with no extra "gets +1/+1"; a gained `Chapter:…` is not reported. `counterText("P1P1", 2)` is "2 +1/+1 counters", `counterText("LORE", 1)` "lore counter". Every `keywordText` example. `grantedKeywords` drops a printed Flying, keeps a granted Haste, and treats `TypeCycling:Halfling:4` as printed when the oracle lists either "Typecycling" or "Halflingcycling". Board: the fixture's lands show no P/T and no "summoning sick".
- [ ] **Step 2: Run them and confirm they fail** (after the fixture change; existing tests that relied on `null` are updated, not deleted).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass** (`npm --prefix site run check`), then the visual check.
- [ ] **Step 5: Commit.** Message: `fix(site): creatures are what has P/T; counters and keywords read as printed`.

### Task 8c: The Arena look

**Files:**
- Modify: `site/src/App.svelte`, `site/src/main.ts` (`import "./app.css"` for page-wide styles: bundled as a file, so `style-src 'self'` and csp.test hold), create `site/src/app.css`; `site/src/components/Board.svelte`, `Card.svelte`, `Controls.svelte`, `ChoicePanel.svelte`, `Comparison.svelte`, `Credits.svelte` (markup and `<style>`); `site/src/lib/compare.ts` (`endSummary`).
- Test: `Board.test.ts`, `App.test.ts` (behaviour doesn't change; only selectors that move are updated), `compare.test.ts` for `endSummary`.

**Reference:** `docs/mockups/board-v5.png` and `board-v5.html` (its CSS: `--gold:#c8a45a`, background `#0b0d11`, `font: 14px/1.4 system-ui, sans-serif`, the felt gradient, life circles, pills). Frontend-design skill for what the mockup doesn't show. System fonts only. **Unlike the mockup, no card is cut off by the board or page edge, and overlaps never cover a card's bottom strip** (artist and ©, CLAUDE.md; user ruling 2026-11-02): piles and the stack cascade upward so each covered card's bottom strip shows, the hand fans with every card's bottom edge on the page, and hover shows the whole card.

**Requirements:**
- Dark page; the mockup's top bar: title, a pill with the puzzle ID and turn, Undo, Reset and "Lock in my play" (green, pulsing on an end node).
- The table: a felt-green board centred in the page, opponent on top. Each side: lands in the back row as piles with an "x3" count (untapped and tapped apart; a land with counters, an Aura or animation alone: piles already key on `cardText`); creatures and other permanents in the front row facing the centre line, Auras and Equipment tucked under their host offset upward; the life total in a gold-ringed circle at the centre with "N in hand" and the land drop used; the library as a face-down pile with its count labelled "Library"; graveyard and exile as piles showing their top card face up with a count, opening on click into a list of whole cards; exile cards tagged with what holds them ("until … leaves", "on an adventure"). The opponent's hand as small face-down cards along the top edge; the user's hand fanned along the bottom edge, rising on hover.
- The centre line: the phase bar (every step, the current one gold) and one prompt pill ("Main 1 · your move", or the choice's `prompt`; the prompt lives only here, not repeated in ChoicePanel). The stack at the centre right as large cards, newest on top, cascading. The phase button big and gold at the right, not covering a pile. The "opponent can't respond" line as a small note under the top bar. "Other actions" and card menus as dark popovers by the card. The events log in a narrow dark panel beside or under the board. The credits as a readable footer.
- Cards are whole Scryfall images, never clipped. Marks (P/T when changed, counters, damage, granted keywords, summoning sick, simulated) are small pills over the art area, never over the bottom strip. A face-down card is a plain dark box with a CSS pattern, no card-back art.
- Hover preview: the `large` image, **always upright**, rendered outside the rotated card (Card.svelte ~68 is why it rotates now), fixed beside the board, never off-screen.
- Combat: attackers pushed toward the centre line; blockers beside their attacker.
- The comparison (after Lock in), under the board:
  - A header: "Matched X of Y", "Same final position" when `sameEnd`, the went-back flags and the simulated-blocks line.
  - A table: Step (Arena phase names: "Main 1", "Declare attackers"), You, Expert, Result (a pill: same green, different amber, only you / only the expert red, noted and ungraded grey), Note (with "timing not recorded: not compared" where it applies).
  - When the final positions differ, an end-state panel, You vs Expert: each player's life, creatures that died on each side, cards in hand, untapped lands left (by name). A pure helper `endSummary(p, node)` in compare.ts, tested.
  - The expert's line and held-up plays below.
- The list page and credits in the same style; the credits verbatim and readable.
- No `style=` attributes, no `transition:`/`animate:` directives (safety test); `style:` directives, CSS transitions and `@keyframes` in `<style>` are fine.
- [ ] **Step 1: Visual check of the starting point.** The visual check: `npm --prefix site run build`; start `npm --prefix site run preview` in the background; screenshot HOB-008, HOB-003, HOB-012 with headless Edge (the amendment's command); stop the preview after. Headless screenshots don't show CSP violations: those stay at Gate B step 2.
- [ ] **Step 2: Write the failing test** for `endSummary`, then implement it and the restyle. `npm --prefix site run check` as you go.
- [ ] **Step 3: Visual check,** beside `board-v5.png`; fix what differs; repeat. Report the final screenshot paths and what still differs from the mockup and why.
- [ ] **Step 4: Tests pass.** `npm --prefix site run check`, `npm --prefix site run build`.
- [ ] **Step 5: Commit.** Message: `feat(site): the Arena look`.

### Task 9: Choices on the board, and drag to cast

**Files:**
- Modify: `site/src/lib/interact.ts`, `site/src/lib/walk.ts` (auto steps), `site/src/components/Board.svelte` (`pick` ~42, the ChoicePanel condition ~169, piles), `ChoicePanel.svelte`, `Card.svelte` (glow, dim).
- Test: `interact.test.ts`, `walk.test.ts`, `Board.test.ts`.

**Interfaces:**
- `boardChoice(node): boolean`, by `node.kind`: `targets` (`label.targets`), `cost` and `discard` (`label.cards`), when every ID the options name is a player or a card the board shows (hand, battlefield, graveyard, exile; a pile holding one opens by itself). A node naming a hidden card, a library card or a stack object keeps ChoicePanel's list. `exert` and library searches keep the list. (Payment is Task 9b.)
- `selectable(p, node)`: every card or player some option names, plus every card whose `cardText` in the same zone equals a named card's (options are deduplicated: Bears B must be clickable for Bears A's option, Review Focus 3).
- `choiceOptions(p, node, picked: (number|string)[])`: options whose IDs equal the picks **in click order**; failing that, as a multiset; failing that, by `cardText` (in order, then as a multiset). Players match by ID.
- On a board choice: selectable cards and life circles glow (`--tgt` blue), the rest dim and don't click. A click adds the card (a click on a pile adds its next unpicked card; the pile shows how many are picked); a click on a picked card removes it. When the picks match exactly one option in click order and no option has more targets that start with them, it's taken at once (one target). Otherwise "Confirm (N chosen)" is enabled while some option matches; a true tie (several options for the same cards in the same order) opens a menu of their `describe` texts. An option naming nothing is a panel button reading "Done – no target" (targets) or "Choose nothing". Graveyard or exile cards an option names show as glowing cards in the opened pile.
- Casting from other zones: a castable graveyard card (Flashback) or exile card makes its pile glow; opening the pile shows it clickable.
- Drag to cast: dragging a hand card, and dropping it on the battlefield, takes its `cast` or `play_land` option (several: the menu, e.g. an Adventure card's two casts). A drop never takes an `activate` (cycling, channel: click only). The dragged card's ID lives in component state, not `dataTransfer` (jsdom has none). Clicking still works.
- `walk.auto`: the path positions the site took by itself (Task 9b's payments). Undo pops back through auto steps to before the last step the user took; the reveal check covers the popped steps.
- Review Focus 10 still holds: every option of every fixture node is reachable by the board, a panel button or "Other actions".
- [ ] **Step 1: Write the failing tests.** `boardChoice` true for the fixture's Shock targets node, false for a confirm and for a node naming a hidden card. On the Shock targets node: clicking the opponent's Bears takes that option; no target buttons; dimmed cards don't click. A player target via the life circle (per-test copy). Bears B takes Bears A's option. Two-slot targets: picks in click order choose the matching option without a menu. Two picks from one pile. A graveyard target in an auto-opened pile. A Flashback cast from the graveyard (per-test copy). Dragging Shock onto the battlefield casts it; dragging a card whose only option is `activate` does nothing. Undo across an auto step. Reachability covers board choices.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check.
- [ ] **Step 5: Commit.** Message: `feat(site): choose targets and costs on the board, drag to cast`.

### Task 9b: Mana as in Arena: auto-pay with a preview, or tap lands into a pool

User rulings (2026-11-02), pulling the spec's "Manual mana" and drag highlights from 4b into 4a: the interaction is Arena's. Clicking or dragging a spell (or an ability with a mana cost) auto-pays; hovering or dragging it glows the lands that will tap. Or the user taps lands first: their mana goes into a pool shown under the life total, and the spell spends the pool, auto-tapping the rest (the preview glows only the lands still to tap). Auto-pay keeps the user's own instants castable, like Arena's autotapper. Payments stay ungraded; what they leave untapped feeds the graded held-up plays.

**Data facts (controller and reviewer survey of the 19 HOB puzzles, 2026-11-02):** Forge asks only when the ways to pay differ (a decision with one distinct option is no node). Of 817 cast or activate options, 164 reach a `payment` node; the other 653 just tap lands, visible as the difference between the views before and after. 8 puzzles have no payment node at all. A payment node always follows its cast (108), its targets node (88) or its activate (15), before the next priority node; never two in one cast. Its options are `{"use":[{"card","ability"}]}` (ManaPayments.java ~129); in HOB there's no `use: []`, `float`, `spend`, Treasure or non-land source; Goblin-town's one ability is "{T}: Add {B} or {R}.". In all 41 casts with targets before payment, the payment options were the same for every target. Payment card IDs match the priority node's cards in all 928 checks. Options are minimal and distinct.

**Files:**
- Create: `site/src/lib/mana.ts`. Modify: `Board.svelte` (land clicks, the pool by the life circle, glow), `Card.svelte` (gold glow, red outline), `walk.ts` (auto steps, with Task 9's `walk.auto`).
- Test: `site/src/lib/mana.test.ts`, `Board.test.ts`, `walk.test.ts`.

**Interfaces:**
- `manaOf(p, card): string[]`: the card's mana abilities, from `CardInfo.mana` (Task 8a: one list across faces, controller ruling). A card with none can't be tapped by hand. Colours come from the ability's symbols; "{B} or {R}" is one source of either (shown as {B/R} in the pool), "one mana of any color" all five.
- `taps(p, node, option): number[]`: the cast's lookahead. Follow the option's child, taking the first option at each `targets` node (exact on HOB, see above), to the first node that is a `payment` node or any other kind. With a payment node, the lands tapped are `autoPay`'s pick there; without one, they're the lands untapped in `node` and tapped in the node reached, matched by `cardText`. Its result feeds the preview, `payable` and the pool.
- `autoPay(p, node, pool, hand)` at a payment node: among the options whose `use` contains the pool as a `cardText` multiset: (1) avoid creature sources, then Treasures and other sacrifices, unless needed (lands first, basics before other lands); (2) the most instant-speed cards and abilities in the user's hand still castable from the untapped sources left (each hand card's `instant` faces and their `costs` from `CardInfo`, colours from `manaOf`), user ruling 2026-11-02; (3) the most distinct colours left; (4) the fewest sources; (5) the lowest `index`. With an empty pool there is always a pick; a defensive throw if not.
- `payable(p, node, option, pool): boolean`: the pool fits: with a payment node, `autoPay` with the pool is defined; without one, the pool's lands are a `cardText` multiset inside the lands the cast taps. Tapping more than the cost is not payable (a deviation from Arena, where the extra mana would float: the graph has no floating mana here); the outline is red with a tooltip: "Your tapped mana can't pay for this. Click a tapped land to untap it."
- `payPreview(p, node, option, pool): number[]`: the lands the cast will tap beyond the pool, as this node's card IDs. Hovering or dragging a castable card, or hovering an ability with a mana cost, glows them gold.
- Board:
  - A click on an untapped land (or other permanent) with a mana ability and no `activate` option of its own adds it to the pool and shows it tapped; a second click untaps it. A permanent that also has an `activate` option opens the card menu with "Tap for mana" beside it. A summoning-sick creature can't be tapped for mana.
  - The pool is kept through the cast's own choices (its targets) up to its payment node, or the first node past it, where it is spent: at a payment node, the site takes `autoPay(pool)` and records the step in `walk.auto`; without one, the cast already tapped those lands. Any other priority option (a pass, a different play) untaps the pool's lands, with a short notice "Unspent mana: lands untapped" (a deviation from Magic, where they'd stay tapped: the graph can't represent lands tapped for nothing; it is generous to the held-up row).
  - Undo follows Task 9's rule: it pops the auto payment with the user's last step (Shock: back to its targets node; a spell without targets: back before the cast). Undo never stops on a payment node.
- A payment node is never shown as a list. Review Focus 10: every payment option stays reachable by tapping exactly its lands first (options are minimal and distinct, so exactly one fits).
- Grading needs no change: compare.ts (~line 101) skips payment nodes; auto steps are payments only, so `crossesReveal` is unaffected; held-up grading reads the end the auto payment leads to, and a user who wants another end taps by hand. 
- [ ] **Step 1: Write the failing tests** (per-test fixture copies with `mana`, `costs`, `instant` on their `cards`). `autoPay` keeps two Forests open for a {G}{G} instant in hand rather than the Mountain (rule 2), keeps a second colour when no instant cares (rule 3), avoids a mana creature while lands suffice, honours a pool, and is undefined for a pool it can't use. `taps` and `payPreview` for a cast with no payment node (the view difference) and with one. `payable`: an over-tapped pool is not. Board: clicking Shock with nothing tapped casts, targets, then auto-pays (the path has the payment index, in `walk.auto`); tapping Mountain B first, then casting, pays with it; hovering Shock glows one Mountain; tapping a land then passing untaps it with the notice; an over-tapped pool outlines Shock red and a click does nothing; Undo after the auto-paid Shock returns to its targets node; every payment option of the fixture is reachable by tapping its lands.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check.
- [ ] **Step 5: Commit.** Message: `feat(site): mana as in Arena: auto-pay with a preview, or tap lands into a pool`.

**GATE B (stop): joint review with the user.**
0. The controller screenshots HOB-008, HOB-003 and HOB-012 and compares them with `docs/mockups/board-v5.png` before handing over.
1. Regenerate the HOB puzzles (Gate A's `wtp puzzles` command) and run `npm --prefix site run preview`.
2. Check in the browser that the console shows no CSP violations and that images load.
3. The user plays at least 5 puzzles: some by the expert's line, some deliberately off it, including the turns with block overrides and one where Undo crosses the blocks. Every puzzle's comparison shows the held-up row.
4. Record every issue in the ledger as one of: a fix now, a 4b item, or a 3d item.
5. Then update `docs/roadmap.md`: 4a's row with the gate numbers, and new "From plan 4a" to-do items. Add a "Running the site" section to `site/README.md`: `npm --prefix site ci`, `python -m wtp puzzles ...`, `npm --prefix site run dev`.

### Amendment after Gate B's first play-through (2026-11-02): Tasks 10–13

The user's play-through of HOB-003 found fixes to make before Gate B resumes (ledger, "GATE B play-through"). The step-by-step stack (a trigger going on the stack, the opponent's choice, its resolution) and all other motion stay in 4b (roadmap, 4b row).

1. **Real blocks over-apply.** `expert_line` (lines.py ~184–217) asks for the recorded blocks at the checkpoint of every line that fits the record, and the row keeps all of them as `block_overrides`. 17Lands doesn't time casts, so HOB-003 fits two histories: Pinecone Strike and Crude Bent Blade cast before combat (the expert's shown line), or after it. The cast-after history's checkpoint (the opponent with a 4/4 Goblin Army and a deathtouch Warg, at 12 life facing 10 power) got "no blocks", which Forge's AI, and likely the real opponent, wouldn't choose there. **User rulings (2026-11-02):** only the block declaration on the expert's shown line keeps the recorded blocks, so following the expert still reaches the real end, even where another timing also fits the record. Every other declaration gets Forge's seeded AI blocks, and the site says they are simulated. No confirming rebuild first.
2. **Arena restyle** (Task 11). Reference: `docs/mockups/arena/` (README there). Lands at full card size, stacked as Arena stacks them; a new table background, fonts and life totals; combat positions as in Arena (user, 2026-11-02).
3. **Card motion** (Task 12): the cast slides from the hand to the stack or the battlefield, and a resolving permanent slides from the stack to the battlefield (user, 2026-11-02).
4. **Fired triggers listed** (Task 13; user, 2026-11-02): HOB-017's Nighthowl Pursuer trigger appears nowhere today. "What happened" lists every trigger that fires.

Plan reviews (2026-11-02, technical and Limited specialist): both "ready after fixes"; their findings are folded in below.

Further constraints for Tasks 11–12 (on top of Global Constraints):
- **Arena-inspired, not a copy.** Take Arena's layout conventions (lands in the back row, piles with a count, the life total under a round emblem at the centre of each side's edge, attackers forward, the phase button at the bottom right). Never use Arena's or Wizards' art, avatars, logos or fonts; card images come only from Scryfall (faces, and since 2026-11-03 the standard card back, Task 16). The background is CSS only. The images in `docs/mockups/arena/` are third-party screenshots for reference only: never copy them into `site/`.
- **Fonts (user, 2026-11-02):** one free display font under the SIL Open Font License, self-hosted as an unmodified `woff2` (no subsetting: a Reserved Font Name would then force a rename) under `site/src/assets/fonts/` with its `OFL.txt`, loaded by `@font-face` in `app.css`. CSP `default-src 'self'` covers it, and `assetsInlineLimit: 0` (vite.config.ts ~20) keeps it a file, never a `data:` URL. Use it for headings, the life totals and the phase button. Body text stays the system sans stack. Download it from the font's official repository (e.g. `github.com/google/fonts`, `ofl/<name>`) at a pinned commit, and name the URL and commit in `site/README.md`. Not Beleren or any other Wizards font.
- **The artist and copyright rule still holds** (CLAUDE.md; user ruling 2026-11-02): no card's bottom strip (artist, ©) is covered, by another card or by the board's edge. Arena's own stacks cover it, so ours differ there.

### Task 10: Real blocks only on the expert's line, and simulated blocks labelled

**Files:**
- Modify: `pipeline/src/wtp/lines.py`: `expert_line` (~line 156): both pinned returns (~231 and ~233) go through a new `_narrow`; the module docstring (~1–8) says which declarations keep real blocks.
- Modify: `site/src/lib/compare.ts`: `blocksOf` (~153), `compare`'s `blocksReal` (~201); `site/src/components/Board.svelte` (`log`, ~21); `site/src/components/Comparison.svelte` (~52, and the "Same final position" pill).
- Modify: `docs/pipeline-notes.md` (one line: real blocks apply only at the expert's shown declaration, and why). Puzzle files don't carry `block_overrides`, so `puzzle-format.md` is unchanged.
- Test: `pipeline/tests/test_lines.py` (its `Helper` fake, ~65), `site/src/lib/compare.test.ts`, `site/src/components/Board.test.ts`, `Comparison` tests in `App.test.ts`.

**Interfaces:**
- `_narrow(helper, position, seed, max_nodes, line, graph, hyp, block_key, rec, lk) -> tuple[dict, dict] | Verdict` in lines.py:
  - With no overrides (`not hyp`: a turn without an attack, where `line.checkpoint` is None) return `(graph, hyp)`.
  - `key = block_key[line.checkpoint]` (never None on an attacking turn: `found` keeps only lines whose checkpoint's key is in `hyp`, ~216). When `hyp == {key: hyp[key]}`, return `(graph, hyp)` with no helper call.
  - Otherwise build the graph with `{key: hyp[key]}`. If `_stopped` (~149) says it stopped (`too_large`, `unsupported`), return that verdict. Run `match_lines` on it. If one of its lines has `line`'s path and outcome, return `(new graph, {key: hyp[key]})`. Otherwise return the verdict `"blocks_rebuild"` on the AI graph.
  - Why the expert's path can't change: option indices depend only on the position, positions before the checkpoint don't depend on any override, and below it the real blocks are unchanged. The check makes sure. A merged node's view comes from the first path found, which can change, so `uncompared` may change.
  - The verdict's `graph`, `block_overrides` and `nodes` are the narrowed graph's. So `wtp puzzles`' node-count check (cli.py ~559), the batch's fresh-process check (~179–187) and held-up pricing (`_price_ends`, ~503) all agree with no change. A row's `block_overrides` has at most one key.
- **The board at blocks** (site): on a path with an attack Decision, the view of the last node before the first node after the attack whose `phaseStep(phase)` (text.ts ~152) is past the Attackers step, or of the path's last node if there is none. Real nodes say `COMBAT_DECLARE_ATTACKERS`; the fixture says `BEGIN_COMBAT` and `DECLARE_BLOCKERS`, so use `phaseStep`, never a phase string.
- `blocksOf` (~153) reads the first node after the attack whose `phaseStep` is at Blockers or later and whose view has combat. Today it takes the first node with any combat, which can be the declare-attackers priority node, before blocks exist (21 such nodes in the HOB puzzles). Where no view shows combat (HOB-003's paths go from attackers straight to the end), it gives `[]` for both sides: equal.
- `realBlocks(p: Puzzle, path: number[]): boolean | null` in compare.ts. `null` when the path has no attack Decision yet. Otherwise true when all hold against `p.expert_path`:
  - the attack Decisions are equal;
  - the boards at blocks have equal `endKey` (which lands are tapped doesn't count, as with the helper's `block_key`), and each player has the same number of untapped lands there (Limited review: open mana is what a blocker reads);
  - `blocksOf` is equal.
  `compare`'s `blocksReal` becomes `realBlocks(p, userPath) ?? true` (unchanged meaning when a side has no attack).
- **The log says it.** Combat lines can't carry the label: a "no blocks" declaration adds no line, and on HOB-003 no view shows combat at all. So Board's `log` adds its own line, "Blocks simulated by Forge's AI: the real opponent never faced this board", right after the step whose next node is past the Attackers step, when `realBlocks(puzzle, walk.path) === false`. It is computed once per path, not per step. `events` is unchanged.
- **Comparison:** when `blocksReal` is false, the "Same final position" pill reads "Same final position (blocks simulated)".

- [ ] **Step 1: Write the failing tests.**
  - `test_lines.py`:
    - `Helper`'s `real` may be a function of the overrides dict, so a test can give the narrowed request its own graph.
    - `test_only_the_expert_lines_declaration_keeps_real_blocks`: `attacks(REAL_END, REAL_END)` with two consistent checkpoints, `fpA` at (0, 0) and `fpB` at (0, 1, 0). The verdict is pinned on (0, 0) and `v.block_overrides == {"fpA": {"blocks": BLOCKED}}`. The last graph request's overrides are exactly that, and `v.graph` is that request's reply.
    - `test_one_declaration_needs_no_rebuild`: one checkpoint gives `h.overrides() == [v.block_overrides]` (no extra graph).
    - `test_no_attack_is_not_narrowed`: `test_pinned_without_attack_makes_no_blocks_call` still makes exactly one graph call.
    - `test_rebuild_that_loses_the_line_rejects`: the narrowed graph's line ends on `OTHER_END`, so the reason is `"blocks_rebuild"`.
    - `test_narrowed_graph_status_becomes_the_reason`: the narrowed graph comes back `too_large`.
    - `test_settled_ambiguity_is_narrowed_too`: the later-turns branch (`two_counter_outcomes`, ~365) narrows to the settled line's key.
  - Existing tests that change, with their new expectations: `test_hypotheses_zip_not_product` (~160) and `test_a_short_assignment_list_repeats_its_first` (~185) compare `h.overrides()[:-1]` to the hypotheses, and the last call has one key. `test_pinned_verdict_keeps_the_first_agreeing_hypothesis` (~172) asserts `v.block_overrides` is the first hypothesis narrowed to `fpA`. `test_settled_ambiguity_is_pinned_with_detail` (~385) expects one key.
  - `compare.test.ts`, on a per-test copy of the fixture whose expert path attacks:
    - `realBlocks` is null before the attack.
    - It is true on the expert's path, and on a path that differs only in which Mountain paid for Shock before combat.
    - It is false when the user attacks with the same creature on a different board (Shock not cast first), even when the AI's blocks equal the expert's.
    - It is false when the blocks differ, and when the untapped-land counts differ.
    - It still works when the path goes from the attack straight to the end, with no combat in any view (HOB-003's shape).
    - `blocksOf` skips a declare-attackers priority node that shows attackers with `blockers: []`.
    - `compare(...).blocksReal` matches each case.
  - `Board.test.ts`: after walking the simulated case, the log has the "Blocks simulated" line once, right after the attack step. The expert's path has none.
  - `App.test.ts`: the pill reads "(blocks simulated)" on the simulated case.
- [ ] **Step 2: Run them and confirm they fail.** `.venv/Scripts/python.exe -m pytest pipeline/tests/test_lines.py -q`; `npx vitest run` from `site/`.
- [ ] **Step 3: Implement,** and add the pipeline-notes line.
- [ ] **Step 4: Run every test.** `.venv/Scripts/python.exe -m pytest pipeline/tests -q`, `npm --prefix site run check` (svelte-check, then vitest).
- [ ] **Step 5: Commit.** Message: `fix(lines): real blocks only at the expert's own declaration; site labels simulated blocks`.

### Task 13: Fired triggers in "What happened"

Runs after Task 10 and before the controller's regeneration, so one regeneration serves both.

**Files:**
- Modify: `pipeline/src/wtp/puzzle.py` (~107: options keep `fired` when non-empty), `docs/puzzle-format.md` (~17: options carry `fired`), `site/src/lib/puzzle.ts` (`Option.fired?: Firing[]`, and `Firing`, reusing the `source` type at ~62), `site/src/lib/text.ts` (`firingText`), `site/src/components/Board.svelte` (`log`, ~21).
- Test: `pipeline/tests/test_puzzle.py`, `site/src/lib/text.test.ts`, `site/src/components/Board.test.ts`.

**Interfaces:**
- A puzzle option carries `fired` exactly as the helper gave it (forge-helper/README.md, Firings, ~162: `{player, card, token?}` in the order they fired, after that option's choice). It is left off when empty. A firing holds no 17Lands identifier and no hidden card: the host is a card that fired a trigger, so it was visible.
- `firingText(f: Firing): string` gives "Your Nighthowl Pursuer's trigger" or "The opponent's Goblin Army's trigger". A token host's Forge name loses its " Token" suffix (docs/pipeline-notes.md, Forge naming).
- Board's `log` lists, after each step's events, one line per firing of the option the path took there (auto steps included), in order.
- [ ] **Step 1: Write the failing tests.** `test_puzzle.py`: an option with firings keeps them in the file; one without has no `fired` key. `text.test.ts`: both seats, and a token host. `Board.test.ts`: a per-test fixture copy whose cast option fires a trigger shows "Your … trigger" in the log after the cast.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement,** and document `fired` in `docs/puzzle-format.md`.
- [ ] **Step 4: Run every test** (as Task 10).
- [ ] **Step 5: Commit.** Message: `feat(puzzle): list fired triggers in what happened`.

**After Tasks 10 and 13 (controller), with the user's go-ahead for the run time:**
1. Re-run the all-candidates sample: `expert-lines --set HOB --sample 50 --seed 1 --jobs 6` (~25 min wall). Copy it to `data/expert-lines/4a-blocks/HOB-all.jsonl`.
2. Compare it with `data/expert-lines/4a/HOB-all.jsonl`, ignoring `seconds`. Anything else is a stop:
   - every row's `reason`, `path`, `outcome`, `end`, `trigger_pruned`, `held_*` and `kills` are unchanged (a non-pin turning into a pin is a stop too);
   - a row's `block_overrides` changes only by losing keys, and its `nodes` and `uncompared` only where it lost keys;
   - there is no `blocks_rebuild`.
   Record per pin: keys before → after.
3. Regenerate the puzzles: `wtp puzzles --set HOB --from data/expert-lines/4a-blocks/HOB-all.jsonl --held-up` (~8 min).
4. On HOB-003, record Forge's AI blocks on the cast-after-combat line (attack first) for the user. Check in a browser that the line shows "Blocks simulated" there, and that HOB-017's log lists the Nighthowl Pursuer trigger.

### Task 11: The Arena restyle

**Implementer on Opus** (design judgment, as 8c). Frontend-design skill.

**Reference:**
- `docs/mockups/arena/board-and-stack.png` is the main reference: a current board, with a spell on the stack at the right edge.
- `board-land-stacks.png` shows lands stacked side by side, an "x5" pile and Arena's phase button.
- `combat-attack.jpg` shows combat: attackers pushed forward toward the centre line, each with a red chevron above it, and tapped lands stacked side by side.
- `docs/mockups/board-v5.png` stays the reference for what Arena doesn't show: the comparison, the log, the credits.
- Current state: `npm --prefix site run build`, preview, screenshot HOB-003 (the amendment's visual check, Tasks 8a–9b).

**Files:**
- Create: `site/src/components/Lands.svelte`, one side's back row: land piles, then other non-creature permanents. Extract it from `Board.svelte` (~255–256, the lands row). It takes the piles and Board's `card` snippet as props (`Snippet<[Seat, ViewCard, {...}]>`), so clicks, drags, picks and glows stay in Board. The `{...dropzone}` spread on `.back` (~254) stays in Board.
- Create: `site/src/assets/fonts/<font>.woff2` and `OFL.txt`.
- Modify: `site/src/app.css` (`@font-face`, page background, colour variables); `Board.svelte` (`layout` ~192–206, the life totals, zones, phase bar and button, combat positions); `Card.svelte` (sizes, pile offsets, the count badge); `Controls.svelte`; `site/README.md` (font source).
- Test: `Board.test.ts` (selectors that move are updated, not deleted, plus the tests below), `site/src/test/csp.test.ts` (the built CSS's `@font-face` `url(` names an `/assets/*.woff2` file, never `data:`).

**Requirements:**
- **Lands at full card size,** the same width as the creatures on the battlefield. Lands sit in each side's back row, on the left.
- **What goes where:**
  - Other non-creature permanents not attached to anything (Equipment, Sagas, artifacts, enchantments) sit to the right of the lands, as in Arena. `layout` today puts them in the front row, so this changes `layout` in Step 3, not in the Step 2 extraction.
  - Creatures sit in the front row, facing the centre. That includes animated creature-lands (`isCreature`).
  - Auras and Equipment stay with their host.
- **Piles:**
  - Identical lands (the existing pile key, `cardText`) stack as one pile with a count badge ("x4") at the top left.
  - Within a pile, each card below sits a few pixels left of the one above (about 4–6 px, so a 4-card pile stays about one card wide). It also sits lower by exactly its bottom strip, so every card's artist and © line shows.
  - The opponent's piles also step downward: their cards are upright too. "Mirrored" means only that the rows swap, never that the offset flips.
  - Tapped lands turn sideways, and a tapped pile steps along the turned card's bottom strip (now on a side edge), so that strip shows.
  - Untapped and tapped piles stay apart.
- **The life total** sits at the centre of each side's edge, as in Arena: a round emblem with a gold rim (CSS only; no portrait art), with the life number in the display font on a dark badge across its lower edge.
  - "N in hand" sits beside it, small.
  - The land drop shows for the active player only. The opponent's "No land played" on your turn goes.
  - It stays the life target for board choices (`.life.tgt`, Task 9).
- **The opponent's hand** stays as small face-down CSS backs along the top edge.
- **The phase bar** shrinks to a small ladder beside your life emblem, as in Arena, in place of the full-width strip across the middle. The prompt pill stays at the centre line.
- **The phase button** is big, at the bottom right, in the display font (Arena's "Next" place, with its smaller "To Combat" line under it). It must not cover a pile or a hand card.
- **The zones** sit as in Arena: your library and graveyard at the bottom left, the opponent's at the top right. Exile sits beside each graveyard. They open on click as now.
- **Combat positions** (user, 2026-11-02; static CSS, no motion):
  - Attacking creatures move forward toward the centre line, with a small red chevron marking each.
  - During blocks, each blocker sits opposite its attacker across the centre line (Board's `blockersOf`, ~208).
- **Summoning sick** shows only on the active player's creatures.
- **The table:** a CSS-only playmat in place of the flat felt. Dark stone or slate with a warm light at the centre, a soft vignette, and a faint line where the two halves meet. It must stay calm behind the cards. The page around it stays dark.
- **Fit:**
  - At 1600×1000, the starting board of every HOB puzzle fits without scrolling the board, and nothing is clipped.
  - A bigger board shrinks the cards rather than clipping them or scrolling the board. One CSS variable sets the card width, from the side with the most columns. A tapped pile counts its turned width (`--tall`).
- Everything Tasks 8c–9b built still works and is still visible: glows, dims, marks, the pool, the stack, popovers, the hover preview, the log, the comparison.

- [ ] **Step 1: Screenshot the starting point,** beside `board-and-stack.png`.
- [ ] **Step 2: Extract `Lands.svelte` with no visual change.** All tests pass; commit (`refactor(site): the back row in its own component`).
- [ ] **Step 3: Write the failing tests:**
  - the opponent's land drop isn't shown on your turn;
  - a non-creature, non-attached permanent renders in the back row and an animated land in the front row;
  - an attacking creature has the attacking class;
  - a blocker renders opposite its attacker;
  - summoning sick shows only on the active player's creatures;
  - the csp.test font assertion.
  Then restyle until they pass, with `npm --prefix site run check` as you go.
- [ ] **Step 4: Visual check:**
  - All 19 HOB puzzles, in a loop.
  - HOB-003, HOB-012 and HOB-013 (the most lands: 4 and 5 a side, 3 piles each) side by side with `board-and-stack.png` and `board-land-stacks.png`.
  - A big board: a scratch copy of HOB-003 saved as `site/public/puzzles/HOB-900.json` (that folder is gitignored; never commit it). Its root has 9 lands a side in 4 piles, one of them a tapped pile of 3, and 6 creatures a side, 3 of them attacking. Delete it after.
  - Fix what differs. In every screenshot, check every pile's bottom strips by eye, tapped piles included.
  - Report the paths, and what still differs from Arena and why.
- [ ] **Step 5: Tests pass:** `npm --prefix site run check` (svelte-check, then vitest), `npm --prefix site run build` (csp.test runs against the build).
- [ ] **Step 6: Commit.** Message: `feat(site): the Arena restyle: full-size land stacks, playmat, fonts, life totals, combat positions`.

### Task 12: Card motion: cast and resolve

Same implementer as Task 11 (same files; workflow, "Bundle small related tasks").

**Files:** `site/src/components/Board.svelte` (`take`, ~54; stack cards ~364), `Card.svelte` (`data-card` with the card's ID and `data-name` with its name on the rendered card). Test: `Board.test.ts`.

**Interfaces:**
- **A pending move.** When the user takes a `cast` or `play_land` option for a card in their hand (click, menu or drop), Board records `{ id, name, rect }`, where `rect` is the hand card's `getBoundingClientRect()`. For a drop, `rect` is a card-sized box at the drop point, so the card doesn't snap back to the hand first.
- **Playing it.** The move stays pending through the cast's own choice nodes (targets, payment). On Shock, the targets node shows Shock nowhere, so there's nothing to play yet. After each walk change (`await tick()`), Board looks for the card's element:
  - first the same ID (`[data-card]`) anywhere on the board: battlefield, land pile, stack;
  - failing that, the newest element with that name (`[data-name]`) in the stack or on your battlefield (merged nodes can change IDs, Review Focus 9).
  When found, it plays a FLIP and the move ends. Undo, Reset, or reaching a priority node without finding it drops the move.
- **The FLIP:** `el.animate([{ transform: "translate(dx, dy) scale(s)" }, { transform: "none" }], { duration: 350, easing: "ease-out" })`. Web Animations set no `style` attribute and inject no `<style>` element, so the CSP and the safety test hold.
- **Resolution** (user, 2026-11-02): when the user's pass resolves a permanent spell of theirs, the same FLIP runs from its stack card's rect to its new battlefield element, found the same way. Instants and sorceries going to the graveyard don't animate.
- **Stack cards** (`div.stack-card`, ~364) get `data-name` (`StackItem` has no ID).
- **A land joins the top of its pile.** The new copy renders on top, so the slide isn't hidden under the pile and its `data-card` is the new land's ID. `layout` keeps the pile's newest card on top.
- **No animation** when no element is found, when `el.animate` doesn't exist (jsdom), on Undo or Reset, on auto steps, or when `matchMedia("(prefers-reduced-motion: reduce)")` matches.

- [ ] **Step 1: Write the failing tests** (stub `Element.prototype.animate` and `matchMedia` in the test):
  - Playing Mountain from hand calls `animate` once, on the element whose `data-card` is that Mountain's ID (the pile's top), with a first keyframe that isn't `"none"`.
  - Casting Shock animates nothing at its targets node and animates its stack card once the stack shows it.
  - Fae Adventurer animates to its stack card.
  - Passing to resolve a creature spell animates its battlefield card.
  - Undo doesn't animate.
  - Reduced motion doesn't animate.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check. A headless screenshot can't show motion, so the report says so. The user sees the motion at Gate B.
- [ ] **Step 5: Commit.** Message: `feat(site): cards slide from hand to stack and from stack to battlefield`.

**Gate B resumes** after Task 12: steps 0 and 2–5 above, with the puzzles from the regeneration after Task 13. The user plays at least 5 puzzles.

### Amendment after Gate B's second play-through (2026-11-02): Tasks 14–15

The user's recording of HOB-003 (ledger, "GATE B second play-through") found the board moving under the pointer. A hover's glow split a land pile, which shifted the land row, the life emblem, the hand and the other permanents sideways. The large preview, opened on the side away from the card, covered the land piles. And the life emblem's place depends on how wide the land row is. Earlier, the same split also blanked the whole board in Chromium (fixed by the controller at 3f786ce, which kept the split but stopped it resizing cards). The rule these tasks pin: **hovering or dragging never moves or covers anything on the board.** Only the user's own actions (a click, a drop, a tap into the pool) may change the layout.

User rulings (2026-11-02):
1. A pile stays whole while hovering. The glow goes on exactly as many copies as will tap, from the top (auto-pay takes a pile's lands from the top, Task 9b).
2. The large preview always shows in the right rail, over "What happened", never over the table. As in Arena, it closes when a drag starts and doesn't open during one.
3. Both life emblems are fixed at the board's horizontal centre: yours at the bottom, sitting on the hand row's top edge; the opponent's at the very top. Lands fill leftwards and other permanents rightwards, and never push an emblem.

**Plan-review fixes (2026-11-02; technical: ready after fixes; Limited: proceed after changes).** These override the task text below where they differ.
- **"Rail" means the log column** ("What happened", the `.arena` grid's second column, ~591), not `.rail` (the library/graveyard strip inside `.table`, ~603). The column widens from 15rem to 18rem. The preview takes the column's width, sits **anchored to the column's bottom** so the log's latest lines stay readable, and never intersects `.table`. Below 1200 px (`.arena` single column, ~593) nothing beside the table is free, so the preview is hidden (controller ruling; cost if wrong: a CSS rule).
- **Centre means `.main`'s centre**, not `.table`'s: `.table` includes the rail column, which puts its centre ~82 px right of the board's.
- **The centre column has real geometry.** Its width is `EDGE · --w` and its height `EDGE_H · --w`. The implementer sets both constants from what the column holds (emblem, facts, phase ladder, pool, notice, pills; the opponent's hidden hand backs overlap to fit) and counts them in `fit`: `cols` per back row = `2 × max(lands, others) + EDGE + 2 × GAP`; `rows` uses `max(backH, EDGE_H)`. Its contents use **reserved space only, never out of flow**: front-row creatures' artist/© strips sit just above the back row, and nothing may cover them. Your emblem sits wholly above the hand row, inside its seat's `.side`, so `.expert .life` selectors keep working. The pool and notice paint above a lifted (hovered) hand card (z-index).
- **A glowing pile says how many:** while a pile has `gold > 0`, its ×N badge turns gold and reads "2 of 4"; it reads "x4" again when the hover ends. Lit copies get a thin gold ring only (no 18px blur, which would haze the deeper copies' artist lines); a copy is lit when its `depth < gold`.
- **After a cast, the remaining lands read as untapped:** tapping (a click or a cast) still splits a pile into tapped (rotated) and untapped piles, each with its own ×N. That's a user action, so it may move the layout.
- **Also to change (Task 14):** the `hovered` type's `left` (~60), `class:left` in the markup (~570), the stale comments (~263, ~295–296; Lands.svelte ~13, ~36; Card.svelte ~14). The 3-copy pile test needs its own TST fixture. `fit.cols` is testable through `.main`'s `--cols` style.
- **Also to change (Task 15):** tests that assume no pool element: Board.test.ts ~414, App.test.ts ~177. After the task, check that card names stay legible on HOB-008 and HOB-017 at scale 1.5.
- Line numbers below drift by ~6 after 3f786ce/b484c98: `layout` 277–293, `lays`/`still` 294–297, `glow` 218–222, `hover` 264–267, `drag` 231–243, `.preview` 1235–1251, Lands `.row` 33–41.

**The layout-stability check** (controller, after each task): a scratch script drives headless Edge over CDP at 1600×1000 and at scale 1.5. For each of the 19 puzzles, it records the bounding box of every `[data-card]` and `.life` element, hovers each card (hand, battlefield, piles, zones) and records again, then starts a drag on each castable hand card and records again. A run passes when no element other than the hovered or dragged one moved by more than 1 px, and the preview's box never intersects `.table`. The hovered hand card's own lift (a transform) is allowed. It generalizes the headless check that found the blank-board bug.

### Task 14: Hover and drag never move or cover the board

**Files:**
- `site/src/components/Board.svelte`:
  - `layout` (~271–287; the pile key's `"|glow"`);
  - `lays` and `still` (~288–291): `still` goes, and `fit` reads `lays` again;
  - `glow` (~212–216) and the `card` snippet's `gold` (~344);
  - `hover` (~258–261) and `drag`/`ondragstart` (~226–237);
  - the `.preview` CSS (~1232–1246).
- `site/src/components/Card.svelte`: the pile copies (`under`, ~94–96; `.copy` CSS ~138–161) and `.gold` (~175).
- Tests: `Board.test.ts` (the "Board mana" hover tests ~443–470 and the "never resizes" test).

**Interfaces:**
- `layout` no longer keys piles on the glow. A pile splits only on what the board really shows (`cardText`, `|pool`). With `still` gone, `fit` reads `lays`.
- `Card` takes `gold: number` (how many of its pile glow, 0 = none) instead of a boolean. The top card and the next `gold - 1` copies under it get the gold outline: `.gold` on the face, a `.lit` class on those `.copy` spans. Board passes `group.filter((id) => glow.has(id)).length`. Identical lands are interchangeable, so only the count matters, and it's shown from the top.
- The preview always takes the rail side: `hover` drops `left`, `.preview.left` goes, and `.preview` sits over the rail at the right. On narrow windows (`.arena` single column, ~585) it still never overlaps `.table`; the implementer picks that placement (e.g. bottom right, smaller) and says which.
- `ondragstart` clears `hovered`, and `hover` ignores calls while `dragging` is set.

- [ ] **Step 1: Write the failing tests.**
  - Hovering Shock in `manaPuzzle` keeps the Mountain pile one element (the same `[data-card]` count before and after), with the top face gold and no copy lit.
  - A pile of 3 where the cast taps 2: the face and one `.copy.lit`.
  - The preview isn't shown while dragging; `dragstart` closes an open one.
  - The existing "glows the one Mountain" and "never resizes" tests still pass, rewritten where they assume a split.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check. The controller runs the stability check (hover and drag parts).
- [ ] **Step 5: Commit.** Message: `fix(site): hovering and dragging never move or cover the board`.

### Task 15: Life emblems fixed at the centre, at the edges

**Files:**
- `site/src/components/Lands.svelte`: the back row (lands, `edge`, others; the `.row` grid, ~30–38).
- `site/src/components/Board.svelte`:
  - the `emblem` and `edge` snippets (~372–408);
  - `side` (~410–443; `.bottom` and the hand);
  - `fit` (~310–330, `EDGE`);
  - the `.edge`, `.facts`, `.phases`, `.pool`, `.note`, `.pill` and `.life` CSS.
- Reference: `docs/mockups/arena/board-and-stack.png` (the portraits at top centre and bottom centre, the player's just above the hand).
- Tests: `Board.test.ts`.

**Interfaces:**
- Each `.life` is centred on the table's horizontal centre, whatever the rows hold:
  - the opponent's at the top edge, with "N in hand" and their hidden hand beside it;
  - yours at the bottom, on the top edge of your hand row, with the phase ladder, land-drop count, pool, notice and pills beside it.
- Nothing beside an emblem changes the height or width of any row when it appears or goes (the pool, the "Unspent mana" notice): its space is reserved, or it is positioned out of flow.
- The back rows keep lands on the left and other permanents on the right of the centre column. `fit` keeps the column free: a row's width counts `2 × max(lands, others) + EDGE`, so a wide land row shrinks cards rather than pushing the emblem. This replaces the deferred minor "a wide land row pushes its emblem off centre".
- Life targets (`button.life.tgt`, Task 9) keep working.

- [ ] **Step 1: Write the failing tests** where jsdom can show them:
  - the emblem markup sits outside the land row's flow container;
  - the pool and the notice render in reserved space (an element present before and after a land is tapped);
  - `fit.cols` counts `2 × max(lands, others)`.
  
  The positions themselves are checked by the stability check and screenshots.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check: HOB-003, HOB-008, HOB-012 and HOB-017 at 1600×1000 and at scale 1.5, beside the Arena reference. The controller runs the stability check, plus a check that both `.life` centres are within 2 px of `.table`'s centre on all 19 puzzles.
- [ ] **Step 5: Commit.** Message: `fix(site): life totals fixed at the centre of the board's edges`.

**Gate B resumes** after Task 15: the user plays on, at least 5 puzzles in all.

### Amendment after Gate B's third look (2026-11-03): Task 16

The user's look at HOB-003 after Task 15, in a window about 1115 CSS px wide, found three things. Lands and equipment sit out at the table's edges and don't read as part of the user's board. The hand isn't centred on the life total. The opponent's hand doesn't look like Arena's. The reference is a screenshot from an Arena stream the user sent (not committed: it shows a streamer's webcam and chat names). Measured on it, in battlefield card widths (w, about 95 px there):
- Your life emblem is about 1.4 w across. It sits lower than the back row, between it and the hand: its top is level with about the middle of the back-row cards and its badge rests on the hand's top edge.
- The back row packs toward the centre. Lands end about 1 w left of the board's centre and other permanents start right of the emblem, a clear gap from it. The outer ends are empty unless the row is full.
- Your hand is centred on your emblem.
- The opponent's hand is a fan of card backs at the table's top edge, each about 0.7 w wide, tilted like your hand's fan, the top part cut off by the edge, centred behind their emblem, which overlaps them.

Controller fix before this amendment (user ruling 2026-11-03, d055bbd): below 1200 px, where the log column drops under the table, the hover preview opens over the table on the half away from the hovered card, centred on the table's height. Keeping the column beside the board there shrank HOB-003's cards from 106 to 70 px at 1115×838. This replaces Task 14's "hidden below 1200 px" ruling. The stability check's "preview over the table" test applies only at widths of 1200 px and above.

**Plan-review fixes (2026-11-03; technical: ready after fixes, 2 blockers; Limited: proceed after changes).** These override Task 16's text below where they differ.
- **Your emblem's geometry (blocker 1; Limited 1).** The emblem grows to about 1 w across (from 5.6em, about 0.67 w). The centre column is `EDGE` ≈ 1.72 w wide, so with `2 × GAP` the lands end about 1 w from the centre. The mechanism:
  - The expert back row aligns its cards to the top (`.expert .back` ~862 is `flex-end` today).
  - `EDGE_H.expert` becomes about `FRAME / 2` plus the emblem's height. `fit` counts it through `backH`, with no new term. The emblem sits at the column's bottom, its top about halfway up the cards.
  - That leaves a band below the back-row cards, across the row, under their artist strips, so nothing in it covers one. The facts ("N in hand", the land drop) and the step ladder sit in that band left of the emblem, and the pool/notice slot to its right. Each has a fixed width and height, so a pool or notice appearing moves nothing.
  - Pills stay in the centre column above the emblem.
- **The hand and the emblem (Limited 2).** The emblem's badge rests on the hand's top edge and never overlaps a hand card. A hovered (lifted) hand card paints above the emblem, as in Arena, so its name and cost stay readable. This replaces "Your life emblem paints above your hand" below.
- **The opponent's fan (blocker 2; Limited 3).** The strip goes first inside the opponent's `.edge`, which keeps Task 15's tests (Board.test.ts ~749–757, the row's children `lands, edge, others`, and the `.opponent .back .life` selector).
  - It is the column's width, with backs overlapping past it as `.opponent .hand` does now (~734–736).
  - Its visible height is a constant (`BACKS`, about 0.5 w) added to `EDGE_H.opponent`.
  - A negative margin inside the column pulls the emblem up over it, with `z-index` above it.
  - The fan tilts the other way (`rotate: calc(var(--o) * -2deg)`) and drops upward, since it hangs from the top edge.
  - It has `pointer-events: none`, so it never takes a click meant for the opponent's life target. A test pins this.
- **Your zones move to the rail (user, 2026-11-03; technical 3, Limited 4).** Your library, graveyard and exile move from `.bottom` to `.rail` (~524), between `.middle` and `.go`, so they sit above the phase button, with the opponent's zones at the rail's top. `.bottom` then holds only the hand, centred on `.main`'s centre (and so on your emblem). The hand's `--w` (~965) stops subtracting the zones' `12rem`. This replaces the `1fr auto 1fr` interface below. Tests that find your zones under `.bottom` or `.expert` are updated.
- **Card back details (technical 4–7).**
  - `imageFor` is unchanged and stays null for hidden cards, so hovering a hidden card opens no preview.
  - `interact.ts` exports `CARD_BACK` (the URL above), rendered directly as `<img src={CARD_BACK} alt="">`. A test pins that it starts with `https://backs.scryfall.io/`.
  - The places it is used: Card's hidden face (`.back`), both library piles, and the graveyard/exile pile's face-down top (`<span class="facedown">`, Board.svelte ~484, CSS ~1048–1059 and `.pile .facedown` ~1101).
  - Board.test.ts ~62–68 ("the opponent's hidden hand … no image") is rewritten to expect the back's `src` and `alt=""`.
- **Line numbers (technical 8).** Task 15's tests are at Board.test.ts ~417 and ~731–766.
- **Crowded rows (Limited 5).** The visual check at 1115×838 also covers the puzzle with the widest back row among the 19. The implementer finds it and names it.
- **Controller's checks.** The stability check also requires the hand's centre within 2 px of `.main`'s centre.

### Task 16: Back row packed around the emblem, hand centred on it, the opponent's hand as in Arena

**Files:**
- `site/src/components/Lands.svelte`: `.row`, `.lands` and `.others` (~33–48; the halves pack toward the centre).
- `site/src/components/Board.svelte`:
  - `fit` and its comment (~305–345; `EDGE`, `EDGE_H`, `edgeH`, `backW`, `backH`, `HAND`);
  - the `edge` snippet (~397–423) and `emblem` (~382–395);
  - `side` (~425–458; `.bottom` and the hand);
  - CSS: `.edge`, `.expert .edge`, `.facts`, `.slot` (~655–725), `.opponent .hand` (~726–736), `.life` (~738 on), `.bottom`, `.expert .hand`, `.fan`, `.fan:hover` (~956–985).
- `site/src/components/Card.svelte`: the hidden face (`face` snippet `.back`, ~52; `.back` CSS ~202).
- `site/src/lib/interact.ts`: `SCRYFALL` and `imageFor` (~117–124), for the card back's URL.
- `site/vite.config.ts` (~7) and `site/src/test/csp.test.ts` (~6): the CSP's `img-src`.
- `site/src/components/Board.svelte` `zones` (~460–470, `.library` CSS ~1046–1065): the library pile shows the back too.
- Tests: `Board.test.ts` (Task 15's emblem, slot and `fit` tests, ~400–480).
- Reference: the measurements above, and `docs/mockups/arena/board-and-stack.png` for the emblem and the hand.

**Interfaces:**
- **Back row (user, 2026-11-03: the same gap on both sides, about 1 w from the centre):** lands right-aligned against the centre column, other permanents left-aligned against it (`justify-content: flex-end` / `flex-start`). The centre column stays reserved and `fit` keeps `2 × max(lands, others) + EDGE + 2 × GAP`, so both emblems stay at `.main`'s centre within 2 px.
- **Your emblem sits lower:** its badge rests on the hand row's top edge and its top sits about halfway up the back-row cards. The facts and step ladder sit beside it, with the pool slot to its right as Arena shows mana (user, 2026-11-03); pills stay in the centre column above it. Nothing moves when the pool or notice appears (Task 15's rule). The emblem may extend below the back row only into space `fit` counts (`HAND` or the column's height), never over a card's artist/© strip.
- **The hand is centred on your emblem** (within 2 px): `.bottom` becomes `1fr auto 1fr` (zones in the first column, the hand in the middle; the third column is empty or balances the zones), so the zones never push the hand.
- **The card back (user, 2026-11-03; CLAUDE.md and compliance.md updated):** hidden cards show Scryfall's standard Magic card back, `https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg` (the `card_back_id` every card carries in the bulk data; checked 200, a 131 KB JPEG). It is one constant beside `SCRYFALL` in `interact.ts`. The CSP's `img-src` adds `https://backs.scryfall.io`, and `csp.test.ts` pins it. It is used for the opponent's hand, every other hidden card (`Card`'s `.back`), and both library piles, which keep their count badge.
- **The opponent's hand:** a fan of card backs at the table's top edge, each about 0.7 w wide (user, 2026-11-03), tilted by distance from the middle like `.fan`, the top cut off by `.table`'s top edge (`overflow: clip` on the strip that holds them), centred on the opponent's emblem and drawn behind it. "N in hand" stays as text. `fit` counts the strip's visible height.
- **Your life emblem paints above your hand,** a hovered (lifted) card included (Task 15 review minor). Life targets (`button.life.tgt`) keep working.

- [ ] **Step 1: Write the failing tests** where jsdom can show them:
  - `.lands` packs to the end and `.others` to the start (class or style hook the test can read);
  - `.bottom` has the zones and the hand in separate grid areas, with the hand in the middle one;
  - the opponent's hand renders one back per hidden card inside a clipping strip, before their emblem in paint order (or with a lower z-index);
  - a hidden card and a library pile show an `<img>` whose `src` is the card-back URL; the CSP test expects `img-src 'self' https://cards.scryfall.io https://backs.scryfall.io`;
  - Task 15's tests still pass, rewritten where they assume the old column.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass,** then the visual check: HOB-003, HOB-008, HOB-012 and HOB-017 at 1600×1000, at scale 1.5, and at 1115×838 scale 1.5 (the user's window), beside the measurements above. The controller runs the stability check, which also requires both `.life` centres and the hand's centre within 2 px of `.main`'s centre on all 19 puzzles.
- [ ] **Step 5: Commit.** Message: `fix(site): the back row packs around the life emblem, and the hands centre on it`.

**Gate B resumes** after Task 16: the user plays on, at least 5 puzzles in all.
