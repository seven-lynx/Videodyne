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
  const strip = web.slice(web.indexOf('const tabs = ['), web.indexOf("const body = h('div', { class: 'body' })"));
  assert.ok(!/music: tabMusicVideos|\['music', 'Music videos'\]/.test(strip), 'the Music videos tab is still in the strip with nothing left in it');
});

// The tab was one column: three offer tables, 31 curator rows and then every channel row in the guide, so the
// last of them cost a scroll past all of it. It is five sections now - a `<details>` closed until it is asked
// for, its count in the summary - and the channel table is not drawn until its own section is opened. A
// browser cannot be driven from here, so the markup, the view it remembers and the gate on the table are read
// as text, the way the case above reads the calls.
test('the Channels tab is five sections, and its table waits for its own', () => {
  const channelsTab = web.slice(web.indexOf('async function tabChannels(body)'), web.indexOf('const put = (body) => api'));
  for (const [key, label] of [['packs', 'Signature packs'], ['music', 'Music channels'], ['live', 'Live'], ['custom', 'Custom channel'], ['channels', 'All channels']]) {
    assert.ok(channelsTab.includes(`['${key}', '${label}']`), `the ${label} section is gone, so its block is drawn in the open again`);
  }
  assert.match(channelsTab, /h\('details', \{ class: 'sect'/, 'a section is not a <details>, so nothing on it can close');
  assert.ok(channelsTab.includes("remember('setup-sections'") && channelsTab.includes("stored('setup-sections'"),
    'the view a person leaves is not the view they come back to');
  // the table is the tab's one long thing: its section counts instead of drawing, until it is opened
  const draw = channelsTab.slice(channelsTab.indexOf('function drawChannels(chans)'), channelsTab.indexOf('function drawTable(chans)'));
  assert.ok(draw.includes("sections.get('channels').open"), 'the table is drawn whether or not its section is open');
  assert.ok(draw.includes('drawTable(chans)'), 'opening the section draws nothing');
  assert.match(rule('.sect > summary'), /cursor: pointer/, 'a closed section does not read as something to open');
});

// The channel table used to draw every row in the guide at once. It pages now: a hundred matching rows and one
// Show more, with a kind row and the two state filters composed with the search, and the bulk buttons over the
// rows drawn. A browser cannot be driven from here, so the order and the slice are read as text.
test('the channel table pages and filters what it draws', () => {
  const channelsTab = web.slice(web.indexOf('async function tabChannels(body)'), web.indexOf('const put = (body) => api'));
  const table = channelsTab.slice(channelsTab.indexOf('function drawTable(chans)'), channelsTab.indexOf("const newBtn = h('button'"));
  assert.ok(web.includes('let chanDrawn = 100'), 'the drawn count is not module state');
  assert.ok(table.includes('list.slice(0, chanDrawn)'), 'the table draws every matching row instead of a page');
  assert.ok(table.includes('chanDrawn += 100') && table.includes('Show more'), 'Show more does not draw the next hundred rows');
  for (const label of ['All', 'Movies', 'TV', 'Music', 'Radio', 'Live']) {
    assert.ok(table.includes(`'${label}'`), `the kind row has no ${label} filter`);
  }
  assert.ok(table.includes('Empty only') && table.includes('c.item_count'), 'Empty only is not composed with the rows');
  assert.ok(table.includes('Disabled only') && table.includes('c.enabled'), 'Disabled only is not composed with the rows');
  assert.ok(table.includes('Enable shown') && table.includes('Disable shown'), 'the bulk buttons are gone');
  assert.ok(table.includes("tbody.querySelectorAll('.chrow')"), 'the bulk buttons do not act on the rows drawn');
  assert.match(rule('.chfilters'), /flex-wrap: wrap/, 'the filter row cannot wrap inside the dialog');
});

// The line above the table counted channels by `item_count` while the table drew every row `/api/channels?all=1`
// answered, and a live channel is `dead` (0) until its stream is first checked: the sentence said fewer
// channels than the rows under it, one screen disagreeing with itself. The count now reads the same rule the
// Items cell reads, so a live channel is counted for the same reason it is drawn. Read as text, for the
// reason above.
test('the channel count agrees with the rows under it, live or not', () => {
  const chansFilterOld = /chans\.filter\(\(c\) => c\.item_count\)\.length/;
  const channelsTab = web.slice(web.indexOf('async function tabChannels(body)'), web.indexOf('const put = (body) => api'));
  assert.ok(!chansFilterOld.test(channelsTab), 'the note counts only channels with items again');
  assert.match(channelsTab, /const onAir = \(c\) => c\.kind === 'live' || !!c\.item_count;/, 'there is no one rule for a channel being on air');
  assert.match(channelsTab, /\$\{chans\.filter\(onAir\)\.length\} channels/, 'the note does not count with the rule');
});

// The playlist link had two doors on the Channels tab - one that installed the whole list as a source, and
// one that previewed the same list and made a channel per tick - so the same address was asked for twice,
// with two status lines and no way to tell which one the owner wanted. One block now asks once and offers
// both outcomes. Read as text, for the reason above.
test('a playlist link has one door, and it is the live block', () => {
  const between = (from, to) => web.slice(web.indexOf(from), web.indexOf(to));
  const channelsTab = between('async function tabChannels(body)', 'const put = (body) => api');
  assert.ok(!web.includes('function playlistChannelForm('), 'the second playlist form is back, so one link is added from two places again');
  assert.equal(web.split("api('/api/live/preview'").length - 1, 1, 'the link is read from more than one place');
  assert.ok(!channelsTab.includes("'Or from a playlist link'"), 'the tab still offers a playlist link twice');
  assert.equal((web.match(/placeholder: '[^']*m3u[^']*'/g) || []).length, 1, 'two boxes accept a playlist, so the tab asks for the same link twice');
  // both outcomes the one block answers with: the ticked stations, and the whole list as a source
  const liveBlock = between('function liveLinkBlock(box', 'async function liveSources');
  assert.ok(liveBlock.includes("/api/channels/custom/live"), 'the block cannot make a channel of a ticked station');
  assert.ok(liveBlock.includes("type: 'iptv'"), 'the block cannot install the whole list as a source');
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
  assert.ok(presentation.includes('appearanceBlock(body)') && presentation.includes('announcerBlock(body, s, st, served)'),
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

// Screening a spot is a read and two presses, and all three belong to one section of one tab: a bullet
// that named the spot without reaching the routes would read as a panel that does nothing, and a removal
// that took a file away on one click would be the one press nobody forgives.
test('Diagnostics names the advert on air, and says what a press will do', () => {
  const diagnostics = web.slice(web.indexOf('async function tabDiagnostics(body)'), web.indexOf('async function networkBlock(box)'));
  assert.ok(diagnostics.includes('adReviewBlock()'), 'the advert on air is drawn nowhere on Diagnostics');
  const at = web.indexOf('function adReviewBlock()');
  assert.ok(at > 0, 'the block is dispatched but never defined');
  const block = web.slice(at, web.indexOf('async function tabDiagnostics(body)'));
  for (const drawn of ['Adverts on air', 'Quieter (-3 dB)', 'Remove from the pool', 'next airing']) {
    assert.ok(block.includes(drawn), `the panel never says "${drawn}"`);
  }
  // one route for the read and one per press, and the removal is asked about before the file goes
  for (const route of ['/watching?at=', '/gain', 'method: \'DELETE\'', 'confirm(']) {
    assert.ok(block.includes(route), `the panel never reaches ${route}`);
  }
  // the poll is this player's clock and this dialog's lifetime: a pause must not be read as "no advert"
  assert.ok(block.includes('video.currentTime') && block.includes('isConnected'),
    'the poll does not follow the picture, or outlives the dialog it was drawn in');
  assert.ok(block.includes('video.paused') && block.includes('paused on this spot'),
    'a pause is not said out loud, so a frozen title looks like a live one');
});


// A tab that moves leaves its name behind in every document that sends a person there, and this plan met
// that three times: the Music videos tab left and `docs/FEATURES.md` still pasted a playlist on it, the
// Live TV tab left and four documents still sent a reader to it, and the ten tabs became seven while
// `docs/CONNECT.md`, `docs/REMOTE.md`, `SECURITY.md`, `desktop/README.md` and `roku/README.md` kept
// naming Network, Settings and Announcements. The strip is the one list of screens, so the documents and
// the sample env a person reads are held against it. `CHANGELOG.md` is excluded on purpose: an old entry
// describes the strip as it was, and a released note is not a claim about today.
// The client draws hints of its own - `Api`'s key and address sentences, the 409 a pairing refusal answers with,
// the pairing note both screens draw - and five of them still named Settings, Network and Security two tab
// renames later, because this case read documents only (#254). The Android sources are read here for the reason
// the Compose strings cannot be asserted any other way: no JVM unit test can run one. `desktop/`, `roku/source/`
// and `src/` are read here for the same reason (#344).
test('no document or client hint names a Setup screen the strip has not got', () => {
  const strip = web.slice(web.indexOf('const tabs = ['), web.indexOf("const body = h('div', { class: 'body' })"));
  const labels = [...strip.matchAll(/\['[a-z]+', '([A-Za-z]+)'\]/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['Channels', 'Libraries', 'Presentation', 'Playback', 'Ads', 'Access', 'Diagnostics'],
    'the strip this case holds the documents and the client to is not the seven screens');
  const docs = ['../README.md', '../.env.example', ...fs.readdirSync(new URL('../docs', import.meta.url))
    .filter((f) => f.endsWith('.md')).sort().map((f) => `../docs/${f}`)];
  const sources = [...docs.map((rel) => [rel.replace('../', ''), fs.readFileSync(new URL(rel, import.meta.url), 'utf8')]),
    ...treeSources('android/app/src', ['.kt']),
    ...treeSources('desktop', ['.js']),
    ...treeSources('roku/source', ['.brs']),
    ...treeSources('src', ['.js'])];
  const named = [];
  for (const [rel, text] of sources) {
    text.split('\n').forEach((line, i) => {
      // `Setup > **Channels**` and `Setup ▸ Access ▸ Pair a device` both name their screen first.
      for (const m of line.matchAll(/Setup\s*(?:>|▸)\s*\**`?([A-Za-z]+)/g)) {
        if (!labels.includes(m[1])) named.push(`${rel}:${i + 1} sends a reader to ${m[1]}`);
      }
    });
  }
  assert.deepEqual(named, [], 'a document or a client hint sends a reader to a Setup screen the strip no longer has');
});

/** Every file with one of `exts` under `rel`, as `[path, text]` - the hints the clients draw, one seam at a time. */
function treeSources(rel, exts, at = new URL(`../${rel}/`, import.meta.url), out = []) {
  const skipped = new Set(['dist', 'node_modules', 'build', 'out']);
  for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
    const sub = `${rel}/${entry.name}`;
    const full = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, at);
    if (entry.isDirectory()) {
      if (!skipped.has(entry.name)) treeSources(sub, exts, full, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push([sub, fs.readFileSync(full, 'utf8')]);
    }
  }
  return out;
}

