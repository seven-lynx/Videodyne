// The announcer: Piper voices installed into the profile, and the speech segments a promo is built from.
// A voice is used only when its binary and its model are both on disk (`ttsReady`), the segments for one
// promo are cached by their text so a rotation does not re-synthesise them, and `pruneCache` keeps that
// cache from growing for ever. Synthesis is queued through a limiter, because a machine already encoding
// a channel has no spare core for four voices at once, and the scheduler asks `ttsReady` before it puts a
// promo on air, so a missing voice costs the promo rather than the channel.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.js';
import { run, probe } from './media.js';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { verifyHash } from './tools.js';
import os from 'node:os';
import { LEAD_IN, SEG_GAP, WORDS_PER_SECOND } from './promo.js';
import { speakable } from './speech.js';

/**
 * Local text-to-speech with Piper (offline, free). Announcements are synthesised just in time and cached,
 * so we only ever pay for the ones that actually air on a channel somebody is watching.
 */

export const VOICES = {
  alan: { file: 'en_GB-alan-medium.onnx', label: 'Alan (British, male)' },
  jenny: { file: 'en_GB-jenny_dioco-medium.onnx', label: 'Jenny (British, female)' },
  // installed on demand from Settings (a one-off download kept in /config/voices); higher quality voices are bigger and a little slower.
  // `sha256` is the model's digest at the pinned revision below, checked before the bytes are loaded.
  cori: { file: 'en_GB-cori-high.onnx', label: 'Cori (British, female, high quality)', hf: 'en/en_GB/cori/high/en_GB-cori-high', mb: 114, sha256: '470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903' },
  northern: { file: 'en_GB-northern_english_male-medium.onnx', label: 'Northern English (male)', hf: 'en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium', mb: 63, sha256: '41199d55776c142c151e018cf77bea80ca5f01b7b834f81cd781df5b751bf2fb' },
  alba: { file: 'en_GB-alba-medium.onnx', label: 'Alba (Scottish, female)', hf: 'en/en_GB/alba/medium/en_GB-alba-medium', mb: 63, sha256: '1f9da809b6da1ef4190bb5dd6cce4f4af803274539e9cf9e0693085150bac3d7' },
  ryan: { file: 'en_US-ryan-high.onnx', label: 'Ryan (American, male, high quality)', hf: 'en/en_US/ryan/high/en_US-ryan-high', mb: 121, sha256: 'b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca' },
  lessac: { file: 'en_US-lessac-high.onnx', label: 'Lessac (American, female, high quality)', hf: 'en/en_US/lessac/high/en_US-lessac-high', mb: 114, sha256: '4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09' },
};

const cacheDir = () => path.join(cfg.configDir, 'tts');
const userVoiceDir = () => path.join(cfg.configDir, 'voices');
/** Where a voice's model lives: our own downloads first, then the ones baked into the image. */
const voicePath = (id) => {
  const file = (VOICES[id] || VOICES.alan).file;
  const mine = path.join(userVoiceDir(), file);
  return fs.existsSync(mine) ? mine : path.join(cfg.voiceDir, file);
};
const voiceInstalled = (id) => fs.existsSync(voicePath(id));

/**
 * Is the config beside this model one this Piper will load? It refuses a `phoneme_id_map` key that is
 * more than one codepoint - `piper.cpp` logs `"aɪ" is not a single codepoint (ids=161,)`, throws
 * `Phonemes must be one codepoint`, and the process aborts - so a voice carrying the diphthongs a
 * 2026 voice-library retrain introduced (`aɪ aʊ ɔɪ eɪ oʊ`) says nothing at all while looking
 * installed. Read from disk, never by running Piper: `npm test` has no engine to run.
 */
function usableModel(model) {
  try {
    const map = JSON.parse(fs.readFileSync(model + '.json', 'utf8')).phoneme_id_map || {};
    return !Object.keys(map).some((p) => Array.from(p).length !== 1);
  } catch { return false; } // no config beside the model is the same answer: it cannot be loaded
}

/** Can the engine actually speak with this voice? `ttsReady`, the scheduler and the status page all ask. */
export const voiceUsable = (id) => voiceInstalled(id) && usableModel(voicePath(id));

