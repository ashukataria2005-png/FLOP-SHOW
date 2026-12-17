import { ProviderId, ProviderRemoteConfig } from './StreamSource.js';

export interface StreamFeatureFlags {
  enableHindiPrimaryProvider: boolean;
  enableAutoFailover: boolean;
  forceLegacyVidPrime: boolean;
  allowManualServerSwitch: boolean;
}

export interface RemoteStreamConfig {
  configVersion: number;
  featureFlags: StreamFeatureFlags;
  providers: ProviderRemoteConfig[];
}

export const REMOTE_STREAM_CONFIG_STORAGE_KEY = 'flopshow_remote_stream_config_v1';

export const DEFAULT_REMOTE_STREAM_CONFIG: RemoteStreamConfig = {
  configVersion: 1,
  featureFlags: {
    enableHindiPrimaryProvider: true,
    enableAutoFailover: true,
    forceLegacyVidPrime: false,
    allowManualServerSwitch: true,
  },
  providers: [
    {
      id: 'moonflix',
      name: 'Server 1',
      enabled: true,
      priority: 1,
      baseUrl: 'https://vidout.pages.dev',
      allowedHosts: [
        'vidout.pages.dev',
        'player.moonflix.website',
        'peachify.net',
        'rozgarlelo.modiplay.xyz',
        'nxsha.space',
        'gzip.rousav.tech',
        'img.rousav.tech',
        'moon2377-001-site1.itempurl.com',
      ],
      timeoutMs: 10000,
      maxAttempts: 2,
      cooldownMs: 600_000,
      defaultParams: {},
    },
    {
      id: 'bingeapi',
      name: 'Server 2',
      enabled: true,
      priority: 2,
      baseUrl: 'https://bingeapi.st',
      allowedHosts: ['bingeapi.st', 'www.bingeapi.st'],
      timeoutMs: 12000,
      maxAttempts: 2,
      cooldownMs: 600000,
      defaultParams: {
        theme: 'dark',
        autoplay: '0',
        welcome: '1',
        episodes: '0',
        title: '0',
      },
    },
    {
      id: 'embedwave',
      name: 'Server 3',
      enabled: true,
      priority: 3,
      baseUrl: 'https://embedwave.cc',
      allowedHosts: ['embedwave.cc', 'www.embedwave.cc'],
      timeoutMs: 12000,
      maxAttempts: 2,
      cooldownMs: 600000,
      defaultParams: {
        nobrand: '1',
        autoplay: '0',
      },
    },
    {
      id: 'nexstream',
      name: 'Server 4',
      enabled: true,
      priority: 4,
      baseUrl: 'https://api.codespecters.com',
      allowedHosts: ['api.codespecters.com'],
      timeoutMs: 12000,
      maxAttempts: 2,
      cooldownMs: 600000,
      defaultParams: {},
      apiKey: '',
    },
    {
      id: 'vidprime',
      name: 'VidPrime (Legacy)',
      enabled: false,
      priority: 99,
      baseUrl: 'https://vidprime.top',
      allowedHosts: ['vidprime.top', 'www.vidprime.top'],
      timeoutMs: 12000,
      maxAttempts: 2,
      cooldownMs: 600000,
      defaultParams: {},
    },
  ],
};

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function getBrowserStorage(): StorageLike | undefined {
  return (globalThis as { localStorage?: StorageLike }).localStorage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneDefaultConfig(): RemoteStreamConfig {
  return {
    configVersion: DEFAULT_REMOTE_STREAM_CONFIG.configVersion,
    featureFlags: { ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags },
    providers: DEFAULT_REMOTE_STREAM_CONFIG.providers.map((p) => ({
      ...p,
      allowedHosts: [...p.allowedHosts],
      defaultParams: { ...p.defaultParams },
    })),
  };
}

function normalizeProviderId(raw: unknown): ProviderId | null {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'moonflix' || s === 'bingeapi' || s === 'embedwave' || s === 'nexstream' || s === 'vidprime') {
    return s;
  }
  return null;
}

function normalizeStreamFeatureFlags(
  rawFlags: Record<string, unknown>,
  defaults: StreamFeatureFlags
): StreamFeatureFlags {
  return {
    enableHindiPrimaryProvider:
      typeof rawFlags.enableHindiPrimaryProvider === 'boolean'
        ? rawFlags.enableHindiPrimaryProvider
        : defaults.enableHindiPrimaryProvider,
    enableAutoFailover:
      typeof rawFlags.enableAutoFailover === 'boolean'
        ? rawFlags.enableAutoFailover
        : defaults.enableAutoFailover,
    forceLegacyVidPrime:
      typeof rawFlags.forceLegacyVidPrime === 'boolean'
        ? rawFlags.forceLegacyVidPrime
        : defaults.forceLegacyVidPrime,
    allowManualServerSwitch:
      typeof rawFlags.allowManualServerSwitch === 'boolean'
        ? rawFlags.allowManualServerSwitch
        : defaults.allowManualServerSwitch,
  };
}

function sanitizeBaseUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : fallback;
}

function sanitizeAllowedHosts(rawHosts: unknown, baseUrl: string, fallbackHosts: string[]): string[] {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    // ignore URL parse issues
  }
  if (Array.isArray(rawHosts)) {
    for (const item of rawHosts) {
      if (typeof item === 'string' && item.trim()) {
        hosts.add(item.trim().toLowerCase());
      }
    }
  } else {
    for (const item of fallbackHosts) {
      hosts.add(item.toLowerCase());
    }
  }
  return hosts.size > 0 ? Array.from(hosts) : [...fallbackHosts];
}

