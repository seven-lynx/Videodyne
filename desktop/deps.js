// The optional binaries a Windows install can carry, and that the Diagnostics tab can add later (DEPI,
// 2026-12-02). Ruling 12 still holds - the installer ships no encoder - but setup now *fetches* what its
// Full preset names, and this file is the one pin table both paths read: `packaging/prepare.cjs` compiles
// these URLs and digests into the installer, so a setup that downloads and an app that downloads can
// never disagree about which build is the pinned one.
//
// Three things are pinned. The encoder pair comes from `desktop/ffmpeg.js` unchanged - one immutable BtbN
// tag - yt-dlp from one release tag and that tag's own SHA2-256SUMS, and Piper from the release the
// container installs (Dockerfile:26) with the voice the settings default to (`src/db.js:325`,
// `promoVoice: 'alan'`). The voice lives on Hugging Face, so its URL carries a commit: a branch name would
// move the bytes out from under the digest.
//
// No `electron`, and everything that touches the machine is injectable, so test/ drives a download, a
// mismatch and a second run with no network - the seam `desktop/ffmpeg.js` established.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const encoders = require('./ffmpeg');

const YTDLP_TAG = '2026.12.12';
const YTDLP_BASE = `https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_TAG}`;
// One executable per architecture, with the digest each one carries in that tag's SHA2-256SUMS.
// Windows ARM64 runs its own build, so it is pinned rather than left to x64 emulation. Linux aarch64 is what
// a Raspberry Pi runs, and its row is the one that makes Diagnostics work there instead of answering "no
// yt-dlp build is pinned for linux-arm64". The two `size` figures on the Linux rows are that tag's own asset
// sizes from the release API - the sum the page shows is what a Full preset actually downloads.
const YTDLP = {
  'win32-x64': { file: 'yt-dlp.exe', sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6', size: 23676803 },
  'win32-arm64': { file: 'yt-dlp_arm64.exe', sha256: '3d672ebda85418e572033f6239c9f93f1c93b0db4f85460a84e62333e3e2a229', size: 22899179 },
  'linux-x64': { file: 'yt-dlp_linux', sha256: '57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a', size: 41443808 },
  'linux-arm64': { file: 'yt-dlp_linux_aarch64', sha256: '13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a', size: 40853744 },
};

// Piper's own last release, the one `Dockerfile:26` installs. There is no Windows ARM64 build of it, so
// that machine gets the pair and yt-dlp and is offered the voice in Custom rather than being given a
// binary it cannot run. Linux aarch64 does exist, and that row is what a Raspberry Pi installs: the archive
// unpacks its own `piper/` directory with a `piper` binary, exactly what `place()` already expects.
const PIPER_TAG = '2023.11.14-2';
const PIPER_BASE = `https://github.com/rhasspy/piper/releases/download/${PIPER_TAG}`;
const PIPER = {
  'win32-x64': { archive: 'piper_windows_amd64.zip', sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', size: 22477236 },
  'linux-x64': { archive: 'piper_linux_x86_64.tar.gz', sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', size: 26460462 },
  'linux-arm64': { archive: 'piper_linux_aarch64.tar.gz', sha256: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb', size: 26004717 },
};

// The voice: `en_GB-alan-medium`, at one commit of the voices repository. The onnx is an LFS object, so
// its digest is the `lfs.oid` the hub publishes; the json beside it is small and stored in git, and its
// digest is the sha256 of the bytes at that commit.
//
// The commit is dated 2026-11-02 on purpose and must not be "refreshed": the library's 2026-11-09 and
// 2026-12-01 retrains gave the `en-gb-x-rp` voices diphthong keys in `phoneme_id_map` (`aɪ aʊ ɔɪ eɪ
// oʊ`), and this Piper refuses a config whose keys are not one codepoint - `piper.cpp` logs `"aɪ" is
// not a single codepoint (ids=161,)`, throws `Phonemes must be one codepoint`, and the process aborts.
// Measured 2026-12-03 with `piper_windows_amd64.zip` from `PIPER_TAG`: the post-retrain alan exits
// -1073740791, the bytes below exit 0 and speak; `en_GB-cori-high` (espeak `en`, no diphthong keys)
// speaks in both. `Dockerfile` pins the same revision for the same reason.
const VOICES_REV = 'e7229f7d33a10e145e109b886d661984201ac3c4';
const VOICES_BASE = `https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}`;
const VOICE = {
  name: 'en_GB-alan-medium',
  path: 'en/en_GB/alan/medium',
  files: [
    { ext: 'onnx', sha256: '0a309668932205e762801f1efc2736cd4b0120329622adf62be09e56339d3330', size: 63201294 },
    { ext: 'onnx.json', sha256: 'c0f0d124e5895c00e7c03b35dcc8287f319a6998a365b182deb5c8e752ee8c1e', size: 4888 },
  ],
};

/**
 * The three rows Diagnostics lists and the installer's three checkboxes. `name` is the wire between the
 * two, and `about` is what its absence costs, worded once here so the page and
 * `docs/ENVIRONMENT.md`'s "Optional binaries" table cannot drift.
 */
const COMPONENTS = [
  { name: 'ffmpeg', label: 'Encoder (FFmpeg and FFprobe)', about: 'nothing can play' },
  { name: 'ytdlp', label: 'YouTube downloads (yt-dlp)', about: 'adverts and music videos cannot download' },
  { name: 'piper', label: 'Announcements (Piper and one voice)', about: 'announcements are skipped' },
];

/** What the installer's presets tick (S3). Lite is the empty set; Custom is whatever is ticked by hand. */
const PRESETS = { lite: [], full: ['ffmpeg', 'ytdlp', 'piper'] };

const exeName = (name, platform) => name + (platform === 'win32' ? '.exe' : '');

const DOWNLOAD_TIMEOUT = 900000; // 15 minutes: the encoder archive is 188 MB and a slow line still finishes

/**
 * The two roots a copy can live in, in the order a started server is told about them. The profile keeps
 * the layout `src/config.js:52-53,107-111` already defaults to (`<config>\piper\piper.exe`,
 * `<config>\voices`); the installer's copy is flat in `resources\bin`, so the pair sits at the top and the
 * two tools sit in their own folders beside it. `where` is what Diagnostics names on the row.
 */
function roots(o = {}) {
  const list = o.profileDir
    ? [{ where: 'profile', bin: path.join(o.profileDir, 'bin'), piper: path.join(o.profileDir, 'piper'), voices: path.join(o.profileDir, 'voices') }]
    : [];
  if (o.resourcesDir) {
    const bin = path.join(o.resourcesDir, 'bin');
    list.push({ where: 'installer', bin, piper: path.join(bin, 'piper'), voices: path.join(bin, 'voices') });
  }
  return list;
}

/**
 * What installing `name` would fetch here, as `{ kind, name, url, sha256, size }`. The basename is what
 * both callers write, and `size` is what the page adds up to say how big a preset is before it starts. An
 * empty list means this machine has no pinned build - ARM64 has no Piper, and a platform with no pin at
 * all is told so rather than half-installed.
 */
function files(name, o = {}) {
  const platform = o.platform || process.platform;
  const arch = o.arch || process.arch;
  const at = `${platform}-${arch}`;
  if (name === 'ffmpeg') {
    const pair = encoders.pin(platform, arch); // never a second copy of that pin
    return pair ? [{ kind: 'pair', name: pair.archive, url: pair.url, sha256: pair.sha256, size: pair.size ?? null }] : [];
  }
  if (name === 'ytdlp') {
    const pin = YTDLP[at];
    return pin ? [{ kind: 'exe', name: pin.file, url: `${YTDLP_BASE}/${pin.file}`, sha256: pin.sha256, size: pin.size }] : [];
  }
  if (name === 'piper') {
    const pin = PIPER[at];
    if (!pin) return [];
    return [
      { kind: 'archive', name: pin.archive, url: `${PIPER_BASE}/${pin.archive}`, sha256: pin.sha256, size: pin.size },
      ...VOICE.files.map((f) => ({
        kind: 'voice', name: `${VOICE.name}.${f.ext}`, sha256: f.sha256, size: f.size,
        url: `${VOICES_BASE}/${VOICE.path}/${VOICE.name}.${f.ext}`,
      })),
    ];
  }
  return [];
}

/** A complete voice: the `.onnx` model and the `.onnx.json` config Piper needs beside it. One pair is enough. */
function hasVoice(dir, o = {}) {
  if (!dir) return false;
  const readdir = o.readdir || ((p) => { try { return fs.readdirSync(p); } catch { return []; } });
  const names = readdir(dir);
  return names.some((f) => f.endsWith('.onnx') && names.includes(`${f}.json`));
}

/**
 * Where `name` already is: `env` (the shell named it), `profile`, `installer` (the setup put it there),
 * `path`, or `missing`. The pair answers through `desktop/ffmpeg.js`'s own `plan()`, so the two files can
 * never disagree about which build is in use.
 */
function locate(name, o = {}) {
  const platform = o.platform || process.platform;
  const exists = o.exists || fs.existsSync;
  const onPath = o.onPath || ((bin) => encoders.onPath(bin, { platform, exists, pathEnv: o.pathEnv }));
  if (name === 'ffmpeg') {
    const step = encoders.plan({ ...o, platform, exists });
    const where = step.source === 'env' ? 'env' : step.source === 'profile' || step.source === 'resources' ? step.source : step.source === 'path' ? 'path' : 'missing';
    return { where, ffmpeg: step.ffmpeg || '', ffprobe: step.ffprobe || '' };
  }
  const rootsHere = roots({ ...o, platform });
  if (name === 'ytdlp') {
    for (const r of rootsHere) {
      const file = path.join(r.bin, exeName('yt-dlp', platform));
      if (exists(file)) return { where: r.where, file };
    }
    return onPath(exeName('yt-dlp', platform)) ? { where: 'path', file: '' } : { where: 'missing', file: '' };
  }
  if (name === 'piper') {
    for (const r of rootsHere) {
      const file = path.join(r.piper, exeName('piper', platform));
      if (exists(file) && hasVoice(r.voices, o)) return { where: r.where, file, voiceDir: r.voices };
    }
    return onPath(exeName('piper', platform)) ? { where: 'path', file: '', voiceDir: '' } : { where: 'missing', file: '', voiceDir: '' };
  }
  return { where: 'missing' };
}

/**
 * What a started server is told: the absolute path of a copy that is *not* on PATH, and `''` where the
 * server's own default is already right (`src/config.js:107-111`, which looks in the config dir).
 * `desktop/embedded.js`'s `serverEnv` turns these into `YTDLP_PATH`, `PIPER_BIN` and `PIPER_VOICES`.
 */
function envFor(o = {}) {
  const yt = locate('ytdlp', o);
  const pi = locate('piper', o);
  return { ytdlp: yt.file || '', piperBin: pi.file || '', voiceDir: pi.voiceDir || '' };
}

/** The three rows, in the order the page draws them. */
function plan(o = {}) {
  return COMPONENTS.map((c) => {
    const found = locate(c.name, o);
    return { name: c.name, label: c.label, about: c.about, present: found.where !== 'missing', where: found.where };
  });
}

/** What a set of components would fetch, in whole megabytes (an unknown size is left out of the sum). */
function megabytes(names, o = {}) {
  const bytes = [].concat(names).reduce((sum, n) => sum + files(n, o).reduce((s, f) => s + (f.size || 0), 0), 0);
  return Math.round(bytes / 1048576);
}

/** `plan()` plus the two numbers a screen wants: which rows are missing, and what Full would cost. */
function state(o = {}) {
  const rows = plan(o);
  return { rows, missing: rows.filter((r) => !r.present).map((r) => r.name), megabytes: megabytes(PRESETS.full, o) };
}

/** The injectables, defaulted once - the same set and the same defaults `desktop/ffmpeg.js` uses. */
function ioFor(o = {}) {
  return {
    exists: o.exists || fs.existsSync,
    mkdir: o.mkdir || ((p) => fs.mkdirSync(p, { recursive: true })),
    writeFile: o.writeFile || fs.writeFileSync,
    rm: o.rm || ((p) => fs.rmSync(p, { force: true })),
    chmod: o.chmod || ((p) => fs.chmodSync(p, 0o755)),
    verify: o.verify || encoders.verifyHash, // the test that only wants a download injects a permissive one
    fetchImpl: o.fetchImpl || fetch,
    tarImpl: o.tarImpl || ((archive, into) => new Promise((resolve, reject) => {
      execFile('tar', ['-xf', archive, '-C', into], (err) => (err ? reject(err) : resolve()));
    })),
  };
}

/**
 * Install `names` (all three when omitted), one component at a time, so one failure is one row rather than
 * a half-finished set. Returns `[{ name, ok, skipped?, where?, error? }]`; nothing here throws for a
 * component that is already present, and `force` is what re-fetches one.
 */
async function install(names, o = {}) {
  const wanted = names && names.length ? [].concat(names) : COMPONENTS.map((c) => c.name);
  const done = [];
  for (const name of wanted) {
    try { done.push(await installOne(name, o)); }
    catch (e) { done.push({ name, ok: false, error: (e && e.message) || String(e) }); }
  }
  return done;
}

/** How many retries one component gets after a failed attempt, so a transient drop or a truncated body
 *  does not leave Diagnostics asking a person to press Install again. */
const RETRIES = 2;

const attemptsFor = (o) => 1 + (Number.isInteger(o.retries) && o.retries >= 0 ? o.retries : RETRIES);

/**
 * One component, tried again after a failed attempt. Every byte is downloaded and verified before
 * anything is placed, so an attempt that fails part-way through (a Piper voice without its json) leaves
 * no half-installed piece behind; the final error names the reason and the count of attempts.
 */
async function installOne(name, o) {
  if (!COMPONENTS.some((c) => c.name === name)) throw new Error(`unknown component ${name}`);
  const found = locate(name, o);
  if (found.where !== 'missing' && o.force !== true) return { name, ok: true, skipped: true, where: found.where };
  const items = name === 'ffmpeg' ? [] : files(name, o);
  if (name !== 'ffmpeg' && !items.length) {
    throw new Error(`no ${name} build is pinned for ${o.platform || process.platform}-${o.arch || process.arch}`);
  }
  const io = ioFor(o);
  const tries = attemptsFor(o);
  let last;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      // The pair has its own tested downloader - one immutable tag, the digest checked before `tar` touches
      // it - so this file reuses it instead of carrying a second copy of that logic.
      if (name === 'ffmpeg') {
        const done = await encoders.ensure(o);
        return { name, ok: true, ...done, ...(attempt > 1 ? { attempts: attempt } : {}) };
      }
      const got = [];
      for (const item of items) {
        const answered = await io.fetchImpl(item.url, {
          redirect: 'follow', signal: AbortSignal.timeout(o.timeout ?? DOWNLOAD_TIMEOUT),
        });
        if (!answered.ok) throw new Error(`${item.name} answered HTTP ${answered.status}`);
        const buf = Buffer.from(await answered.arrayBuffer());
        if (!io.verify(buf, item.sha256)) {
          throw new Error(`${item.name} is not the build this app pins (sha256 mismatch), so it was not unpacked`);
        }
        got.push([item, buf]);
      }
      const placed = [];
      try {
        for (const [item, buf] of got) placed.push(await place(item, buf, { ...io, ...o }));
      } catch (e) {
        for (const p of placed) io.rm(p);
        throw e;
      }
      return { name, ok: true, where: locate(name, o).where, ...(attempt > 1 ? { attempts: attempt } : {}) };
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`${(last && last.message) || last} (after ${tries} attempts)`);
}

/**
 * One verified download to its place in the profile: yt-dlp into `bin\`, the Piper archive unpacked at the
 * profile root (it carries its own `piper\` directory, which is exactly `<config>\piper\piper.exe`), and
 * each voice file into `voices\`. Those are the paths `src/config.js:52-53,107-111` already defaults to,
 * so a profile install needs no environment at all.
 */
async function place(item, buf, o) {
  const platform = o.platform || process.platform;
  if (item.kind === 'exe') {
    o.mkdir(path.join(o.profileDir, 'bin'));
    const to = path.join(o.profileDir, 'bin', exeName('yt-dlp', platform));
    o.writeFile(to, buf);
    if (platform !== 'win32') { try { o.chmod(to); } catch { /* no modes on this filesystem: already runnable */ } }
    return to;
  }
  if (item.kind === 'archive') {
    const archive = path.join(o.profileDir, 'downloads', item.name);
    o.mkdir(path.dirname(archive));
    o.writeFile(archive, buf);
    await o.tarImpl(archive, o.profileDir);
    o.rm(archive);
    return path.join(o.profileDir, 'piper', exeName('piper', platform));
  }
  if (item.kind === 'voice') {
    o.mkdir(path.join(o.profileDir, 'voices'));
    const to = path.join(o.profileDir, 'voices', item.name);
    o.writeFile(to, buf);
    return to;
  }
  throw new Error(`nothing knows where to put ${item.name}`);
}

/**
 * The same table as NSIS defines, which `packaging/prepare.cjs` writes to `packaging/dep-pins.nsh` before
 * a pack (S3). One source, so a setup that downloads and an app that downloads cannot hold different
 * digests. An empty define means this architecture has no pinned build - ARM64 has no Piper - and the
 * installer asks rather than failing.
 */
function nsisDefines() {
  const lines = ['; generated by packaging/prepare.cjs from desktop/deps.js - do not edit, do not commit'];
  for (const arch of ['x64', 'arm64']) {
    const tag = arch.toUpperCase();
    const pair = encoders.pin('win32', arch);
    const yt = YTDLP[`win32-${arch}`];
    const piper = PIPER[`win32-${arch}`];
    lines.push(
      `!define DEP_FFMPEG_${tag}_URL "${pair ? pair.url : ''}"`,
      `!define DEP_FFMPEG_${tag}_FILE "${pair ? pair.archive : ''}"`,
      `!define DEP_FFMPEG_${tag}_DIR "${pair ? pair.archive.replace(/\.zip$/, '') : ''}"`,
      `!define DEP_FFMPEG_${tag}_SHA256 "${pair ? pair.sha256 : ''}"`,
      `!define DEP_YTDLP_${tag}_FILE "${yt ? yt.file : ''}"`,
      `!define DEP_YTDLP_${tag}_SHA256 "${yt ? yt.sha256 : ''}"`,
      `!define DEP_PIPER_${tag}_FILE "${piper ? piper.archive : ''}"`,
      `!define DEP_PIPER_${tag}_SHA256 "${piper ? piper.sha256 : ''}"`,
    );
  }
  lines.push(
    `!define DEP_YTDLP_URL "${YTDLP_BASE}"`,
    `!define DEP_PIPER_URL "${PIPER_BASE}"`,
    `!define DEP_VOICE_URL "${VOICES_BASE}/${VOICE.path}"`,
    `!define DEP_VOICE_NAME "${VOICE.name}"`,
  );
  for (const f of VOICE.files) {
    lines.push(`!define DEP_VOICE_${f.ext === 'onnx' ? 'ONNX' : 'ONNX_JSON'}_SHA256 "${f.sha256}"`);
  }
  lines.push(`!define DEP_FULL_MB "${megabytes(PRESETS.full, { platform: 'win32', arch: 'x64' })}"`);
  return `${lines.join('\n')}\n`;
}

module.exports = {
  YTDLP_TAG, YTDLP, PIPER_TAG, PIPER, VOICES_REV, VOICE, COMPONENTS, PRESETS, DOWNLOAD_TIMEOUT,
  roots, files, hasVoice, locate, envFor, plan, megabytes, state, install, installOne, place, nsisDefines,
};

