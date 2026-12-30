package com.videodyne

/** A filter chip above the guide: which channels are listed. Equal when the ids are equal. */
class ChannelFilter(val id: String, val label: String, val test: (Channel) -> Boolean) {
    override fun equals(other: Any?) = other is ChannelFilter && other.id == id
    override fun hashCode() = id.hashCode()

    companion object {
        /**
         * The station rule: a music or radio channel is a page of its own, never a television row under
         * another chip. The server names the medium beside the kind, so a live stream of either medium is
         * a station too. A database written before the column existed answers `kind`, which is what the
         * chips used before the medium arrived.
         */
        private fun station(c: Channel) = MusicBand.isMusic(c)

        val ALL = ChannelFilter("all", "All channels") { !station(it) }
        val TV = ChannelFilter("tv", "TV") { !station(it) && (it.kind == "tv" || it.kind == "clips" || it.kind == "talk_interviews") } // TV, clips and interviews sit with TV
        val MOVIES = ChannelFilter("movie", "Movies") { !station(it) && it.kind == "movie" }
        val MUSIC = ChannelFilter("music", "Music Videos") { MusicBand.medium(it) == "music" } // an audio track's medium is radio
        val RADIO = ChannelFilter("radio", "Radio") { MusicBand.medium(it) == "radio" }
        val LIVE = ChannelFilter("live", "Live") { !station(it) && it.kind == "live" } // how the channel arrives, not what it carries
        val NETWORKS = ChannelFilter("network", "Networks") { !station(it) && it.key.startsWith("tv:studio:") }
        // a station's genre key is `radio:genre:*`, so the chip skips a station as the web guide does
        val GENRES = ChannelFilter("genre", "Genres") { !station(it) && it.key.contains(":genre:") }

        /** The fixed chips; the server's channel groups are added after them (see [group]). */
        val entries = listOf(ALL, TV, MOVIES, MUSIC, RADIO, LIVE, NETWORKS, GENRES)

        /** A chip for one channel group (a library setting on the server); a station stays off it. */
        fun group(name: String) = ChannelFilter("g:$name", name) { it.grp == name && !station(it) }

        /** The chip a channel is listed under: a station on its own, everything else on All. */
        fun forChannel(c: Channel) = when (MusicBand.medium(c)) {
            "music" -> MUSIC
            "radio" -> RADIO
            else -> ALL
        }

        fun byId(id: String) = if (id.startsWith("g:")) group(id.removePrefix("g:")) else entries.firstOrNull { it.id == id } ?: ALL

        /**
         * The chip a rebuilt channel list keeps, given the one in force.
         *
         * The chip belongs to the viewer who chose it: a scan that comes back without the studio channels
         * the Networks page draws, or a library setting that drops a group, is news about the list and not
         * the viewer's. So a rebuild keeps the chip, and a page the list no longer holds is drawn empty and
         * named by the strip, one press from a page that does hold. The first load is the one exception,
         * because the chip arrives from preferences and may name a page this household's list never had -
         * and All is only the answer while All holds a channel, since a station does not live there.
         */
        fun restored(on: ChannelFilter, all: List<Channel>, initial: Boolean): ChannelFilter {
            if (!initial || all.any(on.test)) return on
            return when {
                all.any(ALL.test) -> ALL
                all.any(MUSIC.test) -> MUSIC
                all.any(RADIO.test) -> RADIO
                else -> ALL
            }
        }

        /**
         * Whether the strip draws a chip: the page All, one that holds a channel, or the one in force. A
         * guide whose strip has no chip on it cannot say what it is filtered by, and reads as a page the
         * viewer never chose.
         */
        fun shown(chip: ChannelFilter, on: ChannelFilter, holds: Boolean) = chip == ALL || chip == on || holds
    }
}
