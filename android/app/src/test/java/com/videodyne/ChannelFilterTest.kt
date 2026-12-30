package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelFilterTest {
    private val channels = listOf(
        Channel(1, "BBC One", 1, "tv", "tv:studio:bbc one"),
        Channel(2, "Laugh Track", 11, "tv", "tv:genre:comedy"),
        Channel(3, "Fright Night Cinema", 80, "movie", "movie:genre:horror"),
        Channel(4, "Warner Bros.", 90, "movie", "movie:studio:warner bros"),
        Channel(5, "1990s Cinema", 95, "movie", "movie:decade:1990"),
        // a music-video channel and the radio station beside it: the same brand answers both keys, so
        // only the medium tells the video channel from the audio one
        Channel(6, "Hallyu", 501, "music", "music:genre:k-pop"),
        Channel(7, "Blocks 92.1", 801, "radio", "radio:genre:hip"),
        // a live stream is one kind and either medium, so the server names the medium beside the kind
        Channel(8, "Rhino 70s", 601, "live", "rhino-70s", null, "music"),
        Channel(9, "Blocks 92.1 Live", 802, "live", "blocks-hip", null, "radio"),
        // and the medium answers when it and the kind disagree: this row was built from music-video
        // items before its pack declared it radio
        Channel(10, "Blocks Radio", 810, "music", "radio:genre:hip", null, "radio"),
        // a server group that holds a station: the group chip is not a door back onto the television page
        Channel(11, "Sunbird", 500, "live", "sunbird", "Music", "music"),
        // an interview channel is television: the chip says so, and a kind that is not radio must be caught here
        Channel(12, "The Long Talk", 12, "talk_interviews", "tv:talk:long talk"),
    )

    private fun ids(f: ChannelFilter) = channels.filter(f.test).map { it.id }

    @Test
    fun eachChipSelectsTheRightChannels() {
        // All is the television page: the five video channels, and neither station nor group station
        assertEquals(listOf(1, 2, 3, 4, 5, 12), ids(ChannelFilter.ALL))
        assertEquals(listOf(1, 2, 12), ids(ChannelFilter.TV)) // interviews sit with TV, as the comment says
        assertEquals(listOf(3, 4, 5), ids(ChannelFilter.MOVIES))
        assertEquals(listOf(1), ids(ChannelFilter.NETWORKS))
        assertEquals(listOf(2, 3), ids(ChannelFilter.GENRES)) // genre channels of every video kind, and never a station
    }

    @Test
    fun aStationAnswersOnlyTheMusicVideosAndRadioChips() {
        assertEquals("Music Videos", ChannelFilter.MUSIC.label)
        assertEquals(listOf(6, 8, 11), ids(ChannelFilter.MUSIC))
        assertEquals(listOf(7, 9, 10), ids(ChannelFilter.RADIO))
        // Live is how a channel arrives, not what it carries: a live music stream is still a station
        assertEquals(emptyList<Int>(), ids(ChannelFilter.LIVE))
        assertEquals(emptyList<Int>(), ids(ChannelFilter.group("Music")))
    }

    @Test
    fun everyChipExceptTheTwoStationChipsRejectsAStation() {
        val stations = channels.filter { MusicBand.isMusic(it) }
        assertEquals(6, stations.size)
        for (f in ChannelFilter.entries) {
            if (f == ChannelFilter.MUSIC || f == ChannelFilter.RADIO) continue
            assertEquals("${f.id} listed a station", emptyList<Int>(), stations.filter(f.test).map { it.id })
        }
        val group = ChannelFilter.group("Music")
        assertEquals(emptyList<Int>(), stations.filter(group.test).map { it.id })
    }

    @Test
    fun theChipForAChannelIsWhereThatChannelIsListed() {
        // a station lands on its own chip, and the chip's own test accepts it; nothing else does
        for (c in channels) {
            val f = ChannelFilter.forChannel(c)
            assertEquals("${c.name} was not listed by ${f.id}", true, f.test(c))
            if (MusicBand.isMusic(c)) assertEquals(true, f == ChannelFilter.MUSIC || f == ChannelFilter.RADIO)
            else assertEquals(ChannelFilter.ALL, f)
        }
        assertEquals(ChannelFilter.MUSIC, ChannelFilter.forChannel(channels[5]))
        assertEquals(ChannelFilter.RADIO, ChannelFilter.forChannel(channels[9]))
        assertEquals(ChannelFilter.ALL, ChannelFilter.forChannel(channels[0]))
    }

    @Test
    fun aTripThroughOnDemandLandsOnTheChipItWasFilteredBy() {
        // the viewer presses the On demand chip, and the library's last page answers Back with the guide
        assertNull(OdNav.back(LibView.RAILS, LibView.RAILS))
        // the list behind the guide comes back without the studio channels the Networks page draws:
        // the chip is the viewer's, so the rebuild keeps it rather than answering a page nobody asked for
        val noStudio = channels.filter { it != channels[0] }
        assertEquals(ChannelFilter.NETWORKS, ChannelFilter.restored(ChannelFilter.NETWORKS, noStudio, initial = false))
        // and the strip still names it, or the guide cannot say what it is filtered by
        assertTrue(ChannelFilter.shown(ChannelFilter.NETWORKS, ChannelFilter.NETWORKS, holds = false))
    }

    @Test
    fun theFirstLoadLandsOnAPageTheListHas() {
        // a chip kept in preferences may name a page this household's list never had, so the first load
        // is the one rebuild that moves it - and never to All when All is not where its channels live
        val noStudio = channels.filter { it != channels[0] }
        assertEquals(ChannelFilter.ALL, ChannelFilter.restored(ChannelFilter.NETWORKS, noStudio, initial = true))
        val stationsOnly = channels.filter { MusicBand.isMusic(it) }
        assertEquals(ChannelFilter.MUSIC, ChannelFilter.restored(ChannelFilter.NETWORKS, stationsOnly, initial = true))
        // a chip that holds nothing and is not the one in force is not drawn
        assertFalse(ChannelFilter.shown(ChannelFilter.MOVIES, ChannelFilter.NETWORKS, holds = false))
    }

    @Test
    fun savedIdsMapBackAndUnknownFallsBackToAll() {
        for (f in ChannelFilter.entries) assertEquals(f, ChannelFilter.byId(f.id))
        assertEquals(ChannelFilter.group("Stand Up"), ChannelFilter.byId("g:Stand Up"))
        assertEquals(ChannelFilter.ALL, ChannelFilter.byId("nonsense"))
    }
}
