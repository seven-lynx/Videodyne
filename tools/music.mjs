#!/usr/bin/env node
// The check a music channel offer (`src/music.js`) can have: ask yt-dlp what the curator lists right now,
// and add up whether that is enough to fill a channel the guide will actually make.
//
//   node tools/music.mjs                 check every row
//   node tools/music.mjs --id hallyu     check one row
//   node tools/music.mjs --limit 25      read more of each listing (default 12)
//
// The binary is `YTDLP_PATH` when that is set and `yt-dlp` otherwise, the same rule `cfg.ytdlp` gives
// the server (`src/config.js`), so a check can use the build the install actually plays with.
//
// What it answers per row: whether the channel still lists videos the scanner can use, how many minutes
// that is (a genre channel needs `minChannelMinutes`, 30 by default, before the planner creates it), and
// how many of the titles come apart as `Artist - Title` - the number that decides whether the guide reads
// like a music channel or like a feed of shouts. It needs yt-dlp and a network, which is why it is here and
// not in the suite: `verified` in each row is the date its page last answered, and this is the stronger
// check. A row that comes back DEAD or SHORT should be replaced or dropped, never shipped as it stands.
import { spawnSync } from 'node:child_process';
import { MUSIC_CHANNELS } from '../src/music.js';
import { artistAndTitle, entriesFrom, scanUrl } from '../src/youtube.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
/** The scanner's own binary (`cfg.ytdlp`): an environment override first, then PATH. */
const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
/** The planner's own threshold (`minChannelMinutes`, `src/db.js`): below this a genre channel is not made. */
const MIN_MINUTES = 30;
const limit = Math.max(1, Number(opt('--limit')) || 12);

/**
 * One row, one yt-dlp call. `entriesFrom` is the scanner's own parser, so what is counted here is exactly
 * what a scan would store - a listing the scanner would reject cannot pass by counting it differently, and
 * `splitArtist` is the same option `src/scanner.js` passes, so `parseable` counts the titles that really do
 * come apart as `Artist - Title` rather than reporting 0 for every row.
 */
function check(c) {
  const r = spawnSync(YTDLP, ['-J', '--flat-playlist', '--no-warnings', '--ignore-errors', '--playlist-end', String(limit), scanUrl(c.url)],
    { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  // Nothing but yt-dlp can read a YouTube channel, so a host without it cannot answer this at all: say that
  // once and do not report every row as broken when the tool is what is missing.
  if (r.error?.code === 'ENOENT') return { skip: true };
  if (r.status !== 0) {
    const why = String(r.stderr || '').trim().split('\n').filter(Boolean).pop() || `exit ${r.status}`;
    return { state: 'DEAD', why };
  }
  let json;
  try { json = JSON.parse(r.stdout); } catch { return { state: 'DEAD', why: 'the answer was not JSON' }; }
  const items = entriesFrom(json, { splitArtist: true });
  if (!items.length) return { state: 'DEAD', why: 'it listed no playable video' };
  const minutes = Math.round(items.reduce((n, i) => n + i.runtime, 0) / 60);
  const parseable = items.filter((i) => i.artist).length;
  const newest = items.map((i) => i.aired).filter(Boolean).sort().pop() || 'no date';
  return { state: minutes >= MIN_MINUTES ? 'OK' : 'SHORT', items: items.length, minutes, parseable, newest };
}

const only = opt('--id');
const rows = only ? MUSIC_CHANNELS.filter((c) => c.id === only) : MUSIC_CHANNELS;
if (!rows.length) {
  console.log(`no such music channel: ${only}${MUSIC_CHANNELS.length ? ` (have ${MUSIC_CHANNELS.map((c) => c.id).join(', ')})` : ''}`);
  process.exitCode = 1;
} else {
  let bad = 0, skipped = 0;
  for (const c of rows) {
    const r = check(c);
    if (r.skip) { skipped++; continue; }
    if (r.state === 'DEAD') { bad++; console.log(`DEAD  ${c.id}: ${c.curator} - ${r.why}`); continue; }
    if (r.state === 'SHORT') bad++;
    const share = r.parseable ? `${r.parseable}/${r.items}` : `0/${r.items}`;
    console.log(`${r.state.padEnd(5)} ${c.id}: ${r.items} video(s), ${r.minutes} min (needs ${MIN_MINUTES}), ${share} Artist - Title, newest ${r.newest} - ${c.curator}`);
  }
  if (skipped) console.log(`SKIP ${skipped} row(s): yt-dlp is not on PATH, and nothing else can read a channel`);
  else console.log(`${rows.length} row(s): ${bad} not airing enough to fill a channel`);
  if (bad) process.exitCode = 1;
}
