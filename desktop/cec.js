// The television's own remote, read from HDMI-CEC and turned into key presses. This file requires no
// `electron`, so test/ reads every line of the mapping with no Pi, no bus and no remote - the seam
// desktop/session.js and desktop/window.js offer.
//
// Why here at all: a Raspberry Pi's HDMI port carries CEC (the VideoCore does it, under the KMS driver it
// is `/dev/cec0`), `cec-client` from Debian's `cec-utils` decodes the bus, and the line it prints for a
// button is what this reads. Chromium has no CEC of its own and needs none: the press becomes a real key
// event on the window, so the key map the page already answers (`public/keymap.js`) answers a couch too,
// and the remote needs no UI, no route and no second set of controls.
//
// `cec-client -t p` is what makes this a remote control rather than a party line: it claims a playback
// device's logical address, so the television sends its `user control` presses to us while we are the
// input on screen, and to whatever else is playing when we are not.

/**
 * The button name out of one `cec-client` line, or `''` for a line that is not a button press.
 *
 * The format is `DEBUG: [ 82270] key pressed: up (1) current(ff) duration(0)`, and a coloured key carries
 * its own parentheses - `key pressed: F1 (blue) (71)` - so the name runs to the last ` (number)`, not the
 * first bracket. `key released` is deliberately not a press: several televisions send both for one press,
 * and the page would act on it twice.
 *
 * @param {string} line one line of `cec-client` output
 * @returns {string} the button name, lowercased and trimmed, or `''`
 */
function parseCecLine(line) {
  const m = /key pressed:\s*(.*?)\s*\(\d+\)/.exec(String(line || ''));
  return m ? m[1].trim().toLowerCase() : '';
}

/**
 * What each button means, in the accelerator names `webContents.sendInputEvent` takes - which are the keys
 * `public/keymap.js` resolves, so nothing here knows what a channel or a seek is.
 */
const KEYS = Object.freeze({
  up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  select: 'Return', // OK: tune the row, or open what it stands for
  exit: 'Escape', // out of the card, then out of TV mode
  play: 'Space', pause: 'Space', 'play function': 'Space', 'pause function': 'Space',
  stop: 's', 'stop function': 's',
  forward: '.', 'fast forward': '.', backward: ',', rewind: ',',
  'channel up': 'PageUp', 'channel down': 'PageDown',
  info: 'i', 'display information': 'i',
  'root menu': 'g', menu: 'g', home: 'g', // the guide is this app's home screen
  'subtitle': 'c', 'closed caption': 'c',
});

/**
 * What a button does, or `null` for one the page has no use for.
 *
 * `{ key }` is one press to inject. `{ action: 'quit' }` is the television's power button, which runs the
 * same two-press exit the on-screen control does (`desktop/window.js`, `exitPress`) rather than a stop of
 * its own - a remote and a click must not be able to disagree about what leaving means.
 *
 * @param {string} name a button name from `parseCecLine`
 * @returns {{key: string, action?: undefined}|{action: 'quit', key?: undefined}|null}
 */
function cecPress(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  if (n === 'standby' || n === 'power' || n === 'power toggle function') return { action: 'quit' };
  return KEYS[n] ? { key: KEYS[n] } : null;
}

/** The exact command line, so the shell and the test cannot drift about which device is claimed. */
const CEC_ARGS = Object.freeze(['-t', 'p', '-d', '1']);

module.exports = { CEC_ARGS, parseCecLine, cecPress, KEYS };
