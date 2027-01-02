import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  audioRows, audioLabel, trackBody, undoAction, subtitleMenu, subtitleRowLabel, subtitleLabel, subtitleRows,
  panelFits, panelLimit, panelRow, PANEL_HEAD, PANEL_ROW, PANEL_ROW_SHORT,
} from '../public/player-tracks.js';
import { resolveKey } from '../public/keymap.js';

// The audio list and the subtitle cycle are the two things a viewer presses a key for, and neither can be
// pressed here: `public/app.js` reads the document as it loads, so the page cannot be imported and no key in it
// runs under `npm test` (the `public/keymap.js` and `public/playstate.js` precedent). So each half is held where
// it can be - the decisions below as functions, the keys through the real `resolveKey`, and the page's own
// wiring read as text, because a dispatch line that was never added is a key that does nothing.

const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const press = (key, ctx = {}) => resolveKey(key, ctx);

test('the audio list is numbered in the master playlist order, and a nameless track still has a name', () => {
  const rows = audioRows([{ name: 'English 440 Hz', lang: 'eng' }, { lang: 'spa' }, { name: 'Commentary' }, {}]);
  assert.deepEqual(rows, [
    { index: 0, name: 'English 440 Hz', lang: 'eng' },
    { index: 1, name: 'Track 2', lang: 'spa' },
    { index: 2, name: 'Commentary', lang: '' },
    { index: 3, name: 'Track 4', lang: '' },
  ]);
  assert.deepEqual(audioRows(), [], 'a player that lists no tracks has no rows');
  assert.equal(rows[0].index, 0, 'the index is the one hls.audioTrack takes');
});

test('a menu row says the title and the language code, and nothing twice', () => {
  assert.equal(audioLabel({ name: 'English 440 Hz', lang: 'eng' }), 'English 440 Hz · eng');
  assert.equal(audioLabel({ name: 'Default', lang: '' }), 'Default');
  assert.equal(audioLabel(null), '');
});

test('only a track with a language is something the server can store', () => {
  assert.deepEqual(trackBody({ name: 'Spanish', lang: 'spa' }), { track: 'spa' });
  assert.equal(trackBody({ name: 'Track 2', lang: '' }), null, 'a title alone names no language to pick by');
  assert.equal(trackBody(null), null);
});

// The route answers with the state it found, not the state it left, so the undo has three answers: a film owes
// nothing, a show that already had a language gets that language back, and a show that had none gets the row
// the press wrote forgotten.
test('undo puts back what the press overwrote, forgets what it wrote, and owes a film nothing', () => {
  assert.equal(undoAction({ movie: true, saved: 'once', before: { lang: 'eng' } }), null,
    'a film stored nothing, so there is nothing to undo on the server');
  assert.deepEqual(undoAction({ movie: false, saved: 'once' }), { method: 'DELETE' },
    'the press wrote the series\' first choice, so forgetting it is exact');
  assert.deepEqual(undoAction({ movie: false, saved: 'show', before: { name: 'English', lang: 'eng' } }),
    { method: 'POST', body: { track: 'eng' } }, 'the series already had a language, and this puts it back');
  assert.equal(undoAction({ movie: false, saved: 'show', before: { name: 'Default', lang: '' } }), null,
    'a language the probe never wrote cannot be put back, so nothing is sent rather than a guess');
});

// Subtitles are a list now, not a cycle: Off first, then every track, the one in force marked.
test('the subtitle list is Off and then every track, with the one in force marked', () => {
  const rows = [{ title: 'English', lang: 'eng' }, { title: 'Spanish', lang: 'spa' }];
  assert.deepEqual(subtitleMenu(rows, null), [
    { index: null, label: 'Off', on: true },
    { index: 0, label: 'English · eng', on: false },
    { index: 1, label: 'Spanish · spa', on: false },
  ], 'off is where a viewer starts, and it is a row like any other');
  assert.deepEqual(subtitleMenu(rows, 1).map((r) => r.on), [false, false, true], 'the track being drawn is the one marked');
  assert.deepEqual(subtitleMenu(rows, 0).map((r) => r.on), [false, true, false]);
});

test('an empty source is still a list, and a track that vanished marks Off', () => {
  assert.deepEqual(subtitleMenu([], null), [{ index: null, label: 'Off', on: true }], 'nothing to choose but off');
  assert.deepEqual(subtitleMenu([{ title: 'English' }], null).map((r) => r.on), [true, false], 'one track, off in force');
  assert.deepEqual(subtitleMenu([{ title: 'English' }], 4).map((r) => r.on), [true, false],
    'an index the source no longer has is drawn as nothing, so off is the row in force');
  assert.deepEqual(subtitleMenu([{ title: 'English' }], -1).map((r) => r.on), [true, false]);
});

