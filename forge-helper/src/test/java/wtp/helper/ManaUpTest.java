// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertFalse;

import com.google.gson.JsonObject;
import java.util.List;
import org.testng.annotations.Test;

/** The mana each player's untapped sources can make together on the next turn, as the maximal pools. */
public class ManaUpTest extends ForgeTest {
    /** A card is a name, {@code name!} for a summoning-sick one, or {@code T:name} for a token. */
    static JsonObject end(String... cards) {
        StringBuilder bf = new StringBuilder();
        int id = 100;
        for (String c : cards) {
            boolean sick = c.endsWith("!");
            boolean token = c.startsWith("T:");
            if (bf.length() > 0) bf.append(',');
            bf.append("{\"id\":").append(id++).append(",\"name\":\"").append(sick ? c.substring(0, c.length() - 1) : c.replace("T:", ""))
                    .append('"').append(sick ? ",\"sick\":true" : "").append(token ? ",\"token\":true" : "").append('}');
        }
        String pos = "{\"turn\":3,\"expert\":{\"battlefield\":[" + bf + "]}}";
        JsonObject r = ReplayTest.step(pos, null, List.of());
        // A creature that can attack asks first; not attacking leaves the same mana up.
        return r.get("kind").getAsString().equals("attackers") ? ReplayTest.step(pos, null, List.of(0)) : r;
    }

    static String expert(JsonObject end) {
        assertEquals(end.get("kind").getAsString(), "end", end.toString());
        return end.getAsJsonObject("mana_up").get("expert").toString();
    }

    @Test
    public void twoBasicsMakeOnePool() {
        JsonObject e = end("Island", "Forest");
        assertEquals(expert(e), "[[\"G\",\"U\"]]");
        assertEquals(e.getAsJsonObject("mana_up").get("opponent").toString(), "[]");
    }

    /** The Signet's {1} comes from either land, so both lands' colours can remain in the pool. */
    @Test
    public void aSignetCanBePaidByEitherLand() {
        assertEquals(expert(end("Island", "Forest", "Azorius Signet")), "[[\"G\",\"U\",\"W\"],[\"U\",\"U\",\"W\"]]");
    }

    /** Rugged Prairie is the closest real filter: {T}: Add {C}, and {R/W},{T}: Add two of R and W. */
    @Test
    public void aFilterLandKeepsItsPlainModeAndItsFiltering() {
        assertEquals(expert(end("Mountain", "Rugged Prairie")),
                "[[\"C\",\"R\"],[\"R\",\"R\"],[\"R\",\"W\"],[\"W\",\"W\"]]");
    }

    @Test
    public void aTreasureIsOneOfEachColour() {
        assertEquals(expert(end("T:c_a_treasure_sac")), "[[\"B\"],[\"G\"],[\"R\"],[\"U\"],[\"W\"]]");
    }

    @Test
    public void aTwoSymbolSourceAddsBoth() {
        assertEquals(expert(end("Forest", "Sol Ring")), "[[\"C\",\"C\",\"G\"]]");
    }

    @Test
    public void aSickManaCreatureAddsNothing() {
        assertEquals(expert(end("Forest", "Llanowar Elves!")), "[[\"G\"]]");
        assertEquals(expert(end("Forest", "Llanowar Elves")), "[[\"G\",\"G\"]]");
    }

    /** Restricted mana counts toward the amount but names no colour. */
    @Test
    public void restrictedManaIsADash() {
        assertEquals(expert(end("Forest", "Ancient Ziggurat")), "[[\"-\",\"G\"]]");
    }

    @Test
    public void tooManySourcesIsNamed() {
        String[] lands = new String[11];
        java.util.Arrays.fill(lands, "Forest");
        assertEquals(expert(end(lands)), "\"too_many_sources\"");
        String[] ten = new String[10];
        java.util.Arrays.fill(ten, "Forest");
        assertFalse(expert(end(ten)).contains("too_many"));
    }

    /** Which lands are left up is a real choice, but never part of what makes two ends the same view. */
    @Test
    public void manaUpIsNotInTheFingerprint() {
        JsonObject e = end("Island", "Forest");
        assertEquals(e.get("fingerprint").getAsString(), View.fingerprint(e.getAsJsonObject("state")));
    }
}
