// Checks that `roku/roku.zip` is a package of the tree beside it, at a build the television will take.
//
// `roku/README.md` step 2 builds the zip and then hands the reader a second, silent task: open the zip,
// read the `manifest` copy inside it, and compare that number to the one on `origin/main`. A zip built
// before the last source edit reads exactly like a fix that did nothing, and an install at the same or a
// lower `build_version` is declined by the Roku with no message about it. Neither the suite nor the
// channel can see either mistake, because both live in the package rather than in the source.
//
// Six conditions, in the order the reader would hit them, and the first one that fails is the exit:
//
//   no `roku/roku.zip` in the channel's own folder;
//   the `manifest` inside it differs from `roku/manifest`;
//   its `build_version` is below `origin/main`'s, so the package predates the one main ships;
//   it is a new bump (above `origin/main`) that is not above the build the television holds;
//   a file under `roku/manifest`, `roku/source`, `roku/components` or `roku/images` is newer than the zip;
//   an entry inside the zip differs, byte for byte, from the committed blob of the same path.
//
// The last one is the one a line ending reaches: eight Roku files were committed CRLF on 2026-12-26, so a
// zip packed from that tree carried bytes no committed blob held, and the manifest check above could not
// see it because it compares text. A package is the tree only when every entry is the blob.
//
// A zip whose `build_version` equals `origin/main`'s is the shipped package, not a stale one: the
// build the television holds cannot be known from a version alone, because a staging copy raises
// it without merging. `docs/notes/roku-test-build-handoff.md` is that record, and it is read only
// for a bump above main. There is no Roku tag family to read instead (`git tag -l "roku*"` is
// empty), so the note is the source.
//
// It prints `roku <major>.<minor> build <n>` and exits 0, or prints one sentence and exits 1. No
// dependency; run from the repository root:
//
//   node scripts/roku-package-check.mjs
//
// The process runner and the file reads are the injected ports below, so `test/roku-package-check.test.js`
// reaches every failure without a zip, a git remote or a clock.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The parts of `roku/` the package is built from; `roku/README.md`'s tar line names the same four. */
const SOURCES = ['roku/manifest', 'roku/source', 'roku/components', 'roku/images'];

/** `key=value` per line, which is all a Roku manifest is. */
function fields(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

/** Equal as text, not as bytes: a zip written on Windows may carry CRLF into an LF file. */
const same = (a, b) => a.replace(/\r\n/g, '\n').trimEnd() === b.replace(/\r\n/g, '\n').trimEnd();

function defaultRun(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return {
    status: typeof result.status === 'number' ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.error ? String(result.error.message) : (result.stderr ?? ''),
  };
}

/** The same runner with a Buffer on stdout, for the one comparison that is about bytes rather than text. */
function defaultRunBytes(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, maxBuffer: 1 << 28 });
  return {
    status: typeof result.status === 'number' ? result.status : 1,
    stdout: result.stdout ?? Buffer.alloc(0),
    stderr: result.error ? String(result.error.message) : String(result.stderr ?? ''),
  };
}

/** A file is itself; a directory is every file under it, so one port answers both shapes. */
function defaultFiles(target) {
  let info;
  try {
    info = statSync(target);
  } catch {
    return [];
  }
  if (!info.isDirectory()) return [target];
  const out = [];
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    out.push(...(entry.isDirectory() ? defaultFiles(full) : [full]));
  }
  return out;
}

/** The build the television is documented to hold, or NaN when no note says. */
export function documentedTvBuild(text) {
  const after = /the television holds build\s+(\d+)/i.exec(text);
  if (after) return Number(after[1]);
  const at = text.search(/the build the television holds/i);
  if (at >= 0) {
    const before = [...text.slice(0, at).matchAll(/build\s+(\d+)/gi)];
    if (before.length > 0) return Number(before[before.length - 1][1]);
  }
  return Number.NaN;
}

/**
 * @param {object} [ports] `{ root, run, exists, readText, mtimeMs, files, tvBuild }`, every one optional.
 * @returns {{ ok: boolean, message: string }} the version line, or one sentence naming the first failure.
 */
