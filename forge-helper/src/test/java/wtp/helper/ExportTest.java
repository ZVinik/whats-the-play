// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.ArrayList;
import java.util.List;
import org.testng.annotations.Test;

public class ExportTest extends ForgeTest {
    static final String NONE = "{\"expert\":[],\"opponent\":[]}";

    static JsonObject export(String position, String allow, List<Integer> path) {
        JsonObject pos = JsonParser.parseString(position).getAsJsonObject();
        for (String who : List.of("expert", "opponent")) {
            if (!pos.has(who)) pos.add(who, new JsonObject());
            if (!pos.getAsJsonObject(who).has("life")) pos.getAsJsonObject(who).addProperty("life", 20);
        }
        JsonObject r = new JsonObject();
        r.addProperty("id", 1);
        r.addProperty("cmd", "export");
        r.add("position", pos);
        r.addProperty("seed", 1);
        JsonArray p = new JsonArray();
        path.forEach(p::add);
        r.add("path", p);
        if (allow != null) r.add("allow", JsonParser.parseString(allow));
        return ServeTest.serve(r.toString()).get(0);
    }

    static JsonObject exported(String position, String allow, List<Integer> path) {
        JsonObject r = export(position, allow, path);
        assertTrue(r.get("ok").getAsBoolean(), r.toString());
        return r.getAsJsonObject("position");
    }

