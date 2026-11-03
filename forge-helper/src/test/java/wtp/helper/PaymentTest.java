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
import static wtp.helper.RunnerTest.run;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import forge.ai.ComputerUtilMana;
import forge.game.card.Card;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.testng.annotations.Test;

public class PaymentTest extends ForgeTest {
    static String battlefield(String hand, String... names) {
        StringBuilder bf = new StringBuilder();
        int id = 100;
        for (String n : names) {
            if (bf.length() > 0) bf.append(',');
            boolean token = n.startsWith("T:");
            bf.append("{\"id\":").append(id++).append(",\"name\":\"").append(token ? n.substring(2) : n).append('"')
                    .append(token ? ",\"token\":true" : "").append('}');
        }
        return "{\"turn\":3,\"expert\":{\"battlefield\":[" + bf + "],\"hand\":[" + hand + "]}}";
    }

    static final String BEARS_IN_HAND = "{\"id\":1,\"name\":\"Grizzly Bears\"}";

    /** Names of the expert's untapped permanents at the end of the turn. */
    static Set<String> untapped(JsonObject end) {
        Set<String> out = new HashSet<>();
        for (JsonElement e : zone(end, "expert", "battlefield")) {
            JsonObject c = e.getAsJsonObject();
            if (!c.get("tapped").getAsBoolean()) out.add(c.get("name").getAsString());
        }
        return out;
    }

    static List<String> names(JsonObject end, String zone) {
        List<String> out = new ArrayList<>();
        zone(end, "expert", zone).forEach(e -> out.add(e.getAsJsonObject().get("name").getAsString()));
        return out;
    }

    /** Index of the priority option acting on the named card. */
    static int optionFor(TurnRunner.AtChoice c, String name, String zone) {
        int id = RunnerTest.id(c.view(), "expert", zone, name);
        for (int i = 0; i < c.choice().options().size(); i++) {
            JsonObject l = c.choice().options().get(i).label();
            if (l.has("card") && l.get("card").getAsInt() == id) return i;
        }
        throw new AssertionError("no option for " + name + " in " + c.choice());
    }

    @Test
    public void identicalLandsGiveOnePayment() {
        JsonObject end = atEnd(run(battlefield(BEARS_IN_HAND, "Forest", "Forest"), 0));
        named(zone(end, "expert", "battlefield"), "Grizzly Bears");
    }

    @Test
    public void colorsLeftOpenAreDistinct() {
        String json = battlefield(BEARS_IN_HAND, "Forest", "Forest", "Mountain");
        TurnRunner.AtChoice pay = atChoice(run(json, 0));
        assertEquals(pay.choice().kind(), "payment");
        assertEquals(pay.choice().options().size(), 2);
        int forest = RunnerTest.id(pay.view(), "expert", "battlefield", "Forest");
        int mountain = RunnerTest.id(pay.view(), "expert", "battlefield", "Mountain");
        assertEquals(pay.choice().options().get(0).label().toString(), "{\"use\":[{\"card\":" + forest
                + ",\"ability\":\"{T}: Add {G}.\"},{\"card\":" + mountain + ",\"ability\":\"{T}: Add {R}.\"}]}");
        for (Choice.Option o : pay.choice().options()) {
            assertEquals(o.label().getAsJsonArray("use").size(), 2, o.label().toString());
        }
        Set<Set<String>> open = new HashSet<>();
        for (int i = 0; i < 2; i++) open.add(untapped(atEnd(run(json, 0, i))));
        assertEquals(open, Set.of(Set.of("Mountain", "Grizzly Bears"), Set.of("Forest", "Grizzly Bears")));
    }

    @Test
    public void unpayableSpellIsNotOffered() {
        JsonObject end = atEnd(run(battlefield(BEARS_IN_HAND, "Mountain")));
        named(zone(end, "expert", "hand"), "Grizzly Bears");
    }

    /**
     * Colour, not just amount: two Forests make enough mana for Shock but not {R}. The site and pipeline have no
     * colour logic of their own, so this is the only place an off-colour payment is ruled out. Bears in hand keeps a
     * priority choice at the root, so the absence of a Shock option is observable.
     */
    @Test
    public void offColorManaCannotPay() {
        String hand = BEARS_IN_HAND + ",{\"id\":2,\"name\":\"Shock\"}";
        TurnRunner.AtChoice forests = atChoice(run(battlefield(hand, "Forest", "Forest")));
        int shock = RunnerTest.id(forests.view(), "expert", "hand", "Shock");
        for (Choice.Option o : forests.choice().options()) {
            JsonObject l = o.label();
            assertFalse(l.has("card") && l.get("card").getAsInt() == shock, l.toString());
        }
        optionFor(atChoice(run(battlefield(hand, "Forest", "Mountain"))), "Shock", "hand");
    }

