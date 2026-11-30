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
public record Position(int turn, String active, String phase, PlayerPos expert, PlayerPos opponent) {
    public Position {
        active = active == null ? "expert" : active;
        phase = phase == null ? "MAIN1" : phase;
    }

    private static final Gson GSON =
            new GsonBuilder().setFieldNamingPolicy(FieldNamingPolicy.LOWER_CASE_WITH_UNDERSCORES).create();

    /** Unseen cards, in any zone, are this: a basic land, so it is never cast; only a land drop can play it. */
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
            int libraryCount,
            boolean enduringStory) {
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
            boolean onAdventure,
            boolean hidden,
            boolean sampled,
            boolean untilLeaves,
            boolean prepared,
            String extra,
            String empower) {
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
        Position p = GSON.fromJson(json, Position.class);
        if (!List.of("expert", "opponent").contains(p.active)) throw new BadRequest("active must be expert or opponent");
        if (!List.of("UNTAP", "MAIN1").contains(p.phase)) throw new BadRequest("phase must be UNTAP or MAIN1");
        for (PlayerPos pp : List.of(p.expert, p.opponent)) {
            for (List<CardPos> zone : List.of(pp.hand, pp.battlefield, pp.graveyard, pp.library)) {
                for (CardPos c : zone) if (c.untilLeaves) throw new BadRequest("until_leaves outside exile: card " + c.id);
            }
            for (CardPos c : pp.exile) {
                // Games.load finds the host only through the link; a hidden card would return as a placeholder.
                if (c.untilLeaves && (c.hidden || c.extra == null || !c.extra.contains("|ExiledWith:"))) {
                    throw new BadRequest("until_leaves needs a known card with an ExiledWith link: card " + c.id);
                }
            }
        }
        for (PlayerPos pp : List.of(p.expert, p.opponent)) {
            for (List<CardPos> zone : List.of(pp.hand, pp.graveyard, pp.exile, pp.library)) {
                for (CardPos c : zone) if (c.prepared) throw new BadRequest("prepared outside the battlefield: card " + c.id);
            }
            // Only a known creature can be re-prepared: a hidden one has no spell to copy.
            for (CardPos c : pp.battlefield) if (c.prepared && c.hidden) throw new BadRequest("prepared needs a known card: card " + c.id);
            for (List<CardPos> zone : List.of(pp.hand, pp.graveyard, pp.exile, pp.library)) {
                for (CardPos c : zone) if (c.empower != null) throw new BadRequest("empower outside the battlefield: card " + c.id);
            }
            for (CardPos c : pp.battlefield) if (c.empower != null && (c.hidden || !c.token)) throw new BadRequest("empower needs a known token: card " + c.id);
        }
        for (CardPos c : p.allCards()) {
            // A ';' would split the card in two and a newline end the state line, so either would inject state.
            if (c.extra != null && (!c.extra.startsWith("|") || c.extra.matches("(?s).*[;\r\n].*"))) {
                throw new BadRequest("extra must start with | and hold no ; or newline: " + c.extra);
            }
            // Games.empower writes the type into an ability script.
            if (c.empower != null && !c.empower.matches("[A-Za-z]+")) throw new BadRequest("empower must be a type name: " + c.empower);
        }
        return p;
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

    /**
     * Forge GameState text; the expert is p0. An UNTAP start can't be loaded at the untap step: the loader's
     * devModeSet never runs a step's start, so the untap, the end of summoning sickness and the draw would be
     * skipped. It loads the other player's cleanup of the turn before instead, which TurnRunner steps out of
     * through Forge's own turn change (incrementing the turn, which is also what skips turn 1's draw).
     */
    public List<String> toStateLines() {
        boolean untap = phase.equals("UNTAP");
        boolean expertLoads = active.equals("expert") != untap;
        List<String> lines = new ArrayList<>(List.of(
                "turn=" + (untap ? turn - 1 : turn),
                "activeplayer=" + (expertLoads ? "p0" : "p1"),
                "activephase=" + (untap ? "CLEANUP" : "MAIN1")));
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
        // GameState's "T:" prefix resolves it through the token database. A hidden card is unseen only in its
        // identity: its state (a tap, counters, an ExiledWith link) is loaded onto the placeholder.
        String head = c.hidden ? PLACEHOLDER : (c.token ? "T:" : "") + c.name();
        StringBuilder sb = new StringBuilder(head).append("|Id:").append(c.id());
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
        if (c.backFace && !c.hidden) sb.append(isModal(c.name) ? "|Modal" : "|Transformed");
        if (c.onAdventure) sb.append("|OnAdventure");
        if (c.extra != null) sb.append(c.extra);
        return sb.toString();
    }

    private static boolean isModal(String name) {
        PaperCard pc = StaticData.instance().getCommonCards().getCard(name);
        return pc != null && pc.getRules().getSplitType() == CardSplitType.Modal;
    }
}
