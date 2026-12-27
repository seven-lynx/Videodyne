package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Calendar
import java.util.Locale

/**
 * One 12-hour formatter for both apps.
 *
 * The owner asked for a 12-hour clock on every screen whatever the device is set to, so the pattern is
 * explicit - `h:mm a`, no leading zero on the hour - and the am/pm text is pinned to English. A device in
 * a 24-hour setting, or in a language whose own pattern writes 12.05 or a localized meridiem, must not
 * change a single character.
 */
class ClockTest {
    /** Epoch seconds for a wall time on this machine's own zone, which is the zone the guide's times are in. */
    private fun at(hour: Int, minute: Int, second: Int = 0, plusDays: Int = 0): Double {
        val c = Calendar.getInstance()
        c.set(2026, Calendar.DECEMBER, 26, hour, minute, second)
        c.set(Calendar.MILLISECOND, 0)
        return (c.timeInMillis + plusDays * 86_400_000L) / 1000.0
    }

    @Test
    fun midnightIsTwelveAm() {
        assertEquals("12:00 AM", Clock.hm(at(0, 0)))
    }

    @Test
    fun fivePastMidnightIsTwelveOhFiveAm() {
        assertEquals("12:05 AM", Clock.hm(at(0, 5)))
    }

    @Test
    fun noonIsTwelvePm() {
        assertEquals("12:00 PM", Clock.hm(at(12, 0)))
    }

    @Test
    fun theAfternoonIsPmWithoutATwentyFour() {
        assertEquals("1:30 PM", Clock.hm(at(13, 30)))
    }

    @Test
    fun theLastMinuteOfTheDayIsElevenFiftyNinePm() {
        assertEquals("11:59 PM", Clock.hm(at(23, 59)))
    }

    @Test
    fun theHourNeverCarriesAPad() {
        assertEquals("9:05 AM", Clock.hm(at(9, 5)))
        assertEquals("9:05 PM", Clock.hm(at(21, 5)))
    }

    @Test
    fun aSecondPastTheMinuteDoesNotRoundItUp() {
        assertEquals("1:30 PM", Clock.hm(at(13, 30, 59)))
    }

    @Test
    fun aRangeInsideOneMeridiemNamesItOnce() {
        assertEquals("9:40\u201310:41 PM", Clock.range(at(21, 40), at(22, 41)))
    }

    @Test
    fun aRangeAcrossNoonNamesBoth() {
        assertEquals("11:40 AM\u201312:41 PM", Clock.range(at(11, 40), at(12, 41)))
    }

    @Test
    fun aRangeAcrossMidnightNamesBoth() {
        assertEquals("11:40 PM\u201312:20 AM", Clock.range(at(23, 40), at(0, 20, plusDays = 1)))
    }

    @Test
    fun theDevicesLanguageDoesNotChangeTheText() {
        val was = Locale.getDefault()
        try {
            // a device in Arabic: its own am/pm are not AM and PM, and its digits are not these digits
            Locale.setDefault(Locale.forLanguageTag("ar-EG"))
            assertEquals("1:30 PM", Clock.hm(at(13, 30)))
            assertEquals("12:05 AM", Clock.hm(at(0, 5)))
        } finally {
            Locale.setDefault(was)
        }
    }
}
