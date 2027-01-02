// One `Broadcaster` per channel, and the ffmpeg child behind a live stream. It builds the filtergraph
// (ident, programme, advert, closedown, failure slate), spawns ffmpeg to write HLS segments into the
// channel's own folder under the config's tmp dir, and decides what a viewer's connection may cost: a
// dropped one is ridden out, and one viewer leaving never ends the stream for everyone else. The folder
// is wiped before a run and the files behind it are reaped, so a channel that dies leaves nothing
// playable behind, and every command and stderr line passes `hideKeys` before it is logged.

import { spawn } from 'node:child_process';
import { videoCodec, videoTail, globalArgs, bitrateFor } from './hw.js';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, hideKeys } from './config.js';
import { probe, firstPts } from './media.js';
import { popupLead } from './channels.js';
import { REEL } from './scheduler.js';
import { getSettings } from './db.js';
import { adPlayable } from './ads.js';
import { logoFor } from './logos.js';
import { prepare as prepareNarration, cached as cachedNarration } from './tts.js';
import { findLyrics, buildAss, fontFamily, parseLyrics } from './lyrics.js';
import { resolveMedia, isRemote, remoteLyrics, storedStreamInfo } from './mediaserver.js';
import { popupSubtitle } from './popups.js';
import { warmFacts } from './popup-sources.js';
import { select as selectStreams, subtitleFilter, filterPath, stageAsset, announceVolume, subtitleSources, webvttFor } from './streams.js';
import { parseCues, segmentVtt, MPEG_TS_CLOCK } from './webvtt.js';
import { openLive, forgetLive, isUrl } from './iptv.js';
import { isYtPath, playableFor, forgetYt } from './youtube.js';
import { getBlockAt, ensureChannelSchedule, skipBreak as cutBreak, nextTrack as cutNext } from './scheduler.js';
import { RunChain } from './run-chain.js';
import { liftPriority, encoderPriority } from './priority.js';
import { createSpeedWatch, statsArgs, BAD_SECONDS } from './encoder-speed.js';
const SEG_SECONDS = 4;
const AUDIO_GROUP = 'aud';
const SUB_GROUP = 'subs'; // the subtitle group the master names beside the audio one (A6)
export const SUB_STAMP = MPEG_TS_CLOCK; // the ticks one second of a cue file's stream time is written in
const AUDIO_CODEC_KBPS = 128;
/**
 * Start one encoder and raise it to above-normal before it does any work.
 *
 * A live encoder reads its input at real time, so a child that waits for a core while the machine is busy
 * loses time it can never make back: the newest segment stands still and every player behind it drains its
 * buffer. The raise is the whole protection, and a refused one is a line in the log and nothing else - the
 * run is already started and a channel must air at the priority it inherited rather than not at all.
 */
export function spawnEncoder(args, { ffmpeg = cfg.ffmpeg, note = null, spawnFn = spawn, priority = null, set = null } = {}) {
  const child = spawnFn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  if (!priority) return child; // switched off: VIDEODYNE_ENCODER_PRIORITY=0
  // `pid` is undefined when the spawn itself failed: there is no child to raise, and its 'error' says why
  if (child?.pid) liftPriority(child.pid, { priority, note, set });
  return child;
}
const probeMemo = new Map(); // file -> { at, info }: remembering what a file contains saves a slow network-share round trip on every tune-in
async function probeFile(file) {
  const hit = probeMemo.get(file);
  if (hit && Date.now() - hit.at < 3600 * 1000) return hit.info;
  const info = await probe(file);
  if (info) { probeMemo.set(file, { at: Date.now(), info }); if (probeMemo.size > 2000) probeMemo.delete(probeMemo.keys().next().value); }
  return info;
}

/**
 * What ffmpeg will find in a piece: the stream facts a media-server scan stored for an `ms://` item, or an
 * ffprobe of the resolved path. Trusting the stored facts keeps a relay hiccup from making `hasAudio` false and
 * airing a program silent (#30); a row with no facts still probes, and a local file always does.
 */
export async function contentInfo(db, stored, file, probeFn = probeFile) {
  if (isRemote(stored)) {
    const info = storedStreamInfo(db, stored);
    if (info) return info;
    // A media-server row with no stored facts is still not a local file: probing its URL reads a relay hiccup as a
    // file with no audio, and the programme airs silent. Assume sound and let ffmpeg take the file's default track,
    // which is the one a viewer would hear in Plex, and keep the runtime so a block is not cut short (PLEX2/P7).
    let duration = 0;
    try { duration = Number(db.prepare('SELECT runtime FROM items WHERE path=?').get(stored)?.runtime) || 0; } catch { /* no such row */ }
    return { duration, size: 0, hasVideo: true, hasAudio: true, vcodec: '', acodec: '', audio: [], subs: [] };
  }
  return probeFn(file);
}
const firstOf = (json) => { try { return JSON.parse(json || '[]')[0] || ''; } catch { return ''; } };
let instances = 0; // every broadcaster gets its own folder, so a stopping one can never delete the files of its successor
const LEAD = 10;        // seconds of video we keep buffered ahead of the wall clock
// how far ahead the pop-up prefetch looks (POP P6/P11): every track in this window should be warm before it airs
const POPUP_HORIZON = 60 * 60;
const WINDOW = 6;       // segments advertised in the live playlist
// What the advertised window gives a player to hold against a standstill. A live encoder that is starved - or
// held for a moment by the disk, the GPU or the network - stops adding segments, and the player's buffer is
// the only thing still moving. Measured on the owner's server, one standstill was 17.3 s, and the 24 s window
// left 10 s of buffer against it: a 24 s window keeps 1 s of margin for the poll it is read on, so a stall
// longer than about 14 s empties the picture. Seven segments more is 28 s of margin, which is the measured
// standstill and half again, and the pause/rewind setting only ever raises it.
export const STALL_SLACK = 28;
// The reaper's window: no playlist request from a viewer for this long, and it is forgotten. A player keeps the
// segments it plays next - six 4 second ones is what the live window always holds - and asks for nothing until
// it wants the one after them: 24 seconds of quiet, which the 25 second wait this replaces did not clear, so the
// channel stopped under a picture that was still playing. Twice the base window's playing time is past any
// buffer a player holds, and still ends the channel of a viewer that went without asking to leave.
const IDLE_MS = 2 * WINDOW * SEG_SECONDS * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The -readrate a piece is read at, as the command line carries it: 1 unless paceFor slowed it. */
export function rateArg(b) { return String(Number((Number(b?.readrate) || 1).toFixed(3))); }
/**
 * How many seconds before the end of the run on air the next one starts: the time this channel's runs took from
 * spawn to first segment (the worst of the last few), less one target duration - the listing cadence already
 * pays for that one - plus a second of margin. 7.2 s measured on the server gives 4.2 s. Clamped, because a
 * channel that measured nothing sensible must neither start two encoders all the time nor never.
 */
export function preRollFor(firstSegsMs) {
  const worst = Math.max(0, ...firstSegsMs.map(Number).filter(Number.isFinite)) / 1000;
  return Math.min(12, Math.max(3, worst - SEG_SECONDS + 1));
}
/** Lyrics a media server holds for a track, in the same shape findLyrics returns. */
async function serverLyrics(db, stored) {
  const r = await remoteLyrics(db, stored);
  if (!r) return null;
  if (r.synced?.length >= 2) return { synced: r.synced };
  return r.text ? parseLyrics(r.text) : null;
}
// media-server stream URLs carry the API key, token or salt (see `src/config.js`), so they are redacted here too:
// this module keeps exporting it because the broadcaster is where a URL reaches ffmpeg's command line.
export { hideKeys };

/** The segments one HLS media playlist lists, in order: `{ dur, file }` for every EXTINF + URI pair. */
export function parseHlsSegments(text) {
  const found = [];
  const lines = String(text ?? '').split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    const m = lines[i].match(/^#EXTINF:([\d.]+)/);
    if (m && /\.ts\s*$/.test(lines[i + 1])) found.push({ dur: parseFloat(m[1]), file: lines[i + 1].trim() });
  }
  return found;
}

/** The audio streams to publish, chosen track first so rendition 0 is the one `choose()` picked. */
export function audioOrder(audio = [], picked = 0) {
  const n = audio.length;
  if (!n) return [];
  const first = Number.isInteger(picked) && picked >= 0 && picked < n ? picked : 0;
  return [first, ...Array.from({ length: n }, (_, i) => i).filter((i) => i !== first)];
}

/** One video variant plus one AAC rendition per audio stream, the group ffmpeg writes as EXT-X-MEDIA. */
export function varStreamMap(count = 1) {
  const n = Math.max(1, Number(count) || 1);
  const parts = [`v:0,agroup:${AUDIO_GROUP},name:v`];
  for (let i = 0; i < n; i++) parts.push(`a:${i},agroup:${AUDIO_GROUP},name:a${i}${i === 0 ? ',default:yes' : ''}`);
  return parts.join(' ');
}

