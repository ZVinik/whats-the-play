# What's the Play? — design

Date: 2026-10-23. Status: approved by the user 2026-10-23. What's built, what's next, and the to-do list: [docs/roadmap.md](../../roadmap.md).

## Intent

A free public website that trains Magic: The Gathering **Limited** players on in-turn decisions. Each day there is one puzzle: a real board state from a strong player's game, at the start of their turn. The user plays out the turn the way they would, then sees what the expert actually did, replayed on the same board, with every difference laid out.

**Training first, game second.** Success is the user understanding why the expert's turn differed from theirs, not a score. Phase 1 reveals *what* differed, factually; an AI-written "why" comes in a later phase.

## Goals (phase 1)

1. One puzzle per day, generated offline from 17Lands replay data. **The Hobbit (HOB)** is the launch set because its replay data is public. The pipeline must be **set-agnostic**: adding a set means pointing it at that set's replay file and card data, plus a Forge coverage check. **Reality Fracture (FRA)** is the next priority, as soon as 17Lands publishes its replay data (not yet public as of 2026-10-23). Newer sets matter more to users than HOB.
2. A board that looks and feels like MTG Arena (smooth motion, drag to cast, click to attack) but shows the information Magic Online does (full card images with rules text).
3. The user's turn is played under real rules: colored mana, targets, timing, keywords, card text. Only legal actions are possible.
4. The user's line is compared with the expert's **decision by decision** (see Comparison).
5. The reveal replays the expert's turn on the same board and lets the user switch between their turn and the expert's.
6. Running cost stays near zero regardless of traffic.

## Non-goals (phase 1)

- Opponent spells, abilities, and combat tricks. Puzzles use turns where the opponent is provably tapped out, so their only decisions are blocks and choices on their own triggered abilities (see Opponent decisions).
- AI explanations of the expert's reasoning.
- Accounts, streaks, leaderboards, or any server.
- Phones and touch screens. Desktop web browsers only; hover and drag interactions are assumed.
- Standard or constructed formats. Sets other than HOB at launch (but nothing HOB-specific may be hard-coded; see goal 1).
- Importing a user's own Arena games.

## Anti-goals (would make this a failure even if it works)

- Breaking any rule in [CLAUDE.md](../../../CLAUDE.md) / [docs/compliance.md](../../compliance.md) (Wizards Fan Content Policy, Scryfall, 17Lands CC BY 4.0, Forge GPL-3.0, Arena). In particular: the site is always free with no gated access, shows the Wizards disclaimer on every page, and never alters artist/copyright lines on card images.
- Allowing an action the real rules wouldn't, or blocking one they would. A trainer that teaches illegal plays teaches wrong habits.
- Presenting simulated information (sampled library cards, AI replies) as if it were what really happened.
- Grading luck instead of decisions.
- Costs that grow with the number of users.

## Constraints

- **Data:** 17Lands public replay data, HOB Premier Draft, licensed CC BY 4.0 (`replay_data_public.HOB.PremierDraft.csv.gz`, 179 MB compressed, 323,114 games). Replay data isn't available for the newest set, which is why HOB is the starting set. Checked on the real file 2026-10-23 (see Replay data below): it is a **per-turn summary**, not an ordered action log.
- **Rules engine:** Forge (GPL-3.0), offline only. Verified 2026-10-23: all 188 unique non-basic HOB cards have Forge scripts (Forge also has an FRA edition file; card coverage to be checked when FRA data arrives); Forge's puzzle-file / dev-mode state format can load an exact position including library order; `GameCopier` / `GameSimulator` exist for copying and simulating games; all randomness goes through `forge.util.MyRandom`, which accepts a seeded generator via `setRandom()`.
- **Card data and images:** Scryfall. Bulk data files for card data; full card images (not art crops) on the board.
- **Languages:** Python for the pipeline; a small Java helper for Forge (approved); TypeScript for the front end.
- **Budget:** one puzzle per day; hosting about $1/month.

## Replay data (what it does and doesn't record)

One row per game, about 2,400 columns. Cards are Arena IDs (`|`-separated), mapped to names with 17Lands' `cards.csv`; ability IDs map to rules text with 17Lands' `abilities.csv`.

