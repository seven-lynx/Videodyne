import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The owner read the line under the station page's key hint - "one box per track from fifteen minutes
// back, at 24 pixels a minute" - as a caption for the boxes rather than a hint, and asked for it gone on
// every client. The key hint above it stays. This case reads the strings a viewer could be shown in the
// clients that carry a station page in this tree - Android TV and phone (`android/`), the web UI the
// desktop app wraps (`public/`), and Roku (`roku/`) - so the caption cannot come back one surface at a
// time. A client without the page cannot draw the caption, and the three pages arrive on separate
// branches, so each is read only where it is present. A comment explains the code to the next reader and
// never reaches a screen, so the tokenizer skips the comment syntax of each language.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The file that marks a client's station page, or null when this tree has not got one. */
function stationPage(dir, file, marker) {
  const abs = path.join(root, file);
  return fs.existsSync(abs) && fs.readFileSync(abs, 'utf8').includes(marker) ? dir : null;
}

function sources(dir) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const next = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(next);
      else if (/\.(kt|js|css|html|brs|xml)$/.test(entry.name)) out.push(next);
    }
  };
  walk(dir);
  return out;
}

/** Every string literal in a file, with comments skipped: what a client could put in front of a viewer. */
function literals(file) {
  const ext = path.extname(file).slice(1);
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const out = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    // BrightScript's apostrophe is a line comment, not a quote.
    if (ext === 'brs' && c === "'") {
      const end = text.indexOf('\n', i + 1);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let body = '';
      while (j < text.length && text[j] !== c) {
        if (text[j] === '\\') {
          body += text[j + 1] ?? '';
          j += 2;
          continue;
        }
        body += text[j];
        j += 1;
      }
      out.push(body);
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out;
}

test('no client explains the station page\'s box size under its key hint', () => {
  const dirs = [
    stationPage('android/app/src/main', 'android/app/src/tv/java/com/videodyne/ui/Screens.kt', 'private fun MusicPage('),
    stationPage('public', 'public/app.js', 'function renderMusicPage('),
    stationPage('roku/source', 'roku/source/guide.brs', 'function guideStationPage()'),
  ].filter(Boolean);
  assert.ok(dirs.length > 0, 'no client in this tree has a station page, so this case could not fail');

  const files = dirs.flatMap(sources);
  assert.ok(files.length > 20, `the scan found ${files.length} client files, so a path it reads has moved`);

  const caption = [
    /one box per track/i,
    /box size/i,
    /minutes per box/i,
    /pixels? a minute/i,
    /minutes? back,? at \d+ pixels?/i,
    /per track from/i,
  ];
  const offenders = [];
  let seen = 0;
  for (const file of files) {
    for (const text of literals(file)) {
      seen += 1;
      if (caption.some((re) => re.test(text))) offenders.push(`${file}: ${text}`);
    }
  }
  assert.ok(seen > 300, `the scan read ${seen} strings, so the tokenizer stopped seeing the clients`);
  assert.deepEqual(offenders, [],
    'a station page explains its box size again, which the owner asked every client to drop');
});
