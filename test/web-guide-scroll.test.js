import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_PX, PAST_VISIBLE, PAST_PAD, defaultScrollLeft, nowLineViewportX } from '../public/guidescroll.js';

// The guide's scroll box is fourteen hours wide at five pixels a minute, so it always pans. What these
// cases hold is the two things a viewer notices: the rail is never drawn, and the default view is the
// same picture whatever the clock reads.

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

/** The one rule that makes the guide a scroll box (the others are a border and a caption). */
function guideScrollRule() {
  const rules = [...css.matchAll(/^\.guide\s*\{[^}]*\}/gm)].map((m) => m[0]);
  return rules.find((r) => /overflow/.test(r)) || '';
}

test('the guide draws no horizontal scrollbar and keeps its vertical one', () => {
  const rule = guideScrollRule();
  assert.match(rule, /overflow-x:\s*hidden/, 'the guide can draw a horizontal rail again');
  assert.match(rule, /overflow-y:\s*auto/, 'the vertical scroll the guide has today is gone');
  assert.doesNotMatch(rule, /overflow:\s*auto/, 'the shorthand draws the horizontal rail again');
});

test('the grid scale is five pixels a minute, and the default view keeps a half hour plus 20 px', () => {
  assert.equal(GUIDE_PX, 5);
  assert.equal(PAST_VISIBLE, 1800);
  assert.equal(PAST_PAD, 20);
  const chw = 224;
  assert.equal(chw + (PAST_VISIBLE / 60) * GUIDE_PX + PAST_PAD, 394); // the channel column plus 170
});

test('the now line sits at one x at :05 and at :55 past the half hour', () => {
  const chw = 224;
  const base = 1_800_000_000; // a half hour boundary
  const at = [base + 5 * 60, base + 55 * 60];
  const xs = at.map((now) => {
    const from = Math.floor(now / 1800) * 1800 - 2 * 3600; // loadGuide's window
    return nowLineViewportX({ from, at: now, chw });
  });
  assert.equal(xs[0], chw + 170);
  assert.equal(xs[1], chw + 170);
  assert.equal(xs[0], xs[1], 'the default view drifted between two reads of the clock');
});

test('the default scroll is the one the guide already intended, and never negative', () => {
  const base = 1_800_000_000;
  const from = base - 2 * 3600;
  // the old expression: (now - 1800 - from) / 60 * 5 - 20
  assert.equal(defaultScrollLeft({ from, at: base }), (base - 1800 - from) / 60 * 5 - 20);
  assert.equal(defaultScrollLeft({ from, at: base + 29 * 60 }), (base + 29 * 60 - 1800 - from) / 60 * 5 - 20);
  assert.equal(defaultScrollLeft({ from: 0, at: 60 }), 0);
});

test('a redraw nobody steered puts the default view back, and a steered one does not', () => {
  assert.match(app, /g\.scrollLeft = guidePinned \? defaultScrollLeft\(/, 'renderGuide no longer applies the default view');
  assert.doesNotMatch(app, /\(now - 1800 - epgFrom\) \/ 60 \* PX - 20/, 'the old clock-only scroll is back');
  assert.match(app, /guidePinned = false; S\.selProg = n;/, 'an arrow that moves the cursor no longer releases the default view');
  assert.match(app, /guidePinned = true; renderToolbar\(\); renderGuide\(\);/, 'coming back to the guide does not restore the default view');
});
