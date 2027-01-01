import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The plan review's highest-ranked gap with no plan at all was the announcement: no audience, no
// channel, no date, no measure, no way back. `## Launch plan` on `docs/RELEASE.md` is that plan as
// a form, and this case is what makes the form a contract rather than a paragraph - every field the
// owner has not answered says `owner to set`, and no field the owner has not answered is invented
// here. A plan that guesses an audience is a plan nobody agreed to.

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

/** The body of a `## <name>` section, up to the next `## ` heading. */
function section(text, name) {
  const at = text.indexOf(`## ${name}\n`);
  if (at === -1) return '';
  const rest = text.slice(at + name.length + 4);
  const next = rest.search(/\n## /);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

/** The launch plan's fields as `{ lowercased field: value }`. */
function fields(text) {
  const body = section(text, 'Launch plan');
  const lines = body.split('\n').filter((line) => line.trim().startsWith('|'));
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const rows = lines.slice(2).map((line) => {
    const [field, ...rest] = cells(line);
    return [field.toLowerCase(), rest.join('|').trim()];
  });
  return Object.fromEntries(rows);
}

/** Every field the plan has to answer before it is a plan. */
const REQUIRED = ['audience', 'channels', 'date trigger', 'assets', 'success measure', 'rollback'];

test('the launch plan answers every field a plan needs', () => {
  const plan = fields(read('docs/RELEASE.md'));
  for (const field of REQUIRED) {
    assert.ok(field in plan, `the launch plan has no \`${field}\` field`);
    assert.ok(plan[field].length > 0, `the launch plan's \`${field}\` is empty`);
  }
});

test('a field the owner has not answered says so instead of guessing', () => {
  const plan = fields(read('docs/RELEASE.md'));
  const unanswered = Object.entries(plan).filter(([, value]) => /owner to set/i.test(value));
  // The owner's 2026-12-31 ruling held the launch: the audience, the date and the measure are
  // theirs to name, so a plan that answers all three without them is a plan that invented them.
  assert.ok(unanswered.length > 0, 'the plan answers every field, and the owner has set none of them yet');
  for (const [field, value] of Object.entries(plan)) {
    if (/owner to set/i.test(value)) continue;
    assert.ok(value.length > 0, `${field} is neither answered nor marked for the owner`);
  }
});

test('the channels and the assets name what a release actually has', () => {
  // A plan that says "social media" for a project with no account, or lists an asset the tree does
  // not hold, is a plan nobody can run on the day. Each of these is a file or an account that exists.
  const plan = fields(read('docs/RELEASE.md'));
  const channels = plan.channels ?? '';
  const assets = plan.assets ?? '';
  assert.match(channels, /release page/i, 'the GitHub release page is the one channel every platform uses');
  assert.match(channels, /owner to set/, 'any other channel is the owner\'s to name');
  assert.match(assets, /CHANGELOG\.md/, 'the changelog section is an asset a release has');
  assert.match(assets, /Images\/Screenshots/, 'the captures in the tree are assets');
  for (const m of assets.matchAll(/`([^`]+)`/g)) {
    const cite = m[1];
    if (/\s/.test(cite) || cite.includes('*') || cite.startsWith('owner to set')) continue;
    if (/SUMS|\.zip$|^latest/.test(cite)) continue; // a file a release writes, not one the tree holds
    const full = path.join(ROOT, cite.replace(/\//g, path.sep));
    assert.ok(fs.existsSync(full), `the plan lists ${cite}, which the tree does not hold`);
  }
});

test('the trigger is a condition, and the plan says what it waits on', () => {
  const plan = fields(read('docs/RELEASE.md'));
  const trigger = plan['date trigger'] ?? '';
  assert.ok(trigger.length > 20, 'the date trigger is a sentence, not a word');
  assert.match(trigger, /owner to set|when |once /i, 'the trigger names the condition it waits on');
});

test('the success measure is a number the owner sets, not a wish', () => {
  const plan = fields(read('docs/RELEASE.md'));
  const measure = plan['success measure'] ?? '';
  assert.match(measure, /owner to set|>= ?\d+|\b\d+\b/,
    'a success measure is a number with a comparison, or it is the owner\'s to name');
});

test('the plan states the sideload-only position it exists under', () => {
  const plan = section(read('docs/RELEASE.md'), 'Launch plan');
  assert.match(plan, /sideload-only/i, 'the plan names the position it supersedes');
  assert.match(plan, /2026-12-31/, 'the plan names the ruling that held the launch');
});

test('the rollback line points at the matrix rather than restating it', () => {
  const plan = fields(read('docs/RELEASE.md'));
  assert.match(plan.rollback ?? '', /Release matrix/, 'the rollback field names the per-platform table');
  const doc = read('docs/RELEASE.md');
  assert.ok(section(doc, 'Release matrix').length > 0, 'the table it names is on the page');
});
