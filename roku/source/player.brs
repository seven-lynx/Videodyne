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
    m.resumeAt = 0
    m.canSkip = false
    m.canNext = false
    ' The card at the end of an episode: what library.brs answered about the episode after this one, and
    ' which of its two buttons is under the cursor. Cleared wherever a picture starts or stops, so it
    ' never stands over a different film.
    m.upNext = invalid
    m.retries = 0
    m.buffering = false
    m.bufferTicks = 0
    m.playingTicks = 0
    m.lastChannelId = 0
    m.osdUntil = 0
    m.osdShown = false
    m.lastReport = 0
    ' The film's track choice, kept for the next episode as the web's CC menu keeps it: -1 is the file's
    ' own audio default, and "off" is no burned subtitle - the state a film has over /file, which draws
    ' none. A chosen track is carried on the HLS door (api.brs: apiVodHlsUrl).
    m.vodAudio = -1
    m.vodSubs = "off"
    m.vodMenu = invalid
    ' A channel's own picks, kept the way a film's are. "" is Off for the subtitles and the node's own
    ' audio selection for the sound; anything else is the identifier the Video node reported for the
    ' rendition taken (a TrackName for a subtitle, a Track for an audio stream). Both are cleared when
    ' the next channel opens, because a rendition's identifier belongs to the master it came from.
    m.liveSubs = ""
    m.liveAudio = ""
    ' One Video node, and nothing of ours runs inside its state observer because there is no observer -
    ' playerPoll() reads the state from the one-second tick instead. Two faults put this here: a scene will
    ' not keep two Video nodes (one has to be fully stopped and removed, and the second stream fails to get
    ' a media player), and this channel used to tear a media node down and repaint the screen from inside
    ' that node's own state callback, which is how a remote ends up with nothing to say.
    '   m.openedUrl / m.openedRect  what the node holds and where it is drawn
    '   m.inHole                    the picture is in the guide's header hole rather than the whole screen
    '   m.videoState                the state last seen, so a change is reported once
    '   m.paintPending etc.         what the poll saw, applied by the tick rather than from the callback
    m.video = m.top.findNode("video")
    m.openedUrl = ""
    m.openedRect = invalid
    m.openedAt = 0
    m.inHole = false
    ' The preview is on unless the owner turned it off, and the row that does it is the Settings screen's
    ' (settings.brs). It is read once here and changed there, so one value decides for the session.
    m.previewOn = apiSetting("previewGuide") <> "off"
    m.holeTicks = 0
    m.holeProven = false
    m.videoState = ""
    m.pictureTicks = 0
    ' The live probe: one GET of the url the node is about to be handed, run by a NetTask because a
    ' component's own scripts run on the render thread and Roku creates roUrlTransfer on the main and task
    ' threads only. The task is asked before the picture is, the tick reads what it left, and the one line
    ' is printed once per tune and never carries the url or the key on it.
    m.probeTask = invalid
    m.probeAnswer = invalid
    m.probePending = false
    m.probeTicks = 0
    m.probeCode = 0
    m.paintPending = false
    m.errorPending = false
    m.endPending = false
end sub

' Tune one channel. A chosen program is always watched full screen - OK on a row is the Android TV app's
' fullscreen-on-select, which is on by default there - so `fullscreen` is accepted and taken by leaving the
' guide. The window in the guide's header is what a viewer sees when they come back to it over a channel
' that is still playing, not a second way to start one.
sub playerTune(channelId as dynamic, fullscreen as boolean)
    id = Int(channelId)
    if id <= 0 then return
    m.guideVisible = false
    m.mode = "guide"
    if m.playingVod <> invalid then vodStop()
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
    m.resumeAt = 0
    m.canSkip = false
    m.upNext = invalid
    m.vodMenu = invalid
    m.liveSubs = ""
    m.liveAudio = ""
    m.retries = 0
    m.buffering = true
    m.statusText = ""
    m.osdUntil = localSeconds() + 5
    apiSave("lastChannel", id.ToStr())
    render()
end sub

' Where the picture belongs. A channel playing under the guide is the guide's own header hole - on the
' right for the two Satellite looks and on the left otherwise (view_guide.brs: guidePreviewRect) - and
' everything else is the whole of the screen: a chosen program, a film, and the surface behind no guide at
' all. This is the one function that answers that question; playerPlace() is the one that applies the answer.
function playerRect() as object
    if m.previewOn and m.playingId > 0 and m.guideVisible and m.mode = "guide" then return guidePreviewRect(m.theme)
    return [0, 0, 1920, 1080]
end function

' The one place the picture is moved or resized. Roku's Video reference gives `width` and `height` as
' READ_WRITE fields of "the video play window" and `translation` comes from Group, so the node a live channel
' is playing on can be walked into the guide's hole rather than a second node being added - a scene will not
' keep two (builds 19 and 20 froze on the second one). A resize never re-sets `content`: a node handed its
' content again is a stop and a re-open, which is why a url already open is placed without being opened.
sub playerPlace(rect as object)
    if m.video = invalid or rect = invalid then return
    if playerSameRect(rect) then return
    m.video.translation = [rect[0], rect[1]]
    m.video.width = rect[2]
    m.video.height = rect[3]
    m.openedRect = rect
    ' The guide cuts its hole from this flag and nothing else, so the background and the header panel are
    ' painted around the picture exactly while the picture is in the hole.
    m.inHole = not (rect[2] = 1920 and rect[3] = 1080)
    if m.inHole then
        ' The window is only a preview once a frame has been seen through it, so the tick is told to watch,
        ' and the line is what a test session is read back by (no url, no key).
        m.holeTicks = 0
        m.holeProven = false
        print "[videodyne] preview on " + numText(rect[0]) + "," + numText(rect[1]) + " " + numText(rect[2]) + "x" + numText(rect[3])
    end if
