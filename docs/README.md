# Documentation

One page to find the right document. Everything here describes the code in this repository, and
where a document makes a claim about behavior it names the file and line so the claim can be
checked rather than believed.

## Start here, by question

| I want to… | Read |
|---|---|
| install it, add libraries and watch something | [FEATURES.md](FEATURES.md) — every user-visible feature, by area |
| read the whole walkthrough, from install to troubleshooting | [user-guide.md](user-guide.md) - the human guide, section by section |
| watch it when I'm not at home | [REMOTE.md](REMOTE.md) — the bind, five routes, what each one exposes, and the phone |
| watch it from outside for the first time | [CONNECT.md](CONNECT.md) — the same journey as ten numbered steps, for a reader who has never forwarded a port |
| understand how the code fits together | [ARCHITECTURE.md](ARCHITECTURE.md) — the process, the module graph, startup, the channel lifecycle |
| know what the database holds | [DATA-MODEL.md](DATA-MODEL.md) — every table, column and invariant |
| know what a channel is called, and why | [CHANNELS.md](CHANNELS.md) — the roster: every network, its channels, the eras and the catch-alls |
| know what art the fictional brands wear, and how it is made | [network-art.md](network-art.md) - the shared visual direction and one prompt row per roster stem |
| review the shipped marks, or record owner sign-off | [network-art-review.md](network-art-review.md) - the per-stem keep/redo verdict and the owner sign-off line |
| know what a first run airs, and on what license | [STARTER.md](STARTER.md) — the starter packs, their bases, and the tool that proves each row |
| know what the advert packs hold, and what each one rests on | [ADPACKS.md](ADPACKS.md) — the decade packs, their bases, how a spot streams, and the tool that keeps them real |
| change a switch in the UI, or find out what it does | [SETTINGS.md](SETTINGS.md) — all 36 settings, their ranges and their effect |
| know what a paid plan could charge for, and how licensing could work | [PAID-PLANS.md](PAID-PLANS.md) — pricing, merchant-of-record, relay egress and signed-key options |
| know why a particular program is on now | [SCHEDULE.md](SCHEDULE.md) — the horizon, the picking rules, ad breaks, dayparting, closedown |
| set a deploy-time option or size the container | [ENVIRONMENT.md](ENVIRONMENT.md) — every environment variable and the container's facts |
| see what ffmpeg is told to do, and what a failure looks like | [BROADCAST.md](BROADCAST.md) — segments, filtergraphs, the pause window, the log lines |
| find out how a file becomes a channel item | [SCANNING.md](SCANNING.md) — the 13 library types, NFO fields, probe retries, removals, media servers |
| work on the web UI, the TV apps or the desktop shell | [CLIENTS.md](CLIENTS.md) — what each client can do and the routes it calls |
| use the command-line tools, or move them | [TOOLS.md](TOOLS.md) — the five scripts, and the two the server imports |
| fix something at 9pm | [OPERATIONS.md](OPERATIONS.md) — status fields, log lines, symptom → cause → action, backup |
| change the code | [DEVELOPMENT.md](DEVELOPMENT.md) — run it, test it, and the checklists for a route, a setting, a library type or a module |
| change the name, the palette or a brand asset | [BRAND.md](BRAND.md) — the identity in one file, the one command that regenerates a copy, and where the attribution lives |
| be sure what a word means | [GLOSSARY.md](GLOSSARY.md) — program, block, segment, reel, ident, promo, horizon |
| script it or build a client | [API.md](API.md) — every route, payload and authentication rule |
| know how it compares with other tools, upstream included | [COMPARISON.md](COMPARISON.md) — six programs, what each is for, and where it is ahead |
| know what this fork changed, and what it offered back before the upstream lane closed | [UPSTREAM.md](UPSTREAM.md) |
| know what is stored locally and which outbound requests the app can make | [PRIVACY.md](PRIVACY.md) |
| know which third-party packages ship and under which license | [THIRD-PARTY.md](../THIRD-PARTY.md) - the generated dependency list |
| know which source commit changed what, and why | [commit-log.md](commit-log.md) - the tracked log of source commits, with the step or kind each one is attributed to |
| know who this is for and what it promises them | [PRODUCT.md](PRODUCT.md) - the product brief: the user, the problem, the non-goals, the data and interfaces, the risks, and what done means |
| know what a release includes and what it leaves out | [RELEASE.md](RELEASE.md) - the release scope and non-goals |
| see what changed for me, release by release | [CHANGELOG.md](../CHANGELOG.md) — every notable change, newest first |

## Reading orders

- **New user** — the top of the README, then `FEATURES.md` for the area you care about. Nothing else
  is needed to run it.
- **Operator** — `FEATURES.md` §Performance and §Reliability, then the README's configuration table.
- **Contributor** — `API.md` for the contract, `COMPARISON.md` for the shape of the product, and
  `UPSTREAM.md` for the archive of what diverged from upstream.

## Conventions

- This directory is the tracked documentation. Plans, audits and working notes are local-only and
  never cited from here.
- A document answers one question. If two documents answer the same question, one of them is wrong.
- Documents are written without the product's name where a sentence allows it, so a rename does not
  invalidate them.
- Two of these files are checked by the test suite: `API.md` against the routes the server registers
  (`test/api-docs.test.js`), and this index against the directory it lists
  (`test/docs-index.test.js`). A document that is not linked here fails `npm test`.
