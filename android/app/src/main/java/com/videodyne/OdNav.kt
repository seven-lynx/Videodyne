package com.videodyne

/** Which page of the library is up: a screen of rails, the grid behind one, a film, or a series. */
enum class LibView { RAILS, GRID, DETAIL, SERIES }

/** The cursor over a screen of rails: the rail (or [OdNav.HERO]) and the tile inside it. */
data class LibCursor(val row: Int = 0, val tile: Int = 0)

/** Where the remote's cursor stands on the library's search pad: a row of cells and a cell in it. */
data class SearchPad(val row: Int = 0, val col: Int = 0)

/**
 * One film, one episode or one series as a page describes it.
 *
 * The catalogue carries what a tile needs and `/api/items/:id` carries what a page needs, and neither
 * carries all of it, so both are folded into this one shape and the views read one thing
 * (`public/app.js:381-393` does the same in the browser).
 */
data class LibItem(
    val id: Int,
    val kind: String,
    val title: String,
    val sub: String = "",
    val posterId: Int? = null,
    val year: Int? = null,
    val mpaa: String? = null,
    val rating: Double? = null,
    val runtime: Int = 0,
    val season: Int? = null,
    val episode: Int? = null,
    val showId: Int? = null,
    val plot: String = "",
    val cast: List<String> = emptyList(),
    val studios: List<String> = emptyList(),
    val episodes: Int = 0,
) {
    /** What the page calls it beside the title: `S1E4`, `Series`, `Film`. */
    val where: String get() = when {
        season != null && episode != null -> "S${season}E$episode"
        kind == "series" -> "Series"
        else -> "Film"
    }

    companion object {
        /** A catalogue row plus what `/api/items/:id` adds. */
        fun of(row: CatalogueRow, detail: ItemDetail?): LibItem = LibItem(
            id = row.id,
            kind = row.kind,
            title = row.title.ifBlank { detail?.title ?: "Untitled" },
            posterId = row.posterId,
            year = row.year ?: detail?.year,
            mpaa = detail?.mpaa,
            rating = detail?.rating,
            runtime = if (row.runtime > 0) row.runtime else detail?.runtime ?: 0,
            season = row.season,
            episode = row.episode,
            showId = detail?.showId,
            plot = detail?.plot.orEmpty(),
            cast = detail?.actors?.map { it.name }?.filter { it.isNotBlank() }.orEmpty(),
            studios = detail?.studios.orEmpty(),
            episodes = row.episodes,
        )

        /** One episode of a series page: the show's poster, the show's title as its sub-line. */
        fun of(episode: Episode, show: ShowPage, detail: ItemDetail?): LibItem = LibItem(
            id = episode.id,
            kind = "episode",
            title = episode.title.ifBlank { detail?.title ?: "Untitled" },
            sub = show.title,
            posterId = show.posterId,
            year = episode.year ?: detail?.year,
            mpaa = episode.mpaa ?: detail?.mpaa,
            rating = episode.rating ?: detail?.rating,
            runtime = if (episode.runtime > 0) episode.runtime else detail?.runtime ?: 0,
            season = episode.season,
            episode = episode.episode,
            showId = show.id,
            plot = episode.plot.ifBlank { detail?.plot.orEmpty() },
            cast = detail?.actors?.map { it.name }.orEmpty(),
            studios = detail?.studios.orEmpty(),
        )

        /** One whole series, as its own page describes it. */
        fun of(show: ShowPage): LibItem = LibItem(
            id = show.id,
            kind = "series",
            title = show.title,
            posterId = show.posterId,
            year = show.year,
            mpaa = show.mpaa,
            rating = show.rating,
            plot = show.plot,
            studios = show.studios,
            episodes = show.episodes,
        )
    }
}

/**
 * One chip above the grid: an order, the filters disclosure, or a facet inside it.
 *
 * A chip says what it would show and never how much of it there is - the library's chrome does not carry
 * counts (`public/ondemand.js:190-195`).
 */
data class LibChip(val label: String, val kind: String, val value: String = "", val on: Boolean = false)


/**
 * The library's cursor and its labels, as rules with no screen in them.
 *
 * The TV's answer to the web's `odMove`/`odBack`/`odPage` (`public/app.js:455-546`): a screen is rails, so
 * the cursor is a pair - the rail and the tile in it - and a rail's length is its own list. Pure, so a test
 * walks the D-pad without a device, the seam [GuideNav] and [VodRules] sit on.
 */
object OdNav {
    /** The cursor stands on the hero above the first rail. */
    const val HERO = -1
    /** The hero's two buttons: play the thing, or read its page. */
    const val HERO_BUTTONS = 2
    /** The tiles across one line of the grid, which is also how far a row step moves. */
    const val COLS = 5

