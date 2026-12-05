import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The example address is a hint, never a value. Both settings screens used to seed the field with
// `192.168.1.110:8420`, so a fresh install could press Connect and dial the author's own LAN address
// without typing anything - and the string shipped inside both APKs as if it were the server to reach.
// The seed is a `remember { mutableStateOf(..) }` inside a Composable, in two flavours, so no Kotlin
// test can see it: it is read as text here, the way `test/guide-chips.test.js` reads the Android table.
//
// `android/app/src/test/java/com/videodyne/ApiTest.kt` carries the same address on purpose - those
// cases assert how an address is *parsed*, which is a different question from what a field starts with.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const SCREENS = [
  'android/app/src/tv/java/com/videodyne/ui/Screens.kt',
  'android/app/src/phone/java/com/videodyne/ui/PhoneScreens.kt',
];
const EXAMPLE = '192.168.1.110:8420';

test('neither settings screen starts its address field with the example', () => {
  for (const file of SCREENS) {
    const seed = read(file).split('\n').find((line) => line.includes('var address by remember'));
    assert.ok(seed, `${file} has no address field to check`);
    assert.match(
      seed.trim(),
      /mutableStateOf\(vm\.server\)/,
      `${file} seeds the address with something other than the saved server: ${seed.trim()}`,
    );
    assert.doesNotMatch(
      seed,
      /ifBlank/,
      `${file} still falls back to a value a fresh install can dial: ${seed.trim()}`,
    );
  }
});

test('the example is only ever shown beside the address field, never submitted', () => {
  for (const file of SCREENS) {
    const lines = read(file).split('\n');
    // Outside a placeholder the literal is a value again, which is the defect this reads for.
    const submitted = lines.filter((line) => line.includes(EXAMPLE) && !line.includes('placeholder'));
    assert.deepEqual(submitted.map((line) => `${file}: ${line.trim()}`), [], 'an example address outside a placeholder');
    // And the hint is still there, on the address field rather than on some other one.
    const hint = lines.findIndex((line) => line.includes(`placeholder = { Text("${EXAMPLE}") }`));
    assert.ok(hint >= 0, `${file} shows no example address`);
    const field = lines.findIndex((line) => line.includes('value = address'));
    assert.ok(field >= 0, `${file} has no address field to check`);
    assert.ok(Math.abs(hint - field) <= 2, `${file} puts the example ${hint - field} lines from the address field`);
  }
});
