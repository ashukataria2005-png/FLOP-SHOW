import lastKnownGoodData from './last-known-good.json' with { type: 'json' };
import {
  ProviderId as AdapterProviderId,
  ProviderRemoteConfig,
  StreamMediaRequest,
} from './StreamSource.js';
import { getStreamAdapter } from './adapters/index.js';
import { resolveCanonicalIds } from './idResolver.js';
import {
  DEFAULT_REMOTE_STREAM_CONFIG,
  RemoteStreamConfig,
  StreamFeatureFlags,
  normalizeRemoteStreamConfig,
} from './remoteStreamConfig.js';

export type SourceStrategy = 'direct-only' | 'direct-then-iframe' | 'iframe-only';

export type SourceKind = 'hls' | 'mp4' | 'iframe';

export type ProviderHealthState = 'healthy' | 'degraded' | 'offline' | 'unknown';

export type ProviderId =
  | AdapterProviderId
  | 'autoembed'
  | 'embedsu'
  | 'vidlink'
  | 'vidsrc'
  | 'vidnest'
  | 'vixsrc'
  | 'vidfast';

export type VidnestCommand =
  | 'play'
  | 'pause'
  | 'seek'
  | 'setVolume'
  | 'mute'
  | 'enterFullscreen';

export interface LastKnownGoodState {
  updatedAt: string;
  playableDirectProviders: string[];
  verifiedIframes: string[];
}

export function getLastKnownGoodState(): LastKnownGoodState {
  return {
    updatedAt: typeof lastKnownGoodData?.updatedAt === 'string' ? lastKnownGoodData.updatedAt : '',
    playableDirectProviders: Array.isArray(lastKnownGoodData?.playableDirectProviders)
      ? lastKnownGoodData.playableDirectProviders
      : [],
    verifiedIframes: Array.isArray(lastKnownGoodData?.verifiedIframes)
      ? lastKnownGoodData.verifiedIframes
      : [],
  };
}

export interface ProviderConfig {
  id: string;
  label: string;
  baseUrl: string;
  fallbackHosts?: string[];
  allowedHosts?: string[];
  priority: number;
  enabled: boolean;
  supportsDirect: boolean;
  supportsIframe: boolean;
  timeoutMs?: number;
  maxAttempts?: number;
  cooldownMs?: number;
  defaultParams?: Record<string, string>;
  apiKey?: string;
  configured?: boolean;
  popupShield?: boolean;
}

export interface NormalizedSourceItem {
  id: string;
  label: string;
  provider: string;
  quality: string;
  kind: SourceKind;
  url: string;
  headers?: Record<string, string>;
  isFallback?: boolean;
}

export interface SourceEngineConfig {
  configVersion?: number;
  strategy: SourceStrategy;
  featureFlags?: StreamFeatureFlags;
  providers: ProviderConfig[];
  testTmdbId: string;
}

export interface ProviderHealthEntry {
  providerId: string;
  status: ProviderHealthState;
  latencyMs: number | null;
  checkedAt: string;
  message?: string;
}

export const SOURCE_API_ENDPOINTS = {
  movieStreams: '/api/streams/movie',
  tvStreams: '/api/streams/series',
  health: '/api/health',
} as const;

export const DEFAULT_SOURCE_API_URL = 'https://flopshow-api.onrender.com';

export const DEFAULT_TEST_TMDB_ID = '27205';

export const DEFAULT_ACCENT_HEX = 'F5A623';

function toProviderConfig(remote: ProviderRemoteConfig): ProviderConfig {
  return {
    id: remote.id,
    label: remote.name,
    baseUrl: remote.baseUrl,
    fallbackHosts: [remote.baseUrl],
    allowedHosts: [...remote.allowedHosts],
    priority: remote.priority,
    enabled: remote.enabled,
    supportsDirect: false,
    supportsIframe: true,
    timeoutMs: remote.timeoutMs,
    maxAttempts: remote.maxAttempts,
    cooldownMs: remote.cooldownMs,
    defaultParams: { ...remote.defaultParams },
    ...(typeof remote.apiKey === 'string' ? { apiKey: remote.apiKey } : {}),
    ...(typeof remote.configured === 'boolean' ? { configured: remote.configured } : {}),
    ...(typeof remote.popupShield === 'boolean' ? { popupShield: remote.popupShield } : {}),
  };
}

