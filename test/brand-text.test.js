import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { platformDefaults } from '../src/config.js';

// The product name reached the web UI and nine published documents while the server had long since
// introduced itself as Videodyne, so a viewer read one name in the API and another in the interface.
// BRAND/B3 renamed them; this file is what keeps them renamed, because nothing else in the suite
// reads `public/` or the prose in `README.md` - a string that can go stale silently gets stale.
//
// Some old-name literals are deliberate and belong to another segment: the access-key header and the
// session cookie still accepted after the rename (B5), the `/opt/wbtv` mount in `tools/README.md`, and
// upstream's repository and published image, which have to keep resolving. The environment prefix,
// the container name and the tmpfs path are deliberately *not* among them any more: they were renamed,
// and the last two tests here are what keeps them renamed and keeps the pair in step.
// Two more are this rename's own migration: the old preference keys are still *read* so a returning
// viewer keeps their theme. The scan strips exactly those before it looks, so anything else is a
// regression rather than noise.
//
// The theme is a stored preference: a viewer who chose one before the rename must keep it, so the
// new key has to be read with the old one behind it - asserted here, not left to a manual check.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const OWNED = /WB2024\/WBTV|wb20244\/wbtv|x-wbtv-key|wbtv_session|\/opt\/wbtv|wbtv-theme|wbtv-\$\{key\}/g;

const SURFACES = [
  'public/index.html',
  'public/app.js',
  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'docs/API.md',
  'docs/FEATURES.md',
  'tools/README.md',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/SUPPORT.md',
];

test('the web UI introduces the product by its own name', () => {
  const html = read('public/index.html');
  assert.match(html, /<title>Videodyne<\/title>/, 'the document title names the product');
  // A rebuilt `public/` that dropped the rename would still pass a grep for "Videodyne", so the
  // absence of the old name is asserted too - after the literals another segment owns are removed.
  assert.deepEqual(html.replace(OWNED, '').match(/wbtv/i), null, 'no old name left in the web UI');
  assert.deepEqual(read('public/app.js').replace(OWNED, '').match(/wbtv/i), null, 'nor in its script');
});

test('the documents name the product the same way', () => {
  const stale = SURFACES.filter((f) => /wbtv/i.test(read(f).replace(OWNED, '')));
  assert.deepEqual(stale, [], 'documents still naming the old product');
});

// `docs/COMPARISON.md` is the one published page whose subject is the field this product plays in, and
// the project it came from is one of the six in it: named in a column header, in the bullet that sends a
// reader there, and in the note that records where this came from. The `OWNED` strip above would either
// blind the scan for that page or fail on the column, so the page left `SURFACES` and is pinned here
// instead, the way `NOTICE` is below: this product still introduces itself in the page's own heading, and
// the other name appears only in the three shapes a comparison needs - a table row, a "Pick ..." bullet,
// and the notes line that says what the fork is. A sentence that uses it as this product's name fails.
test('the comparison names the other project only where a comparison needs it', () => {
  const text = read('docs/COMPARISON.md');
  const prose = text.split('\n').filter((line) => /wbtv/i.test(line)
    && !line.startsWith('|')
    && !line.startsWith('- **Pick')
    && !line.startsWith('- Videodyne is a fork of '));
  assert.deepEqual(prose, [], 'the other project named in a sentence that speaks for this one');
  // This product is the first column and the other one is named beside it, so the page cannot quietly
  // become a comparison of five other programs.
  assert.match(text, /^\| \| \*\*Videodyne\*\* \| \[WBTV\]/m, 'the first column is this product');
});

