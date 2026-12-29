import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The Roku package is built from these files by `roku/README.md`'s `tar` line, and the playlist a player
// reads is generated from the same sources. A clone with `core.autocrlf=true` writes them back with CRLF, so
// a zip packed on that machine is not the package that was tested: on 2026-12-26 eight files were committed
// CRLF while the tested package was LF, and a fresh pack differed in eight of thirty-five entries.
// `.gitattributes` pins every text file under `roku/` to LF. These cases are what keep the pin honest:
// `git check-attr` answers what git will write, and the scan answers what it did write - in bytes, because a
// line-oriented read of a file with CR in it answers the same as one without.
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** The pinned set: every tracked file under `roku/` that is not an image. */
export const PINNED = [
  'roku/README.md',
  'roku/bsconfig.json',
  'roku/components/MainScene.brs',
  'roku/components/MainScene.xml',
  'roku/components/NetTask.xml',
  'roku/manifest',
  'roku/source/api.brs',
  'roku/source/draw.brs',
  'roku/source/guide.brs',
  'roku/source/guide_nav.brs',
  'roku/source/keys.brs',
  'roku/source/keys_player.brs',
  'roku/source/lib_chips.brs',
  'roku/source/lib_keys.brs',
  'roku/source/library.brs',
  'roku/source/main.brs',
  'roku/source/net.brs',
  'roku/source/net_task.brs',
  'roku/source/perf.brs',
  'roku/source/player.brs',
  'roku/source/preset.brs',
  'roku/source/settings.brs',
  'roku/source/settings_act.brs',
  'roku/source/settings_conn.brs',
  'roku/source/sheet.brs',
  'roku/source/themes.brs',
  'roku/source/util.brs',
  'roku/source/layout.brs',
  'roku/source/view.brs',
  'roku/source/view_guide.brs',
  'roku/source/view_library.brs',
  'roku/source/view_osd.brs',
  'roku/source/view_settings.brs',
  'roku/source/view_sheet.brs',
  'roku/source/vod.brs',
];

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

test('the pinned list is every tracked text file under roku/', () => {
  const tracked = git(['ls-files', '-z', 'roku'])
    .split('\0')
    .filter(Boolean)
    .filter((file) => !/\.(png|jpe?g|gif|zip)$/i.test(file));
  assert.deepEqual(tracked.sort(), [...PINNED].sort(),
    'a Roku source was added or removed; pin its line endings in .gitattributes and list it here');
});

test('every pinned file is checked out with LF endings', () => {
  const printed = git(['check-attr', 'eol', '--', ...PINNED]);
  const rows = printed.split(/\r?\n/).filter((line) => line !== '');
  assert.equal(rows.length, PINNED.length, `git check-attr answered for every file: ${printed}`);
  for (const row of rows) {
    const [file, attr, value] = row.split(': ');
    assert.equal(attr, 'eol', `${file} answered for ${attr}`);
    assert.equal(value, 'lf', `${file} is checked out with ${value} line endings, so a zip packed here is not the tested package`);
  }
});

test('every pinned file on disk carries no CR byte', () => {
  for (const file of PINNED) {
    const bytes = readFileSync(path.join(ROOT, file));
    const at = bytes.indexOf(0x0d);
    assert.equal(at, -1, `${file} carries a CR at byte ${at} of ${bytes.length}; read the file as bytes, never through a pipe`);
  }
});

test('the images are pinned binary, so nothing rewrites a byte of them', () => {
  const images = git(['ls-files', '-z', 'roku'])
    .split('\0').filter(Boolean).filter((f) => /\.png$/i.test(f));
  const printed = git(['check-attr', 'binary', '--', ...images]);
  for (const row of printed.split(/\r?\n/).filter(Boolean)) {
    assert.match(row, /: binary: set$/, `${row} is not pinned binary`);
  }
});
