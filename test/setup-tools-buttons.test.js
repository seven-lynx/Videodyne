import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A missing optional binary used to cost a shell and an env var, and the only sentence that named a way
// out sent a browser tab to the desktop app. The server now answers `GET /api/tools` and takes the press,
// so the two pages that warn about a missing one have to draw that button - and draw exactly one where
// one archive carries two binaries. Nobody can press a button from `npm test`, so the page is read as
// text (precedent: `test/guide-chips.test.js`, `test/setup-dialog.test.js`).
const web = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const between = (from, to) => web.slice(web.indexOf(from), web.indexOf(to));
const rows = between('function binariesRows(', 'async function tabDiagnostics(');
const diag = between('async function tabDiagnostics(', '// ---- Access, part 2');
const pres = between('async function tabPresentation(', 'function announcerBlock(');
const ann = between('function announcerBlock(', 'function securityBlock(');

test('a missing row takes its press from /api/tools, and the pair draws one button', () => {
  for (const call of [
    "plain('ffmpeg', bins.ffmpeg, 'missing - nothing can play', 'ffmpeg')",
    "plain('yt-dlp', bins.ytdlp, 'missing - adverts and music videos cannot download', 'ytdlp')",
    "plain('Piper', bins.piper, 'missing - announcements are skipped', 'piper')",
  ]) assert.ok(rows.includes(call), `the browser row is not wired to an id: ${call}`);
  // one press fetches ffmpeg *and* ffprobe (`src/tools.js` `locate()`): a second button would be a second
  // fetch of the same archive, so the second row of the pair names no id at all
  assert.ok(rows.includes("plain('ffprobe', bins.ffprobe, 'missing - media cannot be measured')"),
    'the ffprobe row names an id, so the encoder pair draws two buttons for one download');
  assert.ok(rows.includes('one press fetches the pair'), 'the reason only one row carries the button is gone');
});

test('a press disables the row and the server decides when it comes back', () => {
  assert.ok(rows.includes('disabled: !!tool.installing'), 'a row the server is already fetching can be pressed again');
  assert.ok(rows.includes("e.target.textContent = 'Installing…';"), 'the pressed row says nothing while the download runs');
  assert.ok(rows.includes("api(`/api/tools/${id}/install`, { method: 'POST' })"), 'the button does not post to the install route');
  // `installable` is the server's answer, so a page cannot offer a press the route would refuse
  assert.ok(/if \(!tool \|\| ok \|\| !\(tool\.installable \|\| tool\.installing \|\| tool\.error\)\) return row;/.test(rows),
    'the button is drawn without asking the server whether the press can succeed');
  assert.ok(rows.includes("tool.error ? h('span', { class: 'err' }, tool.error) : null"), 'a failed fetch leaves no word beside the row');
  assert.ok(/setTimeout\(\(\) => \{ if \(setupTab === 'diagnostics' && row\.isConnected\) renderSetup\(\); \}, 3000\)/.test(rows),
    'nothing re-reads the row while the server is installing, so it stays on `Installing…` after it lands');
  assert.ok(rows.includes('await desktopDeps.install([r.name])'), 'the desktop window lost the installer that fetches beside it');
});

test('the engine installs from the sentence that says announcements are off', () => {
  assert.ok(ann.includes("'The speech engine (Piper) is not installed yet, so announcements are switched off.'"),
    'the engine warning does not say what it wants, or still says "in this container"');
  assert.ok(!ann.includes('The desktop app can add it from Setup > Diagnostics'),
    'the warning still sends a browser tab to an app it is not running in');
  assert.ok(ann.includes("api('/api/tools/piper/install', { method: 'POST' })"), 'the engine row has no press');
  assert.ok(ann.includes('`Install Piper (${engine.mb} MB)`'), 'the press does not say the size before it is made');
  assert.ok(/setTimeout\(\(\) => \{ if \(setupTab === 'presentation'\) renderSetup\(\); \}, 3000\)/.test(ann),
    'nothing re-reads the engine while it installs, so the sentence outlives the install');
  assert.ok(ann.includes('or point PIPER_BIN at it'), 'a machine with no pinned build is left with a missing button and no way out');
});

test('the Diagnostics note says a channel on air keeps the binaries it started with', () => {
  assert.ok(diag.includes('a channel already on air keeps the binaries it started with'),
    'the note promises a running channel changes the binary under it');
});

test('the Diagnostics Font row gains the install press when the font is missing', () => {
  assert.ok(rows.includes('const fontRow = (font)'), 'the Font row has no builder for its press');
  assert.ok(rows.includes('const tool = served && served.font'), 'the Font row does not read the server answer');
  assert.ok(rows.includes("attachPress(row, tool, 'font')"), 'the Font row has no press');
  assert.ok(diag.includes('binaries.fontRow(st.font)'), 'the Diagnostics tab still draws the old static Font row');
  assert.ok(!diag.includes("row('Font', fontOk"), 'the static Font row is still there');
});

test('both pages read /api/tools, and only a local window prefers the shell', () => {
  for (const [where, tab] of [['Diagnostics', diag], ['Presentation', pres]]) {
    assert.ok(tab.includes("api('/api/tools').catch(() => null)"),
      `${where} does not ask what its rows could fetch, or fails whole when the answer does not come`);
  }
  assert.ok(diag.includes('binariesRows(bins, shell, served)'), 'the rows are drawn without the server answer');
  assert.ok(pres.includes('announcerBlock(body, s, st, served)'), 'the announcer block is drawn without it');
  // the shell installs beside the window and restarts the server; the route installs on the machine that
  // plays. `local` is the one predicate, so a window pointed elsewhere gets the route and never both.
  assert.ok(rows.indexOf('if (!shell || !shell.local)') < rows.indexOf('const rows = shell.rows.map('),
    'the shell rows are drawn before the question of whether this window can install at all is asked');
  assert.ok(!/r\.present \|\| !/.test(rows), 'the shell row asks `local` a second time instead of trusting the branch');
  assert.ok(diag.includes('Install fetches the build this server pins'), 'the browser branch does not say what Install does');
  assert.ok(diag.includes('Install a missing binary, or point FFMPEG_PATH'), 'a page with no answer at all promises a button it cannot draw');
});
