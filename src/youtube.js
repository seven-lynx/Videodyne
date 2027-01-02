import { cfg, hideKeys } from './config.js';
import { run } from './media.js';
import { tx } from './db.js';
import { isUrl } from './iptv.js';
import { resolveMedia } from './mediaserver.js';
import { ytFormat, streamFrom } from './yt-format.js';

// A YouTube channel as a library (`type: 'youtube'`): the `libraries.path` is the channel URL and what
// the channel holds is asked for with `yt-dlp --flat-playlist`, once per scan. Every item is stored as
// `yt:<videoId>` - an address, not bytes - because a resolved YouTube link expires; the broadcaster
// turns one into a stream URL just before it airs, cached the way `openLive` caches a live stream
// (`src/iptv.js:94-117`) and warmed by its lookahead so the resolve is not paid at air time.
//
// Nothing here downloads, and nothing here decides whether a channel may be watched: that is the
// uploader's licence and the viewer's call, which is why the library is opt-in and `docs/STARTER.md`
// names whose call an official channel is.

const YT = 'yt:';
/** How many videos one scan reads: a channel is a channel at 500, and a listing of everything is not. */
const LIMIT = 500;
/**
 * The `items.kind` a channel's videos become. Uploads are unrelated to each other, so they are clips -
 * shuffled, no show to invent - and `src/channels.js` builds the channel from that.
 */
const KIND = 'clip';

/** A stored item path for one YouTube video, and the test for it (`items.path` is the address). */
export const ytPath = (id) => YT + String(id);
export const isYtPath = (p) => typeof p === 'string' && p.startsWith(YT);
const videoId = (p) => String(p).slice(YT.length);

/**
 * The decoration YouTube brackets around a song's name ("(Official Video)", "[HD]", "(Lyric Video)"),
 * stripped so the guide shows the song. Only bracketed qualifiers are removed here: a bare word in a
 * title is part of the title, and a parser that ate those would rename half a catalogue. The one bare
 * form that is decoration is `TAIL` below.
 */
const NOISE = /\s*[([{]\s*(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio(?:\s*only)?|visuali[sz]er|hd|hq|uhd|4k|8k|explicit|clean|m\/v|mv)\s*[)\]}]/gi;
/**
 * The same decoration without brackets, at the end of an upload title: `EXO-KASE - 'Waking Up The
 * City' MV` is one spelling of the same thing as `... (Official Video)`, and a K-pop or label
 * channel writes most of its titles that way. Only a standalone word at the very end is dropped, so
 * a song called `MTV` keeps its name.
 */
