import { PACKS } from './starters/index.js';
import { downloadUrl } from './archive.js';
import { tx } from './db.js';

// A pack is a `libraries` row of type `starter` whose path is `starter://<id>`. The catalog pins each
// row's archive.org identifier and the exact file inside it, so this sync writes the same bytes every
// time: rescanning a starter library reads no network, and nothing here asks ffprobe about a URL it
// would have to download first - the manifest's `runtime` is the duration the scheduler places by.
//
// The `libraries` row is made by `addStarterPack` below, never by the sync. Its name, its channel group
// and `group_mode='single'` are what make the pack one channel, and the libraries route lets a user change
// them, so a scan that wrote them back would quietly undo that choice on the hour.

/** The `items.kind` a pack's rows become, keyed by the pack's library type (`src/channels.js` does the rest). */
const KIND = { tv: 'episode', movies: 'movie', clips: 'clip', talk_interviews: 'talk' };

const normalize = (p) => String(p || '').replace(/\/+$/, '');
const same = (a, b) => (a ?? null) === (b ?? null);
/** A pack's `libraries.path`: the id is the whole address, so no folder is ever asked for. */
const packPath = (id) => `starter://${String(id ?? '').trim()}`;
/** An error the route can answer with: Fastify reads `statusCode` off a thrown error. */
const withStatus = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/**
 * Fold one pack's manifest into its library: insert a row the manifest added, update one whose fields
 * moved in the catalog, delete one it dropped, and leave the library alone if none of that happened.
 * `progress` is the scan's counters, so a rescan reports what it did like every other library does.
 */
export function syncStarterLibrary(db, lib, progress, catalog = PACKS) {
  const pack = catalog.find((p) => normalize(`starter://${p.id}`) === normalize(lib.path));
  // A typo'd path, or an id a later catalog dropped, must not read as "every row vanished" and empty
  // the library - the same reason the folder walk keeps its rows when a share looks offline.
  if (!pack) throw new Error(`[starter] "${lib.name}" points at ${lib.path}, which no pack in the catalog has`);
  const kind = KIND[pack.type];
  if (!kind) throw new Error(`[starter] ${pack.id}: a ${pack.type} library has no item kind`);
  if (!pack.items?.length) throw new Error(`[starter] ${pack.id} is empty, which would leave its library with nothing to air`);

  const show = pack.type === 'tv' ? (pack.show || {}) : {};
  const showRow = pack.type === 'tv'
    ? [lib.id, `starter://${pack.id}/show`, show.title || pack.name, show.plot || '', show.year ?? null, JSON.stringify(show.studios || []), JSON.stringify(show.genres || [])]
    : null;

  const existing = new Map();
  for (const r of db.prepare('SELECT id,show_id,kind,path,title,plot,year,season,episode,aired,runtime,genres FROM items WHERE library_id=?').all(lib.id)) existing.set(r.path, r);

  const insShow = db.prepare("INSERT INTO shows(library_id,path,title,plot,year,studios,genres) VALUES(?,?,?,?,?,?,?)");
  const updShow = db.prepare('UPDATE shows SET title=?,plot=?,year=?,studios=?,genres=? WHERE id=?');
  const insItem = db.prepare('INSERT INTO items(library_id,show_id,kind,path,title,plot,year,season,episode,aired,runtime,probed,genres) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)');
  const updItem = db.prepare('UPDATE items SET show_id=?,kind=?,title=?,plot=?,year=?,season=?,episode=?,aired=?,runtime=?,probed=1,genres=? WHERE id=?');
  const delItem = db.prepare('DELETE FROM items WHERE path=?');

  const seen = new Set();
  let changed = 0, removed = 0;

  tx(db, () => {
    let showId = null;
    if (showRow) {
      const ex = db.prepare('SELECT id,title,plot,year,studios,genres FROM shows WHERE path=?').get(showRow[1]);
      if (!ex) { changed++; showId = Number(insShow.run(...showRow).lastInsertRowid); } else {
        const now = [ex.title, ex.plot, ex.year, ex.studios, ex.genres];
        if (showRow.slice(2).some((v, i) => !same(v, now[i]))) { changed++; updShow.run(...showRow.slice(2), ex.id); }
        showId = ex.id;
      }
    }

    pack.items.forEach((it, i) => {
      const path = downloadUrl(it.ia, it.file);
      seen.add(path);
      // A manifest's order is the running order (`src/channels.js` and the scheduler both sort by
      // `episode`), so a row with no episode of its own keeps its place in the list.
      const row = {
        show_id: showId,
        kind,
        title: it.title,
        plot: it.plot ?? show.plot ?? '',
        year: it.year ?? show.year ?? null,
        season: it.season ?? (showRow ? 1 : null),
        episode: it.episode ?? (showRow ? i + 1 : null),
        aired: it.aired ?? null,
        runtime: it.runtime,
        genres: JSON.stringify(it.genres ?? show.genres ?? []),
      };
      const keys = ['show_id', 'kind', 'title', 'plot', 'year', 'season', 'episode', 'aired', 'runtime', 'genres'];
      const values = keys.map((k) => row[k]);
      const ex = existing.get(path);
      if (!ex) { changed++; insItem.run(lib.id, values[0], values[1], path, ...values.slice(2)); return; }
      if (keys.every((k) => same(row[k], ex[k]))) return;
      changed++;
      updItem.run(...values, ex.id);
    });

    for (const p of existing.keys()) if (!seen.has(p)) { delItem.run(p); removed++; }
  });

  progress.files = (progress.files || 0) + pack.items.length;
  progress.changed = (progress.changed || 0) + changed;
  if (removed) progress.removed = (progress.removed || 0) + removed;
  db.prepare('DELETE FROM shows WHERE library_id=? AND id NOT IN (SELECT DISTINCT show_id FROM items WHERE show_id IS NOT NULL)').run(lib.id);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
}

