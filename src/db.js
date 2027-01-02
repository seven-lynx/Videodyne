// The database: one SQLite file per install (`DB_FILE`), its `SCHEMA`, and the `migrate()` that brings an
// older one up to it - exported so the upgrade half is tested on `:memory:` rather than trusted. `tx()` is
// the one place a write is wrapped in a transaction, `fitSetting`/`getSettings`/`setSettings` are the
// settings table's whole surface, and `sqliteProbe` answers whether this runtime can open a database at
// all, since `node:sqlite` needs Node 22.13. A config directory on a network share is refused: SQLite
// corrupts over SMB under concurrent writes, and that is cheaper to catch at boot than on a wedged install.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

import { cfg, isNetworkPath } from './config.js';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS libraries (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, last_scan INTEGER,
  channel_group TEXT, group_mode TEXT NOT NULL DEFAULT 'inferred',
  enabled INTEGER NOT NULL DEFAULT 1, -- a source switched off keeps its row, its items and its channel names
  live_pick TEXT, -- a playlist kept to the streams a custom channel picked (JSON array); NULL mirrors every entry
  antenna TEXT, -- the iptv-org place (a country, a broadcast area or a city) this source was installed for
  genres TEXT -- the genre tags a YouTube music channel carries (JSON array); every video it lists is filed under them
);
-- media servers (Jellyfin / Emby) whose libraries are read through their API; the key stays on the server
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'jellyfin', name TEXT, url TEXT NOT NULL UNIQUE, token TEXT, user_id TEXT, salt TEXT, conns TEXT -- Plex sign-in connections, JSON [{uri, local, relay}]
);
CREATE TABLE IF NOT EXISTS shows (
  id INTEGER PRIMARY KEY, library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path TEXT NOT NULL UNIQUE, title TEXT, plot TEXT, year INTEGER, rating REAL, mpaa TEXT,
  studios TEXT DEFAULT '[]', genres TEXT DEFAULT '[]', poster TEXT,
  audio_pref TEXT -- the audio language chosen for this show, so its next episode starts on the same track; NULL = the global setting
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  show_id INTEGER REFERENCES shows(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, path TEXT NOT NULL UNIQUE, title TEXT, plot TEXT, year INTEGER,
  season INTEGER, episode INTEGER, aired TEXT, rating REAL, mpaa TEXT,
  runtime REAL DEFAULT 0, probed INTEGER DEFAULT 0,
  studios TEXT DEFAULT '[]', genres TEXT DEFAULT '[]', actors TEXT DEFAULT '[]',
  poster TEXT, mtime REAL, size REAL, nfo_mtime REAL, artist TEXT, album TEXT,
  probe_attempts INTEGER DEFAULT 0, probe_checked REAL, -- how many ffprobes failed on this file and when the last one ran
  streams TEXT, -- the media server's stream facts, stored at scan time; NULL means probe when it airs
  provider_ids TEXT, -- tmdb/imdb/tvdb ids from the NFO or a Plex/Jellyfin name; NULL means none carried
  content_hash TEXT, -- cheap head/tail fingerprint for move recovery; NULL until a new or touched file is hashed
  missing_since REAL -- epoch ms the path vanished; NULL while the file is present or was relinked
);
CREATE TABLE IF NOT EXISTS live_streams (
  id INTEGER PRIMARY KEY, library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  name TEXT, url TEXT NOT NULL, grp TEXT, logo TEXT, tvg_id TEXT, src_kind TEXT DEFAULT 'hls',
  alive INTEGER, checked REAL, channel_id INTEGER,
  medium TEXT, -- the medium the feed carries, when a live pack declares one: music video or radio (CHIP/C2)
  UNIQUE(library_id, url)
);
CREATE INDEX IF NOT EXISTS idx_items_lib ON items(library_id);
CREATE INDEX IF NOT EXISTS idx_items_show ON items(show_id); -- deleting a show (cascade) and the channel planner look episodes up by show
CREATE INDEX IF NOT EXISTS idx_shows_lib ON shows(library_id);
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
  auto_name TEXT NOT NULL, name_override TEXT, number INTEGER, enabled INTEGER DEFAULT 1,
  item_count INTEGER DEFAULT 0, grp TEXT, network TEXT, number_locked INTEGER DEFAULT 0,
  ads INTEGER NOT NULL DEFAULT 1, -- advert breaks on this channel; a custom channel starts at 0
  popups INTEGER NOT NULL DEFAULT 1, -- Pop-Up-Video facts on this channel's music videos (POP/P12)
  medium TEXT, -- what a live channel carries, when its kind cannot say it: music video or radio (CHIP/C1)
  source_id INTEGER, -- the media server a channel came from (PLEX2/P4); null for a folder library
  manual INTEGER NOT NULL DEFAULT 0 -- 1 for a channel a source defines (a Plex collection or playlist) rather than the planner (PLEX2/P6)
);
CREATE TABLE IF NOT EXISTS channel_items (
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (channel_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_ci_item ON channel_items(item_id);
-- A channel the owner composed out of what a library holds - a Bond channel out of twenty-five film
-- folders. This is the authored record and not a row in channels: inferChannels rebuilds every channel
-- from the media on each plan and zeroes one it did not produce, so the planner has to be able to read
-- the owner's choice. Key is the group:<slug(name)> key that planner builds, which is why the number, the
-- logo, name_override and everything the channel has aired survive a re-plan; kind is the medium the
-- owner picked, and it is what the guide's Movies / TV / Music Videos chip reads.
CREATE TABLE IF NOT EXISTS custom_channels (
  key TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'tv'
);
-- What one of those channels airs: a folder is a path prefix (a show's folder, a film's own directory),
-- an item is one file exactly. Its own table rather than a column on libraries, because the record has
-- to outlive a scan: a pick whose media has not been read yet, and a channel emptied back to zero
-- folders, both still hold their name, number and sources.
CREATE TABLE IF NOT EXISTS custom_channel_sources (
  channel_key TEXT NOT NULL REFERENCES custom_channels(key) ON DELETE CASCADE,
  library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'folder',
  PRIMARY KEY (channel_key, path)
);
CREATE TABLE IF NOT EXISTS ads (
  id INTEGER PRIMARY KEY, title TEXT, source TEXT UNIQUE, file TEXT,
  duration REAL DEFAULT 0, status TEXT DEFAULT 'pending', error TEXT, kind TEXT NOT NULL DEFAULT 'all',
  library_id INTEGER REFERENCES libraries(id) ON DELETE CASCADE,
  cuts TEXT, -- the adverts a recorded break holds (JSON [{start,len}], from media.js detectCuts); NULL = one spot
  gain REAL NOT NULL DEFAULT 0 -- how much quieter this spot airs than its own file, in dB; 0 = the file's own level (ads.js lowerGain sets it)
);
-- AD1's rotation window: the break an advert last aired in, per channel, so the window outlives a
-- schedule pass. A settings key cannot hold it - setSettings drops any key that is not in DEFAULTS,
-- and there is one of these per advert per channel.
CREATE TABLE IF NOT EXISTS ads_shown (
  ad_id INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  last_shown INTEGER NOT NULL, -- the channel's break number it last aired in
  PRIMARY KEY (ad_id, channel_id)
);
CREATE INDEX IF NOT EXISTS idx_ads_shown_ch ON ads_shown(channel_id);
-- What was done to a spot from Setup > Diagnostics: quieter, or out of the pool for good. No foreign key
-- on purpose - the point of the record is the spot that is gone, so the title and the source are copied
-- in and the row outlives the advert it names (src/adreview.js, src/ads.js recordAdAction).
CREATE TABLE IF NOT EXISTS ad_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL,
  ad_id INTEGER, title TEXT, source TEXT, channel_id TEXT, detail TEXT
);
CREATE TABLE IF NOT EXISTS programmes (
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, start REAL NOT NULL, end REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prog ON programmes(channel_id, start);
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  programme_id INTEGER REFERENCES programmes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
  ad_id INTEGER REFERENCES ads(id) ON DELETE CASCADE,
  in_point REAL NOT NULL DEFAULT 0, start REAL NOT NULL, end REAL NOT NULL, promo_id INTEGER
);
CREATE TABLE IF NOT EXISTS promos (
  id INTEGER PRIMARY KEY, segments TEXT NOT NULL, est REAL
);
-- pop-up facts for a music video (POP): one row per track, keyed by artist|title|year, holding either
-- the fetched facts or a recorded miss. A miss is stored as deliberately as a fact, so a track with
-- nothing to say is not re-asked on every airing; the expiry column is what makes the cache fill itself.
CREATE TABLE IF NOT EXISTS popup_facts (
  key TEXT PRIMARY KEY, mb_id TEXT, payload TEXT,
  status TEXT NOT NULL, -- 'hit' | 'miss'
  fetched REAL NOT NULL, expires REAL NOT NULL
);
-- a viewer's place in a file (OND O2). A table and not a column on items, because the position belongs
-- to the *viewer*: two people on the same film are two rows, and nothing here is on the schedule, so a
-- resume cannot disturb what is airing for everyone else. mtime is stamped from the file at the moment
-- of the write, which is what lets a re-encode be told from a resume (Q3). The primary key is exactly
-- the lookup the continue route makes, so no index is declared for it.
CREATE TABLE IF NOT EXISTS watch_state (
  viewer TEXT NOT NULL, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position REAL NOT NULL DEFAULT 0, duration REAL, mtime REAL,
  updated INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (viewer, item_id)
);
-- a viewer's saved titles (OND S3). Household-scoped by default: a request that names no viewer saves to
-- house, and an explicit viewer id keeps a separate list beside it. added is when the title was saved
-- (seconds), which is the rail's own newest-first order; a second save keeps the first. The primary
-- key is the read the watchlist routes make, so no index is declared for it.
CREATE TABLE IF NOT EXISTS watchlist (
  viewer TEXT NOT NULL, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  added INTEGER NOT NULL,
  PRIMARY KEY (viewer, item_id)
);
-- What paired, and what it may do (DEVR): one row per client that redeemed a pairing PIN, and the row *is*
-- the credential - the token is what that client sends on every request, so deleting the row un-pairs that
-- device and nothing else. The shared key in the auth setting stays valid beside these rows, because a
-- client installed before this table existed holds it (src/auth.js). No foreign key and no index of its own:
-- the primary key and the unique token are the two lookups, and a home's dozen rows never need more. Times
-- are milliseconds, the address is the socket peer the server saw - no proxy is trusted (src/server.js).
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT, ua TEXT, created INTEGER NOT NULL,
  first_ip TEXT, last_ip TEXT, last_seen INTEGER, last_channel INTEGER
);
CREATE INDEX IF NOT EXISTS idx_popup_expires ON popup_facts(expires);
CREATE INDEX IF NOT EXISTS idx_blocks ON blocks(channel_id, start);
CREATE INDEX IF NOT EXISTS idx_blocks_prog ON blocks(programme_id);
CREATE INDEX IF NOT EXISTS idx_blocks_ad ON blocks(ad_id);
CREATE INDEX IF NOT EXISTS idx_blocks_item ON blocks(item_id);
CREATE INDEX IF NOT EXISTS idx_prog_item ON programmes(item_id);
`;

// The one home for the database's name: `openDb` creates it, and `/api/status` names it on the
// Diagnostics tab, so a report can say which file to look at without either place guessing.
export const DB_FILE = 'videodyne.db';
const LEGACY_DB_FILE = 'wbtv.db';

/**
 * Can this runtime open a database at all? `node:sqlite` needs Node >= 22.13 and the module is still
 * flagged experimental, so a stale runtime is a real deployment rather than a hypothetical one. The
 * server asks once at boot and fails loudly, because every route behind it needs the database.
 */
export function sqliteProbe() {
  try {
    const probe = new DatabaseSync(':memory:');
    probe.exec('CREATE TABLE probe (k TEXT)');
    probe.close();
    return true;
  } catch { return false; }
}

export function openDb(dir) {
  // SQLite over SMB corrupts under concurrent writes, so a config dir on a network share is refused
  // before the first write rather than after the first damaged one. A mapped drive looks local and
  // cannot be caught; the refusal names the share it saw (docs/ENVIRONMENT.md).
  if (isNetworkPath(dir)) throw new Error(`refusing to open ${DB_FILE} on ${dir}: a network share corrupts SQLite under concurrent writes - point VIDEODYNE_CONFIG at local disk`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, DB_FILE);
  // The rename is the one upgrade a user could lose a library on, so it happens once, in place, and
  // only when the new name is absent. The sidecars move with it: a `-wal` left behind belongs to the
  // file SQLite is about to open, and renaming the database alone would orphan the last transaction.
  if (!fs.existsSync(file)) {
    const legacy = path.join(dir, LEGACY_DB_FILE);
    if (fs.existsSync(legacy)) {
      for (const suffix of ['', '-wal', '-shm']) {
        if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, file + suffix);
      }
      console.log(`[db] renamed ${LEGACY_DB_FILE} to ${DB_FILE}`);
    }
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function migrate(db) {
  // older DBs: libraries.type had a CHECK that only allowed movies/tv/ads
  const lib = db.prepare("SELECT sql FROM sqlite_master WHERE name='libraries'").get();
  if (lib?.sql.includes('CHECK')) {
    db.exec('PRAGMA foreign_keys=OFF; BEGIN;');
    db.exec(`CREATE TABLE libraries_new (id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, type TEXT NOT NULL, last_scan INTEGER);
      INSERT INTO libraries_new SELECT id,name,path,type,last_scan FROM libraries; DROP TABLE libraries; ALTER TABLE libraries_new RENAME TO libraries;`);
    db.exec('COMMIT; PRAGMA foreign_keys=ON;');
  }
  // older DBs: music/radio metadata on items
  const icols = db.prepare('PRAGMA table_info(items)').all().map((c) => c.name);
  if (!icols.includes('artist')) db.exec('ALTER TABLE items ADD COLUMN artist TEXT');
  if (!icols.includes('album')) db.exec('ALTER TABLE items ADD COLUMN album TEXT');
  // older DBs: a file ffprobe could not read, and when it was last tried -- so one failure is a retry, not a verdict
  if (!icols.includes('probe_attempts')) db.exec('ALTER TABLE items ADD COLUMN probe_attempts INTEGER DEFAULT 0');
  if (!icols.includes('probe_checked')) db.exec('ALTER TABLE items ADD COLUMN probe_checked REAL');
  // the stream facts a media-server scan stores, so an `ms://` airing is not probed over HTTP (#30)
  if (!icols.includes('streams')) db.exec('ALTER TABLE items ADD COLUMN streams TEXT');
  // provider ids from an NFO or a Plex/Jellyfin name, for matching without a remote lookup
  if (!icols.includes('provider_ids')) {
    db.exec('ALTER TABLE items ADD COLUMN provider_ids TEXT');
    // existing rows get one re-read so a provider id already in their name is not lost
    db.exec("UPDATE items SET mtime=0 WHERE kind IN ('movie','episode','clip','musicvideo')");
  }
  // a cheap head/tail fingerprint, computed for a new or touched-same-size video, and the missing marker
  if (!icols.includes('content_hash')) {
    db.exec('ALTER TABLE items ADD COLUMN content_hash TEXT');
    // one re-read fills the fingerprint for rows scanned before the column existed
    db.exec("UPDATE items SET mtime=0 WHERE kind IN ('movie','episode','clip','musicvideo')");
  }
  if (!icols.includes('missing_since')) db.exec('ALTER TABLE items ADD COLUMN missing_since REAL');
  // older DBs: items.channel_id was written by nothing - membership is `channel_items` - and it carried
  // an index on the largest table. The index goes first, because SQLite refuses to drop an indexed column.
  if (icols.includes('channel_id')) {
    db.exec('DROP INDEX IF EXISTS idx_items_channel;');
    db.exec('ALTER TABLE items DROP COLUMN channel_id');
  }
  // older DBs: blocks.promo_id (announcement slots)
  if (!db.prepare('PRAGMA table_info(blocks)').all().some((c) => c.name === 'promo_id')) db.exec('ALTER TABLE blocks ADD COLUMN promo_id INTEGER');
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'grp')) db.exec('ALTER TABLE channels ADD COLUMN grp TEXT'); // the channel group its programmes come from (a chip in the guide)
  // the network a genre channel belongs to (Nightshade, Cadence, ...): one brand word shared by the channel and its film or radio sibling
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'network')) db.exec('ALTER TABLE channels ADD COLUMN network TEXT');
  // a number the owner set by hand: the band pass may move every other channel once, never this one
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'number_locked')) db.exec('ALTER TABLE channels ADD COLUMN number_locked INTEGER DEFAULT 0');
  // advert breaks are a per-channel switch: the owner can silence one channel without switching the whole
  // guide off, and a channel they made (`createCustomChannel`) starts with them off
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'ads')) db.exec('ALTER TABLE channels ADD COLUMN ads INTEGER NOT NULL DEFAULT 1');
  // pop-ups are a per-channel switch too (POP/P12): one station can be straight, the one beside it can talk
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'popups')) db.exec('ALTER TABLE channels ADD COLUMN popups INTEGER NOT NULL DEFAULT 1');
  // what a live channel carries, when `kind` cannot say it: a stream is one kind and either a music-video or
  // a radio station, so the medium sits beside the kind. Display-only - the schedule still reads `kind`, and
  // the guide answers `medium ?? kind`, which is the kind until a pack declares one (CHIP/C1)
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'medium')) db.exec('ALTER TABLE channels ADD COLUMN medium TEXT');
  // the media server a channel was built from (PLEX2/P4): the guide chips it, the tuner names it, and a
  // channel of a Plex source keeps its number in the 1000s. Null for a folder library
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'source_id')) db.exec('ALTER TABLE channels ADD COLUMN source_id INTEGER');
  // a channel the source defines rather than the planner (PLEX2/P6): `inferChannels` zeroes everything it did
  // not produce, so a collection or playlist says so here and keeps its number, name and members
  if (!db.prepare('PRAGMA table_info(channels)').all().some((c) => c.name === 'manual')) db.exec('ALTER TABLE channels ADD COLUMN manual INTEGER NOT NULL DEFAULT 0');
  // the medium the feed carries, as its pack declares it: `syncLiveChannels` reads it to give a music feed the
  // medium's chip instead of `Signature`, and a stream the owner pasted carries none (CHIP/C2)
  if (!db.prepare('PRAGMA table_info(live_streams)').all().some((c) => c.name === 'medium')) db.exec('ALTER TABLE live_streams ADD COLUMN medium TEXT');
  // libraries can be given a channel group (libraries sharing one merge into a channel) and a mode: inferred | single | both
  const lcols = db.prepare('PRAGMA table_info(libraries)').all().map((c) => c.name);
  if (!lcols.includes('channel_group')) db.exec('ALTER TABLE libraries ADD COLUMN channel_group TEXT');
  if (!lcols.includes('group_mode')) db.exec("ALTER TABLE libraries ADD COLUMN group_mode TEXT NOT NULL DEFAULT 'inferred'");
  // a library switched off keeps its row, its items, and every channel name and number, and simply stops airing
  if (!lcols.includes('enabled')) db.exec('ALTER TABLE libraries ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1');
  // a playlist kept to the entries a custom channel picked, so a city or category list of hundreds of
  // streams can be added as one channel rather than as every channel it holds
  if (!lcols.includes('live_pick')) db.exec('ALTER TABLE libraries ADD COLUMN live_pick TEXT');
  // the iptv-org place a source was installed for - a country, a broadcast area or a city (`src/places.js`):
  // it gives every one of its channels the `Antenna` chip and takes the source out of the 80-channel cap
  if (!lcols.includes('antenna')) db.exec('ALTER TABLE libraries ADD COLUMN antenna TEXT');
  // the genre tags a YouTube music channel files its videos under (`src/youtube.js`): the catalogue offers
  // a genre, the owner adds it, and every video that source lists is placed on that genre's channel
  if (!lcols.includes('genres')) db.exec('ALTER TABLE libraries ADD COLUMN genres TEXT');
  if (!db.prepare('PRAGMA table_info(sources)').all().some((c) => c.name === 'salt')) db.exec('ALTER TABLE sources ADD COLUMN salt TEXT'); if (!db.prepare('PRAGMA table_info(sources)').all().some((c) => c.name === 'conns')) db.exec('ALTER TABLE sources ADD COLUMN conns TEXT'); // conns: Plex sign-in connections (PLEX2/P2), additive
  // older DBs: ads.kind
  if (!db.prepare('PRAGMA table_info(ads)').all().some((c) => c.name === 'kind')) {
    db.exec("ALTER TABLE ads ADD COLUMN kind TEXT NOT NULL DEFAULT 'all'");
  }
  // older DBs: the adverts a recorded break holds, so one reel can air as its individual spots (media.js detectCuts)
  if (!db.prepare('PRAGMA table_info(ads)').all().some((c) => c.name === 'cuts')) db.exec('ALTER TABLE ads ADD COLUMN cuts TEXT');
  // older DBs: how much quieter a spot airs than its own file, in dB (Diagnostics, src/adreview.js). The
  // ALTER leaves it at the end of the table, which is where `SCHEMA` declares it as well.
  if (!db.prepare('PRAGMA table_info(ads)').all().some((c) => c.name === 'gain')) db.exec('ALTER TABLE ads ADD COLUMN gain REAL NOT NULL DEFAULT 0');
  // a language chosen for a whole show, so its next episode starts on the same track (NULL = the global setting)
  if (!db.prepare('PRAGMA table_info(shows)').all().some((c) => c.name === 'audio_pref')) db.exec('ALTER TABLE shows ADD COLUMN audio_pref TEXT');
}

