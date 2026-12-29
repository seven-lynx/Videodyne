import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `docs/API.md` says JSON answers "over about 1.4 KB" are gzipped. That 1.4 is the gzip threshold in
// `src/server.js`, and until now it was a literal inline in the onSend hook: change the literal and the
// sentence keeps saying 1.4 KB while every case stays green. That is the `claim` class - a typed machine
// number with nothing holding it - and it is the same shape `doc-anchors.test.js` holds a `file:N` to,
// only the number is a size rather than a line. So the threshold is a named constant and this case reads
// both files as text and fails when the sentence no longer names the constant's value.

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** The threshold, read from `server.js` itself: the module binds a port and opens a database at import,
 *  so a case that imported it would start a server. The named constant is the contract, and the file is
 *  read the way the anchor case reads every module. */
function threshold() {
  const m = /const GZIP_MIN_BYTES\s*=\s*(\d+)/.exec(read('src/server.js'));
  assert.ok(m, 'src/server.js no longer declares const GZIP_MIN_BYTES = <bytes>');
  return Number(m[1]);
}

/** The sentence in API.md that states the threshold, and the KB figure it types. */
function stated() {
  const m = /JSON answers over ([\d.]+) ?KB are gzipped/.exec(read('docs/API.md'));
  assert.ok(m, 'docs/API.md no longer states the gzip threshold as "JSON answers over <n> KB are gzipped"');
  return Number(m[1]);
}

test('the gzip threshold API.md names is the one server.js sets', () => {
  const bytes = threshold();
  const kb = stated();
  // 1400 bytes is 1.4 KB at the one-decimal figure the sentence types; a threshold moved to 2048 and a
  // sentence left at 1.4 must fail, which is the whole point of folding it to the constant.
  assert.equal(kb, Number((bytes / 1000).toFixed(1)),
    `docs/API.md says ${kb} KB but src/server.js gzips above ${bytes} bytes (${(bytes / 1000).toFixed(1)} KB)`);
});

test('the hook uses the named constant, not a second literal', () => {
  const body = read('src/server.js');
  // A second `payload.length < 1400` beside a `GZIP_MIN_BYTES` would leave the doc folding to a constant
  // the hook does not read, which is the same drift wearing a name.
  const hits = body.match(/payload\.length\s*<\s*(\d+|GZIP_MIN_BYTES)/g) || [];
  assert.deepEqual(hits, ['payload.length < GZIP_MIN_BYTES'],
    'the onSend gzip hook must compare payload.length against GZIP_MIN_BYTES and no other literal');
});
