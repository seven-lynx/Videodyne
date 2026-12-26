// Proves a built Windows setup keeps the binaries the app fetched into `resources\bin` across an update.
//
// The defect (2026-12-25): `Videodyne-Desktop-0.7.1-win-setup.exe --updated /S /D=<install dir>` over an
// existing install deleted `resources\bin` - ffmpeg, ffprobe, yt-dlp, Piper and its voices. Every install
// runs the previous build's uninstaller first (electron-builder's `installSection.nsh:52`), and that
// uninstaller removes the install directory whole (`uninstaller.nsh:169`). `packaging/installer.nsh` now
// renames `resources\bin` to a sibling before that call and back after the new files land.
//
// This runs the real thing and never the copy installed on this machine:
//
//   * both HKCU keys that name an installation are exported to `.reg` files and put back in a `finally`.
//     The uninstall key is deleted for the run, so no old uninstaller exists to reach the installed app;
//     the install key stays with its folder pointed at the run's own directory, which is what an update
//     over an existing copy reads. (An empty InstallLocation makes a silent setup of this build crash in
//     System.dll's known-folder call on this Windows build - the archived 0.1.0 crash report has the same
//     fault and offset. Pointing it at the run's own directory avoids a defect that is not this check's.)
//     The Start Menu and desktop shortcuts are copied and restored the same way;
//   * it refuses to run while a Videodyne process is alive, because a silent install closes one and a
//     viewer's stream must never stop for a test;
//   * everything else happens under one temporary directory, which is removed at the end.
//
//   node scripts/installer-bin-check.mjs [--installer <setup.exe>] [--first <older setup.exe>] [--dry-run]
//
// `--first` installs an older build into the same temporary directory before the update: that is the
// owner's own case, an update over a build whose uninstaller knows nothing about this fix. Without it the
// update is this build over itself. `--dry-run` prints the plan and the keys and shortcuts it would
// restore, and touches nothing.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNINSTALL_ROOT = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const NAME = 'Videodyne';
const MARKER = 'installer-bin-check.marker';
const KEEP = `${NAME}-bin-keep`;

const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options });
  return { status: typeof r.status === 'number' ? r.status : 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

/** The registry, split the way the installer reads it: uninstall keys name the old copy, the install key
 * holds the folder it went to. */
function keys() {
  const found = run('reg', ['query', UNINSTALL_ROOT, '/s', '/f', NAME]);
  const paths = [...new Set(found.out.match(/^HKEY_[^\r\n]+$/gm) ?? [])];
  const uninstall = paths.filter((key) => {
    const value = run('reg', ['query', key, '/v', 'DisplayName']);
    return new RegExp(`DisplayName\\s+REG_SZ\\s+${NAME}\\b`, 'i').test(value.out);
  });
  const install = [...new Set(uninstall.map((key) => `HKCU\\Software\\${key.split('\\').pop()}`))];
  return { uninstall, install };
}

function links() {
  const dirs = [
    path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(os.homedir(), 'Desktop'),
  ];
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth > 0) walk(full, depth - 1);
      else if (/^videodyne\b.*\.lnk$/i.test(e.name)) out.push(full);
    }
  };
  for (const dir of dirs) walk(dir, 1);
  return out;
}

/** A silent install closes a running app (electron-builder's CHECK_APP_RUNNING), so it must not be running. */
function running() {
  const list = run('tasklist', ['/NH']);
  return list.out.split(/\r?\n/).filter((line) => /^videodyne\.exe\b/i.test(line.trim()));
}

