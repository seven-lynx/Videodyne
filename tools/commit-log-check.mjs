#!/usr/bin/env node
// The commit-log rule, run before a push instead of after it.
//
// `test/commit-log.test.js` already reports a source commit no row names, but it runs in the suite
// after the commit exists: by then the row is a follow-up commit, and a rule that lives only in prose
// and a later test is a rule that loses. This is the same check with the same range, run by the
// tracked pre-push hook (`.githooks/pre-push`) over the commits it is about to send, so a history
// with a source commit and no row is refused while it is still local.
//
// It prints the missing sha and the row to paste into `docs/commit-log.md`: the claim and the
// subject are read from the commit, the only field a person decides is the claim's own segment or
// kind. Rows are matched on a prefix in either direction, exactly as the test and the gate do.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Imported, not copied: one definition of the range, the source list and the row shape. The suite
// imports this module in turn, so the copy and the check cannot drift without a red test.
import { parseLog, rowsMissing, claimable, refillOnly, SOURCE } from '../test/commit-log.test.js';

// The tree is the one this script lives in, never the one git discovers by walking up: the suite runs
// it from a throwaway repository, and a walk would find the enclosing checkout and check its commits
// instead of the fixture's. The hook passes the same root, so both spellings agree.
const root = process.env.COMMIT_LOG_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG = path.join(root, 'docs', 'commit-log.md');
// The source list is the suite's too: a path added to one has to be added to the other, and importing
// it makes forgetting impossible - here the list was local and the import silently left it empty.

function git(...args) {
  try {
    // `-C root` for the same reason: cwd alone is not enough when the caller sits inside another
    // repository - git then reads that one's index and config, and answers about the wrong tree.
    return execFileSync('git', ['-C', root, ...args],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const logText = fs.readFileSync(LOG, 'utf8');
const rows = parseLog(logText);

if (rows.length === 0) {
  console.error('commit-log: docs/commit-log.md has no rows, so no sha can be checked against it');
  process.exit(1);
}
const first = rows[rows.length - 1].sha;

const tip = git('rev-parse', '--verify', '--quiet', 'HEAD');
if (!tip) {
  console.error('commit-log: HEAD does not resolve, so no range can be checked');
  process.exit(1);
}

// A clean clone can reach the log's first row; one that cannot is not evidence about these commits.
if (git('cat-file', '-e', `${first}^{commit}`) === null) {
  console.log(`commit-log: history does not reach ${first} on this checkout, nothing to check`);
  process.exit(0);
}

// What is being sent: the history to the tip, minus everything below the log's floor, minus the
// remote base's history when there is one - a branch's own commits are what it sends. No caret
// ranges: a caret on the root commit fails with "unknown revision" in git 2.54 on Windows, and the
// floor can be the root. The sets are subtracted from a plain list instead, which has one sha a line.
const sourceCommits = () => {
  const listed = git('log', '--format=%H', '--', ...SOURCE);
  return listed === null ? null : listed.split('\n').filter(Boolean);
};
const ancestorsOf = (rev) => new Set((git('rev-list', rev) ?? '').split('\n').filter(Boolean));
const every = sourceCommits();
if (every === null) {
  console.error('commit-log: git could not list the history, so no range was checked');
  process.exit(1);
}
const skip = ancestorsOf(first);
const baseRef = git('rev-parse', '--verify', '--quiet', 'origin/main');
if (baseRef) {
  const base = git('merge-base', 'HEAD', baseRef);
  if (base === null) {
    console.error('commit-log: git could not find the merge base, so no range was checked');
    process.exit(1);
  }
  if (base !== tip) for (const sha of ancestorsOf(base)) skip.add(sha);
}
const commits = every.filter((sha) => !skip.has(sha));
const touched = (commit) => git('diff-tree', '--no-commit-id', '--name-only', '-r', commit) ?? '';
// A pre-push hook is not the base branch: every commit it is sending needs its row, including the
// one at the end, because the row can be written before the push. A refill is the one exemption.
const targets = commits.filter((c) => !refillOnly(c, touched));
const missing = rowsMissing(rows, targets);
if (process.env.COMMIT_LOG_DEBUG) {
  console.error(`debug commits=${commits.length} targets=${JSON.stringify(targets.map((c) => c.slice(0, 7)))} missing=${JSON.stringify(missing.map((c) => c.slice(0, 7)))}`);
  console.error(`debug branches: commits=${JSON.stringify(commits.map((c) => c.slice(0, 7)))} refill=${JSON.stringify(commits.map((c) => refillOnly(c, touched)))} touched=${JSON.stringify(commits.map((c) => touched(c)))}`);
}

if (missing.length === 0) {
  console.log(`commit-log: ${targets.length} source commit(s) checked, every one has a row`);
  process.exit(0);
}

console.error(`commit-log: ${missing.length} source commit(s) have no row in docs/commit-log.md.`);
console.error('The row is written before the push, not after it. Paste one per commit, then push again:');
for (const sha of missing) {
  const short = git('rev-parse', '--short', sha) ?? sha.slice(0, 7);
  const date = git('log', '-1', '--format=%cs', sha) ?? '';
  const subject = (git('log', '-1', '--format=%s', sha) ?? '').replace(/\|/g, '\\|');
  console.error('');
  console.error(`| \`${short}\` | ${date} | \`show: <segment>/<step>\` | ${subject} |`);
}
console.error('');
console.error('Claim is `show: <segment>/<step>`, `plan: <key>`, or `no plan: <kind>` - see docs/commit-log.md.');
process.exit(1);
