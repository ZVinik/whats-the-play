# Plan 5e: type, spacing and buttons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish plan 5's design system in four parts:
- a real type scale;
- a real spacing scale, with no raw gap, margin or padding left anywhere;
- secondary buttons as plain text;
- a guide with no dated rulings.

**Architecture:** Type and spacing follow 5d's palette pattern: a few raw base steps, and roles that point at them.
- **Type:** base steps `--type-*` hold the only raw font sizes. The existing `--text-*` roles point at them, and new roles cover today's raw sizes in components. A guard forbids px/rem font sizes outside `tokens.css`.
- **Spacing:** `--space-0` … `--space-6` become the designer's scale: 2, 4, 8, 12, 16, 24, 32px. Every raw value snaps to a step by one rule (below). `SPACING_PENDING` is deleted and its test becomes "no raw spacing anywhere".
- **Buttons:** `.btn` itself becomes plain text: no border, no fill, a soft fill on hover, and the focus ring. That one change covers both screens. `.btn-go` (the primary action), `.btn.count` (lane piles) and `.btn.quiet` (Lock in now) keep their looks. No attack moves from `.btn.quiet` to a new outlined `.btn.alt` (call 9).

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. Headless Edge through `site/scripts/visual/`. No new dependencies.

**Spec:** the roadmap's 5e row (docs/roadmap.md, plan 5) and the plan 5 design ([2026-11-10-plan-5-ui-design-system-design.md](../specs/2026-11-10-plan-5-ui-design-system-design.md), "DESIGN.md's type scale, spacing scale and radii"). The designer's targets are in [docs/UI_Plan/DESIGN.md](../../UI_Plan/DESIGN.md), "Typography, spacing and shape". No separate design doc: the user opted out of the design questions (2026-11-11, "dive in, I'm admittedly unsure"), so the choices below are Claude's, listed for the user to overturn.

**Visual reference:** the style page (`localhost:5173/style.html`) before and after, and 5d's Gate B screenshots in `.superpowers/sdd/2026-11-11-plan-5d-palette/gateB/`. The designer's button mockup from 5c's joint review is not in the repo. If the user has it, it goes in `docs/mockups/5e-buttons/` before Task 4.

**Baseline:** main at `2bbde84` (5d merged). Branch `plan-5e-type`.

**Plan reviews (2026-11-11):** technical and Limited specialist, both folded in. "Changes from the reviews" at the end lists what each changed.

## Claude's calls (user opted out, 2026-11-11; each is the user's to overturn)

