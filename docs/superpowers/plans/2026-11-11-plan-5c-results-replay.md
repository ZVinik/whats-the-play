# Plan 5c: Results and replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Reveal's result readable at a glance:
- the score shows once, in a band above the boards;
- the decisions read as rows of a table whose counted rows add up to the score;
- the timeline has a heading, a legend inside its panel and labels you can read.

**Architecture:** Markup and CSS in three components, with small, named exceptions to the design-only rule (below).
- **The score band** sits between the Reveal's top bar and its `.stage`. Its height is a new Board sizing token, `--score-band`. It is added to the `--chrome` the Reveal's boards already take off the window's height, so only height-limited Reveal boards lose that much (the stacked layout at 1280×720 and 1000×900). Gate A measures the cost and shows it to the user.
- **The decisions** become a `<table class="data-table">`, one row per entry of `columns(t)` (unchanged).
- **The graph** gets its heading in the band where its legend sits now, level with the boards' heads. The legend moves inside the graph's panel.

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. Headless Edge through `site/scripts/visual/`. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-11-10-plan-5-ui-design-system-design.md](../specs/2026-11-10-plan-5-ui-design-system-design.md), sections "Design only" and "5c. Results and replay". Audit input: [docs/UI_Plan/DESIGN.md](../../UI_Plan/DESIGN.md), section 2 and the P0/P1 rows.

**Baseline:** main at `96ae183`, where plan 5b ended (user, 2026-11-11). This branch, `plan-5c-results`, starts there.

## User decisions (2026-11-11)

