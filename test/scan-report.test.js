import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A music-video library that fails to scan used to reach the screen as "Could not scan: Hallyu" - the name and
// nothing else - so an unmounted share, a missing yt-dlp and a curator page that answered with nothing all looked
// like one fault with three different fixes, and a channel whose videos would not resolve was just a test card.
// `src/server.js` binds a port at import and `public/app.js` reads a document, so both ends are read as text, the
// way `test/guide-chips.test.js` reads the chip row.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the scan keeps the reason it threw, and clears the last run when the next starts', () => {
  const src = read('src/server.js');
  assert.match(src, /failed\.push\(\{ library: lib\.name, reason: why \}\)/, 'the reason is thrown away again, so Setup can only name the library');
  assert.match(src, /scan\.failed = failed;/, 'the reasons never reach the status route');
  const start = src.split('\n').find((l) => l.trimStart().startsWith('Object.assign(scan, {')) || '';
  assert.match(start, /failed: \[\]/, 'a failed list from the last run is not cleared, so it outlives the scan it describes');
});

test('a failed scan shows the library and the reason under it', () => {
  const web = read('public/app.js');
  assert.match(web, /const failed = \(s\.failed \|\| \[\]\)/, 'the client never reads the reasons the server sends');
  assert.match(web, /h\('li', \{\}, h\('b', \{\}, f\.library\), f\.reason/, 'the row names the library and drops the reason');
});

test('Diagnostics reports the videos YouTube would not serve', () => {
  assert.match(read('src/server.js'), /yt: ytResolveStatus\(\)/, '/api/status does not publish the resolve count');
  assert.match(read('public/app.js'), /row\('YouTube resolves'/, 'the Diagnostics tab does not render it');
});
