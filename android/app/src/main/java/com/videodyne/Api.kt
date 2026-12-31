package com.videodyne

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/** Where a typed address points: the owner's own network, or the public internet. */
enum class Reach { LAN, PUBLIC }

/**
 * An address read from what a viewer typed: the base to call, how it is reached, why it is refused, and whether
 * the host is a name rather than a literal. A name is answered by whichever network the device is on, so the
 * answer can stop being true when the network changes (`docs/REMOTE.md` section 3); a literal cannot.
 */
data class Address(
    val base: String,
    val reach: Reach,
    val refusal: String?,
    val named: Boolean = false,
    /** Every address this one is tried at, in order; a typed port has exactly one (see [Api.candidates]). */
    val tries: List<String> = listOf(base),
)

/** A non-2xx answer, kept as a type so the connect screen can tell a wrong key from a dead address. */
class HttpStatus(val code: Int) : Exception("HTTP $code")

/**
 * One answer, read and parsed on `Dispatchers.IO`.
 *
 * `Api.request` already suspends in IO, but the parse written beside it - `json.decodeFromString(get(path))` -
 * runs on whatever dispatcher the caller is on, and the caller is the view model's `viewModelScope`, which is
 * Main: a 14-hour guide, a screen of rails or a page of two hundred catalogue rows is then parsed inside a
 * frame. The read and the parse are one block here, so both are off Main and Main never waits twice.
 *
 * `body` is the read, kept as a lambda so a JVM test can hand in its own bytes and a serializer that records
 * the thread it runs on (`ApiParseTest`).
 */
internal suspend fun <T> parseOffMain(
    json: Json,
    deserializer: DeserializationStrategy<T>,
    body: suspend () -> String,
): T = withContext(Dispatchers.IO) { json.decodeFromString(deserializer, body()) }

/**
 * Tiny client for the Videodyne server's JSON API. `key` is the access key when the server has a password set.
 *
 * The key travels as `Authorization: Bearer` on every request - the API, the playlist and the posters - and
 * never in a URL (R2 of #33), because a URL ends up in a log on the way. `?key=` stays supported by the
 * server for a player that cannot send a header (`src/auth.js:21-21`).
 */
class Api(rawBase: String, val key: String = "") {
    private val address = parse(rawBase)
    val base: String = address.base

    /** Non-null when this address cannot carry the key: a cleartext address on the public internet. */
    val refusal: String? = address.refusal

    /**
     * Whether the server is named rather than reached by a literal. A name is resolved by the network the device
     * is on, so it is worth asking again when that changes; a literal is the same address on every network (#303).
     */
    val followsNetwork: Boolean = address.named

    /** What the player and the posters send, so neither has to carry the key in a URL. */
    val headers: Map<String, String> get() = if (key.isEmpty()) emptyMap() else mapOf("Authorization" to "Bearer $key")

    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    private suspend fun request(method: String, path: String, body: String? = null): String =
        withContext(Dispatchers.IO) { fetch(method, path, body) }

