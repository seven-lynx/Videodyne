// Audio-language and subtitle choice for TV and movies.
//  - the audio track in the preferred language is used when the file has one (not just "the first track")
//  - when the file has no audio in that language (a Japanese show, a foreign film), preferred-language subtitles are burned into the picture
//    (a live stream has no subtitle menu); a "forced" subtitle track (foreign dialogue inside an English film) is burned in too
// Subtitles come from a file beside the video (Movie.en.srt) or from a text track inside it. Embedded tracks are extracted once to the
// config folder in the background (reading a big file over a network share can take a while), so the first airing may be without them.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cfg } from './config.js';
import { run } from './media.js';
import { fontFamily } from './lyrics.js';

const LANGS = {
  eng: ['en', 'eng', 'english'], fre: ['fr', 'fre', 'fra', 'french'], ger: ['de', 'ger', 'deu', 'german'], spa: ['es', 'spa', 'spanish'],
  ita: ['it', 'ita', 'italian'], jpn: ['ja', 'jpn', 'japanese'], kor: ['ko', 'kor', 'korean'], chi: ['zh', 'chi', 'zho', 'chinese'],
  rus: ['ru', 'rus', 'russian'], por: ['pt', 'por', 'portuguese'], dut: ['nl', 'dut', 'nld', 'dutch'], swe: ['sv', 'swe', 'swedish'],
  nor: ['no', 'nor', 'nob', 'norwegian'], dan: ['da', 'dan', 'danish'], fin: ['fi', 'fin', 'finnish'], pol: ['pl', 'pol', 'polish'],
  tur: ['tr', 'tur', 'turkish'], hin: ['hi', 'hin', 'hindi'], ara: ['ar', 'ara', 'arabic'], wel: ['cy', 'wel', 'cym', 'welsh'],
};
const BY_CODE = new Map();
for (const [canon, codes] of Object.entries(LANGS)) for (const c of codes) BY_CODE.set(c, canon);
export const LANGUAGE_CHOICES = [['eng', 'English'], ['fre', 'French'], ['ger', 'German'], ['spa', 'Spanish'], ['ita', 'Italian'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['chi', 'Chinese'], ['rus', 'Russian'], ['por', 'Portuguese'], ['dut', 'Dutch'], ['wel', 'Welsh']];

/** "en" / "eng" / "English" -> "eng"; unknown or undetermined -> "" */
export function normLang(x) {
  const s = String(x || '').toLowerCase().trim().split(/[-_]/)[0];
  if (!s || s === 'und' || s === 'unk' || s === 'mis') return '';
  return BY_CODE.get(s) || s;
}

const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);
const SKIP_TITLE = /commentary|director|description|audio desc/i;

/**
 * Which audio track, and which subtitle track (if any) to burn in.
 * info: { audio: [{lang,title,default}], subs: [{lang,title,codec,forced}] }; prefs: { language, subtitleMode: off | soft | foreign | always, audioPref }
 * -> { audio: 0-based index among audio streams, sub: 0-based index among subtitle streams | null, pref: 'eng', used: the language picked | null }
 */
export function choose(info, prefs) {
  const pref = normLang(prefs.language) || 'eng';
  const audio = info?.audio || [], subs = info?.subs || [];
  // a show's own choice outranks the global language; a language this file does not carry falls through to the global one
  const want = [...new Set([normLang(prefs.audioPref), pref].filter(Boolean))];
  let ai = -1;
  for (const lang of want) {
    ai = audio.findIndex((a) => normLang(a.lang) === lang && !SKIP_TITLE.test(a.title || ''));
    if (ai < 0) ai = audio.findIndex((a) => normLang(a.lang) === lang);
    if (ai >= 0) break;
  }
  const matched = ai >= 0;
  if (ai < 0) ai = 0;
  const used = normLang(audio[ai]?.lang) || null;
  const spoken = matched || !used; // an untagged track is assumed to be fine rather than burning subtitles over it
  let sub = null;
  const mode = prefs.subtitleMode || 'foreign';
  // `soft` is not the encoder's business: the live master publishes a SUBTITLES rendition per text track and
  // the web player attaches one (a film's own menu reads `GET /vod/:id/tracks`), so nothing is chosen to burn.
  if (mode !== 'off' && mode !== 'soft') {
    const ok = (s) => TEXT_SUBS.has(String(s.codec || '').toLowerCase()) && normLang(s.lang) === pref && !SKIP_TITLE.test(s.title || '');
    const full = subs.findIndex((s) => ok(s) && !s.forced && !/sdh|hearing|\bcc\b/i.test(s.title || ''));
    const any = full >= 0 ? full : subs.findIndex((s) => ok(s) && !s.forced);
    const forced = subs.findIndex((s) => ok(s) && s.forced);
    if (mode === 'always') sub = any >= 0 ? any : forced >= 0 ? forced : null;
    else sub = !spoken ? (any >= 0 ? any : forced >= 0 ? forced : null) : (forced >= 0 ? forced : null);
  }
  return { audio: ai, sub: sub === -1 ? null : sub, pref, used, spoken };
}

