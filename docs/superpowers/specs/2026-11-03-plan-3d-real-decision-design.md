# Plan 3d: "real decision" signal (design)

**Status (2026-11-03): approved by the user, then revised the same day.** A measurement made while writing the plan (below, "Measured before planning") showed that rules over the graph can't separate the user's 2s from 3s, so the user changed what 3d promises: drop the clear 1s and rank the rest for the user's review.

## Intent

3d screens which pinned turns reach the user's review. It predicts a 1-to-5 grade for each pinned turn from the turn's graph, drops the turns it predicts 1 (no decision), and ranks the rest so the user reviews the likely 3s and up first (spec, Puzzle selection 4 and 5). The user's own grade at review decides publishing (3 and up) and becomes the difficulty tag. 4b's select-and-publish step uses both.

## Decided by the user (2026-11-03)

- **Grading scale** (the user's words):
  1. No decision. One sensible play; nobody would get it wrong.
  2. Seems obvious to a decent player, though a beginner might slip.
  3. A real choice with what seems like a clear best answer.
  4. Several reasonable lines. Good players could disagree or miss it.
  5. Hard and instructive. Lots of different, seemingly reasonable lines to make.
- **Floor:** 3 and up publish; 2 and below don't, as the user grades them at review.
- **What 3d promises (revised 2026-11-03): drop the clear 1s and rank the rest.** The predicted grade drops turns it predicts 1 and orders the rest for the user's review; the user decides 2 versus 3 (spec, Puzzle selection 8 already has a manual review). Tightening this back to a 3+ filter waits on numbers that support it.
- **One score:** a single 1-to-5 grade, no separate difficulty estimate. The published tag is the user's review grade (3 to 5); the predicted one only screens and ranks.
- **Err toward dropping** (for the 1s): HOB has ~24,000 candidates, far more than a daily site needs.
- **Forge's AI against the expert: dropped.** It would need a new helper command, and a weak AI disagreeing with the expert says little.
- **Counter-target fallback: take it.** A turn open only on its puzzle-turn +1/+1 counter target is pinned with that choice ungraded, and is judged on the rest of the turn, like any other. (An open counter in an earlier history still rejects: the starting position would be a guess.)
- **Near-identical targets, strict definition.** Two targets are near-identical only when they match on everything: name or full type line (creature types included), legendary or not, token or not, power and toughness, keywords, abilities, counters, damage, tapped and summoning-sick state, and attachments. Two vanilla non-legendary 2/2 Dwarf cards qualify; a Dwarf card and a 2/2 Dwarf token don't (token vs. non-token is meaningfully different). A choice between near-identical targets doesn't count toward the grade, and the comparison shows "either target is reasonable" instead of "different".
- **Approach A** (below). Approach C (Claude grading) as a second stage was offered and not chosen.

## The user's grades of the 19 HOB puzzles

| Puzzle | Grade | Reason (user) |
|---|---|---|
| HOB-001 | 4 | Reasonable choice on what to attack, what to target. Not the most complex board, but lots of debatable options; best answer unclear. |
| HOB-002 | 2 | Binary choice between Bilbo's Deadly Slice or the 3/2 for 3. |
| HOB-003 | 4 | Looks complicated, but killing both opponent creatures and putting them to 2 is hard to miss. |
| HOB-004 | 2 | Boring. What to discard off Patient Instructor is interesting, but not enough. |
| HOB-005 | 1 | Only real choice is which land to play. |
| HOB-006 | 3 | Binary choice (Stir Up Trouble or not); an interesting strategic choice, but not a lot going on. |
| HOB-007 | 2 | Attack to see what you draw, or get an extra counter; most players choose the first. |
| HOB-008 | 1 | Land and a 1-drop. |
| HOB-009 | 4 | Two discard decisions; the answer is reasonable with strategic play. |
| HOB-010 | 1 | Only reasonable choice is casting the 2-drop. |
| HOB-011 | 3 | Which 3-drop to play, but one seems much better; hard to program. |
| HOB-012 | 2 | Obvious only choice. |
| HOB-013 | 2 | Technically two choices, but playing the creature is obvious on that board. |
| HOB-014 | 3 | Small micro choices, one clear best play, but interesting enough. |
| HOB-015 | 3 | Not huge choices, but an impactful turn. |
| HOB-016 | 2 | Three 3-drops, but only one draws a card, which makes it often right. |
| HOB-017 | 2 | Play the 4-drop and make both safe attacks. |
| HOB-018 | 2 | Attack or not; otherwise nothing to do. |
| HOB-019 | 2 | No real choices. Large graph from many land options (mostly Islands) and a discard; attacking draws into the clearly best play. Plundering first digs deeper but nobody would. |

Graph size says nothing: HOB-019 (199 nodes) and HOB-012 (634) both got a 2.

## The second grader's grades (2026-11-03)

A less experienced Limited player, not familiar with the set, graded 8 of the 19 (same scale, without the user's grades):

| Puzzle | User | Second grader |
|---|---|---|
| HOB-001 | 4 | 2 |
| HOB-002 | 2 | 3 (she dislikes the expert's play, and so does the user) |
| HOB-003 | 4 | 2 |
| HOB-004 | 2 | 3 |
| HOB-005 | 1 | 1 |
| HOB-006 | 3 | 3 |
| HOB-009 | 4 | 3–4 |
| HOB-014 | 3 | 4–5 |

They agree at the ends and on simple boards; she graded the two busiest boards (001, 003) much lower. Too few grades from a player new to the set to move the floor: tuning stays on the user's grades. A doubtful expert line (002) is worth flagging at review, since the site treats the expert's line as the answer. Her wish for explanations of why the expert's plays were good is on the roadmap (After phase 1).

## Approaches

- **A. Rules over the graph (chosen).** Python reads each pinned turn's graph and counts decisions that lead to different boards; the counts map to a 1-to-5 grade, tuned against the graded puzzles. No Java changes, fast, every grade explainable. Blind to a clearly worse option (HOB-019's plunder, HOB-011's weaker 3-drop): those stay the user's call at review.
- **B. A plus Forge's board evaluator.** Score each end board with Forge's evaluation and count only choices whose ends are near the best. Catches dominated lines, but needs a new helper command and inherits Forge's scoring (ignores hand, tempo). The next step if A misses on dominated choices.
- **C. Claude grades each turn.** Closest to human judgment, but needs an API key, ~1–2 cents a turn, and is hard to seed or explain. Kept in mind for the later AI explanations.

## What the grade reads (Claude's proposal, from the user's reasons)

- Choices that lead to different boards; orderings and payments that end the same don't count, nor do `uncompared` choices over sampled cards.
- Land drops add nothing of their own: a land that changes what can be cast this turn already shows as different spells cast (plan review, 2026-11-03: next-turn colours are a known blind spot, like timing).
- An attack counts only when blocks can go more than one way (not HOB-017's safe attacks).
- Different spells, or different targets, that leave different boards (HOB-011, HOB-001).
- Several interacting decisions grade higher (HOB-003, HOB-009).
- Graph size never counts.

## What gets built (Claude's proposal)

- **The grade (pipeline).** A new pipeline step computes `grade` (1–5) and `grade_why` (the decisions it counted, as short text) for each pinned turn, from the turn's graph, the pinned row and the oracle (it needs rules text for the near-identical rule; the puzzle file drops card abilities). It runs inside `wtp puzzles` (`pipeline/src/wtp/puzzle.py` `build_puzzle`, ~line 99), which writes both fields into the puzzle file (format 1, additive). Turns under the floor are still written, with their grade, so the user can audit what is dropped; 4b's select-and-publish step applies the floor. Deterministic: no sampling, so no seed needed beyond the graph's own.
- **The fallback (pipeline).** In `lines.expert_line` (`pipeline/src/wtp/lines.py`, the `len(outcomes) > 1` branch, ~line 250), when the outcomes left after later-turn evidence differ only in `counters` and `power` (`matching.outcome_differs`; a +1/+1 counter changes power too, and all 3 open counter turns in the current sample show exactly that) and every one of them comes from the puzzle turn's own counter-target choice, pin one of them (the first in graph order, so it's deterministic) and add that decision's position to `uncompared`. The site already shows `uncompared` decisions as not compared. The grade ignores the decision, like any `uncompared` one.
- **Near-identical targets (pipeline + site).** Same-name cards in the same state are already one option: the helper merges options by card description, which holds the name and all state (forge-helper/README.md; `View.describe`). So the rule only adds cards with different names that match on everything else (two different vanilla 2/2 Dwarves). The puzzle file marks, per decision node, groups of options whose targets are near-identical (the strict rule above). The site's comparison (`site/src/lib/compare.ts`, `Comparison.svelte`) treats a pick from the expert's group as "either target is reasonable", not "different". The grade counts such a group as one option.
- **Calibration on the 19 (revised 2026-11-03).** Fit the counts-to-grade mapping on the user's 19 grades. It passes when no puzzle the user graded 3 or more is predicted 1, at least 2 of the user's three 1s are predicted 1, and the ranking puts the user's 3+ puzzles ahead: their median predicted grade is above the 2s' median. Dropping a 2 costs nothing (2s don't publish); HOB-010 (a 1) and HOB-013 (a 2) look the same to the graph (3 plans, 2 spells), so not every 1 can be caught without dropping some 2s.
- **Fresh-sample gate, 3d's last gate (user, 2026-11-03).** Run the all-candidates sample on a new seed (~27 min wall at `--jobs 6`; the last one pinned 19). The user grades every new pin without seeing its predicted grade. It passes when no turn the user grades 3 or more was dropped, at least half the turns the user grades 1 were dropped, and the user's 3+ turns' median predicted grade is above the 2s'. A miss sends the mapping back for tuning (an amendment, with the usual two reviewers).
- **No change to the helper (Java)**, the site's board, or 4a's format beyond the new fields.

## Measured before planning (2026-11-03)

A throwaway count over the 19 puzzles of distinct plans (the sets of spells cast, attacks and targets, ignoring order, payments and which land was played; discards not counted):

| User's grade | Puzzles | Plans |
|---|---|---|
| 1 | 005, 008, 010 | 2, 2, 3 |
| 2 | 002, 004, 007, 012, 013, 016, 017, 018, 019 | 3–36 (median 7) |
| 3 | 006, 011, 014, 015 | 6–21 |
| 4 | 001, 003, 009 | 5–192 |

The 1s stand apart; the 2s and 3s overlap completely, because what separates them is judgment the graph can't see ("safe attacks", "one 3-drop is clearly best"). Raw node, end and decision counts overlap even more.

## Claude's calls (check these)

- **"Blocks can go more than one way"** is judged from the board, since the grade step has no helper: the opponent has an untapped creature that could legally block one of the attack options' attackers (flying, reach, menace and similar read from keywords), and the attack options lead to different ends.
- **The near-identical rule covers every choice of a card**, not only targets: discarding one of two identical cards (HOB-004, HOB-009), choosing between identical lands. The site's note reads "either is reasonable" for any such group.
- **The grade is stored, not shown.** It goes in the puzzle file and the index only; showing it and scheduling the daily mix are 4b's.
- **The fallback pins the first matching line in graph order**, so the result is deterministic.
- **Turns predicted 1 are still written** with their grade, for auditing; 4b's select step drops them.
- **The published difficulty tag is the user's review grade**, not the predicted one, since the review decides 2 versus 3 anyway.

## Left to the builder

- The exact counts and weights behind the grade, within the calibration bars above.
- The field layout of `grade`, `grade_why` and the near-identical groups in the puzzle file.
