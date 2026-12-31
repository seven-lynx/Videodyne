// Builds `roku/roku.zip` from the tree beside it, and reads the package back before anybody installs it.
//
// The build handed over on 2026-12-30 could not be installed. The box answered
//
//   Install Failure: Script directory "/source" does not exist in plugin.
//
// and the package it refused had 37 entries whose only `/` was the manifest at the root: an installer
// reads `source\keys.brs` as a file named `source\keys.brs`, so the package has no `source/` directory at
// all. Builds 50 and 51 were packed with `/` and installed, so the defect is the packer's, not the
// channel's - and it is invisible from this tree, because `roku/` on disk is correct and the zip is
// gitignored. `roku/README.md` step 2 is a `tar` line plus a hand-run read-back; this is that line as a
// command, with the read-back as its last act so a package that cannot be installed is never the one
// that gets handed out.
//
// Five conditions, in the order an installer would hit them, and the first one that fails is the exit:
//
//   the manifest is the first entry, because a package is read from its front;
//   every entry uses `/`, the one separator an installer treats as a directory;
//   `source/` is in the package, with its scripts under it;
//   `components/` is in the package, with its SceneGraph files under it;
//   a `source/preset.brs` the build carries answers no server and no key, because a preset is how a
//   tester's build arrives already knowing the server and this file lives in a repository.
//
// The preset is read as text rather than by running it: `presetServer()` and `presetKey()` are two
// `return ""` lines in this tree, and what a filled copy holds is a string between quotes.
//
//   node scripts/roku-pack.mjs                      # writes roku/roku.zip, prints the version line
//   node scripts/roku-pack.mjs --out X.zip          # somewhere else
//   node scripts/roku-pack.mjs --build 53           # a staged manifest at 53, the tree untouched
//   node scripts/roku-pack.mjs --bs-const perf=true # a staged manifest carrying a compile flag
//
// The zip is written here rather than by a platform tool, because both tools on this machine fail one of
// the two conditions: `tar -a` writes `/` and `Compress-Archive` writes `\` on PowerShell 5.1. A stored
// deflate is 60 lines and has no platform to disagree with.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The parts of `roku/` a package is built from; `roku/README.md`'s tar line names the same four. */
export const SOURCES = ['manifest', 'source', 'components', 'images'];

/** `key=value` per line, which is all a Roku manifest is. */
function fields(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return out;
}

/** Every file under the four roots, as `/` paths relative to `roku/`, the manifest first. */
export function collect(rokuDir) {
  const out = [];
  const walk = (abs, rel) => {
    for (const name of readdirSync(abs).sort()) {
      const full = path.join(abs, name);
      const child = rel ? `${rel}/${name}` : name;
      if (statSync(full).isDirectory()) walk(full, child);
      else out.push({ name: child, file: full });
    }
  };
  for (const root of SOURCES) {
    const full = path.join(rokuDir, root);
    if (!existsSync(full)) continue;
    if (statSync(full).isDirectory()) walk(full, root);
    else out.push({ name: root, file: full });
  }
  // The manifest is first: a package is read from its front, and the version is the first thing read.
  const at = out.findIndex((e) => e.name === 'manifest');
  if (at > 0) out.unshift(...out.splice(at, 1));
  return out;
}

/** What a filled `source/preset.brs` returns, as the two strings it holds, or nothing when it returns empty. */
export function presetAnswers(text) {
  const read = (name) => {
    const found = new RegExp(`function ${name}\\(\\s*\\)[^\\n]*\\n(?:[^\\n]*\\n)*?\\s*return\\s+"([^"]*)"`, 'i').exec(text);
    return found ? found[1].trim() : '';
  };
  return { server: read('presetServer'), key: read('presetKey') };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * The package, as bytes. `entries` is `[{ name, data }]` and every name is written exactly as given, so
 * the separator is the caller's decision and never the platform's.
 */
export function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const crc = crc32(data);
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const nameBytes = Buffer.from(name, 'utf8');

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28);
    local.push(header, nameBytes, body);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(0x0314, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0, 8);
    record.writeUInt16LE(method, 10);
    record.writeUInt16LE(0, 12);
    record.writeUInt16LE(0x21, 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(body.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(nameBytes.length, 28);
    record.writeUInt16LE(0, 30);
    record.writeUInt16LE(0, 32);
    record.writeUInt16LE(0, 34);
    record.writeUInt16LE(0, 36);
    record.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBytes);
    offset += header.length + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

/** The entries of a package, in the order they are written, with their bytes so a check can read them. */
export function readEntries(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('the package has no end-of-directory record');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('the package directory is cut short');
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const start = buffer.readUInt32LE(at + 42);
    const name = buffer.slice(at + 46, at + 46 + nameLength).toString('utf8');
    // A stored entry is its bytes; a deflated one is read by a package this tree wrote, and a check that
    // needs its bytes asks `inflateRawSync` for them rather than trusting the header.
    let data = Buffer.alloc(0);
    if (method === 0) {
      const localNameLength = buffer.readUInt16LE(start + 26);
      const localExtra = buffer.readUInt16LE(start + 28);
      data = buffer.slice(start + 30 + localNameLength + localExtra, start + 30 + localNameLength + localExtra + size);
    }
    out.push({ name, method, size, data, at: start });
    at += 46 + nameLength + extra + comment;
  }
  return out;
}

