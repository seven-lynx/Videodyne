import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The sentence `Could not start <channel>. Press OK to try it again.` is written by the tick when a tune
// gives up after twenty-five seconds, and it belongs to the row it was said on. The key sequence that proved
// it did not: on build 39, Select a channel that fails, Up, Right to On demand, Select - and the sentence
// was still painted, over the library's own tiles, because nothing in `library.brs` or `view_library.brs`
// writes the status label and only a successful tune or leaving Settings ever cleared it
// (`.videodyne-local/evidence/roku-overlap/findings.md` section 1).
//
// What a viewer is owed is the sentence while it is about what they are looking at, and nothing after they
// have left: the screen change to the library, the screen change to Settings, and the section change along
// the guide's strip all dismiss it. OK on the failed row is not a dismissal - it tunes the channel again,
// and a second failure says the same thing - so the press never clears it.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const routine = (file, name) => {
  const found = read(file).match(new RegExp(`^(sub|function) ${name}\\([\\s\\S]*?\\nend \\1`, 'm'));
  assert.ok(found, `${file} has no ${name}()`);
  return found[0];
};

test('a failure sentence leaves with the screen it was said on (Select a channel that fails, Up, Right to On demand)', () => {
  const view = read('roku/source/view.brs');
  const clear = view.match(/^sub statusClear\(\)[\s\S]*?\nend sub/m);
  assert.ok(clear, 'source/view.brs has no statusClear(), so no screen can dismiss the failure line');
  assert.match(clear[0], /m\.statusText = ""/, 'statusClear() does not clear the status label');

  // The two screens a viewer can reach from the failed row, and the strip's step that moves the section.
  assert.match(routine('roku/source/library.brs', 'libOpen'), /^\s*statusClear\(\)/m,
    'On demand opens over a failure sentence left on the guide');
  assert.match(routine('roku/source/settings.brs', 'settingsOpen'), /^\s*statusClear\(\)/m,
    'Settings opens over a failure sentence left on the guide');
  assert.match(routine('roku/source/guide_nav.brs', 'guideStepFilter'), /statusClear\(\)/,
    'stepping the guide strip to another section keeps the sentence the last row said');

  // One writer for each sentence, so a screen cannot grow a second copy of the wording.
  const player = read('roku/source/player.brs');
  assert.match(player, /m\.statusText = "Could not start " \+ name \+ "\. Press OK to try it again\."/,
    'the failed tune says something other than Press OK to try it again');
  assert.match(player, /m\.statusText = "That file would not play on this Roku \(" \+ container \+ "\)\."/,
    'the failed film says something other than what it held');
  for (const file of ['library.brs', 'view_library.brs']) {
    assert.doesNotMatch(read(`roku/source/${file}`), /statusText/,
      `source/${file} writes the status line itself, so the library and the guide can disagree about it`);
  }

  // OK on the failed row tunes again rather than dismissing: the press must not clear the label.
  const ok = routine('roku/source/keys.brs', 'handleOk');
  assert.match(ok, /playerTune\(ch\.id, true\)/, 'OK on a channel row no longer tunes it');
  assert.doesNotMatch(ok, /statusClear\(\)/, 'OK clears the sentence instead of retrying the channel that failed');
  assert.doesNotMatch(ok, /statusText = ""/, 'OK clears the sentence instead of retrying the channel that failed');
});
