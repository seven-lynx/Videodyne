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
  assert.ok(at > 0, 'Setup > Presentation has a switch for pop-ups');
  const block = src.slice(src.indexOf('async function tabPresentation(body)'), src.indexOf("h('h3', {}, 'Language and subtitles')"));
  assert.ok(block.includes("boolField(s, 'popupsEnabled'"), 'inside the Presentation screen, where the other picture switches are');
  assert.ok(block.indexOf("boolField(s, 'lyrics'") < block.indexOf("boolField(s, 'popupsEnabled'"), 'after lyrics, which is its sibling');
});
test('the guide editor carries the per-channel switch beside the advert one', () => {
  assert.match(src, /'Ads', 'Pop-ups'/, 'the column is in the channel table header, after Ads');
  assert.match(src, /patch\(\{ popups: e\.target\.checked \}\)/, 'and its cell writes through the same PATCH route');
  assert.match(src, /c\.popups !== 0/, 'a channel nobody has switched off reads as on');
});