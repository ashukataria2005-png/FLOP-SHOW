import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  normalizeRemoteStreamConfig,
  saveCachedRemoteStreamConfig,
  StreamFeatureFlags,
} from '../../../lib/sources/remoteStreamConfig';
import {
  DEFAULT_TEST_TMDB_ID,
  ProviderHealthEntry,
  saveStoredPublicProviders,
  SourceStrategy,
} from '../../../lib/sources/providers';
import {
  Server,
  ArrowUp,
  ArrowDown,
  Save,
  KeyRound,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Shield,
  SlidersHorizontal,
  Activity,
} from 'lucide-react';

type ManagedServerId = 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';

interface ServerItem {
  id: ManagedServerId;
  displayName: string;
  enabled: boolean;
  priority: number;
  apiKey?: string;
  popupShield?: boolean;
  baseUrl?: string;
  timeoutMs?: number;
}

const PROVIDER_TECH_INFO: Record<ManagedServerId, { techName: string; note: string }> = {
  moonflix: {
    techName: 'Moonflix (Hindi Primary / HLS)',
    note: 'Direct Hindi-defaulted HLS & clean iframe mirrors.',
  },
  bingeapi: {
    techName: 'BingeAPI (https://bingeapi.st)',
    note: 'Multi-source iframe embed with player telemetry & postMessage resume.',
  },
  embedwave: {
    techName: 'EmbedWave (https://embedwave.cc)',
    note: 'Fast multi-mirror embed player.',
  },
  nexstream: {
    techName: 'NexStream (https://api.codespecters.com)',
    note: 'Codespecters embed engine with automatic &progress= resume parameter.',
  },
};

