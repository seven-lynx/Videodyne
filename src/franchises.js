// Franchises: a brand that is a body of work rather than a genre. The roster here gives `channels.js`
// the numbers to reserve and the names to create, and `scheduler.js` the order a marathon plays in.
// Nothing here touches the database or HTTP: membership is a pure function of a title, a year and a
// studio, and an order is a pure function of the roster.
//
// A pattern is anchored and specific on purpose. `avengers` alone is inside `Scavengers`, `blade` is
// inside `Sling Blade`, and `arrow` is inside `Broken Arrow`; an unanchored word would put a film on a
// marathon it does not belong to, which is worse than leaving one off.

/** A film franchise is a channel at this many films; below it, three films are a shelf, not a channel. */
export const FRANCHISE_MIN_FILMS = 3;

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

const MARVEL_FILMS = [
  /^iron man\b/, /^the incredible hulk\b/, /^captain america\b/, /^thor\b/,
  /^the avengers\b/, /^avengers\b/, /^guardians of the galaxy\b/, /^ant-man\b/,
  /^captain marvel\b/, /^doctor strange\b/, /^spider-man\b/, /^black panther\b/,
  /^black widow\b/, /^eternals\b/, /^shang-chi\b/, /^deadpool\b/, /^the wolverine\b/,
  /^x-men\b/, /^fantastic four\b/, /^blade\b/, /^the punisher\b/, /^venom\b/,
  /^morbius\b/, /^kraven\b/, /^madame web\b/, /^thunderbolts\b/, /^the marvels\b/,
];

// In-universe, not release order: the owner's ruling of 2026-12-12. Anything the list does not name
// (the Fox and Sony titles, which no single timeline holds) sorts after it by year.
const MARVEL_ORDER = [
  /^captain america\b.*first avenger/,
  /^captain marvel\b/,
  /^iron man\b(?! ?[23]\b)/,
  /^iron man 2\b/,
  /^the incredible hulk\b/,
  /^thor\b(?!.*(?:ragnarok|dark world))/,
  /^the avengers\b/,
  /^iron man 3\b/,
  /^thor\b.*dark world/,
  /^captain america\b.*winter soldier/,
  /^guardians of the galaxy\b(?!.*vol)/,
  /^guardians of the galaxy\b.*vol\.? ?2/,
  /^avengers\b.*age of ultron/,
  /^ant-man\b(?!.*wasp)/,
  /^captain america\b.*civil war/,
  /^black widow\b/,
  /^black panther\b(?!.*wakanda)/,
  /^spider-man\b.*homecoming/,
  /^doctor strange\b(?!.*multiverse)/,
  /^thor\b.*ragnarok/,
  /^avengers\b.*infinity war/,
  /^ant-man and the wasp\b(?!.*quantumania)/,
  /^avengers\b.*endgame/,
  /^spider-man\b.*far from home/,
  /^eternals\b/,
  /^shang-chi\b/,
  /^doctor strange\b.*multiverse/,
  /^spider-man\b.*no way home/,
  /^thor\b.*love and thunder/,
  /^black panther\b.*wakanda/,
  /^ant-man and the wasp\b.*quantumania/,
  /^guardians of the galaxy\b.*vol\.? ?3/,
  /^the marvels\b/,
  /^deadpool\b(?!.*wolverine)/,
  /^deadpool 2\b/,
  /^deadpool & wolverine\b/,
];
const MARVEL_SHOWS = [
  /^marvel'?s\b/, /^x-men\b/, /^loki\b/, /^wandavision\b/, /^hawkeye\b/, /^moon knight\b/,
  /^she-hulk\b/, /^secret invasion\b/, /^echo\b/, /^agatha\b/, /^ms\.? marvel\b/,
  /^daredevil\b/, /^jessica jones\b/, /^luke cage\b/, /^iron fist\b/, /^the defenders\b/,
  /^the falcon and the winter soldier\b/, /^agents of s\.?h\.?i\.?e\.?l\.?d\b/,
  /^agent carter\b/, /^inhumans\b/, /^runaways\b/, /^cloak & dagger\b/, /^the gifted\b/,
  /^legion\b/, /^helstrom\b/, /^hit-monkey\b/, /^m\.o\.d\.o\.k\b/, /^what if\b/, /^i am groot\b/,
];

