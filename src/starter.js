import { PACKS } from './starters/index.js';
import { downloadUrl } from './archive.js';
import { tx } from './db.js';
import { isUrl, isYoutube } from './iptv.js';

// A pack is a `libraries` row of type `starter` whose path is `starter://<id>`. The catalog pins each
// row's archive.org identifier and the exact file inside it, so this sync writes the same bytes every
// time: rescanning a starter library reads no network, and nothing here asks ffprobe about a URL it
// would have to download first - the manifest's `runtime` is the duration the scheduler places by.
//
// The `libraries` row is made by `addStarterPack` below, never by the sync. Its name, its channel group
// and `group_mode='single'` are what make the pack one channel, and the libraries route lets a user change
// them, so a scan that wrote them back would quietly undo that choice on the hour.
//
// Twenty-one packs have no manifest: a `live` pack (`src/starters/nasa.js` is the reference for them) is a
// single stream URL, and its sync writes the `live_streams` row an `iptv` library writes for a pasted
// link. Everything after that - the channel, the guide entry, the health check that marks it dead -
// already exists, so the catalog needed a pack type and not a second mechanism.
//
// A pack's picture is an archive.org image URL on the row, not a file: a catalog entry is data, and the
// scan must not depend on a request that can be refused. `src/art.js` copies it into the config dir on a
// tile's first view and serves the copy after that, so the shelf costs one request per pack row once.

/** The `items.kind` a pack's rows become, keyed by the pack's library type (`src/channels.js` does the rest). */
const KIND = { tv: 'episode', movies: 'movie', clips: 'clip', talk_interviews: 'talk' };
/**
 * A pack with no manifest: one stream URL, the row an `iptv` library writes for a single link
 * (`src/iptv.js:57`). It is a pack type like any other in the catalog, so `starterCatalog` and the
 * Libraries tab need no new concept - only this module does, because there is nothing to fold.
 */
const LIVE = 'live';

const normalize = (p) => String(p || '').replace(/\/+$/, '');
const same = (a, b) => (a ?? null) === (b ?? null);
/**
 * A row's picture, as archive.org renders one for any identifier: the item's own thumbnail, made from the
 * file it holds. It is a URL rather than a file because a pack is a catalog entry, not a folder, and the
 * scan must not depend on a request that can be refused (`src/art.js` copies it once, on the first view).
 */
const imageOf = (ia) => (ia ? `https://archive.org/services/img/${encodeURIComponent(String(ia).trim())}` : null);
/** A pack's `libraries.path`: the id is the whole address, so no folder is ever asked for. */
const packPath = (id) => `starter://${String(id ?? '').trim()}`;
/** An error the route can answer with: Fastify reads `statusCode` off a thrown error. */
const withStatus = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/**
 * Fold one pack's manifest into its library: insert a row the manifest added, update one whose fields
 * moved in the catalog, delete one it dropped, and leave the library alone if none of that happened.
 * `progress` is the scan's counters, so a rescan reports what it did like every other library does.
 *
 * A `live` pack has no manifest to fold - it is one stream, so it hands over to `syncLivePack` below.
 */
