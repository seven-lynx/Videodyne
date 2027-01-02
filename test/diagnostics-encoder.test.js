// The encoder's speed on the page a person opens when a channel will not play.
//
// The owner's stream skipped while the CPU was saturated, and nothing on any screen said why: the encoder's own
// progress line carried the answer and only the log had it. `src/server.js` binds a port at import and
// `public/app.js` reads a document, so both ends are read as text, the way `test/scan-report.test.js` reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every channel on air publishes its encoder speed and verdict', () => {
  const src = read('src/server.js');
  assert.match(src, /encoder: b\.encoderState\?\.\(\)/, '/api/status carries no encoder row for a channel');
  const b = read('src/broadcaster.js');
  assert.match(b, /encoderState\(\) \{/, 'the broadcaster has no state to publish');
  assert.match(b, /return \{ \.\.\.s, behind: !!s\.behind, lastSlow: this\.lastSlow \|\| 0 \}/, 'the row drops the verdict');
});

test('Diagnostics renders the rate, the worst rate and the time behind', () => {
  const web = read('public/app.js');
  assert.match(web, /row\('Encoder speed'/, 'the Diagnostics tab has no encoder speed row');
  assert.match(web, /e\.behindSeconds/, 'the row does not say how long the encoder has been behind');
  assert.match(web, /behind \? 'err'|\.some\(\(c\) => c\.encoder && c\.encoder\.behind\) \? 'err'/, 'a starved encoder is not marked on the page');
});
