import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// `docs/commit-log.md` is the tracked half of the commit rule the plan gate applies: a source
// commit that no record names is a change nobody can resume, so it has a row here or in its plan's
// commit log or in the master's section 7. The gate is local-only, so this file is the copy a clone
// can read - and the one a reviewer sees in the pull request. The rule is asserted here in both
// directions: a row has to be well formed, and a real source commit without one has to be reported.
//
// The suite runs on a checkout that has neither the show nor the plan set, so nothing here reads
// them. Coverage needs git history; a shallow clone has none, and that case is skipped rather than
// failed, because a test that cannot see the commits is not evidence about them. The newest commit
// is exempt: a row cannot be written before the commit exists, and the next commit's refill is
// where it lands - the same one-commit lag the gate's `--allow-head` names.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG = path.join(root, 'docs', 'commit-log.md');

// The same source list the gate uses. A commit outside it changes nothing a reader resumes from.
export const SOURCE = ['src', 'public', 'android', 'desktop', 'tools', 'docs',
  'package.json', 'Dockerfile', 'docker-compose.yml'];

const CLAIM = /^`(?:show|plan): [^`]+`$|^`?no plan: (?:local-only|release|gate-edit|fix-found|hotfix)`?$/;
const ROW = /^\|\s*`([0-9a-f]{7,40})`\s*\|\s*(\d{4}-\d\d-\d\d)\s*\|([^|]*)\|([^|]*)\|\s*$/;

/** Every row of the log as `{ sha, date, claim, what }`, in file order. */
export function parseLog(text) {
  const rows = [];
  // A checkout's working copy can carry CRLF (core.autocrlf on Windows), and a row's closing `|`
  // then sits before `\r`, which is not the whitespace `\s*$` was read as. Splitting on both keeps
  // one log one parse whether the bytes came from the file or from `git show`.
  for (const line of text.split(/\r?\n/)) {
    const m = ROW.exec(line);
    if (!m) continue;
    rows.push({ sha: m[1], date: m[2], claim: m[3].trim(), what: m[4].trim() });
  }
  return rows;
}

/** The commits no row names, matched on a prefix in either direction the way the gate matches. */
export function rowsMissing(rows, shas) {
  return shas.filter((sha) => !rows.some((row) => sha.startsWith(row.sha) || row.sha.startsWith(sha)));
}

/**
 * The commits a run has to claim. The range ends at the landed tip - `HEAD` on the base branch, the
 * merge base on a branch - and the tip's row is the one that cannot exist yet: a row can only name a
 * commit after it exists, so it lands with the next refill. The tip is exempt on both sides (#489).
 * A branch's own commits sit above the merge base and out of the range, so its squash is not claimed
 * here; the range ends on the base it lands on, not the commits it has not landed (#473).
 */
export function claimable(commits, tip) {
  if (!tip) return commits;
  return commits.filter((c) => !(tip.startsWith(c) || c.startsWith(tip)));
}

/**
 * The merge a commit sits on, if any: its parents. An empty list is a first commit, one parent
 * is an ordinary commit, two or more is a merge, which names the commits it already recorded.
 */
export function logTouchingCommits(commits, touchesLog) {
  return commits.filter((commit) => touchesLog(commit));
}

/**
 * True when a commit touches nothing but `docs/commit-log.md`: a refill, not a change. The
 * generator (`plan_log.py`, `refill_only`) skips such a commit and W5 exempts it, because a row
 * cannot name the commit that writes it - the sha does not exist until after the write. Reading
 * the touched paths keeps the exemption honest: `git diff-tree` names every path a commit moves.
 */
export function refillOnly(commit, touchedPaths) {
  const paths = touchedPaths(commit).split('\n').filter(Boolean);
  return paths.length > 0 && paths.every((p) => p === 'docs/commit-log.md');
}

function git(...args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

const text = fs.readFileSync(LOG, 'utf8');
const rows = parseLog(text);

test('every row names a commit, a date, and a claim the gate understands', () => {
  assert.ok(rows.length > 0, 'the commit log has no rows');
  const seen = new Set();
  for (const row of rows) {
    assert.match(row.sha, /^[0-9a-f]{7,40}$/, `bad sha in ${JSON.stringify(row)}`);
    assert.ok(!seen.has(row.sha), `${row.sha} has two rows`);
    seen.add(row.sha);
    assert.match(row.date, /^\d{4}-\d\d-\d\d$/, `bad date for ${row.sha}`);
    assert.match(row.claim, CLAIM, `claim for ${row.sha} is not show:, plan: or no plan: <kind>`);
    assert.ok(row.what.length > 0, `${row.sha} has no reason`);
  }
});

test('a source commit with no row is reported missing', () => {
  // The rule can fail, which is the only reason a green run means anything. The sample is a
  // synthetic row so the case is proved without a commit to make and throw away.
  const sample = parseLog('| `0123abc` | 2026-12-26 | `no plan: hotfix` | one change |');
  assert.equal(sample.length, 1);
  assert.deepEqual(rowsMissing(sample, ['0123abc']), []);
  assert.deepEqual(rowsMissing(sample, ['0123abc', '4567890']), ['4567890']);
  assert.deepEqual(rowsMissing([], ['4567890']), ['4567890']);
});

test('the newest commit in the claimed range is exempt, on the base and on a branch', () => {
  // issue #473: a feature branch's own commits are squashed into one commit that the base receives,
  // so they cannot be in the log - only the base's history can. That history ends at the landed tip,
  // whose row lands with the next refill, so it is the one commit the range may not demand (#489).
  assert.deepEqual(claimable(['c3', 'c2', 'c1'], 'c3'), ['c2', 'c1']);
  assert.deepEqual(claimable(['c3', 'c2', 'c1'], 'c4'), ['c3', 'c2', 'c1']);
});

test('every source commit since the log begins is in it, but the newest', (t) => {
  const first = rows[rows.length - 1].sha;
  // A clean clone can reach the log's first row; Actions' default one-commit fetch cannot.
  if (git('cat-file', '-e', `${first}^{commit}`) === null) {
    return t.skip(`history does not reach ${first} on this checkout`);
  }
  const head = (git('rev-parse', 'HEAD') ?? '').trim();
  const base = (git('merge-base', 'HEAD', 'origin/main') ?? '').trim();
  const branched = base !== '' && base !== head;
  // A branch keeps its own commits out of the range it is checked over, so a row is added when a PR merges
  // rather than in the commit. `first` is the oldest row this checkout can reach, and it moves forward with
  // every landed branch: a branch whose own first commit is `main`'s child leaves `first^..base` empty, which
  // is a branch nothing can be proved about rather than a wrong range. So an empty range is walked from the
  // base instead, and the rows are proved from there.
  const listed = git('log', `${first}^..${branched ? base : 'HEAD'}`, '--format=%h', '--', ...SOURCE);
  if (listed === null) return t.skip('no git history on this checkout');
  const commits = listed.split('\n').filter(Boolean);
  if (!commits.length) {
    if (!branched) return t.skip(`history reaches ${first} but nothing after it is a source commit`);
    const fromBase = (git('log', `${base}^..${base}`, '--format=%h', '--', ...SOURCE) ?? '').split('\n').filter(Boolean);
    if (!fromBase.length) {
      // the whole history this checkout holds is source commits with their rows, and the branch adds none yet
      return;
    }
  }
  const touched = (commit) => git('diff-tree', '--no-commit-id', '--name-only', '-r', commit) ?? '';
  const claimableCommits = claimable(commits, branched ? base : head).filter((c) => !refillOnly(c, touched));
  const missing = rowsMissing(rows, claimableCommits);
  assert.deepEqual(missing, [], `source commits with no row: ${missing.join(', ')}`);
});

test('a refill is exempt from a row because it writes the rows nobody can name before it exists', () => {
  // A commit whose every touched path is `docs/commit-log.md` cannot carry a row for itself: the
  // sha it would name is made by the commit that contains the row. The generator skips it and W5
  // exempts it, so the test does too - one path set proves the exemption, two prove it is narrow.
  const files = (paths) => () => paths;
  assert.equal(refillOnly('x', files('docs/commit-log.md')), true);
  assert.equal(refillOnly('x', files('docs/commit-log.md\ndocs/commit-log.md')), true);
  assert.equal(refillOnly('x', files('docs/commit-log.md\nsrc/server.js')), false);
  assert.equal(refillOnly('x', files('')), false, 'a commit that moves nothing is not a refill');
});
