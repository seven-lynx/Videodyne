package com.videodyne

/** One thing a sheet may offer about the item it describes. */
enum class InfoAction(val label: String) {
    PLAY("Play from beginning"),
    RESUME("Resume"),
    SERIES("Go to Series"),
}

/**
 * The sheet drawn over the guide: the programme a viewer held OK on, what the item is, and the actions the
 * server has already agreed to. `place` and `verdict` are kept because the resume arithmetic is read from
 * the same answers the buttons were built from, not asked a second time when one is pressed.
 */
data class Sheet(
    val programme: Programme,
    val detail: ItemDetail? = null,
    val actions: List<InfoAction> = emptyList(),
    val refusal: String? = null,
    val sel: Int = 0,
    val place: Place? = null,
    val verdict: Verdict? = null,
)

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
    /** `[verdict]` null means the file has no servable copy, so no play and no resume are offered. */
    fun actions(detail: ItemDetail?, verdict: Verdict?, place: Place?): List<InfoAction> {
        val id = detail?.id ?: return emptyList()
        if (id <= 0) return emptyList()
        val out = ArrayList<InfoAction>()
        val playable = verdict != null && verdict.mode.isNotEmpty()
        if (playable) {
            out.add(InfoAction.PLAY)
            val at = place?.position ?: 0.0
            val dur = place?.duration ?: verdict?.duration ?: 0.0
            if (VodRules.resumable(at, dur)) out.add(InfoAction.RESUME)
        }
        if (detail.showId != null) out.add(InfoAction.SERIES)
        return out
    }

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
