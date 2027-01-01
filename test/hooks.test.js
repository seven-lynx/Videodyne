import { tempDir } from './temp-root.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// `.githooks/pre-push` is the tracked half of the commit-log rule that `test/commit-log.test.js`
// could only report after the fact: the same check, run over the commits a push is about to send,
// refusing with the sha and the row to paste. The rule is asserted here as it is used: a fixture with
// a good history passes, a real source commit with no row is refused, and the refusal names the sha
// and the row.
//
// The tip is the one commit the hook reads from its own tree instead of from the log (#550). A row
// naming the commit that carries it cannot sit in the log at that commit - the row is written into
// the same file - so before #550 every branch shipped as two commits and every squash merge landed
// with no row. The hook now asks what the log says *at* each commit it is sending: the tip carries
// its row in its own tree, every other commit carries it in the log below it. A tip with no row is
// still refused, because the row can be written before the push.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(root, '.githooks', 'pre-push');
const CHECK = path.join(root, 'tools', 'commit-log-check.mjs');

/**
 * A throwaway repository, its git identity local so the machine's config is never read. It is made
 * under the OS temp root, not `tempDir()`: that path sits inside this checkout on this machine, and
 * a repository nested in one inherits its `origin/main` and its history. Outside any repository, the
 * fixture's own commits are the only ones a range can see.
 */
