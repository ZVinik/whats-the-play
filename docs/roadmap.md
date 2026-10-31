# What's the Play? — roadmap

The living plan and to-do list. The design itself lives in the [spec](superpowers/specs/2026-10-23-whats-the-play-design.md); this file says what is built, what comes next, and what has been deferred. Update it whenever a plan starts or lands.

## Phase 1 plans

| # | Plan | Status | Built from (spec sections) |
|---|---|---|---|
| 1 | **Importer and candidate finder** (Python): download 17Lands and Scryfall data, find turns where the opponent is provably tapped out | **Done**: [plan](superpowers/plans/2026-10-23-plan-1-importer-and-candidates.md), merged 2026-10-26 (PR #1); [fixes](superpowers/plans/2026-10-26-plan-1-fixes.md) 2026-10-26. HOB: 24,229 candidates (6,733 simple), after dropping lost games (47,918 turns) | Replay data; Offline pipeline step 1; Puzzle selection 1, 2, 6 |
| 2 | **Forge Java helper**: load a position, list legal actions, build the whole turn's graph, choose the opponent's blocks; JSON lines over stdin/stdout | **Done**, merged 2026-10-26 (PR #2) (final review, graph explorer and a Limited-grinder review of six stress graphs: no wrong lines or outcomes): [plan](superpowers/plans/2026-10-26-plan-2-forge-helper.md). HOB: 0 of 210 cards missing from Forge; a hand-built turn-3 position gave a complete 60-node graph (3.4 s to build, ~24 s verified across two processes) | Constraints (rules engine); Offline pipeline step 4 and the helper protocol; Puzzle selection 3; Opponent decisions; Risks (Forge nondeterminism); Left to the builder |
| 3a | **Simple turns, end to end**: starting positions for simple candidates (library rule, seeded), simultaneous triggers in the helper, the expert's line and real blocks, the real yield on a sample | **Done**, merged 2026-10-27 (PR #5; rulings and deferred minors in the PR's comment): [plan](superpowers/plans/2026-10-26-plan-3a-simple-turns.md). HOB sample of 50 simple candidates (seed 1, 228 s): **11 pinned**; every turn that reached Forge was pinned except one `too_large`. Rejected before Forge: `hidden_zone` 22, `counters` 14, `exile_unknown` 2. As the only reason: `counters` 14, `hidden_zone` 7 | Offline pipeline steps 3–5; Puzzle selection 3, 7; Opponent decisions |
| 3b | **History rebuild**: replay each game from turn 1 so the starting position has tokens, counters, Auras and Equipment and what they're on, Saga chapters, the Orc Army, graveyards and exile; extends 3a to the non-simple candidates | **Done**, merged 2026-10-28 (PR #6). HOB yield (seed 1): 32 of 50 simple turns pinned (3a: 11); 16 of 50 of all candidates: [plan](superpowers/plans/2026-10-27-plan-3b-history-rebuild.md). User decisions 2026-10-27: Forge replays every turn, both sides; up to 8 consistent histories carried, rejected only if they differ at the puzzle turn; the puzzle starts before a Saga's chapter trigger; graveyards hold every known card, milled unknowns are hidden and reject only when a usable card reads them; decisions over sampled cards (look-at-top, scry) keep the turn and are marked not compared, with the card the expert provably took always among the options | Replay data (what can still be recovered); Offline pipeline step 2; Risks |
| 3c | **Evidence**: land profiles, logged triggers, later turns (horizon 2), the plays held up graded (`held_up`; Task 9, replacing the mana-left-up grade), removal pairing measured | Tasks 1-8b done (branch plan-3c), final review next: [plan](superpowers/plans/2026-10-28-plan-3c-evidence.md). HOB yield (seed 1, user-audited 2026-10-30): **19 of 50 all candidates pinned** (3b: 16), simple 32 of 50 (unchanged); no pin lost. The three new pins came from the mana left up (Task 2), a logged trigger (Task 4) and a trigger count (Task 4b). Still open: 3 `ambiguous`, 5 `ambiguous_history`, 1 `too_many_histories`; 7 of these 12 are a +1/+1 counter target, 4 a mill target or graveyard, 1 an Equipment attachment, 0 removal pairing. The mana left up (Task 6c, since replaced by the plays held up) was graded on 0 pins: no pinned turn shows an expert play on the opponent's next turn. Task 8b (spells whose target makes them affordable) left every count and pin unchanged; three pinned turns gained the missing plays in their graphs (user-checked). Time: 114 s per turn on all candidates (3b: 47), 30 min wall for 50 at `--jobs 6`; one turn is 1,310 s of it | Puzzle selection 4, 5; the open questions at the end of the spec |
| 3d | **"Real decision" signal**: distinct sensible lines from the graph, Forge's AI against the expert | Not started; planned after 3c | Puzzle selection 4, 5 |
| 4 | **Puzzle file, annotation, and website**: puzzle format, difference notes, select and publish, the static site | Not started; needs plan 3 | Offline pipeline steps 6–8; Front end; Board and interaction; Reveal; Comparison; Costs |

## Plan 3 outlines (agreed 2026-10-26)

Plan 3 is split four ways. Each detailed plan is written just before it starts, because 3b and 3c build on 3a's position format and matcher and on its measured yield.

- **3a** (planned): above. Ends with the yield on a HOB sample; the user decides the next sample size and which reject reason to work on first.
- **3b, history rebuild.** Replay from turn 1 using each turn's casts, the ability log, deaths and board diffs. Check the rebuilt board against every recorded board, drop the game at the first mismatch, and drop it where two consistent histories give different positions. Covers 3a's position gaps too (mulligans, graveyards, exile, Adventures, mill) and the helper's Orcrist "choose a creature type". Decisions it needs from the user: the Saga question (start before the chapter trigger, or skip such turns); how much of a graveyard to rebuild. Waits on: 3a's yield, and which gaps cost the most.
  - **Goal (user, 2026-10-27): win back as many of 3a's rejects as possible.** On 3a's 50-turn HOB sample, counters touch 29 turns (the only reason for 14), and hidden zones reject 22.
  - **The 22 hidden-zone rejects, split three ways.** Turns can count in more than one group.
    - **The expert's graveyard:** touches 18 turns and is the only reason for 5. 3b rebuilds the graveyard.
    - **Mill:** touches 14. Two cases:
      - The expert mills during the puzzle turn. That only mills sampled library cards, which are already labeled simulated, and the graveyard isn't compared. So it can probably be allowed once the graveyard is rebuilt.
      - Mill on an earlier turn left unknown cards in the graveyard and an uncertain library. Recover what later evidence pins down, and reject the rest.
    - **Reading the opponent's hand or library:** touches 5, the only reason for 3. Not 3b's job: the opponent's hidden cards are placeholders until phase 2 (spec, Phase 2 and beyond).
  - **One card dominates.** Master's Councillors (a common that mills and counts graveyards) is on 11 of the 22, so the graveyard rebuild plus mill during the turn is the biggest single win.
- **3c, evidence.** Later turns as evidence for unrecorded choices; logged triggers; proving the killed lists' order, then pairing removal spells with deaths; the plays held up graded. Decisions it needs from the user: whether matching may span the next opponent turn (answered: 2 turns after the puzzle turn, user, 2026-10-28). Waits on: 3a's matcher, 3b's rebuild, and enough pinned turns to judge.
  - **What 3b changes (planned 2026-10-27):**
    - **Later turns as evidence is half done.** 3b carries up to 8 consistent histories and lets later turns before the puzzle turn kill the ones that stop fitting. That settles earlier hidden state, such as where a counter or an Equipment went. What remains for 3c is using turns *after* the puzzle turn to settle the puzzle turn's own unrecorded choices (the two Enchanted River's Grasp targets in the spec's example). It can reuse 3b's replay of a turn against its record (`replay_turn`), which already handles opponent turns.
    - **Pairing removal with deaths shrinks.** In the history, Forge's record check already decides which removal hit what wherever only one pairing fits the recorded board. On the puzzle turn, 3a's end-state match does the same. Proving the killed lists' order is needed only for what neither settles; measure how often that is before building it.
    - **Logged triggers as evidence (added 2026-10-27).** 3b checks logged activations but uses logged triggers only to reject ambiguous texts. Requiring each logged trigger to have fired on the line settles same-turn order questions: in 3b's measurement, whether Lakeshore Apothecary was cast before Bilbo's combat loot (and got its counter) was an `ambiguous_history` that the turn's logged trigger proves. Trigger texts need the same careful matching as activations (equal, never contained).
    - **Counter targets (measured 2026-10-28).** All 3 puzzle-turn `ambiguous` rejects in 3b's 50 all-candidate sample are one unrecorded choice: which creature got a +1/+1 counter (Meager Meal, Long Lake Nuisance's enters trigger, Bilbo Baggins, Burglar). So are 2 of the 7 `ambiguous_history` rejects: a Goblin Army's count, a Crude Bent Blade attachment. Later-turn evidence should settle the ones where the creature fights again.
      - A fallback is waiting on the user's decision until 3c measures that: pin the turn and leave the counter target ungraded.
      - The trade-off: more puzzles, but the target is often the turn's most interesting choice.
    - **Use 3b's measurements:** which `ambiguous_history` rejects (by `differs`) later turns could settle, and the yield after 3b, decide where 3c starts.
