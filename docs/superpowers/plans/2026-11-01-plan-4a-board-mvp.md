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

### Amendment after the user's first look (2026-11-02): Tasks 8a–9

The user's first look, before Gate B: the page is unstyled (white, default fonts) and far from the validated mockup; there's no dragging; a tapped card's hover preview is rotated; non-creatures show P/T; the comparison needs a proper table; and choosing a trigger's target from a list of buttons is wrong: like Arena, you click the permanent itself. The controller's screenshot (headless Edge) also showed "0/0" on every land and spell, raw Forge keywords ("Chapter:4:DBTreasure,…", "Equip:1"), and "P1P1 counter".

Cause: no 4a task referenced the mockup the spec cites (`board-v5.html`), it lived only in the gitignored `.superpowers/brainstorm/`, and no task looked at the page in a browser. The mockup and its screenshot are now in `docs/mockups/` (`board-v5.html`, `board-v5.png`). The mockup builds its DOM with `innerHTML`; take its layout and CSS, never its code (CLAUDE.md).

Still 4b (unchanged): land highlights while dragging, the mana pool and click-to-tap mana, targeting arrows, card motion between zones, the expert's turn replayed on the board.

Every UI task from here has a **visual check**: build, `npm --prefix site run preview`, screenshot real puzzles with headless Edge at 1600×1000, e.g. `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --window-size=1600,1000 --virtual-time-budget=8000 --screenshot=<scratch>/hob-008.png "http://localhost:4173/#/p/HOB-008"`, look at the PNG, compare it with `docs/mockups/board-v5.png`, and name the screenshot paths in the report. Screenshots are a check, not a test: tests still use only the fixture. (A headless screenshot shows the starting position only; states after clicks are checked by tests.)

Data facts from the 19 HOB puzzles (controller survey, 2026-11-02): every non-creature in the view has `power: 0, toughness: 0`; counter kinds are Forge's (`P1P1`, `LORE`); keywords are Forge's strings: plain (`Flying`, `First Strike`) or `Name:args` (`Crew:2`, `Equip:1`, `Flashback:3 R`, `Enchant:Creature`, `TypeCycling:Halfling:4`) or internal (`Chapter:…`, `ETBReplacement:…`, `AlternateAdditionalCost:…`). Non-priority choice kinds by count: `targets` 286, `payment` 211, `discard` 193, `confirm` 96, `cost` 27, `trigger_order` 13, `order` 11.

### Task 8a: Printed keywords in the puzzle file (Python)

**Files:**
- Modify: `pipeline/src/wtp/puzzle.py`: `_card_entry` (~line 48).
- Modify: `docs/puzzle-format.md` (the `cards` entry).
- Test: `pipeline/tests/test_puzzle.py`.

**Interfaces:**
- `CardInfo` gains `keywords: string[]`: the oracle card's Scryfall `keywords` (`OracleCard.keywords`, oracle.py ~line 22), as printed, e.g. `["Flying", "Ward"]`. Always present (empty list when none). The view can't tell a printed keyword from a granted one; this list lets the site show only granted ones (Task 6b ruling, now fixed).
- [ ] **Step 1: Write the failing test.** A card whose oracle entry has keywords gets them in its `cards` entry; one with none gets `[]`.
- [ ] **Step 2: Run it and confirm it fails.** `.venv/Scripts/python.exe -m pytest pipeline/tests/test_puzzle.py`.
- [ ] **Step 3: Implement.** Add `keywords` to `puzzle.ts`'s `CardInfo` as optional (old files lack it) and document it in `docs/puzzle-format.md`.
- [ ] **Step 4: Run the tests and confirm they pass** (the pre-commit hook runs the whole suite).
- [ ] **Step 5: Commit.** Message: `feat(puzzle): printed keywords per card`.

### Task 8b: Card text: P/T, counters and keywords as a player reads them

**Files:**
- Modify: `site/src/lib/text.ts`: `printedPT` (~line 39), `counterText` (~line 45), `cardText` (~line 61–74).
- Modify: `site/src/components/Card.svelte`: the marks (~lines 36–48).
- Test: `site/src/lib/text.test.ts`, `site/src/components/Board.test.ts`.

