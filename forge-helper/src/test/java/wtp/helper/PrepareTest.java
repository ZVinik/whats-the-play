// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNotEquals;
import static org.testng.Assert.assertTrue;
import static wtp.helper.PositionTest.zone;
import static wtp.helper.RunnerTest.id;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import forge.GameCommand;
import forge.game.card.Card;
import forge.game.zone.ZoneType;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.function.Function;
import org.testng.annotations.Test;

/**
 * Prepare (FRA): a prepared creature lets its controller cast a copy of its linked spell. Forge keeps that as an
 * exiled copy plus a command-zone effect and a leaves-play command, none of which GameState saves, so the view,
 * the export and the reload all treat the pair as one flag on the creature.
 */
public class PrepareTest extends ForgeTest {
    static String lands(String name, int n, int firstId) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add("{\"id\":" + (firstId + i) + ",\"name\":\"" + name + "\"}");
        return String.join(",", out);
    }

    static String allow(String... names) {
        return "{\"expert\":[" + (names.length == 0 ? "" : "\"" + String.join("\",\"", names) + "\"") + "],\"opponent\":[]}";
    }

    static final String VANGUARD = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Forest", 4, 1)
            + "],\"hand\":[{\"id\":9,\"name\":\"Vigorbloom Vanguard\"}]}}";
    static final String PREPARED = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Forest", 3, 1)
            + ",{\"id\":9,\"name\":\"Vigorbloom Vanguard\",\"prepared\":true}]}}";

    record Run(List<Integer> path, List<JsonObject> replies) {
        JsonObject end() {
            return replies.get(replies.size() - 1);
        }

        JsonObject state() {
            assertTrue(end().has("state"), end().toString());
            return end().getAsJsonObject("state");
        }
    }

    static boolean matches(JsonObject option, String want) {
        if (option.has("face")) return option.get("face").getAsString().equals(want);
        return option.has("ability") && option.get("ability").getAsString().contains(want);
    }

    /** Option 0 except that a payment leaves blue sources alone when it can, so a blue spell stays castable. */
    static int pay(JsonObject r) {
        List<JsonObject> o = ReplayTest.options(r);
        for (int i = 0; i < o.size(); i++) if (!o.get(i).toString().contains("Add {U}")) return i;
        return 0;
    }

    /**
     * Plays the expert's turn: at each of its priorities the next wanted play (a cast's face, or text in an
     * activation) if offered, else a pass. {@code special} may take any other decision (null defers to option 0).
     */
    static Run run(String board, String allow, Function<JsonObject, Integer> special, String... wanted) {
        Deque<String> want = new ArrayDeque<>(List.of(wanted));
        List<Integer> path = new ArrayList<>();
        List<JsonObject> replies = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            JsonObject r = ReplayTest.step(board, allow, path);
            replies.add(r);
            if (!r.has("options")) return new Run(path, replies);
            Integer pick = special == null ? null : special.apply(r);
            if (pick == null) {
                String kind = r.get("kind").getAsString();
                pick = kind.equals("payment") ? pay(r) : 0;
                if (kind.equals("priority")) {
                    pick = ReplayTest.index(r, "pass");
                    if (ReplayTest.isExpertPriority(r) && !want.isEmpty()) {
                        List<JsonObject> o = ReplayTest.options(r);
                        for (int j = 0; j < o.size(); j++) {
                            if (matches(o.get(j), want.peek())) {
                                pick = j;
                                want.pop();
                                break;
                            }
                        }
                    }
                }
            }
            path.add(pick);
        }
        throw new AssertionError("no end");
    }

    static Run run(String board, String allow, String... wanted) {
        return run(board, allow, null, wanted);
    }

    static JsonObject exportOf(String board, String allow, Run r) {
        return ExportTest.exported(board, allow, r.path());
    }

    static List<JsonObject> casts(JsonObject root) {
        List<JsonObject> out = new ArrayList<>();
        for (JsonObject o : ReplayTest.options(root)) if (o.has("action") && o.get("action").getAsString().equals("cast")) out.add(o);
        return out;
    }

    static boolean prepared(JsonObject view, String who, String name) {
        JsonObject c = PositionTest.named(zone(view, who, "battlefield"), name);
        return c.has("prepared") && c.get("prepared").getAsBoolean();
    }

    static void assertNoCopyOrEffect(JsonObject view, String who) {
        assertEquals(zone(view, who, "exile").size(), 0, view.toString());
        assertEquals(view.getAsJsonObject(who).getAsJsonArray("command").size(), 0, view.toString());
    }

    @Test
    public void entersPreparedIsShownOnTheCreatureOnly() {
        JsonObject s = run(VANGUARD, allow("Vigorbloom Vanguard"), "Vigorbloom Vanguard").state();
        assertTrue(prepared(s, "expert", "Vigorbloom Vanguard"), s.toString());
        assertNoCopyOrEffect(s, "expert");
        assertNoCopyOrEffect(s, "opponent");
    }

    @Test
    public void exportReloadKeepsPreparedAndTheCast() {
        JsonObject pos = exportOf(VANGUARD, allow("Vigorbloom Vanguard"), run(VANGUARD, allow("Vigorbloom Vanguard"), "Vigorbloom Vanguard"));
        assertTrue(ExportTest.card(pos, "expert", "battlefield", "Vigorbloom Vanguard").get("prepared").getAsBoolean(), pos.toString());
        assertEquals(pos.getAsJsonObject("expert").getAsJsonArray("exile").size(), 0, pos.toString());
        JsonObject root = ReplayTest.step(pos.toString(), allow("Seed Suture"), List.of());
        List<JsonObject> cast = casts(root);
        assertEquals(cast.size(), 1, root.toString());
        assertEquals(cast.get(0).get("face").getAsString(), "Seed Suture");
        assertEquals(cast.get(0).get("card").getAsInt(), id(root.getAsJsonObject("state"), "expert", "battlefield", "Vigorbloom Vanguard"));
    }

    @Test
    public void castingTheSpellUnprepares() {
        Run r = run(PREPARED, allow("Seed Suture"), "Seed Suture");
        JsonObject s = r.state();
        assertFalse(prepared(s, "expert", "Vigorbloom Vanguard"), s.toString());
        assertEquals(s.getAsJsonObject("expert").get("life").getAsInt(), 21, s.toString());
        assertEquals(PositionTest.named(zone(s, "expert", "battlefield"), "Vigorbloom Vanguard").getAsJsonObject("counters").get("P1P1").getAsInt(), 1);
        assertNoCopyOrEffect(s, "expert");
    }

    @Test
    public void castOnOneTurnExportedTheNext() {
        JsonObject pos = exportOf(PREPARED, allow("Seed Suture"), run(PREPARED, allow("Seed Suture"), "Seed Suture"));
        assertFalse(ExportTest.card(pos, "expert", "battlefield", "Vigorbloom Vanguard").has("prepared"), pos.toString());
        JsonObject root = ReplayTest.step(pos.toString(), allow("Seed Suture"), List.of());
        assertEquals(casts(root).size(), 0, root.toString());
        assertFalse(prepared(root.getAsJsonObject("state"), "expert", "Vigorbloom Vanguard"));
    }

    /** Hexhaven Dueling Arena prepares the creature again after its spell was cast, so it carries a spent lambda and a live one. */
    @Test
    public void preparedAgainCarriesTwoLambdas() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Island", 1, 1) + "," + lands("Swamp", 1, 2) + ","
                + lands("Forest", 4, 3) + ",{\"id\":7,\"name\":\"Hexhaven Dueling Arena\"},"
                + "{\"id\":8,\"name\":\"Paradox Shaper\",\"prepared\":true}],\"library\":[" + lands("Forest", 4, 20) + "]}}";
        String allow = allow("Omit Variables", "Hexhaven Dueling Arena");
        Run r = run(board, allow, "Omit Variables", "{4}, {T}: Target creature becomes prepared");
        assertTrue(prepared(r.state(), "expert", "Paradox Shaper"), r.state().toString());
        JsonObject pos = exportOf(board, allow, r);
        assertTrue(ExportTest.card(pos, "expert", "battlefield", "Paradox Shaper").get("prepared").getAsBoolean(), pos.toString());
        assertEquals(casts(ReplayTest.step(pos.toString(), allow("Omit Variables"), List.of())).size(), 1);
    }

    @Test
    public void preparingWhilePreparedIsANoOp() {
        Games.Loaded l = Games.load(PositionTest.pos(PREPARED), 1);
        Card c = l.expert().getCardsIn(ZoneType.Battlefield).stream().filter(x -> x.getName().equals("Vigorbloom Vanguard")).findFirst().orElseThrow();
        Games.prepare(c);
        assertEquals(l.expert().getCardsIn(ZoneType.Exile).size(), 1);
        assertEquals(l.expert().getCardsIn(ZoneType.Command).size(), 1);
        assertTrue(c.isPrepared());
        assertEquals(casts(ReplayTest.step(PREPARED, allow("Seed Suture"), List.of())).size(), 1);
    }

    @Test
    public void leavingUnprepares() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Island", 1, 1) + "," + lands("Forest", 5, 2)
                + "],\"hand\":[{\"id\":9,\"name\":\"Vigorbloom Vanguard\"},{\"id\":10,\"name\":\"Unsummon\"}]}}";
        JsonObject bounced = run(board, allow("Vigorbloom Vanguard", "Unsummon"), "Vigorbloom Vanguard", "Unsummon").state();
        assertTrue(ExportTest.has(bounced, "expert", "hand", "Vigorbloom Vanguard"), bounced.toString());
        assertNoCopyOrEffect(bounced, "expert");
        JsonObject again = run(board, allow("Vigorbloom Vanguard", "Vigorbloom Vanguard", "Unsummon"), "Vigorbloom Vanguard", "Unsummon",
                "Vigorbloom Vanguard").state();
        assertTrue(prepared(again, "expert", "Vigorbloom Vanguard"), again.toString());
        assertNoCopyOrEffect(again, "expert");
    }

    /** GameState puts a battlefield card in play through its enter-the-battlefield replacements, which would prepare it. */
    @Test
    public void anUnpreparedCreatureLoadsUnprepared() {
        String unprepared = PREPARED.replace(",\"prepared\":true", "");
        JsonObject view = View.of(Games.load(PositionTest.pos(unprepared), 1));
        assertFalse(prepared(view, "expert", "Vigorbloom Vanguard"), view.toString());
        assertNoCopyOrEffect(view, "expert");
        assertNotEquals(PositionTest.fp(unprepared), PositionTest.fp(PREPARED));
    }

    @Test
    public void twoReloadsAreIdentical() {
        String a = allow("Vigorbloom Vanguard");
        JsonObject first = exportOf(VANGUARD, a, run(VANGUARD, a, "Vigorbloom Vanguard"));
        String fp = PositionTest.fp(first.toString());
        JsonObject second = ExportTest.exported(first.toString(), ExportTest.NONE, List.of());
        assertEquals(PositionTest.fp(second.toString()), fp);
        assertTrue(ExportTest.card(second, "expert", "battlefield", "Vigorbloom Vanguard").get("prepared").getAsBoolean());
    }

    @Test
    public void prepareLambdaShapeIsPinned() {
        Games.Loaded l = Games.load(PositionTest.pos(PREPARED), 1);
        Card c = l.expert().getCardsIn(ZoneType.Battlefield).stream().filter(x -> x.getName().equals("Vigorbloom Vanguard")).findFirst().orElseThrow();
        List<GameCommand> commands = new ArrayList<>(c.getLeavesPlayCommands());
        // One is the spent command of the load's own enters-prepared, the other the re-prepare's; both are Forge's lambda.
        assertEquals(commands.size(), 2);
        Card other = l.expert().getCardsIn(ZoneType.Battlefield).get(0);
        for (GameCommand gc : commands) {
            assertTrue(Export.isPrepareCommand(gc, c), gc.getClass().getName());
            assertFalse(Export.isPrepareCommand(gc, other));
        }
        GameCommand foreign = () -> { };
        assertFalse(Export.isPrepareCommand(foreign, c));
    }

    @Test
    public void otherLeavesPlayCommandStillRefused() {
        Games.Loaded l = Games.load(PositionTest.pos(PREPARED), 1);
        Card c = l.expert().getCardsIn(ZoneType.Battlefield).stream().filter(x -> x.getName().equals("Vigorbloom Vanguard")).findFirst().orElseThrow();
        c.addLeavesPlayCommand(() -> { });
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:leaves_play");
    }

    @Test
    public void otherCommandZoneEffectStillRefused() {
        Games.Loaded l = Games.load(PositionTest.pos(PREPARED), 1);
        Card emblem = new Card(l.game().nextCardId(), l.game());
        emblem.setName("Test Emblem");
        emblem.setOwner(l.expert());
        emblem.setEmblem(true);
        l.expert().getZone(ZoneType.Command).add(emblem);
        Main.Failure f = org.testng.Assert.expectThrows(Main.Failure.class, () -> Export.checkSaved(l));
        assertEquals(f.code, "export_unsupported:command_zone");
        assertEquals(f.getMessage(), "Test Emblem");
    }

    @Test
    public void preparedOnAHiddenCardIsABadRequest() {
        String hidden = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"hidden\":true,\"prepared\":true}]}}";
        org.testng.Assert.expectThrows(BadRequest.class, () -> PositionTest.pos(hidden));
        String inHand = "{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Vigorbloom Vanguard\",\"prepared\":true}]}}";
        org.testng.Assert.expectThrows(BadRequest.class, () -> PositionTest.pos(inHand));
    }

    @Test
    public void prowessTriggersOnTheCopy() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Mountain", 2, 1) + "],\"hand\":[{\"id\":9,\"name\":\"Pompous Battlemage\"}]}}";
        String a = allow("Pompous Battlemage", "Improvised Act");
        Run r = run(board, a, "Pompous Battlemage", "Improvised Act");
        List<String> fired = ReplayTest.fired(r.replies()).stream().filter(x -> !x.equals("[]")).toList();
        assertEquals(fired, List.of("[{\"player\":\"expert\",\"card\":\"Pompous Battlemage\"}]"), fired.toString());
        assertNoCopyOrEffect(r.state(), "expert");
        assertFalse(prepared(r.state(), "expert", "Pompous Battlemage"));
    }

    @Test
    public void viciousVerseGivesHaste() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Mountain", 5, 1) + "],\"hand\":[{\"id\":9,\"name\":\"Whiplash Wordsmith\"}]}}";
        Function<JsonObject, Integer> attack = r -> r.get("kind").getAsString().equals("attackers") ? ReplayTest.options(r).size() - 1 : null;
        Run with = run(board, allow("Whiplash Wordsmith", "Vicious Verse"), attack, "Whiplash Wordsmith", "Vicious Verse");
        assertTrue(with.replies().stream().anyMatch(x -> x.get("kind").getAsString().equals("attackers")), "no attack decision");
        assertEquals(with.state().getAsJsonObject("opponent").get("life").getAsInt(), 19 - 3, with.state().toString());
        Run without = run(board, allow("Whiplash Wordsmith"), attack, "Whiplash Wordsmith");
        assertFalse(without.replies().stream().anyMatch(x -> x.get("kind").getAsString().equals("attackers")), "attacked without haste");
    }

    @Test
    public void infiniteCourseworkUnprepares() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Island", 3, 1) + "],\"hand\":[{\"id\":9,\"name\":\"Infinite Coursework\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":10,\"name\":\"Vigorbloom Vanguard\",\"prepared\":true}]}}";
        String a = allow("Infinite Coursework");
        Run r = run(board, a, "Infinite Coursework");
        JsonObject s = r.state();
        JsonObject vanguard = PositionTest.named(zone(s, "opponent", "battlefield"), "Vigorbloom Vanguard");
        assertTrue(vanguard.get("tapped").getAsBoolean(), s.toString());
        assertFalse(prepared(s, "opponent", "Vigorbloom Vanguard"), s.toString());
        assertNoCopyOrEffect(s, "opponent");
        assertNoCopyOrEffect(s, "expert");
        JsonObject pos = exportOf(board, a, r);
        assertFalse(ExportTest.card(pos, "opponent", "battlefield", "Vigorbloom Vanguard").has("prepared"), pos.toString());
        assertFalse(prepared(ReplayTest.step(pos.toString(), a, List.of()).getAsJsonObject("state"), "opponent", "Vigorbloom Vanguard"));
    }

    static final String ARENA = "{\"id\":7,\"name\":\"Hexhaven Dueling Arena\"}";

    @Test
    public void arenaPreparesByActivation() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Forest", 5, 1) + "," + ARENA
                + ",{\"id\":9,\"name\":\"Vigorbloom Vanguard\"}]}}";
        String a = allow("Hexhaven Dueling Arena");
        Run r = run(board, a, "{4}, {T}: Target creature becomes prepared");
        assertTrue(prepared(r.state(), "expert", "Vigorbloom Vanguard"), r.state().toString());
        assertNoCopyOrEffect(r.state(), "expert");
        JsonObject pos = exportOf(board, a, r);
        assertTrue(ExportTest.card(pos, "expert", "battlefield", "Vigorbloom Vanguard").get("prepared").getAsBoolean(), pos.toString());
        assertEquals(casts(ReplayTest.step(pos.toString(), allow("Seed Suture"), List.of())).size(), 1);
    }

    @Test
    public void arenaAfterCombatPreparesAnAttacker() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Forest", 2, 1) + "," + ARENA
                + ",{\"id\":8,\"name\":\"Vigorbloom Vanguard\"},{\"id\":9,\"name\":\"Vigorbloom Vanguard\"}]}}";
        String a = allow("Hexhaven Dueling Arena");
        // Forge offers it in main 1 too, but no creature has attacked, so the play has no target and is rolled back.
        JsonObject root = ReplayTest.step(board, a, List.of());
        assertEquals(ReplayTest.step(board, a, List.of(ReplayTest.index(root, "activate"))).get("kind").getAsString(), "rolled_back");
        Function<JsonObject, Integer> special = r -> {
            if (ReplayTest.isExpertPriority(r) && r.getAsJsonObject("state").get("phase").getAsString().equals("MAIN1")) return ReplayTest.index(r, "pass");
            if (r.get("kind").getAsString().equals("attackers")) {
                List<JsonObject> o = ReplayTest.options(r);
                for (int i = 0; i < o.size(); i++) if (o.get(i).getAsJsonArray("attackers").size() == 1) return i;
            }
            return null;
        };
        Run r = run(board, a, special, "attacked this turn");
        JsonObject s = r.state();
        List<JsonObject> vanguards = new ArrayList<>();
        for (JsonElement e : zone(s, "expert", "battlefield")) if (e.getAsJsonObject().get("name").getAsString().equals("Vigorbloom Vanguard")) vanguards.add(e.getAsJsonObject());
        assertEquals(vanguards.stream().filter(v -> v.has("prepared")).count(), 1L, s.toString());
        assertTrue(vanguards.stream().filter(v -> v.has("prepared")).allMatch(v -> v.get("tapped").getAsBoolean()), s.toString());
    }

    @Test
    public void codieCopiesThePreparedSpell() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands("Forest", 3, 1)
                + ",{\"id\":8,\"name\":\"Codie, Ravenous Codex\"},{\"id\":9,\"name\":\"Vigorbloom Vanguard\",\"prepared\":true}]}}";
        String a = allow("Seed Suture");
        JsonObject root = ReplayTest.step(board, a, List.of());
        assertEquals(casts(root).size(), 1, root.toString());
        assertEquals(casts(root).get(0).get("card").getAsInt(), id(root.getAsJsonObject("state"), "expert", "battlefield", "Vigorbloom Vanguard"));
        Run r = run(board, a, "Seed Suture");
        assertEquals(r.end().toString(), "{\"id\":1,\"ok\":true,\"kind\":\"rejected\",\"reason\":\"copy\"}");
    }
}
