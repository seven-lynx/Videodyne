package com.videodyne

/**
 * The card's last line, which names the keys the card answers (coordinator step 293).
 *
 * It used to promise "OK  go" whatever the card held. A card with no action - a music or radio track,
 * whose file is resolved at air time and has no `/vod` verdict - consumed the press and did nothing,
 * which is the owner's "OK goes..." over a picture that never changed. A hint may only name a key the
 * card answers, so an actionless card offers Back and says nothing about OK.
 */
object SheetHint {

    private const val WITH_ACTIONS = "Back  close  ·  ← →  choose  ·  OK  go"
    private const val WITHOUT_ACTIONS = "Back  close"

    fun footer(hasActions: Boolean): String = if (hasActions) WITH_ACTIONS else WITHOUT_ACTIONS
}
