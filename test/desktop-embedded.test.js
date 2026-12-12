import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import embedded from '../desktop/embedded.js';
import supervisor from '../desktop/supervisor.js';

// The desktop shell cannot be launched by this suite (it needs Electron), so every rule that decides
// whether a server starts, stays up or is left running is proved here through the seams each module
// offers: a fake spawn, a fake port probe, a fake fetch, a fake clock. No socket is bound, no ffmpeg
// is run and no process is signalled.
const { serverEnv, nextBackoff, bindable, freePort, lanHost, waitForHealth, resolveRuntime, createEmbedded,
  DEFAULT_PORT, BACKOFF, GIVE_UP_AFTER, BIND_HOSTS } = embedded;
const { killTree, killArgs, createLog } = supervisor;

test('the child never inherits ELECTRON_RUN_AS_NODE, and takes every container path from the shell', () => {
  const env = serverEnv(
    { PATH: 'C:\\Windows', ELECTRON_RUN_AS_NODE: '1', PORT: '8080' },
    {
      port: 8420,
      host: '0.0.0.0',
      configDir: 'C:\\Users\\me\\AppData\\Roaming\\Videodyne',
      tmpDir: 'C:\\Temp\\videodyne',
      browseRoots: ['D:\\Movies', 'E:\\Shows'],
      fontFile: 'C:\\app\\DejaVuSans-Bold.ttf',
      ffmpeg: 'C:\\bin\\ffmpeg.exe',
      ffprobe: 'C:\\bin\\ffprobe.exe',
    },
  );
  assert.equal('ELECTRON_RUN_AS_NODE' in env, false,
    'Electron 33 carries Node 20.18.3, which has no node:sqlite - the 2026-11-22 spike died here');
  assert.equal(env.PATH, 'C:\\Windows', 'the machine PATH survives, so a system ffmpeg is still found');
  assert.equal(env.PORT, '8420', 'the port the shell reserved, not the container default of 8080');
  assert.equal(env.VIDEODYNE_HOST, '0.0.0.0', "the wizard's LAN answer is what opens the socket to the TVs");
  assert.equal(env.VIDEODYNE_CONFIG, 'C:\\Users\\me\\AppData\\Roaming\\Videodyne');
  assert.equal(env.VIDEODYNE_TMP, 'C:\\Temp\\videodyne');
  assert.equal(env.VIDEODYNE_BROWSE_ROOTS, 'D:\\Movies,E:\\Shows', 'comma-joined: the shape config.js:14 splits');
  assert.equal(env.VIDEODYNE_FONT, 'C:\\app\\DejaVuSans-Bold.ttf');
  assert.equal(env.FFMPEG_PATH, 'C:\\bin\\ffmpeg.exe');
  assert.equal(env.FFPROBE_PATH, 'C:\\bin\\ffprobe.exe');
});

test('an unset option leaves the shell variable alone instead of blanking it', () => {
  const env = serverEnv({ FFMPEG_PATH: 'C:\\ffmpeg.exe' }, { port: 8420 });
  assert.equal(env.FFMPEG_PATH, 'C:\\ffmpeg.exe', 'an install that already points at ffmpeg keeps pointing at it');
  assert.equal('VIDEODYNE_BROWSE_ROOTS' in env, false, 'absent, so config.js keeps its own default');
  assert.equal('VIDEODYNE_HOST' in env, false, 'absent, so a profile that never answered stays on config.js:100 loopback');
});

// #259: the pair is the shell's to hand over, and only where it has one. Absent is what makes the
// server keep its own default (src/config.js:149-151), so "off" must leave the three names out rather
// than set them empty - an empty VIDEODYNE_TLS_CERT is a pair with half a file in it.
test('the TLS pair is handed over only where there is one to hand over', () => {
  const on = serverEnv({}, { port: 8420, tlsCert: 'C:\\tls\\cert.pem', tlsKey: 'C:\\tls\\key.pem', tlsPort: 8443 });
  assert.equal(on.VIDEODYNE_TLS_CERT, 'C:\\tls\\cert.pem');
  assert.equal(on.VIDEODYNE_TLS_KEY, 'C:\\tls\\key.pem');
  assert.equal(on.VIDEODYNE_TLS_PORT, '8443', 'the string config.js:151 turns into a number');
  const off = serverEnv({}, { port: 8420 });
  assert.deepEqual(['VIDEODYNE_TLS_CERT', 'VIDEODYNE_TLS_KEY', 'VIDEODYNE_TLS_PORT'].filter((k) => k in off), []);
});