    val screens = listOf("home", "movies", "tv")
    val orders = listOf("title" to "A–Z", "year" to "Newest", "genre" to "Genre", "added" to "Recently added")

    /**
     * The pad a remote types into: every letter and digit, then the four cells that edit the term.
     *
     * A television has no keyboard and a text field a D-pad cannot leave is a trap, so the search is the
     * same grid of cells a Roku keyboard offers. Rows are unequal on purpose - the last one holds the
     * four words - and [padStep] clamps a column onto the row it lands on rather than inventing a cell.
     */
    val padRows: List<List<String>> = listOf(
        "abcdefg".map { it.toString() },
        "hijklmn".map { it.toString() },
        "opqrstu".map { it.toString() },
        "vwxyz01".map { it.toString() },
        "2345678".map { it.toString() },
        listOf("9", "Space", "Del", "Clear", "Search"),
    )

    /** One step on the pad, kept inside its rows and inside the row's own length. */
    fun padStep(p: SearchPad, dx: Int, dy: Int): SearchPad {
        val row = (p.row + dy).coerceIn(0, padRows.lastIndex)
        val col = (p.col + dx).coerceIn(0, (padRows[row].size - 1).coerceAtLeast(0))
        return if (dy != 0) SearchPad(row, p.col.coerceIn(0, (padRows[row].size - 1).coerceAtLeast(0))) else SearchPad(row, col)
    }

    /** What a cell does to the term: one character is typed, the words edit, and Search keeps it. */
    fun padPress(term: String, key: String): String = when (key) {
        "Space" -> term + " "
        "Del" -> if (term.isEmpty()) "" else term.dropLast(1)
        "Clear" -> ""
        "Search" -> term
        else -> term + key
    }

    /** The sentence an empty answer says, which names the term the way the web's grid does. */
    fun noMatches(term: String): String = "Nothing matches \"${term.trim()}\"."

    /**
     * The rails a phone shows over a typed term: the same shelves, narrowed to the titles it names.
     *
     * A phone draws a column of rails and no grid, so there is nothing for the catalog's `q` to narrow - the
     * field over the rails narrows what the server already sent. A title matches when every word of the term
     * stands in its own words (its title, its show, its genres or its year), which is the same set of fields
     * the web box searches, and a rail left with no title is not drawn rather than drawn empty.
     */
    fun shelves(rows: List<Rail>, term: String): List<Rail> {
        val words = term.trim().lowercase().split(' ').map { it.trim() }.filter { it.isNotEmpty() }
        if (words.isEmpty()) return rows
        return rows.mapNotNull { rail ->
            val kept = rail.items.filter { row -> words.all { word -> haystack(row).contains(word) } }
            if (kept.isEmpty()) null else rail.copy(items = kept)
        }
    }

    /** One title's own words as the field reads them: title, show, genres and year, in lower case. */
    private fun haystack(row: CatalogueRow): String = listOf(
        row.title,
        row.showTitle.orEmpty(),
        row.genres.joinToString(" "),
        row.year?.toString().orEmpty(),
    ).joinToString(" ").lowercase()

    /** How many facets a row of chips holds before it stops being a row on a television. */
    private const val GENRES_SHOWN = 8
    private const val YEARS_SHOWN = 6

    fun screenLabel(id: String) = when (id) {
        "movies" -> "Movies"
        "tv" -> "TV Shows"
        else -> "Home"
    }

    /** `[` / `]` on the web; rewind / fast-forward on a remote. Wraps, so neither end is a dead key. */
    fun screenStep(current: String, dir: Int): String {
        val i = screens.indexOf(current).coerceAtLeast(0)
        return screens[(i + dir + screens.size) % screens.size]
    }

    /** One step inside the rail the cursor is on. On the hero it moves between its two buttons. */
    fun step(c: LibCursor, count: Int, dir: Int): LibCursor = when {
        c.row == HERO -> LibCursor(HERO, (c.tile + dir).coerceIn(0, HERO_BUTTONS - 1))
        else -> LibCursor(c.row, (c.tile + dir).coerceIn(0, (count - 1).coerceAtLeast(0)))
    }

    /**
     * One rail down (a positive delta) or up, with the hero above the first one. The tile index is clamped
     * to the rail it lands on, because a shorter rail cannot keep the index the last one had.
     */
    fun rail(c: LibCursor, delta: Int, rows: List<Rail>, hero: Boolean): LibCursor {
        if (rows.isEmpty()) return LibCursor(0, 0)
        val floor = if (hero) HERO else 0
        val row = (c.row + delta).coerceIn(floor, rows.size - 1)
        if (row == c.row) return c
        // the hero's two buttons are not tiles, so leaving it for a rail lands on that rail's first one
        if (row == HERO || c.row == HERO) return LibCursor(row, 0)
        val n = rows[row].items.size
        return LibCursor(row, c.tile.coerceIn(0, (n - 1).coerceAtLeast(0)))
    }

