# Videodyne: the product brief

One page, and the product's own answers rather than a release's. A release states what it includes
(`docs/RELEASE.md`); this page states who the software is for and what it promises them.

User: one person who already owns a media library and a television, and wants a real guide to watch it from - not a category, and not a subscriber.
Problem: the library is a folder they scroll, so they never watch most of it, and choosing a film is the evening's work instead of the evening. The outcome test is whether they open the guide, tune a channel and stay there for an hour without choosing anything.
Appetite: owner to confirm. The product has been built continuously since the fork, so there is no fixed budget to state; a number here is the owner's to set.

## Non-goals

- A hosted service or an account - the software runs on hardware its user controls, and a server the
  project operates would be a different product with a different liability (`docs/RELEASE.md`).
- Telemetry, analytics or crash reporting - the value to the user is a private library stay private,
  and a signal nobody asked for is a cost paid in trust (`docs/PRIVACY.md`).
- Selling downloads, ad removal or a paid tier - nothing in the tree bills anyone, and a paid tier is a
  decision recorded as an input rather than a commitment (`docs/PAID-PLANS.md`).
- A store presence on any platform until a launch plan exists - the owner ruled on 2026-12-31 that the
  apps stay sideload-only, because a listing is a promise of support the project cannot staff.
- A general-purpose transcoder or a file organiser - the library readers and the encoder exist to put a
  channel on air, and a second job would spread the same effort thinner (`docs/COMPARISON.md`).

## Data

The entities, fields and invariants are `docs/DATA-MODEL.md`; retention, deletion and what leaves the
machine are `docs/PRIVACY.md`. The one fact this page adds: the owner of every record is the person
running the server, there is no second party to share it with, and deleting the config directory is
the complete deletion.

## Interfaces

The route list is `docs/API.md`. The three promises a third party depends on:

- req-1: when a client asks `GET /lineup.json`, the server MUST answer one entry per published channel with a number, a name and a stream URL, or an empty array - never an error for a library that holds nothing.
- req-2: when a player opens a live stream, the server MUST serve it from the current broadcast's HLS playlist within ten seconds of the tune, or close the request with a 404 that names the channel.
- req-3: when a key is required, every request MUST carry it in `x-videodyne-key` (or the legacy `x-wbtv-key`) and a request without one MUST be refused with 401 and no body describing the library.

## Risks

| Risk | Assumption | Impact if wrong | Cheapest test | Timebox |
|---|---|---|---|---|
| a channel stalls | A channel plays once it has started | The viewer leaves, because there is nothing else to watch | `test/roku-client.test.js` and the live-start step, which reproduce a stall from the log | one evening |
| a media server API moves | A media server's API stays what the scanner reads | An upgrade leaves the library empty | the mock-server cases under `test/` | one evening per reader |
| the keystore is one copy | The release keystore has one copy and it is safe | An installed Android copy can never be updated in place | the custody note the plan review asked for | one hour, owner needed |
| a device proof waits | A device proof can wait for the owner | A fix ships unverified on the surface it was written for | a scripted proof in the proof lab | one day per surface |

## Done

A story is done when its acceptance check passes on the surface it was written for - given the
library fixture, when the action is taken, then the picture plays and the state word reads what the
player is doing - and the shared Definition of Done holds: `npm test` green, a changelog line under
`[Unreleased]`, the doc that describes the behavior updated in the same commit, and a client change
proved on its own build.

## Verification

| Requirement | Test or command | Environment | Evidence |
|---|---|---|---|
| req-1 | `node --test test\lineup.test.js` | Node 24, no media | the suite's case for an empty library |
| req-2 | `node --test test\live-start.test.js` | Node 24 | the suite's live-start case |
| req-3 | `node --test test\auth.test.js` | Node 24 | the 401 case |
| the guide draws on a device | `node .videodyne-local\scripts\rundown.mjs status` for the surface's proof step | a device | the step's own `done` event |
| no outbound request outside the policy | `node --test test\privacy.test.js` | Node 24 | the outbound-request case |
| req-1 | `node --test test\lineup.test.js` | Node 24, no media | the suite's case for an empty library |
| req-2 | `node --test test\live-start.test.js` | Node 24 | the suite's live-start case |
| req-3 | `node --test test\auth.test.js` | Node 24 | the 401 case |
| the guide draws on a device | `node .videodyne-local\scripts\rundown.mjs status` for the surface's proof step | a device | the step's own `done` event |
| no outbound request outside the policy | `node --test test\privacy.test.js` | Node 24 | the outbound-request case |

## First slice

Already shipped, and this page does not re-create it: the thinnest path - a folder of films becomes a
channel, the channel plays in the web guide, and a phone on the network watches it too - ran long
before this page existed. The walking skeleton each new surface is still held to is the same one: a
client that can list the channels, start the picture, and say what it is doing.
