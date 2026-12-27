import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The web guide's chips and its two pages. `public/app.js` is a classic script that reads the document, so
// it is read as text: a chip that lists the wrong channels is a string that goes stale silently.
//
// The owner's rule: a music or radio station is a page of its own. It answers Music Videos and Radio and
// nothing else - not All, TV, Movies, Live, Networks, Genres, a server group or a media-server source - and
// no chip is added to hold it. A station carries its brand as `network` and its genre as `radio:genre:*`,
// so every other chip asks the medium, not the key.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const chipLine = (src, id) => src.split('\n').find((l) => l.trimStart().startsWith(`['${id}',`)) || '';

test('the web chips list stations only under Music Videos and Radio', () => {
  const web = read('public/app.js');
  for (const id of ['all', 'tv', 'movie', 'live', 'network', 'genre']) {
    const line = chipLine(web, id);
    assert.match(line, /!isStation\(c\)/, `the ${id} chip lists a station: ${line || '(chip not found)'}`);
  }
  assert.match(chipLine(web, 'music'), /\(c\.medium \|\| c\.kind\) === 'music'/, 'Music Videos still lists the video channels');
  assert.match(chipLine(web, 'radio'), /\(c\.medium \|\| c\.kind\) === 'radio'/, 'and Radio still lists the audio ones');
  // a server group and a media-server source are chips too, and neither is a door back onto a station
  assert.match(web, /g:\$\{g\}`[^\n]*!isStation\(c\) && c\.grp === g/, 'a group chip lists a station');
  assert.match(web, /s:\$\{s\}`[^\n]*!isStation\(c\) && c\.source_name === s/, 'a source chip lists a station');
  assert.equal(chipLine(web, 'network').includes("'Music Videos'"), false, 'a second chip copies Music Videos');
});

test('the web guide draws a station page instead of the grid, and the pinned band is gone', () => {
  const web = read('public/app.js');
  assert.match(web, /if \(isStationPage\(S\.filter\)\) \{\s*\n\s*g\.append\(renderMusicPage\(now\)\);/, 'the web guide does not draw a station page');
  assert.match(web, /function renderMusicPage\(now\)/, 'the station page has no renderer');
  assert.equal(/renderBand\(/.test(web), false, 'the web still pins a band under the television rows');
  const css = read('public/style.css');
  assert.match(css, /\.band\.musicpage \{ margin-top: 0; border-top: 0; \}/, 'the station page keeps the pinned band\'s margin and rule');
});

test('a station row keeps its whole number and gives way in the name', () => {
  // Roku cut a four-digit station to "4..." because its number column was a fixed 62 px. The web's number
  // has a floor and no ceiling, and the name is the box that clamps and ellipsizes, so the number reads
  // whole on a row whose name is too long.
  const css = read('public/style.css');
  const num = css.match(/\.chan \.num \{[^}]*\}/)[0];
  assert.match(num, /min-width: 2\.1em/, 'the number has no floor of its own');
  assert.equal(num.replace(/min-width/g, '').includes('width'), false, 'a fixed width can cut the number');
  const name = css.match(/\.chan \.nm \{[^}]*\}/)[0];
  assert.match(name, /overflow: hidden/, 'the name cannot give way to the number');
  assert.match(name, /-webkit-line-clamp: 2/, 'the name has no clamp');
});
