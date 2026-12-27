package com.videodyne

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive

@Serializable
data class Channel(
    val id: Int,
    val name: String,
    val number: Int? = null,
    val kind: String = "tv",
    val key: String = "",
    val grp: String? = null,
    // What a channel carries, when its `kind` cannot say it: a live stream is one kind and either a
    // music-video channel or a radio station. Last, so a five-argument construction still binds `key`.
    val medium: String? = null,
)

@Serializable
data class Programme(
    val id: Int,
    val item: Int,
    val start: Double,
    val end: Double,
    val movie: Boolean = false,
    val title: String = "",
    val subtitle: String = "",
    val season: Int? = null,
    val episode: Int? = null,
    val year: Int? = null,
    val plot: String? = null,
    val rating: Double? = null,
    val mpaa: String? = null,
    val genres: List<String> = emptyList(),
    // a music or radio programme's track list, as `src/guide.js:guideEntry` answers it: [start, end, title, item]
    val trk: List<List<JsonElement>> = emptyList(),
) {
    fun airsAt(t: Double) = start <= t && end > t
}

@Serializable
data class EpgResponse(
    val now: Double = 0.0,
    val from: Double = 0.0,
    val to: Double = 0.0,
    val programmes: Map<String, List<Programme>> = emptyMap(),
)

@Serializable
data class Actor(val name: String = "", val role: String = "")

@Serializable
data class ItemDetail(
    val id: Int,
    val title: String = "",
    val showTitle: String? = null,
    val plot: String = "",
    val year: Int? = null,
    val actors: List<Actor> = emptyList(),
    val genres: List<String> = emptyList(),
    val studios: List<String> = emptyList(),
    @Serializable(with = WholeSeconds::class)
    val runtime: Int = 0,
    // the series this item belongs to, and what it is: a guide row carries neither, so this is what lets
    // a sheet offer Go to Series (null for a film that belongs to none)
    val showId: Int? = null,
    val kind: String = "",
    // the certificate and the star rating the answer carries beside the rest of the row
    val mpaa: String? = null,
    val rating: Double? = null,
)

/** A rail's narrowing: what its See all opens, and the query it asks. All null on a screen's whole shelf. */
@Serializable
data class RailScope(
    val type: String? = null,
    val sort: String? = null,
    val genre: String? = null,
    val year: String? = null,
    val decade: Int? = null,
)

/**
 * One tile of the library: a film, or a series folded from its episodes.
 *
 * `posterId` is an **item** id - `/api/art/:id` looks up items, so a series names an episode that carries
 * art and never its own show id. `newest` is the scan's own insert order (`items.id`), which is what
 * "recently added" sorts on without a timestamp any file would have to stamp.
 */
@Serializable
data class CatalogueRow(
    val key: String = "",
    val kind: String = "",
    val id: Int = 0,
    val title: String = "",
    val year: Int? = null,
    val genres: List<String> = emptyList(),
    @Serializable(with = WholeSeconds::class)
    val runtime: Int = 0,
    val episodes: Int = 0,
    val newest: Int = 0,
    val posterId: Int? = null,
    // carried by a Continue watching tile only: a place belongs to a file, so an episode is itself there
    val showTitle: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val position: Double? = null,
    val duration: Double? = null,
    val updated: Long? = null,
    // drawn by a surface whose rows are its own rather than the server's - the kept shelf's size line
    // (`KeptRail`), which no rail answer carries
    val note: String = "",
)

/** One shelf: what it is called, the scope its See all opens, and its tiles. */
@Serializable
data class Rail(
    val id: String = "",
    val title: String = "",
    val kind: String = "",
    val scope: RailScope = RailScope(),
    val total: Int = 0,
    val items: List<CatalogueRow> = emptyList(),
)

@Serializable
data class GenreCount(val name: String = "", val n: Int = 0)

@Serializable
data class YearCount(val year: Int = 0, val n: Int = 0)

@Serializable
data class KindCount(val movie: Int = 0, val series: Int = 0)

