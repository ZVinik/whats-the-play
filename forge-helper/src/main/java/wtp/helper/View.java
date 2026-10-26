// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import forge.game.GameEntity;
import forge.game.card.Card;
import forge.game.combat.Combat;
import forge.game.player.Player;
import forge.game.zone.ZoneType;
import forge.game.spellability.SpellAbilityStackInstance;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * What the pipeline sees of a game, and the fingerprint of it. The fingerprint is computed from the view
 * alone (never from live Forge objects) so the same function can dedupe views the pipeline has stored.
 */
public final class View {
    private static final String[] ZONES = {"hand", "battlefield", "graveyard", "exile", "library"};
    private static final ZoneType[] ZONE_TYPES = {
        ZoneType.Hand, ZoneType.Battlefield, ZoneType.Graveyard, ZoneType.Exile, ZoneType.Library
    };

    private View() {}

    public static JsonObject of(Games.Loaded l) {
        JsonObject v = new JsonObject();
        var ph = l.game().getPhaseHandler();
        v.addProperty("turn", ph.getTurn());
        v.addProperty("phase", ph.getPhase().name());
        v.addProperty("active", ph.getPlayerTurn() == l.expert() ? "expert" : "opponent");
        v.add("expert", player(l, l.expert()));
        v.add("opponent", player(l, l.opponent()));
        JsonArray stack = new JsonArray();
        for (SpellAbilityStackInstance si : l.game().getStack()) {
            // No stack-instance id: Forge draws it from a JVM-wide counter, so it would differ between
            // replays of the same path and break byte-identical output.
            JsonObject s = new JsonObject();
            s.addProperty("name", si.getSpellAbility().getHostCard().getName());
            s.addProperty("controller", si.getActivatingPlayer() == l.expert() ? "expert" : "opponent");
            stack.add(s);
        }
        v.add("stack", stack);
        JsonArray combat = new JsonArray();
        Combat c = l.game().getCombat();
        if (c != null) {
            for (Card attacker : c.getAttackers()) {
                JsonObject a = new JsonObject();
                a.addProperty("attacker", attacker.getId());
                JsonArray blockers = new JsonArray();
                c.getBlockers(attacker).forEach(b -> blockers.add(b.getId()));
                a.add("blockers", blockers);
                combat.add(a);
            }
        }
        v.add("combat", combat);
        return v;
    }

    private static JsonObject player(Games.Loaded l, Player p) {
        JsonObject o = new JsonObject();
        o.addProperty("life", p.getLife());
        o.addProperty("lands_played", p.getLandsPlayedThisTurn());
        // Floating mana is part of the position until the step ends (a filter's extra mana, Decision 6).
        JsonArray pool = new JsonArray();
        ManaPayments.pool(p).forEach(b -> pool.add(ManaPayments.colorName(b)));
        o.add("pool", pool);
        for (int i = 0; i < ZONES.length; i++) {
            JsonArray zone = new JsonArray();
            for (Card c : p.getCardsIn(ZONE_TYPES[i])) {
                if (l.hiddenIds().contains(c.getId())) {
                    JsonObject h = new JsonObject();
                    h.addProperty("id", c.getId());
                    h.addProperty("hidden", true);
                    zone.add(h);
                } else {
                    zone.add(card(c));
                }
            }
            o.add(ZONES[i], zone);
        }
        return o;
    }

    private static JsonObject card(Card c) {
        JsonObject o = new JsonObject();
        o.addProperty("id", c.getId());
        o.addProperty("name", c.getName());
        o.addProperty("tapped", c.isTapped());
        o.addProperty("sick", c.isSick());
        // Sorted keys keep the text, and so the fingerprint, independent of hash order.
        Map<String, Integer> counters = new TreeMap<>();
        c.getCounters().entrySet().forEach(e -> counters.put(e.getElement().toString(), e.getCount()));
        JsonObject cs = new JsonObject();
        counters.forEach(cs::addProperty);
        o.add("counters", cs);
        GameEntity host = c.getEntityAttachedTo();
        if (host instanceof Card h) o.addProperty("attached_to", h.getId());
        o.addProperty("damage", c.getDamage());
        o.addProperty("power", c.getNetPower());
        o.addProperty("toughness", c.getNetToughness());
        o.addProperty("token", c.isToken());
        return o;
    }

