// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

/** JSON-lines server: one request object per stdin line, exactly one reply object per stdout line. */
public final class Main {
    /** Later commands (load, enumerate, ...) register here; the pipeline only sees the reply envelope. */
    private static final Map<String, Function<JsonObject, JsonObject>> COMMANDS = new ConcurrentHashMap<>();

    static {
        register("ping", req -> {
            JsonObject r = new JsonObject();
            r.addProperty("forge", "2.0.15");
            return r;
        });
        register("check_cards", req -> {
            JsonArray missing = new JsonArray();
            if (!req.has("names")) throw new BadRequest("missing names");
            req.getAsJsonArray("names").forEach(n -> {
                if (!Games.isKnown(n.getAsString())) missing.add(n);
            });
            if (req.has("tokens")) {
                req.getAsJsonArray("tokens").forEach(n -> {
                    if (!Games.isKnownToken(n.getAsString())) missing.add(n);
                });
            }
            JsonObject r = new JsonObject();
            r.add("missing", missing);
            return r;
        });
        register("load", req -> {
            if (!req.has("position")) throw new BadRequest("missing position");
            JsonObject view = View.of(Games.load(Position.fromJson(req.getAsJsonObject("position")), 0));
            JsonObject r = new JsonObject();
            r.add("state", view);
            r.addProperty("fingerprint", View.fingerprint(view));
            return r;
        });
        register("blocks", req -> {
            List<Integer> path = path(req);
            TurnRunner.Outcome o = TurnRunner.run(Position.fromJson(req.getAsJsonObject("position")),
                    req.get("seed").getAsLong(), path, blockOverrides(req), true, false, choiceOverrides(req));
            // A rejection is the position's (the graph would be unsupported too), not a path that misses the blocks.
            if (o instanceof TurnRunner.Rejected rj) throw new Failure("rejected", rj.reason());
            if (!(o instanceof TurnRunner.AtChoice at) || !at.choice().kind().equals("blocks")) {
                throw new Failure("not_at_blocks", o instanceof TurnRunner.AtChoice c ? "stopped at a " + c.choice().kind()
                        + " choice" : o instanceof TurnRunner.AtEnd ? "reached the end of the turn" : "a play on the path was rolled back");
            }
            JsonObject r = new JsonObject();
            // The assignments' IDs are this view's, so the reply reads on its own.
            r.add("state", at.view());
            r.addProperty("fingerprint", View.fingerprint(at.view()));
            r.addProperty("block_key", at.blockKey());
            JsonArray assignments = new JsonArray();
            at.choice().options().forEach(opt -> assignments.add(opt.label()));
            r.add("assignments", assignments);
            return r;
        });
        register("graph", req -> {
            for (String f : List.of("position", "seed")) if (!req.has(f)) throw new BadRequest("missing " + f);
            long seed;
            int maxNodes;
            try {
                seed = req.get("seed").getAsLong();
                maxNodes = req.has("max_nodes") ? req.get("max_nodes").getAsInt() : 5000;
            } catch (RuntimeException e) {
                throw new BadRequest("seed and max_nodes must be integers");
            }
            if (maxNodes < 1) throw new BadRequest("max_nodes must be at least 1");
            boolean steps = false;
            if (req.has("steps")) {
                // getAsBoolean would take the string "true" and a bare 1 as booleans; only a JSON boolean is one.
                if (!req.get("steps").isJsonPrimitive() || !req.get("steps").getAsJsonPrimitive().isBoolean()) {
                    throw new BadRequest("steps must be a boolean");
                }
                steps = req.get("steps").getAsBoolean();
            }
            return GraphBuilder.build(Position.fromJson(req.getAsJsonObject("position")), seed, maxNodes, blockOverrides(req), steps,
                    choiceOverrides(req));
        });
        register("step", req -> {
            List<Integer> path = path(req);
            Position p = Position.fromJson(req.getAsJsonObject("position"));
            long seed = req.get("seed").getAsLong();
            String noMana = noMana(req);
            TurnRunner.Outcome o = req.has("allow") ? TurnRunner.replay(p, seed, path, allow(req.get("allow")), noMana, choiceOverrides(req))
                    : TurnRunner.run(p, seed, path, blockOverrides(req), false, false, choiceOverrides(req));
            JsonObject r = new JsonObject();
            if (o instanceof TurnRunner.AtChoice at) {
                r.addProperty("kind", at.choice().kind());
                r.addProperty("player", at.choice().player());
                r.add("phase", at.view().get("phase"));
                r.add("state", at.view());
                r.addProperty("fingerprint", View.fingerprint(at.view()));
                r.addProperty("merge_key", at.mergeKey());
                r.add("fired", at.fired());
                JsonArray options = new JsonArray();
                at.choice().options().forEach(opt -> options.add(opt.label()));
                r.add("options", options);
            } else if (o instanceof TurnRunner.AtEnd end) {
                r.addProperty("kind", "end");
                r.add("state", end.view());
                r.addProperty("fingerprint", View.fingerprint(end.view()));
                r.addProperty("merge_key", end.mergeKey());
                r.add("fired", end.fired());
                // A concession can cut a turn's record short, so only a game that is really over proves a kill on the last turn.
                r.addProperty("game_over", end.game().game().isGameOver());
                // Outside the view so it can't enter the fingerprint: which lands stay up is a real choice, but ends
                // holding the same plays are one end to everything that compares them.
                // Only on request: pricing every play at every end is slow, and only the graded turn needs it.
                if (req.has("held_up") && req.get("held_up").getAsBoolean()) r.add("held_up", HeldUp.of(end.game()));
            } else if (o instanceof TurnRunner.Rejected rj) {
                r.addProperty("kind", "rejected");
                r.addProperty("reason", rj.reason());
            } else {
                r.addProperty("kind", "rolled_back");
            }
            return r;
        });
        register("export", req -> {
            List<Integer> path = path(req);
            return Export.run(Position.fromJson(req.getAsJsonObject("position")), req.get("seed").getAsLong(), path,
                    req.has("allow") ? allow(req.get("allow")) : null, noMana(req), choiceOverrides(req));
        });
    }