test('the restart backoff climbs and then holds a 30 second floor', () => {
  assert.deepEqual(BACKOFF.map((_, i) => nextBackoff(i)), [...BACKOFF]);
  assert.equal(nextBackoff(BACKOFF.length), 30000, 'past the table it does not grow');
  assert.equal(nextBackoff(99), 30000);
  assert.equal(nextBackoff(-1), BACKOFF[0], 'a negative attempt is the first attempt');
});

test('a busy port hands over to the next free one, and stops asking once it has an answer', async () => {
  const taken = new Set([DEFAULT_PORT, DEFAULT_PORT + 1]);
  const seen = [];
  const port = await freePort(DEFAULT_PORT, async (p) => { seen.push(p); return !taken.has(p); });
  assert.equal(port, DEFAULT_PORT + 2, 'a second install on the same machine still starts');
  assert.deepEqual(seen, [DEFAULT_PORT, DEFAULT_PORT + 1, DEFAULT_PORT + 2]);
});

test('a machine with every port taken fails loudly instead of starting on nothing', async () => {
  await assert.rejects(freePort(DEFAULT_PORT, async () => false), /no free port between 8420 and 8519/);
});

test('a port the container holds on the wildcard is taken, even where loopback answers free', async () => {
  // #81 measured on Node 24.18.1: a bind to a specific address still succeeds over another process's
  // wildcard socket (`loopback_plain BOUND`, not `EADDRINUSE`), so a loopback-only probe calls the
  // container's 0.0.0.0:8420 free and the child is told to listen where nothing answers. The pair is this
  // app's own - 127.0.0.1 from src/config.js:100 against the container's published 0.0.0.0:8420. Both
  // probes are injected, so this case binds no socket; a `::` wildcard over an IPv4 one is a different
  // address family and is named here as out of scope rather than half-fixed (plan D3).
  assert.deepEqual(BIND_HOSTS, ['127.0.0.1', '0.0.0.0'],
    'the probe must ask every address the server would bind, or the container keeps 8420');
  const heldOnWildcard = new Set([DEFAULT_PORT]);
  const canBind = async (host, port) => host !== '0.0.0.0' || !heldOnWildcard.has(port);
  const probe = (p) => bindable(p, { canBind });
  assert.equal(await probe(DEFAULT_PORT), false, 'loopback alone calls the container\'s port free');
  assert.equal(await freePort(DEFAULT_PORT, probe), DEFAULT_PORT + 1,
    'so the window lands on 8421, not on the container that already answers there');
});

test('the LAN answer reaches the child dual-stack, and stays IPv4 where the machine has no IPv6', async () => {
  // #191: the wizard answers `0.0.0.0`, which is IPv4 only - so a server this app started could never
  // answer the public IPv6 address a phone on mobile data actually used, and the only door a carrier-grade
  // NAT connection has is an IPv6 one. `::` answers both families on one listener.
  assert.equal(await lanHost('0.0.0.0', { canBind: async () => true }), '::',
    'a machine with an IPv6 stack gets the one socket that answers IPv4 and IPv6');
  assert.equal(await lanHost('0.0.0.0', { canBind: async () => false }), '0.0.0.0',
    'no IPv6 stack: the wildcard stays IPv4 rather than a child that cannot bind and restart-loops');
  assert.equal(
    await lanHost('127.0.0.1', { canBind: async () => { throw new Error('probed loopback'); } }),
    '127.0.0.1',
    'loopback is not a LAN answer, so the stack is never asked',
  );
  assert.equal(
    await lanHost('0.0.0.0', { canBind: async (host, port) => host === '::' && port === 0 }), '::',
    'the probe asks port 0: it is a question about the family, never about a busy port',
  );
});

