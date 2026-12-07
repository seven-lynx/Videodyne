' The picture: a live channel, a film from the library, and the transport between them.
'
' A Roku Video node cannot send a request header, so every URL here is apiLiveUrl()/apiVodFileUrl(), which
' carry ?key= (api.brs). The node is never given focus: this scene takes the keys and drives `control`
' and `seek` itself, which is what lets the same arrows surf channels, scrub, and open the guide.

sub playerInit()
    m.playingId = 0
    m.playingName = ""
    m.playingVod = invalid
    m.paused = false
    m.pausedAt = 0
    m.behindSec = 0
    m.baseline = invalid
    m.canSkip = false
    m.retries = 0
    m.buffering = false
    m.bufferTicks = 0
    m.playingTicks = 0
    m.lastChannelId = 0
    m.osdUntil = 0
    m.lastReport = 0
    ' Two picture nodes and one stream. `video` is the whole screen and `preview` is the size of the guide's
    ' hole (MainScene.xml); neither is ever resized, because a Video node's surface is allocated when its
    ' content is set and growing one that is already playing is the fragile path - the reason a channel here
    ' played its audio under a view that never opened. Roku also mixes two playing nodes' audio and its
    ' `mute` field is honoured on some boxes and ignored on others, so a channel is handed from one node to
    ' the other, never played twice. m.pictureNode names the one holding it, and "" is nothing playing.
    m.video = m.top.findNode("video")
    m.preview = m.top.findNode("preview")
    m.pictureNode = ""
    if m.video <> invalid then m.video.observeField("state", "onVideoState")
    if m.preview <> invalid then m.preview.observeField("state", "onVideoState")
end sub

' Tune one channel. `fullscreen` false leaves the guide up with the picture in the header hole, which is
' the TV app's fullscreen-on-select being off. Which node draws it is playerRegroup()'s decision; this says
' only what is on.
sub playerTune(channelId as dynamic, fullscreen as boolean)
    id = Int(channelId)
    if id <= 0 then return
    m.guideVisible = not fullscreen
    m.mode = "guide"
    if m.playingVod <> invalid then vodStop()
    if m.playingId = id and m.pictureNode = playerTarget() then
        ' already on the node this presentation wants: nothing to re-open, and the stream keeps running
        m.osdUntil = localSeconds() + 5
        render()
        return
    end if
    if m.playingId > 0 and m.playingId <> id then
        m.lastChannelId = m.playingId
        apiStop(m.playingId)
    end if
    m.playingId = id
    m.playingName = ""
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = id then m.playingName = m.channels[i].name
    end for
    m.playingVod = invalid
    m.paused = false
    m.pausedAt = 0
    m.behindSec = 0
    m.baseline = invalid
    m.canSkip = false
    m.retries = 0
    m.buffering = true
    m.statusText = ""
    m.osdUntil = localSeconds() + 5
    apiSave("lastChannel", id.ToStr())
    ' Both nodes let the last picture go, and render() starts this channel on the one this presentation
    ' needs - so "one picture at a time" is the shape of the code, not a rule each caller remembers.
    playerClear("video")
    playerClear("preview")
    render()
end sub

' Which node should be holding the picture, from what the screen is showing. A guide over it shows the
' channel in its hole; a screen that covers the picture whole - settings, the library - leaves whichever
' node has it alone, so opening Settings does not re-open the stream.
function playerTarget() as string
    if m.mode = "guide" and m.guideVisible then return "preview"
    if m.mode = "settings" or m.mode = "library" then
        if m.pictureNode <> "" then return m.pictureNode
    end if
    return "video"
end function

' The node holding the picture now, or invalid when nothing is playing.
function playerNode() as object
    if m.pictureNode = "preview" then return m.preview
    if m.pictureNode = "video" then return m.video
    return invalid
end function

function playerNodeNamed(which as string) as object
    if which = "preview" then return m.preview
    return m.video
end function

' The one reconciliation between what is on and where the screen wants it, called from render() before the
' layers are drawn - so a tune, a guide opening and a guide closing all arrive here and nothing else has to
' remember to move the picture.
sub playerRegroup()
    if m.playingVod <> invalid then return
    target = playerTarget()
    if m.pictureNode = target then return
    playerClear("video")
    playerClear("preview")
    if m.playingId <= 0 then return
    content = CreateObject("roSGNode", "ContentNode")
    content.url = apiLiveUrl(m.playingId)
    content.streamFormat = "hls"
    playerStart(target, content)
