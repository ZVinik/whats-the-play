# Design system

How the site looks, and where to change it. Values (colours, sizes) live only in `site/src/tokens.css` and show on the style page, so this guide names things and never copies a value.

This guide states the rules as they are now, each with a short reason where the reason stops someone undoing it. It keeps no dated rulings: how a rule came about lives in git, the plan and spec docs, and the PRs. Every ruling below is a current rule.

## How to change a thing

| To change | Edit | See it |
|---|---|---|
| a colour, a font, a radius, a text size | its token in `site/src/tokens.css` | the style page |
| how a button, pill, chip, popover or other piece looks | its class in `site/src/app.css` | the style page |
| board, card, hand or pile size | the Board sizing group in `site/src/tokens.css` | the style page's sizing panel |
| a board, card or arrow's look | its component, using tokens only | the board in a puzzle |

The style page is dev-only: `npm run dev` in `site/`, then `localhost:5173/style.html`. It shows every token and every piece in each state, draws `--card-max` as a real card, and has a board-sizing panel under the Board sizing tokens: the first puzzle's play screen in scaled iframes at the five check sizes (the list in `scripts/visual/baseline.mjs`), each captioned with the battlefield and hand card widths measured as `scripts/visual/fit.mjs` does. The panel works only under `npm run dev`: `vite preview` and the deployed site send `frame-ancestors 'none'`, so the frames stay blank there. The build never contains the page.

## Files

| File | Holds |
|---|---|
| `site/src/tokens.css` | Every design value as a custom property in `:root`, grouped under headings, each with a same-line comment saying what it is for. Nothing else. |
| `site/src/app.css` | Page-wide base styles (`color-scheme`, fonts, focus ring) and the pieces: global classes shared by several components, each with a one-line "when to use" comment. |
| `site/src/components/*.svelte` | Layout and the game objects. Colour and size roles come from `var(--token)`. |
| `site/style.html`, `site/src/style/StylePage.svelte`, `site/src/style/Sizing.svelte` | The style page, and its board-sizing panel. |

## Tokens

Each token's purpose is in its comment in `tokens.css`; the style page shows its value. Groups:

