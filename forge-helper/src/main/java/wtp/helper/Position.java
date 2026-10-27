// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.FieldNamingPolicy;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import forge.StaticData;
import forge.card.CardSplitType;
import forge.item.PaperCard;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * The pipeline's input to Forge. Decoded with the same snake_case naming the view uses, so a position
 * and a view of it read alike. Gson passes null or 0 for an absent field (a record has no defaults), so the
 * nested records' constructors turn absent lists and maps into empty ones; fromJson checks what has no default.
 */
public record Position(int turn, PlayerPos expert, PlayerPos opponent) {
    private static final Gson GSON =
            new GsonBuilder().setFieldNamingPolicy(FieldNamingPolicy.LOWER_CASE_WITH_UNDERSCORES).create();

    /** The opponent's unseen cards are this; it cannot be cast or played, so it never acts on the expert's turn. */
    static final String PLACEHOLDER = "Wastes";

    public record PlayerPos(
            int life,
            int landsPlayed,
            List<CardPos> hand,
            List<CardPos> battlefield,
            List<CardPos> graveyard,
            List<CardPos> exile,
            List<CardPos> library,
            int handCount,
            int libraryCount) {
        public PlayerPos {
            hand = hand == null ? List.of() : hand;
            battlefield = battlefield == null ? List.of() : battlefield;
            graveyard = graveyard == null ? List.of() : graveyard;
            exile = exile == null ? List.of() : exile;
            library = library == null ? List.of() : library;
        }
    }

    public record CardPos(
            int id,
            String name,
            boolean tapped,
            boolean sick,
            Map<String, Integer> counters,
            Integer attachedTo,
            int damage,
            boolean token,
            boolean backFace,
            boolean onAdventure) {
        public CardPos {
            counters = counters == null ? Map.of() : counters;
        }
    }

    /**
     * Life and card ids are checked on the raw JSON because a primitive int cannot tell "absent" from 0.
     * A player at 0 life is dropped by Forge and a defaulted id would collide, so neither gets a default.
     */
    public static Position fromJson(JsonObject json) {
        for (String who : List.of("expert", "opponent")) {
            if (!json.has(who)) throw new BadRequest("missing " + who);
            JsonObject p = json.getAsJsonObject(who);
            if (!p.has("life") || p.get("life").getAsInt() <= 0) {
                throw new BadRequest(who + " needs life above 0");
            }
            for (String zone : List.of("hand", "battlefield", "graveyard", "exile", "library")) {
                if (!p.has(zone)) continue;
                for (var c : p.getAsJsonArray(zone)) {
                    if (!c.getAsJsonObject().has("id")) throw new BadRequest(who + " " + zone + " card needs id");
                }
            }
        }
        return GSON.fromJson(json, Position.class);
    }

    /** Every listed card, for the unknown-card check that runs before Forge is touched. */
    List<CardPos> allCards() {
        List<CardPos> cards = new ArrayList<>();
        for (PlayerPos p : List.of(expert, opponent)) {
            for (List<CardPos> zone : List.of(p.hand, p.battlefield, p.graveyard, p.exile, p.library)) {
                cards.addAll(zone);
            }
        }
        return cards;
    }

    /** Forge GameState text; the expert is p0 and acts, so the game starts in the expert's first main phase. */
    public List<String> toStateLines() {
        List<String> lines = new ArrayList<>(List.of("turn=" + turn, "activeplayer=p0", "activephase=MAIN1"));
        addPlayer(lines, "p0", expert);
        addPlayer(lines, "p1", opponent);
        return lines;
    }

    private static void addPlayer(List<String> lines, String p, PlayerPos pp) {
        lines.add(p + "life=" + pp.life);
        lines.add(p + "landsplayed=" + pp.landsPlayed);
        lines.add(p + "hand=" + zone(pp.hand, pp.handCount));
        lines.add(p + "battlefield=" + zone(pp.battlefield, 0));
        lines.add(p + "graveyard=" + zone(pp.graveyard, 0));
        lines.add(p + "exile=" + zone(pp.exile, 0));
        lines.add(p + "library=" + zone(pp.library, pp.libraryCount));
    }

    private static String zone(List<CardPos> cards, int placeholders) {
        List<String> parts = cards.stream().map(Position::text).collect(Collectors.toCollection(ArrayList::new));
        for (int i = 0; i < placeholders; i++) parts.add(PLACEHOLDER);
        return String.join(";", parts);
    }

    private static String text(CardPos c) {
        // A token's name is a Forge token script (file name under res/tokenscripts), not a card name;
        // GameState's "T:" prefix resolves it through the token database.
        StringBuilder sb = new StringBuilder(c.token ? "T:" : "").append(c.name()).append("|Id:").append(c.id());
        if (c.tapped) sb.append("|Tapped");
        if (c.sick) sb.append("|SummonSick");
        if (!c.counters.isEmpty()) {
            sb.append("|Counters:")
                    .append(new TreeMap<>(c.counters).entrySet().stream()
                            .map(e -> e.getKey() + "=" + e.getValue())
                            .collect(Collectors.joining(",")));
        }
        if (c.attachedTo != null) sb.append("|AttachedTo:").append(c.attachedTo);
        if (c.damage > 0) sb.append("|Damage:").append(c.damage);
        // Forge's loader reads both flags alike; this writes the one its own state saver would.
        if (c.backFace) sb.append(isModal(c.name) ? "|Modal" : "|Transformed");
        if (c.onAdventure) sb.append("|OnAdventure");
        return sb.toString();
    }

    private static boolean isModal(String name) {
        PaperCard pc = StaticData.instance().getCommonCards().getCard(name);
        return pc != null && pc.getRules().getSplitType() == CardSplitType.Modal;
    }
}
