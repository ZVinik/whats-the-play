// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertTrue;
import static wtp.helper.ReplayTest.index;
import static wtp.helper.ReplayTest.options;

import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BiPredicate;
import java.util.function.Function;
import org.testng.annotations.Test;

/** Spells that target spells (plan 6 Task 12): a counterspell on the stack, in replay mode where the opponent's plays are nodes. */
public class StackTargetTest extends ForgeTest {
    private static final String ALLOW = "{\"expert\":[\"Grizzly Bears\"],\"opponent\":[\"%s\"]}";

    private static String lands(int id, String name, int n) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add("{\"id\":" + (id + i) + ",\"name\":\"" + name + "\"}");
        return String.join(",", out);
    }

    /** The expert's Bears in hand with {@code forests} Forests, and the opponent holding {@code spell} behind three Islands. */
    private static String board(int forests, String spell) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + lands(1, "Forest", forests) + "],\"hand\":[{\"id\":20,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[" + lands(30, "Island", 3) + ",{\"id\":40,\"name\":\"Grizzly Bears\"}],"
                + "\"hand\":[{\"id\":50,\"name\":\"" + spell + "\"}]}}";
    }

    /** Casts what is offered, passes otherwise; {@code take} picks among the remaining kinds, else option 0. */
    private static Function<JsonObject, Integer> picker(List<JsonObject> seen, BiPredicate<JsonObject, JsonObject> take) {
        return r -> {
            seen.add(r);
            List<JsonObject> o = options(r);
            if (r.get("kind").getAsString().equals("priority")) {
                for (int i = 0; i < o.size(); i++) if (o.get(i).get("action").getAsString().equals("cast")) return i;
                return index(r, "pass");
            }
            for (int i = 0; i < o.size(); i++) if (take.test(r, o.get(i))) return i;
            return 0;
        };
    }

    private static JsonObject last(List<JsonObject> w) {
        return w.get(w.size() - 1);
    }

    private static boolean has(List<JsonObject> w, String kind) {
        return w.stream().anyMatch(r -> r.get("kind").getAsString().equals(kind));
    }

    private static List<String> names(JsonObject end, String who, String zone) {
        List<String> out = new ArrayList<>();
        PositionTest.zone(end, who, zone).forEach(c -> out.add(c.getAsJsonObject().get("name").getAsString()));
        return out;
    }

    /**
     * The one legal target is no node (a player holding a stack item gets no priority, so a spell has at most one
     * rival on the stack), but its label is still built, by host card: Cancel counters the Bears, which ends in the graveyard.
     */
    @Test
    public void aCounterspellCountersTheSpellItTargets() {
        List<JsonObject> w = ReplayTest.walk(board(2, "Cancel"), String.format(ALLOW, "Cancel"), List.of(), picker(new ArrayList<>(), (r, o) -> false));
        JsonObject end = last(w);
        assertEquals(end.get("kind").getAsString(), "end", end.toString());
        JsonObject s = end.getAsJsonObject("state");
        assertEquals(names(s, "expert", "graveyard"), List.of("Grizzly Bears"));
        assertEquals(names(s, "opponent", "graveyard"), List.of("Cancel"));
        assertFalse(names(s, "expert", "battlefield").contains("Grizzly Bears"));
    }

    private static final BiPredicate<JsonObject, JsonObject> COUNTER_MODE = (r, o) -> r.get("kind").getAsString().equals("modes")
            && o.toString().contains("Counter");

    private static List<JsonObject> icy(boolean pay, List<JsonObject> seen) {
        return ReplayTest.walk(board(5, "Icy Reception"), String.format(ALLOW, "Icy Reception"), List.of(), picker(seen, (r, o) ->
                COUNTER_MODE.test(r, o) || r.get("kind").getAsString().equals("confirm") && o.toString().equals("{\"yes\":" + pay + "}")));
    }

    /** "Unless its controller pays {3}" is the expert's answer: both are nodes, and the Bears' fate follows it. */
    @Test
    public void payingTheTaxAndNotPayingAreBothNodes() {
        List<JsonObject> seen = new ArrayList<>();
        JsonObject paid = last(icy(true, seen)).getAsJsonObject("state");
        assertTrue(seen.stream().anyMatch(r -> r.get("kind").getAsString().equals("confirm") && r.get("player").getAsString().equals("expert")), seen.toString());
        assertTrue(names(paid, "expert", "battlefield").contains("Grizzly Bears"));
        JsonObject declined = last(icy(false, new ArrayList<>())).getAsJsonObject("state");
        assertEquals(names(declined, "expert", "graveyard"), List.of("Grizzly Bears"));
    }

    /** The −5/−0 mode is offered beside the counter mode (the opponent's own Bears is its target). */
    @Test
    public void theOtherModeIsOfferedAlongside() {
        List<JsonObject> seen = new ArrayList<>();
        icy(true, seen);
        JsonObject modes = seen.stream().filter(r -> r.get("kind").getAsString().equals("modes")).findFirst().orElseThrow();
        assertEquals(options(modes).size(), 2, modes.toString());
    }

    /** Countersculpt's "behold a Jace or pay {1}" is the opponent's choice and either way it counters the Bears. */
    @Test
    public void countersculptIsCastableBothWays() {
        String position = board(2, "Countersculpt").replace("\"hand\":[{\"id\":50,\"name\":\"Countersculpt\"}]",
                "\"hand\":[{\"id\":50,\"name\":\"Countersculpt\"},{\"id\":51,\"name\":\"Jace Beleren\"}]");
        int[] tapped = new int[2];
        for (int behold = 0; behold < 2; behold++) {
            boolean beholds = behold == 0;
            List<JsonObject> w = ReplayTest.walk(position, String.format(ALLOW, "Countersculpt"), List.of(), picker(new ArrayList<>(), (r, o) ->
                    r.get("kind").getAsString().equals("alt_cost") && o.get("cost").getAsString().contains("Behold") == beholds
                    || r.get("kind").getAsString().equals("cost")));
            JsonObject end = last(w);
            assertEquals(end.get("kind").getAsString(), "end", end.toString());
            JsonObject s = end.getAsJsonObject("state");
            assertTrue(w.stream().anyMatch(r -> r.get("kind").getAsString().equals("alt_cost")), "both ways offered");
            assertEquals(names(s, "expert", "graveyard"), List.of("Grizzly Bears"));
            PositionTest.zone(s, "opponent", "battlefield").forEach(c -> {
                JsonObject card = c.getAsJsonObject();
                if (card.get("name").getAsString().equals("Island") && card.get("tapped").getAsBoolean()) tapped[beholds ? 0 : 1]++;
            });
        }
        assertEquals(tapped, new int[] {2, 3});
    }

    /**
     * A blocker at negative power still deals damage (none), which Forge asks the controller to assign
     * (Combat.java ~724-746 skips only attackers at power 0 or less), so damageSplits had no option to offer.
     */
    @Test
    public void aBlockerGivenMinusFivePowerAssignsNoDamage() {
        String position = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[" + lands(30, "Island", 2) + ",{\"id\":40,\"name\":\"Grizzly Bears\"}],"
                + "\"hand\":[{\"id\":50,\"name\":\"Icy Reception\"}]}}";
        List<JsonObject> seen = new ArrayList<>();
        List<JsonObject> w = ReplayTest.walk(position, "{\"expert\":[],\"opponent\":[\"Icy Reception\"]}", List.of(), r -> {
            seen.add(r);
            String kind = r.get("kind").getAsString();
            List<JsonObject> o = options(r);
            for (int i = 0; i < o.size(); i++) {
                String text = o.get(i).toString();
                if (kind.equals("attackers") && o.get(i).getAsJsonArray("attackers").size() == 1) return i;
                if (kind.equals("blocks") && text.contains("[")) return i;
                if (kind.equals("priority") && r.get("phase").getAsString().equals("COMBAT_DECLARE_BLOCKERS") && text.contains("cast")) return i;
                if (kind.equals("targets") && text.contains("[" + RunnerTest.id(r.getAsJsonObject("state"), "opponent", "battlefield", "Grizzly Bears") + "]")) return i;
            }
            return kind.equals("priority") ? index(r, "pass") : 0;
        });
        assertEquals(last(w).get("kind").getAsString(), "end", last(w).toString());
        assertTrue(seen.stream().anyMatch(r -> r.get("kind").getAsString().equals("targets")), "Icy Reception was cast at the blocker");
        assertTrue(seen.stream().noneMatch(r -> r.get("kind").getAsString().equals("damage")), "no damage node for a blocker at -3 power");
    }
}
