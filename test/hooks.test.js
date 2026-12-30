import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// `.githooks/pre-push` is the tracked half of the commit-log rule that `test/commit-log.test.js`
// could only report after the fact: the same check, run over the commits a push is about to send,
// refusing with the sha and the row to paste. A pre-push hook is not the base branch, so it exempts
// nothing at the end - the row can be written before the push, and that is the whole point. The rule
// is asserted here as it is used: a fixture with a good history passes, a real source commit with no
// row is refused, and the refusal names the sha and the row.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(root, '.githooks', 'pre-push');
const CHECK = path.join(root, 'tools', 'commit-log-check.mjs');

/**
 * A throwaway repository, its git identity local so the machine's config is never read. It is made
 * under the OS temp root, not `os.tmpdir()`: that path sits inside this checkout on this machine, and
 * a repository nested in one inherits its `origin/main` and its history. Outside any repository, the
 * fixture's own commits are the only ones a range can see.
 */
function fixture() {
  const outside = process.platform === 'win32' ? 'C:\\Windows\\Temp' : '/tmp';
  const dir = fs.mkdtempSync(path.join(fs.existsSync(outside) ? outside : os.tmpdir(), 'commit-log-hook-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args],
      { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'test'));
  fs.copyFileSync(CHECK, path.join(dir, 'tools', 'commit-log-check.mjs'));
  // The check imports the range's definitions from the suite's own file, so the fixture carries it.
  fs.copyFileSync(path.join(root, 'test', 'commit-log.test.js'),
    path.join(dir, 'test', 'commit-log.test.js'));
  return { dir, git };
}

/** A commit of `src/<file>.js` carrying `message`, and its full sha. */
function commit({ git, dir }, file, message) {
  fs.writeFileSync(path.join(dir, 'src', file), `${file}\n`);
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD').trim();
}

/** A commit of `docs/commit-log.md` and nothing else: a refill, which needs no row for itself. */
function refill({ git, dir }, message) {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD').trim();
}

const row = (sha, claim, what = 'one change') =>
  `| \`${sha.slice(0, 7)}\` | 2026-12-30 | \`${claim}\` | ${what} |\n`;

/** Write a log whose only row is `sha`, which also sets the coverage floor. */
function seedLog({ dir }, sha, claim = 'no plan: hotfix') {
  fs.writeFileSync(path.join(dir, 'docs', 'commit-log.md'),
    `# Commit log\n\n| Commit | Date | Claim | What |\n|---|---|---|---|\n${row(sha, claim)}`);
}

function run({ dir }) {
  // The copy in the fixture is the one that runs, and it names its own tree.
  return spawnSync('node', ['tools/commit-log-check.mjs'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, COMMIT_LOG_ROOT: dir } });
}

test('the hook is a sh script that runs the check and nothing else', () => {
  const text = fs.readFileSync(HOOK, 'utf8');
  assert.match(text, /^#!\/bin\/sh\n/, 'the hook needs its shebang');
  assert.match(text, /exec node "\$root\/tools\/commit-log-check\.mjs"/,
    'the hook must exec the check so its exit code is the hook\'s');
});

test('a history where every source commit has a row is allowed', (t) => {
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    const second = commit(fx, 'b.js', 'second');
    seedLog(fx, first);
    fs.appendFileSync(path.join(fx.dir, 'docs', 'commit-log.md'), row(second, 'no plan: hotfix', 'second'));
    refill(fx, 'the rows');
    const result = run(fx);
    assert.equal(result.status, 0, `expected allow, got:\n${result.stderr}`);
    assert.match(result.stdout, /every one has a row/);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a source commit with no row is refused, and the refusal names the sha and the row to paste', (t) => {
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    const missing = commit(fx, 'b.js', 'a change with no row');
    seedLog(fx, first);
    const result = run(fx);
    assert.equal(result.status, 1, `expected refuse, got status ${result.status}:\n${result.stdout}`);
    assert.ok(result.stderr.includes(missing.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
    assert.ok(result.stderr.includes(`\`${missing.slice(0, 7)}\` | 2026`), 'the row to paste is not printed');
    assert.ok(result.stderr.includes('a change with no row'), 'the row does not carry the subject');
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('the newest source commit is refused too: the row can be written before the push', (t) => {
  // The suite exempts the tip because it runs after the commit exists. The hook runs before the push,
  // so an unclaimed commit at the end is exactly the one a person can still fix. A hook that exempted
  // it would pass every clean push and refuse nothing anyone could act on.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    const tip = commit(fx, 'b.js', 'the newest commit, no row yet');
    seedLog(fx, first);
    const result = run(fx);
    assert.equal(result.status, 1, `the tip must be refused:\n${result.stdout}`);
    assert.ok(result.stderr.includes(tip.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a source commit well above the floor is checked, not dropped by the range', (t) => {
  // A range that lists nothing passes every rule: a full sha exclusion in place of an ancestor range
  // listed 0 commits and allowed a push that had no row. The gap here is the evidence it can fail.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    for (let i = 0; i < 5; i += 1) commit(fx, `fill${i}.js`, `fill ${i}`);
    const missing = commit(fx, 'b.js', 'a change with no row');
    seedLog(fx, first);
    const result = run(fx);
    assert.equal(result.status, 1, `expected refuse, got status ${result.status}:\n${result.stdout}`);
    assert.ok(result.stderr.includes(missing.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a commit touching only the log is a refill and needs no row', (t) => {
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    seedLog(fx, first);
    const rowsCommit = refill(fx, 'the rows');
    // The refill is a candidate - past the floor and in the history - so only the exemption spares it.
    const listed = fx.git('log', '--format=%s', 'HEAD', '--', 'docs')
      .split('\n').map((s) => s.trim()).filter(Boolean);
    assert.ok(listed.includes('the rows'), `the refill is not in the history:\n${listed.join('\n')}`);
    const result = run(fx);
    assert.equal(result.status, 0, `a refill must be exempt:\n${result.stderr}`);
    assert.ok(rowsCommit.length === 40);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});
