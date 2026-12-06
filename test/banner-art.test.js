import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The banner is rebuilt on a one-second tick (`renderOsd`), and both of its answers to a row with no poster were
// silent: a fresh `/api/art/:id` 404 every second, and a poster `<img>` re-created - so re-fetched, re-decoded and
// repainted - every second. That is the flicker on a channel of rows that carry a plot but no art (`src/starter.js`
// writes no poster). `public/app.js` reads a document as it loads, so it is read as text, the way
// `test/guide-chips.test.js` reads the chip row.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('a row with no poster is asked for art once, not once a second', () => {
  assert.match(web, /const noArt = new Set\(\);/, 'nothing remembers which ids answered 404, so every tick asks again');
  assert.match(web, /if \(!item \|\| noArt\.has\(item\)\) return document\.createTextNode\(''\)/, 'the memory is never consulted, or it answers with null that replaceChildren prints as the word "null"');
  assert.match(web, /onerror: \(e\) => \{ noArt\.add\(item\)/, 'a 404 is not recorded, so the next tick asks again');
  assert.match(web, /noArt\.clear\(\)/, 'a scan that found a poster can never be asked for it again');
});

test('the banner is only rebuilt when what it says changed', () => {
  assert.match(web, /function paintOsd\(osd, key, build\)/, 'nothing gates the rebuild, so the poster is re-created every tick');
  assert.match(web, /if \(key === osdKey\) return false;/, 'the gate exists but never short-circuits');
  assert.match(web, /osdInfo = false; osdKey = '';/, 'hideOsd keeps the old key, so the bar would not repaint after hiding');
});

test('a repeated play event does not push the hide back', () => {
  assert.match(web, /const wasUp = osd\.classList\.contains\('show'\)/, 'showOsd cannot tell a bar already up from one it has to raise');
  assert.match(web, /if \(repainted \|\| !wasUp\) armOsd\(ms\);/, 'every play re-arms the timer, so a recovered stream keeps the bar up');
});
