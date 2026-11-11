# Plan 5c: Results and replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Reveal's result readable at a glance:
- the score shows once, in a band above the boards, with a sentence saying what counts;
- the decisions read as rows of a table;
- the timeline has a heading, a legend inside its panel and labels you can read.

**Architecture:** Markup and CSS in three components, with two small, named exceptions to the design-only rule (below).
- **The score band** sits between the Reveal's top bar and its `.stage`. Its height is a new Board sizing token, `--score-band`, added to the `--chrome` the Reveal's boards already take off the window's height. Only height-limited Reveal boards lose that much (the stacked layout at 1280×720 and 1000×900). Gate A measures the cost and shows it to the user.
- **The decisions** become a `<table class="data-table">`, one row per entry of `columns(t)` (unchanged).
- **The graph** gets its heading in the band where its legend sits now, aligned with the boards' heads. The legend moves inside the graph's panel.

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. Headless Edge through `site/scripts/visual/`. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-11-10-plan-5-ui-design-system-design.md](../specs/2026-11-10-plan-5-ui-design-system-design.md), sections "Design only" and "5c. Results and replay". Audit input: [docs/UI_Plan/DESIGN.md](../../UI_Plan/DESIGN.md), section 2 and the P0/P1 rows.

**Baseline:** main at `96ae183`, where plan 5b ended (user, 2026-11-11). This branch, `plan-5c-results`, starts there.

## User decisions (2026-11-11)

