# Plan 5d: the palette Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recolour the site from the user's palette:
- a light ivory page, and a flat forest-green board that keeps its lighting;
- ink text, burgundy only on the main action;
- slate for You and a dashed ink line for Expert;
- results as a neutral comparison.

**Architecture:** `tokens.css` becomes two layers.
- **The base palette:** a `Base palette` group of `--base-*` tokens. It is the only place a raw colour appears.
- **Roles:** every other colour token is a role pointing at a base, through `var(--base-…)` or `color-mix(in srgb, var(--base-…) N%, transparent)`.
- **One meaning per role:** overloaded roles (`--gold`, `--gold-soft`, `--tgt`, `--diff` / `--miss`) split into one role per meaning, and components switch to the split roles.
- **The board's own roles:** anything drawn inside `.table` (and the puzzle list's felt tiles) uses board roles. Board text is ivory by inheritance from `.table`. Every page piece that appears on the board (`.btn`, `.btn.quiet`, `.btn.count`, `.pill`, `.popover`, `.ladder`, `.hint-pill`, `.text-note`) gets a `.table`-scoped look from board roles.
- **The board's background:** it loses its grain and gradient, and the centre glow moves onto the battlefield's midline. Nothing moves.
- **The guard:** a new `palette.test.ts` resolves role chains to hex, checks the spec's values and the contrast floors, and keeps raw colours inside the base group.

**Tech Stack:** Svelte 5.57.2, Vite 8.3.4, TypeScript 6.0.3, Vitest 5.0.5 with jsdom. Headless Edge through `site/scripts/visual/`. No new dependencies.

**Spec:** [docs/superpowers/specs/2026-11-11-plan-5d-palette-design.md](../specs/2026-11-11-plan-5d-palette-design.md), approved 2026-11-11.

**Visual reference:** [docs/mockups/5d-palette/](../../mockups/5d-palette/): `play.png`, `mid-combat.png`, `reveal.png`, and `override.css`, the token override that made them.
- The override's `--shadow` lightening and its single attack red are **not** to be copied (Review Focus 2, reviews 2026-11-11).

**Baseline:** main at `df40f67`. Branch `plan-5d-palette`.

**Plan reviews (2026-11-11):** technical and Limited specialist, both folded in. Section "Changes from the reviews" at the end lists what each one changed.

## Global Constraints

- **Colour only.** No element moves, appears or disappears. Allowed code changes:
  - a component switching to a split token;
  - the Expert lane's dash;
  - collapsing a gradient to a flat fill;
  - replacing a disabled button's opacity with a disabled colour;
  - `.table`-scoped colour rules for page pieces on the board;
  - moving the centre glow's layer.
- **Untouched:**
  - nothing in `site/src/lib/` changes;
  - the sizing CSS and TS stay as they are: `--w`, `fit`, `--chrome`, the Board sizing group, Branches' geometry;
  - z-index values are unchanged.
  - **If a fix seems to need any of these, stop and bring it to the controller.**
- **The user's seven values, exactly:**
  - ivory `#F5F1E7`, ink `#232722`, gray-green `#595F54`;
  - forest `#193B32`, burgundy `#843D4B`, slate `#365A86`, warm gray `#D8D0BF`.
- **Values from the mockups, tunable at the gate:**
  - ivory steps `#EFEADD` `#E7E0D0` `#DDD5C3`;
  - Same green `#3E7A57`, fill `#DCE8DA`, text `#24523A`;
  - ochre `#A8792C`, fill `#EFE3C8`, text `#6B4E17`;
  - glow blue `#6FB6FF`;
  - attack red `#B5452F`, for the Attack button with ivory text.
- **Added by the reviews.** The implementer picks these values to the stated contrast:
  - an attacker red, `--base-red-bright`: attacking creatures' glow, the chevron and the hit flash. It is today's `--atk` `#ff5a3c`, or close to it.
  - an arrow red, `--base-coral`: attack arrows, kept visibly apart from the attacker red as today (`#ff7a52`).
  - a crimson for "can't choose this", `--base-crimson`: clearly not the attack reds. It leans magenta, roughly `#D9467E`.
  - a mana amber, `--base-amber`: the lands a spell will tap (the pay preview) and your mana pool text. Arena's convention, and amber means nothing else here.
  - a light ochre, `--base-ochre-light`: a differing pile count on the board, 4.5:1 on forest.
