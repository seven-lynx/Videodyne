' The connection half of the settings screen: the three dialogs, the PIN, and the reconnect that proves
' an address works by asking the server for its guide.
'
' Two rules hold this file together. A Dialog does not dismiss itself when one of its buttons is
' selected - the app closes it - and one left up holds the focus, so every key of the remote goes to a
' keyboard that has already been answered and the channel looks frozen with it still on the screen. So
' the dialog is closed before anything below it is read or asked for. And the address is proven before
' it is kept, because that one value is what the next start boots from: an address that does not answer
' is refused here, in front of the viewer who typed it, rather than stored and discovered at the next
' start with no screen left to correct it on.

' A KeyboardDialog's text is read while the dialog is still open, because the field is the keyboard's
' own and the close is what clears it; Back closes one without selecting a button (R1's own note), which
' is why a close with no selection is a Cancel.
sub settingsAsk(title as string, initial as string, what as string)
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = title
    dlg.text = initial
    dlg.buttons = ["Save", "Cancel"]
    dlg.observeField("buttonSelected", "onSettingsButton")
    dlg.observeField("wasClosed", "onSettingsClosed")
    m.dialogWhat = what
    m.dialog = dlg
    m.top.dialog = dlg
end sub

' A button was chosen: Save is 0 and reads what was typed, Cancel is 1 and keeps nothing. The dialog is
' closed before the row's work starts, so a slow or a dead address costs a sentence on the screen and
' never the remote.
sub onSettingsButton()
    dlg = m.dialog
    if dlg = invalid then return
    what = m.dialogWhat
    picked = dlg.buttonSelected
    typed = ""
    textFailed = false
    if picked = 0 then
        try
            typed = dlg.text.Trim()
        catch e
            textFailed = true
        end try
    end if
    settingsDialogClose()
    if what = "" then return
    if picked <> 0 then
        m.settingsNote = ""
        render()
        return
    end if
    if textFailed then
        m.settingsNote = "The keyboard gave no text back. Press OK on that row again."
        render()
        return
    end if
    settingsDialogRun(what, typed)
end sub

' Back closes the keyboard without selecting a button: that is a Cancel, not a Save.
sub onSettingsClosed()
    what = m.dialogWhat
    settingsDialogClose()
    if what = "" then return
    m.settingsNote = ""
    render()
end sub

' One close, whichever path got here first: the button path clears m.dialog before closing, so the
' wasClosed its own close raises lands here with nothing left to do.
sub settingsDialogClose()
    dlg = m.dialog
    m.dialog = invalid
    m.dialogWhat = ""
    if dlg = invalid then return
    dlg.close = true
    m.top.dialog = invalid
end sub

' Whatever one row does, it may not leave the screen as it found it: a throw in here would abandon the
' handler with the note unwritten, which is the same dead screen the dialog was.
sub settingsDialogRun(what as string, typed as string)
    try
        if what = "address" then
            settingsSaveAddress(typed)
        else if what = "key" then
            if typed = "" then apiForget("key") else apiSave("key", typed)
            settingsReconnect()
        else if what = "pair" then
            settingsPair(typed)
        end if
    catch e
        detail = textOf(fieldOf(e, "message", "the screen stopped")).Trim()
        where = errorWhere(e)
        if where <> "" then
            m.settingsNote = "That did not work at " + where + ": " + detail
        else
            m.settingsNote = "That did not work: " + detail
        end if
        settingsReport(what, e)
        render()
    end try
end sub

' The address, proven before it is kept. A viewer who types an address with no port gets the published
' one (8420, api.brs), and what is stored is the resolved form, so the row and the next start agree.
sub settingsSaveAddress(typed as string)
    resolved = apiNormalise(typed)
    if resolved = "" then
        m.settingsNote = "No address typed, so nothing changed."
        render()
        return
    end if
    m.settingsNote = "Checking " + resolved + "..."
    render()
    netFetch([{ name: "address", probe: resolved }], "address", { resolved: resolved })
end sub

' The open health route answered where the task could reach it; only now is the address kept, and the guide
' is re-read from it as the proof that it works.
sub onNetAddress(answers as object, ctx as object)
    answer = netAnswer(answers, "address")
    resolved = textOf(fieldOf(ctx, "resolved", ""))
    if not answer.ok then
        m.settingsNote = "No answer from " + resolved + " (" + answer.error + "). Nothing saved. Check the server's IP - 8420 can be left off."
        render()
        return
    end if
    apiSave("server", resolved)
    ' The line the next device log proves the save with: the host alone, never the URL and never the key.
    print "[videodyne] server saved " + apiHost(resolved)
    settingsReconnect()
