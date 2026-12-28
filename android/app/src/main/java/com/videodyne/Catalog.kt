package com.videodyne

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The free channels every install carries: `assets/catalog.json`, generated from `src/starters/` by
 * `tools/catalog.mjs`.
 *
 * A viewer with no server has no ffmpeg and no `/live/:id` to ask, so the packs are drawn as channels
 * from this file and a channel plays one item straight from archive.org. The file is data written by one
 * command from one list, so what a client shows cannot drift from what the server seeds.
 */
@Serializable
data class CatalogItem(val id: String = "", val file: String = "", val runtime: Int = 0, val title: String = "")

/**
 * One pack: the channel a guide draws and the rows it plays in order. `show` is the pack's series title
 * when it declares one (null for a pack of films), and `id`/`file` are what [Catalog.url] builds a
 * download address from.
 */
@Serializable
data class CatalogPack(
    val id: String = "",
    val name: String = "",
    val type: String = "",
    val basis: String = "",
    val source: String = "",
    val show: String? = null,
    val items: List<CatalogItem> = emptyList(),
)

/** The file: its schema, the instant the schedule counts from, the counts it wrote, and the packs. */
@Serializable
data class CatalogFile(
    val schema: Int = 0,
    val epoch: Double = 0.0,
    val packs: Int = 0,
    val items: Int = 0,
    val channels: List<CatalogPack> = emptyList(),
)

/** What is on air in one pack at an instant: the item, where its slot began and where it ends. */
data class Air(val index: Int, val item: CatalogItem, val start: Double, val end: Double)

object Catalog {
    /** The asset name inside the APK, beside the drawables and the layouts. */
    const val ASSET = "catalog.json"

    /** The schema this build understands; a file that says otherwise is refused rather than half drawn. */
    const val SCHEMA = 1

    /** The channel number band the catalog uses: 1 through the number of packs. */
    const val ID_BASE = 0

    private val json = Json { ignoreUnknownKeys = true }

    fun parse(text: String): CatalogFile = json.decodeFromString(text)

    /** The file, read from the APK's own assets: no network, so this is the same answer on a plane. */
    fun read(context: Context): CatalogFile =
        context.assets.open(ASSET).bufferedReader().use { parse(it.readText()) }

    /**
     * The channel one pack becomes: the guide's own shape, so the channel page, the chips and the
     * now line draw it with the code they already had. `kind` is the server's own word for a pack of
     * this type (`src/channels.js`: a films pack is `movie`, a clips pack `clips`, a spoken pack
     * `radio`), which is why the chips and the station page need no catalog case of their own.
     *
     * `grp` stays null: the server names a starter library's group after the pack, and a guide with
     * twenty-one chips above it would put a chip on every row it already names.
     */
    fun channel(index: Int, pack: CatalogPack): Channel = Channel(
        id = ID_BASE + index + 1,
        name = pack.name,
        number = index + 1,
        kind = kindOf(pack.type),
        key = "starter:${pack.id}",
        grp = null,
    )

    fun kindOf(type: String): String = when (type) {
        "movies" -> "movie"
        "clips" -> "clips"
        "talk_interviews" -> "radio"
        else -> "tv"
    }

    /**
     * Which item of [pack] is on air at [at], and when its slot began.
     *
     * The pack loops: each item airs once, in manifest order, for its own `runtime`, and the run starts
     * again at the end, so `(at - epoch)` measured in whole seconds and walked through the runtimes is
     * the whole rule. It is the same rule as `airingAt` in `tools/catalog.mjs` and the two read one
     * fixture (`test/fixtures/catalog-airing.json`), because a second answer would be a second schedule:
     * the phone and the television have to agree about what 9:40 PM is playing.
     *
     * Whole seconds, floored, so a fractional second cannot name two items at once, and a negative
     * difference wraps the same way - a device whose clock is behind still knows what is on air.
     */
    fun airingAt(pack: CatalogPack, at: Double, epoch: Double): Air? {
        val total = pack.items.sumOf { it.runtime.toLong() }
        if (pack.items.isEmpty() || total <= 0) return null
        val t = Math.floor(at).toLong()
        val e = Math.floor(epoch).toLong()
        val delta = t - e
        val cycles = floorDiv(delta, total)
        var offset = delta - cycles * total // 0 <= offset < total, whichever side of the epoch t is on
        var start = e + cycles * total
        for ((i, item) in pack.items.withIndex()) {
            if (offset < item.runtime.toLong()) return Air(i, item, start.toDouble(), (start + item.runtime).toDouble())
            offset -= item.runtime
            start += item.runtime
        }
        return null
    }

    /** `Math.floorDiv`, which floors for a negative difference where `/` truncates toward zero. */
    private fun floorDiv(a: Long, b: Long): Long = Math.floorDiv(a, b)

    /**
     * One pack's programmes across `[from, to)`, for the guide: the slot already on air at `from` (so the
     * left edge of the window sits inside a cell rather than before one), then each following item.
     *
     * A programme's `item` is 0 on purpose: there is no server row behind it, and the guide reads 0 as
     * "nothing to ask about" (`GuideNav.detailId`), so a tap cannot request a detail nobody has. The ids
     * are the channel and the slot, so two cells of one row are never the same key to Compose.
     */
    fun guide(file: CatalogFile, from: Double, to: Double): Map<Int, List<Programme>> {
        val out = LinkedHashMap<Int, List<Programme>>()
        file.channels.forEachIndexed { index, pack ->
            val id = channel(index, pack).id
            out[id] = slots(pack, id, from, to, file.epoch)
        }
        return out
    }

    private fun slots(pack: CatalogPack, channelId: Int, from: Double, to: Double, epoch: Double): List<Programme> {
        val first = airingAt(pack, from, epoch) ?: return emptyList()
        val list = ArrayList<Programme>()
        var at = first.start
        var n = 0
        while (at < to && n < 10_000) { // 14 hours of 61-second items is 826 slots; the cap is a runaway, never a window
            val slot = airingAt(pack, at, epoch) ?: break
            list += Programme(
                id = channelId * 100_000 + n,
                item = 0,
                start = slot.start,
                end = slot.end,
                movie = pack.type == "movies",
                title = slot.item.title,
                // the row's second line is the show, which is what a viewer needs to tell two serials apart
                subtitle = pack.show ?: pack.name,
            )
            at = slot.end
            n++
        }
        return list
    }

    /** `https://archive.org/download/<id>/<file>`, encoded as `src/archive.js:downloadUrl` encodes it. */
    fun url(item: CatalogItem): String =
        "https://archive.org/download/${encode(item.id)}/${item.file.split('/').joinToString("/") { encode(it) }}"

    /**
     * `encodeURIComponent`: the unreserved set stays, every other UTF-8 byte is a percent escape. Java's
     * `URLEncoder` is a form encoder - it writes a space as `+` and leaves `*` alone - so it is not this.
     */
    fun encode(value: String): String {
        val keep = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"
        val out = StringBuilder()
        for (b in value.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xFF
            if (c < 0x80 && keep.indexOf(c.toChar()) >= 0) out.append(c.toChar())
            else out.append('%').append(HEX[c shr 4]).append(HEX[c and 0x0F])
        }
        return out.toString()
    }

    private const val HEX = "0123456789ABCDEF"
}
