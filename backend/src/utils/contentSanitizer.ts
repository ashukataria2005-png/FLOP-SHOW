const SENSITIVE_STREAM_FIELDS = [
  'video_url',
  'videoUrl',
  'customStreamUrl',
  'custom_stream_url',
  'streamUrl',
  'stream_url',
  'm3u8Url',
  'm3u8_url',
  'embedUrl',
  'embed_url',
  'vidprimeId',
  'vidprime_id',
  'providerTemplates',
  'provider_templates',
  'playbackUrl',
  'playback_url',
  'sourceUrl',
  'source_url',
] as const;

function stripSensitiveKeys<T extends Record<string, any>>(record: T): T {
  const clone: Record<string, any> = { ...record };
  for (const field of SENSITIVE_STREAM_FIELDS) {
    if (field in clone) {
      delete clone[field];
    }
  }
  return clone as T;
}

/**
 * Removes all playable media URLs, custom stream overrides, embed URLs,
 * and internal provider metadata from public catalog/hero/spotlight/detail responses.
 */
export function sanitizePublicContentRecord<T extends Record<string, any> | null | undefined>(
  item: T
): T {
  if (!item || typeof item !== 'object') return item;

  const clean = stripSensitiveKeys(item as Record<string, any>);

  if (Array.isArray(clean.seasons)) {
    clean.seasons = clean.seasons.map((season: any) => {
      if (!season || typeof season !== 'object') return season;
      const cleanSeason = { ...season };
      if (Array.isArray(cleanSeason.episodes)) {
        cleanSeason.episodes = cleanSeason.episodes.map((ep: any) =>
          ep && typeof ep === 'object' ? stripSensitiveKeys(ep) : ep
        );
      }
      return cleanSeason;
    });
  }

  return clean as T;
}

export function sanitizePublicContentList<T extends Record<string, any>>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => sanitizePublicContentRecord(item));
}

function rewriteTmdbUrlForList(url: unknown, targetSize: 'w342' | 'w780' | 'w1280'): string | undefined {
  if (typeof url !== 'string' || !url.trim()) return undefined;
  const trimmed = url.trim();
  if (!trimmed.includes('image.tmdb.org/t/p/')) return trimmed;
  return trimmed.replace(/\/t\/p\/(?:original|w\d+)\//i, `/t/p/${targetSize}/`);
}

/**
 * Produces a lightweight card-only DTO for home/list/search endpoints so initial
 * bootstrap stays under ~150 KB and never transfers cast walls, long overviews,
 * or 675k+ episode payloads.
 */
export function serializeSlimCardItem<T extends Record<string, any> | null | undefined>(
  item: T,
  options: { includeShortTagline?: boolean; heroBackdrop?: boolean } = {}
): Record<string, any> | null {
  if (!item || typeof item !== 'object') return null;

  const clean = stripSensitiveKeys(item as Record<string, any>);
  const pricePaise = Number(clean.price ?? 0);
  const customPaise = clean.custom_price ?? null;

  const out: Record<string, any> = {
    id: clean.id,
    slug: clean.slug,
    tmdb_id: clean.tmdb_id ?? clean.tmdbId ?? null,
    title: clean.title,
    type: clean.type,
    release_year: clean.release_year ?? clean.releaseYear,
    rating: Number(clean.rating || 8.0),
    poster: rewriteTmdbUrlForList(clean.poster || clean.posterUrl, 'w342') || '',
    backdrop:
      rewriteTmdbUrlForList(
        clean.backdrop || clean.backdropUrl,
        options.heroBackdrop ? 'w1280' : 'w780'
      ) || '',
    genres: Array.isArray(clean.genres) ? clean.genres : [],
    language: clean.language || 'Hindi',
    originalLanguage: clean.originalLanguage ?? clean.original_language ?? null,
    originCountries: Array.isArray(clean.originCountries) ? clean.originCountries : undefined,
    pricingTier: pricePaise === 0 ? 'FREE' : customPaise ? 'CUSTOM' : 'STANDARD',
    price: pricePaise,
    ...(typeof clean.priceRupees === 'number' ? { priceRupees: clean.priceRupees } : {}),
    ...(customPaise !== null ? { custom_price: customPaise } : {}),
    ...(clean.customPriceRupees !== undefined ? { customPriceRupees: clean.customPriceRupees } : {}),
    ...(clean.featured ? { featured: clean.featured } : {}),
    ...(clean.is_hero ? { is_hero: clean.is_hero } : {}),
    ...(clean.trending_position !== null && clean.trending_position !== undefined
      ? { trending_position: clean.trending_position }
      : {}),
    ...(clean.display_priority ? { display_priority: clean.display_priority } : {}),
    ...(clean.category_label ? { category_label: clean.category_label } : {}),
    ...(clean.network ? { network: clean.network } : {}),
    ...(Array.isArray(clean.networks) && clean.networks.length > 0 ? { networks: clean.networks } : {}),
    ...(clean.studio ? { studio: clean.studio } : {}),
    ...(Array.isArray(clean.studios) && clean.studios.length > 0 ? { studios: clean.studios } : {}),
    ...(clean.platform ? { platform: clean.platform } : {}),
    ...(clean.ottPlatform ? { ottPlatform: clean.ottPlatform } : {}),
    ...(Array.isArray(clean.productionCompanies) && clean.productionCompanies.length > 0
      ? { productionCompanies: clean.productionCompanies }
      : {}),
    ...(Array.isArray(clean.tags) && clean.tags.length > 0 ? { tags: clean.tags } : {}),
    ...(Array.isArray(clean.collections) && clean.collections.length > 0
      ? { collections: clean.collections }
      : {}),
  };

  if (options.includeShortTagline) {
    if (clean.tagline) out.tagline = String(clean.tagline).slice(0, 140);
    if (clean.description) out.description = String(clean.description).slice(0, 220);
  }

  return out;
}

export function serializeSlimCardList<T extends Record<string, any>>(
  items: T[],
  options: { includeShortTagline?: boolean; heroBackdrop?: boolean } = {}
): Array<Record<string, any>> {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => serializeSlimCardItem(item, options))
    .filter((item): item is Record<string, any> => item !== null);
}
