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
];

const SERIAL_GENRE_OR_TAG_PATTERN =
  /\b(soap|soap opera|daily soap|tv serial|serial|indian tv|classic serial|natak|doordarshan|episodic daily|telenovela|reality|reality tv|talk|talk show|news)\b/i;

const SERIAL_NETWORK_OR_SHOW_PATTERN =
  /\b(star plus|starplus|zee tv|zeetv|colors tv|colorstv|sony tv|sonytv|sony sab|sab tv|sabtv|dangal tv|star bharat|life ok|sahara one|dd national|doordarshan|anupamaa|yeh rishta|yeh rishta kya kehlata hai|taarak mehta|tarak mehta|kumkum bhagya|kundali bhagya|balika vadhu|naagin|cid|crime patrol|bigg boss|kapil sharma|comedy nights with kapil|kaun banega crorepati|kbc|kyunki saas|kahaani ghar|kasautii|diya aur baati|saath nibhaana|ye hai mohabbatein|bhabiji ghar par|iss pyaar ko kya naam doon|mahabharat.*star|ramayan.*sagar|shaktimaan|hum paanch|khichdi.*serial|sarabhai vs sarabhai)\b/i;

function matchesGenuineIndianOttTitle(titleNorm: string): boolean {
  if (!titleNorm) return false;
  return GENUINE_INDIAN_OTT_WHITELIST.some(
    (safe) => titleNorm === safe || titleNorm.startsWith(`${safe} `)
  );
}

export const SQL_EXCLUDE_INDIAN_TV_SERIAL = `
  LOWER(COALESCE(category_label, '')) NOT LIKE '%soap%'
  AND LOWER(COALESCE(category_label, '')) NOT LIKE '%serial%'
  AND LOWER(COALESCE(category_label, '')) NOT LIKE '%doordarshan%'
  AND NOT EXISTS (
    SELECT 1 FROM content_genres cg
    JOIN genres g ON cg.genre_id = g.id
    WHERE cg.content_id = content.id
      AND (
        LOWER(g.name) LIKE '%soap%'
        OR LOWER(g.name) LIKE '%serial%'
        OR LOWER(g.name) LIKE '%indian tv%'
        OR LOWER(g.name) LIKE '%daily soap%'
        OR LOWER(g.name) LIKE '%natak%'
      )
  )
`;

export interface SerialFilterCandidateRow {
  id: string;
  title?: string | null;
  type?: string | null;
  description?: string | null;
  tagline?: string | null;
  category_label?: string | null;
  language?: string | null;
  original_language?: string | null;
  origin_countries?: string | string[] | null;
  release_year?: number | null;
  extra_json?: string | null;
  genres?: string[];
  season_count?: number | null;
  episode_count?: number | null;
}

