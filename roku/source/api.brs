' ---- the one request helper -------------------------------------------------
'
' Every URL this channel asks for is built here and nowhere else. A Roku Video node cannot set a
' request header, and neither can a Poster, so the key travels as ?key= (src/auth.js:21) - a form the
' server already accepts and already copies onto each HLS segment line (src/server.js:772-773).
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
        settings: "/api/settings"
        scan: "/api/scan"
        pair: "/api/pair"
        pairStatus: "/api/pair/status"
        rows: "/api/ondemand/rows"
        catalogue: "/api/ondemand"
        show: "/api/shows/:id"
        place: "/api/ondemand/progress"
        verdict: "/vod/:id/verdict"
        file: "/vod/:id/file"
        stream: "/vod/:id/stream"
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

function apiSetting(name as string) as string
    section = CreateObject("roRegistrySection", "videodyne")
    if section.Exists(name) then return section.Read(name)
    return ""
end function

sub apiSave(name as string, value as string)
    section = CreateObject("roRegistrySection", "videodyne")
    section.Write(name, value)
    section.Flush()
end sub

sub apiForget(name as string)
    section = CreateObject("roRegistrySection", "videodyne")
    if section.Exists(name) then
        section.Delete(name)
        section.Flush()
    end if
end sub

' The address as the viewer typed it, normalized: a trailing slash off, and the published port on when no
' port was typed - `192.168.1.110` is what a viewer types, and the container publishes 8420 (docker.yml),
' so asking port 80 for it answers nothing. The scheme is read whatever its case and written lower, and a
' scheme is optional: a viewer who types `http://192.168.1.110` still takes 8420, because the port they
' left off is the one this server is on. A port the viewer typed is always kept, proxy or not.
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
    if not apiHasPort(base) then base = base + ":8420"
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

' One id per Roku, so leaving a channel on this device is a viewer leaving and not a channel stopping:
' broadcaster.leave() only stops the encoder when the last viewer has gone (src/broadcaster.js:147-150).
function apiViewer() as string
    id = CreateObject("roDeviceInfo").GetChannelClientId()
    if id = invalid or id = "" then return "roku"
    return "roku-" + id
end function

' path -> a URL with the key on it. The key is base64url (src/auth.js:16), so it needs no escaping.
function apiUrl(path as string) as string
    url = apiBase() + path
    key = apiSetting("key")
    if key = "" then return url
    if Instr(1, path, "?") > 0 then return url + "&key=" + key
    return url + "?key=" + key
end function

' One transfer. The certificate and rate calls are optional: a firmware that lacks one of them must still
' make a plain-HTTP request, so they are guarded. A dot-operator error on one of these lines aborted the
' whole save before the request went out, which left the address unsaved and pairing unable to find a
' server - the reason a fresh PIN read as "spent".
function apiTransfer() as object
    xfer = CreateObject("roUrlTransfer")
    if xfer = invalid then return invalid
    try
        xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
        xfer.InitClientCertificates()
        ' An address that no longer answers must not hold the channel while the platform decides: a
        ' transfer that has moved less than a byte a second for ten of them is treated as dead (HTTP 0).
        xfer.SetMinimumTransferRate(1, 10)
    catch e
        ' Swallowed: plain HTTP needs none of these, and a method this firmware lacks must not abort the
        ' caller before it has asked anything.
    end try
    return xfer
end function

' One request. { ok: true, data: <parsed JSON or the raw body> } or { ok: false, error: "HTTP 404" }.
' The failure text is the status, never the URL - a URL here carries the key.
function apiSend(method as string, path as string, body as string) as object
    if apiBase() = "" then return { ok: false, error: "no server set", code: 0 }
    xfer = apiTransfer()
    if xfer = invalid then return { ok: false, error: "no transfer on this device", code: 0 }
    reply = ""
    code = 0
    try
        xfer.SetUrl(apiUrl(path))
        if method = "POST" then
            if body <> "" then xfer.AddHeader("Content-Type", "application/json")
            reply = xfer.PostFromString(body)
        else if method = "PUT" then
            if body <> "" then xfer.AddHeader("Content-Type", "application/json")
            reply = xfer.PutFromString(body)
        else
            reply = xfer.GetToString()
        end if
        code = xfer.GetResponseCode()
    catch e
        return { ok: false, error: "could not reach the server", code: 0 }
    end try
    if code < 200 or code > 299 then
        ' The server's own sentence is what tells a viewer why - "no pairing is open", a wrong PIN, a bad
        ' glyph. "HTTP 401" alone collapses all of them into one guess.
        said = textOf(fieldOf(ParseJson(reply), "error", ""))
        if said = "" then said = "HTTP " + code.ToStr()
        return { ok: false, error: said, code: code }
    end if
    if reply = "" then return { ok: true, data: invalid }
    json = ParseJson(reply)
    if json = invalid then return { ok: true, data: reply }
    return { ok: true, data: json }
