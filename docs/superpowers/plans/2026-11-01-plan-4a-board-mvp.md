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
  - Published puzzle files hold no 17Lands identifiers: no `game_key`, no 17Lands turn number, no draft or match ID. Our own puzzle IDs are `<SET>-<NNN>`, e.g. `TST-001`. The game-key ↔ ID map lives only in `data/puzzles/`.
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
- Every helper or Java question: read forge-helper/README.md first. This plan changes no Java.

## Review Focus

1. **One node, many paths.** The graph merges positions, so a node has no single parent. Undo must pop the walked path, never follow a parent link. Test in Task 3.
2. **Option indices skip numbers.** A rolled-back play leaves a gap. The site must follow `option.index`, never the array position. Tests in Tasks 3 and 6.
3. **Identical cards.** Options are deduplicated by card description, so toggling Bears B may need the option that names Bears A. Attack selection matches by description when IDs miss. Test in Task 6.
4. **Cards with no image.** A Forge token name the oracle lacks, a hidden card, or a sampled card renders as a text card, never a broken image. Tests in Tasks 1 and 6.
5. **Lock in before the end.** The expert's remaining decisions show as "only the expert". Test in Task 5.

---

## Puzzle file (format 1)

Task 1 writes this down in `docs/puzzle-format.md`, and both sides test against it:

```json
{"format": 1, "id": "TST-001", "seed": 1, "root": 0,
 "expert_path": [0, 2, 1], "uncompared": [], "held_up": [], "held_detail": "determined",
 "cards": {"Grizzly Bears": {"faces": ["https://cards.scryfall.io/normal/front/..."],
                             "large": ["https://cards.scryfall.io/large/front/..."],
                             "power": "2", "toughness": "2"}},
 "nodes": [{"id": 0, "kind": "priority", "phase": "MAIN1", "state": {"...": "trimmed view"},
            "options": [{"index": 0, "label": {"action": "cast", "card": 12, "face": "Shock"}, "child": 1}]}]}
```

- `nodes` are the graph's nodes, minus `path`, `fingerprint` and every `fired`. Node and option order is kept.
- `state` is the helper's view (forge-helper/README.md, View) with three changes:
  - Each player's `library` becomes `library_count`, plus a `library` holding only the cards some option label of that node names, such as a look-at-top choice.
  - Card `abilities` are dropped.
  - Everything else is kept.
- `uncompared` and `held_up` come from the row unchanged. They are indices into `expert_path` and the held plays as text.
- An `end` node may carry `"held": [plays as text]`, which is what the user holds up if their line ends there. A missing `held` means not computed. Task 1 never writes it; Task 2b does, if Gate A says it's affordable.
- `cards` holds every name in any node's view, once. Names the oracle lacks are omitted. `faces` are per face in oracle order, and a one-faced card has one.

---

### Task 1: Puzzle builder (Python)

**Files:**
- Modify: `pipeline/src/wtp/oracle.py`: `OracleCard` (~line 17) and `_card` (~line 29).
- Create: `pipeline/src/wtp/puzzle.py`
- Create: `docs/puzzle-format.md` (the section above, as the reference).
- Test: `pipeline/tests/test_oracle.py`, `pipeline/tests/test_puzzle.py`

**Interfaces:**
- Produces:
  - `OracleCard.images: tuple[str, ...]` and `OracleCard.large_images: tuple[str, ...]`: per face, Scryfall `image_uris.normal` and `.large`, from the face's own `image_uris` for multi-face layouts or the top level otherwise. They are empty when absent.
  - `OracleCard.power: str | None` and `OracleCard.toughness: str | None`: the front face's.
  - `build_puzzle(row: dict, graph: dict, oracle: OracleDb, puzzle_id: str) -> dict` in `puzzle.py`.
  - `PuzzleError(Exception)`.

