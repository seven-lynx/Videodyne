// One file from the shelf, served to the viewer who asked for it.
//
// `src/ondemand.js` answers *what* the library holds; this module answers *the bytes of one file*, and it
// is a separate file because the two read different things: the catalogue reads `items` and `shows` and
// never opens a media file, while this one opens exactly one and never builds a listing (plan OND, D6).
// It is also where the playback ladder lands, which is why `verdict()` lives here and not in the route.
//
// Three decisions are worth reading before the code:
//
//  1. **An unknown codec is never `direct`.** A probe fills the codec in late (`src/media.js`), so an item
//     can be asked to play before anyone knows what is in it. A wrong `direct` is a black screen with a
//     silent complaint; a wrong `transcode` costs one CPU core for one viewer. The asymmetry decides.
//  2. **A malformed `Range` is a 416, not a quiet 200.** A client that asks for bytes and receives the
//     whole file has been lied to, so `parseRange` never returns a range it cannot serve, and the route
//     answers the honest refusal. Only an absent header means "send it all".
//  3. **The file resolves inside its own library's root**, not inside the browse roots: a library is the
//     folder the owner declared, and the test is `safePath`'s (`src/server.js:327`) one level down. That
//     single test already refuses a `yt:`, `ms://` or `starter://` item, because `path.resolve` cannot
//     place one under a real root - which is why they answer 404 here rather than 500.
//
// The routes live in a register function for the reason `src/guide.js:45-50` gives: `server.js` listens at
// import, so a register function is the only shape a test can drive without binding a port.
import fs from 'node:fs';
import path from 'node:path';

// What a browser decodes with no help. Deliberately short: `hevc` and `av1` play in some clients and not
// in others, and a format that plays in half the browsers is the `transcode` case, not the `direct` one.
const BROWSER_CONTAINERS = new Set(['mp4', 'm4v', 'mov']);
const BROWSER_VIDEO = new Set(['h264']);
const BROWSER_AUDIO = new Set(['aac', 'mp3']);

const low = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/**
 * What the ladder should do with a file -> 'direct' | 'remux' | 'transcode'.
 *
 * `remux` is the middle case the whole ladder exists for: the streams are ones a browser plays and only
 * the container is wrong, so the bytes are copied into fragmented MP4 with no re-encode. A file with no
 * audio track at all is still decodable, so a missing `acodec` is not a reason to transcode; a missing
 * `vcodec` is, because nothing can play what it cannot name.
 */
export function verdict({ container, vcodec, acodec } = {}) {
  const v = low(vcodec), a = low(acodec), c = low(container);
  if (!BROWSER_VIDEO.has(v)) return 'transcode';
  if (a && !BROWSER_AUDIO.has(a)) return 'transcode';
  return BROWSER_CONTAINERS.has(c) ? 'direct' : 'remux';
}

/**
 * A `Range` header against a file's size -> { start, end }, or null for a range that cannot be served.
 *
 * `end` is inclusive, as HTTP and `fs.createReadStream` both mean it. A suffix range longer than the file
 * is the whole file rather than an error (RFC 9110 lets a server clamp), and a multi-range request is null
 * rather than a `multipart/byteranges` answer: one file, one range, and a client that wants two asks twice.
 */
export function parseRange(header, size) {
  const total = Number(size);
  if (!Number.isFinite(total) || total <= 0) return null; // an empty file has no bytes to name
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(String(header ?? ''));
  if (!m) return null; // another unit, or two ranges, or nothing
  const [, from, to] = m;
  if (!from && !to) return null; // "bytes=-" names no bytes

  if (!from) { // a suffix: the last N bytes, clamped to the file
    const n = Number(to);
    if (!Number.isFinite(n) || n <= 0) return null; // "bytes=-0" is nothing, not the whole file
    return { start: Math.max(0, total - n), end: total - 1 };
  }

  const start = Number(from);
  if (!Number.isFinite(start) || start >= total) return null; // past the end: 416, not a short read
  const end = to ? Math.min(Number(to), total - 1) : total - 1;
  if (!Number.isFinite(end) || end < start) return null; // "10-5" is not a range
  return { start, end };
}

// Enough for a browser to play a file inline: a `video/mp4` served as octet-stream is a download, which is
// the one thing this route must not be. Anything unlisted is octet-stream rather than a guess.
const TYPES = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', ts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  wav: 'audio/wav', m4b: 'audio/mp4', aac: 'audio/aac',
};

/** Inside `root`, by `safePath`'s rule: the folder itself, or something under it and not merely beside it. */
const inside = (root, real) => {
  const r = path.resolve(root);
  return real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
};

/**
 * The file behind an item id -> { real, size, type }, or null when there is nothing servable there.
 *
 * Null covers every way that happens and the route answers all of them as 404: no such item, an item whose
 * path is a `yt:`/`ms://` address or otherwise outside its library, a library whose root is gone, and a
 * file deleted since the scan. A caller behind the password does not get to tell those apart.
 */
function fileFor(db, id) {
  const n = Number(id);
  if (!Number.isInteger(n)) return null;
  const row = db.prepare(`SELECT i.path, l.path AS root FROM items i
    JOIN libraries l ON l.id=i.library_id WHERE i.id=?`).get(n);
  if (!row?.path || !row.root) return null;
  const real = path.resolve(row.path);
  if (!inside(row.root, real)) return null; // a stream address, or a path outside the shelf
  const st = fs.statSync(real, { throwIfNoEntry: false });
  if (!st?.isFile()) return null;
  return { real, size: st.size, type: TYPES[path.extname(real).slice(1).toLowerCase()] || 'application/octet-stream' };
}

/**
 * `GET /vod/:id/file` - the direct-play half of the ladder, and the only route here.
 *
 * This is A in D1's "A+B": the browser fetches the file itself and seeks with `Range`, so there is no
 * encoder and no session to count. B is `GET /vod/:id/stream`, which is O4. `/vod/` is in `PROTECTED`
 * (`src/auth.js:13`), so a password protects these bytes the moment it exists; a client that logs in with
 * `?key=` appends it to this URL itself, because unlike a playlist there is nothing here to rewrite.
 */
export function registerVod(app, db) {
  app.get('/vod/:id/file', (req, reply) => {
    const f = fileFor(db, req.params.id);
    if (!f) return reply.code(404).send({ error: 'no such file' });
    const range = req.headers.range;
    if (!range) {
      return reply.header('accept-ranges', 'bytes').type(f.type)
        .header('content-length', String(f.size)).send(fs.createReadStream(f.real));
    }
    const r = parseRange(range, f.size);
    if (!r) {
      return reply.code(416).header('accept-ranges', 'bytes')
        .header('content-range', `bytes */${f.size}`).send({ error: 'range not satisfiable' });
    }
    return reply.code(206).header('accept-ranges', 'bytes').type(f.type)
      .header('content-range', `bytes ${r.start}-${r.end}/${f.size}`)
      .header('content-length', String(r.end - r.start + 1))
      .send(fs.createReadStream(f.real, { start: r.start, end: r.end }));
  });
}