**Recorded:** per game: rank, win-rate bucket, games-played bucket, on the play or draw, mulligans, opening hand, full deck list and sideboard, result. Per turn and side: cards drawn, lands played, creatures cast, other permanents cast, instants/sorceries cast, **abilities (activated and triggered, by ability ID)**, attackers, blockers, unblocked attackers, combat damage, creatures killed in and out of combat, mana spent; at end of turn: the user's full hand, the opponent's hand **count only**, both battlefields (lands, creatures, other permanents), both life totals.

**Not recorded:** the order of actions across categories (land before or after a spell; spells before or after combat), targets, resolution choices, mana payment, counters, attachments, tapped state, and anything that leaves the battlefield without being "killed" (exile, tokens disappearing).

**Order within each list (measured on HOB, 2026-10-26).** Each per-turn list is in game-log order, so the order *within* a category is recorded even though the order across categories is not. Ground truth: a card drawn mid-turn by a spell, then cast, comes after that spell. `cards_drawn`: the first card is the draw step's in 46,100 of 46,327 checkable turns (99.5%); `creatures_cast` 4,875 of 4,982 (98%); `user_instants_sorceries_cast` 1,332 of 1,340; `non_creatures_cast` 966 of 969. The killed lists are neither sorted by ID nor in battlefield order, so they are likely in log order too, but that is not yet proven.

**What can still be recovered:**
- **Removal targets** from board changes: compare each zone before and after the turn. Use the board diff, not the "killed" columns, which miss exile and tokens (spike example: Pinecone Strike exiled Front Porch Sentries, recorded as no kill). When several removal spells killed several creatures, the cast list's order paired with the killed list's order is evidence of which spell killed which, once the killed lists' order is proven (plan 3).
- **Resolution choices that move cards to hand** from the user's end-of-turn hand (spike example: the card taken by Boughside Wanderers).
- **Counters, tokens, Saga chapters, Treasures, Adventure cards in exile** by replaying the game's history from turn 1: the ability column logs triggers such as Ferocious (+1/+1 counter) and amass, so counts can be accumulated turn by turn.
- **Everything else** by the Forge consistency check in the pipeline: only lines whose results match the recorded summary count as the expert's.

Spike results (2026-10-23, throwaway code, outputs in `data/spike/`): 15,676 games meet the expert filter below; they contain **12,978 candidate turns** (opponent tapped out by estimate, simple board, at least two decisions). A hand review of 15 loosely filtered candidates found about 6 both pinned down and interesting; the user judged several others too obvious.

Importer funnel (2026-10-25, plan 1 pipeline, same file): **15,676** expert games; **38,093** candidate turns with the opponent *provably* tapped out (Puzzle selection 2), every creature's tapped state proven, and at least two decisions; **10,628** of them simple (no tokens, noncreature permanents, counters, or amass to rebuild), the figure comparable to the spike's, which also required a simple board.

Expert-line funnel (2026-10-27, plan 3a, seeded sample of 50 simple HOB candidates): **11 pinned** (expert's line and real blocks found, one outcome). Rejected before Forge: 22 for hidden zones (graveyards, the opponent's hand or library), 14 for counters, 2 for exile; 1 graph over 2,000 nodes. Every turn that reached Forge was pinned or too large: none was ambiguous or unmatched. Counters touch 29 of the 50 turns, so 3b's history rebuild is the main lever. 3.6 s per turn on average (20 s for a turn that reaches Forge).

Expert-line funnel after the history rebuild (2026-10-28, plan 3b Tasks 1-9a, the same seed):
- **The same 50 simple turns: 32 pinned.**
  - 10 of 3a's 11 pins are kept. The lost one is an opponent's look at unseen library cards on an earlier turn.
  - 22 of 3a's rejects are won back: 12 from hidden zones and 8 from counters among them.
  - Rejected: 4 hidden zones, 4 over 1,000 nodes, 3 ambiguous, 7 on helper limits (stack targets, a discard cost, announce X, `until`, block hypotheses, one unmatched).
- **50 of all candidate turns: 16 pinned.** The rest:
  - 7 `ambiguous_history`: two consistent histories differ in a counter, an attachment or a graveyard;
  - 7 over 1,000 nodes;
  - 5 exile-until-it-leaves (plan 3b Task 10);
  - and smaller reasons.
- **Time:** 17 s per turn simple-only, 37 s for all candidates. That makes a 500-turn run about 2.4 or 5.1 hours. The fixed cost per turn (rebuild plus a fresh-process check) is about 10 s.

