' One file from the library while it is on screen - android/.../Vod.kt, ported.
'
' A channel and a file keep two different clocks: a channel is live and stopping it asks the server to
' shut an encoder down, while a file has a length and is served straight off the disk, so the node's own
' position is the film's. The place is written every ten seconds and on leaving, which is what lets a film
' started here resume in the browser (public/app.js:645-663).
'
' The file is the one route this channel plays: /vod/:id/file answers a content-length and a Range, and
' the node opens it at an offset and seeks with them. The pipe the verdict's other two rungs name is not
' played at all (api.brs), which is why a film has no `base` - its position is the player's own.

sub vodInit()
    m.playingVod = invalid
    m.lastReport = 0
end sub

' What to tell the player the file is, from what the server said it is: Roku picks a demuxer from
' `streamFormat` before it reads a byte and sniffs nothing behind a name it does not know, so the
' container the verdict named is mapped to the one name Roku uses for it. MP4 and its two near neighbours
' are all `mp4`; a Matroska or a transport stream is its own extension.
function vodStreamFormat(container as string) as string
    c = LCase(container.Trim())
    if c = "mp4" or c = "m4v" or c = "mov" then return "mp4"
    return c
end function

' Play one file. Every rung plays the file rather than the pipe, so what the viewer gets does not depend
' on the rung: the container is handed to the node and the node decides whether it can decode it.
sub vodPlay(itemId as dynamic, from as dynamic, duration as dynamic, title as string, container as string)
    id = Int(itemId)
    if id <= 0 or apiBase() = "" then return
    if m.playingId > 0 then
        apiStop(m.playingId)
        m.playingId = 0
    end if
    at = Int(from)
    if at < 0 then at = 0
    content = CreateObject("roSGNode", "ContentNode")
    content.url = apiVodFileUrl(id)
    content.streamFormat = vodStreamFormat(container)
    ' Where the film resumes is the node's own start offset: a seek written in the same breath as
    ' control="play" lands on a node that is not playing yet and is dropped, which is how every resume
    ' began at 0 while the place it wrote back said otherwise.
    content.playStart = at
    m.playingVod = { item: id, title: title, container: container, duration: Int(duration) }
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
    ' A film is the whole screen and the guide is not in the way of it, so it takes the full-screen node
    ' through the same two helpers a channel does - content is set in one place, and the preview node lets
    ' go of whatever it was holding.
    playerClear("preview")
    playerClear("video")
    playerStart("video", content)
    render()
end sub

' Where the viewer is in the film: the player's own clock, because the file is the whole film.
function vodPosition() as dynamic
    v = m.playingVod
    if v = invalid then return 0
    at = Int(m.video.position)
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

' Stop the file and drop its source; the place is written before the source goes.
sub vodStop()
    v = m.playingVod
    if v = invalid then return
    vodReport()
    m.playingVod = invalid
    playerClear("video")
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
