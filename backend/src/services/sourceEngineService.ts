import { config, isSourceEngineConfigured } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { getOrLoadCached, invalidateResponseCache } from './responseCacheService.js';
import { streamingServersService, ManagedServerId } from './streamingServersService.js';
import { writeInternalErrorLog } from './errorLogService.js';
import {
  DEFAULT_REMOTE_STREAM_CONFIG,
  RemoteStreamConfig,
  StreamFeatureFlags,
  normalizeRemoteStreamConfig,
} from '../../../lib/sources/remoteStreamConfig.js';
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
  buildGuaranteedFallbackIframes,
  buildProviderEmbedUrl,
  findConfiguredProvider,
  fromRemoteStreamConfig,
  mergeWithDefaultProviders,
  normalizeProviderKey,
  toRemoteStreamConfig,
} from '../../../lib/sources/providers.js';

const SOURCE_CONFIG_SETTING_KEY = 'source_engine_v2_config';
const SOURCE_CACHE_TTL_MS = 10 * 60 * 1000;
const HEAD_TIMEOUT_MS = 3000;
const PROVIDER_TIMEOUT_MS = 4000;
const FAST_MODE_CAP_MS = 2500;
const OVERALL_REQUEST_BUDGET_MS = 8500;
const HEALTH_FAILURE_THRESHOLD = 3;
const HEALTH_SKIP_DURATION_MS = 15 * 60 * 1000;
const COOKIE_JAR_TTL_MS = 20 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  items: NormalizedSourceItem[];
}

interface ProviderFailureState {
  consecutiveFailures: number;
  skipUntil: number;
}

interface HostCookieEntry {
  cookie: string;
  expiresAt: number;
}

const sourceCache = new Map<string, CacheEntry>();
const providerHealthMemory = new Map<string, ProviderFailureState>();
const hostCookieJar = new Map<string, HostCookieEntry>();

let upstreamConsecutiveFailures = 0;
let upstreamSessionIframeOnly = false;
let upstreamCooldownLogged = false;

export function invalidateSourceEngineCache(): void {
  sourceCache.clear();
}

function buildBrowserHeaders(targetUrl: string, extra?: Record<string, string>): Record<string, string> {
  let origin = 'https://flopshow.app';
  let host = '';
  try {
    const parsed = new URL(targetUrl);
    origin = parsed.origin;
    host = parsed.host;
  } catch {
    // keep default origin
  }

  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: `${origin}/`,
    Origin: origin,
    ...(extra || {}),
  };

  if (host) {
    const jarEntry = hostCookieJar.get(host);
    if (jarEntry && jarEntry.expiresAt > Date.now() && !headers['Cookie']) {
      headers['Cookie'] = jarEntry.cookie;
    }
  }

  return headers;
}

function captureCookiesFromResponse(targetUrl: string, res: globalThis.Response): void {
  try {
    const host = new URL(targetUrl).host;
    const rawCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie') as string]
          : [];
    if (rawCookies.length === 0) return;

    const pairs = rawCookies
      .map((c) => c.split(';')[0]?.trim())
      .filter((p): p is string => Boolean(p && p.includes('=')));
    if (pairs.length > 0) {
      hostCookieJar.set(host, {
        cookie: pairs.join('; '),
        expiresAt: Date.now() + COOKIE_JAR_TTL_MS,
      });
    }
  } catch {
    // ignore malformed URL or header errors
  }
}

function shouldSkipProvider(providerId: string): boolean {
  const entry = providerHealthMemory.get(providerId);
  if (!entry) return false;
  if (entry.skipUntil > Date.now()) {
    return true;
  }
  // 15-minute cooldown elapsed -> allow one retry probe
  if (entry.skipUntil > 0 && entry.skipUntil <= Date.now()) {
    entry.skipUntil = 0;
  }
  return false;
}

function recordProviderSuccess(providerId: string): void {
  providerHealthMemory.delete(providerId);
}

