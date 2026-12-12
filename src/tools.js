// Installing an optional binary from the page that warns about it. A missing Piper, yt-dlp, ffmpeg
// or caption font costs exactly one feature (docs/ENVIRONMENT.md, "Optional binaries"), so the
// warning that names it carries the button that fetches it: a pinned archive, hash-checked before a
// single byte is unpacked, into the config folder - the one place that survives a container
// recreate (`Dockerfile:47`).
//
// The shape is `desktop/ffmpeg.js`'s on purpose: that file already solves this download, so this is
// the same pins, the same constant-time digest, the same `tar -xf`. `desktop/` is not shipped
// (`Dockerfile:36-38`), which is why the two copies exist and `test/tools-install.test.js` asserts
// they agree.
//
// Nothing optional is spawned or imported here: a missing binary is still discovered by the feature
// that needed it, never at boot, and this module only ever answers a button a person pressed.
//
// Everything that touches the machine is injectable (`fetchImpl`, `tarImpl`, `exists`, `mkdir`,
// `writeFile`, `rm`, `chmod`), so the suite downloads nothing and binds no port.
import { createHash, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, binFound } from './config.js';

const DOWNLOAD_TIMEOUT = 900000; // 15 minutes: ffmpeg is 188 MB on a slow line
const exe = (name, platform) => name + (platform === 'win32' ? '.exe' : '');

/**
 * One immutable tag per tool, and a digest per platform - never `latest` (the container takes the same
 * kind of row from `packaging/versions.json`, at `Dockerfile:14-19`, and R9 fails a fetch that floats: a
 * digest is the only thing that makes a download safe to run).
 *
 *  - piper `2023.11.14-2` publishes no checksums file, so its three digests were measured here on
 *    2026-12-01 by downloading each archive and hashing it with `Get-FileHash -Algorithm SHA256`.
 *    Moving a piper pin means measuring all three again.
 *  - yt-dlp `2026.11.23` publishes `SHA2-256SUMS`; these are that file's lines, verbatim.
 *  - ffmpeg is the pair `desktop/ffmpeg.js:21-30` pins, digests included.
 *  - the font is DejaVu's own `2.37` release; `single` is the one file worth keeping inside it.
 */
