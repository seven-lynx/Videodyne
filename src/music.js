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

/** An error the route can answer with: Fastify reads `statusCode` off a thrown error. */
const withStatus = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/**
 * One offered channel: `{ id, brand, genres, url, curator, note, verified }`.
 * @type {Array<{id: string, brand: string, genres: string[], url: string, curator: string, note: string, verified: string}>}
 */
export const MUSIC_CHANNELS = [
  {
    id: 'sublevel',
    brand: 'Sublevel',
    genres: ['drum and bass'],
    url: 'https://www.youtube.com/@UKFDrumandBass',
    curator: 'UKF',
    note: 'The drum & bass label channel: singles, remixes and the occasional full mix.',
    verified: '2026-12-02',
  },
  {
    id: 'chrome',
    brand: 'Chrome',
    genres: ['synthwave'],
    url: 'https://www.youtube.com/@NewRetroWave',
    curator: 'NewRetroWave',
    note: 'Synthwave and retrowave, mostly one promo video per release.',
    verified: '2026-12-02',
  },
  {
    id: 'cartridge',
    brand: 'Cartridge',
    genres: ['game music'],
    url: 'https://www.youtube.com/@GameChops',
    curator: 'GameChops',
    note: 'Licensed video-game music, remixed and released as singles with a video each.',
    verified: '2026-12-02',
  },
  {
    id: 'porchlight',
    brand: 'Porchlight',
    genres: ['americana'],
    url: 'https://www.youtube.com/@GemsOnVHS',
    curator: 'GemsOnVHS',
    note: 'Americana and country sessions, one song per upload - the cleanest Artist - Title listing here.',
    verified: '2026-12-02',
  },
  {
    id: 'angst',
    brand: 'Angst',
    genres: ['pop punk'],
    url: 'https://www.youtube.com/@fueledbyramen',
    curator: 'Fueled By Ramen',
    note: 'The label itself: pop-punk and emo singles with their official videos.',
    verified: '2026-12-02',
  },

  {
    id: 'shinkansen',
    brand: 'Shinkansen',
    genres: ['j-pop'],
    url: 'https://www.youtube.com/@The_FirstTake',
    curator: 'THE FIRST TAKE',
    note: 'One-take performances by Japanese artists, filmed for the channel.',
    verified: '2026-12-02',
  },
  {
    id: 'monsoon',
    brand: 'Monsoon',
    genres: ['bollywood'],
    url: 'https://www.youtube.com/@tseries',
    curator: 'T-Series',
    note: 'Indian film and pop songs: the label that publishes them, with a video per release.',
    verified: '2026-12-02',
  },
  {
    id: 'chorus',
    brand: 'Chorus',
    genres: ['gospel'],
    url: 'https://www.youtube.com/@BethelMusic',
    curator: 'Bethel Music',
    note: 'Contemporary worship: live sessions and studio videos.',
    verified: '2026-12-02',
  },
  {
    id: 'sunbird',
    brand: 'Sunbird',
    genres: ['afrobeats'],
    url: 'https://www.youtube.com/@COLORSxSTUDIOS',
    curator: 'COLORS',
    note: 'Stripped-back performances drawn from soul, hip-hop and Afrobeats - a curator, not a label.',
    verified: '2026-12-02',
  },
  {
    id: 'hallyu',
    brand: 'Hallyu',
    genres: ['k-pop'],
    url: 'https://www.youtube.com/@SMTOWN',
    curator: 'SM Entertainment',
    note: 'K-pop from the label that helped invent the format: one music video per release.',
    verified: '2026-12-02',
  },
];

/** One row, by the id the catalogue and the route both use. */
export const musicChannel = (id) => MUSIC_CHANNELS.find((c) => c.id === String(id || '').trim()) || null;

/**
 * The offer, with what the owner has already added. `added` is the library id that holds that URL (a
 * channel is one library, because `libraries.path` is unique), so the tab can show Add or on/off rather
 * than offering a second copy of something already airing.
 */
export function musicCatalog(db) {
  const have = new Map(db.prepare("SELECT id, path, enabled FROM libraries WHERE type='youtube_music'").all().map((r) => [r.path, r]));
  return MUSIC_CHANNELS.map((c) => {
    const lib = have.get(c.url);
    return {
      id: c.id, name: c.brand, genres: c.genres, url: c.url, curator: c.curator, note: c.note, verified: c.verified,
      added: lib ? lib.id : null, enabled: lib ? !!lib.enabled : false,
    };
  });
}

/**
 * Add one row as a library. The row decides the address and the genre tags, so neither the browser nor a
 * request body can point this at an arbitrary URL or file a channel under a genre the roster never named -
 * the same shape `POST /api/live/antenna` takes (`docs/API.md`). `group_mode` stays `inferred` and there is
 * no channel group: the videos are placed by genre, which is the whole point, rather than becoming a group
 * channel of their own.
 */
export function addMusicChannel(db, id, name) {
  const c = musicChannel(id);
  if (!c) throw withStatus(404, 'no such music channel');
  const taken = db.prepare('SELECT type FROM libraries WHERE path=?').get(c.url);
  if (taken) {
    throw withStatus(409, taken.type === 'youtube_music'
      ? `${c.brand} is already added`
      : `${c.brand} is already a library (${taken.type}) - remove it on the Libraries tab first, then add it again`);
  }
  const r = db.prepare("INSERT INTO libraries(name,path,type,genres) VALUES(?,?,'youtube_music',?)")
    .run(String(name || '').trim().slice(0, 60) || c.brand, c.url, JSON.stringify(c.genres));
  return db.prepare('SELECT * FROM libraries WHERE id=?').get(Number(r.lastInsertRowid));
}
