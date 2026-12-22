package com.videodyne

/**
 * What a network change means for the server address, as one rule the JVM tests can hold (like `Retry`,
 * `Filters` and `Pairing`, and for the same reason - no Android unit test can construct an `AndroidViewModel`).
 *
 * The framework reports the network the app is already on the moment a callback is registered, and that notice
 * is not a change: acting on it would rebuild the client and fetch the guide again on every launch, on a network
 * that has not moved. The first notice is therefore spent, and every notice after it is a move (#303).
 */
class NetWatch {
    private var first = true

    /** True when this notice is the device moving to another network, false for the one it started on. */
    fun moved(): Boolean {
        if (first) { first = false; return false }
        return true
    }
}
