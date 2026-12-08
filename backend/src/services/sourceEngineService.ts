import { config, isSourceEngineConfigured } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';
import { contentRepository } from '../repositories/contentRepository.js';
import {
  DEFAULT_SOURCE_ENGINE_CONFIG,
  DEFAULT_TEST_TMDB_ID,
  SOURCE_API_ENDPOINTS,
  NormalizedSourceItem,
  ProviderConfig,
  ProviderHealthEntry,
  SourceEngineConfig,
  SourceKind,
  SourceStrategy,
  findConfiguredProvider,
  mergeWithDefaultProviders,
  normalizeProviderKey,
} from '../../../lib/sources/providers.js';

const SOURCE_CONFIG_SETTING_KEY = 'source_engine_v2_config';
const SOURCE_CACHE_TTL_MS = 10 * 60 * 1000;
const HEAD_TIMEOUT_MS = 4000;

interface CacheEntry {
  expiresAt: number;
  items: NormalizedSourceItem[];
}

const sourceCache = new Map<string, CacheEntry>();

export function invalidateSourceEngineCache(): void {
  sourceCache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function readHeadersMap(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseQualityScore(quality: string): number {
  const lower = quality.toLowerCase();
  if (lower.includes('4k') || lower.includes('2160')) return 2160;
  if (lower.includes('1440') || lower.includes('2k')) return 1440;
  const match = lower.match(/(\d{3,4})\s*p?/);
  if (match && match[1]) {
    const num = parseInt(match[1], 10);
    if (Number.isFinite(num)) return num;
  }
  if (lower.includes('auto') || lower.includes('hd') || lower.includes('fhd')) return 1080;
  return 720;
}

function isQualityAtLeast720p(quality: string): boolean {
  const lower = quality.toLowerCase().trim();
  if (!lower || lower === 'auto' || lower === 'hd' || lower === 'fhd' || lower === 'uhd' || lower === '4k') {
    return true;
  }
  const match = lower.match(/(\d{3,4})/);
  if (!match || !match[1]) return true;
  const val = parseInt(match[1], 10);
  return Number.isNaN(val) || val >= 720;
}

function detectSourceKind(rawKind: string, url: string): SourceKind {
  const k = rawKind.toLowerCase();
  const u = url.toLowerCase();
  if (k === 'iframe' || k === 'embed') return 'iframe';
  if (k === 'hls' || k === 'm3u8' || u.includes('.m3u8') || u.includes('m3u8')) return 'hls';
  if (k === 'mp4' || u.includes('.mp4')) return 'mp4';
  if (k === 'direct') return u.includes('.m3u8') ? 'hls' : 'mp4';
  if (u.includes('/embed') || u.includes('iframe')) return 'iframe';
  return 'hls';
}

function resolveUpstreamUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/') && isSourceEngineConfigured()) {
    return `${config.sourceApiUrl}${trimmed}`;
  }
  return trimmed;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function isUrlAlive(url: string, headers?: Record<string, string>): Promise<boolean> {
  if (!isSafeHttpUrl(url)) return false;

  const reqHeaders: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    ...(headers || {}),
  };

  try {
    const headRes = await fetch(url, {
      method: 'HEAD',
      headers: reqHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });

    if (headRes.status >= 200 && headRes.status < 400) {
      return true;
    }

    // Some media CDNs reject HEAD with 405; try a 1-byte range GET inside the 4s budget
    if (headRes.status === 405 || headRes.status === 501) {
      const rangeRes = await fetch(url, {
        method: 'GET',
        headers: { ...reqHeaders, Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
      });
      try {
        await rangeRes.body?.cancel();
      } catch {
        // ignore cancel failure
      }
      return rangeRes.status >= 200 && rangeRes.status < 400;
    }

    return false;
  } catch {
    return false;
  }
}

export async function getSourceEngineConfig(): Promise<SourceEngineConfig> {
  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
      [SOURCE_CONFIG_SETTING_KEY]
    );
    const rawVal = isRecord(rows?.[0]) && typeof rows[0].value === 'string' ? rows[0].value : '';
    if (rawVal) {
      const parsed: unknown = JSON.parse(rawVal);
      if (isRecord(parsed)) {
        const rawStrategy = parsed.strategy;
        const strategy: SourceStrategy =
          rawStrategy === 'direct-only' || rawStrategy === 'iframe-only' || rawStrategy === 'direct-then-iframe'
            ? rawStrategy
            : DEFAULT_SOURCE_ENGINE_CONFIG.strategy;

        const rawProviders = Array.isArray(parsed.providers)
          ? parsed.providers.filter(isRecord).map((p) => p as Partial<ProviderConfig>)
          : undefined;

        const testTmdbId =
          typeof parsed.testTmdbId === 'string' && /^\d+$/.test(parsed.testTmdbId.trim())
            ? parsed.testTmdbId.trim()
            : DEFAULT_TEST_TMDB_ID;

        return {
          strategy,
          providers: mergeWithDefaultProviders(rawProviders),
          testTmdbId,
        };
      }
    }
  } catch {
    // Fall back cleanly to defaults if table or setting absent
  }

  return {
    strategy: DEFAULT_SOURCE_ENGINE_CONFIG.strategy,
    providers: mergeWithDefaultProviders(),
    testTmdbId: DEFAULT_TEST_TMDB_ID,
  };
}

