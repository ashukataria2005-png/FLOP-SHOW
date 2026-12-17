import React, { useEffect, useState } from 'react';
import {
  Clock,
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
import { ContentItem } from '../../types/content';

export const AdminSplashBannerPage: React.FC = () => {
  const { showToast, catalog } = useApp();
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
        durationSeconds: Math.max(2, Math.min(15, Math.round(Number(config.durationSeconds) || 5))),
      };
      const res = await api.admin.updateSplashBanner(payload);
      if (res?.config) {
        setConfig({ ...DEFAULT_STARTUP_SPLASH, ...res.config });
      }
      showToast(res?.message || 'Startup Splash banner saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save Startup Splash banner.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-white/60 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
        Loading Startup Splash Banner...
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
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-amber-400" />
            Startup Splash & Promo Banner
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Show a 5-second fullscreen poster promo when users open the Website or Android App — featuring Trending #1 or any selected title.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm transition-colors disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving...' : 'Save Splash Live'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Controls Column */}
        <div className="lg:col-span-3 space-y-5">
          {/* Enable Toggle & Frequency */}
          <div className="rounded-2xl border border-white/10 bg-[#12121a] p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-base font-bold text-white">Enable Startup Splash Banner</div>
                <div className="text-xs text-white/55">
                  Displays above the app briefly when opening home routes (skipped automatically inside /admin).
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  config.enabled
                    ? 'bg-emerald-500 text-black border-emerald-400'
                    : 'bg-white/5 text-white/60 border-white/15'
                }`}
              >
                {config.enabled ? 'ENABLED' : 'DISABLED'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
              <div>
                <label className="block text-xs font-semibold text-white/60 mb-1.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  Display Duration ({config.durationSeconds}s)
                </label>
                <input
                  type="range"
                  min={2}
                  max={15}
                  value={config.durationSeconds}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, durationSeconds: Number(e.target.value) || 5 }))
                  }
                  className="w-full accent-amber-400"
                />
                <div className="flex justify-between text-[10px] text-white/40 mt-1">
                  <span>2s Fast</span>
                  <span>5s Standard</span>
                  <span>15s Max</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-white/60 mb-1.5">
                  Display Frequency
                </label>
                <select
                  value={config.frequency}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      frequency: e.target.value === 'every_app_open' ? 'every_app_open' : 'once_per_session',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                >
                  <option value="once_per_session">Once per Session (Recommended)</option>
                  <option value="every_app_open">Every App Open / Reload</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-white/80 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={config.showSkipButton}
                onChange={(e) => setConfig((prev) => ({ ...prev, showSkipButton: e.target.checked }))}
                className="rounded border-white/20 bg-black/50 text-amber-500"
              />
              Show top-right Skip countdown button (e.g. Skip 5s)
            </label>
          </div>

          {/* Mode & Content Selection */}
          <div className="rounded-2xl border border-white/10 bg-[#12121a] p-5 space-y-4">
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              Banner Source Mode
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'trending_1' }))}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  config.mode === 'trending_1'
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-white/10 bg-black/30 hover:bg-white/5'
                }`}
              >
                <div className="text-xs font-bold text-white">Auto Trending #1</div>
                <div className="text-[11px] text-white/55 mt-1">
                  Automatically shows today&apos;s Top Trending #1 movie or web series poster & links straight to it.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'custom' }))}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  config.mode === 'custom'
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-white/10 bg-black/30 hover:bg-white/5'
                }`}
              >
                <div className="text-xs font-bold text-white">Custom Title / Poster</div>
                <div className="text-[11px] text-white/55 mt-1">
                  Pick any title from catalog or upload a custom poster banner & target route.
                </div>
              </button>
            </div>

            {config.mode === 'custom' && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div className="relative">
                  <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Quick Pick any Movie or Web Series from catalog..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
                  />
                  {searching && (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {searchResults.length > 0 && (
                    <div className="mt-1.5 rounded-xl border border-white/15 bg-[#0b0b12] divide-y divide-white/10 max-h-52 overflow-y-auto">
                      {searchResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTitle(item)}
                          className="w-full flex items-center gap-3 px-3 py-2 hover:bg-white/5 text-left"
                        >
                          {item.posterUrl ? (
                            <img src={item.posterUrl} alt={item.title} className="w-7 h-10 rounded object-cover" />
                          ) : (
                            <Film className="w-4 h-4 text-white/40" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                            <div className="text-[10px] text-white/50">
                              {item.type.toUpperCase()} • {item.releaseYear || 'HD'}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-white/50 mb-1">
                      Banner Title
                    </label>
                    <input
                      type="text"
                      value={config.customTitle || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customTitle: e.target.value }))}
                      placeholder="e.g. Mirzapur Season 3"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-white/50 mb-1">
                      Target Route on Click
                    </label>
                    <input
                      type="text"
                      value={config.customTargetRoute || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customTargetRoute: e.target.value }))}
                      placeholder="/plans or /title/mirzapur"
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-white/50 mb-1">
                      Poster / Backdrop Image URL
                    </label>
                    <input
                      type="text"
                      value={config.customPosterUrl || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, customPosterUrl: e.target.value }))}
                      placeholder="https://image.tmdb.org/t/p/original/..."
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Preview Column */}
        <div className="lg:col-span-2">
          <div className="rounded-2xl border border-white/10 bg-[#12121a] p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-white/45">
              Live Splash Screen Preview
            </div>
            <div className="relative aspect-[9/16] max-h-[420px] mx-auto rounded-2xl overflow-hidden border border-white/15 bg-black flex flex-col justify-end">
              {previewImage ? (
                <img
                  src={previewImage}
                  alt={previewTitle}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-white/30 gap-2">
                  <ImageIcon className="w-10 h-10" />
                  <span className="text-xs">Poster resolves from Trending #1</span>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/40" />

              {config.showSkipButton && (
                <div className="absolute top-3 right-3 px-3 py-1 rounded-full bg-black/75 border border-white/20 text-[11px] font-bold text-white">
                  Skip ({config.durationSeconds}s)
                </div>
              )}

              <div className="relative z-10 p-4 space-y-1.5">
                <span className="inline-block px-2 py-0.5 rounded bg-amber-500 text-black text-[10px] font-black uppercase">
                  {config.mode === 'trending_1' ? 'Trending #1 Tonight' : 'Featured Now'}
                </span>
                <div className="text-lg font-black text-white leading-tight">{previewTitle}</div>
                <div className="text-[11px] text-white/75">
                  Tap anywhere to watch • Auto-closes in {config.durationSeconds}s
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
