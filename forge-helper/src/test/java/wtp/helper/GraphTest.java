// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;
import static wtp.helper.PositionTest.pos;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.testng.annotations.Test;

public class GraphTest extends ForgeTest {
    static final String SHOCK_COMBAT = String.format(CombatTest.GIANT_AND_SHOCK, "");

    static JsonObject build(String json, int maxNodes) {
        return GraphBuilder.build(pos(json), 1, maxNodes, Map.of());
    }

    static List<JsonObject> nodes(JsonObject g) {
        List<JsonObject> out = new ArrayList<>();
        g.getAsJsonArray("nodes").forEach(n -> out.add(n.getAsJsonObject()));
        return out;
    }

    static List<Integer> children(JsonObject node) {
        List<Integer> out = new ArrayList<>();
        node.getAsJsonArray("options").forEach(o -> out.add(o.getAsJsonObject().get("child").getAsInt()));
        return out;
    }

    static JsonObject option(JsonObject node, String action) {
        for (JsonElement o : node.getAsJsonArray("options")) {
            if (o.getAsJsonObject().getAsJsonObject("label").get("action").getAsString().equals(action)) {
                return o.getAsJsonObject();
            }
        }
        throw new AssertionError("no " + action + " at node " + node.get("id"));
    }

    @Test
    public void castInEitherMainPhaseMergesTheEnd() {
        JsonObject g = build(RunnerTest.BEARS, 5000);
        assertEquals(g.get("status").getAsString(), "complete");
        assertTrue(g.get("reason").isJsonNull());
        List<JsonObject> n = nodes(g);
        assertEquals(n.size(), 4);
        JsonObject root = n.get(g.get("root").getAsInt());
        assertEquals(root.get("kind").getAsString(), "priority");
        assertEquals(root.get("phase").getAsString(), "MAIN1");
        JsonObject main2 = n.get(option(root, "pass").get("child").getAsInt());
        assertEquals(main2.get("kind").getAsString(), "priority");
        assertEquals(main2.get("phase").getAsString(), "MAIN2");
        assertEquals(main2.get("path").toString(), "[1]");
        int castEnd = option(root, "cast").get("child").getAsInt();
        assertEquals(option(main2, "cast").get("child").getAsInt(), castEnd);
        int passEnd = option(main2, "pass").get("child").getAsInt();
        assertTrue(castEnd != passEnd);
        for (int e : List.of(castEnd, passEnd)) {
            assertEquals(n.get(e).get("kind").getAsString(), "end");
            assertEquals(n.get(e).getAsJsonArray("options").size(), 0);
        }
        for (int i = 0; i < n.size(); i++) assertEquals(n.get(i).get("id").getAsInt(), i);
    }

    @Test
    public void rootOptionsCountsDistinctOptions() {
        JsonObject g = build(RunnerTest.BEARS, 5000);
        assertEquals(g.get("root_options").getAsInt(), 2);
        assertEquals(g.get("seed").getAsLong(), 1);
    }

    @Test
    public void capGivesTooLarge() {
        JsonObject g = build(RunnerTest.BEARS, 2);
        assertEquals(g.get("status").getAsString(), "too_large");
        assertEquals(nodes(g).size(), 2);
        for (JsonObject node : nodes(g)) for (int c : children(node)) assertTrue(c < 2, "dangling child " + c);
    }

    @Test
    public void unsupportedStopsTheBuild() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Cavern of Souls\"},"
                + "{\"id\":2,\"name\":\"Forest\"}]}}", 5000);
        assertEquals(g.get("status").getAsString(), "unsupported");
        assertEquals(g.get("reason").getAsString(), "chooseSomeType");
        assertTrue(nodes(g).size() >= 1, "the root built before the rejection is kept");
    }

    @Test
    public void sameInputSameBytes() {
        assertEquals(build(SHOCK_COMBAT, 5000).toString(), build(SHOCK_COMBAT, 5000).toString());
    }

    /** A dangling attachment makes Forge's state loader throw before any run starts. */
    @Test
    public void forgeExceptionIsAnErrorReply() {
        String bad = "{\"turn\":3,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Pacifism\",\"attached_to\":99}]},"
                + "\"opponent\":{\"life\":20}}";
        List<JsonObject> out = ServeTest.serve("{\"id\":1,\"cmd\":\"graph\",\"seed\":1,\"position\":" + bad + "}",
                "{\"id\":2,\"cmd\":\"ping\"}");
        assertEquals(out.get(0).get("ok").getAsBoolean(), false);
        assertEquals(out.get(0).get("error").getAsString(), "forge_exception");
        assertTrue(out.get(1).get("ok").getAsBoolean());
    }

    @Test
    public void graphCommandRepliesWithTheGraph() {
        String bears = "{\"turn\":3,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
                + "{\"id\":2,\"name\":\"Forest\"}],\"hand\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]},\"opponent\":{\"life\":20}}";
        List<JsonObject> out = ServeTest.serve("{\"id\":1,\"cmd\":\"graph\",\"seed\":1,\"position\":" + bears + "}",
                "{\"id\":2,\"cmd\":\"graph\",\"seed\":1,\"max_nodes\":0,\"position\":" + bears + "}");
        assertTrue(out.get(0).get("ok").getAsBoolean(), out.get(0).toString());
        assertEquals(out.get(0).getAsJsonArray("nodes").size(), 4);
        assertEquals(out.get(1).get("error").getAsString(), "bad_request");
    }

    /** Shock before, during or after a Hill Giant attack into Bears and Elves: priority after blocks, targets, merges. */
    @Test
    public void everyPathEndsAtAnEndNode() {
        JsonObject g = build(SHOCK_COMBAT, 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        List<JsonObject> n = nodes(g);
        Set<String> kinds = new HashSet<>();
        n.forEach(node -> kinds.add(node.get("kind").getAsString()));
        assertTrue(kinds.contains("attackers"), kinds.toString());
        for (JsonObject node : n) {
            for (int c : children(node)) assertTrue(c >= 0 && c < n.size(), "dangling child " + c);
            if (!node.get("kind").getAsString().equals("end")) assertTrue(children(node).size() >= 2, node.toString());
        }
        // Walk back from the end nodes: every node must be able to reach one.
        Set<Integer> reachesEnd = new HashSet<>();
        for (boolean grew = true; grew; ) {
            grew = false;
            for (JsonObject node : n) {
                int id = node.get("id").getAsInt();
                boolean ok = node.get("kind").getAsString().equals("end")
                        || children(node).stream().anyMatch(reachesEnd::contains);
                if (ok) grew |= reachesEnd.add(id);
            }
        }
        assertEquals(reachesEnd.size(), n.size());
    }
}
