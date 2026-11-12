# Plan 5d: the palette (design)

Approved by the user 2026-11-11. Branch `plan-5d-palette`. Supersedes the 5d section of [the plan 5 design](2026-11-10-plan-5-ui-design-system-design.md) where they differ.

## Intent

Give the site a palette chosen on purpose. None of today's colours were (user, 2026-11-11). A designer's palette is the starting point: a light ivory page, a flat forest-green board, ink text and burgundy for the one action to take next. Every colour role points at a small base palette, so a later palette change is a one-line edit per colour. The point of plan 5a's tokens was to make that possible.

## Goals

- The light page and the forest board below, on every current screen (puzzle list, play, Reveal, 404, style page).
- **A two-layer `tokens.css`.** A base group of about 12 raw colours is the only place a hex value appears. Every other colour token is a role that points at a base colour (`--panel: var(--ivory-2)`). Near-duplicates merge into one role or one base colour.
- **Each role means one thing.** Split today's overloaded tokens (below).
- The style page shows the base palette as one row of swatches.
- The dated colour rulings in `docs/design-system.md` are rewritten as current rules (the plan 5 rule: the guide states current rules only).

## Non-goals

- **Type scale, spacing scale and plain-text buttons.** These move to a new **plan 5e** (user, 2026-11-11). `SPACING_PENDING` is not 5d's done-check.
- **Layout or structure changes.** No element moves, appears or disappears. A small code change for colour's sake is fine (user, 2026-11-11): a component switching to a split token, the timeline's dashed line, removing a gradient.
- **A dark theme or a theme switch.** One palette only.

## Anti-goals (a failure even if every test passes)

- **Glows lost or dimmed.** The playable, hover and selected glows on cards, the pulsing Lock in, and the warm glow at the board's centre all stay, as bright as today (user, 2026-11-11).
- **Burgundy anywhere but the current screen's main button.**
- **A difference from the expert that reads as a wrong answer.** Results are a comparison (user, 2026-11-11).
- **Any text or control that becomes hard to read on its new background.** Version 1 of the mockup had ivory on ivory and dark on dark.

## The palette

### The user's seven

| Base | Hex | Role |
|---|---|---|
| Ivory | `#F5F1E7` | page; replay and results surfaces; text on the board and on the main button |
| Ink | `#232722` | main text, headings, the Expert's line |
| Gray-green | `#595F54` | metadata, secondary text, captions on ivory |
| Forest | `#193B32` | the board (user chose it over a lighter `#2C5A4A`, 2026-11-11) |
| Burgundy | `#843D4B` | the main action on each screen, with ivory text |
| Slate | `#365A86` | the You label and the You line on ivory |
| Warm gray | `#D8D0BF` | dividers and borders on ivory |

### Added in the mockups (values are starting points; the builder may tune them at the gate)

