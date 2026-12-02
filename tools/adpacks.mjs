#!/usr/bin/env node
// Authoring aid for the ad-pack catalog (`src/adpacks/`), and the only thing that asks archive.org
// whether a spot in a pack is still real.
//
//   node tools/adpacks.mjs                      validate every pack against the archive
//   node tools/adpacks.mjs --pack ads-1950s     validate one pack
//   node tools/adpacks.mjs --discover 1950s [--limit 60] [--write]
//   node tools/adpacks.mjs --discover reels [--limit 30] [--write]
//                                               search the commercials collection and emit the rows
//
// Nothing here runs at boot. An added pack is a manifest of pinned URLs (`src/adpacks/index.js`), so
// the manifest is what gets proved - by hand, when the catalog changes, exactly as `tools/starter.mjs`
// does for `src/starters/`. A spot whose item has gone dark, whose file moved or whose duration has
// drifted fails loudly here instead of becoming an ad that airs the test card for a reason nobody
// can see. The `verified` date in each pack is when this last ran clean.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveItem } from '../src/archive.js';
import { AD_PACKS } from '../src/adpacks/index.js';

const TOLERANCE = 45; // seconds: a re-encode shifts `length` slightly, a wrong row shifts it a lot
const COLLECTION = 'classic_tv_commercials';
const SEARCH = 'https://archive.org/advancedsearch.php';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'adpacks');
/** A spot: long enough to be one, short enough to fit a break. */
const SPOT = { min: 15, max: 600 };
/** A recorded break: more than the scheduler's own `REEL` (10 minutes), so it always airs as a chunk. */
const REEL = { min: 601, max: 4 * 3600 };
/** Before 1964 an American advertisement is most often public domain through non-renewal. */
const PD_YEAR = 1963;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const quote = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
// An uploader's title, ready for a pool table: the trailing year is dropped (the row carries its own),
// however it is written - `(1952)`, `(c. 1950)`, `(circa 1950)` - and the doubled apostrophes some
// uploads use for quoting are turned back into real quotes. The resolver appends its own `(year)` to a
// title that may already end in one, so the strip runs more than once rather than once.
const plain = (s) => {
  let t = String(s || '').replace(/''/g, '"').replace(/\s+/g, ' ').trim();
  const YEAR_TAIL = /\s*\((?:c\.?|circa)?\s*\d{4}\)$/i;
  for (let i = 0; i < 3 && YEAR_TAIL.test(t); i++) t = t.replace(YEAR_TAIL, '').trim();
  // Every other four-digit year goes too. The row carries its own, `addAdPack` appends it to the title,
  // and `guessAdYear` reads the *first* year it finds - so a year left inside a title hijacks the era
  // match for that whole spot. The uploads prove it: a 1988 promo titled "See and Learn (2009)" would
  // have aired against noughties programmes and never against its own decade.
  return t.replace(/\b(?:19[2-9]|20[0-3])\d\b/g, '').replace(/\(\s*[.,;:]*\s*\)/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([,;:.-])/g, '$1').trim();
};

/** "1950s" -> the year range the archive understands, or null; "reels" is the whole collection. */
function decadeOf(what) {
  const m = /^(\d{3})0s$/.exec(String(what || ''));
  if (!m) return null;
  const from = Number(`${m[1]}0`);
  return { era: `${from}s`, from, to: from + 9, id: `ads-${from}s`, name: `${from}s Commercials` };
}

/** The archive.org search for one pack's candidates, most-downloaded first: a curated list, not a dump. */
async function search(what, limit) {
  const d = decadeOf(what);
  const q = d ? `collection:${COLLECTION} AND year:[${d.from} TO ${d.to}]` : `collection:${COLLECTION}`;
  const url = `${SEARCH}?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year` +
    `&rows=${Math.min(500, Math.max(1, limit))}&page=1&output=json&sort[]=downloads desc`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`archive.org answered ${r.status}`);
  const docs = (await r.json()).response?.docs || [];
  if (!docs.length) throw new Error('that search found nothing');
  return docs;
}

async function mapLimit(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; await fn(list[k], k); }
  }));
}

/** The line a maintainer pastes into a pack: same argument order as `row()` in `src/starters/row.js`. */
const emit = (ia, r) =>
  `  row(${quote(ia)}, ${quote(r.file)}, ${r.seconds}, ${quote(plain(r.title))}, ${r.year ?? null}),`;