    /** Checks the fields a path-following command needs; returns the path. */
    private static List<Integer> path(JsonObject req) {
        for (String f : List.of("position", "seed", "path")) if (!req.has(f)) throw new BadRequest("missing " + f);
        List<Integer> path = new ArrayList<>();
        try {
            req.getAsJsonArray("path").forEach(e -> path.add(e.getAsInt()));
            req.get("seed").getAsLong();
        } catch (RuntimeException e) {
            throw new BadRequest("path must be a list of integers and seed an integer");
        }
        return path;
    }

    /** {@code allow}: {"expert":[names],"opponent":[names]}, both required; a name repeats once per play allowed. */
    private static Map<String, List<String>> allow(JsonElement allow) {
        Map<String, List<String>> out = new HashMap<>();
        try {
            for (String who : List.of("expert", "opponent")) {
                List<String> names = new ArrayList<>();
                allow.getAsJsonObject().getAsJsonArray(who).forEach(n -> names.add(n.getAsJsonPrimitive().getAsString()));
                out.put(who, names);
            }
        } catch (RuntimeException e) {
            throw new BadRequest("allow must be {\"expert\":[names],\"opponent\":[names]}");
        }
        return out;
    }

    /**
     * {@code no_mana}: "expert" or "opponent", absent for neither. Replay mode only: 3a's mode has no merged roots,
     * and silently ignoring it there would let a payment through.
     */
    private static String noMana(JsonObject req) {
        if (!req.has("no_mana")) return null;
        JsonElement v = req.get("no_mana");
        if (!req.has("allow") || !v.isJsonPrimitive() || !List.of("expert", "opponent").contains(v.getAsString())) {
            throw new BadRequest("no_mana must be \"expert\" or \"opponent\", with allow");
        }
        // Python merges roots over a player's land taps only when that player has no play to make. With plays, the
        // priority filter's affordability check would use the kept root's taps and skip a play another root affords.
        if (!allow(req.get("allow")).get(v.getAsString()).isEmpty()) {
            throw new BadRequest("no_mana needs an empty allow list for " + v.getAsString());
        }
        return v.getAsString();
    }

    /** A refusal with its own error code, for outcomes the caller must tell apart from a malformed request. */
    static final class Failure extends RuntimeException {
        final String code;

        Failure(String code, String detail) {
            super(detail);
            this.code = code;
        }
    }

