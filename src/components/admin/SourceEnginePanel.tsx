import React, { useCallback, useEffect, useRef, useState } from 'react';
import type HlsType from 'hls.js';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_PROVIDERS,
  DEFAULT_SOURCE_ENGINE_CONFIG,
  DEFAULT_TEST_TMDB_ID,
  NormalizedSourceItem,
  ProviderConfig,
  ProviderHealthEntry,
  ProviderHealthState,
  SourceEngineConfig,
  SourceStrategy,
  mergeWithDefaultProviders,
  saveStoredPublicProviders,
  toRemoteStreamConfig,
} from '../../../lib/sources/providers';
import {
  DEFAULT_REMOTE_STREAM_CONFIG,
  StreamFeatureFlags,
  saveCachedRemoteStreamConfig,
} from '../../../lib/sources/remoteStreamConfig';
import { api } from '../../services/api';
import { isHlsStreamUrl } from '../../utils/mediaUrl';
import { TtffMeasurement, clearTtffHistory, getTtffHistory } from '../../utils/ttff';

const LOCAL_OVERRIDE_STORAGE_KEY = 'flopshow_source_engine_overrides';

interface SourceEnginePanelProps {
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onConfigSaved?: () => void;
}

interface TestModalState {
  provider: ProviderConfig;
  loading: boolean;
  error: string | null;
  sources: NormalizedSourceItem[];
  selectedSource: NormalizedSourceItem | null;
  upstreamConfigured: boolean;
}

