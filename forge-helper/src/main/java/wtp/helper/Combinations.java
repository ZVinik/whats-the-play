// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import java.util.ArrayList;
import java.util.List;

/**
 * The option lists every enumerated decision is built from: the controller's, Combat's blocks and ManaPayments'
 * filter orders. One cap covers them all, so a huge choice anywhere rejects rather than swamping the graph.
 */
final class Combinations {
    /** Multi-card choices beyond this many options would swamp the graph; they reject rather than truncate. */
    static final int MAX_OPTIONS = 5000;

    private Combinations() {}

    /**
     * Every subset of size min..max, smaller first, each in list order. Subsets and permutations are mutable
     * because they go back to Forge, which sorts some in place (CharmEffect.chainAbilities sorts chosen modes).
     */
    static <T> List<List<T>> subsets(List<T> items, int min, int max) {
        max = Math.min(max, items.size());
        long count = 0;
        for (int k = Math.max(min, 0); k <= max; k++) {
            count += binomial(items.size(), k);
            if (count > MAX_OPTIONS) throw new Unsupported("too_many_options");
        }
        List<List<T>> out = new ArrayList<>();
        for (int k = Math.max(min, 0); k <= max; k++) addSubsets(items, k, 0, new ArrayList<>(), out);
        return out;
    }

    private static <T> void addSubsets(List<T> items, int k, int from, List<T> cur, List<List<T>> out) {
        if (cur.size() == k) {
            out.add(new ArrayList<>(cur));
            return;
        }
        for (int i = from; i < items.size(); i++) {
            cur.add(items.get(i));
            addSubsets(items, k, i + 1, cur, out);
            cur.remove(cur.size() - 1);
        }
    }

    /** Saturates just past MAX_OPTIONS, so a huge choice is refused without overflowing. */
    static long binomial(int n, int k) {
        k = Math.min(k, n - k);
        long r = 1;
        for (int i = 0; i < k && r <= MAX_OPTIONS; i++) r = r * (n - i) / (i + 1);
        return r;
    }

    static <T> List<List<T>> permutations(List<T> items) {
        if (items.size() <= 1) return new ArrayList<>(List.of(new ArrayList<>(items)));
        List<List<T>> out = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            List<T> rest = new ArrayList<>(items);
            T head = rest.remove(i);
            for (List<T> p : permutations(rest)) {
                List<T> l = new ArrayList<>(List.of(head));
                l.addAll(p);
                out.add(l);
            }
        }
        return out;
    }

    static List<Integer> numbers(int min, int max, String what) {
        if ((long) max - min >= 20) throw new Unsupported("number_range:" + what);
        List<Integer> out = new ArrayList<>();
        for (int i = min; i <= max; i++) out.add(i);
        return out;
    }
}
