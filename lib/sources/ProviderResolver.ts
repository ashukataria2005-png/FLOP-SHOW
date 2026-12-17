import {
  BuiltEmbedSource,
  ProviderId,
  ProviderRemoteConfig,
  StreamMediaRequest,
} from './StreamSource.js';
import { getStreamAdapter } from './adapters/index.js';
import {
  ProviderCooldownStore,
  providerCooldownStore,
} from './providerCooldownStore.js';
import {
  DEFAULT_REMOTE_STREAM_CONFIG,
  RemoteStreamConfig,
  normalizeRemoteStreamConfig,
} from './remoteStreamConfig.js';

export type ProviderFailureReason =
  | 'timeout'
  | 'postmessage_error'
  | 'load_error'
  | 'missing_id';

export interface ResolvedAttempt {
  source: BuiltEmbedSource;
  providerConfig: ProviderRemoteConfig;
  attemptNumber: number;
}

export type FailureAdvanceResult =
  | {
      action: 'retry_same';
      providerId: ProviderId;
      attemptNumber: number;
      source: BuiltEmbedSource;
      providerConfig: ProviderRemoteConfig;
    }
  | {
      action: 'fallback';
      fromProviderId: ProviderId;
      toProviderId: ProviderId;
      attemptNumber: number;
      source: BuiltEmbedSource;
      providerConfig: ProviderRemoteConfig;
      reason: ProviderFailureReason;
    }
  | {
      action: 'exhausted';
      fromProviderId: ProviderId;
      attemptedProviders: ProviderId[];
      cooldownsActive: Record<string, boolean>;
      reason: ProviderFailureReason;
    };

