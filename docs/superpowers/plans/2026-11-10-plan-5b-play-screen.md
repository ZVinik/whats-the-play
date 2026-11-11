# Plan 5b: The play screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the play screen's layout friction with the design system 5a built. The board gets a maximum size, which sets the largest card. The hand is never clipped. The current step sits beside the one primary action, the instruction stays on the board's centre line, and Lock in shows once. Loading cards show a frame with their name instead of a black face. The style page gets a board-sizing panel, so the sizing rules can be seen.

**Architecture:** CSS and markup only (the design-only rule).
- The cap is a token, `--play-max`, set as a max width on the puzzle page's `main`. Board's `fit` already measures `.main`'s width, and the Reveal measures `.stage`, so both follow the cap with no change to their math.
- `--card-max` is re-valued from screenshots.
- The hand fix is in the CSS height budget: the `3.5rem` top-bar term in `.table`'s `min-height` and `.side`'s `--w`.
- The action cluster puts the current step's name beside the phase button, from an approved mockup. The hint pill stays on the board's centre line (user, 2026-11-10).
- The loading frame is the card's name painted under its image, so the image covers it once it loads.
- The style page's panel embeds the real dev site in four scaled iframes and reads each one's card widths from its DOM.

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. Headless Edge through `site/scripts/visual/`. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-11-10-plan-5-ui-design-system-design.md](../specs/2026-11-10-plan-5-ui-design-system-design.md), sections "Design only" and "5b. The play screen". Roadmap row 5 adds two items: the board-sizing panel, and `--card-max` drawn as a real card. Audit input: [docs/UI_Plan/DESIGN.md](../../UI_Plan/DESIGN.md), the play-layout rows and "Board and hand".

## Global Constraints

- **Every board and card size is a token, adjusted in `tokens.css` alone (user, 2026-11-10).** This covers the page cap, the card max and min, the hand card, the pile sizes, the side column, the top bar and the action box. They form one Board sizing group, which the style page shows with the sizing panel beside it. Changing the board's or a card's size is an edit to that group and nothing else, and the panel shows the result live. A value that has to stay a literal is listed in Task 3b with its reason.
- **Placement is part of the system as rules (user, 2026-11-10).** Every placement that is a design decision is written as a current rule in `docs/design-system.md`'s Layout rules: where a piece sits, such as the primary action at the bottom of the rail or Lock in on the centre line. The CSS that implements a rule carries a one-line comment naming it (`/* Layout rules: "…" */`). Where a test can check the rule, a test does. Placement CSS stays in its component, because it only means something there.
- **Spacing is tokens from 5b on (user, 2026-11-10).** New and touched elements use the Spacing group (Task 4b). The raw spacing left in each file is counted in `SPACING_PENDING`. A count may only go down, and 5d must bring every count to zero.
- **Two exceptions to design-only (user, 2026-11-10):**
  - The Reveal's TS copies of its sizes are read from `tokens.css`'s source (`?raw`, as the style page already does), not hardcoded. That covers `rail`'s pile clamp, `lane`'s pile clamp, `COUNT_W`, `SIDE` and `NARROW`. The formulas don't change. Task 3b, and Task 4c, which caps the height they read (Amendment 1).
  - Controls gets one new prop, `early`, and an `{#if}` on it. Board passes it the negation of the condition its centre Lock in already uses. Task 6 only.
