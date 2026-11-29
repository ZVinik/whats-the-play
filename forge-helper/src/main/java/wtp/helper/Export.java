// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.common.collect.Multimap;
import com.google.common.collect.Table;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.GameCommand;
import forge.StaticData;
import forge.game.Game;
import forge.game.GameState;
import forge.game.ability.ApiType;
import forge.game.ability.SpellAbilityEffect;
import forge.game.card.Card;
import forge.game.card.CardZoneTable;
import forge.game.card.token.TokenInfo;
import forge.game.phase.Phase;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.trigger.TriggerHandler;
import forge.game.zone.ZoneType;
import forge.item.PaperToken;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The export command: a replayed turn's end as a Position, which history.py turns into the next turn's start.
 * The cards come from GameState's own card strings, so every field Forge's state saver writes is carried, the
 * ones the Position doesn't model verbatim in {@code extra}. What GameState can't save is rejected by name first,
 * and the reload round trip catches the rest: anything lost shows as a view difference.
 */
final class Export {
    private Export() {}

    private static final String[] ZONES = {"hand", "battlefield", "graveyard", "exile", "library"};
    private static final ZoneType[] ZONE_TYPES = {
        ZoneType.Hand, ZoneType.Battlefield, ZoneType.Graveyard, ZoneType.Exile, ZoneType.Library
    };

    static JsonObject run(Position p, long seed, List<Integer> path, Map<String, List<String>> allow, String noMana) {
        return run(p, seed, path, allow, noMana, Map.of());
    }

    static JsonObject run(Position p, long seed, List<Integer> path, Map<String, List<String>> allow, String noMana,
            Map<String, String> choices) {
        TurnRunner.Outcome o = allow == null ? TurnRunner.run(p, seed, path, Map.of(), false, false, choices)
                : TurnRunner.replay(p, seed, path, allow, noMana, choices);
        if (o instanceof TurnRunner.Rejected rj) throw new Main.Failure("rejected", rj.reason());
        if (!(o instanceof TurnRunner.AtEnd end)) {
            throw new Main.Failure("not_at_end", o instanceof TurnRunner.AtChoice c ? "stopped at a " + c.choice().kind()
                    + " choice" : "a play on the path was rolled back");
        }
        Games.Loaded l = end.game();
        if (l.game().isGameOver()) throw unsupported("game_over", "the game ended this turn");
        checkSaved(l);
        JsonObject pos = position(l);
        roundTrip(end.view(), pos);
        JsonObject r = new JsonObject();
        r.add("position", pos);
        r.addProperty("fingerprint", View.fingerprint(end.view()));
        return r;
    }

    private static Main.Failure unsupported(String what, String detail) {
        return new Main.Failure("export_unsupported:" + what, detail);
    }

    /**
     * Card's other command lists, which no Position field carries: anything waiting in one (an "until it untaps",
     * a face-up rule) would silently not happen after a reload. The leaves-play and change-controller lists have
     * reasons of their own.
     */
    private static final List<String> COMMAND_LISTS = List.of("untapCommandList", "unattachCommandList",
            "faceupCommandList", "facedownCommandList", "phaseOutCommandList", "staticCommandList");

