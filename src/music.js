// The music channels Videodyne offers, one curator per genre.
//
// A row is NOT a starter pack. Nothing is pinned, nothing is seeded, and no video is stored: the owner
// presses Add and the row's URL becomes a `youtube_music` library (`src/youtube.js`), listed by yt-dlp at
// scan time and played by resolving each video while it airs - so a channel of music videos costs no disk
// and no download. That distinction is why this table exists at all: `docs/STARTER.md` refuses a
// music-video *pack*, because a pinned video address is someone else's upload re-served, and this is the
// other thing - a curator's own channel, read at runtime, added only because somebody asked.
//
// `genres` must be a tag `src/channels.js` already has a brand for: the scan files every video of the
// source under these tags, and the planner puts them on that brand's channel in the 5xx band. `verified`
// is the date the curator's page last answered, which is all an HTTP check can say; `node
// tools/music.mjs --check` is the stronger test, because it counts what the source actually lists.
//
// A channel the owner pastes is the same act one step further: not a row this repository vouches for, but
// an address they chose, read at runtime and never copied - the same thing pasting a YouTube channel into
// Setup does. It may be a **playlist**, because that is the shape a 24/7-style rotation actually has, and
// its genre is checked against the roster so the videos still reach the brand's channel.
//
// A row may be a playlist for the same reason, and the last three rows are: a rotation that only exists as
// somebody's queue on YouTube is still an address read at scan time, never a relay and never a copy. What
// bounds it is what bounds a curator's channel - `verified` is the day the page answered, `node
// tools/music.mjs` re-reads the listing, and `scanYoutubeLibrary` throws on an empty answer instead of
// emptying the library, so a deleted or renamed playlist leaves what it already listed still airing.
//
// A family carries one station and one music-video channel, so a second row on one family names the
// **family** its genre airs on (`family`, default `id`) and the label it is offered and added under
// (`name`, default `brand`) - without the second field a second Strobe row would add a second library
// called "Strobe" beside the one already there.
//
// Three rows are the exception to "nothing is seeded": Night Out, Tripping and Chilling name a `channel`
// of their own and `seedPlaylistChannels` adds them once, on the boot of the upgrade, because a rotation
// the owner asked for by name has to be there when they look. Every other row still waits for Add, and a
// row removed on Setup > Channels stays removed: the marker is written whether or not the seed added
// anything, exactly as `src/starter.js` keeps a deleted pack deleted.

import { createCustomChannel, customChannelFor, musicGenres } from './channels.js';

