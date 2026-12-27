// The first run of a fresh Roku channel: what a viewer sees, and what of it survives a restart.
//
// Build 31 was side-loaded with no baked server and the owner reported two things from the box: the
// server "didn't appear to save", and there was "no option to pair with a pin". Both are the same screen.
// `components/MainScene.brs` opens Settings when `apiBase()` answers empty, and `source/settings.brs`
// listed Theme first, the Connection rows eighteen rows down, and `source/view_settings.brs` draws
// eleven rows - so the address and the PIN were both in the list and neither was on the screen, and the
// first OK of a fresh install changed the theme.
//
// These cases are red on build 31's source and are what the fix is held to: the screen opens on the
// address, the PIN row is inside the rows the screen draws, the prompt names the way to the PIN, and the
// address a viewer types is resolved, kept, and read back by a second `roRegistrySection` the way the next
// launch reads it. `test/roku-brs.mjs` executes the address and registry functions themselves; apiSave()
// is a sub and cannot be evaluated, so its two calls are held as source.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadFunctions } from './roku-brs.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'roku');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');

/** The rows `settingsRows()` builds, in the order it builds them. */
function rowKinds(source) {
  const rows = source.match(/^function settingsRows\(\)[\s\S]*?\nend function/m);
  assert.ok(rows, 'source/settings.brs has no function settingsRows()');
  return [...rows[0].matchAll(/\{\s*kind:\s*"([a-z]+)"/g)].map((m) => m[1]);
}

/** The row the screen opens on: the function if there is one, else the number settingsOpen() writes. */
function openRow(source) {
  if (/^function settingsOpenRow\(/m.test(source)) {
    return loadFunctions(source, ['settingsOpenRow']).settingsOpenRow();
  }
  const open = source.match(/^sub settingsOpen\(\)[\s\S]*?m\.setIdx = (\d+)/m);
  assert.ok(open, 'source/settings.brs has no sub settingsOpen()');
  return Number(open[1]);
}

/** The rows `source/view_settings.brs` draws at once, read from the file rather than assumed. */
function visibleRows() {
  const view = code(read('source/view_settings.brs'));
  const visible = view.match(/visible = (\d+)/);
  assert.ok(visible, 'source/view_settings.brs no longer says how many rows it draws');
  return Number(visible[1]);
}

/** A registry: one store, and a section object per `CreateObject`, as a restart gives a new one. */
function registry() {
  const sections = new Map();
  return {
    section(name) {
      if (!sections.has(name)) sections.set(name, new Map());
      const entries = sections.get(name);
      return {
        Exists: (key) => entries.has(key),
        Read: (key) => (entries.has(key) ? entries.get(key) : ''),
        Write: (key, value) => { entries.set(key, String(value)); return true; },
        Flush: () => true,
      };
    },
  };
}

test('a fresh channel opens Settings on the address, and the PIN row is on the screen', () => {
  // The first screen a channel with no server shows is Settings (components/MainScene.brs). What it opens
  // on, and how far the PIN is from it, is the whole of the owner's report: the list had both rows and the
  // screen drew neither.
  const settings = read('source/settings.brs');
  const rows = rowKinds(settings);
  const open = openRow(settings);
  assert.equal(rows[open], 'address',
    `the settings screen opens on the ${rows[open]} row, not the address: a fresh channel's first OK changes the theme`);
  const pin = rows.indexOf('pair');
  assert.ok(pin >= 0, 'source/settings.brs has no PIN row');
  const shown = visibleRows();
  assert.ok(pin >= open && pin < open + shown,
    `the PIN row is row ${pin - open} below the one the screen opens on, and the screen draws ${shown}: ` +
      'a viewer with no server never sees that there is a way to pair');
  // The address is the row the screen opens on, so nothing above it can be a control the cursor lands on.
  assert.equal(rows[open - 1], 'heading', 'the row above the address is not the heading that names its section');
});

test('the first-run screen says to type the address, and names the way to the PIN', () => {
  // The owner's box showed a list of server switches and no sentence that said what to do. A prompt that
  // names the PIN's own door is what makes the second complaint answerable from the television.
  const draw = code(read('source/view_settings.brs'));
  assert.match(draw, /First run: no server/,
    'the settings screen does not say it is a first run, so the list reads as switches for a server nobody has');
  assert.match(draw, /Setup > Access > Pair a device/,
    'the first-run screen never names where the PIN comes from');
  assert.match(draw, /192\.168\./, 'the first-run prompt does not show the shape of an address');
});

test('the boot asks for a server on the first start, and the console says so', () => {
  // The next device log has to prove the path without a rebuild. The boot already prints one line per
  // stage it passes; the decision that sends a fresh channel to Settings is the one it did not print.
  const scene = code(read('components/MainScene.brs'));
  const boot = scene.match(/^sub boot\(\)[\s\S]*?\nend sub/m);
  assert.ok(boot, 'components/MainScene.brs has no sub boot()');
  assert.match(boot[0], /ask = firstRunAsk\(\)[\s\S]*apiSave\("firstRunSeen", "1"\)[\s\S]*if ask then[\s\S]*\[videodyne\] first run: no server[\s\S]*settingsOpen\(\)/,
    'the boot reaches Settings without a saved first-run flag and a console line that says it was a first run');
  assert.match(boot[0], /no server: setup was asked before/,
    'a later start with no server has no console line, so the guide it lands on cannot be told from a boot that stopped');
});

test('the address prompt is asked once, and a later start lands on the guide', () => {
  // The owner's report: every launch pulled up the address box. The flag is written by the first start
  // and read by the second; the registry stub is what a restart is (a new roRegistrySection over the
  // same store), so this walks the two starts the television makes.
  const api = read('source/api.brs');
  const preset = read('source/preset.brs');
  for (const name of ['apiSetting', 'apiBase', 'firstRunAsk']) {
    assert.match(api, new RegExp(`^function ${name}\\(`, 'm'), `source/api.brs has no function ${name}()`);
  }
  for (const name of ['presetServer', 'presetKey']) {
    assert.match(preset, new RegExp(`^function ${name}\\(`, 'm'), `source/preset.brs has no function ${name}()`);
  }
  const reg = registry();
  const brs = loadFunctions([api, preset], ['apiSetting', 'apiNormalise', 'apiHasPort', 'apiIsHttps', 'apiBase', 'apiHost', 'firstRunAsk', 'presetServer', 'presetKey'], {
    CreateObject: (type, name) => {
      assert.equal(type, 'roRegistrySection', `api.brs makes a ${type} for a registry read`);
      return reg.section(name);
    },
  });

  // Start one: no address, no flag - the boot asks, then keeps the flag.
  assert.equal(brs.firstRunAsk(), true, 'a fresh install with no server is not asked for an address');
  reg.section('videodyne').Write('firstRunSeen', '1');

  // Start two: still no address, the flag is kept - the guide, not the box.
  assert.equal(brs.firstRunAsk(), false, 'the address prompt comes back on the next start');

  // The flag never stands in front of a real address, and a build with a preset still asks nobody.
  reg.section('videodyne').Write('server', 'http://192.168.1.110:8420');
  assert.equal(brs.firstRunAsk(), false, 'a saved address is asked for anyway');
});

test('a start that already has an address never asks, flag or no flag', () => {
  const api = read('source/api.brs');
  const preset = read('source/preset.brs');
  const brs = loadFunctions([api, preset], ['firstRunAsk', 'apiBase', 'apiSetting', 'apiNormalise', 'apiHasPort', 'apiIsHttps', 'presetServer', 'presetKey'], {
    CreateObject: () => ({ Exists: () => true, Read: () => 'http://192.168.1.110:8420', Write: () => true, Flush: () => true }),
  });
  assert.equal(brs.apiBase(), 'http://192.168.1.110:8420');
  assert.equal(brs.firstRunAsk(), false, 'a configured channel is sent to Settings at start');
});

test('the address a viewer types is resolved, kept, and read back by the next launch', () => {
  const api = read('source/api.brs');
  const preset = read('source/preset.brs');
  for (const name of ['apiSetting', 'apiNormalise', 'apiHasPort', 'apiIsHttps', 'apiBase', 'apiHost']) {
    assert.match(api, new RegExp(`^function ${name}\\(`, 'm'), `source/api.brs has no function ${name}()`);
  }
  const reg = registry();
  const brs = loadFunctions([api, preset], ['apiSetting', 'apiNormalise', 'apiHasPort', 'apiIsHttps', 'apiBase', 'apiHost', 'presetServer', 'presetKey'], {
    CreateObject: (type, name) => {
      assert.equal(type, 'roRegistrySection', `api.brs makes a ${type} for a registry read`);
      return reg.section(name);
    },
  });

  // A fresh install: the registry has never held the name, and this tree's preset answers empty.
  assert.equal(brs.apiSetting('server'), '', 'a fresh registry answers an address');
  assert.equal(brs.apiBase(), '', 'a fresh channel resolves to a server, so it would never be sent to Settings');

  // The shapes a person types, through the function the channel actually keeps the answer with.
  assert.equal(brs.apiNormalise('192.168.1.110'), 'http://192.168.1.110:8420');
  assert.equal(brs.apiNormalise('http://192.168.1.110:9000'), 'http://192.168.1.110:9000');
  assert.equal(brs.apiNormalise('https://videodyne.example'), 'https://videodyne.example:8443');

  // What apiSave() does with it: one write, then the flush that puts it in the registry rather than in
  // the section object. The sub cannot be evaluated here, so the two calls are held in order.
  const save = code(api).match(/^sub apiSave\([\s\S]*?\nend sub/m);
  assert.ok(save, 'source/api.brs has no sub apiSave()');
  const writeAt = save[0].indexOf('.Write(');
  const flushAt = save[0].indexOf('.Flush()');
  assert.ok(writeAt > 0, 'apiSave() does not write the value');
  assert.ok(flushAt > writeAt, 'apiSave() writes without flushing, so the next launch reads an empty registry');

  // The restart: a second roRegistrySection over the same store, which is all a launch is.
  const resolved = brs.apiNormalise('192.168.1.110');
  reg.section('videodyne').Write('server', resolved);
  assert.equal(brs.apiSetting('server'), resolved, 'the saved address is not read back by a new section');
  assert.equal(brs.apiBase(), resolved, 'the next launch does not boot from the address the screen kept');

  // The console line the next device log reads: the host alone, with no scheme, no port and no path.
  assert.equal(brs.apiHost(resolved), '192.168.1.110', 'the console line for a saved server is not its host alone');
  assert.equal(brs.apiHost('https://videodyne.example:8443'), 'videodyne.example');
});

test('the first-run console lines name the step and never the key', () => {
  const conn = code(read('source/settings_conn.brs'));
  const settings = code(read('source/settings.brs'));
  const open = settings.match(/^sub settingsOpen\(\)[\s\S]*?\nend sub/m);
  assert.ok(open, 'source/settings.brs has no sub settingsOpen()');
  assert.match(open[0], /\[videodyne\] settings opened/,
    'Settings opens with no console line, so a screen that never drew cannot be told from one never opened');
  const saved = conn.match(/^sub onNetAddress\([\s\S]*?\nend sub/m);
  assert.ok(saved, 'source/settings_conn.brs has no sub onNetAddress()');
  assert.match(saved[0], /print "\[videodyne\] server saved " \+ apiHost\(/,
    'a kept address is not on the console, or is printed with more than its host');
  const pair = conn.match(/^sub onNetPairStatus\([\s\S]*?\nend sub/m);
  assert.ok(pair, 'source/settings_conn.brs has no sub onNetPairStatus()');
  assert.match(pair[0], /print "\[videodyne\] pair status /, 'the pairing state is not on the console');
  // Nothing these lines print may carry the access key or a URL that has one on it.
  for (const line of conn.split('\n').filter((l) => /^\s*print\b/.test(l))) {
    assert.doesNotMatch(line, /apiUrl\(|apiSetting\("key"\)|GetString|\.text\b/, `a console line prints a value that can carry the key: ${line.trim()}`);
  }
});
