// The embedded server: the window can carry Videodyne itself instead of pointing at another machine.
// The child is a plain Node runtime running src/server.js unchanged - the shape the 2026-11-22 spike
// measured as working. `ELECTRON_RUN_AS_NODE` must NOT be set: Electron 33's own Node is 20.18.3 and
// cannot open `node:sqlite` (src/db.js:8). This file requires no `electron`, so test/ can drive every
// rule in it with a fake spawn, a fake clock and a fake port probe - the suite binds no ports.
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const DEFAULT_PORT = 8420;
const HEALTH_TIMEOUT = 30000;
const HEALTH_INTERVAL = 300;
const BACKOFF = [1000, 2000, 4000, 8000, 15000, 30000];
const GIVE_UP_AFTER = 5; // consecutive runs that died before they were ever healthy
const STABLE_AFTER = 60000; // a run this long clears the give-up counter

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** How long to wait before the next start: a slow floor under a crash loop. */
const nextBackoff = (attempt) => BACKOFF[Math.min(Math.max(attempt, 0), BACKOFF.length - 1)];

/**
 * The child's environment. `base` is the shell's own, so PATH and the machine's settings survive;
 * every path Videodyne would otherwise take from its container defaults is overridden here
 * (src/config.js:40-76 - `/config`, `/tmp/videodyne`, `/mnt,/media`, `/opt/piper/piper`).
 */
function serverEnv(base, o = {}) {
  const env = { ...base };
  delete env.ELECTRON_RUN_AS_NODE;
  if (o.port) env.PORT = String(o.port);
  if (o.host) env.VIDEODYNE_HOST = o.host; // the wizard's LAN answer; src/config.js:127 defaults to loopback
  if (o.configDir) env.VIDEODYNE_CONFIG = o.configDir;
  if (o.tmpDir) env.VIDEODYNE_TMP = o.tmpDir;
  if (o.browseRoots && o.browseRoots.length) env.VIDEODYNE_BROWSE_ROOTS = o.browseRoots.join(',');
  if (o.fontFile) env.VIDEODYNE_FONT = o.fontFile;
  if (o.ffmpeg) env.FFMPEG_PATH = o.ffmpeg;
  if (o.ffprobe) env.FFPROBE_PATH = o.ffprobe;
  // the three optional binaries a setup or the Diagnostics tab can install (desktop/deps.js): an absolute
  // path only, because an empty one means "leave the server's own default alone" (src/config.js:107-111)
  if (o.ytdlp) env.YTDLP_PATH = o.ytdlp;
  if (o.piperBin) env.PIPER_BIN = o.piperBin;
  if (o.voiceDir) env.PIPER_VOICES = o.voiceDir;
  // The TLS listener (src/tls.js): both files, or neither. A pair the server cannot read stops its boot
  // rather than leaving it quietly on cleartext, so the shell hands these over only where they are there
  // to read (desktop/tls.js `plan`) - the pair's contents are never passed, only the two paths.
  if (o.tlsCert) env.VIDEODYNE_TLS_CERT = o.tlsCert;
  if (o.tlsKey) env.VIDEODYNE_TLS_KEY = o.tlsKey;
  if (o.tlsPort) env.VIDEODYNE_TLS_PORT = String(o.tlsPort);
  return env;
}

/** Every address the child could bind: src/config.js:100 hands it loopback, and the container it may sit
 * behind publishes the wildcard - the pair Windows lets a specific-address bind overlap (#81). */
const BIND_HOSTS = ['127.0.0.1', '0.0.0.0'];

/** Can one address take this port? Injected in tests, which never bind one. */
function canBind(host, port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, host);
  });
}

/** Is this port free on every address the server would bind? Loopback answering free is not the answer:
 * measured `loopback_plain BOUND` while another process held the wildcard, which is how `freePort` could
 * hand the child a port the container already owned. Both probes and the host list stay injected. */
async function bindable(port, o = {}) {
  const attempt = o.canBind ?? canBind;
  for (const host of o.hosts ?? BIND_HOSTS) if (!(await attempt(host, port))) return false;
  return true;
}

/** The socket the wizard's LAN answer becomes. `0.0.0.0` is IPv4 only, so a server it opened could never
 * answer a public IPv6 address - the one the phone actually reached in R6. `::` is a single dual-stack
 * listener that answers both, and it is what this app binds wherever the machine has an IPv6 stack. A host
 * where the family is missing (ms_tcpip6 unbound, as this workstation once was) cannot bind `::` at all,
 * so there the wildcard stays IPv4 rather than restart-looping a child that could never listen. Port 0
 * asks about the stack, never about a busy port. */
async function lanHost(host, o = {}) {
  if (host !== '0.0.0.0') return host; // loopback is already exactly what was asked for
  const attempt = o.canBind ?? canBind;
  return (await attempt('::', 0)) ? '::' : host;
}

/** The first free port at or after `start`, so a busy 8420 still starts on 8421. */
async function freePort(start = DEFAULT_PORT, probe = bindable) {
  for (let p = start; p < start + 100; p += 1) if (await probe(p)) return p;
  throw new Error(`no free port between ${start} and ${start + 99}`);
}

