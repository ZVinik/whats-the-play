// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;
import static wtp.helper.PositionTest.named;
import static wtp.helper.PositionTest.pos;
import static wtp.helper.PositionTest.zone;

import com.google.gson.JsonObject;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.testng.annotations.Test;

public class RunnerTest extends ForgeTest {
    static final String BEARS =
            "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"}],"
                    + "\"hand\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";

    static TurnRunner.Outcome run(String json, Integer... prefix) {
        return TurnRunner.run(pos(json), 1, List.of(prefix));
    }

    static TurnRunner.AtChoice atChoice(TurnRunner.Outcome o) {
        assertTrue(o instanceof TurnRunner.AtChoice, "expected a choice, got " + o);
        return (TurnRunner.AtChoice) o;
    }

    static JsonObject atEnd(TurnRunner.Outcome o) {
        assertTrue(o instanceof TurnRunner.AtEnd, "expected the end, got " + o);
        return ((TurnRunner.AtEnd) o).view();
    }

    /** As strings: Gson hashes a parsed 3 and a built 3 differently, so JsonObject sets can't compare them. */
    static Set<String> labels(Choice c) {
        Set<String> out = new HashSet<>();
        c.options().forEach(o -> out.add(o.label().toString()));
        return out;
    }

    /** Forge numbers cards itself (a position's ids only link attachments), so labels use the view's ids. */
    static int id(JsonObject view, String who, String zone, String name) {
        return named(zone(view, who, zone), name).get("id").getAsInt();
    }

    @Test
    public void rootIsPriorityWithCastAndPass() {
        TurnRunner.AtChoice c = atChoice(run(BEARS));
        assertEquals(c.choice().kind(), "priority");
        assertEquals(c.view().get("phase").getAsString(), "MAIN1");
        assertEquals(c.path(), List.of());
        assertEquals(c.choice().options().size(), 2);
        JsonObject cast = c.choice().options().get(0).label();
        assertEquals(cast.get("action").getAsString(), "cast");
        assertEquals(cast.get("card").getAsInt(), id(c.view(), "expert", "hand", "Grizzly Bears"));
        assertEquals(c.choice().options().get(1).label().toString(), "{\"action\":\"pass\"}");
    }

    @Test
    public void followingPrefixReachesTheEnd() {
        TurnRunner.AtChoice main2 = atChoice(run(BEARS, 1));
        assertEquals(main2.view().get("phase").getAsString(), "MAIN2");
        assertEquals(main2.path(), List.of(1));
        JsonObject end = atEnd(run(BEARS, 1, 1));
        named(zone(end, "expert", "hand"), "Grizzly Bears");
    }

    @Test
    public void endIsTheExpertsCleanup() {
        JsonObject end = atEnd(run(BEARS, 0));
        assertEquals(end.get("phase").getAsString(), "CLEANUP");
        assertEquals(end.get("active").getAsString(), "expert");
        named(zone(end, "expert", "battlefield"), "Grizzly Bears");
        for (var c : zone(end, "expert", "battlefield")) {
            if (c.getAsJsonObject().get("name").getAsString().equals("Forest")) {
                assertTrue(c.getAsJsonObject().get("tapped").getAsBoolean());
            }
        }
    }

    @Test
    public void resolutionChoiceSurfacesAsNode() {
        String opt = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Opt\"}],"
                + "\"library\":[{\"id\":3,\"name\":\"Shock\"},{\"id\":4,\"name\":\"Hill Giant\"}]}}";
        TurnRunner.AtChoice c = atChoice(run(opt, 0));
        assertEquals(c.choice().kind(), "order");
        int shock = id(c.view(), "expert", "library", "Shock");
        assertEquals(labels(c.choice()), Set.of(
                "{\"top\":[" + shock + "],\"bottom\":[]}", "{\"top\":[],\"bottom\":[" + shock + "]}"));
        assertEquals(c.path(), List.of(0));
    }

    @Test
    public void targetsListEveryLegalTarget() {
        String shock = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"}]}}";
        TurnRunner.AtChoice c = atChoice(run(shock, 0));
        assertEquals(c.choice().kind(), "targets");
        int bears = id(c.view(), "opponent", "battlefield", "Grizzly Bears");
        assertEquals(labels(c.choice()), Set.of(
                "{\"targets\":[\"expert\"]}", "{\"targets\":[\"opponent\"]}", "{\"targets\":[" + bears + "]}"));
    }

    @Test
    public void discardAtCleanupIsAChoice() {
        StringBuilder hand = new StringBuilder();
        for (int i = 1; i <= 7; i++) hand.append("{\"id\":").append(i).append(",\"name\":\"Hill Giant\"},");
        hand.append("{\"id\":8,\"name\":\"Craw Wurm\"}");
        TurnRunner.AtChoice c = atChoice(run("{\"turn\":3,\"expert\":{\"hand\":[" + hand + "]}}"));
        assertEquals(c.choice().kind(), "discard");
        assertEquals(c.choice().options().size(), 2);
        assertEquals(c.view().get("phase").getAsString(), "CLEANUP");
    }

    @Test
    public void unsupportedChoiceRejects() {
        TurnRunner.Outcome o = run("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":8,\"name\":\"Root Maze\"},{\"id\":9,\"name\":\"Root Maze\"}],\"hand\":[{\"id\":1,\"name\":\"Forest\"}]}}", 0);
        assertEquals(o, new TurnRunner.Rejected("chooseSingleReplacementEffect"));
    }

    @Test
    public void identicalCardsAreOneOption() {
        String two = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Grizzly Bears\"},{\"id\":4,\"name\":\"Grizzly Bears\"}]}}";
        assertEquals(atChoice(run(two)).choice().options().size(), 2);
    }

    @Test
    public void sameInputsSameOutcome() {
        String opt = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Island\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Opt\"}],\"library\":[{\"id\":3,\"name\":\"Shock\"}]}}";
        assertEquals(atChoice(run(opt, 0)).view(), atChoice(run(opt, 0)).view());
    }

    @Test(expectedExceptions = BadRequest.class)
    public void prefixPastTheEndIsABadRequest() {
        run(BEARS, 1, 1, 0);
    }

    @Test
    public void instantIsOfferedOnlyAtKeptSteps() {
        String shock = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":2,\"name\":\"Shock\"}]}}";
        assertEquals(atChoice(run(shock)).view().get("phase").getAsString(), "MAIN1");
        assertEquals(atChoice(run(shock, 1)).view().get("phase").getAsString(), "MAIN2");
        assertEquals(atChoice(run(shock, 1, 1)).view().get("phase").getAsString(), "END_OF_TURN");
        atEnd(run(shock, 1, 1, 1));
    }

    /** The AI declines to spend a planeswalker's last loyalty (at random when threatened); the rules allow it. */
    @Test
    public void loyaltyAbilityThatEmptiesThePlaneswalkerIsOffered() {
        String ajani = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Ajani Goldmane\","
                + "\"counters\":{\"LOYALTY\":1}}]}}";
        for (long seed = 1; seed <= 4; seed++) {
            Set<String> abilities = new HashSet<>();
            for (Choice.Option o : atChoice(TurnRunner.run(pos(ajani), seed, List.of())).choice().options()) {
                if (o.label().has("ability")) abilities.add(o.label().get("ability").getAsString());
            }
            assertTrue(abilities.stream().anyMatch(a -> a.startsWith("-1")), "seed " + seed + ": " + abilities);
        }
    }

    /**
     * Drought adds "Sacrifice a Swamp" after the ability's own cost is built; the AI must not pick the Swamp.
     * The mana is paid first, so a tapped Swamp and the untapped one are the two different choices.
     */
    @Test
    public void raisedCostWithAChoiceIsEnumerated() {
        String drought = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Swamp\"},"
                + "{\"id\":3,\"name\":\"Swamp\"}],\"hand\":[{\"id\":4,\"name\":\"Walking Corpse\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":5,\"name\":\"Drought\"}]}}";
        Choice c = atChoice(run(drought, 0)).choice();
        assertEquals(c.kind(), "cost");
        assertEquals(c.options().size(), 2, c.toString());
    }

    /** Forge sorts the chosen modes in place, so the controller must hand back a mutable list. */
    @Test
    public void twoModeCharmResolves() {
        String command = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Swamp\"},{\"id\":2,\"name\":\"Mountain\"},"
                + "{\"id\":3,\"name\":\"Mountain\"}],\"hand\":[{\"id\":4,\"name\":\"Kolaghan's Command\"}],"
                + "\"graveyard\":[{\"id\":5,\"name\":\"Grizzly Bears\"}]},\"opponent\":{\"hand_count\":2}}";
        Choice modes = atChoice(run(command, 0)).choice();
        assertEquals(modes.kind(), "modes");
        for (int m = 0; m < modes.options().size(); m++) {
            List<Integer> path = new java.util.ArrayList<>(List.of(0, m));
            TurnRunner.Outcome o = TurnRunner.run(pos(command), 1, path);
            while (o instanceof TurnRunner.AtChoice) {
                path.add(0);
                o = TurnRunner.run(pos(command), 1, path);
            }
            assertTrue(o instanceof TurnRunner.AtEnd, modes.options().get(m).label() + " -> " + o);
        }
    }

    /** Anything Forge throws mid-run rejects the turn visibly instead of escaping to the graph builder. */
    @Test
    public void forgeExceptionRejects() {
        assertEquals(opponentThrows(new IllegalStateException("boom")),
                new TurnRunner.Rejected("forge_exception: java.lang.IllegalStateException: boom"));
    }

    /** Runs BEARS (expert passes at MAIN1) with an opponent whose priority throws {@code t}. */
    static TurnRunner.Outcome opponentThrows(Throwable t) {
        Games.Loaded l = Games.load(pos(BEARS), 1);
        Chooser chooser = new Chooser(List.of(1));
        l.expert().dangerouslySetController(new EnumeratingController(l.game(), l.expert(), chooser));
        l.opponent().dangerouslySetController(new forge.ai.PlayerControllerAi(l.game(), l.opponent(),
                l.opponent().getController().getLobbyPlayer()) {
            @Override
            public List<forge.game.spellability.SpellAbility> chooseSpellAbilityToPlay() {
                if (t instanceof Error e) throw e;
                throw (RuntimeException) t;
            }
        });
        return TurnRunner.drive(l, chooser, 1, 1);
    }

    @Test
    public void wrappedControlSignalsKeepTheirMeaning() {
        assertEquals(opponentThrows(new RuntimeException(new Unsupported("x"))), new TurnRunner.Rejected("x"));
        Choice c = new Choice("confirm", "expert", List.of(new Choice.Option(new JsonObject()), new Choice.Option(new JsonObject())));
        TurnRunner.AtChoice at = atChoice(opponentThrows(new RuntimeException(new IllegalStateException(new NeedChoice(c)))));
        assertEquals(at.choice(), c);
        assertEquals(at.path(), List.of(1));
    }

    /** Guava's bus would log and swallow a firing the recorder can't read; the run must reject by name instead. */
    @Test
    public void unreadableFiringRejectsTheRun() {
        Games.Loaded l = Games.load(pos(BEARS), 1);
        Chooser chooser = new Chooser(List.of(1));
        l.expert().dangerouslySetController(new EnumeratingController(l.game(), l.expert(), chooser));
        l.opponent().dangerouslySetController(new forge.ai.PlayerControllerAi(l.game(), l.opponent(),
                l.opponent().getController().getLobbyPlayer()) {
            @Override
            public List<forge.game.spellability.SpellAbility> chooseSpellAbilityToPlay() {
                l.game().fireEvent(new forge.game.event.GameEventSpellAbilityCast(null, null, 0, null));
                return super.chooseSpellAbilityToPlay();
            }
        });
        assertEquals(TurnRunner.drive(l, chooser, 1, 1), new TurnRunner.Rejected("firing_unread"));
    }

    @Test(expectedExceptions = StackOverflowError.class)
    public void vmErrorsAreNotRejections() {
        opponentThrows(new StackOverflowError());
    }

    /** Seven triggers have 7! orders; the guard must refuse before building them (or reading a trigger). */
    @Test
    public void sevenSimultaneousTriggersAreTooManyOptions() {
        Games.Loaded l = Games.load(pos(BEARS), 1);
        EnumeratingController c = new EnumeratingController(l.game(), l.expert(), new Chooser(List.of()));
        try {
            c.orderSimultaneousSa(java.util.Collections.nCopies(7, null));
            throw new AssertionError("expected Unsupported");
        } catch (Unsupported e) {
            assertEquals(e.reason, "too_many_options");
        }
    }

    /** Forge reads null as "leave the roll alone", so even one roll is a yes/no the helper doesn't enumerate. */
    @Test
    public void singleOptionalRollRejects() {
        Games.Loaded l = Games.load(pos(BEARS), 1);
        EnumeratingController c = new EnumeratingController(l.game(), l.expert(), new Chooser(List.of()));
        for (Runnable r : List.<Runnable>of(
                () -> c.chooseRollToModify(List.of(3)),
                () -> c.chooseRollToSwap(List.of(new forge.game.ability.effects.RollDiceEffect.DieRollResult(3, 3))),
                () -> c.chooseRollSwapValue(List.of("Power"), 3, 2, 2))) {
            try {
                r.run();
                throw new AssertionError("expected Unsupported");
            } catch (Unsupported expected) {
                // the decline option makes it a real choice
            }
        }
    }

    /** A Saga's lore counter is Forge's only counter-type option; a single option must not reject. */
    @Test
    public void sagaEntersAndResolvesChapterOne() {
        String saga = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Plains\"},"
                + "{\"id\":3,\"name\":\"Plains\"}],\"hand\":[{\"id\":4,\"name\":\"History of Benalia\"}]}}";
        JsonObject end = atEnd(run(saga, 0));
        JsonObject history = named(zone(end, "expert", "battlefield"), "History of Benalia");
        assertEquals(history.getAsJsonObject("counters").get("LORE").getAsInt(), 1);
        boolean token = false;
        for (var c : zone(end, "expert", "battlefield")) token |= c.getAsJsonObject().get("token").getAsBoolean();
        assertTrue(token, "chapter I made no Knight");
    }

    @Test
    public void chooserFollowsThePrefixThenStops() {
        Choice two = new Choice("confirm", "expert", List.of(new Choice.Option(new JsonObject()), new Choice.Option(new JsonObject())));
        Choice one = new Choice("confirm", "expert", List.of(new Choice.Option(new JsonObject())));
        Chooser ch = new Chooser(List.of(1));
        assertEquals(ch.choose(one), 0);
        assertEquals(ch.choose(two), 1);
        assertEquals(ch.consumed(), List.of(1));
        try {
            ch.choose(two);
            throw new AssertionError("expected NeedChoice");
        } catch (NeedChoice n) {
            assertEquals(n.choice, two);
        }
    }

    @Test(expectedExceptions = BadRequest.class)
    public void chooserRejectsAnIndexOutOfRange() {
        new Chooser(List.of(2)).choose(new Choice("confirm", "expert",
                List.of(new Choice.Option(new JsonObject()), new Choice.Option(new JsonObject()))));
    }

    @Test
    public void nodeSeedIsStable() {
        assertEquals(TurnRunner.nodeSeed(1, "ab"), TurnRunner.nodeSeed(1, "ab"));
        assertTrue(TurnRunner.nodeSeed(1, "ab") != TurnRunner.nodeSeed(2, "ab"));
    }

    /** Review finding: a card's description left out its Aura, so the pacified Bears and the free one were one target. */
    @Test
    public void pacifiedBearsAreADistinctTarget() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"}],\"hand\":[{\"id\":2,\"name\":\"Shock\"}]},"
                + "\"opponent\":{\"battlefield\":[{\"id\":3,\"name\":\"Grizzly Bears\"},{\"id\":4,\"name\":\"Grizzly Bears\"},"
                + "{\"id\":5,\"name\":\"Pacifism\",\"attached_to\":4}]}}";
        TurnRunner.AtChoice c = atChoice(run(json, 0));
        assertEquals(c.choice().kind(), "targets");
        assertEquals(c.choice().options().size(), 4, labels(c.choice()).toString());
    }

    /** Taking the top Forest or the third card leaves different libraries, so they are two options. */
    @Test
    public void identicalLibraryCardsAtDifferentPlacesAreDistinct() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},{\"id\":2,\"name\":\"Forest\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Rampant Growth\"}],"
                + "\"library\":[{\"id\":4,\"name\":\"Forest\"},{\"id\":5,\"name\":\"Hill Giant\"},{\"id\":6,\"name\":\"Forest\"}]}}";
        TurnRunner.AtChoice c = atChoice(run(json, 0));
        assertEquals(c.choice().kind(), "cards");
        assertEquals(c.choice().options().size(), 3, labels(c.choice()).toString()); // none, either Forest
    }

    static final String LANDCYCLING = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},"
            + "{\"id\":2,\"name\":\"Plains\"}],\"hand\":[{\"id\":3,\"name\":\"Hexhaven Battalion\"}],"
            + "\"library\":[{\"id\":4,\"name\":\"Island\"},{\"id\":5,\"name\":\"Hill Giant\"}]}}";

    /** The graph's search, like replay's, ends when it finds nothing: "cancel the search?" is never a node. */
    @Test
    public void searchThatFindsNothingEnds() {
        TurnRunner.AtChoice root = atChoice(run(LANDCYCLING));
        int cycle = -1;
        for (int i = 0; i < root.choice().options().size(); i++) {
            if (root.choice().options().get(i).label().toString().contains("landcycling")) cycle = i;
        }
        TurnRunner.AtChoice search = atChoice(run(LANDCYCLING, cycle));
        assertEquals(search.choice().kind(), "cards");
        int nothing = -1;
        for (int i = 0; i < search.choice().options().size(); i++) {
            if (search.choice().options().get(i).label().toString().equals("{\"cards\":[]}")) nothing = i;
        }
        // Both Plains paid the cycling, so with the search over nothing is left to do.
        JsonObject end = atEnd(run(LANDCYCLING, cycle, nothing));
        assertEquals(zone(end, "expert", "library").size(), 2);
    }

    /** Magma Jet's scry happens while it is still on the stack, so the view shows what it targets. */
    @Test
    public void stackShowsTargets() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mountain\"},{\"id\":2,\"name\":\"Mountain\"}],"
                + "\"hand\":[{\"id\":3,\"name\":\"Magma Jet\"}],"
                + "\"library\":[{\"id\":4,\"name\":\"Shock\"},{\"id\":5,\"name\":\"Hill Giant\"}]}}";
        TurnRunner.AtChoice a = atChoice(run(json, 0, 0));
        TurnRunner.AtChoice b = atChoice(run(json, 0, 1));
        assertEquals(a.choice().kind(), "order");
        Set<String> targets = Set.of(a.view().getAsJsonArray("stack").get(0).getAsJsonObject().get("targets").toString(),
                b.view().getAsJsonArray("stack").get(0).getAsJsonObject().get("targets").toString());
        assertEquals(targets, Set.of("[\"expert\"]", "[\"opponent\"]"));
        assertTrue(!View.fingerprint(a.view()).equals(View.fingerprint(b.view())));
    }

    /** Awe Strike is an effect card in the command zone, remembering its target: on the Bears or the Giant differs. */
    @Test
    public void commandZoneEffectsAreInTheView() {
        String json = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Plains\"},{\"id\":2,\"name\":\"Grizzly Bears\"},"
                + "{\"id\":3,\"name\":\"Hill Giant\"}],\"hand\":[{\"id\":4,\"name\":\"Awe Strike\"}]}}";
        Set<String> fingerprints = new HashSet<>();
        for (int target = 0; target < 2; target++) {
            TurnRunner.AtChoice c = atChoice(run(json, 0, target));
            assertEquals(c.choice().kind(), "attackers");
            var command = c.view().getAsJsonObject("expert").getAsJsonArray("command");
            assertEquals(command.size(), 1, command.toString());
            JsonObject effect = command.get(0).getAsJsonObject();
            assertEquals(effect.get("name").getAsString(), "Awe Struck");
            assertEquals(effect.getAsJsonArray("affects").size(), 1);
            fingerprints.add(View.fingerprint(c.view()));
        }
        assertEquals(fingerprints.size(), 2);
    }

    /** Two abilities with no text (none in 2.0.15's card pool, but nothing forbids it) stay two options. */
    @Test
    public void abilitiesWithoutTextStayDistinct() {
        Games.Loaded l = Games.load(pos("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Mishra's Factory\"}]}}"), 1);
        List<forge.game.spellability.SpellAbility> abilities =
                new java.util.ArrayList<>(l.expert().getCardsIn(forge.game.zone.ZoneType.Battlefield).getFirst().getSpellAbilities());
        abilities.forEach(sa -> sa.setDescription(""));
        assertEquals(new HashSet<>(EnumeratingController.abilityTexts(abilities)).size(), abilities.size());
    }
}
