// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertTrue;
import static wtp.helper.ReplayTest.options;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import forge.game.cost.Cost;
import forge.game.cost.CostDiscard;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import org.testng.annotations.Test;

/** Cast-time discard and behold costs, and an announced X, are the payer's choices (plan 6 Tasks 10 and 11). */
public class CostChoiceTest extends ForgeTest {
    private static final String VOLUME = "{\"id\":1,\"name\":\"Murmuring Volume\"}";
    private static final String ISLANDS = "{\"id\":2,\"name\":\"Island\"},{\"id\":3,\"name\":\"Island\"}";
    private static final String LIBRARY = "\"library\":[{\"id\":9,\"name\":\"Forest\"}]";
    private static final String ALLOW = "{\"expert\":[\"Murmuring Volume\"],\"opponent\":[]}";

    /** The names a {@code cost} node's options discard or behold, found in the zones they come from. */
    private static List<String> costNames(JsonObject cost, String who) {
        List<String> out = new ArrayList<>();
        for (JsonObject o : options(cost)) {
            int id = o.getAsJsonArray("cards").get(0).getAsInt();
            for (String zone : List.of("hand", "battlefield")) {
                for (JsonElement c : PositionTest.zone(cost.getAsJsonObject("state"), who, zone)) {
                    if (c.getAsJsonObject().get("id").getAsInt() == id) out.add(zone + ":" + c.getAsJsonObject().get("name").getAsString());
                }
            }
        }
        return out;
    }

    /** Activates or casts what is offered, takes the {@code cost} option naming {@code pay} (recording its node), else the first. */
    private static Function<JsonObject, Integer> picker(String pay, List<JsonObject> costs) {
        return r -> {
            List<JsonObject> o = options(r);
            String kind = r.get("kind").getAsString();
            if (kind.equals("priority")) {
                for (int i = 0; i < o.size(); i++) if (o.get(i).get("action").getAsString().matches("cast|activate")) return i;
                return ReplayTest.index(r, "pass");
            }
            if (kind.equals("cost")) {
                costs.add(r);
                List<String> names = costNames(r, r.get("player").getAsString());
                for (int i = 0; i < names.size(); i++) if (names.get(i).endsWith(":" + pay)) return i;
            }
            return 0;
        };
    }

    private static JsonObject last(List<JsonObject> w) {
        return w.get(w.size() - 1);
    }

