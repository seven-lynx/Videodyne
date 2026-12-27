// The first run's answers, as rules: what the wizard asks, when a profile is finished, and which
// environment the child server gets from it. This file requires no `electron`, so test/ drives every rule
// here without a window - the same seam desktop/embedded.js offers (its header says why).
const path = require('node:path');

const MODES = ['embedded', 'remote'];

/** Has this profile been through the wizard? One written before it existed has no `setup` at all. */
const needsWizard = (st) => !st || st.setup !== true;

/**
 * What one start does about the server: the wizard on a first run, the remembered address when there is
 * one, the connect screen the first time a finished profile has no address, and this machine's own server
 * after that. The address is therefore asked once; a viewer who skips it gets the included channels the
 * app carries (the embedded server) and opens Change server from the menu when they want another.
 */
const startPlan = (st, hasServer) => {
  if (needsWizard(st)) return 'wizard';
  if (hasServer) return 'server';
  return st.askedServer === true ? 'local' : 'ask';
};

/**
 * The folders a scan can use: trimmed, absolute, no repeats. A relative path would be resolved against
 * whatever directory the server happened to start in, so it is refused and named rather than guessed at.
 */
function cleanRoots(list, o = {}) {
  const isAbsolute = o.isAbsolute || path.isAbsolute;
  const roots = [];
  const refused = [];
  for (const raw of [].concat(list || [])) {
    const p = String(raw ?? '').trim();
    if (!p) continue;
    if (!isAbsolute(p)) { refused.push(p); continue; }
    if (!roots.includes(p)) roots.push(p);
  }
  return { roots, refused };
}

/**
 * The wizard's answers folded onto what is already saved. Returns `{profile}` or `{error}`, so a rejected
 * answer never half-saves: the caller writes the file, and only on the first of those.
 */
function applyAnswers(answers = {}, prev = {}) {
  if (!MODES.includes(answers.mode)) return { error: 'Choose whether this app should run the server.' };
  const profile = { ...prev, setup: true, embedded: answers.mode === 'embedded' };
  // a window pointed at another machine keeps the roots it was given, in case it is pointed back
  if (answers.mode === 'remote') return { profile };
  const { roots, refused } = cleanRoots(answers.browseRoots);
  if (refused.length) return { error: `Not a full path: ${refused[0]}. Use something like D:\\Movies.` };
  if (!roots.length) return { error: 'Add at least one folder of videos.' };
  return { profile: { ...profile, browseRoots: roots, lan: answers.lan === true } };
}

/**
 * The one place the LAN is opened. `0.0.0.0` is what makes the Windows firewall prompt appear and what
 * every TV on the network then reaches; loopback is spelled out rather than left unset, because the
 * wizard's answer is the authority for a server this app started (README: it wins over VIDEODYNE_HOST).
 */
const wizardEnv = (st = {}) => ({ host: st.lan === true ? '0.0.0.0' : '127.0.0.1' });

/** D2's gap 6: that prompt only exists once the socket is more than this machine. */
const firewallNote = (lan) => (lan
  ? 'Windows asks once whether to let Videodyne through the firewall: allow it on private networks, or the TVs cannot reach it.'
  : null);

module.exports = { MODES, needsWizard, startPlan, cleanRoots, applyAnswers, wizardEnv, firewallNote };
