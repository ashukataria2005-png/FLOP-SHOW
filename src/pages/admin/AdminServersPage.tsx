import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { SourceEnginePanel } from '../../components/admin/SourceEnginePanel';
import {
  normalizeRemoteStreamConfig,
  saveCachedRemoteStreamConfig,
} from '../../../lib/sources/remoteStreamConfig';
import { saveStoredPublicProviders } from '../../../lib/sources/providers';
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
  ShieldCheck
} from 'lucide-react';

type ManagedServerId = 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';

interface ServerItem {
  id: ManagedServerId;
  displayName: string;
  enabled: boolean;
  priority: number;
  apiKey?: string;
}

const PROVIDER_TECH_INFO: Record<ManagedServerId, { techName: string; note: string }> = {
  moonflix: {
    techName: 'Moonflix (Hindi Primary / HLS)',
    note: 'Direct Hindi-defaulted HLS & clean iframe mirrors (keeps existing pipeline untouched).',
  },
  bingeapi: {
    techName: 'BingeAPI (https://bingeapi.st)',
    note: 'Multi-source iframe embed with two-way player telemetry & postMessage resume.',
  },
  embedwave: {
    techName: 'EmbedWave (https://embedwave.cc)',
    note: 'Fast multi-mirror embed player (keeps existing EmbedWave pipeline untouched).',
  },
  nexstream: {
    techName: 'NexStream (https://api.codespecters.com)',
    note: 'Codespecters embed engine with automatic saved &progress= resume parameter.',
  },
};

