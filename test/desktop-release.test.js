import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `.github/workflows/desktop.yml` is the only thing that ever produces an installer a user downloads, and
// every way it breaks is silent: a tag that matches nothing attaches nothing, a renamed artefact leaves the
// release glob matching nothing, and a build machine with no root install dies inside the payload hook after
// electron-builder has already begun. Two files have to agree for one release, so both are read here as text
// - a YAML parse would mean a dependency, which the four-dependency contract does not allow, and the lines
// pinned below are the ones a rename or a trigger edit actually moves (DESK/R3).
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('a release tag runs the packaging workflow, and only the desktop tag family does', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /push:\n\s+tags:\n\s+- 'desktop-v\*'/, 'desktop-v* is the family a release tag comes from');
  // `v*` is upstream's server tag: docker.yml:6-8 fires its buildx image job on it (R5 keeps that file
  // byte-identical to Baseline), and the fork remote already carries v0.8.0..v0.9.3. Matching it here would
  // turn every one of those into a desktop build, so the narrow filter is what makes "no Docker job" true.
  assert.doesNotMatch(wf, /^\s*- 'v\*'$/m, 'a bare v* tag would also start a Docker image job');
  assert.match(wf, /workflow_dispatch:/, 'and a human can build one without tagging');
});

test('the build installs the server tree from the repository root before it packs', () => {
  const wf = read('.github/workflows/desktop.yml');
  // packaging/prepare.cjs:50-54 refuses to stage a payload without `<root>/node_modules`, and the job's
  // `defaults.run.working-directory` is `desktop` (:24-26), so a root install has to say so explicitly.
  assert.match(wf, /working-directory: \.\n\s+run: npm ci/, 'the root install, not one inside desktop/');
  const ci = wf.indexOf('run: npm ci');
  const pack = wf.indexOf('run: npm run ${{ matrix.script }}');
  assert.ok(ci > 0 && pack > 0, 'both steps are named');
  assert.ok(ci < pack, 'the root install runs before electron-builder asks the hook to stage the payload');
  // The runner's own node becomes `payload/bin/node` (prepare.cjs:37) and ships to the user, so it is the
  // version the suite is measured on - the same one docker.yml:17 runs - not whatever a stale pin says.
  assert.match(wf, /node-version: 24/, 'the runtime inside the installer is the one npm test runs on');
});

test('the release is created on a tag, by a job allowed to write it', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /permissions:\n\s+contents: write/, 'attaching assets needs a writable token');
  assert.match(wf, /startsWith\(github\.ref, 'refs\/tags\/'\)/, 'the release step is skipped on a manual run');
  // the update metadata rides beside the artefacts: an installed copy reads latest.yml to find them, so a
  // release without it is a release the app cannot see. The list is the matrix row's (`matrix.files`)
  // because the Raspberry Pi leg carries its deb and no metadata: a deb has nothing to update itself from.
  assert.match(wf, /files: \$\{\{ matrix\.files \}\}/, 'the release takes the artefacts plus the metadata');
  assert.match(wf, /script: dist:linux\n\s+files: \|\n\s+desktop\/dist\/Videodyne-Desktop-\*\n\s+desktop\/dist\/latest\*\.yml/,
    'the x64 Linux leg takes both the artefacts and the metadata that points at them');
});

