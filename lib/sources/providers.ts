import lastKnownGoodData from './last-known-good.json' with { type: 'json' };

export type SourceStrategy = 'direct-only' | 'direct-then-iframe' | 'iframe-only';

export type SourceKind = 'hls' | 'mp4' | 'iframe';

export type ProviderHealthState = 'healthy' | 'degraded' | 'offline' | 'unknown';

export type ProviderId = 'vidprime' | 'vidnest' | 'vixsrc' | 'vidfast' | 'vidlink';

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
    id: 'vidlink',
    label: 'vidlink',
    baseUrl: 'https://vidlink.pro',
    fallbackHosts: ['https://vidlink.pro'],
    priority: 1,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
  {
    id: 'vidprime',
    label: 'vidprime',
    baseUrl: 'https://vidprime.top',
    fallbackHosts: ['https://vidprime.top'],
    priority: 2,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
  {
    id: 'vidnest',
    label: 'vidnest',
    baseUrl: 'https://vidnest.pro',
    fallbackHosts: ['https://vidnest.pro'],
    priority: 3,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
  {
    id: 'vixsrc',
    label: 'vixsrc',
    baseUrl: 'https://vixsrc.to',
    fallbackHosts: ['https://vixsrc.to'],
    priority: 4,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
  {
    id: 'vidfast',
    label: 'vidfast',
    baseUrl: 'https://vidfast.in',
    fallbackHosts: ['https://vidfast.in'],
    priority: 5,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
];

export function buildProviderEmbedUrl(
  providerId: ProviderId | string,
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1,
  options?: { themeHex?: string; startAt?: number }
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
  const startAt =
    typeof options?.startAt === 'number' && Number.isFinite(options.startAt) && options.startAt > 5
      ? Math.floor(options.startAt)
      : 0;

  let builtUrl = '';
  switch (providerId) {
    case 'vidprime': {
      const base =
        type === 'tv'
          ? `https://vidprime.top/tv/${cleanId}/${s}/${e}`
          : `https://vidprime.top/movie/${cleanId}`;
      const qs = new URLSearchParams({ autoplay: '1', theme });
      if (type === 'tv') {
        qs.set('episodes', '1');
        qs.set('autonext', '1');
      }
      builtUrl = `${base}?${qs.toString()}`;
      break;
    }
    case 'vidnest': {
      const base =
        type === 'tv'
          ? `https://vidnest.pro/tv/${cleanId}/${s}/${e}`
          : `https://vidnest.pro/movie/${cleanId}`;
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
      const base =
        type === 'tv'
          ? `https://vixsrc.to/tv/${cleanId}/${s}/${e}`
          : `https://vixsrc.to/movie/${cleanId}`;
      builtUrl = `${base}?autoplay=true`;
      break;
    }
    case 'vidfast':
      builtUrl =
        type === 'tv'
          ? `https://vidfast.in/tv/${cleanId}/${s}/${e}`
          : `https://vidfast.in/movie/${cleanId}`;
      break;
    case 'vidlink':
    default: {
      const base =
        type === 'tv'
          ? `https://vidlink.pro/tv/${cleanId}/${s}/${e}`
          : `https://vidlink.pro/movie/${cleanId}`;
      const qs = new URLSearchParams({ primaryColor: theme, autoplay: 'true' });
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
  options?: { themeHex?: string; startAt?: number }
): NormalizedSourceItem[] {
  const rawTrimmed = String(tmdbId ?? '').trim();
  if (!/^\d+$/.test(rawTrimmed)) {
    return [];
  }
  const cleanId = encodeURIComponent(rawTrimmed);
  return DEFAULT_PROVIDERS.map((p, idx) => ({
    id: `${p.id}-${type}-${cleanId}`,
    label: p.label,
    provider: p.id,
    quality: '1080p',
    kind: 'iframe' as const,
    url: buildProviderEmbedUrl(p.id, rawTrimmed, type, season, episode, options),
    isFallback: idx > 0,
  })).filter((entry) => Boolean(entry.url));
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
  strategy: 'iframe-only',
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
