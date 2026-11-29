// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNotEquals;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import org.testng.annotations.Test;

/** Replay mode lets an attacker go at a planeswalker (Empower's Jace token); graph mode offers it too (plan 6 Tasks 8 and 15). */
public class AttackTargetTest extends ForgeTest {
    static final String NONE = "{\"expert\":[],\"opponent\":[]}";

    static String jace(int loyalty) {
        return "{\"id\":9,\"name\":\"u_empower\",\"token\":true,\"empower\":\"Jace\",\"counters\":{\"LOYALTY\":" + loyalty + "}}";
    }

    static final String BEARS_V_JACE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
            + "\"opponent\":{\"battlefield\":[" + jace(3) + "]}}";

    static boolean atJace(JsonObject o) {
        return o.has("at");
    }

    static int option(JsonObject r, java.util.function.Predicate<JsonObject> p) {
        List<JsonObject> o = ReplayTest.options(r);
        for (int i = 0; i < o.size(); i++) if (p.test(o.get(i))) return i;
        throw new AssertionError("no such option in " + r.get("options"));
    }

    static JsonObject jaceCard(JsonObject state) {
        for (JsonElement c : PositionTest.zone(state, "opponent", "battlefield")) {
            if (c.getAsJsonObject().get("token").getAsBoolean()) return c.getAsJsonObject();
        }
        return null;
    }

    static int loyalty(JsonObject state) {
        return jaceCard(state).getAsJsonObject("counters").get("LOYALTY").getAsInt();
    }

    static JsonObject last(List<JsonObject> walk) {
        return walk.get(walk.size() - 1);
    }

    @Test
    public void anAttackAtJaceIsOfferedAndRemovesLoyalty() {
        JsonObject a = ReplayTest.step(BEARS_V_JACE, NONE, List.of());
        assertEquals(a.get("kind").getAsString(), "attackers");
        assertEquals(ReplayTest.options(a).size(), 3, a.toString());
        int jaceId = jaceCard(a.getAsJsonObject("state")).get("id").getAsInt();
        int bears = RunnerTest.id(a.getAsJsonObject("state"), "expert", "battlefield", "Grizzly Bears");
        int at = option(a, AttackTargetTest::atJace);
        assertEquals(ReplayTest.options(a).get(at).toString(), "{\"attackers\":[" + bears + "],\"at\":{\"" + bears + "\":" + jaceId + "}}");
        JsonObject end = last(ReplayTest.walk(BEARS_V_JACE, NONE, List.of(at), r -> 0));
        assertEquals(loyalty(end.getAsJsonObject("state")), 1);
        assertEquals(end.getAsJsonObject("state").getAsJsonObject("opponent").get("life").getAsInt(), 20);
    }

    /** The record's defender life tells the two lines apart: only the line at Jace leaves it unchanged. */
    @Test
    public void thePlayerAndJaceLinesEndDifferently() {
        JsonObject a = ReplayTest.step(BEARS_V_JACE, NONE, List.of());
        int player = option(a, o -> o.getAsJsonArray("attackers").size() == 1 && !atJace(o));
        JsonObject end = last(ReplayTest.walk(BEARS_V_JACE, NONE, List.of(player), r -> 0));
        assertEquals(loyalty(end.getAsJsonObject("state")), 3);
        assertEquals(end.getAsJsonObject("state").getAsJsonObject("opponent").get("life").getAsInt(), 18);
    }

    /** Blocked, a non-trampler deals its target nothing: the end boards are one, so no record can pick the line. */
    @Test
    public void aBlockedAttackersTargetLeavesNoTrace() {
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Hill Giant\"},{\"id\":2,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Hill Giant\"}," + jace(3) + "]}}";
        JsonObject a = ReplayTest.step(pos, NONE, List.of());
        JsonObject state = a.getAsJsonObject("state");
        int giant = RunnerTest.id(state, "expert", "battlefield", "Hill Giant");
        List<JsonObject> ends = new ArrayList<>();
        for (boolean atJace : new boolean[] {true, false}) {
            int pick = option(a, o -> o.getAsJsonArray("attackers").size() == 2
                    && o.has("at") == atJace && (!atJace || o.getAsJsonObject("at").has(String.valueOf(giant))));
            ends.add(last(ReplayTest.walk(pos, NONE, List.of(pick), r -> r.get("kind").getAsString().equals("blocks")
                    ? option(r, o -> o.getAsJsonObject("blocks").has(String.valueOf(giant))
                            && o.getAsJsonObject("blocks").getAsJsonArray(String.valueOf(giant)).size() == 1) : 0)));
        }
        assertEquals(ends.get(0).get("fingerprint"), ends.get(1).get("fingerprint"), ends.toString());
    }

