import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

const { voiceUsable, ttsReady, ttsStatus } = await import('../src/tts.js');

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