/** Wait for `/healthz` - the one route auth.js always leaves open (src/auth.js:131). */
async function waitForHealth(url, o = {}) {
  const timeout = o.timeout ?? HEALTH_TIMEOUT;
  const interval = o.interval ?? HEALTH_INTERVAL;
  const ask = o.fetchImpl ?? fetch;
  const now = o.now ?? Date.now;
  const deadline = now() + timeout;
  let last = 'no answer';
  while (now() <= deadline) {
    try {
      const r = await ask(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return { ok: true };
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = e && e.name === 'TimeoutError' ? 'timed out' : String((e && e.message) || e);
    }
    await sleep(interval);
  }
  throw new Error(`no answer from ${url} in ${Math.round(timeout / 1000)}s (${last})`);
}

/** Where `src/server.js` and the runtime live: inside the package, or the checkout beside it. */
function resolveRuntime(o = {}) {
  const root = o.packaged ? path.join(o.resourcesPath, 'payload') : path.resolve(o.dir || __dirname, '..');
  const bundled = path.join(root, 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
  const command = (o.env && o.env.VIDEODYNE_NODE) || (o.packaged ? bundled : 'node');
  return { root, command, args: ['--disable-warning=ExperimentalWarning', path.join(root, 'src', 'server.js')] };
}

/**
 * Start, watch and restart the server. `o` carries: root/command/args/cwd, env, port, log,
 * kill(child), onState(state), onLine(stream, text) - and `makeEnv(port)`, the env built once the free
 * port is known, which is the only way the child can be told the port the gate will watch. Everything
 * that reaches outside the process is
 * injectable (spawnImpl, probe, fetchImpl, setTimeoutImpl, now), and every run is tokenised so an exit
 * that arrives after the run has already been judged cannot restart the server twice.
 */
function createEmbedded(o) {
  const spawnImpl = o.spawnImpl ?? spawn;
  const later = o.setTimeoutImpl ?? setTimeout;
  const log = o.log ?? { write() {}, tail: () => '' };
  const now = o.now ?? Date.now;
  const state = { state: 'idle', port: o.port || DEFAULT_PORT, pid: null, detail: '' };
  let child = null;
  let stopping = false;
  let fails = 0;
  let healthyAt = 0;
  let timer = null;
  let run = 0;

  const say = (next, detail = '') => {
    Object.assign(state, { state: next, detail, pid: child ? child.pid : null });
    log.write(`[${next}]${detail ? ' ' + detail : ''}`);
    try { if (o.onState) o.onState({ ...state }); } catch { /* a listener must not stop the server */ }
  };

  function schedule(reason) {
    if (stopping) return;
    fails += 1;
    if (fails > GIVE_UP_AFTER) return say('gave-up', `${reason} - giving up after ${GIVE_UP_AFTER} attempts`);
    const wait = nextBackoff(fails - 1);
    say('restarting', `${reason}; attempt ${fails + 1} in ${Math.round(wait / 1000)}s`);
    timer = later(() => { timer = null; start(); }, wait);
  }

  function onExit(mine, code, signal) {
    if (mine !== run) return; // a run that was already judged: its exit is not news
    run += 1; // and this run is judged now, so the health wait must not judge it again
    child = null;
    if (stopping) return say('stopped');
    const ran = healthyAt ? now() - healthyAt : 0;
    healthyAt = 0;
    if (ran > STABLE_AFTER) fails = 0;
    schedule(`the server exited (${signal || code})`);
  }

  async function start() {
    if (stopping) return;
    const mine = ++run;
    say('starting');
    try {
      state.port = await freePort(o.port || DEFAULT_PORT, o.probe);
    } catch (e) {
      return say('gave-up', String(e.message || e));
    }
    if (mine !== run || stopping) return;
    // The port was only picked just now, so the env is built just now: a busy 8420 hands over to 8421
    // above, and a child still told 8420 listens where the health gate never looks - six attempts that
    // each printed "listening on 0.0.0.0:8420" against a gate on 8421, then "could not start the server".
    const env = typeof o.makeEnv === 'function' ? o.makeEnv(state.port) : o.env;
    try {
      child = spawnImpl(o.command, o.args, {
        cwd: o.cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        // its own process group on POSIX, so quitting can take the encoders down with it: a SIGTERM
        // to the server alone left one ffmpeg behind (measured 2026-11-22, spike finding 5.4)
        detached: process.platform !== 'win32',
      });
    } catch (e) {
      return say('gave-up', String(e.message || e));
    }
    if (child.stdout) child.stdout.on('data', (d) => { if (o.onLine) o.onLine('out', String(d)); });
    if (child.stderr) child.stderr.on('data', (d) => { if (o.onLine) o.onLine('err', String(d)); });
    child.once('exit', (code, signal) => onExit(mine, code, signal));
    child.once('error', (e) => log.write(`[error] ${e.message}`));
    try {
      await waitForHealth(`http://127.0.0.1:${state.port}/healthz`, o);
    } catch (e) {
      if (mine !== run) return; // the child died while we were waiting: onExit already judged this run
      const dead = child;
      child = null;
      run += 1; // the exit that follows belongs to a run we have already judged
      if (dead && o.kill) await o.kill(dead);
      return schedule(String(e.message || e));
    }
    if (mine !== run) return; // stopped or restarted while the gate was open
    healthyAt = now();
    say('ready', `:${state.port}`);
  }

  async function stop() {
    stopping = true;
    if (timer) { clearTimeout(timer); timer = null; }
    const dead = child;
    child = null;
    run += 1;
    if (dead && o.kill) await o.kill(dead);
    say('stopped');
  }

  async function restart() {
    await stop();
    stopping = false;
    fails = 0;
    healthyAt = 0;
    return start();
  }

  return { start, stop, restart, get state() { return { ...state }; } };
}

module.exports = {
  DEFAULT_PORT, HEALTH_TIMEOUT, HEALTH_INTERVAL, BACKOFF, GIVE_UP_AFTER, STABLE_AFTER,
  nextBackoff, serverEnv, BIND_HOSTS, bindable, freePort, lanHost, waitForHealth, resolveRuntime, createEmbedded,
};
