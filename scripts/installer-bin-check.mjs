// Proves a built Windows setup keeps the binaries the app fetched into `resources\bin` across an update,
// and does it on a copy of the app that shares nothing with the one installed on this machine.
//
// The defect (2026-12-25): `Videodyne-Desktop-0.7.1-win-setup.exe --updated /S /D=<install dir>` over an
// existing install deleted `resources\bin` - ffmpeg, ffprobe, yt-dlp, Piper and its voices. Every install
// runs the previous build's uninstaller first (electron-builder's `installSection.nsh:52`), and that
// uninstaller removes the install directory whole (`uninstaller.nsh:169`). `packaging/installer.nsh` now
// renames `resources\bin` to a sibling before that call and back after the new files land.
//
// The first version of this check proved that by exporting, deleting and restoring the owner's real
// uninstall key, app key and shortcuts, because its test installer carried the real appId. One run
// destroyed them. It now runs `packaging/electron-builder.check.yml`'s build instead: appId
// `com.videodyne.desktop.installercheck`, executable `videodyne-check.exe`, product name
// `VideodyneCheck`, its own uninstall key in `desktop\dist-check`. NSIS derives that key from
// `UUID.v5(appId)` (app-builder-lib/out/targets/nsis/NsisTarget.js:147), so the two apps cannot share
// one, and the installer's own `taskkill /im` names `videodyne-check.exe` rather than the exe a viewer
// is watching. Nothing here reads, writes or removes a registry key of the installed copy, and no
// shortcut is copied: the check build creates none (`createStartMenuShortcut: false`).
//
//   npm --prefix desktop run dist:check      # about five minutes; writes desktop\dist-check
//   node scripts/installer-bin-check.mjs [--installer <setup.exe>] [--dry-run]
//
// `--dry-run` prints the plan and touches nothing. The refusals below run before either install: a
// target directory that is the installed copy's or inside it, a check config whose appId is the real
// one or absent, a Videodyne process running from the installed copy, or a setup that is not a check
// build. Each is a construction rather than a caution, because a check that depends on being careful
// has already failed once. Every path a refusal reads is compared with `path.win32` rather than the
// host's `path`: the cases that hold these refusals run on the Linux CI runner as well, where the host
// reads `C:\Users\...` as one opaque file name and `/` is the only separator it knows.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_APP_ID = 'com.videodyne.desktop.installercheck';
const CHECK_NAME = 'VideodyneCheck';
const CHECK_DIST = path.join(ROOT, 'desktop', 'dist-check');
const REAL_DIST = path.join(ROOT, 'desktop', 'dist');
const CONFIGS = path.join(ROOT, 'packaging');
const UNINSTALL_ROOT = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const MARKER = 'installer-bin-check.marker';
// installer.nsh names the sibling it renames resources\bin to after ${PRODUCT_NAME}
const KEEP = `${CHECK_NAME}-bin-keep`;
// what packaging/electron-builder.check.yml's artifactName writes, and the only name this check runs
const CHECK_SETUP = /^VideodyneCheck-.*-win-setup\.exe$/i;