function normalizeText(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9\s&]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isIndianTvSerialRecord(row: SerialFilterCandidateRow): boolean {
  const titleNorm = normalizeText(row.title || '');

  let extra: Record<string, unknown> | null = null;
  if (typeof row.extra_json === 'string' && row.extra_json.trim().startsWith('{')) {
    try {
      extra = JSON.parse(row.extra_json) as Record<string, unknown>;
    } catch {
      extra = null;
    }
  }

  const extraStudios = Array.isArray(extra?.studios) ? extra.studios.join(' ') : '';
  const catLabel = String(row.category_label || '');
  const genresList = Array.isArray(row.genres)
    ? row.genres.map((g) => String(g || '').toLowerCase())
    : Array.isArray(extra?.genres)
      ? extra.genres.map((g) => String(g || '').toLowerCase())
      : [];

  if (
    genresList.some((g) => SERIAL_GENRE_OR_TAG_PATTERN.test(g) || g === 'soap' || g === 'serial') ||
    SERIAL_GENRE_OR_TAG_PATTERN.test(catLabel)
  ) {
    return true;
  }

  const combinedText = `${row.title || ''} ${catLabel} ${row.tagline || ''} ${row.description || ''} ${extraStudios}`;
  if (SERIAL_NETWORK_OR_SHOW_PATTERN.test(combinedText)) {
    return true;
  }

  let countries: string[] = [];
  if (Array.isArray(row.origin_countries)) {
    countries = row.origin_countries.map((c) => String(c || '').trim().toLowerCase());
  } else if (typeof row.origin_countries === 'string' && row.origin_countries.trim()) {
    try {
      const parsed = JSON.parse(row.origin_countries);
      if (Array.isArray(parsed)) {
        countries = parsed.map((c) => String(c || '').trim().toLowerCase());
      } else {
        countries = row.origin_countries.split(',').map((c) => c.trim().toLowerCase());
      }
    } catch {
      countries = row.origin_countries.split(',').map((c) => c.trim().toLowerCase());
    }
  }
  if (Array.isArray(extra?.countries)) {
    countries.push(...extra.countries.map((c) => String(c || '').trim().toLowerCase()));
  }

  let origLang = String(row.original_language || '').trim().toLowerCase();
  if (!origLang && typeof extra?.originalLanguage === 'string') {
    origLang = extra.originalLanguage.trim().toLowerCase();
  }
  const mainLang = String(row.language || '').trim().toLowerCase();
  const isIndian =
    countries.some((c) => c === 'in' || c === 'india') ||
    (origLang ? INDIAN_LANGUAGES.has(origLang) : INDIAN_LANGUAGES.has(mainLang)) ||
    catLabel.toLowerCase().includes('indian');

  const mediaType = String(row.type || '').trim().toLowerCase();
  const relYear = Number(row.release_year || 0) || 0;
  const epCount = Math.max(
    Number(row.episode_count || 0) || 0,
    Number(extra?.episodeCount || 0) || 0
  );

  // Even if title resembles a whitelisted OTT name, reject high-episode TV serials or Colors/Star/Zee broadcast shows
  if ((mediaType === 'series' || mediaType === 'tv') && isIndian) {
    if (epCount > 60 || /\bcolors\b/i.test(extraStudios)) {
      return true;
    }
  }

  if (matchesGenuineIndianOttTitle(titleNorm)) {
    return false;
  }

  if ((mediaType === 'series' || mediaType === 'tv') && isIndian) {
    const hasFamilyDailyPattern =
      genresList.some((g) => g === 'family' || g.includes('family drama') || g.includes('mythology')) &&
      (epCount > 45 || (relYear > 0 && relYear < 2020) || /tv|serial|episode|daily|star|zee|colors|sony|sab/i.test(combinedText));

    if (hasFamilyDailyPattern || epCount > 60 || (relYear > 0 && relYear < 2020)) {
      return true;
    }
  }

  return false;
}

export function isEligibleForBackendHomeSuggestions(row: SerialFilterCandidateRow): boolean {
  if (isIndianTvSerialRecord(row)) return false;

  const titleNorm = normalizeText(row.title || '');
  const isWhitelistedOtt = matchesGenuineIndianOttTitle(titleNorm);

  let extra: Record<string, unknown> | null = null;
  if (typeof row.extra_json === 'string' && row.extra_json.trim().startsWith('{')) {
    try {
      extra = JSON.parse(row.extra_json) as Record<string, unknown>;
    } catch {
      extra = null;
    }
  }

  let countries: string[] = [];
  if (Array.isArray(row.origin_countries)) {
    countries = row.origin_countries.map((c) => String(c || '').trim().toLowerCase());
  } else if (typeof row.origin_countries === 'string' && row.origin_countries.trim()) {
    countries = row.origin_countries.split(',').map((c) => c.trim().toLowerCase());
  }
  if (Array.isArray(extra?.countries)) {
    countries.push(...extra.countries.map((c) => String(c || '').trim().toLowerCase()));
  }

  let origLang = String(row.original_language || '').trim().toLowerCase();
  if (!origLang && typeof extra?.originalLanguage === 'string') {
    origLang = extra.originalLanguage.trim().toLowerCase();
  }
  const mainLang = String(row.language || '').trim().toLowerCase();
  const catLabel = String(row.category_label || '').toLowerCase();

  const isIndian =
    countries.some((c) => c === 'in' || c === 'india') ||
    (origLang ? INDIAN_LANGUAGES.has(origLang) : INDIAN_LANGUAGES.has(mainLang)) ||
    catLabel.includes('indian') ||
    catLabel.includes('bollywood') ||
    catLabel.includes('tollywood');

  if (isIndian) {
    if (isWhitelistedOtt) return true;
    const effLang = origLang || mainLang;
    const relYear = Number(row.release_year || 0) || 0;
    return HINDI_LANGUAGES.has(effLang) && relYear >= 2020;
  }

  return true;
}