/** An entry's bytes: stored ones are already read, and a deflated one is inflated through its local header. */
function entryBytes(buffer, entry) {
  if (entry.method === 0) return entry.data;
  const nameLength = buffer.readUInt16LE(entry.at + 26);
  const extra = buffer.readUInt16LE(entry.at + 28);
  const size = buffer.readUInt32LE(entry.at + 18);
  const start = entry.at + 30 + nameLength + extra;
  return inflateRawSync(buffer.slice(start, start + size));
}

/** An entry's text, which is `entryBytes` decoded and is how a manifest or a preset is read. */
function entryText(buffer, entry) {
  return entryBytes(buffer, entry).toString('utf8');
}

/**
 * The read-back, run as the packer's last act and again by `node scripts/roku-package-check.mjs`.
 *
 * @param {Buffer} buffer the package
 * @param {object} [ports] `entries` to read a list the caller already has, `preset` for the text of a preset
 * @returns {{ ok: boolean, message: string }} the version line, or one sentence naming the first failure
 */
export function checkShape(buffer, ports = {}) {
  const entries = ports.entries ?? readEntries(buffer);

  const first = entries[0];
  if (!first || first.name !== 'manifest') {
    return { ok: false, message: `the first entry in the package is ${first ? first.name : 'nothing'}, so the installer reads a script where it wants the manifest` };
  }

  const backslash = entries.find((e) => e.name.includes('\\'));
  if (backslash) {
    return { ok: false, message: `${backslash.name} uses a backslash, so the package has no directory of that name and the install fails with Script directory "/source" does not exist in plugin.` };
  }

  const manifestText = ports.entries ? (ports.manifest ?? '') : entryText(buffer, first);
  const manifest = fields(manifestText);
  const version = `${manifest.major_version ?? '?'}.${manifest.minor_version ?? '?'} build ${manifest.build_version ?? '?'}`;

  if (!entries.some((e) => e.name.startsWith('source/') && e.name.endsWith('.brs'))) {
    return { ok: false, message: 'the package carries no source/*.brs, so the channel has no scripts' };
  }
  if (!entries.some((e) => e.name.startsWith('components/') || e.name === 'components')) {
    return { ok: false, message: 'the package carries no components/, so the scene has nothing to draw' };
  }

  const presetEntry = entries.find((e) => e.name === 'source/preset.brs');
  const presetText = ports.preset ?? (presetEntry ? entryText(buffer, presetEntry) : '');
  const answers = presetAnswers(presetText);
  if (answers.server !== '' || answers.key !== '') {
    return { ok: false, message: `source/preset.brs answers a server and a key, so this package carries its owner's address` };
  }

  return { ok: true, message: `roku ${version}` };
}

/** A byte comparison that treats a carriage return as nothing, because a blob committed on Windows may carry one and `.gitattributes` pins LF. */
function sameBytes(a, b) {
  if (a.equals(b)) return true;
  return a.toString('latin1').replace(/\r\n/g, '\n') === b.toString('latin1').replace(/\r\n/g, '\n');
}

/**
 * A finished package read against the tree beside it, entry by entry - the check a person runs before
 * handing a zip over, and the one `pack()` cannot make for itself.
 *
 * Five conditions: every entry is a file under the four roots; every file under them is in the package;
 * every entry is the tree's bytes; the package's manifest is the tree's, or a staged copy whose
 * `build_version` is above it; and the preset it carries answers no server and no key.
 *
 * @param {Buffer} buffer the package
 * @param {object} [ports] `root` for the tree to compare against
 * @returns {{ ok: boolean, message: string }}
 */