    /** State GameState doesn't write, each a reason of its own so a later count can say what it costs. */
    static void checkSaved(Games.Loaded l) {
        Game g = l.game();
        for (Player p : List.of(l.expert(), l.opponent())) {
            String who = who(l, p);
            if (!p.getCounters().isEmpty()) throw unsupported("player_counters", who);
            if (p.getNumRingTemptedYou() > 0) throw unsupported("ring", who);
            if (p.getSpeed() != 0) throw unsupported("speed", who);
            for (Card c : p.getCardsIn(ZoneType.Battlefield, false)) {
                String bad = untilLeavesUnsupported(l, c);
                if (bad != null) throw unsupported("leaves_play", c.getName() + ": " + bad);
                if (!isEmpty(field(Card.class, "changeControllerCommandList", c))) throw unsupported("change_controller", c.getName());
                for (String list : COMMAND_LISTS) if (!isEmpty(field(Card.class, list, c))) throw unsupported("command_list", list);
                // A reload untaps it at the next untap step: GameState saves neither the keyword nor an exert.
                if (c.hasKeyword("This card doesn't untap during your next untap step.")
                        || c.isExertedBy(l.expert()) || c.isExertedBy(l.opponent())) {
                    throw unsupported("next_untap", c.getName());
                }
                String choice = unsavedChoice(c);
                if (choice != null) throw unsupported("chosen", c.getName() + ": " + choice);
            }
            // GameState doesn't write Plotted: the card would reload as plain exile, its free cast gone.
            for (Card c : p.getAllCards()) if (c.isPlotted()) throw unsupported("plotted", c.getName());
            // The reload trusts a link to a live host: a host that left without its command running (its object
            // gone, the link kept) would be matched by ID to whatever is there and handed a return.
            for (Card c : p.getCardsIn(ZoneType.Exile, false)) {
                Card h = View.untilHost(c);
                if (h != null && !(h.isInZone(ZoneType.Battlefield) && g.getCardState(h) == h)) {
                    throw unsupported("leaves_play", h.getName() + ": stale_host");
                }
            }
        }
        if (g.getMonarch() != null) throw unsupported("monarch", who(l, g.getMonarch()));
        if (g.getHasInitiative() != null) throw unsupported("initiative", who(l, g.getHasInitiative()));
        TriggerHandler th = g.getTriggerHandler();
        // Forge keeps a "this turn" delayed trigger in the same list until the next turn starts (handleNextTurn, after
        // this export point), so only the others outlive the turn.
        List<Object> later = new ArrayList<>((Collection<?>) field(TriggerHandler.class, "delayedTriggers", th));
        later.removeAll((Collection<?>) field(TriggerHandler.class, "thisTurnDelayedTriggers", th));
        if (!later.isEmpty()
                || !isEmpty(field(TriggerHandler.class, "playerDefinedDelayedTriggers", th))) {
            throw unsupported("delayed_trigger", "a delayed trigger is pending");
        }
        for (Phase ph : List.of(g.getUntap(), g.getUpkeep(), g.getBeginOfCombat(), g.getEndOfCombat(), g.getEndOfTurn(), g.getCleanup())) {
            for (String f : List.of("at", "until", "untilMap", "untilEndMap", "registerMap")) {
                if (!isEmpty(field(Phase.class, f, ph))) throw unsupported("until", "an effect ends at a later step");
            }
        }
        // No Position zone carries the command zone: an emblem, a dungeon or a Permanent-duration effect would
        // vanish. The adventure permission reloads from on_adventure and the enduring story from its flag; "this
        // turn" effects are gone by cleanup. Last, so the named reasons above (monarch, ring, an until effect) win
        // over the effect card each leaves here.
        for (Player p : List.of(l.expert(), l.opponent())) {
            for (Card c : p.getCardsIn(ZoneType.Command)) {
                if (!View.isAdventurePermission(c) && !View.isPreparedEffect(c) && c != field(Player.class, "enduringStoryEffect", p)) {
                    throw unsupported("command_zone", c.getName());
                }
            }
        }
    }

    /** Where AlterAttributeEffect builds the lambda, which Java names with this prefix and a number. Pinned with Forge's version. */
    private static final String PREPARE_LAMBDA = "forge.game.ability.effects.AlterAttributeEffect$$Lambda";

    /**
     * The leaves-play command that prepare registers (`() -> gameCard.setPrepared(null)`), told by its class name and
     * the card it captured (arg$1): it has no other identity. A reload makes its own when it re-prepares the creature,
     * and a spent one (the spell was cast) does nothing, so none needs to survive an export.
     */
    static boolean isPrepareCommand(GameCommand gc, Card c) {
        Class<?> k = gc.getClass();
        return k.getName().startsWith(PREPARE_LAMBDA) && field(k, "arg$1", gc) == c;
    }