/** The chip counts, counted before the genre and year narrowing, so a chosen chip cannot empty the row. */
@Serializable
data class Facets(
    val genre: List<GenreCount> = emptyList(),
    val year: List<YearCount> = emptyList(),
    val type: KindCount = KindCount(),
)

/** `GET /api/ondemand/rows`: one screen of the library drawn as rails. */
@Serializable
data class Rows(
    val screen: String = "home",
    val now: Long = 0,
    val year: Int = 0,
    val rows: List<Rail> = emptyList(),
    val facets: Facets = Facets(),
)

/** `GET /api/ondemand`: one page of the catalogue, with the page it answered for. */
@Serializable
data class Catalogue(
    val items: List<CatalogueRow> = emptyList(),
    val total: Int = 0,
    val sort: String = "title",
    val type: String = "all",
    val offset: Int = 0,
    val limit: Int = 0,
    val facets: Facets = Facets(),
)

@Serializable
data class Episode(
    val id: Int = 0,
    val title: String = "",
    val plot: String = "",
    val year: Int? = null,
    val rating: Double? = null,
    val mpaa: String? = null,
    @Serializable(with = WholeSeconds::class)
    val runtime: Int = 0,
    val season: Int? = null,
    val episode: Int? = null,
    val aired: String = "",
)

@Serializable
data class Season(val season: Int = 0, val episodes: List<Episode> = emptyList())

/** `GET /api/shows/:id`: one series and its seasons, for the page behind Go to Series. */
@Serializable
data class ShowPage(
    val id: Int = 0,
    val title: String = "",
    val plot: String = "",
    val year: Int? = null,
    val rating: Double? = null,
    val mpaa: String? = null,
    val genres: List<String> = emptyList(),
    val studios: List<String> = emptyList(),
    val episodes: Int = 0,
    val posterId: Int? = null,
    val seasons: List<Season> = emptyList(),
)

/**
 * The series order, as the page draws it: every episode in one flat list, so "the one after this" is an index
 * rather than a season and an episode a caller has to walk. Pure, so a test can hold the end of a series with
 * no player in it (`public/ondemand.js:flatEpisodes`/`nextEpisode`).
 */
object Episodes {
    fun flat(show: ShowPage): List<Episode> = show.seasons.flatMap { it.episodes }

    /** The episode after [id] in the page's order, or null at the end, for a film, and for an id not in it. */
    fun after(show: ShowPage?, id: Int): Episode? {
        val s = show ?: return null
        val list = flat(s)
        val at = list.indexOfFirst { it.id == id }
        return if (at < 0) null else list.getOrNull(at + 1)
    }

    /** `S2E1 · Hello, Ms. Cobel`, never a bare "Untitled". */
    fun name(e: Episode): String {
        val where = if (e.season != null && e.episode != null) "S${e.season}E${e.episode}" else ""
        return listOf(where, e.title.ifBlank { "Untitled" }).filter { it.isNotBlank() }.joinToString(" · ")
    }
}

/**
 * The card an episode draws when it ends: the one after it, once.
 *
 * A film and the last episode of a series name nothing. The player reports `ENDED` more than once for a file
 * that was sought back to its end or re-opened at the same place, and a card already answered for that file
 * must not stand again - `offered` is the item the last card was for, so [card] answers only when it is a
 * different file. Pure, because nothing here needs a player: the screen draws what this decides.
 */
object UpNext {
    fun card(current: Int, next: Episode?, offered: Int?): Episode? =
        if (current > 0 && next != null && offered != current) next else null
}

/**
 * The station page: every music and radio channel, one box per track on its own scale.
 *
 * Pure arithmetic, so a test drives it with no screen (`public/guideband.js` is the web's copy of the same
 * numbers). The page's window is `now - 15m ... now + 2h`, `trk` is the track list the server already answers
 * for those channels, and a programme with no list is its own half-hour box so a row is never blank.
 */
data class BandTrack(val start: Double, val end: Double, val title: String, val item: Int)

data class BandCell(val program: Int, val at: Double, val title: String, val start: Double, val end: Double)