end sub

' Hand `content` to one node and start it there: the only place either Video node is given a source, so
' the two of them can never both be playing.
sub playerStart(which as string, content as object)
    node = playerNodeNamed(which)
    if node = invalid then return
    if which = "preview" then playerPlace()
    node.content = content
    node.visible = true
    node.control = "play"
    m.pictureNode = which
    m.playingTicks = 0
end sub

sub playerClear(which as string)
    node = playerNodeNamed(which)
    if node = invalid then return
    if node.content <> invalid then
        node.control = "stop"
        node.content = invalid
    end if
    node.visible = false
    if m.pictureNode = which then
        m.pictureNode = ""
        m.playingTicks = 0
    end if
end sub

' The previous channel. A filter that hides it is widened rather than obeyed: the viewer asked for a
' channel, not for the chip.
sub playerLast()
    target = m.lastChannelId
    if target <= 0 then return
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = target then
            m.selRow = i
            guideSelectRow(i)
            playerTune(target, not m.guideVisible)
            return
        end if
    end for
    guideSetFilter("all")
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].id = target then
            m.selRow = i
            guideSelectRow(i)
            playerTune(target, true)
            return
        end if
    end for
end sub

' Back over the picture: this viewer leaves, the encoder is freed when nobody else is watching, and the
' guide comes back on the row the viewer left.
sub playerStop()
    if m.playingVod <> invalid then
        vodStop()
        m.mode = "guide"
        m.guideVisible = true
        render()
        return
    end if
    if m.playingId > 0 then apiStop(m.playingId)
    m.playingId = 0
    m.canSkip = false
    m.buffering = false
    m.paused = false
    m.behindSec = 0
    m.mode = "guide"
    m.guideVisible = true
    guideSelectRow(m.selRow)
    ' Nothing is on, so render() -> playerRegroup() lets both nodes go: the picture is not left playing
    ' behind the guide with no way back to it.
    render()
end sub

' Where the guide's picture goes. The preview node is the size of the hole (MainScene.xml) and is never
' sized or grown here: one translation, written before it is handed anything and only when the theme has
' moved the hole to the other side of the header.
sub playerPlace()
    if m.preview = invalid then return
    r = guidePreviewRect(m.theme)
    tr = m.preview.translation
    if tr[0] = r[0] and tr[1] = r[1] then return
    m.preview.translation = [r[0], r[1]]
end sub

' Six seconds into a tune, one line that says what the node actually opened. A picture that never arrives
' has two very different causes - a video track the node never got, or one it is playing where nothing can
' see it - and only the node can tell them apart: `streamInfo` is invalid until it is playing, and
' `streamSegment` says which kind of data the segment held (0 mux, 1 audio, 2 video). No URL, no key.
sub playerDescribe()
    node = playerNode()
    if node = invalid then return
    line = "[videodyne] picture node=" + m.pictureNode
    line = line + " state=" + textOf(node.state)
    line = line + " at=" + numText(node.position) + " of=" + numText(node.duration)
    tr = node.translation
    line = line + " rect=" + numText(tr[0]) + "," + numText(tr[1]) + " " + numText(node.width) + "x" + numText(node.height)
    info = node.streamInfo
    if info = invalid then
        line = line + " stream=-"
    else
        line = line + " stream=" + numText(fieldOf(info, "width", 0)) + "x" + numText(fieldOf(info, "height", 0))
    end if
    seg = node.streamSegment
    if seg <> invalid then
        line = line + " seg=" + numText(fieldOf(seg, "segType", -1))
        line = line + " " + numText(fieldOf(seg, "width", 0)) + "x" + numText(fieldOf(seg, "height", 0))
    end if
    print line
end sub

