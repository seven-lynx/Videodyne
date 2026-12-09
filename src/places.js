import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.js';

/**
 * Where a viewer's local channels come from. iptv-org publishes one playlist per country, per broadcast
 * area (an ISO 3166-2 subdivision: a US state, a Brazilian state, a Spanish province) and per city, and
 * the picker in Setup > Libraries installs one of them as an `iptv` library (`installAntenna` in `iptv.js`).
 *
 * The catalogue is iptv-org's own `PLAYLISTS.md` rather than its JSON API, because the API is a database
 * of places while this document is an index of the playlists that exist: `cities.json` is several
 * megabytes of every city they know - most of which have no playlist - where `PLAYLISTS.md` is 125 KB,
 * nested country > area > city, and every line of it is a playlist a pick can install. A pick out of the
 * API could 404 a moment later; a pick out of this cannot.
 *
 * Three pieces: the parse is a pure function over that document (`parsePlaces`), the fetch is one call
 * cached in the config dir for a month (`loadPlaces`), and an address is built from the catalogue entry
 * (`playlistUrl`) so nothing the owner sends can reach the path.
 */

export const PLAYLISTS_URL = 'https://raw.githubusercontent.com/iptv-org/iptv/master/PLAYLISTS.md';
export const PLAYLIST_BASE = 'https://iptv-org.github.io/iptv';
/** The fetched catalogue, in the config dir beside the database: it is a cache, never a source of truth. */
export const CATALOGUE_FILE = 'iptv-places.json';
const TTL = 30 * 24 * 60 * 60 * 1000;

/** iptv-org's folder per level, and the level each folder answers. */
const FOLDER = { country: 'countries', subdivision: 'subdivisions', city: 'cities' };
const LEVEL = { countries: 'country', subdivisions: 'subdivision', cities: 'city' };
const RANK = { country: 0, subdivision: 1, city: 2 };

/**
 * One bullet of "grouped by country", e.g. `    - Los Angeles <code>https://iptv-org.github.io/iptv/
 * cities/uslax.m3u</code>`. The category and language tables in the same document are `<tr>` rows, so
 * they never match; the indent is what says which country and area a place belongs to.
 */
const LINE = /^( *)- (.*?) ?<code>https:\/\/iptv-org\.github\.io\/iptv\/(countries|subdivisions|cities)\/([a-z0-9-]+)\.m3u<\/code>/;
/** A country's label carries its flag: `🇺🇸 United States`. */
const FLAG = /^([\u{1F1E6}-\u{1F1FF}]{2})\s*(.+)$/u;

/**
 * The places in iptv-org's playlist index, each `{code, name, level, parent, flag}`: `us` (country),
 * `us-ca` (a broadcast area of it) and `uslax` (a city). `parent` is the code of the place a line was
 * nested under, so a city belongs to its area when the document has one and to its country when it does
 * not (a city-state such as Singapore). Sorted country, then area, then city, each A-Z, which is the
 * order the picker reads.
 */
export function parsePlaces(text) {
  const out = [];
  const seen = new Set();
  const stack = []; // stack[depth] = the place at that indent
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const code = m[4];
    if (seen.has(code)) continue; // a place is listed once; the same code twice is still one playlist
    seen.add(code);
    const depth = Math.floor(m[1].length / 2);
    const flag = FLAG.exec(m[2]);
    const place = { code, name: (flag ? flag[2] : m[2]).trim(), level: LEVEL[m[3]], parent: depth > 0 ? stack[depth - 1]?.code ?? null : null, flag: flag ? flag[1] : null };
    stack[depth] = place;
    stack.length = depth + 1; // a line at a shallower indent ends every deeper one
    out.push(place);
  }
  return out.sort((a, b) => RANK[a.level] - RANK[b.level] || a.name.localeCompare(b.name));
}

/** The catalogued place with this code, or null: the code an answer carries is looked up, never trusted. */
export const placeByCode = (places, code) => (Array.isArray(places) ? places.find((p) => p.code === code) || null : null);

/**
 * A place's playlist address, or null when the entry is not shaped like one. Built from the catalogue
 * entry rather than from what was asked for, so a code that is not a place cannot become a path.
 */
export function playlistUrl(place) {
  const folder = FOLDER[place?.level];
  const code = String(place?.code || '');
  if (!folder || !/^[a-z0-9]{2}(?:[a-z0-9]{3}|-[a-z0-9]{1,3})?$/.test(code)) return null;
  return `${PLAYLIST_BASE}/${folder}/${code}.m3u`;
}

function readCatalogue(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(v?.entries) && v.entries.length ? v : null;
  } catch { return null; }
}

/** Best effort: a config dir that cannot be written must not fail the pick, only cost a refetch. */
function writeCatalogue(file, value) {
  try { fs.writeFileSync(file, JSON.stringify(value)); }
  catch (e) { console.warn(`[antenna] could not cache the playlist index: ${e.message}`); }
}

/**
 * The catalogue: the copy in the config dir while it is under a month old, a fresh copy when it is not
 * (`refresh` asks for one regardless). A fetch that fails answers the copy we have, however old, so a
 * box that is offline can still show the picker - the install it leads to needs the network anyway.
 * `doFetch` is the injection point a test uses, because a real answer needs the network.
 */
export async function loadPlaces({ doFetch = fetch, refresh = false, dir = cfg.configDir } = {}) {
  const file = path.join(dir, CATALOGUE_FILE);
  const cached = readCatalogue(file);
  if (!refresh && cached && Date.now() - cached.at < TTL) return { ...cached, cached: true };
  try {
    const r = await doFetch(PLAYLISTS_URL, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Videodyne/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const entries = parsePlaces(await r.text());
    if (!entries.length) throw new Error('the index holds no playlists');
    const fresh = { at: Date.now(), entries };
    writeCatalogue(file, fresh);
    return { ...fresh, cached: false };
  } catch (e) {
    if (cached) return { ...cached, cached: true, stale: true };
    throw new Error(`could not read the iptv-org playlist index (${e.message})`);
  }
}
