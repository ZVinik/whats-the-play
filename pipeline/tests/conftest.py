"""Synthetic fixture builders. Tests never read data/; every file here is written in the shape the
real 17Lands and Scryfall downloads have, so the parsers are exercised on the formats they meet."""

import csv
import gzip
import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from wtp import paths
from wtp.cards import AbilityDb, CardDb
from wtp.filters import Lookups
from wtp.oracle import OracleDb
from wtp.replay import Game, iter_games

# Scryfall-shaped oracle entries covering each card-text predicate. Shared by the oracle tests and
# by the filter fixtures, whose synthetic games put these cards on the battlefield.
ORACLE_CARDS: list[dict] = [
    {"name": "Forest", "mana_cost": "", "type_line": "Basic Land — Forest",
     "oracle_text": "({T}: Add {G}.)", "keywords": []},
    {"name": "Swamp", "mana_cost": "", "type_line": "Basic Land — Swamp",
     "oracle_text": "({T}: Add {B}.)", "keywords": []},
    {"name": "Tapland", "mana_cost": "", "type_line": "Land",
     "oracle_text": "This land enters tapped.\n{T}: Add {B}.", "keywords": []},
    {"name": "Checkland", "mana_cost": "", "type_line": "Land",
     "oracle_text": "This land enters tapped unless you control a Swamp.\n{T}: Add {B}.",
     "keywords": []},
    {"name": "Painland", "mana_cost": "", "type_line": "Land",
     "oracle_text": "As this land enters, you may pay 2 life. If you don't, it enters tapped.",
     "keywords": []},
    {"name": "Dual", "mana_cost": "", "type_line": "Land",
     "oracle_text": "{T}: Add {W} or {B}.", "keywords": []},
    {"name": "Bear", "mana_cost": "{1}{G}", "type_line": "Creature — Bear",
     "oracle_text": "", "keywords": []},
    {"name": "Mana Elf", "mana_cost": "{G}", "type_line": "Creature — Elf",
     "oracle_text": "{T}: Add {G}.", "keywords": []},
    {"name": "Treasure", "mana_cost": "", "type_line": "Token Artifact — Treasure",
     "oracle_text": "{T}, Sacrifice this artifact: Add one mana of any color.", "keywords": []},
    {"name": "Sac Imp", "mana_cost": "{1}{B}", "type_line": "Creature — Imp",
     "oracle_text": "Sacrifice this creature: Target creature gets -1/-1 until end of turn.",
     "keywords": []},
    {"name": "Pinger", "mana_cost": "{2}{R}", "type_line": "Creature — Goblin",
     "oracle_text": "{T}: This creature deals 1 damage to any target.", "keywords": []},
    {"name": "Pump Bear", "mana_cost": "{1}{G}", "type_line": "Creature — Bear",
     "oracle_text": "{2}{G}: This creature gets +1/+1 until end of turn.", "keywords": []},
    {"name": "Hawk", "mana_cost": "{1}{W}", "type_line": "Creature — Bird",
     "oracle_text": "Flying, vigilance", "keywords": ["Flying", "Vigilance"]},
    {"name": "Free Bolt", "mana_cost": "{0}", "type_line": "Instant",
     "oracle_text": "Free Bolt deals 1 damage to any target.", "keywords": []},
    {"name": "Elf Lord", "mana_cost": "{2}{G}", "type_line": "Creature — Elf",
     "oracle_text": "Other Elves you control have \"{T}: Add {G}.\"", "keywords": []},
    {"name": "Sac Lord", "mana_cost": "{2}{B}", "type_line": "Creature — Zombie",
     "oracle_text": "Other creatures you control have \"Sacrifice this creature: Draw a card.\"",
     "keywords": []},
    {"name": "Tapper", "mana_cost": "{U}", "type_line": "Instant",
     "oracle_text": "Tap target creature.", "keywords": []},
    {"name": "Frost Lock", "mana_cost": "{1}{U}", "type_line": "Sorcery",
     "oracle_text": "Tap target creature. It doesn't untap during its controller's next "
                    "untap step.", "keywords": []},
    {"name": "Ice Aura", "mana_cost": "{1}{U}", "type_line": "Enchantment — Aura",
     "oracle_text": "Enchant creature\nEnchanted creature doesn't untap during its controller's "
                    "untap step.", "keywords": []},
    {"name": "Boulder", "mana_cost": "{1}", "type_line": "Artifact",
     "oracle_text": "{1}, {T}: Add one mana of any color.", "keywords": []},
    {"name": "Turn Hunter", "mana_cost": "{2}{R}", "type_line": "Creature — Goblin",
     "oracle_text": "Sacrifice another creature: Draw a card. Activate only during your turn and "
                    "only once each turn.", "keywords": []},
    {"name": "Sorcery Imp", "mana_cost": "{1}{B}", "type_line": "Creature — Imp",
     "oracle_text": "Sacrifice this creature: Draw a card. Activate only as a sorcery.",
     "keywords": []},
    {"name": "Treasure Maker", "mana_cost": "{2}{R}", "type_line": "Creature — Dwarf",
     "oracle_text": "When this creature enters, create a Treasure token. (It's an artifact with "
                    "\"{T}, Sacrifice this token: Add one mana of any color.\")", "keywords": []},
    {"name": "Magnificent End", "mana_cost": "{4}{W}", "type_line": "Instant",
     "oracle_text": "This spell costs {3} less to cast if it targets a tapped creature.\n"
                    "Magnificent End deals 5 damage to target creature.", "keywords": []},
    {"name": "Knife", "mana_cost": "{1}{R}", "type_line": "Creature — Goblin",
     "oracle_text": "{T}: This creature deals 1 damage to any target.\n"
                    "{2}: This creature gets +1/+1 until end of turn.", "keywords": []},
    {"name": "Convoker", "mana_cost": "{3}{W}", "type_line": "Instant",
     "oracle_text": "Convoke\nDestroy target creature.", "keywords": ["Convoke"]},
    {"name": "Delver", "mana_cost": "{4}{U}", "type_line": "Instant",
     "oracle_text": "Delve\nDraw a card.", "keywords": ["Delve"]},
    {"name": "Shore Up", "mana_cost": "{U}", "type_line": "Instant",
     "oracle_text": "Target creature you control gets +1/+1 and gains hexproof until end of turn. "
                    "Untap it.", "keywords": []},
    {"name": "Scaled Bolt", "mana_cost": "{2}{R}", "type_line": "Instant",
     "oracle_text": "This spell costs {1} less to cast for each attacking creature.\n"
                    "Scaled Bolt deals 3 damage to any target.", "keywords": []},
    {"name": "Untapper", "mana_cost": "{2}{G}", "type_line": "Creature — Elf",
     "oracle_text": "Whenever you cast a spell, untap target land you control.", "keywords": []},
    {"name": "Blinker", "mana_cost": "{2}{U}", "type_line": "Creature — Elf",
     "oracle_text": "{5}{U}: Exile another target permanent you control. Return it to the "
                    "battlefield under its owner's control.", "keywords": []},
    {"name": "Self Haste", "mana_cost": "{B}{R}", "type_line": "Creature — Goblin",
     "oracle_text": "This creature has haste as long as you control another Goblin.",
     "keywords": []},
    {"name": "Treasure Drake", "mana_cost": "{4}{R}", "type_line": "Creature — Dragon",
     "oracle_text": "Whenever you cast a spell, if mana from a Treasure was spent to cast it, you "
                    "draw a card.", "keywords": []},
    {"name": "Echo Bolt", "mana_cost": "{R}", "type_line": "Instant",
     "oracle_text": "Echo Bolt deals 1 damage to any target.\nFlashback {2}{R}",
     "keywords": ["Flashback"]},
    {"name": "Sleepy Dwarf", "mana_cost": "{2}{R}", "type_line": "Legendary Creature — Dwarf",
     "oracle_text": "Sleepy Dwarf doesn't untap during your untap step.", "keywords": []},
    {"name": "Grip Aura", "mana_cost": "{2}{U}", "type_line": "Enchantment — Aura",
     "oracle_text": "Enchant creature\nWhen this Aura enters, tap enchanted creature.\n"
                    "Enchanted creature doesn't untap during its controller's untap step.",
     "keywords": []},
    {"name": "Gone Fishing", "mana_cost": "{2}{U}", "type_line": "Sorcery",
     "oracle_text": "Exile two target creatures and/or lands you control, then return those cards "
                    "to the battlefield under their owner's control.", "keywords": []},
    {"name": "Splendor", "mana_cost": "{1}{W}", "type_line": "Enchantment",
     "oracle_text": "Whenever an opponent draws their second card each turn, create a Treasure "
                    "token.", "keywords": []},
    {"name": "Growth Aura", "mana_cost": "{G}", "type_line": "Enchantment — Aura",
     "oracle_text": "Enchant land\nWhenever enchanted land is tapped for mana, its controller "
                    "adds an additional {G}.", "keywords": []},
    {"name": "Decree", "mana_cost": "{3}{U}", "type_line": "Sorcery",
     "oracle_text": "Exile the top card of your library. You may cast it until your next turn "
                    "without paying its mana cost.", "keywords": []},
    {"name": "Reducer", "mana_cost": "{1}{G}", "type_line": "Creature — Human Wizard",
     "oracle_text": "The first creature spell you cast each turn costs {2} less to cast and has "
                    "flash.", "keywords": []},
    {"name": "Boat", "mana_cost": "{3}", "type_line": "Artifact — Vehicle",
     "oracle_text": "Crew 2 (Tap any number of untapped creatures you control with total power 2 "
                    "or more: This Vehicle becomes an artifact creature until end of turn.)",
     "keywords": ["Crew"]},
    {"name": "Zero Imp", "mana_cost": "{B}", "type_line": "Creature — Imp",
     "oracle_text": "{0}: This creature gets +1/+0 until end of turn.", "keywords": []},
    {"name": "Seedborn", "mana_cost": "{2}{G}", "type_line": "Creature — Elemental",
     "oracle_text": "Untap all permanents you control during each other player's untap step.",
     "keywords": []},
    {"name": "Haste Lord", "mana_cost": "{2}{R}", "type_line": "Creature — Goblin",
     "oracle_text": "Other creatures you control have haste.", "keywords": []},
    {"name": "Ori", "mana_cost": "{2}{W}", "type_line": "Creature — Dwarf",
     "oracle_text": "As long as you have an enduring story, this creature has vigilance.",
     "keywords": ["Storied"]},
    {"name": "Bounce", "mana_cost": "{1}{U}", "type_line": "Instant",
     "oracle_text": "Return target creature to its owner's hand.", "keywords": []},
    {"name": "Tax", "mana_cost": "{1}{U}", "type_line": "Instant",
     "oracle_text": "Counter target spell unless its controller pays {2}.", "keywords": []},
    {"name": "Notary", "mana_cost": "{3}{G}", "type_line": "Creature — Halfling",
     "oracle_text": "{T}: Add {C} for each Halfling you control.", "keywords": []},
    {"name": "Rally", "mana_cost": "{1}{W}", "type_line": "Instant",
     "oracle_text": "Creatures you control get +1/+0 and gain vigilance until end of turn.",
     "keywords": []},
    {"name": "Orrery", "mana_cost": "{5}", "type_line": "Artifact",
     "oracle_text": "You may cast spells as though they had flash.", "keywords": []},
    {"name": "Green Reducer", "mana_cost": "{1}{G}", "type_line": "Creature — Elf",
     "oracle_text": "Creature spells you cast cost {G} less to cast.", "keywords": []},
    {"name": "Flash Bard", "mana_cost": "{2}{W}", "type_line": "Creature — Human",
     "oracle_text": "You may cast this spell as though it had flash if you control a Human.",
     "keywords": []},
    # Scryfall lists an Adventure card's art-series card before the card itself.
    {"name": "Hero // Hero", "layout": "art_series", "type_line": "Card // Card", "keywords": [],
     "card_faces": [{"name": "Hero", "oracle_text": ""}, {"name": "Hero", "oracle_text": ""}]},
    {"name": "Hero // Quest", "layout": "adventure",
     "type_line": "Creature — Human // Sorcery — Adventure", "keywords": [],
     "card_faces": [{"name": "Hero", "mana_cost": "{1}{W}", "oracle_text": "Lifelink"},
                    {"name": "Quest", "mana_cost": "{W}", "oracle_text": "Draw a card."}]},
    {"name": "Day Wolf // Night Wolf", "layout": "transform",
     "type_line": "Creature — Wolf // Creature — Werewolf", "keywords": [],
     "card_faces": [{"name": "Day Wolf", "mana_cost": "{1}{G}", "oracle_text": ""},
                    {"name": "Night Wolf", "mana_cost": "", "oracle_text": ""}]},
    {"name": "Fire // Ice", "layout": "split", "type_line": "Instant // Instant", "keywords": [],
     "card_faces": [{"name": "Fire", "mana_cost": "{1}{R}", "oracle_text": "Fire deals 2 damage."},
                    {"name": "Ice", "mana_cost": "{1}{U}", "oracle_text": "Tap it."}]},
    {"name": "Spell Side // Land Side", "layout": "modal_dfc", "type_line": "Sorcery // Land",
     "keywords": [],
     "card_faces": [{"name": "Spell Side", "mana_cost": "{1}{G}", "oracle_text": "Draw a card."},
                    {"name": "Land Side", "mana_cost": "", "oracle_text": "{T}: Add {G}."}]},
    {"name": "Grave Digger", "mana_cost": "{3}{B}", "type_line": "Creature — Zombie",
     "oracle_text": "When this creature enters, return target creature card from your graveyard "
                    "to your hand.", "keywords": []},
    {"name": "Mill Spell", "mana_cost": "{U}", "type_line": "Sorcery",
     "oracle_text": "Target player mills two cards.", "keywords": []},
    {"name": "Manifester", "mana_cost": "{2}{U}", "type_line": "Creature — Wizard",
     "oracle_text": "When this creature enters, manifest dread.", "keywords": []},
    {"name": "Cycler", "mana_cost": "{1}{U}", "type_line": "Creature — Bird",
     "oracle_text": "Flying\nCycling {2} ({2}, Discard this card: Draw a card.)",
     "keywords": ["Flying", "Cycling"]},
    {"name": "Plunder", "mana_cost": "{1}{U}", "type_line": "Sorcery",
     "oracle_text": "Draw a card. If this spell was cast from a graveyard, draw two cards "
                    "instead.\nFlashback {3}{U} (You may cast this card from your graveyard for "
                    "its flashback cost. Then exile it.)", "keywords": ["Flashback"]},
    {"name": "Rescue Aura", "mana_cost": "{1}{W}", "type_line": "Enchantment — Aura",
     "oracle_text": "Enchant creature\nEnchanted creature gets +2/+2 and has flying.\n"
                    "{2}{W}{W}: Return this card from your graveyard to the battlefield attached "
                    "to target creature you control. Activate only as a sorcery.", "keywords": []},
    {"name": "Partings", "mana_cost": "{2}{U}", "type_line": "Instant",
     "oracle_text": "Target creature's owner puts it on their choice of the top or bottom of "
                    "their library.", "keywords": []},
    {"name": "Hand Saga", "mana_cost": "{2}{B}", "type_line": "Enchantment — Saga",
     "oracle_text": "(As this Saga enters and after your draw step, add a lore counter.)\n"
                    "I — Target opponent reveals their hand. You choose a nonland card from it. "
                    "That player discards that card.\nII — You gain 1 life.", "keywords": []},
    {"name": "Late Saga", "mana_cost": "{2}{B}", "type_line": "Enchantment — Saga",
     "oracle_text": "(As this Saga enters and after your draw step, add a lore counter.)\n"
                    "I — You gain 1 life.\nII — Target opponent reveals their hand.\n"
                    "III, IV — Return target creature card from your graveyard to your hand.",
     "keywords": []},
    {"name": "Inside Peek", "mana_cost": "{X}{U}", "type_line": "Sorcery",
     "oracle_text": "Exile the top X cards of target opponent's library. You may play those "
                    "cards this turn.", "keywords": []},
    {"name": "Peek", "mana_cost": "{U}", "type_line": "Instant",
     "oracle_text": "Look at target player's hand.\nDraw a card.", "keywords": []},
    {"name": "Threshold Bird", "mana_cost": "{1}{U}", "type_line": "Creature — Bird",
     "oracle_text": "Flying\nThreshold — This creature gets +1/+1 as long as there are seven or "
                    "more cards in your graveyard.", "keywords": ["Flying", "Threshold"]},
    # Graveyard cost reducers and a cast trigger: "this spell" comes before "graveyard", but the
    # card reads the graveyard while still in hand.
    {"name": "Terror", "mana_cost": "{6}{U}", "type_line": "Creature — Serpent",
     "oracle_text": "This spell costs {1} less to cast for each instant and sorcery card in your "
                    "graveyard.\nWard {2} (Whenever this creature becomes the target of a spell or "
                    "ability an opponent controls, counter it unless that player pays {2}.)",
     "keywords": ["Ward"]},
    {"name": "Marauder", "mana_cost": "{6}{B}", "type_line": "Creature — Specter Rogue",
     "oracle_text": "This spell costs {1} less to cast for each creature card in your graveyard.\n"
                    "Flying\nWhen this creature enters, any number of target opponents each "
                    "discard a card. For each of those opponents who didn't discard a card with "
                    "mana value 4 or greater, draw a card.", "keywords": ["Flying"]},
    {"name": "Cast Digger", "mana_cost": "{4}{B}", "type_line": "Creature — Zombie",
     "oracle_text": "When you cast this spell, return target creature card from your graveyard to "
                    "your hand.\nFlying", "keywords": ["Flying"]},
    # Inflected verbs reading an opponent's library or hand.
    {"name": "Parley", "mana_cost": "{4}{G}", "type_line": "Sorcery",
     "oracle_text": "Parley — Each player reveals the top card of their library. For each nonland "
                    "card revealed this way, you create a 3/3 green Elephant creature token. Then "
                    "each player draws a card.", "keywords": ["Parley"]},
    {"name": "Kanzashi", "mana_cost": "{1}{B}{R}", "type_line": "Legendary Artifact",
     "oracle_text": "{2}, {T}: Target opponent exiles the top card of their library. You may play "
                    "that card this turn.", "keywords": []},
    {"name": "Cylix", "mana_cost": "{4}", "type_line": "Artifact",
     "oracle_text": "{3}, {T}: Target player looks at the top three cards of their library, puts "
                    "one of them back on top of their library, then exiles the rest.",
     "keywords": []},
    {"name": "Subcontract", "mana_cost": "{B}", "type_line": "Sorcery",
     "oracle_text": "A person outside the game looks at target opponent's hand and chooses a "
                    "nonland card from it. That player discards that card.", "keywords": []},
    # Graveyard keywords whose only graveyard wording is reminder text.
    {"name": "Forager", "mana_cost": "{1}{G}", "type_line": "Creature — Squirrel Warrior",
     "oracle_text": "Offspring {2} (You may pay an additional {2} as you cast this spell. If you "
                    "do, when this creature enters, create a 1/1 token copy of it.)\nWhen this "
                    "creature enters, you may forage. If you do, put two +1/+1 counters on it. "
                    "(To forage, exile three cards from your graveyard or sacrifice a Food.)",
     "keywords": ["Offspring", "Forage"]},
    {"name": "Inspector", "mana_cost": "{1}{G}", "type_line": "Creature — Elf Detective",
     "oracle_text": "As an additional cost to cast this spell, you may collect evidence 6. (Exile "
                    "cards with total mana value 6 or greater from your graveyard.)\nReach\nWhen "
                    "this creature enters, if evidence was collected, put a +1/+1 counter on "
                    "target creature and you gain 2 life.",
     "keywords": ["Reach", "Collect evidence"]},
    {"name": "Stonetree // Strider", "layout": "transform",
     "type_line": "Artifact // Artifact Creature — Golem", "keywords": ["Craft"],
     "card_faces": [
         {"name": "Stonetree", "mana_cost": "{2}{G}",
          "oracle_text": "When this artifact enters, look at the top six cards of your library. "
                         "You may put a land card from among them onto the battlefield tapped. Put "
                         "the rest on the bottom in a random order.\nCraft with Cave {5}{G} "
                         "({5}{G}, Exile this artifact, Exile a Cave you control or a Cave card "
                         "from your graveyard: Return this card transformed under its owner's "
                         "control. Craft only as a sorcery.)"},
         {"name": "Strider", "mana_cost": "", "oracle_text": ""}]},
    {"name": "Rhythm", "mana_cost": "{X}{G}{G}", "type_line": "Sorcery",
     "oracle_text": "Search your library for a creature card with mana value X or less, put it "
                    "onto the battlefield, then shuffle.\nHarmonize {X}{G}{G}{G}{G} (You may cast "
                    "this card from your graveyard for its harmonize cost. You may tap a creature "
                    "you control to reduce that cost by an amount of generic mana equal to its "
                    "power. Then exile this spell.)", "keywords": ["Harmonize"]},
    {"name": "Snoop // Glimpse", "layout": "adventure",
     "type_line": "Creature — Faerie // Instant — Adventure", "keywords": [],
     "card_faces": [{"name": "Snoop", "mana_cost": "{1}{U}", "oracle_text": "Flying"},
                    {"name": "Glimpse", "mana_cost": "{U}",
                     "oracle_text": "Look at target player's hand.\nDraw a card."}]},
    # A logged "put a +1/+1 counter" can't say whether it was the ability or the trigger.
    {"name": "Counter Elf", "mana_cost": "{1}{G}", "type_line": "Creature — Elf",
     "oracle_text": "{2}: Put a +1/+1 counter on target creature.\nWhen this creature enters, "
                    "you may pay {1}. When you do, put a +1/+1 counter on target creature.",
     "keywords": []},
    # Its trigger's text contains Pump Bear's pump, but its only activated ability is trample.
    {"name": "Rage Bear", "mana_cost": "{1}{G}", "type_line": "Creature — Bear",
     "oracle_text": "{1}: This creature gains trample until end of turn.\nWhenever this "
                    "creature attacks, this creature gets +1/+1 until end of turn.",
     "keywords": []},
    # Scryfall says "this land" where 17Lands logs "Sacrifice CARDNAME".
    {"name": "Fetch Hole", "mana_cost": "", "type_line": "Land",
     "oracle_text": "{T}, Sacrifice this land: Search your library for a basic land card, put it "
                    "onto the battlefield tapped, then shuffle.", "keywords": []},
    {"name": "Halfling Scout", "mana_cost": "{3}{G}", "type_line": "Creature — Halfling",
     "oracle_text": "Halflingcycling {2} ({2}, Discard this card: Search your library for a "
                    "Halfling card, reveal it, put it into your hand, then shuffle.)",
     "keywords": ["Halflingcycling"]},
    {"name": "Land Seeker", "mana_cost": "{4}{G}", "type_line": "Creature — Beast",
     "oracle_text": "Basic landcycling {1}{G} ({1}{G}, Discard this card: Search your library "
                    "for a basic land card, reveal it, put it into your hand, then shuffle.)",
     "keywords": ["Basic landcycling"]},
    # On the opponent's battlefield, its discard picks from their placeholder hand.
    {"name": "Looter Imp", "mana_cost": "{1}{B}", "type_line": "Creature — Imp",
     "oracle_text": "Whenever this creature attacks, draw a card, then discard a card.",
     "keywords": []},
    # Opponent discards (rebuilt_gaps): what the opponent's placeholder hand would pay rejects;
    # what the expert's known hand pays doesn't.
    {"name": "Rant Goblin", "mana_cost": "{2}{B}", "type_line": "Creature — Goblin",
     "oracle_text": "When this creature enters, each opponent discards a card.", "keywords": []},
    {"name": "Spite Imp", "mana_cost": "{2}{B}", "type_line": "Creature — Imp",
     "oracle_text": "When this creature enters, target player discards a card.", "keywords": []},
    {"name": "Loot Dwarf", "mana_cost": "{1}{R}", "type_line": "Creature — Dwarf",
     "oracle_text": "{1}, {T}, Discard a card: Draw a card.", "keywords": []},
    {"name": "Rage Dwarf", "mana_cost": "{1}{R}", "type_line": "Creature — Dwarf",
     "oracle_text": "{1}, {T}, Discard a card: Draw a card.\n{2}, Discard a card: This creature "
                    "gets +2/+0 until end of turn.", "keywords": []},
    # Its granted {T} ability is its creatures' to pay, not its own: being sick doesn't stop it.
    {"name": "Loot Lord", "mana_cost": "{2}{R}", "type_line": "Creature — Dwarf",
     "oracle_text": "Creatures you control have \"{T}, Discard a card: Draw a card.\"",
     "keywords": []},
    {"name": "Grim Tithe", "mana_cost": "{2}{B}", "type_line": "Creature — Horror",
     "oracle_text": "When this creature enters, each player discards a card.", "keywords": []},
    {"name": "Choice Imp", "mana_cost": "{1}{B}", "type_line": "Creature — Imp",
     "oracle_text": "Whenever this creature attacks, you may discard a card. If you do, draw a "
                    "card.", "keywords": []},
    {"name": "Wheel Imp", "mana_cost": "{1}{U}", "type_line": "Creature — Imp",
     "oracle_text": "When this creature enters, target player draws two cards, then discards a "
                    "card.", "keywords": []},
    # Its "target player discards" is a pass case, but the draw-then-discard around it rejects.
    {"name": "Wheel Twin", "mana_cost": "{1}{U}", "type_line": "Creature — Imp",
     "oracle_text": "When this creature enters, target player draws two cards, then target "
                    "player discards a card.", "keywords": []},
    {"name": "Ward Wall", "mana_cost": "{1}{U}", "type_line": "Creature — Wall",
     "oracle_text": "Ward—Discard a card.", "keywords": ["Ward"]},
    # Unlike Threshold Bird's count, it cares what the graveyard's cards are.
    {"name": "Grave Counter", "mana_cost": "{2}{B}", "type_line": "Creature — Zombie",
     "oracle_text": "This creature gets +1/+1 for each creature card in your graveyard.",
     "keywords": []},
    # Its quality comes after the count, so the count alone doesn't say it only counts.
    {"name": "Value Bird", "mana_cost": "{1}{U}", "type_line": "Creature — Bird",
     "oracle_text": "This creature gets +1/+1 as long as there are seven or more cards in your "
                    "graveyard with mana value 2 or greater.", "keywords": []},
    # Castable from a graveyard, where it reads that graveyard.
    {"name": "Grave Echo", "mana_cost": "{1}{B}", "type_line": "Sorcery",
     "oracle_text": "Return target creature card from your graveyard to your hand.\n"
                    "Flashback {3}{B}", "keywords": ["Flashback"]},
    # Logged triggers (matching.logged_triggers): one trigger, and two on one card.
    {"name": "Pridemate", "mana_cost": "{1}{W}", "type_line": "Creature — Cat Soldier",
     "oracle_text": "Whenever you gain life, put a +1/+1 counter on this creature.",
     "keywords": []},
    {"name": "Rigger", "mana_cost": "{2}", "type_line": "Creature — Human",
     "oracle_text": "When this creature enters, attach target Equipment you control to up to one "
                    "target creature you control, then draw a card.", "keywords": []},
    {"name": "Twin Lynx", "mana_cost": "{2}{W}", "type_line": "Creature — Cat",
     "oracle_text": "When this creature enters, you gain 2 life.\nWhenever this creature "
                    "attacks, draw a card.", "keywords": []},
    # Its trigger's effect is a cantrip's whole text (Peek's, Quest's): a cast spell's own text is
    # no evidence of the trigger.
    {"name": "Owl", "mana_cost": "{1}{U}", "type_line": "Creature — Bird",
     "oracle_text": "When this creature enters, draw a card.", "keywords": []},
    # Its trigger's tail is Late Saga's chapter I, so that chapter's firing must satisfy it too.
    {"name": "Life Imp", "mana_cost": "{1}{W}", "type_line": "Creature — Imp",
     "oracle_text": "When this creature enters, you gain 1 life.", "keywords": []},
    # A legendary writes its short name where 17Lands logs CARDNAME.
    {"name": "Tstbo, Luckwearer", "mana_cost": "{1}{G}", "type_line": "Legendary Creature — Human",
     "oracle_text": "Whenever Tstbo deals combat damage to a player, draw a card, then discard a "
                    "card.\n{1}: Tstbo gets +1/+0 until end of turn.", "keywords": []},
    {"name": "Tstkin, Warden // Errand of Tstkin", "layout": "adventure",
     "type_line": "Legendary Creature — Human // Instant — Adventure", "keywords": [],
     "card_faces": [{"name": "Tstkin, Warden", "mana_cost": "{1}{W}", "oracle_text": "Vigilance"},
                    {"name": "Errand of Tstkin", "mana_cost": "{W}",
                     "oracle_text": "Draw a card."}]},
    # Prepare: the spell face is cast from a copy while its creature is prepared. Two creatures can
    # share a spell's name (FRA's Seed Suture), each with its own 17Lands card ID.
    {"name": "Tst Prepper // Tst Suture", "layout": "prepare",
     "type_line": "Creature — Elf // Sorcery", "keywords": [],
     "card_faces": [{"name": "Tst Prepper", "mana_cost": "{1}{G}", "oracle_text": "Reach"},
                    {"name": "Tst Suture", "mana_cost": "{G}", "oracle_text": "You gain 2 life."}]},
    {"name": "Tst Other // Tst Suture", "layout": "prepare",
     "type_line": "Creature — Elf // Sorcery", "keywords": [],
     "card_faces": [{"name": "Tst Other", "mana_cost": "{1}{G}", "oracle_text": "Reach"},
                    {"name": "Tst Suture", "mana_cost": "{G}", "oracle_text": "You gain 2 life."}]},
    # An empowering spell makes a planeswalker token that dies to its own ability: 17Lands logs the
    # ability but no end-of-turn list has the token. Its texts collide with the triggers below.
    {"name": "Tst Empower", "mana_cost": "{1}{U}", "type_line": "Sorcery",
     "oracle_text": "Create a Tst Walker token.", "keywords": [],
     "all_parts": [{"component": "combo_piece", "name": "Tst Empower"},
                   {"component": "token", "name": "Tst Walker"}]},
    {"name": "Tst Walker", "layout": "token", "type_line": "Token Legendary Planeswalker — Tst",
     "oracle_text": "+1: You gain 1 life.\n\u22121: Surveil 1.\n\u22123: Draw a card.\n"
                    "\u22125: Tst Walker deals 2 damage to any target.", "keywords": []},
    {"name": "Tst Seer", "mana_cost": "{1}{U}", "type_line": "Creature — Human",
     "oracle_text": "When this creature enters, surveil 1.", "keywords": []},
    {"name": "Tst Sculptor", "mana_cost": "{1}{U}", "type_line": "Creature — Human",
     "oracle_text": "Whenever you activate a loyalty ability, if you removed two or more loyalty "
                    "counters to activate it, draw a card.", "keywords": []},
    {"name": "Tst Reflex", "mana_cost": "{1}{R}", "type_line": "Creature — Human",
     "oracle_text": "When this creature enters, you may discard a card. When you do, this "
                    "creature deals 2 damage to any target.", "keywords": []},
    {"name": "Tst Chooser", "mana_cost": "{1}{R}", "type_line": "Creature — Human",
     "oracle_text": "Whenever this creature attacks, choose one \u2014\n\u2022 Surveil 1.",
     "keywords": []},
    {"name": "Tst Maybe", "mana_cost": "{1}{R}", "type_line": "Creature — Human",
     "oracle_text": "When this creature enters, you may surveil 1.", "keywords": []},
    {"name": "Tst Painter", "mana_cost": "{1}{R}", "type_line": "Creature — Human",
     "oracle_text": "When this creature enters, choose a color.", "keywords": []},
    {"name": "Tst Hasty // Tst Trick", "layout": "prepare",
     "type_line": "Creature — Elf // Instant", "keywords": [],
     "card_faces": [{"name": "Tst Hasty", "mana_cost": "{1}{G}", "oracle_text": "Reach"},
                    {"name": "Tst Trick", "mana_cost": "{G}",
                     "oracle_text": "Tst Trick deals 1 damage to any target."}]},
]  # fmt: skip