**Interfaces:**
- `hasPT(p, card): boolean`: true when the card has a printed P/T (`printedPT` non-null), or is a token the oracle lacks with a `power`, or its power or toughness isn't 0 (an animated land). So a land, an instant, an Equipment or a Saga never shows P/T. `cardText`'s P/T part (~line 66) and Card's badge and text card use it.
- `counterText(kind, n)`: Forge kinds read as printed: `P1P1` → "+1/+1", `M1M1` → "-1/-1", any other kind in lower case (`LORE` → "lore"). It feeds `cardKey` too, so the comparison's keys change on both sides alike.
- `keywordText(raw): string | null`: a Forge keyword as printed: `Crew:2` → "Crew 2", `Equip:1` → "Equip {1}", `Flashback:3 R` → "Flashback {3}{R}", `Enchant:Creature` → "Enchant creature", `TypeCycling:Halfling:4` → "Halflingcycling {4}". Null (never shown) for `Chapter`, `ETBReplacement` and `AlternateAdditionalCost`. Another `Name:args` keyword shows its name alone. Plain ones are unchanged.
- `grantedKeywords(p, card): string[]`: the card's `keywordText`s whose name isn't in its `CardInfo.keywords` (case-insensitive; a token the oracle lacks, or an old file without `keywords`, shows them all). Card's keyword mark shows only these. `cardText` keeps listing every keyword (attack matching needs a granted Flying to differ, Task 6a), but through `keywordText`, so menus never show a raw Forge string.
- [ ] **Step 1: Write the failing tests.** `hasPT` for a land (0/0, no printed P/T: false), a creature, an oracle-less token, an animated land (3/3, no printed P/T: true). `counterText("P1P1", 2)` is "2 +1/+1 counters". Each `keywordText` example above. `grantedKeywords` drops a printed Flying and keeps a granted Haste. `cardText` of a land has no "0/0". Board: the fixture's land shows no P/T mark.
- [ ] **Step 2: Run them and confirm they fail.** `npm --prefix site run check`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Commit.** Message: `fix(site): card text reads as printed: no P/T on non-creatures, +1/+1 counters, readable keywords`.

### Task 8c: The Arena look

**Files:**
- Modify: `site/src/App.svelte`, `site/src/components/Board.svelte`, `Card.svelte`, `Controls.svelte`, `ChoicePanel.svelte`, `Comparison.svelte`, `Credits.svelte` (markup and `<style>` blocks), `site/index.html` (a global stylesheet link only if one is needed; CSP `style-src 'self'` holds for a bundled CSS file).
- Test: `site/src/components/Board.test.ts`, `App.test.ts` (behaviour must not change: every existing test passes unchanged except selectors that move).

**Reference:** `docs/mockups/board-v5.png` (the look) and `docs/mockups/board-v5.html` (its CSS: colours `--gold:#c8a45a`, background `#0b0d11`, `font: 14px/1.4 system-ui, sans-serif`, the felt gradient, life circles, pills). Use the frontend-design skill for anything the mockup doesn't show (the comparison table, the choice panel, the list page). System fonts only: no font files, no third-party fonts.

