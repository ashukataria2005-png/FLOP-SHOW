import React, { useState, useEffect } from 'react';
import { api, API_BASE_URL } from '../../services/api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { ContentItem } from '../../types/content';
import { useApp } from '../../context/AppContext';
import { MediaPlayer, MediaPlayerSource } from '../../components/player/MediaPlayer';
import {
  Film,
  Tv,
  Plus,
  Search,
  Edit3,
  Trash2,
  TrendingUp,
  Loader2,
  Eye,
  EyeOff,
  Star,
  Play,
  ArrowUpDown,
  X,
  AlertTriangle,
  Sparkles,
  MoreVertical,
  Crown,
  Gift,
  Copy,
  Check,
  Database,
  RefreshCw
} from 'lucide-react';

interface AdminContentPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
  initialTypeFilter?: 'ALL' | 'MOVIE' | 'SERIES';
  initialTrendingFilter?: 'ALL' | 'TRENDING';
  initialViewMode?: 'catalog' | 'tmdb_directory';
}

export const AdminContentPage: React.FC<AdminContentPageProps> = ({
  onNavigateTab,
  initialTypeFilter = 'ALL',
  initialTrendingFilter = 'ALL',
  initialViewMode = 'catalog'
}) => {
  const { showToast, refreshCatalog } = useApp();
  const [contentList, setContentList] = useState<ContentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [genresList, setGenresList] = useState<Array<{ id: string; name: string; slug: string }>>([]);

  // View Mode: Catalog Table vs Dedicated TMDB ID Directory
  const [viewMode, setViewMode] = useState<'catalog' | 'tmdb_directory'>(initialViewMode);
  useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  // TMDB ID Directory & Bulk Sync States
  const [tmdbDirItems, setTmdbDirItems] = useState<Array<{
    id: string;
    title: string;
    slug: string;
    type: 'MOVIE' | 'SERIES';
    mediaType: 'movie' | 'tv';
    tmdbId: string | null;
    releaseYear: number;
    language: string;
    duration: string | null;
    status: string;
    seasonCount: number;
    episodeCount: number;
  }>>([]);
  const [tmdbDirLoading, setTmdbDirLoading] = useState(false);
  const [tmdbDirSearch, setTmdbDirSearch] = useState('');
  const [tmdbDirType, setTmdbDirType] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [tmdbDirFilter, setTmdbDirFilter] = useState<'ALL' | 'MISSING_TMDB'>('ALL');
  const [copiedTmdbKey, setCopiedTmdbKey] = useState<string | null>(null);
  const [isExpandingCatalog, setIsExpandingCatalog] = useState(false);
  const [isSyncingMetadata, setIsSyncingMetadata] = useState(false);

  // Split Tab & Server-Side Pagination State (Movies vs Web Series, 30 items/page)
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'MOVIE' | 'SERIES'>(
    initialTypeFilter === 'SERIES' ? 'SERIES' : 'MOVIE'
  );
  const [trendingFilter, setTrendingFilter] = useState<'ALL' | 'TRENDING'>(initialTrendingFilter);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const PAGE_LIMIT = 30;

  // 24/7 Enricher Worker Status
  const [enrichmentStatus, setEnrichmentStatus] = useState<{
    totalTitles: number;
    checkedCount: number;
    enrichedCount: number;
    failedCount: number;
    remainingCount: number;
    running: boolean;
    lastTitle: string | null;
  } | null>(null);
  const [runningEnrichTick, setRunningEnrichTick] = useState(false);

  // Customizable Import Catalog Modal State
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importType, setImportType] = useState<'MOVIE' | 'SERIES' | 'BOTH'>('BOTH');
  const [importCount, setImportCount] = useState<number>(50);
  const [importYearFrom, setImportYearFrom] = useState<number>(2022);
  const [importYearTo, setImportYearTo] = useState<number>(2026);
  const [importRegion, setImportRegion] = useState<'INDIAN' | 'HOLLYWOOD' | 'ALL'>('INDIAN');

  useEffect(() => {
    if (initialTypeFilter === 'SERIES') {
      setTypeFilter('SERIES');
      setCurrentPage(1);
    } else if (initialTypeFilter === 'MOVIE') {
      setTypeFilter('MOVIE');
      setCurrentPage(1);
    }
  }, [initialTypeFilter]);

  useEffect(() => {
    if (initialTrendingFilter) {
      setTrendingFilter(initialTrendingFilter);
    }
  }, [initialTrendingFilter]);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [featuredFilter, setFeaturedFilter] = useState<'ALL' | 'FEATURED'>('ALL');
  const [selectedGenre, setSelectedGenre] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'price_desc' | 'price_asc'>('newest');

  // Modal states
  const [selectedDeleteId, setSelectedDeleteId] = useState<string | null>(null);
  const [deleteItemTitle, setDeleteItemTitle] = useState<string>('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Preview Modal state
  const [previewItem, setPreviewItem] = useState<ContentItem | null>(null);
  const [activePreviewPlayer, setActivePreviewPlayer] = useState<MediaPlayerSource | null>(null);

  // 3-Dot Action Menu State
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);

  // Close 3-dot dropdown on window click or Escape key
  useEffect(() => {
    const handleClickOutside = () => setOpenActionMenuId(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenActionMenuId(null);
    };
    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Fetch paginated content from backend (strictly 30 rows per page, split Movies vs Web Series)
  const fetchContent = async (pageOverride?: number) => {
    const targetPage = pageOverride ?? currentPage;
    try {
      setLoading(true);
      const res = await api.admin.listContentPage({
        status: statusFilter === 'ALL' ? 'ALL' : statusFilter,
        type: typeFilter,
        genre: selectedGenre === 'ALL' ? undefined : selectedGenre,
        featured: featuredFilter === 'FEATURED' ? true : undefined,
        trending: trendingFilter === 'TRENDING' ? true : undefined,
        search: searchQuery.trim() || undefined,
        sortBy,
        page: targetPage,
        limit: PAGE_LIMIT,
      });
      setContentList(res.items);
      setTotalCount(res.totalCount);
      setTotalPages(res.totalPages);
      if (pageOverride !== undefined) setCurrentPage(pageOverride);
    } catch (err: any) {
      showToast(err.message || 'Failed to load catalog items.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchGenres = async () => {
    try {
      const res = await api.admin.getGenres();
      setGenresList(res.genres || []);
    } catch {
      // Keep empty if failed
    }
  };

  const fetchEnrichmentStatus = async () => {
    try {
      const res = await api.admin.getEnrichmentStatus();
      if (res?.status) setEnrichmentStatus(res.status);
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    fetchGenres();
    fetchEnrichmentStatus();
  }, []);

  useEffect(() => {
    fetchContent(1);
  }, [typeFilter, statusFilter, featuredFilter, trendingFilter, selectedGenre, sortBy]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchContent(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchTmdbDirectory = async () => {
    try {
      setTmdbDirLoading(true);
      const res = await api.admin.getTmdbDirectory({
        type: tmdbDirType === 'ALL' ? undefined : tmdbDirType,
        filter: tmdbDirFilter,
      });
      setTmdbDirItems(res.items || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load TMDB ID Directory.', 'error');
    } finally {
      setTmdbDirLoading(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'tmdb_directory') {
      fetchTmdbDirectory();
    }
  }, [viewMode, tmdbDirType, tmdbDirFilter]);

  const handleStartCustomImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isExpandingCatalog) return;
    setIsExpandingCatalog(true);
    try {
      const res = await api.admin.importCatalog({
        type: importType,
        count: Math.max(1, Math.min(500, Number(importCount) || 50)),
        yearFrom: Number(importYearFrom) || 2022,
        yearTo: Number(importYearTo) || 2026,
        region: importRegion,
      });
      showToast(
        `Imported +${res.addedCount} new titles (${res.moviesAdded} Movies, ${res.seriesAdded} Web Series). Total: ${res.afterCount}.`,
        'success'
      );
      setImportModalOpen(false);
      await Promise.all([
        fetchContent(1),
        fetchEnrichmentStatus(),
        refreshCatalog(),
        viewMode === 'tmdb_directory' ? fetchTmdbDirectory() : Promise.resolve(),
      ]);
    } catch (err: any) {
      showToast(err.message || 'Custom catalog import failed.', 'error');
    } finally {
      setIsExpandingCatalog(false);
    }
  };

  const handleEnrichOneNow = async () => {
    if (runningEnrichTick) return;
    setRunningEnrichTick(true);
    try {
      const res = await api.admin.runEnrichmentTick();
      if (res?.status) setEnrichmentStatus(res.status);
      showToast(
        res?.result?.processed
          ? `Enriched "${res.result.title}" (${res.result.status})`
          : `Worker status: ${res?.result?.status || 'idle'}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Enrichment tick failed', 'error');
    } finally {
      setRunningEnrichTick(false);
    }
  };

  const handleResetEnrichmentChecklist = async () => {
    try {
      const res = await api.admin.resetEnrichmentChecklist();
      if (res?.status) setEnrichmentStatus(res.status);
      showToast('Enrichment checklist reset cleanly.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Reset failed', 'error');
    }
  };

  const handleSyncTmdbMetadata = async () => {
    if (isSyncingMetadata) return;
    setIsSyncingMetadata(true);
    try {
      const res = await api.admin.syncTmdbMetadata({ onlyIncomplete: true });
      showToast(
        `Synced ${res.moviesUpdated} movies & ${res.seriesUpdated} series (${res.seasonsSynced} seasons, ${res.episodesSynced} episodes).`,
        'success'
      );
      await Promise.all([fetchContent(), refreshCatalog(), viewMode === 'tmdb_directory' ? fetchTmdbDirectory() : Promise.resolve()]);
    } catch (err: any) {
      showToast(err.message || 'TMDB metadata sync failed.', 'error');
    } finally {
      setIsSyncingMetadata(false);
    }
  };

  const handleCopyTmdbId = (rowId: string, tmdbId: string) => {
    navigator.clipboard?.writeText(tmdbId).catch(() => {});
    setCopiedTmdbKey(rowId);
    setTimeout(() => setCopiedTmdbKey(prev => (prev === rowId ? null : prev)), 1500);
  };

  const filteredTmdbDirItems = tmdbDirItems.filter(row => {
    const q = tmdbDirSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      row.title.toLowerCase().includes(q) ||
      row.slug.toLowerCase().includes(q) ||
      (row.tmdbId && row.tmdbId.toLowerCase().includes(q)) ||
      row.id.toLowerCase().includes(q)
    );
  });

  // Handle Quick Trending #1 Assignment
  const handleToggleTrending = async (item: ContentItem) => {
    const isCurrentlyTrending1 = item.trendingPosition === 1;
    const newPosition = isCurrentlyTrending1 ? null : 1;

    try {
      await api.admin.setTrending(item.id, newPosition);
      showToast(
        newPosition === 1
          ? `"${item.title}" is now set as TRENDING #1!`
          : `Removed Trending #1 status from "${item.title}".`,
        'success'
      );
      fetchContent();
      refreshCatalog();
    } catch (err: any) {
      showToast(err.message || 'Failed to update Trending position.', 'error');
    }
  };

  // Handle 1-click Quick Free / Paid Toggle
  const handleToggleFree = async (item: ContentItem) => {
    const isCurrentlyFree = item.price === 0 || item.isFree;
    const restoredPrice = (item.customPrice && item.customPrice > 0) ? item.customPrice : (item.type === 'movie' ? 30 : 35);
    const newPrice = isCurrentlyFree ? restoredPrice : 0;

    try {
      await api.admin.updatePrice(item.id, newPrice, newPrice === 0 ? null : (item.customPrice || null));
      setContentList(prev =>
        prev.map(c => (c.id === item.id ? { ...c, price: newPrice, isFree: newPrice === 0 } : c))
      );
      refreshCatalog();
      showToast(
        newPrice === 0
          ? `"${item.title}" is now 100% FREE!`
          : `"${item.title}" set to ₹${newPrice} (PAID)`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to update content price.', 'error');
    }
  };

  // Handle Quick Publish / Unpublish Toggle
  const handleTogglePublishStatus = async (item: ContentItem) => {
    // Look up current status or toggle between PUBLISHED and DRAFT
    const currentIsPublished = (item as any).status === 'PUBLISHED' || !(item as any).status || (item as any).status === undefined;
    const newStatus = currentIsPublished ? 'DRAFT' : 'PUBLISHED';

    try {
      await api.admin.updateStatus(item.id, newStatus);
      showToast(
        newStatus === 'PUBLISHED'
          ? `Published "${item.title}". Visible to audiences.`
          : `Unpublished "${item.title}". Hidden in Draft mode.`,
        'success'
      );
      fetchContent();
      refreshCatalog();
    } catch (err: any) {
      showToast(err.message || 'Failed to update status.', 'error');
    }
  };

  // Handle Quick Featured ON/OFF Toggle
  const handleToggleFeatured = async (item: ContentItem) => {
    const newFeatured = !item.isFeatured;
    try {
      await api.admin.updateContent(item.id, { isFeatured: newFeatured });
      showToast(
        newFeatured
          ? `"${item.title}" is now set as FEATURED on homepage!`
          : `Removed "${item.title}" from Featured.`,
        'success'
      );
      fetchContent();
      refreshCatalog();
    } catch (err: any) {
      showToast(err.message || 'Failed to update Featured status.', 'error');
    }
  };

  // Handle Delete Confirmation
  const confirmDelete = async () => {
    if (!selectedDeleteId) return;
    try {
      setIsDeleting(true);
      await api.admin.deleteContent(selectedDeleteId);
      showToast('Content successfully deleted from catalog.', 'success');
      setSelectedDeleteId(null);
      fetchContent();
      refreshCatalog();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete content.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Open Preview player for Trailer
  const handlePreviewTrailer = (item: ContentItem) => {
    if (!item.trailerUrl) {
      showToast('No trailer configured for this title.', 'error');
      return;
    }
    setActivePreviewPlayer({
      url: resolveMediaUrl(item.trailerUrl, API_BASE_URL),
      title: `${item.title} — Official Trailer Preview`,
      poster: item.backdropUrl || item.posterUrl,
      mediaType: 'TRAILER'
    });
  };

  // Open Preview player for Main Video
  const handlePreviewMainVideo = (item: ContentItem) => {
    if (!item.videoUrl) {
      showToast('No main movie video configured for this title yet.', 'error');
      return;
    }
    setActivePreviewPlayer({
      url: resolveMediaUrl(item.videoUrl, API_BASE_URL),
      title: `${item.title} — Main Video Preview (Admin Direct Access)`,
      poster: item.backdropUrl || item.posterUrl,
      mediaType: 'MAIN'
    });
  };

  return (
    <div style={{ padding: '32px 24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '28px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em', marginBottom: '6px' }}>
            Content & Media Catalog Control
          </h1>
          <p style={{ fontSize: '14px', color: '#9CA3AF' }}>
            Search, filter, publish/unpublish, configure pricing, assign Trending #1, and inspect media sources.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setViewMode(viewMode === 'catalog' ? 'tmdb_directory' : 'catalog')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 18px',
              backgroundColor: viewMode === 'tmdb_directory' ? 'rgba(59, 130, 246, 0.22)' : 'rgba(255, 255, 255, 0.08)',
              color: viewMode === 'tmdb_directory' ? '#60A5FA' : '#FFFFFF',
              border: viewMode === 'tmdb_directory' ? '1px solid rgba(59, 130, 246, 0.5)' : '1px solid rgba(255, 255, 255, 0.16)',
              fontWeight: 700,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer'
            }}
          >
            <Database size={17} />
            <span>{viewMode === 'tmdb_directory' ? 'Back to Catalog Table' : 'TMDB ID Directory'}</span>
          </button>

          <button
            onClick={() => onNavigateTab('admin-bulk-importer', 'year')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 18px',
              backgroundColor: 'rgba(139, 92, 246, 0.16)',
              color: '#C4B5FD',
              border: '1px solid rgba(139, 92, 246, 0.4)',
              fontWeight: 700,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer'
            }}
          >
            <Plus size={16} />
            <span>Year / IMDb / Batch Importer</span>
          </button>

          <button
            onClick={() => setImportModalOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 18px',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: '#FFFFFF',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              fontWeight: 700,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer'
            }}
          >
            <Plus size={16} />
            <span>Quick Batch Modal</span>
          </button>

          <button
            onClick={handleSyncTmdbMetadata}
            disabled={isSyncingMetadata}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 18px',
              backgroundColor: 'rgba(16, 185, 129, 0.16)',
              color: '#34D399',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              fontWeight: 700,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: isSyncingMetadata ? 'wait' : 'pointer'
            }}
          >
            {isSyncingMetadata ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            <span>{isSyncingMetadata ? 'Syncing TMDB...' : 'Sync Real TMDB Metadata'}</span>
          </button>

          <button
            onClick={() => onNavigateTab('admin-hero')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 18px',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: '#FFFFFF',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              fontWeight: 700,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
          >
            <Crown size={18} color="var(--brand-gold, #F5C518)" />
            <span>Home Hero</span>
          </button>

          <button
            onClick={() => onNavigateTab('admin-free-content')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 20px',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: '#10B981',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              fontWeight: 800,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
          >
            <Gift size={18} />
            <span>Free Content Manager</span>
          </button>

          <button
            onClick={() => onNavigateTab('admin-quick-add')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 20px',
              backgroundColor: 'rgba(245, 197, 24, 0.15)',
              color: 'var(--brand-gold, #F5C518)',
              border: '1px solid rgba(245, 197, 24, 0.35)',
              fontWeight: 800,
              fontSize: '14px',
              borderRadius: '10px',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
          >
            <Sparkles size={18} />
            <span>Quick Add / Import</span>
          </button>

          <button
            onClick={() => onNavigateTab('admin-editor', 'new')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px 22px',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              color: '#0E0E12',
              fontWeight: 800,
              fontSize: '14px',
              borderRadius: '10px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(245, 197, 24, 0.25)'
            }}
          >
            <Plus size={18} />
            <span>Add New Title</span>
          </button>
        </div>
      </div>

      {viewMode === 'tmdb_directory' ? (
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '20px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                TMDB ID Directory ({filteredTmdbDirItems.length} Titles)
              </h2>
              <p style={{ fontSize: '13px', color: '#9CA3AF' }}>
                Search every movie and series TMDB ID, media type, real runtime, and synced season/episode counts.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {(['ALL', 'MOVIE', 'SERIES'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => setTmdbDirType(t)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    backgroundColor: tmdbDirType === t ? 'var(--brand-gold, #F5C518)' : 'rgba(255,255,255,0.06)',
                    color: tmdbDirType === t ? '#0E0E12' : '#D1D5DB',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {t}
                </button>
              ))}
              <button
                onClick={() => setTmdbDirFilter(tmdbDirFilter === 'ALL' ? 'MISSING_TMDB' : 'ALL')}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  backgroundColor: tmdbDirFilter === 'MISSING_TMDB' ? 'rgba(244,63,94,0.2)' : 'rgba(255,255,255,0.06)',
                  color: tmdbDirFilter === 'MISSING_TMDB' ? '#FDA4AF' : '#D1D5DB',
                  border: tmdbDirFilter === 'MISSING_TMDB' ? '1px solid rgba(244,63,94,0.45)' : '1px solid transparent',
                  cursor: 'pointer',
                }}
              >
                {tmdbDirFilter === 'MISSING_TMDB' ? 'Showing Missing TMDB IDs' : 'Filter: Missing TMDB ID'}
              </button>
            </div>
          </div>

          <div style={{ position: 'relative', marginBottom: '16px' }}>
            <Search size={17} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#6B7280' }} />
            <input
              type="text"
              value={tmdbDirSearch}
              onChange={e => setTmdbDirSearch(e.target.value)}
              placeholder="Search TMDB ID Directory by title, slug, or numeric tmdb_id..."
              style={{
                width: '100%',
                padding: '11px 14px 11px 40px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                color: '#FFFFFF',
                fontSize: '14px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {tmdbDirLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '60px 0', gap: '10px', color: '#9CA3AF' }}>
              <Loader2 size={22} className="animate-spin" style={{ color: 'var(--brand-gold, #F5C518)' }} />
              <span>Loading TMDB ID Directory...</span>
            </div>
          ) : (
            <div style={{ overflowX: 'auto', maxHeight: '640px', overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '820px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.03)' }}>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>Title</th>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>Media</th>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>TMDB ID</th>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>Year</th>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>Runtime / Duration</th>
                    <th style={{ padding: '12px 14px', fontSize: '11.5px', color: '#9CA3AF', textTransform: 'uppercase' }}>Seasons / Episodes</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTmdbDirItems.map(row => (
                    <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>{row.title}</div>
                        <div style={{ fontSize: '11.5px', color: '#6B7280' }}>{row.language} • {row.slug}</div>
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 800,
                            textTransform: 'uppercase',
                            backgroundColor: row.mediaType === 'movie' ? 'rgba(245,158,11,0.16)' : 'rgba(139,92,246,0.18)',
                            color: row.mediaType === 'movie' ? '#FBBF24' : '#C4B5FD',
                          }}
                        >
                          {row.mediaType}
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        {row.tmdbId ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            <code style={{ padding: '3px 8px', borderRadius: '6px', backgroundColor: 'rgba(16,185,129,0.14)', color: '#34D399', fontWeight: 700, fontSize: '12.5px' }}>
                              {row.tmdbId}
                            </code>
                            <button
                              type="button"
                              onClick={() => handleCopyTmdbId(row.id, row.tmdbId!)}
                              title="Copy TMDB ID"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                backgroundColor: 'rgba(255,255,255,0.07)',
                                border: '1px solid rgba(255,255,255,0.12)',
                                color: '#E5E7EB',
                                fontSize: '11px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {copiedTmdbKey === row.id ? <Check size={12} color="#10B981" /> : <Copy size={12} />}
                              <span>{copiedTmdbKey === row.id ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#F87171', fontWeight: 600 }}>NULL</span>
                        )}
                      </td>
                      <td style={{ padding: '12px 14px', fontSize: '13px', color: '#D1D5DB' }}>{row.releaseYear || '—'}</td>
                      <td style={{ padding: '12px 14px', fontSize: '13px', color: '#D1D5DB' }}>{row.duration || '—'}</td>
                      <td style={{ padding: '12px 14px', fontSize: '13px', color: '#D1D5DB' }}>
                        {row.type === 'SERIES' ? `${row.seasonCount} S • ${row.episodeCount} Ep` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
      <>
      {/* 24/7 Background TMDB Enricher Worker Checklist Bar */}
      {enrichmentStatus && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '16px',
            padding: '14px 18px',
            borderRadius: '14px',
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span
              style={{
                width: '9px',
                height: '9px',
                borderRadius: '50%',
                backgroundColor: enrichmentStatus.running ? '#10B981' : '#F59E0B',
                display: 'inline-block',
              }}
            />
            <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF' }}>
              24/7 1-Min Enricher: {enrichmentStatus.checkedCount} / {enrichmentStatus.totalTitles} Checked
            </span>
            <span style={{ fontSize: '12.5px', color: '#A7F3D0' }}>
              ({enrichmentStatus.enrichedCount} enriched • {enrichmentStatus.remainingCount} pending)
            </span>
            {enrichmentStatus.lastTitle && (
              <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                Last: {enrichmentStatus.lastTitle}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onNavigateTab('admin-bulk-importer', 'enricher')}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 197, 24, 0.2)',
                border: '1px solid rgba(245, 197, 24, 0.45)',
                color: '#F5C518',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Smart Batch Enricher (Multi-Genre)
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('admin-bulk-importer', 'imdb')}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(59, 130, 246, 0.2)',
                border: '1px solid rgba(59, 130, 246, 0.45)',
                color: '#93C5FD',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              IMDb Top 100/200/500
            </button>
            <button
              type="button"
              onClick={handleEnrichOneNow}
              disabled={runningEnrichTick}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                color: '#34D399',
                fontSize: '12px',
                fontWeight: 700,
                cursor: runningEnrichTick ? 'wait' : 'pointer',
              }}
            >
              {runningEnrichTick ? 'Running...' : 'Enrich 1 Now'}
            </button>
            <button
              type="button"
              onClick={handleResetEnrichmentChecklist}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: '#D1D5DB',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reset Checklist
            </button>
          </div>
        </div>
      )}

      {/* Split Tabs: Movies vs Web Series (30 per page server pagination) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
        <div style={{ display: 'flex', gap: '8px', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: '5px', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <button
            type="button"
            onClick={() => {
              setTypeFilter('MOVIE');
              setCurrentPage(1);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              fontSize: '14px',
              fontWeight: 800,
              cursor: 'pointer',
              backgroundColor: typeFilter === 'MOVIE' ? 'var(--brand-gold, #F5C518)' : 'transparent',
              color: typeFilter === 'MOVIE' ? '#0E0E12' : '#D1D5DB',
            }}
          >
            <Film size={16} />
            <span>Movies</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTypeFilter('SERIES');
              setCurrentPage(1);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '8px',
              border: 'none',
              fontSize: '14px',
              fontWeight: 800,
              cursor: 'pointer',
              backgroundColor: typeFilter === 'SERIES' ? 'var(--brand-gold, #F5C518)' : 'transparent',
              color: typeFilter === 'SERIES' ? '#0E0E12' : '#D1D5DB',
            }}
          >
            <Tv size={16} />
            <span>Web Series</span>
          </button>
        </div>

        <div style={{ fontSize: '13px', fontWeight: 700, color: '#9CA3AF' }}>
          {totalCount} {typeFilter === 'MOVIE' ? 'Movies' : 'Web Series'} • Page {currentPage} of {totalPages}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          marginBottom: '24px',
          backgroundColor: 'var(--bg-surface, #12121A)',
          padding: '20px',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        {/* Top row: Search input + Sorting */}
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: '260px', position: 'relative' }}>
            <Search size={18} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#6B7280' }} />
            <input
              type="text"
              placeholder="Search by title, director, or slug..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '12px 14px 12px 42px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#FFFFFF',
                fontSize: '14px',
                boxSizing: 'border-box'
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ArrowUpDown size={16} style={{ color: '#9CA3AF' }} />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              style={{
                padding: '11px 14px',
                borderRadius: '8px',
                backgroundColor: '#1C1C28',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600
              }}
            >
              <option value="newest">Sort: Newest Added</option>
              <option value="oldest">Sort: Oldest Added</option>
              <option value="title">Sort: Title (A-Z)</option>
              <option value="price_desc">Sort: Price (High to Low)</option>
              <option value="price_asc">Sort: Price (Low to High)</option>
            </select>
          </div>
        </div>

        {/* Bottom row: Multi-filters */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Split Type Toggle */}
          <div style={{ display: 'flex', gap: '4px', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: '4px', borderRadius: '8px' }}>
            {(['MOVIE', 'SERIES'] as const).map(t => (
              <button
                key={t}
                onClick={() => {
                  setTypeFilter(t);
                  setCurrentPage(1);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: typeFilter === t ? 'var(--brand-gold, #F5C518)' : 'transparent',
                  color: typeFilter === t ? '#0E0E12' : '#9CA3AF'
                }}
              >
                {t === 'MOVIE' ? 'Movies' : 'Web Series'}
              </button>
            ))}
          </div>

          {/* Status Filter */}
          <div style={{ display: 'flex', gap: '4px', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: '4px', borderRadius: '8px' }}>
            {(['ALL', 'PUBLISHED', 'DRAFT'] as const).map(s => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: statusFilter === s ? (s === 'PUBLISHED' ? '#10B981' : s === 'DRAFT' ? '#EF4444' : '#FFFFFF') : 'transparent',
                  color: statusFilter === s ? '#0E0E12' : '#9CA3AF'
                }}
              >
                {s === 'ALL' ? 'All Statuses' : s === 'PUBLISHED' ? 'Published' : 'Unpublished (Draft)'}
              </button>
            ))}
          </div>

          {/* Featured Filter */}
          <button
            onClick={() => setFeaturedFilter(featuredFilter === 'ALL' ? 'FEATURED' : 'ALL')}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: featuredFilter === 'FEATURED' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.04)',
              color: featuredFilter === 'FEATURED' ? 'var(--brand-gold, #F5C518)' : '#9CA3AF'
            }}
          >
            <Star size={14} />
            <span>Featured</span>
          </button>

          {/* Trending Filter */}
          <button
            onClick={() => setTrendingFilter(trendingFilter === 'ALL' ? 'TRENDING' : 'ALL')}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: trendingFilter === 'TRENDING' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.04)',
              color: trendingFilter === 'TRENDING' ? 'var(--brand-gold, #F5C518)' : '#9CA3AF'
            }}
          >
            <TrendingUp size={14} />
            <span>Trending #1</span>
          </button>

          {/* Genre selector */}
          {genresList.length > 0 && (
            <select
              value={selectedGenre}
              onChange={e => setSelectedGenre(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                backgroundColor: '#1C1C28',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 600
              }}
            >
              <option value="ALL">All Genres</option>
              {genresList.map(g => (
                <option key={g.id} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
          )}

          {/* Reset Filters */}
          {(statusFilter !== 'ALL' || featuredFilter !== 'ALL' || trendingFilter !== 'ALL' || selectedGenre !== 'ALL' || searchQuery !== '') && (
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setFeaturedFilter('ALL');
                setTrendingFilter('ALL');
                setSelectedGenre('ALL');
                setSearchQuery('');
              }}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#9CA3AF',
                fontSize: '12px',
                cursor: 'pointer'
              }}
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Content Table */}
      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '80px 0', gap: '12px', color: '#9CA3AF' }}>
          <Loader2 className="animate-spin" size={26} style={{ color: 'var(--brand-gold, #F5C518)' }} />
          <span>Retrieving catalog items from database...</span>
        </div>
      ) : contentList.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '80px 20px',
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)'
          }}
        >
          <Film size={52} style={{ color: '#4B5563', margin: '0 auto 16px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '8px' }}>No Content Found</h3>
          <p style={{ color: '#9CA3AF', fontSize: '14px', marginBottom: '20px' }}>No items match your active filters or query.</p>
          <button
            onClick={() => onNavigateTab('admin-editor', 'new')}
            style={{
              padding: '10px 20px',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              color: '#0E0E12',
              fontWeight: 700,
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Create First Title
          </button>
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
          <div style={{ overflowX: 'auto', minHeight: '340px', paddingBottom: openActionMenuId ? '120px' : '20px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '950px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.08)', backgroundColor: 'rgba(255, 255, 255, 0.02)' }}>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>Title & Artwork</th>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>Type</th>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>Price</th>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>Status</th>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>Spotlight</th>
                  <th style={{ padding: '16px 20px', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contentList.map((item, index) => {
                  const isTrending1 = item.trendingPosition === 1;
                  const isPublished = (item as any).status === 'PUBLISHED' || !(item as any).status || (item as any).status === undefined;
                  const isLastRows = index >= contentList.length - 2 && contentList.length > 2;

                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                        transition: 'background 0.15s ease'
                      }}
                    >
                      {/* Title & Artwork */}
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                          <img
                            src={item.posterUrl}
                            alt={item.title}
                            style={{
                              width: '46px',
                              height: '66px',
                              objectFit: 'cover',
                              borderRadius: '8px',
                              backgroundColor: '#1E1E2A'
                            }}
                          />
                          <div>
                            <span style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF', display: 'block', marginBottom: '4px' }}>
                              {item.title}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#9CA3AF' }}>
                              <span>{item.releaseYear}</span>
                              <span>•</span>
                              <span>{item.language}</span>
                              <span>•</span>
                              <span>{item.genres.slice(0, 2).join(', ')}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Type */}
                      <td style={{ padding: '16px 20px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            padding: '4px 8px',
                            borderRadius: '6px',
                            backgroundColor: item.type === 'movie' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(139, 92, 246, 0.15)',
                            color: item.type === 'movie' ? '#F59E0B' : '#A78BFA'
                          }}
                        >
                          {item.type === 'movie' ? <Film size={12} /> : <Tv size={12} />}
                          <span>{item.type.toUpperCase()}</span>
                        </span>
                      </td>

                      {/* Price */}
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '14px', fontWeight: 700, color: item.price === 0 ? '#10B981' : '#FFFFFF' }}>
                            {item.price === 0 ? 'FREE' : `₹${item.price}`}
                          </span>
                          <button
                            onClick={() => handleToggleFree(item)}
                            title={item.price === 0 ? 'Set as Paid' : 'Make 100% Free'}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: item.price === 0 ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(255, 255, 255, 0.15)',
                              cursor: 'pointer',
                              fontSize: '11px',
                              fontWeight: 700,
                              backgroundColor: item.price === 0 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                              color: item.price === 0 ? '#10B981' : '#D1D5DB',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {item.price === 0 ? 'Make Paid' : 'Make Free'}
                          </button>
                        </div>
                      </td>

                      {/* Status Badge */}
                      <td style={{ padding: '16px 20px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 800,
                            border: isPublished ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)',
                            backgroundColor: isPublished ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                            color: isPublished ? '#10B981' : '#F59E0B'
                          }}
                        >
                          <span
                            style={{
                              width: '6px',
                              height: '6px',
                              borderRadius: '50%',
                              backgroundColor: isPublished ? '#10B981' : '#F59E0B'
                            }}
                          />
                          <span>{isPublished ? 'PUBLISHED' : 'DRAFT'}</span>
                        </span>
                      </td>

                      {/* Spotlight Badges */}
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {isTrending1 && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '10px',
                                fontWeight: 800,
                                backgroundColor: 'var(--brand-gold, #F5C518)',
                                color: '#0E0E12'
                              }}
                            >
                              <TrendingUp size={12} />
                              <span>#1 TRENDING</span>
                            </span>
                          )}
                          {item.isFeatured && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '10px',
                                fontWeight: 800,
                                backgroundColor: 'rgba(245, 197, 24, 0.18)',
                                color: 'var(--brand-gold, #F5C518)',
                                border: '1px solid rgba(245, 197, 24, 0.35)'
                              }}
                            >
                              <Star size={11} fill="currentColor" />
                              <span>FEATURED</span>
                            </span>
                          )}
                          {!isTrending1 && !item.isFeatured && (
                            <span style={{ fontSize: '13px', color: '#6B7280' }}>—</span>
                          )}
                        </div>
                      </td>

                      {/* 3-DOT ACTION MENU */}
                      <td style={{ padding: '16px 20px', textAlign: 'right', position: 'relative' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenActionMenuId(prev => prev === item.id ? null : item.id);
                          }}
                          title={`Action menu for "${item.title}"`}
                          aria-label={`Action menu for ${item.title}`}
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '8px',
                            backgroundColor: openActionMenuId === item.id ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                            border: openActionMenuId === item.id ? '1px solid var(--brand-gold, #F5C518)' : '1px solid rgba(255, 255, 255, 0.12)',
                            color: openActionMenuId === item.id ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <MoreVertical size={18} />
                        </button>

                        {/* 3-Dot Action Dropdown Menu */}
                        {openActionMenuId === item.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              position: 'absolute',
                              right: '20px',
                              ...(isLastRows ? { bottom: 'calc(100% - 4px)' } : { top: 'calc(100% - 4px)' }),
                              minWidth: '220px',
                              backgroundColor: '#161622',
                              border: '1px solid rgba(255, 255, 255, 0.15)',
                              borderRadius: '12px',
                              padding: '6px',
                              boxShadow: '0 14px 40px rgba(0, 0, 0, 0.85)',
                              zIndex: 100,
                              textAlign: 'left',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px'
                            }}
                          >
                            {/* Action: Edit */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                onNavigateTab('admin-editor', item.id);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <Edit3 size={15} color="var(--brand-gold, #F5C518)" />
                              <span>Edit Content</span>
                            </button>

                            {/* Action: Preview / View */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                setPreviewItem(item);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <Play size={15} color="#60A5FA" />
                              <span>Preview / Play</span>
                            </button>

                            {/* Action: Publish / Unpublish */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                handleTogglePublishStatus(item);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              {isPublished ? <EyeOff size={15} color="#F87171" /> : <Eye size={15} color="#10B981" />}
                              <span>{isPublished ? 'Unpublish (Draft)' : 'Publish (Make Live)'}</span>
                            </button>

                            {/* Action: Featured ON / OFF */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                handleToggleFeatured(item);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <Star size={15} color={item.isFeatured ? '#9CA3AF' : 'var(--brand-gold, #F5C518)'} fill={item.isFeatured ? 'none' : 'currentColor'} />
                              <span>{item.isFeatured ? 'Remove from Featured' : 'Feature on Hero'}</span>
                            </button>

                            {/* Action: Trending #1 ON / OFF */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                handleToggleTrending(item);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#FFFFFF',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <TrendingUp size={15} color={isTrending1 ? '#9CA3AF' : '#F59E0B'} />
                              <span>{isTrending1 ? 'Remove Trending #1' : 'Set as Trending #1'}</span>
                            </button>

                            <div style={{ height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.08)', margin: '4px 0' }} />

                            {/* Action: Delete */}
                            <button
                              onClick={() => {
                                setOpenActionMenuId(null);
                                setSelectedDeleteId(item.id);
                                setDeleteItemTitle(item.title);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'transparent',
                                color: '#F87171',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                textAlign: 'left',
                                transition: 'background 0.15s ease'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.12)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <Trash2 size={15} color="#EF4444" />
                              <span>Delete Title</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 30-per-page Pagination Footer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              padding: '14px 20px',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
            }}
          >
            <div style={{ fontSize: '13px', color: '#9CA3AF' }}>
              Showing page <strong style={{ color: '#FFFFFF' }}>{currentPage}</strong> of <strong style={{ color: '#FFFFFF' }}>{totalPages}</strong> ({totalCount} total {typeFilter === 'MOVIE' ? 'movies' : 'web series'})
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                disabled={currentPage <= 1 || loading}
                onClick={() => fetchContent(currentPage - 1)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: currentPage <= 1 ? '#4B5563' : '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: currentPage <= 1 ? 'default' : 'pointer',
                }}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages || loading}
                onClick={() => fetchContent(currentPage + 1)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: currentPage >= totalPages ? 'rgba(255, 255, 255, 0.04)' : 'var(--brand-gold, #F5C518)',
                  border: 'none',
                  color: currentPage >= totalPages ? '#4B5563' : '#0E0E12',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: currentPage >= totalPages ? 'default' : 'pointer',
                }}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Content Preview Modal */}
      {previewItem && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(8px)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '20px',
              maxWidth: '640px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 25px 50px rgba(0,0,0,0.8)'
            }}
          >
            {/* Modal Backdrop Banner */}
            <div
              style={{
                height: '180px',
                backgroundImage: `url(${previewItem.backdropUrl || previewItem.posterUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                position: 'relative'
              }}
            >
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, #12121A 0%, rgba(18, 18, 26, 0.3) 100%)' }} />
              <button
                onClick={() => setPreviewItem(null)}
                style={{
                  position: 'absolute',
                  top: '16px',
                  right: '16px',
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(0, 0, 0, 0.6)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '24px' }}>
              <div style={{ display: 'flex', gap: '16px', marginBottom: '16px' }}>
                <img
                  src={previewItem.posterUrl}
                  alt={previewItem.title}
                  style={{ width: '80px', height: '115px', objectFit: 'cover', borderRadius: '10px', marginTop: '-50px', border: '2px solid rgba(255, 255, 255, 0.2)' }}
                />
                <div>
                  <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 4px' }}>
                    {previewItem.title}
                  </h2>
                  <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0 }}>
                    {previewItem.type.toUpperCase()} • {previewItem.releaseYear} • {previewItem.price === 0 ? 'FREE' : `₹${previewItem.price}`}
                  </p>
                </div>
              </div>

              <p style={{ fontSize: '14px', color: '#D1D5DB', lineHeight: 1.5, marginBottom: '20px' }}>
                {previewItem.description}
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#9CA3AF' }}>Trailer Source:</span>
                  <span style={{ color: '#FFFFFF', fontFamily: 'monospace', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {previewItem.trailerUrl || 'Not configured'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#9CA3AF' }}>Main Movie Video Source:</span>
                  <span style={{ color: '#FFFFFF', fontFamily: 'monospace', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {previewItem.videoUrl || 'Not configured'}
                  </span>
                </div>
              </div>

              {/* Playback Buttons */}
              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  onClick={() => handlePreviewTrailer(previewItem)}
                  disabled={!previewItem.trailerUrl}
                  style={{
                    flex: 1,
                    padding: '12px',
                    borderRadius: '8px',
                    backgroundColor: previewItem.trailerUrl ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: previewItem.trailerUrl ? '#FFFFFF' : '#6B7280',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: previewItem.trailerUrl ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Play size={16} />
                  <span>Preview Trailer</span>
                </button>

                <button
                  onClick={() => handlePreviewMainVideo(previewItem)}
                  disabled={!previewItem.videoUrl}
                  style={{
                    flex: 1,
                    padding: '12px',
                    borderRadius: '8px',
                    backgroundColor: previewItem.videoUrl ? 'var(--brand-gold, #F5C518)' : 'rgba(255, 255, 255, 0.05)',
                    color: previewItem.videoUrl ? '#0E0E12' : '#6B7280',
                    fontSize: '14px',
                    fontWeight: 800,
                    cursor: previewItem.videoUrl ? 'pointer' : 'not-allowed',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Play size={16} />
                  <span>Preview Main Video</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </>
      )}

      {/* Delete Confirmation Modal */}
      {selectedDeleteId && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(8px)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: '20px',
              padding: '28px',
              maxWidth: '460px',
              width: '100%',
              boxShadow: '0 20px 50px rgba(0,0,0,0.8)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  color: '#EF4444',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Delete Title?
                </h3>
                <p style={{ fontSize: '12px', color: '#9CA3AF', margin: 0 }}>
                  Permanent database removal
                </p>
              </div>
            </div>

            <p style={{ fontSize: '14px', color: '#D1D5DB', lineHeight: 1.5, marginBottom: '20px' }}>
              Are you sure you want to delete <strong>"{deleteItemTitle}"</strong>? All associated seasons, episodes, and media links will be permanently removed.
            </p>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => setSelectedDeleteId(null)}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={isDeleting}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '8px',
                  backgroundColor: '#EF4444',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                {isDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customizable Import Catalog Modal */}
      {importModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(8px)',
            zIndex: 2050,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => !isExpandingCatalog && setImportModalOpen(false)}
        >
          <form
            onSubmit={handleStartCustomImport}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--bg-surface, #12121A)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '18px',
              width: '100%',
              maxWidth: '460px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.85)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Import Catalog from TMDB
                </h3>
                <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: '3px 0 0' }}>
                  Choose type, count, release year range, and region to import cleanly.
                </p>
              </div>
              <button
                type="button"
                disabled={isExpandingCatalog}
                onClick={() => setImportModalOpen(false)}
                style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px' }}>
                Content Type
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {(['MOVIE', 'SERIES', 'BOTH'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setImportType(t)}
                    style={{
                      padding: '9px 10px',
                      borderRadius: '8px',
                      border: importType === t ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: importType === t ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                      color: importType === t ? '#F5C518' : '#D1D5DB',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t === 'MOVIE' ? 'Movies' : t === 'SERIES' ? 'Web Series' : 'Both'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px' }}>
                Count to Import (1–500)
              </label>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                {[25, 50, 100, 250].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setImportCount(preset)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '7px',
                      border: importCount === preset ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.1)',
                      backgroundColor: importCount === preset ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                      color: importCount === preset ? '#F5C518' : '#D1D5DB',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={500}
                value={importCount}
                onChange={(e) => setImportCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px' }}>
                  From Year
                </label>
                <input
                  type="number"
                  min={1950}
                  max={2030}
                  value={importYearFrom}
                  onChange={(e) => setImportYearFrom(Number(e.target.value) || 2022)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px' }}>
                  To Year
                </label>
                <input
                  type="number"
                  min={1950}
                  max={2030}
                  value={importYearTo}
                  onChange={(e) => setImportYearTo(Number(e.target.value) || 2026)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#D1D5DB', marginBottom: '6px' }}>
                Language / Region Filter
              </label>
              <select
                value={importRegion}
                onChange={(e) => setImportRegion(e.target.value as any)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  backgroundColor: '#1C1C28',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 600,
                }}
              >
                <option value="INDIAN">Indian (Hindi / Bollywood / Regional)</option>
                <option value="HOLLYWOOD">Hollywood / English</option>
                <option value="ALL">All Global Languages &amp; Regions</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                disabled={isExpandingCatalog}
                onClick={() => setImportModalOpen(false)}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isExpandingCatalog}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--brand-gold, #F5C518)',
                  border: 'none',
                  color: '#0E0E12',
                  fontWeight: 800,
                  cursor: isExpandingCatalog ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                {isExpandingCatalog && <Loader2 size={15} className="animate-spin" />}
                <span>{isExpandingCatalog ? 'Importing...' : 'Start Import'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Embedded In-Admin Media Player */}
      {activePreviewPlayer && (
        <MediaPlayer
          source={activePreviewPlayer}
          onClose={() => setActivePreviewPlayer(null)}
        />
      )}
    </div>
  );
};