    @Test
    public void atJaceAndAtThePlayerAreDifferentFingerprintsMidCombat() {
        String pos = BEARS_V_JACE.replace("\"opponent\":{\"battlefield\":[", "\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"},");
        JsonObject a = ReplayTest.step(pos, NONE, List.of());
        List<String> prints = new ArrayList<>();
        for (boolean atJace : new boolean[] {true, false}) {
            int pick = option(a, o -> o.getAsJsonArray("attackers").size() == 1 && o.has("at") == atJace);
            JsonObject b = ReplayTest.step(pos, NONE, List.of(pick));
            assertEquals(b.get("kind").getAsString(), "blocks");
            prints.add(b.get("fingerprint").getAsString());
        }
        assertNotEquals(prints.get(0), prints.get(1));
    }

    @Test
    public void withoutPlaneswalkersLabelsAreUnchanged() {
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"}]}}";
        JsonObject a = ReplayTest.step(pos, NONE, List.of());
        assertEquals(ReplayTest.options(a).size(), 2);
        ReplayTest.options(a).forEach(o -> assertFalse(o.has("at"), o.toString()));
        JsonObject b = ReplayTest.step(pos, NONE, List.of(1));
        assertEquals(b.getAsJsonObject("state").getAsJsonArray("combat").get(0).getAsJsonObject().has("at"), false);
    }

