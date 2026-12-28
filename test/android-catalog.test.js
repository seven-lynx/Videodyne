import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The bundled catalog's wiring in the Android app, which `npm test` cannot compile: the JVM proves the
// schedule and the file (`CatalogTest`), and this file proves the pieces around it - that a start with no
// server draws the catalog, that a channel plays one archive.org file through the player the app already
// has, and that neither settings screen grew a second way to do any of it.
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

const app = () => code(read('main/java/com/videodyne/AppVm.kt'));

test('a start with no server draws the catalog, from the APK', () => {
  const vm = app();
  assert.match(vm, /if \(api\.base\.isEmpty\(\)\) \{[\s\S]*?loadCatalog\(\)[\s\S]*?\}/, 'init never draws the catalog');
  const load = block(vm, 'private suspend fun loadCatalog(');
  assert.match(load, /Catalog\.read\(getApplication\(\)\)/, 'the catalog is read from somewhere other than the APK asset');
  assert.match(load, /file\.schema != Catalog\.SCHEMA/, 'a file from a newer generator is drawn instead of refused');
  assert.match(load, /allChannels = file\.channels\.mapIndexed/, 'the packs are not the guide channels');
  assert.match(load, /buildCatalogGuide\(initial = true\)/, 'the catalog loads without a guide window');
  // the window is the server's own: fourteen hours from a half hour before now
  const guide = block(vm, 'private suspend fun buildCatalogGuide(');
  assert.match(guide, /\(now\.toLong\(\) \/ 1800\) \* 1800 - 2 \* 3600/, 'the catalog window does not start where the guide draws');
  assert.match(guide, /Catalog\.guide\(file, from\.toDouble\(\), from \+ 14 \* 3600\.0\)/, 'the catalog window is not fourteen hours');
  assert.match(guide, /nowSec = now/, 'the catalog guide keeps a clock of its own');
});

test('the window slides while the guide is open, as the server\'s does', () => {
  const vm = app();
  assert.match(vm, /delay\(5 \* 60_000L\); if \(api\.base\.isNotEmpty\(\)\) refresh\(false\) else if \(catalogFile != null\) buildCatalogGuide\(false\)/,
    'the five-minute tick never rebuilds the catalog, so its guide stops at the window it started with');
  assert.match(vm, /if \(api\.base\.isNotEmpty\(\)\) refresh\(false\) else if \(catalogFile != null\) buildCatalogGuide\(false\)/,
    'coming back to the foreground does not rebuild the catalog');
});

test('a catalog channel plays one archive.org file, never a server stream', () => {
  const vm = app();
  const start = block(vm, 'private fun startStream(');
  assert.match(start, /if \(api\.base\.isEmpty\(\) && file != null\)/, 'the catalog branch is not gated on having no server');
  assert.match(start, /Catalog\.airingAt\(it, serverClock\.now\(\), file\.epoch\)/, 'the channel plays something other than what the schedule says is on air');
  const branch = start.slice(start.indexOf('if (api.base.isEmpty()'), start.indexOf('player.setMediaItem(LiveRules.liveItem'));
  assert.doesNotMatch(branch, /api\.liveUrl/, 'a catalog channel asks the server for a stream it does not have');
  const play = block(vm, 'private fun playCatalog(');
  assert.match(play, /MediaItem\.fromUri\(Catalog\.url\(item\)\)/, 'the catalog item is not played from the archive.org download address');
  // the next item starts when the file ends, from the same rule
  const advance = block(vm, 'private fun advanceCatalog(');
  assert.match(advance, /Catalog\.airingAt\(pack, serverClock\.now\(\) \+ 1\.0, file\.epoch\)/, 'the next item is not asked of the schedule');
  assert.match(advance, /playCatalog\(next, id\)/, 'a finished catalog item leaves the channel dark');
  const ended = read('main/java/com/videodyne/AppVm.kt');
  assert.match(ended, /if \(playingVod == null && playingId != null && api\.base\.isEmpty\(\)\) \{ advanceCatalog\(\); return \}/,
    'the player\'s ended state never reaches `advanceCatalog`');
});

test('nothing tells a server about a channel it never started', () => {
  const vm = app();
  for (const [what, signature] of [
    ['stopStream', 'private fun stopStream('],
    ['holdChannel', 'private fun holdChannel('],
    ['onBackground', 'fun onBackground('],
  ]) {
    const body = block(vm, signature);
    assert.match(body, /api\.base\.isNotEmpty\(\)|api\.base\.isEmpty\(\)/, `${what} talks to the server with no server configured`);
  }
});

test('the catalog is drawn by the guide the app already has, not a second UI', () => {
  const catalog = read('main/java/com/videodyne/Catalog.kt');
  assert.match(catalog, /fun channel\(index: Int, pack: CatalogPack\): Channel/, 'a pack is not a Channel');
  assert.match(catalog, /item = 0,/, 'a catalog row claims a server item, so a tap asks the server for a detail it does not have');
  assert.match(catalog, /subtitle = pack\.show \?: pack\.name/, 'a row does not carry the show on its second line');
  // neither screen grew a catalog case: they draw `vm.channels` and `vm.programmes`, which is what loads
  for (const screen of ['tv/java/com/videodyne/ui/Screens.kt', 'phone/java/com/videodyne/ui/PhoneScreens.kt']) {
    const src = code(read(screen));
    assert.doesNotMatch(src, /Catalog/, `${screen} has a catalog case of its own instead of drawing the guide it has`);
  }
});

test('the APK carries the catalog, and the test classpath carries the same bytes', () => {
  const gradle = fs.readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8');
  assert.match(gradle, /getByName\("main"\) \{ assets\.srcDir\("\.\.\/\.\.\/assets"\) \}/, 'the catalog asset is not shipped');
  assert.match(gradle, /resources\.srcDir\("\.\.\/\.\.\/assets"\)/, 'the JVM test does not read the shipped catalog');
  assert.match(gradle, /resources\.srcDir\("\.\.\/\.\.\/test\/fixtures"\)/, 'the JVM test does not read the shared airing fixture');
});
