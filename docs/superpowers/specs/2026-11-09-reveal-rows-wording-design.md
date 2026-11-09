# The Reveal's decision table and graph hover: who did what (plan 4b-3, Amendment 12)

Written 2026-11-09 from the joint review of plan 4b-3 (HOB-009). Approved mockup: [docs/mockups/reveal-rows.html](../../mockups/reveal-rows.html).

## Why

In HOB-009's combat, both lines' Bilbo, Luckwearer triggers drew Lakeshore Apothecary and then discarded: you Patient Instructor, the expert Belladonna Took. The page showed it as two unrelated columns, "Only you: your Bilbo, Luckwearer: Discard your Patient Instructor (Vigilance)" and "Only the expert: your Patient Instructor: Discard your Belladonna Took", each with its own "Not Counted" line, and the same text in the branch graph's dot tooltip. The user's verdict: the wording and structure struggle to show you versus the expert. The goal is readability: at a glance, what each side did, and where they differed.

## Two bugs (fixed regardless of the redesign)

1. **A choice is named after the last spell cast even after an attack.** `compare.ts` `run` keeps `casting` (the spell cast since the last pass) until the next pass. The pipeline folds a lone pass, so on the expert's HOB-009 line (play Island, cast Patient Instructor, its discard, attack, Bilbo's discard) no pass sits between the cast and the combat discard, and Bilbo's discard is named "your Patient Instructor". The two discards then get different keys and don't pair. Fix: `casting` ends where the cast it names can no longer be choosing (at the latest at an `attackers` node or a phase change; the builder picks the exact rule and pins it with a test built on this shape). `grade.py` `_next_state` / `_choice_key` mirror `run` and get the same fix; then re-grade the 43 HOB puzzles and show the user every grade that changes before it's kept.
2. **Keywords on cards in hand.** `text.ts` `cardText` appends tapped, damage, P/T and keywords to any card; "(Vigilance)" on a discarded Patient Instructor means nothing. These notes apply to permanents on the battlefield only.

## What the user decided

**The decision table (Comparison.svelte, under the Reveal's boards):**
- **One column per thing that happened** (a cast with its choices, an activation, a land, an attack, a trigger's choices; see Claude's call 1), headed by its step name, in the comparison's order as today. Both lines' versions of the same event share a column: HOB-009's two Bilbo triggers are one "Combat damage" column.
- **Chip text: the cause, then what happened, past tense.** "Bilbo, Luckwearer trigger: Drew Lakeshore Apothecary. Discarded Patient Instructor". "Cast Shock: …", "Attacked with …". The lines around a choice that aren't choices (the draw) are there for context; only the choices are graded, exactly as today.
- **Names:** the player's own cards are named plainly, with no "your", on both the You and the Expert chip ("Bilbo, Luckwearer", never "your Bilbo"). The opponent's cards keep "the opponent's".
- **Same:** one chip labelled "Both", the full height of the You and Expert chip rows, so columns still line up.
- **Differ** (Different, Only you, Only the expert): two chips, You and Expert, as today (red edge; "—" for the side with none).
- **Result pill** as today. **"Not counted"** once per column, under it, never in a chip.
- **No hover and no click.** The chips are plain text, not buttons: no tooltip, and they no longer jump the boards (Claude's call 8 and Task 4's chip jumps are withdrawn). Moving through the Reveal is the branch graph's job (click or drag).

**The branch graph's dot hover (Branches.svelte):**
- A small styled box replaces the native tooltip: 12px text, at most 340px wide (mockup, "v4").
- Heading: the cause or the step ("Bilbo, Luckwearer trigger"). Then two short columns, You and Expert, each with that side's lines; lines that differ in red. Where both sides did the same, one column, "Both of you".
- "Not counted" as one short italic line ("Not counted: after different blocks").
- **What each side did at that stop, nothing else.** The list of board differences ("Life: 20 on your board; 18 on the expert's", "X: on the expert's board only") goes. At the rare stop where nobody acted, each side's column shows what happened on its board (a creature died).
- The box is site markup (no `title`), text only, styled through classes (CSP `style-src 'self'`; position via `style:` directives).

## Claude's calls (from the builder check; the user checks these)

1. **A column is one of today's graded rows** (one `Decision` pair), not a new event model. A choice made inside a cast already belongs to that cast's Decision (`compare.ts` `run`, `cur ??= start(...)`), so "Cast Patient Instructor: Discarded Lake-town Toymaker" is already one row; HOB-009's two Bilbo discards become one row once bug 1 is fixed. Only the chip text changes, with the event's non-choice log lines (the draw) pulled in as context. A trigger that resolves with no choice gets no column, as today. `total` / `matched` and the grade are untouched.
2. **"Both" chip only when the row is graded Same and both sides' lines read the same.** A Same row whose text differs (an "alike" pick, a different draw before the same choice) keeps two chips under its Same pill: one chip never shows text that's false for one side.
3. **The graph hover keeps the beat's short facts, drops only the board-difference list.** "Lines split here", "Your line and the expert's meet again here", "You and the expert made the same plays all turn", "You locked in here", "Blocks simulated" and "Timing not recorded" stay, as one grey line under the heading (they're facts about the beat, not a you-versus-expert comparison). A beat that covers several rows shows each row's box section in turn; where the two sides' lines come from different rows, each column shows its own side's row.
4. **The grading reasons stay under the pill**, as the `why` line does today (Amendment 8): "Timing Difference: …", "Either is reasonable …", "Your board at the attack differs …", the unrecorded and guessed notes, and "Not counted". "Not counted" is said once per column there, never in a chip. The held-plays row keeps today's rendering (it has no You/Expert decision).

## Approaches considered

1. **Chosen: one "what happened" list per decision, shared by the table and the hover.** Each comparison row carries, for each side, the cause plus the past-tense log lines of that event (from the existing "What happened" log, `play.ts` `logLines`, reworded from the active player's seat without "your"). The table and the hover render the same list, so they can't disagree; the grade is untouched apart from bug 1. Costs: `compare.ts` and `reveal.ts` change shape, and many tests that assert today's wording.
2. **Strings only:** keep rows and notes, rewrite the words, add the Both chip and the box. Smallest, but a row holds only the choice, so "Drew … Discarded …" has no source without a second mechanism. Rejected.
3. **Table built from the Reveal's beats** (one column per stop): the table would stop matching the grade (a column could read Different while nothing counted). Rejected.

## Non-goals and anti-goals

- No change to what is graded or how, beyond bug 1.
- No causal words in any line ("so", "because", "better", "should"); facts only, as before.
- No hidden information: the opponent's discards stay "1 card", simulated cards and AI choices keep their labels.
- No layout movement: the table's height must not change while the Reveal plays (it doesn't today; a Both chip spans the same two rows).
- The play page's own log keeps its current wording ("Your X's trigger"); only the Reveal's table and graph hover change. (Claude's call: the log is a different reader's view, first person from the seat; if the builder finds the shared helpers make this costly, raise it.)

## Left to the builder

- The exact rule for where `casting` ends (bug 1), with tests, mirrored in `grade.py`.
- How a row's "what happened" lines are cut from the log (which log lines belong to a decision's event) and how a line's "differs" is decided (text equality of the reworded lines is the starting point).
- The box's positioning near the dot and its keyboard/aria behaviour (it stays a tooltip; the dot keeps its accessible name).
- Wording of the short "Not counted" variants (after a different attack / after different blocks).
- Tests: TST fixtures; one pinning HOB-009's shape (cast, its discard, attack with no pass, trigger draw + discard on both lines → one column, Different, one Not counted).