/** The live master playlist: every audio rendition, every subtitle rendition, then the video variant. */
export function masterPlaylist(tracks = [], { bandwidth = 0, width = 0, height = 0, subs = [] } = {}) {
  const list = tracks.length ? tracks : [{ name: 'Default', lang: '' }];
  const esc = (s) => String(s ?? '').replace(/["\r\n]/g, ' ').trim();
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  list.forEach((t, i) => {
    const name = esc(t.name || (i === 0 ? 'Default' : `Track ${i + 1}`)) || `Track ${i + 1}`;
    const lang = t.lang ? `,LANGUAGE="${esc(t.lang)}"` : '';
    lines.push(`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="${AUDIO_GROUP}",NAME="${name}"${lang},DEFAULT=${i === 0 ? 'YES' : 'NO'},AUTOSELECT=${i === 0 ? 'YES' : 'NO'},URI="index.m3u8?r=a${i}"`);
  });
  const subList = Array.isArray(subs) ? subs : [];
  subList.forEach((t, i) => {
    const name = esc(t.name || `Subtitle ${i + 1}`) || `Subtitle ${i + 1}`;
    const lang = t.lang ? `,LANGUAGE="${esc(t.lang)}"` : '';
    lines.push(`#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="${SUB_GROUP}",NAME="${name}"${lang},DEFAULT=${i === 0 ? 'YES' : 'NO'},AUTOSELECT=${i === 0 ? 'YES' : 'NO'},FORCED=NO,URI="index.m3u8?r=s${i}"`);
  });
  const rate = (Number(bandwidth) || 0) + AUDIO_CODEC_KBPS * list.length;
  const subsAttr = subList.length ? `,SUBTITLES="${SUB_GROUP}"` : '';
  lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${rate * 1000},RESOLUTION=${width}x${height},CODECS="avc1.4d401f,mp4a.40.2",AUDIO="${AUDIO_GROUP}"${subsAttr}`, 'index.m3u8?r=v');
  return lines.join('\n') + '\n';
}

/** Put the viewer and key on the rendition URIs a master names, and the key on every segment URI. */
export function rewritePlaylist(text, { key = '', v = '' } = {}) {
  let out = String(text ?? '');
  const q = [v && `v=${encodeURIComponent(v)}`, key && `key=${encodeURIComponent(key)}`].filter(Boolean).join('&');
  if (q) {
    out = out.replace(/URI="(index\.m3u8\?r=[a-z][a-z0-9]*)"/g, (_, u) => `URI="${u}&${q}"`)
      .replace(/^(index\.m3u8\?r=[a-z][a-z0-9]*)$/gm, `$1&${q}`);
  }
  if (key) out = out.replace(/^(.*\.(?:ts|vtt))$/gm, `$1?key=${encodeURIComponent(key)}`);
  return out;
}

const PARKED_CAP = 200;  // files the OS is holding: the live window is bounded, so this is slack, not a target
const PARKED_TRIES = 10; // syncs a parked file is retried in before it is reported and left to the shutdown

/**
 * Which viewers to forget, and whether the channel has anybody left.
 *
 * A viewer is counted by the playlist request it makes (`src/server.js`), so a paused picture - which makes
 * none - was forgotten inside the buffer it was playing, and the channel stopped under it, deleting the window
 * it had paused in. `hold` records the moment a declared pause lapses, and until then the viewer stays; past it,
 * it is forgotten like any other. A viewer that is not paused is quiet as long as the buffer it was handed
 * lasts - `IDLE_MS` - so the rule holds without an encoder, the way `createReaper` below does for files.
 */
export function reapViewers({ viewers, paused = new Map(), now = Date.now(), idleMs = IDLE_MS }) {
  const forget = [];
  for (const [v, at] of viewers) if (at < now - idleMs && (paused.get(v) || 0) < now) forget.push(v);
  return { forget, stop: viewers.size - forget.length === 0 };
}

/**
 * Segment files the OS will not let go of yet. Windows refuses the unlink (EPERM, or EBUSY) while another
 * program still has the file open, and by then the segment has already left the playlist - so nothing would
 * ever ask again and the live folder would grow for the life of the channel. Park it, try again on the next
 * sync, and say so once when it never comes free: a leak nobody logged is a leak nobody can see. The folder
 * is removed after the encoder reports close, one more time if the OS still holds it, and any folder a stopped
 * run left is swept when the channel next tunes in.
 */
export function createReaper({ rm = (file) => fs.rmSync(file, { force: true }), cap = PARKED_CAP, tries = PARKED_TRIES, log = (msg) => console.error(msg) } = {}) {
  const parked = new Map(); // file -> drain attempts still owed
  const held = (err) => err?.code === 'EBUSY' || err?.code === 'EPERM';
  // true: gone, or gone as far as this process can tell. false: the OS is still holding it.
  const unlink = (file) => {
    try { rm(file); return true; }
    catch (err) {
      if (held(err)) return false;
      log(`live: ${file} could not be removed (${err?.code || err}), leaving it in the live folder`);
      return true;
    }
  };
  return {
    /** Remove one file now, parking it while the OS holds it. */
    drop(file) {
      if (unlink(file)) { parked.delete(file); return; }
      if (parked.size >= cap) parked.delete(parked.keys().next().value);
      parked.set(file, tries);
    },
    /** One more attempt at everything parked; called from the playlist sync. */
    drain() {
      for (const [file, left] of [...parked]) {
        if (unlink(file)) { parked.delete(file); continue; }
        if (left > 1) { parked.set(file, left - 1); continue; }
        parked.delete(file);
        log(`live: ${file} stayed locked through ${tries} retries, left in the live folder until the channel stops`);
      }
    },
    pending: () => parked.size,
  };
}

/**
 * Which card a piece that produced nothing gets. A channel that has not put a frame on air yet is still
 * tuning in - a music channel's first `yt:` resolve is cold, and one that fails is retried - so it gets the
 * silent `runTuning` card rather than the test card's bars and tone. `COLD_CARD_TRIES` bounds that: a
 * channel this cold for this long has something wrong with it, and the test card is the honest answer.
 * After the first frame, the test card answers every failure. Pure, so a test holds the rule without an
 * encoder, the way `reapViewers` above it does.
 */
export const COLD_CARD_TRIES = 2;
export function pickCard({ aired = false, coldFails = 0, cap = COLD_CARD_TRIES } = {}) {
  return !aired && coldFails < cap ? 'tuning' : 'test';
}

/**
 * How long a channel with nothing on air yet may spend preparing its first piece before the tuning card
 * covers the wait, and how much of the slot that card takes.
 *
 * The playlist route holds a cold channel's first request for 9 seconds, then up to 25, and answers 503
 * when no segment exists (`src/server.js`). A cold `yt:` resolve plus the ffprobe of the address behind it
 * can take longer than either, and the viewer then has a black screen and a tuning line instead of a
 * channel - so the card goes out after two seconds, well inside the route's first window, and the resolve
 * carries on behind it. Six seconds is one segment and a half of a four-second encoder, enough for the
 * playlist to answer.
 */
export const COLD_COVER_MS = 2000;
export const COLD_CARD_SECONDS = 6;

/**
 * One Broadcaster per watched channel. It walks the persisted schedule in real time and
 * pipes each block through ffmpeg into one continuous live HLS stream. Every viewer of a
 * channel shares it, exactly like a real broadcast. It shuts itself down when nobody watches.
 */
export class Broadcaster {
  constructor(db, channelId, onStop) {
    this.db = db; this.id = channelId; this.onStop = onStop;
    this.tag = `${channelId}_${++instances}`;
    this.dir = path.join(cfg.tmpDir, 'live', this.tag);
    this.segs = [];        // { g, file, dur, audio, disc, discBefore } - file is the video variant, audio[] the renditions
    this.audioTracks = []; // channel-wide audio rendition metadata: { name, lang }, index = rendition
    this.subTracks = [];  // the subtitle renditions the newest subtitled piece offered: { name, lang }, index = rendition (A6)
    this.gCounter = 0; this.discCounter = 0;
    this.runs = []; this.runNo = 0; this.proc = null;
    this.procs = new Set(); // every child this channel has started and not seen close: stop(), Skip ads and Next song end them all
    // The overlap: the next piece's encoder starts `chain.preRoll` seconds before the one on air runs out, so the
    // edge of the playlist keeps moving while it boots. The pre-roll is what this channel measured (noteFirstSegment).
    this.overlap = true;
    this.firstSegs = [7200]; // ms from spawn to the first segment, the last few runs: 2.0 s to start + 5.2 s measured on the server
    this.chain = new RunChain({ preRoll: preRollFor(this.firstSegs), maxConcurrent: 2 });
    this.tailRun = null; this.lastEnd = 0; this.lastOutNo = 0; // the stream clock: where the run after the last one starts
    this.skipGen = 0; this.skipFrom = 0; this.loopCursor = 0; this.releasedEarly = false;
    this.readrate = 1; // how fast the piece being built is read: below 1 only while the schedule is ahead of its lead (paceFor)
    this.retire = createReaper(); // segments the OS would not release yet: see createReaper
    // What the encoder says about keeping up (`src/encoder-speed.js`): three slow samples in a row is one named
    // line and a flag on the channel, and 15 s under 0.8x drops the run and re-anchors it through the pre-roll
    // rather than waiting for a child that will never catch up. `this.watch` is a seam a test holds.
    this.watch = createSpeedWatch({
      onSlow: (line) => { this.lastSlow = Date.now(); console.log(`[ch${this.id}] ${line}`); },
      onFast: (line) => console.log(`[ch${this.id}] ${line}`),
      onSick: () => this.lagCut(`under 0.8x for ${BAD_SECONDS}s`),
    });
    this.lagGen = 0; this.lagging = false; // set while a lagged run is being dropped, cleared by the loop
    this.lastSlow = 0; // when the encoder was last named slow, for the status line
    // the encoder's own start-up shift: what its first packet adds to the instant it was asked to start, which
    // the cue files are stamped with once it is known (measureShift), and the first instant asked for
    this.mediaShift = null; this.shiftTried = false; this.shiftAskedAt = null;
    this.ptsOf = (file) => firstPts(file); // a seam: a unit test answers instead of an ffprobe
    // what starts an encoder: a seam a test holds, because a unit test has no ffmpeg and no GPU behind it.
    // The child is raised to above-normal the moment it is spawned (`src/priority.js`): real-time work that
    // loses its share of a busy CPU falls behind its own input clock and never catches up, and the edge stops.
    this.spawnEncoder = (args) => spawnEncoder(args, { note: (line) => this.priorityNote(line), priority: cfg.encoderPriority ? encoderPriority() : null });
    this.priorityRefused = 0; // children the OS would not raise: the one line below is logged once
    // start's wipe of this.dir: injected by a test, because a folder a player still holds cannot be made on demand
    this.rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    // How long stop() waits for the encoder to report close before it tries the folder anyway, and how long
    // a folder the OS still holds is left before one more attempt. A test shortens both.
    this.stopHoldMs = 2000;
    this.stopDelayMs = 500;
    this.stopRetryMs = 5000;
    // What turns a stored item path into something ffmpeg can open, and how long a channel that has put
    // nothing on air yet may wait for it before its card covers the wait (`coldState`). Both are seams a
    // test holds, the way `rm` is: a real cold resolve is a network and a binary, and a unit test has neither.
    // the height a `yt:` video is fetched at is the owner's setting, read once per channel: it is a preference,
    // not something a programme's airing can change under it (`src/yt-format.js`)
    const ytHeight = Number(getSettings(db).maxYtHeight) || 1080;
    this.playable = (stored) => playableFor(db, stored, { maxHeight: ytHeight });
    this.coldCoverMs = COLD_COVER_MS;
    this.streamTime = 0; this.stopped = false;
    this.skipTo = 0; // set by skipBreak(): the instant the loop should carry on from after a cut break
    // What the picture was at a media time, one entry per encoded piece and in the same clock the player's
    // own `currentTime` runs on: `{ from, to, planned, kind, ad }`. `streamTime` is the anchor, so an entry
    // opens when its PTS does and closes when the encoder says how much it made (runFfmpeg, `pieceAt`).
    this.timeline = [];
    this.pendingPiece = null; // set by the loop for the piece the next run encodes: runFfmpeg turns it into that entry
    this.viewers = new Map();
    this.paused = new Map(); // viewer -> the moment its declared pause lapses: see hold()
    this.startedAt = Date.now();
    this.marks = {}; this.firstKind = '';
    this.aired = false; this.coldFails = 0; // has a piece put a frame on air, and the cold failures since: see pickCard
    // the live playlist advertises this many segments; the more, the further back viewers can pause/rewind
    const mins = Number(getSettings(db).pauseBufferMinutes) || 0;
    this.windowSegs = Math.max(WINDOW, Math.ceil(STALL_SLACK / SEG_SECONDS), Math.round((mins * 60) / SEG_SECONDS));
    // the same setting's other half ("how long you can pause live TV"): how long a paused viewer is held
    this.pauseSec = Math.max(0, Math.round(mins * 60));
  }

  /**
   * What this channel says about its encoder on a status page: its last speed from ffmpeg's own progress line,
   * whether it has been behind long enough to name, and the worst it has read since start (`priorityNote`'s
   * partner: the speed is the evidence that the priority was needed).
   */
  encoderState() {
    const s = this.watch.state();
    return { ...s, behind: !!s.behind, lastSlow: this.lastSlow || 0 };
  }

  /**
   * The encoder's refusal to be raised, said once per channel rather than once per run: a priority the OS
   * will not grant costs the protection it offers, never the channel, so it never ends a run either.
   */
  priorityNote(line) {
    this.priorityRefused++;
    if (this.priorityRefused === 1) console.log(`[ch${this.id}] encoder priority: ${line}`);
  }

  /**
   * Is the piece ready to air inside the cold-start budget?
   *
   * `'ready'` is a file that resolved and whose facts were read. `'nothing'` is an address that answered
   * nothing - a withdrawn key, a video YouTube will not serve - and the loop's own failure path (a card,
   * then the test card after `COLD_CARD_TRIES`) is the honest answer to that. `'waiting'` is work still
   * going on: the resolve is cold, or the probe behind it is. Only the last one is covered by the card, so
   * a channel whose pieces are broken still reaches the test card instead of covering for ever.
   */
  async coldState(stored) {
    const work = (async () => {
      const file = await this.playable(stored);
      if (!file) return 'nothing';
      const info = await contentInfo(this.db, stored, file);
      return info ? 'ready' : 'nothing';
    })().catch(() => 'nothing');
    const budget = new Promise((r) => setTimeout(() => r('waiting'), this.coldCoverMs));
    return Promise.race([work, budget]);
  }

  /** Cold-start timing: logs one line the first time the channel has 3 segments, so slow tune-ins can be explained. */
  mark(name) {
    if (name in this.marks) return;
    this.marks[name] = Date.now() - this.startedAt;
    if (name === 'seg3') {
      const m = this.marks, f = (k) => (k in m ? (m[k] / 1000).toFixed(1) + 's' : '-');
      const slow = m.seg3 > 6000;
      if (slow || process.env.VIDEODYNE_DEBUG || process.env.WBTV_DEBUG) console.log(`[ch${this.id}] tune-in ${f('seg3')}${slow ? ' (slow)' : ''}: schedule ${f('block')}, file probe ${f('probe')}, ffmpeg start ${f('spawn')}, 1st segment ${f('seg1')} [${this.firstKind}]`);
    }
  }

  start() {
    this.dlog('start');
    // A viewer's player can still hold a segment of the previous run: retry the wipe the way stop() does, and if the
    // folder still will not go take the next number instead of throwing - a folder that cannot be cleaned must not
    // cost the channel.
    if (!clearLiveFolder(this.dir, { rm: this.rm, id: this.id })) this.nextFolder();
    this.sweepSiblings();
    fs.mkdirSync(this.dir, { recursive: true });
    const kind = this.db.prepare('SELECT kind FROM channels WHERE id=?').get(this.id)?.kind;
    (kind === 'live' ? this.loopLive() : this.loop()).catch((e) => console.error(`[ch${this.id}] broadcaster crashed`, e));
    // The loop only looks ahead when a piece starts, and a programme can be one 40 minute piece: also look on the wall clock, so the
    // next announcement's voice-over is generated well before it airs.
    this.warmTimer = setInterval(() => { this.warmNarration(Date.now() / 1000 + LEAD); this.warmStreams(Date.now() / 1000 + LEAD); this.warmPopups(Date.now() / 1000 + LEAD); }, 15000);
    this.reaper = setInterval(() => {
      const { forget, stop } = reapViewers({ viewers: this.viewers, paused: this.paused, now: Date.now() });
      for (const v of forget) { this.viewers.delete(v); this.paused.delete(v); }
      if (stop && Date.now() - this.startedAt > 25000) this.stop();
    }, 5000);
  }

  /** A request that means somebody is watching: it renews the viewer and ends any pause it asked for. */
  touch(viewer) {
    const v = viewer || 'anon';
    this.viewers.set(v, Date.now());
    this.paused.delete(v);
  }

  /**
   * A viewer that has paused. It renews the viewer and keeps it for `sec` seconds, so the reaper does not
   * forget it and stop the channel - which would delete the window it paused in. `sec` 0 is no hold, and the
   * next ordinary request (`touch`) ends it, because a viewer fetching the playlist is watching again.
   */
  hold(viewer, sec) {
    const v = viewer || 'anon';
    this.viewers.set(v, Date.now());
    if (sec > 0) this.paused.set(v, Date.now() + sec * 1000); else this.paused.delete(v);
  }

  leave(viewer) {
    const v = viewer || 'anon';
    this.viewers.delete(v);
    this.paused.delete(v);
    if (!this.viewers.size) this.stop();
  }

  dlog(...a) { if (process.env.VIDEODYNE_DEBUG || process.env.WBTV_DEBUG) console.log(`[bc ${this.tag}]`, ...a); }

  /** A timer that does not keep the process alive on its own; a test can still await its effect. */
  defer(fn, ms) {
    const timer = setTimeout(fn, ms);
    timer.unref?.();
    return timer;
  }

  /**
   * Remove this run's folder. A handle the OS still holds is retried once after `stopRetryMs` before the
   * folder is called left behind: a single attempt is what let a 40 MB folder survive build 31's proof.
   */
  removeFolder() {
    try {
      this.rm(this.dir);
      return;
    } catch (err) {
      if (err?.code !== 'EBUSY' && err?.code !== 'EPERM') {
        console.error(`[ch${this.id}] live ${this.dir} could not be removed (${err?.code || err})`);
        return;
      }
    }
    this.defer(() => {
      try { this.rm(this.dir); }
      catch (err) { console.error(`[ch${this.id}] live folder ${this.dir} left behind: ${err?.code || err}`); }
    }, this.stopRetryMs);
  }

  /**
   * The channel's other live folders, from instances that have stopped: this is the backstop the one-shot
   * stop removal could not be. `tuneIn` keeps one Broadcaster per channel, so a sibling is never live; a
   * folder still held is skipped rather than reported, because the stop that owns it owes the retry.
   */
  sweepSiblings() {
    const parent = path.dirname(this.dir);
    const mine = path.basename(this.dir);
    let entries;
    try { entries = fs.readdirSync(parent, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === mine || !entry.name.startsWith(`${this.id}_`)) continue;
      try { this.rm(path.join(parent, entry.name)); }
      catch (err) {
        if (err?.code !== 'EBUSY' && err?.code !== 'EPERM') {
          console.error(`[ch${this.id}] stale live folder ${path.join(parent, entry.name)} could not be removed (${err?.code || err})`);
        }
      }
    }
  }

  stop() {
    if (this.stopped) return;
    this.dlog('stop', String(new Error().stack).split('\n').slice(2, 4).join(' <- ').replace(/\s+/g, ' '));
    this.stopped = true;
    this.timeline = []; // a stopped channel is on nothing: `watching` answers no advert rather than a stale one
    clearInterval(this.reaper); clearInterval(this.warmTimer);
    const kids = this.children().filter((c) => c.exitCode == null && typeof c.once === 'function');
    this.killAll();
    // The encoders are what hold the segment files open. Delete only after every one reports close, with a cap for
    // a child that never reports; a folder that survives the retry is swept when the channel next tunes in.
    const remove = () => this.removeFolder();
    if (kids.length) {
      let done = false, left = kids.length;
      const go = () => { if (!done) { done = true; remove(); } };
      for (const c of kids) c.once('close', () => { if (--left <= 0) go(); });
      this.defer(go, this.stopHoldMs);
    } else {
      this.defer(remove, this.stopDelayMs);
    }
    this.onStop?.(this.id);
  }

  /** Every encoder this channel has alive: the set, and the newest one for a caller that only holds that. */
  children() { return [...new Set([...this.procs, this.proc].filter(Boolean))]; }

  /**
   * The encoder is too far behind to catch up: end its run and let the loop start the next piece at the tail of
   * what actually aired.
   *
   * This is the pre-roll path the overlap already owns (`RunChain`), used for its other purpose. Nothing is cut
   * from the schedule and no viewer loses a segment that had aired: the newest listed segment closes where it
   * closed, and the next run's first segment - its own discontinuity - starts right after it. The run after the
   * lagged one, if a pre-roll had already opened it, was built on a lead this child never reached, so it is
   * dropped and the loop builds the piece again from the tail (`skipFrom` is left alone: the loop's own cursor
   * is what the new run starts from).
   *
   * `lagging` is on for the instant the loop takes to notice the kill, so a second call in the same burst is a
   * no-op; a kill that changes nothing is not attempted twice.
   */
  lagCut(why) {
    if (this.stopped || this.lagging) return false;
    const live = (this.runs || []).filter((r) => !r.ended);
    const run = live[0];
    if (!run || !run.produced) return false; // nothing of it aired yet: its first segment is still the whole channel
    for (const later of live.slice(1)) later.dropped = true;
    run.lagged = true;
    run.killed = true;
    this.lagging = true;
    this.lagGen++;
    console.log(`[ch${this.id}] run ${run.no} re-anchored: encoder ${why}, ${run.produced.toFixed(1)}s aired`);
    try { run.proc?.kill('SIGKILL'); } catch { /* gone */ }
    return true;
  }

  /** End every encoder at once. A handle that is already gone is not an error. */
  killAll(sig = 'SIGKILL') {
    for (const r of this.runs) if (!r.ended) r.killed = true;
    for (const c of this.children()) { try { c.kill(sig); } catch { /* gone */ } }
  }

  /**
   * The input read rate for a piece of `dur` seconds that starts `ahead` seconds before the wall clock reaches it.
   *
   * An early run brings the next piece's picture forward by what it made before the run on air closed, and the
   * first segments of a run come as fast as the burst allows, so each boundary moves the channel a little further
   * ahead of its schedule (2 s a boundary on a 30 s piece, measured with the fake encoder). Left alone that is a
   * programme that starts earlier than its guide says, by a minute within the hour. The lead the loop keeps is
   * `LEAD` plus the two seconds it always allowed, plus the pre-roll the early start itself costs; what is
   * beyond it is read off the next piece, at most 10 % slower, so the channel settles instead of drifting.
   */
  paceFor(ahead, dur) {
    if (!this.overlap || !(dur > 0)) return 1;
    const over = ahead - (LEAD + 2 + this.chain.preRoll);
    return over > 0 ? Math.max(0.9, 1 - over / dur) : 1;
  }

  /** How many segments the encoder has finished, read from its own playlist: listing is `sync()`'s, and later. */
  readySegments(run) {
    try { return parseHlsSegments(fs.readFileSync(run.renditions[0].playlist, 'utf8')).length; } catch { return 0; }
  }

  /** One run took `ms` from spawn to its first segment: the pre-roll follows the worst of the last three. */
  noteFirstSegment(ms) {
    this.firstSegs = [...this.firstSegs, ms].slice(-3);
    this.chain.preRoll = preRollFor(this.firstSegs);
    this.dlog(`first segment ${ms}ms, pre-roll ${this.chain.preRoll.toFixed(1)}s`);
  }

  /** The files of a run that was cut before any of it aired: none of them is ever listed, so none may be left. */
  dropFiles(run) {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    for (const f of names) if (f.startsWith(`r${run.no}_`)) this.retire.drop(path.join(this.dir, f));
  }

  // ---- playlist ---------------------------------------------------------

  sync() {
    const read = (file) => { try { return parseHlsSegments(fs.readFileSync(file, 'utf8')); } catch { return []; } };
    let held = false;
    for (const r of this.runs) {
      // A run is listed once every run before it has ended: a piece started early is filling while the last seconds
      // of the one on air still encode, and its first segment must never pass that one's last.
      if (held) break;
      if (!r.ended) held = true;
      // A run a skip killed keeps only the segments that had aired before the press: the rest are the adverts
      // the viewer skipped, and a client's live-sync point would land on them. The programme then leads the
      // window, so its discontinuity is where the window starts instead of under the ad tail.
      const cut = this.cutRun && this.cutRun.no === r.no ? this.cutRun : null;
      if (cut && r.cutTo == null) {
        const list = Array.isArray(r.renditions) ? (read(r.renditions.find((rd) => rd.key === 'v')?.playlist || '') || []) : read(r.playlist);
        // the run began at the loop's own instant, not at the media offset `r.from` carries
        let to = 0;
        for (let at = cut.at; to < list.length; to++) {
          if (at + list[to].dur > cut.killAt) break;
          at += list[to].dur;
        }
        r.cutTo = to;
      }
      const upto = (list) => (r.dropped ? 0 : cut ? Math.min(list.length, r.cutTo) : list.length);
      if (Array.isArray(r.renditions)) {
        const found = {};
        for (const rd of r.renditions) found[rd.key] = read(rd.playlist);
        const video = found.v || [];
        if (video.length && !this.segs.length) this.mark('seg1');
        // the clock the picture is on, measured once: the first segment of the first run is the one every cue
        // file after it is stamped against (`measureShift`, `writeSubs`)
        if (video.length && Array.isArray(r.subs) && r.subs.length) {
          if (!this.shiftTried) { this.shiftAskedAt = Number(r.base) || 0; this.measureShift(video[0].file); }
        }
        if (Array.isArray(r.audios)) {
          for (let i = 0; i < r.audios.length; i++) {
            const a = r.audios[i] || {};
            const prev = this.audioTracks[i] || {};
            this.audioTracks[i] = {
              name: a.name || prev.name || (i === 0 ? 'Default' : `Track ${i + 1}`),
              lang: a.lang ?? prev.lang ?? '',
            };
          }
        }
        if (!this.audioTracks.length) this.audioTracks = [{ name: 'Default', lang: '' }];
        if (Array.isArray(r.subs) && r.subs.length) {
          // the newest subtitled piece names the tracks the master lists, and every segment of the window
          // keeps its own files; a piece with no text track leaves this list alone and fills its slots with an
          // empty WebVTT, so a line from the programme before is never drawn over the ident after it
          this.subTracks = r.subs.map((s, i) => ({ name: s.name || `Subtitle ${i + 1}`, lang: s.lang || '' }));
        }
        const starts = [];
        let at = Number(r.from) || 0;
        // where the run's first picture sits on the stream's own clock: a cue file is stamped from here, so a
        // line in segment 14 is drawn at the instant segment 14's picture reaches the player
        const base = Number(r.base) || 0;
        for (const v of video) { starts.push(at); at += v.dur; }
        const akeys = r.renditions.map((rd) => rd.key).filter((k) => k !== 'v');
        const slots = Math.max(this.audioTracks.length, akeys.length);
        while (this.audioTracks.length < slots) this.audioTracks.push({ name: `Track ${this.audioTracks.length + 1}`, lang: '' });
        for (let k = r.count; k < upto(video); k++) {
          const disc = k === 0 && this.gCounter > 0;
          const audio = Array.from({ length: slots }, (_, i) => {
            const list = found[`a${i}`] || [];
            return (list[k] || list[list.length - 1] || found.a0?.[k] || found.a0?.[found.a0.length - 1] || video[k]).file;
          });
          const streamPts = base + video.slice(0, k).reduce((a, x) => a + x.dur, 0);
          this.segs.push({ g: this.gCounter++, file: video[k].file, dur: video[k].dur, audio, disc, discBefore: this.discCounter, wall: (Number(r.wall) || 0) + video.slice(0, k).reduce((a, x) => a + x.dur, 0), subs: this.writeSubs(r, k, starts[k], video[k].dur, streamPts) });
          if (disc) this.discCounter++;
          r.produced += video[k].dur;
        }
        r.count = upto(video);
        continue;
      }
      // A run recorded before the master playlist carried one media playlist, and a test fixture still does.
      const found = read(r.playlist);
      if (found.length && !this.segs.length) this.mark('seg1');
      for (let k = r.count; k < upto(found); k++) {
        const disc = k === 0 && this.gCounter > 0;
        this.segs.push({ g: this.gCounter++, ...found[k], disc, discBefore: this.discCounter, wall: (Number(r.wall) || 0) + found.slice(0, k).reduce((a, x) => a + x.dur, 0) });
        if (disc) this.discCounter++;
        r.produced += found[k].dur;
      }
      r.count = upto(found);
    }
    if (this.segs.length >= 3) this.mark('seg3');
    this.runs = this.runs.filter((r) => !(r.ended && r.synced));
    for (const r of this.runs) if (r.ended) r.synced = true;
    // drop old segments (and every rendition's files); one the OS still holds is parked and retried on the next sync
    while (this.segs.length > this.windowSegs + 6) {
      const old = this.segs.shift();
      for (const f of new Set([old.file, ...(old.audio || []), ...(old.subs || [])])) this.retire.drop(path.join(this.dir, f));
    }
    this.retire.drain();
  }

  get ready() { this.sync(); return this.segs.length; }

  /** No `kind`: the master when renditions exist, else one media playlist. `'v'` / `'aN'` / `'sN'`: that rendition's media playlist. */
  playlist(kind) {
    this.sync();
    const w = this.segs.slice(-this.windowSegs);
    if (!w.length) return null;
    // A channel that has offered a text track offers it for as long as it is on air. The window used to decide
    // this, so the ident after the programme - or any piece with no text of its own - took the group off the
    // master while the programme's own cue files were still listed, and a player that re-read the master kept a
    // rendition the master no longer named and drew nothing (`test/subtitles-live.test.js`).
    const hasSubs = this.subTracks.length > 0;
    if (!kind && (w.some((s) => Array.isArray(s.audio) && s.audio.length) || hasSubs)) {
      return masterPlaylist(this.audioTracks, {
        bandwidth: bitrateFor(cfg.height).kbps, width: cfg.width, height: cfg.height,
        subs: hasSubs ? this.subTracks : [],
      });
    }
    const si = /^s\d+$/.test(String(kind ?? '')) ? Number(String(kind).slice(1)) : -1;
    const ai = kind && kind !== 'v' && si < 0 ? Number(String(kind).slice(1)) : -1;
    if (kind && kind !== 'v' && si < 0 && !(Number.isInteger(ai) && ai >= 0)) return null;
    if (si >= 0 && !hasSubs) return null; // nothing in the window carries a line
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3',
      `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(SEG_SECONDS, ...w.map((s) => s.dur)))}`,
      `#EXT-X-MEDIA-SEQUENCE:${w[0].g}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${w[0].discBefore}`];
    for (const s of w) {
      if (s.disc) {
        lines.push('#EXT-X-DISCONTINUITY');
        // the wall clock this segment aired at, so a player told to start clean here has a time to start at
        if (Number(s.wall) > 0) lines.push(`#EXT-X-PROGRAM-DATE-TIME:${new Date(s.wall * 1000).toISOString()}`);
      }
      const file = si >= 0 ? (s.subs?.[si] ?? s.subs?.[0] ?? '')
        : ai >= 0 ? (s.audio?.[ai] ?? s.audio?.[0] ?? s.file) : s.file;
      lines.push(`#EXTINF:${s.dur.toFixed(3)},`, file);
    }
    return lines.join('\n') + '\n';
  }

  /**
   * The `.vtt` files one segment carries, one per subtitle rendition, or null when the channel has none.
   * The window each file covers is the segment's own: the video playlist's durations, counted from the run's
   * first frame, so a cue and the picture it belongs to are cut at the same instant.
   */
  writeSubs(run, k, from, dur, streamPts) {
    if (!this.subTracks.length) return null;
    const empty = () => run.empty || (run.empty = this.emptyVtt(run.no));
    const out = [];
    for (let i = 0; i < this.subTracks.length; i++) {
      const cues = run.subs?.[i]?.cues;
      // the map says where this file's zero sits on the clock the picture is on, and that clock is the first
      // packet's, not the seek point: `-output_ts_offset` is written against the media, and a run that seeks to
      // 30 s while its encoder starts the picture at 1.52 s carries PTS 31.52. The channel measures the shift
      // once from its own first segment (`measureShift`); until then there is nothing to add.
      const text = cues ? segmentVtt(cues, from, from + dur, streamPts + (this.mediaShift || 0)) : null;
      if (!text) { out.push(empty()); continue; }
      const file = `r${run.no}_s${i}_${String(k).padStart(5, '0')}.vtt`;
      try { fs.writeFileSync(path.join(this.dir, file), text); out.push(file); } catch { out.push(empty()); }
    }
    return out;
  }

  /** The one line a rendition with nothing to say serves: valid WebVTT, no cues. */
  emptyVtt(no) {
    const file = `r${no}_empty.vtt`;
    try { fs.writeFileSync(path.join(this.dir, file), 'WEBVTT\n\n'); } catch { /* the folder may be gone */ }
    return file;
  }

  /**
   * How far this encoder pushed its picture past the instant it was asked to start: `-output_ts_offset` is a
   * seek point in the media, and the first packet lands a second or two after it. Read once, from the first
   * segment of the first run, and then every cue file is stamped against it - a line's map and a picture's PTS
   * are the same clock, and a viewer hears the words when the frame says them, not a second earlier.
   */
  measureShift(file) {
    if (this.mediaShift != null || this.shiftTried) return;
    this.shiftTried = true;
    const ask = this.ptsOf;
    if (typeof ask !== 'function') return; // a unit test has no ffprobe behind it
    Promise.resolve(ask(path.join(this.dir, file))).then((pts) => {
      const asked = this.shiftAskedAt;
      if (!Number.isFinite(pts) || !Number.isFinite(asked)) return;
      const d = Math.round((pts - asked) * 10) / 10;
      if (d < 0 || d > 15) return; // a clock that disagrees by more than a start-up is not a shift
      this.mediaShift = d;
    }).catch(() => {});
  }

  // ---- the broadcast loop -------------------------------------------------

  async loop() {
    let cursor = Date.now() / 1000;
    while (!this.stopped) {
      // a skip has cut the break on air: carry on from the instant it was cut at, which is where the shifted
      // schedule now puts the next piece (scheduler.skipBreak moved it back by the time saved)
      // (a piece already built after the one on air is forgotten: the loop carries on from where the one on air began)
      if (this.skipTo) { cursor = Math.max(this.skipFrom || cursor, this.skipTo); this.skipTo = 0; this.skipFrom = 0; }
      this.loopCursor = cursor; this.releasedEarly = false; // runFfmpeg keeps its own copy of the first: where in the schedule this run starts
      const wall = Date.now() / 1000;
      let block = getBlockAt(this.db, this.id, cursor);
      if (!block) { try { ensureChannelSchedule(this.db, this.id); } catch { /* ignore */ } block = getBlockAt(this.db, this.id, cursor); }
      this.mark('block');
      if (!this.firstKind) this.firstKind = block ? block.kind : 'hole';

      let dur, produced = 0, ok = false;
      const burst = Math.max(1, LEAD - (cursor - wall));
      // the wall clock this piece airs at: the segments it writes are stamped from it, so a playlist can say when
      this.runWall = cursor - (LEAD - burst);
      let plan = null;
      this.pendingPiece = null; // whatever runs below says what it is; a run with no piece (live input) records no entry
      this.warmNarration(cursor);
      this.warmStreams(cursor);
      this.warmPopups(cursor);
      if (block && (block.kind !== 'ad' || block.file)) {
        dur = block.end - cursor;
        if (dur < 0.05) { cursor = block.end + 0.01; continue; }
        // A `yt:` item is an address, not a file: the link has to be resolved before ffmpeg can open it,
        // and `warmStreams` has usually already paid for it by the time the block airs.
        //
        // A channel that has put nothing on air yet must not sit on that wait. A cold resolve, and the
        // ffprobe of the address behind it, are tens of seconds; `/live/:id/index.m3u8` holds the first
        // playlist request for 25 and then answers 503, so the player draws a black screen under its own
        // "Tuning" line until the resolve lands - which is what channels 500 and 501 did on the 2026-12-29
        // Fire TV proof. The card covers the wait, the resolve carries on behind it and lands in the same
        // cache `warmStreams` warms, and the piece airs on the next pass.
        if (!this.aired && (await this.coldState(block.file)) === 'waiting') {
          const span = Math.min(dur, COLD_CARD_SECONDS);
          this.pendingPiece = { kind: 'tuning', planned: span };
          const p = await this.runTuning(span);
          if (p < 0.5) await sleep(2000); else cursor += p;
          continue;
        }
        const file = await this.playable(block.file);
        plan = {
          file, stored: block.file, offset: block.in_point + (cursor - block.start), promo: block.kind === 'promo' ? block : null, elapsed: cursor - block.start, content: block.kind === 'content' && ['episode', 'movie'].includes(block.item_kind),
          meta: ['musicvideo', 'track', 'talk'].includes(block.item_kind)
            ? { kind: block.item_kind, stored: block.file, title: block.m_title, artist: block.m_artist, album: block.m_album, year: block.m_year, poster: block.m_poster, runtime: block.m_runtime, label: firstOf(block.m_genres) } : null,
          audioPref: block.show_audio || null, // the show's own language, carried by getBlockAt's join (src/tracks.js writes it)
          // the spot itself, read off the block by getBlockAt's join: a removal afterwards can still name it
          ad: block.kind === 'ad' ? { id: block.ad_id, title: block.ad_title, gain: block.ad_gain } : null,
        };
      } else {
        // a hole in the schedule, or an ad that has since been removed: fill with a real ad, not the test card
        const until = block ? block.end : this.db.prepare('SELECT MIN(start) AS s FROM blocks WHERE channel_id=? AND start>?').get(this.id, cursor)?.s;
        dur = until ? until - cursor : 10;
        if (until && dur < 0.05) { cursor = until + 0.01; continue; }
        const fill = until ? this.pickFiller(dur) : null;
        if (fill) { plan = fill; dur = fill.dur; }
      }
      if (block && (block.kind === 'signoff' || (block.kind === 'ident' && !block.file))) { // an ident block with a file is the user's own clip and plays like any other piece
        // generated pieces: the closedown test card, and the short station ident before a programme
        const signoff = block.kind === 'signoff';
        dur = signoff ? Math.min(dur, 300) : dur; // re-check the schedule every few minutes during closedown
        this.pendingPiece = { kind: block.kind, planned: dur };
        produced = signoff ? await this.runSignoff(dur) : await this.runIdent(dur, cursor - block.start);
        ok = produced > 0.5;
        plan = null;
      }
      this.readrate = this.paceFor(cursor - Date.now() / 1000, dur);
      if (plan && plan.file) {
        const info = await contentInfo(this.db, plan.stored, plan.file);
        this.mark('probe');
        // an announcement clip can be shorter than its slot (a very short programme): start it over instead of seeking past its end,
        // which gives ffmpeg nothing to read and the viewer a test card
        if (info && plan.promo && info.duration && plan.offset > info.duration - 3) plan.offset = 0;
        if (info && !this.stopped) {
          // what the picture is about to be, so `watching` can name it while it airs (`pieceAt` below)
          this.pendingPiece = { kind: plan.ad ? 'ad' : (block?.kind || 'content'), ad: plan.ad || null, planned: dur };
          produced = plan.promo
            ? await this.runPromo(plan, dur, info.hasAudio, burst)
            : ['track', 'talk'].includes(plan.meta?.kind)
              ? await this.runAudio(plan, dur, burst)
              : await this.runContent(plan.file, plan.offset, dur, info.hasAudio, burst, plan.meta, plan.content ? selectStreams(plan.file, info, { ...getSettings(this.db), audioPref: plan.audioPref }) : null, plan.ad?.gain || 0, info);
          ok = produced > 0.5;
        }
      }

      const early = this.releasedEarly; // the run handed the loop back before it closed, and its end is paced by its own progress
      this.releasedEarly = false;
      if (this.stopped) return;
      // a piece cut short by a skip is not a damaged file: the loop picks up at the break's end instead of
      // scoring the run and reaching for the test card
      if (this.skipTo) continue;
      // a piece that keeps dying after a second or two (damaged file) must not respawn ffmpeg in a tight loop: give up on it
      if (ok && produced < Math.min(dur - 1.2, 3)) this.shortRuns = (this.shortRuns || 0) + 1; else this.shortRuns = 0;
      if (this.shortRuns >= 3) { this.shortRuns = 0; ok = false; if (plan && isYtPath(plan.stored)) forgetYt(plan.stored); console.error(`[ch${this.id}] a piece keeps failing, showing the test card instead: ${hideKeys(plan?.file || 'generated')}`); }
      if (ok) {
        this.aired = true; // a piece has put a frame on air, so a later failure is a failure
        cursor += produced >= dur - 1.2 ? dur : produced;
      } else {
        // A piece that produced nothing. A channel that has not aired yet is still tuning in - its first
        // `yt:` resolve is cold, or a file needs one more try - so it gets a silent card; once it has been
        // on air, or after COLD_CARD_TRIES cold tries, the test card says something is actually wrong.
        const card = pickCard({ aired: this.aired, coldFails: this.coldFails });
        if (!this.aired) this.coldFails++;
        // the card covers the retry: ask YouTube again while it airs rather than after it
        if (plan && !plan.file && isYtPath(plan.stored)) playableFor(this.db, plan.stored, { fresh: true }).catch(() => {});
        const span = Math.min(dur, 10);
        // the timeline names the piece that is on air, and a card is one: `watching` reads it as no advert
        this.pendingPiece = { kind: card, planned: span };
        const p = card === 'tuning' ? await this.runTuning(span) : await this.runSlate(span);
        if (p < 0.5) { await sleep(2000); cursor = Math.max(cursor, Date.now() / 1000); }
        else cursor += span;
      }
      // never sprint ahead of the wall clock
      const ahead = cursor - Date.now() / 1000 - LEAD - 2;
      if (ahead > 0 && !early) await sleep(ahead * 1000);
    }
  }

  /**
   * Prepare subtitles for the next few programmes (extracting a text track from a big video can take a while), so they are
   * already there when the programme airs. Best effort, never waits, never throws.
   */
  warmStreams(cursor) {
    try {
      if (getSettings(this.db).subtitleMode === 'off') return;
      const rows = this.db.prepare(`SELECT i.path, s.audio_pref AS show_audio FROM blocks b JOIN items i ON i.id=b.item_id
        LEFT JOIN shows s ON s.id=i.show_id
        WHERE b.channel_id=? AND b.kind='content' AND i.kind IN ('episode','movie') AND b.end>? AND b.start<? ORDER BY b.start LIMIT 3`).all(this.id, cursor, cursor + 600);
      this.warmedFiles ||= new Set();
      const warm = (stored, file, pref) => {
        if (!file || this.stopped || this.warmedFiles.has(file)) return;
        this.warmedFiles.add(file);
        contentInfo(this.db, stored, file).then((info) => {
          if (info && !this.stopped) selectStreams(file, info, { ...getSettings(this.db), audioPref: pref });
          // and the live subtitle renditions (A6): the same whole-file read, started while this piece is still
          // a programme away, so the master can name the tracks from the first frame instead of the second airing
          if (info && !this.stopped) for (const s of subtitleSources(file, info)) webvttFor(file, s.pick.source, info.size || 0, s.pick, 0).catch(() => {});
        }).catch(() => {});
      };
      for (const { path: stored, show_audio } of rows) {
        // a `yt:` item has no file until YouTube's link is resolved, so it warms the URL the loop will
        // await (src/youtube.js) rather than resolving it twice
        if (isYtPath(stored)) playableFor(this.db, stored).then((f) => warm(stored, f, show_audio)).catch(() => {});
        else warm(stored, resolveMedia(this.db, stored), show_audio);
      }
    } catch { /* best effort */ }
  }


  /**
   * Fetch the facts for the music videos in the next window, so the first airing of a track is not the
   * one that pays for the search. The `warmStreams` shape: fire and forget, never waits, never throws,
   * and not even attempted when the switch is off or this channel has its own off (POP/P6).
   */
  warmPopups(cursor) {
    try {
      if (!getSettings(this.db).popupsEnabled) return;
      let off = false;
      try { off = this.db.prepare('SELECT popups FROM channels WHERE id=?').get(this.id)?.popups === 0; } catch { /* a database older than the column */ }
      if (off) return;
      this.popped ||= new Set();
      const rows = this.db.prepare(`SELECT i.artist, i.title, i.year, i.path, i.runtime FROM blocks b JOIN items i ON i.id=b.item_id
        WHERE b.channel_id=? AND b.kind='content' AND i.kind='musicvideo' AND b.end>? AND b.start<? ORDER BY b.start LIMIT 12`)
        .all(this.id, cursor, cursor + POPUP_HORIZON);
      for (const r of rows) {
        // one pass per track per run: the cache expires on its own, and a rescan does not make the window new
        const key = `${r.artist}|${r.title}|${r.year}`;
        if (this.popped.has(key)) continue;
        this.popped.add(key);
        warmFacts(this.db, { artist: r.artist, title: r.title, year: r.year, stored: r.path, runtime: r.runtime }).catch(() => {});
      }
    } catch { /* best effort: a pop-up is never worth a segment */ }
  }  /** Start synthesising the voice-over for an upcoming announcement so it is ready when it airs. */
  warmNarration(cursor) {
    try {
      const up = this.db.prepare("SELECT promo_id FROM blocks WHERE channel_id=? AND kind='promo' AND end>? AND start<? ORDER BY start LIMIT 1").get(this.id, cursor, cursor + 150);
      if (!up || this.warmed === up.promo_id) return;
      if (Date.now() - this.startedAt < 15000) return; // just tuned in, perhaps channel-surfing: do not queue speech for a channel that may be left in a second
      this.warmed = up.promo_id;
      const p = this.db.prepare('SELECT * FROM promos WHERE id=?').get(up.promo_id);
      if (p) prepareNarration(p.id, JSON.parse(p.segments), getSettings(this.db).promoVoice, () => !this.stopped).catch(() => {});
    } catch { /* best effort */ }
  }

  /**
   * "Coming up next" slot: a clip from inside the next programme (its own sound ducked), the announcer's
   * voice on top, and UP NEXT / AFTER THAT / LATER captions timed to the speech.
   */
  async runPromo(plan, dur, hasAudio, burst) {
    const b = plan.promo;
    const promo = this.db.prepare('SELECT * FROM promos WHERE id=?').get(b.promo_id);
    const segments = promo ? JSON.parse(promo.segments) : [];
    let narr = null;
    try {
      if (segments.length) {
        const voice = getSettings(this.db).promoVoice;
        narr = cachedNarration(segments, voice);
        if (!narr) {
          // never keep a viewer waiting for the voice to be synthesised: give a nearly finished one a moment, else play the slot without it
          const job = prepareNarration(promo.id, segments, voice, () => !this.stopped);
          job.catch(() => {});
          // tuning in (nothing produced yet): do not wait at all; otherwise a nearly finished voice-over gets a moment
          narr = await Promise.race([job, new Promise((r) => setTimeout(() => r(null), this.segs.length ? 1500 : 0))]);
        }
      }
    } catch (e) { console.error(`[ch${this.id}] narration failed: ${e.message}`); }

    const e = this.encodeArgs();
    const el = Math.max(0, plan.elapsed); // joined part-way through the slot: skip into the voice-over and captions too
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-ss', plan.offset.toFixed(3), '-readrate', rateArg(this), '-readrate_initial_burst', burst.toFixed(1), '-i', plan.file];
    if (narr) args.push('-ss', el.toFixed(3), '-i', narr.file);

    // captions
    let v = `[0:v:0]${e.vf}`;
    if (fs.existsSync(cfg.fontFile) && segments.length) {
      const cues = narr ? narr.cues : [{ label: segments[0].label, title: segments[0].title, start: 0, end: 1e6 }];
      const dir = path.join(this.dir, 'captions');
      fs.mkdirSync(dir, { recursive: true });
      const f1 = Math.round(cfg.height * 0.032), f2 = Math.round(cfg.height * 0.05);
      cues.forEach((c, i) => {
        const a = (c.start - 0.3 - el).toFixed(2);
        const z = ((i < cues.length - 1 ? cues[i + 1].start - 0.3 : 1e6) - el).toFixed(2);
        const en = `enable='between(t,${a},${z})'`;
        const title = c.title.length > 42 ? c.title.slice(0, 41) + 'â€¦' : c.title;
        const lf = path.join(dir, `${this.runNo}_${i}_l.txt`), tf = path.join(dir, `${this.runNo}_${i}_t.txt`);
        fs.writeFileSync(lf, c.label); fs.writeFileSync(tf, title);
        v += `,drawbox=x=0:y=ih*0.79:w=iw:h=ih*0.16:color=black@0.72:t=fill:${en}` +
          `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${filterPath(lf)}:expansion=none:x=w*0.045:y=h*0.805:fontsize=${f1}:fontcolor=0xffd400:${en}` +
          `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${filterPath(tf)}:expansion=none:x=w*0.045:y=h*0.855:fontsize=${f2}:fontcolor=white:${en}`;
      });
    }
    v += e.tail + '[v]';

    // sound: preview clip quietly underneath, announcer on top at the level set in Setup > Presentation
    const fmt = 'aresample=48000,aformat=channel_layouts=stereo';
    const vol = announceVolume(getSettings(this.db).promoVolume);
    let a;
    if (narr && hasAudio) a = `[0:a:0]volume=0.18,${fmt}[a0];[1:a]${fmt},volume=${vol},apad[a1];[a0][a1]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]`;
    else if (narr) a = `[1:a]${fmt},volume=${vol},apad,alimiter=limit=0.95[a]`;
    else if (hasAudio) a = `[0:a:0]volume=0.5,${fmt}[a]`;
    else { args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'); a = `[${narr ? 2 : 1}:a]${fmt}[a]`; }

    args.push('-t', dur.toFixed(3), '-filter_complex', `${v};${a}`, '-map', '[v]', '-map', '[a]', ...e.codec);
    return this.runFfmpeg(args);
  }

  /** Pick an ad (matching this channel's type) to cover `gap` seconds of schedule hole. */
  pickFiller(gap) {
    const kind = this.db.prepare('SELECT kind FROM channels WHERE id=?').get(this.id)?.kind;
    // `adPlayable`, not `fs.existsSync`: a streamed ad lives on archive.org and has no file of ours, so
    // a pool of packs would otherwise fill every hole with nothing.
    const ads = this.db.prepare("SELECT id, title, file, duration, gain FROM ads WHERE status='ready' AND file IS NOT NULL AND (kind='all' OR kind=?)").all(kind)
      .filter((a) => adPlayable(a.file));
    if (!ads.length) return null;
    const ad = ads[Math.floor(Math.random() * ads.length)];
    const dur = Math.min(gap, ad.duration);
    const offset = ad.duration > REEL ? Math.random() * (ad.duration - dur) : 0;
    console.log(`[ch${this.id}] schedule hole of ${gap.toFixed(0)}s filled with ad`);
    // the id, title and level ride along so the timeline names the spot that covers the hole, exactly as
    // a scheduled block's do (`src/adreview.js` reads both). A media-server spot is resolved here, the way a
    // scheduled block's file is, and keeps its stored `ms://` address for `contentInfo` (PLEX2/P9)
    return { file: isRemote(ad.file) ? resolveMedia(this.db, ad.file) : ad.file, stored: ad.file, offset, dur, ad: { id: ad.id, title: ad.title, gain: ad.gain } };
  }

  /**
   * A viewer pressed Skip Ads: end the break on air now instead of at its scheduled end (src/skip.js).
   *
   * The schedule is cut first, so the block the loop reads next already starts where the break used to be;
   * then the piece being encoded is killed, which is what makes the cut immediate rather than at the end of
   * whatever advert is running. `skipTo` is how the loop learns the short run was deliberate: without it a
   * run that stopped after two seconds would be counted as a failing file and replaced with the test card.
   * Every viewer of this channel is cut with it - there is one stream and one child process behind it.
   */
  skipBreak(t = Date.now() / 1000) {
    const cut = cutBreak(this.db, this.id, t);
    if (!cut.skipped) return cut;
    this.skipTo = Math.max(this.skipTo || 0, t);
    this.skipGen++;
    this.markCut(t);
    this.killAll();
    console.log(`[ch${this.id}] advert break skipped: ${cut.seconds.toFixed(0)}s of it never aired`);
    return cut;
  }

  /** The run on air is about to be killed, and at which wall-clock instant; `sync()` keeps only the part of it that had aired. */
  markCut(t) {
    // the run on air is the oldest one still encoding; a piece started early for what follows it is cut with it,
    // and none of that piece airs
    const live = (this.runs || []).filter((r) => !r.ended);
    for (const later of live.slice(1)) later.dropped = true;
    const run = live[0];
    if (!run) return;
    this.skipFrom = Number(run.cursor) || 0; // the loop carries on from the piece on air, not from the one it had already built after it
    // a run starts at the instant its first segment was stamped, which is the cursor the loop started it at
    run.from = Number(run.from) || Number(run.startedFrom) || Number(this.runStartedFrom) || Math.max(0, t - (run.produced || 0));
    this.cutRun = { no: run.no, at: run.from, killAt: t };
  }

  /**
   * A viewer pressed Next song: cut a rotation channel to its next track (src/skip.js).
   *
   * The schedule is cut first, so the next block already starts where the old track ended; then the
   * piece being encoded is killed, which makes the cut immediate rather than at the end of the track.
   * `skipTo` teaches the loop that the short run was deliberate, exactly as `skipBreak` does.
   */
  nextTrack(t = Date.now() / 1000) {
    const cut = cutNext(this.db, this.id, t);
    if (!cut.skipped) return cut;
    this.skipTo = Math.max(this.skipTo || 0, t);
    this.skipGen++;
    this.markCut(t);
    this.killAll();
    console.log(`[ch${this.id}] track cut to the next song: ${cut.seconds.toFixed(0)}s left on the old one`);
    return cut;
  }

  encodeArgs() {
    const { width: W, height: H } = cfg;
    return {
      vf: `yadif=0:-1:1,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=25,format=yuv420p`,
      tail: videoTail(),
      codec: [...videoCodec(SEG_SECONDS, this.runNo === 0 ? 'superfast' : cfg.preset), '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2'],
    };
  }

  /** Write a one-line caption to a file (drawtext reads text from files so no escaping is needed). */
  textFile(name, text) {
    const dir = path.join(this.dir, 'captions');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${this.runNo}_${name}.txt`);
    fs.writeFileSync(f, String(text ?? '').replace(/[\r\n]+/g, ' ').slice(0, 60));
    return filterPath(f);
  }

  /**
   * A path for a filter option, staged into this channel's own folder first. A quote in a path cannot be escaped
   * in a filter string (#24 â€” ffmpeg unescapes twice and neither backslash form survives), so a file from a config
   * or media folder is copied in and the copy is named by a hash. What this instance writes itself (`textFile`,
   * the lyrics `.ass`) already lives in `this.dir` and goes straight through `filterPath`.
   */
  asset(file) {
    if (!file) return '';
    const dir = path.join(this.dir, 'assets');
    fs.mkdirSync(dir, { recursive: true });
    return stageAsset(dir, file);
  }

  runContent(file, offset, dur, hasAudio, burst, meta, pick = null, gain = 0, info = null) {
    const e = this.encodeArgs();
    let vf = e.vf;
    // preferred-language audio track, and subtitles burned in when the file has no audio in that language (see streams.js)
    if (pick?.subs) vf += ',' + subtitleFilter(pick.subs, offset, { stage: (f) => this.asset(f) });
    // pop-up facts for a music video (POP): a file the warm loop already wrote from the cache. Nothing is
    // fetched here, so a track nobody warmed leaves the graph exactly as it was and starts at once.
    if (meta?.kind === 'musicvideo') {
      const pop = popupSubtitle(this.db, meta, {
        enabled: getSettings(this.db).popupsEnabled, dir: path.join(cfg.configDir, 'popups'),
        W: cfg.width, H: cfg.height, font: fontFamily(cfg.fontFile), channelId: this.id,
        lead: popupLead({ label: meta.label, network: this.chInfo().network }),
      });
      if (pop) vf += ',' + subtitleFilter(pop, offset, { stage: (f) => this.asset(f) });
    }
    // music video: "Artist - Title" lower-third for the first few seconds of each track
    if (meta?.kind === 'musicvideo' && fs.existsSync(cfg.fontFile) && offset < 6) {
      const { height: H } = cfg;
      const en = `enable='between(t,0.5,${Math.max(2, 8 - offset).toFixed(1)})'`;
      const af = this.textFile('mv_a', meta.artist || ''), tf = this.textFile('mv_t', meta.title || '');
      vf += `,drawbox=x=0:y=ih*0.80:w=iw*0.66:h=ih*0.14:color=black@0.66:t=fill:${en}` +
        `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${af}:expansion=none:x=w*0.035:y=h*0.815:fontsize=${Math.round(H * 0.042)}:fontcolor=0xffd400:${en}` +
        `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${tf}:expansion=none:x=w*0.035:y=h*0.865:fontsize=${Math.round(H * 0.05)}:fontcolor=white:${en}`;
    }
    // a remote item (Jellyfin / Emby / Plex / archive.org) can drop its connection mid-programme; the same flags the live
    // path uses (iptv.js openLive) make ffmpeg ride it out instead of failing the segment
    // A YouTube video too tall to be served combined arrives as [video, audio]: two inputs, the same shape a
    // live YouTube source has (`runLive`). The offset and the read rate go on both, or one track starts
    // where the other does not, and the maps below take the picture from the first and the sound from the
    // second instead of from the one file they used to share.
    const pair = Array.isArray(file) && file.length === 2;
    const net = isUrl(pair ? file[0] : file) ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '15000000'] : [];
    const at = ['-ss', offset.toFixed(3), '-readrate', rateArg(this), '-readrate_initial_burst', burst.toFixed(1), ...net];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...at, '-i', pair ? file[0] : file];
    if (pair) args.push(...at, '-i', file[1]);
    if (!hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    // A spot's own level is taken off here, at encode time, so nothing is downloaded or re-encoded when its
    // owner turns it down (src/adreview.js). At 0 dB - every programme, and every spot nobody touched - the
    // filter string is byte-identical to what it was before this existed.
    const quiet = Number(gain) || 0;
    const af = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo';
    args.push('-t', dur.toFixed(3), '-map', '0:v:0');
    const order = hasAudio && info?.audio?.length ? audioOrder(info.audio, pick?.audio ?? 0) : [pick?.audio || 0];
    if (pair) for (let i = 0; i < Math.max(1, order.length); i++) args.push('-map', `1:a:${i}`); // every track of the pair's own audio stream
    else if (hasAudio && info?.audio?.length) for (const idx of order) args.push('-map', `0:a:${idx}`);
    else args.push('-map', hasAudio ? `0:a:${order[0]}` : '1:a:0');
    args.push('-vf', this.withBug(vf, e.tail), '-af', quiet ? `volume=${quiet}dB,${af}` : af, ...e.codec);
    const audios = hasAudio && info?.audio?.length
      ? order.map((idx, i) => {
        const a = info.audio[idx] || {};
        return { name: a.title || (a.lang ? String(a.lang).toUpperCase() : `Track ${i + 1}`), lang: a.lang || '' };
      })
      : null;
    // The text tracks this file can publish as live renditions; runFfmpeg waits for the first one it can get
    // (a warm track is cached) so the master and the pictures start together.
    return this.runFfmpeg(args, audios || (pick && info) ? { ...(audios ? { audios } : {}), ...(pick && info ? { subsFrom: { file, info, offset } } : {}) } : undefined);
  }

  /**
   * The text tracks this file can publish as live renditions (A6): a sidecar beside it, and an embedded text
   * stream. Extraction reads the whole file, so the first track waits a few seconds - a warm one is already
   * cached - and the rest do not wait at all. A big file over a network share therefore offers its tracks from
   * the next programme on, which is cheaper than holding every viewer's first frame for it.
   */
  async subRenditions(file, info) {
    try {
      const out = [];
      // One budget for the whole set, not one per track: reading the file once is the cost, and a channel must
      // not hold its first frame for a long list. What does not make it is offered by the next programme.
      const until = Date.now() + 4000;
      for (const s of subtitleSources(file, info)) {
        if (this.stopped) break;
        const left = until - Date.now();
        const text = await webvttFor(file, s.pick.source, info?.size || 0, s.pick, left > 0 ? left : 0);
        if (!text) continue;
        out.push({ name: s.name, lang: s.lang, cues: parseCues(text) });
      }
      return out.length ? out : null;
    } catch { return null; }
  }

  /** Filter graph for audio-only programming: cover art, now-playing text and a live waveform. Input 0 = audio, 1 = background, 2 = art. */
  audioVisual({ hasArt, label, title, sub1, sub2, ass, style = 'classic' }) {
    const { width: W, height: H } = cfg;
    const wh = Math.round(H * 0.2), artH = Math.round(H * 0.5);
    const tx = hasArt ? Math.round(W * 0.06 + artH + W * 0.04) : Math.round(W * 0.08);
    const font = fs.existsSync(cfg.fontFile) ? `fontfile=${filterPath(this.asset(cfg.fontFile))}:` : '';
    const dt = (file, y, size, color) => `drawtext=${font}textfile=${file}:expansion=none:x=${tx}:y=${y}:fontsize=${size}:fontcolor=${color}`;
    const files = { l: this.textFile('av_l', label), t: this.textFile('av_t', title), a: this.textFile('av_a', sub1), b: this.textFile('av_b', sub2) };
    let f = '[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[a][w];' +
      (style === 'bars'
        ? `[w]volume=2,alimiter=limit=0.95,showfreqs=s=${W}x${wh}:mode=bar:fscale=log:ascale=sqrt:win_size=1024:colors=0x35d0ff|0xc060ff:rate=25,format=rgba,colorkey=0x000000:0.12:0.05[wv];`
        : `[w]volume=3,alimiter=limit=0.95,showwaves=s=${W}x${wh}:mode=cline:colors=cyan:rate=25:scale=sqrt:draw=full,${style === 'blur' ? 'format=rgba,colorkey=0x000000:0.1:0.05' : 'format=yuv420p'}[wv];`) +
      (style === 'blur' && hasArt // the cover, enlarged, blurred and darkened, fills the screen behind everything
        ? `[2:v]split=2[s1][s2];[s2]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=30,eq=brightness=-0.3,format=yuv420p[bg];`
        : '[1:v]format=yuv420p[bg];') +
      `[bg][wv]overlay=0:${H - wh - Math.round(H * 0.04)}[b1];`;
    f += hasArt ? `[${style === 'blur' ? 's1' : '2:v'}]scale=-2:${artH},format=yuv420p[art];[b1][art]overlay=${Math.round(W * 0.06)}:${Math.round(H * 0.14)}[b2];` : '[b1]null[b2];';
    f += `[b2]${dt(files.l, Math.round(H * 0.16), Math.round(H * 0.04), '0xffd400')},${dt(files.t, Math.round(H * 0.23), Math.round(H * 0.07), 'white')},` +
      `${dt(files.a, Math.round(H * 0.34), Math.round(H * 0.05), '0x9fd8ff')},${dt(files.b, Math.round(H * 0.42), Math.round(H * 0.038), '0xaab4d8')}${ass ? `,subtitles=filename=${filterPath(ass)}:fontsdir=${filterPath(path.dirname(this.asset(cfg.fontFile)))}` : ''},format=yuv420p${videoTail()}[v]`;
    return f;
  }

  /** A radio track: no picture of its own, so we draw one. */
  async runAudio(plan, dur, burst) {
    const e = this.encodeArgs();
    const m = plan.meta;
    const art = m.poster && fs.existsSync(m.poster) ? m.poster : null;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', plan.offset.toFixed(3), '-readrate', rateArg(this), '-readrate_initial_burst', burst.toFixed(1), '-i', plan.file,
      '-f', 'lavfi', '-i', `color=c=0x0a1030:s=${cfg.width}x${cfg.height}:r=25`];
    if (art) args.push('-loop', '1', '-framerate', '25', '-i', art);
    // lyrics (sidecar .lrc/.srt/.txt or tags) drawn under the art; any trouble just means no lyrics
    let ass = null;
    try {
      if (m.kind === 'track' && getSettings(this.db).lyrics) {
        // a track from a media server asks the server (Navidrome keeps the lyrics); a file on disk looks beside the file and in its tags
        const lyr = isRemote(plan.stored) ? await serverLyrics(this.db, plan.stored) : await findLyrics(plan.file);
        if (lyr) {
          const { width: W, height: H } = cfg, artH = Math.round(H * 0.5);
          const tx = art ? Math.round(W * 0.06 + artH + W * 0.04) : Math.round(W * 0.08);
          const dir = path.join(this.dir, 'captions'); fs.mkdirSync(dir, { recursive: true });
          ass = path.join(dir, `${this.runNo}_lyr.ass`);
          fs.writeFileSync(ass, buildAss(lyr, { offset: plan.offset, dur, total: m.runtime || dur + plan.offset, W, H, tx, font: fontFamily(cfg.fontFile) }));
        }
      }
    } catch { ass = null; }
    const filter = this.audioVisual({ ass, style: getSettings(this.db).radioStyle, hasArt: !!art, label: m.kind === 'talk' ? (m.label || 'ON AIR').toUpperCase() : 'NOW PLAYING', title: m.title || '', sub1: m.artist || '', sub2: [m.album, m.year].filter(Boolean).join('  Â·  ') });
    args.push('-t', dur.toFixed(3), '-filter_complex', filter, '-map', '[v]', '-map', '[a]', ...e.codec);
    return this.runFfmpeg(args);
  }

  // ---- live (IPTV / YouTube) channels: no schedule, we just relay the stream --------------------

  async loopLive() {
    const st = this.db.prepare('SELECT * FROM live_streams WHERE channel_id=?').get(this.id);
    const name = this.db.prepare('SELECT COALESCE(name_override, auto_name) AS n FROM channels WHERE id=?').get(this.id)?.n || 'Live';
    if (!st) return;
    while (!this.stopped) {
      const open = await openLive(st, 25000); // resolves YouTube links and checks the stream; cached for a few minutes
      let produced = 0;
      if (open && !this.stopped) produced = await this.runLive(open.urls, open.info, name, st.grp);
      if (this.stopped) return;
      if (produced < 0.5) forgetLive(st.url); // it failed: resolve afresh next time
      if (produced < 0.5) { if ((await this.runSlate(6)) < 0.5) await sleep(3000); } // source is down: test card, then retry
      else await sleep(1000);
    }
  }

  /** `urls` is one URL, or [video, audio] when the source serves them separately (YouTube live). */
  runLive(urls, info, name, group) {
    urls = [].concat(urls);
    const e = this.encodeArgs();
    if (info.hasVideo) return this.runFfmpeg(liveArgs({ urls, info, vf: e.vf + e.tail, codec: e.codec }));
    // live radio station: draw a picture with the station name
    const args = liveInputs(urls);
    args.push('-f', 'lavfi', '-i', `color=c=0x0a1030:s=${cfg.width}x${cfg.height}:r=25`);
    args.push('-filter_complex', this.audioVisual({ hasArt: false, label: 'LIVE RADIO', title: name, sub1: group || '', sub2: '' }), '-map', '[v]', '-map', '[a]', ...e.codec);
    return this.runFfmpeg(args);
  }

  chInfo() {
    return this.db.prepare('SELECT COALESCE(name_override, auto_name) AS name, number, network, kind FROM channels WHERE id=?').get(this.id) || { name: 'Videodyne', number: 0 };
  }

  /**
   * The channel's own mark in the corner of programs: what the owner uploaded, else the brand's
   * shipped mark (`src/networkart.js`), else the channel name in white. Whichever it is, it appears
   * on the next program - the filtergraph is built per item, so no viewer's stream restarts for it.
   */
  withBug(vf, tail) {
    if (!getSettings(this.db).channelBug) return vf + tail;
    const { height: H } = cfg;
    const info = this.chInfo();
    const logo = logoFor({ id: this.id, network: info.network, kind: info.kind });
    if (logo) {
      return `[in]${vf}[m0];movie=${filterPath(this.asset(logo))},scale=-2:${Math.round(H * 0.075)},format=rgba,colorchannelmixer=aa=0.75[lg];[m0][lg]overlay=W-w-W*0.03:H*0.045${tail}[out]`;
    }
    if (!fs.existsSync(cfg.fontFile)) return vf + tail;
    const name = this.textFile('bug', info.name);
    return `${vf},drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${name}:expansion=none:x=w-tw-w*0.03:y=h*0.045:fontsize=${Math.round(H * 0.04)}:fontcolor=white@0.7:shadowcolor=black@0.6:shadowx=2:shadowy=2${tail}`;
  }

  /** Closedown: a test card and a steady tone, like TV used to do overnight. */
  runSignoff(dur) {
    const e = this.encodeArgs();
    const { width: W, height: H } = cfg;
    const st = getSettings(this.db);
    let vf = 'format=yuv420p';
    if (fs.existsSync(cfg.fontFile)) {
      const l1 = this.textFile('so1', `${this.chInfo().name} has closed down for the night`);
      const l2 = this.textFile('so2', `Programs resume at ${st.signOffTo}`);
      vf += `,drawbox=x=iw*0.12:y=ih*0.38:w=iw*0.76:h=ih*0.24:color=black@0.82:t=fill` +
        `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${l1}:expansion=none:x=(w-tw)/2:y=h*0.43:fontsize=${Math.round(H * 0.05)}:fontcolor=white` +
        `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${l2}:expansion=none:x=(w-tw)/2:y=h*0.52:fontsize=${Math.round(H * 0.04)}:fontcolor=0xffd400`;
    }
    return this.runFfmpeg(['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-re', '-f', 'lavfi', '-i', `pal75bars=size=${W}x${H}:rate=25`,
      '-re', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000,volume=0.04',
      '-t', dur.toFixed(2), '-map', '0:v', '-map', '1:a', '-vf', vf + e.tail, ...e.codec]);
  }

  /** A few seconds of generated station ident: big channel number and name on a colour that is the same every time. */
  runIdent(dur, elapsed = 0) {
    const e = this.encodeArgs();
    const { width: W, height: H } = cfg;
    const ch = this.chInfo();
    const colours = ['0x1a3a9c', '0x7a1f5c', '0x0d6b5f', '0x8a3b12', '0x3b2a8a', '0x1d5e8a', '0x6b1f1f', '0x2f6b1f'];
    const colour = colours[this.id % colours.length];
    const el = Math.max(0, elapsed);
    let vf = 'format=yuv420p';
    if (fs.existsSync(cfg.fontFile)) {
      const n = this.textFile('id_n', ch.number || '');
      const t = this.textFile('id_t', ch.name);
      const a = `alpha='if(lt(t+${el},0.6),(t+${el})/0.6,if(gt(t+${el},4.3),(5-(t+${el}))/0.7,1))'`;
      vf += `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${n}:expansion=none:x=(w-tw)/2:y=h*0.28:fontsize=${Math.round(H * 0.28)}:fontcolor=white:${a}` +
        `,drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${t}:expansion=none:x=(w-tw)/2:y=h*0.68:fontsize=${Math.round(H * 0.08)}:fontcolor=0xffd400:${a}`;
    }
    return this.runFfmpeg(['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-re', '-f', 'lavfi', '-i', `color=c=${colour}:s=${W}x${H}:r=25`,
      '-re', '-f', 'lavfi', '-i', 'sine=frequency=659:sample_rate=48000,volume=0.22,afade=t=out:st=0.5:d=1.2,apad',
      '-t', dur.toFixed(2), '-map', '0:v', '-map', '1:a', '-vf', vf + e.tail, ...e.codec]);
  }

  runSlate(dur) {
    const e = this.encodeArgs();
    const { width: W, height: H } = cfg;
    return this.runFfmpeg(['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-re', '-f', 'lavfi', '-i', `smptebars=size=${W}x${H}:rate=25`,
      '-re', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000,volume=0.04',
      '-t', dur.toFixed(2), '-map', '0:v', '-map', '1:a', '-vf', 'format=yuv420p' + e.tail, ...e.codec]);
  }

  /**
   * A channel that has not put a frame on air yet: its number and name, "Tuning inâ€¦", and silence. Never a
   * tone - the test card's 1 kHz means something failed, and a channel that is still starting has not.
   */
  runTuning(dur) {
    const e = this.encodeArgs();
    const { width: W, height: H } = cfg;
    const ch = this.chInfo();
    let vf = 'format=yuv420p';
    if (fs.existsSync(cfg.fontFile)) {
      const n = this.textFile('tu_n', ch.number || '');
      const t = this.textFile('tu_t', ch.name);
      const msg = this.textFile('tu_w', 'Tuning inâ€¦');
      const text = (file, y, size, color) => `drawtext=fontfile=${filterPath(this.asset(cfg.fontFile))}:textfile=${file}:expansion=none:x=(w-tw)/2:y=h*${y}:fontsize=${Math.round(H * size)}:fontcolor=${color}`;
      vf += `,${text(n, 0.30, 0.22, 'white')},${text(t, 0.58, 0.07, '0xffd400')},${text(msg, 0.68, 0.045, 'white@0.8')}`;
    }
    return this.runFfmpeg(['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-re', '-f', 'lavfi', '-i', `color=c=0x0a1030:s=${W}x${H}:r=25`,
      '-re', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-t', dur.toFixed(2), '-map', '0:v', '-map', '1:a', '-vf', vf + e.tail, ...e.codec]);
  }

  /** The encoder, spawned once per piece. Async only so the subtitle renditions are ready before the first frame. */
  async runFfmpeg(inputArgs, opts = {}) {
    // What this run is, read before anything is awaited: the loop owns these fields for the piece it is building,
    // and the run keeps its own copy - a channel has one of each field and can have two runs.
    const piece = this.pendingPiece;
    this.pendingPiece = null;
    const wall = Number(opts?.wall) || Number(this.runWall) || 0; // the wall clock this run's first segment airs at
    const startedFrom = Number(opts?.from) || 0; // the instant the loop said this run starts at, so a skip can tell which of its segments had aired
    const from = opts?.subsFrom ? await this.subRenditions(opts.subsFrom.file, opts.subsFrom.info) : null;
    const subs = Array.isArray(opts?.subs) && opts.subs.length ? opts.subs : from;
    const cursorAt = this.loopCursor; // where in the schedule the loop began this piece, for a skip to carry on from
    const gen = this.skipGen;
    // Two encoders at once is the ceiling, however the loop got here: a third waits for one to close.
    while (!this.stopped && this.procs.size >= this.chain.maxConcurrent) await sleep(50);
    // A skip cut the schedule while this piece was being prepared: it is built again from the cut, not aired from the old plan.
    if (this.skipGen !== gen) return 0;
    return new Promise((resolve) => {
      if (this.stopped) return resolve(0); // stopped while deciding what to play next: never start an encoder nobody will stop
      // One entry per encoded piece, opened at the instant its PTS starts and closed by the same handler that
      // adds what it produced to `streamTime` - so the timeline and the stream cannot disagree about when a
      // piece began. A run with no piece (a live input) records nothing.
      const base = this.streamTime; // where this run's picture starts on the stream's own clock
      const entry = piece ? { from: base, to: null, planned: Number(piece.planned) || 0, kind: piece.kind || 'content', ad: piece.ad || null } : null;
      if (entry) this.timeline.push(entry);
      const no = ++this.runNo;
      const audios = Array.isArray(opts?.audios) && opts.audios.length ? opts.audios : null;
      const count = audios ? audios.length : 1;
      const keys = ['v', ...Array.from({ length: count }, (_, i) => `a${i}`)];
      const run = {
        no, wall, base, startedFrom, planned: Number(piece?.planned) || 0, spawnedAt: Date.now(), proc: null, renditions: keys.map((key) => ({ key, playlist: path.join(this.dir, `r${no}_${key}.m3u8`) })),
        count: 0, produced: 0, ended: false, cursor: cursorAt, ...(audios ? { audios } : {}),
        ...(subs ? { subs, from: Number(opts?.subsFrom?.offset ?? opts?.from) || 0 } : {}),
      };
      this.runs.push(run);
      this.runStartedFrom = startedFrom;
      const early = this.procs.size > 0; // another run is still encoding: this one is the pre-roll
      const args = [...globalArgs(), ...statsArgs(), ...inputArgs, '-output_ts_offset', base.toFixed(3),
        '-f', 'hls', '-hls_time', String(SEG_SECONDS), '-hls_list_size', '0', '-hls_flags', 'independent_segments',
        '-hls_segment_filename', path.join(this.dir, `r${no}_%v_%05d.ts`),
        '-var_stream_map', varStreamMap(count),
        path.join(this.dir, `r${no}_%v.m3u8`)];
      const p = this.spawnEncoder(args);
      run.proc = p;
      this.procs.add(p);
      this.proc = p; // the newest child, for a caller that only wants the one
      this.chain.began(run, { early });
      // the stream clock after this run, if it makes all it was asked for; its close replaces the guess with what it made
      this.tailRun = run;
      if (this.overlap && run.planned > 0) this.streamTime = base + run.planned;
      this.dlog(`spawn run ${no}, early=${early}, stopped=${this.stopped}, dirExists=${fs.existsSync(this.dir)}`);
      this.mark('spawn');
      // Hand the loop back before the run closes, once it has made a segment (so it is known to work) and the
      // pre-roll says the next piece is due: its encoder then boots while the last seconds of this one encode.
      let released = false, watch = null;
      if (this.overlap && run.planned > 0) {
        run.ready = 0; run.readyAt = 0; run.firstAt = 0;
        watch = setInterval(() => {
          if (run.ended || this.stopped || released) return;
          const now = Date.now();
          const n = this.readySegments(run);
          if (n > run.ready) {
            run.ready = n; run.readyAt = now;
            if (!run.firstAt) { run.firstAt = now; this.noteFirstSegment(now - run.spawnedAt); }
          }
          if (!run.firstAt) return; // nothing proved yet: a run that cannot make a segment never releases the loop
          const remain = Math.max(0, run.planned - run.ready * SEG_SECONDS - (now - run.readyAt) / 1000);
          if (!this.chain.due(now / 1000, now / 1000 + remain)) return;
          released = true; run.released = true;
          clearInterval(watch);
          this.releasedEarly = true;
          resolve(run.planned);
        }, 250);
        watch.unref?.();
      }
      let err = '';
      // Every child's own speed line says whether it is keeping up with real time, which is the only warning a
      // starved encoder gives before the edge stops (`src/encoder-speed.js`; `this.watch` is a seam).
      const speed = this.watch.sample(p);
      run.speed = speed;
      this.watch.began(); // a new run gets its own 15 s: a slow child is replaced, not waited for
      this.lagging = false;
      p.stderr.on('data', (d) => (err = (err + d).slice(-1500)));
      p.on('error', (e) => { err += String(e); });
      p.on('close', (code) => {
        this.dlog(`close run ${no} code=${code} stopped=${this.stopped} produced=${run.produced}`);
        run.ended = true;
        if (watch) clearInterval(watch);
        this.procs.delete(p);
        if (this.proc === p) this.proc = null;
        this.chain.ended(run);
        this.sync();
        // The stream clock: the run that is last in line ends where it really ended; with nothing left alive it is
        // the end of the last run that made anything, so a cut or a failed early run leaves no hole behind it.
        if (this.tailRun === run) this.streamTime = base + run.produced;
        if (run.produced > 0 && run.no > this.lastOutNo) { this.lastOutNo = run.no; this.lastEnd = base + run.produced; }
        if (!this.procs.size) this.streamTime = this.lastEnd;
        if (run.dropped) this.dropFiles(run);
        if (released && !this.stopped && !run.killed && run.produced < run.planned - 1.2) {
          console.error(`[ch${this.id}] run ${no} ended ${(run.planned - run.produced).toFixed(1)}s early, after the next piece had started`);
        }
        if (entry) {
          entry.to = base + run.produced;
          if (run.dropped && !run.produced) this.timeline = this.timeline.filter((e) => e !== entry);
          // Anything older than the window a player can still seek back through is dropped: the segments
          // behind it are gone from the playlist too, so no viewer can ask about that instant again.
          this.timeline = trimTimeline(this.timeline, this.streamTime - (this.windowSegs * SEG_SECONDS + 60));
        }
        if (!run.produced) this.dlog(`run ${no} made no segments: ${hideKeys(`${cfg.ffmpeg} ${args.join(' ')}`).slice(0, 1500)}`);
        if (err.trim() && !this.stopped) {
          console.error(`[ch${this.id}] ffmpeg: ${hideKeys(err.trim().split('\n').slice(-3).join(' | '))}`);
          if (!run.produced) console.error(`[ch${this.id}] failed command: ${hideKeys(`${cfg.ffmpeg} ${args.join(' ')}`).slice(0, 1800)}`); // so a broken piece can be reproduced by hand
        }
        resolve(run.produced);
      });
    });
  }

  /** The next live folder: the sibling of one the OS would not let go of, never a reused name. */
  nextFolder() {
    this.tag = `${this.id}_${++instances}`;
    this.dir = path.join(path.dirname(this.dir), this.tag);
  }
}

/**
 * The live input lines: `-hide_banner -loglevel error -nostdin`, then one `-i` per URL with the reconnect and
 * read-timeout options a live HLS link needs. Its own function because the radio branch builds the same input
 * lines and then draws a picture over them, and because a channel's arguments are worth reading without an
 * ffmpeg behind them. Nothing here aligns the two inputs of a split source: measured on four of them, the two
 * playlists of a YouTube live start within 2 ms of each other, and what a produced segment shows is the AAC
 * packet straddling each segment cut, not a sound that runs ahead.
 */
export function liveInputs(urls) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  urls.forEach((u) => {
    if (isUrl(u)) args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '15000000');
    args.push('-i', u);
  });
  return args;
}

/**
 * A live channel that has a picture: its input lines, the silence a video-only source needs, and the map, scale
 * and resample lines every channel is encoded with. Pure - `vf` and `codec` arrive composed, `info` is the
 * `{ hasVideo, hasAudio }` `openLive` answered - so the arguments can be checked without an ffmpeg behind them.
 * The resampler is what holds a live source to the clock; it corrects drift inside a stream, never a start offset.
 */
export function liveArgs({ urls, info, vf, codec }) {
  const args = liveInputs(urls);
  const split = urls.length > 1;
  if (!info.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-shortest');
  args.push('-map', '0:v:0', '-map', split ? '1:a:0' : info.hasAudio ? '0:a:0' : '1:a:0', '-vf', vf, '-af', 'aresample=48000:async=1,aformat=channel_layouts=stereo', ...codec);
  return args;
}

/**
 * Wipe the live folder before the channel starts in it. Windows refuses the recursive removal while another program
 * still holds a file inside it (EPERM, or EBUSY), and a start is the one place that hold would cost the viewer the
 * channel - so the failure is reported and handed back rather than thrown, and the caller takes the next folder.
 * True when the folder is gone or was never there.
 */
export function clearLiveFolder(dir, { rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }), log = (msg) => console.error(msg), id = '?' } = {}) {
  try { rm(dir); return true; }
  catch (err) {
    log(`[ch${id}] live folder ${dir} could not be cleaned (${err?.code || err}): starting in the next folder`);
    return false;
  }
}

/**
 * Tune a channel in: the broadcaster a viewer already shares, or a new one started before it is registered - so a
 * start that throws leaves nothing in the map for the next viewer to inherit.
 */
export function tuneIn(live, id, make) {
  const had = live.get(id);
  if (had) return had;
  const b = make(id);
  b.start();
  live.set(id, b);
  return b;
}

/**
 * The piece covering a media instant, out of a broadcaster's timeline: the entry `at` falls in, or `null`.
 *
 * `timeline` is what one channel has already encoded, in the clock `streamTime` runs on - which is the
 * clock the player's own `currentTime` runs on, because every run is offset by it (`-output_ts_offset`).
 * The open entry - the one being encoded right now - has no `to` yet, so it is read against `planned`:
 * that is what makes a paused picture answer the spot it stopped on instead of nothing.
 *
 * Pure, and it answers the same position twice, because that is the paused case and the poll behind it
 * asks every three seconds. An instant before the oldest entry, in a gap between two of them, or past the
 * open entry's plan is `null` - no piece is airing there, and a caller must not name one.
 */
export function pieceAt(timeline, at) {
  const t = Number(at);
  if (!Array.isArray(timeline) || !Number.isFinite(t)) return null;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const e = timeline[i];
    if (e.from > t) continue; // newer than the instant asked about
    const end = e.to == null ? e.from + (Number(e.planned) || 0) : e.to;
    return t < end ? e : null; // the newest entry that starts at or before `t` decides, gap or not
  }
  return null;
}

/**
 * The timeline with the entries a player can no longer reach taken off - everything that ended before
 * `keepFrom`. Pure: the caller assigns what it gets back. The open entry always stays, and so does one that
 * is still within the window, because a rewind lands there.
 */
export function trimTimeline(timeline, keepFrom) {
  const from = Number(keepFrom);
  if (!Array.isArray(timeline)) return [];
  if (!Number.isFinite(from)) return timeline.slice();
  return timeline.filter((e) => e.to == null || e.to >= from);
}
