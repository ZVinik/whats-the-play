// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

import org.testng.annotations.BeforeClass;

/** Base for tests that need the Forge engine; init is idempotent so subclasses share one startup. */
public abstract class ForgeTest {
    @BeforeClass
    public void initForge() {
        ForgeRuntime.init();
    }
}