- **Meanings, one each:**
  - Burgundy is only the main action.
  - Ochre is only a difference.
  - Glow blue is only "you can act on this": a playable card, a legal target.
  - Slate is You and the page focus ring.
  - Ink is the Expert line, headings and links.
  - Amber is only mana.
  - Ivory on the board is highlight and text.
- **Contrast:** text 4.5:1 on its background; meaningful non-text 3:1. Slate, burgundy and ink never carry meaning on the board.
  - **A contrast pair whose role doesn't resolve to an opaque hex fails the test.** Make such a role flat, or test it against its own flat stop.
- **Glows stay as bright as today:** playable, hover, pay preview, target and attacker glows; the pulsing Lock in; the warm centre glow.
- **Guards stay green:**
  - `design.test.ts` "no raw colours outside tokens.css", "every var() names a declared property", "every token in tokens.css says what it is for";
  - `StylePage.test.ts` "lists every token declared in tokens.css".
  - A deleted token is removed from every use. A new token has a same-line purpose comment and sits under a group heading.
- **CSP `style-src 'self'`:** no inline `style=`. Tests use synthetic fixtures only (`site/src/test/fixture.ts`, set `TST`).
- **LF line endings.** From `site/`, `npm run check` passes at every commit.
- **The guide states current rules:** every colour rule in `docs/design-system.md` that a task touches is rewritten as a current rule.
- **Out of scope (plan 5e):** type scale, spacing values, plain-text buttons. `SPACING_PENDING` may only go down.
- Screenshots and ledger output go in `.superpowers/sdd/2026-11-11-plan-5d-palette/`, never in git.

## Review Focus

1. **Page pieces on the board** (technical review, blocker):
   - the "Other actions" `summary.btn` (Board.svelte ~782) and the zone list's Close `.btn small` (~650);
   - every `.popover`: the card menu (~805), zone lists (~647), the others list (~783), `ChoicePanel.svelte` ~7;
   - `.popover-item:hover`, the "Empty" `.text-note` (~653), "No attack" `.btn.quiet` (~794);
   - `.pill` / `.pill.mana` (~599, ~602), `.btn.count` and `.btn.count.diff` (app.css ~157–176);
   - `.ladder` and `.hint-pill`.
   - Task 3 gives each a `.table`-scoped look from board roles, with a test listing the selectors and contrast pairs for each.
2. **Shadows washed out.** `--shadow` and `--shadow-solid` sit behind white badge text (Card.svelte ~295), the pile count (Board ~1490), card and pile faces (Card ~170, Board ~1497) and the table's inset (Board ~997). They stay black at today's strength, as roles over `--base-black`. The mockup's `#0000002a` is wrong.
3. **Stacking.** Arrows (z 40) is a sibling of `.main`. Inside `.main` are `.choice` (z 60), `.lock-centre` (z 61) and the hand's hover (z 5). Isolating `.main` would trap them under the arrows, so `isolation: isolate` goes on `.table`, and a test pins that `.main` is not isolated.
4. **States that collapse into one colour** (Limited review). Each pair below must stay distinct, and a resolver test pins that the two roles differ:
   - a picked card (`.selected`, attacker red) vs one that can't be chosen (`.bad`, crimson);
   - the attack arrow (coral) vs the attacker glow (red-bright);
   - a passed step diamond (`--step-done`) vs one not reached (`--step-off`), by a clear alpha gap;
   - the pay preview (amber) vs hover (ivory).
5. **The glow drifting off the midline** if its layer is sized from the table, not the battlefield. Task 3 pins it to `.centre`, and Gate A checks two widths.

---

### Task 1: The base palette, the resolver and the guard

**Files:**
- Modify: `site/src/tokens.css` (`:root` ~line 4: a new first group)
- Create: `site/src/test/palette.test.ts`
- Modify: `site/src/style/StylePage.svelte` (groups ~lines 11–24, token list ~55–70, styles ~188), `site/src/style/StylePage.test.ts` (~line 31)
- Read: `site/src/lib/tokens.ts` (`tokenLines`, ~line 7), `site/src/test/design.test.ts` (`NAMED`, `KEYWORD`, `NAMED_WORD` ~lines 18–47; `tsSources` ~line 11)

