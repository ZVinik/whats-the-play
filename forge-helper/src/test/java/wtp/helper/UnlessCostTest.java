// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNull;
import static org.testng.Assert.assertTrue;
import static wtp.helper.ReplayTest.index;
import static wtp.helper.ReplayTest.options;
import static wtp.helper.ReplayTest.step;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import forge.game.cost.Cost;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import org.testng.annotations.Test;

/** "Unless" costs a player may pay (UnlessCost): behold riders and mana taxes, in replay and graph mode. */
public class UnlessCostTest extends ForgeTest {
    private static final String PASSAGE = "{\"id\":1,\"name\":\"Elven Passage\"}";
    private static final String LIBRARY = "\"library\":[{\"id\":9,\"name\":\"Forest\"}]";
    private static final String ALLOW_PASSAGE = "{\"expert\":[\"Elven Passage\"],\"opponent\":[]}";

    private static JsonObject json(String s) {
        return JsonParser.parseString(s).getAsJsonObject();
    }

    private static String passage(String battlefield, String hand) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + PASSAGE + battlefield + "],\"hand\":[" + hand + "]," + LIBRARY + "}}";
    }

    /** Activates whatever the list allows, takes the search's card, answers each confirm with {@code pay}. */
    private static Function<JsonObject, Integer> picker(boolean pay, List<String> kinds) {
        return r -> {
            String kind = r.get("kind").getAsString();
            kinds.add(kind);
            List<JsonObject> o = options(r);
            if (kind.equals("priority")) {
                for (int i = 0; i < o.size(); i++) if (o.get(i).get("action").getAsString().matches("activate|play_land|cast")) return i;
                return index(r, "pass");
            }
            if (kind.equals("confirm")) return o.indexOf(json("{\"yes\":" + pay + "}"));
            for (int i = 0; i < o.size(); i++) if (o.get(i).has("cards") && o.get(i).getAsJsonArray("cards").size() > 0) return i;
            return 0;
        };
    }

    private static JsonObject end(String board, String allow, boolean pay, List<String> kinds) {
        List<JsonObject> w = ReplayTest.walk(board, allow, List.of(), picker(pay, kinds));
        JsonObject last = w.get(w.size() - 1);
        assertEquals(last.get("kind").getAsString(), "end", last.toString());
        return last.getAsJsonObject("state");
    }

    private static boolean tapped(JsonObject state, String name) {
        JsonObject c = PositionTest.named(PositionTest.zone(state, "expert", "battlefield"), name);
        return c.has("tapped") && c.get("tapped").getAsBoolean();
    }

    /** Paying untaps the fetched land; declining leaves it tapped. Both are offered, each once. */
    private static void payAndDeclineOffered(String board, String allow, String land, boolean payTaps) {
        List<String> kinds = new ArrayList<>();
        assertEquals(tapped(end(board, allow, true, kinds), land), payTaps);
        assertEquals(kinds.stream().filter("confirm"::equals).count(), 1L, kinds.toString());
        assertEquals(tapped(end(board, allow, false, new ArrayList<>()), land), !payTaps);
    }

    @Test
    public void beholdAnElfYouControl() {
        payAndDeclineOffered(passage(",{\"id\":2,\"name\":\"Llanowar Elves\"}", ""), ALLOW_PASSAGE, "Forest", false);
    }

    @Test
    public void beholdRevealsAnElfFromHand() {
        payAndDeclineOffered(passage("", "{\"id\":2,\"name\":\"Llanowar Elves\"}"), ALLOW_PASSAGE, "Forest", false);
    }

    /** With an Elf in play and one in hand, which to behold is the payment's own choice. */
    @Test
    public void whichElfToBeholdIsAChoice() {
        String board = passage(",{\"id\":2,\"name\":\"Llanowar Elves\"}", "{\"id\":3,\"name\":\"Llanowar Elves\"}");
        List<Integer> path = new ArrayList<>();
        JsonObject r = step(board, ALLOW_PASSAGE, path);
        Function<JsonObject, Integer> pick = picker(true, new ArrayList<>());
        while (!r.get("kind").getAsString().equals("confirm")) {
            path.add(pick.apply(r));
            r = step(board, ALLOW_PASSAGE, path);
        }
        path.add(pick.apply(r));
        JsonObject cost = step(board, ALLOW_PASSAGE, path);
        assertEquals(cost.get("kind").getAsString(), "cost");
        Set<String> zones = new HashSet<>();
        for (JsonObject o : options(cost)) {
            assertEquals(o.getAsJsonArray("cards").size(), 1, o.toString());
            int id = o.getAsJsonArray("cards").get(0).getAsInt();
            for (String zone : List.of("battlefield", "hand")) {
                for (JsonElement c : PositionTest.zone(cost.getAsJsonObject("state"), "expert", zone)) {
                    if (c.getAsJsonObject().get("id").getAsInt() == id) zones.add(zone);
                }
            }
        }
        assertEquals(zones, Set.of("battlefield", "hand"));
    }

    /** Walks to the payment's {@code cost} choice and returns the names it lists. */
    private static Set<String> costIds(String board) {
        List<Integer> path = new ArrayList<>();
        Function<JsonObject, Integer> pick = picker(true, new ArrayList<>());
        JsonObject r = step(board, ALLOW_PASSAGE, path);
        while (!r.get("kind").getAsString().equals("confirm")) {
            path.add(pick.apply(r));
            r = step(board, ALLOW_PASSAGE, path);
        }
        path.add(pick.apply(r));
        JsonObject cost = step(board, ALLOW_PASSAGE, path);
        assertEquals(cost.get("kind").getAsString(), "cost");
        Set<Integer> ids = new HashSet<>();
        for (JsonObject o : options(cost)) o.getAsJsonArray("cards").forEach(c -> ids.add(c.getAsInt()));
        Set<String> names = new HashSet<>();
        for (String zone : List.of("battlefield", "hand")) {
            for (JsonElement c : PositionTest.zone(cost.getAsJsonObject("state"), "expert", zone)) {
                if (ids.contains(c.getAsJsonObject().get("id").getAsInt())) names.add(c.getAsJsonObject().get("name").getAsString());
            }
        }
        return names;
    }

    private static final String OUTCAST_2 = "{\"id\":2,\"name\":\"Changeling Outcast\"}";
    private static final String ELVES_3 = "{\"id\":3,\"name\":\"Llanowar Elves\"}";

    /**
     * A changeling is every creature type for costs and anthems; only the "choose a type" option list ignores it.
     * A real Elf shares the choice, since Forge skips it for a lone candidate (and merges same-zone twins).
     */
    @Test
    public void changelingCanBeBeheldAsAnElfFromHand() {
        assertEquals(costIds(passage("," + ELVES_3, OUTCAST_2)), Set.of("Changeling Outcast", "Llanowar Elves"));
    }

    /** Same rule, with the changeling on the battlefield and the Elf in hand. */
    @Test
    public void changelingCanBeBeheldAsAnElfOnTheBattlefield() {
        assertEquals(costIds(passage("," + OUTCAST_2, ELVES_3)), Set.of("Changeling Outcast", "Llanowar Elves"));
    }

    /** Another quality, and the other shape: "enters tapped unless you behold a Jace" (not switched). */
    @Test
    public void beholdOfAnotherQuality() {
        String board = "{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Theorist's Sanctum\"},"
                + "{\"id\":2,\"name\":\"Jace Beleren\"}]}}";
        payAndDeclineOffered(board, "{\"expert\":[\"Theorist's Sanctum\"],\"opponent\":[]}", "Theorist's Sanctum", false);
    }

    @Test
    public void unpayableCostIsNoChoice() {
        List<String> kinds = new ArrayList<>();
        assertTrue(tapped(end(passage(",{\"id\":2,\"name\":\"Grizzly Bears\"}", "{\"id\":3,\"name\":\"Grizzly Bears\"}"),
                ALLOW_PASSAGE, true, kinds), "Forest"));
        assertFalse(kinds.contains("confirm"), kinds.toString());
    }

    private static String plaza(int forests) {
        StringBuilder lands = new StringBuilder();
        for (int i = 1; i <= forests; i++) lands.append(i > 1 ? "," : "").append("{\"id\":").append(i).append(",\"name\":\"Forest\"}");
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands + "],\"hand\":[{\"id\":10,\"name\":\"Gateway Plaza\"}]}}";
    }

    private static final String ALLOW_PLAZA = "{\"expert\":[\"Gateway Plaza\"],\"opponent\":[]}";

    /** "Sacrifice it unless you pay {1}": the tax is paid through the usual mana payment. */
    @Test
    public void manaTaxIsAChoice() {
        List<String> kinds = new ArrayList<>();
        JsonObject paid = end(plaza(1), ALLOW_PLAZA, true, kinds);
        assertEquals(kinds.stream().filter("confirm"::equals).count(), 1L, kinds.toString());
        PositionTest.named(PositionTest.zone(paid, "expert", "battlefield"), "Gateway Plaza");
        assertTrue(tapped(paid, "Forest"));
        JsonObject declined = end(plaza(1), ALLOW_PLAZA, false, new ArrayList<>());
        PositionTest.named(PositionTest.zone(declined, "expert", "graveyard"), "Gateway Plaza");
    }

    @Test
    public void unpayableManaTaxIsNoChoice() {
        List<String> kinds = new ArrayList<>();
        JsonObject s = end(plaza(0), ALLOW_PLAZA, true, kinds);
        assertFalse(kinds.contains("confirm"), kinds.toString());
        PositionTest.named(PositionTest.zone(s, "expert", "graveyard"), "Gateway Plaza");
    }

    /** A part the payment would hand to the AI's cost decider (which card to discard) rejects by name. */
    @Test
    public void unsupportedPartRejectsByName() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"},{\"id\":2,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Abandon Attachments\"},{\"id\":4,\"name\":\"Grizzly Bears\"}]," + LIBRARY + "}}";
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[\"Abandon Attachments\"],\"opponent\":[]}", List.of(),
                picker(true, new ArrayList<>()));
        assertEquals(w.get(w.size() - 1).get("reason").getAsString(), "cost:CostDiscard");
    }

    /** Blood Funnel: "counter that spell unless you sacrifice a creature"; which creature is the payment's choice. */
    @Test
    public void typedSacrificeIsAChoice() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Blood Funnel\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Grizzly Bears\"},{\"id\":4,\"name\":\"Llanowar Elves\"}],"
                + "\"hand\":[{\"id\":5,\"name\":\"Giant Growth\"}]}}";
        List<String> kinds = new ArrayList<>();
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[\"Giant Growth\"],\"opponent\":[]}", List.of(), picker(true, kinds));
        assertTrue(kinds.containsAll(List.of("confirm", "cost")), kinds.toString());
        JsonObject s = w.get(w.size() - 1).getAsJsonObject("state");
        assertEquals(PositionTest.zone(s, "expert", "graveyard").size(), 2, s.toString());
    }

    /**
     * Unseen hand cards are Wastes placeholders, which never fit a typed reveal: the real card might have, so
     * the cost's payability is unknown and the run rejects rather than offer only "don't pay".
     */
    @Test
    public void hiddenHandCardsRejectAReveal() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\","
                + "\"opponent\":{\"battlefield\":[" + PASSAGE + "],\"hand_count\":2,\"library\":[{\"id\":9,\"name\":\"Forest\"}]}}";
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[],\"opponent\":[\"Elven Passage\"]}", List.of(),
                picker(true, new ArrayList<>()));
        assertEquals(w.get(w.size() - 1).get("reason").getAsString(), "cost:hidden");
    }

    /** "Sacrifice it unless you pay {E}{E}": Forge's own "spend the energy?" inside the payment is already answered. */
    @Test
    public void energyTaxIsAChoice() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"},"
                + "{\"id\":3,\"name\":\"Mountain\"}],\"hand\":[{\"id\":4,\"name\":\"Lathnu Hellion\"}]}}";
        String allow = "{\"expert\":[\"Lathnu Hellion\"],\"opponent\":[]}";
        List<String> kinds = new ArrayList<>();
        PositionTest.named(PositionTest.zone(end(board, allow, true, kinds), "expert", "battlefield"), "Lathnu Hellion");
        assertEquals(kinds.stream().filter("confirm"::equals).count(), 1L, kinds.toString());
        PositionTest.named(PositionTest.zone(end(board, allow, false, new ArrayList<>()), "expert", "graveyard"), "Lathnu Hellion");
    }

    /** Parts Forge's resolve-time payment has no branch for (a tap), or would leave to the AI, are named up front. */
    @Test
    public void unpaidPartsAreNamed() {
        assertEquals(EnumeratingController.unpaidPart(new Cost("T", true), true), "CostTap");
        assertEquals(EnumeratingController.unpaidPart(new Cost("Q", true), true), "CostUntap");
        assertEquals(EnumeratingController.unpaidPart(new Cost("Discard<1/Card>", true), true), "CostDiscard");
        assertEquals(EnumeratingController.unpaidPart(new Cost("Behold<1/Elf>", true), false), "CostBehold");
        assertEquals(EnumeratingController.unpaidPart(new Cost("Enlist<1/CARDNAME/creature>", true), true), "CostEnlist");
        assertNull(EnumeratingController.unpaidPart(new Cost("2 PayLife<1> Sac<1/CARDNAME> Sac<1/Creature> Behold<1/Elf>", true), true));
    }

    /** Graph mode asks the expert the same question. */
    @Test
    public void graphModeOffersTheBehold() {
        String board = passage(",{\"id\":2,\"name\":\"Llanowar Elves\"}", "");
        for (boolean pay : List.of(true, false)) {
            List<Integer> path = new ArrayList<>();
            boolean asked = false;
            boolean activated = false;
            TurnRunner.Outcome o = RunnerTest.run(board);
            while (o instanceof TurnRunner.AtChoice c) {
                List<JsonObject> labels = new ArrayList<>();
                c.choice().options().forEach(x -> labels.add(x.label()));
                int pick = 0;
                if (c.choice().kind().equals("priority")) {
                    pick = labels.indexOf(json("{\"action\":\"pass\"}"));
                    for (int i = 0; i < labels.size() && !activated; i++) {
                        if (labels.get(i).get("action").getAsString().equals("activate")) pick = i;
                    }
                    activated |= labels.get(pick).get("action").getAsString().equals("activate");
                } else if (c.choice().kind().equals("confirm")) {
                    asked = true;
                    pick = labels.indexOf(json("{\"yes\":" + pay + "}"));
                } else {
                    for (int i = 0; i < labels.size(); i++) if (labels.get(i).has("cards") && labels.get(i).getAsJsonArray("cards").size() > 0) pick = i;
                }
                path.add(pick);
                o = RunnerTest.run(board, path.toArray(new Integer[0]));
            }
            assertTrue(asked);
            assertEquals(tapped(RunnerTest.atEnd(o), "Forest"), !pay);
        }
    }
}
