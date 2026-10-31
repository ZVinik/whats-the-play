// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.card.MagicColor;
import forge.card.mana.ManaAtom;
import forge.card.mana.ManaCostShard;
import forge.game.ability.ApiType;
import forge.game.card.Card;
import forge.game.cost.CostPart;
import forge.game.cost.CostPartMana;
import forge.game.cost.CostPayLife;
import forge.game.cost.CostPayment;
import forge.game.cost.CostSacrifice;
import forge.game.cost.CostTap;
import forge.game.mana.Mana;
import forge.game.mana.ManaCostBeingPaid;
import forge.game.player.Player;
import forge.game.spellability.AbilityManaPart;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import org.apache.commons.lang3.StringUtils;

/**
 * Decision 6: a mana payment is a choice among sets of mana ability activations, each source used at most
 * once, deduplicated by the position they leave. Forge's AI payment can't be reused: it never activates a
 * filter (a mana ability with a mana cost) and picks one set by its own preference.
 *
 * Only inclusion-minimal sets are offered. A set with an activation it doesn't need differs from a smaller
 * one only by mana floating unspent, which the expert could make later in the same step while paying for
 * whatever would spend it, so leaving those out loses no line. A filter that makes more than is needed is
 * still minimal; its extra mana floats and is part of the position until the step ends.
 */
public final class ManaPayments {
    private ManaPayments() {}

    /**
     * One activation, or (card null) one mana already floating. {@code mana} is what it adds; {@code express}
     * is the color choice Forge's mana effect reads for "any color" and combination abilities; {@code cost}
     * is a filter's own mana cost.
     */
    public record Act(Card card, SpellAbility ability, List<Byte> mana, String express, List<ManaCostShard> cost,
            int life, boolean tap, boolean sacrifice) {}

    /**
     * {@code acts} in activation order (filters last, each after what pays it); {@code paidWith.get(i)} the
     * colors that pay act i's own cost; {@code spend} the colors that pay the cost; {@code left} the pool after.
     */
    public record Payment(List<Act> acts, List<List<Byte>> paidWith, List<Byte> spend, List<Byte> left) {}

    /** Members of a group are interchangeable sources; each member's list holds its acts, aligned across members. */
    private record Group(List<List<Act>> members) {}

    public static List<Payment> options(Player p, ManaCostBeingPaid cost, SpellAbility sa) {
        return options(p, cost, sa, Set.of(), false);
    }

    /**
     * {@code excluded} are cards already committed to the play's own cost (tapped to convoke or crew,
     * sacrificed), which can't also make mana. {@code opponentTurn} prices for the opponent's turn: sources
     * that work only on their controller's own turn are left out.
     */
    static List<Payment> options(Player p, ManaCostBeingPaid cost, SpellAbility sa, Set<Card> excluded, boolean opponentTurn) {
        return options(p, cost, sa, excluded, opponentTurn, false);
    }

    /** Selections still allowed before {@link #select} gives up; HeldUp lowers it per play, so a real game never meets it. */
    static long budget = Long.MAX_VALUE;

    /** Whether any payment exists, found without enumerating the rest: all HeldUp needs, and far cheaper for a large X. */
    static boolean payable(Player p, ManaCostBeingPaid cost, SpellAbility sa, Set<Card> excluded) {
        return !options(p, cost, sa, excluded, true, true).isEmpty();
    }

    private static List<Payment> options(Player p, ManaCostBeingPaid cost, SpellAbility sa, Set<Card> excluded, boolean opponentTurn,
            boolean first) {
        List<ManaCostShard> need = shards(cost);
        if (need.isEmpty()) return List.of(new Payment(List.of(), List.of(), List.of(), pool(p)));
        List<Group> groups = groups(p, sa, excluded, opponentTurn);
        if (first) {
            // A cost larger than everything the sources can make is out without a search: the X loop's last step.
            int most = 0;
            for (Group g : groups) for (List<Act> m : g.members()) most += m.stream().mapToInt(a -> a.mana().size()).max().orElse(0);
            if (need.size() > most) return List.of();
        }
        List<int[]> slots = new ArrayList<>(); // {group, act index}
        // Every activation of a minimal set pays at least one demand, so a set is no larger than the cost
        // plus the filter costs it takes on.
        int cap = need.size();
        for (int g = 0; g < groups.size(); g++) {
            for (List<Act> member : groups.get(g).members()) {
                cap += member.stream().mapToInt(a -> a.cost().size()).max().orElse(0);
            }
            for (int o = 0; o < groups.get(g).members().get(0).size(); o++) slots.add(new int[] {g, o});
        }
        List<int[]> valid = new ArrayList<>();
        List<Map<List<List<Byte>>, Payment>> found = new ArrayList<>();
        select(p, groups, slots, need, sa.tracksManaSpent(), new int[slots.size()], 0, cap, valid, found, first);
        if (first) return found.isEmpty() ? List.of() : List.of(found.get(0).values().iterator().next());

        Map<String, Payment> byPosition = new LinkedHashMap<>();
        for (int i = 0; i < valid.size(); i++) {
            if (hasValidSubset(valid.get(i), valid)) continue;
            for (Payment pay : found.get(i).values()) byPosition.putIfAbsent(position(p, pay, sa), pay);
        }
        return new ArrayList<>(byPosition.values());
    }

