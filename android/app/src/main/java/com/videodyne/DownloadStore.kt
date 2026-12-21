package com.videodyne

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * The films this device keeps, and the one thing that puts them there.
 *
 * A kept film is `GET /vod/:id/file` written to this app's own folder - `getExternalFilesDir("downloads")`,
 * which no permission covers and no other app reads (D3) - with the poster beside it, so the list draws
 * with the server off. The bytes are D2's: whichever rung the verdict named, a download is the file itself,
 * because a remux is a pipe that cannot be kept.
 *
 * Two things make a transfer safe to interrupt. It writes `<item>.part` and renames it when the last byte
 * lands, so a kill leaves a part and never a film that looks playable; and it asks for the rest of that part
 * with a `Range` the next time, which is what [DownloadMath.resumeFrom] and [DownloadMath.restart] decide on.
 * The index (`index.json` beside the films) is written before the first byte is asked for, so a row exists
 * while it arrives, and it is the only state this class has.
 *
 * Called from the main thread and from its own IO coroutines, so the index is read and written under one
 * lock and the three callbacks are the view model's way back onto the screen.
 */
class DownloadStore(context: Context, private val api: () -> Api) {
    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val jobs = ConcurrentHashMap<Int, Job>()
    private val arrived = ConcurrentHashMap<Int, Long>()
    private val lock = Any()

    /** The list changed: a row appeared, a transfer finished, one was refused or removed. */
    var onChange: (() -> Unit)? = null

    /** A transfer moved: the item and the bytes now on disk, so a bar can follow it without re-reading a file. */
    var onProgress: ((Int, Long) -> Unit)? = null

    /** A transfer could not go on, and its row now carries the sentence. */
    var onFail: ((Download, String) -> Unit)? = null

    private val dir: File
        get() = File(app.getExternalFilesDir(null) ?: app.filesDir, "downloads").apply { mkdirs() }

    private val index: File get() = File(dir, "index.json")

    private fun partOf(item: Int) = File(dir, DownloadMath.name(item, ".part"))

    /** The film's own file, or null when its row is not a kept one or the file has gone since. */
    fun fileOf(d: Download): File? = File(dir, d.file).takeIf { d.kept && it.isFile }

    /** The poster saved beside it, or null when one never arrived: the list draws without one. */
    fun posterOf(d: Download): File? = File(dir, d.poster).takeIf { d.poster.isNotEmpty() && it.isFile }

    /** Free space on the volume the films are kept on, which is what Q2 refuses a download against. */
    fun free(): Long = runCatching { dir.usableSpace }.getOrDefault(0L)

    fun busy(item: Int): Boolean = jobs.containsKey(item)

    /**
     * What this device keeps: the index, without a row whose file has gone since it was written, and with
     * an unfinished row reporting the bytes its part has rather than the bytes it was told about.
     */
    fun list(): List<Download> = read().mapNotNull { d ->
        if (d.kept) return@mapNotNull if (fileOf(d) != null) d else null
        val part = partOf(d.item)
        d.copy(bytes = if (part.isFile) part.length() else 0L)
    }

    /**
     * Write a kept film's place back into the index, so it resumes where it was left (#261).
     *
     * Only a row that is already kept moves; a film still arriving keeps the place its transfer started
     * at. Nothing is written, and nothing is announced, when the place is the one the row already holds.
     */
    fun remember(item: Int, seconds: Double) {
        var moved = false
        synchronized(lock) {
            val rows = read()
            val next = DownloadMath.remember(rows, item, seconds)
            if (next != rows) {
                write(next)
                moved = true
            }
        }
        if (moved) onChange?.invoke()
    }

    /**
     * Keep one film. The row is on the list before a byte is asked for, so the tab can draw it arriving,
     * and [from] is where the viewer had got to, which is the place the server's own answer named.
     */
    fun start(d: Download, from: Double = 0.0) {
        if (d.item <= 0 || jobs.containsKey(d.item)) return
        val entry = d.copy(position = from, bytes = partOf(d.item).length(), note = "")
        write(list().filter { it.item != entry.item } + entry)
        onChange?.invoke()
        jobs[entry.item] = scope.launch {
            try {
                fetch(entry)
            } finally {
                jobs.remove(entry.item)
                arrived.remove(entry.item)
                onChange?.invoke()
            }
        }
    }

    /** Forget one film: the transfer stops, and every file this app kept under its id goes with the row. */
    fun remove(item: Int) {
        jobs.remove(item)?.cancel()
        arrived.remove(item)
        for (f in dir.listFiles().orEmpty()) if (f.name.substringBefore('.') == item.toString()) f.delete()
        write(read().filter { it.item != item })
        onChange?.invoke()
    }

    /**
     * Pick up where a killed app stopped: a row with a part and no file and no refusal resumes from the
     * bytes already on the disk. Opening the list is the moment this is asked, so nothing transfers that
     * the viewer did not come back for.
     */
    fun resumeUnfinished() {
        for (d in list()) if (!d.kept && d.note.isEmpty() && partOf(d.item).isFile) start(d, d.position)
    }