function loadLocalOverride(): Partial<SourceEngineConfig> | null {
  try {
    const raw = localStorage.getItem(LOCAL_OVERRIDE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SourceEngineConfig>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalOverride(cfg: SourceEngineConfig): void {
  try {
    localStorage.setItem(LOCAL_OVERRIDE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

function healthDotColor(state: ProviderHealthState): string {
  switch (state) {
    case 'healthy':
      return '#10B981';
    case 'degraded':
      return '#F59E0B';
    case 'offline':
      return '#EF4444';
    default:
      return '#6B7280';
  }
}

export const SourceEnginePanel: React.FC<SourceEnginePanelProps> = ({ onToast, onConfigSaved }) => {
  const [strategy, setStrategy] = useState<SourceStrategy>(DEFAULT_SOURCE_ENGINE_CONFIG.strategy);
  const [featureFlags, setFeatureFlags] = useState<StreamFeatureFlags>(() => ({
    ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags,
  }));
  const [providers, setProviders] = useState<ProviderConfig[]>(() =>
    DEFAULT_PROVIDERS.map((p) => ({ ...p }))
  );
  const [testTmdbId, setTestTmdbId] = useState<string>(DEFAULT_TEST_TMDB_ID);
  const [upstreamConfigured, setUpstreamConfigured] = useState<boolean>(false);
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(false);
  const [healthMap, setHealthMap] = useState<Record<string, ProviderHealthEntry>>({});
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [ttffHistory, setTtffHistory] = useState<TtffMeasurement[]>(() => getTtffHistory());

  const [testModal, setTestModal] = useState<TestModalState | null>(null);
  const modalVideoRef = useRef<HTMLVideoElement | null>(null);
  const modalHlsRef = useRef<HlsType | null>(null);

  const refreshHealth = useCallback(async () => {
    try {
      setCheckingHealth(true);
      const res = await api.sources.getHealth();
      setUpstreamConfigured(res.upstreamOnline);
      const map: Record<string, ProviderHealthEntry> = {};
      for (const entry of res.providers) {
        map[entry.providerId] = entry;
      }
      setHealthMap(map);
    } catch {
      // Non-fatal: keep existing health map
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        setLoadingConfig(true);
        const res = await api.sources.getConfig();
        if (!active) return;
        setUpstreamConfigured(res.upstreamConfigured);
        const local = loadLocalOverride();
        const cfg = res.config;
        setStrategy(cfg.strategy || local?.strategy || DEFAULT_SOURCE_ENGINE_CONFIG.strategy);
        if (cfg.featureFlags) {
          setFeatureFlags({ ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags, ...cfg.featureFlags });
        } else if (local?.featureFlags) {
          setFeatureFlags({ ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags, ...local.featureFlags });
        }
        setTestTmdbId(cfg.testTmdbId || local?.testTmdbId || DEFAULT_TEST_TMDB_ID);
        const sorted = mergeWithDefaultProviders(
          cfg.providers?.length ? cfg.providers : DEFAULT_PROVIDERS
        ).sort((a, b) => a.priority - b.priority);
        setProviders(sorted.map((p, idx) => ({ ...p, priority: idx + 1 })));
      } catch {
        const local = loadLocalOverride();
        if (local) {
          if (local.strategy) setStrategy(local.strategy);
          if (local.featureFlags) {
            setFeatureFlags({ ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags, ...local.featureFlags });
          }
          if (local.testTmdbId) setTestTmdbId(local.testTmdbId);
          if (Array.isArray(local.providers) && local.providers.length > 0) {
            setProviders(
              mergeWithDefaultProviders(local.providers)
                .sort((a, b) => a.priority - b.priority)
                .map((p, idx) => ({ ...p, priority: idx + 1 }))
            );
          }
        }
      } finally {
        if (active) setLoadingConfig(false);
      }
    };
    void init();
    void refreshHealth();
    return () => {
      active = false;
    };
  }, [refreshHealth]);

  // Attach hls.js or native video inside the provider test modal
  useEffect(() => {
    const selected = testModal?.selectedSource;
    const videoEl = modalVideoRef.current;

    if (modalHlsRef.current) {
      modalHlsRef.current.destroy();
      modalHlsRef.current = null;
    }

    if (!selected || !videoEl || selected.kind === 'iframe') {
      return;
    }

    let cancelled = false;
    const isHls = isHlsStreamUrl(selected.url, undefined, selected.kind);

    if (isHls) {
      if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = selected.url;
        videoEl.load();
      } else {
        void (async () => {
          const { default: Hls } = await import('hls.js');
          if (cancelled || !Hls.isSupported() || !modalVideoRef.current) return;
          const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
          modalHlsRef.current = hls;
          hls.loadSource(selected.url);
          hls.attachMedia(modalVideoRef.current);
        })();
      }
    } else {
      videoEl.src = selected.url;
      videoEl.load();
    }

    return () => {
      cancelled = true;
      if (modalHlsRef.current) {
        modalHlsRef.current.destroy();
        modalHlsRef.current = null;
      }
    };
  }, [testModal?.selectedSource]);

  const reorderProviders = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setProviders((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      if (!moved) return prev;
      next.splice(toIdx, 0, moved);
      return next.map((p, idx) => ({ ...p, priority: idx + 1 }));
    });
  };

  const handleToggleProvider = (providerId: string) => {
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, enabled: !p.enabled } : p))
    );
  };

  const handleUpdateProviderBaseUrl = (providerId: string, nextUrl: string) => {
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, baseUrl: nextUrl } : p))
    );
  };

  const handleUpdateProviderLabel = (providerId: string, nextLabel: string) => {
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, label: nextLabel } : p))
    );
  };

  const handleUpdateProviderTimeoutMs = (providerId: string, timeoutMs: number) => {
    const safeTimeout = Math.max(3000, Math.min(60000, Math.round(timeoutMs || 12000)));
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, timeoutMs: safeTimeout } : p))
    );
  };

  const handleUpdateProviderCooldownMins = (providerId: string, mins: number) => {
    const safeMs = Math.max(1, Math.min(120, Math.round(mins || 10))) * 60_000;
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, cooldownMs: safeMs } : p))
    );
  };

  const handleSaveSourceConfig = async () => {
    const cleanTmdb = /^\d+$/.test(testTmdbId.trim())
      ? testTmdbId.trim()
      : DEFAULT_TEST_TMDB_ID;
    const normalizedProviders = providers.map((p, idx) => ({
      ...p,
      baseUrl: (p.baseUrl || '').trim().replace(/\/+$/, ''),
      label: (p.label || p.id).trim(),
      priority: idx + 1,
    }));
    const nextConfig: SourceEngineConfig = {
      configVersion: 1,
      strategy,
      featureFlags,
      providers: normalizedProviders,
      testTmdbId: cleanTmdb,
    };

    saveLocalOverride(nextConfig);
    saveStoredPublicProviders(normalizedProviders);
    saveCachedRemoteStreamConfig(toRemoteStreamConfig(nextConfig));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('flopshow_source_config_updated'));
    }
    try {
      setSavingConfig(true);
      const res = await api.sources.updateConfig(nextConfig);
      setUpstreamConfigured(res.upstreamConfigured);
      if (res.config?.providers) {
        const synced = [...res.config.providers]
          .sort((a, b) => a.priority - b.priority)
          .map((p, idx) => ({ ...p, priority: idx + 1 }));
        setProviders(synced);
        if (res.config.featureFlags) {
          setFeatureFlags({ ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags, ...res.config.featureFlags });
        }
        saveStoredPublicProviders(synced);
        saveCachedRemoteStreamConfig(toRemoteStreamConfig(res.config));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('flopshow_source_config_updated'));
        }
      }
      onToast('Remote stream config & feature flags saved live!', 'success');
      onConfigSaved?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Backend sync failed';
      onToast(`Saved local override; server sync warning: ${msg}`, 'info');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleResetDefaults = () => {
    const defaults: SourceEngineConfig = {
      configVersion: 1,
      strategy: DEFAULT_SOURCE_ENGINE_CONFIG.strategy,
      featureFlags: { ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags },
      providers: DEFAULT_PROVIDERS.map((p, idx) => ({ ...p, priority: idx + 1 })),
      testTmdbId: DEFAULT_TEST_TMDB_ID,
    };
    setStrategy(defaults.strategy);
    setFeatureFlags({ ...DEFAULT_REMOTE_STREAM_CONFIG.featureFlags });
    setProviders(defaults.providers);
    setTestTmdbId(defaults.testTmdbId);
    saveLocalOverride(defaults);
    onToast('Reset BingeAPI + EmbedWave + VidPrime defaults (click Save to persist).', 'info');
  };

  const handleOpenTestModal = async (provider: ProviderConfig) => {
    const tmdb = /^\d+$/.test(testTmdbId.trim()) ? testTmdbId.trim() : DEFAULT_TEST_TMDB_ID;
    setTestModal({
      provider,
      loading: true,
      error: null,
      sources: [],
      selectedSource: null,
      upstreamConfigured,
    });

    try {
      const res = await api.sources.testProvider(provider.id, tmdb);
      const firstPlayable =
        res.sources.find((s) => s.kind === 'hls' || s.kind === 'mp4') ||
        res.sources[0] ||
        null;
      setTestModal({
        provider,
        loading: false,
        error:
          res.sources.length === 0
            ? res.upstreamConfigured
              ? `No playable >=720p streams returned from "${provider.label}" for TMDB #${tmdb}.`
              : 'SOURCE_API_URL is not configured on the backend yet.'
            : null,
        sources: res.sources,
        selectedSource: firstPlayable,
        upstreamConfigured: res.upstreamConfigured,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Provider test request failed.';
      setTestModal((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: msg,
            }
          : null
      );
    }
  };

  const closeTestModal = () => {
    if (modalHlsRef.current) {
      modalHlsRef.current.destroy();
      modalHlsRef.current = null;
    }
    setTestModal(null);
  };

  return (
    <div
      id="source-engine-v2-section"
      style={{
        backgroundColor: 'var(--bg-surface, #12121A)',
        borderRadius: '16px',
        border: '1px solid rgba(245, 197, 24, 0.25)',
        padding: '24px',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '12px',
        }}
      >
        <div>
          <h2
            style={{
              fontSize: '18px',
              fontWeight: 700,
              color: '#FFFFFF',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <ShieldCheck size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Source Engine v2 — Providers &amp; Strategy</span>
          </h2>
          <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Drag providers to set priority, toggle availability, monitor upstream health, and test streams on TMDB titles.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void refreshHealth()}
            disabled={checkingHealth}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {checkingHealth ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            <span>Check Health</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#D1D5DB',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={13} />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveSourceConfig()}
            disabled={savingConfig}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              backgroundColor: 'rgba(245, 197, 24, 0.18)',
              border: '1px solid rgba(245, 197, 24, 0.45)',
              color: 'var(--brand-gold, #F5C518)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {savingConfig ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            <span>Save Source Config</span>
          </button>
        </div>
      </div>

      {/* Last 5 Measured TTFF */}
      <div
        style={{
          marginBottom: '14px',
          padding: '12px 14px',
          borderRadius: '12px',
          backgroundColor: 'rgba(245, 197, 24, 0.06)',
          border: '1px solid rgba(245, 197, 24, 0.2)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '8px',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#F5C518', textTransform: 'uppercase' }}>
            Last 5 Measured TTFF (Time-to-First-Frame)
          </span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => setTtffHistory(getTtffHistory())}
              style={{
                padding: '4px 8px',
                borderRadius: '6px',
                backgroundColor: 'rgba(255,255,255,0.08)',
                border: 'none',
                color: '#E5E7EB',
                fontSize: '11px',
                cursor: 'pointer',
              }}
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                clearTtffHistory();
                setTtffHistory([]);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: '6px',
                backgroundColor: 'rgba(239,68,68,0.14)',
                border: 'none',
                color: '#FCA5A5',
                fontSize: '11px',
                cursor: 'pointer',
              }}
            >
              Clear
            </button>
          </div>
        </div>
        {ttffHistory.length === 0 ? (
          <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
            No TTFF measurements recorded yet in this browser. Play a title to record TTFF.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {ttffHistory.map((entry, idx) => (
              <div
                key={`${entry.timestamp}-${idx}`}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(0,0,0,0.35)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  fontSize: '11.5px',
                  color: '#E5E7EB',
                }}
              >
                <strong style={{ color: entry.ms <= 3000 ? '#34D399' : '#FBBF24' }}>
                  {entry.ms}ms
                </strong>{' '}
                · {entry.title} ({entry.mode})
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upstream status & Strategy controls */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '14px',
          marginBottom: '18px',
          padding: '14px',
          borderRadius: '12px',
          backgroundColor: 'rgba(0, 0, 0, 0.25)',
          border: '1px solid rgba(255, 255, 255, 0.07)',
        }}
      >
        <div>
          <label
            htmlFor="source-strategy-select"
            style={{
              display: 'block',
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#D1D5DB',
              marginBottom: '6px',
              textTransform: 'uppercase',
            }}
          >
            Default Source Strategy
          </label>
          <select
            id="source-strategy-select"
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as SourceStrategy)}
            style={{
              width: '100%',
              padding: '9px 12px',
              borderRadius: '8px',
              backgroundColor: '#0E0E14',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#FFFFFF',
              fontSize: '13px',
              boxSizing: 'border-box',
            }}
          >
            <option value="direct-only">Direct Only (HLS / MP4 only — zero iframes)</option>
            <option value="direct-then-iframe">Direct then Iframe (prefer HLS/MP4, sandboxed iframe fallback)</option>
            <option value="iframe-only">Iframe Only (sandboxed, popups blocked)</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="source-test-tmdb-input"
            style={{
              display: 'block',
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#D1D5DB',
              marginBottom: '6px',
              textTransform: 'uppercase',
            }}
          >
            Test TMDB Movie ID (Default: {DEFAULT_TEST_TMDB_ID})
          </label>
          <input
            id="source-test-tmdb-input"
            type="text"
            value={testTmdbId}
            onChange={(e) => setTestTmdbId(e.target.value)}
            placeholder={DEFAULT_TEST_TMDB_ID}
            className="selectable-text"
            style={{
              width: '100%',
              padding: '9px 12px',
              borderRadius: '8px',
              backgroundColor: '#0E0E14',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontFamily: 'monospace',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: upstreamConfigured ? '#10B981' : '#F59E0B',
              boxShadow: `0 0 8px ${upstreamConfigured ? '#10B981' : '#F59E0B'}`,
              flexShrink: 0,
            }}
          />
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF' }}>
              {upstreamConfigured ? 'SOURCE_API_URL Connected' : 'SOURCE_API_URL Not Set'}
            </div>
            <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
              {upstreamConfigured
                ? 'Backend resolves streams via your TMDB-Embed-API with ENABLE_PROXY=true.'
                : 'Configure SOURCE_API_URL on backend (see docs/sources.md). Local overrides remain active.'}
            </div>
          </div>
        </div>
      </div>

      {/* Remote Stream Feature Flags & Legacy Rollback Controls */}
      <div
        style={{
          marginBottom: '18px',
          padding: '14px',
          borderRadius: '12px',
          backgroundColor: featureFlags.forceLegacyVidPrime ? 'rgba(245, 158, 11, 0.08)' : 'rgba(255, 255, 255, 0.03)',
          border: featureFlags.forceLegacyVidPrime ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '12px',
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: featureFlags.enableHindiPrimaryProvider ? '#34D399' : '#E5E7EB', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={featureFlags.enableHindiPrimaryProvider}
            onChange={(e) => setFeatureFlags((f) => ({ ...f, enableHindiPrimaryProvider: e.target.checked }))}
            style={{ accentColor: '#10B981', cursor: 'pointer' }}
          />
          <span><strong>Enable Hindi Primary Layer</strong> (Moonflix -&gt; BingeAPI -&gt; EmbedWave)</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={featureFlags.enableAutoFailover}
            onChange={(e) => setFeatureFlags((f) => ({ ...f, enableAutoFailover: e.target.checked }))}
            style={{ accentColor: '#10B981', cursor: 'pointer' }}
          />
          <span><strong>Auto-Failover</strong> (switch after 2 failures / 12s timeout)</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: featureFlags.forceLegacyVidPrime ? '#FBBF24' : '#E5E7EB', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={featureFlags.forceLegacyVidPrime}
            onChange={(e) => setFeatureFlags((f) => ({ ...f, forceLegacyVidPrime: e.target.checked }))}
            style={{ accentColor: '#F59E0B', cursor: 'pointer' }}
          />
          <span><strong>Force Legacy VidPrime Rollback</strong> (instant override)</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={featureFlags.allowManualServerSwitch}
            onChange={(e) => setFeatureFlags((f) => ({ ...f, allowManualServerSwitch: e.target.checked }))}
            style={{ accentColor: '#60A5FA', cursor: 'pointer' }}
          />
          <span>Show <strong>Switch Server</strong> button in Player</span>
        </label>
      </div>

      {/* Drag-to-reorder Provider Priority List */}
      {loadingConfig ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#9CA3AF',
            padding: '16px 0',
          }}
        >
          <Loader2 size={16} className="animate-spin" />
          <span>Loading provider configuration...</span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {providers.map((provider, idx) => {
            const health = healthMap[provider.id];
            const healthState: ProviderHealthState = health?.status ?? 'unknown';
            const dotColor = healthDotColor(healthState);
            const latencyLabel =
              health?.latencyMs !== null && health?.latencyMs !== undefined
                ? `${health.latencyMs}ms`
                : healthState;

            return (
              <div
                key={provider.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) {
                    reorderProviders(dragIndex, idx);
                    setDragIndex(null);
                  }
                }}
                onDragEnd={() => setDragIndex(null)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  backgroundColor:
                    dragIndex === idx
                      ? 'rgba(245, 197, 24, 0.12)'
                      : 'rgba(255, 255, 255, 0.03)',
                  border:
                    dragIndex === idx
                      ? '1px solid rgba(245, 197, 24, 0.45)'
                      : '1px solid rgba(255, 255, 255, 0.08)',
                  opacity: provider.enabled ? 1 : 0.62,
                  cursor: 'grab',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '220px' }}>
                  <GripVertical size={16} style={{ color: '#6B7280', flexShrink: 0 }} />
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '24px',
                      height: '24px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.07)',
                      color: '#E5E7EB',
                      fontSize: '11.5px',
                      fontWeight: 700,
                    }}
                  >
                    #{idx + 1}
                  </span>

                  {/* Live health dot */}
                  <span
                    title={`${healthState}${health?.message ? ` — ${health.message}` : ''}`}
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      backgroundColor: dotColor,
                      boxShadow: `0 0 8px ${dotColor}`,
                      flexShrink: 0,
                    }}
                  />

                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <input
                        type="text"
                        value={provider.label}
                        onChange={(e) => handleUpdateProviderLabel(provider.id, e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`${provider.id} display label`}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          color: '#FFFFFF',
                          fontSize: '13px',
                          fontWeight: 700,
                          minWidth: '175px',
                        }}
                      />
                      <span
                        style={{
                          fontSize: '10.5px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(255,255,255,0.06)',
                          color: '#9CA3AF',
                          fontFamily: 'monospace',
                        }}
                      >
                        {provider.id}
                      </span>
                      {provider.supportsDirect && (
                        <span
                          style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(16, 185, 129, 0.15)',
                            color: '#34D399',
                            fontWeight: 700,
                          }}
                        >
                          HLS/MP4
                        </span>
                      )}
                      {provider.supportsIframe && (
                        <span
                          style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(96, 165, 250, 0.15)',
                            color: '#93C5FD',
                            fontWeight: 700,
                          }}
                        >
                          EMBED SERVER
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <input
                        type="url"
                        value={provider.baseUrl}
                        onChange={(e) => handleUpdateProviderBaseUrl(provider.id, e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        placeholder="https://..."
                        aria-label={`${provider.label} base URL`}
                        className="selectable-text"
                        style={{
                          flex: '1 1 200px',
                          maxWidth: '280px',
                          padding: '5px 9px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(0, 0, 0, 0.35)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          color: '#93C5FD',
                          fontSize: '11.5px',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box',
                        }}
                      />
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#9CA3AF' }}>
                        <span>Timeout(s):</span>
                        <input
                          type="number"
                          min={3}
                          max={60}
                          value={Math.round((provider.timeoutMs ?? 12000) / 1000)}
                          onChange={(e) => handleUpdateProviderTimeoutMs(provider.id, Number(e.target.value) * 1000)}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            width: '46px',
                            padding: '4px 6px',
                            borderRadius: '5px',
                            backgroundColor: 'rgba(0,0,0,0.4)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: '#FFFFFF',
                            fontSize: '11px',
                          }}
                        />
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#9CA3AF' }}>
                        <span>Cooldown(m):</span>
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={Math.round((provider.cooldownMs ?? 600000) / 60000)}
                          onChange={(e) => handleUpdateProviderCooldownMins(provider.id, Number(e.target.value))}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            width: '46px',
                            padding: '4px 6px',
                            borderRadius: '5px',
                            backgroundColor: 'rgba(0,0,0,0.4)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: '#FFFFFF',
                            fontSize: '11px',
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Controls: Health badge, Reorder, Toggle, Test */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      color: dotColor,
                      fontWeight: 600,
                    }}
                  >
                    <Activity size={11} />
                    <span>{latencyLabel}</span>
                  </span>

                  <button
                    type="button"
                    aria-label={`Move ${provider.label} up`}
                    disabled={idx === 0}
                    onClick={() => reorderProviders(idx, idx - 1)}
                    style={{
                      padding: '5px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: idx === 0 ? '#4B5563' : '#D1D5DB',
                      cursor: idx === 0 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <ArrowUp size={13} />
                  </button>

                  <button
                    type="button"
                    aria-label={`Move ${provider.label} down`}
                    disabled={idx === providers.length - 1}
                    onClick={() => reorderProviders(idx, idx + 1)}
                    style={{
                      padding: '5px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: idx === providers.length - 1 ? '#4B5563' : '#D1D5DB',
                      cursor: idx === providers.length - 1 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <ArrowDown size={13} />
                  </button>

                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      backgroundColor: provider.enabled
                        ? 'rgba(16, 185, 129, 0.12)'
                        : 'rgba(239, 68, 68, 0.12)',
                      border: provider.enabled
                        ? '1px solid rgba(16, 185, 129, 0.35)'
                        : '1px solid rgba(239, 68, 68, 0.3)',
                      color: provider.enabled ? '#34D399' : '#F87171',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={provider.enabled}
                      onChange={() => handleToggleProvider(provider.id)}
                      style={{ accentColor: '#10B981', cursor: 'pointer' }}
                    />
                    <span>{provider.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleOpenTestModal(provider)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 12px',
                      borderRadius: '7px',
                      backgroundColor: 'rgba(59, 130, 246, 0.16)',
                      border: '1px solid rgba(59, 130, 246, 0.4)',
                      color: '#93C5FD',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <Play size={12} />
                    <span>Test</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Per-Provider Test Playback Modal */}
      {testModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(0, 0, 0, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={closeTestModal}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '780px',
              backgroundColor: '#12121A',
              borderRadius: '14px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>
                  Provider Test: {testModal.provider.label} (TMDB #{testTmdbId || DEFAULT_TEST_TMDB_ID})
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#9CA3AF' }}>
                  {testModal.provider.baseUrl}
                </p>
              </div>
              <button
                type="button"
                onClick={closeTestModal}
                aria-label="Close test modal"
                style={{
                  padding: '6px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {testModal.loading ? (
              <div
                style={{
                  height: '320px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  color: '#D1D5DB',
                  backgroundColor: '#09090D',
                  borderRadius: '10px',
                }}
              >
                <Loader2 size={20} className="animate-spin" />
                <span>Testing {testModal.provider.label}...</span>
              </div>
            ) : testModal.selectedSource ? (
              <>
                <div
                  style={{
                    width: '100%',
                    aspectRatio: '16 / 9',
                    backgroundColor: '#000000',
                    borderRadius: '10px',
                    overflow: 'hidden',
                  }}
                >
                  {testModal.selectedSource.kind === 'iframe' ? (
                    <iframe
                      src={testModal.selectedSource.url}
                      title={`${testModal.provider.label} Test`}
                      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="origin"
                      loading="eager"
                      style={{ width: '100%', height: '100%', border: 'none' }}
                    />
                  ) : (
                    <video
                      ref={modalVideoRef}
                      controls
                      autoPlay
                      playsInline
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {testModal.sources.map((src) => {
                    const active = testModal.selectedSource?.id === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() =>
                          setTestModal((prev) => (prev ? { ...prev, selectedSource: src } : null))
                        }
                        style={{
                          padding: '6px 10px',
                          borderRadius: '7px',
                          fontSize: '12px',
                          fontWeight: 600,
                          backgroundColor: active
                            ? 'rgba(245, 197, 24, 0.2)'
                            : 'rgba(255, 255, 255, 0.06)',
                          border: active
                            ? '1px solid rgba(245, 197, 24, 0.5)'
                            : '1px solid rgba(255, 255, 255, 0.1)',
                          color: active ? '#F5C518' : '#E5E7EB',
                          cursor: 'pointer',
                        }}
                      >
                        {src.label} ({src.quality} · {src.kind.toUpperCase()})
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div
                style={{
                  padding: '24px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: '#FCA5A5',
                  fontSize: '13px',
                }}
              >
                {testModal.error || 'No playable streams found.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
