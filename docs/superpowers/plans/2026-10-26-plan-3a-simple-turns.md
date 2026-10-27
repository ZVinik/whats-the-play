# Plan 3a: simple turns, end to end — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For the importer's *simple* candidates (no tokens, noncreature permanents, counters or amass before the turn), build the Forge starting position, build the turn graph, find the expert's line and the opponent's real blocks, and measure the real yield on a seeded sample.

**Architecture:** A new `position.py` turns a candidate turn into helper Position JSON (the library rule, seeded), and rejects turns whose position would hide a zone that matters. A new `matching.py` walks a graph (plain dicts, no Forge) and finds the lines consistent with the recorded turn. A new `lines.py` drives the helper: one graph with the AI's blocks to find where the real combat starts, the `blocks` command for the block assignments the data allows, a graph per block hypothesis, then the pinned-or-rejected verdict. The Java helper gains one choice: the order of the expert's simultaneous triggers.

**Tech Stack:** Python 3 (stdlib only), pytest; Java 21 + Forge 2.0.15, TestNG.

**Spec:** [docs/superpowers/specs/2026-10-23-whats-the-play-design.md](../specs/2026-10-23-whats-the-play-design.md): Offline pipeline steps 3–5, Puzzle selection 3 and 7, Opponent decisions. Roadmap: [docs/roadmap.md](../../roadmap.md), plan 3a.

## Global Constraints

- No set code in source (`test_no_set_code_in_source` enforces it). Tests use synthetic fixtures (set `TST`) and never read `data/`.
- Anything random takes an explicit seed: the same game, turn and seed give a byte-identical position.
- Use a turn only if it is very clear what happened: if consistent lines reach different end positions, reject the turn.
- Library rule (user decision 2026-10-26): the expert's library contents are the decklist minus every card seen so far; this turn's draws after the draw-step card (`cards_drawn[1:]`) are the known top, in order; everything below is shuffled from a seeded random stream.
- Forge runs only offline. Downloaded data is parsed, never executed.
- The Java helper stays GPL-3.0-or-later with SPDX headers.
- **Multi-face cards are matched by face, never guessed** (user decisions 2026-10-26). Multi-face mechanics recur in every set, so they are handled generally, never rejected wholesale. 17Lands gives each face its own card row (checked on HOB: all 17 Adventure cards have one row per half) and names a cast by the face cast. Forge's cast labels carry the face too (Task 2), so casts, land plays, attackers and the end-of-turn board compare face names directly. `card_identity` (the whole card, via `OracleDb.get`) is used only where a source doesn't record the face: the decklist, the library, and cards on an adventure.
- **Only verified layouts are trusted.** A multi-face card whose Scryfall `layout` isn't in `VERIFIED_LAYOUTS` (`{"adventure"}` to start) rejects the turn as `layout:<name>`. A layout joins the set only when a test pins its Forge side and real data confirms its 17Lands naming. A new set's new mechanic is then rejected by name, never matched wrongly.
- Reuse what exists: `start_board`, `board_at_end`, `zone_diff`, `user_creature_tapped`, `opponent_creature_tapped`, `rebuild_notes`, `Lookups`, `ForgeHelper.request`, `build_graph`.

## Review Focus

