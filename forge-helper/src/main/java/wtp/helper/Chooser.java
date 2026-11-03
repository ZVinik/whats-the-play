// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import java.util.ArrayList;
import java.util.List;

/** Answers decisions from a replay prefix, and stops the run at the first decision past it. */
public final class Chooser {
    private final List<Integer> prefix;
    private final List<Integer> consumed = new ArrayList<>();
    /** How many targets decisions were real choices (more than one option): a cast whose targets weren't among them was targeted by Forge alone. */
    int targetsAsked;

    public Chooser(List<Integer> prefix) {
        this.prefix = List.copyOf(prefix);
    }

    public int choose(Choice c) {
        if (c.options().isEmpty()) throw new IllegalArgumentException("no options for " + c.kind());
        // Decision 5: a forced choice is no node, so it takes no prefix entry either.
        if (c.options().size() == 1) return 0;
        if (c.kind().equals("targets")) targetsAsked++;
        if (done()) throw new NeedChoice(c);
        int i = prefix.get(consumed.size());
        if (i < 0 || i >= c.options().size()) {
            throw new BadRequest("path index " + i + " out of range at step " + consumed.size());
        }
        consumed.add(i);
        return i;
    }

    /** Whether the next branching decision would be past the prefix. */
    public boolean done() {
        return consumed.size() == prefix.size();
    }

    public List<Integer> consumed() {
        return List.copyOf(consumed);
    }
}