1. **The look changes, measured.** Values snap to the designer's scales rather than keeping today's odd steps, since a scale that keeps 6, 10 and 14px isn't a system. Card widths may move a few pixels. Gate A measures them against 5d's Gate B and shows the user.
2. **Spacing scale:** `--space-0` 2px, `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 24, `--space-6` 32. This is DESIGN.md's 4–32 plus a 2px step for the board's hairline paddings, which 4px would visibly fatten.
3. **The snap rule:** each raw value (rem at 16px) goes to its nearest step. A tie, or 1px, rounds **down** in `Board.svelte` and `Card.svelte`, where padding eats card width, and **up** everywhere else. If the snap visibly breaks an alignment (text off-centre in a pill, a hanging indent misaligned), the implementer takes the other neighbour and lists it in the report.
4. **Type steps:** 10, 11, 12, 13, 14, 18, 20, 24, 32px, down from about 20 distinct sizes. 9.5→10, 10.5→11, 12.5→13, 17→18, 1.45rem (23.2)→24, 30→32, 2rem→32. 0.68rem (10.9)→11.
5. **Control text stays 13px**, below DESIGN.md's 14–16. 14px would widen the top bar, which must stay one line at 1000×900 (the 5b layout rule). The user can raise it at Gate A, and a bar measurement then decides.
6. **`em` sizes stay** (card text, badges inside a card). They scale with the card, so they are geometry, like `em` spacing today. So does `calc(var(--w) * 0.12)`.
7. **Every `.btn` goes plain**, including the confirm dialog's Go back and Cancel, the popover's Close and the board's Other actions. The roadmap asks for one change to the piece, and a boxed exception would need a second piece. Plain buttons keep a hit target of at least 24px tall (WCAG 2.5.8) through their padding.
8. Line heights and raw radii are out of scope.
9. **No attack is not quiet (user, 2026-11-11: "the no attack button might be too subtle").** It is the other answer to the attack question, as weighty as Attack, not a sub-action. It gets a new modifier, `.btn.alt` ("the other choice beside the primary action"): an outlined pill (`--radius-pill`, a 1px ivory hairline) with full `--board-text` ink at the control size, and a `--board-hover` fill on hover. It stays clearly second to Attack's filled red. Lock in now stays `.btn.quiet`: it is deliberately quiet, an irreversible early lock.

## Global Constraints

- **Design only:** nothing in `site/src/lib/` changes. No element appears, disappears or changes order. Sizes, gaps and button chrome change; nothing else does.
- **Size sums move with their paddings.** Board's `--w` sums (`Board.svelte` ~line 1021, `.side`, and ~line 1593, `.stack-cards`) name the same `--space-*` tokens as the paddings they add up. When a padding's token changes, its term in the sum changes in the same commit. `2px * 4` becomes `var(--space-0) * 4`. 28.4px and `7rem` stay: they are measured heights, not paddings.
- **Numeric copies move too.** TS that copies a spacing value must read it from `tokens.css` (`px()` in Reveal, `size()` in Sizing), never hold a number. The same goes for a CSS length derived from a padding (`.centre`'s `min-height`): write it as `calc(… + var(--space-N) * 2)`.
- **Remap without double-mapping.** Today's tokens shift meaning (old `--space-2` 6px is not new `--space-2` 8px). Map every existing `var(--space-N)` use by its **old value**, through the snap rule, in one pass.
- **Cards:** the play screen's card size is the baseline. Any battlefield or hand card that gets smaller than in 5d's Gate B is measured and shown to the user (layout rule "Cards stay as big as the play screen's").
- The top bars stay one line at 1000×900 with the long crumb, and keep `height: calc(var(--topbar) - 12px)`.
- **Guards stay green:** no raw colours, declared `var()`s, purpose comments on tokens, every token and piece on the style page, buttons on pieces. A new token has a same-line purpose comment under a group heading.
- CSP `style-src 'self'`: no inline `style=`. Tests use synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`).
- LF line endings. From `site/`, `npm run check` passes at every commit.
- **The guide states current rules.** Each task rewrites the rows of `docs/design-system.md` it touches. Task 4 removes the last dated ruling, and a test keeps dates out.
- Screenshots and ledger output go in `.superpowers/sdd/2026-11-11-plan-5e-type/`, never in git.

## Review Focus

1. **A size sum left stale:** a table padding is retokenised but Board's `--w` still names the old token, so cards are sized for padding that isn't there. Expect the hand to sit fully in view at 1280×720; `fit.mjs` catches it (Task 3, and Gate A).
2. **Plain buttons lose their affordance on the board:** Other actions and the popover's Close in ivory on forest read as labels. Expect a hover fill and the focus ring there too. `.table .btn` keeps a board hover and the pieces test covers it (Task 4).
3. **The Speed `<select>` without a box** loses its dropdown cue. Expect the native arrow to stay visible, with the select's text in the quiet ink (Task 4).
4. **Disabled plain buttons** (Back on the first beat, Undo with nothing to undo) are text in `--disabled-ink`. Expect them to stay distinguishable from enabled ones on both page and board. palette.test.ts already pins those pairs; Task 4 checks the plain button still uses them.
5. **Double-mapped spacing tokens:** an old `--space-3` (8px) remapped to new `--space-3` (12px). Expect Task 2's report to list every old→new use, and the reviewer to spot-check five against the old value.

---

### Task 1: The type scale

**Files:**
- Modify: `site/src/tokens.css`, the Type group (~lines 188–200): add base steps, point roles at them, add roles for the raw sizes.
- Modify: the raw font sizes:
  - `site/src/app.css:121` (`.btn-go`, 1.45rem);
  - `components/Board.svelte`: 952, 965 (lane kind and text, 11px), 1482 (`.label`, 10.5px), 1507 (pile count, 11px), 1544 (`.name`, 10px), 1569 (`.zone-head strong`, 17px display), 1622 (12px), 1659 (the banner, 2rem);
  - `components/Branches.svelte:343` (`.note`, 10.5px);
  - `components/Card.svelte`: 270 (text face, 0.68rem), 297 (mark, 9.5px), 303 (`--mark-text: 11px`, a raw size in a custom property, read at 306), 328 (count pill, 13px display). `Card.test.ts:109` pins `11px`; it pins the role instead.