    /**
     * Why Games.load couldn't rebuild host {@code c}'s leaves-play commands, or null if it could. It rebuilds one
     * kind: the return that SpellAbilityEffect.changeZoneUntilCommand registers for "exile ... until this leaves the
     * battlefield" (its only anonymous class), whose captured fields say what it returns and from where. A reload
     * knows each card waiting on {@code c} only by its ExiledWith link and its until_leaves flag, so each must be
     * in exile, linked to {@code c}, and known (a hidden one would return as a placeholder).
     */
    private static String untilLeavesUnsupported(Games.Loaded l, Card c) {
        if (c.getLeavesPlayCommands().isEmpty() && !c.getUntilLeavesBattlefield().isEmpty()) return "command";
        for (GameCommand gc : c.getLeavesPlayCommands()) {
            if (isPrepareCommand(gc, c)) continue;
            Class<?> k = gc.getClass();
            Method m = k.getEnclosingMethod();
            if (m == null || m.getDeclaringClass() != SpellAbilityEffect.class || !m.getName().equals("changeZoneUntilCommand")) return "command";
            // The command reads its list from its own host, which addUntilCommand may not have given it.
            if (field(k, "val$hostCard", gc) != c) return "host";
            SpellAbility sa = (SpellAbility) field(k, "val$sa", gc);
            // Any other duration also sits in a phase list or a change-controller list, which a reload can't rebuild.
            if (!"UntilHostLeavesPlay".equals(sa.getParam("Duration"))) return "duration:" + sa.getParam("Duration");
            // Its return registers a delayed trigger built from sa, which a reload doesn't have.
            if (sa.hasParam("ReturnAbility")) return "return_ability";
            for (var cell : ((CardZoneTable) field(k, "val$triggerList", gc)).cellSet()) {
                if (cell.getRowKey() != ZoneType.Battlefield) return "origin:" + cell.getRowKey();
                if (cell.getColumnKey() != ZoneType.Exile) return "destination:" + cell.getColumnKey();
            }
        }
        for (Card w : c.getUntilLeavesBattlefield()) {
            if (!w.isInZone(ZoneType.Exile) || w.getExiledWith() != c) return "link";
            if (l.hiddenIds().contains(w.getId())) return "hidden";
        }
        return null;
    }

    /**
     * Charm modes already chosen, kept where a restriction outlives the turn ("hasn't been chosen" this game, or in
     * your last combat). The ThisTurn lists are cleared at cleanup (Card.onCleanupPhase), so they never reach a
     * reload. Private, and keyed by the original ability, so getChosenModes can't list them.
     */
    private static final List<String> MODE_LISTS = List.of("chosenModesGame", "chosenModesGameStatic",
            "chosenModesYourCombat", "chosenModesYourCombatStatic", "chosenModesYourLastCombat", "chosenModesYourLastCombatStatic");

    /**
     * The first choice {@code c} holds that GameState doesn't write, or null. The view doesn't show these either,
     * so the round trip can't see one lost.
     */
    private static String unsavedChoice(Card c) {
        if (c.hasChosenEvenOdd()) return "even_odd";
        if (c.hasChosenPlayer()) return "player";
        if (c.hasChosenNumber()) return "number";
        if (c.getChosenDirection() != null) return "direction";
        if (!c.getChosenMode().isEmpty()) return "mode";
        if (c.getChosenSector() != null) return "sector";
        if (!c.getChosenMap().isEmpty()) return "map";
        for (String list : MODE_LISTS) if (!isEmpty(field(Card.class, list, c))) return "modes";
        return null;
    }

