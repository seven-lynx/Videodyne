' What a settings row does when it is pressed. Separate from the rows so the drawing file stays a
' drawing file.

sub settingsActivate(row as dynamic)
    if row = invalid then return
    kind = row.kind
    if kind = "heading" then return
    if kind = "close" then
        settingsClose()
        return
    end if
    if kind = "theme" then
        following = themeAfter(m.themeId)
        m.themeId = following.id
        m.theme = following
        apiSave("theme", following.id)
        render()
        return
    end if
    if kind = "preview" then
        ' The device's own switch, in the registry rather than the server's settings: one Roku's box is not
        ' another's, and the row has to work with no channel playing.
        m.previewOn = not m.previewOn
        if m.previewOn then
            apiSave("previewGuide", "on")
        else
            apiSave("previewGuide", "off")
        end if
        render()
        return
    end if
    if kind = "scan" then
        netPost("scan", apiPath("scan", 0), "{}", "scan", invalid)
        return
    end if
    if kind = "address" then
        settingsAsk("Videodyne server", apiSetting("server"), "address")
        return
    end if
    ' The way out of an address that does not work. Deleting and reinstalling the channel does not clear
    ' the registry it is kept in, so without this row a typo is a channel that cannot be started or
    ' corrected - and the row is on the one screen a start that fails still leaves reachable.
    if kind = "forget" then
        apiForget("server")
        apiForget("key")
        apiForget("lastChannel")
        guideReset()
        m.settingsNote = "This device has no server now. Press OK on Server address to set one."
        render()
        return
    end if
    if kind = "key" then
        settingsAsk("Access key", "", "key")
        return
    end if
    if kind = "pair" then
        settingsAsk("PIN from the server's screen", "", "pair")
        return
    end if
    if kind = "bool" then
        settingsPut(row.key, settingsBool(row.key) <> true)
        return
    end if
    if kind = "pause" then
        settingsPut(row.key, settingsCycle(row.key, [0, 5, 10, 20]))
        return
    end if
    if kind = "height" then
        settingsPut(row.key, settingsCycle(row.key, [720, 576, 480]))
        return
    end if
    if kind = "subs" then
        current = settingsText(row.key)
        options = ["off", "foreign", "always"]
        following = "off"
        for i = 0 to options.Count() - 1
            if options[i] = current then following = options[(i + 1) mod options.Count()]
        end for
        settingsPut(row.key, following)
        return
    end if
    ' Setup's two Channel assignment switches, stepped through the values the server accepts: a title that
    ' fits several channels, and the same film found twice.
    if kind = "overlap" then
        settingsPut(row.key, settingsCycleText(row.key, ["multi", "single"]))
        return
    end if
    if kind = "copies" then
        settingsPut(row.key, settingsCycleText(row.key, ["keep", "oneCopy", "preferLocal"]))
        return
    end if
end sub

' The next value of a list, from the one the server holds now.
function settingsCycle(key as string, options as object) as dynamic
    current = settingsInt(key)
    for i = 0 to options.Count() - 1
        if options[i] = current then return options[(i + 1) mod options.Count()]
    end for
    return options[0]
end function

' The same step through a list of strings, which is what the two Channel assignment rows are: their values
' are the server's own enum names, never a label the screen invented.
function settingsCycleText(key as string, options as object) as string
    current = settingsText(key)
    for i = 0 to options.Count() - 1
        if options[i] = current then return options[(i + 1) mod options.Count()]
    end for
    return options[0]
end function

' The one PUT shape: a partial patch of a single key, which is what src/server.js:676 merges.
sub settingsPut(key as string, value as dynamic)
    body = "{"
    body = body + Chr(34) + key + Chr(34) + ":"
    if type(value) = "Boolean" then
        if value then
            body = body + "true"
        else
            body = body + "false"
        end if
    else if type(value) = "Integer" or type(value) = "LongInteger" then
        body = body + Int(value).ToStr()
    else
        body = body + Chr(34) + textOf(value) + Chr(34)
    end if
    body = body + "}"
    ' The key travels with the request so the answer can tell which row was written: two of them change
    ' what the server plans, and a guide drawn from the old plan is a schedule nothing agrees with.
    netPut("settings", apiPath("settings", 0), body, "settingsSave", { key: key })
end sub

sub onNetScan(answers as object, ctx as object)
    answer = netAnswer(answers, "scan")
    if answer.ok then
        playerToast("Scanning the library...")
    else
        playerToast("Could not start a scan (" + answer.error + ").")
    end if
end sub

sub onNetSettingsSave(answers as object, ctx as object)
    answer = netAnswer(answers, "settings")
    whichKey = textOf(fieldOf(ctx, "key", ""))
    if answer.ok then
        m.serverSettings = answer.data
        m.settingsNote = "Saved. Changes to adverts and announcements re-plan the upcoming schedule."
        playerToast("Saved")
    else
        m.settingsNote = "Could not save (" + answer.error + ")."
        settingsLoad()
    end if
    if answer.ok then
        if whichKey = "channelOverlap" or whichKey = "duplicateItems" then
            ' Both of these decide which channel a title lands on, so the guide is read again rather than
            ' left showing the plan the server has just replaced.
            guideLoad()
        end if
    end if
    render()
end sub
