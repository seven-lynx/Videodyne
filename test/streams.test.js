import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normLang, choose, select, subtitleFile, subtitleFilter, filterPath, stageAsset, announceVolume } from '../src/streams.js';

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

// A quote cannot be escaped in a filter option (#24): ffmpeg unescapes the graph and then the option, and neither
// one nor two backslashes before the quote survived, so the asset is copied in under a name of its own and the
// filter names the copy. A copy that fails hands back the original rather than throwing inside a segment loop.
const scratch = (name, body) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-'));
  const into = path.join(dir, 'assets');
  fs.mkdirSync(into);
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return { dir, into, file };
};

test('an asset whose name holds an apostrophe is staged under a plain name, and the copy is the file', () => {
  const { dir, into, file } = scratch("Bob's film.ass", '[Script Info]\n');
  try {
    const out = stageAsset(into, file);
    assert.ok(!out.includes("'"), 'the staged name carries no quote');
    assert.equal(path.dirname(out), into);
    assert.equal(path.extname(out), '.ass');
    assert.equal(fs.readFileSync(out, 'utf8'), '[Script Info]\n');
    assert.equal(stageAsset(into, file), out, 'staging the same file twice copies nothing new');
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(file, later, later); // a re-uploaded logo is the same path with a new time
    assert.notEqual(stageAsset(into, file), out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a source that cannot be staged hands back its own path instead of throwing', () => {
  const { dir, into } = scratch('kept.png', 'x');
  try {
    const missing = path.join(dir, "O'Brien.png");
    assert.equal(stageAsset(into, missing), missing);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the subtitle filter names the staged copy and the folder the staged font sits in', () => {
  const { dir, into, file } = scratch('a.ass', '[Script Info]\n');
  const font = path.join(dir, 'DejaVu Sans Bold.ttf');
  fs.writeFileSync(font, 'font');
  try {
    const f = subtitleFilter(file, 0, { stage: (p) => stageAsset(into, p), fontFile: font });
    const [graph, style] = f.split('force_style=');
    assert.equal(graph, `subtitles=filename=${filterPath(stageAsset(into, file))}:fontsdir=${filterPath(into)}:`);
    assert.ok(!graph.includes("'"), 'no quote reaches the filename or the fonts directory');
    assert.ok(style.startsWith("'FontName=DejaVu Sans,FontSize="), 'the family still comes from the real font file');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// A media-server item is an address inside a file, not a folder: there is no sidecar beside it, and asking for a
// directory listing of a URL can only fail. Its subtitle is a stream of the file itself, extracted by index from
// the same URL ffmpeg will read, so a Plex airing burns in the track Plex would have shown (PLEX2/P7).
test('a remote subtitle is burned in from the item itself, never from a sidecar', () => {
  const url = 'https://plex.test/library/parts/141/1699999999/film.mkv?X-Plex-Token=tok';
  const info = { size: 0, audio: [{ lang: 'jpn', codec: 'aac', default: true, index: 1 }], subs: [{ lang: 'eng', codec: 'subrip', forced: false, index: 3 }] };
  const calls = [];
  const file = subtitleFile(url, 0, { sub: 0, pref: 'eng' }, info, (args, out) => { calls.push([args, out]); });
  assert.equal(file, null, 'the extraction was started, not finished');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][0], ['-i', url, '-map', '0:s:0', '-c:s', 'ass'], 'the file itself is the source, by its subtitle index');
});

test('a local file still prefers the sidecar beside it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sub-side-'));
  try {
    const film = path.join(dir, 'Film.mkv');
    const srt = path.join(dir, 'Film.eng.srt');
    fs.writeFileSync(film, '');
    fs.writeFileSync(srt, '');
    const calls = [];
    subtitleFile(film, 0, { sub: null, pref: 'eng' }, {}, (args, out) => { calls.push([args, out]); });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0][0], '-i');
    assert.equal(calls[0][0][1], srt, 'the sidecar is what an extraction for a folder file reads');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// The announcer used to be a literal (0.85) in the filter graph, so "too loud" had no answer but a code change. It is a
// percentage now, and the sample button and ffmpeg both want a linear factor: one conversion, clamped, so a value that
// reaches the graph can never silence the voice-over or drive it into the limiter.
test('the announcer is mixed at the level the setting names, and a useless value falls back to 70 %', () => {
  assert.equal(announceVolume(70), 0.7);
  assert.equal(announceVolume(35), 0.35); // the slider's step is 5, so 35 is a value a person can pick
  assert.equal(announceVolume(100), 1);
  assert.equal(announceVolume(5), 0.1, 'below the slider\'s floor is clamped up, not passed through');
  assert.equal(announceVolume(150), 1, 'above full scale is clamped down: silence would be promosEnabled off');
  for (const nothing of [null, undefined, '', 0, 'loud', Number.NaN]) {
    assert.equal(announceVolume(nothing), 0.7, `a ${JSON.stringify(nothing)} level must not reach ffmpeg`);
  }
});

