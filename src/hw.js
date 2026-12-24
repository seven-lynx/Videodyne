// Hardware video encoding (optional). Filters stay on the CPU (scaling, captions); only the final H.264 encode moves to the GPU.
// Every choice is verified with a real test encode first, and we fall back to software x264 if it fails. Which
// candidates are worth trying is the platform's question: VAAPI is the container's, NVENC exists on both, and QSV/AMF
// are what a Windows desktop actually has.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { cfg } from './config.js';

const DRI = process.env.VIDEODYNE_VAAPI_DEVICE || process.env.WBTV_VAAPI_DEVICE || '/dev/dri/renderD128';

/** What the broadcaster should use right now. `active` is 'software' | 'vaapi' | 'nvenc' | 'qsv' | 'amf'. */
export const hw = { requested: 'auto', active: 'software', note: 'not checked yet', device: DRI };

const KEYFRAMES = ['-force_key_frames', 'expr:gte(t,n_forced*4)'];
const LABELS = { vaapi: 'VAAPI (Intel/AMD GPU)', nvenc: 'NVIDIA NVENC', qsv: 'QSV (Intel GPU)', amf: 'AMF (AMD GPU)' };

// What a picture size costs per channel. The hardware encoders take a bitrate rather than a quality, and one
// flat 5M ceiling was both soft at 1080p and wasteful at 480p; the CPU path's CRF still decides its own rate
// and only takes the ceiling, so the ladder sets the ceiling for every branch. `buf` is two seconds' worth.
const BITRATE = { 480: 1500, 576: 2000, 720: 3000, 1080: 6000 };
/** The ladder's height for a value: anything off it is 720p, as `applyStreamSize` decides. */
export const heightFor = (height = cfg.height) => (BITRATE[Number(height)] ? Number(height) : 720);
/** `{ kbps, rate, buf }` for a height (any other value means 720p, as `applyStreamSize` does). */
export const bitrateFor = (height = cfg.height) => {
  const kbps = BITRATE[heightFor(height)];
  return { kbps, rate: `${kbps}k`, buf: `${kbps * 2}k` };
};
/** What one channel-hour of live segments costs at a height: kbps * 1000 / 8 * 3600. */
export const bytesPerChannelHour = (height = cfg.height) => bitrateFor(height).kbps * 450000;

/**
 * What the live buffer can hold. The segments are the only thing on `cfg.tmpDir` and the tmpfs's size is
 * the pause/rewind ceiling, so its bytes against the ladder's per-channel cost say how many channels keep
 * a full window. `null` when there is nothing to measure. `note` is the sentence a screen shows, or null
 * when there is nothing to warn about - a height below 720p holds more, not fewer, so it says nothing.
 */
export const bufferVerdict = (bytes, { height = cfg.height, minutes = 10 } = {}) => {
  if (!(bytes > 0)) return null;
  const h = heightFor(height);
  const window = Math.max(0, Number(minutes) || 0);
  const channelsAt = (at) => Math.floor(bytes / (bytesPerChannelHour(at) * (window / 60)));
  const channels = window ? channelsAt(h) : null;
  let note = null;
  if (channels === 0) note = `the live buffer cannot hold one ${window}-minute window at ${h}p: raise the tmpfs, lower the stream height, or shorten the pause buffer`;
  else if (channels != null && channels < channelsAt(720)) note = `${channels} channel${channels === 1 ? '' : 's'} keep a ${window}-minute rewind at ${h}p: 720p keeps ${channelsAt(720)}`;
  return { bytes, height: h, kbps: bitrateFor(h).kbps, minutes: window, channels, note };
};

/** The candidates `auto` tries, in the order most likely to work on this platform. */
export const encodersFor = (platform = process.platform) => (platform === 'win32' ? ['nvenc', 'qsv', 'amf'] : ['vaapi', 'nvenc']);

export function videoCodec(seg, preset = cfg.preset, height = cfg.height) {
  const { rate, buf } = bitrateFor(height);
  switch (hw.active) {
    case 'vaapi':
      return ['-c:v', 'h264_vaapi', '-b:v', rate, '-maxrate', rate, '-bufsize', buf, '-profile:v', 'main', '-g', '100', ...KEYFRAMES];
    case 'nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(cfg.crf + 1), '-b:v', '0', '-maxrate', rate, '-bufsize', buf,
        '-profile:v', 'main', '-g', '100', '-forced-idr', '1', ...KEYFRAMES];
    case 'qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-b:v', rate, '-maxrate', rate, '-bufsize', buf,
        '-profile:v', 'main', '-g', '100', ...KEYFRAMES];
    case 'amf':
      return ['-c:v', 'h264_amf', '-b:v', rate, '-maxrate', rate, '-bufsize', buf,
        '-profile:v', 'main', '-g', '100', '-forced-idr', '1', ...KEYFRAMES];
    default:
      return ['-c:v', 'libx264', '-preset', preset, '-crf', String(cfg.crf), '-maxrate', rate, '-bufsize', buf, '-profile:v', 'main',
        '-g', '100', '-keyint_min', '100', '-sc_threshold', '0', '-force_key_frames', `expr:gte(t,n_forced*${seg})`];
  }
}
/** Filter text appended after the last CPU filter so frames reach the encoder in the right form. */
export const videoTail = () => (hw.active === 'vaapi' ? ',format=nv12,hwupload' : '');
/** Global ffmpeg args that must come before the inputs. */
export const globalArgs = () => (hw.active === 'vaapi' ? ['-vaapi_device', hw.device] : []);