// ---- the live subtitle renditions (A6) -------------------------------------------------------------------------------------
// The live master publishes one `EXT-X-MEDIA:TYPE=SUBTITLES` entry per text track of the file that is airing,
// and each of those renditions answers WebVTT cut on the video's own segment boundaries (`src/webvtt.js`).
// The tracks are the same two shapes the file's own menu lists: a sidecar beside the video, and an embedded
// text stream the probe already sees. Extraction is the burn-in path's cost (the whole file is read once),
// so it goes to the same config folder, one at a time, and a run that asks before it is ready offers fewer
// renditions rather than waiting for a big file.

/** Every sidecar a rendition could publish: `.srt`, `.vtt` and the ASS family, with the language its name carries. */
export function subtitleSources(file, info) {
  const out = [];
  try {
    const d = path.dirname(file), base = path.parse(file).name.toLowerCase();
    for (const n of fs.readdirSync(d).sort()) {
      if (!/\.(srt|vtt|ass|ssa)$/i.test(n) || !n.toLowerCase().startsWith(base)) continue;
      const mid = n.slice(base.length, n.length - path.extname(n).length).toLowerCase().split('.').filter(Boolean);
      out.push({ name: n, lang: mid.map(normLang).find(Boolean) || '', pick: { source: 'sidecar', file: path.join(d, n) } });
    }
  } catch { /* no folder to list: an address, or a file that is gone */ }
  (info?.subs || []).forEach((s, i) => {
    if (!TEXT_SUBS.has(String(s.codec || '').toLowerCase())) return; // a bitmap a browser could not draw is not a rendition
    out.push({ name: s.title || `Subtitle ${out.length + 1}`, lang: s.lang || '', pick: { source: 'embedded', index: i } });
  });
  return out;
}

const vttPending = new Map(); // cache file -> promise, so two runs cannot extract the same track twice
let vttRunning = 0;

/**
 * One subtitle track as WebVTT text, or null while it is still being extracted.
 *
 * `wait` is milliseconds a caller may spend waiting for an extraction it just started (a run starting has a
 * second or two of slack; the warm loop has minutes). The file is cached in the config folder under a hash of
 * the source and its mtime, so a rescanned library and a restarted server reuse it.
 */
export async function webvttFor(file, src, size, pick, wait = 0) {
  const from = pick?.source === 'sidecar' ? pick.file : file;
  if (!from) return null;
  let stamp = 0;
  try { stamp = fs.statSync(from).mtimeMs; } catch { return null; }
  const out = path.join(dir(), `${key(`${from}|${stamp}|${pick.source === 'sidecar' ? 'sidecar' : pick.index}`)}.vtt`);
  try { return fs.readFileSync(out, 'utf8'); } catch { /* not extracted yet */ }
  if (!vttPending.has(out)) {
    if (vttRunning >= 1) return null; // one whole-file read at a time, as the burn-in path has it
    vttRunning++;
    fs.mkdirSync(dir(), { recursive: true });
    const args = src === 'sidecar'
      ? ['-nostdin', '-v', 'error', '-y', '-i', from, '-f', 'webvtt', out]
      : ['-nostdin', '-v', 'error', '-y', '-i', from, '-map', `0:s:${pick.index}`, '-c:s', 'webvtt', '-f', 'webvtt', out];
    const p = run(cfg.ffmpeg, args, { timeout: 30 * 60 * 1000 })
      .then((r) => {
        if (r.code !== 0) { try { fs.rmSync(out, { force: true }); } catch { /* ignore */ } }
      })
      .catch(() => {})
      .finally(() => { vttRunning--; vttPending.delete(out); });
    vttPending.set(out, p);
  }
  if (wait <= 0) return null;
  await Promise.race([vttPending.get(out), new Promise((r) => setTimeout(r, wait))]);
  try { return fs.readFileSync(out, 'utf8'); } catch { return null; }
}