const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options });
  return { status: typeof r.status === 'number' ? r.status : 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

/**
 * The one place a Windows path is read as a path. The folder an installed copy lives in is a Windows
 * folder whatever operating system runs the comparison, and a test that read it with the host's own
 * `path` would compare `/` against `\\` and call the real install something else.
 */
const WIN = path.win32;

/** Where an installed copy lives for the user running this: the folder the installer's default page names,
 * under the Windows variable that names it - `LOCALAPPDATA`, or the profile when that is not set. */
export function realInstall(env = process.env) {
  const local = env.LOCALAPPDATA || WIN.join(env.USERPROFILE || os.homedir(), 'AppData', 'Local');
  return WIN.join(local, 'Programs', 'Videodyne');
}

/**
 * The path with its real spelling, so a junction, a short 8.3 name and a differently cased path all land
 * on the same string. A path that does not exist yet is resolved through its deepest existing parent.
 * Only Windows can answer that: elsewhere `realpathSync` would resolve a Windows path against a POSIX
 * root, so the string is left as written and the fold below is what makes the spellings agree.
 */
function canonical(target) {
  const text = String(target ?? '');
  if (text.trim() === '') return '';
  const full = WIN.resolve(text);
  if (process.platform !== 'win32') return full;
  try {
    return realpathSync.native(full);
  } catch {
    // the directory a run is about to create does not exist yet, so its parent is what can be resolved
  }
  const tail = [];
  let head = full;
  for (;;) {
    const up = WIN.dirname(head);
    if (up === head) break;
    tail.unshift(WIN.basename(head));
    head = up;
    try {
      return WIN.join(realpathSync.native(head), ...tail);
    } catch {
      // keep climbing
    }
  }
  return full;
}

/** One comparable spelling: resolved, normalized, without a trailing separator, folded to lower case,
 * because Windows distinguishes neither case nor separator and the host running the comparison does. */
function fold(target) {
  const full = canonical(target);
  if (full === '') return '';
  const bare = full.length > 3 ? full.replace(/[\\/]+$/, '') : full;
  return bare.toLowerCase();
}

/** Is `dir` the directory `base` names, or somewhere inside it? Case, separator and `..` are not a way out. */
export function inside(dir, base) {
  const d = fold(dir);
  const b = fold(base);
  if (d === '' || b === '') return false;
  if (d === b) return true;
  const rel = WIN.relative(b, d);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${WIN.sep}`) && !WIN.isAbsolute(rel);
}

/** The `appId:` a config file sets, or '' when it sets none - in which case an `extends` inherits one. */
export function appId(file) {
  try {
    const found = readFileSync(file, 'utf8').match(/^appId:\s*(\S+)\s*$/m);
    return found ? found[1] : '';
  } catch {
    return '';
  }
}

/** The uninstall key NSIS derives from an app id: UUID.v5 over electron-builder's own namespace. */
export function uninstallGuid(id) {
  const namespace = Buffer.from('50e065bc313411e69bab38c9862bdaf3', 'hex');
  const hash = createHash('sha1').update(Buffer.concat([namespace, Buffer.from(id, 'utf8')])).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Why the check config may not be installed at all, or '' when it is a different app from the release. */
export function identityProblem(configDir = CONFIGS) {
  const real = appId(path.join(configDir, 'electron-builder.yml'));
  const check = appId(path.join(configDir, 'electron-builder.check.yml'));
  if (real === '') return 'electron-builder.yml names no appId, so there is no identity to stay apart from';
  if (check === '') return `electron-builder.check.yml sets no appId, so it inherits the real app id ${real}`;
  if (check === real) {
    return `electron-builder.check.yml sets the same app id as the real app (${real}), so a test install would register as the installed copy`;
  }
  return '';
}

/** Why this setup may not be run, or '' when it is a check build from the check build's directory. */
function installerProblem(file) {
  if (!CHECK_SETUP.test(path.basename(file))) {
    return `${file} is not a check build; the name packaging/electron-builder.check.yml gives one starts VideodyneCheck- and ends -win-setup.exe`;
  }
  if (inside(file, REAL_DIST)) {
    return `${file} sits in desktop\\dist beside the release artefacts; the check build is written to desktop\\dist-check by \`npm --prefix desktop run dist:check\``;
  }
  return '';
}

/** Every reason this run must not start, in the words of what is wrong. Empty means it may. */
export function refusalFor({ dir, real = realInstall(), processPaths = [], configDir = CONFIGS, installer = '' }) {
  const out = [];
  const target = String(dir ?? '');
  if (target === '') out.push('no target directory was named, so there is nothing to install into');
  else if (inside(target, real)) {
    out.push(`${target} is the real install directory (${real}) or inside it; this check installs only into a temporary directory of its own`);
  }
  for (const process of new Set(processPaths)) {
    if (inside(process, real)) {
      out.push(`${process} is running from the real install; close it first - the check installs and uninstalls a second copy, and the app you are watching is the one it must never close`);
    }
  }
  if (installer !== '') {
    const problem = installerProblem(installer);
    if (problem !== '') out.push(problem);
  }
  const identity = identityProblem(configDir);
  if (identity !== '') out.push(identity);
  return out;
}