end sub

function playerSameRect(rect as object) as boolean
    if m.openedRect = invalid then return false
    return m.openedRect[0] = rect[0] and m.openedRect[1] = rect[1] and m.openedRect[2] = rect[2] and m.openedRect[3] = rect[3]
end function

' A picture placed in the guide's hole is only a preview if a frame arrives in it. A node the box will not
' resize keeps playing its audio where nothing can see it, which is where builds 17 and 20 left a viewer, and
' nothing in the node's own state says so. Eight seconds of the one-second tick, and the picture is put back on
' the whole screen, the preview is off for the rest of the session, and the console says why.
sub playerWatchHole()
    if not m.inHole or m.video = invalid or m.holeProven then return
    at = videoNum(m.video.position)
    if m.video.state = "playing" and at <> invalid and at > 0 then
        m.holeProven = true
        m.holeTicks = 0
        return
    end if
    ' A picture that is still starting has not refused the window: the clock is for a node that plays and
    ' paints somewhere else, so it waits out the buffer. A guide opened on a channel that takes ten seconds
    ' to start would otherwise spend its eight ticks before the first frame and turn the preview off for the
    ' rest of the session.
    if m.buffering then return
    m.holeTicks = m.holeTicks + 1
    if m.holeTicks >= 8 then playerPreviewOff("the picture never reached a frame in the hole")
end sub

' The fallback, and it is the session's, not the registry's: a box that misbehaved once does not get to decide
' for the owner the next time the channel starts. The Settings row is the one that remembers.
sub playerPreviewOff(reason as string)
    m.previewOn = false
    m.holeTicks = 0
    m.holeProven = false
    print "[videodyne] preview off: " + reason
    playerPlace(playerRect())
    render()
end sub

' The reconciliation between what is on and where the screen wants it, called from render() before the
' layers are drawn. A live channel only: a film is opened by vodPlay() and watched on its own screen.
sub playerRegroup()
    if m.playingVod <> invalid then return
    if m.playingId <= 0 then
        playerShut()
        return
    end if
    ' The guide is a screen over the picture, not a reason to stop it: the same url is moved to wherever
    ' playerRect() says the picture belongs this second, and only a different channel is opened.
    url = apiLiveUrl(m.playingId)
    if m.openedUrl = url then
        playerPlace(playerRect())
        return
    end if
    playerOpen(url, "hls", 0)
end sub

' The one place the picture is started. Its visibility comes from MainScene.xml and is never written: the node
' is the scene's first child and always visible, so an empty one only shows black behind the screens that
' cover it, and a picture is never started on a surface the compositor was not asked to make (build 22's
' fault). Its rectangle is placed by playerPlace(), here and on a move. A url already open is left alone,
' which makes a re-open loop impossible rather than unlikely, and a picture that never arrives is preceded by
' two lines the console can be read against: `open` and `opened`.
sub playerOpen(url as string, format as string, startAt as dynamic)
    if m.video = invalid or url = "" then return
    ' A url already open is a move, not an open. The rectangle is placed and nothing else happens, which is
    ' what lets the guide come up over a playing channel without the picture stopping under it.
    if m.openedUrl = url then
        playerPlace(playerRect())
        return
    end if
    playerShut()
    rect = playerRect()
    print "[videodyne] open "; textOf(rect[2]); "x"; textOf(rect[3])
    ' The server's answer, asked for before the node asks: one line on the console while the picture is
    ' still starting, and the status the give-up sentence names when the answer was a refusal. A live
    ' channel only: this is a GET of the url, and a film's url is the film.
    if m.playingVod = invalid then playerProbeStart(url)
    content = CreateObject("roSGNode", "ContentNode")
    content.url = url
    content.streamFormat = format
    if Int(startAt) > 0 then content.playStart = Int(startAt)
    m.video.content = content
    m.video.control = "play"
    m.openedUrl = url
    m.openedAt = localSeconds()
    playerPlace(rect)
    m.videoState = ""
    m.pictureTicks = 0
    m.playingTicks = 0
    print "[videodyne] opened"
end sub

