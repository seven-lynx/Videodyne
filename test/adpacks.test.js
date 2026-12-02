import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A directory of its own before anything that reads `cfg` is imported: `src/ads.js` pulls `config.js`,
// which settles its paths at import time, so everything below is a dynamic import rather than a static
// one. Same shape as `test/archive.test.js`, which owns the same hazard for the same module.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbtv-ap-'));
process.env.VIDEODYNE_CONFIG = dir;
const { AD_PACKS, packById, packSources } = await import('../src/adpacks/index.js');
const { archiveDetailsUrl, parseArchiveUrl } = await import('../src/archive.js');
const { guessAdYear } = await import('../src/daypart.js');
const { openDb } = await import('../src/db.js');
const { addAdPack, addAdUrls, removeAdPack, adPackStatus, adPlayable } = await import('../src/ads.js');
const { Broadcaster } = await import('../src/broadcaster.js');

// An ad pack is a manifest of pinned archive.org spots, and nothing at boot asks the archive whether a
// row is still real: `node tools/adpacks.mjs --verify` does that, by hand, when the catalog changes.
// What is left for the suite is everything true without a network - one era per pack, a row's year
// inside it, and no spot in two packs. That last one is the reason this file exists: a pack owns the
// `ads` rows whose `source` is its own item's URL and `ads.source` is UNIQUE, so a spot two packs both
// claimed would be written once and then half-deleted by whichever pack was removed.
//
// `guessAdYear` is asserted here rather than in `daypart`'s own suite because the coupling is what
// breaks: a row's year only reaches the scheduler through its title.

/** A pack's decade as a year range, or null for one that spans them all (`ads-reels`). */
const decade = (era) => {
  const m = /^(\d{3})0s$/.exec(String(era || ''));
  return m ? { from: Number(`${m[1]}0`), to: Number(`${m[1]}0`) + 9 } : null;
};

test('every pack names one id, one era, one basis, and where it came from', () => {
  assert.ok(AD_PACKS.length >= 1, 'the catalog has no packs');
  const ids = new Set();
  for (const p of AD_PACKS) {
    assert.match(p.id, /^ads-[a-z0-9-]+$/, `${p.id} is not a pack id`);
    assert.ok(!ids.has(p.id), `${p.id} is in the catalog twice`);
    ids.add(p.id);
    assert.ok(p.name && p.name.length > 2, `${p.id} has no name`);
    assert.ok(p.era === 'all' || decade(p.era), `${p.id} has no era`);
    assert.ok(['tv', 'movie'].includes(p.kind), `${p.id} has no kind`);
    assert.ok(['pd-us', 'uploader-claim', 'cc-by', 'us-gov'].includes(p.basis), `${p.id} rests on no stated basis`);
    assert.match(p.verified, /^\d{4}-\d{2}-\d{2}$/, `${p.id} does not say when it was verified`);
    // The collection a pack was drawn from must be an archive.org item, because that is what a
    // maintainer re-runs `--discover` against.
    assert.ok(parseArchiveUrl(p.source)?.identifier, `${p.id} does not name the archive.org collection it came from`);
    assert.ok(p.items.length >= 30, `${p.id} has ${p.items.length} rows - a pack that short is a truncation, not a curation`);
  }
});

test('every row pins one MP4, a runtime that fits a break, and a title with no year left in it', () => {
  const seen = new Map();
  for (const p of AD_PACKS) {
    for (const it of p.items) {
      const where = `${p.id}/${it.ia}`;
      const first = seen.get(it.ia);
      assert.equal(first, undefined, `${where} is also in ${first} - one spot belongs to one pack`);
      seen.set(it.ia, p.id);
      // A two-second fragment airs as a glitch and an hour-long one is not a spot; the reels pack is
      // the exception, and it is the one that declares `era: 'all'`.
      const max = decade(p.era) ? 600 : 4 * 3600;
      assert.ok(it.runtime >= 15 && it.runtime <= max, `${where} runs ${it.runtime}s`);
      assert.match(it.file, /\.mp4$/i, `${where} pins ${it.file}, which the video ladder never picks`);
      assert.ok(it.title && it.title.length > 1, `${where} has no title`);
      // The year travels in the row, not the title: a title that kept it would read "X (1950) (1950)"
      // once `addAdPack` composes the row for the pool.
      assert.doesNotMatch(it.title, /\s*\((?:c\.?|circa)?\s*\d{4}\)$/i, `${where} keeps a year in its title`);
    }
  }
});

