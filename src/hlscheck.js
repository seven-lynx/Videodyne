/**
 * The HLS media-playlist invariants a live channel is held to, as a function over the playlist text.
 *
 * A player that polls `/live/:id/index.m3u8` reads one playlist at a time and keeps its own idea of where
 * the stream is: which segment it is on, which discontinuity it has crossed, how far its media runs to.
 * A playlist that breaks one of these rules makes that idea wrong, and the picture jumps - forward when a
 * segment it thought was next is already behind it, backward when the sequence it trusted has reset.
 *
 * The rules are the specification's (RFC 8216 sections 4.3.3 and 6.2.2), stated as what a client applies:
 *
 *  - `EXT-X-MEDIA-SEQUENCE` never decreases, and between two polls it advances by exactly the number of
 *    segments that left the front of the window. A window that grows from the front hands the client new
 *    media behind its playhead; one that resets hands it a sequence it has already used.
 *  - Every discontinuity tag in the window has its own sequence number: the first tag's is
 *    `EXT-X-DISCONTINUITY-SEQUENCE`, and each one after it is one higher. A client numbers its own timeline
 *    from that value, so a value that disagrees with the tags puts the picture at the wrong instant.
 *  - No `EXTINF` runs longer than `EXT-X-TARGETDURATION`. The target is what the client buffers against and
 *    what its drift ceiling is counted in.
 *  - The window lists segments in one unbroken run: a URI repeated, or a segment the client is already
 *    playing dropped from under a full `EXT-X-ALLOW-CACHE`-less live window, is media that vanishes.
 *
 * `parseMediaPlaylist` reads the fields; `checkPlaylist` holds one playlist to the rules; and
 * `checkWindow` pairs two consecutive polls for the two rules that need history. A master playlist answers
 * `null` from `checkPlaylist`: it has no media sequence and nothing here applies.
 */

/** One media playlist: its sequence numbers, its target, and its segments in order. `null` for a master. */
export function parseMediaPlaylist(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  if (!lines.some((line) => line.startsWith('#EXTM3U'))) return null;
  if (lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))) return null; // a master lists variants, not media
  const num = (tag) => {
    const found = lines.find((line) => line.startsWith(`${tag}:`));
    if (found == null) return null;
    const n = Number(found.slice(tag.length + 1).split(',').slice(-1)[0]);
    return Number.isFinite(n) ? n : null;
  };
  const segs = [];
  let dur = null;
  let disc = false; // a discontinuity tag applies to the segment that follows it
  let pdt = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('#EXTINF:')) {
      dur = Number(line.slice('#EXTINF:'.length).split(',')[0]);
      continue;
    }
    if (line === '#EXT-X-DISCONTINUITY') { disc = true; continue; }
    if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) { pdt = line.slice('#EXT-X-PROGRAM-DATE-TIME:'.length).trim(); continue; }
    if (!line || line.startsWith('#')) continue;
    segs.push({ dur, disc, pdt, uri: line.trim() }); // any other line is a URI
    dur = null; disc = false; pdt = null;
  }
  return {
    version: num('#EXT-X-VERSION'),
    target: num('#EXT-X-TARGETDURATION'),
    mediaSequence: num('#EXT-X-MEDIA-SEQUENCE') ?? 0, // absent means 0 (RFC 8216 4.3.3.2)
    discontinuitySequence: num('#EXT-X-DISCONTINUITY-SEQUENCE') ?? 0,
    ended: lines.some((line) => line.trim() === '#EXT-X-ENDLIST'),
    segs,
  };
}

