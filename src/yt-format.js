/**
 * The format ladder one video is resolved with.
 *
 * A combined format is one input, and the broadcaster plays one input for a programme; that is the first rung
 * and it stays there as long as YouTube offers one. Many uploads at 1080p and above are separate tracks only,
 * so the ladder then asks for the pair - a video stream and an audio stream - which the broadcaster plays as
 * two inputs (`src/broadcaster.js` `runContent`, the same [video, audio] shape a YouTube live source uses).
 * The combined rungs stay at 720 because `b` is capped there and the pair only exists above it: asking for
 * `b[height<=1080]/b` returns the 720 combined answer for a video too big to combine, which is the resolution
 * the owner reported.
 *
 * `maxHeight` is the `maxYtHeight` setting (480..2160, 1080 by default). It bounds the pair and the combined
 * format alike, so a machine that cannot encode 1080p keeps both rungs below it.
 */
export function ytFormat(maxHeight = 1080) {
  const h = Math.min(2160, Math.max(480, Math.round(Number(maxHeight) || 1080)));
  return [`b[height<=${h}]/b[height<=720]`, `bv*[height<=${h}]+ba`, `bv*[height<=720]+ba`].join('/');
}

/** One answer of `yt-dlp -g` read the way the broadcaster reads it: the URL, or the two a pair answer gives. */
export function streamFrom(urls) {
  if (urls.length === 1) return { url: urls[0] };
  if (urls.length === 2) return { url: null, urls, why: 'it has no combined format' };
  return { url: null, urls, why: urls.length ? `${urls.length} stream URLs` : 'no stream URL' };
}
