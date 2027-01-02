import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { inferChannels } from '../src/channels.js';
import { ensureChannelSchedule } from '../src/scheduler.js';
import { entriesFrom, ytPath, isYtPath, scanYoutubeLibrary, resolveYt, forgetYt, playableFor } from '../src/youtube.js';

// A YouTube channel is a library of addresses: the scan reads a listing and stores `yt:<videoId>`, and
// playing one resolves a link at air time. yt-dlp is injected into both halves, so no test here spawns
// it and none needs the network - the end-to-end run is the container's, which is where yt-dlp exists
// (docs/STARTER.md). What a fixture cannot prove is that YouTube still serves a channel; what it can is
// that a listing of any shape becomes the right rows.

const URL = 'https://www.youtube.com/@a-channel';

// One channel as yt-dlp describes it: a plain video, a live stream, an upcoming premiere, an entry with
// no duration, a repeated id and something that is not a video id at all.
const LISTING = {
  id: 'UCnot-a-real-channel',
  title: 'A Channel',
  entries: [
    { id: 'aaaaaaaaaaa', title: 'The  First  Video ', duration: 601 },
    { id: 'bbbbbbbbbbb', title: 'A live one', duration: 0, is_live: true },
    { id: 'ccccccccccc', title: 'An upcoming one', duration: null, live_status: 'is_upcoming' },
    { id: 'ddddddddddd', title: 'No duration', duration: null },
    { id: 'aaaaaaaaaaa', title: 'The First Video (repeat)', duration: 601 },
    { id: 'eeeeeeeeeee', title: 'A second video', duration: 120.4 },
    { id: 'short', title: 'not a video id', duration: 300 },
  ],
};

const listOf = (...entries) => ({ entries });
const execOf = (json) => async () => ({ code: 0, out: JSON.stringify(json), err: '' });

function fresh() {
  const dir = tempDir('wbtv-youtube-');
  const db = openDb(dir);
  return { db, done: () => { db.close?.(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** The `libraries` row the add route writes for a channel: its path is the URL, and no folder is involved. */
const addLib = (db) => Number(db.prepare("INSERT INTO libraries(name,path,type) VALUES('a-channel',?,'youtube')").run(URL).lastInsertRowid);
const asLib = (id) => ({ id, name: 'a-channel', path: URL, type: 'youtube' });

test('a flat listing becomes yt: items, and the unplayable entries stay out', () => {
  const items = entriesFrom(LISTING);
  assert.deepEqual(items.map((i) => i.path), ['yt:aaaaaaaaaaa', 'yt:eeeeeeeeeee'], 'a live, upcoming or duration-less entry cannot be placed on a channel');
  assert.deepEqual(items.map((i) => i.runtime), [601, 120], 'the runtime is the listing\'s own duration, rounded');
  assert.equal(items[0].title, 'The First Video', 'a guide shows a title on one line, so runs of whitespace collapse');
  assert.equal(isYtPath(items[0].path), true);
  assert.equal(isYtPath('https://archive.org/download/x/y.mp4'), false);
  assert.equal(ytPath('x'), 'yt:x');
  assert.deepEqual(entriesFrom({ entries: null }), [], 'a channel with nothing in it is an empty listing, not a crash');
  assert.deepEqual(entriesFrom({}), []);
});

test('a long-video listing keeps only full games, and dates them', () => {
  const listing = {
    entries: [
      { id: 'ggggggggggg', title: 'A full game', duration: 7200, timestamp: 1700000000 },
      { id: 'hhhhhhhhhhh', title: 'Highlights', duration: 600, timestamp: 1700000000 },
    ],
  };
  const items = entriesFrom(listing, { minRuntime: 40 * 60 });
  assert.deepEqual(items.map((i) => i.path), ['yt:ggggggggggg'], 'a 40-minute minimum let a highlights clip into a replay channel');
  assert.equal(items[0].aired, '2023-11-14', 'the upload date is what orders a replay channel');
  assert.equal(entriesFrom(listing)[0].aired, '2023-11-14', 'the default listing loses the upload date');
  assert.equal(entriesFrom({ entries: [{ id: 'iiiiiiiiiii', title: 'No date', duration: 7200 }] })[0].aired, null);
});

test('a replay scan writes films, not clips, and a rescan is free', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    const listing = execOf({
      entries: [
        { id: 'ggggggggggg', title: 'A full game', duration: 7200, timestamp: 1700000000 },
        { id: 'hhhhhhhhhhh', title: 'Highlights', duration: 600, timestamp: 1700000000 },
      ],
    });
    await scanYoutubeLibrary(db, lib, {}, { exec: listing, minRuntime: 40 * 60, kind: 'movie' });
    const rows = db.prepare('SELECT kind,path,title,runtime,aired FROM items WHERE library_id=?').all(lib.id).map((r) => ({ ...r }));
    assert.deepEqual(rows, [{ kind: 'movie', path: 'yt:ggggggggggg', title: 'A full game', runtime: 7200, aired: '2023-11-14' }], 'a replay channel kept a highlight or stored the game as a clip');
    const again = {};
    await scanYoutubeLibrary(db, lib, again, { exec: listing, minRuntime: 40 * 60, kind: 'movie' });
    assert.equal(again.changed, 0, 'a rescan of the same replay listing counted changes');
  } finally { done(); }
});

test('a scan writes the videos, and a second scan of the same listing writes nothing', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    const first = {};
    await scanYoutubeLibrary(db, lib, first, { exec: execOf(LISTING) });
    const rows = db.prepare('SELECT kind,path,title,runtime,probed FROM items WHERE library_id=? ORDER BY path').all(lib.id);
    assert.equal(rows.length, 2);
    assert.equal(rows.every((r) => r.kind === 'clip'), true, 'a channel of unrelated uploads is clips, not episodes of a show nobody made');
    assert.equal(rows.every((r) => r.probed === 1), true, 'the listing already gave the runtime, so no ffprobe is needed');
    assert.deepEqual(rows.map((r) => r.runtime), [601, 120]);
    assert.equal(first.files, 2);

    const again = {};
    await scanYoutubeLibrary(db, lib, again, { exec: execOf(LISTING) });
    assert.equal(again.changed, 0, 'a rescan of the same channel counted changes');
    assert.equal(again.removed, undefined, 'a rescan removed rows');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, 2);
  } finally { done(); }
});

