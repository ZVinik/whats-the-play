// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNotNull;
import static org.testng.Assert.assertTrue;
import static wtp.helper.CombatTest.atBlocks;
import static wtp.helper.CombatTest.override;
import static wtp.helper.CombatTest.walk;
import static wtp.helper.GraphTest.nodes;
import static wtp.helper.PositionTest.pos;
import static wtp.helper.RunnerTest.id;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.testng.annotations.Test;

public class StepsTest extends ForgeTest {
    static JsonObject build(String json) {
        return build(json, Map.of());
    }

    static JsonObject build(String json, Map<String, JsonObject> overrides) {
        JsonObject g = GraphBuilder.build(pos(json), 1, 5000, overrides, true);
        assertEquals(g.get("status").getAsString(), "complete", String.valueOf(g.get("reason")));
        return g;
    }

    static List<JsonObject> options(JsonObject g) {
        List<JsonObject> out = new ArrayList<>();
        for (JsonObject n : nodes(g)) n.getAsJsonArray("options").forEach(o -> out.add(o.getAsJsonObject()));
        return out;
    }

    static List<JsonObject> stepsOf(JsonObject option) {
        List<JsonObject> out = new ArrayList<>();
        option.getAsJsonArray("steps").forEach(s -> out.add(s.getAsJsonObject()));
        return out;
    }

    static List<JsonObject> allSteps(JsonObject g) {
        List<JsonObject> out = new ArrayList<>();
        options(g).forEach(o -> out.addAll(stepsOf(o)));
        return out;
    }

    static List<String> kinds(JsonObject option) {
        return stepsOf(option).stream().map(s -> s.get("kind").getAsString()).toList();
    }

    static JsonObject rootState(JsonObject g) {
        return nodes(g).get(0).getAsJsonObject("state");
    }

    /** The first edge anywhere in the graph with a step the test accepts. */
    static JsonObject edgeWith(JsonObject g, Predicate<JsonObject> step) {
        for (JsonObject o : options(g)) if (stepsOf(o).stream().anyMatch(step)) return o;
        throw new AssertionError("no edge has such a step");
    }

    static JsonObject stepOf(JsonObject edge, Predicate<JsonObject> step) {
        return stepsOf(edge).stream().filter(step).findFirst().orElseThrow();
    }

    static Predicate<JsonObject> kind(String k) {
        return s -> s.get("kind").getAsString().equals(k);
    }

    static boolean flag(JsonObject step, String name) {
        return step.has(name) && step.get(name).getAsBoolean();
    }

    static JsonArray zone(JsonObject view, String who, String zone) {
        return view.getAsJsonObject(who).getAsJsonArray(zone);
    }

    static boolean has(JsonObject view, String who, String zone, int id) {
        for (JsonElement c : zone(view, who, zone)) if (c.getAsJsonObject().get("id").getAsInt() == id) return true;
        return false;
    }

    static JsonObject withoutSteps(JsonObject g) {
        JsonObject c = g.deepCopy();
        c.remove("root_steps");
        c.remove("root_start");
        options(c).forEach(o -> o.remove("steps"));
        return c;
    }

    @Test
    public void noStepsUnlessAsked() {
        JsonObject g = GraphBuilder.build(pos(GraphTest.PRIDEMATE), 1, 5000, Map.of());
        assertFalse(g.has("root_steps"));
        assertFalse(g.has("root_start"));
        for (JsonObject o : options(g)) assertFalse(o.has("steps"));
    }

    @Test
    public void stepsChangeNothingElse() {
        for (String board : List.of(GraphTest.PRIDEMATE, String.format(GraphTest.DOOM_BLADE, ""), GraphTest.SHOCK_COMBAT)) {
            assertEquals(withoutSteps(build(board)), GraphBuilder.build(pos(board), 1, 5000, Map.of()), board);
        }
    }

