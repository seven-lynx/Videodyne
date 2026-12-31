import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrsString, loadFunctions } from './roku-brs.mjs';

// Build 52 printed `[videodyne] paint failed: Type Mismatch.` once, on its first run (2026-12-30), and
// nothing in it named a line. `render()` catches what `renderNow()` throws and prints `errorText(e)`,
// which reads the error's `message`, its `backtrace` and its own `file`/`line` - four keys a catch in
// BrightScript does not hand over. On the device a caught error's members are `number`, `message`,
// `backtrace`, `rethrown`, `severity`, `internal`, `calledFunction` and `rethrow`, and `message` arrives
// as an roString; a member read of a key that is not there answers `invalid`, and a `type()` test on it
// answers "Invalid". So the one thing this line guarantees on the device is the reason, and where it was
// thrown is exactly what a rebuild is spent finding.
//
// Three fixes came out of that, and each is a condition here:
//
//   - the text of a caught error is read from the key that carries it (`errorOf`), so a reason is never
//     dropped because it arrived somewhere else;
//   - the console line carries the innermost backtrace frame, stripped to `source/view.brs(42)`, which is
//     the one thing a person reading a television console can act on;
//   - the reason a viewer could match on ("Type Mismatch") is said on the screen, and the frame goes
//     beside it in the same sentence, so the screen and the console name the same line.
//
// The console line's shape is what `paintFailureLine()` builds and the test reads back, which is why that
// helper exists: a print built inline in `render()` could not be run without a scene.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** The backtrace a catch carries on the device: the innermost frame is the line that threw. */
const BACKTRACE = [
  'Function renderNow() As Void',
  '   file/line: pkg:/source/view_library.brs(212)',
  'Function render() As Void',
  '   file/line: pkg:/source/view.brs(19)',
  'Function onTick() As Void',
  '   file/line: pkg:/components/MainScene.brs(88)',
].join('\n');

/** The catch object as the device hands it over. `message` is an roString, not a String. */
function deviceError(message, backtrace = BACKTRACE) {
  return {
    number: 24,
    message: { Trim: () => String(message), ToStr: () => String(message), ToString: () => String(message) },
    backtrace,
    rethrown: false,
    severity: 'ERROR',
    internal: false,
    calledFunction: 'renderNow',
    rethrow: () => {},
  };
}

const builtins = { CreateObject: () => ({ AsSeconds: () => 0 }) };

test('a paint that throws names its file and line on the first run', () => {
  const funcs = loadFunctions(read('roku/source/util.brs'), ['errorWhere', 'errorFrame'], {
    ...builtins,
    textOf: (v) => (typeof v === 'string' ? v.trim() : ''),
    fieldOf: (obj, name, fallback) => (obj && Object.prototype.hasOwnProperty.call(obj, name) && obj[name] != null ? obj[name] : fallback),
  });
  const e = deviceError('Type Mismatch.');
  const where = funcs.errorWhere(e);
  assert.equal(where, 'view_library.brs(212)', `the sentence does not name the line that threw, it says ${JSON.stringify(where)}`);
});

test('the innermost frame is the one named, and it is stripped to a path a person can open', () => {
  const funcs = loadFunctions(read('roku/source/util.brs'), ['errorFrame'], {
    ...builtins,
    // The evaluator's scope table, standing in for `textOf()`: a backtrace is a string, and text of a
    // string is itself. The real `textOf()` is the one `view.brs` calls on the device.
    textOf: (v) => (typeof v === 'string' ? v.trim() : ''),
  });
  assert.equal(funcs.errorFrame(BACKTRACE), 'view_library.brs(212)',
    'the first backtrace frame is not the one the sentence names');
  assert.equal(funcs.errorFrame(''), '', 'an error with no backtrace returns a frame anyway');
});

// The chain build 57 printed this morning, outermost first, exactly as the box hands it over. The paint
// that threw is the last frame, `layoutPlatePickWidth` at layout.brs(140) - `Len(widths)` on an roArray -
// and b169d56's string reader named none of it: the line said `Type Mismatch.` and stopped. A frame's
// `filename` is what the console prints, so a source frame carries `pkg:/source/` and the component's own
// does not carry the prefix at all: `MainScene.brs(62)` is already a path a person can open.
const FRAMES = [
  ['components/MainScene.brs', 'init() As Void', 62],
  ['pkg:/source/main.brs', 'boot() As Void', 11],
  ['pkg:/source/view.brs', 'render() As Void', 74],
  ['pkg:/source/view.brs', 'renderNow() As Void', 88],
  ['pkg:/source/view_guide.brs', 'renderGuide() As Void', 120],
  ['pkg:/source/view_guide.brs', 'drawRuler() As Void', 419],
  ['pkg:/source/view_guide.brs', 'plateWidth() As Integer', 635],
  ['pkg:/source/view_guide.brs', 'plateNameWidth() As Integer', 630],
  ['pkg:/source/layout.brs', 'layoutPlatePickWidth(widths As Object) As Integer', 140],
];

/**
 * The backtrace as the box carries it: an roArray of associative arrays, outermost frame first, and every
 * member an `roString` - which is what made `textOf()` answer `""` for a reason and what `Replace()` has to
 * reach through.
 */
