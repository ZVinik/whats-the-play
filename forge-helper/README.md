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
`unknown_command`, `unknown_card`, `forge_exception`. A bad line never stops the server.

Commands:

- `ping` -> `{"forge":"2.0.15"}`
- `check_cards {"names":[...],"tokens":[...]}` -> `{"missing":[...]}`: the card names and token script names
  (`tokens` is optional) Forge does not know.
- `load {"position":<position>}` -> `{"state":<view>,"fingerprint":<hex>}`. An unknown card name fails
  with `unknown_card` and the name in `detail`.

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
