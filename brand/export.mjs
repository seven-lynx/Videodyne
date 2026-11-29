// One command that regenerates every copy a client loads from the master it is listed under in
// `brand/brand.json`, so a saved master cannot leave seven files showing the old art. That is not
// hypothetical: both 1024 px icons were 60 KB heavier re-encodes of an older `2.png` until this script
// existed, and nothing could tell. `pngSize`, `plan` and `check` are exported and spawn nothing, so the
// suite proves the tree without ffmpeg; only `write` runs it, and only for a copy given a width.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const abs = (p) => path.join(ROOT, p);

/** Width and height from a PNG's IHDR: an 8-byte signature, then the chunk length and type. */
export function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** What the manifest asks for: one job per copy, and the roles it deliberately leaves alone. */
export function plan(brand) {
  const jobs = [], skipped = [];
  for (const [role, a] of Object.entries(brand.assets)) {
    if (!a.master) { skipped.push({ role, why: 'no master to copy from, so its copies are hand-made for now' }); continue; }
    if (!a.copies.length) { skipped.push({ role, why: a.usedBy.length ? `no copy: ${a.usedBy.join(', ')} reads the master` : 'no copy: the master is the only file' }); continue; }
    for (const c of a.copies) jobs.push({ role, from: a.master, to: c.to, width: c.width ?? null });
  }
  return { jobs, skipped };
}

/**
 * What is on disk against what the manifest promises, without running ffmpeg: a copy with no width is
 * its master byte for byte, and one with a width carries that width and the master's aspect. Every
 * string returned is a reason a client is not showing the current art.
 */
export function check(brand) {
  const { jobs, skipped } = plan(brand);
  const drift = [];
  for (const j of jobs) {
    let master, copy;
    try { master = fs.readFileSync(abs(j.from)); } catch { drift.push(`${j.role}: no master at ${j.from}`); continue; }
    try { copy = fs.readFileSync(abs(j.to)); } catch { drift.push(`${j.role}: nothing at ${j.to}`); continue; }
    let m, c;
    try { m = pngSize(master); } catch { drift.push(`${j.role}: ${j.from} is not a PNG`); continue; }
    try { c = pngSize(copy); } catch { drift.push(`${j.role}: ${j.to} is not a PNG`); continue; }
    if (j.width === null) {
      if (Buffer.compare(master, copy) !== 0) drift.push(`${j.role}: ${j.to} is ${c.width}x${c.height} (${copy.length} B), not ${j.from} byte for byte (${master.length} B)`);
      continue;
    }
    // A scaled copy carries the master's aspect, and ffmpeg's own rounding is allowed one pixel.
    const wantH = Math.round((m.height * j.width) / m.width);
    if (c.width !== j.width || Math.abs(c.height - wantH) > 1) drift.push(`${j.role}: ${j.to} is ${c.width}x${c.height}, the master wants ${j.width}x${wantH}`);
  }
  return { drift, skipped, jobs };
}

/** Regenerate one copy: ffmpeg scales it, or the bytes are copied when the manifest asks for no scale. */
function write(job, ffmpeg) {
  const to = abs(job.to);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (job.width === null) { fs.copyFileSync(abs(job.from), to); return; }
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-i', abs(job.from), '-vf', `scale=${job.width}:-1`, to], { encoding: 'utf8' });
  if (r.error) throw new Error(`cannot run ${ffmpeg} (${r.error.message}); set FFMPEG_PATH or put ffmpeg on PATH`);
  if (r.status !== 0) throw new Error(`${ffmpeg} failed on ${job.from}: ${(r.stderr || '').trim()}`);
}

function main(argv) {
  const brand = JSON.parse(fs.readFileSync(abs('brand/brand.json'), 'utf8'));
  const now = check(brand);
  for (const s of now.skipped) console.log(`skip  ${s.role.padEnd(12)} ${s.why}`);
  if (argv.includes('--check')) {
    for (const d of now.drift) console.log(`drift ${d}`);
    if (now.drift.length) { console.log(`\n${now.drift.length} copy(ies) do not match the manifest; run: node brand/export.mjs`); return 1; }
    console.log(`\nok    ${now.jobs.length} copy(ies) match their master`);
    return 0;
  }
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  try {
    for (const j of now.jobs) { write(j, ffmpeg); console.log(`wrote ${j.to}${j.width ? ` at ${j.width}px` : ''} from ${j.from}`); }
  } catch (e) {
    console.error(`failed: ${e.message}`);
    return 1;
  }
  const after = check(brand);
  for (const d of after.drift) console.log(`drift ${d}`);
  console.log(`\n${now.jobs.length - after.drift.length}/${now.jobs.length} copy(ies) now match their master`);
  return after.drift.length ? 1 : 0;
}

// Imported by the suite for `check`, so the command only runs as one.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