    /** Forge keeps these lists private; the field names are pinned with the Forge version, as TurnRunner's are. */
    private static Object field(Class<?> cls, String name, Object of) {
        try {
            Field f = cls.getDeclaredField(name);
            f.setAccessible(true);
            return f.get(of);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    private static boolean isEmpty(Object o) {
        if (o instanceof Map<?, ?> m) return m.isEmpty();
        if (o instanceof Table<?, ?, ?> t) return t.isEmpty();
        return o instanceof Collection<?> c ? c.isEmpty() : ((Multimap<?, ?>) o).isEmpty();
    }

    private static String who(Games.Loaded l, Player p) {
        return p == l.expert() ? "expert" : "opponent";
    }

    /**
     * Each zone's string from GameState is split into its cards, which line up with the zone's cards in order
     * (initFromGame walks the same lists). The opponent's hand and library are exported unseen whatever the view
     * named, since a card revealed there once (a bounce) is known to the record, not to the next turn's player.
     */
    private static JsonObject position(Games.Loaded l) {
        GameState gs = new GameState();
        gs.initFromGame(l.game());
        Map<String, String> lines = new HashMap<>();
        for (String line : gs.toString().split("\n")) {
            int eq = line.indexOf('=');
            if (eq > 0) lines.put(line.substring(0, eq), line.substring(eq + 1));
        }
        Set<Integer> adventuring = View.onAdventure(l);
        Set<Integer> copies = View.preparedCopies(l);
        JsonObject pos = new JsonObject();
        pos.addProperty("turn", l.game().getPhaseHandler().getTurn());
        pos.addProperty("active", who(l, l.active()));
        for (Player p : List.of(l.expert(), l.opponent())) {
            JsonObject pp = new JsonObject();
            pp.addProperty("life", p.getLife());
            pp.addProperty("lands_played", p.getLandsPlayedThisTurn());
            if (p.hasEnduringStory()) pp.addProperty("enduring_story", true);
            String prefix = "p" + l.game().getPlayers().indexOf(p);
            for (int z = 0; z < ZONES.length; z++) {
                String text = lines.getOrDefault(prefix + ZONES[z], "");
                List<String> parts = new ArrayList<>(text.isEmpty() ? List.of() : List.of(text.split(";")));
                List<Card> cards = new ArrayList<>(p.getCardsIn(ZONE_TYPES[z], false));
                // GameState skips a card with no printing (initFromGame's addCard); the strings would misalign.
                if (parts.size() != cards.size()) throw unsupported("card_text", who(l, p) + " " + ZONES[z]);
                // A prepared creature's spell copy is the creature's flag, which Games.load rebuilds.
                for (int i = cards.size() - 1; i >= 0; i--) {
                    if (copies.contains(cards.get(i).getId())) {
                        cards.remove(i);
                        parts.remove(i);
                    }
                }
                boolean unseen = p == l.opponent() && (ZONE_TYPES[z] == ZoneType.Hand || ZONE_TYPES[z] == ZoneType.Library);
                JsonArray zone = new JsonArray();
                for (int i = 0; i < parts.size(); i++) {
                    Card c = cards.get(i);
                    JsonObject o = card(c, parts.get(i), unseen || l.hiddenIds().contains(c.getId()), l.sampledIds().contains(c.getId()));
                    if (adventuring.contains(c.getId())) o.addProperty("on_adventure", true);
                    // GameState writes only the ExiledWith link; Games.load rebuilds the return from this flag.
                    if (View.untilHost(c) != null) o.addProperty("until_leaves", true);
                    if (c.isPrepared()) o.addProperty("prepared", true);
                    zone.add(o);
                }
                pp.add(ZONES[z], zone);
            }
            pos.add(who(l, p), pp);
        }
        return pos;
    }

    /**
     * A hidden card keeps its state (a tap, an ExiledWith link) and loses only its identity: its name and flags.
     * The head and any ID in the text are checked against {@code c}, so a misaligned string fails rather than giving
     * a card another card's state.
     */
    private static JsonObject card(Card c, String text, boolean hidden, boolean sampled) {
        // A token's head is TokenInfo's text, which can itself hold '|' (its image name), so it is cut off whole.
        String head = c.isToken() ? "t:" + new TokenInfo(c) : text.split("\\|", 2)[0];
        if (!text.startsWith(head)) throw new IllegalStateException("card text " + text + " doesn't start with " + head);
        Card printed = c.hasMergedCard() ? c.getTopMergedCard() : c;
        if (!c.isToken() && !head.equals(printed.getPaperCard().getName() + (printed.hasPaperFoil() ? "+" : ""))) {
            throw new IllegalStateException("card text " + text + " is not card " + c);
        }
        JsonObject o = new JsonObject();
        o.addProperty("id", c.getId());
        if (hidden) o.addProperty("hidden", true);
        else o.addProperty("name", c.isToken() ? script(c) : head);
        JsonObject counters = new JsonObject();
        StringBuilder extra = new StringBuilder();
        for (String f : text.substring(head.length()).split("\\|")) {
            if (f.startsWith("Id:") && Integer.parseInt(f.substring(3)) != c.getId()) {
                throw new IllegalStateException("card text " + text + " is not card " + c);
            } else if (f.isEmpty() || f.startsWith("Id:") || f.startsWith("Set:") || f.startsWith("Art:")) {
                continue; // the Position's own ID, and the printing, which the name stands for
            } else if (f.equals("Tapped")) {
                o.addProperty("tapped", true);
            } else if (f.equals("SummonSick")) {
                o.addProperty("sick", true);
            } else if (f.startsWith("Counters:")) {
                for (String kv : f.substring(9).split(",")) {
                    String[] e = kv.split("=");
                    counters.addProperty(e[0], Integer.parseInt(e[1]));
                }
                o.add("counters", counters);
            } else if (f.startsWith("AttachedTo:")) {
                o.addProperty("attached_to", Integer.parseInt(f.substring(11)));
            } else if (f.startsWith("Damage:")) {
                o.addProperty("damage", Integer.parseInt(f.substring(7)));
            } else if (f.equals("Transformed") || f.equals("Modal")) {
                o.addProperty("back_face", true);
            } else if (f.equals("OnAdventure")) {
                continue; // GameState writes it for every exiled Adventure card; the live permission decides (position)
            } else {
                extra.append('|').append(f);
            }
        }
        if (c.isToken() && !hidden) o.addProperty("token", true);
        SpellAbility spawn = c.getTokenSpawningAbility();
        if (c.isToken() && !hidden && spawn != null && spawn.getApi() == ApiType.Empower) o.addProperty("empower", spawn.getParam("Type"));
        if (sampled && !hidden) o.addProperty("sampled", true);
        if (extra.length() > 0) o.addProperty("extra", extra.toString());
        return o;
    }

    /**
     * The token script a token was made from. GameState's TokenInfo keeps only name, P/T, cost, colours, types and
     * keywords, so a Treasure reloaded through it couldn't be sacrificed for mana. A token with no script of its
     * own (a copy) can't be reloaded faithfully at all.
     */
    private static String script(Card c) {
        if (c.getPaperCard() instanceof PaperToken pt) {
            try {
                String script = pt.getImageFilename(1).split("\\|")[0];
                PaperToken t = StaticData.instance().getAllTokens().getToken(script);
                if (t != null && t.getRules() == pt.getRules()) return script;
            } catch (IndexOutOfBoundsException e) {
                // no image name to read the script from
            }
        }
        throw unsupported("token", c.getName());
    }

    /**
     * Reloads the export as history.py will (the next turn's UNTAP start, which loads this cleanup) and compares
     * views, with the export's hiding applied to the live one. Phase and active are left out, since the
     * reload is not stepped.
     */
    private static void roundTrip(JsonObject live, JsonObject pos) {
        Set<Integer> hide = new HashSet<>();
        for (String who : List.of("expert", "opponent")) {
            for (String z : ZONES) pos.getAsJsonObject(who).getAsJsonArray(z).forEach(e -> {
                if (e.getAsJsonObject().has("hidden")) hide.add(e.getAsJsonObject().get("id").getAsInt());
            });
        }
        JsonObject a = live.deepCopy();
        for (String who : List.of("expert", "opponent")) {
            for (String z : ZONES) {
                JsonArray cards = a.getAsJsonObject(who).getAsJsonArray(z);
                for (int i = 0; i < cards.size(); i++) {
                    int id = cards.get(i).getAsJsonObject().get("id").getAsInt();
                    if (hide.contains(id)) cards.set(i, View.hide(cards.get(i).getAsJsonObject()));
                }
            }
        }
        JsonObject next = pos.deepCopy();
        next.addProperty("turn", pos.get("turn").getAsInt() + 1);
        next.addProperty("active", pos.get("active").getAsString().equals("expert") ? "opponent" : "expert");
        next.addProperty("phase", "UNTAP");
        JsonObject b = View.of(Games.load(Position.fromJson(next), 0));
        for (JsonObject v : List.of(a, b)) {
            v.remove("phase");
            v.remove("active");
        }
        String d = View.difference(View.canon(a), View.canon(b), "");
        if (d != null) throw new Main.Failure("export_mismatch", d);
    }
}