- **The score goes in a band above the boards**, the whole sentence never cut. The user chose this over the top bar, accepting that Reveal cards shrink a little on short windows (about the band's height). Gate A measures that shrink and shows it.
- **No selected-beat readout.** The spec's persistent readout ("if the component already holds it") would repeat what three things already show:
  - each board's captions, which say what that side did on the current beat;
  - the graph's hover box;
  - the decision table.

  The user asked whether it was needed. Claude's recommendation is to drop it, which also keeps the side column unchanged. **Confirm at plan review**; if the user wants it, it becomes an amendment.

- **The coloured verdict boxes (`.chip`) stay as they are**, each moved whole into its table cell: same colours, labels and text. Colouring whole rows instead is not part of 5c, and 5d's outline is not changed for it (user, 2026-11-11).

## Global Constraints

- **Design only (spec)**, with these exceptions, each an `{#if}` or a moved line rather than new computation:
  1. `compare(puzzle, walk.path)` moves from Comparison's script to Reveal's, which passes `result` to Comparison as a prop. The score is drawn in Reveal's band, so it's computed once and shown once.
  2. The band shows the zero-graded copy when `result.total === 0`.
  3. A row whose existing `row.counted` is false gets a "Not counted" tag, unless its label is already "Not graded".

  Apart from these, nothing in `site/src/lib/` changes. The sizing TS (`px`, `rail`, `lane`, `splitWidth`, `stacks`, `FLOOR`, Board's `fit`) is unchanged, and so is Branches' geometry (`ROW`, `TOP`, `W`, `GUTTER`, `TRACK_X`, `TRACK_W`, `X`). **If a fix turns out to need any of these, stop and bring it to the controller.**
- **Everything in the system:**
  - `--score-band` goes in `tokens.css`'s Board sizing group with a same-line purpose comment. The style page lists it automatically.
  - Looks reuse existing pieces: `.h-section.score`, `.text-note`, `.pill`, `.pill.outline`, `.verdict`, `.chip`, `.data-table`, `.h-display.board` and `.panel.snug`. **No new piece is expected.** If one is needed, it goes in `app.css` and on the style page, and the report says why.
- **Placement rules:** each new placement is a current rule in `docs/design-system.md`'s Layout rules, and its CSS carries `/* Layout rules: "…" */` naming it. `design.test.ts`'s "every Layout rules comment names a rule in the guide" enforces the match.
- **Spacing:** touched declarations use `--space-*` where a step matches. Each touched file's count in `SPACING_PENDING` (`site/src/test/design.test.ts` ~line 155) is lowered to its new count, and no count goes up.
- **Layout holds still:** nothing moves between beats. The band's height is fixed (one line), and its content depends only on the puzzle and the locked-in line, never on the beat. `reveal.mjs` passes at every size in the full run before the final review.
- **Wording:** every grading label (`LABEL` in Comparison), reason (`row.why`), timing note (`whereElse`), notice and end-state row stays, with the same words.
- **CSP `style-src 'self'`:** no inline `style=`.
- **Tests:** synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`).
- **LF line endings.** From `site/`, `npm run check` and `npx vitest run` pass at every commit.
- **The guide states current rules** (user, 2026-11-10): Task 1 rewrites the two dated Reveal rulings 5b left for 5c (`docs/design-system.md` ~lines 123 and 128).
- Screenshots and ledger output go in `.superpowers/sdd/2026-11-11-plan-5c-results/`, never in git.

## Review Focus

1. **The height budget missing the band.** If `--score-band` isn't in the `--chrome` Board subtracts, a height-limited Reveal board runs off the window by the band's height. Task 1 pins `--chrome` in a source test. Gate A's `reveal.mjs` runs at 1280×720 and 1000×900, and the full run at the end covers all 43.
2. **The graph's panel no longer level with the boards' tables.** The legend's band is `--chrome` today. With the band inside `--chrome`, the graph's head must use the head-and-captions height alone (`--heads`). Task 1 pins it, and the Gate A screenshots check it by eye.
3. **A denominator you can't read off the table.** Rows that show Same but don't count are an inert trigger order, or a held row where both sides held nothing. So are Noted rows and rows after a different attack. Each one carries the "Not counted" tag (Task 2's tests), so the count of untagged Same and Different rows is the score's Y.
4. **Long text in a row.** A trigger with many lines, or the held row's "Couldn't price: …" list, must wrap inside its cell, with no sideways scroll and no clamping. Task 2 pins the CSS. Gate B checks HOB-009 at 1000×900.
5. **The band at 1000 wide with the Same-final-position pill.** The sentence must fit on one line beside the score and the pill. If it doesn't at 1000×900, the copy gets shorter (user's call at Gate A), not the band taller. The band's sentence also carries the full text as `title`, in case the font renders wider than expected.

---

## Gate 0 (controller, before Task 1): the 5b baseline

Build `main` at `96ae183` (`cd site && npm run build && npx vite preview --port 4180`). Run serially, one Edge lane, into `.superpowers/sdd/2026-11-11-plan-5c-results/baseline/`. 5b's `gateE/run.sh` is the pattern.
Targeted, not full (user, 2026-11-11: one full run per plan this size, at the end):
- `node scripts/visual/baseline.mjs <ledger>/baseline/shots 4` (4 puzzles, four sizes): the "before" shots for both gates.
- `node scripts/visual/reveal.mjs <ledger>/baseline/reveal r-<w>x<h> <w> <h> 1 HOB-001,HOB-009,HOB-003 0` at 1600×1000, 1280×720 and 1000×900 (two height-limited sizes and a wide control). Its result JSONs hold each puzzle's split and joined card widths: the "before" numbers for Gate A.

Record the runs and the card widths in the ledger.

## Task 1: The score band

**Files:**
- Modify: `site/src/components/Reveal.svelte`:
  - script ~lines 52–68: import `compare`, derive `result`;
  - markup ~lines 145–157: the band after the top bar's `</header>`; `<Comparison>` ~line 186 gets `{result}`;
  - CSS `.topbar` ~line 187 and `.stage` ~line 216, where `--chrome` is.
- Modify: `site/src/components/Comparison.svelte`:
  - props ~line 9, `result` ~line 12;
  - header ~lines 50–59: drop the `h2` score and the Same-final-position pill, keep the flags and notices, add an `h3` "Decisions" heading;
  - `header` CSS ~lines 113–126.
- Modify: `site/src/components/Branches.svelte`: `.legend`'s `height: var(--chrome)` ~line 190, now `var(--heads)`.
- Modify: `site/src/tokens.css`: Board sizing group ~lines 170–192, add `--score-band`.
- Modify: `docs/design-system.md`, Layout rules ~lines 93–131.
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING` ~line 155.
- Test: `site/src/components/Reveal.test.ts`, `site/src/components/Comparison.test.ts`.

**Interfaces:**
- Produces:
  - Comparison's props become `{ walk: Walk; t: Timeline; result: ReturnType<typeof compare> }`.
  - Reveal's `.stage` sets `--heads` (the board head and captions: today's `calc(1.75rem + 4px + 34px + 4px)`) and `--chrome: calc(var(--heads) + var(--score-band))`.
  - Task 3 reads `--heads` for the graph's head.
- The band's markup, inside `.reveal` after the top bar:

```svelte
<div class="score-band">
  {#if result.total}
    <h2 class="h-section score">Matched {result.matched} of {result.total}</h2>
    <p class="text-note one-line" title={COUNTS}>{COUNTS}</p>
  {:else}
    <p class="text-note one-line">{NONE}</p>
  {/if}
  {#if result.sameEnd}<span class="pill verdict same">Same final position{result.blocksReal ? "" : " (blocks simulated)"}</span>{/if}
</div>
```

  The copy is a proposal for the Limited reviewer and the user. It is exact unless they change it at plan review:
  - `COUNTS = "Out of your decisions that can be graded against the expert's. Rows marked Not counted or Not graded don't count."`
  - `NONE = "No decision on this turn could be graded against the expert's."`

- [ ] **Step 1: Write the failing tests.** In `Reveal.test.ts`, mounted on the existing fixtures:
  - `"shows the score once, above the boards"`: exactly one element in the whole Reveal matches `/Matched \d+ of \d+/`. It is in `.score-band`, and `.score-band` comes before `.stage` in document order (`compareDocumentPosition`).
  - `"says what counts beside the score"`: `.score-band .text-note` has text `COUNTS` and `title` `COUNTS`.
  - `"a turn with nothing graded says so instead of 0 of 0"`: the fixture whose `compare` gives `total === 0` (build one from an all-ungraded line if none exists). The band's text is `NONE`, and no text matches `/Matched 0 of 0/`.
  - `"the band is counted in the boards' height budget"`: the source matches `/--chrome:\s*calc\(var\(--heads\) \+ var\(--score-band\)\)/`. Branches' source matches `/\.legend\s*\{[^}]*height: var\(--heads\)/`.
  - `"the Reveal's top bar never wraps"`: the `.topbar` rule has no `flex-wrap: wrap` and has `flex-wrap: nowrap`. Its puzzle pill shrinks with an ellipsis (`.text-note.one-line`-style `min-width: 0; overflow: hidden; text-overflow: ellipsis`). This is 5b's carried minor.

  In `Comparison.test.ts`: `"has no score of its own"`: the mounted Comparison has no `.score` element and no `/Matched/` text, and it still shows its flags and simulation notice, as the current tests already check.
- [ ] **Step 2: Run** `npx vitest run src/components/Reveal.test.ts src/components/Comparison.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The band's CSS: `display: flex; align-items: baseline; gap: var(--space-4); height: var(--score-band); overflow: hidden;`, with the sentence `min-width: 0` so it is the one that gets cut.
  - `--score-band` starts at `2rem`, with the comment `/* the Reveal's score band above the boards: the score, what counts, and Same final position; boards take it off their height */`.
  - Comparison takes `result` as a prop and keeps everything else.
- [ ] **Step 4: Guide.**
  - Add the Layout rule **"The Reveal's score sits in a band above the boards."** Its points:
    - one line of fixed height (`--score-band`), shown once;
    - its content depends on the line, never on the beat;
    - Reveal boards take it off their height like the head and captions;
    - why: the audit found the score under the replay, at y≈600.
  - Name the rule in the band's CSS comment.
  - Rewrite the two dated rulings as current rules, with no "(user, 2026-11-09…)" and no "replaces …": "The Reveal's joined board takes the split boards' size" (~line 123) and "The Reveal's graph stays in that column…" (~line 128).
  - In "The board has a maximum size", the Reveal's height is "a board's head, captions and table": add "below the score band".
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: all PASS. Lower `SPACING_PENDING` for Reveal and Comparison to their new counts.
- [ ] **Step 6: Screenshot check (small):** HOB-001 and HOB-009's Reveal at 1600×1000 and 1000×900 (`shot.mjs` after a lock-in, or `baseline.mjs ... 2`). Look at the band, and at the graph panel's top beside the boards' tables. Put the shots in the ledger.
- [ ] **Step 7: Commit:** `feat(site): the Reveal's score in a band above the boards, with what counts`

## Gate A (controller): what the band costs, and the user's look

- Rebuild, then run `reveal.mjs` on Gate 0's three puzzles and three sizes. 0 failures required.
- Print a table per puzzle and size: split and joined card width, before (Gate 0) and after, and the change in px and %. Expected: no change at 1600×1000 if it is width-limited; at most the band's height's share at 1280×720 and 1000×900.
- Send the user the Step 6 shots and the table. **STOP.** The user okays the shrink and the copy, or rules: a smaller `--score-band` or shorter copy are token and copy edits. Recommend a new chat after this gate.

## Task 2: Decisions as rows

**Files:**
- Modify: `site/src/components/Comparison.svelte`: the decisions grid, markup ~lines 61–86 and CSS ~lines 130–175.
- Modify: `docs/design-system.md`: Layout rules.
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING`.
- Test: `site/src/components/Comparison.test.ts`, `site/src/components/Comparison.lines.test.ts`. Their `.decisions .col` helpers become `.decisions tbody tr`. Every existing assertion on chip text, `.who`, `.src`, `.result` and `.why` is kept against the new cells.

**Interfaces:**
- Consumes: `cols`, `said`, `half`, `early`, `whereElse`, `stepOf` and `LABEL`, all as they are today; `result` from Task 1.
- Produces: `<table class="decisions data-table">` with `<thead>` columns **Step | You | Expert | Result**. One `<tr class={row.status}>` per `cols` entry, in today's order:
  - `th[scope=row].step`: `stepOf(...)`;
  - `td.you` and `td.expert`: each holds today's `.chip` (its `.who` eyebrow kept, for screen readers and the tests);
  - a Both row: one `td.both` with `colspan="2"`, holding today's `.chip.both`;
  - `td.result`: the `.verdict` label, then `<span class="pill outline not-counted">Not counted</span>` when `!row.counted && row.status !== "ungraded"`, then the `.why` paragraph.

- [ ] **Step 1: Write the failing tests** in `Comparison.test.ts`:
  - `"lays decisions out as rows with Step, You, Expert and Result"`: the `thead th` texts are `["Step", "You", "Expert", "Result"]`, and the `tbody tr` count equals `columns(t).length`.
  - `"a Both row spans the You and Expert columns"`: on the existing Both fixture, `td.both.colSpan === 2`, and the row has no `td.you`.
  - `"marks every row that doesn't count"`: tags only rows that are neither counted nor ungraded. Use the existing after-a-different-attack fixture (its `why` has "Not Counted"), and a held row where both held nothing (status `same`, `counted` false). Each has `.not-counted`; a counted Same row and an ungraded row have none. Then the untagged rows whose status is `same` or `different` number `result.total`.
  - `"long reasons wrap and are never clamped"`: Comparison's source has no `line-clamp`, and no `overflow-x: auto` on `.decisions`. The `.why` rule keeps `white-space: pre-line`, and cells have `overflow-wrap: anywhere`.
- [ ] **Step 2: Run** `npx vitest run src/components/Comparison*.test.ts`. Expected: the new tests FAIL, and the old ones fail on the selector change until it's made.
- [ ] **Step 3: Implement.**
  - Delete the subgrid and column CSS (`.decisions` grid, `.col`, `.chip.both` row span, the `.why` clamp and `.why.held`).
  - The table is `width: 100%`. Step is `white-space: nowrap` and narrow. You and Expert share the width equally. Result is about 30%, and its label and tag sit on one line above the reason.
  - Tints stay the chips' and the verdict's own (`.chip.{status}`, `.verdict.{status}`). No new colour.
- [ ] **Step 4: Guide.** Add the Layout rule **"Decisions read as rows."** Its points:
  - one row per decision, in turn order: Step | You | Expert | Result;
  - text wraps in its cell, never clamped or scrolled sideways;
  - a row that doesn't count says so, so the rows that count add up to the score;
  - why: the audit found five side-scrolling columns hard to scan, and the denominator hard to infer.

  Name the rule in the table's CSS comment.
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: PASS. Lower Comparison's `SPACING_PENDING`.
- [ ] **Step 6: Commit:** `feat(site): decisions as table rows, with a Not counted tag`

## Task 3: The timeline's heading and legend

Bundled with Task 2: one implementer, one review. They are both small and both under the boards.

**Files:**
- Modify: `site/src/components/Branches.svelte`:
  - legend markup ~line 98 and scroller ~line 99;
  - CSS `.legend` ~lines 184–207, `.scroller` ~lines 210–215, `.phase` ~lines 232–238.
- Modify: `docs/design-system.md`: the graph's Layout rule (as rewritten in Task 1).
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING`.
- Test: `site/src/components/Branches.test.ts`.

**Interfaces:**
- Consumes: `--heads` from Task 1.
- Produces:
  - `<h2 class="h-display board timeline-head">Turn timeline</h2>`, in a box of `height: var(--heads)`, where the legend was;
  - then `<div class="graph-panel panel snug">` holding the `.legend` (not scrolling) and then `.scroller` (the scrolling box, which loses `panel snug`).
  - `scroller`, `follow` and every handler are unchanged.

- [ ] **Step 1: Write the failing tests** in `Branches.test.ts`:
  - `"heads the graph Turn timeline"`: `.timeline-head` has text "Turn timeline".
  - `"the legend sits inside the graph's panel, outside its scroller"`: `.graph-panel .legend` exists, and `.scroller .legend` is null. The legend's texts stay `["You", "Expert", "Both", "Spell cast"]`.
  - `"phase marks and the legend are readable"`: the source's `.phase` and `.legend` rules use `font-size: var(--text-meta)` and `--ink-soft`, not `10.5px` and `--muted`.
  - Every existing Branches test passes unchanged, apart from selectors that named `.scroller.panel`.
- [ ] **Step 2: Run** `npx vitest run src/components/Branches.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The phase marks stay inside `GUTTER` (78px) at 12px. If "BEGINNING" overruns the track at 12px uppercase, drop `letter-spacing` before anything else. The geometry constants don't change.
  - The heading is aligned like a board's `h2` (same piece, same box height), so the graph's title lines up with "Both of you".
- [ ] **Step 4: Guide.** The graph's rule gains a sentence: its heading sits level with the boards' headings, and its legend inside its panel. Name it in the CSS comment.
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: PASS. Lower Branches' `SPACING_PENDING`.
- [ ] **Step 6: Screenshot check (small):** HOB-009's Reveal at 1000×900 and 2000×1064, joined and split. Check the head lines up, the legend is inside the panel and the phase marks fit their gutter.
- [ ] **Step 7: Commit:** `feat(site): the timeline's heading, its legend inside the panel, readable marks`

## Gate B (controller): rows checked in chat, then the user's look

- **The table in chat first** (docs/workflow.md: real two-sided lines). Play HOB-009 and HOB-001 on a line that differs from the expert's: at least one Different row, one Only row, and for HOB-009 a moved play. For each, print the rendered table from the page's DOM as Step | You | Expert | Result. Check each row against `compare`'s rows: same reasons, same labels, a tag on exactly the uncounted rows, and untagged graded rows adding up to the score.
- Rebuild. Run `baseline.mjs` (4 puzzles, four sizes) into `<ledger>/gateB/`, and send the user the shots beside Gate 0's. **STOP** for the user's look.
- **The plan's one full run**, after the user's look and any fixes, before the final review: `reveal.mjs` on all 43 at 2000×1064, 1600×1000, 1280×720, 1000×900 and 2560×1440, serially (one Edge lane; 5b's `gateE/run.sh` is the pattern). 0 failures required. The play screen isn't touched, so `fit.mjs` and `stability.mjs` don't run.

## Final review, joint review, PR

- Final whole-branch review (Opus): a senior-engineer review, and a Limited-specialist review of the band's copy, the Not counted tags and the rows.
- Joint review with the user on real puzzles.
- PR, with the rulings and deferred minors in a comment. The roadmap's "merged" line is the PR's last commit, once the user says it's ready (docs/workflow.md).
- 5b carried a second minor to 5c: no test pins the play screen's rail and centre-line placements. It is play-screen work, which 5c doesn't touch, so the PR comment moves it to the roadmap's To do instead.
