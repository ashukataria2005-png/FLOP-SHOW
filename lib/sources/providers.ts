import lastKnownGoodData from './last-known-good.json' with { type: 'json' };

export type SourceStrategy = 'direct-only' | 'direct-then-iframe' | 'iframe-only';

export type SourceKind = 'hls' | 'mp4' | 'iframe';

export type SandboxProfile = 'strict' | 'permissive';

export type ProviderHealthState = 'healthy' | 'degraded' | 'offline' | 'unknown';

export const STRICT_IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-presentation allow-forms';

export const PERMISSIVE_IFRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-presentation allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-top-navigation-by-user-activation';

export interface LastKnownGoodState {
  updatedAt: string;
  playableDirectProviders: string[];
  verifiedIframes: string[];
}

const LAST_KNOWN_GOOD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
  sandboxProfile?: SandboxProfile;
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
  sandboxProfile?: SandboxProfile;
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

export const DEFAULT_SOURCE_API_URL = 'https://flopshow-api.onrender.com';

export const SOURCE_API_ENDPOINTS = {
  movieStreams: '/api/streams/movie',
  tvStreams: '/api/streams/series',
  health: '/api/health',
} as const;

export const DEFAULT_TEST_TMDB_ID = '27205';

export const DEFAULT_PROVIDERS: readonly ProviderConfig[] = [
  {
    id: '4khdhub',
    label: '4KHDHub Direct',
    baseUrl: 'https://flopshow-api.onrender.com',
    fallbackHosts: ['https://flopshow-api.onrender.com'],
    priority: 1,
    enabled: true,
    supportsDirect: true,
    supportsIframe: false,
    sandboxProfile: 'strict',
  },
  {
    id: 'vidsrc',
    label: 'VidSrc',
    baseUrl: 'https://vidsrc.pm',
    fallbackHosts: ['https://vidsrc.pm'],
    priority: 2,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
    sandboxProfile: 'strict',
  },
  {
    id: '2embed',
    label: '2Embed',
    baseUrl: 'https://www.2embed.cc',
    fallbackHosts: ['https://www.2embed.cc'],
    priority: 3,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
    sandboxProfile: 'permissive',
  },
  {
    id: 'vidfast',
    label: 'VidFast',
    baseUrl: 'https://vidfast.pro',
    fallbackHosts: ['https://vidfast.pro', 'https://vidfast.vc'],
    priority: 4,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
    sandboxProfile: 'permissive',
  },
  {
    id: 'vidlink',
    label: 'VidLink',
    baseUrl: 'https://vidlink.pro',
    fallbackHosts: ['https://vidlink.pro'],
    priority: 5,
    enabled: true,
    supportsDirect: true,
    supportsIframe: true,
    sandboxProfile: 'permissive',
  },
];

export function getProviderSandboxProfile(providerId: string): SandboxProfile {
  const key = normalizeProviderKey(providerId);
  if (key === 'vidsrc' || key === '4khdhub' || key === 'direct') {
    return 'strict';
  }
  return 'permissive';
}

