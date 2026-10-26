// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

/**
 * A decision the helper can't enumerate. It rejects the whole run rather than letting Forge's AI guess,
 * so a graph is never silently incomplete. An Error for the same reason as {@link NeedChoice}.
 */
public final class Unsupported extends Error {
    public final String reason;

    public Unsupported(String reason) {
        super(reason, null, false, false);
        this.reason = reason;
    }
}
