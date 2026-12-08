export type SourceStrategy = 'direct-only' | 'direct-then-iframe' | 'iframe-only';

export type SourceKind = 'hls' | 'mp4' | 'iframe';

export type ProviderHealthState = 'healthy' | 'degraded' | 'offline' | 'unknown';

export interface ProviderConfig {
  id: string;
  label: string;
  baseUrl: string;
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
  tvStreams: '/api/streams/tv',
  health: '/health',
} as const;

export const DEFAULT_TEST_TMDB_ID = '27205';

export const DEFAULT_PROVIDERS: readonly ProviderConfig[] = [
  {
    id: 'vidlink',
    label: 'VidLink Direct',
    baseUrl: 'https://vidlink.pro',
    priority: 1,
    enabled: true,
    supportsDirect: true,
    supportsIframe: false,
  },
  {
    id: 'vidfast',
    label: 'VidFast Direct',
    baseUrl: 'https://vidfast.pro',
    priority: 2,
    enabled: true,
    supportsDirect: true,
    supportsIframe: false,
  },
  {
    id: 'vixsrc',
    label: 'VixSrc Direct',
    baseUrl: 'https://vixsrc.to',
    priority: 3,
    enabled: true,
    supportsDirect: true,
    supportsIframe: false,
  },
  {
    id: 'rivestream',
    label: 'RiveStream',
    baseUrl: 'https://rivestream.org',
    priority: 4,
    enabled: true,
    supportsDirect: true,
    supportsIframe: true,
  },
  {
    id: 'vidcloud',
    label: 'VidCloud',
    baseUrl: 'https://vidcloud.pro',
    priority: 5,
    enabled: true,
    supportsDirect: true,
    supportsIframe: true,
  },
  {
    id: 'vidsrc',
    label: 'VidSrc Fallback',
    baseUrl: 'https://vidsrc.cc',
    priority: 6,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
  {
    id: '2embed',
    label: '2Embed Fallback',
    baseUrl: 'https://www.2embed.cc',
    priority: 7,
    enabled: true,
    supportsDirect: false,
    supportsIframe: true,
  },
];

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