META_DEFAULTS: dict[str, Any] = {
    "expansion": "TST",
    "event_type": "PremierDraft",
    "draft_id": "d1",
    "match_number": 1,
    "game_number": 1,
    "rank": "mythic",
    "win_rate_bucket": 0.62,
    "n_games_bucket": 100,
    "num_turns": 4,
    "won": True,
    "deck": {},
    "mulligans": 0,
}


def game_row(**overrides: str) -> dict[str, str]:
    """One replay row with the game-level columns only; turn columns come in via overrides."""
    row = {
        "expansion": "TST",
        "event_type": "PremierDraft",
        "draft_id": "d1",
        "match_number": "1",
        "game_number": "1",
        "rank": "mythic",
        "user_game_win_rate_bucket": "0.62",
        "user_n_games_bucket": "100",
        "on_play": "True",
        "num_turns": "4",
        "won": "True",
        "opening_hand": "1|10",
    }
    return row | overrides


def write_replay(
    path: Path, rows: list[dict[str, str]], extra_raw_lines: Sequence[str] = ()
) -> Path:
    header = list(dict.fromkeys(k for r in rows for k in r))
    with gzip.open(path, "wt", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows([r.get(k, "") for k in header] for r in rows)
        f.writelines(line + "\r\n" for line in extra_raw_lines)
    return path


def write_oracle_jsonl(path: Path, cards: list[dict]) -> Path:
    with gzip.open(path, "wt", encoding="utf-8") as f:
        f.writelines(json.dumps(c) + "\n" for c in cards)
    return path


def write_cards_csv(path: Path, rows: list[tuple[int, str, str, str, str, int]]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "id",
                "expansion",
                "name",
                "rarity",
                "color_identity",
                "mana_value",
                "types",
                "is_booster",
            ]
        )
        for arena_id, expansion, name, rarity, types, mana_value in rows:
            w.writerow([arena_id, expansion, name, rarity, "", f"{mana_value}.0", types, "True"])
    return path


