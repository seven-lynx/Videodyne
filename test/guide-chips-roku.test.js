import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Roku guide's chips and its two pages, read as text because the guide is BrightScript. The owner's
// rule: a music or radio station answers Music Videos and Radio and nothing else - not All, TV, Movies,
// Live, Networks, Genres or a group - and the station chips draw only station rows, under the band's own
// 15-minute axis at 24 px a minute, never the grid's half-hour ruler over them.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('the Roku guide lists a station only under Music Videos and Radio', () => {
  const brs = read('roku/source/guide.brs');
  const row = brs.split('\n').find((l) => l.includes('medium: textOf(fieldOf(row, "medium", ""))')) || '';
  assert.ok(row, 'the channel row the guide builds has no medium, so every chip below reads the kind alone');
  assert.match(brs, /med = textOf\(fieldOf\(ch, "medium", ""\)\)/, 'and no channel answers by its medium');
  assert.match(brs, /if med <> "" then return med/, 'a medium, when it has one');
  assert.match(brs, /return textOf\(fieldOf\(ch, "kind", "tv"\)\)/, 'and its kind when it has none, as the page does');
  const body = brs.match(/function guideMatches[\s\S]*?\nend function/)[0];
  for (const id of ['all', 'tv', 'movie', 'live', 'network']) {
    const line = body.split('\n').find((l) => l.includes(`if chipId = "${id}"`)) || '';
    assert.match(line, /not guideBandChannel\(ch\)/, `the Roku ${id} chip lists a station: ${line || '(chip not found)'}`);
  }
  assert.match(body, /if chipId = "genre" then\s*\n\s*if guideBandChannel\(ch\) then return false/, 'and Genres skips a station');
  assert.match(body, /if Left\(chipId, 2\) = "g:"\)? then return not guideBandChannel\(ch\)/, 'a group chip lists a station');
  assert.match(body, /if chipId = "music" then return guideMedium\(ch\) = "music"/, 'the Roku Music Videos chip reads the medium');
  assert.match(body, /if chipId = "radio" then return guideMedium\(ch\) = "radio"/, 'and so does Radio, so a station is not lost from both');
});

test('the Roku station page draws on the band axis and keeps one now line', () => {
  const guide = read('roku/source/guide.brs');
  assert.match(guide, /function guideStationPage\(\) as boolean\s*\r?\n\s*return m\.filterId = "music" or m\.filterId = "radio"/, 'the guide has no station page');
  assert.match(guide, /if chipId = "all" then return not guideBandChannel\(ch\)/, 'All still lists a station');
  const apply = guide.match(/function guideOrdered\([\s\S]*?\nend function/)[0];
  assert.equal(/band\.Push/.test(apply), false, 'a station is still moved under the television rows');
  const draw = read('roku/source/view_guide.brs');
  assert.match(draw, /if guideStationPage\(\) then\s*\r?\n\s*from = guideBandFrom\(\)/, 'the station page still draws the grid ruler over its rows');
  assert.match(draw, /m\.nowX = x0 \+ guideBandBefore\(\) \* px \/ 60/, 'the station page has no now line at the band mark');
  assert.match(draw, /if m\.nowX > 0 then mkRect\(g, m\.nowX, y0, 3, rowH \* visible, t\.now\)/, 'the now line does not cross every shown row');
});