Expert-line funnel after the evidence work (2026-10-30, plan 3c, the same seed and samples; every new pin hand-checked by the user):
- **The same 50 simple turns: 32 pinned**, the same 32 as 3b.
- **The same 50 of all candidate turns: 19 pinned** (3b: 16), and no 3b pin lost. The three new ones:
  - one from keeping the mana left up apart: a later Quarrel proves which land stayed untapped;
  - one from a logged trigger that must have fired;
  - one from a trigger logged twice, which proves a creature was cast before combat.
- **Still open: 12 turns** (3 `ambiguous`, 5 `ambiguous_history`, 1 `too_many_histories`): 7 a +1/+1 counter target, 4 a mill target or graveyard, 1 an Equipment attachment, none removal pairing.
- **The mana left up** was graded on no pinned turn: none shows an expert play on the opponent's next turn.
- **Spells whose target makes them affordable** (Magnificent End, Uneasy Partings) are offered since plan 3c Task 8b. No count or pin changed; three pinned turns' graphs gained the missing plays.
- **Time:** 114 s per turn for all candidates. Later-turn evidence costs most of it, and one turn alone takes 1,310 s.

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | **Precompute every line of the turn offline; serve a static site** that walks a precomputed graph of positions | No server, no per-user cost, exact legality, instant reveal. Hard part is the enumeration helper; turns whose graph would explode can't be used. | **Chosen** for phase 1. Puzzles are hand-selected so choices stay bounded. |
| B | A, plus an on-demand Forge service for positions off the graph | Never rejects a turn; but a Java service (1–2 GB RAM, slow cold start), two code paths, ~$10–25/month and rising with users | Not now. The graph format should not rule it out later. |
| — | Run Forge per user, no precompute | Simplest generator; cost and latency scale with users | Dropped: the user ruled out per-user compute cost. |
| — | Rules engine in the browser | No viable way to reimplement Magic's rules faithfully | Dropped. |

## How it works

### Offline pipeline (developer's machine, once per puzzle)

1. **Filter** (Python, streaming the gzipped CSV): keep expert games and candidate turns (see Puzzle selection). Exclude games the rebuilder can't handle.
2. **Rebuild history** (Python + Forge): replay each candidate game from turn 1 using the per-turn summaries, the ability/trigger log, and board diffs, so the puzzle's starting position includes counters, tokens, Saga chapters, Treasures, and cards in exile. At each turn, check the rebuilt board against the recorded end-of-turn board; drop the game at the first mismatch. **Use a game only if it is very clear what happened:** every reconstruction consistent with the data must produce the same starting position (same counters on the same creatures, same attachments, same tokens). If two consistent histories differ, drop the game rather than guess.
3. **Sample hidden information** (Python): build each library from the player's known deck list minus every card already seen (hand, battlefield, graveyard, exile). Positions the replay reveals (for example, the card drawn next turn was on top) are fixed; all other positions are shuffled with a seed stored in the puzzle. **Look-at-the-top effects the expert used:** the revealed cards include the card the expert actually took (seen joining their hand) plus sampled cards for the rest. The opponent's hand is sampled the same way for phase 2. Same seed means the same cards on every replay, Undo, retry, and for every user.
4. **Enumerate** (Java helper inside Forge): load the position; from the start of the turn, explore every legal decision the player can make through the **whole turn** (main phase, attacks, combat, second main phase, end of turn). Wherever the opponent must decide (blocks, choices on their own triggers), the graph has **one** reply per position (see Opponent decisions), so opponent decisions add depth, not branching. Output a graph of positions and decisions.
5. **Find the expert's line** (Python + Forge): keep the lines in the graph whose results match the recorded turn summary (cards played, attackers, blockers, deaths and other zone changes, damage, life totals, end-of-turn hand and battlefield, mana spent). This includes **reconstructing the opponent's real blocks**: try every block assignment consistent with the recorded blockers, blocked and unblocked attackers, deaths, damage, and life totals. If exactly one fits, or all that fit lead to the same position, those are the real blocks; if genuinely different assignments fit, reject the turn. If all matching lines agree on every judged decision, that is the expert's line. If they disagree on a judged decision, reject the turn (or, at the developer's discretion, mark that one decision "not recorded: not compared").
6. **Select** (Python + manual review): rank surviving turns by difficulty (see Puzzle selection); the developer picks the day's puzzle.
7. **Annotate** (Python): precompute, for every node, how the path to it differs from the expert's (see Comparison); attach factual difference notes.
8. **Publish**: write the puzzle file(s) into the static site and deploy.

