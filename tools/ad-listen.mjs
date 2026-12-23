#!/usr/bin/env node
// `ad-listen` stages the owner's listen for Setup > Diagnostics in one command: a disposable
// config, a quiet programme and a loud spot generated with ffmpeg, one channel whose blocks air
// the spot every 27 seconds for two hours, and a local server on http://127.0.0.1:8399.
//
// The owner does the listening: play the Listen fixture channel, open Setup > Diagnostics while
// the spot is on, press Quieter and hear the next spot 3 dB lower, press Remove from the pool
// and hear the spot gone. The screening record is GET /api/ad-actions.
//
// `--self-test` stages the same fixture without binding a port and asserts the seeded rows,
// the covering blocks and the spot file, then removes it; the suite can run that anywhere
// ffmpeg is on PATH.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings, openDb, setSettings, tx } from '../src/db.js';
import { getBlockAt } from '../src/scheduler.js';
import { AD_GAIN_STEP } from '../src/ads.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(os.tmpdir(), 'videodyne-ad-listen');

const PROGRAM_SECONDS = 15;
const SPOT_SECONDS = 12;
const CYCLE_SECONDS = PROGRAM_SECONDS + SPOT_SECONDS;
const SPAN_SECONDS = 2 * 60 * 60;
const LEAD_SECONDS = 10;
const CHANNEL_NAME = 'Listen fixture';
const SPOT_TITLE = 'Listen spot';
const SPOT_SOURCE = 'fixture://listen-spot';
const CHANNEL_ID = 1;

