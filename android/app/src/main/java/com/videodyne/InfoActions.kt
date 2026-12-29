package com.videodyne

/** One thing a sheet may offer about the item it describes. */
enum class InfoAction(val label: String) {
    PLAY("Play from beginning"),
    RESUME("Resume"),
    DOWNLOAD("Download"),
    SERIES("Go to Series"),
    WATCH("Add to Watchlist"),
    UNWATCH("Remove from Watchlist"),

    /**
     * The library's way out: a title page is a page of the guide's other mode, and until this chip a
     * Fire TV remote (which carries no Guide key) had no control that reached the schedule
     * (coordinator step 292). Never offered by a guide row's sheet - [InfoActions.libraryActions] adds it.
     */
    GUIDE("Back to guide"),
}

/**
 * The sheet: the thing a viewer asked about, what it is, and the actions the server has already agreed to.
 * `place` and `verdict` are kept because the resume arithmetic is read from the same answers the buttons
 * were built from, not asked a second time when one is pressed.
 *
 * Two sources, one sheet. A held OK in the guide asks about a [Programme] and carries the airing times only
 * a guide row knows; a tile or an episode in the library asks about a [LibItem] and carries no airing at
 * all. The readers below are what both surfaces draw, so a title, a poster and a plot are never read from
 * two different field sets - the drift [InfoActions.label] already closed for the controls (`58-anod/a5`).
 */
data class Sheet(
    val programme: Programme? = null,
    val detail: ItemDetail? = null,
    val actions: List<InfoAction> = emptyList(),
    val refusal: String? = null,
    val sel: Int = 0,
    val place: Place? = null,
    val verdict: Verdict? = null,
    // last, and after `verdict`: `AppVm.openSheet` built this positionally before the library had a sheet,
    // and a parameter inserted ahead of `detail` would have handed a `LibItem` to the wrong field
    val row: LibItem? = null,
) {
    /** The item behind the sheet; 0 when there is nothing to ask for. */
    val item: Int get() = programme?.item ?: row?.id ?: 0

    /** What draws the poster: `/api/art/:id` answers one per item, and a series page draws its own. */
    val posterId: Int get() = detail?.id?.takeIf { it > 0 } ?: row?.posterId ?: item

    val title: String get() = programme?.title?.ifBlank { null } ?: row?.title ?: "Untitled"

    /** The line under the title: `S1E4 · subtitle` from a guide row, `S1E4 · Series` from a library one. */
    val sub: String get() {
        val season = programme?.season ?: row?.season
        val episode = programme?.episode ?: row?.episode
        val head = if (season != null && episode != null) "S${season}E$episode" else ""
        val tail = programme?.subtitle?.ifBlank { null } ?: row?.sub.orEmpty()
        return listOf(head, tail).filter { it.isNotBlank() }.joinToString(" · ")
    }

    val year: Int? get() = row?.year ?: programme?.year ?: detail?.year
    val mpaa: String? get() =
        detail?.mpaa?.ifBlank { null } ?: row?.mpaa?.ifBlank { null } ?: programme?.mpaa?.ifBlank { null }
    val genres: List<String> get() = detail?.genres?.takeIf { it.isNotEmpty() } ?: programme?.genres.orEmpty()
    val plot: String get() =
        detail?.plot?.ifBlank { null } ?: row?.plot?.ifBlank { null } ?: programme?.plot.orEmpty()
    val cast: List<String> get() =
        detail?.actors?.map { it.name }?.filter { it.isNotBlank() }?.takeIf { it.isNotEmpty() } ?: row?.cast.orEmpty()
    val studios: List<String> get() = detail?.studios?.takeIf { it.isNotEmpty() } ?: row?.studios.orEmpty()
    val runtime: Int get() = detail?.runtime?.takeIf { it > 0 } ?: row?.runtime ?: 0

    /** The airing, in the channel's own clock: a guide row has one and a library tile must draw none. */
    val start: Double? get() = programme?.start
    val end: Double? get() = programme?.end
}

