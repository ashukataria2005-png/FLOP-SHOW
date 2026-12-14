import { ContentItem } from '../types/content';

const INDIAN_LANGUAGES = new Set([
  'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'or', 'as', 'ur',
  'hindi', 'telugu', 'tamil', 'malayalam', 'marathi', 'punjabi', 'kannada', 'bengali', 'gujarati',
]);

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
  /\b(soap|soap opera|daily soap|tv serial|serial|indian tv|classic serial|natak|doordarshan|episodic daily|telenovela)\b/i;

const SERIAL_NETWORK_OR_SHOW_PATTERN =
  /\b(star plus|starplus|zee tv|zeetv|colors tv|colorstv|sony tv|sonytv|sony sab|sab tv|sabtv|dangal tv|star bharat|life ok|sahara one|dd national|doordarshan|anupamaa|yeh rishta|yeh rishta kya kehlata hai|taarak mehta|tarak mehta|kumkum bhagya|kundali bhagya|balika vadhu|naagin|cid|crime patrol|bigg boss|kapil sharma|comedy nights with kapil|kaun banega crorepati|kbc|kyunki saas|kahaani ghar|kasautii|diya aur baati|saath nibhaana|ye hai mohabbatein|bhabiji ghar par|iss pyaar ko kya naam doon|mahabharat.*star|ramayan.*sagar|shaktimaan|hum paanch|khichdi.*serial|sarabhai vs sarabhai)\b/i;

function normalizeText(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9\s&]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isIndianOriginTitle(item: ContentItem): boolean {
  const countries = [
    ...(Array.isArray(item.originCountries) ? item.originCountries : []),
    ...(Array.isArray(item.extendedDetails?.countries) ? item.extendedDetails.countries : []),
  ]
    .map((c) => String(c || '').trim().toLowerCase())
    .filter(Boolean);

  if (countries.some((c) => c === 'in' || c === 'india')) {
    return true;
  }

  const origLang = (item.originalLanguage || '').trim().toLowerCase();
  const mainLang = (item.language || '').trim().toLowerCase();
  const catLower = (item.categoryLabel || '').trim().toLowerCase();

  return (
    INDIAN_LANGUAGES.has(origLang) ||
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
  if (GENUINE_INDIAN_OTT_WHITELIST.some((safe) => titleNorm.includes(safe))) {
    return false;
  }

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
  if (item.type === 'series' && isIndian) {
    if (
      allTags.some((t) => t.includes('family drama') || t.includes('mythology')) &&
      (SERIAL_NETWORK_OR_SHOW_PATTERN.test(combinedMeta) || /tv|serial|episode|daily/i.test(combinedMeta))
    ) {
      return true;
    }

    const seasonEpSum = Array.isArray(item.seasons)
      ? item.seasons.reduce((acc, s) => acc + (Array.isArray(s.episodes) ? s.episodes.length : 0), 0)
      : 0;
    const totalEpisodes = Math.max(
      Number(item.extendedDetails?.episodeCount || 0) || 0,
      seasonEpSum
    );
    const totalSeasons = Math.max(
      Number(item.extendedDetails?.seasonCount || 0) || 0,
      Number(item.seasonsCount || 0) || 0,
      Array.isArray(item.seasons) ? item.seasons.length : 0
    );

    if (totalEpisodes > 40 || totalSeasons > 3) {
      return true;
    }
  }

  return false;
}

/**
 * Excludes ALL Indian TV serials / daily soaps (regardless of release year) AND
 * pre-2016 classic clutter from Homepage suggestion rails.
 */
export function isExcludedFromHomeRails(item: ContentItem | null | undefined): boolean {
  if (!item) return true;
  if (isIndianTvSerial(item)) return true;
  if ((item.releaseYear || 0) < 2016) return true;
  return false;
}