const TAIL = /\s+(?:official\s+)?(?:mv|m\/v|music\s+video|official\s+music\s+video|lyric\s+video|lyrics?)\s*$/i;
/** A title the uploader wrapped in quotes is the song's name, and the marks are not part of it. */
const QUOTED = /^['"\u2018\u2019\u201c\u201d]\s*(.+?)\s*['"\u2018\u2019\u201c\u201d]$/;
/** The dash between an artist and a song: hyphen, en dash or em dash, with space either side. */
const SPLIT = /\s+[-\u2013\u2014]\s+/;

/**
 * A music video's upload title as `{ artist, title }`: "Artist - Song (Official Video)" becomes two
 * fields, and anything that is not that shape stays one title with no artist, because a guess at who
 * made a video is worse than an empty field. `src/channels.js` reads `items.artist` for the guide, and
 * the era stays null: an upload date is not a release year (`docs/STARTER.md`).
 */
export function artistAndTitle(raw) {
  const source = String(raw || '');
  // the marker is read before the decoration is stripped: it is what says a sentence is a video
  const video = TAIL.test(source.trim());
  const clean = source.replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
  const m = SPLIT.exec(clean);
  if (m && m.index >= 1) {
    const artist = clean.slice(0, m.index).trim();
    const tail = clean.slice(m.index + m[0].length).trim().replace(TAIL, '').trim();
    const title = (QUOTED.exec(tail)?.[1] || tail).trim();
    if (artist && title && artist.length <= 80) return { artist, title };
    return { artist: '', title: clean };
  }
  // `TAEYEON 'Unspecial' MV`: no dash, but the song is quoted and the title ends in the video marker.
  // Refused when the part before the quote is bracketed or piped - a `[SM Classics]` section or a
  // T-Series credit line - because neither is an artist.
  if (video) {
    const q = /^([^[\]|()]{2,80}?)\s+['"\u2018\u2019\u201c\u201d](.+?)['"\u2018\u2019\u201c\u201d]$/.exec(clean.replace(TAIL, '').trim());
    if (q) return { artist: q[1].trim(), title: q[2].trim() };
  }
  return { artist: '', title: clean };
}

/**
 * The items a channel holds, from one `yt-dlp -J --flat-playlist` answer.
 *
 * A live or upcoming entry is left out, and so is one with no duration: the scheduler places a
 * programme by its runtime and a stream has none, so airing one would put a hole in the channel. A
 * repeated id is one item, and the order is yt-dlp's (newest first), which the channel shuffles anyway.
 * `minRuntime` keeps only full-length uploads, which is what turns a highlights feed into a replay
 * channel; `aired` is the upload date, so a replay channel can be ordered recent-first. `splitArtist`
 * is for a music channel: the delimiter in the upload title becomes `artist` and `title` separately.
 */
export function entriesFrom(json, { minRuntime = 0, splitArtist = false } = {}) {
  const list = Array.isArray(json?.entries) ? json.entries : [];
  const out = [];
  const seen = new Set();
  for (const e of list) {
    const id = String(e?.id || '').trim();
    const runtime = Math.round(Number(e?.duration));
    // a YouTube id is 11 characters of base64url; anything shorter is not a video in a listing
    if (!/^[\w-]{8,}$/.test(id) || seen.has(id)) continue;
    if (e.is_live || e.live_status === 'is_live' || e.live_status === 'is_upcoming') continue;
    if (!Number.isFinite(runtime) || runtime < 1 || runtime < minRuntime) continue;
    const stamp = Number(e.timestamp ?? e.release_timestamp);
    const aired = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp * 1000).toISOString().slice(0, 10) : null;
    seen.add(id);
    const named = splitArtist
      ? artistAndTitle(e.title || id)
      : { artist: '', title: String(e.title || id).replace(/\s+/g, ' ').trim() };
    out.push({ path: ytPath(id), title: named.title.slice(0, 200), runtime, aired, artist: named.artist.slice(0, 120) });
  }
  return out;
}

/** The genre tags a source carries (`libraries.genres`, a JSON array): what a music channel puts on every video. */
export function libraryGenres(lib) {
  try {
    const v = JSON.parse(lib?.genres || '[]');
    return Array.isArray(v) ? [...new Set(v.map((g) => String(g || '').trim()).filter(Boolean))] : [];
  } catch { return []; }
}

/**
 * The address a scan asks yt-dlp about. A bare channel page now answers with its *tabs* as entries
 * ("- Videos", "- Live", "- Shorts"), none of which carries a duration, so the scanner refused all
 * three and a channel that lists hundreds of videos read as empty. The Videos tab is the listing
 * itself. A playlist, one video and an address that already names a tab keep what they were given.
 */
export function scanUrl(raw) {
  const v = String(raw || '').trim();
  const m = /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[\w.-]+|channel\/[\w-]+|c\/[\w.-]+|user\/[\w.-]+)\/?$/.exec(v);
  return m ? `https://www.youtube.com/${m[1]}/videos` : v;
}

/**
 * Fold one channel's listing into its library: insert a video that is new, update one whose title or
 * runtime moved, delete one the channel dropped - and write nothing when none of that happened, so a
 * rescan is free. `progress` is the scan's counters, so this reports what it did like any other library.
 *
 * A listing that comes back empty throws instead of emptying the library: a sign-in wall, a renamed
 * channel and a network that answered with nothing all look like "every video was deleted", and the
 * channel would go dark for a reason nobody could see. `exec` is injected so a test needs no yt-dlp.
 */
