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
    m.tunePending = false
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

' A request whose answer nothing waits on: a channel stop, a place written, a scan started.
sub netFire(method as string, path as string, body as string)
    netFetch([{ name: "fire", method: method, path: path, body: body }], "ignore", invalid)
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
    task.control = "RUN"
end sub

sub onNetResult()
    task = m.netTask
    job = m.netCurrent
    m.netTask = invalid
    m.netCurrent = invalid
    m.netBusy = false
    answers = {}
    if task <> invalid then
        res = task.result
        if res <> invalid then answers = fieldOf(res, "answers", {})
    end if
    if job <> invalid then netDispatch(job.done, answers, job.ctx)
    netPump()
end sub

' The answer for one job, or an empty { ok:false } so a handler can always read one.
function netAnswer(answers as object, name as string) as object
    if answers = invalid then return { ok: false, error: "no answer", code: 0 }
    a = fieldOf(answers, name, invalid)
    if a = invalid then return { ok: false, error: "no answer", code: 0 }
    return a
end function

' One switch over the done names; each handler lives on the surface that asked for the data.
sub netDispatch(name as string, answers as object, ctx as object)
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
    if name = "sheet" then onNetSheet(answers, ctx) : return
    if name = "airing" then onNetAiring(answers, ctx) : return
    if name = "skip" then onNetSkip(answers, ctx) : return
end sub

' Leave one channel, for this viewer only: /live/:id/stop reads no body (src/server.js:806), so the POST
' carries an empty JSON object. The URL is built by api.brs, so no caller can post to a URL without the key.
sub apiStop(channelId as dynamic)
    if apiBase() = "" then return
    netFire("POST", apiPath("stop", channelId) + "?v=" + apiViewer(), "{}")
end sub

' A place in one file: the same route the browser and the TV app use, so a film started on the Roku resumes
' in the browser (public/app.js:645-663). Fire-and-forget - the ten-second cadence does not wait on it.
sub apiSavePlace(viewer as string, itemId as dynamic, position as dynamic, duration as dynamic)
    body = "{"
    body = body + Chr(34) + "viewer" + Chr(34) + ":" + Chr(34) + viewer + Chr(34)
    body = body + Chr(44) + Chr(34) + "item" + Chr(34) + ":" + Int(itemId).ToStr()
    body = body + Chr(44) + Chr(34) + "position" + Chr(34) + ":" + Int(position).ToStr()
    if duration > 0 then body = body + Chr(44) + Chr(34) + "duration" + Chr(34) + ":" + Int(duration).ToStr()
    body = body + "}"
    netFire("POST", apiPath("place", 0), body)
end sub
