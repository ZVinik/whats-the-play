// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.List;
import org.testng.annotations.Test;

/** Empower's Jace token (FRA): Forge names it "Jace Token" while 17Lands logs its abilities as Jace's. */
public class EmpowerTest extends ForgeTest {
    static final String JACE = "{\"turn\":3,\"expert\":{\"battlefield\":[{\"id\":1,\"name\":\"Forest\"},"
            + "{\"id\":2,\"name\":\"Forest\"}],\"hand\":[{\"id\":3,\"name\":\"Arcane Amphisbaena\"}],"
            + "\"library\":[{\"id\":4,\"name\":\"Island\"},{\"id\":5,\"name\":\"Hill Giant\"}]}}";

    /** Activate when offered, else cast, else the first option. */
    static int activateOrCast(JsonObject r) {
        for (String a : List.of("activate", "cast")) {
            List<JsonObject> o = ReplayTest.options(r);
            for (int i = 0; i < o.size(); i++) {
                if (o.get(i).has("action") && o.get(i).get("action").getAsString().equals(a)) return i;
            }
        }
        return 0;
    }

    @Test
    public void replayOffersTheJaceTokensAbilityByItsLoggedName() {
        String allow = "{\"expert\":[\"Arcane Amphisbaena\",\"Jace\"],\"opponent\":[]}";
        List<JsonObject> w = ReplayTest.walk(JACE, allow, List.of(), EmpowerTest::activateOrCast);
        assertTrue(w.stream().anyMatch(r -> r.has("options") && ReplayTest.options(r).stream()
                .anyMatch(o -> o.has("action") && o.get("action").getAsString().equals("activate"))), w.toString());
    }

    @Test
    public void exportedJaceTokenReloadsAsJace() {
        String allow = "{\"expert\":[\"Arcane Amphisbaena\"],\"opponent\":[]}";
        JsonObject pos = ExportTest.exported(JACE, allow, ExportTest.castThrough(JACE, allow));
        JsonObject root = ReplayTest.step(pos.toString(), null, List.of());
        JsonObject jace = null;
        for (JsonElement c : PositionTest.zone(root.getAsJsonObject("state"), "expert", "battlefield")) {
            if (c.getAsJsonObject().get("token").getAsBoolean()) jace = c.getAsJsonObject();
        }
        assertTrue(jace != null, root.toString());
        assertEquals(jace.get("name").getAsString(), "Jace Token", jace.toString());
        assertEquals(jace.getAsJsonObject("counters").get("LOYALTY").getAsInt(), 2, jace.toString());
    }

    /** Empower finds its token by type: without the Jace type a reloaded Jace would get a second Jace beside it. */
    @Test
    public void reloadedJaceIsEmpoweredAgain() {
        String pos = JACE.replace("{\"id\":2,\"name\":\"Forest\"}]",
                "{\"id\":2,\"name\":\"Forest\"},{\"id\":6,\"name\":\"u_empower\",\"token\":true,\"empower\":\"Jace\",\"counters\":{\"LOYALTY\":2}}]");
        String allow = "{\"expert\":[\"Arcane Amphisbaena\"],\"opponent\":[]}";
        JsonObject end = ExportTest.exported(pos, allow, ExportTest.castThrough(pos, allow));
        List<JsonObject> tokens = new java.util.ArrayList<>();
        for (JsonElement c : end.getAsJsonObject("expert").getAsJsonArray("battlefield")) {
            if (c.getAsJsonObject().has("token")) tokens.add(c.getAsJsonObject());
        }
        assertEquals(tokens.size(), 1, tokens.toString());
        assertEquals(tokens.get(0).get("empower").getAsString(), "Jace");
        assertEquals(tokens.get(0).getAsJsonObject("counters").get("LOYALTY").getAsInt(), 4, tokens.toString());
    }
}