function ffmpegMake(ffmpeg, file, args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], { encoding: 'utf8' });
  if (r.error) throw new Error(`cannot run ffmpeg (${ffmpeg}): ${r.error.message}; set FFMPEG_PATH`);
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${path.basename(file)}: ${(r.stderr || '').trim().slice(-300) || `exit ${r.status}`}`);
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) throw new Error(`ffmpeg produced no usable ${path.basename(file)}`);
}

/**
 * Write the fixture: two media files and one SQLite database with a channel, an item, a ready
 * spot and blocks covering `span` seconds from `now`. Returns the paths and the cycle times so
 * the caller can print them and the self-test can read the same schedule.
 */
export function stage(dir = FIXTURE, { now = Math.floor(Date.now() / 1000), ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg', span = SPAN_SECONDS } = {}) {
  if (!fs.existsSync(path.dirname(dir))) fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const configDir = dir;
  const tmpDir = path.join(dir, 'tmp');
  const mediaDir = path.join(dir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });

  const program = path.join(mediaDir, 'programme.mp4');
  const spot = path.join(mediaDir, 'spot.mp4');
  ffmpegMake(ffmpeg, program, [
    '-f', 'lavfi', '-i', 'color=c=0x0a1030:s=640x360:r=15',
    '-f', 'lavfi', '-i', 'sine=frequency=200:sample_rate=48000,volume=0.08',
    '-t', String(PROGRAM_SECONDS), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
  ]);
  ffmpegMake(ffmpeg, spot, [
    '-f', 'lavfi', '-i', 'color=c=0xf0c020:s=640x360:r=15',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000,volume=0.6',
    '-t', String(SPOT_SECONDS), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
  ]);

  const start = now - 5;
  const firstAd = start + PROGRAM_SECONDS;
  const endAt = now + span;
  const db = openDb(configDir);
  try {
    db.exec(`
      INSERT INTO libraries(id, name, path, type, last_scan) VALUES (1, 'Listen fixture', '${mediaDir.replace(/'/g, "''")}', 'tv', ${now});
      INSERT INTO shows(id, library_id, path, title, year, studios, genres) VALUES (1, 1, '${path.join(mediaDir, 'listen-fixture').replace(/'/g, "''")}', 'Listen fixture', 2026, '[]', '[]');
      INSERT INTO items(id, library_id, show_id, kind, path, title, year, season, episode, aired, runtime, probed, studios, genres, actors)
        VALUES (1, 1, 1, 'episode', '${program.replace(/'/g, "''")}', 'Listen programme', 2026, 1, 1, '2026-01-01', ${PROGRAM_SECONDS}, 1, '[]', '[]', '[]');
      INSERT INTO channels(id, key, kind, auto_name, number, enabled, item_count, ads, popups)
        VALUES (1, 'listen-fixture', 'tv', '${CHANNEL_NAME}', 1, 1, 1, 1, 0);
      INSERT INTO channel_items(channel_id, item_id) VALUES (1, 1);
      INSERT INTO ads(id, title, source, file, duration, status, kind, gain)
        VALUES (1, '${SPOT_TITLE}', '${SPOT_SOURCE}', '${spot.replace(/'/g, "''")}', ${SPOT_SECONDS}, 'ready', 'all', 0);
    `);
    setSettings(db, {
      adsEnabled: true, promosEnabled: false, identsEnabled: false, fillGaps: false,
      autoDaypart: false, autoScan: false, scanOnStartup: false, signOffEnabled: false,
      eraAds: false, popupsEnabled: false,
    });
    // One-shot boot seeders and the number band stay quiet over a fixture that is already built.
    const marker = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const [k, v] of [['starter_seeded', '1'], ['music_seeded', '1'], ['numbers', 'bands2']]) marker.run(k, v);

    const insProg = db.prepare('INSERT INTO programmes(channel_id, item_id, start, end) VALUES (?, ?, ?, ?)');
    const insBlock = db.prepare('INSERT INTO blocks(channel_id, programme_id, kind, item_id, ad_id, in_point, start, end) VALUES (?, ?, ?, ?, ?, 0, ?, ?)');
    tx(db, () => {
      for (let t = start; t < endAt; t += CYCLE_SECONDS) {
        const progId = Number(insProg.run(1, 1, t, t + PROGRAM_SECONDS).lastInsertRowid);
        insBlock.run(1, progId, 'content', 1, null, t, t + PROGRAM_SECONDS);
        insBlock.run(1, null, 'ad', null, 1, t + PROGRAM_SECONDS, t + PROGRAM_SECONDS + SPOT_SECONDS);
      }
    });
  } finally {
    db.close();
  }
  return { dir, configDir, tmpDir, mediaDir, program, spot, dbFile: path.join(configDir, 'videodyne.db'), start, firstAd, cycle: CYCLE_SECONDS, span };
}

function verifyFixture(staged) {
  const db = openDb(staged.configDir);
  try {
    const ch = db.prepare('SELECT id, auto_name, item_count, ads FROM channels WHERE id=1').get();
    if (!ch || ch.auto_name !== CHANNEL_NAME || ch.item_count !== 1 || ch.ads !== 1) throw new Error('the fixture channel is missing or incomplete');
    const ad = db.prepare('SELECT id, title, file, duration, status, gain FROM ads WHERE id=1').get();
    if (!ad || ad.title !== SPOT_TITLE || ad.status !== 'ready' || ad.gain !== 0 || ad.duration !== SPOT_SECONDS) throw new Error('the fixture spot is missing or not ready');
    if (!fs.existsSync(ad.file)) throw new Error('the fixture spot file does not exist');
    const settings = getSettings(db);
    if (settings.adsEnabled !== true) throw new Error('adsEnabled did not stick');
    const blocks = db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE channel_id=1').get().n;
    const ads = db.prepare("SELECT COUNT(*) AS n FROM blocks WHERE channel_id=1 AND kind='ad'").get().n;
    if (blocks < 2 || ads < 1) throw new Error('the fixture blocks were not seeded');
    const onAd = getBlockAt(db, 1, staged.firstAd + 1);
    if (!onAd || onAd.kind !== 'ad' || onAd.ad_id !== 1 || onAd.ad_title !== SPOT_TITLE || onAd.file !== ad.file || onAd.ad_gain !== 0) throw new Error('the first ad block does not resolve to the spot');
    const onProgram = getBlockAt(db, 1, staged.firstAd + SPOT_SECONDS + 1);
    if (!onProgram || onProgram.kind !== 'content' || onProgram.file !== staged.program) throw new Error('the programme block after the first spot does not resolve');
    if (db.prepare('SELECT COUNT(*) AS n FROM ad_actions').get().n !== 0) throw new Error('the fixture starts with ad_actions rows');
    return { blocks, ads };
  } finally {
    db.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* not listening yet */ }
    await sleep(200);
  }
  throw new Error(`the fixture server did not answer ${url}`);
}

/**
 * Read the fixture the owner listened to and prove the record S5 asks for: `ad_actions` holds
 * exactly the two rows - the spot lowered from 0 dB to -3 dB and the spot removed - both naming
 * "Listen spot" on channel 1, and the spot is gone from the pool. No port and no ffmpeg: the
 * fixture DB is the record. Returns the note line and the facts it names.
 */
export function verifyListen(dir = FIXTURE) {
  const dbFile = path.join(dir, 'videodyne.db');
  if (!fs.existsSync(dbFile)) {
    throw new Error(`no listen fixture at ${dbFile}: run \`node tools/ad-listen.mjs\`, do the listen, then run --verify`);
  }
  const db = openDb(dir);
  try {
    const rows = db.prepare('SELECT action, ad_id, title, source, channel_id, detail FROM ad_actions ORDER BY id').all();
    if (rows.length !== 2) {
      throw new Error(`expected two ad_actions rows (quieter, removed), found ${rows.length}: do the listen first`);
    }
    const quieter = rows.find((r) => r.action === 'quieter');
    const removed = rows.find((r) => r.action === 'removed');
    if (!quieter || !removed) {
      throw new Error(`the two ad_actions rows must be quieter and removed, found ${rows.map((r) => r.action).join(', ')}`);
    }
    for (const [name, row] of [['quieter', quieter], ['removed', removed]]) {
      if (row.title !== SPOT_TITLE || row.source !== SPOT_SOURCE || String(row.channel_id) !== String(CHANNEL_ID)) {
        throw new Error(`the ${name} row does not name "${SPOT_TITLE}" (${SPOT_SOURCE}) on channel ${CHANNEL_ID}: ${JSON.stringify({ title: row.title, source: row.source, channel_id: row.channel_id })}`);
      }
    }
    const expectedDetail = `0 dB -> -${AD_GAIN_STEP} dB`;
    if (quieter.detail !== expectedDetail) {
      throw new Error(`the quieter row must move 0 dB -> -${AD_GAIN_STEP} dB, found ${quieter.detail ?? '(none)'}`);
    }
    const left = db.prepare('SELECT COUNT(*) AS n FROM ads WHERE id=1 OR title=?').get(SPOT_TITLE).n;
    if (left !== 0) {
      throw new Error(`the spot is still in the pool (${left} row(s) for "${SPOT_TITLE}")`);
    }
    const line = `listen verified: "${SPOT_TITLE}" quieter -${AD_GAIN_STEP} dB, removed, ${rows.length} ad_actions rows`;
    return { spot: SPOT_TITLE, gain: -AD_GAIN_STEP, rows: rows.length, line };
  } finally {
    db.close();
  }
}