object MusicBand {
    /** px per minute on the band's own axis; the grid above stays at its `dpPerMin`.
     */
    const val PX = 24.0
    /** Seconds between the band's axis ticks (15 minutes). */
    const val TICK = 15.0 * 60
    /** The band starts 15 minutes before now, and ends two hours after. */
    const val BEFORE = 15.0 * 60
    const val AFTER = 2.0 * 3600

    /** music/radio channels, by the same rule the filter chips use (`medium || kind`). */
    fun medium(c: Channel): String = c.medium?.takeIf { it.isNotBlank() } ?: c.kind

    /** A music or radio channel: a page of its own, never a row under another chip. */
    fun isMusic(c: Channel): Boolean = medium(c) == "music" || medium(c) == "radio"

    fun channels(list: List<Channel>): List<Channel> = list.filter { isMusic(it) }

    /** Where a time sits on the music page, in dp from the left edge of its tracks column. */
    fun x(at: Double, from: Double, px: Float): Float = ((at - from) / 60.0 * px).toFloat()

    /** The page's now line inside a tracks column scrolled by [scroll] dp. */
    fun nowX(now: Double, from: Double, px: Float, scroll: Float): Float = x(now, from, px) - scroll

    /**
     * The page's now line in screen pixels, which is what an `IntOffset` takes: its dp x on the band's
     * scale at [density] px per dp, less the column's scroll, which is already px.
     *
     * The boxes and the ruler are placed with `.dp` and Compose crosses the density for them; the line was
     * placed with a bare `IntOffset(nowX)`, so at density 2 it sat at half its x - about seven and a half
     * minutes behind the clock. One helper makes the crossing once, where a test can read it.
     */
    fun nowPx(now: Double, from: Double, px: Float, density: Float, scrollPx: Int): Float =
        x(now, from, px) * density - scrollPx

    /** One programme's track list, read from the `[start, end, title, item]` arrays the guide sends. */
    fun tracks(p: Programme): List<BandTrack> = p.trk.mapNotNull { row ->
        if (row.size < 3) return@mapNotNull null
        val start = row[0].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
        val end = row[1].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
        BandTrack(start, end, row[2].jsonPrimitive.contentOrNull.orEmpty(), row.getOrNull(3)?.jsonPrimitive?.intOrNull ?: 0)
    }

    /**
     * The track on air at [at]: the box the clock is inside, or null in a gap and on a programme with no list.
     *
     * A rotation names the song rather than the half hour it sits in, and the television's banner and the
     * phone's pane have to name the same one, so the rule lives here and neither screen keeps its own.
     */
    fun current(p: Programme, at: Double): BandTrack? = tracks(p).firstOrNull { at >= it.start && at < it.end }

    /** The track that follows the one on air at [at]: the first that begins where that one ends, or null. */
    fun next(p: Programme, at: Double): BandTrack? {
        val list = tracks(p)
        val on = current(p, at) ?: return list.firstOrNull { it.start > at }
        return list.firstOrNull { it.start >= on.end - 1 }
    }

    /**
     * One programme's boxes across the window: each track clipped to it, dropped when it falls outside, and
     * the programme's own half-hour box when it carries no list at all.
     */
    fun cells(p: Programme, from: Double, to: Double): List<BandCell> {
        fun box(start: Double, end: Double, title: String, at: Double): BandCell? {
            val a = maxOf(start, from)
            val b = minOf(end, to)
            return if (b > a) BandCell(p.id, at, title, a, b) else null
        }
        val list = tracks(p).mapNotNull { box(it.start, it.end, it.title, it.start) }
        if (list.isNotEmpty()) return list
        return listOfNotNull(box(p.start, p.end, p.title, p.start))
    }
}

/**
 * The two Channel assignment settings Setup plans by (`docs/SETTINGS.md`), as value and label.
 *
 * `channelOverlap` decides whether a title that fits several channels airs on every one of them or on the one
 * whose tag is rarest, and `duplicateItems` whether the same title in two libraries is kept twice, once, or
 * once preferring the folder over a media server. Both change what the planner puts on air, so both are read
 * again rather than left standing on a plan the server has just replaced.
 */