test('a row says the title and the language, and never an empty label', () => {
  assert.equal(subtitleRowLabel({ title: 'English', lang: 'eng' }), 'English · eng');
  assert.equal(subtitleRowLabel({ lang: 'spa' }), 'spa', 'a track with no title still names its language');
  assert.equal(subtitleRowLabel({}), 'Subtitles');
  assert.equal(subtitleRowLabel(null), 'Subtitles');
});

test('the label names the track, and says on rather than nothing when the probe wrote no words', () => {
  assert.equal(subtitleLabel({ title: 'English', lang: 'eng' }), 'Subtitles: English · eng');
  assert.equal(subtitleLabel({ title: 'SDH' }), 'Subtitles: SDH');
  assert.equal(subtitleLabel({}), 'Subtitles: on');
  assert.equal(subtitleLabel(null), 'Subtitles: on');
});

test('both shapes a renderer gives are one shape to the cycle', () => {
  assert.deepEqual(subtitleRows([{ index: 0, title: 'English', lang: 'eng', url: '/x.vtt' }]), [{ title: 'English', lang: 'eng' }]);
  assert.deepEqual(subtitleRows([{ name: 'Deutsch', lang: 'ger' }]), [{ title: 'Deutsch', lang: 'ger' }], 'the live renditions carry name');
});

test('no hint or control calls the subtitle list a cycle any more', () => {
  assert.doesNotMatch(web, /subs cycle/, 'the key strip still says the old wording');
  assert.match(web, /\['V', 'subtitles'\]/, 'V is labelled by what it opens');
  assert.doesNotMatch(web, /btn\('CC', '[^']*cycle/, 'the CC control names a cycle');
  assert.match(web, /btn\('CC', 'Subtitles'/, 'the CC control is the subtitle button');
  const strip = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(strip, /<b>C<\/b> subtitles/, 'the strip still says only subtitles for the server mode');
  assert.match(strip, /<b>C<\/b> subtitle mode/, 'C is labelled by what it does');
});

test('the audio list reads the same instance the subtitle list does, and shares its dependency', () => {
  // `liveAudio()` reads `S.hls.audioTracks` (public/app.js:1580-1595): a browser that took the element path had
  // no instance at all, so the audio switcher was as dead as the subtitle list until hls.js was preferred.
  assert.match(web, /const hls = S\.hls;\s*if \(hls\?\.audioTracks\?\.length\)/, 'the audio list no longer reads hls.audioTracks');
  assert.match(web, /hls\.audioTrack = i;/, 'and the switch is hls.audioTrack');
});

test('a panel over the picture stands the banner\'s progress line down, so nothing under it is covered', () => {
  assert.match(web, /classList\.toggle\('menuopen', filmMenu \|\| !!subs \|\| liveMenu\)/, 'the player is not marked while a panel is open');
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.player\.menuopen \.osd \.prog[^}]*display: none/, 'the banner progress line stays under the panel');
});

test('the panel is sized to the picture: three tracks fit a laptop pane, nine scroll in it', () => {
  assert.equal(panelFits(200, 3), true, '1366x768 gives the panel 136px, and 28px rows make four rows 136');
  assert.equal(panelFits(200, 9), false, 'a long list scrolls inside the panel rather than off the picture');
  assert.equal(panelRow(200), PANEL_ROW_SHORT);
  assert.equal(panelRow(400), PANEL_ROW, 'a television pane keeps the taller rows');
  assert.equal(panelFits(400, 3), true);
  assert.equal(panelFits(200, 1), true);
  assert.equal(panelLimit(200), 136);
  assert.equal(panelLimit(0), PANEL_HEAD + PANEL_ROW_SHORT, 'a pane of nothing still leaves one row readable');
});

