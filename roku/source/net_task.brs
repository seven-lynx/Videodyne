' The worker half of the network: this runs on a Task thread, which is one of the two contexts Roku allows
' roUrlTransfer in. A SceneGraph component's own scripts run on the render thread, where roUrlTransfer is a
' main/task-only component and CreateObject returns invalid - the dot-operator error this channel showed
' before any request could leave the box. So every request is handed here as a batch of jobs, the answers
' come back keyed by the job's name, and the scene reads them without knowing the order.
'
' Nothing in this file builds a URL, reads the registry or touches the screen: the path arrived already
' keyed by apiUrl() and the answer leaves as data. The transfer itself is api.brs's, unchanged, so the one
' place a ?key= is concatenated is still source/api.brs. A job that names a `url` is an address api.brs
' already built, answered whole with its code and body - the live probe, whose console line reports a
' refusal's own status and the body it carried.

sub init()
    m.top.functionName = "runJobs"
end sub

function runJobs() as void
    jobs = fieldOf(m.top.request, "jobs", [])
    answers = {}
    for each job in jobs
        name = textOf(fieldOf(job, "name", "job"))
        if fieldOf(job, "url", invalid) <> invalid then
            ' The live probe: one GET of an address api.brs already built, answered whole, because the
            ' status and the body of a refusal are both on the console line. The floor is the job's, in
            ' seconds - the server holds this request for up to 25 000 ms while a channel spins up
            ' (src/server.js:842), so apiReply()'s ten would call a cold channel an unanswered one.
            answers[name] = apiReplyWaits("GET", textOf(job.url), "", Int(fieldOf(job, "floor", 10)))
        else if fieldOf(job, "probe", invalid) <> invalid then
            answers[name] = apiProbe(textOf(job.probe))
        else
            method = textOf(fieldOf(job, "method", "GET"))
            path = textOf(fieldOf(job, "path", ""))
            body = textOf(fieldOf(job, "body", ""))
            if fieldOf(job, "raw", false) = true then
                ' A fire-and-forget request, whose answer is never read: the live hold answers a playlist,
                ' and the JSON reader is what logged "ParseJSON: Unknown identifier '#EXTM3U" (api.brs:276).
                answers[name] = apiSendRaw(method, path, body)
            else if method = "POST" then
                answers[name] = apiPostJson(path, body)
            else if method = "PUT" then
                answers[name] = apiPutJson(path, body)
            else if method = "DELETE" then
                ' The watchlist is the one route that removes by method, and a removal answered as a GET
                ' changes nothing while the screen says it did.
                answers[name] = apiSend("DELETE", path, "")
            else
                answers[name] = apiGetJson(path)
            end if
        end if
    end for
    m.top.result = { answers: answers }
end function
