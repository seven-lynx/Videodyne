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
    m.lastChannelId = 0
    m.osdUntil = 0
    m.lastReport = 0
    m.video = m.top.findNode("video")
    m.video.observeField("state", "onVideoState")
end sub

' Tune one channel. `fullscreen` false leaves the guide up with the picture in the header hole, which is
' the TV app's fullscreen-on-select being off.
sub playerTune(channelId as dynamic, fullscreen as boolean)
    id = Int(channelId)
    if id <= 0 then return
    if m.playingId = id then
        if fullscreen then
            m.guideVisible = false
            playerPlace()
            render()
        end if
        return
    end if
    if m.playingVod <> invalid then vodStop()
    if m.playingId > 0 then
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
    content = CreateObject("roSGNode", "ContentNode")
    content.streamFormat = "hls"
    content.url = apiLiveUrl(id)
    m.video.content = content
    m.video.control = "play"
    m.guideVisible = not fullscreen
    m.osdUntil = localSeconds() + 5
    apiSave("lastChannel", id.ToStr())
    render()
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
    if m.playingId > 0 then
        apiStop(m.playingId)
        m.video.control = "stop"
        m.video.content = invalid
        m.playingId = 0
    end if
    m.canSkip = false
    m.buffering = false
    m.paused = false
    m.behindSec = 0
    m.mode = "guide"
    m.guideVisible = true
    guideSelectRow(m.selRow)
    render()
end sub

' Where the picture is drawn: full screen, or the header's reserved hole while the guide is up.
sub playerPlace()
    if m.video = invalid then return
    if m.guideVisible and m.mode = "guide" and m.previewRect <> invalid then
        m.video.translation = [m.previewRect[0], m.previewRect[1]]
        m.video.width = m.previewRect[2]
        m.video.height = m.previewRect[3]
    else
        m.video.translation = [0, 0]
        m.video.width = 1920
        m.video.height = 1080
    end if
end sub

' A live channel's state: "playing" clears the notice, "error" retries on the one timer because a server
' spinning a channel up is not a dead one, and "finished" means the edge went away.
sub onVideoState()
    state = m.video.state
    ' One line per change, because a picture that never arrives says nothing on the box: the dev console
    ' replays this, so "buffering" and nothing else names what the spinner was doing. No URL, no key.
    print "[videodyne] video "; state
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
    if m.playingId > 0 then
        content = CreateObject("roSGNode", "ContentNode")
        content.streamFormat = "hls"
        content.url = apiLiveUrl(m.playingId)
        m.video.content = content
        m.video.control = "play"
    end if
end sub

' Distance from the play head to the live edge, in seconds, or -1 when the node cannot say: the playlist
' has no wall-clock tags, so window length minus position is the measure (AppVm:494-501).
function playerEdge() as dynamic
    duration = m.video.duration
    if duration <= 0 then return -1
    return duration - m.video.position
end function

sub playerTogglePause()
    if m.playingId = 0 and m.playingVod = invalid then return
    if m.paused then
        if m.playingVod = invalid and m.pausedAt > 0 then
            behind = localSeconds() - m.pausedAt
            if behind > 1 then playerSeekTo(m.video.position - behind)
        end if
        m.video.control = "play"
        m.paused = false
        m.pausedAt = 0
        m.osdUntil = localSeconds() + 5
    else
        m.paused = true
        m.pausedAt = localSeconds()
        m.video.control = "pause"
        m.osdUntil = localSeconds() + 3600
    end if
    render()
end sub

' ±30 seconds, the TV app's step. Past the live edge is not a seek: it is "back to live".
sub playerSeek(delta as dynamic)
    by = Int(delta)
    if m.playingVod <> invalid then
        ' A file seeks by Range, so a step is the node's own seek. The pipe this channel used to play
        ' restarted at zero for every step, which is why this was two branches with a `base` between them.
        target = m.video.position + by
        if target < 0 then target = 0
        m.video.seek = target
        m.osdUntil = localSeconds() + 5
        render()
        return
    end if
    if m.playingId = 0 then return
    if by > 0 and m.behindSec <= by + 3 then
        playerGoLive()
        return
    end if
    playerSeekTo(m.video.position + by)
    m.osdUntil = localSeconds() + 5
    render()
end sub

sub playerSeekTo(target as dynamic)
    at = target
    if at < 0 then at = 0
    m.video.seek = at
end sub

' Back to the live edge: the window's own end, so the viewer is watching the channel again rather than a
' replay of it.
sub playerGoLive()
    if m.playingVod <> invalid or m.playingId = 0 then return
    duration = m.video.duration
    if duration > 0 then m.video.seek = duration - 1
    m.video.control = "play"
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