export function checkPackage(buffer, ports = {}) {
  const root = ports.root ?? path.join(ROOT, 'roku');
  const entries = readEntries(buffer);
  const tree = collect(root);
  const inPackage = new Set(entries.map((e) => e.name));
  const inTree = new Set(tree.map((f) => f.name));

  for (const entry of entries) {
    if (!inTree.has(entry.name)) {
      return { ok: false, message: `the package carries ${entry.name}, which is not a file under the four roots in ${root}` };
    }
  }
  for (const file of tree) {
    if (!inPackage.has(file.name)) {
      return { ok: false, message: `${file.name} is in the tree and not in the package, so the package is older than the last edit` };
    }
  }

  const packedManifest = entries.find((e) => e.name === 'manifest');
  if (!packedManifest) return { ok: false, message: 'the package carries no manifest' };
  const treeManifest = readFileSync(path.join(root, 'manifest'), 'utf8');
  const packedText = fields(entryText(buffer, packedManifest));
  const treeText = fields(treeManifest);
  const staged = packedText.build_version !== treeText.build_version;
  if (staged) {
    const above = Number(packedText.build_version) > Number(treeText.build_version);
    if (!above) {
      return { ok: false, message: `the package's build_version is ${packedText.build_version} and the tree's is ${treeText.build_version}, so the package is behind the tree` };
    }
  }

  for (const entry of entries) {
    if (entry.name === 'manifest' && staged) continue;
    const blob = readFileSync(path.join(root, ...entry.name.split('/')));
    if (!sameBytes(entryBytes(buffer, entry), blob)) {
      return { ok: false, message: `${entry.name} in the package is not the tree's ${entry.name}, so the package was packed before that edit` };
    }
  }

  const preset = entries.find((e) => e.name === 'source/preset.brs');
  const answers = presetAnswers(preset ? entryText(buffer, preset) : '');
  if (answers.server !== '' || answers.key !== '') {
    return { ok: false, message: "the package's source/preset.brs answers a server and a key, so it carries an owner address and a key" };
  }

  return { ok: true, message: `roku ${packedText.major_version ?? '?'}.${packedText.minor_version ?? '?'} build ${packedText.build_version ?? '?'}` };
}

/** The staged manifest: the tree's, with a build number or a compile flag written over it. */
function stagedManifest(text, { buildVersion, bsConst }) {
  let out = text;
  if (buildVersion !== undefined) {
    if (!/^build_version=/m.test(out)) throw new Error('roku/manifest carries no build_version to replace');
    out = out.replace(/^build_version=.*$/m, `build_version=${buildVersion}`);
  }
  if (bsConst !== undefined) {
    out = /^bs_const=/m.test(out)
      ? out.replace(/^bs_const=.*$/m, `bs_const=${bsConst}`)
      : `${out.replace(/\n?$/, '\n')}bs_const=${bsConst}\n`;
  }
  return out;
}

/**
 * Pack `roku/` into a package. Throws rather than writing one the device would refuse: a preset that
 * answers a server is the one case a repository build must never produce, and it is refused by the same
 * read-back that runs over the finished bytes, so there is one set of conditions and not two.
 *
 * @returns {{ ok: boolean, message: string }}
 */
export function pack(rokuDir, out, options = {}) {
  const files = collect(rokuDir);
  if (!files.some((f) => f.name === 'manifest')) throw new Error(`no manifest under ${rokuDir}, so there is nothing to pack`);

  const entries = files.map((f) => ({
    name: f.name,
    data: f.name === 'manifest'
      ? Buffer.from(stagedManifest(readFileSync(f.file, 'utf8'), options), 'utf8')
      : readFileSync(f.file),
  }));

  const preset = entries.find((e) => e.name === 'source/preset.brs');
  if (preset) {
    const answers = presetAnswers(preset.data.toString('utf8'));
    if (answers.server !== '' || answers.key !== '') {
      throw new Error('source/preset.brs answers a server and a key: a preset belongs to the tester it was built for, never to a package built from this tree');
    }
  }

  const bytes = zip(entries);
  const read = checkShape(bytes);
  if (!read.ok) throw new Error(read.message);
  writeFileSync(out, bytes);
  return read;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const flag = (name) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 && argv[at + 1] !== undefined ? argv[at + 1] : undefined;
  };
  const rokuDir = flag('roku') ?? path.join(ROOT, 'roku');

  // `--check` reads a finished package against the tree and writes nothing: the one command a person
  // runs over a zip that was built somewhere else.
  const check = flag('check');
  if (check !== undefined) {
    try {
      const read = checkPackage(readFileSync(path.resolve(check)), { root: rokuDir });
      console.log(read.ok ? `${read.message}, and the package is the tree` : read.message);
      if (!read.ok) process.exit(1);
    } catch (e) {
      console.error(`roku-pack: ${e.message}`);
      process.exit(1);
    }
    process.exit(0);
  }

  const out = path.resolve(flag('out') ?? path.join(rokuDir, 'roku.zip'));
  try {
    const read = pack(rokuDir, out, { buildVersion: flag('build'), bsConst: flag('bs-const') });
    console.log(`${read.message}, packed to ${out}`);
  } catch (e) {
    console.error(`roku-pack: ${e.message}`);
    process.exit(1);
  }
}
