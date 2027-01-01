import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import prepare from '../packaging/prepare.cjs';

// packaging/prepare.js is the hook the installer build runs before it packs: it stages plain Node, the server
// tree and a font into packaging/payload, which packaging/electron-builder.yml then takes as
// `resources/payload`. A mistake here is not a red build - electron-builder happily packs an empty payload and
// the installed app dies on its first run - so the plan is pinned here. Nothing is copied: `exists`, `cp`,
// `rm` and `mkdir` are injected, which is why this suite needs no `node_modules` and no Electron.

const root = path.join(path.parse(process.cwd()).root, 'repo');
const out = path.join(root, 'packaging', 'payload');

test('the payload is node, the server tree, its manifest, and a font when the machine has one', () => {
  const font = path.join(path.parse(process.cwd()).root, 'fonts', 'DejaVuSans-Bold.ttf');
  const steps = prepare.plan({ root, out, fontSource: font, exists: (p) => p === font });
  const named = steps.map((s) => s.what);
  assert.deepEqual(named, ['node', 'src', 'public', 'tools', 'node_modules', 'package.json',
    'LICENSE', 'NOTICE', 'THIRD-PARTY.md', 'font']);
  const at = (what) => steps.find((s) => s.what === what);
  // the runtime the server needs: Electron's own Node cannot open node:sqlite (desktop/embedded.js:1-5)
  assert.equal(path.basename(at('node').to), process.platform === 'win32' ? 'node.exe' : 'node');
  assert.equal(path.dirname(at('node').to), path.join(out, 'bin'), 'where desktop/embedded.js:81 looks');
  assert.equal(at('src').to, path.join(out, 'src'), 'beside payload/src/server.js');
  assert.equal(at('package.json').from, path.join(root, 'package.json'), "the server's own manifest, not the shell's");
  for (const name of prepare.NOTICES) {
    assert.deepEqual([at(name).from, at(name).to], [path.join(root, name), path.join(out, name)],
      `${name} travels in the payload beside the server tree`);
  }
  // main.js looks the font up by this exact name, so a DejaVu from anywhere is staged under it
  assert.deepEqual([at('font').from, at('font').to], [font, path.join(out, 'fonts', prepare.FONT_NAME)]);
});

test('a machine with no DejaVu is reported, not quietly shipped without one', () => {
  const font = prepare.plan({ root, out, fontSource: '', exists: () => false }).find((s) => s.what === 'font');
  assert.equal(font.from, null, 'nothing to copy');
  assert.match(font.skipped, /startEmbedded, desktop\/main\.js/, 'and the rule that falls back to the system font is named');
});

test('a missing node_modules is called out with the command that fixes it', () => {
  const has = new Set([path.join(root, 'src'), path.join(root, 'public'), path.join(root, 'tools'), path.join(root, 'package.json'),
    ...prepare.NOTICES.map((name) => path.join(root, name))]);
  const absent = prepare.missing(prepare.plan({ root, out, exists: (p) => has.has(p) }), (p) => has.has(p));
  assert.equal(absent.length, 1, 'one piece of the plan is not on disk');
  assert.match(absent[0], /node_modules/);
  assert.match(absent[0], /npm ci/, 'the fix, in the message');
});

test('a missing license or notice is named before the payload can be staged without it', () => {
  const plan = prepare.plan({ root, out, exists: () => false });
  for (const name of ['LICENSE', 'NOTICE', 'THIRD-PARTY.md']) {
    const absent = prepare.missing(plan, (p) => p !== path.join(root, name));
    assert.equal(absent.length, 1, `${name} is reported as the one missing piece`);
    assert.match(absent[0], new RegExp(`${name}: `), 'the file is named in the message');
  }
});

test('staging clears the payload first, so a piece withdrawn from the plan does not survive in it', () => {
  const calls = [];
  const steps = prepare.plan({ root, out, exists: () => false });
  prepare.stage(steps, {
    out,
    rm: (p, o) => calls.push(['rm', p, o.recursive]),
    mkdir: (p) => calls.push(['mkdir', p]),
    cp: (from, to) => calls.push(['cp', from, to]),
    say: () => {},
  });
  assert.deepEqual(calls[0], ['rm', out, true], 'the output tree is removed before anything is copied');
  const copies = calls.filter((c) => c[0] === 'cp').map((c) => c[2]);
  const expected = steps.filter((s) => s.from).map((s) => s.to);
  assert.deepEqual(copies, expected, 'every step that has a source, and only those');
});

test('the dependency pins are rendered into the buildResources dir, where makensis searches for them', () => {
  let written = null;
  const file = prepare.writePins({
    text: () => '!define DEP_VOICE_NAME "en_GB-alan-medium"\n',
    mkdir: () => {},
    writeFile: (p, text) => { written = [p, text]; },
  });
  assert.equal(file, prepare.PINS);
  assert.equal(path.basename(file), 'dep-pins.nsh');
  // electron-builder adds buildResourcesDir to the NSIS include path when `nsis.include` is set, so this is
  // the one place `!include "dep-pins.nsh"` can resolve without an absolute path in the yml
  assert.equal(path.basename(path.dirname(file)), 'build');
  assert.deepEqual(written, [prepare.PINS, '!define DEP_VOICE_NAME "en_GB-alan-medium"\n'], 'and it is written, not printed');
});
