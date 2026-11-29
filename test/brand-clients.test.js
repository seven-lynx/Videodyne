import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Android client is the one surface the rename never reached. Its launcher label said Videodyne
// while its own strings - the title strip, the welcome line, the two settings headings, the three
// status and error messages - still said WBTV, so a viewer read one name on the home screen and
// another inside the app. Nothing in the suite read these files, which is why they went stale.
//
// The Kotlin identifiers stay. `WbtvTheme`, `WbtvRoot`, `WbtvApp` and `wbtv_player_view` are internal
// names a rename would only churn, and the `wbtv` preferences file holds a returning viewer's theme,
// filter and server address - renaming it would lose them. The scan strips exactly those before it
// looks, the way `brand-text.test.js` strips the wire literals that must survive the rename.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const name = JSON.parse(read('brand/brand.json')).name;

const AGAIN = /WbtvTheme|WbtvRoot|WbtvApp|wbtv_player|wbtv_theme|prefs_wbtv/g;

const ANDROID = [
  'android/app/src/main/java/com/videodyne/Api.kt',
  'android/app/src/main/java/com/videodyne/AppVm.kt',
  'android/app/src/main/res/xml/network_security_config.xml',
  'android/app/src/tv/java/com/videodyne/ui/Screens.kt',
];

test('the Android client names the product its launcher label names', () => {
  // The scan is what could go quiet, so it is asserted before it is trusted.
  const text = ANDROID.map(read).join('\n');
  assert.ok(text.length > 5000, `the Android sources read ${text.length} characters`);
  const stale = ANDROID.flatMap((file) =>
    read(file)
      .split('\n')
      .map((line, i) => [i + 1, line.replace(AGAIN, '')])
      .filter(([, line]) => /wbtv/i.test(line))
      .map(([n, line]) => `${file}:${n}: ${line.trim()}`),
  );
  assert.deepEqual(stale, [], 'Android strings that still name the old product');
  // And the rename landed, rather than the string merely going missing.
  const screens = read('android/app/src/tv/java/com/videodyne/ui/Screens.kt');
  assert.ok(screens.includes(`Text("${name}"`), 'the title strip does not name the product');
  assert.ok(screens.includes(`Welcome to ${name}`), 'the welcome line does not name the product');
});

test('the IPTV preset note names the product the server names', () => {
  // The note is prose shown in Setup > IPTV, so it is the one server string a viewer reads.
  const block = /const LIVE_PRESETS = \[([\s\S]*?)\n\];/.exec(read('src/server.js'));
  assert.ok(block, 'could not find LIVE_PRESETS in src/server.js');
  assert.deepEqual(block[1].match(/wbtv/gi) || [], [], 'a preset note that still names the old product');
});

test('the developer page sets the knobs the server reads, under their current names', () => {
  // `docs/ENVIRONMENT.md` documents the pre-rename spellings as the alias they are; the page a
  // developer copies a command from has to teach the current name, and the container default it
  // quotes has to be the container's real one. Names only, never the prose.
  const knobs = new Set([...read('src/config.js').matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]));
  assert.ok(knobs.size >= 15, `the config scan found ${knobs.size} environment names`);
  const doc = read('docs/DEVELOPMENT.md');
  const fence = /```bash([\s\S]*?)```/.exec(doc);
  assert.ok(fence, 'could not find the run-it-locally fence in docs/DEVELOPMENT.md');
  const set = [...fence[1].matchAll(/\b([A-Z][A-Z0-9_]{2,})=/g)].map((m) => m[1]);
  assert.ok(set.length >= 3, `the example sets ${set.length} variables`);
  assert.deepEqual(set.filter((n) => n.startsWith('WBTV_')), [], 'the example still teaches the pre-rename names');
  assert.deepEqual(set.filter((n) => !knobs.has(n)), [], 'names in the example that src/config.js does not read');
  assert.deepEqual(doc.match(/\/tmp\/wbtv\b/g) || [], [], 'the container tmpfs the page quotes is the old one');
});
