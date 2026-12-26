// Channels, and the guide numbers they live on. A channel is inferred from what a library holds
// (`inferChannels`) or minted by the owner (`createCustomChannel`), and its number is allocated inside
// the band reserved for its kind, so a channel created later can never take a number a roster entry
// already holds. `grp` is the filter chip, and a starter pack's channel must carry none, or eighteen
// seeded packs arrive as eighteen tabs. Everything here takes a `db` and answers rows: nothing in this
// module knows about HTTP, a schedule, or ffmpeg.

import { tx, getSettings } from './db.js';
import { TALK } from './scanner.js';
import { FRANCHISES, FRANCHISE_MIN_FILMS, matchFranchise } from './franchises.js';

// ---- naming -------------------------------------------------------------

// A network is a brand word and its channels lead with it: `Nightshade` (shows) and `Nightshade
// Grindhouse` (films) are two channels of one network, and a horror viewer who learns 110 learns 310
// by adding 200. The medium is never in the name - no `TV`, `Cinema`, `Movies` or `FM` - because the
// number band and the guide's network chip are what say which is which.
//
// The roster is explicit and append-only: an entry names the channels of one network, the genres each
// answers to, and the number block its channels are allocated from. Array order means nothing, and a
// genre that is not on the roster invents no channel of its own: the item falls to the medium's
// catch-all, because a genre nobody funded is not a brand. A franchise (`src/franchises.js`) reserves
// numbers the same way but is not an entry here: it has no genre, and no shipped mark yet, so its
// channel draws its name in the corner (`brandArt` answers null).
const NETWORKS = [
  { id: 'nightshade', brand: 'Nightshade', tv: 110, film: 310, channels: [
    { kind: 'tv', name: 'Nightshade', genres: ['horror'] },
    { kind: 'movie', name: 'Nightshade Grindhouse', genres: ['horror'] },
  ] },
  { id: 'nailbiter', brand: 'Nailbiter', tv: 113, film: 313, channels: [
    { kind: 'tv', name: 'Nailbiter', genres: ['thriller', 'suspense'] },
    { kind: 'movie', name: 'Nailbiter After Dark', genres: ['thriller'] },
  ] },
  { id: 'chortle', brand: 'Chortle', tv: 116, film: 316, channels: [
    { kind: 'tv', name: 'Chortle', genres: ['comedy'] },
    { kind: 'tv', name: 'Chortle Open Mic', genres: ['stand-up', 'stand up'] },
    { kind: 'movie', name: 'Chortle House', genres: ['comedy'] },
  ] },
  { id: 'longform', brand: 'Longform', tv: 119, film: 319, channels: [
    { kind: 'tv', name: 'Longform', genres: ['drama'] },
    { kind: 'tv', name: 'Longform Short Season', genres: ['mini-series'] },
    { kind: 'movie', name: 'Longform Goldleaf', genres: ['drama'] },
    { kind: 'movie', name: 'Longform Teleplay', genres: ['tv movie'] },
  ] },
  { id: 'herringbone', brand: 'Herringbone', tv: 122, film: 322, channels: [
    { kind: 'tv', name: 'Herringbone', genres: ['mystery'] },
    { kind: 'movie', name: 'Herringbone Cipher', genres: ['mystery'] },
  ] },
  { id: 'gavel', brand: 'Gavel', tv: 125, film: 325, channels: [
    { kind: 'tv', name: 'Gavel', genres: ['crime'] },
    { kind: 'movie', name: 'Gavel Lineup', genres: ['crime'] },
  ] },
  { id: 'slowburn', brand: 'Slowburn', tv: 128, film: 328, channels: [
    { kind: 'tv', name: 'Slowburn', genres: ['romance'] },
    { kind: 'tv', name: 'Slowburn Longstory', genres: ['soap'] },
    { kind: 'movie', name: 'Slowburn Candlelight', genres: ['romance'] },
  ] },
  { id: 'warpwell', brand: 'Warpwell', tv: 131, film: 331, channels: [
    { kind: 'tv', name: 'Warpwell', genres: ['science fiction', 'sci-fi', 'sci-fi & fantasy'] },
    { kind: 'movie', name: 'Warpwell Deep Field', genres: ['science fiction', 'sci-fi'] },
  ] },
  { id: 'runegate', brand: 'Runegate', tv: 134, film: 334, channels: [
    { kind: 'tv', name: 'Runegate', genres: ['fantasy'] },
    { kind: 'movie', name: 'Runegate Mythos', genres: ['fantasy'] },
  ] },
  { id: 'hearthside', brand: 'Hearthside', tv: 137, film: 337, channels: [
    { kind: 'tv', name: 'Hearthside', genres: ['family'] },
    { kind: 'tv', name: 'Hearthside Kites', genres: ['children', 'kids'] },
    { kind: 'movie', name: 'Hearthside Popcorn', genres: ['family'] },
  ] },
  { id: 'inkwell', brand: 'Inkwell', tv: 140, film: 340, channels: [
    { kind: 'tv', name: 'Inkwell', genres: ['animation'] },
    { kind: 'tv', name: 'Inkwell Cel Frame', genres: ['anime'] },
    { kind: 'movie', name: 'Inkwell Flipbook', genres: ['animation'] },
  ] },
  { id: 'fieldwork', brand: 'Fieldwork', tv: 143, channels: [
    { kind: 'tv', name: 'Fieldwork', genres: ['documentary'] },
  ] },
  { id: 'redline', brand: 'Redline', tv: 146, film: 346, channels: [
    { kind: 'tv', name: 'Redline', genres: ['action', 'action & adventure'] },
    { kind: 'movie', name: 'Redline Blast Radius', genres: ['action'] },
  ] },
  { id: 'trailhead', brand: 'Trailhead', tv: 149, film: 349, channels: [
    { kind: 'tv', name: 'Trailhead', genres: ['adventure'] },
    { kind: 'movie', name: 'Trailhead Compass Rose', genres: ['adventure'] },
  ] },
  { id: 'foxhole', brand: 'Foxhole', tv: 152, film: 352, channels: [
    { kind: 'tv', name: 'Foxhole', genres: ['war', 'war & politics'] },
    { kind: 'movie', name: 'Foxhole Beachhead', genres: ['war'] },
  ] },
  { id: 'dustline', brand: 'Dustline', tv: 155, channels: [
    { kind: 'tv', name: 'Dustline', genres: ['western'] },
  ] },
  { id: 'recollect', brand: 'Recollect', tv: 158, film: 358, channels: [
    { kind: 'tv', name: 'Recollect', genres: ['history'] },
    { kind: 'movie', name: 'Recollect Monolith', genres: ['history'] },
  ] },
  { id: 'portrait', brand: 'Portrait', tv: 161, film: 361, channels: [
    { kind: 'tv', name: 'Portrait', genres: ['biography'] },
    { kind: 'movie', name: 'Portrait Testament', genres: ['biography'] },
  ] },
  { id: 'backbeat', brand: 'Backbeat', tv: 164, film: 364, channels: [
    { kind: 'tv', name: 'Backbeat', genres: ['music'] },
    { kind: 'movie', name: 'Backbeat Amplifier', genres: ['music'] },
  ] },
  { id: 'marquee', brand: 'Marquee', tv: 167, channels: [
    { kind: 'tv', name: 'Marquee', genres: ['musical'] },
  ] },
  // Real networks are lumpy: these four film channels have no TV sibling, so they sit in the film band
  // on their own with no partner 200 below to mirror.
  { id: 'verity', brand: 'Verity', film: 370, channels: [
    { kind: 'movie', name: 'Verity', genres: ['documentary'] },
  ] },
  { id: 'tumbleweed', brand: 'Tumbleweed', film: 373, channels: [
    { kind: 'movie', name: 'Tumbleweed', genres: ['western'] },
  ] },
  { id: 'overture', brand: 'Overture', film: 376, channels: [
    { kind: 'movie', name: 'Overture', genres: ['musical'] },
  ] },
  { id: 'guffaw', brand: 'Guffaw', film: 379, channels: [
    { kind: 'movie', name: 'Guffaw', genres: ['comedy'] },
  ] },
  // One-brand TV channels: a genre with no film counterpart still belongs to a network of its own.
  { id: 'buzzer', brand: 'Buzzer', tv: 170, channels: [{ kind: 'tv', name: 'Buzzer', genres: ['game show'] }] },
  { id: 'after-hours', brand: 'After Hours', tv: 173, channels: [{ kind: 'tv', name: 'After Hours', genres: ['talk', 'talk show'] }] },
  { id: 'unscripted', brand: 'Unscripted', tv: 176, channels: [{ kind: 'tv', name: 'Unscripted', genres: ['reality', 'reality-tv'] }] },
  { id: 'skillet', brand: 'Skillet', tv: 179, channels: [{ kind: 'tv', name: 'Skillet', genres: ['food'] }] },
  { id: 'passages', brand: 'Passages', tv: 182, channels: [{ kind: 'tv', name: 'Passages', genres: ['travel'] }] },
  { id: 'curio', brand: 'Curio', tv: 185, channels: [{ kind: 'tv', name: 'Curio', genres: ['special interest'] }] },
  { id: 'extra-time', brand: 'Extra Time', tv: 188, channels: [{ kind: 'tv', name: 'Extra Time', genres: ['sport', 'sports'] }] },
  { id: 'bulletin', brand: 'Bulletin', tv: 191, channels: [{ kind: 'tv', name: 'Bulletin', genres: ['news'] }] },
  { id: 'small-print', brand: 'Small Print', tv: 194, channels: [{ kind: 'tv', name: 'Small Print', genres: ['indie'] }] },
];

/** `kind\0genre` -> the channel that genre airs on, built once at import so a name is spelled in one place. */
const GENRE_CHANNELS = new Map();
for (const n of NETWORKS) for (const c of n.channels) for (const g of c.genres) GENRE_CHANNELS.set(`${c.kind}\u0000${g}`, { network: n.id, name: c.name });

// The guide is laid out in bands, so the medium is legible from the number alone - 1xx is television,
// 3xx its films, 8xx the radio - and a network added later takes the next free slot in its own band
// instead of the next number anywhere, which is what renumbered every channel below the insertion point.
// Inside a band a roster channel sits where the roster reserves it (Nightshade 110, its films 310), and
// only what the roster cannot place (a studio, a group, the catch-all) fills in around it. A reserved slot
// is held even while the channel that owns it is not in the guide yet, so a studio channel created first -
// by a library that arrived before the horror shows did - cannot sit on the number a network is promised.
const BANDS = { tv: [110, 299], movie: [310, 449], clips: [450, 499], music: [500, 599], live: [600, 699], radio: [800, 899] };
/** `kind` + name -> the number the roster reserves for it; the map the one-time pass renumbers from. Keyed by
 * kind because a film studio and a television studio can share a name, and a live stream can carry one too.
 * A franchise reserves its block the same way, so a channel created later can never sit on 197 or 397. */
