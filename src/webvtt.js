// WebVTT, as much of it as a live subtitle rendition needs: read the cues, cut them to one segment's window.
//
// A channel's subtitle rendition is one `.vtt` file per segment, cut on exactly the boundaries the video
// segments are cut on, so a cue and the picture it belongs to stay together across a run boundary. The
// whole track is extracted once (ffmpeg, `-f webvtt`), and every segment is this module slicing that text:
// no second ffmpeg per segment, and the arithmetic is a pure function a test can hold.
//
// Times are seconds. A cue that starts before the window is kept if it is still on screen inside it, with
// its start clamped to the window, because a subtitle that began a second early is still the line being
// spoken; a cue that ends at the window's first instant is not.

const TIME = /^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})$/;

/** Ticks in an MPEG-TS timestamp: 90 kHz, the rate `X-TIMESTAMP-MAP` is written against. */
export const MPEG_TS_CLOCK = 90000;

/** `00:01:02.500` -> 62.5, or null for a line that is not a cue stamp. */
export function parseStamp(text) {
  const m = TIME.exec(String(text ?? '').trim());
  if (!m) return null;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

/** Seconds -> `00:01:02.500`, the form WebVTT requires (hours are not optional). */
export function stamp(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s - h * 3600) / 60), rest = s - h * 3600 - m * 60;
  const whole = Math.floor(rest), ms = Math.round((rest - whole) * 1000);
  const carry = ms === 1000 ? 1 : 0;
  const sec = whole + carry, milli = carry ? 0 : ms;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(milli).padStart(3, '0')}`;
}

/** Every cue in a WebVTT document: `[{ start, end, text }]`, settings and identifiers dropped. */
export function parseCues(text) {
  const out = [];
  const blocks = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l !== '');
    if (!lines.length || /^WEBVTT/.test(lines[0]) || /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [from, to] = lines[at].split('-->');
    const start = parseStamp(from), end = parseStamp(String(to).trim().split(/\s+/)[0]);
    if (start == null || end == null) continue;
    const body = lines.slice(at + 1).join('\n');
    if (body) out.push({ start, end, text: body });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * The cues that are on screen inside `[from, to)`, shifted so the window starts at zero - which is the
 * first instant of the segment this file belongs to. `null` means the segment carries no line at all.
 */
export function sliceCues(cues, from, to) {
  const kept = [];
  for (const cue of cues || []) {
    if (cue.end <= from || cue.start >= to) continue;
    // Milliseconds are the whole of a WebVTT timestamp, so the shift is rounded there: 12.4 - 10 is
    // 2.4000000000000004 in binary, and a cue whose start drifts a millionth of a second is one a diff sees.
    const start = Math.round((Math.max(cue.start, from) - from) * 1000) / 1000;
    const end = Math.round((Math.min(cue.end, to) - from) * 1000) / 1000;
    if (end - start <= 0) continue;
    kept.push({ start, end, text: cue.text });
  }
  return kept.length ? kept : null;
}

/**
 * One segment's WebVTT file: the header, then each kept cue with its time moved into the window.
 *
 * `streamPts`, in seconds, is where this segment starts on the stream's own clock. Given it, the header
 * carries `X-TIMESTAMP-MAP`, the pair that tells a player what the file's zero means: the segment's cue times
 * are offsets into a file, and the picture they belong to is stamped by the encoder. Without the pair hls.js
 * reads no cue to a time at all, so the captions a channel offers are listed and never drawn. Omitted, the
 * header is the bare one an empty file or a fixture's own text has.
 */
export function segmentVtt(cues, from, to, streamPts) {
  const kept = sliceCues(cues, from, to);
  if (!kept) return null;
  const at = Number(streamPts);
  const map = Number.isFinite(at) && at >= 0 ? [`X-TIMESTAMP-MAP=MPEGTS:${Math.round(at * MPEG_TS_CLOCK)},LOCAL:00:00:00.000`] : [];
  const lines = ['WEBVTT', ...map, ''];
  for (const cue of kept) lines.push(`${stamp(cue.start)} --> ${stamp(cue.end)}`, cue.text, '');
  return lines.join('\n');
}
