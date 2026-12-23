// The headless artefact (PI/P1, 2026-12-02): `build-server.mjs` over this module, so the architecture, the
// version and the artefact's own name are parsed in one place. The Pi's *other* package is not built here -
// it is the desktop app's own `deb` target (`dist:pi` in `desktop/package.json`), which installs the menu
// entry, the icon and the `/usr/bin` command from electron-builder's templates; a hand-built kiosk tree for
// the same payload was retired on 2026-12-05.
// `packaging/versions.json` is the single version source (PLAN ruling 14: the
// fork's release line is the product version, and the two upstream-owned manifests stay pinned) and
// `packaging/matrix.json` is the build matrix, which may not contradict the container: docker.yml:48
// already builds `linux/amd64,linux/arm64` and is frozen (R5), so those two are the only two here.
//
// `node packaging/build-server.mjs --arch arm64 --dry-run` prints the plan and touches nothing; with no
// `--dry-run` it stages the deb tree under `packaging/out/` and calls `dpkg-deb --build`, which only a
// Linux box has. The payload rows are the layout P2 and P3 name - this is the skeleton they extend, and
// like packaging/prepare.cjs it requires no dependencies, so the four-dependency contract holds.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const OUT = path.join(HERE, 'out');
// The headless deb installs the payload at the root of this prefix. The Pi's app package installs itself
// wherever electron-builder puts it (`/opt/<name>` plus `/usr/bin`), and never under this one.
const PREFIX = '/usr/lib/videodyne';
// What a deb needs beside its payload: the unit it installs and the three scripts dpkg runs around it.
// They land outside the prefix, which is why `support()` is a second row set and `payload()` stays
// "everything under /usr/lib/videodyne" - a test pins exactly that.
const UNIT = 'videodyne-server.service';
const SYSTEMD = '/lib/systemd/system';
const DEB = path.join(HERE, 'deb');

/** What the caller got wrong, as a sentence and exit code 2 - never a stack trace. */
export class UsageError extends Error {}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The single version source: one number for every artefact this tree builds. */
export function versions(file = path.join(HERE, 'versions.json')) {
  return readJson(file);
}

/** The build matrix: two platforms, two architectures, the headless artefact. */
export function matrix(file = path.join(HERE, 'matrix.json')) {
  return readJson(file);
}

/** `--arch` is the one required argument; `--dry-run` prints and stages nothing. Unknown flags are an
 *  error rather than ignored, because a mistyped `--arc` would otherwise build the default silently. */
export function parseArgs(argv = [], known) {
  const o = { arch: null, dryRun: false, help: false, out: null, maintainer: process.env.VIDEODYNE_MAINTAINER || null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run' || a === '--check') o.dryRun = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--arch') o.arch = argv[++i] ?? null;
    else if (a.startsWith('--arch=')) o.arch = a.slice('--arch='.length);
    else if (a === '--out') o.out = argv[++i] ?? null;
    else if (a.startsWith('--out=')) o.out = a.slice('--out='.length);
    else if (a === '--maintainer') o.maintainer = argv[++i] ?? null;
    else if (a === '--node-bin') o.nodeBin = argv[++i] ?? null;
    else throw new UsageError(`unknown argument ${a}`);
  }
  if (o.help) return o;
  const arches = known || Object.keys(matrix().arches);
  if (!o.arch) throw new UsageError(`--arch is required, one of ${arches.join(', ')}`);
  if (!arches.includes(o.arch)) throw new UsageError(`--arch ${o.arch} is not one of ${arches.join(', ')}`);
  return o;
}

/** The deb's identity: the name it is called, the number it carries, the architecture it claims. */
export function resolve(artefact, o = {}) {
  const m = o.matrix || matrix();
  const v = o.versions || versions();
  const a = m.artefacts[artefact];
  if (!a) throw new UsageError(`no artefact named ${artefact} in packaging/matrix.json`);
  const row = m.arches[o.arch];
  if (!row) throw new UsageError(`no architecture named ${o.arch} in packaging/matrix.json`);
  const version = v[artefact] || v.version;
  const stem = `${a.package}_${version}_${row.dpkg}`;
  const out = path.resolve(o.out || OUT);
  return {
    artefact, package: a.package, version, arch: o.arch, dpkgArch: row.dpkg,
    node: row.node, depends: a.depends, description: a.description,
    file: path.join(out, `${stem}.deb`), dir: path.join(out, stem),
  };
}

