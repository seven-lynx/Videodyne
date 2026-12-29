import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { syncLiveChannels } from '../src/channels.js';
import { Broadcaster, createReaper, tuneIn } from '../src/broadcaster.js';

test('channels whose stream has gone are deleted and free their number', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-live-'));
  const db = openDb(dir);
  try {
    db.prepare("INSERT INTO libraries(id,name,path,type) VALUES(1,'News','http://example.test/list.m3u','iptv')").run();
    const ins = db.prepare("INSERT INTO live_streams(library_id,name,url,src_kind,alive) VALUES(1,?,?,'hls',1)");
    ins.run('Stream A', 'http://example.test/a.m3u8');
    ins.run('Stream B', 'http://example.test/b.m3u8');
    // a leftover from a playlist that has since been removed: a live channel with no stream behind it
    db.prepare("INSERT INTO channels(key,kind,auto_name,number,enabled,item_count) VALUES('live:999','live','Old stream',601,1,1)").run();

    syncLiveChannels(db);

    const keys = db.prepare("SELECT key FROM channels WHERE kind='live' ORDER BY key").all().map((r) => r.key);
    assert.equal(keys.includes('live:999'), false, 'the orphan is gone');
    assert.equal(keys.length, 2, 'both real streams have a channel');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM live_streams WHERE channel_id IS NOT NULL').get().n, 2);
    // running it again changes nothing
    syncLiveChannels(db);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM channels WHERE kind='live'").get().n, 2);
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A ten-segment playlist with a two-segment window: window + 6 stay listed and the files that fell out are
// gone before sync() returns. The pre-fix code deleted them from an fs.rm callback, so on every platform the
// assertion below ran before the unlink did, and on Windows the callback's error was thrown away.
test('sync trims the segment list and removes the files it dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sync-'));
  const db = openDb(dir);
  const live = path.join(dir, 'live');
  fs.mkdirSync(live);
  const name = (i) => `r1_${String(i).padStart(5, '0')}.ts`;
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:4'];
  for (let i = 0; i < 10; i++) {
    fs.writeFileSync(path.join(live, name(i)), 'x');
    lines.push('#EXTINF:4.000,', name(i));
  }
  const playlist = path.join(live, 'r1.m3u8');
  fs.writeFileSync(playlist, lines.join('\n') + '\n');
  const b = new Broadcaster(db, 1);
  b.dir = live;
  b.windowSegs = 2;
  b.runs = [{ playlist, count: 0, produced: 0, ended: false }];
  try {
    b.sync();
    assert.equal(b.segs.length, 8, 'window + 6 segments stay listed');
    assert.equal(fs.existsSync(path.join(live, name(0))), false, 'the first dropped file is gone');
    assert.equal(fs.existsSync(path.join(live, name(1))), false);
    assert.equal(fs.existsSync(path.join(live, name(2))), true, 'a listed segment keeps its file');
    assert.equal(b.retire.pending(), 0, 'nothing was held, so nothing is waiting for a retry');
  } finally {
    b.stopped = true;
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The failure is injected so it is the same on every platform: EPERM is what this Windows box returns when a
// second program holds the file (measured 2026-11-23, Node 24.18.1), and EBUSY is its documented sibling.
test('a segment the OS still holds is parked and retried, not leaked', () => {
  const logged = [];
  const gone = [];
  let busy = 2; // two failures, then the file comes free
  const reaper = createReaper({
    rm: (file) => {
      if (busy > 0) { busy--; throw Object.assign(new Error('still open'), { code: 'EPERM' }); }
      gone.push(file);
    },
    tries: 3,
    log: (m) => logged.push(m),
  });
  reaper.drop('a.ts');
  assert.equal(reaper.pending(), 1, 'a held file is parked instead of forgotten');
  assert.deepEqual(gone, []);
  reaper.drain();
  assert.equal(reaper.pending(), 1, 'still held after the second attempt');
  reaper.drain();
  assert.deepEqual(gone, ['a.ts'], 'the third attempt removed it');
  assert.equal(reaper.pending(), 0);
  assert.deepEqual(logged, [], 'a file that came free is not reported');
});

test('a segment that never comes free is reported once and the retry list stays bounded', () => {
  const logged = [];
  const reaper = createReaper({
    rm: () => { throw Object.assign(new Error('still open'), { code: 'EBUSY' }); },
    tries: 2,
    cap: 2,
    log: (m) => logged.push(m),
  });
  reaper.drop('a.ts');
  reaper.drain();
  assert.equal(reaper.pending(), 1, 'one retry is still owed');
  reaper.drain();
  assert.equal(reaper.pending(), 0, 'given up after its retries');
  assert.equal(logged.length, 1, 'reported once, not on every sync');
  assert.match(logged[0], /a\.ts/);
  for (const f of ['b.ts', 'c.ts', 'd.ts']) reaper.drop(f);
  assert.equal(reaper.pending(), 2, 'the list is capped, so a long session cannot grow it');
});

// A folder a player still holds is the one removal that used to cost the viewer the channel: the wipe threw out of
// start(), so the tune-in died. Injected for the same reason as the reaper's rm - a held file cannot be made on demand.
test('a live folder the OS will not release is left behind and the channel starts in the next one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-start-'));
  const db = openDb(dir);
  try {
    const b = new Broadcaster(db, 1);
    b.dir = path.join(dir, 'live', '1_1');
    b.loop = async () => { /* this case measures the folder, not the schedule */ };
    b.rm = () => { throw Object.assign(new Error('still open'), { code: 'EPERM' }); };
    b.start();
    try {
      assert.notEqual(b.dir, path.join(dir, 'live', '1_1'), 'the held folder is not reused');
      assert.match(path.basename(b.dir), /^1_\d+$/, 'the fallback is still this channel\'s own folder');
      assert.equal(fs.existsSync(b.dir), true, 'the channel starts in it instead of failing to start');
    } finally {
      b.stop();
    }

    // the wipe itself is unchanged: a folder that can be cleaned is kept, and the segments of the last run go
    const kept = path.join(dir, 'live', '2_1');
    const b2 = new Broadcaster(db, 2);
    b2.dir = kept;
    b2.loop = async () => { /* as above */ };
    fs.mkdirSync(kept, { recursive: true });
    fs.writeFileSync(path.join(kept, 'r1_00000.ts'), 'x');
    b2.start();
    try {
      assert.equal(b2.dir, kept, 'a folder that can be cleaned is the one it starts in');
      assert.equal(fs.existsSync(path.join(kept, 'r1_00000.ts')), false, 'the old segments are wiped');
    } finally {
      b2.stop();
    }
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The observed leak: a run stopped while the OS held one of its files, the single removal attempt logged the
// failure, and the next tune-in took a new folder number and never looked at the old one. The folder sat at 89
// files and 40 MB. A stopped instance is never in `live` (tuneIn keeps one broadcaster per channel), so the
// siblings a start sees are exactly the folders its predecessors left.
test('a live folder a stopped run left behind is swept when the channel starts in its next folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sweep-'));
  const db = openDb(dir);
  try {
    const live = path.join(dir, 'live');
    const stale = path.join(live, '1_1');
    fs.mkdirSync(stale, { recursive: true });
    fs.writeFileSync(path.join(stale, 'r1_00000.ts'), 'x');
    const b = new Broadcaster(db, 1);
    b.dir = path.join(live, '1_2');
    b.loop = async () => { /* this case measures the folder, not the schedule */ };
    b.stopDelayMs = 0;
    b.start();
    try {
      assert.equal(fs.existsSync(stale), false, 'the stopped run\'s folder is gone');
      assert.equal(fs.existsSync(b.dir), true, 'the channel still starts in its own folder');
    } finally {
      b.stop();
    }
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The sweep is only safe because a channel's own folder is skipped and the name has to carry the channel's
// id: channel 1 must not reach channel 10's folder, and 10's live run must outlive 1's tune-in.
test('the sweep leaves this run\'s folder and another channel\'s folder alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-sweep-scope-'));
  const db = openDb(dir);
  try {
    const live = path.join(dir, 'live');
    const stale = path.join(live, '1_1');
    const otherChannel = path.join(live, '10_1');
    const mine = path.join(live, '1_2');
    for (const p of [stale, otherChannel]) {
      fs.mkdirSync(p, { recursive: true });
      fs.writeFileSync(path.join(p, 'r1_00000.ts'), 'x');
    }
    const b = new Broadcaster(db, 1);
    b.dir = mine;
    b.loop = async () => { /* this case measures the folders, not the schedule */ };
    fs.mkdirSync(mine, { recursive: true });
    b.start();
    try {
      assert.equal(fs.existsSync(stale), false, 'the stopped run of this channel is swept');
      assert.equal(fs.existsSync(otherChannel), true, 'a channel whose id merely starts with this one is untouched');
      assert.equal(fs.existsSync(mine), true, 'the folder this run starts in is untouched');
    } finally {
      b.stop();
    }
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// One removal attempt is the bug: the Windows handle can outlive `maxRetries` by a moment, and the failure
// was final. The injected rm is the removal the class uses, so the retry is held without a real lock.
test('a folder the OS holds at the first stop attempt is retried before it is called left behind', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-retry-'));
  const db = openDb(dir);
  try {
    const b = new Broadcaster(db, 1);
    b.dir = path.join(dir, 'live', '1_1');
    fs.mkdirSync(b.dir, { recursive: true });
    fs.writeFileSync(path.join(b.dir, 'r1_00000.ts'), 'x');
    b.proc = null;
    b.stopDelayMs = 0;
    b.stopRetryMs = 10;
    let attempts = 0;
    b.rm = () => {
      attempts++;
      if (attempts === 1) throw Object.assign(new Error('still open'), { code: 'EPERM' });
      fs.rmSync(b.dir, { recursive: true, force: true });
    };
    b.stop();
    // Wait for the retry rather than for 60 ms: the retry is scheduled at stopRetryMs and a loaded suite
    // can land it later, which is what made this case lose under `npm test` (issues #440, #447).
    const deadline = Date.now() + 5000;
    while (attempts < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(attempts, 2, 'the held folder is attempted a second time');
    assert.equal(fs.existsSync(b.dir), false, 'the second attempt removed it');
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The direct cause: stop() deleted 500 ms after SIGKILL, while the encoder was the program holding the files.
// Waiting for its close is the event that says the handles are gone; the cap covers a child that never reports.
test('stop removes the folder only after the encoder reports close', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-close-'));
  const db = openDb(dir);
  try {
    const b = new Broadcaster(db, 1);
    b.dir = path.join(dir, 'live', '1_1');
    fs.mkdirSync(b.dir, { recursive: true });
    fs.writeFileSync(path.join(b.dir, 'r1_00000.ts'), 'x');
    const child = new EventEmitter();
    child.exitCode = null;
    child.kill = () => { /* the close event is what this case measures */ };
    b.proc = child;
    b.stopDelayMs = 0;
    b.stopHoldMs = 80;
    b.stopRetryMs = 10;
    let open = true;
    b.rm = () => {
      if (open) throw Object.assign(new Error('still open'), { code: 'EPERM' });
      fs.rmSync(b.dir, { recursive: true, force: true });
    };
    b.stop();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(fs.existsSync(b.dir), true, 'the folder is not removed while the encoder may hold it');
    open = false;
    child.emit('close');
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(fs.existsSync(b.dir), false, 'the close event is what lets the removal proceed');
  } finally {
    db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The other half of #25: the map used to take the entry before start() could throw, so one failed tune-in left a
// broadcaster that had never started for every later viewer to inherit.
test('a tune-in whose start throws leaves the map empty for the next viewer', () => {
  const live = new Map();
  const dead = { start() { throw new Error('no folder'); } };
  assert.throws(() => tuneIn(live, 7, () => dead), /no folder/);
  assert.equal(live.size, 0, 'nothing poisoned: the next viewer starts the channel again');

  let built = 0;
  const ok = { starts: 0, start() { this.starts++; } };
  const first = tuneIn(live, 7, () => { built++; return ok; });
  assert.equal(first, ok, 'a tune-in returns the broadcaster it started');
  assert.equal(tuneIn(live, 7, () => { throw new Error('must not build twice'); }), ok, 'the second viewer shares it');
  assert.equal(built, 1, 'built once');
  assert.equal(ok.starts, 1, 'started once');
  assert.equal(live.get(7), ok);
});
