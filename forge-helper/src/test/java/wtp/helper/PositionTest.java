// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertNotEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import forge.game.card.Card;
import forge.game.combat.CombatUtil;
import forge.game.zone.ZoneType;
import java.util.List;
import java.util.Set;
import org.testng.annotations.Test;

public class PositionTest extends ForgeTest {
    /** A player at 0 life is dead and leaves Forge's player list, so fixtures that omit life get 20. */
    static Position pos(String json) {
        JsonObject o = JsonParser.parseString(json).getAsJsonObject();
        for (String who : List.of("expert", "opponent")) {
            if (!o.has(who)) o.add(who, new JsonObject());
            if (!o.getAsJsonObject(who).has("life")) o.getAsJsonObject(who).addProperty("life", 20);
        }
        return Position.fromJson(o);
    }

    static final String BASE =
            "{\"turn\":3,\"expert\":{\"life\":20,\"lands_played\":1,"
                    + "\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":true},"
                    + "{\"id\":2,\"name\":\"Grizzly Bears\",\"sick\":true,\"counters\":{\"P1P1\":1},\"damage\":1}],"
                    + "\"hand\":[{\"id\":3,\"name\":\"Hill Giant\"}],"
                    + "\"library\":[{\"id\":4,\"name\":\"Opt\"},{\"id\":5,\"name\":\"Shock\"}]},"
                    + "\"opponent\":{\"life\":7,\"hand_count\":2,\"library_count\":5}}";

    static JsonArray zone(JsonObject view, String who, String zone) {
        return view.getAsJsonObject(who).getAsJsonArray(zone);
    }

    static JsonObject named(JsonArray zone, String name) {
        for (var e : zone) if (e.getAsJsonObject().get("name").getAsString().equals(name)) return e.getAsJsonObject();
        throw new AssertionError("no " + name);
    }

    static String fp(String json) {
        return View.fingerprint(View.of(Games.load(pos(json), 1)));
    }

    @Test
    public void roundTripKeepsEveryField() {
        JsonObject v = View.of(Games.load(pos(BASE), 1));
        assertEquals(v.get("turn").getAsInt(), 3);
        assertEquals(v.get("phase").getAsString(), "MAIN1");
        assertEquals(v.get("active").getAsString(), "expert");
        assertEquals(v.getAsJsonObject("expert").get("life").getAsInt(), 20);
        assertEquals(v.getAsJsonObject("expert").get("lands_played").getAsInt(), 1);
        assertEquals(v.getAsJsonObject("opponent").get("life").getAsInt(), 7);
        JsonObject forest = named(zone(v, "expert", "battlefield"), "Forest");
        assertTrue(forest.get("tapped").getAsBoolean());
        JsonObject bears = named(zone(v, "expert", "battlefield"), "Grizzly Bears");
        assertTrue(bears.get("sick").getAsBoolean());
        assertEquals(bears.getAsJsonObject("counters").get("P1P1").getAsInt(), 1);
        assertEquals(bears.get("power").getAsInt(), 3);
        assertEquals(bears.get("toughness").getAsInt(), 3);
        assertEquals(bears.get("damage").getAsInt(), 1);
        assertEquals(named(zone(v, "expert", "hand"), "Hill Giant").get("name").getAsString(), "Hill Giant");
        JsonArray lib = zone(v, "expert", "library");
        assertEquals(lib.get(0).getAsJsonObject().get("name").getAsString(), "Opt");
        assertEquals(lib.get(1).getAsJsonObject().get("name").getAsString(), "Shock");
        JsonArray oppHand = zone(v, "opponent", "hand");
        assertEquals(oppHand.size(), 2);
        for (var c : oppHand) assertTrue(c.getAsJsonObject().get("hidden").getAsBoolean());
        assertEquals(zone(v, "opponent", "library").size(), 5);
        assertEquals(v.getAsJsonArray("combat").size(), 0);
        assertEquals(v.getAsJsonArray("stack").size(), 0);
    }

    /** Card-Forge's script for Bard's Company said 4/3 until upstream commit 2f90918a90; the printed
     * card is 2/3. A pipeline running on an unpatched checkout would simulate every combat wrongly. */
    @Test
    public void bardsCompanyIsTwoThreeAndPumpsOthersOnly() {
        String json = "{\"turn\":3,\"expert\":{\"life\":20,"
                + "\"battlefield\":[{\"id\":1,\"name\":\"Bard's Company\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"}]},"
                + "\"opponent\":{\"life\":20,\"hand_count\":0,\"library_count\":0}}";
        JsonArray bf = zone(View.of(Games.load(pos(json), 1)), "expert", "battlefield");
        JsonObject bard = named(bf, "Bard's Company");
        assertEquals(bard.get("power").getAsInt(), 2);
        assertEquals(bard.get("toughness").getAsInt(), 3);
        assertEquals(named(bf, "Grizzly Bears").get("power").getAsInt(), 3);
        assertEquals(named(bf, "Grizzly Bears").get("toughness").getAsInt(), 3);
    }

    @Test
    public void placeholdersFollowListedCards() {
        Games.Loaded l = Games.load(
                pos("{\"turn\":1,\"expert\":{\"life\":20},\"opponent\":{\"life\":20,\"hand\":[{\"id\":1,\"name\":\"Shock\"}],\"hand_count\":1}}"), 1);
        JsonArray hand = zone(View.of(l), "opponent", "hand");
        assertEquals(hand.get(0).getAsJsonObject().get("name").getAsString(), "Shock");
        assertTrue(hand.get(1).getAsJsonObject().get("hidden").getAsBoolean());
        assertEquals(l.hiddenIds().size(), 1);
    }

    @Test
    public void stateLinesUseForgeFormat() {
        List<String> lines = pos(BASE).toStateLines();
        assertTrue(lines.contains("turn=3"));
        assertTrue(lines.contains("activeplayer=p0"));
        assertTrue(lines.contains("p1life=7"));
        assertTrue(lines.contains("p0battlefield=Forest|Id:1|Tapped;Grizzly Bears|Id:2|SummonSick|Counters:P1P1=1|Damage:1"));
        assertTrue(lines.contains("p1hand=Wastes;Wastes"));
    }

    @Test
    public void unknownCardIsAnError() {
        List<JsonObject> out = ServeTest.serve(
                "{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"opponent\":{\"life\":5},\"expert\":{\"life\":20,\"hand\":[{\"id\":1,\"name\":\"Not A Real Card\"}]}}}");
        assertEquals(out.get(0).get("error").getAsString(), "unknown_card");
        assertEquals(out.get(0).get("detail").getAsString(), "Not A Real Card");
    }

    @Test
    public void checkCardsListsMissing() {
        List<JsonObject> out = ServeTest.serve(
                "{\"id\":1,\"cmd\":\"check_cards\",\"names\":[\"Grizzly Bears\",\"Not A Real Card\"]}");
        JsonArray missing = out.get(0).getAsJsonArray("missing");
        assertEquals(missing.size(), 1);
        assertEquals(missing.get(0).getAsString(), "Not A Real Card");
    }

    @Test
    public void loadCommandReturnsStateAndFingerprint() {
        List<JsonObject> out = ServeTest.serve("{\"id\":1,\"cmd\":\"load\",\"position\":" + BASE + "}");
        assertTrue(out.get(0).get("ok").getAsBoolean());
        assertEquals(out.get(0).getAsJsonObject("state").get("turn").getAsInt(), 3);
        assertEquals(out.get(0).get("fingerprint").getAsString().length(), 64);
    }

    @Test
    public void auraAttachmentSurvivesLoad() {
        Games.Loaded l = Games.load(pos("{\"turn\":3,\"expert\":{\"life\":20,\"battlefield\":["
                + "{\"id\":1,\"name\":\"Grizzly Bears\"},{\"id\":2,\"name\":\"Pacifism\",\"attached_to\":1}]}}"), 1);
        Card bears = l.expert().getCardsIn(ZoneType.Battlefield).stream()
                .filter(c -> c.getName().equals("Grizzly Bears")).findFirst().orElseThrow();
        assertFalse(CombatUtil.canAttack(bears));
        JsonObject aura = named(zone(View.of(l), "expert", "battlefield"), "Pacifism");
        assertEquals(aura.get("attached_to").getAsInt(), bears.getId());
    }

    @Test
    public void fingerprintIgnoresIdsAndOrder() {
        String a = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Island\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Shock\"},{\"id\":4,\"name\":\"Opt\"}]}}";
        String b = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":9,\"name\":\"Island\"},{\"id\":7,\"name\":\"Forest\"}],"
                + "\"hand\":[{\"id\":6,\"name\":\"Opt\"},{\"id\":5,\"name\":\"Shock\"}]}}";
        assertEquals(fp(a), fp(b));
    }

    @Test
    public void fingerprintKeepsLibraryOrder() {
        String a = "{\"turn\":2,\"expert\":{\"life\":20,\"library\":[{\"id\":1,\"name\":\"Opt\"},{\"id\":2,\"name\":\"Shock\"}]}}";
        String b = "{\"turn\":2,\"expert\":{\"life\":20,\"library\":[{\"id\":1,\"name\":\"Shock\"},{\"id\":2,\"name\":\"Opt\"}]}}";
        assertNotEquals(fp(a), fp(b));
    }

    @Test
    public void fingerprintSeesState() {
        String base = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"}]}}";
        String tapped = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":true},{\"id\":2,\"name\":\"Forest\"}]}}";
        String counter = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"counters\":{\"P1P1\":1}},{\"id\":2,\"name\":\"Forest\"}]}}";
        String hidden = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"}]},\"opponent\":{\"life\":20,\"hand_count\":1}}";
        assertNotEquals(fp(base), fp(tapped));
        assertNotEquals(fp(base), fp(counter));
        assertNotEquals(fp(base), fp(hidden));
    }

    @Test
    public void fingerprintSeesAttachmentHost() {
        String onBears = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Grizzly Bears\"},"
                + "{\"id\":2,\"name\":\"Hill Giant\"},{\"id\":3,\"name\":\"Pacifism\",\"attached_to\":1}]}}";
        String onGiant = onBears.replace("\"attached_to\":1", "\"attached_to\":2");
        assertNotEquals(fp(onBears), fp(onGiant));
    }

    @Test
    public void treasureTokenLoadsByScriptName() {
        JsonObject v = View.of(Games.load(pos("{\"turn\":2,\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"c_a_treasure_sac\",\"token\":true,\"tapped\":true}]}}"), 1));
        JsonObject t = zone(v, "expert", "battlefield").get(0).getAsJsonObject();
        assertEquals(t.get("name").getAsString(), "Treasure Token");
        assertTrue(t.get("token").getAsBoolean());
        assertTrue(t.get("tapped").getAsBoolean());
    }

    @Test
    public void tokenWithCountersLoads() {
        JsonObject v = View.of(Games.load(pos("{\"turn\":2,\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"b_0_0_orc_army\",\"token\":true,\"counters\":{\"P1P1\":2}}]}}"), 1));
        assertEquals(zone(v, "expert", "battlefield").get(0).getAsJsonObject().get("power").getAsInt(), 2);
    }

    @Test
    public void unknownTokenIsAnError() {
        List<JsonObject> out = ServeTest.serve("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"opponent\":{\"life\":5},\"expert\":"
                + "{\"life\":5,\"battlefield\":[{\"id\":1,\"name\":\"no_such_token\",\"token\":true}]}}}");
        assertEquals(out.get(0).get("error").getAsString(), "unknown_card");
        assertEquals(out.get(0).get("detail").getAsString(), "no_such_token");
    }

    @Test
    public void checkCardsListsMissingTokens() {
        List<JsonObject> out = ServeTest.serve("{\"id\":1,\"cmd\":\"check_cards\",\"names\":[\"Grizzly Bears\"],"
                + "\"tokens\":[\"c_a_treasure_sac\",\"no_such_token\"]}");
        JsonArray missing = out.get(0).getAsJsonArray("missing");
        assertEquals(missing.size(), 1);
        assertEquals(missing.get(0).getAsString(), "no_such_token");
    }

    // Hand-built views: load always starts at MAIN1 with no combat, so these are the only way to reach
    // the stack and combat canonicalization.
    static JsonObject card(int id, String name) {
        JsonObject c = new JsonObject();
        c.addProperty("id", id);
        c.addProperty("name", name);
        return c;
    }

    static JsonArray ids(int... ids) {
        JsonArray a = new JsonArray();
        for (int i : ids) a.add(i);
        return a;
    }

    static JsonObject fight(int attacker, int... blockers) {
        JsonObject f = new JsonObject();
        f.addProperty("attacker", attacker);
        f.add("blockers", ids(blockers));
        return f;
    }

    static String viewFp(JsonArray combat, JsonArray stack) {
        return View.fingerprint(view(combat, stack));
    }

    static JsonObject view(JsonArray combat, JsonArray stack) {
        JsonObject v = new JsonObject();
        v.addProperty("turn", 2);
        v.addProperty("phase", "COMBAT_DECLARE_BLOCKERS");
        v.addProperty("active", "expert");
        for (String who : List.of("expert", "opponent")) {
            JsonObject p = new JsonObject();
            p.addProperty("life", 20);
            p.addProperty("lands_played", 0);
            for (String z : List.of("hand", "battlefield", "graveyard", "exile", "library")) p.add(z, new JsonArray());
            v.add(who, p);
        }
        JsonArray bf = v.getAsJsonObject("expert").getAsJsonArray("battlefield");
        bf.add(card(1, "Grizzly Bears"));
        bf.add(card(2, "Grizzly Bears"));
        bf.add(card(3, "Hill Giant"));
        JsonArray obf = v.getAsJsonObject("opponent").getAsJsonArray("battlefield");
        obf.add(card(4, "Runeclaw Bear"));
        obf.add(card(5, "Hill Giant"));
        v.add("combat", combat);
        v.add("stack", stack);
        return v;
    }

    static JsonObject targeting(JsonObject spell, JsonElement... targets) {
        JsonArray a = new JsonArray();
        for (JsonElement t : targets) a.add(t);
        spell.add("targets", a);
        return spell;
    }

    /** The expert's effect card (Forge's way of doing "until end of turn" rules) affecting the given card. */
    static JsonObject effectOn(JsonObject view, int affected) {
        JsonObject e = card(50, "Awe Struck");
        e.add("text", new JsonArray());
        e.get("text").getAsJsonArray().add("The next time the targeted creature would deal damage this turn, prevent that damage.");
        e.add("affects", ids(affected));
        JsonArray command = new JsonArray();
        command.add(e);
        view.getAsJsonObject("expert").add("command", command);
        return view;
    }

    static JsonObject withKeyword(JsonObject view, int id, String keyword) {
        for (JsonElement c : view.getAsJsonObject("expert").getAsJsonArray("battlefield")) {
            if (c.getAsJsonObject().get("id").getAsInt() == id) c.getAsJsonObject().add("keywords", arr(keyword));
        }
        return view;
    }

    static JsonArray arr(String... ss) {
        JsonArray a = new JsonArray();
        for (String s : ss) a.add(s);
        return a;
    }

    /** Critical review finding: Jump on the Bears and Jump on the Giant were one position. */
    @Test
    public void fingerprintSeesKeywordsEffectsAndStackTargets() {
        JsonArray none = new JsonArray();
        assertNotEquals(View.fingerprint(withKeyword(view(none, none), 1, "Flying")),
                View.fingerprint(withKeyword(view(none, none), 3, "Flying")));
        assertEquals(View.fingerprint(withKeyword(view(none, none), 1, "Flying")),
                View.fingerprint(withKeyword(view(none, none), 2, "Flying")));
        assertNotEquals(View.fingerprint(effectOn(view(none, none), 1)), View.fingerprint(effectOn(view(none, none), 3)));
        assertEquals(View.fingerprint(effectOn(view(none, none), 1)), View.fingerprint(effectOn(view(none, none), 2)));
        JsonPrimitive bear = new JsonPrimitive(4);
        JsonPrimitive giant = new JsonPrimitive(5);
        assertNotEquals(viewFp(none, arr(targeting(spell(8, "Shock"), bear))), viewFp(none, arr(targeting(spell(8, "Shock"), giant))));
        assertNotEquals(viewFp(none, arr(targeting(spell(8, "Shock"), bear))),
                viewFp(none, arr(targeting(spell(8, "Shock"), new JsonPrimitive("opponent")))));
    }

    /** Which host holds which card lives only in a card's extra; unseen by the view, the two would merge. */
    @Test
    public void exiledWithLinkIsInTheView() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Oblivion Ring\"},"
                + "{\"id\":2,\"name\":\"Journey to Nowhere\"}]},\"opponent\":{\"exile\":["
                + "{\"id\":3,\"name\":\"Grizzly Bears\",\"extra\":\"|ExiledWith:%d\"},"
                + "{\"id\":4,\"name\":\"Hill Giant\",\"extra\":\"|ExiledWith:%d\"},{\"id\":5,\"name\":\"Opt\"}]}}";
        Games.Loaded a = Games.load(pos(String.format(board, 1, 2)), 1);
        Games.Loaded b = Games.load(pos(String.format(board, 2, 1)), 1);
        JsonObject va = View.of(a);
        assertNotEquals(View.mergeKey(a, va), View.mergeKey(b, View.of(b)));
        assertFalse(named(zone(va, "opponent", "exile"), "Opt").has("exiled_with"), "absent when there is no link");
    }

    /** Each pair differs only in state GameState keeps in a card's extra (a choice made as it entered, a link). */
    @org.testng.annotations.DataProvider
    static Object[][] extraOnly() {
        return new Object[][] {
            {"|ChosenType:Elf", "|ChosenType:Goblin"},
            {"|ChosenColor:red", "|ChosenColor:blue"},
            {"|NamedCard:Shock", "|NamedCard:Opt"},
            {"|RememberedCards:2", "|RememberedCards:1"},
            {"|Imprinting:2", "|Imprinting:1"},
            {"|ChosenCards:2", "|ChosenCards:1"},
        };
    }

    @Test(dataProvider = "extraOnly")
    public void extraOnlyStateChangesTheFingerprint(String x, String y) {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Metallic Mimic\",\"extra\":\"%s\"},"
                + "{\"id\":2,\"name\":\"Grizzly Bears\"}]}}";
        assertNotEquals(fp(String.format(board, x)), fp(String.format(board, y)));
    }

    /** A face-down exiled card is state too; its link and flag show even when its identity is hidden. */
    @Test
    public void hiddenExiledCardShowsItsLinkAndFace() {
        String board = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Oblivion Ring\"}]},"
                + "\"opponent\":{\"exile\":[{\"id\":3,\"hidden\":true,\"extra\":\"|ExiledWith:1|FaceDown\"}]}}";
        JsonObject c = zone(View.of(Games.load(pos(board), 1)), "opponent", "exile").get(0).getAsJsonObject();
        assertTrue(c.get("face_down").getAsBoolean(), c.toString());
        assertTrue(c.has("exiled_with"), c.toString());
    }

    /** A trigger, an activated ability and a copy of the same card with the same targets resolve differently, so they never merge. */
    @Test
    public void stackItemKindsAreDifferentPositions() {
        JsonArray none = new JsonArray();
        java.util.Set<String> fps = new java.util.HashSet<>();
        for (String flag : new String[] {null, "trigger", "ability", "copy"}) {
            JsonObject item = spell(8, "Shock");
            if (flag != null) item.addProperty(flag, true);
            fps.add(viewFp(none, arr(item)));
        }
        assertEquals(fps.size(), 4);
    }

    /**
     * A copied spell keeps the original's name, so only `copy` tells them apart. The helper refuses every copy a game can
     * make (storm and the like: orderAndPlaySimultaneousSa; Twincast: stack_targets), so the copy is made by hand, as
     * Forge's CopySpellAbilityEffect does.
     */
    @Test
    public void aCopiedSpellIsMarked() {
        Games.Loaded l = Games.load(pos("{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Shock\"}]},\"opponent\":{}}"), 1);
        forge.game.card.Card shock = l.expert().getCardsIn(forge.game.zone.ZoneType.Hand).get(0);
        forge.game.spellability.SpellAbility sa = shock.getSpells().get(0);
        sa.setActivatingPlayer(l.expert());
        l.game().getStack().add(forge.game.card.CardFactory.copySpellAbilityAndPossiblyHost(sa, sa, l.expert()));
        JsonObject item = View.of(l).getAsJsonArray("stack").get(0).getAsJsonObject();
        assertEquals(item.get("name").getAsString(), "Shock");
        assertTrue(item.get("copy").getAsBoolean(), item.toString());
        assertFalse(item.has("trigger") || item.has("ability"), item.toString());
    }

    /** Pins the canonical form: a change here changes every stored fingerprint and block override key. */
    @Test
    public void goldenFingerprint() {
        JsonObject v = effectOn(withKeyword(view(arr(fight(3, 5)),
                arr(targeting(spell(8, "Shock"), new JsonPrimitive(4)))), 1, "Flying"), 2);
        v.getAsJsonObject("expert").add("pool", arr("R"));
        named(zone(v, "expert", "battlefield"), "Hill Giant").add("abilities", arr("{T}: Hill Giant deals 1 damage to any target."));
        assertEquals(View.fingerprint(v), "9e451e8426dba794ed9c87cc2371fccdcb2e997cf952c6be3453a06551b74d2b");
    }

    /** A Treasure that lost its mana ability, or a Sword its bonus, must not look like the real one. */
    @Test
    public void viewShowsAbilities() {
        JsonObject v = View.of(Games.load(pos("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Short Sword\"},"
                + "{\"id\":2,\"name\":\"c_a_treasure_sac\",\"token\":true}]},\"opponent\":{\"hand_count\":1}}"), 1));
        String sword = named(zone(v, "expert", "battlefield"), "Short Sword").getAsJsonArray("abilities").toString();
        assertTrue(sword.contains("Equipped creature gets +1/+1.") && sword.contains("Equip"), sword);
        String treasure = named(zone(v, "expert", "battlefield"), "Treasure Token").getAsJsonArray("abilities").toString();
        assertTrue(treasure.contains("Sacrifice"), treasure);
        assertFalse(zone(v, "opponent", "hand").get(0).getAsJsonObject().has("abilities"));
    }

    static JsonArray arr(JsonObject... os) {
        JsonArray a = new JsonArray();
        for (JsonObject o : os) a.add(o);
        return a;
    }

    static JsonObject spell(int id, String name) {
        JsonObject s = card(id, name);
        s.addProperty("controller", "expert");
        return s;
    }

    @Test
    public void fingerprintCombatIsOrderFree() {
        assertEquals(
                viewFp(arr(fight(1, 4, 5)), new JsonArray()), viewFp(arr(fight(1, 5, 4)), new JsonArray()));
        assertEquals(
                viewFp(arr(fight(1, 4), fight(3)), new JsonArray()),
                viewFp(arr(fight(3), fight(1, 4)), new JsonArray()));
    }

    @Test
    public void fingerprintCombatAssignmentMatters() {
        String blocked = viewFp(arr(fight(1, 4), fight(2)), new JsonArray());
        assertNotEquals(blocked, viewFp(arr(fight(1), fight(2)), new JsonArray()));
        assertNotEquals(blocked, viewFp(arr(fight(1, 4), fight(2, 5)), new JsonArray()));
        // Identical Bears: which of the two is blocked is not a difference.
        assertEquals(blocked, viewFp(arr(fight(1), fight(2, 4)), new JsonArray()));
    }

    @Test
    public void fingerprintStackOrderMatters() {
        String ab = viewFp(new JsonArray(), arr(spell(8, "Shock"), spell(9, "Opt")));
        assertNotEquals(ab, viewFp(new JsonArray(), arr(spell(8, "Opt"), spell(9, "Shock"))));
        assertNotEquals(ab, viewFp(new JsonArray(), arr(spell(8, "Shock"))));
        assertEquals(ab, viewFp(new JsonArray(), arr(spell(18, "Shock"), spell(19, "Opt"))));
    }

    static String error(String line) {
        JsonObject r = ServeTest.serve(line).get(0);
        assertEquals(r.get("error").getAsString(), "bad_request");
        return r.get("detail").getAsString();
    }

    @Test
    public void malformedRequestsAreBadRequests() {
        assertTrue(error("{\"id\":1,\"cmd\":\"load\"}").contains("position"));
        assertTrue(error("{\"id\":1,\"cmd\":\"check_cards\"}").contains("names"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"opponent\":{\"life\":5}}}")
                .contains("expert"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"expert\":{\"life\":5}}}")
                .contains("opponent"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"expert\":{},\"opponent\":{\"life\":5}}}")
                .contains("life"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"expert\":{\"life\":0},\"opponent\":{\"life\":5}}}")
                .contains("life"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"expert\":{\"life\":5,"
                        + "\"hand\":[{\"name\":\"Shock\"}]},\"opponent\":{\"life\":5}}}")
                .contains("id"));
    }

    @Test
    public void empowerIsOneWordBecauseItBuildsAScript() {
        // Games.empower writes the type into an ability script, so anything but a type name could inject script text.
        String board = "{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":1,\"expert\":{\"life\":5,\"battlefield\":"
                + "[{\"id\":9,\"token\":true,\"empower\":\"%s\"}]},\"opponent\":{\"life\":5}}}";
        assertTrue(error(String.format(board, "Jace | SubAbility$ X")).contains("empower"));
    }

    static final String BEAST_IN_EXILE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"},{\"id\":3,\"name\":\"Forest\"}],"
            + "\"exile\":[{\"id\":4,\"name\":\"Lovestruck Beast\"%s}]}}";

    @Test
    public void onAdventureCardIsCastableFromExile() {
        JsonObject root = GraphTest.nodes(GraphTest.build(String.format(BEAST_IN_EXILE, ",\"on_adventure\":true"), 5000)).get(0);
        assertEquals(GraphTest.castFaces(root), Set.of("Lovestruck Beast"));
        JsonObject plain = GraphTest.nodes(GraphTest.build(String.format(BEAST_IN_EXILE, ""), 5000)).get(0);
        assertTrue(GraphTest.castFaces(plain).isEmpty());
    }

    @Test
    public void backFaceFlagTransformsTheCard() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":["
                + "{\"id\":1,\"name\":\"Delver of Secrets\",\"back_face\":true},"
                + "{\"id\":2,\"name\":\"Agadeem's Awakening\",\"back_face\":true}]}}";
        // Forge's loader treats both flags alike; Java writes the one Forge's own state saver would.
        List<String> lines = pos(json).toStateLines();
        assertTrue(lines.contains("p0battlefield=Delver of Secrets|Id:1|Transformed;Agadeem's Awakening|Id:2|Modal"), lines.toString());
        JsonArray bf = zone(View.of(Games.load(pos(json), 1)), "expert", "battlefield");
        named(bf, "Insectile Aberration");
        named(bf, "Agadeem, the Undercrypt");
    }

    @Test
    public void identicalCardsAreInterchangeable() {
        String a = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\",\"tapped\":true},{\"id\":2,\"name\":\"Forest\"}]}}";
        String b = "{\"turn\":2,\"expert\":{\"life\":20,\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\",\"tapped\":true}]}}";
        assertEquals(fp(a), fp(b));
    }

    @Test
    public void hiddenCardsInAnyZone() {
        JsonObject v = View.of(Games.load(pos("{\"turn\":3,\"expert\":{\"graveyard\":["
                + "{\"id\":1,\"name\":\"Shock\"},{\"id\":2,\"hidden\":true}]}}"), 1));
        JsonArray gy = zone(v, "expert", "graveyard");
        assertEquals(gy.get(0).getAsJsonObject().get("name").getAsString(), "Shock");
        JsonObject hidden = gy.get(1).getAsJsonObject();
        assertEquals(hidden.keySet(), Set.of("id", "hidden"));
        assertTrue(hidden.get("hidden").getAsBoolean());
    }

    static String withExtra(String extra) {
        return "{\"turn\":3,\"expert\":{\"life\":20,\"hand\":[{\"id\":1,\"name\":\"Shock\",\"extra\":\"" + extra
                + "\"}]},\"opponent\":{\"life\":20}}";
    }

    @Test
    public void extraIsValidated() {
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":" + withExtra("ChosenType:Goblin") + "}").contains("extra"));
        assertTrue(error("{\"id\":1,\"cmd\":\"load\",\"position\":" + withExtra("|ChosenType:Goblin;Shock") + "}").contains("extra"));
        assertTrue(pos(withExtra("|ChosenType:Goblin")).toStateLines().contains("p0hand=Shock|Id:1|ChosenType:Goblin"));
    }

    static String untilLeaves(String zone, String card) {
        return "{\"id\":1,\"cmd\":\"load\",\"position\":{\"turn\":3,\"expert\":{\"life\":20,"
                + "\"battlefield\":[{\"id\":1,\"name\":\"Banisher Priest\"}],\"graveyard\":[{\"id\":2,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"life\":20,\"" + zone + "\":[" + card + "]}}}";
    }

    /** until_leaves only means something on an exile card a host is linked to, and a reload must find that host. */
    @Test
    public void untilLeavesIsValidated() {
        String bears = "{\"id\":3,\"name\":\"Grizzly Bears\",\"until_leaves\":true%s}";
        assertTrue(error(untilLeaves("battlefield", String.format(bears, ""))).contains("until_leaves"));
        assertTrue(error(untilLeaves("exile", String.format(bears, ""))).contains("until_leaves"));
        assertTrue(error(untilLeaves("exile", String.format(bears, ",\"extra\":\"|ChosenType:Bear\""))).contains("until_leaves"));
        assertTrue(error(untilLeaves("exile", "{\"id\":3,\"hidden\":true,\"until_leaves\":true,\"extra\":\"|ExiledWith:1\"}"))
                .contains("until_leaves"));
        assertTrue(error(untilLeaves("exile", String.format(bears, ",\"extra\":\"|ExiledWith:2\""))).contains("battlefield"));
        JsonObject ok = ServeTest.serve(untilLeaves("exile", String.format(bears, ",\"extra\":\"|ExiledWith:1\""))).get(0);
        assertTrue(ok.get("ok").getAsBoolean(), ok.toString());
    }
}
