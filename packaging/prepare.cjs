// Stages what electron-builder cannot name for itself, before packaging/electron-builder.yml packs the app
// (its `beforePack` hook). Three things are not in the installer by default and every one of them is a
// failure at launch rather than at build time: a plain Node runtime (the server cannot open `node:sqlite`
// on Electron's own Node - desktop/embedded.js:1-5), the server tree the window carries, and the DejaVu the
// drawtext filters name. Requires no dependencies and no `electron`, so the four-dependency contract holds
// and `node packaging/prepare.cjs --check` runs anywhere.
//
// It is `.cjs` because the repository root is `"type": "module"`: a `.js` file here would be ESM, and the
// hook electron-builder requires (and this file's own `require`s) are CommonJS.
//
// `node packaging/prepare.cjs --check` prints the plan and copies nothing; with no argument it stages
// `packaging/payload/`, which the yml takes as `resources/payload` (the layout desktop/embedded.js:78-84
// resolves: `payload/bin/node`, `payload/src/server.js`, `payload/public`, `payload/node_modules`).
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'payload');
// The NSIS page's own copy of the dependency pins (DEPI/S3): desktop/deps.js is the one table, and NSIS
// can only read `!define`s - so it is rendered here, beside the icon. `desktop/build` is the buildResources
// directory, which electron-builder adds to makensis' include path whenever `nsis.include` is set
// (NsisTarget.js:553-556), so `!include "dep-pins.nsh"` resolves without an absolute path in the yml.
const PINS = path.join(ROOT, 'desktop', 'build', 'dep-pins.nsh');
const NODE_NAME = process.platform === 'win32' ? 'node.exe' : 'node';
// startEmbedded (desktop/main.js) looks for this exact name, so a machine that has the font elsewhere can point at it.
const FONT_NAME = 'DejaVuSans-Bold.ttf';
// The three root files every installer and package carries (RR-30): the license, the notice, and the
// third-party list the build ships beside them.
const NOTICES = ['LICENSE', 'NOTICE', 'THIRD-PARTY.md'];
const FONT_SOURCES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/Library/Fonts/DejaVuSans-Bold.ttf',
];

/**
 * Everything the payload needs, as `{ what, from, to }` pairs. `from: null` is a piece this machine does
 * not have - a font is the only optional one, and it is printed rather than assumed.
 */
function plan(o = {}) {
  const root = o.root || ROOT;
  const out = o.out || OUT;
  const exists = o.exists || fs.existsSync;
  const steps = [{ what: 'node', from: o.nodeBin || process.execPath, to: path.join(out, 'bin', NODE_NAME) }];
  for (const dir of ['src', 'public', 'tools', 'node_modules']) {
    steps.push({ what: dir, from: path.join(root, dir), to: path.join(out, dir) });
  }
  steps.push({ what: 'package.json', from: path.join(root, 'package.json'), to: path.join(out, 'package.json') });
  for (const name of NOTICES) {
    steps.push({ what: name, from: path.join(root, name), to: path.join(out, name) });
  }
  const font = [o.fontSource, process.env.VIDEODYNE_FONT_SOURCE, ...FONT_SOURCES].filter(Boolean).find((f) => exists(f));
  steps.push(font
    ? { what: 'font', from: font, to: path.join(out, 'fonts', FONT_NAME) }
    : { what: 'font', from: null, to: null, skipped: `no ${FONT_NAME} on this machine, so the window takes the system font (startEmbedded, desktop/main.js)` });
  return steps;
}

/** What the caller got wrong, in the words of the command that fixes it. */
function missing(steps, exists) {
  const needed = steps.filter((s) => s.from && ['src', 'public', 'tools', 'package.json', 'node_modules', ...NOTICES].includes(s.what));
  return needed.filter((s) => !exists(s.from)).map((s) => `${s.what}: ${s.from} is not there`
    + (s.what === 'node_modules' ? ' - run `npm ci` at the repository root first' : ''));
}

/** Copy the plan onto disk. The output tree is cleared first, so a font or a file withdrawn from the plan is
 *  not left behind in a payload that is otherwise a copy of today. */
function stage(steps, o = {}) {
  const out = o.out || OUT;
  const rm = o.rm || fs.rmSync;
  const mkdir = o.mkdir || fs.mkdirSync;
  const cp = o.cp || fs.cpSync;
  const say = o.say || ((line) => console.log(line));
  rm(out, { recursive: true, force: true });
  for (const step of steps) {
    if (!step.from) {
      say(`[prepare] ${step.what}: skipped - ${step.skipped}`);
      continue;
    }
    mkdir(path.dirname(step.to), { recursive: true });
    cp(step.from, step.to, { recursive: true, dereference: true });
    say(`[prepare] ${step.what} -> ${path.relative(ROOT, step.to)}`);
  }
  return steps;
}

/**
 * The installer's view of the dependency table: `desktop/deps.js` renders its pins as `!define`s and this
 * writes them where `packaging/installer.nsh` includes them. A setup whose digests were copied by hand
 * would drift from the app's the first time either was re-pinned, so it is generated every pack.
 */
function writePins(o = {}) {
  const file = o.file || PINS;
  const text = o.text ? o.text() : require('../desktop/deps.js').nsisDefines();
  const mkdir = o.mkdir || fs.mkdirSync;
  const writeFile = o.writeFile || fs.writeFileSync;
  mkdir(path.dirname(file), { recursive: true });
  writeFile(file, text);
  return file;
}

/** electron-builder's hook: it awaits this before it copies `files` and `extraResources`. */
async function beforePack() {
  if (process.versions.electron) {
    throw new Error('[prepare] run me under Node, not Electron: process.execPath would be Electron itself');
  }
  const steps = plan();
  const absent = missing(steps, fs.existsSync);
  if (absent.length) throw new Error(`[prepare] cannot stage the payload\n  ${absent.join('\n  ')}`);
  stage(steps);
  console.log(`[prepare] dep-pins -> ${path.relative(ROOT, writePins())}`);
}

module.exports = beforePack;
module.exports.plan = plan;
module.exports.missing = missing;
module.exports.stage = stage;
module.exports.beforePack = beforePack;
module.exports.writePins = writePins;
module.exports.OUT = OUT;
module.exports.PINS = PINS;
module.exports.FONT_NAME = FONT_NAME;
module.exports.NOTICES = NOTICES;

if (require.main === module) {
  const check = process.argv.includes('--check');
  const steps = plan();
  const absent = missing(steps, fs.existsSync);
  for (const step of steps) {
    const line = step.from ? `${step.what}: ${step.from} -> ${step.to}` : `${step.what}: skipped - ${step.skipped}`;
    console.log(`[prepare] ${check ? 'would copy ' : 'copy '}${line}`);
  }
  console.log(`[prepare] ${check ? 'would write ' : 'writes '}${path.relative(ROOT, PINS)}`);
  if (absent.length) {
    console.error(`[prepare] ${absent.join('\n[prepare] ')}`);
    process.exit(1);
  }
  if (!check) beforePack().then(() => console.log(`[prepare] payload staged in ${path.relative(ROOT, OUT)}`))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
