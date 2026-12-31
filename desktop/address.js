// The address a viewer typed, as the addresses to try. This file requires no `electron`, so test/ drives it
// without a window - the same seam desktop/session.js and desktop/embedded.js offer.
//
// The server holds two doors - `VIDEODYNE_PORT` (8420) and its TLS listener (8443) - and `new URL` gives a
// name typed with no port the scheme's default instead: 443 for `https://`, 80 for a typed `http://`, which
// is a door this server does not hold. Measured 2026-12-31, `https://videodyne.roamtheweb.app:8443/` answers
// 200 and `:443` resets the connection, so that default is tried last and only as a last resort: a server
// behind a proxy on 443 still answers there, and a typed port is tried alone because the owner has said which
// door it is.

const TLS_PORT = 8443;
const PLAIN_PORT = 8420;

// "192.168.1.110:8420?key=ABC" -> { origin, key }
function parse(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (s.includes('://')) return null; // `ftp://nas`, `rtsp://box/live`: not an address this window can load
    s = 'http://' + s;
  }
  try { const u = new URL(s); return { origin: u.origin, key: u.searchParams.get('key') || '' }; } catch { return null; }
}

/**
 * Every origin to try, the typed one first, each carrying the key it was typed with. One entry when the
 * owner named a port or typed a scheme around one; the server's two doors otherwise, then the scheme's own.
 */
function tries(input) {
  const s = parse(input);
  if (!s) return [];
  // `URL` keeps the port as typed and leaves it empty when the input carried none, whatever the scheme's
  // default is - so an empty one is exactly "the owner typed no port".
  if (new URL(s.origin).port) return [s];
  const u = new URL(s.origin);
  const host = u.hostname; // an IPv6 literal already carries its brackets here
  const doors = [`https://${host}:${TLS_PORT}`, `http://${host}:${PLAIN_PORT}`];
  if (!doors.includes(s.origin)) doors.push(s.origin); // the scheme's own default, last
  return doors.map((origin) => ({ origin, key: s.key }));
}

module.exports = { parse, tries };
