// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.ArrayList;
import java.util.List;
import org.testng.annotations.Test;

public class ReplacementOrderTest extends ForgeTest {
    private static final String ROOM = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"}],"
            + "\"hand\":[{\"id\":2,\"name\":\"Room of Refuge\"}]}}";

    /** A step request carrying {@code extra} fields (choice_overrides), unlike ReplayTest.step. */
    private static JsonObject step(String position, List<Integer> path, String extra) {
        JsonObject req = JsonParser.parseString("{\"id\":1,\"cmd\":\"step\",\"seed\":1}").getAsJsonObject();
        JsonObject pos = JsonParser.parseString(position).getAsJsonObject();
        for (String who : List.of("expert", "opponent")) {
            if (!pos.has(who)) pos.add(who, new JsonObject());
            pos.getAsJsonObject(who).addProperty("life", 20);
        }
        req.add("position", pos);
        JsonArray p = new JsonArray();
        path.forEach(p::add);
        req.add("path", p);
        if (extra != null) JsonParser.parseString(extra).getAsJsonObject().entrySet().forEach(e -> req.add(e.getKey(), e.getValue()));
        JsonObject reply = ServeTest.serve(req.toString()).get(0);
        assertTrue(reply.get("ok").getAsBoolean(), reply.toString());
        return reply;
    }

    private static List<String> colors(JsonObject reply) {
        List<String> out = new ArrayList<>();
        ReplayTest.options(reply).forEach(o -> out.add(o.get("color").getAsString()));
        return out;
    }

    /** The reply after taking the land play at the root (the first option that plays a land). */
    private static JsonObject afterLand(String position, String extra) {
        JsonObject root = step(position, List.of(), extra);
        return step(position, List.of(ReplayTest.index(root, "play_land")), extra);
    }

    private static JsonObject room(JsonObject reply) {
        for (var c : reply.getAsJsonObject("state").getAsJsonObject("expert").getAsJsonArray("battlefield")) {
            if (c.getAsJsonObject().get("name").getAsString().equals("Room of Refuge")) return c.getAsJsonObject();
        }
        throw new AssertionError("no Room of Refuge on the battlefield: " + reply);
    }

    @Test
    public void roomOfRefugeOffersFiveColorsAndEntersTapped() {
        JsonObject r = afterLand(ROOM, null);
        assertEquals(r.get("kind").getAsString(), "color");
        List<String> colors = colors(r);
        assertEquals(colors, List.of("White", "Blue", "Black", "Red", "Green"));
        for (int i = 0; i < colors.size(); i++) {
            JsonObject after = step(ROOM, List.of(ReplayTest.index(step(ROOM, List.of(), null), "play_land"), i), null);
            JsonObject room = room(after);
            assertTrue(room.get("tapped").getAsBoolean(), room.toString());
            assertEquals(room.getAsJsonArray("chosen_colors").toString().toLowerCase(), "[\"" + colors.get(i).toLowerCase() + "\"]");
        }
    }

    @Test
    public void colorOverrideLeavesOneOption() {
        // One option is no decision (the Chooser takes it unasked), so the game moves on with Green already chosen.
        JsonObject r = afterLand(ROOM, "{\"choice_overrides\":{\"color\":\"Green\"}}");
        assertTrue(!r.get("kind").getAsString().equals("color"), r.toString());
        assertEquals(room(r).getAsJsonArray("chosen_colors").toString().toLowerCase(), "[\"green\"]");
    }

    @Test
    public void overrideDoesNotTouchPayment() {
        // Mana Confluence's "any color" mana is chosen by chooseColor during payment, which the override must leave alone.
        for (String spell : List.of("Giant Growth", "Shock")) {
            String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mana Confluence\"},"
                    + "{\"id\":4,\"name\":\"Grizzly Bears\"}],\"hand\":[{\"id\":2,\"name\":\"" + spell + "\"}]}}";
            String extra = "{\"choice_overrides\":{\"color\":\"Green\"}}";
            List<Integer> path = new ArrayList<>(List.of(ReplayTest.index(step(board, List.of(), extra), "cast")));
            JsonObject r = step(board, path, extra);
            for (int i = 0; i < 10 && r.has("options"); i++) {
                assertTrue(!r.get("kind").getAsString().equals("rejected"), r.toString());
                path.add(0);
                r = step(board, path, extra);
            }
            assertEquals(r.get("kind").getAsString(), "end", spell + ": " + r);
        }
    }

    @Test
    public void otherColorChoicesStillRefuse() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Brave the Elements\"}]}}";
        List<Integer> path = new ArrayList<>(List.of(ReplayTest.index(step(board, List.of(), null), "cast")));
        for (int i = 0; i < 10; i++) {
            JsonObject r = step(board, path, "{\"choice_overrides\":{\"color\":\"Green\"}}");
            if (r.get("kind").getAsString().equals("rejected")) {
                assertEquals(r.get("reason").getAsString(), "chooseColors");
                return;
            }
            assertTrue(r.has("options"), r.toString());
            path.add(0);
        }
        throw new AssertionError("never rejected");
    }

    @Test
    public void twoNonTapReplacersStillRefuse() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Root Maze\"},{\"id\":3,\"name\":\"Root Maze\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Forest\"}]}}";
        JsonObject r = afterLand(board, null);
        assertEquals(r.get("kind").getAsString(), "rejected", r.toString());
        assertEquals(r.get("reason").getAsString(), "chooseSingleReplacementEffect");
    }

    @Test
    public void badChoiceOverrideIsABadRequest() {
        // A well-formed request apart from the override, so the BadRequest can only be the override's.
        for (String bad : List.of("{\"color\":3}", "{\"color\":\"Purple\"}", "{\"size\":\"Green\"}", "[]")) {
            JsonObject req = JsonParser.parseString("{\"id\":1,\"cmd\":\"step\",\"seed\":1,\"path\":[],\"position\":"
                    + ROOM.replace("\"expert\":{", "\"opponent\":{\"life\":20},\"expert\":{\"life\":20,")
                    + ",\"choice_overrides\":" + bad + "}").getAsJsonObject();
            JsonObject r = ServeTest.serve(req.toString()).get(0);
            assertEquals(r.get("error").getAsString(), "bad_request", r.toString());
        }
    }
}
