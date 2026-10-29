// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertNotEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import org.testng.annotations.Test;

public class ReplayTest extends ForgeTest {
    static JsonObject step(String position, String allow, List<Integer> path) {
        return step(position, allow, path, null);
    }

    static JsonObject step(String position, String allow, List<Integer> path, String noMana) {
        JsonObject r = new JsonObject();
        r.addProperty("id", 1);
        r.addProperty("cmd", "step");
        JsonObject pos = JsonParser.parseString(position).getAsJsonObject();
        for (String who : List.of("expert", "opponent")) {
            if (!pos.has(who)) pos.add(who, new JsonObject());
            if (!pos.getAsJsonObject(who).has("life")) pos.getAsJsonObject(who).addProperty("life", 20);
        }
        r.add("position", pos);
        r.addProperty("seed", 1);
        JsonArray p = new JsonArray();
        path.forEach(p::add);
        r.add("path", p);
        if (allow != null) r.add("allow", JsonParser.parseString(allow));
        if (noMana != null) r.addProperty("no_mana", noMana);
        JsonObject reply = ServeTest.serve(r.toString()).get(0);
        assertTrue(reply.get("ok").getAsBoolean(), reply.toString());
        return reply;
    }

    static List<JsonObject> options(JsonObject reply) {
        List<JsonObject> out = new ArrayList<>();
        reply.getAsJsonArray("options").forEach(o -> out.add(o.getAsJsonObject()));
        return out;
    }

    static int index(JsonObject reply, String action) {
        List<JsonObject> o = options(reply);
        for (int i = 0; i < o.size(); i++) {
            if (o.get(i).has("action") && o.get(i).get("action").getAsString().equals(action)) return i;
        }
        throw new AssertionError("no " + action + " in " + reply.get("options"));
    }

    static boolean isExpertPriority(JsonObject r) {
        return r.get("kind").getAsString().equals("priority") && r.get("player").getAsString().equals("expert");
    }

    /** Steps to the end, taking {@code pick}'s option at each decision; returns every reply on the way, the end last. */
    static List<JsonObject> walk(String position, String allow, List<Integer> from, Function<JsonObject, Integer> pick) {
        return walk(position, allow, null, from, pick);
    }

    static List<JsonObject> walk(String position, String allow, String noMana, List<Integer> from, Function<JsonObject, Integer> pick) {
        List<JsonObject> out = new ArrayList<>();
        List<Integer> path = new ArrayList<>(from);
        for (int i = 0; i < 100; i++) {
            JsonObject r = step(position, allow, path, noMana);
            out.add(r);
            if (!r.has("options")) return out;
            path.add(pick.apply(r));
        }
        throw new AssertionError("no end after 100 steps");
    }