- **3d, "real decision" signal.** A "real decision" signal from the graph (distinct sensible lines, Forge's AI against the expert). Decisions it needs from the user: how strict "real decision" is, by hand-checking a sample. Waits on: 3c, and enough pinned turns to judge.
  - **What 3b changes (planned 2026-10-27):**
    - **The "real decision" signal has a new input.** Decisions in a verdict's `uncompared` (choices over sampled cards, such as look-at-top or scry) are never graded, so they don't count toward a turn being a real decision.
  - **From 3c (user, 2026-10-30): revisit the counter-target fallback here.** The fallback would pin a turn and leave its +1/+1 counter target ungraded. 3c left 7 of its 12 open HOB turns on a counter target, but only the 4 open on the puzzle turn itself could use the fallback: an open counter in an earlier history would make the starting position a guess. The counter target is often the turn's most interesting choice, so the "real decision" signal decides whether the rest of such a turn is worth a puzzle.

## To do

### Before or during plan 2
- [x] Write plan 2 and get it approved. Decide the executor: one subagent per task (suggested) or inline.
- [x] Set up Forge from the official Card-Forge repository at a pinned release, built from source (CLAUDE.md). Needs a JDK and Maven; ask before the large downloads.
- [ ] Check Forge's card coverage for FRA when its replay data is published.

### After plan 2's last task, before merging it
- [x] A rough local graph explorer for spot-checking real turns: one HTML page that reads the JSON from the `graph` command and shows the board as text, the options as clickable rows, back and forward, and why a turn was rejected. Text only (`textContent`, no images), never deployed, and not the start of plan 4's front end.

### Plan 3's list (from plan 2)
- [ ] Build `Position` JSON (forge-helper/README.md) from the rebuilt history; plan 2 only hand-wrote one. The expert's unknown library needs placeholder cards: an empty one loses the game to any draw (Recruit did, in the hand-check).
- [ ] Use the `blocks` command and `block_overrides` for the opponent's real blocks. Forge's AI declined trades the real opponent made (Attercop blocking a 2/2), so its seeded blocks are only a default.
- [ ] Tune `max_nodes` (default 5000). Measured: a 33-node test graph took ~0.5 s (~15 ms per replay, every node a full replay from the root); real HOB turn-3 positions took 3.4 s for 60 nodes and 4.7 s for 81. Starting the helper costs ~6.5 s per process, so batch many positions per process rather than calling `build_graph` once per position.
- [ ] HOB cards missing from Forge: none (`python -m wtp forge-coverage --set HOB`: 0 of 210).
- [ ] **Library rule (user decision 2026-10-26):** the expert's library order is fixed and identical on every line. 17Lands `cards_drawn` lists the turn's draws in draw order (checked on HOB: 99.5%): the first is the draw-step card, already in the start hand, and the rest are the library's known top, in order, which every line gets whenever in the turn it draws. Only draws deeper than the expert's real ones are sampled, with an explicit seed, from decklist cards not yet seen, and the sample is identical across lines. The library's *contents* are known exactly: the decklist minus every card seen so far (hand, battlefield, graveyard, exile, cast). Only the order below the known top is sampled. Searches (Wood Elves, Troop of Ponies) need the real contents: plan 2's hand-checks used an all-`Wastes` library, so Wood Elves found no Forest there.
- [ ] **Placeholders:** the `Wastes` placeholders used in plan 2's hand-check are playable lands for the expert. A draw before the land drop would give a fake "play Wastes" option, which is why the library rule above replaces them.
- [x] **User decision:** end states that differ only in which land is left untapped stay distinct (payments are real choices). 3c grades the plays the expert held up going into the opponent's turn (`held_up`, `held_unpriced`, `held_detail` `determined` or `proven`), not the colours and amount of mana (user, 2026-10-30; the 2026-10-28 "only when the opponent's next turn proves it" rule is superseded). Payment is never graded. Plan 4 shows the rest as ungraded.
- [ ] **Tuning note:** the client timeout (600 s, `pipeline/src/wtp/forge.py`) and `max_nodes` are coupled. At ~57 ms per node and growing with depth, a near-cap graph can time out as `helper_died` instead of `too_large`. Tune them together.
- [ ] **Graph explorer:** the explorer must check `status` before reading `nodes[root]` (a rejected root gives `nodes: []`).
- [x] **Simultaneous triggers:** the helper enumerates the order of the expert's simultaneous triggers as a `trigger_order` choice (`EnumeratingController.orderSimultaneousSa`).
- [x] **Unsupported choice:** Orcrist's "choose a creature type" trigger is `unsupported`, so any graph where an equipped creature can hit the player fails. Add a named-choice handler.
- [ ] **AI blocks in the graph:** the AI's blocks show in node state only when the expert has a play after blockers; otherwise they are visible only in the end state. Puzzles that explain combat need them recorded on the combat edge.
- [ ] **Pointless options:** legal no-op choices (re-equipping onto the same creature, a kicked spell with no targets) inflate graphs. Puzzle selection should ignore them, or the helper drops them.
- [ ] **Graph size:** pre-merge stress positions built 52–464 nodes in 20–46 s verified; one modal-heavy board hit `too_large` at 5000 nodes after 349 s.

### Open questions plan 3 must settle (spec, end of "Left to the builder")
- [ ] **Order within each list (critical, measured 2026-10-26):** 17Lands' per-turn lists are in game-log order (spec, Replay data: 98–99.7% on HOB). Use it: the order of spells within a category (two creatures, two instants) is known, not "timing not recorded". Prove the killed lists' order (turns with several removal spells where only one spell–victim pairing is legal, such as a power restriction), then pair removal spells with deaths in list order to recover targets. Exile, bounce and non-lethal effects stay unrecorded.
  - **Measured in 3c (user decision 2026-10-30: stays here, not built):** removal pairing is the open choice in none of the 12 HOB turns 3c leaves open (a Limited-specialist check of each).
- [x] Use later turns as evidence for unrecorded choices (Aura targets, counter placement). Done in 3c: up to 2 turns after the puzzle turn (`fits_later`), for the puzzle turn's outcomes and `ambiguous_history` roots, and, in Task 9's `settle_mana`, to tell apart the plays held up when the ends differ: graded only when the next turn shows a held play and the expert could not have gained mana (or cheapened a cast) there, else `ungraded:<why>`.
- [ ] A real "real decision" signal from Forge's turn graph; the importer's "two decisions" barely filters.
- [ ] Decisions before the main phase (Saga chapter triggers) and unrecorded state (Equipment, counters, Aura attachments, graveyard contents).

### Deferred from plan 1 (safe, but they cost candidates or tidiness)
- [ ] Free-spell check covers only cards whose expansion is the set code (not bonus-sheet cards).
- [ ] Duplicate Scryfall full names: the last entry wins.
- [x] A Treasure is counted from both card text and its logged trigger, so the non-land mana bound runs high. Fixed in plan-1-fixes: the logged ability is the record when present.
- [ ] A mana token (not a Treasure) created and gone within one turn would be missed.
- [ ] Empty-hand opponents: any mention of drawing counts as a possible draw. Measured 2026-10-26: costs 194 of 24,423 HOB candidates (0.8%, 1 simple), so it stays (user decision 2026-10-26).
- [ ] A lock from a permanent flashed in on the expert's previous turn is seen only through its logged trigger.
- [ ] Code tidying: the `Funnel` wrapper, a duplicated `_REMINDER` pattern, the unpinned `setuptools` build requirement.

### From plan 3c
- [ ] **One slow, fruitless later-turn check.** `07faa424…:5:1` turn 6 spends 2,170 s in later turns and every version dies there (`later_turns:none`), 40% of the all-candidates sample's compute. The outcome cap (Task 8a, at most `MAX_HISTORIES` outcomes) doesn't catch it, since the turn has fewer outcomes than that. Measured (2026-10-30): 6 outcomes, 2 ends each. Four of them each spend ~500 s in `fits_later` and die on user turn 7's `other_spells`: the opponent cast Magnificent End on the expert's turn, which no replayed line reproduces, so each replay searches the whole doomed turn first. Cause found the same day: the helper priced spells before targets, so Magnificent End's "{3} less if it targets a tapped creature" was never offered for 2 mana. Plan 3c Task 8b fixed it. Re-measured after 8b: the turn now reaches user turn 7 with Magnificent End offered, but that turn is `too_large` (`later_turns:too_large@user7`), 1,310 s, still unsettled. The 500-turn projection is ~15 h summed, ~3 h wall at `--jobs 6`.
- [ ] **`expert-lines --turns`:** run a chosen list of turns, so a change is re-checked on the turns it can touch (docs/workflow.md, "Full sample runs only at gates"). Until then a scratch wrapper replaces `cli._sample_turns`.
- [ ] **Flash creatures cast on the other player's turn are in no cast list** (docs/pipeline-notes.md). Such turns fail the record check as `no_match`: yield, not correctness. Recover them from the board diff and the logged enters trigger if a set leans on flash.
- [ ] **Trigger counts (Task 4b), documented limits:** a copied trigger credits whatever card Forge names as its source; delayed and reflexive triggers credit the host card. Iron Hills Blacksmith's untargeted Axe trigger is double-logged on ~1% of turns; both examples seen were cast with Pinecone Strike the same turn and show no Axe at end of turn (open question; costs yield as `trigger_unfired`). Re-measure per-text surplus on each new set.

### From plan 3b's final review
- [ ] Replay gives no player priority while their own spell or trigger is on the stack, so a true ordering (a response to one's own spell) can be unreachable and the game drops (forge-helper/README.md, Replay mode).
- [ ] Random effects in replay (discard at random, coin flips) are decided by Forge's seeded RNG, a silent guess: reject them by name or enumerate them.
- [x] When several logged ability texts fit, the first-sorted one is taken; matching the label's `ability` text instead would win back yield. Fixed in Task 5 of plan 3c.
- [ ] RF3 vs RF4: a card sampled for an unproven origin is hidden on reaching the graveyard, which costs yield.
- [ ] history.py imports private helpers (`_is_land`, `_front`, `_identities`, `_name`) and is large: make them public and split it when plan 4 touches these files. In the same pass, untangle `rebuild_game`: its ~120-line turn loop ends through a `dead` flag and nested `break`s; a per-turn function that stops with a private exception carrying the `Rebuilt` reads top to bottom (design review, 2026-10-29).
- [ ] Positions and views travel through history.py, position.py and cli.py as untyped dicts, with the schema only in forge-helper/README.md. `TypedDict`s for the top level (players, zones, a card) would let pyright catch key typos. No runtime cost; can be adopted gradually (design review, 2026-10-29).
- [ ] A mandatory search whose only candidates are hidden placeholders finds nothing. Very rare, but the kept position can lack a card.
- [ ] Opponent permanents that read their own library, and opponent-discard wordings beyond Task 9a's rules: phase 2.
- [ ] A dangling `exiled_with` link is dropped on reload, as Forge's own loader drops it. So the 4 Forge cards that read who exiled a card (Evelyn the Covetous, Gonti, Haldan, Shared Fate) would lose that silently. None is in HOB; reject them by name when a set brings one.
- [ ] Phased-out battlefield cards are skipped by the export's checks (`checkSaved`, unsaved chosen state). A phased-out `exiled_with` host gives a mismatch (yield only).
- [ ] Sampled cards milled during the puzzle turn can turn on card-type graveyard readers (delirium, descend: "card types among"). Count-only readers stay exact. Reject card-type readers in a line that mills sampled cards when a set with them arrives (user, 2026-10-28: keep mill simulated otherwise).
- [ ] A forced choice before the main phase (echo, an upkeep "may" trigger, upkeep scry): when every line consistent with the record takes the same choice, treat it as already resolved (not graded; the puzzle starts at the first main-phase decision), otherwise reject it as ambiguous. It needs plan 4 to show the resolved step. HOB's samples show 0 `upkeep_decision` rejects.
- [ ] "The Ring tempts you" rejects every later turn. Forge's GameState saves `numringtemptedyou` and `IsRingBearer`, so carry both in Position, test the round trip, and drop the reject in a Ring set.
- [ ] Discard wordings that over-reject: "that player discards" and "defending player discards" on combat-damage triggers, and "whenever you cycle or discard" triggers.
- [ ] `_uncompared` marks a whole decision if any option names a guessed card. Grade it when the record shows the chosen option names only known cards (e.g. Raise Dead with a known target).

### Data
- [ ] **Multi-face layouts to verify before trusting them** (plan 3a's `VERIFIED_LAYOUTS`, starting with Adventure only). For each one, check how 17Lands names each face in casts and on the battlefield, and pin Forge's side with a test, before adding it:
  - *Secrets of Strixhaven* (SOS): prepare.
  - *Marvel Super Heroes*: transforming cards with a creature on both sides. The face a permanent is on must be compared, never just the card.
  - Split and modal double-faced cards, from whichever set first brings them.
- [ ] Run the pipeline on Reality Fracture (FRA) as soon as 17Lands publishes its replay data (`python -m wtp fetch --set FRA` reports when it isn't out yet). Newer sets matter more to users than HOB.

## After phase 1 (spec, "Phase 2 and beyond")
- Opponent spells and tricks, and playing around what open mana represents: the goal of phase 2.
- AI "why" explanations, labeled as AI reasoning and checked against human-graded examples first.
- More sets as 17Lands publishes replay data; importing a user's own Arena logs.
- An optional on-demand Forge service, only if the graph size cap rejects too many good turns.
- **Backlog idea (user, 2026-10-28): puzzles from pro gameplay videos**, e.g. LSV's Vintage Cube videos. An expert line with commentary on why would make very good puzzles. Parked until the website is live: a working site makes the pitch to the creator easier.
  - **Blocked on permission first.**
    - YouTube's terms forbid downloading or scraping videos except through its own features.
    - The videos are the creator's copyrighted work.
    - So this needs written permission from the creator (LSV / the channel owner). Record it in docs/compliance.md, with what's allowed (e.g. extracting game states only, crediting and linking the video), before any code.
    - It is also a new data source, so CLAUDE.md's rule applies: check compliance.md and the source's current terms.
  - **Technical questions, once allowed:**
    - Reading board states from video frames (MTGO or Arena UI; OCR or card-image matching): a large, error-prone step. "Never guess silently" means every unreadable frame drops the turn.
    - Hidden information: the player's own hand is visible, but the opponent's isn't, as in 17Lands data.
    - Cube is a different card pool. Forge coverage of the cube list must be checked (`forge-coverage`), and cube is not a 17Lands set, so the 17Lands-specific parts (the record format, the expert filter) don't apply.
    - The record would be the video itself: the full action order is visible, which settles 3c-style ambiguities (counter targets, cast order) that 17Lands can't.
  - **Cheaper first step:** ask the creator. Some publish decklists or game logs (MTGO `.log` or replay files) that would avoid video parsing entirely.