export const DEFAULT_PROVIDERS: readonly ProviderConfig[] =
  DEFAULT_REMOTE_STREAM_CONFIG.providers.map(toProviderConfig);

export const PUBLIC_SOURCE_CONFIG_STORAGE_KEY = 'flopshow_public_source_config_v1';

export function getStoredPublicProviders(): ProviderConfig[] {
  try {
    const storage = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage;
    if (storage) {
      const raw = storage.getItem(PUBLIC_SOURCE_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { providers?: Partial<ProviderConfig>[] };
        if (parsed && Array.isArray(parsed.providers) && parsed.providers.length > 0) {
          return mergeWithDefaultProviders(parsed.providers);
        }
      }
    }
  } catch {
    // ignore storage parse failures
  }
  return DEFAULT_PROVIDERS.map((p) => ({
    ...p,
    allowedHosts: p.allowedHosts ? [...p.allowedHosts] : undefined,
    defaultParams: p.defaultParams ? { ...p.defaultParams } : undefined,
  }));
}

export function saveStoredPublicProviders(providers: readonly ProviderConfig[]): void {
  try {
    const storage = (globalThis as { localStorage?: { setItem(key: string, value: string): void } }).localStorage;
    if (storage) {
      storage.setItem(
        PUBLIC_SOURCE_CONFIG_STORAGE_KEY,
        JSON.stringify({ providers })
      );
    }
  } catch {
    // ignore quota errors
  }
}

function isModernAdapterId(id: string): id is AdapterProviderId {
  return id === 'moonflix' || id === 'bingeapi' || id === 'embedwave' || id === 'nexstream' || id === 'vidprime';
}

export function buildProviderEmbedUrl(
  providerId: ProviderId | string,
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  options?: {
    themeHex?: string;
    startAt?: number;
    baseUrl?: string;
    imdbId?: string | null;
    subLang?: string;
    preferredSubServer?: string;
    defaultParams?: Record<string, string>;
    apiKey?: string;
  }
): string {
  const normId = String(providerId || '').trim().toLowerCase();
  if (type !== 'movie' && type !== 'tv') {
    console.warn(`[id-trace] guard rejected invalid media_type="${type}" for provider=${providerId}`);
    return '';
  }

  const canonical = resolveCanonicalIds({
    tmdbId,
    imdbId: options?.imdbId,
  });

  if (isModernAdapterId(normId)) {
    const req: StreamMediaRequest = {
      contentId: canonical.tmdbId || canonical.imdbId || String(tmdbId || ''),
      mediaType: type,
      tmdbId: canonical.tmdbId,
      imdbId: canonical.imdbId,
      season: Math.max(1, season),
      episode: Math.max(1, episode),
      resumeSeconds: options?.startAt,
      subLang: options?.subLang,
      themeColor: options?.themeHex || DEFAULT_ACCENT_HEX,
      preferredSubServer: options?.preferredSubServer,
    };
    const adapter = getStreamAdapter(normId);
    if (!adapter.canResolve(req)) {
      return '';
    }
    const baseCfg =
      DEFAULT_REMOTE_STREAM_CONFIG.providers.find((p) => p.id === normId) ||
      DEFAULT_REMOTE_STREAM_CONFIG.providers[0];
    const effectiveCfg: ProviderRemoteConfig = {
      ...baseCfg,
      baseUrl:
        typeof options?.baseUrl === 'string' && /^https?:\/\//i.test(options.baseUrl.trim())
          ? options.baseUrl.trim().replace(/\/+$/, '')
          : baseCfg.baseUrl,
      defaultParams: {
        ...baseCfg.defaultParams,
        ...(options?.defaultParams || {}),
      },
      apiKey: typeof options?.apiKey === 'string' ? options.apiKey : baseCfg.apiKey,
    };
    return adapter.buildEmbedUrl(req, effectiveCfg).url;
  }

  if (!canonical.isValidTmdb || !canonical.tmdbId) {
    console.warn(`[id-trace] guard rejected non-numeric tmdbId="${tmdbId}" for provider=${providerId}`);
    return '';
  }

  // Fallback legacy adapter route
  return getStreamAdapter('bingeapi').buildEmbedUrl(
    {
      contentId: canonical.tmdbId,
      mediaType: type,
      tmdbId: canonical.tmdbId,
      imdbId: canonical.imdbId,
      season: Math.max(1, season),
      episode: Math.max(1, episode),
      themeColor: options?.themeHex || DEFAULT_ACCENT_HEX,
    },
    DEFAULT_REMOTE_STREAM_CONFIG.providers[0]
  ).url;
}

