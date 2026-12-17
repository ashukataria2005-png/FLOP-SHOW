import { getAdapter } from '../db/adapter.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { getOrLoadCached, invalidateResponseCache } from './responseCacheService.js';
import { DEFAULT_REMOTE_STREAM_CONFIG, normalizeRemoteStreamConfig } from '../../../lib/sources/remoteStreamConfig.js';

export type ManagedServerId = 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';

export interface StreamingServerConfigItem {
  id: ManagedServerId;
  displayName: string;
  enabled: boolean;
  priority: number;
  apiKey?: string;
}

export interface PublicStreamingServerItem {
  id: ManagedServerId;
  displayName: string;
  enabled: boolean;
  priority: number;
  configured: boolean;
}

export const STREAMING_SERVERS_SETTING_KEY = 'streaming_servers_config';
const SOURCE_CONFIG_SETTING_KEY = 'source_engine_v2_config';

const DEFAULT_MANAGED_SERVERS: StreamingServerConfigItem[] = [
  { id: 'moonflix', displayName: 'Server 1', enabled: true, priority: 1 },
  { id: 'bingeapi', displayName: 'Server 2', enabled: true, priority: 2 },
  { id: 'embedwave', displayName: 'Server 3', enabled: true, priority: 3 },
  { id: 'nexstream', displayName: 'Server 4', enabled: true, priority: 4, apiKey: '' },
];

const MANAGED_IDS: readonly ManagedServerId[] = ['moonflix', 'bingeapi', 'embedwave', 'nexstream'];

function isManagedServerId(val: unknown): val is ManagedServerId {
  return typeof val === 'string' && MANAGED_IDS.includes(val.trim().toLowerCase() as ManagedServerId);
}

function normalizeServerList(rawList: unknown, existingServers?: StreamingServerConfigItem[]): StreamingServerConfigItem[] {
  const existingById = new Map<ManagedServerId, StreamingServerConfigItem>(
    (existingServers || []).map((s) => [s.id, s])
  );
  const inputList = Array.isArray(rawList) ? rawList : [];
  const mergedById = new Map<ManagedServerId, StreamingServerConfigItem>();

  for (let i = 0; i < inputList.length; i++) {
    const row = inputList[i];
    if (!row || typeof row !== 'object') continue;
    const rawId = typeof (row as any).id === 'string' ? (row as any).id.trim().toLowerCase() : '';
    if (!isManagedServerId(rawId) || mergedById.has(rawId)) continue;

    const def = DEFAULT_MANAGED_SERVERS.find((d) => d.id === rawId)!;
    const prev = existingById.get(rawId);

    const rawName = typeof (row as any).displayName === 'string'
      ? (row as any).displayName.trim()
      : typeof (row as any).name === 'string'
        ? (row as any).name.trim()
        : '';

    const displayName = rawName || prev?.displayName || def.displayName;
    const enabled = typeof (row as any).enabled === 'boolean' ? (row as any).enabled : (prev?.enabled ?? def.enabled);
    const rawPriority = Number((row as any).priority);
    const priority = Number.isFinite(rawPriority) && rawPriority >= 1 ? Math.floor(rawPriority) : i + 1;

    let apiKey: string | undefined;
    if (rawId === 'nexstream') {
      const candidateKey = typeof (row as any).apiKey === 'string' ? (row as any).apiKey.trim() : undefined;
      if (candidateKey === undefined || candidateKey.includes('••••')) {
        apiKey = prev?.apiKey || '';
      } else {
        apiKey = candidateKey;
      }
    }

    mergedById.set(rawId, {
      id: rawId,
      displayName: displayName.slice(0, 60),
      enabled,
      priority,
      ...(rawId === 'nexstream' ? { apiKey: apiKey ?? '' } : {}),
    });
  }

  for (const def of DEFAULT_MANAGED_SERVERS) {
    if (!mergedById.has(def.id)) {
      const prev = existingById.get(def.id);
      mergedById.set(def.id, {
        ...def,
        ...(prev ? { displayName: prev.displayName, enabled: prev.enabled, priority: prev.priority } : {}),
        ...(def.id === 'nexstream' ? { apiKey: prev?.apiKey || '' } : {}),
      });
    }
  }

  const ordered = Array.from(mergedById.values()).sort((a, b) => a.priority - b.priority);
  return ordered.map((item, idx) => ({
    ...item,
    priority: idx + 1,
  }));
}

