/**
 * A time of day on the web, in the channel's own format: `h:mm AM/PM`, no leading zero on the hour.
 *
 * `toLocaleTimeString([], {hour, minute})` follows the device's 24-hour setting, so a browser set to
 * 24 hours drew `17:30` on the guide, the station page, the card and the banner while the TV app and the
 * Roku read 12 hours (coordinator step 202). This is the one function: epoch seconds in, the channel's
 * text out, and the meridiem is the English word rather than a translation.
 */

const two = (n) => String(n).padStart(2, '0');

function parts(seconds) {
  const n = Number(seconds);
  const d = new Date((Number.isFinite(n) ? n : 0) * 1000);
  const h24 = d.getHours();
  return { hour: h24 % 12 === 0 ? 12 : h24 % 12, minute: d.getMinutes(), am: h24 < 12 };
}

/** `9:40 PM`; 00:05 is `12:05 AM`, 12:00 is `12:00 PM`, 13:30 is `1:30 PM`. */
export function hm(seconds) {
  const p = parts(seconds);
  return `${p.hour}:${two(p.minute)} ${p.am ? 'AM' : 'PM'}`;
}

/** `9:40-10:41 PM`, and `11:40 AM-12:41 PM` when the ends sit either side of noon or midnight. */
export function range(start, end) {
  const a = parts(start);
  const b = parts(end);
  const text = (p) => `${p.hour}:${two(p.minute)}`;
  return a.am === b.am ? `${text(a)}-${text(b)} ${b.am ? 'AM' : 'PM'}` : `${text(a)} ${a.am ? 'AM' : 'PM'}-${text(b)} ${b.am ? 'AM' : 'PM'}`;
}
