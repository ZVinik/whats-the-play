# Puzzle file (format 1)

`pipeline/src/wtp/puzzle.py` writes one JSON file per puzzle; the site reads them. Both sides test against this.

```json
{"format": 1, "id": "TST-001", "seed": 1, "root": 0,
 "expert_path": [0, 2, 1], "uncompared": [], "held_up": [], "held_detail": "determined",
 "held_unpriced": [],
 "cards": {"Grizzly Bears": {"names": ["Grizzly Bears"],
                             "faces": ["https://cards.scryfall.io/normal/front/..."],
                             "large": ["https://cards.scryfall.io/large/front/..."],
                             "power": ["2"], "toughness": ["2"]}},
 "nodes": [{"id": 0, "kind": "priority", "phase": "MAIN1", "state": {"...": "trimmed view"},
            "options": [{"index": 0, "label": {"action": "cast", "card": 12, "face": "Shock"}, "child": 1}]}]}
```

- `nodes` are the graph's nodes, minus `path` and `fingerprint`. Node and option order is kept. An option carries `fired` as the helper gave it (`[{"player", "card"}, ...]` plus `"token": true`, in firing order, the triggers that fired after that choice), left off when empty; the site lists them in "What happened". An option may also carry `blocks` and `targets`, as the helper gave them (forge-helper/README.md, Firings): `blocks` is `{"<attackerId>": [blockerIds...]}`, the opponent's block declaration made after that choice (an unblocked attacker maps to `[]`), and `targets` the card IDs or player strings of the spell cast on that edge whose targets Forge chose without asking. The IDs are those of the node's own `state`. A non-priority node whose options all carry the same first firing gets `source`, that firing (`{"player", "card"}`, plus `"token": true`): the trigger the choice belongs to.
- `state` is the helper's view (forge-helper/README.md, View) with three changes:
  - Each player's `library` becomes `library_count`, plus a `library` holding only the cards some option label of that node names, such as a look-at-top choice.
  - Card `abilities` are dropped, except on cards whose name has no `cards` entry (tokens the oracle lacks), which render as text cards and need their rules text.
  - Everything else is kept: `exile`, `graveyard` contents, `pool`, `lands_played`, `command`, `stack`, `combat`, and every card's `tapped`, `sick`, `counters`, `attached_to`, `damage`, `keywords`, `sampled`.
- `uncompared`, `held_up`, `held_detail` and `held_unpriced` come from the row unchanged. `uncompared` holds positions in `expert_path`; the choice at each is ungraded by the site (its own row, paired with the same choice on the user's line) and ignored by the grader. `held_up` is the held plays as text, or null when the pipeline didn't grade them.
- `timing` comes after `uncompared`: `{"<position>": [slots]}`. It maps a position in `expert_path` (a cast or activation) to the steps of the turn the play fits in on every line that fits the record, from `main1`, `before_blocks`, `blocks`, `first_strike`, `after_damage`, `main2`, `end`. The site flags a play the user made in a step outside that set, and compares nothing within it. A position missing from it (a land, or a play no step is proven for) is not checked; a row without it reads as `{}`.
- `guessed` comes after `held_unpriced` (`wtp puzzles` and `wtp grade` then put the grade fields between them), only when the row's `detail` starts with `counter_fallback`: `["counter_target"]`. The pipeline couldn't tell which creature the expert's +1/+1 counter went on, pinned the first line and left that decision ungraded (`uncompared`), so the end board's counter is a guess and the site says so. Not the same as a decision's `guessed` (hidden-card picks).
- `grade` (1 to 5) and `grade_why` (the reasons, as text) come after `held_unpriced`, written by `wtp puzzles` and `wtp grade` (pipeline/src/wtp/grade.py). The grade only screens and ranks candidates; the difficulty tag the site publishes is the user's review grade, not this.
- A non-priority node may carry `alike`, `[[optionIndex, ...], ...]`: groups of options (by their `index`) that differ only by cards alike in every way but name, so a player has no real choice between them. Left off when empty.
- `index.json` is `[{"id", "grade"}]`, with `grade` null for a file that has none.
- An `end` node may carry `"held": [plays as text]`, which is what the user holds up if their line ends there. A missing `held` means not computed. It may also carry `held_unpriced`, the plays that couldn't be priced. The builder never writes either.
- `cards` is built from the trimmed views (so an unnamed library card's name never reaches the file), keyed by the view name, once per name. A Forge token's name is looked up as `matching.view_name` gives it ("Soldier Token" -> "Soldier"), but keyed by the view's own name. Names the oracle lacks are omitted. `names`, `power` and `toughness` are per face in oracle order; `faces`/`large` are per face when the faces have their own `image_uris` (transform, modal DFC), otherwise the one top-level image (adventure, split, flip). The board picks the face whose name the view shows. `land` is `true` on an entry whose shown face is a land (the oracle `type_line` split on " // " lines up with the faces), omitted otherwise; the site ignores a tapped land when comparing end boards. `keywords` is Scryfall's printed keywords (the view can't tell printed from granted, so the site shows only granted ones); `mana` is the mana-ability lines ("{T}: Add ...", reminder parentheses removed) of all faces, `[]` when none, since Forge asks about payment only when the ways to pay differ; `costs` is the mana cost per face; `instant` is per face, true when its type line part has Instant or the card has Flash. Files from before these fields lack them. Images are `oracle_cards` printings, so the art may be a reprint's rather than the puzzle set's.
- No 17Lands identifier appears: not `game_key`, not a draft or match ID. `state.turn` is the game's own turn number and stays.
- The opponent's hidden cards are `{"id", "hidden": true}` and the expert's unrevealed library never appears by name.