test('a title that moved is updated, and a video the channel dropped leaves', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    await scanYoutubeLibrary(db, lib, {}, { exec: execOf(LISTING) });
    const prog = {};
    await scanYoutubeLibrary(db, lib, prog, { exec: execOf(listOf(
      { id: 'aaaaaaaaaaa', title: 'Renamed', duration: 601 },
      { id: 'fffffffffff', title: 'Brand new', duration: 60 },
    )) });
    const rows = db.prepare('SELECT path,title FROM items WHERE library_id=? ORDER BY path').all(lib.id).map((r) => ({ path: r.path, title: r.title }));
    assert.deepEqual(rows, [{ path: 'yt:aaaaaaaaaaa', title: 'Renamed' }, { path: 'yt:fffffffffff', title: 'Brand new' }]);
    assert.equal(prog.changed, 2, 'the rename and the new video are both changes');
    assert.equal(prog.removed, 1, 'a video the channel dropped was left behind');
  } finally { done(); }
});

test('a listing that comes back empty leaves the library alone', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    await scanYoutubeLibrary(db, lib, {}, { exec: execOf(LISTING) });
    // a sign-in wall, a renamed channel and an offline network all answer with nothing: believing them
    // would empty the channel for a reason nobody watching it could see
    await assert.rejects(scanYoutubeLibrary(db, lib, {}, { exec: execOf({ entries: [] }) }), /listed no playable video/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=?').get(lib.id).n, 2, 'an empty listing emptied the channel');
  } finally { done(); }
});

test('a channel with no yt-dlp, or one yt-dlp refuses, says why', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    const missing = async () => ({ code: -1, out: '', err: 'spawn yt-dlp ENOENT' });
    await assert.rejects(scanYoutubeLibrary(db, lib, {}, { exec: missing }), /yt-dlp is not installed: install it from Setup > Diagnostics, or set YTDLP_PATH/, 'a missing binary must name the Diagnostics button first and the setting second');
    const refused = async () => ({ code: 1, out: '', err: 'WARNING: something\nERROR: [youtube] @a-channel: This channel does not exist' });
    await assert.rejects(scanYoutubeLibrary(db, lib, {}, { exec: refused }), /This channel does not exist/, "the last line of yt-dlp's error is the one worth showing");
    const notJson = async () => ({ code: 0, out: 'not json', err: '' });
    await assert.rejects(scanYoutubeLibrary(db, lib, {}, { exec: notJson }), /was not JSON/);
  } finally { done(); }
});

