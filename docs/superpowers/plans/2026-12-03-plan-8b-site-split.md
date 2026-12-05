# Plan 8b: site split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make site tasks cheaper to read and leave seams for a homepage/archive and for "what other players chose", with no change a player could see.

**Architecture:** `Board.svelte` (1,817 lines, half of it CSS) loses its self-contained parts to components that carry their own markup and CSS (`Piles`, `Stack`, `Edge`, `Hand`, `Log`) and its pure layout math to `lib/fit.ts`; clicks, picks, mana, playback and motion stay in Board, which hands children its `card` snippet as it already does for `Lands`. `Board.test.ts` (2,153 lines) splits by area over a shared mount helper. `compare.ts` gives "what a decision is" its own file (`decisions.ts`), `reveal.ts` gives its frame pairing its own (`lineFrames.ts`). `App.svelte` becomes a route switch over page components. Two gates prove nothing changed: a DOM gate (rendered HTML of fixture states, before vs after, every task) and one pixel-compared screenshot gate at the end.

**Tech Stack:** Svelte 5, TypeScript, Vitest (jsdom). `npm run check` (svelte-check, then vitest) from PowerShell in `site/`. Visual tools in `site/scripts/visual/` (headless Edge).

**Spec:** [docs/superpowers/specs/2026-12-03-plan-8-cleanup-design.md](../specs/2026-12-03-plan-8-cleanup-design.md) (sub-plan 8b)

## Global Constraints

