/**
 * The priority an encoder runs at, and the one the server runs at.
 *
 * A live encoder reads its input at real time (`-readrate 1`): when the machine is busy it does not fall
 * behind for a moment, it falls behind for good, because the input clock keeps running while the child
 * waits for a core. The edge of the playlist then stands still - measured on the owner's server at 17.3 s
 * against a 4 s target with other work saturating the CPU - and a player drains its buffer and resyncs.
 * Real-time work is exactly what a scheduler's above-normal class is for, so every encoder child takes it,
 * and the server that spawns them takes it once at start.
 *
 * Windows (and macOS, which answers the same call over ps): `os.setPriority` raises the child after spawn.
 * POSIX: `os.setPriority` is `nice`, which is capped by a non-zero `RLIMIT_NICE` and needs privilege on
 * Linux; a refusal is one logged line and the run carries on at the priority it inherited.
 *
 * Nothing here ever throws to its caller: a priority the OS will not grant costs this feature, never a
 * channel. `note` is called once with the sentence that says so.
 */
import os from 'node:os';

/** The priority every encoder child is given: above normal, the class real-time work belongs in. */
export function encoderPriority() { return os.constants.priority.PRIORITY_ABOVE_NORMAL; }

/**
 * Raise `pid` to `priority` (above normal by default). Answers `true` when the OS took it, `false` when it
 * refused - and then `note` has the one line to log. Never throws.
 */
export function liftPriority(pid, { priority = encoderPriority(), note = null, set = null } = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) { note?.('no child pid to raise'); return false; }
  const put = set || os.setPriority;
  try {
    put(n, priority);
    return true;
  } catch (e) {
    note?.(`could not raise ${n} to above normal (${e.code || e.message}); it runs at the priority it inherited`);
    return false;
  }
}

/** The server's own priority, set once at start. `--below` is the polite mode: real-time work still wins. */
export function liftServer({ note = null, priority = encoderPriority(), set = null } = {}) {
  return liftPriority(process.pid, { priority, note, set });
}