export function checkPackage(ports = {}) {
  const {
    root = ROOT,
    run = defaultRun,
    runBytes = defaultRunBytes,
    exists = existsSync,
    readText = (file) => readFileSync(file, 'utf8'),
    mtimeMs = (file) => statSync(file).mtimeMs,
    files = defaultFiles,
    tvBuild,
  } = ports;
  const tv = tvBuild ?? (() => {
    try {
      return documentedTvBuild(readText(path.join(root, 'docs', 'notes', 'roku-test-build-handoff.md')));
    } catch {
      return Number.NaN;
    }
  });

  const zip = path.join(root, 'roku', 'roku.zip');
  const manifest = path.join(root, 'roku', 'manifest');

  if (!exists(zip)) {
    return { ok: false, message: 'no roku/roku.zip, so there is no package to check' };
  }

  const packed = run('tar', ['-xOf', zip, 'manifest'], root);
  if (packed.status !== 0) {
    return { ok: false, message: `tar could not read manifest out of roku/roku.zip: ${(packed.stderr.trim().split(/\r?\n/)[0] || 'no output')}` };
  }

  const tree = readText(manifest);
  if (!same(packed.stdout, tree)) {
    return { ok: false, message: 'the manifest inside roku/roku.zip differs from roku/manifest, so the package was built before the last edit' };
  }

  const packedFields = fields(packed.stdout);
  const build = Number(packedFields.build_version);
  if (!Number.isInteger(build)) {
    return { ok: false, message: 'the manifest inside roku/roku.zip carries no integer build_version, so a Roku cannot tell the builds apart' };
  }

  const base = run('git', ['show', 'origin/main:roku/manifest'], root);
  if (base.status !== 0) {
    return { ok: false, message: `git could not read origin/main's roku/manifest: ${(base.stderr.trim().split(/\r?\n/)[0] || 'no output')}` };
  }
  const baseBuild = Number(fields(base.stdout).build_version);
  if (Number.isInteger(baseBuild)) {
    if (build < baseBuild) {
      return { ok: false, message: `the package's build_version ${build} is below origin/main's ${baseBuild}, so the package was built before the one main ships` };
    }
    if (build > baseBuild) {
      const held = tv();
      if (Number.isInteger(held) && build <= held) {
        return { ok: false, message: `the package's build_version ${build} is not above the build the television holds (${held}), so the installer would decline it` };
      }
    }
  }

  const zipTime = mtimeMs(zip);
  const sources = SOURCES.flatMap((rel) => files(path.join(root, rel))).sort();
  const stale = sources.find((file) => mtimeMs(file) > zipTime);
  if (stale) {
    return { ok: false, message: `${path.relative(root, stale).split(path.sep).join('/')} is newer than roku/roku.zip, so the package was built before that edit` };
  }

  // Every entry, byte for byte, against the blob of the same path. A zip packed from a working tree with
  // CRLF in it differs here and nowhere above: the manifest reads the same as text, the mtimes are a new
  // pack's, and only the bytes say which tree the package is.
  const listed = run('tar', ['-tf', zip], root);
  if (listed.status !== 0) {
    return { ok: false, message: `tar could not list roku/roku.zip: ${(listed.stderr.trim().split(/\r?\n/)[0] || 'no output')}` };
  }
  const entries = listed.stdout.split(/\r?\n/).filter((line) => line !== '' && !line.endsWith('/'));
  for (const entry of entries) {
    const packed = runBytes('tar', ['-xOf', zip, entry], root);
    if (packed.status !== 0) {
      return { ok: false, message: `tar could not read ${entry} out of roku/roku.zip: ${(packed.stderr.trim().split(/\r?\n/)[0] || 'no output')}` };
    }
    const blob = runBytes('git', ['cat-file', 'blob', `HEAD:roku/${entry}`], root);
    if (blob.status !== 0) {
      return { ok: false, message: `roku/roku.zip carries ${entry}, which is not a committed file under roku/, so no blob can be compared` };
    }
    if (!Buffer.from(packed.stdout).equals(Buffer.from(blob.stdout))) {
      return { ok: false, message: `the entry ${entry} inside roku/roku.zip differs from the committed roku/${entry}, so the package was packed from a tree that is not this commit` };
    }
  }

  return { ok: true, message: `roku ${packedFields.major_version ?? '?'}.${packedFields.minor_version ?? '?'} build ${build}` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { ok, message } = checkPackage();
  (ok ? console.log : console.error)(message);
  process.exitCode = ok ? 0 : 1;
}