def write_abilities_csv(path: Path, rows: list[tuple[int, str]]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "text"])
        w.writerows(rows)
    return path


LOOKUP_CARDS = [
    (1, "TST", "Forest", "basic", "Land - Forest", 0),
    (2, "TST", "Swamp", "basic", "Land - Swamp", 0),
    (3, "TST", "Tapland", "common", "Land", 0),
    (4, "TST", "Checkland", "uncommon", "Land", 0),
    (5, "TST", "Dual", "common", "Land", 0),
    (10, "TST", "Bear", "common", "Creature - Bear", 2),
    (11, "TST", "Hawk", "common", "Creature - Bird", 2),
    (12, "TST", "Sac Imp", "common", "Creature - Imp", 2),
    (13, "TST", "Mana Elf", "common", "Creature - Elf", 1),
    (14, "TST", "Pinger", "uncommon", "Creature - Goblin", 3),
    (15, "TST", "Tapper", "common", "Instant", 1),
    (16, "TST", "Frost Lock", "common", "Sorcery", 2),
    (17, "TST", "Ice Aura", "common", "Enchantment - Aura", 2),
    (18, "TST", "Quest", "common", "Sorcery - Adventure", 1),
    (19, "TST", "Treasure Maker", "common", "Creature - Dwarf", 3),
    (21, "TST", "Pump Bear", "common", "Creature - Bear", 2),
    (22, "TST", "Echo Bolt", "common", "Instant", 1),
    (23, "TST", "Sleepy Dwarf", "rare", "Legendary Creature - Dwarf", 3),
    (24, "TST", "Grip Aura", "common", "Enchantment - Aura", 3),
    (26, "TST", "Gone Fishing", "common", "Sorcery", 3),
    (27, "TST", "Splendor", "rare", "Enchantment", 2),
    (28, "TST", "Growth Aura", "common", "Enchantment - Aura", 1),
    (29, "TST", "Decree", "rare", "Sorcery", 4),
    (30, "TST", "Reducer", "rare", "Creature - Human Wizard", 2),
    (31, "TST", "Boat", "uncommon", "Artifact - Vehicle", 3),
    (32, "TST", "Elf Lord", "uncommon", "Creature - Elf", 3),
    (33, "TST", "Zero Imp", "common", "Creature - Imp", 1),
    (34, "TST", "Seedborn", "rare", "Creature - Elemental", 3),
    (35, "TST", "Haste Lord", "uncommon", "Creature - Goblin", 3),
    (36, "TST", "Ori", "uncommon", "Creature - Dwarf", 3),
    (37, "TST", "Bounce", "common", "Instant", 2),
    (38, "TST", "Tax", "common", "Instant", 2),
    (39, "TST", "Notary", "rare", "Creature - Halfling", 4),
    (40, "TST", "Blinker", "rare", "Creature - Elf", 3),
    (41, "TST", "Self Haste", "uncommon", "Creature - Goblin", 2),
    (42, "TST", "Treasure Drake", "rare", "Creature - Dragon", 5),
    (43, "TST", "Rally", "common", "Instant", 2),
    (44, "TST", "Orrery", "rare", "Artifact", 5),
    (45, "TST", "Green Reducer", "uncommon", "Creature - Elf", 2),
    (46, "TST", "Flash Bard", "rare", "Creature - Human", 3),
    (47, "TST", "Hero", "common", "Creature - Human", 2),
    (49, "TST", "Night Wolf", "common", "Creature - Werewolf", 0),
    (52, "TST", "Grave Digger", "common", "Creature - Zombie", 4),
    (53, "TST", "Mill Spell", "common", "Sorcery", 1),
    (57, "TST", "Plunder", "common", "Sorcery", 2),
    (58, "TST", "Rescue Aura", "common", "Enchantment - Aura", 2),
    (59, "TST", "Partings", "common", "Instant", 3),
    (60, "TST", "Hand Saga", "uncommon", "Enchantment - Saga", 3),
    (61, "TST", "Late Saga", "uncommon", "Enchantment - Saga", 3),
    (62, "TST", "Inside Peek", "rare", "Sorcery", 1),
    (63, "TST", "Peek", "common", "Instant", 1),
    (64, "TST", "Threshold Bird", "common", "Creature - Bird", 2),
    (65, "TST", "Terror", "common", "Creature - Serpent", 7),
    (66, "TST", "Marauder", "uncommon", "Creature - Specter Rogue", 7),
    (67, "TST", "Cast Digger", "uncommon", "Creature - Zombie", 5),
    (68, "TST", "Parley", "uncommon", "Sorcery", 5),
    (69, "TST", "Kanzashi", "rare", "Legendary Artifact", 3),
    (70, "TST", "Cylix", "rare", "Artifact", 4),
    (71, "TST", "Subcontract", "common", "Sorcery", 1),
    (72, "TST", "Forager", "common", "Creature - Squirrel Warrior", 2),
    (73, "TST", "Inspector", "common", "Creature - Elf Detective", 2),
    (74, "TST", "Stonetree", "rare", "Artifact", 3),
    (75, "TST", "Rhythm", "rare", "Sorcery", 2),
    (76, "TST", "Snoop", "common", "Creature - Faerie", 2),
    (77, "TST", "Glimpse", "common", "Instant - Adventure", 1),
    (78, "TST", "Counter Elf", "common", "Creature - Elf", 2),
    (79, "TST", "Short Sword", "common", "Artifact - Equipment", 1),
    (80, "TST", "Fetch Hole", "common", "Land", 0),
    (81, "TST", "Halfling Scout", "common", "Creature - Halfling", 4),
    (82, "TST", "Land Seeker", "common", "Creature - Beast", 5),
    (83, "TST", "Pridemate", "common", "Creature - Cat Soldier", 2),
    (84, "TST", "Twin Lynx", "common", "Creature - Cat", 3),
    (85, "TST", "Owl", "common", "Creature - Bird", 2),
    (87, "TST", "Rigger", "common", "Creature - Human", 2),
    (86, "TST", "Life Imp", "common", "Creature - Imp", 2),
    (88, "TST", "Magnificent End", "common", "Instant", 5),
    (89, "TST", "Knife", "common", "Creature - Goblin", 2),
    (90, "TST", "Convoker", "common", "Instant", 4),
    (91, "TST", "Delver", "common", "Instant", 5),
    (92, "TST", "Shore Up", "common", "Instant", 1),
    (93, "TST", "Scaled Bolt", "common", "Instant", 3),
    (94, "TST", "Untapper", "common", "Creature - Elf", 3),
    (95, "TST", "Tstbo, Luckwearer", "rare", "Legendary Creature - Human", 2),
    (96, "TST", "Tst Prepper", "common", "Creature - Elf", 2),
    (97, "TST", "Tst Suture", "common", "Sorcery", 1),  # Tst Prepper's own row
    (98, "TST", "Tst Other", "common", "Creature - Elf", 2),
    (99, "TST", "Tst Suture", "common", "Sorcery", 1),  # Tst Other's row: same name, own ID
    (100, "TST", "Tst Hasty", "common", "Creature - Elf", 2),
    (101, "TST", "Tst Trick", "common", "Instant", 1),
    (102, "TST", "Tst Empower", "common", "Sorcery", 2),
    (103, "TST", "Tst Seer", "common", "Creature - Human", 2),
    (104, "TST", "Tst Sculptor", "common", "Creature - Human", 2),
    (105, "TST", "Tst Reflex", "common", "Creature - Human", 2),
    (106, "TST", "Tst Chooser", "common", "Creature - Human", 2),
    (107, "TST", "Tst Maybe", "common", "Creature - Human", 2),
    (108, "TST", "Tst Painter", "common", "Creature - Human", 2),
    (20, "TTST", "Treasure", "token", "Artifact - Treasure", 0),
]
LOOKUP_ABILITIES = [
    (205208, "Ferocious — At the beginning of combat, put a +1/+1 counter on CARDNAME."),
    (205157, "Whenever you cast a noncreature spell, amass Goblins 1."),
    (300, "{T}: CARDNAME deals 1 damage to any target."),
    (301, "Crew 1 (Tap any number of untapped creatures you control with total power 1 or more.)"),
    (302, "When CARDNAME enters, create a Treasure token."),
    (303, "At the beginning of your first main phase, add {oRoR}."),  # 17Lands' notation
    (304, "When CARDNAME enters, add X mana of any one color."),
    (305, "When CARDNAME enters, tap target creature."),
    (306, "Creatures you control gain vigilance until end of turn."),
    (307, "When CARDNAME enters, untap another target creature you control."),
    (308, "Tap another untapped creature you control: CARDNAME gets +1/+1 until end of turn."),
    (
        309,
        "When CARDNAME enters, return target creature card from your graveyard to the battlefield.",
    ),
    (1003, "{oT}: Add {oB}."),  # Swamp's own mana ability, which 17Lands also logs
    (310, "CARDNAME gets +1/+1 until end of turn."),  # Pump Bear's pump, as 17Lands logs it
    (311, "Put a +1/+1 counter on target creature."),  # Counter Elf's ability or its reflexive tail
    (
        312,
        "{oT}, Sacrifice CARDNAME: Search your library for a basic land card, put it onto the "
        "battlefield tapped, then shuffle.",
    ),
    (313, "Halflingcycling {o2}"),
    (314, "Basic landcycling {o1oG}"),
    (315, "Whenever you gain life, put a +1/+1 counter on CARDNAME."),  # Pridemate's trigger
    (316, "Draw a card."),  # Owl's trigger tail, or a cantrip's text
    (317, "You gain 1 life."),  # Late Saga's chapter I, or Life Imp's trigger tail
    (318, "When CARDNAME enters, return target creature card from your graveyard to your hand."),
    # Rigger's trigger has two targets: whole, and its target-free tail.
    (
        319,
        "When CARDNAME enters, attach target Equipment you control to up to one target creature "
        "you control, then draw a card.",
    ),
    (320, "Then draw a card."),
    (321, "Whenever CARDNAME deals combat damage to a player, draw a card, then discard a card."),
    (322, "{1}: CARDNAME gets +1/+0 until end of turn."),
    (323, "Surveil 1."),  # Tst Walker's -1, or Tst Seer's trigger tail
    (324, "When CARDNAME enters, surveil 1."),
    (325, "CARDNAME deals 2 damage to any target."),  # Tst Walker's -5, or Tst Reflex's tail
]


