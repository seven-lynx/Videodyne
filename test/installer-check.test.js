import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  artifactName, checkTree, RECORD_NAME, selfTest, stage, verify, walkthrough,
} from '../tools/installer-check.mjs';

// The owner's two Windows installs cannot run here, so the record they leave behind is the
// fixture: a recorded setup hash, a Full tree carrying the pinned pieces, and a Lite tree
// carrying none. No case runs electron-builder or an installer.

const VOICE_NAME = 'en_GB-alan-medium.onnx';
const YT = Buffer.from('yt-dlp fixture\n');
const VOICE = Buffer.from('voice fixture onnx\n');
const VOICE_JSON = Buffer.from('{"fixture":true}\n');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const PINS = {
  ytdlp: { file: 'yt-dlp.exe', sha256: sha(YT) },
  voice: [
    { name: VOICE_NAME, sha256: sha(VOICE) },
    { name: `${VOICE_NAME}.json`, sha256: sha(VOICE_JSON) },
  ],
  piper: { archive: 'piper_windows_amd64.zip', sha256: '0'.repeat(64) },
  ffmpeg: { archive: 'ffmpeg.zip', sha256: '0'.repeat(64) },
  minSize: { ffmpeg: 1_000_000, piper: 100_000 },
};

function makeTree(dir, { full = false, payload = true } = {}) {
  const res = path.join(dir, 'resources');
  fs.mkdirSync(path.join(res, 'bin'), { recursive: true });
  if (payload) {
    fs.mkdirSync(path.join(res, 'payload', 'src'), { recursive: true });
    fs.writeFileSync(path.join(res, 'payload', 'src', 'server.js'), '// fixture\n');
  }
  if (!full) return;
  fs.writeFileSync(path.join(res, 'bin', 'ffmpeg.exe'), Buffer.alloc(1_100_000));
  fs.writeFileSync(path.join(res, 'bin', 'ffprobe.exe'), Buffer.alloc(1_100_000));
  fs.writeFileSync(path.join(res, 'bin', 'yt-dlp.exe'), YT);
  fs.mkdirSync(path.join(res, 'bin', 'piper'), { recursive: true });
  fs.writeFileSync(path.join(res, 'bin', 'piper', 'piper.exe'), Buffer.alloc(120_000));
  fs.mkdirSync(path.join(res, 'bin', 'voices'), { recursive: true });
  fs.writeFileSync(path.join(res, 'bin', 'voices', VOICE_NAME), VOICE);
  fs.writeFileSync(path.join(res, 'bin', 'voices', `${VOICE_NAME}.json`), VOICE_JSON);
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-instcheck-test-'));
  const dist = path.join(dir, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const version = '9.9.9';
  const artifact = path.join(dist, artifactName(version));
  fs.writeFileSync(artifact, 'setup fixture bytes\n');
  const fullDir = path.join(dir, 'Videodyne');
  const liteDir = path.join(dir, 'Videodyne-lite');
  makeTree(fullDir, { full: true });
  makeTree(liteDir, { full: false });
  const recordFile = path.join(dist, RECORD_NAME);
  const record = stage({ version, distDir: dist, recordFile, fullDir, liteDir, build: false, now: 0 });
  return { dir, dist, version, artifact, fullDir, liteDir, recordFile, record };
}

const clean = (dir) => fs.rmSync(dir, { recursive: true, force: true });

test('a recorded Full and Lite pair proves the two installs', () => {
  const f = fixture();
  try {
    const got = verify({ recordFile: f.recordFile, pins: PINS });
    assert.equal(got.version, '9.9.9');
    assert.equal(got.sha256, f.record.sha256);
    assert.equal(got.full.kind, 'full');
    assert.equal(got.lite.kind, 'lite');
    assert.match(got.line, /installer verified: Videodyne Desktop 9\.9\.9/);
    assert.match(got.line, /setup sha256 /);
    assert.match(got.line, /Full carried encoder pair \+ yt-dlp \+ Piper voice/);
    assert.match(got.line, /Lite carried none/);
  } finally { clean(f.dir); }
});

test('an unrecorded check fails and creates no record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-instcheck-test-'));
  try {
    const recordFile = path.join(dir, 'dist', RECORD_NAME);
    assert.throws(() => verify({ recordFile, pins: PINS }), /no installer check/);
    assert.equal(fs.existsSync(recordFile), false);
  } finally { clean(dir); }
});

test('a Full tree missing a piece names the missing file', () => {
  const f = fixture();
  try {
    fs.rmSync(path.join(f.fullDir, 'resources', 'bin', 'ffmpeg.exe'));
    assert.throws(() => verify({ recordFile: f.recordFile, pins: PINS }),
      /the Full tree is not complete: ffmpeg\.exe is missing/);
  } finally { clean(f.dir); }
});

test('a wrong yt-dlp digest fails against the pin', () => {
  const f = fixture();
  try {
    fs.writeFileSync(path.join(f.fullDir, 'resources', 'bin', 'yt-dlp.exe'), 'not the pinned bytes\n');
    assert.throws(() => verify({ recordFile: f.recordFile, pins: PINS }),
      /the Full tree carries the wrong bytes: yt-dlp\.exe is sha256 /);
  } finally { clean(f.dir); }
});

test('a wrong voice digest fails against the pin', () => {
  const f = fixture();
  try {
    fs.writeFileSync(path.join(f.fullDir, 'resources', 'bin', 'voices', VOICE_NAME), 'stale voice\n');
    assert.throws(() => verify({ recordFile: f.recordFile, pins: PINS }),
      /en_GB-alan-medium\.onnx is sha256 /);
  } finally { clean(f.dir); }
});

test('a Lite tree that still carries an optional file fails', () => {
  const f = fixture();
  try {
    fs.writeFileSync(path.join(f.liteDir, 'resources', 'bin', 'yt-dlp.exe'), YT);
    assert.throws(() => verify({ recordFile: f.recordFile, pins: PINS }),
      /the Lite tree carries optional files: resources[\\/]bin[\\/]yt-dlp\.exe/);
  } finally { clean(f.dir); }
});

test('a recorded setup that changed after the installs fails', () => {
  const f = fixture();
  try {
    fs.appendFileSync(f.artifact, 'more bytes\n');
    assert.throws(() => verify({ recordFile: f.recordFile, pins: PINS }),
      /the recorded setup changed/);
  } finally { clean(f.dir); }
});

test('a tree without the app payload is not a Videodyne install', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-instcheck-tree-'));
  try {
    fs.mkdirSync(path.join(dir, 'resources', 'bin'), { recursive: true });
    assert.throws(() => checkTree(dir, { kind: 'lite', pins: PINS }), /is not a Videodyne install/);
  } finally { clean(dir); }
});

test('the walkthrough names the components page, the presets and the verify command', () => {
  const f = fixture();
  try {
    const text = walkthrough(f.record).join('\n');
    for (const needle of ['Full', 'Lite', 'Custom', 'components page', 'Setup > Diagnostics', '--verify', f.fullDir, f.liteDir]) {
      assert.ok(text.includes(needle), `walkthrough names ${needle}`);
    }
    assert.match(text, /the two installs stay the owner check's/i);
  } finally { clean(f.dir); }
});

test('the self-test proves the staged record and fixture without building', () => {
  const got = selfTest();
  assert.match(got.line, /installer-check self-test ok: 9\.9\.9 setup/);
  assert.match(got.line, /Full fixture passed, Lite fixture passed/);
});
