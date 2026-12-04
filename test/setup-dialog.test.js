import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Setup's dialog is one fixed-width panel with ten tabs, a wordmark and a Close button in a single header row, and a
// flex item's automatic minimum size (`min-width: auto`) beat its own declared `width: min(980px, 94vw)`: on a
// 1280px window the header's min-content width won and its tail - Close included - was painted outside the panel.
// Nobody can drive a browser from `npm test`, so the stylesheet and the header markup are read as text.
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const rule = (sel) => css.split('\n').find((l) => l.startsWith(`${sel} {`)) || '';

test('the dialog and its body may shrink below their content', () => {
  assert.match(rule('.dlg'), /min-width: 0/, 'the dialog keeps the automatic minimum that beats its declared 94vw');
  const body = rule('.dlg .body');
  assert.match(body, /flex: 1 1 auto/, 'the body does not take the height the header leaves');
  assert.match(body, /min-height: 0/, 'a long tab pushes the panel past 90vh instead of scrolling');
  assert.match(body, /min-width: 0/, 'a long path widens the whole panel');
  assert.match(body, /overflow-wrap: anywhere/, 'a database path with no break in it still widens the panel');
});

test('the ten tabs wrap inside their own strip, and Close stays in the panel', () => {
  assert.match(rule('.dlg header .tabs'), /min-width: 0/, 'the strip cannot shrink, so it pushes Close out again');
  assert.match(rule('.dlg header .tabs'), /flex-wrap: wrap/, 'the tabs cannot wrap, so ten of them overflow the header');
  assert.match(rule('.dlg header .x'), /flex: 0 0 auto/, 'Close may be squeezed or pushed out of the panel');
  assert.match(web, /h\('div', \{ class: 'tabs' \}/, 'the tabs are not in a strip of their own, so the header row cannot wrap them');
});
