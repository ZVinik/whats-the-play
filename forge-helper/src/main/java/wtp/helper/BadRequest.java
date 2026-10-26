// SPDX-License-Identifier: GPL-3.0-or-later
package wtp.helper;

/** A handler's way to reject a malformed request; Main.handle maps it to the bad_request error code. */
public final class BadRequest extends RuntimeException {
    public BadRequest(String detail) {
        super(detail);
    }
}