function testEncode(pre, vf, codec) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...pre, '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=25:d=1', '-vf', vf, '-frames:v', '10', ...codec, '-f', 'null', '-'];
    const p = spawn(cfg.ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-400)));
    const t = setTimeout(() => p.kill('SIGKILL'), 15000);
    p.on('error', (e) => { err += String(e); });
    p.on('close', (code) => { clearTimeout(t); resolve(code === 0 ? '' : (err.trim().split('\n').pop() || 'failed')); });
  });
}

/**
 * Whether this ffmpeg was built with `drawtext` - what every ident, caption and card needs, and what a
 * build without it silently loses. `null` is "not asked yet", which is what `/api/status` answers for the
 * first moment of a boot: the listing costs a spawn, so it never stands in front of the port.
 */
export const caps = { drawtext: null };

/** The rule, from `ffmpeg -filters` text, so the answer is testable without running ffmpeg. */
export const hasDrawtext = (listing) => /^\s*[\w.]+\s+drawtext\s/m.test(listing || '');

/**
 * Ask ffmpeg what it can filter with. A listing, not an encode: it prints and exits. Separate from
 * `detectHw` because `hwaccel=none` still needs the answer, and the two run side by side after `listen`.
 */
export function probeFilters(o = {}) {
  return new Promise((resolve) => {
    const p = spawn(o.ffmpeg || cfg.ffmpeg, ['-hide_banner', '-filters'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', (d) => (out = (out + d).slice(-40000)));
    const t = setTimeout(() => p.kill('SIGKILL'), 15000);
    let done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(t); caps.drawtext = v; resolve(v); };
    p.on('error', () => finish(null));
    p.on('close', (code) => finish(code === 0 ? hasDrawtext(out) : null));
  });
}

const tests = {
  vaapi: async () => {
    if (!fs.existsSync(hw.device)) return `no GPU device at ${hw.device} (pass /dev/dri into the container)`;
    return testEncode(['-vaapi_device', hw.device], 'format=nv12,hwupload', ['-c:v', 'h264_vaapi']);
  },
  nvenc: async () => {
    // the container needs the NVIDIA runtime's device node; a Windows desktop has the driver and no /dev
    if (process.platform !== 'win32' && !fs.existsSync('/dev/nvidiactl')) return 'no NVIDIA device (needs the NVIDIA container runtime)';
    return testEncode([], 'format=yuv420p', ['-c:v', 'h264_nvenc']);
  },
  // Windows' two built-in GPU encoders. Neither has a device file to look for, so the test encode *is* the check.
  qsv: async () => testEncode([], 'format=nv12', ['-c:v', 'h264_qsv']),
  amf: async () => testEncode([], 'format=nv12', ['-c:v', 'h264_amf']),
};

/** Choose an encoder. mode: 'auto' | 'none' | 'vaapi' | 'nvenc' | 'qsv' | 'amf'. */
export async function detectHw(mode = 'auto') {
  mode = process.env.VIDEODYNE_HWACCEL || process.env.WBTV_HWACCEL || mode || 'auto';
  hw.requested = mode;
  if (mode === 'none') { Object.assign(hw, { active: 'software', note: 'Hardware encoding is switched off.' }); return hw; }
  const order = mode === 'auto' ? encodersFor() : [mode];
  const fails = [];
  for (const m of order) {
    if (!tests[m]) continue;
    const err = await tests[m]();
    if (!err) { Object.assign(hw, { active: m, note: `Using ${LABELS[m] || m}.` }); console.log(`[hw] encoder: ${m}`); return hw; }
    fails.push(`${m}: ${err}`);
  }
  Object.assign(hw, { active: 'software', note: mode === 'auto' ? 'No usable GPU found, using the CPU (x264).' : `${fails.join('; ')}. Using the CPU (x264).` });
  console.log(`[hw] encoder: software (${fails.join('; ') || 'no GPU'})`);
  return hw;
}