- **Design only:** apart from those exceptions, no file in `site/src/lib/` changes. Board's `fit`, `EDGE`, `BAND` and the other TS sizing constants, and the Reveal's `lane`, `splitWidth`, `stacks` and `FLOOR` formulas, are unchanged (Task 4c caps only the height they read). A `.svelte` script block may change only to import a piece or pass a prop. **If a fix turns out to need a change to `fit` or Reveal's TS, stop and bring it to the user** (spec).
- **Everything in the system:** new values are tokens in `site/src/tokens.css`, each with a same-line purpose comment. New looks are pieces in `site/src/app.css`. The style page shows each new token and piece, and `design.test.ts` and `StylePage.test.ts` enforce this.
- **Layout holds still:** no play resizes a card or moves the layout (docs/design-system.md, Layout rules). The stability and Reveal checks pass at every gate that changes layout.
- **Check sizes:** 2000×1064, 1600×1000, 1280×720 and 1000×900, plus the audit's 1348×936 and 1366×768 for the hand.
- **CSP `style-src 'self'`:** no inline `style=` in markup. `style:` directives are fine.
- **Tests:** synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`). No test reads `data/` or `public/puzzles/`.
- **LF line endings.** From `site/`, `npm run check` passes at every commit.
- **The guide states current rules:** each task that changes a layout rule rewrites its dated ruling in `docs/design-system.md` into a current rule, with no dates (user, 2026-11-10).
- Screenshots and ledger output go in `.superpowers/sdd/2026-11-10-plan-5b-play-screen/`, never in git.

## Review Focus

0. **Something new that isn't in the system.** Each change lands in `tokens.css` or `app.css` and has a sample on the style page. The checked list:
   - tokens: Board sizing (3b), `--topbar` (3), `--board-max-w`, `--board-max-h` and `--card-max` (4, 4c);
   - tokens: Spacing (4b);
   - pieces: `.text-note.one-line` (3), `.btn-group` and the reused `.eyebrow` (6);
   - placement: guide rules with linked CSS comments (3, 4, 6), and a test that each comment names a rule (8);
   - game objects: the loading frame (7) is a Card state drawn from tokens, shown as a `loading` card;
   - the style page: the sizing panel (2).

   Outside the style page on purpose: `fit.mjs` (a check tool), the mockup (a one-time reference), the shortened notice (copy), `tokens.ts` (it reads the tokens, holds none), and placement CSS (its rules are in the guide). Reviewers check each diff for a new look styled locally.
   **A size that lives somewhere other than the Board sizing group.** A literal left in a component, or a TS copy, means a later size change silently misses a place, and the Reveal's stack decision drifts from what the CSS draws. Task 3b's tests fail on any such literal. They also check that the TS reads the same values the CSS uses. Reviewers check each task's diff for new size literals.
1. **The top bar wrapping to two or three lines.** The notice is a long sentence, so on narrower windows the top bar grows past the `3.5rem` the height budget assumes, and the table runs off the bottom of the window. Task 3's check is `fit.mjs` at every size, plus 1348×936 and 1366×768, at scale 1 and 1.5, with zero clipped hands.
2. **The Reveal under the cap.** A capped `main` narrows `.stage`, which moves the split/stack threshold (`stacks`, FLOOR 0.55). At 2000 and 1600 wide, side by side must still hold. Task 4 runs `reveal.mjs` at the four sizes.
3. **Early Lock in.** One Lock in at the end step must not remove locking in before the end. Task 6 adds a test that the early path still shows before the end node and is gone at it.
4. **A text-only card (no image).** Its face already shows its name, so the loading frame must not double it. Task 7's test covers both kinds.
5. **The style page's iframes on a slow or broken dev server.** A frame that never loads must say so, not show a stale or zero card width. A frame that loads an error page must read "couldn't measure", not "battlefield none". Task 2's tests cover both.

---

## Gate 0 (controller, before Task 1): baseline and reproduction

- Build and serve `main`'s site (`npm run build && npx vite preview --port 4180`). Run `node scripts/visual/baseline.mjs .superpowers/sdd/2026-11-10-plan-5b-play-screen/baseline` and the stability check at 1600×1000 (`baseline-stability-1600x1000.txt`).
- Reproduce the audit's clipped hand: `shot.mjs` HOB-001 at 1348×936 and 1366×768. Record in the ledger the top bar's height and whether the hand's bottom is past the window. Task 1's tool makes this exact.

## Task 1: `fit.mjs`, a sizing measurement for every puzzle

**Files:**
- Create: `site/scripts/visual/fit.mjs`
- Modify: `site/scripts/visual/README.md` (tools table)

**Interfaces:**
- Consumes: `launch`, `SITE`, `ready`, `puzzleIds` from `cdp.mjs`.
- Produces: `node scripts/visual/fit.mjs <out.json> <w> <h> [scale] [puzzles, default all]`. It writes one row per puzzle: `{ id, w, h, topbar, table: {top, bottom}, battlefield, hand, handBottom, clipped, overflowX }`.
  - `battlefield` and `hand` are the width in CSS px of the first `.side .face` and `[data-zone="expert-hand"] .face`, or `null` if the zone is empty.
  - `clipped` is about **your** hand only (user, 2026-11-10). It is true when your hand's visible row ends below `innerHeight`. That row is the bottom of `.expert .bottom`, the 62% of each card that shows above the table's edge. The rest of each card hangs off the table on purpose, as in Arena, and isn't counted. The opponent's hand (`[data-zone="opponent-hand"]`) is meant to be cut off at the table's top edge. The tool never measures it, and nothing in this plan changes it.
  - `overflowX` is true when `document.documentElement.scrollWidth > innerWidth`.
  - The tool prints a summary (puzzles, clipped count, card width min and max) and exits non-zero if any puzzle is clipped or overflows.

- [ ] **Step 1:** Write `fit.mjs` from `baseline.mjs`'s pattern: open each puzzle, wait for the board (`.arena .table` present, then `ready`), and measure with one `Runtime.evaluate`. Don't wait on a button's text: Task 6 renames the top bar's Lock in.
- [ ] **Step 2: Run** it on `main` at 1348×936 against `vite preview`. Expected: HOB-001 `clipped: true`, as in the audit. If not, record what the audit saw differently and tell the controller before going on.
- [ ] **Step 3: Commit:** `feat(visual): fit.mjs measures card widths and hand clipping per puzzle`

**Controller, after Task 1:** run `fit.mjs` at all six sizes, at scale 1 and 1.5, on all puzzles. Save the results in the ledger as the "before" numbers. They are the start of Task 3's diagnosis, and Task 4's cap candidates read from them.

## Task 2: The board-sizing panel on the style page

**Files:**
- Create: `site/src/style/Sizing.svelte`
- Modify: `site/src/style/StylePage.svelte` (mount the panel; draw `--card-max` as a real card)
- Modify: `site/src/style/StylePage.test.ts`
- Modify: `docs/design-system.md` (the style page row: what the panel shows)

**Interfaces:**
- Produces: `<Sizing />`. It fetches `/puzzles/index.json` and takes the first id. It renders one figure per check size, `SIZES = [[2000, 1064], [1600, 1000], [1280, 720], [1000, 900]]` (the same list as `baseline.mjs`):
  - an `<iframe src="/#/p/<id>">` that is exactly w×h, scaled by `style:scale` with `transform-origin: 0 0`. It sits inside a wrapper sized to the scaled box, since a scaled iframe still takes w×h of layout. The scale fits a quarter of the panel's width;
  - a caption: `"<w>×<h> · battlefield <n>px · hand <m>px"`, measured from the frame's DOM once it loads, as in `fit.mjs`.
    - Before it loads, the caption reads `"<w>×<h> · loading"`.
    - A zone with no card reads `"battlefield none"`.
    - After load, a frame whose DOM can't be read, or that has no `.arena .table` (an error or 404 page), reads `"<w>×<h> · couldn't measure"`.
  - If the index fetch fails, the panel reads `"Couldn't load the puzzle list"`, and nothing throws.
  - The panel works only on the dev server. `vite preview` sends `frame-ancestors 'none'` (vite.config.ts ~line 14), and the style page never ships anyway. The guide says so.
- The `--card-max` sample becomes a real `Card` (the Bear fixture already on the page), drawn with `style:--w="var(--card-max)"` and labelled `"--card-max: <value>"`. It replaces the grey bar (`kind === "width"`).

- [ ] **Step 1: Write the failing tests** in `StylePage.test.ts`. Stub `fetch` in a `beforeEach` for the whole file to return `[{ id: "TST-001" }]`, since every existing test now mounts the panel too.
  - `"sizing panel shows the first puzzle at the four check sizes"`: four iframes, each with `src` ending `#/p/TST-001` and `width`/`height` attributes 2000/1064, 1600/1000, 1280/720 and 1000/900.
  - `"a sizing frame reads loading until it loads"`: assert synchronously right after mount and the fetch's flush, before any `load` event (jsdom's iframes may fire `load` for about:blank). Each caption contains `"2000×1064 · loading"`, and so on.
  - `"a frame with no board reads couldn't measure"`: fire `load` on a frame whose document is empty. Its caption contains `"couldn't measure"`.
  - `"--card-max is drawn as a card"`: find the sample by the token name `--card-max`, not by group. It holds a `.card` element and a label containing `--card-max`.
- [ ] **Step 2: Run** `npx vitest run src/style/StylePage.test.ts`. Expected: the four new tests FAIL.
- [ ] **Step 3: Implement** `Sizing.svelte` and the `--card-max` sample. The frames are same-origin, so `iframe.contentDocument` is readable. Measure on `load` and again 2 s later, since the board settles after its first frame and its fetch. Any layout CSS goes in the component's `<style>`, using tokens.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Look:** `npm run dev`, open `localhost:5173/style.html`, and screenshot the panel (`shot.mjs`, `PORT=5173`). The captions' widths must match `fit.mjs`'s numbers for the first puzzle within 1px.
- [ ] **Step 6: Commit:** `feat(style): board-sizing panel and --card-max drawn as a card`

## Task 3: Your hand is never clipped

"Clipped" means your hand's visible row (the 62% above the table's edge) runs past the bottom of the window. Two things stay as they are: your cards hanging off the table's edge, and the opponent's hand cut off at the table's top edge (user, 2026-11-10).