    @Test
    public void manaCreatureCountsAsSource() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":100,\"name\":\"Forest\"},"
                + "{\"id\":101,\"name\":\"Llanowar Elves\",\"sick\":false}],\"hand\":[" + BEARS_IN_HAND + "]}}";
        JsonObject end = atEnd(run(json, 0));
        assertEquals(untapped(end), Set.of("Grizzly Bears"));
    }

    @Test
    public void treasureOrLandIsAChoice() {
        String json = battlefield(BEARS_IN_HAND, "Forest", "Forest", "T:c_a_treasure_sac");
        TurnRunner.AtChoice pay = atChoice(run(json, 0));
        assertEquals(pay.choice().kind(), "payment");
        assertEquals(pay.choice().options().size(), 2);
        Set<List<String>> ends = new HashSet<>();
        for (int i = 0; i < 2; i++) {
            JsonObject end = atEnd(run(json, 0, i));
            List<String> bf = names(end, "battlefield");
            bf.sort(null);
            ends.add(bf);
            if (bf.contains("Treasure Token")) assertEquals(untapped(end), Set.of("Treasure Token", "Grizzly Bears"));
            else assertEquals(untapped(end), Set.of("Forest", "Grizzly Bears"));
        }
        assertEquals(ends.size(), 2, ends.toString());
    }

    @Test
    public void filterPaysItsOwnCostFromTheRest() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":100,\"name\":\"Plains\"},"
                + "{\"id\":101,\"name\":\"Darkwater Catacombs\"}],\"hand\":[{\"id\":1,\"name\":\"Agony Warp\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        TurnRunner.AtChoice root = atChoice(run(json));
        int warp = optionFor(root, "Agony Warp", "hand");

        Games.Loaded l = Games.load(pos(json), 1);
        Card card = l.expert().getCardsIn(ZoneType.Hand).get(0);
        SpellAbility sa = card.getFirstSpellAbility();
        sa.setActivatingPlayer(l.expert());
        var cost = ComputerUtilMana.calculateManaCost(sa.getPayCosts(), sa, l.expert(), true, 0, false);
        List<ManaPayments.Payment> options = ManaPayments.options(l.expert(), cost, sa);
        assertEquals(options.size(), 1);
        List<String> used = new ArrayList<>();
        options.get(0).acts().forEach(a -> used.add(a.card().getName()));
        assertEquals(used, List.of("Plains", "Darkwater Catacombs"), "the Plains is activated first, to pay the filter");
        assertEquals(options.get(0).left(), List.of());

        JsonObject end = atEnd(run(json, warp));
        named(zone(end, "expert", "graveyard"), "Agony Warp");
        assertTrue(zone(end, "opponent", "battlefield").isEmpty(), "the Bears died");
        assertEquals(untapped(end), Set.of());
    }

    /**
     * Painful Truths counts the colors spent on it. The Catacombs' {1} can take the W or the R, so the spell
     * gets R U B or W U B: same pool left, different mana spent, two positions.
     */
    @Test
    public void filterSplitsAreDistinctWhenTheSpellCountsSpentMana() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":100,\"name\":\"Plains\"},"
                + "{\"id\":101,\"name\":\"Mountain\"},{\"id\":102,\"name\":\"Darkwater Catacombs\"}],"
                + "\"hand\":[{\"id\":1,\"name\":\"Painful Truths\"}]}}";
        Games.Loaded l = Games.load(pos(json), 1);
        SpellAbility sa = l.expert().getCardsIn(ZoneType.Hand).get(0).getFirstSpellAbility();
        sa.setActivatingPlayer(l.expert());
        var cost = ComputerUtilMana.calculateManaCost(sa.getPayCosts(), sa, l.expert(), true, 0, false);
        Set<String> spends = new HashSet<>();
        for (ManaPayments.Payment p : ManaPayments.options(l.expert(), cost, sa)) {
            assertEquals(p.left(), List.of());
            spends.add(ManaPayments.label(p, sa).get("spend").toString());
        }
        assertEquals(spends, Set.of("[\"W\",\"U\",\"B\"]", "[\"U\",\"B\",\"R\"]"));

        int truths = optionFor(atChoice(run(json)), "Painful Truths", "hand");
        TurnRunner.AtChoice pay = atChoice(run(json, truths));
        assertEquals(pay.choice().options().size(), 2);
        for (int i = 0; i < 2; i++) {
            TurnRunner.Outcome o = run(json, truths, i);
            assertFalse(o instanceof TurnRunner.Rejected, o.toString());
        }
    }

    /** A painland's {C} costs nothing; its colored mana costs 1 life, so the two are different payments. */
    @Test
    public void painlandColorlessOrColoredIsAChoice() {
        String json = battlefield(BEARS_IN_HAND, "Forest", "Adarkar Wastes");
        TurnRunner.AtChoice pay = atChoice(run(json, 0));
        assertEquals(pay.choice().kind(), "payment");
        assertEquals(pay.choice().options().size(), 2, pay.choice().toString());
        Set<Integer> lives = new HashSet<>();
        for (int i = 0; i < 2; i++) lives.add(atEnd(run(json, 0, i)).getAsJsonObject("expert").get("life").getAsInt());
        assertEquals(lives, Set.of(20, 19));
    }

    /** Ruling 4: Millstone costs {2}, so the Altar's mana is actually needed to cast it. */
    @Test
    public void repeatableManaAbilityIsUnsupported() {
        String json = battlefield("{\"id\":1,\"name\":\"Millstone\"}", "Ashnod's Altar", "Grizzly Bears");
        assertEquals(run(json), new TurnRunner.Rejected("mana_source"));
    }

    /** Activated abilities pay through the same choice as spells. */
    @Test
    public void activatedAbilityPaymentIsAChoice() {
        String json = battlefield("", "Millstone", "Forest", "Mountain", "Island");
        TurnRunner.AtChoice root = atChoice(run(json));
        int mill = optionFor(root, "Millstone", "battlefield");
        TurnRunner.AtChoice targets = atChoice(run(json, mill));
        assertEquals(targets.choice().kind(), "targets");
        TurnRunner.AtChoice pay = atChoice(run(json, mill, 0));
        assertEquals(pay.choice().kind(), "payment");
        assertEquals(pay.choice().options().size(), 3);
    }

    /** The ability's own {T} takes Gavony Township, so the Township can't also make mana for it. */
    @Test
    public void abilityCannotTapItsOwnSourceForMana() {
        String json = battlefield("", "Gavony Township", "Forest", "Forest", "Plains", "Plains");
        TurnRunner.AtChoice root = atChoice(run(json));
        int township = optionFor(root, "Gavony Township", "battlefield");
        JsonObject end = atEnd(run(json, township));
        assertEquals(untapped(end), Set.of());
    }

    /** A filter's second mana floats; it is part of the position until the step ends, and it can be spent. */
    @Test
    public void leftoverManaFloatsAndCanBeSpent() {
        String json = battlefield("{\"id\":1,\"name\":\"Spectral Sailor\"},{\"id\":2,\"name\":\"Vampire Lacerator\"}",
                "Island", "Plains", "Darkwater Catacombs");
        TurnRunner.AtChoice root = atChoice(run(json));
        int sailor = optionFor(root, "Spectral Sailor", "hand");
        TurnRunner.AtChoice pay = atChoice(run(json, sailor));
        assertEquals(pay.choice().kind(), "payment");
        Set<String> floats = new HashSet<>();
        int floating = -1;
        for (int i = 0; i < pay.choice().options().size(); i++) {
            JsonObject l = pay.choice().options().get(i).label();
            floats.add(l.has("float") ? l.get("float").toString() : "[]");
            if (l.has("float")) floating = i;
        }
        assertEquals(floats, Set.of("[]", "[\"B\"]"));
        TurnRunner.AtChoice after = atChoice(run(json, sailor, floating));
        assertEquals(after.view().getAsJsonObject("expert").get("pool").toString(), "[\"B\"]");
        JsonObject drained = after.view().deepCopy();
        drained.getAsJsonObject("expert").add("pool", new JsonArray());
        assertFalse(View.fingerprint(drained).equals(View.fingerprint(after.view())), "floating mana is part of the position");
        int lacerator = optionFor(after, "Vampire Lacerator", "hand");
        TurnRunner.Outcome o = run(json, sailor, floating, lacerator);
        while (o instanceof TurnRunner.AtChoice c) {
            List<Integer> path = new ArrayList<>(c.path());
            path.add(c.choice().options().size() - 1); // pass
            o = TurnRunner.run(pos(json), 1, path);
        }
        JsonObject end = atEnd(o);
        named(zone(end, "expert", "battlefield"), "Vampire Lacerator");
        assertEquals(end.getAsJsonObject("expert").get("pool").toString(), "[]");
        assertFalse(untapped(end).contains("Plains"));
    }
}