export function buildGuaranteedFallbackIframes(
  tmdbId: string,
  type: 'movie' | 'tv',
  season = 1,
  episode = 1
): NormalizedSourceItem[] {
  const cleanId = encodeURIComponent(tmdbId.trim());
  const s = Math.max(1, season);
  const e = Math.max(1, episode);

  const lkg = getLastKnownGoodState();
  const parsedTs = Date.parse(lkg.updatedAt);
  const isFresh24h = Number.isFinite(parsedTs) && Date.now() - parsedTs <= LAST_KNOWN_GOOD_MAX_AGE_MS;

  const allowedIframes = new Set<string>(
    isFresh24h && lkg.verifiedIframes.length > 0
      ? lkg.verifiedIframes
      : ['vidsrc', 'vixsrc', 'vidlink']
  );

  const out: NormalizedSourceItem[] = [];

  // 1. Strict clean iframe first: vidsrc.pm
  if (allowedIframes.has('vidsrc')) {
    const vidsrcUrl =
      type === 'tv'
        ? `https://vidsrc.pm/embed/tv/${cleanId}/${s}/${e}`
        : `https://vidsrc.pm/embed/movie/${cleanId}`;
    out.push({
      id: `fallback-vidsrc-${type}-${cleanId}`,
      label: 'VidSrc',
      provider: 'vidsrc',
      quality: '1080p',
      kind: 'iframe',
      url: vidsrcUrl,
      isFallback: true,
      sandboxProfile: 'strict',
    });
  }

  // 2. Permissive iframe: vixsrc.to (requires allow-top-navigation-by-user-activation)
  if (allowedIframes.has('vixsrc')) {
    const vixsrcUrl =
      type === 'tv'
        ? `https://vixsrc.to/tv/${cleanId}/${s}/${e}`
        : `https://vixsrc.to/movie/${cleanId}`;
    out.push({
      id: `fallback-vixsrc-${type}-${cleanId}`,
      label: 'VixSrc',
      provider: 'vixsrc',
      quality: '1080p',
      kind: 'iframe',
      url: vixsrcUrl,
      isFallback: true,
      sandboxProfile: 'permissive',
    });
  }

  // 3. Permissive iframe: 2embed.cc
  if (allowedIframes.has('2embed')) {
    const embed2Url =
      type === 'tv'
        ? `https://www.2embed.cc/embedtv/${cleanId}&s=${s}&e=${e}`
        : `https://www.2embed.cc/embed/${cleanId}`;
    out.push({
      id: `fallback-2embed-${type}-${cleanId}`,
      label: '2Embed',
      provider: '2embed',
      quality: '1080p',
      kind: 'iframe',
      url: embed2Url,
      isFallback: true,
      sandboxProfile: 'permissive',
    });
  }

  // 4. VidLink strictly last (in-player banner ads)
  if (allowedIframes.has('vidlink')) {
    const vidlinkUrl =
      type === 'tv'
        ? `https://vidlink.pro/tv/${cleanId}/${s}/${e}`
        : `https://vidlink.pro/movie/${cleanId}`;
    out.push({
      id: `fallback-vidlink-${type}-${cleanId}`,
      label: 'VidLink',
      provider: 'vidlink',
      quality: '1080p',
      kind: 'iframe',
      url: vidlinkUrl,
      isFallback: true,
      sandboxProfile: 'permissive',
    });
  }

  return out;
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

  const byId = new Map<string, ProviderConfig>(
    DEFAULT_PROVIDERS.map((p) => [p.id, { ...p }])
  );

  const ordered: ProviderConfig[] = [];
  const seen = new Set<string>();

  for (const raw of overrideProviders) {
    const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const base = byId.get(id);
    if (base) {
      ordered.push({
        id: base.id,
        label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : base.label,
        baseUrl: typeof raw.baseUrl === 'string' && /^https?:\/\//i.test(raw.baseUrl.trim())
          ? raw.baseUrl.trim().replace(/\/+$/, '')
          : base.baseUrl,
        fallbackHosts: Array.isArray(raw.fallbackHosts)
          ? raw.fallbackHosts.filter((h): h is string => typeof h === 'string' && /^https?:\/\//i.test(h.trim()))
          : base.fallbackHosts,
        priority: typeof raw.priority === 'number' && Number.isFinite(raw.priority)
          ? raw.priority
          : ordered.length + 1,
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
        supportsDirect: typeof raw.supportsDirect === 'boolean' ? raw.supportsDirect : base.supportsDirect,
        supportsIframe: typeof raw.supportsIframe === 'boolean' ? raw.supportsIframe : base.supportsIframe,
      });
    } else if (typeof raw.baseUrl === 'string' && /^https?:\/\//i.test(raw.baseUrl.trim())) {
      ordered.push({
        id,
        label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : id,
        baseUrl: raw.baseUrl.trim().replace(/\/+$/, ''),
        priority: typeof raw.priority === 'number' && Number.isFinite(raw.priority)
          ? raw.priority
          : ordered.length + 1,
        enabled: raw.enabled !== false,
        supportsDirect: raw.supportsDirect !== false,
        supportsIframe: raw.supportsIframe !== false,
      });
    }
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
