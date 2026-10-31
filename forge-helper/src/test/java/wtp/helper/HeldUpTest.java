// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.testng.annotations.Test;

/**
 * What the expert still holds up when their turn ends: every play of theirs that could be cast or activated on
 * the opponent's turn, at its cheapest, and is payable from what they left untapped.
 */
public class HeldUpTest extends ForgeTest {
    private static final String QUIET = "{\"expert\":[],\"opponent\":[]}";
    private static final String[] NONE = {};

    /** A card is {@code name}, {@code name!} (summoning sick), {@code name~} (tapped) or {@code T:script} (a token). */
    private static String list(String... names) {
        StringBuilder b = new StringBuilder();
        int id = 100;
        for (String n : names) {
            boolean sick = n.endsWith("!"), tapped = n.endsWith("~"), token = n.startsWith("T:");
            String name = n.replaceAll("[!~]$", "").replace("T:", "");
            if (b.length() > 0) b.append(',');
            b.append("{\"id\":").append(id++).append(",\"name\":\"").append(name).append('"').append(sick ? ",\"sick\":true" : "")
                    .append(tapped ? ",\"tapped\":true" : "").append(token ? ",\"token\":true" : "").append('}');
        }
        return "[" + b + "]";
    }

    private static String position(String[] battlefield, String[] hand, String[] graveyard) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":" + list(battlefield) + ",\"hand\":" + list(hand) + ",\"graveyard\":"
                + list(graveyard) + ",\"library\":" + list("Forest", "Forest", "Forest") + "}}";
    }

    private static String[] a(String... xs) {
        return xs;
    }

    /** The end of a turn with no plays made; a creature that can attack is asked first, and the first option is not to. */
    private static JsonObject end(String position) {
        JsonObject r = ReplayTest.step(position, QUIET, List.of(), null, true);
        if (r.get("kind").getAsString().equals("attackers")) r = ReplayTest.step(position, QUIET, List.of(0), null, true);
        assertEquals(r.get("kind").getAsString(), "end", r.toString());
        return r;
    }

    private static JsonObject heldUp(JsonObject end) {
        assertTrue(end.has("held_up"), "no held_up on the end reply");
        return end.getAsJsonObject("held_up");
    }

    /** Each play as "name", "name: ability" or "name X=n", in the reply's order. */
    private static List<String> plays(JsonObject held, String key) {
        List<String> out = new ArrayList<>();
        for (JsonElement e : held.getAsJsonArray(key)) {
            JsonObject p = e.getAsJsonObject();
            out.add(p.get("name").getAsString() + (p.get("ability").isJsonNull() ? "" : ": " + p.get("ability").getAsString())
                    + (p.get("x").isJsonNull() ? "" : " X=" + p.get("x").getAsInt()));
        }
        return out;
    }

    private static List<String> held(String position) {
        return plays(heldUp(end(position)), "plays");
    }

    private static List<String> held(String[] battlefield, String[] hand, String[] graveyard) {
        return held(position(battlefield, hand, graveyard));
    }

    private static List<String> names(List<String> plays) {
        List<String> out = new ArrayList<>();
        for (String p : plays) out.add(p.replaceAll(": .*$| X=\\d+$", ""));
        return out;
    }

    @Test
    public void aStepWithoutTheFlagHasNoHeldUp() {
        String pos = position(a("Island"), a("Opt"), NONE);
        JsonObject r = ReplayTest.step(pos, QUIET, List.of());
        if (r.get("kind").getAsString().equals("attackers")) r = ReplayTest.step(pos, QUIET, List.of(0));
        assertEquals(r.get("kind").getAsString(), "end");
        assertTrue(!r.has("held_up"), r.toString());
    }

    /** A bug in pricing one play must not cost the step its reply: the grade for that end is a name. */
    @Test
    public void aFailureInPricingIsANamedStringAndTheStepStillReplies() {
        HeldUp.fault = sa -> { throw new IllegalStateException("boom"); };
        try {
            assertEquals(end(position(a("Island"), a("Opt"), NONE)).get("held_up").getAsString(), "held_up_error:IllegalStateException");
        } finally {
            HeldUp.fault = null;
        }
    }

    @Test
    public void anInstantIsHeldOnlyIfTheRightLandIsUp() {
        assertEquals(held(a("Island"), a("Opt"), NONE), List.of("Opt"));
        assertEquals(held(a("Forest"), a("Opt"), NONE), List.of());
        assertEquals(held(a("Island~"), a("Opt"), NONE), List.of());
    }

    /** With an empty stack there is nothing to counter, but the option is still open. */
    @Test
    public void aCounterspellIsHeldWithAnEmptyStack() {
        assertEquals(held(a("Island", "Island"), a("Counterspell"), NONE), List.of("Counterspell"));
    }

    /** End costs {1}{W} for a tapped creature, and the credit is for holding it, so no creature is needed. */
    @Test
    public void aTargetReducedSpellIsHeldAtItsReducedPriceWithoutATarget() {
        assertEquals(held(a("Plains", "Forest"), a("Magnificent End"), NONE), List.of("Magnificent End"));
        assertEquals(held(a("Plains"), a("Magnificent End"), NONE), List.of());
    }

    /** A reducer on another card needs a target that exists now: Killian's {2} off a {1}{R} Strike aimed at Killian. */
    @Test
    public void aReductionHostedElsewhereUsesTheBoardNow() {
        assertEquals(held(a("Mountain", "Killian, Ink Duelist"), a("Lightning Strike"), NONE), List.of("Lightning Strike"));
        assertEquals(held(a("Mountain"), a("Lightning Strike"), NONE), List.of());
    }

    @Test
    public void flashSorceriesAndLeyline() {
        assertEquals(held(a("Forest", "Forest"), a("Ambush Viper"), NONE), List.of("Ambush Viper"));
        assertEquals(held(a("Island", "Island", "Island"), a("Divination"), NONE), List.of());
        assertEquals(held(a("Island", "Island", "Island", "Leyline of Anticipation"), a("Divination"), NONE), List.of("Divination"));
    }

    @Test
    public void flashbackIsPricedAtItsOwnCost() {
        assertEquals(held(a("Island", "Island"), NONE, a("Think Twice")), List.of());
        assertEquals(held(a("Island", "Island", "Island"), NONE, a("Think Twice")), List.of("Think Twice"));
    }

    @Test
    public void convokeNeedsUntappedCreatures() {
        assertEquals(held(a("Forest"), a("Sprout Swarm"), NONE), List.of());
        assertEquals(held(a("Forest", "Grizzly Bears"), a("Sprout Swarm"), NONE), List.of("Sprout Swarm"));
        // A creature that entered this turn can still convoke.
        assertEquals(held(a("Forest", "Grizzly Bears!"), a("Sprout Swarm"), NONE), List.of("Sprout Swarm"));
    }

    /** The Elves can tap for mana or be tapped for convoke, never both. */
    @Test
    public void aManaCreatureCannotConvokeAndMakeMana() {
        assertEquals(held(a("Llanowar Elves"), a("Sprout Swarm"), NONE), List.of());
        assertEquals(held(a("Llanowar Elves", "Grizzly Bears"), a("Sprout Swarm"), NONE), List.of("Sprout Swarm"));
    }

    @Test
    public void delveCountsTheGraveyard() {
        assertEquals(held(a("Swamp"), a("Murderous Cut"), a("Forest", "Forest", "Forest", "Forest")), List.of("Murderous Cut"));
        assertEquals(held(a("Swamp"), a("Murderous Cut"), a("Forest", "Forest", "Forest")), List.of());
    }

    @Test
    public void xIsTheLargestAffordableAndAtLeastOne() {
        assertEquals(held(a("Island", "Island", "Island", "Island", "Island", "Island"), a("Stroke of Genius"), NONE),
                List.of("Stroke of Genius X=3"));
        assertEquals(held(a("Island", "Island", "Island"), a("Stroke of Genius"), NONE), List.of());
    }

    @Test
    public void anActivationNeedsAnUntappedNonSickSource() {
        List<String> held = held(a("Plains", "Gideon's Lawkeeper"), NONE, NONE);
        assertEquals(names(held), List.of("Gideon's Lawkeeper"));
        assertTrue(held.get(0).startsWith("Gideon's Lawkeeper: "), held.get(0));
        assertEquals(held(a("Plains", "Gideon's Lawkeeper~"), NONE, NONE), List.of());
        assertEquals(held(a("Plains", "Gideon's Lawkeeper!"), NONE, NONE), List.of());
    }

    @Test
    public void cyclingFromHandIsHeld() {
        assertEquals(names(held(a("Forest"), a("Tranquil Thicket"), NONE)), List.of("Tranquil Thicket"));
    }

    @Test
    public void aFoodSacrificesItselfAndATreasureMayPayForIt() {
        assertEquals(names(held(a("Forest", "Forest", "T:c_a_food_sac"), NONE, NONE)), List.of("Food Token"));
        assertEquals(names(held(a("Forest", "T:c_a_food_sac", "T:c_a_treasure_sac"), NONE, NONE)), List.of("Food Token"));
        assertEquals(held(a("Forest", "T:c_a_food_sac"), NONE, NONE), List.of());
    }

    /** The Treasure would have to pay the {R} and be the artifact sacrificed, which it can't do at once. */
    @Test
    public void aSacrificeCostCannotUseASourceThatAlsoPays() {
        assertEquals(held(a("Ferrovore", "T:c_a_treasure_sac"), NONE, NONE), List.of());
        assertEquals(names(held(a("Ferrovore", "Mountain", "T:c_a_treasure_sac"), NONE, NONE)), List.of("Ferrovore"));
    }

    @Test
    public void crewTakesAnUntappedCreatureOfEnoughPower() {
        assertEquals(names(held(a("Smuggler's Copter", "Grizzly Bears"), NONE, NONE)), List.of("Smuggler's Copter"));
        assertEquals(held(a("Smuggler's Copter", "Grizzly Bears~"), NONE, NONE), List.of());
    }

    @Test
    public void aCombatOnlyInstantIsHeld() {
        assertEquals(held(a("Plains", "Plains", "Plains", "Plains"), a("Angelic Favor"), NONE), List.of("Angelic Favor"));
    }

    /** The turn's activation count only resets after the end point, but the opponent's turn has a fresh one. */
    @Test
    public void anOncePerTurnActivationAlreadyUsedIsStillHeld() {
        JsonObject last = playOut(position(a("Mountain", "Mountain", "Blazing Rootwalla"), NONE, NONE), "Blazing Rootwalla", "activate");
        assertEquals(names(plays(heldUp(last), "plays")), List.of("Blazing Rootwalla"));
    }

    @Test
    public void anOnlyDuringYourTurnAbilityIsNotHeld() {
        for (String p : held(a("Cinderhaze Wretch"), NONE, NONE)) assertTrue(!p.contains("discard"), p);
    }

    @Test
    public void restrictedManaPaysOnlyWhatItAllows() {
        assertEquals(held(a("Ancient Ziggurat", "Forest"), a("Ambush Viper", "Plummet"), NONE), List.of("Ambush Viper"));
    }

    /** A mana source the payments can't model fails every play that costs mana, so the whole reply is a name. */
    @Test
    public void anUnmodeledManaSourceIsNamed() {
        String pos = position(a("Island", "Gaea's Cradle"), a("Opt"), NONE);
        assertEquals(end(pos).get("held_up").getAsString(), "unsupported_source");
    }

    /** Vivi's mana works only on its controller's own turn, so it is not mana for the opponent's (and is never modeled). */
    @Test
    public void aSourceThatWorksOnlyOnYourTurnIsNotCounted() {
        assertEquals(held(a("Island", "Vivi Ornitier"), a("Opt"), NONE), List.of("Opt"));
    }

    @Test
    public void aPhyrexianCostIsUnpriced() {
        JsonObject held = heldUp(end(position(a("Mountain"), a("Gut Shot"), NONE)));
        assertEquals(plays(held, "plays"), List.of());
        assertEquals(plays(held, "unpriced"), List.of("Gut Shot"));
    }

    /** Expedite's haste lasts until end of turn and has ended by the end point, so the sick Elves still add nothing. */
    @Test
    public void hasteGrantedThisTurnIsGone() {
        JsonObject last = playOut(position(a("Mountain", "Forest~", "Llanowar Elves!"), a("Expedite", "Giant Growth"), NONE), "Expedite", "cast");
        assertEquals(plays(heldUp(last), "plays").toString(), "[]", last.toString());
    }

    /** Plays the one allowed {@code name} with {@code action}, never attacking, and returns the end. */
    private static JsonObject playOut(String board, String name, String action) {
        String allow = "{\"expert\":[\"" + name + "\"],\"opponent\":[]}";
        List<JsonObject> run = ReplayTest.walk(board, allow, null, true, List.of(), r -> {
            List<JsonObject> o = ReplayTest.options(r);
            for (int i = 0; i < o.size(); i++) {
                String s = o.get(i).toString();
                if (s.contains("\"" + action + "\"") || s.equals("{\"attackers\":[]}")) return i;
            }
            return r.get("kind").getAsString().equals("priority") ? ReplayTest.index(r, "pass") : 0;
        });
        JsonObject last = run.get(run.size() - 1);
        assertEquals(last.get("kind").getAsString(), "end", last.toString());
        return last;
    }

    @Test
    public void heldUpLeavesTheGameUnchangedAndRunsTwiceToTheSameBytes() {
        String pos = position(a("Island", "Island", "Island"), a("Magnificent End", "Opt"), a("Think Twice"));
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        String view = View.of(e.game()).toString(), print = View.fingerprint(View.of(e.game()));
        String first = HeldUp.of(e.game()).toString();
        assertEquals(HeldUp.of(e.game()).toString(), first);
        assertEquals(View.of(e.game()).toString(), view);
        assertEquals(View.fingerprint(View.of(e.game())), print);
        assertEquals(((EnumeratingController) e.game().expert().getController()).pricing, null, "pricing mode left on");
        for (var c : e.game().expert().getCardsIn(ZoneType.Hand)) {
            for (var sa : c.getSpellAbilities()) assertTrue(sa.getTargets().isEmpty());
            if (c.getName().equals("Magnificent End")) {
                assertTrue(c.getStaticAbilities().get(0).hasParam("ValidTarget"), "End's reduction lost its target condition");
            }
        }
    }

    /** Six mana creatures that could each convoke, ten lands, and a hand of convoke, X and plain instants must price fast. */
    @Test
    public void aLargeBoardIsPricedInUnderASecond() {
        String pos = position(a("Island", "Island", "Forest", "Forest", "Swamp", "Swamp", "Mountain", "Mountain", "Plains", "Plains",
                "Llanowar Elves", "Elvish Mystic", "Birds of Paradise", "Fyndhorn Elves", "Avacyn's Pilgrim", "Noble Hierarch"),
                a("Sprout Swarm", "Stroke of Genius", "Opt", "Counterspell", "Ambush Viper", "Murderous Cut", "Giant Growth"),
                a("Forest", "Forest", "Forest", "Forest", "Forest"));
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(0),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        long t = System.nanoTime();
        HeldUp.of(e.game());
        long ms = (System.nanoTime() - t) / 1_000_000;
        assertTrue(ms < 1000, ms + " ms");
    }

    /** Past its work allowance a play is unpriced, never guessed. */
    @Test
    public void aPlayPastTheWorkAllowanceIsUnpriced() {
        HeldUp.maxWork = 1;
        try {
            JsonObject held = heldUp(end(position(a("Island", "Island"), a("Opt", "Counterspell"), NONE)));
            assertEquals(plays(held, "plays"), List.of());
            assertEquals(plays(held, "unpriced"), List.of("Counterspell", "Opt"));
        } finally {
            HeldUp.maxWork = HeldUp.MAX_WORK;
        }
    }
}
