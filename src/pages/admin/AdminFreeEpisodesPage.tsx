import React, { useEffect, useState } from 'react';
import {
  Film,
  Loader2,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Unlock,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  DEFAULT_FREE_EPISODES_CONFIG,
  FreeEpisodesConfig,
  SeriesFreeEpisodeOverride,
} from '../../utils/customizationConfig';
import { ContentItem } from '../../types/content';
import {
  adminBadgeStyle,
  adminCardStyle,
  adminHeaderWrapStyle,
  adminInputStyle,
  adminLabelStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

export const AdminFreeEpisodesPage: React.FC = () => {
  const { showToast, catalog } = useApp();
  const [config, setConfig] = useState<FreeEpisodesConfig>(DEFAULT_FREE_EPISODES_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ContentItem[]>([]);

  useEffect(() => {
    let active = true;
    api.admin
      .getFreeEpisodes()
      .then((res) => {
        if (active && res?.config) {
          setConfig({
            globalFreeEpisodes: Number(res.config.globalFreeEpisodes || 0),
            seriesOverrides: res.config.seriesOverrides || {},
          });
        }
      })
      .catch((err: any) => {
        showToast(err?.message || 'Failed to load free episodes configuration.', 'error');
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
        const res = await api.content.searchPaginated(q, { type: 'SERIES', limit: 10 });
        setSearchResults(Array.isArray(res?.items) ? res.items : []);
      } catch {
        const lower = q.toLowerCase();
        setSearchResults(
          catalog
            .filter((item) => item.type === 'series' && item.title.toLowerCase().includes(lower))
            .slice(0, 10)
        );
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, catalog]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const normalized: FreeEpisodesConfig = {
        globalFreeEpisodes: Math.max(0, Math.min(50, Math.floor(Number(config.globalFreeEpisodes) || 0))),
        seriesOverrides: config.seriesOverrides || {},
      };
      const res = await api.admin.updateFreeEpisodes(normalized);
      if (res?.config) {
        setConfig(res.config);
      }
      showToast(res?.message || 'Free episodes settings saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save free episodes settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const addOrSelectSeries = (series: ContentItem) => {
    const existing = config.seriesOverrides[series.id];
    const defaultCount = existing ? existing.freeEpisodes : Math.max(1, config.globalFreeEpisodes || 1);
    const nextOverride: SeriesFreeEpisodeOverride = {
      contentId: series.id,
      title: series.title,
      tmdbId: series.tmdbId ? String(series.tmdbId) : null,
      freeEpisodes: defaultCount,
    };
    setConfig((prev) => ({
      ...prev,
      seriesOverrides: {
        ...prev.seriesOverrides,
        [series.id]: nextOverride,
      },
    }));
    setSearchQuery('');
    setSearchResults([]);
  };

  const updateOverrideCount = (contentId: string, val: number) => {
    const clamped = Math.max(0, Math.min(50, Math.floor(val || 0)));
    setConfig((prev) => {
      const current = prev.seriesOverrides[contentId];
      if (!current) return prev;
      return {
        ...prev,
        seriesOverrides: {
          ...prev.seriesOverrides,
          [contentId]: {
            ...current,
            freeEpisodes: clamped,
          },
        },
      };
    });
  };

  const removeOverride = (contentId: string) => {
    setConfig((prev) => {
      const copy = { ...prev.seriesOverrides };
      delete copy[contentId];
      return {
        ...prev,
        seriesOverrides: copy,
      };
    });
  };

  const overrideList = Object.values(config.seriesOverrides || {});

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="animate-spin" color="#F5C518" />
        <span>Loading Free Episodes Manager...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Page Header */}
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <span style={adminBadgeStyle('emerald')}>SERIES SAMPLING</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Unlock size={24} color="#34D399" />
            <span>Free Episodes Manager</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Make the first N episodes of any web series free for all signed-in users without a Watch Pass or VIP plan.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          style={adminPrimaryBtnStyle(saving)}
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          <span>{saving ? 'Saving...' : 'Save Changes Live'}</span>
        </button>
      </div>

      {/* Global Default Card */}
      <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div style={adminHeaderWrapStyle}>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={17} color="#F5C518" />
              <span>Global Default Free Episodes (All Series)</span>
            </h2>
            <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Applies to every web series unless overridden individually below. Set to 0 to keep paid series locked from Episode 1.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {[0, 1, 2, 3].map((preset) => {
              const active = config.globalFreeEpisodes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, globalFreeEpisodes: preset }))}
                  style={adminSecondaryBtnStyle(active, '#34D399')}
                >
                  {preset === 0 ? '0 (Locked)' : `First ${preset} Ep${preset > 1 ? 's' : ''}`}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', paddingTop: '6px' }}>
          <label style={{ ...adminLabelStyle, marginBottom: 0 }}>
            Custom Count (0–50):
          </label>
          <input
            type="number"
            min={0}
            max={50}
            value={config.globalFreeEpisodes}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                globalFreeEpisodes: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
              }))
            }
            style={{
              ...adminInputStyle,
              width: '92px',
              textAlign: 'center',
              fontSize: '14px',
              fontWeight: 800,
              color: '#34D399',
            }}
          />
          <span style={{ fontSize: '12.5px', color: '#6EE7B7', fontWeight: 600 }}>
            {config.globalFreeEpisodes > 0
              ? `First ${config.globalFreeEpisodes} episode(s) play free across all web series.`
              : 'No global free preview episodes — only per-series overrides below unlock for free.'}
          </span>
        </div>
      </div>

      {/* Per-Series Overrides Card */}
      <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div>
          <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Tv size={17} color="#38BDF8" />
            <span>Per-Series Free Episode Overrides ({overrideList.length})</span>
          </h2>
          <p style={{ fontSize: '12px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Give specific flagship web series their own free episode count (e.g. Ep 1–2 free to hook viewers, or 0 to lock a premium series even if global is active).
          </p>
        </div>

        {/* Search Input */}
        <div style={{ position: 'relative' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={16} color="#9CA3AF" style={{ position: 'absolute', left: '12px', pointerEvents: 'none' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any Web Series by title to add override..."
              style={{
                ...adminInputStyle,
                paddingLeft: '38px',
                paddingRight: '38px',
              }}
            />
            {searching && (
              <Loader2 size={16} className="animate-spin" color="#F5C518" style={{ position: 'absolute', right: '12px' }} />
            )}
          </div>

          {searchResults.length > 0 && (
            <div
              style={{
                marginTop: '8px',
                borderRadius: '12px',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                backgroundColor: '#0B0B12',
                maxHeight: '260px',
                overflowY: 'auto',
                boxShadow: '0 20px 50px rgba(0, 0, 0, 0.75)',
              }}
            >
              {searchResults.map((item) => {
                const alreadyAdded = Boolean(config.seriesOverrides[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addOrSelectSeries(item)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      padding: '10px 14px',
                      borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                      textAlign: 'left',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      {item.posterUrl ? (
                        <img
                          src={item.posterUrl}
                          alt={item.title}
                          style={{ width: '36px', height: '48px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{ width: '36px', height: '48px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Film size={16} color="#9CA3AF" />
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                          {item.releaseYear || 'Series'} {item.tmdbId ? `• TMDB ${item.tmdbId}` : ''}
                        </div>
                      </div>
                    </div>
                    <span style={adminBadgeStyle('amber')}>
                      <Plus size={12} />
                      <span>{alreadyAdded ? 'Update' : 'Add'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Overrides List */}
        {overrideList.length === 0 ? (
          <div
            style={{
              borderRadius: '12px',
              border: '1px dashed rgba(255, 255, 255, 0.15)',
              padding: '36px 16px',
              textAlign: 'center',
              fontSize: '13px',
              color: '#9CA3AF',
              backgroundColor: 'rgba(0, 0, 0, 0.25)',
            }}
          >
            No per-series overrides added yet. Search for a series above to configure a custom count.
          </div>
        ) : (
          <div style={{ borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.1)', backgroundColor: 'rgba(0, 0, 0, 0.3)', overflow: 'hidden' }}>
            {overrideList.map((ov, idx) => (
              <div
                key={ov.contentId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '12px 16px',
                  borderBottom: idx === overrideList.length - 1 ? 'none' : '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ov.title}
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#9CA3AF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    ID: {ov.contentId} {ov.tmdbId ? `• TMDB: ${ov.tmdbId}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                  <label style={{ fontSize: '12px', color: '#9CA3AF', fontWeight: 600 }}>Free Eps:</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={ov.freeEpisodes}
                    onChange={(e) => updateOverrideCount(ov.contentId, Number(e.target.value))}
                    style={{
                      ...adminInputStyle,
                      width: '76px',
                      padding: '6px 8px',
                      textAlign: 'center',
                      fontWeight: 800,
                      color: '#34D399',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => removeOverride(ov.contentId)}
                    style={{
                      padding: '8px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(244, 63, 94, 0.12)',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                      color: '#FDA4AF',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title="Remove override"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