| Group | Tokens | For |
|---|---|---|
| Base palette | every `--base-*` token | raw colours named for what they are, never for a job. The only group that may hold a colour; roles below point at them |
| Page and panels | `--bg` `--panel` `--raised` `--raised-hover` `--line` `--line-strong` `--glass` `--shadow` | page, surfaces, borders, popover glass |
| Text | `--ink` `--muted` `--heading` `--link` `--warn-ink` `--disabled-ink` `--quiet-ink` `--quiet-line` `--quiet-hover` | body and secondary text, headings, links, warnings, disabled controls |
| Brand and action | `--display` `--focus` `--pill-bg` `--pill-ink` | heading face, the page focus ring, pills |
| Verdicts | `--ok` `--ok-fill` `--ok-ink` `--diff` `--diff-fill` `--diff-ink` `--neutral-fill` | one set per grading status: edge, badge fill, badge ink |
| Tables, tooltips, captions | `--table-head` `--line-faint` `--tip-bg` `--ink-soft` `--caption` | data tables, the tooltip, chip causes, captions |
| Branch graph | `--you` `--expert` `--cast-band` `--cast-band-on` `--graph-both` `--graph-hover-fill` `--shadow-solid` | You's and Expert's lanes, the cast-spell band, the joined lane, hover pill, hover preview shadow |
| Puzzle tiles | `--tile-hover` | a list tile is a light panel (`--panel`, `--ink`, `--line-strong`); its border turns forest on hover |
| Combat states | `--atk` `--glow` | attackers, a picked card and the chevron; the glow of a playable card or a legal target |
| Primary actions on the board | `--action` `--action-edge` `--action-ring` `--action-glow` `--action-ink` `--attack` `--attack-edge` `--attack-ring` `--attack-ink` `--shade-soft` `--count-ink` `--count-hover` `--count-hover-line` `--hint-bg` `--hint-line` `--hint-ink` `--alert-ink` `--step-off` `--step-done` `--step-now` `--step-now-ink` | the phase, Lock in and Attack buttons, text-only buttons, lane pile buttons, the hint pill, the turn-step diamonds |
| Board: the table and its game objects | `--board-felt` `--board-warmth` `--board-vignette` `--board-drop` `--board-inner-shade` `--board-rim` `--board-text` `--board-focus` `--board-highlight` `--board-raised` `--board-hover` `--board-glass` `--board-quiet-ink` `--board-quiet-line` `--board-note-ink` `--board-disabled-ink` `--board-disabled-fill` `--board-pay` `--board-mana` `--board-diff` `--board-who` `--board-label` `--board-seat-you` `--board-seat-opp` `--board-disc-shine` `--board-disc-rays` `--board-disc-edge` `--board-emblem-dark` `--board-emblem-halo` `--board-well` `--board-tgt-dark` `--board-atk-dark` `--board-badge-rim` `--board-badge-fill` `--board-badge-ink` `--board-chevron` `--board-library-back` `--board-library-edge` `--board-count-ink` `--board-shade` `--board-pile-empty` `--board-name-ink` `--board-stack-back` `--board-stack-ring` `--board-target-arrow` | the table, its text, focus and highlights, buttons and popovers on it, life emblems, piles, the stack, the targeting arrow |
| Cards | `--card-hover-glow` `--card-playable-ring` `--card-bad` `--card-count-bg` `--card-count-ink` `--card-text-bg` `--card-text-edge` `--card-text-ink` `--card-mark-ink` `--card-pt-fill` `--card-hurt-fill` `--card-hit` | card states, count pill, text-only face, badges, the hit flash |
| Type | steps `--type-10` `--type-11` `--type-12` `--type-13` `--type-14` `--type-18` `--type-20` `--type-24` `--type-32` (named by px, in the Type scale group; only roles read them); roles `--font-ui` `--text-badge` `--text-caption` `--text-label` `--text-mark` `--text-meta` `--text-legal` `--text-log` `--text-control` `--text-count` `--text-body` `--text-subhead` `--text-zone` `--text-score` `--text-title` `--text-action` `--text-heading` `--text-banner` | the UI font and the type scale. Font sizes are roles, never raw px or rem; `em` sizes are card geometry (they scale with the card), as is `calc(var(--w) * 0.12)` |
| Shape | `--radius-sm` `--radius-md` `--radius-lg` `--radius-xl` `--radius-pill` | corner radii, small to full |
| Spacing | `--space-0` `--space-1` `--space-2` `--space-3` `--space-4` `--space-5` `--space-6` | gap, margin and padding, in 2, 4, 8, 12, 16, 24 and 32px steps; a raw value goes to its nearest step. A size that sums paddings (Board's `--w` terms) writes them as these tokens, so a padding change can't leave it stale. Some terms stay literal (below) |
| Board sizing | `--card-max` `--card-min` `--hand-min` `--hand-fill` `--hand-max` `--pile-min` `--pile-fill` `--pile-max` `--rail-min` `--split-pile-min` `--split-pile-fill` `--split-pile-max` `--count-w` `--side-col` `--side-col-narrow` `--board-max-w` `--board-max-h` `--topbar` `--action-box` | every board and card size: cards, hand, piles, the rail, the side column, the top bar. A clamp is three tokens (min, fill, max) so Reveal's TS reads plain numbers. Proportions of a card inside Board's `fit` (`EDGE`, `BAND`, `680 / 488`, the `0.62` hand show) stay literal: they are shapes, not sizes |

Spacing terms that stay literal, with their reasons: the 28.4px in `.side`'s `--w` (the centre hint's line plus 0.2px of slack) and the `7rem` in `.stack-cards`' `--w` (the rail's three `--space-2` gaps, the zones' `--space-0` gaps and 11px labels and room for the stack's text, tuned as one). Both are measured heights, not paddings.