function recordProviderFailure(providerId: string): void {
  const prev = providerHealthMemory.get(providerId) || { consecutiveFailures: 0, skipUntil: 0 };
  const nextCount = prev.consecutiveFailures + 1;
  const skipUntil =
    nextCount >= HEALTH_FAILURE_THRESHOLD ? Date.now() + HEALTH_SKIP_DURATION_MS : 0;
  providerHealthMemory.set(providerId, {
    consecutiveFailures: nextCount,
    skipUntil,
  });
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

  const reqHeaders = buildBrowserHeaders(url, headers);

  try {
    const headRes = await fetch(url, {
      method: 'HEAD',
      headers: reqHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });
    captureCookiesFromResponse(url, headRes);

    if (headRes.status >= 200 && headRes.status < 400) {
      return true;
    }

    // Some media CDNs reject HEAD with 405/501; try a 1-byte range GET inside the 4s budget
    if (headRes.status === 405 || headRes.status === 501) {
      const rangeRes = await fetch(url, {
        method: 'GET',
        headers: { ...reqHeaders, Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
      });
      captureCookiesFromResponse(url, rangeRes);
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
  return getOrLoadCached('source_engine:config', async () => {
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

          const mergedProviders = mergeWithDefaultProviders(rawProviders);
          const managedServers = await streamingServersService.getStreamingServersConfig().catch(() => []);
          const managedById = new Map(managedServers.map((m) => [m.id, m]));

          const remoteNormalized = normalizeRemoteStreamConfig({
            configVersion: typeof parsed.configVersion === 'number' ? parsed.configVersion : 1,
            featureFlags: parsed.featureFlags,
            providers: mergedProviders.map((p) => {
              const managed = managedById.get(p.id as ManagedServerId);
              const nexKey =
                p.id === 'nexstream'
                  ? streamingServersService.resolveEffectiveNexStreamKey(managed?.apiKey ?? p.apiKey)
                  : undefined;
              return {
                id: p.id,
                name: managed?.displayName || p.label,
                enabled: managed !== undefined ? managed.enabled : p.enabled,
                priority: managed !== undefined ? managed.priority : p.priority,
                baseUrl: managed?.baseUrl || p.baseUrl,
                allowedHosts: p.allowedHosts ?? [],
                timeoutMs: managed?.timeoutMs || p.timeoutMs || 12000,
                maxAttempts: p.maxAttempts ?? 2,
                cooldownMs: p.cooldownMs ?? 600000,
                defaultParams: p.defaultParams ?? {},
                popupShield: managed !== undefined ? Boolean(managed.popupShield) : Boolean(p.popupShield),
                ...(typeof nexKey === 'string' ? { apiKey: nexKey } : {}),
              };
            }),
          });

          return fromRemoteStreamConfig(remoteNormalized, { strategy, testTmdbId });
        }
      }
    } catch {
      // Fall back cleanly to defaults if table or setting absent
    }

    const managedServers = await streamingServersService.getStreamingServersConfig().catch(() => []);
    const managedById = new Map(managedServers.map((m) => [m.id, m]));
    const fallbackRemote = normalizeRemoteStreamConfig({
      configVersion: DEFAULT_REMOTE_STREAM_CONFIG.configVersion,
      featureFlags: DEFAULT_REMOTE_STREAM_CONFIG.featureFlags,
      providers: DEFAULT_REMOTE_STREAM_CONFIG.providers.map((p) => {
        const managed = managedById.get(p.id as ManagedServerId);
        const nexKey =
          p.id === 'nexstream'
            ? streamingServersService.resolveEffectiveNexStreamKey(managed?.apiKey ?? p.apiKey)
            : undefined;
        return {
          ...p,
          name: managed?.displayName || p.name,
          enabled: managed !== undefined ? managed.enabled : p.enabled,
          priority: managed !== undefined ? managed.priority : p.priority,
          ...(managed?.baseUrl ? { baseUrl: managed.baseUrl } : {}),
          ...(managed?.timeoutMs ? { timeoutMs: managed.timeoutMs } : {}),
          popupShield: managed !== undefined ? Boolean(managed.popupShield) : Boolean(p.popupShield),
          ...(typeof nexKey === 'string' ? { apiKey: nexKey } : {}),
        };
      }),
    });

    return fromRemoteStreamConfig(fallbackRemote, {
      strategy: DEFAULT_SOURCE_ENGINE_CONFIG.strategy,
      testTmdbId: DEFAULT_TEST_TMDB_ID,
    });
  });
}

export async function getPublicRemoteStreamConfig(): Promise<RemoteStreamConfig> {
  const cfg = await getSourceEngineConfig();
  return toRemoteStreamConfig(cfg);
}