    /** {@code block_overrides}: the position's View.blockKey to {"blocks":{attackerId:[blockerIds]}}; absent is none. */
    static Map<String, JsonObject> blockOverrides(JsonObject req) {
        Map<String, JsonObject> out = new HashMap<>();
        if (!req.has("block_overrides")) return out;
        if (!req.get("block_overrides").isJsonObject()) throw new BadRequest("block_overrides is not an object");
        req.getAsJsonObject("block_overrides").entrySet().forEach(e -> {
            if (!e.getValue().isJsonObject()) throw new BadRequest("block override for " + e.getKey() + " is not an object");
            out.put(e.getKey(), e.getValue().getAsJsonObject());
        });
        return out;
    }

    /** {@code choice_overrides}: {"color": "White|Blue|Black|Red|Green"} fixes every enumerated enters-color choice; absent is none. */
    static Map<String, String> choiceOverrides(JsonObject req) {
        if (!req.has("choice_overrides")) return Map.of();
        if (!req.get("choice_overrides").isJsonObject()) throw new BadRequest("choice_overrides is not an object");
        Map<String, String> out = new HashMap<>();
        req.getAsJsonObject("choice_overrides").entrySet().forEach(e -> {
            JsonElement v = e.getValue();
            if (!e.getKey().equals("color") || !v.isJsonPrimitive() || !v.getAsJsonPrimitive().isString()
                    || !List.of("White", "Blue", "Black", "Red", "Green").contains(v.getAsString())) {
                throw new BadRequest("choice_overrides takes only \"color\": White, Blue, Black, Red or Green");
            }
            out.put(e.getKey(), v.getAsString());
        });
        return out;
    }

    private Main() {}

    /** Package-private so tests can add handlers without widening the public surface. */
    static void register(String cmd, Function<JsonObject, JsonObject> handler) {
        COMMANDS.put(cmd, handler);
    }

    public static void main(String[] args) throws IOException {
        PrintStream protocol = claimStdout();
        System.setProperty("java.awt.headless", "true");
        ForgeRuntime.init();
        serve(new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8)), protocol);
    }

    /**
     * Forge prints to System.out freely; the real stdout is captured for the protocol and System.out
     * pointed at stderr. This must run before ForgeRuntime.init, or startup chatter would corrupt the
     * stream the pipeline parses. Separate from main so a test can pin the redirect.
     */
    static PrintStream claimStdout() {
        PrintStream protocol = new PrintStream(System.out, true, StandardCharsets.UTF_8);
        System.setOut(System.err);
        return protocol;
    }

    static void serve(BufferedReader in, PrintStream out) {
        try {
            for (String line = in.readLine(); line != null; line = in.readLine()) {
                if (line.isBlank()) continue;
                out.println(handle(line));
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static JsonObject handle(String line) {
        JsonObject req;
        try {
            req = JsonParser.parseString(line).getAsJsonObject();
        } catch (RuntimeException e) {
            return error(null, "bad_request", "not a JSON object: " + e.getMessage());
        }
        JsonElement id = req.get("id");
        JsonElement cmd = req.get("cmd");
        if (cmd == null || !cmd.isJsonPrimitive()) return error(id, "bad_request", "missing cmd");
        Function<JsonObject, JsonObject> handler = COMMANDS.get(cmd.getAsString());
        if (handler == null) return error(id, "unknown_command", cmd.getAsString());
        try {
            JsonObject reply = new JsonObject();
            reply.add("id", id);
            reply.addProperty("ok", true);
            handler.apply(req).entrySet().forEach(e -> reply.add(e.getKey(), e.getValue()));
            return reply;
        } catch (BadRequest e) {
            return error(id, "bad_request", e.getMessage());
        } catch (Failure e) {
            return error(id, e.code, e.getMessage());
        } catch (Games.UnknownCard e) {
            return error(id, "unknown_card", e.getMessage());
        } catch (Exception e) {
            return error(id, "forge_exception", e.getClass().getName() + ": " + e.getMessage());
        }
    }

    private static JsonObject error(JsonElement id, String code, String detail) {
        JsonObject r = new JsonObject();
        r.add("id", id);
        r.addProperty("ok", false);
        r.addProperty("error", code);
        r.addProperty("detail", detail);
        return r;
    }
}