export const tx = (db, fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};

const DEFAULTS = {
  autoDaypart: true,       // lean towards what suits the time of day (kids after school, horror late, cartoons on Saturday morning)
  eraAds: true,            // prefer adverts from the same era as the programme (needs a year in the ad's title or folder name)
  radioStyle: 'classic',   // how a radio station looks: classic (waveform) | blur (the cover blurred behind everything) | bars (a frequency-bar visualizer)
  lyrics: true,            // show lyrics (.lrc / .srt / .txt beside the file, or in its tags) on music radio
  popupsEnabled: false,    // Pop-Up-Video style trivia burned into music videos (POP); off until the owner asks for it
  language: 'eng',         // preferred language: its audio track is used, and its subtitles are burned in when a file has no audio in it
  subtitleMode: 'foreign', // off | soft (never burned: the player draws the rendition) | foreign (only when there is no audio in your language, plus forced subtitles) | always
  channelBug: true,        // small channel logo (or name) in the corner of programmes
  identsEnabled: false,    // a short generated station ident before each programme
  signOffEnabled: false,   // "closedown": a test card overnight, like old TV
  signOffFrom: '03:00',
  signOffTo: '05:00',
  streamHeight: cfg.height, // the deploy-time height, read once in config.js: a stored setting wins and applyStreamSize clamps it to 480 | 576 | 720 | 1080
  hwEncoder: 'auto',       // auto | none | vaapi | nvenc | qsv | amf (verified with a test encode, falls back to the CPU)
  pauseBufferMinutes: 10,  // how far back you can rewind / how long you can pause live TV (0 = off)
  // The tallest picture a YouTube video is fetched at. Above 1080 many uploads are separate video and audio
  // tracks only, and the pair is played as two inputs (`src/yt-format.js`); the combined format stays at 720
  // for the videos that have no pair above it.
  maxYtHeight: 1080,
  vodSessions: 2,          // how many on-demand plays may encode at once; each is one ffmpeg on this box (a file a browser plays directly never counts)
  uploadMbps: 10,          // this server's upload speed; remote on-demand uses 80% as the ladder budget
  autoScan: true,          // rescan libraries periodically
  scanIntervalMinutes: 60,
  scanOnStartup: true,
  promosEnabled: true,     // "coming up next" announcements between programmes
  promoVoice: 'alan',
  promoVolume: 70,         // how loud the announcer sits, in percent of the level its voice is generated at (10-100)
  promoCount: 3,           // how many upcoming programmes to mention
  promoMaxSeconds: 60,
  promoReadPlots: true,
  adsEnabled: false,
  alignMinutes: 5,        // programmes start on this grid when ads are on
  breakEveryMinutes: 20,  // roughly one mid-programme break per N minutes
  breakLengthMinutes: 3,
  fillGaps: true,         // fill the gap up to the next grid line with adverts
  minChannelMinutes: 30,  // a studio/genre needs this much content to become a channel
  minTrackSeconds: 45,    // radio: a station skips anything shorter (a sting, a skit) ...
  maxTrackSeconds: 900,   // ... and anything longer (an hour-long mix); the pair is read low-to-high
  tvGenreChannelsForAll: false, // also give every TV show a genre channel, not just studio-less ones
  movieStudioChannels: true,
  movieStudioMinFilms: 5,
  movieDecadeChannels: true,
  channelOverlap: 'multi', // a title that carries two genres airs on every matching channel (multi) or on the one
                          // whose tag is rarest (single): one home per title, chosen the same way on every plan
  duplicateItems: 'keep', // the same film in two libraries: keep both copies, or assign one - the lowest item id
                          // (oneCopy) or the folder library rather than a media server (preferLocal)
  plexPreferOptimized: false, // scanPlex reads a Plex item's optimized version when the server offers one beside the
                          // original: smaller, and the relay link can actually keep up with it (D10)
};
// ---- settings are validated on the way in AND on the way out, so one bad value (a blank box, "0", NaN) can never reach the scheduler
const RANGES = {
  pauseBufferMinutes: [0, 30], maxYtHeight: [480, 2160], scanIntervalMinutes: [5, 1440], promoCount: [1, 4], promoMaxSeconds: [15, 120], alignMinutes: [1, 60],
  promoVolume: [10, 100],
  vodSessions: [1, 8], uploadMbps: [2, 1000],
  breakEveryMinutes: [5, 180], breakLengthMinutes: [0.5, 15], minChannelMinutes: [0, 1000], movieStudioMinFilms: [1, 1000],
  minTrackSeconds: [0, 3600], maxTrackSeconds: [1, 86400],
};
const ENUMS = { hwEncoder: ['auto', 'none', 'vaapi', 'nvenc', 'qsv', 'amf'], streamHeight: [480, 576, 720, 1080], subtitleMode: ['off', 'soft', 'foreign', 'always'], radioStyle: ['classic', 'blur', 'bars'], language: ['eng', 'fre', 'ger', 'spa', 'ita', 'jpn', 'kor', 'chi', 'rus', 'por', 'dut', 'wel'], channelOverlap: ['multi', 'single'], duplicateItems: ['keep', 'oneCopy', 'preferLocal'] };
const TIMES = new Set(['signOffFrom', 'signOffTo']);
/** The value to store/use for this setting, or undefined if what was given is not usable. */
export function fitSetting(key, v) {
  const d = DEFAULTS[key];
  if (typeof d === 'boolean') return v === true || v === 'true' || v === 1 ? true : v === false || v === 'false' || v === 0 ? false : undefined;
  if (typeof d === 'number') {
    if (v === null || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    if (ENUMS[key]) return ENUMS[key].includes(n) ? n : undefined;
    const r = RANGES[key];
    return r ? Math.min(r[1], Math.max(r[0], n)) : n;
  }
  if (typeof d === 'string') {
    if (typeof v !== 'string') return undefined;
    if (ENUMS[key] && !ENUMS[key].includes(v)) return undefined;
    if (TIMES.has(key) && !/^\d{1,2}:\d{2}$/.test(v)) return undefined;
    return v;
  }
  return v;
}
export function getSettings(db) {
  const out = { ...DEFAULTS };
  for (const r of db.prepare('SELECT key,value FROM settings').all()) {
    if (!(r.key in DEFAULTS)) continue;
    try { const v = fitSetting(r.key, JSON.parse(r.value)); if (v !== undefined) out[r.key] = v; } catch { /* ignore */ }
  }
  return out;
}
export function setSettings(db, patch) {
  const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue;
    const fit = fitSetting(k, v);
    if (fit !== undefined) st.run(k, JSON.stringify(fit)); // unusable values are ignored, the previous setting stays
  }
  return getSettings(db);
}
