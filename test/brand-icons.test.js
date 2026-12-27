import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pngSize } from '../brand/export.mjs';

// The one thing a suite can hold about an icon is its geometry and its wiring: a launcher tile, a
// desktop `.ico` frame and a TV banner are all read by a client that never opens the file in review, so
// a wrong size is a stretched picture nobody sees until it is on a home screen. The art itself is a
// matter for the eye (and for the owner); the sizes, the density buckets and the manifest reference are
// the parts that fail silently and are asserted here.
//
// `brand/export.mjs` owns every PNG that is a copy of a master, so this file only checks the launcher
// set that the Android resource names, the ICO container no other test parses, and the TV banner.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android/app/src/main/res');
const read = (p) => fs.readFileSync(path.join(root, p));
const size = (p) => pngSize(fs.readFileSync(p));
const resFile = (p) => path.join(res, p);

// 108 dp of canvas at each density the app ships, and the pre-26 square beside it.
const ADAPTIVE = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

test('the launcher is an adaptive icon, and the manifest points at it', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml').toString();
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/,
    'a drawable reference is a single bitmap, so the launcher mask crops it instead of composing a layer set');
  const xml = fs.readFileSync(resFile('mipmap-anydpi-v26/ic_launcher.xml'), 'utf8');
  for (const layer of ['background', 'foreground', 'monochrome']) {
    assert.match(xml, new RegExp(`<${layer} android:drawable="@mipmap/ic_launcher_${layer}"`),
      `the ${layer} layer is not wired, so Android draws the default gray tile`);
  }
});

test('every adaptive layer carries its density', () => {
  for (const [bucket, px] of Object.entries(ADAPTIVE)) {
    for (const layer of ['background', 'foreground', 'monochrome']) {
      const file = `mipmap-${bucket}/ic_launcher_${layer}.png`;
      assert.deepEqual(size(resFile(file)), { width: px, height: px }, `${file} is not ${px}x${px}`);
    }
  }
});

test('the pre-26 square is in the same buckets, at the launcher sizes', () => {
  for (const [bucket, px] of Object.entries(LEGACY)) {
    const file = `mipmap-${bucket}/ic_launcher.png`;
    assert.deepEqual(size(resFile(file)), { width: px, height: px }, `${file} is not ${px}x${px}`);
  }
});

test('the TV banner is a 640x360 drawable, the 320x180 dp the leanback manifests name', () => {
  // drawable-nodpi draws raw pixels, so on a density-2 television (1080p) the 640x360 file is the
  // 320x180 dp the Android TV banner slot wants. A 320x180 file here draws at half the intended size.
  assert.deepEqual(size('android/app/src/main/res/drawable-nodpi/banner.png'), { width: 640, height: 360 });
  assert.match(read('android/app/src/tv/AndroidManifest.xml').toString(), /android:banner="@drawable\/banner"/);
});

test('the Windows icon holds one frame per size, PNG-compressed', () => {
  const ico = read('desktop/build/icon.ico');
  assert.equal(ico.readUInt16LE(0), 0, 'ICONDIR starts with a zero reserved word');
  assert.equal(ico.readUInt16LE(2), 1, 'the resource type is an icon');
  const count = ico.readUInt16LE(4);
  const frames = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    // Zero means 256 in the directory: the field is one byte and 256 does not fit.
    const width = ico.readUInt8(at) || 256;
    const height = ico.readUInt8(at + 1) || 256;
    assert.equal(width, height, `frame ${i} is not square`);
    assert.equal(ico.readUInt16LE(at + 4), 1, `frame ${i} declares one color plane`);
    assert.equal(ico.readUInt16LE(at + 6), 32, `frame ${i} is not 32-bit`);
    const bytes = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    assert.ok(offset + bytes <= ico.length, `frame ${i} runs past the end of the file`);
    assert.deepEqual(pngSize(ico.subarray(offset, offset + bytes)), { width, height },
      `frame ${i} is not the ${width} px image its directory entry claims`);
    frames.push(width);
  }
  assert.deepEqual(frames.sort((a, b) => a - b), [16, 24, 32, 48, 256]);
  assert.equal(ico.length, ico.readUInt32LE(6 + (count - 1) * 16 + 12) + ico.readUInt32LE(6 + (count - 1) * 16 + 8),
    'the last frame ends at the end of the file, so nothing was left behind');
});
