import lastKnownGoodData from './last-known-good.json' with { type: 'json' };

export type SourceStrategy = 'direct-only' | 'direct-then-iframe' | 'iframe-only';

export type SourceKind = 'hls' | 'mp4' | 'iframe';

export type ProviderHealthState = 'healthy' | 'degraded' | 'offline' | 'unknown';

export type ProviderId =
  | 'autoembed'
  | 'embedsu'
  | 'vidlink'
  | 'vidsrc'
  | 'vidprime'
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
  priority: number;
  enabled: boolean;
  supportsDirect: boolean;
  supportsIframe: boolean;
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
  strategy: SourceStrategy;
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

export const DEFAULT_PROVIDERS: readonly ProviderConfig[] = [
  {
    id: 'vidprime',
    label: 'vidprime',
    baseUrl: 'https://vidprime.top',
    fallbackHosts: ['https://vidprime.top'],
    priority: 1,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
];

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
  return DEFAULT_PROVIDERS.map((p) => ({ ...p }));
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

export function buildProviderEmbedUrl(
  providerId: ProviderId | string,
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  options?: { themeHex?: string; startAt?: number; baseUrl?: string }
): string {
  const rawTrimmed = String(tmdbId ?? '').trim();
  if (!/^\d+$/.test(rawTrimmed)) {
    console.warn(`[id-trace] guard rejected non-numeric tmdbId="${rawTrimmed}" for provider=${providerId}`);
    return '';
  }
  if (type !== 'movie' && type !== 'tv') {
    console.warn(`[id-trace] guard rejected invalid media_type="${type}" for provider=${providerId}`);
    return '';
  }

  const cleanId = encodeURIComponent(rawTrimmed);
  const s = Math.max(1, season);
  const e = Math.max(1, episode);
  const theme = (options?.themeHex || DEFAULT_ACCENT_HEX).replace(/^#/, '');
  const customBase =
    typeof options?.baseUrl === 'string' && /^https?:\/\//i.test(options.baseUrl.trim())
      ? options.baseUrl.trim().replace(/\/+$/, '')
      : '';
  const startAt =
    typeof options?.startAt === 'number' && Number.isFinite(options.startAt) && options.startAt > 5
      ? Math.floor(options.startAt)
      : 0;

  let builtUrl = '';
  switch (providerId) {
    case 'autoembed': {
      const origin = customBase || 'https://player.autoembed.cc';
      builtUrl =
        type === 'tv'
          ? `${origin}/embed/tv/${cleanId}/${s}/${e}`
          : `${origin}/embed/movie/${cleanId}`;
      break;
    }
    case 'embedsu': {
      const origin = customBase || 'https://embed.su';
      builtUrl =
        type === 'tv'
          ? `${origin}/embed/tv/${cleanId}/${s}/${e}`
          : `${origin}/embed/movie/${cleanId}`;
      break;
    }
    case 'vidsrc': {
      const origin = customBase || 'https://vidsrc.cc';
      builtUrl =
        type === 'tv'
          ? `${origin}/v2/embed/tv/${cleanId}/${s}/${e}`
          : `${origin}/v2/embed/movie/${cleanId}`;
      break;
    }
    case 'vidprime': {
      const origin = customBase || 'https://vidprime.top';
      const base =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      const qs = new URLSearchParams({ autoplay: '1', theme });
      if (type === 'tv') {
        qs.set('episodes', '1');
        qs.set('autonext', '1');
      }
      builtUrl = `${base}?${qs.toString()}`;
      break;
    }
    case 'vidnest': {
      const origin = customBase || 'https://vidnest.pro';
      const base =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      const qs = new URLSearchParams({ autoplay: '1', theme });
      if (type === 'tv') {
        qs.set('episodes', '1');
        qs.set('autonext', '1');
      }
      if (startAt > 0) {
        qs.set('startAt', String(startAt));
      }
      builtUrl = `${base}?${qs.toString()}`;
      break;
    }
    case 'vixsrc': {
      const origin = customBase || 'https://vixsrc.to';
      const base =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      builtUrl = `${base}?autoplay=true`;
      break;
    }
    case 'vidfast': {
      const origin = customBase || 'https://vidfast.in';
      builtUrl =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      break;
    }
    case 'vidlink': {
      const origin = customBase || 'https://vidlink.pro';
      const base =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      const qs = new URLSearchParams({ primaryColor: theme, autoplay: 'true' });
      builtUrl = `${base}?${qs.toString()}`;
      break;
    }
    default: {
      const origin = customBase || 'https://vidprime.top';
      const base =
        type === 'tv'
          ? `${origin}/tv/${cleanId}/${s}/${e}`
          : `${origin}/movie/${cleanId}`;
      const qs = new URLSearchParams({ autoplay: '1', theme });
      if (type === 'tv') {
        qs.set('episodes', '1');
        qs.set('autonext', '1');
      }
      builtUrl = `${base}?${qs.toString()}`;
      break;
    }
  }

  if (
    (type === 'movie' && builtUrl.includes('/tv/')) ||
    (type === 'tv' && builtUrl.includes('/movie/'))
  ) {
    console.error(`[id-trace] guard mismatch: type=${type} produced incompatible URL "${builtUrl}"`);
    return '';
  }

  return builtUrl;
}

export function buildProviderChain(
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  options?: {
    themeHex?: string;
    startAt?: number;
    customProviders?: readonly ProviderConfig[];
    customStreamUrl?: string;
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

  const rawTrimmed = String(tmdbId ?? '').trim();
  if (!/^\d+$/.test(rawTrimmed)) {
    return results;
  }

  const cleanId = encodeURIComponent(rawTrimmed);
  const configured =
    options?.customProviders && options.customProviders.length > 0
      ? mergeWithDefaultProviders(options.customProviders)
      : getStoredPublicProviders();

  const activeProviders = configured
    .filter((p) => p.enabled)
    .sort((a, b) => a.priority - b.priority);

  const effectiveProviders =
    activeProviders.length > 0 ? activeProviders : DEFAULT_PROVIDERS;

  effectiveProviders.forEach((p, idx) => {
    const url = buildProviderEmbedUrl(p.id, rawTrimmed, type, season, episode, {
      themeHex: options?.themeHex,
      startAt: options?.startAt,
      baseUrl: p.baseUrl,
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
  episode = 1
): NormalizedSourceItem[] {
  return buildProviderChain(tmdbId, type, season, episode);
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
  strategy: 'direct-then-iframe',
  providers: DEFAULT_PROVIDERS.map((p) => ({ ...p })),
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
    return DEFAULT_PROVIDERS.map((p) => ({ ...p }));
  }

  // Always normalize to VidPrime as sole default embed provider (preserving admin baseUrl if explicitly customized for vidprime)
  const vidprimeOverride = overrideProviders.find(
    (p) => typeof p?.id === 'string' && p.id.trim().toLowerCase() === 'vidprime'
  );
  if (!vidprimeOverride || overrideProviders.some((p) => ['autoembed', 'embedsu', 'vidsrc', 'vidlink'].includes(String(p?.id || '').toLowerCase()))) {
    if (vidprimeOverride && typeof vidprimeOverride.baseUrl === 'string' && /^https?:\/\//i.test(vidprimeOverride.baseUrl.trim())) {
      const def = DEFAULT_PROVIDERS[0];
      return [{
        ...def,
        baseUrl: vidprimeOverride.baseUrl.trim().replace(/\/+$/, ''),
        enabled: typeof vidprimeOverride.enabled === 'boolean' ? vidprimeOverride.enabled : true,
        priority: 1,
      }];
    }
    return DEFAULT_PROVIDERS.map((p) => ({ ...p }));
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
    ordered.push({
      id: base.id,
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : base.label,
      baseUrl:
        typeof raw.baseUrl === 'string' && /^https?:\/\//i.test(raw.baseUrl.trim())
          ? raw.baseUrl.trim().replace(/\/+$/, '')
          : base.baseUrl,
      fallbackHosts: Array.isArray(raw.fallbackHosts)
        ? raw.fallbackHosts.filter((h): h is string => typeof h === 'string' && /^https?:\/\//i.test(h.trim()))
        : base.fallbackHosts,
      priority:
        typeof raw.priority === 'number' && Number.isFinite(raw.priority)
          ? raw.priority
          : ordered.length + 1,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      supportsDirect: typeof raw.supportsDirect === 'boolean' ? raw.supportsDirect : base.supportsDirect,
      supportsIframe: typeof raw.supportsIframe === 'boolean' ? raw.supportsIframe : base.supportsIframe,
    });
  }

  for (const def of DEFAULT_PROVIDERS) {
    if (!seen.has(def.id)) {
      ordered.push({ ...def, priority: ordered.length + 1 });
    }
  }

  return ordered
    .sort((a, b) => a.priority - b.priority)
    .map((p, idx) => ({ ...p, priority: idx + 1 }));
}
