// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonPrimitive;
import forge.card.mana.ManaCostShard;
import forge.game.card.Card;
import forge.game.cost.CostPayment;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

/**
 * The mana a player's untapped sources can make together, as the set of maximal pools. It is what the
 * expert left up when the turn ends, never which lands made it, so ends that differ only in land identity
 * share a profile and pipeline grading can compare whole profiles.
 *
 * It lives here because only Forge knows which abilities are mana abilities, what they cost, what they are
 * restricted to and whether the source is summoning sick. A filter's or Signet's cost is paid from other
 * sources' output, so the search tracks the floating pool and every order of activation.
 */
public final class ManaUp {
    private ManaUp() {}

    /** More sources than this and the search is not worth its size; the pipeline leaves such ends ungraded. */
    static final int MAX_SOURCES = 10;

    /** Restricted mana ("spend only on creature spells") has no colour; it still counts toward the amount. */
    private static final byte RESTRICTED = 0;

    /** The pools as sorted symbol lists, or a string naming why there is no profile. */
    public static JsonElement of(Player p) {
        return of(p, false);
    }

    /** {@code full} forces the subset search even where the product shortcut applies (tests compare the two). */
    static JsonElement of(Player p, boolean full) {
        List<List<ManaPayments.Act>> sources = new ArrayList<>();
        try {
            for (Card c : p.getCardsIn(ZoneType.Battlefield)) {
                List<ManaPayments.Act> acts = new ArrayList<>();
                for (SpellAbility ma : c.getManaAbilities()) {
                    ma.setActivatingPlayer(p);
                    if (ma.canPlay() && CostPayment.canPayAdditionalCosts(ma.getPayCosts(), ma, false)) {
                        acts.addAll(ManaPayments.acts(c, ma, null));
                    }
                }
                if (!acts.isEmpty()) sources.add(acts);
            }
        } catch (Unsupported u) {
            return new JsonPrimitive("unsupported_source");
        }
        if (sources.size() > MAX_SOURCES) return new JsonPrimitive("too_many_sources");
        boolean costed = sources.stream().anyMatch(acts -> acts.stream().anyMatch(a -> !a.cost().isEmpty()));
        Set<List<Byte>> pools = new HashSet<>();
        if (costed || full) explore(sources, 0, List.of(), new HashSet<>(), pools);
        else pools = product(sources);
        return maximal(pools);
    }

    /**
     * With no costs nothing is spent, so activating a source never loses mana and each source simply
     * contributes one of its acts; the search over subsets and orders would only revisit these pools.
     * This runs on every {@code end} of every replay, which is why the costed search is kept to boards that need it.
     */
    private static Set<List<Byte>> product(List<List<ManaPayments.Act>> sources) {
        Set<List<Byte>> pools = Set.of(List.of());
        for (List<ManaPayments.Act> acts : sources) {
            Set<List<Byte>> next = new HashSet<>();
            for (List<Byte> pool : pools) {
                for (ManaPayments.Act a : acts) {
                    List<Byte> grown = new ArrayList<>(pool);
                    for (byte b : a.mana()) grown.add(restricted(a) ? RESTRICTED : b);
                    Collections.sort(grown);
                    next.add(grown);
                }
            }
            pools = next;
        }
        return pools;
    }

    /** Every reachable (sources used, pool) once; each pool along the way is one thing the player could stop at. */
    private static void explore(List<List<ManaPayments.Act>> sources, int used, List<Byte> pool, Set<String> seen,
            Set<List<Byte>> out) {
        if (!seen.add(used + ":" + pool)) return;
        out.add(pool);
        for (int i = 0; i < sources.size(); i++) {
            if ((used & 1 << i) != 0) continue;
            for (ManaPayments.Act a : sources.get(i)) {
                boolean restricted = restricted(a);
                for (List<Byte> rest : pay(pool, a.cost(), 0)) {
                    List<Byte> next = new ArrayList<>(rest);
                    for (byte b : a.mana()) next.add(restricted ? RESTRICTED : b);
                    Collections.sort(next);
                    explore(sources, used | 1 << i, next, seen, out);
                }
            }
        }
    }

    private static boolean restricted(ManaPayments.Act a) {
        var mp = a.ability().getManaPart();
        return !mp.getManaRestrictions().isEmpty() || !mp.getExtraManaRestriction().isEmpty();
    }

    /** The pools left after paying {@code cost} from {@code pool}; restricted mana can't pay an activation. */
    private static List<List<Byte>> pay(List<Byte> pool, List<ManaCostShard> cost, int from) {
        if (from == cost.size()) return List.of(pool);
        List<List<Byte>> out = new ArrayList<>();
        Set<Byte> tried = new HashSet<>();
        for (int i = 0; i < pool.size(); i++) {
            byte b = pool.get(i);
            if (b == RESTRICTED || !cost.get(from).canBePaidWithManaOfColor(b) || !tried.add(b)) continue;
            List<Byte> rest = new ArrayList<>(pool);
            rest.remove(i);
            out.addAll(pay(rest, cost, from + 1));
        }
        return out;
    }

    private static JsonArray maximal(Set<List<Byte>> pools) {
        Set<List<String>> named = new TreeSet<>(ManaUp::compare);
        for (List<Byte> pool : pools) {
            List<String> names = new ArrayList<>();
            pool.forEach(b -> names.add(b == RESTRICTED ? "-" : ManaPayments.colorName(b)));
            Collections.sort(names);
            if (!names.isEmpty()) named.add(names);
        }
        JsonArray out = new JsonArray();
        for (List<String> p : named) {
            if (named.stream().anyMatch(q -> q.size() > p.size() && contains(q, p))) continue;
            JsonArray a = new JsonArray();
            p.forEach(a::add);
            out.add(a);
        }
        return out;
    }

    /** Whether {@code big} holds every symbol of {@code small}, with multiplicity (both sorted). */
    private static boolean contains(List<String> big, List<String> small) {
        int i = 0;
        for (String s : small) {
            while (i < big.size() && big.get(i).compareTo(s) < 0) i++;
            if (i == big.size() || !big.get(i++).equals(s)) return false;
        }
        return true;
    }

    private static int compare(List<String> a, List<String> b) {
        for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
            int c = a.get(i).compareTo(b.get(i));
            if (c != 0) return c;
        }
        return Integer.compare(a.size(), b.size());
    }
}