export function ttsStatus() {
  const available = fs.existsSync(cfg.piperBin);
  return {
    available,
    voices: Object.entries(VOICES).map(([id, v]) => {
      const installed = available && voiceInstalled(id);
      const usable = installed && usableModel(voicePath(id));
      return {
        id, label: v.label, installed, usable,
        // what Setup prints beside a voice it cannot use; empty when nothing is wrong with it
        problem: installed && !usable ? 'this voice model cannot be loaded by the installed speech engine' : '',
        installable: !!v.hf && !voiceInstalled(id), mb: v.mb || 0, installing: installing.has(id), error: installErrors.get(id) || '',
      };
    }),
  };
}
export const ttsReady = (voice) => fs.existsSync(cfg.piperBin) && voiceUsable(voice);

/** Words per second this voice really speaks at (measured when installed, with a safety margin); the announcement slot is sized from it. */
export function voiceSpeed(id) {
  try { const v = JSON.parse(fs.readFileSync(path.join(userVoiceDir(), (VOICES[id] || VOICES.alan).file + '.speed'), 'utf8')); if (v.wps > 0.8 && v.wps < 4) return v.wps; } catch { /* baked-in voices use the default */ }
  return WORDS_PER_SECOND;
}

const installing = new Set();
const installErrors = new Map();

// The catalog voices are fetched from one pinned commit of `rhasspy/piper-voices`, never `main` (a
// floating ref can point at different bytes tomorrow), and each model carries the sha256 of those bytes
// so the download is checked before it is loaded - the same rule the optional-binary installer states at
// `src/tools.js:27-43`: a digest is the only thing that makes a download safe to run. The digests are
// the LFS `oid` (the file's sha256) at this commit, and the commit is the repo's HEAD at that time.
export const VOICES_REV = '890beba2eedb4aa016bdea94cd4f8b0b47dfd359';
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/';
const voiceUrl = (v, ext) => `${HF}${VOICES_REV}/${v.hf}${ext}`;

const DOWNLOAD_TIMEOUT = 15 * 60 * 1000; // 15 minutes: a model runs to 121 MB on a slow line
const CONFIG_MAX = 1024 * 1024; // the config beside a model is a few KB of JSON, never near a megabyte

/** A stream gate that fails the download once more than `max` bytes have arrived, so a runaway body ends instead of filling the disk. */
function cap(max, label) {
  let n = 0;
  return new Transform({
    transform(chunk, _enc, cb) {
      n += chunk.length;
      if (n > max) { cb(Object.assign(new Error(`${label} is larger than the ${max}-byte cap`), { code: 'VOICE_TOO_LARGE' })); return; }
      cb(null, chunk);
    },
  });
}

async function download(url, dest, { timeout = DOWNLOAD_TIMEOUT, max = Infinity, want = null, fetchImpl = fetch } = {}) {
  const r = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  if (!r.ok || !r.body) throw new Error(`download failed (${r.status}) for ${path.basename(url)}`);
  const tmp = dest + '.part';
  // pipeline passes an error from EITHER end on (a connection dropped half way, or the size cap above),
  // where .pipe() left the install hanging for ever; the timeout above ends a stalled connection the same way.
  try { await pipeline(Readable.fromWeb(r.body), cap(max, path.basename(url)), fs.createWriteStream(tmp)); } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (e?.code === 'VOICE_TOO_LARGE') throw e;
    throw new Error(`download of ${path.basename(url)} was interrupted (${e?.cause?.code || e?.code || e?.message || e})`);
  }
  // The digest is checked on the staged bytes before the rename makes them live: a replaced or
  // intercepted upload cannot become a model this server loads.
  if (want && !verifyHash(fs.readFileSync(tmp), want)) { fs.rmSync(tmp, { force: true }); throw new Error(`${path.basename(url)} is not the model this app pins (sha256 mismatch), so it was not installed`); }
  fs.renameSync(tmp, dest);
}