export const PINS = {
  piper: {
    tag: '2023.11.14-2',
    base: 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2',
    targets: {
      'win32-x64': { archive: 'piper_windows_amd64.zip', sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', mb: 21 },
      'linux-x64': { archive: 'piper_linux_x86_64.tar.gz', sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', mb: 25 },
      'linux-arm64': { archive: 'piper_linux_aarch64.tar.gz', sha256: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb', mb: 25 },
    },
  },
  ytdlp: {
    tag: '2026.11.23',
    base: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23',
    targets: {
      'win32-x64': { archive: 'yt-dlp.exe', sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c', mb: 23 },
      'linux-x64': { archive: 'yt-dlp_linux', sha256: '249ddb058234276bc449b9cd9492aad9f133bda5923c61a9e39983ae114ef17d', mb: 39 },
      'linux-arm64': { archive: 'yt-dlp_linux_aarch64', sha256: 'fb847a2e4a9ddc8cf5fcfb4bb7f42ba8969ecf72068def0278074f9d300bd13c', mb: 39 },
    },
  },
  ffmpeg: {
    tag: 'autobuild-2026-11-28-13-45',
    base: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-28-13-45',
    targets: {
      'win32-x64': { archive: 'ffmpeg-n8.1.3-1004-g8524289d26-win64-gpl-8.1.zip', sha256: '0e0d8bf362390c7cb997979d8826131abc9b6f98bb7cf4ae579db417fa074139', mb: 188 },
      'linux-x64': { archive: 'ffmpeg-n8.1.3-1004-g8524289d26-linux64-gpl-8.1.tar.xz', sha256: '5c97758c6de152d80615d47410c8d785f0a0e4f7b7bca8b994d71e471cd14666', mb: 60 },
    },
  },
  font: {
    tag: 'version_2_37',
    base: 'https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37',
    single: 'dejavu-fonts-ttf-2.37/ttf/DejaVuSans-Bold.ttf',
    targets: {
      'win32-x64': { archive: 'dejavu-fonts-ttf-2.37.tar.bz2', sha256: 'fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7', mb: 5 },
      'linux-x64': { archive: 'dejavu-fonts-ttf-2.37.tar.bz2', sha256: 'fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7', mb: 5 },
      'linux-arm64': { archive: 'dejavu-fonts-ttf-2.37.tar.bz2', sha256: 'fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7', mb: 5 },
    },
  },
};

/**
 * What each tool is called on the two pages, what a missing one costs, and where an install lands.
 * `under` is the `cfg` key `adopt()` re-points; `dir` is under the config folder on every platform,
 * so an install survives a container recreate.
 */
export const TOOLS = {
  // piper's archive carries its own `piper/` top dir, so it unpacks into the config folder and lands
  // at `<config>/piper/piper(.exe)` - which is already `cfg.piperBin` on Windows (`config.js:58`) and
  // keeps `cwd: path.dirname(...)` pointing at the `espeak-ng-data` beside it (`tts.js:124`).
  piper: { label: 'Piper', why: 'announcements are skipped', dir: (d) => d.configDir, file: (p) => path.join('piper', exe('piper', p)), under: 'piperBin' },
  // the yt-dlp release asset *is* the binary: there is nothing to unpack (`plain`).
  ytdlp: { label: 'yt-dlp', why: 'adverts and music videos cannot download', dir: (d) => d.binDir, file: (p) => exe('yt-dlp', p), plain: true, under: 'ytdlp' },
  ffmpeg: { label: 'ffmpeg', why: 'nothing can play', dir: (d) => d.ffmpegDir, file: (p) => exe('ffmpeg', p), under: 'ffmpeg' },
  font: { label: 'font', why: 'idents and captions lose their text', dir: (d) => d.fontDir, file: () => 'DejaVuSans-Bold.ttf', under: 'fontFile' },
};

/**
 * The four directories an install lands in, from `cfg` or from a caller's own `configDir`: the suite
 * hands in a temp dir and gets the same four derived from it, so no install test has to create `/config`
 * to prove one. `cfg.*Dir` is what production reads, one name per tool (`src/config.js`).
 */
function dirsOf(o = {}) {
  const configDir = o.configDir || cfg.configDir;
  if (o.configDir) {
    return { configDir, binDir: path.join(configDir, 'bin'), ffmpegDir: path.join(configDir, 'ffmpeg'), fontDir: path.join(configDir, 'fonts') };
  }
  return { configDir, binDir: cfg.binDir, ffmpegDir: cfg.ffmpegDir, fontDir: cfg.fontDir };
}


/** The pinned build for this machine, or null where there is none (ffmpeg publishes no Linux arm64 asset). */
export function pin(id, platform = process.platform, arch = process.arch) {
  const tool = PINS[id];
  const found = tool?.targets?.[`${platform}-${arch}`];
  return found ? { ...found, url: `${tool.base}/${found.archive}`, tag: tool.tag, single: tool.single || null } : null;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Does `buf` hash to `want`? Compared in constant time, and anything that is not hex of the right
 * length is a miss rather than an exception: a pin that cannot be compared must refuse, not crash
 * the page a person pressed.
 */
export function verifyHash(buf, want) {
  const got = Buffer.from(sha256(buf), 'hex');
  const pinned = Buffer.from(String(want || ''), 'hex');
  if (pinned.length !== got.length) return false;
  return timingSafeEqual(got, pinned);
}

/** The pair inside `dir`, either flat or one archive-top-level down (`<name>/bin/ffmpeg`). */
export function locate(dir, o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const readdir = o.readdir || ((p) => { try { return fs.readdirSync(p); } catch { return []; } });
  const want = [exe('ffmpeg', platform), exe('ffprobe', platform)];
  const roots = [dir, ...readdir(dir).map((name) => path.join(dir, name))];
  for (const root of roots) {
    for (const bin of [path.join(root, 'bin'), root]) {
      if (want.every((name) => exists(path.join(bin, name)))) {
        return { ffmpeg: path.join(bin, want[0]), ffprobe: path.join(bin, want[1]) };
      }
    }
  }
  return null;
}

/** Where this tool's install would sit, and the file that proves it landed. */
export function find(id, dir, o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const tool = TOOLS[id];
  if (!tool) return null;
  if (id === 'ffmpeg') {
    const hit = locate(dir, { platform, exists, readdir: o.readdir });
    return hit ? hit.ffmpeg : null;
  }
  const file = path.join(dir, tool.file(platform));
  return exists(file) ? file : null;
}

const installing = new Set();
const installErrors = new Map();

/**
 * Can the server use this tool *right now*? The same question `ttsStatus()` and the Diagnostics rows
 * ask, answered from `cfg` rather than from the disk, so an install other than ours (a PATH hit, an
 * env var, the image's own copy) counts too.
 */
export function running(id, o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const probe = (bin) => binFound(bin, { platform, exists, pathEnv: o.pathEnv });
  if (id === 'ffmpeg') return probe(cfg.ffmpeg) && probe(cfg.ffprobe);
  if (id === 'font') return !!cfg.fontFile && exists(cfg.fontFile);
  const tool = TOOLS[id];
  return !!tool && probe(cfg[tool.under]);
}

/**
 * Download, verify, unpack one tool into the config folder. Throws with a line the log can carry
 * when the download, the digest or the archive is wrong - the caller turns that into an `error` on
 * the row that offered the button, never into a failed boot.
 */
export async function install(id, o = {}) {
  const platform = o.platform || process.platform;
  const arch = o.arch || process.arch;
  const tool = TOOLS[id];
  if (!tool) throw new Error(`unknown tool: ${id}`);
  const pinned = o.pin !== undefined ? o.pin : pin(id, platform, arch);
  if (!pinned) throw new Error(`${tool.label} has no pinned build for ${platform}-${arch}`);
  if (installing.has(id)) throw new Error('already installing');
  const exists = o.exists || fs.existsSync;
  const mkdir = o.mkdir || ((p) => fs.mkdirSync(p, { recursive: true }));
  const writeFile = o.writeFile || fs.writeFileSync;
  const rm = o.rm || ((p) => fs.rmSync(p, { force: true, recursive: true }));
  const chmod = o.chmod || ((p) => fs.chmodSync(p, 0o755));
  const fetchImpl = o.fetchImpl || fetch;
  const tarImpl = o.tarImpl || ((archive, into) => new Promise((resolve, reject) => {
    execFile('tar', ['-xf', archive, '-C', into], (err) => (err ? reject(err) : resolve()));
  }));
  const dir = tool.dir(dirsOf(o));
  const staged = path.join(dir, pinned.archive);
  installing.add(id);
  installErrors.delete(id);
  try {
    const answered = await fetchImpl(pinned.url, { redirect: 'follow', signal: AbortSignal.timeout(o.timeout ?? DOWNLOAD_TIMEOUT) });
    if (!answered.ok) throw new Error(`the ${tool.label} download answered HTTP ${answered.status}`);
    const buf = Buffer.from(await answered.arrayBuffer());
    // Before a byte reaches the disk: an archive that does not match its pin is never unpacked, so a
    // replaced or intercepted upload cannot become a process this server runs.
    if (!verifyHash(buf, pinned.sha256)) throw new Error(`${pinned.archive} is not the build this app pins (sha256 mismatch), so it was not unpacked`);
    mkdir(dir);
    writeFile(staged, buf);
    if (tool.plain) {
      // The asset is the binary itself (yt-dlp): nothing to unpack, just put it where we look for it. On
      // Windows the release asset and the name we look for are both `yt-dlp.exe`, so the staged copy is
      // already the answer - moving it onto itself and then removing "the archive" would delete the
      // binary the digest just approved (found by `test/tools-routes.test.js`).
      const target = path.join(dir, tool.file(platform));
      if (target !== staged) fs.renameSync(staged, target);
    } else {
      await tarImpl(staged, dir);
      rm(staged);
    }
    if (pinned.single) {
      // One file is worth keeping out of a whole font family: lift it to `dir`, drop the tree.
      const inside = path.join(dir, pinned.single);
      if (!exists(inside)) throw new Error(`${pinned.archive} unpacked without ${pinned.single}`);
      fs.renameSync(inside, path.join(dir, path.basename(pinned.single)));
      rm(path.join(dir, pinned.single.split('/')[0]));
    }
    const file = find(id, dir, { platform, exists, readdir: o.readdir });
    if (!file) throw new Error(`${pinned.archive} unpacked without ${tool.file(platform)}`);
    // tar keeps the mode inside the archive; a filesystem that drops it needs the binary runnable again
    if (platform !== 'win32') { try { chmod(file); } catch { /* read-only mount: the mode is already right */ } }
    return { file, pin: pinned };
  } catch (e) {
    rm(staged);
    installErrors.set(id, e.message);
    throw e;
  } finally { installing.delete(id); }
}

/** What the two pages render: one row per tool, before and during an install. */
export function status(o = {}) {
  const out = {};
  for (const [id, tool] of Object.entries(TOOLS)) {
    const pinned = pin(id, o.platform || process.platform, o.arch || process.arch);
    const installed = running(id, o);
    out[id] = {
      id, label: tool.label, why: tool.why, installed,
      installable: !installed && !!pinned,
      installing: installing.has(id),
      error: installErrors.get(id) || '',
      mb: pinned ? pinned.mb : 0,
      tag: pinned ? pinned.tag : null,
    };
  }
  return out;
}

/**
 * Point `cfg` at whatever an earlier run (or the install just finished) left on disk. This is the
 * whole integration: 16 `cfg.ffmpeg` readers, 9 `cfg.ytdlp` and 21 `cfg.fontFile` already read the
 * object, and `src/server.js:60-64` re-points `cfg.height` the same way. A value that still resolves
 * is never overruled - an owner who set `FFMPEG_PATH` keeps it. Returns the ids it moved.
 */
export function adopt(o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const dirs = dirsOf(o);
  const probe = (bin) => binFound(bin, { platform, exists, pathEnv: o.pathEnv });
  const at = (id) => find(id, TOOLS[id].dir(dirs), { platform, exists, readdir: o.readdir });
  const adopted = [];
  if (!probe(cfg.piperBin)) { const hit = at('piper'); if (hit) { cfg.piperBin = hit; adopted.push('piper'); } }
  if (!probe(cfg.ytdlp)) { const hit = at('ytdlp'); if (hit) { cfg.ytdlp = hit; adopted.push('ytdlp'); } }
  if (!(probe(cfg.ffmpeg) && probe(cfg.ffprobe))) {
    const pair = locate(TOOLS.ffmpeg.dir(dirs), { platform, exists, readdir: o.readdir });
    if (pair) { cfg.ffmpeg = pair.ffmpeg; cfg.ffprobe = pair.ffprobe; adopted.push('ffmpeg'); }
  }
  if (!(cfg.fontFile && exists(cfg.fontFile))) { const hit = at('font'); if (hit) { cfg.fontFile = hit; adopted.push('font'); } }
  return adopted;
}

/**
 * The two routes a warning turns into a press: what each optional tool costs and what this machine has,
 * then the one request that fetches it. Every refusal is decided here rather than at the button, so a
 * page cannot offer a press the server would decline - the rule `GET /api/channels/:id/airing` already
 * follows for Skip Ads (`docs/API.md`).
 *
 * A route that downloads and then runs a third-party binary is bounded on purpose (the plan's Q1): the
 * four names are an allowlist, neither the URL nor the digest ever comes from the request, the write
 * stays inside the config folder, and `/api/*` is already behind the password/key hook (`src/auth.js:13`).
 *
 * `after` is the seam the server fills in - an ffmpeg install re-probes the filters so the next piece
 * starts on the pair just fetched - and the suite proves the call without a GPU, a network or a shell.
 */
export function registerTools(app, o = {}) {
  const deps = { ...o };
  app.get('/api/tools', () => status(deps));
  app.post('/api/tools/:id/install', async (req, reply) => {
    const id = String(req.params.id || '');
    const tool = TOOLS[id];
    if (!tool) return reply.code(404).send({ error: `no such tool: ${id}` });
    if (running(id, deps)) {
      // Where the installer would have put it, or null for a copy on PATH or named in an env var: the
      // answer says the feature works, not that this route made it work.
      const file = find(id, tool.dir(dirsOf(deps)), deps);
      return reply.code(409).send({ error: `${tool.label} already resolves, so there is nothing to fetch`, path: file });
    }
    if (!pin(id, deps.platform || process.platform, deps.arch || process.arch)) {
      return reply.code(501).send({ error: `${tool.label} has no pinned build for this platform - install it with your package manager` });
    }
    // The answer is the press, not the download: ffmpeg is 188 MB and takes minutes, and the row that
    // offered the button re-renders from `GET /api/tools` while it runs (the `moreVoices` pattern).
    install(id, deps)
      .then(async () => { adopt(deps); await deps.after?.(id); })
      .catch((e) => console.error(`${tool.label} install failed: ${e.message}`));
    return { started: true };
  });
}

