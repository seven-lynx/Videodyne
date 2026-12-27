package com.videodyne

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The station page's own scale.
 *
 * A station chip draws its rows at `MusicBand`'s 24 px a minute, never on the television grid's 30-minute
 * ruler, and the page's one now line must fall inside the box on air on every row. The line is drawn once
 * over the whole rows column, so its x is `MusicBand.nowPx` and the boxes are `MusicBand.x` minus the same
 * scroll - the two cannot disagree on one page, and the line crosses the screen's density exactly once.
 */
class MusicGuideTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    private val now = 2000.0
    private val from = now - MusicBand.BEFORE
    private val px = MusicBand.PX.toFloat()
    private val scrolls = listOf(0f, 300f, 1200f)

    private val tracks = json.decodeFromString<Programme>(
        """{"id":77,"item":900,"start":1800.0,"end":2700.0,"title":"Midnight Gold",
            "trk":[[1800,2100,"Al Green - Let's Stay Together",900],
                   [2100,2400,"Nina Simone - Feeling Good",901]]}""",
    )

    /** A programme with no track list: its own half-hour box still holds the now line. */
    private val bare = json.decodeFromString<Programme>(
        """{"id":78,"item":901,"start":1900.0,"end":2200.0,"title":"Jazz Hour"}""",
    )

    private fun xOf(at: Double, scroll: Float) = MusicBand.x(at, from, px) - scroll

    @Test
    fun theNowLineFallsInsideTheBoxOnAirOnEveryStationRow() {
        // two stations, two scales of their own: one box from a track list, one from the programme itself
        val rows = listOf(tracks, bare).map { MusicBand.cells(it, from, from + MusicBand.BEFORE + MusicBand.AFTER) }
        for (scroll in scrolls) {
            val line = MusicBand.nowX(now, from, px, scroll)
            for ((i, cells) in rows.withIndex()) {
                val on = cells.firstOrNull { now >= it.start && now < it.end }
                assertTrue("row $i has no box on air at $now", on != null)
                val x = xOf(on!!.start, scroll)
                val w = ((on.end - on.start) / 60.0 * px).toFloat()
                assertTrue("row $i: line $line outside box $x .. ${x + w} at scroll $scroll", line >= x - 0.01f && line <= x + w + 0.01f)
            }
        }
    }

    @Test
    fun theNowLineIsOneXForEveryRowAndFollowsTheScroll() {
        // the same now, the same x, whichever row looks at it
        val lines = listOf(tracks, bare).map { MusicBand.nowX(now, from, px, 0f) }
        assertEquals(1, lines.distinct().size)
        // and scrolling the tracks column by dp moves the line by exactly that dp
        assertEquals(360f, MusicBand.nowX(now, from, px, 0f), 0.01f)
        assertEquals(60f, MusicBand.nowX(now, from, px, 300f), 0.01f)
        assertEquals(-840f, MusicBand.nowX(now, from, px, 1200f), 0.01f)
    }

    @Test
    fun theNowLineIsPlacedInScreenPixelsAtTheScreenSDensity() {
        // The boxes and the ruler are dp, and Compose crosses the density for them. The line is an IntOffset,
        // which is px, and it used to be handed the dp x directly: at density 2 it sat at half its x - seven
        // and a half minutes behind a clock at 24 px a minute, which is what the owner saw on the Fire TV.
        assertEquals(360f, MusicBand.nowPx(now, from, px, 1f, 0), 0.01f)
        assertEquals(720f, MusicBand.nowPx(now, from, px, 2f, 0), 0.01f)
        assertEquals(540f, MusicBand.nowPx(now, from, px, 1.5f, 0), 0.01f)
        // the scroll is already px, so it is subtracted once and not scaled
        assertEquals(420f, MusicBand.nowPx(now, from, px, 2f, 300), 0.01f)
        // a tick at the same wall time is at the same x in px as the line, so the clock above it reads true
        assertEquals(MusicBand.x(now, from, px) * 2f, MusicBand.nowPx(now, from, px, 2f, 0), 0.01f)
    }

    @Test
    fun theStationScaleIsTwentyFourPxAMinuteWithFifteenMinuteTicks() {
        assertEquals(24f, px, 0f)
        assertEquals(15.0 * 60, MusicBand.TICK, 0.0)
        // one tick is 360 dp, not the television ruler's half hour
        assertEquals(360f, MusicBand.x(from + MusicBand.TICK, from, px), 0.01f)
    }

    @Test
    fun aTelevisionChipHasNoStationsToDraw() {
        val tv = Channel(1, "BBC One", 1, "tv", "tv:studio:bbc one")
        val music = Channel(6, "Hallyu", 501, "music", "music:genre:k-pop")
        val radio = Channel(7, "Blocks 92.1", 801, "radio", "radio:genre:hip")
        val all = listOf(tv, music, radio).filter(ChannelFilter.ALL.test)
        assertEquals(emptyList<Channel>(), MusicBand.channels(all))
        assertEquals(emptyList<Channel>(), MusicBand.channels(listOf(tv, music).filter(ChannelFilter.TV.test)))
    }
}
