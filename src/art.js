// Poster and cover art: the scanned original, or a cached resized JPEG for a tile.
//
// The original file is streamed when no width is asked for. `?w=<n>` takes one of the closed tile
// widths below and answers a JPEG rendered once with ffmpeg into
// `<config>/covers/thumbs/<id>-<n>.jpg`, then reused until the source file's mtime changes. A
// failed resize falls back to the original rather than turning a working poster into a 404.
//
// The reply is a function rather than a route registration for the reason src/guide.js gives:
// server.js listens at import, so the handler is the shape a test can drive without binding a port.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cfg } from './config.js';

/** The widths a tile may ask for. Anything else is ignored and the original is served. */
export const ART_WIDTHS = Object.freeze([240, 480]);

/** How long a browser may cache a thumbnail; its ETag revalidates a changed source. */
export const THUMB_MAX_AGE = 7 * 24 * 60 * 60;

const RESIZE_TIMEOUT_MS = 15000;
const inflight = new Map();

// A poster a pack names by URL (`https://archive.org/services/img/<id>`) is copied here once, so the tile
// costs the network on its first view and nothing after it. The cap and the timeout are the two ways a
// remote server can hold a tile hostage; both end in a 404 rather than a hung request or a 500.
const REMOTE_DIR = 'remote';
const REMOTE_TIMEOUT_MS = 10000;
const REMOTE_MAX_BYTES = 4 * 1024 * 1024;
/** A poster a row may carry instead of a path. */
export const isRemoteArt = (p) => /^https?:\/\//i.test(String(p || ''));

/** The content type an original poster file is served with. */
export function artType(file) {
  return `image/${path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg')}`;
}

/** The ffmpeg arguments for one thumbnail: one frame, requested width, even height. */
export function thumbArgs(src, width, out) {
  return ['-nostdin', '-v', 'error', '-y', '-i', src, '-an', '-map', '0:v:0?',
    '-frames:v', '1', '-vf', `scale=${width}:-2:flags=lanczos`, '-q:v', '3', out];
}

function spawnThumb({ src, width, out, ffmpeg = cfg.ffmpeg, timeout = RESIZE_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    let settled = false;
    let child;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok) { try { child?.kill('SIGKILL'); } catch { /* already gone */ } }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeout);
    try {
      child = spawn(ffmpeg, thumbArgs(src, width, out), { stdio: 'ignore', windowsHide: true });
    } catch {
      finish(false);
      return;
    }
    child.on('error', () => finish(false));
    child.on('close', (code) => finish(code === 0));
  });
}

function posterOf(db, id) {
  const r = db.prepare('SELECT i.id AS iid, i.poster, s.poster AS sp FROM items i LEFT JOIN shows s ON s.id=i.show_id WHERE i.id=?').get(id);
  const named = [r?.poster, r?.sp].filter(Boolean);
  const file = named.find((p) => !isRemoteArt(p) && fs.existsSync(p));
  if (file) return { id: r.iid, file };
  const url = named.find(isRemoteArt);
  return url ? { id: r.iid, url } : null;
}

/**
 * The image a URL poster names, copied into `covers/remote/<id>.<ext>` on first sight and answered from
 * there afterwards. `null` when the far side refuses, answers nothing, or answers something too big: a
 * tile with no picture is a client's own fallback, while a 500 is the server claiming it broke.
 *
 * The extension is read from the response, because archive.org answers a JPEG for most items and a PNG
 * for the ones whose thumbnail it generated; the two cached names are tried before any request is made.
 */
async function remoteArt({ id, url }, { dir, fetchImpl = fetch, timeout = REMOTE_TIMEOUT_MS }) {
  const cached = ['.jpg', '.png', '.webp', '.gif'].map((ext) => path.join(dir, `${id}${ext}`))
    .find((f) => { try { return fs.statSync(f).size > 0; } catch { return false; } });
  if (cached) return cached;
  const key = `remote:${path.join(dir, String(id))}`;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    let res;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(timeout), redirect: 'follow' });
    } catch { return null; }
    if (!res?.ok) return null;
    const type = String(res.headers?.get?.('content-type') || '').toLowerCase();
    const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : type.includes('gif') ? '.gif' : '.jpg';
    let bytes;
    try { bytes = Buffer.from(await res.arrayBuffer()); } catch { return null; }
    if (!bytes.length || bytes.length > REMOTE_MAX_BYTES) return null;
    const target = path.join(dir, `${id}${ext}`);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, target);
    } catch {
      try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to remove */ }
      return null;
    }
    return target;
  })();
  inflight.set(key, job);
  try { return await job; } finally { inflight.delete(key); }
}

async function thumbnail(id, width, src, { thumbs, render }) {
  const target = path.join(thumbs, `${id}-${width}.jpg`);
  let srcMtime;
  try { srcMtime = fs.statSync(src).mtimeMs; } catch { return null; }
  const hit = { file: target, srcMtime };
  try {
    const t = fs.statSync(target);
    if (t.size > 0 && t.mtimeMs >= srcMtime) return hit;
  } catch { /* missing: render it */ }
  if (inflight.has(target)) return inflight.get(target);
  const job = (async () => {
    try { fs.mkdirSync(thumbs, { recursive: true }); } catch { return null; }
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp.jpg`;
    let ok = false;
    try { ok = await render({ src, width, out: tmp }); } catch { ok = false; }
    if (ok) {
      try { const t = fs.statSync(tmp); ok = t.size > 0; } catch { ok = false; }
    }
    if (!ok) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to remove */ }
      return null;
    }
    try { fs.renameSync(tmp, target); } catch {
      try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to remove */ }
      return null;
    }
    return hit;
  })();
  inflight.set(target, job);
  try { return await job; } finally { inflight.delete(target); }
}

/**
 * Answer `GET /api/art/:id`. `render` and `configDir` are injected so tests can prove the cache
 * without a real ffmpeg or the live config directory; `fetchImpl` for the same reason, so a URL poster
 * is proved without a network.
 */
export async function artReply(req, reply, db, { configDir = cfg.configDir, render = spawnThumb, fetchImpl } = {}) {
  const thumbs = path.join(configDir, 'covers', 'thumbs');
  let art = posterOf(db, req.params.id);
  if (!art) return reply.code(404).send();
  if (art.url) {
    const file = await remoteArt(art, { dir: path.join(configDir, 'covers', REMOTE_DIR), fetchImpl });
    if (!file) return reply.code(404).send();
    art = { id: art.id, file };
  }
  const width = Number(req.query?.w);
  if (ART_WIDTHS.includes(width)) {
    const thumb = await thumbnail(art.id, width, art.file, { thumbs, render });
    if (thumb) {
      try {
        // The ETag names the *source* the thumbnail was cut from, not the thumbnail's own mtime: two renders
        // of one source inside the same millisecond would otherwise answer an identical ETag for different
        // bytes, and a client holding the first would keep the old picture for ever.
        const t = fs.statSync(thumb.file);
        const etag = `"${art.id}-${width}-${Math.round(thumb.srcMtime)}-${t.size}"`;
        const headers = {
          ETag: etag,
          'Cache-Control': `public, max-age=${THUMB_MAX_AGE}`,
        };
        const seen = String(req.headers['if-none-match'] || '').split(',').map((s) => s.trim());
        if (seen.includes(etag)) return reply.code(304).headers(headers).send();
        return reply.headers(headers).type('image/jpeg').send(fs.createReadStream(thumb.file));
      } catch { /* fall back to the original below */ }
    }
  }
  return reply.header('Cache-Control', 'public, max-age=86400').type(artType(art.file)).send(fs.createReadStream(art.file));
}
