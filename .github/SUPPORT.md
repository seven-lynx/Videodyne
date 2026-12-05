# Support

Videodyne is built and looked after by one person, so the fastest answer is usually already written
down. These are the routes, in the order they tend to work.

## Read it

- [docs/README.md](../docs/README.md) is one page pointing at everything else by question: the
  settings, the environment knobs, the schedule, the broadcast pipeline, and a symptom to cause to
  action table in [docs/OPERATIONS.md](../docs/OPERATIONS.md).
- The [README](../README.md) answers the common ones under
  [Troubleshooting](../README.md#troubleshooting) and [FAQ](../README.md#faq): it is free, it needs
  no GPU, several people can watch at once, where the adverts come from, and what it does to your
  files (nothing - the media mount is read-only).
- **Setup > Diagnostics** says which optional binary is missing, rather than leaving a channel
  quietly degraded; the same page installs it.

## Ask, or report

- A bug or an idea goes in [an issue](https://github.com/seven-lynx/Videodyne/issues/new/choose).
  The two templates ask for what makes it answerable in one round.
- Send the output of `http://<server>:8420/api/status` and the end of the log: `docker logs videodyne`
  when it runs in a container, `server.log` in the profile folder when it runs in the desktop app.
- A security problem is **not** a public issue: the **Security** tab of the repository, then **Report
  a vulnerability**, is the private route, and [SECURITY.md](../SECURITY.md) says what to include.
- Changing something rather than reporting it? [CONTRIBUTING.md](../CONTRIBUTING.md) has the local run
  and what a pull request should carry.

## What is not a support channel

The **Buy Me a Coffee** button pays for development time; it does not reach an inbox, and a question
sent there is a question nobody answers. Support is the documentation above and the issue tracker.
