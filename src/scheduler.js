import path from 'node:path';
import { tx, getSettings } from './db.js';
import { buildPromo } from './promo.js';
import { ttsReady, voiceSpeed } from './tts.js';
import { classify, daypartWeight, pickWeighted, guessAdYear, eraWeight, programmeYear } from './daypart.js';
import { CUT_FLOOR } from './media.js';
import { isFranchiseKey, orderOf } from './franchises.js';

/**
 * The "broadcast" schedule. It is generated ahead of time and *persisted*, so the guide
 * and the live streams always agree and "what played earlier" is real history.
 *
 *   programmes: one row per show/episode/movie airing (what the EPG shows)
 *   blocks:     the playable pieces - content slices and ads - that make up the airing
 */

export const HORIZON_HOURS = 14;
const HISTORY_HOURS = 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

/** Weight of an item (or a show, via its first episode) for airing at time ts; neutral when dayparting is off. */
function weigher(settings) {
  if (!settings.autoDaypart) return () => 1;
  return (it, ts) => {
    it._dp ||= classify([...JSON.parse(it.genres || '[]'), ...JSON.parse(it.show_genres || '[]')], it.mpaa || it.show_mpaa);
    return daypartWeight(it._dp, ts);
  };
}

/**
 * A franchise channel plays its roster in order and loops. History is the cursor: the next item is the
 * one after the last that aired, so a restart carries on, and a channel that has aired nothing starts at
 * the top. Unlike the rotation below there is no daypart weight - a marathon that reordered itself by
 * the hour would not be one.
 */
function makeOrderedPicker(db, ch, order) {
  const hist = db.prepare('SELECT item_id FROM programmes WHERE channel_id=? ORDER BY start DESC LIMIT 400')
    .all(ch.id).map((r) => r.item_id);
  const at = new Map(order.map((it, i) => [it.id, i]));
  let next = 0;
  for (const id of hist) if (at.has(id)) { next = (at.get(id) + 1) % order.length; break; }
  return () => { const it = order[next]; next = (next + 1) % order.length; return it; };
}

function makePicker(db, ch, items, settings) {
  const wOf = weigher(settings);
  const hist = db.prepare('SELECT item_id FROM programmes WHERE channel_id=? ORDER BY start DESC LIMIT 400')
    .all(ch.id).map((r) => r.item_id).reverse();

  // A franchise channel is a marathon, not a rotation: the roster's order, resumed from what aired.
  const order = isFranchiseKey(ch.key) ? orderOf(ch.key) : null;
  if (order) return makeOrderedPicker(db, ch, items.slice().sort(order));

  if (ch.kind === 'movie') {
    const recent = hist.slice(), aired = dueOrder(db, ch, true);
    return (ts) => {
      const n = Math.min(Math.floor(items.length / 2), 100);
      const recentSet = new Set(n > 0 ? recent.slice(-n) : []);
      let pool = items.filter((i) => !recentSet.has(i.id));
      if (!pool.length) pool = items;
      const it = pickWeighted(byKey(pool, aired, items.length), (x) => wOf(x, ts));
      recent.push(it.id); aired.set(it.id, ts);
      return it;
    };
  }

  // TV: air the show that is due (never the same twice in a row), then its next episode in order.
  const shows = new Map();
  for (const it of items) {
    const k = it.show_id ?? 0;
    if (!shows.has(k)) shows.set(k, []);
    shows.get(k).push(it);
  }
  for (const eps of shows.values()) {
    eps.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0) || a.path.localeCompare(b.path));
  }
  const lastIdx = new Map();
  let lastShow = null;
  const byId = new Map(items.map((i) => [i.id, i])), aired = dueOrder(db, ch);
  for (const id of hist) {
    const it = byId.get(id);
    if (!it) continue;
    const k = it.show_id ?? 0;
    lastIdx.set(k, shows.get(k).indexOf(it));
    lastShow = k;
  }
  return (ts) => {
    const ids = [...shows.keys()];
    const pool = ids.length > 1 ? ids.filter((k) => k !== lastShow) : ids;
    const k = pickWeighted(byKey(pool, aired, pool.length, (x) => x), (id) => wOf(shows.get(id)[0], ts));
    const eps = shows.get(k);
    let idx;
    if (k === 0 && eps.length > 1) { // films mixed into a show channel (a channel group): no episode order, so pick one at random and never the one just played
      do idx = Math.floor(Math.random() * eps.length); while (idx === lastIdx.get(0));
    } else idx = lastIdx.has(k) ? (lastIdx.get(k) + 1) % eps.length : Math.floor(Math.random() * eps.length);
    lastIdx.set(k, idx);
    lastShow = k; aired.set(k, ts);
    return eps[idx];
  };
}

/**
 * A replay channel (`youtube_games`) is a newest-first queue rather than a shuffle: the upload date
 * is the whole reason the scan stores it, and a full game from last week is more useful than a classic
 * from 2018. The recent history still prevents an immediate repeat when the queue wraps.
 */
function makeReplayPicker(db, ch, items) {
  const hist = db.prepare('SELECT item_id FROM programmes WHERE channel_id=? ORDER BY start DESC LIMIT 400')
    .all(ch.id).map((r) => r.item_id).reverse();
  const order = items.slice().sort((a, b) => String(b.aired || '').localeCompare(String(a.aired || '')) || b.id - a.id);
  const recent = new Set(hist.slice(-Math.min(Math.max(order.length - 1, 0), 100)));
  let at = 0;
  return () => {
    for (let k = 0; k < order.length; k += 1) {
      const it = order[(at + k) % order.length];
      if (!recent.has(it.id)) { at = (at + k + 1) % order.length; recent.add(it.id); return it; }
    }
    const it = order[at];
    at = (at + 1) % order.length;
    return it;
  };
}