function walkthrough(port, staged) {
  const base = `http://127.0.0.1:${port}`;
  const lines = [
    '',
    'Videodyne ad-listen fixture is running (disposable config: ' + staged.configDir + ')',
    '',
    '1. Open ' + base + ' and play the "' + CHANNEL_NAME + '" channel (channel 1).',
    '   It is a quiet 200 Hz tone for 15 s, then the "' + SPOT_TITLE + '" (loud 1000 Hz) for 12 s,',
    '   repeating every ' + staged.cycle + ' s for the next two hours.',
    '2. While the spot is on, open Setup > Diagnostics: the panel names "' + SPOT_TITLE + '" on "' + CHANNEL_NAME + '" at 0 dB.',
    '3. Press Quieter (-3 dB). Wait for the next spot (within ' + staged.cycle + ' s) and hear it 3 dB lower.',
    '4. On that next spot press Remove from the pool. The spot is deleted and the following breaks no longer play it.',
    '5. Read the screening record at ' + base + '/api/ad-actions (two rows: quieter -3 dB, removed).',
    '6. To prove the same record from a second terminal, run `node tools/ad-listen.mjs --verify`',
    '   (no port is bound and no ffmpeg runs: it reads this fixture\'s DB).',
    '',
    'Press Ctrl+C here to stop the fixture server.',
    '',
  ];
  console.log(lines.join('\n'));
}

async function main() {
  const argv = process.argv.slice(2);
  const selfTest = argv.includes('--self-test');
  const verify = argv.includes('--verify');
  const pi = argv.indexOf('--port');
  const port = pi >= 0 ? Number(argv[pi + 1]) : 8399;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('--port needs an integer between 1024 and 65535');

  if (verify) {
    console.log(verifyListen().line);
    return;
  }

  if (selfTest) {
    const staged = stage();
    try {
      const { blocks, ads } = verifyFixture(staged);
      console.log(`ad-listen self-test ok: channel 1 "${CHANNEL_NAME}", 1 ready spot, ${ads} ad block(s) of ${blocks}, spot file ${fs.statSync(staged.spot).size} bytes, first spot at +${staged.firstAd - Math.floor(Date.now() / 1000)} s`);
    } finally {
      fs.rmSync(staged.dir, { recursive: true, force: true });
    }
    return;
  }

  const staged = stage();
  const env = { ...process.env, PORT: String(port), VIDEODYNE_HOST: '127.0.0.1', VIDEODYNE_CONFIG: staged.configDir, VIDEODYNE_TMP: staged.tmpDir };
  for (const key of ['WBTV_CONFIG', 'WBTV_TMP', 'VIDEODYNE_TLS_CERT', 'VIDEODYNE_TLS_KEY']) delete env[key];
  const child = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], { cwd: ROOT, env, stdio: 'inherit' });
  let stopping = false;
  const stop = (code = 0) => {
    if (stopping) return;
    stopping = true;
    if (!child.killed) child.kill();
    process.exit(code);
  };
  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));
  child.on('exit', (code) => stop(code ?? 0));
  try {
    await waitFor(`http://127.0.0.1:${port}/healthz`);
    walkthrough(port, staged);
  } catch (e) {
    child.kill();
    throw e;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`ad-listen: ${e.message}`);
    process.exitCode = 1;
  });
}