const DC_FILMS = [
  /^batman\b/, /^the batman\b/, /^the dark knight\b/, /^the lego batman\b/,
  /^batman v superman\b/, /^superman\b/, /^man of steel\b/, /^wonder woman\b/,
  /^aquaman\b/, /^the flash\b/, /^green lantern\b/, /^justice league\b/,
  /^suicide squad\b/, /^the suicide squad\b/, /^birds of prey\b/, /^joker\b/,
  /^shazam\b/, /^blue beetle\b/, /^black adam\b/, /^watchmen\b/, /^v for vendetta\b/,
  /^constantine\b/,
];

const DC_SHOWS = [
  /^batman\b/, /^gotham\b/, /^arrow\b/, /^the flash\b/, /^supergirl\b/,
  /^legends of tomorrow\b/, /^titans\b/, /^doom patrol\b/, /^peacemaker\b/,
  /^the penguin\b/, /^pennyworth\b/, /^krypton\b/, /^swamp thing\b/, /^stargirl\b/,
  /^naomi\b/, /^batwoman\b/, /^superman & lois\b/, /^harley quinn\b/, /^watchmen\b/,
  /^preacher\b/, /^sandman\b/, /^izombie\b/, /^lucifer\b/, /^constantine\b/,
  /^human target\b/, /^dmz\b/, /^sweet tooth\b/,
];

const STAR_WARS_FILMS = [/^star wars\b/, /^rogue one\b/, /^solo\b/, /^the mandalorian and grogu\b/];

const STAR_WARS_SHOWS = [
  /^star wars\b/, /^ahsoka\b/, /^andor\b/, /^obi-wan\b/, /^the book of boba fett\b/,
  /^the mandalorian\b/, /^the bad batch\b/, /^rebels\b/, /^resistance\b/, /^the acolyte\b/,
  /^skeleton crew\b/, /^visions\b/, /^tales of the\b/,
];

// Episode order, with the two anthology films where they belong: Solo before Rogue One, and both
// between Revenge of the Sith and A New Hope.
const STAR_WARS_ORDER = [
  /^star wars\b.*episode i\b/, /^star wars\b.*episode ii\b/, /^star wars\b.*episode iii\b/,
  /^solo\b/, /^rogue one\b/,
  /^star wars\b.*episode iv\b/, /^star wars\b.*episode v\b/, /^star wars\b.*episode vi\b/,
  /^star wars\b.*episode vii\b/, /^star wars\b.*episode viii\b/, /^star wars\b.*episode ix\b/,
  /^the mandalorian and grogu\b/,
];

const BOND_FILMS = [
  /^james bond\b/, /^dr\.? no\b/, /^from russia with love\b/, /^goldfinger\b/,
  /^thunderball\b/, /^you only live twice\b/, /^on her majesty'?s secret service\b/,
  /^diamonds are forever\b/, /^live and let die\b/, /^the man with the golden gun\b/,
  /^the spy who loved me\b/, /^moonraker\b/, /^for your eyes only\b/, /^octopussy\b/,
  /^a view to a kill\b/, /^the living daylights\b/, /^licence to kill\b/, /^goldeneye\b/,
  /^tomorrow never dies\b/, /^the world is not enough\b/, /^die another day\b/,
  /^casino royale\b/, /^quantum of solace\b/, /^skyfall\b/, /^spectre\b/, /^no time to die\b/,
];

// The second wave: marathon brands the library can fill. Each set of patterns is anchored the same
// way as the first four, so a brand's word inside a longer title leaves the film off the marathon.

const TRADECRAFT_FILMS = [/^mission:? impossible\b/];
const TRADECRAFT_SHOWS = [/^mission:? impossible\b/];

const PRECINCT_FILMS = [/^lethal weapon\b/];
const PRECINCT_SHOWS = [/^lethal weapon\b/];

