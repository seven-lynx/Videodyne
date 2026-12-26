import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-rend-'));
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