' One GET of the live url, handed to a NetTask: this sub runs on the render thread, and Roku creates
' roUrlTransfer on the main and task threads only, so a transfer made here is a null object and the engine
' prints its own error before this sub can answer for it (roku/source/net_task.brs:1-6). The task is asked
' before the node is handed the url, and nothing here waits on it: onProbeResult leaves the answer and the
' tick prints it. The floor gives a held request up in forty seconds, past the server's own 25 000 ms wait
' for a first segment (src/server.js:842). A box that cannot make the task says so in one line instead of
' leaving the console silent about a probe it never ran.
sub playerProbeStart(url as string)
    playerProbeStop()
    reason = ""
    task = invalid
    try
        task = CreateObject("roSGNode", "NetTask")
        if task = invalid then
            reason = "no task on this thread"
        else
            task.request = { jobs: [{ name: "liveProbe", url: url, floor: 40 }] }
            task.observeField("result", "onProbeResult")
            m.probeTask = task
            m.probePending = true
            m.probeTicks = 0
            task.control = "RUN"
        end if
    catch e
        reason = "the request threw"
    end try
    if reason <> "" then
        ' The reason is the thread or the task, never the address: no url and no key travel here.
        m.probeTask = invalid
        print "[videodyne] live-probe unavailable: " + reason
        m.probePending = false
    end if
end sub

' The task's answer, kept for the tick: the one line per tune is printed beside the give-up that reads the
' same status, so nothing is printed here.
sub onProbeResult()
    task = m.probeTask
    m.probeTask = invalid
    answer = invalid
    if task <> invalid then
        res = task.result
        if res <> invalid then answer = fieldOf(fieldOf(res, "answers", {}), "liveProbe", invalid)
    end if
    if answer <> invalid then m.probeAnswer = answer
end sub

sub playerProbeStop()
    if m.probeTask <> invalid then
        try
            m.probeTask.control = "STOP"
        catch e
            ' Swallowed: a task that already answered is not a task to stop.
        end try
    end if
    m.probeTask = invalid
    m.probeAnswer = invalid
    m.probePending = false
    m.probeTicks = 0
    m.probeCode = 0
end sub

' The probe's answer, read without waiting: the tick is the render loop, and the request runs on the task's
' thread, so this only looks at what the task left. One line per tune, and the status is kept for the
' sentence the give-up writes.
sub playerProbeTick()
    if m.probePending = false then return
    m.probeTicks = m.probeTicks + 1
    answer = m.probeAnswer
    if answer <> invalid then
        m.probeAnswer = invalid
        m.probePending = false
        code = Int(fieldOf(answer, "code", 0))
        body = textOf(fieldOf(answer, "text", ""))
        m.probeCode = code
        print playerProbeLine(code, Len(body), playerExtinfCount(body))
        return
    end if
    ' A task that never answered: the request's own floor ends it by forty seconds, and this is the backstop
    ' that keeps a probe from outliving the tune. It prints the same one line with no status to name.
    if m.probeTicks <= 45 then return
    playerProbeStop()
    print playerProbeLine(0, 0, 0)
end sub

' The probe's one line: what the server answered, in numbers. It is built from three values, so no url
' and no key can reach it by an argument.
function playerProbeLine(code as integer, bytes as integer, segs as integer) as string
    status = "-"
    if code > 0 then status = numText(code)
    return "[videodyne] live-probe HTTP " + status + " bytes=" + numText(bytes) + " segs=" + numText(segs)
end function

' #EXTINF is one per segment in an HLS playlist, so counting it answers "did the server send a playlist,
' and how many segments did it list" without parsing the rest of the body.
function playerExtinfCount(body as string) as integer
    count = 0
    at = 1
    while at <= Len(body)
        found = Instr(at, body, "#EXTINF")
        if found = 0 then return count
        count = count + 1
        at = found + 7
    end while
    return count
end function

' Whether the probe's answer is a refusal a sentence can name. No answer at all (0) has no HTTP status to
' name, so it keeps the sentence as it was rather than inventing one.
function playerProbeFailed(code as integer) as boolean
    if code <= 0 then return false
    if code < 200 then return true
    if code > 299 then return true
    return false
end function

' The one place the picture is let go: nothing else in the channel clears a Video node's content, and the node
' is never hidden - it is the bottom of the scene and always visible, so an empty one only shows black behind
' the screens that cover it. Each write is guarded, because render() calls this once a second while nothing
' is playing.
sub playerShut()
    playerProbeStop()
    if m.video = invalid then return
    if m.video.content <> invalid then
        m.video.control = "stop"
        m.video.content = invalid
    end if
    m.openedUrl = ""
    m.openedRect = invalid
    m.openedAt = 0
    m.inHole = false
    m.upNext = invalid
    m.vodMenu = invalid
    m.videoState = ""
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

' Back from the picture of a live channel: the guide comes up over it and the channel keeps playing, in the
' guide's header window. That is the flow this guide was designed around (docs/notes/roku-guide-preview.md),
' and it costs no stop and no re-open - render() hands the picture to playerRegroup(), which moves the same
' node into the hole. A film still leaves through playerStop(), and so does a picture with nothing behind it.
sub playerBackToGuide()
    if m.playingVod <> invalid or m.playingId <= 0 then
        playerStop()
        return
    end if
    m.mode = "guide"
    m.guideVisible = true
    guideSelectRow(m.selRow)
    ' The one line that says which path a Back took, without a url or a key in it: a guide that shows no
    ' window has to be told from a Back that never reached this function.
    print "[videodyne] back: guide over channel " + m.playingId.ToStr()
    render()
end sub