    /** Stop every transfer: the parts stay, and the next open of the list resumes them. */
    fun close() {
        scope.cancel()
    }

    /**
     * One transfer, from the byte the part ends at to the last one.
     *
     * The answer's `content-range` and its own code decide whether the part is appended to or thrown away,
     * and its length decides the two numbers the bar reads and whether the file fits at all - asked before
     * a byte is written, so a title too big for the device costs a request and no room (Q2).
     */
    private fun fetch(d: Download) {
        val a = api()
        if (a.base.isEmpty()) return fail(d, "No server is set, so there is nothing to fetch.")
        val part = partOf(d.item)
        var have = if (part.isFile) part.length() else 0L
        val conn = URL(a.vodFileUrl(d.item)).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "GET"
            for ((k, v) in a.headers) conn.setRequestProperty(k, v)
            conn.connectTimeout = 10_000
            conn.readTimeout = 30_000
            DownloadMath.resumeFrom(have, d.total)?.let { conn.setRequestProperty("Range", it) }
            val code = conn.responseCode
            if (code !in 200..299) return fail(d, Api.describe(HttpStatus(code), a.base))
            if (DownloadMath.restart(have, code, conn.getHeaderField("content-range"))) {
                part.delete()
                have = 0L
            }
            val said = conn.contentLengthLong
            val total = when {
                said <= 0 -> d.total
                code == 206 -> have + said
                else -> said
            }
            if (total > 0 && !DownloadMath.fits(total - have, free())) {
                part.delete()
                return fail(d, "It needs ${DownloadMath.sizeText(total)} and only ${DownloadMath.sizeText(free())} is free.")
            }
            write(list().map { if (it.item == d.item) it.copy(total = total, bytes = have) else it })
            onChange?.invoke()
            onProgress?.invoke(d.item, have)
            FileOutputStream(part, have > 0).use { out ->
                conn.inputStream.use { input ->
                    val buf = ByteArray(BUFFER)
                    var since = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        have += n
                        since += n
                        arrived[d.item] = have
                        // a bar that reads the bytes on disk needs one word per megabyte, not per buffer
                        if (since >= NOTIFY) { since = 0; onProgress?.invoke(d.item, have) }
                    }
                }
            }
            onProgress?.invoke(d.item, have)
            val name = DownloadMath.name(d.item, DownloadMath.ext(conn.contentType))
            if (!part.renameTo(File(dir, name))) return fail(d, "It arrived, and the file could not be renamed.")
            write(
                list().map {
                    if (it.item == d.item) it.copy(file = name, bytes = have, total = if (total > 0) total else have, note = "")
                    else it
                },
            )
            onChange?.invoke()
            savePoster(d.item)
        } catch (_: java.io.IOException) {
            // the part is the record of what arrived: the next open of the list asks for the rest of it
            fail(d, "The transfer stopped. Open this list again and it picks up where it left off.")
        } finally {
            conn.disconnect()
        }
    }

    /**
     * The poster beside the film, so the list draws on a device with no server to ask. It is the one part
     * of a kept film that only makes it look right, so a poster that never arrives costs nothing.
     */
    private fun savePoster(item: Int) {
        val a = api()
        if (a.base.isEmpty()) return
        var conn: HttpURLConnection? = null
        try {
            conn = URL(a.artUrl(item)).openConnection() as HttpURLConnection
            for ((k, v) in a.headers) conn.setRequestProperty(k, v)
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            if (conn.responseCode !in 200..299) return
            val name = DownloadMath.name(item, ".img")
            conn.inputStream.use { input -> File(dir, name).outputStream().use { input.copyTo(it) } }
            write(list().map { if (it.item == item) it.copy(poster = name) else it })
            onChange?.invoke()
        } catch (_: Exception) {
            // see above: a film with no poster is still a film
        } finally {
            conn?.disconnect()
        }
    }

    /** The sentence a refusal is, kept on the row: a phone has no toast to lose it in. */
    private fun fail(d: Download, why: String) {
        val rows = list()
        if (rows.none { it.item == d.item }) return   // the viewer removed the row while it was arriving
        val part = partOf(d.item)
        write(rows.map { if (it.item == d.item) it.copy(note = why, bytes = if (part.isFile) part.length() else it.bytes) else it })
        onFail?.invoke(d, why)
        onChange?.invoke()
    }

    private fun read(): List<Download> = synchronized(lock) {
        DownloadMath.decode(if (index.isFile) index.readText() else null)
    }

    private fun write(rows: List<Download>) {
        synchronized(lock) { runCatching { index.writeText(DownloadMath.encode(rows)) } }
    }

    private companion object {
        const val BUFFER = 64 * 1024
        const val NOTIFY = 1_000_000L
    }
}
