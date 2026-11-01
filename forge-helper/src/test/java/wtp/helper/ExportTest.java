// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNotEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import forge.GameCommand;
import forge.game.card.Card;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import org.testng.annotations.DataProvider;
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

    /** The path to the end, casting at the expert's priority while a cast is offered and taking {@link #payment} elsewhere. */
    static List<Integer> castThrough(String position, String allow) {
        return castThrough(position, allow, ExportTest::payment);
    }

    static List<Integer> castThrough(String position, String allow, Function<JsonObject, Integer> otherwise) {
        List<Integer> path = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            JsonObject r = ReplayTest.step(position, allow, path);
            if (!r.has("options")) return path;
            int pick = otherwise.apply(r);
            for (int j = 0; j < r.getAsJsonArray("options").size(); j++) {
                if (r.getAsJsonArray("options").get(j).getAsJsonObject().has("action")
                        && r.getAsJsonArray("options").get(j).getAsJsonObject().get("action").getAsString().equals("cast")) pick = j;
            }
            path.add(pick);
        }
        throw new AssertionError("no end");
    }

    /** Option 0, except that a payment leaves red sources alone when it can, so a Shock stays castable. */
    static int payment(JsonObject r) {
        if (!r.get("kind").getAsString().equals("payment")) return 0;
        List<JsonObject> o = ReplayTest.options(r);
        for (int i = 0; i < o.size(); i++) {
            boolean red = false;
            for (JsonElement u : o.get(i).getAsJsonArray("use")) red |= u.getAsJsonObject().get("ability").getAsString().equals("{T}: Add {R}.");
            if (!red) return i;
        }
        return 0;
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

    static final String PRIEST = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
            + "{\"id\":2,\"name\":\"Plains\"},{\"id\":3,\"name\":\"Plains\"},{\"id\":4,\"name\":\"Mountain\"}],"
            + "\"hand\":[{\"id\":5,\"name\":\"Banisher Priest\"},{\"id\":6,\"name\":\"Shock\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":7,%s}]}}";
    static final String PRIEST_ONLY = "{\"expert\":[\"Banisher Priest\"],\"opponent\":[]}";
    static final String BEARS = "\"name\":\"Grizzly Bears\"";

    static JsonObject priestExport() {
        String board = String.format(PRIEST, BEARS);
        return exported(board, PRIEST_ONLY, castThrough(board, PRIEST_ONLY));
    }

    static boolean anyUntilLeaves(JsonObject pos) {
        for (String who : List.of("expert", "opponent")) {
            for (JsonElement e : pos.getAsJsonObject(who).getAsJsonArray("exile")) if (e.getAsJsonObject().has("until_leaves")) return true;
        }
        return false;
    }

    static boolean has(JsonObject view, String who, String zone, String name) {
        for (JsonElement e : view.getAsJsonObject(who).getAsJsonArray(zone)) {
            if (e.getAsJsonObject().has("name") && e.getAsJsonObject().get("name").getAsString().equals(name)) return true;
        }
        return false;
    }

    static int option(JsonObject reply, String label) {
        List<JsonObject> o = ReplayTest.options(reply);
        for (int i = 0; i < o.size(); i++) if (o.get(i).toString().equals(label)) return i;
        throw new AssertionError("no " + label + " in " + o);
    }

    /** Steps from the root, the expert casting Shock at {@code who}'s Banisher Priest; the first reply after Shock resolved. */
    static JsonObject afterShock(String position, String who) {
        List<JsonObject> w = ReplayTest.walk(position, null, List.of(), x -> {
            JsonObject s = x.getAsJsonObject("state");
            if (x.get("kind").getAsString().equals("targets")) {
                return option(x, "{\"targets\":[" + RunnerTest.id(s, who, "battlefield", "Banisher Priest") + "]}");
            }
            if (ReplayTest.isExpertPriority(x) && has(s, "expert", "hand", "Shock")) return ReplayTest.index(x, "cast");
            return x.get("kind").getAsString().equals("priority") ? ReplayTest.index(x, "pass") : 0;
        });
        for (JsonObject r : w) if (has(r.getAsJsonObject("state"), "expert", "graveyard", "Shock")) return r;
        throw new AssertionError("Shock never resolved: " + w.get(w.size() - 1));
    }

    @Test
    public void untilItLeavesExports() {
        JsonObject pos = priestExport();
        int priest = card(pos, "expert", "battlefield", "Banisher Priest").get("id").getAsInt();
        JsonObject bears = card(pos, "opponent", "exile", "Grizzly Bears");
        assertTrue(bears.get("until_leaves").getAsBoolean(), bears.toString());
        assertEquals(bears.get("extra").getAsString(), "|ExiledWith:" + priest);
    }

    @Test
    public void untilLeavesIsInTheView() {
        String board = String.format(PRIEST, BEARS);
        JsonObject end = ReplayTest.step(board, PRIEST_ONLY, castThrough(board, PRIEST_ONLY)).getAsJsonObject("state");
        JsonObject bears = PositionTest.named(PositionTest.zone(end, "opponent", "exile"), "Grizzly Bears");
        assertEquals(bears.get("until_leaves").getAsInt(), RunnerTest.id(end, "expert", "battlefield", "Banisher Priest"));
        JsonObject pos = priestExport();
        String linked = View.fingerprint(View.of(Games.load(Position.fromJson(pos), 1)));
        card(pos, "opponent", "exile", "Grizzly Bears").remove("until_leaves");
        assertNotEquals(View.fingerprint(View.of(Games.load(Position.fromJson(pos), 1))), linked);
    }

    /** The return is Forge's leaves-play command, run as the host leaves: no decision comes between. */
    @Test
    public void reloadedHostLeavingReturnsTheCard() {
        JsonObject pos = priestExport();
        assertFalse(card(pos, "expert", "battlefield", "Mountain").has("tapped"), pos.toString());
        card(pos, "expert", "hand", "Shock");
        JsonObject s = afterShock(pos.toString(), "expert").getAsJsonObject("state");
        assertTrue(has(s, "opponent", "battlefield", "Grizzly Bears"), s.toString());
        assertEquals(PositionTest.zone(s, "opponent", "exile").size(), 0, s.toString());
        assertTrue(has(s, "expert", "graveyard", "Banisher Priest"), s.toString());
    }

    static final String LINKED = "{\"id\":%d,\"name\":\"Grizzly Bears\",\"until_leaves\":true,\"extra\":\"|ExiledWith:%d\"}";

    /** An exiled card returns under its owner's control, as a new object: on the expert's turn, sick. */
    @Test
    public void opponentsHostReturnsTheExpertsCard() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Shock\"}],\"exile\":[" + String.format(LINKED, 3, 4) + "]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Banisher Priest\"}]}}";
        JsonObject s = afterShock(board, "opponent").getAsJsonObject("state");
        JsonObject bears = PositionTest.named(PositionTest.zone(s, "expert", "battlefield"), "Grizzly Bears");
        assertTrue(bears.get("sick").getAsBoolean(), bears.toString());
    }

    @Test
    public void oneHostReturnsTwoCards() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},"
                + "{\"id\":4,\"name\":\"Banisher Priest\"}],\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"exile\":[" + String.format(LINKED, 5, 4) + "," + String.format(LINKED, 6, 4) + "]}}";
        JsonObject s = afterShock(board, "expert").getAsJsonObject("state");
        assertEquals(PositionTest.zone(s, "opponent", "battlefield").size(), 2, s.toString());
        assertEquals(PositionTest.zone(s, "opponent", "exile").size(), 0, s.toString());
    }

    /** A token exiled ceases to exist, so nothing waits to return. */
    @Test
    public void exiledTokenExports() {
        String board = String.format(PRIEST, "\"name\":\"w_1_1_soldier\",\"token\":true");
        JsonObject pos = exported(board, PRIEST_ONLY, castThrough(board, PRIEST_ONLY));
        assertEquals(pos.getAsJsonObject("opponent").getAsJsonArray("battlefield").size(), 0, pos.toString());
        assertFalse(anyUntilLeaves(pos), pos.toString());
    }

    @Test
    public void noTargetExports() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Plains\"},"
                + "{\"id\":3,\"name\":\"Plains\"},{\"id\":4,\"name\":\"Plains\"}],"
                + "\"hand\":[{\"id\":5,\"name\":\"Celebrate the Mountain-king\"}],"
                + "\"library\":[{\"id\":6,\"name\":\"Plains\"},{\"id\":7,\"name\":\"Plains\"}]}}";
        String allow = "{\"expert\":[\"Celebrate the Mountain-king\"],\"opponent\":[]}";
        JsonObject pos = exported(board, allow, castThrough(board, allow));
        card(pos, "expert", "battlefield", "Celebrate the Mountain-king");
        assertFalse(anyUntilLeaves(pos), pos.toString());
    }

    /**
     * Rule 610.3c: the host left before its exile resolved, so nothing is exiled (ChangeZoneEffect.checkValidDuration).
     * The opponent Shocks the Priest in response to its trigger; nobody is offered a response to their own stack.
     */
    @Test
    public void hostGoneBeforeTheExileResolves() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Plains\"},"
                + "{\"id\":3,\"name\":\"Plains\"}],\"hand\":[{\"id\":5,\"name\":\"Banisher Priest\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Mountain\"},{\"id\":7," + BEARS + "}],"
                + "\"hand\":[{\"id\":6,\"name\":\"Shock\"}]}}";
        String allow = "{\"expert\":[\"Banisher Priest\"],\"opponent\":[\"Shock\"]}";
        List<Integer> path = new ArrayList<>();
        for (JsonObject r = ReplayTest.step(board, allow, path); r.has("options"); r = ReplayTest.step(board, allow, path)) {
            JsonObject s = r.getAsJsonObject("state");
            boolean triggered = has(s, "expert", "battlefield", "Banisher Priest") && s.getAsJsonArray("stack").size() > 0;
            int pick = 0;
            if (r.get("kind").getAsString().equals("targets")) {
                pick = option(r, "{\"targets\":[" + RunnerTest.id(s, "expert", "battlefield", "Banisher Priest") + "]}");
            } else if (r.get("kind").getAsString().equals("priority")) {
                boolean cast = r.get("player").getAsString().equals("expert") ? has(s, "expert", "hand", "Banisher Priest")
                        : triggered && has(s, "opponent", "hand", "Shock");
                pick = ReplayTest.index(r, cast ? "cast" : "pass");
            }
            path.add(pick);
            assertTrue(path.size() < 50, "no end");
        }
        JsonObject pos = exported(board, allow, path);
        card(pos, "expert", "graveyard", "Banisher Priest");
        card(pos, "opponent", "graveyard", "Shock");
        card(pos, "opponent", "battlefield", "Grizzly Bears");
        assertFalse(anyUntilLeaves(pos), pos.toString());
    }

    @DataProvider
    static Object[][] untilOtherwise() {
        String swamps = "{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Swamp\"}";
        String mountains = "{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"},"
                + "{\"id\":3,\"name\":\"Mountain\"},{\"id\":4,\"name\":\"Mountain\"}";
        String gwu = "{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Plains\"},{\"id\":3,\"name\":\"Island\"}";
        String bears = "\"battlefield\":[{\"id\":7,\"name\":\"Grizzly Bears\"}]";
        return new Object[][] {
            {swamps, "Brain Maggot", "\"hand\":[{\"id\":7,\"name\":\"Grizzly Bears\"}]", "leaves_play", "origin:Hand"},
            {mountains, "Goblin Researcher", bears, "leaves_play", "command"},
            {mountains, "Gundabad Opportunist", bears, "until", "an effect ends at a later step"},
            {gwu, "Lagrella, the Magpie", bears, "leaves_play", "return_ability"},
        };
    }

    @Test(dataProvider = "untilOtherwise")
    public void untilOtherwiseStillRejects(String lands, String card, String opponent, String reason, String detail) {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands + "],\"hand\":[{\"id\":5,\"name\":\"" + card + "\"}],"
                + "\"library\":[{\"id\":8,\"name\":\"Forest\"},{\"id\":9,\"name\":\"Forest\"}]},\"opponent\":{" + opponent + "}}";
        String allow = "{\"expert\":[\"" + card + "\"],\"opponent\":[]}";
        // Brain Maggot's choice is "no card" first; the last option takes the Bears.
        JsonObject r = export(board, allow, castThrough(board, allow, x -> x.get("kind").getAsString().equals("cards")
                ? x.getAsJsonArray("options").size() - 1 : payment(x)));
        assertEquals(r.has("error") ? r.get("error").getAsString() : r.toString(), "export_unsupported:" + reason, r.toString());
        assertTrue(r.get("detail").getAsString().contains(detail), r.toString());
    }

    /** A card waiting on a host it isn't linked to (handleExiledWith can link elsewhere): a reload couldn't find its host. */
    @Test
    public void unlinkedUntilCardRejects() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":4,\"name\":\"Banisher Priest\"},"
                + "{\"id\":8,\"name\":\"Banisher Priest\"}]},\"opponent\":{\"exile\":[" + String.format(LINKED, 5, 4) + "]}}";
        Games.Loaded l = Games.load(PositionTest.pos(board), 1);
        Card bears = l.opponent().getCardsIn(ZoneType.Exile).get(0);
        Card host = bears.getExiledWith();
        for (Card c : l.expert().getCardsIn(ZoneType.Battlefield)) if (c != host) bears.setExiledWith(c);
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:leaves_play");
        assertTrue(f.getMessage().contains("link"), f.getMessage());
    }

    /**
     * A host that left without its command running still lists the card, and a reload would find a same-ID host
     * back on the battlefield and give it a return the game no longer has.
     */
    @Test
    public void staleUntilHostRejects() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":4,\"name\":\"Banisher Priest\"}]},"
                + "\"opponent\":{\"exile\":[" + String.format(LINKED, 5, 4) + "]}}";
        Games.Loaded l = Games.load(PositionTest.pos(board), 1);
        Card host = l.expert().getCardsIn(ZoneType.Battlefield).get(0);
        host.getLeavesPlayCommands().clear();
        l.game().getAction().moveToGraveyard(host, null);
        assertEquals(View.untilHost(l.opponent().getCardsIn(ZoneType.Exile).get(0)), host, "the stale link this guards");
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:leaves_play");
        assertTrue(f.getMessage().contains("stale_host"), f.getMessage());
    }

    @DataProvider
    static Object[][] commandLists() {
        return new Object[][] {{"untapCommandList"}, {"unattachCommandList"}, {"faceupCommandList"},
            {"facedownCommandList"}, {"phaseOutCommandList"}, {"staticCommandList"}};
    }

    /** A Forge command list GameState doesn't save ("until it untaps", "until turned face up") is lost on reload. */
    @Test(dataProvider = "commandLists")
    public void unsavedCommandListRejects(String list) {
        Games.Loaded l = Games.load(PositionTest.pos("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]}}"), 1);
        Card bears = l.expert().getCardsIn(ZoneType.Battlefield).get(0);
        GameCommand nothing = () -> {};
        switch (list) {
            case "untapCommandList" -> bears.addUntapCommand(nothing);
            case "unattachCommandList" -> bears.addUnattachCommand(nothing);
            case "faceupCommandList" -> bears.addFaceupCommand(nothing);
            case "facedownCommandList" -> bears.addFacedownCommand(nothing);
            case "phaseOutCommandList" -> bears.addPhaseOutCommand(nothing);
            default -> bears.addStaticCommandList(new Object[0]);
        }
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:command_list");
        assertEquals(f.getMessage(), list);
    }

    /** "At the beginning of your next upkeep" outlives the turn, and GameState doesn't save it. */
    @Test
    public void pendingDelayedTriggerRejects() {
        String board = "{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Slaughter Pact\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        String allow = "{\"expert\":[\"Slaughter Pact\"],\"opponent\":[]}";
        JsonObject r = export(board, allow, castThrough(board, allow));
        assertEquals(r.has("error") ? r.get("error").getAsString() : r.toString(), "export_unsupported:delayed_trigger", r.toString());
    }

    /** A permanent pump is no card field GameState writes and has no reason of its own: the round trip catches it. */
    @Test
    public void unsavedStateIsAMismatch() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Forest\"},{\"id\":4,\"name\":\"Grizzly Bears\"}],"
                + "\"hand\":[{\"id\":5,\"name\":\"Riding the Dilu Horse\"}]}}";
        String allow = "{\"expert\":[\"Riding the Dilu Horse\"],\"opponent\":[]}";
        JsonObject r = export(board, allow, castThrough(board, allow));
        assertEquals(r.has("error") ? r.get("error").getAsString() : r.toString(), "export_mismatch", r.toString());
        assertTrue(r.get("detail").getAsString().contains("Grizzly Bears"), r.toString());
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

    /** A card bounced to the opponent's hand, named in the view, is exported unseen, and the round trip agrees. */
    @Test
    public void bouncedRevealedCardDoesNotMismatch() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Unsummon\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Hill Giant\"}]}}";
        String allow = "{\"expert\":[\"Unsummon\"],\"opponent\":[]}";
        List<Integer> path = castThrough(board, allow);
        JsonObject end = ReplayTest.step(board, allow, path).getAsJsonObject("state");
        assertTrue(has(end, "opponent", "hand", "Hill Giant"), "the view names the bounced card: " + end);
        JsonObject pos = exported(board, allow, path);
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
        assertEquals(l.opponent().getCardsIn(ZoneType.Exile).get(0).getExiledWith().getName(), "Banisher Priest");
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

    /**
     * The instant that exiled the Bears is a new object in the graveyard but keeps its ID, which is all GameState's
     * loader resolves a link by: the link survives the reload, so the view keeps it.
     */
    @Test
    public void exiledWithASpellNowInTheGraveyardExports() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Swords to Plowshares\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";
        String allow = "{\"expert\":[\"Swords to Plowshares\"],\"opponent\":[]}";
        List<Integer> path = castThrough(board, allow);
        JsonObject end = ReplayTest.step(board, allow, path).getAsJsonObject("state");
        assertEquals(card(end, "opponent", "exile", "Grizzly Bears").get("exiled_with").getAsInt(),
                card(end, "expert", "graveyard", "Swords to Plowshares").get("id").getAsInt(), end.toString());
        JsonObject pos = exported(board, allow, path);
        Games.Loaded l = Games.load(Position.fromJson(pos), 1);
        assertEquals(l.opponent().getCardsIn(ZoneType.Exile).get(0).getExiledWith().getName(), "Swords to Plowshares");
    }

    /**
     * The token holding the Bears ceased to exist, so the link names an ID no zone holds. GameState still writes it,
     * its loader drops it, and a link to nothing does nothing, so the view leaves it out rather than mismatch.
     */
    @Test
    public void danglingExiledWithExports() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},"
                + "{\"id\":2,\"name\":\"w_1_1_soldier\",\"token\":true}],\"hand\":[{\"id\":3,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"exile\":[{\"id\":4,\"name\":\"Grizzly Bears\",\"extra\":\"|ExiledWith:2\"}]}}";
        String allow = "{\"expert\":[\"Shock\"],\"opponent\":[]}";
        JsonObject root = ReplayTest.step(board, allow, List.of()).getAsJsonObject("state");
        assertTrue(card(root, "opponent", "exile", "Grizzly Bears").has("exiled_with"), "live host: " + root);
        String soldier = "{\"targets\":[" + RunnerTest.id(root, "expert", "battlefield", "Soldier Token") + "]}";
        List<Integer> path = castThrough(board, allow, r -> r.get("kind").getAsString().equals("targets") ? option(r, soldier) : payment(r));
        JsonObject end = ReplayTest.step(board, allow, path).getAsJsonObject("state");
        assertFalse(has(end, "expert", "battlefield", "Soldier Token"), end.toString());
        assertFalse(card(end, "opponent", "exile", "Grizzly Bears").has("exiled_with"), end.toString());
        card(exported(board, allow, path), "opponent", "exile", "Grizzly Bears");
    }

    /** Each card makes a choice this turn that GameState doesn't write: as it enters, or a "hasn't been chosen" mode. */
    @DataProvider
    static Object[][] unsavedChoices() {
        String swamps = "{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Swamp\"}";
        return new Object[][] {
            {swamps, "{\"id\":3,\"name\":\"Gollum, Riddle Master\"}]", "Gollum, Riddle Master", "Gollum, Riddle Master: even_odd"},
            {swamps, "{\"id\":3,\"name\":\"Black Vise\"}]", "Black Vise", "Black Vise: player"},
            // The Beads fire at the end step and draw (mode 0); nothing is cast.
            {"{\"id\":3,\"name\":\"Kimoyo Beads\"}", "]", "", "Kimoyo Beads: modes"},
        };
    }

    @Test(dataProvider = "unsavedChoices")
    public void unsavedChoiceRejects(String battlefield, String hand, String cast, String detail) {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + battlefield + "],\"hand\":[" + hand + ","
                + "\"library\":[{\"id\":8,\"name\":\"Forest\"},{\"id\":9,\"name\":\"Forest\"}]}}";
        String allow = cast.isEmpty() ? NONE : "{\"expert\":[\"" + cast + "\"],\"opponent\":[]}";
        JsonObject r = export(board, allow, castThrough(board, allow));
        assertEquals(r.has("error") ? r.get("error").getAsString() : r.toString(), "export_unsupported:chosen", r.toString());
        assertEquals(r.get("detail").getAsString(), detail, r.toString());
    }

    /** An emblem, a dungeon or a lasting effect card lives in the command zone, which no Position zone carries. */
    @Test
    public void commandZoneCardRejects() {
        Games.Loaded l = Games.load(PositionTest.pos("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"}]}}"), 1);
        Card emblem = new Card(l.game().nextCardId(), l.game());
        emblem.setName("Test Emblem");
        emblem.setOwner(l.expert());
        emblem.setEmblem(true);
        l.expert().getZone(ZoneType.Command).add(emblem);
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:command_zone");
        assertEquals(f.getMessage(), "Test Emblem");
    }

    /** GameState doesn't write Plotted, so a plotted card would reload as plain exile, its free cast gone. */
    @Test
    public void plottedCardRejects() {
        Games.Loaded l = Games.load(PositionTest.pos("{\"turn\":3,\"expert\":{\"exile\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]}}"), 1);
        l.expert().getCardsIn(ZoneType.Exile).get(0).setPlotted(true);
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:plotted");
        assertEquals(f.getMessage(), "Grizzly Bears");
    }

    static Main.Failure nextUntapFailure(java.util.function.Consumer<Card> mark) {
        Games.Loaded l = Games.load(PositionTest.pos("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"}]}}"), 1);
        mark.accept(l.expert().getCardsIn(ZoneType.Battlefield).get(0));
        return org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
    }

    /** GameState saves neither the keyword nor an exert, so the card would untap after a reload. */
    @Test
    public void nextUntapKeywordIsRefused() {
        Main.Failure f = nextUntapFailure(c -> c.addHiddenExtrinsicKeywords(c.getGame().getNextTimestamp(), 0,
                List.of("This card doesn't untap during your next untap step.")));
        assertEquals(f.code, "export_unsupported:next_untap");
        assertEquals(f.getMessage(), "Forest");
    }

    @Test
    public void exertedIsRefused() {
        Main.Failure f = nextUntapFailure(Card::exert);
        assertEquals(f.code, "export_unsupported:next_untap");
    }

    @Test
    public void exportOffTheEndIsNotAtEnd() {
        String allow = "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[]}";
        JsonObject r = export(ReplayTest.BEARS_AND_ELVES, allow, List.of());
        assertEquals(r.get("error").getAsString(), "not_at_end", r.toString());
    }
}
