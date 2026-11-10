# Plan 5a: Design-system foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move every colour and every UI element in the site into one design system (tokens plus pieces). The site must look the same afterwards. Add a dev-only style page and a guide, so a later change of a colour or an element's look is one edit.

**Architecture:** Two files hold the system:
- `site/src/tokens.css` holds every value (colours, fonts, type sizes, radii, piece sizes, the card width ceiling). Shared roles are unprefixed. The board's own colours are a `--board-*` group.
- `site/src/app.css` holds the pieces as global classes. Every UI element is a piece or uses one (user, 2026-11-10): buttons, pills, chips, verdicts, panels, popovers, notes, tables, tooltips, tiles, headings. Game objects (cards, emblems, piles, the stack lane, arrows, the graph) stay components, with every colour and size role taken from tokens.

Components keep their layout CSS but take every colour from tokens and every shared look from a piece. A test refuses raw colours outside `tokens.css`, a list that shrinks to empty as each task converts its files. A second test refuses a `<button>` without a piece class, and the style page's test refuses a piece it doesn't show.

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-11-10-plan-5-ui-design-system-design.md](../specs/2026-11-10-plan-5-ui-design-system-design.md) (sections "Design only" and "5a. Foundation").

## Global Constraints

- **Design only:** no file in `site/src/lib/` changes. No TS that computes a value changes (Board's `fit`, Reveal's `lane` / `splitWidth` / `stacks` / `FLOOR`). A `.svelte` script block may change only to import a piece or pass a class. The pipeline and puzzle files are untouched.
- **No visible change:** before and after screenshots must look the same side by side. Near-duplicate colours may merge: same role, and each RGB channel within 8 of the other. Alpha variants of a token use `color-mix(in srgb, var(--x) N%, transparent)`. Radii within 1px may merge.
- **Composites may be one token:** a gradient or shadow that a piece uses whole (e.g. the gold phase button's fill) may be a single token, such as `--go-fill: linear-gradient(...)`.
- **Names:** shared tokens are named by role, and existing names stay (`--gold`, `--bg`, `--panel`, `--raised`, `--line`, `--ink`, `--muted`, `--ok`, `--diff`, `--miss`, `--atk`, `--tgt`, `--display`). The board's colours (felt, card frames, piles, glows, emblems, arrows) are `--board-*`. Every token in `tokens.css` has a one-line comment saying what it's for.
- **Allowed without a token:** `transparent`, `currentColor`, `inherit`, `none`.
- **Layout geometry stays local.** The `fit`-coupled sizes in Board (`--w`'s terms, `--pile`, `--hand`, `--lane`, `EDGE` and so on) stay where they are. Only the card width ceiling (`14rem` in `--w`) becomes the token `--card-max`, because 5b caps it.
- **CSP `style-src 'self'`:** no inline `style=` in markup (safety.test.ts already enforces this). SVG colours move from presentation attributes (`fill="#…"`) to CSS rules.
- **Tests:** synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`). No test reads `data/`.
- **Line endings:** LF.
- **Run from `site/`:** `npm run check` (svelte-check plus vitest) must pass at every commit.

## Review Focus

1. **A token renamed or misspelled:** `var(--board-flet)` silently falls back to nothing, and a colour disappears. A test must fail on any `var(--x)` with no `--x:` declaration anywhere in `src`. Task 1 adds it.
2. **Hover, focus, disabled and selected states:** they're easy to drop when a rule moves to a piece, and screenshots of resting states don't show them. The style page shows each piece in every state (Task 5), and the gate screenshots include a hovered card and a focused button.
3. **The style page leaking into the release:** `dist/` must never hold it. `check-release.mjs` already rejects unknown top-level entries. Task 5 adds a test that pins this for `style.html`.
4. **A colour merged across roles:** for example, the Different amber reused for a gold glow because the values were close. That would tie together two things 5d changes separately. Merges need the same role, not just a close value. Each conversion task lists its merges in its report.
5. **Reduced motion and the pulsing Lock in:** keyframe colours (`@keyframes pulse`) count as colours too, and must survive the move into tokens with the reduced-motion rule intact.

---

## Gate 0 (controller, before Task 1): the baseline

**Done 2026-11-10**, in the ledger `.superpowers/sdd/2026-11-10-plan-5a-foundation/`.
- `tools/baseline.mjs` (written for this plan) runs against `npm run build && npx vite preview --port 4180`. It saves to `baseline/<size>/<name>.png` at 2000×1064, 1600×1000, 1280×720 and 1000×900:
  - the puzzle list;
  - HOB-001, 003, 009 and 040, each at load, with a hand card hovered, and with the phase button focused;
  - each after Lock in with no plays (so the lines differ), as full-page shots: the joined Reveal and its first split, with the decision and end-state tables;
  - HOB-001 also in combat with an attacker selected (the red Attack button), and at the end step (the gold, pulsing Lock in).
- The stability baseline is `tools/stability.mjs` at 1600×1000 (`PORT=4180`), saved to `baseline-stability-1600x1000.txt`.
- Each screenshot check below runs `node tools/baseline.mjs after-<task>` and compares the result with `baseline/` side by side.

## Task 1: Tokens file and the guard tests

**Files:**
- Create: `site/src/tokens.css`
- Modify: `site/src/app.css` (move `:root` out; convert its own colours: `a`, `.pill`, `.btn`, `.popover`)
- Modify: `site/src/main.ts` (import `./tokens.css` before `./app.css`)
- Create: `site/src/test/design.test.ts`

**Interfaces:**
- Produces:
  - `tokens.css` with:
    - the existing 13 tokens;
    - `--font-ui` (`system-ui, sans-serif`);
    - the type scale, exact values, named by role: `--text-badge` 10.5px, `--text-caption` 11px, `--text-meta` 12px, `--text-control` 13px, `--text-body` 14px, `--text-score` 20px, `--text-title` 24px, `--text-heading` 30px;
    - radii: `--radius-sm` 6px (5–7px merge), `--radius-md` 8px, `--radius-lg` 10px, `--radius-xl` 12px, `--radius-play` 14px, `--radius-pill` 99px;
    - `--card-max: 14rem`.

    Font sizes and radii in `em`, `rem` or `%`, and the one-off px sizes (9.5px, 10px, 12.5px), are tied to card geometry and stay local;
  - `PENDING` in `design.test.ts`: the files not yet converted.

- [ ] **Step 1: Write the failing tests in `design.test.ts`.** Glob the sources as safety.test.ts does, and leave `design.test.ts` itself out of every scan, since its comments hold examples.
  - `"no raw colours outside tokens.css"`:
    - Scan every `.css` and `.svelte` file except `tokens.css`, skipping files in `PENDING`, comments and `<script>` blocks. No TS or script colours exist in `src`.
    - Flag:
      - hex: `/(?<![\w&])#[0-9a-fA-F]{3,8}\b/`. This doesn't match `{#each`, `#/p/`, `&#39;` or `url(#arrowhead)`.
      - `rgb(`, `rgba(`, `hsl(`, `hsla(`
      - colour keywords in declarations only: `/:[^;{}]*\b(white|black|red)\b(?!-)/`. This avoids `white-space`.
    - Assert the list of offending files equals `[]`.
    - `PENDING` starts as `["App.svelte", "Arrows.svelte", "Board.svelte", "Branches.svelte", "Card.svelte", "Comparison.svelte", "Controls.svelte", "Reveal.svelte"]` (path suffixes). `app.css` is not in it.
  - `"PENDING only lists files that still have raw colours"`: each `PENDING` file fails the scan. This stops a converted file from staying exempt.
  - `"every var() names a declared property"`:
    - Collect every `var(--name` in `src`.
    - Collect every declaration: `--name:` in CSS, and `style:--name=` in markup.
    - Assert the set of used names minus the set of declared names equals `[]`.
  - `"tokens.css holds only custom properties in :root"`: no selectors other than `:root`, and every declaration starts with `--`.
- [ ] **Step 2: Run** `npx vitest run src/test/design.test.ts`. Expected: "no raw colours" FAILS on `app.css`. The var() test passes or lists real gaps; fix any gaps it finds.
- [ ] **Step 3: Implement.**
  - Move `:root` into `tokens.css`, grouped with headed comments: Page and panels, Text, Brand and action, Verdicts, Combat states, Board (an empty group for now), Type, Shape, Sizes.
  - Add the new tokens, each with a one-line comment.
  - Convert `app.css`'s own colours: `#e5cf9c` → `--gold-soft`, `#222731` and `#bcc3cf` → pill tokens, `#39404d` → `--line-strong`, `#262c37` and `#2a313d` → `--raised-hover`, and the popover's glass and shadow.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(site): tokens.css and design-system guard tests`

## Task 2: Results, replay and page pieces

**Files:**
- Modify: `site/src/components/Controls.svelte`, `Reveal.svelte`, `Branches.svelte`, `Comparison.svelte`, `ChoicePanel.svelte`, `Credits.svelte`, `site/src/App.svelte`
- Modify: `site/src/app.css` (the pieces, and `.popover button` → `.popover button:not(.btn)`)
- Modify: `site/src/tokens.css` (the tokens these need)
- Modify: `site/src/test/design.test.ts` (shrink `PENDING`)
- Read, don't break: tests that pin CSS text or select classes in these files.
  - `Branches.test.ts` ~194–195 pins `.tip { max-width: 340px` and its `font-size`.
  - `Comparison.test.ts` ~151–152 pins `.why { white-space: pre-line` and `line-clamp: 3`.
  - `.result` is selected about 10 times (Comparison.test.ts, and `Reveal.test.ts:54`), and `.why` about 8 times.
  - `Reveal.test.ts` ~326 and 391 pin geometry, which stays local.
  - These tests stay as they are. The rules below keep them true.

**Interfaces:**
- Consumes: `tokens.css` and `PENDING` (Task 1).
- Produces:
  - the colour tokens for verdicts, You/Expert and tiles, which Task 3b reuses where roles match;
  - pieces in `app.css`. **Every element is in the system (user, 2026-11-10):** each UI element in these files becomes a piece, or uses one. Expected pieces (the inventory in Step 1 settles the final list and names):
    - a panel: the bordered box, as in today's `.comparison`;
    - a chip, with status modifiers;
    - a verdict (today's `.result`);
    - a text note, with variants for today's `.sim`, `.flag`, `.quiet`, `.lede` and `.why`;
    - a data table (today's `.ends`);
    - a tooltip (Branches' `.tip`);
    - a puzzle tile;
    - headings for the page title (24px display), the list heading (30px display) and sections (`h3`);
    - `.btn.ok` (Controls' green Lock in, unchanged in look; 5b picks one primary look);
    - `.btn.small` (the zone list's Close button);
    - `.popover-item` (a button inside a popover);
    - `.btn`, `.pill` and `.popover`, which exist already.

**Rules for moving a look into a piece:**
- **Names must be unused.** Before adding a piece, grep its base class across every `.svelte` file. Some existing names would clash, and a global rule would restyle those elements:
  - Board's log `<li class:heading>` (~line 821);
  - `.note` in Branches (~lines 179, 324) and Board (~line 591);
  - Branches' `<rect class="pill">`;
  - `.none` in Board and Comparison.
  - Prefix piece names where needed (e.g. `.h-page`, `.h-title`, `.h-section`, `.text-note`). The report lists every piece name and the grep that cleared it.
- **The piece class goes beside the old name,** which stays as a hook: `class="result verdict {row.status}"`, `class="why text-note"`. Tests and the gate scripts select the old names.
- **Only the look moves to the piece:** colour, background, border, radius, font, padding and shadow. Behaviour and layout stay local: `white-space`, `line-clamp`, `max-width`, grid placement, margins and widths. The pinned tests above stay true.
- **Modifiers are always compound** (`.chip.same`, never a bare `.same`).
  - Branches has its own `.both`, `.you` and `.expert`.
  - Comparison's bare status rules (`.same {…}`) style `.result` and `.pill.same` today, and lose to the scoped `.col .chip`. A global `.chip` (0,1,0) would lose to a scoped `.same` (0,2,0) and turn the chips green. Narrow those bare rules to their real targets, or make them compound piece modifiers.
- **Cascade:** `main.ts` imports `App.svelte` before `app.css`, so `app.css` comes last and wins ties of equal specificity. A scoped rule (`.x.svelte-h`, 0,2,0) still beats a one-class piece, so delete local rules that duplicate the piece instead of relying on order.
- **Popovers:**
  - The `.popover button` rule (0,1,1) beats `.btn` (0,1,0). That's why Controls' `.confirm .btn` and Board's `.zone-head .btn` override it.
  - Change the rule to `.popover button:not(.btn)` and delete those two overrides.
  - Give the class-less popover buttons the `.popover-item` class: ChoicePanel ~line 9, and Board ~lines 786, 808 and 809 (Task 3a).

- [ ] **Step 1: Inventory.** In the task report, list every distinct element look in these seven files (class, file, what it is) and map each to a piece. Two looks that differ only by colour or size are one piece with a modifier. Then remove the five files with colours from `PENDING`, and run the design tests. Expected: FAIL, listing them.
- [ ] **Step 2: Implement.**
  - Add the pieces to `app.css`, each with a one-line comment saying when to use it. Every value comes from a token.
  - Swap each element to its piece, following the rules above.
  - Convert every remaining colour in the files to a token.
  - Comparison's status classes are `same`, `different`, `only_you`, `only_expert`, `noted`, `ungraded`, plus `both`, `none` and the side classes `you` / `expert`. Each status gets one verdict token, used by its chip, verdict and pill alike.
  - App.svelte's puzzle tiles are green, not the board's grey felt, so they get their own tokens: `--tile-fill-top`, `--tile-fill-bottom`, `--tile-line`.
  - Reveal's `.stage` `14rem` is the graph column, mirrored in TS by `NARROW = 14 * REM`. It is **not** `--card-max`, so leave it as it is.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS, with the pinned tests unchanged.
- [ ] **Step 4: Screenshot check.** The controller re-runs `tools/baseline.mjs` at all four sizes and compares the list, the play, focus and Reveal shots with the baseline side by side. Expected: no visible difference.
- [ ] **Step 5: Commit:** `feat(site): pieces; results, replay and page on tokens`

## Task 3a: The board's UI elements become pieces

**Files:**
- Modify: `site/src/components/Board.svelte` (markup classes ~lines 540–830, and the UI rules in `<style>`)
- Modify: `site/src/app.css` (the board's pieces)
- Modify: `site/src/test/design.test.ts` (add the button test)

**Interfaces:**
- Consumes: the pieces and tokens of Task 2.
- Produces:
  - `.btn-go`, the primary gold action. It carries the fill, ring, ink and display font shared by today's `.go-btn` and `.lock-centre`.
  - `.btn-go.attack`, the red attack variant.
  - `.btn` modifiers for `.sub`, `.close` and the lane's `.count` (e.g. `.btn.quiet`, `.btn.icon`, `.btn.count`).
  - pieces for the phase bar, notices, hint, "What happened" log and confirm dialog, reusing Task 2's pieces where they fit.
  - Size and position stay with each use.

- [ ] **Step 1: Inventory and the failing test.**
  - **Inventory:** list every element look in Board.svelte, split into **UI elements** (each mapped to a piece) and **game objects**: life emblems, piles, the battlefield and its rows, the stack lane, the hand fan, the opponent's card backs. Game objects are left to Task 3b. Put the list in the report, with each piece name cleared by grep (Task 2's naming rule).
  - **Test** `"every button wears a piece or is a listed game object"`:
    - Find each `<button` in `.svelte` markup, with `<script>` and `<style>` removed. Search its `class="…"` only up to the first `{` or `>` after `<button`, which handles `onclick={() => …}` and tags split across lines (Board ~line 690).
    - A button with no `class` attribute fails.
    - Its class list must include `btn`, `btn-go` or `popover-item`, or include the class of a `file:class` entry in `GAME_OBJECTS`, matching by "class list includes": Board's emblem is `class="life tgt"`.
    - `class:x` directives don't count as classes, and need no handling.
    - Seed `GAME_OBJECTS` with only these, each with a reason:
      - `Card.svelte:face` (a card is a button, styled as a card);
      - `Board.svelte:pile` (~line 692, a land pile);
      - `Board.svelte:life` (the emblem as a target).
    - Run it. Expected: FAIL on Board's phase and Lock in buttons, `.sub`, `.close`, `.count`, and the four class-less popover buttons (~lines 786, 808, 809, and ChoicePanel if Task 2 missed it).
- [ ] **Step 2: Implement.**
  - Add the board's pieces to `app.css`, and swap each UI element to its piece, keeping position, layout and behaviour local. Follow Task 2's rules: unused names, piece beside old name, look only.
  - Board's buttons get `.btn-go` beside their old names (`class="go-btn btn-go"`, `class="lock-centre btn-go"`). `Board.test.ts` (~lines 1041, 1310, 1570–1811), `App.test.ts` (~225–227) and the gate scripts select the old names. The pulse and the reduced-motion rule for `.lock-centre` stay local.
  - Delete the `.zone-head .btn` override; the Close button takes `.btn.small`.
  - Colours in the UI rules become tokens. The game objects' colours wait for 3b, so `Board.svelte` stays in `PENDING`.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS.
- [ ] **Step 4: Screenshot check.** The controller re-runs `tools/baseline.mjs` at all four sizes and compares with the baseline. Expected: no visible difference.
- [ ] **Step 5: Commit:** `feat(site): the board's UI elements as pieces`

## Task 3b: The board's game objects on tokens

**Files:**
- Modify: `site/src/components/Board.svelte` (`<style>`: the game-object rules)
- Modify: `site/src/tokens.css` (the `--board-*` group)
- Modify: `site/src/test/design.test.ts` (drop `Board.svelte` from `PENDING`)
- Modify: any test that pins Board CSS text this changes (grep `Board.test.ts` for `?raw` source assertions)

**Interfaces:**
- Consumes: the role tokens (Task 2) and `--card-max` (Task 1).
- Produces: the `--board-*` tokens, which Task 4 uses for Card and Arrows.

- [ ] **Step 1:** Remove `Board.svelte` from `PENDING`. Run the design tests. Expected: FAIL, listing Board.
- [ ] **Step 2: Implement.**
  - Turn every remaining colour into a token. Shared roles reuse shared tokens, and the board's own colours (felt, frames, piles, glows, emblems) become `--board-*`. Merges follow the Global Constraints; list them in the report.
  - Replace the `14rem` in `--w` with `var(--card-max)`. `fit` doesn't mirror it (checked). No other geometry changes.
  - `@keyframes pulse` colours become tokens.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS.
- [ ] **Step 4: Screenshot check.** The controller re-runs `tools/baseline.mjs` at all four sizes, and runs `stability.mjs` at 1600×1000. Expected: no visible difference, and stability unchanged.
- [ ] **Step 5: Commit:** `feat(site): the board's game objects on tokens`

## Task 4: Card and Arrows on tokens

**Files:**
- Modify: `site/src/components/Card.svelte` (`<style>`, lines ~131–314), `Arrows.svelte` (the SVG `fill` and `stroke` attributes at ~lines 45 and 49 become classes styled in `<style>`)
- Modify: `site/src/tokens.css` and `site/src/test/design.test.ts` (`PENDING` becomes `[]`; delete the `PENDING` mechanism and the test that guards it)

**Interfaces:**
- Consumes: `--board-*` (Task 3b).

- [ ] **Step 1:** Empty `PENDING`. Run the design tests. Expected: FAIL on Card and Arrows.
- [ ] **Step 2: Implement.** Convert the colours, reusing `--board-*` and `--atk` / `--tgt` wherever the role matches. The arrow colour `#ff7a52` is the attack arrow: use `--atk` only if that merges within the rule, otherwise use `--board-arrow`.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS. `rg -n "#[0-9a-fA-F]{3,8}\b" site/src --glob "!tokens.css" --glob "!*.ts"` prints nothing outside comments.
- [ ] **Step 4: Screenshot check.** As in Task 3b. Arrows show in the Reveal's split shots (HOB-001, HOB-009).
- [ ] **Step 5: Commit:** `feat(site): cards and arrows on tokens`

## Task 5: The style page

**Files:**
- Create: `site/style.html` (a second Vite page; `vite build` builds only `index.html`, so it never reaches `dist/`)
- Create: `site/src/style/main.ts`, `site/src/style/StylePage.svelte`
- Modify: `site/scripts/check-release.test.mjs` (add a case), and `check-release.mjs` only if that case fails

**Interfaces:**
- Consumes: `tokens.css`, `app.css`, `Card.svelte`, and a TST card from `site/src/test/fixture.ts`.

- [ ] **Step 1: Write failing tests.**
  - `check-release`: `releaseProblems` on a temp dist that contains `style.html` returns a problem naming it.
  - `StylePage` mounts in jsdom, and every token name declared in `tokens.css` appears in its text, so a new token shows up on the page.
  - Every piece selector in `app.css` matches an element on the page, so a new piece or modifier shows up too.
    - Parse only selector text: drop comments and @-rule preludes (the font's `url(...woff2)` would otherwise match).
    - Split selector lists on commas, and strip `:hover`, `:focus-visible`, `:active`, `:disabled` and `:not(...)`.
    - Skip selectors that name no class (`a`, `body`, `*`, `:root`, `html`).
    - Assert `page.querySelector(rest)` isn't null. This covers compound modifiers (`.chip.same`) and descendants (`.popover .btn`).
- [ ] **Step 2: Run them.** Expected: the StylePage test FAILS because the component doesn't exist. The guard test may already pass, since `TOP` rejects unknown entries; keep it as a pin.
- [ ] **Step 3: Implement `StylePage.svelte`.** It has these sections:
  - **Tokens:** read from `tokens.css` via `?raw`, grouped by its headed comments. Each token shows its name, its comment and a swatch, or a sample for sizes and fonts. Swatches use `style:background="var(--name)"` directives, which the CSP test allows.
  - **Pieces:** every piece and modifier in `app.css`, each at rest and disabled where it can be. Focus and hover are live, with a "Tab or hover" note: a copied focus or hover rule would be a second source, and `autofocus` draws an a11y warning in svelte-check.
  - **Card:** one TST card in each of its states: rest, `playable`, `selected`, `tgt`, `dim`, `bad`, `gold`, `chosen` with `count`, and `compact`. The fixture's image URL doesn't load in dev, so the page shows the card's frame and badges. That is enough for a style check.
  - **Board:** a link to `/` (the puzzle list) on the dev server. No puzzle ID in source, because CLAUDE.md keeps set codes out of it.
- [ ] **Step 4: Run** `npm run check`, then `npm run build`. Check that `dist/` has no `style.html` and no StylePage chunk (`rg -l StylePage dist` prints nothing). Then `npm run dev` and open `http://localhost:5173/style.html`.
- [ ] **Step 5: Commit:** `feat(site): dev-only style page`

## Task 6: The guide

**Files:**
- Create: `docs/design-system.md`
- Modify: `docs/workflow.md` (Habits: the "Battlefield cards as big as possible…" bullet and the board-size note move to the guide, leaving a one-line pointer)
- Modify: `site/README.md` (one line: where the design system lives)

- [ ] **Step 1: Write `docs/design-system.md`.** Keep it short enough to read in five minutes. It has these sections:
  1. **How to change a thing:** a colour or size goes in `tokens.css`, a button, pill or popover look in `app.css`, and the result shows at `localhost:5173/style.html`.
  2. **Files:** what each one holds.
  3. **Tokens:** a table by group with name and purpose. **No values in the guide.** Values live only in `tokens.css` and show on the style page, so the guide can't drift.
  4. **Pieces:** a table with class, when to use it, and the states it has.
  5. **Rules.** Behaviour rules as short sentences:
     - every UI element is a piece in the system, or is replaced by one; a new view adds or reuses pieces and never styles its own (user, 2026-11-10); game objects (cards, emblems, piles, lane, arrows, graph) take every colour and size role from tokens
     - one primary action per state
     - You is blue, Expert is gold, and Different is never gold
     - verdict colours always come with a text label
     - red is for errors and attacks only
     - every interactive piece has a visible focus ring
     - The layout rules moved from workflow.md, keeping their dates and reasons: battlefield cards as big as the board allows; the board's maximum size (2026-11-10); no resize because of a play; land rows squeeze first; layout holds still while on screen; the Reveal's split and join and the joined board's box; the graph stays to the right.
  6. **Enforced by tests:** each rule a test checks, with the test's name.
- [ ] **Step 2: Verify.** Every token in `tokens.css` and every piece in `app.css` appears in the guide (a quick `rg` pass). workflow.md keeps no copy of a moved rule.
- [ ] **Step 3: Commit:** `docs: design-system guide; layout rules move from workflow.md`

## Gate 1 (controller and user): no visible change

- Re-run all of Gate 0 and lay each after-shot beside its baseline in one folder per size.
- The controller checks every pair, then the user looks.
- The user also opens the style page.
- Expected: no difference a person can see, and a style page the user finds readable at a glance.

Then the final whole-branch review: one senior-engineer review on Opus, with no Limited review, since no Magic judgment is involved. Then the joint look with the user, and a PR.