- Test: `site/src/test/design.test.ts` (a new guard), `site/src/style/StylePage.test.ts` (existing guards cover the new tokens).
- Modify: `docs/design-system.md`, the Type row of the Tokens table.

**Interfaces:**
- Produces: `--type-10` `--type-11` `--type-12` `--type-13` `--type-14` `--type-18` `--type-20` `--type-24` `--type-32`. The base steps are named by their px value, like the base colours, and only roles read them. The existing roles keep their names. Board 952/965 (lane kind and text, 11px) take `--text-caption` and 1622 (12px) takes `--text-meta`. Check that the hint's font role is unchanged, since its 28.4px line is measured in Board's `--w`. New roles: `--text-label` (pile and zone labels, graph notes), `--text-mark` (badges over card art), `--text-zone` (the zone heading's display face), `--text-action` (the primary action's display face), `--text-banner` (the board banner), `--text-count` (the card count pill's display face).

- [ ] **Step 1: Write the failing guard** in `design.test.ts`, beside the raw-colour guards: "no raw font sizes outside tokens.css". It scans `font-size:` and the `font:` shorthand in styles (`.svelte` style blocks and `.css`, comments stripped, reusing the file's `styles()` / `comments()` helpers) and fails on any px or rem length. It also scans custom properties whose name ends `-text` or `-size` (`--mark-text`), outside `tokens.css`. `em`, `%`, `inherit`, `var()` and `calc(var(--w) …)` pass. Add a unit case like the spacing one: `font: 700 17px/1.2 var(--display)` counts, `font: 700 2em/1.15 var(--display)` and `font-size: var(--text-meta)` don't. Also add "only roles read the type steps": no `var(--type-` outside `tokens.css`.
- [ ] **Step 2: Run** `npx vitest run src/test/design.test.ts`. Expected: FAIL, listing the 13 raw sizes above and `--mark-text`.
- [ ] **Step 3: Add the base steps and repoint the roles** in `tokens.css`, under a `Type scale` heading before `Type`. Each gets a purpose comment ("the 13px step: controls, the log, the credits"). Roles map by call 4: badge 11, caption 11, meta 12, legal 13, log 13, control 13, body 14, subhead 18, score 20, title 24, heading 32. Then replace each raw size with its role.
- [ ] **Step 4: Run** `npm run check` from `site/`. Expected: PASS, including StylePage's "lists every token".
- [ ] **Step 5: Rewrite the guide's Type row:** the base steps, the roles, and "em sizes are card geometry". Add the guard to "Enforced by tests".
- [ ] **Step 6: Commit** `feat(site): plan 5e type scale (base steps, roles, no raw font sizes)`.

### Task 2: The spacing scale, and every file but Board

**Files:**
- Modify: `site/src/tokens.css`, the Spacing group (~lines 209–215).
- Modify: every existing `var(--space-N)` use, in all files (Board's included; `grep -rn "var(--space-" site/src`), remapped by old value.
- Modify: the raw spacing in `app.css` (17), `App.svelte` (6), `Branches.svelte` (4), `Card.svelte` (5), `Comparison.svelte` (3), `Credits.svelte` (3), `Reveal.svelte` (7), `style/StylePage.svelte` (5). Get the lines from `npx vitest run src/test/design.test.ts` after zeroing a file's count, or from the `SPACING_DECL` regex.
- Modify: `site/src/style/Sizing.svelte:10`, `size("--space-4")`, which mirrors its CSS gap at ~line 69. Old 12px is new `--space-3`. The `var(--space-` grep misses it.
- Modify: the tests that pin token names, remapped by old value too: `Board.test.ts:2027` (the literal `.stack-cards` sum) and `Reveal.test.ts:493` (`not.toMatch(/gap:\s*var\(--space-3\) /)`, which would go trivially true).
- Modify: `site/src/test/design.test.ts`, `SPACING_PENDING` (~line 136): those eight entries go; Board's 36 stays.
- Modify: `docs/design-system.md`, the Spacing row and the "Spacing terms that stay literal" paragraph.

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `--space-0` 2px, `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 24px, `--space-6` 32px. Task 3 snaps Board's raw values to these.

- [ ] **Step 1: Make the guard fail first.** Remove the eight non-Board entries from `SPACING_PENDING`. Run `npx vitest run src/test/design.test.ts`. Expected: FAIL in "raw spacing per file never exceeds SPACING_PENDING", naming the eight files.
- [ ] **Step 2: Set the scale** in `tokens.css`. Rewrite the group's comment as a current rule (no "Plan 5e sets"), with a purpose comment per step.
- [ ] **Step 3: Remap the existing uses by old value** (Global Constraints) and snap the eight files' raw values by call 3. A negative overlap margin is written `calc(-1 * var(--space-N))`. Board's size sums change term for term with their paddings (Review Focus 1).
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Targeted look.** Run `fit.mjs` and `reveal.mjs` on HOB-001, HOB-009 and HOB-003 at 1600×1000 and 1000×900. Expected: 0 clipped, top bars one line. Record card widths against 5d's Gate B in the report, and open the shots.
- [ ] **Step 6: Commit** `feat(site): plan 5e spacing scale (2-32px), page and Reveal spacing tokenised`. The report lists every old→new token use (Review Focus 5).

### Task 3: Board's spacing, and the guard closes

**Files:**
- Modify: `site/src/components/Board.svelte`: its 36 raw gap, margin and padding declarations (styles from ~line 870). Odd ones by line: 1051 `margin-bottom: -8px`, 1377 `0.4rem 0 0`, 1390 `calc(var(--m) + 0.8rem)`, 1434 `padding-right: 1rem`, 1658 `14px 34px 12px` (the banner), 1712/1720 the hanging indent `1.2rem` / `-1.2rem` (both get the same step), and the `--w` sums at ~1021 and ~1593.
- Modify: `site/src/components/Reveal.svelte` script, ~lines 20–26: `GAP = 12`, `PLAY_PAD = 2 * 14`, `SPLIT_PAD = 2 * 6`, and the `+ 16`, `+ 12`, `+ 8` in `rail` and `lane`. Each mirrors a CSS padding or gap. Each becomes `px("--space-N")` of the token its CSS now uses, so the side-by-side vs stacked choice follows the padding.
- Modify: `Board.svelte:1407`, `.centre { min-height: 40.2px }` (28.2 plus twice the 6px padding), becomes `calc(28.2px + var(--space-N) * 2)`. The `--w` comment (~1004, "the scale has no 2px step") and the `.stack-cards` comment and `7rem` (~1590, "three 10px gaps … 10.5px labels") are rewritten for the new gap and label size. The `7rem` stays unless Step 4's fit run says otherwise.
- Don't snap: the attacker step-forward `translate` (`min(var(--w) * 0.3, 1.1rem)`), which is card geometry, not spacing.
- Exception to call 3: `.go`'s `gap: 6px` (~1643) goes **up** to `--space-2` (8px). Attack's ring draws 3.5px out, so 4px would leave under 1px between it and No attack's outline, a misclick on the puzzle's main question. Its `padding-bottom: 6px` follows call 3.
- `.bottom`'s `margin-bottom: -8px` (~1051) must still cancel the table padding it answers after both snap. Write it as `calc(-1 * var(--space-N))` of that same token.
- Modify: `site/src/test/design.test.ts`: delete `SPACING_PENDING`, `pending()` and "SPACING_PENDING counts are exact". "raw spacing per file never exceeds SPACING_PENDING" becomes "no raw spacing outside tokens.css" (`expect(spacingCounts()).toEqual({})`). Keep the unit test of `rawSpacing`.
- Modify: `docs/design-system.md`: the "Enforced by tests" spacing row, and the Spacing row's "5e empties" wording.

**Interfaces:**
- Consumes: Task 2's `--space-0` … `--space-6`.

- [ ] **Step 1: Change the tests first.** The new name and `toEqual({})`, with the map gone. Also add "Reveal's script holds no spacing numbers": the script (before `</script>`) contains none of `= 12`, `2 * 14`, `2 * 6`, `+ 16)`, `+ 12`, `+ 8`, like the existing `18 * REM` guard. Run them. Expected: FAIL with `{ ".../Board.svelte": 36 }` and the Reveal literals.
- [ ] **Step 2: Snap Board's values** by call 3 (ties and 1px round down here). `calc(var(--m) + 0.8rem)` becomes `calc(var(--m) + var(--space-3))`. The hanging indent's pair uses one step for both sides.
- [ ] **Step 3: Run** `npm run check`. Expected: PASS.
- [ ] **Step 4: Targeted look.** Run `fit.mjs` at all seven sizes on HOB-001, HOB-009, HOB-040 and HOB-003, and `stability.mjs` on HOB-040 at 1600×1000. Expected: 0 clipped, 0 stability failures. Card widths go in the report against 5d's Gate B.
- [ ] **Step 5: Commit** `feat(site): plan 5e board spacing tokenised; no raw spacing left`.

### Task 4: Plain-text buttons, and the guide's last dated ruling

**Files:**
- Modify: `site/src/app.css`:
  - `.btn` ~67–83 and `.btn.small` ~84: plain text, no border, no fill;
  - `.btn-group` ~89–112: its quieter-button rules go, since `.btn` is now quiet; the divider and gap stay;
  - `.btn.count` ~157: keeps its own border and radius explicitly, since `.btn` no longer gives one. `.table .btn.count` declares `border: 1px solid var(--board-quiet-line)` and `background: var(--board-raised)`, both of which it used to inherit;
  - `.btn-group select.btn { background: var(--bg) }` (~101) is deleted, or Speed stays boxed;
  - `.btn.small` (~84, 3px 10px) snaps to space tokens in Task 2 and is plain here;
  - `.table .btn` ~173–183: no fill, a board hover.
  - a new `.btn.alt` (call 9), placed **after the `.table .btn` block** so it wins the cascade. The board look and its hover are written `.table .btn.alt` and `.table .btn.alt:hover:not(:disabled)`, since a bare `.btn.alt:hover` ties `.table .btn:hover` and loses. The page look is an ink hairline pill, used by the confirm dialog's Go back. The `.btn.quiet` comment (~142) no longer names No attack.
  - `.btn.quiet` gets no hover fill, so Lock in now never looks like a cheap action.
- Modify: `Board.svelte:793`, No attack: `class="sub btn quiet"` becomes `class="sub btn alt"`. Its disabled state uses `--board-disabled-ink` with the hairline dimmed to `--board-quiet-line`. `.sub` has no rule of its own. The constraint is `.go`: `height: var(--action-box)` (8.5rem). Pass criterion: Attack, No attack and Other actions all fit inside it at 1000×900, with at least 4px of clear space between Attack's outer ring and No attack's outline.
- Modify: `Controls.svelte:51`, the confirm dialog's Go back: `class="btn"` becomes `class="btn alt"`. Going back throws away moves the player has seen play out, so the choice gets a visible first option. Cancel stays plain.
- Uses, unchanged markup: `Controls.svelte:34–52`, `Reveal.svelte:161–165`, `Board.svelte:650, 782`.
- Modify: `site/src/style/StylePage.svelte`: the `.btn` samples show rest, hover, focus and disabled, on page and table (the live hover note at ~line 95 already covers hover and focus).
- Test: `site/src/test/palette.test.ts` and `site/src/test/design.test.ts`.
- Modify: `docs/design-system.md`: the Pieces rows for `.btn` and `.btn-group`, the intro's sentence about dated rulings (~line 5), and "Plan 5 (2026-11-10) is design only…" (~line 97), which goes. 5e is the last design-only plan.

**Interfaces:**
- Consumes: Task 2's spacing steps, for `.btn` padding: `var(--space-1) var(--space-2)`. With 13px text that is at least 24px tall.

- [ ] **Step 1: Write the failing tests.**
  - `design.test.ts`, "the guide keeps no dated rulings": `docs/design-system.md` has no `/\b20\d\d-\d\d-\d\d\b/` and no "plan 5e". It fails today on line 97.
  - `palette.test.ts`, "a plain button has no box": parse `app.css`'s `.btn` rule; expect `border: 0` (or none) and `background: none`. Expect its hover to set a fill role (`--raised-hover`, and `--board-hover` under `.table`). Expect `.btn.count` to declare its own border.
  - `palette.test.ts`, "No attack is an outlined alternative": `.table .btn.alt` declares a border and `--board-text` ink, and Board's No attack button wears `alt`, not `quiet`. `--board-text` and `--board-disabled-ink` on forest are in the pairs. `StylePage.test.ts`'s piece guard then needs an `.alt` sample on the table section.
  - `palette.test.ts`: the plain button's text roles are in the contrast pairs: `--quiet-ink` on `--bg` and on `--panel`, `--disabled-ink` on both, `--board-quiet-ink` on forest. Add any pair that isn't there. Also `.table .btn.count` declares a border and `--board-raised` fill.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Restyle** `.btn` as plain text:
  - `--quiet-ink` text, no border, no background;
  - padding `var(--space-1) var(--space-2)` and `--radius-sm`, so the hover fill (`--raised-hover`) reads as a soft pill;
  - hover text `--quiet-hover`; disabled text `--disabled-ink`, no hover;
  - the focus ring unchanged.

  `select.btn` keeps its native arrow (`appearance` untouched). Under `.table`: board quiet ink, `--board-hover` fill on hover, board disabled ink. Delete the `.btn-group .btn` overrides that are now the default. Rewrite the guide's sentences and the Pieces rows as current rules.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Look.** Screenshot the style page, the play top bar (HOB-001 at 1600×1000 and 1000×900, the confirm popover open) and the Reveal's controls (HOB-009 at 1600×1000), hovering one button each. Expected: the controls read as buttons, hover is visible, and the top bars are one line. Also shoot a puzzle at its declare-attackers stop (HOB-001 if it has one) at 1600×1000 and 1000×900: No attack reads as a button beside Attack, and the action box doesn't grow. Shoot the **nothing-selected** frame too: Attack is disabled until an attacker is picked, so No attack is then the brightest control, and the user judges at Gate A whether that leans the solver toward not attacking.
- [ ] **Step 6: Commit** `feat(site): plan 5e plain-text buttons; the guide states current rules only`.

### Gate A: the user's look and one full layout run

- [ ] Full runs, as 5d's Gate B: `fit.mjs` at 7 sizes and `reveal.mjs` at 5 sizes × 43 puzzles, and `stability.mjs` at four sizes. Expected: 0 failures.
- [ ] A card-width table against `.superpowers/sdd/2026-11-11-plan-5d-palette/gateB/`, per size: min, median, max change for battlefield and hand cards. Any shrink is shown to the user (Global Constraints).
- [ ] **The user's look:** the style page, HOB-001 in play, and HOB-009's Reveal at 1600×1000. Three frames specifically: declare attackers with nothing selected (No attack beside a disabled Attack); the top bar, where Undo must still be found at a glance; and the confirm dialog. Their tuning (control text size, a step value, a button state) goes in as token edits and re-runs only the touched sizes.
- [ ] Then the final review (engineering and Limited, Opus), the joint review, and the PR. The roadmap's "merged" line goes in as the PR's last commit, once the user says it's ready to merge.

## Changes from the reviews

**Technical (Opus, 2026-11-11):**
- Reveal's script copies Board's paddings as numbers (`PLAY_PAD`, `SPLIT_PAD`, `GAP`, the `+ 16 / 12 / 8`). Task 3 reads them from tokens, and a guard keeps numbers out.
- `Sizing.svelte:10` reads `--space-4` numerically (Task 2). `Board.test.ts:2027` and `Reveal.test.ts:493` pin token names (Task 2).
- `.centre`'s `min-height: 40.2px` is derived from its padding, and two comments describe old values (Task 3).
- `--mark-text: 11px` dodged the font guard. The guard now scans `-text` and `-size` custom properties (Task 1).
- `.table .btn.count` loses its fill as well as its border. `select.btn`'s background, the `.btn.alt` cascade order, and `.go` as the real box constraint (Task 4).
- Roles named for Board 952/965/1622 (Task 1).

**Limited specialist (Opus, 2026-11-11):**
- `.go`'s gap goes up to 8px, not down to 4px. At 4px, Attack's ring nearly touches No attack's outline, a misclick risk (Task 3, an exception to call 3).
- The nothing-selected frame, where No attack outshines a disabled Attack, is shown to the user at Gate A. Call 9's weight is kept.
- Go back in the confirm dialog becomes `.btn.alt`, so the dialog has a visible first option (Task 4, an exception to call 7).
- Lock in now gets no hover fill. A confirm for it is logic, so it goes to the roadmap's To do, not 5e.
- Undo's findability is checked at Gate A. The stack row "Triggered ability: … (yours)", nearly invisible under the preview in 5d's mid-combat shot, goes to the roadmap's To do.
