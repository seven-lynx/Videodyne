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
//
// The log is read *at* each commit being sent, not once from the working tree (#550). A row naming
// the commit that carries it cannot sit in the log below that commit, because the row is written
// into the same file; reading each commit's tree is what lets one commit hold its own row, so a
// branch is one commit instead of two. Every other commit is still read against the log at the tip,
// and the tip against its own tree, so a commit behind the tip still needs its row below the push.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Imported, not copied: one definition of the range, the source list and the row shape. The suite
// imports this module in turn, so the copy and the check cannot drift without a red test.
// Not `rowsMissing` from the suite: it answers with the sha it was handed, which is a full sha when
// this script passes one - the refusal then printed a 40-character key where the log wants seven.
import { parseLog, claimable, refillOnly, SOURCE } from '../test/commit-log.test.js';

/**
 * The shas of `commits` that no row of `rows` names, as their short form.
 *
 * A row matches a commit when either sha is a prefix of the other, the way the suite and the gate
 * match. A full sha is asked against a seven-character row prefix, so the answer is the short sha:
 * the row this prints has to be the row a person pastes, not a key twice the log's width.
 */
function unmatched(rows, commits) {
  return commits
    .filter((sha) => !rows.some((row) => sha.startsWith(row.sha) || row.sha.startsWith(sha)))
    .map((sha) => git('rev-parse', '--short', sha) ?? sha.slice(0, 7));
}

// The tree is the one this script lives in, never the one git discovers by walking up: the suite runs
// it from a throwaway repository, and a walk would find the enclosing checkout and check its commits
// instead of the fixture's. The hook passes the same root, so both spellings agree.
const root = process.env.COMMIT_LOG_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG = path.join(root, 'docs', 'commit-log.md');
const LOG_PATH = 'docs/commit-log.md';
// `RUNDOWN_ROOT` is the tree a record is read from, the same name every rundown verb takes, so the
// hook reads the record of the checkout it is checking and a test reads a fixture's.
const SHOW = process.env.RUNDOWN_ROOT || root;
// The source list is the suite's too: a path added to one has to be added to the other, and importing
// it makes forgetting impossible - here the list was local and the import silently left it empty.

/**
 * The step each sha landed as: `{ [landed]: id }`, from the record's `done` events.
 *
 * A `done` event carries `evidence.landed`, the commit the step was recorded as landed by, and the
 * event's id is the claim. The last `done` for a step wins, as the fold's does, and a row is matched
 * on a prefix in either direction - the record may hold a full sha where a row holds seven characters.
 * A record that cannot be read is no record, not a guess: the claim is the fallback kind then.
 */
function landedSteps() {
  const file = path.join(SHOW, '.rundown', 'events.jsonl');
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const answers = [];
  const last = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.kind !== 'done' || typeof event.id !== 'string') continue;
    last.set(event.id, event);
  }
  for (const [id, event] of last) {
    const sha = event.evidence?.landed;
    if (typeof sha === 'string' && sha !== '') answers.push({ id, sha });
  }
  return answers;
}

/**
 * The claim a person pastes for this sha: the step that landed it, or the fallback kind.
 *
 * Either answer is a form `docs/commit-log.md` accepts, because the row is printed to be pasted and a
 * placeholder pasted verbatim is a row that reads as if the claim were already written. On a checkout
 * with no record - and in the fixture - no `done` names the sha, and the answer is `no plan: fix-found`,
 * the kind for a defect met mid-task that carries no plan. The note is the reason to edit that kind,
 * never a reason to print a claim nobody can paste.
 */
function claimFor(sha, answers) {
  const step = answers.find((answer) => answer.sha.startsWith(sha) || sha.startsWith(answer.sha));
  if (step) return { claim: `show: ${step.id}`, note: '' };
  return {
    claim: 'no plan: fix-found',
    note: 'no landed step names this sha, so the claim is the `fix-found` kind - name the step instead when'
      + ' `rundown status` (or `rundown log --json`) folds one, or another `no plan` kind when one fits better',
  };
}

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

// The tip is the commit every commit below it is read against. A push hands the hook the ref it
// sends; with none named the tip is `HEAD`.
const headRef = process.env.COMMIT_LOG_HEAD || '';
const tip = git('rev-parse', '--verify', '--quiet', headRef || 'HEAD');
if (!tip) {
  console.error('commit-log: HEAD does not resolve, so no range can be checked');
  process.exit(1);
}

/**
 * The log as one commit's tree carries it, parsed. A commit whose tree has no log, or one git
 * cannot read, answers `null` and that commit is checked against the log in hand - an unread file
 * is not a claim.
 */
