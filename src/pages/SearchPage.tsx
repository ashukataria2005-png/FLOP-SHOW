import React, { useState, useMemo, useEffect, useRef } from 'react';
import { GENRE_LIST } from '../data/catalog';
import { ContentItem } from '../types/content';
import { ContentCard } from '../components/cards/ContentCard';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { Search as SearchIcon, X, Film, Tv, Gift, Clock, Loader2 } from 'lucide-react';

interface SearchPageProps {
  onSelectItem: (item: ContentItem) => void;
  initialFilter?: string;
}

export const SearchPage: React.FC<SearchPageProps> = ({ onSelectItem, initialFilter }) => {
  const { catalog, searchHistory, addSearchHistory, removeSearchHistoryItem, purchases, watchProgress } = useApp();
  const activeCatalog = catalog || [];
  const [query, setQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>(() => {
    return initialFilter === 'free' ? 'free' : 'all';
  });

  // Debounced search + server-side pagination state
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [serverItems, setServerItems] = useState<ContentItem[] | null>(null);
  const [serverTotal, setServerTotal] = useState<number>(0);
  const [serverFreeCount, setServerFreeCount] = useState<number>(0);
  const [serverHasMore, setServerHasMore] = useState<boolean>(false);
  const [serverLoading, setServerLoading] = useState<boolean>(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, selectedGenre, priceFilter]);

  useEffect(() => {
    let cancelled = false;
    setServerLoading(true);
    api.content
      .searchPaginated(debouncedQuery.trim(), {
        type: typeFilter === 'movie' ? 'MOVIE' : typeFilter === 'series' ? 'SERIES' : undefined,
        genre: selectedGenre !== 'All' ? selectedGenre : undefined,
        price: priceFilter,
        page,
        limit: 30,
      })
      .then(res => {
        if (cancelled) return;
        setServerTotal(res.total);
        if (res.freeCount > 0) setServerFreeCount(res.freeCount);
        setServerHasMore(res.hasMore);
        setServerItems(prev => {
          if (page <= 1 || !prev) return res.items;
          const seen = new Set(prev.map(i => i.id));
          const merged = [...prev];
          for (const it of res.items) {
            if (!seen.has(it.id)) {
              seen.add(it.id);
              merged.push(it);
            }
          }
          return merged;
        });
      })
      .catch(() => {
        if (!cancelled && page === 1) setServerItems(null);
      })
      .finally(() => {
        if (!cancelled) setServerLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, typeFilter, selectedGenre, priceFilter, page]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target as Node)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter === 'free') {
      setPriceFilter('free');
    } else if (initialFilter === 'movie' || initialFilter === 'series') {
      setTypeFilter(initialFilter);
    } else if (initialFilter.startsWith('q:')) {
      try {
        setQuery(decodeURIComponent(initialFilter.slice(2)));
      } catch {
        setQuery(initialFilter.slice(2));
      }
      setTimeout(() => {
        const inputEl = searchWrapperRef.current?.querySelector('input');
        inputEl?.focus();
      }, 0);
    } else if (initialFilter.startsWith('genre:')) {
      const g = initialFilter.replace('genre:', '');
      const matched = GENRE_LIST.find(item => item.toLowerCase() === g.toLowerCase());
      setSelectedGenre(matched || g);
    } else {
      const matched = GENRE_LIST.find(item => item.toLowerCase() === initialFilter.toLowerCase());
      setSelectedGenre(matched || initialFilter);
    }
  }, [initialFilter]);

  // Filter local home pool for instant feedback, then display authoritative server-paginated results
  const localFilteredItems = useMemo(() => {
    const matched = activeCatalog.filter(item => {
      const matchesQuery =
        query.trim() === '' ||
        item.title.toLowerCase().includes(query.toLowerCase()) ||
        (item.tmdbId && String(item.tmdbId) === query.trim()) ||
        (item.tmdb_id && String(item.tmdb_id) === query.trim());

      const matchesType = typeFilter === 'all' || item.type === typeFilter;
      const matchesGenre =
        selectedGenre === 'All' ||
        (Array.isArray(item.genres) && item.genres.some(g => g.toLowerCase() === selectedGenre.toLowerCase()));
      const isItemFree = Boolean(item.isFree || item.price === 0);
      const matchesPrice =
        priceFilter === 'all' ||
        (priceFilter === 'free' && isItemFree) ||
        (priceFilter === 'paid' && !isItemFree);

      return matchesQuery && matchesType && matchesGenre && matchesPrice;
    });
    return matched.slice(0, 30);
  }, [query, typeFilter, selectedGenre, priceFilter, activeCatalog]);

  const filteredItems = useMemo(() => {
    const source = serverItems !== null ? serverItems : localFilteredItems;
    const ownedSet = new Set(purchases.filter(p => !p.isExpired).map(p => p.contentId));
    const continueSet = new Set(
      watchProgress
        .filter(wp => !wp.completed && ((wp.percent || 0) >= 5 || (wp.currentTime || 0) > 2))
        .map(wp => wp.contentId)
    );

    const priority: ContentItem[] = [];
    const rest: ContentItem[] = [];
    const seen = new Set<string>();
    for (const item of source) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (ownedSet.has(item.id) || continueSet.has(item.id)) {
        priority.push(item);
      } else {
        rest.push(item);
      }
    }
    return [...priority, ...rest];
  }, [serverItems, localFilteredItems, purchases, watchProgress]);

  const freeCountDisplay = useMemo(() => {
    if (serverFreeCount > 0) return serverFreeCount;
    return activeCatalog.filter(item => item.isFree || item.price === 0).length;
  }, [serverFreeCount, activeCatalog]);

  return (
    <div style={{ padding: '24px 20px', maxWidth: 'var(--max-width)', margin: '0 auto' }}>
      {/* Title */}
      <h1
        style={{
          fontSize: 'clamp(26px, 4vw, 36px)',
          fontWeight: 800,
          color: '#FFFFFF',
          marginBottom: '20px',
          letterSpacing: '-0.02em'
        }}
      >
        Search FLOPSHOW
      </h1>

      {/* Search Input Bar with Recent History Dropdown */}
      <div ref={searchWrapperRef} style={{ position: 'relative', marginBottom: '20px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            backgroundColor: 'var(--bg-surface)',
            border: isFocused ? '1.5px solid var(--brand-gold, #F5C518)' : '1.5px solid rgba(255, 255, 255, 0.12)',
            borderRadius: '16px',
            padding: '0 18px',
            height: '56px',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.4)',
            transition: 'border-color var(--transition-fast)'
          }}
          className="search-input-wrapper"
        >
          <SearchIcon size={22} color="var(--brand-gold)" style={{ marginRight: '14px', flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Search by movie, series, actor, or genre..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onKeyDown={e => {
              if (e.key === 'Enter' && query.trim()) {
                addSearchHistory(query.trim());
                setIsFocused(false);
              }
            }}
            style={{
              flex: 1,
              fontSize: '16px',
              color: '#FFFFFF',
              outline: 'none',
              border: 'none',
              background: 'transparent'
            }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              style={{ color: 'var(--text-muted)', padding: '4px', cursor: 'pointer', background: 'transparent', border: 'none' }}
              aria-label="Clear search"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Recent Search History Dropdown Overlay */}
        {isFocused && searchHistory.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              left: 0,
              right: 0,
              backgroundColor: '#13131C',
              border: '1.5px solid rgba(245, 197, 24, 0.25)',
              borderRadius: '16px',
              boxShadow: '0 12px 36px rgba(0, 0, 0, 0.75), 0 0 20px rgba(245, 197, 24, 0.08)',
              zIndex: 100,
              overflow: 'hidden',
              backdropFilter: 'blur(16px)'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px 8px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#9CA3AF', fontSize: '12px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                <Clock size={13} color="var(--brand-gold)" />
                <span>Recent Searches</span>
              </div>
              <span style={{ fontSize: '11px', color: '#6B7280' }}>
                {searchHistory.length} saved
              </span>
            </div>

            <div style={{ padding: '6px 0', maxHeight: '320px', overflowY: 'auto' }}>
              {searchHistory.map((item, idx) => (
                <div
                  key={`${item}-${idx}`}
                  onClick={() => {
                    setQuery(item);
                    addSearchHistory(item);
                    setIsFocused(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 18px',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease'
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.06)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                    <SearchIcon size={14} color="var(--brand-gold)" style={{ flexShrink: 0, opacity: 0.7 }} />
                    <span style={{ fontSize: '14px', color: '#E5E7EB', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item}
                    </span>
                  </div>

                  {/* Individual Item Deletion (✕ Button) */}
                  <button
                    onClick={e => {
                      e.stopPropagation();
                      removeSearchHistoryItem(item);
                    }}
                    title={`Remove "${item}" from history`}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#9CA3AF',
                      padding: '4px 6px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.color = '#EF4444';
                      e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.color = '#9CA3AF';
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Type Filter Pills: All / Free / Movies / Series */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', overflowX: 'auto', paddingBottom: '4px' }}>
        <button
          onClick={() => { setTypeFilter('all'); setPriceFilter('all'); }}
          className={`btn btn-sm ${typeFilter === 'all' && priceFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
        >
          All Content
        </button>

        <button
          onClick={() => setPriceFilter(prev => prev === 'free' ? 'all' : 'free')}
          className={`btn btn-sm ${priceFilter === 'free' ? 'btn-primary' : 'btn-secondary'}`}
          style={{
            borderColor: priceFilter === 'free' ? 'var(--brand-gold)' : 'rgba(16, 185, 129, 0.4)',
            backgroundColor: priceFilter === 'free' ? 'rgba(245, 166, 35, 0.25)' : 'rgba(16, 185, 129, 0.12)',
            color: priceFilter === 'free' ? 'var(--brand-gold)' : '#10B981',
            fontWeight: 700
          }}
        >
          <Gift size={15} />
          <span>100% Free</span>
        </button>

        <button
          onClick={() => setTypeFilter('movie')}
          className={`btn btn-sm ${typeFilter === 'movie' && priceFilter !== 'free' ? 'btn-primary' : 'btn-secondary'}`}
        >
          <Film size={15} />
          <span>Movies</span>
        </button>

        <button
          onClick={() => setTypeFilter('series')}
          className={`btn btn-sm ${typeFilter === 'series' && priceFilter !== 'free' ? 'btn-primary' : 'btn-secondary'}`}
        >
          <Tv size={15} />
          <span>Webseries</span>
        </button>
      </div>

      {/* Free Content Highlight Banner (when browsing all content) */}
      {query === '' && priceFilter === 'all' && freeCountDisplay > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 20px',
            borderRadius: '14px',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            marginBottom: '20px',
            flexWrap: 'wrap',
            gap: '12px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Gift size={22} color="#10B981" />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>
                Dedicated 100% Free Section
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Curated movies &amp; web series available completely free to stream without payments.
              </div>
            </div>
          </div>
          <button
            onClick={() => setPriceFilter('free')}
            className="btn btn-sm"
            style={{
              backgroundColor: '#10B981',
              color: '#07070A',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Show Free Only
          </button>
        </div>
      )}

      {/* Genre Filter Pills */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          overflowX: 'auto',
          paddingBottom: '12px',
          marginBottom: '24px',
          scrollbarWidth: 'none'
        }}
      >
        {GENRE_LIST.map(genre => {
          const isSelected = selectedGenre === genre;
          return (
            <button
              key={genre}
              onClick={() => setSelectedGenre(genre)}
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-pill)',
                fontSize: '13px',
                fontWeight: isSelected ? 700 : 500,
                backgroundColor: isSelected ? 'rgba(245, 166, 35, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                color: isSelected ? 'var(--brand-gold)' : 'var(--text-secondary)',
                border: `1px solid ${isSelected ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.08)'}`,
                whiteSpace: 'nowrap',
                transition: 'all var(--transition-fast)'
              }}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {/* Result Count Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '18px',
          paddingBottom: '10px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <span style={{ fontSize: '14px', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          {priceFilter === 'free' && (
            <span style={{ color: '#10B981', fontWeight: 700 }}>[100% FREE]</span>
          )}
          <span>
            {query.trim()
              ? `Search Results for "${query.trim()}"`
              : priceFilter === 'free'
              ? 'Free Movies & Web Series'
              : typeFilter === 'movie'
              ? 'Browse Movies'
              : typeFilter === 'series'
              ? 'Browse Web Series'
              : 'Browse Catalog'}
          </span>
          {serverLoading && <Loader2 size={14} className="animate-spin" color="var(--brand-gold)" />}
        </span>

        {(query || typeFilter !== 'all' || selectedGenre !== 'All' || priceFilter !== 'all') && (
          <button
            onClick={() => {
              setQuery('');
              setTypeFilter('all');
              setSelectedGenre('All');
              setPriceFilter('all');
            }}
            style={{ fontSize: '13px', color: 'var(--brand-gold)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Results Grid - Compact 3-4 cards per row on mobile (< 640px) */}
      {filteredItems.length > 0 ? (
        <>
          <div className="search-results-grid">
            {filteredItems.map(item => (
              <ContentCard
                key={item.id}
                item={item}
                compact
                onSelect={selected => {
                  if (query.trim()) addSearchHistory(query.trim());
                  onSelectItem(selected);
                }}
              />
            ))}
          </div>

          {serverHasMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '28px' }}>
              <button
                type="button"
                disabled={serverLoading}
                onClick={() => setPage(prev => prev + 1)}
                className="btn btn-secondary btn-lg"
                style={{ minWidth: '200px', gap: '8px' }}
              >
                {serverLoading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Loading more...</span>
                  </>
                ) : (
                  <span>Load More ({filteredItems.length} of {serverTotal})</span>
                )}
              </button>
            </div>
          )}
        </>
      ) : (
        /* No-results empty state */
        <div
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            backgroundColor: 'rgba(22, 22, 34, 0.3)',
            borderRadius: '20px',
            border: '1px dashed rgba(255, 255, 255, 0.1)',
            marginTop: '20px'
          }}
        >
          <div
            style={{
              width: '60px',
              height: '60px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--text-muted)'
            }}
          >
            <SearchIcon size={28} />
          </div>
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '8px' }}>
            No stories found matching your search
          </h3>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', maxWidth: '400px', margin: '0 auto 20px' }}>
            Try searching for another keyword, adjusting your genre filter, or explore our curated collections on the Discover page.
          </p>
          <button
            onClick={() => {
              setQuery('');
              setTypeFilter('all');
              setSelectedGenre('All');
            }}
            className="btn btn-secondary"
          >
            Clear Search
          </button>
        </div>
      )}

      <style>{`
        .search-results-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }
        @media (min-width: 480px) {
          .search-results-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
          }
        }
        @media (min-width: 768px) {
          .search-results-grid {
            grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
            gap: 16px;
          }
        }
        @media (min-width: 1024px) {
          .search-results-grid {
            grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
            gap: 20px;
          }
        }
      `}</style>
    </div>
  );
};