function fixture() {
  const outside = process.platform === 'win32' ? 'C:\\Windows\\Temp' : '/tmp';
  const dir = fs.mkdtempSync(path.join(fs.existsSync(outside) ? outside : tempDir(), 'commit-log-hook-'));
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

/**
 * The short form of `rev`, as `docs/commit-log.md` writes it: the key every row carries is seven
 * characters, and the hook matches a row against the commit it names on that prefix. Reading it back
 * from git rather than slicing the full sha is the point: the fixture's rows are built from the sha
 * `commit()` returned, so a row always names a commit that exists.
 */
const short = ({ git }, rev = 'HEAD') => git('rev-parse', '--short', rev).trim();

/** A row for `sha`, in the log's shape: a seven-character key, the date, the claim, the subject. */
const row = (sha, claim, what = 'one change') =>
  `| \`${sha}\` | 2026-12-30 | \`${claim}\` | ${what} |\n`;

const HEADER = '# Commit log\n\n| Commit | Date | Claim | What |\n|---|---|---|---|\n';

/**
 * Add `text` as the newest row of the fixture's log. Rows are newest-first, so a new row goes
 * directly below the header and above the ones already written; the *last* row is the floor, and
 * appending would make every new row the floor instead of the newest commit.
 */
function pushRow({ dir }, text) {
  const log = path.join(dir, 'docs', 'commit-log.md');
  fs.writeFileSync(log, fs.readFileSync(log, 'utf8').replace(HEADER, HEADER + text));
}

/**
 * Seed `docs/commit-log.md` with `floor` as its only row, so the range the hook cuts begins at that
 * commit and everything above it is checked.
 *
 * `floor` has to be a real commit of the scratch repository: it is the log's last row and therefore
 * the floor the range is cut at, so an invented sha is a floor no commit in the tree is - which is
 * the whole history again, not the fixture the test meant to build.
 */
function seedLog(fx, floor, claim = 'no plan: hotfix') {
  fs.writeFileSync(path.join(fx.dir, 'docs', 'commit-log.md'), HEADER + row(floor, claim, 'the floor'));
}

/**
 * A source commit whose own tree carries the log row for itself, and its full sha.
 *
 * #550 is the case this file exists for: a row naming the commit that carries it cannot sit in the
 * log *at* that commit, because the row is written into the same file the commit takes. The row
 * therefore names the subject and a claim, and the hook reads the tip's own tree to find it - a
 * branch is one commit, not two. `claim` is the column's own form, never a placeholder.
 *
 * The sha of a commit is made by the commit that writes it, so the row cannot name it and stay
 * inside it: an amend that fixes the row moves the sha again. The hook matches a self-carried row
 * on the subject instead (#550), so the fixture writes the row with the subject and a real short
 * sha read back from the commit, then amends so the tree carries it.
 */
function commitWithOwnRow(fx, file, message, claim = 'no plan: fix-found') {
  fs.writeFileSync(path.join(fx.dir, 'src', file), `${file}\n`);
  // The commit lands first so its sha exists; the row is then written with that sha and the
  // subject, and the amend makes the row part of the commit. The amend moves the sha, which is why
  // the hook reads a self-carried row by subject - the sha a row could write is never its own.
  fx.git('add', '-A');
  fx.git('commit', '-q', '-m', message);
  pushRow(fx, row(short(fx), claim, message));
  fx.git('add', '-A');
  fx.git('commit', '-q', '--amend', '--no-edit');
  return fx.git('rev-parse', 'HEAD').trim();
}

function run({ dir }, head = '', extra = {}) {
  // The copy in the fixture is the one that runs, and it names its own tree. `COMMIT_LOG_HEAD`
  // is the revision the check reads the log at, the way a push hands the hook the tip it sends.
  const env = { ...process.env, COMMIT_LOG_ROOT: dir, ...extra };
  if (head) env.COMMIT_LOG_HEAD = head;
  return spawnSync('node', ['tools/commit-log-check.mjs'],
    { cwd: dir, encoding: 'utf8', env });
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
    seedLog(fx, short(fx, first));
    pushRow(fx, row(short(fx, second), 'no plan: hotfix', 'second'));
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
    seedLog(fx, short(fx, first));
    const result = run(fx);
    assert.equal(result.status, 1, `expected refuse, got status ${result.status}:\n${result.stdout}`);
    assert.ok(result.stderr.includes(missing.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
    // The fixture seeds no record, so no `done` names the sha: the claim is the kind every refusal
    // falls back to, not a placeholder the log would reject.
    assert.ok(result.stderr.includes(`\`${missing.slice(0, 7)}\` | `),
      `the row is not a row of the log:\n${result.stderr}`);
    assert.match(result.stderr, /\| `no plan: fix-found` \|/, 'the claim is not a pasteable kind');
    assert.ok(!result.stderr.includes('show: <?>'), 'an unlanded sha must not print a placeholder claim');
    assert.ok(result.stderr.includes('a change with no row'), 'the row does not carry the subject');
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a sha a landed step names is printed with that step as its claim', (t) => {
  // The other half of the column: when the record does name the commit, the row carries the step and
  // needs no edit. `RUNDOWN_ROOT` is the name every rundown verb takes, so a fixture can seed one.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    const missing = commit(fx, 'b.js', 'a change a step landed');
    seedLog(fx, short(fx, first));
    fs.mkdirSync(path.join(fx.dir, '.rundown'), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, '.rundown', 'events.jsonl'),
      `${JSON.stringify({ kind: 'done', id: '200-fixture/01-the-step', evidence: { landed: missing } })}\n`);
    const result = run(fx, '', { RUNDOWN_ROOT: fx.dir });
    assert.equal(result.status, 1, `expected refuse, got status ${result.status}:\n${result.stdout}`);
    assert.match(result.stderr, /\| `show: 200-fixture\/01-the-step` \|/,
      `the record's step is not the claim:\n${result.stderr}`);
    assert.ok(!result.stderr.includes('no plan: fix-found'),
      'a sha the record names must not fall back to a kind');
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a tip with no row is refused: the row can be written before the push', (t) => {
  // #550 opened a door for the tip, not a hole. A tip whose tree carries no row for itself is the
  // one commit a person can still fix before it is sent, so it is refused like any other.
  const fx = fixture();
  try {
    const base = commit(fx, 'a.js', 'base');
    seedLog(fx, short(fx, base));
    const tip = commit(fx, 'b.js', 'the newest commit, no row yet');
    const result = run(fx);
    assert.equal(result.status, 1, `the tip must be refused:\n${result.stdout}`);
    assert.ok(result.stderr.includes(tip.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a tip that carries its own row in its own tree is allowed (#550)', (t) => {
  // The row naming a commit cannot sit in the log *at* that commit, because the row is written into
  // the same file the commit takes. So the hook reads the tip's log from the tip's own tree: the row
  // and the change are one commit, and a branch no longer ships as two.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    seedLog(fx, short(fx, first));
    const tip = commitWithOwnRow(fx, 'b.js', 'a change that carries its row');
    const result = run(fx);
    assert.equal(result.status, 0, `the tip's own row must be read:\n${result.stderr}`);
    assert.match(result.stdout, /every one has a row/);
    // The row is in the commit, not below it: the log at the parent does not carry it.
    let atParent = '';
    try { atParent = fx.git('show', `${tip}^:docs/commit-log.md`); } catch { atParent = ''; }
    assert.ok(!atParent.includes('a change that carries its row'),
      'the fixture must not have the row before the tip');
    const atTip = fx.git('show', `${tip}:docs/commit-log.md`);
    assert.ok(atTip.includes('a change that carries its row'), 'the fixture must carry the row in the tip');
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a row written below the tip still claims it, and a refill above it does not unclaim it', (t) => {
  // The two shapes the repository already uses: a row in a later commit, and a refill on top. The
  // hook reads the log at the tip, so both are found where they sit.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    seedLog(fx, short(fx, first));
    const change = commit(fx, 'b.js', 'the change');
    pushRow(fx, row(short(fx, change), 'no plan: fix-found'));
    // A second source commit above the row, then the refill that records it.
    const second = commit(fx, 'c.js', 'a second change');
    pushRow(fx, row(short(fx, second), 'no plan: fix-found'));
    refill(fx, 'the rows');
    const result = run(fx);
    assert.equal(result.status, 0, `rows below the tip must claim it:\n${result.stderr}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test('a middle commit with no row is refused even when the tip carries its own (#550)', (t) => {
  // The door is the tip only. A commit behind it is read against the log below the tip, where its
  // row belongs, so the rule every source commit has a row is unchanged.
  const fx = fixture();
  try {
    const first = commit(fx, 'a.js', 'first');
    seedLog(fx, short(fx, first));
    const middle = commit(fx, 'b.js', 'a middle commit with no row');
    commitWithOwnRow(fx, 'c.js', 'the tip, which does carry its row');
    const result = run(fx);
    assert.equal(result.status, 1, `the middle commit must be refused:\n${result.stdout}`);
    assert.ok(result.stderr.includes(middle.slice(0, 7)), `the sha is not named:\n${result.stderr}`);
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
    seedLog(fx, short(fx, first));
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
    seedLog(fx, short(fx, first));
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