test('a tag attaches eight names: two Windows, three Linux, the Pi deb, and the two headless server debs', () => {
  const wf = read('.github/workflows/desktop.yml');
  const yml = read('packaging/electron-builder.yml');
  const glob = /files: \|\n\s+desktop\/dist\/(Videodyne-Desktop-\*)/.exec(wf);
  assert.ok(glob, 'the release glob is where the names come from');
  // One artifactName per target group (#53 gave the two Windows targets one each), and the three legs upload
  // into one release: two Windows names plus three Linux ones is the "five artifacts" DESK/H1 asks for, and
  // the Raspberry Pi's arm64 deb is the sixth file - it rides the same single `linux` name, which carries
  // `${arch}` so the two Linux legs cannot write one basename. The rpm rides that group too. The Store
  // package (SIGN/S2) is a fourth name and a second channel - built by hand and never attached to a release,
  // which is why the sums job still hashes what the tag run carried, and nothing else.
  const names = [...yml.matchAll(/artifactName: (\S+)/g)].map((m) => m[1]);
  assert.equal(names.length, 4, 'one name per group: portable, nsis, appx, linux');
  const prefix = glob[1].replace('*', '');
  const outside = names.filter((n) => !n.startsWith(prefix));
  assert.deepEqual(outside, [], 'a name outside the glob is an artefact the release page never shows');
  const targets = (block) => (new RegExp(`${block}:\\n\\s+target:\\n((?:\\s+- \\w+\\n)+)`).exec(yml) || [, ''])[1]
    .split('\n').filter((l) => /- \w+/.test(l)).length;
  const five = targets('win') + targets('linux');
  assert.equal(five, 5, 'portable + nsis + AppImage + deb + rpm');
});

test('the setup asks for the optional binaries on the standard components page, between the location and the install', () => {
  const nsh = read('packaging/installer.nsh');
  const yml = read('packaging/electron-builder.yml');
  // electron-builder renders this hook exactly there (templates/nsis/assistedInstaller.nsh:26-46), which
  // is the screen the owner asked for: pick a folder, then pick what to install.
  assert.match(yml, /include: \.\.\/packaging\/installer\.nsh/, 'the yml names the script');
  // MUI2's own components page draws the list, description box, header and dialog units, so it matches
  // the wizard's other pages instead of a hand-built checkbox flow.
  assert.match(nsh, /!macro customPageAfterChangeDir[\s\S]*?!insertmacro MUI_PAGE_COMPONENTS/,
    'the standard components page is the hook that lands after "Choose Install Location"');
  assert.match(nsh, /InstType "Full"[\s\S]*?InstType "Lite"[\s\S]*?InstType \/COMPONENTSONLYONCUSTOM/,
    'Full and Lite are presets, and Custom opens the component list');
  assert.match(nsh, /Section "[^"]+" SEC_FFMPEG[\s\S]*?SectionIn 1[\s\S]*?SectionEnd/,
    'Full ticks every module (install type 1), Lite ticks none');
  assert.match(nsh, /MUI_FUNCTION_DESCRIPTION_BEGIN[\s\S]*?MUI_DESCRIPTION_TEXT \$\{SEC_FFMPEG\}[\s\S]*?MUI_FUNCTION_DESCRIPTION_END/,
    'each row carries a description in the wizard description box');
  assert.doesNotMatch(nsh, /NSD_Create(CheckBox|RadioButton)/, 'no hand-rolled checkbox page');
  assert.match(nsh, /!macro customInstall[\s\S]{0,160}Call DepInstallPicks/,
    'and the install section is what performs it');
  assert.match(nsh, /!macro customInstall[\s\S]{0,120}\$\{IfNot\} \$\{Silent\}/,
    'a silent install fetches nothing');
  // the digests come from desktop/deps.js through packaging/prepare.cjs: a hand-typed copy would drift the
  // first time either side was re-pinned, and the installer would then refuse every download
  assert.match(nsh, /!include "dep-pins\.nsh"/, 'never a second table');
  assert.match(nsh, /SectionGetFlags \$\{SEC_FFMPEG\}/, 'the ticked sections are what choose the files');
  assert.match(nsh, /inetc::get/, 'the download the toolchain already ships');
  assert.match(nsh, /StdUtils\.HashFile\} \$R5 "SHA2-256"/, 'and the digest, checked before anything is copied');
  // A download has to end in a reason a person can read: real timeouts so a stalled connection fails
  // instead of hanging, an automatic retry before the prompt, every failure kept for the summary, and
  // a Cancel that skips the piece and points at the Diagnostics tab it can be finished from.
  assert.match(nsh, /!define DEP_CONNECT_TIMEOUT \d+/, 'a real connect timeout, never the IE default');
  assert.match(nsh, /!define DEP_RECEIVE_TIMEOUT \d+/, 'and a real receive timeout for a large archive');
  assert.match(nsh, /\/CONNECTTIMEOUT \$\{DEP_CONNECT_TIMEOUT\} \/RECEIVETIMEOUT \$\{DEP_RECEIVE_TIMEOUT\}/,
    'both are passed to every inetc::get');
  assert.match(nsh, /\$R7 < \$\{DEP_FETCH_TRIES\}[\s\S]{0,80}Goto depFetchRetry/, 'a transient failure retries automatically');
  assert.match(nsh, /Call DepFail/, 'each failed piece appends its reason to the one visible summary');
  assert.match(nsh, /Cancel to skip it for now and install it later from Setup > Diagnostics/,
    'the skip path is named in the prompt, not a silent failure');
  // InstType puts every section without SectionIn out of all install types, and electron-builder's own
  // `Section "install"` has none: customInit keeps it selected, and the page's leave hook sets it
  // selected again after the install-type combo is touched (#386).
  assert.match(nsh, /SectionGetText \$0 \$1[\s\S]{0,400}StrCpy \$DepInstallSection \$0[\s\S]{0,200}SectionSetFlags \$0 \$1[\s\S]{0,60}SectionSetText \$0 ""/,
    'customInit marks the built-in install section selected and remembers its index');
  assert.match(nsh, /!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DepKeepInstallSection\s+!insertmacro MUI_PAGE_COMPONENTS/,
    'the components page leaves through the hook that re-sets the install section');
  assert.match(nsh, /Function DepKeepInstallSection[\s\S]{0,160}SectionSetFlags \$DepInstallSection \$0/,
    'and that hook sets SF_SELECTED on the recorded install section');
});