/**
 * Queries published catalog candidates with artwork while excluding all Indian TV serials
 * via SQL + metadata/episode/genre inspection. Safe across PostgreSQL & SQLite.
 */
export async function fetchEligibleNonSerialCandidates(
  db: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  options: {
    minReleaseYear?: number;
    mediaType?: 'movie' | 'series';
    limit: number;
    orderBySql: string;
  }
): Promise<Array<{ id: string; type: 'movie' | 'series'; rating: number; releaseYear: number }>> {
  const conditions: string[] = [
    `(c.status = 'PUBLISHED' OR c.status IS NULL OR c.status = 'ACTIVE' OR LOWER(c.status) = 'published' OR c.status = '')`,
    `((c.backdrop IS NOT NULL AND c.backdrop != '') OR (c.poster IS NOT NULL AND c.poster != ''))`,
    `LOWER(COALESCE(c.category_label, '')) NOT LIKE '%soap%'`,
    `LOWER(COALESCE(c.category_label, '')) NOT LIKE '%serial%'`,
    `LOWER(COALESCE(c.category_label, '')) NOT LIKE '%doordarshan%'`,
    `NOT EXISTS (
      SELECT 1 FROM content_genres cg
      JOIN genres g ON cg.genre_id = g.id
      WHERE cg.content_id = c.id
        AND (
          LOWER(g.name) LIKE '%soap%'
          OR LOWER(g.name) LIKE '%serial%'
          OR LOWER(g.name) LIKE '%indian tv%'
          OR LOWER(g.name) LIKE '%daily soap%'
          OR LOWER(g.name) LIKE '%natak%'
          OR LOWER(g.name) LIKE '%reality%'
          OR LOWER(g.name) LIKE '%talk%'
          OR LOWER(g.name) = 'news'
        )
    )`,
  ];

  const params: any[] = [];
  if (typeof options.minReleaseYear === 'number' && options.minReleaseYear > 0) {
    conditions.push(`COALESCE(c.release_year, 0) >= ?`);
    params.push(options.minReleaseYear);
  }
  if (options.mediaType === 'movie') {
    conditions.push(`LOWER(COALESCE(c.type, 'movie')) = 'movie'`);
  } else if (options.mediaType === 'series') {
    conditions.push(`LOWER(COALESCE(c.type, '')) IN ('series', 'tv')`);
  }

  const whereSql = conditions.join(' AND ');
  const fetchLimit = Math.max(options.limit + 60, Math.round(options.limit * 1.4));
  params.push(fetchLimit);

  let rawRows: any[] = [];
  try {
    const res = await db.query(
      `SELECT c.id, c.title, c.type, c.description, c.tagline, c.category_label, c.language,
              c.rating, c.release_year, mec.extra_json
       FROM content c
       LEFT JOIN metadata_enrichment_checklist mec ON mec.content_id = c.id
       WHERE ${whereSql}
       ORDER BY ${options.orderBySql}
       LIMIT ?;`,
      params
    );
    rawRows = res.rows || [];
  } catch {
    const fallbackRes = await db.query(
      `SELECT c.id, c.title, c.type, c.description, c.tagline, c.category_label, c.language,
              c.rating, c.release_year
       FROM content c
       WHERE ${whereSql}
       ORDER BY ${options.orderBySql}
       LIMIT ?;`,
      params
    );
    rawRows = fallbackRes.rows || [];
  }

  if (rawRows.length === 0) return [];

  const ids = rawRows.map((r) => String(r.id));
  const placeholders = ids.map(() => '?').join(', ');

  const genresMap = new Map<string, string[]>();
  const countsMap = new Map<string, { seasonCount: number; episodeCount: number }>();

  await Promise.all([
    db
      .query(
        `SELECT cg.content_id, g.name
         FROM content_genres cg
         JOIN genres g ON g.id = cg.genre_id
         WHERE cg.content_id IN (${placeholders});`,
        ids
      )
      .then((res) => {
        for (const row of (res.rows || []) as Array<{ content_id: string; name: string }>) {
          const list = genresMap.get(row.content_id) || [];
          list.push(row.name);
          genresMap.set(row.content_id, list);
        }
      })
      .catch(() => {}),
    db
      .query(
        `SELECT s.content_id,
                COUNT(DISTINCT s.id) as season_count,
                COUNT(e.id) as episode_count
         FROM seasons s
         LEFT JOIN episodes e ON e.season_id = s.id
         WHERE s.content_id IN (${placeholders})
         GROUP BY s.content_id;`,
        ids
      )
      .then((res) => {
        for (const row of (res.rows || []) as Array<{ content_id: string; season_count: number; episode_count: number }>) {
          countsMap.set(row.content_id, {
            seasonCount: Number(row.season_count || 0),
            episodeCount: Number(row.episode_count || 0),
          });
        }
      })
      .catch(() => {}),
  ]);

  const clean: Array<{ id: string; type: 'movie' | 'series'; rating: number; releaseYear: number }> = [];
  for (const r of rawRows) {
    const cid = String(r.id);
    const counts = countsMap.get(cid);
    const candidate: SerialFilterCandidateRow = {
      id: cid,
      title: r.title,
      type: r.type,
      description: r.description,
      tagline: r.tagline,
      category_label: r.category_label,
      language: r.language,
      release_year: r.release_year,
      extra_json: r.extra_json,
      genres: genresMap.get(cid) || [],
      season_count: counts?.seasonCount ?? 0,
      episode_count: counts?.episodeCount ?? 0,
    };
    if (!isEligibleForBackendHomeSuggestions(candidate)) continue;

    const rawType = String(r.type || 'movie').trim().toLowerCase();
    clean.push({
      id: cid,
      type: rawType === 'series' || rawType === 'tv' ? 'series' : 'movie',
      rating: Number(r.rating) || 0,
      releaseYear: Number(r.release_year) || 0,
    });
    if (clean.length >= options.limit) break;
  }

  return clean;
}