test('a video is resolved once, and an answer with two URLs is the pair the broadcaster plays', async () => {
  const calls = [];
  const one = async (cmd, args) => { calls.push(args[args.length - 1]); return { code: 0, out: 'https://rr1.googlevideo.com/a\n', err: '' }; };
  assert.equal(await resolveYt('yt:ggggggggggg', { exec: one }), 'https://rr1.googlevideo.com/a');
  assert.equal(await resolveYt('yt:ggggggggggg', { exec: one }), 'https://rr1.googlevideo.com/a');
  assert.equal(calls.length, 1, 'a second tune-in re-resolved the link instead of using the cache');
  assert.match(calls[0], /watch\?v=ggggggggggg$/, 'the resolved address is the video id, never the stored path');

  // Many uploads above 720p are served only as a video track plus an audio track. That is not a refusal any
  // more: the broadcaster plays the two as two inputs (`src/broadcaster.js` `runContent`), the shape the live
  // path already took, so a picture without its sound is never what comes back.
  const two = async () => ({ code: 0, out: 'https://rr1.googlevideo.com/v\nhttps://rr1.googlevideo.com/a\n', err: '' });
  assert.deepEqual(await resolveYt('yt:hhhhhhhhhhh', { exec: two }), ['https://rr1.googlevideo.com/v', 'https://rr1.googlevideo.com/a']);

  const dead = async () => ({ code: 1, out: '', err: 'ERROR: Video unavailable' });
  assert.equal(await resolveYt('yt:iiiiiiiiiii', { exec: dead }), null);
  assert.equal(await resolveYt('yt:iiiiiiiiiii', { exec: () => { throw new Error('resolved a video that just failed'); } }), null, 'a failure is remembered briefly, so a loop cannot hammer yt-dlp');
});

test('forgetYt is what a failed run asks for, and the next answer is held back briefly', async () => {
  const ok = async () => ({ code: 0, out: 'https://rr1.googlevideo.com/k\n', err: '' });
  assert.equal(await resolveYt('yt:kkkkkkkkkkk', { exec: ok }), 'https://rr1.googlevideo.com/k');
  forgetYt('yt:kkkkkkkkkkk');
  assert.equal(await resolveYt('yt:kkkkkkkkkkk', { exec: () => { throw new Error('re-resolved the moment a run failed'); } }), null);
});

test('a retry behind the tuning card asks again instead of reading the failed answer', async () => {
  let calls = 0;
  const dead = async () => { calls++; return { code: 1, out: '', err: 'ERROR: Video unavailable' }; };
  assert.equal(await resolveYt('yt:ooooooooooo', { exec: dead }), null);
  assert.equal(await resolveYt('yt:ooooooooooo', { exec: dead }), null);
  assert.equal(calls, 1, 'a second look at a failure did not wait for FAIL_TTL, so a loop can hammer yt-dlp');
  assert.equal(await resolveYt('yt:ooooooooooo', { exec: dead, fresh: true }), null);
  assert.equal(calls, 2, 'the broadcaster\'s retry behind a card read the cached failure instead of asking again');
});

test('a refused video is counted, says why once, and never puts a key in the reason', async () => {
  const { ytResolveStatus } = await import('../src/youtube.js');
  const before = ytResolveStatus().failed;
  const said = [];
  const orig = console.error;
  console.error = (...a) => said.push(a.join(' '));
  try {
    const refused = async () => ({ code: 1, out: '', err: 'WARNING: falling back\nERROR: Sign in to confirm you are not a bot' });
    assert.equal(await resolveYt('yt:lllllllllll', { exec: refused }), null);
    assert.equal(ytResolveStatus().failed, before + 1, 'a refusal is not counted, so Setup > Diagnostics cannot report it');
    assert.match(ytResolveStatus().reason, /Sign in to confirm you are not a bot/, "the reason on the wire is not the last line yt-dlp left");
    forgetYt('yt:lllllllllll');
    assert.equal(await resolveYt('yt:lllllllllll', { exec: refused }), null);
    assert.equal(said.filter((l) => l.includes('lllllllllll')).length, 1, 'the same reason was logged twice, so a dead channel floods the log');

    const leaky = async () => ({ code: 1, out: '', err: 'ERROR: HTTP 403 from http://h:8096/a?api_key=SECRET9' });
    assert.equal(await resolveYt('yt:nnnnnnnnnnn', { exec: leaky }), null);
    assert.ok(!/SECRET9/.test(ytResolveStatus().reason), 'the reason put a media-server key on the wire');
  } finally { console.error = orig; }
});