| Base | Mockup value | Role |
|---|---|---|
| Ivory steps | `#EFEADD` `#E7E0D0` `#DDD5C3` | panels, raised controls, hover |
| Green | `#3E7A57` (fill `#DCE8DA`, text `#24523A`) | Same |
| Ochre | `#A8792C` (fill `#EFE3C8`, text `#6B4E17`) | Different, Only you and Only the expert (user chose ochre over grey, 2026-11-11) |
| Glow blue | `#6FB6FF` | playable-card and target glows, target arrows; never You |
| Attack red | `#B5452F` | the Attack button, attackers and attack arrows (today's reds; not the main-action burgundy) |

The board's own whites, shades and translucent overlays (labels, pile outlines, shadows) are role tokens over ivory, ink or black at an alpha, so they don't add base colours.

## Decisions

### Made by the user (2026-11-11)
- 5d covers colour only. Every colour is in bounds, including a light page and a flatter board.
- Glows stay: card glows and the glow at the board's centre.
- The forest board `#193B32`.
- Results are a neutral comparison. Only Same is marked good (green). Different, Only you and Only the expert share one ochre, and the label says which.
- In the timeline, You is a solid slate line and Expert a dashed ink line, both labelled in the legend.
- Approach A, two layers (below).

### Claude's calls from the mockups (check these)
- **Headings, the log's step headings and links are ink.** No gold on the page.
- **The board gets its own role tokens** for everything drawn on it: life badges, the step pill and diamonds, the "x2" badge, the Reveal's pile buttons, the stack captions. They are ivory or dark-translucent on the green, never page tokens, so a page change can't break the board.
- **Board highlights are ivory**: emblem rims, the selected-card glow, the midline. The step pill is ivory with ink text. The life badge rim is warm gray, its number ivory.
- **Flat colour, lit board.** Chrome (buttons, panels, pills, chips) is flat everywhere. The board is one flat forest colour: the felt's gradient, the diagonal grain and the radial tile fill go. Its lighting stays: the warm centre glow and a soft vignette, lighter than today's. The lighting gives the glows on cards a scene to sit in (user and Claude, 2026-11-11).
- **The centre glow sits on the play area, not the whole table** (user, 2026-11-11). Today it is a layer of `.table`'s background at 46% / 50%, so it includes the rail or the Reveal's lane: it lands right of and below the battlefield's centre, and drifts as the rail's width changes with the window. It moves to the battlefield (`Board.svelte`'s `.main`), centred on the midline between the two sides (`.centre`), so it stays put at every window size, on play boards and Reveal boards alike. A decoration only: nothing moves.
- **The main button is flat burgundy** with an ivory ring and an ivory pulsing glow (on the green, burgundy alone is only 1.6:1).
- **Your life disc is slate.** The opponent's moves to a dark tone that doesn't read as burgundy (the builder picks it; mockup `#5E3540` is too close).
- **The focus ring is slate.** It must be visible on both ivory and green; if slate fails on green, the board's focus ring is ivory.
- **The timeline's "spell cast" band is warm gray**, so ochre only ever means a difference. (Ivory, as first proposed in chat, would vanish on the timeline's ivory panel.)
- **Error states keep a red** from the attack-red family: a card that can't be chosen and the hit flash. They mean "not allowed" or "damage", never a result.
- `color-scheme` in `app.css` goes from `dark` to `light`, so native controls and scrollbars match.

### Changed by the plan reviews (2026-11-11, Limited specialist; details in the plan)
- The lands a spell will tap (the pay preview) and your mana pool stay a **warm mana amber**, as on Arena. Amber means only mana. Hover and a lit copy stay ivory.
- **Four reds, each with one job:** the Attack button red, a brighter attacker red (attackers, a picked card, the chevron, the hit flash), a coral for attack arrows, and a crimson for "can't choose this".
- **Glow blue only means "you can act on this".** The stack's ring moves to ivory.
- A passed turn step stays clearly brighter than one not reached yet.
- An empty decision cell has a solid rail, so a dash only ever means Expert.
- The P/T badge's green is darker than Same's.

## Approaches

- **A. Two layers: base palette plus role tokens (chosen, user 2026-11-11).** A base group of raw colours; every other token a role pointing at one. Overloaded tokens split. A guard test keeps hex values inside the base group. Cost: it touches every colour token, and a few components switch to split tokens. It meets the roadmap's "small base palette" goal, and a palette change becomes one edit.
- B. New values in place on the ~134 tokens, splitting only the overloaded ones. Cheaper, but the duplicates stay and a later change is still 134 edits.
- C. The new palette plus the old one as a dark theme. Ruled out: twice the colours to keep working, and nobody asked for it.

## Tokens that split

Found while making the mockups. The builder checks for others.

| Today | Means now | Splits into |
|---|---|---|
| `--gold` | brand accent, focus ring, the Expert's line, a selected card's glow, emblem rims, the midline, board headings | Expert (ink), focus (slate), board highlight (ivory), heading (ink) |
| `--gold-soft` | links, log step headings, section headings | ink roles |
| `--tgt` | the You line, playable glows, targets | You (slate), glow and target (glow blue) |
| `--diff` | the Different result, warning text, the spell-cast band and legend, a differing pile count | the difference ochre, the spell-cast band (warm gray), and warning text as its own role |
| `--raised`, `--ink`, `--muted` used on the board | page roles reused on the green | board roles |

## Constraints

- **Contrast.** Text meets WCAG AA (4.5:1) on its background; non-text controls and borders that carry meaning 3:1. The mockup values measured: ink on ivory 13.4, gray-green on ivory 5.8, slate on ivory 6.3, ivory on burgundy 6.8, ivory on forest 10.9. Gray-green on warm gray is 4.29, so it can't be text on a warm-gray fill. Slate, burgundy and ink are 1.2–1.7 on forest, so none of them may carry meaning on the board.
- **Colour is never the only signal.** Results keep their labels, and You and Expert are told apart by line style as well as colour.
- **Scryfall's rules.** Nothing covers a card's artist or copyright line (unchanged by a colour pass, but glows and badges must stay where they are).
- **The guards stay green.** No raw colour outside `tokens.css`, every token commented and shown on the style page. The "no raw colour" guard tightens to: no hex outside the base group.
- **Layout holds still.** A colour change must not move anything: `fit.mjs`, `reveal.mjs` and `stability.mjs` give the same card widths as 5c's final run.

## References

- [docs/mockups/5d-palette/](../../mockups/5d-palette/): `play.png`, `mid-combat.png` and `reveal.png` (HOB-009 at 1600×1000), and `override.css`, the token override that made them. The override is a mockup: its `!important` component rules show where a token splits, not how to build it.
- The "Triggered ability" caption under a stack card stays unreadable in the mockups (`mid-combat.png`, right side), and so does the Reveal's disabled speed menu (`reveal.png`, top right). The builder fixes both.

## Gate

The user's look: the style page and real puzzles (play at load, mid-combat with glows, the end step's pulsing Lock in, the Reveal joined and split, the puzzle list) at 1600×1000 and 1280×720, next to the reference screenshots. Then the layout scripts once, against 5c's card widths.

## Left to the builder

- Base and role token names, how many ivory steps, and exact values within the constraints.
- Where each of the ~134 tokens lands: a role, a merge, or gone.
- The guard test's exact form, and the style page's palette row.
- The opponent's disc colour, the caption and speed-menu fixes, and the focus ring on the board.
