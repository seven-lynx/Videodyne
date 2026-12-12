// Optional per-channel logos, stored in <config>/logos/<channelId>.(png|jpg|webp)
import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.js';
import { markFor } from './networkart.js';

const EXTS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const dir = () => path.join(cfg.configDir, 'logos');

/** Where the per-channel logo files live; `src/logodl.js` keeps its index cache beside them. */
export function logoDir() { return dir(); }

export function logoFile(id) {
  for (const ext of Object.values(EXTS)) {
    const f = path.join(dir(), `${Number(id)}.${ext}`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

/**
 * The logo a channel actually wears: the file the owner uploaded, else the mark its brand ships
 * with (`src/networkart.js`), else null and the broadcaster falls back to the name. `logoFile`
 * stays what it was - the owner's file alone - because the logo download asks it whether a channel
 * still needs one, and a built-in mark must not answer that.
 */
export function logoFor(channel = {}) {
  return logoFile(channel.id) || markFor(channel);
}

/**
 * The channel's logo and whose it is: `{ logo, logoSource }` as `GET /api/channels` reports them, so
 * the Channels tab can offer Change and remove for an upload and only Replace for a brand's mark.
 */
export function logoFields(channel = {}) {
  const own = logoFile(channel.id);
  if (own) return { logo: true, logoSource: 'upload' };
  return markFor(channel) ? { logo: true, logoSource: 'builtin' } : { logo: false, logoSource: null };
}
export function removeLogo(id) {
  for (const ext of Object.values(EXTS)) fs.rmSync(path.join(dir(), `${Number(id)}.${ext}`), { force: true });
}
/** Returns false if the content type is not an accepted image. */
export function saveLogo(id, buf, contentType) {
  const ext = EXTS[String(contentType || '').split(';')[0].trim()];
  if (!ext || !buf?.length) return false;
  fs.mkdirSync(dir(), { recursive: true });
  const target = path.join(dir(), `${Number(id)}.${ext}`);
  const part = `${target}.part`;
  removeLogo(id);
  try {
    fs.writeFileSync(part, buf);
    fs.renameSync(part, target);
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
  return true;
}

/**
 * Save a logo fetched from a URL - the `tvg-logo` a playlist entry carries, or an address the owner
 * pasted. Nothing is hotlinked: the bytes become the same `<config>/logos` file an upload writes, so the
 * guide, the tuner's `tvg-logo` attribute and the on-screen bug keep working with no network. The read is
 * capped, because the address is chosen by whoever uses the app, not by us.
 */
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export async function saveLogoFromUrl(id, url, { doFetch = fetch } = {}) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return false;
  const r = await doFetch(u, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Videodyne' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} fetching the logo`);
  const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!EXTS[type]) throw new Error('that address is not a PNG, JPEG or WebP image');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_LOGO_BYTES) throw new Error('that image is larger than 2 MB');
  return saveLogo(id, buf, type);
}