**Interfaces:**
- Produces, in `tokens.css`, a group whose heading line is exactly `/* Base palette */`, alone on its line (`tokenLines` takes any one-line comment as a heading). The note that base tokens are named for their colour goes in a comment of two or more lines above it.
  - The ivory family: `--base-ivory` `--base-ivory-2` `--base-ivory-3` `--base-ivory-4`, `--base-warm-gray`, `--base-gray-green`, `--base-ink`.
  - `--base-forest`, `--base-burgundy`, `--base-slate`.
  - `--base-green` `--base-green-fill` `--base-green-ink`; `--base-ochre` `--base-ochre-fill` `--base-ochre-ink` `--base-ochre-light`.
  - `--base-glow`, `--base-amber`.
  - `--base-red` `--base-red-bright` `--base-coral` `--base-crimson`.
  - `--base-black` `#000`, `--base-white` `#fff`.
  - Values come from the Global Constraints.
- Produces, in `palette.test.ts` (test-only, not exported to `src`):
  - `resolve(name: string): string | null`: follows `var()` chains in `tokens.css` to a hex, or returns null for anything else.
  - `contrast(a: string, b: string): number`: the WCAG ratio of two opaque hexes.
  - `pair(fg: string, bg: string, floor: number)`: fails when either side resolves to null, and fails below the floor.
  - `PALETTE_PENDING: string[]`: the role tokens still holding a raw colour. It may only shrink, and is empty at Task 3's end.
  - **The file never contains a literal `var(--` for an undeclared name.** design.test's "every var() names a declared property" scans `.ts` files. Build test strings from declared names only.

- [ ] **Step 1: Write the failing tests** in `palette.test.ts`:
  - `it("the base palette holds the user's seven values")`: `resolve("--base-ivory") === "#F5F1E7"`, and likewise ink, gray-green, forest, burgundy, slate and warm gray (case-insensitive).
  - `it("raw colours appear only in the Base palette group")`:
    - every `tokens.css` declaration whose value, comments stripped, holds a hex, `rgb(`/`hsl(`, or a named colour is a `--base-*` declaration, or its token is in `PALETTE_PENDING`;
    - named colours are matched with design.test's guard (`(?<![\w-])…\b(?!-)`), so `var(--base-red)` and a comment saying "red chevron" don't count. Reuse its `NAMED` list (export it from design.test.ts, or move it to a shared test helper).
  - `it("PALETTE_PENDING names are exact")`: each listed name is declared and still holds a raw colour.
  - `it("contrast() matches WCAG")`: `contrast("#232722", "#F5F1E7")` is 13.45 to two decimals; `contrast("#000", "#fff")` is 21.
  - `it("pair() fails a role that doesn't resolve")`: a `color-mix` role gives a failure, not a pass.
- In `StylePage.test.ts`, `it("shows the base palette as one row of swatches")`:
  - the "Base palette" group renders inside one element with class `palette-row`;
  - one `.swatch` per `--base-*` token, each next to its `.token-name` (the existing "lists every token" test reads `.token-name`).

- [ ] **Step 2: Run** `npx vitest run src/test/palette.test.ts src/style/StylePage.test.ts` in `site/`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Add the base group as `:root`'s first group.
  - Fill `PALETTE_PENDING` with every role still holding a raw colour (about 110).
  - No role value changes in this task, so the site looks the same.
  - The style page renders the base group as one wrapping flex row.

