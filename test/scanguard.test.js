import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { safeRemovals, insertAd, listEntries, walkDirs } from '../src/scanner.js';

const fresh = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  return db;
};
const lib = { id: 7, name: 'TV' };
const paths = (n, dir = '/mnt/tv/show') => Array.from({ length: n }, (_, i) => `${dir}/ep${i}.mkv`);

// a folder tree as `readdir` and `stat` answer it: a link is proved here without making one, which
// would need a symlink privilege Windows only grants to an elevated prompt (issue #35)
const file = (name) => ({ name, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false });
const dir = (name) => ({ name, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false });
const link = (name) => ({ name, isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true });
const realDir = { isFile: () => false, isDirectory: () => true };
const realFile = { isFile: () => true, isDirectory: () => false };
const fakeIo = (tree, stats = {}, reals = {}) => ({
  readdir: async (d) => {
    const t = tree[d];
    if (!t) throw Object.assign(new Error(`ENOENT: no such file or directory, scandir '${d}'`), { code: 'ENOENT' });
    return t;
  },
  stat: async (p) => stats[p] ?? null,
  realpath: async (p) => reals[p] ?? p,
});
const walkAll = async (root, io) => {
  const folders = [], files = [];
  const unreadable = await walkDirs(root, {
    io,
    onDir: (d, entries) => { folders.push(path.resolve(d)); for (const e of entries) if (e.isFile()) files.push(path.join(d, e.name)); },
  });
  return { folders: folders.sort(), files: files.sort(), unreadable };
};

test('a few genuinely deleted files are removed straight away', () => {
  const db = fresh();
  const gone = paths(3);
  assert.deepEqual(safeRemovals(db, lib, gone, 100, 97, []), gone);
});

test('an offline share (nothing seen at all) removes nothing, then a second scan that agrees is believed', () => {
  const db = fresh();
  const all = paths(50);
  assert.deepEqual(safeRemovals(db, lib, all, 50, 0, []), [], 'first scan: keep everything');
  assert.deepEqual(safeRemovals(db, lib, all, 50, 0, []), all, 'second scan agrees: the library really is empty');
});

test('if the share comes back the next scan, the guard resets', () => {
  const db = fresh();
  const all = paths(50);
  assert.deepEqual(safeRemovals(db, lib, all, 50, 0, []), []);
  assert.deepEqual(safeRemovals(db, lib, paths(2), 50, 48, []), paths(2), 'normal scan: small removal goes through');
  assert.deepEqual(safeRemovals(db, lib, all, 50, 0, []), [], 'and a later outage is guarded afresh');
});

test('nothing under a folder that could not be read is removed', () => {
  const db = fresh();
  const gone = [...paths(5, '/mnt/tv/A'), ...paths(5, '/mnt/tv/B')];
  const out = safeRemovals(db, lib, gone, 200, 190, ['/mnt/tv/A']);
  assert.deepEqual(out, paths(5, '/mnt/tv/B'));
  assert.deepEqual(safeRemovals(db, lib, paths(1, '/mnt/tv/AB'), 200, 199, ['/mnt/tv/A']), paths(1, '/mnt/tv/AB'), 'a sibling with a similar name is not protected');
});

test('losing more than half of a sizeable library waits for confirmation', () => {
  const db = fresh();
  const gone = paths(60);
  assert.deepEqual(safeRemovals(db, lib, gone, 100, 40, []), []);
  assert.equal(safeRemovals(db, lib, gone, 100, 40, []).length, 60);
});

test('small libraries can lose files without ceremony', () => {
  const db = fresh();
  assert.deepEqual(safeRemovals(db, lib, paths(3), 4, 1, []), paths(3));
});

test('an advert row reaches the statement in its column order', () => {
  const seen = [];
  const ins = { run: (...args) => seen.push(args) };
  assert.equal(insertAd(ins, 'ep1', '/mnt/ads/ep1.mkv', '/mnt/ads/ep1.mkv', 30, 'ready', 7, 'tv'), true);
  assert.deepEqual(seen, [['ep1', '/mnt/ads/ep1.mkv', '/mnt/ads/ep1.mkv', 30, 'ready', 7, 'tv']]);
});

test('a file already in the ads library is skipped, not thrown', () => {
  const ins = { run: () => { throw Object.assign(new Error('UNIQUE constraint failed: ads.source'), { code: 'ERR_SQLITE_ERROR', errcode: 2067 }); } };
  assert.equal(insertAd(ins, 'ep1', '/mnt/ads/ep1.mkv', '/mnt/ads/ep1.mkv', 30, 'ready', 7, 'tv'), false);
});

test('a NOT NULL breach is a real fault and reaches the caller', () => {
  const ins = { run: () => { throw Object.assign(new Error('NOT NULL constraint failed: ads.source'), { code: 'ERR_SQLITE_ERROR', errcode: 1299 }); } };
  assert.throws(() => insertAd(ins, 'ep1', null, null, 0, 'error', 7, 'tv'), /NOT NULL constraint failed: ads\.source/);
});