export const REEL = 600; // ads longer than this are "reels" (recorded ad breaks): we play a random chunk of one

/**
 * How many breaks an advert sits out before it may air again (the ad-break plan's Q1 default: five, or
 * the whole library when it is smaller). `adStateFor` shrinks the window to the pool it is given.
 */
export const AD_WINDOW = 5;

/**
 * A channel's ad rotation, carried across schedule passes: the break number this pass is on, and the
 * break each advert last aired in. It lives in `ads_shown` rather than `settings` because `setSettings`
 * drops any key that is not in `DEFAULTS` and there is one of these per advert per channel. The single
 * `lastAd` this replaced was forgotten at the end of every pass, so a channel could replay a break's
 * whole set the moment the planner ran again.
 */
export function adStateFor(db, ch, poolSize = AD_WINDOW + 1) {
  const window = Math.max(1, Math.min(AD_WINDOW, poolSize - 1));
  const shown = new Map(db.prepare('SELECT ad_id, last_shown FROM ads_shown WHERE channel_id=?').all(ch.id)
    .map((r) => [r.ad_id, r.last_shown]));
  const save = db.prepare('INSERT INTO ads_shown(ad_id,channel_id,last_shown) VALUES(?,?,?) ON CONFLICT(ad_id,channel_id) DO UPDATE SET last_shown=excluded.last_shown');
  let brk = Number(db.prepare('SELECT COALESCE(MAX(last_shown),0)+1 AS n FROM ads_shown WHERE channel_id=?').get(ch.id).n);
  let warned = false;
  return {
    window,
    /** The breaks since this advert last aired - very large when it never has, so it is chosen first. */
    age: (id) => (shown.has(id) ? brk - shown.get(id) : Number.MAX_SAFE_INTEGER),
    /** True while the advert is still inside the window, so this break may not play it. */
    blocked: (id) => shown.has(id) && brk - shown.get(id) < window,
    remember: (id) => { shown.set(id, brk); save.run(id, ch.id, brk); },
    nextBreak: () => { brk += 1; },
    /**
     * Q2's loud half: a pool too small to fill a break says so, once a pass, and which way it fell short -
     * a grid gap repeats inside the window rather than break its promise, a mid-break runs short.
     */
    short: (pool, repeats = true) => {
      if (warned) return;
      warned = true;
      console.error(`[plan] channel ${ch.id}: ${pool} advert(s) cannot fill every break, so ${repeats ? `some will repeat inside a ${window}-break window` : 'a break runs short'}`);
    },
  };
}

/**
 * The adverts best first: the era match wins (`eraWeight` is a preference, not a draw), then the advert
 * that has waited longest, then the lowest id. Picking at random - what this replaced - could not promise
 * the same order twice, which the break contract asks for.
 */
function rankAds(ads, year, state) {
  const weight = (a) => (year ? eraWeight(a.year, year) : 1);
  const better = (a, b) => (weight(a) !== weight(b) ? weight(a) > weight(b)
    : state.age(a.id) !== state.age(b.id) ? state.age(a.id) > state.age(b.id) : a.id < b.id);
  return [...ads].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
}

/** A break lands within this many seconds of the slot it was given. */
export const FILL_TOLERANCE = 1;
/** A spot is never cut below this: a fragment is not an advert - `media.js` owns the number, so the scan and the break drop the same one. */
export const FILL_FLOOR = CUT_FLOOR;
/** How many ranked candidates a combination search considers: a bound, so a big library costs a small one. */
const SEARCH_PIECES = 24;

/**
 * `ads.cuts` as the pool carries it: the JSON list a scan stored (`media.js` `detectCuts`), or nothing when
 * the row has none - which is every ordinary spot, and the answer for an unreadable column too.
 */
function cutList(v) {
  let list = [];
  if (Array.isArray(v)) list = v;
  else { try { list = JSON.parse(String(v || '')); } catch { list = []; } }
  return Array.isArray(list) ? list.filter((c) => c && Number(c.start) >= 0 && Number(c.len) >= FILL_FLOOR) : [];
}

/**
 * The spots a break may take: one whole advert, or one advert a recorded break holds. The list is what stops
 * a reel repeating as one block - AD3's cut scan finds the adverts inside a recording, and each becomes a
 * spot of its own, played whole instead of entered at an offset. A reel with no cut list stays one spot
 * flagged `reel`, which is the random-offset branch in `fillAds`.
 */
export function adSpots(ad) {
  const cuts = cutList(ad.cuts);
  if (cuts.length > 1) return cuts.map((c) => ({ ad, len: Number(c.len), inPoint: Number(c.start) }));
  return [{ ad, len: ad.duration, inPoint: 0, reel: ad.duration > REEL }];
}

/**
 * The whole spots a slot takes, landing within `FILL_TOLERANCE` of `target`. A bounded search over
 * quarter-seconds rather than one greedy pick at a time, because greedy cannot see past the best single
 * spot: it reached a slot by cutting a spot the library had whole, and stopped up to 1.5 s short of a
 * length a combination hits exactly. Ties go to the fuller break, so the same window plans the same break.
 */
function bestFill(spots, target) {
  const step = 0.25;
  const cap = Math.round((target + FILL_TOLERANCE) / step);
  if (!(cap > 0)) return [];
  const via = new Int32Array(cap + 1).fill(-1); // the candidate that first reached a sum
  const prev = new Int32Array(cap + 1).fill(-1); // and the sum it was reached from
  via[0] = -2;
  for (let i = 0; i < spots.length; i++) {
    const u = Math.round(spots[i].len / step);
    if (u <= 0 || u > cap) continue;
    for (let s = cap; s >= u; s--) {
      if (via[s] === -1 && via[s - u] !== -1) { via[s] = i; prev[s] = s - u; }
    }
  }
  let at = 0;
  for (let s = cap; s > 0; s--) { // down from the fullest, so a tie keeps the longer break
    if (via[s] !== -1 && Math.abs(s * step - target) < Math.abs(at * step - target) - 1e-9) at = s;
  }
  const picks = [];
  for (let s = at; s > 0; s = prev[s]) picks.push(spots[via[s]]);
  return picks.reverse();
}