export function buildProviderChain(
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  options?: {
    themeHex?: string;
    startAt?: number;
    imdbId?: string | null;
    customProviders?: readonly ProviderConfig[];
    customStreamUrl?: string;
    forceLegacyVidPrime?: boolean;
    enableHindiPrimaryProvider?: boolean;
  }
): NormalizedSourceItem[] {
  const results: NormalizedSourceItem[] = [];

  const customUrl = typeof options?.customStreamUrl === 'string' ? options.customStreamUrl.trim() : '';
  if (customUrl) {
    const lower = customUrl.toLowerCase();
    const kind: SourceKind = lower.includes('.m3u8') || lower.includes('mpegurl')
      ? 'hls'
      : /\.(mp4|webm|mkv|mov|m4v)(\?|$)/i.test(lower) || lower.includes('/uploads/')
        ? 'mp4'
        : 'iframe';
    results.push({
      id: 'custom-direct',
      label: 'Direct HD',
      provider: 'direct',
      quality: 'HD',
      kind,
      url: customUrl,
      isFallback: false,
    });
  }

  const canonical = resolveCanonicalIds({
    tmdbId,
    imdbId: options?.imdbId,
  });
  if (!canonical.isValidTmdb && !canonical.isValidImdb) {
    return results;
  }

  const cleanId = encodeURIComponent(canonical.tmdbId || canonical.imdbId || '');
  const configured =
    options?.customProviders && options.customProviders.length > 0
      ? mergeWithDefaultProviders(options.customProviders)
      : getStoredPublicProviders();

  const allowHindiPrimary = options?.enableHindiPrimaryProvider !== false;
  const sortedProviders = [...configured]
    .filter((p) => {
      if (options?.forceLegacyVidPrime && p.id === 'vidprime') return true;
      if (p.id === 'moonflix' && !allowHindiPrimary) return false;
      return p.enabled;
    })
    .sort((a, b) => {
      if (options?.forceLegacyVidPrime) {
        if (a.id === 'vidprime' && b.id !== 'vidprime') return -1;
        if (b.id === 'vidprime' && a.id !== 'vidprime') return 1;
      }
      return a.priority - b.priority;
    });

  const effectiveProviders =
    sortedProviders.length > 0 ? sortedProviders : DEFAULT_PROVIDERS;

  effectiveProviders.forEach((p, idx) => {
    const url = buildProviderEmbedUrl(p.id, canonical.tmdbId || '', type, season, episode, {
      themeHex: options?.themeHex,
      startAt: options?.startAt,
      baseUrl: p.baseUrl,
      imdbId: canonical.imdbId,
      defaultParams: p.defaultParams,
      apiKey: p.apiKey,
    });
    if (!url) return;
    results.push({
      id: `${p.id}-${type}-${cleanId}`,
      label: p.label,
      provider: p.id,
      quality: '1080p',
      kind: 'iframe' as const,
      url,
      isFallback: results.length > 0 && idx > 0,
    });
  });

  return results;
}

export function buildGuaranteedFallbackIframes(
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  engineCfg?: SourceEngineConfig
): NormalizedSourceItem[] {
  return buildProviderChain(tmdbId, type, season, episode, engineCfg ? {
    customProviders: engineCfg.providers,
    forceLegacyVidPrime: engineCfg.featureFlags?.forceLegacyVidPrime,
    enableHindiPrimaryProvider: engineCfg.featureFlags?.enableHindiPrimaryProvider,
  } : undefined);
}

export interface VidnestFrameLike {
  contentWindow?: {
    postMessage(message: unknown, targetOrigin: string): void;
  } | null;
}