test('the keys are the page\'s, and they do not fire where a viewer is typing', () => {
  assert.deepEqual(press('a', { fullscreen: true }), { action: 'audio', step: undefined });
  assert.deepEqual(press('A', { fullscreen: true }), { action: 'audio', step: undefined });
  assert.deepEqual(press('v', { fullscreen: true }), { action: 'subtitles-list', step: undefined });
  assert.deepEqual(press('V', {}), { action: 'subtitles-list', step: undefined }, 'the guide up, a channel playing in the window');
  assert.deepEqual(press('u', {}), { action: 'undo-audio', step: undefined });
  for (const key of ['a', 'v', 'u']) {
    assert.equal(press(key, { typing: true }), null, `${key} must not fire in the library's search box`);
    assert.equal(press(key, { modal: true }), null, `${key} must not fire behind Setup`);
  }
  assert.deepEqual(press('a', { ondemand: true }), { action: 'audio', step: undefined }, 'a channel can play beside the library');
  assert.deepEqual(press('v', { film: true }), { action: 'subtitles-list', step: undefined }, 'a film\'s own tracks are the list\'s');
  assert.deepEqual(press('c', { fullscreen: true }), { action: 'subtitles', step: undefined }, 'C stays the server\'s subtitle mode');
});

test('a track menu owns four keys and the guide behind it does not move', () => {
  assert.deepEqual(press('ArrowUp', { menu: true, fullscreen: true }), { action: 'menu-step', step: -1 });
  assert.deepEqual(press('ArrowDown', { menu: true }), { action: 'menu-step', step: 1 }, 'the guide up, a channel in the window');
  assert.deepEqual(press('Enter', { menu: true }), { action: 'menu-take', step: 0 });
  assert.deepEqual(press('Escape', { menu: true }), { action: 'menu-close', step: 0 });
  for (const key of ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', ' ', 'g', 'l']) {
    assert.equal(press(key, { menu: true, fullscreen: true }), null, `${key} must not reach the picture or the guide behind the menu`);
  }
  assert.equal(press('ArrowDown', { menu: true, typing: true }), null, 'and a text field still keeps its own keys');
});

test('the page imports the decisions instead of keeping a second copy', () => {
  assert.match(web, /import \{ audioRows, audioLabel, trackBody, undoAction, subtitleMenu, subtitleRowLabel, subtitleLabel, subtitleRows, panelLimit, panelRow \} from '\.\/player-tracks\.js';/,
    'the page no longer imports the audio and subtitle decisions');
  assert.match(web, /case 'audio': toggleAudioMenu\(\); break;/, 'A is mapped to nothing the page dispatches');
  assert.match(web, /case 'subtitles-list': openSubtitleList\(\); break;/, 'V is mapped to nothing the page dispatches');
  assert.match(web, /case 'menu-step': \{/, 'the menu does not walk its rows');
  assert.match(web, /case 'menu-take': \{/, 'the menu has no way to take a row');
  assert.match(web, /case 'menu-close': subsOpen = false;/, 'Escape does not close the menu');
  assert.match(web, /menu: subsOpen,/, 'the handler does not tell the resolver the menu is up');
  assert.match(web, /case 'undo-audio': undoAudio\(\); break;/);
  assert.match(web, /hls\.audioTrack = i;/, 'the switch is not hls.js\'s own');
  assert.match(web, /api\(`\/api\/channels\/\$\{S\.playing\}\/track`, \{ method: 'POST', body \}\)/, 'a press is heard and never stored');
  assert.match(web, /const back = undoAction\(p\);/, 'the undo is decided here, not by the page');
  // every helper the page calls must be imported: a name the page uses and never imports is a ReferenceError
  // in a live key press, which no string assertion sees (it threw in paintTransport and the panel never drew)
  {
    const mod = fs.readFileSync(new URL('../public/player-tracks.js', import.meta.url), 'utf8');
    const exported = [...mod.matchAll(/export (?:function|const) (\w+)/g)].map((m) => m[1]);
    const imported = /import \{ ([^}]*) \} from '\.\/player-tracks\.js';/.exec(web)?.[1].split(',').map((s) => s.trim()) ?? [];
    const missing = exported.filter((name) => new RegExp(`\\b${name}\\b`).test(web) && !imported.includes(name));
    assert.deepEqual(missing, [], `the page uses ${missing.join(', ')} from player-tracks.js and never imports it`);
  }

  assert.doesNotMatch(web, /const nativeHls = \(\) => !!\(video\.canPlayType/, 'a bare canPlayType is not the test: Chrome 161 answers maybe for the mpegurl type and then has no track list at all');
  assert.match(web, /subsPoll = setTimeout\(look, 3000\)/, 'the re-read is a poll every three seconds');
  assert.doesNotMatch(web, /subsRetry/, 'a single timed re-read cannot know when the extraction finished');
  assert.doesNotMatch(web, /cycleSubtitles|nextSubtitle/, 'the cycle is gone, not merely unreferenced');
  assert.doesNotMatch(web, /\.\s*subtitleTracks\s*=\s*\[/, 'nothing invents a live subtitle rendition');
});