/**
 * Ad blocks filling `target` seconds. exact=true closes a grid gap - the slot is what the promise is made
 * of, so the last spot is trimmed to land on it - while a mid-break plays whole spots and runs short
 * rather than pad itself with repeats.
 */
export function fillAds(ads, target, exact, state, year = null) {
  const out = [];
  const used = new Set();
  let filled = 0;
  const play = (ad, len = ad.duration, inPoint = 0) => {
    out.push({ ad, len, inPoint }); used.add(ad.id); state.remember(ad.id); filled += len;
  };
  const finish = () => { state.nextBreak(); return out; };

  let pool = rankAds(ads, year, state).filter((a) => !state.blocked(a.id));
  if (!pool.length) {
    // The window, not the duration, emptied the pool: a grid gap repeats to keep its promise, a mid-break
    // says so and goes short.
    if (!exact) { state.short(ads.length, false); return finish(); }
    state.short(ads.length, true);
    pool = rankAds(ads, year, state);
  }

  const spots = pool.filter((a) => a.duration > 0).flatMap(adSpots).filter((s) => s.len > 0 && s.len <= REEL).slice(0, SEARCH_PIECES);
  for (const s of bestFill(spots, target)) play(s.ad, s.len, s.inPoint);
  // A grid gap the search overshot by less than the tolerance is trimmed back onto the line, so the next
  // programme still starts where the guide says it does.
  if (exact && filled > target && out.length) {
    const cut = filled - target;
    if (out[out.length - 1].len - cut >= FILL_FLOOR) { out[out.length - 1].len -= cut; filled -= cut; }
  }

  // Whatever the search left, by rank: a spot is played whole - an advert, or one advert inside a recorded
  // break - and only a reel with no cut list is entered at a random offset for the time left. Only a grid gap
  // is ever cut to close it.
  for (const { ad, len: whole, inPoint, reel } of pool.filter((a) => a.duration > 0).flatMap(adSpots)) {
    const gap = target - filled;
    if (gap <= FILL_TOLERANCE || out.length > 60) break;
    if (used.has(ad.id)) continue;
    if (reel) {
      const len = Math.min(exact ? gap : Math.max(30, gap), ad.duration);
      play(ad, len, Math.random() * (ad.duration - len));
    } else if (exact && gap < whole) {
      if (gap >= FILL_FLOOR) play(ad, gap, inPoint);
      break;
    } else play(ad, whole, inPoint);
  }
  if (filled < target - FILL_TOLERANCE) state.short(ads.length, false);
  return finish();
}

export const IDENT_SECONDS = 5;

/** A name cut into `-words-`, so `bump-nightshade.mp4` and `Nightshade Bump` both answer `nightshade`. */
const words = (s) => `-${String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}-`;

/** The idents that belong to a channel's network (`bump-nightshade.mp4` for `nightshade`); every ident when none is named for it. */
function identsFor(idents, network) {
  const want = network ? words(network) : '';
  if (!want || want === '--') return idents;
  const mine = idents.filter((a) => words(a.title).includes(want) || words(path.parse(a.file || '').name).includes(want));
  return mine.length ? mine : idents; // the network has no bumper of its own: the choice stays random, as it was
}

/** How many parts a programme of D seconds is cut into: one ad break roughly every `everyMinutes`. Always finite, whatever the setting. */
export function breakSegments(D, everyMinutes) {
  const every = (Number(everyMinutes) > 0 ? Number(everyMinutes) : 20) * 60;
  return Math.min(40, Math.max(2, Math.round(D / every)));
}

const toMinutes = (hhmm, fallback) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  return m ? Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2])) : fallback;
};
/** If `t` (unix seconds) falls inside the nightly closedown window, returns when it ends (unix seconds); otherwise null. */
export function signOffEnd(settings, t) {
  if (!settings.signOffEnabled) return null;
  const a = toMinutes(settings.signOffFrom, 180), b = toMinutes(settings.signOffTo, 300);
  if (a === b) return null;
  const d = new Date(t * 1000);
  const m = d.getHours() * 60 + d.getMinutes();
  const inside = a < b ? m >= a && m < b : m >= a || m < b;
  if (!inside) return null;
  const end = new Date(d);
  end.setHours(Math.floor(b / 60), b % 60, 0, 0);
  if (end <= d) end.setDate(end.getDate() + 1);
  return end.getTime() / 1000;
}

/**
 * Which spots a channel kind may air. A spot made for television (`'tv'`, the kind every shipped pack
 * carries) is television wherever it airs, so a clips channel - television material played back to back -
 * and a movie channel take it too; a trailer (`'movie'`) stays on film channels. `'all'` is the Ads tab's
 * own "any channel" and matches everywhere. This table is the whole of the rule: `extendOne` keeps the
 * pool, and only `extendChannel` decides whether a kind breaks at all (`extendRotation` is passed a pool
 * for clips alone, because a music or radio station is a jukebox).
 */
const AD_KINDS = { tv: ['tv', 'all'], clips: ['tv', 'all'], movie: ['movie', 'tv', 'all'], music: ['all'], radio: ['tv', 'all'] };

