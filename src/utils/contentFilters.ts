import { ContentItem } from '../types/content';

const INDIAN_LANGUAGES = new Set([
  'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'or', 'as', 'bho', 'ur',
  'hindi', 'telugu', 'tamil', 'malayalam', 'marathi', 'punjabi', 'kannada', 'bengali', 'gujarati',
  'odia', 'oriya', 'assamese', 'bhojpuri', 'urdu',
]);

const HINDI_LANGUAGES = new Set(['hi', 'hindi']);

const GENUINE_INDIAN_OTT_WHITELIST = [
  'mirzapur',
  'sacred games',
  'the family man',
  'family man',
  'panchayat',
  'scam 1992',
  'scam 2003',
  'farzi',
  'paatal lok',
  'patal lok',
  'asur',
  'special ops',
  'kota factory',
  'gullak',
  'delhi crime',
  'aashram',
  'ashram',
  'made in heaven',
  'rocket boys',
  'aspirants',
  'breathe',
  'heeramandi',
  'heera mandi',
  'kaala paani',
  'kohrra',
  'rana naidu',
  'the night manager',
  'night manager',
  'aarya',
  'arya',
  'tandav',
  'criminal justice',
  'undekhi',
  'jamtara',
  'khakee',
  'guns & gulaabs',
  'the railway men',
  'railway men',
  'mumbai diaries',
  'bandish bandits',
  'hostel daze',
  'tvf pitchers',
  'pitchers',
  'permanent roommates',
  'tripling',
  'flames',
  'yeh meri family',
  'apharan',
  'bhaukaal',
  'rangbaaz',
  'bard of blood',
  'betaal',
  'ghoul',
  'typewriter',
  'leila',
  'she',
  'jamnapaar',
  'maamla legal hai',
  'dupahiya',
  'black warrant',
  'ic 814',
  'tribhuvan mishra',
  'killer soup',
  'suzhal',
  'vadhandhi',
  'dhootha',
  'inspector rishi',
  'poacher',
  'karma calling',
  'showtime',
  'lootere',
  'sultan of delhi',
  'bambai meri jaan',
  'morey piya',
];

const SERIAL_GENRE_OR_TAG_PATTERN =
  /\b(soap|soap opera|daily soap|tv serial|serial|indian tv|classic serial|natak|doordarshan|episodic daily|telenovela|reality|reality tv|talk|talk show|news)\b/i;

const SERIAL_NETWORK_OR_SHOW_PATTERN =
  /\b(star plus|starplus|zee tv|zeetv|colors tv|colorstv|sony tv|sonytv|sony sab|sab tv|sabtv|dangal tv|star bharat|life ok|sahara one|dd national|doordarshan|anupamaa|yeh rishta|yeh rishta kya kehlata hai|taarak mehta|tarak mehta|kumkum bhagya|kundali bhagya|balika vadhu|naagin|cid|crime patrol|bigg boss|kapil sharma|comedy nights with kapil|kaun banega crorepati|kbc|kyunki saas|kahaani ghar|kasautii|diya aur baati|saath nibhaana|ye hai mohabbatein|bhabiji ghar par|iss pyaar ko kya naam doon|mahabharat.*star|ramayan.*sagar|shaktimaan|hum paanch|khichdi.*serial|sarabhai vs sarabhai)\b/i;

function normalizeText(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9\s&]/g, ' ').replace(/\s+/g, ' ').trim();
}

function matchesGenuineIndianOttTitle(titleNorm: string): boolean {
  if (!titleNorm) return false;
  return GENUINE_INDIAN_OTT_WHITELIST.some(
    (safe) => titleNorm === safe || titleNorm.startsWith(`${safe} `)
  );
}

export function isHindiLanguageTitle(item: ContentItem | null | undefined): boolean {
  if (!item) return false;
  const origLang = (item.originalLanguage || '').trim().toLowerCase();
  if (origLang) {
    return HINDI_LANGUAGES.has(origLang);
  }
  const mainLang = (item.language || '').trim().toLowerCase();
  return HINDI_LANGUAGES.has(mainLang);
}

