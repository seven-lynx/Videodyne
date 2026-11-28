import test from 'node:test';
import assert from 'node:assert/strict';
import { hw, videoCodec, videoTail, globalArgs, encodersFor, detectHw } from '../src/hw.js';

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