end sub

' The dev console's copy of a dialog that threw, whole: the row and every entry of what BrightScript
' threw, which is where the stack is. A request path and the access key are built in api.brs and never
' travel through here, so this prints nothing a viewer could not read on the screen.
sub settingsReport(what as string, e as dynamic)
    print "VIDEODYNE settings failed in " + what + ": " + textOf(fieldOf(e, "message", ""))
    if type(e) <> "roAssociativeArray" then return
    for each part in e
        print "  " + part + ": " + textOf(e[part])
    end for
end sub

' Eight characters off the server's own screen, spent once (src/auth.js:238-241). The key it answers with
' is the thing that gets stored, so a viewer never copies thirty-two characters out of a browser. The
' server's own sentence is carried back on a refusal, and the alphabet is checked here first so a typo is
' named without a round trip.
sub settingsPair(pin as string)
    if apiBase() = "" then
        m.settingsNote = "Enter the server address first, then come back to the PIN. On the server open Setup > Access > Pair a device."
        render()
        return
    end if
    typed = UCase(pin).Replace("-", "").Replace(" ", "")
    if Len(typed) <> 8 then
        m.settingsNote = "A PIN is eight characters; that is " + Len(typed).ToStr() + "."
        render()
        return
    end if
    bad = ""
    for i = 1 to Len(typed)
        g = Mid(typed, i, 1)
        if Instr(1, "23456789ABCDEFGHJKMNPQRSTVWXYZ", g) = 0 and bad = "" then bad = g
    end for
    if bad <> "" then
        m.settingsNote = "A PIN cannot contain " + bad + ". It is 2-9 and the letters other than I, O, L and U."
        render()
        return
    end if
    ' Ask whether a pairing is open before redeeming, so "nothing is armed" is never reported as a spent
    ' PIN - the two share a 401, and only this open route can tell them apart (src/auth.js:267).
    netGet("pairStatus", apiPath("pairStatus", 0), "pairStatus", { pin: typed })
end sub

sub onNetPairStatus(answers as object, ctx as object)
    status = netAnswer(answers, "pairStatus")
    if not status.ok then
        m.settingsNote = "No answer from " + apiBase() + " (" + status.error + "). Check the address."
        render()
        return
    end if
    if fieldOf(status.data, "open", false) <> true then
        print "[videodyne] pair status " + textOf(status.code) + " open=no"
        m.settingsNote = "No pairing is open. On the server open Setup > Access > Pair a device, then type the eight characters it shows."
        render()
        return
    end if
    print "[videodyne] pair status " + textOf(status.code) + " open=yes"
    typed = textOf(fieldOf(ctx, "pin", ""))
    model = CreateObject("roDeviceInfo").GetModel()
    if model = invalid then model = ""
    body = "{" + Chr(34) + "pin" + Chr(34) + ":" + Chr(34) + typed + Chr(34) + "," + Chr(34) + "name" + Chr(34) + ":" + Chr(34) + model.Replace(Chr(34), "") + Chr(34) + "}"
    netPost("pair", apiPath("pair", 0), body, "pair", { pin: typed })
end sub

sub onNetPair(answers as object, ctx as object)
    answer = netAnswer(answers, "pair")
    if not answer.ok then
        m.settingsNote = "That PIN was not accepted: " + answer.error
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

' A new address or key: re-read the guide as the proof that it works, the way AppVm.connect() does. The
' sentence goes up before the request does, because the request is the slow half - an address that no
' longer answers is a ten-second wait (apiTransfer) and a screen that never moved reads as broken.
sub settingsReconnect()
    if apiBase() = "" then
        m.settingsNote = "Enter your Videodyne server address."
        render()
        return
    end if
    m.settingsNote = "Reading the guide from " + apiBase() + "..."
    render()
    netGet("status", apiPath("status", 0), "reconnect", invalid)
end sub

sub onNetReconnect(answers as object, ctx as object)
    status = netAnswer(answers, "status")
    if not status.ok then
        if status.code = 401 then
            m.settingsNote = "Address set to " + apiBase() + ". It wants the access key - type it below, or pair this device."
        else
            m.settingsNote = "No answer from " + apiBase() + " (" + status.error + "). Check the server's IP - 8420 can be left off."
        end if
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
