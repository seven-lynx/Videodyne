import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A config directory of its own before anything that reads `cfg` is imported, so `saveLogo` writes into
// a temp folder and never into the owner's: `src/logos.js` pulls `config.js`, which settles its paths at
// import time, so everything below is a dynamic import. Same shape as `test/adpacks.test.js`.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-marks-'));
process.env.VIDEODYNE_CONFIG = dir;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { markFor, markStems, networkArtFile } = await import('../src/networkart.js');
const { logoFor, logoFile, saveLogo, removeLogo } = await import('../src/logos.js');
const { brandArt, brandArtStems } = await import('../src/channels.js');

// The corner bug draws a brand's own mark when nobody uploaded one: one PNG per brand in
// `public/networks/<stem>.png`, resolved through the rosters in `src/channels.js`. What this file holds
// is the contract between the two - a brand the roster names with no art is a channel that silently
// drops back to its name, which is the defect the shipped set exists to remove.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

/** Width and height from a PNG's IHDR, so a shipped mark is measured rather than trusted. */
const size = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

test('every brand the rosters name has a shipped mark, and it is a PNG at the size the bug draws', () => {
  const stems = brandArtStems();
  assert.ok(stems.length > 0, 'the roster named no brand at all');
  for (const stem of stems) {
    const file = networkArtFile(stem);
    assert.ok(file, `${stem} is on a roster but has no file in public/networks`);
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG', `${stem} is not a PNG`);
    const { width, height } = size(buf);
    assert.equal(width, 256, `${stem} is ${width} px wide, not the 256 the set ships at`);
    assert.ok(height > 0 && height <= 1024, `${stem} is ${width}x${height}, which is not a mark`);
  }
});

test('the shipped folder holds nothing the rosters do not name', () => {
  const shipped = fs.readdirSync(path.join('public', 'networks')).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual(shipped, markStems(), 'a mark ships for a brand no roster names, or one is missing');
});

test('a channel resolves to the mark of its own brand', () => {
  assert.equal(path.basename(markFor({ network: 'nightshade', kind: 'tv' })), 'nightshade.png');
  assert.equal(path.basename(markFor({ network: 'nightshade', kind: 'movie' })), 'nightshade.png', 'one brand is one mark across its channels');
  assert.equal(path.basename(markFor({ network: 'cadence', kind: 'radio' })), 'cadence.png');
  // An era id names up to three channels, so the medium decides which brand's mark it wears.
  assert.equal(path.basename(markFor({ network: 'neon', kind: 'movie' })), 'neon.png');
  assert.equal(path.basename(markFor({ network: 'neon', kind: 'music' })), 'vhs.png');
  assert.equal(path.basename(markFor({ network: 'neon', kind: 'radio' })), 'cassingle.png');
  assert.equal(path.basename(markFor({ network: 'backlot', kind: 'movie' })), 'backlot.png');
  assert.equal(path.basename(markFor({ network: 'the-spare', kind: 'tv' })), 'the-spare.png');
});

test('a channel with no brand answers nothing, so the name is drawn instead', () => {
  assert.equal(brandArt({}), null);
  assert.equal(brandArt({ network: '', kind: 'tv' }), null);
  assert.equal(brandArt({ network: 'a-studio', kind: 'tv' }), null, 'a studio is not a roster brand');
  assert.equal(brandArt({ network: 'nitrate', kind: 'tv' }), null, 'an era has no television brand');
  assert.equal(markFor({ network: null }), null);
  assert.equal(logoFor({ id: 4242 }), null);
});

test('an upload wins, and dropping it puts the brand mark back', () => {
  const id = 4242;
  const branded = { id, network: 'nightshade', kind: 'tv' };
  assert.ok(logoFor(branded).endsWith('nightshade.png'), 'the brand mark is what shows before an upload');
  assert.equal(saveLogo(id, PNG, 'image/png'), true);
  assert.ok(logoFor(branded).endsWith(`${id}.png`), 'an upload outranks the brand mark');
  removeLogo(id);
  assert.ok(logoFor(branded).endsWith('nightshade.png'), 'removing the upload falls back, it does not blank the corner');
});

test('a brand mark is not an upload, so the logo download still offers that channel one', () => {
  const id = 4243;
  assert.equal(logoFile(id), null);
  assert.ok(logoFor({ id, network: 'nightshade', kind: 'tv' }));
});

// `docs/network-art.md` is the one prompt source for the shipped marks: one row per roster stem.
// A brand the roster names with no prompt row has art nobody can regenerate to a direction, which is
// the gap this test closes.
test('the art direction carries a prompt row for every roster stem', () => {
  const doc = fs.readFileSync(path.join('docs', 'network-art.md'), 'utf8');
  const prompts = doc.split(/^## Prompts\s*$/m)[1] ?? '';
  const rows = new Map();
  for (const line of prompts.split(/\r?\n/)) {
    const match = /^\|\s*`([a-z0-9-]+)`\s*\|([^|]*)\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (match) rows.set(match[1], match[3]);
  }
  const stems = markStems();
  for (const stem of stems) {
    assert.ok(rows.has(stem), `${stem} is on a roster but has no prompt row in docs/network-art.md`);
    assert.ok(rows.get(stem).trim().length > 0, `${stem} has an empty prompt row in docs/network-art.md`);
  }
  const extra = [...rows.keys()].filter((stem) => !stems.includes(stem));
  assert.deepEqual(extra, [], 'docs/network-art.md has a prompt row for a stem no roster names');
});