test('every line the setup draws names the product with one capital V', () => {
  const nsh = read('packaging/installer.nsh');
  const yml = read('packaging/electron-builder.yml');
  // The welcome, finish, branding and uninstall lines all interpolate ${PRODUCT_NAME}
  // (templates/nsis/common.nsh:4,14), so the spelling is pinned where it is read rather than left to
  // whatever the build was handed - `brand/brand.json:2` spells it with one capital V.
  assert.match(nsh, /!undef PRODUCT_NAME\n!define PRODUCT_NAME "Videodyne"/);
  assert.match(nsh, /!define MUI_FINISHPAGE_RUN_TEXT "Run Videodyne"/);
  assert.match(yml, /^productName: Videodyne$/m);
  assert.doesNotMatch(nsh, /"videodyne|'videodyne|Videodyne-Desktop-client/, 'no lower-case label in the setup');
});

test('a tag also publishes SHA-256 sums, computed from the released bytes after every leg', () => {
  const wf = read('.github/workflows/desktop.yml');
  const at = wf.indexOf('\n  sums:');
  assert.ok(at > 0, 'the sums job exists beside `build`');
  const job = wf.slice(at);
  // A sums step inside either matrix leg would only see that leg's own two or three files, and the Windows
  // leg finishes whenever it finishes; `needs: [build, server]` waits for every leg, so every name is on the
  // release before anything is hashed.
  assert.match(job, /needs: \[build, server\]/, 'it runs after every leg, not before');
  assert.match(job, /startsWith\(github\.ref, 'refs\/tags\/'\)/, 'a manual run attaches no sums either');
  assert.match(job, /gh release download "\$GITHUB_REF_NAME" --pattern 'Videodyne-Desktop-\*' --pattern 'videodyne-server_\*' --pattern 'latest\*\.yml'/,
    'the hashes cover the uploaded artefacts and the metadata an installed copy reads, not whatever is left in desktop/dist');
  assert.match(job, /sha256sum Videodyne-Desktop-\* videodyne-server_\* latest\*\.yml > SHA256SUMS\.txt/,
    'one line per artefact - the app, the headless debs - and one for latest.yml / latest-linux.yml');
  assert.match(job, /gh release upload "\$GITHUB_REF_NAME" out\/SHA256SUMS\.txt --clobber/,
    'a re-run replaces the sums instead of dying on a file that is already there');
});

test('a tag also attests the bytes it publishes, from a job allowed to sign', () => {
  const wf = read('.github/workflows/desktop.yml');
  const job = wf.slice(wf.indexOf('\n  sums:'));
  assert.ok(job.length > 0, 'the sums job is where the released bytes are last seen');
  // A job-level `permissions:` replaces the workflow-level one rather than adding to it, so the uploads
  // `gh release` makes would lose `contents: write` the moment this block is written without it, and an
  // attestation without an OIDC token fails after both legs have already built and uploaded.
  assert.match(job, /permissions:\n\s+contents: write\n\s+id-token: write\n\s+attestations: write/,
    'the job may upload, may vouch for what it uploaded, and has the token to do it with');
  const sums = job.indexOf('sha256sum Videodyne-Desktop-* latest*.yml');
  const attest = job.indexOf('uses: actions/attest-build-provenance@');
  const upload = job.indexOf('gh release upload');
  assert.ok(attest > 0, 'the release carries an attestation for what a user downloads');
  assert.ok(attest > sums, 'taken after the sums are written, so SHA256SUMS.txt is covered too');
  assert.ok(attest < upload, 'and before the upload: the subjects are the files that reach the release page');
  assert.match(job, /subject-path: out\/\*/, 'every file in the release, not whatever desktop/dist still holds');
});

test('the packaging workflow carries no Docker job, so a tag publishes no image', () => {
  const wf = read('.github/workflows/desktop.yml');
  const actions = [...wf.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(actions.filter((a) => /docker/i.test(a)), [], 'the image is upstream docker.yml, never this file');
  assert.doesNotMatch(wf, /docker\.yml/, 'and it does not reach into that workflow either');
});

// PI/P2: the headless package is the one deb this tree assembles, and the leg that builds it is where the
// dry run stops being the only proof. Nothing here builds it - the run does - so what is pinned is the
// shape a reader cannot check by eye: one x64 runner for both architectures, the runtimes the matrix
// names, the maintainer a control file demands, and a tag that attaches the deb rather than a manual run
// that keeps it as an artifact.
test('a tag also attaches the headless server debs, built for both architectures on one runner', () => {
  const wf = read('.github/workflows/desktop.yml');
  const at = wf.indexOf('\n  server:');
  assert.ok(at > 0, 'the server job exists beside `build`');
  const job = wf.slice(at, wf.indexOf('\n  sums:'));
  assert.match(job, /runs-on: ubuntu-latest/,
    'no arm64 host: this deb bundles a downloaded tarball, never process.execPath, so one runner assembles both');
  assert.match(job, /for arch in arm64 amd64; do/, 'both architectures `packaging/matrix.json` names');
  assert.match(job, /node packaging\/build-server\.mjs --arch "\$arch"/, 'through the script that owns the layout');
  assert.match(job, /VIDEODYNE_MAINTAINER:/,
    'the control file needs a Maintainer, and a real build refuses to run without one');
  assert.match(job, /path: packaging\/out\/\*\.deb/, 'the artifact is the deb itself, not the tree it was made from');
  assert.match(job, /startsWith\(github\.ref, 'refs\/tags\/'\)[\s\S]{0,240}files: packaging\/out\/\*\.deb/,
    'a tag attaches it; a manual run keeps it as an artifact and touches no release');
});


// The job-wide `USE_SYSTEM_FPM` is what makes a PATH fpm mandatory on every leg, and the arm64 runner was
// the one with none: `dist:pi` failed on `exec: "fpm": executable file not found in $PATH` the first time
// the Pi leg ran (run 47615164712), seconds after electron-builder started. The step that installs it is
// therefore conditioned on the platform rather than on the one leg that also builds an rpm.
test('every leg the job-wide system-fpm switch reaches installs fpm first', () => {
  const wf = read('.github/workflows/desktop.yml');
  assert.match(wf, /env:\n\s+USE_SYSTEM_FPM: 'true'/, 'the switch is on the job, so it reaches every matrix leg');
  assert.match(wf, /if: matrix\.script != 'dist:win'\n\s+run: \|\n\s+sudo gem install fpm --no-document -v '1\.18\.0'/,
    'both Linux legs install it: the rpm one for fpm#2076, and the deb-only Pi leg because the switch is job-wide');
  assert.match(wf, /fpm --version/, 'and the step proves the binary it installed is the one on PATH');
});

