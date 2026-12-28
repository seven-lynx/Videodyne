' Settings: the nine themes, the one behaviour switch a client owns, the server's own switches, the
' rescan, the connection and the two ways to join. Screens.kt:452-581, ported.
'
' The server rows are the same PUT /api/settings the web UI and the TV app make, one key at a time, so a
' Roku can turn the adverts off without a browser. The address and the access key are asked for once and
' kept in the registry; the PIN is the eight characters the server shows, spent once (src/auth.js:227-241).

sub settingsInit()
    m.setIdx = 0
    m.serverSettings = invalid
    m.settingsNote = ""
    m.dialog = invalid
end sub

sub settingsOpen()
    ' A sentence about a tune that failed is not about this screen either: the row under the cursor here
    ' changes the address, the key and the theme, and a failure it cannot explain sits across them.
    statusClear()
    m.mode = "settings"
    m.guideVisible = true
    m.setIdx = settingsOpenRow()
    host = apiHost(apiBase())
    if host = "" then
        print "[videodyne] settings opened: no server yet"
    else
        print "[videodyne] settings opened: server " + host
    end if
    settingsLoad()
    render()
end sub

' The row the screen opens on: the address, which settingsRows() keeps first under its own heading. Not
' Theme, which is where a channel with no server landed in build 31 - its first OK changed the theme, and the
' address and the PIN were both below the eleven rows the screen draws.
function settingsOpenRow() as integer
    return 1
end function

sub settingsClose()
    m.mode = "guide"
    m.guideVisible = true
    ' The first-run wording belongs to the one screen the boot opened; a screen the viewer opens later
    ' is Settings, whether or not an address is set.
    m.firstRun = false
    ' This screen is where a missing address is fixed, so the sentence it was opened with is stale the moment
    ' it closes. With an address the guide's own read says what the server answered; without one, the row the
    ' viewer is left on still has to say how to get one.
    if apiBase() = "" then
        m.statusText = guideNoServerText()
    else
        m.statusText = ""
    end if
    guideSelectRow(m.selRow)
    render()
end sub

sub settingsLoad()
    if apiBase() = "" then
        m.serverSettings = invalid
        m.settingsNote = "No server yet. Set the address first, then pair this device."
        return
    end if
    netGet("settings", apiPath("settings", 0), "settings", invalid)
end sub

sub onNetSettings(answers as object, ctx as object)
    answer = netAnswer(answers, "settings")
    if answer.ok then
        m.serverSettings = answer.data
        m.settingsNote = ""
    else
        m.serverSettings = invalid
        m.settingsNote = "Could not load the server's settings (" + answer.error + ")."
    end if
    render()
end sub

' The rows, in the order they are drawn and walked. A row's `kind` decides what OK does to it.
function settingsRows() as object
    t = m.theme
    out = [
        ' Connection first: this is the screen a channel with no server opens on, and these four rows are the
        ' only ones it can use. They sat below eighteen server switches until build 33 - off the eleven rows
        ' the screen draws, so a fresh install showed a list of switches and no address and no PIN.
        { kind: "heading", label: "Connection", value: "" }
        { kind: "address", label: "Server address", value: apiNormalise(apiSetting("server")) }
        { kind: "pair", label: "Pair this device with the PIN on the server's screen", value: "" }
        { kind: "key", label: "Access key", value: settingsKeyState() }
        { kind: "forget", label: "Forget this server and its key", value: "" }
        { kind: "heading", label: "This device", value: "" }
        { kind: "theme", label: "Theme", value: t.label }
        { kind: "preview", label: "Guide preview", value: onOff(m.previewOn) }
        { kind: "heading", label: "Server  (these change Videodyne itself, for every screen)", value: "" }
        { kind: "bool", key: "adsEnabled", label: "Ad breaks", value: onOff(settingsBool("adsEnabled")) }
        { kind: "bool", key: "promosEnabled", label: "Coming up next announcements", value: onOff(settingsBool("promosEnabled")) }
        { kind: "bool", key: "autoScan", label: "Automatic rescans", value: onOff(settingsBool("autoScan")) }
        { kind: "pause", key: "pauseBufferMinutes", label: "Pause / rewind buffer", value: settingsInt("pauseBufferMinutes").ToStr() + " min" }
        { kind: "bool", key: "channelBug", label: "Channel logo", value: onOff(settingsBool("channelBug")) }
        { kind: "bool", key: "identsEnabled", label: "Station idents", value: onOff(settingsBool("identsEnabled")) }
        { kind: "bool", key: "signOffEnabled", label: "Closedown overnight", value: onOff(settingsBool("signOffEnabled")) }
        { kind: "bool", key: "autoDaypart", label: "Schedule by time of day", value: onOff(settingsBool("autoDaypart")) }
        { kind: "bool", key: "eraAds", label: "Match ads to the era", value: onOff(settingsBool("eraAds")) }
        ' The two Channel assignment switches Setup keeps: what the plan does with a title that fits
        ' several channels, and with the same film found in two libraries. The value is the server's
        ' own enum (src/db.js:374), because that is what the row writes back.
        { kind: "overlap", key: "channelOverlap", label: "Fits several channels: multi (all) / single (the rarest tag)", value: settingsText("channelOverlap") }
        { kind: "copies", key: "duplicateItems", label: "In two libraries: keep / oneCopy / preferLocal", value: settingsText("duplicateItems") }
        { kind: "height", key: "streamHeight", label: "Stream size", value: settingsInt("streamHeight").ToStr() + "p" }
        { kind: "subs", key: "subtitleMode", label: "Subtitles, next program", value: settingsText("subtitleMode") }
        { kind: "scan", label: "Scan the library now", value: "" }
        { kind: "close", label: "Close", value: "" }
    ]
    return out
end function

function onOff(b as dynamic) as string
    if b = true then return "ON"
    if b = false then return "OFF"
    return "-"
end function

function settingsBool(key as string) as dynamic
    if m.serverSettings = invalid then return invalid
    v = fieldOf(m.serverSettings, key, invalid)
    if v = invalid then return invalid
    return v
end function

function settingsInt(key as string) as dynamic
    if m.serverSettings = invalid then return 0
    return Int(fieldOf(m.serverSettings, key, 0))
end function

function settingsText(key as string) as string
    if m.serverSettings = invalid then return ""
    return textOf(fieldOf(m.serverSettings, key, ""))
end function

function settingsKeyState() as string
    if apiSetting("key") = "" then return "none"
    return "set"
end function

' The row the cursor is on, and the one row that is a heading rather than a control.
function settingsRow() as dynamic
    rows = settingsRows()
    if m.setIdx < 0 or m.setIdx >= rows.Count() then return invalid
    return rows[m.setIdx]
end function

' Move the cursor, skipping the two headings: a viewer pressing Down wants the next switch.
sub settingsMove(delta as dynamic)
    rows = settingsRows()
    if rows.Count() = 0 then return
    idx = m.setIdx
    for i = 0 to rows.Count()
        idx = idx + Int(delta)
        if idx < 0 then idx = 0
        if idx > rows.Count() - 1 then idx = rows.Count() - 1
        if rows[idx].kind <> "heading" then exit for
    end for
    ' Up from the first control has nowhere to go but the heading above it, and a heading is text: the cursor
    ' parks on the first control instead, so a press of Up never leaves it on a row OK does nothing to.
    if rows[idx].kind = "heading" then idx = settingsOpenRow()
    m.setIdx = idx
    render()
end sub
