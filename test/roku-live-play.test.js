import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The 2026-12-29 evidence at `.touchstone/evidence/2026-12-29-roku-live-60/roku-console.log` caught this on
// every pause of a live channel:
//
//   BRIGHTSCRIPT: ERROR: ParseJSON: Unknown identifier '#EXTM3U ... #E: pkg:/source/api.brs(276)
//
// A press of Play paused the picture, `playerTogglePause` fired the live hold to keep the channel alive
// (`player.brs`, `netFire`), and the hold's answer - an HLS playlist - went through the JSON reader that
// every GET in the channel is answered with. The request was the right one; the reader was not.
//
// This is a source gate, the way `roku-client.test.js` reads the channel: nothing in `npm test` runs
// BrightScript, and the harness in `roku-brs.mjs` holds arithmetic, not `ParseJson`. What it can hold is
// the shape the fix depends on - a job of `raw` that never reaches `ParseJson`, and the hold that uses it.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, 'roku', p), 'utf8');

/** One function body, from its `function`/`sub` line to its matching `end function`/`end sub`. */
function body(source, name) {
  const at = source.search(new RegExp(`^(function|sub) ${name}\\(`, 'm'));
  assert.ok(at >= 0, `${name} was not found`);
  const rest = source.slice(at);
  const end = rest.search(/^end (function|sub)$/m);
  assert.ok(end > 0, `${name} has no end`);
  return rest.slice(0, end);
}

test('a fire-and-forget job is answered without the JSON reader', () => {
  const api = read('source/api.brs');
  const raw = body(api, 'apiSendRaw');
  const json = body(api, 'apiSend');

  // the reader the proof caught is still the one a parsed answer goes through
  assert.match(json, /ParseJson\(/, 'apiSend no longer reads JSON, so this case would prove nothing');
  // and the raw one is the same request without it
  assert.doesNotMatch(raw, /ParseJson\(/, 'apiSendRaw parses a body it promises not to read');
  assert.match(raw, /apiReply\(/, 'apiSendRaw does not make the request');
  assert.match(raw, /apiUrl\(path\)/, 'apiSendRaw skips the one place a path is keyed');
});

test('the hold a pause fires is a raw job, and a raw job reaches apiSendRaw', () => {
  const net = read('source/net.brs');
  const fire = body(net, 'netFire');
  assert.match(fire, /raw: true/, 'netFire queues a job the JSON reader still parses');

  const task = read('source/net_task.brs');
  assert.match(task, /fieldOf\(job, "raw", false\) = true/,
    'NetTask does not look at the raw flag, so the flag would be a comment with a colon');
  const atRaw = task.indexOf('apiSendRaw(');
  const atPost = task.indexOf('apiPostJson(');
  assert.ok(atRaw > 0 && atPost > atRaw, 'the raw job is dispatched after the JSON ones');
});

test('the pause of a live channel is the request that was broken', () => {
  const player = read('source/player.brs');
  const toggle = body(player, 'playerTogglePause');
  assert.match(toggle, /netFire\("GET", apiPath\("live", m\.playingId\)/,
    'the live hold no longer goes through netFire, so it is not answered raw any more');
  assert.doesNotMatch(toggle, /apiGetJson\(|netGet\(/, 'the hold is fetched through the JSON reader again');
});

test('the package the next proof installs is newer than the box holds', () => {
  // The number moves in the release step, not with a feature, and a package at the number the box already
  // holds is declined (roku/README.md). The box held 46 on 2026-12-30, so 47 is the floor this file keeps.
  const manifest = read('manifest');
  const build = Number((manifest.match(/^build_version=(\d+)$/m) || [])[1]);
  assert.ok(build >= 47,
    `the manifest says build ${build}, which is not above the 46 the box holds, so a package would replace nothing`);
  assert.match(manifest, /^major_version=0$/m);
  assert.match(manifest, /^minor_version=2$/m);
  // a release build carries no developer flag; `bs_const=perf=true` turns the key-press instrument on
  assert.doesNotMatch(manifest, /^bs_const=/m, 'the manifest carries a bs_const line, so it is not a release build');
});
