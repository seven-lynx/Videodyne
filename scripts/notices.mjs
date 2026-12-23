// Generates the dependency tables in THIRD-PARTY.md from the two lockfiles.
//
// The release audit (RR-13) found no dependency license list and no check behind one. The list
// is what ships, so it is derived from the lockfiles npm already writes instead of copied by
// hand: the server payload's production closure from `package-lock.json`, and the desktop's
// `electron-updater` closure plus Electron from `desktop/package-lock.json`. A package that
// names no license is refused rather than listed blank, and `--check` exits 1 when the page
// and the lockfiles disagree. Requires no dependency; run from the repository root:
//
//   node scripts/notices.mjs                         # rewrite the block in THIRD-PARTY.md
//   node scripts/notices.mjs --check                 # exit 0 only when the page is current
//   node scripts/notices.mjs --check --file <path>   # check another copy
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOC = 'THIRD-PARTY.md';
export const BEGIN = '<!-- BEGIN DEPENDENCIES -->';
export const END = '<!-- END DEPENDENCIES -->';

const SERVER_LOCK = 'package-lock.json';
const DESKTOP_LOCK = 'desktop/package-lock.json';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function resolveEntry(packages, fromKey, name) {
  let base = fromKey;
  for (;;) {
    const key = base === '' ? `node_modules/${name}` : `${base}/node_modules/${name}`;
    if (Object.prototype.hasOwnProperty.call(packages, key)) return key;
    if (base === '') return null;
    const cut = base.lastIndexOf('/node_modules/');
    base = cut === -1 ? '' : base.slice(0, cut);
  }
}

function byPackage(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  if (a.version !== b.version) return a.version < b.version ? -1 : 1;
  return 0;
}

/**
 * Every package a set of root dependencies reaches in a lockfile, with the license each entry
 * declares. `leaves` names roots whose own dependencies are install-time only (Electron's
 * download helpers do not ship inside the app), so only the named package is listed.
 *
 * A missing entry or a missing license is an error: a notice list that quietly drops a package
 * is a claim the page does not make.
 */
export function shipped(packages, roots, leaves = []) {
  const rows = new Map();
  const seen = new Set();
  const visit = (fromKey, name, walk) => {
    const key = resolveEntry(packages, fromKey, name);
    if (key === null) throw new Error(`no lockfile entry for ${name} (from ${fromKey || 'root'})`);
    if (seen.has(key)) return;
    seen.add(key);
    const entry = packages[key];
    const version = String(entry.version ?? '').trim();
    const license = String(entry.license ?? '').trim();
    if (version === '') throw new Error(`${name}: lockfile entry has no version`);
    if (license === '') throw new Error(`${name}@${version}: lockfile entry names no license`);
    rows.set(`${name}@${version}`, { name, version, license });
    if (walk) for (const dep of Object.keys(entry.dependencies ?? {})) visit(key, dep, true);
  };
  for (const name of roots) visit('', name, true);
  for (const name of leaves) visit('', name, false);
  return [...rows.values()].sort(byPackage);
}

/** The two lockfiles' shipped package lists, in the order the tables print them. */
export function sections(root = ROOT) {
  const server = readJson(path.join(root, SERVER_LOCK));
  const desktop = readJson(path.join(root, DESKTOP_LOCK));
  const prod = (lock) => Object.keys(lock.packages?.['']?.dependencies ?? {});
  const serverRoots = prod(server);
  const desktopRoots = prod(desktop);
  return [
    {
      lock: SERVER_LOCK,
      title: 'Server payload',
      note: '',
      rows: shipped(server.packages ?? {}, serverRoots),
    },
    {
      lock: DESKTOP_LOCK,
      title: 'Desktop app',
      note: 'The production closure of `electron-updater` plus `electron`, the desktop runtime.',
      rows: shipped(desktop.packages ?? {}, desktopRoots, ['electron']),
    },
  ];
}

function table(rows) {
  return [
    '| Package | Version | License |',
    '|---|---|---|',
    ...rows.map((row) => `| \`${row.name}\` | ${row.version} | ${row.license} |`),
  ].join('\n');
}

/** The whole generated block, markers included. Deterministic: only the lockfiles decide it. */
export function render(root = ROOT) {
  const parts = [];
  for (const section of sections(root)) {
    const head = `### ${section.title} (\`${section.lock}\`)`;
    parts.push([head, section.note, table(section.rows)].filter((part) => part !== '').join('\n\n'));
  }
  return `${BEGIN}\n${parts.join('\n\n')}\n${END}`;
}

/** The block the page carries between its markers, or null when either marker is missing. */
export function readBlock(text) {
  const start = text.indexOf(BEGIN);
  if (start === -1) return null;
  const end = text.indexOf(END, start);
  if (end === -1) return null;
  return text.slice(start, end + END.length);
}

/** `{ok, reason}`: whether a page's block equals a fresh render of the lockfiles. */
export function check(text, root = ROOT) {
  const expected = render(root);
  const found = readBlock(text);
  if (found === null) return { ok: false, reason: `${DOC} has no ${BEGIN} ... ${END} block` };
  if (found.replace(/\r\n/g, '\n') !== expected) {
    return {
      ok: false,
      reason: `${DOC} is stale against the lockfiles; run \`node scripts/notices.mjs\``,
    };
  }
  return { ok: true, reason: '' };
}

function argValue(argv, flag) {
  const at = argv.indexOf(flag);
  return at === -1 ? '' : (argv[at + 1] ?? '');
}

function main(argv = process.argv.slice(2), io = {}) {
  const root = io.root ?? ROOT;
  const say = io.say ?? ((line) => console.log(line));
  const fail = io.fail ?? ((line) => console.error(line));
  const target = argValue(argv, '--file') || path.join(root, DOC);
  const checkOnly = argv.includes('--check');

  let text;
  try {
    text = fs.readFileSync(target, 'utf8');
  } catch (error) {
    fail(`[notices] cannot read ${target}: ${error.message}`);
    return 1;
  }

  if (checkOnly) {
    let verdict;
    try {
      verdict = check(text, root);
    } catch (error) {
      fail(`[notices] ${error.message}`);
      return 1;
    }
    if (!verdict.ok) {
      fail(`[notices] ${verdict.reason}`);
      return 1;
    }
    say(`[notices] ok ${path.relative(root, target) || target}`);
    return 0;
  }

  let block;
  try {
    block = render(root);
  } catch (error) {
    fail(`[notices] ${error.message}`);
    return 1;
  }
  const found = readBlock(text);
  if (found === null) {
    fail(`[notices] ${target} has no ${BEGIN} ... ${END} block`);
    return 1;
  }
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END, start);
  const next = text.slice(0, start) + block + text.slice(end + END.length);
  if (next === text) {
    say(`[notices] ${path.relative(root, target) || target} is current`);
    return 0;
  }
  fs.writeFileSync(target, next, 'utf8');
  say(`[notices] wrote ${path.relative(root, target) || target}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