end function

function apiGetJson(path as string) as object
    return apiSend("GET", path, "")
end function

function apiPostJson(path as string, body as string) as object
    if body = "" then body = "{}"
    return apiSend("POST", path, body)
end function

function apiPutJson(path as string, body as string) as object
    return apiSend("PUT", path, body)
end function

' One request at an address that is not stored yet, so a typed address can be proven before it is
' kept: /healthz is the one route the server leaves open (src/auth.js:158), so this answers for a
' server whose password is on and whose key this device has not been given yet - the state every
' viewer is in on the screen this is asked from. `data` is the address that answered.
function apiProbe(base as string) as object
    resolved = apiNormalise(base)
    if resolved = "" then return { ok: false, error: "no address typed", code: 0 }
    xfer = apiTransfer()
    if xfer = invalid then return { ok: false, error: "no transfer on this device", code: 0 }
    code = 0
    try
        xfer.SetUrl(resolved + "/healthz")
        xfer.GetToString()
        code = xfer.GetResponseCode()
    catch e
        return { ok: false, error: "could not ask " + resolved, code: 0 }
    end try
    if code >= 200 and code <= 299 then return { ok: true, error: "", code: code, data: resolved }
    if code = 404 then return { ok: false, error: "something else answers there", code: code }
    return { ok: false, error: "HTTP " + code.ToStr(), code: code }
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

' The rung the server chose: `direct` is the file itself, anything else is the pipe, asked to begin at
' `pos` seconds into it (src/vod.js:52-57, :302-318).
function apiVodUrl(itemId as dynamic, mode as string, startAt as dynamic) as string
    at = Int(startAt)
    at = at
    if at < 0 then at = 0
    if mode = "direct" then return apiUrl(apiPath("file", itemId))
    return apiUrl(apiPath("stream", itemId) + "?pos=" + at.ToStr())
end function

' Leave one channel, for this viewer only: /live/:id/stop reads no body (src/server.js:806), so the
' POST carries an empty JSON object - a POST that declares JSON with no body is the one shape Fastify
' refuses. The URL is built here, not passed in, so no caller can post to a URL without the key.
function apiStop(channelId as dynamic) as boolean
    if apiBase() = "" then return false
    return apiPostJson(apiPath("stop", channelId) + "?v=" + apiViewer(), "{}").ok
end function

' The two answers behind the Skip Ads pill (src/skip.js:19-33). `canSkip` is the server's whole
' verdict, so a client must never draw the button from a clock of its own.
function apiAiring(channelId as dynamic) as object
    return apiGetJson(apiPath("airing", channelId))
end function

function apiSkip(channelId as dynamic) as object
    return apiPostJson(apiPath("skip", channelId), "{}")
end function

' A place in one file, and the write that moves it: the same two routes the browser and the TV app
' use, so a film started here resumes in the browser (public/app.js:645-663).
function apiPlaceUrl(viewer as string, itemId as dynamic) as string
    return apiPath("place", 0) + "?viewer=" + viewer + "&item=" + Int(itemId).ToStr()
end function

function apiSavePlace(viewer as string, itemId as dynamic, position as dynamic, duration as dynamic) as object
    body = "{"
    body = body + Chr(34) + "viewer" + Chr(34) + ":" + Chr(34) + viewer + Chr(34)
    body = body + Chr(44) + Chr(34) + "item" + Chr(34) + ":" + Int(itemId).ToStr()
    body = body + Chr(44) + Chr(34) + "position" + Chr(34) + ":" + Int(position).ToStr()
    if duration > 0 then body = body + Chr(44) + Chr(34) + "duration" + Chr(34) + ":" + Int(duration).ToStr()
    body = body + "}"
    return apiPostJson(apiPath("place", 0), body)
end function
