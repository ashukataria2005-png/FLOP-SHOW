import React, { useEffect, useState } from 'react';
import {
  Clock,
  Eye,
  Film,
  Image as ImageIcon,
  Loader2,
  Save,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  DEFAULT_STARTUP_SPLASH,
  StartupSplashConfig,
} from '../../utils/customizationConfig';
import {
  clearStartupSplashSessionSeen,
  writeCachedStartupSplashConfig,
} from '../../utils/startupSplashGate';
import { ContentItem } from '../../types/content';
import {
  adminBadgeStyle,
  adminCardStyle,
  adminHeaderWrapStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminLabelStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

export const AdminSplashBannerPage: React.FC = () => {
  const { showToast, catalog, setStartupSplashConfig } = useApp();
  const [config, setConfig] = useState<StartupSplashConfig>(DEFAULT_STARTUP_SPLASH);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ContentItem[]>([]);

  useEffect(() => {
    let active = true;
    api.admin
      .getSplashBanner()
      .then((res) => {
        if (active && res?.config) {
          setConfig({ ...DEFAULT_STARTUP_SPLASH, ...res.config });
        }
      })
      .catch((err: any) => {
        showToast(err?.message || 'Failed to load Startup Splash settings.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.content.searchPaginated(q, { limit: 10 });
        setSearchResults(Array.isArray(res?.items) ? res.items : []);
      } catch {
        const lower = q.toLowerCase();
        setSearchResults(
          catalog.filter((item) => item.title.toLowerCase().includes(lower)).slice(0, 10)
        );
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, catalog]);

  const handleSelectTitle = (item: ContentItem) => {
    const targetSlug = (item as any).slug || item.id;
    setConfig((prev) => ({
      ...prev,
      mode: 'custom',
      customContentId: item.id,
      customTitle: item.title,
      customPosterUrl: item.backdropUrl || item.posterUrl || '',
      customTargetRoute: `/title/${targetSlug}`,
    }));
    setSearchQuery('');
    setSearchResults([]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: StartupSplashConfig = {
        ...config,
        frequency: 'once_per_session',
        durationSeconds: Math.max(2, Math.min(15, Math.round(Number(config.durationSeconds) || 5))),
      };
      const res = await api.admin.updateSplashBanner(payload);
      if (res?.config) {
        const merged = { ...DEFAULT_STARTUP_SPLASH, ...res.config };
        setConfig(merged);
        setStartupSplashConfig(merged);
        writeCachedStartupSplashConfig(merged);
        clearStartupSplashSessionSeen();
      }
      showToast(res?.message || 'Startup Splash banner saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save Startup Splash banner.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAndPreview = () => {
    clearStartupSplashSessionSeen();
    const previewConfig: StartupSplashConfig = {
      ...config,
      enabled: true,
      durationSeconds: Math.max(2, Math.min(15, Math.round(Number(config.durationSeconds) || 5))),
    };
    setStartupSplashConfig(previewConfig);
    writeCachedStartupSplashConfig(previewConfig);
    window.dispatchEvent(new CustomEvent('flopshow:preview-splash', { detail: { config: previewConfig } }));
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="animate-spin" color="#F5C518" />
        <span>Loading Startup Splash Banner...</span>
      </div>
    );
  }

  const previewImage =
    config.mode === 'custom'
      ? config.customPosterUrl || config.resolvedPosterUrl
      : config.resolvedPosterUrl || config.customPosterUrl;
  const previewTitle =
    config.mode === 'custom'
      ? config.customTitle || config.resolvedTitle || 'Featured Release'
      : config.resolvedTitle || 'Auto Trending #1 Title';

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>APP LAUNCH PROMO</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Sparkles size={24} color="#F5C518" />
            <span>Startup Splash &amp; Promo Banner</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Show a 5-second fullscreen poster promo when users open the Website or Android App — featuring Trending #1 or any selected title.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            type="button"
            onClick={handleResetAndPreview}
            style={adminSecondaryBtnStyle(false)}
          >
            <Eye size={15} />
            <span>Reset &amp; Preview Splash</span>
          </button>
          <button type="button" onClick={handleSave} disabled={saving} style={adminPrimaryBtnStyle(saving)}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving...' : 'Save Splash Live'}</span>
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '22px', alignItems: 'start' }}>
        {/* Left Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Enable Toggle & Frequency */}
          <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={adminHeaderWrapStyle}>
              <div>
                <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#FFFFFF' }}>Enable Startup Splash Banner</div>
                <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '2px' }}>
                  Displays briefly on launch (skipped automatically inside /admin).
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                style={{
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 900,
                  cursor: 'pointer',
                  backgroundColor: config.enabled ? '#10B981' : 'rgba(255, 255, 255, 0.06)',
                  border: `1px solid ${config.enabled ? '#34D399' : 'rgba(255, 255, 255, 0.15)'}`,
                  color: config.enabled ? '#042F2E' : '#9CA3AF',
                }}
              >
                {config.enabled ? 'ENABLED' : 'DISABLED'}
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '14px',
                paddingTop: '14px',
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div>
                <label style={{ ...adminLabelStyle, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={13} color="#F5C518" />
                  <span>Duration ({config.durationSeconds}s)</span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={15}
                  value={config.durationSeconds}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, durationSeconds: Number(e.target.value) || 5 }))
                  }
                  style={{ width: '100%', accentColor: '#F5C518', cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: '#6B7280', marginTop: '4px' }}>
                  <span>2s Fast</span>
                  <span>5s Standard</span>
                  <span>15s Max</span>
                </div>
              </div>

              <div>
                <label style={adminLabelStyle}>Trigger Behavior</label>
                <div
                  style={{
                    ...adminInnerCardStyle(true),
                    padding: '10px 12px',
                    fontSize: '12px',
                    color: '#D1D5DB',
                    lineHeight: 1.45,
                  }}
                >
                  <strong style={{ color: '#FDE047' }}>Fresh App / Tab Open Only</strong>
                  <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '2px' }}>
                    Shows automatically on cold launch / new tab; never repeats during in-app navigation or same-tab reload.
                  </div>
                </div>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={config.showSkipButton}
                onChange={(e) => setConfig((prev) => ({ ...prev, showSkipButton: e.target.checked }))}
                style={{ width: '16px', height: '16px', accentColor: '#F5C518', cursor: 'pointer' }}
              />
              <span>Show top-right Skip countdown button (e.g. Skip 5s)</span>
            </label>
          </div>

          {/* Mode & Content Selection */}
          <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Zap size={16} color="#F5C518" />
              <span>Banner Source Mode</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'trending_1' }))}
                style={{
                  ...adminInnerCardStyle(true, config.mode === 'trending_1' ? '#F5C518' : 'rgba(255,255,255,0.12)'),
                  backgroundColor: config.mode === 'trending_1' ? 'rgba(245, 197, 24, 0.1)' : 'rgba(0,0,0,0.3)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF' }}>Auto Trending #1</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '4px', lineHeight: 1.4 }}>
                  Automatically displays today&apos;s Top Trending #1 poster &amp; links to it.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'custom' }))}
                style={{
                  ...adminInnerCardStyle(true, config.mode === 'custom' ? '#F5C518' : 'rgba(255,255,255,0.12)'),
                  backgroundColor: config.mode === 'custom' ? 'rgba(245, 197, 24, 0.1)' : 'rgba(0,0,0,0.3)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF' }}>Custom Title / Poster</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '4px', lineHeight: 1.4 }}>
                  Pick any title from catalog or set a custom poster URL &amp; route.
                </div>
              </button>
            </div>

            {config.mode === 'custom' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div style={{ position: 'relative' }}>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Search size={15} color="#9CA3AF" style={{ position: 'absolute', left: '12px', pointerEvents: 'none' }} />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Quick Pick any Movie or Web Series from catalog..."
                      style={{ ...adminInputStyle, paddingLeft: '36px', paddingRight: '36px' }}
                    />
                    {searching && (
                      <Loader2 size={15} className="animate-spin" color="#F5C518" style={{ position: 'absolute', right: '12px' }} />
                    )}
                  </div>
                  {searchResults.length > 0 && (
                    <div
                      style={{
                        marginTop: '6px',
                        borderRadius: '10px',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        backgroundColor: '#0B0B12',
                        maxHeight: '220px',
                        overflowY: 'auto',
                      }}
                    >
                      {searchResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTitle(item)}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '8px 12px',
                            borderBottom: '1px solid rgba(255, 255, 255, 0.07)',
                            textAlign: 'left',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                          }}
                        >
                          {item.posterUrl ? (
                            <img src={item.posterUrl} alt={item.title} style={{ width: '28px', height: '40px', borderRadius: '4px', objectFit: 'cover' }} />
                          ) : (
                            <Film size={15} color="#9CA3AF" />
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: '10.5px', color: '#9CA3AF' }}>
                              {item.type.toUpperCase()} • {item.releaseYear || 'HD'}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={adminLabelStyle}>Banner Title</label>
                    <input
                      type="text"
                      value={config.customTitle || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customTitle: e.target.value }))}
                      placeholder="e.g. Mirzapur Season 3"
                      style={adminInputStyle}
                    />
                  </div>
                  <div>
                    <label style={adminLabelStyle}>Target Route on Click</label>
                    <input
                      type="text"
                      value={config.customTargetRoute || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customTargetRoute: e.target.value }))}
                      placeholder="/plans or /title/mirzapur"
                      style={adminInputStyle}
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={adminLabelStyle}>Poster / Backdrop Image URL</label>
                    <input
                      type="text"
                      value={config.customPosterUrl || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customPosterUrl: e.target.value }))}
                      placeholder="https://image.tmdb.org/t/p/original/..."
                      style={adminInputStyle}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Live Preview */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={adminLabelStyle}>Live Splash Screen Preview</div>
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '280px',
              aspectRatio: '9 / 16',
              margin: '0 auto',
              borderRadius: '18px',
              overflow: 'hidden',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              backgroundColor: '#050507',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
            }}
          >
            {previewImage ? (
              <img
                src={previewImage}
                alt={previewTitle}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#6B7280', gap: '8px' }}>
                <ImageIcon size={36} />
                <span style={{ fontSize: '11.5px', textAlign: 'center', padding: '0 16px' }}>Poster resolves from Trending #1</span>
              </div>
            )}
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, #000000 10%, rgba(0,0,0,0.35) 55%, rgba(0,0,0,0.45))' }} />

            {config.showSkipButton && (
              <div
                style={{
                  position: 'absolute',
                  top: '12px',
                  right: '12px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(0,0,0,0.75)',
                  border: '1px solid rgba(255,255,255,0.22)',
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#FFFFFF',
                }}
              >
                Skip ({config.durationSeconds}s)
              </div>
            )}

            <div style={{ position: 'relative', zIndex: 2, padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span
                style={{
                  alignSelf: 'flex-start',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  backgroundColor: '#F5C518',
                  color: '#000000',
                  fontSize: '10px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                }}
              >
                {config.mode === 'trending_1' ? 'Trending #1 Tonight' : 'Featured Now'}
              </span>
              <div style={{ fontSize: '18px', fontWeight: 900, color: '#FFFFFF', lineHeight: 1.2 }}>{previewTitle}</div>
              <div style={{ fontSize: '11px', color: '#D1D5DB' }}>
                Tap anywhere to watch • Auto-closes in {config.durationSeconds}s
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
