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
import java.util.Arrays;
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

    static Map<String, JsonObject> override(String blockKey, int attacker, int... blockers) {
        JsonArray bs = new JsonArray();
        for (int b : blockers) bs.add(b);
        JsonObject blocks = new JsonObject();
        blocks.add(String.valueOf(attacker), bs);
        JsonObject o = new JsonObject();
        o.add("blocks", blocks);
        return Map.of(blockKey, o);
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
        assertEquals(attackOptions(attackBoard(null, "Grizzly Bears", "Grizzly Bears")),
                Set.of("attack ", "attack Grizzly Bears", "attack Grizzly Bears,Grizzly Bears"));
    }

    /** The expert's untapped, unsick creatures with ids from 1, then optionally an opponent's creature. */
    static String attackBoard(String opponent, String... expert) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < expert.length; i++) {
            b.append(i > 0 ? "," : "").append("{\"id\":").append(i + 1).append(",\"name\":\"").append(expert[i]).append("\"}");
        }
        String opp = opponent == null ? "" : ",\"opponent\":{\"battlefield\":[{\"id\":99,\"name\":\"" + opponent + "\"}]}";
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + b + "]}" + opp + "}";
    }

    static Set<String> attackOptions(String board) {
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(board), 1, List.of()));
        assertEquals(c.choice().kind(), "attackers");
        Set<String> seen = new HashSet<>();
        c.choice().options().forEach(o -> seen.add(text(c.view(), o.label())));
        assertEquals(seen.size(), c.choice().options().size());
        return seen;
    }

    static long msToAttackers(boolean juggernaut, int bears) {
        String[] cards = new String[bears + (juggernaut ? 1 : 0)];
        Arrays.fill(cards, "Grizzly Bears");
        if (juggernaut) cards[0] = "Juggernaut";
        long t = System.nanoTime();
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(attackBoard(null, cards)), 1, List.of()));
        long ms = (System.nanoTime() - t) / 1_000_000;
        assertEquals(c.choice().kind(), "attackers");
        return ms;
    }

    @Test
    public void twelveAttackersAreQuick() {
        // A Juggernaut and 11 Grizzly Bears: 4096 subsets, the most MAX_OPTIONS allows. The old loop
        // declared every subset (an addAttacker per creature, each refreshing the whole GameView) and
        // re-ran getLegalAttackers, so its cost per subset grew with the board; the new loop does neither.
        // The first run warms the JVM; the one-creature board is the baseline, so game setup isn't counted.
        msToAttackers(true, 11);
        long one = msToAttackers(false, 1), twelve = msToAttackers(true, 11);
        assertTrue(twelve - one < 1000, (twelve - one) + " ms over the one-bear board");
    }

    @Test
    public void aMustAttackCreatureIsInEverySet() {
        assertEquals(attackOptions(attackBoard(null, "Juggernaut", "Grizzly Bears")),
                Set.of("attack Juggernaut", "attack Grizzly Bears,Juggernaut"));
    }

    @Test
    public void atMostOneAttackerIsEnforced() {
        assertEquals(attackOptions(attackBoard("Silent Arbiter", "Grizzly Bears", "Hill Giant")),
                Set.of("attack ", "attack Grizzly Bears", "attack Hill Giant"));
    }

    @Test
    public void aCreatureThatCantAttackAloneNeverDoes() {
        assertEquals(attackOptions(attackBoard(null, "Raging Kronch", "Grizzly Bears")),
                Set.of("attack ", "attack Grizzly Bears", "attack Grizzly Bears,Raging Kronch"));
    }

    /** Tapped and untapped creatures on the expert's battlefield at the end, by name. */
    private static Map<String, List<Boolean>> tappedByName(JsonObject end) {
        Map<String, List<Boolean>> out = new HashMap<>();
        for (JsonElement c : zone(end, "expert", "battlefield")) {
            JsonObject o = c.getAsJsonObject();
            out.computeIfAbsent(o.get("name").getAsString(), k -> new ArrayList<>()).add(o.get("tapped").getAsBoolean());
        }
        return out;
    }

    /**
     * Forge is right (CR 508.1d): only Juggernaut alone is legal, so there is no attack choice and the turn runs
     * to its end with Juggernaut tapped from attacking and the Bears home.
     */
    @Test
    public void aMustAttackerUnderAnAttackLimitAttacksAlone() {
        JsonObject end = atEnd(TurnRunner.run(pos(attackBoard("Silent Arbiter", "Juggernaut", "Grizzly Bears")), 1, List.of()));
        assertEquals(tappedByName(end), Map.of("Juggernaut", List.of(true), "Grizzly Bears", List.of(false)));
    }

    /** The two are identical, so the dedupe leaves one option and the turn runs on: Forge asks nothing. */
    @Test
    public void twoMustAttackersUnderAnAttackLimitSendExactlyOne() {
        JsonObject end = atEnd(TurnRunner.run(pos(attackBoard("Silent Arbiter", "Juggernaut", "Juggernaut")), 1, List.of()));
        assertEquals(tappedByName(end).get("Juggernaut").stream().sorted().toList(), List.of(false, true));
        assertEquals(end.getAsJsonObject("opponent").get("life").getAsInt(), 15);
    }

    /**
     * CR 508.1d: a requirement with a cost need not be obeyed, so a Juggernaut under Ghostly Prison may stay home,
     * and attacking reaches the pay-or-decline question.
     */
    @Test
    public void aMustAttackerUnderAnAttackTaxMayStayHome() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Juggernaut\"},"
                + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":99,\"name\":\"Ghostly Prison\"}]}}";
        assertEquals(attackOptions(board), Set.of("attack ", "attack Juggernaut"));
        assertEquals(atChoice(TurnRunner.run(pos(board), 1, walk(board, "attack Juggernaut"))).choice().kind(), "confirm");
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

    static final String BEARS_INTO_BEARS = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";

    /** Guards the test below: the AI's even trade is a coin flip on its random stream (AiBlockController's percentTrue). */
    @Test
    public void aiBlockDependsOnItsRandomStream() {
        List<Integer> path = walk(BEARS_INTO_BEARS, "attack Grizzly Bears");
        Set<Integer> traded = new HashSet<>();
        for (long seed = 1; seed <= 30; seed++) {
            traded.add(zone(atEnd(TurnRunner.run(pos(BEARS_INTO_BEARS), seed, path)), "opponent", "graveyard").size());
        }
        assertEquals(traded, Set.of(0, 1));
    }

    /**
     * The runner reseeds before every step from the view, so two real paths reach the block step with the same
     * stream; the drift stands in for anything inside that step (the opponent's priority) that consumes a
     * path-dependent amount of randomness before the AI blocks. Only the reseed at the block declaration keeps
     * the block the same.
     */
    @Test
    public void blocksDependOnlyOnPosition() {
        List<Integer> path = walk(BEARS_INTO_BEARS, "attack Grizzly Bears");
        for (long seed = 1; seed <= 3; seed++) {
            Set<String> ends = new HashSet<>();
            for (int drift = 0; drift < 8; drift++) ends.add(View.fingerprint(atEnd(drifted(seed, path, drift))));
            assertEquals(ends.size(), 1, "seed " + seed);
        }
    }

    static TurnRunner.Outcome drifted(long seed, List<Integer> path, int drift) {
        Games.Loaded l = Games.load(pos(BEARS_INTO_BEARS), seed);
        Chooser chooser = new Chooser(path);
        l.expert().dangerouslySetController(new EnumeratingController(l.game(), l.expert(), chooser));
        l.opponent().dangerouslySetController(new Combat.Opponent(l, seed, Map.of(), null) {
            @Override
            public List<forge.game.spellability.SpellAbility> chooseSpellAbilityToPlay() {
                for (int i = 0; i < drift; i++) forge.util.MyRandom.getRandom().nextInt();
                return super.chooseSpellAbilityToPlay();
            }
        });
        return TurnRunner.drive(l, chooser, seed, path.size());
    }

    @Test
    public void castOrderReachesTheSameBlockPosition() {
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
        Map<String, JsonObject> o = override(at.blockKey(), giant, bears);
        TurnRunner.AtChoice after = atChoice(TurnRunner.run(pos(board), 1, path, o));
        assertEquals(after.view().get("phase").getAsString(), "COMBAT_DECLARE_BLOCKERS");
        assertEquals(after.view().getAsJsonArray("combat").toString(),
                "[{\"attacker\":" + giant + ",\"blockers\":[" + bears + "]}]");
    }

    static JsonObject stepRequest(String json, List<Integer> path, Map<String, JsonObject> overrides) {
        JsonObject r = request(json, path);
        r.addProperty("cmd", "step");
        if (overrides != null) {
            JsonObject o = new JsonObject();
            overrides.forEach(o::add);
            r.add("block_overrides", o);
        }
        return r;
    }

    @Test
    public void stepHonoursBlockOverrides() {
        String board = String.format(GIANT_AND_SHOCK, "");
        List<Integer> path = walk(board, "pass", "attack Hill Giant", "pass");
        TurnRunner.AtChoice at = atBlocks(board, path);
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        JsonObject with = ServeTest.serve(stepRequest(board, path, override(at.blockKey(), giant, bears)).toString()).get(0);
        assertTrue(with.get("ok").getAsBoolean(), with.toString());
        assertEquals(with.get("phase").getAsString(), "COMBAT_DECLARE_BLOCKERS");
        assertEquals(with.getAsJsonObject("state").getAsJsonArray("combat").toString(),
                "[{\"attacker\":" + giant + ",\"blockers\":[" + bears + "]}]");
        // The AI makes a different block (or none), so the pairing above came from the override.
        JsonObject without = ServeTest.serve(stepRequest(board, path, null).toString()).get(0);
        assertTrue(without.get("ok").getAsBoolean(), without.toString());
        assertFalse(without.getAsJsonObject("state").getAsJsonArray("combat").equals(with.getAsJsonObject("state").getAsJsonArray("combat")));
    }

    /** Mountain and Forest both pay for the Sword; the taps differ, so the fingerprints do. */
    static final String SWORD = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},"
            + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Hill Giant\"}],\"hand\":[{\"id\":4,\"name\":\"Short Sword\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":5,\"name\":\"Grizzly Bears\"}]}}";

    @Test
    public void blockKeyIgnoresWhichLandIsTapped() {
        List<TurnRunner.AtChoice> reached = new ArrayList<>();
        for (int pay = 0; pay < 2; pay++) {
            List<Integer> path = new ArrayList<>(walk(SWORD, "cast Short Sword"));
            TurnRunner.AtChoice payment = atChoice(TurnRunner.run(pos(SWORD), 1, path));
            assertEquals(payment.choice().kind(), "payment");
            path.add(pay);
            // Every later choice takes its first option, until the attack is declared with the Giant.
            while (true) {
                TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(SWORD), 1, path));
                List<String> seen = new ArrayList<>();
                c.choice().options().forEach(o -> seen.add(text(c.view(), o.label())));
                if (seen.contains("attack Hill Giant")) { path.add(seen.indexOf("attack Hill Giant")); break; }
                path.add(seen.contains("pass") ? seen.indexOf("pass") : 0);
            }
            reached.add(atBlocks(SWORD, path));
        }
        TurnRunner.AtChoice a = reached.get(0), b = reached.get(1);
        assertFalse(View.fingerprint(a.view()).equals(View.fingerprint(b.view())), "the taps must differ");
        assertEquals(a.blockKey(), b.blockKey());
        int giant = id(a.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(a.view(), "opponent", "battlefield", "Grizzly Bears");
        Map<String, JsonObject> o = override(a.blockKey(), giant, bears);
        for (TurnRunner.AtChoice at : reached) {
            // The Giant kills a blocking Bears; the AI would not make that block.
            // Main 2 offers the Sword's equip, so the run stops at a choice, not the end.
            JsonObject after = atChoice(TurnRunner.run(pos(SWORD), 1, at.path(), o)).view();
            named(zone(after, "opponent", "graveyard"), "Grizzly Bears");
        }
    }

    /** Two Forests and two Mountains: whichever way the Growth is paid, a Mountain is left for Shock, which keeps
     *  the expert's priority after blocks. */
    static final String PUMPABLE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Mountain\"},{\"id\":4,\"name\":\"Mountain\"},"
            + "{\"id\":5,\"name\":\"Hill Giant\"}],\"hand\":[{\"id\":6,\"name\":\"Titanic Growth\"},"
            + "{\"id\":7,\"name\":\"Shock\"}]},\"opponent\":{\"battlefield\":[{\"id\":8,\"name\":\"Grizzly Bears\"}]}}";

    /** Plan 4b-1: a trick cast before blocks makes a different block declaration, so a recorded block keyed on the
     *  unpumped one isn't applied there (the AI blocks): the simulated blocks after an early trick are the AI's. */
    @Test
    public void blockKeyChangesWithAPumpBeforeBlocks() {
        TurnRunner.AtChoice plain = atBlocks(PUMPABLE, walk(PUMPABLE, "pass", "attack Hill Giant", "pass"));
        List<Integer> path = new ArrayList<>(walk(PUMPABLE, "pass", "attack Hill Giant", "cast Titanic Growth"));
        TurnRunner.AtChoice pumped = atChoice(TurnRunner.run(pos(PUMPABLE), 1, path, Map.of(), true));
        // The target and payment take their first option; the Growth resolves, then both players pass.
        while (!pumped.choice().kind().equals("blocks")) {
            TurnRunner.AtChoice c = pumped;
            List<String> seen = new ArrayList<>();
            c.choice().options().forEach(o -> seen.add(text(c.view(), o.label())));
            path.add(seen.contains("pass") ? seen.indexOf("pass") : 0);
            pumped = atChoice(TurnRunner.run(pos(PUMPABLE), 1, path, Map.of(), true));
        }
        assertFalse(pumped.blockKey().equals(plain.blockKey()), "the pump changes the declaration");
        int giant = id(pumped.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(pumped.view(), "opponent", "battlefield", "Grizzly Bears");
        String ai = atChoice(TurnRunner.run(pos(PUMPABLE), 1, pumped.path(), Map.of())).view().getAsJsonArray("combat").toString();
        String onPlainKey = atChoice(TurnRunner.run(pos(PUMPABLE), 1, pumped.path(), override(plain.blockKey(), giant, bears)))
                .view().getAsJsonArray("combat").toString();
        String onPumpedKey = atChoice(TurnRunner.run(pos(PUMPABLE), 1, pumped.path(), override(pumped.blockKey(), giant, bears)))
                .view().getAsJsonArray("combat").toString();
        assertEquals(onPlainKey, ai);
        assertFalse(onPumpedKey.equals(ai), "the override keyed on the pumped declaration is applied");
    }

    @Test
    public void blockKeyKeepsCreatureLandAndOpponentTaps() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Dryad Arbor\",\"tapped\":%b},"
                + "{\"id\":2,\"name\":\"Mountain\",\"tapped\":%b}]},\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Forest\",\"tapped\":%b}]}}";
        java.util.function.Function<String, String> key = b -> {
            Games.Loaded l = Games.load(pos(b), 1);
            return View.blockKey(l, View.of(l));
        };
        String base = key.apply(String.format(board, false, false, false));
        assertEquals(key.apply(String.format(board, false, true, false)), base);
        assertFalse(key.apply(String.format(board, true, false, false)).equals(base), "a tapped land creature can't block or attack");
        assertFalse(key.apply(String.format(board, false, false, true)).equals(base), "the opponent's taps pay block costs");
    }

    @Test
    public void illegalOverrideRejects() {
        String board = String.format(GIANT_AND_SHOCK, ",\"tapped\":true");
        List<Integer> path = walk(board, "pass", "attack Hill Giant", "pass");
        TurnRunner.AtChoice at = atBlocks(board, path);
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        Map<String, JsonObject> o = override(at.blockKey(), giant, bears);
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
        // The assignment IDs are the reply's own view's, so it can be read without the run that made it.
        assertEquals(r.getAsJsonObject("state"), at.view());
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
        Map<String, JsonObject> o = override(at.blockKey(), wurm, bears.get(0), bears.get(1));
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
        Map<String, JsonObject> o = override(at.blockKey(), maw, bears);
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(board), 1, path, o));
        assertEquals(c.choice().kind(), "damage");
        Set<String> want = new HashSet<>();
        for (int n = 2; n <= 6; n++) want.add("{\"assign\":{\"" + bears + "\":" + n + ",\"opponent\":" + (6 - n) + "}}");
        assertEquals(labels(c.choice()), want);
    }

    /** Protector must be blocked if able; Shock in hand keeps a priority node after blocks. */
    static final String LURE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},"
            + "{\"id\":2,\"name\":\"Gaea's Protector\"},{\"id\":3,\"name\":\"Hill Giant\"}],\"hand\":[{\"id\":4,\"name\":\"Shock\"}]},"
            + "\"opponent\":{\"battlefield\":[{\"id\":5,\"name\":\"Grizzly Bears\"},{\"id\":6,\"name\":\"Llanowar Elves\"}]}}";

    /** Checked pair by pair against an empty combat, the lure would forbid either blocker the Giant. */
    @Test
    public void lureAttackerKeepsCrossBlocksLegal() {
        List<Integer> path = walk(LURE, "pass", "attack Gaea's Protector,Hill Giant", "pass");
        TurnRunner.AtChoice at = atBlocks(LURE, path);
        int protector = id(at.view(), "expert", "battlefield", "Gaea's Protector");
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        int elves = id(at.view(), "opponent", "battlefield", "Llanowar Elves");
        JsonObject cross = JsonParser.parseString("{\"blocks\":{\"" + protector + "\":[" + elves + "],\""
                + giant + "\":[" + bears + "]}}").getAsJsonObject();
        assertTrue(labels(at.choice()).contains(cross.toString()), labels(at.choice()).toString());
        assertFalse(labels(at.choice()).contains("{\"blocks\":{}}"), "the Protector must be blocked");
        TurnRunner.AtChoice after = atChoice(TurnRunner.run(pos(LURE), 1, path, Map.of(at.blockKey(), cross)));
        assertEquals(after.view().get("phase").getAsString(), "COMBAT_DECLARE_BLOCKERS");
        assertEquals(after.view().getAsJsonArray("combat").toString(), "[{\"attacker\":" + protector + ",\"blockers\":["
                + elves + "]},{\"attacker\":" + giant + ",\"blockers\":[" + bears + "]}]");
    }

    /** Forge asks for no blocks when nobody can block; the only assignment is still worth reporting. */
    @Test
    public void blocksCommandWithNoPossibleBlocker() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\",\"tapped\":true}]}}";
        JsonObject r = ServeTest.serve(request(board, walk(board, "attack Grizzly Bears")).toString()).get(0);
        assertTrue(r.get("ok").getAsBoolean(), r.toString());
        assertEquals(r.getAsJsonArray("assignments").toString(), "[{\"blocks\":{}}]");
        assertEquals(r.get("fingerprint").getAsString().length(), 64);
    }

    @Test
    public void blocksCommandReportsRejection() {
        String cavern = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":8,\"name\":\"Root Maze\"},{\"id\":9,\"name\":\"Root Maze\"}],\"hand\":[{\"id\":1,\"name\":\"Forest\"}]},\"opponent\":{}}";
        JsonObject r = ServeTest.serve(request(cavern, List.of(0)).toString()).get(0);
        assertEquals(r.get("error").getAsString(), "rejected");
        assertEquals(r.get("detail").getAsString(), "chooseSingleReplacementEffect");
    }

    @Test
    public void exertIsTheExpertsChoice() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Glory-Bound Initiate\"}]},\"opponent\":{}}";
        List<Integer> path = walk(board, "attack Glory-Bound Initiate");
        TurnRunner.AtChoice c = atChoice(TurnRunner.run(pos(board), 1, path));
        assertEquals(c.choice().kind(), "exert");
        int initiate = id(c.view(), "expert", "battlefield", "Glory-Bound Initiate");
        assertEquals(labels(c.choice()), Set.of("{\"cards\":[]}", "{\"cards\":[" + initiate + "]}"));
        path.add(1);
        TurnRunner.Outcome o = TurnRunner.run(pos(board), 1, path);
        while (o instanceof TurnRunner.AtChoice) { // any later yes/no: yes is option 0
            path.add(0);
            o = TurnRunner.run(pos(board), 1, path);
        }
        JsonObject end = atEnd(o);
        assertEquals(end.getAsJsonObject("opponent").get("life").getAsInt(), 16); // exerted: 4/4 lifelink
        assertEquals(end.getAsJsonObject("expert").get("life").getAsInt(), 24);
    }

    private static String propaganda(int forests) {
        StringBuilder b = new StringBuilder("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}");
        for (int i = 0; i < forests; i++) b.append(",{\"id\":").append(10 + i).append(",\"name\":\"Forest\"}");
        return b + "]},\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Propaganda\"}]}}";
    }

    /** From {@code path}, takes the first option at every choice but a confirm, answered {@code yes}; returns the end. */
    private static JsonObject finish(String board, List<Integer> path, boolean yes, List<String> kinds) {
        TurnRunner.Outcome o = TurnRunner.run(pos(board), 1, path);
        while (o instanceof TurnRunner.AtChoice c) {
            kinds.add(c.choice().kind());
            int pick = 0;
            for (int i = 0; i < c.choice().options().size(); i++) {
                JsonObject l = c.choice().options().get(i).label();
                if (c.choice().kind().equals("confirm") && l.get("yes").getAsBoolean() == yes) pick = i;
            }
            path.add(pick);
            o = TurnRunner.run(pos(board), 1, path);
        }
        return atEnd(o);
    }

    /** An attack tax is a yes/no for the attacker; yes pays through the usual mana payment, no removes the attacker. */
    @Test
    public void attackTaxIsAChoice() {
        String board = propaganda(2);
        assertEquals(atChoice(TurnRunner.run(pos(board), 1, walk(board, "attack Grizzly Bears"))).choice().kind(), "confirm");
        for (boolean yes : List.of(true, false)) {
            JsonObject end = finish(board, walk(board, "attack Grizzly Bears"), yes, new ArrayList<>());
            assertEquals(end.getAsJsonObject("opponent").get("life").getAsInt(), yes ? 18 : 20);
        }
    }

    /** Forge offers the attack (its validation doesn't price it), then removes an attacker whose tax can't be paid: no question. */
    @Test
    public void unpayableAttackTaxIsNoChoice() {
        String board = propaganda(1);
        List<String> kinds = new ArrayList<>();
        JsonObject end = finish(board, walk(board, "attack Grizzly Bears"), true, kinds);
        assertFalse(kinds.contains("confirm"), kinds.toString());
        assertEquals(end.getAsJsonObject("opponent").get("life").getAsInt(), 20);
    }

    /** "Can't attack unless you tap an untapped creature": Forge's AI would pick which, so the cost is named, before any yes. */
    @Test
    public void typedAttackCostRejectsBeforeAsking() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Hollow Warrior\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"},{\"id\":3,\"name\":\"Llanowar Elves\"}]},\"opponent\":{}}";
        assertEquals(TurnRunner.run(pos(board), 1, walk(board, "attack Hollow Warrior")), new TurnRunner.Rejected("cost:CostTapType"));
    }

    /** Forge's AI would pick the creature that taps for enlist, so the cost is named before the "who enlists" question. */
    @Test
    public void enlistRejectsWhenSomeoneCouldPay() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Balduvian Berserker\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"}]},\"opponent\":{}}";
        assertEquals(TurnRunner.run(pos(board), 1, walk(board, "attack Balduvian Berserker")), new TurnRunner.Rejected("cost:CostEnlist"));
    }

    /** Enlist with nobody to tap, or a typed cost with too few creatures, can't be paid: no rejection and no question. */
    @Test
    public void unpayableCombatCostsAreNoNode() {
        for (String name : List.of("Balduvian Berserker", "Hollow Warrior")) {
            String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"" + name + "\"}]},\"opponent\":{}}";
            TurnRunner.Outcome o = TurnRunner.run(pos(board), 1, walk(board, "attack " + name));
            assertFalse(o instanceof TurnRunner.Rejected, name + ": " + o);
            if (o instanceof TurnRunner.AtChoice c) assertFalse(c.choice().kind().equals("confirm"), name);
        }
    }

    /**
     * A block tax (Heat Wave: 1 life per nonblue blocker) is the defender's yes/no in a replay; no removes the
     * blocker. From the main phase, so Heat Wave's cumulative upkeep doesn't sacrifice it first.
     */
    @Test
    public void blockTaxIsAChoice() {
        String board = "{\"turn\":4,\"active\":\"opponent\",\"phase\":\"MAIN1\","
                + "\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"},{\"id\":3,\"name\":\"Heat Wave\"}],"
                + "\"library_count\":2}}";
        for (boolean yes : List.of(true, false)) {
            List<String> kinds = new ArrayList<>();
            List<JsonObject> w = ReplayTest.walk(board, "{\"expert\":[],\"opponent\":[]}", List.of(), r -> {
                String kind = r.get("kind").getAsString();
                kinds.add(kind);
                List<JsonObject> o = ReplayTest.options(r);
                for (int i = 0; i < o.size(); i++) {
                    JsonObject l = o.get(i);
                    if (kind.equals("attackers") && l.getAsJsonArray("attackers").size() == 1) return i;
                    if (kind.equals("blocks") && !l.toString().equals("{\"blocks\":{}}")) return i;
                    if (kind.equals("confirm") && l.get("yes").getAsBoolean() == yes) return i;
                }
                return 0;
            });
            assertTrue(kinds.contains("confirm"), kinds.toString());
            JsonObject expert = w.get(w.size() - 1).getAsJsonObject("state").getAsJsonObject("expert");
            assertEquals(expert.get("life").getAsInt(), yes ? 19 : 18);
        }
    }

    /** Every option of every node that carries a {@code blocks} key, as JSON text. */
    static List<String> blocksOf(JsonObject graph) {
        List<String> out = new ArrayList<>();
        for (JsonObject n : GraphTest.nodes(graph)) {
            for (JsonElement o : n.getAsJsonArray("options")) {
                if (o.getAsJsonObject().has("blocks")) out.add(o.getAsJsonObject().get("blocks").toString());
            }
        }
        return out;
    }

    @Test
    public void anAttackTheAiBlocksRecordsTheBlockOnItsEdge() {
        JsonObject g = GraphTest.build(attackBoard("Hill Giant", "Grizzly Bears"), 5000);
        assertEquals(g.get("status").getAsString(), "complete", g.get("reason").toString());
        JsonObject view = GraphTest.nodes(g).get(0).getAsJsonObject("state");
        int bears = id(view, "expert", "battlefield", "Grizzly Bears");
        int giant = id(view, "opponent", "battlefield", "Hill Giant");
        assertEquals(blocksOf(g), List.of("{\"" + bears + "\":[" + giant + "]}"));
    }

    @Test
    public void anOverrideIsRecordedAsDeclared() {
        String board = String.format(GIANT_AND_SHOCK, "");
        TurnRunner.AtChoice at = atBlocks(board, walk(board, "pass", "attack Hill Giant", "pass"));
        int giant = id(at.view(), "expert", "battlefield", "Hill Giant");
        int bears = id(at.view(), "opponent", "battlefield", "Grizzly Bears");
        JsonObject g = GraphBuilder.build(pos(board), 1, 5000, override(at.blockKey(), giant, bears));
        String declared = "{\"" + giant + "\":[" + bears + "]}";
        assertTrue(blocksOf(g).contains(declared), blocksOf(g).toString());
        assertFalse(blocksOf(GraphTest.build(board, 5000)).contains(declared), "the AI blocks differently");
    }

    @Test
    public void anAttackNothingCanBlockRecordsEveryAttackerUnblocked() {
        JsonObject g = GraphTest.build(attackBoard(null, "Grizzly Bears", "Hill Giant"), 5000);
        JsonObject view = GraphTest.nodes(g).get(0).getAsJsonObject("state");
        int bears = id(view, "expert", "battlefield", "Grizzly Bears");
        int giant = id(view, "expert", "battlefield", "Hill Giant");
        assertEquals(new HashSet<>(blocksOf(g)), Set.of("{\"" + bears + "\":[],\"" + giant + "\":[]}", "{\"" + bears + "\":[]}", "{\"" + giant + "\":[]}"));
    }

    /** A real second declaration inside one edge needs an extra combat with no choice between; the unit is pinned directly. */
    @Test
    public void twoDeclarationsInOneEdgeRejectTheRun() {
        Games.Loaded l = Games.load(pos(TWO_ATTACKERS), 1);
        TurnRunner.Firings f = new TurnRunner.Firings(l, new Chooser(List.of()));
        f.recordBlocks = true;
        forge.game.combat.Combat c = new forge.game.combat.Combat(l.expert());
        f.declared(c, true);
        f.declared(c, false);
        assertEquals(f.problem(), null, "the provisional record of the same combat is replaced");
        f.declared(c, true);
        assertEquals(f.problem(), "two_block_declarations");
    }

    @Test
    public void aPositionWithNoAttackRecordsNoBlocks() {
        assertEquals(blocksOf(GraphTest.build(RunnerTest.BEARS, 5000)), List.of());
    }
}
