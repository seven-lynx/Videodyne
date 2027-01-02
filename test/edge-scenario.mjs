// One channel, run for real through `Broadcaster.loop()` on a mocked clock with a fake encoder behind it, and
// a viewer that polls the playlist every second: the setup the edge cases share.
//
// The schedule is an advert break (one 30 s spot, joined 2 s in), then two 60 s programmes, so a run crosses
// an ad-to-content boundary and a title-to-title boundary. Only `runContent` is replaced - by a call into the
// real `runFfmpeg` with the piece's own `-t` - so everything the loop decides (the cursor, the burst, the
// early release, the ordering of the playlist) is the code that runs on the server.
import fs from 'node:fs';
import path from 'node:path';
import { mock } from 'node:test';
import { tempDir } from './temp-root.mjs';
import { openDb } from '../src/db.js';
import { Broadcaster, rateArg } from '../src/broadcaster.js';
import { parseMediaPlaylist } from '../src/hlscheck.js';
import { fakeEncoders } from './fake-encoder.mjs';

const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

export function channelDb({ ads = [30], programmes = [60, 60], now = Date.now() / 1000 } = {}) {
  const dir = tempDir('vd-edge-');
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries (id,name,path,type,last_scan) VALUES (1,'edge','ms://1','plex',0)").run();
  programmes.forEach((runtime, i) => db.prepare("INSERT INTO items (id,library_id,kind,path,title,runtime,genres,probed) VALUES (?,1,'episode',?,?,?,'[]',1)")
    .run(i + 1, `ms://1/prog${i + 1}`, `Programme ${i + 1}`, runtime));
  ads.forEach((len, i) => db.prepare("INSERT INTO ads (id,title,file,duration,status,kind) VALUES (?,?,?,?,'ready','all')").run(i + 1, `Spot ${i + 1}`, `ms://1/ad${i + 1}`, len));
  db.prepare("INSERT INTO channels (id,key,kind,auto_name,number,enabled) VALUES (1,'edge','classic','Edge',1,1)").run();
  let at = now - 2; // the viewer tunes in two seconds into the spot
  ads.forEach((len, i) => {
    db.prepare("INSERT INTO blocks (channel_id,kind,ad_id,in_point,start,end) VALUES (1,'ad',?,0,?,?)").run(i + 1, at, at + len);
    at += len;
  });
  programmes.forEach((runtime, i) => {
    db.prepare("INSERT INTO blocks (channel_id,kind,item_id,in_point,start,end) VALUES (1,'content',?,0,?,?)").run(i + 1, at, at + runtime);
    at += runtime;
  });
  return { db, dir };
}

/**
 * Run the channel for `seconds` of mocked time. `setup(b, enc)` may change the broadcaster before it starts and
 * `each(b, enc, t)` runs once per polled second (t in seconds from the start). Returns what the viewer saw.
 */
export async function runScenario({ seconds = 140, enc = fakeEncoders(), setup, each, ads, programmes } = {}) {
  const t0 = Date.UTC(2027, 0, 1, 12, 0, 0);
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: t0 });
  const { db, dir } = channelDb({ now: t0 / 1000, ...(ads ? { ads } : {}), ...(programmes ? { programmes } : {}) });
  const b = new Broadcaster(db, 1);
  b.dir = path.join(dir, 'live');
  fs.mkdirSync(b.dir, { recursive: true });
  b.spawnEncoder = enc.spawn;
  b.coldCoverMs = 5000;
  b.playable = async (stored) => `http://edge.invalid/${String(stored).replace(/\W+/g, '_')}`;
  b.runContent = (file, offset, dur, hasAudio, burst) => b.runFfmpeg(['-t', dur.toFixed(3), '-readrate', rateArg(b), '-readrate_initial_burst', burst.toFixed(1)]);
  b.runTuning = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  b.runSlate = (span) => b.runFfmpeg(['-t', Number(span).toFixed(2)]);
  setup?.(b, enc);
  const seen = []; // one row whenever the newest listed segment changes: { t, g, uri }
  const lists = []; // the parsed playlist at every poll
  let loop;
  try {
    loop = b.loop().catch((e) => { throw e; });
    let last = -1;
    for (let t = 0; t <= seconds; t++) {
      b.touch('viewer');
      const text = b.playlist('v');
      if (text) {
        const pl = parseMediaPlaylist(text);
        lists.push({ t, pl });
        const g = pl.mediaSequence + pl.segs.length - 1;
        if (g !== last) { seen.push({ t, g, uri: pl.segs[pl.segs.length - 1].uri }); last = g; }
      }
      each?.(b, enc, t);
      mock.timers.tick(1000);
      await flush();
    }
  } finally {
    b.stop();
    mock.timers.tick(5000);
    await flush();
    mock.timers.reset();
  }
  // the time between one new segment being listed and the next, and what the second one was
  const gaps = seen.slice(1).map((s, i) => ({ from: seen[i].uri, to: s.uri, t: s.t, gap: s.t - seen[i].t }));
  return { b, enc, db, dir, seen, gaps, lists, maxGap: gaps.reduce((m, g) => Math.max(m, g.gap), 0), loop };
}

export const cleanup = (r) => { try { r.db.close?.(); } catch { /* closed */ } fs.rmSync(r.dir, { recursive: true, force: true }); };