    /** A card with no IDs: an attachment carries its host's description in place of the host's ID. */
    public static JsonObject describe(Card c) {
        Map<Integer, JsonObject> byId = new HashMap<>();
        if (c.getEntityAttachedTo() instanceof Card h) byId.put(h.getId(), card(h));
        return strip(card(c), byId);
    }

    private static JsonObject strip(JsonObject card, Map<Integer, JsonObject> byId) {
        JsonObject o = new JsonObject();
        if (card.has("hidden")) {
            o.addProperty("hidden", true);
            return o;
        }
        card.entrySet().forEach(e -> {
            if (e.getKey().equals("id")) return;
            if (e.getKey().equals("attached_to")) {
                // One level only: the host's own attachment is dropped, so a cycle can't recurse.
                JsonObject host = byId.get(e.getValue().getAsInt()).deepCopy();
                host.remove("id");
                host.remove("attached_to");
                o.add(e.getKey(), host);
            } else {
                o.add(e.getKey(), e.getValue());
            }
        });
        return o;
    }

    public static String fingerprint(JsonObject view) {
        Map<Integer, JsonObject> byId = new HashMap<>();
        for (String who : new String[] {"expert", "opponent"}) {
            for (String z : ZONES) {
                view.getAsJsonObject(who).getAsJsonArray(z).forEach(e -> byId.put(e.getAsJsonObject().get("id").getAsInt(), e.getAsJsonObject()));
            }
        }
        JsonObject canon = new JsonObject();
        canon.add("turn", view.get("turn"));
        canon.add("phase", view.get("phase"));
        canon.add("active", view.get("active"));
        for (String who : new String[] {"expert", "opponent"}) {
            JsonObject src = view.getAsJsonObject(who);
            JsonObject p = new JsonObject();
            p.add("life", src.get("life"));
            p.add("lands_played", src.get("lands_played"));
            if (src.has("pool")) p.add("pool", src.get("pool")); // optional so views built by hand still fingerprint
            for (String z : ZONES) {
                List<JsonElement> cards = new ArrayList<>();
                src.getAsJsonArray(z).forEach(e -> cards.add(strip(e.getAsJsonObject(), byId)));
                // Library order is the draw order; every other zone is a multiset, so identical cards swap freely.
                if (!z.equals("library")) cards.sort(java.util.Comparator.comparing(JsonElement::toString));
                JsonArray arr = new JsonArray();
                cards.forEach(arr::add);
                p.add(z, arr);
            }
            canon.add(who, p);
        }
        JsonArray stack = new JsonArray();
        view.getAsJsonArray("stack").forEach(e -> {
            JsonObject s = e.getAsJsonObject().deepCopy();
            s.remove("id");
            stack.add(s);
        });
        canon.add("stack", stack);
        List<JsonElement> combat = new ArrayList<>();
        view.getAsJsonArray("combat").forEach(e -> {
            JsonObject a = new JsonObject();
            a.add("attacker", strip(byId.get(e.getAsJsonObject().get("attacker").getAsInt()), byId));
            List<JsonElement> blockers = new ArrayList<>();
            e.getAsJsonObject().getAsJsonArray("blockers").forEach(b -> blockers.add(strip(byId.get(b.getAsInt()), byId)));
            blockers.sort(java.util.Comparator.comparing(JsonElement::toString));
            JsonArray bs = new JsonArray();
            blockers.forEach(bs::add);
            a.add("blockers", bs);
            combat.add(a);
        });
        combat.sort(java.util.Comparator.comparing(JsonElement::toString));
        JsonArray combatArr = new JsonArray();
        combat.forEach(combatArr::add);
        canon.add("combat", combatArr);
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(canon.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