const ROSTER_NUMBER = new Map();
for (const n of [...NETWORKS, ...FRANCHISES]) for (const c of n.channels) { const num = c.kind === 'tv' ? n.tv : n.film; if (num) ROSTER_NUMBER.set(`${c.kind}\u0000${c.name}`, num); }
/** Every number the roster reserves, whoever is asking: a slot belongs to its channel before that channel exists. */
const RESERVED = new Set(ROSTER_NUMBER.values());
/** The band a kind is allocated from; a kind with no band of its own (a group of clips, an odd one) lands in the nearest. */
const bandFor = (kind) => BANDS[kind] || BANDS.tv;
/** Which kind's band holds a number, or undefined in the gaps between the bands. */
const bandOwner = (n) => Object.keys(BANDS).find((k) => n >= BANDS[k][0] && n <= BANDS[k][1]);
// A media server's channels are a block of their own, a thousand numbers per kind, so a viewer reading the
// guide can tell the server's horror channel from the folder's without opening either: the folder's stays in
// its 3xx slot and the server's starts at 1000. The local bands and their reserved roster slots never reach
// these numbers, so the two blocks cannot collide (PLEX2/P4).
const PLEX_BANKS = { movie: [1000, 1999], tv: [2000, 2999], clips: [3000, 3999], music: [4000, 4999], radio: [5000, 5999], live: [6000, 6999] };
/**
 * Where a channel belongs: the number the roster reserves for its kind and name, else the first free slot in
 * its band. `taken` holds the numbers already spoken for, so the caller decides who has a claim - a number
 * the owner set by hand claims its slot first and is never moved - and a slot the roster reserves for a
 * channel that does not exist yet is not free to anyone else. `bank` puts the channel in a media server's
 * block instead of a local band, where the roster reserves nothing.
 */
function allocate(name, kind, taken, bank = null) {
  if (bank) {
    const [bfrom, bto] = PLEX_BANKS[kind] || PLEX_BANKS.tv;
    for (let n = bfrom; n <= bto; n++) if (!taken.has(n)) return n;
    // a server of more than a thousand channels of one kind: keep counting rather than reusing a number
    let n = bto + 1;
    while (taken.has(n)) n++;
    return n;
  }
  const want = ROSTER_NUMBER.get(`${kind}\u0000${name}`);
  if (want != null && !taken.has(want)) return want;
  const [from, to] = bandFor(kind);
  for (let n = from; n <= to; n++) if (!taken.has(n) && !RESERVED.has(n)) return n;
  // a band this full is a library of hundreds of channels: keep counting past the ceiling rather than hand
  // out a number that is already in use - and past the bands it walks into, so a source of hundreds of streams
  // cannot push the radio stations out of 8xx, the number a listener reads off the guide.
  let n = to + 1;
  while (taken.has(n) || RESERVED.has(n) || (bandOwner(n) ?? kind) !== kind) n++;
  return n;
}

// The columns a channel row is read with, and the one place they are listed: the API hands exactly this row
// to the guide, and `network` is in it because the guide's Networks chip filters on that field - a field the
// client is not given is a chip that cannot answer. Studio, group, talk and live channels are outside the
// roster and carry no network, so they answer `null` there. `medium` is here for the same reason: a live
// channel is one kind and either a music-video or a radio station, and the Music Videos chip reads it.
// `source_id`/`source_name` say which media server built the channel: the guide draws a source chip and a dim
// source line from them, and a source's channels sit in their own numbered block (PLEX2/P4). The name comes
// through a subquery rather than a join, so every query that lists these columns keeps working unchanged.
export const CHANNEL_COLUMNS = 'id, key, kind, medium, COALESCE(name_override, auto_name) AS name, auto_name, name_override, number, enabled, item_count, grp, network, ads, popups, source_id, (SELECT name FROM sources WHERE sources.id = channels.source_id) AS source_name';

const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** The channel a genre airs on, or null when the roster has no row for it - the caller then falls back to the catch-all. */
function genreChannelName(kind, genre) {
  return GENRE_CHANNELS.get(`${kind}\u0000${genre.toLowerCase().trim()}`) || null;
}

// A music station is its video channel plus a dial position, the way a real one is known by its
// frequency: `Blocks` and `Blocks 92.1` are one network, and the numeral stands where a generic "FM"
// used to. `key` is the station's identity, carried over from before the rename so that a rebuild
// renames the channel instead of recreating it and handing it a new number.
const MUSIC_FAMILIES = [
  { id: 'blocks', key: 'urban beats', brand: 'Blocks', dial: '92.1', genres: ['hip', 'rap'] },
  { id: 'velour', key: 'smooth grooves', brand: 'Velour', dial: '94.7', genres: ['r&b', 'soul', 'funk'] },
  { id: 'strobe', key: 'dance floor', brand: 'Strobe', dial: '88.3', genres: ['dance', 'electro', 'house', 'techno', 'trance'] },
  { id: 'anvil', key: 'metal mayhem', brand: 'Anvil', dial: '96.2', genres: ['metal'] },
  { id: 'pin', key: 'punk rocks', brand: 'Pin', dial: '90.9', genres: ['punk'] },
  { id: 'bedsit', key: 'alt tracks', brand: 'Bedsit', dial: '91.7', genres: ['indie', 'alternative'] },
  { id: 'watt', key: 'rock box', brand: 'Watt', dial: '98.4', genres: ['rock'] },
  { id: 'gloss', key: 'pop videos', brand: 'Gloss', dial: '100.1', genres: ['pop'] },
  { id: 'dusty', key: 'country roads', brand: 'Dusty', dial: '87.9', genres: ['country'] },
  { id: 'cadence', key: 'jazz lounge', brand: 'Cadence', dial: '103.2', genres: ['jazz'] },
  { id: 'smokestack', key: 'blues cafe', brand: 'Smokestack', dial: '89.5', genres: ['blues'] },
  { id: 'kindling', key: 'classical hall', brand: 'Kindling', dial: '90.3', genres: ['classical'] },
  { id: 'tidepool', key: 'island vibes', brand: 'Tidepool', dial: '95.8', genres: ['reggae'] },
  { id: 'moonshine', key: 'folk fire', brand: 'Moonshine', dial: '93.6', genres: ['folk'] },
  { id: 'score', key: 'screen scores', brand: 'Score', dial: '97.5', genres: ['soundtrack'] },
  { id: 'caliente', key: 'latin heat', brand: 'Caliente', dial: '99.1', genres: ['latin'] },
  { id: 'hallyu', key: 'k-pop zone', brand: 'Hallyu', dial: '101.8', genres: ['k-pop'] },
  // Genres the guide carries as music-video channels only. `videoOnly` is what says so: the brand has no
  // station, because the owner's own folder of that genre already makes one under its own tag, and a dial
  // position nobody chose would be a name invented for a channel that never airs. A radio track tagged
  // with one of these keeps its own station name (`radioFamily`) rather than borrowing a video brand.
  { id: 'sublevel', key: 'drum and bass', brand: 'Sublevel', videoOnly: true, genres: ['drum and bass', 'drum & bass', 'dnb', 'jungle', 'dubstep'] },
  { id: 'sunbird', key: 'afrobeats', brand: 'Sunbird', videoOnly: true, genres: ['afrobeats', 'afropop', 'amapiano'] },
  { id: 'brisa', key: 'latin urban', brand: 'Brisa', videoOnly: true, genres: ['reggaeton', 'latin trap', 'cumbia', 'bachata'] },
  { id: 'shinkansen', key: 'j-pop', brand: 'Shinkansen', videoOnly: true, genres: ['j-pop', 'city pop', 'j-rock'] },
  { id: 'haze', key: 'shoegaze', brand: 'Haze', videoOnly: true, genres: ['shoegaze', 'dream pop', 'ambient', 'chillwave'] },
  { id: 'angst', key: 'pop punk', brand: 'Angst', videoOnly: true, genres: ['pop punk', 'pop-punk', 'emo', 'post-hardcore'] },
  { id: 'chrome', key: 'synthwave', brand: 'Chrome', videoOnly: true, genres: ['synthwave', 'retrowave', 'darksynth', 'synthpop'] },
  { id: 'cartridge', key: 'game music', brand: 'Cartridge', videoOnly: true, genres: ['game music', 'video game music', 'chiptune'] },
  { id: 'chorus', key: 'gospel', brand: 'Chorus', videoOnly: true, genres: ['gospel', 'worship'] },
  { id: 'porchlight', key: 'americana', brand: 'Porchlight', videoOnly: true, genres: ['americana', 'bluegrass', 'folk punk'] },
  { id: 'monsoon', key: 'bollywood', brand: 'Monsoon', videoOnly: true, genres: ['bollywood', 'desi', 'indian film'] },
];

/**
 * The family a genre tag belongs to: an exact key first, then the longest key the tag contains.
 *
 * `MUSIC_FAMILIES.find(...)` alone let whichever row sat earlier in the table answer for a longer tag it
 * merely contained, so `pop` (Gloss) took `k-pop` (Hallyu) and `city pop`, and the specific brand was
 * unreachable however it was spelled. Longest-key-first makes the table's order stop deciding names.
 */
function musicFamily(genre) {
  const g = String(genre || '').toLowerCase().trim();
  if (!g) return null;
  let best = null, bestLen = -1;
  for (const f of MUSIC_FAMILIES) {
    for (const k of f.genres) {
      if (g === k) return f;
      if (g.includes(k) && k.length > bestLen) { best = f; bestLen = k.length; }
    }
  }
  return best;
}

// The words a pop-up opens with, per family (POP/P13). Still strings in code (D8), and a genre the
// roster does not place - or a channel with no network - gets the neutral lead rather than invented
// copy, which is the difference between a house style and a claim nobody wrote.
const NEUTRAL_LEAD = 'Did you know? ';
const FAMILY_LEADS = {
  blocks: 'From the record: ',
  anvil: 'Liner note: ', pin: 'Liner note: ', watt: 'Liner note: ', bedsit: 'Liner note: ',
  strobe: 'Studio note: ', sublevel: 'Studio note: ', chrome: 'Studio note: ', haze: 'Studio note: ',
  velour: 'From the sleeve: ', cadence: 'From the sleeve: ', chorus: 'From the sleeve: ', smokestack: 'From the sleeve: ',
};

/**
 * The lead-in a pop-up gets on this channel: the genre first, then the network, so a channel that the
 * roster only knows by its brand still reads in house style.
 */
export function popupLead({ label = '', network = '' } = {}) {
  const family = musicFamily(label)
    || MUSIC_FAMILIES.find((f) => f.id === network || f.brand.toLowerCase() === String(network || '').toLowerCase())
    || null;
  return FAMILY_LEADS[family?.id] || NEUTRAL_LEAD;
}

function musicGenreName(kind, genre) {
  const hit = musicFamily(genre);
  if (!hit) return null;
  // a video-only family has no station: the genre is watchable and that is all it claims to be
  if (kind !== 'music' && hit.videoOnly) return null;
  return { network: hit.id, name: kind === 'music' ? hit.brand : `${hit.brand} ${hit.dial}` };
}

