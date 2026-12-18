import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

// The defaults a bare `node src/server.js` gets used to be the container's
// (`/config`, `/tmp/videodyne`, `/mnt,/media`), so a Windows checkout tried to create `C:\config` and
// lost every ident for want of a font it never had. `platformDefaults` is a function so both halves
// are checked from either OS - a workstation is Windows and the image the Linux half must match, and
// CI runs this file on Linux, so no assertion here may depend on the runner's own platform.
const { platformDefaults, isNetworkPath, binFound, readConfig } = await import('../src/config.js');

const existsIn = (...paths) => Object.assign((p) => paths.includes(p), { paths });

test('Windows keeps its profile, its tmp folder and its own font, never the container paths', () => {
  const d = platformDefaults('win32', {
    home: 'C:\\Users\\me',
    env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', WINDIR: 'C:\\Windows' },
    exists: existsIn('C:\\Users\\me\\AppData\\Roaming\\Videodyne', 'C:\\Windows\\Fonts\\arialbd.ttf'),
  });
  assert.equal(d.configDir, 'C:\\Users\\me\\AppData\\Roaming\\Videodyne');
  assert.equal(d.tmpDir, 'C:\\Users\\me\\AppData\\Local\\Videodyne\\tmp');
  assert.equal(d.fontFile, 'C:\\Windows\\Fonts\\arialbd.ttf', 'arialbd ships with Windows');
  assert.equal(d.configDir.startsWith('/'), false, 'no container path leaks onto Windows');
});

test('the Windows browse roots are Videos plus the drives that exist', () => {
  const exists = existsIn('D:\\', 'E:\\');
  const d = platformDefaults('win32', { home: 'C:\\Users\\me', env: {}, exists });
  assert.deepEqual(d.browseRoots, ['C:\\Users\\me\\Videos', 'D:\\', 'E:\\']);
});

test('Linux keeps exactly the paths the image and the compose file already name', () => {
  const d = platformDefaults('linux', { home: '/home/me', env: {}, exists: () => false });
  assert.equal(d.configDir, '/config');
  assert.equal(d.tmpDir, '/tmp/videodyne');
  assert.deepEqual(d.browseRoots, ['/mnt', '/media', '/home/me/Videos']);
  assert.equal(d.fontFile, '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'fonts-dejavu-core, which the image installs');
});

test('the server listens on loopback unless a host is asked for', () => {
  // Read from an empty environment rather than the imported `cfg`: that object is this process's own, so
  // a developer with VIDEODYNE_HOST exported used to be the one deciding whether this passed (#196).
  assert.equal(readConfig({}).host, '127.0.0.1', 'a desktop app must not be reachable from the LAN by default');
  assert.equal(readConfig({ VIDEODYNE_HOST: '0.0.0.0' }).host, '0.0.0.0', 'and the container override is the same read');
  assert.equal(readConfig({ WBTV_CONFIG: 'D:\\profile' }).configDir, 'D:\\profile', 'the pre-rename name is still read behind the new one');
});

// #292: the comma list is trimmed before it is resolved, because `path.resolve('')` is the process's own
// working directory - so a trailing comma used to offer the folder the server was started from as a root
// nobody named, and `filter(Boolean)` could not drop it after the fact.
test('an empty entry in the browse roots is dropped, never turned into the working directory', () => {
  const roots = readConfig({ VIDEODYNE_BROWSE_ROOTS: '/mnt, /media ,' }).browseRoots;
  assert.deepEqual(roots, [path.resolve('/mnt'), path.resolve('/media')], 'both named roots, trimmed and resolved');
  assert.equal(roots.includes(path.resolve(process.cwd())), false, 'the cwd was never named, so it is not a root');
  assert.deepEqual(readConfig({ VIDEODYNE_BROWSE_ROOTS: ' , ' }).browseRoots, [], 'commas alone name nothing at all');
});

test('a UNC share is refused for the database, a drive letter is not', () => {
  assert.equal(isNetworkPath('\\\\NAS\\media', 'win32'), true);
  assert.equal(isNetworkPath('//NAS/media', 'win32'), true, 'the forward-slash spelling Windows also accepts');
  assert.equal(isNetworkPath('Z:\\media', 'win32'), false, 'a mapped drive is indistinguishable from local disk');
  assert.equal(isNetworkPath('C:\\Users\\me\\Videodyne', 'win32'), false);
  assert.equal(isNetworkPath('//nas/media', 'linux'), false, 'POSIX has no share shape to refuse');
  // the half CI proves: called without a platform the guard answers for the OS the server runs on, so
  // the share shape is refused on a Windows host and left alone on Linux, whichever host runs the test
  assert.equal(isNetworkPath('\\\\NAS\\media'), process.platform === 'win32', 'the gate follows the host, not the test');
});

test('an absolute binary is found where it is, a bare one on PATH', () => {
  assert.equal(binFound('C:\\bin\\ffmpeg.exe', { exists: existsIn('C:\\bin\\ffmpeg.exe') }), true);
  assert.equal(binFound('C:\\bin\\ffmpeg.exe', { exists: () => false }), false);
  assert.equal(
    binFound('ffmpeg', { platform: 'win32', pathEnv: 'C:\\Windows;C:\\bin', exists: existsIn('C:\\bin\\ffmpeg.exe') }),
    true,
    'the .exe Windows hides is tried',
  );
  assert.equal(binFound('ffmpeg', { platform: 'win32', pathEnv: 'C:\\bin', exists: () => false }), false);
  assert.equal(binFound('ffmpeg', { platform: 'linux', pathEnv: '/usr/bin:/usr/local/bin', exists: existsIn('/usr/local/bin/ffmpeg') }), true);
  assert.equal(binFound('', { pathEnv: '/usr/bin', exists: () => true }), false, 'an unset knob is not a found binary');
});