The Python pipeline talks to the Java helper as a subprocess over stdin/stdout, one JSON object per line in each direction (the pattern used by an existing Forge "advisor"; reference only, see CLAUDE.md on Arena bot code). Process isolation keeps Forge crashes and memory out of Python.

### Front end (static)

- TypeScript; DOM + CSS animation; a light framework (builder's choice, see below). No game rules in the browser: each position in the puzzle file lists its legal decisions, and each drag or click moves to the next position.
- Hosted as static files (Cloudflare Pages or equivalent). Card images loaded from Scryfall's image servers.

### Board and interaction

Validated through clickable mockups (`.superpowers/brainstorm/`, latest `board-v5.html`):

- **Layout like Arena:** each side has lands in the back row (same-name lands piled with a count, e.g. "x3"; tapped lands rotated) and creatures in the front row facing the center line; avatar and life total at center; library and graveyard piles; the user's hand fanned along the bottom edge; the opponent's hand face down.
- **Cards are the full Scryfall card images** everywhere (MTGO-level information). A badge shows modified power/toughness only when it differs from the printed card. Hover shows a large preview.
- **Casting:** drag a card from hand onto the battlefield. As soon as the drag starts, the lands that will pay are highlighted (or the card is flagged red if it can't be paid for). Payment is automatic and color-aware.
- **Manual mana:** clicking a land taps it into a mana pool shown under the life total; clicking again untaps unspent mana. Spells spend pool mana first, then auto-tap the rest. The pool empties between steps.
- **Stack:** spells sit on a visible stack on the right as large cards, newest overlapping older ones (Arena style), until they resolve.
- **Targeting:** after casting a targeted spell, legal targets glow; clicking a target draws an animated arrow from the spell to it. Esc cancels and refunds mana.
- **Choices:** modes, "look at the top N and choose" effects (e.g. Boughside Wanderers), and other in-resolution choices get a choice dialog with the actual cards.
- **Combat:** a phase button advances (To Combat, Attack/No attacks, End turn); clicking creatures toggles them as attackers.
- **Phase bar:** always visible, highlighting the current step.
- **Opponent's blocks:** after attackers are declared, the opponent's blockers move into place with the same smooth animation, then combat damage resolves visibly.
- **Motion:** every card moves between zones with smooth animation (FLIP technique in the mockup); nothing jumps.
- **Lock in:** a prominent "Lock in my play" control, which pulses once the turn is complete; also available earlier.
- **Undo / Reset** during play.

### Reveal

- **Replay on the same board:** after Lock in, the board resets to the starting position and plays the expert's turn step by step with the same animations (stack, arrows, attacks). Controls replay either the expert's turn or the user's.
- **Comparison panel** below the board: one row per phase, the user's decisions beside the expert's as card chips, each row marked same / different / expert didn't do this, with a one-line **factual** note on each difference (e.g. "Expert attacked with Attercop only"). No reasoning text in phase 1.
- **Honesty labels:** anything sampled (library cards revealed by an effect) is labeled "simulated: unknown in the real game".

## Puzzle selection

A turn qualifies for phase 1 when:

1. It is the expert's turn, taken from the start of their first main phase. (Builder may decide whether untap/upkeep/draw are shown already resolved; they are not decision points in phase 1 unless a card makes them one, in which case skip the turn.)
2. **The opponent is provably tapped out.** Not an estimate: the opponent has no non-land mana sources usable on the expert's turn (no Treasures, mana creatures, or similar; a mana creature that arrived on their last turn is summoning sick, and a mana filter that costs mana to use doesn't count). Every one of their lands is proven tapped: mana spent on their previous turn, minus an upper bound on mana from anything but lands (Treasures used, mana abilities and triggers, mana permanents), covers what every land they had during that turn can make (including lands that left after paying; a land that entered tapped makes nothing, and one that only might have, such as "enters tapped unless you control an Equipment", counts as untapped); if that bound can't be computed (an untap or blink effect, an X amount), the turn is rejected. They spent no mana during the expert's turn, and they have no castable free spells or abilities: no free activated ability (including **crew**, since crewing to block is a decision beyond blocks; decided 2026-10-25), no cost reducer or flash granter with cards in hand (Radagast of Rhosgobel), and no card they could cast for free from exile. **Exception (decided 2026-10-25):** open mana is allowed when the opponent's hand is empty and nothing on the battlefield, in the graveyard, or in exile could use it, and nothing could draw them a card. Their only decisions during the turn are blocks and choices on their own triggered abilities. The puzzle covers the whole turn.

   **Tapped creatures (decided 2026-10-25).** The data records attacks but not other tapping, nor which creature a tap or "doesn't untap" effect hit. Such effects are assumed to hit the other player's creatures (the opponent's Enchanted River's Grasp is on the expert's creature, and the reverse); an effect that hits a player with exactly one creature pins that creature down as tapped, if that player had only that creature for the whole turn the effect happened in (and a lock Aura counts only while it is on the battlefield); otherwise the turn is rejected. Tap costs (a creature's own {T} ability, crew, convoke) make the payer's creatures unknown, and so do vigilance from anything but a creature's own keyword, untap effects, and blinks on the opponent's turn. Both players' creatures' tapped states are part of the starting position.
3. **Bounded choices:** about 10 or fewer meaningfully different decisions available at the start of the turn (after merging equivalent ones, such as which of two identical Forests to tap), and the full graph stays under a size cap set by the builder. **The graph must be complete:** every meaningful legal line is in it. Identical positions are merged, and empty choices (such as passing priority with nothing cast in each combat step) are collapsed, but no meaningful action is cut. A turn that can't be enumerated completely under the cap is rejected. The "outside this puzzle" message is only a safety net and should never appear in a selected puzzle.
4. **A real decision:** the turn has more than one reasonable line. Turns where only one sensible play exists ("nothing to do but cast Gollum") are rejected. Suggested signals: Forge's own AI chooses differently from the expert; the expert's line contains at least two non-forced decisions; several end positions are close in value.
5. **Varied difficulty:** puzzles get a difficulty tag, and the daily mix varies, with occasional easier puzzles (for example, choosing the right two-drop) between hard ones. Builder's choice of how difficulty is estimated and scheduled.
6. **Expert quality:** **diamond or mythic rank, and** a win-rate bucket of **0.60 or higher** over **100 or more games** (17Lands' average is about 56%).
7. The game's history rebuilds cleanly (step 2 of the pipeline) and the expert's line is pinned down (step 5).
8. No card in the position behaves incorrectly in Forge (checked during manual review).

## Comparison: "judge every decision"

Project principle: **every decision the user makes within the turn is compared with the expert's.** That includes:

- which cards are played or cast, and in what order where order changes the outcome
- land drop choice
- targets
- modes on modal spells
- choices during resolution (e.g. which card is taken from Boughside Wanderers' top four)
- which creatures attack
- mana payment, only when it changes the resulting position (e.g. which colors are left open)

Decisions are judged, not outcomes: sampled hidden cards never count for or against the user. The site shows per-phase same/different results; it does not lead with a numeric score. (A small "matched X of Y decisions" summary is acceptable, but understanding is the goal.)

**Matching rule.** Decisions are compared within each phase, matched by kind: land drop, each spell cast (then its targets, modes, and resolution choices), each ability activated, attackers. Anything one side did and the other didn't is shown as "only you" or "only the expert"; decisions are **never forced into a pairing**. Order counts only where it changed the outcome. Once positions differ, the notes say so, so a match after divergence is read in context.

**Timing.** Whether a spell was cast at all this turn is always compared. **When** it was cast (before or after combat, or in which order) is compared only when the data proves it: for example, a creature that attacked was cast before combat; a removal spell that cleared a blocker was cast before blocks. Otherwise timing is shown but labeled "timing not recorded: not compared".

**Whole turn.** The user plays the whole turn, sees the opponent's blocks and the combat result, and can then act in the second main phase. The reveal shows and compares the expert's whole turn.

## Opponent decisions (blocks)

The opponent is tapped out, so their only decisions are which creatures block (and how) and choices on their own triggered abilities (for example, choosing the target of Front Porch Sentries' death trigger).

- **Real when possible.** If the user's position matches the position the real game reached (same board, same attackers), the opponent does what they really did: blocks are reconstructed from the data (pipeline step 5), and trigger choices are inferred the same way.
- **Simulated otherwise.** Forge's AI decides, seeded so the same position always gets the same reply. The reveal labels these "simulated: the real game went differently".
- **One reply per position.** The graph stores a single opponent decision at each point, so blocks add steps, not branches.
- This is the first slice of phase 2's opponent machinery and should be built so phase 2 can extend it to spells and tricks.

## Phase 2 and beyond (shapes phase 1's data format, not built now)

- **Opponent spells and tricks.** Extend the block machinery (see Opponent decisions) to an opponent with open mana: real replies where the position matches the real game, seeded Forge AI elsewhere, always one reply per position. Needs a model of the opponent's unseen hand. The opponent's deck list isn't recorded, only cards they played, so the source of sampled opponent cards (cards seen so far plus set-wide play rates, an archetype model, or similar) is an open phase 2 question. In phase 1 the opponent's hand and library can be placeholders; turns where the user's line would reveal or mill opponent cards are skipped.
- **Playing around what the opponent "might be representing"**, the hardest and most skill-testing part of Magic, and **the goal of phase 2**. Example: the opponent has UU open, so the user should consider playing around a counterspell or something similar. This means puzzles where the opponent has open mana, and comparing whether the user's line respected the threats that mana represents (in the set's card pool), not just what the opponent actually held. Phase 1 deliberately avoids it.
- **AI "why" explanations**, labeled as AI reasoning; measured against human-graded examples before shipping.
- Later sets as 17Lands releases replay data; importing a user's own Arena logs.
- Optional on-demand Forge service (approach B) if the size cap rejects too many good turns.

## Costs

| Item | Cost |
|---|---|
| Static hosting (Cloudflare Pages free tier, unmetered static bandwidth) | $0 |
| Card images from Scryfall's servers | $0 |
| Puzzle generation (developer's PC, minutes to about an hour per puzzle) | about $0; can batch a week at a time |
| Domain (optional) | about $10–15/year |
| **Total** | **about $1/month** |

## Risks

- **Replay data is a summary** (confirmed). Mitigation: history rebuild plus the Forge consistency check; reject turns where the expert's line isn't pinned down. Risk that remains: interesting turns often hinge on unrecorded details (casting before or after combat, which creature got a pump spell), so the "real decision" and "pinned down" filters pull against each other. The spike suggests enough survive; the first build milestone should measure the real yield.
- **History rebuild errors** (a missed counter or token makes the starting position wrong). Mitigation: check the rebuilt board against the recorded board every turn; drop games at the first mismatch.
- **Forge card bugs.** A script existing doesn't mean it is correct. Mitigation: manual review per puzzle; prefer turns with well-tested card types.
- **Graph explosion.** Mitigation: selection criteria, merging equivalent positions, a hard size cap, and an "outside this puzzle" message if a user reaches an unmapped position.
- **Forge nondeterminism** beyond `MyRandom` (thread timing, unordered collections). Mitigation: generate twice and compare outputs.
- **Legal gray areas** (playable Magic under the Fan Content Policy; The Hobbit is licensed Tolkien IP). See [docs/compliance.md](../../compliance.md).

## Decided by the user

- Limited (not Standard); HOB first; more sets as replay data appears, Reality Fracture (FRA) next.
- Training first, game second; understanding over score.
- Front end, not a command-line tool; Arena feel with MTGO information; full card images.
- Real rules (rules engine), Forge or XMage; Forge chosen after verification.
- Phase 1 uses turns where the opponent can't respond with spells; responding to the opponent's possible cards is a later, necessary phase.
- The user plays the whole turn including post-combat; the opponent's blocks are handled in phase 1 (real when the position matches, otherwise Forge AI).
- Reconstruct the opponent's real blocks from what died, to keep more candidates.
- Use a game only if it is very clear what happened (every consistent history gives the same start).
- The opponent must be provably tapped out, not estimated.
- Hidden information: random order constrained by known positions; seeded.
- Judge every decision in the turn, including resolution choices.
- Use the opponent's real reply when the position matches the real game.
- Public website; precompute offline, one puzzle per day; no per-user compute.
- Free for now, as long as running costs stay reasonable.
- Small Java helper is acceptable.
- Approach A; only select turns where choices stay bounded: challenging, but no more than about 10 initial decisions.
- Comparison never forces decisions into a pairing.
- The reveal shows the expert's whole turn.
- Desktop web only.
- No Arena logs and no expert lines from video coverage as sources.
- Expert filter: diamond or mythic, and a 60%+ win rate over 100+ games.
- Look-at-the-top effects show the card the expert actually took plus sampled cards.
- Counters (e.g. Nasty Little Rabbit) and Goblin Armies must be handled, not excluded.
- Reject turns where the play is obvious; vary difficulty, with occasional easier puzzles.
- (2026-10-25) Prove the opponent's lands tapped net of other mana rather than rejecting any turn with non-land mana; an opponent with an empty hand and no way to use open mana counts as tapped out.
- (2026-10-25) Tap effects are assumed to hit the other player's creatures; with exactly one creature, that creature is known to be the one hit.
- (2026-10-25) Reject turns where the opponent could crew a Vehicle, rather than modeling crew-to-block; treat a conditionally tapped land as untapped rather than rejecting the turn.
- (2026-10-25) Build a better "real decision" signal in plan 3, not in the importer.

## Claude's calls (check these)

- Factual difference notes only in phase 1; reasoning text deferred.
- Python talks to the Java helper over a stdin/stdout JSON-lines subprocess rather than JPype.
- Merging equivalent positions (including mana payment that leaves the same lands untapped) is how the graph stays small; mana payment is only judged when it changes the position.
- The "challenging" heuristic suggestion (Forge AI disagrees with the expert; at least two non-forced decisions).
- A small "matched X of Y" summary is allowed but not emphasized.
- Static hosting on Cloudflare Pages.
- The graph must be complete for meaningful actions; turns that can't be fully enumerated are rejected rather than pruned.
- The expert's line is found by matching graph lines against the recorded summary; ambiguous judged decisions reject the turn by default.
- The history rebuild replays from turn 1 and drops a game at the first board mismatch.
- Spell timing (before or after combat) is compared only when the data proves it.
- Block reconstruction: several consistent assignments that lead to the same position count as clear; genuinely different ones reject the turn.
- Opponent hand and library are placeholders in phase 1; turns where the user's line would reveal or mill opponent cards are skipped.

## Left to the builder

- Front-end framework (Svelte or React) and build tooling.
- Exact puzzle file schema, chunking, and compression.
- Canonicalization rules for merging positions, and the graph size cap.
- Java helper internals and its JSON message protocol.
- How difficulty is estimated and how the daily mix is scheduled.
- Puzzle archive and navigation (e.g. browsing past days).
- Visual polish of life totals, phase markers, and choice dialogs.
- **Use later turns as evidence (decided in plan 3c).** Steps 2 and 5 check a turn only against its own summary, but the turns that follow often settle choices the data doesn't record. Example (HOB game `bfdbcb84…`, user turn 8): the expert cast two Enchanted River's Grasp, and the targets are unrecorded. On the next opponent turn, Goblin Army survived (so it wasn't a target, since a Grasp would have removed its counters and killed it), Ravening Warg stayed home, and only one of the two other attackers could have been untapped by Little Bear. That narrows the targets to a few candidates. Requiring later turns to be consistent too could pin down more expert lines and earlier hidden state (such as where a +1/+1 counter went), so more turns survive. The cost: matching spans several turns, including opponent turns that Forge must replay without knowing the opponent's hand. Decided (user, 2026-10-28) and built in plan 3c: up to 2 turns after the puzzle turn, the opponent's next turn and the expert's next, for the puzzle turn's outcomes, ambiguous histories and the mana left up. Evidence only removes hypotheses, and a kill counts only if it is attributable to how the versions differ.
- **Open question for plan 3: a real "real decision" signal (decided 2026-10-25 to build it there).** The importer's "at least two decisions" (lands played + spells cast + attackers) barely filters: in HOB, 38% of candidates are a land plus one spell with no attack, and 39% are turn 3 or earlier. Plan 3 has Forge and the full turn graph, so it can count the meaningfully different choices directly (distinct castable spells, real land choices, attacks into untapped blockers), and should reject turns where only one line is sensible.
- **Open question for plan 3: decisions before the main phase.** Saga chapters trigger at the start of the precombat main phase, often with targets (The Mountain-king's Return, chapter II): that is an expert decision before the puzzle starts. Either start the puzzle before the trigger or skip such turns (Puzzle selection 1). Unrecorded state that changes the right play must also be rebuilt or the turn dropped: Equipment attachments, where +1/+1 counters went, which creature an Aura is on, and graveyard contents (graveyard-size payoffs, flashback, graveyard-targeting effects).