    @Test
    public void castAndResolveInOrder() {
        JsonObject g = build(GraphTest.PRIDEMATE);
        List<JsonObject> steps = stepsOf(GraphTest.option(nodes(g).get(0), "cast"));
        assertTrue(steps.size() >= 4, steps.toString());
        JsonObject cast = steps.get(0), resolve = steps.get(1), trigger = steps.get(2), triggerResolve = steps.get(3);
        assertEquals(cast.get("kind").getAsString(), "cast");
        assertEquals(cast.get("player").getAsString(), "expert");
        assertFalse(cast.has("ability"));
        assertEquals(zone(cast.getAsJsonObject("view"), "expert", "hand").size(), 0);
        assertEquals(cast.getAsJsonObject("view").getAsJsonArray("stack").get(0).getAsJsonObject().get("name").getAsString(),
                "Chaplain's Blessing");
        assertEquals(resolve.get("kind").getAsString(), "resolve");
        assertEquals(resolve.get("card").getAsInt(), cast.get("card").getAsInt());
        assertEquals(resolve.getAsJsonObject("view").getAsJsonObject("expert").get("life").getAsInt(), 25);
        assertEquals(trigger.get("kind").getAsString(), "trigger");
        assertEquals(kindFlags(stackTop(cast)), "");
        JsonObject onStack = stackTop(trigger);
        assertEquals(onStack.get("name").getAsString(), "Ajani's Pridemate");
        assertEquals(kindFlags(onStack), "trigger");
        assertEquals("[" + trigger.get("fired") + "]", GraphTest.PRIDEMATE_FIRED);
        assertEquals(trigger.get("card").getAsInt(), id(rootState(g), "expert", "battlefield", "Ajani's Pridemate"));
        assertEquals(triggerResolve.get("kind").getAsString(), "resolve");
        assertTrue(flag(triggerResolve, "trigger"));
        assertEquals(counters(triggerResolve.getAsJsonObject("view"), "Ajani's Pridemate"), 1);
    }

    static JsonObject stackTop(JsonObject step) {
        return step.getAsJsonObject("view").getAsJsonArray("stack").get(0).getAsJsonObject();
    }

    /** Which of a stack item's kind flags are set, as "trigger", "ability", "copy" joined by commas. */
    static String kindFlags(JsonObject item) {
        return Stream.of("trigger", "ability", "copy").filter(f -> flag(item, f)).collect(Collectors.joining(","));
    }

    /** The +1/+1 counters on the expert's permanent of that name. */
    static int counters(JsonObject view, String name) {
        for (JsonElement c : zone(view, "expert", "battlefield")) {
            JsonObject card = c.getAsJsonObject();
            if (card.get("name").getAsString().equals(name)) {
                return card.getAsJsonObject("counters").has("P1P1") ? card.getAsJsonObject("counters").get("P1P1").getAsInt() : 0;
            }
        }
        throw new AssertionError(name);
    }

    /** The option of an attackers node that attacks with something. */
    static JsonObject attack(JsonObject node) {
        for (JsonElement o : node.getAsJsonArray("options")) {
            if (!o.getAsJsonObject().getAsJsonObject("label").getAsJsonArray("attackers").isEmpty()) return o.getAsJsonObject();
        }
        throw new AssertionError("no attack at node " + node.get("id"));
    }

    @Test
    public void removalThenDeath() {
        JsonObject g = build(String.format(GraphTest.DOOM_BLADE, ""));
        int bears = id(rootState(g), "opponent", "battlefield", "Grizzly Bears");
        JsonObject edge = edgeWith(g, kind("resolve"));
        List<JsonObject> steps = stepsOf(edge);
        int at = steps.indexOf(stepOf(edge, kind("resolve")));
        boolean dead = has(steps.get(at).getAsJsonObject("view"), "opponent", "graveyard", bears)
                || at + 1 < steps.size() && kind("deaths").test(steps.get(at + 1))
                        && has(steps.get(at + 1).getAsJsonObject("view"), "opponent", "graveyard", bears);
        assertTrue(dead, steps.toString());
    }

