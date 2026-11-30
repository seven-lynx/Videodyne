import test from 'node:test';
import assert from 'node:assert/strict';
import { hw, videoCodec, videoTail, globalArgs, encodersFor, detectHw, hasDrawtext, bitrateFor } from '../src/hw.js';
import { cfg } from '../src/config.js';

// A Windows desktop cannot use VAAPI (there is no `/dev/dri` to pass through) and a container has no
// QSV or AMF device file to look for, so `auto` used to try the wrong list on one platform or the
// other and quietly land on x264. The order is a function of the platform, and every branch of
// `videoCodec` is checked here because a typo in one `-c:v` is a dead channel, not a slow one.

test('auto tries the encoders the platform actually has', () => {
  assert.deepEqual(encodersFor('win32'), ['nvenc', 'qsv', 'amf'], 'NVENC first, then the built-in GPU encoders');
  assert.deepEqual(encodersFor('linux'), ['vaapi', 'nvenc'], 'the container and a bare Linux box');
});

test('each encoder maps to its own ffmpeg codec', () => {
  const before = hw.active;
  try {
    for (const [mode, codec] of [['vaapi', 'h264_vaapi'], ['nvenc', 'h264_nvenc'], ['qsv', 'h264_qsv'], ['amf', 'h264_amf']]) {
      hw.active = mode;
      const args = videoCodec(4);
      assert.equal(args[args.indexOf('-c:v') + 1], codec, `${mode} encodes with ${codec}`);
    }
  } finally { hw.active = before; }
});

test('software is what an unmapped encoder falls back to, never an undefined codec', () => {
  const before = hw.active;
  try {
    hw.active = 'software';
    const args = videoCodec(4);
    assert.equal(args[args.indexOf('-c:v') + 1], 'libx264');
  } finally { hw.active = before; }
});

test('only VAAPI rewrites the filter tail and puts a device before the inputs', () => {
  const before = hw.active;
  try {
    hw.active = 'qsv';
    assert.deepEqual(globalArgs(), [], 'a Windows encoder takes no -vaapi_device');
    assert.equal(videoTail(), '', 'and no frames are uploaded to a render node');
    hw.active = 'vaapi';
    assert.deepEqual(globalArgs(), ['-vaapi_device', hw.device]);
    assert.equal(videoTail(), ',format=nv12,hwupload');
  } finally { hw.active = before; }
});

test("'none' turns hardware encoding off without running a test encode", async () => {
  const saved = process.env.VIDEODYNE_HWACCEL;
  delete process.env.VIDEODYNE_HWACCEL; // it outranks the argument, and the child process would inherit it
  try {
    const state = await detectHw('none');
    assert.equal(state.active, 'software');
    assert.match(state.note, /switched off/);
  } finally {
    if (saved !== undefined) process.env.VIDEODYNE_HWACCEL = saved;
  }
});

// `ffmpeg -filters` prints one row per filter - "T.C drawtext  V->V  Draw text on top of video frames." -
// so the name has to be its own token. A build without the filter loses every ident and caption, and
// `/api/status` says which it is; this is the rule behind that answer, from the text alone.
test('drawtext is reported from the filter listing, and a listing without it is a no', () => {
  const FFMPEG_BAKED = 'Filters:\n T.. = Timeline support\n T.C drawtext          V->V       Draw text on top of video frames.\n ..C scale             V->V       Scale the input video size.\n';
  assert.equal(hasDrawtext(FFMPEG_BAKED), true);
  assert.equal(hasDrawtext('Filters:\n ..C scale             V->V       Scale the input video size.\n'), false,
    'a minimal build has to be reported missing, not assumed');
  assert.equal(hasDrawtext('drawtext reads its options from a filtergraph'), false,
    'a description that mentions the name is not the filter itself');
  assert.equal(hasDrawtext(''), false, 'no listing is not a yes');
  assert.equal(hasDrawtext(undefined), false);
});

// The picture size is a ladder, not one ceiling: a flat 5M was soft at 1080p and wasteful at 480p, and the
// hardware encoders take a rate rather than a quality, so every branch has to follow the height the server
// set (`applyStreamSize`). These read the args the encoder would get, never a real encode.
test('the bitrate ladder follows the picture size in every encoder branch', () => {
  const before = { height: cfg.height, active: hw.active };
  try {
    cfg.height = 1080;
    assert.equal(bitrateFor().kbps, 6000);
    for (const mode of ['vaapi', 'nvenc', 'qsv', 'amf', 'software']) {
      hw.active = mode;
      const args = videoCodec(4);
      assert.equal(args[args.indexOf('-maxrate') + 1], '6000k', `${mode} takes the 1080p ceiling`);
      assert.equal(args[args.indexOf('-bufsize') + 1], '12000k', 'and two seconds of buffer');
    }
    cfg.height = 480;
    assert.equal(bitrateFor().rate, '1500k');
    assert.equal(bitrateFor(576).kbps, 2000);
    assert.equal(bitrateFor(720).kbps, 3000);
  } finally { cfg.height = before.height; hw.active = before.active; }
  assert.equal(bitrateFor(999).kbps, 3000, 'anything off the ladder is 720p, as applyStreamSize decides');
});

