import test from 'node:test';
import assert from 'node:assert/strict';
import { AD_PACKS, packById, packSources } from '../src/adpacks/index.js';
import { archiveDetailsUrl, parseArchiveUrl } from '../src/archive.js';
import { guessAdYear } from '../src/daypart.js';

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

