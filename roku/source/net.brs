' The render-side half of the network. Roku allows roUrlTransfer only on the main and task threads, and
' every script a component attaches (init, key handlers, dialog observers) runs on the render thread, so
' the transfer cannot be made here. Instead each request is queued and handed to one NetTask, which runs it
' on a task thread and hands the answers back; this file turns those answers into the handler calls the
' surfaces already expect.
'
' One request is in flight at a time, which is why one observer is enough and why two screens cannot race:
' the queue keeps them in order and the handler runs when its own answer arrives.

sub netInit()
    m.netQueue = []
    m.netBusy = false
    m.netTask = invalid
    m.netCurrent = invalid
    m.airingPending = false
    m.startPending = false
end sub

' Queue a batch of jobs, then run done(answers, ctx) once every job has an answer. A job is
' { name, method, path, body } for a server route, or { name, probe: <base> } for the open health route at
' an address that is not stored yet.
sub netFetch(jobs as object, done as string, ctx as object)
    if m.netQueue = invalid then m.netQueue = []
    m.netQueue.Push({ jobs: jobs, done: done, ctx: ctx })
    netPump()
end sub

sub netGet(name as string, path as string, done as string, ctx as object)
    netFetch([{ name: name, method: "GET", path: path, body: "" }], done, ctx)
end sub

sub netPost(name as string, path as string, body as string, done as string, ctx as object)
    netFetch([{ name: name, method: "POST", path: path, body: body }], done, ctx)
end sub

sub netPut(name as string, path as string, body as string, done as string, ctx as object)
    netFetch([{ name: name, method: "PUT", path: path, body: body }], done, ctx)
end sub

' A request whose answer nothing waits on: a channel stop, a place written, a scan started, and the live
' hold a pause sends. None of them is read, and the hold's answer is an HLS playlist rather than JSON - a
' job of `raw` is answered without the JSON reader, which is the runtime error the 2026-12-29 proof caught
' at api.brs:276 on every pause of a live channel.
sub netFire(method as string, path as string, body as string)
    netFetch([{ name: "fire", method: method, path: path, body: body, raw: true }], "ignore", invalid)
end sub

sub netPump()
    if m.netBusy = true then return
    if m.netQueue = invalid or m.netQueue.Count() = 0 then return
    job = m.netQueue.Shift()
    task = CreateObject("roSGNode", "NetTask")
    if task = invalid then
        netDispatch(job.done, {}, job.ctx)
        netPump()
        return
    end if
    task.request = { jobs: job.jobs }
    m.netTask = task
    m.netCurrent = job
    m.netBusy = true
    task.observeField("result", "onNetResult")
    ' The one guard against a task that dies without setting its result: the queue would otherwise wait on
    ' that surface for the rest of the session, which is a screen that never changes again. The timer is
    ' longer than the largest batch's own worst case - three transfers at a minute each in api.brs - so it
    ' only ever fires for a thread that is gone.
    if m.netWatch <> invalid then
        m.netWatch.control = "stop"
        m.netWatch.control = "start"
    end if
    task.control = "RUN"
end sub

sub onNetResult()
    task = m.netTask
    job = m.netCurrent
    m.netTask = invalid
    m.netCurrent = invalid
    m.netBusy = false
    if m.netWatch <> invalid then m.netWatch.control = "stop"
    answers = {}
    if task <> invalid then
        res = task.result
        if res <> invalid then answers = fieldOf(res, "answers", {})
    end if
    if job = invalid then
        netPump()
        return
    end if
    try
        netSayAnswers(textOf(fieldOf(job, "done", "")), answers)
        netDispatch(job.done, answers, job.ctx)
    catch e
        timerFailed("net", e)
    end try
    netPump()
end sub

' A task that never came back. Nothing else can see it - there is no result to observe - so the queue is
' moved on and the screen says so, instead of keeping the last frame it painted for good.
sub onNetWatch()
    if m.netBusy = false then return
    try
        job = m.netCurrent
        m.netBusy = false
        m.netTask = invalid
        m.netCurrent = invalid
        surface = "guide"
        if job <> invalid then surface = textOf(fieldOf(job, "done", "guide"))
        m.statusText = "The " + surface + " request never came back. Check the server, then press OK for Settings."
        print "VIDEODYNE net: the " + surface + " request never came back"
        render()
    catch e
        timerFailed("watch", e)
    end try
    netPump()
end sub