function extendChannel(db, ch, settings, ads, now, horizon, idents = []) {
  let t = db.prepare('SELECT MAX(end) AS m FROM blocks WHERE channel_id=?').get(ch.id).m;
  const floorHist = now - HISTORY_HOURS * 3600;
  if (t == null || t < floorHist) t = Math.floor(floorHist / 300) * 300;
  if (t >= horizon) return;

  const items = db.prepare(`SELECT i.id, i.kind, i.show_id, i.season, i.episode, i.path, i.runtime, i.title, i.plot, i.year, i.genres, i.artist, i.album, i.aired, i.mpaa, i.library_id, l.type AS lib_type,
      s.title AS show_title, s.plot AS show_plot, s.year AS show_year, s.genres AS show_genres, s.mpaa AS show_mpaa
    FROM items i JOIN channel_items ci ON ci.item_id=i.id LEFT JOIN shows s ON s.id=i.show_id LEFT JOIN libraries l ON l.id=i.library_id
    WHERE ci.channel_id=? AND i.runtime>0`).all(ch.id);
  if (!items.length) return;
  if (items[0].kind === 'talk') {
    const lib = db.prepare('SELECT type FROM libraries WHERE id=?').get(items[0].library_id);
    return extendTalk(db, ch, items, t, horizon, lib?.type || 'talk_interviews', ads, settings);
  }
  if (ch.kind === 'music' || ch.kind === 'clips' || ch.kind === 'radio') {
    // A music or radio station plays back to back and stays that way; a clips channel is television
    // whose programmes happen to be short, so it takes a break between rotation entries like any other
    // channel. That is the difference the pool below is passed on: everything, or nothing.
    return extendRotation(db, ch, items, t, horizon, ch.kind === 'clips' ? ads : [], settings);
  }
  const pick = items.some((i) => i.lib_type === 'youtube_games') ? makeReplayPicker(db, ch, items) : makePicker(db, ch, items, settings);

  // "coming up next" announcements need to know the next few programmes, so we plan a few items ahead
  const promoOn = settings.promosEnabled && ttsReady(settings.promoVoice);
  const chName = db.prepare('SELECT COALESCE(name_override, auto_name) AS n FROM channels WHERE id=?').get(ch.id)?.n || 'this channel';
  const lookahead = [];
  const take = () => { while (lookahead.length < (promoOn ? Math.max(1, settings.promoCount) : 1)) lookahead.push(pick(t + lookahead.length * 1800)); return lookahead.shift(); };
  const insPromo = db.prepare('INSERT INTO promos(segments, est) VALUES(?,?)');
  const insPromoBlock = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end,promo_id) VALUES(?,NULL,'promo',?,NULL,?,?,?,?)");
  let firstOnChannel = db.prepare('SELECT 1 FROM blocks WHERE channel_id=? LIMIT 1').get(ch.id) == null;
  const insProg = db.prepare('INSERT INTO programmes(channel_id,item_id,start,end) VALUES(?,?,?,?)');
  const insBlock = db.prepare('INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,?,?,?,?,?,?,?)');
  const useAds = ads.length > 0;
  const align = Math.max(1, settings.alignMinutes) * 60;
  const adState = adStateFor(db, ch, ads.length);
  const ownIdents = identsFor(idents, ch.network); // this network's bumpers, or all of them

  tx(db, () => {
    while (t < horizon) {
      // nightly closedown: a test card until the window ends, then the first programme of the "morning"
      const off = signOffEnd(settings, t);
      if (off) { insBlock.run(ch.id, null, 'signoff', null, null, 0, t, off); t = off; firstOnChannel = true; continue; }
      const item = take();
      const D = item.runtime;
      const year = settings.eraAds ? programmeYear(item) : null; // adverts from the same era as the programme
      const promoOpts = { count: settings.promoCount, readPlots: settings.promoReadPlots, wps: voiceSpeed(settings.promoVoice) };

      // Between programmes: [adverts to the next grid line] then the "coming up next" slot, so the programme still starts on the dot
      const wantPromo = promoOn && !firstOnChannel;
      // a clip of the user's own (Ads tab > station idents) if there is one - the one named for this
      // network first - otherwise the generated ident card
      const custom = settings.identsEnabled && !firstOnChannel && ownIdents.length ? pickOne(ownIdents) : null;
      const identSecs = custom ? custom.duration : IDENT_SECONDS;
      const identLen = settings.identsEnabled && !firstOnChannel ? identSecs : 0;
      let identDone = false;
      const addIdent = () => { insBlock.run(ch.id, null, 'ident', null, custom ? custom.id : null, 0, t, t + identSecs); t += identSecs; identDone = true; };
      const addPromo = (p) => {
        const pid = Number(insPromo.run(JSON.stringify(p.segments), p.est).lastInsertRowid);
        const off = item.runtime > p.dur + 40 ? rand(0.12, 0.55) * (item.runtime - p.dur - 10) : 0; // a clip from inside the next programme
        insPromoBlock.run(ch.id, item.id, off, t, t + p.dur, pid); t += p.dur;
      };
      if (useAds && settings.fillGaps) {
        let gap = Math.ceil(t / align) * align - t;
        if (wantPromo) {
          if (gap < 25) gap += align; // not enough room: use the next grid slot instead of losing the alignment
          const promo = buildPromo(chName, [item, ...lookahead], Math.min(gap, settings.promoMaxSeconds), promoOpts);
          const adLen = gap - (promo ? promo.dur : 0) - identLen;
          if (adLen >= 1.5) {
            for (const { ad, len, inPoint } of fillAds(ads, adLen, true, adState, year)) {
              insBlock.run(ch.id, null, 'ad', null, ad.id, inPoint, t, t + len); t += len;
            }
          }
          if (promo) addPromo(promo);
          if (identLen) addIdent();
        } else if (gap >= 15 && gap < align) {
          for (const { ad, len, inPoint } of fillAds(ads, gap - identLen, true, adState, year)) {
            insBlock.run(ch.id, null, 'ad', null, ad.id, inPoint, t, t + len); t += len;
          }
          if (identLen) addIdent();
        }
      } else if (wantPromo) {
        const promo = buildPromo(chName, [item, ...lookahead], settings.promoMaxSeconds, promoOpts);
        if (promo) addPromo(promo);
      }
      if (identLen && !identDone) addIdent();
      firstOnChannel = false;

      // split into segments with ad breaks between
      let cuts = [];
      if (useAds && D >= 15 * 60) {
        const segs = breakSegments(D, settings.breakEveryMinutes);
        for (let k = 1; k < segs; k++) cuts.push(D * k / segs + rand(-0.06, 0.06) * (D / segs));
      }
      const bounds = [0, ...cuts, D];
      const start = t;
      const progId = Number(insProg.run(ch.id, item.id, start, start).lastInsertRowid);
      for (let s = 0; s < bounds.length - 1; s++) {
        const len = bounds[s + 1] - bounds[s];
        insBlock.run(ch.id, progId, 'content', item.id, null, bounds[s], t, t + len); t += len;
        if (s < bounds.length - 2) {
          const target = settings.breakLengthMinutes * 60 * rand(0.7, 1.2);
          for (const { ad, len: l, inPoint } of fillAds(ads, target, false, adState, year)) {
            insBlock.run(ch.id, progId, 'ad', null, ad.id, inPoint, t, t + l); t += l;
          }
        }
      }
      db.prepare('UPDATE programmes SET end=? WHERE id=?').run(t, progId);
    }
  });
}