    /** The request itself, blocking: `request` runs it on IO, and `read`/`send` run it beside the parse. */
    private fun fetch(method: String, path: String, body: String? = null): String {
        val c = URL(base + path).openConnection() as HttpURLConnection
        return try {
            c.requestMethod = method
            for ((k, v) in headers) c.setRequestProperty(k, v)
            c.connectTimeout = 5000
            c.readTimeout = 20000
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toByteArray()) }
            }
            if ((c.responseCode !in 200..299)) throw HttpStatus(c.responseCode)
            c.inputStream.bufferedReader().use { it.readText() }
        } finally { c.disconnect() }
    }

    private suspend fun get(path: String) = request("GET", path)

    /**
     * One request and its parse, both on `Dispatchers.IO`: see [parseOffMain]. `read` is a GET and `send` is
     * anything with a body - a PUT, a POST, a DELETE - so no call site can decode on the caller's thread.
     */
    private suspend fun <T> read(path: String, deserializer: DeserializationStrategy<T>): T =
        parseOffMain(json, deserializer) { fetch("GET", path) }

    private suspend fun <T> send(method: String, path: String, body: String? = null, deserializer: DeserializationStrategy<T>): T =
        parseOffMain(json, deserializer) { fetch(method, path, body) }

    /** The two answers that are a bare JSON object: settings and the scan's own status. */
    private suspend fun readObject(path: String): JsonObject = read(path, JsonObject.serializer())

    private suspend fun sendObject(method: String, path: String, body: String? = null): JsonObject =
        send(method, path, body, JsonObject.serializer())

    suspend fun channels(): List<Channel> = read("/api/channels", ListSerializer(Channel.serializer()))

    suspend fun epg(from: Long, to: Long): EpgResponse = read("/api/epg?from=$from&to=$to&slim=1", EpgResponse.serializer())

    suspend fun item(id: Int): ItemDetail = read("/api/items/$id", ItemDetail.serializer())

    // ---- server settings (ads, announcements, rescans, pause buffer...) ----
    suspend fun settings(): JsonObject = readObject("/api/settings")

    suspend fun putSettings(patch: Map<String, Any>): JsonObject {
        val body = buildJsonObject {
            for ((k, v) in patch) when (v) {
                is Boolean -> put(k, v)
                is Number -> put(k, v)
                else -> put(k, v.toString())
            }
        }
        return sendObject("PUT", "/api/settings", body.toString())
    }

    suspend fun scanNow() { request("POST", "/api/scan", "{}") }

    suspend fun scanStatus(): JsonObject = readObject("/api/scan")

    /**
     * Redeem an eight-character PIN (`POST /api/pair`) for the access key it stands for. This is the one
     * call the app makes without a key, because the PIN is the credential it is asking for: the server
     * spends it on the first caller and forgets it five minutes later (`src/auth.js`), so a phone joins by
     * eight characters on a screen instead of thirty-two copied out of a browser.
     */
    suspend fun pair(pin: String): String {
        val body = buildJsonObject {
            put("pin", Pairing.normalise(pin))
            // The model the owner reads in Setup > Access. An older server ignores the field,
            // and an older client omits it, so the pairing stays additive.
            val model = Build.MODEL
            if (!model.isNullOrBlank()) put("name", model)
        }.toString()
        val answer = sendObject("POST", "/api/pair", body)
        return answer["key"]?.jsonPrimitive?.contentOrNull.orEmpty()
    }

    fun liveUrl(channelId: Int, viewer: String) = "$base/live/$channelId/index.m3u8?v=$viewer"

    /**
     * The playlist URL that also asks the server to hold this viewer. One request, sent on pause: the server
     * keeps the channel for `pauseBufferMinutes` - its own "how long you can pause live TV" - instead of
     * forgetting a viewer that has stopped asking after 25 seconds. That is what makes a pause survive a
     * sleeping phone, where a timer of ours would not run; the next ordinary request ends the hold.
     */
    fun holdUrl(channelId: Int, viewer: String) = liveUrl(channelId, viewer) + "&hold=1"

    fun artUrl(itemId: Int) = "$base/api/art/$itemId"

    /** Tell the server we stopped watching so it can shut the channel's encoder down. */
    suspend fun leave(channelId: Int, viewer: String) = withContext(Dispatchers.IO) {
        runCatching {
            val c = URL("$base/live/$channelId/stop?v=$viewer").openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            for ((k, v) in headers) c.setRequestProperty(k, v)
            c.connectTimeout = 3000
            c.readTimeout = 3000
            c.responseCode
            c.disconnect()
        }
    }

    /**
     * Ask for the channel's playlist again while a paused picture holds it. The server counts a viewer by the
     * playlist request it answers, and a channel nobody has asked about for 25 seconds is forgotten and its
     * encoder stopped (`src/server.js`, `src/broadcaster.js`) - which takes the rolling window, the very thing a
     * pause is for, with it. Nothing of the answer is read: the playlist is one this player already has.
     */
    suspend fun hold(channelId: Int, viewer: String) = withContext(Dispatchers.IO) {
        runCatching {
            val c = URL(holdUrl(channelId, viewer)).openConnection() as HttpURLConnection
            try {
                c.requestMethod = "GET"
                for ((k, v) in headers) c.setRequestProperty(k, v)
                c.connectTimeout = 3000
                c.readTimeout = 8000
                c.responseCode
            } finally { c.disconnect() }
        }
    }

    // ---- the library: the catalogue, one series, one file and one place ----
    //
    // Every call carries the key as a header and - where the answer is somebody's - the viewer as a query,
    // never both in a URL (`headers`, above; `docs/CLIENTS.md`). The builders are separate from the calls
    // so a JVM test can read the query without a socket - and each returns a *path*, never a URL, because
    // `request` puts `base` in front of it exactly once. A builder that carried the base too composed
    // `http://host:8420http://host:8420/api/...`, and the URL parser read the port as `8420http`.

    /** `GET /api/ondemand`: one page of the catalogue, narrowed by a rail's scope and a search term. */
    suspend fun ondemand(scope: RailScope = RailScope(), offset: Int = 0, limit: Int = DEFAULT_LIMIT, q: String = ""): Catalogue =
        json.decodeFromString(get(ondemandUrl(scope, offset, limit, q)))

    /**
     * The catalogue query the web client asks (`public/ondemand.js`), field for field: `sort` always, then
     * the search term, then whichever narrowing is set, then the page. A genre is escaped the way the web
     * escapes it, because `Science Fiction` read back as `Science+Fiction` is a genre no item carries.
     */
    fun ondemandUrl(scope: RailScope = RailScope(), offset: Int = 0, limit: Int = DEFAULT_LIMIT, q: String = ""): String {
        val parts = mutableListOf("sort=" + (scope.sort?.takeIf { it.isNotEmpty() } ?: "title"))
        q.trim().takeIf { it.isNotEmpty() }?.let { parts += "q=" + enc(it) }
        for ((name, value) in listOf("type" to scope.type, "genre" to scope.genre, "year" to scope.year)) {
            value?.takeIf { it.isNotEmpty() }?.let { parts += "$name=${enc(it)}" }
        }
        scope.decade?.let { parts += "decade=$it" }
        parts += "offset=${offset.coerceAtLeast(0)}"
        parts += "limit=${if (limit > 0) limit else DEFAULT_LIMIT}"
        return "/api/ondemand?" + parts.joinToString("&")
    }

    /** `GET /api/ondemand/rows`: one screen of the library drawn as rails, with the chip counts behind it. */
    suspend fun rows(screen: String = "home", viewer: String = ""): Rows =
        read(rowsUrl(screen, viewer), Rows.serializer())

    /** The screen query: `screen` always (one the server does not know is Home), `viewer` when there is one. */
    fun rowsUrl(screen: String = "home", viewer: String = ""): String {
        val parts = mutableListOf("screen=" + enc(screen.ifEmpty { "home" }))
        viewer.takeIf { it.isNotEmpty() }?.let { parts += "viewer=" + enc(it) }
        return "/api/ondemand/rows?" + parts.joinToString("&")
    }

    /** `GET /api/shows/:id`: one series and its seasons. A show that does not exist is `HttpStatus(404)`. */
    suspend fun series(showId: Int): ShowPage = read("/api/shows/$showId", ShowPage.serializer())

    /**
     * `GET /vod/:id/verdict`: which rung of the ladder a file needs, asked before anything plays. A Signature
     * title, a file outside its own shelf and a file that vanished are all `HttpStatus(404)` - the server
     * refuses them alike, which is what lets a sheet offer nothing instead of a button that fails.
     */
    suspend fun verdict(item: Int): Verdict = read("/vod/$item/verdict", Verdict.serializer())

    /**
     * `GET /vod/:id/tracks`: the file's audio and subtitle tracks, from the same cached probe the verdict
     * was answered from, so the menu costs no second ffprobe (`src/vod.js:tracksFor`).
     */
    suspend fun tracks(item: Int): Tracks = read(VodRules.tracksPath(item), Tracks.serializer())

    /** The file itself, for the player and for a download: no key in it, `headers` carries that. */
    fun vodFileUrl(item: Int) = "$base" + VodRules.filePath(item)

    /** The pipe half of the ladder, asked to begin at `pos` seconds into the file. */
    fun vodStreamUrl(item: Int, pos: Int = 0) = "$base" + VodRules.streamPath(item, pos)

    /**
     * `GET /api/channels/:id/airing`: is an advert break on air on this channel, and may it be cut? One
     * answer covers both, so the pill is drawn from `canSkip` and never from a clock of our own.
     */
    suspend fun airing(channelId: Int): Airing = read(airingUrl(channelId), Airing.serializer())

    /**
     * `POST /api/channels/:id/skip`: end the break on air. A channel is one stream every viewer shares, so
     * this cuts it for all of them; a `409` is the server saying there was nothing to cut (nobody watching,
     * a switch off, no break, or one already ending).
     */
    suspend fun skip(channelId: Int): SkipAnswer =
        send("POST", skipUrl(channelId), "{}", SkipAnswer.serializer())

    /** The two paths above, so a test reads them without a socket. */
    fun airingUrl(channelId: Int) = "/api/channels/$channelId/airing"
    fun skipUrl(channelId: Int) = "/api/channels/$channelId/skip"

    /**
     * `POST /api/channels/:id/next`: cut a music or radio rotation to its next track. A channel is one stream
     * every viewer shares, so this cuts it for all of them; a `409` is the server saying the track is already
     * ending, the channel is not a rotation, or nobody is watching.
     */
    suspend fun next(channelId: Int): SkipAnswer = send("POST", nextUrl(channelId), "{}", SkipAnswer.serializer())

    fun nextUrl(channelId: Int) = "/api/channels/$channelId/next"

    /**
     * `POST /api/channels/:id/track`: the language this channel sounds in from now on. A series keeps it for
     * its next episode and answers `saved: "show"`; a film answers `once` and stores nothing (`src/tracks.js`,
     * the web client's own call in `public/app.js`).
     */
    suspend fun track(channelId: Int, lang: String): TrackAnswer {
        val body = trackJson(lang) ?: throw IllegalArgumentException("track: an audio language")
        return send("POST", trackUrl(channelId), body, TrackAnswer.serializer())
    }

    /** `DELETE /api/channels/:id/track`: forget the language a press wrote, which is the undo of `once`. */
    suspend fun forgetTrack(channelId: Int): TrackAnswer =
        send("DELETE", trackUrl(channelId), null, TrackAnswer.serializer())

    fun trackUrl(channelId: Int) = "/api/channels/$channelId/track"

    /** `GET /api/ondemand/progress`: where this viewer stopped in this file, zeroes when nowhere. */
    suspend fun place(viewer: String, item: Int): Place = read(placeUrl(viewer, item), Place.serializer())

    fun placeUrl(viewer: String, item: Int) = "/api/ondemand/progress?viewer=${enc(viewer)}&item=$item"

    /**
     * `POST /api/ondemand/progress`: report a place in a file. `duration` is optional; with it the server
     * clamps the position to the length and marks the file finished at 95%, the same arithmetic the web
     * client's ten-second report leans on, so a resume lands where it left off on either client.
     */
    suspend fun savePlace(viewer: String, item: Int, position: Double, duration: Double? = null): Place {
        val body = buildJsonObject {
            put("viewer", viewer)
            put("item", item)
            put("position", position)
            if (duration != null) put("duration", duration)
        }
        return send("POST", "/api/ondemand/progress", body.toString(), Place.serializer())
    }

    /** A query value escaped the way `encodeURIComponent` escapes it on the web. */
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    // ---- the watchlist: the household's saved titles, and the two writes the film page makes ----
    //
    // `src/ondemand.js` scopes the list to one viewer and defaults a request that names none to the
    // household. The television reads and writes that list, so a title saved here is one the web page
    // shows and the server already folds into a rail on every library screen - no copy is kept on the box.

    /** `GET /api/ondemand/watchlist`: the saved titles, newest first. */
    suspend fun watchlist(viewer: String = ""): Watchlist = read(watchlistUrl(viewer), Watchlist.serializer())

    fun watchlistUrl(viewer: String = ""): String =
        "/api/ondemand/watchlist" + (viewer.takeIf { it.isNotEmpty() }?.let { "?viewer=" + enc(it) } ?: "")

    /** `POST /api/ondemand/watchlist`: save one film or episode. Idempotent on the server. */
    suspend fun addToWatchlist(item: Int, viewer: String = ""): WatchAnswer {
        val body = buildJsonObject {
            put("item", item)
            viewer.takeIf { it.isNotEmpty() }?.let { put("viewer", it) }
        }
        return send("POST", watchlistUrl(viewer), body.toString(), WatchAnswer.serializer())
    }

    /** `DELETE /api/ondemand/watchlist?item=`: forget one title. Idempotent too, so a second press is no error. */
    suspend fun removeFromWatchlist(item: Int, viewer: String = ""): WatchAnswer =
        send("DELETE", watchlistItemUrl(item, viewer), null, WatchAnswer.serializer())

    fun watchlistItemUrl(item: Int, viewer: String = ""): String =
        "/api/ondemand/watchlist?item=$item" + (viewer.takeIf { it.isNotEmpty() }?.let { "&viewer=" + enc(it) } ?: "")

    companion object {
        /** The page `/api/ondemand` answers unless a caller asks for another (`src/ondemand.js`). */
        private const val DEFAULT_LIMIT = 200

        /**
         * The body `POST /api/channels/:id/track` reads, built here so a test holds it without a socket:
         * `{"track":"spa"}`. A row with no language is null - the server picks by language and refuses a blank
         * one with a 400, so a track that only has a title is heard and never posted
         * (`public/player-tracks.js:trackBody`).
         */
        fun trackJson(lang: String?): String? {
            val want = lang?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            return buildJsonObject { put("track", want) }.toString()
        }

        /**
         * Read the address a viewer typed. The owner's own network (`10.`, `192.168.`, `172.16-31.`, `169.254.`,
         * carrier-grade NAT, `localhost`, a name with no dot, `.local`) may be plain `http://`; anything else is
         * on the public internet, where the key must travel over https and a cleartext address is refused rather
         * than silently leaking it. An explicit scheme always wins.
         */
        fun parse(raw: String): Address {
            var s = raw.trim().trimEnd('/')
            if (s.isEmpty()) return Address("", Reach.LAN, null)
            val typed = when {
                s.startsWith("https://", ignoreCase = true) -> "https"
                s.startsWith("http://", ignoreCase = true) -> "http"
                else -> null
            }
            // anything else with a scheme in it (`ftp://nas`, `rtsp://box/live`, a pasted `file:///…`) is
            // not an address this app can call, and prefixing it with `http://` builds a URL that cannot
            // work: refuse it with a sentence rather than guess
            if (typed == null && s.contains("://")) return Address("", Reach.PUBLIC, NOT_WEB)
            if (typed != null) s = s.substring(typed.length + 3)
            // a pasted user:password@ is not used, but it must not be mistaken for the host
            val authority = s.substringAfterLast('@').substringBefore('/')
            val host = (if (authority.startsWith("[")) authority.substringAfter('[').substringBefore(']') else authority.substringBefore(':')).lowercase()
            val reach = if (isLan(host)) Reach.LAN else Reach.PUBLIC
            val base = when {
                typed != null -> "$typed://$s"
                reach == Reach.LAN -> "http://$s"
                else -> "https://$s"
            }
            return Address(
                base, reach, if (typed == "http" && reach == Reach.PUBLIC) CLEARTEXT else null, isName(host),
                if (!s.hasPort()) ports(s, reach) else listOf(base),
            )
        }

        fun normalise(raw: String): String = parse(raw).base

        /**
         * The addresses to try for what was typed, the right one first.
         *
         * The server listens on two doors, `VIDEODYNE_PORT` (8420) and its TLS listener (8443), and a name
         * with no port typed carries the scheme's default instead - 443 for https, 80 for http - which is a
         * door this server does not hold. So a name typed bare, with the scheme left off, is tried at the TLS
         * door and then the plain one, and the scheme's own default stays last: a server behind a proxy on 443
         * still answers, at the price of two refused connections first, and a typed port is tried alone because
         * the owner has already said which door it is.
         */
        fun candidates(raw: String): List<String> = parse(raw).tries

        /** A port on the authority: `host:8420`, `[::1]:8443`, a user named before it, a path after it. */
        private fun String.hasPort(): Boolean {
            val authority = substringAfterLast('@').substringBefore('/')
            // an IPv6 literal carries colons of its own, so only what follows the closing bracket can be a port
            val hostAndPort = if (authority.startsWith("[")) authority.substringAfter(']') else authority
            return hostAndPort.substringAfter(':', "").isNotEmpty()
        }

        /**
         * The two doors this server holds, TLS first, then the scheme's own default.
         *
         * The port goes on the authority, before any path: `host/videodyne` becomes `host:8443/videodyne`, never
         * `host/videodyne:8443`, which is a path and a default port.
         */
        private fun ports(s: String, reach: Reach): List<String> {
            val slash = s.indexOf('/')
            val authority = if (slash < 0) s else s.substring(0, slash)
            val path = if (slash < 0) "" else s.substring(slash)
            val http = "http://$authority:8420$path"
            val https = "https://$authority:8443$path"
            // a typed scheme never reaches here, so TLS first is the rule for every name: `:443` is tried last,
            // because a server behind a proxy on that door still answers there.
            return if (reach == Reach.LAN) listOf(http, https) else listOf(https, http, "https://$s")
        }

        /**
         * A host that is not an IP literal: it has to be looked up, so its answer belongs to the network the lookup
         * happened on. Nothing typed is not a name, and a dotted IPv4 or a host carrying a colon is a literal that
         * no network change can move (#303).
         */
        private fun isName(host: String): Boolean {
            if (host.isEmpty() || host.contains(':')) return false
            val octets = host.split('.')
            return !(octets.size == 4 && octets.all { it.toIntOrNull()?.let { n -> n in 0..255 } == true })
        }

        /** One sentence per way connecting fails, so the server screen can say which one it is. */
        fun describe(t: Throwable, base: String = ""): String {
            val target = base.ifEmpty { "the server" }
            val name = runCatching { URL(base).host }.getOrNull()?.takeIf { it.isNotBlank() } ?: target
            val chain = generateSequence(t) { it.cause }.take(8).toList()
            val status = chain.filterIsInstance<HttpStatus>().firstOrNull()
            return when {
                status?.code == 401 -> WRONG_KEY
                chain.any { it is SSLException } ->
                    "The certificate at $target isn't one this device trusts — it may be for another name, self-signed, or expired. Use the address it is issued for, or the address it has on your own network."
                chain.any { it is SerializationException } ->
                    "$target answered, but not with Videodyne's API — a router's login page or another service, not a Videodyne server. Check the address and port."
                chain.any { it is UnknownHostException } ->
                    "The name $name couldn't be looked up on this network — it never became an address, so there is no route or port to check. Check the spelling, or use an address this network can resolve, such as the server's IPv4 address."
                status != null -> "$target answered with HTTP ${status.code}. Check the address and port."
                else -> "$target didn't answer — no route to it, or nothing is listening there. Check the address and port, and that this device is on the same network or on the VPN." +
                    (t.message?.let { " ($it)" } ?: "")
            }
        }

        private fun isLan(host: String): Boolean {
            if (host.contains(':')) return isLanV6(host)                        // an IPv6 literal: it has no dot to be recognised by
            if (host.isEmpty()) return true                                    // nothing typed yet: nothing to refuse
            if (host == "localhost" || !host.contains('.')) return true         // `nas`, `studio`: resolved on the owner's network
            if (host.endsWith(".local") || host.endsWith(".lan") || host.endsWith(".home.arpa")) return true
            val o = host.split('.').map { it.toIntOrNull() ?: return false }    // a dotted name is the public internet, not a literal
            if (o.size != 4 || o.any { it !in 0..255 }) return false
            return when {
                o[0] == 0 || o[0] == 10 || o[0] == 127 -> true
                o[0] == 192 && o[1] == 168 -> true
                o[0] == 172 && o[1] in 16..31 -> true
                o[0] == 169 && o[1] == 254 -> true                             // link-local
                o[0] == 100 && o[1] in 64..127 -> true                         // carrier-grade NAT - a VPN address, not the internet
                else -> false
            }
        }

        private fun isLanV6(host: String): Boolean = when {
            host == "::1" || host == "::" -> true
            host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb") -> true  // link-local
            host.startsWith("fd") || host.startsWith("fc") -> true                                                         // unique-local
            else -> false
        }

        private const val WRONG_KEY =
            "This server is password protected. Enter its access key (Videodyne Setup > Access)."

        private const val NOT_WEB =
            "That looks like a different kind of address (for example ftp:// or rtsp://). Enter the server's http or https address — the one Setup > Access shows — and leave the scheme off if you are not sure."

        private const val CLEARTEXT =
            "That address is on the public internet, so Videodyne won't stream to it unencrypted — the access key would be readable on the way. Use https:// and the address your proxy or tunnel gives you, or the address it has on your own network."
    }
}

