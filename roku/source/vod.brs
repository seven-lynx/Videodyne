' One file from the library while it is on screen - android/.../Vod.kt, ported.
'
' A channel and a file keep two different clocks: a channel is live and stopping it asks the server to
' shut an encoder down, while a file has a length and is served straight off the disk, so the node's own
' position is the film's. The place is written every ten seconds and on leaving, which is what lets a film
' started here resume in the browser (public/app.js:650-668).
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
    ' A film is the whole screen and the guide is not in the way of it, so it opens through the same pair a
    ' channel does: the node is configured while it holds nothing, then given its source.
    playerShut()
    url = vodStreamUrl(m.playingVod, at)
    format = vodStreamFormatOf(m.playingVod)
    ' The HLS door takes the place in its own query; a file takes it as the node's playStart.
    startAt = at
    if format = "hls" then startAt = 0
    playerOpen(url, format, startAt)
    render()
end sub

' Is a track chosen for the film on screen? -1 audio is the file's own default and "off" is no burned
' subtitle, which is the state every film has over /file; anything else is a choice the file route
' cannot honour and the HLS door can (src/vod.js: startHls).
function vodTrackChosen() as boolean
    return m.vodAudio >= 0 or m.vodSubs <> "off"
end function

' What the picture is opened through: the file itself when nothing is chosen, because that is the route
' this channel plays every day, and the HLS door with the audio and subtitle the viewer picked when
' something is. One function for the first open and every re-open, so the two cannot disagree.
function vodStreamUrl(v as object, at as dynamic) as string
    if v = invalid then return ""
    if not vodTrackChosen() then return apiVodFileUrl(v.item)
    return apiVodHlsUrl(v.item, at, m.vodAudio, m.vodSubs)
end function

' The name the node is told the stream is. A chosen track comes back as HLS/fMP4, not as the file's own
' container, and the node picks its demuxer from this name before it reads a byte.
function vodStreamFormatOf(v as object) as string
    if v = invalid then return ""
    if vodTrackChosen() then return "hls"
    return vodStreamFormat(v.container)
end function

' Applying a choice from the menu: the same place in the file, opened again through the door that
' carries the track. Reopening is what a changed audio or subtitle track costs on a player with one
' video node.
sub vodTrackApply()
    v = m.playingVod
    if v = invalid then return
    at = vodPosition()
    m.vodMenu = invalid
    if apiBase() = "" then return
    url = vodStreamUrl(v, at)
    format = vodStreamFormatOf(v)
    startAt = at
    if format = "hls" then startAt = 0
    playerShut()
    playerOpen(url, format, startAt)
    m.buffering = true
    m.lastReport = at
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
    playerShut()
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
