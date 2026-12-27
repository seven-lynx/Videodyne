import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  audioRows, audioLabel, trackBody, undoAction, nextSubtitle, subtitleLabel, subtitleRows,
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

// The cycle is the whole of the feature: off, first track, next, off again.
test('the subtitle cycle enables the first track from off and wraps to off after the last', () => {
  assert.equal(nextSubtitle(null, 0), null, 'no track: the press has nothing to enable');
  assert.equal(nextSubtitle(null, 1), 0, 'one track: off enables it');
  assert.equal(nextSubtitle(0, 1), null, 'and the next press turns it off');
  assert.equal(nextSubtitle(null, 3), 0);
  assert.equal(nextSubtitle(0, 3), 1);
  assert.equal(nextSubtitle(1, 3), 2);
  assert.equal(nextSubtitle(2, 3), null, 'the last one wraps to off');
  assert.equal(nextSubtitle(5, 2), 0, 'a selection the file no longer has starts the cycle again');
  assert.equal(nextSubtitle(-1, 2), 0, 'and so does an index no track carries');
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

test('the keys are the page\'s, and they do not fire where a viewer is typing', () => {
  assert.deepEqual(press('a', { fullscreen: true }), { action: 'audio', step: undefined });
  assert.deepEqual(press('A', { fullscreen: true }), { action: 'audio', step: undefined });
  assert.deepEqual(press('v', { fullscreen: true }), { action: 'subtitles-cycle', step: undefined });
  assert.deepEqual(press('V', {}), { action: 'subtitles-cycle', step: undefined }, 'the guide up, a channel playing in the window');
  assert.deepEqual(press('u', {}), { action: 'undo-audio', step: undefined });
  for (const key of ['a', 'v', 'u']) {
    assert.equal(press(key, { typing: true }), null, `${key} must not fire in the library's search box`);
    assert.equal(press(key, { modal: true }), null, `${key} must not fire behind Setup`);
  }
  assert.deepEqual(press('a', { ondemand: true }), { action: 'audio', step: undefined }, 'a channel can play beside the library');
  assert.deepEqual(press('v', { film: true }), { action: 'subtitles-cycle', step: undefined }, 'a film\'s own tracks are the cycle\'s');
  assert.deepEqual(press('c', { fullscreen: true }), { action: 'subtitles', step: undefined }, 'C stays the server\'s subtitle mode');
});

test('the page imports the decisions instead of keeping a second copy', () => {
  assert.match(web, /import \{ audioRows, audioLabel, trackBody, undoAction, nextSubtitle, subtitleLabel, subtitleRows \} from '\.\/player-tracks\.js';/,
    'the page no longer imports the audio and subtitle decisions');
  assert.match(web, /case 'audio': toggleAudioMenu\(\); break;/, 'A is mapped to nothing the page dispatches');
  assert.match(web, /case 'subtitles-cycle': cycleSubtitles\(\); break;/, 'V is mapped to nothing the page dispatches');
  assert.match(web, /case 'undo-audio': undoAudio\(\); break;/);
  assert.match(web, /hls\.audioTrack = i;/, 'the switch is not hls.js\'s own');
  assert.match(web, /api\(`\/api\/channels\/\$\{S\.playing\}\/track`, \{ method: 'POST', body \}\)/, 'a press is heard and never stored');
  assert.match(web, /const back = undoAction\(p\);/, 'the undo is decided here, not by the page');
  assert.match(web, /say\('Subtitles: not available on this channel'\)/, 'a channel with no subtitle rendition says so');
  assert.doesNotMatch(web, /\.\s*subtitleTracks\s*=\s*\[/, 'nothing invents a live subtitle rendition');
});