' A live channel's state: "playing" clears the notice, "error" retries on the one timer because a server
' spinning a channel up is not a dead one, and "finished" means the edge went away. Both nodes are
' observed, and the state read is the carrying node's, so the one that was just let go cannot speak for the
' one that is on.
sub onVideoState()
    node = playerNode()
    if node = invalid then return
    state = node.state
    ' One line per change, because a picture that never arrives says nothing on the box: the dev console
    ' replays this, so "buffering" and nothing else names what the spinner was doing. No URL, no key.
    print "[videodyne] " + m.pictureNode + " "; state
    if state = "playing" then
        m.buffering = false
        m.retries = 0
        m.statusText = ""
        if m.baseline = invalid and m.playingVod = invalid then m.baseline = playerEdge()
        render()
        return
    end if
    if state = "buffering" then
        if m.playingId > 0 or m.playingVod <> invalid then m.buffering = true
        return
    end if
    if state = "error" then
        if m.playingVod <> invalid then
            ' The container is the whole answer here: a Matroska this box cannot demux and an MP4 whose
            ' bytes are not what its name says look the same from the couch, and the sentence is what the
            ' viewer carries back to the server's owner.
            container = m.playingVod.container
            vodStop()
            m.mode = "library"
            m.guideVisible = true
            m.statusText = "That file would not play on this Roku (" + container + ")."
            render()
            return
        end if
        if m.playingId = 0 then return
        m.retries = m.retries + 1
        if m.retries > 8 then
            m.buffering = false
            m.statusText = "Reconnecting to " + m.playingName + "..."
            render()
            return
        end if
        m.retryTimer.control = "start"
        return
    end if
    if state = "finished" then
        if m.playingVod <> invalid then
            ' The film reached its end: the place is written by vodStop, the source goes, and the library
            ' comes back rather than a last frame nobody can leave with anything but Back.
            vodStop()
            m.mode = "library"
            m.guideVisible = true
            render()
            return
        end if
        if m.playingId = 0 then return
        m.buffering = false
        m.statusText = "The channel went off air."
        playerStop()
    end if
end sub

sub onRetry()
    node = playerNode()
    if m.playingId > 0 and node <> invalid then
        content = CreateObject("roSGNode", "ContentNode")
        content.streamFormat = "hls"
        content.url = apiLiveUrl(m.playingId)
        playerStart(m.pictureNode, content)
    end if
end sub

' Distance from the play head to the live edge, in seconds, or -1 when the node cannot say: the playlist
' has no wall-clock tags, so window length minus position is the measure (AppVm:494-501).
function playerEdge() as dynamic
    node = playerNode()
    if node = invalid then return -1
    duration = node.duration
    if duration <= 0 then return -1
    return duration - node.position
end function

sub playerTogglePause()
    node = playerNode()
    if node = invalid then return
    if m.paused then
        if m.playingVod = invalid and m.pausedAt > 0 then
            behind = localSeconds() - m.pausedAt
            if behind > 1 then playerSeekTo(node.position - behind)
        end if
        node.control = "play"
        m.paused = false
        m.pausedAt = 0
        m.osdUntil = localSeconds() + 5
    else
        m.paused = true
        m.pausedAt = localSeconds()
        node.control = "pause"
        m.osdUntil = localSeconds() + 3600
    end if
    render()
end sub

' ±30 seconds, the TV app's step. Past the live edge is not a seek: it is "back to live".
sub playerSeek(delta as dynamic)
    by = Int(delta)
    node = playerNode()
    if node = invalid then return
    if m.playingVod <> invalid then
        ' A file seeks by Range, so a step is the node's own seek. The pipe this channel used to play
        ' restarted at zero for every step, which is why this was two branches with a `base` between them.
        target = node.position + by
        if target < 0 then target = 0
        node.seek = target
        m.osdUntil = localSeconds() + 5
        render()
        return
    end if
    if m.playingId = 0 then return
    if by > 0 and m.behindSec <= by + 3 then
        playerGoLive()
        return
    end if
    playerSeekTo(node.position + by)
    m.osdUntil = localSeconds() + 5
    render()
end sub

sub playerSeekTo(target as dynamic)
    node = playerNode()
    if node = invalid then return
    at = target
    if at < 0 then at = 0
    node.seek = at
end sub

' Back to the live edge: the window's own end, so the viewer is watching the channel again rather than a
' replay of it.
sub playerGoLive()
    node = playerNode()
    if m.playingVod <> invalid or m.playingId = 0 or node = invalid then return
    duration = node.duration
    if duration > 0 then node.seek = duration - 1
    node.control = "play"
    m.paused = false
    m.behindSec = 0
    m.baseline = invalid
    m.osdUntil = localSeconds() + 5
    render()