function deviceFrames() {
  return FRAMES.map(([filename, fn, line]) => ({
    filename: new BrsString(filename),
    function: new BrsString(fn),
    line_number: new BrsString(String(line)),
    // A frame is an associative array, so `fieldOf()`'s own `DoesExist()` read is answered here rather than
    // stood in for: a member this object has is one the box has.
    DoesExist(key) {
      return Object.prototype.hasOwnProperty.call(this, key) && this[key] != null;
    },
  }));
}

const deviceBuiltins = {
  ...builtins,
  // The `roString` arm of `textOf()`, for the cases that cannot load the whole function (its `for each`
  // over an array is in the shim now, but this keeps a frame's member read to one shape). The `fieldOf()`
  // is the box's: a frame is not `invalid`, does exist as a key, and answers an `roString`.
  textOf: (v) => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (v instanceof BrsString) return v.Trim();
    return String(v);
  },
  fieldOf: (obj, name, fallback) => (obj && typeof obj.DoesExist === 'function' && obj.DoesExist(name) ? obj[name] : fallback),
};

test('an array backtrace answers the innermost frame, the line that threw', () => {
  const funcs = loadFunctions(read('roku/source/util.brs'), ['errorFrame', 'utilFrame'], deviceBuiltins);
  assert.equal(funcs.errorFrame(deviceFrames()), 'layout.brs(140)',
    'the box\'s array backtrace does not name the line that threw');
  assert.equal(funcs.errorFrame([]), '', 'an empty backtrace array answers a frame anyway');
  assert.equal(funcs.errorFrame(deviceFrames().slice(0, 1)), 'components/MainScene.brs(62)',
    'a one-frame chain does not answer the frame it has, or a components/ frame lost its directory');
  assert.equal(funcs.errorFrame(deviceFrames().slice(-1)), 'layout.brs(140)',
    'the innermost frame alone is not read');
});

test('the box\'s sentence is the reason and the line, with the real textOf() and a device message', () => {
  // The reason is a device `message` as the catch hands it over: an object the source calls `Trim()` on,
  // never a JS string. `textOf()` decides whether it is read, and the case loads it from util.brs rather
  // than standing in for it - a stand-in that always answered hid a wrong shape in `errorWhere()` once.
  // `numText()` comes along because `textOf()` calls it, though the reason never takes that branch.
  const funcs = loadFunctions(
    read('roku/source/util.brs'),
    ['errorWhere', 'errorFrame', 'utilFrame', 'errorText', 'errorOf', 'textOf', 'fieldOf', 'numText'],
    { ...deviceBuiltins, trim: (s) => String(s).trim() },
  );
  const e = {
    ...deviceError('Type Mismatch.'),
    message: new BrsString('Type Mismatch.'),
    backtrace: deviceFrames(),
  };
  assert.equal(funcs.textOf(e.message), 'Type Mismatch.', 'the box\'s roString message is not read as its text');
  assert.equal(funcs.errorWhere(e), 'layout.brs(140)', 'the sentence does not name the line that threw');
  assert.equal(funcs.errorText(e), 'Type Mismatch. at layout.brs(140)',
    'the console line the paint prints is not the reason and the line');
});

test('the console line is one line, and it carries the frame', () => {
  // `render()` hands `paintFailureLine()` what `errorText()` returned, so the case builds that same string
  // and reads the line back: what the console prints is what a person reading it can act on.
  const funcs = loadFunctions(read('roku/source/view.brs'), ['paintFailureLine'], builtins);
  const line = funcs.paintFailureLine('Type Mismatch. at view_library.brs(212)');
  assert.equal(line, '[videodyne] paint failed: Type Mismatch. at view_library.brs(212)',
    'the console line does not name where the paint threw');
  assert.ok(!line.includes('\n'), 'the console line is more than one line, so a console view cuts it');
});

test('render() prints the line it built, and the screen says the same line', () => {
  const view = read('roku/source/view.brs');
  const render = view.match(/^sub render\(\)[\s\S]*?\nend sub/m);
  assert.ok(render, 'source/view.brs has no render()');
  assert.match(render[0], /print paintFailureLine\(/, 'render() prints a message that names no frame');
  assert.match(render[0], /m\.status\.text = "Videodyne could not draw a frame: " \+ msg/,
    'the screen no longer says the reason it could not draw');
});

test('every paint failure reaches the console, not only the first distinct one', () => {
  // Build 52's first run printed one line and then went silent for every throw after it: the print sat
  // inside `if msg <> m.paintFail then`, so a second failure on the same screen was swallowed. The console
  // is the only record a first-run viewer cannot retry by hand, so the print is outside that test.
  const view = read('roku/source/view.brs');
  const render = view.match(/^sub render\(\)[\s\S]*?\nend sub/m);
  assert.ok(render, 'source/view.brs has no render()');
  const lines = render[0].split('\n');
  const printAt = lines.findIndex((line) => line.includes('print paintFailureLine('));
  assert.ok(printAt >= 0, 'render() no longer prints the paint failure');
  const indent = lines[printAt].match(/^\s*/)[0].length;
  // The catch's own body sits four spaces in; anything deeper than that is inside an `if` that can skip it.
  assert.equal(indent, 8, `the console line is nested ${indent} spaces in, so a repeated failure says nothing`);
});