export const FLAGSHIP_NETWORK_TITLES: Record<string, string[]> = {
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

export function getFlagshipNetworkRank(title: string | null | undefined, rowKey: string): number {
  const cleanTitle = (title || '').trim().toLowerCase();
  if (!cleanTitle) return -1;
  const list = FLAGSHIP_NETWORK_TITLES[rowKey.toLowerCase()];
  if (!list) return -1;
  const idx = list.findIndex((t) => cleanTitle === t || (t.length >= 5 && cleanTitle.includes(t)));
  return idx >= 0 ? list.length - idx : -1;
}

const BACKEND_ROW_ALIASES: Record<string, { aliases: string[]; exactTokens?: string[]; matchTitle?: boolean }> = {
  collection_hbo: { aliases: ['hbo', 'hbo max', 'home box office', 'hbo originals'], exactTokens: ['max'] },
  collection_marvel: { aliases: ['marvel', 'marvel studios', 'marvel entertainment', 'marvel television', 'mcu'] },
  collection_dc: { aliases: ['dc', 'dc studios', 'dc entertainment', 'dc comics', 'dc universe'] },
  collection_warner: { aliases: ['warner bros.', 'warner bros', 'warner brothers', 'warner bros. pictures', 'new line cinema', 'wb'] },
  collection_universal: { aliases: ['universal pictures', 'universal studios', 'universal television', 'universal'] },
  collection_sony: { aliases: ['sony pictures', 'sony pictures television', 'columbia pictures', 'tristar pictures', 'tristar', 'sony'] },
  collection_paramount: { aliases: ['paramount pictures', 'paramount+', 'paramount plus', 'paramount network', 'paramount television', '101 studios', 'mtv entertainment studios', 'cbs studios', 'paramount'] },
  collection_disney: { aliases: ['disney', 'disney+', 'disney plus', 'disney+ hotstar', 'hotstar', 'walt disney', 'pixar', '20th century studios'] },
  collection_spiderman: { aliases: ['spider-man', 'spider man', 'spiderman'], matchTitle: true },
};

const BACKEND_GENRE_ROW_MAP: Record<string, string[]> = {
  genre_action: ['action'],
  genre_comedy: ['comedy'],
  genre_thriller: ['thriller'],
  genre_crime: ['crime'],
  genre_drama: ['drama'],
  genre_scifi: ['sci-fi', 'science fiction', 'sci fi'],
  genre_romance: ['romance'],
  genre_horror: ['horror'],
  genre_fantasy: ['fantasy', 'adventure'],
  genre_mystery: ['mystery'],
};

/**
 * Matches a DB ContentRecord against a Home row key (for server-side shuffle validation).
 */
export function matchesHomeRowKeyRecord(
  row: {
    id: string;
    title?: string | null;
    type?: string | null;
    language?: string | null;
    release_year?: number | null;
    rating?: number | null;
    price?: number | null;
    category_label?: string | null;
    genres?: string[];
    studios?: string[];
    networks?: string[];
    productionCompanies?: string[];
    tags?: string[];
    collections?: string[];
    network?: string | null;
    studio?: string | null;
    platform?: string | null;
    ottPlatform?: string | null;
    originCountries?: string[];
    originalLanguage?: string | null;
  },
  rowKey: string
): boolean {
  const key = (rowKey || '').trim().toLowerCase();
  if (!key || key === 'hero' || key === 'trending' || key === 'top10') return true;

  const genreTargets = BACKEND_GENRE_ROW_MAP[key];
  if (genreTargets) {
    return (row.genres || []).some((g) => genreTargets.includes(g.toLowerCase()));
  }

  const origLang = String(row.originalLanguage || '').trim().toLowerCase();
  const mainLang = String(row.language || '').trim().toLowerCase();
  const effLang = origLang || mainLang;
  const isIndian =
    (row.originCountries || []).some((c) => c.toLowerCase() === 'in' || c.toLowerCase() === 'india') ||
    (origLang ? INDIAN_LANGUAGES.has(origLang) : INDIAN_LANGUAGES.has(mainLang)) ||
    String(row.category_label || '').toLowerCase().includes('indian');
  const isHindiRecent = HINDI_LANGUAGES.has(effLang) && Number(row.release_year || 0) >= 2020;
  if (isIndian && !isHindiRecent) return false;

  if (key === 'latest_indian_series') return row.type === 'SERIES' && isIndian && isHindiRecent;
  if (key === 'latest_indian_movies' || key === 'desi_indian') return isIndian && isHindiRecent;
  if (key === 'world_cinema') return !isIndian && mainLang !== 'english' && mainLang !== '';
  if (key === 'free') return Number(row.price || 0) === 0;
  if (key === 'new_releases') return Number(row.release_year || 0) >= 2024;
  if (key === 'movies_all') return row.type === 'MOVIE';
  if (key === 'series_all') return row.type === 'SERIES';
  if (key === 'top_rated') return Number(row.rating || 0) >= 7.8;

  const def = BACKEND_ROW_ALIASES[key];
  if (!def) return true;

  const fields: string[] = [
    ...(row.genres || []),
    ...(row.studios || []),
    ...(row.networks || []),
    ...(row.productionCompanies || []),
    ...(row.tags || []),
    ...(row.collections || []),
  ];
  for (const scalar of [row.category_label, row.network, row.studio, row.platform, row.ottPlatform]) {
    if (typeof scalar === 'string' && scalar.trim()) {
      for (const part of scalar.split(/[•|,;/]+/)) {
        if (part.trim()) fields.push(part.trim());
      }
      fields.push(scalar.trim());
    }
  }

  for (const rawField of fields) {
    const field = rawField.toLowerCase();
    if (def.exactTokens?.some((t) => field === t)) return true;
    for (const alias of def.aliases) {
      if (field === alias) return true;
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(field)) {
        if (key === 'collection_sony' && field.includes('sonyliv')) continue;
        return true;
      }
    }
  }

  if (def.matchTitle && row.title) {
    const titleLower = row.title.toLowerCase();
    if (def.aliases.some((alias) => titleLower.includes(alias))) return true;
  }

  if (getFlagshipNetworkRank(row.title, key) >= 0) {
    return true;
  }

  return false;
}
