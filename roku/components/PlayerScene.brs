' One channel on a Video node. The URL is apiLiveUrl(), which carries ?key= and this device's ?v=, so
' this scene never assembles a URL and never holds a key of its own.

sub init()
    m.video = m.top.findNode("video")
    m.name = m.top.findNode("name")
    m.left = false
    m.video.observeField("state", "onState")
    m.top.observeField("channelId", "onChannel")
    m.top.focusable = true
    onChannel()
end sub

sub onChannel()
    id = m.top.channelId
    if id <= 0 then return
    m.name.text = m.top.channelName
    content = CreateObject("roSGNode", "ContentNode")
    content.streamFormat = "hls"
    content.url = apiLiveUrl(id)
    m.video.content = content
    m.video.control = "play"
    m.top.setFocus(true)
end sub

sub onState()
    if m.video.state = "finished" or m.video.state = "error" then leave()
end sub

' Back is the remote's own key; the Video node does not consume it, so the scene takes it.
function onKeyEvent(key as string, press as boolean) as boolean
    if press and key = "back" then
        leave()
        return true
    end if
    return false
end function

' Leaving posts /live/:id/stop for this device's viewer id, so the channel keeps running for every
' other viewer and only stops when this was the last one (src/broadcaster.js:147-150). m.left makes it
' once, whether the state event or the Back press got here first.
sub leave()
    if m.left then return
    m.left = true
    m.video.control = "stop"
    m.video.content = invalid
    apiStop(m.top.channelId)
    m.top.closed = true
end sub
