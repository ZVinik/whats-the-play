// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import forge.game.Game;
import forge.game.GameObject;
import forge.game.card.Card;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Set;

/**
 * Option labels, and Decision 5's ID-free form of them. Labels name cards by ID, so the pipeline can follow a
 * line; the ID-free form decides which options are one option, so changing it merges or splits graph nodes.
 * Players are named absolutely ("expert", "opponent"), whichever player the controller decides for.
 */
final class Labels {
    /** Label fields whose integers are card IDs; Decision 5 compares labels with those replaced. */
    private static final Set<String> CARD_FIELDS =
            Set.of("card", "targets", "cards", "top", "bottom", "graveyard", "attackers", "at", "assign", "order");

    /** Card lists that are sets, not sequences: {Bears A, Giant} and {Giant, Bears B} are one attack. */
    private static final Set<String> UNORDERED = Set.of("attackers");

    private static final Set<String> PLAYERS = Set.of("expert", "opponent");

    private final Game game;
    private final Player expert;

    Labels(Game game, Player expert) {
        this.game = game;
        this.expert = expert;
    }

    static JsonObject label(String key, JsonElement value) {
        JsonObject o = new JsonObject();
        o.add(key, value);
        return o;
    }

    /**
     * The card a play is labelled with: a prepared creature's spell is cast from an exiled copy, which no later view
     * shows, so the label names the creature (as the view's prepared flag does).
     */
    static int castHost(SpellAbility sa) {
        Card creature = View.preparedCreature(sa.getHostCard());
        return (creature == null ? sa.getHostCard() : creature).getId();
    }

    JsonPrimitive entity(GameObject o) {
        if (o instanceof Card c) return new JsonPrimitive(c.getId());
        if (o instanceof Player p) return new JsonPrimitive(p == expert ? "expert" : "opponent");
        // A targeted spell is named by its card, as View.ref names a stack target.
        if (o instanceof SpellAbility sa) return new JsonPrimitive(sa.getHostCard().getId());
        throw new Unsupported("entity:" + o.getClass().getSimpleName());
    }

    <T extends GameObject> JsonArray entities(Collection<T> list) {
        JsonArray a = new JsonArray();
        list.forEach(o -> a.add(entity(o)));
        return a;
    }

    /**
     * {@code placed}: whether a library card's place tells two identical cards apart. Taking the top Forest or
     * the third card leaves different libraries; a scry re-places every card it looks at, so there it doesn't.
     */
    JsonObject idFree(JsonObject label, boolean placed) {
        JsonObject o = new JsonObject();
        label.entrySet().forEach(e -> {
            if (!CARD_FIELDS.contains(e.getKey())) {
                o.add(e.getKey(), e.getValue());
            } else if (e.getValue().isJsonArray()) {
                List<JsonElement> keys = new ArrayList<>();
                e.getValue().getAsJsonArray().forEach(x -> keys.add(cardKey(x, placed)));
                if (UNORDERED.contains(e.getKey())) keys.sort(Comparator.comparing(JsonElement::toString));
                JsonArray a = new JsonArray();
                keys.forEach(a::add);
                o.add(e.getKey(), a);
            } else if (e.getValue().isJsonObject()) {
                // A damage split, card ID (or the defending player) to amount: which of two identical blockers takes what is no difference.
                // `at` maps an attacker to the planeswalker it attacks: both are cards, so both are ID-free.
                List<String> parts = new ArrayList<>();
                e.getValue().getAsJsonObject().entrySet().forEach(x -> parts.add(
                        cardKey(PLAYERS.contains(x.getKey()) ? new JsonPrimitive(x.getKey())
                                : new JsonPrimitive(Integer.parseInt(x.getKey())), placed) + "="
                        + (e.getKey().equals("at") ? cardKey(x.getValue(), placed) : x.getValue())));
                parts.sort(null);
                JsonArray a = new JsonArray();
                parts.forEach(a::add);
                o.add(e.getKey(), a);
            } else {
                o.add(e.getKey(), cardKey(e.getValue(), placed));
            }
        });
        return o;
    }

    /** View.describe has no zone or controller, but the expert's Bears and the opponent's are different targets. */
    private JsonElement cardKey(JsonElement id, boolean placed) {
        if (id.isJsonObject()) {
            // A trigger-order entry: its host card is ID-free, its text stays, so only truly identical triggers collapse.
            JsonObject o = id.getAsJsonObject().deepCopy();
            o.add("card", cardKey(o.get("card"), placed));
            return o;
        }
        if (!id.isJsonPrimitive() || !id.getAsJsonPrimitive().isNumber()) return id;
        Card c = game.findById(id.getAsInt());
        JsonObject d = View.describe(c);
        d.addProperty("zone", String.valueOf(c.getZone() == null ? null : c.getZone().getZoneType()));
        d.addProperty("controller", c.getController() == expert ? "expert" : "opponent");
        if (placed && c.isInZone(ZoneType.Library)) d.addProperty("place", c.getZone().getCards().indexOf(c));
        return d;
    }
}
