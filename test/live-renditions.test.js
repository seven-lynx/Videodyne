import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db.js';
import {
  Broadcaster, parseHlsSegments, audioOrder, varStreamMap, masterPlaylist, rewritePlaylist,
} from '../src/broadcaster.js';

// A3's codeable half: one video variant plus one AAC rendition per audio stream (rendition 0 the
// `choose()` pick), a master playlist at /live/:id/index.m3u8, and every rendition's segments trimmed
// on the same schedule. The real two-audio stream is the gated proof at 07-atrk/06-a3-proof; these
// cases read the arguments and the playlists without an ffmpeg behind them.

const playlist = (names, dur = 4) => ['#EXTM3U', '#EXT-X-VERSION:3', ...names.flatMap((n) => [`#EXTINF:${dur.toFixed(3)},`, n])].join('\n') + '\n';

test('the chosen audio track is rendition 0, with the rest after it', () => {
  assert.deepEqual(audioOrder([{ lang: 'eng' }, { lang: 'fre' }], 0), [0, 1]);
  assert.deepEqual(audioOrder([{ lang: 'eng' }, { lang: 'fre' }], 1), [1, 0]);
  assert.deepEqual(audioOrder([{ lang: 'eng' }, { lang: 'fre' }, { lang: 'ger' }], 2), [2, 0, 1]);
  assert.deepEqual(audioOrder([{ lang: 'eng' }], 9), [0], 'an out-of-range pick falls back to the first track');
  assert.deepEqual(audioOrder([], 0), []);
});

test('the var_stream_map names one video variant and one AAC rendition per audio stream', () => {
  assert.equal(varStreamMap(2),
    'v:0,agroup:aud,name:v a:0,agroup:aud,name:a0,default:yes a:1,agroup:aud,name:a1');
  assert.equal(varStreamMap(1), 'v:0,agroup:aud,name:v a:0,agroup:aud,name:a0,default:yes');
});

test('a master playlist lists every audio rendition and the video variant that carries the group', () => {
  const pl = masterPlaylist([
    { name: 'French', lang: 'fre' }, { name: 'English', lang: 'eng' },
  ], { bandwidth: 2500, width: 1280, height: 720 });
  const lines = pl.split('\n');
  assert.equal(lines[0], '#EXTM3U');
  assert.equal(lines[1], '#EXT-X-VERSION:3');
  assert.equal(lines[2], '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="French",LANGUAGE="fre",DEFAULT=YES,AUTOSELECT=YES,URI="index.m3u8?r=a0"');
  assert.equal(lines[3], '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="eng",DEFAULT=NO,AUTOSELECT=NO,URI="index.m3u8?r=a1"');
  assert.equal(lines[4], '#EXT-X-STREAM-INF:BANDWIDTH=2756000,RESOLUTION=1280x720,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="aud"');
  assert.equal(lines[5], 'index.m3u8?r=v');
});

test('the key and viewer reach the rendition URIs and the key reaches every segment line', () => {
  const master = rewritePlaylist(masterPlaylist([{ name: 'One' }, { name: 'Two' }]), { key: 'a&b', v: 'v1' });
  assert.match(master, /URI="index\.m3u8\?r=a0&v=v1&key=a%26b"/);
  assert.match(master, /URI="index\.m3u8\?r=a1&v=v1&key=a%26b"/);
  assert.match(master, /^index\.m3u8\?r=v&v=v1&key=a%26b$/m);
  const media = rewritePlaylist(playlist(['r1_v_00000.ts', 'r1_v_00001.ts']), { key: 'k' });
  assert.match(media, /^r1_v_00000\.ts\?key=k$/m);
  assert.equal(rewritePlaylist(media, {}), media, 'a playlist with no key or viewer is unchanged');
});

test('parseHlsSegments reads only EXTINF pairs and keeps the duration', () => {
  assert.deepEqual(parseHlsSegments('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:2.005,\nr1_a0_00000.ts\n#EXTINF:1.250,\nr1_a0_00001.ts\n#EXT-X-ENDLIST\n'), [
    { dur: 2.005, file: 'r1_a0_00000.ts' }, { dur: 1.25, file: 'r1_a0_00001.ts' },
  ]);
});

