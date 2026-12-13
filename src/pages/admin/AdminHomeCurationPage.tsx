import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { ContentItem } from '../../types/content';
import { useApp } from '../../context/AppContext';
import {
  Shuffle,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  Plus,
  Trash2,
  Search,
  Save,
  Loader2,
  Sparkles,
  Check,
  Film,
  Tv,
  SlidersHorizontal,
  Clock,
  Star,
  Eye,
  EyeOff,
  TrendingUp,
} from 'lucide-react';

interface AdminHomeCurationPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
}

interface RowMeta {
  key: string;
  label: string;
  description: string;
}

interface RowConfig {
  key: string;
  label: string;
  pinnedIds: string[];
  shuffleSeed: number;
  hidden?: boolean;
  updatedAt: string;
}

export const AdminHomeCurationPage: React.FC<AdminHomeCurationPageProps> = () => {
  const { showToast, catalog, refreshCatalog } = useApp();
  const [rowsMeta, setRowsMeta] = useState<RowMeta[]>([]);
  const [rowsMap, setRowsMap] = useState<Record<string, RowConfig>>({});
  const [selectedRowKey, setSelectedRowKey] = useState<string>('hero');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [shufflingKey, setShufflingKey] = useState<string | null>(null);
  const [heroAutoRotate24h, setHeroAutoRotate24h] = useState<boolean>(false);
  const [heroShuffleMode, setHeroShuffleMode] = useState<'imdb_top_100' | 'random'>('imdb_top_100');
  const [heroLastRotatedAt, setHeroLastRotatedAt] = useState<string | null>(null);
  const [heroShufflingMode, setHeroShufflingMode] = useState<'imdb_top_100' | 'random' | null>(null);
  const [trendingTop3AutoRotate24h, setTrendingTop3AutoRotate24h] = useState<boolean>(false);
  const [trendingTop3LastRotatedAt, setTrendingTop3LastRotatedAt] = useState<string | null>(null);
  const [trendingTop3Ids, setTrendingTop3Ids] = useState<string[]>([]);
  const [trendingTop3Rotating, setTrendingTop3Rotating] = useState<boolean>(false);

  // Catalog search picker for adding/pinning titles into the selected row
  const [pickerSearch, setPickerSearch] = useState<string>('');
  const [pickerResults, setPickerResults] = useState<ContentItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState<boolean>(false);

  // Cache metadata by contentId for rendering pinned items cleanly even across pagination
  const [itemsById, setItemsById] = useState<Record<string, ContentItem>>({});

  useEffect(() => {
    const nextMap: Record<string, ContentItem> = {};
    for (const c of catalog || []) {
      nextMap[c.id] = c;
    }
    setItemsById(prev => ({ ...nextMap, ...prev }));
  }, [catalog]);

  const loadCuration = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.admin.getHomeCuration();
      setRowsMeta(res.rowsMeta || []);
      setRowsMap(res.curation?.rows || {});
      setHeroAutoRotate24h(Boolean(res.curation?.heroAutoRotate24h));
      setHeroShuffleMode(res.curation?.heroShuffleMode === 'random' ? 'random' : 'imdb_top_100');
      setHeroLastRotatedAt(res.curation?.heroLastRotatedAt || null);
      setTrendingTop3AutoRotate24h(Boolean(res.curation?.trendingTop3AutoRotate24h));
      setTrendingTop3LastRotatedAt(res.curation?.trendingTop3LastRotatedAt || null);
      setTrendingTop3Ids(Array.isArray(res.curation?.trendingTop3Ids) ? res.curation!.trendingTop3Ids! : []);
      if (res.rowsMeta?.length && !res.rowsMeta.some(r => r.key === selectedRowKey)) {
        setSelectedRowKey(res.rowsMeta[0].key);
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to load Home Row Curation', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedRowKey, showToast]);

  useEffect(() => {
    loadCuration();
  }, []);

  // Debounced server-side search for the title picker
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setPickerLoading(true);
      try {
        const res = await api.admin.listContentPage({
          search: pickerSearch.trim() || undefined,
          page: 1,
          limit: 20,
          sortBy: 'newest',
        });
        setPickerResults(res.items);
        setItemsById(prev => {
          const copy = { ...prev };
          for (const item of res.items) copy[item.id] = item;
          return copy;
        });
      } catch {
        // Fallback to local catalog filter
        const q = pickerSearch.trim().toLowerCase();
        const fallback = (catalog || [])
          .filter(c => !q || c.title.toLowerCase().includes(q))
          .slice(0, 20);
        setPickerResults(fallback);
      } finally {
        setPickerLoading(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [pickerSearch, catalog]);

  const activeMeta = rowsMeta.find(r => r.key === selectedRowKey);
  const activeRow: RowConfig = rowsMap[selectedRowKey] || {
    key: selectedRowKey,
    label: activeMeta?.label || selectedRowKey,
    pinnedIds: [],
    shuffleSeed: 0,
    updatedAt: new Date().toISOString(),
  };

  const persistRow = async (updatedRow: RowConfig, message?: string) => {
    const normalizedRow: RowConfig =
      updatedRow.key === 'hero'
        ? { ...updatedRow, pinnedIds: (updatedRow.pinnedIds || []).slice(0, 6) }
        : updatedRow;
    const nextRows = { ...rowsMap, [normalizedRow.key]: normalizedRow };
    setRowsMap(nextRows);
    setSaving(true);
    try {
      const res = await api.admin.saveHomeCuration({ rows: { [normalizedRow.key]: normalizedRow } });
      if (res?.curation?.rows) {
        setRowsMap(res.curation.rows);
      }
      if (normalizedRow.key === 'hero') {
        try {
          localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify((normalizedRow.pinnedIds || []).slice(0, 6)));
        } catch {
          // ignore
        }
        window.dispatchEvent(new Event('flopshow_hero_updated'));
        window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: (normalizedRow.pinnedIds || []).slice(0, 6) }));
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      if (message) showToast(message, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save curation changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleHeroAutoRotate = async () => {
    const next = !heroAutoRotate24h;
    setHeroAutoRotate24h(next);
    setSaving(true);
    try {
      const res = await api.admin.saveHomeCuration({
        heroAutoRotate24h: next,
        heroShuffleMode,
      });
      if (res?.curation?.rows) {
        setRowsMap(res.curation.rows);
      }
      setHeroAutoRotate24h(Boolean(res?.curation?.heroAutoRotate24h ?? next));
      setHeroLastRotatedAt(res?.curation?.heroLastRotatedAt || heroLastRotatedAt);
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        next ? '24-Hour Hero Auto-Rotation enabled' : '24-Hour Hero Auto-Rotation paused',
        'success'
      );
    } catch (err: any) {
      setHeroAutoRotate24h(!next);
      showToast(err?.message || 'Failed to update 24h auto-rotation', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectHeroPoolMode = async (mode: 'imdb_top_100' | 'random') => {
    setHeroShuffleMode(mode);
    setSaving(true);
    try {
      await api.admin.saveHomeCuration({
        heroShuffleMode: mode,
        heroAutoRotate24h,
      });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        mode === 'imdb_top_100'
          ? 'Hero shuffle pool set to IMDb Top 100 Best Movies & Series'
          : 'Hero shuffle pool set to Random Shuffle',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to update shuffle pool mode', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleHeroShuffleNow = async (mode: 'imdb_top_100' | 'random') => {
    setHeroShufflingMode(mode);
    try {
      const res = await api.admin.shuffleHero(mode, heroAutoRotate24h);
      if (res?.curation?.rows) {
        setRowsMap(res.curation.rows);
        const heroIds = (res.curation.rows.hero?.pinnedIds || []).slice(0, 6);
        try {
          localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify(heroIds));
        } catch {
          // ignore
        }
        window.dispatchEvent(new Event('flopshow_hero_updated'));
        window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: heroIds }));
      }
      setHeroShuffleMode(mode);
      if (res?.curation?.heroLastRotatedAt) {
        setHeroLastRotatedAt(res.curation.heroLastRotatedAt);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        mode === 'imdb_top_100'
          ? 'Loaded 6 fresh Hero Banners from IMDb Top 100!'
          : 'Randomly shuffled 6 Hero Banners!',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to shuffle Hero banners', 'error');
    } finally {
      setHeroShufflingMode(null);
    }
  };

  const handleToggleRowVisibility = async (rowKey: string) => {
    const meta = rowsMeta.find(m => m.key === rowKey);
    const currentRow = rowsMap[rowKey] || {
      key: rowKey,
      label: meta?.label || rowKey,
      pinnedIds: [],
      shuffleSeed: 0,
      hidden: false,
      updatedAt: new Date().toISOString(),
    };
    const nextHidden = !Boolean(currentRow.hidden);
    await persistRow(
      { ...currentRow, hidden: nextHidden },
      nextHidden
        ? `"${currentRow.label}" is now Hidden on Home Page`
        : `"${currentRow.label}" is now Visible on Home Page`
    );
  };

  const handleToggleTrendingTop3AutoRotate = async () => {
    const next = !trendingTop3AutoRotate24h;
    setTrendingTop3AutoRotate24h(next);
    setSaving(true);
    try {
      const res = await api.admin.saveHomeCuration({ trendingTop3AutoRotate24h: next });
      setTrendingTop3AutoRotate24h(Boolean(res?.curation?.trendingTop3AutoRotate24h ?? next));
      if (res?.curation?.trendingTop3LastRotatedAt) {
        setTrendingTop3LastRotatedAt(res.curation.trendingTop3LastRotatedAt);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        next ? 'Trending #1–#3 24H IMDb Auto-Rotation enabled' : 'Trending #1–#3 24H Auto-Rotation paused',
        'success'
      );
    } catch (err: any) {
      setTrendingTop3AutoRotate24h(!next);
      showToast(err?.message || 'Failed to update Trending Top 3 setting', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateTrendingTop3Now = async () => {
    setTrendingTop3Rotating(true);
    try {
      const res = await api.admin.rotateTrendingTop3(trendingTop3AutoRotate24h);
      if (res?.curation?.trendingTop3Ids) {
        setTrendingTop3Ids(res.curation.trendingTop3Ids);
      }
      if (res?.curation?.trendingTop3LastRotatedAt) {
        setTrendingTop3LastRotatedAt(res.curation.trendingTop3LastRotatedAt);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      void refreshCatalog();
      showToast('Updated Trending #1, #2 & #3 to highest IMDb rated titles!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to rotate Trending #1–#3', 'error');
    } finally {
      setTrendingTop3Rotating(false);
    }
  };

  const handleShuffleRow = async (rowKey: string) => {
    setShufflingKey(rowKey);
    try {
      // Seed candidate pool with relevant catalog IDs if row currently has <= 1 pinned item
      const currentPins = rowsMap[rowKey]?.pinnedIds || [];
      let candidateIds: string[] | undefined = undefined;
      if (currentPins.length <= 1) {
        const pool = (catalog || []).slice(0, 36).map(c => c.id);
        candidateIds = pool;
      }
      const res = await api.admin.shuffleHomeRow(rowKey, candidateIds);
      if (res?.curation?.rows) {
        setRowsMap(res.curation.rows);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(`Shuffled "${rowsMap[rowKey]?.label || rowKey}" for all users!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Shuffle failed', 'error');
    } finally {
      setShufflingKey(null);
    }
  };

  const handlePinTitle = async (item: ContentItem) => {
    setItemsById(prev => ({ ...prev, [item.id]: item }));
    const existing = activeRow.pinnedIds || [];
    if (existing.includes(item.id)) {
      showToast(`"${item.title}" is already pinned in ${activeRow.label}`, 'info');
      return;
    }
    const updated: RowConfig = {
      ...activeRow,
      pinnedIds: [item.id, ...existing].slice(0, activeRow.key === 'hero' ? 6 : 24),
      updatedAt: new Date().toISOString(),
    };
    await persistRow(updated, `Pinned "${item.title}" to #1 in ${activeRow.label}`);
  };

  const handleMovePin = async (index: number, direction: 'top' | 'up' | 'down' | 'remove') => {
    const pins = [...(activeRow.pinnedIds || [])];
    if (index < 0 || index >= pins.length) return;
    if (direction === 'remove') {
      pins.splice(index, 1);
    } else if (direction === 'top') {
      const [item] = pins.splice(index, 1);
      pins.unshift(item);
    } else if (direction === 'up' && index > 0) {
      [pins[index - 1], pins[index]] = [pins[index], pins[index - 1]];
    } else if (direction === 'down' && index < pins.length - 1) {
      [pins[index], pins[index + 1]] = [pins[index + 1], pins[index]];
    }
    await persistRow({ ...activeRow, pinnedIds: pins, updatedAt: new Date().toISOString() });
  };

  const handleClearPins = async () => {
    await persistRow(
      { ...activeRow, pinnedIds: [], shuffleSeed: 0, updatedAt: new Date().toISOString() },
      `Reset "${activeRow.label}" back to automatic ordering`
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Banner */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
          padding: '20px',
          borderRadius: '16px',
          backgroundColor: 'rgba(20, 20, 32, 0.75)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <SlidersHorizontal size={20} color="#F5C518" />
            <h1 style={{ fontSize: '20px', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
              Home Rows &amp; Hero Slider Curator
            </h1>
          </div>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
            Shuffle category rows, pin titles to Slot #1, and reorder posters shown to all users across devices.
          </p>
        </div>

        <button
          type="button"
          onClick={() => persistRow(activeRow, `Saved "${activeRow.label}" layout!`)}
          disabled={saving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '10px',
            backgroundColor: '#F5C518',
            color: '#0E0E12',
            border: 'none',
            fontWeight: 800,
            fontSize: '13px',
            cursor: 'pointer',
          }}
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          <span>Save Active Rail</span>
        </button>
      </div>

      {loading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: '#9CA3AF' }}>
          <Loader2 size={28} className="animate-spin" style={{ margin: '0 auto 10px', color: '#F5C518' }} />
          <div>Loading Home rails…</div>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(250px, 320px) 1fr',
            gap: '18px',
            alignItems: 'start',
          }}
        >
          {/* Left Rail Selector + Quick Shuffle per Row */}
          <div
            style={{
              backgroundColor: 'rgba(20, 20, 32, 0.65)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '14px',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em', padding: '4px 6px' }}>
              Home Page Rails ({rowsMeta.length})
            </div>

            {rowsMeta.map((meta) => {
              const cfg = rowsMap[meta.key];
              const isSelected = selectedRowKey === meta.key;
              const pinCount = cfg?.pinnedIds?.length || 0;
              return (
                <div
                  key={meta.key}
                  style={{
                    borderRadius: '10px',
                    border: isSelected ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.06)',
                    backgroundColor: isSelected ? 'rgba(245, 197, 24, 0.1)' : 'rgba(255, 255, 255, 0.02)',
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedRowKey(meta.key)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: 'left',
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: isSelected ? '#F5C518' : cfg?.hidden ? '#9CA3AF' : '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: cfg?.hidden ? 'line-through' : 'none' }}>
                        {meta.label}
                      </div>
                      {cfg?.hidden && (
                        <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(239, 68, 68, 0.2)', color: '#FCA5A5', flexShrink: 0 }}>
                          HIDDEN
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '2px' }}>
                      {pinCount > 0 ? `${pinCount} pinned` : 'Auto sorted'}
                      {cfg?.shuffleSeed ? ' • Shuffled' : ''}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleRowVisibility(meta.key)}
                    title={cfg?.hidden ? `Unhide ${meta.label} on Home` : `Hide ${meta.label} from Home`}
                    style={{
                      padding: '6px 8px',
                      borderRadius: '8px',
                      backgroundColor: cfg?.hidden ? 'rgba(239, 68, 68, 0.16)' : 'rgba(16, 185, 129, 0.14)',
                      border: cfg?.hidden ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(16, 185, 129, 0.35)',
                      color: cfg?.hidden ? '#FCA5A5' : '#34D399',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {cfg?.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => (meta.key === 'hero' ? handleHeroShuffleNow(heroShuffleMode) : handleShuffleRow(meta.key))}
                    disabled={shufflingKey === meta.key || (meta.key === 'hero' && heroShufflingMode !== null)}
                    title={`Shuffle ${meta.label} now`}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.07)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      color: '#FFFFFF',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {shufflingKey === meta.key ? <Loader2 size={13} className="animate-spin" /> : <Shuffle size={13} color="#F5C518" />}
                    <span>Shuffle</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Right Panel: Selected Rail Pinned Order + Catalog Search Picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            {/* Active Rail Editor */}
            <div
              style={{
                backgroundColor: 'rgba(20, 20, 32, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '14px',
                padding: '18px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 2px' }}>
                    {activeMeta?.label || activeRow.label}
                  </h2>
                  <p style={{ fontSize: '12px', color: '#9CA3AF', margin: 0 }}>
                    {activeMeta?.description || 'Pinned titles appear at the front of this rail in exact order.'}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => handleToggleRowVisibility(activeRow.key)}
                    disabled={saving}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: activeRow.hidden ? 'rgba(239, 68, 68, 0.16)' : 'rgba(16, 185, 129, 0.14)',
                      border: activeRow.hidden ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(16, 185, 129, 0.35)',
                      color: activeRow.hidden ? '#FCA5A5' : '#34D399',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {activeRow.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{activeRow.hidden ? 'Hidden (Click to Unhide)' : 'Visible on Home'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => (activeRow.key === 'hero' ? handleHeroShuffleNow(heroShuffleMode) : handleShuffleRow(activeRow.key))}
                    disabled={shufflingKey === activeRow.key || (activeRow.key === 'hero' && heroShufflingMode !== null)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(245, 197, 24, 0.16)',
                      border: '1px solid rgba(245, 197, 24, 0.45)',
                      color: '#F5C518',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Shuffle size={14} />
                    <span>{activeRow.key === 'hero' ? 'Shuffle 6 Hero Now' : 'Shuffle Now'}</span>
                  </button>
                  {(activeRow.pinnedIds?.length > 0 || activeRow.shuffleSeed > 0) && (
                    <button
                      type="button"
                      onClick={handleClearPins}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(255, 255, 255, 0.06)',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        color: '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Reset Auto Order
                    </button>
                  )}
                </div>
              </div>

              {activeRow.key === 'trending' && (
                <div
                  style={{
                    marginBottom: '16px',
                    padding: '14px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(16, 185, 129, 0.06)',
                    border: '1px solid rgba(16, 185, 129, 0.28)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#34D399', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <TrendingUp size={14} />
                        <span>Trending #1 / #2 / #3 — 24H IMDb Top 3 Auto-Rotation</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>
                        Ranks top IMDb titles and places #1 → #2 → #3 strictly at the front of Trending.{' '}
                        {trendingTop3LastRotatedAt ? `Last rotated: ${new Date(trendingTop3LastRotatedAt).toLocaleString()}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={handleToggleTrendingTop3AutoRotate}
                        disabled={saving}
                        style={{
                          padding: '7px 14px',
                          borderRadius: '999px',
                          backgroundColor: trendingTop3AutoRotate24h ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.07)',
                          border: trendingTop3AutoRotate24h ? '1px solid rgba(16, 185, 129, 0.6)' : '1px solid rgba(255, 255, 255, 0.16)',
                          color: trendingTop3AutoRotate24h ? '#34D399' : '#D1D5DB',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {trendingTop3AutoRotate24h ? '24H IMDb Top 3: ON' : '24H IMDb Top 3: OFF'}
                      </button>

                      <button
                        type="button"
                        onClick={handleRotateTrendingTop3Now}
                        disabled={trendingTop3Rotating}
                        style={{
                          padding: '7px 14px',
                          borderRadius: '8px',
                          backgroundColor: '#10B981',
                          color: '#07070A',
                          fontSize: '12px',
                          fontWeight: 800,
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          cursor: 'pointer',
                        }}
                      >
                        {trendingTop3Rotating ? <Loader2 size={13} className="animate-spin" /> : <Star size={13} />}
                        <span>Apply IMDb Top 3 Now</span>
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
                    {[1, 2, 3].map((slotNum) => {
                      const slotItem =
                        catalog.find(c => c.trendingPosition === slotNum) ||
                        (trendingTop3Ids[slotNum - 1]
                          ? itemsById[trendingTop3Ids[slotNum - 1]] || catalog.find(c => c.id === trendingTop3Ids[slotNum - 1])
                          : undefined);
                      return (
                        <div
                          key={slotNum}
                          style={{
                            padding: '8px 10px',
                            borderRadius: '8px',
                            backgroundColor: 'rgba(0, 0, 0, 0.3)',
                            border: '1px solid rgba(255, 255, 255, 0.08)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <span style={{ fontSize: '12px', fontWeight: 900, color: '#F5C518', flexShrink: 0 }}>
                            #{slotNum}
                          </span>
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {slotItem ? `${slotItem.title} (★ ${slotItem.rating?.toFixed(1) || '—'})` : 'Auto IMDb Top Rated'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeRow.key === 'hero' && (
                <div
                  style={{
                    marginBottom: '16px',
                    padding: '14px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(245, 197, 24, 0.06)',
                    border: '1px solid rgba(245, 197, 24, 0.25)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#F5C518', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={14} />
                        <span>Hero Slider Rules: Strictly 6 Posters • 24H Auto-Rotation</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>
                        Showing max 6 hero posters. {heroLastRotatedAt ? `Last rotated: ${new Date(heroLastRotatedAt).toLocaleString()}` : 'Manual or auto-rotation ready.'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleHeroAutoRotate}
                      disabled={saving}
                      style={{
                        padding: '7px 14px',
                        borderRadius: '999px',
                        backgroundColor: heroAutoRotate24h ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.07)',
                        border: heroAutoRotate24h ? '1px solid rgba(16, 185, 129, 0.6)' : '1px solid rgba(255, 255, 255, 0.16)',
                        color: heroAutoRotate24h ? '#34D399' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {heroAutoRotate24h ? '24H Auto-Rotate: ON' : '24H Auto-Rotate: OFF'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#9CA3AF', marginRight: '4px' }}>
                      Auto Pool:
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSelectHeroPoolMode('imdb_top_100')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        backgroundColor: heroShuffleMode === 'imdb_top_100' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                        border: heroShuffleMode === 'imdb_top_100' ? '1px solid rgba(245, 197, 24, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                        color: heroShuffleMode === 'imdb_top_100' ? '#F5C518' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        cursor: 'pointer',
                      }}
                    >
                      <Star size={13} />
                      <span>IMDb Top 100 Best Movies & Series</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectHeroPoolMode('random')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        backgroundColor: heroShuffleMode === 'random' ? 'rgba(59, 130, 246, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                        border: heroShuffleMode === 'random' ? '1px solid rgba(59, 130, 246, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                        color: heroShuffleMode === 'random' ? '#93C5FD' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        cursor: 'pointer',
                      }}
                    >
                      <Shuffle size={13} />
                      <span>Random Shuffle Pool</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => handleHeroShuffleNow('imdb_top_100')}
                      disabled={heroShufflingMode !== null}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '8px',
                        backgroundColor: '#F5C518',
                        color: '#0E0E12',
                        fontSize: '12px',
                        fontWeight: 800,
                        border: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      {heroShufflingMode === 'imdb_top_100' ? <Loader2 size={14} className="animate-spin" /> : <Star size={14} />}
                      <span>Shuffle IMDb Top 100 Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHeroShuffleNow('random')}
                      disabled={heroShufflingMode !== null}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(255, 255, 255, 0.09)',
                        border: '1px solid rgba(255, 255, 255, 0.18)',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      {heroShufflingMode === 'random' ? <Loader2 size={14} className="animate-spin" /> : <Shuffle size={14} />}
                      <span>Random Shuffle Now</span>
                    </button>
                  </div>
                </div>
              )}

              {activeRow.pinnedIds && activeRow.pinnedIds.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {activeRow.pinnedIds.map((id, idx) => {
                    const entry = itemsById[id];
                    return (
                      <div
                        key={id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '8px 12px',
                          borderRadius: '10px',
                          backgroundColor: 'rgba(255, 255, 255, 0.03)',
                          border: idx === 0 ? '1px solid rgba(245, 197, 24, 0.45)' : '1px solid rgba(255, 255, 255, 0.06)',
                        }}
                      >
                        <span
                          style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '6px',
                            backgroundColor: idx === 0 ? '#F5C518' : 'rgba(255,255,255,0.08)',
                            color: idx === 0 ? '#0E0E12' : '#E5E7EB',
                            fontWeight: 900,
                            fontSize: '12px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          #{idx + 1}
                        </span>

                        {entry?.posterUrl && (
                          <img
                            src={entry.posterUrl}
                            alt={entry.title}
                            style={{ width: '36px', height: '50px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
                          />
                        )}

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {entry ? entry.title : id}
                          </div>
                          {entry && (
                            <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                              {entry.releaseYear} • {entry.type === 'series' ? 'Web Series' : 'Movie'} • {entry.language}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleMovePin(idx, 'top')}
                              title="Promote to #1 slot"
                              style={{ padding: '6px', borderRadius: '6px', backgroundColor: 'rgba(245, 197, 24, 0.14)', border: 'none', color: '#F5C518', cursor: 'pointer' }}
                            >
                              <ChevronsUp size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMovePin(idx, 'up')}
                            title="Move up"
                            style={{ padding: '6px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.06)', border: 'none', color: idx === 0 ? '#4B5563' : '#FFFFFF', cursor: idx === 0 ? 'default' : 'pointer' }}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeRow.pinnedIds.length - 1}
                            onClick={() => handleMovePin(idx, 'down')}
                            title="Move down"
                            style={{ padding: '6px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.06)', border: 'none', color: idx === activeRow.pinnedIds.length - 1 ? '#4B5563' : '#FFFFFF', cursor: idx === activeRow.pinnedIds.length - 1 ? 'default' : 'pointer' }}
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMovePin(idx, 'remove')}
                            title="Remove pin"
                            style={{ padding: '6px', borderRadius: '6px', backgroundColor: 'rgba(239, 68, 68, 0.14)', border: 'none', color: '#EF4444', cursor: 'pointer' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ padding: '20px', borderRadius: '10px', border: '1px dashed rgba(255,255,255,0.12)', textAlign: 'center', color: '#9CA3AF', fontSize: '13px' }}>
                  <Sparkles size={18} color="#F5C518" style={{ margin: '0 auto 6px' }} />
                  No custom pins yet — click <strong>Shuffle Now</strong> to randomize front posters or pick titles below to pin them.
                </div>
              )}
            </div>

            {/* Catalog Picker to Pin Any Title */}
            <div
              style={{
                backgroundColor: 'rgba(20, 20, 32, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '14px',
                padding: '18px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Add / Pin Titles into &ldquo;{activeRow.label}&rdquo;
                </h3>
                <div style={{ position: 'relative', width: '260px', maxWidth: '100%' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }} />
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="Search title, year, TMDB ID…"
                    style={{
                      width: '100%',
                      padding: '8px 10px 8px 32px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {pickerLoading ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#9CA3AF', fontSize: '13px' }}>Searching catalog…</div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px' }}>
                  {pickerResults.map((item) => {
                    const alreadyPinned = activeRow.pinnedIds?.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '8px',
                          borderRadius: '10px',
                          backgroundColor: 'rgba(255,255,255,0.03)',
                          border: '1px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        <img
                          src={item.posterUrl || item.backdropUrl}
                          alt={item.title}
                          style={{ width: '40px', height: '56px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.title}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#9CA3AF', marginTop: '2px' }}>
                            {item.type === 'series' ? <Tv size={11} /> : <Film size={11} />}
                            <span>{item.releaseYear}</span>
                            <span>•</span>
                            <span>{item.language}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePinTitle(item)}
                          disabled={alreadyPinned}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '7px',
                            backgroundColor: alreadyPinned ? 'rgba(16, 185, 129, 0.16)' : '#F5C518',
                            color: alreadyPinned ? '#10B981' : '#0E0E12',
                            border: 'none',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: alreadyPinned ? 'default' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            flexShrink: 0,
                          }}
                        >
                          {alreadyPinned ? <Check size={12} /> : <Plus size={12} />}
                          <span>{alreadyPinned ? 'Pinned' : 'Pin #1'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