end sub

' Is an advert break on air on the channel this viewer is watching, and may it be cut? The server answers
' both every three seconds, and the pill is drawn from `canSkip` and nothing else (src/skip.js:19-33).
sub onAiring()
    if m.playingId = 0 or m.playingVod <> invalid or apiBase() = "" then
        if m.canSkip then
            m.canSkip = false
            render()
        end if
        return
    end if
    if m.airingPending then return
    m.airingPending = true
    netGet("airing", apiPath("airing", m.playingId), "airing", { id: m.playingId })
end sub

sub onNetAiring(answers as object, ctx as object)
    m.airingPending = false
    answer = netAnswer(answers, "airing")
    skip = false
    if answer.ok and answer.data <> invalid then skip = fieldOf(answer.data, "canSkip", false)
    if skip <> m.canSkip then
        m.canSkip = skip
        render()
    end if
end sub

' Cut the break for every viewer of this channel: the server re-reads its own four conditions, so a 409
' here is the honest answer and not a failure of the remote.
sub playerSkipAds()
    if m.playingId = 0 or not m.canSkip then return
    m.canSkip = false
    render()
    netPost("skip", apiPath("skip", m.playingId), "{}", "skip", invalid)
end sub

sub onNetSkip(answers as object, ctx as object)
    answer = netAnswer(answers, "skip")
    if answer.ok and answer.data <> invalid then
        seconds = Int(fieldOf(answer.data, "seconds", 0))
        if seconds >= 1 then
            playerToast("Skipped " + seconds.ToStr() + "s of ads")
        else
            playerToast("The break is over")
        end if
    else
        playerToast("Could not skip the ads")
    end if
    render()
end sub

' A sentence at the bottom of the screen for a few seconds, the shape every client uses for "done".
sub playerToast(text as string)
    m.toastText = text
    m.toastUntil = localSeconds() + 4
    layoutToast()
end sub

sub layoutToast()
    if m.toast = invalid then return
    m.toast.text = m.toastText
    m.toast.visible = m.toastText <> ""
end sub

' The one-second tick: "behind live", the toast going away, and the guide's own minute hand. The banner
' is redrawn on it while it is up, which is what keeps "3 min left" true.
sub onTick()
    ' A start that never reaches a frame is the one state the node reports forever, and nothing else here
    ' can see it: a server spinning a channel up, or a response the node cannot open. After 25 seconds the
    ' remote is given back with a sentence, because a spinner that answers nothing is the freeze a viewer
    ' reports, and Back into a guide is something they can still reach.
    if m.buffering then
        m.bufferTicks = m.bufferTicks + 1
        if m.bufferTicks > 25 then
            m.bufferTicks = 0
            m.buffering = false
            if m.playingVod <> invalid then
                container = m.playingVod.container
                vodStop()
                m.mode = "library"
                m.guideVisible = true
                m.statusText = "That file would not play on this Roku (" + container + ")."
            else if m.playingId > 0 then
                name = m.playingName
                playerStop()
                m.statusText = "Could not start " + name + ". Press OK to try it again."
            end if
            render()
        end if
    else
        m.bufferTicks = 0
    end if
    ' Six seconds of picture is long enough for the node to say what it opened, and it is said once per
    ' tune rather than on every tick.
    if m.pictureNode <> "" and m.playingVod = invalid then
        m.playingTicks = m.playingTicks + 1
        if m.playingTicks = 6 then playerDescribe()
    end if
    if m.playingId > 0 and m.playingVod = invalid then
        edge = playerEdge()
        if edge >= 0 and m.baseline >= 0 then
            behind = edge - m.baseline
            if behind < 0 then behind = 0
            m.behindSec = behind
        end if
    end if
    if m.toastText <> "" and localSeconds() > m.toastUntil then
        m.toastText = ""
        layoutToast()
    end if
    if m.guideVisible and m.mode = "guide" then
        m.clockTick = m.clockTick + 1
        if m.clockTick >= 10 then
            m.clockTick = 0
            render()
        end if
    end if
    if not m.guideVisible and (m.osdUntil > localSeconds() or m.paused) then renderOsd()
end sub
