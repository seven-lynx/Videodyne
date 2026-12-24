// The encoder pair, resolved at run time and never bundled into the app itself (ruling 12, PLAN.md §6,
// 2026-11-29). A first run takes `FFMPEG_PATH`/`FFPROBE_PATH` from the shell, then the pair already
// fetched into the profile, then the one the Windows setup placed in `<resources>\bin` (DEPI, 2026-12-02),
// then whatever `ffmpeg`/`ffprobe` the machine has on PATH, and only then downloads the pinned build into
// the profile - hash-checked against the digest its publisher lists, before a single byte is extracted or
// run. A failed download is a missing binary, not a failed launch: the server degrades exactly as it does
// when `ffmpeg` is simply absent (docs/ENVIRONMENT.md, "Optional binaries").
//
// This file requires no `electron`, so test/ drives every rule here with a fake fetch, a fake `tar`, a fake
// filesystem and no download - the seam desktop/embedded.js and desktop/wizard/rules.js established.
const { createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

// One dated auto-build tag, and only a month-end one: FFmpeg-Builds prunes its daily tags after about a
// week (the 2026-11-28 build answered 404 on 2026-12-23) and keeps each month's last snapshot, so a pin
// here stays reachable. The GPL build is the one the encoder needs (libx264), and the digests are the ones
// that tag's own checksums.sha256 lists. Moving a pin is a new tag, a new archive name and a new digest together.
const TAG = 'autobuild-2026-11-30-12-45';
const BASE = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${TAG}`;
const PINS = {
  'win32-x64': {
    archive: 'ffmpeg-n8.1.3-1018-g945159fc5b-win64-gpl-8.1.zip',
    sha256: '69f58130894c67902d03a475cc3faec8ed621118f803b32a954d430035762264',
    size: 197534738, // the archive's own Content-Length at pin time: the installer tells a user what Full costs
  },
  'linux-x64': {
    archive: 'ffmpeg-n8.1.3-1018-g945159fc5b-linux64-gpl-8.1.tar.xz',
    sha256: '3bd3f0fbc19de29dc1ab395ca8539cd4f202d6a95be6a7ff7a8e2ddb966f92da',
  },
};
const DOWNLOAD_TIMEOUT = 900000; // 15 minutes: a first run on a slow line still finishes

const exeName = (name, platform) => name + (platform === 'win32' ? '.exe' : '');

/** The pinned build for this machine, or null where there is none (Linux arm64 is not an asset of that tag). */
function pin(platform = process.platform, arch = process.arch) {
  const found = PINS[`${platform}-${arch}`];
  return found ? { ...found, url: `${BASE}/${found.archive}` } : null;
}

/** Lowercase hex, the spelling every publisher writes. */
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Does `buf` hash to `want`? Compared in constant time, and anything that is not hex of the right length is
 *  a miss rather than an exception - a truncated pin must refuse, not crash the launch. */
function verifyHash(buf, want) {
  const got = Buffer.from(sha256(buf), 'hex');
  const pinned = Buffer.from(String(want || ''), 'hex');
  if (pinned.length !== got.length) return false;
  return timingSafeEqual(got, pinned);
}

/**
 * Is `bin` on PATH? A copy of `src/config.js:82-92`, because that module is ESM and this one is CJS; the
 * suite asserts the two answer the same for the same inputs (test/desktop-ffmpeg.test.js), so the copy
 * cannot quietly drift. No spawn: the banner of a first run must not wait for a binary.
 */
function onPath(bin, o = {}) {
  if (!bin) return false;
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const pathEnv = o.pathEnv ?? process.env.PATH ?? '';
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (p.isAbsolute(bin) || /[\\/]/.test(bin)) return exists(bin);
  const exts = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  const dirs = pathEnv.split(platform === 'win32' ? ';' : ':').filter(Boolean);
  return dirs.some((dir) => exts.some((ext) => exists(p.join(dir, bin + ext))));
}

/**
 * Where this machine's pair should come from: `env`, `profile`, `path`, `fetch` or `none`, with the paths
 * for the first two. `ffmpeg`/`ffprobe` are empty for `path` and `none` on purpose - the server already
 * defaults to the bare names (src/config.js:108-109), so leaving an empty value in place is the same answer.
 */
function plan(o = {}) {
  const env = o.env || process.env;
  const platform = o.platform || process.platform;
  const arch = o.arch || process.arch;
  const exists = o.exists || fs.existsSync;
  const onPathHere = (bin) => onPath(bin, { platform, exists, pathEnv: o.pathEnv });
  // both halves, or the pair is resolved some other way: a viewer who moved one binary is not overruled
  if (env.FFMPEG_PATH && env.FFPROBE_PATH && exists(env.FFMPEG_PATH) && exists(env.FFPROBE_PATH)) {
    return { source: 'env', ffmpeg: env.FFMPEG_PATH, ffprobe: env.FFPROBE_PATH, pin: null };
  }
  // the pair a previous run downloaded sits in `<profile>/ffmpeg/`, flat or under the archive's own top dir
  const kept = o.profileDir ? locate(path.join(o.profileDir, 'ffmpeg'), { platform, exists, readdir: o.readdir }) : null;
  if (kept) return { source: 'profile', ...kept, pin: null };
  // what the Windows setup put there (`resources\bin`, DEPI) - ahead of PATH, so a 2019 ffmpeg on the
  // machine cannot shadow the build the user chose at install time
  const placed = o.resourcesDir ? locate(path.join(o.resourcesDir, 'bin'), { platform, exists, readdir: o.readdir }) : null;
  if (placed) return { source: 'resources', ...placed, pin: null };
  if (onPathHere('ffmpeg') && onPathHere('ffprobe')) return { source: 'path', ffmpeg: '', ffprobe: '', pin: null };
  const pinned = o.pin !== undefined ? o.pin : pin(platform, arch);
  return { source: pinned ? 'fetch' : 'none', ffmpeg: '', ffprobe: '', pin: pinned };
}

/** The pair inside `dir`, either flat or one archive-top-level down (`<name>/bin/ffmpeg`). */
function locate(dir, o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const readdir = o.readdir || ((p) => { try { return fs.readdirSync(p); } catch { return []; } });
  const want = [exeName('ffmpeg', platform), exeName('ffprobe', platform)];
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

/**
 * Resolve the pair, downloading and unpacking the pin when nothing local answers. Everything that touches
 * the machine is injectable (fetchImpl, tarImpl, exists, readdir, mkdir, writeFile, rm, chmod), so the tests
 * cover a download, a mismatch and a second run without network access. Throws with a line the log can carry
 * when the download, the digest or the archive is wrong; the caller turns that into a missing binary.
 */
async function ensure(o = {}) {
  const platform = o.platform || process.platform;
  const step = plan(o);
  if (step.source !== 'fetch') return step;
  const exists = o.exists || fs.existsSync;
  const mkdir = o.mkdir || ((p) => fs.mkdirSync(p, { recursive: true }));
  const writeFile = o.writeFile || fs.writeFileSync;
  const rm = o.rm || ((p) => fs.rmSync(p, { force: true }));
  const chmod = o.chmod || ((p) => fs.chmodSync(p, 0o755));
  const fetchImpl = o.fetchImpl || fetch;
  const tarImpl = o.tarImpl || ((archive, into) => new Promise((resolve, reject) => {
    execFile('tar', ['-xf', archive, '-C', into], (err) => (err ? reject(err) : resolve()));
  }));
  const dir = path.join(o.profileDir, 'ffmpeg');
  const archive = path.join(dir, step.pin.archive);
  const answered = await fetchImpl(step.pin.url, {
    redirect: 'follow', signal: AbortSignal.timeout(o.timeout ?? DOWNLOAD_TIMEOUT),
  });
  if (!answered.ok) throw new Error(`the encoder download answered HTTP ${answered.status}`);
  const buf = Buffer.from(await answered.arrayBuffer());
  if (!verifyHash(buf, step.pin.sha256)) {
    throw new Error(`${step.pin.archive} is not the build this app pins (sha256 mismatch), so it was not unpacked`);
  }
  mkdir(dir);
  writeFile(archive, buf);
  await tarImpl(archive, dir);
  const found = locate(dir, { platform, exists, readdir: o.readdir });
  if (!found) {
    throw new Error(`${step.pin.archive} unpacked without ${exeName('ffmpeg', platform)} beside ${exeName('ffprobe', platform)}`);
  }
  rm(archive);
  // tar keeps the mode inside the archive; a filesystem that drops it needs the pair runnable again
  if (platform !== 'win32') {
    try { chmod(found.ffmpeg); chmod(found.ffprobe); } catch { /* read-only profile: already executable */ }
  }
  return { source: 'fetched', ...found, pin: step.pin };
}

module.exports = {
  TAG, PINS, DOWNLOAD_TIMEOUT, pin, sha256, verifyHash, onPath, plan, locate, ensure,
};

