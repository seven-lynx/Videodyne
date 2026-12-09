import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Setup's dialog is one fixed-width panel with seven tabs, a wordmark and a Close button in a single header row, and a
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

test('the seven tabs wrap inside their own strip, and Close stays in the panel', () => {
  assert.match(rule('.dlg header .tabs'), /min-width: 0/, 'the strip cannot shrink, so it pushes Close out again');
  assert.match(rule('.dlg header .tabs'), /flex-wrap: wrap/, 'the tabs cannot wrap, so seven of them overflow the header');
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

// One screen per subject, on the strip as well as inside it (plan SETUP T3): the names Setup used to carry -
// Announcements as a tab of its own, Settings holding nine unrelated sections in one scroll, Appearance, and
// Network apart from the password that gates it - became Presentation, Playback and Access, and every setting
// is read on the screen whose name describes it. Read as text, for the reason above.
test('the strip is seven tabs, and each holds what its name says', () => {
  const strip = web.slice(web.indexOf('const tabs = ['), web.indexOf("const body = h('div', { class: 'body' })"));
  assert.deepEqual([...strip.matchAll(/\['([a-z]+)', '[A-Za-z]+'\]/g)].map((m) => m[1]),
    ['channels', 'libraries', 'presentation', 'playback', 'ads', 'access', 'diagnostics'],
    'the strip is not the seven screens, in the order a person uses them');
  for (const gone of ['announce', 'settings', 'appearance', 'network']) {
    assert.ok(!strip.includes(`'${gone}'`), `the ${gone} row is still in the strip`);
  }
  const dispatch = web.slice(web.indexOf('({ channels: tabChannels'), web.indexOf('})[setupTab](body)'));
  const screens = [['channels', 'tabChannels'], ['libraries', 'tabLibraries'], ['presentation', 'tabPresentation'],
    ['playback', 'tabPlayback'], ['ads', 'tabAds'], ['access', 'tabAccess'], ['diagnostics', 'tabDiagnostics']];
  for (const [key, name] of screens) {
    assert.ok(dispatch.includes(`${key}: ${name}`), `a click on ${key} renders something other than ${name}`);
    assert.match(web, new RegExp(`function ${name}\\(`), `${name} is dispatched but never defined`);
  }
  for (const gone of ['tabSettings', 'tabAnnounce', 'tabAppearance', 'tabNetwork']) {
    assert.ok(!web.includes(`function ${gone}(`), `${gone} still exists, so one subject is drawn in two places`);
  }
  const between = (from, to) => { const at = web.indexOf(from); return at < 0 ? '' : web.slice(at, web.indexOf(to, at)); };
  // A knob is named either as a field (`boolField(s, 'key', ...)`) or as the key of a PUT body (`put({ key: ... })`).
  const holds = (text, key) => text.includes(`'${key}'`) || text.includes(`${key}:`);
  const libraries = between('async function tabLibraries(body)', 'function addLibraryForm');
  assert.ok(libraries.includes("'autoScan'") && libraries.includes("'scanIntervalMinutes'"),
    'how often the folders are read is not on the tab that reads them');
  assert.ok(!libraries.includes('pauseBufferMinutes') && !libraries.includes('vodSessions'),
    'a playback knob is filed under the sources');
  const playback = between('async function tabPlayback(body)', '// ---- the desktop app');
  for (const key of ['pauseBufferMinutes', 'vodSessions', 'autoDaypart', 'hwEncoder', 'minChannelMinutes']) {
    assert.ok(holds(playback, key), `Playback does not hold ${key}`);
  }
  const presentation = between('async function tabPresentation(body)', 'function announcerBlock(');
  for (const key of ['channelBug', 'identsEnabled', 'lyrics', 'popupsEnabled', 'radioStyle', 'subtitleMode']) {
    assert.ok(holds(presentation, key), `Presentation does not hold ${key}`);
  }
  assert.ok(presentation.includes('appearanceBlock(body)') && presentation.includes('announcerBlock(body, s, st)'),
    'the theme and the announcer are not sections of Presentation');
  const announcer = between('function announcerBlock(', 'function securityBlock(');
  assert.ok(announcer.includes('promoVoice') && announcer.includes('promoVolume') && announcer.includes("'promoCount'"),
    'the announcer section draws none of the voice settings');
  const access = between('async function tabAccess(body)', 'async function tabPlayback(body)');
  assert.ok(access.includes('securityBlock(au.enabled, apiKey)') && access.includes('networkBlock(body)'),
    'Access does not draw the password and the addresses it guards on one screen');
  const diagnostics = between('async function tabDiagnostics(body)', 'async function networkBlock(box)');
  assert.ok(diagnostics.includes('desktopUpdatesBlock()'), "the app's own update is nowhere on Diagnostics");
  const appearance = between('function appearanceBlock(body)', 'async function gate()');
  assert.ok(appearance.includes('THEMES.map') && appearance.includes("'autofs'"),
    'the theme picker is not the section of Presentation that draws it');
});

