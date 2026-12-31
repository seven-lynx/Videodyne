import test from 'node:test';
import assert from 'node:assert/strict';
import address from '../desktop/address.js';

// The server holds two doors and `new URL` gives a name typed with no port the scheme's default instead -
// 443 for `https://`, 80 for a typed `http://` - so the desktop app said "Could not reach that address" for
// an address the phone could reach. Measured 2026-12-31, `https://videodyne.roamtheweb.app:8443/` answers 200
// and `:443` resets the connection. `desktop/address.js` is the rule, so it is proved without a window.

test('a bare name tries the TLS door, then the plain one, then the scheme default', () => {
  assert.deepEqual(address.tries('videodyne.roamtheweb.app').map((t) => t.origin), [
    'https://videodyne.roamtheweb.app:8443',
    'http://videodyne.roamtheweb.app:8420',
    'http://videodyne.roamtheweb.app',
  ], 'a name typed bare used to be http://name, which is port 80');
});

test('a typed scheme on a bare name keeps its own door first', () => {
  assert.deepEqual(address.tries('https://dvr.example.com').map((t) => t.origin), [
    'https://dvr.example.com:8443',
    'http://dvr.example.com:8420',
    'https://dvr.example.com',
  ]);
});

test('a typed port is tried alone', () => {
  assert.deepEqual(address.tries('192.168.1.110:8420').map((t) => t.origin), ['http://192.168.1.110:8420']);
  assert.deepEqual(address.tries('https://dvr.example.com:8443').map((t) => t.origin), ['https://dvr.example.com:8443']);
  assert.deepEqual(address.tries('dvr.example.com:8443').map((t) => t.origin), ['http://dvr.example.com:8443']);
});

test('the key travels to every door it was typed with', () => {
  for (const t of address.tries('videodyne.roamtheweb.app:8443?key=ABC')) assert.equal(t.key, 'ABC');
  for (const t of address.tries('videodyne.roamtheweb.app?key=ABC')) assert.equal(t.key, 'ABC');
});

test('an IPv6 literal keeps its brackets and a name with nothing is no try at all', () => {
  assert.deepEqual(address.tries('[2606:4700::1]').map((t) => t.origin), [
    'https://[2606:4700::1]:8443',
    'http://[2606:4700::1]:8420',
    'http://[2606:4700::1]',
  ]);
  assert.deepEqual(address.tries('   '), []);
  assert.deepEqual(address.tries('ftp://nas/x'), []);
});