/** Resolve an identifier, and say which file inside it was chosen - the manifest pins that name. */
async function resolve(ia, prefer = null) {
  const r = await resolveItem(ia, { prefer });
  return { ...r, file: decodeURIComponent(r.url.replace(/^.*\/download\/[^/]+\//, '')) };
}

/**
 * What a pack rests on, said in the pack itself rather than left to a reader of the code. This is the
 * one paragraph of the feature that is a claim about the world, so it sits next to the rows it covers.
 */
const NOTE = {
  'pd-us': '// Before 1964 an American advertisement is most often public domain through non-renewal, which is\n// the basis this pack rests on.',
  'uploader-claim': '// These spots are after 1963, so no series-wide public-domain claim can carry them: the basis is the\n// uploader\'s, as archive.org hosts it. The pack is opt-in and labelled - nothing airs until an owner\n// ticks it, and the Ads tab says which claim each pack rests on.',
};

/**
 * Emit a pack: one `row()` per playable, in-range item that no other pack already pins. A curated
 * list, not a dump - the archive holds 8,458 commercials, and a manifest nobody reviews is not a pack.
 */
async function discover(what, limit, write) {
  const d = decadeOf(what);
  const id = d ? d.id : 'ads-reels';
  const name = d ? d.name : 'Recorded Ad Breaks';
  const range = d ? SPOT : REEL;
  // Everything another pack already pins is off the table; the pack being regenerated is not, or a
  // second `--write` of the same decade would find every candidate taken and write nothing.
  const taken = new Set(AD_PACKS.filter((p) => p.id !== id).flatMap((p) => p.items.map((it) => it.ia)));
  const docs = await search(what, limit);
  const out = [];
  await mapLimit(docs, 6, async (doc) => {
    if (taken.has(doc.identifier)) return;
    try {
      const r = await resolve(doc.identifier);
      if (r.seconds < range.min || r.seconds > range.max) return;
      taken.add(doc.identifier);
      out.push([doc.identifier, r]);
    } catch { /* nothing playable here: skip it */ }
  });
  out.sort((a, b) => (a[1].year || 0) - (b[1].year || 0) || a[1].title.localeCompare(b[1].title));
  const rows = out.map(([ia, r]) => emit(ia, r)).join('\n');
  if (!write) { console.log(rows); console.log(`// ${out.length} of ${docs.length} hits are usable`); return; }
  if (!out.length) throw new Error('no usable spots, so nothing was written');
  const years = out.map(([, r]) => r.year).filter(Boolean);
  const basis = years.some((y) => y > PD_YEAR) ? 'uploader-claim' : 'pd-us';
  // A reel is a whole recorded break rather than one spot, and the scheduler plays a random chunk of
  // it (`REEL`), which is what a mid-break recording is for - so the header says that instead of
  // claiming these are single commercials.
  const described = d ? `${out.length} spots` : `${out.length} recorded breaks, each airing as a random chunk`;
  const file = [
    `// ${name} - ${described} streamed from archive.org, never downloaded: every row pins the exact file, so`,
    '// adding the pack asks the archive for nothing at all.',
    NOTE[basis],
    `// Generated by \`node tools/adpacks.mjs --discover ${what} --write\`; \`--verify\` re-checks every row`,
    '// against the archive, and `verified` is the date that last ran clean.',
    "import { row } from '../starters/row.js';",
    '',
    'export default {',
    `  id: '${id}',`,
    `  name: '${name}',`,
    `  era: '${d ? d.era : 'all'}',`,
    "  kind: 'tv',",
    `  basis: '${basis}',`,
    `  source: 'https://archive.org/details/${COLLECTION}',`,
    `  verified: '${new Date().toISOString().slice(0, 10)}',`,
    '  items: [',
    rows,
    '  ],',
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(OUT, `${id}.js`), file);
  console.log(`wrote src/adpacks/${id}.js: ${out.length} of ${docs.length} hits, basis ${basis}`);
  console.log(`next: add it to AD_PACKS in src/adpacks/index.js, then --verify`);
}

/** Every row against the archive: the file it pins, its duration, its decade, and that it is in one pack. */
async function validate(packs) {
  const seen = new Map();
  let rows = 0, bad = 0, warn = 0;
  for (const p of packs) {
    if (!p.id || !p.name) { console.log(`FAIL ${p.id}: a pack needs an id and a name`); bad++; }
    if (!p.basis) { console.log(`FAIL ${p.id}: a pack needs a basis ("pd-us", "uploader-claim")`); bad++; }
    if (!p.items?.length) { console.log(`FAIL ${p.id}: a pack with no rows airs nothing`); bad++; continue; }
    const d = decadeOf(p.era);
    await mapLimit(p.items, 6, async (it, i) => {
      rows++;
      const where = `${p.id}[${i + 1}] ${it.ia}`;
      if (seen.has(it.ia)) { console.log(`FAIL ${where}: already in ${seen.get(it.ia)} - one spot belongs to one pack`); bad++; return; }
      seen.set(it.ia, p.id);
      if (!(it.runtime > 0)) { console.log(`FAIL ${where}: runtime must be a positive number of seconds`); bad++; }
      if (!it.title) { console.log(`FAIL ${where}: no title`); bad++; }
      if (d && it.year && (it.year < d.from || it.year > d.to)) { console.log(`FAIL ${where}: ${it.year} is outside ${p.era}`); bad++; }
      try {
        const r = await resolve(it.ia, it.file || null);
        if (r.file !== it.file) { console.log(`FAIL ${where}: file is now ${quote(r.file)}, manifest pins ${quote(it.file)}`); bad++; }
        else if (Math.abs(r.seconds - it.runtime) > TOLERANCE) { console.log(`FAIL ${where}: manifest says ${it.runtime}s, the archive says ${r.seconds}s`); bad++; }
        else if (p.basis === 'pd-us' && it.year && it.year > PD_YEAR) { console.log(`WARN ${where}: ${it.year} is after ${PD_YEAR} - check that basis`); warn++; }
      } catch (e) { console.log(`FAIL ${where}: ${e.message}`); bad++; }
    });
  }
  console.log(`${packs.length} pack(s), ${rows} row(s): ${bad} failed, ${warn} warning(s)`);
  return bad === 0;
}

const what = opt('--discover');
const only = opt('--pack');
const packs = only ? AD_PACKS.filter((p) => p.id === only) : AD_PACKS;

if (what) {
  // `process.exitCode`, never `process.exit()`: the fetch sockets are still closing, and exiting
  // underneath them trips a libuv assertion on Windows.
  await discover(what, Number(opt('--limit')) || (decadeOf(what) ? 80 : 30), args.includes('--write'))
    .catch((e) => { console.error(e.message); process.exitCode = 1; });
} else if (!packs.length) {
  console.error(only ? `no pack named '${only}'` : 'no packs in src/adpacks/index.js');
  process.exitCode = 1;
} else {
  process.exitCode = (await validate(packs)) ? 0 : 1;
}

