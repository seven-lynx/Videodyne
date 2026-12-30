// The Roku channel's perf instrument: one line per key press, and one split per guide drawing pass.
//
// Build 36 put numbers on the owner's report that every button press is slow on an old Roku Premiere; build
// 38 packs the same instrument twice, once with the channel's own console lines and once with them
// compiled out. The guide's render clears the whole layer and rebuilds every Rectangle and Label on each
// key, and a station page draws one box per track, so the press's cost and the node count are the evidence
// these builds collect. These cases hold the line's shape, the node count, the guard on each print, and the
// one entry point every key passes through.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadFunctions } from './roku-brs.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'roku');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');

const SOURCE = fs.readdirSync(path.join(root, 'source')).filter((f) => f.endsWith('.brs')).map((f) => `source/${f}`);
const COMPONENTS = fs.readdirSync(path.join(root, 'components')).filter((f) => f.endsWith('.brs')).map((f) => `components/${f}`);

/** A SceneGraph node with children, as much of one as perfNodes() reads. */
function node(children = []) {
  return { GetChildCount: () => children.length, GetChild: (i) => children[i] };
}

test('the key line reads as one key=value sentence, in the order the plan quotes it', () => {
  const brs = loadFunctions(read('source/perf.brs'), ['perfLine']);
  assert.equal(
    brs.perfLine('down', 'guide', 'Music_Videos', 3, 41, 182, 44),
    '[perf] key=down view=guide chip=Music_Videos handle_ms=3 render_ms=41 nodes=182 total_ms=44',
  );
  // A release that drew logs with its press line, so the numbers are the whole of what the console says.
  assert.equal(
    brs.perfLine('OK', 'station', '-', 0, 96, 431, 96),
    '[perf] key=OK view=station chip=- handle_ms=0 render_ms=96 nodes=431 total_ms=96',
  );
});

test('a chip with a space in its label is one token on the line', () => {
  const brs = loadFunctions(read('source/perf.brs'), ['perfToken']);
  assert.equal(brs.perfToken('Music Videos'), 'Music_Videos');
  assert.equal(brs.perfToken('All'), 'All');
  assert.equal(brs.perfToken(''), '-', 'an empty label still holds the field open');
});

test('the node count is every child below the group, not just its first level', () => {
  const brs = loadFunctions(read('source/perf.brs'), ['perfNodes']);
  // The guide's own shape: a background rectangle, a strip, and one row that carries several cells.
  const guide = node([node(), node([node(), node(), node()]), node()]);
  assert.equal(brs.perfNodes(guide), 3 + 3, 'the top level plus every descendant is the count');
  assert.equal(brs.perfNodes(null), 0, 'a group that is not there counts nothing');
  assert.equal(brs.perfNodes(node()), 0);
});

