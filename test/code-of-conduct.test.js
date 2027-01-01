import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `RR-22` wanted a code of conduct beside `CONTRIBUTING.md` and nothing else was missing from the
// contributor route. This case keeps the page from being a file nobody reads: `CONTRIBUTING.md` is
// the front door for a contributor, so it links the conduct, and the conduct names the route a
// report goes to rather than an address that belongs to nobody.
//
// A contributor document that promises a private channel has to name one that exists: the
// repository has `.github/SUPPORT.md` and `SECURITY.md`, and no third one. The case checks the
// link, not the wording, because the wording is a person's to choose.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('the code of conduct exists and says what it is for', () => {
  assert.ok(exists('CODE_OF_CONDUCT.md'), 'CODE_OF_CONDUCT.md is not in the tree');
  const text = read('CODE_OF_CONDUCT.md');
  assert.match(text, /^# Code of conduct/mi, 'the file opens with its title');
  assert.ok(text.length > 600, 'a code of conduct is a page, not a paragraph');
  for (const section of [/our commitment|scope/i, /expected|behavio/iu, /not acceptable|unacceptable/i, /report/i, /enforce/i]) {
    assert.match(text, section, `the code of conduct does not state ${section}`);
  }
});

test('a contributor is sent to it from the page they start on', () => {
  assert.match(read('CONTRIBUTING.md'), /\[[^\]]*\]\(CODE_OF_CONDUCT\.md\)/,
    'CONTRIBUTING.md does not link CODE_OF_CONDUCT.md');
});

test('the route a report goes to is one the repository has', () => {
  const text = read('CODE_OF_CONDUCT.md');
  const links = [...text.matchAll(/\]\(([^)\s#]+)/g)].map((m) => m[1]);
  const relative = links.filter((t) => !/^(https?:|mailto:)/.test(t));
  assert.ok(relative.length > 0, 'the code of conduct names no route a report can take');
  for (const target of relative) {
    assert.ok(exists(target), `the code of conduct links ${target}, which is not in the tree`);
  }
});

test('the code of conduct reads as this project, not as a borrowed template', () => {
  const text = read('CODE_OF_CONDUCT.md');
  // A Contributor Covenant dropped in unread names a project's own governance that does not exist.
  // The page may be based on one - the attribution is a good habit - but it has to speak to this
  // tree: its issue tracker, its security route, or its maintainer.
  assert.match(text, /Videodyne/, 'the page does not name the project it governs');
  assert.match(text, /issue|security|maintainer/i, 'the page names no route to a person');
});
