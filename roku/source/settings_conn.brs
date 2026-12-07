' The connection half of the settings screen: the three dialogs, the PIN, and the reconnect that proves
' an address works by asking the server for its guide.

' A KeyboardDialog's text is read after it closes rather than from which button fired, because Back
' closes one without selecting anything (R1's own note).
sub settingsAsk(title as string, initial as string, what as string)
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = title
    dlg.text = initial
    dlg.buttons = ["Save", "Cancel"]
    dlg.observeField("buttonSelected", "onSettingsDialog")
    dlg.observeField("wasClosed", "onSettingsDialog")
    m.dialogWhat = what
    m.dialog = dlg
    m.top.dialog = dlg
end sub

sub onSettingsDialog()
    dlg = m.dialog
    m.dialog = invalid
    if dlg = invalid then return
    what = m.dialogWhat
    m.dialogWhat = ""
    value = dlg.text.Trim()
    if what = "address" then
        if value = "" then
            m.settingsNote = "No address typed, so nothing changed."
            render()
            return
        end if
        apiSave("server", value)
        settingsReconnect()
        return
    end if
    if what = "key" then
        if value = "" then
            apiForget("key")
        else
            apiSave("key", value)
        end if
        settingsReconnect()
        return
    end if
    if what = "pair" then
        settingsPair(value)
        return
    end if
end sub

' Eight characters off the server's own screen, spent once (src/auth.js:216-241). The key it answers with
' is the thing that gets stored, so a viewer never copies thirty-two characters out of a browser.
sub settingsPair(pin as string)
    typed = UCase(pin).Replace("-", "").Replace(" ", "")
    if Len(typed) <> 8 then
        m.settingsNote = "A PIN is eight characters; that is " + Len(typed).ToStr() + "."
        render()
        return
    end if
    body = "{" + Chr(34) + "pin" + Chr(34) + ":" + Chr(34) + typed + Chr(34) + "}"
    answer = apiPostJson(apiPath("pair", 0), body)
    if not answer.ok then
        m.settingsNote = "That PIN was not accepted (" + answer.error + "). It may be spent already, or past its five minutes."
        render()
        return
    end if
    key = textOf(fieldOf(answer.data, "key", ""))
    if key = "" then
        m.settingsNote = "The server answered the PIN without a key."
        render()
        return
    end if
    apiSave("key", key)
    playerToast("Paired")
    settingsReconnect()
end sub

' A new address or key: re-read the guide as the proof that it works, the way AppVm.connect() does.
sub settingsReconnect()
    if apiBase() = "" then
        m.settingsNote = "Enter your Videodyne server address."
        render()
        return
    end if
    status = apiGetJson(apiPath("status", 0))
    if not status.ok then
        m.settingsNote = "No answer from " + apiBase() + " (" + status.error + ")."
        render()
        return
    end if
    m.settingsNote = "Connected to " + apiBase()
    playerToast("Connected to " + apiBase())
    guideLoad()
    settingsClose()
end sub

' The settings screen owns Back, Up and Down and OK. Left and Right move the same way, so a viewer never
' has to remember which one this screen uses.
function settingsKey(key as string, press as boolean) as boolean
    if not press then return true
    if key = "up" or key = "left" then
        settingsMove(-1)
        return true
    end if
    if key = "down" or key = "right" then
        settingsMove(1)
        return true
    end if
    if key = "OK" then
        settingsActivate(settingsRow())
        return true
    end if
    if key = "back" then
        settingsClose()
        return true
    end if
    return true
end function
