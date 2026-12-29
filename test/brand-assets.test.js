import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pngSize, plan, check } from '../brand/export.mjs';

// The identity plan (ID/I3) makes one command the only way an asset copy is made, and `check` is what
// that command proves itself with. So the cases here are about the tree as it stands, not about a
// fixture: a copy that is not its master is a client showing old art, and it has already happened
// once - both 1024 px icons were 60 KB heavier re-encodes of an older master, and the launcher
// shipped them. Nothing here spawns ffmpeg, or the suite could not run where the container builds.
//
// The manifest's `width` is the whole vocabulary: absent means the copy is the master byte for byte
// (a stripes plate, which ships at the master's size), present means the client shows it smaller and
// `scale=<width>:-1` makes it. Bytes are proven for the first and geometry for the second, because an
// ffmpeg re-encode is not byte-stable across builds. The splash is the second kind since step 291:
// the master is the 2x source and both clients draw the approved 1060 px file.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p));
const brand = JSON.parse(read('brand/brand.json'));

test('no copy on disk differs from the master the manifest gives it', () => {
  const { drift, jobs } = check(brand);
  assert.deepEqual(drift, [], 'run: node brand/export.mjs');
  assert.ok(jobs.length >= 7, 'the manifest lists the copies every client loads');
});

test('a copy without a width is its master byte for byte, and one with a width is scaled from it', () => {
  const { jobs } = plan(brand);
  const scaled = jobs.filter((j) => j.width !== null).map((j) => `${j.to}@${j.width}`).sort();
  assert.deepEqual(scaled, ['android/app/src/main/res/drawable-nodpi/splash.png@1060', 'desktop/assets/tray.png@32', 'public/img/icon-180.png@180', 'public/img/icon-192.png@192', 'public/img/icon-512.png@512', 'public/img/icon.png@256', 'public/img/logo.png@400', 'public/img/splash.png@1060'],
    'the favicon, the PWA icons, the header, the tray at 32 px and the two splashes at 1060 px are the copies a client draws smaller than the master');
  for (const j of jobs.filter((j) => j.width === null)) {
    assert.ok(read(j.to).equals(read(j.from)), `${j.to} is a straight copy of ${j.from}`);
  }
});

test('the one command never writes to a master', () => {
  const { jobs } = plan(brand);
  const masters = new Set(Object.values(brand.assets).map((a) => a.master).filter(Boolean));
  for (const j of jobs) {
    assert.ok(!j.to.startsWith('Images/Assets/'), `${j.to} would overwrite a master`);
    assert.ok(masters.has(j.from), `${j.from} is not a master the manifest declares`);
  }
});

test('a role with no master is reported rather than regenerated', () => {
  // The banner was this test's example of a masterless role until #48 gave it one, so the example is
  // a manifest that declares one: the rule under test is what the command does with a masterless
  // role, not which role happens to be masterless today.
  const doctored = structuredClone(brand);
  doctored.assets.still = { master: null, copies: [{ to: 'public/img/still.png' }], usedBy: [] };
  const { jobs, skipped } = plan(doctored);
  assert.ok(skipped.some((s) => s.role === 'still' && s.why.startsWith('no master')),
    'a role with no master is named, because its copy is hand-made and the command has to say so');
  assert.ok(!jobs.some((j) => j.role === 'still'));
  assert.ok(!jobs.some((j) => j.role === 'hero'), 'a master README reads directly needs no copy');
});

test('the banner has a master, so its copy is regenerated from it', () => {
  const { jobs, drift } = check(brand);
  assert.ok(jobs.some((j) => j.role === 'banner' && j.from === 'Images/Assets/12.png'),
    '#48: the banner master exists, so one command owns its copy instead of a hand-made file');
  assert.deepEqual(drift.filter((d) => d.startsWith('banner:')), [],
    'the copy on disk is the master it is listed under');
});

test('drift names the copy that has to be regenerated', () => {
  const doctored = structuredClone(brand);
  doctored.assets.icon.copies[0].width = 512;            // 256 on disk
  doctored.assets.splash.copies[0] = { to: 'public/img/logo.png' }; // a straight copy that is not one
  const { drift } = check(doctored);
  assert.equal(drift.length, 2, drift.join('\n'));
  assert.match(drift[0], /public\/img\/icon\.png is 256x256, the master wants 512x512/);
  assert.match(drift[1], /public\/img\/logo\.png is 400x123 \(\d+ B\), not Images\/Assets\/5\.png byte for byte/);
});

test('a master that is missing, and a file that is not a PNG, are drift and not a crash', () => {
  const doctored = structuredClone(brand);
  doctored.assets.logo.copies[0].to = 'public/img/gone.png';
  doctored.assets.icon.copies[1].to = 'brand/brand.json';                 // exists, is not a PNG
  const { drift } = check(doctored);
  assert.ok(drift.some((d) => /logo: nothing at public\/img\/gone\.png/.test(d)), drift.join('\n'));
  assert.ok(drift.some((d) => /not a PNG/.test(d)), drift.join('\n'));
});

test('pngSize reads the header and refuses anything that is not a PNG', () => {
  assert.deepEqual(pngSize(read('Images/Assets/3.png')), { width: 1200, height: 370 });
  assert.throws(() => pngSize(Buffer.from('GIF89a and then some padding bytes')), /not a PNG/);
  assert.throws(() => pngSize(Buffer.alloc(8)), /not a PNG/);
});
