// The desktop icon's background is transparent, and its `.ico` carries the sizes Windows asks for.
//
// The icon was a 1024x1024 picture of the mark on an opaque navy square: on a light taskbar it read as a navy
// tile rather than the mark, and the shell downscaled one large image with whatever filter it had.
//
// Read here with `zlib` and the PNG/ICO headers rather than an image library, because the test suite runs on a
// runner with no image tooling and a check that needs one is a check that does not run (`docs/DEVELOPMENT.md`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const PNG = new URL('../desktop/build/icon.png', import.meta.url);
const ICO = new URL('../desktop/build/icon.ico', import.meta.url);

/** The pixels of an 8-bit RGBA PNG, unfiltered, as rows of [r,g,b,a]. */
function readPng(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'not a PNG');
  let at = 8, width = 0, height = 0, depth = 0, color = 0, interlace = 0;
  const idat = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('ascii', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; color = body[9]; interlace = body[12]; }
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  assert.equal(depth, 8, 'the icon is not 8 bits per channel');
  assert.equal(color, 6, 'the icon is not RGBA');
  assert.equal(interlace, 0, 'an interlaced PNG would need a different unfilter');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const out = Buffer.alloc(width * height * 4);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride); p += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? cur[x - 4] : 0, b = prev[x], c = x >= 4 ? prev[x - 4] : 0;
      const v = row[x];
      cur[x] = filter === 0 ? v
        : filter === 1 ? v + a
          : filter === 2 ? v + b
            : filter === 3 ? v + ((a + b) >> 1)
              : filter === 4 ? v + paeth(a, b, c)
                : assert.fail(`unknown PNG filter ${filter}`);
    }
  }
  return { width, height, at: (x, y) => [...out.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] };
}
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

/** The sizes an `.ico` actually holds, read from its directory entries. */
function icoSizes(buf) {
  assert.equal(buf.readUInt16LE(0), 0, 'not an ICO');
  assert.equal(buf.readUInt16LE(2), 1, 'not an ICO');
  const n = buf.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < n; i++) {
    const w = buf[6 + i * 16] || 256;
    sizes.push(w);
  }
  return sizes.sort((x, y) => x - y);
}

test('the icon has a transparent background and an opaque mark', () => {
  const im = readPng(fs.readFileSync(PNG));
  assert.deepEqual([im.width, im.height], [1024, 1024], 'the source icon is no longer the stated size');
  const corners = [im.at(0, 0), im.at(im.width - 1, 0), im.at(0, im.height - 1), im.at(im.width - 1, im.height - 1)];
  assert.deepEqual(corners.map((p) => p[3]), [0, 0, 0, 0], 'a corner is still opaque, so the navy square is still there');
  assert.equal(im.at(512, 512)[3], 255, 'the center of the mark is not opaque');
});

test('the mark fills most of the canvas, so it reads at a small size', () => {
  const im = readPng(fs.readFileSync(PNG));
  let x0 = im.width, y0 = im.height, x1 = 0, y1 = 0;
  for (let y = 0; y < im.height; y += 4) {
    for (let x = 0; x < im.width; x += 4) {
      if (im.at(x, y)[3] === 0) continue;
      if (x < x0) x0 = x; if (y < y0) y0 = y;
      if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
  }
  const cover = Math.max((x1 - x0) / im.width, (y1 - y0) / im.height);
  assert.ok(cover > 0.6, `the mark covers ${(cover * 100).toFixed(0)}% of one side`);
});

test('the .ico carries every size Windows asks for', () => {
  assert.ok(fs.existsSync(ICO), 'desktop/build/icon.ico is missing');
  const got = icoSizes(fs.readFileSync(ICO));
  // the two sizes Windows draws most (16 and 32) and the three the shell reaches for at larger scales, which
  // is the same set `test/brand-icons.test.js` holds the file to
  assert.deepEqual(got, [16, 24, 32, 48, 256]);
});