const ROTATION = 30 * 60; // music/radio: one guide entry per half hour of non-stop tracks

/**
 * Music video and radio channels play back to back, with no adverts or announcements; a clips channel
 * gets `ads` passed in and takes a break after each rotation entry, the way a channel of short
 * television programmes does. Each guide entry is a ~30 minute rotation made of many tracks (one block
 * per track), so the guide stays readable and the stream shows what is playing.
 */
function extendRotation(db, ch, items, t, horizon, ads = [], settings = null) {
  items = items.filter((i) => i.runtime >= 1); // a zero-length file would otherwise add thousands of blocks to fill the half hour
  if (!items.length) return;
  const recent = db.prepare("SELECT item_id FROM blocks WHERE channel_id=? AND kind='content' ORDER BY start DESC LIMIT 400").all(ch.id).map((r) => r.item_id).reverse();
  const byId = new Map(items.map((i) => [i.id, i]));
  const insProg = db.prepare('INSERT INTO programmes(channel_id,item_id,start,end) VALUES(?,?,?,?)');
  const insBlock = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,?,'content',?,NULL,0,?,?)");
  // a break is not part of a programme: it sits between two rotation entries, exactly like the stray
  // breaks `rescheduleFuture` clears, so no guide entry ever claims its airtime
  const insAd = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,NULL,'ad',NULL,?,?,?,?)");
  const adState = adStateFor(db, ch, ads.length);
  const useAds = ads.length > 0 && !!settings;
  let lastArtist = recent.length ? byId.get(recent[recent.length - 1])?.artist : null;
  const memory = Math.min(Math.floor(items.length / 2), 200);

  const pickTrack = () => {
    const avoid = new Set(memory > 0 ? recent.slice(-memory) : []);
    let pool = items.filter((i) => !avoid.has(i.id));
    if (!pool.length) pool = items;
    let it = pickOne(pool);
    for (let k = 0; k < 6 && it.artist && it.artist === lastArtist && pool.length > 1; k++) it = pickOne(pool); // not the same artist twice in a row
    recent.push(it.id); lastArtist = it.artist;
    return it;
  };

  tx(db, () => {
    while (t < horizon) {
      const start = t;
      let first = null;
      const progId = Number(insProg.run(ch.id, items[0].id, start, start).lastInsertRowid);
      while (t - start < ROTATION) {
        const tr = pickTrack();
        if (!first) first = tr;
        insBlock.run(ch.id, progId, tr.id, t, t + tr.runtime); t += tr.runtime;
      }
      db.prepare('UPDATE programmes SET item_id=?, end=? WHERE id=?').run(first.id, t, progId);
      // the break after a rotation entry; `fillAds` with exact=false plays whole spots
      if (useAds) {
        for (const { ad, len, inPoint } of fillAds(ads, settings.breakLengthMinutes * 60 * rand(0.7, 1.2), false, adState, null)) {
          insAd.run(ch.id, ad.id, inPoint, t, t + len);
          t += len;
        }
      }
    }
  });
}

const byName = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/** Order within one show or book: air date (podcasts), then disc/track number (audiobook chapters), then file name. */
export function episodeOrder(a, b) {
  return (a.aired && b.aired && a.aired !== b.aired ? (a.aired < b.aired ? -1 : 1) : 0)
    || (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0) || byName(a.path, b.path);
}

/**
 * Spoken-word stations (interviews, podcasts, audiobooks). Every guide entry is one item; a break goes
 * between two programmes when the channel has spots to fill it (`ads` is passed in, as it is to a
 * television channel), which is where an Old-Time Radio half-hour's sponsor spot belongs.
 *  - interviews: shuffled, avoiding recent repeats
 *  - podcasts:   rotate between shows; each show's episodes go out in order, oldest first, then start over
 *  - audiobooks: one book at a time, chapters in order; when a book ends, another begins
 * Where a show or book got to is read back from what already aired, so the story carries on after a restart.
 */