    /** Whether {@code c} has a mana ability {@code p} could activate now; the cards a cost might commit away from mana. */
    static boolean makesMana(Player p, Card c) {
        for (SpellAbility ma : c.getManaAbilities()) {
            ma.setActivatingPlayer(p);
            if (ma.canPlay() && CostPayment.canPayAdditionalCosts(ma.getPayCosts(), ma, false)) return true;
        }
        return false;
    }

    /** {@code {"use":[{"card","ability"}], "float":[colors left], "spend":[colors]}}; the last two only when they matter. */
    public static JsonObject label(Payment pay, SpellAbility sa) {
        JsonObject o = new JsonObject();
        JsonArray use = new JsonArray();
        for (Act a : pay.acts()) {
            JsonObject u = new JsonObject();
            u.addProperty("card", a.card().getId());
            u.addProperty("ability", a.ability().getDescription());
            use.add(u);
        }
        o.add("use", use);
        if (!pay.left().isEmpty()) o.add("float", colors(pay.left()));
        if (sa.tracksManaSpent()) o.add("spend", colors(sortedCopy(pay.spend())));
        return o;
    }

    /** Pays {@code cost} from the pool with exactly these colors; false if Forge's pool or cost disagrees with the plan. */
    public static boolean payFromPool(Player p, ManaCostBeingPaid cost, SpellAbility sa, List<Byte> colors) {
        for (byte c : colors) {
            if (!p.getManaPool().tryPayCostWithColor(c, sa, cost, sa.getPayingMana())) return false;
        }
        return cost.isPaid();
    }

    /** The floating mana's colors, sorted. */
    public static List<Byte> pool(Player p) {
        List<Byte> out = new ArrayList<>();
        for (Mana m : p.getManaPool()) out.add(m.getColor());
        Collections.sort(out);
        return out;
    }

    public static String colorName(byte b) {
        return b == ManaAtom.COLORLESS ? "C" : MagicColor.toShortString(b);
    }

    private static JsonArray colors(List<Byte> bytes) {
        JsonArray a = new JsonArray();
        bytes.forEach(b -> a.add(colorName(b)));
        return a;
    }

    private static List<Byte> sortedCopy(List<Byte> l) {
        List<Byte> out = new ArrayList<>(l);
        Collections.sort(out);
        return out;
    }

    /** The shards to pay, hardest first; kinds that need a choice beyond mana (life, 2-or-color, snow) aren't modeled. */
    private static List<ManaCostShard> shards(ManaCostBeingPaid cost) {
        List<ManaCostShard> out = cost.getUnpaidShards();
        for (ManaCostShard s : out) {
            if (s == ManaCostShard.X || s == ManaCostShard.COLORED_X || s.isPhyrexian() || s.isOr2Generic() || s.isSnow()) {
                throw new Unsupported("mana_cost:" + s);
            }
        }
        Collections.sort(out);
        return out;
    }

    // ---- sources ----

