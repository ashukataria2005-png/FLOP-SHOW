import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { ContentItem } from '../../types/content';
import { useApp } from '../../context/AppContext';
import {
  isBrandOrNetworkRowKey,
  isExcludedFromHomeRails,
  isIndianTvSerial,
  matchesCategoryOrNetworkRow,
} from '../../utils/contentFilters';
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
  Star,
  Eye,
  EyeOff,
  TrendingUp,
  Crown,
  ArrowRight,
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

export const AdminHomeCurationPage: React.FC<AdminHomeCurationPageProps> = ({ onNavigateTab }) => {
  const { showToast, catalog, refreshCatalog } = useApp();
  const [rowsMeta, setRowsMeta] = useState<RowMeta[]>([]);
  const [rowsMap, setRowsMap] = useState<Record<string, RowConfig>>({});
  const [selectedRowKey, setSelectedRowKey] = useState<string>('latest_indian_series');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [shufflingKey, setShufflingKey] = useState<string | null>(null);
  const [rowOrder, setRowOrder] = useState<string[]>([]);
  const savedSnapshotRef = React.useRef<string>('');
  const [trendingTop3AutoRotate24h, setTrendingTop3AutoRotate24h] = useState<boolean>(false);
  const [trendingTop3LastRotatedAt, setTrendingTop3LastRotatedAt] = useState<string | null>(null);
  const [trendingTop3Ids, setTrendingTop3Ids] = useState<string[]>([]);
  const [trendingTop3Rotating, setTrendingTop3Rotating] = useState<boolean>(false);

  // Full catalog loaded on Admin mount so all 2,000+ titles & brand metadata match accurately
  const [adminFullCatalog, setAdminFullCatalog] = useState<ContentItem[] | null>(null);
  const [pickerSearch, setPickerSearch] = useState<string>('');

  // Cache metadata by contentId for rendering pinned items cleanly even across pagination
  const [itemsById, setItemsById] = useState<Record<string, ContentItem>>({});

  const effectiveCatalog = React.useMemo(() => {
    const base = adminFullCatalog && adminFullCatalog.length > 0 ? adminFullCatalog : (catalog || []);
    return base.filter((c) => Boolean(c && c.id && !isIndianTvSerial(c)));
  }, [adminFullCatalog, catalog]);

  useEffect(() => {
    const nextMap: Record<string, ContentItem> = {};
    for (const c of effectiveCatalog) {
      nextMap[c.id] = c;
    }
    setItemsById(prev => ({ ...nextMap, ...prev }));
  }, [effectiveCatalog]);

  useEffect(() => {
    let mounted = true;
    api.admin
      .listContent({ status: 'PUBLISHED', limit: 3500, all: true })
      .then((allItems) => {
        if (!mounted || !Array.isArray(allItems) || allItems.length === 0) return;
        setAdminFullCatalog(allItems);
      })
      .catch(() => {
        // Keep context catalog fallback seamlessly
      });
    return () => {
      mounted = false;
    };
  }, []);

  const loadCuration = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.admin.getHomeCuration();
      const filteredMeta = (Array.isArray(res?.rowsMeta) ? res.rowsMeta : []).filter(r => r && r.key && r.key !== 'hero');
      const incomingRowsObj =
        res?.curation?.rows && typeof res.curation.rows === 'object' && !Array.isArray(res.curation.rows)
          ? res.curation.rows
          : {};
      const normalizedRows: Record<string, RowConfig> = {};
      for (const [k, v] of Object.entries(incomingRowsObj)) {
        if (!v || typeof v !== 'object') continue;
        normalizedRows[k] = {
          key: String(v.key || k),
          label: String(v.label || k),
          pinnedIds: Array.isArray(v.pinnedIds) ? v.pinnedIds.filter((id): id is string => typeof id === 'string') : [],
          shuffleSeed: typeof v.shuffleSeed === 'number' && Number.isFinite(v.shuffleSeed) ? v.shuffleSeed : 0,
          hidden: Boolean(v.hidden),
          updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString(),
        };
      }
      const incomingOrder = Array.isArray(res?.curation?.rowOrder) && res.curation!.rowOrder!.length > 0
        ? res.curation!.rowOrder!.filter(k => typeof k === 'string' && k !== 'hero' && filteredMeta.some(m => m.key === k))
        : filteredMeta.map(m => m.key);
      for (const m of filteredMeta) {
        if (!incomingOrder.includes(m.key)) incomingOrder.push(m.key);
      }

      setRowsMeta(filteredMeta);
      setRowsMap(normalizedRows);
      setRowOrder(incomingOrder);
      savedSnapshotRef.current = JSON.stringify({ rowsMap: normalizedRows, rowOrder: incomingOrder });
      setTrendingTop3AutoRotate24h(Boolean(res?.curation?.trendingTop3AutoRotate24h));
      setTrendingTop3LastRotatedAt(res?.curation?.trendingTop3LastRotatedAt || null);
      setTrendingTop3Ids(Array.isArray(res?.curation?.trendingTop3Ids) ? res.curation!.trendingTop3Ids! : []);
      if (filteredMeta.length > 0 && !filteredMeta.some(r => r.key === selectedRowKey)) {
        setSelectedRowKey(incomingOrder[0] || filteredMeta[0].key);
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to load Home Row Curation';
      setLoadError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedRowKey, showToast]);

  useEffect(() => {
    loadCuration();
  }, []);

  const activeMeta = rowsMeta.find(r => r.key === selectedRowKey);
  const activeRow: RowConfig = rowsMap[selectedRowKey] || {
    key: selectedRowKey,
    label: activeMeta?.label || selectedRowKey,
    pinnedIds: [],
    shuffleSeed: 0,
    updatedAt: new Date().toISOString(),
  };

  const orderedRowsMeta = React.useMemo(() => {
    if (!rowOrder.length) return rowsMeta;
    const byKey = new Map(rowsMeta.map(m => [m.key, m]));
    const ordered: RowMeta[] = [];
    for (const k of rowOrder) {
      const m = byKey.get(k);
      if (m) ordered.push(m);
    }
    for (const m of rowsMeta) {
      if (!ordered.some(o => o.key === m.key)) ordered.push(m);
    }
    return ordered;
  }, [rowsMeta, rowOrder]);

  const matchingItemsByRowKey = React.useMemo(() => {
    const map: Record<string, ContentItem[]> = {};
    for (const meta of orderedRowsMeta) {
      const isBrand = isBrandOrNetworkRowKey(meta.key);
      const isExemptYear =
        isBrand ||
        meta.key === 'latest_indian_series' ||
        meta.key === 'latest_indian_movies' ||
        meta.key === 'free' ||
        meta.key === 'desi_indian' ||
        meta.key === 'new_releases';
      const matches = effectiveCatalog
        .filter((item) => {
          if (!isExemptYear && isExcludedFromHomeRails(item)) return false;
          return matchesCategoryOrNetworkRow(item, meta.key);
        })
        .sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.releaseYear || 0) - (a.releaseYear || 0));
      map[meta.key] = matches;
    }
    return map;
  }, [effectiveCatalog, orderedRowsMeta]);

  const activeRowMatchingItems = matchingItemsByRowKey[activeRow.key] || [];

  const pickerResults = React.useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const filtered = q
      ? activeRowMatchingItems.filter((item) => {
          const titleMatch = (item.title || '').toLowerCase().includes(q);
          const yearMatch = String(item.releaseYear || '').includes(q);
          const tmdbMatch = String(item.tmdbId || item.tmdb_id || '').toLowerCase().includes(q);
          const metaMatch = [
            ...(item.genres || []),
            ...(item.studios || []),
            ...(item.networks || []),
            ...(item.productionCompanies || []),
            item.network || '',
            item.studio || '',
            item.categoryLabel || '',
          ].some((m) => String(m).toLowerCase().includes(q));
          return titleMatch || yearMatch || tmdbMatch || metaMatch;
        })
      : activeRowMatchingItems;
    return filtered.slice(0, 100);
  }, [activeRowMatchingItems, pickerSearch]);

  const hasUnsavedChanges = React.useMemo(() => {
    if (!savedSnapshotRef.current) return false;
    return JSON.stringify({ rowsMap, rowOrder }) !== savedSnapshotRef.current;
  }, [rowsMap, rowOrder]);

  const handleSaveAllRowChanges = async () => {
    setSaving(true);
    try {
      const rowsToSave: Record<string, RowConfig> = {};
      for (const [k, v] of Object.entries(rowsMap)) {
        if (k === 'hero') continue;
        rowsToSave[k] = v;
      }
      const res = await api.admin.saveHomeCuration({
        rows: rowsToSave,
        rowOrder,
      });
      const updatedRows = res?.curation?.rows || rowsMap;
      const updatedOrder = Array.isArray(res?.curation?.rowOrder) ? res.curation.rowOrder : rowOrder;
      setRowsMap(updatedRows);
      setRowOrder(updatedOrder);
      savedSnapshotRef.current = JSON.stringify({ rowsMap: updatedRows, rowOrder: updatedOrder });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast('All Home Row changes saved & pushed to live website and APK!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save Home Row changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveRowOrder = (rowKey: string, direction: 'up' | 'down') => {
    const baseOrder = orderedRowsMeta.map(m => m.key);
    const idx = baseOrder.indexOf(rowKey);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= baseOrder.length) return;
    const nextOrder = [...baseOrder];
    [nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]];
    setRowOrder(nextOrder);
  };

  const handleUpdateActiveRowLabel = (nextLabel: string) => {
    setRowsMap(prev => ({
      ...prev,
      [activeRow.key]: {
        ...activeRow,
        label: nextLabel,
        updatedAt: new Date().toISOString(),
      },
    }));
  };

  const persistRow = async (updatedRow: RowConfig, message?: string) => {
    if (updatedRow.key === 'hero') return;
    const nextRows = { ...rowsMap, [updatedRow.key]: updatedRow };
    setRowsMap(nextRows);
    setSaving(true);
    try {
      const res = await api.admin.saveHomeCuration({
        rows: { [updatedRow.key]: updatedRow },
        rowOrder,
      });
      const mergedRows = res?.curation?.rows || nextRows;
      setRowsMap(mergedRows);
      savedSnapshotRef.current = JSON.stringify({ rowsMap: mergedRows, rowOrder });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      if (message) showToast(message, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save curation changes', 'error');
    } finally {
      setSaving(false);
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
      const matchedItems = matchingItemsByRowKey[rowKey] || [];
      const candidateIds = matchedItems.slice(0, 60).map(c => c.id);
      const res = await api.admin.shuffleHomeRow(rowKey, candidateIds);
      if (res?.curation?.rows) {
        setRowsMap(res.curation.rows);
        savedSnapshotRef.current = JSON.stringify({ rowsMap: res.curation.rows, rowOrder });
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(`Shuffled "${rowsMap[rowKey]?.label || rowKey}" (${matchedItems.length} matching titles)!`, 'success');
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
      pinnedIds: [item.id, ...existing].slice(0, 24),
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
      {/* Sticky Header Banner with Save Row Changes Button */}
      <div
        style={{
          position: 'sticky',
          top: '12px',
          zIndex: 30,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
          padding: '18px 20px',
          borderRadius: '16px',
          backgroundColor: 'rgba(18, 18, 28, 0.94)',
          backdropFilter: 'blur(12px)',
          border: hasUnsavedChanges ? '1px solid rgba(245, 197, 24, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
            <SlidersHorizontal size={20} color="#F5C518" />
            <h1 style={{ fontSize: '20px', fontWeight: 900, color: '#FFFFFF', margin: 0 }}>
              Home Rows Curator &amp; Ordering
            </h1>
            {hasUnsavedChanges && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(245, 158, 11, 0.2)',
                  border: '1px solid rgba(245, 158, 11, 0.5)',
                  color: '#FBBF24',
                }}
              >
                Unsaved Changes
              </span>
            )}
          </div>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
            Reorder Home Page category rails, edit custom titles, hide/unhide rows, and pin spotlight titles. Click Save Row Changes to publish to web &amp; Android app.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveAllRowChanges}
          disabled={saving}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '11px 20px',
            borderRadius: '10px',
            backgroundColor: hasUnsavedChanges ? '#F5C518' : 'rgba(245, 197, 24, 0.9)',
            color: '#0E0E12',
            border: 'none',
            fontWeight: 900,
            fontSize: '13.5px',
            cursor: 'pointer',
            boxShadow: hasUnsavedChanges ? '0 0 18px rgba(245, 197, 24, 0.4)' : 'none',
          }}
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          <span>{saving ? 'Saving...' : 'Save Row Changes'}</span>
        </button>
      </div>

      {/* Unified Hero Banner Redirect Card (No Duplicate Conflict) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          padding: '14px 18px',
          borderRadius: '14px',
          backgroundColor: 'rgba(245, 197, 24, 0.06)',
          border: '1px solid rgba(245, 197, 24, 0.25)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Crown size={18} color="#F5C518" />
          <div style={{ fontSize: '13px', color: '#E5E7EB' }}>
            <strong>Hero Banner Slider</strong> (Main Hero + 6 Carousel Slides + 24H Auto-Rotate) is managed in one unified place to prevent conflicts.
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigateTab('admin-hero')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '9px',
            backgroundColor: 'rgba(245, 197, 24, 0.16)',
            border: '1px solid rgba(245, 197, 24, 0.45)',
            color: '#F5C518',
            fontSize: '12.5px',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          <span>Manage Hero Banner</span>
          <ArrowRight size={14} />
        </button>
      </div>

      {loadError && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#FCA5A5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadCuration()}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'rgba(239, 68, 68, 0.25)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      )}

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
              Home Page Rails ({orderedRowsMeta.length})
            </div>

            {orderedRowsMeta.map((meta, rowIdx) => {
              const cfg = rowsMap[meta.key];
              const isSelected = selectedRowKey === meta.key;
              const pinCount = cfg?.pinnedIds?.length || 0;
              const displayName = cfg?.label || meta.label;
              return (
                <div
                  key={meta.key}
                  style={{
                    borderRadius: '10px',
                    border: isSelected ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.06)',
                    backgroundColor: isSelected ? 'rgba(245, 197, 24, 0.1)' : 'rgba(255, 255, 255, 0.02)',
                    padding: '10px 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flexShrink: 0 }}>
                    <button
                      type="button"
                      disabled={rowIdx === 0}
                      onClick={() => handleMoveRowOrder(meta.key, 'up')}
                      title="Move row up"
                      style={{
                        padding: '2px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        border: 'none',
                        color: rowIdx === 0 ? '#4B5563' : '#D1D5DB',
                        cursor: rowIdx === 0 ? 'default' : 'pointer',
                      }}
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      disabled={rowIdx === orderedRowsMeta.length - 1}
                      onClick={() => handleMoveRowOrder(meta.key, 'down')}
                      title="Move row down"
                      style={{
                        padding: '2px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        border: 'none',
                        color: rowIdx === orderedRowsMeta.length - 1 ? '#4B5563' : '#D1D5DB',
                        cursor: rowIdx === orderedRowsMeta.length - 1 ? 'default' : 'pointer',
                      }}
                    >
                      <ArrowDown size={11} />
                    </button>
                  </div>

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
                      <div style={{ fontSize: '13px', fontWeight: 700, color: isSelected ? '#F5C518' : cfg?.hidden ? '#9CA3AF' : '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: cfg?.hidden ? 'line-through' : 'none' }}>
                        {displayName}
                      </div>
                      {cfg?.hidden && (
                        <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(239, 68, 68, 0.2)', color: '#FCA5A5', flexShrink: 0 }}>
                          HIDDEN
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ color: '#F5C518', fontWeight: 700 }}>
                        {(matchingItemsByRowKey[meta.key] || []).length} matching titles
                      </span>
                      <span>•</span>
                      <span>
                        {pinCount > 0 ? `${pinCount} pinned` : 'Auto sorted'}
                        {cfg?.shuffleSeed ? ' • Shuffled' : ''}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleRowVisibility(meta.key)}
                    title={cfg?.hidden ? `Unhide ${displayName} on Home` : `Hide ${displayName} from Home`}
                    style={{
                      padding: '6px 7px',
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
                    onClick={() => handleShuffleRow(meta.key)}
                    disabled={shufflingKey === meta.key}
                    title={`Shuffle ${displayName} now`}
                    style={{
                      padding: '6px 8px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.07)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {shufflingKey === meta.key ? <Loader2 size={12} className="animate-spin" /> : <Shuffle size={12} color="#F5C518" />}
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
                <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', marginBottom: '4px' }}>
                    Custom Row Display Title
                  </label>
                  <input
                    type="text"
                    value={activeRow.label ?? ''}
                    onChange={(e) => handleUpdateActiveRowLabel(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      color: '#FFFFFF',
                      fontSize: '15px',
                      fontWeight: 800,
                      boxSizing: 'border-box',
                      marginBottom: '6px',
                    }}
                  />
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
                    onClick={() => handleShuffleRow(activeRow.key)}
                    disabled={shufflingKey === activeRow.key}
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
                    <span>Shuffle Now</span>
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
                      const safeCat = Array.isArray(catalog) ? catalog : [];
                      const slotItem =
                        safeCat.find(c => c && c.trendingPosition === slotNum) ||
                        (trendingTop3Ids[slotNum - 1]
                          ? itemsById[trendingTop3Ids[slotNum - 1]] || safeCat.find(c => c && c.id === trendingTop3Ids[slotNum - 1])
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
                            {slotItem ? `${slotItem.title} (★ ${typeof slotItem.rating === 'number' && Number.isFinite(slotItem.rating) ? slotItem.rating.toFixed(1) : '—'})` : 'Auto IMDb Top Rated'}
                          </span>
                        </div>
                      );
                    })}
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                    Matching Titles in &ldquo;{activeRow.label}&rdquo;
                  </h3>
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(245, 197, 24, 0.16)',
                      border: '1px solid rgba(245, 197, 24, 0.4)',
                      color: '#F5C518',
                    }}
                  >
                    {activeRowMatchingItems.length} matching titles
                  </span>
                </div>
                <div style={{ position: 'relative', width: '260px', maxWidth: '100%' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF' }} />
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder={`Filter inside ${activeRow.label}…`}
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

              {pickerResults.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', color: '#9CA3AF', fontSize: '13px' }}>
                  No matching titles found for &ldquo;{activeRow.label}&rdquo;{pickerSearch.trim() ? ` matching "${pickerSearch.trim()}"` : ''}.
                </div>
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
