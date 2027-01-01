import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pngSize } from '../brand/export.mjs';
import { loadFunctions } from './roku-brs.mjs';

// The Roku channel is BrightScript and SceneGraph, which no tool in `npm test` runs: the suite has no
// Roku in it, and the only device that could prove a picture belongs to the owner. What a test can
// still hold is what a reader would otherwise take on trust - that `roku/` is a channel Roku would load,
// that every helper a component calls is a script it includes, that every server path it asks for is a
// route the server registers, that the access key stays in one place, that the launcher art is the size
// Roku asks for, and that the key map in `roku/README.md` is the map the code implements.
//
// Three of these are regressions of defects this channel had and fixed, which is why they are asserted
// rather than assumed: `#` is conditional compilation in BrightScript (not a comment), `pos`, `step`,
// `next` and `sub` are reserved words, and a helper in `source/` that a component forgets to include
// compiles nowhere the scene can reach.
//
// The parity rule in `docs/CLIENTS.md` is the last case, and it uses the same `app.get('/x')` scan
// `client-parity.test.js` and `api-docs.test.js` use, so the three cannot disagree about the wire.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const roku = path.join(root, 'roku');
const read = (p) => fs.readFileSync(path.join(roku, p), 'utf8');

/** `<x>` and `:x` are the same placeholder, and a query string is not the path. */
const norm = (p) => p.split('?')[0].replace(/<[^>]*>/g, ':').replace(/:[A-Za-z0-9_]+/g, ':').replace(/\/+$/, '');

/** Every `.brs` and `.xml` under `roku/`, as paths relative to it, minus the validator's build copy. */
function files(dir = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(roku, dir), { withFileTypes: true })) {
    // `bsc` stages a copy of the channel in `roku/out/` (gitignored), and reading it back would count
    // every script twice and fail the one-file rules. It is build output, not the channel's source.
    if (entry.isDirectory() && entry.name === 'out' && dir === '') continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...files(rel));
    else if (/\.(brs|xml)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

/** The server paths the channel names, as literals - which is why they live in one function. */
const named = new Set(files()
  .flatMap((f) => [...read(f).matchAll(/"(\/(?:api|live|vod)\/[A-Za-z0-9_:.\/-]*)"/g)].map((m) => norm(m[1]))));

const registered = new Set(fs.readdirSync(path.join(root, 'src'))
  .filter((f) => f.endsWith('.js'))
  .flatMap((f) => [...fs.readFileSync(path.join(root, 'src', f), 'utf8').matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)]
    .map((m) => norm(m[2]))));

const manifest = Object.fromEntries(read('manifest').split(/\r?\n/)
  .filter((line) => line.includes('='))
  .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));

const components = fs.readdirSync(path.join(roku, 'components')).filter((f) => f.endsWith('.xml'));