export function sendVidnestCommand(
  iframeEl: VidnestFrameLike | null,
  command: VidnestCommand,
  value?: number
): void {
  if (!iframeEl?.contentWindow) return;
  const payload =
    value !== undefined
      ? { type: command, command, value }
      : { type: command, command };
  try {
    iframeEl.contentWindow.postMessage(payload, 'https://vidnest.pro');
  } catch {
    // ignore cross-origin postMessage errors
  }
}

export const DEFAULT_SOURCE_ENGINE_CONFIG: SourceEngineConfig = {
  configVersion: DEFAULT_REMOTE_STREAM_CONFIG.configVersion,
  strategy: 'direct-then-iframe',
  featureFlags: { ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags },
  providers: DEFAULT_PROVIDERS.map((p) => ({
    ...p,
    allowedHosts: p.allowedHosts ? [...p.allowedHosts] : undefined,
    defaultParams: p.defaultParams ? { ...p.defaultParams } : undefined,
  })),
  testTmdbId: DEFAULT_TEST_TMDB_ID,
};

export function normalizeProviderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function findConfiguredProvider(
  rawProviderName: string,
  providers: readonly ProviderConfig[]
): ProviderConfig | undefined {
  const key = normalizeProviderKey(rawProviderName);
  if (!key) return undefined;
  return providers.find(
    (p) =>
      normalizeProviderKey(p.id) === key ||
      normalizeProviderKey(p.label) === key ||
      key.includes(normalizeProviderKey(p.id))
  );
}