/** The paths of Videodyne processes, so a refusal can ask whether one runs from the real install. */
function processPaths() {
  const script = "Get-Process videodyne,videodyne-check -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path";
  const listed = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script]);
  return listed.out.split(/\r?\n/).map((line) => line.trim()).filter((line) => /\.exe$/i.test(line));
}

/** What one uninstall key holds, or null when the key is not registered. */
function registration(key) {
  const value = run('reg', ['query', key]);
  if (value.status !== 0) return null;
  const field = (name) => (value.out.match(new RegExp(`${name}\\s+REG_SZ\\s+(.*)`)) ?? [])[1]?.trim() ?? '';
  return { displayName: field('DisplayName'), installLocation: field('InstallLocation'), uninstall: field('UninstallString') };
}

function files(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Where one install's worth of scratch may go: a silent install writes about a gigabyte, and a shell's
 * TEMP can point inside the checkout. `%LOCALAPPDATA%\Temp` is the user's own, outside the tree. */
function scratch() {
  const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp') : '';
  const within = (base) => path.resolve(base).startsWith(`${path.resolve(ROOT)}${path.sep}`);
  for (const base of [local, os.tmpdir()]) if (base && existsSync(base) && !within(base)) return base;
  return os.tmpdir();
}

function newest() {
  let entries;
  try {
    entries = readdirSync(CHECK_DIST);
  } catch {
    return null;
  }
  const found = entries
    .filter((name) => CHECK_SETUP.test(name))
    .map((name) => path.join(CHECK_DIST, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}

function parse(argv) {
  const options = { installer: null, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--installer') options.installer = argv[++i];
    else if (argv[i] === '--dry-run') options.dryRun = true;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  const chosen = options.installer ?? newest();
  if (chosen === null || chosen === '') {
    throw new Error(`no check build in ${CHECK_DIST}; build one with \`npm --prefix desktop run dist:check\``);
  }
  options.installer = path.resolve(chosen);
  if (!existsSync(options.installer)) {
    throw new Error(`no check build at ${options.installer}; build one with \`npm --prefix desktop run dist:check\``);
  }
  return options;
}

/** The install key electron-builder writes beside the uninstall key: where the folder and shortcut name live. */
function installKey(guid) {
  return `HKCU\\Software\\${guid}`;
}

function main(argv) {
  const options = parse(argv);
  const base = path.join(scratch(), `videodyne-installercheck-${process.pid}`);
  const dir = path.join(base, 'install');
  const checkGuid = uninstallGuid(CHECK_APP_ID);
  const realGuid = uninstallGuid(appId(path.join(CONFIGS, 'electron-builder.yml')) || 'com.videodyne.desktop');
  const uninstallKey = `${UNINSTALL_ROOT}\\${checkGuid}`;

  const refusals = refusalFor({ dir, processPaths: processPaths(), installer: options.installer });
  if (checkGuid === realGuid) refusals.push('the check app id derives the real uninstall key, so the two apps would share one');

  console.log(`installer ${options.installer}`);
  console.log(`temp      ${dir}`);
  console.log(`identity  ${CHECK_NAME}, app id ${CHECK_APP_ID}, uninstall key ${checkGuid}`);
  console.log(`real      ${realInstall()} and its keys are not read, written or removed; the check build creates no shortcut`);
  const leftover = registration(uninstallKey);
  if (leftover) console.log(`registry  ${uninstallKey} is left from an earlier run (${leftover.displayName || 'no display name'}); this run overwrites and removes it`);
  if (options.dryRun) {
    console.log(`would run ${options.installer} /S /D=${dir}`);
    console.log(`then write ${path.join(dir, 'resources', 'bin', MARKER)}`);
    console.log(`then run ${options.installer} --updated /S /D=${dir}`);
    console.log(`then run ${dir}\\Uninstall videodyne-check.exe /S /currentuser`);
    console.log(`then remove ${base}`);
  }
  // The plan is printed before the refusals so a dry run still shows what the run would do; the refusals
  // are what stops it either way, and a dry run that found one exits 1 rather than being read as a plan.
  for (const reason of refusals) console.error(`refused: ${reason}`);
  if (refusals.length > 0) return 1;
  if (options.dryRun) return 0;

  mkdirSync(dir, { recursive: true });
  let removed = false;
  try {
    const first = run(options.installer, ['/S', `/D=${dir}`], { timeout: 15 * 60 * 1000 });
    if (first.status !== 0) throw new Error(`${path.basename(options.installer)} exited ${first.status}: ${first.out.trim().split(/\r?\n/).pop()}`);

    // The config says the two apps are apart; the key the installer just wrote is where that becomes a
    // fact. A build made with -c.appId overridden on the command line would fail here, before the update.
    const registered = registration(uninstallKey);
    if (!registered) throw new Error(`the test install registered no key at ${uninstallKey}, so it is not the check build the config describes`);
    const installLocation = registered.installLocation || registration(installKey(checkGuid))?.installLocation || '';
    if (path.resolve(installLocation).toLowerCase() !== canonical(dir).toLowerCase()) {
      throw new Error(`the test install points at ${installLocation || 'no folder'} rather than ${dir}`);
    }
    const exe = path.join(dir, 'videodyne-check.exe');
    if (!existsSync(exe)) throw new Error(`${exe} is missing; the check build's executable is not the one the config names`);
    console.log(`installed ${path.basename(options.installer)} into ${dir}`);
    console.log(`registry  ${uninstallKey} (${registered.displayName}), InstallLocation ${installLocation}`);

    const bin = path.join(dir, 'resources', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, MARKER), 'this file must survive an update install\n');
    const before = files(bin).length;

    const second = run(options.installer, ['--updated', '/S', `/D=${dir}`], { timeout: 15 * 60 * 1000 });
    if (second.status !== 0) throw new Error(`${path.basename(options.installer)} --updated exited ${second.status}: ${second.out.trim().split(/\r?\n/).pop()}`);

    const after = files(bin).length;
    const marker = existsSync(path.join(bin, MARKER)) && readFileSync(path.join(bin, MARKER), 'utf8').startsWith('this file must survive');
    const kept = existsSync(path.join(base, KEEP));
    console.log(`resources\\bin ${before} file(s) before, ${after} file(s) after`);
    console.log(`marker ${marker ? 'present' : 'gone'}${kept ? `, and ${KEEP} was left beside the install` : ''}`);

    if (!marker) throw new Error(`the update removed ${path.join(bin, MARKER)}; the installer is deleting what the app fetched`);
    if (after < before) throw new Error(`the update left ${after} file(s) in resources\\bin where ${before} were there`);
    if (kept) throw new Error(`the update left ${path.join(base, KEEP)} behind instead of restoring it`);

    removed = uninstall(dir);
    if (!removed) throw new Error(`the test app did not uninstall; its directory and ${uninstallKey} are still there`);
    if (registration(uninstallKey)) throw new Error(`the test app left ${uninstallKey} registered after its own uninstaller ran`);
    console.log(`uninstall removed ${dir} and ${uninstallKey}`);
    return 0;
  } finally {
    // Only the check app's own uninstaller runs, and only from the temp directory this run created.
    if (!removed) uninstall(dir);
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** Run the test app's own uninstaller from `dir` and wait for the directory to go; false means it did not. */
function uninstall(dir) {
  if (!existsSync(dir)) return true;
  let found = [];
  try {
    found = readdirSync(dir).filter((name) => /^Uninstall .*\.exe$/i.test(name));
  } catch {
    return false;
  }
  if (found.length !== 1) return false;
  run(path.join(dir, found[0]), ['/S', '/currentuser'], { timeout: 5 * 60 * 1000 });
  // NSIS copies its uninstaller to %TEMP% and returns at once; the directory goes when that copy ends.
  const deadline = Date.now() + 2 * 60 * 1000;
  while (Date.now() < deadline) {
    if (!existsSync(dir)) return true;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  return !existsSync(dir);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