test('a yt-dlp that does not know the flag is retried without it', async () => {
  const seen = [];
  const older = async (cmd, args) => {
    seen.push(args);
    if (args.includes('--js-runtimes')) return { code: 2, out: '', err: 'usage: yt-dlp [...]\nyt-dlp: error: unrecognized arguments: --js-runtimes node' };
    return { code: 0, out: 'https://rr1.googlevideo.com/m\n', err: '' };
  };
  assert.equal(await resolveYt('yt:mmmmmmmmmmm', { exec: older }), 'https://rr1.googlevideo.com/m', 'one unsupported flag made every video unplayable');
  assert.equal(seen.length, 2, 'the retry must happen exactly once');
  assert.ok(!seen[1].includes('--js-runtimes'), 'the retry must drop the flag');
  // the ladder the retry carries is the same one, at the setting's height (`src/yt-format.js`): a retry that
  // changed the format as well as the flag would be two changes in one answer
  const ladder = seen[1][seen[1].indexOf('-f') + 1];
  assert.match(ladder, /^b\[height<=1080\]\/b\[height<=720\]\//, `the format ladder changed: ${ladder}`);
});

test('a plain path is passed straight through, so only a yt: item costs a resolve', async () => {
  const { db, done } = fresh();
  try {
    const file = path.join('media', 'A Film.mkv');
    assert.equal(await playableFor(db, file, { exec: () => { throw new Error('resolved a local file'); } }), file);
    const ok = async () => ({ code: 0, out: 'https://rr1.googlevideo.com/z\n', err: '' });
    assert.equal(await playableFor(db, 'yt:jjjjjjjjjjj', { exec: ok }), 'https://rr1.googlevideo.com/z');
  } finally { done(); }
});

test('a replay library is one channel, under the Custom chip and not a chip of its own', async () => {
  const { db, done } = fresh();
  try {
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES('NFL Replays',?,'youtube_games','NFL Replays','single')").run(URL).lastInsertRowid);
    const lib = { id, name: 'NFL Replays', path: URL, type: 'youtube_games' };
    await scanYoutubeLibrary(db, lib, {}, {
      exec: execOf({ entries: [{ id: 'ggggggggggg', title: 'A full game', duration: 7200, timestamp: 1700000000 }] }),
      minRuntime: 40 * 60,
      kind: 'movie',
    });
    inferChannels(db);
    const rows = db.prepare('SELECT auto_name,kind,item_count,grp FROM channels WHERE item_count > 0').all().map((r) => ({ ...r }));
    assert.deepEqual(rows, [{ auto_name: 'NFL Replays', kind: 'movie', item_count: 1, grp: 'Custom' }], 'a replay channel became a chip of its own or a genre channel');
  } finally { done(); }
});

test('a replay channel plays the newest upload first', async () => {
  const { db, done } = fresh();
  try {
    const id = Number(db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES('NFL Replays',?,'youtube_games','NFL Replays','single')").run(URL).lastInsertRowid);
    const lib = { id, name: 'NFL Replays', path: URL, type: 'youtube_games' };
    await scanYoutubeLibrary(db, lib, {}, {
      exec: execOf({ entries: [
        { id: 'ggggggggggg', title: 'Newest game', duration: 7200, timestamp: 1700000000 },
        { id: 'hhhhhhhhhhh', title: 'Older game', duration: 7200, timestamp: 1690000000 },
        { id: 'iiiiiiiiiii', title: 'Oldest game', duration: 7200, timestamp: 1680000000 },
      ] }),
      minRuntime: 40 * 60,
      kind: 'movie',
    });
    inferChannels(db);
    const ch = db.prepare("SELECT id FROM channels WHERE auto_name='NFL Replays'").get();
    ensureChannelSchedule(db, ch.id);
    const first = db.prepare('SELECT i.title FROM programmes p JOIN items i ON i.id=p.item_id WHERE p.channel_id=? ORDER BY p.start LIMIT 1').get(ch.id);
    assert.equal(first.title, 'Newest game', 'a replay channel did not start with the most recent upload');
  } finally { done(); }
});

test('a channel library becomes one channel, with its videos on it', async () => {
  const { db, done } = fresh();
  try {
    const lib = asLib(addLib(db));
    await scanYoutubeLibrary(db, lib, {}, { exec: execOf(LISTING) });
    inferChannels(db);
    const rows = db.prepare('SELECT kind, item_count FROM channels WHERE item_count > 0').all();
    assert.equal(rows.length, 1, 'a clips library is a channel of its own, never a genre or decade split');
    assert.equal(rows[0].kind, 'clips');
    assert.equal(rows[0].item_count, 2);
  } finally { done(); }
});
