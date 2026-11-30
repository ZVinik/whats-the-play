// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonObject;
import java.util.List;
import org.testng.annotations.Test;

public class MainTest extends ForgeTest {
    /** Without an allow-list, step runs 3a's controllers: the expert enumerated, the AI opponent. */
    @Test
    public void stepRepliesAtDecisionAndEnd() {
        JsonObject root = ReplayTest.step(RunnerTest.BEARS, null, List.of());
        assertEquals(root.get("kind").getAsString(), "priority");
        assertEquals(root.get("player").getAsString(), "expert");
        assertEquals(root.get("phase").getAsString(), "MAIN1");
        assertEquals(root.get("fingerprint").getAsString(), View.fingerprint(root.getAsJsonObject("state")));
        assertEquals(root.getAsJsonArray("options").size(), 2);

        JsonObject end = ReplayTest.step(RunnerTest.BEARS, null, List.of(0));
        assertEquals(end.get("kind").getAsString(), "end");
        assertEquals(end.get("fingerprint").getAsString(), View.fingerprint(end.getAsJsonObject("state")));
        assertTrue(end.has("merge_key"));
        assertTrue(!end.has("options"));

        JsonObject rejected = ReplayTest.step("{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":8,\"name\":\"Root Maze\"},{\"id\":9,\"name\":\"Root Maze\"}],\"hand\":[{\"id\":1,\"name\":\"Forest\"}]}}",
                null, List.of(0));
        assertEquals(rejected.get("kind").getAsString(), "rejected");
        assertEquals(rejected.get("reason").getAsString(), "chooseSingleReplacementEffect");
    }

    @Test
    public void endReplyHasGameOver() {
        JsonObject end = ReplayTest.step(RunnerTest.BEARS, null, List.of(0));
        assertTrue(end.has("game_over"));
        assertEquals(end.get("game_over").getAsBoolean(), false);
        // An expert with nothing to draw loses at the draw step, and the turn ends there.
        JsonObject decked = ReplayTest.step("{\"turn\":3,\"phase\":\"UNTAP\",\"expert\":{\"hand\":[]}}", null, List.of());
        assertEquals(decked.get("kind").getAsString(), "end", decked.toString());
        assertEquals(decked.get("game_over").getAsBoolean(), true);
    }

    /** Casting in MAIN1, then not attacking, ends where not attacking, then casting in MAIN2, does; only the latter's last step fired. */
    @Test
    public void firedIsNotInTheFingerprint() {
        String board = GraphTest.PRIDEMATE.replace(",\"sick\":true", "");
        List<JsonObject> early = ReplayTest.walk(board, null, List.of(), ReplayTest.castThenPass(true));
        List<JsonObject> late = ReplayTest.walk(board, null, List.of(), r ->
                r.get("phase").getAsString().equals("MAIN1") ? ReplayTest.index(r, "pass") : ReplayTest.castThenPass(true).apply(r));
        JsonObject a = early.get(early.size() - 1);
        JsonObject b = late.get(late.size() - 1);
        assertEquals(a.get("fired").toString(), "[]");
        assertEquals(b.get("fired").toString(), GraphTest.PRIDEMATE_FIRED);
        assertEquals(a.get("fingerprint").getAsString(), b.get("fingerprint").getAsString());
    }

    @Test
    public void stepRefusesAMalformedAllowList() {
        JsonObject r = ServeTest.serve("{\"id\":1,\"cmd\":\"step\",\"seed\":1,\"path\":[],\"position\":" + RunnerTest.BEARS
                + ",\"allow\":{\"expert\":[\"Grizzly Bears\"]}}").get(0);
        assertEquals(r.get("error").getAsString(), "bad_request");
    }

    /** 3a's mode never merges roots; a no_mana it ignored would let a payment through unnoticed. */
    @Test
    public void stepRefusesNoManaWithoutAllowOrWithAnotherValue() {
        String req = "{\"id\":1,\"cmd\":\"step\",\"seed\":1,\"path\":[],\"position\":" + RunnerTest.BEARS;
        for (String tail : List.of(",\"no_mana\":\"expert\"}", ",\"allow\":{\"expert\":[],\"opponent\":[]},\"no_mana\":\"both\"}")) {
            JsonObject r = ServeTest.serve(req + tail).get(0);
            assertEquals(r.get("error").getAsString(), "bad_request", r.toString());
        }
    }

    /** The priority filter would judge affordability on the kept root's taps, skipping a play another merged root affords. */
    @Test
    public void stepRefusesNoManaForAPlayerWhoseAllowListHasPlays() {
        String position = RunnerTest.BEARS.replace("\"expert\":{", "\"expert\":{\"life\":20,")
                .replaceAll("}$", ",\"opponent\":{\"life\":20}}");
        String req = "{\"id\":1,\"cmd\":\"step\",\"seed\":1,\"path\":[],\"position\":" + position
                + ",\"allow\":{\"expert\":[\"Bear\"],\"opponent\":[]},\"no_mana\":\"expert\"}";
        JsonObject r = ServeTest.serve(req).get(0);
        assertEquals(r.get("error").getAsString(), "bad_request", r.toString());
        assertTrue(r.toString().contains("empty allow list"), r.toString());
    }
}