**Requirements:**
- Dark page, the mockup's top bar: title, a pill with the puzzle ID and turn, Undo, Reset and "Lock in my play" (green, pulsing on an end node) at the right.
- The table: a felt-green board of fixed proportions centred in the page, opponent on top. Each side: lands in the back row as piles with an "x3" count; creatures and other permanents in the front row facing the centre line; the life total in a gold-ringed circle at the centre with "Opponent · N in hand"; library and graveyard as card-sized piles at the right with counts, exile beside them when non-empty. The opponent's hand as small face-down cards along the top edge. The user's hand fanned along the bottom edge, overlapping, rising on hover.
- The centre line: the phase bar (every step, the current one gold) and the prompt in a pill ("Main phase · your move", or the choice's `prompt`). The stack, when non-empty, at the centre right as large cards, newest overlapping older ones. The phase button big and gold at the right, like the mockup's "To Combat".
- Cards are whole Scryfall images at board size, never clipped (CLAUDE.md). Marks (P/T when changed, counters, damage, granted keywords, summoning sick, simulated) are small pills over the card's art area that never cover the artist or copyright line at the bottom. A face-down card is a plain dark box with a subtle pattern in CSS, no card-back art.
- Hover preview: the `large` image, **always upright** even when the card is tapped, fixed beside the board, never off-screen.
- Combat: attackers pushed toward the centre line; blockers beside their attacker.
- The comparison (after Lock in) is a table under the board: columns Step, You, Expert, Result, Note. Result is a coloured pill: same green, different amber, only you / only the expert red, noted and ungraded grey. "Matched X of Y" and "Same final position" as a header; the went-back flags and the simulated-blocks line above the table; the expert's line and held-up plays below it.
- The list page and the credits in the same style. The credits stay in full, verbatim, readable (not tiny grey text).
- Keep every `style:` / class-only rule (safety test): no `style=` attributes, no `transition:`/`animate:` directives. CSS transitions for hover and the tapped rotation are fine.
- [ ] **Step 1: Visual check of the starting point.** Build, preview, screenshot HOB-008, HOB-003 and HOB-012 (see the amendment's command). Save to the scratch folder.
- [ ] **Step 2: Implement.** Restyle; keep behaviour. Run `npm --prefix site run check` as you go.
- [ ] **Step 3: Visual check.** Rebuild, screenshot the same three, look at them beside `board-v5.png`, fix what differs, repeat. Report the final screenshot paths and what still differs from the mockup and why.
- [ ] **Step 4: Tests pass.** `npm --prefix site run check`, `npm --prefix site run build`.
- [ ] **Step 5: Commit.** Message: `feat(site): the Arena look`.

### Task 9: Choices on the board, and drag to cast

**Files:**
- Modify: `site/src/lib/interact.ts` (new helpers), `site/src/components/Board.svelte` (`pick` ~line 42, the ChoicePanel condition ~line 169), `ChoicePanel.svelte`, `Card.svelte` (a selectable glow).
- Test: `site/src/lib/interact.test.ts`, `site/src/components/Board.test.ts`.

**Interfaces:**
- `boardChoice(node): boolean`: true for a node whose options all name a list of cards or players: `targets` (`label.targets`), `cost` and `discard` (`label.cards`), `payment` (`label.use[].card`). For these the board is the input; ChoicePanel shows only the prompt and the buttons below.
- `selectable(node): Set<number | "expert" | "opponent">`: every ID some option names.
- `choiceOptions(p, node, selected): Option[]`: the options whose ID multiset equals `selected`; failing that, the options whose cards have the same multiset of `cardText` (identical cards, Review Focus 3). Players match by ID.
- On a board choice:
  - Selectable cards glow (blue, as the mockup's `--tgt`); a selectable player's life circle glows. Everything else is dimmed and not clickable.
  - Clicking toggles a card or player in the selection. When exactly one option matches and no option's list is longer and contains the selection, it is taken at once (the common case: one target). Otherwise a "Confirm" button is enabled while some option matches; if several match (the same cards in different slots, e.g. "2 damage to one target and 1 to another", or payments that differ only in `float`), Confirm opens a small menu of their `describe` texts.
  - An option naming nothing ("Choose nothing", no targets) is a button in the panel.
  - The prompt names the source as `prompt(node)` does, in the centre pill.
- Drag to cast: dragging a card from the hand (or a castable exile card) and dropping it on the battlefield does what clicking it does (`cardOptions`: one option taken, several open the menu). Dropping elsewhere does nothing. Clicking still works. Native HTML5 drag events are enough.
- Review Focus 10 still holds: every option of every fixture node is reachable by clicking the board, a panel button or "Other actions".
- [ ] **Step 1: Write the failing tests.** `boardChoice` true for the fixture's Shock targets node and false for a confirm. On the Shock targets node: clicking the opponent's Bears takes that option and no target button is shown; the non-selectable cards are not clickable. A player target via the life circle (per-test copy). Identical cards: clicking Bears B takes Bears A's option. Two options with the same cards in different order: Confirm opens a menu of two. A payment node is paid by clicking the land. Dragging Shock from the hand onto the battlefield takes its cast. The reachability test covers board choices.
- [ ] **Step 2: Run them and confirm they fail.** `npm --prefix site run check`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass, then the visual check** (Task 8c's command): a puzzle whose root has a target choice reachable is checked by tests, the screenshots confirm nothing regressed.
- [ ] **Step 5: Commit.** Message: `feat(site): choose targets and costs on the board, drag to cast`.

**GATE B (stop): joint review with the user.**
0. The controller screenshots HOB-008, HOB-003 and HOB-012 and compares them with `docs/mockups/board-v5.png` before handing over.
1. Regenerate the HOB puzzles (Gate A's `wtp puzzles` command) and run `npm --prefix site run preview`.
2. Check in the browser that the console shows no CSP violations and that images load.
3. The user plays at least 5 puzzles: some by the expert's line, some deliberately off it, including the turns with block overrides and one where Undo crosses the blocks. Every puzzle's comparison shows the held-up row.
4. Record every issue in the ledger as one of: a fix now, a 4b item, or a 3d item.
5. Then update `docs/roadmap.md`: 4a's row with the gate numbers, and new "From plan 4a" to-do items. Add a "Running the site" section to `site/README.md`: `npm --prefix site ci`, `python -m wtp puzzles ...`, `npm --prefix site run dev`.