    /** The path to the end, casting at the expert's priority while a cast is offered and taking option 0 elsewhere. */
    static List<Integer> castThrough(String position, String allow) {
        List<Integer> path = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            JsonObject r = ReplayTest.step(position, allow, path);
            if (!r.has("options")) return path;
            int pick = 0;
            for (int j = 0; j < r.getAsJsonArray("options").size(); j++) {
                if (r.getAsJsonArray("options").get(j).getAsJsonObject().has("action")
                        && r.getAsJsonArray("options").get(j).getAsJsonObject().get("action").getAsString().equals("cast")) pick = j;
            }
            path.add(pick);
        }
        throw new AssertionError("no end");
    }

    static JsonObject card(JsonObject pos, String who, String zone, String name) {
        for (JsonElement e : pos.getAsJsonObject(who).getAsJsonArray(zone)) {
            JsonObject c = e.getAsJsonObject();
            if (c.has("name") && c.get("name").getAsString().equals(name)) return c;
        }
        throw new AssertionError("no " + name + " in " + who + " " + zone + ": " + pos);
    }

    static final String BOARD = "{\"turn\":3,\"expert\":{\"battlefield\":["
            + "{\"id\":1,\"name\":\"Grizzly Bears\",\"sick\":true,\"counters\":{\"P1P1\":1}},"
            + "{\"id\":2,\"name\":\"Short Sword\",\"attached_to\":1},"
            + "{\"id\":3,\"name\":\"c_a_treasure_sac\",\"token\":true}],"
            + "\"hand\":[{\"id\":4,\"name\":\"Shock\"}],"
            + "\"library\":[{\"id\":5,\"name\":\"Forest\",\"sampled\":true}]},"
            + "\"opponent\":{\"hand_count\":2}}";

    @Test
    public void exportRoundTrips() {
        JsonObject r = export(BOARD, NONE, List.of());
        assertTrue(r.get("ok").getAsBoolean(), r.toString());
        JsonObject pos = r.getAsJsonObject("position");
        assertEquals(pos.get("turn").getAsInt(), 3);
        assertEquals(pos.get("active").getAsString(), "expert");
        assertTrue(r.has("fingerprint"));
        JsonObject bears = card(pos, "expert", "battlefield", "Grizzly Bears");
        assertEquals(bears.getAsJsonObject("counters").get("P1P1").getAsInt(), 1);
        assertEquals(card(pos, "expert", "battlefield", "Short Sword").get("attached_to").getAsInt(), bears.get("id").getAsInt());
        assertTrue(card(pos, "expert", "battlefield", "c_a_treasure_sac").get("token").getAsBoolean());
        JsonArray hand = pos.getAsJsonObject("opponent").getAsJsonArray("hand");
        assertEquals(hand.size(), 2);
        hand.forEach(c -> assertTrue(c.getAsJsonObject().get("hidden").getAsBoolean(), hand.toString()));
        assertTrue(card(pos, "expert", "library", "Forest").get("sampled").getAsBoolean());
    }

    /** Loaded through GameState's TokenInfo, a Treasure would be a vanilla artifact: no mana to pay for Shock. */
    @Test
    public void reloadedTreasureCanBeSacrificed() {
        String pos = exported(BOARD, NONE, List.of()).toString();
        JsonObject root = ReplayTest.step(pos, null, List.of());
        List<JsonObject> w = ReplayTest.walk(pos, null, List.of(ReplayTest.index(root, "cast")), x -> 0);
        JsonObject end = w.get(w.size() - 1);
        assertEquals(end.get("kind").getAsString(), "end", end.toString());
        for (JsonElement c : PositionTest.zone(end.getAsJsonObject("state"), "expert", "battlefield")) {
            assertFalse(c.getAsJsonObject().get("token").getAsBoolean(), "the Treasure paid for Shock: " + c);
        }
    }

    @Test
    public void untilItLeavesRejectsByName() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Plains\"},"
                + "{\"id\":3,\"name\":\"Plains\"}],\"hand\":[{\"id\":4,\"name\":\"Banisher Priest\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":5,\"name\":\"Grizzly Bears\"}]}}";
        String allow = "{\"expert\":[\"Banisher Priest\"],\"opponent\":[]}";
        List<Integer> path = castThrough(board, allow);
        JsonObject r = export(board, allow, path);
        assertEquals(r.get("error").getAsString(), "export_unsupported:leaves_play", r.toString());
    }

    @Test
    public void enduringStoryRoundTrips() {
        String board = "{\"turn\":3,\"expert\":{\"enduring_story\":true,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"}]}}";
        JsonObject pos = exported(board, NONE, List.of());
        assertTrue(pos.getAsJsonObject("expert").get("enduring_story").getAsBoolean());
        assertFalse(pos.getAsJsonObject("opponent").has("enduring_story"));
        Games.Loaded l = Games.load(Position.fromJson(pos), 1);
        assertTrue(l.expert().hasEnduringStory());
        assertFalse(l.opponent().hasEnduringStory());
    }

    @Test
    public void exportAfterAPlayKeepsItsEffects() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\",\"sick\":true}],\"hand\":[{\"id\":3,\"name\":\"Battlegrowth\"}]}}";
        String allow = "{\"expert\":[\"Battlegrowth\"],\"opponent\":[]}";
        JsonObject pos = exported(board, allow, castThrough(board, allow));
        assertEquals(card(pos, "expert", "battlefield", "Grizzly Bears").getAsJsonObject("counters").get("P1P1").getAsInt(), 1);
        card(pos, "expert", "graveyard", "Battlegrowth");
    }

    /** A card the record named in the opponent's hand (a bounce) is exported unseen, and the round trip agrees. */
    @Test
    public void bouncedRevealedCardDoesNotMismatch() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"}]},"
                + "\"opponent\":{\"hand\":[{\"id\":2,\"name\":\"Hill Giant\"}]}}";
        JsonObject pos = exported(board, NONE, List.of());
        JsonArray hand = pos.getAsJsonObject("opponent").getAsJsonArray("hand");
        assertEquals(hand.size(), 1);
        assertTrue(hand.get(0).getAsJsonObject().get("hidden").getAsBoolean());
        assertFalse(hand.get(0).getAsJsonObject().has("name"));
    }

    /** Unseen is only the identity: a hidden card's tap and its ExiledWith link survive export and reload. */
    @Test
    public void hiddenCardStateSurvives() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Banisher Priest\",\"sick\":true}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"hidden\":true,\"tapped\":true}],"
                + "\"exile\":[{\"id\":3,\"hidden\":true,\"extra\":\"|ExiledWith:1\"}]}}";
        JsonObject pos = exported(board, NONE, List.of());
        int priest = card(pos, "expert", "battlefield", "Banisher Priest").get("id").getAsInt();
        JsonObject tapped = pos.getAsJsonObject("opponent").getAsJsonArray("battlefield").get(0).getAsJsonObject();
        assertTrue(tapped.get("hidden").getAsBoolean() && tapped.get("tapped").getAsBoolean(), tapped.toString());
        assertFalse(tapped.has("name"));
        JsonObject exiled = pos.getAsJsonObject("opponent").getAsJsonArray("exile").get(0).getAsJsonObject();
        assertEquals(exiled.get("extra").getAsString(), "|ExiledWith:" + priest, exiled.toString());
        Games.Loaded l = Games.load(Position.fromJson(pos), 1);
        assertEquals(l.opponent().getCardsIn(forge.game.zone.ZoneType.Exile).get(0).getExiledWith().getName(), "Banisher Priest");
        JsonObject v = View.of(l);
        assertTrue(PositionTest.zone(v, "opponent", "battlefield").get(0).getAsJsonObject().get("tapped").getAsBoolean(),
                "the view shows a hidden card's tap, so the round trip compares it");
    }

    /** Forge keeps "this turn" delayed triggers until the next turn starts; they end with this one, so they export. */
    @Test
    public void unfiredThisTurnDelayedTriggerExports() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\",\"sick\":true}],\"hand\":[{\"id\":3,\"name\":\"Blessed Defiance\"}]}}";
        String allow = "{\"expert\":[\"Blessed Defiance\"],\"opponent\":[]}";
        card(exported(board, allow, castThrough(board, allow)), "expert", "graveyard", "Blessed Defiance");
    }

    /** Sickness means nothing off the battlefield: the creature that entered and died this turn reloads unsick. */
    @Test
    public void creatureThatDiedThisTurnExports() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Swamp\"},"
                + "{\"id\":3,\"name\":\"Grizzly Bears\",\"sick\":true}],\"hand\":[{\"id\":4,\"name\":\"Doom Blade\"}]}}";
        String allow = "{\"expert\":[\"Doom Blade\"],\"opponent\":[]}";
        JsonObject pos = exported(board, allow, castThrough(board, allow));
        assertFalse(card(pos, "expert", "graveyard", "Grizzly Bears").has("sick"));
    }

    static final String FORESTS = "{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
            + "{\"id\":3,\"name\":\"Forest\"},{\"id\":4,\"name\":\"Forest\"}";

    /** The adventure's "you may cast the creature" effect is the card's on_adventure flag, and reloads as one. */
    @Test
    public void adventureCastThisTurnStaysCastable() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + FORESTS + "],\"hand\":[{\"id\":5,\"name\":\"Lovestruck Beast\"}]}}";
        String allow = "{\"expert\":[\"Heart's Desire\"],\"opponent\":[]}";
        JsonObject pos = exported(board, allow, castThrough(board, allow));
        assertTrue(card(pos, "expert", "exile", "Lovestruck Beast").get("on_adventure").getAsBoolean(), pos.toString());
        JsonObject root = ReplayTest.step(pos.toString(), "{\"expert\":[\"Lovestruck Beast\"],\"opponent\":[]}", List.of());
        assertEquals(ReplayTest.options(root).get(ReplayTest.index(root, "cast")).get("face").getAsString(), "Lovestruck Beast");
        assertTrue(card(root.getAsJsonObject("state"), "expert", "exile", "Lovestruck Beast").get("on_adventure").getAsBoolean());
        assertEquals(root.getAsJsonObject("state").getAsJsonObject("expert").getAsJsonArray("command").size(), 0);
    }

    /** An adventure card exiled some other way (a removal's "exile it instead") is not on an adventure. */
    @Test
    public void adventureCardExiledOtherwiseIsNotOnAdventure() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + FORESTS + "],\"exile\":[{\"id\":5,\"name\":\"Lovestruck Beast\"}]}}";
        JsonObject pos = exported(board, NONE, List.of());
        assertFalse(card(pos, "expert", "exile", "Lovestruck Beast").has("on_adventure"), pos.toString());
    }

    @Test
    public void exportOffTheEndIsNotAtEnd() {
        String allow = "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[]}";
        JsonObject r = export(ReplayTest.BEARS_AND_ELVES, allow, List.of());
        assertEquals(r.get("error").getAsString(), "not_at_end", r.toString());
    }
}