    static final String BEARS_AND_ELVES = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}],"
            + "\"hand\":[{\"id\":4,\"name\":\"Grizzly Bears\"},{\"id\":5,\"name\":\"Llanowar Elves\"}]}}";

    @Test
    public void allowListHidesUnlistedPlays() {
        JsonObject root = step(BEARS_AND_ELVES, "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[]}", List.of());
        assertEquals(root.get("kind").getAsString(), "priority");
        assertEquals(root.get("player").getAsString(), "expert");
        List<JsonObject> o = options(root);
        assertEquals(o.size(), 2, o.toString());
        assertEquals(o.get(0).get("face").getAsString(), "Grizzly Bears");
        assertEquals(o.get(1).toString(), "{\"action\":\"pass\"}");
    }

    @Test
    public void emptyAllowListsReachTheEnd() {
        // Without an allow-list, this is RunnerTest.BEARS's two-option root.
        JsonObject r = step(RunnerTest.BEARS, "{\"expert\":[],\"opponent\":[]}", List.of());
        assertEquals(r.get("kind").getAsString(), "end");
        assertEquals(r.getAsJsonObject("state").get("phase").getAsString(), "CLEANUP");
    }

    static final String OPPONENT_SHOCK = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
            + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Mountain\"}],\"hand\":[{\"id\":3,\"name\":\"Shock\"}],"
            + "\"library_count\":2}}";

    @Test
    public void opponentDecisionsAreEnumerated() {
        String allow = "{\"expert\":[],\"opponent\":[\"Shock\"]}";
        JsonObject r = step(OPPONENT_SHOCK, allow, List.of());
        assertEquals(r.get("kind").getAsString(), "priority");
        assertEquals(r.get("player").getAsString(), "opponent");
        int cast = index(r, "cast");
        assertEquals(options(r).get(cast).get("face").getAsString(), "Shock");
        JsonObject t = step(OPPONENT_SHOCK, allow, List.of(cast));
        assertEquals(t.get("kind").getAsString(), "targets");
        assertEquals(t.get("player").getAsString(), "opponent");
        int bears = RunnerTest.id(t.getAsJsonObject("state"), "expert", "battlefield", "Grizzly Bears");
        Set<String> labels = new HashSet<>();
        options(t).forEach(o -> labels.add(o.toString()));
        assertEquals(labels, Set.of("{\"targets\":[" + bears + "]}", "{\"targets\":[\"expert\"]}", "{\"targets\":[\"opponent\"]}"));
        // The set alone would survive relative naming (the two player labels swapped); the outcome would not.
        int expert = -1;
        for (int i = 0; i < options(t).size(); i++) if (options(t).get(i).toString().equals("{\"targets\":[\"expert\"]}")) expert = i;
        List<JsonObject> w = walk(OPPONENT_SHOCK, allow, List.of(cast, expert), x -> 0);
        JsonObject end = w.get(w.size() - 1).getAsJsonObject("state");
        assertEquals(end.getAsJsonObject("expert").get("life").getAsInt(), 18);
        assertEquals(end.getAsJsonObject("opponent").get("life").getAsInt(), 20);
    }

    /** The opponent's unseen hand is Wastes placeholders; one is never its land drop, even if a Wastes was recorded. */
    @Test
    public void hiddenCardsAreNeverPlays() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
                + "\"opponent\":{\"hand\":[{\"id\":1,\"name\":\"Mountain\"}],\"hand_count\":1,\"library_count\":2}}";
        JsonObject r = step(board, "{\"expert\":[],\"opponent\":[\"Wastes\",\"Mountain\"]}", List.of());
        assertEquals(r.get("player").getAsString(), "opponent");
        assertEquals(options(r).size(), 2, r.get("options").toString());
        assertEquals(options(r).get(index(r, "play_land")).get("card").getAsInt(),
                RunnerTest.id(r.getAsJsonObject("state"), "opponent", "hand", "Mountain"));
    }

    /** The opponent's unseen library is Wastes placeholders, a basic land; a replay-mode search never finds one. */
    @Test
    public void replaySearchListsNoHiddenCard() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\","
                + "\"opponent\":{\"battlefield\":[{\"id\":1,\"name\":\"Evolving Wilds\"}],"
                + "\"library\":[{\"id\":2,\"hidden\":true},{\"id\":3,\"hidden\":true},{\"id\":4,\"name\":\"Forest\"}]}}";
        String allow = "{\"expert\":[],\"opponent\":[\"Evolving Wilds\"]}";
        JsonObject root = step(board, allow, List.of());
        JsonObject search = step(board, allow, List.of(index(root, "activate")));
        assertEquals(search.get("kind").getAsString(), "cards");
        Set<String> labels = new HashSet<>();
        options(search).forEach(o -> labels.add(o.toString()));
        int forest = -1;
        for (var c : PositionTest.zone(search.getAsJsonObject("state"), "opponent", "library")) {
            if (c.getAsJsonObject().has("name")) forest = c.getAsJsonObject().get("id").getAsInt();
        }
        assertEquals(labels, Set.of("{\"cards\":[]}", "{\"cards\":[" + forest + "]}"));
    }

    /** Finding nothing ends the search: "cancel the search?" is answered, never a node that re-asks it forever. */
    @Test
    public void replaySearchThatFindsNothingEnds() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\","
                + "\"opponent\":{\"battlefield\":[{\"id\":1,\"name\":\"Evolving Wilds\"}],"
                + "\"library\":[{\"id\":2,\"name\":\"Forest\"}]}}";
        String allow = "{\"expert\":[],\"opponent\":[\"Evolving Wilds\"]}";
        List<Integer> path = new ArrayList<>(List.of(index(step(board, allow, List.of()), "activate")));
        JsonObject search = step(board, allow, path);
        int nothing = options(search).indexOf(JsonParser.parseString("{\"cards\":[]}").getAsJsonObject());
        path.add(nothing);
        List<JsonObject> rest = walk(board, allow, path, r -> 0);
        for (JsonObject r : rest) assertNotEquals(r.get("kind").getAsString(), "confirm", r.toString());
        JsonObject end = rest.get(rest.size() - 1).getAsJsonObject("state");
        assertEquals(PositionTest.zone(end, "opponent", "library").size(), 1);
    }

    @Test
    public void defenderBlocksAreAChoice() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
                + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}],\"library_count\":2}}";
        String allow = "{\"expert\":[],\"opponent\":[]}";
        JsonObject a = step(board, allow, List.of());
        assertEquals(a.get("kind").getAsString(), "attackers");
        assertEquals(a.get("player").getAsString(), "opponent");
        int attack = -1;
        for (int i = 0; i < options(a).size(); i++) if (options(a).get(i).getAsJsonArray("attackers").size() == 1) attack = i;
        JsonObject b = step(board, allow, List.of(attack));
        assertEquals(b.get("kind").getAsString(), "blocks");
        assertEquals(b.get("player").getAsString(), "expert");
        assertEquals(options(b).size(), 2);
    }

    @Test
    public void nonActivePlayerGetsEveryStep() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
                + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Grizzly Bears\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Giant Growth\"}]},\"opponent\":{\"library_count\":2}}";
        Set<String> phases = new HashSet<>();
        for (JsonObject r : walk(board, "{\"expert\":[\"Giant Growth\"],\"opponent\":[]}", List.of(), r -> {
            if (isExpertPriority(r)) phases.add(r.get("phase").getAsString());
            return r.get("kind").getAsString().equals("priority") ? index(r, "pass") : 0;
        })) {
            assertTrue(!r.has("player") || isExpertPriority(r), "only the expert's priority branches here: " + r.get("kind"));
        }
        assertTrue(phases.containsAll(Set.of("UPKEEP", "END_OF_TURN")), phases.toString());
    }

    @Test
    public void usedUpAllowListEndsPriorityNodes() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Forest\"},{\"id\":4,\"name\":\"Grizzly Bears\"}],"
                + "\"hand\":[{\"id\":5,\"name\":\"Giant Growth\"},{\"id\":6,\"name\":\"Giant Growth\"}]}}";
        String allow = "{\"expert\":[\"Giant Growth\"],\"opponent\":[]}";
        JsonObject root = step(board, allow, List.of());
        List<JsonObject> rest = walk(board, allow, List.of(index(root, "cast")), r -> 0);
        assertEquals(rest.get(rest.size() - 1).get("kind").getAsString(), "end");
        for (JsonObject r : rest) assertTrue(!isExpertPriority(r), "expert priority after the list is used up: " + r);
        JsonArray grave = PositionTest.zone(rest.get(rest.size() - 1).getAsJsonObject("state"), "expert", "graveyard");
        assertEquals(grave.size(), 1);
    }

    /** The end of an empty turn from {@code position}. */
    static JsonObject quietEnd(String position) {
        JsonObject r = step(position, "{\"expert\":[],\"opponent\":[]}", List.of());
        assertEquals(r.get("kind").getAsString(), "end", r.toString());
        return r;
    }

    /** Forest A or Forest B left tapped: the fingerprint sees the active side's lands as a multiset, so one key. */
    @Test
    public void mergeKeyOneForTwoForestsEitherWay() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":%b},"
                + "{\"id\":2,\"name\":\"Forest\",\"tapped\":%b},{\"id\":3,\"name\":\"Llanowar Elves\",\"sick\":true}]}}";
        // Casting a {G} spell from two Forests is a single payment option (Decision 5 drops the repeat that differs
        // only in IDs), so the two ends are loaded as each payment would leave them.
        JsonObject a = quietEnd(String.format(board, true, false)), b = quietEnd(String.format(board, false, true));
        assertEquals(a.get("merge_key").getAsString(), b.get("merge_key").getAsString());
    }

    static final String THREE_LANDS = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Island\"}],\"hand\":[{\"id\":4,\"name\":\"Grizzly Bears\"}]}}";

    /** The ends reached through each of the two options at the walk's payment, taking {@code pick} elsewhere. */
    static List<JsonObject> endsByPayment(String board, String allow, Function<JsonObject, Integer> pick) {
        List<JsonObject> ends = new ArrayList<>();
        for (int option : List.of(0, 1)) {
            boolean[] paid = {false};
            List<JsonObject> w = walk(board, allow, List.of(), r -> {
                if (!r.get("kind").getAsString().equals("payment")) return pick.apply(r);
                assertEquals(options(r).size(), 2, r.get("options").toString());
                paid[0] = true;
                return option;
            });
            assertTrue(paid[0], "no payment on the way");
            JsonObject end = w.get(w.size() - 1);
            assertEquals(end.get("kind").getAsString(), "end", end.toString());
            ends.add(end);
        }
        return ends;
    }

    static boolean holds(JsonObject r, String who) {
        return r.getAsJsonObject("state").getAsJsonObject(who).getAsJsonArray("hand").size() > 0;
    }

    /** Bears paid with Forest+Forest leaves the Island up, with Forest+Island a Forest: two different turns. */
    @Test
    public void mergeKeyKeepsTheActiveSidesLandProfile() {
        List<JsonObject> ends = endsByPayment(THREE_LANDS, "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[]}",
                r -> isExpertPriority(r) && holds(r, "expert") ? index(r, "cast") : 0);
        assertNotEquals(ends.get(0).get("merge_key").getAsString(), ends.get(1).get("merge_key").getAsString());
    }

    /**
     * On the opponent's turn the expert casts Titanic Growth on the Bears, its {1} paid with the other Forest or
     * the Island (Forge has no instant costing {1} alone). The %s is the Island's counters.
     */
    static final String GROWTH = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\","
            + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
            + "{\"id\":3,\"name\":\"Island\",\"counters\":{%s}},{\"id\":4,\"name\":\"Grizzly Bears\"}],"
            + "\"hand\":[{\"id\":5,\"name\":\"Titanic Growth\"}]},\"opponent\":{\"library_count\":2}}";
    static final String GROWTH_ALLOW = "{\"expert\":[\"Titanic Growth\"],\"opponent\":[]}";

    static int castGrowth(JsonObject r) {
        if (isExpertPriority(r)) return holds(r, "expert") ? index(r, "cast") : index(r, "pass");
        return r.get("kind").getAsString().equals("priority") ? index(r, "pass") : 0;
    }

    @Test
    public void mergeKeyIgnoresNonActiveLandTaps() {
        List<JsonObject> ends = endsByPayment(String.format(GROWTH, ""), GROWTH_ALLOW, ReplayTest::castGrowth);
        assertNotEquals(ends.get(0).get("fingerprint").getAsString(), ends.get(1).get("fingerprint").getAsString());
        assertEquals(ends.get(0).get("merge_key").getAsString(), ends.get(1).get("merge_key").getAsString());
    }

    /** A stunned Island stays tapped through the expert's next untap step, so which land paid still matters. */
    @Test
    public void mergeKeyKeepsALandThatWontUntap() {
        List<JsonObject> ends = endsByPayment(String.format(GROWTH, "\"STUN\":1"), GROWTH_ALLOW, ReplayTest::castGrowth);
        assertNotEquals(ends.get(0).get("merge_key").getAsString(), ends.get(1).get("merge_key").getAsString());
    }

    /** A tapped Dryad Arbor can't block until its controller untaps it, so a root may not merge over its tap. */
    @Test
    public void mergeKeyKeepsALandCreature() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Dryad Arbor\","
                + "\"tapped\":%b}]},\"opponent\":{\"library_count\":2}}";
        assertNotEquals(quietEnd(String.format(board, true)).get("merge_key").getAsString(),
                quietEnd(String.format(board, false)).get("merge_key").getAsString());
    }

    /** A root decision carries the key too: history.py merges the next turn's roots by it. */
    @Test
    public void decisionRepliesCarryMergeKey() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\","
                + "\"tapped\":%b}]},\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}],"
                + "\"hand\":[{\"id\":4,\"name\":\"Grizzly Bears\"}],\"library_count\":2}}";
        String allow = "{\"expert\":[],\"opponent\":[\"Grizzly Bears\"]}";
        JsonObject a = step(String.format(board, true), allow, List.of()), b = step(String.format(board, false), allow, List.of());
        for (JsonObject r : List.of(a, b)) assertEquals(r.get("kind").getAsString(), "priority", r.toString());
        assertNotEquals(a.get("fingerprint").getAsString(), b.get("fingerprint").getAsString());
        assertEquals(a.get("merge_key").getAsString(), b.get("merge_key").getAsString());
    }

    /** Roots merged over the expert's land taps don't say which lands are untapped, so any payment of theirs rejects. */
    @Test
    public void noManaRejectsAPayment() {
        List<JsonObject> w = walk(String.format(GROWTH, ""), GROWTH_ALLOW, "expert", List.of(), ReplayTest::castGrowth);
        JsonObject last = w.get(w.size() - 1);
        assertEquals(last.get("kind").getAsString(), "rejected", last.toString());
        assertEquals(last.get("reason").getAsString(), "land_profile_payment");
    }

    /**
     * Tapped out in this root, the expert can't pay Rhystic Lightning's {2}, but a merged root with the Forests
     * untapped could have: "didn't pay" would be a guess, so the run rejects before asking.
     */
    @Test
    public void noManaRejectsAnUnlessCostTheKeptRootCantPay() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":true},"
                + "{\"id\":2,\"name\":\"Forest\",\"tapped\":true}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Mountain\"},"
                + "{\"id\":4,\"name\":\"Mountain\"},{\"id\":5,\"name\":\"Mountain\"}],\"hand\":[{\"id\":6,\"name\":\"Rhystic Lightning\"}]}}";
        String allow = "{\"expert\":[],\"opponent\":[\"Rhystic Lightning\"]}";
        List<JsonObject> w = walk(board, allow, "expert", List.of(), r -> {
            if (r.get("kind").getAsString().equals("targets")) {
                for (int i = 0; i < options(r).size(); i++) if (options(r).get(i).toString().equals("{\"targets\":[\"expert\"]}")) return i;
            }
            if (r.get("kind").getAsString().equals("priority") && r.get("player").getAsString().equals("opponent")
                    && holds(r, "opponent")) return index(r, "cast");
            return r.get("kind").getAsString().equals("priority") ? index(r, "pass") : 0;
        });
        JsonObject last = w.get(w.size() - 1);
        assertEquals(last.get("kind").getAsString(), "rejected", last.toString());
        assertEquals(last.get("reason").getAsString(), "land_profile_payment");
    }

    /** Oblivion Ring on the Bears and Journey on the Giant, or the other way: two ends, never one merge key. */
    @Test
    public void whichHostHoldsWhichCardSplitsEnds() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Plains\"},"
                + "{\"id\":3,\"name\":\"Plains\"},{\"id\":4,\"name\":\"Plains\"},{\"id\":5,\"name\":\"Plains\"}],"
                + "\"hand\":[{\"id\":6,\"name\":\"Oblivion Ring\"},{\"id\":7,\"name\":\"Journey to Nowhere\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"},{\"id\":9,\"name\":\"Hill Giant\"}]}}";
        String allow = "{\"expert\":[\"Oblivion Ring\",\"Journey to Nowhere\"],\"opponent\":[]}";
        List<String> keys = new ArrayList<>();
        for (String first : List.of("Grizzly Bears", "Hill Giant")) {
            int[] targeted = {0};
            List<JsonObject> w = walk(board, allow, List.of(), r -> {
                JsonObject s = r.getAsJsonObject("state");
                if (r.get("kind").getAsString().equals("targets")) {
                    String name = targeted[0]++ == 0 ? first : first.equals("Hill Giant") ? "Grizzly Bears" : "Hill Giant";
                    List<JsonObject> o = options(r);
                    for (int i = 0; i < o.size(); i++) {
                        if (o.get(i).toString().equals("{\"targets\":[" + RunnerTest.id(s, "opponent", "battlefield", name) + "]}")) return i;
                    }
                    throw new AssertionError("can't target " + name + ": " + o);
                }
                if (isExpertPriority(r) && s.getAsJsonObject("expert").getAsJsonArray("hand").size() > 0) return index(r, "cast");
                return r.get("kind").getAsString().equals("priority") ? index(r, "pass") : 0;
            });
            JsonObject end = w.get(w.size() - 1);
            assertEquals(end.get("kind").getAsString(), "end", end.toString());
            assertEquals(PositionTest.zone(end.getAsJsonObject("state"), "opponent", "exile").size(), 2, end.toString());
            keys.add(end.get("merge_key").getAsString());
        }
        assertNotEquals(keys.get(0), keys.get(1));
    }

    /** Casts whenever it can, never attacks, answers a "may" with {@code yes}, and otherwise passes. */
    static Function<JsonObject, Integer> castThenPass(boolean yes) {
        return r -> {
            List<JsonObject> o = options(r);
            for (int i = 0; i < o.size(); i++) {
                String label = o.get(i).toString();
                if ((o.get(i).has("action") && o.get(i).get("action").getAsString().equals("cast"))
                        || label.equals("{\"attackers\":[]}") || label.equals("{\"yes\":" + yes + "}")) return i;
            }
            return index(r, "pass");
        };
    }

    static List<String> fired(List<JsonObject> replies) {
        List<String> out = new ArrayList<>();
        replies.forEach(r -> out.add(r.get("fired").toString()));
        return out;
    }

    /** Pridemate can attack here, so the turn has a decision after the sorcery resolves. */
    @Test
    public void stepRepliesCarryFired() {
        String board = GraphTest.PRIDEMATE.replace(",\"sick\":true", "");
        List<String> f = fired(walk(board, "{\"expert\":[\"Chaplain's Blessing\"],\"opponent\":[]}", List.of(), castThenPass(true)));
        assertEquals(f, List.of("[]", GraphTest.PRIDEMATE_FIRED, "[]"));
    }

    @Test
    public void opponentTriggerNamesTheOpponent() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"UNTAP\",\"opponent\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
                + "{\"id\":2,\"name\":\"Ajani's Pridemate\"}],\"hand\":[{\"id\":3,\"name\":\"Chaplain's Blessing\"}],\"library_count\":2}}";
        List<String> f = fired(walk(board, "{\"expert\":[],\"opponent\":[\"Chaplain's Blessing\"]}", List.of(), castThenPass(true)));
        List<String> firings = f.stream().filter(x -> !x.equals("[]")).toList();
        assertEquals(firings, List.of("[{\"player\":\"opponent\",\"card\":\"Ajani's Pridemate\"}]"), f.toString());
    }

    /** Forge puts a "may" trigger on the stack and asks at resolution, so the answer can't hide the firing. */
    @Test
    public void declinedMayTriggerStillFires() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":3,\"name\":\"Auriok Champion\",\"sick\":true}],\"hand\":[{\"id\":4,\"name\":\"Grizzly Bears\"}]}}";
        String allow = "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[]}";
        for (boolean yes : List.of(true, false)) {
            List<JsonObject> w = walk(board, allow, List.of(), castThenPass(yes));
            List<String> firings = fired(w).stream().filter(x -> !x.equals("[]")).toList();
            assertEquals(firings, List.of("[{\"player\":\"expert\",\"card\":\"Auriok Champion\"}]"), "yes=" + yes);
            JsonObject end = w.get(w.size() - 1).getAsJsonObject("state");
            assertEquals(end.getAsJsonObject("expert").get("life").getAsInt(), yes ? 21 : 20);
        }
    }
}
