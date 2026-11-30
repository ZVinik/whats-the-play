// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The expert's whole turn as a graph, by depth-first search over choice paths, each replayed from the root
 * (Decision 1). Options need no merging here: the controller already drops an option whose ID-free label
 * repeats (payments: whose resulting position repeats) before the choice reaches the graph (Decision 5).
 * The graph does drop an option whose play Forge rolls back (an unaffordable kicker): it is no legal action.
 */
public final class GraphBuilder {
    /** Decision 2: only these merge, since every other node's state is partly inside Forge's half-built spell. */
    private static final Set<String> SETTLED = Set.of("priority", "attackers", "end");

    private record Frame(JsonObject node, List<Integer> path, Choice choice, int[] next) {}

    /** Ends the build early; the nodes built so far stay in the reply for debugging. */
    private static final class Stop extends RuntimeException {
        final String status;

        Stop(String status, String reason) {
            super(reason, null, false, false);
            this.status = status;
        }
    }

    private final Position p;
    private final long seed;
    private final int maxNodes;
    private final Map<String, JsonObject> blockOverrides;
    private final Map<String, String> choices;
    private final JsonArray nodes = new JsonArray();
    private final Map<String, Integer> settled = new HashMap<>();
    private final Deque<Frame> stack = new ArrayDeque<>();
    private int rootOptions;
    private JsonArray rootFired = new JsonArray();
    /** The firings of visit's run: the edge into the node it returns, whether that node is new or merged. */
    private JsonArray fired;
    private JsonObject blocks;
    private JsonArray targets;
    /** Whether the reply carries steps: off unless asked, so a measurement that builds thousands of graphs pays for none. */
    private final boolean recordSteps;
    private JsonArray stepList;
    private JsonObject start;
    private JsonArray rootSteps;
    private JsonObject rootStart;

    private GraphBuilder(Position p, long seed, int maxNodes, Map<String, JsonObject> blockOverrides, boolean recordSteps,
            Map<String, String> choices) {
        this.p = p;
        this.choices = choices;
        this.seed = seed;
        this.maxNodes = maxNodes;
        this.blockOverrides = blockOverrides;
        this.recordSteps = recordSteps;
    }

    public static JsonObject build(Position p, long seed, int maxNodes, Map<String, JsonObject> blockOverrides) {
        return build(p, seed, maxNodes, blockOverrides, false);
    }

    public static JsonObject build(Position p, long seed, int maxNodes, Map<String, JsonObject> blockOverrides, boolean steps) {
        return build(p, seed, maxNodes, blockOverrides, steps, Map.of());
    }

    public static JsonObject build(Position p, long seed, int maxNodes, Map<String, JsonObject> blockOverrides, boolean steps,
            Map<String, String> choices) {
        return new GraphBuilder(p, seed, maxNodes, blockOverrides, steps, choices).build();
    }

