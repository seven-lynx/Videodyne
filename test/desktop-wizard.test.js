import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import rules from '../desktop/wizard/rules.js';

// The wizard's window needs Electron, which this suite does not launch, so the answers it can accept -
// and the environment they turn into - are proved here through desktop/wizard/rules.js, which requires
// no `electron` for exactly that reason (the seam desktop/embedded.js established). No window, no spawn.
const { needsWizard, startPlan, cleanRoots, applyAnswers, wizardEnv, firewallNote, MODES } = rules;

// An absolute path on whatever this suite runs on, so the cases read the same on Windows and CI's Linux.
const abs = (name) => path.join(path.parse(process.cwd()).root, name);

test('a profile written before the wizard existed still needs it', () => {
  assert.equal(needsWizard({}), true, 'a settings.json that only remembers an address has no answer');
  assert.equal(needsWizard({ server: '192.168.1.110:8420', w: 1280 }), true);
  assert.equal(needsWizard(undefined), true, 'a missing file is a first run, not a crash');
  assert.equal(needsWizard({ setup: true }), false);
});

test('the address is asked once, and a later start runs the included server instead of the box', () => {
  // The owner's rule: one prompt on the very first start, never again. A finished profile with no address
  // is asked once (connect.html marks `askedServer`); after that the embedded copy - the included
  // channels - is what starts, and Change server in the menu is the deliberate way back.
  assert.equal(startPlan({}, false), 'wizard', 'a profile with no answers still opens the wizard');
  assert.equal(startPlan({ setup: true }, false), 'ask', 'a finished profile with no address was never asked');
  assert.equal(startPlan({ setup: true, askedServer: true }, false), 'local',
    'a profile asked once still shows the connect box on the next start');
  assert.equal(startPlan({ setup: true, askedServer: true }, true), 'server',
    'a remembered address is not opened');
  assert.equal(startPlan({ setup: true }, true), 'server', 'an address saved before the wizard is still used');
});

test('the folders a scan is given are trimmed, unique and in the order they were chosen', () => {
  const { roots, refused } = cleanRoots([`  ${abs('movies')}  `, abs('movies'), abs('shows'), '', null, '  ']);
  assert.deepEqual(roots, [abs('movies'), abs('shows')], 'the same folder twice is one root');
  assert.deepEqual(refused, [], 'blank lines are not a mistake to report');
});

test('a relative folder is refused and named rather than resolved against wherever the server started', () => {
  const isAbsolute = (p) => p.startsWith(path.sep) || /^[A-Za-z]:[\\/]/.test(p); // portable stand-in for path.isAbsolute
  const { roots, refused } = cleanRoots(['Movies', abs('shows')], { isAbsolute });
  assert.deepEqual(refused, ['Movies']);
  assert.deepEqual(roots, [abs('shows')], 'one bad entry does not take the good ones with it');
});

test('an embedded answer must name at least one folder, and a relative one is refused with the path in the message', () => {
  assert.match(applyAnswers({ mode: 'embedded', browseRoots: [] }).error, /at least one folder/);
  assert.match(applyAnswers({ mode: 'embedded', browseRoots: [abs('a')] }).profile.browseRoots[0], /a$/);
  assert.match(applyAnswers({ mode: 'embedded', browseRoots: ['Movies'] }).error, /Not a full path: Movies/);
});

test('no answer at all is asked for again instead of guessed at', () => {
  assert.match(applyAnswers({}).error, /Choose whether this app should run the server/);
  assert.match(applyAnswers({ mode: 'maybe' }).error, /Choose whether/);
  assert.deepEqual(MODES, ['embedded', 'remote']);
});

test('the saved profile keeps what the shell already remembered, and only flips what was answered', () => {
  const embedded = applyAnswers({ mode: 'embedded', browseRoots: [abs('movies')], lan: true },
    { server: '192.168.1.110:8420', w: 1600, h: 900 });
  assert.deepEqual(embedded.profile, {
    server: '192.168.1.110:8420', w: 1600, h: 900,
    setup: true, embedded: true, browseRoots: [abs('movies')], lan: true,
  }, 'one more start is not a first run, and the window bounds survive it');

  const remote = applyAnswers({ mode: 'remote', browseRoots: ['ignored'] }, { browseRoots: [abs('shows')] });
  assert.equal(remote.profile.embedded, false);
  assert.deepEqual(remote.profile.browseRoots, [abs('shows')],
    'a window pointed at another machine keeps the folders in case it is pointed back');
  assert.equal('lan' in remote.profile, false, 'nothing here binds a socket');
});

test('the LAN answer is the only thing that binds more than loopback, and it says so out loud', () => {
  assert.equal(wizardEnv({ lan: true }).host, '0.0.0.0');
  assert.equal(wizardEnv({ lan: false }).host, '127.0.0.1', 'loopback is spelled out, not left to config.js');
  assert.equal(wizardEnv().host, '127.0.0.1');
  assert.match(firewallNote(true), /firewall/, 'D2 gap 6: the prompt is explained where it appears');
  assert.match(firewallNote(true), /private networks/, 'and says which answer keeps the TVs working');
  assert.equal(firewallNote(false), null, 'a loopback server never sees the prompt, so it is not mentioned');
});
