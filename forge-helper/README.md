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
The pinned release carries the official Card-Forge fix commits kept in `forge-helper/patches/`
(card scripts, applied by the script; no rebuild needed). After pulling a new patch, re-run the script on
every computer: the pipeline refuses to start the helper on a checkout missing one.
`vendor/` is gitignored and lives only in the main checkout. Worktrees use that one (pass
`-Dforge.dir=<main>/vendor/forge` to Maven); never link `vendor/` into a worktree, since removing the worktree
then deletes the build through the link.

## Build, test, run

    vendor/maven/bin/mvn -f forge-helper/pom.xml test
    vendor/maven/bin/mvn -f forge-helper/pom.xml package -DskipTests
    cd vendor/forge/forge-gui && java -jar ../../../forge-helper/target/forge-helper.jar

The working directory must be `vendor/forge/forge-gui`: Forge resolves its `res/` directory relative to it.
The pipeline launches `forge-helper/target/forge-helper.jar` unless `WTP_HELPER_JAR` names another jar, so a sample
run can use a copy while the real one is rebuilt.
Forge's own console output is redirected to stderr; stdout carries only protocol lines.

## Protocol

One JSON object per line in, exactly one JSON object per line out. Every reply echoes the request `id`.

Request: `{"id":1,"cmd":"ping"}`

Success: `{"id":1,"ok":true, ...command fields}`

Failure: `{"id":1,"ok":false,"error":<code>,"detail":<text>}` with `error` one of `bad_request`,
`unknown_command`, `unknown_card`, `forge_exception`, `not_at_blocks`, `rejected`, `not_at_end`,
`export_unsupported:<what>`, `export_mismatch`. A bad line never stops the server.

Commands:

- `ping` -> `{"forge":"2.0.15"}`
- `check_cards {"names":[...],"tokens":[...]}` -> `{"missing":[...]}`: the card names and token script names
  (`tokens` is optional) Forge does not know.
- `load {"position":<position>}` -> `{"state":<view>,"fingerprint":<hex>}`. An unknown card name fails
  with `unknown_card` and the name in `detail`.