test("a row's year sits inside its pack's decade, so a 1987 spot airs in a 1987 break", () => {
  let dated = 0;
  for (const p of AD_PACKS) {
    const d = decade(p.era);
    for (const it of p.items) {
      if (!d || it.year == null) continue;
      dated++;
      assert.ok(it.year >= d.from && it.year <= d.to, `${p.id}/${it.ia} is dated ${it.year}, outside ${p.era}`);
      // The coupling that makes the decade a bucket at all: the pool writes `title (year)`, and this is
      // the reader of it. A miss inside the decade is harmless (`eraWeight` still favours it); a null
      // would drop the spot to 0.15x, and it would never air against its own era.
      const guessed = guessAdYear(`${it.title} (${it.year})`);
      assert.ok(guessed >= d.from && guessed <= d.to, `${p.id}/${it.ia} reads back as ${guessed} from its own title`);
    }
  }
  assert.ok(dated > 0, 'no pack dates its rows, so no spot could be matched to a programme');
});

test('the scheduler reads a plain `name (year)` title at that exact year', () => {
  // Not a pack row: the shape `addAdPack` composes, proven against the reader itself, so both ends of
  // the contract stay pinned even if every curated title happens to be ambiguous.
  assert.equal(guessAdYear('Pepsi Commercial (1951)'), 1951);
  assert.equal(guessAdYear('Want Ads (1985)'), 1985);
  assert.equal(guessAdYear('no year here'), null);
});