**Files:**
- Modify: `site/src/components/Board.svelte`:
  - the notice's markup (~line 713) and its text;
  - CSS: `.topbar` (~832), `.notice` (~839), `.table`'s `min-height` (~971), `.side`'s `--w` height term (~1003), and `.stack-cards`' `20.25rem` (~1557, whose comment at ~1551–1554 says it includes the top bar).

  Edit only the CSS terms named in the diagnosis.
- Modify: `site/src/components/Reveal.svelte`: its top bar (~line 137) gets the same fixed height, since `.table` uses `--topbar` there too.
- Modify: `site/src/tokens.css` (Sizes group)
- Modify: `site/src/app.css` (`.text-note.one-line`)
- Modify: `site/src/style/StylePage.svelte`:
  - the `.text-note.one-line` sample;
  - `kindOf` gains the `"size"` kind now, so `--topbar` doesn't draw as a broken colour swatch. Task 3b reuses it.
- Modify: `site/src/components/Board.test.ts` ~122–127, which pins the full notice sentence as visible text. It now pins the short text, and the full sentence as `title`.
- Modify: `docs/design-system.md` (Layout rules, "The board has a maximum size": the hand paragraph becomes a current rule)

**Interfaces:**
- Produces: `--topbar: 3.5rem` in `tokens.css`. It is the whole band above the table: `main`'s top padding (8px, App.svelte ~line 88), the top bar, and its bottom margin (4px). Board uses it in place of the literal `3.5rem` in all three places (`.table`, `.side`, and `.stack-cards`' `20.25rem`, which becomes `calc(var(--topbar) + …)`).
  - The top bar's own height is fixed at `calc(var(--topbar) - 12px)`, so the band always equals the token. That's 44px, against today's minimum of 40px, so cards keep their exact size.
  - The `12px` is main's padding plus the bar's margin. Task 4b turns it into `--space-*` terms.

Expected cause, to confirm with Task 1's numbers before any edit: the `3.5rem` term assumes a one-line top bar. At 1348 wide, the notice wraps, so the top bar is taller and the table's bottom (with your hand) ends below the window.

The fix to try first is a top bar of fixed height. The notice is shortened so it fits on one line at the check sizes: `The opponent can't cast spells or activate abilities this turn.` (user, 2026-11-10). Its full sentence goes in `title`: `The opponent can't cast spells or activate abilities this turn. They still block, their triggered abilities still happen, and they make the choices your cards or theirs ask of them.` (The Limited review: players need the blocks and triggers for combat math.)
- All 43 puzzles today are on your own turn. If a puzzle on the opponent's turn is ever published, revisit both the notice and the step name above the phase button ("Their turn · Attackers"). This is noted in the guide's top-bar rule. It's also clamped to one line with `text-overflow: ellipsis`, which keeps the start and cuts the end ("The opponent can't cast spells or acti…"), with the full text on hover (user, 2026-11-10). That clamp is a new piece modifier, `.text-note.one-line`, in `app.css`, with a sample on the style page; it is not a local rule in Board.
- `.topbar` already defaults to nowrap; the growth comes from the notice's own text wrapping. `min-width: 0` on the notice lets it shrink.
- The pill, the title and the controls never shrink (`flex: none`).

This holds the layout still and needs no TS.

- [ ] **Step 1: Write the failing test** in `Board.test.ts`, `"the play top bar never wraps"`: read `Board.svelte`'s source (as `safety.test.ts` reads sources), and assert:
  - the `.topbar` rule sets `height: calc(var(--topbar) - 12px)`;
  - the rendered `.notice` has the classes `text-note one-line`, and `app.css`'s `.text-note.one-line` rule has `white-space: nowrap` and `text-overflow: ellipsis`;
  - Board's styles contain neither `3.5rem` nor `20.25rem`;
  - the rendered `.notice` reads `The opponent can't cast spells or activate abilities this turn.`, and its `title` is the full sentence.