/** Download a catalogue voice (model + config) into /config/voices, then time it so slots are sized right. */
export async function installVoice(id, o = {}) {
  const v = VOICES[id];
  if (!v?.hf) throw new Error('unknown voice');
  const dir = o.voiceDir || userVoiceDir();
  const fetchImpl = o.fetchImpl || fetch;
  const piperImpl = o.piper || piper;
  const probeImpl = o.probe || probe;
  const want = o.sha256 !== undefined ? o.sha256 : v.sha256;
  const timeout = o.timeout ?? DOWNLOAD_TIMEOUT;
  const model = path.join(dir, v.file);
  if (fs.existsSync(model)) return;
  if (installing.has(id)) throw new Error('already installing');
  installing.add(id); installErrors.delete(id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    await download(voiceUrl(v, '.onnx.json'), model + '.json', { timeout, max: CONFIG_MAX, fetchImpl });
    // The model behind that config is up to 121 MB and cannot say a word if the engine will not load
    // it, so the config is judged before the download that costs the disk and the wait.
    if (!usableModel(model)) throw new Error('this voice is one the installed speech engine cannot load, so it would say nothing');
    await download(voiceUrl(v, '.onnx'), model, { timeout, max: v.mb * 1024 * 1024, want, fetchImpl });
    // measure its pace on a typical announcement
    const sample = 'Up next on this channel is a comedy series about a group of friends, who share a house, and a great many misadventures. After that, it is the evening news.';
    const tmp = path.join(dir, `speed_${id}.wav`);
    await piperImpl(speakable(sample), id, tmp);
    const dur = (await probeImpl(tmp))?.duration || 0;
    fs.rmSync(tmp, { force: true });
    const wps = dur > 1 ? (sample.split(/\s+/).length / dur) * 0.9 : WORDS_PER_SECOND;
    fs.writeFileSync(model + '.speed', JSON.stringify({ wps: Number(wps.toFixed(3)), measured: Date.now() }));
  } catch (e) {
    for (const f of [v.file, v.file + '.json', v.file + '.part', v.file + '.json.part', v.file + '.speed']) fs.rmSync(path.join(dir, f), { force: true });
    installErrors.set(id, e.message);
    throw e;
  } finally { installing.delete(id); }
}

/**
 * Runs jobs at most `max` at a time. A job is skipped (rejects with 'cancelled') if `alive()` is false by the time its turn comes, so work
 * queued for a channel nobody is watching any more costs nothing.
 */
export function makeLimiter(max) {
  let active = 0;
  const waiting = [];
  const next = () => { while (active < max && waiting.length) { active++; waiting.shift()(); } };
  const run = async (fn, alive) => {
    await new Promise((res) => { waiting.push(res); next(); });
    try {
      if (alive && !alive()) throw new Error('cancelled');
      return await fn();
    } finally { active--; next(); }
  };
  run.stats = () => ({ running: active, waiting: waiting.length });
  return run;
}
const limit = makeLimiter(2); // at most two Piper processes at once
export const speechQueue = () => limit.stats();

function piper(text, voice, outFile) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.piperBin, ['--model', voicePath(voice), '--output_file', outFile, '--length_scale', '1.05', '--sentence_silence', '0.2'],
      { stdio: ['pipe', 'ignore', 'pipe'], cwd: path.dirname(cfg.piperBin) });
    try { os.setPriority(p.pid, 15); } catch { /* background work: always yield the CPU to the live streams */ }
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-500)));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && fs.existsSync(outFile) ? resolve() : reject(new Error(`piper exit ${code}: ${err}`))));
    p.stdin.end(text + '\n');
  });
}

/** One sentence of speech -> wav file (cached by content). */
async function synth(raw, voice, alive) {
  const text = speakable(raw); // numbers, years, abbreviations and punctuation the way a person would say them
  const key = crypto.createHash('sha1').update(`${voice}|1.05|${text}`).digest('hex');
  fs.mkdirSync(cacheDir(), { recursive: true });
  const file = path.join(cacheDir(), `s_${key}.wav`);
  if (fs.existsSync(file)) return file;
  await limit(async () => {
    if (!fs.existsSync(file)) { const tmp = file + '.tmp.wav'; await piper(text, voice, tmp); fs.renameSync(tmp, file); }
  }, alive);
  return file;
}