// ---------------------------------------------------------------- the library row, and the first boot

/**
 * The settings key that says the packs were offered once. Internal on purpose: it is not in `DEFAULTS`,
 * so `getSettings`/`setSettings` (`src/db.js:237-253`) neither show it on the Settings tab nor let a
 * saved setting overwrite it - the same arrangement as `plex_client_id`.
 */
export const SEEDED = 'starter_seeded';

/** Write the marker on the seeding path and on the not-seeding path alike: see `ensureStarterPacks`. */
function markSeeded(db) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(SEEDED, String(Date.now()));
}

/**
 * The pack's own `libraries` row. `channel_group = pack.name` together with `group_mode='single'` is the
 * pair that makes the pack one channel (`src/channels.js:324-326`), and it is set here and nowhere else -
 * a scan that wrote it back would undo a mode the owner picked afterwards.
 */
export function addStarterPack(db, id, catalog = PACKS) {
  const pack = catalog.find((p) => p.id === String(id ?? '').trim());
  if (!pack) throw withStatus(404, `no starter pack "${id}" in the catalog`);
  if (db.prepare('SELECT 1 FROM libraries WHERE path=?').get(packPath(pack.id))) throw withStatus(409, `"${pack.name}" is already added`);
  const r = db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES(?,?,'starter',?,'single')").run(pack.name, packPath(pack.id), pack.name);
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(Number(r.lastInsertRowid));
}

/** Drop a pack's library; its items and show go with it (`ON DELETE CASCADE`). The caller re-plans. */
export function removeStarterPack(db, id) {
  const row = db.prepare('SELECT id FROM libraries WHERE path=?').get(packPath(id));
  if (!row) throw withStatus(404, `"${id}" is not added`);
  db.prepare('DELETE FROM libraries WHERE id=?').run(row.id);
  return row.id;
}

/** What the Libraries tab lists: every pack in the catalog, and whether this install already has it. */
export function starterCatalog(db, catalog = PACKS) {
  const added = new Set(db.prepare("SELECT path FROM libraries WHERE type='starter'").all().map((r) => normalize(r.path)));
  return catalog.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    title: p.show?.title || p.name,
    items: p.items.length,
    minutes: Math.round(p.items.reduce((n, it) => n + it.runtime, 0) / 60),
    added: added.has(packPath(p.id)),
  }));
}

/**
 * First boot: a config dir with no library and no marker gets every pack, synced, so the guide has
 * something to air before anything is added. The marker is written on **both** paths - an install that
 * already has a library must not gain eight starter channels on its next boot, and a pack the owner
 * deletes must stay deleted. Deciding what a channel is stays with the caller: this module never plans
 * channels, so the seed is one `inferChannels` away and nothing here knows what a guide is.
 */
export function ensureStarterPacks(db, catalog = PACKS) {
  const seeded = db.prepare('SELECT value FROM settings WHERE key=?').get(SEEDED);
  if (seeded || db.prepare('SELECT 1 FROM libraries LIMIT 1').get()) {
    if (!seeded) markSeeded(db);
    return { seeded: 0, packs: [], programmes: 0, reason: seeded ? 'already seeded' : 'this install already has a library' };
  }
  let programmes = 0;
  for (const pack of catalog) {
    syncStarterLibrary(db, addStarterPack(db, pack.id, catalog), { files: 0, changed: 0, removed: 0 }, catalog);
    programmes += pack.items.length;
  }
  markSeeded(db);
  return { seeded: catalog.length, packs: catalog.map((p) => p.id), programmes, reason: 'first boot' };
}