' What a batch answered, on the dev console, and only where an answer is not ok: a reason is what the next
' reader needs and the screen can only show one of them. Never a URL - a URL here carries the key - so this
' prints the surface, the job's own name, its code and the reason the server or the transfer gave.
sub netSayAnswers(name as string, answers as object)
    if type(answers) <> "roAssociativeArray" then
        print "VIDEODYNE net: " + name + " answered nothing"
        return
    end if
    for each part in answers
        a = answers[part]
        if type(a) = "roAssociativeArray" and a.ok <> true then
            print "VIDEODYNE net: " + name + "/" + part + " (" + textOf(fieldOf(a, "code", 0)) + "): " + textOf(fieldOf(a, "error", ""))
        end if
    end for
end sub

' The dev console's copy of a handler that threw, whole: the surface and every entry of what BrightScript
' threw, which is where the stack is. A request path and the access key are built in api.brs and never
' travel through here, so this prints nothing a viewer could not read on the screen.
sub netReport(name as string, e as dynamic)
    print "VIDEODYNE net failed in " + name + ": " + textOf(fieldOf(e, "message", ""))
    if type(e) <> "roAssociativeArray" then return
    for each part in e
        print "  " + part + ": " + textOf(e[part])
    end for
end sub

' The answer for one job, or an empty { ok:false } so a handler can always read one.
function netAnswer(answers as object, name as string) as object
    if answers = invalid then return { ok: false, error: "no answer", code: 0 }
    a = fieldOf(answers, name, invalid)
    if a = invalid then return { ok: false, error: "no answer", code: 0 }
    return a
end function

' A handler's own throw is caught here, and only here: a guide that threw while it painted used to abandon
' the paint silently, leaving whatever was on screen - which is how a sentence about a server that was
' connected stayed on it. The reason reaches the status line through the same errorText() the boot uses,
' and the whole stack reaches the dev console.
sub netDispatch(name as string, answers as object, ctx as object)
    try
        netHandoff(name, answers, ctx)
    catch e
        m.statusText = "The " + name + " answer could not be shown: " + errorText(e)
        netReport(name, e)
        render()
    end try
end sub

' One switch over the done names; each handler lives on the surface that asked for the data.
sub netHandoff(name as string, answers as object, ctx as object)
    if name = "guide" then onNetGuide(answers, ctx) : return
    if name = "guideDetail" then onNetGuideDetail(answers, ctx) : return
    if name = "settings" then onNetSettings(answers, ctx) : return
    if name = "settingsSave" then onNetSettingsSave(answers, ctx) : return
    if name = "scan" then onNetScan(answers, ctx) : return
    if name = "address" then onNetAddress(answers, ctx) : return
    if name = "pairStatus" then onNetPairStatus(answers, ctx) : return
    if name = "pair" then onNetPair(answers, ctx) : return
    if name = "reconnect" then onNetReconnect(answers, ctx) : return
    if name = "rails" then onNetRails(answers, ctx) : return
    if name = "grid" then onNetGrid(answers, ctx) : return
    if name = "detail" then onNetDetail(answers, ctx) : return
    if name = "series" then onNetSeries(answers, ctx) : return
    if name = "watchSave" then onNetWatchSave(answers, ctx) : return
    if name = "sheet" then onNetSheet(answers, ctx) : return
    if name = "airing" then onNetAiring(answers, ctx) : return
    if name = "skip" then onNetSkip(answers, ctx) : return
    if name = "next" then onNetNext(answers, ctx) : return
    if name = "upNextPlay" then onNetUpNextPlay(answers, ctx) : return
    if name = "vodTracks" then onNetVodTracks(answers, ctx) : return
end sub

' Leave one channel, for this viewer only: /live/:id/stop reads no body (src/server.js:812), so the POST
' carries an empty JSON object. The URL is built by api.brs, so no caller can post to a URL without the key.
sub apiStop(channelId as dynamic)
    if apiBase() = "" then return
    netFire("POST", apiPath("stop", channelId) + "?v=" + apiViewer(), "{}")
end sub

' A place in one file: the same route the browser and the TV app use, so a film started on the Roku resumes
' in the browser (public/app.js:650-668). Fire-and-forget - the ten-second cadence does not wait on it.
sub apiSavePlace(viewer as string, itemId as dynamic, position as dynamic, duration as dynamic)
    body = "{"
    body = body + Chr(34) + "viewer" + Chr(34) + ":" + Chr(34) + viewer + Chr(34)
    body = body + Chr(44) + Chr(34) + "item" + Chr(34) + ":" + Int(itemId).ToStr()
    body = body + Chr(44) + Chr(34) + "position" + Chr(34) + ":" + Int(position).ToStr()
    if duration > 0 then body = body + Chr(44) + Chr(34) + "duration" + Chr(34) + ":" + Int(duration).ToStr()
    body = body + "}"
    netFire("POST", apiPath("place", 0), body)
end sub