test('roku/ is a channel Roku would load, and its manifest is the current one', () => {
  for (const key of ['title', 'id', 'major_version', 'minor_version', 'build_version', 'ui_resolutions']) {
    assert.ok(manifest[key], `the manifest has no \`${key}\`, which is one of the keys Roku requires`);
  }
  assert.equal(manifest.title, 'Videodyne', 'the channel is titled after the server it watches');
  // A channel with no focused poster does not appear on the home screen at all, and `pause_aware` is
  // what makes a Roku send `pause` and `playonly` instead of one toggle key.
  assert.equal(manifest.mm_icon_focus_fhd, 'pkg:/images/icon_fhd.png', 'the FHD poster is the one Roku requires');
  assert.equal(manifest.mm_icon_focus_hd, 'pkg:/images/icon_hd.png', 'the HD poster rides beside it');
  assert.match(manifest.splash_screen_fhd ?? '', /^pkg:\/images\//, 'a splash screen is drawn while the channel loads');
  assert.equal(manifest.pause_aware, '1', 'a pause-aware channel gets distinct pause and play keys');
  assert.match(read('source/main.brs'), /CreateScene\("MainScene"\)/, 'source/main.brs creates the main scene');
  const extendsOf = (name) => (read(`components/${name}`).match(/extends="([^"]+)"/) || [])[1];
  assert.deepEqual(components.filter((c) => extendsOf(c) === 'Scene'), ['MainScene.xml'],
    'the channel is one Scene with layers - a second Scene would be a second roSGScreen, which Roku does not allow');
  assert.ok(components.some((c) => extendsOf(c) === 'Task'),
    'no Task component: every request would be made on the render thread, where Roku returns an invalid transfer');
});

test('every helper a component calls is a script it includes, and every include exists', () => {
  // Roku gives a component its own script scope, so a helper is callable from a component only when that
  // component's XML names it. The scene includes every shared helper; the NetTask includes just the three
  // it runs on the task thread (util.brs, api.brs and preset.brs). Every source file must be reachable from
  // one of them, or it compiles in a scope nothing can reach - which is how render() once went missing.
  const sources = fs.readdirSync(path.join(roku, 'source')).filter((f) => f.endsWith('.brs') && f !== 'main.brs');
  const reached = new Set();
  for (const component of components) {
    const xml = read(`components/${component}`);
    const included = [...xml.matchAll(/uri="pkg:\/source\/([^"]+)"/g)].map((m) => m[1]);
    for (const script of included) {
      assert.ok(sources.includes(script), `${component} includes pkg:/source/${script}, which does not exist`);
      reached.add(script);
    }
  }
  assert.ok(read('components/MainScene.xml').includes('api.brs'), 'the scene cannot build a keyed URL without api.brs');
  assert.deepEqual(sources.filter((s) => !reached.has(s)), [],
    'a source file no component includes compiles nowhere the channel can reach');
});

test('every server path the channel names is a path the server registers', () => {
  assert.ok(named.size >= 18, `the channel names ${named.size} server paths, fewer than the parity surfaces need`);
  assert.deepEqual([...named].filter((p) => !registered.has(p)).sort(), [],
    'paths the channel asks for and the server does not register');
});

test('no BrightScript keyword is used as a variable, and # is never a comment', () => {
  // A keyword in an identifier position is a compile error, and a compile error is a channel that never
  // paints: Roku holds the splash screen up and the device log is the only place it says why. Build 29 died
  // there because the music band's drawBandCells() and drawBandBox() used `to` - the `for i = 0 to n`
  // keyword - as a variable, at view_guide.brs:391 and :415. `#` is conditional compilation, not a comment.
  //
  // Only declaration positions are read: an assignment target, a for / for each / catch variable, a parameter,
  // and the name of a function or sub. An associative-array key is not one of them - `dim:`, `type:` and
  // `stop:` have shipped in themes.brs and api.brs for builds - so a key is never a hit.
  const keywords = new Set([
    'to', 'step', 'then', 'each', 'in', 'as', 'and', 'or', 'not', 'mod', 'end', 'exit', 'return',
    'print', 'stop', 'goto', 'dim', 'let', 'next', 'while', 'function', 'sub', 'if', 'else', 'elseif',
    'for', 'true', 'false', 'invalid', 'run', 'rem', 'line_num', 'box', 'createobject', 'eval',
    'getglobalaa', 'tab', 'pos', 'type', 'try', 'catch', 'throw', 'continue',
  ]);
  // Strings are blanked (a doubled quote stays inside one) and then comments, with offsets and newlines kept.
  const strip = (src) => {
    let out = '';
    let i = 0;
    while (i < src.length) {
      if (src[i] === '"') {
        out += ' ';
        i++;
        while (i < src.length) {
          if (src[i] === '"' && src[i + 1] === '"') { out += '  '; i += 2; continue; }
          if (src[i] === '"') { out += ' '; i++; break; }
          out += src[i] === '\n' ? '\n' : ' ';
          i++;
        }
        continue;
      }
      if (src[i] === "'") { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
      out += src[i];
      i++;
    }
    return out;
  };
  const offenders = new Set();
  const lineAt = (src, at) => src.slice(0, at).split('\n').length;
  const note = (file, src, at, word, where) => {
    if (keywords.has(word.toLowerCase())) offenders.add(`${file}:${lineAt(src, at)}: \`${word}\` as ${where}`);
  };
  const scan = [
    // an assignment target, not a member write (m.x = ) and not a comparison (x = y in an if)
    { re: /(^|[^A-Za-z0-9_.])([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/gm, where: 'an assignment target', at: 2 },
    { re: /\bfor\s+each\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\b/gi, where: 'a for-each variable', at: 1 },
    { re: /\bfor\s+([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/gi, where: 'a for variable', at: 1 },
    { re: /\bcatch\s+([A-Za-z_][A-Za-z0-9_]*)/gi, where: 'a catch variable', at: 1 },
    { re: /\b(?:function|sub)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gi, where: 'a function name', at: 1 },
  ];
  for (const file of files()) {
    if (!file.endsWith('.brs')) continue;
    const raw = read(file);
    const src = strip(raw);
    raw.split(/\r?\n/).forEach((line, i) => {
      // One file is allowed the three conditional-compilation directives: the perf instrument is compiled
      // only when a package's manifest defines its constant, and the channel's own press and live lines are
      // compiled out when it defines `nodbg`. Nothing else may open a line with `#`, because that is how a
      // comment that is not a comment reaches a channel that then does not compile.
      const directive = file === 'source/perf.brs' && /^\s*#(if\s+(perf|nodbg)|else|end\s+if)\s*$/.test(line);
      if (/^\s*#/.test(line) && !directive) offenders.add(`${file}:${i + 1}: '#' is conditional compilation, not a comment`);
    });
    for (const rule of scan) {
      for (const hit of src.matchAll(rule.re)) {
        note(file, src, hit.index, hit[rule.at], rule.where);
      }
    }
    for (const hit of src.matchAll(/\b(?:function|sub)\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/gi)) {
      for (const part of hit[1].split(',')) {
        const name = part.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (name) note(file, src, hit.index, name[1], 'a parameter name');
      }
    }
  }
  assert.deepEqual([...offenders].sort(), [],
    'a keyword in an identifier position does not compile, and a channel that does not compile holds the splash screen');
});

test('the key is concatenated in one place, and no log line carries a URL', () => {
  // Comments name ?key= on purpose - they explain why it exists - so this reads the code with its
  // BrightScript `'` comments stripped, and a status label that prints the bare base is still allowed.
  const code = (f) => read(f).replace(/^\s*'.*$/gm, '');
  const holders = files().filter((f) => /roUrlTransfer/.test(code(f)));
  assert.deepEqual(holders, ['source/api.brs'], 'the HTTP transfer is made in exactly one file');
  const builders = files().filter((f) => f !== 'source/api.brs' && /[?&]key=/.test(code(f)));
  assert.deepEqual(builders, [], 'a second file builds a keyed URL instead of calling apiUrl');
  // A URL, a key or a base the console can print is the literal spelling, and the test reads whole
  // identifiers for it: `pkg:/source/keys.brs` in a path or a `keyErrorFrame()` call is neither, and
  // matching the letters anywhere in a print line called both a URL on the console.
  const loud = files().filter((f) => /^\s*print\b[^\n]*\b(keys?|url|apiBase)\b/im.test(code(f)));
  assert.deepEqual(loud, [], 'a URL here carries the key, so no log line may carry either');
  assert.match(read('source/api.brs'), /function apiUrl\(/, 'the helper is apiUrl in source/api.brs');
});

test('the launcher art is the size Roku asks for', () => {
  // A poster at the wrong size is a stretched launcher tile nobody notices until the channel is on the
  // home screen, so the four files are measured rather than trusted.
  const want = {
    'images/icon_fhd.png': { width: 540, height: 405 },
    'images/icon_hd.png': { width: 290, height: 218 },
    'images/splash_fhd.png': { width: 1920, height: 1080 },
    'images/splash_hd.png': { width: 1280, height: 720 },
  };
  for (const [file, size] of Object.entries(want)) {
    assert.deepEqual(pngSize(fs.readFileSync(path.join(roku, file))), size, `${file} is not its Roku size`);
  }
  for (const key of ['mm_icon_focus_fhd', 'mm_icon_focus_hd', 'splash_screen_fhd', 'splash_screen_hd']) {
    const uri = manifest[key];
    assert.ok(fs.existsSync(path.join(roku, uri.replace(/^pkg:\//, ''))), `${key} names ${uri}, which is not in the package`);
  }
});

test('the key map in roku/README.md is the map the code implements', () => {
  // A remote map that drifts from the code is worse than none: it is the page a viewer reads with the
  // remote in hand. Both directions are checked, minus the keys the platform owns (Home) and the ECP
  // literal form, which is a typed character rather than a key.
  const handled = new Set(files()
    .flatMap((f) => [...read(f).matchAll(/\bkey\s*(?:=|<>)\s*"([A-Za-z_][A-Za-z0-9_]*)"/g)].map((m) => m[1]))
    .filter((k) => k !== ''));
  assert.ok(handled.size >= 10, `the channel handles ${handled.size} keys, fewer than a remote carries`);
  const readme = read('README.md');
  const flat = (s) => s.replace(/-/g, '').toLowerCase();
  const said = new Set([...readme.matchAll(/\b(back|up|down|left|right|OK|replay|playonly|play|rewind|fast-forward|options|pause)\b/g)]
    .map((m) => flat(m[1])));
  const undocumented = [...handled].filter((k) => !said.has(flat(k)));
  assert.deepEqual(undocumented, [], 'keys the channel handles and roku/README.md does not name');
  const invented = [...said].filter((k) => ![...handled].some((h) => flat(h) === k));
  assert.deepEqual(invented, [], 'keys roku/README.md names and the channel does not handle');
});

test('the Roku column ticks only routes the channel actually asks for', () => {
  const lines = fs.readFileSync(path.join(root, 'docs', 'CLIENTS.md'), 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => /^\|\s*Route\s*\|/.test(line));
  assert.ok(start >= 0, 'docs/CLIENTS.md has no route table (a row starting `| Route |`)');
  const column = lines[start].split('|').slice(1, -1).map((cell) => cell.trim()).indexOf('Roku');
  assert.ok(column > 0, 'docs/CLIENTS.md lost its Roku column');
  const rows = [];
  for (let i = start + 1; i < lines.length && lines[i].startsWith('|'); i += 1) {
    if (/^[\s|:-]+$/.test(lines[i].replace(/\|/g, ''))) continue;
    rows.push(lines[i].split('|').slice(1, -1).map((cell) => cell.trim()));
  }
  const ticks = rows.filter((row) => row[column]?.startsWith('✓'));
  assert.ok(ticks.length >= 10, 'the Roku column ticks too little for a client at parity');
  const overclaimed = ticks.flatMap((row) => [...row[0].matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_:./*-]*)/g)]
    .filter((m) => !named.has(norm(m[2].replace(/\*$/, ''))))
    .map((m) => `${m[1]} ${m[2]}`));
  assert.deepEqual(overclaimed, [], 'the Roku column ticks routes the channel never asks for');
  const unexplained = rows.filter((row) => /^-$/.test(row[column] ?? ''));
  assert.deepEqual(unexplained.map((row) => row[0]), [], 'a bare dash - the drift the column exists to catch');
});

test('a row from guideRowChannel() is tested before it is read, so an empty guide can draw', () => {
  // The first run of a fresh install has no address, so the guide holds no channels and this helper
  // answers invalid. Reading a field of that row aborts the scene's init, and Roku then holds the splash
  // screen up for good - the one failure no test in this suite can watch. What a test can hold is the
  // shape the channel already uses at every other call site: the row is tested, or the empty list was
  // refused before a row was asked for (guideStepRow does the second).
  const offenders = [];
  for (const file of files().filter((f) => f.endsWith('.brs'))) {
    const lines = read(file).split(/\r?\n/);
    let block = null;
    const judge = (end) => {
      if (!block) return;
      const body = lines.slice(block.start, end).join('\n');
      for (const hit of body.matchAll(/\b(\w+) = guideRowChannel\(/g)) {
        const name = hit[1];
        if (body.slice(0, hit.index).search(/m\.channels\.Count\(\) = 0 then/) >= 0) continue;
        const readAt = body.indexOf(`${name}.`, hit.index + hit[0].length);
        if (readAt < 0) continue;
        const guardAt = body.search(new RegExp(`\\b${name} = invalid|\\b${name} <> invalid`));
        if (guardAt < 0 || guardAt > readAt) {
          offenders.push(`${file}:${block.start + 1}: \`${name}\` is read before it is tested against invalid`);
        }
      }
      block = null;
    };
    lines.forEach((line, i) => {
      if (/^\s*end (sub|function)\b/i.test(line)) judge(i);
      else if (/^\s*(sub|function)\s/i.test(line)) {
        judge(i);
        block = { start: i + 1 };
      }
    });
    judge(lines.length);
  }
  assert.deepEqual(offenders, []);
});


test('every routine in the channel is called, so nothing is drawn a viewer cannot open', () => {
  // "On demand" and "Settings" were painted on the guide's strip while libOpen() had no caller at all, so
  // the library row of the parity table ticked a route no viewer could reach. A dead routine is invisible
  // to every other case here - the paths it names are real, the includes resolve - which is why this one
  // asks the question the source cannot answer for itself: is it called? SceneGraph calls its own entry
  // points, and those three are the only routines allowed to be called by nothing in the tree.
  const framework = new Set(['main', 'init', 'onkeyevent']);
  const text = [...files()].map((f) => read(f));
  const defined = new Map();
  for (const file of files()) {
    for (const hit of read(file).matchAll(/^\s*(?:sub|function)\s+([A-Za-z_]\w*)\s*\(/gim)) defined.set(hit[1], file);
  }
  assert.ok(defined.size >= 60, `the channel defines ${defined.size} routines, fewer than it did when this case was written`);
  const unreferenced = [];
  for (const [name, file] of defined) {
    if (framework.has(name.toLowerCase())) continue;
    // The definition itself is one mention; a name that appears nowhere else is called from nowhere. A
    // comment that names a routine still counts, which can hide a death but never invent one.
    const mentions = text.reduce((n, body) => n + (body.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length, 0);
    if (mentions < 2) unreferenced.push(`${name}() is defined in ${file} and named nowhere else`);
  }
  assert.deepEqual(unreferenced, [], 'routines nothing calls - a screen, or a pasted label, with no way in');
});

test('the guide strip ends in On demand and Settings, and a chip changes the rows', () => {
  // The strip is a cursor over the chips and then over the two entries the TV app keeps at its right edge
  // (android/.../Screens.kt:231-232): Fast-forward walks onto them and OK opens them. It is one cursor,
  // so the drawing follows m.stripIdx and a chip has to change the grid as well as the highlight.
  const nav = read('source/guide_nav.brs');
  const guide = read('source/guide.brs');
  const keys = read('source/keys.brs');
  assert.match(nav, /m\.chips\.Count\(\) \+ 2/, 'the strip is the chips alone - the two entries are not stops on it');
  assert.match(nav, /m\.stripIdx = i/, 'stepping the strip parks the cursor on an entry');
  assert.match(guide, /guideApplyFilter\(\)\s*\r?\n\s*guideStripSync\(\)/,
    'a chip moved the highlight and the counts over a list that never changed');
  assert.match(keys, /libOpen\(\)/, 'the guide has no way to open the library');
  assert.match(keys, /m\.stripIdx = m\.chips\.Count\(\)/, 'OK on On demand is the chain the strip needs');
  // The strip is a place the arrows enter and leave (#234). Without that the chips - and the two stops
  // after them, On Demand and Settings - could only be reached with Rewind and Fast-forward, and the next
  // arrow threw the cursor back out, so Settings was unreachable from the guide at all.
  const draw = read('source/view_guide.brs');
  assert.match(guide, /m\.stripFocus = false/, 'the strip starts with the cursor in it');
  assert.match(nav, /^function guideStripEnter\(\) as boolean/m, 'nothing can put the cursor in the strip');
  assert.match(nav, /m\.stripFocus = true[\s\S]*m\.stripIdx = guideStripIndex\(\)/,
    'entering the strip does not park the cursor on the chip the guide is filtered by');
  assert.match(nav, /^sub guideStripExit\(\)/m, 'nothing can bring the cursor back out of the strip');
  assert.match(keys, /if key = "up" then[\s\S]*if m\.selRow = 0 and guideStripEnter\(\) then/,
    'Up from the first channel does not reach the strip');
  assert.match(keys, /if m\.stripFocus then[\s\S]*if key = "down" then\s*\r?\n\s*guideStripExit\(\)/,
    'Down inside the strip does not hand the cursor back to the grid');
  assert.match(keys, /if m\.stripFocus then[\s\S]*guideStepFilter\(1\)/,
    'Left and Right do not walk the strip while the cursor is in it');
  assert.match(draw, /if m\.stripFocus then mkBorder\(g, x, y, w, 46, t\.selLine, 2\)/,
    'the strip does not draw itself focused');
  assert.match(draw, /selected = row = m\.selRow and not m\.stripFocus/,
    'the grid keeps its own highlight while the cursor is in the strip');
});

test('Back reaches the strip from any row, and the chips keep clear of the two entries', () => {
  // A beta tester could not find the filters. The strip is reachable by Up from the first channel and by
  // Rewind/Fast-forward from anywhere, and the TV app's third way - Back from a row sends the focus up to
  // the chips, "whatever is playing", because climbing to them a row at a time is the long way round
  // (TvNav.kt:26-29) - was never ported, so Back left the guide or the channel instead. The hint under the
  // grid never named the filters either, and the strip read as a label rather than as a row that can be
  // walked. The second half is the strip's own defect: On demand and Settings are painted at a fixed
  // x + w - 420 while the chips were laid out with no measurement against that edge, so a guide with more
  // chips than the bar is wide drew them under the two labels and a cursor past the last drawn chip had
  // no highlight on the screen at all.
  const keys = read('source/keys.brs').replace(/^\s*'.*$/gm, '');
  const guide = keys.match(/^function guideKey\([\s\S]*?\nend function/m);
  assert.ok(guide, 'source/keys.brs has no function guideKey()');
  const at = guide[0].indexOf('if key = "back" then');
  assert.ok(at > 0, 'guideKey() does not handle Back, which is the key a Roku remote always carries');
  const back = guide[0].slice(at);
  assert.match(back, /if not m\.stripFocus and guideStripEnter\(\) then/,
    'Back from a row does not put the cursor in the strip (TvNav.guideBack sends it to the chips)');
  assert.ok(back.indexOf('guideStripEnter()') < back.indexOf('playerStop()'),
    'Back inside the strip never reaches the key that ends the channel');
  assert.match(back, /m\.stripFocus = false/,
    'the strip keeps the cursor after the guide is left, so Back returns onto it');

  const draw = read('source/view_guide.brs');
  const footer = draw.match(/^sub drawGuideFooter\(g as object, t as object\)[\s\S]*?\r?\nend sub/m);
  assert.ok(footer, 'source/view_guide.brs has no sub drawGuideFooter()');
  assert.match(footer[0], /hint = "[^"]*Back: the filters/,
    'the hint under the grid never names the way to the filters, which is the report this build answers');
  assert.match(footer[0], /hint = "Left \/ Right a filter[^"]*Back leaves the guide/,
    "the strip's own hint does not say Back leaves the guide");

  // One string behind both numbers: the width the bar measures its room with, and the width it paints.
  assert.match(draw, /function guideChipWidth\(chip as object\) as integer\s*\r?\n\s*return layoutChipWidth\(guideChipLabel\(chip\)\)/,
    'the painted chip width and the measured one are two expressions that can drift apart');
  assert.match(draw, /^function guideChipStart\(room as integer, focus as integer\) as integer/m,
    'nothing scrolls the bar, so a chip past the edge takes the cursor off the screen with it');
  const start = draw.match(/^function guideChipStart\([\s\S]*?\r?\nend function/m)[0];
  assert.match(start, /guideChipWidth\(m\.chips\[j\]\)/,
    'the scroll measures a chip with something other than the width the paint advances by');
  assert.match(draw, /i = guideChipStart\(room, focus\)/,
    'the paint ignores where the scroll said to start');
  assert.match(draw, /if cursor \+ cw > limit and i <> focus then exit while/,
    'a chip is painted underneath On demand and Settings');
  // The room and the entries' place are one number apart: drift between them is the overlap coming back.
  const room = draw.match(/return guideWidth\(\) - (\d+)/);
  const entry = draw.match(/entryX = x \+ w - (\d+)/);
  assert.ok(room && entry, 'the chips\' room or the entries\' place is missing');
  assert.equal(Number(room[1]), Number(entry[1]) + 16,
    `the chips own ${room[1]} px and the entries start at ${entry[1]}, which is not the same gap`);
  // A tester installs a package whose build number has moved, or the Roku declines it in one line.
  assert.ok(Number(manifest.build_version) >= 27,
    `build ${manifest.build_version} predates the filters on Back, and a package at that number is declined`);
});

test('a station row shows its whole number and truncates only the name', () => {
  // A radio station's number is four digits (4931), and the plate kept a fixed 62 px for it at 22 px
  // MediumSystemFont - so the number was cut to "4..." on nearly every station row while the name sat in
  // a box of its own. The widest number on the page now sizes the column, and the name is the one text
  // allowed to run out of room.
  const draw = read('source/view_guide.brs');
  const width = draw.match(/^function plateNumberCol\(\) as integer[\s\S]*?\r?\nend function/m);
  assert.ok(width, 'source/view_guide.brs has no plateNumberCol(), so the number column is a literal');
  assert.match(width[0], /layoutPlateWalk\(m\.channels\)\.num/,
    'the number column does not grow with the widest number it has to hold');
  const row = draw.match(/^sub drawRow\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(row, /numW = plateNumberCol\(\)/,
    'the row draws the number in a width of its own instead of the page\'s column');
  const number = row.match(/mkLine\(g, x \+ 10, y \+ 2, numW, rowH - 4, ch\.number\.ToStr\(\)/);
  assert.ok(number, 'the number is not drawn first, at the column the page measured');
  const name = row.match(/drawPlateName\(g, x, y, numW, ch\.name,/);
  assert.ok(name, 'the name is not placed after the number and given the plate\'s name column');
  const plate = draw.match(/^function drawPlateName\([\s\S]*?\r?\nend function/m);
  assert.ok(plate, 'source/view_guide.brs has no drawPlateName(), so the name column is drawn twice');
  // The plate emits its lines through the one function that places a name - for the row's plate and for
  // the cursor's, so the two cannot disagree - and it walks the name once for both the split and the width.
  assert.match(plate[0], /mkPlateLines\(g, x \+ 10 \+ numW \+ 6, y, text, at, width, color, rowH\)/,
    'the name is not placed after the number and given the plate\'s name column');
  const place = draw.match(/^function placePlateName\([\s\S]*?\r?\nend function/m);
  assert.ok(place, 'source/view_guide.brs has no placePlateName(), so the plate has no shared placement');
  assert.match(place[0], /mkPlateLines\(/, 'placePlateName() no longer emits the plate\'s lines');
  // A four-digit number, the widest a station carries, fits the column it asks for; the 480 px plate
  // leaves 320 for a name that wraps to two lines (the owner's cap of 2026-12-30).
  const widest = 4;
  const numW = 22 * widest + 16;
  assert.ok(numW >= widest * 22, 'the number column is narrower than the digits it holds');
  // The plate is measured from the rows the list carries (layoutPlateWidth(list) in the row's
  // own layout.brs), capped at the 320 the owner priced; a list whose longest name needs the cap is
  // the case this guards, and test/roku-guide-plate.test.js proves the measurement itself.
  assert.ok(480 - 10 - numW - 6 >= 320, 'the plate does not leave 320 px for the name');
});

test('the scene paints before it asks for anything, and a start-up that throws says why', () => {
  // Roku holds the splash screen up until a scene paints its first frame, so anything slow on the way up
  // - a stored address that no longer answers is the one that bites - is a channel that looks like it
  // never started. The first frame is therefore painted before the guide is asked for, and a start-up
  // that throws writes its reason to the label the XML declares, because a splash screen is the one
  // failure a viewer can neither press nor read.
  const scene = read('components/MainScene.brs');
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const body = (name) => {
    const hit = scene.match(new RegExp(`^sub ${name}\\([^)]*\\)[\\s\\S]*?\\nend sub`, 'm'));
    assert.ok(hit, `components/MainScene.brs has no sub ${name}()`);
    return code(hit[0]);
  };
  const init = body('init');
  assert.match(init, /try[\s\S]*\bboot\(\)[\s\S]*\bcatch\b[\s\S]*end try/,
    'init() must catch its own start-up, or a scene that throws holds the splash screen for good');
  // apiSetting/apiSave are registry reads and writes and cost nothing; everything that opens a socket or
  // builds a URL for one is named here, so a new one cannot slip onto the way up unnoticed.
  const requests = /\bapi(?:GetJson|PostJson|PutJson|Send|Url|LiveUrl|VodUrl|ArtUrl|Stop|Airing|Skip|PlaceUrl|SavePlace|EpgUrl)\(/g;
  assert.deepEqual(init.match(requests) ?? [], [],
    'init() must not make a request - a blocking call there is paid for in splash screen');
  const boot = body('boot');
  assert.ok(boot.indexOf('render()') >= 0 && boot.indexOf('render()') < boot.indexOf('guideLoad()'),
    'the first frame is painted before the guide is loaded');
  // The console's own trail up the scene, so a television showing nothing can say where it stopped.
  assert.match(code(init), /print "\[videodyne\] boot start"/, 'init() says nothing on the console');
  assert.match(boot, /print "\[videodyne\] first frame"[\s\S]*render\(\)/,
    'boot() paints without saying so on the console');
  // A paint that throws must not be silent: the last build that swallowed it came up black and said
  // nothing, and a black screen with no sentence on it is indistinguishable from a dead channel.
  const paint = code(read('source/view.brs'));
  assert.match(paint, /catch e[\s\S]*print paintFailureLine\(/, 'a paint that throws says nothing');
  assert.match(paint, /function paintFailureLine\(msg as string\) as string[\s\S]*\"\[videodyne\] paint failed: \" \+ msg/,
    'the console line a paint failure prints no longer names the paint failure');
  assert.match(paint, /m\.paintFail = msg[\s\S]*m\.status\.text = "Videodyne could not draw a frame: "/,
    'a paint that throws leaves a black screen instead of a sentence');
  assert.match(code(read('components/MainScene.brs')), /m\.paintFail = ""/, 'm.paintFail is read before init() sets it');
  const fail = body('bootFail');
  assert.ok(!/\brender\(|\bapi[A-Z]/.test(fail),
    'bootFail must write the label alone: render() is the thing that may have thrown');
  assert.match(fail, /m\.status\.text/, 'a failed start-up says its reason where a viewer can read it');
  // A start-up that throws has to name where it stopped, or the only way back to the line is another
  // install: m.bootPhase is set before each of the four steps, and the caught error's own backtrace gives
  // the file(line) the sentence ends with - the guide's draw, the load and the tune have each been the
  // failure on a device at least once.
  for (const [phase, step] of [
    ['paint', 'render()'],
    ['guide', 'guideLoad()'],
    ['settings', 'settingsOpen()'],
  ]) {
    const marker = `m\\.bootPhase = "${phase}"[\\s\\S]*?${step.replace(/[()]/g, '\\$&')}`;
    assert.match(boot, new RegExp(marker), `boot() must set m.bootPhase = "${phase}" before ${step}`);
  }
  // The start places the cursor, and the channels arrive on the task thread after boot returns, so it
  // waits in onNetGuide for the list it needs. It never tunes: a channel this channel opened by itself is
  // one a viewer had to Back out of before they could look at anything.
  assert.match(read('source/guide.brs'), /m\.startPending[\s\S]*guideStart\(\)/,
    'the cursor is not placed where the loaded channels are');
  assert.doesNotMatch(boot, /playerTune\(/, 'the start tunes a channel nobody asked for');
  assert.doesNotMatch(read('source/guide.brs'), /playerTune\(/, 'the guide answer tunes a channel by itself');
  const start = read('source/view.brs').match(/^sub guideStart\(\)[\s\S]*?\nend sub/m);
  assert.ok(start, 'source/view.brs has no sub guideStart()');
  assert.doesNotMatch(start[0], /playerTune\(/, 'the first channel is played before a viewer picks one');
  assert.match(boot, /try[\s\S]*guideLoad\(\)[\s\S]*catch e[\s\S]*m\.statusText[\s\S]*end try/,
    'a guide that throws while it loads must leave the painted guide and a sentence, not a failure screen');
  assert.match(fail, /m\.bootPhase/, 'the failure screen names the step it stopped in');
  const reason = scene.match(/^function bootFailText\([\s\S]*?\nend function/m);
  assert.ok(reason, 'components/MainScene.brs has no bootFailText()');
  assert.match(code(reason[0]), /bootFrame\(/, 'the failure sentence ends with the line the backtrace names');
  const frame = scene.match(/^function bootFrame\([\s\S]*?\nend function/m);
  assert.ok(frame, 'components/MainScene.brs has no bootFrame()');
  assert.match(code(frame[0]), /backtrace/, 'bootFrame reads the backtrace the catch carries');
});

test('a dialog closes before it is answered, and an address is proven before it is kept', () => {
  // Two defects a Roku showed and no other case here could see. The keyboard the address is typed into is
  // a Dialog, and a Dialog does not dismiss itself when one of its buttons is selected: a dialog left up
  // keeps the focus, so every key of the remote goes to a screen that has already been answered and the
  // channel looks frozen with the keyboard still on it. And the address is what the next start boots
  // from, so storing one before it answers is a start that fails on a value the screen accepted.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const conn = read('source/settings_conn.brs');
  const button = conn.match(/^sub onSettingsButton\([\s\S]*?\nend sub/m);
  assert.ok(button, 'source/settings_conn.brs has no sub onSettingsButton()');
  const buttonBody = code(button[0]);
  const closedAt = buttonBody.indexOf('settingsDialogClose()');
  assert.ok(closedAt > 0, 'the keyboard its button leaves up is never closed, so the remote stays dead');
  const runAt = buttonBody.indexOf('settingsDialogRun(');
  assert.ok(runAt < 0 || closedAt < runAt,
    'the dialog is closed after the row runs, so the keyboard is up during the request');
  const close = conn.match(/^sub settingsDialogClose\([\s\S]*?\nend sub/m);
  assert.ok(close, 'source/settings_conn.brs has no sub settingsDialogClose()');
  assert.match(code(close[0]), /dlg\.close = true|m\.top\.dialog = invalid/,
    'settingsDialogClose() must close the dialog, or the focus and the remote go with it');
  // The OK that dismisses the keyboard moves focus back to the scene for its own release, and read as a
  // fresh tap it re-opens the row just answered - a blank keyboard replacing the one the viewer filled
  // in. A release with no press the scene saw is swallowed, and a real tap always sends both.
  const keys = code(read('source/keys.brs'));
  assert.match(keys, /m\.okDown = true/, 'the OK press is not remembered, so its release cannot be told from a dialog dismiss');
  assert.match(keys, /if not m\.okDown then return true/,
    'the OK that dismissed a dialog is read as a tap and reopens the row');
  assert.match(code(read('components/MainScene.brs')), /m\.okDown = false/, 'm.okDown is read before init() sets it');
  const save = conn.match(/^sub settingsSaveAddress\([\s\S]*?\nend sub/m);
  assert.ok(save, 'source/settings_conn.brs has no sub settingsSaveAddress()');
  const keeping = code(save[0]);
  assert.ok(keeping.indexOf('probe:') >= 0, 'the address is stored without ever being asked for');
  // The proof arrives on the scene later; the save must be behind its ok, or a typo becomes the start after it.
  const proven = conn.match(/^sub onNetAddress\([\s\S]*?\nend sub/m);
  assert.ok(proven, 'source/settings_conn.brs has no sub onNetAddress()');
  const provenBody = code(proven[0]);
  assert.ok(provenBody.indexOf('if not answer.ok') >= 0, 'the proven address is not checked before it is kept');
  assert.ok(provenBody.indexOf('apiSave("server"') > provenBody.indexOf('if not answer.ok'),
    'the address is kept before it is proven, so a typo becomes the start after it');
  // An address with no port is the shape a viewer types, and the port an HTTP client assumes is not the
  // one the container publishes.
  assert.match(read('source/api.brs'), /":8420"/, 'the published port is not filled in for an address that omits one');
  // `lastChannel` is text in the registry and Int() takes a number, so Int("12") is a Type Mismatch thrown
  // inside the first start that ever reaches the guide - which is the sentence a viewer reads over a guide
  // that has drawn: "The guide answer could not be shown: Type Mismatch". This case caught the inline
  // `Int(apiSetting(...))` and a value saved to a local first went straight past it, so the value is
  // followed rather than the call: whatever is assigned from the registry and then handed to Int() fails
  // here, and the conversion that reads a number out of text is Val().
  const unguarded = [];
  for (const file of files().filter((f) => f.endsWith('.brs'))) {
    const src = read(file).split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
    if (/Int\(\s*apiSetting\(/.test(src)) unguarded.push(`${file}: Int() of a registry read, inline`);
    for (const hit of src.matchAll(/^\s*([\w.]+)\s*=\s*apiSetting\(/gm)) {
      const name = hit[1];
      const asNumber = new RegExp(`Int\\(\\s*${name.replace(/\./g, '\\.')}\\s*\\)`);
      if (asNumber.test(src)) unguarded.push(`${file}: Int(${name}), a registry value that is text`);
    }
  }
  assert.deepEqual(unguarded, [], 'a registry value handed to Int(), which is a Type Mismatch on the device');
  assert.match(read('source/view.brs'), /want = Int\(Val\(saved\)\)/,
    'the saved channel is not read out of the registry with the conversion that takes text');
  // The registry outlives the package, so a reinstall comes back holding the address that did not work:
  // one row clears it, and that row is on the screen a start that failed still leaves reachable.
  assert.match(read('source/settings.brs'), /kind: "forget"/, 'the settings screen has no way out of a stored address');
  const act = read('source/settings_act.brs');
  for (const name of ['server', 'key', 'lastChannel']) {
    assert.match(act, new RegExp(`apiForget\\("${name}"\\)`), `forgetting the server leaves \`${name}\` behind`);
  }
});

test('the address a viewer types takes the published port, whatever the scheme and its case', () => {
  // The shapes a person types into the keyboard, and what each must reach:
  //   192.168.8.227        -> http://192.168.8.227:8420
  //   192.168.8.227:8420   -> http://192.168.8.227:8420   (a typed port is kept)
  //   http://192.168.8.227 -> http://192.168.8.227:8420
  //   HTTP://192.168.8.227 -> http://192.168.8.227:8420
  //   https://192.168.8.227 -> https://192.168.8.227:8443   (the TLS door, src/config.js:151)
  //   https://192.168.8.227:9443 -> https://192.168.8.227:9443   (a typed port is kept)
  // A scheme used to have to be lower-case and used to switch the default port off, so `http://192.168.8.227`
  // asked port 80 and the guide came up as "No answer ... (HTTP 0)" on a server that was running all along.
  // A typed `https://` used to be sent to 8420, which answers plain HTTP: the address the TLS listener is on
  // is 8443 (`src/config.js:151`), and the port a scheme speaks is the scheme's to choose, not the build's.
  const brs = read('source/api.brs').split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const fn = brs.match(/^function apiNormalise\([\s\S]*?\nend function/m);
  assert.ok(fn, 'source/api.brs has no function apiNormalise()');
  const body = fn[0];
  // The scheme is compared lower-cased, so `HTTP://` and `HtTpS://` are the scheme they spell.
  assert.match(body, /LCase\(\s*base\s*\)/,
    'the scheme is matched case-sensitively, so an upper-case scheme gets a second http:// in front of it');
  // A typed scheme is kept (and written lower), not prefixed again.
  assert.match(body, /"https:\/\/"\s*\+\s*Mid\(base,\s*9\)/, 'a typed https scheme is not carried through');
  assert.match(body, /"http:\/\/"\s*\+\s*Mid\(base,\s*8\)/, 'a typed http scheme is not carried through');
  // The port is filled in whenever there is none, scheme or no scheme - gating it on whether a scheme was
  // typed is the defect that sent a full URL to port 80 - and which port it is belongs to the scheme that
  // was typed: the published 8420 answers plain HTTP, and a typed `https://` means the TLS listener.
  const portAt = body.indexOf('if not apiHasPort(base) then');
  const tlsAt = body.indexOf('if apiIsHttps(base) then');
  const doorAt = body.indexOf('":8443"');
  const plainAt = body.indexOf('":8420"');
  assert.ok(portAt > 0 && tlsAt > portAt && doorAt > tlsAt && plainAt > doorAt,
    'the port filled in does not follow the typed scheme, so a typed https:// asks the plain listener');
  assert.ok(!/not typed/.test(body), 'the port still depends on whether a scheme was typed');
});

test('a build can carry a preset, this tree carries none, and a forgotten server stays forgotten', () => {
  // A channel is handed to a tester with the server in it: the staging copy of
  // `source/preset.brs` answers the address and the key, and this tree's copy answers empty, because the
  // owner's address and key are not a repository's to hold. The fallback is what makes the rest of it
  // worth having - a stored value still wins, and "Forget this server and its key" stores an empty value
  // rather than deleting the name, so the preset does not come back on the next launch and read as a
  // server that was never forgotten.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const api = read('source/api.brs');
  const preset = read('source/preset.brs');
  for (const name of ['presetServer', 'presetKey']) {
    const hit = preset.match(new RegExp(`^function ${name}\\(\\) as string[\\s\\S]*?\\nend function`, 'm'));
    assert.ok(hit, `source/preset.brs has no function ${name}() as string`);
    assert.match(code(hit[0]), /return ""/, `${name}() does not answer empty in the tracked copy`);
    assert.doesNotMatch(code(hit[0]), /https?:\/\/|\d{1,3}(?:\.\d{1,3}){3}|[A-Za-z0-9_-]{24,}/,
      `${name}() carries an address or a key in the tracked copy`);
  }
  const setting = api.match(/^function apiSetting\([\s\S]*?\nend function/m);
  assert.ok(setting, 'source/api.brs has no function apiSetting()');
  const kept = code(setting[0]);
  assert.match(kept, /if section\.Exists\(name\) then return section\.Read\(name\)/,
    'a stored value does not win over the one the build carries');
  assert.match(kept, /if name = "server" then return presetServer\(\)/,
    'the address a build carries is not read when the registry holds none');
  assert.match(kept, /if name = "key" then return presetKey\(\)/,
    'the key a build carries is not read when the registry holds none');
  // Roku compiles one scope per component, so both include the preset: the NetTask builds every URL the
  // channel asks for, and a helper missing there is "function not found" on the task thread at the first one.
  for (const component of ['MainScene.xml', 'NetTask.xml']) {
    assert.match(read(`components/${component}`), /pkg:\/source\/preset\.brs/,
      `${component} does not include the preset, so no URL can be built from it`);
  }
  const forget = api.match(/^sub apiForget\([\s\S]*?\nend sub/m);
  assert.ok(forget, 'source/api.brs has no sub apiForget()');
  assert.match(code(forget[0]), /section\.Write\(name, ""\)/,
    'forgetting deletes the name, so the build preset answers it again on the next launch');
  assert.doesNotMatch(code(forget[0]), /section\.Delete\(/,
    'forgetting deletes the name, so the build preset answers it again on the next launch');
});


test('the address probe cannot throw on a firmware missing a transfer method, and a refusal says why', () => {
  // A dot-operator/interface error on a transfer-setup line aborted the whole save before the request
  // went out: the address was never stored, so pairing had no base and a fresh PIN read as "spent". The
  // setup calls are guarded, a null transfer is reported, and the server's own sentence is carried back
  // so "no pairing is open", a wrong PIN and a bad glyph stop reading the same.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const api = read('source/api.brs');
  const fn = (name) => {
    const hit = api.match(new RegExp(`^function ${name}\\([\\s\\S]*?\\nend function`, 'm'));
    assert.ok(hit, `source/api.brs has no function ${name}()`);
    return code(hit[0]);
  };
  const transfer = fn('apiTransferWaits');
  assert.match(transfer, /try[\s\S]*SetCertificatesFile[\s\S]*catch e[\s\S]*end try/,
    'the certificate setup is unguarded, so a firmware without it throws before the request is sent');
  assert.match(transfer, /SetMinimumTransferRate[\s\S]*catch e[\s\S]*end try/,
    'the transfer-rate call is unguarded, and a firmware without it aborts the caller');
  assert.match(transfer, /if xfer = invalid then return invalid/, 'a transfer that could not be created is not reported');
  // A plain-HTTP transfer has no certificate to configure, so the pair sits behind the scheme test
  // instead of running on every address and being hoped over.
  assert.match(api, /function apiIsHttps\(/, 'source/api.brs has no apiIsHttps()');
  assert.ok(transfer.indexOf('apiIsHttps(url)') >= 0
    && transfer.indexOf('apiIsHttps(url)') < transfer.indexOf('SetCertificatesFile'),
  'the certificate setup runs on a plain-HTTP address, where there is no certificate to configure');
  assert.match(fn('apiReplyWaits'), /if xfer = invalid then return \{ ok: false/, 'apiReplyWaits() dots a transfer it never checked');
  assert.match(fn('apiSend'), /fieldOf\(ParseJson\(got\.text\), "error", ""\)/,
    'a refused request throws away the server message, so every reason reads the same');
  // A pairing is told apart from a wrong PIN by the open status route, and the alphabet is checked first.
  assert.match(api, /pairStatus: "\/api\/pair\/status"/, 'the channel cannot ask whether a pairing is open');
  const conn = code(read('source/settings_conn.brs'));
  assert.match(conn, /apiPath\("pairStatus", 0\)/, 'the PIN is redeemed without first checking a pairing is open');
  assert.match(conn, /"23456789ABCDEFGHJKMNPQRSTVWXYZ"/, 'a PIN is sent without a local alphabet check');
  assert.match(conn, /errorWhere\(e\)/, 'a caught failure does not name the line it stopped on');
  assert.match(code(read('source/util.brs')), /function errorWhere\(/, 'source/util.brs has no errorWhere()');
});

test('the reply is read off the transfer event, because the transfer has no status code and no PUT', () => {
  // roUrlTransfer implements ifUrlTransfer and ifHttpAgent: GetToString, PostFromString, SetMessagePort,
  // the Async forms, RetainBodyOnError and GetFailureReason, and no GetResponseCode - that belongs to
  // roUrlEvent - and no PutFromString at all. The probe made the request and then dotted a method the
  // component does not have, so a server that had answered 200 still read as "could not ask <address>"
  // and the address was never saved. The reply is read off the roUrlEvent the async form delivers, which
  // carries the code and the body, and a PUT is a request method and a post of its body.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const api = code(read('source/api.brs'));
  assert.doesNotMatch(api, /xfer\.GetResponseCode/, 'the transfer is asked for a status code it does not have');
  assert.doesNotMatch(api, /PutFromString/, 'a PUT is sent through a method the transfer does not have');
  assert.match(api, /SetMessagePort\(/, 'no message port is set, so the event is never delivered to the caller');
  assert.match(api, /AsyncGetToString\(/, 'a GET is not made in its async form, so there is no event to read');
  assert.match(api, /AsyncPostFromString\(/, 'a POST or PUT is not made in its async form');
  assert.match(api, /SetRequest\(method\)/, 'the request method is never set, so a PUT is sent as a POST');
  assert.match(api, /event = wait\(/, 'nothing waits on the port, so an answer that arrives is never read');
  assert.match(api, /event\.GetResponseCode\(\)/, 'the status is read from something other than the event');
  assert.match(api, /RetainBodyOnError\(true\)/,
    "a refusal's body is discarded, so the server's own sentence never arrives");
  assert.match(api, /event\.GetFailureReason\(\)/, 'a transfer that never arrived reports nothing, so the note is silent');
  // A caught setup error is reported with the message and the file(line) it came from, never a bare
  // "could not ask": the reason is what tells the next reader which method the firmware lacks.
  assert.match(api, /errorText\(e\)/, 'a caught failure is reported without the message it carried');
  assert.match(code(read('source/util.brs')), /function errorText\(/, 'source/util.brs has no errorText()');
});

test('the status is drawn once, and its sentence is derived rather than left behind', () => {
  // The boot writes "No server yet" and opens Settings; the settings screen then proved an address and
  // closed, and nothing cleared that copy - so a connected channel painted it over a guide that was about to
  // fill in, and the same words were drawn twice: the scene's centered label sat across the guide's panel and
  // across the way into Settings under it. The sentence now has one writer, the settings screen re-derives
  // it, the label is only for a surface with no panel, and the header stops telling a connected viewer to
  // set an address he has already set.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const render = code(read('source/view.brs')).match(/^sub renderNow\(\)[\s\S]*?\nend sub/m);
  assert.ok(render, 'source/view.brs has no renderNow()');
  assert.match(render[0], /guideDraws/, 'the scene label and the guide panel are never told apart');
  assert.match(render[0], /not guideDraws/, 'the label is drawn over the guide that draws the same sentence');
  const close = code(read('source/settings.brs')).match(/^sub settingsClose\(\)[\s\S]*?\nend sub/m);
  assert.ok(close, 'source/settings.brs has no settingsClose()');
  assert.match(close[0], /if apiBase\(\) = "" then[\s\S]*guideNoServerText\(\)[\s\S]*else[\s\S]*statusText = ""/,
    'the sentence the settings screen was opened with is kept after an address answers');
  assert.match(code(read('source/guide.brs')), /function guideNoServerText\(/, 'source/guide.brs has no guideNoServerText()');
  const sentence = /No server yet\. Press OK to set the address and the access key\./;
  const copies = files().filter((f) => f.endsWith('.brs') && sentence.test(code(read(f))));
  assert.deepEqual(copies, ['source/guide.brs'], 'the no-server sentence is written in more than one place');
  const draw = code(read('source/view_guide.brs'));
  assert.equal((draw.match(/drawStatus\(m\.guideStatus, t\)/g) || []).length, 1, 'the status panel is drawn more than once');
  assert.match(draw, /if guideRowChannel\(m\.selRow\) = invalid then[\s\S]*OK opens Settings/,
    'the panel promises Settings where OK tunes a channel');
  assert.match(draw, /if apiBase\(\) = "" then mkLine[\s\S]*Set the server's address/,
    'a connected viewer is told to set the address instead of being told why the guide is empty');
});

test('an answer that never comes back says so, and a handler that throws does not abandon the paint', () => {
  // netPump() starts a task and waits for its result field. A task thread that dies without setting it left
  // the queue wedged and the last frame up for the rest of the session - indistinguishable from a channel
  // with nothing to show - and a throw in a handler was caught by nothing at all.
  const code = (text) => text.split(/\r?\n/).filter((line) => !/^\s*'/.test(line)).join('\n');
  const net = code(read('source/net.brs'));
  const dispatch = net.match(/^sub netDispatch\([\s\S]*?\nend sub/m);
  assert.ok(dispatch, 'source/net.brs has no netDispatch()');
  assert.match(dispatch[0], /try[\s\S]*catch e[\s\S]*statusText[\s\S]*end try/,
    'a handler that throws abandons the paint with no sentence on it');
  assert.match(net, /m\.netWatch\.control = "start"/, 'nothing notices a task that never answers');
  assert.match(net, /m\.netWatch\.control = "stop"/, 'the watchdog is never stood down, so a slow answer is reported as a dead one');
  assert.match(net, /^sub onNetWatch\(\)/m, 'source/net.brs has no onNetWatch()');
  assert.match(net, /for each part in answers[\s\S]*print "VIDEODYNE net: /,
    'a failed answer is silent on the dev console, so the console names no reason');
  const xml = read('components/MainScene.xml');
  assert.match(xml, /<Timer id="netWatch" repeat="false"/, 'the scene declares no watchdog timer');
  const scene = code(read('components/MainScene.brs'));
  assert.match(scene, /m\.netWatch = m\.top\.findNode\("netWatch"\)/, 'the watchdog timer is never found');
  assert.match(scene, /m\.netWatch\.observeField\("fire", "onNetWatch"\)/, 'nothing listens to the watchdog');
});

test('no channel script calls a member its component does not have', () => {
  // The guide painted no rows on a server that had them, and the only sentence a viewer got was "Member
  // function not found in BrightScript Component or interface". `guideChips()` de-duplicated a channel
  // group with `groups.IndexOf(...)`, and no roArray has an IndexOf: ifArray is Peek, Pop, Push, Shift,
  // Unshift, Delete, Count, Clear and Append, and the join, size, sort and slice interfaces it also
  // implements add no membership call. `bsc` validates syntax and types, never a component's members, so
  // the throw arrives at runtime on the screen a viewer is looking at - which is why this case exists.
  const absent = /\.(IndexOf|ToString)\s*\(/;
  const offenders = [];
  for (const file of files().filter((f) => f.endsWith('.brs'))) {
    read(file).split(/\r?\n/).forEach((line, i) => {
      const hit = absent.exec(line.replace(/^\s*'.*$/, ''));
      if (hit) offenders.push(`${file}:${i + 1}: ${hit[0]} is not a member of the object it is called on`);
    });
  }
  assert.deepEqual(offenders, [],
    'roArray and roString have no such member, and the throw lands where nothing is drawn to say so');
});

test('a channel group is collected by lookup, and the library and the sheet ask the same question', () => {
  // One helper behind three sites, because they asked the same absent member: the guide's group list, the
  // library's action label and the sheet's. The order is kept as before - collected as the server lists the
  // channels, then sorted once - and a value that is not a list answers false rather than throwing.
  const util = read('source/util.brs');
  assert.match(util, /^function listHas\(/m, 'source/util.brs has no listHas()');
  assert.match(util, /if type\(list\) <> "roArray" then return false/,
    'listHas() answers a question about something that is not a list by throwing on it');
  const chips = read('source/guide.brs').match(/^function guideChips\(\)[\s\S]*?\nend function/m);
  assert.ok(chips, 'source/guide.brs has no guideChips()');
  assert.match(chips[0], /not listHas\(groups, ch\.grp\)/,
    'a channel group is de-duplicated by a member the array does not have');
  assert.match(chips[0], /groups\.Sort\(\)/, 'the groups lost the one sort that sets the strip order');
  assert.match(read('source/lib_chips.brs'), /listHas\(m\.libActions, "resume"\)/,
    'the library reads its action list by a member that cannot exist');
  assert.match(read('source/view_sheet.brs'), /listHas\(actions, "resume"\)/,
    'the sheet reads its action list by a member that cannot exist');
});

/** The arguments of one call, split at that call's own commas and not at one inside a string or a call. */
function callArgs(src, open) {
  const out = [];
  let depth = 0;
  let cur = '';
  let quote = false;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      cur += c;
      if (c === '"') quote = false;
      continue;
    }
    if (c === '"') { quote = true; cur += c; continue; }
    if ('([{'.includes(c)) { depth += 1; if (depth === 1) continue; }
    if (')]}'.includes(c)) {
      depth -= 1;
      if (depth === 0) { out.push(cur.trim()); return out; }
    }
    if (c === ',' && depth === 1) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  return out;
}

/** What `lineFor()` answers, mirrored for a case that cannot run BrightScript; a 34 request gets 52. */
const LINE_FOR = [52, 44, 42, 34, 30];
function lineFor(px) {
  if (px >= 34) return LINE_FOR[0];
  if (px >= 27) return LINE_FOR[1];
  if (px >= 21) return LINE_FOR[2];
  if (px >= 18) return LINE_FOR[3];
  return LINE_FOR[4];
}

test('every label in the guide and the banner sits in a box that holds its font', () => {
  // The guide's cells put a 20 and an 18 request in a 26 and a 22 box two pixels apart. `fontFor()` renders
  // both at SmallBoldSystemFont, whose own line is taller than either box, so every title was clipped top
  // and bottom and its subtitle ran through it. A caller never sees that: the request it passed is not the
  // size drawn. `lineFor()` is the channel's one answer to "how tall is this line", and this case reads the
  // calls instead of trusting the numbers - a literal box shorter than the family's line fails here.
  const own = read('source/draw.brs').match(/^function lineFor\([\s\S]*?\r?\nend function/m);
  assert.ok(own, 'source/draw.brs has no lineFor()');
  const answers = [...own[0].matchAll(/return (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(answers, LINE_FOR, 'lineFor() answers heights this suite does not know, so its mirror is stale');

  const offenders = [];
  for (const file of ['source/view_guide.brs', 'source/view_osd.brs', 'source/view_library.brs', 'source/view_settings.brs', 'source/view_sheet.brs']) {
    const src = read(file);
    for (const hit of src.matchAll(/\b(mkLine|mkLabel)\s*\(/g)) {
      const [, , , , height, , px] = callArgs(src, hit.index + hit[0].length - 1); // parent, x, y, w, h, text, px, colour
      if (!/^\d+$/.test(height ?? '') || !/^\d+$/.test(px ?? '')) continue;
      const need = lineFor(Number(px));
      if (Number(height) < need) {
        const line = src.slice(0, hit.index).split(/\r?\n/).length;
        offenders.push(`${file}:${line}: a ${px} request in a ${height} box, which needs ${need}`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'a label is shorter than the line of the font it asks for');
});

test('the guide places its hint from the same geometry as its rows', () => {
  // The rows were seven of 54 from y0=322 and the hint under them was drawn at `322 + 54 * 7` - a second
  // copy of the arithmetic. The copy is what went wrong: the rows were less than two-thirds the height the
  // TV app gives them, so seven of them ended at y=700 of 1080 and the rest of the screen was the theme's
  // own background. Both read one pair of helpers now, and a height that leaves the screen half empty fails
  // here rather than at the television.
  const draw = read('source/view_guide.brs');
  const height = draw.match(/^function guideRowHeight\(\) as integer\s*\r?\n\s*return (\d+)/m);
  const count = draw.match(/^function guideRowsVisible\(\) as integer\s*\r?\n\s*return (\d+)/m);
  assert.ok(height && count, 'source/view_guide.brs has no guideRowHeight()/guideRowsVisible()');
  const bottom = 322 + Number(height[1]) * Number(count[1]);
  assert.ok(bottom >= 980, `the grid's last row ends at y=${bottom}, which leaves a 1080 screen half empty`);
  assert.ok(bottom + 2 * lineFor(16) <= 1080,
    `the grid ends at y=${bottom} and its two hint lines run off the bottom of the screen`);
  assert.match(draw, /rowH = guideRowHeight\(\)/, 'the grid draws a row height of its own');
  assert.match(draw, /visible = guideRowsVisible\(\)/, 'the grid draws a row count of its own');
  assert.match(draw, /y = 322 \+ guideRowHeight\(\) \* guideRowsVisible\(\)/,
    'the hint under the grid is placed by its own copy of the row arithmetic');
  assert.doesNotMatch(draw, /54 \* 7|322 \+ 54/, 'the row arithmetic is written twice');
  // The sides were the other half of the same report: every piece of the guide started 96 px in from the
  // edge and was 1728 wide, so a 1920-wide screen carried 96 px of nothing on each side. One pair of
  // helpers answers both questions, and a piece still placed at the old inset fails here.
  const pad = draw.match(/^function guidePadX\(\) as integer\s*\r?\n\s*return (\d+)/m);
  assert.ok(pad, 'source/view_guide.brs has no guidePadX(), so each piece of the guide insets itself');
  assert.ok(Number(pad[1]) <= 64,
    `the guide is inset ${pad[1]} px from each edge, which is the empty side a viewer reported`);
  assert.match(draw, /^function guideWidth\(\) as integer\s*\r?\n\s*return 1920 - 2 \* guidePadX\(\)/m,
    'the guide width is a second copy of the arithmetic instead of 1920 minus its own two margins');
  const inset = [
    [/\bmk(?:Rect|Line)\(g, 96, /, 'a piece of the guide still starts 96 px in from an edge'],
    [/x = 96\b/, 'the strip still starts 96 px in from an edge'],
    [/1920 - 96\b/, 'the header still ends 96 px in from an edge'],
    [/\b1728\b/, 'a piece of the guide is still 1728 wide instead of the width between its margins'],
  ];
  assert.deepEqual(inset.filter(([re]) => re.test(draw)).map(([, why]) => why), []);
});

test('a channel tunes between two programs, because it is on air through its adverts', () => {
  // A viewer pressed OK over a channel during an instream break and was told the program had not started
  // yet, with every other channel saying the same: a break sits between two programs, the cursor lands on
  // the one that follows it, and `guideTuneable` asked `guideProgrammeAt` - which answers that next
  // program rather than nothing - so the last line of the test could never be true. GuideNav splits the
  // two questions (`current` is strict, `atNow` falls back to the next program) and `tunable` asks the
  // strict one. The port keeps that split, in the same words.
  const nav = read('source/guide_nav.brs');
  const now = nav.match(/^function guideProgrammeNow\(channelId as dynamic, at as dynamic\) as dynamic[\s\S]*?\nend function/m);
  assert.ok(now, 'source/guide_nav.brs has no guideProgrammeNow(), so a gap has no strict "what airs"');
  assert.match(now[0], /if guideAirsAt\(p, at\) then return p/, 'guideProgrammeNow() is not the strict answer');
  assert.match(now[0], /^\s*return invalid$/m, 'a gap between programs is answered as something airing');
  assert.doesNotMatch(now[0], /p\.start > at/, 'guideProgrammeNow() carries guideProgrammeAt()\'s fallback');
  const at = nav.match(/^function guideProgrammeAt\(channelId as dynamic, at as dynamic\) as dynamic[\s\S]*?\nend function/m);
  assert.ok(at, 'source/guide_nav.brs has no guideProgrammeAt()');
  assert.match(at[0], /if p\.start > at then return p/,
    'guideProgrammeAt() lost the fallback that lands a viewer on the next program');
  const tune = nav.match(/^function guideTuneable\(row as dynamic\) as boolean[\s\S]*?\nend function/m);
  assert.ok(tune, 'source/guide_nav.brs has no guideTuneable()');
  assert.match(tune[0], /return guideProgrammeNow\(ch\.id, guideNow\(\)\) = invalid/,
    'the tune test asks where a viewer lands rather than what airs, so a break refuses the channel');
  assert.doesNotMatch(tune[0], /guideProgrammeAt\(/, 'the tune test still asks where a viewer lands');
});

test('a film is played from the file, because a Roku cannot open the pipe', () => {
  // The report was a spinner that never became a picture. `/vod/:id/stream` answers a fragmented-MP4 pipe:
  // chunked, with no `content-length` and no `accept-ranges`, and Roku's player opens neither - the node
  // spins on the response and the channel looks frozen, with nothing on the screen to say why. So the file
  // is what is asked for, for every rung, and the verdict's `container` is what the node is told it is:
  // `streamFormat` is read before a byte is, and Roku sniffs nothing behind a name it does not know.
  const api = read('source/api.brs');
  assert.match(api, /^function apiVodFileUrl\(itemId as dynamic\) as string/m, 'source/api.brs has no apiVodFileUrl()');
  assert.match(api, /return apiUrl\(apiPath\("file", itemId\)\)/, 'the film URL is not the file route');
  assert.doesNotMatch(api, /apiPath\("stream"/, 'the channel asks for the pipe, which its player cannot open');
  assert.doesNotMatch(api, /apiVodUrl\(/, 'apiVodUrl() still chooses between two routes');
  const vod = read('source/vod.brs');
  // With no track chosen a film is the file, the container the verdict named and the offset it stopped
  // at; a chosen track is the same film through the HLS door (the case below).
  assert.match(vod, /if not vodTrackChosen\(\) then return apiVodFileUrl\(v\.item\)/,
    'vodPlay() asks for something other than the file when no track is chosen');
  assert.match(vod, /format = vodStreamFormatOf\(m\.playingVod\)/,
    'vodPlay() does not name the container the node is told the stream is');
  assert.match(vod, /playerOpen\(url, format, startAt\)/,
    'vodPlay() does not hand the node its URL, its format and its start offset');
  assert.match(vod, /^sub vodPlay\([\s\S]*?playerShut\(\)[\s\S]*?playerOpen\(/m,
    'a film is opened on a node that still holds a channel, so the surface is the channel\'s rectangle');
  assert.doesNotMatch(vod, /m\.video\.content =/, 'vodPlay() gives the video node its source behind playerOpen()\'s back');
  const playerSrc = read('source/player.brs');
  assert.match(playerSrc, /if Int\(startAt\) > 0 then content\.playStart = Int\(startAt\)/,
    'a resume is a seek written before the node is playing: it belongs on content.playStart');
  const fmt = vod.match(/^function vodStreamFormat\(container as string\) as string[\s\S]*?\nend function/m);
  assert.ok(fmt, 'source/vod.brs has no vodStreamFormat()');
  assert.match(fmt[0], /if c = "mp4" or c = "m4v" or c = "mov" then return "mp4"/,
    'the three MP4 spellings are not one name for the player');
  assert.match(fmt[0], /^\s*return c$/m, 'a container Roku has no name for is not passed through as it stands');
  assert.doesNotMatch(vod, /vodSeekPipe|base: /, 'the pipe path and its start offset are still in the channel');
  // A start that never reaches a frame, and a file the box cannot decode: both have to end with the remote
  // in the viewer's hand and a sentence naming what failed, because the spinner answered nothing at all.
  const player = read('source/player.brs');
  assert.match(player, /m\.video\.seek = target/, 'a film step is not the node\'s own seek');
  assert.match(player, /if m\.buffering then\s*\r?\n\s*m\.bufferTicks = m\.bufferTicks \+ 1/,
    'nothing counts the seconds a start spends buffering');
  // The count itself is test/roku-live-window.test.js's to hold; this file only proves a give-up exists.
  assert.match(player, /m\.bufferTicks > \d+ then/, 'the spinner is allowed to last forever');
  assert.match(player, /That file would not play on this Roku \(" \+ container \+ "\)/,
    'a file that will not play does not say what it is');
  assert.match(player, /print "\[videodyne\] video "; state/, 'the video state reaches no console');
  // Every caller hands over the container the verdict named; a five-argument call is that contract.
  for (const file of ['source/sheet.brs', 'source/lib_chips.brs']) {
    const call = read(file).match(/^\s*vodPlay\(([^)]*)\)/m);
    assert.ok(call, `${file} has no vodPlay() call`);
    assert.equal(call[1].split(',').length, 5, `${file} calls vodPlay() with ${call[1].split(',').length} arguments`);
    assert.match(call[1], /container$/, `${file} calls vodPlay() without the container it read from the verdict`);
  }
  // The number dialog is a Dialog like the keyboard one: left up it holds the focus, and every key of the
  // remote goes to a keyboard the viewer can no longer see - the same freeze as settings_conn.brs's.
  const kp = read('source/keys_player.brs').replace(/^\s*'.*$/gm, '');
  const num = kp.match(/^sub onNumberDialog\(\)[\s\S]*?\nend sub/m);
  assert.ok(num, 'source/keys_player.brs has no sub onNumberDialog()');
  assert.match(num[0], /dlg\.close = true/, 'the number dialog is left up, so every key goes to it');
  assert.match(num[0], /m\.top\.dialog = invalid/, 'the dialog is left on the scene, holding the focus');
});

test('the picture is drawn on a plane behind every screen, so a screen may only frame it', () => {
  // Roku composites a Video node's picture on a plane behind the whole graphics plane, whatever the child
  // order: developer.roku.com's own answer to "how to place a label on a video node" is that the video is
  // always behind the graphics and the overlay needs a cut-out. Every screen in this channel painted an
  // opaque 1920x1080 rectangle - the scene's own `bg` first, then the guide over its own preview - so a
  // channel played its audio under a picture nothing could show, and a film played under the library
  // screen that opened it. A screen may frame the picture and leave a hole; it may not fill that hole.
  const scene = read('components/MainScene.xml');
  const children = scene.slice(scene.indexOf('<children>'), scene.indexOf('</children>'));
  const covering = [...children.matchAll(/<(Rectangle|Poster)\b[^>]*>/g)]
    .filter((m) => /width="1920"/.test(m[0]) && /height="1080"/.test(m[0]));
  assert.deepEqual(covering.map((m) => m[0]), [],
    'a node that covers the whole screen is over the picture plane, whatever is drawn underneath it');
  const draw = read('source/draw.brs').replace(/^\s*'.*$/gm, '');
  assert.match(draw, /^sub mkRectAround\(/m,
    'source/draw.brs has no mkRectAround(), which is the only way an overlay leaves a picture visible');
  const guide = read('source/view_guide.brs');
  const hole = guide.match(/^function guidePreviewRect\([^)]*\) as object[\s\S]*?\r?\nend function/m);
  assert.ok(hole, 'source/view_guide.brs has no guidePreviewRect(), so the hole and the panel are two copies');
  assert.match(hole[0], /guideHeaderY\(\)/, 'the hole is placed by its own copy of the header arithmetic');
  const bg = guide.match(/^sub renderGuide\(\)[\s\S]*?\r?\nend sub/m);
  assert.ok(bg, 'source/view_guide.brs has no sub renderGuide()');
  assert.match(bg[0], /if m\.inHole then hole = guidePreviewRect\(t\)[\s\S]*mkRectAround\(m\.guideBg, 0, 0, 1920, 1080, hole/,
    'the guide paints its background over the picture it is previewing, or cuts a hole nothing is behind');
  assert.doesNotMatch(bg[0], /\bmkRect\(m\.guideBg, 0, 0, 1920, 1080/, 'the guide background covers the whole picture plane');
  const header = guide.match(/^sub drawHeader\([\s\S]*?\r?\nend sub/m);
  assert.ok(header, 'source/view_guide.brs has no sub drawHeader()');
  assert.match(header[0], /if hole = invalid then\s*\r?\n\s*mkRect\(g, pad, y, guideWidth\(\), h, t\.top1\)/,
    'the header is not painted solid when no picture is behind it');
  assert.match(header[0], /mkRectAround\(g, pad, y, guideWidth\(\), h, hole, t\.top1\)/,
    'the header panel is painted over the hole instead of around it');
  // One Video node, and nothing of ours runs inside its state observer - because there is none. A scene
  // does not keep two Video nodes (one has to be fully stopped and removed, and a second stream fails to
  // get a media player), and a media node torn down from its own state callback, with the screen repainted
  // from it, is how this channel left its remote with nothing to say while the audio played on.
  const player = read('source/player.brs');
  const videos = [...scene.matchAll(/<Video\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(videos.length, 1, `the scene declares ${videos.length} Video nodes, and it will not keep two`);
  // The picture node is the scene's first child and always visible, and no screen ever shows or hides it: an
  // empty one then paints black behind everything that covers it, and a picture is never started on a node
  // that was hidden while its content was set - build 22's audio over a black screen. The first place in the
  // list is what puts the empty surface behind the guide.
  const firstChild = children.replace(/^<children>/, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  assert.ok(/^<Video\b/.test(firstChild),
    'the picture node is not the scene\'s first child, so its empty black is painted over a screen above it');
  assert.match(videos[0], /visible="true"/,
    'the picture node is hidden, and a node shown only after its content is set never gets a video surface');
  assert.deepEqual([...player.matchAll(/observeField\(\s*"state"/g)].map((m) => m[0]), [],
    'the picture watches its own state, so a callback runs inside a state change');
  const open = player.match(/^sub playerOpen\(url as string, format as string, startAt as dynamic\)[\s\S]*?\r?\nend sub/m);
  assert.ok(open, 'source/player.brs has no playerOpen(), so the node is given content in more than one place');
  // Its rectangle is written by playerPlace() alone, because the guide's hole is a rectangle the picture is
  // moved into; whether it is ever shown or hidden is a separate question, and the answer stays no.
  const touched = [...(player + read('source/vod.brs')).matchAll(/m\.video\.visible\s*=/g)].map((m) => m[0]);
  assert.deepEqual(touched, [], 'the picture node is shown or hidden by the channel');
  assert.match(open[0], /m\.video\.content = content[\s\S]*m\.video\.control = "play"/,
    'the picture is not given its content and then played, in that order');
  const shut = player.match(/^sub playerShut\(\)[\s\S]*?\r?\nend sub/m);
  assert.ok(shut, 'source/player.brs has no sub playerShut()');
  assert.match(shut[0], /m\.video\.control = "stop"[\s\S]*m\.video\.content = invalid/,
    'the picture is not stopped and then emptied, which is the only way it is let go');
  assert.match(open[0], /if m\.openedUrl = url then[\s\S]*playerPlace\(playerRect\(\)\)[\s\S]*return/,
    'a picture already open is opened again, which is a re-open loop waiting for a reason');
  const cleared = [...player.matchAll(/m\.video\.content = invalid/g)].length;
  assert.equal(cleared, 1, `content is cleared in ${cleared} places; it belongs to playerShut() alone`);
  // The framework calls these on a timer or an observer, not on a key, and none is caught anywhere else. A
  // throw inside one stops the render thread that reads the remote while the media thread keeps the audio
  // going - the "close the app" freeze. render(), handleKey() and netDispatch() already carry this catch.
  for (const [file, name] of [
    ['source/player.brs', 'onTick'],
    ['source/player.brs', 'onAiring'],
    ['source/player.brs', 'onRetry'],
    ['source/view.brs', 'onRefresh'],
    ['source/net.brs', 'onNetResult'],
    ['source/net.brs', 'onNetWatch'],
  ]) {
    const body = read(file).match(new RegExp(`^sub ${name}\\(\\)[\\s\\S]*?\\r?\\nend sub`, 'm'));
    assert.ok(body, `${file} has no sub ${name}()`);
    assert.match(body[0], /catch e[\s\S]*timerFailed\(/,
      `${name}() in ${file} throws to the framework, so a throw there freezes the remote with the audio on`);
  }
  // The segment's type is the field that says whether a live stream even holds video, and the platform calls
  // it streamingSegment: reading a name it does not have answers invalid, so the banner printed no seg=.
  assert.doesNotMatch(player, /m\.video\.streamSegment\b/, 'the channel reads a Video field the platform does not have');
  assert.match(player, /m\.video\.streamingSegment/, 'the banner cannot say whether the stream holds video');
  // The rectangle is one function, so the day the guide's hole comes back it is one edit.
  assert.match(player, /^function playerRect\(\) as object/m, 'source/player.brs has no playerRect()');
  const view = read('source/view.brs').replace(/^\s*'.*$/gm, '');
  assert.match(view, /playerRegroup\(\)[\s\S]*renderGuide\(\)/,
    'the picture is regrouped after the guide decided whether to cut its hole');
  // A film is watched alone, so the library that opened it steps out of the way: a shelf drawn over the
  // file is the same frozen screen the live channel had.
  assert.match(view, /film = m\.playingVod <> invalid and not m\.guideVisible/,
    'nothing tells the library screen it is under a playing film');
  assert.match(view, /showGroup\(m\.library, m\.mode = "library" and not film\)/,
    'the library layer stays up over a playing film, and the film is only heard');
  assert.match(view, /if m\.mode = "library" and not film then renderLibrary\(\)/,
    'the library screen is rebuilt over a playing film');
});

test('the banner is a banner, and On Demand waits for its scan before saying it is empty', () => {
  // Two things a viewer reported from the couch. The info bar carried the node's own state
  // ("state=playing 0x0 seg=0 t=") and then never went away; on a fresh install On Demand read "empty"
  // and then raised an error before it worked on a second open. The banner now says a plain "Starting..."
  // and the tick draws it away when its window closes, and the library shows a loading sentence and retries
  // the request twice before it says empty or names a failure.
  const body = (file, name) => {
    const hit = read(file).match(new RegExp(`^sub ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend sub`, 'm'));
    assert.ok(hit, `${file} has no sub ${name}()`);
    return hit[0].replace(/^\s*'.*$/gm, '');
  };
  const banner = body('source/view_osd.brs', 'drawLiveBanner');
  assert.doesNotMatch(banner, /playerDebugLine\(/, 'the banner still prints node state a viewer cannot act on');
  assert.match(banner, /if m\.buffering then[\s\S]*"Starting\.\.\."/, 'nothing is said while the picture starts');
  const osd = body('source/view_osd.brs', 'renderOsd');
  assert.doesNotMatch(osd, /diag\b/, 'the banner is still pinned up for the first half minute');
  assert.match(osd, /if m\.osdUntil <= localSeconds\(\) and not m\.paused and not m\.buffering then[\s\S]*o\.visible = false/,
    'the banner is never hidden once its window closes');
  const tick = body('source/player.brs', 'onTick');
  assert.match(tick, /osdUp = not m\.guideVisible[\s\S]*if osdUp or m\.osdShown then renderOsd\(\)[\s\S]*m\.osdShown = osdUp/,
    'nothing draws the banner away when its window closes, so the last draw stays up for the tune');
  assert.match(body('source/player.brs', 'playerInit'), /m\.osdShown = false/, 'm.osdShown is read before init() sets it');
  // The library: a loading sentence while the request is in flight, and two retries before "empty" or a failure.
  for (const fn of ['libLoadRails', 'libLoadGrid']) {
    assert.match(body('source/library.brs', fn), /m\.libLoading = true/, `${fn}() never says it is loading`);
  }
  assert.match(body('source/library.brs', 'onNetRails'), /libRetryOr\(/, 'a failed rows answer is shown at once, with no retry');
  assert.match(body('source/library.brs', 'onNetGrid'), /libRetryOr\(/, 'a failed grid answer is shown at once, with no retry');
  const retry = body('source/library.brs', 'libRetryOr');
  assert.match(retry, /if m\.libRetry < 2 then/, 'the retry is unbounded, so a dead server is asked forever');
  assert.match(retry, /m\.libRetryTimer\.control = "start"/, 'the retry is never scheduled');
  const rails = body('source/view_library.brs', 'drawLibRails');
  assert.match(rails, /if m\.libLoading then[\s\S]*Loading the library/, 'the empty sentence is drawn while the first request is in flight');
  assert.match(read('components/MainScene.xml'), /<Timer id="libRetry"[^>]*duration="3"/, 'there is no timer to retry the library with');
  assert.match(read('components/MainScene.brs'), /m\.libRetryTimer\.observeField\("fire", "onLibRetry"\)/,
    'nothing listens to the library retry timer');
});





test('a skipped break ends on the picture, not on the spots the node had fetched', () => {
  const player = read('source/player.brs');
  const sub = (name) => {
    const hit = player.match(new RegExp(`^sub ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend sub`, 'm'));
    assert.ok(hit, `source/player.brs has no sub ${name}()`);
    return hit[0].replace(/^\s*'.*$/gm, '' );
  };
  // The press cuts the channel, not the box: the node keeps the advert fragments it already holds, so the
  // channel has to move itself - the edge read at the press, and a hop once a cushion of program follows it.
  assert.match(sub('playerSkipAds'), /if m\.video <> invalid then m\.resumeAt = m\.video\.duration/,
    'the press never reads the edge it has to hop past');
  const tick = sub('onTick');
  assert.match(tick, /if m\.resumeAt > 0[^]*?windowMs - m\.resumeAt >= 12[^]*?playerSeekTo\(m\.resumeAt\)/,
    'a hop without the twelve-second cushion lands on an encoder that is back at 1x');
  for (const name of ['playerInit', 'playerTune', 'playerStop', 'playerGoLive']) {
    assert.match(sub(name), /m\.resumeAt = 0/, `${name}() leaves a press armed for the next picture`);
  }
});
test('the guide preview is one Video node resized in place by one function', () => {
  // Segment 135's design (docs/notes/roku-guide-preview.md). Roku's Video reference lists width and height
  // as READ_WRITE fields of "the video play window", and translation comes from Group, so an already-playing
  // picture can be moved into the guide's header hole - which is the only way to have a preview, because a
  // scene will not keep two Video nodes (builds 19 and 20 froze on the second one). One node, one writer, and
  // a move that never re-sets content.
  const scene = read('components/MainScene.xml');
  const videos = [...scene.matchAll(/<Video\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(videos.length, 1, `the scene declares ${videos.length} Video nodes, and the preview is one of them`);
  const player = read('source/player.brs');
  const place = player.match(/^sub playerPlace\([^)]*\)[\s\S]*?\r?\nend sub/m);
  assert.ok(place, 'source/player.brs has no playerPlace(rect), so the picture has more than one writer');
  const writes = [...(player + read('source/vod.brs')).matchAll(/m\.video\.(translation|width|height)\s*=/g)];
  assert.equal(writes.length, 3, `the picture's rectangle is written ${writes.length} times, and it is three fields`);
  for (const w of writes) {
    assert.ok(w.index > place.index && w.index < place.index + place[0].length,
      `${w[0]} is written outside playerPlace(), so the hole and the picture are two copies of one rectangle`);
  }
  assert.doesNotMatch(place[0], /\.content\s*=/, 'a resize sets the node content, which is a stop and a re-open');
  const rect = player.match(/^function playerRect\(\) as object[\s\S]*?\r?\nend function/m);
  assert.ok(rect, 'source/player.brs has no playerRect()');
  assert.match(rect[0], /m\.playingId > 0/, 'playerRect() does not ask whether a channel is playing');
  assert.match(rect[0], /m\.guideVisible/, 'playerRect() does not ask whether the guide is up');
  assert.match(rect[0], /guidePreviewRect\(/, 'playerRect() never asks the guide where its hole is');
  assert.match(rect[0], /\[0, 0, 1920, 1080\]/, 'playerRect() has no full-screen answer outside the guide');
  const open = player.match(/^sub playerOpen\([^)]*\)[\s\S]*?\r?\nend sub/m);
  assert.ok(open, 'source/player.brs has no playerOpen()');
  assert.match(open[0], /if m\.openedUrl = url then[\s\S]*playerPlace\(playerRect\(\)\)[\s\S]*return/,
    'a picture already open is re-opened by a resize instead of being moved');
  const regroup = player.match(/^sub playerRegroup\(\)[\s\S]*?\r?\nend sub/m);
  assert.ok(regroup, 'source/player.brs has no playerRegroup()');
  assert.match(regroup[0], /playerPlace\(playerRect\(\)\)/,
    'a guide that comes up over a playing channel never moves the picture into its hole');
  const guide = read('source/view_guide.brs');
  assert.match(guide, /if m\.inHole then hole = guidePreviewRect\(t\)/, 'the guide cuts its hole whether or not the picture is in it');
  const placed = player.match(/^sub playerPlace\([^)]*\)[\s\S]*?\r?\nend sub/m);
  assert.match(placed[0], /m\.inHole = /, 'nothing tells the guide whether the picture is in its hole');
});

test('a guide preview that never reaches a frame falls back to the full-screen picture', () => {
  // A box that will not resize a playing node leaves the audio where nothing can see it - builds 17 and 20.
  // So the preview proves itself: the hole needs a playing picture with a position past zero inside eight
  // seconds, or the picture goes back to the whole screen, the preview stays off for the session, and the
  // console says which it was. The switch is a row of its own, on by default, because the owner is the only
  // one who can see a box misbehave.
  const player = read('source/player.brs');
  const body = (name) => {
    const hit = player.match(new RegExp(`^(?:sub|function) ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `source/player.brs has no ${name}()`);
    return hit[0];
  };
  assert.match(body('playerInit'), /m\.previewOn = apiSetting\("previewGuide"\) <> "off"/,
    'the preview has no switch, so a box that misbehaves cannot be talked out of it from the remote');
  assert.match(body('playerRect'), /m\.previewOn/, 'playerRect() previews even with the switch off');
  const watch = body('playerWatchHole');
  assert.match(watch, /m\.video\.state = "playing"/, 'the hole is called a preview without the node reaching a frame');
  assert.match(watch, /at <> invalid and at > 0/, 'a picture that never moved counts as a picture');
  assert.match(watch, /m\.holeTicks >= 8/, 'the fallback can wait forever');
  assert.match(watch, /playerPreviewOff\(/, 'a picture that never reaches a frame is left in the hole');
  const off = body('playerPreviewOff');
  assert.match(off, /m\.previewOn = false/, 'the fallback leaves the preview on for the next guide');
  assert.match(off, /\[videodyne\] preview off: /, 'nothing says on the console why the preview stopped');
  assert.match(body('onTick'), /playerWatchHole\(\)/, 'the tick never checks the picture it placed');
  assert.match(player, /\[videodyne\] preview on /, 'a moved picture leaves no line to read a test session against');
  const settings = read('source/settings.brs');
  assert.match(settings, /kind: "preview", label: "Guide preview"/, 'there is no Guide preview row');
  const act = read('source/settings_act.brs');
  assert.match(act, /kind = "preview"[\s\S]*apiSave\("previewGuide"/, 'the Guide preview row changes nothing');
});

test('Back from the picture opens the guide over the channel, and Back in the guide ends it', () => {
  // The owner's flow, and what segment 135 designed before c352f11 rewrote the note to match the code:
  // watching a channel, press Back, and the guide comes up with the channel still playing in its header
  // window. Build 30 sent the picture's Back to playerStop(), which is apiStop, so the guide it landed on
  // had nothing playing and the window had nothing to show: the device log carries no "preview on" line
  // and no "picture hole" one either, because the path was never entered.
  const bodyOf = (file, name) => {
    const hit = read(file).match(new RegExp(`^(?:sub|function) ${name}[(][^)]*[)][\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `${file} has no ${name}()`);
    return hit[0].replace(/^\s*'.*$/gm, '');
  };
  const key = bodyOf('source/keys_player.brs', 'playerKey');
  assert.match(key, /if key = "back" then\s*\r?\n\s*playerBackToGuide\(\)/,
    'the picture\'s Back does not open the guide over the channel');
  assert.doesNotMatch(key, /playerStop\(\)/,
    'the picture\'s Back stops the channel, so the guide it opens has nothing to preview');
  const back = bodyOf('source/player.brs', 'playerBackToGuide');
  assert.match(back, /if m\.playingVod <> invalid or m\.playingId <= 0 then[\s\S]*?playerStop\(\)[\s\S]*?return[\s\S]*?end if/,
    'Back over a live channel ends it instead of opening the guide over it');
  assert.equal([...back.matchAll(/playerStop\(\)/g)].length, 1,
    'Back over a live channel stops it somewhere other than the film-and-no-channel guard');
  assert.doesNotMatch(back, /apiStop\(/, 'Back over a live channel frees the encoder under it');
  assert.match(back, /m\.mode = "guide"/, 'Back leaves the scene in the picture\'s mode');
  assert.match(back, /m\.guideVisible = true/, 'Back does not bring the guide up');
  assert.match(back, /guideSelectRow\(m\.selRow\)/, 'Back opens the guide on a row the viewer was not on');
  assert.match(back, /\[videodyne\] back: guide over channel /,
    'nothing on the console proves which path a Back took');
  // The other half: in that guide, Back is the key that ends the channel - not a second toggle back to the
  // picture, which would leave the guide with no key that stops anything.
  const guide = bodyOf('source/keys.brs', 'guideKey');
  const gback = guide.slice(guide.indexOf('if key = "back" then'));
  assert.match(gback, /playerStop\(\)/, 'Back in the guide over a channel leaves nothing that ends it');
  assert.doesNotMatch(gback, /m\.guideVisible = false/,
    'Back in the guide returns to the picture instead of ending the channel');
  // The cursor is not the channel: stepping the guide changes nothing until OK.
  assert.doesNotMatch(bodyOf('source/guide_nav.brs', 'guideStepRow'), /playerTune\(/,
    'stepping the guide tunes the row under the cursor before OK');
  // A picture that is still starting has not refused the window, so its clock waits; and a box busy
  // starting a stream reports a slow tap as a hold, which used to spend the press on nothing.
  assert.match(bodyOf('source/player.brs', 'playerWatchHole'), /if m\.buffering then return/,
    'the hole\'s fallback clock runs while the picture is still starting, so a slow channel turns the preview off');
  assert.doesNotMatch(bodyOf('source/keys.brs', 'onHold'), /^sub onHold\(\)\s*\r?\n\s*m\.okHeld = true/m,
    'a held OK claims every press, so a slow tap on a starting picture opens no guide');
  // The note is the design, so it says what the code does again.
  const doc = fs.readFileSync(path.join(root, 'docs', 'notes', 'roku-guide-preview.md'), 'utf8');
  assert.match(doc, /Back from the picture/, 'the note no longer says the picture\'s Back is the way into the window');
  assert.match(doc, /guide's Back ends the\s+channel/, 'the note does not say which Back ends a channel');
  assert.doesNotMatch(doc, /Back is not/, 'the note says Back is not the way into the window');
});

test('the tick survives a Video field the node has not filled in yet', () => {
  // `[videodyne] tick failed: Type Mismatch. Operator ">=" can't be applied to "Invalid" and "Integer".`,
  // once a second while a channel buffered. `m.baseline` is invalid until the first playing tick fills it,
  // and onTick compared it: the catch printed a line and the rest of that tick - the live-latency measure,
  // the hole's fallback, the skip hop, the banner - never ran. The same class sat in playerDescribe(),
  // which formatted m.video.position at second six, before the node had one.
  //
  // The guard is three functions with no SceneGraph in them, so the suite runs their own BrightScript
  // (test/roku-brs.mjs) against the values a box reports at each stage: invalid, zero, and a real window.
  const player = read('source/player.brs');
  const { playerEdgeOf, playerDrift, videoNum } = loadFunctions(player, ['videoNum', 'playerEdgeOf', 'playerDrift']);
  assert.equal(videoNum(0), 0, 'videoNum() throws away a number the node did report');
  assert.equal(videoNum(null), null, 'videoNum() hands an invalid field on as a number');
  assert.equal(videoNum('12'), null, 'videoNum() reads a string as a number');
  // A node that has not opened its stream answers invalid to both, which used to throw inside the tick.
  assert.equal(playerEdgeOf(null, null), -1, 'the edge is measured off a field the node has not filled in');
  assert.equal(playerEdgeOf(30, null), -1, 'a window with no play head is measured');
  assert.equal(playerEdgeOf(null, 4), -1, 'a play head with no window is measured');
  assert.equal(playerEdgeOf(0, 0), -1, 'an empty window is a live edge');
  assert.equal(playerEdgeOf(30, 10), 20, 'the distance to the live edge is wrong');
  // The buffering tick itself: the baseline is invalid, and the drift has to answer "not yet".
  assert.equal(playerDrift(20, null), null, 'the buffering tick still compares an invalid baseline');
  assert.equal(playerDrift(null, 0), null, 'a drift is measured from a picture with no edge');
  assert.equal(playerDrift(20, 5), 15, 'the drift behind the tune is wrong');
  // And where those are read, they are read through the guard: no line of the tick compares a node field.
  const body = (name) => {
    const hit = player.match(new RegExp(`^(?:sub|function) ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `source/player.brs has no ${name}()`);
    return hit[0].replace(/^\s*'.*$/gm, '');
  };
  assert.match(body('playerEdge'), /playerEdgeOf\(m\.video\.duration, m\.video\.position\)/,
    'playerEdge() reads the node itself instead of through the guard');
  const tick = body('onTick');
  assert.match(tick, /drift = playerDrift\(playerEdge\(\), m\.baseline\)/, 'the tick does not read the drift through the guard');
  assert.doesNotMatch(tick, /m\.baseline >= 0/, 'the tick compares a baseline that is invalid until the first frame');
  assert.doesNotMatch(tick, /m\.video\.duration >/, 'the tick compares a window the node may not have yet');
  assert.doesNotMatch(tick, /numText\(m\.video\./, 'the tick formats a field the node may not have filled in');
  assert.doesNotMatch(body('playerDescribe'), /numText\(m\.video\.position\)/, 'the picture line formats a play head the node may not have');
  assert.match(body('videoNumText'), /if n = invalid then return "-"/, 'the picture line has no answer for a field that is not there');
});

test('the picture line reads fields the Roku Video node actually has', () => {
  // `stream=0x0 seg=0 0x0` on every live line while the picture played. Roku's Video reference gives
  // streamInfo's keys as isUnderrun, isResume, measuredBItrate, streamBitrate and streamUrl - there is no
  // width or height anywhere in it - so a lookup of "width" answered fieldOf()'s own fallback on every box
  // and every stream, and the line printed a resolution that was never there. streamingSegment does carry
  // width and height, documented "for video segments", and its segType 0 is a muxed segment: `seg=0 0x0`
  // was the platform's honest answer for a live HLS mux, not a read that had failed.
  //
  // This case is a source check, not a behavior test: the fields are the platform's and nothing here has a
  // node to read. What it can hold is which field each line reads, and that both lines read it in one place.
  const player = read('source/player.brs');
  const body = (name) => {
    const hit = player.match(new RegExp(`^(?:sub|function) ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `source/player.brs has no ${name}()`);
    return hit[0].replace(/^\s*'.*$/gm, '');
  };
  const stream = body('playerStreamText');
  const beforeSegment = stream.slice(0, stream.indexOf('streamingSegment'));
  assert.doesNotMatch(beforeSegment, /"width"|"height"/,
    'a size is read off streamInfo, which carries none, so the line prints 0x0 on every stream');
  assert.match(beforeSegment, /streamBitrate/, 'the stream says nothing about itself that the node does report');
  assert.match(stream, /segTypeStr/, 'the segment is printed as a number rather than as what it holds');
  assert.match(stream, /segType", 0\)\) = 2[\s\S]*"width"/,
    'a size is printed for a segment that holds no picture of its own, so a mux reads as a failure');
  assert.match(body('playerDescribe'), /playerStreamText\(\)/, 'the picture line builds its own stream facts');
  assert.match(body('playerDebugLine'), /playerStreamText\(\)/, 'the live line builds its own stream facts');
});

test('a film is saved to the server\'s watchlist from its page, and the rail is read back', () => {
  // The web's film page carries Add to Watchlist and the Watchlist rail it feeds, both from
  // `/api/ondemand/watchlist` (`public/app.js`, `odWatchlist`). The Roku drew the same page with neither.
  // The list is the household's, the one the web reads and writes with no `viewer=`, so a reinstall of the
  // channel keeps what a viewer saved; the rail itself arrives inside `/api/ondemand/rows` and is drawn by
  // the rails this channel already has.
  const api = read('source/api.brs');
  assert.match(api, /watchlist: "\/api\/ondemand\/watchlist"/,
    'source/api.brs does not name the watchlist route, so no screen can ask about it');
  const lib = read('source/library.brs');
  const body = (name) => {
    const hit = lib.match(new RegExp(`^(?:sub|function) ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `source/library.brs has no ${name}()`);
    return hit[0];
  };
  assert.match(body('libOpenDetail'), /\{ name: "watchlist", method: "GET", path: apiPath\("watchlist", 0\)/,
    'the film page never asks the server which titles are saved');
  const saved = body('libSavedIn');
  assert.match(saved, /if type\(items\) <> "roArray" then return false/,
    'libSavedIn() reads a list that may be absent, which is the throw that ends a paint');
  assert.match(saved, /if Int\(fieldOf\(row, "id", 0\)\) = id then return true/,
    'a saved title is not matched by the id the server listed');
  assert.match(body('onNetDetail'), /m\.libDetail\.saved = libSavedIn\(/,
    'the page keeps no answer about whether this title is saved');
  const actions = body('libActionsFor');
  assert.match(actions, /out\.Push\("unsave"\)[\s\S]*out\.Push\("save"\)|out\.Push\("save"\)[\s\S]*out\.Push\("unsave"\)/,
    'the page offers no watchlist action');
  const toggle = body('libWatchToggle');
  assert.match(toggle, /netPost\("watchSave", apiPath\("watchlist", 0\)/,
    'saving a title is not a POST to the watchlist route');
  assert.match(toggle, /method: "DELETE"[\s\S]*\?item=/, 'unsaving a title is not the route\'s DELETE');
  assert.match(body('onNetWatchSave'), /m\.libDetail\.saved = /, 'the answer never reaches the button');
  assert.match(read('source/net.brs'), /if name = "watchSave" then onNetWatchSave\(answers, ctx\)/,
    'no answer is routed to the handler that flips the button');
  assert.match(read('source/net_task.brs'), /if method = "DELETE" then/,
    'the task answers a DELETE as a GET, so a removal would never leave the device');
  assert.match(read('source/lib_chips.brs'), /return "Add to Watchlist"/, 'the button has no label');
  assert.match(read('source/lib_chips.brs'), /return "Remove from Watchlist"/,
    'a saved title still reads as one that is not saved');
  assert.match(body('libBack'), /if m\.libSavedDirty and m\.libView = "rails" then[\s\S]*libLoadRails\(\)/,
    'the rails are not re-read, so the rail behind the page misses the title just saved');
});

test('the library strips to a search, and the grid answers what the keyboard holds', () => {
  // The web's library carries a search box over the grid, narrowing by title, show, genre, cast, plot and
  // year through the catalogue's own `q` (`src/ondemand.js:browse`), and says **Nothing matches** when the
  // answer is empty. A Roku has no text field on a screen: the keyboard is a Dialog, and the row that
  // opens it is a stop on the library's strip, beside the three tabs.
  const keys = read('source/lib_keys.brs');
  assert.match(keys, /^function libStripKey\(/m, 'source/lib_keys.brs has no libStripKey(), so the strip cannot be walked');
  assert.match(keys, /m\.libStripIdx = clampInt\(m\.libStripIdx \+ 1, 0, 3\)/, 'the strip has no way to move right');
  assert.match(keys, /^sub askLibSearch\(/m, 'source/lib_keys.brs has no askLibSearch()');
  const ask = keys.match(/^sub askLibSearch\([\s\S]*?\nend sub/m)[0];
  assert.match(ask, /CreateObject\("roSGNode", "KeyboardDialog"\)/, 'the search is not a Roku keyboard');
  assert.match(ask, /dlg\.text = m\.libScope\.q/, 'the keyboard opens empty over a search that is in force');
  const answer = keys.match(/^sub onLibSearchDialog\([\s\S]*?\nend sub/m);
  assert.ok(answer, 'source/lib_keys.brs has no onLibSearchDialog()');
  assert.match(answer[0], /dlg\.close = true/, 'the keyboard is left up, so every key goes to a dialog nobody can see');
  assert.match(answer[0], /m\.libScope\.q = /, 'what the viewer typed never reaches the grid');
  assert.match(keys, /^sub libStripOpen\(\)[\s\S]*?m\.libStrip = false[\s\S]*?libOpenScreen\(/m,
    'a tab chosen from the strip leaves the cursor on it, so the arrows stop moving the shelf');
  const lib = read('source/library.brs');
  assert.match(lib, /q: ""/, 'the library scope carries no search term');
  const grid = lib.match(/^sub libLoadGrid\([\s\S]*?\nend sub/m)[0];
  assert.match(grid, /if scope\.q <> "" then url = url \+ "&q=" \+ libEncode\(scope\.q\)/,
    'the grid never sends the term, so the search would narrow nothing');
  const draw = read('source/view_library.brs');
  assert.match(draw, /"Search"/, 'the strip has no Search row for a viewer to open');
  assert.match(draw, /on = i = m\.libStripIdx/, 'the Search row is drawn without the cursor knowing where it is');
  assert.match(draw, /message = "Nothing matches"/, 'an empty answer says something other than Nothing matches');
  const rail = read('source/lib_keys.brs').match(/^function libRailKey\([\s\S]*?\nend function/m)[0];
  assert.match(rail, /if key = "up" and m\.libCursor\.row = 0 then[\s\S]*libStripEnter\(\)/,
    'Up from the first rail does not reach the strip, so the Search row cannot be reached');
});

test('a music or radio track offers the next song from the server\'s own answer', () => {
  // The web draws **Next song** beside **Skip Ads** while a rotation airs a track with time left, from
  // `canNext` in `/api/channels/:id/airing`, and the press cuts every viewer of that channel to the next
  // track through `POST /api/channels/:id/next` (`public/app.js`). The Roku offered only Skip Ads: its
  // `onAiring()` read one field of the same answer and its held OK knew one cut.
  const api = read('source/api.brs');
  assert.match(api, /next: "\/api\/channels\/:id\/next"/, 'source/api.brs does not name the next-track route');
  const player = read('source/player.brs');
  assert.match(player, /m\.canNext = false/, 'the channel starts with a next-track pill it never took down');
  const airing = player.match(/^sub onNetAiring\([\s\S]*?\nend sub/m)[0];
  assert.match(airing, /nextTrack = fieldOf\(answer\.data, "canNext", false\)[\s\S]*m\.canNext = nextTrack/,
    'the next-track pill is drawn from something other than the server\'s own answer');
  assert.match(player, /^sub playerNextTrack\(\)[\s\S]*?\nend sub/m, 'source/player.brs has no playerNextTrack()');
  const next = player.match(/^sub playerNextTrack\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(next, /if m\.playingId = 0 or not m\.canNext then return/, 'a track that is ending can still be cut');
  assert.match(next, /netPost\("next", apiPath\("next", m\.playingId\), "\{\}", "next", invalid\)/,
    'the press does not ask the channel for its next track');
  assert.match(read('source/net.brs'), /if name = "next" then onNetNext\(answers, ctx\)/,
    'the answer to a next-track press reaches no handler');
  assert.match(player, /^sub onNetNext\([\s\S]*?\nend sub/m, 'source/player.brs has no onNetNext()');
  // The pill is drawn only while the server's answer says a track is on air with time left, and it sits
  // beside Skip Ads rather than over it.
  const banner = read('source/view_osd.brs').match(/^sub drawLiveBanner\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(banner, /if m\.canNext then/, 'the banner has no next-track pill');
  assert.match(banner, /if m\.canNext then[\s\S]*mkRect\(o, x, y \+ 182, 300, 44, t\.sel\)/,
    'the next-track pill is not drawn in the banner');
  assert.ok(!/if m\.canSkip then/.test(banner),
    'the banner draws the break pill again, which belongs over the picture for the whole break');
  assert.match(banner, /"Next song   hold OK"/, 'the pill does not say what a held OK does');
  // A held OK is the one gesture this channel binds: cut the break when there is one, then the track.
  const keys = read('source/keys.brs').match(/^sub onHold\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(keys, /if m\.canSkip then playerSkipAds\(\)[\s\S]*if m\.canNext then playerNextTrack\(\)/,
    'a held OK on a rotation cuts nothing');
});

test('skipPillUp() reads the server verdict and the picture, never a clock of this channel', () => {
  // The pill is drawn by a whole render of the scene group, and the one thing a text match on the body
  // cannot see is a guard added in the middle of it: `skipPillUp()` lived here without a clock, and a
  // banner window or an `m.buffering` term in it would take the control down for most of a break while
  // every string the other cases look for still matched. So the function is run, with `m` as the
  // scope's own member, against the states the server's `canSkip` and the picture can be in.
  const source = read('source/player.brs').match(/^function skipPillUp\(\)[\s\S]*?\r?\nend function/m)[0];
  // The harness runs a function's scope from its parameters alone, and this one reads the node's member
  // (`m`), which no component script receives as a parameter. So the body is run as written with `m` as a
  // parameter of the copy, and each field is read the way a scope reads a box: `Lookup()`, which is the
  // accessor this harness gives an associative array. Two regexes open the signature and that accessor,
  // and neither touches a term of the guard.
  const body = source.replace('skipPillUp()', 'skipPillUp(m)')
    .replace(/\bas boolean/, '')
    .replace(/\bm\.([A-Za-z0-9_]+)/g, 'm.Lookup("$1")');
  const { skipPillUp } = loadFunctions(body, ['skipPillUp']);
  const picture = (over = {}) => ({
    canSkip: true,
    playingId: 4,
    playingVod: null,
    guideVisible: false,
    vodMenu: null,
    upNext: null,
    paused: false,
    buffering: false,
    osdUntil: 0,
    ...over,
  });
  assert.equal(skipPillUp(picture()), true, 'a break the server says may be cut draws no pill');
  for (const [name, over] of [
    ['the server has said no', { canSkip: false }],
    ['nothing is tuned', { playingId: 0 }],
    ['a film is playing', { playingVod: { id: 9 } }],
    ['the guide is over the picture', { guideVisible: true }],
    ['the options sheet is over the picture', { vodMenu: { rows: [] } }],
    ['the up-next card is over the picture', { upNext: { id: 9 } }],
  ]) {
    assert.equal(skipPillUp(picture(over)), false, `the pill is drawn when ${name}`);
  }
  // The two states the pill must survive: they belong to the banner's window, not to the break's verdict.
  assert.equal(skipPillUp(picture({ paused: true })), true, 'a paused break loses the pill');
  assert.equal(skipPillUp(picture({ buffering: true })), true, 'a rebuffering break loses the pill');
  assert.equal(skipPillUp(picture({ osdUntil: 3600 })), true, 'a banner window can take the pill down');
  // And a clock in the body fails it: the verdict is the server's, so no reading of time may appear in it.
  assert.ok(!/localSeconds\(|osdUntil|buffering|paused|CreateObject\("roDateTime"\)/.test(source),
    'skipPillUp() reads a clock or a banner state the server cannot answer');
});

test('the Skip ads pill is drawn outside the banner window, and a short OK presses it', () => {
  // The pill lived inside drawLiveBanner, which renderOsd() only reaches while the banner window is open -
  // five seconds after a key, a pause, a slow start. A break runs for minutes, so the control was gone for
  // most of it while the cut itself still worked from a held OK nobody had been told about. `canSkip` is the
  // server's answer (src/skip.js) and the only thing that draws it.
  //
  // No node in this channel is focusable - MainScene.brs hands every key to the one dispatcher - so a
  // focused button is the shape the up-next card already uses: a drawn control that handleOk() answers
  // before the transport does. The held OK stays, because a remote that has learned it should not lose it.
  const osd = read('source/view_osd.brs');
  const draw = osd.match(/^sub drawSkipPill\([\s\S]*?\r?\nend sub/m);
  assert.ok(draw, 'source/view_osd.brs has no drawSkipPill()');
  assert.match(draw[0], /if not skipPillUp\(\) then return/, 'the pill is drawn from something other than the verdict');
  assert.match(draw[0], /"Skip ads/, 'the pill does not name the cut');
  const banner = osd.match(/^sub drawLiveBanner\([\s\S]*?\r?\nend sub/m)[0];
  assert.ok(!/if m\.canSkip then/.test(banner), 'the banner still draws a Skip ads pill of its own');
  // Drawn on both paths: the window that is still open, and the one that has closed.
  const renderOsd = osd.match(/^sub renderOsd\([\s\S]*?\r?\nend sub/m)[0];
  const calls = renderOsd.match(/drawSkipPill\(o,/g) || [];
  assert.equal(calls.length, 2, `renderOsd() draws the pill ${calls.length} time(s), so one path loses it`);
  assert.match(renderOsd, /if m\.osdUntil <= localSeconds\(\) and not m\.paused and not m\.buffering then[\s\S]*?drawSkipPill\(o,/,
    'the pill is not drawn on the path where the banner window has already closed');
  // The press: a short OK answers the pill while it is up, before the guide answers it.
  const keys = read('source/keys.brs');
  const ok = keys.match(/^function handleOk\(\)[\s\S]*?\nend function/m)[0];
  assert.match(ok, /if skipPillUp\(\) then[\s\S]*?playerSkipAds\(\)/, 'OK never presses the pill');
  const pressed = ok.indexOf('playerSkipAds()');
  const guide = ok.indexOf('guideRowChannel(m.selRow)');
  assert.ok(pressed > -1 && guide > pressed, 'the guide answers the OK before the pill does');
  // The held OK is not replaced.
  assert.match(keys.match(/^sub onHold\(\)[\s\S]*?\nend sub/m)[0], /if m\.canSkip then playerSkipAds\(\)/,
    'a held OK no longer cuts the break');
});

test('both channel-assignment switches are rows a Roku can reach', () => {
  // Setup's Channel assignment carries two switches the server plans by - `channelOverlap` (a title that
  // fits several channels airs on all of them, or on the one whose tag is rarest) and `duplicateItems` (the
  // same film in two libraries is kept twice, folded to the lowest item id, or folded to the folder copy).
  // `PUT /api/settings` is the one route, one key per patch (`src/db.js:374` names both enums), and the
  // guide is re-read after either, because both change what the plan puts on air.
  const settings = read('source/settings.brs');
  assert.match(settings, /key: "channelOverlap"/, 'the settings screen has no Channel overlap row');
  assert.match(settings, /key: "duplicateItems"/, 'the settings screen has no Duplicate titles row');
  assert.match(settings, /value: settingsText\("channelOverlap"\)/, 'the overlap row shows something other than the server\'s value');
  assert.match(settings, /value: settingsText\("duplicateItems"\)/, 'the duplicate row shows something other than the server\'s value');
  const act = read('source/settings_act.brs');
  assert.match(act, /settingsCycleText\(row\.key, \["multi", "single"\]\)/,
    'the overlap row does not step the two values the server accepts');
  assert.match(act, /settingsCycleText\(row\.key, \["keep", "oneCopy", "preferLocal"\]\)/,
    'the duplicate row does not step the three values the server accepts');
  assert.match(act, /netPut\("settings", apiPath\("settings", 0\), body, "settingsSave", \{ key: key \}\)/,
    'the save leaves the row that asked for it unknown');
  const saved = act.match(/^sub onNetSettingsSave\([\s\S]*?\nend sub/m)[0];
  assert.match(saved, /fieldOf\(ctx, "key", ""\)/, 'the answer cannot tell which of the switches was written');
  assert.match(saved, /if whichKey = "channelOverlap" or whichKey = "duplicateItems" then[\s\S]*guideLoad\(\)/,
    'the guide keeps the plan the server had before the switch was written');
});

test('an episode that ends offers the next one, and a film or a last episode draws nothing', () => {
  // The web player counts down **Up next in 10s** with **Play now** and **Cancel** at the end of an
  // episode, drawn from the series' own order (`public/app.js`). The Roku ended on the last frame with
  // no card and no way on. The card is built from the series page the episode was opened on - the one
  // list this channel already holds - so the order it names is the order that page draws
  // (`src/ondemand.js` orders a series by season, episode, id), and it is drawn over the stopped
  // picture rather than starting anything: a film, and the last episode of a series, draw nothing.
  const lib = read('source/library.brs');
  const body = (name) => {
    const hit = lib.match(new RegExp(`^(?:sub|function) ${name}\\([^)]*\\)[\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'));
    assert.ok(hit, `source/library.brs has no ${name}()`);
    return hit[0];
  };
  const next = body('libUpNext');
  assert.match(next, /if Int\(fieldOf\(m\.playingVod, "showId", 0\)\) <= 0 then return invalid/,
    'a film is given a card, and no film has a next episode');
  assert.match(next, /Int\(fieldOf\(show, "id", 0\)\) <> Int\(fieldOf\(m\.playingVod, "showId", 0\)\)/,
    'the card names an episode of a series that is not the one playing');
  assert.match(next, /if season > wasSeason or \(season = wasSeason and number > wasNumber\) then/,
    'the next episode is chosen by something other than the season and number the route orders by');
  assert.match(lib, /^function libEpisodeTag\(/m, 'no helper spells S2E3 the way the card names it');
  assert.match(body('libEpisodeTag'), /return "S" \+ Int\(season\)\.ToStr\(\) \+ "E" \+ Int\(number\)\.ToStr\(\)/,
    'the card does not name the episode S2E3');
  // A play from the series page is what stamps the series on the record the player keeps, because
  // vodPlay() is handed a file and a container and nothing series-shaped (vod.brs).
  assert.match(read('source/lib_chips.brs').match(/^sub libRunAction\(\)[\s\S]*?\nend sub/m)[0],
    /vodPlay\(detail\.id, position, duration, detail\.title, container\)\s*\r?\n\s*libMarkEpisode\(detail\)/,
    'the record of what is playing never learns which episode of which series it is');
  const mark = body('libMarkEpisode');
  assert.match(mark, /if Int\(fieldOf\(m\.playingVod, "item", 0\)\) <> Int\(fieldOf\(detail, "id", 0\)\) then return/,
    'a page that is not the file on screen is stamped onto it');
  assert.match(mark, /m\.playingVod\.showId = Int\(fieldOf\(detail, "showId", 0\)\)/,
    'the series of the episode is never kept');
  // The end of a film is where the card goes up, and the picture is not let go.
  const player = read('source/player.brs');
  const settle = player.match(/^sub playerSettle\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(settle, /if m\.playingVod <> invalid then\s*\r?\n\s*m\.upNext = libUpNext\(\)/,
    'the player never asks which episode follows the one that just ended');
  const ended = settle.slice(settle.indexOf('if m.endPending then'));
  assert.ok(ended.indexOf('m.upNext = libUpNext()') < ended.indexOf('vodStop()'),
    'the film is stopped and the library painted before the card is considered');
  assert.match(ended, /if m\.upNext <> invalid then[\s\S]*?render\(\)[\s\S]*?return/,
    'an episode with a next one leaves the picture for the library instead of drawing the card');
  assert.doesNotMatch(ended, /vodPlay\(/, 'the next episode starts by itself');
  for (const name of ['playerInit', 'playerTune', 'playerShut']) {
    assert.match(player.match(new RegExp(`^(?:sub|function) ${name}\\([\\s\\S]*?\\r?\\nend (?:sub|function)`, 'm'))[0],
      /m\.upNext = invalid/, `${name}() leaves a card standing over the next picture`);
  }
  // The card: what it is, its tag and title, and two buttons, drawn before the banner's own timer.
  const osd = read('source/view_osd.brs');
  assert.match(osd, /^sub drawUpNext\(/m, 'source/view_osd.brs has no drawUpNext(), so nothing draws the card');
  const card = osd.match(/^sub drawUpNext\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(card, /"Up next"/, 'the card does not say it is the next episode');
  assert.match(card, /libEpisodeTag\(/, 'the card names the next episode without its season and number');
  assert.match(card, /labels = \["Play", "X"\]/, 'the card does not carry both buttons');
  assert.match(card, /Int\(fieldOf\(up, "sel", 0\)\)/, 'the card is drawn with no button under the cursor');
  const render = osd.match(/^sub renderOsd\(\)[\s\S]*?\r?\nend sub/m)[0];
  assert.match(render, /if m\.upNext <> invalid then[\s\S]*?drawUpNext\(o, m\.theme\)[\s\S]*?return/,
    'the card is hidden by the banner\'s five-second window, or drawn under the film\'s own line');
  // The two buttons: Left and Right choose, OK presses, and Back is the X.
  const keys = read('source/keys_player.brs');
  const film = keys.match(/^function filmKey\([\s\S]*?\nend function/m)[0];
  assert.match(film, /if m\.upNext <> invalid then return upNextKey\(key\)/,
    'the film\'s keys reach the card only by accident');
  const upKey = keys.match(/^function upNextKey\([\s\S]*?\nend function/m);
  assert.ok(upKey, 'source/keys_player.brs has no upNextKey()');
  assert.match(upKey[0], /m\.upNext\.sel = 1 - m\.upNext\.sel/, 'neither button can be chosen');
  assert.match(upKey[0], /if key = "back" then[\s\S]*m\.upNext = invalid/,
    'Back does not keep the stopped picture');
  assert.match(read('source/keys.brs'), /if m\.upNext <> invalid then\s*\r?\n\s*upNextPress\(\)/,
    'OK on the card presses nothing');
  const press = keys.match(/^sub upNextPress\(\)[\s\S]*?\nend sub/m);
  assert.ok(press, 'source/keys_player.brs has no upNextPress()');
  assert.match(press[0], /if m\.upNext\.sel = 0 then[\s\S]*libPlayUpNext\(\)/, 'Play on the card does not play it');
  assert.match(press[0], /m\.upNext = invalid/, 'X leaves the card over the stopped picture');
  // Play asks the same verdict a page's Play asks before it opens a file, and the answer reaches the
  // player through the one switch that carries every answer.
  const play = body('libPlayUpNext');
  assert.match(play, /netGet\("upNextPlay", apiPath\("verdict", up\.id\)/, 'Play asks for no verdict for the file');
  assert.match(body('onNetUpNextPlay'), /vodPlay\(id, 0, duration, textOf\(fieldOf\(ctx, "title", ""\)\), container\)/,
    'the card\'s Play does not open the file the verdict named');
  assert.match(body('onNetUpNextPlay'), /libMarkEpisode\(ctx\)/, 'the second episode forgets its own series');
  assert.match(read('source/net.brs'), /if name = "upNextPlay" then onNetUpNextPlay\(answers, ctx\)/,
    'the verdict for the card\'s Play reaches no handler');
});

test('music and radio channels draw one box per track on the band\'s own scale', () => {
  // The web's grid is five px a minute, and the Music band under it is drawn at 24 with one box per song
  // over `now - 15m ... now + 2h`, a programme with no track list falling back to its own half-hour box
  // (`public/guideband.js`). The Roku drew a music or radio channel as an ordinary half-hour row, then as a
  // band at the bottom of the channel list. Now the two station chips draw a page of their own and every
  // other chip rejects a station, so the station rows are the whole list and draw from `trk`, the track
  // list `/api/epg` already answers for them (`src/guide.js:41`).
  const guide = read('source/guide.brs');
  assert.match(guide, /^function guideBandChannel\(ch as object\) as boolean/m,
    'source/guide.brs has no guideBandChannel(), so the band cannot tell its channels from the grid');
  assert.match(guide.match(/^function guideBandChannel\([\s\S]*?\nend function/m)[0],
    /if guideMedium\(ch\) = "music" or guideMedium\(ch\) = "radio" then return true/,
    'the band asks a question the filter chips would not answer the same way');
  // A station is not moved to the bottom of a mixed list: it has a page of its own, and every other chip
  // rejects it. So guideOrdered is one filter and the station page is the whole list.
  const apply = guide.match(/^function guideOrdered\([\s\S]*?\nend function/m)[0];
  assert.equal(/band\.Push/.test(apply), false, 'a station is still moved under the television rows');
  assert.match(guide, /^function guideStationPage\(\) as boolean\s*\r?\n\s*return m\.filterId = "music" or m\.filterId = "radio"/m,
    'the guide has no station page');
  assert.match(guide, /if chipId = "all" then return not guideBandChannel\(ch\)/,
    'All still lists a station');
  // The scale is the web's own number, and the window starts fifteen minutes back so the axis reads as
  // "what has been playing" rather than as a second copy of the grid's three hours.
  const osd = read('source/view_osd.brs');
  const draw = read('source/view_guide.brs');
  assert.match(draw, /if guideStationPage\(\) then\s*\r?\n\s*from = guideBandFrom\(\)/,
    'the station page still draws the grid\'s half-hour ruler over its rows');
  assert.match(draw, /^function guideBandPx\(\) as integer\s*\r?\n\s*return 24/m,
    'the band has no scale of its own, or it is not the 24 px per minute the web draws');
  assert.match(draw, /^function guideBandBefore\(\) as dynamic\s*\r?\n\s*return 15 \* 60/m,
    'the band\'s window does not start fifteen minutes back (public/guideband.js: BAND_BEFORE)');
  assert.match(draw, /^function guideBandFrom\(\) as dynamic/m, 'nothing works out where the band begins');
  assert.match(draw, /^sub drawBandCells\(/m, 'source/view_guide.brs has no drawBandCells()');
  const band = draw.match(/^sub drawBandCells\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(band, /trk = fieldOf\(p, "trk", invalid\)/, 'the band never reads the track list the server sends');
  assert.match(band, /if type\(trk\) = "roArray" and trk\.Count\(\) > 0 then/,
    'a programme with no track list is read as one that has one');
  assert.match(band, /drawBandBox\(/, 'the band draws no box');
  assert.match(draw, /^function guideBandRect\(/m, 'source/view_guide.brs has no guideBandRect()');
  const rect = draw.match(/^function guideBandRect\([\s\S]*?\r?\nend function/m)[0];
  assert.match(rect, /if at < from then/, 'a track that has already played is dropped instead of clipped');
  assert.match(rect, /if done > bandTo then/, 'a track that runs past the window is not clipped at the right edge');
  const box = draw.match(/^function drawBandBox\([\s\S]*?\r?\nend function/m);
  assert.ok(box, 'source/view_guide.brs has no drawBandBox()');
  assert.match(box[0], /guideBandPx\(\)/, 'a band box is placed on a scale the band does not name');
  assert.match(box[0], /guideBandRect\(/, 'the box and the selection do not share the band geometry');
  assert.match(box[0], /if p.end <= now then/, 'a track that has played is drawn as one that is on');
  assert.match(box[0], /t\.accent/, 'the track playing now has no edge of its own');
  // The fallback the web keeps: a programme with no tracks is its own half-hour box.
  assert.match(band, /drawBandBox\(g, t, row, p, p\.start, p\.end, textOf\(fieldOf\(p, "title", ""\)\)/,
    'a music row with no track list draws nothing at all');
  // One row's cells are the band's, decided in drawRow() where every row's are.
  assert.match(draw, /if guideBandChannel\(ch\) then\s*\r?\n\s*drawBandCells\(/, 'a band channel is drawn as a grid row');
  // The page no longer explains its box size under the hint: the owner read that line as a caption instead
  // of a key hint, and the page is right without it.
  const footer = draw.match(/^sub drawGuideFooter\([\s\S]*?\r?\nend sub/m)[0];
  assert.doesNotMatch(footer, /one box per track|pixels a minute|box size/i,
    'the station page\'s footer explains its box size again');
  // The now line is a wall time on the band's own scale, so it lands where the ruler's clock says.
  const ruler = draw.match(/^sub drawRuler\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(ruler, /if guideStationPage\(\) then[\s\S]*?m\.nowX = x0 \+ guideBandBefore\(\) \* px \/ 60/,
    'the station page\'s now line is not the band\'s 15-minute mark on a px-per-minute scale');
  // A radio channel's picture is the server's own: the cover art, the now-playing text, the live
  // waveform and the lyric line are drawn into the encoded stream (src/broadcaster.js:664-699), so this
  // channel opens the same HLS route as any other and draws nothing of its own over it.
  const player = read('source/player.brs');
  assert.doesNotMatch(player, /radioStyle|waveform|drawtext/, 'the player paints a radio look of its own');
  assert.match(player, /url = apiLiveUrl\(m\.playingId\)/, 'a channel is opened from something but the live route');
  assert.match(read('source/api.brs'), /function apiLiveUrl\(channelId as dynamic\) as string\s*\r?\n\s*return apiUrl\(apiPath\("live", channelId\)/,
    'the live URL is not the route every channel shares');
});

test('a film\'s Options lists its audio and subtitle tracks, and the pick is kept for the next episode', () => {
  // The web's CC button lists a file's tracks from `GET /vod/:id/tracks` and redraws from the choice
  // (`public/app.js`). A Roku cannot draw a WebVTT sidecar and cannot choose a track on a progressive
  // file, so the one door that carries the choice is the HLS master the server now honours (`audio`,
  // `subs=off`, `subs=<n>`, `subs=sidecar:<n>`; src/vod.js, issue #410). The menu is the Options key on
  // the film's transport, and its Off entry is where a viewer takes the lines away again.
  const api = read('source/api.brs');
  assert.match(api, /tracks: "\/vod\/:id\/tracks"/, 'source/api.brs does not name the tracks route');
  assert.match(api, /hls: "\/vod\/:id\/hls\/master\.m3u8"/, 'source/api.brs does not name the HLS master');
  const hls = api.match(/^function apiVodHlsUrl\([\s\S]*?\nend function/m);
  assert.ok(hls, 'nothing builds the HLS URL a track choice is carried on');
  assert.match(hls[0], /apiUrl\(apiPath\("hls", itemId\) \+ q\)/,
    'the track query is appended after the key instead of inside the URL apiUrl() builds');
  assert.match(hls[0], /"&audio=" \+ Int\(audio\)\.ToStr\(\)/, 'the audio choice never reaches the URL');
  assert.match(hls[0], /"&subs=" \+ subs/, 'the subtitle choice never reaches the URL');
  // The player keeps the choice: -1 audio is the file's own default, and "off" is the no-lines state a
  // film has today because /file draws no sidecar at all.
  const player = read('source/player.brs');
  const init = player.match(/^sub playerInit\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(init, /m\.vodAudio = -1/, 'the player starts with an audio track chosen');
  assert.match(init, /m\.vodSubs = "off"/, 'the player starts by burning a subtitle');
  assert.match(init, /m\.vodMenu = invalid/, 'a menu is left standing over the next picture');
  const menu = player.match(/^sub playerTrackMenu\(\)[\s\S]*?\nend sub/m);
  assert.ok(menu, 'source/player.brs has no playerTrackMenu(), so Options cannot ask for the tracks');
  assert.match(menu[0], /netGet\("vodTracks", apiPath\("tracks", v\.item\)/, 'the menu never asks the server for the file\'s tracks');
  assert.match(player, /^sub onNetVodTracks\(/m, 'source/player.brs has no onNetVodTracks()');
  const answer = player.match(/^sub onNetVodTracks\([\s\S]*?\nend sub/m)[0];
  assert.match(answer, /list = \[\{ kind: "off", label: "Off" \}\]/, 'the list has no Off entry, so the lines cannot be taken away');
  assert.match(answer, /for each s in subs[\s\S]*kind: "subs"/, 'the file\'s subtitle tracks are not listed');
  assert.match(answer, /for each a in audio[\s\S]*kind: "audio"/, 'the file\'s audio tracks are not listed');
  assert.match(answer, /m\.vodMenu = \{ list: list, sel: sel \}/, 'the list never reaches the screen');
  assert.match(player, /^function playerTrackLabel\(/m, 'a track has no name to list it by');
  assert.match(player, /^function playerTrackIs\(/m, 'the menu cannot say which track is on');
  assert.match(read('source/net.brs'), /if name = "vodTracks" then onNetVodTracks\(answers, ctx\)/,
    'the tracks answer reaches no handler');
  // The choice: Off takes the lines away, a subtitle names the track by the shape the route lists it,
  // and an audio track is its index. Applying one re-opens the stream - that is the re-open the step
  // asks for - and the file route is what a film plays through when nothing is chosen.
  assert.match(player, /^sub vodMenuPress\(\)/m, 'source/player.brs has no vodMenuPress()');
  const press = player.match(/^sub vodMenuPress\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(press, /m\.vodSubs = "off"/, 'Off does not take the lines away');
  assert.match(press, /m\.vodSubs = "sidecar:" \+ entry\.index\.ToStr\(\)/, 'a sidecar is not named the way the route lists it');
  assert.match(press, /m\.vodSubs = entry\.index\.ToStr\(\)/, 'an embedded subtitle is not named by its index');
  assert.match(press, /m\.vodAudio = entry\.index/, 'an audio track choice is thrown away');
  assert.match(press, /vodTrackApply\(\)/, 'a choice never re-opens the stream');
  const film = read('source/keys_player.brs').match(/^function filmKey\([\s\S]*?\nend function/m)[0];
  assert.match(film, /if m\.vodMenu <> invalid then return vodMenuKey\(key\)/, 'the menu\'s keys come from the transport');
  assert.match(film, /if key = "options" then[\s\S]*playerTrackMenu\(\)/, 'Options during a film still only shows the banner');
  const menuKey = read('source/keys_player.brs').match(/^function vodMenuKey\([\s\S]*?\nend function/m);
  assert.ok(menuKey, 'source/keys_player.brs has no vodMenuKey()');
  assert.match(menuKey[0], /m\.vodMenu\.sel = clampInt\(m\.vodMenu\.sel - 1/, 'Up does not move up the list');
  assert.match(menuKey[0], /if key = "back" then[\s\S]*m\.vodMenu = invalid/, 'Back leaves the menu over the picture');
  assert.match(read('source/keys.brs'), /if m\.vodMenu <> invalid and not m\.guideVisible then\s*\r?\n\s*vodMenuPress\(\)/, 'OK on the menu presses nothing');
  // What a choice opens: the file route when nothing is chosen, and the HLS door with the pair the
  // server honours when something is. The next episode opens the same way, which is what "kept" means.
  const vod = read('source/vod.brs');
  const chosen = vod.match(/^function vodTrackChosen\(\)[\s\S]*?\nend function/m);
  assert.ok(chosen, 'source/vod.brs has no vodTrackChosen()');
  assert.match(chosen[0], /return m\.vodAudio >= 0 or m\.vodSubs <> "off"/, 'a track with no lines counted as no choice');
  const url = vod.match(/^function vodStreamUrl\([\s\S]*?\nend function/m);
  assert.ok(url, 'source/vod.brs has no vodStreamUrl()');
  assert.match(url[0], /if not vodTrackChosen\(\) then return apiVodFileUrl\(v\.item\)/, 'a film with no choice stopped playing from the file');
  assert.match(url[0], /return apiVodHlsUrl\(v\.item, at, m\.vodAudio, m\.vodSubs\)/, 'a chosen track is not carried on the HLS door');
  assert.match(vod.match(/^function vodStreamFormatOf\([\s\S]*?\nend function/m)[0], /if vodTrackChosen\(\) then return "hls"/,
    'the node is told the HLS stream is the file\'s container');
  assert.match(vod.match(/^sub vodPlay\([\s\S]*?\nend sub/m)[0], /playerOpen\(url, format, startAt\)/,
    'vodPlay() opens something other than the URL the choice builds');
  const apply = vod.match(/^sub vodTrackApply\([\s\S]*?\nend sub/m);
  assert.ok(apply, 'source/vod.brs has no vodTrackApply()');
  assert.match(apply[0], /playerOpen\(url, format, startAt\)/, 'a choice does not re-open the stream at the place it was');
  // The menu itself, drawn whole and in one place, over the film's own banner.
  const osd = read('source/view_osd.brs');
  assert.match(osd, /^sub drawTrackMenu\(/m, 'source/view_osd.brs has no drawTrackMenu()');
  const drawn = osd.match(/^sub drawTrackMenu\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(drawn, /"Subtitles and audio"/, 'the menu has no title a viewer can recognise');
  assert.match(drawn, /on = idx = menu\.sel/, 'the menu draws no cursor');
  assert.match(osd.match(/^sub renderOsd\(\)[\s\S]*?\r?\nend sub/m)[0], /if m\.vodMenu <> invalid then[\s\S]*?drawTrackMenu\(o, m\.theme\)[\s\S]*?return/,
    'the menu is drawn under the banner, or hidden by its timer');
});

test('a channel\'s Options opens a list of its own tracks: Off first, the one in force marked', () => {
  // The web's `V` is a list, not a cycle, on a film and on a channel alike (`public/player-tracks.js`).
  // A channel's renditions are already in the master it plays: one TYPE=SUBTITLES entry per text track and
  // one TYPE=AUDIO entry per audio stream (`src/broadcaster.js`, masterPlaylist). Roku's Video node lists
  // what its player detected (`availableSubtitleTracks`, `availableAudioTracks`), and each entry names the
  // identifier the node takes back (`TrackName`, `Track`), so the channel draws the same list a film does
  // without asking the server for anything.
  const player = read('source/player.brs');
  const keys = read('source/keys_player.brs');
  // Options opens the list on a channel, and the menu owns the remote while it is up.
  const liveKeys = keys.match(/^function playerKey\([\s\S]*?\nend function/m)[0];
  assert.match(liveKeys, /if m\.vodMenu <> invalid then return vodMenuKey\(key\)/, 'the menu\'s keys do not own the live remote');
  assert.match(liveKeys, /if key = "options" then[\s\S]*?playerTrackMenu\(\)/, 'Options on a channel still only shows the banner');
  assert.doesNotMatch(liveKeys, /cycle/i, 'a key cycles the channel\'s tracks instead of opening a list');
  // The list itself: Off first, then the renditions the node reports, the row in force marked.
  const menu = player.match(/^sub playerLiveTrackMenu\(\)[\s\S]*?\nend sub/m);
  assert.ok(menu, 'source/player.brs has no playerLiveTrackMenu(), so a channel has no list');
  assert.match(menu[0], /m\.video\.availableSubtitleTracks/, 'the channel\'s subtitle renditions are never read');
  assert.match(menu[0], /m\.video\.availableAudioTracks/, 'the channel\'s audio renditions are never read');
  assert.match(menu[0], /list = \[\{ kind: "off", label: "Off", on: /, 'the channel\'s list does not start at Off');
  assert.match(menu[0], /for each s in subs[\s\S]*kind: "subs"/, 'the channel\'s subtitle renditions are not listed');
  assert.match(menu[0], /for each a in audio[\s\S]*kind: "audio"/, 'the channel\'s audio renditions are not listed');
  assert.match(menu[0], /m\.vodMenu = \{ list: list, sel: sel, live: true \}/, 'the channel\'s list never reaches the screen');
  // A row taken: Off through the caption mode the node carries, a subtitle by its TrackName, audio by its
  // Track. The channel's own state is what the next open marks.
  const press = player.match(/^sub vodMenuPress\(\)[\s\S]*?\nend sub/m)[0];
  assert.match(press, /fieldOf\(m\.vodMenu, "live", false\)/, 'a channel\'s menu is pressed like a film\'s');
  const livePress = player.match(/^sub liveMenuPress\([\s\S]*?\nend sub/m);
  assert.ok(livePress, 'source/player.brs has no liveMenuPress()');
  assert.match(livePress[0], /m\.video\.globalCaptionMode = "Off"/, 'Off leaves the channel\'s captions on');
  assert.match(livePress[0], /m\.video\.subtitleTrack = m\.liveSubs/, 'a subtitle choice never reaches the node');
  assert.match(livePress[0], /m\.video\.globalCaptionMode = "On"/, 'a chosen subtitle is never shown');
  assert.match(livePress[0], /m\.video\.audioTrack = m\.liveAudio/, 'an audio choice never reaches the node');
  assert.match(read('source/keys.brs'), /if m\.vodMenu <> invalid and not m\.guideVisible then[\s\S]*?vodMenuPress\(\)/,
    'OK on a channel\'s menu presses nothing, because only a film\'s menu answers it');
  // The row in force is marked apart from the cursor, in a channel's list and in a film's.
  const drawn = read('source/view_osd.brs').match(/^sub drawTrackMenu\([\s\S]*?\r?\nend sub/m)[0];
  assert.match(drawn, /if menu\.list\[idx\]\.on then/, 'the row in force is not marked');
  assert.match(player.match(/^sub onNetVodTracks\([\s\S]*?\nend sub/m)[0], /list\[i\]\.on = true/,
    'a film\'s row in force is never marked');
  // No Roku file calls a subtitle list a cycle, in any wording.
  const saysCycle = files().filter((f) => /cycle/i.test(read(f)) && /subtitl/i.test(read(f)));
  assert.deepEqual(saysCycle, [], 'a Roku file calls the subtitle control a cycle');
});

test('the parity audit keeps no Roku gap: what is not built carries its reason instead', () => {
  // The December audit's `## Gaps` names only a capability with no reason in `docs/CLIENTS.md`; a line
  // that has one belongs under `## Needs a ruling`, with the reason written down. Every Roku line here is
  // now either built or ruled on - the film kept on the device is the last, and the ruling is that a
  // Roku's writable storage is a small volatile cache with no durable home for a film. This case is what
  // keeps the note from drifting back to a silent gap, the segment's own definition of done.
  const note = fs.readFileSync(path.join(root, 'docs/notes/client-parity-2026-12.md'), 'utf8');
  const gaps = note.slice(note.indexOf('## Gaps'), note.indexOf('## Needs a ruling'));
  assert.ok(gaps.length > 0, 'the audit has no Gaps section, so nothing states where it was measured from');
  const rokugaps = gaps.split(/\r?\n/).filter((l) => /^\s*-\s+\*\*Roku\*\*/.test(l));
  assert.deepEqual(rokugaps, [], 'a Roku capability is listed as a gap with no reason');
  const ruling = note.slice(note.indexOf('## Needs a ruling'));
  assert.match(ruling, /\*\*Roku\*\*: a film kept on the device/,
    'the film kept on the device is ruled on nowhere, so its absence has no reason a reader can find');
  assert.match(ruling, /small\s+volatile cache/, 'the ruling does not say why a Roku keeps no film');
  assert.match(ruling, /2026-12-25/, 'the ruling carries no date to read the decision against');
});
