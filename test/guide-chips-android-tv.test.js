import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Android TV guide's chips and its two pages, read as text because the table is Kotlin. The owner's
// rule: a music or radio station answers Music Videos and Radio and nothing else - not All, TV, Movies,
// Live, Networks, Genres or a server group - and a station chip draws a page of its own, never a band
// pinned under the channel rows.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the Android guide lists a station only under Music Videos and Radio', () => {
  const kt = read('android/app/src/main/java/com/videodyne/Filters.kt');
  const models = read('android/app/src/main/java/com/videodyne/Models.kt');
  assert.match(models, /fun isMusic\(c: Channel\)/, 'the shared medium rule has no station predicate');
  assert.match(kt, /private fun station\(c: Channel\) = MusicBand\.isMusic\(c\)/, 'Android has no one station rule');
  for (const id of ['ALL', 'TV', 'MOVIES', 'LIVE', 'NETWORKS', 'GENRES']) {
    const line = kt.split('\n').find((l) => l.includes(`val ${id} = ChannelFilter(`)) || '';
    assert.match(line, /!station\(it\)/, `the Android ${id} chip lists a station: ${line || '(chip not found)'}`);
  }
  const group = kt.split('\n').find((l) => l.includes('fun group(name: String)')) || '';
  assert.match(group, /!station\(it\)/, `the Android group chip lists a station: ${group || '(group not found)'}`);
  assert.match(kt, /fun forChannel\(c: Channel\)/, 'and a station has no chip to land on when a filter empties');
  assert.match(kt, /val MUSIC = ChannelFilter\("music", "Music Videos"\) \{ MusicBand\.medium\(it\) == "music" \}/, 'Music Videos still lists the video channels');
  assert.match(kt, /val RADIO = ChannelFilter\("radio", "Radio"\) \{ MusicBand\.medium\(it\) == "radio" \}/, 'and Radio the audio ones');
});

test('the TV guide draws the station page and reserves no band', () => {
  const tv = read('android/app/src/tv/java/com/videodyne/ui/Screens.kt');
  assert.match(tv, /if \(vm\.musicPage\) \{\s*\n\s*MusicPage\(vm, t, u, modifier\)/, 'the TV guide does not draw a station page');
  assert.equal(/MusicBandStrip/.test(tv), false, 'the TV still pins a band under the television rows');
  assert.match(tv, /GuideLayout\.plan\(maxHeight\.value \+ GuideLayout\.RULER \* u, vm\.channels\.size, u\)/, 'the grid hands the layout the wrong area');
  const layout = read('android/app/src/main/java/com/videodyne/GuideLayout.kt');
  assert.equal(/bandRows|bandVisible|bandHeight/.test(layout), false, 'the TV layout still reserves a band');
  assert.match(layout, /return GuidePlan\(rows, free \/ rows\)/, 'the rows do not fill the area');
});
