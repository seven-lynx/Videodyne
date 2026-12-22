package com.videodyne

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

/**
 * One film this device keeps, and where the viewer had got to in it.
 *
 * A kept film is the file itself, fetched once from `GET /vod/:id/file` (`src/vod.js:255-273`, the direct
 * half of D1's ladder) and played off the disk afterwards, so the server can be off, away, or out of
 * on-demand sessions and the film still plays. `file` is empty while it is still arriving - the transfer
 * writes `<item>.part` and renames it when the last byte lands - and `note` carries the one sentence a
 * refusal wrote, because a phone has no toast to lose it in.
 *
 * `bytes` and `total` are the two numbers a bar needs, and `total` is what the server said the file was:
 * zero until an answer carries a length, which is why a resumed transfer asks for the rest of a part it
 * cannot measure against anything yet.
 */
@Serializable
data class Download(
    val item: Int,
    val title: String,
    val total: Long = 0,
    val bytes: Long = 0,
    val duration: Double = 0.0,
    val file: String = "",
    val poster: String = "",
    val position: Double = 0.0,
    val note: String = "",
) {
    /** A kept film is one with a file of its own; a row without one is still arriving or a refusal. */
    val kept: Boolean get() = file.isNotEmpty()
}

/**
 * The arithmetic of keeping a film, with no socket and no disk in it.
 *
 * Everything hard about a download is here as a value: whether it fits (Q2), what byte a half file asks
 * for, whether the answer actually continued that half file, and what the row is called on disk. The
 * transfer ([DownloadStore]) only calls these, so the rules are proven on the JVM against no server and
 * no device - the seam [GuideNav], [VodRules] and [InfoActions] sit on.
 */
object DownloadMath {
    /** A file fits when there is at least its own length free. A length nobody knows is not a file to keep. */
    fun fits(size: Long, free: Long): Boolean = size > 0 && free >= size

    /**
     * The `Range` a part asks for, or null to ask for the whole file.
     *
     * A part of no bytes is the beginning; a part as long as the file is already the whole of it; and a
     * part of some bytes asks for everything after them - including when the server never said how long
     * the file is, which is the case a resumed transfer has after a kill.
     */
    fun resumeFrom(part: Long, total: Long): String? =
        if (part > 0 && (total <= 0 || part < total)) "bytes=$part-" else null

    /**
     * Must the part be thrown away before the answer is written into it?
     *
     * A `206` whose `content-range` starts where the part ends is the rest of the file and is appended to
     * it; anything else is the whole file from the beginning - a proxy that dropped the `Range`, a server
     * that answered `200` - and appending that to a half file would give a film that breaks in the middle.
     */
    fun restart(part: Long, code: Int, contentRange: String?): Boolean {
        if (part <= 0) return false
        if (code != 206) return true
        val start = contentRange?.removePrefix("bytes ")?.substringBefore('-')?.trim()?.toLongOrNull()
        return start != part
    }

    /** How full a progress bar is -> 0..1, and 0 while the length is unknown. */
    fun progress(bytes: Long, total: Long): Float {
        if (total <= 0 || bytes <= 0) return 0f
        return (bytes.toDouble() / total).coerceIn(0.0, 1.0).toFloat()
    }

    /**
     * The extension the answer's own type names, so a kept film's file is one a player recognises.
     *
     * These are the types `TYPES` in `src/vod.js:89-94` serves for the same library, and `.bin` is what an
     * unknown one gets: media3 sniffs the container from the bytes anyway, so the name is for the person
     * who goes looking in the folder, not for the player.
     */
    fun ext(type: String?): String = when (type?.substringBefore(';')?.trim()?.lowercase()) {
        "video/mp4" -> ".mp4"
        "video/webm" -> ".webm"
        "video/x-matroska" -> ".mkv"
        "video/x-msvideo" -> ".avi"
        "video/mp2t" -> ".ts"
        "video/mpeg" -> ".mpg"
        "video/ogg" -> ".ogv"
        "audio/mpeg" -> ".mp3"
        "audio/mp4" -> ".m4a"
        "audio/flac" -> ".flac"
        "audio/ogg" -> ".ogg"
        "audio/wav" -> ".wav"
        "audio/aac" -> ".aac"
        else -> ".bin"
    }

    /** The name a file is kept under: the item's own id, so two titles cannot collide and a delete is exact. */
    fun name(item: Int, ext: String): String = "$item$ext"

    /** A size as a person reads it: `640 B`, `1.5 GB`. */
    fun sizeText(bytes: Long): String {
        if (bytes <= 0) return "0 B"
        val units = listOf("B", "KB", "MB", "GB", "TB")
        var n = bytes.toDouble()
        var i = 0
        while (n >= 1024 && i < units.lastIndex) { n /= 1024; i++ }
        return "${unit(n)} ${units[i]}"
    }

    /** One decimal where it says something and none where it does not: `1`, `1.5`, `640`. */
    private fun unit(n: Double): String {
        val r = Math.round(n * 10) / 10.0
        return if (r == Math.floor(r)) r.toLong().toString() else r.toString()
    }

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val many = ListSerializer(Download.serializer())

    /** The index as the one line of JSON it is kept as. */
    fun encode(kept: List<Download>): String = json.encodeToString(many, kept)

    /**
     * The index with one kept film's place moved (#261).
     *
     * A kept row carries where the viewer got to, so it resumes there with the server off; a row still
     * arriving or refused is left exactly as it was. The caller decides when a write is due
     * (`VodRules.periodAt`).
     */
    fun remember(rows: List<Download>, item: Int, seconds: Double): List<Download> =
        rows.map { if (it.item == item && it.kept) it.copy(position = seconds) else it }

    /**
     * The index, or nothing kept at all. A file that is not there, one a kill cut in half and one written
     * by a later version of this app all read as "nothing kept" rather than as a crash on the way in.
     */
    fun decode(text: String?): List<Download> {
        if (text.isNullOrBlank()) return emptyList()
        return runCatching { json.decodeFromString(many, text) }.getOrDefault(emptyList())
    }
}
