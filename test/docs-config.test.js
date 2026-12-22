import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The two surfaces a machine can read, and the two documents that described neither: before this
// file, `src/db.js` held 34 settings and `src/config.js` 15 environment knobs while the README
// listed nine names between them. A knob nobody documents is a knob that silently breaks an
// install, so the documents are compared with the code here the same way `api-docs.test.js`
// compares the route table.
//
// Only the names are compared, never the prose: a document may word the effect however it likes, it
// may not omit the key.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/** Keys of the `DEFAULTS` object in `src/db.js` — `const DEFAULTS = {` up to the first `};`. */
function settingKeys() {
  const text = read('src/db.js');
  const block = /const DEFAULTS = \{([\s\S]*?)\n\};/.exec(text);
  assert.ok(block, 'could not find the DEFAULTS object in src/db.js');
  return [...block[1].matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*):/gm)].map((m) => m[1]);
}

/** Every environment name the server reads: `env.X` in config.js and `process.env.X` anywhere. */
function envNames() {
  const names = new Set();
  for (const m of read('src/config.js').matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  for (const file of fs.readdirSync(src).filter((f) => f.endsWith('.js'))) {
    for (const m of fs.readFileSync(path.join(src, file), 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  }
  return [...names];
}

test('every setting in src/db.js is documented in docs/SETTINGS.md', () => {
  const keys = settingKeys();
  // The scan is what could break silently, so it is asserted before it is trusted.
  assert.ok(keys.length >= 30, `the DEFAULTS scan found ${keys.length} keys`);
  const doc = read('docs/SETTINGS.md');
  const missing = keys.filter((k) => !doc.includes(`\`${k}\``)).sort();
  assert.deepEqual(missing, [], 'settings the server reads and docs/SETTINGS.md does not name');
});

test('every environment name the server reads is documented in docs/ENVIRONMENT.md', () => {
  const names = envNames();
  assert.ok(names.length >= 15, `the environment scan found ${names.length} names`);
  const doc = read('docs/ENVIRONMENT.md');
  const missing = names.filter((n) => !doc.includes(`\`${n}\``)).sort();
  assert.deepEqual(missing, [], 'environment names the server reads and docs/ENVIRONMENT.md does not name');
});

test('the range and enum tables describe the same keys the defaults do', () => {
  // A key clamped or enumerated in one table but not declared in DEFAULTS is invisible to
  // fitSetting (it returns the declared default's type), which is how a "setting" ends up doing
  // nothing. This is cheap to assert and impossible to notice by reading.
  const text = read('src/db.js');
  const defaults = new Set(settingKeys());
  const ranged = [...(/const RANGES = \{([\s\S]*?)\n\};/.exec(text)?.[1] || '').matchAll(/([a-zA-Z][a-zA-Z0-9]*):/g)].map((m) => m[1]);
  const enums = [...(/const ENUMS = \{([\s\S]*?)\n\};/.exec(text)?.[1] || '').matchAll(/([a-zA-Z][a-zA-Z0-9]*):/g)].map((m) => m[1]);
  const unknown = [...ranged, ...enums].filter((k) => !defaults.has(k));
  assert.deepEqual(unknown, [], 'keys in RANGES/ENUMS that DEFAULTS does not declare');
});

test('docs/FEATURES.md states the ad policy src/scheduler.js implements', () => {
  // The other half of the same problem: docs/SETTINGS.md and docs/ENVIRONMENT.md are held to the
  // code by name above, and the ad policy was held to it by nothing - the rotation window, the fill
  // tolerance and the spot floor were three numbers a person could only find by reading the
  // scheduler. The numbers are compared, not the prose: a constant that moves without its sentence
  // moving is how this document quietly stops being true.
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const scheduler = read('src/scheduler.js');
  const window = Number(/export const AD_WINDOW = (\d+)/.exec(scheduler)?.[1]);
  const tolerance = Number(/export const FILL_TOLERANCE = (\d+)/.exec(scheduler)?.[1]);
  // The floor has one literal in the tree, in the module that scans a recording: scheduler.js reads
  // it back as `FILL_FLOOR`, and media.js must never import the scheduler (tts.js -> media.js).
  const floor = Number(/export const CUT_FLOOR = (\d+)/.exec(read('src/media.js'))?.[1]);
  assert.ok(window && tolerance && floor, `could not read the ad constants: ${window}/${tolerance}/${floor}`);
  const doc = read('docs/FEATURES.md');
  const second = tolerance === 1 ? 'a second' : `${tolerance} seconds`;
  assert.ok(doc.includes(`sits out ${words[window]} breaks`), `the rotation window is ${window} breaks`);
  assert.ok(doc.includes(`within ${second}`), `a break lands within ${tolerance} s of its slot`);
  assert.ok(doc.includes(`below ${words[floor]} seconds`), `a spot is never cut below ${floor} s`);
});

test('every scheduler.js line a document cites is the line that names it', () => {
  // A `scheduler.js:N` in a document is a claim about one line of one file, and AD1-AD3 moved that
  // file while four documents kept pointing where things used to be (#126): `:104` was blank,
  // `:168` was a comment, and `extendOne` was cited at a line inside `extendRotation`. The symbol
  // is read off the citing sentence and the span off the module, so this holds without the
  // hand-maintained table of anchors that made the drift invisible - the reverse-if of that idea.
  const lines = read('src/scheduler.js').split('\n');
  const decl = /^(?:export )?(?:async )?function ([A-Za-z_$][\w$]*)\(|^(?:export )?const ([A-Za-z_$][\w$]*) =/;
  const starts = [];
  lines.forEach((line, i) => {
    const m = decl.exec(line);
    if (m) starts.push({ name: m[1] || m[2], at: i + 1 });
  });
  const span = new Map(starts.map((s, k) => [s.name, [s.at, (starts[k + 1]?.at ?? lines.length + 1) - 1]]));
  // docs/SCHEDULE.md is out of scope on purpose: it cites the module comment at `:8-13`, which the
  // comment rule below would fail. Its remaining anchors are S8's by-hand pass, not this case's.
  const docs = ['docs/ADPACKS.md', 'docs/BROADCAST.md', 'docs/DATA-MODEL.md', 'docs/GLOSSARY.md'];
  const bad = [];
  for (const file of docs) {
    read(file).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/scheduler\.js:(\d+)(?:-(\d+))?/g)) {
        const lo = Number(m[1]);
        const hi = Number(m[2] ?? m[1]);
        const where = `${file}:${i + 1} cites scheduler.js:${m[2] ? `${lo}-${hi}` : lo}`;
        if (lo > hi || hi > lines.length) {
          bad.push(`${where}: not a range inside a ${lines.length}-line file`);
          continue;
        }
        const target = lines[lo - 1].trim();
        if (!target || /^(\/\/|\/\*|\*)/.test(target)) {
          bad.push(`${where}: points at ${target ? 'a comment' : 'a blank line'}`);
          continue;
        }
        const named = [...line.matchAll(/`([A-Za-z_$][\w$]*)`/g)].map((n) => n[1]).filter((n) => span.has(n));
        if (named.length && !named.some((n) => lo >= span.get(n)[0] && lo <= span.get(n)[1])) {
          bad.push(`${where}: ${named.map((n) => `${n} sits at ${span.get(n).join('-')}`).join(', ')}`);
        }
      }
    });
  }
  assert.deepEqual(bad, [], 'a document cites a scheduler.js line that does not carry what its sentence names');
});

