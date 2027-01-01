import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `RR-16` recorded the gap: a privacy policy with no terms beside it, and `docs/PAID-PLANS.md`
// names the terms as a prerequisite of ever taking a payment. So the terms are drafted - and a
// draft is only honest if it separates what the code does, which this repository can prove, from
// what a lawyer or the owner has to decide, which it cannot. Each clause that needs a decision is
// marked `owner to confirm`, and this case holds both halves of that: the mark is there, and the
// clauses it marks are the ones a repository cannot answer.
//
// The file is at the repository root, beside `LICENSE` and `SECURITY.md`, because it is a document
// about the product rather than about the documentation.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const terms = read('TERMS.md');

/** The body of a `## <name>` section, up to the next `## ` heading. */
function section(text, name) {
  const at = text.indexOf(`## ${name}\n`);
  if (at === -1) return '';
  const rest = text.slice(at + name.length + 4);
  const next = rest.search(/\n## /);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

test('the terms exist, are dated as a draft, and name the license they run under', () => {
  assert.match(terms, /^# Terms/m, 'the file opens with a title');
  assert.match(terms, /draft/i, 'a draft says it is a draft');
  assert.ok(section(terms, 'What this is').length > 100, 'the terms say what the software is');
  assert.match(terms, /MIT/, 'the software ships under the MIT license in LICENSE');
  assert.match(read('LICENSE'), /MIT License/, 'the license the terms cite is the one in the tree');
});

test('every clause a repository cannot answer is marked for the owner or a lawyer', () => {
  const marked = terms.split('\n').filter((line) => /owner to confirm/i.test(line));
  assert.ok(marked.length >= 3, `the terms mark ${marked.length} clause(s) for a decision, and a draft needs the ones a repository cannot answer`);
  const joined = marked.join('\n');
  for (const topic of [/warrant|liabilit/i, /law|jurisdiction|venue/i, /refund|payment/i]) {
    assert.match(joined, topic, `no marked clause covers ${topic}`);
  }
});

test('the terms claim nothing the product does not do', () => {
  // Each of these is the tree's own statement, and a term that contradicts one is a clause no code
  // supports: no account, no telemetry, no hosted service, and nothing that bills anyone.
  assert.match(terms, /no account/i, 'the privacy policy says there are no accounts, and the terms agree');
  assert.match(terms, /no hosted service|you run it|your own hardware|self-hosted/i,
    'the terms say who operates it');
  assert.match(terms, /does not (sell|charge|bill)|no payment|nothing in this repository bills/i,
    '`docs/RELEASE.md` states a release sells nothing, and the terms agree');
  const privacy = read('docs/PRIVACY.md');
  assert.match(privacy, /no telemetry/, 'the privacy policy is where the telemetry statement lives');
  assert.match(terms, /PRIVACY\.md/, 'the terms point at the policy rather than restating it');
});

test('the privacy policy links the terms back, in both directions', () => {
  assert.match(read('docs/PRIVACY.md'), /\[TERMS\.md\]\(\.\.\/TERMS\.md\)/,
    'the policy links the terms beside it');
});

test('the terms are reachable from the front door', () => {
  assert.match(read('README.md'), /TERMS\.md/, 'the README links the terms');
});

test('the document ships with no legal advice of its own', () => {
  // A clause a repository cannot source is not a clause it may assert. The mark is the promise; a
  // sentence that reads as settled law without the mark is what this refuses.
  const forbidden = [/governed by the laws of/i, /you agree to indemnify/i, /waive[sd]? any right/i];
  for (const pattern of forbidden) {
    assert.doesNotMatch(terms.split('\n').filter((line) => !/owner to confirm/i.test(line)).join('\n'),
      pattern, 'a clause states settled law without a mark for the owner or a lawyer');
  }
});
