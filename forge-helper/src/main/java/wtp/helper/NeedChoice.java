// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

/**
 * Stops a run at a decision the prefix doesn't cover. An Error, not an Exception, so the
 * {@code catch (Exception)} blocks inside Forge's effect resolution can't swallow it.
 */
public final class NeedChoice extends Error {
    public final Choice choice;

    public NeedChoice(Choice choice) {
        super(choice.kind(), null, false, false);
        this.choice = choice;
    }
}