    private static List<Group> groups(Player p, SpellAbility sa, Set<Card> excluded, boolean opponentTurn) {
        // The paid-for ability's own {T} or sacrifice takes its source, so that source can't also make mana for it.
        Card host = sa.getHostCard();
        boolean hostBusy = sa.getPayCosts() != null && (sa.getPayCosts().hasTapCost()
                || sa.getPayCosts().getCostParts().stream().anyMatch(c -> c instanceof CostSacrifice && c.payCostFromSource()));
        Map<String, List<List<Act>>> byKey = new LinkedHashMap<>();
        for (ZoneType zone : List.of(ZoneType.Battlefield, ZoneType.Hand)) {
            for (Card c : p.getCardsIn(zone)) {
                if (hostBusy && c.equals(host) || excluded.contains(c)) continue;
                List<Act> acts = new ArrayList<>();
                StringBuilder key = new StringBuilder(zone + View.describe(c).toString());
                for (SpellAbility ma : c.getManaAbilities()) {
                    if (opponentTurn && ma.getRestrictions().isPlayerTurn()) continue;
                    ma.setActivatingPlayer(p);
                    if (!ma.canPlay() || !CostPayment.canPayAdditionalCosts(ma.getPayCosts(), ma, false)) continue;
                    acts.addAll(acts(c, ma, sa));
                    key.append('|').append(ma.getDescription());
                }
                if (!acts.isEmpty()) byKey.computeIfAbsent(key.toString(), k -> new ArrayList<>()).add(acts);
            }
        }
        for (Mana m : p.getManaPool()) {
            if (m.isRestricted() && !m.meetsManaRestrictions(sa)) continue;
            Act a = new Act(null, null, List.of(m.getColor()), null, List.of(), 0, false, false);
            byKey.computeIfAbsent("pool:" + m.getColor(), k -> new ArrayList<>()).add(List.of(a));
        }
        List<Group> out = new ArrayList<>();
        byKey.values().forEach(members -> out.add(new Group(members)));
        return out;
    }

    /**
     * One act per thing the ability can make: one color for "any color", each combination for combination
     * mana. Only sources used up by their activation ({T} or sacrificing themselves) are modeled; anything
     * repeatable or variable rejects the graph (Decision 6), as does any other cost, which would be a choice.
     */
    private static List<Act> acts(Card c, SpellAbility ma, SpellAbility sa) {
        AbilityManaPart mp = ma.getManaPart();
        if (mp == null || !mp.meetsManaRestrictions(sa)) return List.of();
        boolean tap = false;
        boolean sacrifice = false;
        int life = 0;
        List<ManaCostShard> cost = List.of();
        for (CostPart part : ma.getPayCosts().getCostParts()) {
            if (part instanceof CostTap) tap = true;
            else if (part instanceof CostSacrifice && part.payCostFromSource()) sacrifice = true;
            else if (part instanceof CostPartMana m) cost = shards(new ManaCostBeingPaid(m.getMana()));
            else if (part instanceof CostPayLife l) life += l.getAbilityAmount(ma);
            else throw new Unsupported("mana_source");
        }
        String amount = ma.getParamOrDefault("Amount", "1");
        if ((!tap && !sacrifice) || ma.getApi() != ApiType.Mana || ma.getAllManaParts().size() != 1
                || mp.isSpecialMana() || !StringUtils.isNumeric(amount)) {
            throw new Unsupported("mana_source");
        }
        int n = Integer.parseInt(amount);
        List<Act> out = new ArrayList<>();
        if (mp.isComboMana()) {
            boolean different = mp.getOrigProduced().contains("Different");
            for (List<Byte> combo : combinations(parse(mp.getComboColors(ma)), n, different)) {
                List<String> names = new ArrayList<>();
                combo.forEach(b -> names.add(colorName(b)));
                out.add(new Act(c, ma, combo, String.join(" ", names), cost, life, tap, sacrifice));
            }
        } else if (mp.isAnyMana()) {
            for (byte b : ManaAtom.MANACOLORS) {
                out.add(new Act(c, ma, Collections.nCopies(n, b), colorName(b), cost, life, tap, sacrifice));
            }
        } else {
            List<Byte> once = parse(mp.mana(ma));
            List<Byte> mana = new ArrayList<>();
            for (int i = 0; i < n; i++) mana.addAll(once);
            out.add(new Act(c, ma, mana, null, cost, life, tap, sacrifice));
        }
        return out;
    }

    private static List<Byte> parse(String produced) {
        List<Byte> out = new ArrayList<>();
        for (String t : produced.trim().split(" ")) {
            byte b = t.length() == 1 ? ManaAtom.fromName(t.charAt(0)) : 0;
            if (b == 0) throw new Unsupported("mana_source");
            out.add(b);
        }
        return out;
    }

    /** Multisets of {@code n} from {@code colors} (sets, if {@code different}), in list order. */
    private static List<List<Byte>> combinations(List<Byte> colors, int n, boolean different) {
        List<List<Byte>> out = new ArrayList<>();
        combine(colors, n, different, 0, new ArrayList<>(), out);
        return out;
    }