const logAt = (rev) => {
  // Not through `git()`, which trims: a blob ends with a newline, and trimming it drops the last
  // row's closing `|`, so the file's last row would silently stop being a row.
  let text;
  try {
    text = execFileSync('git', ['-C', root, 'show', `${rev}:${LOG_PATH}`],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  const at = parseLog(text);
  return at.length > 0 ? { text, rows: at } : null;
};

// A clean clone can reach the log's floor; one that cannot is not evidence about these commits. A
// floor no commit in this tree is (a log whose newest row names a commit this checkout does not
// have) is not a shallow clone, it is a floor that claims nothing yet: the floor then sits at the
// tip, so the whole history a push sends is checked.
// The log as the tip's own tree carries it, read once here: it is both the floor a one-commit fetch
// can still reach and the rows the tip is checked against.
const tipLog = logAt(tip);
const floorReachable = git('cat-file', '-e', `${first}^{commit}`) !== null;
if (!floorReachable && tipLog === null) {
  console.log(`commit-log: history does not reach ${first} on this checkout, nothing to check`);
  process.exit(0);
}

// What is being sent: the history to the tip, minus everything below the log's floor, minus the
// remote base's history when there is one - a branch's own commits are what it sends. No caret
// ranges: a caret on the root commit fails with "unknown revision" in git 2.54 on Windows, and the
// floor can be the root. The sets are subtracted from a plain list instead, which has one sha a line.
const sourceCommits = () => {
  const listed = git('log', '--format=%H', tip, '--', ...SOURCE);
  return listed === null ? null : listed.split('\n').filter(Boolean);
};
const ancestorsOf = (rev) => new Set((git('rev-list', rev) ?? '').split('\n').filter(Boolean));
const every = sourceCommits();
if (every === null) {
  console.error('commit-log: git could not list the history, so no range was checked');
  process.exit(1);
}
// With no reachable floor the whole history a push sends is the range, so nothing below it is cut:
// an empty skip set, never an ancestor list of the tip, which would cut every commit on a branch
// that has no remote base in the fixture.
const skip = floorReachable ? ancestorsOf(first) : new Set();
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
// The log a commit is read against is the one its own tree carries when it is the tip - the only
// commit whose row cannot sit below it - and the tip's otherwise, because a row is written after the
// commit it names, never before. A refill is exempt on its own diff either way.
// The tip's own tree is where its row is, so its rows are the log at the tip. Coverage in the
// repository starts well below the tip, and the range below is cut at the *floor*, so the tip's
// tree never sets where checking begins: a floor read from it is the tip's newest row, not the
// commit coverage begins at.
const tipRows = tipLog === null ? rows : tipLog.rows;
const targets = commits.filter((c) => !refillOnly(c, touched));
const below = unmatched(rows, targets.filter((c) => c !== tip));
// The tip is the one commit whose row cannot name it: the sha is made by the commit that writes the
// row, so a self-carried row can only name the work. A row names the tip when its key is a prefix of
// the tip's sha - the ordinary shape - or when its subject is the tip's subject, which is how one
// commit carries its own row (#550). A subject alone names nobody else: the key still has to match
// for every commit behind the tip, so the door is the tip only.
const tipSubject = (git('log', '-1', '--format=%s', tip) ?? '').trim();
const atTip = targets.filter((c) => c === tip).filter((sha) => !tipRows.some((row) =>
  sha.startsWith(row.sha) || row.sha.startsWith(sha) || (tipSubject !== '' && row.what === tipSubject)))
  .map((sha) => git('rev-parse', '--short', sha) ?? sha.slice(0, 7));
const missing = [...below, ...atTip];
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
const answers = landedSteps();
const notes = [];
for (const sha of missing) {
  const short = git('rev-parse', '--short', sha) ?? sha.slice(0, 7);
  const date = git('log', '-1', '--format=%cs', sha) ?? '';
  const subject = (git('log', '-1', '--format=%s', sha) ?? '').replace(/\|/g, '\\|');
  // The claim is read from the record, and the fallback when none names the sha is a kind the log
  // accepts: every printed row is one a person can paste as it stands.
  const { claim, note } = claimFor(sha, answers);
  if (note) notes.push(note);
  console.error('');
  console.error(`| \`${short}\` | ${date} | \`${claim}\` | ${subject} |`);
}
console.error('');
if (notes.length > 0) console.error(`note: ${notes[0]}`);
console.error('The claim column takes a show step, a plan key, or a `no plan` kind - docs/commit-log.md has the three forms.');
process.exit(1);