function files(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Where one install's worth of scratch may go: a silent install writes about a gigabyte, and a shell's
 * TEMP can point inside the checkout. `%LOCALAPPDATA%\Temp` is the user's own, outside the tree. */
function scratch() {
  const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp') : '';
  const inside = (base) => path.resolve(base).startsWith(`${path.resolve(ROOT)}${path.sep}`);
  for (const base of [local, os.tmpdir()]) if (base && existsSync(base) && !inside(base)) return base;
  return os.tmpdir();
}

function newest() {
  const dist = path.join(ROOT, 'desktop', 'dist');
  let entries;
  try { entries = readdirSync(dist); } catch { return null; }
  const found = entries
    .filter((name) => /-win-setup\.exe$/i.test(name))
    .map((name) => path.join(dist, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}

function parse(argv) {
  const options = { installer: null, first: null, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--installer') options.installer = argv[++i];
    else if (argv[i] === '--first') options.first = argv[++i];
    else if (argv[i] === '--dry-run') options.dryRun = true;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  options.installer = path.resolve(options.installer ?? newest() ?? '');
  if (!existsSync(options.installer)) throw new Error(`no setup executable at ${options.installer}; build one with \`npm --prefix desktop run dist:win\``);
  if (options.first) {
    options.first = path.resolve(options.first);
    if (!existsSync(options.first)) throw new Error(`no older setup executable at ${options.first}`);
  }
  return options;
}

function main(argv) {
  const options = parse(argv);
  const named = keys();
  const kept = links();
  const alive = running();
  const base = path.join(scratch(), `videodyne-bincheck-${process.pid}`);
  const dir = path.join(base, 'install');

  console.log(`installer ${options.installer}`);
  if (options.first) console.log(`first     ${options.first}`);
  console.log(`temp      ${dir}`);
  for (const key of named.uninstall) console.log(`registry  ${key} (exported, deleted for the run, imported back)`);
  for (const key of named.install) console.log(`registry  ${key} (exported, InstallLocation pointed at the temp install, imported back)`);
  for (const link of kept) console.log(`shortcut  ${link} (copied, restored)`);
  if (named.uninstall.length === 0) console.log('registry  no installed copy is registered, so this run starts from nothing');
  if (alive.length) throw new Error(`Videodyne is running (${alive[0].trim()}); close it first - a silent install closes it, and a viewer's stream must not stop for a test`);
  if (options.dryRun) {
    console.log(`would run ${options.installer} /S /D=${dir}`);
    console.log(`then write ${path.join(dir, 'resources', 'bin', MARKER)}`);
    console.log(`then run ${options.installer} --updated /S /D=${dir}`);
    return 0;
  }

  // The backup lives beside the install directory, never inside it: the update runs an uninstaller that
  // empties that directory, and it took an earlier version of this script's own backups with it.
  mkdirSync(dir, { recursive: true });
  const backup = path.join(base, '_backup');
  mkdirSync(backup, { recursive: true });
  const exported = [];
  const copied = [];
  try {
    for (const [i, key] of [...named.uninstall, ...named.install].entries()) {
      const file = path.join(backup, `key-${i}.reg`);
      if (run('reg', ['export', key, file, '/y']).status !== 0 || !existsSync(file)) {
        // A key this script cannot put back is a key it must not delete: the owner's copy stays
        // registered and the run stops with the reason rather than with a lost entry.
        throw new Error(`reg export ${key} failed, so nothing was deleted and nothing was installed`);
      }
      exported.push({ key, file });
    }
    for (const [i, link] of kept.entries()) {
      const file = path.join(backup, `link-${i}-${path.basename(link)}`);
      cpSync(link, file);
      copied.push({ link, file });
    }
    // The uninstall key is the one the old-version step reads, so it goes. The install key stays, with its
    // folder moved to the temporary directory: a silent setup whose InstallLocation is empty crashes in
    // System.dll's known-folder call on this Windows build (the archived 0.1.0 report has the same fault),
    // and pointing it at the run's own directory asks the installer the question this check is about.
    for (const key of named.uninstall) run('reg', ['delete', key, '/f']);
    for (const key of named.install) run('reg', ['add', key, '/v', 'InstallLocation', '/t', 'REG_SZ', '/d', dir, '/f']);

    const bin = path.join(dir, 'resources', 'bin');
    const first = options.first ?? options.installer;
    const one = run(first, ['/S', `/D=${dir}`], { timeout: 15 * 60 * 1000 });
    if (one.status !== 0) throw new Error(`${path.basename(first)} exited ${one.status}: ${one.out.trim().split(/\r?\n/).pop()}`);
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, MARKER), 'this file must survive an update install\n');
    const before = files(bin).length;
    console.log(`installed ${path.basename(first)} into ${dir}`);

    const two = run(options.installer, ['--updated', '/S', `/D=${dir}`], { timeout: 15 * 60 * 1000 });
    if (two.status !== 0) throw new Error(`${path.basename(options.installer)} --updated exited ${two.status}: ${two.out.trim().split(/\r?\n/).pop()}`);

    const after = files(bin).length;
    const marker = existsSync(path.join(bin, MARKER)) && readFileSync(path.join(bin, MARKER), 'utf8').startsWith('this file must survive');
    const leftover = existsSync(path.join(base, KEEP));
    console.log(`resources\\bin ${before} file(s) before, ${after} file(s) after`);
    console.log(`marker ${marker ? 'present' : 'gone'}${leftover ? ', and a keep directory was left beside the install' : ''}`);

    if (!marker) throw new Error(`the update removed ${path.join(bin, MARKER)}; the installer is deleting what the app fetched`);
    if (after < before) throw new Error(`the update left ${after} file(s) in resources\\bin where ${before} were there`);
    if (leftover) throw new Error(`the update left ${path.join(base, KEEP)} behind instead of restoring it`);
    return 0;
  } finally {
    // Anything the run registered points into the temporary directory; the owner's own entries go back.
    // Every step is attempted whatever the others did: a cleanup that stops at its first failure is how
    // one of these runs left the installed copy unregistered.
    try {
      const now = keys();
      for (const key of [...now.uninstall, ...now.install]) {
        const value = run('reg', ['query', key]);
        if (value.out.includes(base)) run('reg', ['delete', key, '/f']);
      }
    } catch { /* the import below is the part that must happen */ }
    for (const { file } of exported) {
      if (existsSync(file)) run('reg', ['import', file]);
    }
    for (const link of links()) {
      if (!copied.some((c) => c.link === link)) {
        try { rmSync(link, { force: true }); } catch { /* a shortcut left behind is not worth an exception */ }
      }
    }
    for (const { link, file } of copied) {
      if (!existsSync(file)) continue;
      mkdirSync(path.dirname(link), { recursive: true });
      cpSync(file, link);
    }
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
