from collections import Counter

import pytest
from wtp import held
from wtp.oracle import OracleCard


@pytest.mark.parametrize(
    ("text", "gains"),
    [
        ("Target creature gets +1/+1 and gains hexproof until end of turn. Untap it.", False),
        ("Untap target land.", True),
        ("Add {R}{R}.", True),
        ("Spells you cast cost {1} less to cast.", True),
        ("Return target creature to its owner's hand.", False),
        ("Create a Treasure token.", True),
        ("This spell costs {3} less to cast if it targets a tapped creature.", False),
        ("CARDNAME costs {1} less to cast.", False),
        ("Magnificent End costs {3} less to cast. Spells you cast cost {1} less.", True),
        # "this turn costs" is another spell's reduction, not a card's own.
        ("The next instant or sorcery spell you cast this turn costs {1} less to cast.", True),
        ("This spell costs {1} less to cast for each attacking creature.", False),
        ("This land costs {1} less to cast.", False),
    ],
)
def test_what_counts_as_gaining_mana(text, gains):
    assert held._gains_mana(text, "Magnificent End") is gains


def test_a_count_scaled_cast_is_no_evidence(lk):
    # How far its own cost fell is the opponent's turn's to say, so a cast shows nothing.
    cast = Counter({"Scaled Bolt": 1, "Bounce": 1})
    assert held._shows("Scaled Bolt", None, cast, (), lk) is False
    assert held._shows("Bounce", None, cast, (), lk) is True


def test_shows_matches_an_ability_written_with_the_short_name(lk):
    # The oracle says "Tstbo gets"; 17Lands logs CARDNAME, which normalises to the same "~".
    logged = ("~ gets +1/+0 until end of turn.",)
    assert held._shows("Tstbo, Luckwearer", "{1}: CARDNAME gets +1/+0", Counter(), logged, lk)


def test_a_doesnt_untap_clause_is_no_untap():
    text = "Tap target creature. It doesn't untap during its controller's next untap step."
    assert held._gains_mana(text, reuse=True) is False


def test_untapping_anything_gains_mana_only_where_it_can_be_reused():
    assert held._gains_mana("Untap target creature.") is False
    assert held._gains_mana("Untap target creature.", reuse=True) is True


def _perm(name: str, text: str) -> OracleCard:
    return OracleCard(name, "{2}", "Creature", text, (), "normal", (name,))


@pytest.mark.parametrize(
    ("text", "gain"),
    [
        ("When this creature enters or dies, create a Treasure token.", True),
        ("Whenever this creature attacks or blocks, add {R}.", True),
        ("Whenever this creature or another creature enters, create a Treasure token.", True),
        ("When this creature enters, create a Treasure token.", False),
        ("Whenever this creature attacks, add {R}.", False),
        # An untap trigger in a modal bullet is still a trigger.
        ("Choose one — • When this creature dies, untap target land.", True),
        ("Choose one --\n• Whenever an opponent draws, untap all lands you control.", True),
    ],
)
def test_their_turn_gain_reads_whole_trigger_conditions(text, gain):
    assert held._their_turn_gain(_perm("Noggle Robber", text)) is gain
