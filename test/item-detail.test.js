import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A client holding a guide row has an item id and nothing else: `/api/epg`'s entry carries no show id of its
// own, so "Go to Series" - and telling an episode from a film - had nothing to ask for. `/api/items/:id`
// answers the pair now, read straight off the row it already selects.
//
// `src/server.js` binds a port at import, so nothing injects it: this file is read as text, the way
// `test/scan-report.test.js` reads `/api/status` out of the same source. The two keys were added to a line
// that already existed rather than to a line of their own, because `docs/ARCHITECTURE.md`, `docs/CLIENTS.md`,
// `docs/ENVIRONMENT.md` and `docs/SCHEDULE.md` all cite this file by line number.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

/** The body of one route in `src/server.js`, from its registration to the next one. */
function route(src, url) {
  const start = src.indexOf(`app.get('${url}'`);
  assert.ok(start >= 0, `${url} is not registered in src/server.js`);
  const end = src.indexOf('\napp.', start + 1);
  return src.slice(start, end < 0 ? undefined : end);
}

test('the item detail answers the show id and the kind', () => {
  const body = route(read('src/server.js'), '/api/items/:id');
  assert.match(body, /showId: r\.show_id \?\? null/, 'a client holding a guide row cannot name the series it is watching');
  assert.match(body, /kind: r\.kind/, 'a client cannot tell an episode from a film');
  assert.match(
    body,
    /FROM items i LEFT JOIN shows s ON s\.id=i\.show_id/,
    'both are columns of the row the route already reads, so the answer grew by two keys and queried nothing new',
  );
});

test('docs/API.md names the two keys the answer carries', () => {
  const row = read('docs/API.md').split('\n').find((line) => line.startsWith('| `GET /api/items/:id`')) || '';
  assert.ok(row, 'docs/API.md has no row for GET /api/items/:id');
  assert.match(row, /showId/, 'the row does not mention showId');
  assert.match(row, /kind/, 'the row does not mention kind');
  assert.match(row, /Go to Series/, 'the row does not say what the pair is for');
});