export function extendTalk(db, ch, items, t, horizon, mode, ads = [], settings = null) {
  const groups = new Map();
  if (mode !== 'talk_interviews') {
    for (const it of items) {
      const k = it.album || it.artist || '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    for (const g of groups.values()) g.sort(episodeOrder);
  }
  const keyOf = (it) => it.album || it.artist || '';
  const byId = new Map(items.map((i) => [i.id, i]));
  const hist = db.prepare('SELECT item_id FROM programmes WHERE channel_id=? ORDER BY start DESC LIMIT 400').all(ch.id).map((r) => r.item_id).reverse();
  const lastIdx = new Map();
  let last = null;
  for (const id of hist) {
    const it = byId.get(id);
    if (!it) continue;
    last = it;
    if (groups.size) lastIdx.set(keyOf(it), groups.get(keyOf(it)).indexOf(it));
  }
  const recent = hist.slice();
  const memory = Math.min(Math.floor(items.length / 2), 100);

  const next = () => {
    if (mode === 'talk_interviews') {
      const avoid = new Set(memory > 0 ? recent.slice(-memory) : []);
      let pool = items.filter((i) => !avoid.has(i.id));
      if (!pool.length) pool = items;
      const it = pickOne(pool);
      recent.push(it.id);
      return it;
    }
    const keys = [...groups.keys()];
    let k;
    if (mode === 'talk_audiobooks' && last) {
      const g = groups.get(keyOf(last));
      const i = g ? g.indexOf(last) : -1;
      if (g && i >= 0 && i < g.length - 1) { last = g[i + 1]; lastIdx.set(keyOf(last), i + 1); return last; } // next chapter of the same book
    }
    const lastKey = last ? keyOf(last) : null;
    const pool = keys.length > 1 ? keys.filter((x) => x !== lastKey) : keys;
    k = pickOne(pool);
    const g = groups.get(k);
    // audiobooks start a new book at chapter one; podcasts continue where that show left off
    const idx = mode === 'talk_audiobooks' ? 0 : lastIdx.has(k) ? (lastIdx.get(k) + 1) % g.length : 0;
    lastIdx.set(k, idx);
    last = g[idx];
    return last;
  };

  const insProg = db.prepare('INSERT INTO programmes(channel_id,item_id,start,end) VALUES(?,?,?,?)');
  const insBlock = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,?,'content',?,NULL,0,?,?)");
  // the same break shape a rotation channel uses: between programmes, claimed by no guide entry
  const insAd = db.prepare("INSERT INTO blocks(channel_id,programme_id,kind,item_id,ad_id,in_point,start,end) VALUES(?,NULL,'ad',NULL,?,?,?,?)");
  const adState = adStateFor(db, ch, ads.length);
  const useAds = ads.length > 0 && !!settings;
  tx(db, () => {
    while (t < horizon) {
      const it = next();
      const progId = Number(insProg.run(ch.id, it.id, t, t + it.runtime).lastInsertRowid);
      insBlock.run(ch.id, progId, it.id, t, t + it.runtime);
      t += it.runtime;
      if (useAds && t < horizon) {
        for (const { ad, len, inPoint } of fillAds(ads, settings.breakLengthMinutes * 60 * rand(0.7, 1.2), false, adState, null)) {
          insAd.run(ch.id, ad.id, inPoint, t, t + len);
          t += len;
        }
      }
    }
  });
}

function planContext(db) {
  const settings = getSettings(db);
  const ads = settings.adsEnabled
    ? db.prepare("SELECT id, duration, kind, title, file, cuts FROM ads WHERE status='ready' AND duration >= 3").all().map((a) => ({ ...a, cuts: cutList(a.cuts), year: guessAdYear(`${a.title} ${a.file}`) }))
    : [];
  // the user's own station idents / bumpers (library type "ads_idents"): short clips played before programmes instead of the generated card
  const idents = settings.identsEnabled ? db.prepare("SELECT id, duration, title, file FROM ads WHERE status='ready' AND kind='ident' AND duration BETWEEN 1 AND 20").all() : [];
  return { settings, ads, idents };
}
function extendOne(db, c, ctx, now) {
  // the spots this kind may air (`AD_KINDS`): a television spot is television on TV, clips and film
  // channels alike, while a trailer stays on the film channels it was made for
  const kinds = AD_KINDS[c.kind] || ['all'];
  // `channels.ads` is the owner's switch. Off means no break and no filler before a programme on this
  // channel, whatever the global setting says - which is how a channel they made starts.
  const pool = c.ads ? ctx.ads.filter((a) => kinds.includes(a.kind)) : [];
  extendChannel(db, c, ctx.settings, pool, now, now + HORIZON_HOURS * 3600, ctx.idents);
}
function prune(db, now) {
  const cutoff = now - 3 * 3600;
  db.prepare('DELETE FROM programmes WHERE end < ?').run(cutoff);
  db.prepare('DELETE FROM blocks WHERE end < ?').run(cutoff);
  db.prepare('DELETE FROM promos WHERE id NOT IN (SELECT promo_id FROM blocks WHERE promo_id IS NOT NULL)').run();
}

/** Synchronous, for ONE channel (used by a broadcaster that finds a hole in its schedule). */
export function ensureChannelSchedule(db, channelId, now = Date.now() / 1000) {
  const c = db.prepare("SELECT id, key, kind, network, ads FROM channels WHERE id=? AND enabled=1 AND item_count>0 AND kind<>'live'").get(channelId);
  if (c) extendOne(db, c, planContext(db), now);
}