- **The score goes in a band above the boards.** The user chose this over the top bar, accepting that Reveal cards shrink a little on short windows (about the band's height). Gate A measures that shrink and shows it.
- **No "what counts" sentence.** The band is the score alone, plus the existing Same final position pill. The table makes the count readable instead: each row that doesn't count says "Not counted". This amends the spec's "a plain sentence saying what counts". The zero-graded case still gets one line, in place of "Matched 0 of 0".
- **Simple marking, no tags or new reasons.** A row that doesn't count shows "Not counted" where its verdict would be. A play made in different phases shows its verdict once, on the later of its two rows. Player-facing text uses only words the player sees on the page.
  - Why it matters: in 41 of the 43 puzzles the expert held nothing up. So the end-of-turn row usually reads "Same" but never counts, which is the audit's "Matched 1 of 2" confusion.
- **No selected-beat readout.** Each board's captions, the graph's hover box and the decision table already say what happened on a beat.
- **The coloured verdict boxes (`.chip`) stay as they are**, each moved whole into its table cell: same colours, labels and text. Colouring whole rows instead is not part of 5c, and 5d's outline is not changed for it.

## Global Constraints

- **Design only (spec)**, with these exceptions. Each is an `{#if}` or a moved line, not new computation:
  1. `compare(puzzle, walk.path)` moves from Comparison's script to Reveal's, which passes `result` to Comparison as a prop. The score is drawn in Reveal's band, so it's computed once and shown once.
  2. The band shows `NONE` when `result.total === 0`.
  3. A row with `!row.counted` whose status isn't `ungraded` shows the label "Not counted" in place of its `LABEL[row.status]`, in the `.verdict.ungraded` look.
  4. A play made in different phases is one `Row` drawn as two table rows (`columns()`, `site/src/lib/reveal.ts` ~line 170). Its **earlier half** (`half && early(row, half)`) shows no label, only today's `whereElse` line.

  Apart from these, nothing in `site/src/lib/` changes. The sizing TS (`px`, `rail`, `lane`, `splitWidth`, `stacks`, `FLOOR`, Board's `fit`) is unchanged, and so is Branches' geometry (`ROW`, `TOP`, `W`, `GUTTER`, `TRACK_X`, `TRACK_W`, `X`). **If a fix turns out to need any of these, stop and bring it to the controller.**
- **Player-facing words:** only words the player sees on the page; never "tag" or "untagged" (user, 2026-11-11).
- **Everything in the system:**
  - `--score-band` goes in `tokens.css`'s Board sizing group with a same-line purpose comment. The style page lists it automatically.
  - Looks reuse existing pieces: `.h-section.score`, `.text-note`, `.pill`, `.verdict`, `.chip`, `.data-table`, `.h-display.board` and `.panel.snug`. **No new piece is expected.** If one is needed, it goes in `app.css` and on the style page, and the report says why.
- **Placement rules:** each new placement is a current rule in `docs/design-system.md`'s Layout rules, and its CSS carries `/* Layout rules: "…" */` naming it. `design.test.ts`'s "every Layout rules comment names a rule in the guide" enforces the match.
- **Spacing:** touched declarations use `--space-*` where a step matches. Each touched file's count in `SPACING_PENDING` (`site/src/test/design.test.ts` ~line 155) is lowered to its new count, and no count goes up.
- **Layout holds still:** nothing moves between beats. The band's height is fixed (one line). Its content depends only on the puzzle and the locked-in line, never on the beat. `reveal.mjs` passes at every size in the full run before the final review.
- **Wording:** every grading label (`LABEL` in Comparison), reason (`row.why`), timing note (`whereElse`), notice and end-state row stays, with the same words. The only change is exceptions 3 and 4, where "Not counted" replaces a label or the label is left off.
- **CSP `style-src 'self'`:** no inline `style=`.
- **Tests:** synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`).
- **LF line endings.** From `site/`, `npm run check` and `npx vitest run` pass at every commit.
- **The guide states current rules** (user, 2026-11-10): Task 1 rewrites the two dated Reveal rulings 5b left for 5c (`docs/design-system.md` ~lines 123 and 128).
- Screenshots and ledger output go in `.superpowers/sdd/2026-11-11-plan-5c-results/`, never in git.

## Review Focus

1. **The height budget missing the band.** If `--score-band` isn't in the `--chrome` Board subtracts, a height-limited Reveal board runs off the window by the band's height. Task 1 pins `--chrome` in a source test. Gate A checks each table's bottom against the window.
2. **The graph's panel no longer level with the boards' tables.** The legend's band is `--chrome` today. With the band inside `--chrome`, the graph's head must use the head-and-captions height alone (`--heads`). Task 1 pins it, and the Gate A screenshots check it by eye.
3. **Rows that don't add up to the score.** `result.total` counts every counted row, Only you and Only the expert included. **The rows labelled Same, Different, Only you or Only the expert number exactly `result.total`, and the Same ones `result.matched`** (Task 2's test). It runs on fixtures with a moved play, a row after a different attack, a held row where both held nothing, and a Noted row.
4. **Long text in a row.** A trigger with many lines, or the held row's "Couldn't price: …" list, must wrap inside its cell, with no sideways scroll and no clamping. Task 2 pins the CSS. Gate B checks HOB-009 at 1000×900.
5. **The score cut off.** Reveal's scoped `h2` rule ellipsises; the band's score and pill must never be cut. Task 1 pins `flex: none` on both.

---

## Baseline: 5b's saved Gate E (nothing re-run)

The user ruled (2026-11-11): use 5b's saved baseline, not a re-run.
- **Card widths:** `.superpowers/sdd/2026-11-10-plan-5b-play-screen/gateE/reveal/result-<w>x<h>.json`. They come from `reveal.mjs` on all 43 puzzles at 2000×1064, 1600×1000, 1280×720, 1000×900 and 2560×1440, at `52d03ba`. Its Reveal is the same as main's at `96ae183`: the commits after it changed only tests, comments and `fit.mjs`. These are the "before" numbers for Gate A and the full run.
- **Looks:** 5b saved no Reveal screenshots at its end. Gate shots are shown beside the same puzzle on main (the live site, whatstheplay.io, serves main's Reveal).

## Task 1: The score band

**Files:**
- Modify: `site/src/components/Reveal.svelte`:
  - script ~lines 52–68: import `compare`, derive `result`;
  - markup ~lines 145–157: the band after the top bar's `</header>`; `<Comparison>` ~line 195 gets `{result}`;
  - CSS: `.topbar` ~line 200; `h2` ~lines 247–253, which is scoped and so applies to the band's `h2` too; `.stage` ~line 216, where `--chrome` is.
- Modify: `site/src/components/Comparison.svelte`:
  - props ~line 9, `result` ~line 12;
  - header ~lines 50–59: drop the `h2` score and the Same-final-position pill, keep the flags and notices, add an `h3` "Decisions" heading;
  - `header` CSS ~lines 113–126.
- Modify: `site/src/components/Branches.svelte`: `.legend`'s `height: var(--chrome)` ~line 190, now `var(--heads)`.
- Modify: `site/src/tokens.css`: Board sizing group ~lines 170–192, add `--score-band`.
- Modify: `docs/design-system.md`, Layout rules ~lines 93–131.
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING` ~line 155.
- Test: `site/src/components/Reveal.test.ts`, `site/src/components/Comparison.test.ts`, `site/src/components/Comparison.lines.test.ts`.
  - Rewritten, not duplicated: `Reveal.test.ts` ~line 430, which pins `.legend`'s height as `var(--chrome)`; it becomes the `--heads` assertion below.
  - `Comparison.lines.test.ts` ~line 20 mounts without `result`: pass `compare(fixture, path)`, imported from the module its `vi.mock` already wraps.

**Interfaces:**
- Produces:
  - Comparison's props become `{ walk: Walk; t: Timeline; result: ReturnType<typeof compare> }`.
  - Reveal's `.stage` sets `--heads`, the board head and captions: today's `calc(1.75rem + 4px + 34px + 4px)`. It also sets `--chrome: calc(var(--heads) + var(--score-band))`.
  - Task 3 reads `--heads` for the graph's head.
- The band's markup, inside `.reveal` after the top bar:

```svelte
<div class="score-band">
  {#if result.total}
    <h2 class="h-section score">Matched {result.matched} of {result.total}</h2>
  {:else}
    <p class="text-note">{NONE}</p>
  {/if}
  {#if result.sameEnd}<span class="pill verdict same">Same final position{result.blocksReal ? "" : " (blocks simulated)"}</span>{/if}
</div>
```

  - `NONE = "Nothing this turn could be scored against the expert's line."`

- [ ] **Step 1: Write the failing tests.** In `Reveal.test.ts`, mounted on the existing fixtures:
  - `"shows the score once, above the boards"`: exactly one element in the whole Reveal matches `/Matched \d+ of \d+/`. It is in `.score-band`, and `.score-band` comes before `.stage` in document order (`compareDocumentPosition`).
  - `"a turn with nothing graded says so instead of 0 of 0"`: a new fixture with `total === 0`: one decision on a node listed in `uncompared`, and an end node with no `held`, as `compare.test.ts` ~lines 75–89 builds them. The band's text is `NONE`, and no text matches `/Matched 0 of 0/`.
  - `"the band is counted in the boards' height budget"`: the source matches `/--chrome:\s*calc\(var\(--heads\) \+ var\(--score-band\)\)/`. Branches' source matches `/\.legend\s*\{[^}]*height: var\(--heads\)/`.
  - `"the score is never cut"`: the band's score and pill rules have `flex: none`.
  - `"the Reveal's top bar never wraps"` (5b's carried minor): the `.topbar` rule has `flex-wrap: nowrap` and no `flex-wrap: wrap`. Its puzzle pill shrinks with an ellipsis (`min-width: 0; overflow: hidden; text-overflow: ellipsis`).

  In `Comparison.test.ts`: `"has no score of its own"`: the mounted Comparison has no `.score` element and no `/Matched/` text. It still shows its flags and simulation notice, as the current tests already check.
- [ ] **Step 2: Run** `npx vitest run src/components/Reveal.test.ts src/components/Comparison.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The band's CSS: `display: flex; align-items: baseline; gap: var(--space-4); height: var(--score-band); overflow: hidden;`, with no margin. Its `h2` and `p` get `margin: 0`.
  - The score and the pill get `flex: none`, overriding the scoped `h2` ellipsis rule.
  - `--score-band` starts at `2rem`, with the comment `/* the Reveal's score band above the boards: the score and Same final position; boards take it off their height */`.
  - Comparison takes `result` as a prop and keeps everything else.
- [ ] **Step 4: Guide.**
  - Add the Layout rule **"The Reveal's score sits in a band above the boards."** Its points:
    - one line of fixed height (`--score-band`), shown once;
    - its content depends on the line, never on the beat;
    - Reveal boards take it off their height, like the head and captions;
    - why: the audit found the score under the replay, at y≈600.
  - Name the rule in the band's CSS comment.
  - Rewrite the two dated rulings as current rules, without "(user, 2026-11-09…)" or "replaces …": "The Reveal's joined board takes the split boards' size" (~line 123) and "The Reveal's graph stays in that column…" (~line 128).
  - In "The board has a maximum size", the Reveal's height is "a board's head, captions and table". Add "below the score band".
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: all PASS. Lower `SPACING_PENDING` for Reveal and Comparison to their new counts.
- [ ] **Step 6: Screenshot check (small):** HOB-001 and HOB-009's Reveal at 1600×1000 and 1000×900 (`shot.mjs` after a lock-in, or `baseline.mjs ... 2`). Look at the band, and at the graph panel's top beside the boards' tables. Put the shots in the ledger.
- [ ] **Step 7: Commit:** `feat(site): the Reveal's score in a band above the boards`

## Gate A (controller): what the band costs, and the user's look

- Rebuild, then run `reveal.mjs` on HOB-001, HOB-009 and HOB-003 at 1600×1000, 1280×720 and 1000×900 (two height-limited sizes and a wide control). 0 failures required.
- `reveal.mjs` checks stability and widths, never that a board fits the window. So at each of those sizes, the controller also reads every `.reveal-board .table`'s bottom at the first stop and at a split stop, with a `shot.mjs`-style `Runtime.evaluate`. It must be ≤ `innerHeight` for a stacked layout's first board and for both boards side by side. Record the numbers.
- Print a table per puzzle and size: split and joined card width, before (5b's Gate E JSON) and after, and the change in px and %. Expected: no change at 1600×1000 if it is width-limited, and at most the band's share of the height at 1280×720 and 1000×900.
- Send the user the Step 6 shots and the table. **STOP.** The user okays the shrink, or rules on it: a smaller `--score-band` is a token edit. Recommend a new chat after this gate.

## Amendment 1 (user, 2026-11-11, at Gate A): the score in the top bar

With the "what counts" sentence gone, the score is a short heading that fits the Reveal's top bar, so the band's height cost is pointless. At Gate A the band cost 7% of the card width at 1280×720.
- **The change:**
  - "Matched X of Y" (`.h-section.score`), `NONE` and the Same-final-position pill move into the Reveal's `.topbar`, after the puzzle pill.
  - The `.score-band` element, the `--score-band` token, `--heads` and the `--chrome` change are removed. `--chrome` returns to `calc(1.75rem + 4px + 34px + 4px)`, and Branches' `.legend` to `height: var(--chrome)`.
  - Everything else in Task 1 stays: `compare` moved to Reveal, Comparison's `result` prop, its "Decisions" heading, the nowrap top bar and the guide's rewritten rulings.
- **Overflow:** the score, the pill and the controls are `flex: none`. The puzzle pill is the only item that shrinks (ellipsis), so on a narrow window it gives way first.
- **Guide:** the Layout rule becomes **"The Reveal's score sits in its top bar."** It says: shown once, after the puzzle pill; content depends on the line, never on the beat; the bar keeps one fixed height. The "below the score band" wording is undone.
- **Tests:**
  - the score shows once, inside `.topbar`;
  - `NONE` shows instead of 0 of 0;
  - the score and pill are `flex: none`;
  - `--chrome` is the head and captions alone, with no `--score-band` token left;
  - the top bar still never wraps.
- **Check:** `reveal-fit.mjs` (ledger) on HOB-001, HOB-009 and HOB-003 at 1600×1000, 1280×720 and 1000×900. Card widths must equal 5b's Gate E. The top bar must stay one line at 1000×900, and the shots are looked at.
- Plan reviewers skipped (user, 2026-11-11): the change removes code. The task re-review checks it.

## Amendment 2 (user, 2026-11-11, at the joint review): the top bars, from a designer's mockup

The user picked three ideas from a designer's mockup. One more, the buttons, goes to 5d. The other, the timeline along the bottom, goes to the roadmap as an idea; it reverses a ruling from 2026-11-09.

1. **A divider, then the puzzle as plain text**, in both the play screen's and the Reveal's top bars:
   - after the site title, a thin vertical divider, then `HOB-003 · Turn 5, your turn`;
   - the text is the same as today, but plain, not in a `.pill`.

   It is a new shared piece in `app.css`, `.crumb`: muted text with a left divider in an existing line token. It is shown on the style page. Board's top bar (`Board.svelte` ~line 713) and Reveal's (`Reveal.svelte` ~line 152) both use it. In the Reveal it still gives way first, with an ellipsis and `title` set to the full text.
2. **The Reveal's score centred** in its top bar, on the bar's centre line (e.g. `grid-template-columns: 1fr auto 1fr`, with the score in the middle column).
   - The left group (title and crumb) and the right group (the Same-final-position pill, then the controls, right-aligned) keep the shrink order Amendment 1's fix set: the crumb gives way first, then the pill and NONE. The score and the controls are never cut.
   - Where the pill goes is left to the builder (beside the score, or at the start of the right group). It must not push the score off centre.
3. **A line under the top bar**, on both screens: a 1px bottom border in an existing line token.
   - The bar's total height doesn't change. The border sits inside `calc(var(--topbar) - 12px)` (`box-sizing: border-box`), so `--topbar`'s height budget and every board's size are untouched.

- **Guide:**
  - the Layout rules for both top bars (the play screen's "one fixed height" and "The Reveal's score sits in its top bar.") are updated: the crumb, the centred score, the line;
  - `.crumb` goes in the Pieces table.
- **Tests:**
  - both bars render the crumb (no `.pill` for the puzzle);
  - the Reveal's score is in the bar's centre column;
  - each bar's rule keeps `height: calc(var(--topbar) - 12px)` and has `box-sizing: border-box` with the border;
  - `.crumb` is on the style page (the existing guards).
- **Check:**
  - `reveal-fit.mjs` on HOB-001, HOB-009 and HOB-003 at 1600×1000, 1280×720 and 1000×900: 0 failures, widths unchanged;
  - `fit.mjs` at 1000×900 and 1600×1000 on the same three, 0 clipped;
  - the top bar's overflow measurement at 1000×900 with the long pill and NONE, as in the final fix wave;
  - shots looked at.
- Plan reviewers skipped: a small CSS and markup change. The task review checks it.

## Task 2: Decisions as rows

**Files:**
- Modify: `site/src/components/Comparison.svelte`: the decisions grid, markup ~lines 61–86 and CSS ~lines 130–175.
- Modify: `docs/design-system.md`: Layout rules.
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING`.
- Test: `site/src/components/Comparison.test.ts`, `site/src/components/Comparison.lines.test.ts`.
  - Their `.decisions .col` helpers become `.decisions tbody tr`. Every existing assertion on chip text, `.who`, `.src`, `.result` and `.why` is kept against the new cells.
  - Three tests check the deleted grid and are rewritten for the table:
    - `Comparison.test.ts` ~line 96 (`.chip.both` spans 2 grid rows) becomes the colspan test;
    - ~line 143 (the reason clamps) becomes the wrap test;
    - ~line 155 (five rows) becomes the row-count test.

**Interfaces:**
- Consumes: `cols`, `said`, `half`, `early`, `whereElse`, `stepOf` and `LABEL`, all as they are today; `result` from Task 1.
- Produces: `<table class="decisions data-table">` with `<thead>` columns **Step | You | Expert | Result**. One `<tr class={row.status}>` per `cols` entry, in today's order:
  - `th[scope=row].step`: `stepOf(...)`;
  - `td.you` and `td.expert`: each holds today's `.chip`, its `.who` eyebrow kept (for screen readers and the tests);
  - a Both row: one `td.both` with `colspan="2"`, holding today's `.chip.both`;
  - `td.result`, in three cases:
    - a counted row, or an ungraded one: today's `.result.verdict` label;
    - a row that is neither counted nor ungraded (exception 3): `<span class="result verdict ungraded">Not counted</span>` instead;
    - a moved play's earlier half (exception 4): no label.

    Then the `.why` paragraph (`whereElse` on the earlier half), as today.
  - Rows after a different attack keep `why`'s existing "Not Counted: it came after…" line. `compare`'s text doesn't change.

- [ ] **Step 1: Write the failing tests** in `Comparison.test.ts`:
  - `"lays decisions out as rows with Step, You, Expert and Result"`: the `thead th` texts are `["Step", "You", "Expert", "Result"]`, and the `tbody tr` count equals `columns(t).length`.
  - `"a Both row spans the You and Expert columns"`: on the existing Both fixture, `td.both.colSpan === 2`, and the row has no `td.you`.
  - `"a row that doesn't count says Not counted"`: each fixture's row `.result` reads "Not counted". The fixtures:
    - **after a different attack:** port `compare.test.ts` ~lines 240–243 (node 14's combat changed, path `[1,0,2,0,0,0,0,1,0,2,0,0]`). Clone with `structuredClone(fixture)`, as `Comparison.test.ts` ~lines 114–116 does. Don't use the fixture at ~lines 74–76: it only rewrites `why` and keeps `counted: true`.
    - **a held row where both held nothing:** an end node with `{ held: [] }` and the default `held_up: []`. Its status is `same` and it isn't counted.
    - **a Noted row:** you held up more than the expert.

    A counted Same row, an Only you row and an ungraded row ("Not graded") keep their labels.
  - `"a moved play shows its verdict once, on its later row"`: on the moved-play fixture, the earlier row has no `.result` and still shows its `whereElse` line. The later row has the label and `why`.
  - `"the rows that count add up to the score"`: on each fixture above and on the moved-play fixture, count the rows whose `.result` reads Same, Different, Only you or Only the expert. That count equals `result.total`, and the Same rows equal `result.matched`.
  - `"long reasons wrap and are never clamped"`: Comparison's source has no `line-clamp` and no `overflow-x: auto` on `.decisions`. The `.why` rule keeps `white-space: pre-line`, and the cells have `overflow-wrap: anywhere`.
- [ ] **Step 2: Run** `npx vitest run src/components/Comparison*.test.ts`. Expected: the new tests FAIL, and the old ones fail on the selector change until it's made.
- [ ] **Step 3: Implement.**
  - Delete the subgrid and column CSS: the `.decisions` grid, `.col`, the `.chip.both` row span, the `.why` clamp and `.why.held`.
  - Lay out the table:
    - the table is `width: 100%`;
    - Step is `white-space: nowrap` and narrow;
    - You and Expert share the width equally;
    - Result is about 30%, with its label above the reason.
  - Tints stay the chips' and the verdict's own (`.chip.{status}`, `.verdict.{status}`). No new colour.
- [ ] **Step 4: Guide.** Add the Layout rule **"Decisions read as rows."** Its points:
  - one row per decision, in turn order: Step | You | Expert | Result;
  - text wraps in its cell, never clamped or scrolled sideways;
  - a row that doesn't count says "Not counted", and a play made in different phases shows its verdict once, on its later row, so the rows that count add up to the score;
  - why: the audit found five side-scrolling columns hard to scan, and the score's total hard to work out.

  Name the rule in the table's CSS comment.
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: PASS. Lower Comparison's `SPACING_PENDING`.
- [ ] **Step 6: Commit:** `feat(site): decisions as table rows; rows that don't count say so`

## Task 3: The timeline's heading and legend

Bundled with Task 2: one implementer, one review. They are both small and both under the boards.

**Files:**
- Modify: `site/src/components/Branches.svelte`:
  - legend markup ~line 98 and scroller ~line 99;
  - CSS `.legend` ~lines 184–207, `.scroller` ~lines 212–218, `.phase` ~lines 236–241.
- Modify: `docs/design-system.md`: the graph's Layout rule (as rewritten in Task 1).
- Modify: `site/src/test/design.test.ts`: `SPACING_PENDING`.
- Test: `site/src/components/Branches.test.ts`.

**Interfaces:**
- Consumes: `--heads` from Task 1.
- Produces:
  - `<h2 class="h-display board timeline-head">Turn timeline</h2>`, in a box of `height: var(--heads)`, where the legend was;
  - then `<div class="graph-panel panel snug">`, holding the `.legend` (not scrolling) and then `.scroller` (the scrolling box, which loses `panel snug`);
  - `scroller`, `follow` and every handler unchanged.
- The hover `.tip` (`position: fixed`, ~line 290) stays outside `.graph-panel`, as it is today.
- The new `h2` gets `margin: 0`, so the panel starts level with the boards' tables.

- [ ] **Step 1: Write the failing tests** in `Branches.test.ts`:
  - `"heads the graph Turn timeline"`: `.timeline-head` has text "Turn timeline".
  - `"the legend sits inside the graph's panel, outside its scroller"`: `.graph-panel .legend` exists, and `.scroller .legend` is null. The legend's texts stay `["You", "Expert", "Both", "Spell cast"]`.
  - `"phase marks and the legend are readable"`: the source's `.phase` and `.legend` rules use `font-size: var(--text-meta)` and `--ink-soft`, not `10.5px` and `--muted`.
  - Every existing Branches test passes unchanged, apart from selectors that named `.scroller.panel`.
- [ ] **Step 2: Run** `npx vitest run src/components/Branches.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The phase marks stay inside `GUTTER` (78px) at 12px. If "BEGINNING" overruns the track at 12px uppercase, drop `letter-spacing` first. The geometry constants don't change.
  - The heading is aligned like a board's `h2` (same piece, same box height), so the graph's title lines up with "Both of you".
- [ ] **Step 4: Guide.** The graph's rule gains a sentence: its heading sits level with the boards' headings, and its legend sits inside its panel. Name it in the CSS comment.
- [ ] **Step 5: Run** `npm run check && npx vitest run`. Expected: PASS. Lower Branches' `SPACING_PENDING`.
- [ ] **Step 6: Screenshot check (small):** HOB-009's Reveal at 1000×900 and 2000×1064, joined and split. Check that the head lines up, the legend is inside the panel, and the phase marks fit their gutter.
- [ ] **Step 7: Commit:** `feat(site): the timeline's heading, its legend inside the panel, readable marks`

## Gate B (controller): rows checked in chat, then the user's look

- **The table in chat first** (docs/workflow.md: real two-sided lines). Play HOB-009 and HOB-001 on a line that differs from the expert's. Include at least one Different row and one Only row, and for HOB-009 a moved play. For each, print the rendered table from the page's DOM as Step | You | Expert | Result, and check each row against `compare`'s rows:
  - the same reasons and labels;
  - "Not counted" on exactly the rows that don't count;
  - a moved play's verdict shown once;
  - the labelled rows adding up to the score.
- Rebuild. Run `baseline.mjs` (4 puzzles, four sizes) into `<ledger>/gateB/` and send the user the shots. **STOP** for the user's look.
- **The plan's one full run**, after the user's look and any fixes, before the final review: `reveal.mjs` on all 43 at 2000×1064, 1600×1000, 1280×720, 1000×900 and 2560×1440. Run serially, one Edge lane, with 5b's `gateE/run.sh` as the pattern. 0 failures required. The play screen isn't touched, so `fit.mjs` and `stability.mjs` don't run.

## Final review, joint review, PR

- Final whole-branch review (Opus): a senior-engineer review, and a Limited-specialist review of the score band, the "Not counted" rows and the table.
- Joint review with the user on real puzzles.
- PR, with the rulings and deferred minors in a comment. The roadmap's "merged" line is the PR's last commit, once the user says it's ready (docs/workflow.md).
- 5b carried a second minor to 5c: no test pins the play screen's rail and centre-line placements. That is play-screen work, which 5c doesn't touch, so the PR comment moves it to the roadmap's To do instead.
- Deferred from the plan's Limited review: "You went back after seeing the blocks" and the simulated-blocks notice stay above the decision table rather than in the score band.
