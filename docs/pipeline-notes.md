# Pipeline notes

Rules and measured facts the pipeline relies on that aren't obvious from the code. Plan status lives in [roadmap.md](roadmap.md); the design in the [spec](superpowers/specs/2026-10-23-whats-the-play-design.md); Forge internals in [forge-helper/NOTES.md](../forge-helper/NOTES.md).

## Card mechanics (user rules)

- **Never reject a mechanic wholesale** (for example, all Adventures). Multi-face mechanics recur in every set (SOS prepare, Marvel Super Heroes transforms with a creature on both sides), so handle them generally.
- **Match by face wherever the data records it.** 17Lands gives each face its own card row and names a cast by the face cast; Forge's cast labels carry `face`. Use the whole card's identity (any face → full card via OracleDb) only where a source records no face: the decklist, the library, cards on an adventure.
- **Trust only verified layouts.** A layout joins `VERIFIED_LAYOUTS` only after a Forge test pins it and real 17Lands data confirms its naming. Until then a turn with that layout is rejected by name (`layout:<name>`), never matched wrongly. The roadmap's Data list tracks layouts still to verify.
- **Art cards never appear anywhere.** `art_series`, `front_card`, `vanguard`, `scheme`, `planar` and `emblem` entries are dropped when the oracle data loads. Tokens stay. (Scryfall's oracle file lists art-series entries before some real cards, e.g. Smaug, Most Decrepit Old Bird.)
- **Reject rather than guess, but measure what each rule costs.** Count every rejection reason, then win back what's possible.
- **`too_slow` is wall-clock** (user, 2026-11-01): a game past `--game-seconds` (default 1800) of wall time is rejected, with the rest of its turns. Near the budget it isn't reproducible: a slower machine or a busier `--jobs` run drops games a faster one finishes, so compare `too_slow` counts only between runs on the same load. Its rows carry the record's `board` (`[expert, opponent]` creatures) to show whether it drops big boards; if it passes ~1% of a sample or clusters on big boards, find the slow decision type before raising the budget.
- **Changelings** are every creature type for anthems and costs. Only a "choose a creature type" option list ignores them, using the deck's non-changeling types.

## User rulings on puzzle selection

- Lands are proven tapped net of other mana. An empty-hand opponent with no use for open mana counts as tapped out; the empty-hand draw clause stays (costs 0.8%).
- Tap effects are assumed to hit the other player's creatures, pinned only with one creature held all turn. Crewable Vehicles are rejected. Conditional taplands count as untapped.
- The expert's Treasures and mana filters are payment choices in the graph. Signets and filters pay for held plays like any other source.
- Drop turns from games the expert lost, and any where the expert loses within 3 turns of the puzzle turn.
- Decisions over sampled cards (look at top, scry, surveil) keep the turn, are marked `uncompared` and are never graded; the card the expert provably took is always among the options. Expert cards proven by the end check lose `sampled`.
- The only mana ever graded is what the expert held up: the plays they kept castable going into the opponent's turn (`held_up`), not whether they cast them (user, 2026-10-30, replacing the colours-and-amount rule). A play counts at the cheapest it could cost there (target-conditioned reductions, X = the largest affordable), conditions the opponent's turn could meet count as met, activated abilities count, and convoke, improvise and delve are priced from the end-of-turn board. Plays the helper can't price are `held_unpriced`, never silently dropped. Ends holding the same plays are one group (`determined`); several are told apart only by a held play the expert made on the opponent's next turn (`proven`), and not when they gained mana there. Mid-turn payment is never graded.
- If the expert really drew a card, Forge draws the same card; for lines the expert didn't take, an unknown top of the library is sampled with a seed.

## 17Lands data (measured on HOB, 2026-10-26/27)

Re-check these on each new set (FRA first) before trusting them there.

- **Order.** Per-turn lists are in game-log order: `cards_drawn` 99.5% (the first card is the draw step's), `creatures_cast` 98%, instants 99.4%, `non_creatures_cast` 99.7%. The killed lists are likely in order too, but unproven.
- **Draws and the library.** `opening_hand` always lists 7 cards, even after a mulligan, so bottomed cards are unknown. Opponent turns have only a draw count (`cards_drawn_or_tutored`). A land fetched onto the battlefield (Wood Elves) isn't recorded as a tutor, so the library count also uses cards observed in play.
- **Cast lists and names.** The three cast lists never share a card. A cast Adventure is named by its adventure half and logged as an instant or sorcery. Each face of a multi-face card has its own row in `cards.csv`.
- **Logs.** Spells that put counters are mostly not in the ability log (Troll Negotiations: 311 casts unlogged, 76 logged). `abilities.csv` writes mana symbols as `{oT}`/`{o2oB}` and logs basic lands' mana abilities (IDs 1001–1005). Activations are logged (equip appears 4,509 times in 3,000 HOB expert games), and ability columns are split per player. Mana spent includes mana paid into mana filters.
- **Trigger log counts (2026-10-30, first 40,000 HOB games).** A trigger is almost always logged once per firing. Where the firings are visible (enters triggers vs casts of an owning card; "each turn" triggers vs copies on the battlefield), the log exceeds them with no re-entry effect in sight on 212 of ~108,000 enters turns and 51 of ~35,000 each-turn turns (~0.2%). Per text, nearly every rate is at or below ~0.2%, targeted or not. The outliers: Iron Hills Stalwart's two-target "attach target Equipment … to up to one target creature" at 5.1% (not once per target, which would be near 100%), and two untargeted texts near 1%: Dáin's Company's "look at the top four … you may reveal" (0.97%) and Iron Hills Blacksmith's Axe (0.92%). Both Blacksmith examples looked at were cast with Pinecone Strike the same turn and show no Axe at end of turn (open question). Plan 3c Task 4b (user, 2026-10-30) counts firings: a text logged k times needs k, except a trigger with two or more targets, needed once; the ~1% texts are accepted risk. Re-measure on each new set.
- **Flash creatures on the other player's turn are in no cast list.** The other player's columns list only instants and sorceries, and the creature's owner's own turn doesn't list it either (Little Bear, Long-Bodied Grey Dog); its enters trigger is still logged. Such a turn fails the record check (`no_match`), so this costs yield, not correctness.
- **Other.** Absent turns are zero-filled. Deck columns use real commas.
- **Forge naming.** Forge names unnamed tokens "<Type> Token"; 17Lands names them "<Type>". `matching.view_name` strips the suffix.