- [ ] **Step 1: Write the failing tests.** In `test_oracle.py`, `test_card_keeps_images_and_power` covers two cases:
  - A synthetic one-faced entry with `image_uris` gives `images == ("https://cards.scryfall.io/normal/front/x.jpg",)` and `power == "2"`.
  - A `transform` entry with per-face `image_uris` gives two images, in face order.

  In `test_puzzle.py`, build a synthetic graph by hand: TST cards, a root `priority` node with a `cast` option at index 0 and `pass` at index 2 (a gap), a `targets` node, two `end` nodes, an opponent with two `hidden` hand cards, and a 5-card expert library where one option label names library card 41. Then:
  - `test_puzzle_has_no_17lands_ids`: `json.dumps(puzzle)` contains neither the row's `game_key` nor the key `"game_key"`, and has no `"fingerprint"`, `"path"`, `"fired"` or `"abilities"` key at any depth.
  - `test_library_trimmed_to_named_cards`: the root's expert `library_count == 5` and `library` holds only card 41. The `targets` node's `library == []`.
  - `test_cards_cover_every_view_name`: `set(puzzle["cards"])` is the names seen in views that the oracle knows. A token name missing from the oracle is absent and raises nothing.
  - `test_expert_path_must_reach_an_end`: a row whose `path` stops at the `targets` node raises `PuzzleError`. So does one with an index no option has.
  - `test_options_keep_index_and_child`: the root's options are `[{"index":0,...,"child":1},{"index":2,...}]`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_oracle.py pipeline/tests/test_puzzle.py -q`. Expected: they FAIL, `ImportError` on `wtp.puzzle`, and an `AttributeError` for `images`.
- [ ] **Step 3: Implement.** Add the `OracleCard` fields with defaults so existing constructors still work. `build_puzzle` walks `row["path"]` from `graph["root"]` by `option.index`. It raises `PuzzleError` unless the walk ends on a `kind == "end"` node. Output keys are exactly the format above.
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
  - `python -m wtp puzzles --set SET --from ROWS.jsonl [--out DIR] [--max-nodes N] [--limit N]`. The default `--out` is `site/public/puzzles` under `paths.repo_root()`.
  - `DIR/<id>.json` for each puzzle.
  - `DIR/index.json` as `[{"id": "TST-001"}, ...]`, in ID order.
  - `paths.puzzles_dir()/<SET>-ids.json` as `{"<game_key>:<turn>": "<id>"}`. It is never written under `--out`.

- [ ] **Step 1: Write the failing tests.** Patch `wtp.cli.build_graph` to return the Task 1 synthetic graph, and patch the oracle load, as `test_cli.py` already patches `build_graph` (~line 155). Write three ROWS rows: two pinned and one `too_large`.
  - `test_puzzles_writes_files_and_private_map`: two files `TST-001.json` and `TST-002.json` are written, in `(game_key, turn)` order. `index.json` lists both. The ID map is in the `--data-dir` puzzles directory, and no file under `--out` contains either game key.
  - `test_puzzle_ids_are_stable`: a second run with one more pinned row keeps the first two IDs and gives the new row `TST-003`.
  - `test_puzzles_skips_a_bad_row`: a row whose rebuilt graph makes `build_puzzle` raise is reported on stderr with its ID, not written, and the run exits 0.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_cli.py -q -k puzzles`. Expected: FAIL, with an unknown subcommand.
- [ ] **Step 3: Implement `_puzzles`.** It reads only rows with `reason == "pinned"`. For each one it calls `build_graph` with the row's `position`, `seed` and `block_overrides or None`, because no overrides means the graph was asked for without any (cli.py ~186). It prints each puzzle's node count and file size in KB. IDs are numbered from the highest in the map, zero-padded to 3 digits.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(cli): wtp puzzles writes puzzle files under our own IDs`.