test('an error carrying no SQLite text at all reaches the caller', () => {
  const ins = { run: () => { throw new Error('disk I/O error'); } };
  assert.throws(() => insertAd(ins, 'ep1', '/mnt/ads/ep1.mkv', '/mnt/ads/ep1.mkv', 30, 'ready', 7, 'tv'), /disk I\/O error/);
});

test('a uniqueness fault on another ads column is not a duplicate either', () => {
  const ins = { run: () => { throw new Error('UNIQUE constraint failed: ads.id'); } };
  assert.throws(() => insertAd(ins, 'ep1', '/mnt/ads/ep1.mkv', '/mnt/ads/ep1.mkv', 30, 'ready', 7, 'tv'), /UNIQUE constraint failed: ads\.id/);
});

test('a plain folder tree is walked once, and what a folder settles on reaches the folders below it', async () => {
  const root = path.join('/mnt', 'lib');
  const show = path.join(root, 'Show');
  const season = path.join(show, 'Season 1');
  const io = fakeIo({
    [root]: [dir('Show'), file('readme.txt')],
    [show]: [file('ep1.mkv'), dir('Season 1')],
    [season]: [file('ep2.mkv')],
  });
  const inherited = new Map(), names = [];
  const unreadable = await walkDirs(root, {
    io,
    onDir: (d, entries, inherit) => {
      inherited.set(path.resolve(d), inherit);
      for (const e of entries) if (e.isFile()) names.push(e.name);
      return inherit === null ? 'the show' : inherit; // a tvshow.nfo found here would be this
    },
  });
  assert.deepEqual(unreadable, []);
  assert.deepEqual([...inherited.keys()].sort(), [root, show, season].map((p) => path.resolve(p)).sort());
  assert.deepEqual(names.sort(), ['ep1.mkv', 'ep2.mkv', 'readme.txt']);
  assert.equal(inherited.get(path.resolve(root)), null, 'the root inherits nothing');
  assert.equal(inherited.get(path.resolve(show)), 'the show', 'and what it settles on reaches its children');
  assert.equal(inherited.get(path.resolve(season)), 'the show', 'all the way down');
});

test('a folder that is a symbolic link is walked, and the files inside it are seen', async () => {
  const root = path.join('/mnt', 'lib');
  const linked = path.join(root, 'show');
  const io = fakeIo({ [root]: [link('show')], [linked]: [file('ep1.mkv')] }, { [linked]: realDir }, { [linked]: path.join('/media', 'show') });
  const [entry] = await listEntries(root, io);
  assert.equal(entry.name, 'show', 'the link keeps its own name, which is the folder the item is stored under');
  assert.equal(entry.isDirectory(), true, 'and answers as the folder it points at');
  assert.equal(entry.real, path.join('/media', 'show'), 'with the path it resolves to, which is what the loop guard keys on');
  const { folders, files, unreadable } = await walkAll(root, io);
  assert.deepEqual(unreadable, []);
  assert.deepEqual(folders, [root, linked].map((p) => path.resolve(p)).sort());
  assert.deepEqual(files, [path.join(linked, 'ep1.mkv')]);
});

test('a file that is a symbolic link is seen as the video it points at', async () => {
  const root = path.join('/mnt', 'lib');
  const linked = path.join(root, 'ep9.mkv');
  const io = fakeIo({ [root]: [link('ep9.mkv')] }, { [linked]: realFile }, { [linked]: path.join('/media', 'ep9.mkv') });
  const { folders, files } = await walkAll(root, io);
  assert.deepEqual(folders, [path.resolve(root)]);
  assert.deepEqual(files, [linked], 'a link to a file used to scan as nothing at all');
});

test('a link that points back up ends the walk instead of running for ever', async () => {
  const root = path.join('/mnt', 'lib');
  const season = path.join(root, 'Season 1');
  const loop = path.join(root, 'loop');
  const up = path.join(season, 'up');
  // `loop` resolves to the root itself and `up` to it too: without the guard each would be entered again
  const io = fakeIo(
    { [root]: [dir('Season 1'), link('loop')], [season]: [link('up')], [loop]: [dir('Season 1'), link('loop')] },
    { [loop]: realDir, [up]: realDir },
    { [loop]: root, [up]: root },
  );
  const { folders } = await walkAll(root, io);
  assert.deepEqual(folders, [root, season].map((p) => path.resolve(p)).sort(), 'each folder is entered exactly once');
});

test('a broken link is skipped, and a folder that cannot be listed is reported instead of thrown', async () => {
  const root = path.join('/mnt', 'lib');
  const offline = path.join(root, 'offline');
  const io = fakeIo({ [root]: [link('gone.mkv'), dir('offline')] }); // no stat for the link, no tree for the folder
  const { folders, files, unreadable } = await walkAll(root, io);
  assert.deepEqual(files, [], 'a link whose target is gone is still not a file');
  assert.deepEqual(folders, [path.resolve(root)]);
  assert.deepEqual(unreadable, [offline], 'and an offline share is unknown, not empty: safeRemovals keeps its rows');
});