- [ ] **Step 4: Run** `npm run check` in `site/`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(site): a base palette group, the palette guard and its style-page row`.

---

### Task 2: The page, the Reveal's chrome and the timeline

Every role **not** drawn on the board: page, panels, text, tables, tooltips, pills and buttons off the board, verdicts, the focus ring, links, headings, disabled controls and the branch graph.

**Files:**
- Modify `site/src/tokens.css`:
  - groups Page and panels, Text, Brand and action, Verdicts, Tables, Branch graph (~lines 4–47);
  - the quiet button tokens (~75–77).
- Modify `site/src/app.css`:
  - `color-scheme` ~14, `a` ~34, `:focus-visible` ~43;
  - `.btn:disabled` ~78 and `.btn-group .btn:disabled` ~108;
  - `.chip` ~224–246 (`.chip.none` ~234), `.verdict` ~298–312, `.text-note.warn` ~321;
  - `.h-display.board` / `.soft` ~360–364, `.h-section` ~367, `.tip` ~415.
- Modify `site/src/components/`:
  - `Branches.svelte`: `.you` / `.expert` / `.diff` ~225–228, `.lane` ~259, `.band` ~271, `.head` ~323, the legend ~100 and ~204–220;
  - `Board.svelte`: `.log li.heading` ~1702 (the log is the side panel, on ivory);
  - `Controls.svelte`: `.confirm` ~77.
- Modify the docs and comments that still say 5d sets spacing or rewrites the dated rulings. Point them at 5e:
  - `docs/design-system.md`: ~5, ~46, ~85 ("gold Lock in"), ~159, and its colour rules ~84–90;
  - `site/src/tokens.css` ~162;
  - `site/src/test/design.test.ts` ~154.
- Modify the guide's "Enforced by tests" table (~152): add palette.test's rows.
- Test: `site/src/test/palette.test.ts`, `site/src/components/Branches.test.ts`.

**Interfaces:**
- Consumes: Task 1's base tokens, `resolve`, `contrast`, `pair` and `PALETTE_PENDING`.
- Produces these roles:
  - **Lanes, links and headings:** `--you` (slate), `--expert` (ink), `--focus` (slate), `--link` (ink), `--heading` (ink).
  - **The cast band:** `--cast-band` (warm gray), drawn at full opacity.
  - **Warnings:** `--warn-ink` (ochre-ink), for `.text-note.warn`.
  - **Disabled controls:** `--disabled-ink` (gray-green, lightened toward ivory to just clear 3:1 on `--raised`).
  - **Differences:** `--diff`, `--diff-fill`, `--diff-ink` (ochre), for Different, Only you and Only the expert.
  - **Page quiet buttons:** `--quiet-ink`, `--quiet-line`, `--quiet-hover` (gray-green and ink). These are the page's; Task 3 adds the board's.
- Deleted: `--gold-soft`, `--miss`, `--miss-fill`, `--miss-ink`. `--gold` stays until Task 3; after this task, only board selectors use it.

- [ ] **Step 1: Write the failing tests.**
  - In `palette.test.ts`, `it("page roles resolve to the spec's colours")`:
    - `--bg` → ivory; `--ink` → ink; `--muted` → gray-green; `--line` → warm gray;
    - `--you` → slate; `--expert` → ink; `--diff` → ochre; `--ok` → green.
  - In `palette.test.ts`, `it("page text meets 4.5:1")`, using `pair()`:
    - `--ink`, `--muted`, `--heading`, `--link` and `--caption` on each of `--bg`, `--panel`, `--table-head`;
    - `--pill-ink` on `--pill-bg` and on `--neutral-fill`; `--ok-ink` on `--ok-fill`; `--diff-ink` on `--diff-fill`;
    - `--warn-ink` on `--panel`; `--quiet-ink` on `--bg`.
  - In `palette.test.ts`, `it("page marks meet 3:1")`:
    - `--you`, `--expert` and `--diff` on `--panel`; `--focus` on `--bg`;
    - `--disabled-ink` on `--raised` and on `--bg`.
  - In `palette.test.ts`, `it("the cast band shows")`:
    - `--cast-band` on `--panel` is at least 1.15:1, so the band is visibly there, though it is a background, not a mark;
    - Branches' `.band` has no opacity below 1 at rest.
  - In `palette.test.ts`, `it("burgundy, ochre and amber each keep one meaning")`, checked in `tokens.css`:
    - only `--action*` tokens reference `--base-burgundy`;
    - only `--diff*`, `--warn-ink` and `--board-diff` reference `--base-ochre*`;
    - only `--board-pay` and `--board-mana` reference `--base-amber`;
    - no component or `app.css` names a `--base-*` token directly.
  - In `palette.test.ts`, `it("disabled controls use a colour, not opacity")`: no `opacity` in `app.css`'s `.btn:disabled` or `.btn-group .btn:disabled`.
  - In `palette.test.ts`, `it("the page is a light colour scheme")`: `app.css` declares `color-scheme: light`.
  - In `Branches.test.ts`, `it("Expert's lane is dashed and You's solid")`, read from the component's style source:
    - `.lane.expert` has `stroke-dasharray`, and `.lane` alone has none;
    - the legend's `.expert` marker is drawn dashed.
  - In `palette.test.ts`, `it("a dash means Expert only")`: `.chip.none`'s border is solid. The empty table cell no longer uses a dashed rail.

- [ ] **Step 2: Run** the two test files. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Point every page role at a base, starting from `override.css`'s values. Remove each cleaned role from `PALETTE_PENDING`.
  - Switch each page use to its split role:
    - `a` → `--link`; `:focus-visible` → `--focus`;
    - `.h-display.board`, `.h-display.soft`, `.h-section`, `.log li.heading` and Branches' `.head` → `--heading`;
    - Branches' `.you` → `--you`, `.expert` → `--expert`, `.diff` and `.band` → `--cast-band` (opacity 1; `.band.on` darkens to `--line-strong`);
    - Controls' `.confirm` border → `--line-strong`;
    - `.chip.only_you`, `.chip.only_expert` and their verdicts → `--diff*`;
    - disabled `.btn` → `color: var(--disabled-ink)` in place of opacity.
  - `.lane.expert` gets `stroke-dasharray` (about `6 5`, butt caps), and the legend's Expert marker is dashed to match.
  - Rewrite the guide's colour rules as current rules:
    - You is slate and solid; Expert is ink and dashed;
    - Same is green, and any difference is ochre, with the label naming which;
    - burgundy is only the main action; amber only mana; glow blue only "you can act on this";
    - base tokens are named for their colour, roles for their job;
    - a contrast pair is in palette.test.ts.

- [ ] **Step 4: Run** `npm run check`. Expected: PASS.

- [ ] **Step 5: Screenshot check (controller).**
  - Run `baseline.mjs` for HOB-009 at 1600×1000 and 1280×720 against `reveal.png`.
  - Check the page, the Reveal's chrome, the disabled speed menu and the cast band.
  - The board is still dark at this point: that is Task 3.

- [ ] **Step 6: Commit** `feat(site): page, Reveal and timeline in the new palette`.

---

### Task 3: The board, cards, the puzzle tiles and the main action

**Files:**
- Modify `site/src/tokens.css`: the Board, Cards, action and attack groups, the step and count tokens, the tile tokens, and the shadows (~lines 12, 47, 50–147).
- Modify `site/src/components/Board.svelte`:
  - `.table` ~980–999: its background, `color` and `isolation`;
  - `.centre` / `.centre::before` ~1399–1415;
  - emblem rims ~1188–1200;
  - target and attacker glows ~1217–1220, ~1350, ~1504, ~1512, ~1594;
  - the mana pool text ~1133;
  - `.pill` ~599–602.
- Modify `site/src/components/Card.svelte`:
  - hover ~201;
  - `.playable`, `.tgt`, `.gold`, `.copy.lit`, `.count.glowing` ~205–222;
  - `.bad` ~225, `.selected` ~232;
  - the count badge border ~323.
- Modify `site/src/app.css`:
  - `.btn-go` ~114–135; `.btn.count` ~157–176;
  - `.ladder` ~261–275; `.hint-pill` ~254;
  - `.tile` ~419–433;
  - new `.table`-scoped rules for `.btn`, `.btn.quiet`, `.pill`, `.popover`, `.popover-item:hover` and `.text-note`.
- Modify `docs/design-system.md`: the board and card sentences.
- Test: `site/src/test/palette.test.ts`, `site/src/components/Board.test.ts`.

**Interfaces:**
- Consumes: Task 1's tools; Task 2's `--you`.
- Produces these roles. All board roles are named `--board-*` or `--card-*`.
  - **Board text and highlights (ivory):**
    - `--board-text`: the board's default text;
    - `--board-focus`: the focus ring inside `.table`, since slate is 1.7:1 on forest;
    - `--board-highlight`: emblem rims, a lit copy, the midline and the stack ring.
  - **Board surfaces:** `--board-raised` and `--board-hover` (dark translucent over forest), `--board-glass` (an opaque dark green-black, for popovers on the board).
  - **Board quiet buttons:** `--board-quiet-ink` (ivory at about 70%), `--board-quiet-line`.
  - **Glow and mana:**
    - `--glow` (glow blue): playable and target glows; target arrows keep `--tgt`'s uses;
    - `--board-pay` (amber): `.gold`, the lands a spell will tap, and the hovered pile's ring;
    - `--board-mana` (amber): your mana pool text.
  - **Differences on the board:** `--board-diff` (ochre-light), for `.btn.count.diff`.
  - **Steps:** `--step-off` (ivory at about 20%), `--step-done` (ivory at about 65%), `--step-now` (ivory, flat), `--step-now-ink` (ink).
  - **Actions:**
    - `--action` (burgundy, flat), `--action-ink` (ivory), `--action-ring` (ivory, opaque), `--action-glow` (ivory, translucent);
    - `--attack` (red), `--attack-ink` (ivory).
  - **Reds:**
    - `--atk` (red-bright): attackers, `.selected` and the chevron;
    - `--board-arrow` (coral);
    - `--card-hit` (red-bright);
    - `--card-bad` (crimson).
  - **Cards:** `--card-hover-glow` (ivory, translucent); `--card-pt-fill` (green mixed toward black, so it isn't "Same" green); `--card-hurt-fill` (red).
  - **Life emblems and badge:** `--board-seat-you` (slate); `--board-seat-opp` (a dark gray-green or ink tone, not burgundy-like); `--board-badge-fill` (flat dark); `--board-badge-rim` (warm gray); `--board-badge-ink` (ivory).
  - **Shadows:** `--shadow`, `--shadow-solid` and `--board-shade` stay black at today's strengths, now via `--base-black`.
  - **Puzzle tiles:** `--tile-fill` (forest, flat) replaces `--tile-fill-top` / `-bottom`. `.tile` text is `--board-text`, and its hover border is `--board-highlight`.
- Deleted:
  - `--gold`, `--tgt`;
  - `--action-top`/`-mid`/`-bottom`, `--action-shine`, `--attack-top`/`-mid`/`-bottom`;
  - `--board-grain-light`/`-dark`;
  - `--board-amber`, its uses going to `--board-pay` or `--board-mana`;
  - `--tile-fill-top`/`-bottom`.

- [ ] **Step 1: Write the failing tests.**
  - In `palette.test.ts`, `it("board roles resolve to the spec's colours")`:
    - `--board-felt` → forest; `--board-text` → ivory; `--glow` → glow blue;
    - `--action` → burgundy; `--action-ink` → ivory; `--board-seat-you` → slate.
  - In `palette.test.ts`, `it("states that must look different do")`:
    - `--glow` ≠ `--you`; `--card-bad` ≠ `--atk`; `--board-arrow` ≠ `--atk`; `--board-pay` ≠ `--board-highlight`;
    - `--step-done` and `--step-off` (both `color-mix` over ivory) differ in mix percentage by at least 35 points.
  - In `palette.test.ts`, `it("board text reads at 4.5:1")`:
    - on `--board-felt`: `--board-text`, `--count-ink`, `--board-diff`, `--board-mana`;
    - `--board-badge-ink` on `--board-badge-fill`; `--step-now-ink` on `--step-now`; `--action-ink` on `--action`; `--attack-ink` on `--attack`;
    - `--board-text` on `--board-glass`; `--hint-ink` on `--hint-bg`, which is made opaque if it isn't.
  - In `palette.test.ts`, `it("board marks read at 3:1 on forest")`: `--glow`, `--atk`, `--board-arrow`, `--card-bad`, `--board-pay`, `--board-highlight`, `--action-ring`, `--board-focus`.
  - In `palette.test.ts`, `it("PALETTE_PENDING is empty")`.
  - In `palette.test.ts`, `it("no component names --gold or --tgt")`, across `components/*.svelte` and `app.css`.
  - In `palette.test.ts`, `it("page pieces on the board have board looks")`. `app.css` has a `.table`-scoped rule giving a board role to each of:
    - `.btn`, `.btn.quiet`, `.pill`, `.popover`, `.popover-item:hover`, `.text-note`, `:focus-visible`.
  - In `Board.test.ts` (a source test on Board.svelte's styles), `it("the table is flat, isolated and its text is the board's")`:
    - `.table` declares `color: var(--board-text)` and `isolation: isolate`;
    - its background has no `repeating-linear-gradient` and no `--board-warmth`;
    - one `var(--board-felt)` and the vignette layer remain;
    - `.main` declares no `isolation`.
  - In `Board.test.ts`, `it("the centre glow sits on the battlefield's midline")`:
    - a rule under `.centre` (its background or a pseudo-element) uses `--board-warmth` in a radial gradient at `50% 50%`, with `z-index: -1` and `pointer-events: none`;
    - no rule under `.table` uses `--board-warmth`.

- [ ] **Step 2: Run** them. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **The table** (Board.svelte ~991–997):
    - drop both grain layers and the warmth layer;
    - keep the vignette, lighter (about `#00000030`);
    - `--board-felt` → forest;
    - add `color: var(--board-text)` and `isolation: isolate`;
    - leave the box-shadows as they are (Review Focus 2).
  - **The glow:**
    - an `::after` on `.centre` (its `::before` is the midline), centred at 50% / 50%;
    - about as wide as the battlefield (`var(--width)`, set on `.main`) and roughly two thirds of a side's height, matched by eye to `play.png`;
    - `z-index: -1` and `pointer-events: none`;
    - the midline turns `--board-highlight` at today's 35% mix.
  - **The main action:** `.btn-go` is flat `--action` with an `--action-ring` ring and the `--action-glow` pulse. `.btn-go.attack` is flat `--attack`.
  - **Page pieces on the board:** add `.table`-scoped rules to `app.css` (Review Focus 1):
    - `.btn` and `summary.btn` → `--board-raised` / `--board-hover`, `--board-text`, a translucent ivory border;
    - `.btn.quiet` → `--board-quiet-*`;
    - `.pill` → `--board-raised` and `--board-text` (`.pill.mana` keeps `--board-mana`);
    - `.popover` → `--board-glass`; `.popover-item:hover` → `--board-hover`;
    - `.text-note` → `--board-text` at a muted mix that keeps 4.5:1 on `--board-glass`;
    - `:focus-visible` → `--board-focus`.
    - `.btn.count` and `.ladder` already live only on the board, so they take board roles directly; `.btn.count.diff` → `--board-diff`.
    - `.hint-pill` keeps a dark, opaque fill.
  - **Cards:**
    - `.playable` and `.tgt` → `--glow`;
    - `--card-playable-ring` → glow blue lightened toward white;
    - `.gold` → `--board-pay`;
    - `.copy.lit`, `.count.glowing` and the count badge border → `--board-highlight`;
    - hover → an ivory ring with `--card-hover-glow`;
    - `.selected` stays `--atk`; `.bad` → `--card-bad`.
  - **Glows on the board:**
    - the hovered pile (Board ~1512) → `--board-pay`;
    - the stack ring → `--board-highlight`, so blue only means "you can act on this".
  - **Emblems** keep their rays and shine, recoloured:
    - the rims (~1194, ~1197) → `--board-highlight`;
    - discs from `--board-seat-you` / `--board-seat-opp`;
    - the badge is flat.
  - **Leftover board tokens** (`--board-who`, `--board-label`, `--board-pile-empty`, `--board-name-ink`, `--board-stack-back`, `--card-text-*`, `--card-count-*` …):
    - point each at ivory, ink or black/white at an alpha, by meaning;
    - the gradient-valued tokens (`--board-chevron`, `--board-library-back`, `--board-library-edge`) build their stops from bases;
    - empty `PALETTE_PENDING`.
  - **The puzzle tiles:** `.tile` → flat `--tile-fill`, `--board-text` text, `--board-highlight` on hover.
  - **The guide:**
    - the board has its own roles, never page roles, and a page piece on the board gets a `.table`-scoped look;
    - the glow sits on the midline; the board is flat colour with lighting;
    - the meanings of amber, crimson, coral and red-bright.

- [ ] **Step 4: Run** `npm run check`. Expected: PASS.

- [ ] **Step 5: Screenshot check (controller).** Run `baseline.mjs` for HOB-009 and HOB-001 at 1600×1000 and 1280×720, against `play.png` and `mid-combat.png`, plus the puzzle list. Check:
  - the "Triggered ability" caption, the Reveal's pile buttons, an open popover (a card menu, a zone list, "Other actions") and "No attack";
  - the step ladder: done vs off;
  - a hovered spell with its pay preview;
  - a discard choice: picked vs can't pick;
  - glows on a mono-blue hand (HOB-009) and on a non-blue hand, as bright as today's baseline;
  - the glow on the midline at both sizes;
  - the puzzle list's tiles.

- [ ] **Step 6: Commit** `feat(site): the board in forest green with its own roles, the glow on the midline`.

---

## Gate (after Task 3's review)

- **Gate A, the user's look.** First the style page, then real puzzles (HOB-009, plus one with a big board and one with a stack, chosen by the controller):
  - play at load, mid-combat with glows, a discard choice, and the end step's pulsing Lock in;
  - the Reveal, joined and split;
  - the puzzle list and the 404 page;
  - at 1600×1000 and 1280×720, beside the references.
  - Where the user asks for tuning, change base values only, wherever that's possible.
- **Gate B, layout.** One full run of `fit.mjs`, `reveal.mjs` and `stability.mjs` at their sizes. Card widths must be identical to 5c's final run, with 0 failures.
- Then the final review (engineering and Limited), the joint review, and the PR.

## Changes from the reviews (2026-11-11)

- **Technical:**
  - page pieces on the board get board looks (blocker), and the list is in Review Focus 1;
  - shadows stay black;
  - `isolation` goes on `.table`, not `.main`;
  - `--board-diff` for a differing pile count;
  - the puzzle tiles are covered;
  - a role that doesn't resolve fails its contrast pair, and the badge fill is flat;
  - `--disabled-ink` replaces opacity;
  - the cast band is drawn at full opacity;
  - the guard reuses design.test's named-colour hyphen guard;
  - the base group's heading is alone on its line, and `.token-name` stays;
  - `.selected` stays attacker red, not ivory;
  - the 5d → 5e drift is fixed in the guide, comments and tests table;
  - `palette.test.ts` writes no undeclared `var(--`.
- **Limited:**
  - can't-choose is crimson, apart from attacker red;
  - arrow coral stays apart from the attacker red;
  - `--step-done` is specified and pinned apart from `--step-off`;
  - the pay preview stays a warm mana amber, apart from ivory hover;
  - the stack ring moves off blue, so blue only means "you can act on this";
  - an empty table cell's rail is solid, so a dash only means Expert;
  - P/T green is mixed toward black, apart from Same;
  - Gate A checks a mono-blue and a non-blue hand.

## Gate A tuning (user, 2026-11-11)

After seeing the built site, the user asked for three changes, each chosen from screenshots (references: `.superpowers/brainstorm/` mockups `gate-a-fixes.html`, `glow-options.html`):

1. **The puzzle list's tiles go light** (option A). Dark tiles on ivory with thin gaps made the Hermann-grid illusion (grey dots at the crossings).
   - `.tile` (app.css ~468): fill `--panel`, text `--ink`, a 1px `--line-strong` border, no inset shadow.
   - Hover: the border turns forest, through a page role (e.g. `--tile-hover`).
   - `--tile-fill`, `--tile-line` and `--tile-shade` become page roles or go.
   - Test: the tile's text clears 4.5:1 on its fill, and the fill resolves to an ivory-family base.
2. **A soft shadow round the board.** `.table`'s outer `0 18px 50px` pure black and its 90px inner darkening were tuned for the black page; on ivory they smudge.
   - Outer: `0 1px 2px` plus `0 6px 18px`, ink at about 12–14%, through a role (e.g. `--board-drop`).
   - Inner: `inset 0 0 60px` black at about 30%, through a role.
   - Leave `--shadow` and `--shadow-solid` for popovers, previews and card edges.
3. **The centre glow: warm and wide.** The `.centre::after` glow:
   - is two thirds of the room's height, `calc((var(--room) - var(--chrome, 0px)) * 0.68)`;
   - is `radial-gradient(closest-side, var(--board-warmth), transparent)`;
   - uses `--board-warmth` = a new base `--base-candle` `#D9A55C` at 15%, today's warm light. Amber stays mana-only.
   - Board.test's glow test is updated to pin `closest-side`.

Ruling (controller): this is tuning the user asked for at the gate, colour and shadow only. One implementer and one task review, with no plan reviewers.