test('the health gate waits through refusals until /healthz answers ok', async () => {
  let calls = 0;
  const r = await waitForHealth('http://127.0.0.1:8420/healthz', {
    interval: 1,
    timeout: 1000,
    fetchImpl: async () => (calls += 1, calls < 3 ? { ok: false, status: 503 } : { ok: true }),
  });
  assert.deepEqual(r, { ok: true });
  assert.equal(calls, 3, 'a warm-up refusal is not a failure');
});

test('a server that never answers fails with the last answer it gave', async () => {
  let clock = 0;
  await assert.rejects(
    waitForHealth('http://127.0.0.1:8420/healthz', {
      interval: 1,
      timeout: 1000,
      now: () => clock,
      fetchImpl: async () => { clock += 100; return { ok: false, status: 401 }; },
    }),
    /in 1s \(HTTP 401\)/,
  );
});

test('a packaged app runs the bundled node from its payload; a checkout runs the node on PATH', () => {
  const separator = path.sep;
  const packed = resolveRuntime({ packaged: true, resourcesPath: path.join(separator, 'app', 'resources') });
  assert.equal(packed.root, path.join(separator, 'app', 'resources', 'payload'));
  assert.equal(packed.command, path.join(packed.root, 'bin', process.platform === 'win32' ? 'node.exe' : 'node'),
    'the bundled runtime, never Electron\'s own');
  assert.deepEqual(packed.args, ['--disable-warning=ExperimentalWarning', path.join(packed.root, 'src', 'server.js')],
    'the same flags the container passes (Dockerfile:49)');

  const dev = resolveRuntime({ dir: path.join(separator, 'opt', 'videodyne', 'desktop') });
  assert.equal(dev.command, 'node', 'a checkout has no bin/ - it uses the node that is running the tools');
  assert.equal(path.basename(dev.root), 'videodyne', 'the server root is the checkout above desktop/');

  const forced = resolveRuntime({ packaged: true, resourcesPath: 'x', env: { VIDEODYNE_NODE: 'D:\\node24\\node.exe' } });
  assert.equal(forced.command, 'D:\\node24\\node.exe', 'the override wins over the bundled runtime');
});

// A child stand-in: it exits asynchronously, so the health gate and the exit handler race exactly as
// they do against a real server that dies during boot.
function fakeEngine(o = {}) {
  const states = [];
  let spawns = 0;
  const engine = createEmbedded({
    port: DEFAULT_PORT,
    command: 'node',
    args: ['src/server.js'],
    env: {},
    cwd: '.',
    probe: async () => true,
    interval: 1,
    timeout: 5,
    kill: async () => true,
    onLine: () => {},
    setTimeoutImpl: (fn) => { fn(); return null; },
    spawnImpl: () => {
      spawns += 1;
      return {
        pid: 100 + spawns,
        exitCode: null,
        stdout: { on() {} },
        stderr: { on() {} },
        once: (name, fn) => { if (name === 'exit') setTimeout(() => fn(1, null), 0); },
      };
    },
    fetchImpl: async () => { throw new Error('connect ECONNREFUSED'); },
    onState: (s) => states.push(s.state),
    ...o,
  });
  return { engine, states, spawns: () => spawns };
}

// The retry chain is six hops of real timers, and the suite runs one worker per test file, so a fixed nap
// of 80 ms measured the machine rather than the engine - it failed under load and passed alone. This waits
// for a state that is an answer ('gave-up', 'ready', 'stopped') instead, with a deadline so a real spin
// still fails rather than hangs.
const settled = async (engine, ms = 3000) => {
  const answer = new Set(['gave-up', 'ready', 'stopped']);
  const until = Date.now() + ms;
  while (Date.now() < until && !answer.has(engine.state.state)) await new Promise((r) => setTimeout(r, 5));
  return engine.state.state;
};

test('a server that dies before it is ever healthy is retried, then reported instead of spun on', async () => {
  const { engine, states, spawns } = fakeEngine();
  await engine.start();
  assert.equal(await settled(engine), 'gave-up', 'a crash loop is a report, not a silent spin on a dead port');
  assert.equal(spawns(), GIVE_UP_AFTER + 1, 'one start, plus one per allowed retry - one death, one count');
  assert.ok(states.includes('restarting'), 'the states a tray shows are emitted on the way down');
  assert.match(engine.state.detail, /giving up after 5 attempts/);
});