1. **Duplicate cards** (two Grizzly Bears, one attacked and one didn't): matching compares names as multisets, never sets.
2. **A turn with no attack** while creatures could attack: the empty attackers option must match, and no `blocks` call is made.
3. **The expert casts a spell in the declare-attackers step, before blocks** (a pump, or removal on a would-be blocker): the real blocks must still be found for that line.
6. **Multi-face cards:** an Adventure card's creature half and its adventure half never match each other's casts. A card on an adventure can be cast from exile. A card of an unverified layout (split, transform, modal double-faced, or anything a new set adds) rejects the turn by name.
4. **The helper fails mid-batch** (`too_large`, `unsupported`, `helper_died`): the turn gets that reason, a dead helper is restarted, and the batch goes on.
5. **Determinism:** the same seed gives the same position, and the known top of the library keeps the draw order.
7. **Mana payment isn't recorded:** two lines that differ only in which lands paid reach different fingerprints but must not make the turn ambiguous.
8. **The AI's blocks never reach a pinned line:** a line counts only if its block declaration got a block override consistent with the recorded blocks.

---

### Task 1: Enumerate the order of the expert's simultaneous triggers

**Files:**
- Modify: `forge-helper/src/main/java/wtp/helper/EnumeratingController.java` (`orderSimultaneousSa`, ~line 726)
- Test: `forge-helper/src/test/java/wtp/helper/GraphTest.java`
- Modify: `forge-helper/README.md` (Combat choices list → a "Trigger order" line), `docs/roadmap.md` (tick the simultaneous-triggers item)

**Interfaces:**
- Produces: choice kind `trigger_order`, label `{"order":[{"card":<id>,"text":<trigger text>}, ...]}`, one option per permutation; identical triggers collapse through `pick`'s ID-free dedup.

- [ ] **Step 1: Write the failing tests** in `GraphTest`:
  - `twoDifferentTriggersGiveAnOrderChoice`: expert has Steppe Lynx and Plated Geopede on the battlefield and a Forest in hand. The graph is `complete`, and some node has `kind` `trigger_order` with 2 options.
  - `twoIdenticalTriggersGiveNoOrderChoice`: two Steppe Lynx instead. The graph is `complete`, and no node has `kind` `trigger_order`.
- [ ] **Step 2: Run them; expect FAIL** (`unsupported`, reason `orderSimultaneousSa`).
  Run: `vendor/maven/bin/mvn -q -f forge-helper/pom.xml test -Dtest=GraphTest`
- [ ] **Step 3: Implement.** If `activePlayerSAs.size() > 1`, return `pick("trigger_order", permutations(activePlayerSAs), label)`, where the label lists each ability's host card ID and `toString()` text in order. Keep the one-trigger case as it is. Update the Javadoc to say why: the order is a real choice when it changes the result.
- [ ] **Step 4: Run the whole helper suite; expect PASS** (`ControllerCoverageTest` included).
- [ ] **Step 5: Commit** — `feat(helper): enumerate the order of the expert's simultaneous triggers`

### Task 2: Build the starting position

**Files:**
- Create: `pipeline/src/wtp/position.py`
- Modify: `pipeline/src/wtp/replay.py` (`GameMeta.mulligans: int` from `num_mulligans`; default `0` when the cell is empty)
- Modify: `pipeline/src/wtp/oracle.py`: `OracleCard.layout` (Scryfall's `layout`) and `faces: tuple[str, ...]`.
- Modify: `forge-helper/src/main/java/wtp/helper/EnumeratingController.java`: `cast` labels gain `"face"`, the name of the card state the spell is cast from (Forge's `sa.getCardStateName()`, resolved to that state's name). Test in `GraphTest`: `castLabelNamesTheAdventureFace`.
- Modify: `forge-helper/src/main/java/wtp/helper/Position.java` and `forge-helper/README.md`: two card flags. `"back_face": true` loads a battlefield card on its back face (Forge's state line `|Transformed`, or `|Modal` for a modal double-faced card; Java picks it from the card). `"on_adventure": true` puts an exiled card on an adventure (`|OnAdventure`), so its creature half is castable.
- Test: `pipeline/tests/test_position.py`, `pipeline/tests/test_replay.py`, `forge-helper/src/test/java/wtp/helper/PositionTest.java`

**Interfaces:**
- Consumes: `start_board`, `user_creature_tapped`, `opponent_creature_tapped`, `turn_order`, `Lookups`.
- Produces:
  - `VERIFIED_LAYOUTS = frozenset({"adventure"})`.
  - `card_identity(name: str, lk: Lookups) -> str`: the whole card's Scryfall name for any face name, or the name itself when Scryfall doesn't know it (tokens).
  - `library_contents(game: Game, n: int, lk: Lookups) -> Counter[str] | None`: the expert's library as user turn `n` begins, by card identity: the deck minus the copies of each card known to have left the library. It is None if any count would go negative.
    - The recorded draws miss cards. The opponent's turns have only a draw count, and a land fetched onto the battlefield (Wood Elves) isn't a tutor. The independent review measured it on HOB: 23% of turns start with a card that the opening hand plus the recorded draws and tutors don't explain.
    - So the copies of a card out of the library are the larger of two counts:
      - **recorded:** the opening hand, plus every `cards_drawn` and `cards_tutored` before this turn, plus this turn's `cards_drawn[0]`;
      - **observed:** the most copies ever seen out of the library at once. For each earlier end-of-turn snapshot and this turn's start, that is the copies in hand plus on the battlefield, plus the copies cast as instants or sorceries up to then.
    - Both are lower bounds, so the larger is the better one. A card that left unseen and was never seen again still counts as in the library. That only affects sampled draws and searches.
    - `observed_exceeds_recorded(game, n, lk) -> bool` reports when the observed count wins, for Task 6's measurement.
  - `position_gap(game: Game, n: int, lk: Lookups) -> str | None`: why the position can't be built faithfully, or None.
  - `build_position(game: Game, n: int, lk: Lookups, seed: int) -> dict`: Position JSON as in `forge-helper/README.md`.

`position_gap` reasons, checked in this order:
- `layout:<name>`: any card in the game so far, or in the expert's deck, has more than one face and a layout outside `VERIFIED_LAYOUTS`.
- `mulligan`: `game.meta.mulligans > 0`. The `opening_hand` column always holds 7 cards (measured on HOB: every mulligan game, 1,807 of 20,000 rows), so the cards put on the bottom are unknown.
- `library_mismatch`: `library_contents` is None, or doesn't hold this turn's known top.
- `hidden_zone`: the position starts with empty graveyards and placeholder opponent cards, so reject when either is in play:
  - the oracle text of any card the expert can use this turn (start hand, known top, both battlefields) matches `graveyard|\bmill|(?:opponent's|player's|their) (?:hand|library)`;
  - or any card cast or played earlier in the game, by either side, mentions `\bmill`.
- `exile_unknown`: a battlefield card's text has both `exile` and `until` (the exiled card's link to it isn't recorded; 3b).
- `counters`: the oracle text of any card cast or played earlier in the game, by either side, or of any permanent on either battlefield, mentions `counter`. Spells that put counters are mostly not in the ability log (Troll Negotiations on HOB: 311 casts unlogged, 76 logged), so `rebuild_notes`' "simple" misses them, and the end state can't see counters. Over-rejecting is fine; 3b rebuilds counters.
- `lingering_effect`: the text of any card cast or activated earlier in the game matches `next turn|exile the top card`. Impulse draws castable "until the end of your next turn" and "until your next turn" restrictions outlive their source, and the position can't show them.
- `upkeep_trigger`: the text of any permanent on either battlefield matches `beginning of (?:your |each |each player's )?upkeep|draw step`. The position starts in the first main phase, so those triggers would never happen.

`build_position` details:
- `turn` is `turn_order(meta, "user", n)`. The expert's `life` and the opponent's `life` come from the previous turn's end. `lands_played` is 0.
- The expert's hand is `start_board().user_hand`.
- The expert's battlefield is lands (untapped) and creatures, with `tapped` from `user_creature_tapped` and `sick` false.
- The opponent's battlefield is lands (tapped) and creatures, with `tapped` from `opponent_creature_tapped`.
- The opponent's `hand_count` is the previous turn's `eot_oppo_cards_in_hand`. Their `library_count` is 20 (placeholders, which only a card `hidden_zone` rejects could see).
- The expert's library is the known top in draw order, then the rest of `library_contents` with the known top removed, `sorted` by name and shuffled by `random.Random(f"{seed}:{game.meta.key}:{n}")`.
- Forge gets each card's front-face name (`card_identity(...).split(" // ")[0]`). A battlefield card that 17Lands names by a later face gets `back_face`.
- The expert's exile holds the cards on an adventure, with `on_adventure`. That is every card the expert cast earlier in the game under its Adventure half's name, minus one copy for each later cast of the same card under any other face.
- Card `id`s count up from 1 in that order: hand, battlefield, exile, library, then the opponent's cards.

- [ ] **Step 1: Write the failing tests** with the conftest builders:
  - `test_mulligans_are_parsed`.
  - `test_library_is_deck_minus_seen_cards`.
  - `test_library_mismatch_when_a_card_is_seen_twice_too_often`.
  - `test_known_top_is_this_turns_later_draws_in_order`.
  - `test_same_seed_same_position` and `test_other_seed_other_order` (Review Focus 5).
  - `test_creature_tapped_states_carry_over`.
  - `test_opponent_lands_are_tapped`.
  - `test_gap_reasons`, parametrized over each reason, plus a clean game that returns None.
  - `test_fetched_land_counts_as_out_of_library`: a Forest that enters the battlefield with no recorded draw or tutor isn't in the library.
  - `test_card_identity_resolves_every_face`: front, back, adventure half, split half, and an unknown token name.
  - `test_unverified_layout_rejects_by_name`: a TST `modal_dfc` card in the deck gives `layout:modal_dfc`.
  - `test_adventure_cast_earlier_waits_in_exile` and `test_adventure_later_cast_as_creature_leaves_exile`.
  - `test_back_face_permanent_loads_on_its_back_face`: Python sets the flag.
  - Java `PositionTest`: `onAdventureCardIsCastableFromExile` (the graph root offers casting it) and `backFaceFlagTransformsTheCard` (the view shows the back face's name).
- [ ] **Step 2: Run; expect FAIL** (`ModuleNotFoundError: wtp.position`).
  Run: `.venv/Scripts/python -m pytest pipeline/tests/test_position.py pipeline/tests/test_replay.py -q`, and the helper's `PositionTest`
- [ ] **Step 3: Implement** `GameMeta.mulligans`, the two Position flags, and `position.py`. The module docstring says why each gap rejects rather than guesses (3b rebuilds these zones).
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): build Forge starting positions for simple turns`

### Task 3: Match graph lines against the recorded turn

**Files:**
- Create: `pipeline/src/wtp/matching.py`
- Test: `pipeline/tests/test_matching.py` (hand-written graph dicts, no Forge)

**Interfaces:**
- Produces:
  - `Recorded`, frozen: `lands`, `creatures`, `noncreatures`, `spells` (each `tuple[str, ...]` in list order), `attackers`, `blocked`, `blocking` (sorted face-name tuples), `end: EndState`.
  - `EndState`, frozen: `user_hand`, `user_battlefield`, `oppo_battlefield` (sorted face-name tuples: a back-face permanent counts as its back face), `user_life`, `oppo_life`, `oppo_hand_count` (ints).
  - `recorded_turn(game: Game, n: int, lk: Lookups) -> Recorded`.
  - `end_state(view: dict, lk: Lookups) -> EndState`: from a helper view. Hidden opponent cards count toward `oppo_hand_count`.
  - `Outcome`, frozen: what a pinned line must agree on, with the unrecorded mana payment left out. It is the `EndState`, plus each permanent's state other than a land's `tapped`: face name, `tapped` for non-lands, `counters`, the face name of what it's attached to, power and toughness. Lists are sorted multisets. `outcome(view: dict) -> Outcome`.
  - `Line`, frozen: `outcome: Outcome`, `path: tuple[int, ...]`, `checkpoint: tuple[int, ...] | None` (the path to this line's block declaration).
  - `Match`, frozen: `lines: tuple[Line, ...]` (the first path for each distinct `(outcome, checkpoint)`) and `checkpoints: tuple[tuple[int, ...], ...]`.
  - `match_lines(graph: dict, rec: Recorded, lk: Lookups) -> Match`.

Algorithm (it is the part the tests don't fully determine):
- Depth-first from the root, carrying a progress tuple: how far into `lands`, `creatures`, `noncreatures` and `spells` the line is, whether the attack has happened, and the line's checkpoint. Memoize visited `(node id, progress)`.
- A `cast` option is named by its label's `face`; other options' card IDs are named from the node's `state` (the view names a permanent by its current face).
  - A `play_land` must be next in `lands`.
  - A `cast` must be next in exactly one of the three cast lists, which advances it. Otherwise the option is pruned.
  - An `attackers` option's names (as a sorted multiset) must equal `rec.attackers`.
  - `activate` and the other choice kinds are free.
- At an `end` node, the line matches when every list is used up, the attack has happened (or `rec.attackers` is empty and the line had no attack), and `end_state(state) == rec.end`.
- **Checkpoint:** after a matching, non-empty attack, the first option on the line whose child is past the declare-attackers step: a node whose `phase` is neither `COMBAT_DECLARE_ATTACKERS` nor earlier, or the `end`. The path through that option is the checkpoint. Attack triggers (a target, an exert confirm, a `trigger_order`), a pass with something still on the stack, and casts in that step all stay before it. So a line that casts a spell before blocks gets its own checkpoint (and its own fingerprint at the block declaration).

- [ ] **Step 1: Write the failing tests:**
  - `test_single_line_matches`.
  - `test_cast_out_of_recorded_order_is_pruned`.
  - `test_adventure_half_matches_only_its_own_face` (Review Focus 6): with both halves still to come, casting the creature face advances only `creatures`, and casting the adventure face advances only `spells`.
  - `test_duplicate_names_compare_as_multisets` (Review Focus 1).
  - `test_no_attack_matches_empty_attackers_option` (Review Focus 2).
  - `test_end_state_mismatch_gives_no_match`.
  - `test_two_lines_two_outcomes_both_reported`.
  - `test_checkpoint_extends_through_declare_attackers_pass`.
  - `test_checkpoint_waits_for_an_attack_trigger_target`: a target choice after the attack, then pass, gives one checkpoint ending at that pass.
  - `test_payment_variants_share_one_outcome` (Review Focus 7): two lines that tap different lands give two fingerprints but one `Outcome`.
  - `test_cast_before_blocks_gets_its_own_checkpoint` (Review Focus 3): an instant cast in the declare-attackers step, then pass, gives a second checkpoint whose path includes the cast.
  - `test_memo_keeps_a_diamond_graph_linear`: 30 stacked two-way splits that merge again finish fast, with one end.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement `matching.py`.**
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): match graph lines against the recorded turn`

### Task 4: Find the expert's line and the real blocks

**Files:**
- Create: `pipeline/src/wtp/lines.py`
- Test: `pipeline/tests/test_lines.py` (a stub object with `request(cmd, **fields)` returning canned replies)

**Interfaces:**
- Consumes: `build_position`, `position_gap`, `recorded_turn`, `match_lines`, `ForgeHelper.request`, `HelperError`.
- Produces:
  - `MAX_HYPOTHESES = 16`.
  - `Verdict`, frozen: `reason` (`"pinned"` or a reject reason), `outcome` (or None), `path`, `block_overrides: dict`, `nodes: int`, `root_options: int`. `path` is one representative line. The puzzle grades decisions against every line with that outcome, and unrecorded timing is labeled as such (spec, Timing), so the representative carries no weight.
  - `expert_line(helper, position: dict, rec: Recorded, seed: int, max_nodes: int) -> Verdict`.

Steps inside `expert_line`:
1. Build the graph with no overrides (the AI's blocks). If the status isn't `complete`, return `too_large`, or `unsupported:<reason>`.
2. `match_lines`. If `rec.attackers` is empty, this graph is final: go to step 6. If no line has a checkpoint, return `no_match`.
3. For each checkpoint, run `blocks` with its path. A `HelperError` there becomes the turn's reason, `blocks:<code>`. Keep the assignments whose blocked attackers and blockers, as name multisets, equal `rec.blocked` and `rec.blocking`. Group them by the reply's `fingerprint`, and remember each checkpoint's fingerprint. Drop fingerprints left with none. If none remain, return `no_consistent_blocks`.
4. Hypotheses: a line passes through only one block declaration, so hypothesis k uses the k-th consistent assignment at every fingerprint at once (the first, when a fingerprint has fewer than k). That gives as many graphs as the longest list, not their product. If that is more than `MAX_HYPOTHESES`, return `too_many_block_hypotheses`.
5. For each hypothesis, build the graph with it as `block_overrides` and run `match_lines`. A line counts only if its checkpoint's fingerprint has an override in that hypothesis (Review Focus 8). The step-1 graph's lines don't count: their blocks are the AI's.
6. Gather the counted lines' outcomes:
   - none: `no_match`;
   - two or more distinct outcomes: `ambiguous`;
   - exactly one: `pinned`, with that outcome, one of its paths, and the overrides of the graph it came from.

- [ ] **Step 1: Write the failing tests:**
  - `test_pinned_without_attack_makes_no_blocks_call`.
  - `test_pinned_with_attack_uses_the_consistent_block`.
  - `test_ambiguous_when_two_outcomes_match`.
  - `test_lines_with_unoverridden_blocks_do_not_count` (Review Focus 8).
  - `test_hypotheses_zip_not_product`: two fingerprints with 3 assignments each make 3 graphs.
  - `test_blocks_error_becomes_the_reason` and `test_attack_recorded_but_unreachable_is_no_match`.
  - `test_no_consistent_blocks`.
  - `test_too_many_block_hypotheses`.
  - `test_graph_status_becomes_the_reason` (`too_large`, `unsupported:chooseSomeType`).
  - `test_unfollowable_line_is_no_match` (Review Focus 3).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement `lines.py`.**
- [ ] **Step 4: Run the full suite; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): find the expert's line and the opponent's real blocks`

### Task 5: The `expert-lines` command and its funnel

**Files:**
- Modify: `pipeline/src/wtp/cli.py`, `pipeline/src/wtp/paths.py` (`expert_lines_dir(data_dir)`)
- Test: `pipeline/tests/test_cli.py`, `pipeline/tests/test_forge.py` (one `WTP_FORGE=1` end-to-end test)

**Interfaces:**
- Modify: `forge-coverage` also lists the set's multi-face layouts and marks those outside `VERIFIED_LAYOUTS`, so a new set's new mechanic shows up before any run.
- Produces: `python -m wtp expert-lines --set SET --sample N --seed S --max-nodes M` (defaults: N 50, S 1, M 2000).
  - Reads `data/candidates/SET.jsonl` and keeps the simple ones (`rebuild_notes` empty).
  - Takes `random.Random(S).sample` of N of them, sorted by (game key, turn) first.
  - Streams the replay file once for those games.
  - Runs each turn through `position_gap`, then `expert_line`, with one long-lived `ForgeHelper`.
  - Verifies each pinned turn's final graph in one fresh process: `build_graph(..., verify=False)` with the same seed, `max_nodes` and `block_overrides`, compared with the long-lived helper's graph. A mismatch gives `nondeterministic`.
  - Writes `data/expert-lines/SET.jsonl`: one row per turn, with `game_key`, `turn`, `seed`, `reason`, `position`, `block_overrides`, `end`, `path`, `nodes`, `root_options` and `seconds`.
  - Writes `data/expert-lines/SET-funnel.json`: counts per reason, plus total seconds.
  - Prints the funnel.
- On `HelperError("helper_died")` the turn gets `helper_died`, a new helper starts, and the run goes on (Review Focus 4).

- [ ] **Step 1: Write the failing tests:**
  - `test_expert_lines_samples_simple_candidates_deterministically`: stubbed helper, TST data dir.
  - `test_dead_helper_is_restarted`.
  - `test_real_helper_pins_a_synthetic_turn` (`WTP_FORGE=1`): a TST game whose expert plays a Forest, casts Grizzly Bears and attacks with an older Grizzly Bears into an empty board. Its verdict is `pinned`.
  - `test_real_helper_token_names_match` (`WTP_FORGE=1`): a turn that makes a token (the 17Lands token row's name against Forge's in-game token name) is `pinned`, not `no_match`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite, and the `WTP_FORGE=1` test; expect PASS.**
- [ ] **Step 5: Commit** — `feat(pipeline): expert-lines command with a yield funnel`

### Task 6: Measure the yield on HOB

**Files:** `docs/roadmap.md`, the spec's Replay data section (the funnel line), memory.

- [ ] **Step 1:** `python -m wtp expert-lines --set HOB --sample 50 --seed 1` (in the background). Record the funnel and the seconds per turn.
- [ ] **Step 2: Stop and report to the user:**
  - the funnel;
  - the time a 500-turn run would take;
  - the three largest reject reasons, with one example turn each (`wtp show` plus a graph-explorer file);
  - how often `observed_exceeds_recorded` held, and how often `too_large` hit the 2,000-node cap.

  The user decides the next sample size, and which reason to work on first. Two thresholds force the stop regardless: `library_mismatch` above 1% means a data assumption is wrong, so stop and investigate; `unsupported` reasons are listed by name.
- [ ] **Step 3:** Write the numbers into the roadmap's plan 3a row and the spec's Replay data section.
- [ ] **Step 4: Commit** — `docs: plan 3a yield on HOB`
