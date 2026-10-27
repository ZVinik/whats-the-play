// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import forge.GuiDesktop;
import forge.gui.GuiBase;
import forge.model.FModel;
import forge.localinstance.properties.ForgePreferences.FPref;

/** One-time headless Forge startup; mirrors Forge's own forge-gui-desktop AITest bootstrap. */
public final class ForgeRuntime {
    private static boolean ready;

    private ForgeRuntime() {}

    /** Idempotent: Forge's singletons cannot be initialized twice, and tests share one JVM. */
    public static synchronized void init() {
        if (ready) return;
        GuiBase.setInterface(new GuiDesktop());
        // Lazy loading indexes card names up front and parses a card script only on first use,
        // so startup stays a few seconds; cards are then fetched by name on demand.
        FModel.initialize(null, prefs -> {
            prefs.setPref(FPref.LOAD_CARD_SCRIPTS_LAZILY, true);
            prefs.setPref(FPref.UI_LANGUAGE, "en-US");
            return null;
        });
        ready = true;
    }
}
