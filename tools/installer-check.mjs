#!/usr/bin/env node
// `installer-check` turns the owner's Windows installer check into one command and one short
// walkthrough. It rebuilds `desktop/dist/Videodyne-Desktop-<version>-win-setup.exe` from the
// current tree, writes the build record beside it (`installer-check.json`), and prints what to
// do: install once with Full into the default folder and once with Lite into the printed
// `Videodyne-lite` folder, then run `--verify`. The installs themselves stay
// `110-installer-options/03-owner-install-check`.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const RECORD_NAME = 'installer-check.json';
const require = createRequire(import.meta.url);
const deps = require('../desktop/deps.js');

const PAYLOAD_MARKER = path.join('resources', 'payload', 'src', 'server.js');
const BIN = path.join('resources', 'bin');

const exists = (file) => {
  try { fs.statSync(file); return true; } catch { return false; }
};
const sizeOf = (file) => {
  try { return fs.statSync(file).size; } catch { return -1; }
};

function sha256File(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export function artifactName(version) {
  return `Videodyne-Desktop-${version}-win-setup.exe`;
}

/** The optional pieces the Full preset fetches, in the layout the setup leaves them in. */
export function pinsFor({ platform = 'win32', arch = 'x64' } = {}) {
  const ytdlp = deps.files('ytdlp', { platform, arch })[0] || null;
  const piper = deps.files('piper', { platform, arch });
  const voice = piper.filter((f) => f.kind === 'voice').map((f) => ({ name: f.name, sha256: f.sha256 }));
  const piperArchive = piper.find((f) => f.kind === 'archive') || null;
  const ffmpeg = deps.files('ffmpeg', { platform, arch })[0] || null;
  return {
    ytdlp: ytdlp ? { file: 'yt-dlp.exe', sha256: ytdlp.sha256 } : null,
    voice,
    piper: piperArchive ? { archive: piperArchive.name, sha256: piperArchive.sha256 } : null,
    ffmpeg: ffmpeg ? { archive: ffmpeg.name, sha256: ffmpeg.sha256 } : null,
    minSize: { ffmpeg: 1_000_000, piper: 100_000 },
  };
}

export function installDirs(env = process.env) {
  const base = env.LOCALAPPDATA
    ? path.join(env.LOCALAPPDATA, 'Programs')
    : path.join(os.homedir(), 'AppData', 'Local', 'Programs');
  return { fullDir: path.join(base, 'Videodyne'), liteDir: path.join(base, 'Videodyne-lite') };
}

/** Run electron-builder's nsis target in `desktop/`, the same build the release workflow runs. */
export function runBuild(root = ROOT, o = {}) {
  const desktop = path.join(root, 'desktop');
  const cli = path.join(desktop, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
  if (!exists(cli)) throw new Error('electron-builder is missing from desktop/node_modules: run `npm --prefix desktop install` first');
  const spawn = o.spawn || spawnSync;
  const r = spawn(process.execPath, [cli, '--config', '../packaging/electron-builder.yml', '--win', 'nsis', '--publish', 'never'], { cwd: desktop, stdio: 'inherit' });
  if (r.error) throw new Error(`cannot start electron-builder: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`the setup build exited ${r.status}`);
}

/**
 * Rebuild the Windows setup (unless `build` is false or an injected function), hash it and write
 * the record beside it. The record holds the build identity and the two install folders the
 * walkthrough prints; nothing is installed and no owner step is recorded here.
 */
export function stage(o = {}) {
  const root = o.root || ROOT;
  const dist = o.distDir || path.join(root, 'desktop', 'dist');
  const recordFile = o.recordFile || path.join(dist, RECORD_NAME);
  const version = o.version || JSON.parse(fs.readFileSync(path.join(root, 'packaging', 'versions.json'), 'utf8')).version;
  const artifact = path.join(dist, artifactName(version));
  const build = o.build === undefined ? true : o.build;
  if (typeof build === 'function') build({ root, artifact, version });
  else if (build) runBuild(root, o);
  if (!exists(artifact)) throw new Error(`the setup was not produced: ${artifact}`);
  const dirs = installDirs();
  const record = {
    version,
    artifact,
    sha256: sha256File(artifact),
    size: fs.statSync(artifact).size,
    builtAt: new Date(o.now || Date.now()).toISOString(),
    fullDir: o.fullDir || dirs.fullDir,
    liteDir: o.liteDir || dirs.liteDir,
  };
  fs.mkdirSync(path.dirname(recordFile), { recursive: true });
  fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');
  return record;
}

export function walkthrough(record) {
  return [
    '',
    `Videodyne Desktop ${record.version} setup rebuilt: ${record.artifact}`,
    `sha256 ${record.sha256} (${record.size} bytes)`,
    '',
    '1. Run the setup. On "Choose Install Location" keep the folder as ' + record.fullDir + ',',
    '   and on the components page check that Full, Lite and Custom appear with the description',
    '   box beside the list. Pick Full and install. Setup fetches the encoder pair, yt-dlp and',
    '   Piper with its en_GB-alan-medium voice; each fetch shows its attempt, and a failure names',
    '   the piece and points at Setup > Diagnostics. Finish, then open the app once.',
    '2. Run the same setup again. On "Choose Install Location" change the folder to',
    '   ' + record.liteDir + ', and on the components page pick Lite. Nothing is downloaded;',
    '   Setup > Diagnostics shows each optional piece missing with its own Install button.',
    '3. Back in the terminal, run `node tools/installer-check.mjs --verify`. It checks the',
    '   recorded build and both installed trees and prints the note line to record on',
    '   110-installer-options/03-owner-install-check with what the components page showed.',
    '',
    "The two installs stay the owner check's; this command only stages them.",
    '',
  ];
}

function optionalInLite(dir) {
  const bin = path.join(dir, BIN);
  const found = [];
  for (const name of ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe']) {
    if (exists(path.join(bin, name))) found.push(path.join(BIN, name));
  }
  if (exists(path.join(bin, 'piper', 'piper.exe'))) found.push(path.join(BIN, 'piper', 'piper.exe'));
  const voices = path.join(bin, 'voices');
  if (exists(voices)) {
    for (const name of fs.readdirSync(voices)) {
      if (/\.onnx(\.json)?$/.test(name)) found.push(path.join(BIN, 'voices', name));
    }
  }
  return found;
}

/** Check one installed tree against what its preset should have left behind. */
export function checkTree(dir, { kind, pins = pinsFor() }) {
  if (!dir) throw new Error(`no ${kind} install folder named`);
  if (!exists(dir)) throw new Error(`the ${kind} install folder is not there: ${dir}`);
  if (!exists(path.join(dir, PAYLOAD_MARKER))) {
    throw new Error(`the ${kind} tree ${dir} is not a Videodyne install (no ${PAYLOAD_MARKER})`);
  }
  if (kind === 'lite') {
    const found = optionalInLite(dir);
    if (found.length) throw new Error(`the Lite tree carries optional files: ${found.join(', ')}`);
    return { kind, dir, files: 0 };
  }
  if (kind !== 'full') throw new Error(`no tree kind called ${kind}`);
  const problems = [];
  const need = (rel, min, label) => {
    const file = path.join(dir, rel);
    const size = sizeOf(file);
    const shown = rel.split(path.sep).join('\\');
    if (size < 0) problems.push(`${label} is missing (${shown})`);
    else if (min && size < min) problems.push(`${label} is too small to be the real build (${shown}, ${size} bytes)`);
    return file;
  };
  need(path.join(BIN, 'ffmpeg.exe'), pins.minSize.ffmpeg, 'ffmpeg.exe');
  need(path.join(BIN, 'ffprobe.exe'), pins.minSize.ffmpeg, 'ffprobe.exe');
  const yt = need(path.join(BIN, 'yt-dlp.exe'), 0, 'yt-dlp.exe');
  need(path.join(BIN, 'piper', 'piper.exe'), pins.minSize.piper, 'piper.exe');
  for (const voice of pins.voice) need(path.join(BIN, 'voices', voice.name), 0, voice.name);
  if (problems.length) throw new Error(`the Full tree is not complete: ${problems.join('; ')}`);
  const wrong = [];
  if (pins.ytdlp) {
    const got = sha256File(yt);
    if (got !== pins.ytdlp.sha256) wrong.push(`yt-dlp.exe is sha256 ${got}, not the pinned ${pins.ytdlp.sha256}`);
  }
  for (const voice of pins.voice) {
    const got = sha256File(path.join(dir, BIN, 'voices', voice.name));
    if (got !== voice.sha256) wrong.push(`${voice.name} is sha256 ${got}, not the pinned ${voice.sha256}`);
  }
  if (wrong.length) throw new Error(`the Full tree carries the wrong bytes: ${wrong.join('; ')}`);
  return { kind, dir, files: 3 + pins.voice.length };
}

/**
 * Read the record the owner's two installs were made from and prove their trees: the recorded
 * setup still hashes to its recorded sha256, the Full tree carries the pinned pieces, and the
 * Lite tree carries none. No electron-builder and no installer run here.
 */
export function verify(o = {}) {
  const root = o.root || ROOT;
  const dist = o.distDir || path.join(root, 'desktop', 'dist');
  const recordFile = o.recordFile || path.join(dist, RECORD_NAME);
  if (!exists(recordFile)) throw new Error(`no installer check at ${recordFile}: run \`node tools/installer-check.mjs\` first`);
  let record;
  try {
    record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
  } catch {
    throw new Error(`the installer check at ${recordFile} is not readable JSON: run \`node tools/installer-check.mjs\` again`);
  }
  for (const key of ['version', 'artifact', 'sha256', 'fullDir', 'liteDir']) {
    if (!record[key]) throw new Error(`the installer check is missing ${key}: run \`node tools/installer-check.mjs\` again`);
  }
  if (!exists(record.artifact)) throw new Error(`the recorded setup is gone (${record.artifact}): run \`node tools/installer-check.mjs\` again`);
  const got = sha256File(record.artifact);
  if (got !== record.sha256) {
    throw new Error(`the recorded setup changed (sha256 ${got}, recorded ${record.sha256}): rebuild it with \`node tools/installer-check.mjs\``);
  }
  const pins = o.pins || pinsFor();
  const fullDir = o.fullDir || record.fullDir;
  const liteDir = o.liteDir || record.liteDir;
  const full = checkTree(fullDir, { kind: 'full', pins });
  const lite = checkTree(liteDir, { kind: 'lite', pins });
  const line = `installer verified: Videodyne Desktop ${record.version} (setup sha256 ${record.sha256.slice(0, 12)}), Full carried encoder pair + yt-dlp + Piper voice, Lite carried none`;
  return { version: record.version, sha256: record.sha256, fullDir, liteDir, full, lite, line };
}

/** Stage a fixture record and trees in a temp folder and prove they check, without building. */
export function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-instcheck-'));
  try {
    const dist = path.join(dir, 'dist');
    const recordFile = path.join(dist, RECORD_NAME);
    const fullDir = path.join(dir, 'Videodyne');
    const liteDir = path.join(dir, 'Videodyne-lite');
    const version = '9.9.9';
    const artifact = path.join(dist, artifactName(version));
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(artifact, 'setup fixture bytes\n');
    const yt = Buffer.from('yt-dlp fixture\n');
    const voiceName = 'en_GB-alan-medium.onnx';
    const voice = Buffer.from('voice fixture onnx\n');
    const voiceJson = Buffer.from('{"fixture":true}\n');
    const sha = (buf) => createHash('sha256').update(buf).digest('hex');
    for (const [root, full] of [[fullDir, true], [liteDir, false]]) {
      fs.mkdirSync(path.join(root, 'resources', 'payload', 'src'), { recursive: true });
      fs.writeFileSync(path.join(root, 'resources', 'payload', 'src', 'server.js'), '// fixture\n');
      if (!full) continue;
      const bin = path.join(root, BIN);
      fs.mkdirSync(path.join(bin, 'piper'), { recursive: true });
      fs.mkdirSync(path.join(bin, 'voices'), { recursive: true });
      fs.writeFileSync(path.join(bin, 'ffmpeg.exe'), Buffer.alloc(1_100_000));
      fs.writeFileSync(path.join(bin, 'ffprobe.exe'), Buffer.alloc(1_100_000));
      fs.writeFileSync(path.join(bin, 'yt-dlp.exe'), yt);
      fs.writeFileSync(path.join(bin, 'piper', 'piper.exe'), Buffer.alloc(120_000));
      fs.writeFileSync(path.join(bin, 'voices', voiceName), voice);
      fs.writeFileSync(path.join(bin, 'voices', `${voiceName}.json`), voiceJson);
    }
    const record = stage({
      root: ROOT, version, distDir: dist, recordFile, fullDir, liteDir, build: false,
    });
    const pins = {
      ytdlp: { file: 'yt-dlp.exe', sha256: sha(yt) },
      voice: [
        { name: voiceName, sha256: sha(voice) },
        { name: `${voiceName}.json`, sha256: sha(voiceJson) },
      ],
      piper: null, ffmpeg: null,
      minSize: { ffmpeg: 1_000_000, piper: 100_000 },
    };
    const got = verify({ recordFile, pins });
    const text = walkthrough(record).join('\n');
    for (const needle of ['Full', 'Lite', 'Custom', 'components page', 'Setup > Diagnostics', fullDir, liteDir]) {
      if (!text.includes(needle)) throw new Error(`the walkthrough does not name ${needle}`);
    }
    return { ...got, line: `installer-check self-test ok: ${version} setup ${path.basename(artifact)}, sha256 ${record.sha256.slice(0, 12)}, Full fixture passed, Lite fixture passed` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    console.log(selfTest().line);
    return;
  }
  if (argv.includes('--verify')) {
    const got = verify({ fullDir: argValue(argv, '--full'), liteDir: argValue(argv, '--lite') });
    console.log(got.line);
    return;
  }
  const record = stage({ build: !argv.includes('--no-build') });
  console.log(walkthrough(record).join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`installer-check: ${e.message}`);
    process.exitCode = 1;
  }
}
