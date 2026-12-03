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

    /** A search's "cancel?" re-asks the same search on no, an endless chain that hit too_large on every cycler's turn. */
    @Test
    public void landcyclingGraphCompletes() {
        JsonObject g = build(RunnerTest.LANDCYCLING, 100);
        assertEquals(g.get("status").getAsString(), "complete", nodes(g).size() + " nodes");
        for (JsonObject n : nodes(g)) assertTrue(!n.get("kind").getAsString().equals("confirm"), n.toString());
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
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":8,\"name\":\"Root Maze\"},{\"id\":9,\"name\":\"Root Maze\"}],\"hand\":[{\"id\":1,\"name\":\"Forest\"},"
                + "{\"id\":2,\"name\":\"Forest\"}]}}", 5000);
        assertEquals(g.get("status").getAsString(), "unsupported");
        assertEquals(g.get("reason").getAsString(), "chooseSingleReplacementEffect");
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
        assertNoBackEdges(g);
    }

    static final Set<String> SETTLED = Set.of("priority", "attackers", "end");

    /**
     * Every child is built after its parent, or is a settled node reached again by another path; never one of the
     * parent's own ancestors, which would make a line loop back on itself.
     */
    static void assertNoBackEdges(JsonObject g) {
        List<JsonObject> n = nodes(g);
        for (JsonObject node : n) {
            int id = node.get("id").getAsInt();
            for (int c : children(node)) {
                if (c > id) continue;
                assertTrue(SETTLED.contains(n.get(c).get("kind").getAsString()), "node " + id + " -> unsettled " + c);
                assertTrue(!reaches(n, c, id), "node " + id + " -> its ancestor " + c);
            }
        }
    }

    static boolean reaches(List<JsonObject> n, int from, int to) {
        Set<Integer> seen = new HashSet<>();
        List<Integer> todo = new ArrayList<>(List.of(from));
        while (!todo.isEmpty()) {
            int x = todo.remove(todo.size() - 1);
            if (x == to) return true;
            if (seen.add(x)) todo.addAll(children(n.get(x)));
        }
        return false;
    }

    static JsonObject n(JsonObject g, String kind) {
        for (JsonObject node : nodes(g)) if (node.get("kind").getAsString().equals(kind)) return node;
        throw new AssertionError("no " + kind + " node");
    }

    /** Parents of each node, by the options that lead to it. */
    static Map<Integer, Set<Integer>> parents(JsonObject g) {
        Map<Integer, Set<Integer>> out = new java.util.HashMap<>();
        for (JsonObject node : nodes(g)) {
            for (int c : children(node)) out.computeIfAbsent(c, k -> new HashSet<>()).add(node.get("id").getAsInt());
        }
        return out;
    }

    static final String JUMP = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"},"
            + "{\"id\":2,\"name\":\"Grizzly Bears\"},{\"id\":3,\"name\":\"Hill Giant\"}],"
            + "\"hand\":[{\"id\":4,\"name\":\"Jump\"},{\"id\":5,\"name\":\"Island\"}]}}";

    /** Critical review finding: without keywords in the view, a flying Bears and a flying Giant were one position. */
    @Test
    public void jumpOnBearsOrGiantAreDistinctNodes() {
        JsonObject g = build(JUMP, 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        List<JsonObject> n = nodes(g);
        JsonObject targets = n.get(option(n.get(0), "cast").get("child").getAsInt());
        assertEquals(targets.get("kind").getAsString(), "targets");
        List<Integer> after = children(targets);
        assertEquals(after.size(), 2);
        assertTrue(!after.get(0).equals(after.get(1)), "both targets lead to node " + after.get(0));
        for (int c : after) {
            assertEquals(n.get(c).get("kind").getAsString(), "priority");
            assertEquals(n.get(c).get("phase").getAsString(), "MAIN1");
        }
        assertNoBackEdges(g);
    }

    static String burst(int mountains) {
        StringBuilder bf = new StringBuilder();
        for (int i = 1; i <= mountains; i++) bf.append(i > 1 ? "," : "").append("{\"id\":").append(i).append(",\"name\":\"Mountain\"}");
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + bf + "],\"hand\":[{\"id\":9,\"name\":\"Burst Lightning\"}]}}";
    }

    /**
     * Kicked and unkicked Burst Lightning reach targets nodes with one view (the kick is inside the half-built
     * spell); they must stay two nodes, each with its own single parent.
     */
    @Test
    public void nonSettledNodesNeverMerge() {
        JsonObject g = build(burst(5), 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        Map<String, Integer> sameView = new java.util.HashMap<>();
        Map<Integer, Set<Integer>> parents = parents(g);
        for (JsonObject node : nodes(g)) {
            String kind = node.get("kind").getAsString();
            if (SETTLED.contains(kind)) continue;
            sameView.merge(kind + ":" + node.get("fingerprint").getAsString(), 1, Integer::sum);
            int incoming = 0;
            for (JsonObject p : nodes(g)) for (int c : children(p)) if (c == node.get("id").getAsInt()) incoming++;
            assertEquals(incoming, 1, "node " + node.get("id"));
            assertEquals(parents.get(node.get("id").getAsInt()).size(), 1);
        }
        assertTrue(sameView.values().stream().anyMatch(k -> k >= 2), "no two unsettled nodes share a view: " + sameView);
        assertNoBackEdges(g);
    }

    /** Review finding: a kicked cast Forge rolls back for want of mana looped back to the root as a phantom option. */
    @Test
    public void unaffordableKickerIsNotOffered() {
        JsonObject g = build(burst(1), 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        for (JsonObject node : nodes(g)) {
            for (JsonElement o : node.getAsJsonArray("options")) {
                assertTrue(!o.getAsJsonObject().get("label").toString().contains("icker"), "kicked option at " + node);
            }
        }
        // Forge still asks whether to kick; the unkicked option is all that is left, at its own index.
        JsonObject modes = n(g, "modes");
        assertEquals(modes.getAsJsonArray("options").size(), 1);
        assertEquals(modes.getAsJsonArray("options").get(0).getAsJsonObject().get("index").getAsInt(), 0);
        assertNoBackEdges(g);
    }

    /** Casting Bears then Elves or Elves then Bears reaches one attack declaration: one node, two parents. */
    @Test
    public void combatNodeMergesAcrossPaths() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Forest\"},{\"id\":4,\"name\":\"Forest\"},{\"id\":5,\"name\":\"Hill Giant\"}],"
                + "\"hand\":[{\"id\":6,\"name\":\"Grizzly Bears\"},{\"id\":7,\"name\":\"Llanowar Elves\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"}]}}";
        JsonObject g = build(board, 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        List<JsonObject> n = nodes(g);
        boolean merged = parents(g).entrySet().stream().anyMatch(e -> e.getValue().size() >= 2
                && n.get(e.getKey()).get("kind").getAsString().equals("attackers"));
        assertTrue(merged, "no attack declaration reached from two parents");
        assertNoBackEdges(g);
    }

    private static boolean hasTriggerOrder(JsonObject g, int options) {
        return nodes(g).stream().anyMatch(n -> n.get("kind").getAsString().equals("trigger_order")
                && n.getAsJsonArray("options").size() == options);
    }

    private static String landfallBoard(String first, String second) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"" + first + "\"},{\"id\":2,\"name\":\""
                + second + "\"}],\"hand\":[{\"id\":3,\"name\":\"Forest\"}]},\"opponent\":{}}";
    }

    /** A Forest makes both landfall triggers fire at once; which resolves first changes what they can do. */
    @Test
    public void twoDifferentTriggersGiveAnOrderChoice() {
        JsonObject g = build(landfallBoard("Steppe Lynx", "Plated Geopede"), 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        assertTrue(hasTriggerOrder(g, 2), "no two-option trigger_order node");
    }

    /** Only while the Lynxes are alike: after one attacks and taps, the same Forest in MAIN2 is a real order choice. */
    @Test
    public void twoIdenticalTriggersGiveNoOrderChoice() {
        JsonObject g = build(landfallBoard("Steppe Lynx", "Steppe Lynx"), 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        assertTrue(nodes(g).stream().noneMatch(n -> n.get("kind").getAsString().equals("trigger_order")
                && n.get("phase").getAsString().equals("MAIN1")));
    }

    @Test
    public void bearsGraphHasNoBackEdges() {
        assertNoBackEdges(build(RunnerTest.BEARS, 5000));
    }

    static Set<String> castFaces(JsonObject node) {
        Set<String> out = new HashSet<>();
        for (JsonElement o : node.getAsJsonArray("options")) {
            JsonObject label = o.getAsJsonObject().getAsJsonObject("label");
            if (label.get("action").getAsString().equals("cast")) out.add(label.get("face").getAsString());
        }
        return out;
    }

    /** 17Lands names a cast by the face cast, so the pipeline matches casts on this field (plan 3a). */
    @Test
    public void castLabelNamesTheAdventureFace() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
                + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}],"
                + "\"hand\":[{\"id\":4,\"name\":\"Lovestruck Beast\"},{\"id\":5,\"name\":\"Grizzly Bears\"}]}}", 5000);
        assertEquals(castFaces(nodes(g).get(0)), Set.of("Lovestruck Beast", "Heart's Desire", "Grizzly Bears"));
    }

    static TurnRunner.AtChoice root(String json) {
        return (TurnRunner.AtChoice) TurnRunner.run(pos(json), 1, List.of());
    }

    static List<String> names(JsonObject view, String who, String zone) {
        List<String> out = new ArrayList<>();
        PositionTest.zone(view, who, zone).forEach(c -> out.add(c.getAsJsonObject().get("name").getAsString()));
        return out;
    }

    @Test
    public void untapStartUntapsAndDraws() {
        TurnRunner.AtChoice r = root("{\"turn\":3,\"active\":\"expert\",\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"Forest\",\"tapped\":true},{\"id\":2,\"name\":\"Grizzly Bears\",\"sick\":true}],"
                + "\"library\":[{\"id\":3,\"name\":\"Mountain\"},{\"id\":4,\"name\":\"Island\"}]},\"opponent\":{\"library_count\":1}}");
        assertEquals(r.choice().kind(), "priority");
        assertEquals(r.view().get("phase").getAsString(), "MAIN1");
        assertEquals(r.view().get("turn").getAsInt(), 3);
        assertEquals(r.view().get("active").getAsString(), "expert");
        var bf = PositionTest.zone(r.view(), "expert", "battlefield");
        assertTrue(!PositionTest.named(bf, "Forest").get("tapped").getAsBoolean());
        assertTrue(!PositionTest.named(bf, "Grizzly Bears").get("sick").getAsBoolean());
        assertEquals(names(r.view(), "expert", "hand"), List.of("Mountain"));
        assertEquals(names(r.view(), "expert", "library"), List.of("Island"));
    }

    @Test
    public void firstTurnOnThePlaySkipsTheDraw() {
        TurnRunner.AtChoice r = root("{\"turn\":1,\"phase\":\"UNTAP\",\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Forest\"}],"
                + "\"library\":[{\"id\":2,\"name\":\"Mountain\"}]},\"opponent\":{\"library_count\":1}}");
        assertEquals(r.view().get("turn").getAsInt(), 1);
        assertEquals(r.view().get("phase").getAsString(), "MAIN1");
        assertEquals(names(r.view(), "expert", "hand"), List.of("Forest"));
    }

    @Test
    public void opponentActiveTurnEndsAtTheirCleanup() {
        JsonObject g = build("{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
                + "\"expert\":{\"library\":[{\"id\":1,\"name\":\"Island\"}]},\"opponent\":{\"library_count\":2}}", 5000);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        JsonObject end = n(g, "end").getAsJsonObject("state");
        assertEquals(end.get("active").getAsString(), "opponent");
        assertEquals(end.get("turn").getAsInt(), 4);
        assertEquals(end.get("phase").getAsString(), "CLEANUP");
    }

    /** Fall of the Impostor's chapter II puts a +1/+1 counter on up to one target creature. */
    @Test
    public void sagaChapterTriggerIsTheFirstDecision() {
        TurnRunner.AtChoice r = root("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"Fall of the Impostor\",\"counters\":{\"LORE\":1}},{\"id\":2,\"name\":\"Grizzly Bears\"}],"
                + "\"library\":[{\"id\":3,\"name\":\"Island\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Hill Giant\"}],\"library_count\":1}}");
        assertEquals(r.view().get("phase").getAsString(), "MAIN1");
        assertEquals(r.choice().kind(), "targets");
    }

    @Test
    public void sampledFlagFollowsTheCard() {
        TurnRunner.AtChoice r = root("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Forest\"}],"
                + "\"library\":[{\"id\":2,\"name\":\"Mountain\",\"sampled\":true},{\"id\":3,\"name\":\"Island\"}]},"
                + "\"opponent\":{\"library_count\":1}}");
        var hand = PositionTest.zone(r.view(), "expert", "hand");
        assertTrue(PositionTest.named(hand, "Mountain").get("sampled").getAsBoolean());
        int sampled = 0;
        for (String who : List.of("expert", "opponent")) {
            for (String z : List.of("hand", "battlefield", "graveyard", "exile", "library")) {
                for (JsonElement c : PositionTest.zone(r.view(), who, z)) if (c.getAsJsonObject().has("sampled")) sampled++;
            }
        }
        assertEquals(sampled, 1);
    }

    private static List<String> typeOptions(JsonObject g) {
        List<String> types = new ArrayList<>();
        for (JsonObject n : nodes(g)) {
            if (n.get("kind").getAsString().equals("type")) {
                n.getAsJsonArray("options").forEach(o -> types.add(o.getAsJsonObject().getAsJsonObject("label").get("type").getAsString()));
                break;
            }
        }
        return types;
    }

    /** Orcrist asks for a type once the equipped attacker connects: the board's types (Bear, Goblin, Warrior) plus one absent type. */
    @Test
    public void orcristTypeChoiceIsEnumerated() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"Grizzly Bears\"},{\"id\":2,\"name\":\"Orcrist, Goblin-cleaver\",\"attached_to\":1},"
                + "{\"id\":3,\"name\":\"Goblin Piker\"},{\"id\":4,\"name\":\"Goblin Piker\"}]},\"opponent\":{}}", 5000);
        assertEquals(g.get("status").getAsString(), "complete", g.toString());
        List<String> types = typeOptions(g);
        List<String> sorted = new ArrayList<>(types);
        sorted.sort(null);
        assertEquals(types, sorted);
        assertTrue(types.containsAll(List.of("Bear", "Goblin", "Warrior")), types.toString());
        assertEquals(types.size(), 4, types.toString());
    }

    /**
     * A sampled card is a real decklist card whose place alone is a guess, so its types count: Goblin Piker's
     * Goblin and Warrior are options. Orcrist's count-now choice still offers the one absent type.
     */
    @Test
    public void sampledTypesCount() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"Grizzly Bears\"},{\"id\":2,\"name\":\"Orcrist, Goblin-cleaver\",\"attached_to\":1}],"
                + "\"library\":[{\"id\":3,\"name\":\"Goblin Piker\",\"sampled\":true}]},\"opponent\":{\"library_count\":1}}", 5000);
        assertEquals(g.get("status").getAsString(), "complete", g.toString());
        assertEquals(typeOptions(g), List.of("Advisor", "Bear", "Goblin", "Warrior"));
    }

    static final String PARTY = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
            + "{\"id\":2,\"name\":\"Plains\"},{\"id\":3,\"name\":\"Plains\"},{\"id\":4,\"name\":\"Plains\"},"
            + "{\"id\":5,\"name\":\"Grizzly Bears\"}],\"hand\":[{\"id\":6,\"name\":\"An Unexpected Party\"}],"
            + "\"library\":[{\"id\":7,\"name\":\"Goblin Piker\",\"sampled\":true}]},\"opponent\":{\"library_count\":1}}";

    /**
     * Casts An Unexpected Party, whose type choice is stored on it and read by its anthem from then on. At the type
     * choice takes {@code type}, or stops there if it is null; elsewhere option 0.
     */
    static TurnRunner.Outcome party(String type) {
        List<Integer> path = new ArrayList<>();
        for (int step = 0; step < 50; step++) {
            TurnRunner.Outcome o = TurnRunner.run(pos(PARTY), 1, path);
            if (!(o instanceof TurnRunner.AtChoice c)) return o;
            boolean typed = c.choice().kind().equals("type");
            if (typed && type == null) return c;
            List<Choice.Option> opts = c.choice().options();
            int pick = 0;
            for (int i = 0; i < opts.size(); i++) {
                JsonObject l = opts.get(i).label();
                if (typed && l.get("type").getAsString().equals(type)) pick = i;
                if (l.has("face") && l.get("face").getAsString().equals("An Unexpected Party")) pick = i;
            }
            path.add(pick);
        }
        throw new AssertionError("no end");
    }

    /** A lasting choice sees the whole deck: the sampled Goblin Piker's types are options. */
    @Test
    public void lastingTypeChoiceSeesSampledCards() {
        List<String> types = new ArrayList<>();
        RunnerTest.atChoice(party(null)).choice().options().forEach(o -> types.add(o.label().get("type").getAsString()));
        assertEquals(types, List.of("Advisor", "Bear", "Goblin", "Warrior"));
    }

    /** The absent stand-in can't be a type the anthem keeps reading, so taking it rejects; a shown type plays on. */
    @Test
    public void lastingTypeChoiceRejectsTheStandIn() {
        TurnRunner.Outcome o = party("Advisor");
        assertTrue(o instanceof TurnRunner.Rejected r && r.reason().equals("chooseSomeType:absent"), o.toString());
        RunnerTest.atEnd(party("Goblin"));
    }

    private static final String BEARS_ORCRIST = "{\"id\":1,\"name\":\"Grizzly Bears\"},"
            + "{\"id\":2,\"name\":\"Orcrist, Goblin-cleaver\",\"attached_to\":1}";

    private static List<String> typesWith(String extraBattlefield) {
        return typeOptions(build("{\"turn\":3,\"expert\":{\"battlefield\":[" + BEARS_ORCRIST + extraBattlefield
                + "]},\"opponent\":{}}", 5000));
    }

    /** Rules text names types too, plural or not: "All Goblins are ... Zombies" shows Goblin and Zombie. */
    @Test
    public void typesNamedOnlyInRulesTextCount() {
        List<String> types = typesWith(",{\"id\":3,\"name\":\"Dralnu's Crusade\"}");
        assertEquals(types.toString(), "[Advisor, Bear, Goblin, Zombie]");
    }

    /** A changeling is every type, which acts like the unmentioned ones: it adds none and the one absent type stays. */
    @Test
    public void changelingAddsNoTypes() {
        List<String> types = typesWith(",{\"id\":3,\"name\":\"Changeling Outcast\"}");
        assertEquals(types, List.of("Advisor", "Bear", "Shapeshifter"));
    }

    /** The expert's Pridemate (summoning sick, so no attack decision) and a {W} "gain 5 life" sorcery. */
    static final String PRIDEMATE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
            + "{\"id\":2,\"name\":\"Ajani's Pridemate\",\"sick\":true}],\"hand\":[{\"id\":3,\"name\":\"Chaplain's Blessing\"}]}}";

    static final String PRIDEMATE_FIRED = "[{\"player\":\"expert\",\"card\":\"Ajani's Pridemate\"}]";

    /** The fired lists of the options along the line that takes {@code first} at the root, then passes. */
    static List<String> firedAlong(JsonObject g, String first) {
        List<JsonObject> n = nodes(g);
        List<String> out = new ArrayList<>();
        JsonObject node = n.get(g.get("root").getAsInt());
        for (String action = first; !node.get("kind").getAsString().equals("end"); action = "pass") {
            JsonObject o = option(node, action);
            out.add(o.get("fired").toString());
            node = n.get(o.get("child").getAsInt());
        }
        return out;
    }

    @Test
    public void firedTriggerIsOnTheEdgeThatCausedIt() {
        JsonObject g = build(PRIDEMATE, 5000);
        assertEquals(g.get("status").getAsString(), "complete", g.get("reason").toString());
        List<String> cast = firedAlong(g, "cast");
        assertEquals(cast.stream().filter(f -> f.equals(PRIDEMATE_FIRED)).count(), 1L, cast.toString());
        assertEquals(cast.stream().filter(f -> f.equals("[]")).count(), cast.size() - 1L, cast.toString());
        List<String> pass = firedAlong(g, "pass");
        assertTrue(pass.stream().allMatch(f -> f.equals("[]")), pass.toString());
        assertEquals(g.get("root_fired").toString(), "[]");
    }

    @Test
    public void rootFiredHoldsUpkeepTriggers() {
        JsonObject g = build("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Phyrexian Arena\"}],"
                + "\"library_count\":3}}", 5000);
        assertEquals(g.get("status").getAsString(), "complete", g.get("reason").toString());
        assertEquals(g.get("root_fired").toString(), "[{\"player\":\"expert\",\"card\":\"Phyrexian Arena\"}]");
    }

    static final String DOOM_BLADE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"},"
            + "{\"id\":2,\"name\":\"Swamp\"}],\"hand\":[{\"id\":3,\"name\":\"Doom Blade\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Grizzly Bears\"}%s]}}";

    static List<String> targetsOf(JsonObject g) {
        List<String> out = new ArrayList<>();
        for (JsonObject n : nodes(g)) {
            for (JsonElement o : n.getAsJsonArray("options")) {
                if (o.getAsJsonObject().has("targets")) out.add(o.getAsJsonObject().get("targets").toString());
            }
        }
        return out;
    }

    @Test
    public void aCastWithOneLegalTargetRecordsItOnItsEdge() {
        JsonObject g = build(String.format(DOOM_BLADE, ""), 5000);
        int bears = RunnerTest.id(nodes(g).get(0).getAsJsonObject("state"), "opponent", "battlefield", "Grizzly Bears");
        // Doom Blade is an instant, so every priority node offers the cast.
        assertEquals(new HashSet<>(targetsOf(g)), Set.of("[" + bears + "]"));
    }

    @Test
    public void aCastWhoseTargetsWereAskedRecordsNone() {
        String two = ",{\"id\":5,\"name\":\"Hill Giant\"}";
        assertEquals(targetsOf(build(String.format(DOOM_BLADE, two), 5000)), List.of());
    }
}