test('a pack owns exactly the sources its rows name, and each reads back to its own item', () => {
  for (const p of AD_PACKS) {
    const sources = packSources(p);
    assert.equal(sources.length, p.items.length, `${p.id} owns ${sources.length} sources for ${p.items.length} rows`);
    assert.equal(new Set(sources).size, sources.length, `${p.id} names the same source twice`);
    for (const [i, url] of sources.entries()) {
      // Removal deletes by `source`, so a URL that did not parse back to the row's own item would take
      // the wrong spot with it - or nothing at all.
      assert.deepEqual(parseArchiveUrl(url), { identifier: p.items[i].ia, file: null }, `${url} is not ${p.items[i].ia}`);
      assert.equal(url, archiveDetailsUrl(p.items[i].ia));
      assert.match(url, /^https:\/\/archive\.org\/details\//);
    }
  }
});

test('a pack is found by its id, and an unknown one is null rather than a miss', () => {
  assert.equal(packById(AD_PACKS[0].id), AD_PACKS[0]);
  assert.equal(packById('ads-nope'), null);
});

// ---- the pool a pack writes ---------------------------------------------------------------------
// Adding a pack is a database write and nothing else: no download, no resolve, no file. What the rows
// have to be is what `scheduler.js` reads out of the pool - `ready`, a duration, and a year in the
// title - and what a removal has to leave behind is the airtime the spot had already been placed in.

const freshDb = () => openDb(fs.mkdtempSync(path.join(dir, 'db-')));

/** A channel and one placed ad block, written the way the scheduler writes them. */
function placeBlock(db, adId) {
  db.prepare("INSERT INTO channels(key, kind, auto_name) VALUES('t', 'tv', 'Test')").run();
  const ch = db.prepare("SELECT id FROM channels WHERE key='t'").get().id;
  db.prepare('INSERT INTO blocks(channel_id, kind, ad_id, start, end) VALUES(?, ?, ?, ?, ?)').run(ch, 'ad', adId, 100, 130);
}

test('adding a pack writes its whole pool as ready, streamed, dated ads', () => {
  const db = freshDb();
  const pack = AD_PACKS[0];
  const d = decade(pack.era);
  assert.equal(addAdPack(db, pack.id), pack.items.length);
  const rows = db.prepare("SELECT * FROM ads WHERE status='ready' ORDER BY id").all();
  assert.equal(rows.length, pack.items.length);
  for (const [i, r] of rows.entries()) {
    const it = pack.items[i];
    assert.match(r.file, /^https:\/\/archive\.org\/download\//, `${r.title} is not streamed`);
    assert.equal(r.duration, it.runtime, `${r.title} lost its runtime`);
    assert.equal(r.kind, pack.kind);
    assert.equal(r.source, archiveDetailsUrl(it.ia));
    assert.equal(r.title, it.year ? `${it.title} (${it.year})` : it.title);
    const y = guessAdYear(r.title);
    assert.ok(y >= d.from && y <= d.to, `${r.title} reads back as ${y}`);
  }
  // Nothing became work for `processAds`, and nothing was written to disk.
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ads WHERE status<>'ready'").get().n, 0);
  assert.equal(fs.existsSync(path.join(dir, 'ads')), false);
});

test('adding the same pack twice adds nothing the second time', () => {
  const db = freshDb();
  addAdPack(db, AD_PACKS[0].id);
  assert.equal(addAdPack(db, AD_PACKS[0].id), 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ads').get().n, AD_PACKS[0].items.length);
});

test('the status says what a pack holds and how much of it the pool already has', () => {
  const db = freshDb();
  const pack = AD_PACKS[0];
  const [before] = adPackStatus(db, [pack]);
  assert.equal(before.added, 0);
  assert.equal(before.spots, pack.items.length);
  assert.equal(before.seconds, pack.items.reduce((n, it) => n + it.runtime, 0));
  // The labels the Ads tab renders come from here, so they are asserted with the counts.
  assert.equal(before.name, pack.name);
  assert.equal(before.era, pack.era);
  assert.equal(before.kind, pack.kind);
  assert.equal(before.basis, pack.basis);
  addAdPack(db, pack.id);
  assert.equal(adPackStatus(db, [pack])[0].added, pack.items.length);
  // An ad someone added by hand belongs to no pack, so it counts towards none of them.
  addAdUrls(db, ['https://example.com/spot.mp4']);
  assert.equal(adPackStatus(db, [pack])[0].added, pack.items.length);
});

test('removing a pack takes its pool and leaves the airtime it was placed in', () => {
  const db = freshDb();
  const pack = AD_PACKS[0];
  addAdPack(db, pack.id);
  const ad = db.prepare('SELECT * FROM ads ORDER BY id LIMIT 1').get();
  placeBlock(db, ad.id);
  assert.equal(removeAdPack(db, pack.id), pack.items.length);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ads').get().n, 0);
  // `blocks.ad_id` cascades, so deleting the ad first would have deleted the break with it.
  const kept = db.prepare('SELECT * FROM blocks').all();
  assert.equal(kept.length, 1, 'the planned break went with the ad');
  assert.equal(kept[0].ad_id, null);
  assert.equal(kept[0].end - kept[0].start, 30);
});

test('a pack that does not exist adds and removes nothing', () => {
  const db = freshDb();
  addAdPack(db, AD_PACKS[0].id);
  assert.equal(addAdPack(db, 'ads-nope'), 0);
  assert.equal(removeAdPack(db, 'ads-nope'), 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ads').get().n, AD_PACKS[0].items.length);
});

test('a streamed ad is playable with no file, and a downloaded one only with its file', () => {
  assert.equal(adPlayable('https://archive.org/download/x/y.mp4'), true);
  assert.equal(adPlayable('http://example.com/a.mp4'), true);
  assert.equal(adPlayable(''), false);
  assert.equal(adPlayable(null), false);
  assert.equal(adPlayable(undefined), false);
  // The case `pickFiller` used to refuse outright: a file that has gone since it was downloaded.
  assert.equal(adPlayable(path.join(dir, 'gone.mp4')), false);
  const here = path.join(dir, 'here.mp4');
  fs.writeFileSync(here, 'x');
  assert.equal(adPlayable(here), true);
});

test('a hole in the schedule can be filled by a streamed ad, not only a downloaded one', () => {
  const db = freshDb();
  db.prepare("INSERT INTO channels(key, kind, auto_name) VALUES('real', 'tv', 'Real')").run();
  const ch = db.prepare("SELECT id FROM channels WHERE key='real'").get().id;
  addAdPack(db, AD_PACKS[0].id);
  // Every row of a pack is streamed, so `pickFiller` filtered on `fs.existsSync` found nothing here and
  // the broadcaster covered the hole with nothing at all - the one place a mostly-remote pool broke.
  const filled = new Broadcaster(db, ch).pickFiller(30);
  assert.ok(filled, 'a hole went unfilled with only streamed ads in the pool');
  assert.match(filled.file, /^https:\/\/archive\.org\/download\//);
  assert.ok(filled.dur > 0 && filled.dur <= 30, `filled ${filled.dur}s of a 30s hole`);
  assert.equal(filled.offset, 0, 'a spot is short enough to play whole, so it starts at zero');
  // A local ad whose file has gone is still refused: the predicate did not become a rubber stamp.
  removeAdPack(db, AD_PACKS[0].id);
  db.prepare("INSERT INTO ads(title, source, file, duration, status, kind) VALUES('gone', 'https://example.com/g.mp4', ?, 30, 'ready', 'tv')")
    .run(path.join(dir, 'never-existed.mp4'));
  assert.equal(new Broadcaster(db, ch).pickFiller(30), null);
});


