// No two `function`/`sub` definitions that compile together share a name.
//
// Build 53, packed from `main` at cbac2c9, stops on the box with `SUB or FUNCTION defined twice.
// (compile error &had) in pkg:/source/util.brs(147) 'errorFrame'`: `keys.brs` had defined `errorFrame()`
// for its own catch, and an overnight commit added one under the same name to `util.brs` for the paint.
// Every `.brs` under `roku/source` compiles into one scope, so the second definition is a package that
// runs nowhere, and nothing in this suite compiled BrightScript to see it.
//
// A component's scripts compile in a scope that also holds `source/`, so the same rule is run over
// `roku/components/<Name>.brs` together with every file under `roku/source`. Two components each
// defining `init()` is how a component is written, so components are never a set of their own.
//
// The scripts a component holds are read from its `.xml` rather than assumed: `MainScene.xml` names
// `pkg:/source/*.brs`, and `NetTask.xml` names four files and not `layout.brs`, so a file a component
// never loads cannot clash with it. One of those files is a source module that defines `init()` for the
// Task thread (`net_task.brs`), and reading the set is what keeps that from being reported as a clash
// with `MainScene`'s own `init()` - a false positive on a case that compiles on the box today.
//
// The scan is text, and a definition it cannot see is one it cannot miss: `roku/out/` is the deploy
// tree the packer writes and is skipped, and only the `source/` and `components/` directories the
// package guard reads are walked at all.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const roku = path.join(root, 'roku');

const DEFINITION = /^[ \t]*(function|sub)[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]*\(/i;

/** Every definition in one file, as `{ name, file, line }` with the name lower-cased. */
function definitions(file) {
  const text = fs.readFileSync(file, 'utf8');
  const found = [];
  text.split(/\r?\n/).forEach((line, at) => {
    const hit = DEFINITION.exec(line);
    // A commented-out definition is not a definition: BrightScript's `'` starts a comment anywhere on
    // the line, and this scan names whole lines, so the leading-quote case is the one that occurs.
    if (!hit || /^[ \t]*'/.test(line)) return;
    found.push({ name: hit[2].toLowerCase(), file: path.relative(roku, file).replace(/\\/g, '/'), line: at + 1 });
  });
  return found;
}

/** The `.brs` files directly under a directory, sorted so a report reads the same every run. */
function scriptsIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.brs'))
    .sort()
    .map((name) => path.join(dir, name));
}

/** The `pkg:/...brs` a component's `.xml` names in its script tags, as paths under `roku/`. */
function componentScripts(xml) {
  const text = fs.readFileSync(xml, 'utf8');
  const found = [];
  for (const tag of text.match(/<script\b[^>]*>/gi) ?? []) {
    const uri = /uri\s*=\s*"([^"]+)"/i.exec(tag);
    if (!uri || !/\.[Bb][Rr][Ss]$/.test(uri[1])) continue;
    const rel = uri[1].replace(/^pkg:\//i, '').replace(/\\/g, '/');
    const file = path.join(roku, rel);
    if (fs.existsSync(file)) found.push(file);
  }
  return found;
}

/** The first definition of each name in a set of files, plus every later one that repeats it. */
function repeats(files) {
  const first = new Map();
  const found = [];
  for (const file of files) {
    for (const def of definitions(file)) {
      const seen = first.get(def.name);
      if (seen) found.push({ ...def, first: seen });
      else first.set(def.name, def);
    }
  }
  return found;
}

const describe = (hit) => `${hit.first.file}:${hit.first.line} and ${hit.file}:${hit.line}`;

test('no two definitions under roku/source share a name', () => {
  const found = repeats(scriptsIn(path.join(roku, 'source')));
  assert.deepEqual(
    found.map(describe),
    [],
    'two definitions of one name compile together in source/, which is the build 53 compile error',
  );
});

test('a component shares no definition with the scripts it loads', () => {
  const dir = path.join(roku, 'components');
  const components = fs.readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith('.xml'))
    .sort()
    .map((name) => path.join(dir, name));
  assert.ok(components.length > 0, 'no component was found, so this case would prove nothing');
  const found = [];
  let scripts = 0;
  for (const xml of components) {
    const own = scriptsIn(dir).filter((file) => path.basename(file, '.brs') === path.basename(xml, '.xml'));
    scripts += own.length;
    for (const hit of repeats([...componentScripts(xml), ...own])) found.push(describe(hit));
  }
  assert.ok(scripts > 0, 'no component script was found beside its .xml, so this case would prove nothing');
  assert.deepEqual(found, [], 'a component defines a name one of its own scripts already defines, which one scope cannot hold');
});

test('the scanner sees a repeat the packer would stop on', () => {
  // The two cases above are red only while a clash exists, and a scanner that found nothing at all would
  // pass them both on any tree. This one gives it the shape the device rejected and reads the answer back.
  const file = path.join(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'brs-dup-')), 'clash.brs');
  fs.writeFileSync(file, [
    'function errorFrame(e as dynamic) as string',
    "    return \"a\"",
    'end function',
    '',
    "' function errorFrame() - commented out, and not a definition",
    'Sub ErrorFrame(backtrace as dynamic)',
    '    return',
    'end sub',
    '',
  ].join('\n'));
  const found = repeats([file]);
  assert.deepEqual(found.map((hit) => [hit.name, hit.line, hit.first.line]), [['errorframe', 6, 1]],
    'a case-insensitive repeat is not reported, or a commented definition is');

  // A component's own scripts are one set beside the files its .xml names, so a name defined in both is
  // the same compile error - and one the scan has to see there too. Two files, no component: the repeat
  // is read across the pair, which is what `repeats()` is given for each component above.
  const own = path.join(path.dirname(file), 'Thing.brs');
  fs.writeFileSync(own, [
    'function thingLabel() as string',
    '    return "a"',
    'end function',
  ].join('\n'));
  const beside = path.join(path.dirname(file), 'Beside.brs');
  fs.writeFileSync(beside, 'function thingLabel() as string\n    return "b"\nend function\n');
  assert.deepEqual(repeats([own, beside]).map((hit) => hit.name), ['thinglabel'],
    'a repeat inside one component set is not reported');
});