export function isIndianOriginTitle(item: ContentItem): boolean {
  const countries = [
    ...(Array.isArray(item.originCountries) ? item.originCountries : []),
    ...(Array.isArray(item.extendedDetails?.countries) ? item.extendedDetails.countries : []),
  ]
    .map((c) => String(c || '').trim().toLowerCase())
    .filter(Boolean);

  const hasIndiaCountry = countries.some((c) => c === 'in' || c === 'india');
  if (hasIndiaCountry) {
    return true;
  }

  const origLang = (item.originalLanguage || '').trim().toLowerCase();
  if (origLang) {
    return INDIAN_LANGUAGES.has(origLang);
  }

  const mainLang = (item.language || '').trim().toLowerCase();
  const catLower = (item.categoryLabel || '').trim().toLowerCase();

  return (
    INDIAN_LANGUAGES.has(mainLang) ||
    catLower.includes('indian') ||
    catLower.includes('bollywood') ||
    catLower.includes('tollywood')
  );
}

/**
 * Returns true if an item is an Indian TV serial / daily soap (any release year).
 * Preserves genuine Indian OTT web series (Mirzapur, Panchayat, Family Man, etc.)
 * and keeps items searchable by name on SearchPage.
 */
export function isIndianTvSerial(item: ContentItem | null | undefined): boolean {
  if (!item) return false;

  const titleNorm = normalizeText(item.title || '');
  const genresLower = (item.genres || []).map((g) => String(g || '').trim().toLowerCase());
  const categoriesLower = (item.categories || []).map((c) => String(c || '').trim().toLowerCase());
  const allTags = [...genresLower, ...categoriesLower];
  const catLabel = String(item.categoryLabel || '');
  const studios = Array.isArray(item.extendedDetails?.studios)
    ? item.extendedDetails.studios.join(' ')
    : '';
  const combinedMeta = `${item.title || ''} ${catLabel} ${item.tagline || ''} ${item.description || ''} ${studios}`;

  if (
    allTags.some((t) => SERIAL_GENRE_OR_TAG_PATTERN.test(t) || t === 'soap' || t === 'serial') ||
    SERIAL_GENRE_OR_TAG_PATTERN.test(catLabel)
  ) {
    return true;
  }

  if (SERIAL_NETWORK_OR_SHOW_PATTERN.test(combinedMeta)) {
    return true;
  }

  // Indian TV / series checks beyond tags/networks
  const isIndian = isIndianOriginTitle(item);
  const seasonEpSum = Array.isArray(item.seasons)
    ? item.seasons.reduce((acc, s) => acc + (Array.isArray(s.episodes) ? s.episodes.length : 0), 0)
    : 0;
  const totalEpisodes = Math.max(
    Number(item.extendedDetails?.episodeCount || 0) || 0,
    Number(item.episodesCount || 0) || 0,
    seasonEpSum
  );

  if (item.type === 'series' && isIndian) {
    if (totalEpisodes > 60 || /\bcolors\b/i.test(studios)) {
      return true;
    }
  }

  if (matchesGenuineIndianOttTitle(titleNorm)) {
    return false;
  }

  if (item.type === 'series' && isIndian) {
    const hasFamilyDailyPattern =
      allTags.some((t) => t === 'family' || t.includes('family drama') || t.includes('mythology')) &&
      (totalEpisodes > 45 || ((item.releaseYear || 0) > 0 && (item.releaseYear || 0) < 2020) || /tv|serial|episode|daily|star|zee|colors|sony|sab/i.test(combinedMeta));

    if (hasFamilyDailyPattern || totalEpisodes > 60 || ((item.releaseYear || 0) > 0 && (item.releaseYear || 0) < 2020)) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether a catalog item is eligible for Home Page feeds, Hero/Spotlights,
 * Top 10, Trending, and automated Suggestions ("More Like This").
 * Does NOT affect explicit keyword search or direct detail/watch links.
 */
export function isAllowedInHomeAndSuggestions(
  item: ContentItem | null | undefined,
  options: { minInternationalYear?: number } = {}
): boolean {
  if (!item) return false;
  if (isIndianTvSerial(item)) return false;

  const genresLower = (item.genres || []).map((g) => String(g || '').trim().toLowerCase());
  const categoriesLower = (item.categories || []).map((c) => String(c || '').trim().toLowerCase());
  if (
    [...genresLower, ...categoriesLower].some((tag) =>
      /\b(soap|reality|talk|news)\b/i.test(tag)
    )
  ) {
    return false;
  }

  if (isIndianOriginTitle(item)) {
    if (matchesGenuineIndianOttTitle(normalizeText(item.title || ''))) {
      return true;
    }
    return isHindiLanguageTitle(item) && (item.releaseYear || 0) >= 2020;
  }

  if (typeof options.minInternationalYear === 'number') {
    return (item.releaseYear || 0) >= options.minInternationalYear;
  }

  return true;
}

/**
 * Excludes ALL TV serials / daily soaps (Soap/Reality/Talk/News),
 * all non-Hindi Indian regional titles & pre-2020 Indian titles,
 * and pre-2016 clutter from Homepage suggestion rails.
 */
export function isExcludedFromHomeRails(item: ContentItem | null | undefined): boolean {
  return !isAllowedInHomeAndSuggestions(item, { minInternationalYear: 2016 });
}

const STANDARD_GENRE_MAP: Record<string, string[]> = {
  genre_action: ['action'],
  action: ['action'],
  genre_comedy: ['comedy'],
  comedy: ['comedy'],
  genre_thriller: ['thriller'],
  thriller: ['thriller'],
  genre_crime: ['crime'],
  crime: ['crime'],
  genre_drama: ['drama'],
  drama: ['drama'],
  genre_scifi: ['sci-fi', 'science fiction', 'sci fi'],
  'sci-fi': ['sci-fi', 'science fiction', 'sci fi'],
  'science fiction': ['sci-fi', 'science fiction', 'sci fi'],
  genre_romance: ['romance'],
  romance: ['romance'],
  genre_horror: ['horror'],
  horror: ['horror'],
  genre_fantasy: ['fantasy', 'adventure'],
  fantasy: ['fantasy', 'adventure'],
  genre_mystery: ['mystery'],
  mystery: ['mystery'],
};

const BRAND_ROW_ALIASES: Array<{ keys: string[]; aliases: string[]; exactTokens?: string[]; matchTitle?: boolean }> = [
  {
    keys: ['collection_hbo', 'hbo', 'hbo collection', 'hbo max', 'max'],
    aliases: ['hbo', 'hbo max', 'home box office', 'hbo originals', 'hbo original'],
    exactTokens: ['max'],
  },
  {
    keys: ['collection_marvel', 'marvel', 'marvel universe collection', 'marvel studios', 'mcu'],
    aliases: ['marvel', 'marvel studios', 'marvel entertainment', 'marvel television', 'mcu'],
  },
  {
    keys: ['collection_dc', 'dc', 'dc universe collection', 'dc studios', 'dc comics'],
    aliases: ['dc', 'dc studios', 'dc entertainment', 'dc comics', 'dc universe'],
  },
  {
    keys: ['collection_warner', 'warner bros', 'warner bros.', 'warner bros. collection'],
    aliases: ['warner bros.', 'warner bros', 'warner brothers', 'warner bros. pictures', 'new line cinema', 'wb'],
  },
  {
    keys: ['collection_universal', 'universal', 'universal pictures', 'universal pictures collection'],
    aliases: ['universal pictures', 'universal studios', 'universal television', 'universal'],
  },
  {
    keys: ['collection_sony', 'sony', 'sony pictures', 'sony pictures collection'],
    aliases: ['sony pictures', 'sony pictures television', 'columbia pictures', 'tristar pictures', 'tristar', 'sony'],
  },
  {
    keys: ['collection_paramount', 'paramount', 'paramount+', 'paramount plus', 'paramount pictures', 'paramount pictures collection'],
    aliases: ['paramount pictures', 'paramount+', 'paramount plus', 'paramount network', 'paramount television', '101 studios', 'mtv entertainment studios', 'cbs studios', 'paramount'],
  },
  {
    keys: ['collection_disney', 'disney', 'disney collection', 'disney+', 'disney plus', 'hotstar'],
    aliases: ['disney', 'disney+', 'disney plus', 'disney+ hotstar', 'hotstar', 'walt disney', 'walt disney pictures', 'pixar', '20th century studios'],
  },
  {
    keys: ['collection_spiderman', 'spider-man', 'spiderman', 'spider-man collection'],
    aliases: ['spider-man', 'spider man', 'spiderman'],
    matchTitle: true,
  },
  {
    keys: ['netflix'],
    aliases: ['netflix'],
  },
  {
    keys: ['amazon prime', 'prime video', 'amazon', 'prime'],
    aliases: ['amazon prime', 'amazon prime video', 'prime video', 'amazon studios', 'amazon mgm studios', 'amazon'],
  },
  {
    keys: ['apple tv+', 'apple tv', 'apple'],
    aliases: ['apple tv+', 'apple tv', 'apple original films', 'apple studios'],
  },
  {
    keys: ['sonyliv', 'sony liv'],
    aliases: ['sonyliv', 'sony liv'],
  },
  {
    keys: ['zee5'],
    aliases: ['zee5', 'zee studios'],
  },
  {
    keys: ['jiocinema', 'jio cinema'],
    aliases: ['jiocinema', 'jio cinema', 'jio studios', 'viacom18'],
  },
  {
    keys: ['mx player'],
    aliases: ['mx player', 'mxplayer'],
  },
  {
    keys: ['a24'],
    aliases: ['a24'],
  },
];

export function isBrandOrNetworkRowKey(rowKeyOrLabel: string): boolean {
  const key = (rowKeyOrLabel || '').trim().toLowerCase();
  if (!key) return false;
  if (key.startsWith('collection_')) return true;
  return BRAND_ROW_ALIASES.some((entry) => entry.keys.includes(key));
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectBrandMetadataStrings(item: ContentItem): string[] {
  const bucket: string[] = [];
  const pushArr = (arr?: unknown) => {
    if (!Array.isArray(arr)) return;
    for (const v of arr) {
      if (typeof v === 'string' && v.trim()) bucket.push(v.trim());
    }
  };
  const pushScalar = (val?: unknown) => {
    if (typeof val === 'string' && val.trim()) {
      for (const part of val.split(/[•|,;/]+/)) {
        const clean = part.trim();
        if (clean) bucket.push(clean);
      }
      bucket.push(val.trim());
    }
  };

  pushArr(item.genres);
  pushArr(item.categories);
  pushArr(item.tags);
  pushArr(item.collections);
  pushArr(item.networks);
  pushArr(item.studios);
  pushArr(item.productionCompanies);
  pushArr(item.extendedDetails?.studios);
  pushScalar(item.network);
  pushScalar(item.studio);
  pushScalar(item.platform);
  pushScalar(item.ottPlatform);
  pushScalar(item.categoryLabel);

  return Array.from(new Set(bucket));
}

const FLAGSHIP_COLLECTION_TITLES: Record<string, string[]> = {
  collection_hbo: [
    'game of thrones', 'house of the dragon', 'the last of us', 'chernobyl',
    'succession', 'true detective', 'euphoria', 'the white lotus', 'westworld',
    'band of brothers', 'the sopranos', 'the wire', 'the penguin', 'peacemaker',
    'silicon valley', 'barry', 'the leftovers', 'boardwalk empire', 'watchmen',
    'mare of easttown', 'big little lies', 'the pacific', 'curb your enthusiasm',
    'rome', 'deadwood', 'six feet under',
  ],
  collection_paramount: [
    'yellowstone', '1883', '1923', 'tulsa king', 'mayor of kingstown',
    'lioness', 'special ops: lioness', 'halo', 'from', 'star trek: strange new worlds',
    'landman', 'mobland', 'dexter', 'yellowjackets', 'south park', 'evil',
    'seal team', 'lawmen: bass reeves', 'billy the kid', 'top gun: maverick',
    'mission: impossible', 'a quiet place', 'interstellar', 'the godfather',
  ],
};

export function getFlagshipNetworkPriority(item: ContentItem | null | undefined, rowKeyOrLabel: string): number {
  if (!item?.title) return -1;
  const cleanTitle = item.title.trim().toLowerCase();
  const key = (rowKeyOrLabel || '').trim().toLowerCase();
  const normalizedKey =
    key === 'hbo' || key === 'hbo max' || key === 'max' ? 'collection_hbo'
    : key === 'paramount' || key === 'paramount+' || key === 'paramount plus' || key === 'paramount pictures' ? 'collection_paramount'
    : key;
  const list = FLAGSHIP_COLLECTION_TITLES[normalizedKey];
  if (!list) return -1;
  const idx = list.findIndex((t) => cleanTitle === t || (t.length >= 5 && cleanTitle.includes(t)));
  return idx >= 0 ? list.length - idx : -1;
}

/**
 * Unified multi-field category, genre, network, studio & collection matcher shared
 * across DiscoverPage rails and Admin "Rows & Shuffles" preview/picker.
 */
export function matchesCategoryOrNetworkRow(
  item: ContentItem | null | undefined,
  rowKeyOrLabel: string
): boolean {
  if (!isAllowedInHomeAndSuggestions(item) || !item) return false;

  const key = (rowKeyOrLabel || '').trim().toLowerCase();
  if (!key || key === 'trending' || key === 'top10' || key === 'hero') return true;

  if (getFlagshipNetworkPriority(item, key) >= 0) return true;

  // Standard genre rows preserve standard genres matching behavior
  const genreTargets = STANDARD_GENRE_MAP[key];
  if (genreTargets) {
    return (
      Array.isArray(item.genres) &&
      item.genres.some((g) => genreTargets.includes(String(g || '').trim().toLowerCase()))
    );
  }

  // System curated rows
  if (key === 'latest_indian_series') {
    return item.type === 'series' && isIndianOriginTitle(item);
  }
  if (key === 'latest_indian_movies' || key === 'desi_indian') {
    return isIndianOriginTitle(item);
  }
  if (key === 'world_cinema') {
    const lang = (item.language || '').trim().toLowerCase();
    return !isIndianOriginTitle(item) && lang !== 'english' && lang !== '';
  }
  if (key === 'free') {
    return Boolean(item.isFree || item.price === 0);
  }
  if (key === 'new_releases') {
    return (item.releaseYear || 0) >= 2024;
  }
  if (key === 'movies_all') {
    return item.type === 'movie';
  }
  if (key === 'series_all') {
    return item.type === 'series';
  }
  if (key === 'top_rated') {
    return typeof item.rating === 'number' && item.rating >= 7.8;
  }

  // Brand / network / studio / special collections
  const fields = collectBrandMetadataStrings(item);
  const fieldsLower = fields.map((f) => f.toLowerCase());
  const brandDef = BRAND_ROW_ALIASES.find((b) => b.keys.includes(key));

  if (key === 'korean' || key === 'k-drama' || key === 'kdrama') {
    const lang = (item.originalLanguage || item.language || '').toLowerCase();
    const countries = [...(item.originCountries || []), ...(item.extendedDetails?.countries || [])].map((c) => c.toLowerCase());
    return lang === 'ko' || lang.includes('korean') || countries.some((c) => c === 'kr' || c.includes('korea')) || fieldsLower.some((f) => f.includes('korean') || f.includes('k-drama'));
  }
  if (key === 'anime') {
    return fieldsLower.some((f) => f === 'anime' || f.includes('anime'));
  }
  if (key === 'award winners' || key === 'critically acclaimed') {
    return (typeof item.rating === 'number' && item.rating >= 8.2) || fieldsLower.some((f) => f.includes('award') || f.includes('acclaimed'));
  }
  if (key === 'blockbusters') {
    return Boolean(item.isFeatured || (typeof item.rating === 'number' && item.rating >= 8.0)) || fieldsLower.some((f) => f.includes('blockbuster'));
  }

  const aliases = brandDef?.aliases || [key.replace(/^collection_/, '').replace(/[_-]+/g, ' ').trim()];
  const exactTokens = brandDef?.exactTokens || [];

  for (const field of fieldsLower) {
    for (const exact of exactTokens) {
      if (field === exact) return true;
    }
    for (const alias of aliases) {
      if (field === alias) return true;
      const rx = new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias)}([^a-z0-9]|$)`, 'i');
      if (rx.test(field)) {
        // Guard "Sony Pictures" vs "SonyLIV"
        if (key === 'collection_sony' && field.includes('sonyliv')) continue;
        return true;
      }
    }
  }

  if (brandDef?.matchTitle && item.title) {
    const titleLower = item.title.toLowerCase();
    if (aliases.some((alias) => titleLower.includes(alias))) {
      return true;
    }
  }

  return false;
}
