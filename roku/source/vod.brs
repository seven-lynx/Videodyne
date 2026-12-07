' One file from the library while it is on screen - android/.../Vod.kt, ported.
'
' A channel and a file keep two different clocks: a channel is live and stopping it asks the server to
' shut an encoder down, while a file has a length, is served either straight off the disk (a `direct`
' verdict, which seeks with Range) or by a pipe that restarts at zero every time it is re-spawned
' (`remux`/`transcode`, asked to begin at `pos`). So `base` is the film's own offset, and its place is
' base + the player's clock. The place is written every ten seconds and on leaving, which is what lets a
' film started here resume in the browser (public/app.js:645-663).

sub vodInit()
    m.playingVod = invalid
    m.lastReport = 0
end sub

' Play one file. The server already picked the rung, so nothing here guesses at a container.
sub vodPlay(itemId as dynamic, from as dynamic, mode as string, duration as dynamic, title as string)
    id = Int(itemId)
    if id <= 0 or apiBase() = "" then return
    if m.playingId > 0 then
        apiStop(m.playingId)
        m.playingId = 0
    end if
    at = Int(from)
    if at < 0 then at = 0
    startAt = at
    content = CreateObject("roSGNode", "ContentNode")
    content.streamFormat = "mp4"
    content.url = apiVodUrl(id, mode, startAt)
    m.video.content = content
    m.video.control = "play"
    if mode = "direct" and at > 0 then m.video.seek = at
    base = 0
    if mode <> "direct" then base = startAt
    m.playingVod = { item: id, title: title, mode: mode, base: base, duration: Int(duration) }
    m.playingId = 0
    m.lastReport = at
    m.mode = "library"
    m.guideVisible = false
    m.paused = false
    m.pausedAt = 0
    m.behindSec = 0
    m.canSkip = false
    m.buffering = true
    m.statusText = ""
    m.osdUntil = localSeconds() + 5
    m.sheet = invalid
    render()
end sub

' Where the viewer is in the film: the offset the pipe started at plus the player's own clock.
function vodPosition() as dynamic
    v = m.playingVod
    if v = invalid then return 0
    at = Int(v.base) + Int(m.video.position)
    if at < 0 then at = 0
    return at
end function

function vodDuration() as dynamic
    v = m.playingVod
    if v = invalid then return 0
    if Int(v.duration) > 0 then return Int(v.duration)
    d = m.video.duration
    if d > 0 then return Int(d)
    return 0
end function

' A seek on a pipe is a new pipe: the server's stream is forward-only by design (src/vod.js:294-300).
sub vodSeekPipe(target as dynamic)
    v = m.playingVod
    if v = invalid then return
    at = Int(target)
    if at < 0 then at = 0
    duration = vodDuration()
    if duration > 0 and at > duration - 5 then at = duration - 5
    if at < 0 then at = 0
    content = CreateObject("roSGNode", "ContentNode")
    content.streamFormat = "mp4"
    content.url = apiVodUrl(v.item, v.mode, at)
    m.video.content = content
    m.video.control = "play"
    m.playingVod = { item: v.item, title: v.title, mode: v.mode, base: at, duration: v.duration }
    m.lastReport = at
end sub

' Stop the file and drop its source; the place is written before the source goes.
sub vodStop()
    v = m.playingVod
    if v = invalid then return
    vodReport()
    m.playingVod = invalid
    m.video.control = "stop"
    m.video.content = invalid
    m.buffering = false
    m.paused = false
    m.behindSec = 0
    m.osdUntil = 0
end sub

' The ten-second cadence the web client keeps, so the two agree about where the viewer is.
sub vodReport()
    v = m.playingVod
    if v = invalid then return
    at = vodPosition()
    if at - m.lastReport < 10 and at > 0 then return
    m.lastReport = at
    if apiBase() = "" then return
    apiSavePlace(apiViewer(), v.item, at, vodDuration())
end sub

' Under five seconds is the beginning and less than five from the end is the end: resuming either is a
' stop dressed up as a button (VodRules.resumable).
function vodResumable(position as dynamic, duration as dynamic) as boolean
    here = Int(position)
    dur = Int(duration)
    if here < 5 then return false
    if dur > 0 and dur - here < 5 then return false
    return true
end function

function vodResumeAt(position as dynamic, duration as dynamic) as dynamic
    if vodResumable(position, duration) then return Int(position)
    return 0
end function

function vodResumeLabel(position as dynamic, duration as dynamic) as string
    if vodResumable(position, duration) then return "Resume at " + durText(position)
    return "Play from beginning"
end function

' How full a resume bar is, 0..1, and 0 when nothing knows the length.
function vodFraction(position as dynamic, duration as dynamic) as dynamic
    dur = Int(duration)
    here = Int(position)
    if dur <= 0 or here <= 0 then return 0
    f = here / dur
    if f > 1 then f = 1
    return f
end function