' The picture let go, and the guide left behind it: the guide's own Back (keys.brs: guideKey) and a channel
' that has gone off air both land here. The encoder is freed when nobody else is watching, so a viewer who
' leaves costs the channel nothing but their own place in it.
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
    m.resumeAt = 0
    m.mode = "guide"
    m.guideVisible = true
    guideSelectRow(m.selRow)
    ' Nothing is on, so render() -> playerRegroup() lets the picture go: it is not left playing behind the
    ' guide with no way back to it.
    render()
end sub

' Six seconds into a tune, one line that says what the node actually opened. A picture that never arrives
' has two very different causes - a video track the node never got, or one it is playing where nothing can
' see it - and only the node can tell them apart: `streamInfo` is invalid until it is playing, and
' `streamingSegment` says which kind of data the segment held (0 mux, 1 audio, 2 video). No URL, no key.
sub playerDescribe()
    if m.video = invalid or m.openedUrl = "" then return
    where = "screen"
    if m.inHole then where = "hole"
    line = "[videodyne] picture " + where
    line = line + " state=" + textOf(m.video.state)
    line = line + " at=" + videoNumText(m.video.position) + " of=" + videoNumText(m.video.duration)
    tr = m.video.translation
    line = line + " rect=" + numText(tr[0]) + "," + numText(tr[1]) + " " + numText(m.video.width) + "x" + numText(m.video.height)
    line = line + " " + playerStreamText()
    print line
end sub

' What the node says about the stream and the segment, for both console lines. The bitrate comes out of
' `streamInfo`, which is the only place it exists. The size comes out of `streamingSegment`, and only for a
' video segment: Roku's key list for `streamInfo` is isUnderrun, isResume, measuredBItrate, streamBitrate and
' streamUrl, so a lookup of "width" in it answers its own fallback on every box and every stream - which is
' what `stream=0x0` on every live line was. A muxed segment (segType 0) carries no picture of its own, so
' `seg=mux` with no size is the platform's answer for a live HLS mux rather than a read that failed.
function playerStreamText() as string
    if m.video = invalid then return "stream=- seg=-"
    info = m.video.streamInfo
    if info = invalid then
        line = "stream=-"
    else
        line = "stream=" + numText(fieldOf(info, "streamBitrate", 0))
    end if
    seg = m.video.streamingSegment
    if seg = invalid then return line + " seg=-"
    kind = textOf(fieldOf(seg, "segTypeStr", ""))
    if kind = "" then kind = numText(fieldOf(seg, "segType", -1))
    line = line + " seg=" + kind
    if Int(fieldOf(seg, "segType", 0)) = 2 then
        line = line + " " + numText(fieldOf(seg, "width", 0)) + "x" + numText(fieldOf(seg, "height", 0))
    end if
    return line
end function

' The same facts as one short line, for the banner while the picture is starting: the screen is the only
' instrument a picture that never arrives leaves a viewer, and the channel's own state on it is what tells
' a box that is still buffering from one that is playing what nothing composites.
function playerDebugLine() as string
    if m.video = invalid then return ""
    line = "state=" + textOf(m.video.state)
    line = line + " " + playerStreamText()
    line = line + " t=" + textOf(m.pictureTicks)
    return line
end function

' The node's state, read once a second from the tick instead of watched. Nothing of ours runs inside a
' video state callback any more: a media node torn down from its own state event, and a screen repainted
' from one, are what left this channel's remote with nothing to say. What the poll finds is a flag, and the
' tick applies it - so the handler that sees a failure is never the one that acts on it.
sub playerPoll()
    if m.video = invalid or m.openedUrl = "" then return
    state = textOf(m.video.state)
    changed = state <> m.videoState
    if changed then
        m.videoState = state
        print "[videodyne] video "; state
    end if
    if state = "playing" then
        if m.buffering then
            m.buffering = false
            m.retries = 0
            m.statusText = ""
            m.paintPending = true
        end if
        if m.baseline = invalid and m.playingVod = invalid then m.baseline = playerEdge()
        return
    end if
    if state = "buffering" then
        if m.playingId > 0 or m.playingVod <> invalid then m.buffering = true
        return
    end if
    if state = "error" then
        if changed then m.errorPending = true
        return
    end if
    if state = "finished" then
        if changed then m.endPending = true
    end if
end sub

' What the poll saw, applied on the tick: a film that will not play says what it held, a live channel that
' errored retries on its own timer because a server spinning one up is not a dead one, and a channel that
' finished has gone off air.
sub playerSettle()
    if m.errorPending then
        m.errorPending = false
        if m.playingVod <> invalid then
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
    if m.endPending then
        m.endPending = false
        if m.playingVod <> invalid then
            m.upNext = libUpNext()
            ' An episode with a next one keeps the picture it stopped on and draws the card over it:
            ' nothing starts by itself, and a film, or the last episode of a series, leaves as it did.
            if m.upNext <> invalid then
                m.buffering = false
                render()
                return
            end if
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

' The retry timer's one job: let go of the source and ask render() to open it again. The url and the
' rectangle are cleared first, or playerOpen() would refuse the re-open it is being asked for.
sub onRetry()
    if m.openedUrl = "" then return
    try
        m.openedUrl = ""
        m.openedRect = invalid
        playerRegroup()
    catch e
        timerFailed("retry", e)
    end try
end sub

