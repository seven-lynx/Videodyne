import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The Android app's first run, held to the owner's rule: the address is asked on the very first start of
// an install and never again. `AppVm`'s init used to open Settings whenever `api.base` was empty, which is
// every launch on a device with no server - the box that came back each time the app was reopened.
//
// The decision is a pure object (`FirstRun.kt`) and its two starts are proven by `FirstRunTest.kt` on the
// JVM. This file holds the wiring the JVM cannot see: that init keeps the flag before it asks, that the
// screens draw the first-run wording from that flag rather than from "no server", and that the prompt can
// be left. `npm test` runs no Kotlin, so the shape is read here, the way `android-init-order.test.js` reads
// the constructor order.
const SRC = new URL('../android/app/src/', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, SRC), 'utf8');
const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
const block = (source, signature) => {
  const at = source.indexOf(signature);
  assert.ok(at >= 0, `no ${signature}`);
  let depth = 0;
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(at, i + 1);
  }
  assert.fail(`${signature} has no closing brace`);
};

test('the rule asks only a first start with no server', () => {
  const rule = code(read('main/java/com/videodyne/FirstRun.kt'));
  assert.match(rule, /fun asks\(server: String, seen: Boolean\): Boolean = server\.isBlank\(\) && !seen/,
    'FirstRun.asks no longer means "no server and never asked": the prompt is back on every start or never shown');
  // the two starts, as the JVM test reads them
  const jvm = read('test/java/com/videodyne/FirstRunTest.kt');
  assert.match(jvm, /assertTrue\(FirstRun\.asks\("", false\)\)/, 'no case proves a first start asks');
  assert.match(jvm, /assertFalse\(FirstRun\.asks\("", true\)\)/, 'no case proves a later start is silent');
  assert.match(jvm, /assertFalse\(FirstRun\.asks\("http:\/\/192\.168\.1\.110:8420", false\)\)/,
    'no case proves a configured server is never asked for');
});

test('init keeps the first-run flag before it asks, asks nothing on a later start, and draws the catalog either way', () => {
  const app = code(read('main/java/com/videodyne/AppVm.kt'));
  // the class has more than one `init` block; this is the one that decides the first screen
  const init = block(app.slice(app.lastIndexOf('init {', app.indexOf('FirstRun.asks'))), 'init {');
  const askAt = init.indexOf('FirstRun.asks(api.base, prefs.firstRunSeen)');
  const keepAt = init.indexOf('prefs.firstRunSeen = true');
  const openAt = init.indexOf('showSettings = true');
  assert.ok(askAt > 0, 'init no longer reads FirstRun.asks, so the prompt is gated by something else');
  assert.ok(keepAt > askAt, 'init opens the prompt before the flag is kept: a viewer who backs out is asked again');
  assert.ok(openAt > keepAt, 'the prompt is not opened by the first-run branch');
  assert.match(init, /if \(ask\) \{[\s\S]*?firstRun = true[\s\S]*?showSettings = true/,
    'the first-run screen is not marked as one, so it draws the ordinary Settings title');
  // #448's screen is a prompt over the guide, not a substitute for it: the catalog is drawn whether this
  // start asks for an address or not, so Back leaves a viewer on the free channels and never on an empty grid.
  assert.match(init, /if \(api\.base\.isEmpty\(\)\) \{[\s\S]*?loadCatalog\(\)[\s\S]*?\}/,
    'a start with no server draws no catalog, so Back from the prompt lands on an empty guide');
  assert.ok(init.indexOf('loadCatalog()') < askAt, 'the catalog is drawn after the prompt, so the guide is blank behind it');
  assert.doesNotMatch(init, /if \(api\.base\.isEmpty\(\)\) showSettings = true/,
    'the old gate is back: Settings opens on every launch with no server');
});

test('opening Settings later is deliberate and clears the first-run wording', () => {
  const app = code(read('main/java/com/videodyne/AppVm.kt'));
  const open = block(app, 'fun openSettings()');
  assert.match(open, /firstRun = false/, 'a deliberate Settings open still draws the first-run screen');
  assert.match(open, /showSettings = true/);
  // a saved server leaves the prompt in the past as well, whether it came from a PIN or a typed address
  const connect = block(app, 'fun connect(');
  assert.match(connect, /firstRun = false/, 'a joined server leaves the first-run wording on the next open');
});

test('the flag is kept in SharedPreferences, so it outlives the process', () => {
  const prefs = code(read('main/java/com/videodyne/Prefs.kt'));
  assert.match(prefs, /var firstRunSeen: Boolean[\s\S]*?get\(\) = sp\.getBoolean\("firstRunSeen", false\)[\s\S]*?set\(v\) = sp\.edit \{ putBoolean\("firstRunSeen", v\) \}/,
    'firstRunSeen is not a kept boolean, so a relaunch asks again');
});

test('the TV settings screen draws from firstRun, and Back always leaves the prompt', () => {
  const tv = code(read('tv/java/com/videodyne/ui/Screens.kt'));
  assert.match(tv, /val first = vm\.firstRun/, 'the TV screen still decides "first" from an empty address');
  assert.doesNotMatch(tv, /val first = vm\.server\.isBlank\(\)/, 'the empty-address gate is back on the TV screen');
  assert.match(tv, /BackHandler \{ vm\.showSettings = false \}/,
    'Back is disabled on the first-run screen, so the prompt traps a viewer who does not want a server');
  assert.match(tv, /TvButton\("✕  Close", false, t, u, if \(!first\) Modifier\.focusRequester\(initialFocus\) else Modifier\)/,
    'the first-run screen has no visible way out');
});

test('the phone settings screen draws from firstRun too', () => {
  const phone = code(read('phone/java/com/videodyne/ui/PhoneScreens.kt'));
  assert.match(phone, /val first = vm\.firstRun/, 'the phone screen still decides "first" from an empty address');
  assert.doesNotMatch(phone, /val first = vm\.server\.isBlank\(\)/, 'the empty-address gate is back on the phone screen');
});
