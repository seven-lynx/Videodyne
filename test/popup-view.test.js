import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The client half of POP, read as text: `public/` is dependency-free vanilla JS with no harness, so the
// switch is held to the file that draws it rather than to a browser. `test/ondemand-view.test.js` is the
// same shape for the same reason.
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'public', 'app.js'), 'utf8');

test('the pop-up switch sits in Presentation, beside lyrics', () => {
  const at = src.indexOf("boolField(s, 'popupsEnabled'");
  assert.ok(at > 0, 'Setup > Settings has a switch for pop-ups');
  const block = src.slice(src.indexOf("h('h3', {}, 'Presentation')"), src.indexOf("h('h3', {}, 'Language and subtitles')"));
  assert.ok(block.includes("boolField(s, 'popupsEnabled'"), 'inside the Presentation block, where the other picture switches are');
  assert.ok(block.indexOf("boolField(s, 'lyrics'") < block.indexOf("boolField(s, 'popupsEnabled'"), 'after lyrics, which is its sibling');
});