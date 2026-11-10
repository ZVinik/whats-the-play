# Plan 5: UI/UX pass and a design system

Status: draft, 2026-11-10. Inputs: an outside UI/UX audit ([docs/UI_Plan/DESIGN.md](../../UI_Plan/DESIGN.md), [UI_IMPLEMENTATION_PLAN.md](../../UI_Plan/UI_IMPLEMENTATION_PLAN.md)), the review of it with the user (2026-11-10), and the user's decisions below.

## Intent

The site is live (whatstheplay.io, 32 HOB puzzles) and was built view by view across plans 4a–4b. It works, but it shows:
- the score sits under the replay;
- at some window sizes the hand is clipped;
- on big windows the cards grow too large;
- each component styles its own buttons and pills;
- about 160 colours are hardcoded in components beside 14 tokens in `app.css`.

Plan 5 fixes the friction the audit found on the current screens and leaves a **design system** behind. It is for future Claude sessions, the user and other developers, and has two jobs:

1. **One place to change a thing.** Swapping a colour, a button's look or the board's maximum size is an edit to the design system, and every screen follows. Nobody hunts through components.
2. **Readable at a glance.** A person can see the whole system in a few minutes: what tokens exist, what each shared piece looks like in each state, and the rules for using them.

## Goals

- Tokens for colour, type, spacing, radii and layout sizes (board maximum, card bounds, button and target sizes), each with a one-line purpose, in one file.
- **Every element is in the system (user, 2026-11-10).** Each UI element (buttons, pills, chips, panels, popovers, tables, notes, tooltips, headings, tiles, badges) is a piece in the system, or is replaced by one that is. Pieces are used wherever that look appears. A new view adds or reuses pieces and never styles its own. The game objects (cards, life emblems, piles, the stack lane, arrows, the branch graph) are components whose every colour and size role comes from tokens; the guide lists them and the style page shows them.
- Rules: sizes as tokens; behaviour as short sentences in a guide; whatever a test can check, a test checks.
- A guide, `docs/design-system.md`: rules, a table of tokens and a table of pieces. It becomes the single home of the layout rules now in docs/workflow.md (card sizing, layout holding still, the Reveal's split and join), and workflow.md links to it.
- A style page for development only, never deployed. It renders the real tokens and pieces in every state, and one card in each of its states.
- The audit's fixes on the play, replay and results screens (below).
- The softer palette, applied last by editing tokens alone.

## Non-goals

- The homepage, a daily puzzle, or any new screen (user, 2026-11-10: plan 5 stays with the current screens).
- Changing gameplay, puzzle data, grading, the expert line, the Reveal's split and merge logic, routes or the credits.
- Restyling the board's look (felt, card frames, piles, emblems). The 4b-2 board stays; it gets the palette and the size cap only.
- Splitting `Board.svelte` into zones, stack and hand (roadmap item). Do it only where pulling out a shared piece requires it.
- The audit's pixel targets for cards (88–104 px etc.) and its 1440 px page width. Card size keeps following the board; the cap below replaces them.
- Moving the Reveal's graph below the boards. It stays right of the boards at every size (user, 2026-11-09).

## Anti-goals (failure even if it works)

- A refactor that changes how the site looks before 5d. 5a must be invisible.
- Cards resizing because of a play, or a layout that moves while on screen. These rules (docs/workflow.md, "Battlefield cards…") still hold.
- A component library with options nobody uses. Each piece covers the variants the site has today; new variants come with the view that needs them.
- Two sources of truth: a value or rule both in the guide and hardcoded somewhere, or both in workflow.md and the guide.

## Design only: no logic changes (user, 2026-11-10)

Plan 5 changes how things look and where they sit, never what the site computes.
- **In bounds:** CSS, tokens, markup in `.svelte` files, moving existing elements, swapping in shared pieces, fixed copy written in a component (headings, legends, the "what counts" sentence), and the dev-only style page.
- **Out of bounds:**
  - anything in `site/src/lib/` (grading, the Reveal's frames and wording, play, interaction);
  - the sizing math in components' scripts (Board's `fit`, the Reveal's `splitWidth` / `stacks` / `lane`);
  - the pipeline and the puzzle files.
- **Test:** the plan's diff touches no file in `site/src/lib/` and no TS function that computes a value. A `.svelte` script block may change only to import and pass props to shared pieces.
- **What doesn't fit gets cut, not bent:** the audit's items that need logic go to the roadmap (below).

## Constraints

- CLAUDE.md applies: tests first, no new dependencies (CSS custom properties and Svelte components only), CSP `style-src 'self'`, no `innerHTML`, images only from `cards.scryfall.io` and `backs.scryfall.io`, the Fan Content notice on every public page.
- The style page must not ship: `wtp publish` and `npm run build` output must not contain it, and the pre-deploy guard (`site/scripts/check-release.mjs`) should fail if it does.
- Large UI changes get headless screenshots at 2000×1064, 1600×1000, 1280×720 and 1000×900, and the layout-stability runs (docs/workflow.md). Small fixes get unit tests only.
- The palette and sizes in DESIGN.md are inputs, adjusted by the user's decisions below.

## Approaches considered

- **A. Design system first, then the fixes on top (chosen, user 2026-11-10).** Pull the current look into tokens and pieces with no visible change, proven by screenshots. Then make every audit fix using only the system. The palette swap comes last, as a token-only edit, which proves the swap goal works. Cost: nothing visible improves until 5b.
- **B. Fixes first, extract the system at the end.** Visible sooner, but every change is written with local styles and then rewritten into the system, and "swappable" is tested only at the end.
- **C. One screen at a time.** Each screen is finished in one go, but two styles live side by side for most of the plan, and shared pieces are designed from one screen and reworked for the next.

## Sub-plans

One plan, four sub-plans, each written in detail just before it starts (docs/workflow.md).

### 5a. Foundation (no visible change)
- Tokens: every hardcoded colour, size and radius in the components becomes a token or a use of one. Existing token names stay. New ones are named by role (what it's for), not by value.
- Pieces: an inventory of every UI element in the current screens, each mapped to a piece (new or existing) and swapped in. Game objects take their looks from tokens.
- A test fails on a hex colour (or other raw colour) outside the token file. A test fails on a raw `<button>` styled outside the shared button, unless it's listed as an exception with a reason (e.g. a card, which is a button but not a "button").
- The style page and `docs/design-system.md`. The layout rules move from workflow.md into the guide.
- Near-duplicate colours (e.g. `#e7c57c` and `#e5cf9c`, alpha variants of one hue) merge into one role token, with alpha applied at the use site (`color-mix` or a separate alpha token), so the token file holds a few dozen roles rather than ~120 values. The board's own colours (felt, card frames, piles, glows) get their own group of board tokens. That group is part of the design system like any other: it's listed in the guide, shown on the style page, and changing a board token changes the board (user, 2026-11-10).
- **Gate:** before and after screenshots at the four sizes, for play and the Reveal, show no difference a person can see side by side. It is not a pixel diff, because merging near-duplicates is allowed.

### 5b. The play screen
- **Board maximum size (user, 2026-11-10).** Past a set window size the board stops growing and the extra width becomes margin. That cap sets the largest card. Below the cap, card size still follows the board as today. The board's height budget includes the hand and action controls, so the hand is never clipped (the audit saw HOB-001's hand cut off at 1348×936; reproduce it first). The cap's value is chosen from screenshots shown to the user, starting from DESIGN.md's figure (a ~1120 px play surface beside a ~260 px log). It's one token. It's done in CSS alone: a max width on the board's box, which `fit` already measures, and the card width ceiling (today `14rem` in `--w`) as a token. The hand fix is likewise in the CSS height budget (`--w`'s height term, `--hand-row`, `--chrome`). If either turns out to need a change to `fit`, stop and bring it to the user. The Reveal's boards are sized from the same width, so the cap covers them, and the joined board still takes the two split boards' box.
- Phase and instruction sit beside the main action. Each state has one visually primary action, and Lock in appears once at the end step.
- Undo stays reachable; Reset, Skip and Speed are grouped as secondary.
- Loading cards show a stable frame with the card's name instead of a black face.
- **Gate:** the user's look at the four sizes; stability runs pass.

### 5c. Results and replay
- "Matched X of Y" shows once, above the replay, with a plain sentence saying what counts (including the zero-graded case).
- Decisions are laid out as rows (step | You | Expert | verdict and reason), with long text wrapping. Every grading reason and category stays.
- The timeline gets a heading, a legend inside the graph and readable labels. The selected beat's existing hover text (the You / Expert box) shows as a persistent line, if the component already holds it, with no new computation.
- "Where the turn ended" and the held-up plays stay.

### Cut by the design-only rule (to the roadmap)
- **"Timing difference" linking a play made in different phases.** Pairing the rows is new computation.
- **Neutral wording in the expert's replay** ("Your Large Bear attacks"). Wording comes from `site/src/lib/`.
- **"View in replay" per decision.** It needs a mapping from decisions to beats.
- **Gate:** the user's look; beat tables for a real two-sided line in chat first (docs/workflow.md).

### 5d. The visual system
- The palette changes the shared tokens (page, panels, text, verdicts, You/Expert, primary action). 5d leaves the board's token group (felt, frames, piles) at its current values, so the board keeps its 4b-2 look. Those tokens can be changed later like any other.
- The softer palette from DESIGN.md, except **Different, which must read clearly apart from the gold used for Expert and the primary action** (user, 2026-11-10; proposed `#E08A55`, confirmed on a screenshot next to the error red).
- DESIGN.md's type scale, spacing scale and radii, as far as they fit the board's existing look.
- **The proof:** this sub-plan's style changes touch only the token file. Anything else it has to touch is a gap in 5a, fixed in the system first and listed in the PR.
- **Gate:** the user's look on the style page and on real puzzles.

## Decided by the user (2026-11-10)

- Approach A, with plan number 5.
- Current screens only.
- The board has a maximum size, which sets the largest card. This amends "as big as the window allows" and is recorded in docs/workflow.md.
- The softer palette, with Different changed.
- The design system includes rules.
- The style page contains:
  - tokens and the small shared pieces;
  - one card in each of its states, from a small hand-written TST fixture;
  - a link to a real puzzle on the dev server for the whole board.
- The design system's audience is future Claude sessions, the user and other developers.
- **Design only:** no logic changes (section above).
- The board's colours are a separate token group that is fully part of the design system, so they can be changed later like any other token.

## Claude's calls (check these)

- Rules have three tiers: sizes as tokens, behaviour as guide sentences, and tests wherever a rule can be checked.
- The layout rules move from workflow.md to the guide, so they live in one place.
- Where "every element" stops: generic UI elements are pieces; game objects (cards, emblems, piles, lane, arrows, graph) stay components styled from `--board-*` tokens, since their looks are geometry-bound.
- Shared pieces are global CSS classes in `app.css` (`.btn`, `.pill` and `.popover` already exist), not Svelte components (plan 5a, 2026-11-10). `.btn`, `.pill` and `.popover` already exist there. A class swaps a look in one place just as a component would, without changing markup structure, which suits the design-only rule.
- In 5a, "every size and radius becomes a token" covers type sizes, radii, piece sizes and the card width ceiling (`--card-max`). The board's geometry tied to `fit` stays local, because it's coupled to TS sizing math the design-only rule doesn't touch.
- Plan 5 doesn't split Board.svelte.
- The style page is a second Vite page that the dev server serves and the production build leaves out.
- 5d's success test is "touches only the token file".
- 5a merges near-duplicate colours into role tokens and is checked by eye, not by pixel diff.
- 5d doesn't change the board's token values.
- Where the design-only line falls: `site/src/lib/` and the components' sizing math are out of bounds. The board cap and the hand fix are done in CSS.

## Left to the builder

- Token names, file layout (one `tokens.css` imported by `app.css`, or `app.css` itself), and each piece's props.
- How the style page lists states, and how it's kept out of the build and checked by the guard.
- The exact form of the "no raw colour" and "shared button" tests.
