import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
import { SCHEMA } from '../src/db.js';
import { registerTracks, trackState } from '../src/tracks.js';

// A viewer's audio choice is answered from the same block, the same probe and the same settings the
// broadcaster uses, so a switched track and the broadcast can never describe one programme differently.
// Every fixture sits minutes away from now and from any boundary: these cases are about the answer,
// never about two readings of the clock.
//
// The probe is injected. A real media file is not a unit test, and the `409` case exists only because
// something was asked what the file carries.
//
// `trackState` is tested here rather than through `GET /api/status?channel=`, which folds its answer in
// with one line in `src/server.js`: that file binds a port, so nothing injects it.

const EP = '/media/lib/show/s1e1.mkv';
const ONE = '/media/lib/show/mono.mkv'; // an episode that only carries English
const FILM = '/media/lib/films/a.mkv';

const audio = (...langs) => ({ audio: langs.map((lang) => ({ lang, title: '', default: false })), subs: [], size: 0 });
const PROBES = { [EP]: audio('eng', 'jpn'), [ONE]: audio('eng'), [FILM]: audio('eng', 'jpn') };
const probe = async (file) => PROBES[file] || null;

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const now = Date.now() / 1000;
  db.prepare("INSERT INTO libraries (id, name, path, type) VALUES (1, 'lib', '/media/lib', 'tv')").run();
  db.prepare("INSERT INTO shows (id, library_id, path, title) VALUES (10, 1, '/media/lib/show', 'The Show')").run();
  db.prepare(`INSERT INTO items (id, library_id, show_id, kind, path, title, runtime) VALUES
    (100, 1, 10, 'episode', ?, 'Pilot', 1400), (101, 1, 10, 'episode', ?, 'Mono', 1400)`).run(EP, ONE);
  db.prepare("INSERT INTO items (id, library_id, kind, path, title, runtime) VALUES (200, 1, 'movie', ?, 'A Film', 5400)").run(FILM);
  const chan = db.prepare("INSERT INTO channels (id, key, kind, auto_name, enabled) VALUES (?, ?, 'tv', ?, 1)");
  chan.run(1, 'tv:one', 'One');   // an episode that carries Japanese
  chan.run(2, 'tv:two', 'Two');   // a film
  chan.run(3, 'tv:quiet', 'Quiet'); // enabled, nothing airing
  chan.run(4, 'tv:four', 'Four');  // an episode that carries English only
  const air = db.prepare("INSERT INTO blocks (channel_id, programme_id, kind, item_id, start, end) VALUES (?, NULL, 'content', ?, ?, ?)");
  air.run(1, 100, now - 600, now + 600);
  air.run(2, 200, now - 600, now + 600);
  air.run(4, 101, now - 600, now + 600);
  const app = Fastify();
  registerTracks(app, db, { probe });
  return { db, app };
}

const pref = (db) => db.prepare('SELECT audio_pref FROM shows WHERE id=10').get().audio_pref;

test('a track picked for an episode is stored on its show, and the audience hears it', async () => {
  const { db, app } = setup();
  const before = await trackState(db, 1, { probe });
  const r = await app.inject({ method: 'POST', url: '/api/channels/1/track', payload: { track: 'ja' } });
  const after = await trackState(db, 1, { probe });
  await app.close();
  assert.equal(r.statusCode, 200);
  // `ja` and `jpn` are one language, and the answer names the fitted one
  assert.deepEqual(r.json(), { track: 'jpn', saved: 'show' });
  assert.equal(pref(db), 'jpn');
  // the fixture carries English first, so only the stored choice can move what is being used
  assert.deepEqual(before, { track: 'eng', saved: 'once' });
  assert.deepEqual(after, { track: 'jpn', saved: 'show' });
});

test('a film answers saved:once and stores nothing', async () => {
  const { db, app } = setup();
  const r = await app.inject({ method: 'POST', url: '/api/channels/2/track', payload: { track: 'jpn' } });
  const after = await trackState(db, 2, { probe });
  await app.close();
  assert.deepEqual(r.json(), { track: 'jpn', saved: 'once' });
  // nothing was written: a film has no show to remember it on, so the schedule still chooses English
  assert.deepEqual(after, { track: 'eng', saved: 'once' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shows WHERE audio_pref IS NOT NULL').get().n, 0);
});

test('a track the airing file does not carry is refused, and the stored choice stays as it was', async () => {
  const { db, app } = setup();
  const r = await app.inject({ method: 'POST', url: '/api/channels/4/track', payload: { track: 'jpn' } });
  await app.close();
  assert.equal(r.statusCode, 409);
  assert.deepEqual(r.json().tracks, ['eng']);
  assert.equal(pref(db), null);
});

test('DELETE forgets the show choice, and a film has nothing to forget', async () => {
  const { db, app } = setup();
  await app.inject({ method: 'POST', url: '/api/channels/1/track', payload: { track: 'jpn' } });
  assert.equal(pref(db), 'jpn');
  const gone = await app.inject({ method: 'DELETE', url: '/api/channels/1/track' });
  const film = await app.inject({ method: 'DELETE', url: '/api/channels/2/track' });
  await app.close();
  assert.deepEqual(gone.json(), { forgotten: true });
  assert.equal(pref(db), null);
  assert.deepEqual(film.json(), { forgotten: false });
});

test('a channel with nothing to pick, an unknown channel and a bodiless request are refused, not guessed', async () => {
  const { db, app } = setup();
  const quiet = await app.inject({ method: 'POST', url: '/api/channels/3/track', payload: { track: 'jpn' } });
  const ghost = await app.inject({ method: 'DELETE', url: '/api/channels/99/track' });
  const empty = await app.inject({ method: 'POST', url: '/api/channels/1/track', payload: { track: '  ' } });
  const silent = await trackState(db, 3, { probe });
  await app.close();
  assert.equal(quiet.statusCode, 404);
  assert.equal(ghost.statusCode, 404);
  assert.equal(empty.statusCode, 400);
  assert.equal(silent, null);
});