- `blocks {"position":<position>,"seed":1,"path":[...],"block_overrides":{...}}` ->
  `{"state":<view>,"fingerprint":<hex>,"block_key":<hex>,"assignments":[{"blocks":{...}}, ...]}`: every legal block for the combat the
  `path` (option indices, as in the graph) leads to. The path must take the game to the opponent's block
  declaration with every index used: it ends with the attack, or with the expert's pass in the
  declare-attackers step when that step offers a play. If the run is rejected on the way (or the listing
  is), the reply is `rejected` with the bare reason in `detail` (e.g. `too_many_options`); any other path
  gets `not_at_blocks`, with what the run reached in `detail`. When nobody can block, Forge asks for no
  blocks; the reply is then the single assignment `{"blocks":{}}`, fingerprinted where the step began.
  `state` is the view at the block declaration (the assignments' IDs are its IDs) and `fingerprint` its
  fingerprint; `block_key` is the key a `block_overrides` entry uses (Block overrides, below). A path through a play Forge rolls back gets
  `not_at_blocks`. Assignments are deduplicated by card description (two identical blockers swapping is one assignment);
  "no blocks" is `{"blocks":{}}`. `block_overrides` is optional.
- `graph {"position":<position>,"seed":1,"max_nodes":5000,"block_overrides":{...}}` -> the expert's whole
  turn as a graph (below). `max_nodes` (default 5000) and `block_overrides` are optional.
- `step {"position":<position>,"seed":1,"path":[...],"allow":{...},"no_mana":...,"held_up":true,"block_overrides":{...}}` -> where `path` (option
  indices, as in the graph) leads, one decision at a time. At a decision: `{"kind":<choice kind>,
  "player":"expert"|"opponent","phase":<phase>,"state":<view>,"fingerprint":<hex>,"merge_key":<hex>,
  "fired":[firings],"options":[labels]}`; extend the path with an option's index to follow it. At the active player's cleanup:
  `{"kind":"end","state","fingerprint","merge_key","fired","game_over"}`, plus `held_up` only when the request set `"held_up":true` (pricing every play at every end is slow). `game_over` is Forge's `game.isGameOver()` at that
  end: a turn that ended because the game did. `held_up` is what the expert holds up going into the opponent's
  turn: `{"plays":[P],"unpriced":[P]}`, each P `{"name","ability","x"}` (`name` the face cast or the card whose
  ability it is, `ability` the activation's text or null for a cast, `x` the largest affordable X or null),
  sorted and deduplicated; or a string: `"unsupported_source"` (a mana ability the payments don't model) or `"held_up_error:<class>"` (pricing threw; the step still replies). A
  play is held if it could be made on the opponent's turn (instants, flash, activated abilities, flashback
  and other alternative costs; not sorcery speed or "only during your turn") at the cheapest it could cost
  there, and the expert's untapped sources pay it: conditions the opponent's turn could make true count as met,
  a target-conditioned reduction counts at its reduced price, and convoke, improvise, delve and tap or
  sacrifice costs are priced from the expert's end-of-turn board. A play the helper can't price (snow mana,
  a cost it can't search, a condition only the turn can settle or nothing here recognises, a reduction that scales with a count, spectacle, surge, waterbend, a play past its work cap; sneak, freerunning and prowl are not held) is in `unpriced`, never silently absent. Targets are not checked.
  It is not in `state` and not in the fingerprint. `fired` is the triggers that fired after the path's
  last choice was applied (since the run started, for `[]`), in the order they fired (Firings, below). `merge_key` is the fingerprint with `tapped` cleared only
  on the non-active player's lands that their next untap step will untap, so ends that differ only in which of
  those paid share it. The active player's lands keep their taps: the mana a player leaves up is a real choice
  the other player's turn can prove. A tap is kept on a land Forge says won't untap (exert, "doesn't untap
  during your next untap step", an Untap replacement), one with a stun counter, a land creature, and every land
  of a player with `UntapAdjust` or `OnlyUntapChosen`. A path through a play Forge rolls back gives `{"kind":"rolled_back"}`; a run the helper can't
  enumerate gives `{"kind":"rejected","reason":...}`. A path past the end is `bad_request`. Without `allow`,
  the players are the graph's (the expert enumerated, Forge's AI for the opponent); with it, replay mode (below).
  `no_mana` (`"expert"` or `"opponent"`, optional, replay mode only) rejects the run with reason
  `land_profile_payment` when that player pays any mana, and when an optional or combat cost with a mana or
  tap-type part is put to them, affordable or not (whether they could pay depends on the merged land taps).
  history.py sends it on a turn whose roots it merged over that player's land taps.
- `export {"position","seed","path","allow","no_mana"}` -> `{"position":<position>,"fingerprint":<hex>}`: the game at the
  `end` the path reaches (`step`'s fields, `allow` and `no_mana` optional), as a position with the same `turn` and `active`,
  for the next turn to start from (below). `fingerprint` is that end's, as `step` gives it. A path that stops
  at a decision gets `not_at_end`, a rejected run `rejected`.

### Replay mode

`"allow":{"expert":[names],"opponent":[names]}` (both lists required) rebuilds a recorded turn: both players'
decisions are enumerated on one path, in the order Forge asks them. Each list is a multiset of play names,
one entry per play the record allows: a cast's `face`, a land's name, or the name of the card an activated
ability belongs to, a token's without Forge's ` Token` suffix (17Lands logs Jace Token's abilities as Jace's; held-up
plays name a token the same way). A player is offered `pass` plus only the plays whose name still has an unused entry, and
making a play uses one. Unseen cards (`hidden`) are never offered, and a search never finds one in a library:
a `Wastes` placeholder is a basic land any basic-land search would take, leaving a card with no name in
public. The caller names the card the record shows arriving instead; with none named, the search finds
nothing that fits the record. Hidden hand cards stay choosable elsewhere (a discard). A search that picks
nothing is never asked "cancel the search?", here or in a graph: the answer is always yes, so the search ends
with what it picked. Continuing would only ask the same search again, a same-view cycle. A player's priority is a decision in every
step where it gets it (upkeep, draw, combat, ...), not only where the graph's are, since the record, not the
puzzle's phase rules, says when a play happened; once its list is used up it is never one. The defending
player's block declaration is a `blocks` choice with the `blocks` command's labels. Attack and block costs
(a Propaganda tax) are enumerated for whichever player declares, as in a graph (Combat choices). Labels name players
absolutely (`"expert"`, `"opponent"`), whoever decides. Neither player gets priority while their own spell or
trigger is on the stack, so a recorded response to one's own spell or trigger is unreachable (docs/roadmap.md).

### Graph

    {"status":"complete","reason":null,"seed":1,"root":0,"root_options":2,"root_fired":[],
     "nodes":[{"id":0,"path":[],"kind":"priority","phase":"MAIN1","fingerprint":<hex>,"state":<view>,
               "options":[{"label":{"action":"cast","card":12,...},"index":0,"child":1,"fired":[...],"targets":[7]},
                          {"label":{"action":"pass"},"index":1,"child":3,"fired":[]}]},
              ...]}

A priority option's label is `{"action":"pass"}` or `{"action":"cast"|"play_land"|"activate","card":id,"ability":text}`; a `cast`
label also has `face`, the name of the face cast (an Adventure card's creature or its adventure; for a
one-faced card, its name).

Each node is a decision of the expert's (`kind` is the choice kind: `priority`, `attackers`, `targets`,
`payment`, `modes`, ...) or `end`, the active player's cleanup, which has no options. `path` is the option indices
that lead from the root to the node (the first path found); `blocks` takes the same indices. An option's
`index` is its index in that sense: extend a node's path with it to follow the option. `state` is the
node's view and the label IDs are that view's. Node IDs follow depth-first order with options in Forge's
order, so the same request gives byte-identical output.

A play Forge rolls back is no legal action, and its option is left out: the base cost is checked before a
play is offered, but an optional cost chosen on the way (an unaffordable kicker) or a cost raised by the
chosen target is only found unpayable at payment. A cost a target lowers (Magnificent End's "{3} less if it
targets a tapped creature", an Equip that costs less for some creatures) is the other way round: a play that
targets is offered if it is payable untargeted, or for some legal target of one of its targeting slots (the
price is checked with that target set, and the targets are cleared again), and the real cast then rolls back
for a target that doesn't make it affordable. Two reducers that a target brings in together reject the run as
`chooseSingleStaticAbility`. Charm and Spree modes, X costs, and divided or stack targets keep the untargeted
price. A decision whose every option rolls back goes too, with
the option that led to it. So an option's `index` can skip numbers, and a decision Forge asked with two
options (kick or not) can be a node with one.

`priority`, `attackers` and `end` nodes with one fingerprint are one node, however they were reached. Nodes
inside a cast or resolution (targets, payment, ...) are never merged: part of their state is the half-built
spell, which the view does not show. A decision with one distinct option is no node. Options are distinct
by label with card IDs replaced by card descriptions, which include the cards attached to the card, the
effects on it, and a library card's place (the top Forest and the third card are two choices).
`root_options` is the number of options at the root (0 if the root is the end).

`status` is `complete`, `too_large` (building another node would pass `max_nodes`), or `unsupported` (some
line reaches a decision or card the helper can't enumerate; `reason` names it, e.g. `chooseSingleReplacementEffect`). A
graph that stops early still lists the nodes built so far, for debugging only: it is not a partial answer.

### Firings

A firing is `{"player":"expert"|"opponent","card":<host card name>}`, plus `"token":true` for a token host.
`player` is the trigger's controller, and `card` is named as view cards are, so `matching.view_name` applies.
Each graph option has `"fired":[firings]`: the firings on the run of the path through that option, after
its choice. The graph's `"root_fired"` holds the firings before the first decision (an upkeep trigger, say).
`step` gives the same list as `fired`. Firings are evidence about the line, not state, so they are never part
of the view, `fingerprint` or `merge_key`. Two lines that reach one position are still one node, and an
edge's firings depend only on its parent position and option.

Two more optional keys on an option are evidence in the same way (outside the view, `fingerprint` and `merge_key`), recorded on the same
segment of the run (after the option's choice). `"blocks":{"<attackerId>":[blockerIds...]}` is the block declaration made there, in the shape
of a block override: every attacker is a key, an unblocked one maps to `[]`, and a combat Forge never asked blocks for (nobody can block)
maps every attacker to `[]`. Absent when the segment declared none. A second declaration in one segment (an extra combat) rejects the
run as `two_block_declarations`. The blocks command's own stop records nothing. `"targets":[refs]` is the targets (card IDs, or
`"expert"`/`"opponent"`, as a stack item's `targets`) of the option's own spell or ability that Forge chose without asking, when it went on the
stack in that segment; absent when it had none, when a `targets` node asked (the node's label holds them), or when the segment holds more
than one cast by the expert. The IDs are those of the source node's view, because the child run replays its path plus one index from the same
position and seed.

A firing is reported on the edge where the trigger reaches the stack, which is not always the edge that
caused it. Putting a trigger on the stack can ask a decision first: `trigger_order` for simultaneous
triggers, or the trigger's own `targets`. The firing then sits on that decision's edges. For example, a pass
resolves a creature whose enters trigger has two legal targets: the pass edge has `[]`, and each option of
the `targets` node that follows carries the firing. Two simultaneous triggers can spread across the order and
target edges. Only the union of `root_fired` and every `fired` along a whole line is exact. Consumers must
match against that union, never edge by edge.

A run whose firing can't be read rejects with reason `firing_unread`. A dropped firing would show a logged
trigger as unfired.

A firing is a trigger put on the stack (Forge's `GameEventSpellAbilityCast`). A "may" trigger goes on the
stack before Forge asks it, so a declined one is still reported, as it has fired. Two kinds never reach the
stack and are never reported:
- `Static$ True` triggers, including optional ones.
- A targeted trigger with no legal target (CR 603.3d).

If 17Lands logged one of these, the line shows `trigger_unfired`, and the evidence audit gate lists those.

### Steps

`{"cmd":"graph", ..., "steps": true}` (a boolean; anything else is `bad_request`) adds, to each option,
`"steps":[step, ...]`, possibly `[]`: one board view per game event in the run after that option's choice, which
is what a click replays. The graph also gets `"root_start"`, the view the root run starts from (the load itself,
or for an `UNTAP` position the board after the untap with `"phase":"UNTAP"`, since such a position loads as the previous turn's
cleanup), and `"root_steps"`, the steps up to the first decision. Without `steps`, none of these keys exist.

A step is `{"kind":<kind>, <extra fields>, "view":<view>}`, the view being the board just after the event:

| `kind` | When | Extra fields |
|---|---|---|
| `cast` | A spell or activated ability goes on the stack (after its payment) | `player`, `card` (host ID), `ability: true` for an activated ability |
| `trigger` | A trigger goes on the stack | `fired` (the firing, as in `fired`), `card` (host ID) |
| `resolve` | A stack object has left the stack | `card`; `ability: true` / `trigger: true`; `countered: true` when something countered it; `fizzled: true` when every target was illegal (it did not resolve, and was not countered) |
| `deaths` | A state-based-action check outside combat damage moved cards off the battlefield | `cards`, their IDs |
| `attackers` | Attackers are declared; "no attack" gives none | |
| `blockers` | Blocks are declared, also when nothing can block | |
| `damage` | Combat damage was dealt and the state-based actions after it have run | `first_strike: true` for the first-strike step; `cards`, the IDs that left the battlefield |
| `combat_end` | End of a combat in which creatures attacked (even if all of them died), whichever edge declared the attack | |
| `phase` | The board once the step's turn-based actions are done (the draw drawn, cleanup's damage removed), at the first point a player could get priority in it (`UPKEEP`, `DRAW`, `MAIN1`, `COMBAT_BEGIN`, `MAIN2`, `END_OF_TURN`, `CLEANUP`); the combat steps and `UNTAP` give none | `phase` |

Any step may also carry `ai_chose: true`: Forge's AI chose something for the opponent (a target, a sacrifice, a
discard, a mode, an optional cost, a "may") between the previous step and this one. The record never names those
choices. A block declaration is not one.

Steps are evidence like firings: outside the view, `fingerprint` and `merge_key`, and they never change which
nodes or options exist or their order. An edge's steps depend only on its parent position and option. Their IDs
are the run's own, which are the source node's view IDs (as for `targets`), so a step's `card` can be named
with the source node's view. The last step need not equal the child's `state`: a cast's card moves to the stack
before payment with no event, and a merged child has other IDs. A step whose view can't be read rejects the run
as `step_unread`.

Combat damage and the state-based actions after it have no event of their own, so a `damage` or `deaths` step is
taken at the first of: a trigger's cast event (its view without the new stack item), the expert's next priority,
the next phase event, and the run's stop. A trigger that goes on the stack during a state-based-action check
therefore ends the step, and what that check does after it shows in the next step's view.

### Looking at a graph

To click through a turn: `python -m wtp graph POS.json --seed 1 --out g.json`, open
`tools/graph-explorer/index.html` in a browser (straight from disk, no server) and pick `g.json`. It is a
local debug tool, not part of the site; its tests run with `node --test "tools/graph-explorer/*.test.mjs"`
(Node 24 does not accept the bare directory).

### Block overrides

    {"<block_key>":{"blocks":{"12":[13,14],"15":[16]}}}

When the opponent is to declare blockers in a position whose `block_key` is a key, those blocks (attacker ID
to blocker IDs, the IDs of that position's view) are declared instead of the AI's. Attackers not listed are
unblocked. Blocks Forge doesn't allow there reject the run with reason `bad_block_override`. `blocks`, `graph`
and `step` (without `allow`) all take `block_overrides`; replay mode (`allow`) takes none.

### Choice overrides

`choice_overrides` is `{"color":"White|Blue|Black|Red|Green"}` and fixes every `color` decision of the request to
that color, which then is one option and so no node. Any other key or value is `bad_request`; a color the
decision doesn't offer rejects as `color_override`. `blocks`, `graph`, `step` (both modes) and `export` take it.

The `block_key` is the `fingerprint` with `tapped` removed from the active player's (the expert's) lands that
are not creatures. Which of those lands the expert left untapped can't change how the real opponent blocked,
since the opponent can't respond this turn, so paying a spell with either of two different lands reaches the
same key. It keeps a land creature's tap (tapped, it can't attack or block) and the opponent's taps (they pay
block costs). Without an override, Forge's AI blocks with its random stream seeded from the request seed and
the plain fingerprint, so a position gets the same blocks whatever path reached it.

Override keys come only from `blocks` replies (`block_key`), never from a graph node: the key is the position at
the block declaration itself (step `COMBAT_DECLARE_BLOCKERS`, after any plays in the declare-attackers step),
which no graph node shows, since the expert gets no priority between that step starting and the blocks.

### Combat choices

- `attackers`, label `{"attackers":[ids]}`: every set of attackers Forge accepts, all at the opponent. With a
  planeswalker or battle among the defenders, replay mode (an `allow` list) also enumerates where each attacker
  goes: the label adds `"at":{"<attackerId>":<planeswalkerId>}`, listing only attackers not at the player (so a
  board without planeswalkers labels as before), and a `combat` entry of the view carries `at` the same way. The
  product of per-attacker choices over `MAX_OPTIONS` rejects `too_many_options`. Graph mode offers the same
  defenders for a planeswalker (the puzzle's `attack_at` and the site's picker read `at`) and still rejects a
  battle as `attack_target`. Identical attackers swapped between defenders are one option (the ID-free label).
- `damage`, label `{"assign":{"<blockerId>":n, ...}}`, plus the defending player (`"opponent":n` on the
  expert's turn) for a trampler: every split of
  an attacker's damage among its blockers. Forge 2.0.15 plays the current rules, with no damage assignment
  order: the damage may be divided in any way, and a trampler's excess reaches the player only once every
  blocker has lethal damage. A blocker (or attacker) at power 0 or less deals no damage and asks for no
  assignment: Forge skips only attackers at power 0, so a blocker at -3 (Icy Reception's -5/-0) reaches the
  controller, which returns an empty assignment instead of rejecting "no options for damage".
- `targets` on a spell target (Cancel, Countersculpt, Icy Reception's counter mode): the options are the spells on
  the stack that pass `canTargetSpellAbility`, each labelled by its card's ID like any other target
  (`{"targets":[20]}`, as a stack item's own `targets` name one). A slot that allows the stack beside other zones
  still rejects as `stack_targets`. A player holding a stack item gets no priority, so a spell has at most one
  rival on the stack and a stack-target choice is a single option, which is no node; "unless its controller pays
  {3}" is the other player's `confirm`.
- A cast-time behold ("behold a Jace or pay {1}") rejects as `cost:hidden` when the payer's reveal-from zone holds an
  unseen card, since the unseen card could be one that fits.
- `exert`, label `{"cards":[ids]}`: which of the attackers able to pay that optional cost do. Enlist is not a
  choice: Forge's AI would pick the tapped creature, so with a creature able to enlist the run rejects as
  `cost:CostEnlist` (also from an unless or other resolve-time cost); with none it is no question.
- `confirm` (yes/no) for an attack or block cost (`payCombatCost`: a tax such as Propaganda or Heat Wave, or
  the chosen exert cost; no removes the attacker or blocker) and for optional rules
  (`confirmStaticApplication`). A tax that can't be paid is no node: the creature is removed, as Forge does
  on a failed payment. Its parts must have nothing to choose, so a typed part ("tap an untapped creature")
  rejects as `cost:<part>`, e.g. `cost:CostTapType`, before the question.
- `confirm` (yes: pay) for an "unless" cost a player may pay (`payCostToPreventEffect`): "sacrifice it unless
  you pay {1}", "unless you pay {E}{E}", or "you may behold an Elf; if you do, untap that land" (any behold
  quality). It is asked only when Forge says the cost can be paid; otherwise it is no node and the cost goes
  unpaid. Paying asks the payment's own choices: `payment` for mana, and `cost`, label `{"cards":[ids]}`, for
  which card to behold or reveal (a battlefield card and a hand card are different options). Forge's own
  "pay this part?" questions inside a payment already chosen are answered yes, never a node.
- Both reject up front, as `cost:<part>`, a part whose choice the helper would leave to Forge's AI (a
  resolve-time discard: `cost:CostDiscard`) or that Forge's resolve-time payment has no branch for
  (`cost:CostTap`). A reveal or behold whose payer has an unseen card (a `hidden` placeholder) in a zone it
  looks at rejects as `cost:hidden`: the placeholder never fits the type, but the real card might.
- `cost`, label `{"cards":[ids]}`, is also which permanents a typed sacrifice takes ("sacrifice a creature"),
  in any payment: a spell's or ability's own cost, a cost raised by another card, or a resolve-time one.
  Sacrificing "with different names" or a variable number still rejects as `cost:CostSacrifice`.
- `cost`, label `{"cards":[ids]}`, is also which cards a cast-time discard ("Discard a card", flashback or an
  activated ability's cost) or behold takes. A discard offers the payer's named hand cards of the type (the
  opponent's unseen cards are never offered; replay names the recorded discard as a card in their hand), a
  behold the named hand and battlefield cards. A numbered `Discard<N/type>` and `Behold<N/type>` only; this card,
  the hand, random, X of them, "with different names", `BeholdExile` and "chosen type" still reject as
  `cost:<part>`. Only a cast's or activation's own cost: a resolve-time discard ("you may discard a card; if you
  do") still rejects as `cost:CostDiscard`.
- `number`, label `{"n":N}`, is a "choose a number" effect, up to 20 values. An announced mana X is
  `{"n":N,"x":true}`, bounded by the most the payer's untapped sources can pay (X=0 included), and still rejects as
  `number_range:announce_X` when 20 or more values remain. A land profile (`no_mana`) rejects an X as
  `land_profile_payment`. The marker lets the pipeline reject `ambiguous_x` when two X values end on the record.
- `alt_cost`, label `{"face":<face cast>,"cost":<the whole cost, e.g. "{B}, Sacrifice an artifact or
  creature">}`: which of a play's alternative costs to pay (Stir Up Trouble's "sacrifice an artifact or
  creature or pay {4}", or an activated ability's alternate cost), for either player. Only payable costs are
  options, so one payable cost is no node. With none, a play from priority rolls back and a cast made by an
  effect isn't cast. Priority offers an activated ability that only its alternate cost can pay (Crystal
  Shard's "{3}, {T} or {U}, {T}" with one Island). A cast made by an effect
  (Discover, "you may cast it") that offers several faces or casts still rejects as `getAbilityToPlay`.
- `color`, label `{"color":"White|Blue|Black|Red|Green"}`: the color an "as it enters, choose a color" replacement
  asks for (Room of Refuge, which also enters tapped: its two replacements need no order), in WUBRG order.
  Other color choices (a spell's, a trigger's) reject as `chooseColors`; "any color" mana in a payment is not
  this choice. See Choice overrides.
- `trigger_order`, label `{"order":[{"card":id,"text":trigger text}, ...]}`: the order of the expert's
  simultaneous triggers, one option per permutation. Identical triggers (same text, alike host cards) are one option.
- `type`, label `{"type":name}`: a named type, options sorted. For creature types: every type in the type line
  or rules text (plural too) of a real card in any zone, plus the alphabetically first type no card shows, which
  stands for all of them. Sampled cards count (real decklist cards, only their place guessed); hidden ones don't.
  A choice read after the choosing ability finishes (An Unexpected Party's anthem: a host trait outside the
  choosing chain reads `ChosenType`) rejects as `chooseSomeType:absent` when the stand-in is taken, since it
  would keep matching unseen cards as a guessed type; Orcrist's count-now choice keeps it. Other kinds list
  all valid types if there are at most 20, else `unsupported`.

### Position

    {"turn":3,
     "expert":{"life":20,"lands_played":1,"hand":[<card>],"battlefield":[<card>],"graveyard":[],"exile":[],
               "library":[<card>]},
     "opponent":{"life":7,"hand_count":2,"library_count":5}}

Card: `{"id":1,"name":"Forest","tapped":true,"sick":false,"counters":{"P1P1":1},"attached_to":2,
"damage":0,"token":false}`. Only `name` and a unique `id` are needed; omitted fields are empty, false or 0.
With `"token":true`, `name` is a Forge token script (file name without `.txt` under
`forge-gui/res/tokenscripts`, e.g. `c_a_treasure_sac`); the view shows the token's in-game name.
`"back_face":true` loads a battlefield card on its back face (a transformed or modal double-faced card);
`"on_adventure":true` puts an exiled card on an adventure, so its creature half can be cast from exile.
`"prepared":true` on a known battlefield card makes it prepared (FRA: its controller may cast a copy of its linked spell),
rebuilt by Forge's own AlterAttribute; it is `bad_request` on a hidden card or outside the battlefield. A card with no
prepared flag loads unprepared even if it would enter prepared.
`"empower":"Jace"` on a known battlefield token marks an Empower token (FRA's Jace): it loads from its generic script
(`u_empower`), then is given the type and the name `<type> Token`, as EmpowerEffect does, so a later empower finds it.
Export writes the flag for a token an Empower ability made. It is `bad_request` on a hidden card, a nontoken, or outside
the battlefield.
`life` (both players) and every card `id` are required; life must be above 0 (Forge drops a dead player). A malformed request gets `bad_request`. `library` is listed top first. `hand_count` and
`library_count` append that many `Wastes` placeholders after the listed cards. The expert is still player 0,
whoever is active.

`active` (`"expert"` or `"opponent"`, default `"expert"`) is whose turn it is, and `phase` (`"MAIN1"` or
`"UNTAP"`, default `"MAIN1"`) where it starts. `turn` is the game-wide turn number (turn 1 is the first
player's first turn, which skips its draw). `MAIN1` starts at that player's first main phase. `UNTAP` starts
the whole turn: the helper loads the other player's cleanup of turn `turn - 1` and lets Forge change turns,
so the untap, the end of summoning sickness, upkeep, draw and start-of-main-phase triggers (a Saga's chapter)
all happen, and any choice in them is part of the graph. A run ends at the active player's cleanup, so the
graph's `end` nodes are that player's.

Card flags: `"hidden":true` is an unseen card (any zone, either player; `name` may be left out), loaded as a
`Wastes` placeholder that keeps the card's state (`tapped`, `counters`, `attached_to`, `damage`, `extra`; not `back_face`).
`"sampled":true` marks the expert's card whose identity was drawn from the seeded
library rather than seen. `"extra":"|ExiledWith:7|ChosenType:Goblin"` is appended verbatim to the card's
Forge state text, for state fields the position doesn't model; it must start with `|` and hold no `;` or
newline, or the request gets `bad_request`. `"until_leaves":true` on an exile card linked by `|ExiledWith:<id>`
returns it to the battlefield when that host leaves (Banisher Priest's "until it leaves"): the load rebuilds
Forge's own return through `SpellAbilityEffect.changeZoneUntilCommand`. It needs a known card in `exile` with
that link (`bad_request` otherwise) and a host on the battlefield (`bad_request` at load). Cards waiting on one
host return in exile order. Forge numbers cards itself, so the flags are carried onto Forge's
cards at load by their place in each zone, and then follow the card wherever it moves during a run.

`"enduring_story":true` on a player gives them the Storied enduring story at load (GameState doesn't save it).

### Export

The exported position is the active player's cleanup, after its turn-based actions. To start the next turn
from it, set `turn` to `turn + 1`, `active` to the other player and `phase` to `"UNTAP"`, which loads exactly
that cleanup. Marked `damage` is exported as Forge has it, which that cleanup has already cleared; history.py
drops it anyway as a guard, since an UNTAP load skips the cleanup that would remove it. Cards come from Forge's own state saver (GameState): `id` (Forge's, which the
`attached_to` and `extra` references use), `name` (the front face), `on_adventure` when an Adventure's cast permission
remembers the card (not GameState's `OnAdventure`, which it writes for every exiled Adventure card), the modelled fields (written only when
not empty, false or 0), and every other field GameState writes in `extra`, in its order. Every zone is
listed, with no counts. The opponent's hand and library are all `hidden`, even a card the view named there
(a bounce), and so is every card the run had as hidden; a hidden card loses only its `name` and flags, keeping its
state (a tap, an `ExiledWith` link in `extra`). `sampled` cards keep their flag, and an exiled card waiting to
return when its host leaves gets `until_leaves`, and a prepared creature `prepared` (its exiled spell copy and the
effect that lets it be cast are left out: they are the flag). The name and any `Id:` in each card
string are checked against the Forge card it is read for, so a misaligned string fails loudly. Tokens are exported
by token script, since GameState's own token text keeps no abilities (a Treasure couldn't be sacrificed).

State GameState doesn't save is refused as `export_unsupported:<what>`, `detail` saying where: `leaves_play`
(a card with a command for when it leaves play other than a plain "exile from the battlefield until this leaves":
`detail` names the host and `origin:<zone>` for an exile from elsewhere, as Brain Maggot's from a hand,
`return_ability` for one with a return trigger, as Lagrella's, `duration:<D>` for another duration, `command`
for another kind of command, as an effect's, `host`, `link` or `hidden` for a waiting card the reload couldn't
find or would load as a placeholder, `stale_host` for a waiting card whose host has left the battlefield
without running its return; the command prepare registers, spent or not, is not refused: a reload makes its own), `change_controller` (a command for when it changes control), `command_list` (a
command in another of Forge's lists, `detail` naming it: an "until it untaps", a face-up rule), `delayed_trigger` (one that outlives the turn; Forge's "this turn" ones end with it), `until` (an effect that ends at a later step),
`command_zone` (an emblem, a dungeon or a lasting effect card, `detail` its name; an Adventure's permission is
carried as `on_adventure`, a prepared creature's effect as `prepared`), `plotted` (GameState doesn't write it), `next_untap` (a battlefield card that is
exerted or "doesn't untap during your next untap step"; GameState saves neither), `monarch`, `initiative`, `player_counters`, `ring`, `speed`, `token` (a token with no script, such as a
copy), `card_text` (a card GameState skips) and `game_over`. The export is then checked by reloading it as
the next turn's UNTAP start and comparing fingerprints, phase and active left out, with the export's hiding
applied to the live view; any difference is `export_mismatch`, `detail` naming the first differing card.

### View

    {"turn":3,"phase":"MAIN1","active":"expert",
     "expert":{"life":20,"lands_played":1,"pool":["B"],"hand":[<card>],"battlefield":[<card>],"graveyard":[],
               "exile":[],"library":[<card>]},
     "opponent":{...},
     "stack":[{"name":"Shock","controller":"expert","targets":[13]},
              {"name":"Ajani's Pridemate","controller":"expert","targets":[],"trigger":true}],
     "combat":[{"attacker":12,"blockers":[13]}]}

View cards are `{"id","name","tapped","sick","counters","attached_to","damage","power","toughness","token",
"keywords"}`, `keywords` sorted and including those granted this turn (Jump's flying, a hidden "can't
block"); a hidden card (a placeholder or `"hidden"` in the position) is `{"id":14,"hidden":true}` plus any of `tapped`, `counters`, `attached_to`, `damage` not at
their fresh value (its state, never its identity), and a
sampled card adds `"sampled":true`. `abilities` is the card's spell and activated abilities, triggers and statics as
rules text, sorted, so a card that lost one (a Treasure without its mana ability) is a different card. View
`id`s are Forge's, not the position's.
`pool` is the player's floating mana (`W U B R G C`), sorted; it empties at the end of each step.
`sick` is shown only for battlefield cards (Forge leaves it set on a creature that died or was bounced). An exiled card
waiting to return when its host leaves the battlefield has `"until_leaves":<host id>`, hidden or not. State
GameState keeps only in a card's `extra` shows too, hidden or not, each key only when set: `exiled_with` (an
exiled card's host, O-Ring's return), `face_down`, `chosen_type`, `chosen_type2`, `chosen_colors`, `named_cards`,
and the card IDs or players it holds as `remembered`, `imprinted` and `chosen_cards`. So the fingerprint, the
merge key and the export round trip all see them. A card on
an Adventure in exile has `"on_adventure":true`, and the effect that lets its creature be cast is left out of
`command`: casting the adventure and loading an `on_adventure` card make that permission with different wording.
A prepared creature has `"prepared":true`, and its exiled spell copy and the effect that lets it be cast are left out of
`exile` and `command`; the copy's cast is labelled with the creature's id and the spell's name as `face`.
Each player also has `command`: Forge's effect cards, how it carries out rules such as "target creature
can't block this turn", as `{"id","name","text":[...],"affects":[...]}` (`text` the effect's rules text,
`affects` the card IDs or `"expert"`/`"opponent"` it applies to). `stack` is top first (`stack[0]` resolves next, as Forge pushes with `addFirst`). A stack object's `targets` are card IDs
or players, in target order, sub-abilities' included. It also says what kind of item it is, with the `resolve` step's
rule (`TurnRunner`) and each flag left off when false: `trigger: true` for a triggered ability, `ability: true` for an
activated ability (loyalty abilities included), neither for a spell; and `copy: true` on a copy, since Forge reports a
copied spell as a spell with the original's name. The flags are part of the fingerprint: a trigger and an activated
ability of one card with the same targets resolve differently, so they are different positions.

The fingerprint is the SHA-256 of the view with IDs removed: zones other than the library are sorted as
multisets (identical cards are interchangeable), every reference to another card (an attachment's host,
what an effect affects, a stack target, an `until_leaves` host) carries that card's description in place of its ID, and hidden
cards count but have no identity. `PositionTest.goldenFingerprint` pins the canonical form: changing it
changes every stored fingerprint and block override key.