def write_lookup_files(data_dir: Path) -> Path:
    paths.raw_dir(data_dir).mkdir(parents=True, exist_ok=True)
    write_cards_csv(paths.cards_csv(data_dir), LOOKUP_CARDS)
    write_abilities_csv(paths.abilities_csv(data_dir), LOOKUP_ABILITIES)
    write_oracle_jsonl(paths.oracle_file(data_dir), ORACLE_CARDS)
    return data_dir


@pytest.fixture
def lk(tmp_path) -> Lookups:
    d = write_lookup_files(tmp_path / "lookups")
    return Lookups.load(
        "TST",
        CardDb.from_csv(paths.cards_csv(d)),
        AbilityDb.from_csv(paths.abilities_csv(d)),
        OracleDb.from_jsonl_gz(paths.oracle_file(d)),
    )


# On the draw: the opponent starts turn 3 with two Swamps and a Bear (user turn 2's end), plays
# a third Swamp and spends all three; user turn 3 follows with no opponent spending, so the
# opponent is provably tapped out at user turn 3.
TAPPED_OUT_COLUMNS = {
    "on_play": "False",
    "oppo_turn_2_eot_user_life": "20.0",
    "oppo_turn_2_eot_oppo_life": "20.0",
    "oppo_turn_2_eot_oppo_lands_in_play": "2|2",
    "oppo_turn_2_eot_oppo_creatures_in_play": "10",
    "oppo_turn_2_eot_oppo_cards_in_hand": "5.0",
    "user_turn_2_eot_user_life": "20.0",
    "user_turn_2_eot_oppo_life": "20.0",
    "user_turn_2_eot_oppo_lands_in_play": "2|2",
    "user_turn_2_eot_oppo_creatures_in_play": "10",
    "user_turn_2_eot_oppo_cards_in_hand": "5.0",
    "oppo_turn_3_lands_played": "2",
    "oppo_turn_3_eot_user_life": "20.0",
    "oppo_turn_3_eot_oppo_life": "20.0",
    "oppo_turn_3_eot_user_cards_in_hand": "1|10",
    "oppo_turn_3_eot_user_lands_in_play": "1|1",
    "oppo_turn_3_eot_oppo_lands_in_play": "2|2|2",
    "oppo_turn_3_oppo_mana_spent": "3.0",
    "oppo_turn_3_eot_oppo_creatures_in_play": "10",
    "oppo_turn_3_eot_oppo_cards_in_hand": "4.0",
    "user_turn_3_eot_user_life": "20.0",
    "user_turn_3_eot_oppo_life": "20.0",
    "user_turn_3_oppo_mana_spent": "0.0",
}