- **No behaviour change.** Same DOM (elements, classes, attributes, order; Svelte's `svelte-xxxx` scoping classes and comment anchors aside), same pixels, same wording. A bug found on the way goes to the roadmap's Next pile, not into this plan.
- **CSS moves with its markup.** A rule whose selector reaches an element now in a child component moves into that child. A context class from the parent is reached with `:global(...)` (`.expert .edge` becomes `:global(.expert) .edge` in `Edge.svelte`), never by adding a class to the DOM. A rule needed in two components lives in the one that owns the element; if both own one, it is written in both with a comment naming the twin. `svelte-check` must report **no "Unused CSS selector" warnings**: that warning is how a rule that silently stopped matching shows up.
- **Tests:** a test keeps its `describe`/`it` names and its assertions. It may move to another file and, where it reads a CSS rule with `?raw`, read the file that now holds the rule. No assertion is weakened or deleted (except Task 7's trim, which the spec orders), and the test count is the same or higher. Tests use small synthetic fixtures (fake set `TST`) and never read files under `data/`.
- **Doc-reading tests follow the code:** `design.test.ts`'s per-file lists (`GAME_OBJECTS`, the board sizes and board heights tests, the `.aim-pick` test) name the file that now holds the rule, and the sizes and heights tests cover every new component, so CSS moved out of Board is still checked.
- No new dependencies. No set code in source. No `innerHTML` or other HTML sinks (`safety.test.ts`). Comments explain why, never restate code; delete dead code.
- Code comments that point at a moved thing ("Board's CSS", "`fit` in Board") are updated to its new home, in `Card.svelte`, `Lands.svelte`, `Reveal.svelte` and the moved code itself.
- Repo is LF; commits use the GitHub noreply email (set in this clone). Commit messages end with the `Co-Authored-By` line from the session.
- Ledger: `.superpowers/sdd/2026-12-03-plan-8b-site-split/` (gitignored): `progress.md`, `names-before.txt`, `dom/` (the DOM gate's files), `shots/` and `fit/` (screenshot gate). Kept after the plan (workflow.md).
- **Stop points:** after Task 1's captures; after each task's review; at Task 9's screenshot gate. Implementers and per-task reviews on Sonnet; the final whole-branch review on Opus.

## Review Focus

1. **A scoped rule that stops matching after a move** (a parent-context selector like `.opponent .zone-list` left behind or moved without `:global`): the card or list draws unstyled. The DOM gate can't see CSS; svelte-check's unused-selector warning can, so each component task's check step greps its output for `Unused CSS`, and the screenshot gate backs it up.
2. **Rule order or specificity changed by the move** (a Board rule that used to override a now-child rule, or the reverse): only the screenshot gate sees it. Task 9 compares every baseline state at all four sizes.
3. **Reactivity lost at a prop boundary:** `open` passed by value instead of bound, so a pile list opened in one seat's `Piles` doesn't close the other's (only one list is ever open), or the lane's count button stops toggling. Task 4 adds a test that opening the opponent's graveyard closes your exile list, in the rail and in the lane.
4. **A `?raw` test that now passes vacuously** because its rule moved (a `not.toContain` over a file that no longer holds the rule): the design tests' file lists are extended in each component task, and Task 9's review checks that every `?raw` import in any test (`design.test.ts`, `palette.test.ts`, `App.test.ts`, the `Board.*` files) names the file holding the rule it reads.
5. **Reveal's boards** (display mode, compact, `onpreview`, `differs`) exercise props play never uses: the DOM gate captures both, and the screenshot gate captures Reveal joined and split.

---

## Questions for the user (before Task 1)

Claude's calls, for you to check:

1. **Playback and motion stay in `Board.svelte`.** The run machine (~lines 27–127) and card motion (~214–263) read and write the walk, picks and the table element; moving them means a reactive class (`.svelte.ts`), a rewrite rather than a split. The side rows (`side`, `host`, the aim chip) also stay: they are Board's clicks and drags. Board ends near 1,000 lines (about 45 KB, half of today).
2. **`Board.test.ts` splits into area files that still mount Board** (`Board.mana.test.ts`, `Board.playback.test.ts`, ...) over a shared helper, rather than mounting each new component directly. The new components need Board's `card` snippet, which a test can only fake. CSS-reading tests move to the component that holds the CSS.
3. **How I read the old "test gaps" item** (plan 4a's final review, 2026-11-03; its wording is terse): "several firings in order or on an auto step" = the log lists two triggers from one step in firing order, and a trigger fired on an autoplayed step; "the library confirm line" = the log's line for a yes/no `confirm` choice; "Reset" = Reset (with its confirm) from mid-turn; "both lines" = the Comparison lists your line and the expert's; "attachment overlap" = an Aura tucked under its host shows its strip below the host; "exile tags" = the exile list's "on an adventure" and "until X leaves" tags; "Other actions" = the rail's menu and a click in it; "Undo after a pool-paid cast" = the lands untap; "the fan's inert test" = the opponent's fan is also skipped by a click (not only carrying the attribute); "a deleted packing CSS rule" = a source test that the `data-pack` rules in `Lands.svelte` exist. Task 8 first looks for an existing test for each and writes only the missing ones.
4. **`decisions.ts` is the "others' choices" seam:** the `Decision` type and `decisions()` get their own file, since a stored player line will be read back as decisions. No new fields now.
5. **The DOM gate** is a temporary env-gated test, committed in Task 1 and deleted in Task 9, writing its captures to the ledger, not the repo.

---

### Task 1: No-change gates and the "before" captures

**Files:**
- Create: `site/src/test/dom-gate.test.ts` (temporary; deleted in Task 9)

**Interfaces:**
- Produces: the ledger's `names-before.txt`, `dom/*.html`, `shots/before-1/`, `shots/before-2/`, `fit/before-<w>x<h>.json`. Every later task runs the DOM gate against `dom/`.

- [ ] **Step 1: Write the DOM gate.** One `async` `it` per state, each mounting through the same props the real callers pass and awaiting `expect(serialise(target)).toMatchFileSnapshot("../../../.superpowers/sdd/2026-12-03-plan-8b-site-split/dom/<state>.html")` after the opening run has settled. Settling: the run's next step is armed by an `$effect` (Board.svelte ~81–86) that re-arms only after `flushSync`, so loop `while (vi.getTimerCount()) { vi.runOnlyPendingTimers(); flushSync(); }` with a cap (the opening run is a watch run and never waits for a click). `serialise` is a small DOM walker, not `innerHTML` (`safety.test.ts` bans that word in every `.ts` under `src/`, tests included): it prints each element's tag, attributes sorted by name, and text nodes as they are (whitespace kept: a whitespace change between inline elements is a real pixel risk); skips comment nodes; drops `svelte-*` tokens from `class` and drops a `class` left empty by that; and prints the `inert` property as a pseudo-attribute (a dynamic `inert={…}` is set as a property, which jsdom never reflects; Board.test.ts ~1363). The whole `describe` is `describe.runIf(!!import.meta.env.DOM_GATE)` (Vitest exposes `process.env` there, and `vite/client`'s `ImportMetaEnv` types it without `@types/node`), so `npm run check` skips it. States, from `src/test/fixture.ts`:
  - `fixture`: every node reached by walking options depth-first from the root, up to 30 paths, in play mode (`Board` with `walk`, `onlock`).
  - `fixture` root with: the opponent's graveyard list open; a card's option menu open; a hovered card's preview.
  - `manaPuzzle`: the root, and after a click taps a land.
  - Display mode: `Board` with `show` for each of `frames()` of the fixture's expert path; the same with `compact`, `box: 600` and `differs: ["expert-graveyard"]`.
  - `Reveal` for `fixture` on the expert's own path and on one other path, after its opening beat.
- [ ] **Step 2: Capture.** From `site/`: `$env:DOM_GATE=1; npx vitest run src/test/dom-gate.test.ts -u` writes the files; a second run without `-u` passes. Expect ≥ 40 files in `dom/`.
- [ ] **Step 3: Record the test names.** `npx vitest list` (DOM_GATE unset) with the `dom-gate` lines filtered out (a skipped `runIf` test is still listed, and Task 9 deletes the gate) into `<ledger>/names-before.txt`; every later names comparison filters the same way. Note the count in `progress.md`.
- [ ] **Step 4: Screenshots, twice.** `npm run build`; `npx vite preview --port 4180` in the background; `node scripts/visual/baseline.mjs <ledger>/shots/before-1` and again into `before-2` (default 4 puzzles, all four sizes, Reveal joined and split). For each check size (2000×1064, 1600×1000, 1280×720, 1000×900): `node scripts/visual/fit.mjs <ledger>/fit/before-<w>x<h>.json <w> <h>`. Then `node scripts/visual/compare.mjs <ledger>/shots/before-1 <ledger>/shots/before-2` and record the noise (boxes and counts) in `progress.md`.
- [ ] **Step 5: Commit** the gate test (`npm run check` passes first): `test: temporary DOM gate for plan 8b`.

**Stop:** report the noise and the counts; the user says go.

---

### Task 2: Split `Board.test.ts` by area

**Files:**
- Create: `site/src/test/board.ts` (shared mount helper)
- Create: `site/src/components/Board.choices.test.ts`, `Board.mana.test.ts`, `Board.log.test.ts`, `Board.motion.test.ts`, `Board.fit.test.ts`, `Board.playback.test.ts`, `Board.display.test.ts`
- Modify: `site/src/components/Board.test.ts` (keeps "Board", lines ~49–504, and "the table's look", ~2122–2153), `site/src/components/Board.attackAt.test.ts` (use the helper if it duplicates `render`)

**Interfaces:**
- Produces, in `src/test/board.ts`: `mountBoard(props): void` (the one place that sets the module's `target` and `app`: an importer can't assign an imported `let`), `render(path?: number[], puzzle?: Puzzle, onlock?: () => void)` (today's `render`, `Board.test.ts` ~22–39, over `mountBoard`; it returns an object whose `walk` getter reads and whose setter sets and runs `flushSync`, as today), `display(...)` and `compactBoard` from "Board display mode" (~1881–1890, over `mountBoard`; shared because Task 4's new test needs them), `export let target: HTMLElement`, `export let app: object` (read-only live bindings to importers), `cleanup(): void` (today's `afterEach` body), and today's small helpers `click`, `button`, `cardEl` (~42–47). It imports `../test/resize` first, as `Board.test.ts` does. Each test file calls `afterEach(cleanup)`.

Where each `describe` goes (today's lines):

| File | Describes |
|---|---|
| `Board.test.ts` | "Board" (49), "the table's look" (2122) |
| `Board.choices.test.ts` | "Board choices" (505) |
| `Board.mana.test.ts` | "Board mana" (663) |
| `Board.log.test.ts` | "Board log, simulated blocks" (849), "…fired triggers" (873), "…a cast" (897), "…an effect ending" (931) |
| `Board.motion.test.ts` | "Board arrows" (942), "Board motion" (951) |
| `Board.fit.test.ts` | "Board edges" (1229), "Board in a Reveal's window" (2075), "your hand's size" (2096), "the Reveal holds still" (2109) |
| `Board.playback.test.ts` | "Board playback" (1357), "Board playback highlights" (1682), "Board autoplay" (1709) |
| `Board.display.test.ts` | "Board display mode" (1881) |

- [ ] **Step 1:** Create the helper and move each `describe` verbatim; a helper used by one file moves with it, one used by several goes to `src/test/board.ts`.
- [ ] **Step 2: Check.** `npm run check` passes. `npx vitest list` gives the same names and count as `names-before.txt` (sort both, ignore the file column). DOM gate passes (`$env:DOM_GATE=1; npx vitest run src/test/dom-gate.test.ts`).
- [ ] **Step 3: Commit** `test: split Board.test.ts by area over a shared mount helper (plan 8b)`.

---

### Task 3: Board's layout math into `lib/fit.ts`

**Files:**
- Create: `site/src/lib/fit.ts`, `site/src/lib/fit.test.ts`
- Modify: `site/src/components/Board.svelte` (script ~429–538: `layout`, `lays`, `byId`, `attachedTo`, the fit constants, `turned`/`across`/`down`/`row`, `spans`, `fights`, `measure`, `most`, `whole`, `fit`, and `isLand` ~265, used only by `layout`, which moves with a `puzzle` argument); `site/src/components/Lands.svelte` (its comment's pointer to `fit`); `docs/design-system.md` ~48 ("Board's `fit`" → `lib/fit.ts`)

**Interfaces:**
- Produces, from `lib/fit.ts`:
  - `type Pile = { card: ViewCard; ids: number[] }`, `type Lay = { lands: Pile[]; others: ViewCard[]; front: ViewCard[] }`
  - `layout(puzzle: Puzzle, p: ViewPlayer, v: View, held: number[]): Lay`
  - `byId(v: View, id: number): { c: ViewCard; s: Seat } | undefined`, `attachedTo(v: View, s: Seat, id: number): ViewCard[]` (argument order changes from Board's `(id, v = view)`; Board's callers pass `view`)
  - `type Fight = View["combat"][number] & { span: number }`, `spans(v: View, held: number[]): Fight[]`
  - `type Measure = { width: number; tall: number; pills: number; front: number }`, `measure(puzzle: Puzzle, v: View, held: number[]): Measure[]` (one per `SEATS`)
  - `wholeOf(puzzle: Puzzle): Measure[]` (today's `whole`: over `boards(puzzle)`, held `[]`)
  - `type Fit = { cols: number; rows: Record<Seat, number>; edges: Record<Seat, number> }`, `fitOf(puzzle: Puzzle, v: View, held: number[], whole: Measure[]): Fit`
  - `EDGE`, `BACKS` (the markup reads them); the other constants stay module-private.
- Board keeps `$derived` wrappers: `lays`, `fights`, `whole = $derived(wholeOf(puzzle))`, `fit = $derived(fitOf(puzzle, view, pool, whole))`. The long comment above the constants moves with them; its "Board's CSS" pointers stay true (the CSS stays in Board until Task 5 moves `.edge`; Task 5 updates them).

- [ ] **Step 1: Write `fit.test.ts`** (fails: no module). Pure versions of numbers `Board.fit.test.ts` already pins, using `src/test/fixture.ts` builders:
  - `layout`: two untapped Mountains make one pile with the newer id first; a Mountain with a counter stands alone; an Aura's host land is not piled; an animated land (a creature) is in `front`.
  - `fitOf` on a one-node puzzle with an empty board: `rows.expert ≈ 680/488 + 0.3 + 0.25 + 680/488`, `rows.opponent ≈ 0.5 + 0.98 + 0.25 + 680/488`.
  - one land and five Relics: `cols ≈ 2 * (5 + 4 * 0.14) + 1.72 + 2 * 0.14 + 0.1`.
  - `spans`: an attacker with two blockers spans `2 + 0.14`.
  - `fitOf` with a pool-held land: the land counts as turned (`held`).
- [ ] **Step 2:** `npx vitest run src/lib/fit.test.ts` fails on the missing module.
- [ ] **Step 3:** Move the code; Board imports it.
- [ ] **Step 4: Check.** `npm run check` passes with no new svelte-check warnings; DOM gate passes.
- [ ] **Step 5: Commit** `refactor(site): Board's layout math into lib/fit.ts (plan 8b)`.

---

### Task 4: The rail's parts: `Piles.svelte` and `Stack.svelte`

**Files:**
- Create: `site/src/components/Piles.svelte`, `site/src/components/Stack.svelte`, `site/src/components/Piles.test.ts` (only if a CSS-source test moves here)
- Modify: `site/src/components/Board.svelte` (snippets `list` ~688, `counts` ~704, `zones` ~719, `exileTag` ~426, `toggle` ~403; the rail stack ~802–819 and lane stack ~780–793; CSS `.counts`…`.lane-label` ~926–1013 and `.zones`…`.stack-text li` ~1548–1714), `site/src/components/Board.display.test.ts`, `Board.fit.test.ts` (CSS reads of moved rules), `site/src/test/design.test.ts` (`GAME_OBJECTS` `"Board.svelte:pile"` → `"Piles.svelte:pile"`; add `/Piles.svelte`, `/Stack.svelte` to the board sizes and heights tests' file lists), `site/src/components/Arrows.svelte` (its comment: the stack is drawn by `Stack`); `docs/design-system.md` ~47 (the 7rem term is now explained in `Stack.svelte`). Line numbers here are from before Task 3, which removes ~100 script lines: the controller re-checks them before dispatch.

**Interfaces:**
- Consumes: `Extra` from `Lands.svelte`; Board's `card` snippet.
- Produces:
  - `Piles.svelte` props: `seat: Seat; view: View; puzzle: Puzzle; open: string[]` (`$bindable`; one list open at a time across both seats, so both `Piles` bind Board's one `open`)`; card: Snippet<[Seat, ViewCard, Extra?]>; compact: boolean; inert: boolean; holds?: (c: ViewCard) => boolean` (undefined when busy; Board passes `board ? sel.has(c.id) : cardOptions(puzzle, node, c.id).length > 0`)`; board: boolean; differs: string[]`. `compact` false renders today's `zones` markup (root `div.zones.{seat}`), true today's `counts` (root `div.counts[data-seat]`); both render the shared `list`. `toggle` and `exileTag` move in.
  - `Stack.svelte` props: `puzzle: Puzzle; view: View; compact: boolean`. `compact` false renders today's `div.stack` (only when the stack is non-empty, as today), true today's `div.lane-stack` (always present). Board keeps the `aside.lane`, `aside.rail`, `.middle` and the preview `img`.
  - CSS: `.lane .stack-card` becomes `.lane-stack .stack-card` (same elements: every lane stack card is in `.lane-stack`); `.opponent .zone-list`/`.expert .zone-list` stay seat-scoped through the `zones` root's own `{seat}` class (it is in Piles), so no `:global` is needed there; `.compact .table` and `.lane` (~958–963, inside the moved range) stay in Board. `.name` (~1620) styles the fallback `span.name` of both a pile card (~744) and a stack card (~787, ~808): it is a twin rule, written in both `Piles` and `Stack` with a comment naming the other (svelte-check would stay silent if it lived only in Piles, and baseline puzzles never show the stack's fallback).
- The "Board in a Reveal's window" test (now in `Board.fit.test.ts`) asserts `.compact .table` (stays in Board) and `.lane-stack` (moves to Stack): that one `it` reads both files.

- [ ] **Step 1: Write the new test** in `Board.test.ts` "Board": `it("one pile list is open at a time across both seats, in the rail and in the lane")`: open your exile, then the opponent's graveyard; your exile's list is gone and `aria-expanded` follows; the same in compact display mode via the lane's count buttons (through the shared `display`/`compactBoard`). Run it: it passes on today's code (it pins behaviour the move could break; note that in the ledger).
- [ ] **Step 2:** Move markup, script and CSS. Board's `{@render zones(seat)}` becomes `<Piles {seat} {view} {puzzle} bind:open {card} compact={false} inert={!!run} holds={busy ? undefined : …} {board} {differs} />`, and likewise for `counts`.
- [ ] **Step 3: Check.** `npm run check`; svelte-check's output has no `Unused CSS selector`; the names list still holds every name in `names-before.txt`; DOM gate passes.
- [ ] **Step 4: Commit** `refactor(site): the rail's piles and stack as components (plan 8b)`.

---

### Task 5: The side's parts: `Edge.svelte`, `Hand.svelte`, `Log.svelte`

**Files:**
- Create: `site/src/components/Edge.svelte`, `Hand.svelte`, `Log.svelte`; `Hand.test.ts` (the "your hand's size" source test moves here)
- Modify: `site/src/components/Board.svelte` (snippets `emblem` ~593, `edge` ~610, `pills` ~641, the hand in `side` ~672–684, the log section ~857–869, `dropText` ~456; CSS `.edge`…`.phases .now span` ~1100–1307, `.bottom`…`.hand .fan:hover` ~1441–1477 with `.expert .bottom` ~1090–1099, `.log`…`.log li.heading` ~1778–1802), `Board.fit.test.ts`, `site/src/test/design.test.ts` (`GAME_OBJECTS` `"Board.svelte:life"` → `"Edge.svelte:life"`; add the three files to the sizes and heights tests' lists), `site/src/lib/fit.ts` and `Card.svelte` comments (`.edge` and `.hand` CSS now in `Edge`/`Hand`)

**Interfaces:**
- Consumes: `EDGE`, `BACKS` from `lib/fit.ts`; Board's `card` snippet; `Fit["edges"]`.
- Produces:
  - `Edge.svelte` props: `seat: Seat; view: View; puzzle: Puzzle; height: number` (`fit.edges[seat]`)`; pool: number[]; note: string; target: boolean` (`board && sel.has(seat)`)`; chosen: boolean` (`selected.includes(seat)`)`; dim: boolean` (`board`)`; onchoose: () => void; card: Snippet<[Seat, ViewCard, Extra?]>`. Renders today's `edge` with `emblem` and `pills` inside; `step` (`phaseStep(view.phase)`) and `dropText` move in. Board's `edge` snippet (which `Lands` takes) becomes one line rendering `<Edge>`.
  - `Hand.svelte` props: `cards: ViewCard[]; beside: { c: ViewCard; tag?: string; via?: string }[]; card: Snippet<[Seat, ViewCard, Extra?]>`. Renders today's `div.bottom > div.hand[data-zone=expert-hand]` (expert only, as today).
  - `Log.svelte` props: `log: { text: string; heading?: boolean }[]`. Renders today's `section.log`.
  - CSS: the opponent's backs use today's `.fan` base rule merged into `.backs .fan` in Edge (only `transition` reaches them unchanged, since `.backs .fan` overrides rotate and translate); `.fan` and the hand's rules go to Hand. Seat context through `:global(.expert)`/`:global(.opponent)`.

- [ ] **Step 1: Move the source tests first.** In `Hand.test.ts`, "your hand's size" reads `Hand.svelte?raw`; in `Board.fit.test.ts`, any assertion reading an `.edge`, `.backs`, `.life` or `.log` rule reads its new file. A selector regex may change only to accept the `:global(...)` form of the same selector (e.g. "your hand's size"'s `/\.expert \.hand\s*\{/` becomes `/(?::global\()?\.expert\)? \.hand\s*\{/`); the declarations it asserts stay. This is allowed under the "no assertion weakened" rule. Run them: they fail (files missing).
- [ ] **Step 2:** Move markup, script and CSS.
- [ ] **Step 3: Check** as in Task 4 Step 3.
- [ ] **Step 4: Commit** `refactor(site): the emblem column, hand and log as components (plan 8b)`.

---

### Task 6: `decisions.ts` out of `compare.ts`, `lineFrames.ts` out of `reveal.ts`

**Files:**
- Create: `site/src/lib/decisions.ts`, `decisions.test.ts`, `lineFrames.ts`, `lineFrames.test.ts`
- Modify: `site/src/lib/compare.ts` (lines ~1–253 move out: `Decision`, `labelIds`, `unseen`, `whose`, `choiceName`, `DEATH_OR_LIFE`, `outcomeFrom`, `KIND`, `isTreasure`, `OPEN_BLOCKS`, `defenderKey`, `NUMBER`, `joinOr`, `defenderNote`, `uncomparedKeys`, `decisions`, `run`, and `ID_FIELDS` ~37, used only by `labelIds`; `Row` ~27–35 sits in that range but stays in `compare.ts`), `compare.test.ts`, `reveal.ts` (lines ~7–158 move out: `Pause`, `LineFrame`, `texts`, `PAST`, `seatless`, `casting`, `folds`, `lineFrames`, `Paired`, `rankStep`, `Group`, `groups`, `runs`, `inStep`), `reveal.test.ts`; importers: `play.ts`, `Comparison.svelte`, `Reveal.svelte`, `Branches.svelte`, and the tests listed by `grep -rn "lib/compare\|lib/reveal\|./compare\|./reveal" site/src`

**Interfaces:**
- Produces: `decisions.ts` exports `Decision`, `decisions(p, path)`, `labelIds(label)`, and `OPPONENT` (`compare.ts`'s `sameDefenders` still reads it). `compare.ts` keeps `Row`, the pairing, blocks, held row, timing, `compare`, `endSummary`, `blockKey`, `endKey`, `blocksStep`, `realBlocks`, and imports from `decisions.ts`. `lineFrames.ts` exports `Pause`, `LineFrame`, `seatless`, `lineFrames`, `Paired`, `rankStep`, `inStep`, and `groups` with its `Group` type (`timeline()` in `reveal.ts` ~413 calls it). No re-exports: every importer imports from the new home.
- A helper both halves use is exported from the new file, not copied (check `cap`, `whose`, `DEATH_OR_LIFE`: `reveal.ts` has its own `DEATH_OR_LIFE`; leave that as is).

- [ ] **Step 1: Move the tests first.** `compare.test.ts`'s "decisions" (26), "labelIds" (1080) and any other `describe` that calls only `decisions`/`labelIds` go to `decisions.test.ts`; `reveal.test.ts`'s "lineFrames" (76), "inStep" (125), "seatless" (608), "a frame's seatless lines" (615), and any other `describe` that calls only `lineFrames` (check "final fixes: casting", ~598) go to `lineFrames.test.ts`, with the fixtures they use (a fixture used by both stays where it is and is exported, or moves to `src/test/fixture.ts` if a third file needs it). They fail: modules missing.
- [ ] **Step 2:** Move the code; update importers.
- [ ] **Step 3: Check.** `npm run check`; names list complete; DOM gate passes. `compare.ts` and `reveal.ts` no longer define what moved (`grep -n "export function decisions\|export function lineFrames" site/src/lib/compare.ts site/src/lib/reveal.ts` is empty).
- [ ] **Step 4: Commit** `refactor(site): decisions and line frames in their own modules (plan 8b)`.

---

### Task 7: Page seam, and the design tests' trim and placement test

**Files:**
- Create: `site/src/components/PageHead.svelte`, `PuzzleList.svelte`, `PuzzlePage.svelte`
- Modify: `site/src/App.svelte` (whole file, 119 lines), `site/src/lib/puzzle.ts` (gains `getJson`), `site/src/components/App.test.ts`, `site/src/test/design.test.ts` (~204–233), `site/src/components/Board.test.ts`, `docs/design-system.md` (the "Not tested … the placements themselves" paragraph after "Enforced by tests", and that table's rows if a named test moved)

**Interfaces:**
- Produces:
  - `getJson(url: string): Promise<unknown>` in `lib/puzzle.ts` (today's `get` in App ~18–22, with its untrusted-data comment).
  - `PageHead.svelte`: `children: Snippet`; today's `<header class="topbar">` for non-board pages with App's `.topbar` rule.
  - `PuzzleList.svelte`: `title: Snippet`; its own `PageHead` rendering `title` (today's `header.topbar`, App ~59, also heads the list), today's list section, its fetch of `puzzles/index.json`, `ids`, and the `.list`/`ul` CSS.
  - `PuzzlePage.svelte`: `id: string; speed: Speed ($bindable); title: Snippet`; today's `walk`/`locked`/`error` state and loading effect (re-runs on `id`), Reveal-or-Board, and the error and loading lines under a `PageHead`.
  - `App.svelte`: `route`, `speed`, the `title` snippet, `<main class:puzzle>`, `{#if route.page === "puzzle"}<PuzzlePage …/>{:else}<PuzzleList …/>{/if}`, `<Credits />`, and only the `main` rules plus `main :global(h1)`. A comment says how to add a page: a `Route` variant in `route.ts` and one branch here.

- [ ] **Step 1: Seam tests in `App.test.ts`** (check first which exist; add only the missing): a hash change from a puzzle back to the list shows the list; a hash change between two puzzles loads the second and drops the first's lock; the speed chosen on one puzzle holds on the next. They pass on today's App.
- [ ] **Step 2: Placement test in `Board.test.ts`** "Board": `it("the rail and the centre line hold the actions in fixed places")`: the rail's children are, in order, `.zones.opponent`, `.middle`, `.zones.expert`, `.go`; at an attackers node Attack and No attack are in `.go`; at a priority node the pass button is in `.go`; a choice's hint and panel are in `.centre`; at the end node the only Lock in is `.lock-centre` inside `.centre`; and Board's CSS has `.go` with `justify-content: flex-end` and `height: var(--action-box)`, `.lock-centre` with `position: absolute`, `top: 50%`, `left: 50%`. Passes on today's code.
- [ ] **Step 3: Trim `design.test.ts`:** in "every Layout rules comment names a rule in the guide", delete the loop over plan 5b's three rule names; delete the test "the guide keeps no dated rulings" (user, 2026-12-03; the rule lives in workflow.md). Update design-system.md: the placements are now partly unit-tested (name the new test in the table), the rest still by the visual scripts.
- [ ] **Step 4:** Move App's parts into the three components.
- [ ] **Step 5: Check.** `npm run check`; names list holds every name in `names-before.txt` except "the guide keeps no dated rulings"; DOM gate passes (Reveal and Board captures are unaffected; App has no capture, so the App tests are its gate).
- [ ] **Step 6: Commit** `refactor(site): pages are components behind the route; design test trim; placement test (plan 8b)`.

---

### Task 8: Site test gaps

**Files:**
- Modify: the `Board.*.test.ts` file for each area, `Comparison.test.ts`, `Controls.test.ts`, `Lands` source test in `Board.fit.test.ts`; fixtures in `src/test/fixture.ts` only if a gap needs a new board.

**Interfaces:** none produced.

For each gap (readings in Questions, item 3), first search for an existing test; record in `progress.md` either the test that already pins it or the new one's name. New tests, where missing:

- [ ] `Board.log.test.ts`: "lists two triggers from one step in the order they fired"; "lists a trigger fired on an autoplayed step".
- [ ] `Board.log.test.ts`: "a yes/no confirm choice reads as its line in the log".
- [ ] `Board.playback.test.ts`: "Reset mid-turn asks first, and confirming returns to the root".
- [ ] `Comparison.test.ts`: "lists both your line and the expert's".
- [ ] `Board.test.ts`: "an Aura tucked under its host shows below it, one strip per attachment" (the `--k`/`--j` values on `.host`/`.attachment`).
- [ ] `Board.test.ts`: "the exile list tags a card on an adventure and one held until its source leaves".
- [ ] `Board.test.ts`: "Other actions lists the node's other options and a click takes one".
- [ ] `Board.mana.test.ts`: "Undo after a cast paid from the pool finds the lands untapped".
- [ ] `Board.test.ts`: "the opponent's hidden cards take no click" (a click dispatched on a back changes neither the walk nor the picks). jsdom doesn't implement `inert`, so this pins that the backs have no handler, not inertness; inertness stays pinned by the attribute test (~85) and by `stability.mjs` in a real browser.
- [ ] `Board.fit.test.ts`: "Lands packs each half toward the emblem in CSS" (`Lands.svelte?raw` holds the `data-pack="end"`/`"start"` rules' `justify-content` values).
- [ ] **Check:** `npm run check`; each new test passes on the current code (they pin behaviour; a failing one is a bug for Next, reported, not fixed here).
- [ ] **Commit** `test(site): fill the board's test gaps (plan 8b)`.

---

### Task 9: The "after" gate, cleanup and roadmap

**Files:**
- Delete: `site/src/test/dom-gate.test.ts`
- Modify: `docs/roadmap.md` ("Do in 8b" items checked off and removed per the roadmap's own habit; row 8 status)

- [ ] **Step 1: DOM gate** a last time: passes.
- [ ] **Step 2: Screenshots after.** Build, preview, `baseline.mjs <ledger>/shots/after`, `fit.mjs` at each size into `fit/after-<w>x<h>.json`; `compare.mjs <ledger>/shots/before-1 <ledger>/shots/after`. Every difference must also appear in the before-1/before-2 noise (same box, similar count) or be explained with `pixels.mjs`/`crop.mjs` and fixed. `fit` JSON after equals before. `node scripts/visual/stability.mjs` (all puzzles) and `node scripts/visual/reveal.mjs <ledger>/reveal after 1600 1000 1 all 0` pass.
- [ ] **Step 3: Sizes.** Record in `progress.md` the line counts of `Board.svelte`, `Board.test.ts`, `compare.ts`, `reveal.ts`, `App.svelte` before and after, and the test count before and after.
- [ ] **Step 4:** Delete the DOM gate; `npm run check`; commit `test: remove plan 8b's temporary DOM gate; roadmap` with the roadmap update.

**Stop (gate):** report the comparison to the user. Then the final whole-branch review (senior engineer; no Limited-specialist review, since nothing a player sees changed), the joint look at the site, PR, and the merge question per workflow.md.
