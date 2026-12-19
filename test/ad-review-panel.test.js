import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// `public/app.js` is a classic script with no exports, and nothing in `npm test` drives a browser, so the
// Diagnostics block is executed out of the page with a box that becomes connected the way `append` makes it.
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = web.indexOf('function adReviewBlock()');
const end = web.indexOf('\nasync function tabDiagnostics', start);
assert.ok(start > 0 && end > start, 'adReviewBlock() is not in public/app.js where this case reads it');
const source = web.slice(start, end);

const el = (tag, attrs = {}, kids = []) => ({
  tag, attrs, children: kids, isConnected: false, disabled: false,
  className: attrs.class || '', textContent: kids.filter((k) => typeof k === 'string').join(''),
});

function block({ playing = 7, playingVod = null, at = 45 } = {}) {
  const calls = [];
  const state = { cleared: 0, intervals: [] };
  const h = (tag, attrs = {}, ...kids) => el(tag, attrs, kids);
  const ctx = {
    h,
    S: { playing, playingVod },
    video: { currentTime: at, paused: false },
    setupTab: 'diagnostics',
    api: async (url) => {
      calls.push(url);
      return { at, onSince: at - 5, channel: { id: 7, name: 'Movies' }, ad: { id: 1, title: 'A 1978 spot', gain: 0, removed: false } };
    },
    setInterval: (fn) => { state.intervals.push(fn); return state.intervals.length; },
    clearInterval: () => { state.cleared += 1; },
    confirm: () => true,
    say: () => {},
    queueMicrotask,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(`${source}\n;globalThis.makeBlock = adReviewBlock;`, ctx);
  const box = ctx.makeBlock();
  return { box, calls, state };
}

test('Adverts on air asks the channel once the block is attached', async () => {
  const { box, calls, state } = block();
  box.isConnected = true; // `body.append(adReviewBlock())` connects the block after the call returns
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(calls, ['/api/channels/7/watching?at=45.00'], 'the first poll ran before the block was connected and stopped the interval');
  assert.equal(state.cleared, 0, 'the poll cleared its own interval before the section was on the page');
  assert.equal(state.intervals.length, 1, 'no interval was started');
  const line = box.children[0].children[1];
  assert.equal(line.textContent, 'A 1978 spot · Movies · 5s in · at its own level');
});

test('the poll still stops when the dialog it was drawn in goes away', async () => {
  const { box, state } = block();
  box.isConnected = true;
  await new Promise((r) => setTimeout(r, 20));
  box.isConnected = false;
  await state.intervals[0]();
  assert.equal(state.cleared, 1, 'a closed dialog left the poll running');
});