let planning = null;
/** Plans every channel, one at a time, yielding to the event loop in between so the web server stays responsive. */
export function ensureSchedule(db, now = Date.now() / 1000) {
  if (planning) return planning;
  planning = (async () => {
    try {
      const ctx = planContext(db);
      // channels with nothing ahead are planned first: a scan or a rebuild can leave several bare, and a
      // guide that is already full must never delay the one channel a viewer is waiting on
      const chans = db.prepare(`SELECT c.id, c.key, c.kind, c.network, c.ads, EXISTS(SELECT 1 FROM programmes p WHERE p.channel_id=c.id AND p.end>?) AS ahead
        FROM channels c WHERE c.enabled=1 AND c.item_count>0 AND c.kind<>'live' ORDER BY ahead, c.id`).all(now);
      for (const c of chans) {
        // one channel with odd data must never stop every channel after it from being planned
        try { extendOne(db, c, ctx, now); } catch (e) { console.error(`[plan] channel ${c.id} could not be planned: ${e?.message || e}`); }
        await new Promise((r) => setImmediate(r));
      }
      prune(db, now);
    } finally { planning = null; }
  })();
  return planning;
}

/** Throw away everything that hasn't aired yet and regenerate (after setting/library changes). */
export async function rescheduleFuture(db, now = Date.now() / 1000, channelIds = null) {
  if (planning) await planning; // never delete underneath a running plan
  tx(db, () => {
    // the ids are data: they are bound, never spliced, because an `IN (...)` list is exactly where a
    // string-built statement comes back. An empty list means "no channel", which `IN (NULL)` says.
    const ids = channelIds ? channelIds.map(Number).filter(Number.isFinite) : null;
    const only = ids ? ` AND channel_id IN (${ids.map(() => '?').join(',') || 'NULL'})` : '';
    const args = ids ?? [];
    db.prepare('DELETE FROM programmes WHERE start > ?' + only).run(now, ...args);
    db.prepare('DELETE FROM blocks WHERE start > ? AND programme_id IS NULL' + only).run(now, ...args); // stray ad breaks
  });
  await ensureSchedule(db, now);
}

export function getBlockAt(db, channelId, t) {
  // the show's own audio choice rides along with the block, so the broadcaster and the track route pick a
  // language from one query rather than two that could disagree (src/tracks.js)
  return db.prepare(`SELECT b.*, COALESCE(i.path, a.file) AS file, i.kind AS item_kind, i.show_id AS item_show, s.audio_pref AS show_audio,
      i.title AS m_title, i.artist AS m_artist, i.album AS m_album,
      i.poster AS m_poster, i.runtime AS m_runtime, i.year AS m_year, i.genres AS m_genres,
      a.title AS ad_title, a.duration AS ad_duration, a.gain AS ad_gain FROM blocks b
    LEFT JOIN items i ON i.id = b.item_id LEFT JOIN ads a ON a.id = b.ad_id LEFT JOIN shows s ON s.id = i.show_id
    WHERE b.channel_id=? AND b.start<=? AND b.end>? ORDER BY b.start DESC LIMIT 1`).get(channelId, t, t);
}

/**
 * The advert break covering `t`: the ad block airing now plus every ad that follows it without a gap. A
 * break inside a programme and a break between two programmes are the same rows - the second kind simply
 * carries no `programme_id` - so nothing here reads the programme. `null` when `t` is not in an advert,
 * which is the answer for a programme, a hole, an ident and a closedown alike.
 */
export function breakAt(db, channelId, t) {
  const now = db.prepare("SELECT start, end FROM blocks WHERE channel_id=? AND kind='ad' AND start<=? AND end>? ORDER BY start DESC LIMIT 1")
    .get(channelId, t, t);
  if (!now) return null;
  const next = db.prepare("SELECT start, end FROM blocks WHERE channel_id=? AND kind='ad' AND start>=? ORDER BY start LIMIT 1");
  let end = now.end;
  // the walk ends on the first block that starts after the end so far (a gap), or on a zero-length row that
  // could otherwise spin this loop for ever
  for (;;) {
    const n = next.get(channelId, end);
    if (!n || n.start > end + 0.001 || n.end <= end) break;
    end = n.end;
  }
  return { start: now.start, end };
}

/**
 * End the break airing at `t` early - the viewer's Skip Ads button (`src/skip.js`).
 *
 * The spots that have not aired leave the schedule, and everything the channel airs from the end of the
 * break onwards moves back by the time saved. That is the whole difference between skipping a break and
 * pausing the channel: the picture has to run *ahead* of the guide rather than wait for the wall clock,
 * because a piece is produced at the rate it plays - jump the cursor over a three-minute break and leave
 * the schedule where it was, and the broadcaster's own `ahead` guard stops encoding until the wall clock
 * catches up, which every viewer sees as a stall as long as the break they skipped.
 *
 * One transaction, and both halves of it: a shift that landed without its delete would overlap two
 * pieces, and a delete without its shift would leave a hole where the break used to be.
 */
export function skipBreak(db, channelId, t = Date.now() / 1000) {
  const br = breakAt(db, channelId, t);
  if (!br) return { skipped: false };
  const seconds = br.end - t;
  if (seconds < 1) return { skipped: false }; // the break is over; cutting it would be a cut of nothing
  tx(db, () => {
    // this break only: a later break starts at or after `br.end`, so it is shifted below, never deleted
    db.prepare("DELETE FROM blocks WHERE channel_id=? AND kind='ad' AND end>? AND start<?").run(channelId, t, br.end);
    db.prepare('UPDATE blocks SET start=start-?, end=end-? WHERE channel_id=? AND start>=?').run(seconds, seconds, channelId, br.end);
    // the programme on air keeps the start it already aired from and loses the skipped seconds from its end,
    // once - the second statement would otherwise shift it a second time
    db.prepare('UPDATE programmes SET end=end-? WHERE channel_id=? AND start<=? AND end>?').run(seconds, channelId, t, t);
    db.prepare('UPDATE programmes SET start=start-?, end=end-? WHERE channel_id=? AND start>=?').run(seconds, seconds, channelId, br.end);
  });
  return { skipped: true, seconds };
}