**GATE A (stop): measure.** Run `python -m wtp puzzles --set HOB --from data/expert-lines/stall/HOB-all.jsonl` (19 pinned turns). Record in the ledger: files written, failures, total and largest size (raw, and `gzip -9` size), largest node count, and run time. If any file is over 2 MB gzipped, stop and bring it to the user before Task 3; the next step would be deduplicating repeated states. Then spot-check one file by hand against `wtp show` for the same turn, using the private ID map.

Also measure held-up pricing, using a scratch script outside `data/expert-lines/`. For each of the 19 graphs, `step` each `end` node's `path` with `"held_up": true`. Record:
- the number of end nodes per puzzle, and how many leave the expert an untapped mana source;
- seconds per priced end;
- the projected total, both for pricing every end and for pricing only the ends with untapped mana.

Bring the numbers to the user, who decides one of two outcomes:
- **Affordable:** run Task 2b.
- **Too slow:** add a roadmap item, "Grade the user's held-up plays (deferred from 4a at Gate A: <measured cost>); 4b must close it", and skip 2b.

### Task 2b (only if Gate A says affordable): held-up plays per end

**Files:** `pipeline/src/wtp/puzzle.py`, `pipeline/src/wtp/cli.py` (`_puzzles`), and their tests.

**Interfaces:**
- Produces:
  - `add_held(puzzle: dict, graph: dict, held: dict[int, list[str] | None]) -> dict`: it sets `held` on the end nodes it has an entry for.
  - `wtp puzzles --held-up`: it prices each end (only the ends with untapped mana, if Gate A chose that; the others get `[]` without a call) with the helper's `step` and `"held_up": true`. Each play becomes text formatted as `lines.Verdict.held_up` is (cli.py `settle_mana` ~line 205, history.py `Held`). An `unpriced` play or an error string leaves `held` missing on that node, never `[]`.

