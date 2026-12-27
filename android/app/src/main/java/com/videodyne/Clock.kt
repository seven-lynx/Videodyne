package com.videodyne

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * The one way either app writes a time of day, and the only place the hour goes through a pattern.
 *
 * The owner asked for 12 hours with AM and PM on every screen, not the device's 24-hour setting, so nothing
 * here asks the platform what it prefers: the hour comes out of the calendar as a number, `h:mm a` is built
 * from it, and the meridiem is the English word rather than a translated one. Digits are `Int.toString`,
 * so a device whose own numerals are not these numerals still draws these.
 */
object Clock {
    private data class At(val hour: Int, val minute: Int, val am: Boolean) {
        val text: String get() = "$hour:${two(minute)} ${if (am) "AM" else "PM"}"
    }

    private fun parts(seconds: Double): At {
        val c = Calendar.getInstance() // the guide's times are local epoch seconds, as every client reads them
        c.timeInMillis = if (seconds.isFinite()) (seconds * 1000.0).toLong() else 0L
        val h24 = c.get(Calendar.HOUR_OF_DAY)
        return At(if (h24 % 12 == 0) 12 else h24 % 12, c.get(Calendar.MINUTE), h24 < 12)
    }

    private fun two(n: Int) = if (n < 10) "0$n" else n.toString()

    /** `9:40 PM`: no leading zero on the hour, a two-digit minute, and the meridiem every time. */
    fun hm(seconds: Double): String = parts(seconds).text

    /**
     * `9:40–10:41 PM`, and `11:40 AM–12:41 PM` when the ends sit either side of noon or midnight: a range
     * names its meridiem once unless it needs both.
     */
    fun range(start: Double, end: Double): String {
        val a = parts(start)
        val b = parts(end)
        return if (a.am == b.am) "${a.hour}:${two(a.minute)}\u2013${b.hour}:${two(b.minute)} ${if (b.am) "AM" else "PM"}"
        else a.text + "\u2013" + b.text
    }

    /** `Sat 26 Dec  9:40 PM`: the satellite title strip's date, then the same time every other screen shows. */
    fun stamp(seconds: Double): String {
        val ms = if (seconds.isFinite()) (seconds * 1000.0).toLong() else 0L
        return SimpleDateFormat("EEE d MMM", Locale.getDefault()).format(Date(ms)) + "  " + hm(seconds)
    }
}
