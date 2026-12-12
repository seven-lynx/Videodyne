package com.videodyne

import org.junit.Assert.assertEquals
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
    )

    private fun ids(f: ChannelFilter) = channels.filter(f.test).map { it.id }

    @Test fun eachChipSelectsTheRightChannels() {
        assertEquals((1..10).toList(), ids(ChannelFilter.ALL))
        assertEquals(listOf(1, 2), ids(ChannelFilter.TV))
        assertEquals(listOf(3, 4, 5), ids(ChannelFilter.MOVIES))
        assertEquals(listOf(1), ids(ChannelFilter.NETWORKS))
        assertEquals(listOf(2, 3, 6), ids(ChannelFilter.GENRES)) // genre channels of every video kind, and never a station
    }

    @Test fun theMusicVideosChipListsTheVideoChannelsAndNotTheStations() {
        assertEquals("Music Videos", ChannelFilter.MUSIC.label)
        assertEquals(listOf(6, 8), ids(ChannelFilter.MUSIC))
        assertEquals(listOf(7, 9, 10), ids(ChannelFilter.RADIO))
    }

    @Test fun aLiveStreamAnswersTheMediumAndLiveIsItsOwnChip() {
        // a live pack's channel has no kind that says what it carries, so the medium does: and when the
        // two disagree the medium wins, because the kind is only what the library it was built from says
        assertEquals(listOf(8, 9), ids(ChannelFilter.LIVE)) // how the channel arrives, not what it carries
        assertEquals(false, ids(ChannelFilter.MUSIC).contains(10))
    }

    @Test fun savedIdsMapBackAndUnknownFallsBackToAll() {
        for (f in ChannelFilter.entries) assertEquals(f, ChannelFilter.byId(f.id))
        assertEquals(ChannelFilter.group("Stand Up"), ChannelFilter.byId("g:Stand Up"))
        assertEquals(ChannelFilter.ALL, ChannelFilter.byId("nonsense"))
    }
}