    private static void combine(List<Byte> colors, int n, boolean different, int from, List<Byte> cur, List<List<Byte>> out) {
        if (cur.size() == n) {
            out.add(new ArrayList<>(cur));
            return;
        }
        for (int i = from; i < colors.size(); i++) {
            cur.add(colors.get(i));
            combine(colors, n, different, different ? i + 1 : i, cur, out);
            cur.remove(cur.size() - 1);
        }
    }

    // ---- sets of activations ----

    /** Every selection of slot counts within each group's size and the cap; records the ones that pay. */
    private static void select(Player p, List<Group> groups, List<int[]> slots, List<ManaCostShard> need, boolean track,
            int[] counts, int s, int room, List<int[]> valid, List<Map<List<List<Byte>>, Payment>> found, boolean first) {
        if (--budget < 0) throw new Unsupported("held_up:too_much_work");
        if (s == slots.size()) {
            Map<List<List<Byte>>, Payment> pays = pays(p, acts(groups, slots, counts), need, track);
            if (!pays.isEmpty()) {
                valid.add(counts.clone());
                found.add(pays);
            }
            return;
        }
        int g = slots.get(s)[0];
        int used = 0;
        for (int t = 0; t < s; t++) if (slots.get(t)[0] == g) used += counts[t];
        int max = Math.min(room, groups.get(g).members().size() - used);
        // Taking the most first finds a payment soonest; the order of the results matters only to the full search.
        for (int i = 0; i <= max && !(first && !found.isEmpty()); i++) {
            int k = first ? max - i : i;
            counts[s] = k;
            select(p, groups, slots, need, track, counts, s + 1, room - k, valid, found, first);
        }
        counts[s] = 0;
    }

    private static List<Act> acts(List<Group> groups, List<int[]> slots, int[] counts) {
        List<Act> out = new ArrayList<>();
        int[] next = new int[groups.size()];
        for (int s = 0; s < slots.size(); s++) {
            int g = slots.get(s)[0];
            for (int k = 0; k < counts[s]; k++) out.add(groups.get(g).members().get(next[g]++).get(slots.get(s)[1]));
        }
        return out;
    }

    private static boolean hasValidSubset(int[] v, List<int[]> valid) {
        for (int[] w : valid) {
            if (w == v) continue;
            boolean sub = true;
            for (int i = 0; i < v.length && sub; i++) sub = w[i] <= v[i];
            if (sub) return true;
        }
        return false;
    }

    /**
     * Every distinct way {@code acts} pays {@code need}, keyed by the pool it leaves and, when {@code track}
     * (the spell counts the mana spent on it), the colors it spends: a filter's cost can take different mana,
     * leaving the same pool but a different spend. Filters are tried in every order; each filter's cost is
     * paid by mana made before it, which is what activating in that order allows.
     */
    private static Map<List<List<Byte>>, Payment> pays(Player p, List<Act> acts, List<ManaCostShard> need, boolean track) {
        List<Act> plain = new ArrayList<>();
        List<Act> filters = new ArrayList<>();
        for (Act a : acts) (a.cost().isEmpty() ? plain : filters).add(a);
        List<Byte> unchosenPool = pool(p);
        for (Act a : plain) if (a.card() == null) unchosenPool.remove(a.mana().get(0));
        Map<List<List<Byte>>, Payment> out = new LinkedHashMap<>();
        for (List<Act> order : Combinations.permutations(filters)) {
            // Unit classes by (time made, color): plain acts and floating mana at 0, the i-th filter at i + 1.
            List<Integer> time = new ArrayList<>();
            List<Byte> color = new ArrayList<>();
            List<Integer> count = new ArrayList<>();
            List<List<Act>> stages = new ArrayList<>();
            stages.add(plain);
            order.forEach(f -> stages.add(List.of(f)));
            for (int t = 0; t < stages.size(); t++) {
                for (Act a : stages.get(t)) for (byte b : a.mana()) addUnit(time, color, count, t, b);
            }
            // Demands: the i-th filter's cost must be paid by units made before it; the cost itself by any.
            List<ManaCostShard> shard = new ArrayList<>();
            List<Integer> due = new ArrayList<>();
            for (int i = 0; i < order.size(); i++) {
                for (ManaCostShard s : order.get(i).cost()) {
                    shard.add(s);
                    due.add(i + 1);
                }
            }
            int mainFrom = shard.size();
            for (ManaCostShard s : need) {
                shard.add(s);
                due.add(stages.size());
            }
            int[] left = count.stream().mapToInt(Integer::intValue).toArray();
            match(p, shard, due, time, color, track ? mainFrom : shard.size(), left, new int[shard.size()], 0,
                    new HashSet<>(), assignment -> {
                List<Byte> rest = new ArrayList<>(unchosenPool);
                int[] remaining = count.stream().mapToInt(Integer::intValue).toArray();
                for (int j : assignment) remaining[j]--;
                for (int j = 0; j < remaining.length; j++) for (int k = 0; k < remaining[j]; k++) rest.add(color.get(j));
                Collections.sort(rest);
                List<Byte> spend = new ArrayList<>();
                for (int i = mainFrom; i < assignment.length; i++) spend.add(color.get(assignment[i]));
                List<List<Byte>> key = List.of(rest, track ? sortedCopy(spend) : List.of());
                if (out.containsKey(key)) return;
                List<Act> ordered = new ArrayList<>();
                List<List<Byte>> paidWith = new ArrayList<>();
                for (Act a : plain) {
                    if (a.card() == null) continue;
                    ordered.add(a);
                    paidWith.add(List.of());
                }
                int d = 0;
                for (Act f : order) {
                    List<Byte> with = new ArrayList<>();
                    for (int k = 0; k < f.cost().size(); k++) with.add(color.get(assignment[d++]));
                    ordered.add(f);
                    paidWith.add(with);
                }
                out.put(key, new Payment(ordered, paidWith, spend, rest));
            });
        }
        return out;
    }