/**
 * The watchlist's two answers, as rules with no screen in them.
 *
 * The list is the server's (`GET /api/ondemand/watchlist`), so whether a film is on it is read from the
 * answer the page already asked for rather than from a flag the button set. The button says the act it
 * performs, which is the one thing a viewer needs before pressing it.
 */
object WatchRules {
    /**
     * The one list the household shares (`src/ondemand.js:HOUSE_VIEWER`).
     *
     * The screens' rails fold this list by default, so a client that filed its saves under its own viewer
     * id drew a shelf nothing would ever read: the button said saved, and Home showed no title. Both apps
     * name this viewer explicitly, which is the same list the route defaults to and the same one the web
     * page reads and writes.
     */
    const val HOUSEHOLD = "house"

    /** Is this title on the list the server just answered? */
    fun saved(list: Watchlist, item: Int): Boolean = list.items.any { it.id == item }

    /** What the film page's button says. */
    fun label(saved: Boolean): String = if (saved) "Remove from Watchlist" else "Add to Watchlist"
}

/**
 * The next-track pill on a music or radio rotation, as rules with no screen in them.
 *
 * The server decides whether a rotation may be cut (`src/skip.js:airingNow` folds a track on air, a music or
 * radio channel and at least two seconds left into `canNext`), so the pill is drawn from that answer and never
 * from a clock of the client's. A press re-reads the same conditions on the server, and its `409` is a refusal
 * with a sentence rather than a schedule rewritten for nothing - a refusal that this says out loud instead of
 * reporting a cut of nothing.
 */
object NextSong {
    /** Whether the pill is drawn: the server's own answer, and no pill at all before one arrives. */
    fun offered(airing: Airing?): Boolean = airing?.canNext == true

    /** What a press reports: the seconds the cut saved, or why the server cut nothing. */
    fun said(answer: SkipAnswer?): String = when {
        answer == null -> "Couldn't take the next track"
        !answer.ok -> "The track is already ending"
        answer.seconds >= 1 -> "Next song: cut ${answer.seconds.toInt()}s"
        else -> "Next song"
    }
}
