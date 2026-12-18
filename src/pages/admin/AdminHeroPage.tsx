import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import { ContentItem } from '../../types/content';
import { useApp } from '../../context/AppContext';
import {
  Crown,
  Search,
  Check,
  XCircle,
  Film,
  Tv,
  Loader2,
  Sparkles,
  ArrowLeft,
  AlertCircle,
  Layers,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
} from 'lucide-react';

interface AdminHeroPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
}

export const AdminHeroPage: React.FC<AdminHeroPageProps> = ({ onNavigateTab }) => {
  const { showToast, refreshCatalog } = useApp();
  const [currentHero, setCurrentHero] = useState<ContentItem | null>(null);
  const [catalog, setCatalog] = useState<ContentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  // Hero Carousel multi-selection IDs persisted in localStorage
  const [carouselIds, setCarouselIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('flopshow_hero_carousel_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [heroAutoRotate24h, setHeroAutoRotate24h] = useState(true);
  const [heroShuffleMode, setHeroShuffleMode] = useState<'imdb_top_100' | 'random'>('imdb_top_100');
  const [heroLastRotatedAt, setHeroLastRotatedAt] = useState<string | null>(null);
  const [heroRotationIstDate, setHeroRotationIstDate] = useState<string | null>(null);
  const [heroShufflingMode, setHeroShufflingMode] = useState<'imdb_top_100' | 'random' | null>(null);
  const [heroBannerRotationFlags, setHeroBannerRotationFlags] = useState<Record<string, boolean>>({});

  const isBannerRotationActive = (id: string): boolean => heroBannerRotationFlags[id] !== false;

  const handleToggleBanner24hRotation = async (id: string, title?: string) => {
    const nextEnabled = !isBannerRotationActive(id);
    const updatedFlags = { ...heroBannerRotationFlags, [id]: nextEnabled };
    setHeroBannerRotationFlags(updatedFlags);
    try {
      await api.admin.saveHomeCuration({
        heroBannerRotationFlags: { [id]: nextEnabled },
      });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        nextEnabled
          ? `24h Auto-Rotation ACTIVE for ${title || 'banner'}`
          : `24h Auto-Rotation DISABLED for ${title || 'banner'} (excluded from daily rotation)`,
        'info'
      );
    } catch (err: any) {
      setHeroBannerRotationFlags(heroBannerRotationFlags);
      showToast(err?.message || 'Failed to update per-banner rotation setting.', 'error');
    }
  };

  const liveIstDateKey = useMemo(() => {
    return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  }, []);

  useEffect(() => {
    api.admin
      .getHomeCuration()
      .then((res) => {
        if (res?.curation) {
          setHeroAutoRotate24h(res.curation.heroAutoRotate24h !== false);
          setHeroShuffleMode(res.curation.heroShuffleMode === 'random' ? 'random' : 'imdb_top_100');
          setHeroLastRotatedAt(res.curation.heroLastRotatedAt || null);
          setHeroRotationIstDate(res.curation.heroRotationIstDate || null);
          if (res.curation.heroBannerRotationFlags && typeof res.curation.heroBannerRotationFlags === 'object') {
            setHeroBannerRotationFlags(res.curation.heroBannerRotationFlags);
          }
          const dbPins = (res.curation.heroCarouselIds ?? res.curation.rows?.hero?.pinnedIds ?? []).slice(0, 6);
          setCarouselIds(dbPins);
          try {
            localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify(dbPins));
          } catch (_) { }
        }
      })
      .catch(() => { });
  }, []);

  const persistHeroPinsToBackend = async (ids: string[]) => {
    const cleanIds = ids.slice(0, 6);
    try {
      await api.admin.saveHomeCuration({
        heroCarouselIds: cleanIds,
        rows: {
          hero: {
            key: 'hero',
            label: 'Hero Banner',
            pinnedIds: cleanIds,
            shuffleSeed: 0,
            updatedAt: new Date().toISOString(),
          },
        },
      });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      window.dispatchEvent(new Event('flopshow_hero_updated'));
    } catch (_) { }
  };

  const handleToggleHeroAutoRotate24h = async () => {
    const next = !heroAutoRotate24h;
    setHeroAutoRotate24h(next);
    try {
      const res = await api.admin.saveHomeCuration({
        heroAutoRotate24h: next,
        heroShuffleMode,
      });
      setHeroAutoRotate24h(Boolean(res?.curation?.heroAutoRotate24h ?? next));
      setHeroLastRotatedAt(res?.curation?.heroLastRotatedAt || heroLastRotatedAt);
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(next ? '24-Hour Hero Auto-Rotation ON' : '24-Hour Hero Auto-Rotation OFF', 'success');
    } catch (err: any) {
      setHeroAutoRotate24h(!next);
      showToast(err?.message || 'Failed to update 24h auto-rotation', 'error');
    }
  };

  const handleSetHeroShuffleMode = async (mode: 'imdb_top_100' | 'random') => {
    setHeroShuffleMode(mode);
    try {
      await api.admin.saveHomeCuration({
        heroShuffleMode: mode,
        heroAutoRotate24h,
      });
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      showToast(
        mode === 'imdb_top_100'
          ? 'Auto-rotation pool set to IMDb Top 100 Best Movies & Series'
          : 'Auto-rotation pool set to Random Catalog Shuffle',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to update shuffle mode', 'error');
    }
  };

  const applyRotationResponse = (res: { hero?: ContentItem | null; curation?: any }, modeUsed: 'imdb_top_100' | 'random') => {
    const cur = res?.curation;
    const nextIds = (cur?.heroCarouselIds ?? cur?.rows?.hero?.pinnedIds ?? []).slice(0, 5);
    const mainHeroId = cur?.mainHeroId || res?.hero?.id || null;
    if (res?.hero) {
      setCurrentHero(res.hero);
    } else if (mainHeroId) {
      const matched = catalog.find(c => c.id === mainHeroId);
      if (matched) setCurrentHero(matched);
    }
    if (mainHeroId) {
      setCatalog(prev => prev.map(c => ({ ...c, isHero: c.id === mainHeroId })));
    }
    setCarouselIds(nextIds);
    setHeroShuffleMode(modeUsed);
    if (cur?.heroLastRotatedAt) setHeroLastRotatedAt(cur.heroLastRotatedAt);
    if (cur?.heroRotationIstDate) setHeroRotationIstDate(cur.heroRotationIstDate);
    try {
      localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify(nextIds));
      window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: nextIds }));
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      window.dispatchEvent(new Event('flopshow_hero_updated'));
      window.dispatchEvent(new Event('storage'));
    } catch (_) { }
    void refreshCatalog();
  };

  const handleShuffleHeroPoolNow = async (mode: 'imdb_top_100' | 'random') => {
    setHeroShufflingMode(mode);
    try {
      const res = await api.admin.rotateHeroNow(mode, heroAutoRotate24h);
      applyRotationResponse(res, mode);
      showToast(
        mode === 'imdb_top_100'
          ? 'Rotated Hero to 3 IMDb Top Movies + 3 IMDb Top Series!'
          : 'Randomly rotated Hero to 3 Movies + 3 Series!',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to rotate Hero banners', 'error');
    } finally {
      setHeroShufflingMode(null);
    }
  };

  const handleToggleCarousel = (item: ContentItem) => {
    setCarouselIds(prev => {
      let next: string[];
      if (prev.includes(item.id)) {
        next = prev.filter(id => id !== item.id);
        showToast(`Removed "${item.title}" from Hero Carousel`, 'info');
      } else if (prev.length >= 6) {
        showToast('Hero Carousel is strictly limited to 6 posters. Remove one first.', 'error');
        return prev;
      } else {
        next = [...prev, item.id].slice(0, 6);
        showToast(`Added "${item.title}" to Hero Carousel (${next.length}/6)`, 'success');
      }
      try {
        localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: next }));
        window.dispatchEvent(new Event('storage'));
      } catch (_) { }
      void persistHeroPinsToBackend(next);
      return next;
    });
  };

  const handleClearCarousel = () => {
    setCarouselIds([]);
    try {
      localStorage.removeItem('flopshow_hero_carousel_ids');
      window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: [] }));
      window.dispatchEvent(new Event('storage'));
    } catch (_) { }
    void persistHeroPinsToBackend([]);
    showToast('Cleared all titles from Hero Carousel (Discover falls back to default featured items)', 'info');
  };

  const handleReorderCarousel = (index: number, direction: 'left' | 'right') => {
    setCarouselIds(prev => {
      const target = direction === 'left' ? index - 1 : index + 1;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[index];
      copy[index] = copy[target];
      copy[target] = tmp;
      try {
        localStorage.setItem('flopshow_hero_carousel_ids', JSON.stringify(copy));
        window.dispatchEvent(new CustomEvent('flopshow_hero_carousel_updated', { detail: copy }));
        window.dispatchEvent(new Event('storage'));
      } catch (_) { }
      void persistHeroPinsToBackend(copy);
      return copy;
    });
  };

  // Search and filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');

  const loadData = async () => {
    try {
      setLoading(true);
      const [heroData, contentData] = await Promise.all([
        api.admin.getHero(),
        api.admin.listContent({ status: 'PUBLISHED', limit: 1000, all: true })
      ]);
      setCurrentHero(heroData);
      setCatalog(contentData || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load Hero or catalog data.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Filter catalog titles
  const filteredCatalog = useMemo(() => {
    return catalog.filter(item => {
      const matchesType =
        typeFilter === 'ALL' ||
        (typeFilter === 'MOVIE' && item.type === 'movie') ||
        (typeFilter === 'SERIES' && item.type === 'series');

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        (item.director && item.director.toLowerCase().includes(q)) ||
        (item.genres && item.genres.some(g => g.toLowerCase().includes(q))) ||
        (item.categoryLabel && item.categoryLabel.toLowerCase().includes(q));

      return matchesType && matchesSearch;
    });
  }, [catalog, typeFilter, searchQuery]);

  // Handle setting a new Main Hero
  const handleSetHero = async (item: ContentItem) => {
    try {
      setUpdatingId(item.id);
      const res = await api.admin.setHero(item.id);
      if (res.success) {
        setCurrentHero(res.hero || item);
        showToast(`"${item.title}" is now designated as Main Hero!`, 'success');
        refreshCatalog();
        window.dispatchEvent(new Event('flopshow_hero_updated'));
        window.dispatchEvent(new Event('flopshow_home_curation_updated'));
        // Update catalog local state so isHero flags match
        setCatalog(prev =>
          prev.map(c => ({
            ...c,
            isHero: c.id === item.id
          }))
        );
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to update Main Hero.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  // Handle clearing current Main Hero
  const handleClearHero = async () => {
    try {
      setIsClearing(true);
      const res = await api.admin.setHero(null);
      if (res.success) {
        setCurrentHero(null);
        showToast('Main Hero removed. No title is currently active as Main Hero.', 'info');
        refreshCatalog();
        window.dispatchEvent(new Event('flopshow_hero_updated'));
        window.dispatchEvent(new Event('flopshow_home_curation_updated'));
        setCatalog(prev =>
          prev.map(c => ({
            ...c,
            isHero: false
          }))
        );
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to clear Main Hero.', 'error');
    } finally {
      setIsClearing(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: '12px', color: '#9CA3AF' }}>
        <Loader2 className="animate-spin" size={28} style={{ color: 'var(--brand-gold, #F5C518)' }} />
        <span>Loading Main Hero configuration...</span>
      </div>
    );
  }

  return (
    <div style={{ padding: '32px 24px', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '28px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <button
            onClick={() => onNavigateTab('admin-content')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'transparent',
              border: 'none',
              color: '#9CA3AF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              marginBottom: '10px'
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Content Catalog</span>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--brand-gold, #F5C518)'
              }}
            >
              <Crown size={24} />
            </div>
            <div>
              <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em', margin: 0 }}>
                Main Hero Control
              </h1>
              <p style={{ fontSize: '14px', color: '#9CA3AF', margin: '4px 0 0' }}>
                Designate the single premier title showcased on the Discover page Hero banner. Selecting a title replaces the previous Main Hero.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: Active Hero Showcase Card */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '18px',
          border: currentHero ? '1px solid rgba(245, 197, 24, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
          padding: '24px',
          marginBottom: '36px',
          position: 'relative',
          overflow: 'hidden',
          boxShadow: currentHero ? '0 12px 36px rgba(0, 0, 0, 0.5)' : 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={18} color="var(--brand-gold, #F5C518)" />
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '0.04em', textTransform: 'uppercase', margin: 0 }}>
              Current Active Main Hero
            </h2>
          </div>
          {currentHero && (
            <button
              onClick={handleClearHero}
              disabled={isClearing}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#F87171',
                fontSize: '13px',
                fontWeight: 700,
                cursor: isClearing ? 'not-allowed' : 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {isClearing ? <Loader2 size={15} className="animate-spin" /> : <XCircle size={15} />}
              <span>Clear / Remove Main Hero</span>
            </button>
          )}
        </div>

        {currentHero ? (
          <div
            style={{
              display: 'flex',
              gap: '24px',
              flexWrap: 'wrap',
              alignItems: 'center',
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
              borderRadius: '14px',
              padding: '20px',
              border: '1px solid rgba(255, 255, 255, 0.06)'
            }}
          >
            {/* Poster Thumbnail */}
            <div
              style={{
                width: '110px',
                height: '160px',
                borderRadius: '10px',
                overflow: 'hidden',
                backgroundColor: '#1E1E2A',
                flexShrink: 0,
                boxShadow: '0 8px 20px rgba(0,0,0,0.6)'
              }}
            >
              <img
                src={currentHero.posterUrl || currentHero.backdropUrl}
                alt={currentHero.title}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = 'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=300&q=80';
                }}
              />
            </div>

            {/* Title & Metadata */}
            <div style={{ flex: 1, minWidth: '260px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(245, 197, 24, 0.2)',
                    color: 'var(--brand-gold, #F5C518)',
                    border: '1px solid var(--brand-gold, #F5C518)'
                  }}
                >
                  <Crown size={12} />
                  <span>★ ACTIVE MAIN HERO</span>
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    color: '#E5E7EB',
                    textTransform: 'uppercase'
                  }}
                >
                  {currentHero.type === 'series' ? 'TV SERIES' : 'FEATURE FILM'}
                </span>
                <span style={{ fontSize: '13px', color: '#9CA3AF' }}>• {currentHero.releaseYear}</span>
                {currentHero.rating > 0 && (
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--brand-gold, #F5C518)' }}>
                    ★ {currentHero.rating}
                  </span>
                )}
              </div>

              <h3 style={{ fontSize: '22px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 8px', letterSpacing: '-0.01em' }}>
                {currentHero.title}
              </h3>

              {currentHero.tagline && (
                <p style={{ fontSize: '14px', fontStyle: 'italic', color: '#D1D5DB', margin: '0 0 8px' }}>
                  "{currentHero.tagline}"
                </p>
              )}

              <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 12px', lineHeight: 1.5, maxWidth: '750px' }}>
                {currentHero.description}
              </p>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {currentHero.genres?.map(genre => (
                  <span
                    key={genre}
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '3px 8px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      color: '#9CA3AF',
                      border: '1px solid rgba(255, 255, 255, 0.08)'
                    }}
                  >
                    {genre}
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => void handleToggleBanner24hRotation(currentHero.id, currentHero.title)}
                  style={{
                    marginLeft: 'auto',
                    padding: '5px 11px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    backgroundColor: isBannerRotationActive(currentHero.id) ? 'rgba(16, 185, 129, 0.18)' : 'rgba(239, 68, 68, 0.16)',
                    border: isBannerRotationActive(currentHero.id) ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(239, 68, 68, 0.4)',
                    color: isBannerRotationActive(currentHero.id) ? '#34D399' : '#FCA5A5',
                  }}
                >
                  24h Rotation: {isBannerRotationActive(currentHero.id) ? 'ACTIVE' : 'DISABLED'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: '36px 20px',
              textAlign: 'center',
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
              borderRadius: '12px',
              border: '1px dashed rgba(255, 255, 255, 0.12)'
            }}
          >
            <AlertCircle size={32} style={{ color: '#6B7280', margin: '0 auto 12px' }} />
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF', margin: '0 0 6px' }}>
              No Active Main Hero
            </h3>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0, maxWidth: '500px', marginLeft: 'auto', marginRight: 'auto' }}>
              The Discover page premiere Hero banner is currently hidden. Select any published movie or series below to designate it as the Main Hero.
            </p>
          </div>
        )}
      </div>

      {/* SECTION 1B: Multi-Slide Hero Carousel Configuration */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '18px',
          border: carouselIds.length > 0 ? '1px solid rgba(99, 102, 241, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
          padding: '24px',
          marginBottom: '36px',
          position: 'relative'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={18} color="#818CF8" />
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '0.04em', textTransform: 'uppercase', margin: 0 }}>
              Hero Carousel Rotation ({Math.min(carouselIds.length, 6)}/6 titles selected)
            </h2>
            <span style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '12px', backgroundColor: 'rgba(99, 102, 241, 0.2)', color: '#A5B4FC', fontWeight: 600 }}>
              5s Auto-Rotation
            </span>
            <span style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '12px', backgroundColor: carouselIds.length > 0 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 197, 24, 0.2)', color: carouselIds.length > 0 ? '#34D399' : 'var(--brand-gold, #F5C518)', fontWeight: 700 }}>
              {carouselIds.length > 0 ? '★ Live: Exclusive Admin Picks' : '★ Live: Default Featured Fallback'}
            </span>
          </div>
          {carouselIds.length > 0 && (
            <button
              onClick={handleClearCarousel}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                color: '#F87171',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <Trash2 size={14} />
              <span>Clear Carousel</span>
            </button>
          )}
        </div>

        <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '0 0 14px', lineHeight: 1.5 }}>
          {carouselIds.length > 0
            ? `Only these ${Math.min(carouselIds.length, 6)}/6 selected titles are rendered in the homepage Hero Banner carousel. Reorder slides using the arrows below or remove titles to update.`
            : 'No titles explicitly selected. The homepage Hero Banner displays up to 6 posters automatically. Click "+ Carousel" below or use Auto-Rotation & Shuffle above.'}
        </p>

        {/* Daily 12:00 AM IST Hero Rotation Status Card (3 IMDb Top Movies + 3 IMDb Top Web Series = 6 Slides) */}
        <div
          style={{
            marginBottom: '18px',
            padding: '16px',
            borderRadius: '12px',
            backgroundColor: 'rgba(245, 197, 24, 0.06)',
            border: '1px solid rgba(245, 197, 24, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#F5C518', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <Clock size={15} />
                <span>Daily 12:00 AM IST Hero Rotation (3 IMDb Top Movies + 3 IMDb Top Series)</span>
              </div>
              <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '3px' }}>
                Active IST Date: <strong style={{ color: '#FFFFFF' }}>{heroRotationIstDate || liveIstDateKey}</strong> (Asia/Kolkata)
                {heroLastRotatedAt ? ` • Last rotated: ${new Date(heroLastRotatedAt).toLocaleString()}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleToggleHeroAutoRotate24h}
                style={{
                  padding: '7px 14px',
                  borderRadius: '999px',
                  backgroundColor: heroAutoRotate24h ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                  border: heroAutoRotate24h ? '1px solid rgba(16, 185, 129, 0.6)' : '1px solid rgba(255, 255, 255, 0.16)',
                  color: heroAutoRotate24h ? '#34D399' : '#D1D5DB',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {heroAutoRotate24h ? '12:00 AM IST Auto-Rotate: ON' : '12:00 AM IST Auto-Rotate: OFF'}
              </button>
              <button
                type="button"
                onClick={() => handleShuffleHeroPoolNow(heroShuffleMode)}
                disabled={heroShufflingMode !== null}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '9px',
                  backgroundColor: '#F5C518',
                  color: '#0E0E12',
                  fontSize: '12px',
                  fontWeight: 900,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {heroShufflingMode !== null ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                <span>{heroShufflingMode !== null ? 'Rotating...' : 'Rotate Hero Now'}</span>
              </button>
            </div>
          </div>

          {/* Live 6-Slide Composition Preview (3 Movies + 3 Series) */}
          {(() => {
            const combinedIds = Array.from(
              new Set([currentHero?.id || '', ...carouselIds].filter(Boolean))
            ).slice(0, 6);
            const resolvedSlides = combinedIds
              .map(id => (currentHero?.id === id ? currentHero : catalog.find(c => c.id === id)))
              .filter((item): item is ContentItem => Boolean(item));
            const movieCount = resolvedSlides.filter(s => s.type === 'movie').length;
            const seriesCount = resolvedSlides.filter(s => s.type === 'series').length;
            if (resolvedSlides.length === 0) return null;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#D1D5DB' }}>
                  Live 6-Slide Mix: <span style={{ color: '#F5C518' }}>{movieCount} Movies</span> + <span style={{ color: '#60A5FA' }}>{seriesCount} Web Series</span> (Identical across Web &amp; Android App)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '8px' }}>
                  {resolvedSlides.map((slide, sIdx) => (
                    <div
                      key={slide.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '7px 9px',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(0, 0, 0, 0.32)',
                        border: sIdx === 0 ? '1px solid rgba(245, 197, 24, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 900,
                          color: sIdx === 0 ? '#0E0E12' : '#F5C518',
                          backgroundColor: sIdx === 0 ? '#F5C518' : 'rgba(245, 197, 24, 0.14)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          flexShrink: 0,
                        }}
                      >
                        #{sIdx + 1}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {slide.title}
                        </div>
                        <div style={{ fontSize: '10.5px', color: slide.type === 'series' ? '#93C5FD' : '#FDE68A' }}>
                          {slide.type === 'series' ? 'SERIES' : 'MOVIE'} • ★ {typeof slide.rating === 'number' ? slide.rating.toFixed(1) : '—'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#9CA3AF' }}>Daily Pool:</span>
            <button
              type="button"
              onClick={() => handleSetHeroShuffleMode('imdb_top_100')}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: heroShuffleMode === 'imdb_top_100' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                border: heroShuffleMode === 'imdb_top_100' ? '1px solid rgba(245, 197, 24, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                color: heroShuffleMode === 'imdb_top_100' ? '#F5C518' : '#D1D5DB',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ★ IMDb Top 100 (3 Movies + 3 Series)
            </button>
            <button
              type="button"
              onClick={() => handleSetHeroShuffleMode('random')}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: heroShuffleMode === 'random' ? 'rgba(59, 130, 246, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                border: heroShuffleMode === 'random' ? '1px solid rgba(59, 130, 246, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                color: heroShuffleMode === 'random' ? '#93C5FD' : '#D1D5DB',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ⇄ Random Pool (3 Movies + 3 Series)
            </button>
          </div>
        </div>

        {carouselIds.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '14px' }}>
            {carouselIds.slice(0, 6).map((id, idx) => {
              const item = catalog.find(c => c.id === id);
              if (!item) return null;
              return (
                <div
                  key={id}
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.04)',
                    borderRadius: '10px',
                    padding: '10px',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ position: 'relative', width: '100%', height: '110px', borderRadius: '6px', overflow: 'hidden' }}>
                    <img
                      src={item.backdropUrl || item.posterUrl}
                      alt={item.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = 'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=300&q=80';
                      }}
                    />
                    <span style={{ position: 'absolute', top: '4px', left: '4px', backgroundColor: 'rgba(0,0,0,0.75)', color: '#FFF', fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px' }}>
                      Slide #{idx + 1}
                    </span>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: '11px', color: '#9CA3AF', marginBottom: '6px' }}>
                      {item.releaseYear} • {item.type}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleBanner24hRotation(item.id, item.title)}
                      style={{
                        width: '100%',
                        padding: '4px 8px',
                        borderRadius: '6px',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        backgroundColor: isBannerRotationActive(item.id) ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.14)',
                        border: isBannerRotationActive(item.id) ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(239, 68, 68, 0.35)',
                        color: isBannerRotationActive(item.id) ? '#34D399' : '#FCA5A5',
                      }}
                    >
                      24h Rotation: {isBannerRotationActive(item.id) ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={() => handleReorderCarousel(idx, 'left')}
                        disabled={idx === 0}
                        style={{
                          padding: '4px 6px',
                          borderRadius: '4px',
                          backgroundColor: idx === 0 ? 'rgba(255, 255, 255, 0.02)' : 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          color: idx === 0 ? '#4B5563' : '#FFFFFF',
                          fontSize: '11px',
                          cursor: idx === 0 ? 'not-allowed' : 'pointer'
                        }}
                        title="Move slide earlier"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorderCarousel(idx, 'right')}
                        disabled={idx === carouselIds.length - 1}
                        style={{
                          padding: '4px 6px',
                          borderRadius: '4px',
                          backgroundColor: idx === carouselIds.length - 1 ? 'rgba(255, 255, 255, 0.02)' : 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          color: idx === carouselIds.length - 1 ? '#4B5563' : '#FFFFFF',
                          fontSize: '11px',
                          cursor: idx === carouselIds.length - 1 ? 'not-allowed' : 'pointer'
                        }}
                        title="Move slide later"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleCarousel(item)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(239, 68, 68, 0.1)',
                        border: '1px solid rgba(239, 68, 68, 0.2)',
                        color: '#F87171',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
            No specific titles selected for the carousel yet. Use "+ Carousel" on any title in the catalog table below to add it to the multi-slide Hero banner. Discover page will automatically rotate between them every 5s.
          </p>
        )}
      </div>

      {/* SECTION 2: Select Title from Published Catalog */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0, letterSpacing: '-0.01em' }}>
              Select Title from Published Catalog
            </h2>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
              Showing {filteredCatalog.length} of {catalog.length >= 300 ? '300+' : `${catalog.length}`} titles
              {catalog.length > 0 && (
                <span style={{ marginLeft: '6px', color: '#6B7280', fontSize: '12px' }}>
                  ({catalog.length} total catalog titles loaded)
                </span>
              )}
            </p>
          </div>

          {/* Search & Type Filters */}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Type selector */}
            <div style={{ display: 'flex', backgroundColor: 'rgba(255, 255, 255, 0.05)', borderRadius: '8px', padding: '2px', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
              <button
                type="button"
                onClick={() => setTypeFilter('ALL')}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: typeFilter === 'ALL' ? 'var(--brand-gold, #F5C518)' : 'transparent',
                  color: typeFilter === 'ALL' ? '#000000' : '#9CA3AF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter('MOVIE')}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: typeFilter === 'MOVIE' ? 'var(--brand-gold, #F5C518)' : 'transparent',
                  color: typeFilter === 'MOVIE' ? '#000000' : '#9CA3AF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Movies
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter('SERIES')}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: typeFilter === 'SERIES' ? 'var(--brand-gold, #F5C518)' : 'transparent',
                  color: typeFilter === 'SERIES' ? '#000000' : '#9CA3AF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Series
              </button>
            </div>

            {/* Search Input */}
            <div style={{ position: 'relative', minWidth: '240px' }}>
              <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#6B7280' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search titles or genres..."
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 36px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  outline: 'none'
                }}
              />
            </div>
          </div>
        </div>

        {/* Catalog Table */}
        {filteredCatalog.length === 0 ? (
          <div
            style={{
              padding: '48px 20px',
              textAlign: 'center',
              backgroundColor: 'var(--bg-surface, #12121A)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              color: '#9CA3AF'
            }}
          >
            <p style={{ margin: 0, fontSize: '15px' }}>
              {catalog.length === 0
                ? 'No published movies or series found in database. Add titles via Quick Add / Content Editor first.'
                : 'No published titles match your search criteria.'}
            </p>
          </div>
        ) : (
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              overflow: 'hidden'
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.08)', backgroundColor: 'rgba(255, 255, 255, 0.02)' }}>
                  <th style={{ padding: '14px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                    Title & Media
                  </th>
                  <th style={{ padding: '14px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                    Type & Year
                  </th>
                  <th style={{ padding: '14px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                    Genres
                  </th>
                  <th style={{ padding: '14px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', textAlign: 'right' }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCatalog.map(item => {
                  const isHeroActive = currentHero?.id === item.id;
                  const isBeingUpdated = updatingId === item.id;

                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                        backgroundColor: isHeroActive ? 'rgba(245, 197, 24, 0.05)' : 'transparent',
                        transition: 'background-color 0.15s ease'
                      }}
                    >
                      {/* Title & Thumbnail */}
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                          <img
                            src={item.posterUrl || item.backdropUrl}
                            alt={item.title}
                            style={{
                              width: '42px',
                              height: '60px',
                              borderRadius: '6px',
                              objectFit: 'cover',
                              backgroundColor: '#1E1E2A',
                              flexShrink: 0
                            }}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = 'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=150&q=80';
                            }}
                          />
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF' }}>
                                {item.title}
                              </span>
                              {isHeroActive && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 800,
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: 'rgba(245, 197, 24, 0.2)',
                                    color: 'var(--brand-gold, #F5C518)',
                                    border: '1px solid var(--brand-gold, #F5C518)'
                                  }}
                                >
                                  ★ ACTIVE MAIN HERO
                                </span>
                              )}
                            </div>
                            {item.tagline && (
                              <div style={{ fontSize: '12px', color: '#9CA3AF', fontStyle: 'italic', marginTop: '2px' }}>
                                {item.tagline}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Type & Year */}
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: '#D1D5DB' }}>
                          {item.type === 'series' ? <Tv size={14} color="#60A5FA" /> : <Film size={14} color="#F59E0B" />}
                          <span style={{ textTransform: 'capitalize' }}>{item.type}</span>
                          <span style={{ color: '#6B7280' }}>•</span>
                          <span>{item.releaseYear}</span>
                        </div>
                      </td>

                      {/* Genres */}
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {(item.genres || []).slice(0, 3).map(g => (
                            <span
                              key={g}
                              style={{
                                fontSize: '11px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                                color: '#9CA3AF'
                              }}
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      </td>

                      {/* Action */}
                      <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                          {/* Per-Banner 24h Auto-Rotation Toggle */}
                          <button
                            type="button"
                            onClick={() => void handleToggleBanner24hRotation(item.id, item.title)}
                            title="Toggle participation in 24-hour auto-rotation"
                            style={{
                              padding: '8px 10px',
                              borderRadius: '8px',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              backgroundColor: isBannerRotationActive(item.id) ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                              border: isBannerRotationActive(item.id) ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(239, 68, 68, 0.35)',
                              color: isBannerRotationActive(item.id) ? '#34D399' : '#FCA5A5',
                            }}
                          >
                            {isBannerRotationActive(item.id) ? '24h: Active' : '24h: Disabled'}
                          </button>
                          {/* Carousel Toggle Button */}
                          <button
                            type="button"
                            onClick={() => handleToggleCarousel(item)}
                            title={carouselIds.includes(item.id) ? "Remove from Hero Carousel" : "Add to Hero Carousel"}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '8px 12px',
                              borderRadius: '8px',
                              backgroundColor: carouselIds.includes(item.id) ? 'rgba(99, 102, 241, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                              border: carouselIds.includes(item.id) ? '1px solid #818CF8' : '1px solid rgba(255, 255, 255, 0.1)',
                              color: carouselIds.includes(item.id) ? '#A5B4FC' : '#D1D5DB',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <Layers size={14} />
                            <span>{carouselIds.includes(item.id) ? 'In Carousel' : '+ Carousel'}</span>
                          </button>

                          {/* Main Hero Toggle */}
                          {isHeroActive ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '8px 14px',
                                borderRadius: '8px',
                                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                                border: '1px solid var(--brand-gold, #F5C518)',
                                color: 'var(--brand-gold, #F5C518)',
                                fontSize: '13px',
                                fontWeight: 700
                              }}
                            >
                              <Check size={16} />
                              <span>Main Hero</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetHero(item)}
                              disabled={isBeingUpdated}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '8px 14px',
                                borderRadius: '8px',
                                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                                border: '1px solid rgba(255, 255, 255, 0.15)',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 700,
                                cursor: isBeingUpdated ? 'not-allowed' : 'pointer',
                                transition: 'all 0.15s ease'
                              }}
                              onMouseEnter={e => {
                                if (!isBeingUpdated) {
                                  e.currentTarget.style.backgroundColor = 'var(--brand-gold, #F5C518)';
                                  e.currentTarget.style.color = '#000000';
                                  e.currentTarget.style.borderColor = 'var(--brand-gold, #F5C518)';
                                }
                              }}
                              onMouseLeave={e => {
                                if (!isBeingUpdated) {
                                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                                  e.currentTarget.style.color = '#FFFFFF';
                                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                                }
                              }}
                            >
                              {isBeingUpdated ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <Crown size={16} />
                              )}
                              <span>Set Main</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