test('runContent maps the chosen audio stream first and passes every track to runFfmpeg', () => {
  const fake = { encodeArgs: () => ({ vf: 'scale', tail: '', codec: [] }), withBug: (vf) => vf, runFfmpeg: (a, o) => ({ a, o }) };
  const info = { audio: [{ lang: 'eng', title: 'English' }, { lang: 'fre', title: 'French' }] };
  const out = Broadcaster.prototype.runContent.call(fake, 'C:/media/film.mkv', 0, 30, true, 1, null, { audio: 1 }, 0, info);
  const maps = out.a.flatMap((x, i) => (x === '-map' ? [out.a[i + 1]] : []));
  assert.deepEqual(maps, ['0:v:0', '0:a:1', '0:a:0'], 'the picked track is mapped before the other one');
  assert.deepEqual(out.o.audios, [{ name: 'French', lang: 'fre' }, { name: 'English', lang: 'eng' }]);
  assert.equal(out.a.includes('-af'), true);
});

test('sync reads every rendition, falls back to the default audio, and trims all rendition files', () => {
  const dir = tempDir('wbtv-rend-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  b.windowSegs = 2;
  b.marks = { seg1: 0 }; b.startedAt = Date.now();
  const name = (k, key, i) => `r${k}_${key}_${String(i).padStart(5, '0')}.ts`;
  try {
    const writeRun = (k, keys, count) => {
      for (const key of keys) {
        const list = Array.from({ length: count }, (_, i) => name(k, key, i));
        for (const f of list) fs.writeFileSync(path.join(live, f), 'x');
        fs.writeFileSync(path.join(live, `r${k}_${key}.m3u8`), playlist(list));
      }
    };
    writeRun(1, ['v', 'a0', 'a1'], 10);
    b.runs = [{
      no: 1, renditions: ['v', 'a0', 'a1'].map((key) => ({ key, playlist: path.join(live, `r1_${key}.m3u8`) })),
      audios: [{ name: 'English', lang: 'eng' }, { name: 'French', lang: 'fre' }],
      count: 0, produced: 0, ended: true,
    }];
    b.sync();
    assert.equal(b.segs.length, 8, 'window + 6 segments stay listed');
    assert.equal(b.segs[0].file, name(1, 'v', 2), 'the oldest six segments were dropped');
    assert.equal(b.segs[7].audio[1], name(1, 'a1', 9));
    assert.equal(fs.existsSync(path.join(live, name(1, 'v', 0))), false);
    assert.equal(fs.existsSync(path.join(live, name(1, 'a0', 0))), false, 'the dropped audio rendition file is gone too');
    assert.equal(fs.existsSync(path.join(live, name(1, 'a0', 2))), true);

    // a later run with one audio stream reuses its a0 file in the second rendition slot
    writeRun(2, ['v', 'a0'], 2);
    b.runs.push({
      no: 2, renditions: ['v', 'a0'].map((key) => ({ key, playlist: path.join(live, `r2_${key}.m3u8`) })),
      count: 0, produced: 0, ended: true,
    });
    b.sync();
    const last = b.segs[b.segs.length - 1];
    assert.equal(last.audio.length, 2);
    assert.equal(last.audio[1], last.audio[0], 'a piece with one audio track fills every rendition with that track');

    const master = b.playlist();
    assert.match(master, /#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English".*URI="index\.m3u8\?r=a0"/);
    assert.match(master, /#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="French".*URI="index\.m3u8\?r=a1"/);
    const video = b.playlist('v');
    assert.match(video, /^r2_v_00001\.ts$/m);
    const second = b.playlist('a1');
    assert.match(second, /^r2_a0_00001\.ts$/m, 'the second rendition falls back to the only audio file of the new run');
    assert.equal(b.playlist('a9') === null, false, 'a valid rendition index past the known ones falls back to the default audio');
    assert.equal(b.playlist('zz'), null);  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A6: the same master, with one SUBTITLES rendition per text track, and one WebVTT per segment behind each.
test('the master lists a subtitle rendition per track beside the audio group', () => {
  const pl = masterPlaylist([{ name: 'English', lang: 'eng' }], {
    bandwidth: 2500, width: 1280, height: 720, subs: [{ name: 'English', lang: 'eng' }, { name: 'Spanish SDH', lang: 'spa' }],
  });
  const lines = pl.split('\n');
  assert.equal(lines[2], '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="eng",DEFAULT=YES,AUTOSELECT=YES,URI="index.m3u8?r=a0"');
  assert.equal(lines[3], '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="eng",DEFAULT=YES,AUTOSELECT=YES,FORCED=NO,URI="index.m3u8?r=s0"');
  assert.equal(lines[4], '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Spanish SDH",LANGUAGE="spa",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI="index.m3u8?r=s1"');
  assert.match(lines[5], /^#EXT-X-STREAM-INF:BANDWIDTH=2628000,RESOLUTION=1280x720,CODECS="avc1\.4d401f,mp4a\.40\.2",AUDIO="aud",SUBTITLES="subs"$/);
});

test('a piece with no text track leaves the master byte for byte as it was', () => {
  const opts = { bandwidth: 2500, width: 1280, height: 720 };
  const before = masterPlaylist([{ name: 'English', lang: 'eng' }], opts);
  assert.equal(masterPlaylist([{ name: 'English', lang: 'eng' }], { ...opts, subs: [] }), before);
  assert.equal(masterPlaylist([{ name: 'English', lang: 'eng' }], { ...opts, subs: null }), before);
  assert.equal(before.includes('SUBTITLES'), false, 'no rendition, no group named');
});

test('one subtitle track is one rendition', () => {
  const pl = masterPlaylist([{ name: 'Default', lang: '' }], { subs: [{ name: 'English' }] });
  assert.equal(pl.split('\n').filter((l) => l.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES')).length, 1);
  assert.match(pl, /NAME="English",DEFAULT=YES/);
});

test('a run with text tracks writes one WebVTT per segment, cut on the video durations', () => {
  const dir = tempDir('wbtv-subs-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  b.windowSegs = 2;
  const name = (k, key, i) => `r${k}_${key}_${String(i).padStart(5, '0')}.ts`;
  try {
    for (const key of ['v', 'a0']) {
      const files = Array.from({ length: 3 }, (_, i) => name(1, key, i));
      for (const f of files) fs.writeFileSync(path.join(live, f), 'x');
      fs.writeFileSync(path.join(live, `r1_${key}.m3u8`), playlist(files));
    }
    b.runs = [{
      no: 1, from: 10, // the block started ten seconds into the file
      renditions: ['v', 'a0'].map((key) => ({ key, playlist: path.join(live, `r1_${key}.m3u8`) })),
      audios: [{ name: 'English', lang: 'eng' }],
      subs: [
        { name: 'English', lang: 'eng', cues: [{ start: 11, end: 12.5, text: 'English line' }, { start: 20, end: 21, text: 'later line' }] },
        { name: 'Spanish', lang: 'spa', cues: [{ start: 10.5, end: 11.5, text: 'Linea en espanol' }] },
      ],
      count: 0, produced: 0, ended: true,
    }];
    b.sync();
    // the header's map is where the segment's zero sits on the stream's clock, and this run starts at 0
    assert.match(fs.readFileSync(path.join(live, 'r1_s0_00000.vtt'), 'utf8'), /^WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00\.000\n\n00:00:01\.000 --> 00:00:02\.500\nEnglish line$/m, 'the first cue moves into its own segment');
    assert.match(fs.readFileSync(path.join(live, 'r1_s1_00000.vtt'), 'utf8'), /00:00:00\.500 --> 00:00:01\.500\nLinea en espanol/);
    assert.match(fs.readFileSync(path.join(live, 'r1_s0_00002.vtt'), 'utf8'), /00:00:02\.000 --> 00:00:03\.000\nlater line/, 'segment 2 starts at 18 s of the file, so 20 s is two seconds in');
    assert.equal(fs.readFileSync(path.join(live, 'r1_empty.vtt'), 'utf8'), 'WEBVTT\n\n', 'the one line a rendition with nothing to say serves');
    const sub = b.playlist('s0');
    assert.match(sub, /^r1_s0_00002\.vtt$/m, 'the window is the last two segments, and segment 2 carries a line');
    assert.match(sub, /^r1_empty\.vtt$/m, 'segment 1 carries none, so it names the empty file');
    const s1 = b.playlist('s1');
    assert.equal(s1.split('\n').filter((l) => l.endsWith('.vtt')).length, 2, 'every segment of the window has a file in every rendition');
    assert.equal(b.playlist('s9') === null, false, 'a rendition past the list falls back to the first, as audio does');
    const master = b.playlist();
    assert.match(master, /TYPE=SUBTITLES,GROUP-ID="subs",NAME="English"/);
    assert.match(master, /TYPE=SUBTITLES,GROUP-ID="subs",NAME="Spanish"/);
    assert.match(master, /AUDIO="aud",SUBTITLES="subs"/);
    assert.match(master, /TYPE=AUDIO,GROUP-ID="aud",NAME="English"/, 'the audio lines are the ones the master already carried');

    // the next block is an ident with no text track: its segments still answer every rendition, with the empty
    // file, and the playlist marks the boundary - a player holding the last programme's line stops drawing it
    const next = ['r2_v_00000.ts', 'r2_v_00001.ts'];
    for (const f of next) fs.writeFileSync(path.join(live, f), 'x');
    fs.writeFileSync(path.join(live, 'r2_v.m3u8'), playlist(next));
    b.runs.push({ no: 2, renditions: [{ key: 'v', playlist: path.join(live, 'r2_v.m3u8') }], count: 0, produced: 0, ended: true });
    b.sync();
    const across = b.playlist('s0');
    assert.match(across, /^#EXT-X-DISCONTINUITY$/m, 'the boundary is in the subtitle playlist as it is in the video one');
    const tail = across.split('#EXT-X-DISCONTINUITY')[1] || '';
    assert.equal(tail.split('\n').filter((l) => l.endsWith('.vtt')).every((l) => l === 'r2_empty.vtt'), true,
      'every rendition names the empty file across a piece with no text track, and it is that run\'s own');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a window with no subtitle rendition answers nothing rather than an empty playlist', () => {
  const dir = tempDir('wbtv-nosubs-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  try {
    const files = ['r1_v_00000.ts', 'r1_v_00001.ts'];
    for (const f of files) fs.writeFileSync(path.join(live, f), 'x');
    fs.writeFileSync(path.join(live, 'r1_v.m3u8'), playlist(files));
    b.runs = [{ no: 1, renditions: [{ key: 'v', playlist: path.join(live, 'r1_v.m3u8') }], count: 0, produced: 0, ended: true }];
    b.sync();
    assert.equal(b.playlist('s0'), null, 'nothing carries a line, so there is no rendition to name');
    assert.equal(b.playlist().includes('SUBTITLES'), false, 'and the master is the one a single-audio channel has always had');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A title start is a run boundary: the ad, the ident and the programme each start a fresh encoder, and the
// first segment of each is a discontinuity. Without a stamp on that segment a player can see that the program
// changed but not when, and a start position it derives from the edge is a guess about which side of the cut
// the picture belongs on. The stamp is the wall clock that segment aired at, taken from the piece the loop
// started the run for.
test('the first segment after a discontinuity carries the wall clock it aired at', () => {
  const dir = tempDir('wbtv-pdt-');
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const b = new Broadcaster(db, 1);
  b.dir = live;
  const name = (k, i) => `r${k}_v_${String(i).padStart(5, '0')}.ts`;
  const write = (k, count, dur) => {
    const list = Array.from({ length: count }, (_, i) => name(k, i));
    for (const f of list) fs.writeFileSync(path.join(live, f), 'x');
    fs.writeFileSync(path.join(live, `r${k}_v.m3u8`), ['#EXTM3U', ...list.flatMap((n) => [`#EXTINF:${dur.toFixed(3)},`, n])].join('\n') + '\n');
  };
  const t0 = 1_700_000_000;
  try {
    write(1, 4, 4);
    b.runs = [{ no: 1, wall: t0, renditions: [{ key: 'v', playlist: path.join(live, 'r1_v.m3u8') }], count: 0, produced: 0, ended: true }];
    b.sync();
    assert.doesNotMatch(b.playlist('v'), /PROGRAM-DATE-TIME/, 'a window that never changes program has nothing to stamp');
    write(2, 3, 4);
    b.runs.push({ no: 2, wall: t0 + 16, renditions: [{ key: 'v', playlist: path.join(live, 'r2_v.m3u8') }], count: 0, produced: 0, ended: true });
    b.sync();
    const lines = b.playlist('v').trim().split('\n');
    const d = lines.indexOf('#EXT-X-DISCONTINUITY');
    assert.notEqual(d, -1);
    assert.equal(lines[d + 1], `#EXT-X-PROGRAM-DATE-TIME:${new Date((t0 + 16) * 1000).toISOString()}`, 'the stamp names the instant the new run began');
    assert.equal(lines[d + 3], name(2, 0), 'and it sits on the first segment of the new program, above its EXTINF');
    assert.equal(lines.filter((l) => l.startsWith('#EXT-X-PROGRAM-DATE-TIME')).length, 1, 'once, not on every segment');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