export function syncStarterLibrary(db, lib, progress, catalog = PACKS) {
  const pack = catalog.find((p) => normalize(`starter://${p.id}`) === normalize(lib.path));
  // A typo'd path, or an id a later catalog dropped, must not read as "every row vanished" and empty
  // the library - the same reason the folder walk keeps its rows when a share looks offline. A dropped
  // id is retired at boot (`retireMissingPacks`), so this guard meets one only when the catalog moved
  // under a running server; it refuses rather than emptying a library nobody asked it to touch.
  if (!pack) throw new Error(`[starter] "${lib.name}" points at ${lib.path}, which no pack in the catalog has`);
  if (pack.type === LIVE) return syncLivePack(db, lib, pack, progress);
  const kind = KIND[pack.type];
  if (!kind) throw new Error(`[starter] ${pack.id}: a ${pack.type} library has no item kind`);
  if (!pack.items?.length) throw new Error(`[starter] ${pack.id} is empty, which would leave its library with nothing to air`);

  const show = pack.type === 'tv' ? (pack.show || {}) : {};
  // A series tile is drawn from the pack's first programme, because that is the identifier the manifest
  // pins first and the collection's own art would need a second look-up the catalog does not carry.
  const showRow = pack.type === 'tv'
    ? [lib.id, `starter://${pack.id}/show`, show.title || pack.name, show.plot || '', show.year ?? null, JSON.stringify(show.studios || []), JSON.stringify(show.genres || []), imageOf(pack.items?.[0]?.ia)]
    : null;

  const existing = new Map();
  for (const r of db.prepare('SELECT id,show_id,kind,path,title,plot,year,season,episode,aired,runtime,genres,poster FROM items WHERE library_id=?').all(lib.id)) existing.set(r.path, r);

  const insShow = db.prepare('INSERT INTO shows(library_id,path,title,plot,year,studios,genres,poster) VALUES(?,?,?,?,?,?,?,?)');
  const updShow = db.prepare('UPDATE shows SET title=?,plot=?,year=?,studios=?,genres=?,poster=? WHERE id=?');
  const insItem = db.prepare('INSERT INTO items(library_id,show_id,kind,path,title,plot,year,season,episode,aired,runtime,probed,genres,poster) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)');
  const updItem = db.prepare('UPDATE items SET show_id=?,kind=?,title=?,plot=?,year=?,season=?,episode=?,aired=?,runtime=?,probed=1,genres=?,poster=? WHERE id=?');
  const delItem = db.prepare('DELETE FROM items WHERE path=?');

  const seen = new Set();
  let changed = 0, removed = 0;

  tx(db, () => {
    let showId = null;
    if (showRow) {
      const ex = db.prepare('SELECT id,title,plot,year,studios,genres,poster FROM shows WHERE path=?').get(showRow[1]);
      if (!ex) { changed++; showId = Number(insShow.run(...showRow).lastInsertRowid); } else {
        const now = [ex.title, ex.plot, ex.year, ex.studios, ex.genres, ex.poster];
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
        poster: imageOf(it.ia),
      };
      const keys = ['show_id', 'kind', 'title', 'plot', 'year', 'season', 'episode', 'aired', 'runtime', 'genres', 'poster'];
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

/**
 * A live pack is one `live_streams` row rather than a manifest, so `syncLiveChannels` (`src/channels.js`)
 * makes its channel the way it makes one for any pasted URL and the catalog still knows nothing about
 * channels. The row's identity is `(library_id, url)`: a rescan of an unchanged pack writes nothing, and
 * a URL the catalog moves replaces the row instead of leaving a second one behind.
 */
function syncLivePack(db, lib, pack, progress) {
  const url = String(pack.url || '').trim();
  // A pack that names no stream would otherwise become a library that silently airs nothing: refuse it
  // the way an empty manifest is refused, so a catalog edit cannot ship a channel nobody can tune to.
  if (!isUrl(url)) throw new Error(`[starter] ${pack.id} is a live pack with no stream URL to air`);
  const src = isYoutube(url) ? 'youtube' : 'hls';
  // what the feed carries, when the pack is more specific than the stream is: `syncLiveChannels` gives a channel
  // its medium from this row, and a pack that declares none leaves the row's medium null (CHIP/C2)
  const medium = pack.medium || null;
  const have = db.prepare('SELECT id,url,name,grp,src_kind,medium FROM live_streams WHERE library_id=?').all(lib.id);
  let changed = 0;
  tx(db, () => {
    for (const r of have) if (r.url !== url) { db.prepare('DELETE FROM live_streams WHERE id=?').run(r.id); changed++; }
    const row = have.find((r) => r.url === url);
    if (!row) {
      db.prepare('INSERT INTO live_streams(library_id,name,url,grp,logo,tvg_id,src_kind,medium) VALUES(?,?,?,?,?,?,?,?)')
        .run(lib.id, pack.name, url, pack.name, '', '', src, medium);
      changed++;
    } else if (row.name !== pack.name || row.grp !== pack.name || row.src_kind !== src || (row.medium ?? null) !== medium) {
      db.prepare('UPDATE live_streams SET name=?, grp=?, src_kind=?, medium=? WHERE id=?').run(pack.name, pack.name, src, medium, row.id);
      changed++;
    }
    db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
  });
  progress.files = (progress.files || 0) + 1;
  progress.changed = (progress.changed || 0) + changed;
}

// ---------------------------------------------------------------- the library row, and the first boot
/**
 * The settings key that says the packs were offered once. Internal on purpose: it is not in `DEFAULTS`,
 * so `getSettings`/`setSettings` (`src/db.js:400-407`) neither show it on the Settings tab nor let a
 * saved setting overwrite it - the same arrangement as `plex_client_id`.
 */
export const SEEDED = 'starter_seeded';

/** Write the marker on the seeding path and on the not-seeding path alike: see `ensureStarterPacks`. */
function markSeeded(db) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(SEEDED, String(Date.now()));
}

/**
 * Delete the libraries of packs the catalog no longer carries, and their rows with them.
 *
 * A pack that leaves the catalog leaves a `libraries` row behind that can never sync again: every scan
 * throws "points at starter://<id>, which no pack in the catalog has" and the rows from its last
 * successful sync stay frozen on its channel - five libraries, 11 series and 135 episodes on the install
 * that found this, erroring hourly from 2026-12-23 to 2026-12-29. The row is not a thing the owner can
 * repair: re-adding the pack is not possible, and the catalog is what says a pack exists.
 *
 * Idempotent, so it runs on every boot through `ensureStarterPacks`: once the row is gone, nothing
 * matches. Items, shows, programmes, channel membership and a viewer's place go with it
 * (`ON DELETE CASCADE`), and the caller re-infers channels so the guide drops the empty ones.
 * Returns what went, as `"<name> (<path>)"`, for the boot line and the tests.
 */
export function retireMissingPacks(db, catalog = PACKS) {
  const known = new Set(catalog.map((p) => packPath(p.id)));
  const gone = db.prepare("SELECT id, name, path FROM libraries WHERE type='starter'").all()
    .filter((l) => !known.has(normalize(l.path)));
  if (!gone.length) return [];
  tx(db, () => { for (const l of gone) db.prepare('DELETE FROM libraries WHERE id=?').run(l.id); });
  return gone.map((l) => `${l.name} (${l.path})`);
}

/**
 * The pack's own `libraries` row. `channel_group = pack.name` together with `group_mode='single'` is the
 * pair that makes the pack one channel (`src/channels.js:331-333`), and it is set here and nowhere else -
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

/**
 * The channel behind each added pack's library, keyed by library id. Two queries rather than one per
 * row: a catalogue pack reaches its channel through `channel_items` (a pack is one group channel,
 * `src/channels.js:488-489`), and a live pack's stream carries `channel_id` outright
 * (`src/channels.js:746-750`). The name is the one the guide shows, so a pack the owner renamed answers
 * with its override - which is what the tab draws, and what it renames through.
 */
function channelByLibrary(db) {
  const out = new Map();
  const take = (rows) => { for (const r of rows) if (!out.has(r.library_id)) out.set(r.library_id, { id: r.id, name: r.name }); };
  take(db.prepare(`SELECT DISTINCT i.library_id AS library_id, c.id, COALESCE(c.name_override, c.auto_name) AS name
    FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN channels c ON c.id=ci.channel_id
    JOIN libraries l ON l.id=i.library_id WHERE l.type='starter'`).all());
  take(db.prepare(`SELECT DISTINCT s.library_id AS library_id, c.id, COALESCE(c.name_override, c.auto_name) AS name
    FROM live_streams s JOIN channels c ON c.id=s.channel_id
    JOIN libraries l ON l.id=s.library_id WHERE l.type='starter' AND s.channel_id IS NOT NULL`).all());
  return out;
}

/**
 * What the Libraries tab lists: every pack in the catalog, and whether this install already has it.
 * A `live` pack reports `live` and no rows, because there is nothing to count - the tab says so
 * instead of offering "0 programmes".
 *
 * An added pack also reports the channel it produced (`channelId`, `channelName`), because the tab is
 * where the owner renames it - and a rename is `name_override`, never the group name: the group is
 * what the channel's key is built from (`src/channels.js:614-615`), so renaming it would orphan the
 * row and hand it a new number (`PATCH /api/channels/:id` does the rename).
 */
export function starterCatalog(db, catalog = PACKS) {
  const added = new Map(db.prepare("SELECT id, path, enabled FROM libraries WHERE type='starter'").all().map((r) => [normalize(r.path), r]));
  const channel = channelByLibrary(db);
  const items = (p) => p.items || [];
  return catalog.map((p) => {
    const lib = added.get(packPath(p.id));
    const ch = lib ? channel.get(lib.id) : null;
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      title: p.show?.title || p.name,
      items: items(p).length,
      minutes: Math.round(items(p).reduce((n, it) => n + it.runtime, 0) / 60),
      live: p.type === LIVE,
      optIn: !!p.optIn,
      added: !!lib,
      libraryId: lib?.id ?? null, // so the tab can switch an added pack on or off
      enabled: lib ? lib.enabled !== 0 : false,
      channelId: ch?.id ?? null, // ...and rename it, which is `name_override` on the channel
      channelName: ch?.name ?? null,
    };
  });
}

/**
 * First boot: a config dir with no library and no marker gets every pack it may seed, synced, so the
 * guide has something to air before anything is added. A pack that needs the network to air says
 * `optIn` and is offered in the catalog instead of seeded - a first boot must not depend on a request
 * that can be refused, and the archive.org packs are offline from their manifests alone.
 *
 * The marker is written on **both** paths - an install that already has a library must not gain a
 * shelf of starter channels on its next boot, and a pack the owner deletes must stay deleted. Deciding what a
 * channel is stays with the caller: this module never plans channels, so the seed is one
 * `inferChannels` away and nothing here knows what a guide is.
 */
export function ensureStarterPacks(db, catalog = PACKS) {
  // Before the seed and before the early return: a boot is the one place the catalog is in hand, and a
  // retired pack's library is a row no later scan can ever fill (`retireMissingPacks`).
  const retired = retireMissingPacks(db, catalog);
  const seeded = db.prepare('SELECT value FROM settings WHERE key=?').get(SEEDED);
  if (seeded || db.prepare('SELECT 1 FROM libraries LIMIT 1').get()) {
    if (!seeded) markSeeded(db);
    return { seeded: 0, packs: [], programmes: 0, retired, reason: seeded ? 'already seeded' : 'this install already has a library' };
  }
  const seedable = catalog.filter((p) => !p.optIn);
  let programmes = 0;
  for (const pack of seedable) {
    syncStarterLibrary(db, addStarterPack(db, pack.id, catalog), { files: 0, changed: 0, removed: 0 }, catalog);
    programmes += (pack.items || []).length;
  }
  markSeeded(db);
  return { seeded: seedable.length, packs: seedable.map((p) => p.id), programmes, retired, reason: 'first boot' };
}
