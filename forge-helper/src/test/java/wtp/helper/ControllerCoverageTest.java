// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import static org.testng.Assert.assertEquals;
import static org.testng.Assert.assertTrue;

import forge.ai.PlayerControllerAi;
import forge.game.player.PlayerController;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.TreeSet;
import org.testng.annotations.Test;

/** Extends ForgeTest only because loading EnumeratingController initializes Forge enums that need it. */
public class ControllerCoverageTest extends ForgeTest {
    private static boolean declares(Class<?> c, Method m) {
        try {
            c.getDeclaredMethod(m.getName(), m.getParameterTypes());
            return true;
        } catch (NoSuchMethodException e) {
            return false;
        }
    }

    /** Overridden by the helper's controller or a class it extends below the AI's, such as RefusingController. */
    private static boolean overridden(Method m) {
        for (Class<?> c = EnumeratingController.class; c != PlayerControllerAi.class; c = c.getSuperclass()) {
            if (declares(c, m)) return true;
        }
        return false;
    }

    /**
     * A decision method is one Forge leaves abstract or the AI fills with its own judgment; inheriting
     * either silently would let the AI decide for the expert.
     */
    @Test
    public void everyDecisionMethodIsClassified() {
        List<String> missing = new ArrayList<>();
        for (Method m : PlayerController.class.getDeclaredMethods()) {
            int mod = m.getModifiers();
            if (!Modifier.isPublic(mod) || Modifier.isStatic(mod) || Modifier.isFinal(mod)) continue;
            if (!Modifier.isAbstract(mod) && !declares(PlayerControllerAi.class, m)) continue;
            if (overridden(m) || EnumeratingController.PASSTHROUGH.contains(m.getName())) continue;
            missing.add(m.getName() + Arrays.toString(m.getParameterTypes()));
        }
        assertTrue(missing.isEmpty(), "unclassified decision methods: " + missing);
    }

    @Test
    public void passthroughNamesExistAndAreNotOverridden() {
        TreeSet<String> stale = new TreeSet<>(EnumeratingController.PASSTHROUGH);
        for (Method m : PlayerController.class.getDeclaredMethods()) {
            if (!overridden(m)) stale.remove(m.getName());
        }
        assertEquals(stale, new TreeSet<>());
    }
}