// An era is its own identity, the way a classics channel is not "the old-film network of a brand".
// A null is a medium that has no channel for that era - a 1960s music video - so the item keeps the
// genre station it is already on instead of being filed under a name nobody chose.
const ERAS = [
  { from: 0, id: 'nitrate', movie: 'Nitrate', music: 'Shellac', radio: 'Wireless' },
  { from: 1960, id: 'pop-art', movie: 'Pop Art', music: null, radio: null },
  { from: 1970, id: 'grain', movie: 'Grain', music: 'Glitter', radio: 'AM Gold' },
  { from: 1980, id: 'neon', movie: 'Neon', music: 'VHS', radio: 'Cassingle' },
  { from: 1990, id: 'rental', movie: 'Rental', music: 'Dial-Up', radio: 'Minidisc' },
  { from: 2000, id: 'millennium', movie: 'Millennium', music: 'Ringtone', radio: 'MP3' },
  { from: 2010, id: 'widescreen', movie: 'Widescreen', music: 'Feed', radio: 'Streamline' },
  { from: 2020, id: 'now', movie: 'Now', music: 'Loop', radio: 'Airwave' },
];
/** The era a release belongs to, or null when its medium has no channel for that era. */
function decadeName(d, kind = 'movie') {
  let row = ERAS[0];
  for (const e of ERAS) if (d >= e.from) row = e;
  const name = kind === 'music' || kind === 'radio' ? row[kind] : row.movie;
  return name ? { network: row.id, name } : null;
}

// Where an item lands when nothing on the roster reached its threshold: one brand per medium, so an
// unplaceable film is still watchable and never ends up carrying a product name.
const CATCH_ALL = {
  tv: { network: 'the-spare', name: 'The Spare' },
  movie: { network: 'backlot', name: 'Backlot' },
  music: { network: 'the-b-side', name: 'The B-Side' },
  radio: { network: 'frequency', name: 'Frequency' },
};

/** The art stem a brand name becomes: `The B-Side` -> `the-b-side`, `AM Gold` -> `am-gold`. */
const brandSlug = (s) => String(s).toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

/**
 * The mark each brand wears in the corner of its programs, keyed `network\0kind`. A network and a
 * station key on their id with a `*` kind, because one brand is one mark however many channels it
 * runs (`Nightshade` and `Nightshade Grindhouse` share it). An era keys on the kind as well, because
 * one era id names up to three channels with three different brands (`neon` is a film, a music and a
 * radio channel), and the four catch-alls are already one per medium. The values are the stems of
 * `public/networks/<stem>.png`; `src/networkart.js` turns a channel row into the file.
 */
const BRAND_ART = new Map();
for (const n of NETWORKS) BRAND_ART.set(`${n.id}\u0000*`, n.id);
for (const f of MUSIC_FAMILIES) BRAND_ART.set(`${f.id}\u0000*`, f.id);
for (const e of ERAS) {
  for (const kind of ['movie', 'music', 'radio']) {
    if (e[kind]) BRAND_ART.set(`${e.id}\u0000${kind}`, brandSlug(e[kind]));
  }
}
for (const c of Object.values(CATCH_ALL)) BRAND_ART.set(`${c.network}\u0000*`, brandSlug(c.name));

/**
 * The art stem for a channel, or `null` when its brand has no mark - a studio, a group, a live
 * stream, a talk station and the packs all answer null, and keep the name in the corner.
 */
export function brandArt({ network, kind } = {}) {
  const id = String(network ?? '').trim();
  if (!id) return null;
  return BRAND_ART.get(`${id}\u0000${kind}`) ?? BRAND_ART.get(`${id}\u0000*`) ?? null;
}

/** Every stem the roster names, so a test can prove each one has a file to draw. */
export function brandArtStems() {
  return [...new Set(BRAND_ART.values())].sort();
}