object Assignments {
    val overlap = listOf(
        "multi" to "Every channel it fits",
        "single" to "The one whose tag is rarest",
    )
    val duplicates = listOf(
        "keep" to "Keep both copies",
        "oneCopy" to "Keep one copy",
        "preferLocal" to "Prefer the folder copy",
    )

    /**
     * One row of Setup's Channel assignment, as a screen draws it: the key it writes, the sentence above it and
     * the values it offers with the words a viewer reads. Both clients walk this rather than each keeping its
     * own copy of the two settings, so a value added here reaches both.
     */
    data class Row(val key: String, val label: String, val options: List<Pair<String, String>>)

    val rows: List<Row> = listOf(
        Row("channelOverlap", "A title that fits several channels:", overlap),
        Row("duplicateItems", "The same title in two libraries:", duplicates),
    )

    /** The value in force: the server's own when the list names it, the setting's default when it does not. */
    fun current(value: String?, options: List<Pair<String, String>>): String =
        options.firstOrNull { it.first == value }?.first ?: options.first().first

    /** What a row calls one value. */
    fun label(value: String, options: List<Pair<String, String>>): String =
        options.firstOrNull { it.first == value }?.second ?: value

    /** Whether writing this key means the guide has a new plan to read. */
    fun replans(key: String): Boolean = key == "channelOverlap" || key == "duplicateItems"
}

/** `GET /vod/:id/verdict`: `direct` fetches the file, `remux` and `transcode` the stream. */
@Serializable
data class Verdict(val id: Int = 0, val mode: String = "", val duration: Double? = null)

/**
 * A viewer's place in one file. The read answers `{item, position, duration, done}` and the write answers
 * `{ok, position, done}` for the same row, so one type holds both and every field has a default.
 */
@Serializable
data class Place(
    val item: Int = 0,
    val position: Double = 0.0,
    val duration: Double? = null,
    val done: Boolean = false,
    val ok: Boolean = false,
)

/** The run of adverts on air on one channel: when it started, when it ends, and how long that leaves. */
@Serializable
data class AdBreak(
    val start: Double = 0.0,
    val end: Double = 0.0,
    val endsIn: Double = 0.0,
)

/**
 * `GET /api/channels/:id/airing`: what the Skip Ads pill asks (`src/skip.js`).
 *
 * `canSkip` is the server's whole verdict - a break airing, the master advert switch on, that channel's own
 * switch on, and at least two seconds left - so a client draws the button from this field and never from a
 * clock, a schedule or a guess of its own. `break` is a Kotlin keyword, hence the serial name.
 */
@Serializable
data class Airing(
    val now: Long = 0,
    val kind: String? = null,
    val adsOn: Boolean = false,
    @SerialName("break") val adBreak: AdBreak? = null,
    val canSkip: Boolean = false,
    /** Whether the next track of a music or radio rotation may be cut (`src/skip.js:airingNow`). */
    val canNext: Boolean = false,
)

/** `POST /api/channels/:id/skip`: `seconds` is how much of the break never aired. */
@Serializable
data class SkipAnswer(val ok: Boolean = false, val seconds: Double = 0.0)

/** `POST /api/channels/:id/track`: the language the channel now sounds in, and whether the show keeps it. */
@kotlinx.serialization.Serializable
data class TrackAnswer(
    val track: String? = null,
    /** `show` when a series stores the language for its next episode, `once` when nothing is stored. */
    val saved: String = "once",
    /** `DELETE`'s own answer: whether a stored choice was there to forget. */
    val forgotten: Boolean? = null,
)

/**
 * `GET /api/ondemand/watchlist`: one viewer's saved titles, newest save first.
 *
 * A saved thing is a catalogue title - a film is its own item and an episode is listed as itself with its
 * series beside it - so the rows decode as [CatalogueRow], and `file` rides on the same row the catalogue
 * already draws. The list is the server's: nothing here is a copy the client keeps.
 */
@Serializable
data class Watchlist(val items: List<CatalogueRow> = emptyList(), val total: Int = 0)

/** `POST` and `DELETE /api/ondemand/watchlist`: the one title, and whether it is on the list now. */
@Serializable
data class WatchAnswer(val ok: Boolean = false, val item: Int = 0, val watchlisted: Boolean = false)

