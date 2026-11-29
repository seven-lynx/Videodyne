import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `README.md` is the only page that shows what the product looks like, and `Images/Screenshots/` is the
// largest thing in the tree - so a screenshot no line names is dead weight twice over (Q15 dropped the
// rest, ID/I4b) and a `src` pointing at nothing renders as a broken image on the front page. Neither
// shows up anywhere else: the README is not compiled and the images are not imported by any module.
//
// The shape follows `test/docs-index.test.js` - read the tree as text, bind no port, assert the set in
// both directions - so a line that stops naming a file and a file that stops being named are the same
// failure, reported from whichever side broke.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = 'Images/Screenshots';
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

/** Every `Images/…` file a line shows: `<img src=…>` (the form the README uses) or `![](…)`. */
function shown(text) {
  const out = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    for (const m of line.matchAll(/<img[^>]*\bsrc="([^"]+)"/gi)) out.push(m[1]);
    for (const m of line.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) out.push(m[1]);
  }
  return out.filter((t) => t.startsWith('Images/'));
}

test('every image the README points at exists', () => {
  const refs = shown(readme);
  assert.ok(refs.length >= 20, `expected the README to show its product, found ${refs.length}`);
  const missing = refs.filter((ref) => !fs.existsSync(path.join(root, ref)));
  assert.deepEqual(missing, [], 'README lines pointing at a file that is not there');
});

test('every screenshot on disk is one the README shows', () => {
  const named = new Set(shown(readme));
  const files = fs.readdirSync(path.join(root, SHOTS)).sort();
  assert.ok(files.length >= 20, `expected the shipped set, found ${files.length} files`);
  const orphans = files.filter((f) => !named.has(`${SHOTS}/${f}`));
  assert.deepEqual(orphans, [], 'screenshots no README line names - delete them, or show them');
});

test('the scan reads both forms and ignores a fenced example', () => {
  // The two cases above are only worth what this one proves about them.
  const fixture = [
    '<img src="Images/Assets/1.png" alt="banner">',
    '![a shot](Images/Screenshots/x.jpg)',
    '```',
    '<img src="Images/Screenshots/example-only.png">',
    '```',
    '<a href="Images/Screenshots/not-an-image.jpg">a link is not a shown image</a>',
  ].join('\n');
  assert.deepEqual(shown(fixture), ['Images/Assets/1.png', 'Images/Screenshots/x.jpg']);
});