/**
 * What a sheet over the guide may offer, and what it says when it may offer nothing.
 *
 * Every action rests on an answer the server has already given, so a button on the screen is never a button
 * that fails: `Play` needs a `200` from `GET /vod/:id/verdict` (`src/vod.js`), `Resume` needs a stored place
 * worth resuming (`VodRules.resumable`), and `Go to Series` needs the `showId`/`kind` an item carries
 * (`docs/API.md`). A Signature (starter pack) title, a file outside its own shelf and a file deleted since
 * the scan are all a `404` from that verdict, and they are why [refusal] exists: the sheet says where it can
 * be watched instead of drawing a button that would 404. Pure, so the rules are held by a test, the seam
 * [GuideNav] and [VodRules] sit on.
 */
object InfoActions {
    /**
     * `[verdict]` null means the file has no servable copy, so no play and no resume are offered.
     *
     * `[kept]` is the surface's answer about keeping films (`58-anod/a6`): null when it keeps none, false
     * when this one could be kept, true when it already is. A `Download` chip over a film already on the
     * disk would be a second copy of it, so it is drawn from that answer rather than from a tap. Saying
     * "not offered here" with null and "offered and already done" with true is why the type is nullable:
     * a call site has to mean one of the two.
     *
     * `[watchlisted]` follows the same rule for the household list: null on a surface that does not offer
     * it - a guide row, the guide's sheet - and the server's own answer on a library page, which decides
     * the verb the button carries rather than whether one is drawn.
     */
    fun actions(detail: ItemDetail?, verdict: Verdict?, place: Place?, kept: Boolean? = null, watchlisted: Boolean? = null): List<InfoAction> {
        val id = detail?.id ?: return emptyList()
        if (id <= 0) return emptyList()
        val out = ArrayList<InfoAction>()
        val playable = verdict != null && verdict.mode.isNotEmpty()
        if (playable) {
            out.add(InfoAction.PLAY)
            val at = place?.position ?: 0.0
            val dur = place?.duration ?: verdict?.duration ?: 0.0
            if (VodRules.resumable(at, dur)) out.add(InfoAction.RESUME)
            if (kept == false) out.add(InfoAction.DOWNLOAD)
        }
        if (detail.showId != null) out.add(InfoAction.SERIES)
        if (watchlisted != null && detail.kind in listOf("movie", "episode")) {
            out.add(if (watchlisted) InfoAction.UNWATCH else InfoAction.WATCH)
        }
        return out
    }

    /**
     * The library's actions: what the server agreed to, then the page's own way out. A title page is a
     * page of the guide, so it always ends with [InfoAction.GUIDE] - drawn even when there is nothing to
     * play, because a title with no servable file is exactly where a viewer is most likely to be stuck.
     */
    fun libraryActions(detail: ItemDetail?, verdict: Verdict?, place: Place?, kept: Boolean? = null, watchlisted: Boolean? = null): List<InfoAction> =
        actions(detail, verdict, place, kept, watchlisted) + InfoAction.GUIDE

    /** The sentence a sheet says instead of a play button, or null when it may draw one. */
    fun refusal(detail: ItemDetail?, verdict: Verdict?): String? {
        val id = detail?.id ?: return null
        if (id <= 0) return null
        val playable = verdict != null && verdict.mode.isNotEmpty()
        return if (playable) null else "A channel airs this one - watch it there."
    }

    /** Where a `Resume` starts, and 0 when the place is not worth one. */
    fun resumeAt(place: Place?, verdict: Verdict?): Double =
        VodRules.resumeAt(place?.position ?: 0.0, place?.duration ?: verdict?.duration ?: 0.0)

    /** What the second action says, with the place it would resume from. */
    fun resumeLabel(place: Place?, verdict: Verdict?): String =
        VodRules.resumeLabel(place?.position ?: 0.0, place?.duration ?: verdict?.duration ?: 0.0)

    /** What an action says: the chip under a thumb and the button a remote lands on, in one place. */
    fun label(action: InfoAction, place: Place?, verdict: Verdict?): String =
        if (action == InfoAction.RESUME) resumeLabel(place, verdict) else action.label
}
