import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import seed from '../desktop/seed.js';

// A build can carry the profile a first run would have written, so a window handed to someone opens the
// library instead of asking for an address. The rule that reads it lives in `desktop/seed.js`, which
// requires no `electron`, so it is driven here without a window - the seam desktop/wizard/rules.js uses.
const { NAME, seedPath, readSeed } = seed;
const file = (text) => ({ readFile: () => text });

test('a seed is the profile a first run writes: finished, remote, with the server it names', () => {
  assert.deepEqual(readSeed('s.json', file('{"server":"192.168.1.110:8420?key=ABC"}')), {
    setup: true, embedded: false, server: '192.168.1.110:8420?key=ABC',
  }, 'a finished remote profile is the wizard answer the seed stands in for');
});

test('a seed cannot set a preference the wizard never asks about', () => {
  const p = readSeed('s.json', file('{"server":"10.0.0.2:8420","lan":true,"browseRoots":["D:\\\\x"],"kiosk":true}'));
  assert.deepEqual(Object.keys(p).sort(), ['embedded', 'server', 'setup'],
    'the three keys a first run writes, and nothing else');
  assert.equal(p.embedded, false, 'a seeded profile reaches a server, it does not carry one');
});

test('an unreadable seed is no seed, so the first run is the first run it always was', () => {
  assert.equal(readSeed('s.json', file('not json')), null);
  assert.equal(readSeed('s.json', file('{}')), null, 'an address is what a seed is for');
  assert.equal(readSeed('s.json', file('{"server":"   "}')), null);
  assert.equal(readSeed('s.json', file('{"server":42}')), null, 'a number is not an address');
  assert.equal(readSeed('s.json', { readFile: () => { throw new Error('ENOENT'); } }), null,
    'a build without one is the normal case, not an error');
});

test('the address is trimmed, and the file sits beside main.js in the packed app', () => {
  assert.equal(readSeed('s.json', file('{"server":" 10.0.0.2:8420 "}')).server, '10.0.0.2:8420');
  assert.equal(path.basename(seedPath({ dir: path.join(process.cwd(), 'app') })), NAME);
  assert.equal(seedPath({ dir: process.cwd() }), path.join(process.cwd(), 'beta-seed.json'));
});