    /** Each attacker has three choices with one Jace, so eight attackers are 3^8 = 6561 maps, past MAX_OPTIONS before any is built. */
    @Test
    public void tooManyDefenderMapsReject() {
        StringBuilder bears = new StringBuilder();
        for (int i = 1; i <= 8; i++) bears.append(i > 1 ? "," : "").append("{\"id\":").append(i).append(",\"name\":\"Grizzly Bears\"}");
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[" + bears + "]},\"opponent\":{\"battlefield\":[" + jace(3) + "]}}";
        JsonObject r = ReplayTest.step(pos, NONE, List.of());
        assertEquals(r.get("kind").getAsString(), "rejected", r.toString());
        assertEquals(r.get("reason").getAsString(), "too_many_options");
    }

    /** Graph mode offers each attacker the player or the planeswalker too: the puzzle turn's attacks name their defenders (Task 15). */
    @Test
    public void graphModeOffersEachDefenderPerAttacker() {
        JsonObject g = GraphTest.build(BEARS_V_JACE, 500);
        assertEquals(g.get("status").getAsString(), "complete", g.toString());
        JsonObject attack = attackNode(BEARS_V_JACE);
        assertEquals(attack.getAsJsonArray("options").size(), 3, attack.toString());
        assertEquals(attackLabels(attack).stream().filter(AttackTargetTest::atJace).count(), 1);
    }

    /** Two Bears are one attacker in every option label, so swapping which one goes at Jace is no second option (Decision 5). */
    @Test
    public void identicalAttackersSwappedBetweenDefendersAreOneOption() {
        String pos = BEARS_V_JACE.replace("{\"id\":1,\"name\":\"Grizzly Bears\"}", "{\"id\":1,\"name\":\"Grizzly Bears\"},{\"id\":4,\"name\":\"Grizzly Bears\"}");
        long oneAtJace = attackLabels(attackNode(pos)).stream().filter(l -> l.getAsJsonArray("attackers").size() == 2 && l.has("at") && l.getAsJsonObject("at").size() == 1).count();
        assertEquals(oneAtJace, 1);
    }

    /** First strike kills a Jace at 2 before regular damage, so a second attacker sent at it hits nothing: the record can't tell it from a miss. */
    @Test
    public void aFirstStrikerKillsJaceBeforeASecondAttackerAtItDealsDamage() {
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"White Knight\"},{\"id\":4,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[" + jace(2) + "]}}";
        JsonObject a = ReplayTest.step(pos, NONE, List.of());
        int both = option(a, o -> o.getAsJsonArray("attackers").size() == 2 && o.has("at") && o.getAsJsonObject("at").size() == 2);
        JsonObject end = last(ReplayTest.walk(pos, NONE, List.of(both), r -> 0));
        assertEquals(jaceCard(end.getAsJsonObject("state")), null, end.toString());
        assertEquals(end.getAsJsonObject("state").getAsJsonObject("opponent").get("life").getAsInt(), 20);
    }

    static JsonObject attackNode(String pos) {
        return GraphTest.nodes(GraphTest.build(pos, 1000)).stream().filter(n -> n.get("kind").getAsString().equals("attackers")).findFirst().orElseThrow();
    }

    static List<JsonObject> attackLabels(JsonObject node) {
        List<JsonObject> out = new ArrayList<>();
        node.getAsJsonArray("options").forEach(o -> out.add(o.getAsJsonObject().getAsJsonObject("label")));
        return out;
    }

    /** CR 506.4: a planeswalker that leaves combat takes no damage, and its attackers stay blocked from the player. */
    @Test
    public void attackersAtAPlaneswalkerThatLeavesDealNoDamage() {
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Mountain\"}," + jace(2) + "],"
                + "\"hand\":[{\"id\":3,\"name\":\"Shock\"}]}}";
        String allow = "{\"expert\":[],\"opponent\":[\"Shock\"]}";
        Function<JsonObject, Integer> pick = r -> switch (r.get("kind").getAsString()) {
            case "attackers" -> option(r, AttackTargetTest::atJace);
            case "priority" -> r.get("player").getAsString().equals("opponent") && r.get("phase").getAsString().equals("COMBAT_DECLARE_ATTACKERS")
                    ? ReplayTest.index(r, "cast") : ReplayTest.index(r, "pass");
            case "targets" -> option(r, o -> o.toString().equals("{\"targets\":[" + jaceCard(r.getAsJsonObject("state")).get("id") + "]}"));
            default -> 0;
        };
        JsonObject end = last(ReplayTest.walk(pos, allow, List.of(), pick));
        assertEquals(end.get("kind").getAsString(), "end", end.toString());
        assertEquals(jaceCard(end.getAsJsonObject("state")), null, end.toString());
        assertEquals(end.getAsJsonObject("state").getAsJsonObject("opponent").get("life").getAsInt(), 20);
    }

    /** Empower adds to a Jace that is there, and makes a new one when the old died this turn (its -1 took it to 0). */
    @Test
    public void empowerAddsToALiveJaceAndRenewsADeadOne() {
        String mine = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"},"
                + "{\"id\":6,\"name\":\"u_empower\",\"token\":true,\"empower\":\"Jace\",\"counters\":{\"LOYALTY\":%d}}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Arcane Amphisbaena\"}],\"library\":[{\"id\":4,\"name\":\"Island\"},{\"id\":5,\"name\":\"Island\"}]}}";
        String allow = "{\"expert\":[\"Arcane Amphisbaena\"],\"opponent\":[]}";
        JsonObject alive = ExportTest.exported(mine.formatted(2), allow, ExportTest.castThrough(mine.formatted(2), allow));
        assertEquals(jaceOf(alive).getAsJsonObject("counters").get("LOYALTY").getAsInt(), 4);

        String both = "{\"expert\":[\"Arcane Amphisbaena\",\"Jace\"],\"opponent\":[]}";
        List<Integer> path = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            JsonObject r = ReplayTest.step(mine.formatted(1), both, path);
            if (!r.has("options")) break;
            int act = -1;
            List<JsonObject> o = ReplayTest.options(r);
            for (int j = 0; j < o.size(); j++) if (o.get(j).has("action") && o.get(j).get("action").getAsString().equals("activate")) act = j;
            if (act < 0) for (int j = 0; j < o.size(); j++) if (o.get(j).has("action") && o.get(j).get("action").getAsString().equals("cast")) act = j;
            path.add(Math.max(act, 0));
        }
        JsonObject renewed = ExportTest.exported(mine.formatted(1), both, path);
        assertEquals(jaceOf(renewed).getAsJsonObject("counters").get("LOYALTY").getAsInt(), 2, renewed.toString());
    }

    static JsonObject jaceOf(JsonObject position) {
        List<JsonObject> tokens = new ArrayList<>();
        for (JsonElement c : position.getAsJsonObject("expert").getAsJsonArray("battlefield")) {
            if (c.getAsJsonObject().has("token")) tokens.add(c.getAsJsonObject());
        }
        assertEquals(tokens.size(), 1, tokens.toString());
        return tokens.get(0);
    }
}
