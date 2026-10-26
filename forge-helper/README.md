# forge-helper

A small Java program that runs inside the [Forge](https://github.com/Card-Forge/forge) rules engine and
answers JSON-lines requests on stdin/stdout. The offline Python pipeline uses it to load game positions
and enumerate decisions. It runs only on the developer's machine, never on the public site.

## License

GPL-3.0-or-later, because it links against Forge (GPL-3.0). See [LICENSE](LICENSE); keep this notice and the
`SPDX-License-Identifier: GPL-3.0-or-later` file headers wherever the code is shared.

## Setup

Needs JDK 21 and the repo's `.venv`. From the repo root:

    bash forge-helper/setup-forge.sh

This installs a pinned Maven into `vendor/maven`, shallow-clones Forge `forge-2.0.15` (commit-checked)
into `vendor/forge`, and builds it into `~/.m2`. It downloads several hundred MB and takes a while.
`vendor/` is gitignored.

## Build, test, run

    vendor/maven/bin/mvn -f forge-helper/pom.xml test
    vendor/maven/bin/mvn -f forge-helper/pom.xml package -DskipTests
    cd vendor/forge/forge-gui && java -jar ../../../forge-helper/target/forge-helper.jar

The working directory must be `vendor/forge/forge-gui`: Forge resolves its `res/` directory relative to it.
Forge's own console output is redirected to stderr; stdout carries only protocol lines.

## Protocol

One JSON object per line in, exactly one JSON object per line out. Every reply echoes the request `id`.

Request: `{"id":1,"cmd":"ping"}`

Success: `{"id":1,"ok":true, ...command fields}`

Failure: `{"id":1,"ok":false,"error":<code>,"detail":<text>}` with `error` one of `bad_request`,
`unknown_command`, `unknown_card`, `forge_exception`, `not_at_blocks`, `rejected`. A bad line never stops the server.

Commands:

- `ping` -> `{"forge":"2.0.15"}`
- `check_cards {"names":[...],"tokens":[...]}` -> `{"missing":[...]}`: the card names and token script names
  (`tokens` is optional) Forge does not know.
- `load {"position":<position>}` -> `{"state":<view>,"fingerprint":<hex>}`. An unknown card name fails
  with `unknown_card` and the name in `detail`.
- `blocks {"position":<position>,"seed":1,"path":[...],"block_overrides":{...}}` ->
  `{"fingerprint":<hex>,"assignments":[{"blocks":{...}}, ...]}`: every legal block for the combat the
  `path` (option indices, as in the graph) leads to. The path must take the game to the opponent's block
  declaration with every index used: it ends with the attack, or with the expert's pass in the
  declare-attackers step when that step offers a play. If the run is rejected on the way (or the listing
  is), the reply is `rejected` with the bare reason in `detail` (e.g. `too_many_options`); any other path
  gets `not_at_blocks`, with what the run reached in `detail`. When nobody can block, Forge asks for no
  blocks; the reply is then the single assignment `{"blocks":{}}`, fingerprinted where the step began.
  `fingerprint` is the position at the block declaration, the key a `block_overrides` entry uses.
  Assignments are deduplicated by card description (two identical blockers swapping is one assignment);
  "no blocks" is `{"blocks":{}}`. `block_overrides` is optional.
- `graph {"position":<position>,"seed":1,"max_nodes":5000,"block_overrides":{...}}` -> the expert's whole
  turn as a graph (below). `max_nodes` (default 5000) and `block_overrides` are optional.

### Graph

    {"status":"complete","reason":null,"seed":1,"root":0,"root_options":2,
     "nodes":[{"id":0,"path":[],"kind":"priority","phase":"MAIN1","fingerprint":<hex>,"state":<view>,
               "options":[{"label":{"action":"cast","card":12,...},"child":1},{"label":{"action":"pass"},"child":3}]},
              ...]}

Each node is a decision of the expert's (`kind` is the choice kind: `priority`, `attackers`, `targets`,
`payment`, `modes`, ...) or `end`, the expert's cleanup, which has no options. `path` is the option indices
that lead from the root to the node (the first path found); `blocks` takes the same indices. `state` is the
node's view and the label IDs are that view's. Node IDs follow depth-first order with options in Forge's
order, so the same request gives byte-identical output.

