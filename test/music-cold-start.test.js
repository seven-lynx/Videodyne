import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { Broadcaster } from '../src/broadcaster.js';

// A music channel is nothing but `yt:` items, and a cold one pays two network waits before its first
// frame: the yt-dlp resolve (up to 45 s) and the ffprobe of the address it answers. `/live/:id/index.m3u8`
// holds the first playlist request for 9 seconds and then up to 25, and answers 503 while no segment
// exists - so the Fire TV proof of 2026-12-29 watched channels 500 and 501 sit on a black screen under
// the app's own "Tuning" line, byte-identical at 5, 15 and 20 seconds. These cases hold the rule that
// closes that gap without a network, an encoder or a port: the card covers the wait, and only a piece
// that answered nothing is counted as a cold failure.

function channelDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-cold-'));
  const db = openDb(dir);
  db.prepare("INSERT INTO libraries (id,name,path,type,last_scan) VALUES (1,'curator','https://www.youtube.com/@x','youtube',0)").run();
  db.prepare("INSERT INTO items (id,library_id,kind,path,title,artist,runtime,genres,probed) VALUES (1,1,'musicvideo','yt:abc123','Favorite Psycho','Qing Madi',240,'[\"afrobeats\"]',1)").run();
  db.prepare("INSERT INTO channels (id,key,kind,auto_name,number,enabled) VALUES (500,'sunbird','music','Sunbird',500,1)").run();
  const now = Date.now() / 1000;
  db.prepare("INSERT INTO blocks (channel_id,kind,item_id,in_point,start,end) VALUES (500,'content',1,0,?,?)").run(now - 30, now + 600);
  return { db, dir };
}

test('a piece that answered nothing is not the same as one that is still resolving', async () => {
  const { db, dir } = channelDb();
  const b = new Broadcaster(db, 500);
  b.dir = fs.mkdtempSync(path.join(dir, 'live-'));
  b.coldCoverMs = 30;

  b.playable = async () => null;
  assert.equal(await b.coldState('yt:abc123'), 'nothing', 'a withdrawn video must reach the failure path');

  // a media-server row answers from the facts its scan stored, so this is a resolve that did land
  b.playable = async () => 'http://192.0.2.10/clip.mp4';
  assert.equal(await b.coldState('ms://plex/media/1'), 'ready');

  // and this is the cold one: nothing has answered yet, and the budget runs out first
  b.playable = () => new Promise(() => {});
  assert.equal(await b.coldState('yt:abc123'), 'waiting');
});

test('a cold channel puts its card up instead of waiting for the resolve', async () => {
  const { db, dir } = channelDb();
  const b = new Broadcaster(db, 500);
  b.dir = fs.mkdtempSync(path.join(dir, 'live-'));
  b.coldCoverMs = 10;
  b.playable = () => new Promise(() => {}); // a resolve that never comes back
  const cards = [];
  // the encoder is the one thing this case does not have: the card's own run is what it stands in for
  b.runTuning = (span) => { cards.push(span); b.stopped = true; return Promise.resolve(span); };

  await b.loop();

  assert.deepEqual(cards, [6], 'the card went out, and for the cover span rather than a whole slot');
  assert.equal(b.coldFails, 0, 'a resolve still in flight was counted as a failed piece');
});
