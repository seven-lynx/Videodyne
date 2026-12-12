import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import tlsDoor from '../desktop/tls.js';

// #259: the window can serve the HTTPS listener its own server reads, so the shell is what decides
// whether there is a pair to hand over. `src/tls.js` stops the server when the pair is wrong, which
// makes the one rule here worth pinning: the shell never hands over a pair it cannot read, and it says
// which file is missing when it does not. No certificate is created, no port is bound, nothing is signed.

const profileDir = path.join(path.parse(process.cwd()).root, 'profile');
const certPath = path.join(profileDir, 'tls', 'cert.pem');
const keyPath = path.join(profileDir, 'tls', 'key.pem');

test('a profile that never answered is off, with the pair in the folder the docs already name', () => {
  const p = tlsDoor.profile({}, profileDir);
  assert.equal(p.on, false);
  assert.equal(p.cert, certPath);
  assert.equal(p.key, keyPath);
  assert.equal(p.port, 8443, 'the port src/config.js:151 defaults to');
});

test('a stored value that cannot be what it claims falls back instead of being trusted', () => {
  const p = tlsDoor.profile({ on: 'yes', cert: 42, key: '   ', port: 'lots' }, profileDir);
  assert.equal(p.on, false, 'only a real true turns the switch on');
  assert.equal(p.cert, certPath, 'a number is not a path');
  assert.equal(p.key, keyPath, 'a blank path is an absent one');
  assert.equal(p.port, 8443);
  assert.equal(tlsDoor.profile({ on: true, port: 9443 }, profileDir).port, 9443);
  assert.equal(tlsDoor.profile({ on: true, port: 70000 }, profileDir).port, 8443, 'outside 1-65535');
});

test('the switch off hands over nothing, whatever the files say', () => {
  const planned = tlsDoor.plan(tlsDoor.profile({ on: false }, profileDir), { readable: () => true });
  assert.equal(planned.pass, null);
  assert.equal(planned.reason, 'off');
});

test('both files readable is the three values the server reads, and nothing of their contents', () => {
  const p = tlsDoor.profile({ on: true, port: 9443 }, profileDir);
  const planned = tlsDoor.plan(p, { readable: (file) => file.startsWith(path.join(profileDir, 'tls')) });
  assert.deepEqual(planned.pass, { cert: certPath, key: keyPath, port: 9443 });
  assert.equal(planned.reason, '');
});

test('one file missing keeps the switch off and names the file it looked for', () => {
  const p = tlsDoor.profile({ on: true }, profileDir);
  const noKey = tlsDoor.plan(p, { readable: (file) => file === certPath });
  assert.equal(noKey.pass, null);
  assert.ok(noKey.reason.includes('key'), 'the reason names the half that is missing');
  assert.ok(noKey.reason.includes(keyPath), 'and where it looked');
  const none = tlsDoor.plan(p, { readable: () => false });
  assert.ok(none.reason.includes(certPath) && none.reason.includes(keyPath), 'both paths, not one of them');
});

test('the snapshot keeps the wish and the listener apart, so the page can say which is which', () => {
  const p = tlsDoor.profile({ on: true }, profileDir);
  const ok = tlsDoor.snapshot(p, tlsDoor.plan(p, { readable: () => true }));
  assert.equal(ok.on, true);
  assert.equal(ok.requested, true);
  assert.deepEqual([ok.cert, ok.key, ok.port], [certPath, keyPath, 8443]);
  const missing = tlsDoor.snapshot(p, tlsDoor.plan(p, { readable: () => false }));
  assert.equal(missing.on, false, 'asked for, not served');
  assert.equal(missing.requested, true);
  assert.ok(missing.reason);
});