/** The control file, as dpkg wants it. `Depends: ffmpeg` is D2: a full encoder build measures 417 MB
 *  against a 300 MB installer ceiling, so no package carries one. The maintainer is the one field this
 *  tree cannot answer for itself - it is printed as a placeholder and refused by a real build. */
export function control(r, o = {}) {
  const who = o.maintainer || '(set VIDEODYNE_MAINTAINER or pass --maintainer "Name <email>")';
  return [
    `Package: ${r.package}`,
    `Version: ${r.version}`,
    `Architecture: ${r.dpkgArch}`,
    `Maintainer: ${who}`,
    `Depends: ${r.depends}`,
    'Section: video',
    'Priority: optional',
    `Description: ${r.description}`,
  ].join('\n') + '\n';
}

/** Everything the headless deb installs, as `{ what, from, to }` pairs - the shape packaging/prepare.cjs
 *  already uses, and P2's layout: the bundled aarch64/x64 Node, the server's four directories, and the
 *  production `node_modules`. `tools/` ships because the `mvtool` / `mvdl` utilities are documented on
 *  their own (`tools/README.md`), not because `src/` imports from it. */
export function payload(r, o = {}) {
  const root = path.resolve(o.root || ROOT);
  const to = (p) => path.posix.join(PREFIX, p);
  const node = o.nodeBin || path.join(root, 'packaging', 'cache', r.node, 'bin', 'node');
  return [
    { what: 'node', from: node, to: to('bin/node'), hint: `unpack ${r.node} into packaging/cache/ (P2) or pass --node-bin` },
    { what: 'src', from: path.join(root, 'src'), to: to('src') },
    { what: 'public', from: path.join(root, 'public'), to: to('public') },
    { what: 'tools', from: path.join(root, 'tools'), to: to('tools'), hint: 'the mvtool / mvdl utilities the docs describe' },
    { what: 'node_modules', from: path.join(root, 'node_modules'), to: to('node_modules'), hint: 'run `npm ci` at the repository root first' },
    { what: 'package.json', from: path.join(root, 'package.json'), to: to('package.json') },
    { what: 'LICENSE', from: path.join(root, 'LICENSE'), to: to('LICENSE') },
    { what: 'NOTICE', from: path.join(root, 'NOTICE'), to: to('NOTICE') },
    { what: 'THIRD-PARTY.md', from: path.join(root, 'THIRD-PARTY.md'), to: to('THIRD-PARTY.md') },
  ];
}

/** The package's own files, as `{ what, from, to }` pairs. `payload()` cannot carry these: the unit
 *  installs under `/lib/systemd/system` and the scripts under `DEBIAN/`, and dpkg will not run a maintainer
 *  script without the executable bit - so each script row carries its `mode` and `stage()` applies it. */
export function support() {
  const at = (file) => path.join(DEB, file);
  const row = (what, file, to, mode) => ({ what, from: at(file), to, kind: 'support', ...(mode ? { mode } : {}) });
  return [
    row('unit', UNIT, path.posix.join(SYSTEMD, UNIT)),
    row('postinst', 'postinst', 'DEBIAN/postinst', 0o755),
    row('prerm', 'prerm', 'DEBIAN/prerm', 0o755),
    row('postrm', 'postrm', 'DEBIAN/postrm', 0o755),
  ];
}

/** What is missing, in the words of the command that fixes it. Nothing is guessed into existence. */
export function missing(rows, exists = fs.existsSync) {
  return rows.filter((s) => s.from && !exists(s.from))
    .map((s) => `${s.what}: ${s.from} is not there${s.hint ? ` - ${s.hint}` : ''}`);
}

/** Write the deb tree: the payload rows, then `DEBIAN/control`. A row's `to` is where the file lands on
 *  the Pi, so the tree root is prefixed here and the plan reads the way `dpkg -c` will. The output
 *  directory is cleared first, so a row withdrawn from the plan is not left behind in a package that is
 *  otherwise a copy of today. A row with a `mode` is a maintainer script, and dpkg silently refuses one it
 *  cannot execute - hence the chmod rather than whatever the checkout happened to hand the copy. */