    private static String volumeBoard(String hand) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + VOLUME + "," + ISLANDS + "],\"hand\":[" + hand + "]," + LIBRARY + "}}";
    }

    private static final String HAND3 = "{\"id\":4,\"name\":\"Grizzly Bears\"},{\"id\":5,\"name\":\"Llanowar Elves\"},"
            + "{\"id\":6,\"name\":\"Grizzly Bears\"}";

    /** One option per distinct named card (the two Bears are one), and the chosen card ends in the graveyard. */
    @Test
    public void aDiscardCostOffersEachDistinctNamedHandCard() {
        List<JsonObject> costs = new ArrayList<>();
        List<JsonObject> w = ReplayTest.walk(volumeBoard(HAND3), ALLOW, List.of(), picker("Llanowar Elves", costs));
        assertEquals(costs.size(), 1, w.toString());
        assertEquals(costNames(costs.get(0), "expert"), List.of("hand:Grizzly Bears", "hand:Llanowar Elves"));
        JsonObject end = last(w);
        assertEquals(end.get("kind").getAsString(), "end", end.toString());
        JsonObject s = end.getAsJsonObject("state");
        PositionTest.named(PositionTest.zone(s, "expert", "graveyard"), "Llanowar Elves");
        assertEquals(PositionTest.zone(s, "expert", "hand").size(), 3, "two Bears and the drawn Forest");
    }

    /** The opponent's unseen card is never offered; its named one is, as the card the record shows discarded. */
    @Test
    public void anOpponentDiscardCostOffersOnlyNamedCards() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\",\"opponent\":{\"battlefield\":[" + VOLUME + "," + ISLANDS
                + "],\"hand\":[{\"id\":4,\"name\":\"Grizzly Bears\"},{\"id\":5,\"name\":\"Llanowar Elves\"},{\"id\":6,\"hidden\":true}],"
                + LIBRARY + "}}";
        List<JsonObject> costs = new ArrayList<>();
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[],\"opponent\":[\"Murmuring Volume\"]}", List.of(),
                picker("Llanowar Elves", costs));
        assertEquals(costs.size(), 1, w.toString());
        assertEquals(costNames(costs.get(0), "opponent"), List.of("hand:Grizzly Bears", "hand:Llanowar Elves"));
        assertEquals(last(w).get("kind").getAsString(), "end", last(w).toString());
    }

    /** A discard that is no choice (this card, the hand, at random, X of them) stays out of Sacrifices. */
    @Test
    public void onlyANumberedTypedDiscardIsAChoice() {
        assertTrue(Costs.typedDiscard((CostDiscard) new Cost("Discard<1/Card>", true).getCostParts().get(0)));
        assertTrue(Costs.typedDiscard((CostDiscard) new Cost("Discard<2/Creature>", true).getCostParts().get(0)));
        for (String s : List.of("Discard<1/CARDNAME>", "Discard<1/Hand>", "Discard<1/Random>", "Discard<X/Card>",
                "Discard<1/LastDrawn>", "Discard<2/Card+WithDifferentNames>")) {
            assertFalse(Costs.typedDiscard((CostDiscard) new Cost(s, true).getCostParts().get(0)), s);
        }
    }

    /** A resolve-time discard ("you may discard a card; if you do") stays a rejection: only a cast's cost is chosen. */
    @Test
    public void aResolveTimeDiscardStillRejects() {
        assertEquals(Costs.unpaidPart(new Cost("Discard<1/Card>", true), true), "CostDiscard");
    }

    private static final String LYS = "{\"id\":7,\"name\":\"Lys Alana Dignitary\"}";
    private static final String ELVES = "{\"id\":8,\"name\":\"Llanowar Elves\"}";
    private static final String FORESTS = "{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}";

    private static String lysBoard(String battlefield, String hand) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + FORESTS + battlefield + "],\"hand\":[" + LYS + hand + "]}}";
    }

    private static Function<JsonObject, Integer> lysPicker(boolean behold, List<JsonObject> costs) {
        return r -> {
            String kind = r.get("kind").getAsString();
            if (kind.equals("alt_cost")) {
                List<JsonObject> o = options(r);
                for (int i = 0; i < o.size(); i++) if (o.get(i).get("cost").getAsString().contains("Behold") == behold) return i;
                throw new AssertionError(o.toString());
            }
            return picker("Llanowar Elves", costs).apply(r);
        };
    }

    private static final String LYS_ALLOW = "{\"expert\":[\"Lys Alana Dignitary\"],\"opponent\":[]}";

    /**
     * The opponent's unseen hand may hold an Elf, so naming only the seen cards would model a behold-or-pay
     * opponent as one who can't behold, unmarked: the run rejects.
     */
    @Test
    public void aCastTimeBeholdRejectsAnUnseenHandCard() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\",\"opponent\":{\"battlefield\":[" + FORESTS
                + "],\"hand\":[" + LYS + ",{\"id\":9,\"hidden\":true}]}}";
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[],\"opponent\":[\"Lys Alana Dignitary\"]}", List.of(),
                lysPicker(true, new ArrayList<>()));
        assertEquals(String.valueOf(last(w).get("reason")), "\"cost:hidden\"", w.toString());
    }

    /** Beholding an Elf (the one in play or the one in hand, both offered) and paying {2} both cast the Elf. */
    @Test
    public void aCastTimeBeholdOffersNamedCardsAndThePaymentStaysAnOption() {
        String board = lysBoard("," + ELVES, ",{\"id\":9,\"name\":\"Llanowar Elves\"}");
        List<JsonObject> costs = new ArrayList<>();
        List<JsonObject> w = ReplayTest.walk(board, LYS_ALLOW, List.of(), lysPicker(true, costs));
        assertEquals(costs.size(), 1, w.toString());
        assertEquals(costNames(costs.get(0), "expert").stream().sorted().toList(), List.of("battlefield:Llanowar Elves", "hand:Llanowar Elves"));
        JsonObject s = last(w).getAsJsonObject("state");
        assertEquals(last(w).get("kind").getAsString(), "end", last(w).toString());
        PositionTest.named(PositionTest.zone(s, "expert", "battlefield"), "Lys Alana Dignitary");

        List<JsonObject> none = new ArrayList<>();
        JsonObject paid = last(ReplayTest.walk(board, LYS_ALLOW, List.of(), lysPicker(false, none)));
        assertEquals(paid.get("kind").getAsString(), "end", paid.toString());
        assertTrue(none.isEmpty(), none.toString());
        assertEquals(PositionTest.zone(paid.getAsJsonObject("state"), "expert", "battlefield").size(), 5, "Lys in play beside the three Forests and the Elf");
    }

    private static final String FBLTHP = "{\"id\":7,\"name\":\"Fblthp, Knows the Way\"}";

    private static String fblthpBoard(int lands) {
        StringBuilder b = new StringBuilder();
        for (int i = 1; i <= lands; i++) b.append("{\"id\":").append(i).append(",\"name\":\"Forest\"},");
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + b.substring(0, b.length() - 1) + "],\"hand\":[" + FBLTHP + "],"
                + "\"library\":[{\"id\":90,\"name\":\"Forest\"}]}}";
    }

    private static final String FBLTHP_ALLOW = "{\"expert\":[\"Fblthp, Knows the Way\"],\"opponent\":[]}";

    private static JsonObject firstOfKind(String board, String noMana, String kind) {
        List<JsonObject> w = new ArrayList<>();
        List<Integer> path = new ArrayList<>();
        for (int i = 0; i < 30; i++) {
            JsonObject r = ReplayTest.step(board, FBLTHP_ALLOW, path, noMana);
            w.add(r);
            if (r.get("kind").getAsString().equals(kind) || !r.has("options")) return r;
            path.add(0);
        }
        throw new AssertionError(w.toString());
    }

    /** XGG with four lands: X is 0, 1 or 2, and X=0 is a real option. */
    @Test
    public void xIsBoundedByWhatTheLandsCanPay() {
        JsonObject n = firstOfKind(fblthpBoard(4), null, "number");
        assertEquals(n.get("kind").getAsString(), "number", n.toString());
        List<String> got = new ArrayList<>();
        options(n).forEach(o -> got.add(o.toString()));
        assertEquals(got, List.of("{\"n\":0,\"x\":true}", "{\"n\":1,\"x\":true}", "{\"n\":2,\"x\":true}"));
    }

    /** Past 20 payable values the range still rejects, as an unbounded one did. */
    @Test
    public void aRangeStillOverTwentyAfterTheBoundRejects() {
        JsonObject r = firstOfKind(fblthpBoard(23), null, "rejected");
        assertEquals(r.get("reason").getAsString(), "number_range:announce_X", r.toString());
    }

    /** A "choose a number" effect is not an X announcement and keeps its own range check. */
    @Test
    public void aChooseNumberEffectIsUnchanged() {
        assertEquals(Combinations.numbers(0, 19, "chooseNumber").size(), 20);
        try {
            Combinations.numbers(0, 20, "chooseNumber");
            throw new AssertionError("expected a rejection");
        } catch (Unsupported e) {
            assertEquals(e.getMessage(), "number_range:chooseNumber");
        }
    }
}