    /** Keep the cursor on something that exists after a screen has loaded a different set of rails. */
    fun clamp(c: LibCursor, rows: List<Rail>, hero: Boolean): LibCursor {
        if (rows.isEmpty()) return LibCursor(0, 0)
        val floor = if (hero) HERO else 0
        val row = c.row.coerceIn(floor, rows.size - 1)
        if (row == HERO) return LibCursor(HERO, c.tile.coerceIn(0, HERO_BUTTONS - 1))
        val n = rows[row].items.size
        return LibCursor(row, c.tile.coerceIn(0, (n - 1).coerceAtLeast(0)))
    }

    /** The grid's own move: a step across a line, or a whole line down. Never wraps onto the next row. */
    fun gridStep(c: LibCursor, count: Int, dx: Int, dy: Int): LibCursor {
        if (count <= 0) return LibCursor(0, 0)
        val next = if (dy != 0) c.tile + dy * COLS else c.tile + dx
        return LibCursor(0, next.coerceIn(0, count - 1))
    }

    /**
     * The screen's hero: Continue watching first, then Recently added, then Recently released, and within
     * each the first title that carries art - a billboard with a hole in it is worse than the shelf alone
     * (`public/ondemand.js:144-152`).
     */
    fun heroOf(rows: List<Rail>): Pair<Rail, CatalogueRow>? {
        for (kind in listOf("continue", "added", "released")) {
            val rail = rows.firstOrNull { it.kind == kind } ?: continue
            val item = rail.items.firstOrNull { it.posterId != null } ?: continue
            return rail to item
        }
        return null
    }

    /** What the hero's first button says: resume where the viewer stopped, or start at the beginning. */
    fun heroPlayLabel(item: CatalogueRow): String =
        VodRules.resumeLabel(item.position ?: 0.0, item.duration ?: item.runtime.toDouble())

    /**
     * The grid's tools: the four orders, then the filters behind one disclosure, closed until a viewer asks
     * for it. A facet row with nothing in it draws nothing, because a library nobody tagged has no genres to
     * offer (`public/ondemand.js:233-249`).
     */
    fun chips(scope: RailScope, sort: String, facets: Facets, filters: Boolean): List<LibChip> {
        val out = ArrayList<LibChip>()
        for ((id, label) in orders) out.add(LibChip(label, "sort", id, on = sort == id))
        out.add(LibChip(if (filters) "Hide filters" else "Filters", "filters", on = filters))
        if (!filters) return out
        out.add(LibChip("Everything", "type", "", on = scope.type.isNullOrEmpty()))
        out.add(LibChip("Films", "type", "movie", on = scope.type == "movie"))
        out.add(LibChip("Series", "type", "series", on = scope.type == "series"))
        for (g in facets.genre.take(GENRES_SHOWN)) out.add(LibChip(g.name, "genre", g.name, on = scope.genre == g.name))
        for (y in facets.year.take(YEARS_SHOWN)) out.add(LibChip(y.year.toString(), "year", y.year.toString(), on = scope.year == y.year.toString()))
        return out
    }

    /** The grid's tools with the search row on the end, whether the filters are open or not. */
    fun chips(scope: RailScope, sort: String, facets: Facets, filters: Boolean, term: String): List<LibChip> =
        chips(scope, sort, facets, filters) + LibChip(if (term.isBlank()) "Search" else "Search: " + term.trim(), "search")

    /** What the grid's header calls the scope it is showing: `Horror`, `1990s`, `Horror · Films`, `Everything`. */
    fun scopeTitle(scope: RailScope): String {
        val bits = ArrayList<String>()
        if (!scope.genre.isNullOrEmpty()) bits.add(scope.genre)
        val decade = scope.decade
        if (decade != null) bits.add("${decade}s") else if (!scope.year.isNullOrEmpty()) bits.add(scope.year)
        when (scope.type) {
            "movie" -> bits.add("Films")
            "series" -> bits.add("Series")
        }
        return if (bits.isEmpty()) "Everything" else bits.joinToString(" · ")
    }

    /** Every episode of a series, in the order the page draws them: the cursor is one index into one list. */
    fun flatEpisodes(s: ShowPage): List<Episode> = s.seasons.flatMap { it.episodes }

    /**
     * Back, one page at a time: a title or a series to whatever opened it, and either list out to the
     * guide. `null` is the guide. The owner's ruling (step 292) is the two-press rule: a title is one
     * press from the list it was opened from and that list is one press from the guide, so the way out
     * is never three pages deep and never a page that answers with itself.
     */
    fun back(view: LibView, from: LibView): LibView? = when (view) {
        LibView.DETAIL, LibView.SERIES -> from.takeIf { it != view }
        LibView.GRID, LibView.RAILS -> null
    }
}