export function stage(r, rows, o = {}) {
  const rm = o.rm || fs.rmSync;
  const mkdir = o.mkdir || fs.mkdirSync;
  const cp = o.cp || fs.cpSync;
  const write = o.write || fs.writeFileSync;
  const chmod = o.chmod || fs.chmodSync;
  const say = o.say || ((line) => console.log(line));
  const inside = (p) => path.join(r.dir, p.replace(/^\/+/, ''));
  rm(r.dir, { recursive: true, force: true });
  for (const row of rows) {
    if (!row.from) continue;
    mkdir(path.dirname(inside(row.to)), { recursive: true });
    cp(row.from, inside(row.to), { recursive: true, dereference: true });
    if (row.mode) chmod(inside(row.to), row.mode);
    say(`[build] ${row.what} -> ${row.to}`);
  }
  mkdir(inside('DEBIAN'), { recursive: true });
  write(inside(path.posix.join('DEBIAN', 'control')), control(r, o));
  say('[build] control -> DEBIAN/control');
  return r.dir;
}

/** `dpkg-deb --build`, and its exit code is the answer - never stderr. `--root-owner-group` makes every
 *  entry root:root inside the archive, which is what a package must carry; without it a build run as a
 *  normal user either needs fakeroot or ships that user's ids. */
export function deb(r, o = {}) {
  const run = o.spawn || spawnSync;
  const done = run('dpkg-deb', ['--root-owner-group', '--build', r.dir, r.file], { stdio: 'inherit' });
  if (done.error) return { code: 1, why: `no dpkg-deb on this machine (${done.error.code}); it ships with dpkg, so a deb is built on Debian or in the container` };
  return { code: done.status ?? 1, why: done.status ? `dpkg-deb exited ${done.status}` : null };
}

/** The two commands, in the words that print them. */
export function usage(artefact) {
  return [
    `usage: node packaging/build-${artefact}.mjs --arch <arm64|amd64> [--dry-run]`,
    '         [--out DIR] [--maintainer "Name <email>"] [--node-bin PATH]',
    '',
    '  --dry-run   print the artefact, its control file and its payload rows, and write nothing',
  ].join('\n');
}

/** The command itself: resolve, print, and only write when asked and able. The exit code is the answer -
 *  2 for what the caller got wrong, 1 for what the machine cannot do, and dpkg-deb's own code otherwise. */
export function main(artefact, argv = [], io = {}) {
  const say = io.say || ((line) => console.log(line));
  const fail = io.fail || ((line) => console.error(line));
  let o;
  try {
    o = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    fail(`[build] ${error.message}`);
    fail(usage(artefact));
    return 2;
  }
  if (o.help) {
    say(usage(artefact));
    return 0;
  }
  const r = resolve(artefact, { arch: o.arch, out: o.out });
  const rows = [...payload(r, { nodeBin: o.nodeBin }), ...support()];
  const absent = missing(rows, io.exists || fs.existsSync);
  say(`[build] ${r.package} ${r.version} ${r.dpkgArch}${o.dryRun ? ' - dry run, nothing is written' : ''}`);
  say(`[build] artefact ${r.file}`);
  for (const line of control(r, o).trimEnd().split('\n')) say(`[build] control  ${line}`);
  for (const row of rows) say(`[build] ${row.kind || 'payload'}  ${row.what}: ${row.from} -> ${row.to}`);
  for (const line of absent) say(`[build] absent   ${line}`);
  if (o.dryRun) return 0;
  if (!o.maintainer) {
    fail('[build] the control file needs a Maintainer: set VIDEODYNE_MAINTAINER or pass --maintainer "Name <email>"');
    return 1;
  }
  if (absent.length) {
    fail(`[build] cannot stage the payload\n  ${absent.join('\n  ')}`);
    return 1;
  }
  stage(r, rows, { maintainer: o.maintainer });
  const done = deb(r);
  if (done.code) {
    fail(`[build] ${done.why}`);
    return done.code;
  }
  say(`[build] ${r.file}`);
  return 0;
}