export async function scanYoutubeLibrary(db, lib, progress, { exec = run, limit = LIMIT, minRuntime = 0, kind = KIND, genres = [], splitArtist = false } = {}) {
  const url = String(lib.path || '').trim();
  if (!isUrl(url)) throw new Error(`[youtube] "${lib.name}" points at ${url}, which is not a channel URL`);
  const r = await exec(cfg.ytdlp, ['-J', '--flat-playlist', '--no-warnings', '--ignore-errors', '--playlist-end', String(limit), scanUrl(url)], { timeout: 180000 });
  if (r.code !== 0) {
    const err = String(r.err || '').trim();
    const why = /ENOENT|not recognized|not found/i.test(err)
      ? 'yt-dlp is not installed: install it from Setup > Diagnostics, or set YTDLP_PATH (docs/ENVIRONMENT.md)'
      : err.split('\n').filter(Boolean).pop();
    throw new Error(`[youtube] "${lib.name}": yt-dlp could not read ${url}${why ? `: ${why}` : ''}`);
  }
  let json;
  try { json = JSON.parse(r.out); } catch { throw new Error(`[youtube] "${lib.name}": yt-dlp's answer for ${url} was not JSON`); }
  const items = entriesFrom(json, { minRuntime, splitArtist });
  if (!items.length) throw new Error(`[youtube] "${lib.name}": ${url} listed no playable video, so the library was left as it was`);

  // the tags a source carries are the same on every video it lists, so they are written once here
  const gjson = JSON.stringify([...new Set((genres || []).map((g) => String(g || '').trim()).filter(Boolean))]);
  const existing = new Map();
  for (const row of db.prepare('SELECT id,path,title,runtime,aired,artist,genres FROM items WHERE library_id=?').all(lib.id)) existing.set(row.path, row);
  const owner = db.prepare('SELECT library_id FROM items WHERE path=?');
  const insItem = db.prepare("INSERT INTO items(library_id,kind,path,title,plot,year,aired,runtime,probed,genres,artist) VALUES (?,?,?,?,'',NULL,?,?,1,?,?)");
  const updItem = db.prepare('UPDATE items SET title=?,runtime=?,aired=?,artist=?,genres=?,probed=1 WHERE id=?');
  const delItem = db.prepare('DELETE FROM items WHERE path=? AND library_id=?');

  const seen = new Set();
  let changed = 0, removed = 0, shared = 0;

  tx(db, () => {
    for (const it of items) {
      seen.add(it.path);
      const ex = existing.get(it.path);
      if (!ex) {
        // the same video on two channels is one `items.path`; the row the other library owns stays its own
        if (owner.get(it.path)) { shared++; continue; }
        changed++;
        insItem.run(lib.id, kind, it.path, it.title, it.aired, it.runtime, gjson, it.artist || '');
        continue;
      }
      if (ex.title === it.title && ex.runtime === it.runtime && ex.aired === it.aired
        && (ex.artist || '') === (it.artist || '') && (ex.genres || '[]') === gjson) continue;
      changed++;
      updItem.run(it.title, it.runtime, it.aired, it.artist || '', gjson, ex.id);
    }
    for (const p of existing.keys()) if (!seen.has(p)) { delItem.run(p, lib.id); removed++; }
  });

  progress.files = (progress.files || 0) + items.length;
  progress.changed = (progress.changed || 0) + changed;
  if (removed) progress.removed = (progress.removed || 0) + removed;
  if (shared) console.log(`[youtube] "${lib.name}": ${shared} video(s) already belong to another library and were left there`);
  db.prepare('UPDATE libraries SET last_scan=? WHERE id=?').run(Date.now(), lib.id);
}

// ---------------------------------------------------------------- playing one video

const playCache = new Map(); // video id -> { at, url }
const FAIL_TTL = 10 * 1000;
const PLAY_TTL = 20 * 60 * 1000; // a resolved link lasts hours; a short cache makes a re-tune instant
/** A run of this video failed: do not trust the cached link, but do not re-resolve it more than once every few seconds. */
export const forgetYt = (ref) => playCache.set(videoId(ref), { at: Date.now(), url: null });

/**
 * What the resolves have cost: how many came back with nothing this server can read, the reason the last one
 * gave, and when. A music channel is nothing but `yt:` items, so a blocked or missing yt-dlp leaves every block
 * skipped and the channel airing its test card - the count is what Setup > Diagnostics reports, so the failure
 * has a name instead of a shrug. Per process, like the cache it counts.
 */
