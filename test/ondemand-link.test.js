import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The On Demand button is drawn by `public/app.js` and painted by `public/style.css`, and nothing in `npm test`
// drives a browser, so both are read as text - the way `test/banner-art.test.js` reads the banner.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

test('the info box offers the library for the item being watched, and only when there is one', () => {
  assert.match(web, /const item = ch \? \(nowEntry\(ch, t\)\?\.item \|\| 0\) : \(vod\?\.id \?\? 0\);/,
    'the box does not know what item it is showing');
  assert.match(web, /item \? h\('button', \{ class: 'osdbtn', onclick: \(\) => odShowItem\(item\) \}, 'On Demand'\) : null/,
    'the button is drawn for an ad break, where it has nothing to open');
  assert.match(web, /poster, item,/, 'the item is not in the key, so the button goes stale when the programme changes');
});

test("the guide's header offers it for the programme it describes", () => {
  assert.match(web, /entryBody\(p, ch, d, \{ ondemand: p\.item \}\)/, "the guide's top box does not pass the programme on");
  assert.match(web, /o\.ondemand \? h\('div', \{ class: 'infacts' \}/, 'the flag exists but nothing is drawn for it');
  assert.match(css, /\.infacts \{ display: flex; gap: 8px; margin-top: 8px; \}/, 'the button lands inline with the plot');
});

test('the button leaves fullscreen and lands on the item page', () => {
  assert.match(web, /async function odShowItem\(id\)/, 'there is no deep link at all');
  const fn = web.indexOf('async function odShowItem(id)');
  const exitAt = web.indexOf('exitFullscreen();', fn);
  const modeAt = web.indexOf("setMode('ondemand');", fn);
  assert.ok(fn > 0 && exitAt > fn && modeAt > exitAt, 'the picture is still fullscreen when the library page opens');
  assert.match(web, /if \(meta\.kind === 'series'\) return odOpenSeries\(item\);/, 'a series lands on a film page');
  assert.match(web, /S\.ond\.item = odItem\(\{ id: item, kind: meta\.kind, posterId: item \}, meta\);/,
    'the detail page gets no poster, which /api/art keys by item id');
  assert.match(web, /if \(!meta\) \{ say\('That one is not in the library\.'\); return; \}/, 'an item the server does not know fails silently');
});