export const streamingServersService = {
  resolveEffectiveNexStreamKey(storedKey?: string | null): string {
    const clean = typeof storedKey === 'string' ? storedKey.trim() : '';
    if (clean) return clean;
    return (process.env.NEXSTREAM_API_KEY || '').trim();
  },

  async getStreamingServersConfig(): Promise<StreamingServerConfigItem[]> {
    return getOrLoadCached('streaming_servers:config', async () => {
      try {
        const db = getAdapter();
        const { rows: directRows } = await db.query(
          `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
          [STREAMING_SERVERS_SETTING_KEY]
        );
        const directStr = typeof (directRows?.[0] as any)?.value === 'string' ? (directRows[0] as any).value : '';
        if (directStr) {
          return normalizeServerList(JSON.parse(directStr));
        }

        const { rows: sourceRows } = await db.query(
          `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
          [SOURCE_CONFIG_SETTING_KEY]
        );
        const sourceStr = typeof (sourceRows?.[0] as any)?.value === 'string' ? (sourceRows[0] as any).value : '';
        if (sourceStr) {
          const srcParsed = JSON.parse(sourceStr) as { providers?: any[] };
          if (Array.isArray(srcParsed?.providers)) {
            return normalizeServerList(srcParsed.providers);
          }
        }
      } catch {
        // fallback cleanly to defaults
      }
      return DEFAULT_MANAGED_SERVERS.map((d) => ({ ...d }));
    });
  },

  async getAdminStreamingServers(): Promise<{
    servers: StreamingServerConfigItem[];
    envFallbackConfigured: boolean;
  }> {
    const servers = await this.getStreamingServersConfig();
    const envKey = (process.env.NEXSTREAM_API_KEY || '').trim();
    return {
      servers: servers.map((s) => ({
        ...s,
        ...(s.id === 'nexstream' ? { apiKey: s.apiKey || '' } : {}),
      })),
      envFallbackConfigured: Boolean(envKey),
    };
  },

  async getPublicStreamingServers(): Promise<PublicStreamingServerItem[]> {
    const servers = await this.getStreamingServersConfig();
    return servers.map((s) => ({
      id: s.id,
      displayName: s.displayName,
      enabled: s.enabled,
      priority: s.priority,
      configured: s.id !== 'nexstream' || Boolean(this.resolveEffectiveNexStreamKey(s.apiKey)),
    }));
  },

  async saveStreamingServersConfig(
    inputServers: Array<Partial<StreamingServerConfigItem>>
  ): Promise<StreamingServerConfigItem[]> {
    const existing = await this.getStreamingServersConfig();
    const normalized = normalizeServerList(inputServers, existing);
    const db = getAdapter();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [STREAMING_SERVERS_SETTING_KEY, JSON.stringify(normalized), now]
    );

    // Synchronize source_engine_v2_config seamlessly so ProviderResolver & SourceEngine use identical order, names, enabled state & NexStream key
    try {
      const { rows } = await db.query(
        `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
        [SOURCE_CONFIG_SETTING_KEY]
      );
      const rawExisting = typeof (rows?.[0] as any)?.value === 'string' ? (rows[0] as any).value : '';
      const parsedExisting = rawExisting ? JSON.parse(rawExisting) : {};
      const byId = new Map(normalized.map((s) => [s.id, s]));

      const existingProviders = Array.isArray(parsedExisting?.providers)
        ? parsedExisting.providers
        : DEFAULT_REMOTE_STREAM_CONFIG.providers;

      const updatedProviders = DEFAULT_REMOTE_STREAM_CONFIG.providers.map((def) => {
        const prevMatch = existingProviders.find((p: any) => p?.id === def.id);
        const managed = byId.get(def.id as ManagedServerId);
        if (!managed) {
          return prevMatch || def;
        }
        return {
          ...(prevMatch || def),
          id: def.id,
          name: managed.displayName,
          label: managed.displayName,
          enabled: managed.enabled,
          priority: managed.priority,
          ...(def.id === 'nexstream' ? { apiKey: managed.apiKey || '' } : {}),
        };
      });

      const syncedRemote = normalizeRemoteStreamConfig({
        configVersion: (Number(parsedExisting?.configVersion) || 1) + 1,
        featureFlags: parsedExisting?.featureFlags || DEFAULT_REMOTE_STREAM_CONFIG.featureFlags,
        providers: updatedProviders,
      });

      const syncedSourceCfg = {
        configVersion: syncedRemote.configVersion,
        strategy: parsedExisting?.strategy || 'direct-then-iframe',
        featureFlags: syncedRemote.featureFlags,
        providers: syncedRemote.providers.map((p) => ({
          id: p.id,
          label: p.name,
          baseUrl: p.baseUrl,
          fallbackHosts: [p.baseUrl],
          allowedHosts: p.allowedHosts,
          priority: p.priority,
          enabled: p.enabled,
          supportsDirect: false,
          supportsIframe: true,
          timeoutMs: p.timeoutMs,
          maxAttempts: p.maxAttempts,
          cooldownMs: p.cooldownMs,
          defaultParams: p.defaultParams,
          ...(typeof p.apiKey === 'string' ? { apiKey: p.apiKey } : {}),
        })),
        testTmdbId: parsedExisting?.testTmdbId || '27205',
      };

      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
        [SOURCE_CONFIG_SETTING_KEY, JSON.stringify(syncedSourceCfg), now]
      );
    } catch (syncErr) {
      console.warn('[streamingServersService] Failed to sync source_engine_v2_config:', syncErr);
    }

    invalidateResponseCache();
    await bumpConfigRevision().catch(() => {});
    return normalized;
  },
};
