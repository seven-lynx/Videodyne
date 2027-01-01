// The one temporary root a test file may build in.
//
// On this machine `TEMP` is `<repo>\.openclaw\tmp`, so `os.tmpdir()` is inside the checkout: a fixture
// made there sits inside the repository, and a test that forgets its `rmSync` adds to a directory no
// other process sweeps. This module answers with a folder that is outside every repository, private to
// this process, and removed when the process exits, so a forgotten cleanup costs one folder per run
// instead of one folder per test.
//
// The base is the first candidate `git rev-parse --show-toplevel` refuses: outside a repository is the
// property the fixtures need and the reason the path is chosen by asking git rather than by trusting
// `os.tmpdir()`. Under it the module makes ONE folder per process, and every `tempDir()` goes inside.
//
// Windows holds a handle on a directory a child process just left - a `spawnSync`, a closed database -
// so the removal retries with a short backoff instead of trusting one `rmSync`. A folder that survives
// every retry is left where it is: a test that fails on cleanup teaches nothing about the code it tests.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/** The first base outside a git repository, in the order a checkout on this machine needs. */
export function outsideRepoBase() {
  const candidates = [
    process.env.VIDEODYNE_TEMP_ROOT || '',
    'C:\\Windows\\Temp',
    tmpdir(),
    process.cwd(),
  ].filter(Boolean);
  for (const base of candidates) {
    try {
      mkdirSync(base, { recursive: true });
    } catch {
      continue;
    }
    try {
      execFileSync('git', ['-C', base, 'rev-parse', '--show-toplevel'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      continue; // inside a repository: the next base
    } catch {
      return base; // git says no repository here
    }
  }
  throw new Error('no temp base outside a git repository');
}

let root = '';

/** This process's private temp folder, made on first use and removed at exit. */
export function tempRoot() {
  if (root === '') {
    root = mkdtempSync(join(outsideRepoBase(), `videodyne-test-${process.pid}-`));
    process.on('exit', () => removeTree(root));
  }
  return root;
}

/**
 * A new directory inside this process's temp root.
 *
 * `prefix` keeps the name the caller already used, so a directory a person is looking for still reads
 * the way the test that made it named it.
 */
export function tempDir(prefix = 'case-') {
  return mkdtempSync(join(tempRoot(), prefix));
}

/** Remove `dir`, retrying a Windows handle that has not been released yet. */
export function removeTree(dir, attempts = 8) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      return true;
    } catch {
      const until = Date.now() + 25 * (attempt + 1);
      // A synchronous sleep: the only thing between the retries is a handle another process holds, so
      // there is no event loop to yield to and nothing else this process could usefully do.
      while (Date.now() < until) { /* wait */ }
    }
  }
  return false;
}
