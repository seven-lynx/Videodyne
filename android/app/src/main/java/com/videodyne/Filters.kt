package com.videodyne

/** A filter chip above the guide: which channels are listed. Equal when the ids are equal. */
class ChannelFilter(val id: String, val label: String, val test: (Channel) -> Boolean) {
    override fun equals(other: Any?) = other is ChannelFilter && other.id == id
    override fun hashCode() = id.hashCode()

    companion object {
        /**
         * What a channel carries, when its `kind` cannot say it: a live stream is one kind and either a
         * music-video channel or a radio station, so the server names the medium beside the kind and every
         * chip that decides one asks this. A database written before the column answers null here, and the
         * chip answers exactly as it did.
         */
        private fun mediumOf(c: Channel) = c.medium ?: c.kind

        val ALL = ChannelFilter("all", "All channels") { true }
        val TV = ChannelFilter("tv", "TV") { it.kind == "tv" || it.kind == "clips" } // clips and interviews sit with TV
        val MOVIES = ChannelFilter("movie", "Movies") { it.kind == "movie" }
        val MUSIC = ChannelFilter("music", "Music Videos") { mediumOf(it) == "music" } // an audio track's medium is radio
        val RADIO = ChannelFilter("radio", "Radio") { mediumOf(it) == "radio" }
        val LIVE = ChannelFilter("live", "Live") { it.kind == "live" } // how the channel arrives, not what it carries
        val NETWORKS = ChannelFilter("network", "Networks") { it.key.startsWith("tv:studio:") }
        // a station's genre key is `radio:genre:*`, so the chip skips a radio medium as the web guide does
        val GENRES = ChannelFilter("genre", "Genres") { mediumOf(it) != "radio" && it.key.contains(":genre:") }

        /** The fixed chips; the server's channel groups are added after them (see [group]). */
        val entries = listOf(ALL, TV, MOVIES, MUSIC, RADIO, LIVE, NETWORKS, GENRES)

        /** A chip for one channel group (a library setting on the server). */
        fun group(name: String) = ChannelFilter("g:$name", name) { it.grp == name }

        fun byId(id: String) = if (id.startsWith("g:")) group(id.removePrefix("g:")) else entries.firstOrNull { it.id == id } ?: ALL
    }
}