    private JsonObject build() {
        String status = "complete";
        String reason = null;
        try {
            visit(List.of());
            rootFired = fired;
            rootSteps = stepList;
            rootStart = start;
            while (!stack.isEmpty()) {
                Frame f = stack.peek();
                if (f.next[0] == f.choice.options().size()) {
                    stack.pop();
                    if (f.node.getAsJsonArray("options").isEmpty()) dropDeadEnd();
                    continue;
                }
                int i = f.next[0]++;
                List<Integer> path = new ArrayList<>(f.path);
                path.add(i);
                int child = visit(path);
                if (child < 0) continue;
                JsonObject o = new JsonObject();
                o.add("label", f.choice.options().get(i).label());
                // Paths use the decision's own option indices; once an option is dropped they differ from
                // positions in this list.
                o.addProperty("index", i);
                o.addProperty("child", child);
                o.add("fired", fired);
                // Neither is state, like fired: both stay out of the view and the fingerprint, so no node merges or splits
                // differently. Their IDs are this run's own, which are the source node's view IDs, since the child run
                // replays the source node's path plus one index from the same position and seed; the site may name them
                // with cardName(sourceView, id).
                if (blocks != null) o.add("blocks", blocks);
                if (targets != null) o.add("targets", targets);
                // Evidence too, like fired: a merged child keeps the steps of the run that reached it from this parent,
                // whose IDs are the parent's, not necessarily the child's.
                if (recordSteps) o.add("steps", stepList);
                f.node.getAsJsonArray("options").add(o);
            }
        } catch (Stop s) {
            status = s.status;
            reason = s.getMessage();
        }
        JsonObject g = new JsonObject();
        g.addProperty("status", status);
        g.add("reason", reason == null ? JsonNull.INSTANCE : new JsonPrimitive(reason));
        g.addProperty("seed", seed);
        g.addProperty("root", 0);
        if (status.equals("complete") && !nodes.isEmpty()) {
            rootOptions = nodes.get(0).getAsJsonObject().getAsJsonArray("options").size();
        }
        g.addProperty("root_options", rootOptions);
        g.add("root_fired", rootFired);
        if (recordSteps) {
            g.add("root_start", rootStart == null ? JsonNull.INSTANCE : rootStart);
            g.add("root_steps", rootSteps == null ? new JsonArray() : rootSteps);
        }
        g.add("nodes", nodes);
        return g;
    }

    /**
     * A decision whose every option was rolled back is itself inside a play Forge refuses (kicked, every target
     * is unaffordable), so it goes too, with the option that led to it. Nothing was built below it, so it is
     * the last node, and its parent is the frame now on top. Never settled: priority can always pass.
     */
    private void dropDeadEnd() {
        nodes.remove(nodes.size() - 1);
        JsonArray parent = stack.peek().node().getAsJsonArray("options");
        parent.remove(parent.size() - 1);
    }

    /**
     * The node {@code path} leads to: the settled node already built for its position, else a new one;
     * -1 if the path's last choice makes a play Forge rolls back.
     */
    private int visit(List<Integer> path) {
        TurnRunner.Outcome o = TurnRunner.run(p, seed, path, blockOverrides, false, recordSteps, choices);
        if (o instanceof TurnRunner.Rejected r) throw new Stop("unsupported", r.reason());
        if (o instanceof TurnRunner.RolledBack) return -1;
        TurnRunner.AtChoice at = o instanceof TurnRunner.AtChoice c ? c : null;
        JsonObject view = at != null ? at.view() : ((TurnRunner.AtEnd) o).view();
        fired = at != null ? at.fired() : ((TurnRunner.AtEnd) o).fired();
        stepList = at != null ? at.steps() : ((TurnRunner.AtEnd) o).steps();
        start = at != null ? at.start() : ((TurnRunner.AtEnd) o).start();
        blocks = at != null ? at.blocks() : ((TurnRunner.AtEnd) o).blocks();
        targets = at != null ? at.targets() : ((TurnRunner.AtEnd) o).targets();
        String kind = at != null ? at.choice().kind() : "end";
        String fingerprint = View.fingerprint(view);
        // Kind is part of the key so a priority node can never stand in for an attack declaration.
        String key = kind + ":" + fingerprint;
        if (SETTLED.contains(kind) && settled.containsKey(key)) return settled.get(key);
        if (nodes.size() >= maxNodes) throw new Stop("too_large", null);
        int id = nodes.size();
        if (id == 0 && at != null) rootOptions = at.choice().options().size();
        JsonObject n = new JsonObject();
        n.addProperty("id", id);
        JsonArray pathJson = new JsonArray();
        path.forEach(pathJson::add);
        n.add("path", pathJson);
        n.addProperty("kind", kind);
        n.add("phase", view.get("phase"));
        n.addProperty("fingerprint", fingerprint);
        n.add("state", view);
        n.add("options", new JsonArray());
        nodes.add(n);
        if (SETTLED.contains(kind)) settled.put(key, id);
        if (at != null) stack.push(new Frame(n, path, at.choice(), new int[1]));
        return id;
    }
}