// ---- subtitle files ---------------------------------------------------------------------------------------------------------
const dir = () => path.join(cfg.configDir, 'subs');
const key = (s) => crypto.createHash('md5').update(s).digest('hex');
const pending = new Map(); // cache file -> promise (one extraction at a time, never twice for the same file)
let running = 0;

function sidecar(file, pref) {
  try {
    const d = path.dirname(file), base = path.parse(file).name.toLowerCase();
    const names = fs.readdirSync(d);
    const codes = new Set(LANGS[pref] || [pref]);
    const cands = names.filter((n) => /\.(srt|ass|ssa|vtt)$/i.test(n) && n.toLowerCase().startsWith(base)).map((n) => {
      const mid = n.slice(base.length, n.length - path.extname(n).length).toLowerCase().split('.').filter(Boolean);
      return { n, tags: mid };
    });
    const hit = cands.find((c) => c.tags.some((t) => codes.has(t)) && !c.tags.includes('forced') && !c.tags.includes('sdh'))
      || cands.find((c) => c.tags.some((t) => codes.has(t)))
      || cands.find((c) => !c.tags.length); // Movie.srt: the file's own subtitles, taken to be in the preferred language
    return hit ? path.join(d, hit.n) : null;
  } catch { return null; }
}

function convert(args, out) {
  if (pending.has(out)) return null;
  if (running >= 1) return null; // one at a time: reading a whole video file is the expensive part
  running++;
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${out}.part.ass`;
  const p = run(cfg.ffmpeg, ['-nostdin', '-v', 'error', '-y', ...args, tmp], { timeout: 15 * 60 * 1000 })
    .then((r) => { try { if (r.code === 0 && fs.existsSync(tmp)) fs.renameSync(tmp, out); else fs.rmSync(tmp, { force: true }); } catch { /* ignore */ } })
    .finally(() => { running--; pending.delete(out); });
  pending.set(out, p);
  return p;
}

/**
 * The ASS file to burn in for this choice, or null when it is not ready yet (an extraction is started and later airings use it).
 * Always a file inside the config folder with a plain name, so nothing in a media path can break a filter string.
 */
export function subtitleFile(file, size, choice, info, convertFn = convert) {
  try {
    // A media-server item is an address, not a path (`ms://1/141/...`, an https URL): there is no folder beside it to
    // hold a sidecar, and asking one for a directory listing is a read that cannot succeed. Its subtitle is a stream
    // inside the file itself and is extracted by that stream's index (PLEX2/P7).
    const address = /^[a-z][\w+.-]*:\/\//i.test(String(file));
    const side = address ? null : sidecar(file, choice.pref);
    if (side) {
      const out = path.join(dir(), `${key(`${side}|${fs.statSync(side).mtimeMs}`)}.ass`);
      if (fs.existsSync(out)) return out;
      convertFn(['-i', side], out);
      return null;
    }
    if (choice.sub == null) return null;
    const out = path.join(dir(), `${key(`${file}|${size}|${choice.sub}`)}.ass`);
    if (fs.existsSync(out)) return out;
    convertFn(['-i', file, '-map', `0:s:${choice.sub}`, '-c:s', 'ass'], out);
    return null;
  } catch { return null; }
}

/** What to do for a piece of content: { audio, subs: path | null, track }. Never waits for an extraction. */
export function select(file, info, prefs) {
  if (!info || (!info.audio?.length && !info.subs?.length)) return { audio: 0, subs: null, track: null };
  const c = choose(info, prefs);
  let subs = null;
  const mode = prefs.subtitleMode || 'foreign';
  // `soft` never reaches the encoder even over audio in another language: the picture stays clean and the
  // track is the player's to draw.
  const wanted = mode !== 'off' && mode !== 'soft' && (c.sub != null || !c.spoken || mode === 'always');
  if (wanted) subs = subtitleFile(file, info.size || 0, c, info);
  return { audio: c.audio, subs, track: c.used };
}