const VAULT_FILMS = [/^ocean'?s\b/];
const VAULT_SHOWS = [/^ocean'?s\b/];

const BEHEMOTH_FILMS = [/^jurassic park\b/, /^the lost world:? jurassic park\b/, /^jurassic world\b/];
const BEHEMOTH_SHOWS = [/^jurassic world\b/];

const PARADOX_FILMS = [/^back to the future\b/];
const PARADOX_SHOWS = [/^back to the future\b/];
const PARADOX_ORDER = [
  /^back to the future\b(?!.*(?:part|ii|iii))/,
  /^back to the future\b.*part ii\b/,
  /^back to the future\b.*part iii\b/,
];

const APEX_FILMS = [
  /^planet of the apes\b/, /^beneath the planet of the apes\b/,
  /^escape from the planet of the apes\b/, /^conquest of the planet of the apes\b/,
  /^battle for the planet of the apes\b/, /^rise of the planet of the apes\b/,
  /^dawn of the planet of the apes\b/, /^war for the planet of the apes\b/,
  /^kingdom of the planet of the apes\b/,
];
const APEX_SHOWS = [/^planet of the apes\b/];

const HIVE_FILMS = [/^alien\b/, /^aliens\b/, /^prometheus\b/];
const HIVE_SHOWS = [/^alien\b/];

const CASTLE_ROCK_FILMS = [
  /^carrie\b/, /^the shining\b/, /^salem'?s lot\b/, /^the dead zone\b/, /^cujo\b/,
  /^christine\b/, /^children of the corn\b/, /^firestarter\b/, /^cat'?s eye\b/,
  /^silver bullet\b/, /^stand by me\b/, /^maximum overdrive\b/, /^creepshow\b/,
  /^pet sematary\b/, /^it$/, /^it chapter (?:one|two)\b/, /^misery\b/,
  /^needful things\b/, /^the dark half\b/, /^the shawshank redemption\b/,
  /^the green mile\b/, /^dolores claiborne\b/, /^apt pupil\b/, /^the mist\b/,
  /^1408\b/, /^the dark tower\b/, /^doctor sleep\b/, /^in the tall grass\b/,
  /^the boogeyman\b/,
];
const CASTLE_ROCK_SHOWS = [
  /^castle rock\b/, /^the stand\b/, /^salem'?s lot\b/, /^the shining\b/,
  /^the dead zone\b/, /^under the dome\b/, /^the outsider\b/, /^mr\.? mercedes\b/,
  /^11\.?22\.?63\b/, /^lisey'?s story\b/, /^the mist\b/, /^the tommyknockers\b/,
  /^nightmares? & dreamscapes\b/, /^golden years\b/, /^storm of the century\b/,
  /^it$/,
];

const TREASURE_FILMS = [/^indiana jones\b/, /^raiders of the lost ark\b/];
const TREASURE_SHOWS = [/^indiana jones\b/, /^the young indiana jones\b/];

const OUTBREAK_FILMS = [/^resident evil\b/];
const OUTBREAK_SHOWS = [/^resident evil\b/];

const MACHINE_FILMS = [/^the terminator\b/, /^terminator\b/];
const MACHINE_SHOWS = [/^terminator\b/];

const PIXAR_FILMS = [
  /^toy story\b/, /^a bug'?s life\b/, /^monsters,? inc\b/, /^monsters university\b/,
  /^finding nemo\b/, /^finding dory\b/, /^the incredibles\b/, /^cars\b/,
  /^ratatouille\b/, /^wall-?e\b/, /^up$/, /^brave$/, /^inside out\b/,
  /^the good dinosaur\b/, /^coco$/, /^onward$/, /^soul$/, /^luca$/, /^turning red$/,
  /^lightyear$/, /^elemental$/, /^elio$/,
];
const PIXAR_SHOWS = [
  /^dug days\b/, /^cars on the road\b/, /^monsters at work\b/, /^win or lose\b/,
  /^toy story treats\b/, /^pixar in real life\b/,
];
export const FRANCHISES = [
  {
    id: 'marvel', brand: 'Marvel', tv: 197, film: 397,
    channels: [{ kind: 'tv', name: 'Marvel' }, { kind: 'movie', name: 'Marvel Multiverse' }],
    films: MARVEL_FILMS, shows: MARVEL_SHOWS, studios: ['marvel studios'],
    exclude: [/^sling blade\b/, /^blade runner\b/], order: MARVEL_ORDER,
  },
  {
    id: 'dc', brand: 'DC', tv: 200, film: 400,
    channels: [{ kind: 'tv', name: 'DC' }, { kind: 'movie', name: 'DC Universe' }],
    films: DC_FILMS, shows: DC_SHOWS,
    // 2000 AD, not DC, and a thriller whose title carries `arrow`
    exclude: [/^(judge )?dredd\b/, /^broken arrow\b/],
  },
  {
    id: 'star-wars', brand: 'Star Wars', tv: 203, film: 403,
    channels: [{ kind: 'tv', name: 'Star Wars' }, { kind: 'movie', name: 'Star Wars Saga' }],
    films: STAR_WARS_FILMS, shows: STAR_WARS_SHOWS, order: STAR_WARS_ORDER,
  },
  {
    id: 'bond', brand: 'Bond', film: 406,
    channels: [{ kind: 'movie', name: 'Bond' }],
    films: BOND_FILMS, studios: ['eon productions'],
    // the 1967 spoof shares the title and belongs to no Bond series
    exclude: [{ re: /^casino royale\b/, year: 1967 }],
  },
  {
    id: 'tradecraft', brand: 'Tradecraft', tv: 206, film: 409,
    channels: [{ kind: 'tv', name: 'Tradecraft' }, { kind: 'movie', name: 'Tradecraft Ops' }],
    films: TRADECRAFT_FILMS, shows: TRADECRAFT_SHOWS,
  },
  {
    id: 'precinct', brand: 'Precinct', tv: 209, film: 412,
    channels: [{ kind: 'tv', name: 'Precinct' }, { kind: 'movie', name: 'Precinct Lineup' }],
    films: PRECINCT_FILMS, shows: PRECINCT_SHOWS,
  },
  {
    id: 'vault', brand: 'Vault', tv: 212, film: 415,
    channels: [{ kind: 'tv', name: 'Vault' }, { kind: 'movie', name: 'Vault Heist' }],
    films: VAULT_FILMS, shows: VAULT_SHOWS,
  },
  {
    id: 'behemoth', brand: 'Behemoth', tv: 215, film: 418,
    channels: [{ kind: 'tv', name: 'Behemoth' }, { kind: 'movie', name: 'Behemoth Colossus' }],
    films: BEHEMOTH_FILMS, shows: BEHEMOTH_SHOWS,
  },
  {
    id: 'paradox', brand: 'Paradox', tv: 218, film: 421,
    channels: [{ kind: 'tv', name: 'Paradox' }, { kind: 'movie', name: 'Paradox Loop' }],
    films: PARADOX_FILMS, shows: PARADOX_SHOWS, order: PARADOX_ORDER,
  },
  {
    id: 'apex', brand: 'Apex', tv: 221, film: 424,
    channels: [{ kind: 'tv', name: 'Apex' }, { kind: 'movie', name: 'Apex Dominion' }],
    films: APEX_FILMS, shows: APEX_SHOWS,
  },
  {
    id: 'hive', brand: 'Hive', tv: 224, film: 427,
    channels: [{ kind: 'tv', name: 'Hive' }, { kind: 'movie', name: 'Hive Brood' }],
    films: HIVE_FILMS, shows: HIVE_SHOWS,
    // `Alien Nation` has the word and belongs to no Alien film
    exclude: [/^alien nation\b/, /^alien autopsy\b/],
  },
  {
    id: 'castle-rock', brand: 'Castle Rock', tv: 227, film: 430,
    channels: [{ kind: 'tv', name: 'Castle Rock' }, { kind: 'movie', name: 'Castle Rock Night' }],
    films: CASTLE_ROCK_FILMS, shows: CASTLE_ROCK_SHOWS,
  },
  {
    id: 'treasure', brand: 'Treasure', tv: 230, film: 433,
    channels: [{ kind: 'tv', name: 'Treasure' }, { kind: 'movie', name: 'Treasure Quest' }],
    films: TREASURE_FILMS, shows: TREASURE_SHOWS,
  },
  {
    id: 'outbreak', brand: 'Outbreak', tv: 233, film: 436,
    channels: [{ kind: 'tv', name: 'Outbreak' }, { kind: 'movie', name: 'Outbreak Isolation' }],
    films: OUTBREAK_FILMS, shows: OUTBREAK_SHOWS,
  },
  {
    id: 'machine', brand: 'Machine', tv: 236, film: 439,
    channels: [{ kind: 'tv', name: 'Machine' }, { kind: 'movie', name: 'Machine Uprising' }],
    films: MACHINE_FILMS, shows: MACHINE_SHOWS,
  },
  {
    id: 'pixar', brand: 'Pixar', tv: 239, film: 442,
    channels: [{ kind: 'tv', name: 'Pixar' }, { kind: 'movie', name: 'Pixar Films' }],
    films: PIXAR_FILMS, shows: PIXAR_SHOWS, studios: ['pixar animation studios', 'pixar'],
  },
];
const byId = new Map(FRANCHISES.map((f) => [f.id, f]));

/** Is this a channel key a franchise owns? `franchise:<id>:<tv|movie>`. */
export function isFranchiseKey(key) {
  return /^franchise:[a-z0-9-]+:(?:tv|movie)$/.test(String(key || ''));
}

/** The index a title holds in an order list, or the end of the queue when no pattern names it. */
function rank(list, title) {
  const t = norm(title);
  const i = (list || []).findIndex((re) => re.test(t));
  return i < 0 ? Number.MAX_SAFE_INTEGER : i;
}

/**
 * Does this unit belong to the franchise? A unit is `{ kind, title, year, studios }`, where `kind` is
 * `tv` or `movie` and `studios` are the normalized names `channels.js` already built. A film joins on
 * a title pattern or a studio; a show joins on a title pattern only, because its NFO studio is the
 * streaming service rather than the production company.
 */
export function matchFranchise(f, unit = {}) {
  const title = norm(unit.title);
  if (!f || !title) return false;
  const year = Number(unit.year) || 0;
  const excluded = (f.exclude || []).some((x) => (x instanceof RegExp
    ? x.test(title)
    : x.re.test(title) && (x.year == null || Number(x.year) === year)));
  if (excluded) return false;
  const tv = unit.kind === 'tv';
  const studios = (unit.studios || []).map(norm);
  if (!tv && (f.studios || []).some((s) => studios.includes(norm(s)))) return true;
  return ((tv ? f.shows : f.films) || []).some((re) => re.test(title));
}

const byFilm = (f) => (a, b) => {
  const ar = rank(f.order, a.title), br = rank(f.order, b.title);
  if (ar !== br) return ar - br;
  const ay = a.year ?? 9999, by = b.year ?? 9999;
  if (ay !== by) return ay - by;
  return String(a.title || '').localeCompare(String(b.title || ''));
};

const byShow = (a, b) => {
  const ay = a.show_year ?? a.year ?? 9999, by = b.show_year ?? b.year ?? 9999;
  if (ay !== by) return ay - by;
  const title = String(a.show_title || a.title || '').localeCompare(String(b.show_title || b.title || ''));
  if (title) return title;
  if ((a.season ?? 0) !== (b.season ?? 0)) return (a.season ?? 0) - (b.season ?? 0);
  if ((a.episode ?? 0) !== (b.episode ?? 0)) return (a.episode ?? 0) - (b.episode ?? 0);
  return String(a.path || '').localeCompare(String(b.path || ''));
};

/**
 * The comparator a franchise channel plays by: the roster's canonical order for a film channel, and
 * release year, then season and episode, for a television one. A key that is not a franchise answers
 * null, and its caller keeps the rotation it had.
 */
export function orderOf(key) {
  const m = /^franchise:([a-z0-9-]+):(tv|movie)$/.exec(String(key || ''));
  const f = m && byId.get(m[1]);
  if (!f) return null;
  return m[2] === 'tv' ? byShow : byFilm(f);
}