' Distance from the play head to the live edge, in seconds, or -1 when the node cannot say: the playlist
' has no wall-clock tags, so window length minus position is the measure (AppVm:494-501).
function playerEdge() as dynamic
    if m.video = invalid or m.openedUrl = "" then return -1
    return playerEdgeOf(m.video.duration, m.video.position)
end function

' A number the node has filled in, or invalid when it has not. `duration`, `position` and `baseline` all
' answer invalid until the node has a stream, and comparing one is a Type Mismatch - "Operator \">=\" can't
' be applied to \"Invalid\" and \"Integer\"" - thrown out of the tick, caught there, and printed once a
' second while the rest of that tick was abandoned. Read through here, a field that is not there yet is a
' question with no answer rather than an exception.
function videoNum(v as dynamic) as dynamic
    if v = invalid then return invalid
    t = type(v)
    if t = "Integer" or t = "LongInteger" or t = "Float" or t = "Double" then return v
    return invalid
end function

' The same number for the console, or "-" where the node has nothing yet: numText() on invalid is that
' same Type Mismatch, thrown inside the one line that exists to diagnose a picture.
function videoNumText(v as dynamic) as string
    n = videoNum(v)
    if n = invalid then return "-"
    return numText(n)
end function

' Distance from the play head to the live edge from the two numbers the node reports, or -1 when it cannot
' say yet. No node and no request in it, so the tick can ask on any second of a tune.
function playerEdgeOf(duration as dynamic, position as dynamic) as dynamic
    d = videoNum(duration)
    p = videoNum(position)
    if d = invalid or p = invalid then return -1
    if d <= 0 then return -1
    return d - p
end function

' How far behind the edge this tune started the viewer is, or invalid when either end is still unknown: the
' baseline is invalid until the first playing tick fills it, which is every tick of a buffer.
function playerDrift(edge as dynamic, baseline as dynamic) as dynamic
    e = videoNum(edge)
    b = videoNum(baseline)
    if e = invalid or b = invalid then return invalid
    if e < 0 or b < 0 then return invalid
    return e - b
end function

sub playerTogglePause()
    if m.video = invalid or m.openedUrl = "" then return
    if m.paused then
        if m.playingVod = invalid and m.pausedAt > 0 then
            behind = localSeconds() - m.pausedAt
            at = videoNum(m.video.position)
            if behind > 1 and at <> invalid then playerSeekTo(at - behind)
        end if
        m.video.control = "play"
        m.paused = false
        m.pausedAt = 0
        m.osdUntil = localSeconds() + 5
    else
        m.paused = true
        m.pausedAt = localSeconds()
        m.video.control = "pause"
        ' The server counts a viewer by the playlist request it answers and forgets one 25 seconds after the
        ' last, which stops the encoder and deletes the window this pause is building. A paused node makes no
        ' request at all, so this is the one that keeps the channel: `hold` tells the server to keep this viewer
        ' for its own pause buffer (`pauseBufferMinutes`), and the resume's request ends it (src/server.js).
        if m.playingId > 0 and m.playingVod = invalid then
            netFire("GET", apiPath("live", m.playingId) + "?v=" + apiViewer() + "&hold=1", "")
        end if
        m.osdUntil = localSeconds() + 3600
    end if
    render()
end sub

' ±30 seconds, the TV app's step. Past the live edge is not a seek: it is "back to live".
sub playerSeek(delta as dynamic)
    by = Int(delta)
    if m.video = invalid or m.openedUrl = "" then return
    if m.playingVod <> invalid then
        ' A file seeks by Range, so a step is the node's own seek. The pipe this channel used to play
        ' restarted at zero for every step, which is why this was two branches with a `base` between them.
        at = videoNum(m.video.position)
        if at = invalid then return
        target = at + by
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
    at = videoNum(m.video.position)
    if at = invalid then return
    playerSeekTo(at + by)
    m.osdUntil = localSeconds() + 5
    render()
end sub

sub playerSeekTo(target as dynamic)
    if m.video = invalid then return
    at = target
    if at < 0 then at = 0
    m.video.seek = at
end sub

' Back to the live edge: the window's own end, so the viewer is watching the channel again rather than a
' replay of it.
sub playerGoLive()
    if m.video = invalid or m.playingVod <> invalid or m.playingId = 0 then return
    duration = videoNum(m.video.duration)
    if duration <> invalid and duration > 0 then m.video.seek = duration - 1
    m.video.control = "play"
    m.paused = false
    m.behindSec = 0
    m.baseline = invalid
    m.resumeAt = 0
    m.osdUntil = localSeconds() + 5
    render()
end sub

' Is an advert break on air on the channel this viewer is watching, and may it be cut? The server answers
' both every three seconds, and the pill is drawn from `canSkip` and nothing else (src/skip.js:20-34).
sub onAiring()
    if m.playingId = 0 or m.playingVod <> invalid or apiBase() = "" then
        if m.canSkip then
            m.canSkip = false
            render()
        end if
        if m.canNext then
            m.canNext = false
            render()
        end if
        return
    end if
    if m.airingPending then return
    try
        m.airingPending = true
        netGet("airing", apiPath("airing", m.playingId), "airing", { id: m.playingId })
    catch e
        m.airingPending = false
        timerFailed("airing", e)
    end try
end sub

