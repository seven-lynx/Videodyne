# Commit log

The link between the tree and the plan set: every source commit since this file begins has a row
here, or in its plan's commit log, or in the master's section 7. A source commit no record names is
a change nobody can resume - the file, the step that produced it and the plan that still owns it
are all unreadable - so the plan gate reports it as a failure rather than a missing line.

Coverage begins at `d47b064`, the first squash-merge whose work the show recorded while no plan row
carried it. Every older commit is claimed by a plan's own commit log or by section 7, which the gate
still reads.

The rows are generated, never typed from memory: `plan_log.py` folds the show's `done` events, which
carry each landed sha, and the `* <segment>/<step>:` line a squash body names, into one row per
source commit. A commit neither of those attributes is printed and the generator exits 1 without
touching this file, because a claim nobody made is exactly what the rule exists to catch. Run it
before shipping, and commit the rows with the change; the newest commit is the one row still
missing, which is what the `--allow-head` exemption in the gate means. That exemption is true on the
base branch only: on a branch every base commit is claimed. The one commit a row cannot name is a
refill - one whose every touched path is this file - because its sha is made by the commit that
writes it; the generator and the gate exempt it and `test/commit-log.test.js` asserts the same.

A claim is one of `show: <segment>/<step>`, `plan: <key>` or `no plan: <kind>`, the last from the five
tokens section 7 defines. A row already here is kept verbatim by a refill, so a kind and a reason a
person wrote are never overwritten by a subject line.

The pre-push hook prints the row for each unclaimed commit, and its claim is read from the record rather
than left as a shape: a `done` event whose `landed` is a prefix of the commit's sha names that step, so
the printed row carries the real `show:` claim. A commit no landed step names prints
`no plan: fix-found` and a line saying to run `rundown status` - a kind the log accepts, never a
placeholder a person might paste.

| Commit | Date | Claim | What |
|---|---|---|---|
| `3e28e78` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs/commit-log: the rows for the starvation slice |
| `769d421` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs: the citations this branch's inserts moved point at their line again |
| `320d36b` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs(readme): the app icon points at the master the manifest names |
| `edb9c42` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs/commit-log: the rows for the starvation slice |
| `bb3a3c2` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(brand): the transparent icon is the master, not a copy beside one: the tooling and the proof |
| `02e819b` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(brand): the transparent icon is the master, not a copy beside one |
| `0f7f981` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs/commit-log: the rows for the starvation slice |
| `f1670f7` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | docs(settings): the YouTube height is a setting, and where it lives |
| `c34f9be` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(youtube): the ladder asks for the setting height, and takes the pair instead of refusing it |
| `27c645f` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(desktop): the app icon's background is transparent, and the .ico carries every size: the tooling and the proof |
| `197d2ea` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(desktop): the app icon's background is transparent, and the .ico carries every size |
| `8c9048b` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | feat(diagnostics): a starved encoder is named on the page, not in a log |
| `b2b3835` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(hls): the live window carries enough buffer to outlast a standstill |
| `cad685a` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(encoder): a starved encoder names itself, and its run is replaced |
| `096b67f` | 2027-01-02 | `show: 208-stream-skip-diagnosis/05-hold-the-edge-under-starvation` | fix(encoder): every encoder child, and the server, run at above normal |