export const AdminServersPage: React.FC<{ onNavigateTab: (tab: string) => void }> = () => {
  const { showToast } = useApp();
  const [servers, setServers] = useState<ServerItem[]>([
    { id: 'moonflix', displayName: 'Server 1', enabled: true, priority: 1 },
    { id: 'bingeapi', displayName: 'Server 2', enabled: true, priority: 2 },
    { id: 'embedwave', displayName: 'Server 3', enabled: true, priority: 3 },
    { id: 'nexstream', displayName: 'Server 4', enabled: true, priority: 4, apiKey: '' },
  ]);
  const [nexApiKey, setNexApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [envFallback, setEnvFallback] = useState(false);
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
      setEnvFallback(Boolean(res?.envFallbackConfigured));
    } catch (err: any) {
      showToast(err?.message || 'Failed to load streaming server settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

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

  const handleNameChange = (id: ManagedServerId, nextName: string) => {
    setServers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, displayName: nextName } : item))
    );
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const payload = servers.map((s, idx) => ({
        id: s.id,
        displayName: (s.displayName || '').trim() || `Server ${idx + 1}`,
        enabled: s.enabled,
        priority: idx + 1,
        ...(s.id === 'nexstream' ? { apiKey: nexApiKey.trim() } : {}),
      }));
      const res = await api.sources.updateAdminStreamingServers(payload);
      if (Array.isArray(res?.servers)) {
        const sorted = [...res.servers].sort((a, b) => a.priority - b.priority);
        setServers(sorted);
        const nex = sorted.find((s) => s.id === 'nexstream');
        setNexApiKey(nex?.apiKey || '');
      }
      // Refresh cached public source config across local state cleanly
      void api.sources.getPublicConfig().then((pubRes) => {
        if (pubRes?.config?.remoteConfig) {
          saveCachedRemoteStreamConfig(normalizeRemoteStreamConfig(pubRes.config.remoteConfig));
        }
        if (Array.isArray(pubRes?.config?.providers)) {
          saveStoredPublicProviders(pubRes.config.providers);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('flopshow_source_config_updated'));
        }
      }).catch(() => {});
      showToast(res?.message || 'Streaming servers saved & pushed live!', 'success');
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
          marginBottom: '24px',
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
            Control server playback priority (1st Primary → 4th Fallback), rename public server labels (e.g. Server 1–4), enable/disable sources, and configure your NexStream API Key.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* NexStream API Key Card */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '16px',
              padding: '22px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <KeyRound size={18} color="var(--brand-gold, #F5C518)" />
                <h2 style={{ fontSize: '16px', fontWeight: 800, margin: 0 }}>NexStream (Codespecters) API Key</h2>
              </div>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  backgroundColor: nexApiKey.trim() || envFallback ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 197, 24, 0.14)',
                  color: nexApiKey.trim() || envFallback ? '#34D399' : '#F5C518',
                  border: nexApiKey.trim() || envFallback ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 197, 24, 0.3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <ShieldCheck size={13} />
                {nexApiKey.trim()
                  ? 'Configured via Admin DB'
                  : envFallback
                    ? 'Configured via Server ENV (NEXSTREAM_API_KEY)'
                    : 'Not Configured (Add API Key below)'}
              </span>
            </div>

            <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '0 0 12px', lineHeight: 1.5 }}>
              Used securely on the backend when generating{' '}
              <code style={{ color: '#E5E7EB' }}>https://api.codespecters.com/embed/...?apikey=...&amp;progress=...</code>{' '}
              urls. Falls back to server environment <code style={{ color: '#E5E7EB' }}>NEXSTREAM_API_KEY</code> if left blank.
            </p>

            <div style={{ position: 'relative', maxWidth: '540px' }}>
              <input
                type={showApiKey ? 'text' : 'password'}
                value={nexApiKey}
                onChange={(e) => setNexApiKey(e.target.value)}
                placeholder="Paste your Codespecters / NexStream API key"
                style={{
                  width: '100%',
                  padding: '11px 44px 11px 14px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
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
                  right: '10px',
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
                {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Priority Order & Display Name Cards */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '16px',
              padding: '22px',
            }}
          >
            <div style={{ marginBottom: '16px' }}>
              <h2 style={{ fontSize: '16px', fontWeight: 800, margin: '0 0 4px' }}>
                Playback Priority &amp; User Display Names
              </h2>
              <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: 0 }}>
                Users only see the custom Display Name (such as <strong>Server 1</strong>, <strong>Server 2</strong>) in the video player switcher.
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {servers.map((server, idx) => {
                const tech = PROVIDER_TECH_INFO[server.id];
                const isPrimary = idx === 0;
                return (
                  <div
                    key={server.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'auto minmax(0, 1fr) minmax(180px, 240px) auto auto',
                      gap: '14px',
                      alignItems: 'center',
                      padding: '16px',
                      borderRadius: '12px',
                      backgroundColor: server.enabled ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.015)',
                      border: isPrimary && server.enabled
                        ? '1px solid rgba(245, 197, 24, 0.45)'
                        : '1px solid rgba(255, 255, 255, 0.09)',
                      opacity: server.enabled ? 1 : 0.65,
                    }}
                  >
                    {/* Priority Badge */}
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
                      }}
                    >
                      {isPrimary ? '#1 PRIMARY' : `#${idx + 1} FALLBACK`}
                    </div>

                    {/* Internal Provider Identity */}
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
                      </div>
                      <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '3px' }}>
                        {tech.note}
                      </div>
                    </div>

                    {/* Custom User-Facing Display Name */}
                    <div>
                      <label
                        htmlFor={`display-name-${server.id}`}
                        style={{
                          display: 'block',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          color: '#9CA3AF',
                          textTransform: 'uppercase',
                          marginBottom: '4px',
                        }}
                      >
                        User Display Label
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

                    {/* Reorder Up / Down */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={() => moveServer(idx, -1)}
                        disabled={idx === 0}
                        title="Move Up"
                        style={{
                          padding: '5px 8px',
                          borderRadius: '6px',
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
                        style={{
                          padding: '5px 8px',
                          borderRadius: '6px',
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

                    {/* Enable / Disable Toggle */}
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(server.id)}
                      style={{
                        minWidth: '94px',
                        padding: '8px 12px',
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
                );
              })}
            </div>
          </div>

          {/* Consolidated Advanced Source Engine Strategy, Feature Flags, Health & Live Stream Tester */}
          <div style={{ marginTop: '8px' }}>
            <SourceEnginePanel
              onToast={showToast}
              onConfigSaved={() => {
                void loadServers();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
