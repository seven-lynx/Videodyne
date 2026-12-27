import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The phone's guide shares the Android chip table; its own change is that a station chip draws station
// rows and every other chip draws the channel list, with no pinned band under either one.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the phone guide draws station rows on a station chip and no pinned band', () => {
  const phone = read('android/app/src/phone/java/com/videodyne/ui/PhoneScreens.kt');
  assert.match(phone, /if \(PhoneNav\.rows\(vm\.musicPage\) == PhoneNav\.Rows\.STATIONS\)/, 'the phone guide has no station page');
  assert.equal(/item\(key = "band-head"\)/.test(phone), false, 'the phone still pins a band under the channel list');
  const nav = read('android/app/src/main/java/com/videodyne/PhoneNav.kt');
  assert.match(nav, /fun rows\(stationPage: Boolean\): Rows = if \(stationPage\) Rows\.STATIONS else Rows\.CHANNELS/);
});