function appendAttemptCacheBuster(url: string, attemptNumber: number): string {
  if (attemptNumber <= 1) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('_attempt', String(attemptNumber));
    return parsed.toString();
  } catch {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_attempt=${attemptNumber}`;
  }
}

export class ProviderResolver {
  private config: RemoteStreamConfig;
  private readonly cooldowns: ProviderCooldownStore;
  private attemptsByProvider: Partial<Record<ProviderId, number>> = {};
  private attemptedOrder: ProviderId[] = [];
  private activeProviderId: ProviderId | null = null;
  private currentRequest: StreamMediaRequest | null = null;
  private authorizedUrls: Partial<Record<ProviderId, string>> = {};

  constructor(
    initialConfig: RemoteStreamConfig = DEFAULT_REMOTE_STREAM_CONFIG,
    cooldownStore: ProviderCooldownStore = providerCooldownStore
  ) {
    this.config = normalizeRemoteStreamConfig(initialConfig);
    this.cooldowns = cooldownStore;
  }

  setAuthorizedUrls(urls: Partial<Record<ProviderId, string>>): void {
    this.authorizedUrls = { ...urls };
  }

  updateConfig(nextConfig: RemoteStreamConfig): void {
    this.config = normalizeRemoteStreamConfig(nextConfig);
  }

  getConfig(): RemoteStreamConfig {
    return this.config;
  }

  getActiveProviderId(): ProviderId | null {
    return this.activeProviderId;
  }

  getAttemptCount(providerId: ProviderId): number {
    return this.attemptsByProvider[providerId] ?? 0;
  }

  getAttemptedProviders(): ProviderId[] {
    return [...this.attemptedOrder];
  }

  /**
   * Computes ordered eligible providers honoring `forceLegacyVidPrime`,
   * provider `enabled` state, adapter ID requirements (`canResolve`), and cooldown state.
   */
  getEligibleProviders(
    req: StreamMediaRequest,
    options?: { ignoreCooldowns?: boolean; excludeAttemptedExhausted?: boolean }
  ): ProviderRemoteConfig[] {
    const { forceLegacyVidPrime, enableHindiPrimaryProvider } = this.config.featureFlags;
    const candidates = this.config.providers.filter((provider) => {
      const isForcedLegacy = forceLegacyVidPrime && provider.id === 'vidprime';
      if (provider.id === 'moonflix' && !enableHindiPrimaryProvider && !isForcedLegacy) {
        return false;
      }
      if (!provider.enabled && !isForcedLegacy) return false;

      const adapter = getStreamAdapter(provider.id);
      if (!adapter.canResolve(req)) return false;

      if (
        provider.id === 'nexstream' &&
        provider.configured !== true &&
        !provider.apiKey &&
        !provider.defaultParams?.apikey &&
        !this.authorizedUrls.nexstream
      ) {
        return false;
      }

      if (!options?.ignoreCooldowns && this.cooldowns.isInCooldown(provider.id)) {
        return false;
      }

      if (options?.excludeAttemptedExhausted) {
        const cap = Math.max(1, provider.maxAttempts || 2);
        const attempts = this.attemptsByProvider[provider.id] ?? 0;
        if (attempts >= cap) return false;
      }

      return true;
    });

    candidates.sort((a, b) => {
      if (forceLegacyVidPrime) {
        if (a.id === 'vidprime' && b.id !== 'vidprime') return -1;
        if (b.id === 'vidprime' && a.id !== 'vidprime') return 1;
      }
      return a.priority - b.priority;
    });

    return candidates;
  }

  /**
   * Lists manual "Switch Server" options available mid-session.
   * Excludes providers that cannot resolve the media IDs, while keeping cooldown-skipped
   * enabled providers manually selectable if a user forces a switch.
   */
  getManualSwitchOptions(req: StreamMediaRequest): ProviderRemoteConfig[] {
    return this.getEligibleProviders(req, {
      ignoreCooldowns: true,
      excludeAttemptedExhausted: false,
    });
  }

  private buildForProvider(
    req: StreamMediaRequest,
    providerConfig: ProviderRemoteConfig,
    attemptNumber: number,
    subServerOverride?: string
  ): ResolvedAttempt {
    const adapter = getStreamAdapter(providerConfig.id);
    const effectiveReq: StreamMediaRequest =
      subServerOverride !== undefined
        ? { ...req, preferredSubServer: subServerOverride }
        : req;
    const built = adapter.buildEmbedUrl(effectiveReq, providerConfig);
    const authorizedOverride =
      subServerOverride === undefined ? this.authorizedUrls[providerConfig.id] : undefined;
    const resolvedUrl = built.url || authorizedOverride || '';
    return {
      source: {
        ...built,
        url: resolvedUrl ? appendAttemptCacheBuster(resolvedUrl, attemptNumber) : '',
      },
      providerConfig,
      attemptNumber,
    };
  }

  /**
   * Starts a playback resolution session cleanly.
   * If all enabled providers are in active cooldown, clears cooldowns when `allowCooldownBypass` is true.
   */
  startSession(
    req: StreamMediaRequest,
    options?: { allowCooldownBypass?: boolean }
  ): ResolvedAttempt | null {
    this.currentRequest = req;
    this.attemptsByProvider = {};
    this.attemptedOrder = [];
    this.activeProviderId = null;

    let eligible = this.getEligibleProviders(req);
    if (eligible.length === 0 && options?.allowCooldownBypass) {
      this.cooldowns.clearAll();
      eligible = this.getEligibleProviders(req, { ignoreCooldowns: true });
    }

    const first = eligible[0];
    if (!first) return null;

    this.activeProviderId = first.id;
    this.attemptsByProvider[first.id] = 1;
    if (!this.attemptedOrder.includes(first.id)) {
      this.attemptedOrder.push(first.id);
    }
    return this.buildForProvider(req, first, 1);
  }

  /**
   * Manually switches playback to a specific provider (bypassing cooldown for manual selection).
   */
  switchToProvider(
    providerId: ProviderId,
    subServerOverride?: string
  ): ResolvedAttempt | null {
    if (!this.currentRequest) return null;
    const providerConfig = this.config.providers.find((p) => p.id === providerId);
    if (!providerConfig) return null;
    const adapter = getStreamAdapter(providerId);
    if (!adapter.canResolve(this.currentRequest)) return null;

    this.cooldowns.clearCooldown(providerId);
    this.activeProviderId = providerId;
    this.attemptsByProvider[providerId] = 1;
    if (!this.attemptedOrder.includes(providerId)) {
      this.attemptedOrder.push(providerId);
    }
    return this.buildForProvider(this.currentRequest, providerConfig, 1, subServerOverride);
  }

  /**
   * Records a playback failure (timeout, frame load error, or BingeAPI error postMessage),
   * enforces the per-session attempt cap (default 2), places exhausted providers into 10m cooldown,
   * and triggers automatic failover to the next eligible provider when enabled.
   */
  recordFailureAndAdvance(
    providerId: ProviderId,
    reason: ProviderFailureReason
  ): FailureAdvanceResult {
    const req = this.currentRequest;
    const providerConfig = this.config.providers.find((p) => p.id === providerId);
    const maxAttempts = Math.max(1, providerConfig?.maxAttempts ?? 2);
    const currentAttempts = Math.max(1, this.attemptsByProvider[providerId] ?? 1);

    if (req && providerConfig && currentAttempts < maxAttempts) {
      const nextAttempt = currentAttempts + 1;
      this.attemptsByProvider[providerId] = nextAttempt;
      this.activeProviderId = providerId;
      const built = this.buildForProvider(req, providerConfig, nextAttempt);
      return {
        action: 'retry_same',
        providerId,
        attemptNumber: nextAttempt,
        source: built.source,
        providerConfig,
      };
    }

    // Attempt cap reached -> store persistent 10-minute cooldown
    this.cooldowns.markCooldown(providerId, reason, providerConfig?.cooldownMs);

    if (req && this.config.featureFlags.enableAutoFailover) {
      const nextCandidates = this.getEligibleProviders(req, {
        excludeAttemptedExhausted: true,
      }).filter((p) => p.id !== providerId);

      const nextProvider = nextCandidates[0];
      if (nextProvider) {
        this.activeProviderId = nextProvider.id;
        this.attemptsByProvider[nextProvider.id] = 1;
        if (!this.attemptedOrder.includes(nextProvider.id)) {
          this.attemptedOrder.push(nextProvider.id);
        }
        const built = this.buildForProvider(req, nextProvider, 1);
        return {
          action: 'fallback',
          fromProviderId: providerId,
          toProviderId: nextProvider.id,
          attemptNumber: 1,
          source: built.source,
          providerConfig: nextProvider,
          reason,
        };
      }
    }

    const cooldownsActive: Record<string, boolean> = {};
    for (const p of this.config.providers) {
      cooldownsActive[p.id] = this.cooldowns.isInCooldown(p.id);
    }

    return {
      action: 'exhausted',
      fromProviderId: providerId,
      attemptedProviders: [...this.attemptedOrder],
      cooldownsActive,
      reason,
    };
  }

  resetForManualRetry(req?: StreamMediaRequest): ResolvedAttempt | null {
    const targetReq = req ?? this.currentRequest;
    if (!targetReq) return null;
    this.cooldowns.clearAll();
    return this.startSession(targetReq, { allowCooldownBypass: true });
  }
}
