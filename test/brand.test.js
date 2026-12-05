import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The identity plan (ID/I2) makes one JSON file the only place the name, the palette, the tagline and
// the ident copy are written. Nothing in `src/` reads it yet - the seam segment and ID/I5 wire the
// clients to it - so the file would drift unwatched until then, and the values it holds are exactly the
// ones a rename or a repaint would silently leave behind. Every case below pins the JSON against the
// surface it will replace, so the two cannot disagree the moment the wiring lands.
//
// Three values need a note. The eight ident colours are the ones `runIdent` picks from today: the
// 2026-11-27 palette ruling kept the art "art only", so repainting the runtime is a separate change and
// the file records what is on air rather than what the artwork uses. The chrome pair is that ruling's
// navy ground and gold text, which the plates already draw. And the closedown and resume lines are
// templates with a `{channel}` and a `{time}` hole, because the broadcaster fills them per channel.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));
const brand = JSON.parse(read('brand/brand.json'));

// `#1A3A9C` in the file, `0x1a3a9c` in an ffmpeg argument: one colour, two spellings.
const norm = (c) => c.replace(/^(?:#|0x)/i, '').toUpperCase();

test('brand.json parses and carries every block a client reads', () => {
  assert.equal(typeof brand.name, 'string');
  for (const key of ['onAir', 'wordmark', 'tagline', 'palette', 'ident', 'assets']) {
    assert.ok(brand[key], `brand.json has no ${key}`);
  }
  assert.ok(brand.palette.art && brand.palette.chrome, 'the palette is split into art and chrome');
  assert.ok(Object.keys(brand.assets).length > 0, 'the asset manifest is empty');
  assert.ok(brand.onAir.startsWith(brand.name), 'the on-air name is the product name plus a word');
});

test('the name and the wordmark are the two spellings the clients already show', () => {
  // The wordmark is one word with a capital V and eight lowercase letters, which is what the artwork
  // draws; an upper-case `VIDEODYNE` in a launcher or a document would be a second spelling.
  assert.equal(brand.wordmark.text, brand.name);
  assert.equal(brand.wordmark.text, 'Videodyne');
  const html = read('public/index.html');
  assert.ok(html.includes(`<title>${brand.name}</title>`), 'the document title names the product');
  const alts = [...html.matchAll(/alt="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(alts.filter((a) => a === brand.name).length >= 2, 'the logo and the no-signal images name it');
  // The installer's identity is the build config in `packaging/` since D4, read as text: a YAML parse would
  // mean a dependency, and the four the server carries are a contract.
  const desktop = read('packaging/electron-builder.yml');
  assert.match(desktop, new RegExp(`^productName: ${brand.name}$`, 'm'), 'the installer is named after the product');
  assert.match(desktop, new RegExp(`^appId: com\\.${brand.name.toLowerCase()}\\.`, 'm'), 'and so is the install id');
  const android = read('android/app/src/main/res/values/strings.xml').match(/name="app_name">([^<]+)</);
  assert.equal(android && android[1], brand.name, 'the launcher label is the product name');
});

test('the tagline is the line the README already ships', () => {
  assert.equal(brand.tagline, 'Always something on.');
  // The hero image's alt text is the one place the line is written today; when I4 replaces the README
  // the JSON is what the new copy is read from, so the two may not disagree in the meantime.
  assert.ok(read('README.md').includes(brand.tagline), 'the hero alt text carries the tagline');
});


test('the support link is one account in every file that carries it', () => {
  // Three files, five places (`docs/BRAND.md`, "The support link"). The README this fork inherited
  // named the parent project's account, so every click on the badge, the Sponsor button or the
  // issue-chooser card paid somebody else - a coffee bought through this repository. A mismatch here
  // is that defect coming back.
  const SUPPORT = 'https://buymeacoffee.com/7lynx';
  const readme = read('README.md');
  assert.equal(readme.split(SUPPORT).length - 1, 3,
    'the README carries the link by the headline, in the FAQ and in the support section');
  assert.match(read('.github/FUNDING.yml'), /^buy_me_a_coffee: 7lynx$/m,
    'the Sponsor button points at the same account');
  assert.ok(read('.github/ISSUE_TEMPLATE/config.yml').includes(`url: ${SUPPORT}`),
    'and so does the card in the issue chooser');
  for (const file of ['README.md', '.github/FUNDING.yml', '.github/ISSUE_TEMPLATE/config.yml']) {
    assert.ok(!read(file).includes('succinctrecords'), `${file} still names the account it inherited`);
  }
  assert.ok(!readme.toLowerCase().includes('launchorbit'), 'and no launch badge is left in the README');
});


test('the chrome pair is the one the runtime plates draw', () => {
  const bc = read('src/broadcaster.js');
  const hex = (c) => `0x${norm(c).toLowerCase()}`;
  assert.ok(bc.includes(`c=${hex(brand.palette.chrome.ground)}`),
    'the audio background and the live-radio ground draw the recorded ground');
  assert.ok(bc.includes(`fontcolor=${hex(brand.palette.chrome.accent)}`),
    'the audio label, the sign-off time line and the ident name draw the recorded accent');
  // The ident's accent and the chrome accent are one colour: a repaint that changed one and not the
  // other would leave the channel number in a different gold from the name under it.
  assert.equal(norm(brand.ident.accent), norm(brand.palette.chrome.accent));
  // The plate and the chrome ground are one navy, which is why three assets can carry an opaque plate
  // and still look like the same broadcast.
  assert.equal(norm(brand.palette.art.navyPlate), norm(brand.palette.chrome.ground));
  const art = Object.entries(brand.palette.art);
  assert.equal(art.length, 9, 'the art palette is the brief\'s nine roles');
  for (const [role, hex] of art) assert.match(hex, /^#[0-9A-F]{6}$/, `${role} is not a six-digit hex`);
  assert.equal(new Set(art.map(([, hex]) => hex)).size, art.length, 'no role repeats a colour');
});


test('the ident record rebuilds the lines the broadcaster writes today', () => {
  const bc = read('src/broadcaster.js');
  const list = bc.match(/const colours = \[([^\]]+)\]/);
  assert.ok(list, 'runIdent still picks from a colour list');
  const drawn = [...list[1].matchAll(/'([^']+)'/g)].map((m) => norm(m[1]));
  assert.deepEqual(brand.ident.colours.map(norm), drawn, 'the recorded colours are the eight on air');
  assert.equal(brand.ident.colours.length, 8);
  // The broadcaster fills the templates from the channel and the sign-off time, so the fixed words are
  // what has to match: `${this.chInfo().name} has closed down for the night` and the resume line.
  assert.ok(bc.includes(`\${this.chInfo().name}${brand.ident.closedown.replace('{channel}', '')}`),
    'the closedown template is the line the sign-off writes');
  assert.ok(brand.ident.resume.startsWith('Programmes resume at ') && bc.includes('Programmes resume at ${st.signOffTo}'),
    'the resume template is the line the sign-off writes');
  assert.ok(bc.includes(`label: '${brand.ident.liveRadio}'`), 'the radio label is the recorded one');
  assert.equal(norm(brand.ident.text), 'FFFFFF', 'the channel number is white, as on air');
});


test('every asset master, its copies and the surfaces that refer to it exist', () => {
  for (const [role, a] of Object.entries(brand.assets)) {
    if (a.master) assert.ok(exists(a.master), `${role}: no master at ${a.master}`);
    for (const c of a.copies) assert.ok(exists(c.to), `${role}: nothing copied to ${c.to}`);
    for (const p of a.usedBy) assert.ok(exists(p), `${role}: ${p} does not exist`);
  }
  // A master nothing claims, or a public image no master feeds, is an asset the regenerate step will
  // forget: the manifest has to account for the directories it is the index of.
  const masters = Object.values(brand.assets).map((a) => a.master).filter(Boolean);
  assert.equal(new Set(masters).size, masters.length, 'no master is claimed twice');
  const pngs = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.png')).map((f) => `${dir}/${f}`);
  assert.deepEqual([...masters].sort(), pngs('Images/Assets').sort(), 'every master in Images/Assets is in the manifest');
  const copies = new Set(Object.values(brand.assets).flatMap((a) => a.copies.map((c) => c.to)));
  assert.deepEqual(pngs('public/img').filter((p) => !copies.has(p)), [], 'every public image is a copy of a master');
});

