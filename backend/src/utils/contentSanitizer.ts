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