test('a stored theme, filter and fullscreen choice survives the renamed keys', () => {
  const html = read('public/index.html');
  assert.match(html, /getItem\("videodyne-theme"\) \|\| localStorage\.getItem\("wbtv-theme"\)/,
    'the inline script reads the new theme key and falls back to the old one');
  const app = read('public/app.js');
  // One reader that tries the new key then the old, and one writer that only ever writes the new -
  // so the migration happens on the next read instead of silently resetting a viewer's settings.
  assert.match(app, /localStorage\.getItem\(`videodyne-\$\{key\}`\) \?\? localStorage\.getItem\(`wbtv-\$\{key\}`\)/,
    'the stored-preference reader still honours the old key');
  assert.deepEqual(app.match(/localStorage\.setItem\(['"]/g), null,
    'no preference is written under a literal key - the writer owns the new one');
});

// The environment prefix is identity too: it is what an operator types and what `docker logs` shows.
// It is also the one rename where a half-done job costs a viewer a channel - a compose file that
// mounts `/tmp/wbtv` while the server writes to `/tmp/videodyne` sends the segments to a full RAM disk -
// so the path is asserted as a pair (default, image, compose) rather than as three separate greps.
const STALE = /WBTV_|docker logs wbtv|\/tmp\/wbtv|container_name: wbtv|--name wbtv/;

test('the environment prefix, the container name and the tmpfs path are the new ones', () => {
  const surfaces = [...SURFACES, 'docker-compose.yml', 'Dockerfile'];
  const stale = surfaces.filter((f) => STALE.test(read(f)));
  assert.deepEqual(stale, [], 'surfaces still carrying a pre-rename name');
  assert.match(read('docker-compose.yml'), /container_name: videodyne/, 'the container is named after the product');
});

// The database file is the one old name that must not linger in a document: `openDb` moves a pre-rename
// file in place on the first boot, so after B5 nobody types the old name again. `docs/OPERATIONS.md` is
// not on this list because its upgrade note names the old file deliberately, and `docs/UPSTREAM.md`
// records the rename itself.
test('the documents that describe the database name the new file', () => {
  const docs = ['docs/ARCHITECTURE.md', 'docs/DATA-MODEL.md', 'tools/README.md'];
  const stale = docs.filter((f) => /wbtv\.db/.test(read(f)));
  assert.deepEqual(stale, [], 'documents still naming the pre-rename database file');
});

test('every knob keeps the old name behind the new one, and the container agrees with the default', () => {
  const cfgSrc = read('src/config.js');
  for (const knob of ['CONFIG', 'TMP', 'BROWSE_ROOTS', 'WIDTH', 'HEIGHT', 'CRF', 'PRESET', 'FONT', 'SCAN_CONCURRENCY']) {
    assert.match(cfgSrc, new RegExp(`env\\.VIDEODYNE_${knob} \\|\\| env\\.WBTV_${knob}`), `${knob} is read under both names`);
  }
  // The three reads outside `config.js` are the documented exceptions, and they carry the same fallback.
  assert.match(read('src/hw.js'), /VIDEODYNE_HWACCEL \|\| process\.env\.WBTV_HWACCEL/, 'the GPU override');
  assert.match(read('src/hw.js'), /VIDEODYNE_VAAPI_DEVICE \|\| process\.env\.WBTV_VAAPI_DEVICE/, 'the render node');
  assert.match(read('src/broadcaster.js'), /VIDEODYNE_DEBUG \|\| process\.env\.WBTV_DEBUG/, 'the verbose log switch');
  // D2 made the defaults per platform: Windows writes to its own profile and never to `C:\config`, so
  // the pair that still has to agree is the Linux one - the image, its compose file and the container
  // are Linux, and the Linux branch is what Dockerfile:40-45 spells. The Windows half is pinned in
  // test/config-platform.test.js, where it can be checked from either OS.
  const linux = platformDefaults('linux', { home: '/home/me' });
  assert.ok(read('docker-compose.yml').includes(`${linux.tmpDir}:size=`), 'the compose tmpfs mounts the Linux default');
  assert.ok(read('Dockerfile').includes(`VIDEODYNE_TMP=${linux.tmpDir}`), 'the image sets the Linux default');
  assert.ok(read('Dockerfile').includes(`VIDEODYNE_CONFIG=${linux.configDir}`), 'the image and the Linux default agree');
});
// The desktop shell is fork territory (ruling 6.4), so the rename reaches four files no `src/` test
// reads, and two of its failures would be silent: Electron names the profile directory after
// `productName`, so the old one has to be read before the new one is written, and the release glob in
// `desktop.yml` names the artefact from a second file. Both are pinned below.
const DESKTOP = ['desktop/main.js', 'desktop/preload.js', 'desktop/connect.html', 'desktop/README.md',
  'desktop/wizard/index.html', 'desktop/wizard/rules.js', 'desktop/ffmpeg.js'];
// The pre-rename header is still sent on purpose - a server older than the wire-literal rename reads
// only that one - and the pre-rename profile directory is still read on purpose. Same accepted-old-name
// pattern as the theme keys above, so both are stripped before the scan.
const KEPT = /x-wbtv-key|(?:'|`)WBTV(?:'|`)/g;

test('the desktop shell and its installer carry the new name', () => {
  const pkg = JSON.parse(read('desktop/package.json'));
  assert.equal(pkg.name, 'videodyne-desktop', 'the package is named after the product');
  // The installer's identity left the manifest for the build config in `packaging/` (D4), so it is read as
  // text: a YAML parse would mean a dependency, which the four-dependency contract does not allow. The two
  // `-win-` names are #53's fix and are pinned here because a release page shows only what CI uploaded.
  const yml = read('packaging/electron-builder.yml');
  assert.match(yml, /^appId: com\.videodyne\.desktop$/m, 'a new install identity, beside com.videodyne.tv');
  assert.match(yml, /^productName: Videodyne$/m);
  assert.match(yml, /artifactName: Videodyne-Desktop-\$\{version\}-win-portable\.\$\{ext\}/, 'the portable exe is named after the product');
  assert.match(yml, /artifactName: Videodyne-Desktop-\$\{version\}-win-setup\.\$\{ext\}/, 'and so is the installer, under its own name');
  const stale = DESKTOP.filter((f) => /wbtv/i.test(read(f).replace(KEPT, '')));
  assert.deepEqual(stale, [], 'desktop files still naming the old product');
});

test('the shell keeps the old header and the old profile, and CI follows the artefact name', () => {
  const main = read('desktop/main.js');
  assert.match(main, /requestHeaders\['x-videodyne-key'\] = s\.key/, 'every request carries the new header');
  assert.match(main, /requestHeaders\['x-wbtv-key'\] = s\.key/, 'and the one a pre-rename server reads');
  assert.match(main, /\{ 'x-videodyne-key': s\.key, 'x-wbtv-key': s\.key \}/, 'the status probe carries both too');
  assert.match(main, /appData'\), 'WBTV', 'settings\.json'/, 'the profile moved with productName, so the old one is read');
  assert.match(main, /catch \{ \/\* unreadable profile/, 'carrying the profile over may not stop the launch');
  // the checkout may hand this file CRLF endings, so the line break is optional in the pattern. The list of
  // files moved onto the matrix rows on 2026-12-05 - the Raspberry Pi leg uploads its deb and no update
  // metadata - so both halves are pinned: the glob a row names, and the step that reads the row.
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /files: \|\r?\n\s+desktop\/dist\/Videodyne-Desktop-\*/, 'the uploaded artefact');
  assert.match(wf, /path: \$\{\{ matrix\.files \}\}/, 'and the upload step takes the list its own row names');
});

// The fork relationship is the one claim nothing in the suite read: `NOTICE` cannot join `SURFACES`,
// because the upstream project's own name belongs in it and the `OWNED` strip would leave the scan
// blind. So it is pinned here instead, where the assertion can be exact - and `docs/BRAND.md` is
// compared against `brand/brand.json` rather than against a copy of it, so a repaint cannot leave the
// page describing an identity the tree no longer has.
test('the fork relationship is stated, and the licence keeps both holders', () => {
  const notice = read('NOTICE');
  assert.match(notice, /WB2024\/WBTV/, 'NOTICE names the project this fork came from');
  assert.match(notice, /MIT/, 'and the licence both projects ship under');
  assert.match(notice, /no continuity is claimed/i, 'and that the earlier name is not this project');
  assert.match(notice, /endorsed by, sponsored by or affiliated with WB2024/i,
    'and that nothing here implies endorsement');

  const licence = read('LICENSE');
  assert.match(licence, /Copyright \(c\) 2026 WB2024/, "the parent's copyright line is kept");
  assert.match(licence, /Copyright \(c\) 2026 seven-lynx/, "the fork's line is appended");
  // Appended, never rewritten: the parent's line has to come first, and the MIT body has to survive.
  assert.ok(licence.indexOf('2026 WB2024') < licence.indexOf('2026 seven-lynx'),
    'the parent comes first');
  assert.match(licence, /Permission is hereby granted, free of charge/, 'and the MIT body survives');
});

test('the brand document carries no colour the brand file does not', () => {
  const brandDoc = read('docs/BRAND.md');
  assert.match(brandDoc, /brand\/brand\.json/, 'it names the file that is the source');
  assert.match(brandDoc, /node brand\/export\.mjs/, 'and the one command that regenerates a copy');
  assert.match(brandDoc, /NOTICE/, 'and where the attribution lives');
  const declared = new Set((read('brand/brand.json').match(/#[0-9A-Fa-f]{6}/g) || []).map((c) => c.toUpperCase()));
  const quoted = (brandDoc.match(/#[0-9A-Fa-f]{6}/g) || []).filter((c) => !declared.has(c.toUpperCase()));
  assert.deepEqual(quoted, [], 'colours in the document that the brand file does not carry');
});