/** An error the route can answer with: Fastify reads `statusCode` off a thrown error. */
const withStatus = (statusCode, message) => Object.assign(new Error(message), { statusCode });
/** A `libraries.genres` JSON array, read without throwing: a row written by hand may hold anything. */
const tags = (raw) => { try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/**
 * One offered channel: `{ id, brand, genres, url, curator, note, verified }`, where `url` is a curator's
 * channel page or a playlist, `family`/`name` are set only by a second row on one family, and `channel`
 * is set only by a row that airs as a channel of its own rather than filling a brand's.
 * @type {Array<{id: string, brand: string, genres: string[], url: string, curator: string, note: string, verified: string, family?: string, name?: string, channel?: string}>}
 */
export const MUSIC_CHANNELS = [
  {
    id: 'blocks',
    brand: 'Blocks',
    genres: ['hip'],
    url: 'https://www.youtube.com/@MassAppeal',
    curator: 'Mass Appeal',
    note: 'Hip-hop from the New York label and media house: singles and the videos that go with them.',
    verified: '2026-12-06',
  },
  {
    id: 'velour',
    brand: 'Velour',
    genres: ['r&b'],
    url: 'https://www.youtube.com/@MotownRecords',
    curator: 'Motown Records',
    note: 'Soul and R&B from the label that named the sound, with a video per single.',
    verified: '2026-12-06',
  },
  {
    id: 'strobe',
    brand: 'Strobe',
    genres: ['dance'],
    url: 'https://www.youtube.com/@SpinninRecords',
    curator: "Spinnin' Records",
    note: 'House and dance singles from the label, one official video per release.',
    verified: '2026-12-06',
  },
  {
    id: 'anvil',
    brand: 'Anvil',
    genres: ['metal'],
    url: 'https://www.youtube.com/@NuclearBlastRecords',
    curator: 'Nuclear Blast',
    note: 'Metal across its sub-genres, from a label that has released it since 1987.',
    verified: '2026-12-06',
  },
  {
    id: 'pin',
    brand: 'Pin',
    genres: ['punk'],
    url: 'https://www.youtube.com/@FearlessRecords',
    curator: 'Fearless Records',
    note: 'Punk and post-hardcore: the label channel, one video per single.',
    verified: '2026-12-06',
  },
  {
    id: 'bedsit',
    brand: 'Bedsit',
    genres: ['indie'],
    url: 'https://www.youtube.com/@SubPop',
    curator: 'Sub Pop',
    note: 'Indie and alternative from the label that signed Nirvana, still releasing videos.',
    verified: '2026-12-06',
  },
  {
    id: 'watt',
    brand: 'Watt',
    genres: ['rock'],
    url: 'https://www.youtube.com/@InsideOutMusic',
    curator: 'InsideOut Music',
    note: 'Rock and progressive rock from the label: official videos and album singles.',
    verified: '2026-12-06',
  },
  {
    id: 'gloss',
    brand: 'Gloss',
    genres: ['pop'],
    url: 'https://www.youtube.com/@AtlanticRecords',
    curator: 'Atlantic Records',
    note: 'Pop singles from the major label, one official video per release.',
    verified: '2026-12-06',
  },
  {
    id: 'dusty',
    brand: 'Dusty',
    genres: ['country'],
    url: 'https://www.youtube.com/@CountryMusic',
    curator: 'Country Music',
    note: 'Country singles and the official videos that go with them.',
    verified: '2026-12-06',
  },
  {
    id: 'cadence',
    brand: 'Cadence',
    genres: ['jazz'],
    url: 'https://www.youtube.com/@BlueNoteRecords',
    curator: 'Blue Note Records',
    note: 'Jazz from the label that recorded the canon, plus its current artists.',
    verified: '2026-12-06',
  },
  {
    id: 'smokestack',
    brand: 'Smokestack',
    genres: ['blues'],
    url: 'https://www.youtube.com/@RufRecords',
    curator: 'Ruf Records',
    note: 'Blues from the German label: official videos for its own roster.',
    verified: '2026-12-06',
  },
  {
    id: 'kindling',
    brand: 'Kindling',
    genres: ['classical'],
    url: 'https://www.youtube.com/@WarnerClassics',
    curator: 'Warner Classics',
    note: 'Classical recordings from the label, with the video made for the release.',
    verified: '2026-12-06',
  },
  {
    id: 'tidepool',
    brand: 'Tidepool',
    genres: ['reggae'],
    url: 'https://www.youtube.com/@BobMarley',
    curator: 'Bob Marley',
    note: "The Marley estate's own channel: the official videos, remastered.",
    verified: '2026-12-06',
  },
  {
    id: 'moonshine',
    brand: 'Moonshine',
    genres: ['folk'],
    url: 'https://www.youtube.com/@NoDepression',
    curator: 'No Depression',
    note: 'Folk, roots and bluegrass, from the magazine that has covered the field since 1995.',
    verified: '2026-12-06',
  },
  {
    id: 'score',
    brand: 'Score',
    genres: ['soundtrack'],
    url: 'https://www.youtube.com/@LakeshoreRecords',
    curator: 'Lakeshore Records',
    note: 'Film and television scores, released by the soundtrack label with a video per cue.',
    verified: '2026-12-06',
  },
  {
    id: 'caliente',
    brand: 'Caliente',
    genres: ['latin'],
    url: 'https://www.youtube.com/@WarnerMusicMexico',
    curator: 'Warner Music Mexico',
    note: 'Latin pop and regional music from the label, one official video per single.',
    verified: '2026-12-06',
  },
  {
    id: 'hallyu',
    brand: 'Hallyu',
    genres: ['k-pop'],
    url: 'https://www.youtube.com/@SMTOWN',
    curator: 'SM Entertainment',
    note: 'K-pop from the label that helped invent the format: one music video per release.',
    verified: '2026-12-06',
  },
  {
    id: 'sublevel',
    brand: 'Sublevel',
    genres: ['drum and bass'],
    url: 'https://www.youtube.com/@UKFDrumandBass',
    curator: 'UKF',
    note: 'The drum & bass label channel: singles, remixes and the occasional full mix.',
    verified: '2026-12-06',
  },
  {
    id: 'sunbird',
    brand: 'Sunbird',
    genres: ['afrobeats'],
    url: 'https://www.youtube.com/@COLORSxSTUDIOS',
    curator: 'COLORS',
    note: 'Stripped-back performances drawn from soul, hip-hop and Afrobeats - a curator, not a label.',
    verified: '2026-12-06',
  },
  {
    id: 'brisa',
    brand: 'Brisa',
    genres: ['reggaeton'],
    url: 'https://www.youtube.com/@RimasMusic',
    curator: 'Rimas Music',
    note: 'Reggaeton and Latin trap, from the Puerto Rican label and publisher.',
    verified: '2026-12-06',
  },
  {
    id: 'shinkansen',
    brand: 'Shinkansen',
    genres: ['j-pop'],
    url: 'https://www.youtube.com/@The_FirstTake',
    curator: 'THE FIRST TAKE',
    note: 'One-take performances by Japanese artists, filmed for the channel.',
    verified: '2026-12-06',
  },
  {
    id: 'haze',
    brand: 'Haze',
    genres: ['shoegaze'],
    url: 'https://www.youtube.com/@NettwerkMusic',
    curator: 'Nettwerk Music',
    note: 'Dream pop, shoegaze and ambient from the label that released the first Dead Can Dance records.',
    verified: '2026-12-06',
  },
  {
    id: 'angst',
    brand: 'Angst',
    genres: ['pop punk'],
    url: 'https://www.youtube.com/@fueledbyramen',
    curator: 'Fueled By Ramen',
    note: 'The label itself: pop-punk and emo singles with their official videos.',
    verified: '2026-12-06',
  },
  {
    id: 'chrome',
    brand: 'Chrome',
    genres: ['synthwave'],
    url: 'https://www.youtube.com/@NewRetroWave',
    curator: 'NewRetroWave',
    note: 'Synthwave and retrowave, mostly one promo video per release.',
    verified: '2026-12-06',
  },
  {
    id: 'cartridge',
    brand: 'Cartridge',
    genres: ['game music'],
    url: 'https://www.youtube.com/@GameChops',
    curator: 'GameChops',
    note: 'Licensed video-game music, remixed and released as singles with a video each.',
    verified: '2026-12-06',
  },
  {
    id: 'chorus',
    brand: 'Chorus',
    genres: ['gospel'],
    url: 'https://www.youtube.com/@BethelMusic',
    curator: 'Bethel Music',
    note: 'Contemporary worship: live sessions and studio videos.',
    verified: '2026-12-06',
  },
  {
    id: 'porchlight',
    brand: 'Porchlight',
    genres: ['americana'],
    url: 'https://www.youtube.com/@GemsOnVHS',
    curator: 'GemsOnVHS',
    note: 'Americana and country sessions, filmed where the artists live.',
    verified: '2026-12-06',
  },
  {
    id: 'monsoon',
    brand: 'Monsoon',
    genres: ['bollywood'],
    url: 'https://www.youtube.com/@tseries',
    curator: 'T-Series',
    note: 'Indian film and pop songs: the label that publishes them, with a video per release.',
    verified: '2026-12-06',
  },
  // Three rotations that only exist as a playlist, so that is what their row reads: the family says which
  // channel the genre airs on, the name says what the offer lists and the library is called. Each genre is a
  // tag its own family already carries and no other row claims, so the videos land on that brand's channel
  // rather than inventing a brand, a dial or a station for them.
  {
    id: 'night-out',
    family: 'strobe',
    brand: 'Strobe',
    name: 'Night Out',
    channel: 'Night Out',
    genres: ['electro'],
    url: 'https://www.youtube.com/playlist?list=PL-NaWHOIIVaIdfml2j_kOZp5ll-3xj7wK',
    curator: 'Ashley Macallister',
    note: 'A club rotation kept as a playlist: bass house, big-room electro and the remixes that go with them.',
    verified: '2026-12-15',
  },
  {
    id: 'tripping',
    family: 'sublevel',
    brand: 'Sublevel',
    name: 'Tripping',
    channel: 'Tripping',
    genres: ['dubstep'],
    url: 'https://www.youtube.com/playlist?list=PL-NaWHOIIVaIFolP-azQEOwhZJ4dRS_Jg',
    curator: 'Ashley Macallister',
    note: 'Bass music kept as a playlist: dubstep, wobble and the future-bass singles around it.',
    verified: '2026-12-15',
  },
  {
    id: 'chilling',
    family: 'haze',
    brand: 'Haze',
    name: 'Chilling',
    channel: 'Chilling',
    genres: ['dream pop'],
    url: 'https://www.youtube.com/playlist?list=PL-NaWHOIIVaLQpB-yJRbROhZNwhAXYQSO',
    curator: 'Ashley Macallister',
    note: 'Dream pop and psych soul from the playlist its curator titles "chilling".',
    verified: '2026-12-15',
  },
];

/** One row, by the id the catalogue and the route both use. */
export const musicChannel = (id) => MUSIC_CHANNELS.find((c) => c.id === String(id || '').trim()) || null;

/**
 * The offer, with what the owner has already added. `added` is the library id that holds that URL (a
 * channel is one library, because `libraries.path` is unique), so the tab can show Add or on/off rather
 * than offering a second copy of something already airing. `name` is the row's own label when it carries
 * one, which is how a second row on a family is told apart from the first in the table it is listed in,
 * and `channel` is the channel a row of its own airs on (`null` when it fills a brand's instead).
 */
export function musicCatalog(db) {
  const have = new Map(db.prepare("SELECT id, path, enabled FROM libraries WHERE type='youtube_music'").all().map((r) => [r.path, r]));
  return MUSIC_CHANNELS.map((c) => {
    const lib = have.get(c.url);
    return {
      id: c.id, name: c.name || c.brand, genres: c.genres, url: c.url, curator: c.curator, note: c.note, verified: c.verified,
      channel: c.channel || null,
      added: lib ? lib.id : null, enabled: lib ? !!lib.enabled : false,
    };
  });
}

/**
 * Add one row as a library. The row decides the address and the genre tags, so neither the browser nor a
 * request body can point this at an arbitrary URL or file a channel under a genre the roster never named -
 * the same shape `POST /api/live/antenna` takes (`docs/API.md`). `group_mode` stays `inferred` and there is
 * no channel group unless the row names a `channel` of its own: then the library is claimed into a custom
 * music channel of that label instead (`createCustomChannel`), which is what makes Night Out, Tripping and
 * Chilling channels rather than more videos on Strobe, Sublevel and Haze. The library is called after the
 * row's own label, so a second row on a family is a row of its own on the Libraries tab rather than a
 * second library with the first one's name.
 */
export function addMusicChannel(db, id, name) {
  const c = musicChannel(id);
  if (!c) throw withStatus(404, 'no such music channel');
  const taken = db.prepare('SELECT type FROM libraries WHERE path=?').get(c.url);
  if (taken) {
    throw withStatus(409, taken.type === 'youtube_music'
      ? `${c.name || c.brand} is already added`
      : `${c.name || c.brand} is already a library (${taken.type}) - remove it on the Libraries tab first, then add it again`);
  }
  if (c.channel && customChannelFor(db, c.channel)) {
    throw withStatus(409, `"${c.channel}" is already a channel - remove it on Setup > Channels first, then add it again`);
  }
  const r = db.prepare("INSERT INTO libraries(name,path,type,genres) VALUES(?,?,'youtube_music',?)")
    .run(String(name || '').trim().slice(0, 60) || c.name || c.brand, c.url, JSON.stringify(c.genres));
  const lib = db.prepare('SELECT * FROM libraries WHERE id=?').get(Number(r.lastInsertRowid));
  if (c.channel) createCustomChannel(db, { name: c.channel, kind: 'music', libraryIds: [lib.id] });
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(lib.id);
}

/** The settings key that says the three rows with a channel of their own were offered once. Internal on
 * purpose: it is not in `DEFAULTS`, so the Settings tab never shows it and a saved setting cannot
 * overwrite it - the same arrangement as `starter_seeded` (`src/starter.js:157`). */
export const PLAYLIST_SEEDED = 'music_seeded';

/**
 * Add the rows that name their own channel once: Night Out, Tripping and Chilling are in the guide when
 * the owner opens it after the upgrade, instead of waiting for three presses of Add. Rows only - nothing
 * here fetches, so a boot never waits on a request, and the first scan reads each playlist exactly like
 * an added one.
 *
 * The marker is written on both paths, which is what makes the two promises true at once: an install that
 * already holds a row gains nothing on its next boot, and a row the owner removes stays removed (the
 * arrangement `ensureStarterPacks` uses for the packs, `src/starter.js:288`). A URL that is already a
 * library - added by hand while the version was being tested - is claimed rather than added twice, and a
 * channel of that name that already exists is left exactly as it is.
 */
export function seedPlaylistChannels(db) {
  if (db.prepare('SELECT value FROM settings WHERE key=?').get(PLAYLIST_SEEDED)) return { seeded: 0, channels: [] };
  const added = [];
  for (const row of MUSIC_CHANNELS.filter((c) => c.channel)) {
    try {
      const lib = db.prepare('SELECT id, channel_group FROM libraries WHERE path=?').get(row.url);
      if (!lib) {
        addMusicChannel(db, row.id);
        added.push(row.channel);
      } else if (!String(lib.channel_group || '').trim()) {
        createCustomChannel(db, { name: row.channel, kind: 'music', libraryIds: [lib.id] });
        added.push(row.channel);
      }
    } catch (e) {
      if (e.statusCode !== 409) throw e; // a channel of that name is already there: nothing to add
    }
  }
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(PLAYLIST_SEEDED, String(Date.now()));
  return { seeded: added.length, channels: added };
}

// ---------------------------------------------------------------- a channel the owner pastes
// The offer above is a table because a pinned *video* address is somebody else's upload re-served
// (`docs/STARTER.md`). A channel or playlist the owner pastes is the other thing: an address read at
// scan time and never copied, exactly as pasting a YouTube channel into Setup already works. A playlist
// is the shape a 24/7-style rotation actually has - a curator's queue kept on YouTube - so it is what
// this takes besides a channel page. A single video is refused: one upload is not a channel, and it
// belongs to a `youtube` library.

/**
 * The canonical address for a channel page or a playlist, or null when it is neither. A tracking
 * parameter, a mobile host and the scheme are normalised away, because they are the same channel: the
 * path is what `libraries.path` stores and what the scan hands to yt-dlp.
 */
export function channelUrl(raw) {
  const v = String(raw || '').trim();
  if (!/^https?:\/\//i.test(v)) return null;
  let u;
  try { u = new URL(v); } catch { return null; }
  if (u.hostname.toLowerCase().replace(/^(www|m)\./, '') !== 'youtube.com') return null;
  const pathname = u.pathname.replace(/\/+$/, '');
  if (pathname === '/playlist') {
    const list = String(u.searchParams.get('list') || '');
    return /^[\w-]{2,64}$/.test(list) ? `https://www.youtube.com/playlist?list=${list}` : null;
  }
  const m = /^\/@([\w.-]+)$/.exec(pathname);
  return m ? `https://www.youtube.com/@${m[1]}` : null;
}

/**
 * Add a music-video channel the owner pasted, filed under one genre the roster already names. The scan
 * then reads it exactly as an offered row does (`src/scanner.js`), so its videos land on that brand's
 * channel in the 5xx band with an artist split out of each title - which is what gives them the
 * Artist - Title lower-third and the pop-up facts a music video already gets. Nothing is downloaded and
 * nothing is pinned.
 *
 * The genre is checked against the roster rather than trusted, for the reason `musicGenres` gives.
 */
export function addMusicLibrary(db, { url, genre, name } = {}) {
  const path = channelUrl(url);
  if (!path) throw withStatus(400, 'enter a YouTube channel or playlist URL, e.g. https://www.youtube.com/playlist?list=…');
  const tag = String(genre || '').trim().toLowerCase();
  const known = musicGenres().find((g) => g.tag === tag);
  if (!known) throw withStatus(400, `pick the genre channel it airs on: ${musicGenres().map((g) => g.tag).join(', ')}`);
  const taken = db.prepare('SELECT type FROM libraries WHERE path=?').get(path);
  if (taken) {
    throw withStatus(409, taken.type === 'youtube_music'
      ? 'that channel is already a music video library'
      : `that address is already a library (${taken.type}) - remove it on the Libraries tab first, then add it again`);
  }
  const handle = /\/@([\w.-]+)$/.exec(path)?.[1];
  const r = db.prepare("INSERT INTO libraries(name,path,type,genres) VALUES(?,?,'youtube_music',?)")
    .run(String(name || '').trim().slice(0, 60) || handle || known.brand, path, JSON.stringify([tag]));
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(Number(r.lastInsertRowid));
}

/**
 * The music-video libraries this install holds that no row of the offer accounts for - a channel or
 * playlist the owner pasted. The tab needs them: `OFFER_TYPES` keeps `youtube_music` out of the generic
 * library table (`public/app.js`), so without this list a library the owner added would be invisible and
 * unremovable without the API.
 */
export function musicOwned(db) {
  const offered = new Set(MUSIC_CHANNELS.map((c) => c.url));
  return db.prepare("SELECT id,name,path,enabled,genres FROM libraries WHERE type='youtube_music' ORDER BY name COLLATE NOCASE").all()
    .filter((r) => !offered.has(r.path))
    .map((r) => ({ added: r.id, name: r.name, path: r.path, enabled: !!r.enabled, genres: tags(r.genres) }));
}