const resolveStat = { failed: 0, reason: null, at: 0 };
export const ytResolveStatus = () => ({ ...resolveStat });
/** The reason already logged for each video: a channel of videos YouTube will not serve must not repeat itself. */
const warned = new Map();

/** The last line yt-dlp left that says why it stopped, or an empty string when it said nothing. */
const whyLine = (err) => String(err || '').split('\n').map((s) => s.trim()).filter(Boolean).pop() || '';

/**
 * The stream URL to play one video from right now, or null when YouTube offers nothing this server can
 * read as one input.
 *
 * A programme is one ffmpeg input (`runContent`), so the ladder asks for a *combined* format under the
 * stream height and refuses an answer with two URLs: YouTube serves some videos only as separate video
 * and audio tracks, and playing the first line alone would air a picture with no sound.
 *
 * yt-dlp is an optional external binary, so the build on PATH can be older than the one the desktop app pins
 * and reject the whole call over a flag it has never heard of; that one answer is retried once without the
 * flag, because otherwise a single unsupported argument reads as "every YouTube and music video is broken".
 * A failure is logged once per video (not once per segment) and counted, so the reason survives the airing.
 * `fresh` is the broadcaster asking again behind a card it is already airing: the answer it cached a moment
 * ago is the one being retried, so the cache must not hand that same answer straight back.
 */
export async function resolveYt(ref, { exec = run, fresh = false, maxHeight = 1080 } = {}) {
  const id = videoId(ref);
  const hit = playCache.get(id);
  if (!fresh && hit && Date.now() - hit.at < (hit.url ? PLAY_TTL : FAIL_TTL)) return hit.url;
  const watch = `https://www.youtube.com/watch?v=${id}`;
  // A combined format first, since it is one input and one input is what most of the server expects. When the
  // video has none at the height asked for - many YouTube uploads above 720p are separate tracks only - the
  // ladder falls back to the pair, which the broadcaster plays as two inputs (`runContent`'s `[video, audio]`).
  // The height is the `maxYtHeight` setting; 1080 by default, and the combined fallback stays at 720.
  const args = (js) => ['-g', '--no-warnings', '--no-playlist', ...(js ? ['--js-runtimes', 'node'] : []),
    '-f', ytFormat(maxHeight), watch];
  let r = await exec(cfg.ytdlp, args(true), { timeout: 45000 });
  let dropped = false;
  if (/unrecognized arguments|no such option|unknown option/i.test(String(r.err || ''))) {
    dropped = true;
    r = await exec(cfg.ytdlp, args(false), { timeout: 45000 });
  }
  const urls = String(r.out || '').split('\n').map((s) => s.trim()).filter((s) => isUrl(s));
  // One URL is a combined format; two are the video and audio tracks of a pair the broadcaster plays as two
  // inputs. Either is an answer; nothing at all, or more than two, is a failure and is named.
  const found = r.code === 0 ? streamFrom(urls) : { url: null, urls: [] };
  const stream = found.url ?? null;
  const pair = !stream && found.urls.length === 2 ? found.urls : null;
  if (!stream && !pair) {
    const why = (r.code === 0
      ? (urls.length > 2 ? `${urls.length} stream URLs` : 'yt-dlp returned no stream URL')
      : (whyLine(r.err) || `yt-dlp exited with code ${r.code}`)) + (dropped ? ' (retried without --js-runtimes)' : '');
    if (warned.get(id) !== why) {
      warned.set(id, why);
      if (warned.size > 500) warned.delete(warned.keys().next().value);
      console.error(`[youtube] ${id} will not play: ${hideKeys(why)}`);
    }
    Object.assign(resolveStat, { failed: resolveStat.failed + 1, reason: hideKeys(why), at: Date.now() });
  }
  playCache.set(id, { at: Date.now(), url: stream, pair });
  if (playCache.size > 500) playCache.delete(playCache.keys().next().value);
  return stream || pair;
}

/** The URL ffmpeg should read for a stored item path: a file or media-server path as before, a `yt:` video resolved. */
export const playableFor = (db, stored, opts) => (isYtPath(stored) ? resolveYt(stored, opts) : Promise.resolve(resolveMedia(db, stored)));