- [ ] **Step 2: Run** `npx vitest run src/components/Board.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `--topbar` with its comment. The Sizes group shows it as a `"size"` sample.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS. Then run `fit.mjs` at all six sizes, at scale 1 and 1.5. Expected: 0 clipped, 0 overflow. Compare card widths with the "before" numbers in the ledger, and report any puzzle whose battlefield card shrank by more than 2px.
- [ ] **Step 5: Commit:** `fix(site): the play top bar keeps one height, so the hand always fits`

**Gate A (controller):**
- `stability.mjs` at 1600×1000 shows 0 failures.
- `baseline.mjs` "after-task3" is compared side by side with Gate 0 at the four sizes.
- Stop for the user's look at HOB-001 at 1348×936 and 1366×768.

## Task 3b: Board sizing tokens

**Files:**
- Modify: `site/src/tokens.css`: a `/* Board sizing */` group (the Sizes group's `--card-max` and `--topbar` move into it).
- Modify: `site/src/components/Board.svelte`: replace the literals with `var()`:
  - `.arena` columns, `18rem` (~line 848);
  - `.compact .table` `--pile` (~860) and `--lane`'s `4.6rem` (~862, mirrored by Reveal's `COUNT_W`);
  - `.stack-cards`' `8.5rem` share of its `20.25rem` (~1557), now `var(--action-box)`;
  - `.table` `--pile` (~975) and its rail floor `9.5rem`;
  - `.main` `--hand` (~996);
  - `.side` `--w`'s `2.5rem` floor (~1003);
  - `.go` height `8.5rem` (~1610).
- Modify: `site/src/components/Reveal.svelte`:
  - CSS: `.stage` columns `18rem` (~206) and the narrow column `14rem` (~300);
  - the module script (~lines 10–17): `SIDE`, `NARROW`, `COUNT_W`, `rail` and `lane` take their numbers from `tokens.css`.
- Create: `site/src/lib/tokens.ts` (the exception). It holds the one parser of `tokens.css`'s lines (`--name: value; /* note */`). `StylePage.svelte`'s own copy of that regex is replaced by an import, so the two can't diverge.
  - Note: Reveal's import puts the text of `tokens.css` (about 10 KB) into the shipped JS bundle. That's accepted; the CSS itself ships anyway.
- Modify: `site/src/style/StylePage.svelte`:
  - `<Sizing />` (Task 2) moves under the Board sizing group's swatches.
  - `kindOf` gives every Board sizing token the `"size"` sample (added in Task 3): a bar of the token's width for a `rem` or `px` value, and the value as text for a `vh` value. `--card-max` keeps its real card (Task 2).
- Modify: `docs/design-system.md`: the tokens table gains the group. The "How to change a thing" table gains a row: board, card, hand or pile size → the Board sizing group → the style page's sizing panel.
- Test: `site/src/lib/tokens.test.ts`, `site/src/test/design.test.ts`, `site/src/components/Reveal.test.ts`

**Interfaces:**
- Produces:
  - Tokens, each with a purpose comment:
    - `--play-max` (added in Task 4), `--card-max`, `--card-min: 2.5rem`;
    - `--hand-min: 3.5rem`, `--hand-fill: 10vh`, `--hand-max: 6.75rem`;
    - `--pile-min: 3.1rem`, `--pile-fill: 9vh`, `--pile-max: 6.5rem`, `--rail-min: 9.5rem`;
    - `--split-pile-min: 2.4rem`, `--split-pile-fill: 6.5vh`, `--split-pile-max: 4.6rem`;
    - `--count-w: 4.6rem` (the split board's pile-count buttons);
    - `--side-col: 18rem`, `--side-col-narrow: 14rem`, `--topbar`, `--action-box: 8.5rem`.

    The clamps are three tokens each, so the TS reads plain numbers. The CSS writes `clamp(var(--pile-min), var(--pile-fill), var(--pile-max))`.
  - `site/src/lib/tokens.ts`: `export function size(name: string): { n: number; unit: "rem" | "vh" | "px" }`. It parses `tokens.css?raw` once and throws on an unknown name or another unit. It also exports `tokenLines(source: string): { name: string; value: string; note: string }[]`, which the style page uses. Reveal builds `SIDE`, `NARROW`, `COUNT_W`, `rail` and `lane` from `size`, and their formulas stay as they are.

Values stay literal where their numbers are proportions of a card inside `fit`'s geometry (`EDGE`, `BAND`, `680 / 488`, the `0.62` hand show). They are shapes, not sizes anyone tunes. The guide says so in one line.

- [ ] **Step 1: Write the failing tests:**
  - `tokens.test.ts`:
    - `"size reads a token's number and unit"`: `size("--pile-min")` equals `{ n: 3.1, unit: "rem" }`.
    - `"size throws on an unknown token"`.
  - `design.test.ts`, `"board sizes come only from the Board sizing group"`: in `Board.svelte` and `Reveal.svelte` styles, none of `18rem`, `14rem`, `9.5rem`, `8.5rem`, `4.6rem`, `2.5rem`, `20.25rem`, `clamp(3.5rem`, `clamp(3.1rem` or `clamp(2.4rem` appears. In Reveal's script, no `18 * REM`, `14 * REM`, `4.6 * REM`, `3.1 * REM` or `2.4 * REM`.
  - `StylePage.test.ts`, `"board sizing tokens show as sizes, not colours"`: no token in the Board sizing group renders a sample with a `background` set.
  - `Reveal.test.ts`, `"the stack decision is unchanged"`: `rail(vh)`, `lane(vh)`, `SIDE` and `NARROW` at vh 720, 900 and 1064, and `stacks` at widths 1000, 1280, 1600 and 2000, equal their values before the change (compute and pin them in the test before editing).
- [ ] **Step 2: Run** `npx vitest run src/lib/tokens.test.ts src/test/design.test.ts src/components/Reveal.test.ts`. Expected: the new tests FAIL. The pinned-values test passes before the edit too; it is there to hold through the edit.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check`. Expected: PASS. Then `fit.mjs` at the four sizes: identical numbers to Task 3's. This task changes no size.
- [ ] **Step 5: Look:** on the dev server, change `--pile-max` in `tokens.css`. The sizing panel's frames must update with no other edit. Revert.
- [ ] **Step 6: Commit:** `refactor(site): every board and card size is a token in one group`

## Task 4: The board's maximum size

**Files:**
- Modify: `site/src/tokens.css` (`--play-max`; re-value `--card-max`)
- Modify: `site/src/App.svelte`: `<main>` gets `class:puzzle={route.page === "puzzle"}`, and the `main` rule (~line 86) gets `main.puzzle { max-width: var(--play-max); }`. Update the comment that says "No max width".
- Modify: `docs/design-system.md`: rewrite "Battlefield cards as big as possible…" and "The board has a maximum size" as one current rule with no dates. It names both tokens and says the panel on the style page shows them.
- Test: `site/src/components/App.test.ts`

**Interfaces:**
- Produces: `--play-max` (Board sizing group, Task 3b), the widest the puzzle page grows (board, rail and log, or the Reveal's boards and side column). Past it, the window's extra width is margin.

Why `main`: `.main` (Board's `bind:clientWidth`) and the Reveal's `.stage` both sit inside `main`, so one max width caps play and the Reveal alike. The joined Reveal board still takes the split boards' box, because that's computed from `.stage`.

- [ ] **Step 1: Write the failing test** `"a puzzle page is capped at --play-max; the list is not"` in `App.test.ts`. Route to `#/p/TST-001` with a stubbed fetch and assert `main` has the class `puzzle`. Route to `#/` and assert it doesn't. Also read `App.svelte`'s source and assert it contains `max-width: var(--play-max)`.
- [ ] **Step 2: Run** `npx vitest run src/components/App.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the starting values `--play-max: 1440px` and `--card-max: 14rem` (unchanged). The 1440px is DESIGN.md's ~1120px play surface plus the 18rem log and gap.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(site): --play-max caps the puzzle page's width`

**Gate B (controller with the user): choosing the values.**
- For `--play-max` at 1280, 1440 and 1600px (and 1440 with `--card-max` at 10rem and 12rem), run `fit.mjs` at 2000×1064 and 1600×1000.
- Screenshot at 2000×1064, choosing real puzzles from Task 1's numbers and the puzzle files. The Limited review asked for these:
  - the sparsest board, where the cap matters most;
  - the most crowded board;
  - a board with mostly tapped lands and creatures;
  - a creature with counters and an Aura or Equipment;
  - a text-only token;
  - a combat state with blockers lined up and arrows.
- For reference, from the Limited review: Arena at 1080p shows battlefield cards about 100–130px wide, and the reviewer expects 10–12rem to read better than 14rem.
- Show the user one sheet per candidate, built with `crop.mjs`, with the battlefield card width for each. Point out the badges (changed P/T, counters, damage), land-pile counts and arrow targets at each candidate's smallest card, so legibility is judged with them.
- The user picks. Commit the chosen values, `fix(site): --play-max and --card-max at the chosen values`.
- Then run `reveal.mjs` at the four sizes on all puzzles, with 0 failures. At 2000 and 1600 wide, the split boards still go side by side (Review Focus 2). If a candidate stacks them at 1600, report it with that candidate's sheet.
- Check the style panel shows the chosen values.

## Amendment 1 (user, 2026-11-10): an explicit board cap, and split boards are that board halved

Reviewed by both plan reviewers (technical and Limited); their fixes are folded in below.

**Why.** Task 4 capped only the page's width. The table's height and the card formula start from `100vh`, so on a tall window the felt keeps growing and cards grow until `--card-max` stops them. At 2000×1064 every battlefield card is height-limited (158–182px, after3b/), so a width cap alone changes nothing there. The roadmap's 5b item is "a maximum board size, which sets the largest card": the cap is a box, a width and a height.

**Design.**
- **The board cap is a box.** `--play-max` is renamed `--board-max-w` (same value and meaning: the widest the puzzle page grows, board, rail and log). A new `--board-max-h` is the tallest the play area below the top bar grows: in play the table; in the Reveal a board's head, captions and table. Both are in the Board sizing group. Elsewhere in this plan, `--play-max` now reads `--board-max-w`.
- **One height in place of `100vh`.** Board defines `--room: min(100vh - var(--topbar), var(--board-max-h))` once, on `.arena` (Board has no single root: `header.topbar` and `.arena` are siblings; `.table`, `.compact .table`, `.main`, `.side` and `.stack-cards` are all inside `.arena`, and the Reveal's `--chrome` is set on an ancestor). These three expressions change, exactly:
  - `.table` min-height (~line 975): `100vh - var(--topbar) - var(--chrome, 0px)` → `var(--room) - var(--chrome, 0px)`;
  - `.side --w` (~1007): `100vh - var(--topbar) - var(--chrome, 0px)` → `var(--room) - var(--chrome, 0px)`;
  - `.stack-cards --w` (~1561): `100vh - var(--chrome, 0px) - var(--topbar)` → `var(--room) - var(--chrome, 0px)`.

  Below the cap the values are identical: the rooms at the four check sizes are 1008, 944, 664 and 844px.
- **The fills follow the same cap.** `--hand-fill`, `--pile-fill` and `--split-pile-fill` are `10vh`, `9vh` and `6.5vh` today. They become unitless percents of the capped window height (`--hand-fill: 10`, `--pile-fill: 9`, `--split-pile-fill: 6.5`), and CSS writes `calc(var(--pile-fill) * (var(--room) + var(--topbar)) / 100)` inside each clamp, so `--room` is the only place `100vh` is read. Percents, not shares (`0.09`), keep the TS arithmetic `(h * n) / 100` bit-identical, so Task 3b's pinned floats hold.
- **Split boards are bounded by the board halved.** Side by side, the Reveal's two split boards sit inside the same box as the play board: each gets half the capped stage's width, less the side column, gaps and lane (`splitWidth`, unchanged), and the capped height (new). They don't fill it: a split board is width-limited (about 560px wide in a 1440px box), so its cards are set by width and extra height stays felt. Both split boards already size their cards from the widest board in the whole puzzle (Board's `whole`, ~line 491), so the two lines' cards always match. Stacked windows (1280×720 and smaller) are unchanged: each stacked board is the play board's size and the page scrolls.
- **Where the board sits on a taller window:** at the top, with the credits below, centred horizontally (main's `margin: 0 auto`). Both reviewers recommend top: the opponent's side, your side and your hand stay together under the top bar. Gate B shows vertically centred only as the alternative.
- **`--card-max` stays** as the largest a single card gets, so a sparse board (HOB-025: one creature) doesn't blow its card up to the box. The guide says to set it near a typical mid-board's card size, so card scale doesn't jump between puzzles.
- **Exception to design-only (extends the Reveal one; user, 2026-11-10):** the Reveal's TS caps its height in one place, the module's `px()`: `const h = Math.min(vh, size("--board-max-h").n + px("--topbar"))`, and percent tokens read as `(h * n) / 100`. `rail`, `lane`, `stacks` and `splitWidth`'s formulas and the instance's `vh` binding (~lines 111–116, 141) don't change. `Board.fit` is untouched. Global Constraints' "Two exceptions" and "Design only" bullets now read "Task 3b and Task 4c (Amendment 1)".

### Task 4c: The board's maximum height

**Files:**
- Modify: `site/src/tokens.css`: rename `--play-max` → `--board-max-w`; add `--board-max-h: 1080px` (starting value, changes nothing at the four check sizes); the three fills become percents (`--hand-fill: 10`, `--pile-fill: 9`, `--split-pile-fill: 6.5`), each comment saying "percent of the board's capped height".
- Modify: `site/src/App.svelte` (`main.puzzle`, ~line 93) and `site/src/components/App.test.ts` (~lines 55, 62): `var(--board-max-w)`.
- Modify: `site/src/components/Board.svelte`: `--room` on `.arena`; the three expressions above; the three fill clamps (~864, ~979, ~1000). The rule's CSS comment uses the guide's exact rule name, `/* Layout rules: "Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum" */` (or the rule's new name if the guide edit renames it; Task 8's test checks they match). Comments that say "window height" (~970–972, ~1556–1559) say "the board's height (capped)".
- Modify: `site/src/components/Reveal.svelte`: module `px()` caps `vh` as above; the comments at ~lines 7 and 12 say "the board's height (capped)". Its styles have no `100vh` (line ~318's `70vh` is the hover preview, not board sizing).
- Modify: `site/src/lib/tokens.ts`: `size()` accepts a unitless number (`unit: "percent"`).
- Modify: `site/src/style/StylePage.svelte`: `kindOf` shows a `percent` token as text (today's `endsWith("vh")` test would draw `9` as a zero-width bar). `site/src/style/Sizing.svelte`: add 2560×1440 to `SIZES`, the only size where the height cap shows.
- Modify: `docs/design-system.md` (~line 96 and the merged rule): the board's maximum is a box, `--board-max-w` by `--board-max-h`, with `--card-max` capping a single card (set near a mid-board's card size); side by side, split boards are bounded by that box halved; on a taller or wider window the board sits at the top, centred.
- Test: `site/src/test/design.test.ts`, `site/src/lib/tokens.test.ts`, `site/src/components/Reveal.test.ts`, `site/src/components/App.test.ts`, `site/src/components/Board.test.ts` (~lines 1990, 1991, 1997 pin the old `100vh - …` expressions; rewrite them to `var(--room) - var(--chrome, 0px)`).

- [ ] **Step 1: Write the failing tests:**
  - `design.test.ts`, `"board heights come from the board cap"`: in Board's and Reveal's styles, `100vh` appears only in `--room`'s definition (the hand row's `clip-path: inset(-100vh …)` is a clip, not a size, and is allowed by name); no `--play-max` remains anywhere in `site/src`.
  - `tokens.test.ts`: `size("--pile-fill")` is `{ n: 9, unit: "percent" }`.
  - `Reveal.test.ts`: Task 3b's pinned stack-decision test passes unchanged; new: `rail`, `lane` and `stacks` at a window 1440 tall equal their values at 1136 tall (1080 + the 56px top bar).
  - `App.test.ts` and `Board.test.ts`: the edits above.
- [ ] **Step 2: Run** the five files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check`: PASS. Then `fit.mjs` at the four sizes: identical to `after3b/` (battlefield, bar and table within 0.5px; hand jitter under 3px). Then `fit.mjs` at 2560×1440: the table is `--board-max-h` tall, 0 clipped, 0 overflow.
- [ ] **Step 5: Commit:** `feat(site): the board's maximum is a box; split boards are bounded by it halved`

**Gate B (replaces Task 4's Gate B list where they differ):**
- **Candidates** are boxes with heights under 1008, so they differ at 2000×1064 too: `--board-max-w` × `--board-max-h` of 1280×900, 1440×960, 1440×1080 and 1600×1080, each with `--card-max` at 10, 12 and 14rem. `fit.mjs` at 2000×1064, 1600×1000 and 2560×1440 for each.
- **Play screenshots** at 2000×1064 and 2560×1440 (the box shows: margin right and below), on these puzzles: sparsest HOB-025, most crowded HOB-003, mostly tapped HOB-011, counters plus an Aura or Equipment HOB-022, blockers with arrows HOB-021. No HOB puzzle has a text-only token. Plus one 3840×2160 shot at scale 1 (the box as an island) and one with the board vertically centred, as the alternative.
- **Reveal screenshots** of the same puzzles split side by side at 2000×1064, 2560×1440 and 1600×1000 (the narrowest window that still splits, so the smallest split cards), with the combat state where the arrows cross into the differing line; plus one joined board at 2560×1440.
- **Split card size:** `reveal.mjs` (a check tool, outside `site/src`) reports each puzzle's smallest split-board battlefield card width; if it doesn't yet, add that to its result JSON. Each candidate's sheet shows the play card width beside the smallest split card. The user sets a floor (suggested about 80px; Arena at 1080p shows 100–130px) and any candidate below it is flagged. If split cards fall under the floor, the user may choose a shorter split height instead of the full box.
- The rest of Task 4's Gate B stands: sheets with `crop.mjs`, badges, land-pile counts and arrow targets pointed out at each candidate's smallest card; the user picks and the values are committed; `reveal.mjs` at the four sizes plus 2560×1440 with 0 failures, side by side still holding at 2000 and 1600 wide; the style panel shows the chosen values.

## Amendment 2 (user, 2026-11-10): the Reveal holds still

**Why.** Gate B's full `reveal.mjs` run failed at every size, identically on `main`. The diagnosis (ledger, `diag-reveal-report.md`) found three causes, all from plan 4b-3's last commits, after its stability gate:
- **(a) side by side, 1px at a split** (from f893943): the joined board's `--box` is Reveal's exact `splitWidth` (e.g. 522.9px); each split board's `--width` comes from `bind:clientWidth`, which rounds (523). Split cards are ~0.1/cols px wider, every box ~0.09px taller, and the side column, stretched to the row, reads 768 → 769.
- **(a) stacked, the side column grows to both boards** (from 291ab1c): intended. 4b-3's Amendment 19 (user, 2026-11-09) stretches the graph to the boards column, both boards when stacked. The check was never updated.
- **(b) a stacked board grows** (from 4a768ad, HOB-007, HOB-040): two stack items with 2-line text (~79px) overflow the ~3.2rem `.stack-cards --w` budgets; `.middle`'s `min-height: 0` doesn't take its content out of the rail's auto-height grid row, so the board grows. The comment above `.middle` promises the opposite.

### Task 4d: The Reveal holds still

**Files:**
- Modify: `site/src/components/Board.svelte`:
  - `.side --w` (~line 1012): `min(var(--width), var(--box, var(--width)))` → `min(var(--width), round(var(--box, var(--width)), 1px))`, so the joined board's box rounds as `clientWidth` rounds a split board's width. Play has no `--box` and its `--width` is whole px: unchanged. A why-comment.
  - `.middle` (~line 1433): add `contain: size;`, so a deep stack overhangs the piles instead of growing the board. The existing comment then holds.
- Modify: `site/scripts/visual/reveal.mjs` (~line 71): the side column's x, y and width never change; its height may change only between two stops whose board count differs on a stacked layout (`stacked` in the snapshot), and then it equals the `.boards` height. Everything else as today.
- Modify: `docs/design-system.md` (~line 109–113, "Layout holds still too"): rewrite as a current rule without the date, naming the exception: stacked, the side column grows with the boards column at a split or merge (the graph runs beside both boards); its position and width never change.
- Test: `site/src/components/Board.test.ts` (source-reading, like its other style tests): `.side`'s `--w` rounds `--box` to 1px; `.middle` has `contain: size`.

- [ ] **Step 1:** the two tests, failing first.
- [ ] **Step 2:** the two CSS lines, the reveal.mjs rule, the guide. `npm run check` passes.
- [ ] **Step 3: Targeted checks (docs/workflow.md: site checks are targeted between gates):** `reveal.mjs` on HOB-013 and HOB-043 at 1600×1000; HOB-007, HOB-040 and HOB-043 at 1280×720 and 1000×900; HOB-013 at 2000×1064 and 2560×1440: 0 failures. `stability.mjs` (play; the `.middle` change touches play's rail) on HOB-007 and HOB-001 at 1600×1000 and 1280×720: 0 failures. `fit.mjs` at 1600×1000 on all puzzles: identical to Gate B's (`gateB/fit-box1600x1080-win1600x1000.json`, battlefield capped at 112).
- [ ] **Step 4: Commit:** `fix(site): the Reveal holds still at a split (the joined box rounds like a split board; a deep stack overhangs)`

The full 43-puzzle runs wait for Gate D.

## Task 4b: Spacing tokens and the spacing guard

**Files:**
- Modify: `site/src/tokens.css`: a `/* Spacing */` group, `--space-1: 4px`, `--space-2: 6px`, `--space-3: 8px`, `--space-4: 12px` and `--space-5: 16px`, each with a purpose comment. 5d sets the real scale; these values match today's common gaps, so nothing moves.
- Modify: `site/src/test/design.test.ts`
- Modify: `site/src/style/StylePage.svelte`: `kindOf` gives `--space-*` a `"size"` sample (Task 3b's bar).
- Modify: `docs/design-system.md`: the tokens table gains Spacing. The "Enforced by tests" table gains the spacing guard, with "5d empties `SPACING_PENDING`".
- Modify: `site/src/components/Board.svelte`, the two padding sums Task 3b left as numbers (its review): `3.9rem` in `.side`'s `--w` (~line 1007: the table's padding, the centre line and both back rows' padding) and `8.25rem` in `.stack-cards`' `--w` (~line 1561: the rail's paddings, gaps, phase button and part of a zone). Write each as the sum of the tokens it stands for, so a padding change can't leave it stale. Any part that can't be written that way goes on the guide's "stays literal" line with its reason. The values must not change: `fit.mjs` at the four sizes matches Task 3b's (`after3b/`).
- Read: `docs/roadmap.md`, 5d's bullet. It already holds the done-check (`SPACING_PENDING` empty), added when this plan was written. If the test's name differs from what the roadmap says, update the roadmap to match.

**Interfaces:**
- Produces:
  - the `--space-*` tokens, which Tasks 6 and 7 use for any new or touched `gap`, `margin` and `padding`, and Task 3's `12px` top-bar term;
  - `SPACING_PENDING` in `design.test.ts`: a map from file path suffix to the number of raw spacing declarations it still holds. A count only goes down; a task that clears some lowers the number, and a file at zero leaves the map.

- [ ] **Step 1: Write the failing tests** in `design.test.ts`:
  - `"raw spacing per file never exceeds SPACING_PENDING"`:
    - Scan the styles of every `.css` and `.svelte` file except `tokens.css`. Skip comments, as the colour scan does.
    - Count declarations of `gap`, `row-gap`, `column-gap`, `margin*` or `padding*` whose value holds a number followed by `px` or `rem`, anywhere in the value, including inside `calc()`.
    - Allowed: `0`, `auto`, `var()` alone, and `em` lengths. `em` in Board and Card scales with the card's font, so it is card geometry, a shape, not spacing.
    - Assert each file's count is at most its `SPACING_PENDING` entry, or 0 for a file not in the map.
  - `"SPACING_PENDING counts are exact"`: each file's entry equals its count, so lowering raw spacing forces lowering the number, and no file is listed with 0.
- [ ] **Step 2: Run** `npx vitest run src/test/design.test.ts` with an empty map. Expected: FAIL, printing every file's count. Paste the counts into `SPACING_PENDING`. Expected: PASS.
- [ ] **Step 3: Implement** the tokens, the style-page samples and the guide rows.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(site): spacing tokens and a guard that 5d must empty`

## Task 5: Mockup of the action cluster

**Files:**
- Create: `docs/mockups/play-actions.html` (static, like the other mockups; it may use `innerHTML`, since it never ships)
- Modify: `docs/mockups/README.md`

What the mockup shows, at 1600×1000 and 1280×720, in six states:
- a main phase with a pass button;
- choosing attackers;
- choosing targets, where the rail has no pass button, so the step name must not look like it sits over a missing button;
- an upkeep trigger asking for targets ("Upkeep" above, the trigger's instruction in the centre);
- mid-run (Continue);
- the end step.

In every state, the opponent's hand count and their untapped lands are readable, beside the notice in the top bar.
- **The phase beside the primary action.** In the rail's `.go` box, just above the phase button: the current step's name (the ladder's lit step, `STEPS[step].bar`), so the button and the step it ends read together. The audit's complaint was the phase shown by the life emblem, far from the button. The step ladder stays by your emblem as the overview.
- **The instruction stays on the centre line (user, 2026-11-10).** The hint pill, and the Choose nothing and Confirm buttons under it, stay where they are. You answer them by clicking cards on the board, so the centre is where your eyes already are.
- The `.go` box keeps one fixed height (today 8.5rem), so nothing moves between states. The mockup shows whether that height is enough with the step line added.
- **One primary action per state.** The phase button is the `.btn-go`. Other actions stay a `.btn`.
- **One Lock in.**
  - Before the end step, the top bar has a secondary `Lock in now` (`.btn quiet`, user, 2026-11-10).
  - At the end step, the only Lock in is the gold centre `.btn-go`, and no other `.btn-go` shows. Today's green top-bar button is gone in that state.
- **Secondary controls grouped.** Undo stays a `.btn`. Reset, Skip and Speed sit in one quiet group to its right, with a divider.

Copy changes (fixed copy, allowed):
- `Lock in my play` stays on the end-step button.
- The early button reads `Lock in now`, with `title="Lock in your play so far. The rest of the turn isn't played."`.

- [ ] **Step 1:** Write the mockup from a real screenshot's geometry (Gate A's HOB-001 shots), with the current tokens' values.
- [ ] **Step 2:** Screenshot it at both sizes (`shot.mjs file:///…`).
- [ ] **Step 3: Commit:** `docs(mockups): play-screen action cluster`

**Gate C (user):** approve the mockup, or change it. Record the rulings in the ledger. Task 6 builds what was approved; if that differs from the description above, the approved mockup wins.

## Task 6: The action cluster

**Gate C rulings (user, 2026-11-10; they override the text below and the mockup where they differ):**
- **No step name in the rail.** The phase stays only on the step ladder by your life emblem ("it's pretty clearly above the hand"); the phase button's own label already says where it goes. So: no `.eyebrow` in `.go`, no dashed empty slot or its copy ("Answer on the board", "Lock in on the board"); `.go` is as today. Drop the test `"the step's name sits with the phase button"` and the Layout rule's "with the current step's name above it".
- **One Lock in** as described: `Lock in now` (`.btn quiet`) in the top bar before the end step; at the end step only the gold centre `Lock in my play`.
- **Secondary controls** as in the mockup: Undo, a divider, then Reset, Skip and Speed. Their weight is fine as drawn.
- **No opponent pills in the top bar.** Counting the opponent's untapped lands is new logic, outside the design-only rule; it waits for a later plan (roadmap To do). The opponent's hand count stays where it is today, under their life emblem. The notice keeps the top bar's room.

**Files:**
- Modify: `site/src/components/Board.svelte`:
  - markup: `.topbar` (~line 711), the `.centre` lock button (~727), and the rail `.go` (~782–800);
  - CSS: `.go` (~1600) and `.lock-centre` (~1614);
  - the script, only to pass `early` to Controls.
- Modify: `site/src/components/Controls.svelte`:
  - add the prop `early: boolean`;
  - the lock button becomes `Lock in now` (`.btn quiet lock`, with the title above), shown only when `early` is true;
  - Reset, Skip and Speed go in a `<div class="btn-group">`.
- Modify: `site/src/app.css` and `tokens.css`. Every new element is a piece with a style-page sample, and none is styled locally:
  - the step's name above the phase button reuses `.eyebrow`, unless the mockup approves a different look; a different look is a new piece;
  - `.btn-group` (new): a row of related secondary buttons, set apart from the buttons before it by a divider. Its gap and divider colour come from tokens.

  The only local CSS Board and Controls keep is placement (where the group sits in the top bar, the step line's place in `.go`). Its spacing uses `--space-*`. Each placement rule carries its Layout-rules comment.
- Modify: `docs/design-system.md`, Layout rules, with these current rules:
  - the primary action sits at the bottom of the rail, with the current step's name above it;
  - the instruction and its answers (Choose nothing, Confirm) stay on the centre line;
  - the end-step Lock in sits on the centre line, and it is the only Lock in at the end step; before the end step, Lock in now sits in the top bar's controls;
  - Undo first, then the secondary group (Reset, Skip, Speed), at the right of the top bar.
- Modify: `site/src/style/StylePage.svelte` (samples: `.btn-group` holding three `.btn`s, and `.eyebrow` above a `.btn-go`, as in the rail)
- Test: `site/src/components/Board.test.ts`, `site/src/components/Controls.test.ts` (new)
- Modify: `site/src/components/App.test.ts` (~lines 60, 70, 80, 212, 226, 241, 259 click `Lock in my play` before the end step; they now click `Lock in now`)
- Modify: the visual tools that wait for or click `Lock in my play`: `site/scripts/visual/baseline.mjs` (~lines 30, 67) and `reveal.mjs` (~47, 56). Wait on the board as `fit.mjs` does. Lock in by the top bar's `.lock` button before the end step, or the centre button at it. Gates D and E use these tools.
- Modify: `docs/design-system.md` (Rules: "One primary action per state" gets its play-screen meaning; the pieces table, if a piece was added)

**Interfaces:**
- Consumes: the approved mockup (Gate C).
- Produces: `Controls` props gain `early: boolean`. Board passes `early={busy || node.kind !== "end"}`, the negation of the condition the centre button already uses (`!busy && node.kind === "end"`, ~line 727). No other new expression.

- [ ] **Step 1: Write the failing tests:**
  - `Controls.test.ts` `"early lock in shows only when asked"`: with `early: true`, one button named `Lock in now`, with the title above, that calls `onlock`; with `early: false`, none.
  - `Board.test.ts` `"one Lock in at the end step"`: on a fixture whose node is `end`, exactly one button whose text contains `Lock in`, it has class `btn-go`, and it is the only `.btn-go` on the page.
  - `Board.test.ts` `"early lock in before the end"`: on a `priority` node, a `Lock in now` button exists and clicking it calls `onlock`.
  - `Board.test.ts` `"the step's name sits with the phase button"`: on an `attackers` node, `.go` holds the current step's `STEPS[step].bar` text and the Attack button, and `.centre` still holds the `.hint-pill` with `Choose attackers`.
- [ ] **Step 2: Run** `npx vitest run src/components/Board.test.ts src/components/Controls.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** to the mockup. Existing tests that select `.hint` or the old lock button are updated to the new place, not deleted. List each one in the report.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(site): the step beside the phase button; one Lock in`

**Gate D (controller):**
- `stability.mjs` at the four sizes and at scale 1.5 shows 0 failures.
- `fit.mjs` at all six sizes and 2560×1440 shows 0 clipped.
- `baseline.mjs` and `reveal.mjs` run end to end with the updated lock-in step.
- Screenshots of the mockup's six states beside the mockup, at 1600×1000 and 1280×720, for the user.
- Hovering a hand card still shows the preview, so the 38% of each hand card below the table's edge can always be read.
- The opponent's hand count stays readable.

## Task 7: Loading frames

**Files:**
- Modify: `site/src/components/Card.svelte`:
  - the `face` snippet (~line 72): in the `image` branch, before the `<img>`, add `<span class="loading" aria-hidden="true">{card.name}</span>`;
  - CSS: the frame and the image share one grid cell in the face (`display: grid`, both `grid-area: 1 / 1`), so DOM order decides the painting: the image comes later and paints over the frame. Don't position `.loading` absolutely: a positioned element paints above an unpositioned `img` whatever the DOM order, and it would cover the art and its artist line for good (a Scryfall rule). The marks (badges) are already positioned and still paint over both;
  - the frame has the text-face's look (`--card-text-edge`, `--card-text-bg`, `--card-text-ink`), with the name at the top, centred, and its spacing from `--space-*`. A creature's frame also shows its P/T at the bottom (`card.power`/`card.toughness`, as the text-only face already does), so a slow connection still leaves the board playable (Limited review);
  - the face's black background stays for card backs only.
  - Accepted, as said in the guide:
    - an image that fails shows the browser's broken-image icon and its `alt` (the name) over the frame, so the name shows twice. The `alt` stays, for screen readers;
    - the copies under a pile's top card (`.copy`, ~line 119) keep the black background and get no frame. Only the top card is read.
- Modify: `site/src/style/StylePage.svelte` (a `loading` card state, using the fixture's fake image URL, which never loads)
- Test: `site/src/components/Card.test.ts`

A loaded image is opaque and covers the name. A card whose image fails shows its name in a frame, which is better than black. No load state in TS.

- [ ] **Step 1: Write the failing tests:**
  - `"an image card shows its name under the image until it loads"`: an image card renders `.loading` with the card's name, and it comes before the `img` in the DOM. Read Card.svelte's source and assert the `.loading` rule has no `position: absolute`, and that the `.loading` and face `img` rules both set `grid-area: 1 / 1`.
  - `"a creature's loading frame shows its P/T"`: a creature with an image has `.loading` text containing `2/2`, using the fixture's power and toughness; a non-creature's frame has no P/T.
  - `"a text-only card has no loading frame"`: a card with no image renders no `.loading`.
  - `"a hidden card has no loading frame"`.
- [ ] **Step 2: Run** `npx vitest run src/components/Card.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check`. Expected: PASS. Check by eye, by hand: in Edge DevTools, network throttling "Slow 4G" on HOB-001. Cards show named frames, then the art, with the artist line visible once loaded.
- [ ] **Step 5: Commit:** `feat(site): loading cards show a named frame, not a black face`

## Task 8: Final gate and the guide

**Files:**
- Modify: `docs/design-system.md`: no dated ruling that 5b touched is left (the board's maximum, battlefield card size, the hand, one primary action). The pieces and tokens tables list `--topbar`, `--board-max-w`, `--board-max-h` and any new piece.
- Modify: `docs/roadmap.md` (row 5: 5b's status)

- Test: `site/src/test/design.test.ts`

- [ ] **Step 1: Write the failing test** `"every Layout rules comment names a rule in the guide"`:
  - read `docs/design-system.md` (a doc, not data, so allowed) and collect the Layout rules' bold rule names;
  - collect every `/* Layout rules: "…" */` in `site/src`;
  - assert each comment's name is in the guide;
  - assert each of 5b's rules (listed in the test by name) has at least one comment.
- [ ] **Step 2:** Rewrite the guide's touched rulings into current rules. Check with `grep -n "user, 2026" docs/design-system.md`: only rulings 5c and 5d own may remain. Then run the new test. Expected: PASS.
- [ ] **Step 3: Run** `npm run check`, then `npm run build` and `node scripts/check-release.mjs`. Expected: all pass, and `dist/` has no style page.
- [ ] **Step 4: Commit:** `docs(design-system): 5b's layout rules as current rules`

**Gate E (user):**
- The user looks at the four sizes on real puzzles.
- `stability.mjs` and `reveal.mjs` on all puzzles at the four sizes and 2560×1440 show 0 failures.
- `fit.mjs` at the six sizes and 2560×1440 shows 0 clipped and no horizontal overflow.

Then the final whole-branch review (engineering and Limited), the joint review, and the PR (docs/workflow.md).