export async function saveSourceEngineConfig(next: {
  strategy?: SourceStrategy;
  providers?: Partial<ProviderConfig>[];
  testTmdbId?: string;
}): Promise<SourceEngineConfig> {
  const current = await getSourceEngineConfig();
  const strategy: SourceStrategy =
    next.strategy === 'direct-only' || next.strategy === 'iframe-only' || next.strategy === 'direct-then-iframe'
      ? next.strategy
      : current.strategy;
  const providers = mergeWithDefaultProviders(next.providers ?? current.providers);
  const testTmdbId =
    typeof next.testTmdbId === 'string' && /^\d+$/.test(next.testTmdbId.trim())
      ? next.testTmdbId.trim()
      : current.testTmdbId;

  const normalized: SourceEngineConfig = { strategy, providers, testTmdbId };
  const serialized = JSON.stringify(normalized);
  const now = new Date().toISOString();

  const db = getAdapter();
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
    [SOURCE_CONFIG_SETTING_KEY, serialized, now]
  );

  // Sync overrides upstream to TMDB-Embed-API if supported (non-blocking)
  if (isSourceEngineConfigured()) {
    const upstreamHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.sourceApiKey) {
      upstreamHeaders['Authorization'] = `Bearer ${config.sourceApiKey}`;
      upstreamHeaders['X-API-Key'] = config.sourceApiKey;
    }
    try {
      await fetch(`${config.sourceApiUrl}/api/config`, {
        method: 'PUT',
        headers: upstreamHeaders,
        body: serialized,
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Upstream may be read-only env-driven; local DB override still applies immediately
    }
  }

  invalidateSourceEngineCache();
  return normalized;
}

export async function resolveCanonicalTmdbId(
  rawId: string,
  mediaType: 'movie' | 'tv'
): Promise<string | null> {
  const clean = rawId.trim();
  if (!clean) return null;
  if (/^\d{1,12}$/.test(clean)) return clean;

  const content = await contentRepository.findByIdOrSlug(clean);
  if (content?.tmdb_id && /^\d+$/.test(String(content.tmdb_id).trim())) {
    return String(content.tmdb_id).trim();
  }

  if (content && config.tmdbApiKey) {
    const searchType = content.type === 'SERIES' ? 'tv' : mediaType;
    const url = new URL(`https://api.themoviedb.org/3/search/${searchType}`);
    url.searchParams.set('api_key', config.tmdbApiKey);
    url.searchParams.set('query', content.title);
    if (content.release_year) {
      url.searchParams.set(searchType === 'tv' ? 'first_air_date_year' : 'year', String(content.release_year));
    }

    try {
      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const data: unknown = await res.json();
        if (isRecord(data) && Array.isArray(data.results)) {
          const first = data.results.find((item) => isRecord(item) && (typeof item.id === 'number' || typeof item.id === 'string'));
          if (first && isRecord(first)) {
            const resolved = String(first.id);
            await contentRepository.updateContent(content.id, { tmdb_id: resolved }).catch(() => {});
            return resolved;
          }
        }
      }
    } catch {
      // TMDB fallback failed cleanly
    }
  }

  return null;
}