export async function saveSourceEngineConfig(next: {
  configVersion?: number;
  strategy?: SourceStrategy;
  featureFlags?: Partial<StreamFeatureFlags>;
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

  const featureFlags: StreamFeatureFlags = {
    enableHindiPrimaryProvider:
      typeof next.featureFlags?.enableHindiPrimaryProvider === 'boolean'
        ? next.featureFlags.enableHindiPrimaryProvider
        : current.featureFlags?.enableHindiPrimaryProvider ?? DEFAULT_REMOTE_STREAM_CONFIG.featureFlags.enableHindiPrimaryProvider,
    enableAutoFailover:
      typeof next.featureFlags?.enableAutoFailover === 'boolean'
        ? next.featureFlags.enableAutoFailover
        : current.featureFlags?.enableAutoFailover ?? DEFAULT_REMOTE_STREAM_CONFIG.featureFlags.enableAutoFailover,
    forceLegacyVidPrime:
      typeof next.featureFlags?.forceLegacyVidPrime === 'boolean'
        ? next.featureFlags.forceLegacyVidPrime
        : current.featureFlags?.forceLegacyVidPrime ?? DEFAULT_REMOTE_STREAM_CONFIG.featureFlags.forceLegacyVidPrime,
    allowManualServerSwitch:
      typeof next.featureFlags?.allowManualServerSwitch === 'boolean'
        ? next.featureFlags.allowManualServerSwitch
        : current.featureFlags?.allowManualServerSwitch ?? DEFAULT_REMOTE_STREAM_CONFIG.featureFlags.allowManualServerSwitch,
  };

  const remote = normalizeRemoteStreamConfig({
    configVersion:
      typeof next.configVersion === 'number' && Number.isFinite(next.configVersion) && next.configVersion >= 1
        ? Math.floor(next.configVersion)
        : (current.configVersion ?? 1),
    featureFlags,
    providers: providers.map((p) => ({
      id: p.id,
      name: p.label,
      enabled: p.enabled,
      priority: p.priority,
      baseUrl: p.baseUrl,
      allowedHosts: p.allowedHosts ?? [],
      timeoutMs: p.timeoutMs ?? 12000,
      maxAttempts: p.maxAttempts ?? 2,
      cooldownMs: p.cooldownMs ?? 600000,
      defaultParams: p.defaultParams ?? {},
      popupShield: Boolean(p.popupShield),
      ...(typeof p.apiKey === 'string' ? { apiKey: p.apiKey } : {}),
    })),
  });

  const normalized: SourceEngineConfig = fromRemoteStreamConfig(remote, { strategy, testTmdbId });
  const serialized = JSON.stringify(normalized);
  const now = new Date().toISOString();

  const db = getAdapter();
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
    [SOURCE_CONFIG_SETTING_KEY, serialized, now]
  );

  // Sync managed streaming_servers_config back so /admin/streaming-servers remains 100% unified
  try {
    const existingManaged = await streamingServersService.getStreamingServersConfig();
    const existingManagedById = new Map(existingManaged.map((m) => [m.id, m]));
    const managedIds: readonly ManagedServerId[] = ['moonflix', 'bingeapi', 'embedwave', 'nexstream'];
    const nextManaged = managedIds.map((id) => {
      const remoteMatch = normalized.providers.find((p) => p.id === id);
      const prevManaged = existingManagedById.get(id);
      return {
        id,
        displayName: remoteMatch?.label || prevManaged?.displayName || id,
        enabled: remoteMatch ? remoteMatch.enabled : prevManaged?.enabled ?? true,
        priority: remoteMatch ? remoteMatch.priority : prevManaged?.priority ?? 99,
        popupShield: remoteMatch ? Boolean(remoteMatch.popupShield) : Boolean(prevManaged?.popupShield),
        ...(remoteMatch?.baseUrl ? { baseUrl: remoteMatch.baseUrl } : {}),
        ...(remoteMatch?.timeoutMs ? { timeoutMs: remoteMatch.timeoutMs } : {}),
        ...(id === 'nexstream'
          ? {
              apiKey:
                typeof remoteMatch?.apiKey === 'string' && remoteMatch.apiKey.trim()
                  ? remoteMatch.apiKey.trim()
                  : prevManaged?.apiKey || '',
            }
          : {}),
      };
    });
    nextManaged.sort((a, b) => a.priority - b.priority);
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      ['streaming_servers_config', JSON.stringify(nextManaged.map((m, idx) => ({ ...m, priority: idx + 1 }))), now]
    );
  } catch (syncErr) {
    console.warn('[sourceEngineService] Failed to sync streaming_servers_config:', syncErr);
  }

  await bumpConfigRevision().catch(() => {});

  // Sync overrides upstream to TMDB-Embed-API if supported (non-blocking)
  if (isSourceEngineConfigured()) {
    try {
      await fetch(`${config.sourceApiUrl}/api/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Upstream may be read-only env-driven; local DB override still applies immediately
    }
  }

  invalidateResponseCache();
  invalidateSourceEngineCache();
  return normalized;
}

export function recordPlayerAnalyticsEvent(payload: Record<string, unknown>): void {
  const eventName = typeof payload.event === 'string' ? payload.event : 'unknown';
  const providerId = typeof payload.providerId === 'string' ? payload.providerId : undefined;
  const tmdbId =
    typeof payload.tmdbId === 'string' || typeof payload.tmdbId === 'number'
      ? String(payload.tmdbId)
      : undefined;

  if (
    eventName === 'provider_failed' ||
    eventName === 'fallback_triggered' ||
    eventName === 'all_providers_failed'
  ) {
    writeInternalErrorLog({
      source: 'player',
      context: `Analytics:${eventName}`,
      tmdbId,
      provider: providerId || (typeof payload.fromProviderId === 'string' ? payload.fromProviderId : undefined),
      message: `Player event ${eventName}: ${typeof payload.reason === 'string' ? payload.reason : JSON.stringify(payload).slice(0, 240)}`,
      meta: payload,
    });
  }
}

export async function recordBrokenStreamReport(report: {
  contentId: string;
  tmdbId?: string;
  imdbId?: string;
  mediaType?: 'movie' | 'tv';
  season?: number;
  episode?: number;
  providerId: string;
  errorReason?: string;
  userId?: string;
}): Promise<void> {
  const entry = {
    id: `rep_${Date.now()}`,
    contentId: String(report.contentId || '').slice(0, 120),
    tmdbId: report.tmdbId ? String(report.tmdbId).slice(0, 40) : null,
    imdbId: report.imdbId ? String(report.imdbId).slice(0, 40) : null,
    mediaType: report.mediaType || 'movie',
    season: report.season ?? null,
    episode: report.episode ?? null,
    providerId: String(report.providerId || 'unknown').slice(0, 40),
    errorReason: String(report.errorReason || 'User reported unplayable stream').slice(0, 300),
    userId: report.userId || null,
    reportedAt: new Date().toISOString(),
  };

  writeInternalErrorLog({
    source: 'player',
    context: 'BrokenStreamReport',
    tmdbId: entry.tmdbId || entry.contentId,
    provider: entry.providerId,
    message: entry.errorReason,
    meta: entry,
  });

  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
      ['broken_stream_reports']
    );
    let list: unknown[] = [];
    if (isRecord(rows?.[0]) && typeof rows[0].value === 'string') {
      try {
        const parsed = JSON.parse(rows[0].value);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = [];
      }
    }
    const nextList = [entry, ...list].slice(0, 50);
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      ['broken_stream_reports', JSON.stringify(nextList), entry.reportedAt]
    );
  } catch {
    // Internal file log already persisted cleanly
  }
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

  for (const key of ['sources', 'streams', 'results', 'data', 'links']) {
    const val = payload[key];
    if (Array.isArray(val)) {
      return val.filter(isRecord);
    }
    if (isRecord(val)) {
      const nested = extractRawSourceList(val);
      if (nested.length > 0) return nested;
    }
  }

  if (isRecord(payload.stream)) {
    const streamUrl = readString(payload.stream, ['playlist', 'url', 'file', 'src']);
    if (streamUrl) {
      return [{ ...payload.stream, url: streamUrl }];
    }
  }

  if (typeof payload.url === 'string' || typeof payload.file === 'string' || typeof payload.link === 'string') {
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
    const rawUrl = readString(raw, ['url', 'playlist', 'streamUrl', 'file', 'link', 'src', 'embedUrl']);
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
      isFallback: false,
      priority: matchedProvider?.priority ?? 999,
      qScore: parseQualityScore(quality),
    });
  });

  normalized.sort((a, b) => {
    const kindRank = (k: SourceKind): number => (k === 'hls' ? 0 : k === 'mp4' ? 1 : 2);
    const kd = kindRank(a.kind) - kindRank(b.kind);
    if (kd !== 0) return kd;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.qScore - a.qScore;
  });

  return normalized.map(({ priority: _p, qScore: _q, ...item }) => item);
}

function buildDirectProviderEmbedUrl(
  providerId: string,
  host: string,
  tmdbId: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number
): string | null {
  return buildProviderEmbedUrl(providerId, tmdbId, type, season, episode, { baseUrl: host });
}

async function probeDirectProvidersWithBudget(
  engineCfg: SourceEngineConfig,
  tmdbId: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number,
  budgetMs: number,
  onlyProviderId?: string
): Promise<NormalizedSourceItem[]> {
  if (budgetMs < 800 || engineCfg.strategy === 'direct-only') {
    return [];
  }

  const eligible = engineCfg.providers.filter((p) => {
    if (onlyProviderId && p.id !== onlyProviderId) return false;
    if (!p.enabled && !onlyProviderId) return false;
    if (!p.supportsIframe) return false;
    if (shouldSkipProvider(p.id)) return false;
    return true;
  });

  if (eligible.length === 0) return [];

  const perProviderTimeout = Math.min(PROVIDER_TIMEOUT_MS, budgetMs);

  const settled = await Promise.all(
    eligible.map(async (provider): Promise<NormalizedSourceItem | null> => {
      const hosts = provider.fallbackHosts && provider.fallbackHosts.length > 0
        ? provider.fallbackHosts
        : [provider.baseUrl];

      for (const host of hosts) {
        const candidateUrl = buildDirectProviderEmbedUrl(
          provider.id,
          host,
          tmdbId,
          type,
          season,
          episode
        );
        if (!candidateUrl) continue;

        try {
          const res = await fetch(candidateUrl, {
            method: 'GET',
            headers: buildBrowserHeaders(candidateUrl),
            redirect: 'follow',
            signal: AbortSignal.timeout(perProviderTimeout),
          });
          captureCookiesFromResponse(candidateUrl, res);
          const snippet = await res.text().catch(() => '');
          const lower = snippet.toLowerCase();
          const isCf =
            (res.headers.get('cf-mitigated') || '').toLowerCase().includes('challenge') ||
            lower.includes('just a moment...') ||
            lower.includes('/cdn-cgi/challenge-platform/');

          if (res.status >= 200 && res.status < 400 && !isCf) {
            recordProviderSuccess(provider.id);
            return {
              id: `${provider.id}-iframe-${tmdbId}`,
              label: provider.label,
              provider: provider.id,
              quality: '1080p',
              kind: 'iframe',
              url: candidateUrl,
              isFallback: false,
            };
          }
        } catch {
          // try next fallback host if present
        }
      }

      recordProviderFailure(provider.id);
      return null;
    })
  );

  return settled.filter((item): item is NormalizedSourceItem => item !== null);
}

function appendGuaranteedFallbacks(
  primarySources: NormalizedSourceItem[],
  tmdbId: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number,
  engineCfg?: SourceEngineConfig
): NormalizedSourceItem[] {
  const fallbacks = buildGuaranteedFallbackIframes(tmdbId, type, season, episode, engineCfg);
  const existingUrls = new Set(primarySources.map((s) => s.url.trim()));

  const providerPriorityMap = new Map<string, number>();
  if (engineCfg?.providers?.length) {
    const orderedCfg = [...engineCfg.providers].sort((a, b) => a.priority - b.priority);
    orderedCfg.forEach((p, idx) => {
      providerPriorityMap.set(p.id, idx + 2);
    });
  }

  const chainRank = (s: NormalizedSourceItem): number => {
    if (s.kind === 'hls') return 0;
    if (s.kind === 'mp4') return 1;
    if (providerPriorityMap.has(s.provider)) {
      return providerPriorityMap.get(s.provider)!;
    }
    return 99;
  };

  const merged = [
    ...primarySources,
    ...fallbacks.filter((fb) => !existingUrls.has(fb.url.trim())),
  ];

  merged.sort((a, b) => chainRank(a) - chainRank(b));
  return merged;
}

export async function resolveSourcesForTitle(params: {
  tmdbId: string;
  type: 'movie' | 'tv';
  season?: number;
  episode?: number;
  bypassCache?: boolean;
  onlyProviderId?: string;
  fast?: boolean;
}): Promise<{
  sources: NormalizedSourceItem[];
  cached: boolean;
  strategy: SourceStrategy;
  upstreamConfigured: boolean;
}> {
  const startedAt = Date.now();
  const engineCfg = await getSourceEngineConfig();
  const s = params.type === 'tv' ? Math.max(1, params.season ?? 1) : 1;
  const e = params.type === 'tv' ? Math.max(1, params.episode ?? 1) : 1;
  const enabledSig = engineCfg.providers
    .map((p) => `${p.id}:${p.priority}:${p.enabled ? 1 : 0}`)
    .join(',');
  const cacheKey = `${params.type}:${params.tmdbId}:${params.type === 'tv' ? s : 0}:${params.type === 'tv' ? e : 0}:${engineCfg.strategy}:${enabledSig}:${params.onlyProviderId || 'all'}`;

  if (!params.bypassCache) {
    const hit = sourceCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now() && hit.items.length > 0) {
      return {
        sources: hit.items,
        cached: true,
        strategy: engineCfg.strategy,
        upstreamConfigured: isSourceEngineConfigured(),
      };
    }
  }

  // Fast mode (FIX 1): return the moment the single highest-priority source resolves, hard cap 2.5s
  if (params.fast) {
    const fastFallback = appendGuaranteedFallbacks([], params.tmdbId, params.type, s, e, engineCfg);

    if (!isSourceEngineConfigured() || upstreamSessionIframeOnly) {
      return {
        sources: fastFallback,
        cached: false,
        strategy: engineCfg.strategy,
        upstreamConfigured: isSourceEngineConfigured(),
      };
    }

    const basePath =
      params.type === 'tv' ? SOURCE_API_ENDPOINTS.tvStreams : SOURCE_API_ENDPOINTS.movieStreams;
    const endpoint = new URL(`${config.sourceApiUrl}${basePath}/${encodeURIComponent(params.tmdbId)}`);
    endpoint.searchParams.set('season', params.type === 'tv' ? String(s) : '');
    endpoint.searchParams.set('episode', params.type === 'tv' ? String(e) : '');
    endpoint.searchParams.set('ENABLE_PROXY', 'true');

    const fastDirectPromise = (async (): Promise<NormalizedSourceItem | null> => {
      try {
        const res = await fetch(endpoint.toString(), {
          method: 'GET',
          headers: { ...buildBrowserHeaders(endpoint.toString()), Accept: 'application/json' },
          signal: AbortSignal.timeout(FAST_MODE_CAP_MS - 300),
        });
        if (!res.ok) return null;
        const payload: unknown = await res.json();
        const candidates = normalizeUpstreamSources(payload, engineCfg, params.onlyProviderId)
          .filter((item) => item.kind !== 'iframe' && !item.label.toLowerCase().includes('10gbps'));
        return candidates[0] || null;
      } catch {
        return null;
      }
    })();

    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), FAST_MODE_CAP_MS);
    });

    const firstDirect = await Promise.race([fastDirectPromise, timeoutPromise]);
    const fastSources = appendGuaranteedFallbacks(
      firstDirect ? [firstDirect] : [],
      params.tmdbId,
      params.type,
      s,
      e,
      engineCfg
    );

    return {
      sources: fastSources,
      cached: false,
      strategy: engineCfg.strategy,
      upstreamConfigured: isSourceEngineConfigured(),
    };
  }

  let verifiedPrimary: NormalizedSourceItem[] = [];

  if (isSourceEngineConfigured() && !upstreamSessionIframeOnly) {
    const basePath =
      params.type === 'tv' ? SOURCE_API_ENDPOINTS.tvStreams : SOURCE_API_ENDPOINTS.movieStreams;
    const endpoint = new URL(`${config.sourceApiUrl}${basePath}/${encodeURIComponent(params.tmdbId)}`);
    endpoint.searchParams.set('season', params.type === 'tv' ? String(s) : '');
    endpoint.searchParams.set('episode', params.type === 'tv' ? String(e) : '');
    endpoint.searchParams.set('ENABLE_PROXY', 'true');
    if (params.onlyProviderId) {
      endpoint.searchParams.set('provider', params.onlyProviderId);
    }

    const reqHeaders: Record<string, string> = {
      ...buildBrowserHeaders(endpoint.toString()),
      Accept: 'application/json',
    };

    const remainingBeforeUpstream = Math.max(1000, OVERALL_REQUEST_BUDGET_MS - (Date.now() - startedAt));
    const upstreamTimeout = Math.min(PROVIDER_TIMEOUT_MS, remainingBeforeUpstream);

    try {
      const upstreamRes = await fetch(endpoint.toString(), {
        method: 'GET',
        headers: reqHeaders,
        signal: AbortSignal.timeout(upstreamTimeout),
      });

      if (upstreamRes.ok) {
        upstreamConsecutiveFailures = 0;
        const payload: unknown = await upstreamRes.json();
        const candidates = normalizeUpstreamSources(payload, engineCfg, params.onlyProviderId);
        const remainingForHead = Math.max(500, OVERALL_REQUEST_BUDGET_MS - (Date.now() - startedAt));

        if (candidates.length > 0 && remainingForHead >= 800) {
          // Prioritize HubCloud / Pixeldrain / HLS direct links before slow 10Gbps mirrors
          const prioritized = [...candidates].sort((a, b) => {
            const aSlow = a.label.toLowerCase().includes('10gbps') ? 1 : 0;
            const bSlow = b.label.toLowerCase().includes('10gbps') ? 1 : 0;
            return aSlow - bSlow;
          });
          const aliveResults = await Promise.all(
            prioritized.slice(0, 8).map(async (item) => ((await isUrlAlive(item.url, item.headers)) ? item : null))
          );
          verifiedPrimary = aliveResults.filter((item): item is NormalizedSourceItem => item !== null);
        }
      } else {
        upstreamConsecutiveFailures += 1;
      }
    } catch {
      upstreamConsecutiveFailures += 1;
    }

    if (upstreamConsecutiveFailures >= HEALTH_FAILURE_THRESHOLD && !upstreamSessionIframeOnly) {
      upstreamSessionIframeOnly = true;
      if (!upstreamCooldownLogged) {
        upstreamCooldownLogged = true;
        console.warn(
          '[SourceEngine] Upstream API failed 3 times in a row; switching to iframe-local mode for the rest of the session.'
        );
      }
    }
  }

  // If upstream API returned 0 results or was cold/unconfigured/tripped, probe live embed providers within remaining budget
  const remainingBudget = OVERALL_REQUEST_BUDGET_MS - (Date.now() - startedAt);
  if (verifiedPrimary.length === 0 && remainingBudget >= 1000 && !upstreamSessionIframeOnly) {
    verifiedPrimary = await probeDirectProvidersWithBudget(
      engineCfg,
      params.tmdbId,
      params.type,
      s,
      e,
      remainingBudget,
      params.onlyProviderId
    );
  }

  const finalSources = appendGuaranteedFallbacks(
    verifiedPrimary,
    params.tmdbId,
    params.type,
    s,
    e,
    engineCfg
  );

  if (sourceCache.size > 300) {
    const oldest = sourceCache.keys().next().value;
    if (oldest) sourceCache.delete(oldest);
  }
  sourceCache.set(cacheKey, {
    expiresAt: Date.now() + SOURCE_CACHE_TTL_MS,
    items: finalSources,
  });

  return {
    sources: finalSources,
    cached: false,
    strategy: engineCfg.strategy,
    upstreamConfigured: isSourceEngineConfigured(),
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
      const mem = providerHealthMemory.get(provider.id);
      if (mem && mem.skipUntil > Date.now()) {
        return {
          providerId: provider.id,
          status: 'offline',
          latencyMs: null,
          checkedAt: now,
          message: 'Cooldown active (15m skip after repeated failures)',
        };
      }

      const hosts =
        provider.fallbackHosts && provider.fallbackHosts.length > 0
          ? provider.fallbackHosts
          : [provider.baseUrl];

      for (const host of hosts) {
        const started = Date.now();
        try {
          const res = await fetch(host, {
            method: 'GET',
            headers: buildBrowserHeaders(host),
            redirect: 'follow',
            signal: AbortSignal.timeout(4000),
          });
          captureCookiesFromResponse(host, res);
          try {
            await res.body?.cancel();
          } catch {
            // ignore body cancel
          }
          const latencyMs = Date.now() - started;
          if (res.status < 400) {
            return {
              providerId: provider.id,
              status: 'healthy',
              latencyMs,
              checkedAt: now,
              message: `HTTP ${res.status}`,
            };
          }
          if (res.status < 500) {
            return {
              providerId: provider.id,
              status: 'degraded',
              latencyMs,
              checkedAt: now,
              message: `HTTP ${res.status}`,
            };
          }
        } catch {
          // try next fallback host
        }
      }

      return {
        providerId: provider.id,
        status: 'offline',
        latencyMs: null,
        checkedAt: now,
        message: 'Unreachable',
      };
    })
  );

  return { upstreamOnline, providers: providerChecks };
}