/**
 * Cut a rotation channel to its next track (src/skip.js's Next song button).
 *
 * The track on air is shortened to `t`, and everything the channel airs from its old end onwards moves
 * back by the seconds saved - the same shift `skipBreak` performs. It refuses on a channel that is not
 * a music or radio rotation, when no content is on air, and when under two seconds of the track are
 * left, so a press at the very end cannot skip a track nobody saw.
 */
export function nextTrack(db, channelId, t = Date.now() / 1000) {
  const ch = db.prepare('SELECT kind FROM channels WHERE id=?').get(channelId);
  if (!ch) return { skipped: false, why: 'no such channel' };
  if (ch.kind !== 'music' && ch.kind !== 'radio') return { skipped: false, why: 'not a rotation channel' };
  const block = db.prepare("SELECT id, start, end FROM blocks WHERE channel_id=? AND kind='content' AND start<=? AND end>? ORDER BY start DESC LIMIT 1")
    .get(channelId, t, t);
  if (!block) return { skipped: false, why: 'no content on air' };
  const seconds = block.end - t;
  if (seconds < 2) return { skipped: false, why: 'this track is already ending' };
  tx(db, () => {
    db.prepare('UPDATE blocks SET end=? WHERE id=?').run(t, block.id);
    db.prepare('UPDATE blocks SET start=start-?, end=end-? WHERE channel_id=? AND start>=?').run(seconds, seconds, channelId, block.end);
    db.prepare('UPDATE programmes SET end=end-? WHERE channel_id=? AND start<=? AND end>?').run(seconds, channelId, t, t);
    db.prepare('UPDATE programmes SET start=start-?, end=end-? WHERE channel_id=? AND start>=?').run(seconds, seconds, channelId, block.end);
  });
  return { skipped: true, seconds };
}

/**
 * When each show on a channel last aired - the whole of the fairness rule, read out of the schedule
 * rather than kept beside it.
 *
 * `programmes` is the retained window and nothing more: `prune` drops what ended over three hours
 * ago, so a show with no row is one that has not aired in this window or the one before it, and
 * `byKey` puts those first. A pick writes the row the next pick reads, which is why a cold pass works
 * through the channel's shows once each before repeating any, and why the window after it opens with
 * whatever the last one never reached. Nothing is stored to remember a position, so a restart carries
 * on with the cycle instead of starting it again.
 *
 * No `LIMIT`: `makePicker` caps its own history at 400 rows for episode order, which is right for a
 * position and wrong for this - a film channel's window is made of old films, and the four-hundredth
 * oldest is still a film that aired.
 *
 * `byItem` keys by item instead of by show, for a film channel, where every film has the same (no)
 * show and the bag has to be over the films themselves.
 */
export function dueOrder(db, ch, byItem = false) {
  const key = byItem ? 'i.id' : 'COALESCE(i.show_id, 0)'; // one of two, never a value
  const aired = new Map();
  const rows = db.prepare(`SELECT ${key} AS k, MAX(p.start) AS at FROM programmes p
      JOIN items i ON i.id=p.item_id WHERE p.channel_id=? GROUP BY k`).all(ch.id);
  for (const r of rows) aired.set(Number(r.k), Number(r.at));
  return aired;
}

/**
 * What a channel may air next out of `pool`: everything with no airing in the window first, then the
 * ones that aired longest ago, `band` of them wide.
 *
 * The first half is the promise - a show that has not aired goes before one that has, so a channel
 * whose shows fit its window airs all of them before it repeats any. The second half is what keeps a
 * channel bigger than its window from starving: the oldest band still leaves `pickWeighted` a choice,
 * so the daypart weights decide the hour, and it is never the same answer for long because every pick
 * moves one of the band to the back.
 */
function byKey(pool, aired, total, keyOf = (x) => x.id) {
  const open = pool.filter((x) => !aired.has(keyOf(x)));
  if (open.length) return open;
  const band = Math.max(3, Math.ceil(total / 8));
  const oldest = pool.slice().sort((a, b) => aired.get(keyOf(a)) - aired.get(keyOf(b)));
  return oldest.slice(0, Math.min(band, oldest.length));
}

/**
 * How far behind its window a channel is: the shows it holds, and how many of them have no airing in
 * the window it has planned. `channel_items` says what the channel has, the scheduled rows say what
 * has had a turn, and the difference is the number a person can watch fall.
 *
 * Grouped by channel rather than asked per channel, because Setup > Channels asks once for every row
 * in its table. A channel with nothing to air answers nothing at all - `0 of 0` would read as a
 * rotation that is keeping up.
 */
export function coverageOf(db) {
  const held = new Map();
  for (const r of db.prepare(`SELECT ci.channel_id AS id, COUNT(DISTINCT COALESCE(i.show_id, 0)) AS n
      FROM channel_items ci JOIN items i ON i.id=ci.item_id GROUP BY ci.channel_id`).all()) {
    held.set(Number(r.id), Number(r.n));
  }
  const aired = new Map();
  for (const r of db.prepare(`SELECT p.channel_id AS id, COUNT(DISTINCT COALESCE(i.show_id, 0)) AS n
      FROM programmes p JOIN items i ON i.id=p.item_id GROUP BY p.channel_id`).all()) {
    aired.set(Number(r.id), Number(r.n));
  }
  const behind = new Map();
  for (const [id, shows] of held) {
    if (shows > 0) behind.set(id, { shows, waiting: Math.max(0, shows - (aired.get(id) ?? 0)) });
  }
  return behind;
}
