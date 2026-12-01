#!/usr/bin/env node
// Authoring aids for the starter catalog (`src/starters/`), and the only thing that ever asks
// archive.org whether a row is still real.
//
//   node tools/starter.mjs                      validate every pack against the archive
//   node tools/starter.mjs --pack dragnet       validate one pack
//   node tools/starter.mjs --discover "<query>" [--limit 12] [--audio] [--pd-mark]
//                                               resolve archive.org search hits into rows
//
// Nothing here runs at boot: `src/starter.js` trusts the manifest, so the manifest is what gets
// proved - by hand, when the catalog changes. A row whose item has gone dark, whose file moved, or
// whose duration has drifted fails loudly here instead of becoming a channel that shows the test
// card for a reason nobody can see.
import { resolveAudioItem, resolveItem } from '../src/archive.js';
import { PACKS } from '../src/starters/index.js';

const TOLERANCE = 45; // seconds: a re-encode shifts `length` slightly, a wrong row shifts it a lot
/** A public-domain mark or CC0, as an item's own `licenseurl` states it. */
const PD_MARK = /creativecommons\.org\/(licenses\/publicdomain|publicdomain\/(mark|zero))/i;
const SEARCH = 'https://archive.org/advancedsearch.php';
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

// A spoken-word pack is a `talk` library, and its items are MP3s the video ladder would never pick, so the
// resolver follows the pack type rather than a flag the maintainer has to remember.
const AUDIO_TYPES = new Set(['talk_interviews']);
const resolverFor = (type) => (AUDIO_TYPES.has(type) ? resolveAudioItem : resolveItem);

const quote = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const plain = (s) => String(s || '').replace(/\s*\(\d{4}\)\s*$/, '').replace(/\s+/g, ' ').trim();

/** Resolve an identifier, and say which file inside it was chosen (the manifest pins that name). */
async function resolve(ia, prefer = null, pick = resolveItem) {
  const r = await pick(ia, { prefer });
  const file = decodeURIComponent(r.url.replace(/^.*\/download\/[^/]+\//, ''));
  return { ...r, file };
}

/** The line a maintainer pastes into a pack: same argument order as `row()` in `src/starters/row.js`. */
const emit = (ia, r) =>
  `  row(${quote(ia)}, ${quote(r.file)}, ${r.seconds}, ${quote(plain(r.title))}, ${r.year ?? null}),`;

async function mapLimit(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; await fn(list[k], k); }
  }));
}

async function discover(query, limit, audio = false, pdMark = false) {
  const pick = audio ? resolveAudioItem : resolveItem;
  const url = `${SEARCH}?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=title&fl[]=year` +
    `&rows=${limit}&page=1&output=json&sort[]=downloads desc`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`archive.org answered ${r.status}`);
  const docs = (await r.json()).response?.docs || [];
  if (!docs.length) throw new Error('that search found nothing');
  const out = [];
  await mapLimit(docs, 6, async (d) => {
    try {
      const res = await resolve(d.identifier, null, pick);
      // A gated pack may only use an item whose own metadata carries the mark.
      if (pdMark && !PD_MARK.test(res.license || '')) return;
      out.push([d.identifier, res]);
    } catch { /* nothing playable here: skip it */ }
  });
  for (const [ia, res] of out) console.log(emit(ia, res));
  console.log(`// ${out.length} of ${docs.length} hits are ${pdMark ? 'playable and public-domain marked' : 'playable'}`);
}

async function validate(packs) {
  const seen = new Map();
  let rows = 0, bad = 0, warn = 0;
  for (const p of packs) {
    if (!p.name || !p.type) { console.log(`FAIL ${p.id}: a pack needs a name and a type`); bad++; }
    if (!p.basis) { console.log(`FAIL ${p.id}: a pack needs a basis ("pd-us", "cc-by", "us-gov")`); bad++; }
    // A live pack is one stream URL: there is no identifier, no file and no runtime for the archive to
    // confirm, so the only thing left to check is that the URL is one - what proves the rest is a viewer.
    if (p.type === 'live') {
      if (!/^https:\/\//.test(String(p.url || ''))) { console.log(`FAIL ${p.id}: a live pack needs the stream URL to air`); bad++; }
      else console.log(`SKIP ${p.id}: a live stream (${p.url}) - archive.org has nothing to resolve`);
      continue;
    }
    if (!p.items?.length) { console.log(`FAIL ${p.id}: a pack with no rows airs nothing`); bad++; continue; }
    const pick = resolverFor(p.type);
    await mapLimit(p.items, 6, async (it, i) => {
      rows++;
      const where = `${p.id}[${i + 1}] ${it.ia}`;
      if (seen.has(it.ia)) { console.log(`FAIL ${where}: already in ${seen.get(it.ia)}`); bad++; return; }
      seen.set(it.ia, p.id);
      if (!(it.runtime > 0)) { console.log(`FAIL ${where}: runtime must be a positive number of seconds`); bad++; }
      if (!it.title) { console.log(`FAIL ${where}: no title`); bad++; }
      if (!it.basis && !p.basis) { console.log(`FAIL ${where}: no basis`); bad++; }
      try {
        const r = await resolve(it.ia, it.file || null, pick);
        if (p.pdMark && !PD_MARK.test(r.license || '')) { console.log(`FAIL ${where}: the pack requires a public-domain mark, the item carries ${r.license ? quote(r.license) : 'none'}`); bad++; }
        else if (r.file !== it.file) { console.log(`FAIL ${where}: file is now ${quote(r.file)}, manifest pins ${quote(it.file)}`); bad++; }
        else if (Math.abs(r.seconds - it.runtime) > TOLERANCE) { console.log(`FAIL ${where}: manifest says ${it.runtime}s, the archive says ${r.seconds}s`); bad++; }
        else if ((it.basis || p.basis) === 'pd-us' && it.year && it.year > 1963) { console.log(`WARN ${where}: ${it.year} is after 1963 - check that basis`); warn++; }
      } catch (e) { console.log(`FAIL ${where}: ${e.message}`); bad++; }
    });
  }
  console.log(`${packs.length} pack(s), ${rows} row(s): ${bad} failed, ${warn} warning(s)`);
  return bad === 0;
}

const query = opt('--discover');
if (query) {
  // `process.exitCode`, never `process.exit()`: the fetch sockets are still closing, and exiting
  // underneath them trips a libuv assertion on Windows.
  await discover(query, Number(opt('--limit')) || 12, args.includes('--audio'), args.includes('--pd-mark')).catch((e) => { console.error(e.message); process.exitCode = 1; });
} else {
  const only = opt('--pack');
  const packs = only ? PACKS.filter((p) => p.id === only) : PACKS;
  if (!packs.length) { console.error(only ? `no pack named '${only}'` : 'no packs in src/starters/index.js'); process.exitCode = 1; }
  else process.exitCode = (await validate(packs)) ? 0 : 1;
}