    private static void addUnit(List<Integer> time, List<Byte> color, List<Integer> count, int t, byte b) {
        for (int j = 0; j < time.size(); j++) {
            if (time.get(j) == t && color.get(j) == b) {
                count.set(j, count.get(j) + 1);
                return;
            }
        }
        time.add(t);
        color.add(b);
        count.add(1);
    }

    /**
     * Assigns a unit to each demand in turn; a state seen before leads nowhere new. The state is (demand, units
     * left) plus the colors already given to demands from {@code tracked} on: when the spell counts its spent
     * mana those demands are its own, and two branches with the same units left can differ in them.
     */
    private static void match(Player p, List<ManaCostShard> shard, List<Integer> due, List<Integer> time, List<Byte> color,
            int tracked, int[] left, int[] assignment, int d, Set<String> seen, Consumer<int[]> done) {
        List<Byte> spent = new ArrayList<>();
        for (int i = tracked; i < d; i++) spent.add(color.get(assignment[i]));
        Collections.sort(spent);
        if (!seen.add(d + ":" + Arrays.toString(left) + spent)) return;
        if (d == shard.size()) {
            done.accept(assignment.clone());
            return;
        }
        for (int j = 0; j < left.length; j++) {
            if (left[j] == 0 || time.get(j) >= due.get(d)) continue;
            if (!p.getManaPool().canPayForShardWithColor(shard.get(d), color.get(j))) continue;
            left[j]--;
            assignment[d] = j;
            match(p, shard, due, time, color, tracked, left, assignment, d + 1, seen, done);
            left[j]++;
        }
    }

    /**
     * What a payment changes, without IDs: the expert's cards as they'll be (tapped, sacrificed sources gone),
     * life paid, the pool left, side effects of the abilities used, and the colors spent when the paid-for
     * spell counts them.
     */
    private static String position(Player p, Payment pay, SpellAbility sa) {
        Map<Card, Act> used = new HashMap<>();
        int life = 0;
        List<String> effects = new ArrayList<>();
        for (Act a : pay.acts()) {
            used.put(a.card(), a);
            life += a.life();
            if (a.ability().getSubAbility() != null) effects.add(a.ability().getDescription());
        }
        List<String> cards = new ArrayList<>();
        for (ZoneType zone : List.of(ZoneType.Battlefield, ZoneType.Hand)) {
            for (Card c : p.getCardsIn(zone)) {
                Act a = used.get(c);
                if (a != null && a.sacrifice()) continue;
                JsonObject d = View.describe(c);
                d.addProperty("zone", zone.name());
                if (a != null && a.tap()) d.addProperty("tapped", true);
                cards.add(d.toString());
            }
        }
        Collections.sort(cards);
        Collections.sort(effects);
        return cards + "|" + life + "|" + pay.left() + "|" + effects + "|" + (sa.tracksManaSpent() ? sortedCopy(pay.spend()) : "");
    }
}
