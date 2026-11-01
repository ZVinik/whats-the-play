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

    /** A card is {@code name}, {@code name!} (summoning sick), {@code name~} (tapped), {@code T:script} (a token), any with {@code |extra} after. */
    private static String list(String... names) {
        StringBuilder b = new StringBuilder();
        int id = 100;
        for (String n : names) {
            String extra = n.contains("|") ? n.substring(n.indexOf('|')) : null;
            if (extra != null) n = n.substring(0, n.indexOf('|'));
            boolean sick = n.endsWith("!"), tapped = n.endsWith("~"), token = n.startsWith("T:");
            String name = n.replaceAll("[!~]$", "").replace("T:", "");
            if (b.length() > 0) b.append(',');
            b.append("{\"id\":").append(id++).append(",\"name\":\"").append(name).append('"').append(sick ? ",\"sick\":true" : "")
                    .append(tapped ? ",\"tapped\":true" : "").append(token ? ",\"token\":true" : "")
                    .append(extra != null ? ",\"extra\":\"" + extra + '"' : "").append('}');
        }
        return "[" + b + "]";
    }

    private static String position(String[] battlefield, String[] hand, String[] graveyard) {
        return position(battlefield, hand, graveyard, NONE, NONE);
    }

    /** Plus the expert's exile and the opponent's; ids restart per zone, which the position takes. */
    private static String position(String[] battlefield, String[] hand, String[] graveyard, String[] exile, String[] opponentExile) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":" + list(battlefield) + ",\"hand\":" + list(hand) + ",\"graveyard\":"
                + list(graveyard) + ",\"exile\":" + list(exile) + ",\"library\":" + list("Forest", "Forest", "Forest")
                + "},\"opponent\":{\"exile\":" + list(opponentExile) + "}}";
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

    /** An Unsupported that is not a mana source is named like any other failure, not thrown out of the step. */
    @Test
    public void anUnsupportedThatIsNotAManaSourceIsANamedString() {
        HeldUp.fault = sa -> { throw new Unsupported("held_up:other"); };
        try {
            assertEquals(end(position(a("Island"), a("Opt"), NONE)).get("held_up").getAsString(), "held_up_error:Unsupported");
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
        List<String> held = held(a("Cinderhaze Wretch", "Island"), a("Opt"), NONE);
        assertTrue(held.contains("Opt"), held.toString());
        for (String p : held) assertTrue(!p.contains("discards"), p);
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

    /** Gut Shot's {R/P} is paid with 2 life when no red source is up, and with the Mountain when one is. */
    @Test
    public void aPhyrexianCostIsHeldWhenLifeCanPayIt() {
        assertEquals(held(a("Island"), a("Gut Shot"), NONE), List.of("Gut Shot"));
        assertEquals(held(a("Mountain"), a("Gut Shot"), NONE), List.of("Gut Shot"));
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
        JsonObject held = HeldUp.of(e.game()).getAsJsonObject();
        long ms = (System.nanoTime() - t) / 1_000_000;
        assertTrue(ms < 1000, ms + " ms");
        assertTrue(plays(held, "plays").contains("Stroke of Genius X=13"), held.toString());
        assertEquals(plays(held, "unpriced"), List.of());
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

    private static JsonObject attackingEnd(String position) {
        JsonObject r = ReplayTest.step(position, QUIET, List.of(), null, true);
        if (r.get("kind").getAsString().equals("attackers")) {
            r = ReplayTest.step(position, QUIET, List.of(ReplayTest.options(r).size() - 1), null, true);
        }
        assertEquals(r.get("kind").getAsString(), "end", r.toString());
        return r;
    }

    @Test
    public void anAdventureInstantIsJudgedOnItsOwnFace() {
        assertEquals(held(a("Mountain", "Mountain"), a("Bonecrusher Giant"), NONE), List.of("Stomp"));
        assertEquals(held(a("Mountain"), a("Bonecrusher Giant"), NONE), List.of());
    }

    @Test
    public void aModalFaceCardWithAnInstantFrontIsHeld() {
        assertEquals(held(a("Island", "Island", "Island"), a("Sink into Stupor"), NONE), List.of("Sink into Stupor"));
    }

    /** The opponent's card on an adventure is theirs to cast, never the expert's. */
    @Test
    public void anOpponentsExiledCardIsNotHeld() {
        assertEquals(held(position(a("Mountain", "Mountain"), NONE, NONE, NONE, a("Bonecrusher Giant|OnAdventure"))), List.of());
    }

    @Test
    public void aForetoldCardIsCastForItsForetellCost() {
        assertEquals(held(position(a("Island", "Island"), NONE, NONE, a("Saw It Coming|Foretold"), NONE)), List.of("Saw It Coming"));
        assertEquals(held(position(a("Island"), NONE, NONE, a("Saw It Coming|Foretold"), NONE)), List.of());
    }

    /** Foretold this turn it can't be cast yet, but it can on the opponent's turn, which is what is held. */
    @Test
    public void aCardForetoldThisTurnIsHeldToo() {
        assertEquals(held(position(a("Island", "Island"), NONE, NONE, a("Saw It Coming|Foretold|ForetoldThisTurn"), NONE)),
                List.of("Saw It Coming"));
    }

    @Test
    public void aFaceDownCreatureCanBeTurnedUpAtItsCost() {
        List<String> two = held(a("Island", "Island", "Willbender|FaceDown"), NONE, NONE);
        assertEquals(names(two), List.of("Willbender"));
        assertTrue(two.get(0).startsWith("Willbender: "), two.get(0));
        assertEquals(held(a("Island", "Willbender|FaceDown"), NONE, NONE), List.of());
    }

    @Test
    public void aBoastAbilityIsNotHeldEvenAfterAttacking() {
        String pos = position(a("Mountain", "Arni Brokenbrow"), NONE, NONE);
        JsonObject held = heldUp(attackingEnd(pos));
        assertEquals(plays(held, "plays"), List.of());
        assertEquals(plays(held, "unpriced"), List.of());
    }

    /** Threshold fails with a short graveyard: unpriced only when the card could otherwise be activated. */
    @Test
    public void aStateConditionIsUnpricedOnlyIfNothingElseFailed() {
        JsonObject up = heldUp(end(position(a("Cephalid Coliseum", "Island"), NONE, NONE)));
        assertEquals(names(plays(up, "plays")), List.of());
        assertEquals(names(plays(up, "unpriced")), List.of("Cephalid Coliseum"));
        JsonObject tapped = heldUp(end(position(a("Cephalid Coliseum~", "Island"), NONE, NONE)));
        assertEquals(plays(tapped, "unpriced"), List.of());
        JsonObject noMana = heldUp(end(position(a("Cephalid Coliseum"), NONE, NONE)));
        assertEquals(plays(noMana, "unpriced"), List.of());
    }

    @Test
    public void aMayFlashCostSorceryIsHeldWithTheFlashCostAdded() {
        // Ghitu Fire is {X}{R}, and its flash costs {2} more: X=1 needs four mana.
        assertEquals(held(a("Mountain", "Mountain", "Mountain", "Mountain"), a("Ghitu Fire"), NONE), List.of("Ghitu Fire X=1"));
        assertEquals(held(a("Mountain", "Mountain", "Mountain"), a("Ghitu Fire"), NONE), List.of());
    }

    /** Sneak, freerunning and prowl need the expert's own combat, which the opponent's turn doesn't give them. */
    @Test
    public void sneakFreerunningAndProwlAreNotHeld() {
        for (String[] c : new String[][] {{"Donatello's Technique", "Island"}, {"Chain Assassination", "Swamp", "Swamp"},
                {"Latchkey Faerie", "Island", "Island", "Island"}}) {
            JsonObject h = heldUp(end(position(a(java.util.Arrays.copyOfRange(c, 1, c.length)), a(c[0]), NONE)));
            assertEquals(plays(h, "plays"), List.of(), c[0]);
            assertEquals(plays(h, "unpriced"), List.of(), c[0]);
        }
    }

    /** Spectacle and surge wait on something happening this turn that the opponent's turn could bring: unpriced. */
    @Test
    public void spectacleAndSurgeAreUnpriced() {
        JsonObject spectacle = heldUp(end(position(a("Swamp"), a("Body Count"), NONE)));
        assertEquals(plays(spectacle, "plays"), List.of());
        assertEquals(plays(spectacle, "unpriced"), List.of("Body Count"));
        JsonObject surge = heldUp(end(position(a("Mountain", "Mountain"), a("Fall of the Titans"), NONE)));
        assertEquals(plays(surge, "plays"), List.of());
        assertEquals(plays(surge, "unpriced"), List.of("Fall of the Titans"));
    }

    /** Gut Shot's {R/P}: 2 life pays it only above 2 life. */
    @Test
    public void aPhyrexianCostIsNotHeldAtTwoLifeWithoutRed() {
        String low = position(a("Island"), a("Gut Shot"), NONE).replace("\"expert\":{", "\"expert\":{\"life\":2,");
        assertEquals(held(low), List.of());
        String three = position(a("Island"), a("Gut Shot"), NONE).replace("\"expert\":{", "\"expert\":{\"life\":3,");
        assertEquals(held(three), List.of("Gut Shot"));
    }

    /** A card in the opponent's exile that the expert may play is theirs to hold. */
    @Test
    public void aCardInTheOpponentsExileTheExpertMayPlayIsHeld() {
        assertEquals(held(position(a("Island", "Island"), NONE, NONE, NONE, a("Saw It Coming|Foretold|Owner:HUMAN"))),
                List.of("Saw It Coming"));
    }

    @Test
    public void waterbendIsUnpriced() {
        JsonObject h = heldUp(end(position(a("Island", "Island", "Island", "Aang's Iceberg"), NONE, NONE)));
        assertEquals(plays(h, "plays"), List.of());
        assertEquals(names(plays(h, "unpriced")), List.of("Aang's Iceberg"));
    }

    /** The untargeted ability-level ReduceCost must not hide a play that the full price pays for. */
    @Test
    public void anUntargetedAbilityReductionStillAllowsTheFullPrice() {
        List<String> held = held(a("Balamb Garden, SeeD Academy", "Forest", "Forest", "Forest", "Forest", "Forest", "Island", "Forest"),
                NONE, NONE);
        assertEquals(names(held), List.of("Balamb Garden, SeeD Academy"));
    }

    /** Mortality Spear {2}{B}{G} costs {2} less once life was gained, and is held at that price. */
    @Test
    public void aConditionedSelfReductionIsHeldAtTheReducedPrice() {
        assertEquals(held(a("Swamp", "Forest"), a("Mortality Spear"), NONE), List.of("Mortality Spear"));
        assertEquals(held(a("Swamp"), a("Mortality Spear"), NONE), List.of());
    }

    /** Each mode is priced on its own: held if any mode is payable, whichever has the lowest mana value. */
    @Test
    public void spreeIsHeldIfAnyModeIsAffordable() {
        assertEquals(held(a("Island"), a("Three Steps Ahead"), NONE), List.of());
        assertEquals(held(a("Island", "Island", "Island"), a("Three Steps Ahead"), NONE), List.of("Three Steps Ahead"));
        // The {2} loot mode is payable though the {1}{U} counter mode is not (no second blue).
        assertEquals(held(a("Island", "Mountain", "Mountain"), a("Three Steps Ahead"), NONE), List.of("Three Steps Ahead"));
        // {R} plus the {2} pump mode, though the {R} mode would need a second red.
        assertEquals(held(a("Mountain", "Plains", "Plains"), a("Great Train Heist"), NONE), List.of("Great Train Heist"));
        assertEquals(held(a("Plains", "Plains", "Plains"), a("Great Train Heist"), NONE), List.of());
    }

    /** Tiered picks one additional cost; Fire Magic's is {0}, so {R} alone holds it. */
    @Test
    public void tieredIsPricedPerTier() {
        assertEquals(held(a("Mountain"), a("Fire Magic"), NONE), List.of("Fire Magic"));
        assertEquals(held(a("Island"), a("Fire Magic"), NONE), List.of());
    }

    /** Killian could lower a spell's price, but with no legal target now the full price still holds it. */
    @Test
    public void aReducerWithNoLegalTargetLeavesTheFullPrice() {
        assertEquals(held(a("Forest", "Forest", "Killian, Ink Duelist"), a("Naturalize"), NONE), List.of("Naturalize"));
    }

    @Test
    public void aTwoCopyPlayIsListedOnce() {
        JsonObject h = heldUp(end(position(a("Island", "Island"), a("Opt", "Opt"), NONE)));
        assertEquals(plays(h, "plays"), List.of("Opt"));
        assertEquals(plays(h, "unpriced"), List.of());
    }

    @Test
    public void aManaSourcesOwnOtherTapAbilityCannotAlsoPayItsCost() {
        assertEquals(names(held(a("Rishadan Port", "Forest"), NONE, NONE)), List.of("Rishadan Port"));
        assertEquals(held(a("Rishadan Port"), NONE, NONE), List.of());
    }

    @Test
    public void viviAloneDoesNotHoldOpt() {
        assertEquals(held(a("Vivi Ornitier"), a("Opt"), NONE), List.of());
    }

    @Test
    public void equipAndLoyaltyAndNinjutsuAreNotHeld() {
        assertEquals(held(a("Mountain", "Mountain", "Bonesplitter", "Grizzly Bears"), NONE, NONE), List.of());
        assertEquals(held(a("Island", "Island", "Grizzly Bears"), a("Ninja of the Deep Hours"), NONE), List.of());
        assertEquals(held(a("Jace Beleren|Counters:LOYALTY=3"), NONE, NONE), List.of());
    }

    @Test
    public void channelFromHandIsHeld() {
        assertEquals(names(held(a("Forest", "Forest"), a("Boseiju, Who Endures"), NONE)), List.of("Boseiju, Who Endures"));
    }

    @Test
    public void anOpponentsTurnOnlyInstantIsHeld() {
        assertEquals(held(a("Plains"), a("Festival"), NONE), List.of("Festival"));
    }

    /** Forcing restrictions, convoke and X leaves nothing behind: two runs on the same end give the same bytes. */
    @Test
    public void forcedRestrictionsConvokeAndXLeaveNoTrace() {
        String pos = position(a("Plains", "Plains", "Plains", "Island", "Island", "Island", "Island", "Blazing Rootwalla", "Grizzly Bears"),
                a("Angelic Favor", "Sprout Swarm", "Stroke of Genius"), NONE);
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(0),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        String view = View.of(e.game()).toString();
        String first = HeldUp.of(e.game()).toString();
        assertEquals(HeldUp.of(e.game()).toString(), first);
        assertEquals(View.of(e.game()).toString(), view);
        assertTrue(first.contains("Angelic Favor") && first.contains("Sprout Swarm") && first.contains("Stroke of Genius"), first);
    }

    /** The params a self reduction loses while it is priced, and a foretold card's turn in exile, are back afterwards. */
    @Test
    public void gateParamsAndForetoldTurnAreRestored() {
        String pos = position(a("Swamp", "Forest", "Island", "Island"), a("Mortality Spear"), NONE, a("Saw It Coming|Foretold"), NONE);
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        var spear = e.game().expert().getCardsIn(ZoneType.Hand).get(0);
        var saw = e.game().expert().getCardsIn(ZoneType.Exile).get(0);
        var before = spear.getStaticAbilities().stream().map(st -> new java.util.HashMap<>(st.getMapParams())).toList();
        int turn = saw.getTurnInZone();
        assertTrue(before.stream().anyMatch(m -> m.containsKey("CheckSVar")), "fixture has no gate to lose");
        String first = HeldUp.of(e.game()).toString();
        assertTrue(first.contains("Mortality Spear") && first.contains("Saw It Coming"), first);
        assertEquals(spear.getStaticAbilities().stream().map(st -> new java.util.HashMap<>(st.getMapParams())).toList(), before);
        assertEquals(saw.getTurnInZone(), turn);
    }

    /** Its reduction counts the attackers, which the opponent's turn decides: unpriced, whether or not the full price is paid. */
    @Test
    public void aCountScaledSelfReductionIsUnpriced() {
        for (int lands : new int[] {1, 5}) {
            String[] plains = new String[lands];
            java.util.Arrays.fill(plains, "Plains");
            JsonObject h = heldUp(end(position(plains, a("Static Snare"), NONE)));
            assertEquals(plays(h, "plays"), List.of(), lands + " lands");
            assertEquals(plays(h, "unpriced"), List.of("Static Snare"), lands + " lands");
        }
    }

    /** "As long as it's not your turn" is true on the opponent's turn, whatever it is at the expert's cleanup. */
    @Test
    public void aNotYourTurnReductionAppliesToTheOpponentsTurn() {
        assertEquals(held(a("Mountain", "Naiad of Hidden Coves"), a("Lightning Strike"), NONE), List.of("Lightning Strike"));
        assertEquals(held(a("Mountain", "Geyser Drake"), a("Lightning Strike"), NONE), List.of("Lightning Strike"));
        assertEquals(held(a("Mountain"), a("Lightning Strike"), NONE), List.of());
    }

    /** "During your turn" is never true on the opponent's: Discontinuity pays its full {3}{U}{U}{U}. */
    @Test
    public void aDuringYourTurnReductionDoesNotApply() {
        assertEquals(held(a("Island", "Island"), a("Discontinuity"), NONE), List.of());
        assertEquals(held(a("Island", "Island", "Island", "Island", "Island", "Island"), a("Discontinuity"), NONE), List.of("Discontinuity"));
    }

    /** "If you control a Wizard" can't be made true by the opponent's turn, so it is read off the board. */
    @Test
    public void anOwnPermanentConditionIsJudgedOnTheEndBoard() {
        assertEquals(held(a("Island", "Island"), a("Wizard's Retort"), NONE), List.of());
        assertEquals(held(a("Island", "Island", "Windrider Wizard"), a("Wizard's Retort"), NONE), List.of("Wizard's Retort"));
        assertEquals(held(a("Mountain", "Mountain"), a("Squash"), NONE), List.of());
        assertEquals(held(a("Mountain", "Mountain", "Hill Giant"), a("Squash"), NONE), List.of("Squash"));
    }

    /** The count of spells cast resets on the opponent's turn: the second-spell reducer is off for a first spell. */
    @Test
    public void aSpellsCastThisTurnReducerIsPricedAtCountZero() {
        String board = position(a("Island", "Mountain", "Highspire Bell-Ringer"), a("Opt", "Lightning Strike"), NONE);
        JsonObject last = playOut(board, "Opt", "cast");
        assertEquals(plays(heldUp(last), "plays"), List.of(), last.toString());
        assertEquals(plays(heldUp(last), "unpriced"), List.of());
    }

    @Test
    public void aConditionalFlashGrantIsForcedAsMet() {
        // A sorcery with flash "if a creature is attacking and a creature is blocking".
        assertEquals(held(a("Plains", "Plains", "Plains", "Plains", "Plains"), a("Fated Clash"), NONE), List.of("Fated Clash"));
        assertEquals(held(a("Plains", "Plains", "Plains", "Plains"), a("Fated Clash"), NONE), List.of());
        // "During each opponent's end step" and "as long as an opponent has cast a spell this turn".
        assertEquals(held(a("Island", "Island", "Island", "Final-Word Phantom"), a("Divination"), NONE), List.of("Divination"));
        assertEquals(held(a("Island", "Island", "Island", "Captain Mar-Vell, Space-Born"), a("Divination"), NONE), List.of("Divination"));
    }

    /** What the turn view changes on every static is put back. */
    @Test
    public void theOpponentsTurnViewLeavesNoTrace() {
        String pos = position(a("Island", "Island", "Naiad of Hidden Coves", "Highspire Bell-Ringer", "Final-Word Phantom"),
                a("Discontinuity", "Fated Clash", "Squash"), NONE);
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(0),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        var cards = e.game().game().getCardsInGame();
        java.util.function.Supplier<List<Object>> params = () -> cards.stream()
                .flatMap(c -> c.getStaticAbilities().stream()).map(st -> (Object) new java.util.HashMap<>(st.getMapParams())).toList();
        var before = params.get();
        HeldUp.of(e.game());
        assertEquals(params.get(), before);
    }

    /** The position with cards on the opponent's battlefield. */
    private static String withOpponent(String position, String... battlefield) {
        return position.replace("\"opponent\":{", "\"opponent\":{\"battlefield\":" + list(battlefield) + ",");
    }

    /** The end after the expert casts or activates {@code name}, never attacking, as the live game. */
    private static TurnRunner.AtEnd endAfter(String board, String name, String action, int times) {
        String allow = "{\"expert\":[" + ("\"" + name + "\",").repeat(times).replaceAll(",$", "") + "],\"opponent\":[]}";
        List<Integer> picked = new ArrayList<>();
        ReplayTest.walk(board, allow, null, true, List.of(), r -> {
            List<JsonObject> o = ReplayTest.options(r);
            int pick = r.get("kind").getAsString().equals("priority") ? ReplayTest.index(r, "pass") : 0;
            for (int i = 0; i < o.size(); i++) {
                String s = o.get(i).toString();
                if (s.contains("\"" + action + "\"") || s.equals("{\"attackers\":[]}")) {
                    pick = i;
                    break;
                }
            }
            picked.add(pick);
            return pick;
        });
        return (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(board), 1, picked, Map.of("expert", java.util.Collections.nCopies(times, name), "opponent", List.of()), null);
    }

    private static JsonObject heldAt(TurnRunner.AtEnd e) {
        return HeldUp.of(e.game()).getAsJsonObject();
    }

    /** "If an opponent controls no basic lands" is the opponent's board, which the opponent's turn can change: unpriced, at any price. */
    @Test
    public void anOpponentBoardConditionIsUnpricedNotForcedAsMet() {
        for (int lands : new int[] {2, 3}) {
            String[] swamps = new String[lands];
            java.util.Arrays.fill(swamps, "Swamp");
            JsonObject h = heldUp(end(withOpponent(position(swamps, a("Hagra Mauling"), NONE), "Forest")));
            assertEquals(plays(h, "plays"), List.of(), lands + " lands");
            assertEquals(plays(h, "unpriced"), List.of("Hagra Mauling"), lands + " lands");
        }
    }

    /** A flash grant waiting on something the opponent's turn can't be assumed to bring leaves the sorcery unpriced. */
    @Test
    public void anUnrecognisedFlashGrantConditionLeavesTheSorceryUnpriced() {
        JsonObject h = heldUp(end(position(a("Mountain"), a("Shove Aside"), NONE)));
        assertEquals(plays(h, "plays"), List.of());
        assertEquals(plays(h, "unpriced"), List.of("Shove Aside"));
    }

    /** Metalcraft is the expert's own board, which the opponent's turn can't change: read off the end board, not forced. */
    @Test
    public void metalcraftIsJudgedOnTheEndBoard() {
        assertEquals(held(a("Island", "Island", "Sol Ring~", "Sol Ring~", "Sol Ring~"), a("Stoic Rebuttal"), NONE), List.of("Stoic Rebuttal"));
        assertEquals(held(a("Island", "Island", "Sol Ring~", "Sol Ring~"), a("Stoic Rebuttal"), NONE), List.of());
    }

    /** "Two creatures that share a type" is the expert's own board; Synchronized Eviction costs {4}{U} less {2}. */
    @Test
    public void aMostProminentTypeCountIsJudgedOnTheEndBoard() {
        assertEquals(names(held(a("Island", "Island", "Island", "Grizzly Bears", "Grizzly Bears"), a("Synchronized Eviction"), NONE)),
                List.of("Synchronized Eviction"));
        assertEquals(held(a("Island", "Island", "Island", "Grizzly Bears", "Hill Giant"), a("Synchronized Eviction"), NONE), List.of());
    }

    /** An inline CheckSVar (Of One Mind's "Count$Valid ...") about the expert's own creatures is read off the board too. */
    @Test
    public void anInlineBoardCountIsJudgedOnTheEndBoard() {
        assertEquals(held(a("Island", "Leyline of Anticipation", "Elite Vanguard", "Grizzly Bears"), a("Of One Mind"), NONE), List.of("Of One Mind"));
        assertEquals(held(a("Island", "Leyline of Anticipation"), a("Of One Mind"), NONE), List.of());
    }

    /** A graveyard count is one the opponent's turn can change (spells cast), so it is met: Swift Reckoning's spell mastery. */
    @Test
    public void aGraveyardCountIsForcedAsMet() {
        assertEquals(held(a("Plains", "Plains"), a("Swift Reckoning"), NONE), List.of("Swift Reckoning"));
        assertEquals(held(a("Plains"), a("Swift Reckoning"), NONE), List.of());
    }

    /** Night on the opponent's turn: night now with fewer than two spells cast this turn, or day now with none. */
    @Test
    public void dayAndNightArePredictedForTheOpponentsTurn() {
        String board = position(a("Island", "Mountain"), a("Opt", "Moonrager's Slash"), NONE);
        TurnRunner.AtEnd one = endAfter(board, "Opt", "cast", 1);
        one.game().game().setDayTime(true);
        assertEquals(plays(heldAt(one), "plays"), List.of("Moonrager's Slash"), "night, one spell");
        TurnRunner.AtEnd none = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(board), 1, List.of(),
                Map.of("expert", List.of(), "opponent", List.of()), null);
        none.game().game().setDayTime(false);
        assertTrue(plays(heldAt(none), "plays").contains("Moonrager's Slash"), "day, no spell: night");
        none.game().game().setDayTime(null);
        assertTrue(!plays(heldAt(none), "plays").contains("Moonrager's Slash"), "neither day nor night: both conditions fail");
        one.game().game().setDayTime(false);
        assertEquals(plays(heldAt(one), "plays"), List.of(), "day, one spell: day");
    }

    @Test
    public void nightHoldsAfterTwoSpellsOnlyIfItIsPaidInFull() {
        String board = position(a("Island", "Island", "Mountain"), a("Opt", "Opt", "Moonrager's Slash"), NONE);
        TurnRunner.AtEnd two = endAfter(board, "Opt", "cast", 2);
        two.game().game().setDayTime(true);
        assertEquals(two.game().expert().getSpellsCastThisTurn(), 2);
        assertEquals(plays(heldAt(two), "plays"), List.of(), "night, two spells: day, {2}{R} unpaid");
    }

    /** "Your opponents can't cast spells during your turn" (Voice of Victory) is true on the opponent's turn, whatever it is now. */
    @Test
    public void anOpponentsDuringTheirTurnCastLockStopsTheHeldInstant() {
        assertEquals(held(withOpponent(position(a("Island"), a("Opt"), NONE), "Voice of Victory")), List.of());
        assertEquals(held(position(a("Island"), a("Opt"), NONE)), List.of("Opt"));
    }

    /** Grand Abolisher also stops abilities of creatures, artifacts and enchantments, but not a land's cycling. */
    @Test
    public void anOpponentsDuringTheirTurnLockAlsoStopsActivatedAbilities() {
        String mine = position(a("Plains", "Gideon's Lawkeeper"), a("Tranquil Thicket"), NONE);
        assertEquals(held(mine), List.of("Gideon's Lawkeeper: {W}, {T}: Tap target creature."), "no lock");
        assertEquals(held(withOpponent(mine, "Grand Abolisher")), List.of(), "locked");
    }

    /** During the expert's own turn, a Festival of Embers lets them cast graveyard spells; the opponent's turn has no such grant. */
    @Test
    public void aDuringYourTurnGraveyardPermissionIsNotHeld() {
        JsonObject h = heldUp(end(position(a("Island", "Festival of Embers"), NONE, a("Opt"))));
        assertEquals(plays(h, "plays"), List.of());
        assertEquals(plays(h, "unpriced"), List.of());
    }

    /** Iroh gives a graveyard instant flashback on the expert's turn only; Forge keeps that keyword, so the play is unpriced. */
    @Test
    public void aDuringYourTurnGrantedFlashbackIsUnpriced() {
        JsonObject h = heldUp(end(position(a("Island", "Iroh, Grand Lotus"), NONE, a("Opt"))));
        assertEquals(plays(h, "plays"), List.of());
        assertEquals(plays(h, "unpriced"), List.of("Opt"));
        // A flashback the card has itself is still held.
        assertEquals(held(a("Island", "Island", "Island", "Iroh, Grand Lotus"), NONE, a("Think Twice")), List.of("Think Twice"));
    }

    @Test
    public void theGrantViewLeavesTheMayPlayMapAndParamsAsTheyWere() {
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(a("Island", "Festival of Embers"), NONE, a("Opt"))), 1,
                List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
        var opt = e.game().expert().getCardsIn(ZoneType.Graveyard).get(0);
        var before = opt.getMayPlay();
        assertTrue(!before.isEmpty(), "fixture has no grant to lose");
        heldAt(e);
        assertEquals(opt.getMayPlay(), before);
    }

    private static Map<String, String> staticParams(forge.game.card.Card c) {
        return new java.util.HashMap<>(c.getStaticAbilities().get(0).getMapParams());
    }

    /** A view that fails halfway must not leave the statics it had already changed. */
    @Test
    public void aViewThatFailsPartwayRestoresWhatItChanged() {
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(a("Island", "Naiad of Hidden Coves", "Highspire Bell-Ringer", "Final-Word Phantom"),
                a("Discontinuity"), NONE)), 1, List.of(0), Map.of("expert", List.of(), "opponent", List.of()), null);
        var cards = e.game().game().getCardsInGame();
        java.util.function.Supplier<List<Object>> params = () -> cards.stream().flatMap(c -> c.getStaticAbilities().stream())
                .map(st -> (Object) new java.util.HashMap<>(st.getMapParams())).toList();
        var before = params.get();
        int[] seen = {0};
        HeldUp.viewFault = st -> {
            if (++seen[0] == 3) throw new IllegalStateException("boom");
        };
        try {
            assertEquals(HeldUp.of(e.game()).getAsString(), "held_up_error:IllegalStateException");
        } finally {
            HeldUp.viewFault = null;
        }
        assertTrue(seen[0] >= 3, "the fault never ran");
        assertEquals(params.get(), before);
    }

    /** The Throwable path of {@code HeldUp.of} closes the view too. */
    @Test
    public void aFaultWhilePricingRestoresTheGame() {
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(a("Island", "Naiad of Hidden Coves"),
                a("Discontinuity", "Opt"), a("Think Twice"))), 1, List.of(0), Map.of("expert", List.of(), "opponent", List.of()), null);
        var cards = e.game().game().getCardsInGame();
        java.util.function.Supplier<List<Object>> params = () -> cards.stream().flatMap(c -> c.getStaticAbilities().stream())
                .map(st -> (Object) new java.util.HashMap<>(st.getMapParams())).toList();
        var before = params.get();
        HeldUp.fault = sa -> {
            assertTrue(!params.get().equals(before), "the view was not applied while pricing");
            throw new IllegalStateException("boom");
        };
        try {
            assertEquals(HeldUp.of(e.game()).getAsString(), "held_up_error:IllegalStateException");
        } finally {
            HeldUp.fault = null;
        }
        assertEquals(params.get(), before);
    }

    /** The opponent's "during your turn" tax is on for the opponent's turn: Tithe Taker makes the expert's Opt cost {1}{U}. */
    @Test
    public void anOpponentControlledDuringTheirTurnTaxStaysApplied() {
        assertEquals(held(withOpponent(position(a("Island"), a("Opt"), NONE), "Tithe Taker")), List.of());
        assertEquals(held(withOpponent(position(a("Island", "Island"), a("Opt"), NONE), "Tithe Taker")), List.of("Opt"));
    }

    /** The opponent's "first spell each turn" tax is dropped like the expert's reduction: each held spell is priced as the first. */
    @Test
    public void anOpponentsFirstSpellTaxAppliesToEachHeldSpell() {
        String board = withOpponent(position(a("Island", "Mountain", "Mountain"), a("Opt", "Shock"), NONE), "Thalia, Guardian of Thraben");
        TurnRunner.AtEnd e = endAfter(board, "Opt", "cast", 1);
        var thalia = e.game().opponent().getCardsIn(ZoneType.Battlefield).get(0);
        thalia.getStaticAbilities().get(0).putParam("OnlyFirstSpell", "True");
        assertEquals(plays(heldAt(e), "plays"), List.of(), "Shock costs {1}{R} as the first spell");
        assertEquals(thalia.getStaticAbilities().get(0).getParam("OnlyFirstSpell"), "True");
    }

    /** An opponent's count of its own casts is an event to take as met; the expert's count of its own starts at 0. */
    @Test
    public void aCastCountIsReadForTheSideItBelongsTo() {
        String board = withOpponent(position(a("Island"), a("Opt"), NONE), "Highspire Bell-Ringer");
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(board), 1, List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
        var bell = e.game().opponent().getCardsIn(ZoneType.Battlefield).get(0).getStaticAbilities().get(0);
        boolean[] gated = {true};
        HeldUp.fault = sa -> gated[0] = bell.hasParam("GameStage");
        try {
            heldAt(e);
        } finally {
            HeldUp.fault = null;
        }
        assertTrue(!gated[0], "the opponent's own cast count is an event to take as met, so the static stays on");
    }

    /** A card in the opponent's exile that the expert may play is the expert's to cast, so its "during your turn" reduction is off. */
    @Test
    public void anOpponentOwnedCardTheExpertMayPlayIsTheExpertsOwn() {
        String pos = position(a("Island", "Island", "Island"), NONE, NONE, NONE, a("Discontinuity"));
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(pos), 1, List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
        var card = e.game().opponent().getCardsIn(ZoneType.Exile).get(0);
        card.setMayPlay(e.game().expert(), false, null, false, true, card.getStaticAbilities().get(0));
        assertEquals(plays(heldAt(e), "plays"), List.of());
        assertEquals(plays(heldAt(e), "unpriced"), List.of());
    }

    /** A mode that isn't mana only is left out and the mana-only modes still price the card; with none affordable it is unpriced. */
    @Test
    public void aSpreeWithOneNonManaModePricesItsManaModes() {
        for (int lands : new int[] {3, 1}) {
            String[] islands = new String[lands];
            java.util.Arrays.fill(islands, "Island");
            TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(islands, a("Three Steps Ahead"), NONE)), 1,
                    List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
            var spell = e.game().expert().getCardsIn(ZoneType.Hand).get(0).getSpellAbilities().get(0);
            spell.getAdditionalAbilityList("Choices").get(2).putParam("ModeCost", "Discard<1/Card>");
            JsonObject h = heldAt(e);
            assertEquals(plays(h, "plays"), lands == 3 ? List.of("Three Steps Ahead") : List.of(), lands + " lands");
            assertEquals(plays(h, "unpriced"), lands == 3 ? List.of() : List.of("Three Steps Ahead"), lands + " lands");
        }
    }

    /** A spell whose cost is the shared Cost.Zero must not have its modes' costs added to the singleton. */
    @Test
    public void aSpreeModeNeverWritesIntoTheSharedZeroCost() {
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(a("Island", "Island", "Island"), a("Three Steps Ahead"), NONE)), 1,
                List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
        e.game().expert().getCardsIn(ZoneType.Hand).get(0).getSpellAbilities().get(0).setPayCosts(forge.game.cost.Cost.Zero);
        var parts = forge.game.cost.Cost.Zero.getCostParts();
        var before = new ArrayList<>(parts);
        try {
            heldAt(e);
            assertEquals(new ArrayList<>(parts), before, "Cost.Zero grew");
        } finally {
            parts.clear();
            parts.addAll(before);
        }
    }

    /** Across a Spree's modes held beats unpriced beats not held, and a mode with an X replaces one that has none. */
    @Test
    public void aLaterHeldWithXReplacesAnEarlierHeldWithoutOne() {
        HeldUp.Verdict none = new HeldUp.Verdict(HeldUp.Kind.HELD, null), three = new HeldUp.Verdict(HeldUp.Kind.HELD, 3),
                four = new HeldUp.Verdict(HeldUp.Kind.HELD, 4), no = new HeldUp.Verdict(HeldUp.Kind.NOT_HELD, null),
                unpriced = new HeldUp.Verdict(HeldUp.Kind.UNPRICED, null);
        assertTrue(HeldUp.beats(three, none));
        assertTrue(!HeldUp.beats(none, three));
        assertTrue(HeldUp.beats(four, three));
        assertTrue(!HeldUp.beats(three, four));
        assertTrue(HeldUp.beats(none, no) && HeldUp.beats(none, unpriced));
        assertTrue(HeldUp.beats(unpriced, no) && !HeldUp.beats(unpriced, none) && !HeldUp.beats(no, unpriced));
    }

    @Test
    public void theDayNightViewLeavesNoTrace() {
        TurnRunner.AtEnd e = (TurnRunner.AtEnd) TurnRunner.replay(PositionTest.pos(position(a("Mountain"), a("Moonrager's Slash"), NONE)), 1,
                List.of(), Map.of("expert", List.of(), "opponent", List.of()), null);
        e.game().game().setDayTime(true);
        var slash = e.game().expert().getCardsIn(ZoneType.Hand).get(0);
        var before = new java.util.HashMap<>(slash.getStaticAbilities().get(0).getMapParams());
        heldAt(e);
        assertEquals(new java.util.HashMap<>(slash.getStaticAbilities().get(0).getMapParams()), before);
    }

    /** A once-a-turn cast limit (Archon of Emeria) is on the expert's first spell of the opponent's turn: the cast already made this turn does not lock the held instant. */
    @Test
    public void aOncePerTurnCastLockDoesNotStopTheHeldInstant() {
        String board = position(a("Island", "Island", "Archon of Emeria"), a("Opt", "Opt"), NONE);
        assertEquals(plays(heldAt(endAfter(board, "Opt", "cast", 1)), "plays"), List.of("Opt"));
    }

    /** "During combat" locks (Hand to Hand) read off at the expert's cleanup, which is not combat. */
    @Test
    public void aCombatOnlyCastLockDoesNotStopTheHeldInstant() {
        assertEquals(held(a("Island", "Hand to Hand"), a("Opt"), NONE), List.of("Opt"));
    }

    /** The expert's own attacker can't exist on the opponent's turn: Scarring Memories stays a sorcery. */
    @Test
    public void anOwnAttackerConditionIsNotForcedAsMet() {
        JsonObject h = heldUp(end(position(a("Swamp", "Swamp", "Swamp", "Swamp"), a("Scarring Memories"), NONE)));
        assertEquals(plays(h, "plays"), List.of());
        assertEquals(plays(h, "unpriced"), List.of());
    }

    /** Flash that waits on a crime is a condition nothing here judges, so the sorcery is unpriced, crime or not. */
    @Test
    public void aSelfFlashOnAnUnrecognisedConditionIsUnpriced() {
        String board = position(a("Mountain", "Mountain", "Mountain", "Island"), a("Opt", "Take for a Ride"), NONE);
        JsonObject h = heldUp(end(board));
        assertEquals(plays(h, "unpriced"), List.of("Take for a Ride"));
        TurnRunner.AtEnd e = endAfter(board, "Opt", "cast", 1);
        e.game().expert().setCommitedCrimeThisTurn(1);
        e.game().game().getAction().checkStaticAbilities();
        assertEquals(plays(heldAt(e), "unpriced"), List.of("Take for a Ride"), "after a crime");
    }

    /** The opponent's casts are an event: Ertai's Scorn costs {U} less once the opponent has cast two spells. */
    @Test
    public void anOpponentCastCountReductionIsHeldAtTheReducedPrice() {
        assertEquals(held(a("Island", "Island"), a("Ertai's Scorn"), NONE), List.of("Ertai's Scorn"));
        assertEquals(held(a("Island"), a("Ertai's Scorn"), NONE), List.of());
    }
}
