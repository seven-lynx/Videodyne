// Process-tree control and the server's log file. Signalling the server alone is not enough: on
// Linux one ffmpeg outlived the app in the 2026-11-22 spike (finding 5.4), and an orphaned encoder
// keeps a core busy and holds the GPU device. Quitting therefore kills the whole tree.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 1024 * 1024;
const KEEP_LINES = 400;

/** `taskkill` needs the tree flag; a plain kill leaves the encoders behind on Windows. */
const killArgs = (pid) => ['/pid', String(pid), '/T', '/F'];

/**
 * End the server and everything it started. Resolves true when something was signalled.
 * `signal` and `spawnImpl` are injectable so test/ can prove both branches without touching a real
 * process group.
 */
function killTree(child, o = {}) {
  const platform = o.platform ?? process.platform;
  const spawnImpl = o.spawnImpl ?? spawn;
  const signal = o.signal ?? ((pid, sig) => process.kill(pid, sig));
  const grace = o.grace ?? 5000;
  if (!child || !child.pid) return Promise.resolve(false);
  if (child.exitCode !== null && child.exitCode !== undefined) return Promise.resolve(false);

  if (platform === 'win32') {
    return new Promise((resolve) => {
      const p = spawnImpl('taskkill', killArgs(child.pid), { windowsHide: true, stdio: 'ignore' });
      p.once('error', () => resolve(false));
      p.once('exit', () => resolve(true));
    });
  }
  // POSIX: the child was spawned detached, so -pid is its process group and includes every ffmpeg
  return new Promise((resolve) => {
    try { signal(-child.pid, 'SIGTERM'); } catch { return resolve(false); }
    const hard = setTimeout(() => { try { signal(-child.pid, 'SIGKILL'); } catch { /* already gone */ } resolve(true); }, grace);
    if (typeof child.once === 'function') {
      child.once('exit', () => { clearTimeout(hard); resolve(true); });
    }
  });
}

/**
 * An append-only log beside the profile, trimmed by size rather than by date: a diagnostics screen
 * and a crash dialog both read the tail, and neither should need a log viewer.
 */
function createLog(file) {
  let ready = false;
  const open = () => {
    if (ready) return;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); ready = true; } catch { /* read-only profile */ }
  };
  function trim() {
    try {
      if (fs.statSync(file).size <= MAX_BYTES) return;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      fs.writeFileSync(file, lines.slice(-KEEP_LINES).join('\n'));
    } catch { /* no file yet, or no permission: the log is a convenience, never a requirement */ }
  }
  return {
    file,
    write(line) { open(); try { fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`); } catch { /* never fatal */ } },
    tail(n = 20) {
      try { return fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(-n).join('\n'); } catch { return ''; }
    },
    trim,
  };
}

module.exports = { MAX_BYTES, KEEP_LINES, killArgs, killTree, createLog };