function extractRawSourceList(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (!isRecord(payload)) return [];

  for (const key of ['sources', 'streams', 'results', 'data']) {
    const val = payload[key];
    if (Array.isArray(val)) {
      return val.filter(isRecord);
    }
    if (isRecord(val)) {
      const nested = extractRawSourceList(val);
      if (nested.length > 0) return nested;
    }
  }

  if (typeof payload.url === 'string') {
    return [payload];
  }

  return [];
}

function normalizeUpstreamSources(
  payload: unknown,
  engineCfg: SourceEngineConfig,
  onlyProviderId?: string
): NormalizedSourceItem[] {
  const rawList = extractRawSourceList(payload);
  const seenUrls = new Set<string>();
  const normalized: Array<NormalizedSourceItem & { priority: number; qScore: number }> = [];

  rawList.forEach((raw, idx) => {
    const rawUrl = readString(raw, ['url', 'streamUrl', 'file', 'src', 'embedUrl']);
    if (!rawUrl) return;
    const url = resolveUpstreamUrl(rawUrl);
    if (!isSafeHttpUrl(url)) return;

    const dedupeKey = url.trim();
    if (seenUrls.has(dedupeKey)) return;

    const rawProvider = readString(raw, ['provider', 'source', 'server', 'name']) || 'unknown';
    const matchedProvider = findConfiguredProvider(rawProvider, engineCfg.providers);

    // Respect Admin provider toggles strictly
    if (matchedProvider && !matchedProvider.enabled && !onlyProviderId) {
      return;
    }
    if (onlyProviderId) {
      const targetNorm = normalizeProviderKey(onlyProviderId);
      const matchKey = matchedProvider ? normalizeProviderKey(matchedProvider.id) : normalizeProviderKey(rawProvider);
      if (matchKey !== targetNorm && !matchKey.includes(targetNorm)) {
        return;
      }
    }

    const quality = readString(raw, ['quality', 'resolution', 'res']) || '1080p';
    if (!isQualityAtLeast720p(quality)) {
      return;
    }

    const kind = detectSourceKind(readString(raw, ['kind', 'type', 'format']), url);

    if (engineCfg.strategy === 'direct-only' && kind === 'iframe') return;
    if (engineCfg.strategy === 'iframe-only' && kind !== 'iframe') return;
    if (matchedProvider) {
      if (kind === 'iframe' && !matchedProvider.supportsIframe && engineCfg.strategy !== 'iframe-only') return;
      if (kind !== 'iframe' && !matchedProvider.supportsDirect && engineCfg.strategy === 'direct-only') return;
    }

    seenUrls.add(dedupeKey);
    const providerId = matchedProvider?.id || normalizeProviderKey(rawProvider) || `provider-${idx + 1}`;
    const label = readString(raw, ['label', 'title']) || matchedProvider?.label || rawProvider;
    const headers = readHeadersMap(raw.headers);

    normalized.push({
      id: readString(raw, ['id']) || `${providerId}-${kind}-${idx + 1}`,
      label,
      provider: providerId,
      quality,
      kind,
      url,
      ...(headers ? { headers } : {}),
      priority: matchedProvider?.priority ?? 999,
      qScore: parseQualityScore(quality),
    });
  });

  normalized.sort((a, b) => {
    if (engineCfg.strategy === 'direct-then-iframe') {
      const kindRank = (k: SourceKind): number => (k === 'hls' ? 0 : k === 'mp4' ? 1 : 2);
      const kd = kindRank(a.kind) - kindRank(b.kind);
      if (kd !== 0) return kd;
    }
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.qScore - a.qScore;
  });

  return normalized.map(({ priority: _p, qScore: _q, ...item }) => item);
}

