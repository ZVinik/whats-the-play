// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static wtp.helper.ReplayTest.options;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import org.testng.annotations.Test;

/**
 * Alternative additional costs (Stir Up Trouble: "sacrifice an artifact or creature or pay {4}") and typed
 * sacrifice costs, whose permanents are the payer's choice.
 */
public class AltCostTest extends ForgeTest {
    private static final String ALLOW = "{\"expert\":[\"Stir Up Trouble\"],\"opponent\":[]}";

    /** The expert's turn: {@code swamps} Swamps, their {@code creatures}, Stir Up Trouble in hand, the opponent's Bears. */
    private static String board(int swamps, String... creatures) {
        StringBuilder b = new StringBuilder();
        int id = 1;
        for (int i = 0; i < swamps; i++) b.append("{\"id\":").append(id++).append(",\"name\":\"Swamp\"},");
        for (String c : creatures) b.append("{\"id\":").append(id++).append(",\"name\":\"").append(c).append("\"},");
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + b.substring(0, b.length() - 1) + "],"
                + "\"hand\":[{\"id\":50,\"name\":\"Stir Up Trouble\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":60,\"name\":\"Grizzly Bears\"}]}}";
    }

    /** Casts or activates what the list allows, takes {@code alt}'s cost, targets the opponent's Bears, else the first option. */
    private static Function<JsonObject, Integer> picker(boolean sacrifice, List<String> kinds) {
        return r -> {
            String kind = r.get("kind").getAsString();
            kinds.add(kind);
            List<JsonObject> o = options(r);
            for (int i = 0; i < o.size(); i++) {
                JsonObject l = o.get(i);
                if (kind.equals("priority") && l.get("action").getAsString().matches("cast|activate")) return i;
                if (kind.equals("alt_cost") && l.get("cost").getAsString().contains("Sacrifice") == sacrifice) return i;
                if (kind.equals("targets") && l.get("targets").toString().equals(
                        "[" + RunnerTest.id(r.getAsJsonObject("state"), "opponent", "battlefield", "Grizzly Bears") + "]")) {
                    return i;
                }
            }
            return kind.equals("priority") ? ReplayTest.index(r, "pass") : 0;
        };
    }

    private static List<JsonObject> walk(String board, String allow, boolean sacrifice, List<String> kinds) {
        return ReplayTest.walk(board, allow, List.of(), picker(sacrifice, kinds));
    }

    private static JsonObject end(List<JsonObject> w) {
        JsonObject last = w.get(w.size() - 1);
        assertEquals(last.get("kind").getAsString(), "end", last.toString());
        return last.getAsJsonObject("state");
    }

    private static JsonObject first(List<JsonObject> w, String kind) {
        for (JsonObject r : w) if (r.get("kind").getAsString().equals(kind)) return r;
        throw new AssertionError("no " + kind + " in " + w);
    }

    private static Set<String> names(JsonObject state, String who, String zone) {
        Set<String> out = new HashSet<>();
        for (JsonElement c : PositionTest.zone(state, who, zone)) out.add(c.getAsJsonObject().get("name").getAsString());
        return out;
    }

    @Test
    public void bothCostsAreADecision() {
        JsonObject alt = first(walk(board(5, "Grizzly Bears"), ALLOW, false, new ArrayList<>()), "alt_cost");
        assertEquals(alt.get("player").getAsString(), "expert");
        List<JsonObject> o = options(alt);
        assertEquals(o.size(), 2, o.toString());
        Set<String> labels = new HashSet<>();
        o.forEach(l -> labels.add(l.toString()));
        assertEquals(labels, Set.of("{\"face\":\"Stir Up Trouble\",\"cost\":\"{4}{B}\"}",
                "{\"face\":\"Stir Up Trouble\",\"cost\":\"{B}, Sacrifice an artifact or creature\"}"));
    }

    @Test
    public void payingFourLeavesTheCreature() {
        JsonObject s = end(walk(board(5, "Grizzly Bears"), ALLOW, false, new ArrayList<>()));
        assertEquals(names(s, "expert", "battlefield"), Set.of("Swamp", "Grizzly Bears"));
        assertEquals(names(s, "opponent", "graveyard"), Set.of("Grizzly Bears"));
    }

    /** Which creature to sacrifice is the cost's own choice, labelled as a behold's. */
    @Test
    public void sacrificingChoosesTheCreature() {
        List<String> kinds = new ArrayList<>();
        List<JsonObject> w = walk(board(5, "Grizzly Bears", "Llanowar Elves"), ALLOW, true, kinds);
        JsonObject cost = first(w, "cost");
        assertEquals(options(cost).size(), 2, options(cost).toString());
        for (JsonObject l : options(cost)) assertEquals(l.getAsJsonArray("cards").size(), 1, l.toString());
        JsonObject s = end(w);
        assertEquals(PositionTest.zone(s, "expert", "battlefield").size(), 6);
        assertEquals(names(s, "expert", "graveyard").size(), 2, s.toString());
    }

