// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import forge.card.CardStateName;
import forge.game.GameEntity;
import forge.game.card.Card;
import forge.game.card.CounterEnumType;
import forge.game.combat.Combat;
import forge.game.player.Player;
import forge.game.zone.ZoneType;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityStackInstance;
import forge.game.staticability.StaticAbility;
import forge.game.trigger.Trigger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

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
            // Shock at the Bears and Shock at the Giant are different positions; sub-abilities target too.
            s.add("targets", targets(l, si));
            // The same rule as TurnRunner's resolve step: a spell has no flag, so its bytes are unchanged. Forge reports a
            // copied spell as a spell with the original's name, so `copy` is the only thing telling the two apart.
            if (si.isTrigger()) s.addProperty("trigger", true);
            else if (!si.isSpell()) s.addProperty("ability", true);
            if (si.getSpellAbility().isCopied()) s.addProperty("copy", true);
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
                // Only a planeswalker: "at Jace" and "at the player" are different positions, but unchanged without one.
                if (c.getDefenderByAttacker(attacker) instanceof Card pw) a.addProperty("at", pw.getId());
                combat.add(a);
            }
        }
        v.add("combat", combat);
        return v;
    }

    /**
     * An Adventure's "you may cast the creature from exile" effect. Casting the adventure makes one worded "You may
     * cast EFFECTSOURCE." and loading an on_adventure card (GameState's OnAdventure) one worded "the card", so the
     * view shows neither and marks the card on_adventure instead. Known by what it does, not its name: only
     * may-play statics on the remembered card's non-Adventure face in exile, remembering only Adventure cards.
     */
    static boolean isAdventurePermission(Card e) {
        // Its triggers are ForgetOnMoved's bookkeeping, with no rules text of their own.
        if (e.getStaticAbilities().isEmpty() || !e.getReplacementEffects().isEmpty() || !e.getRemembered().iterator().hasNext()) return false;
        for (Trigger t : e.getTriggers()) if (t.hasParam("TriggerDescription")) return false;
        for (StaticAbility s : e.getStaticAbilities()) {
            String affected = s.getParam("Affected");
            if (!"True".equals(s.getParam("MayPlay")) || !"Exile".equals(s.getParam("AffectedZone"))
                    || affected == null || !affected.matches("Card\\.IsRemembered\\+(!|non)Adventure")) return false;
        }
        for (Object r : e.getRemembered()) if (!(r instanceof Card c && c.isAdventureCard())) return false;
        return true;
    }

    /**
     * The exiled copy of its spell that a creature's prepare effect remembers, or null if {@code e} is not one.
     * Forge keeps prepare as that copy, a command-zone effect granting its cast, and a leaves-play lambda, none of which
     * GameState writes, so the view and export show the whole as one flag on the creature. Known by shape, not by name:
     * the effect is its source's own, and its first remembered card is in exile in its prepared-spell state.
     */
    private static Card preparedCopy(Card e) {
        Card source = e.getEffectSource();
        if (source == null || !source.isInZone(ZoneType.Battlefield) || source.getPrepared() != e) return null;
        Object copy = e.getFirstRemembered();
        return copy instanceof Card c && c.isInZone(ZoneType.Exile)
                && c.getCurrentStateName() == CardStateName.PreparedSpell ? c : null;
    }

    static boolean isPreparedEffect(Card e) {
        return preparedCopy(e) != null;
    }

    /** IDs of the exiled copies prepared creatures let their controllers cast; the view and export leave them out. */
    static Set<Integer> preparedCopies(Games.Loaded l) {
        Set<Integer> ids = new HashSet<>();
        for (Player p : List.of(l.expert(), l.opponent())) {
            for (Card e : p.getCardsIn(ZoneType.Command)) {
                Card copy = preparedCopy(e);
                if (copy != null) ids.add(copy.getId());
            }
        }
        return ids;
    }

    /** The creature whose prepare effect remembers {@code copy}: the card a cast of the copy is labelled with. */
    static Card preparedCreature(Card copy) {
        for (Player p : copy.getGame().getPlayers()) {
            for (Card e : p.getCardsIn(ZoneType.Command)) if (preparedCopy(e) == copy) return e.getEffectSource();
        }
        return null;
    }

    /** IDs of the cards on an adventure: those an adventure permission remembers. */
    static Set<Integer> onAdventure(Games.Loaded l) {
        Set<Integer> ids = new HashSet<>();
        for (Player p : List.of(l.expert(), l.opponent())) {
            for (Card e : p.getCardsIn(ZoneType.Command)) {
                if (isAdventurePermission(e)) e.getRemembered().forEach(r -> ids.add(((Card) r).getId()));
            }
        }
        return ids;
    }

    private static JsonObject player(Games.Loaded l, Player p) {
        Set<Integer> adventuring = onAdventure(l);
        Set<Integer> copies = preparedCopies(l);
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
                if (copies.contains(c.getId())) continue; // shown as its creature's prepared flag
                JsonObject shown;
                if (l.hiddenIds().contains(c.getId())) {
                    shown = hide(card(c));
                } else {
                    shown = card(c);
                    if (adventuring.contains(c.getId())) shown.addProperty("on_adventure", true);
                    shown.add("abilities", abilities(c));
                    if (l.sampledIds().contains(c.getId())) shown.addProperty("sampled", true);
                }
                // Here, not in card, so describe's labels don't change; after hide, which keeps only card's fields.
                Card host = untilHost(c);
                if (host != null) shown.addProperty("until_leaves", host.getId());
                links(l, c, shown);
                zone.add(shown);
            }
            o.add(ZONES[i], zone);
        }
        // Forge makes "until end of turn" rules (can't block, the next damage is prevented) as effect cards here.
        JsonArray command = new JsonArray();
        for (Card e : p.getCardsIn(ZoneType.Command)) {
            if (isAdventurePermission(e) || isPreparedEffect(e)) continue; // shown as on_adventure and prepared
            JsonObject d = effect(e);
            d.addProperty("id", e.getId());
            JsonArray affects = new JsonArray();
            e.getRemembered().forEach(r -> affects.add(ref(l, r)));
            d.add("affects", affects);
            command.add(d);
        }
        o.add("command", command);
        return o;
    }

    /**
     * State GameState saves only in a card's extra: which host an exiled card is with (O-Ring's return reads it),
     * a choice made as it entered, what it remembers. Unseen by the view, two ends differing only here would share
     * a fingerprint and merge key, and the round trip would pass a reload that lost it. Each key is absent when
     * empty, so a view without such state fingerprints as before.
     */
    private static void links(Games.Loaded l, Card c, JsonObject shown) {
        Card host = c.getExiledWith();
        if (c.isInZone(ZoneType.Exile) && host != null && inShownZone(l, host.getId())) shown.addProperty("exiled_with", host.getId());
        if (c.isFaceDown()) shown.addProperty("face_down", true);
        if (c.hasChosenType()) shown.addProperty("chosen_type", c.getChosenType());
        if (c.hasChosenType2()) shown.addProperty("chosen_type2", c.getChosenType2());
        List<JsonElement> colors = new ArrayList<>();
        c.getChosenColors().forEach(x -> colors.add(new JsonPrimitive(x)));
        if (!colors.isEmpty()) shown.add("chosen_colors", sorted(colors));
        List<JsonElement> named = new ArrayList<>();
        c.getNamedCards().forEach(x -> named.add(new JsonPrimitive(x)));
        if (!named.isEmpty()) shown.add("named_cards", asArray(named));
        refs(l, shown, "remembered", c.getRemembered());
        refs(l, shown, "imprinted", c.getImprintedCards());
        refs(l, shown, "chosen_cards", c.getChosenCards());
    }

    /**
     * Whether an ExiledWith link survives a reload. GameState's loader resolves it by ID and drops it when no card
     * has that ID, and an export carries an ID for each card in a shown zone; one moved between them (a resolved
     * spell) keeps its ID. A host that ceased to exist (a token) leaves a link Forge only ever compares with a live
     * card's ID, so nothing reads it. The other links are left shown: the loader keeps a dangling remembered card
     * (as null), and an imprinted or chosen card is read for itself, so losing one must stay a mismatch.
     */
    private static boolean inShownZone(Games.Loaded l, int id) {
        Card c = l.game().findById(id);
        return c != null && c.getZone() != null && List.of(ZONE_TYPES).contains(c.getZone().getZoneType());
    }

    private static void refs(Games.Loaded l, JsonObject shown, String key, Iterable<?> of) {
        JsonArray a = new JsonArray();
        of.forEach(o -> a.add(ref(l, o)));
        if (!a.isEmpty()) shown.add(key, a);
    }

    /**
     * The host an exiled card returns from when the host leaves the battlefield (Banisher Priest's), or null. Forge
     * keeps the card on the host's list while it waits and takes it off when it leaves exile otherwise.
     */
    static Card untilHost(Card c) {
        Card h = c.getExiledWith();
        return h != null && c.isInZone(ZoneType.Exile) && h.getUntilLeavesBattlefield().contains(c) ? h : null;
    }

    /** A card by ID, a player by role; anything else an effect remembers (a number, a name) as its text. */
    /** A stack item's targets, sub-abilities included, as the stack view and an option's {@code targets} write them. */
    static JsonArray targets(Games.Loaded l, SpellAbilityStackInstance si) {
        JsonArray targets = new JsonArray();
        for (SpellAbility sa = si.getSpellAbility(); sa != null; sa = sa.getSubAbility()) {
            if (sa.getTargets() != null) sa.getTargets().forEach(t -> targets.add(ref(l, t)));
        }
        return targets;
    }

    private static JsonElement ref(Games.Loaded l, Object o) {
        if (o instanceof Card c) return new JsonPrimitive(c.getId());
        if (o instanceof Player p) return new JsonPrimitive(p == l.expert() ? "expert" : "opponent");
        if (o instanceof SpellAbility sa) return new JsonPrimitive(sa.getHostCard().getId());
        return new JsonPrimitive(String.valueOf(o));
    }

    /**
     * An effect card without its ID or what it affects: its name, with the source's ID taken out (Forge names
     * an effect after its source card's display text, ID included), and the rules text of what it does.
     */
    private static JsonObject effect(Card e) {
        String name = e.getName();
        Card src = e.getEffectSource();
        if (src != null) {
            String tag = " (" + src.getId() + ")";
            int at = name.indexOf(tag);
            if (at >= 0) name = src.getName() + name.substring(at + tag.length());
        }
        List<JsonElement> text = new ArrayList<>();
        e.getStaticAbilities().forEach(a -> text.add(param(a.getParam("Description"))));
        e.getTriggers().forEach(t -> text.add(param(t.getParam("TriggerDescription"))));
        e.getReplacementEffects().forEach(r -> text.add(param(r.getParam("Description"))));
        JsonObject o = new JsonObject();
        o.addProperty("name", name);
        o.add("text", sorted(text));
        return o;
    }

    /**
     * A card's spell and activated abilities, triggers and statics, as their rules text. Not in describe's labels,
     * only the view: it is what lets an export's round trip see a lost ability (a Treasure reloaded without its
     * mana ability, GameState's TokenInfo).
     */
    private static JsonArray abilities(Card c) {
        List<JsonElement> text = new ArrayList<>();
        c.getSpellAbilities().forEach(a -> text.add(new JsonPrimitive(a.toString())));
        c.getTriggers().forEach(t -> text.add(new JsonPrimitive(t.toString())));
        c.getStaticAbilities().forEach(s -> text.add(new JsonPrimitive(s.toString())));
        return sorted(text);
    }

    /** The first place two canonical forms differ, as a path and both sides; a whole card where a card differs. */
    static String difference(JsonElement a, JsonElement b, String path) {
        if (Objects.equals(a, b)) return null;
        if (a != null && b != null && a.isJsonObject() && b.isJsonObject()) {
            Set<String> keys = new TreeSet<>(a.getAsJsonObject().keySet());
            keys.addAll(b.getAsJsonObject().keySet());
            for (String k : keys) {
                String d = difference(a.getAsJsonObject().get(k), b.getAsJsonObject().get(k), path + "." + k);
                if (d != null) return d;
            }
        }
        if (a != null && b != null && a.isJsonArray() && b.isJsonArray()) {
            JsonArray x = a.getAsJsonArray(), y = b.getAsJsonArray();
            for (int i = 0; ; i++) {
                JsonElement u = i < x.size() ? x.get(i) : null, v = i < y.size() ? y.get(i) : null;
                if (!Objects.equals(u, v)) return path + "[" + i + "]: " + u + " vs " + v;
            }
        }
        return path + ": " + a + " vs " + b;
    }

    private static JsonElement param(String s) {
        return new JsonPrimitive(s == null ? "" : s);
    }

    private static JsonObject card(Card c) {
        JsonObject o = new JsonObject();
        o.addProperty("id", c.getId());
        o.addProperty("name", c.getName());
        o.addProperty("tapped", c.isTapped());
        // Only a permanent can be summoning sick; Forge keeps the flag on a creature that died or was bounced, and
        // it would split positions that are the same (and a reload clears it).
        if (c.isInZone(ZoneType.Battlefield)) o.addProperty("sick", c.isSick());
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
        // Absent unless true, so a view with no prepared creature fingerprints as before. In describe too: a prepared
        // creature is not the same target as its unprepared twin.
        if (c.isPrepared()) o.addProperty("prepared", true);
        // Granted keywords (Jump's flying, a hidden "can't block") change what the card can do, not its stats.
        List<JsonElement> keywords = new ArrayList<>();
        c.getKeywords().forEach(k -> keywords.add(new JsonPrimitive(k.getOriginal())));
        c.getHiddenExtrinsicKeywords().forEach(k -> keywords.add(new JsonPrimitive(k)));
        o.add("keywords", sorted(keywords));
        return o;
    }

    /**
     * A card with no IDs, as option labels and payments compare cards: an attachment carries its host's
     * description, and a card carries what is attached to it and the effects on it, since those change
     * what choosing it does (the pacified Bears can't attack).
     */
    public static JsonObject describe(Card c) {
        Map<Integer, JsonObject> byId = new HashMap<>();
        if (c.getEntityAttachedTo() instanceof Card h) byId.put(h.getId(), card(h));
        JsonObject o = strip(card(c), byId);
        List<JsonElement> attached = new ArrayList<>();
        c.getAttachedCards().forEach(a -> {
            JsonObject d = card(a);
            d.remove("attached_to");
            attached.add(strip(d, byId));
        });
        o.add("attachments", sorted(attached));
        List<JsonElement> effects = new ArrayList<>();
        for (Player p : c.getGame().getPlayers()) {
            for (Card e : p.getCardsIn(ZoneType.Command)) {
                for (Object r : e.getRemembered()) if (r == c) effects.add(effect(e));
            }
        }
        o.add("effects", sorted(effects));
        return o;
    }

    private static JsonArray sorted(List<JsonElement> items) {
        items.sort(Comparator.comparing(JsonElement::toString));
        return asArray(items);
    }

    private static JsonArray asArray(List<JsonElement> items) {
        JsonArray a = new JsonArray();
        items.forEach(a::add);
        return a;
    }

    /** Fields holding IDs of other objects; the fingerprint replaces each ID with that object's description. */
    private static final Set<String> REFS = Set.of("attached_to", "affects", "targets", "until_leaves", "exiled_with",
            "remembered", "imprinted", "chosen_cards");

    /** Reference lists with no order of their own; a spell's targets keep theirs, each slot its own role. */
    private static final Set<String> REF_SETS = Set.of("affects", "remembered", "imprinted", "chosen_cards");

    /**
     * All a hidden card shows: whether it is there and its state, never what it is. Links and choices are state
     * (an exiled card's host, a face-down card), so they show; Export keeps them in a hidden card's extra too.
     */
    private static final Set<String> HIDDEN_STATE = Set.of("hidden", "tapped", "counters", "attached_to", "damage", "until_leaves",
            "exiled_with", "face_down", "chosen_type", "chosen_type2", "chosen_colors", "named_cards", "remembered", "imprinted",
            "chosen_cards");

    /** A view card as unseen: its state where it differs from a fresh card, so one in hand or library is {id, hidden}. */
    static JsonObject hide(JsonObject card) {
        JsonObject h = new JsonObject();
        h.add("id", card.get("id"));
        h.addProperty("hidden", true);
        card.entrySet().forEach(e -> {
            if (HIDDEN_STATE.contains(e.getKey()) && !List.of("false", "0", "{}").contains(e.getValue().toString())) h.add(e.getKey(), e.getValue());
        });
        return h;
    }

    private static JsonObject strip(JsonObject card, Map<Integer, JsonObject> byId) {
        JsonObject o = new JsonObject();
        boolean hidden = card.has("hidden");
        card.entrySet().forEach(e -> {
            if (e.getKey().equals("id") || hidden && !HIDDEN_STATE.contains(e.getKey())) return;
            if (!REFS.contains(e.getKey())) {
                o.add(e.getKey(), e.getValue());
            } else if (e.getValue().isJsonArray()) {
                List<JsonElement> refs = new ArrayList<>();
                e.getValue().getAsJsonArray().forEach(r -> refs.add(resolve(r, byId)));
                o.add(e.getKey(), REF_SETS.contains(e.getKey()) ? sorted(refs) : asArray(refs));
            } else {
                o.add(e.getKey(), resolve(e.getValue(), byId));
            }
        });
        return o;
    }

    private static JsonElement resolve(JsonElement ref, Map<Integer, JsonObject> byId) {
        if (!ref.isJsonPrimitive() || !ref.getAsJsonPrimitive().isNumber()) return ref; // a player, by role
        JsonObject target = byId.get(ref.getAsInt());
        // Something no zone shows (a card on the stack) keeps its ID, so positions differing in it never merge.
        if (target == null) return ref;
        JsonObject o = target.deepCopy();
        o.remove("id");
        // One level only: the referenced object's own references are dropped, so a cycle can't recurse.
        REFS.forEach(o::remove);
        return o;
    }

    /**
     * The fingerprint with {@code tapped} cleared on the non-active player's lands that their next untap step
     * will untap. Those taps change nothing before then: that player gets no turn in between, and replay mode
     * (turn_replay.py's {@code no_mana_request}) rejects any mana they would pay from such lands on the active player's turn.
     * <p>
     * The active player's lands keep their taps. The mana a player leaves up is a real choice that the other
     * player's turn can prove (an instant cast from the Island left untapped), so ends differing in it are
     * different histories (user, 2026-10-28). Which of two Forests is tapped still makes one key: canon
     * replaces IDs with descriptions and sorts the battlefield, so the active side's lands count as a multiset.
     * <p>
     * A tap is kept wherever untapping is in doubt: a land Forge says won't untap (exert, "doesn't untap during
     * your next untap step", an Untap replacement), a stun counter, a player whose untap step is restricted, and
     * a land creature, which tapped can't block on this turn. Keeping a tap only costs histories. The view has
     * no card types, so the lands are looked up in the live game.
     */
    static String mergeKey(Games.Loaded l, JsonObject view) {
        Set<Integer> untapping = new HashSet<>();
        // From the players, not the game: Forge drops a player who has lost from the game's list.
        for (Player p : List.of(l.expert(), l.opponent())) {
            if (p == l.active() || restrictsUntap(p)) continue;
            p.getCardsIn(ZoneType.Battlefield).forEach(c -> {
                if (c.isLand() && !c.isCreature() && c.getCounters(CounterEnumType.STUN) == 0 && c.canUntap(c.getController(), true)) {
                    untapping.add(c.getId());
                }
            });
        }
        return fingerprint(withoutTaps(view, untapping));
    }

    /**
     * The key real blocks are looked up by: the fingerprint with {@code tapped} cleared on the active player's
     * (the expert's) lands that are not creatures. Which of those lands the expert left untapped can't change
     * how the real opponent blocked, since the opponent can't respond this turn, so paying with either of two
     * lands reaches the same blocks. Kept: a land creature's tap (tapped, it can't attack or block) and the
     * opponent's taps (they pay block costs). The AI's seed keeps the plain fingerprint, so its blocks elsewhere
     * don't move.
     */
    static String blockKey(Games.Loaded l, JsonObject view) {
        Set<Integer> lands = new HashSet<>();
        l.active().getCardsIn(ZoneType.Battlefield).forEach(c -> {
            if (c.isLand() && !c.isCreature()) lands.add(c.getId());
        });
        return fingerprint(withoutTaps(view, lands));
    }

    private static JsonObject withoutTaps(JsonObject view, Set<Integer> ids) {
        JsonObject v = view.deepCopy();
        for (String who : new String[] {"expert", "opponent"}) {
            v.getAsJsonObject(who).getAsJsonArray("battlefield").forEach(e -> {
                if (ids.contains(e.getAsJsonObject().get("id").getAsInt())) e.getAsJsonObject().remove("tapped");
            });
        }
        return v;
    }

    /** Keywords that make Untap choose which permanents untap (Untap.doUntap), so none can be assumed to. */
    private static boolean restrictsUntap(Player p) {
        for (var k : p.getKeywords()) {
            if (k.getOriginal().startsWith("UntapAdjust") || k.getOriginal().startsWith("OnlyUntapChosen")) return true;
        }
        return false;
    }

    public static String fingerprint(JsonObject view) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(canon(view).toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** What the fingerprint hashes: IDs replaced by descriptions, and every zone but the library sorted. */
    static JsonObject canon(JsonObject view) {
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
                p.add(z, z.equals("library") ? asArray(cards) : sorted(cards));
            }
            if (src.has("command")) { // optional, as pool is
                List<JsonElement> effects = new ArrayList<>();
                src.getAsJsonArray("command").forEach(e -> effects.add(strip(e.getAsJsonObject(), byId)));
                p.add("command", sorted(effects));
            }
            canon.add(who, p);
        }
        JsonArray stack = new JsonArray();
        view.getAsJsonArray("stack").forEach(e -> stack.add(strip(e.getAsJsonObject(), byId)));
        canon.add("stack", stack);
        List<JsonElement> combat = new ArrayList<>();
        view.getAsJsonArray("combat").forEach(e -> {
            JsonObject a = new JsonObject();
            a.add("attacker", strip(byId.get(e.getAsJsonObject().get("attacker").getAsInt()), byId));
            List<JsonElement> blockers = new ArrayList<>();
            e.getAsJsonObject().getAsJsonArray("blockers").forEach(b -> blockers.add(strip(byId.get(b.getAsInt()), byId)));
            a.add("blockers", sorted(blockers));
            // A planeswalker that left combat is on no battlefield; its attackers stay "at" it and deal nothing.
            if (e.getAsJsonObject().has("at")) {
                JsonObject pw = byId.get(e.getAsJsonObject().get("at").getAsInt());
                a.add("at", pw == null ? new JsonPrimitive("gone") : strip(pw, byId));
            }
            combat.add(a);
        });
        canon.add("combat", sorted(combat));
        return canon;
    }
}