export async function resolveSourcesForTitle(params: {
  tmdbId: string;
  type: 'movie' | 'tv';
  season?: number;
  episode?: number;
  bypassCache?: boolean;
  onlyProviderId?: string;
}): Promise<{
  sources: NormalizedSourceItem[];
  cached: boolean;
  strategy: SourceStrategy;
  upstreamConfigured: boolean;
}> {
  const engineCfg = await getSourceEngineConfig();
  const s = params.type === 'tv' ? Math.max(1, params.season ?? 1) : 0;
  const e = params.type === 'tv' ? Math.max(1, params.episode ?? 1) : 0;
  const enabledSig = engineCfg.providers
    .map((p) => `${p.id}:${p.priority}:${p.enabled ? 1 : 0}`)
    .join(',');
  const cacheKey = `${params.type}:${params.tmdbId}:${s}:${e}:${engineCfg.strategy}:${enabledSig}:${params.onlyProviderId || 'all'}`;

  if (!params.bypassCache) {
    const hit = sourceCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return {
        sources: hit.items,
        cached: true,
        strategy: engineCfg.strategy,
        upstreamConfigured: isSourceEngineConfigured(),
      };
    }
  }

  if (!isSourceEngineConfigured()) {
    return {
      sources: [],
      cached: false,
      strategy: engineCfg.strategy,
      upstreamConfigured: false,
    };
  }

  const basePath =
    params.type === 'tv' ? SOURCE_API_ENDPOINTS.tvStreams : SOURCE_API_ENDPOINTS.movieStreams;
  const endpoint = new URL(`${config.sourceApiUrl}${basePath}/${encodeURIComponent(params.tmdbId)}`);
  endpoint.searchParams.set('season', params.type === 'tv' ? String(s) : '');
  endpoint.searchParams.set('episode', params.type === 'tv' ? String(e) : '');
  endpoint.searchParams.set('ENABLE_PROXY', 'true');
  if (params.onlyProviderId) {
    endpoint.searchParams.set('provider', params.onlyProviderId);
  }

  const reqHeaders: Record<string, string> = { Accept: 'application/json' };
  if (config.sourceApiKey) {
    reqHeaders['Authorization'] = `Bearer ${config.sourceApiKey}`;
    reqHeaders['X-API-Key'] = config.sourceApiKey;
  }

  const upstreamRes = await fetch(endpoint.toString(), {
    method: 'GET',
    headers: reqHeaders,
    signal: AbortSignal.timeout(12000),
  });

  if (!upstreamRes.ok) {
    return {
      sources: [],
      cached: false,
      strategy: engineCfg.strategy,
      upstreamConfigured: true,
    };
  }

  const payload: unknown = await upstreamRes.json();
  const candidates = normalizeUpstreamSources(payload, engineCfg, params.onlyProviderId);

  // Drop dead URLs concurrently via HEAD check (4s timeout)
  const aliveResults = await Promise.all(
    candidates.map(async (item) => ((await isUrlAlive(item.url, item.headers)) ? item : null))
  );
  const verified = aliveResults.filter((item): item is NormalizedSourceItem => item !== null);

  if (sourceCache.size > 300) {
    const oldest = sourceCache.keys().next().value;
    if (oldest) sourceCache.delete(oldest);
  }
  sourceCache.set(cacheKey, {
    expiresAt: Date.now() + SOURCE_CACHE_TTL_MS,
    items: verified,
  });

  return {
    sources: verified,
    cached: false,
    strategy: engineCfg.strategy,
    upstreamConfigured: true,
  };
}

export async function checkProvidersHealth(): Promise<{
  upstreamOnline: boolean;
  providers: ProviderHealthEntry[];
}> {
  const engineCfg = await getSourceEngineConfig();
  const now = new Date().toISOString();

  let upstreamOnline = false;
  if (isSourceEngineConfigured()) {
    try {
      const res = await fetch(`${config.sourceApiUrl}${SOURCE_API_ENDPOINTS.health}`, {
        method: 'GET',
        signal: AbortSignal.timeout(3500),
      });
      upstreamOnline = res.ok;
    } catch {
      upstreamOnline = false;
    }
  }

  const providerChecks = await Promise.all(
    engineCfg.providers.map(async (provider): Promise<ProviderHealthEntry> => {
      const started = Date.now();
      try {
        const res = await fetch(provider.baseUrl, {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(3000),
        });
        const latencyMs = Date.now() - started;
        return {
          providerId: provider.id,
          status: res.status < 400 ? 'healthy' : res.status < 500 ? 'degraded' : 'offline',
          latencyMs,
          checkedAt: now,
          message: `HTTP ${res.status}`,
        };
      } catch (err: unknown) {
        return {
          providerId: provider.id,
          status: 'offline',
          latencyMs: null,
          checkedAt: now,
          message: err instanceof Error ? err.message : 'Unreachable',
        };
      }
    })
  );

  return { upstreamOnline, providers: providerChecks };
}
