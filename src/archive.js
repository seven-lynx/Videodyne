// Internet Archive items as ads, streamed straight from archive.org instead of downloaded.
// An ad is normally fetched once by yt-dlp into /config/ads; an archive.org item is already a plain MP4 behind a stable
// URL, so resolving it once (metadata) is enough and nothing is written to disk. The file is picked with the same ladder
// the archive's own viewers use: the small h.264 derivative, not the 300 MB MPEG2 master.
//
// The second reader is a starter pack (`src/starters/`), whose spoken-word rows are MP3s: the metadata read is the same
// one, and only the picker differs, which is why the two resolvers share `resolveWith`.
//
// Only metadata is read here, never a media byte: the duration comes from the item's own `length`, which the scheduler
// needs to fit an ad into a break before it plays.
const METADATA = 'https://archive.org/metadata/';

/** h.264 IA, then h.264, then the 512 Kb MPEG4, then any MPEG4 — smallest playable copy first, never the master. */
const LADDER = ['h.264 ia', 'h.264', '512kb mpeg4', 'mpeg4'];

/**
 * Spoken-word audio: an MP3 derivative, then Ogg. A `.flac` master is never streamed — it costs the same
 * bytes a lossless rip needs for an improvement no television speaker can carry — so the extension test
 * is the allowlist, and the ladder only decides which of an item's audio copies to play.
 */
const AUDIO = /\.(mp3|ogg|oga)$/i;
const AUDIO_LADDER = ['vbr mp3', '128kbps mp3', '64kbps mp3', 'ogg vorbis'];

/** `https://archive.org/details/<id>` or `/download/<id>/<file>` -> { identifier, file } | null */
export function parseArchiveUrl(url) {
  const m = /^https?:\/\/(?:www\.)?archive\.org\/(details|download)\/([^/?#]+)(?:\/([^?#]+))?/i.exec(String(url || '').trim());
  if (!m) return null;
  let file = null;
  try { file = m[3] ? decodeURIComponent(m[3]) : null; } catch { file = m[3] || null; }
  return { identifier: decodeURIComponent(m[2]), file };
}

/** The playable file for an item, or null when it has none. */
export function pickVideoFile(files) {
  const list = (files || []).filter((f) => f && typeof f.name === 'string' && /\.mp4$/i.test(f.name));
  for (const want of LADDER) {
    const hit = list.find((f) => String(f.format || '').trim().toLowerCase() === want);
    if (hit) return hit;
  }
  return list.find((f) => String(f.format || '').toLowerCase() !== 'hires mpeg4') || null; // any plain MP4 beats nothing
}

/**
 * The playable audio file for an item, or null when it has none. The longest copy wins, because the
 * short ones in an audio item are trailers and samples rather than the programme; the ladder only
 * breaks a tie between two copies of the same length, and the extension test is what keeps a lossless
 * `.flac` master out of the stream.
 */
export function pickAudioFile(files) {
  const list = (files || []).filter((f) => f && typeof f.name === 'string' && AUDIO.test(f.name));
  const rank = (f) => {
    const i = AUDIO_LADDER.indexOf(String(f.format || '').trim().toLowerCase());
    return i < 0 ? AUDIO_LADDER.length : i;
  };
  return [...list].sort((a, b) => secondsOf(b.length) - secondsOf(a.length) || rank(a) - rank(b))[0] || null;
}

/** "602.23" | "10:01" | "1:02:03" -> seconds; anything unreadable is 0, which the caller treats as "unknown". */
export function secondsOf(v) {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  return Math.round(parts.reduce((acc, n) => acc * 60 + n, 0));
}

export const downloadUrl = (identifier, name) =>
  `https://archive.org/download/${encodeURIComponent(identifier)}/${String(name).split('/').map(encodeURIComponent).join('/')}`;

/**
 * The item's own page, which is what an ad pack pins as a row's `source`. That makes it the address
 * membership is decided by: `ads.source` is UNIQUE and `parseArchiveUrl` reads it back, so one spot
 * belongs to one pack and removing that pack can name exactly the rows it wrote.
 */
export const archiveDetailsUrl = (identifier) => `https://archive.org/details/${encodeURIComponent(identifier)}`;


const yearOf = (meta) => {
  const y = Number(String(meta?.year || '').trim());
  if (Number.isFinite(y) && y > 1800) return y;
  const d = /^(\d{4})/.exec(String(meta?.date || ''));
  return d ? Number(d[1]) : null;
};

/**
 * What is needed to play and schedule one item: { url, seconds, title, year }.
 * The year is folded into the title, which is how the scheduler already dates an ad (daypart.js guessAdYear reads the
 * title), so a 1950s ad lands in a 1950s break without a new column.
 *
 * `pick` and `missing` are the whole of what a video item and a spoken-word one differ by: an item's
 * identifier, its files, its `length` and its year are the same read either way.
 */
async function resolveWith(identifier, { prefer = null, doFetch = fetch, pick, missing }) {
  const id = String(identifier || '').trim();
  if (!id) throw new Error('no archive.org identifier');
  const r = await doFetch(`${METADATA}${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(20000) });
  if (r.status === 404) throw new Error('archive.org has no item by that name');
  if (!r.ok) throw new Error(`archive.org answered ${r.status}`);
  const j = await r.json();
  if (!j || j.is_dark === true) throw new Error('that archive.org item is not available');
  const named = prefer ? (j.files || []).find((f) => f.name === prefer) : null;
  const file = named || pick(j.files);
  if (!file) throw new Error(missing);
  const seconds = secondsOf(file.length);
  if (!(seconds > 0)) throw new Error('that archive.org item does not say how long it is'); // the scheduler could not place it
  const year = yearOf(j.metadata);
  const title = String(j.metadata?.title || id).replace(/\s+/g, ' ').trim().slice(0, 180);
  // The uploader's own licence mark, when there is one. A pack that cannot rest on a series-wide
  // public-domain claim (a commercial, a doubtful episode) sets `pdMark`, and `tools/starter.mjs`
  // refuses any row whose item carries no mark, so the evidence travels with the row.
  const license = String(j.metadata?.licenseurl || '').trim();
  return { url: downloadUrl(id, file.name), seconds, title: year ? `${title} (${year})` : title, year, license };
}

/** A video item — an ad, a starter programme: the playable MP4 for it. */
export const resolveItem = (identifier, opts = {}) =>
  resolveWith(identifier, { ...opts, pick: pickVideoFile, missing: 'that archive.org item has no playable MP4' });

/** A spoken-word item — old-time radio: the playable MP3 or Ogg for it. */
export const resolveAudioItem = (identifier, opts = {}) =>
  resolveWith(identifier, { ...opts, pick: pickAudioFile, missing: 'that archive.org item has no playable audio' });