export function mergeWithDefaultProviders(
  overrideProviders?: readonly Partial<ProviderConfig>[]
): ProviderConfig[] {
  if (!overrideProviders || overrideProviders.length === 0) {
    return DEFAULT_PROVIDERS.map((p) => ({
      ...p,
      allowedHosts: p.allowedHosts ? [...p.allowedHosts] : undefined,
      defaultParams: p.defaultParams ? { ...p.defaultParams } : undefined,
    }));
  }

  // Automatic migration from legacy vidprime-only or older multi-provider lists
  // to BingeAPI (primary) + EmbedWave (fallback) + VidPrime (legacy rollback).
  const hasModernProvider = overrideProviders.some((p) => {
    const id = typeof p?.id === 'string' ? p.id.trim().toLowerCase() : '';
    return id === 'moonflix' || id === 'bingeapi' || id === 'embedwave' || id === 'nexstream';
  });

  if (!hasModernProvider) {
    const vidprimeOverride = overrideProviders.find(
      (p) => typeof p?.id === 'string' && p.id.trim().toLowerCase() === 'vidprime'
    );
    return DEFAULT_PROVIDERS.map((def) => {
      if (def.id === 'vidprime' && vidprimeOverride) {
        const customUrl =
          typeof vidprimeOverride.baseUrl === 'string' &&
          /^https?:\/\//i.test(vidprimeOverride.baseUrl.trim())
            ? vidprimeOverride.baseUrl.trim().replace(/\/+$/, '')
            : def.baseUrl;
        return {
          ...def,
          baseUrl: customUrl,
          fallbackHosts: [customUrl],
        };
      }
      return {
        ...def,
        allowedHosts: def.allowedHosts ? [...def.allowedHosts] : undefined,
        defaultParams: def.defaultParams ? { ...def.defaultParams } : undefined,
      };
    });
  }

  const byId = new Map<string, ProviderConfig>(
    DEFAULT_PROVIDERS.map((p) => [p.id, { ...p }])
  );

  const ordered: ProviderConfig[] = [];
  const seen = new Set<string>();

  for (const raw of overrideProviders) {
    const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
    if (!id || seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    const base = byId.get(id)!;
    const baseUrl =
      typeof raw.baseUrl === 'string' && /^https?:\/\//i.test(raw.baseUrl.trim())
        ? raw.baseUrl.trim().replace(/\/+$/, '')
        : base.baseUrl;
    const rawHosts = (raw as { allowedHosts?: unknown }).allowedHosts;
    const allowedHosts = Array.isArray(rawHosts)
      ? rawHosts.filter((h): h is string => typeof h === 'string' && h.trim().length > 0).map((h) => h.trim().toLowerCase())
      : base.allowedHosts;

    ordered.push({
      id: base.id,
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : base.label,
      baseUrl,
      fallbackHosts: Array.isArray(raw.fallbackHosts)
        ? raw.fallbackHosts.filter((h): h is string => typeof h === 'string' && /^https?:\/\//i.test(h.trim()))
        : [baseUrl],
      allowedHosts: allowedHosts && allowedHosts.length > 0 ? allowedHosts : base.allowedHosts,
      priority:
        typeof raw.priority === 'number' && Number.isFinite(raw.priority)
          ? raw.priority
          : ordered.length + 1,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      supportsDirect: typeof raw.supportsDirect === 'boolean' ? raw.supportsDirect : base.supportsDirect,
      supportsIframe: typeof raw.supportsIframe === 'boolean' ? raw.supportsIframe : base.supportsIframe,
      timeoutMs:
        typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs >= 3000
          ? Math.floor(raw.timeoutMs)
          : base.timeoutMs,
      maxAttempts:
        typeof raw.maxAttempts === 'number' && Number.isFinite(raw.maxAttempts) && raw.maxAttempts >= 1
          ? Math.min(5, Math.floor(raw.maxAttempts))
          : base.maxAttempts,
      cooldownMs:
        typeof raw.cooldownMs === 'number' && Number.isFinite(raw.cooldownMs) && raw.cooldownMs >= 5000
          ? Math.floor(raw.cooldownMs)
          : base.cooldownMs,
      defaultParams:
        raw.defaultParams && typeof raw.defaultParams === 'object'
          ? { ...raw.defaultParams }
          : base.defaultParams ? { ...base.defaultParams } : undefined,
      ...(typeof raw.apiKey === 'string'
        ? { apiKey: raw.apiKey.trim() }
        : typeof base.apiKey === 'string'
          ? { apiKey: base.apiKey }
          : {}),
      ...(typeof raw.configured === 'boolean'
        ? { configured: raw.configured }
        : typeof base.configured === 'boolean'
          ? { configured: base.configured }
          : {}),
      ...(typeof raw.popupShield === 'boolean'
        ? { popupShield: raw.popupShield }
        : typeof base.popupShield === 'boolean'
          ? { popupShield: base.popupShield }
          : {}),
    });
  }

  for (const def of DEFAULT_PROVIDERS) {
    if (!seen.has(def.id)) {
      ordered.push({
        ...def,
        priority: def.id === 'vidprime' ? 99 : Math.max(ordered.length + 1, def.priority),
        allowedHosts: def.allowedHosts ? [...def.allowedHosts] : undefined,
        defaultParams: def.defaultParams ? { ...def.defaultParams } : undefined,
      });
    }
  }

  return ordered.sort((a, b) => a.priority - b.priority);
}

export function toRemoteStreamConfig(cfg: Partial<SourceEngineConfig> | undefined): RemoteStreamConfig {
  const mergedProviders = mergeWithDefaultProviders(cfg?.providers);
  return normalizeRemoteStreamConfig({
    configVersion: cfg?.configVersion ?? DEFAULT_REMOTE_STREAM_CONFIG.configVersion,
    featureFlags: cfg?.featureFlags ?? DEFAULT_REMOTE_STREAM_CONFIG.featureFlags,
    providers: mergedProviders.map((p) => ({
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
      ...(typeof p.apiKey === 'string' ? { apiKey: p.apiKey } : {}),
      ...(typeof p.configured === 'boolean' ? { configured: p.configured } : {}),
      ...(typeof p.popupShield === 'boolean' ? { popupShield: p.popupShield } : {}),
    })),
  });
}

export function fromRemoteStreamConfig(
  remote: RemoteStreamConfig,
  extra?: { strategy?: SourceStrategy; testTmdbId?: string }
): SourceEngineConfig {
  return {
    configVersion: remote.configVersion,
    strategy: extra?.strategy ?? DEFAULT_SOURCE_ENGINE_CONFIG.strategy,
    featureFlags: { ...remote.featureFlags },
    providers: remote.providers.map(toProviderConfig),
    testTmdbId: extra?.testTmdbId ?? DEFAULT_TEST_TMDB_ID,
  };
}
