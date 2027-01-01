// The row the pre-push hook prints, and the claim in it.
//
// `.githooks/pre-push` refuses a push that carries a source commit with no row, and it hands the person
// the row to paste. That row read `` `show: <segment>/<step>` `` - a placeholder where a claim belongs -
// and a person pasted it verbatim, so the log carried a literal `<segment>/<step>` against a sha. A
// refused tag push on the 0.8.0 release hit it, and the printed line looked as if the claim were
// already written.
//
// The claim is readable: a `done` event records the sha it landed as, and the step's id is the claim.
// So the printed row carries the real `show: <segment>/<step>` when a landed step answers the sha, and
// when none does it prints `no plan: fix-found` with the one command that finds the step - every row it
// prints is a row the log accepts, and never a guessed id.
//
// These cases run the script itself against a throwaway repository and a throwaway event log, because
// the line it prints is the contract: the log directory is `RUNDOWN_ROOT`, and the tree is
// `COMMIT_LOG_ROOT`, so neither a checkout's history nor a checkout's record is read.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(root, 'tools', 'commit-log-check.mjs');

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
  env: { ...process.env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example' },
});

/** A repository with a log floor, an `origin/main`, and one source commit on a branch. */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-log-hook-'));
  git(dir, 'init', '--quiet', '--initial-branch=main');
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  // The log's first row is the floor: history below it is not checked. Its sha has to exist, so the
  // floor is written into the first commit and the row is filled in after it.
  fs.writeFileSync(path.join(dir, 'docs', 'commit-log.md'), '# The commit log\n\n| sha | date | claim | what |\n|---|---|---|---|\n');
  fs.writeFileSync(path.join(dir, 'src', 'seed.js'), 'export const seed = 1;\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'the floor');
  const floor = git(dir, 'rev-parse', 'HEAD').trim();
  const date = git(dir, 'log', '-1', '--format=%cs').trim();
  fs.appendFileSync(path.join(dir, 'docs', 'commit-log.md'), `| \`${floor}\` | ${date} | \`no plan: local-only\` | the floor |\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'the floor row');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '--quiet', '-b', 'work');
  fs.writeFileSync(path.join(dir, 'src', 'feature.js'), 'export const feature = 1;\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'the change that needs a row');
  const sha = git(dir, 'rev-parse', 'HEAD').trim();
  // The log's floor is the commit whose ancestors are skipped; the row commit is not an ancestor of
  // the source commit's parents in a way that matters, so the range is the one the hook takes.
  git(dir, 'update-ref', 'refs/remotes/origin/main', floor);
  return { dir, sha };
}

/** A `.rundown/` in the fixture tree holding one event log; the hook reads it from the root it checks. */
function rundown(dir, events) {
  fs.mkdirSync(path.join(dir, '.rundown'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.rundown', 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return { ...process.env, COMMIT_LOG_ROOT: dir, RUNDOWN_ROOT: dir };
}

const done = (id, landed) => ({
  v: 1,
  at: '2026-12-30T00:00:00.000Z',
  kind: 'done',
  id,
  evidence: { cmd: 'node --test test/x.test.js', exit: 0, tail: 'pass 1', landed },
  actor: 'rundown',
});

function run(env) {
  try {
    const out = execFileSync(process.execPath, [HOOK], { cwd: env.COMMIT_LOG_ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, stdout: out, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

test('a landed step names the row, and the row is a claim a person can paste', () => {
  const { dir, sha } = fixture();
  const env = rundown(dir, [done('158-roku-key-lag/12-the-rows-paint-fits-the-press', sha)]);
  const result = run(env);
  assert.equal(result.code, 1, 'the fixture commit has no row, so the hook has to refuse');
  assert.match(result.stderr, new RegExp(`\\| \`${sha.slice(0, 7)}\` \\| \\d{4}-\\d\\d-\\d\\d \\| \`show: 158-roku-key-lag/12-the-rows-paint-fits-the-press\` \\| the change that needs a row \\|`),
    'the printed row does not carry the step that landed the sha');
  assert.doesNotMatch(result.stderr, /<segment>|<step>/, 'the printed row still carries the placeholder');
});

test('a sha no landed step claims prints a pasteable kind, and says how to find the step', () => {
  const { dir } = fixture();
  const env = rundown(dir, [done('158-roku-key-lag/01-another-step', '0'.repeat(40))]);
  const result = run(env);
  assert.equal(result.code, 1, 'the fixture commit has no row, so the hook has to refuse');
  assert.doesNotMatch(result.stderr, /<segment>|<step>|<\?>/, 'the printed row carries a placeholder claim');
  assert.match(result.stderr, /`no plan: fix-found`/, 'a row no landed step answers is not a pasteable kind');
  assert.match(result.stderr, /rundown status/, 'the line does not say how to find the step');
});

test('a record with no events still prints a row the log accepts', () => {
  // No record at all: the hook still refuses the push, and the row it prints is the fallback kind, not
  // a step id invented from nothing.
  const { dir } = fixture();
  const result = run({ ...process.env, COMMIT_LOG_ROOT: dir, RUNDOWN_ROOT: path.join(dir, 'no-record') });
  assert.equal(result.code, 1);
  assert.doesNotMatch(result.stderr, /<segment>|<step>|<\?>/);
  assert.match(result.stderr, /`no plan: fix-found`/);
});
