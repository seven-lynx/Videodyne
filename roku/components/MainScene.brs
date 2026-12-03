' The main screen: find the server, list its channels, hand one to the player.
'
' No URL is built in this file. Every request goes through source/api.brs, which is the one place the
' key is concatenated - so nothing here can log one.

sub init()
    m.status = m.top.findNode("status")
    m.channels = m.top.findNode("channels")
    m.server = m.top.findNode("server")
    m.dialog = invalid
    m.channels.observeField("itemSelected", "onChannelSelected")
    m.server.observeField("buttonSelected", "onServerButton")
    connect()
end sub

' /api/status is the "is a server there" answer a client asks before it offers anything
' (src/server.js:615); /api/channels is the list every client reads (src/server.js:371).
sub connect()
    m.channels.content = invalid
    if apiBase() = "" then
        m.status.text = "No server yet. Choose Server address, then the access key."
        return
    end if
    status = apiGetJson(apiPaths().status)
    if not status.ok then
        m.status.text = "No answer from " + apiBase() + " (" + status.error + ")."
        return
    end if
    list = apiGetJson(apiPaths().channels)
    if not list.ok then
        m.status.text = "The server answered, but its channels did not (" + list.error + ")."
        return
    end if
    content = CreateObject("roSGNode", "ContentNode")
    for each row in list.data
        item = content.CreateChild("ContentNode")
        item.addField("channelId", "integer", false)
        item.channelId = row.id
        item.title = row.name
    end for
    if content.GetChildCount() = 0 then
        m.status.text = "The server has no channels yet."
        return
    end if
    m.status.text = content.GetChildCount().ToStr() + " channels on " + apiBase()
    m.channels.content = content
    m.channels.setFocus(true)
end sub

' The player is a Scene node under this one, not a second screen: a Roku channel has one roSGScreen.
sub onChannelSelected()
    node = m.channels.content.GetChild(m.channels.itemSelected)
    if node = invalid then return
    player = CreateObject("roSGNode", "PlayerScene")
    player.id = "player"
    player.channelId = node.channelId
    player.channelName = node.title
    player.observeField("closed", "onPlayerClosed")
    m.top.appendChild(player)
    player.setFocus(true)
    m.status.text = "Playing " + node.title
end sub

sub onPlayerClosed()
    player = m.top.findNode("player")
    if player <> invalid then m.top.removeChild(player)
    connect()
end sub

' The address and the key are the two things a Roku cannot discover, so each is asked for once and
' kept in the registry. Both dialogs are read after they close rather than from which button fired,
' because Back closes one without selecting anything: the text as it stands is the answer either way.
sub onServerButton()
    askServer()
end sub

sub askServer()
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = "Videodyne server"
    dlg.text = apiSetting("server")
    dlg.buttons = ["Save", "Cancel"]
    dlg.observeField("buttonSelected", "onServerEntered")
    dlg.observeField("wasClosed", "onServerEntered")
    m.dialog = dlg
    m.top.dialog = dlg
end sub

sub onServerEntered()
    dlg = m.dialog
    m.dialog = invalid
    if dlg = invalid then return
    value = dlg.text.Trim()
    if value = "" then
        m.status.text = "No address typed, so nothing changed."
        return
    end if
    apiSave("server", value)
    askKey()
end sub

sub askKey()
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = "Access key"
    dlg.text = ""
    dlg.buttons = ["Save", "Cancel"]
    dlg.observeField("buttonSelected", "onKeyEntered")
    dlg.observeField("wasClosed", "onKeyEntered")
    m.dialog = dlg
    m.top.dialog = dlg
end sub

sub onKeyEntered()
    dlg = m.dialog
    m.dialog = invalid
    if dlg = invalid then return
    value = dlg.text.Trim()
    if value <> "" then apiSave("key", value)
    connect()
end sub
