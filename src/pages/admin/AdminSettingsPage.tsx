import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp, invalidateStreamDomainConfigCache } from '../../context/AppContext';
import { AppThemeSelector } from '../../components/admin/AppThemeSelector';
import {
  Sliders,
  Save,
  Loader2,
  Shield,
  ShieldCheck,
  ShieldAlert,
  HelpCircle,
  RotateCcw,
  Share2,
  Send,
  Instagram,
  Facebook,
  Youtube,
  Twitter,
  Linkedin,
  Server,
  Globe,
  Copy,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Activity,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { getSavedSocials, saveSocials, SocialLinks } from '../../utils/socials';
import {
  EmbedServerTemplate,
  DEFAULT_EMBED_SERVER_TEMPLATES,
  DEFAULT_MOVIEBOX_WEB_DOMAINS,
  DEFAULT_MOVIEBOX_MOBILE_DOMAINS,
  DEFAULT_MOVIEBOX_STREAM_REFERER,
  getSavedEmbedTemplates,
  saveEmbedTemplates,
  saveStreamDomainConfig,
  normalizeDomainListInput,
  normalizeEmbedTemplates,
  interpolateEmbedTemplate
} from '../../utils/mediaUrl';

interface AdminSettingsPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
}

export const AdminSettingsPage: React.FC<AdminSettingsPageProps> = ({ onNavigateTab }) => {
  const { theme, setTheme, plansEnabled, setPlansEnabled, showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Settings State
  const [platformName, setPlatformName] = useState('FLOPSHOW');
  const [platformTagline, setPlatformTagline] = useState('Stream the Unstreamable');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [supportEmail, setSupportEmail] = useState('support@flopshow.tv');
  const [defaultResolution, setDefaultResolution] = useState('1080p');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [allowGuestBrowsing, setAllowGuestBrowsing] = useState(true);

  // Social Links State
  const [socials, setSocials] = useState<SocialLinks>(() => getSavedSocials());

  // Dynamic Embed Base URL Templates State
  const [embedTemplates, setEmbedTemplates] = useState<EmbedServerTemplate[]>(() => getSavedEmbedTemplates());
  const [testingServerId, setTestingServerId] = useState<string | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, { healthy: boolean; status: number; latencyMs: number; reason?: string }>>({});
  const [savingEmbeds, setSavingEmbeds] = useState(false);

  // Dynamic MovieBox & Stream Proxy Domain State
  const [movieboxWebDomainsText, setMovieboxWebDomainsText] = useState<string>(DEFAULT_MOVIEBOX_WEB_DOMAINS.join('\n'));
  const [movieboxMobileDomainsText, setMovieboxMobileDomainsText] = useState<string>(DEFAULT_MOVIEBOX_MOBILE_DOMAINS.join('\n'));
  const [movieboxStreamReferer, setMovieboxStreamReferer] = useState<string>(DEFAULT_MOVIEBOX_STREAM_REFERER);
  const [streamProxyUrl, setStreamProxyUrl] = useState<string>('');
  const [savingDomains, setSavingDomains] = useState(false);
  const [testingDomains, setTestingDomains] = useState(false);
  const [domainTestResults, setDomainTestResults] = useState<Record<string, { ok: boolean; label: string }>>({});
  const [showWorkerSnippet, setShowWorkerSnippet] = useState(false);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await api.admin.getSettings();
      if (res.settings) {
        if (res.settings.platform_name) setPlatformName(res.settings.platform_name);
        if (res.settings.platform_tagline) setPlatformTagline(res.settings.platform_tagline);
        if (res.settings.currency_symbol) setCurrencySymbol(res.settings.currency_symbol);
        if (res.settings.support_email) setSupportEmail(res.settings.support_email);
        if (res.settings.default_resolution) setDefaultResolution(res.settings.default_resolution);
        if (res.settings.maintenance_mode !== undefined) setMaintenanceMode(res.settings.maintenance_mode === 'true');
        if (res.settings.allow_guest_browsing !== undefined) setAllowGuestBrowsing(res.settings.allow_guest_browsing === 'true');
        if (res.settings.plans_enabled !== undefined) setPlansEnabled(res.settings.plans_enabled !== 'false');
        if (res.settings.app_theme && (res.settings.app_theme === 'netflix-red' || res.settings.app_theme === 'flopshow-gold')) {
          setTheme(res.settings.app_theme as any);
        }
        const loadedWeb = normalizeDomainListInput(res.settings.moviebox_web_domains, DEFAULT_MOVIEBOX_WEB_DOMAINS);
        const loadedMob = normalizeDomainListInput(res.settings.moviebox_mobile_domains, DEFAULT_MOVIEBOX_MOBILE_DOMAINS);
        const loadedRef = res.settings.moviebox_stream_referer || DEFAULT_MOVIEBOX_STREAM_REFERER;
        const loadedProxy = res.settings.stream_proxy_url || '';
        setMovieboxWebDomainsText(loadedWeb.join('\n'));
        setMovieboxMobileDomainsText(loadedMob.join('\n'));
        setMovieboxStreamReferer(loadedRef);
        setStreamProxyUrl(loadedProxy);

        let loadedTemplates = embedTemplates;
        if (res.settings.embed_server_templates) {
          try {
            const parsed = JSON.parse(res.settings.embed_server_templates);
            loadedTemplates = saveEmbedTemplates(normalizeEmbedTemplates(parsed));
            setEmbedTemplates(loadedTemplates);
          } catch {
            // Keep existing templates
          }
        }
        saveStreamDomainConfig({
          movieboxWebDomains: loadedWeb,
          movieboxMobileDomains: loadedMob,
          movieboxStreamReferer: loadedRef,
          streamProxyUrl: loadedProxy,
          templates: loadedTemplates,
        });
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load application settings.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleMoveTemplate = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= embedTemplates.length) return;
    setEmbedTemplates(prev => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next.map((tpl, idx) => ({
        ...tpl,
        shortLabel: tpl.shortLabel.startsWith('S') ? `S${idx + 1}` : tpl.shortLabel
      }));
    });
  };

  const handleUpdateTemplate = (id: string, patch: Partial<EmbedServerTemplate>) => {
    setEmbedTemplates(prev => prev.map(tpl => (tpl.id === id ? { ...tpl, ...patch } : tpl)));
  };

  const handleAddTemplate = () => {
    const idx = embedTemplates.length + 1;
    setEmbedTemplates(prev => [
      ...prev,
      {
        id: `server-${Date.now()}`,
        shortLabel: `F${idx}`,
        name: `Fallback ${idx}`,
        movieTemplate: 'https://vidlink.pro/movie/{tmdbId}?primaryColor=f59e0b&autoplay=true',
        tvTemplate: 'https://vidlink.pro/tv/{tmdbId}/{season}/{episode}?primaryColor=f59e0b&autoplay=true',
        sandbox: true,
        enabled: true,
      }
    ]);
  };

  const handleDeleteTemplate = (id: string) => {
    if (embedTemplates.length <= 1) {
      showToast('At least one embed server template must remain.', 'info');
      return;
    }
    setEmbedTemplates(prev => prev.filter(t => t.id !== id));
  };

  const handleTestLiveTemplate = async (tpl: EmbedServerTemplate) => {
    const testUrl = interpolateEmbedTemplate(tpl.movieTemplate || tpl.tvTemplate, '155', 1, 1);
    setTestingServerId(tpl.id);
    try {
      const res = await api.stream.probe({
        candidates: [{ id: tpl.id, url: testUrl }]
      });
      const r = res?.results?.[0];
      if (r) {
        setProbeResults(prev => ({
          ...prev,
          [tpl.id]: {
            healthy: r.healthy,
            status: r.status,
            latencyMs: r.latencyMs,
            reason: r.reason
          }
        }));
        if (r.healthy) {
          showToast(`${tpl.name} is ONLINE (${r.latencyMs}ms • HTTP ${r.status})`, 'success');
        } else {
          showToast(`${tpl.name} probe failed: ${r.reason || `HTTP ${r.status}`}`, 'error');
        }
      }
    } catch (err: any) {
      setProbeResults(prev => ({
        ...prev,
        [tpl.id]: { healthy: false, status: 0, latencyMs: 0, reason: err?.message || 'Probe error' }
      }));
      showToast(`Probe error for ${tpl.name}: ${err?.message || 'timeout'}`, 'error');
    } finally {
      setTestingServerId(null);
    }
  };

  const buildDomainSettingsPayload = () => {
    const webList = normalizeDomainListInput(movieboxWebDomainsText, DEFAULT_MOVIEBOX_WEB_DOMAINS);
    const mobileList = normalizeDomainListInput(movieboxMobileDomainsText, DEFAULT_MOVIEBOX_MOBILE_DOMAINS);
    const cleanRef = /^https?:\/\//i.test(movieboxStreamReferer.trim())
      ? movieboxStreamReferer.trim()
      : DEFAULT_MOVIEBOX_STREAM_REFERER;
    const cleanProxy = streamProxyUrl.trim();
    return {
      webList,
      mobileList,
      cleanRef,
      cleanProxy,
    };
  };

  const handleSaveMovieBoxDomainsOnly = async () => {
    const { webList, mobileList, cleanRef, cleanProxy } = buildDomainSettingsPayload();
    setMovieboxWebDomainsText(webList.join('\n'));
    setMovieboxMobileDomainsText(mobileList.join('\n'));
    setMovieboxStreamReferer(cleanRef);
    setStreamProxyUrl(cleanProxy);
    saveStreamDomainConfig({
      movieboxWebDomains: webList,
      movieboxMobileDomains: mobileList,
      movieboxStreamReferer: cleanRef,
      streamProxyUrl: cleanProxy,
      templates: embedTemplates,
    });
    invalidateStreamDomainConfigCache();
    try {
      setSavingDomains(true);
      await api.admin.updateSettings({
        moviebox_web_domains: webList.join('\n'),
        moviebox_mobile_domains: mobileList.join('\n'),
        moviebox_stream_referer: cleanRef,
        stream_proxy_url: cleanProxy,
      });
      showToast('MovieBox & Streaming domains saved & synced live!', 'success');
    } catch (err: any) {
      showToast(err?.message ? `Saved locally; DB sync failed: ${err.message}` : 'Saved locally!', 'info');
    } finally {
      setSavingDomains(false);
    }
  };

  const handleTestMovieBoxDomains = async () => {
    const { webList, mobileList } = buildDomainSettingsPayload();
    const targets = [
      ...webList.map(u => ({ url: u, path: '/wefeed-h5-bff/web/subject/detail?subjectId=6391474290696802080' })),
      ...mobileList.slice(0, 4).map(u => ({ url: u, path: '/' })),
    ];
    setTestingDomains(true);
    const nextResults: Record<string, { ok: boolean; label: string }> = {};
    await Promise.all(
      targets.map(async t => {
        const started = Date.now();
        try {
          const r = await fetch(`${t.url}${t.path}`, { signal: AbortSignal.timeout(4500) });
          const ms = Date.now() - started;
          nextResults[t.url] = { ok: r.status < 500 && r.status !== 403, label: `HTTP ${r.status} (${ms}ms)` };
        } catch (err: any) {
          nextResults[t.url] = { ok: false, label: err?.name === 'TimeoutError' ? 'Timeout' : 'Blocked/Err' };
        }
      })
    );
    setDomainTestResults(nextResults);
    setTestingDomains(false);
  };

  const handleSaveEmbedServersOnly = async () => {
    try {
      setSavingEmbeds(true);
      const normalized = saveEmbedTemplates(embedTemplates);
      setEmbedTemplates(normalized);
      saveStreamDomainConfig({ templates: normalized });
      invalidateStreamDomainConfigCache();
      await api.admin.updateSettings({
        embed_server_templates: JSON.stringify(normalized)
      });
      showToast('Fallback Player domains & order saved live!', 'success');
    } catch (err: any) {
      saveEmbedTemplates(embedTemplates);
      invalidateStreamDomainConfigCache();
      showToast(err?.message ? `Saved locally; DB sync failed: ${err.message}` : 'Saved locally!', 'info');
    } finally {
      setSavingEmbeds(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      saveSocials(socials);
      const normalizedEmbeds = saveEmbedTemplates(embedTemplates);
      setEmbedTemplates(normalizedEmbeds);
      const { webList, mobileList, cleanRef, cleanProxy } = buildDomainSettingsPayload();
      saveStreamDomainConfig({
        movieboxWebDomains: webList,
        movieboxMobileDomains: mobileList,
        movieboxStreamReferer: cleanRef,
        streamProxyUrl: cleanProxy,
        templates: normalizedEmbeds,
      });
      invalidateStreamDomainConfigCache();
      await api.admin.updateSettings({
        platform_name: platformName.trim(),
        platform_tagline: platformTagline.trim(),
        currency_symbol: currencySymbol.trim(),
        support_email: supportEmail.trim(),
        default_resolution: defaultResolution,
        maintenance_mode: String(maintenanceMode),
        allow_guest_browsing: String(allowGuestBrowsing),
        plans_enabled: String(plansEnabled),
        app_theme: theme,
        moviebox_web_domains: webList.join('\n'),
        moviebox_mobile_domains: mobileList.join('\n'),
        moviebox_stream_referer: cleanRef,
        stream_proxy_url: cleanProxy,
        embed_server_templates: JSON.stringify(normalizedEmbeds)
      });
      showToast('All Platform, MovieBox Domains & Fallback settings saved!', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: '12px', color: '#9CA3AF' }}>
        <Loader2 className="animate-spin" size={28} style={{ color: 'var(--brand-gold, #F5C518)' }} />
        <span>Loading system configurations...</span>
      </div>
    );
  }

  return (
    <div style={{ padding: '32px 24px', maxWidth: '1000px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em', marginBottom: '6px' }}>
          Application Settings & Controls
        </h1>
        <p style={{ fontSize: '14px', color: '#9CA3AF' }}>
          Configure global platform branding, default streaming player resolutions, contact channels, and system modes.
        </p>
      </div>

      <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
        {/* App Theme Section */}
        <AppThemeSelector />

        {/* Section 1: Platform Branding */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Brand & Identity</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Platform Name
              </label>
              <input
                type="text"
                value={platformName}
                onChange={e => setPlatformName(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Platform Tagline
              </label>
              <input
                type="text"
                value={platformTagline}
                onChange={e => setPlatformTagline(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Financial & Support */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HelpCircle size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Currency & Customer Support</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Currency Symbol
              </label>
              <input
                type="text"
                value={currencySymbol}
                onChange={e => setCurrencySymbol(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Support Contact Email
              </label>
              <input
                type="email"
                value={supportEmail}
                onChange={e => setSupportEmail(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
        </div>

        {/* Section 3: Media & Video Player */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Media Player & Access Controls</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px', marginBottom: '20px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Default Playback Resolution
              </label>
              <select
                value={defaultResolution}
                onChange={e => setDefaultResolution(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: '#1E1E2A',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              >
                <option value="1080p">1080p Full HD (Recommended)</option>
                <option value="720p">720p HD</option>
                <option value="480p">480p Standard</option>
                <option value="auto">Adaptive Bitrate (HLS Auto)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Plans & Monetization System Master Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: plansEnabled ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 197, 24, 0.08)',
                border: plansEnabled ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 197, 24, 0.3)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: plansEnabled ? '#34D399' : '#F5C518', display: 'block' }}>
                  Plans &amp; Monetization System ({plansEnabled ? 'ON — Paid Plans Active' : 'OFF — 100% Free Watching'})
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  When OFF, all movies and series are 100% free for everyone and all Plans, Pricing, Upgrade &amp; Subscribe UI is hidden.
                </span>
              </div>
              <input
                type="checkbox"
                checked={plansEnabled}
                onChange={e => setPlansEnabled(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#10B981', cursor: 'pointer' }}
              />
            </label>

            {/* Maintenance Mode Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: maintenanceMode ? 'rgba(239, 68, 68, 0.1)' : 'rgba(255, 255, 255, 0.02)',
                border: maintenanceMode ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(255, 255, 255, 0.06)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: maintenanceMode ? '#F87171' : '#FFFFFF', display: 'block' }}>
                  Maintenance Mode
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  When enabled, shows a maintenance notice to non-admin visitors.
                </span>
              </div>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={e => setMaintenanceMode(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#EF4444', cursor: 'pointer' }}
              />
            </label>

            {/* Guest Browsing Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.06)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', display: 'block' }}>
                  Allow Guest Browsing
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  Allow unauthenticated visitors to browse catalog and preview trailers before sign in.
                </span>
              </div>
              <input
                type="checkbox"
                checked={allowGuestBrowsing}
                onChange={e => setAllowGuestBrowsing(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: 'var(--brand-gold, #F5C518)', cursor: 'pointer' }}
              />
            </label>
          </div>
        </div>

        {/* Section 3A: MovieBox Live Domains & Proxy Control (Dynamic) */}
        <div
          id="moviebox-domains-section"
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(245, 197, 24, 0.22)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '10px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Globe size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
              <span>MovieBox &amp; Stream Domains (Dynamic Control)</span>
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleTestMovieBoxDomains}
                disabled={testingDomains}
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
                  cursor: 'pointer'
                }}
              >
                {testingDomains ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
                <span>Test Domains</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMovieboxWebDomainsText(DEFAULT_MOVIEBOX_WEB_DOMAINS.join('\n'));
                  setMovieboxMobileDomainsText(DEFAULT_MOVIEBOX_MOBILE_DOMAINS.join('\n'));
                  setMovieboxStreamReferer(DEFAULT_MOVIEBOX_STREAM_REFERER);
                  setDomainTestResults({});
                  showToast('Reset MovieBox domain pools to defaults.', 'info');
                }}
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
                  cursor: 'pointer'
                }}
              >
                <RotateCcw size={13} />
                <span>Reset Defaults</span>
              </button>
              <button
                type="button"
                onClick={handleSaveMovieBoxDomainsOnly}
                disabled={savingDomains}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(245, 197, 24, 0.16)',
                  border: '1px solid rgba(245, 197, 24, 0.45)',
                  color: 'var(--brand-gold, #F5C518)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {savingDomains ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                <span>Save Domains</span>
              </button>
            </div>
          </div>

          <p style={{ fontSize: '13px', color: '#9CA3AF', marginBottom: '16px', lineHeight: 1.5 }}>
            If MovieBox changes its website, API, or Referer domains in the future, update them here and click <strong style={{ color: '#FBBF24' }}>Save Domains</strong>. Both the backend and browser stream resolvers apply changes immediately without any code deploy.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px', marginBottom: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px', textTransform: 'uppercase' }}>
                MovieBox Web (H5) Domains (One per line — H.264 1080p)
              </label>
              <textarea
                rows={4}
                value={movieboxWebDomainsText}
                onChange={e => setMovieboxWebDomainsText(e.target.value)}
                placeholder="https://h5.aoneroom.com"
                className="selectable-text"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(0, 0, 0, 0.35)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#E5E7EB',
                  fontSize: '12.5px',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box',
                  resize: 'vertical'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px', textTransform: 'uppercase' }}>
                MovieBox Mobile API Domains (One per line)
              </label>
              <textarea
                rows={4}
                value={movieboxMobileDomainsText}
                onChange={e => setMovieboxMobileDomainsText(e.target.value)}
                placeholder="https://api6.aoneroom.com"
                className="selectable-text"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(0, 0, 0, 0.35)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#E5E7EB',
                  fontSize: '12.5px',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box',
                  resize: 'vertical'
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px', textTransform: 'uppercase' }}>
                Stream CDN Referer Domain (For H.264 bcdnxw streams)
              </label>
              <input
                type="text"
                value={movieboxStreamReferer}
                onChange={e => setMovieboxStreamReferer(e.target.value)}
                placeholder="https://123movienow.cc/"
                className="selectable-text"
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(0, 0, 0, 0.35)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box'
                }}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                {['https://123movienow.cc/', 'https://moviebox.pk/', 'https://moviebox.ac/', 'https://movieboxapp.in/'].map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMovieboxStreamReferer(preset)}
                    style={{
                      padding: '2px 8px',
                      borderRadius: '6px',
                      fontSize: '10.5px',
                      backgroundColor: movieboxStreamReferer === preset ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255,255,255,0.06)',
                      border: movieboxStreamReferer === preset ? '1px solid rgba(245, 197, 24, 0.45)' : '1px solid rgba(255,255,255,0.1)',
                      color: movieboxStreamReferer === preset ? '#FBBF24' : '#9CA3AF',
                      cursor: 'pointer'
                    }}
                  >
                    {preset.replace(/^https?:\/\/|\/$/g, '')}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#D1D5DB', textTransform: 'uppercase' }}>
                  H.264 Stream Relay Proxy URL (Optional Cloudflare Worker)
                </label>
                <button
                  type="button"
                  onClick={() => setShowWorkerSnippet(v => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#60A5FA',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  {showWorkerSnippet ? 'Hide Setup' : 'Get Free Worker'}
                </button>
              </div>
              <input
                type="text"
                value={streamProxyUrl}
                onChange={e => setStreamProxyUrl(e.target.value)}
                placeholder="https://your-worker.workers.dev/?url={url}&referer={referer}"
                className="selectable-text"
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(0, 0, 0, 0.35)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box'
                }}
              />
              <span style={{ display: 'block', marginTop: '5px', fontSize: '11px', color: '#9CA3AF' }}>
                Add your Cloudflare Worker URL here to stream MovieBox 1080p H.264 MP4 directly inside the native player on all desktop &amp; mobile browsers.
              </span>
            </div>
          </div>

          {showWorkerSnippet && (
            <div style={{ marginTop: '14px', padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(0,0,0,0.4)', border: '1px solid rgba(96, 165, 250, 0.25)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#93C5FD' }}>
                  Deploy `cloudflare-worker/moviebox-proxy.js` in Cloudflare Dashboard (Free 100k req/day) and paste the `*.workers.dev` URL above.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText('https://dash.cloudflare.com/');
                    showToast('Opened instructions — deploy cloudflare-worker/moviebox-proxy.js from repo!', 'info');
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(59, 130, 246, 0.2)',
                    color: '#93C5FD',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Copy size={11} />
                  <span>Copy CF URL</span>
                </button>
              </div>
            </div>
          )}

          {Object.keys(domainTestResults).length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
              {Object.entries(domainTestResults).map(([host, r]) => (
                <span
                  key={host}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 9px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    backgroundColor: r.ok ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                    color: r.ok ? '#34D399' : '#F87171',
                    border: r.ok ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)',
                  }}
                >
                  {r.ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                  <span>{host.replace(/^https?:\/\//, '')}: {r.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Section 3B: Fallback H.264 Player Domains */}
        <div
          id="embed-base-urls-section"
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '10px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Server size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
              <span>Fallback H.264 Player Domains (Auto-Fallback)</span>
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setEmbedTemplates(DEFAULT_EMBED_SERVER_TEMPLATES);
                  setProbeResults({});
                  showToast('Reset to default fallback H.264 player domains.', 'info');
                }}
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
                  cursor: 'pointer'
                }}
              >
                <RotateCcw size={13} />
                <span>Reset Defaults</span>
              </button>
              <button
                type="button"
                onClick={handleAddTemplate}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(59, 130, 246, 0.15)',
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  color: '#60A5FA',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <Plus size={14} />
                <span>Add Server</span>
              </button>
              <button
                type="button"
                onClick={handleSaveEmbedServersOnly}
                disabled={savingEmbeds}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(245, 197, 24, 0.16)',
                  border: '1px solid rgba(245, 197, 24, 0.45)',
                  color: 'var(--brand-gold, #F5C518)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {savingEmbeds ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                <span>Save Embed Servers</span>
              </button>
            </div>
          </div>

          <p style={{ fontSize: '13px', color: '#9CA3AF', marginBottom: '18px', lineHeight: 1.5 }}>
            Used automatically when a browser cannot natively decode MovieBox HEVC streams or when direct streaming is unavailable. Edit or reorder domains here anytime using <code style={{ color: '#FBBF24' }}>{'{tmdbId}'}</code>, <code style={{ color: '#FBBF24' }}>{'{season}'}</code>, and <code style={{ color: '#FBBF24' }}>{'{episode}'}</code>.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {embedTemplates.map((tpl, index) => {
              const probe = probeResults[tpl.id];
              const isTesting = testingServerId === tpl.id;
              return (
                <div
                  key={tpl.id}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '12px',
                    backgroundColor: tpl.enabled ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.01)',
                    border: tpl.enabled ? '1px solid rgba(255, 255, 255, 0.1)' : '1px dashed rgba(255, 255, 255, 0.08)',
                    opacity: tpl.enabled ? 1 : 0.6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  {/* Row Header: Order, Enable, Name, Sandbox Toggle, Test Live, Reorder, Delete */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <input
                        type="checkbox"
                        checked={tpl.enabled}
                        onChange={e => handleUpdateTemplate(tpl.id, { enabled: e.target.checked })}
                        style={{ width: '16px', height: '16px', accentColor: 'var(--brand-gold, #F5C518)', cursor: 'pointer' }}
                        title="Enable or disable this server"
                      />
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          backgroundColor: index === 0 ? 'rgba(229, 9, 20, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                          border: index === 0 ? '1px solid rgba(229, 9, 20, 0.5)' : '1px solid rgba(255, 255, 255, 0.12)',
                          color: index === 0 ? '#FCA5A5' : '#FFFFFF',
                          fontSize: '11px',
                          fontWeight: 800
                        }}
                      >
                        #{index + 1} ({tpl.shortLabel})
                      </span>
                      <input
                        type="text"
                        value={tpl.name}
                        onChange={e => handleUpdateTemplate(tpl.id, { name: e.target.value })}
                        placeholder="Server Name (e.g. vidsrc.mov)"
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(0, 0, 0, 0.35)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          color: '#FFFFFF',
                          fontSize: '13px',
                          fontWeight: 700,
                          width: '160px'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateTemplate(tpl.id, { sandbox: !tpl.sandbox })}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '9999px',
                          border: tpl.sandbox ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(245, 158, 11, 0.5)',
                          backgroundColor: tpl.sandbox ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.16)',
                          color: tpl.sandbox ? '#34D399' : '#FBBF24',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title="Toggle strict iframe sandbox vs Compat (un-sandboxed + window.open blocker)"
                      >
                        {tpl.sandbox ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                        <span>{tpl.sandbox ? 'Sandbox (Ad-Free)' : 'Compat (Un-sandboxed)'}</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {probe && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '4px 8px',
                            borderRadius: '6px',
                            backgroundColor: probe.healthy ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                            color: probe.healthy ? '#34D399' : '#F87171'
                          }}
                        >
                          {probe.healthy ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                          <span>{probe.healthy ? `OK ${probe.latencyMs}ms` : (probe.reason || `HTTP ${probe.status}`)}</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => handleTestLiveTemplate(tpl)}
                        disabled={isTesting}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {isTesting ? <Loader2 size={12} className="animate-spin" /> : <Activity size={12} />}
                        <span>Test Live</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveTemplate(index, 'up')}
                        disabled={index === 0}
                        style={{
                          padding: '5px 7px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          color: index === 0 ? '#4B5563' : '#FFFFFF',
                          cursor: index === 0 ? 'not-allowed' : 'pointer'
                        }}
                        title="Move Up"
                      >
                        <ArrowUp size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveTemplate(index, 'down')}
                        disabled={index === embedTemplates.length - 1}
                        style={{
                          padding: '5px 7px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          color: index === embedTemplates.length - 1 ? '#4B5563' : '#FFFFFF',
                          cursor: index === embedTemplates.length - 1 ? 'not-allowed' : 'pointer'
                        }}
                        title="Move Down"
                      >
                        <ArrowDown size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        style={{
                          padding: '5px 7px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(239, 68, 68, 0.14)',
                          color: '#F87171',
                          cursor: 'pointer'
                        }}
                        title="Remove Server"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Movie & TV Base URL Template Inputs */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
                    <div>
                      <label style={{ fontSize: '10.5px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                        Movie Base URL Template
                      </label>
                      <input
                        type="text"
                        value={tpl.movieTemplate}
                        onChange={e => handleUpdateTemplate(tpl.id, { movieTemplate: e.target.value })}
                        placeholder="https://vidsrc.mov/embed/movie/{tmdbId}"
                        style={{
                          width: '100%',
                          marginTop: '4px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(0, 0, 0, 0.35)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          color: '#E5E7EB',
                          fontSize: '12.5px',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '10.5px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                        TV Series Base URL Template
                      </label>
                      <input
                        type="text"
                        value={tpl.tvTemplate}
                        onChange={e => handleUpdateTemplate(tpl.id, { tvTemplate: e.target.value })}
                        placeholder="https://vidsrc.mov/embed/tv/{tmdbId}/{season}/{episode}"
                        style={{
                          width: '100%',
                          marginTop: '4px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: 'rgba(0, 0, 0, 0.35)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          color: '#E5E7EB',
                          fontSize: '12.5px',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 4: Social Links & Community */}
        <div
          id="social-links-section"
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Share2 size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
              <span>Social Links &amp; Community Channels</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                saveSocials(socials);
                showToast('Social links saved and synchronized!', 'success');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                border: '1px solid rgba(245, 197, 24, 0.4)',
                color: 'var(--brand-gold, #F5C518)',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Save size={14} />
              <span>Save Socials Now</span>
            </button>
          </div>

          <p style={{ fontSize: '13px', color: '#9CA3AF', marginBottom: '20px' }}>
            Configure external social networks and the official Telegram broadcast channel. The Telegram link instantly updates the homepage Telegram promo card and community buttons across the mobile menu.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            {/* Telegram Channel */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(34, 158, 217, 0.07)', border: '1px solid rgba(34, 158, 217, 0.25)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#38BDF8', textTransform: 'uppercase' }}>
                <Send size={15} />
                <span>Telegram Channel URL (Homepage Card)</span>
              </label>
              <input
                type="url"
                value={socials.telegram}
                onChange={e => setSocials(prev => ({ ...prev, telegram: e.target.value }))}
                placeholder="https://t.me/yourchannel"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(0, 0, 0, 0.4)',
                  border: '1px solid rgba(34, 158, 217, 0.4)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
              <span style={{ fontSize: '11px', color: '#7DD3FC', marginTop: '6px', display: 'block' }}>
                Powers the interactive "Join Our Official Telegram" promo banner on Discover.
              </span>
            </div>

            {/* Instagram */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#E1306C', textTransform: 'uppercase' }}>
                <Instagram size={15} />
                <span>Instagram Profile URL</span>
              </label>
              <input
                type="url"
                value={socials.instagram}
                onChange={e => setSocials(prev => ({ ...prev, instagram: e.target.value }))}
                placeholder="https://instagram.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* YouTube */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#EF4444', textTransform: 'uppercase' }}>
                <Youtube size={15} />
                <span>YouTube Channel URL</span>
              </label>
              <input
                type="url"
                value={socials.youtube}
                onChange={e => setSocials(prev => ({ ...prev, youtube: e.target.value }))}
                placeholder="https://youtube.com/@flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* X / Twitter */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                <Twitter size={15} />
                <span>X / Twitter URL</span>
              </label>
              <input
                type="url"
                value={socials.twitter}
                onChange={e => setSocials(prev => ({ ...prev, twitter: e.target.value }))}
                placeholder="https://x.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Facebook */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#3B82F6', textTransform: 'uppercase' }}>
                <Facebook size={15} />
                <span>Facebook Page URL</span>
              </label>
              <input
                type="url"
                value={socials.facebook}
                onChange={e => setSocials(prev => ({ ...prev, facebook: e.target.value }))}
                placeholder="https://facebook.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* LinkedIn */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#0A66C2', textTransform: 'uppercase' }}>
                <Linkedin size={15} />
                <span>LinkedIn Page URL</span>
              </label>
              <input
                type="url"
                value={socials.linkedin}
                onChange={e => setSocials(prev => ({ ...prev, linkedin: e.target.value }))}
                placeholder="https://linkedin.com/company/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
        </div>

        {/* Danger Zone: Complete Financial & Transaction Records Reset */}
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.05)',
            borderRadius: '16px',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            padding: '22px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', backgroundColor: '#DC2626', color: '#FFF' }}>
                DANGER ZONE
              </span>
              <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Complete Financial &amp; Transaction Reset
              </h3>
            </div>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
              Purge all payment requests, subscriptions, watch passes, purchases, and wallet records. Protected by a mandatory "CONFIRM" modal.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('admin-reset')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 18px',
              borderRadius: '8px',
              backgroundColor: '#DC2626',
              border: 'none',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 2px 10px rgba(220, 38, 38, 0.3)'
            }}
          >
            <RotateCcw size={15} />
            <span>Complete Financial Reset</span>
          </button>
        </div>

        {/* Save Button */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="submit"
            disabled={saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '14px 28px',
              borderRadius: '10px',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              color: '#0E0E12',
              fontWeight: 800,
              fontSize: '15px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(245, 197, 24, 0.25)'
            }}
          >
            {saving ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                <span>Saving Settings...</span>
              </>
            ) : (
              <>
                <Save size={18} />
                <span>Save Platform Settings</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
