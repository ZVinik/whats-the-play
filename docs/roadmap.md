# What's the Play? — roadmap

Status and the open list. Design: the [spec](superpowers/specs/2026-10-23-whats-the-play-design.md). History (old plan rows, plan 3 outlines, finished and dropped items, verbatim): [roadmap-archive.md](roadmap-archive.md), read only when needed. Update this file when a plan starts or lands.

## Live

whatstheplay.io serves 32 of 43 HOB puzzles (the 43 minus the 11 graded 1; not indexed; deployed from the user's machine with Wrangler, see [deploying.md](deploying.md)).

## Plans

| # | Plan | Status | Result | Plan | PR |
|---|---|---|---|---|---|
| 1 | Importer and candidates | Done 2026-10-26 | HOB: 24,229 candidates (6,733 simple) | [plan](superpowers/plans/2026-10-23-plan-1-importer-and-candidates.md), [fixes](superpowers/plans/2026-10-26-plan-1-fixes.md) | #1 |
| 2 | Forge Java helper | Done 2026-10-26 | 0 of 210 HOB cards missing | [plan](superpowers/plans/2026-10-26-plan-2-forge-helper.md) | #2 |
| 3a | Simple turns, end to end | Done 2026-10-27 | 11 of 50 simple turns pinned | [plan](superpowers/plans/2026-10-26-plan-3a-simple-turns.md) | #5 |
| 3b | History rebuild | Done 2026-10-28 | 32 of 50 simple, 16 of 50 all pinned | [plan](superpowers/plans/2026-10-27-plan-3b-history-rebuild.md) | #6 |
| 3c | Evidence (later turns, held up) | Done 2026-11-01 | 19 of 50 all pinned | [plan](superpowers/plans/2026-10-28-plan-3c-evidence.md) | #7 |
| — | Stall fix (`--game-seconds` budget) | Done 2026-11-01 | 20 h stall now 486 s | [plan](superpowers/plans/2026-11-01-stall-fix.md) | #8 |
| 4a | Board MVP (Svelte site) | Done 2026-11-03 | 19 playable puzzles | [plan](superpowers/plans/2026-11-01-plan-4a-board-mvp.md) | #10 |
| 3d | "Real decision" grade (1 to 5) | Done 2026-11-04 | Floor 3; bars pass | [plan](superpowers/plans/2026-11-03-plan-3d-real-decision.md) | #11 |
| 4b-1 | Timing proofs | Done 2026-11-05 | 43 puzzles unchanged | [plan](superpowers/plans/2026-11-04-plan-4b-1-timing.md) | #13 |
| 4b-2 | Step-by-step stack | Done 2026-11-06 | Triggers shown | [plan](superpowers/plans/2026-11-05-plan-4b-2-step-by-step.md) | #14 |
| 4b-3 | The Reveal | Done 2026-11-09 | Expert's turn replayed | [plan](superpowers/plans/2026-11-06-plan-4b-3-reveal.md) | #15 |
| 4b-4 | Select, publish, host | Done 2026-11-10 | 32 of 43 HOB puzzles live | [plan](superpowers/plans/2026-11-10-plan-4b-4-publish.md) | #17 |
| 5a-5e | UI/UX pass, design system | Done 2026-12-03 | [design-system.md](design-system.md) | [5a](superpowers/plans/2026-11-10-plan-5a-foundation.md), [5b](superpowers/plans/2026-11-10-plan-5b-play-screen.md), [5c](superpowers/plans/2026-11-11-plan-5c-results-replay.md), [5d](superpowers/plans/2026-11-11-plan-5d-palette.md), [5e](superpowers/plans/2026-11-11-plan-5e-type-spacing-buttons.md) | #19, #21, #22, #23, #28 |
| 6 | FRA support | Done 2026-11-30 | FRA: 147 of 500 pinned (HOB 190) | [plan](superpowers/plans/2026-11-27-plan-6-fra-support.md) | #25 |
| 7 | Planeswalker attack picker | Done in plan 6 (Task 15) | In plan 6 | (plan 6) | #25 |
| 8 | Cleanup, triage and prep (8a docs, 8b site split, 8c pipeline split) | 8a done, merged 2026-12-03 (PR #29); 8b under way | Always-read docs 94 KB → 33 KB; 104 open items triaged; NOTES.md by topic; 61 rules cut (list in the PR comment) | [design](superpowers/specs/2026-12-03-plan-8-cleanup-design.md), [plan 8a](superpowers/plans/2026-12-03-plan-8a-docs-triage.md), [plan 8b](superpowers/plans/2026-12-03-plan-8b-site-split.md) | #29 |

## Next

1. **Plan 8b, site split** (under way: [plan](superpowers/plans/2026-12-03-plan-8b-site-split.md), [design](superpowers/specs/2026-12-03-plan-8-cleanup-design.md)): `Board.svelte` split into components along its real parts, tests split with it; `reveal.ts` and `compare.ts` tidied where a seam exists; `design.test.ts` trimmed to the `Layout rules:` name check; a seam so a homepage or archive page is a route and a component, not a rewiring of App. No behaviour change: `npm run check` and one pixel-compared screenshot gate. Items: Open items, Do in 8b.
2. **Plan 8c, pipeline split:** `history.py` split by part with its private helpers made public and `rebuild_game` rewritten per turn; `matching.py` and `cli.py` split only where the gain is real; `TypedDict`s for positions and views. No behaviour change: the pipeline tests, `expert-lines --sample 50 --seed 1` rows identical old versus new, rebuilt HOB puzzle files byte-identical. Items: Open items, Do in 8c.
3. **FRA deploy.** Run order: automatic grade first (the FRA grade pass and the Next items tagged FRA deploy below), then show the user a sample to choose which FRA puzzles go live. HOB stays live as the first archive set (user, 2026-12-03).
4. **What other players chose:** record each player's locked-in line and show, per decision, the percent who did what, beside the expert's. Needs a server and a decision in [compliance.md](compliance.md) first (tag: others' choices).
5. **Daily puzzle, archive and saved progress** (tag: daily/archive): a homepage with today's puzzle, an archive of past ones, optional saved progress. Product decisions first (cadence, running out, which set).

## Open items

Tags: **FRA deploy** (settle before FRA puzzles go live), **others' choices**, **daily/archive**. Merged items cover everything they merged.

### Do in 8b
- [ ] Split `Board.svelte` into zones, stack and hand; split `Board.test.ts` with it.
- [ ] Site test gaps, on the new components: several firings in order or on an auto step; the library confirm line, Reset, both lines, attachment overlap, exile tags, Other actions; Undo after a pool-paid cast; the fan's `inert` test checks only the attribute; jsdom can't catch a deleted packing CSS rule.
- [ ] A test pins the play screen's rail and centre-line placements (today only fit, stability and the screenshots check them).
- [ ] Trim `design.test.ts` to the `Layout rules:` name check (user, 2026-12-03).

### Do in 8c
- [ ] `history.py`: make `_is_land`, `_front`, `_identities`, `_name` public, split it, and untangle `rebuild_game` (~120-line loop ending through a `dead` flag; a per-turn function that raises a private exception carrying the `Rebuilt`; design review, 2026-10-29).
- [ ] `cli` stops importing the private `history._play_text`.
- [ ] `TypedDict`s for the top-level position and view (players, zones, a card), adopted where touched (design review, 2026-10-29).
- [ ] Tidy: the `Funnel` wrapper, `_REMINDER` defined three times, the unpinned `setuptools` build requirement.

### Next
- [ ] Run the pipeline on FRA: under way (plan 6 pinned 147 of 500; HOB 190). [FRA deploy]
- [ ] Random effects in replay (Curse-Marred Demon discards at random) are allowed; the outcome is the same for everyone who plays the puzzle. If the expert cast the effect, use what really happened when the record shows it, otherwise one fixed seeded outcome (user, 2026-12-03). [FRA deploy]
- [ ] Sampled cards milled during the puzzle turn can turn on card-type graveyard readers (delirium, descend); count-only readers stay exact. Reject card-type readers in a line that mills sampled cards (user, 2026-10-28: keep mill simulated otherwise). FRA has Tarmogoyf and 8 mill cards. [FRA deploy]
- [ ] `Static$ True` triggers never report a firing; a logged one could become a required trigger no line fires (user, 2026-10-30: roadmap, not now). FRA has three: Emrakul, the Exigent Doom; Molten Tide (Pyre Rhymer); Theorist's Proxy. [FRA deploy]
- [ ] Flash creatures cast on the other player's turn are in no cast list, so such turns fail as `no_match` (yield only); recover them from the board diff and the logged enters trigger. FRA has 7 flash creatures. [FRA deploy]
- [ ] Trigger counts: a copied trigger credits whatever card Forge names, delayed and reflexive triggers the host card; Iron Hills Blacksmith's Axe is double-logged on ~1% of turns (open question; costs yield as `trigger_unfired`). Re-measure per-text surplus on FRA. [FRA deploy]
- [ ] Does the budget drop big boards? On FRA's 500-turn runs compare `board` and `attackers` on `too_slow` and `too_many_options` rows against pinned rows (skip `detail: "skipped"`); if they cluster on big boards, find the slow decision type before raising the budget. The budget stays first-come per game, not shared per turn, until the numbers say otherwise (user, 2026-11-01). [FRA deploy]
- [ ] Opponent choices made by Forge's AI can make a false timing proof: only blocks are replaced by recorded ones, so a proven timing whose lines contain another opponent choice (a fired opponent trigger with a target or choice, or an opponent's sacrifice or discard; FRA has edicts and discards) can be wrong. Audit them like `order_narrowed`, or don't narrow on them (final Limited review, 2026-11-04). [FRA deploy, daily/archive]
- [ ] Grade pass, in one go: how close the alternatives are (+1 per feature regardless, so most 2s sit at 4-5; what separates 2s from 3s is closeness; user, 2026-11-04); nonsense alternatives counted (HOB-028); no-op options (re-equip onto the same creature, a kicked spell with no targets); holding counted with no legal target (HOB-039; record each held play's targets per mode); contested attacks from nonsense branches (HOB-020; ignore attackers nodes where an opposing creature has more power or toughness than at the root; re-measure the bars); gang blocks (a 3/3 into two untapped 2/2s reads uncontested, so it could grade 1); first and double strike on the attacker (FRA: Tetsuko, Yuriko; they only over-rank). Picks FRA's sample. [FRA deploy, daily/archive]
- [ ] Confirm and cost prompts always read "Pay the cost?" / "Sacrifice which?", wrong for behold, reveal, discard and exile costs (FRA: Hallway Heckler, Campus Crier); cost keywords missing from `COST_KEYWORDS` (Squad, Bargain, Spree, Fortify) print "Name 1"; check FRA's Exhaust and basic landcycling. [FRA deploy]
- [ ] Printed combat keywords (flying, reach, deathtouch, first strike) readable without hovering, e.g. a mark row as Arena does.
- [ ] No favicon: a 404 in the console.
- [ ] Locking in early is scored as misses: every later expert play reads "Only the expert", though the end row says you locked in early. Decide whether rows after the lock-in point count, or say "Locked in before this" (user, 2026-11-11). [others' choices]
- [ ] A random draw graded as a decision (HOB-009's Bilbo, Luckwearer): when a trigger drew different cards, the discards can't match yet count as Different. Grade only the choice given the same draw, or mark the row not counted (user, 2026-11-11). [others' choices]
- [ ] One extra spell costs several rows (HOB-001's Celebrate the Mountain-king adds three Only you rows): fold a one-sided spell's trigger rows into its row (user, 2026-11-11). [others' choices]
- [ ] The comparison's Note column repeats the You/Expert columns; do it with the results-table rework for percentages. [others' choices]
- [ ] What other players chose (user, 2026-11-03): needs a server and a compliance.md decision first. Claude's proposal: store only the puzzle ID and the line (no cookies, account or IP), and show percentages only above a minimum count. [others' choices]
- [ ] "Lock in now" asks to confirm first: before the end step it locks at once, unlike Undo and Reset; a misclick ends a one-shot daily puzzle (user, 2026-11-11). [daily/archive]
- [ ] A homepage with "today's puzzle": a product decision (cadence, running out, which set) before any UI. [daily/archive]

### Keep
Small, rare or yield-only; fix when a puzzle shows it.
- [ ] Removal pairing stays on the roadmap, not built (user decision 2026-10-30): in none of the 12 HOB turns 3c leaves open is it the open choice. Killed lists are likely in log order but unproven; FRA's order is weaker (pipeline-notes.md), so riskier still.
- [ ] A forced choice before the main phase (echo, upkeep "may" trigger, upkeep scry; FRA's Eye of Jace): treat as resolved (not graded) when every consistent line takes it, else reject as ambiguous; needs the site to show the step. Rejected safely today.
- [ ] Opponent choices from the record, not the AI (user, 2026-11-05; yield): only blocks come from the record, so another opponent choice (edict, trigger target, discard) made differently by Forge's AI drops the turn as `no_match`. Measure the causes on FRA first.
- [ ] Yield only: a mandatory search over only hidden placeholders finds nothing (FRA's Curse-Marred Demon, Loyal Tutor); some discard wordings over-reject ("that player discards" on combat-damage triggers, "whenever you cycle or discard"); no priority while one's own spell or trigger is on the stack; a card sampled for an unproven origin is hidden on reaching the graveyard (RF3 vs RF4).
- [ ] One slow, fruitless later-turn check (`07faa424…:5:1` turn 6, 2,170 s): one HOB turn's compute, no wrong answer.
- [ ] Candidate losses and rare cases: free-spell check misses bonus-sheet cards; duplicate Scryfall full names (last wins); a non-Treasure mana token made and gone in one turn is missed; a lock from a permanent flashed in last turn is seen only via its logged trigger.
- [ ] Reject by name when a set brings it: a dangling `exiled_with` link is dropped on reload (Evelyn the Covetous, Gonti, Haldan, Shared Fate); phased-out cards are skipped by the export's checks; "The Ring tempts you" rejects every later turn (carry `numringtemptedyou` and `IsRingBearer` in Position); multi-face layouts beyond Adventure and prepare need verifying first (transforming: compare the face a permanent is on; split, modal double-faced). FRA has none.
- [ ] The `can't block` substring also matches "target creature can't block this turn" (no known card). Don't tighten to `~ can't block`: Gollum's text normalises to "gollum can't block.".
- [ ] Is an ability logged on the stack or on resolving? Unmeasured; the log-order filter is safe either way.
- [ ] `_uncompared` marks a whole decision if any option names a guessed card; grade it when the record shows the chosen option names only known cards. [others' choices: a greyed row has no percentages]
- [ ] Near-equal counter and Aura targets graded strictly may mark a reasonable choice wrong (user, 2026-10-30); percentages would show it. [others' choices]
- [ ] Link a play's two rows when made in different phases ("Timing difference"), keeping both rows and gradings. [others' choices]
- [ ] Grading and wording edge cases: `isCreature` reads P/T > 0 (an uncrewed Vehicle counts; FRA has none); Flash marks every face instant and flashback is protected by auto-pay only for plain-mana costs; auto-pay ranks "sacrifice" creatures with Treasures; `manaOf` counts {C}{C} as one; the castable count skips hand abilities; in-group order pairing in `changes` can mis-pair identical cards; a sourceless choice is named after its stack card (HOB-007's Bilbo discard).
- [ ] Board UI small bugs: an auto-opened pile can't close and two can overlap; clicking a fully-picked land pile clears its picks; the `aimed` glow can return after Undo or Reset; `autoPay(pool) ?? autoPay([])` drops the pool (unreachable today); Other actions opens disabled after Lock in; `.marks` drops extras silently; `endSummary` regex-parses the events wording; hover only on mouseenter; Firefox may not drag from a `<button>`.
- [ ] Layout: `fit` counts the front row's rest track twice on combat boards; `2 × max(lands, others)` shrinks lopsided rows; a very full board scrolls; the hand fan drops at 10+ cards; the top-bar notice wraps below ~1600 px; clamped pills show the rest only in `title`; the opponent's fan is clipped ~8 px; below ~800 px tall the land-drop count and step ladder get tiny; a hovered middle hand card may cover the mana pool (check after plan 5). FRA puzzles will show which matter.
- [ ] Land piles squeezed past reading in a narrow window (worst on the 43 HOB openings: 0.45 of a card). Fix when real boards show it (a minimum strip per extra pile); it shrinks cards, against the squeeze-instead-of-shrink rule (design-system.md, Layout rules), so check with the user (user, 2026-11-06).
- [ ] A stack row hard to read under the preview (5d's mid-combat shot: "Triggered ability: Bilbo… (yours)" dark on dark); check on a live puzzle first.
- [ ] Replay polish: neutral wording ("Large Bear attacks", not "Your Large Bear attacks"); "View in replay" per decision (needs a decision-to-beat map); the hover preview shows the text face while its image loads; keyboard inspection of cards, separate from casting.
- [ ] Accessibility goals from docs/design-system.md (user, 2026-12-03): a cue beyond colour for each card state, and reflow at 200% zoom.
- [ ] The opponent's untapped lands (and hand count) beside the top bar's notice, as in `docs/mockups/play-actions.html` state 1 (user, 2026-11-10); matters in phase 2.
- [ ] `wtp puzzles` minors: string-sorted IDs (TST-1000 < TST-999); stale files unwarned; an all-skipped run exits 0; a non-atomic ID map write; a helper reply missing `fingerprint` or `held_up` raises a KeyError.
- [ ] Helper test gaps (batch: every forge-helper commit runs the Maven hook): `blockKeyIgnoresWhichLandIsTapped` has no no-override control; `onCast` with a pending opponent trigger; `aCastWhoseTargetsWereAskedRecordsNone` passes with the feature absent; two block declarations.
- [ ] Known Forge limits (turn-only haste and the opponent's cast lock over-credit; scaled reductions, crew pumps, other hosts' reducers; M2-M6, incl. the `own_side` comma): documented in [forge-helper/NOTES.md](../forge-helper/NOTES.md); all fail safe.

## After phase 1

- Opponent spells and tricks, and playing around what open mana represents: the goal of phase 2. It also covers opponent permanents that read their own library and other opponent discards.
- AI "why" explanations, labeled as AI reasoning and checked against human-graded examples first. The user keeps it here: very hard, and the core comes first. An explanation must never invent a reason for a doubtful expert play.
- More sets as 17Lands publishes replay data; importing a user's own Arena logs.
- **Backlog idea (user, 2026-11-01): big-board stalls as a puzzle class** (8 or more creatures a side; alpha-strike math). Today `too_many_options` rejects any turn with 13 or more able attackers and `too_slow` can drop slow big boards. It would need a replay-mode shortcut that validates only the expert's real attack, and a higher option cap.
- **Backlog idea (user, 2026-10-28): puzzles from pro gameplay videos** (e.g. LSV's Vintage Cube videos), parked until the site is live. Blocked on written permission from the creator, recorded in compliance.md with what's allowed, before any code; a new data source, so check compliance.md and the source's terms. Cheaper first step: ask whether the creator publishes decklists or game logs. Details: [archive](roadmap-archive.md).
