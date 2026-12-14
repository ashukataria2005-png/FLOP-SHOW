import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Search,
  Star,
  Sparkles,
  Loader2,
  X,
  RefreshCw,
  Crown,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { ContentItem } from '../../types/content';
import { isIndianTvSerial } from '../../utils/contentFilters';

interface AdminTrendingTop3PageProps {
  onNavigateTab?: (tab: string, param?: string) => void;
}

const SLOT_META: Array<{
  slot: 1 | 2 | 3;
  title: string;
  badgeColor: string;
  subtitle: string;
}> = [
    {
      slot: 1,
      title: 'Trending #1',
      badgeColor: '#F5C518',
      subtitle: 'Lead spotlight slot rendered first in Trending Right Now with Trending #1 badge.',
    },
    {
      slot: 2,
      title: 'Trending #2',
      badgeColor: '#E5E7EB',
      subtitle: 'Second spotlight slot rendered immediately after #1 with Trending #2 badge.',
    },
    {
      slot: 3,
      title: 'Trending #3',
      badgeColor: '#F59E0B',
      subtitle: 'Third spotlight slot rendered in position #3 with Trending #3 badge.',
    },
  ];

export const AdminTrendingTop3Page: React.FC<AdminTrendingTop3PageProps> = ({ onNavigateTab }) => {
  const { catalog, refreshCatalog, showToast } = useApp();
  const [autoRotate24h, setAutoRotate24h] = useState(false);
  const [lastRotatedAt, setLastRotatedAt] = useState<string | null>(null);
  const [top3Ids, setTop3Ids] = useState<string[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [savingSlot, setSavingSlot] = useState<number | null>(null);

  const [slotQueries, setSlotQueries] = useState<Record<number, string>>({ 1: '', 2: '', 3: '' });
  const [openPickerSlot, setOpenPickerSlot] = useState<number | null>(null);

  const loadConfig = async () => {
    try {
      setLoadingConfig(true);
      const res = await api.admin.getHomeCuration();
      const cur = res?.curation;
      if (cur) {
        setAutoRotate24h(Boolean(cur.trendingTop3AutoRotate24h));
        setLastRotatedAt(cur.trendingTop3LastRotatedAt || null);
        setTop3Ids(Array.isArray(cur.trendingTop3Ids) ? cur.trendingTop3Ids.slice(0, 3) : []);
      }
    } catch {
      // Keep local/catalog state if curation endpoint temporarily unavailable
    } finally {
      setLoadingConfig(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const catalogById = useMemo(() => {
    const map: Record<string, ContentItem> = {};
    for (const item of catalog) {
      map[item.id] = item;
    }
    return map;
  }, [catalog]);

  // Resolve current item for slots 1, 2, 3 (prefer explicit DB trendingPosition, fall back to curation array)
  const resolvedSlots = useMemo((): Record<1 | 2 | 3, ContentItem | undefined> => {
    const pickSlot = (slot: 1 | 2 | 3): ContentItem | undefined => {
      const direct = catalog.find((c) => c.trendingPosition === slot);
      if (direct) return direct;
      const cid = top3Ids[slot - 1];
      return cid ? catalogById[cid] : undefined;
    };
    return {
      1: pickSlot(1),
      2: pickSlot(2),
      3: pickSlot(3),
    };
  }, [catalog, catalogById, top3Ids]);

  const buildMatchesForSlot = (slot: number) => {
    const q = (slotQueries[slot] || '').trim().toLowerCase();
    const otherSlotIds = new Set(
      ([1, 2, 3] as const)
        .filter((s) => s !== slot)
        .map((s) => resolvedSlots[s]?.id)
        .filter((id): id is string => Boolean(id))
    );

    const modernPool = catalog.filter(
      (c) =>
        !otherSlotIds.has(c.id) &&
        (q.length > 0 || ((c.releaseYear || 0) >= 2016 && !isIndianTvSerial(c)))
    );
    const filtered = q
      ? modernPool.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          String(c.releaseYear || '').includes(q) ||
          (c.language || '').toLowerCase().includes(q) ||
          (c.genres || []).some((g) => g.toLowerCase().includes(q))
      )
      : [...modernPool].sort(
        (a, b) => (b.rating || 0) - (a.rating || 0) || (b.releaseYear || 0) - (a.releaseYear || 0)
      );
    return filtered.slice(0, 8);
  };

  const syncTop3IdsToCuration = async (nextSlots: Record<1 | 2 | 3, ContentItem | undefined>) => {
    const ids = [nextSlots[1]?.id || '', nextSlots[2]?.id || '', nextSlots[3]?.id || ''].filter(Boolean);
    setTop3Ids(ids);
    try {
      await api.admin.saveHomeCuration({ trendingTop3Ids: ids });
    } catch {
      // Non-fatal: content.trending_position is already persisted
    }
    window.dispatchEvent(new Event('flopshow_home_curation_updated'));
  };

  const handleAssignSlot = async (slot: 1 | 2 | 3, item: ContentItem) => {
    try {
      setSavingSlot(slot);
      await api.admin.setTrending(item.id, slot);
      const nextSlots = { ...resolvedSlots, [slot]: item };
      await syncTop3IdsToCuration(nextSlots);
      await refreshCatalog();
      setSlotQueries((prev) => ({ ...prev, [slot]: '' }));
      setOpenPickerSlot(null);
      showToast(`"${item.title}" assigned to Trending #${slot}!`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Failed to update Trending #${slot}.`;
      showToast(msg, 'error');
    } finally {
      setSavingSlot(null);
    }
  };

  const handleClearSlot = async (slot: 1 | 2 | 3) => {
    const currentItem = resolvedSlots[slot];
    if (!currentItem) return;
    try {
      setSavingSlot(slot);
      await api.admin.setTrending(currentItem.id, null);
      const nextSlots = { ...resolvedSlots, [slot]: undefined };
      await syncTop3IdsToCuration(nextSlots);
      await refreshCatalog();
      showToast(`Cleared Trending #${slot}.`, 'info');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Failed to clear Trending #${slot}.`;
      showToast(msg, 'error');
    } finally {
      setSavingSlot(null);
    }
  };

  const handleToggleAutoRotate = async () => {
    const next = !autoRotate24h;
    setAutoRotate24h(next);
    try {
      const res = await api.admin.saveHomeCuration({ trendingTop3AutoRotate24h: next });
      setAutoRotate24h(Boolean(res?.curation?.trendingTop3AutoRotate24h ?? next));
      if (res?.curation?.trendingTop3LastRotatedAt) {
        setLastRotatedAt(res.curation.trendingTop3LastRotatedAt);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        next
          ? '24-Hour IMDb Top 3 auto-rotation enabled! Rankings rotate automatically every 24h.'
          : '24-Hour auto-rotation disabled (manual #1/#2/#3 pins locked).',
        'success'
      );
    } catch (err: unknown) {
      setAutoRotate24h(!next);
      showToast(err instanceof Error ? err.message : 'Failed to toggle 24h auto-rotation.', 'error');
    }
  };

  const handleRotateNow = async () => {
    try {
      setRotating(true);
      const res = await api.admin.rotateTrendingTop3(autoRotate24h);
      if (res?.curation?.trendingTop3Ids) {
        setTop3Ids(res.curation.trendingTop3Ids);
      }
      if (res?.curation?.trendingTop3LastRotatedAt) {
        setLastRotatedAt(res.curation.trendingTop3LastRotatedAt);
      }
      await Promise.all([loadConfig(), refreshCatalog()]);
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast('Trending #1, #2, #3 rotated using top modern IMDb titles!', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to rotate Trending Top 3.', 'error');
    } finally {
      setRotating(false);
    }
  };

  return (
    <div style={{ padding: '28px 24px', maxWidth: '1080px', margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <TrendingUp size={24} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
              Trending #1 / #2 / #3 Spotlight
            </h1>
          </div>
          <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: 0 }}>
            Select the top 3 spotlight titles shown at the front of the Home Trending rail with Trending #1, #2, and #3 badges, or automate rotation every 24 hours.
          </p>
        </div>

        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('admin-home-curation')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#E5E7EB',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <SlidersHorizontal size={14} />
            <span>All Home Rows &amp; Shuffle</span>
          </button>
        )}
      </div>

      {/* 24-Hour Auto-Rotation Control Card */}
      <div
        style={{
          padding: '20px 22px',
          borderRadius: '16px',
          backgroundColor: autoRotate24h ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-surface, #12121A)',
          border: autoRotate24h ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <Sparkles size={16} style={{ color: autoRotate24h ? '#34D399' : '#F5C518' }} />
            <span style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF' }}>
              24-Hour Auto-Rotation (Modern IMDb Top Rated Pool)
            </span>
          </div>
          <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: 0 }}>
            {autoRotate24h
              ? 'Active: Backend automatically ranks 3 distinct modern (2016+) top-rated titles into #1, #2, and #3 every 24 hours.'
              : 'Manual Mode: Slots #1, #2, and #3 stay locked to your chosen titles until you edit them or rotate manually.'}
            {lastRotatedAt ? ` • Last rotated: ${new Date(lastRotatedAt).toLocaleString()}` : ''}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleToggleAutoRotate}
            disabled={loadingConfig}
            style={{
              padding: '10px 16px',
              borderRadius: '999px',
              border: autoRotate24h ? '1px solid rgba(16, 185, 129, 0.7)' : '1px solid rgba(255, 255, 255, 0.18)',
              backgroundColor: autoRotate24h ? 'rgba(16, 185, 129, 0.22)' : 'rgba(255, 255, 255, 0.06)',
              color: autoRotate24h ? '#34D399' : '#E5E7EB',
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {autoRotate24h ? '24H Auto-Rotate: ON' : '24H Auto-Rotate: OFF'}
          </button>

          <button
            type="button"
            onClick={handleRotateNow}
            disabled={rotating}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '10px 16px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              color: '#0E0E12',
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {rotating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            <span>Rotate Top 3 Now</span>
          </button>
        </div>
      </div>

      {/* 3 Dedicated Spotlight Slot Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '18px' }}>
        {SLOT_META.map(({ slot, title, badgeColor, subtitle }) => {
          const activeItem = resolvedSlots[slot];
          const isBusy = savingSlot === slot;
          const isPickerOpen = openPickerSlot === slot;
          const matches = isPickerOpen ? buildMatchesForSlot(slot) : [];

          return (
            <div
              key={slot}
              style={{
                backgroundColor: 'var(--bg-surface, #12121A)',
                borderRadius: '16px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                position: 'relative',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      backgroundColor: badgeColor,
                      color: '#0E0E12',
                      fontSize: '12px',
                      fontWeight: 900,
                      letterSpacing: '0.03em',
                    }}
                  >
                    #{slot}
                  </span>
                  <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>{title}</h2>
                </div>
                {activeItem && (
                  <button
                    type="button"
                    onClick={() => handleClearSlot(slot)}
                    disabled={isBusy}
                    title={`Clear Trending #${slot}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 9px',
                      borderRadius: '7px',
                      backgroundColor: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#F87171',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <X size={12} />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              <p style={{ fontSize: '12px', color: '#9CA3AF', margin: 0 }}>{subtitle}</p>

              {/* Current Selected Card Preview */}
              {activeItem ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <img
                    src={activeItem.posterUrl || activeItem.backdropUrl}
                    alt={activeItem.title}
                    style={{
                      width: '52px',
                      height: '74px',
                      objectFit: 'cover',
                      borderRadius: '8px',
                      flexShrink: 0,
                      backgroundColor: '#1E1E2A',
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: '14px',
                        fontWeight: 800,
                        color: '#FFFFFF',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeItem.title}
                    </div>
                    <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span>{activeItem.type === 'series' ? 'Web Series' : 'Movie'}</span>
                      {activeItem.releaseYear ? <span>• {activeItem.releaseYear}</span> : null}
                      {typeof activeItem.rating === 'number' && activeItem.rating > 0 ? (
                        <span style={{ color: '#F5C518', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <Star size={11} fill="#F5C518" />
                          {activeItem.rating.toFixed(1)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '16px',
                    borderRadius: '12px',
                    border: '1px dashed rgba(255, 255, 255, 0.16)',
                    textAlign: 'center',
                    color: '#9CA3AF',
                    fontSize: '12.5px',
                  }}
                >
                  No title pinned to #{slot}. Search below or click Rotate Top 3 Now.
                </div>
              )}

              {/* Compact Search Picker */}
              <div style={{ position: 'relative' }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: '11px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: '#9CA3AF',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    value={slotQueries[slot] || ''}
                    onFocus={() => setOpenPickerSlot(slot)}
                    onChange={(e) => {
                      setSlotQueries((prev) => ({ ...prev, [slot]: e.target.value }));
                      setOpenPickerSlot(slot);
                    }}
                    placeholder={`Search title to set as #${slot}...`}
                    style={{
                      width: '100%',
                      padding: '10px 32px 10px 32px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: isPickerOpen ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.12)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                  {isPickerOpen && (
                    <button
                      type="button"
                      onClick={() => setOpenPickerSlot(null)}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        color: '#9CA3AF',
                        cursor: 'pointer',
                        padding: '4px',
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {isPickerOpen && (
                  <div
                    style={{
                      marginTop: '6px',
                      borderRadius: '10px',
                      backgroundColor: '#181824',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      maxHeight: '240px',
                      overflowY: 'auto',
                      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.65)',
                    }}
                  >
                    {matches.length === 0 ? (
                      <div style={{ padding: '12px', fontSize: '12.5px', color: '#9CA3AF', textAlign: 'center' }}>
                        No matching titles found.
                      </div>
                    ) : (
                      matches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAssignSlot(slot, m)}
                          style={{
                            width: '100%',
                            padding: '9px 11px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            background: 'transparent',
                            border: 'none',
                            borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <img
                            src={m.posterUrl || m.backdropUrl}
                            alt={m.title}
                            style={{ width: '28px', height: '40px', objectFit: 'cover', borderRadius: '4px', flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '12.5px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {m.title}
                            </div>
                            <div style={{ fontSize: '11px', color: '#9CA3AF' }}>
                              {m.releaseYear || '—'} • {m.type === 'series' ? 'Series' : 'Movie'}
                              {typeof m.rating === 'number' && m.rating > 0 ? ` • ★ ${m.rating.toFixed(1)}` : ''}
                            </div>
                          </div>
                          {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Crown size={13} style={{ color: badgeColor, flexShrink: 0 }} />}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