test('every print in perf.brs sits under #if perf or the #else of #if nodbg', () => {
  const lines = read('source/perf.brs').split(/\r?\n/);
  const stack = [];
  const bare = [];
  lines.forEach((line, i) => {
    const open = /^#if\s+(\w+)\s*$/.exec(line);
    if (open) { stack.push({ name: open[1], branch: 'if' }); return; }
    if (/^#else\s*$/.test(line)) { if (stack.length > 0) stack[stack.length - 1].branch = 'else'; return; }
    if (/^#end\s*if\s*$/.test(line)) { stack.pop(); return; }
    if (!/^\s*print\b/.test(line)) return;
    const top = stack[stack.length - 1];
    const guarded = top && ((top.name === 'perf' && top.branch === 'if') || (top.name === 'nodbg' && top.branch === 'else'));
    if (!guarded) bare.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepEqual(stack, [], 'the guards in perf.brs are not balanced');
  assert.deepEqual(bare, [], 'a print outside those two guards would reach a package that asked for neither');
});

test('the two channel diagnostics are one call each, so a quiet package compiles them out', () => {
  const perf = read('source/perf.brs');
  assert.match(perf, /sub perfPress\(btn as string\)/);
  assert.match(perf, /sub perfLive\(ticks as integer, line as string\)/);
  assert.match(code(read('source/keys.brs')), /if press then perfPress\(btn\)/,
    'the press line is not behind the quiet guard');
  assert.match(code(read('source/player.brs')), /perfLive\(m\.pictureTicks, playerDebugLine\(\)\)/,
    'the live line is not behind the quiet guard');
  ['source/keys.brs', 'source/player.brs'].forEach((file) => {
    // The once-per-tune probe line is `live-probe`, not the live line this refuses: it is printed with
    // the tune, not once a second, so a quiet package does not lose the one answer a failed start had.
    const bare = code(read(file)).split(/\r?\n/).filter((line) => /\[videodyne\] (pressed|live(?!-probe))/.test(line));
    assert.deepEqual(bare, [], `${file} prints a diagnostic the quiet package cannot compile out`);
  });
});

test('the release manifest defines neither the perf nor the nodbg constant', () => {
  assert.doesNotMatch(read('manifest'), /^bs_const=/m,
    'the tree ships a release manifest, so a constant there would reach a viewer\'s box');
});

test('every key path reaches the timing wrapper, and only the wrapper calls the handler', () => {
  const scene = code(read('components/MainScene.brs'));
  const onKey = scene.match(/^function onKeyEvent\([\s\S]*?\nend function/m);
  assert.ok(onKey, 'components/MainScene.brs has no onKeyEvent()');
  assert.match(onKey[0], /return perfKey\(key, press\)/,
    'the scene calls the handler directly, so no press is timed');

  // One handler and one entry: any other call would be a key that skips the instrument.
  const callers = [...SOURCE, ...COMPONENTS].filter((file) => {
    const text = code(read(file));
    return [...text.matchAll(/\bhandleKey\s*\(/g)].some((m) => !/function\s+$/.test(text.slice(0, m.index)));
  });
  assert.deepEqual(callers, ['source/perf.brs'],
    `these files call handleKey() outside the timing wrapper: ${callers.join(', ')}`);
  assert.match(code(read('source/perf.brs')), /ok = handleKey\(btn, press\)/,
    'the wrapper does not call the handler');
});

test('the scene has one key handler, and perf.brs is part of its scripts', () => {
  const handlers = [...SOURCE, ...COMPONENTS].filter((file) => /^function onKeyEvent\(/m.test(code(read(file))));
  assert.deepEqual(handlers, ['components/MainScene.brs'], 'a second key handler would bypass the wrapper');
  assert.match(read('components/MainScene.xml'), /uri="pkg:\/source\/perf\.brs"/,
    'the scene does not include the perf script');
});

test('render() times the paint a key caused, and the boot times its first screen', () => {
  const view = code(read('source/view.brs'));
  const render = view.match(/^sub render\(\)[\s\S]*?\nend sub/m);
  assert.ok(render, 'source/view.brs has no sub render()');
  const begin = render[0].indexOf('perfRenderBegin()');
  const paint = render[0].indexOf('renderNow()');
  const end = render[0].indexOf('perfRenderEnd()');
  assert.ok(begin >= 0 && begin < paint, 'the render is not timed from before its paint');
  assert.ok(end > paint, 'the render is not timed through its paint');

  const scene = code(read('components/MainScene.brs'));
  const init = scene.match(/^sub init\(\)[\s\S]*?\nend sub/m);
  assert.ok(init, 'components/MainScene.brs has no init()');
  assert.ok(init[0].indexOf('perfBootBegin()') >= 0 && init[0].indexOf('perfBootBegin()') < init[0].indexOf('boot()'),
    'the boot line does not start before boot()');
  assert.ok(init[0].lastIndexOf('perfBootEnd()') > init[0].indexOf('boot()'),
    'the boot line is not printed after the first screen');
});

test('renderGuide marks the clear and the five drawing passes in the order it draws them', () => {
  // Build 38's split put 1775 ms of a 1905 ms press in `chips`, while the rows that create most of the
  // layer cost 119. The clear was outside the clock and Roku disposes the removed children lazily, so the
  // cost surfaced in the first timed pass instead of in its own. The pass that empties and repaints the
  // background is now timed first, so `chips` can only carry the strip.
  const guide = code(read('source/view_guide.brs'));
  const body = guide.match(/^sub renderGuide\(\)[\s\S]*?\nend sub/m);
  assert.ok(body, 'source/view_guide.brs has no sub renderGuide()');
  const marks = [...body[0].matchAll(/perfDrawMark\("(\w+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(marks, ['clear', 'chips', 'header', 'ruler', 'rows', 'footer'],
    'a drawing pass is untimed, misnamed or out of order');
  assert.ok(body[0].indexOf('perfDrawBegin()') < body[0].indexOf('clearGroup(m.guideBg)'),
    'the draw clock starts after the clear, so the first pass pays for the teardown');
  assert.ok(body[0].indexOf('clearGroup(m.guideBg)') < body[0].indexOf('perfDrawMark("clear")'),
    'the clear is never marked, so its cost lands in whichever pass runs next');
  const draws = ['drawChips', 'drawHeader', 'drawRuler', 'drawRows', 'drawGuideFooter'];
  const groups = ['m.guideChips', 'm.guideHeader', 'm.guideRuler', 'm.guideRows', 'm.guideFooter'];
  draws.forEach((fn, i) => {
    assert.ok(body[0].indexOf(`${fn}(${groups[i]}, t`) >= 0, `renderGuide() does not draw ${fn}()`);
    assert.ok(body[0].indexOf(`${fn}(${groups[i]}, t`) < body[0].indexOf(`perfDrawMark("${marks[i + 1]}")`),
      `${fn}() is marked before it draws`);
  });
  assert.ok(body[0].lastIndexOf('perfDrawEnd()') > body[0].indexOf('drawGuideFooter(m.guideFooter, t'),
    'the last pass is never printed');
});

test('the draw line names the clear before the five passes', () => {
  const perf = code(read('source/perf.brs'));
  assert.match(perf, /print "\[perf\] draw clear=" \+ m\.perfClear\.ToStr\(\)/,
    'the draw line does not begin with the clear pass, which is the one build 38 hid');
  assert.match(perf, /if part = "clear" then m\.perfClear = m\.perfClear \+ ms/,
    'perfDrawMark() has no clear pass to accumulate');
  assert.match(perf, /m\.perfClear = 0/, 'perfDrawBegin() never resets the clear');
});

test('a cursor move redraws the header and the selection, and no layer section', () => {
  // The cost was the layer being emptied and rebuilt on a key that changed nothing but the cursor. The
  // section keys say which sections a press touches: the rows, the strip, the ruler, the footer and the
  // background must not carry the cursor or the programme under it.
  const guide = code(read('source/view_guide.brs'));
  const body = guide.match(/^function guideSectionKeys\([\s\S]*?\nend function/m);
  assert.ok(body, 'source/view_guide.brs has no guideSectionKeys()');
  const line = (name) => body[0].split('\n').find((l) => l.trim().startsWith(`${name} =`)) || '';
  assert.match(line('rows'), /guideFirstRow\(m\.selRow, m\.channels\.Count\(\), guideRowsVisible\(\)\)/,
    'the rows key does not carry the painted window, so a scroll across the page would not rebuild it');
  assert.doesNotMatch(line('rows'), /guideProgKey|m\.detailRev/,
    'a rows rebuild is charged for the selection, which is the overlay\'s work');
  assert.doesNotMatch(line('strip'), /guideProgKey|m\.detailRev/,
    'a bar rebuild is charged for the selection, which is the overlay\'s work');
  assert.match(line('header'), /\bsel\b/, 'the header does not follow the selected programme');
  assert.match(line('sel'), /\bsel\b/, 'the overlay does not follow the selected programme');
  assert.doesNotMatch(line('strip'), /m\.stripIdx/,
    'the bar carries the cursor, so a press that moves only the highlight rebuilds its labels');
  assert.match(line('stripSel'), /m\.stripIdx/, 'the strip overlay does not follow its cursor');

  const render = guide.match(/^sub renderGuide\(\)[\s\S]*?\nend sub/m)[0];
  for (const part of ['bg', 'strip', 'stripSel', 'header', 'ruler', 'rows', 'footer', 'sel', 'status']) {
    assert.match(render, new RegExp(`if ks\\.${part} <> m\\.guideKeys\\.${part} then`),
      `renderGuide() rebuilds ${part} without asking whether it changed`);
  }
  assert.match(render, /clearGroup\(m\.guideSel\)[\s\S]*drawGuideSelection\(m\.guideSel, t\)/,
    'the overlay is not the group a cursor move empties and refills');
});

test('the strip is a bar and an overlay, and a key that moves neither marks nothing dirty', () => {
  // Build 39's first press after a paint that had rebuilt the strip cost 2264 ms with `chips=2261`: the bar's
  // labels had not changed, only the stop under the cursor. The bar's key is the chip set, the width and the
  // first chip it draws; the cursor and the strip's own focus are the overlay's, which is two nodes.
  const brs = loadFunctions(read('source/view_guide.brs'), ['guideStripKey', 'guideStripSelKey'], {
    guideFlag: (v) => (v === true ? '1' : '0'),
  });
  const keys = (state) => ({
    strip: brs.guideStripKey(state.base, state.labels, state.width, state.start),
    sel: brs.guideStripSelKey(state.base, state.stripIdx, state.focus),
  });
  const bar = { base: 'dark', labels: 'All 19;TV 4;Radio 2;', width: 1824, start: 0, stripIdx: 0, focus: false };
  const still = keys(bar);
  assert.deepEqual(keys({ ...bar }), still, 'a press that changes nothing does not change either key');

  const moved = keys({ ...bar, stripIdx: 2 });
  assert.equal(moved.strip, still.strip, 'a cursor move marks the bar dirty');
  assert.notEqual(moved.sel, still.sel, 'the overlay does not follow the cursor');

  const entered = keys({ ...bar, focus: true });
  assert.equal(entered.strip, still.strip, 'entering the strip marks the bar dirty');
  assert.notEqual(entered.sel, still.sel, 'the overlay does not carry the strip focus');

  assert.notEqual(keys({ ...bar, labels: 'All 20;TV 4;Radio 2;' }).strip, still.strip,
    'a channel that moved one chip\'s count is a different bar');
  assert.notEqual(keys({ ...bar, width: 1700 }).strip, still.strip,
    'a narrower bar draws different labels');
  assert.notEqual(keys({ ...bar, start: 1 }).strip, still.strip,
    'a bar scrolled onto another chip is a different bar');
  assert.notEqual(keys({ ...bar, base: 'light' }).strip, still.strip,
    'a theme change repaints the bar');
});

test('the strip bar and its overlay are two groups, drawn in the press', () => {
  const guide = code(read('source/view_guide.brs'));
  assert.match(guide, /m\.guideChipSel = g\.CreateChild\("Group"\)/,
    'the strip has no overlay group of its own');
  const render = guide.match(/^sub renderGuide\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(render, /if ks\.strip <> m\.guideKeys\.strip then[\s\S]*?clearGroup\(m\.guideChips\)[\s\S]*?drawChips\(m\.guideChips, t, guideStripFirst\(\)\)/,
    'the bar is drawn by a key of its own');
  assert.match(render, /clearGroup\(m\.guideChipSel\)[\s\S]*?drawChipSel\(m\.guideChipSel, t\)/,
    'the overlay is not the group a cursor move empties and refills');
  const rebuild = render.match(/if ks\.strip <> m\.guideKeys\.strip then[\s\S]*?end if/)[0];
  assert.match(rebuild, /m\.guideKeys\.stripSel = ks\.stripSel/,
    'a bar rebuild leaves the overlay holding a key for nodes it no longer sits on');
  const overlay = render.match(/if ks\.stripSel <> m\.guideKeys\.stripSel then[\s\S]*?end if/)[0];
  assert.doesNotMatch(overlay, /drawChips\(/,
    'a press that moves the cursor alone redraws the whole bar');
});

test('a press the guide cannot apply lands where the cursor is and writes nothing', () => {
  // The boundary press of build 39: a key the guide could not apply still wrote the selection and threw
  // away the item the header drew, so the answer that came back rebuilt the header on the next key. The
  // strip had the same shape - a walk that wrapped back onto the applied chip wrote the setting, re-filtered
  // the grid and bumped the data revision for a press that changed no section. The landing is arithmetic,
  // so it runs; the writes are the shape.
  const brs = loadFunctions(read('source/guide_nav.brs'), ['guideStepLanding'], {
    clampInt: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
  });
  assert.equal(brs.guideStepLanding(0, 10, -1), 0, 'Left off the first programme moved the cursor');
  assert.equal(brs.guideStepLanding(9, 10, 1), 9, 'Right off the last programme moved the cursor');
  assert.equal(brs.guideStepLanding(0, 10, 1), 1, 'Right on the first programme did not move it');
  assert.equal(brs.guideStepLanding(4, 0, -1), 4, 'an empty row has nowhere to land');

  const nav = code(read('source/guide_nav.brs'));
  const step = nav.match(/^sub guideStepProgramme\([\s\S]*?\nend sub/m)[0];
  const guard = step.indexOf('if target = idx then return');
  assert.ok(guard > 0, 'a step that lands on the programme it started on writes the selection anyway');
  assert.ok(guard < step.indexOf('m.selProg = list[target]'),
    'the step clears the header\'s detail before it asks whether it moved');
  const filter = nav.match(/^sub guideStepFilter\([\s\S]*?\nend sub/m)[0];
  assert.ok(filter.indexOf('m.stripIdx = i') < filter.indexOf('guideSetFilter('),
    'the strip cursor does not land on the chip it stepped to');
  const apply = code(read('source/guide.brs')).match(/^sub guideSetFilter\([\s\S]*?\nend sub/m)[0];
  assert.match(apply, /if chipId = m\.filterId then return/,
    'a chip that is already applied writes the setting and rebuilds the grid again');
});

test('the first painted row keeps the cursor three rows down and inside the page', () => {
  const brs = loadFunctions(read('source/view_guide.brs'), ['guideFirstRow'], {
    clampInt: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
  });
  assert.equal(brs.guideFirstRow(0, 19, 7), 0, 'the top of the list starts on the first channel');
  assert.equal(brs.guideFirstRow(5, 19, 7), 2, 'the cursor keeps three rows above it in the middle');
  assert.equal(brs.guideFirstRow(18, 19, 7), 12, 'the last channel cannot scroll the page past the list');
  assert.equal(brs.guideFirstRow(3, 5, 7), 0, 'a list shorter than the page starts at the top');
  assert.equal(brs.guideFirstRow(0, 0, 7), 0, 'an empty list has no row to start on');
});