/**
 * The ASS file to burn for one track a caller named, in the two shapes `/vod/:id/tracks` lists:
 * `{ source: 'embedded', index }` is a text stream inside the file, `{ source: 'sidecar', file }` is a
 * `.srt`/`.vtt` beside it. Same contract as `subtitleFile()` - a conversion already running answers
 * null and is picked up by the next ask - because burning a subtitle always means an ASS file, and the
 * HLS door has to be able to name the one the viewer picked rather than the server's default.
 */
export function trackSubtitle(file, size, pick, convertFn = convert) {
  try {
    if (pick.source === 'sidecar') {
      const out = path.join(dir(), `${key(`${pick.file}|${fs.statSync(pick.file).mtimeMs}`)}.ass`);
      if (fs.existsSync(out)) return out;
      convertFn(['-i', pick.file], out);
      return null;
    }
    const out = path.join(dir(), `${key(`${file}|${size}|${pick.index}`)}.ass`);
    if (fs.existsSync(out)) return out;
    convertFn(['-i', file, '-map', `0:s:${pick.index}`, '-c:s', 'ass'], out);
    return null;
  } catch { return null; }
}

/**
 * A path as the value of a filter option. An option ends at ':' and a backslash is an escape there, and ffmpeg
 * unescapes twice — once for the graph, once for the option — so a Windows drive letter needs two backslashes:
 * `C:/x` splits at the colon and `C\:/x` still reaches the filter as `C`; only `C\\:/x` survives. Measured on
 * ffmpeg 2026-10-04 for `subtitles=`, `movie=` and `drawtext=` in both -vf and -filter_complex.
 */
export const filterPath = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\\\:');

/**
 * A copy of `file` inside `dir`, named from its own path and modification time: hex and one extension, so the
 * name itself can carry no quote, and a re-uploaded logo gets a fresh copy. `filterPath` escapes `\` and `:`
 * only and no backslash form survives ffmpeg's two parsing levels (#24), so a file from a folder that may hold
 * an apostrophe is copied here and the filter graph names the copy. A source that is gone, or a copy that
 * fails, returns the original path: staging must never cost a segment.
 */
export function stageAsset(dir, file) {
  try {
    const st = fs.statSync(file);
    const ext = path.extname(file).toLowerCase();
    const out = path.join(dir, key(`${path.resolve(file)}|${st.mtimeMs}|${st.size}`) + (/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : ''));
    if (!fs.existsSync(out)) fs.copyFileSync(file, out);
    return out;
  } catch { return file; }
}

/**
 * The filter that draws the subtitles. The video was cut with -ss, so its timestamps are shifted to match the
 * subtitle file and back. `stage` moves a path from outside the channel's folder somewhere the filter may name it
 * (#24) before it is escaped; the default leaves both paths as they are.
 */
export function subtitleFilter(assFile, offset, { stage = (f) => f, fontFile = cfg.fontFile } = {}) {
  const f = filterPath(stage(assFile));
  const font = filterPath(fontFile ? path.dirname(stage(fontFile)) : '');
  const style = `FontName=${fontFamily(fontFile)},FontSize=15,Outline=1.6,Shadow=0.8,MarginV=24,Bold=1`;
  const shift = Math.max(0, offset || 0);
  const pre = shift > 0.05 ? `setpts=PTS+${shift.toFixed(3)}/TB,` : '';
  const post = shift > 0.05 ? `,setpts=PTS-${shift.toFixed(3)}/TB` : '';
  return `${pre}subtitles=filename=${f}:fontsdir=${font}:force_style='${style}'${post}`;
}

// ---- the announcer's level -------------------------------------------------------------------------------------------------
// The voice-over is the piece a viewer notices first, so how loud it sits is a setting (`promoVolume`, 10-100 in
// Setup > Presentation) rather than a literal in the filter graph. ffmpeg's `volume` filter and an <audio> element both take a
// linear factor, so a percentage is the only conversion either surface needs.
const VOICE_PERCENT = 70; // the `promoVolume` default in db.js, for a caller that hands over something unusable

/** A percentage (10-100) as the linear factor a `volume` filter takes: 70 -> 0.7. Clamped, never thrown. */
export function announceVolume(percent) {
  const p = Number(percent);
  return Math.round(Math.min(100, Math.max(10, Number.isFinite(p) && p > 0 ? p : VOICE_PERCENT))) / 100;
}
