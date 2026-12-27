import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The desktop guide's rows got taller so fewer of them fit at once and a title is not crowded by the row
// above and below it. The look the owner asked to keep is the rows TOUCHING: no gap, no margin, no dark
// band between two rows - so this file pins the height, the padding inside the cell and the title's size,
// and pins the things that must NOT have moved to prove the gap is the one it always was.
//
// `public/style.css` is the whole of it: `--rowh` is the row, `.cell`'s own `top`/`bottom` are the only
// space between a cell and its row, and `.cell .t` is the title.
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const css = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');

/** One rule's body, by selector, from the stylesheet as written. */
function rule(selector) {
  const at = css.indexOf(`${selector} {`);
  assert.notEqual(at, -1, `no rule for ${selector}`);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close).replace(/\s+/g, ' ').trim();
}

test('a channel row is tall enough that fewer of them fit, and the title has room inside it', () => {
  const root = rule(':root');
  assert.match(root, /--rowh: 78px;/, 'the row height the guide draws with');
  assert.doesNotMatch(root, /--rowh: 58px;/, 'the old row height is back');
});

test('the taller row carries its space inside, so the letters sit clear of the rows above and below', () => {
  const cell = rule('.cell');
  assert.match(cell, /padding: 10px 8px;/, 'more vertical padding inside the cell, the same 8px at the sides');
  assert.match(cell, /justify-content: center;/, 'the title and its line are centred in the taller row');
  assert.match(cell, /display: flex;/, 'and the cell is a flex column that can centre them');
});

test('the title is a little larger, and its line with it', () => {
  assert.match(rule('.cell .t'), /font-size: 17px;/, 'the title is 2px up from the 15px it inherited');
});

test('the rows still touch: no gap, no margin, and the cell inset is the one it had', () => {
  const row = rule('.thead, .row');
  assert.match(row, /display: flex;/);
  assert.match(row, /height: var\(--rowh\);/);
  assert.doesNotMatch(row, /gap:/, 'a gap between rows is the one thing the owner ruled out');
  assert.doesNotMatch(row, /margin/, 'and so is a margin');
  assert.doesNotMatch(css, /\.row\s*\{[^}]*margin/, 'no separate .row rule grew a margin');
  const cell = rule('.cell');
  assert.match(cell, /top: 2px; bottom: 2px;/, 'the 2px inset inside the row is unchanged, so the seam looks the same');
});
