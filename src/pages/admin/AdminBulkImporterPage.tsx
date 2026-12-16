import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Crown,
  Database,
  Loader2,
  Play,
  Search,
  Sparkles,
  Square,
  Star,
  Zap,
} from 'lucide-react';

interface AdminBulkImporterPageProps {
  onNavigateTab?: (tab: string, param?: string) => void;
  initialSection?: 'year' | 'enricher' | 'imdb';
}

interface BulkJobStatus {
  kind: 'year_import' | 'smart_enrich' | 'imdb_top';
  jobId: string | null;
  running: boolean;
  cancelRequested: boolean;
  state: 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
  mediaType: 'MOVIE' | 'SERIES' | 'BOTH';
  targetCount: number;
  added: number;
  skippedDuplicates: number;
  failed: number;
  episodesHydrated: number;
  currentTitle: string | null;
  selectedGenres: string[];
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  recentAddedTitles: Array<{ id: string; title: string; type: 'MOVIE' | 'SERIES'; year: number }>;
}

interface PreviewItem {
  tmdbId: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  year: number;
  posterUrl: string;
  rating: number;
  voteCount: number;
  language: string;
  genres: string[];
  alreadyInDb: boolean;
}

const DEFAULT_GENRE_OPTIONS = [
  'Action',
  'Sci-Fi',
  'Thriller',
  'Crime',
  'Drama',
  'Comedy',
  'Horror',
  'Animation',
  'Mystery',
  'Fantasy',
  'Adventure',
  'Documentaries',
  'Romance',
  'Family',
];

const YEAR_OPTIONS = Array.from({ length: 27 }, (_, i) => 2026 - i); // 2026 down to 2000

const cardStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface, #12121A)',
  border: '1px solid rgba(255, 255, 255, 0.08)',
  borderRadius: '16px',
  padding: '22px',
};

