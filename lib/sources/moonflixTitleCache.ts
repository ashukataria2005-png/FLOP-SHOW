export type MoonflixSubServer = 'nitno' | 'ranger' | 'hexon' | 'player';

/**
 * Verified ad-safe Moonflix sub-servers in priority order.
 * Filem (embed.filmu.in -> 301 vidly.pro) is intentionally excluded.
 */
export const MOONFLIX_PREFERRED_SERVERS: readonly MoonflixSubServer[] = ['nitno', 'ranger', 'hexon'];

export const MOONFLIX_CACHE_STORAGE_KEY = 'flopshow_moonflix_title_cache_v1';
export const MOONFLIX_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export type MoonflixAudioKind = 'hindi' | 'original' | 'none';

export interface MoonflixTitleCapability {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  available: boolean;
  hasHindi: boolean;
  hasOriginal: boolean;
  audioLanguages: string[];
  selectedAudio: MoonflixAudioKind;
  serverUsed: string;
  hlsUrl?: string | null;
  embedUrl?: string | null;
  checkedAt: number;
  expiresAt: number;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
};

type CacheMap = Record<string, MoonflixTitleCapability>;

let memoryCache: CacheMap = {};

function getBrowserStorage(): StorageLike | undefined {
  return (globalThis as { localStorage?: StorageLike }).localStorage;
}

export function buildMoonflixCacheKey(params: {
  tmdbId: string | number;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
}): string {
  const cleanId = String(params.tmdbId || '').trim();
  if (params.mediaType === 'tv') {
    const s = Math.max(1, Math.floor(Number(params.season) || 1));
    const e = Math.max(1, Math.floor(Number(params.episode) || 1));
    return `moonflix:tv:${cleanId}:s${s}:e${e}`;
  }
  return `moonflix:movie:${cleanId}`;
}

function purgeExpiredEntries(raw: CacheMap, now = Date.now()): { cleaned: CacheMap; changed: boolean } {
  const cleaned: CacheMap = {};
  let changed = false;
  for (const [key, entry] of Object.entries(raw)) {
    if (
      entry &&
      typeof entry.expiresAt === 'number' &&
      Number.isFinite(entry.expiresAt) &&
      entry.expiresAt > now
    ) {
      cleaned[key] = entry;
    } else {
      changed = true;
    }
  }
  return { cleaned, changed };
}

function readCacheMap(): CacheMap {
  const now = Date.now();
  try {
    const storage = getBrowserStorage();
    if (storage) {
      const raw = storage.getItem(MOONFLIX_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheMap;
        if (parsed && typeof parsed === 'object') {
          const { cleaned, changed } = purgeExpiredEntries(parsed, now);
          memoryCache = cleaned;
          if (changed) {
            storage.setItem(MOONFLIX_CACHE_STORAGE_KEY, JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
    }
  } catch {
    // Ignore storage read/JSON errors
  }
  const { cleaned } = purgeExpiredEntries(memoryCache, now);
  memoryCache = cleaned;
  return cleaned;
}

function writeCacheMap(next: CacheMap): void {
  // Keep storage bounded to 250 most recent keys
  const keys = Object.keys(next);
  let bounded = next;
  if (keys.length > 250) {
    const sorted = keys
      .map((k) => ({ k, at: next[k]?.checkedAt || 0 }))
      .sort((a, b) => b.at - a.at)
      .slice(0, 250);
    bounded = {};
    for (const item of sorted) {
      bounded[item.k] = next[item.k];
    }
  }
  memoryCache = bounded;
  try {
    const storage = getBrowserStorage();
    if (storage) {
      if (Object.keys(bounded).length === 0 && typeof storage.removeItem === 'function') {
        storage.removeItem(MOONFLIX_CACHE_STORAGE_KEY);
      } else {
        storage.setItem(MOONFLIX_CACHE_STORAGE_KEY, JSON.stringify(bounded));
      }
    }
  } catch {
    // Ignore storage quota errors
  }
}

export class MoonflixTitleCache {
  get(params: {
    tmdbId: string | number;
    mediaType: 'movie' | 'tv';
    season?: number;
    episode?: number;
  }): MoonflixTitleCapability | null {
    const key = buildMoonflixCacheKey(params);
    const map = readCacheMap();
    const entry = map[key];
    if (!entry || entry.expiresAt <= Date.now()) return null;
    return entry;
  }

  /**
   * Persist only valid non-error title capability responses for 24h.
   * When upstreamError === true (network/timeout/5xx), NEVER write negative capability cache.
   */
  recordValidResult(params: {
    tmdbId: string | number;
    mediaType: 'movie' | 'tv';
    season?: number;
    episode?: number;
    available: boolean;
    hasHindi: boolean;
    hasOriginal: boolean;
    audioLanguages?: string[];
    selectedAudio?: MoonflixAudioKind;
    serverUsed?: string;
    hlsUrl?: string | null;
    embedUrl?: string | null;
    upstreamError?: boolean;
    ttlMs?: number;
  }): MoonflixTitleCapability | null {
    if (params.upstreamError) {
      return null;
    }

    const cleanId = String(params.tmdbId || '').trim();
    if (!/^\d+$/.test(cleanId)) return null;

    const now = Date.now();
    const ttl = Math.max(60_000, params.ttlMs ?? MOONFLIX_CACHE_TTL_MS);
    const selectedAudio: MoonflixAudioKind =
      params.selectedAudio ||
      (params.hasHindi ? 'hindi' : params.hasOriginal ? 'original' : 'none');

    const entry: MoonflixTitleCapability = {
      tmdbId: cleanId,
      mediaType: params.mediaType,
      season: params.mediaType === 'tv' ? Math.max(1, Math.floor(Number(params.season) || 1)) : undefined,
      episode: params.mediaType === 'tv' ? Math.max(1, Math.floor(Number(params.episode) || 1)) : undefined,
      available: Boolean(params.available),
      hasHindi: Boolean(params.hasHindi),
      hasOriginal: Boolean(params.hasOriginal),
      audioLanguages: Array.isArray(params.audioLanguages) ? [...params.audioLanguages] : [],
      selectedAudio,
      serverUsed: params.serverUsed || 'orion',
      hlsUrl: params.hlsUrl ?? null,
      embedUrl: params.embedUrl ?? null,
      checkedAt: now,
      expiresAt: now + ttl,
    };

    const key = buildMoonflixCacheKey(params);
    const map = readCacheMap();
    map[key] = entry;
    writeCacheMap(map);
    return entry;
  }

  /**
   * Returns false only if a valid cached 24h entry confirmed the title is completely unavailable on Moonflix.
   */
  shouldAttemptPrimary(params: {
    tmdbId: string | number;
    mediaType: 'movie' | 'tv';
    season?: number;
    episode?: number;
  }): boolean {
    const cached = this.get(params);
    if (!cached) return true;
    return cached.available && (cached.hasHindi || cached.hasOriginal);
  }

  clearAll(): void {
    memoryCache = {};
    try {
      const storage = getBrowserStorage();
      if (storage && typeof storage.removeItem === 'function') {
        storage.removeItem(MOONFLIX_CACHE_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
}

export const moonflixTitleCache = new MoonflixTitleCache();
