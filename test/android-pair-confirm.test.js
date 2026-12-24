import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A PIN that worked was silent. `connect()` clears `vm.showSettings` (AppVm.kt:276), and the only listener
// on that flag moved the tab *to* Settings - `if (vm.showSettings) tab = Tab.SETTINGS` - so nothing moved it
// back: a successful pairing left the user standing on Settings with a spent PIN in the field and no word
// that the phone now belonged to the server. The move back is a `LaunchedEffect` inside a Composable, and
// the recorded server is `mutableStateOf` in the view model, so no Kotlin test can see either; they are read
// as text here, the way `test/android-address-hint.test.js` reads the same screens.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const PHONE = 'android/app/src/phone/java/com/videodyne/ui/PhoneScreens.kt';
const TV = 'android/app/src/tv/java/com/videodyne/ui/Screens.kt';
const VM = 'android/app/src/main/java/com/videodyne/AppVm.kt';

test('a phone that pairs leaves Settings, instead of standing there with a spent PIN', () => {
  const text = read(PHONE);
  const at = text.indexOf('LaunchedEffect(vm.justConnected)');
  assert.ok(at >= 0, `${PHONE} does not watch vm.justConnected, so a successful pair changes nothing on screen`);
  const effect = text.slice(at, at + 240);
  assert.match(effect, /tab = Tab\.NOW/, `${PHONE} never takes the tab back to NOW, so the user stays on Settings`);
  assert.match(effect, /clearJustConnected\(\)/, `${PHONE} never clears the signal, so it fires on every recomposition`);
});

test('the view model records the pairing it just made, and offers to clear it', () => {
  const vm = read(VM);
  assert.match(vm, /var justConnected by mutableStateOf<String\?>\(null\)/, 'AppVm has no justConnected to watch');
  assert.match(vm, /fun clearJustConnected\(\)/, 'AppVm records a pairing it never clears');
  // One success path, not two: pairWithPin() hands the key to connect(), so the record lives in connect().
  const at = vm.indexOf('fun connect(');
  assert.ok(at >= 0, 'AppVm has no connect() to check');
  const body = vm.slice(at, vm.indexOf('fun pairWithPin(', at));
  assert.match(body, /justConnected = candidate\.base/, 'connect() succeeds without recording the server it joined');
  assert.match(vm, /connect\(candidate\.base, key, onResult\)/, 'pairWithPin() does not go through connect() any more');
});

test('both settings screens confirm only a connection that worked', () => {
  for (const file of [PHONE, TV]) {
    const text = read(file);
    assert.match(text, /Pairing\.notice\(null, vm\.connected\)/, `${file} does not read the connection state`);
    assert.doesNotMatch(text, /Pairing\.notice\(null, vm\.server\)/, `${file} still confirms the saved address`);
    assert.match(text, /✓ /, `${file} shows the confirmation without its tick`);
  }
});

test('a successful request writes the connection state, and a failure clears it', () => {
  const vm = read(VM);
  assert.match(vm, /var connected by mutableStateOf<String\?>\(null\)/, 'AppVm has no connection state for the tick');
  const refresh = vm.slice(vm.indexOf('suspend fun refresh('), vm.indexOf('private fun rebuildChannels(', vm.indexOf('suspend fun refresh(')));
  assert.match(refresh, /onSuccess \{ connected = api\.base \}/, 'a successful guide load does not record the connection');
  assert.match(refresh, /onFailure \{[\s\S]*connected = null/, 'a failed guide load does not clear the connection');
  const connect = vm.slice(vm.indexOf('fun connect('), vm.indexOf('fun pairWithPin(', vm.indexOf('fun connect(')));
  assert.match(connect, /connected = candidate\.base/, 'a successful connect does not record the connection');
});

test('both native clients send their own model name in the pair body', () => {
  const api = read('android/app/src/main/java/com/videodyne/Api.kt');
  assert.match(api, /import android\.os\.Build\b/, 'Api.kt does not import Build for the model name');
  const pair = api.slice(api.indexOf('suspend fun pair('), api.indexOf('fun liveUrl(', api.indexOf('suspend fun pair(')));
  assert.match(pair, /val model = Build\.MODEL/, 'Api.pair() does not read Build.MODEL');
  assert.match(pair, /if \(!model\.isNullOrBlank\(\)\) put\("name", model\)/, 'Api.pair() does not send the model as name');

  const roku = read('roku/source/settings_conn.brs');
  const at = roku.indexOf('sub onNetPairStatus');
  assert.ok(at >= 0, 'roku/source/settings_conn.brs has no onNetPairStatus');
  const body = roku.slice(at, roku.indexOf('sub onNetPair(', at));
  assert.match(body, /CreateObject\("roDeviceInfo"\)\.GetModel\(\)/, 'the Roku pair body does not read roDeviceInfo.GetModel()');
  assert.match(body, /"name"[\s\S]*model\.Replace/, 'the Roku pair body does not send the model as name');
});