export const AdminServersPage: React.FC<{ onNavigateTab: (tab: string) => void }> = () => {
  const { showToast } = useApp();
  const [servers, setServers] = useState<ServerItem[]>([
    { id: 'moonflix', displayName: 'Server 1', enabled: true, priority: 1, popupShield: false },
    { id: 'bingeapi', displayName: 'Server 2', enabled: true, priority: 2, popupShield: false },
    { id: 'embedwave', displayName: 'Server 3', enabled: true, priority: 3, popupShield: false },
    { id: 'nexstream', displayName: 'Server 4', enabled: true, priority: 4, apiKey: '', popupShield: false },
  ]);
  const [nexApiKey, setNexApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [envFallback, setEnvFallback] = useState(false);
  const [upstreamConfigured, setUpstreamConfigured] = useState(false);
  const [strategy, setStrategy] = useState<SourceStrategy>('direct-then-iframe');
  const [featureFlags, setFeatureFlags] = useState<StreamFeatureFlags>({
    enableHindiPrimaryProvider: true,
    enableAutoFailover: true,
    forceLegacyVidPrime: false,
    allowManualServerSwitch: true,
  });
  const [testTmdbId, setTestTmdbId] = useState<string>(DEFAULT_TEST_TMDB_ID);
  const [healthMap, setHealthMap] = useState<Record<string, ProviderHealthEntry>>({});
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadServers = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.sources.getAdminStreamingServers();
      if (Array.isArray(res?.servers) && res.servers.length > 0) {
        const sorted = [...res.servers].sort((a, b) => a.priority - b.priority);
        setServers(sorted);
        const nex = sorted.find((s) => s.id === 'nexstream');
        setNexApiKey(nex?.apiKey || '');
      }
      if (res?.strategy) setStrategy(res.strategy);
      if (res?.featureFlags) {
        setFeatureFlags({
          enableHindiPrimaryProvider: Boolean(res.featureFlags.enableHindiPrimaryProvider),
          enableAutoFailover: Boolean(res.featureFlags.enableAutoFailover),
          forceLegacyVidPrime: Boolean(res.featureFlags.forceLegacyVidPrime),
          allowManualServerSwitch: Boolean(res.featureFlags.allowManualServerSwitch),
        });
      }
      if (res?.testTmdbId) setTestTmdbId(res.testTmdbId);
      setEnvFallback(Boolean(res?.envFallbackConfigured));
      setUpstreamConfigured(Boolean(res?.upstreamConfigured));
    } catch (err: any) {
      showToast(err?.message || 'Failed to load streaming server settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  const handleCheckHealth = async () => {
    try {
      setCheckingHealth(true);
      const res = await api.sources.getHealth();
      const map: Record<string, ProviderHealthEntry> = {};
      for (const p of res.providers || []) {
        map[p.providerId] = p;
      }
      setHealthMap(map);
    } catch {
      showToast('Failed to run provider health check.', 'error');
    } finally {
      setCheckingHealth(false);
    }
  };

  const moveServer = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= servers.length) return;
    const copy = [...servers];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setServers(
      copy.map((item, idx) => ({
        ...item,
        priority: idx + 1,
      }))
    );
  };

  const handleToggleEnabled = (id: ManagedServerId) => {
    setServers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
    );
  };

  const handleTogglePopupShield = (id: ManagedServerId) => {
    setServers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, popupShield: !item.popupShield } : item))
    );
  };

  const handleNameChange = (id: ManagedServerId, nextName: string) => {
    setServers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, displayName: nextName } : item))
    );
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const cleanTmdb = /^\d+$/.test(testTmdbId.trim()) ? testTmdbId.trim() : DEFAULT_TEST_TMDB_ID;
      const payload = servers.map((s, idx) => ({
        id: s.id,
        displayName: (s.displayName || '').trim() || `Server ${idx + 1}`,
        enabled: s.enabled,
        priority: idx + 1,
        popupShield: Boolean(s.popupShield),
        ...(s.baseUrl ? { baseUrl: s.baseUrl } : {}),
        ...(s.timeoutMs ? { timeoutMs: s.timeoutMs } : {}),
        ...(s.id === 'nexstream' ? { apiKey: nexApiKey.trim() } : {}),
      }));

      const res = await api.sources.updateAdminStreamingServers({
        servers: payload,
        strategy,
        featureFlags,
        testTmdbId: cleanTmdb,
      });

      if (Array.isArray(res?.servers)) {
        const sorted = [...res.servers].sort((a, b) => a.priority - b.priority);
        setServers(sorted);
        const nex = sorted.find((s) => s.id === 'nexstream');
        setNexApiKey(nex?.apiKey || '');
      }
      if (res?.strategy) setStrategy(res.strategy);
      if (res?.featureFlags) setFeatureFlags(res.featureFlags);
      if (res?.testTmdbId) setTestTmdbId(res.testTmdbId);

      // Refresh cached public source config across active browser tabs seamlessly
      void api.sources
        .getPublicConfig()
        .then((pubRes) => {
          if (pubRes?.config?.remoteConfig) {
            saveCachedRemoteStreamConfig(normalizeRemoteStreamConfig(pubRes.config.remoteConfig));
          }
          if (Array.isArray(pubRes?.config?.providers)) {
            saveStoredPublicProviders(pubRes.config.providers);
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('flopshow_source_config_updated'));
          }
        })
        .catch(() => {});

      showToast(res?.message || 'Streaming servers & playback settings saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save streaming server configuration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: '980px', margin: '0 auto', color: '#FFFFFF' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '22px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <Server size={24} color="var(--brand-gold, #F5C518)" />
            <h1 style={{ fontSize: '26px', fontWeight: 900, margin: 0, letterSpacing: '-0.02em' }}>
              Streaming Servers
            </h1>
          </div>
          <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: 0 }}>
            Unified server manager: control playback priority (1st Primary → 4th Fallback), display labels, popup shield, NexStream API key, and global playback strategy.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void handleCheckHealth()}
            disabled={loading || checkingHealth}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: checkingHealth ? 'not-allowed' : 'pointer',
            }}
          >
            <Activity size={14} className={checkingHealth ? 'animate-pulse' : ''} />
            <span>{checkingHealth ? 'Checking...' : 'Check Health'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadServers()}
            disabled={loading || saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Reload</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={loading || saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '10px',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              border: 'none',
              color: '#0E0E12',
              fontSize: '13.5px',
              fontWeight: 800,
              cursor: saving ? 'not-allowed' : 'pointer',
              boxShadow: '0 4px 16px rgba(245, 197, 24, 0.25)',
            }}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving...' : 'Save Server Changes'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: '64px', textAlign: 'center', color: '#9CA3AF' }}>
          <Loader2 size={32} className="animate-spin" style={{ margin: '0 auto 12px', color: 'var(--brand-gold, #F5C518)' }} />
          <div>Loading streaming server settings...</div>
        </div>
      ) : (
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            padding: '22px',
            display: 'flex',
            flexDirection: 'column',
            gap: '22px',
          }}
        >
          {/* Single Unified Server List */}
          <div>
            <div style={{ marginBottom: '14px' }}>
              <h2 style={{ fontSize: '16px', fontWeight: 800, margin: '0 0 4px' }}>
                Playback Priority, Display Labels &amp; Provider Config
              </h2>
              <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: 0 }}>
                Reorder with <strong>↑ / ↓</strong> to pick the <strong>#1 Primary</strong> server. Viewers only see the custom Display Label (such as <strong>Server 1</strong>, <strong>Server 2</strong>) in the video player switcher.
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {servers.map((server, idx) => {
                const tech = PROVIDER_TECH_INFO[server.id];
                const isPrimary = idx === 0;
                const health = healthMap[server.id];
                const healthColor =
                  health?.status === 'healthy'
                    ? '#10B981'
                    : health?.status === 'degraded'
                      ? '#F59E0B'
                      : health?.status === 'offline'
                        ? '#EF4444'
                        : '#6B7280';

                return (
                  <div
                    key={server.id}
                    style={{
                      padding: '16px',
                      borderRadius: '12px',
                      backgroundColor: server.enabled ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.015)',
                      border:
                        isPrimary && server.enabled
                          ? '1px solid rgba(245, 197, 24, 0.45)'
                          : '1px solid rgba(255, 255, 255, 0.09)',
                      opacity: server.enabled ? 1 : 0.68,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '12px',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      {/* Left: Priority Badge + Identity */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 280px', minWidth: 0 }}>
                        <div
                          style={{
                            minWidth: '92px',
                            textAlign: 'center',
                            padding: '6px 10px',
                            borderRadius: '8px',
                            backgroundColor: isPrimary ? 'rgba(245, 197, 24, 0.16)' : 'rgba(255, 255, 255, 0.06)',
                            color: isPrimary ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            flexShrink: 0,
                          }}
                        >
                          {isPrimary ? '#1 PRIMARY' : `#${idx + 1} FALLBACK`}
                        </div>

                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '14.5px', fontWeight: 800, color: '#FFFFFF' }}>
                              {tech.techName}
                            </span>
                            <span
                              style={{
                                fontFamily: 'monospace',
                                fontSize: '10.5px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(255, 255, 255, 0.07)',
                                color: '#9CA3AF',
                              }}
                            >
                              {server.id}
                            </span>
                            {health && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  color: healthColor,
                                }}
                              >
                                <span
                                  style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '50%',
                                    backgroundColor: healthColor,
                                  }}
                                />
                                {health.latencyMs != null ? `${health.latencyMs}ms` : health.status}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '3px' }}>
                            {tech.note}
                          </div>
                        </div>
                      </div>

                      {/* Right Controls: Display Name + Reorder + Popup Shield + Enable Toggle */}
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                        <div style={{ width: '175px' }}>
                          <label
                            htmlFor={`display-name-${server.id}`}
                            style={{
                              display: 'block',
                              fontSize: '10px',
                              fontWeight: 700,
                              color: '#9CA3AF',
                              textTransform: 'uppercase',
                              marginBottom: '4px',
                            }}
                          >
                            Display Name
                          </label>
                          <input
                            id={`display-name-${server.id}`}
                            type="text"
                            value={server.displayName}
                            onChange={(e) => handleNameChange(server.id, e.target.value)}
                            placeholder={`Server ${idx + 1}`}
                            style={{
                              width: '100%',
                              padding: '8px 10px',
                              borderRadius: '8px',
                              backgroundColor: 'rgba(0, 0, 0, 0.35)',
                              border: '1px solid rgba(255, 255, 255, 0.14)',
                              color: '#FFFFFF',
                              fontSize: '13px',
                              fontWeight: 700,
                              boxSizing: 'border-box',
                            }}
                          />
                        </div>

                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => moveServer(idx, -1)}
                            disabled={idx === 0}
                            title="Move Up"
                            aria-label={`Move ${server.displayName} up`}
                            style={{
                              padding: '9px 9px',
                              borderRadius: '8px',
                              backgroundColor: 'rgba(255, 255, 255, 0.06)',
                              border: '1px solid rgba(255, 255, 255, 0.12)',
                              color: idx === 0 ? '#4B5563' : '#FFFFFF',
                              cursor: idx === 0 ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveServer(idx, 1)}
                            disabled={idx === servers.length - 1}
                            title="Move Down"
                            aria-label={`Move ${server.displayName} down`}
                            style={{
                              padding: '9px 9px',
                              borderRadius: '8px',
                              backgroundColor: 'rgba(255, 255, 255, 0.06)',
                              border: '1px solid rgba(255, 255, 255, 0.12)',
                              color: idx === servers.length - 1 ? '#4B5563' : '#FFFFFF',
                              cursor: idx === servers.length - 1 ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            <ArrowDown size={14} />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleTogglePopupShield(server.id)}
                          title="Optional sandbox popup shield (leave OFF if provider shows Sandbox Detected)"
                          style={{
                            padding: '9px 11px',
                            borderRadius: '8px',
                            backgroundColor: server.popupShield
                              ? 'rgba(59, 130, 246, 0.16)'
                              : 'rgba(255, 255, 255, 0.04)',
                            border: server.popupShield
                              ? '1px solid rgba(59, 130, 246, 0.45)'
                              : '1px solid rgba(255, 255, 255, 0.12)',
                            color: server.popupShield ? '#93C5FD' : '#9CA3AF',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          <Shield size={13} />
                          <span>Shield: {server.popupShield ? 'ON' : 'OFF'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleEnabled(server.id)}
                          style={{
                            minWidth: '94px',
                            padding: '9px 12px',
                            borderRadius: '8px',
                            backgroundColor: server.enabled ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.14)',
                            border: server.enabled ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)',
                            color: server.enabled ? '#34D399' : '#FCA5A5',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                          }}
                        >
                          {server.enabled && <CheckCircle2 size={13} />}
                          <span>{server.enabled ? 'Enabled' : 'Disabled'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline NexStream API Key Row inside the single unified server list */}
                    {server.id === 'nexstream' && (
                      <div
                        style={{
                          paddingTop: '12px',
                          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <KeyRound size={15} color="var(--brand-gold, #F5C518)" />
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#E5E7EB' }}>
                            NexStream API Key
                          </span>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: '9999px',
                              backgroundColor: nexApiKey.trim() || envFallback ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 197, 24, 0.14)',
                              color: nexApiKey.trim() || envFallback ? '#34D399' : '#F5C518',
                              border: nexApiKey.trim() || envFallback ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 197, 24, 0.3)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <ShieldCheck size={12} />
                            {nexApiKey.trim()
                              ? 'Admin DB Key Active'
                              : envFallback
                                ? 'ENV Fallback Active'
                                : 'Missing Key'}
                          </span>
                        </div>

                        <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '460px' }}>
                          <input
                            type={showApiKey ? 'text' : 'password'}
                            value={nexApiKey}
                            onChange={(e) => setNexApiKey(e.target.value)}
                            placeholder="Paste Codespecters / NexStream API key"
                            style={{
                              width: '100%',
                              padding: '9px 40px 9px 12px',
                              borderRadius: '8px',
                              backgroundColor: 'rgba(0, 0, 0, 0.35)',
                              border: '1px solid rgba(255, 255, 255, 0.14)',
                              color: '#FFFFFF',
                              fontSize: '13px',
                              fontFamily: 'monospace',
                              boxSizing: 'border-box',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowApiKey((p) => !p)}
                            aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                            style={{
                              position: 'absolute',
                              right: '8px',
                              top: '50%',
                              transform: 'translateY(-50%)',
                              background: 'none',
                              border: 'none',
                              color: '#9CA3AF',
                              cursor: 'pointer',
                              padding: '4px',
                              display: 'flex',
                            }}
                          >
                            {showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Global Playback Controls (below single server list in same card) */}
          <div
            style={{
              paddingTop: '18px',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <SlidersHorizontal size={17} color="var(--brand-gold, #F5C518)" />
                <h2 style={{ fontSize: '15.5px', fontWeight: 800, margin: 0 }}>
                  Global Playback &amp; Failover Controls
                </h2>
              </div>
              <span style={{ fontSize: '11.5px', color: upstreamConfigured ? '#34D399' : '#9CA3AF', fontWeight: 700 }}>
                {upstreamConfigured ? 'SOURCE_API_URL Connected' : 'Direct / Local Embed Mode'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
              <div>
                <label
                  htmlFor="global-source-strategy"
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#9CA3AF',
                    textTransform: 'uppercase',
                    marginBottom: '6px',
                  }}
                >
                  Default Source Strategy
                </label>
                <select
                  id="global-source-strategy"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as SourceStrategy)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#0E0E14',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="direct-then-iframe">Direct then Iframe (prefer HLS/MP4, embed fallback)</option>
                  <option value="iframe-only">Iframe Only (use ordered servers directly)</option>
                  <option value="direct-only">Direct Only (HLS / MP4 only — no iframes)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="global-test-tmdb"
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#9CA3AF',
                    textTransform: 'uppercase',
                    marginBottom: '6px',
                  }}
                >
                  Default Test TMDB ID
                </label>
                <input
                  id="global-test-tmdb"
                  type="text"
                  value={testTmdbId}
                  onChange={(e) => setTestTmdbId(e.target.value)}
                  placeholder="27205"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#0E0E14',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: '12px',
                padding: '14px',
                borderRadius: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.025)',
                border: '1px solid rgba(255, 255, 255, 0.07)',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={featureFlags.enableHindiPrimaryProvider}
                  onChange={(e) => setFeatureFlags((f) => ({ ...f, enableHindiPrimaryProvider: e.target.checked }))}
                  style={{ accentColor: '#10B981', cursor: 'pointer' }}
                />
                <span><strong>Hindi Audio Probe</strong> (when Moonflix is #1)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={featureFlags.enableAutoFailover}
                  onChange={(e) => setFeatureFlags((f) => ({ ...f, enableAutoFailover: e.target.checked }))}
                  style={{ accentColor: '#10B981', cursor: 'pointer' }}
                />
                <span><strong>Auto-Failover</strong> (advance on error/timeout)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={featureFlags.allowManualServerSwitch}
                  onChange={(e) => setFeatureFlags((f) => ({ ...f, allowManualServerSwitch: e.target.checked }))}
                  style={{ accentColor: '#60A5FA', cursor: 'pointer' }}
                />
                <span><strong>Show Switch Server</strong> in Player</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: featureFlags.forceLegacyVidPrime ? '#FBBF24' : '#E5E7EB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={featureFlags.forceLegacyVidPrime}
                  onChange={(e) => setFeatureFlags((f) => ({ ...f, forceLegacyVidPrime: e.target.checked }))}
                  style={{ accentColor: '#F59E0B', cursor: 'pointer' }}
                />
                <span><strong>Force Legacy VidPrime</strong> (emergency rollback)</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
