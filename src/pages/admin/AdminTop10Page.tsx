import React, { useState, useEffect, useMemo } from 'react';
import { ContentItem } from '../../types/content';
import { useApp } from '../../context/AppContext';
import {
  Flame,
  Search,
  ChevronUp,
  ChevronDown,
  Trash2,
  Plus,
  RotateCcw,
  X,
  Sliders,
  Sparkles,
  CheckCircle2,
  Clock,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  setTop10Mode,
  getDaySeed,
} from '../../utils/top10Rotation';

interface AdminTop10PageProps {
  onNavigateTab?: (tab: string, param?: string) => void;
}

export const AdminTop10Page: React.FC<AdminTop10PageProps> = () => {
  const { showToast, catalog, refreshCatalog } = useApp();
  const [selectedItems, setSelectedItems] = useState<ContentItem[]>([]);
  const [autoRotate24h, setAutoRotate24h] = useState<boolean>(false);
  const [lastRotatedAt, setLastRotatedAt] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [reshuffling, setReshuffling] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [modalTypeFilter, setModalTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [positionIndex, setPositionIndex] = useState<number>(() => {
    try {
      const val = localStorage.getItem('flopshow_top10_position_index');
      return val !== null ? parseInt(val, 10) : 1;
    } catch {
      return 1;
    }
  });

  const safeCatalog = Array.isArray(catalog) ? catalog : [];

  const hydrateItemsFromIds = (ids: string[]): ContentItem[] => {
    const list: ContentItem[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const found = safeCatalog.find(c => c && c.id === id);
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        list.push(found);
      }
    }
    if (list.length < 10) {
      const candidates = [...safeCatalog]
        .filter(c => c && !seen.has(c.id) && (c.releaseYear || 0) >= 2016)
        .sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
      for (const cand of candidates) {
        if (list.length >= 10) break;
        seen.add(cand.id);
        list.push(cand);
      }
    }
    return list.slice(0, 10);
  };

  const fetchTop10Config = () => {
    setLoadError(null);
    return api.admin
      .getTop10Config()
      .then((cfg) => {
        if (!cfg) return;
        const isAuto = Boolean(cfg.top10AutoRotate24h);
        setAutoRotate24h(isAuto);
        setTop10Mode(isAuto ? 'auto' : 'manual');
        if (cfg.top10LastRotatedAt) setLastRotatedAt(cfg.top10LastRotatedAt);
        if (typeof cfg.top10PositionIndex === 'number' && cfg.top10PositionIndex >= 0) {
          setPositionIndex(cfg.top10PositionIndex);
          try {
            localStorage.setItem('flopshow_top10_position_index', String(cfg.top10PositionIndex));
          } catch (_) {}
        }
        const ids = Array.isArray(cfg.top10Ids) ? cfg.top10Ids : [];
        if (ids.length > 0) {
          try {
            localStorage.setItem('flopshow_top10_ids', JSON.stringify(ids));
          } catch (_) {}
          setSelectedItems(hydrateItemsFromIds(ids));
        } else if (safeCatalog.length > 0) {
          setSelectedItems(hydrateItemsFromIds([]));
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Unable to load Top 10 configuration from server.';
        setLoadError(msg);
        if (safeCatalog.length > 0) {
          setSelectedItems(hydrateItemsFromIds([]));
        }
      });
  };

  useEffect(() => {
    let active = true;
    void fetchTop10Config().then(() => {
      if (!active) return;
    });
    return () => {
      active = false;
    };
  }, [safeCatalog.length]);

  const handleToggleAutoRotate = async (nextAuto: boolean) => {
    const prevAuto = autoRotate24h;
    setAutoRotate24h(nextAuto);
    setTop10Mode(nextAuto ? 'auto' : 'manual');
    setSavingConfig(true);
    try {
      const res = await api.admin.saveTop10Config({ top10AutoRotate24h: nextAuto });
      const persisted = Boolean(res?.top10AutoRotate24h ?? nextAuto);
      setAutoRotate24h(persisted);
      setTop10Mode(persisted ? 'auto' : 'manual');
      window.dispatchEvent(new Event('flopshow_top10_updated'));
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        persisted
          ? '24-Hour Auto-Rotation enabled! Top 10 refreshes automatically every 24h.'
          : '24-Hour Auto-Rotation turned OFF! Manual Top 10 ranking is now locked.',
        persisted ? 'success' : 'info'
      );
    } catch (err: any) {
      setAutoRotate24h(prevAuto);
      setTop10Mode(prevAuto ? 'auto' : 'manual');
      showToast(err?.message || 'Failed to update 24-hour rotation toggle', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReshuffleNow = async () => {
    setReshuffling(true);
    try {
      const res = await api.admin.reshuffleTop10(autoRotate24h);
      const nextIds = Array.isArray(res?.top10Ids) ? res.top10Ids : [];
      if (res?.top10LastRotatedAt) setLastRotatedAt(res.top10LastRotatedAt);
      if (nextIds.length > 0) {
        try {
          localStorage.setItem('flopshow_top10_ids', JSON.stringify(nextIds));
        } catch (_) {}
        setSelectedItems(hydrateItemsFromIds(nextIds));
      }
      window.dispatchEvent(new Event('flopshow_top10_updated'));
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast('Top 10 reshuffled cleanly across modern titles and pushed live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to reshuffle Top 10', 'error');
    } finally {
      setReshuffling(false);
    }
  };

  const handleUpdatePosition = async (newIdx: number) => {
    setPositionIndex(newIdx);
    try {
      localStorage.setItem('flopshow_top10_position_index', String(newIdx));
      await api.admin.saveTop10Config({ top10PositionIndex: newIdx });
      window.dispatchEvent(new CustomEvent('flopshow_top10_position_updated', { detail: newIdx }));
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(`Top 10 row position saved to Slot #${newIdx + 1} on Homepage`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update Top 10 placement', 'error');
    }
  };

  // Save current order to PostgreSQL + localStorage
  const handleSaveOrder = async (newList?: ContentItem[]) => {
    const toSave = newList || selectedItems;
    try {
      const ids = toSave.map(item => item.id).slice(0, 10);
      localStorage.setItem('flopshow_top10_ids', JSON.stringify(ids));
      await api.admin.saveTop10Config({ top10Ids: ids, top10AutoRotate24h: autoRotate24h });
      window.dispatchEvent(new Event('flopshow_top10_updated'));
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast('Top 10 ranking configuration saved to server!', 'success');
      refreshCatalog();
    } catch (err: any) {
      showToast(err.message || 'Failed to save Top 10 configuration', 'error');
    }
  };

  // Move item up
  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const next = [...selectedItems];
    const temp = next[index];
    next[index] = next[index - 1];
    next[index - 1] = temp;
    setSelectedItems(next);
    handleSaveOrder(next);
  };

  // Move item down
  const handleMoveDown = (index: number) => {
    if (index >= selectedItems.length - 1) return;
    const next = [...selectedItems];
    const temp = next[index];
    next[index] = next[index + 1];
    next[index + 1] = temp;
    setSelectedItems(next);
    handleSaveOrder(next);
  };

  // Remove item
  const handleRemove = (index: number) => {
    const next = selectedItems.filter((_, idx) => idx !== index);
    setSelectedItems(next);
    handleSaveOrder(next);
    showToast('Removed title from Top 10 list', 'info');
  };

  // Reset to default top rated
  const handleReset = () => {
    const sorted = [...safeCatalog]
      .sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))
      .slice(0, 10);
    setSelectedItems(sorted);
    handleSaveOrder(sorted);
    showToast('Reset Top 10 to platform top rated titles', 'info');
  };

  // Add item from modal
  const handleSelectItem = (item: ContentItem) => {
    if (selectedItems.some(s => s.id === item.id)) {
      showToast(`"${item.title}" is already in the Top 10 list.`, 'error');
      return;
    }
    if (selectedItems.length >= 10) {
      showToast('Top 10 list is full. Remove an item first before adding a new one.', 'error');
      return;
    }
    const next = [...selectedItems, item];
    setSelectedItems(next);
    handleSaveOrder(next);
    setIsModalOpen(false);
    showToast(`Added "${item.title}" at Rank #${next.length}`, 'success');
  };

  // Filter catalog for modal picker
  const filteredCatalog = useMemo(() => {
    return safeCatalog.filter(c => {
      if (!c) return false;
      const matchType =
        modalTypeFilter === 'ALL' ||
        (modalTypeFilter === 'MOVIE' && c.type === 'movie') ||
        (modalTypeFilter === 'SERIES' && c.type === 'series');

      const q = modalSearch.toLowerCase().trim();
      const titleLower = (c.title || '').toLowerCase();
      const genresArr = Array.isArray(c.genres) ? c.genres : [];
      const matchSearch =
        !q ||
        titleLower.includes(q) ||
        genresArr.some(g => String(g || '').toLowerCase().includes(q));

      return matchType && matchSearch;
    });
  }, [safeCatalog, modalTypeFilter, modalSearch]);

  return (
    <div style={{ width: '100%', boxSizing: 'border-box' }}>
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '24px',
          paddingBottom: '20px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.25), rgba(245, 197, 24, 0.25))',
              border: '1px solid rgba(245, 197, 24, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--brand-gold, #F5C518)'
            }}
          >
            <Flame size={24} />
          </div>
          <div>
            <h1 style={{ fontSize: '24px', fontWeight: 800, color: '#FFFFFF', margin: 0, letterSpacing: '-0.02em' }}>
              Top 10 Row Management
            </h1>
            <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Curate and order positions 1 through 10 for the homepage "Top 10 in FlopShow Today" row.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleReshuffleNow}
            disabled={reshuffling}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 16px',
              borderRadius: '8px',
              backgroundColor: 'rgba(16, 185, 129, 0.18)',
              border: '1px solid rgba(16, 185, 129, 0.5)',
              color: '#34D399',
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {reshuffling ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            <span>{reshuffling ? 'Reshuffling...' : 'Reshuffle Now'}</span>
          </button>

          {!autoRotate24h ? (
            <>
              <button
                onClick={handleReset}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 16px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <RotateCcw size={15} />
                <span>Reset to Top Rated</span>
              </button>

              {selectedItems.length < 10 && (
                <button
                  onClick={() => setIsModalOpen(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 18px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--brand-gold, #F5C518)',
                    border: 'none',
                    color: '#0E0E12',
                    fontSize: '13px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px rgba(245, 197, 24, 0.25)'
                  }}
                >
                  <Plus size={16} />
                  <span>Add Title to Top 10</span>
                </button>
              )}
            </>
          ) : (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                borderRadius: '8px',
                backgroundColor: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                color: '#10B981',
                fontSize: '13px',
                fontWeight: 700
              }}
            >
              <CheckCircle2 size={16} />
              <span>24H Auto-Rotation Active</span>
            </div>
          )}
        </div>
      </div>

      {loadError && (
        <div
          style={{
            marginBottom: '16px',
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
            onClick={() => void fetchTop10Config()}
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

      {/* SECTION: 24-HOUR AUTO-ROTATION VS MANUAL CURATION TOGGLE */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '16px',
          border: autoRotate24h ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(245, 197, 24, 0.35)',
          padding: '20px 24px',
          marginBottom: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <Sparkles size={18} color={autoRotate24h ? '#10B981' : 'var(--brand-gold, #F5C518)'} />
              <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Top 10 24-Hour Rotation Control
              </h2>
            </div>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
              {autoRotate24h
                ? 'ON: Top 10 automatically reshuffles modern (2016+) top titles every 24 hours. Click OFF anytime to manually edit & lock ranks.'
                : 'OFF (Manual Locked): Your exact 1–10 order stays pinned until you edit it or click Reshuffle Now.'}
              {lastRotatedAt ? ` • Last rotated: ${new Date(lastRotatedAt).toLocaleString()}` : ''}
            </p>
          </div>

          {/* Mode Switcher Buttons */}
          <div
            style={{
              display: 'inline-flex',
              padding: '4px',
              borderRadius: '10px',
              backgroundColor: 'rgba(0, 0, 0, 0.4)',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}
          >
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleToggleAutoRotate(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: autoRotate24h ? '#10B981' : 'transparent',
                color: autoRotate24h ? '#042F2E' : '#9CA3AF',
                fontWeight: 800,
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              <Clock size={15} />
              <span>24H Auto-Rotate: ON</span>
            </button>

            <button
              type="button"
              disabled={savingConfig}
              onClick={() => handleToggleAutoRotate(false)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: !autoRotate24h ? 'var(--brand-gold, #F5C518)' : 'transparent',
                color: !autoRotate24h ? '#0E0E12' : '#9CA3AF',
                fontWeight: 800,
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              <Sliders size={15} />
              <span>Manual (OFF)</span>
            </button>
          </div>
        </div>

        {autoRotate24h && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px',
              borderRadius: '8px',
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              border: '1px dashed rgba(16, 185, 129, 0.3)',
              fontSize: '12.5px',
              color: '#D1FAE5',
              flexWrap: 'wrap',
              gap: '8px'
            }}
          >
            <span>
              📅 <strong>Active 24H Window:</strong> {lastRotatedAt ? new Date(lastRotatedAt).toLocaleString() : getDaySeed()}
            </span>
            <span style={{ color: '#A7F3D0' }}>
              ✓ Synchronized across Website &amp; Android APK
            </span>
          </div>
        )}
      </div>

      {/* SECTION: Homepage Placement & Slot Selection */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '16px',
          border: '1px solid rgba(245, 197, 24, 0.3)',
          padding: '20px 24px',
          marginBottom: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <Sliders size={18} color="var(--brand-gold, #F5C518)" />
              <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Homepage Row Placement & Vertical Ordering
              </h2>
            </div>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
              Control where the "Top 10 in FlopShow Today" row appears on the Discover page relative to other category rows.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '13px', color: '#D1D5DB', fontWeight: 600 }}>Active Slot:</span>
            <select
              value={positionIndex}
              onChange={e => handleUpdatePosition(parseInt(e.target.value, 10))}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid var(--brand-gold, #F5C518)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 700,
                outline: 'none',
                cursor: 'pointer'
              }}
            >
              <option value={0} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 1: Very Top (Directly under Hero Banner)</option>
              <option value={1} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 2: After 1st Content Row (Standard Default)</option>
              <option value={2} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 3: After 2nd Content Row</option>
              <option value={3} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 4: After 3rd Content Row</option>
              <option value={4} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 5: After 4th Content Row</option>
              <option value={5} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 6: Mid-Page (After 5th Content Row)</option>
              <option value={7} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>Slot 8: Lower Page</option>
            </select>
          </div>
        </div>
      </div>

      {/* Ordered List of Current Top 10 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '28px' }}>
        {selectedItems.map((item, idx) => {
          const rank = idx + 1;
          return (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                borderRadius: '12px',
                backgroundColor: 'rgba(22, 22, 34, 0.6)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                gap: '16px',
                flexWrap: 'wrap'
              }}
            >
              {/* Left: Rank Badge + Poster + Title Info */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', minWidth: '260px' }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '8px',
                    backgroundColor: rank <= 3 ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.1)',
                    color: rank <= 3 ? '#0E0E12' : '#FFFFFF',
                    fontWeight: 900,
                    fontSize: '18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  #{rank}
                </div>

                <div
                  style={{
                    width: '44px',
                    height: '62px',
                    borderRadius: '6px',
                    overflow: 'hidden',
                    backgroundColor: '#1E1E2D',
                    flexShrink: 0
                  }}
                >
                  <img
                    src={item.posterUrl || item.backdropUrl || ''}
                    alt={item.title || 'Poster'}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>

                <div>
                  <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                    {item.title || 'Untitled'}
                  </h4>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#9CA3AF', marginTop: '3px' }}>
                    <span style={{ textTransform: 'capitalize' }}>{item.type || 'movie'}</span>
                    <span>•</span>
                    <span>{item.releaseYear || '—'}</span>
                    <span>•</span>
                    <span style={{ color: 'var(--brand-gold, #F5C518)', fontWeight: 700 }}>
                      ★ {typeof item.rating === 'number' && Number.isFinite(item.rating) ? item.rating.toFixed(1) : '—'}
                    </span>
                    {autoRotate24h && (
                      <>
                        <span>•</span>
                        <span style={{ color: '#10B981', fontWeight: 600, fontSize: '11px' }}>24h Auto-Rotated</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Actions */}
              {!autoRotate24h ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    onClick={() => handleMoveUp(idx)}
                    disabled={idx === 0}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '6px',
                      backgroundColor: idx === 0 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      color: idx === 0 ? '#4B5563' : '#FFFFFF',
                      cursor: idx === 0 ? 'not-allowed' : 'pointer'
                    }}
                    title="Move Up"
                  >
                    <ChevronUp size={16} />
                  </button>

                  <button
                    onClick={() => handleMoveDown(idx)}
                    disabled={idx === selectedItems.length - 1}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '6px',
                      backgroundColor: idx === selectedItems.length - 1 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      color: idx === selectedItems.length - 1 ? '#4B5563' : '#FFFFFF',
                      cursor: idx === selectedItems.length - 1 ? 'not-allowed' : 'pointer'
                    }}
                    title="Move Down"
                  >
                    <ChevronDown size={16} />
                  </button>

                  <button
                    onClick={() => handleRemove(idx)}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#EF4444',
                      cursor: 'pointer'
                    }}
                    title="Remove from Top 10"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#10B981',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(16, 185, 129, 0.25)'
                    }}
                  >
                    Locked for 24h
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Title Modal */}
      {isModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(8px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '680px',
              maxHeight: '85vh',
              backgroundColor: '#12121A',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '16px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.9)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Select a Title for Top 10
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#9CA3AF',
                  cursor: 'pointer',
                  padding: '4px'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Search input & Filter */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '8px',
                  padding: '0 12px'
                }}
              >
                <Search size={16} color="#9CA3AF" />
                <input
                  type="text"
                  placeholder="Search catalog titles..."
                  value={modalSearch}
                  onChange={e => setModalSearch(e.target.value)}
                  style={{
                    flex: 1,
                    background: 'none',
                    border: 'none',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    padding: '10px 0',
                    outline: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                {(['ALL', 'MOVIE', 'SERIES'] as const).map(type => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setModalTypeFilter(type)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      backgroundColor: modalTypeFilter === type ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.06)',
                      color: modalTypeFilter === type ? '#0E0E12' : '#FFFFFF',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      cursor: 'pointer'
                    }}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            {/* Catalog List */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                paddingRight: '6px'
              }}
            >
              {filteredCatalog.map(item => {
                const isAlreadySelected = selectedItems.some(s => s.id === item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => !isAlreadySelected && handleSelectItem(item)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      backgroundColor: isAlreadySelected ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      cursor: isAlreadySelected ? 'default' : 'pointer',
                      opacity: isAlreadySelected ? 0.5 : 1
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '52px',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          backgroundColor: '#1E1E2D'
                        }}
                      >
                        <img
                          src={item.posterUrl || item.backdropUrl || ''}
                          alt={item.title || 'Poster'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>
                          {item.title || 'Untitled'}
                        </div>
                        <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
                          {item.type || 'movie'} • {item.releaseYear || '—'} • ★ {typeof item.rating === 'number' && Number.isFinite(item.rating) ? item.rating.toFixed(1) : '—'}
                        </div>
                      </div>
                    </div>

                    {isAlreadySelected ? (
                      <span style={{ fontSize: '12px', color: '#9CA3AF', fontWeight: 600 }}>
                        In Top 10
                      </span>
                    ) : (
                      <button
                        type="button"
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          backgroundColor: 'var(--brand-gold, #F5C518)',
                          color: '#0E0E12',
                          fontWeight: 700,
                          fontSize: '12px',
                          border: 'none',
                          cursor: 'pointer'
                        }}
                      >
                        Select
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
