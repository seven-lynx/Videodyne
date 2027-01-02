// The desktop icon's background is transparent, and its `.ico` carries the sizes Windows asks for.
//
// The icon was a 1024x1024 picture of the mark on an opaque navy square: on a light taskbar it read as a navy
// tile rather than the mark, and the shell downscaled one large image with whatever filter it had.
// The generator is `tools/desktop-icon-alpha.py`; the sizes are stated to PIL in `tools/desktop-icon-ico.py`
// and read back out of the `.ico` here, because a size list in a script is not an `.ico` that has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const PNG = path.join(ROOT, 'desktop', 'build', 'icon.png');
const ICO = path.join(ROOT, 'desktop', 'build', 'icon.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

/** Run Python and hand back its stdout; the repo does not ship a JS image decoder and this is one call. */
function py(code) {
  return execFileSync('python', ['-c', code], { encoding: 'utf8' }).trim();
}

test('the icon has a transparent background and an opaque mark', () => {
  const out = py(`
from PIL import Image
im = Image.open(r'${PNG}').convert('RGBA')
w, h = im.size
corners = [im.getpixel(p)[3] for p in [(0,0),(w-1,0),(0,h-1),(w-1,h-1)]]
print(w, h, *corners, im.getpixel((w//2, h//2))[3])
`);
  const [w, h, ...rest] = out.split(/\s+/).map(Number);
  assert.deepEqual([w, h], [1024, 1024], 'the source icon is no longer the stated size');
  const corners = rest.slice(0, 4);
  const center = rest[4];
  assert.deepEqual(corners, [0, 0, 0, 0], 'a corner is still opaque, so the navy square is still there');
  assert.equal(center, 255, 'the center of the mark is not opaque');
});

test('the mark fills most of the canvas, so it reads at a small size', () => {
  const out = py(`
from PIL import Image
im = Image.open(r'${PNG}').convert('RGBA')
w, h = im.size
xs = [x for y in range(0, h, 4) for x in range(0, w, 4) if im.getpixel((x, y))[3] > 0]
ys = [y for y in range(0, h, 4) for x in range(0, w, 4) if im.getpixel((x, y))[3] > 0]
print(min(xs), min(ys), max(xs), max(ys), w, h)
`);
  const [x0, y0, x1, y1, w, h] = out.split(/\s+/).map(Number);
  const cover = Math.max((x1 - x0) / w, (y1 - y0) / h);
  assert.ok(cover > 0.6, `the mark covers ${(cover * 100).toFixed(0)}% of one side`);
});

test('the .ico carries every size Windows asks for', () => {
  assert.ok(fs.existsSync(ICO), 'desktop/build/icon.ico is missing');
  const out = py(`
from PIL import Image
print(*sorted({w for (w, h) in Image.open(r'${ICO}').ico.sizes()}))
`);
  const got = out.split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
  assert.deepEqual(got, SIZES, `icon.ico carries ${got.join(', ')}`);
});