function sanitizeParams(raw: unknown, fallback: Record<string, string>): Record<string, string> {
  if (!isRecord(raw)) return { ...fallback };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && k.trim() && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) {
      out[k.trim()] = String(v);
    }
  }
  return out;
}

export function normalizeRemoteStreamConfig(raw?: unknown): RemoteStreamConfig {
  const def = cloneDefaultConfig();
  if (!isRecord(raw)) return def;

  const rawFlags = isRecord(raw.featureFlags) ? raw.featureFlags : {};
  const featureFlags = normalizeStreamFeatureFlags(rawFlags, def.featureFlags);

  const defaultsById = new Map<ProviderId, ProviderRemoteConfig>(
    def.providers.map((p) => [p.id, p])
  );

  const rawProviders = Array.isArray(raw.providers) ? raw.providers : [];
  const merged: ProviderRemoteConfig[] = [];
  const seen = new Set<ProviderId>();

  for (const entry of rawProviders) {
    if (!isRecord(entry)) continue;
    const id = normalizeProviderId(entry.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const base = defaultsById.get(id)!;
    const baseUrl = sanitizeBaseUrl(entry.baseUrl, base.baseUrl);
    const timeoutMs =
      typeof entry.timeoutMs === 'number' && Number.isFinite(entry.timeoutMs) && entry.timeoutMs >= 3000
        ? Math.floor(entry.timeoutMs)
        : base.timeoutMs;
    const maxAttempts =
      typeof entry.maxAttempts === 'number' && Number.isFinite(entry.maxAttempts) && entry.maxAttempts >= 1
        ? Math.min(5, Math.floor(entry.maxAttempts))
        : base.maxAttempts;
    const cooldownMs =
      typeof entry.cooldownMs === 'number' && Number.isFinite(entry.cooldownMs) && entry.cooldownMs >= 5000
        ? Math.floor(entry.cooldownMs)
        : base.cooldownMs;

    merged.push({
      id,
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : base.name,
      enabled: typeof entry.enabled === 'boolean' ? entry.enabled : base.enabled,
      priority:
        typeof entry.priority === 'number' && Number.isFinite(entry.priority)
          ? Math.floor(entry.priority)
          : base.priority,
      baseUrl,
      allowedHosts: sanitizeAllowedHosts(entry.allowedHosts, baseUrl, base.allowedHosts),
      timeoutMs,
      maxAttempts,
      cooldownMs,
      defaultParams: sanitizeParams(entry.defaultParams, base.defaultParams),
      ...(typeof entry.apiKey === 'string' ? { apiKey: entry.apiKey.trim() } : base.apiKey !== undefined ? { apiKey: base.apiKey } : {}),
      ...(typeof entry.configured === 'boolean' ? { configured: entry.configured } : base.configured !== undefined ? { configured: base.configured } : {}),
      ...(typeof entry.popupShield === 'boolean' ? { popupShield: entry.popupShield } : base.popupShield !== undefined ? { popupShield: base.popupShield } : {}),
    });
  }

  for (const d of def.providers) {
    if (!seen.has(d.id)) {
      merged.push(d);
    }
  }

  merged.sort((a, b) => a.priority - b.priority);

  return {
    configVersion:
      typeof raw.configVersion === 'number' && Number.isFinite(raw.configVersion) && raw.configVersion >= 1
        ? Math.floor(raw.configVersion)
        : def.configVersion,
    featureFlags,
    providers: merged,
  };
}

export function getCachedRemoteStreamConfig(): RemoteStreamConfig {
  try {
    const storage = getBrowserStorage();
    if (storage) {
      const raw = storage.getItem(REMOTE_STREAM_CONFIG_STORAGE_KEY);
      if (raw) {
        return normalizeRemoteStreamConfig(JSON.parse(raw));
      }
    }
  } catch {
    // ignore storage failures
  }
  return cloneDefaultConfig();
}

export function saveCachedRemoteStreamConfig(cfg: RemoteStreamConfig): void {
  try {
    const storage = getBrowserStorage();
    if (storage) {
      storage.setItem(REMOTE_STREAM_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchRemoteStreamConfig(endpointUrl?: string): Promise<RemoteStreamConfig> {
  if (!endpointUrl) {
    return getCachedRemoteStreamConfig();
  }
  try {
    const separator = endpointUrl.includes('?') ? '&' : '?';
    const urlWithBust = `${endpointUrl}${separator}_t=${Date.now()}`;
    const reqInit = {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
      },
    } as RequestInit;
    const res = await fetch(urlWithBust, reqInit);
    if (!res.ok) {
      return getCachedRemoteStreamConfig();
    }
    const json: unknown = await res.json();
    let candidate: unknown = json;
    if (isRecord(json) && isRecord(json.config)) {
      candidate = isRecord(json.config.remoteConfig) ? json.config.remoteConfig : json.config;
    }
    if (isRecord(candidate) && Array.isArray(candidate.providers)) {
      const normalized = normalizeRemoteStreamConfig(candidate);
      saveCachedRemoteStreamConfig(normalized);
      return normalized;
    }
  } catch {
    // Offline fallback to cache/defaults
  }
  return getCachedRemoteStreamConfig();
}

export function extractAllowedHostsFromConfig(config: RemoteStreamConfig): string[] {
  const hosts = new Set<string>();
  for (const provider of config.providers) {
    const shouldInclude =
      provider.enabled ||
      (provider.id === 'vidprime' && config.featureFlags.forceLegacyVidPrime);
    if (!shouldInclude) continue;
    try {
      hosts.add(new URL(provider.baseUrl).hostname.toLowerCase());
    } catch {
      // ignore invalid URL
    }
    for (const h of provider.allowedHosts) {
      const clean = h.trim().toLowerCase();
      if (clean) hosts.add(clean);
    }
  }
  return Array.from(hosts);
}
