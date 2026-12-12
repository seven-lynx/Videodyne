import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { registerTools } from '../src/tools.js';
import { cfg } from '../src/config.js';

// The two routes a `missing - ...` row turns into a press. `src/server.js` binds a port, so nothing can
// inject it (`test/api-track.test.js:16-17`): the routes live in `registerTools` for the same reason
// `registerTracks` does, and this file is what proves each code `docs/API.md` promises.
//
// Nothing here touches the wire, and nothing outside a temp directory is written: `exists`, `pathEnv`,
// `fetchImpl` and `tarImpl` are the seams S1 built, so a `409` is decided from an injected filesystem and
// the happy path downloads a buffer this file hashed itself.

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const PAYLOAD = Buffer.from('a pinned asset, digested by this test');
const answer = (buf) => async () => ({ ok: true, status: 200, arrayBuffer: async () => buf });
const synthetic = { archive: 'yt-dlp.exe', sha256: sha256(PAYLOAD), mb: 17, url: 'https://example.invalid/yt-dlp.exe', tag: 'test', single: null };

function setup(o = {}) {
  const app = Fastify();
  registerTools(app, { platform: 'win32', arch: 'x64', pathEnv: '', exists: () => false, ...o });
  return app;
}

test('GET /api/tools answers one row per optional binary, with what the page needs', async () => {
  const app = setup();
  const r = await app.inject({ method: 'GET', url: '/api/tools' });
  await app.close();
  assert.equal(r.statusCode, 200);
  const rows = r.json();
  assert.deepEqual(Object.keys(rows).sort(), ['ffmpeg', 'font', 'piper', 'ytdlp'], 'the four names are the allowlist, in one answer');
  for (const row of Object.values(rows)) {
    for (const key of ['id', 'label', 'why', 'installed', 'installable', 'installing', 'error', 'mb', 'tag']) {
      assert.ok(key in row, `${row.id} carries ${key}`);
    }
    assert.equal(row.installed, false, 'nothing resolves on a machine with no PATH entry');
    assert.equal(row.installable, true, 'each one has a pinned build for Windows x64');
  }
});

test('a name outside the four is a 404, so the allowlist is the only thing a request can reach', async () => {
  const app = setup();
  const r = await app.inject({ method: 'POST', url: '/api/tools/curl/install' });
  await app.close();
  assert.equal(r.statusCode, 404);
  assert.match(r.json().error, /no such tool: curl/);
});

test('a tool that already resolves is a 409 carrying its path, never a second download', async () => {
  const configDir = path.join(os.tmpdir(), 'vd-routes-not-created');
  const app = setup({ configDir, exists: () => true, pathEnv: 'C:\\tools' });
  const r = await app.inject({ method: 'POST', url: '/api/tools/ytdlp/install' });
  await app.close();
  assert.equal(r.statusCode, 409);
  assert.match(r.json().error, /already resolves/);
  assert.equal(r.json().path, path.join(configDir, 'bin', 'yt-dlp.exe'), 'the answer names where the installer would have put it');
});

test('a platform with no pinned build is a 501, not a button that cannot work', async () => {
  const app = setup({ platform: 'linux', arch: 'arm64', pathEnv: '/usr/bin', exists: () => false });
  const r = await app.inject({ method: 'POST', url: '/api/tools/ffmpeg/install' });
  await app.close();
  assert.equal(r.statusCode, 501, 'ffmpeg publishes no Linux arm64 asset, and that is an answer');
  assert.match(r.json().error, /no pinned build/);
});

test('a press answers at once, and the install lands and reaches the server afterwards', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-routes-'));
  const before = cfg.ytdlp;
  let reached;
  const done = new Promise((resolve) => { reached = resolve; });
  t.after(() => { cfg.ytdlp = before; fs.rmSync(dir, { recursive: true, force: true }); });
  const app = setup({
    configDir: dir, exists: fs.existsSync, pin: synthetic, fetchImpl: answer(PAYLOAD),
    after: (id) => reached(id),
  });
  const r = await app.inject({ method: 'POST', url: '/api/tools/ytdlp/install' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { started: true }, 'the answer is the press, not the download');
  const id = await Promise.race([done, new Promise((resolve) => setTimeout(() => resolve('nothing finished'), 4000))]);
  await app.close();
  assert.equal(id, 'ytdlp', 'the background install reports through after()');
  assert.equal(fs.existsSync(path.join(dir, 'bin', 'yt-dlp.exe')), true, 'the asset is where the server looks for it');
  assert.equal(cfg.ytdlp, path.join(dir, 'bin', 'yt-dlp.exe'), 'and it is adopted without a restart');
});
