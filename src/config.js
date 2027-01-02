// `cfg`, the one object every other module reads: the paths, ports and knobs derived at import from the
// environment and from `platformDefaults`, which answers a Windows desktop and the container differently
// and is asserted against `Dockerfile` so the image cannot drift from it. `binFound` stats a binary on
// `PATH` rather than spawning it, `isNetworkPath` is the check that refuses a config directory on an SMB
// share, and `hideKeys` is the scrubber every logged command line passes through - a key in a log is a
// leaked credential, and this fork has shipped that bug once already.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const env = process.env;

/** Does this path exist? Injected wherever one platform's defaults must be checked from another. */
const anyExists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

// media-server stream URLs carry the API key (Jellyfin / Emby), the token and salt (Navidrome / Subsonic) or the
// whole account token (Plex): never write them to the logs, and never put one on the wire. One place, so a new
// source kind is redacted here too - and here rather than in `broadcaster.js`, which imports `youtube.js`, so
// anything that reports a failed resolve (a log line, Setup > Diagnostics) can redact without a cycle.
export const hideKeys = (s) => String(s).replace(/(api_?key)=[^&\s'"]+/gi, '$1=***').replace(/([?&])(t|s)=[0-9a-f]{8,}/g, '$1$2=***').replace(/X-Plex-Token=[^&\s'"]+/gi, 'X-Plex-Token=***');

/** The drive roots a Windows box actually has: the folder browser starts from these, never `/mnt`. */
function driveRoots(exists) {
  const out = [];
  for (let c = 65; c <= 90; c += 1) {
    const drive = `${String.fromCharCode(c)}:\\`;
    if (exists(drive)) out.push(drive);
  }
  return out;
}

/**
 * The defaults a bare `node src/server.js` gets on this platform.
 *
 * `/config`, `/tmp/videodyne` and `/mnt,/media` are the container's answers (`Dockerfile:40-45`), not a
 * portable ones: a Windows checkout used them, tried to create `C:\config`, and lost every ident for
 * want of a font it never had. The branch is a function so both halves are tested on either OS - `o`
 * carries `env`, `exists` and `home` for exactly that.
 */
export function platformDefaults(platform = process.platform, o = {}) {
  const e = o.env || env;
  const exists = o.exists || anyExists;
  const home = o.home || os.homedir();
  // The target platform's flavour, not the runner's: these defaults are checked from either OS, and
  // `path.join` on Windows turns `/home/me` into `\home\me`.
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') {
    const roaming = e.APPDATA || p.join(home, 'AppData', 'Roaming');
    const local = e.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
    const fonts = p.join(e.WINDIR || 'C:\\Windows', 'Fonts');
    const configDir = p.join(roaming, 'Videodyne');
    return {
      configDir,
      tmpDir: p.join(local, 'Videodyne', 'tmp'),
      browseRoots: [p.join(home, 'Videos'), ...driveRoots(exists)],
      // Where an installed binary lives, one name per tool: the config folder is the one directory a
      // recreated container keeps (`Dockerfile:47`), so nothing installs into a path an image owns. The
      // installer reads these and nothing else, so moving one moves the button's answer with it.
      piperDir: p.join(configDir, 'piper'),
      binDir: p.join(configDir, 'bin'),
      ffmpegDir: p.join(configDir, 'ffmpeg'),
      fontDir: p.join(configDir, 'fonts'),
      // arialbd ships with Windows itself; a packaged build passes the DejaVu it bundles instead
      fontFile: [p.join(fonts, 'arialbd.ttf'), p.join(fonts, 'segoeuib.ttf')].find(exists) || '',
      piperBin: p.join(configDir, 'piper', 'piper.exe'),
      voiceDir: p.join(configDir, 'voices'),
    };
  }
  const configDir = '/config';
  const piperDir = p.join(configDir, 'piper');
  return {
    configDir,
    tmpDir: '/tmp/videodyne',
    browseRoots: ['/mnt', '/media', p.join(home, 'Videos')],
    fontFile: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    // The image's own Piper answers while it is there (`Dockerfile:16`); the copy an install puts under
    // the config folder is the one a recreated container still has, so that is the fallback rather than
    // the other way round. `adopt()` is what reads either one (`src/tools.js`).
    piperDir,
    piperBin: [p.join(piperDir, 'piper'), '/opt/piper/piper'].find(exists) || p.join(piperDir, 'piper'),
    binDir: p.join(configDir, 'bin'),
    ffmpegDir: p.join(configDir, 'ffmpeg'),
    fontDir: p.join(configDir, 'fonts'),
    voiceDir: '/opt/piper/voices',
  };
}

/**
 * Is this a path SQLite must not be opened on? A UNC share (`\\NAS\media`) corrupts a database under
 * concurrent writes. A mapped drive (`Z:\`) is indistinguishable from local disk and is not refused;
 * only Windows has the shape, so the check says no everywhere else (`docs/ENVIRONMENT.md`).
 */
export function isNetworkPath(p, platform = process.platform) {
  if (platform !== 'win32' || typeof p !== 'string') return false;
  return /^[\\/]{2}/.test(p.trim());
}

/**
 * Is `bin` a file the server can run? An absolute path is checked directly; a bare name (`ffmpeg`) is
 * looked for on PATH the way the shell would, including the `.exe` Windows hides. No spawn: the
 * Diagnostics tab asks this on every open, and a missing binary degrades a feature rather than
 * stopping the server (`docs/ENVIRONMENT.md`, "Optional binaries").
 */
export function binFound(bin, o = {}) {
  if (!bin) return false;
  const platform = o.platform || process.platform;
  const exists = o.exists || anyExists;
  const pathEnv = o.pathEnv ?? env.PATH ?? '';
  const p = platform === 'win32' ? path.win32 : path.posix; // the target's flavour, not the runner's
  if (p.isAbsolute(bin) || /[\\/]/.test(bin)) return exists(bin);
  const exts = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  const dirs = pathEnv.split(platform === 'win32' ? ';' : ':').filter(Boolean);
  return dirs.some((dir) => exts.some((ext) => exists(p.join(dir, bin + ext))));
}

export function readConfig(env = process.env) {
  const d = platformDefaults();
  // The four install directories hang off the folder an install actually lands in, so `VIDEODYNE_CONFIG`
  // moving the parent moves them too: the plan's proof step points it at an empty temp folder and expects
  // the button to fill that one, not `/config` (`docs/ENVIRONMENT.md`, "Optional binaries").
  const configDir = env.VIDEODYNE_CONFIG || env.WBTV_CONFIG || d.configDir;
  return {
    port: Number(env.PORT || 8080),
    // Loopback unless told otherwise: one machine serves its own TVs, and a desktop app must not be
    // reachable from the LAN by default (D15). The container sets VIDEODYNE_HOST=0.0.0.0 to keep
    // publishing 8420; the desktop app's LAN answer is `::` instead, one socket for both families (#191).
    host: env.VIDEODYNE_HOST || '127.0.0.1',
    configDir,
    piperDir: path.join(configDir, 'piper'),
    binDir: path.join(configDir, 'bin'),
    ffmpegDir: path.join(configDir, 'ffmpeg'),
    fontDir: path.join(configDir, 'fonts'),
    tmpDir: env.VIDEODYNE_TMP || env.WBTV_TMP || d.tmpDir,
    browseRoots: (env.VIDEODYNE_BROWSE_ROOTS || env.WBTV_BROWSE_ROOTS || d.browseRoots.join(',')).split(',').map((s) => s.trim()).filter(Boolean).map((s) => path.resolve(s)),
    width: Number(env.VIDEODYNE_WIDTH || env.WBTV_WIDTH || 1280),
    height: Number(env.VIDEODYNE_HEIGHT || env.WBTV_HEIGHT || 720),
    crf: Number(env.VIDEODYNE_CRF || env.WBTV_CRF || 23),
    preset: env.VIDEODYNE_PRESET || env.WBTV_PRESET || 'veryfast',
    ffmpeg: env.FFMPEG_PATH || 'ffmpeg',
    ffprobe: env.FFPROBE_PATH || 'ffprobe',
    ytdlp: env.YTDLP_PATH || 'yt-dlp',
    piperBin: env.PIPER_BIN || d.piperBin,
    voiceDir: env.PIPER_VOICES || d.voiceDir,
    fontFile: env.VIDEODYNE_FONT || env.WBTV_FONT || d.fontFile,
    scanConcurrency: Number(env.VIDEODYNE_SCAN_CONCURRENCY || env.WBTV_SCAN_CONCURRENCY || 24),
    // Whether every encoder child (and this server) is raised to above-normal priority. A live encoder reads
    // its input at real time, so a busy machine makes it fall behind for good rather than for a moment
    // (`src/priority.js`). `VIDEODYNE_ENCODER_PRIORITY=0` keeps both at whatever they inherited.
    encoderPriority: (env.VIDEODYNE_ENCODER_PRIORITY ?? env.WBTV_ENCODER_PRIORITY ?? '1') !== '0',
    // TLS is opt-in and it is a second listener, never a replacement: a certificate covers the address the
    // internet dials, and not the LAN's, so the plaintext port keeps answering the TVs (`src/tls.js`,
    // `docs/ENVIRONMENT.md` §Exposure). Both files or neither - `readTls` refuses half a pair.
    tlsCert: env.VIDEODYNE_TLS_CERT || '',
    tlsKey: env.VIDEODYNE_TLS_KEY || '',
    tlsPort: Number(env.VIDEODYNE_TLS_PORT || 8443),
    // The public address cannot be read from inside the house, so Setup > Access asks one echo URL when the
    // owner presses the button - never at boot, never on a page load. Empty is a documented answer rather than
    // a misconfiguration: the panel then reports the LAN addresses alone (`src/network.js`).
    echoUrl: env.VIDEODYNE_ECHO_URL ?? 'https://api.ipify.org',
    // The free name that follows the address (#264): one provider's update call, made once after a look
    // records a change. The hostname is a name and the token is a secret - a missing one leaves the call
    // off the way an empty echo URL does, and nothing that reaches a log carries either.
    ddnsHost: env.VIDEODYNE_DDNS_HOST || '',
    ddnsToken: env.VIDEODYNE_DDNS_TOKEN || '',
  };
}
export const cfg = readConfig();
// The old WBTV_ name is still read behind the new one so an install that has not touched its compose
// file keeps working across the rename; the new name wins when both are set. Kept below the object so
// every `config.js:NN` anchor in the docs keeps pointing at the line it names.
//
// `readConfig` takes the environment as an argument and `cfg` is it applied to this process's own, so a
// test can state the environment it means to test rather than inheriting the developer's shell (#196).
// The body opens on the `platformDefaults()` line and closes on the object's brace for that same reason:
// the anchors above land on the knob they name, and moving them would renumber a whole doc table.
