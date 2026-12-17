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
      <div className="flex items-center justify-center py-24 text-white/60 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
        Loading Free Episodes Manager...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Unlock className="w-6 h-6 text-emerald-400" />
            Free Episodes Manager
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Make the first N episodes of any web series free for all signed-in users without a Watch Pass or VIP plan.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm transition-colors disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving...' : 'Save Changes Live'}
        </button>
      </div>

      {/* Global Default Card */}
      <div className="rounded-2xl border border-white/10 bg-[#12121a] p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Global Default Free Episodes (All Series)
            </h2>
            <p className="text-xs text-white/55 mt-1">
              Applies to every web series unless overridden individually below. Set to 0 to keep paid series locked from Episode 1.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {[0, 1, 2, 3].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, globalFreeEpisodes: preset }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  config.globalFreeEpisodes === preset
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10'
                }`}
              >
                {preset === 0 ? '0 (Locked)' : `First ${preset} Ep${preset > 1 ? 's' : ''}`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-4 pt-1">
          <label className="text-xs uppercase tracking-wider text-white/50 font-semibold">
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
            className="w-24 px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white font-bold text-center text-sm focus:outline-none focus:border-amber-400"
          />
          <span className="text-xs text-emerald-300/90 font-medium">
            {config.globalFreeEpisodes > 0
              ? `First ${config.globalFreeEpisodes} episode(s) play free across all web series.`
              : 'No global free preview episodes — only per-series overrides below unlock for free.'}
          </span>
        </div>
      </div>

      {/* Per-Series Overrides Card */}
      <div className="rounded-2xl border border-white/10 bg-[#12121a] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Tv className="w-4 h-4 text-sky-400" />
            Per-Series Free Episode Overrides ({overrideList.length})
          </h2>
          <p className="text-xs text-white/55 mt-1">
            Give specific flagship web series their own free episode count (e.g. Ep 1–2 free to hook viewers, or 0 to lock a premium series even if global is active).
          </p>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search any Web Series by title to add override..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
          />
          {searching && (
            <Loader2 className="w-4 h-4 animate-spin text-amber-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          )}

          {searchResults.length > 0 && (
            <div className="mt-2 rounded-xl border border-white/15 bg-[#0b0b12] divide-y divide-white/10 max-h-64 overflow-y-auto shadow-2xl">
              {searchResults.map((item) => {
                const alreadyAdded = Boolean(config.seriesOverrides[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addOrSelectSeries(item)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-white/5 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.posterUrl ? (
                        <img
                          src={item.posterUrl}
                          alt={item.title}
                          className="w-9 h-12 rounded-md object-cover bg-white/5 flex-shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-12 rounded-md bg-white/5 flex items-center justify-center flex-shrink-0">
                          <Film className="w-4 h-4 text-white/40" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                        <div className="text-xs text-white/50">
                          {item.releaseYear || 'Series'} {item.tmdbId ? `• TMDB ${item.tmdbId}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex-shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                      {alreadyAdded ? 'Update' : 'Add'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Overrides List */}
        {overrideList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 py-10 text-center text-sm text-white/50">
            No per-series overrides added yet. Search for a series above to configure a custom count.
          </div>
        ) : (
          <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/30 overflow-hidden">
            {overrideList.map((ov) => (
              <div
                key={ov.contentId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{ov.title}</div>
                  <div className="text-xs text-white/45 truncate">
                    ID: {ov.contentId} {ov.tmdbId ? `• TMDB: ${ov.tmdbId}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <label className="text-xs text-white/60">Free Eps:</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={ov.freeEpisodes}
                    onChange={(e) => updateOverrideCount(ov.contentId, Number(e.target.value))}
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/15 text-white text-sm font-bold text-center focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => removeOverride(ov.contentId)}
                    className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/15 transition-colors"
                    title="Remove override"
                  >
                    <Trash2 className="w-4 h-4" />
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
