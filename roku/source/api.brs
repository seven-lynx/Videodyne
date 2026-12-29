' ---- the one request helper -------------------------------------------------
'
' Every URL this channel asks for is built here and nowhere else. A Roku Video node cannot set a
' request header, and neither can a Poster, so the key travels as ?key= (src/auth.js:22) - a form the
' server already accepts and already copies onto each HLS segment line (src/server.js:778-779).
'
' The key is concatenated in apiUrl() and never printed, logged or shown: the same rule hideKeys
' enforces for src/broadcaster.js. Nothing in this file calls print().
'
' Roku does not share functions with a component's scope - source/*.brs is compiled for the main
' thread only - so each component includes this file as a second <script>.

' Every server path the channel uses, in one place so the Roku column of docs/CLIENTS.md can be held to
' them: test/roku-client.test.js scans this file and fails on a path the server does not register.
function apiPaths() as object
    return {
        status: "/api/status"
        channels: "/api/channels"
        epg: "/api/epg"
        art: "/api/art/:id"
        item: "/api/items/:id"
        airing: "/api/channels/:id/airing"
        skip: "/api/channels/:id/skip"
        next: "/api/channels/:id/next"
        settings: "/api/settings"
        scan: "/api/scan"
        pair: "/api/pair"
        pairStatus: "/api/pair/status"
        rows: "/api/ondemand/rows"
        catalogue: "/api/ondemand"
        watchlist: "/api/ondemand/watchlist"
        show: "/api/shows/:id"
        place: "/api/ondemand/progress"
        verdict: "/vod/:id/verdict"
        tracks: "/vod/:id/tracks"
        hls: "/vod/:id/hls/master.m3u8"
        file: "/vod/:id/file"
        live: "/live/:id/index.m3u8"
        stop: "/live/:id/stop"
    }
end function

' A named path with its :id filled in. id 0 is a path with no id in it.
function apiPath(name as string, id as dynamic) as string
    paths = apiPaths()
    p = paths[name]
    if p = invalid then return ""
    if id > 0 then return p.Replace(":id", Int(id).ToStr())
    return p
end function

' A value the registry holds, and the two names a build may already know when it holds neither. A stored
' value wins even when it is empty, and the preset is read only for a name the registry has never held -
' the rule Prefs.server follows on the Android side (android/app/src/main/java/com/videodyne/Defaults.kt),
' so a tester handed a build types nothing, and a viewer who forgets a server does not get it back.
function apiSetting(name as string) as string
    section = CreateObject("roRegistrySection", "videodyne")
    if section.Exists(name) then return section.Read(name)
    if name = "server" then return presetServer()
    if name = "key" then return presetKey()
    return ""
end function

' Whether this start should ask for a server: only a start with no address that has never asked. The
' boot writes `firstRunSeen` once per install, so a viewer who skips the address is not asked again; the
' guide's own row and the Settings chip are the way back into the screen when one is wanted (keys.brs).
function firstRunAsk() as boolean
    if apiBase() <> "" then return false
    if apiSetting("firstRunSeen") <> "" then return false
    return true
end function

sub apiSave(name as string, value as string)
    section = CreateObject("roRegistrySection", "videodyne")
    section.Write(name, value)
    section.Flush()
end sub

' The name written empty rather than deleted: an absent name is what the build's preset answers
' (preset.brs), so deleting it would bring a forgotten server back on the next launch and make the row
' that says it is forgotten a lie.
sub apiForget(name as string)
    section = CreateObject("roRegistrySection", "videodyne")
    if section.Exists(name) then section.Write(name, "")
    section.Flush()
end sub

' The address as the viewer typed it, normalized: a trailing slash off, and the port the typed scheme
' speaks on when no port was typed - `192.168.1.110` is what a viewer types, and the container publishes
' 8420 (docker.yml), so asking port 80 for it answers nothing. A typed `https://` takes the TLS door 8443
' instead (src/config.js:151), because that is the listener an https address reaches and 8420 answers
' plain HTTP. The scheme is read whatever its case and written lower, and a scheme is optional: a viewer
' who types `http://192.168.1.110` still takes 8420, because the port they left off is the one this server
' is on. A port the viewer typed is always kept, proxy or not.
function apiNormalise(raw as string) as string
    base = raw.Trim()
    if base = "" then return ""
    while Right(base, 1) = "/"
        base = Left(base, Len(base) - 1)
    end while
    low = LCase(base)
    if Left(low, 8) = "https://" then
        base = "https://" + Mid(base, 9)
    else if Left(low, 7) = "http://" then
        base = "http://" + Mid(base, 8)
    else
        base = "http://" + base
    end if
    if not apiHasPort(base) then
        if apiIsHttps(base) then
            base = base + ":8443"
        else
            base = base + ":8420"
        end if
    end if
    return base
end function

' Whether an address already names a port. The scheme is stepped over first, because the colon in
' `http://` is not one.
function apiHasPort(base as string) as boolean
    rest = base
    at = Instr(1, rest, "://")
    if at > 0 then rest = Mid(rest, at + 3)
    colon = Instr(1, rest, ":")
    if colon = 0 then return false
    slash = Instr(1, rest, "/")
    if slash > 0 and slash < colon then return false
    return true
end function

function apiBase() as string
    return apiNormalise(apiSetting("server"))
end function

' The address without its scheme, port or path - the form a console line may carry. A device log is a file a
' tester photographs and sends on, so the line that says a server was saved names the host and nothing
' else: the port is the build's own business, and the key is never in apiBase() to begin with. Answers empty
' for an address that does not parse, so a line never ends in a bare "saved ".
function apiHost(base as string) as string
    rest = base.Trim()
    at = Instr(1, rest, "://")
    if at > 0 then rest = Mid(rest, at + 3)
    slash = Instr(1, rest, "/")
    if slash > 0 then rest = Left(rest, slash - 1)
    colon = Instr(1, rest, ":")
    if colon > 0 then rest = Left(rest, colon - 1)
    return rest
end function

' One id per Roku, so leaving a channel on this device is a viewer leaving and not a channel stopping:
' broadcaster.leave() only stops the encoder when the last viewer has gone (src/broadcaster.js:147-150).
function apiViewer() as string
    id = CreateObject("roDeviceInfo").GetChannelClientId()
    if id = invalid or id = "" then return "roku"
    return "roku-" + id
end function

' path -> a URL with the key on it. The key is base64url (src/auth.js:17), so it needs no escaping.
function apiUrl(path as string) as string
    url = apiBase() + path
    key = apiSetting("key")
    if key = "" then return url
    if Instr(1, path, "?") > 0 then return url + "&key=" + key
    return url + "?key=" + key
end function

' One transfer at the ten-second floor every route reads.
function apiTransfer(url as string) as object
    return apiTransferWaits(url, 10)
end function

' One transfer, and the two optional calls made on it. A plain-HTTP request has no certificate to
' configure, so that pair runs only for an https address: calling it on a transfer with nothing to trust
' is setup that has no business running, far less aborting a save. The rate call is guarded on every
' address - a firmware that lacks it must still make the request - and it is what gives up an address
' that no longer answers in ten seconds instead of after the platform's own timeout. The floor is the
' caller's, in seconds, because one request outlives ten: the live probe, which the server holds for up
' to 25 000 ms while a cold channel spins up (src/server.js:842), so a ten-second floor would call a
' channel that is still starting one that never answered.
function apiTransferWaits(url as string, seconds as integer) as object
    xfer = CreateObject("roUrlTransfer")
    if xfer = invalid then return invalid
    if apiIsHttps(url) then
        try
            xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
            xfer.InitClientCertificates()
        catch e
            ' Swallowed: a certificate set this firmware cannot find is not a reason to ask nothing.
        end try
    end if
    try
        xfer.SetMinimumTransferRate(1, seconds)
    catch e
        ' Swallowed: a method this firmware lacks must not abort the caller before it has asked anything.
    end try
    return xfer
end function

' Whether an address speaks TLS. The published listener is plain HTTP on 8420, and the TLS one is an
' opt-in (src/config.js), so a certificate is configured for the addresses that have one and no other.
function apiIsHttps(url as string) as boolean
    return Left(LCase(url), 8) = "https://"
end function

' One request, answered off the transfer's own event, at the ten-second floor.
function apiReply(method as string, url as string, body as string) as object
    return apiReplyWaits(method, url, body, 10)
end function

' The request itself, and the only form that can report a status:
' the transfer has GetToString and PostFromString, and Roku documents GetToString as discarding the
' response code, so the synchronous calls cannot tell a 200 from a 401. There is no GetResponseCode on
' the transfer either - that call threw, and that throw is the "could not ask" the address screen showed
' after a request the server had already answered. The async form delivers an roUrlEvent on a message
' port, and the event carries the code, the body and, for a transfer that never arrived, the reason.
' There is no Put* on the component: a PUT is a request method and a post of its body. Answers
' { ok: true, code, text } for any status the server sent and { ok: false, error, code: 0 } when none
' did. No message is built from the URL, which carries the key. The floor is the caller's: ten for every
' route, forty for the live probe, which the server holds while a channel spins up.
function apiReplyWaits(method as string, url as string, body as string, seconds as integer) as object
    xfer = apiTransferWaits(url, seconds)
    if xfer = invalid then return { ok: false, error: "no transfer on this device", code: 0 }
    port = CreateObject("roMessagePort")
    if port = invalid then return { ok: false, error: "no message port on this device", code: 0 }
    started = false
    try
        xfer.SetMessagePort(port)
        ' A refusal carries the server's own sentence in its body, and the body of a non-2xx reply is
        ' thrown away unless it is kept: without this, "no pairing is open" arrives as an empty string.
        xfer.RetainBodyOnError(true)
        xfer.SetUrl(url)
        if method = "GET" then
            started = xfer.AsyncGetToString()
        else
            xfer.SetRequest(method)
            if body <> "" then xfer.AddHeader("Content-Type", "application/json")
            started = xfer.AsyncPostFromString(body)
        end if
    catch e
        return { ok: false, error: "could not ask: " + errorText(e), code: 0 }
    end try
    if started <> true then return { ok: false, error: "could not ask", code: 0 }
    ' A minute, and it is a backstop rather than the deadline: the rate floor set on the transfer is what
    ' gives up a stopped one in ten seconds, by ending the transfer and delivering its event. Waiting less
    ' than this would cut a transfer that is still moving on a slow link, and a large answer arriving
    ' slowly is not the same fault as an address that never answers.
    event = wait(60000, port)
    if type(event) <> "roUrlEvent" then return { ok: false, error: "nothing answered in a minute", code: 0 }
    code = event.GetResponseCode()
    if code = 0 then
        said = textOf(event.GetFailureReason())
        if said = "" then said = "no route to the server"
        return { ok: false, error: said, code: 0 }
    end if
    reply = ""
    got = event.GetString()
    if type(got) = "String" or type(got) = "roString" then reply = got
    return { ok: true, code: code, text: reply }
end function

' One request. { ok: true, data: <parsed JSON or the raw body> } or { ok: false, error: "HTTP 404" }.
' The failure text is the status, never the URL - a URL here carries the key.
function apiSend(method as string, path as string, body as string) as object
    if apiBase() = "" then return { ok: false, error: "no server set", code: 0 }
    got = apiReply(method, apiUrl(path), body)
    if not got.ok then return got
    if got.code < 200 or got.code > 299 then
        ' The server's own sentence is what tells a viewer why - "no pairing is open", a wrong PIN, a bad
        ' glyph. "HTTP 401" alone collapses all of them into one guess.
        said = textOf(fieldOf(ParseJson(got.text), "error", ""))
        if said = "" then said = "HTTP " + got.code.ToStr()
        return { ok: false, error: said, code: got.code }
    end if
    if got.text = "" then return { ok: true, data: invalid }
    json = ParseJson(got.text)
    if json = invalid then return { ok: true, data: got.text }
    return { ok: true, data: json }
end function

function apiGetJson(path as string) as object
    return apiSend("GET", path, "")
end function

' One request whose body nothing parses, for a caller that wants only the status: the live hold a pause
' sends answers an HLS playlist, and reading it as JSON is the runtime error the 2026-12-29 proof caught at
' apiSend's ParseJson line on every pause of a live channel. A refusal is the status alone here - there is
' nobody to read the server's sentence, and a 503 from the live route is plain text rather than JSON.
function apiSendRaw(method as string, path as string, body as string) as object
    if apiBase() = "" then return { ok: false, error: "no server set", code: 0 }
    got = apiReply(method, apiUrl(path), body)
    if not got.ok then return got
    if got.code < 200 or got.code > 299 then return { ok: false, error: "HTTP " + got.code.ToStr(), code: got.code }
    return { ok: true, code: got.code, text: got.text }
end function

function apiPostJson(path as string, body as string) as object
    if body = "" then body = "{}"
    return apiSend("POST", path, body)
end function

function apiPutJson(path as string, body as string) as object
    return apiSend("PUT", path, body)
end function

' One request at an address that is not stored yet, so a typed address can be proven before it is
' kept: /healthz is the one route the server leaves open (src/auth.js:176), so this answers for a
' server whose password is on and whose key this device has not been given yet - the state every
' viewer is in on the screen this is asked from. `data` is the address that answered.
function apiProbe(base as string) as object
    resolved = apiNormalise(base)
    if resolved = "" then return { ok: false, error: "no address typed", code: 0 }
    got = apiReply("GET", resolved + "/healthz", "")
    if not got.ok then return { ok: false, error: got.error, code: 0 }
    if got.code >= 200 and got.code <= 299 then return { ok: true, error: "", code: got.code, data: resolved }
    if got.code = 404 then return { ok: false, error: "something else answers there", code: got.code }
    return { ok: false, error: "HTTP " + got.code.ToStr(), code: got.code }
end function

' /api/epg for a window, in seconds, slim, which is the payload the phone and TV apps ask for
' (android/app/src/main/java/com/videodyne/Api.kt:67).
function apiEpgUrl(fromSec as dynamic, toSec as dynamic) as string
    return apiPath("epg", 0) + "?from=" + Int(fromSec).ToStr() + "&to=" + Int(toSec).ToStr() + "&slim=1"
end function

function apiArtUrl(itemId as dynamic) as string
    return apiUrl(apiPath("art", itemId))
end function

function apiLiveUrl(channelId as dynamic) as string
    return apiUrl(apiPath("live", channelId) + "?v=" + apiViewer())
end function

' The file itself. Every rung of the ladder plays through here, because the other route cannot be played by
' a Roku: /vod/:id/file answers content-length and accept-ranges, and the player opens it at an offset and
' seeks with a Range request, while /vod/:id/stream is a forward-only fragmented-MP4 pipe with neither a
' length nor a Range - the node spins on that response and never reaches a frame. `remux` and `transcode`
' are the server's answer about the container a *browser* can open, not about what a Roku can decode: the
' box has more decoders than the browser, so the file is handed over and the node decides (src/vod.js:52-57).
function apiVodFileUrl(itemId as dynamic) as string
    return apiUrl(apiPath("file", itemId))
end function

' The file through the HLS door, at a place, with the audio track and the subtitle a viewer picked: the
' one shape in which a Roku can change either, because it draws no WebVTT sidecar and a progressive file
' gives it no track menu. `audio` is -1 for the file's own default; `subs` is "off" for none, an embedded
' stream's index, or "sidecar:<n>" - the two shapes /vod/:id/tracks lists (src/vod.js: startHls).
function apiVodHlsUrl(itemId as dynamic, at as dynamic, audio as dynamic, subs as string) as string
    q = "?pos=" + Int(at).ToStr()
    if Int(audio) >= 0 then q = q + "&audio=" + Int(audio).ToStr()
    if subs <> "" then q = q + "&subs=" + subs
    return apiUrl(apiPath("hls", itemId) + q)
end function

' Leave one channel, for this viewer only: /live/:id/stop reads no body (src/server.js:812), so the POST
' carries an empty JSON object. The URL is built by api.brs, so no caller can post to a URL without the key.

' A place in one file, and the write that moves it: the same two routes the browser and the TV app
' use, so a film started here resumes in the browser (public/app.js:650-668).
function apiPlaceUrl(viewer as string, itemId as dynamic) as string
    return apiPath("place", 0) + "?viewer=" + viewer + "&item=" + Int(itemId).ToStr()
end function
