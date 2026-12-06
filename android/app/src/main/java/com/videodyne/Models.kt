package com.videodyne

import kotlinx.serialization.Serializable

@Serializable
data class Channel(
    val id: Int,
    val name: String,
    val number: Int? = null,
    val kind: String = "tv",
    val key: String = "",
    val grp: String? = null,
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
    val runtime: Int? = null,
    // the series this item belongs to, and what it is: a guide row carries neither, so this is what lets
    // a sheet offer Go to Series (null for a film that belongs to none)
    val showId: Int? = null,
    val kind: String = "",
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
