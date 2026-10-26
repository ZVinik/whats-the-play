// SPDX-License-Identifier: GPL-3.0-or-later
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
        PrintStream savedOut = System.out;
        PrintStream savedErr = System.err;
        ByteArrayOutputStream stdout = new ByteArrayOutputStream();
        ByteArrayOutputStream stderr = new ByteArrayOutputStream();
        System.setOut(new PrintStream(stdout, true, StandardCharsets.UTF_8));
        System.setErr(new PrintStream(stderr, true, StandardCharsets.UTF_8));
        try {
            // The same call Main.main makes: stdout becomes the protocol stream, System.out goes to stderr.
            PrintStream protocol = Main.claimStdout();
            Main.serve(new BufferedReader(new StringReader("{\"id\":6,\"cmd\":\"chatter\"}")), protocol);
            System.out.println("late Forge chatter");
        } finally {
            System.setOut(savedOut);
            System.setErr(savedErr);
        }
        String protocolText = stdout.toString(StandardCharsets.UTF_8);
        for (String line : protocolText.split("\n")) {
            assertTrue(JsonParser.parseString(line).isJsonObject());
        }
        assertFalse(protocolText.contains("Forge says hello"));
        assertFalse(protocolText.contains("late Forge chatter"));
        assertTrue(stderr.toString(StandardCharsets.UTF_8).contains("Forge says hello"));
    }
}
