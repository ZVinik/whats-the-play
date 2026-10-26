// SPDX-License-Identifier: GPL-3.0-only
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.testng.annotations.Test;

public class ServeTest extends ForgeTest {
    static List<JsonObject> serve(String... lines) {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        PrintStream out = new PrintStream(buf, true, StandardCharsets.UTF_8);
        Main.serve(new BufferedReader(new StringReader(String.join("\n", lines))), out);
        List<JsonObject> replies = new ArrayList<>();
        for (String line : buf.toString(StandardCharsets.UTF_8).split("\n")) {
            if (!line.isEmpty()) replies.add(JsonParser.parseString(line).getAsJsonObject());
        }
        return replies;
    }

    @Test
    public void pingRepliesWithForgeVersion() {
        List<JsonObject> out = serve("{\"id\":1,\"cmd\":\"ping\"}");
        assertEquals(out.get(0).get("id").getAsInt(), 1);
        assertTrue(out.get(0).get("ok").getAsBoolean());
        assertEquals(out.get(0).get("forge").getAsString(), "2.0.15");
    }

    @Test
    public void badLineKeepsServing() {
        List<JsonObject> out = serve("not json", "{\"id\":2,\"cmd\":\"nope\"}", "{\"id\":3,\"cmd\":\"ping\"}");
        assertEquals(out.get(0).get("error").getAsString(), "bad_request");
        assertEquals(out.get(1).get("error").getAsString(), "unknown_command");
        assertEquals(out.get(1).get("id").getAsInt(), 2);
        assertTrue(out.get(2).get("ok").getAsBoolean());
    }

    @Test
    public void handlerExceptionBecomesForgeException() {
        Main.register("boom", req -> {
            throw new IllegalStateException("bang");
        });
        List<JsonObject> out = serve("{\"id\":4,\"cmd\":\"boom\"}", "{\"id\":5,\"cmd\":\"ping\"}");
        assertEquals(out.get(0).get("error").getAsString(), "forge_exception");
        assertTrue(out.get(0).get("detail").getAsString().contains("IllegalStateException: bang"));
        assertTrue(out.get(1).get("ok").getAsBoolean());
    }

    @Test
    public void forgeChatterNeverReachesProtocol() {
        Main.register("chatter", req -> {
            System.out.println("Forge says hello");
            return new JsonObject();
        });
        PrintStream saved = System.out;
        ByteArrayOutputStream stray = new ByteArrayOutputStream();
        System.setOut(new PrintStream(stray, true, StandardCharsets.UTF_8));
        List<JsonObject> out;
        try {
            // Mirrors Main.main: stdout is diverted before any request runs.
            out = serve("{\"id\":6,\"cmd\":\"chatter\"}");
        } finally {
            System.setOut(saved);
        }
        assertEquals(out.size(), 1);
        assertTrue(out.get(0).get("ok").getAsBoolean());
        assertFalse(out.get(0).toString().contains("Forge says hello"));
        assertTrue(stray.toString(StandardCharsets.UTF_8).contains("Forge says hello"));
    }
}