def qualifying_row(**overrides: str) -> dict[str, str]:
    """A mythic game whose user turn 3 passes every candidate filter: the opponent's Bear attacked
    last turn (so it is tapped), and the user plays a Forest, casts a Bear, attacks, and the
    opponent's Bear is gone by end of turn."""
    return game_row(
        **{
            **TAPPED_OUT_COLUMNS,
            "oppo_turn_3_creatures_attacked": "10",
            "user_turn_3_lands_played": "1",
            "user_turn_3_creatures_cast": "10",
            "user_turn_3_creatures_attacked": "10",
            "user_turn_3_eot_user_lands_in_play": "1|1|1",
            "user_turn_3_eot_user_creatures_in_play": "10",
            "user_turn_3_eot_oppo_lands_in_play": "2|2|2",
            "user_turn_3_eot_oppo_cards_in_hand": "4.0",
            **overrides,
        }
    )


def build_data_dir(tmp_path: Path, rows: list[dict[str, str]]) -> Path:
    """A data directory laid out like data/, with a TST replay file and the lookup files."""
    data = write_lookup_files(tmp_path / "data")
    write_replay(paths.replay_file("TST", data_dir=data), rows)
    return data


def tapped_out_game(tmp_path: Path, **overrides: str) -> Game:
    rows = [game_row(**{**TAPPED_OUT_COLUMNS, **overrides})]
    (g,) = iter_games(write_replay(tmp_path / "tapped_out.csv.gz", rows))
    return g