    /**
     * The expert never gets priority over its own stack item and the helper refuses stack targets
     * (EnumeratingController.chooseTargetsFor), so a counterspell or a response is the opponent's: Forge's AI
     * counters a Shock at its face with Cancel, and saves its Bears from a Shock with Gods Willing.
     */
    static final String COUNTERED = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],"
            + "\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Island\"},"
            + "{\"id\":4,\"name\":\"Island\"},{\"id\":5,\"name\":\"Island\"},{\"id\":6,\"name\":\"Grizzly Bears\"}],"
            + "\"hand\":[{\"id\":7,\"name\":\"Cancel\"}]}}";

    static final String PROTECTED = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],"
            + "\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Plains\"},"
            + "{\"id\":4,\"name\":\"Grizzly Bears\"}],\"hand\":[{\"id\":5,\"name\":\"Gods Willing\"}],\"library_count\":5}}";

    @Test
    public void aCounteredSpellIsCountered() {
        JsonObject g = build(COUNTERED);
        int shock = id(rootState(g), "expert", "hand", "Shock");
        JsonObject edge = edgeWith(g, s -> flag(s, "countered"));
        JsonObject countered = stepOf(edge, s -> flag(s, "countered"));
        assertEquals(countered.get("kind").getAsString(), "resolve");
        assertEquals(countered.get("card").getAsInt(), shock);
        assertFalse(flag(countered, "fizzled"));
        JsonObject cancel = stepOf(edge, s -> kind("cast").test(s) && s.get("player").getAsString().equals("opponent"));
        JsonObject cancels = stepOf(edge, s -> kind("resolve").test(s) && s.get("card").getAsInt() == cancel.get("card").getAsInt());
        assertFalse(flag(cancels, "countered"));
        assertFalse(flag(cancels, "fizzled"));
    }

    @Test
    public void aSpellWithNoLegalTargetDoesNotResolve() {
        JsonObject g = build(PROTECTED);
        int shock = id(rootState(g), "expert", "hand", "Shock");
        JsonObject edge = edgeWith(g, s -> flag(s, "fizzled"));
        JsonObject fizzled = stepOf(edge, s -> flag(s, "fizzled"));
        assertEquals(fizzled.get("card").getAsInt(), shock);
        assertFalse(flag(fizzled, "countered"));
        assertTrue(allSteps(g).stream().noneMatch(s -> flag(s, "countered")));
    }

    /** A state-based action is not part of the resolution: the Bears is still there, with lethal damage, in the resolve step. */
    @Test
    public void damageFromASpellKillsInADeathsStep() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}");
        int bears = id(rootState(g), "opponent", "battlefield", "Grizzly Bears");
        JsonObject edge = edgeWith(g, kind("deaths"));
        List<JsonObject> steps = stepsOf(edge);
        assertEquals(steps.subList(0, 3).stream().map(s -> s.get("kind").getAsString()).toList(), List.of("cast", "resolve", "deaths"));
        assertTrue(has(steps.get(1).getAsJsonObject("view"), "opponent", "battlefield", bears));
        assertEquals(steps.get(2).getAsJsonArray("cards").toString(), "[" + bears + "]");
        assertTrue(has(steps.get(2).getAsJsonObject("view"), "opponent", "graveyard", bears));
    }

    @Test
    public void anActivatedAbilityIsMarked() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Prodigal Sorcerer\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}");
        int sorcerer = id(rootState(g), "expert", "battlefield", "Prodigal Sorcerer");
        JsonObject cast = stepOf(edgeWith(g, s -> flag(s, "ability")), s -> flag(s, "ability"));
        assertEquals(cast.get("kind").getAsString(), "cast");
        assertEquals(cast.get("card").getAsInt(), sorcerer);
        assertEquals(kindFlags(stackTop(cast)), "ability");
        JsonObject resolve = stepOf(edgeWith(g, s -> kind("resolve").test(s) && flag(s, "ability")), s -> kind("resolve").test(s) && flag(s, "ability"));
        assertEquals(resolve.get("card").getAsInt(), sorcerer);
    }

    /** The stack item's `name` is the card's current state's: the Adventure half's name, which players expect. */
    @Test
    public void anAdventureOnTheStackIsNamedByItsHalf() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Bonecrusher Giant\"}]},\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Grizzly Bears\"}]}}");
        assertEquals(stackTop(stepOf(edgeWith(g, kind("cast")), kind("cast"))).get("name").getAsString(), "Stomp");
    }

    /** An Adventure spell leaves the stack twice (exiled mid-resolution, then removed by finishResolving): one resolve, showing the card in exile. */
    @Test
    public void anAdventureResolvesOnce() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Bonecrusher Giant\"}]},\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Grizzly Bears\"}]}}");
        int giant = id(rootState(g), "expert", "hand", "Bonecrusher Giant");
        Predicate<JsonObject> giantResolve = s -> kind("resolve").test(s) && s.get("card").getAsInt() == giant;
        JsonObject edge = edgeWith(g, giantResolve);
        List<JsonObject> resolves = stepsOf(edge).stream().filter(giantResolve).toList();
        assertEquals(resolves.size(), 1, stepsOf(edge).toString());
        assertTrue(allSteps(g).stream().noneMatch(s -> flag(s, "countered")));
        assertTrue(has(resolves.get(0).getAsJsonObject("view"), "expert", "exile", giant));
    }

    /** A trigger whose host is a spell still on the stack (storm) leaves the stack once, with its host in the Stack zone: its resolve must not be taken for an Adventure's first removal. */
    @Test
    public void aCastTriggerOnAStackedSpellStillResolves() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Grapeshot\"}]},\"opponent\":{}}");
        int shot = id(rootState(g), "expert", "hand", "Grapeshot");
        JsonObject edge = edgeWith(g, s -> flag(s, "trigger") && kind("resolve").test(s));
        List<JsonObject> steps = stepsOf(edge);
        assertEquals(steps.stream().filter(s -> kind("resolve").test(s) && flag(s, "trigger") && s.get("card").getAsInt() == shot).count(), 1,
                steps.toString());
        assertEquals(steps.stream().filter(s -> kind("resolve").test(s) && !flag(s, "trigger") && s.get("card").getAsInt() == shot).count(), 1,
                steps.toString());
    }

    /** The same ability used again later in a run resolves again: only an Adventure's pending removal is ignored. */
    @Test
    public void anAbilityUsedTwiceResolvesTwice() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"},"
                + "{\"id\":3,\"name\":\"Shivan Dragon\"}]},\"opponent\":{}}");
        Predicate<JsonObject> abilityResolve = s -> kind("resolve").test(s) && flag(s, "ability");
        for (JsonObject o : options(g)) {
            long cast = stepsOf(o).stream().filter(s -> kind("cast").test(s) && flag(s, "ability")).count();
            assertEquals(stepsOf(o).stream().filter(abilityResolve).count(), cast);
        }
        assertTrue(options(g).stream().filter(o -> stepsOf(o).stream().anyMatch(abilityResolve)).count() >= 2);
    }

    @Test
    public void anOpponentSacrificeIsTheAIs() {
        String edict = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Swamp\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Diabolic Edict\"}]},\"opponent\":{\"battlefield\":[{\"id\":4,\"name\":\"Grizzly Bears\"},"
                + "{\"id\":5,\"name\":\"Hill Giant\"}]}}";
        JsonObject g = build(edict);
        JsonObject resolve = stepOf(edgeWith(g, s -> flag(s, "ai_chose")), s -> flag(s, "ai_chose"));
        assertEquals(resolve.get("kind").getAsString(), "resolve");
        assertTrue(allSteps(build(String.format(GraphTest.DOOM_BLADE, ""))).stream().noneMatch(s -> s.has("ai_chose")));
    }

    @Test
    public void aRecordedBlockIsNotTheAIs() {
        String board = String.format(CombatTest.GIANT_AND_SHOCK, "");
        TurnRunner.AtChoice at = atBlocks(board, walk(board, "pass", "attack Hill Giant", "pass"));
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        JsonObject g = build(board, override(at.blockKey(), giant, bears));
        List<JsonObject> blockers = allSteps(g).stream().filter(kind("blockers")).toList();
        assertFalse(blockers.isEmpty());
        assertTrue(allSteps(g).stream().noneMatch(s -> s.has("ai_chose")));
    }

    static final String GIANT_INTO_BEARS = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Hill Giant\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";

    /** The attack edge of a combat board whose one block is the given override. */
    static JsonObject attackEdge(String board, String attacker, String blocker) {
        List<Integer> path = walk(board, "attack " + attacker);
        TurnRunner.AtChoice at = atBlocks(board, path);
        JsonObject g = build(board, override(at.blockKey(), id(at.view(), "expert", "battlefield", attacker),
                id(at.view(), "opponent", "battlefield", blocker)));
        return nodes(g).get(0).getAsJsonArray("options").get(path.get(0)).getAsJsonObject();
    }

    @Test
    public void lethalDamageIsOneStep() {
        JsonObject edge = attackEdge(GIANT_INTO_BEARS, "Hill Giant", "Grizzly Bears");
        List<String> kinds = kinds(edge);
        assertEquals(kinds.subList(0, 5), List.of("attackers", "blockers", "damage", "combat_end", "phase"), kinds.toString());
        assertEquals(stepsOf(edge).get(4).get("phase").getAsString(), "MAIN2");
        JsonObject damage = stepsOf(edge).get(2);
        int bears = id(stepsOf(edge).get(0).getAsJsonObject("view"), "opponent", "battlefield", "Grizzly Bears");
        assertTrue(has(damage.getAsJsonObject("view"), "opponent", "graveyard", bears));
        assertFalse(has(damage.getAsJsonObject("view"), "opponent", "battlefield", bears));
        assertEquals(damage.getAsJsonArray("cards").toString(), "[" + bears + "]");
        assertFalse(flag(damage, "first_strike"));
        for (JsonObject s : stepsOf(edge)) {
            for (String who : List.of("expert", "opponent")) {
                for (JsonElement c : zone(s.getAsJsonObject("view"), who, "battlefield")) {
                    JsonObject card = c.getAsJsonObject();
                    assertTrue(card.get("damage").getAsInt() < card.get("toughness").getAsInt(), "lethal damage shown: " + card);
                }
            }
        }
    }

    @Test
    public void lethalDamageToThePlayerStillGivesDamage() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},\"opponent\":{\"life\":2}}");
        JsonObject edge = attack(nodes(g).get(0));
        JsonObject last = stepsOf(edge).get(stepsOf(edge).size() - 1);
        assertEquals(last.get("kind").getAsString(), "damage", kinds(edge).toString());
        assertTrue(last.getAsJsonObject("view").getAsJsonObject("opponent").get("life").getAsInt() <= 0);
        assertEquals(nodes(g).get(edge.get("child").getAsInt()).get("kind").getAsString(), "end");
    }

    @Test
    public void noAttackGivesNoAttackersStep() {
        JsonObject g = build(GIANT_INTO_BEARS);
        JsonObject root = nodes(g).get(0);
        assertEquals(root.get("kind").getAsString(), "attackers");
        JsonObject none = null;
        for (JsonElement o : root.getAsJsonArray("options")) {
            if (o.getAsJsonObject().getAsJsonObject("label").getAsJsonArray("attackers").isEmpty()) none = o.getAsJsonObject();
        }
        assertNotNull(none);
        assertFalse(kinds(none).contains("attackers"), kinds(none).toString());
        assertFalse(kinds(none).contains("combat_end"), "no combat happened to end");
    }

    @Test
    public void firstStrikeHasItsOwnDamageStep() {
        String both = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Youthful Knight\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Hill Giant\"}]}}";
        List<JsonObject> damages = stepsOf(attackEdge(both, "Youthful Knight", "Hill Giant")).stream().filter(kind("damage")).toList();
        assertEquals(damages.size(), 2);
        assertTrue(flag(damages.get(0), "first_strike"));
        assertFalse(flag(damages.get(1), "first_strike"));

        String kills = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Youthful Knight\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        List<JsonObject> only = stepsOf(attackEdge(kills, "Youthful Knight", "Grizzly Bears")).stream().filter(kind("damage")).toList();
        assertEquals(only.size(), 1);
        assertTrue(flag(only.get(0), "first_strike"));
        assertEquals(only.get(0).getAsJsonArray("cards").size(), 1);
    }

    /** The event lists only the creatures still in combat, which is none after a lone attacker died. */
    @Test
    public void anAttackerThatDiedStillGivesCombatEnd() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Hill Giant\"}]}}";
        List<String> kinds = kinds(attackEdge(board, "Grizzly Bears", "Hill Giant"));
        assertEquals(kinds.subList(0, 4), List.of("attackers", "blockers", "damage", "combat_end"), kinds.toString());
    }

    /** The attack was declared on an earlier edge: the pass after blocks still ends the combat with a step. */
    @Test
    public void combatEndFollowsAnAttackDeclaredEarlier() {
        String board = String.format(CombatTest.GIANT_AND_SHOCK, "");
        TurnRunner.AtChoice at = atBlocks(board, walk(board, "pass", "attack Hill Giant", "pass"));
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        JsonObject g = build(board, override(at.blockKey(), giant, bears));
        List<JsonObject> afterBlocks = options(g).stream().filter(o -> kinds(o).contains("damage") && !kinds(o).contains("attackers")).toList();
        assertFalse(afterBlocks.isEmpty());
        for (JsonObject o : afterBlocks) assertTrue(kinds(o).contains("combat_end"), kinds(o).toString());
    }

    @Test
    public void unblockableCombatStillGivesBlockers() {
        JsonObject g = build("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},\"opponent\":{}}");
        JsonObject edge = attack(nodes(g).get(0));
        JsonObject blockers = stepOf(edge, kind("blockers"));
        JsonArray combat = blockers.getAsJsonObject("view").getAsJsonArray("combat");
        assertEquals(combat.size(), 1);
        assertEquals(combat.get(0).getAsJsonObject().getAsJsonArray("blockers").size(), 0);
    }

    @Test
    public void rootStepsFromAnUntapLoad() {
        JsonObject g = build("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Phyrexian Arena\"}],"
                + "\"library_count\":3}}");
        JsonObject start = g.getAsJsonObject("root_start");
        assertEquals(start.get("phase").getAsString(), "UNTAP");
        assertEquals(start.get("active").getAsString(), "expert");
        assertEquals(start.get("turn").getAsInt(), 3);
        List<JsonObject> steps = new ArrayList<>();
        g.getAsJsonArray("root_steps").forEach(s -> steps.add(s.getAsJsonObject()));
        List<String> shape = steps.stream().map(s -> s.get("kind").getAsString() + (s.has("phase") ? ":" + s.get("phase").getAsString() : "")).toList();
        assertEquals(shape.subList(0, 5), List.of("phase:UPKEEP", "trigger", "resolve", "phase:DRAW", "phase:MAIN1"), shape.toString());
        assertFalse(shape.contains("phase:UNTAP"));
        // Taken with the trigger's item pushed off the view, which is also what lets Task 3 skip a pause where only the phase changed.
        JsonObject upkeep = steps.get(0).getAsJsonObject("view");
        assertEquals(upkeep.getAsJsonArray("stack").size(), 0, upkeep.toString());
        assertEquals(withoutPhase(upkeep), withoutPhase(start));
    }

    static JsonObject withoutPhase(JsonObject view) {
        JsonObject c = view.deepCopy();
        c.remove("phase");
        return c;
    }

    /** The Arena's upkeep trigger draws too, so the draw step is compared with the resolve just before it. */
    @Test
    public void theDrawStepShowsTheDrawnCard() {
        JsonObject g = build("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Phyrexian Arena\"}],"
                + "\"library_count\":3}}");
        List<JsonObject> steps = new ArrayList<>();
        g.getAsJsonArray("root_steps").forEach(s -> steps.add(s.getAsJsonObject()));
        int draw = steps.indexOf(steps.stream().filter(s -> s.has("phase") && s.get("phase").getAsString().equals("DRAW")).findFirst().orElseThrow());
        JsonObject before = steps.get(draw - 1).getAsJsonObject("view").getAsJsonObject("expert");
        JsonObject at = steps.get(draw).getAsJsonObject("view").getAsJsonObject("expert");
        assertEquals(at.getAsJsonArray("hand").size(), before.getAsJsonArray("hand").size() + 1);
        assertEquals(at.getAsJsonArray("library").size(), before.getAsJsonArray("library").size() - 1);
    }

    @Test
    public void rootStartIsAfterTheUntap() {
        JsonObject g = build("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":true}]}}");
        JsonObject start = g.getAsJsonObject("root_start");
        assertEquals(start.get("phase").getAsString(), "UNTAP");
        assertFalse(zone(start, "expert", "battlefield").get(0).getAsJsonObject().get("tapped").getAsBoolean(), start.toString());
    }

    @Test
    public void cleanupShowsDamageGone() {
        JsonObject edge = attackEdge(GIANT_INTO_BEARS, "Hill Giant", "Grizzly Bears");
        List<JsonObject> steps = stepsOf(edge);
        JsonObject combatEnd = stepOf(edge, kind("combat_end")).getAsJsonObject("view");
        assertEquals(zone(combatEnd, "expert", "battlefield").get(0).getAsJsonObject().get("damage").getAsInt(), 2);
        JsonObject cleanup = steps.stream().filter(s -> s.has("phase") && s.get("phase").getAsString().equals("CLEANUP")).findFirst().orElseThrow()
                .getAsJsonObject("view");
        assertEquals(zone(cleanup, "expert", "battlefield").get(0).getAsJsonObject().get("damage").getAsInt(), 0, cleanup.toString());
    }

    @Test
    public void lastStepMatchesAPriorityChild() {
        int checked = 0;
        for (String board : List.of(GraphTest.PRIDEMATE, String.format(GraphTest.DOOM_BLADE, ""), GraphTest.SHOCK_COMBAT, COUNTERED, PROTECTED)) {
            JsonObject g = build(board);
            List<JsonObject> nodes = nodes(g);
            for (JsonObject parent : nodes) {
                for (JsonElement e : parent.getAsJsonArray("options")) {
                    JsonObject o = e.getAsJsonObject();
                    JsonObject child = nodes.get(o.get("child").getAsInt());
                    List<JsonObject> steps = stepsOf(o);
                    String built = parent.get("path").toString().replace("]", (parent.getAsJsonArray("path").isEmpty() ? "" : ",") + o.get("index") + "]");
                    if (!child.get("kind").getAsString().equals("priority") || steps.isEmpty() || !child.get("path").toString().equals(built)) continue;
                    assertEquals(steps.get(steps.size() - 1).getAsJsonObject("view"), child.getAsJsonObject("state"), board + " " + o);
                    checked++;
                }
            }
        }
        assertTrue(checked > 3, "checked " + checked);
    }

    /** Guava swallows an exception thrown in a handler, so an unread view must be remembered and reject the run. */
    @Test
    public void anUnreadableViewRejectsTheRun() {
        Games.Loaded l = Games.load(pos("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"life\":20},\"opponent\":{\"life\":20}}"), 1);
        Games.Loaded broken = new Games.Loaded(l.game(), null, l.opponent(), l.active(), l.hiddenIds(), l.sampledIds());
        TurnRunner.StepLog log = new TurnRunner.StepLog(broken, new Chooser(List.of()), 0);
        assertEquals(log.problem(), null);
        log.onPhase(new forge.game.event.GameEventTurnPhase(l.expert(), forge.game.phase.PhaseType.UPKEEP, ""));
        assertEquals(log.problem(), "step_unread");
    }

    @Test
    public void sameRequestSameBytes() {
        assertEquals(build(GraphTest.SHOCK_COMBAT).toString(), build(GraphTest.SHOCK_COMBAT).toString());
    }

    static final String LIFE_BEARS = "{\"turn\":3,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"}],\"hand\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]},\"opponent\":{\"life\":20}}";

    @Test
    public void stepsFieldMustBeBoolean() {
        String req = "{\"id\":1,\"cmd\":\"graph\",\"seed\":1,\"position\":" + LIFE_BEARS;
        List<JsonObject> out = ServeTest.serve(req + ",\"steps\":1}", req + ",\"steps\":true}", req + "}");
        assertEquals(out.get(0).get("error").getAsString(), "bad_request", out.get(0).toString());
        assertTrue(out.get(1).has("root_steps"), out.get(1).toString());
        assertFalse(out.get(2).has("root_steps"));
        assertNotNull(JsonParser.parseString(out.get(1).toString()));
    }
}