sub onNetAiring(answers as object, ctx as object)
    m.airingPending = false
    answer = netAnswer(answers, "airing")
    skip = false
    nextTrack = false
    if answer.ok and answer.data <> invalid then
        skip = fieldOf(answer.data, "canSkip", false)
        ' A rotation airs a track with time left: the server's answer about its own schedule, never a clock
        ' of this channel's, and the same field the web's Next song pill is drawn from.
        nextTrack = fieldOf(answer.data, "canNext", false)
    end if
    if skip <> m.canSkip or nextTrack <> m.canNext then
        m.canSkip = skip
        m.canNext = nextTrack
        ' One line each time the server's verdict moves, so a console read beside a break says whether the
        ' pill was drawn and when: the same shape as the `[videodyne] live` line, and no address in it.
        print "[videodyne] skip " + skip.ToStr()
        render()
    end if
end sub

' Is the Skip ads pill up, and is a short OK its press? A break the server says may be cut, on a channel
' rather than a film, with the guide down and no card or menu over the picture. The pill is the one drawn
' control here that is not a card or a menu, and this is what makes it pressable: nothing in this channel
' is focusable, so `handleOk()` answers it before the guide does, the way it answers the up-next card.
function skipPillUp() as boolean
    if not m.canSkip then return false
    if m.playingId = 0 or m.playingVod <> invalid then return false
    if m.guideVisible then return false
    if m.vodMenu <> invalid or m.upNext <> invalid then return false
    return true
end function

' Cut the break for every viewer of this channel: the server re-reads its own four conditions, so a 409
' here is the honest answer and not a failure of the remote.
sub playerSkipAds()
    if m.playingId = 0 or not m.canSkip then return
    m.canSkip = false
    print "[videodyne] skip false"
    ' The edge at the press: the end of the last segment the killed run finished, which is where the next
    ' run's PTS starts. Read before the request; the tick applies the hop once the window is past it.
    if m.video <> invalid then m.resumeAt = m.video.duration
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

' Cut the channel to its next track, for every viewer of it: the rotation's own cut, the same shape as a
' skipped break - the edge at the press is where the next run's PTS starts, and the tick applies the hop
' once the window is past it. The server re-reads whether a track is on air and whether it has time left,
' so a 409 here is its honest answer and the sentence below repeats it.
sub playerNextTrack()
    if m.playingId = 0 or not m.canNext then return
    m.canNext = false
    if m.video <> invalid then m.resumeAt = m.video.duration
    render()
    netPost("next", apiPath("next", m.playingId), "{}", "next", invalid)
end sub

sub onNetNext(answers as object, ctx as object)
    answer = netAnswer(answers, "next")
    if answer.ok then
        playerToast("Next track")
    else
        playerToast("Could not change the track: " + answer.error)
    end if
    render()
end sub

' A sentence at the bottom of the screen for a few seconds, the shape every client uses for "done".
sub playerToast(text as string)
    m.toastText = text
    m.toastUntil = localSeconds() + 4
    layoutToast()
end sub

' Options during a film: the file's audio and subtitle tracks, asked for the way the web player asks
' (GET /vod/:id/tracks). The list is Off first - the state a film has over /file - then every subtitle
' the route lists and every audio stream, and choosing one re-opens the stream through the HLS door that
' carries the choice.
sub playerTrackMenu()
    v = m.playingVod
    if v = invalid then
        playerLiveTrackMenu()
        return
    end if
    if m.vodMenu <> invalid then return
    if apiBase() = "" then return
    netGet("vodTracks", apiPath("tracks", v.item), "vodTracks", { item: v.item })
end sub

sub onNetVodTracks(answers as object, ctx as object)
    answer = netAnswer(answers, "vodTracks")
    v = m.playingVod
    if v = invalid then return
    ' The answer belongs to the file that asked: a second film may have been opened while it was in
    ' flight, and a menu of the wrong tracks would re-open the wrong file.
    if Int(fieldOf(ctx, "item", 0)) <> Int(fieldOf(v, "item", 0)) then return
    if not answer.ok or answer.data = invalid then
        playerToast("Cannot read this file's tracks.")
        return
    end if
    list = [{ kind: "off", label: "Off" }]
    subs = fieldOf(answer.data, "subs", invalid)
    if type(subs) = "roArray" then
        for each s in subs
            list.Push({
                kind: "subs"
                source: textOf(fieldOf(s, "source", "embedded"))
                index: Int(fieldOf(s, "index", 0))
                label: "Subtitle: " + playerTrackLabel(s)
            })
        end for
    end if
    audio = fieldOf(answer.data, "audio", invalid)
    if type(audio) = "roArray" then
        for each a in audio
            list.Push({ kind: "audio", index: Int(fieldOf(a, "index", 0)), label: "Audio: " + playerTrackLabel(a) })
        end for
    end if
    sel = 0
    for i = 0 to list.Count() - 1
        if playerTrackIs(list[i]) then
            sel = i
            list[i].on = true
        end if
    end for
    m.vodMenu = { list: list, sel: sel }
    render()
end sub

