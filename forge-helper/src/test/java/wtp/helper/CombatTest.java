// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertTrue;
import static wtp.helper.PositionTest.named;
import static wtp.helper.PositionTest.pos;
import static wtp.helper.PositionTest.zone;
import static wtp.helper.RunnerTest.atChoice;
import static wtp.helper.RunnerTest.atEnd;
import static wtp.helper.RunnerTest.id;
import static wtp.helper.RunnerTest.labels;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.testng.annotations.Test;

public class CombatTest extends ForgeTest {
    static final String TWO_ATTACKERS = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"},"
            + "{\"id\":2,\"name\":\"Hill Giant\"}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";

    /** Giant attacks; Shock in hand keeps the expert's priority after blocks a node, where the view shows combat. */
    static final String GIANT_AND_SHOCK = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},"
            + "{\"id\":2,\"name\":\"Hill Giant\"}],\"hand\":[{\"id\":3,\"name\":\"Shock\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Grizzly Bears\"%s},{\"id\":5,\"name\":\"Llanowar Elves\"}]}}";

    static final String WURM = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Craw Wurm\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"},{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";

    static Map<Integer, String> names(JsonObject view) {
        Map<Integer, String> out = new HashMap<>();
        for (String who : List.of("expert", "opponent")) {
            for (String z : List.of("hand", "battlefield", "graveyard", "exile", "library")) {
                for (JsonElement c : zone(view, who, z)) {
                    JsonObject o = c.getAsJsonObject();
                    if (o.has("name")) out.put(o.get("id").getAsInt(), o.get("name").getAsString());
                }
            }
        }
        return out;
    }

    /** An option as a test names it: "pass", "cast Shock", "attack Grizzly Bears,Hill Giant", else the raw label. */
    static String text(JsonObject view, JsonObject label) {
        Map<Integer, String> n = names(view);
        if (label.has("action")) {
            String a = label.get("action").getAsString();
            return label.has("card") ? a + " " + n.get(label.get("card").getAsInt()) : a;
        }
        if (label.has("attackers")) {
            List<String> s = new ArrayList<>();
            label.getAsJsonArray("attackers").forEach(e -> s.add(n.get(e.getAsInt())));
            s.sort(null);
            return "attack " + String.join(",", s);
        }
        return label.toString();
    }

    /** The path that takes, at each successive choice, the option the test names. */
    static List<Integer> walk(String json, String... wants) {
        List<Integer> path = new ArrayList<>();
        for (String want : wants) {
            TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(json), 1, path));
            List<String> seen = new ArrayList<>();
            for (Choice.Option o : c.choice().options()) seen.add(text(c.view(), o.label()));
            assertTrue(seen.contains(want), "no '" + want + "' among " + seen);
            path.add(seen.indexOf(want));
        }
        return path;
    }

    static TurnRunner.AtChoice atBlocks(String json, List<Integer> path) {
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(json), 1, path, Map.of(), true));
        assertEquals(c.choice().kind(), "blocks");
        return c;
    }

    static Map<String, JsonObject> override(String fingerprint, int attacker, int... blockers) {
        JsonArray bs = new JsonArray();
        for (int b : blockers) bs.add(b);
        JsonObject blocks = new JsonObject();
        blocks.add(String.valueOf(attacker), bs);
        JsonObject o = new JsonObject();
        o.add("blocks", blocks);
        return Map.of(fingerprint, o);
    }

    @Test
    public void attackSubsetsAreEnumerated() {
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(TWO_ATTACKERS), 1, List.of()));
        assertEquals(c.choice().kind(), "attackers");
        int bears = id(c.view(), "expert", "battlefield", "Grizzly Bears");
        int giant = id(c.view(), "expert", "battlefield", "Hill Giant");
        assertEquals(labels(c.choice()), Set.of("{\"attackers\":[]}", "{\"attackers\":[" + bears + "]}",
                "{\"attackers\":[" + giant + "]}", "{\"attackers\":[" + bears + "," + giant + "]}"));
    }

    @Test
    public void identicalAttackersDedupe() {
        String two = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(two), 1, List.of()));
        Set<String> seen = new HashSet<>();
        c.choice().options().forEach(o -> seen.add(text(c.view(), o.label())));
        assertEquals(seen, Set.of("attack ", "attack Grizzly Bears", "attack Grizzly Bears,Grizzly Bears"));
        assertEquals(c.choice().options().size(), 3);
    }

    @Test
    public void sickAndPacifiedCreaturesCantAttack() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\",\"sick\":true},"
                + "{\"id\":2,\"name\":\"Hill Giant\"},{\"id\":3,\"name\":\"Pacifism\",\"attached_to\":2},"
                + "{\"id\":4,\"name\":\"Craw Wurm\"}]}}";
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(board), 1, List.of()));
        int wurm = id(c.view(), "expert", "battlefield", "Craw Wurm");
        assertEquals(labels(c.choice()), Set.of("{\"attackers\":[]}", "{\"attackers\":[" + wurm + "]}"));
    }

    @Test
    public void blocksDependOnlyOnPosition() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Forest\"},{\"id\":4,\"name\":\"Forest\"},{\"id\":5,\"name\":\"Hill Giant\"}],"
                + "\"hand\":[{\"id\":6,\"name\":\"Grizzly Bears\"},{\"id\":7,\"name\":\"Llanowar Elves\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"}]}}";
        List<Integer> a = walk(board, "cast Grizzly Bears", "cast Llanowar Elves", "attack Hill Giant");
        List<Integer> b = walk(board, "cast Llanowar Elves", "cast Grizzly Bears", "attack Hill Giant");
        assertFalse(a.equals(b), "the two orders must be different paths");
        assertEquals(View.fingerprint(atBlocks(board, a).view()), View.fingerprint(atBlocks(board, b).view()));
        JsonObject endA = atEnd(TurnRunner.run(pos(board), 1, a));
        JsonObject endB = atEnd(TurnRunner.run(pos(board), 1, b));
        assertEquals(View.fingerprint(endA), View.fingerprint(endB));
    }

    @Test
    public void blockOverrideReplacesTheAi() {
        String board = String.format(GIANT_AND_SHOCK, "");
        List<Integer> path = walk(board, "pass", "attack Hill Giant", "pass");
        TurnRunner.AtChoice at = atBlocks(board, path);
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        Map<String, JsonObject> o = override(View.fingerprint(at.view()), giant, bears);
        TurnRunner.AtChoice after = atChoice(TurnRunner.run(pos(board), 1, path, o));
        assertEquals(after.view().get("phase").getAsString(), "COMBAT_DECLARE_BLOCKERS");
        assertEquals(after.view().getAsJsonArray("combat").toString(),
                "[{\"attacker\":" + giant + ",\"blockers\":[" + bears + "]}]");
    }

    @Test
    public void illegalOverrideRejects() {
        String board = String.format(GIANT_AND_SHOCK, ",\"tapped\":true");
        List<Integer> path = walk(board, "pass", "attack Hill Giant", "pass");
        TurnRunner.AtChoice at = atBlocks(board, path);
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        Map<String, JsonObject> o = override(View.fingerprint(at.view()), giant, bears);
        assertEquals(TurnRunner.run(pos(board), 1, path, o), new TurnRunner.Rejected("bad_block_override"));
    }

    static JsonObject request(String json, List<Integer> path) {
        JsonObject p = JsonParser.parseString(json).getAsJsonObject();
        for (String who : List.of("expert", "opponent")) p.getAsJsonObject(who).addProperty("life", 20);
        JsonObject r = new JsonObject();
        r.addProperty("id", 1);
        r.addProperty("cmd", "blocks");
        r.add("position", p);
        r.addProperty("seed", 1);
        JsonArray a = new JsonArray();
        path.forEach(a::add);
        r.add("path", a);
        return r;
    }

    @Test
    public void blocksCommandListsAssignments() {
        List<Integer> path = walk(TWO_ATTACKERS, "attack Grizzly Bears,Hill Giant");
        TurnRunner.AtChoice at = atBlocks(TWO_ATTACKERS, path);
        int bears = id(at.view(), "expert", "battlefield", "Grizzly Bears");
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int blocker = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        JsonObject r = ServeTest.serve(request(TWO_ATTACKERS, path).toString()).get(0);
        assertTrue(r.get("ok").getAsBoolean(), r.toString());
        assertEquals(r.get("fingerprint").getAsString(), View.fingerprint(at.view()));
        Set<String> got = new HashSet<>();
        r.getAsJsonArray("assignments").forEach(e -> got.add(e.toString()));
        assertEquals(got, Set.of("{\"blocks\":{}}", "{\"blocks\":{\"" + bears + "\":[" + blocker + "]}}",
                "{\"blocks\":{\"" + giant + "\":[" + blocker + "]}}"));
    }

    @Test
    public void blocksCommandNeedsAPathThatEndsAtBlocks() {
        JsonObject r = ServeTest.serve(request(TWO_ATTACKERS, List.of()).toString()).get(0);
        assertFalse(r.get("ok").getAsBoolean());
        assertEquals(r.get("error").getAsString(), "not_at_blocks");
    }

    @Test
    public void doubleBlockAsksForDamageSplit() {
        List<Integer> path = walk(WURM, "attack Craw Wurm");
        TurnRunner.AtChoice at = atBlocks(WURM, path);
        int wurm = id(at.view(), "expert", "battlefield", "Craw Wurm");
        List<Integer> bears = new ArrayList<>();
        zone(at.view(), "opponent", "battlefield").forEach(e -> bears.add(e.getAsJsonObject().get("id").getAsInt()));
        Map<String, JsonObject> o = override(View.fingerprint(at.view()), wurm, bears.get(0), bears.get(1));
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(WURM), 1, path, o));
        assertEquals(c.choice().kind(), "damage");
        // Under Forge 2.0.15's default (current) rules there is no damage assignment order: any split of the 6.
        // The two Bears are identical, so 2+4 and 4+2 are one option.
        Set<List<Integer>> splits = new HashSet<>();
        int split33 = -1;
        for (int i = 0; i < c.choice().options().size(); i++) {
            JsonObject assign = c.choice().options().get(i).label().getAsJsonObject("assign");
            assertEquals(assign.keySet(), Set.of(String.valueOf(bears.get(0)), String.valueOf(bears.get(1))));
            List<Integer> amounts = new ArrayList<>();
            assign.entrySet().forEach(e -> amounts.add(e.getValue().getAsInt()));
            amounts.sort(null);
            splits.add(amounts);
            if (amounts.equals(List.of(3, 3))) split33 = i;
        }
        assertEquals(splits, Set.of(List.of(0, 6), List.of(1, 5), List.of(2, 4), List.of(3, 3)));
        assertEquals(c.choice().options().size(), 4);
        List<Integer> both = new ArrayList<>(path);
        both.add(split33);
        JsonObject end = atEnd(TurnRunner.run(pos(WURM), 1, both, o));
        assertEquals(zone(end, "opponent", "graveyard").size(), 2);
        named(zone(end, "expert", "graveyard"), "Craw Wurm"); // 4 damage from the two Bears
    }

    @Test
    public void trampleReachesThePlayerOnlyPastLethal() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Colossal Dreadmaw\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        List<Integer> path = walk(board, "attack Colossal Dreadmaw");
        TurnRunner.AtChoice at = atBlocks(board, path);
        int maw = id(at.view(), "expert", "battlefield", "Colossal Dreadmaw");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        Map<String, JsonObject> o = override(View.fingerprint(at.view()), maw, bears);
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(board), 1, path, o));
        assertEquals(c.choice().kind(), "damage");
        Set<String> want = new HashSet<>();
        for (int n = 2; n <= 6; n++) want.add("{\"assign\":{\"" + bears + "\":" + n + ",\"opponent\":" + (6 - n) + "}}");
        assertEquals(labels(c.choice()), want);
    }
}
