// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import forge.card.CardType;
import forge.game.CardTraitBase;
import forge.game.Game;
import forge.game.ability.ApiType;
import forge.game.card.Card;
import forge.game.replacement.ReplacementEffect;
import forge.game.spellability.SpellAbility;
import forge.game.trigger.Trigger;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * A creature type is a choice only through what it can match: a type some real card shows or a type nothing
 * shows. A card shows the types in its type line and those its rules text names, plural or not; a sampled
 * card is a real decklist card (only its place is a guess), a hidden one has no identity. Types no card shows
 * all act alike, so one stands for them; that is exact while a choice only counts creatures now (Orcrist).
 * A lasting choice (An Unexpected Party's anthem) keeps matching cards no one has seen yet, the opponent's
 * and new tokens, where the stand-in and the type it replaces differ: taking it rejects, so the game is
 * dropped rather than kept with a guessed type. A changeling's "every type" is deliberately ignored: it acts
 * like the unmentioned types the representative already covers, and counting it would make every type an option.
 */
final class CreatureTypes {
    private CreatureTypes() {}

    /** The types worth offering, in {@code types}' order; {@code absent} is the one standing for all unshown types. */
    record Options(List<String> types, String absent) {}

    static Options options(Game game, Set<Integer> hidden, List<String> types) {
        Set<String> subtypes = new HashSet<>();
        StringBuilder rules = new StringBuilder();
        for (Card c : game.getCardsIn(Arrays.asList(ZoneType.values()))) {
            if (hidden.contains(c.getId())) continue;
            subtypes.addAll(c.getType().getSubtypes());
            rules.append(c.getOracleText()).append('\n');
        }
        List<String> options = new ArrayList<>();
        String absent = null;
        for (String t : types) {
            Pattern named = Pattern.compile("\\b(" + Pattern.quote(t) + "|" + Pattern.quote(CardType.getPluralType(t)) + ")\\b");
            if (subtypes.contains(t) || named.matcher(rules).find()) options.add(t);
            else if (absent == null) {
                options.add(t);
                absent = t;
            }
        }
        return new Options(options, absent);
    }

    /**
     * Whether a chosen type is read after the choosing ability finishes. ChooseTypeEffect stores every choice on
     * the host (setChosenType) the same way, Orcrist's and An Unexpected Party's alike, so what tells them apart
     * is the reader: Orcrist's only reader is the choice's own sub-ability (its Treasure count), the Party's is a
     * static ability. Any host trait outside the choosing chain that mentions ChosenType, directly or through
     * its SVars, makes the choice lasting; so does any other way of choosing a creature type (AnnounceType,
     * a text change) and a noted type. A trait wrongly kept in the scan can only over-reject.
     */
    static boolean lasting(SpellAbility sa) {
        if (sa.getApi() != ApiType.ChooseType || sa.hasParam("Note")) return true;
        Card host = sa.getHostCard();
        List<CardTraitBase> readers = new ArrayList<>(host.getStaticAbilities());
        for (Trigger t : host.getTriggers()) if (t != sa.getTrigger()) readers.add(t);
        for (ReplacementEffect r : host.getReplacementEffects()) if (r != sa.getReplacementEffect()) readers.add(r);
        for (SpellAbility s : host.getSpellAbilities()) if (s != sa.getRootAbility()) readers.add(s);
        Set<String> seen = new HashSet<>();
        for (CardTraitBase r : readers) {
            for (String v : r.getMapParams().values()) if (readsChosenType(host, v, seen)) return true;
        }
        return false;
    }

    private static boolean readsChosenType(Card host, String text, Set<String> seen) {
        if (text.contains("ChosenType")) return true;
        for (String w : text.split("\\W+")) {
            if (host.hasSVar(w) && seen.add(w) && readsChosenType(host, host.getSVar(w), seen)) return true;
        }
        return false;
    }
}