const inflight = new Map();
const narrationKey = (segments, voice) => crypto.createHash('sha1').update(`${voice}|${JSON.stringify(segments.map((s) => speakable(s.text)))}`).digest('hex');

/** The narration if it has already been generated (no synthesis, returns immediately); otherwise null. */
export function cached(segments, voice) {
  try {
    const meta = path.join(cacheDir(), `p_${narrationKey(segments, voice)}.json`);
    if (!fs.existsSync(meta)) return null;
    const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
    return fs.existsSync(m.file) ? m : null;
  } catch { return null; }
}

/**
 * Narration for one announcement -> { file, dur, cues:[{label,title,start,end}] } (cues are seconds from the start).
 * Returns null if speech isn't available; callers then play the picture without a voice.
 */
export function prepare(promoId, segments, voice, alive) {
  if (!ttsReady(voice)) return Promise.resolve(null);
  const key = narrationKey(segments, voice);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const meta = path.join(cacheDir(), `p_${key}.json`);
    if (fs.existsSync(meta)) { const m = JSON.parse(fs.readFileSync(meta, 'utf8')); if (fs.existsSync(m.file)) return m; }
    const wavs = await Promise.all(segments.map((s) => synth(s.text, voice, alive)));
    const durs = await Promise.all(wavs.map(async (w) => (await probe(w))?.duration || 0));
    const out = path.join(cacheDir(), `p_${key}.wav`);
    // lead-in silence, then each announcement followed by a short pause
    const args = ['-hide_banner', '-loglevel', 'error', '-y'];
    wavs.forEach((w) => args.push('-i', w));
    const chains = wavs.map((_, i) => {
      const pre = i === 0 ? `adelay=${Math.round(LEAD_IN * 1000)}:all=1,` : '';
      return `[${i}:a]aresample=22050,${pre}apad=pad_dur=${i < wavs.length - 1 ? SEG_GAP : 0.6}[a${i}]`;
    });
    const filter = chains.join(';') + ';' + wavs.map((_, i) => `[a${i}]`).join('') + `concat=n=${wavs.length}:v=0:a=1[out]`;
    args.push('-filter_complex', filter, '-map', '[out]', out);
    const r = await run(cfg.ffmpeg, args, { timeout: 60000 });
    if (r.code !== 0) throw new Error('narration mix failed: ' + r.err);
    let t = LEAD_IN;
    const cues = segments.map((s, i) => {
      const start = t;
      t += durs[i] + (i < wavs.length - 1 ? SEG_GAP : 0.6);
      return { label: s.label, title: s.title, start, end: t };
    });
    const m = { file: out, dur: t, cues };
    fs.writeFileSync(meta, JSON.stringify(m));
    return m;
  })().finally(() => setTimeout(() => inflight.delete(key), 60000));
  inflight.set(key, job);
  return job;
}

/**
 * For the Settings page: a short sample in the chosen voice. It throws the sentence the page should
 * show - not installed, a model the engine cannot load, or the engine failing - because a sample that
 * silently says nothing is how a broken voice goes unnoticed until it airs.
 */
export async function sample(voice) {
  const label = (VOICES[voice] || VOICES.alan).label;
  if (!fs.existsSync(cfg.piperBin)) throw new Error('the speech engine (Piper) is not installed on the machine running the server');
  if (!voiceInstalled(voice)) throw new Error(`${label} is not installed`);
  if (!usableModel(voicePath(voice))) throw new Error(`${label} is a voice model this speech engine cannot load, so it would say nothing`);
  try {
    return await synth("Up next on W B T V, a classic from 1984. After that, it's Doctor Who, season 3, at 9pm.", voice);
  } catch (e) {
    console.error(`[tts] the sample failed for ${voice}: ${e.message}`);
    throw new Error(`the speech engine failed while speaking with ${label}`);
  }
}

/** Drop cached speech nobody has asked for in a few days. */
export function pruneCache(maxAgeDays = 3) {
  try {
    const cut = Date.now() - maxAgeDays * 86400000;
    for (const f of fs.readdirSync(cacheDir())) {
      const p = path.join(cacheDir(), f);
      if (fs.statSync(p).mtimeMs < cut) fs.rmSync(p, { force: true });
    }
  } catch { /* no cache yet */ }
}
