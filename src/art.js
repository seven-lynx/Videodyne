// Poster and cover art: the scanned original, or a cached resized JPEG for a tile.
//
// The original file is streamed when no width is asked for. `?w=<n>` takes one of the closed tile
// widths below and answers a JPEG rendered once with ffmpeg into
// `<config>/covers/thumbs/<id>-<n>.jpg`, then reused until the source file's mtime changes. A
// failed resize falls back to the original rather than turning a working poster into a 404.
//
// The routes live in a register function for the reason src/guide.js gives: server.js listens at
// import, so a register function is the only shape a test can drive without binding a port.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { cfg } from './config.js';

/** The widths a tile may ask for. Anything else is ignored and the original is served. */
export const ART_WIDTHS = Object.freeze([240, 480]);

/** How long a browser may cache a thumbnail; its ETag revalidates a changed source. */
export const THUMB_MAX_AGE = 7 * 24 * 60 * 60;

const RESIZE_TIMEOUT_MS = 15000;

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
  const file = [r?.poster, r?.sp].find((p) => p && fs.existsSync(p)) || null;
  return file ? { id: r.iid, file } : null;
}

/**
 * Register `GET /api/art/:id`. `render` and `configDir` are injected so tests can prove the cache
 * without a real ffmpeg or the live config directory.
 */
export function registerArt(app, db, { configDir = cfg.configDir, render = spawnThumb } = {}) {
  const thumbs = path.join(configDir, 'covers', 'thumbs');
  const inflight = new Map();

  async function thumbnail(id, width, src) {
    const target = path.join(thumbs, `${id}-${width}.jpg`);
    let srcMtime;
    try { srcMtime = fs.statSync(src).mtimeMs; } catch { return null; }
    try {
      const t = fs.statSync(target);
      if (t.size > 0 && t.mtimeMs >= srcMtime) return target;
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
      return target;
    })();
    inflight.set(target, job);
    try { return await job; } finally { inflight.delete(target); }
  }

  app.get('/api/art/:id', async (req, reply) => {
    const art = posterOf(db, req.params.id);
    if (!art) return reply.code(404).send();
    const width = Number(req.query?.w);
    if (ART_WIDTHS.includes(width)) {
      const target = await thumbnail(art.id, width, art.file);
      if (target) {
        try {
          const t = fs.statSync(target);
          const etag = `"${art.id}-${width}-${Math.round(t.mtimeMs)}-${t.size}"`;
          const headers = {
            ETag: etag,
            'Cache-Control': `public, max-age=${THUMB_MAX_AGE}`,
          };
          const seen = String(req.headers['if-none-match'] || '').split(',').map((s) => s.trim());
          if (seen.includes(etag)) return reply.code(304).headers(headers).send();
          return reply.headers(headers).type('image/jpeg').send(fs.createReadStream(target));
        } catch { /* fall back to the original below */ }
      }
    }
    return reply.header('Cache-Control', 'public, max-age=86400').type(artType(art.file)).send(fs.createReadStream(art.file));
  });
}
