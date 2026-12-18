import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

// The engine and the voices are the two things `src/tts.js` reads off disk, and `src/config.js` reads
// both paths once at import - so they are built in a temp directory and pointed at with the env knobs
// that file already honours. Nothing is spawned and nothing is written outside temp.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-tts-'));
const voices = path.join(dir, 'voices');
fs.mkdirSync(voices);
const piper = path.join(dir, process.platform === 'win32' ? 'piper.exe' : 'piper');
fs.writeFileSync(piper, ''); // existence is all this checks; a sample would need the real binary
process.env.PIPER_BIN = piper;
process.env.PIPER_VOICES = voices;

/** A voice on disk: the model (its contents are never read here) and the config beside it. */
const put = (name, map) => {
  fs.writeFileSync(path.join(voices, name), 'model bytes');
  fs.writeFileSync(path.join(voices, name + '.json'), JSON.stringify({ espeak: { voice: 'en' }, phoneme_id_map: map }));
};

// The 2026-11-09/12-01 retrains gave the en-gb-x-rp voices these five diphthong keys, and piper
// 2023.11.14-2 aborts on a config whose keys are not one codepoint: the default voice was installed
// and unspeakable at the same time, which is the bug this guards.
put('en_GB-alan-medium.onnx', { a: [14], 'aɪ': [161], 'aʊ': [162], 'ɔɪ': [163], 'eɪ': [164], 'oʊ': [165] });
put('en_US-ryan-high.onnx', { a: [14], '!': [2] });

const { voiceUsable, ttsReady, ttsStatus, installVoice, VOICES, VOICES_REV } = await import('../src/tts.js');

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a voice whose config names a multi-codepoint phoneme is not usable, and one that does not is', () => {
  assert.equal(voiceUsable('alan'), false, 'five diphthong keys: piper refuses this config outright');
  assert.equal(voiceUsable('ryan'), true, 'single-codepoint keys only: the engine loads it');
});

test('ttsReady is false for a voice the engine cannot load, so no announcement is planned for it', () => {
  assert.equal(ttsReady('alan'), false);
  assert.equal(ttsReady('ryan'), true);
});

test('the status page says which installed voices cannot be used, and why', () => {
  const st = ttsStatus();
  assert.equal(st.available, true);
  const alan = st.voices.find((v) => v.id === 'alan');
  const ryan = st.voices.find((v) => v.id === 'ryan');
  assert.equal(alan.installed, true, 'the files are there: that is what made it look healthy');
  assert.equal(alan.usable, false);
  assert.match(alan.problem, /cannot be loaded/);
  assert.equal(ryan.usable, true);
  assert.equal(ryan.problem, '');
  assert.equal(st.voices.find((v) => v.id === 'jenny').installed, false, 'a voice with no files is simply not installed');
});

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const webBody = (chunks) => Readable.toWeb(Readable.from(chunks));
const CONFIG = Buffer.from(JSON.stringify({ phoneme_id_map: { a: [14] } }));
/** A response that sent its headers but no body: only the timeout can end it. */
const stallingBody = (signal) => new ReadableStream({
  pull() {
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true });
    });
  },
});

test('every downloadable voice pins a whole digest and a size, and the catalog fetches from one pinned commit', () => {
  assert.match(VOICES_REV, /^[0-9a-f]{40}$/, 'the catalog fetches from one pinned commit, never a floating ref');
  for (const [id, v] of Object.entries(VOICES)) {
    if (!v.hf) continue;
    assert.match(v.sha256, /^[0-9a-f]{64}$/, `${id} pins a 64-hex digest`);
    assert.ok(v.mb > 0, `${id} names the size its download is capped at`);
  }
});

test('a voice install fetches from the pinned revision and lands the verified model beside its config', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-tts-install-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const model = Buffer.from('a model the test controls');
  const urls = [];
  let pipered = null;
  await installVoice('cori', {
    voiceDir: dir,
    sha256: sha256(model),
    fetchImpl: async (url, opts) => {
      urls.push(url);
      assert.ok(opts.signal instanceof AbortSignal, 'the fetch is bounded by a timeout signal');
      if (url.endsWith('.onnx.json')) return { ok: true, status: 200, body: webBody([CONFIG]) };
      return { ok: true, status: 200, body: webBody([model]) };
    },
    piper: async (_text, id, tmpFile) => { pipered = id; fs.writeFileSync(tmpFile, 'wav'); },
    probe: async () => ({ duration: 3 }),
  });
  assert.equal(fs.readFileSync(path.join(dir, VOICES.cori.file), 'utf8'), 'a model the test controls');
  assert.equal(pipered, 'cori', 'the timing step runs against the voice just installed');
  assert.ok(fs.existsSync(path.join(dir, VOICES.cori.file + '.speed')), 'its pace is measured and saved');
  assert.equal(urls.length, 2);
  for (const u of urls) {
    assert.match(u, new RegExp(`/resolve/${VOICES_REV}/`), 'each fetch is from the pinned commit');
    assert.doesNotMatch(u, /\/resolve\/main\//, 'no fetch uses the floating main ref');
  }
});

test('a model whose bytes do not match its pin is never renamed into place', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-tts-digest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fetchImpl = async (url) => {
    if (url.endsWith('.onnx.json')) return { ok: true, status: 200, body: webBody([CONFIG]) };
    return { ok: true, status: 200, body: webBody([Buffer.from('a replaced upload')]) };
  };
  await assert.rejects(installVoice('northern', { voiceDir: dir, fetchImpl }), /sha256 mismatch/);
  assert.equal(fs.existsSync(path.join(dir, VOICES.northern.file)), false, 'the mismatched bytes never become the live model');
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing is left behind for the next attempt to trip over');
});

test('a stalled connection ends the install, clears installing, and says why on the row', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-tts-stall-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let signal;
  const fetchImpl = async (_url, opts) => {
    signal = opts.signal;
    return { ok: true, status: 200, body: stallingBody(signal) };
  };
  await assert.rejects(installVoice('alba', { voiceDir: dir, fetchImpl, timeout: 40 }), /interrupted/);
  assert.equal(signal.aborted, true, 'the timeout aborted the stalled fetch');
  assert.equal(signal.reason?.name, 'TimeoutError');
  const row = ttsStatus().voices.find((v) => v.id === 'alba');
  assert.equal(row.installing, false, 'a failed install does not stay "installing" forever');
  assert.match(row.error, /interrupted/);
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing is left behind');
});

test('a response larger than the cap ends the install instead of filling the disk', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videodyne-tts-cap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const big = Buffer.alloc(1024 * 1024 + 1); // the config cap is 1 MB, and a real config is a few KB
  const fetchImpl = async () => ({ ok: true, status: 200, body: webBody([big]) });
  await assert.rejects(installVoice('ryan', { voiceDir: dir, fetchImpl }), /larger than/);
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing is left behind');
});
