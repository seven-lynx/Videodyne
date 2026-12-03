' ---- the one request helper -------------------------------------------------
'
' Every URL this channel asks for is built here and nowhere else. A Roku Video node cannot set a
' request header, so the key travels as ?key= (src/auth.js:21), a form the server already accepts and
' already copies onto each HLS segment line (src/server.js:772-773).
'
' The key is concatenated in apiUrl() and never printed, logged or shown: the same rule hideKeys
' enforces for src/broadcaster.js. Nothing in this file calls print().
'
' Roku does not share functions with a component's scope - source/*.brs is compiled for the main
' thread only - so each component includes this file as a second <script>. One helper, three includes.

' The server paths this channel uses, in one place so the Roku column of docs/CLIENTS.md can be held
' to them: test/roku-client.test.js scans this file and fails on a path the server does not register.
function apiPaths() as object
    return {
        status: "/api/status"
        channels: "/api/channels"
        live: "/live/:id/index.m3u8"
        stop: "/live/:id/stop"
    }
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

' The address as the viewer typed it, normalised: a trailing slash off, and http:// on when no scheme
' was typed - that is the viewer's own network, which is where the server is.
function apiBase() as string
    base = apiSetting("server").Trim()
    if base = "" then return ""
    while Right(base, 1) = "/"
        base = Left(base, Len(base) - 1)
    end while
    if Left(base, 7) <> "http://" and Left(base, 8) <> "https://" then base = "http://" + base
    return base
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

function apiLiveUrl(channelId as integer) as string
    return apiUrl(apiPaths().live.Replace(":id", channelId.ToStr()) + "?v=" + apiViewer())
end function

function apiStopUrl(channelId as integer) as string
    return apiUrl(apiPaths().stop.Replace(":id", channelId.ToStr()) + "?v=" + apiViewer())
end function

function apiTransfer() as object
    xfer = CreateObject("roUrlTransfer")
    xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    xfer.InitClientCertificates()
    return xfer
end function

' GET a JSON route: { ok: true, data: <array or object> } or { ok: false, error: "<why>" }.
' The failure text is the status, never the URL - a URL here carries the key.
function apiGetJson(path as string) as object
    if apiBase() = "" then return { ok: false, error: "no server set" }
    xfer = apiTransfer()
    xfer.SetUrl(apiUrl(path))
    body = xfer.GetToString()
    code = xfer.GetResponseCode()
    if code <> 200 then return { ok: false, error: "HTTP " + code.ToStr() }
    json = ParseJson(body)
    if json = invalid then return { ok: false, error: "not JSON" }
    return { ok: true, data: json }
end function

' Leave one channel, for this viewer only: /live/:id/stop reads no body (src/server.js:785), so the
' POST carries an empty JSON object - a POST that declares JSON with no body is the one shape Fastify
' refuses. The URL is built here, not passed in, so no caller can post to a URL without the key.
function apiStop(channelId as integer) as boolean
    if apiBase() = "" then return false
    xfer = apiTransfer()
    xfer.SetUrl(apiStopUrl(channelId))
    xfer.AddHeader("Content-Type", "application/json")
    return xfer.PostFromString("{}")
end function
