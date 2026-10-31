// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;
import static wtp.helper.GraphTest.build;
import static wtp.helper.GraphTest.nodes;
import static wtp.helper.ReplayTest.index;
import static wtp.helper.ReplayTest.options;
import static wtp.helper.ReplayTest.step;
import static wtp.helper.ReplayTest.walk;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import org.testng.annotations.Test;

/**
 * Spells and abilities whose cost a target lowers (Magnificent End, Uneasy Partings, Ghostfire Blade) are
 * offered when some legal target makes them affordable; Forge prices them only once targets exist.
 */
public class TargetCostTest extends ForgeTest {
    private static final String END = "Magnificent End";

    private static String cards(String name, int n, int firstId, String extra) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < n; i++) b.append("{\"id\":").append(firstId + i).append(",\"name\":\"").append(name).append("\"").append(extra).append("},");
        return b.toString();
    }

    /** The expert's turn: {@code plains} Plains and the End in hand, {@code mine} on their side, {@code theirs} on the opponent's. */
    private static String board(int plains, String mine, String theirs) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + trim(cards("Plains", plains, 1, "")) + (mine.isEmpty() ? "" : ",") + trim(mine) + "],"
                + "\"hand\":[{\"id\":50,\"name\":\"" + END + "\"}]},"
                + "\"opponent\":{\"battlefield\":[" + trim(theirs) + "]}}";
    }

    private static String trim(String list) {
        return list.endsWith(",") ? list.substring(0, list.length() - 1) : list;
    }

    private static String creature(int id, String name, boolean tapped) {
        return "{\"id\":" + id + ",\"name\":\"" + name + "\"" + (tapped ? ",\"tapped\":true" : "") + "},";
    }

    /** The number of options, over the whole graph, that cast {@code face}. */
    private static int casts(JsonObject graph, String face) {
        int n = 0;
        for (JsonObject node : nodes(graph)) {
            for (JsonElement o : node.getAsJsonArray("options")) {
                JsonObject l = o.getAsJsonObject().getAsJsonObject("label");
                if (l.has("face") && l.get("face").getAsString().equals(face)) n++;
            }
        }
        return n;
    }

    private static JsonObject first(JsonObject graph, String kind) {
        for (JsonObject node : nodes(graph)) if (node.get("kind").getAsString().equals(kind)) return node;
        throw new AssertionError("no " + kind + " node");
    }

    private static void complete(JsonObject g) {
        assertEquals(g.get("status").getAsString(), "complete", g.get("reason").toString());
    }

    @Test
    public void onlyTheTargetThatMakesItAffordableSurvives() {
        JsonObject g = build(board(2, "", creature(20, "Grizzly Bears", true) + creature(21, "Hill Giant", false)), 5000);
        complete(g);
        JsonObject targets = first(g, "targets");
        assertEquals(options(targets).size(), 1);
        int bears = RunnerTest.id(targets.getAsJsonObject("state"), "opponent", "battlefield", "Grizzly Bears");
        assertEquals(options(targets).get(0).getAsJsonObject("label").toString(), "{\"targets\":[" + bears + "]}");
    }

    @Test
    public void noTappedCreatureMeansNotOffered() {
        JsonObject g = build(board(2, "", creature(21, "Hill Giant", false)), 5000);
        complete(g);
        assertEquals(casts(g, END), 0);
    }

    @Test
    public void aVigilanceAttackerStaysUntapped() {
        String angel = creature(20, "Serra Angel", false);
        JsonObject g = build(board(2, angel, ""), 5000);
        complete(g);
        assertEquals(casts(g, END), 0);
        // The same attack by a creature without vigilance leaves a tapped target for combat.
        JsonObject bears = build(board(2, creature(20, "Grizzly Bears", false), ""), 5000);
        complete(bears);
        assertTrue(casts(bears, END) > 0);
    }

    @Test
    public void aTappedCreatureThatCantBeTargetedDoesNotCount() {
        for (String name : List.of("Gladecover Scout", "Black Knight")) {
            JsonObject g = build(board(2, "", creature(20, name, true)), 5000);
            complete(g);
            assertEquals(casts(g, END), 0, name);
        }
    }

    @Test
    public void theExpertsOwnTappedCreatureCounts() {
        JsonObject g = build(board(2, creature(20, "Grizzly Bears", true), ""), 5000);
        complete(g);
        assertTrue(casts(g, END) > 0);
    }

    @Test
    public void tooLittleManaEvenReduced() {
        JsonObject g = build(board(1, "", creature(20, "Grizzly Bears", true)), 5000);
        complete(g);
        assertEquals(casts(g, END), 0);
    }

    @Test
    public void withEnoughForFullPriceEveryTargetSurvives() {
        JsonObject g = build(board(5, "", creature(20, "Grizzly Bears", true) + creature(21, "Hill Giant", false)), 5000);
        complete(g);
        assertEquals(options(first(g, "targets")).size(), 2);
    }

    /** Runs the priority filter once and fails if any ability of the expert's hand keeps a target. */
    private static void assertNoTargetsAfterPricing(String board) {
        Games.Loaded l = Games.load(PositionTest.pos(board), 1);
        EnumeratingController c = new EnumeratingController(l.game(), l.expert(), new Chooser(List.of()));
        try {
            c.chooseSpellAbilityToPlay();
        } catch (NeedChoice | Unsupported expected) {
            // the priority choice, or the two-reducer rejection: the pricing before either is what is under test
        }
        for (forge.game.card.Card card : l.expert().getCardsIn(forge.game.zone.ZoneType.Hand)) {
            for (forge.game.spellability.SpellAbility sa : card.getAllPossibleAbilities(l.expert(), true)) {
                for (forge.game.spellability.SpellAbility s = sa; s != null; s = s.getSubAbility()) {
                    assertTrue(!s.usesTargeting() || s.getTargets().isEmpty(), "targets left on " + s);
                }
            }
        }
    }

    @Test
    public void theCheckLeavesNoTargetsAndTheGraphIsDeterministic() {
        String b = board(2, "", creature(20, "Grizzly Bears", true));
        assertNoTargetsAfterPricing(b);
        assertEquals(build(b, 5000).toString(), build(b, 5000).toString());
    }

    @Test
    public void aRejectedPricingLeavesNoTargets() {
        assertNoTargetsAfterPricing(board(3, "{\"id\":20,\"name\":\"Killian, Ink Duelist\"},", creature(21, "Grizzly Bears", true)));
    }

    /** A plain RaiseCost with a ValidTarget isn't gated: the play is offered at its untargeted price, and the cast rolls back. */
    @Test
    public void aPlayWhoseEveryTargetCostsMoreIsPruned() {
        String b = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"}],"
                + "\"hand\":[{\"id\":50,\"name\":\"Disfigure\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":60,\"name\":\"Icefall Regent\"}]}}";
        JsonObject g = build(b, 5000);
        complete(g);
        assertEquals(casts(g, "Disfigure"), 0);
        // The same spell at an ordinary target is a line, so the missing cast is the {2} surcharge.
        String bears = b.replace("Icefall Regent", "Grizzly Bears");
        assertTrue(casts(build(bears, 5000), "Disfigure") > 0);
    }

    private static final String ALLOW = "{\"expert\":[],\"opponent\":[\"" + END + "\"]}";

    /** The expert attacks with Bears; the opponent holds the End and {@code plains} untapped Plains. */
    private static String attack(String card, int lands, String land, String attacker) {
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + attacker + "]},"
                + "\"opponent\":{\"battlefield\":[" + trim(cards(land, lands, 20, "")) + "],"
                + "\"hand\":[{\"id\":50,\"name\":\"" + card + "\"}],\"library_count\":2}}";
    }

    private static int attackWith(String board, String allow) {
        JsonObject a = step(board, allow, List.of());
        assertEquals(a.get("kind").getAsString(), "attackers");
        int attack = -1;
        for (int i = 0; i < options(a).size(); i++) if (options(a).get(i).getAsJsonArray("attackers").size() == 1) attack = i;
        return attack;
    }

    @Test
    public void theOpponentCastsItAgainstAnAttacker() {
        String board = attack(END, 2, "Plains", "{\"id\":1,\"name\":\"Grizzly Bears\"}");
        int attack = attackWith(board, ALLOW);
        // Precombat nobody has a tapped target, so the End isn't offered and the first decision is the attack.
        assertEquals(step(board, ALLOW, List.of()).get("kind").getAsString(), "attackers");
        JsonObject priority = step(board, ALLOW, List.of(attack));
        assertEquals(priority.get("player").getAsString(), "opponent");
        List<Integer> path = new ArrayList<>(List.of(attack, index(priority, "cast")));
        List<JsonObject> w = walk(board, ALLOW, path, r -> 0);
        JsonObject end = w.get(w.size() - 1).getAsJsonObject("state");
        assertEquals(PositionTest.zone(end, "expert", "battlefield").size(), 0);
        assertEquals(PositionTest.zone(end, "expert", "graveyard").size(), 1);
        assertEquals(PositionTest.zone(end, "opponent", "graveyard").size(), 1);
    }

    @Test
    public void uneasyPartingsNeedsANontokenAttacker() {
        String allow = "{\"expert\":[],\"opponent\":[\"Uneasy Partings\"]}";
        String nontoken = attack("Uneasy Partings", 3, "Island", "{\"id\":1,\"name\":\"Grizzly Bears\"}");
        assertEquals(step(nontoken, allow, List.of(attackWith(nontoken, allow))).get("player").getAsString(), "opponent");
        String token = attack("Uneasy Partings", 3, "Island", "{\"id\":1,\"name\":\"g_2_2_bear\",\"token\":true}");
        JsonObject r = step(token, allow, List.of(attackWith(token, allow)));
        assertEquals(r.get("kind").getAsString(), "end", r.toString());
    }

    @Test
    public void uneasyPartingsIsOfferedAtFullCostWithoutAnAttacker() {
        String allow = "{\"expert\":[],\"opponent\":[\"Uneasy Partings\"]}";
        String b = "{\"turn\":3,\"expert\":{},\"opponent\":{\"battlefield\":[" + trim(cards("Island", 4, 20, "")) + ","
                + trim(creature(30, "Grizzly Bears", false)) + "],\"hand\":[{\"id\":50,\"name\":\"Uneasy Partings\"}],\"library_count\":2}}";
        JsonObject r = step(b, allow, List.of());
        assertEquals(r.get("player").getAsString(), "opponent");
        index(r, "cast");
    }

    @Test
    public void twoReducersAtOnceAreRejectedByName() {
        // Killian's "spells that target a creature cost {2} less" and the End's own reduction both apply to a tapped target.
        JsonObject g = build(board(3, "{\"id\":20,\"name\":\"Killian, Ink Duelist\"},", creature(21, "Grizzly Bears", true)), 5000);
        assertEquals(g.get("status").getAsString(), "unsupported");
        assertEquals(g.get("reason").getAsString(), "chooseSingleStaticAbility");
    }

    @Test
    public void anEquipThatATargetMakesAffordableIsOffered() {
        // Equip {3}, {2} less when it targets a colorless creature; one Forest pays {1}.
        String b = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Ghostfire Blade\"},"
                + "{\"id\":3,\"name\":\"Ornithopter\"},{\"id\":4,\"name\":\"Grizzly Bears\"}]}}";
        JsonObject g = build(b, 5000);
        complete(g);
        JsonObject targets = first(g, "targets");
        int thopter = RunnerTest.id(targets.getAsJsonObject("state"), "expert", "battlefield", "Ornithopter");
        assertEquals(options(targets).size(), 1);
        assertEquals(options(targets).get(0).getAsJsonObject("label").toString(), "{\"targets\":[" + thopter + "]}");
    }
}