test('a server that answers the gate is left running, on the port it was given', async () => {
  const { engine } = fakeEngine({
    fetchImpl: async () => ({ ok: true }),
    spawnImpl: () => ({ pid: 7, exitCode: null, stdout: { on() {} }, stderr: { on() {} }, once() {} }),
  });
  await engine.start();
  assert.equal(engine.state.state, 'ready');
  assert.equal(engine.state.port, DEFAULT_PORT);
  assert.equal(engine.state.pid, 7, 'the status dialog can name the process');
});

test('the child is told the port the probe got, not the port the profile asked for', async () => {
  const picked = DEFAULT_PORT + 7;
  const spawned = [];
  const { engine } = fakeEngine({
    probe: async (p) => p === picked,
    makeEnv: (p) => ({ PORT: String(p) }),
    fetchImpl: async () => ({ ok: true }),
    spawnImpl: (cmd, args, opts) => {
      spawned.push(opts);
      return { pid: 7, exitCode: null, stdout: { on() {} }, stderr: { on() {} }, once() {} };
    },
  });
  await engine.start();
  assert.equal(engine.state.port, picked, 'a busy 8420 hands over to the next free port');
  assert.equal(spawned[0].env.PORT, String(picked),
    'a child told 8420 listens where the gate never looks: six attempts, then "could not start the server"');
});

test('stopping ends the child and says so, so Quit has something to wait for', async () => {
  const killed = [];
  const { engine } = fakeEngine({
    fetchImpl: async () => ({ ok: true }),
    spawnImpl: () => ({ pid: 7, exitCode: null, stdout: { on() {} }, stderr: { on() {} }, once() {} }),
    kill: async (child) => { killed.push(child.pid); return true; },
  });
  await engine.start();
  await engine.stop();
  assert.deepEqual(killed, [7], 'the tree is killed, not just the process');
  assert.equal(engine.state.state, 'stopped');
  assert.equal(engine.state.pid, null);
});

test('on Windows the tree is killed with taskkill /T, not a plain kill', async () => {
  const calls = [];
  const ok = await killTree({ pid: 4321, exitCode: null }, {
    platform: 'win32',
    spawnImpl: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { once: (name, fn) => { if (name === 'exit') queueMicrotask(() => fn(0)); } };
    },
  });
  assert.equal(ok, true);
  assert.equal(calls[0].cmd, 'taskkill');
  assert.deepEqual(calls[0].args, ['/pid', '4321', '/T', '/F'], '/T is what takes the encoders down too');
  assert.equal(calls[0].opts.windowsHide, true, 'no console window flashes on quit');
  assert.deepEqual(killArgs(7), ['/pid', '7', '/T', '/F']);
});

test('on Linux and macOS the process group is signalled, with no needless SIGKILL', async () => {
  const signals = [];
  const child = { pid: 99, exitCode: null, once: (name, fn) => { if (name === 'exit') queueMicrotask(fn); } };
  const ok = await killTree(child, { platform: 'linux', grace: 50, signal: (pid, sig) => signals.push([pid, sig]) });
  assert.equal(ok, true);
  assert.deepEqual(signals, [[-99, 'SIGTERM']],
    'a negative pid is the group - an ffmpeg outlived a plain kill in the 2026-11-22 spike (5.4)');
});

test('there is nothing to kill for a child that never started or has already gone', async () => {
  assert.equal(await killTree(null), false);
  assert.equal(await killTree({ pid: 0 }), false);
  assert.equal(await killTree({ pid: 12, exitCode: 0 }), false, 'an exited child is not signalled twice');
});

test('the log keeps a tail, creates its folder, and never throws when it cannot write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-log-'));
  try {
    const file = path.join(dir, 'nested', 'server.log');
    const log = createLog(file);
    log.write('[ready] :8420');
    log.write('[err] ffmpeg: no such filter');
    assert.match(log.tail(1), /\[err\] ffmpeg: no such filter$/);
    assert.equal(log.tail(5).split('\n').length, 2, 'what was written is what a dialog reads back');

    const broken = createLog(path.join(file, 'impossible.log')); // a file cannot contain a file
    broken.write('[ready] :1');
    assert.equal(broken.tail(1), '', 'a read-only profile loses the log, never the server');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