    /** One Swamp can't pay {4}{B}, so sacrificing is the only option: no node. */
    @Test
    public void onePayableCostIsNoNode() {
        List<String> kinds = new ArrayList<>();
        JsonObject s = end(walk(board(1, "Grizzly Bears"), ALLOW, true, kinds));
        assertFalse(kinds.contains("alt_cost"), kinds.toString());
        assertEquals(names(s, "expert", "graveyard"), Set.of("Grizzly Bears", "Stir Up Trouble"));
    }

    @Test
    public void opponentChoosesInReplay() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\","
                + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Swamp\"},{\"id\":3,\"name\":\"Swamp\"},"
                + "{\"id\":4,\"name\":\"Swamp\"},{\"id\":5,\"name\":\"Swamp\"},{\"id\":6,\"name\":\"Swamp\"},"
                + "{\"id\":7,\"name\":\"Llanowar Elves\"}],"
                + "\"hand\":[{\"id\":8,\"name\":\"Stir Up Trouble\"}],\"library_count\":2}}";
        List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[],\"opponent\":[\"Stir Up Trouble\"]}", List.of(),
                r -> r.get("kind").getAsString().equals("priority") && r.get("player").getAsString().equals("opponent")
                        ? ReplayTest.index(r, "cast") : 0);
        JsonObject alt = first(w, "alt_cost");
        assertEquals(alt.get("player").getAsString(), "opponent");
        assertEquals(options(alt).size(), 2, options(alt).toString());
    }

    /** Discover asks which of an Adventure card's faces to cast, then waives the cost: still not enumerated. */
    @Test
    public void effectCastOfTwoFacesRejects() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"},"
                + "{\"id\":3,\"name\":\"Mountain\"},{\"id\":4,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":5,\"name\":\"Geological Appraiser\"}],"
                + "\"library\":[{\"id\":6,\"name\":\"Bonecrusher Giant\"}]}}";
        List<JsonObject> w = walk(board, "{\"expert\":[\"Geological Appraiser\"],\"opponent\":[]}", false, new ArrayList<>());
        JsonObject last = w.get(w.size() - 1);
        assertEquals(last.get("reason").getAsString(), "getAbilityToPlay", last.toString());
    }

    /** "{3},{T} or {U},{T}" with one Island: only the AlternateCost is payable, and the ability is still offered. */
    @Test
    public void abilityPayableOnlyByItsAlternateCostIsOffered() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"},"
                + "{\"id\":2,\"name\":\"Crystal Shard\"}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";
        String allow = "{\"expert\":[\"Crystal Shard\"],\"opponent\":[]}";
        JsonObject root = ReplayTest.step(board, allow, List.of());
        assertEquals(root.get("kind").getAsString(), "priority", root.toString());
        assertEquals(ReplayTest.index(root, "activate"), 0, root.toString());
        List<String> kinds = new ArrayList<>();
        JsonObject s = end(walk(board, allow, false, kinds));
        assertFalse(kinds.contains("alt_cost"), kinds.toString());
        assertEquals(names(s, "opponent", "hand"), Set.of("Grizzly Bears"));
    }

    /** "Sacrifice a creature: this gets +2/+2": any of the expert's creatures, itself included. */
    @Test
    public void activatedSacrificeChoosesTheCreature() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Bloodthrone Vampire\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"},{\"id\":3,\"name\":\"Llanowar Elves\"}]}}";
        List<JsonObject> w = walk(board, "{\"expert\":[\"Bloodthrone Vampire\"],\"opponent\":[]}", true, new ArrayList<>());
        JsonObject cost = first(w, "cost");
        Set<String> sacrificed = new HashSet<>();
        for (JsonObject l : options(cost)) {
            int id = l.getAsJsonArray("cards").get(0).getAsInt();
            for (JsonElement c : PositionTest.zone(cost.getAsJsonObject("state"), "expert", "battlefield")) {
                if (c.getAsJsonObject().get("id").getAsInt() == id) sacrificed.add(c.getAsJsonObject().get("name").getAsString());
            }
        }
        assertEquals(sacrificed, Set.of("Bloodthrone Vampire", "Grizzly Bears", "Llanowar Elves"));
        assertEquals(names(end(w), "expert", "graveyard").size(), 1);
    }
}