const JobProgressCard: React.FC<{
  title: string;
  job: BulkJobStatus | null;
  onStop: () => void;
}> = ({ title, job, onStop }) => {
  if (!job || job.state === 'idle') return null;
  const pct = job.targetCount > 0 ? Math.min(100, Math.round((job.added / job.targetCount) * 100)) : 0;

  return (
    <div
      style={{
        padding: '16px 18px',
        borderRadius: '14px',
        backgroundColor: job.running
          ? 'rgba(16, 185, 129, 0.08)'
          : job.state === 'failed'
          ? 'rgba(239, 68, 68, 0.08)'
          : 'rgba(245, 197, 24, 0.07)',
        border: job.running
          ? '1px solid rgba(16, 185, 129, 0.35)'
          : job.state === 'failed'
          ? '1px solid rgba(239, 68, 68, 0.35)'
          : '1px solid rgba(245, 197, 24, 0.3)',
        marginBottom: '20px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {job.running ? (
            <Loader2 size={18} className="animate-spin" color="#10B981" />
          ) : (
            <CheckCircle2 size={18} color={job.state === 'failed' ? '#EF4444' : '#F5C518'} />
          )}
          <div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>
              {title} —{' '}
              <span style={{ textTransform: 'uppercase', color: job.running ? '#34D399' : '#F5C518' }}>
                {job.state}
              </span>
            </div>
            <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
              {job.running && job.currentTitle
                ? `Processing: ${job.currentTitle}`
                : job.error || `Added ${job.added} titles • ${job.episodesHydrated} episodes hydrated • ${job.skippedDuplicates} duplicates skipped`}
            </div>
          </div>
        </div>

        {job.running && (
          <button
            type="button"
            onClick={onStop}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              backgroundColor: 'rgba(239, 68, 68, 0.18)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              color: '#FCA5A5',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Square size={13} />
            <span>Stop / Cancel Job</span>
          </button>
        )}
      </div>

      {/* Progress Bar */}
      <div
        style={{
          width: '100%',
          height: '8px',
          borderRadius: '999px',
          backgroundColor: 'rgba(255, 255, 255, 0.08)',
          overflow: 'hidden',
          marginBottom: '10px',
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            backgroundColor: job.running ? '#10B981' : '#F5C518',
            transition: 'width 200ms ease',
          }}
        />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '12.5px', color: '#D1D5DB' }}>
        <span>
          Progress: <strong style={{ color: '#FFFFFF' }}>{job.added} / {job.targetCount}</strong> ({pct}%)
        </span>
        <span>
          Episodes Hydrated: <strong style={{ color: '#34D399' }}>{job.episodesHydrated}</strong>
        </span>
        <span>
          Skipped Duplicates: <strong style={{ color: '#9CA3AF' }}>{job.skippedDuplicates}</strong>
        </span>
        {job.failed > 0 && (
          <span>
            Failed: <strong style={{ color: '#F87171' }}>{job.failed}</strong>
          </span>
        )}
      </div>

      {Array.isArray(job.recentAddedTitles) && job.recentAddedTitles.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
          {job.recentAddedTitles.slice(0, 8).map((t) => (
            <span
              key={t.id}
              style={{
                padding: '3px 9px',
                borderRadius: '999px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                fontSize: '11.5px',
                color: '#E5E7EB',
              }}
            >
              + {t.title} ({t.year})
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminBulkImporterPage: React.FC<AdminBulkImporterPageProps> = ({
  onNavigateTab,
  initialSection = 'year',
}) => {
  const { showToast, refreshCatalog } = useApp();
  const [activeTab, setActiveTab] = useState<'year' | 'enricher' | 'imdb'>(initialSection);

  useEffect(() => {
    setActiveTab(initialSection);
  }, [initialSection]);

  const [supportedGenres, setSupportedGenres] = useState<string[]>(DEFAULT_GENRE_OPTIONS);
  const [jobs, setJobs] = useState<Record<'year_import' | 'smart_enrich' | 'imdb_top', BulkJobStatus> | null>(null);

  // Task 2: Year / Time-Range Importer state
  const [yearType, setYearType] = useState<'MOVIE' | 'SERIES' | 'BOTH'>('BOTH');
  const [timePreset, setTimePreset] = useState<'1Y' | '3Y' | '5Y' | 'CUSTOM'>('1Y');
  const [selectedYears, setSelectedYears] = useState<number[]>([2025, 2024]);
  const [yearLang, setYearLang] = useState<string>('ALL');
  const [yearMinRating, setYearMinRating] = useState<number>(6.0);
  const [yearMinVotes, setYearMinVotes] = useState<number>(50);
  const [yearExcludeSerials, setYearExcludeSerials] = useState<boolean>(true);
  const [yearPreviewing, setYearPreviewing] = useState<boolean>(false);
  const [yearPreviewItems, setYearPreviewItems] = useState<PreviewItem[]>([]);
  const [yearPreviewStats, setYearPreviewStats] = useState<{ totalMatched: number; newCount: number; existingCount: number } | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [startingYearImport, setStartingYearImport] = useState(false);

  // Task 3: Smart Batch Enricher state
  const [enrichType, setEnrichType] = useState<'MOVIE' | 'SERIES' | 'BOTH'>('BOTH');
  const [enrichTargetCount, setEnrichTargetCount] = useState<number>(50);
  const [enrichGenres, setEnrichGenres] = useState<string[]>(['Action', 'Thriller', 'Sci-Fi']);
  const [enrichExcludeSerials, setEnrichExcludeSerials] = useState<boolean>(true);
  const [startingEnrich, setStartingEnrich] = useState(false);

  // Task 4: IMDb Top 100 / 200 / 500 state
  const [imdbType, setImdbType] = useState<'MOVIE' | 'SERIES' | 'BOTH'>('BOTH');
  const [imdbTier, setImdbTier] = useState<100 | 200 | 500>(100);
  const [imdbPreviewing, setImdbPreviewing] = useState(false);
  const [imdbPreviewItems, setImdbPreviewItems] = useState<PreviewItem[]>([]);
  const [imdbPreviewStats, setImdbPreviewStats] = useState<{ totalMatched: number; newCount: number; existingCount: number; tier: number } | null>(null);
  const [startingImdb, setStartingImdb] = useState(false);

  const pollJobs = useCallback(async () => {
    try {
      const res = await api.admin.getBulkImporterJobs();
      if (res?.jobs) {
        setJobs(res.jobs);
      }
    } catch {
      // ignore poll failure
    }
  }, []);

  useEffect(() => {
    api.admin
      .getBulkImporterMeta()
      .then((res) => {
        if (Array.isArray(res?.supportedGenres) && res.supportedGenres.length > 0) {
          setSupportedGenres(res.supportedGenres);
        }
        if (res?.jobs) setJobs(res.jobs);
      })
      .catch(() => {});
  }, []);

  const anyRunning = Boolean(
    jobs?.year_import?.running || jobs?.smart_enrich?.running || jobs?.imdb_top?.running
  );

  useEffect(() => {
    const ms = anyRunning ? 2000 : 8000;
    const t = window.setInterval(() => {
      void pollJobs();
    }, ms);
    return () => window.clearInterval(t);
  }, [anyRunning, pollJobs]);

  useEffect(() => {
    if (
      jobs?.year_import?.state === 'completed' ||
      jobs?.smart_enrich?.state === 'completed' ||
      jobs?.imdb_top?.state === 'completed'
    ) {
      void refreshCatalog();
    }
  }, [jobs?.year_import?.state, jobs?.smart_enrich?.state, jobs?.imdb_top?.state]);

  const toggleYearPill = (y: number) => {
    setTimePreset('CUSTOM');
    setSelectedYears((prev) =>
      prev.includes(y) ? prev.filter((item) => item !== y) : [...prev, y].sort((a, b) => b - a)
    );
  };

  const handleFetchYearPreview = async () => {
    if (yearPreviewing) return;
    setYearPreviewing(true);
    try {
      const res = await api.admin.previewYearRange({
        type: yearType,
        timeRangePreset: timePreset,
        years: timePreset === 'CUSTOM' ? selectedYears : undefined,
        language: yearLang,
        minRating: yearMinRating,
        minVotes: yearMinVotes,
        excludeSerials: yearExcludeSerials,
        maxPagesPerType: 4,
      });
      setYearPreviewItems(res.items || []);
      setYearPreviewStats({
        totalMatched: res.totalMatched,
        newCount: res.newCount,
        existingCount: res.existingCount,
      });
      const newSet = new Set<string>();
      for (const item of res.items || []) {
        if (!item.alreadyInDb) newSet.add(`${item.type}:${item.tmdbId}`);
      }
      setSelectedKeys(newSet);
      showToast(`Found ${res.totalMatched} titles (${res.newCount} New, ${res.existingCount} Already in DB).`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to fetch TMDB preview.', 'error');
    } finally {
      setYearPreviewing(false);
    }
  };

  const handleToggleItemKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleStartYearImport = async (onlyAllNew = false) => {
    if (startingYearImport || jobs?.year_import?.running) return;
    const targetList = onlyAllNew
      ? yearPreviewItems.filter((i) => !i.alreadyInDb)
      : yearPreviewItems.filter((i) => !i.alreadyInDb && selectedKeys.has(`${i.type}:${i.tmdbId}`));

    if (targetList.length === 0) {
      showToast('No new titles selected to import.', 'info');
      return;
    }

    setStartingYearImport(true);
    try {
      const res = await api.admin.startYearImport(
        targetList.map((i) => ({ tmdbId: i.tmdbId, type: i.type }))
      );
      if (res?.status) {
        setJobs((prev) => ({ ...(prev || ({} as any)), year_import: res.status }));
      }
      showToast(`Started importing ${targetList.length} new titles in the background!`, 'success');
      void pollJobs();
    } catch (err: any) {
      showToast(err?.message || 'Failed to start Year import.', 'error');
    } finally {
      setStartingYearImport(false);
    }
  };

  const toggleEnrichGenre = (g: string) => {
    setEnrichGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const handleStartSmartEnricher = async () => {
    if (startingEnrich || jobs?.smart_enrich?.running) return;
    setStartingEnrich(true);
    try {
      const res = await api.admin.startSmartBatchEnricher({
        type: enrichType,
        targetCount: enrichTargetCount,
        genres: enrichGenres,
        excludeSerials: enrichExcludeSerials,
      });
      if (res?.status) {
        setJobs((prev) => ({ ...(prev || ({} as any)), smart_enrich: res.status }));
      }
      showToast(
        `Smart Batch Enricher started (Target: ${enrichTargetCount} new titles). You can safely switch tabs.`,
        'success'
      );
      void pollJobs();
    } catch (err: any) {
      showToast(err?.message || 'Failed to start Smart Batch Enricher.', 'error');
    } finally {
      setStartingEnrich(false);
    }
  };

  const handlePreviewImdbTop = async () => {
    if (imdbPreviewing) return;
    setImdbPreviewing(true);
    try {
      const res = await api.admin.previewImdbTop({ type: imdbType, tier: imdbTier });
      setImdbPreviewItems(res.items || []);
      setImdbPreviewStats({
        totalMatched: res.totalMatched,
        newCount: res.newCount,
        existingCount: res.existingCount,
        tier: res.tier,
      });
      showToast(`Resolved Top ${res.tier}: ${res.newCount} new titles missing from DB.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to preview IMDb Top list.', 'error');
    } finally {
      setImdbPreviewing(false);
    }
  };

  const handleStartImdbImport = async () => {
    if (startingImdb || jobs?.imdb_top?.running) return;
    setStartingImdb(true);
    try {
      const res = await api.admin.startImdbTopImport({ type: imdbType, tier: imdbTier });
      if (res?.status) {
        setJobs((prev) => ({ ...(prev || ({} as any)), imdb_top: res.status }));
      }
      showToast(`Started importing missing Top ${imdbTier} titles in the background!`, 'success');
      void pollJobs();
    } catch (err: any) {
      showToast(err?.message || 'Failed to start IMDb Top import.', 'error');
    } finally {
      setStartingImdb(false);
    }
  };

  const handleStopJob = async (kind: 'year_import' | 'smart_enrich' | 'imdb_top') => {
    try {
      const res = await api.admin.stopBulkImporterJob(kind);
      if (res?.status) {
        setJobs((prev) => ({ ...(prev || ({} as any)), [kind]: res.status }));
      }
      showToast('Stop signal sent to background job.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to cancel job.', 'error');
    }
  };

  return (
    <div style={{ padding: '28px 24px', maxWidth: '1320px', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px', marginBottom: '22px' }}>
        <div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('admin-content')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#D1D5DB',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                marginBottom: '10px',
              }}
            >
              <ArrowLeft size={14} />
              <span>Back to Catalog &amp; Media</span>
            </button>
          )}
          <h1 style={{ fontSize: '28px', fontWeight: 900, color: '#FFFFFF', margin: 0, letterSpacing: '-0.02em' }}>
            Bulk Importer &amp; Smart Batch Enricher Suite
          </h1>
          <p style={{ fontSize: '13.5px', color: '#9CA3AF', margin: '4px 0 0' }}>
            1-Click Year/Time-Range discovery, Multi-Genre background enrichment, and IMDb Top 100 / 200 / 500 batch ingestion with full series episode hydration.
          </p>
        </div>
      </div>

      {/* Section Switcher Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          padding: '6px',
          borderRadius: '14px',
          backgroundColor: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.08)',
          marginBottom: '22px',
        }}
      >
        {[
          { id: 'year' as const, label: 'Year & Time-Range Importer', icon: Calendar },
          { id: 'enricher' as const, label: 'Smart Batch Enricher (Multi-Genre)', icon: Zap },
          { id: 'imdb' as const, label: 'IMDb Top 100 / 200 / 500', icon: Crown },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 18px',
                borderRadius: '10px',
                border: active ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid transparent',
                backgroundColor: active ? 'rgba(245, 197, 24, 0.16)' : 'transparent',
                color: active ? '#F5C518' : '#D1D5DB',
                fontSize: '13.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: YEAR & TIME-RANGE IMPORTER                                    */}
      {/* ==================================================================== */}
      {activeTab === 'year' && (
        <div>
          <JobProgressCard
            title="Year / Time-Range Bulk Import"
            job={jobs?.year_import || null}
            onStop={() => handleStopJob('year_import')}
          />

          <div style={{ ...cardStyle, marginBottom: '20px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Calendar size={19} color="#F5C518" />
              <span>1-Click Year / Time-Range Filter Controls</span>
            </h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '16px' }}>
              {/* Content Type */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Content Type
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                  {(['MOVIE', 'SERIES', 'BOTH'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setYearType(t)}
                      style={{
                        padding: '8px 6px',
                        borderRadius: '8px',
                        border: yearType === t ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: yearType === t ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: yearType === t ? '#F5C518' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t === 'MOVIE' ? 'Movies' : t === 'SERIES' ? 'Web Series' : 'Both'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick Time Range Presets */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Quick Time Range
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {[
                    { id: '1Y' as const, label: 'Last 1 Yr' },
                    { id: '3Y' as const, label: 'Last 3 Yr' },
                    { id: '5Y' as const, label: 'Last 5 Yr' },
                    { id: 'CUSTOM' as const, label: 'Custom' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setTimePreset(p.id)}
                      style={{
                        padding: '8px 4px',
                        borderRadius: '8px',
                        border: timePreset === p.id ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: timePreset === p.id ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: timePreset === p.id ? '#F5C518' : '#D1D5DB',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Language */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Original Language
                </label>
                <select
                  value={yearLang}
                  onChange={(e) => setYearLang(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#1B1B27',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: '#FFFFFF',
                    fontSize: '13px',
                  }}
                >
                  <option value="ALL">All Languages</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="en">English (en)</option>
                  <option value="ta">Tamil (ta)</option>
                  <option value="te">Telugu (te)</option>
                  <option value="ml">Malayalam (ml)</option>
                  <option value="kn">Kannada (kn)</option>
                  <option value="ko">Korean (ko)</option>
                  <option value="ja">Japanese (ja)</option>
                  <option value="es">Spanish (es)</option>
                </select>
              </div>

              {/* Min Rating & Votes */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                    Min Rating
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={9.5}
                    value={yearMinRating}
                    onChange={(e) => setYearMinRating(Number(e.target.value) || 0)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                    Min Votes
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={25}
                    value={yearMinVotes}
                    onChange={(e) => setYearMinVotes(Number(e.target.value) || 0)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Specific Year Multi-Select Pills */}
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                Specific Years (2026 down to 2000 — click to multi-select)
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {YEAR_OPTIONS.map((yr) => {
                  const selected = timePreset === 'CUSTOM' && selectedYears.includes(yr);
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => toggleYearPill(yr)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '7px',
                        border: selected ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.1)',
                        backgroundColor: selected ? 'rgba(245,197,24,0.2)' : 'rgba(255,255,255,0.04)',
                        color: selected ? '#F5C518' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {yr}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={yearExcludeSerials}
                  onChange={(e) => setYearExcludeSerials(e.target.checked)}
                />
                <span>Exclude Soap / Reality / Talk / News serials</span>
              </label>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleFetchYearPreview}
                  disabled={yearPreviewing}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '10px 18px',
                    borderRadius: '10px',
                    border: '1px solid rgba(96, 165, 250, 0.45)',
                    backgroundColor: 'rgba(59, 130, 246, 0.16)',
                    color: '#93C5FD',
                    fontSize: '13.5px',
                    fontWeight: 800,
                    cursor: yearPreviewing ? 'wait' : 'pointer',
                  }}
                >
                  {yearPreviewing ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                  <span>{yearPreviewing ? 'Fetching TMDB...' : 'Fetch / Preview Titles'}</span>
                </button>

                {yearPreviewItems.some((i) => !i.alreadyInDb) && (
                  <button
                    type="button"
                    onClick={() => handleStartYearImport(true)}
                    disabled={startingYearImport || Boolean(jobs?.year_import?.running)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 20px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: '#F5C518',
                      color: '#0E0E12',
                      fontSize: '13.5px',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    <Zap size={16} />
                    <span>
                      1-Click Import All New Titles ({yearPreviewStats?.newCount || 0})
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Preview Results Grid */}
          {yearPreviewItems.length > 0 && (
            <div style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>
                  Preview Results: {yearPreviewStats?.totalMatched} matched &bull;{' '}
                  <span style={{ color: '#34D399' }}>{yearPreviewStats?.newCount} New</span> &bull;{' '}
                  <span style={{ color: '#9CA3AF' }}>{yearPreviewStats?.existingCount} Already in DB</span>
                </div>
                {selectedKeys.size > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartYearImport(false)}
                    disabled={startingYearImport || Boolean(jobs?.year_import?.running)}
                    style={{
                      padding: '8px 16px',
                      borderRadius: '8px',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      backgroundColor: 'rgba(16, 185, 129, 0.16)',
                      color: '#34D399',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Import Selected ({selectedKeys.size})
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: '12px' }}>
                {yearPreviewItems.map((item) => {
                  const key = `${item.type}:${item.tmdbId}`;
                  const checked = selectedKeys.has(key);
                  return (
                    <div
                      key={key}
                      onClick={() => !item.alreadyInDb && handleToggleItemKey(key)}
                      style={{
                        borderRadius: '12px',
                        overflow: 'hidden',
                        backgroundColor: 'rgba(255,255,255,0.03)',
                        border: item.alreadyInDb
                          ? '1px solid rgba(255,255,255,0.08)'
                          : checked
                          ? '1px solid rgba(245,197,24,0.65)'
                          : '1px solid rgba(255,255,255,0.12)',
                        opacity: item.alreadyInDb ? 0.6 : 1,
                        cursor: item.alreadyInDb ? 'default' : 'pointer',
                      }}
                    >
                      <div style={{ position: 'relative', aspectRatio: '2 / 3', backgroundColor: '#0A0A0F' }}>
                        <img
                          src={item.posterUrl}
                          alt={item.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                        <span
                          style={{
                            position: 'absolute',
                            top: '8px',
                            left: '8px',
                            padding: '3px 8px',
                            borderRadius: '999px',
                            fontSize: '10.5px',
                            fontWeight: 800,
                            backgroundColor: item.alreadyInDb ? 'rgba(107, 114, 128, 0.9)' : 'rgba(16, 185, 129, 0.92)',
                            color: '#FFFFFF',
                          }}
                        >
                          {item.alreadyInDb ? 'Already in DB' : 'New'}
                        </span>
                        {!item.alreadyInDb && (
                          <div
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '8px',
                              width: '22px',
                              height: '22px',
                              borderRadius: '6px',
                              backgroundColor: checked ? '#F5C518' : 'rgba(0,0,0,0.6)',
                              border: '1px solid rgba(255,255,255,0.4)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#0E0E12',
                            }}
                          >
                            {checked && <Check size={14} strokeWidth={3} />}
                          </div>
                        )}
                      </div>
                      <div style={{ padding: '10px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '3px' }}>
                          {item.type === 'SERIES' ? 'Series' : 'Movie'} &bull; {item.year} &bull; ★ {item.rating}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: SMART BATCH ENRICHER (MULTI-GENRE BACKGROUND IMPORTER)      */}
      {/* ==================================================================== */}
      {activeTab === 'enricher' && (
        <div>
          <JobProgressCard
            title="Smart Batch Enricher Background Job"
            job={jobs?.smart_enrich || null}
            onStop={() => handleStopJob('smart_enrich')}
          />

          <div style={cardStyle}>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={19} color="#F5C518" />
              <span>Smart Batch Enricher — Multi-Category / Genre Background Importer</span>
            </h2>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 18px' }}>
              Adds an exact target count of NEW missing titles strictly matching your selected genres/categories asynchronously in the background.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '18px' }}>
              {/* Content Type */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Content Type
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {(['MOVIE', 'SERIES', 'BOTH'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setEnrichType(t)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '9px',
                        border: enrichType === t ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: enrichType === t ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: enrichType === t ? '#F5C518' : '#D1D5DB',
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

              {/* Target Count */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Exact Target New Titles to Add
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                  {[10, 25, 50, 100, 250, 500].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setEnrichTargetCount(cnt)}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: enrichTargetCount === cnt ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.1)',
                        backgroundColor: enrichTargetCount === cnt ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: enrichTargetCount === cnt ? '#F5C518' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={enrichTargetCount}
                  onChange={(e) => setEnrichTargetCount(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: '#FFFFFF',
                    fontSize: '13.5px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {/* Multi-Select Categories / Genres */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF' }}>
                  Multi-Select Categories / Genres ({enrichGenres.length === 0 ? 'All Genres' : `${enrichGenres.length} Selected — Strictly Enforced`})
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setEnrichGenres(supportedGenres)}
                    style={{ background: 'none', border: 'none', color: '#93C5FD', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnrichGenres([])}
                    style={{ background: 'none', border: 'none', color: '#9CA3AF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Clear (All Genres)
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {supportedGenres.map((genre) => {
                  const selected = enrichGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => toggleEnrichGenre(genre)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 13px',
                        borderRadius: '999px',
                        border: selected ? '1px solid #10B981' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: selected ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255,255,255,0.04)',
                        color: selected ? '#34D399' : '#D1D5DB',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {selected && <Check size={13} />}
                      <span>{genre}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={enrichExcludeSerials}
                  onChange={(e) => setEnrichExcludeSerials(e.target.checked)}
                />
                <span>Skip TV Serials (Soap / Reality / Talk / News)</span>
              </label>

              <button
                type="button"
                onClick={handleStartSmartEnricher}
                disabled={startingEnrich || Boolean(jobs?.smart_enrich?.running)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '11px 22px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: jobs?.smart_enrich?.running ? 'rgba(16, 185, 129, 0.25)' : '#10B981',
                  color: jobs?.smart_enrich?.running ? '#A7F3D0' : '#052E16',
                  fontSize: '14px',
                  fontWeight: 900,
                  cursor: jobs?.smart_enrich?.running ? 'not-allowed' : 'pointer',
                }}
              >
                {jobs?.smart_enrich?.running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                <span>{jobs?.smart_enrich?.running ? 'Background Enrichment Running...' : 'Start Background Enrichment'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: IMDb TOP 100 / 200 / 500 IMPORTER                             */}
      {/* ==================================================================== */}
      {activeTab === 'imdb' && (
        <div>
          <JobProgressCard
            title={`IMDb Top ${imdbTier} Background Importer`}
            job={jobs?.imdb_top || null}
            onStop={() => handleStopJob('imdb_top')}
          />

          <div style={{ ...cardStyle, marginBottom: '20px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Crown size={19} color="#F5C518" />
              <span>IMDb Top 100 / 200 / 500 Importer</span>
            </h2>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '0 0 18px' }}>
              Resolve highest-rated cinema &amp; series with high vote-count verification, deduplicate against Neon Postgres, and hydrate all missing seasons &amp; episodes automatically.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '18px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  List Type
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {[
                    { id: 'MOVIE' as const, label: 'IMDb Top Movies' },
                    { id: 'SERIES' as const, label: 'IMDb Top Series' },
                    { id: 'BOTH' as const, label: 'Both' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setImdbType(opt.id)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '9px',
                        border: imdbType === opt.id ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: imdbType === opt.id ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: imdbType === opt.id ? '#F5C518' : '#D1D5DB',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '6px' }}>
                  Tier Selector
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {([100, 200, 500] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setImdbTier(tier)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '9px',
                        border: imdbTier === tier ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: imdbTier === tier ? 'rgba(245,197,24,0.16)' : 'rgba(255,255,255,0.04)',
                        color: imdbTier === tier ? '#F5C518' : '#D1D5DB',
                        fontSize: '13px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Top {tier}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handlePreviewImdbTop}
                disabled={imdbPreviewing}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: '1px solid rgba(96, 165, 250, 0.45)',
                  backgroundColor: 'rgba(59, 130, 246, 0.16)',
                  color: '#93C5FD',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  cursor: imdbPreviewing ? 'wait' : 'pointer',
                }}
              >
                {imdbPreviewing ? <Loader2 size={16} className="animate-spin" /> : <Star size={16} />}
                <span>{imdbPreviewing ? 'Resolving Rankings...' : `Preview Top ${imdbTier}`}</span>
              </button>

              <button
                type="button"
                onClick={handleStartImdbImport}
                disabled={startingImdb || Boolean(jobs?.imdb_top?.running)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 22px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#F5C518',
                  color: '#0E0E12',
                  fontSize: '13.5px',
                  fontWeight: 900,
                  cursor: jobs?.imdb_top?.running ? 'not-allowed' : 'pointer',
                }}
              >
                {jobs?.imdb_top?.running ? <Loader2 size={16} className="animate-spin" /> : <Database size={16} />}
                <span>
                  {jobs?.imdb_top?.running ? `Importing Top ${imdbTier}...` : `Import All Missing Top ${imdbTier} Titles`}
                </span>
              </button>
            </div>
          </div>

          {imdbPreviewItems.length > 0 && (
            <div style={cardStyle}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', marginBottom: '14px' }}>
                Top {imdbPreviewStats?.tier}: {imdbPreviewStats?.totalMatched} checked &bull;{' '}
                <span style={{ color: '#34D399' }}>{imdbPreviewStats?.newCount} Missing (Will Import)</span> &bull;{' '}
                <span style={{ color: '#9CA3AF' }}>{imdbPreviewStats?.existingCount} Already in DB</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '12px' }}>
                {imdbPreviewItems.slice(0, 60).map((item) => (
                  <div
                    key={`${item.type}:${item.tmdbId}`}
                    style={{
                      borderRadius: '12px',
                      overflow: 'hidden',
                      backgroundColor: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      opacity: item.alreadyInDb ? 0.65 : 1,
                    }}
                  >
                    <div style={{ position: 'relative', aspectRatio: '2 / 3', backgroundColor: '#0A0A0F' }}>
                      <img src={item.posterUrl} alt={item.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                      <span
                        style={{
                          position: 'absolute',
                          top: '8px',
                          left: '8px',
                          padding: '3px 8px',
                          borderRadius: '999px',
                          fontSize: '10.5px',
                          fontWeight: 800,
                          backgroundColor: item.alreadyInDb ? 'rgba(107, 114, 128, 0.9)' : 'rgba(16, 185, 129, 0.92)',
                          color: '#FFFFFF',
                        }}
                      >
                        {item.alreadyInDb ? 'Already in DB' : 'New'}
                      </span>
                    </div>
                    <div style={{ padding: '10px' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '3px' }}>
                        {item.type === 'SERIES' ? 'Series' : 'Movie'} &bull; {item.year} &bull; ★ {item.rating}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
