import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normLang, choose, select, subtitleFilter, filterPath, gainFor, contentAudio } from '../src/streams.js';

const A = (lang, title = '') => ({ lang, title });
const S = (lang, codec = 'subrip', extra = {}) => ({ lang, codec, title: '', forced: false, ...extra });

test('language codes are matched across 2-letter, 3-letter and names', () => {
  assert.equal(normLang('en'), 'eng');
  assert.equal(normLang('eng'), 'eng');
  assert.equal(normLang('English'), 'eng');
  assert.equal(normLang('ja'), 'jpn');
  assert.equal(normLang('und'), '');
  assert.equal(normLang(''), '');
});

test('the audio track in the preferred language wins over the first track', () => {
  const c = choose({ audio: [A('jpn'), A('eng')], subs: [] }, { language: 'eng', subtitleMode: 'foreign' });
  assert.equal(c.audio, 1);
  assert.equal(c.sub, null);
});

test('a commentary track is not chosen when a normal one exists', () => {
  const c = choose({ audio: [A('eng', 'Director commentary'), A('eng')], subs: [] }, { language: 'eng' });
  assert.equal(c.audio, 1);
});

test('no audio in your language: the matching text subtitle is burned in', () => {
  const info = { audio: [A('jpn')], subs: [S('fre'), S('eng', 'hdmv_pgs_subtitle'), S('eng'), S('eng', 'subrip', { title: 'SDH' })] };
  const c = choose(info, { language: 'eng', subtitleMode: 'foreign' });
  assert.equal(c.audio, 0);
  assert.equal(c.sub, 2); // not the bitmap one, not the SDH one, not French
});

test('audio in your language: no subtitles, except a forced track for foreign dialogue', () => {
  const plain = { audio: [A('eng')], subs: [S('eng')] };
  assert.equal(choose(plain, { language: 'eng', subtitleMode: 'foreign' }).sub, null);
  const forced = { audio: [A('eng')], subs: [S('eng'), S('eng', 'subrip', { forced: true })] };
  assert.equal(choose(forced, { language: 'eng', subtitleMode: 'foreign' }).sub, 1);
});

test('modes: off never burns; always burns the full track', () => {
  const info = { audio: [A('jpn')], subs: [S('eng')] };
  assert.equal(choose(info, { language: 'eng', subtitleMode: 'off' }).sub, null);
  const dubbed = { audio: [A('eng')], subs: [S('eng')] };
  assert.equal(choose(dubbed, { language: 'eng', subtitleMode: 'always' }).sub, 0);
});

test('an untagged audio track is assumed fine, so subtitles are not burned over it', () => {
  const c = choose({ audio: [A('')], subs: [S('eng')] }, { language: 'eng', subtitleMode: 'foreign' });
  assert.equal(c.sub, null);
});

test('files without stream information fall back to the first track', () => {
  const c = choose({}, { language: 'eng' });
  assert.equal(c.audio, 0);
  assert.equal(c.sub, null);
});

test("a show's own audio choice outranks the global language, and is fitted on read", () => {
  const prefs = { language: 'eng', subtitleMode: 'foreign', audioPref: 'ja' };
  const info = { audio: [A('eng'), A('jpn')], subs: [] };
  const c = choose(info, prefs);
  assert.equal(c.audio, 1);
  assert.equal(c.used, 'jpn');
  assert.equal(select('/media/x.mkv', info, prefs).track, 'jpn', 'and the pick is reported back for the status route');
});

test('a show preference this file does not carry falls back to the global language, and stays stored', () => {
  const prefs = { language: 'eng', subtitleMode: 'foreign', audioPref: 'fre' };
  const c = choose({ audio: [A('jpn'), A('eng')], subs: [] }, prefs);
  assert.equal(c.audio, 1);
  assert.equal(c.used, 'eng');
  assert.equal(prefs.audioPref, 'fre', 'a miss does not clear what the show stored');
});

test('a commentary track is still skipped when the show prefers that language', () => {
  const c = choose({ audio: [A('jpn', 'Director commentary'), A('jpn'), A('eng')] }, { language: 'eng', audioPref: 'jpn' });
  assert.equal(c.audio, 1);
  assert.equal(c.used, 'jpn');
});

test('the subtitle filter shifts timestamps for a mid-file start and not for the start', () => {
  const mid = subtitleFilter('/config/subs/abc.ass', 120.5);
  assert.ok(mid.startsWith('setpts=PTS+120.500/TB,subtitles=filename=/config/subs/abc.ass'));
  assert.ok(mid.endsWith(',setpts=PTS-120.500/TB'));
  const start = subtitleFilter('/config/subs/abc.ass', 0);
  assert.ok(start.startsWith('subtitles=filename='));
  assert.ok(!start.includes('setpts'));
});

test('a filter path escapes the drive colon for both filter levels and leaves a Linux path alone', () => {
  assert.equal(filterPath('C:\\cfg\\subs\\a.ass'), 'C\\\\:/cfg/subs/a.ass');
  assert.equal(filterPath('/config/subs/a.ass'), '/config/subs/a.ass');
  assert.ok(subtitleFilter('C:\\cfg\\subs\\a.ass', 0).includes('subtitles=filename=C\\\\:/cfg/subs/a.ass'));
});

test('the gain is what brings a measured programme to -23 LUFS, and nothing else', () => {
  assert.equal(gainFor(-33), 10); // a quiet print comes up
  assert.equal(gainFor(-13), -10); // a loud master comes down
  assert.equal(gainFor(-23), 0);
  assert.equal(gainFor(-27.4), 4.4); // rounded to 0.1 dB, so the filter string is stable
});

test('a measurement is clamped, and one that never happened leaves the audio alone', () => {
  // -60 LUFS would ask for +37 dB; the clamp is what stops a bad measurement from clipping a real programme
  assert.equal(gainFor(-60), 12);
  assert.equal(gainFor(0), -12);
  for (const nothing of [null, undefined, '', 'loud', Number.NaN, {}]) {
    assert.equal(gainFor(nothing), 0, `a ${JSON.stringify(nothing)} measurement must not move the audio`);
  }
});

test('the programme filter carries the gain, and switching it off restores the untouched chain', () => {
  const base = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo';
  assert.equal(contentAudio(-27.4), `${base},volume=4.4dB,alimiter=limit=0.95`);
  // Off - and a programme nobody measured - send the chain this path sent before loudness existed, byte for byte:
  // a real switch, not a 0 dB gain with a limiter left on it.
  assert.equal(contentAudio(-27.4, false), base);
  assert.equal(contentAudio(null), base);
  assert.equal(contentAudio(-23), base);
});