const STUDIO_ALIASES = [
  [/^bbc[\s-]*(1|one)$/i, 'BBC One'], [/^bbc[\s-]*(2|two)$/i, 'BBC Two'], [/^bbc[\s-]*(3|three)$/i, 'BBC Three'],
  [/^bbc[\s-]*(4|four)$/i, 'BBC Four'], [/^itv[\s-]*1?$/i, 'ITV1'], [/^itv[\s-]*2$/i, 'ITV2'],
  [/^channel[\s-]*(4|four)$/i, 'Channel 4'], [/^channel[\s-]*(5|five)$/i, 'Channel 5'], [/^e4$/i, 'E4'],
];
function normStudio(raw) {
  const s = raw.trim().replace(/\s+/g, ' ');
  for (const [re, name] of STUDIO_ALIASES) if (re.test(s)) return { norm: name.toLowerCase(), name };
  const norm = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return { norm: norm || s.toLowerCase(), name: s };
}
const normGenre = (g) => g.toLowerCase().trim();
/** Sub-genres fold into their station, so Indie Rock, Hard Rock and Rock are one station; anything unrecognised keeps its own name. */
function radioFamily(g) {
  const l = g.toLowerCase();
  const hit = musicFamily(l);
  // a video-only genre has no station to fold into: the owner's own tag names it, as it always did
  return hit && !hit.videoOnly ? hit.key : normGenre(g);
}
const TAGS = /\s*[\(\[-]\s*(\d{4}\s+)?(digital\s+)?(re-?master(ed)?|mono|stereo|deluxe|bonus track|single version|album version|radio edit)[^)\]]*[\)\]]?\s*$/i;
/** artist + title with the "(2011 Remaster)" style tags removed, so one song on many releases gets one key. A live version or a remix stays distinct. */
export function songKey(artist, title) {
  const t = String(title || '').replace(TAGS, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const a = String(artist || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return t ? `${a}|${t}` : '';
}

// ---- inference ----------------------------------------------------------

/**
 * Decide which channels every item belongs to (an item can be on several) and store that in channel_items.
 *  TV:     one channel per studio tag; shows with no qualifying studio fall back to genre channels
 *          (or every show gets genre channels if tvGenreChannelsForAll is on).
 *  Movies: genre channels, plus (optionally) studio channels and decade channels.
 *  Anything left over lands in a catch-all channel.
 */
/**
 * What a spoken-word item belongs to. Podcasts and radio series: the show's folder (the first folder under the library), because the album tag is
 * often a season ("Show - Season 2") and would split one show over many channels. Audiobooks: the book (album tag), else its folder.
 */
export function talkTitle({ path: p, lib_path: base, lib_type: type, album }) {
  const slash = (x) => String(x).replace(/\\/g, '/');
  const root = base ? slash(base).replace(/\/$/, '') + '/' : '';
  const rel = root && p && slash(p).startsWith(root) ? slash(p).slice(root.length) : ''; // a path not under the library (should not happen) has no show folder
  const parts = rel.split('/').filter(Boolean);
  const folder = parts.length > 1 ? parts[0] : '';
  if (type === 'talk_podcasts') return folder || album || '';
  return album || folder || '';
}

/** Spoken-word libraries: one channel per show / book (true), or one station for the whole library (false). Podcasts default to per show. */
export function talkPerTitle(db, libId, libType) {
  const v = db.prepare('SELECT value FROM settings WHERE key=?').get(`talk_per_title_${libId}`)?.value;
  return v === '1' ? true : v === '0' ? false : libType === 'talk_podcasts';
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * A path as a pick compares it: separators unified, no trailing one. Stored paths are whatever the scan
 * read - `C:\Media\Bond` on the workstation, `/media/bond` in the container, `ms://1/show/123` for a
 * media server - so a comparison that assumed one separator would select nothing on the other platform.
 */
const normPath = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
/** Is `file` the folder `dir`, or somewhere under it? The one rule a folder pick matches by. */
const inDir = (file, dir) => {
  const f = normPath(file); const d = normPath(dir);
  return !!d && (f === d || f.startsWith(`${d}/`));
};
/** The folder that holds a file, in either separator, without depending on the platform this runs on. */
const dirOf = (p) => {
  const s = String(p || ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i > 0 ? s.slice(0, i) : s;
};

/**
 * The chip labels the guide filters on: the Signature shelf (the channels that come with Videodyne), a
 * channel the owner made, and the local channels of a place they installed - a country, a broadcast area
 * or a city (`src/places.js`). `channels.grp` carries them, which is why no client needed a new field: both
 * guides already build one chip per distinct `grp` and drop a chip with nothing in it (`public/app.js:76-77`,
 * `android/app/src/main/java/com/videodyne/AppVm.kt:75-76`). All three are reserved names -
 * `createCustomChannel` refuses them as a channel, because two channels one name would merge on the next scan.
 */
export const SIGNATURE_CHIP = 'Signature';
export const CUSTOM_CHIP = 'Custom';
export const ANTENNA_CHIP = 'Antenna';
/**
 * Labels a chip used to carry. `Signature` was `Included` (and the section offered it as "Starter
 * channels") until 2026-12-03; a channel an injected stamp no longer reaches - one emptied of its
 * programmes - would keep the old label for ever, and the guide would show an `Included` chip beside the
 * `Signature` one, holding the single channel. `stampChannelSets` clears them, once and idempotently.
 */
const RETIRED_CHIPS = ['Included'];

/** A channel fed by starter packs only: every library behind it is a pack. */
function stampSignature(db) {
  return Number(db.prepare(`UPDATE channels SET grp=?
    WHERE EXISTS (SELECT 1 FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN libraries l ON l.id=i.library_id
      WHERE ci.channel_id=channels.id AND l.type='starter')
    AND NOT EXISTS (SELECT 1 FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN libraries l ON l.id=i.library_id
      WHERE ci.channel_id=channels.id AND l.type<>'starter')`).run(SIGNATURE_CHIP).changes) || 0;
}

/**
 * A channel built by a group the owner named that holds only that one channel - which is what a custom
 * channel is. A pack's channel matches this too (a pack is a one-channel group), so the caller stamps this
 * first and `Signature` second: a pure pack ends up Signature, a pack the owner also puts a folder in ends
 * up Custom, and an emptied channel matches neither and keeps no chip at all.
 */
function stampCustom(db) {
  return Number(db.prepare(`UPDATE channels SET grp=?
    WHERE key LIKE 'group:%'
    AND EXISTS (SELECT 1 FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN libraries l ON l.id=i.library_id
      WHERE ci.channel_id=channels.id AND l.group_mode='single' AND TRIM(COALESCE(l.channel_group,''))<>'')
    AND NOT EXISTS (SELECT 1 FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN libraries l ON l.id=i.library_id
      WHERE ci.channel_id=channels.id AND l.group_mode<>'single')`).run(CUSTOM_CHIP).changes) || 0;
}

/**
 * A channel the owner composed out of what a library holds (`custom_channels`) carries the `Custom` set
 * label like any other channel they made. `stampCustom` cannot reach it: that one reads the group on the
 * libraries behind the channel, and a channel made of twenty-five folders inside one library has no such
 * group. This runs between the two existing stamps for the same reason they are ordered - a pack's channel
 * stays `Signature`, and an owner's channel gets the one chip the set is filtered by.
 */
function stampPicked(db) {
  return Number(db.prepare('UPDATE channels SET grp=? WHERE key IN (SELECT key FROM custom_channels)').run(CUSTOM_CHIP).changes) || 0;
}

/**
 * Write the two set chips, and take back a per-pack chip a guide planned before them still carries and a
 * label no stamp writes any more (`RETIRED_CHIPS`). `inferChannels` runs the two stamps on every scan; the
 * boot calls this for an install that never re-plans, which is the job `clearPackChips` did when a pack's
 * own chip was the thing to remove.
 */
export function stampChannelSets(db) {
  return tx(db, () => {
    const cleared = Number(db.prepare(`UPDATE channels SET grp=NULL WHERE grp IS NOT NULL
      AND EXISTS (SELECT 1 FROM libraries WHERE type='starter' AND TRIM(COALESCE(channel_group,''))=TRIM(channels.grp))`).run().changes) || 0;
    // before the stamps, not after: a channel that still carries a retired label is one the stamps below
    // cannot reach, and the label has to go whether or not anything else writes this row again
    const retired = Number(db.prepare(`UPDATE channels SET grp=NULL WHERE grp IN (${RETIRED_CHIPS.map(() => '?').join(',')})`)
      .run(...RETIRED_CHIPS).changes) || 0;
    const custom = stampCustom(db); // a pack is a one-channel group too, so Signature runs second and takes the pure packs back
    const picked = stampPicked(db); // a channel made of picks has no group on a library for stampCustom to find
    const signature = stampSignature(db);
    if (cleared) console.log(`[channels] ${cleared} pack channel(s) gave up the chip of their own`);
    if (retired) console.log(`[channels] ${retired} channel(s) gave up a retired chip label (${RETIRED_CHIPS.join(', ')})`);
    return { cleared, retired, custom, picked, signature };
  });
}

export function inferChannels(db) {
  const st = getSettings(db);
  const minSec = st.minChannelMinutes * 60;
  // fitSetting validates one key at a time, so a pair set the wrong way round reaches here intact: read it low-to-high, or the window is empty
  const trackMin = Math.min(st.minTrackSeconds, st.maxTrackSeconds);
  const trackMax = Math.max(st.minTrackSeconds, st.maxTrackSeconds);

  const rows = db.prepare(`
    SELECT i.id, i.kind, i.title AS i_title, i.show_id, i.year, i.runtime, i.studios, i.genres, i.artist, i.album, i.path, i.library_id, l.name AS lib_name, l.type AS lib_type, l.path AS lib_path, l.channel_group AS grp, l.group_mode AS gmode, l.enabled AS lib_enabled,
      s.studios AS s_studios, s.genres AS s_genres, s.path AS s_path, s.title AS s_title, s.year AS s_year
    FROM items i LEFT JOIN shows s ON s.id = i.show_id LEFT JOIN libraries l ON l.id = i.library_id WHERE i.runtime > 0 AND (i.kind <> 'track' OR i.runtime BETWEEN ? AND ?) ORDER BY i.year IS NULL, i.year, i.id`).all(trackMin, trackMax); // radio: no clips of a few seconds, no hour-long mixes (both adjustable); the oldest release of a song comes first

  // What the owner picked out of a library, keyed by the library each pick belongs to: a channel made of
  // twenty-five folders inside one big library has no `channel_group` to be read from, so it is read here.
  const picks = loadPicks(db);

  // A media-server library's path names its source (`ms://<id>/<view>`), which is how a channel knows the
  // server it was built from without a second join per unit. A Plex source's channels are also the ones
  // that leave the local bands for the 1000s (`PLEX_BANKS`).
  const srcs = new Map(db.prepare('SELECT id, name, kind FROM sources').all().map((s) => [s.id, s]));
  const sourceOf = (libPath) => { const m = /^ms:\/\/(\d+)\//.exec(String(libPath || '')); return m ? srcs.get(Number(m[1])) || null : null; };
  /** The key suffix a Plex unit's channel carries, so it never merges with the folder channel of the same name. */
  const sfx = (u) => (u.srcRow?.kind === 'plex' ? `@plex${u.srcRow.id}` : '');

  // A "unit" is a whole show (all its episodes stay together) or a single movie.
  const units = new Map();
  const idGrp = new Map(); // item id -> its library's channel group
  const offIds = new Set(); // items from a library the owner switched off: a channel made only of them starts off
  const songs = new Set(); // the same song on several releases (album, single, greatest hits, remaster) is played once
  for (const r of rows) {
    if (r.lib_enabled === 0) offIds.add(r.id);
    if (r.kind === 'track') {
      const k = songKey(r.artist, r.i_title);
      if (k) { if (songs.has(k)) continue; songs.add(k); }
    }
    const solo = r.kind === 'movie' || r.kind === 'musicvideo' || r.kind === 'track' || r.kind === 'talk' || r.kind === 'clip';
    const key = solo ? `m${r.id}` : `s${r.show_id}`;
    const ukind = r.kind === 'movie' ? 'movie' : r.kind === 'musicvideo' ? 'music' : r.kind === 'track' ? 'radio' : r.kind === 'talk' ? 'talk' : r.kind === 'clip' ? 'clip' : 'tv';
    let u = units.get(key);
    if (!u) {
      u = { kind: ukind, ids: [], paths: [], showPath: null, seconds: 0, year: r.year, studios: new Map(), genres: new Map(), lib: r.library_id, libName: r.lib_name, libType: r.lib_type, libPath: r.lib_path, album: r.album, title: talkTitle(r), srcRow: sourceOf(r.lib_path),
        // what a franchise matches on: a film's own title, or the show's, never an episode's title
        matchTitle: ukind === 'movie' ? (r.i_title || '') : (r.s_title || ''),
        matchYear: ukind === 'movie' ? r.year : (r.s_year ?? r.year),
        grp: String(r.grp || '').trim(), mode: ukind === 'clip' ? 'single' : (r.gmode || 'inferred') }; // clips and interviews are only ever a channel of their own
      units.set(key, u);
    }
    u.ids.push(r.id); u.paths.push(r.path); u.seconds += r.runtime;
    if (r.s_path && u.showPath !== r.s_path) { u.showPath = r.s_path; u.paths.push(r.s_path); } // a show is picked by its folder
    // Only a category is a chip: a group that also keeps its genre channels (`both`) is one, and a group of
    // one channel is not - a starter pack, a custom channel and a replay channel each name a single channel,
    // and a chip holding one channel is a tab beside the TV or Movies chip that already lists it. Those
    // channels carry a set label instead (`stampChannelSets`: `Signature` and `Custom`), so a viewer can still
    // filter to "the ones that came with it" or "the ones I made".
    if (r.grp && r.lib_type !== 'starter' && r.lib_type !== 'youtube_games' && String(r.grp).trim() && r.gmode === 'both') idGrp.set(r.id, String(r.grp).trim());
    const studios = [...JSON.parse(r.s_studios || '[]'), ...JSON.parse(r.studios || '[]')];
    const genres = [...JSON.parse(r.s_genres || '[]'), ...JSON.parse(r.genres || '[]')];
    for (const s of new Set(studios)) { const n = normStudio(s); if (!u.studios.has(n.norm)) u.studios.set(n.norm, n); }
    for (const g of new Set(genres)) { const n = u.kind === 'radio' ? radioFamily(g) : normGenre(g); if (n) u.genres.set(n, g); } // radio: Indie Rock, Hard Rock and Rock are one Rock station
  }

  // popularity of each tag (total seconds, and film counts for movie studios)
  const secs = { tv: { studio: new Map(), genre: new Map() }, movie: { genre: new Map(), studio: new Map(), decade: new Map() },
    music: { genre: new Map(), decade: new Map() }, radio: { genre: new Map(), decade: new Map() } };
  const films = new Map();
  const bump = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
  for (const u of units.values()) {
    if (u.kind === 'talk' || u.kind === 'clip' || u.mode === 'single') continue; // those get a channel of their own, not genre / decade / studio channels
    if (u.kind === 'tv') for (const k of u.studios.keys()) bump(secs.tv.studio, k, u.seconds);
    for (const k of u.genres.keys()) bump(secs[u.kind].genre, k, u.seconds);
    if (u.kind === 'music' || u.kind === 'radio') { if (u.year) bump(secs[u.kind].decade, Math.floor(u.year / 10) * 10, u.seconds); }
    if (u.kind === 'movie') {
      for (const k of u.studios.keys()) bump(films, k, 1);
      if (u.year) bump(secs.movie.decade, Math.floor(u.year / 10) * 10, u.seconds);
    }
  }

  // Franchise membership is counted before a channel exists, so the threshold decides whether the
  // brand appears at all: films are counted, television is weighed by runtime like every genre.
  const franchiseHits = { tv: new Map(), movie: new Map() };
  for (const u of units.values()) {
    if (u.kind !== 'tv' && u.kind !== 'movie') continue;
    const shape = { kind: u.kind, title: u.matchTitle, year: u.matchYear, studios: [...u.studios.values()].map((s) => s.norm) };
    for (const f of FRANCHISES) if (matchFranchise(f, shape)) bump(franchiseHits[u.kind], f.id, u.kind === 'movie' ? 1 : u.seconds);
  }

  const assign = new Map(); // channel key -> { kind, name, network, ids:Set, src, mixed, plex }
  /** `src` is the media server a unit came from: recorded on the channel when every unit shares it, dropped to
   * null when a channel mixes servers, and `plex` says the channel came from Plex and takes a bank number. */
  const put = (key, kind, name, ids, network = null, src = null) => {
    const c = assign.get(key) || { kind, name, network, ids: new Set(), src: null, mixed: false, plex: false };
    if (c.kind !== kind && key.startsWith('group:') && !['music', 'clips'].includes(c.kind) && !['music', 'clips'].includes(kind)) c.kind = 'tv'; // films and shows in one group: scheduled as TV
    for (const id of ids) c.ids.add(id);
    if (src?.id != null) { if (c.src == null) c.src = src.id; else if (c.src !== src.id) c.mixed = true; }
    if (src?.kind === 'plex') c.plex = true;
    assign.set(key, c);
  };

  /** Put a unit on every franchise channel it belongs to, once the brand has enough to be a channel. */
  const franchisePlaced = (u) => {
    const kind = u.kind === 'movie' ? 'movie' : 'tv';
    const shape = { kind, title: u.matchTitle, year: u.matchYear, studios: [...u.studios.values()].map((s) => s.norm) };
    let hit = false;
    for (const f of FRANCHISES) {
      const ch = f.channels.find((c) => c.kind === kind);
      if (!ch) continue;
      const enough = kind === 'movie'
        ? (franchiseHits.movie.get(f.id) || 0) >= FRANCHISE_MIN_FILMS
        : (franchiseHits.tv.get(f.id) || 0) >= minSec;
      if (enough && matchFranchise(f, shape)) { put(`franchise:${f.id}:${kind}${sfx(u)}`, kind, ch.name, u.ids, f.id, u.srcRow); hit = true; }
    }
    return hit;
  };

  for (const u of units.values()) {
    // A pick is a second, additive home: the unit still reaches its genre, decade or studio channel below,
    // and the owner's channel is one more place it airs (2026-12-12). That is the difference from a
    // whole-library group, which takes its items out of the genre bands - a folder inside a library has to
    // be able to sit in two places, and the owner's ruling says it does.
    for (const p of picks.get(u.lib) || []) {
      if (u.paths.some((x) => (p.pick === 'item' ? normPath(x) === normPath(p.path) : inDir(x, p.path)))) put(p.key, p.channelKind, p.name, u.ids);
    }
    let placed = false;
    // a channel group: libraries that share a group name become one channel ("Stand Up" = Stand Up Films + Stand Up Shows, Managed + Unmanaged)
    const gname = u.kind === 'talk' ? '' : (u.grp || (u.mode === 'single' ? String(u.libName || '').trim() : ''));
    if (gname && (u.mode === 'single' || u.mode === 'both')) put(`group:${slug(gname)}`, u.kind === 'movie' ? 'movie' : u.kind === 'tv' ? 'tv' : u.kind === 'clip' ? 'clips' : 'music', gname, u.ids, null, u.srcRow);
    if (u.mode === 'single' && u.kind !== 'talk') continue;
    if (u.kind === 'talk') {
      // one channel per show / book when the library is set that way (the default for podcasts), always playing in order and looping;
      // otherwise one station per spoken-word library, named after the library
      const title = String(u.title || '').trim();
      if (title && talkPerTitle(db, u.lib, u.libType)) { put(`radio:talk:${u.lib}:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}`, 'radio', title, u.ids, null, u.srcRow); continue; }
      put(`radio:talk:${u.lib}`, 'radio', (u.libName || '').trim() || TALK[u.libType]?.channel || 'Talk Radio', u.ids, null, u.srcRow);
      continue;
    }
    if (u.kind === 'tv') {
      for (const [k, n] of u.studios) {
        if ((secs.tv.studio.get(k) || 0) >= minSec) { put(`tv:studio:${k}${sfx(u)}`, 'tv', n.name, u.ids, null, u.srcRow); placed = true; }
      }
      if (st.tvGenreChannelsForAll || !placed) {
        for (const [k, name] of u.genres) {
          const ch = genreChannelName('tv', name);
          if (ch && (secs.tv.genre.get(k) || 0) >= minSec) { put(`tv:genre:${k}${sfx(u)}`, 'tv', ch.name, u.ids, ch.network, u.srcRow); placed = true; }
        }
      }
      if (franchisePlaced(u)) placed = true;
      if (!placed) put(`tv:misc${sfx(u)}`, 'tv', CATCH_ALL.tv.name, u.ids, CATCH_ALL.tv.network, u.srcRow);
    } else if (u.kind === 'music' || u.kind === 'radio') {
      for (const [k, name] of u.genres) {
        const ch = musicGenreName(u.kind, name);
        if (ch && (secs[u.kind].genre.get(k) || 0) >= minSec) { put(`${u.kind}:genre:${k}${sfx(u)}`, u.kind, ch.name, u.ids, ch.network, u.srcRow); placed = true; }
      }
      if (u.year) {
        const d = Math.floor(u.year / 10) * 10;
        const key = d < 1960 ? `${u.kind}:decade:oldies` : `${u.kind}:decade:${d}`;
        const era = decadeName(d, u.kind);
        if (era && ((secs[u.kind].decade.get(d) || 0) >= minSec || d < 1960)) { put(key + sfx(u), u.kind, era.name, u.ids, era.network, u.srcRow); placed = true; }
      }
      if (!placed) put(`${u.kind}:misc${sfx(u)}`, u.kind, CATCH_ALL[u.kind].name, u.ids, CATCH_ALL[u.kind].network, u.srcRow);
    } else {
      for (const [k, name] of u.genres) {
        const ch = genreChannelName('movie', name);
        if (ch && (secs.movie.genre.get(k) || 0) >= minSec) { put(`movie:genre:${k}${sfx(u)}`, 'movie', ch.name, u.ids, ch.network, u.srcRow); placed = true; }
      }
      if (st.movieStudioChannels) {
        for (const [k, n] of u.studios) {
          if ((films.get(k) || 0) >= st.movieStudioMinFilms) { put(`movie:studio:${k}${sfx(u)}`, 'movie', n.name, u.ids, null, u.srcRow); placed = true; }
        }
      }
      if (st.movieDecadeChannels && u.year) {
        const d = Math.floor(u.year / 10) * 10;
        const key = d < 1960 ? 'movie:decade:classic' : `movie:decade:${d}`;
        const era = decadeName(d, 'movie');
        if (era && ((secs.movie.decade.get(d) || 0) >= minSec || d < 1960)) { put(key + sfx(u), 'movie', era.name, u.ids, era.network, u.srcRow); placed = true; }
      }
      if (franchisePlaced(u)) placed = true;
      if (!placed) put(`movie:misc${sfx(u)}`, 'movie', CATCH_ALL.movie.name, u.ids, CATCH_ALL.movie.network, u.srcRow);
    }
  }

  // Duplicate copies and a title's second home are the owner's call (PLEX2/P5). Both settings are applied to the
  // assignment and not to the scan: the copy that loses keeps its item row, so the next scan sees it again and a
  // setting changed back needs no rescan to take effect.
  const secById = new Map(rows.map((r) => [r.id, r.runtime]));
  const dropUnit = (u) => { for (const c of assign.values()) for (const id of u.ids) c.ids.delete(id); };
  if (st.duplicateItems !== 'keep') {
    const copies = new Map(); // kind + title + year -> every unit that is a copy of the others
    for (const u of units.values()) {
      if (u.kind === 'talk' || u.kind === 'clip' || !u.matchTitle) continue; // a podcast file and a clip repeat by design
      const k = `${u.kind}\u0000${u.matchTitle.toLowerCase().trim()}\u0000${u.matchYear ?? ''}`;
      if (!copies.has(k)) copies.set(k, []);
      copies.get(k).push(u);
    }
    for (const group of copies.values()) {
      if (group.length < 2) continue;
      const local = (u) => !String(u.libPath || '').startsWith('ms://');
      group.sort((a, b) => {
        if (st.duplicateItems === 'preferLocal' && local(a) !== local(b)) return local(a) ? -1 : 1;
        return Math.min(...a.ids) - Math.min(...b.ids); // oneCopy: the copy that was scanned first, stable across plans
      });
      for (const loser of group.slice(1)) dropUnit(loser);
    }
  }
  if (st.channelOverlap === 'single') {
    // One home per title: the channel whose tag is rarest, read as the lowest total seconds, tie-broken by key so
    // three rescans make the same choice. A channel left with nothing keeps its row at item_count 0 and the guide
    // stops listing it, which is the same answer an empty channel gets today.
    const held = new Map(); // item id -> the channel keys that hold it
    for (const [key, c] of assign) for (const id of c.ids) { if (!held.has(id)) held.set(id, []); held.get(id).push(key); }
    const total = new Map([...assign].map(([key, c]) => [key, [...c.ids].reduce((n, id) => n + (secById.get(id) || 0), 0)]));
    for (const [id, keys] of held) {
      if (keys.length < 2) continue;
      const keep = [...keys].sort((a, b) => (total.get(a) - total.get(b)) || a.localeCompare(b))[0];
      for (const k of keys) if (k !== keep) assign.get(k).ids.delete(id);
    }
  }

  // Different genres can share one themed name (every kind of "jazz" is "Jazz FM"). Keep each channel and its number, but tell them apart:
  // the plainest genre (shortest name, then by key so it is stable) keeps the plain name, the others say which genre they are.
  const genreOf = (key) => /:genre:([^@]+)/.exec(key)?.[1] || '';
  const sameName = new Map();
  for (const [key, c] of assign.entries()) {
    // one name per block: the folder's Horror and the server's Horror are told apart by number and source,
    // so they keep the plain name instead of gaining a "(Horror)" parenthetical that says nothing
    const k = `${c.plex ? `p${c.src}` : 'local'}|${c.kind}|${c.name.toLowerCase()}`;
    if (!sameName.has(k)) sameName.set(k, []);
    sameName.get(k).push([key, c]);
  }
  for (const group of sameName.values()) {
    if (group.length < 2) continue;
    group.sort(([ka], [kb]) => genreOf(ka).length - genreOf(kb).length || ka.localeCompare(kb));
    group.slice(1).forEach(([key, c]) => { const g = genreOf(key); if (g) c.name += ` (${title(g)})`; });
  }

  // a movie studio that shares its name with a TV channel gets a suffix so they stay distinguishable
  const tvNames = new Set([...assign.values()].filter((c) => c.kind === 'tv').map((c) => `${c.plex ? `p${c.src}` : 'local'}|${c.name.toLowerCase()}`));
  for (const c of assign.values()) if (c.kind === 'movie' && tvNames.has(`${c.plex ? `p${c.src}` : 'local'}|${c.name.toLowerCase()}`)) c.name += ' Movies';

  tx(db, () => {
    const existing = new Map(db.prepare('SELECT * FROM channels').all().map((c) => [c.key, c]));
    const taken = new Set([...existing.values()].map((c) => c.number).filter((n) => n != null));
    const ins = db.prepare('INSERT INTO channels(key,kind,auto_name,number,enabled,item_count,network,source_id) VALUES(?,?,?,?,?,0,?,?)');
    const upd = db.prepare('UPDATE channels SET auto_name=?, item_count=?, kind=?, grp=?, network=?, source_id=? WHERE id=?'); // kind too: a group of films and shows is TV, whatever its first library was
    db.exec('DELETE FROM channel_items WHERE channel_id NOT IN (SELECT id FROM channels WHERE manual=1)');
    const link = db.prepare('INSERT OR IGNORE INTO channel_items(channel_id,item_id) VALUES(?,?)');

    const order = [...assign.entries()].sort(([ka, a], [kb, b]) =>
      (a.kind === b.kind ? 0 : a.kind === 'tv' ? -1 : 1) || ka.localeCompare(kb));
    for (const [key, c] of order) {
      let ch = existing.get(key);
      if (!ch) {
        const num = allocate(c.name, c.kind, taken, c.plex ? 'plex' : null);
        taken.add(num);
        // a channel every one of whose programmes comes from a switched-off library starts switched off, so a
        // re-plan cannot undo what the owner switched off (`libraries.enabled`)
        const off = c.ids.size > 0 && [...c.ids].every((id) => offIds.has(id));
        ch = { id: Number(ins.run(key, c.kind, c.name, num, off ? 0 : 1, c.network, c.mixed ? null : c.src).lastInsertRowid) };
      }
      const gc = new Map(); for (const id of c.ids) { const g = idGrp.get(id); if (g) gc.set(g, (gc.get(g) || 0) + 1); }
      const top = [...gc.entries()].sort((a, b) => b[1] - a[1])[0]; // the group most of its programmes belong to
      upd.run(c.name, c.ids.size, c.kind, top && top[1] * 2 >= c.ids.size ? top[0] : null, c.network, c.mixed ? null : c.src, ch.id);
      for (const id of c.ids) link.run(ch.id, id);
    }
    for (const [key, ch] of existing) if (!assign.has(key) && !key.startsWith('live:') && !ch.manual) upd.run(ch.auto_name, 0, ch.kind, null, ch.network, null, ch.id); // emptied channels (live ones: syncLiveChannels; a Plex collection: syncPlexChannels)
    // the two sets the guide filters on: Custom first, because a pack is a one-channel group as well, and
    // Signature second so a pure pack keeps its own label rather than the custom one
    stampCustom(db);
    stampPicked(db);
    stampSignature(db);
  });
}

/**
 * A Plex collection or playlist is a channel the source defines, not one the planner infers, so it carries
 * `channels.manual=1` and `inferChannels` leaves it alone (PLEX2/P6). Members are item ids the scan already
 * stored, so no path is re-resolved here; a collection whose members are all gone keeps its row and number at
 * `item_count` 0, because the collection still exists in Plex and the owner's number is not ours to recycle.
 * A channel this creates takes a number from the same media-server bank a Plex channel does.
 */
export function syncPlexChannels(db, sourceId, defs) {
  return tx(db, () => {
    const taken = new Set(db.prepare('SELECT number FROM channels WHERE number IS NOT NULL').all().map((c) => c.number));
    const sel = db.prepare('SELECT id FROM channels WHERE key=?');
    const ins = db.prepare('INSERT INTO channels(key,kind,auto_name,number,enabled,item_count,source_id,manual) VALUES(?,?,?,?,1,?,?,1)');
    const upd = db.prepare('UPDATE channels SET auto_name=?, kind=?, item_count=?, source_id=?, manual=1 WHERE id=?');
    const unlink = db.prepare('DELETE FROM channel_items WHERE channel_id=?');
    const link = db.prepare('INSERT OR IGNORE INTO channel_items(channel_id,item_id) VALUES(?,?)');
    let made = 0;
    for (const d of defs) {
      const ids = [...new Set(d.ids)];
      let row = sel.get(d.key);
      if (!row) {
        const num = allocate(d.name, d.kind, taken, 'plex');
        taken.add(num);
        row = { id: Number(ins.run(d.key, d.kind, d.name, num, ids.length, sourceId).lastInsertRowid) };
        made += 1;
      }
      upd.run(d.name, d.kind, ids.length, sourceId, row.id);
      unlink.run(row.id);
      for (const id of ids) link.run(row.id, id);
    }
    return made;
  });
}

/**
 * One channel per live stream (IPTV entries, single HLS streams, YouTube live, Twitch events). They
 * have no schedule, so item_count is just 1 (on air) or 0 (the health check found it dead) - except a
 * Twitch event, which is off air most of the week and stays listed at 1 so its channel does not
 * disappear between games. Big playlists start switched off, then the first working ones are enabled:
 * an antenna source (`libraries.antenna`) is the exception, because the owner asked for one place rather
 * than for a list to prune, so every one of its channels is switched on and a dead stream simply shows
 * nothing.
 *
 * A live channel carries a set chip for the same reason a scheduled one does: the local channels of an
 * installed place are `Antenna`, a pack's stream is `Signature`, and a stream the owner picked out of a
 * playlist (`libraries.live_pick`) is `Custom`. A pack that declares a medium (`medium: 'music'` on a
 * music feed, `live_streams.medium`) is the one exception: `Signature` is the television a fork ships, so a
 * music or radio station of a pack carries no set chip and the guide lists it under its medium instead - the
 * row's `channels.medium` is what every chip on that shelf reads (CHIP/C2).
 */
export function syncLiveChannels(db) {
  const CAP = 80;
  const streams = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM live_streams x WHERE x.library_id=s.library_id) AS total,
      COALESCE(l.enabled, 1) AS lib_enabled, l.type AS lib_type, l.live_pick AS lib_pick, l.antenna AS lib_antenna
      FROM live_streams s LEFT JOIN libraries l ON l.id=s.library_id
    ORDER BY s.library_id, s.grp, s.name`).all();
  tx(db, () => {
    const existing = new Map(db.prepare("SELECT * FROM channels WHERE key LIKE 'live:%'").all().map((c) => [c.key, c]));
    const taken = new Set(db.prepare('SELECT number FROM channels WHERE number IS NOT NULL').all().map((r) => r.number));
    const ins = db.prepare("INSERT INTO channels(key,kind,auto_name,number,enabled,item_count,grp,medium) VALUES(?,'live',?,?,?,?,?,?)");
    const upd = db.prepare('UPDATE channels SET auto_name=?, item_count=?, grp=?, medium=? WHERE id=?');
    const link = db.prepare('UPDATE live_streams SET channel_id=? WHERE id=?');
    const aliveIds = new Map();
    for (const st of streams) {
      const key = `live:${st.id}`;
      const count = st.alive === 0 && st.src_kind !== 'twitch' ? 0 : 1;
      // a place the owner installed is not a list to prune, and its chip comes before the other two: it is
      // the reason the source exists, so it wins over a pack's `Signature` and a pick's `Custom`
      const cap = st.lib_antenna ? Number.POSITIVE_INFINITY : CAP;
      // a pack that says what its feed carries is not a Signature channel: that shelf is the television a fork
      // ships, and the medium is the chip that lists a music or radio station, so the chip is left to the guide
      const tvPack = st.lib_type === 'starter' && st.medium !== 'music' && st.medium !== 'radio';
      const set = st.lib_antenna ? ANTENNA_CHIP : tvPack ? SIGNATURE_CHIP : st.lib_pick ? CUSTOM_CHIP : null;
      let ch = existing.get(key);
      if (!ch) {
        // the live band, and past it rather than into the radio band: a source of hundreds of streams must not
        // push a station out of 8xx, the number a listener reads off the guide (`allocate` skips reserved slots)
        const num = allocate(st.name, 'live', taken);
        taken.add(num);
        ch = { id: Number(ins.run(key, st.name, num, st.lib_enabled === 0 ? 0 : st.total <= cap ? 1 : 0, count, set, st.medium ?? null).lastInsertRowid) };
      } else upd.run(st.name, count, set, st.medium ?? null, ch.id);
      link.run(ch.id, st.id);
      if (st.alive === 1) aliveIds.set(st.library_id, [...(aliveIds.get(st.library_id) || []), ch.id]);
    }
    const flag = db.prepare('SELECT 1 FROM settings WHERE key=?');
    for (const [lib, ids] of aliveIds) {
      const total = streams.find((x) => x.library_id === lib)?.total || 0;
      // an antenna source is uncapped in the same way: its channels were switched on as they were mirrored,
      // and a dead one leaving the guide is `item_count`, not the switch
      const cap = streams.some((x) => x.library_id === lib && x.lib_antenna) ? Number.POSITIVE_INFINITY : CAP;
      if (total <= cap || flag.get(`live_autoenabled_${lib}`) || streams.some((x) => x.library_id === lib && x.alive == null)
        || streams.some((x) => x.library_id === lib && x.lib_enabled === 0)) continue; // a switched-off source is not auto-enabled
      for (const id of ids.slice(0, cap)) db.prepare('UPDATE channels SET enabled=1 WHERE id=?').run(id);
      db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(`live_autoenabled_${lib}`, '1');
    }
    const keep = new Set(streams.map((x) => `live:${x.id}`));
    // channels whose stream is gone (its playlist was removed or refreshed without it) are deleted, not just hidden: otherwise they pile up
    // in Setup > Channels and keep their channel numbers for ever
    for (const [key, ch] of existing) if (!keep.has(key)) db.prepare('DELETE FROM channels WHERE id=?').run(ch.id);
  });
}

/**
 * Switch one library's channels on or off, keeping everything: the library row, its items, and every channel
 * name, number and logo stay, so switching it back on restores the guide instead of rebuilding it. This is the
 * answer to "some of these packs crowd my screen" without deleting a pack and re-adding it.
 *
 * Off is the careful direction: a channel is switched off only when every library still contributing to it is off
 * too, so a genre channel shared by a films library and a TV library does not go dark because one of them was
 * switched off. On is not careful - this library's contributions are exactly what the owner just asked for.
 *
 * A switched-off library's channels also come back off after a re-plan (`planChannels`, `syncLiveChannels`), so a
 * scan cannot quietly undo it. Returns how many channels the switch touched.
 */
export function setLibraryEnabled(db, libraryId, on) {
  const id = Number(libraryId);
  db.prepare('UPDATE libraries SET enabled=? WHERE id=?').run(on ? 1 : 0, id);
  // Off takes every stream with it. On does not wake a dead one: the health check is the authority on what can
  // air, and this switch is not.
  const live = on
    ? db.prepare('UPDATE channels SET enabled=1 WHERE id IN (SELECT channel_id FROM live_streams WHERE library_id=? AND channel_id IS NOT NULL AND alive IS NOT 0)')
    : db.prepare('UPDATE channels SET enabled=0 WHERE id IN (SELECT channel_id FROM live_streams WHERE library_id=? AND channel_id IS NOT NULL)');
  let touched = live.run(id).changes;
  if (on) {
    touched += db.prepare('UPDATE channels SET enabled=1 WHERE id IN (SELECT channel_id FROM channel_items WHERE item_id IN (SELECT id FROM items WHERE library_id=?))').run(id).changes;
    return touched;
  }
  return touched + db.prepare(`UPDATE channels SET enabled=0 WHERE key NOT LIKE 'live:%' AND id IN (
    SELECT channel_id FROM channel_items GROUP BY channel_id
    HAVING SUM(CASE WHEN item_id IN (SELECT i.id FROM items i JOIN libraries l ON l.id=i.library_id WHERE l.enabled=1) THEN 1 ELSE 0 END)=0)`).run().changes;
}

/**
 * Lay an existing guide out in bands, once.
 *
 * `number` was handed out in creation order for thirteen releases, so a network's two channels were not
 * 200 apart and a network added later shuffled everything below it. This moves every channel the owner
 * has not numbered by hand to where the roster reserves it (or to the first free slot in its band), in
 * one transaction, then writes `settings.numbers = 'bands2'` so it never runs again. Every move is
 * logged: a guide that reorders is something the owner should be able to see, not discover.
 *
 * The marker is written straight into `settings` because `setSettings` skips a key that is not in
 * `DEFAULTS` (`db.js:320,402`), which also keeps it out of `/api/settings` - the `starter_seeded`
 * precedent in `src/starter.js`.
 */
export function renumberBands(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key='numbers'").get();
  if (row && (row.value === 'bands2' || row.value === '"bands2"')) return { moved: 0, done: false };
  const moved = [];
  tx(db, () => {
    const rows = db.prepare('SELECT id, auto_name, kind, number, number_locked FROM channels ORDER BY COALESCE(number, 1e9), id').all();
    const taken = new Set();
    for (const c of rows) if (c.number_locked && c.number != null) taken.add(c.number); // a hand-set number claims its slot first
    const upd = db.prepare('UPDATE channels SET number=? WHERE id=?');
    for (const c of rows) {
      if (c.number_locked) continue;
      const num = allocate(c.auto_name, c.kind, taken);
      taken.add(num);
      if (num !== c.number) { upd.run(num, c.id); moved.push(`${c.auto_name}: ${c.number == null ? '-' : c.number} -> ${num}`); }
    }
    db.prepare("INSERT INTO settings(key,value) VALUES('numbers','bands2') ON CONFLICT(key) DO UPDATE SET value='bands2'").run();
  });
  for (const m of moved) console.log(`[numbers] ${m}`);
  return { moved: moved.length, done: true };
}

/**
 * Give a channel a guide number, or refuse it.
 *
 * Two channels cannot share a number, and the channel already holding it is not the one being edited.
 * The route used to clear the other row's number first ("last write wins"), which silently moved a
 * channel the user had not touched - and in a guide sorted by number, moved it for every viewer. The
 * caller answers 409 and names the holder, so the choice is visible instead of performed.
 *
 * A number set here is the owner's, so it is locked: `renumberBands` moves every channel but this one.
 */
export function setChannelNumber(db, id, number) {
  const held = db.prepare('SELECT id, COALESCE(name_override, auto_name) AS name FROM channels WHERE number=? AND id<>?').get(number, id);
  if (held) return { ok: false, held };
  db.prepare('UPDATE channels SET number=?, number_locked=1 WHERE id=?').run(number, id);
  return { ok: true, held: null };
}

// ---- custom channels ------------------------------------------------------------------------------
// A custom channel is not a second kind of channel: it is an answer `inferChannels` gives, from one of two
// authored records. A **group** (`channel_group` + `group_mode='single'` on the folders behind it) is the
// older one and is what a starter pack is too. A **pick** (`custom_channels` + `custom_channel_sources`) is
// how a channel is made out of folders and titles *inside* a library, which is the only record that can
// name a film folder in the middle of a 500-film library. Either way nothing here writes a `channels` row:
// a row the planner did not produce is zeroed by the next re-plan, so the channel is the planner's answer.
//
// Renaming is `name_override` (`PATCH /api/channels/:id`), never the group name: the key is built from
// the group name, so renaming the group would orphan the row - and with it the number, the logo, and
// every recording of what aired on it. That is why a picks channel's key is `group:<slug(name)>` too.

/** The library type a new folder is added as, keyed by the channel kind the form offers. */
const CUSTOM_LIB_TYPE = { tv: 'tv', movies: 'movies', clips: 'clips', music: 'music' };
/** The `channels.kind` a channel of that medium carries - what the guide's Movies / TV / Music chip reads. */
const CUSTOM_KIND = { tv: 'tv', movies: 'movie', clips: 'clips', music: 'music' };
/** An error the route can answer with: Fastify reads `statusCode` off a thrown error. */
const withStatus = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const groupKey = (name) => `group:${slug(name)}`;
/** The last path segment of a folder, so a library this adds is named like one added on the Libraries tab. */
const baseName = (p) => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'Folder';
const sameGroup = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * Every pick, grouped by the library it belongs to, as `inferChannels` reads it: `{ key, name, channelKind,
 * path, pick }`. Keyed by library because that is the join the planner already has in hand - a unit knows
 * its library, and a library holds few picks, so the match stays linear in the units rather than in the
 * whole picks table.
 */
function loadPicks(db) {
  const rows = db.prepare(`SELECT s.channel_key AS key, c.name, c.kind AS channel_kind, s.library_id, s.path, s.kind AS pick_kind
    FROM custom_channel_sources s JOIN custom_channels c ON c.key=s.channel_key
    ORDER BY s.library_id, s.path`).all();
  const byLib = new Map();
  for (const r of rows) {
    if (!byLib.has(r.library_id)) byLib.set(r.library_id, []);
    byLib.get(r.library_id).push({ key: r.key, name: r.name, channelKind: r.channel_kind, path: r.path, pick: r.pick_kind });
  }
  return byLib;
}


/**
 * How many programmes a pick actually holds, counted in SQL so no path list is pulled into memory: `instr`
 * answers whether the stored path starts with the folder, and a stored path is never a filesystem read. An
 * `item` pick is one exact path - a film whose own directory holds more than the one title that was ticked.
 */
function countPick(db, libraryId, path, kind) {
  if (kind === 'item') return Number(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=? AND path=?').get(libraryId, path).n) || 0;
  const sep = String(path).includes('\\') ? '\\' : '/';
  const prefix = String(path).endsWith(sep) ? String(path) : String(path) + sep;
  return Number(db.prepare('SELECT COUNT(*) AS n FROM items WHERE library_id=? AND (path=? OR instr(path,?)=1)').get(libraryId, path, prefix).n) || 0;
}

/**
 * The sources behind one channel, and which mechanism built it. A live channel answers its stream instead
 * of a library, because that is what it has.
 *
 * A **pick** channel answers `picks` - the folders and titles the owner chose inside a library, with the
 * number of programmes each one still holds (`items`) and whether it holds any (`missing`), so an editor can
 * say a folder was renamed rather than quietly showing a channel that shrank.
 *
 * A **group** channel answers its libraries. Those are the libraries carrying its group name - not the
 * libraries whose items reached the channel, because a folder added a minute ago holds no items until its
 * first scan and would otherwise be invisible to the editor that has to be able to take it away again.
 */
export function channelSources(db, channelId) {
  const id = Number(channelId);
  const linked = db.prepare(`SELECT DISTINCT l.id, l.name, l.path, l.type, l.group_mode, l.channel_group
    FROM libraries l JOIN items i ON i.library_id=l.id JOIN channel_items ci ON ci.item_id=i.id
    WHERE ci.channel_id=? ORDER BY l.id`).all(id);
  const live = db.prepare('SELECT id, name, url FROM live_streams WHERE channel_id=? ORDER BY id').all(id);
  const ch = db.prepare('SELECT key, auto_name, kind FROM channels WHERE id=?').get(id);
  const custom = String(ch?.key || '').startsWith('group:');
  const authored = custom ? db.prepare('SELECT key, name, kind FROM custom_channels WHERE key=?').get(ch.key) : null;
  if (authored) {
    const picks = db.prepare(`SELECT s.library_id AS libraryId, s.path, s.kind, l.name AS library, l.type
      FROM custom_channel_sources s LEFT JOIN libraries l ON l.id=s.library_id
      WHERE s.channel_key=? ORDER BY s.library_id, s.path`).all(ch.key)
      .map((p) => {
        const items = countPick(db, p.libraryId, p.path, p.kind);
        return { ...p, items, missing: items === 0 };
      });
    return { id, custom: true, group: authored.name, kind: authored.kind, libraries: [], picks, live };
  }
  // the group name comes from the libraries, never from `grp`: that column now carries the `Custom` set
  // label for exactly these channels, and reading it back as a name would fork a new group called "Custom"
  const group = custom ? (linked.find((l) => String(l.channel_group || '').trim())?.channel_group || ch.auto_name) : null;
  const libraries = group
    ? db.prepare("SELECT id, name, path, type, group_mode, channel_group FROM libraries WHERE lower(TRIM(COALESCE(channel_group,'')))=lower(?) ORDER BY id").all(String(group).trim())
    : linked;
  return { id, custom, group, kind: ch?.kind || null, libraries, picks: [], live };
}

/** Refuse a folder another channel already owns, rather than quietly moving it out of that channel. */
function claim(db, libraryId, label) {
  const l = db.prepare('SELECT id, name, channel_group FROM libraries WHERE id=?').get(Number(libraryId));
  if (!l) throw withStatus(404, `no library ${libraryId}`);
  if (String(l.channel_group || '').trim() && !sameGroup(l.channel_group, label)) {
    throw withStatus(409, `"${l.name}" is already in the channel group "${l.channel_group}"`);
  }
  return l;
}

/**
 * Write a channel's picks, replacing whatever it had: the list the form sends is the whole answer, so an
 * unticked folder is an absent row. `kind` is `folder` (a path prefix) or `item` (one file exactly).
 * Nothing here reads the filesystem - a pick is only ever compared against rows the scan wrote, so a path
 * that no longer exists selects nothing and is reported `missing` rather than being served.
 */
function writePicks(db, key, picks) {
  db.prepare('DELETE FROM custom_channel_sources WHERE channel_key=?').run(key);
  const ins = db.prepare('INSERT OR REPLACE INTO custom_channel_sources(channel_key,library_id,path,kind) VALUES(?,?,?,?)');
  const seen = new Set();
  for (const p of picks) {
    const libraryId = Number(p?.libraryId ?? p?.library_id);
    const real = String(p?.path ?? '').trim().slice(0, 4000);
    if (!Number.isInteger(libraryId) || !real) continue;
    if (!db.prepare('SELECT 1 FROM libraries WHERE id=?').get(libraryId)) throw withStatus(404, `no library ${libraryId}`);
    const kind = p?.kind === 'item' ? 'item' : 'folder';
    const id = `${libraryId}\u0000${real}`;
    if (seen.has(id)) continue;
    seen.add(id);
    ins.run(key, libraryId, real, kind);
  }
  return seen.size;
}

/**
 * Make `libraryIds`, `folders` and `picks` the sources of one new channel named `name`. `folders` are
 * resolved paths (the route checks them against the browse roots); a folder that is already a library
 * joins the channel instead of being added twice, because `libraries.path` is unique. `picks` are the
 * folders and titles inside an existing library (`custom_channels`), which is the difference from a whole
 * library: a Bond channel is twenty-five film folders in one films library. A name another channel already
 * uses is refused - two channels one name would merge on the next scan.
 *
 * Answers `{ channel, newLibraryIds }`: the libraries this created, so the caller can scan them.
 */
export function createCustomChannel(db, { name, kind = 'tv', libraryIds = [], folders = [], picks = [], ads = false }) {
  const label = String(name || '').trim().slice(0, 60);
  if (!label) throw withStatus(400, 'give the channel a name');
  const type = CUSTOM_LIB_TYPE[kind];
  const channelKind = CUSTOM_KIND[kind];
  if (!type || !channelKind) throw withStatus(400, 'a custom channel is TV, films, clips or music videos');
  if (!slug(label)) throw withStatus(400, 'that name has no letters or numbers in it');
  const key = groupKey(label);
  // the three set labels are labels `channels.grp` carries, so a channel of that name would be a second
  // `Custom` (or `Antenna`) chip on the next scan. A retired label is refused too: a channel called
  // `Included` would put the old chip back on the guide of an install that still holds one.
  const reserved = [SIGNATURE_CHIP, ...RETIRED_CHIPS, CUSTOM_CHIP, ANTENNA_CHIP].find((r) => sameGroup(r, label));
  if (reserved) throw withStatus(409, `"${reserved}" is the name of a guide chip: choose another`);
  const taken = db.prepare("SELECT name FROM libraries WHERE TRIM(COALESCE(channel_group,''))<>'' AND lower(TRIM(channel_group))=lower(?) LIMIT 1").get(label);
  if (taken) throw withStatus(409, `"${taken.name}" already uses "${label}" as its channel group`);
  const takenPick = db.prepare('SELECT name FROM custom_channels WHERE key=?').get(key);
  if (takenPick) throw withStatus(409, `"${takenPick.name}" is already the name of a channel`);
  const ids = new Set();
  for (const id of libraryIds) ids.add(claim(db, id, label).id);
  const dirs = [];
  for (const p of folders) {
    const real = String(p || '').trim();
    if (!real) continue;
    const have = db.prepare('SELECT id FROM libraries WHERE path=?').get(real);
    if (have) { ids.add(claim(db, have.id, label).id); continue; }
    dirs.push(real);
  }
  const picking = Array.isArray(picks) && picks.length > 0;
  if (!ids.size && !dirs.length && !picking) throw withStatus(400, 'give the channel at least one folder or pick one');
  const added = [];
  tx(db, () => {
    if (picking) {
      db.prepare('INSERT INTO custom_channels(key,name,kind) VALUES(?,?,?)').run(key, label, channelKind);
      writePicks(db, key, picks);
    }
    const join = db.prepare("UPDATE libraries SET channel_group=?, group_mode='single' WHERE id=?");
    for (const id of ids) join.run(label, id);
    const ins = db.prepare("INSERT INTO libraries(name,path,type,channel_group,group_mode) VALUES(?,?,?,?,'single')");
    for (const p of dirs) added.push(Number(ins.run(baseName(p), p, type, label).lastInsertRowid));
  });
  inferChannels(db);
  // the planner owns the row, so the advert switch is written through the same path the route uses once a
  // scan has read the folders - here it is already there when the folders were libraries with items
  const channel = finishCustomChannel(db, label, ads);
  return { channel, newLibraryIds: added, ads: !!ads };
}

/**
 * The channel a custom channel name addresses, or null when the planner has not built one (a group whose
 * folders hold no playable media yet is no channel: `inferChannels` builds from items).
 */
export function customChannelFor(db, name) {
  const label = String(name || '').trim().slice(0, 60);
  if (!label) return null;
  return db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels WHERE key=?`).get(groupKey(label)) || null;
}

/** The channel's own advert-break switch (`channels.ads`): 1 takes breaks, 0 does not. */
export function setChannelAds(db, channelId, on) {
  db.prepare('UPDATE channels SET ads=? WHERE id=?').run(on ? 1 : 0, Number(channelId));
}

/**
 * Finish a custom channel once its folders have been read. The planner builds the row from items, so the
 * advert switch can only be written after it exists - which for a folder that was not a library yet is after
 * the scan, not when the request arrives (`POST /api/channels/custom`). A channel the owner made starts with
 * the breaks off unless the form asked for them: it is their broadcast, so a break is their choice.
 */
export function finishCustomChannel(db, name, ads) {
  const ch = customChannelFor(db, name);
  if (!ch) return null;
  setChannelAds(db, ch.id, !!ads);
  return customChannelFor(db, name); // re-read: the caller shows this row, and the switch is part of it
}

/**
 * Re-point an existing channel. With `picks`, the folders and titles the owner ticked replace whatever the
 * channel had: a pick that is no longer sent is an absent row, and nothing else about the channel moves -
 * the key, the number, the logo and `name_override` are untouched, so its guide and its history survive.
 *
 * A `group:` channel with no authored record is converted on its first `picks` save: the record is written
 * under the key it already had, the group name comes off the libraries (their whole roots stop being the
 * source), and the picks the form sent become the list. A channel a **pack** built is refused, because that
 * channel's sources are the pack's catalog and not something the owner points anywhere.
 *
 * With `libraryIds`, the older whole-library answer applies unchanged: a library the group did not have
 * joins it, one it had that is no longer named leaves it (back to `inferred`, the default), and a library
 * another group owns is refused rather than stolen. Removing the last source empties the channel without
 * deleting it, so its name, number and logo come back when a folder does; `DELETE /api/channels/:id` then
 * removes it, which is the rule every empty channel already follows.
 */
export function setCustomChannelSources(db, channelId, { libraryIds = [], picks } = {}) {
  const ch = db.prepare('SELECT id, key, auto_name, kind FROM channels WHERE id=?').get(Number(channelId));
  if (!ch) throw withStatus(404, 'no such channel');
  if (!String(ch.key || '').startsWith('group:')) throw withStatus(400, 'only a channel built from a channel group has sources to edit');
  if (Array.isArray(picks)) return setPickedSources(db, ch, picks);
  const { group, libraries } = channelSources(db, ch.id);
  const label = group || ch.auto_name; // the group name the key was built from, never the override
  const current = new Set(libraries.map((l) => l.id));
  const want = new Set();
  for (const id of libraryIds) want.add(claim(db, id, label).id);
  tx(db, () => {
    const join = db.prepare("UPDATE libraries SET channel_group=?, group_mode='single' WHERE id=?");
    const leave = db.prepare("UPDATE libraries SET channel_group=NULL, group_mode='inferred' WHERE id=?");
    for (const id of want) if (!current.has(id)) join.run(label, id);
    for (const id of current) if (!want.has(id)) leave.run(id);
  });
  inferChannels(db);
  return db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels WHERE id=?`).get(ch.id);
}

/** The `picks` half of `setCustomChannelSources`, which is where a group channel becomes an authored one. */
function setPickedSources(db, ch, picks) {
  const authored = db.prepare('SELECT name, kind FROM custom_channels WHERE key=?').get(ch.key);
  const group = authored ? authored.name : (channelSources(db, ch.id).group || ch.auto_name);
  const kind = authored?.kind || ch.kind;
  if (!authored) {
    const pack = db.prepare(`SELECT 1 FROM channel_items ci JOIN items i ON i.id=ci.item_id JOIN libraries l ON l.id=i.library_id
      WHERE ci.channel_id=? AND l.type='starter' LIMIT 1`).get(ch.id);
    if (pack) throw withStatus(400, 'this channel is a Signature pack: its sources are the pack, not a folder');
  }
  tx(db, () => {
    if (!authored) {
      db.prepare('INSERT INTO custom_channels(key,name,kind) VALUES(?,?,?)').run(ch.key, String(group).trim().slice(0, 60), kind);
      // the whole roots were the source under the old mechanism, and they are not the list the owner just sent
      db.prepare("UPDATE libraries SET channel_group=NULL, group_mode='inferred' WHERE lower(TRIM(COALESCE(channel_group,'')))=lower(?)")
        .run(String(group).trim());
    }
    writePicks(db, ch.key, picks);
  });
  inferChannels(db);
  return db.prepare(`SELECT ${CHANNEL_COLUMNS} FROM channels WHERE id=?`).get(ch.id);
}

/**
 * What a library holds, grouped the way a channel airs it: one row per show (its episodes together) and one
 * per film, clip or music video, each with the folder it lives in. That is the picker's answer, and it reads
 * only rows a scan wrote - so every path it offers is one `inferChannels` can match, and the form never
 * sends a path it made up.
 *
 * `o.path` narrows the list to one folder and `o.q` filters titles; the answer is capped, with `total`
 * saying how many there were. A media-server library answers units too: its paths are `ms://<source>/...`,
 * so a show is picked by its pseudo path (which the planner matches on the show, not on an episode) and
 * there is no folder tree above it to walk.
 */
export function libraryUnits(db, libraryId, { path: sub = '', q = '', offset = 0, limit = 400 } = {}) {
  const lib = db.prepare('SELECT id, name, path, type FROM libraries WHERE id=?').get(Number(libraryId));
  if (!lib) throw withStatus(404, 'no such library');
  const rows = db.prepare(`SELECT i.id, i.kind, i.path, i.title, i.year, i.runtime, s.id AS show_id, s.title AS show_title, s.year AS show_year, s.path AS show_path
    FROM items i LEFT JOIN shows s ON s.id=i.show_id
    WHERE i.library_id=? AND i.kind IN ('episode','movie','clip','musicvideo') AND i.runtime > 0
    ORDER BY i.year IS NULL, i.year, i.id`).all(lib.id);
  const units = new Map();
  for (const r of rows) {
    const show = r.kind === 'episode' && r.show_id != null ? String(r.show_id) : '';
    const key = show ? `s${show}` : `m${r.id}`;
    let u = units.get(key);
    if (!u) {
      u = { id: show ? r.show_id : r.id, kind: show ? 'show' : r.kind, title: show ? (r.show_title || r.title) : (r.title || 'Untitled'),
        year: show ? (r.show_year ?? r.year) : r.year, folder: show ? (r.show_path || dirOf(r.path)) : dirOf(r.path), itemPath: r.path, items: 0 };
      units.set(key, u);
    }
    u.items += 1;
  }
  const text = String(q || '').trim().toLowerCase();
  const folder = String(sub || '').trim();
  const all = [...units.values()].filter((u) => (!folder || inDir(u.folder, folder)) && (!text || String(u.title).toLowerCase().includes(text)));
  const start = Math.max(0, Math.trunc(Number(offset)) || 0);
  const take = Math.min(1000, Math.max(1, Math.trunc(Number(limit)) || 400));
  const shown = all.slice(start, start + take);
  // the folders are listed with the count the library holds, not the page's: a header that said "2 titles"
  // because the page stopped at two would make the form pick half a folder
  const countIn = (f) => all.filter((u) => u.folder === f).length;
  const folders = [...new Set(all.map((u) => u.folder))].sort().map((f) => ({ path: f, name: baseName(f), units: countIn(f) }));
  return { library: { id: lib.id, name: lib.name, path: lib.path, type: lib.type }, path: folder, units: shown, folders, total: all.length, offset: start, limit: take };
}

/**
 * The genres a music-video channel may be filed under, one per roster family and named by the tag that
 * family keys on. The offer's rows already treat a family's first tag as the one that resolves to its
 * brand (`test/music.test.js`), so a channel the owner pastes picks from this list rather than inventing
 * one: a tag no family names files every video under the catch-all, and the owner is told nothing.
 */
export function musicGenres() {
  return MUSIC_FAMILIES.map((f) => ({ tag: f.genres[0], brand: f.brand, videoOnly: !!f.videoOnly }));
}

// ---- why an empty channel is empty ---------------------------------------

// Why a channel has nothing in it, in one sentence, for the row that drew a bare `0`. The faults behind an
// empty channel are not one: a stream the health pass found dead, a source the owner switched off, a source
// scanned but never probed, and a source with nothing scanned at all are four different fixes, and until
// this existed they all read the same. Every fact here is one the planner and the health pass already
// wrote - no column is added, and a client that ignores `why` parses the row unchanged.
//
// It sits at the tail of the module on purpose: a doc that cites `channels.js:<line>` is held to the tree by
// `test/doc-anchors.test.js`, and an insert above them moves every one of those citations.
//
// The last sentence is the honest one: `inferChannels` decides a genre channel's membership through its own
// unit logic, which a walk of `items` cannot re-derive, so a channel whose library does hold probed items
// says that nothing in it matches rather than guessing which of the four it was.
const WHAT_WHEN = (ms) => `${new Date(Number(ms)).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** `Map<channel id, why>` for every channel whose `item_count` is 0. */
export function emptyWhy(db) {
  const why = new Map();
  const libs = new Map(db.prepare('SELECT id, enabled, channel_group FROM libraries').all().map((l) => [l.id, l]));
  const counted = new Map(db.prepare('SELECT library_id, COUNT(*) AS items, SUM(COALESCE(probed, 0)) AS probed FROM items GROUP BY library_id').all()
    .map((r) => [r.library_id, r]));
  // a picked channel keeps its sources when it empties - the one record that still names what it asks for
  const picks = new Map();
  for (const s of db.prepare('SELECT channel_key, library_id FROM custom_channel_sources').all()) {
    if (!picks.has(s.channel_key)) picks.set(s.channel_key, new Set());
    picks.get(s.channel_key).add(s.library_id);
  }
  // `group:<slug>` is every library that carries that channel group, which is how inferChannels builds one
  const groups = new Map();
  for (const [id, l] of libs) {
    if (!l.channel_group) continue;
    const key = `group:${slug(l.channel_group)}`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(id);
  }
  const live = new Map(db.prepare('SELECT channel_id AS id, alive, checked, library_id FROM live_streams WHERE channel_id IS NOT NULL').all()
    .map((r) => [r.id, r]));
  const ofSources = (ids) => {
    const all = [...ids];
    if (all.length && all.every((id) => libs.get(id)?.enabled === 0)) return 'library off';
    const items = all.reduce((n, id) => n + (counted.get(id)?.items || 0), 0);
    if (!items) return 'nothing scanned in its genres';
    const probed = all.reduce((n, id) => n + (counted.get(id)?.probed || 0), 0);
    return probed ? 'nothing in its library matches it now' : 'every item unprobed';
  };
  for (const c of db.prepare('SELECT id, key, kind FROM channels WHERE item_count = 0').all()) {
    if (c.kind !== 'live') { why.set(c.id, ofSources(picks.get(c.key) || groups.get(c.key) || libs.keys())); continue; }
    const st = live.get(c.id);
    if (!st) { why.set(c.id, 'its stream is gone'); continue; }
    if (libs.get(st.library_id)?.enabled === 0) { why.set(c.id, 'library off'); continue; }
    if (st.alive === 0) { why.set(c.id, st.checked ? `stream down since ${WHAT_WHEN(st.checked)}` : 'stream down, never checked'); continue; }
    why.set(c.id, 'not checked yet');
  }
  return why;
}