test('the bind is exclusive, and the anchor docs/ENVIRONMENT.md cites is the bind', () => {
  // #81: on Windows a bind to a specific address succeeds over another process's wildcard socket, so the
  // server "started" behind a container's 0.0.0.0 while the desktop spent five 30-second health gates on
  // a port it never owned. `exclusive` is what turns that into EADDRINUSE and the honest exit beside it.
  // The second assertion is the doc's half: a line number is a claim about one line, and this one moves
  // whenever a comment is added above the call - which is exactly how the sentence stops being true.
  const server = read('src/server.js');
  const bind = /await app\.listen\(\{([^}]*)\}\)/.exec(server);
  assert.ok(bind, 'could not find the app.listen call in src/server.js');
  assert.match(bind[1], /exclusive:\s*true/, 'the listen call must bind exclusively, or a taken port is a silent success');

  const cited = /The server binds `VIDEODYNE_HOST` \(`config\.js:127`\) when it listens \(`server\.js:(\d+)`\)/.exec(read('docs/ENVIRONMENT.md'));
  assert.ok(cited, 'docs/ENVIRONMENT.md no longer states the bind sentence this case reads');
  const line = server.split('\n')[Number(cited[1]) - 1] ?? '';
  assert.match(line, /app\.listen/, `docs/ENVIRONMENT.md cites server.js:${cited[1]}, which is not the bind`);
});