' A channel's Options: the same list a film's menu draws, taken from the picture the node is already
' playing rather than from a route. The master carries one TYPE=SUBTITLES rendition per text track and
' one TYPE=AUDIO rendition per audio stream (src/broadcaster.js: masterPlaylist), and the Video node
' lists what its player detected - a TrackName and a Track are the identifiers it takes back. Off
' stands first, as it does in a film's list; the row in force is the one the channel's own pick names,
' or, before a pick, the audio the node is playing. A channel whose piece carries no text track lists
' no subtitle row, and one that reports nothing at all says so rather than opening an empty list.
sub playerLiveTrackMenu()
    if m.video = invalid then return
    if m.vodMenu <> invalid then return
    subs = m.video.availableSubtitleTracks
    audio = m.video.availableAudioTracks
    if type(subs) <> "roArray" then subs = []
    if type(audio) <> "roArray" then audio = []
    if subs.Count() = 0 and audio.Count() = 0 then
        playerToast("This channel lists no tracks.")
        return
    end if
    ' Which subtitle is on: the viewer's own pick, else the track the node says is playing when the
    ' device's caption mode is on. Off is the state with no track in force, as it is on the web.
    onSubs = m.liveSubs
    if onSubs = "" and textOf(m.video.globalCaptionMode) = "On" then onSubs = textOf(m.video.currentSubtitleTrack)
    ' Which audio is on: the viewer's own pick, else what the node is playing - the platform chooses a
    ' track from the device's language setting before anyone picks one.
    onAudio = m.liveAudio
    if onAudio = "" then onAudio = textOf(m.video.currentAudioTrack)
    list = [{ kind: "off", label: "Off", on: onSubs = "" }]
    for each s in subs
        name = textOf(fieldOf(s, "TrackName", ""))
        if name <> "" then
            label = "Subtitle: " + playerLiveTrackLabel(s, "Subtitles")
            list.Push({ kind: "subs", track: name, label: label, on: name = onSubs })
        end if
    end for
    for each a in audio
        name = textOf(fieldOf(a, "Track", ""))
        if name <> "" then
            label = "Audio: " + playerLiveTrackLabel(a, "Audio")
            list.Push({ kind: "audio", track: name, label: label, on: name = onAudio })
        end if
    end for
    sel = 0
    for i = 0 to list.Count() - 1
        if list[i].on then sel = i
    end for
    m.vodMenu = { list: list, sel: sel, live: true }
    render()
end sub

' A rendition as a viewer reads it: the node's own description of the track, else its language, else
' the word for what kind of track it is. The Video node names a subtitle track's description
' `Description` and an audio track's `Name` (Video node, availableSubtitleTracks/availableAudioTracks).
function playerLiveTrackLabel(track as object, fallback as string) as string
    name = textOf(fieldOf(track, "Description", ""))
    if name = "" then name = textOf(fieldOf(track, "Name", ""))
    if name <> "" then return name
    lang = textOf(fieldOf(track, "Language", ""))
    if lang <> "" then return UCase(lang)
    return fallback
end function

' A track as a viewer reads it: the file's own title for it, else its language, else its place.
function playerTrackLabel(track as object) as string
    title = textOf(fieldOf(track, "title", ""))
    if title <> "" then return title
    lang = textOf(fieldOf(track, "lang", ""))
    if lang <> "" then return UCase(lang)
    return "Track " + (Int(fieldOf(track, "index", 0)) + 1).ToStr()
end function

' Is this entry the choice in force? "off" is the subtitle state no track names, and an audio entry is
' the chosen stream once one has been picked - before that the file's own default is the one marked, and
' the route says which it is.
function playerTrackIs(entry as object) as boolean
    if entry = invalid then return false
    if entry.kind = "off" then return m.vodSubs = "off" and m.vodAudio < 0
    if entry.kind = "audio" then
        if m.vodAudio >= 0 then return Int(entry.index) = m.vodAudio
        return false
    end if
    if entry.kind = "subs" then
        if m.vodSubs = "off" then return false
        if textOf(fieldOf(entry, "source", "")) = "sidecar" then return m.vodSubs = "sidecar:" + Int(entry.index).ToStr()
        return m.vodSubs = Int(entry.index).ToStr()
    end if
    return false
end function

' OK on the menu: the entry becomes the film's choice, in the two shapes /vod/:id/tracks lists them -
' `sidecar:<n>` for a subtitle file beside the video, the stream's own index for an embedded one - and
' the stream is opened again on it.
sub vodMenuPress()
    if m.vodMenu = invalid then return
    if m.vodMenu.sel < 0 or m.vodMenu.sel >= m.vodMenu.list.Count() then return
    entry = m.vodMenu.list[m.vodMenu.sel]
    if fieldOf(m.vodMenu, "live", false) then
        liveMenuPress(entry)
        return
    end if
    if entry.kind = "off" then
        m.vodSubs = "off"
    else if entry.kind = "subs" then
        if textOf(fieldOf(entry, "source", "")) = "sidecar" then
            m.vodSubs = "sidecar:" + entry.index.ToStr()
        else
            m.vodSubs = entry.index.ToStr()
        end if
    else if entry.kind = "audio" then
        m.vodAudio = entry.index
    else
        return
    end if
    vodTrackApply()
end sub

