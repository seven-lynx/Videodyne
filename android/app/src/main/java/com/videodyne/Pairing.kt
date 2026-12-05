package com.videodyne

/**
 * The eight characters a server shows so nothing has to be copied by hand (`src/auth.js` `PIN_ALPHABET`).
 *
 * The alphabet leaves out `0`, `1`, `I`, `O`, `L` and `U`, so no glyph can be read as another on a
 * television across the room; a character outside it is therefore a typo and is named rather than
 * silently swapped ([problem]). Pure, so the rules are tested on the JVM without a device - the same
 * seam `Retry` and `Filters` sit on.
 */
object Pairing {
    /** The glyphs a PIN is drawn from, in the server's own order. */
    const val ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
    const val LENGTH = 8

    /**
     * What the field holds, as the server reads it: upper case, with the spaces and the dash a person
     * writes down. `uppercase()` is the root-locale one on purpose - `i` must not become `İ` on a phone
     * whose language is Turkish, or a correct PIN would be refused.
     */
    fun normalise(typed: String): String = typed.uppercase().filter { !it.isWhitespace() && it != '-' }

    /** Why this cannot be sent yet, or null when it can. One sentence per way it is wrong. */
    fun problem(typed: String): String? {
        val pin = normalise(typed)
        val outside = pin.firstOrNull { it !in ALPHABET }
        if (outside != null) {
            return "\"$outside\" cannot be in a PIN: the eight characters are 2-9 and the letters other than I, O, L and U."
        }
        if (pin.isEmpty()) return "Type the PIN the server is showing."
        if (pin.length != LENGTH) return "A PIN is $LENGTH characters; that is ${pin.length}."
        return null
    }

    /** All eight characters are there and all of them can be in a PIN. */
    fun complete(typed: String): Boolean = problem(typed) == null

    /**
     * What the screen says about a pairing: the refusal when there was one, the confirmation when there
     * was not, and nothing at all when this device has never been paired. A PIN that worked used to close
     * Settings in silence, which reads exactly like the button having done nothing - and the PIN is the
     * whole of the setup for anyone who did not build the server.
     */
    fun notice(error: String?, server: String): String? = when {
        error != null -> error
        server.isBlank() -> null
        else -> "Connected to $server"
    }
}
