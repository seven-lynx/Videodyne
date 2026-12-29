// A Kodi-style `.nfo` read into the plain object the scanner stores: `parseNfo` takes the file's text and
// answers one shape whatever the file carried. The fields that repeat - studio, genre, actor, tag, thumb -
// are arrays by declaration rather than by count, so a single entry does not arrive as a string where the
// scanner expects a list, and `parseTagValue: false` keeps "1999" the string the file carried. Attributes
// are ignored too, so a skin's decoration cannot change what is read. It knows nothing about the
// filesystem: the caller reads the file, this module reads the text.

import { XMLParser } from 'fast-xml-parser';

const ARRAYS = new Set(['studio', 'genre', 'actor', 'tag', 'video', 'audio', 'rating', 'thumb', 'artist']);
const parser = new XMLParser({
  ignoreAttributes: true, parseTagValue: false, trimValues: true,
  isArray: (name) => ARRAYS.has(name),
});
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const str = (v) => (v == null ? '' : typeof v === 'object' ? str(v['#text']) : String(v).trim());
const num = (v) => { const n = parseFloat(str(v)); return Number.isFinite(n) ? n : null; };
const list = (v) => [...new Set(arr(v).map(str).filter(Boolean))];

/** Parse a Kodi/Jellyfin/Emby style .nfo. Returns null if unparseable. */
export function parseNfo(text) {
  try {
    const doc = parser.parse(text.replace(/^﻿/, ''));
    const kind = Object.keys(doc).find((k) => k !== '?xml');
    if (!kind) return null;
    const n = doc[kind] || {};
    const vid = arr(n.fileinfo?.streamdetails?.video)[0];
    let rating = num(n.rating);
    if (rating == null) rating = num(arr(n.ratings?.rating)[0]?.value);
    const runtimeMin = num(n.runtime);
    const dateYear = parseInt(str(n.premiered || n.aired || n.releasedate).slice(0, 4), 10);
    return {
      kind,
      title: str(n.title) || str(n.originaltitle),
      plot: str(n.plot) || str(n.outline),
      year: num(n.year) ?? (Number.isFinite(dateYear) ? dateYear : null),
      aired: str(n.aired || n.premiered),
      season: num(n.season),
      episode: num(n.episode),
      showtitle: str(n.showtitle),
      artist: list(n.artist)[0] || '',
      album: str(n.album),
      // `tools/mvfix.mjs` writes both of these (`nfoXml`) and POP reads them for a pop-up fact
      director: str(n.director),
      rating,
      mpaa: str(n.mpaa || n.certification),
      studios: list(n.studio),
      genres: list(n.genre),
      // Kodi's artwork element: a URL, or a file beside the NFO. `src/scanner.js` decides which of the
      // two a show's tile may use, because a remote one is not always the show's own picture.
      thumbs: list(n.thumb),
      actors: arr(n.actor).map((a) => ({ name: str(a?.name), role: str(a?.role) })).filter((a) => a.name).slice(0, 15),
      durationSec: num(vid?.durationinseconds),
      runtimeSec: runtimeMin ? runtimeMin * 60 : null,
    };
  } catch {
    return null;
  }
}