' OK on a channel's list. A subtitle is the rendition's TrackName, and the device's caption mode is
' what makes it visible - the node draws a selected track only while that mode is on, so Off turns the
' mode off and a pick turns it on. The audio is the rendition's Track. Nothing is stored on the server:
' the live choice is this picture's, and the next channel opens on the platform's own selection.
sub liveMenuPress(entry as object)
    if m.video = invalid then return
    if entry.kind = "off" then
        m.liveSubs = ""
        m.video.globalCaptionMode = "Off"
        m.vodMenu = invalid
        playerToast("Subtitles off")
        render()
        return
    end if
    if entry.kind = "subs" then
        m.liveSubs = textOf(fieldOf(entry, "track", ""))
        m.video.subtitleTrack = m.liveSubs
        m.video.globalCaptionMode = "On"
        m.vodMenu = invalid
        playerToast(entry.label)
        render()
        return
    end if
    if entry.kind = "audio" then
        m.liveAudio = textOf(fieldOf(entry, "track", ""))
        m.video.audioTrack = m.liveAudio
        m.vodMenu = invalid
        playerToast(entry.label)
        render()
    end if
end sub

sub layoutToast()
    if m.toast = invalid then return
    m.toast.text = m.toastText
    m.toast.visible = m.toastText <> ""
end sub

' The one-second tick: the picture's state (read here, never from a state observer), "behind live", the
' toast going away, and the guide's own minute hand. The banner is redrawn on it while it is up, which is
' what keeps "3 min left" true.
sub onTick()
    try
    ' The picture is polled and its consequences applied here, so nothing of ours runs inside a video state
    ' callback. A state the poll saw is a flag; these three lines are the only ones that act on it.
    playerPoll()
    playerProbeTick()
    ' A picture put in the guide's hole has to show a frame there, or it goes back to the whole screen.
    playerWatchHole()
    if m.paintPending then
        m.paintPending = false
        render()
    end if
    playerSettle()
    ' A start that never reaches a frame is the one state the node reports forever, and nothing else here
    ' can see it: a server spinning a channel up, or a response the node cannot open. After 60 seconds -
    ' longer than the server's own 25 000 ms wait for a first segment (src/server.js:842) and longer than
    ' the 33-40 s a cold Antenna channel takes to paint on this hardware (build 43, 2026-12-29), so a cold
    ' channel is never abandoned on or near the second its answer arrives - the remote is given back with a
    ' sentence, because a spinner that answers nothing is the freeze a viewer reports, and Back into a
    ' guide is something they can still reach.
    if m.buffering then
        m.bufferTicks = m.bufferTicks + 1
        if m.bufferTicks > 60 then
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
                code = m.probeCode
                playerStop()
                if playerProbeFailed(code) then
                    m.statusText = "Could not start " + name + " (HTTP " + numText(code) + "). Press OK to try it again."
                else
                    m.statusText = "Could not start " + name + ". Press OK to try it again."
                end if
            end if
            render()
        end if
    else
        m.bufferTicks = 0
    end if
    ' One line per second while a picture is open, because a remote that stops answering has no other way of
    ' saying whether the render loop is still turning under it - and because the state, the segment type and
    ' the stream's own size are what tell a live channel that never paints from a box that is still starting.
    if m.openedUrl <> "" then
        m.pictureTicks = m.pictureTicks + 1
        perfLive(m.pictureTicks, playerDebugLine())
    end if
    ' Six seconds of picture is long enough for the node to say what it opened, and it is said once per
    ' tune rather than on every tick.
    if m.openedUrl <> "" and m.playingVod = invalid then
        m.playingTicks = m.playingTicks + 1
        if m.playingTicks = 6 then playerDescribe()
    end if
    if m.playingId > 0 and m.playingVod = invalid then
        ' Both ends read through the guard: the baseline is invalid until the first playing tick fills it,
        ' and comparing it is the Type Mismatch that used to end every buffering tick on this line.
        drift = playerDrift(playerEdge(), m.baseline)
        if drift <> invalid then
            if drift < 0 then drift = 0
            m.behindSec = drift
        end if
    end if
    ' A skipped break: move to where the program resumed, once the window carries a cushion of program past
    ' the cut - the same twelve seconds the web player's live sync point holds, so the seek lands on a
    ' buffered picture rather than at the encoder that has gone back to 1x (`public/app.js`, `hopPastBreak`).
    if m.resumeAt > 0 and m.playingVod = invalid and m.video <> invalid then
        windowMs = videoNum(m.video.duration)
        if windowMs <> invalid and windowMs > 0 and windowMs - m.resumeAt >= 12 then
            playerSeekTo(m.resumeAt)
            m.resumeAt = 0
            m.paused = false
            m.behindSec = 0
            m.baseline = invalid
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
    ' The banner is up for a few seconds after a key or a tune, redrawn while it is up so "N min left" stays
    ' true, and drawn once more the moment that window closes. Nothing else calls renderOsd while a picture
    ' plays, so the second half of this is the only thing that hides it - without it the draw at second five
    ' is left on screen for the rest of the tune.
    osdUp = not m.guideVisible and (m.osdUntil > localSeconds() or m.paused or m.buffering)
    if osdUp or m.osdShown then renderOsd()
    m.osdShown = osdUp
    catch e
        timerFailed("tick", e)
    end try
end sub
