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
    }
}
