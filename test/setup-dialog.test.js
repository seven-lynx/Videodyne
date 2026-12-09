import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Setup's dialog is one fixed-width panel with eight tabs, a wordmark and a Close button in a single header row, and a
// flex item's automatic minimum size (`min-width: auto`) beat its own declared `width: min(980px, 94vw)`: on a
// 1280px window the header's min-content width won and its tail - Close included - was painted outside the panel.
// Nobody can drive a browser from `npm test`, so the stylesheet and the header markup are read as text.
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const rule = (sel) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) || '';

test('the dialog and its body may shrink below their content', () => {
  assert.match(rule('.dlg'), /min-width: 0/, 'the dialog keeps the automatic minimum that beats its declared 94vw');
  const body = rule('.dlg .body');
  assert.match(body, /flex: 1 1 auto/, 'the body does not take the height the header leaves');
  assert.match(body, /min-height: 0/, 'a long tab pushes the panel past 90vh instead of scrolling');
  assert.match(body, /min-width: 0/, 'a long path widens the whole panel');
  assert.match(body, /overflow-wrap: anywhere/, 'a database path with no break in it still widens the panel');
});

test('the eight tabs wrap inside their own strip, and Close stays in the panel', () => {
  assert.match(rule('.dlg header .tabs'), /min-width: 0/, 'the strip cannot shrink, so it pushes Close out again');
  assert.match(rule('.dlg header .tabs'), /flex-wrap: wrap/, 'the tabs cannot wrap, so eight of them overflow the header');
  assert.match(rule('.dlg header .x'), /flex: 0 0 auto/, 'Close may be squeezed or pushed out of the panel');
  assert.match(web, /h\('div', \{ class: 'tabs' \}/, 'the tabs are not in a strip of their own, so the header row cannot wrap them');
});

// One screen per subject: every Add that produces a channel sits on the Channels tab - a Signature pack, a
// music-video curator, a live link - and the tabs that used to own them draw none of them any more, or the
// same channel would have two places to add it and two status lines. The page is a classic script no test
// can import, so the functions are read as text (precedent: `test/guide-chips.test.js`).
test('the offers are added from Channels, and no tab draws one twice', () => {
  const between = (from, to) => web.slice(web.indexOf(from), web.indexOf(to));
  const channelsTab = between('async function tabChannels(body)', 'const put = (body) => api');
  for (const block of ['starterPacks(packBox', 'musicChannels(musicBox', 'liveLinkBlock(liveBox']) {
    assert.ok(channelsTab.includes(block), `Channels does not draw ${block.split('(')[0]}, so the only place to add one is gone`);
  }
  const librariesTab = between('async function tabLibraries(body)', 'function addLibraryForm');
  assert.ok(!/starterPacks|musicChannels|liveLinkBlock/.test(librariesTab), 'the Libraries tab draws an offer table the Channels tab also draws');
  assert.ok(!librariesTab.includes('/api/starters') && !librariesTab.includes('/api/music'), 'the Libraries tab still reads the offer catalogs');
  // The Live TV tab held sources and nothing else - the area picker, the table of the ones installed, the re-test -
  // so it left with them: Libraries draws that block, and the strip carries no row that would open onto nothing.
  assert.ok(!/function tabLive\(/.test(web) && !web.includes("'live', 'Live TV'"), 'the Live TV tab is still in the strip with nothing left in it');
  assert.ok(!/live: tabLive/.test(web), 'the render dispatch still answers a Live TV tab');
  assert.ok(librariesTab.includes('liveSources(liveBox'), 'the Libraries tab draws no live sources, so a live source has nowhere to be added or switched off');
  const liveBlock = between('async function liveSources(box', 'function logoCell');
  for (const call of ["api('/api/live/summary')", "api('/api/live/places')", 'antennaPicker(catalog.places']) {
    assert.ok(liveBlock.includes(call), `the live sources block does not draw ${call}`);
  }
  assert.ok(!/music: tabMusicVideos|'Music videos'\]/.test(web), 'the Music videos tab is still in the strip with nothing left in it');
});
