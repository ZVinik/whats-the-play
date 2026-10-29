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

        JsonObject rejected = ReplayTest.step("{\"turn\":3,\"expert\":{\"hand\":[{\"id\":1,\"name\":\"Thriving Heath\"}]}}",
                null, List.of(0));
        assertEquals(rejected.get("kind").getAsString(), "rejected");
        assertEquals(rejected.get("reason").getAsString(), "chooseSingleReplacementEffect");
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
}