Browser floor: Board's `.side --w` uses CSS `round()`, which needs Chrome and Edge 125+, Firefox 118+, Safari 15.4+. `--w` is an unregistered custom property, so an older browser keeps the declaration and Card's `var(--w, 6rem)` substitutes an invalid value: the 6rem fallback is not used, and the card's width and `--h` become invalid. Battlefield cards lose their size.

Add a token by naming it for its role (not its colour), giving it a same-line purpose comment, and putting it under the right heading. The style page test fails until it has a sample there.

## Pieces

Global classes in `app.css`. A modifier goes on the same element (`class="btn small"`).

| Piece | Use it for | Modifiers and states |
|---|---|---|
| `.btn` | any ordinary button: plain text with no box, its soft hover fill the only box it shows; the padding keeps the hit target at least 24px tall | `.small` for a popover header, `.quiet` underlined text with no hover fill, `.alt` an outlined pill for the alternative to the first option (No attack beside Attack, the confirm dialog's Go back), `.count` a lane pile that keeps its own border and fill (`.diff` when its count differs); hover, disabled, focus. A `select.btn` keeps its native arrow |
| `.btn-group` | a row of related secondary buttons, after the buttons they follow (the top bar's Reset, Skip, Speed, and Lock in now after its own divider) | the divider and gap are tokens; its buttons are ordinary `.btn`s |
| `.btn-go` | the one primary action: the phase button, end-of-turn Lock in | `.attack` red variant; hover, disabled |
| `.crumb` | the puzzle's place in a top bar (`HOB-003 · Turn 5, your turn`), after the site title | muted plain text with a divider on its left; no modifiers |
| `.pill` | a small tag | `.outline` beside a heading |
| `.popover`, `.popover-item` | card menus, other actions, the confirm dialog, zone lists | item `.dim`; hover, disabled |
| `.panel` | any bordered box holding content | `.snug` smaller radius |
| `.chip` | one side's play in a grading column | `.none` `.same` `.different` `.only_you` `.only_expert` (one per status; edge colour is the status) |
| `.verdict` | a grading status as a badge | `.same` `.different` `.only_you` `.only_expert` `.noted` `.ungraded` (one per status) |
| `.hint-pill` | what the player is being asked, over the board's midline | |
| `.ladder` | the turn's steps as diamonds | `.done`, `.now` |
| `.eyebrow` | the small caps label naming a side or group | |
| `.text-note` | secondary text | `.warn` `.alert` `.fine` `.caption` `.legal` `.one-line` (one line, ellipsis when narrow: the top bar's notice) |
| `.h-display` | headings in the display face | `.page` `.list` `.board` `.board.soft` (colour only) |
| `.h-section` | headings in the UI face | `.small` `.score` |
| `.data-table` | a table of labelled values | row `.differs` |
| `.tooltip` | the hover box over the graph | |
| `.tile` | a link to a puzzle on the list | hover |

## Rules

Design rules, for anyone changing the site's look.

- Every UI element is a piece in the system, or is replaced by one. A new view adds or reuses pieces and never styles its own. Game objects (cards, emblems, piles, lane, arrows, graph) are drawn rather than styled as controls, but take every colour and size role from tokens.
- One primary action per state. On the play screen that is the phase button (pass, Attack) while there is a move, and Lock in my play at the end step. Lock in now, before the end step, is a quiet `.btn`, never a second primary.
- In the graph, You is slate (`--you`) and solid; Expert is ink (`--expert`) and dashed, so the two differ by more than a colour. Same is green (`--ok*`), and any difference, Different, Only you or Only the expert, is ochre (`--diff*`); the label names which, never the hue alone.
- Burgundy is only the main action. Amber is only mana. Glow blue is only "you can act on this". Slate is You and the page focus ring; ink is the Expert line, headings (`--heading`) and links (`--link`).
- Base tokens (`--base-*`) are named for their colour and roles for their job; components and `app.css` use roles only. A disabled control changes colour (`--disabled-ink`), never opacity. Every contrast pair is in `palette.test.ts`.
- The board has its own roles (`--board-*`, `--card-*`), never page roles, and a page piece that lands on the board (a button, pill, popover, note, focus ring) gets a `.table`-scoped look in `app.css`. The board is flat colour with lighting: a flat forest felt and a vignette, with a wide candle-warm glow (`--board-warmth`, two thirds of the room tall) sitting on the battlefield's midline (`.centre::after`), not the table's middle. The table casts a soft ink shadow (`--board-drop`) and darkens inward by `--board-inner-shade`; popovers, previews and card edges keep the black `--shadow` roles.
- On the board, ivory is highlight and text (`--board-text`, `--board-highlight`); amber (`--board-pay`, `--board-mana`) is mana only, the lands a spell will tap and the mana pool; blue (`--glow`) is only "you can act on this", so the stack's ring is ivory. A card that cannot be chosen is crimson; a picked or attacking one is red-bright.
- A verdict colour always comes with a text label.
- Red means an error or a card that cannot be chosen (`--card-bad`), an attack or damage (`--atk`, `--card-hurt-fill`, `--card-hit`). Crimson (`--card-bad`) leans magenta and is never an attack red; the lighter coral tints (`--attack-ring`, `--board-chevron`) stay in the attacker family. Nothing else is red.
- Every interactive piece has a visible focus ring and works from the keyboard. A state (tapped, selected, targeted, unavailable) has a cue beyond colour, and motion honours `prefers-reduced-motion`. Layouts reflow at 200% zoom without losing a card or control.
- No raw colours, inline styles or HTML sinks in components.

### Layout rules

Each rule is the user's, with its reason; the CSS comments `/* Layout rules: "…" */` name them, and a test keeps the names matching.

**Battlefield cards are as big as the window allows, without surprise resizes, up to a maximum.**
- Cards in play are as large as the window allows, and don't change size on every play. The table, your hand and the piles keep one size whatever is in play. Battlefield cards resize only when they truly must, never because of a small change (an Equipment attaching, a land tapping), on any screen size. "Sudden" means a play changing the cards' size; resizing the window may make them bigger or smaller, and should, to use the room.
- A full land row squeezes (its piles overlap, as in Arena) instead of shrinking the cards. Creatures, Equipment and other permanents are never overlapped, so they and the window set the size, from the widest board anywhere in the puzzle.
- Room the cards don't need is waste: judge a layout change by whether it makes cards bigger without bringing resizes back.
- The board has a maximum size, a box: `--board-max-w` by `--board-max-h`. Past it the cards would get too large, so the puzzle page stops growing at the width (the board, rail and log, or the Reveal's boards and side column) and the play area below the top bar at the height (in play the table; in the Reveal a board's head, captions and table). On a taller or wider window the board sits at the top, centred, and the extra window is margin. Side by side, a Reveal's two split boards are bounded by that box halved. `--card-max` sets the largest a single card gets (set near a mid-board's card size, so a sparse board doesn't blow its card up to the box). The sizing panel on the style page shows both.
- The board's height budget includes the hand and the action controls, so the hand is never clipped (a UI audit at 1348x936 found HOB-001's hand cut off at the board's edge). "Clipped" means your hand's visible row (the 62% above the table's edge) runs past the bottom of the window. Your cards hanging off the table's edge, and the opponent's hand cut off at the table's top edge, stay as they are.
- The caps' values come from screenshots at the usual window sizes, shown to the user.
- Check new board UI at several window sizes (e.g. 2000x1064, 1600x1000, 1280x720, 1000x900), not one.
- Why: in HOB-040 casting Goblin Plate Mail shrank every card and casting Ravening Warg grew them back; later, a board that held still had cards far smaller than the window allowed.

**The play screen's top bar has one fixed height.**
- The band above the table is `--topbar` (3.5rem): main's top padding, the bar (`--topbar` less 12px) and its margin. A 1px `--line` under the bar closes it, drawn inside that height (`box-sizing: border-box`), so no budget changes. The puzzle is a `.crumb` after the site title, not a pill. Every height budget subtracts that token, so the table, and your hand with it, ends inside the window.
- The notice is one line, `The opponent can't cast spells or activate abilities this turn.`, cut with an ellipsis (`.text-note.one-line`) when narrow; the full sentence, with blocks and triggers, is its hover text. All 43 puzzles are on your own turn; if one on the opponent's turn is published, revisit the notice.
- Why: at 1000x900 the notice wrapped, the bar grew to 94px against the 56px budgeted, and all 43 puzzles' hands ran about 50px past the window.

**The Reveal's score sits in its top bar.**
- Shown once, centred: the bar is three columns (`minmax(0, 1fr) auto minmax(0, 1fr)`) and the score is the middle one, on the bar's centre line. The site title and the puzzle's `.crumb` are the left column; Same final position (or the nothing-to-score line) and the controls are the right, right-aligned. The same 1px line sits under the bar, inside its height.
- Its content depends on the line, never on the beat, so it never moves while the Reveal plays.
- The bar keeps its one fixed height and never wraps: the score and the controls never shrink. The columns are pinned (left, centre, right), so the right group stays right-aligned even with no score. When the window is too narrow the crumb and the Same final position pill (or the nothing-to-score line) sit in different halves and each gives way within its own half, with an ellipsis and its full text as a title; the pill can be cut before the crumb, which keeps the score centred.
- Why: the audit found the score under the replay, at y of about 600; a band above the boards fixed that but cost the cards 7% of their width at 1280x720.

**The play screen's actions have fixed places.**
- The primary action sits at the bottom of the rail.
- The instruction and its answers (Choose nothing, Confirm) stay on the centre line.
- The end-step Lock in sits on the centre line, and it is the only Lock in at the end step; before the end step, Lock in now sits in the top bar's controls.
- Undo first, then the secondary group (Reset, Skip, Speed), then a divider and Lock in now, at the right of the top bar: the irreversible early lock sits apart from Skip and Speed.
- The top bar's controls hold still between steps: when Lock in now hides at the end step, its slot stays (invisible, not focusable), so Undo, Reset, Skip and Speed do not move; the slot carries the divider too.

**Cards stay as big as the play screen's.** The play screen's card size is the baseline (the user is happy with its look and card sizing). New views (the Reveal, anything later) keep cards that big where they can, and any view that must shrink them is measured and shown to the user before it lands.

**Layout holds still.**
- A board's size and layout never change while it is on screen, only when the window does, and card size stays as stable as possible.
- The one exception the user chose: the Reveal's board splits into two side by side where the lines differ and merges back where they meet, with the sizes set by the joined-board rule below.
- Two lines are compared side by side (as in the Reveal's mockup). Room no card uses (a rail of piles, empty table) is what goes first to make that fit.
- The hover preview and the note sit in a side column whose position and width never change. Side by side, its height never changes either. Stacked, it grows and shrinks with the boards column at a split or merge, because the graph runs beside both boards.

**The Reveal's joined board takes the split boards' size.**
- The joined "Both of you" board fills exactly the box the two split boards take side by side: their combined width and their height (the user's red outline on HOB-009 at the combat damage stop). So the page doesn't change size when the lines split or merge, and the decision table under the boards stays where it is instead of scrolling in and out of view.
- With the same rows at the same height, the joined board's cards come out the same size as a split board's, with empty space at its sides. The user chose that over a taller joined board or a reflowed one, to keep the table in view.
- In narrow windows, where split boards stack, the joined board is unchanged.

**Decisions read as rows.**
- One row per decision, in turn order: Step | You | Expert | Result. A Same row whose sides read alike is one Both chip across You and Expert.
- Text wraps in its cell, never clamped and never scrolled sideways.
- A row that doesn't count says "Not counted", and a play made in different phases shows its verdict once, on its later row, so the rows that count add up to the score.
- The end-of-turn row is left out when neither side held anything up (the held-up section below says so).
- Why: the audit found five side-scrolling columns hard to scan, and the score's total hard to work out.

**The Reveal's graph stays in that column, right of the boards, at every window size.** The user chose this over a band above the boards, though at about 1000px wide it shrinks the Reveal's cards about a third below play's (lock-in resizes them there). Its "Turn timeline" heading is a board heading's piece and height, so it sits level with "Both of you" and the panel starts level with the boards' tables; its legend sits inside the panel, above the scrolling part. Its phase marks and legend read at the meta size (12px) in the soft ink.

## Enforced by tests

| Rule | Test |
|---|---|
| No raw colours outside `tokens.css`, in styles, in markup `style:` directives or in scripts: hex, functional notations (`rgb`, `hsl`, `oklch`, `color`...) and all CSS named colours in declarations | `design.test.ts`: "no raw colours outside tokens.css", "no raw colours in scripts", "scans a style: expression past an inner template literal" |
| Every `var()` names a declared property, in styles, markup, scripts and TS (a misspelling in a `<script>` fails too) | `design.test.ts`: "every var() names a declared property" |
| `tokens.css` holds only custom properties | `design.test.ts`: "tokens.css holds only custom properties in :root" |
| Page and board text meets 4.5:1 and marks 3:1 on resolved hexes (the board against forest); each role is a base token, not a raw colour; burgundy, ochre and amber keep one meaning; states that must differ do; page pieces on the board have `.table` looks; no component names a base token; disabled controls and the dash for Expert; a light colour scheme | `palette.test.ts`; `Branches.test.ts`: "Expert's lane is dashed and You's solid" |
| Every token says what it is for | `design.test.ts`: "every token in tokens.css says what it is for" |
| Every button wears a piece, or is a listed game object | `design.test.ts`: "every button wears a piece or is a listed game object" |
| Every token and every piece has a sample on the style page | `StylePage.test.ts`: "lists every token declared in tokens.css", "shows an element for every piece selector in app.css" |
| The style page never ships | `check-release.test.mjs`: "refuses the dev-only style page" |
| No raw font sizes (a px or rem length in `font-size`, `font` or a `*-text`/`*-size` custom property) outside `tokens.css`, and only roles read the `--type-*` steps | `design.test.ts`: "no raw font sizes outside tokens.css", "only roles read the type steps", "counts raw font sizes and lets em, var() and calc(var(--w)) pass" |
| No raw gap, margin or padding (a px or rem length, calc() included; `em` is card geometry) outside `tokens.css`; Reveal's script holds no spacing numbers (it reads `px("--space-N")`) | `design.test.ts`: "no raw spacing outside tokens.css", "Reveal's script holds no spacing numbers" |
| Every Layout rules comment in the CSS names a rule in this guide | `design.test.ts`: "every Layout rules comment names a rule in the guide" |
| No inline styles or transitions, no HTML sinks | `safety.test.ts`: "no inline styles or transitions in components", "no HTML sinks in source" |

Only partly tested: "every UI element is a piece" is checked for buttons, not for other elements. Not tested, so a reviewer checks them: one primary action per state, the colour meanings, verdict labels, focus rings, and the placements themselves. The layout rules' CSS comments are tested; the placements are checked by the visual scripts (`site/scripts/visual`: `fit.mjs`, `stability.mjs`, `reveal.mjs`) and screenshots, not unit tests.
