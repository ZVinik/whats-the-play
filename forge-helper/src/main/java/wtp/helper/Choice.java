// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonObject;
import java.util.List;

/**
 * One decision, as the graph shows it; {@code player} ("expert" or "opponent") is whose it is, since in replay
 * mode both players decide. Labels name cards by their IDs in the node's view; an option's index in
 * {@code options} is what a replay prefix records, so the order must be deterministic.
 */
public record Choice(String kind, String player, List<Option> options) {
    public record Option(JsonObject label) {}
}