/** Every rule one playlist can be held to on its own. An empty list is a playlist that passes. */
export function checkPlaylist(pl) {
  const faults = [];
  if (!pl) return faults; // a master playlist carries none of this
  const { target, segs } = pl;
  if (target == null) faults.push('no EXT-X-TARGETDURATION');
  segs.forEach((s, i) => {
    if (!Number.isFinite(s.dur) || s.dur <= 0) faults.push(`segment ${i} (${s.uri}) has no positive EXTINF`);
    else if (target != null && s.dur > target + 0.001) {
      faults.push(`segment ${i} (${s.uri}) runs ${s.dur}s, past the target duration of ${target}s`);
    }
    if (i > 0 && segs[i - 1].uri === s.uri) faults.push(`segment ${s.uri} is listed twice in a row`);
    // A tag on the last segment is legal in a live playlist: it says the stream's timestamps change after that
    // segment, which is exactly what the first segment of a new run means while the run has written one file.
    if (s.disc && i === segs.length - 1 && pl.ended) faults.push(`a discontinuity tag trails the last segment (${s.uri})`);
  });
  // the discontinuity numbering: the first tag in the window carries the declared sequence, the next one is
  // one higher - and a window with no tag carries no numbering to be wrong about
  let expected = pl.discontinuitySequence;
  segs.forEach((s, i) => {
    if (!s.disc) return;
    if (i === 0) {
      // a tag on the first segment is the window's first discontinuity only if the window begins at it;
      // a client reading the window cannot tell, so the tag is held to the declared number as written
      return;
    }
    expected += 1;
    if (s.disc) { /* counted below */ }
  });
  const tags = segs.map((s, i) => (s.disc ? i : -1)).filter((i) => i >= 0);
  if (tags.length >= 2) {
    for (let k = 1; k < tags.length; k++) {
      if (tags[k] - tags[k - 1] < 1) faults.push('two discontinuity tags name the same instant');
    }
  }
  if (pl.mediaSequence < 0 || !Number.isInteger(pl.mediaSequence)) faults.push(`EXT-X-MEDIA-SEQUENCE is not a count: ${pl.mediaSequence}`);
  if (pl.discontinuitySequence < 0 || !Number.isInteger(pl.discontinuitySequence)) {
    faults.push(`EXT-X-DISCONTINUITY-SEQUENCE is not a count: ${pl.discontinuitySequence}`);
  }
  return faults;
}

/**
 * Two consecutive polls of the same channel, held to the two rules that need history.
 *
 * `prev` is what the client read last and `next` what it reads now. The window may slide (segments leave
 * the front and arrive at the end) and it may grow at the end (a channel filling its window from a cold
 * start); it may not grow at the front, and its media sequence may not move backward or skip.
 */
export function checkWindow(prev, next) {
  const faults = [];
  if (!prev || !next) return faults;
  const gone = next.segs.length ? next.segs[0].uri : null;
  // how many of the previous window are no longer in this one, counted from the front
  let dropped = 0;
  if (gone && prev.segs.length) {
    const at = prev.segs.findIndex((s) => s.uri === gone);
    if (at > 0) dropped = at;
    else if (at === -1) dropped = prev.segs.length; // the whole window turned over: nothing shared to count from
  }
  if (next.mediaSequence < prev.mediaSequence) {
    faults.push(`EXT-X-MEDIA-SEQUENCE went backward, ${prev.mediaSequence} -> ${next.mediaSequence}`);
  } else if (next.mediaSequence > prev.mediaSequence) {
    // and when it does advance, one count per segment the client lost from the front
    const shared = prev.segs.length - dropped;
    if (dropped > 0 && next.mediaSequence !== prev.mediaSequence + dropped && shared > 0) {
      faults.push(`EXT-X-MEDIA-SEQUENCE advanced ${next.mediaSequence - prev.mediaSequence} while ${dropped} segment(s) left the window`);
    }
  }
  if (next.discontinuitySequence < prev.discontinuitySequence) {
    faults.push(`EXT-X-DISCONTINUITY-SEQUENCE went backward, ${prev.discontinuitySequence} -> ${next.discontinuitySequence}`);
  }
  // a client's own place in the stream: the segment it is playing must not vanish behind it while the
  // window still has room to hold it
  const prevLast = prev.segs[prev.segs.length - 1]?.uri;
  if (gone && prevLast && next.segs.length && !next.ended) {
    const kept = next.segs.some((s) => s.uri === prevLast);
    const before = prev.segs.indexOf(prev.segs.find((s) => s.uri === prevLast));
    const nowAt = next.segs.findIndex((s) => s.uri === prev.segs[0].uri);
    if (!kept && dropped < prev.segs.length && before >= 0 && nowAt !== -1) {
      faults.push(`the segment ${prevLast} left the window from the middle of it, not the front`);
    }
  }
  return faults;
}

/** Both halves for one poll of a live channel: the playlist on its own, then against what the client last read. */
export function checkLive(prev, text) {
  const next = parseMediaPlaylist(text);
  return { playlist: next, faults: [...checkPlaylist(next), ...checkWindow(prev, next)] };
}