`priority`, `attackers` and `end` nodes with one fingerprint are one node, however they were reached. Nodes
inside a cast or resolution (targets, payment, ...) are never merged: part of their state is the half-built
spell, which the view does not show. A decision with one distinct option is no node. `root_options` is the
number of options at the root (0 if the root is the end).

`status` is `complete`, `too_large` (building another node would pass `max_nodes`), or `unsupported` (some
line reaches a decision or card the helper can't enumerate; `reason` names it, e.g. `chooseSomeType`). A
graph that stops early still lists the nodes built so far, for debugging only: it is not a partial answer.

### Block overrides

    {"<fingerprint>":{"blocks":{"12":[13,14],"15":[16]}}}

When the opponent is to declare blockers in a position whose fingerprint is a key, those blocks (attacker ID
to blocker IDs, the IDs of that position's view) are declared instead of the AI's. Attackers not listed are
unblocked. Blocks Forge doesn't allow there reject the run with reason `bad_block_override`. Without an
override, Forge's AI blocks with its random stream seeded from the request seed and that fingerprint, so a
position gets the same blocks whatever path reached it.

Override keys come only from `blocks` replies, never from a graph node: the key is the position at the
block declaration itself (step `COMBAT_DECLARE_BLOCKERS`, after any plays in the declare-attackers step),
which no graph node shows, since the expert gets no priority between that step starting and the blocks.

### Combat choices

- `attackers`, label `{"attackers":[ids]}`: every set of attackers Forge accepts, all at the opponent. If
  the opponent controls a planeswalker or battle the run rejects with `attack_target`.
- `damage`, label `{"assign":{"<blockerId>":n, ...}}`, plus `"opponent":n` for a trampler: every split of
  an attacker's damage among its blockers. Forge 2.0.15 plays the current rules, with no damage assignment
  order: the damage may be divided in any way, and a trampler's excess reaches the player only once every
  blocker has lethal damage.
- `exert` and `enlist`, label `{"cards":[ids]}`: which of the attackers able to pay that optional cost do.
- `confirm` (yes/no) for an attack cost (`payCombatCost`: a tax such as Propaganda, or the chosen exert or
  enlist cost; no removes the attacker) and for optional rules (`confirmStaticApplication`).

### Position

    {"turn":3,
     "expert":{"life":20,"lands_played":1,"hand":[<card>],"battlefield":[<card>],"graveyard":[],"exile":[],
               "library":[<card>]},
     "opponent":{"life":7,"hand_count":2,"library_count":5}}

Card: `{"id":1,"name":"Forest","tapped":true,"sick":false,"counters":{"P1P1":1},"attached_to":2,
"damage":0,"token":false}`. Only `name` and a unique `id` are needed; omitted fields are empty, false or 0.
With `"token":true`, `name` is a Forge token script (file name without `.txt` under
`forge-gui/res/tokenscripts`, e.g. `c_a_treasure_sac`); the view shows the token's in-game name.
`life` (both players) and every card `id` are required; life must be above 0 (Forge drops a dead player). A malformed request gets `bad_request`. `library` is listed top first. `hand_count` and
`library_count` append that many `Wastes` placeholders after the listed cards. The expert is player 0 and
the game starts in the expert's first main phase.

### View

    {"turn":3,"phase":"MAIN1","active":"expert",
     "expert":{"life":20,"lands_played":1,"pool":["B"],"hand":[<card>],"battlefield":[<card>],"graveyard":[],
               "exile":[],"library":[<card>]},
     "opponent":{...},
     "stack":[{"name":"Shock","controller":"expert"}],
     "combat":[{"attacker":12,"blockers":[13]}]}

View cards are `{"id","name","tapped","sick","counters","attached_to","damage","power","toughness","token"}`;
the opponent's placeholders are `{"id":14,"hidden":true}`. View `id`s are Forge's, not the position's.
`pool` is the player's floating mana (`W U B R G C`), sorted; it empties at the end of each step.

The fingerprint is the SHA-256 of the view with IDs removed: zones other than the library are sorted as
multisets (identical cards are interchangeable), an attachment carries its host's description, and hidden
cards count but have no identity.