- [ ] **Step 1: Write the failing tests.**
  - `test_add_held_sets_only_end_nodes`.
  - `test_unpriced_end_has_no_held`: a stubbed `step` reply with a non-empty `unpriced` gives no `held` key.
  - `test_no_mana_end_is_empty_without_a_call`, if Gate A chose that rule.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `.venv/Scripts/python -m pytest pipeline/tests/test_puzzle.py pipeline/tests/test_cli.py -q -k held`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run the same command, then the full suite. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(puzzle): held-up plays on each end node`.

### Task 3: Site scaffold, puzzle types and the walk

**Files:**
- Create: `site/package.json`, `site/package-lock.json`, `site/vite.config.ts`, `site/tsconfig.json`, `site/svelte.config.js`, `site/index.html`, `site/src/main.ts`
- Create: `site/src/lib/puzzle.ts` (types + `loadPuzzle`), `site/src/lib/walk.ts`
- Create: `site/src/test/fixture.ts`. This is a hand-written TST puzzle in format 1, about 6 nodes: root priority with cast Shock (index 0), play Forest (1) and pass (3, a gap); a `targets` node; a `payment` node; an `attackers` node with options `[]`, `[Bears A]` and `[Bears A, Giant]`; a MAIN2 priority node that two paths merge into; and two `end` nodes. Every later site test uses it.
- Create: `site/src/test/safety.test.ts`
- Modify: `.githooks/pre-commit`: add a `site/` block like the graph explorer's.
- Modify: `.gitignore`: add `site/node_modules/` and `site/dist/`.

**Interfaces:**
- Produces:
  - `Puzzle`, `PuzzleNode`, `Option`, `View`, `ViewCard`, `CardInfo` types in `puzzle.ts`, mirroring format 1.
  - `loadPuzzle(json: unknown): Puzzle`. It throws `Error("unsupported puzzle format")` unless `format === 1`.
  - `walk.ts` provides:
    - `type Walk = {puzzle: Puzzle; path: number[]}`, with `path` as option indices.
    - `start(p): Walk`
    - `current(w): PuzzleNode`
    - `choose(w, index): Walk`: throws if the current node has no option with that `index`.
    - `undo(w): Walk`
    - `reset(w): Walk`
    - `nodesOf(p, path): PuzzleNode[]`: the nodes visited, root first.

- [ ] **Step 1: Pin the dependencies (ask first).** For each of `svelte`, `vite`, `@sveltejs/vite-plugin-svelte`, `typescript`, `svelte-check`, `vitest` and `jsdom`, take the newest stable version published at least 14 days ago. Check with `npm view <pkg> time --json`. Report those versions and the expected `node_modules` size to the user, and **wait for a yes** (docs/workflow.md, large downloads). Then write them exact (no `^` or `~`) as devDependencies, run `npm install`, and commit the lockfile.
  - Scripts: `dev`, `build`, `preview`, `check` (`svelte-check && vitest run`).
  - `vite.config.ts` sets Vitest's `environment: "jsdom"`.
  - In the build only, `index.html` gets this meta CSP, added by a `transformIndexHtml` hook with `apply: "build"`, because Vite's dev server injects inline scripts:
    `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cards.scryfall.io; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`
- [ ] **Step 2: Write the failing tests.**
  - `site/src/lib/walk.test.ts`:
    - `choose follows option.index, not array position`: at the root, `choose(w, 3)` reaches the pass child, and `choose(w, 2)` throws.
    - `undo pops one step from a merged node`: from MAIN2 reached by path X, `undo` returns to X's previous node, not to the other parent.
    - `reset returns to root`.
    - `loadPuzzle rejects format 2`.
  - `site/src/test/safety.test.ts`, `no HTML sinks in source`: read every file under `site/src` (Node `fs`) except this test, and assert that none matches `/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\{@html/`.
  - `site/src/test/csp.test.ts`, `build adds the CSP`: run Vite's `build()` into a temp `outDir` and assert that the written `index.html` contains the exact CSP string above.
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
  - `cardName(view: View, id: number | string): string`: `"expert"` and `"opponent"` become "you" and "the opponent", a hidden card becomes "a hidden card", and an unknown ID becomes `#<id>` so a bad label stays visible, as in `tools/graph-explorer/explorer.js` (`cardName`, ~line 18).
  - `describe(option: Option, node: PuzzleNode): string`: one line per label shape (forge-helper/README.md, Graph and Combat choices, and `Labels.java`):

    | Label | Text |
    |---|---|
    | `pass` in MAIN1 | "Go to combat" |
    | `pass` in MAIN2 | "End turn" |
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

  - `events(before: View, after: View): string[]`: factual notes in this order:
    - Cards that left a battlefield, by destination zone: "Goblin died" (to a graveyard), "Bears left the battlefield".
    - Cards that newly entered a battlefield.
    - Life changes: "The opponent: 20 → 17".
    - Combat pairs from `after.combat`: "Giant blocked by Bears".
- [ ] **Step 1: Write the failing tests.** One `describe` case per table row, using the fixture's views. A `#99` case for an ID not in the view. For `events`, a before/after pair where a creature dies and opponent life drops, expecting both notes in order. A pair with an identical Forest on both sides expects no note.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement both.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): option text and between-node events`.

### Task 5: The comparison

**Files:**
- Create: `site/src/lib/compare.ts`
- Test: `site/src/lib/compare.test.ts`

**Interfaces:**
- Consumes: `nodesOf`, `describe`, `cardName`.
- Produces:
  - `type Decision = {kind: "land"|"cast"|"activate"|"attack"|"damage"|"choice"; name: string; phase: string; details: string[]; ungraded?: "payment"|"simulated"}`
  - `decisions(p: Puzzle, path: number[], uncompared?: number[]): Decision[]`
  - `type Row = {status: "same"|"different"|"only_you"|"only_expert"|"ungraded"; you?: Decision; expert?: Decision; note: string}`
  - `compare(p: Puzzle, userPath: number[]): {rows: Row[]; sameEnd: boolean; matched: number; total: number}`

**Rules** (spec, Comparison, narrowed for 4a):
- `decisions` walks the path:
  - A priority `cast`, `play_land` or `activate` starts a Decision, named by `face` or card name.
  - The non-priority nodes that follow, until the next priority or attackers node, add `describe` text to its `details`. Payment text is kept out of `details`, and its presence sets nothing.
  - An `attackers` node is its own Decision, named by the attackers' names, sorted.
  - A `damage` node is a Decision of kind "damage".
  - A step whose index is in `uncompared` (expert side only) marks its Decision `ungraded: "simulated"`.
  - Pass options make no Decision.
- `compare` pairs only Decisions of the same kind and name, first unpaired first. It never pairs across names (spec: never forced into a pairing).
  - Paired with equal `details` (compared by card name, so identical cards match): "same".
  - Paired with unequal `details`: "different", with the note "Expert: {details}; you: {details}".
  - Unpaired: "only_you" or "only_expert", with the note "Only you: …" or "Only the expert: …".
  - Simulated: "ungraded".
  - Two attack Decisions with different attackers are "different", not two unpaired rows. That is the one cross-name pairing, because there is at most one attack per side.
  - Every row with a phase difference appends "(timing not recorded: not compared)".
- **The held-up row.** One extra row is added when the puzzle's `held_up` is non-empty or the user's last node has `held`. Its status depends on what is known:
  - The puzzle's `held_up` is null (ungraded in the pipeline): "ungraded", with the note "Expert's held-up plays not graded".
  - The user's last node isn't an `end` node, or has no `held`: "ungraded", with the note "Your held-up plays weren't computed for this puzzle". This row is never dropped.
  - Otherwise it is "same" when the two sets are equal, else "different", with the note "Expert held up: …; you held up: …".
- `sameEnd`: both paths end on the same node `id`. Merged nodes share an ID, so this is position equality.
- `matched` counts "same" rows, and `total` counts rows that aren't "ungraded".

- [ ] **Step 1: Write the failing tests** on the fixture:
  - `identical path is all same`: `rows.every(r => r.status === "same")` and `sameEnd`.
  - `different target is different`, with the expert's and your target in the note.
  - `skipping a spell is only_expert`.
  - `extra land is only_you`.
  - `different attackers pair as one different row`.
  - `identical Bears A vs Bears B targets count as same`.
  - `uncompared step is ungraded and not in total`.
  - `payment differences never make a row different`.
  - `lock in before end`: the user path stops at the targets node, and the expert's later Decisions are `only_expert`.
  - `held-up row without user data is ungraded, not missing`: the fixture has `held_up: ["Shock"]` and no `held` on any end, so exactly one row has the note "Your held-up plays weren't computed for this puzzle".
  - `held-up row compares when known`: with `held: ["Shock"]` on the user's end it is "same", and with `held: []` it is "different".
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(site): decision-by-decision comparison`.

### Task 6: The board

**Files:**
- Create: `site/src/lib/interact.ts`, `site/src/components/Board.svelte`, `Card.svelte`, `ChoicePanel.svelte`, `Controls.svelte`
- Test: `site/src/lib/interact.test.ts`, `site/src/components/Board.test.ts`

**Interfaces:**
- Consumes: Tasks 3–4.
- Produces:
  - `cardOptions(node: PuzzleNode, cardId: number): Option[]`: the priority options whose `label.card` is the card.
  - `attackOption(node: PuzzleNode, selected: number[]): Option | undefined`. It returns the option whose attacker set equals `selected`. Failing that, it returns the option whose attackers have the same multiset of `(name, power, toughness, counters)`.
  - `passOption(node): Option | undefined`
  - `imageFor(p: Puzzle, card: ViewCard): {src: string; large: string} | null`. It is null for a hidden card or a name not in `cards`. Every `src` must start with `https://cards.scryfall.io/`, or null is returned.
- Components (Svelte 5 runes):
  - `Board`: an Arena layout, opponent on top. Each side has lands in the back row, piled by name with "x3", tapped lands rotated, and creatures and other permanents in the front row. Life totals are at the centre, with library and graveyard counts, your hand along the bottom and the opponent's hand face down as a count. Clicking a card with options takes the option when there is one, or opens a small menu of `describe` texts when there are several.
  - `Card`: the whole image, scaled, never clipped. It shows a P/T badge only when it differs from `cards[name]`, plus counters, and a "simulated" tag on sampled cards. Hover shows `large`. With no image it shows a text card (name, P/T), and a hidden card is a plain face-down box with no card-back artwork.
  - `ChoicePanel`: for any node that is not priority, attackers or end, the options as buttons (`describe` text).
  - `Controls`:
    - The phase button is the pass option's `describe` text.
    - On an attackers node: toggle creatures, then an "Attack" button that uses `attackOption` and is disabled when it returns undefined, and "No attack".
    - Undo, Reset, and "Lock in my play", which pulses on an end node.
  - The events log from Task 4 sits under the board.
- [ ] **Step 1: Write the failing tests.** In `interact.test.ts`:
  - `cardOptions` finds Shock's cast.
  - `attackOption` on `[Bears B]` returns the `[Bears A]` option.
  - `attackOption` on an illegal set returns undefined.
  - `imageFor` returns null for hidden, unknown and non-Scryfall URLs.

  In `Board.test.ts`, `mount` the Board with the fixture root and check:
  - An `img` whose `src` starts with `https://cards.scryfall.io/` for Shock.
  - A text card for a name missing from `cards`.
  - No element showing a hidden card's name.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep layout CSS in the components (Svelte extracts it at build, so `style-src 'self'` holds). Plain hand-written CSS is enough: no motion beyond a `transition` on the tapped rotation. Smooth zone moves are 4b.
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
      - One row per `Row`, as same, different, only you, only the expert, or ungraded, with the note.
      - The small "matched X of Y" summary.
      - "Same final position" when `sameEnd`.
      - The expert's whole line as a numbered list of `describe` texts, with simulated steps labelled "simulated: unknown in the real game".
      - The expert's held-up plays, when `held_up` is non-empty.
    - When the user's attack differs from the expert's, a line says "Blocks after a different attack are simulated: the real game went differently" (spec, Opponent decisions).
  - `Credits` is on every page. It has the Fan Content sentence verbatim (Global Constraints), "Card images and data from Scryfall. Not produced by or endorsed by Scryfall.", and "Game data from 17Lands, used under CC BY 4.0, transformed into puzzles.", with the license link.
- [ ] **Step 1: Write the failing tests.**
  - The `route` cases: a valid ID, an invalid ID, and an empty hash.
  - `App.test.ts` checks two things:
    - With `fetch` stubbed to the fixture, the puzzle page renders, and after walking the expert path and clicking Lock in, it shows "matched N of N", N being the number of graded Decisions on the fixture's expert path, computed in the test with `decisions`.
    - The Fan Content sentence is present verbatim on both pages.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `npm --prefix site run check`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests and confirm they pass.** Run `npm --prefix site run check`. Expected: PASS. Then run `npm --prefix site run build`, and the CSP test passes on the real build.
- [ ] **Step 5: Commit.** Message: `feat(site): puzzle list, Lock in, comparison panel and credits`.

**GATE B (stop): joint review with the user.**
1. Regenerate the HOB puzzles (Gate A's command) and run `npm --prefix site run preview`.
2. Check in the browser that the console shows no CSP violations and that images load.
3. The user plays at least 5 puzzles: some by the expert's line, some deliberately off it. These include every puzzle whose expert `held_up` is non-empty, to see the held-up row on real data.
4. Record every issue in the ledger as one of: a fix now, a 4b item, or a 3d item.
5. Then update `docs/roadmap.md`: 4a's row with the gate numbers, and new "From plan 4a" to-do items. Add a "Running the site" section to `site/README.md`: `npm --prefix site ci`, `python -m wtp puzzles ...`, `npm --prefix site run dev`.
