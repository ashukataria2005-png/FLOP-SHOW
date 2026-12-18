import React, { useState, useEffect } from 'react';
import { Logo } from '../common/Logo';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { getSavedSocials, normalizeSocialUrl, openExternalSocialUrl, SocialLinks } from '../../utils/socials';
import {
  X,
  Compass,
  Search,
  Zap,
  Bookmark,
  Gift,
  User as UserIcon,
  Crown,
  ExternalLink,
  Send,
  Instagram,
  Facebook,
  Youtube,
  Twitter,
  Linkedin,
  Info,
  Tag,
  Mail,
  Shield,
  FileText,
  RotateCcw,
  Receipt,
  MessageSquarePlus
} from 'lucide-react';

import { ContentItem } from '../../types/content';

interface MobileMenuProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: string;
  onNavigate: (tab: string, param?: string) => void;
  onSelectItem?: (item: ContentItem) => void;
}

export const MobileMenu: React.FC<MobileMenuProps> = ({
  isOpen,
  onClose,
  currentTab,
  onNavigate,
  onSelectItem
}) => {
  const {
    user,
    catalog,
    hasActiveSubscription,
    hasActiveWatchPass,
    plansEnabled,
    openPlanSelector,
    openRequestModal,
    appBrandingIconUrl
  } = useApp();

  const [socials, setSocials] = useState<SocialLinks>(() => getSavedSocials());
  const [drawerSearch, setDrawerSearch] = useState('');
  const [remoteSearchResults, setRemoteSearchResults] = useState<ContentItem[]>([]);

  const searchQueryTrimmed = drawerSearch.trim().toLowerCase();
  const isSearchingInDrawer = searchQueryTrimmed.length > 0;

  useEffect(() => {
    if (!searchQueryTrimmed) {
      setRemoteSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api.content
        .searchPaginated(searchQueryTrimmed, { page: 1, limit: 14 })
        .then(res => {
          if (!cancelled) setRemoteSearchResults(res.items);
        })
        .catch(() => {});
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQueryTrimmed]);

  const liveSearchSuggestions = React.useMemo(() => {
    if (!searchQueryTrimmed) return [];
    const list = catalog || [];
    const localMatches = list.filter((item) => {
      const titleMatch = item.title?.toLowerCase().includes(searchQueryTrimmed);
      const genreMatch = Array.isArray(item.genres)
        ? item.genres.some((g) => g.toLowerCase().includes(searchQueryTrimmed))
        : false;
      const yearMatch = String(item.releaseYear || '').includes(searchQueryTrimmed);
      return Boolean(titleMatch || genreMatch || yearMatch);
    });
    const combined = [...remoteSearchResults, ...localMatches];
    const seen = new Set<string>();
    const deduped: ContentItem[] = [];
    for (const item of combined) {
      if (item && item.id && !seen.has(item.id)) {
        seen.add(item.id);
        deduped.push(item);
      }
    }
    return deduped
      .sort((a, b) => {
        const aTitle = (a.title || '').toLowerCase();
        const bTitle = (b.title || '').toLowerCase();
        const aStarts = aTitle.startsWith(searchQueryTrimmed) ? 2 : aTitle.includes(searchQueryTrimmed) ? 1 : 0;
        const bStarts = bTitle.startsWith(searchQueryTrimmed) ? 2 : bTitle.includes(searchQueryTrimmed) ? 1 : 0;
        if (bStarts !== aStarts) return bStarts - aStarts;
        return (b.rating || 0) - (a.rating || 0);
      })
      .slice(0, 14);
  }, [catalog, remoteSearchResults, searchQueryTrimmed]);

  const handleSelectSuggestion = (item: ContentItem) => {
    setDrawerSearch('');
    onClose();
    if (onSelectItem) {
      onSelectItem(item);
    } else {
      onNavigate('details', encodeURIComponent((item as any).slug || item.id));
    }
  };

  useEffect(() => {
    const handleUpdate = () => {
      setSocials(getSavedSocials());
    };
    window.addEventListener('flopshow_socials_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('flopshow_socials_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Lock background html/body scroll (preserving scrollY) & disable pull-to-refresh while hamburger drawer is open;
  // always clear cleanly on close/unmount and restore exact scrollY.
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;

    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overscrollBehaviorY = 'none';
    document.documentElement.style.overscrollBehaviorY = 'none';

    try {
      (window as any).AndroidBridge?.setPullToRefreshEnabled?.(false);
    } catch {
      // Ignore outside Android WebView
    }

    return () => {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.right = '';
      document.body.style.width = '';
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.overscrollBehaviorY = '';
      document.documentElement.style.overscrollBehaviorY = '';
      document.body.style.touchAction = '';
      document.body.style.pointerEvents = '';
      document.documentElement.style.pointerEvents = '';
      window.scrollTo(0, savedScrollY);
      try {
        (window as any).AndroidBridge?.setPullToRefreshEnabled?.(true);
      } catch {
        // Ignore outside Android WebView
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleNavClick = (tab: string, param?: string) => {
    onClose();
    if (tab === 'requests') {
      openRequestModal();
      return;
    }
    onNavigate(tab, param);
  };

  const handleDrawerSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = drawerSearch.trim();
    onClose();
    onNavigate('search', trimmed ? `q:${encodeURIComponent(trimmed)}` : undefined);
  };

  const navItems: Array<{ id: string; label: string; icon: React.ComponentType<{ size?: number | string; color?: string }>; badge?: string }> = [
    { id: 'discover', label: 'Discover & Featured', icon: Compass },
    { id: 'search', label: 'Explore & Search', icon: Search },
    { id: 'plans', label: 'VIP Plans & Passes', icon: Zap, badge: 'HOT' },
    { id: 'library', label: 'My Library', icon: Bookmark },
    { id: 'requests', label: 'Request Movie / Series', icon: MessageSquarePlus, badge: '1 HR' },
    { id: 'payment-history', label: 'Payment History', icon: Receipt },
    { id: 'rewards', label: 'Rewards & Social', icon: Gift },
    { id: 'bonus', label: 'Promo Codes', icon: Tag },
    { id: 'profile', label: 'My Account & Watchlist', icon: UserIcon },
    { id: 'about', label: 'About Us', icon: Info },
    { id: 'pricing', label: 'Pricing', icon: Tag },
    { id: 'contact', label: 'Contact Us', icon: Mail },
    { id: 'privacy-policy', label: 'Privacy Policy', icon: Shield },
    { id: 'terms', label: 'Terms & Conditions', icon: FileText },
    { id: 'refund-policy', label: 'Refund & Cancellation Policy', icon: RotateCcw },
  ];

  const socialPlatforms = [
    {
      name: 'Telegram',
      url: socials.telegram,
      icon: Send,
      color: '#229ED9',
      bg: 'rgba(34, 158, 217, 0.12)',
      border: 'rgba(34, 158, 217, 0.35)',
      description: 'Official Channel'
    },
    {
      name: 'Instagram',
      url: socials.instagram,
      icon: Instagram,
      color: '#E1306C',
      bg: 'rgba(225, 48, 108, 0.12)',
      border: 'rgba(225, 48, 108, 0.35)',
      description: '@flopshow'
    },
    {
      name: 'YouTube',
      url: socials.youtube,
      icon: Youtube,
      color: '#EF4444',
      bg: 'rgba(239, 68, 68, 0.12)',
      border: 'rgba(239, 68, 68, 0.35)',
      description: 'Trailers & Clips'
    },
    {
      name: 'X / Twitter',
      url: socials.twitter,
      icon: Twitter,
      color: '#E2E8F0',
      bg: 'rgba(255, 255, 255, 0.08)',
      border: 'rgba(255, 255, 255, 0.2)',
      description: 'Updates & News'
    },
    {
      name: 'Facebook',
      url: socials.facebook,
      icon: Facebook,
      color: '#3B82F6',
      bg: 'rgba(59, 130, 246, 0.12)',
      border: 'rgba(59, 130, 246, 0.35)',
      description: 'Community Page'
    },
    {
      name: 'LinkedIn',
      url: socials.linkedin,
      icon: Linkedin,
      color: '#0A66C2',
      bg: 'rgba(10, 102, 194, 0.12)',
      border: 'rgba(10, 102, 194, 0.35)',
      description: 'Company & Press'
    }
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1020,
        display: 'flex',
        overscrollBehavior: 'contain',
        animation: 'fadeIn 90ms cubic-bezier(0.2, 0, 0, 1)'
      }}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        onTouchMove={e => e.preventDefault()}
        onWheel={e => e.preventDefault()}
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          touchAction: 'none'
        }}
      />

      {/* Drawer Container */}
      <div
        style={{
          position: 'relative',
          width: '85%',
          maxWidth: '340px',
          height: '100%',
          maxHeight: '100dvh',
          backgroundColor: '#0C0C12',
          borderRight: '1px solid rgba(255, 255, 255, 0.1)',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 1,
          boxShadow: '10px 0 40px rgba(0, 0, 0, 0.8)',
          animation: 'slideFromLeft 110ms cubic-bezier(0.2, 0, 0, 1)',
          overflow: 'hidden',
        }}
      >
        {/* Header Bar inside Drawer */}
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'rgba(255, 255, 255, 0.02)',
            flexShrink: 0
          }}
        >
          <Logo size="sm" iconUrlOverride={appBrandingIconUrl} onClick={() => handleNavClick('discover')} />
          <button
            onClick={onClose}
            aria-label="Close menu"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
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

        {/* Dedicated Scrollable Drawer Body (free bi-directional scroll without triggering pull-to-refresh) */}
        <div
          className="menu-scroll-container flex-1 min-h-0 overflow-y-auto overscroll-y-contain"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            overscrollBehaviorY: 'contain',
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y',
            display: 'flex',
            flexDirection: 'column',
          }}
        >

        {/* User Card / Plan Status */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <div
            onClick={() => handleNavClick('profile')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '10px 12px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              cursor: 'pointer'
            }}
          >
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                backgroundColor: 'rgba(245, 166, 35, 0.15)',
                border: '1.5px solid var(--brand-gold, #F5C518)',
                color: 'var(--brand-gold, #F5C518)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '13px'
              }}
            >
              {user.avatarInitials || 'DU'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.email || 'Streaming Member'}
              </div>
              <div style={{ fontSize: '11px', color: '#9CA3AF', display: 'flex', alignItems: 'center', gap: '4px' }}>
                {hasActiveSubscription ? (
                  <span style={{ color: 'var(--brand-gold, #F5C518)', fontWeight: 700 }}>VIP Member</span>
                ) : hasActiveWatchPass ? (
                  <span style={{ color: '#10B981', fontWeight: 700 }}>Pass Active</span>
                ) : (
                  <span>Free Tier Account</span>
                )}
              </div>
            </div>
          </div>

          {/* Upgrade Banner in Drawer (hidden during live drawer search) */}
          {!isSearchingInDrawer && plansEnabled && !hasActiveSubscription && (
            <button
              onClick={() => {
                onClose();
                openPlanSelector();
              }}
              style={{
                width: '100%',
                marginTop: '10px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, rgba(245, 166, 35, 0.2) 0%, rgba(239, 68, 68, 0.2) 100%)',
                border: '1px solid rgba(245, 166, 35, 0.4)',
                color: 'var(--brand-gold, #F5C518)',
                fontSize: '12px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Crown size={14} />
              <span>Upgrade to VIP or Buy Pass</span>
            </button>
          )}
        </div>

        {/* Search Section: Strictly below Account/Gmail card and above Navigation */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <form onSubmit={handleDrawerSearchSubmit} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '11px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--brand-gold, #F5C518)',
                  pointerEvents: 'none'
                }}
              />
              <input
                type="text"
                value={drawerSearch}
                onChange={e => setDrawerSearch(e.target.value)}
                placeholder="Search movies, series..."
                aria-label="Search movies and series"
                style={{
                  width: '100%',
                  padding: drawerSearch ? '8px 32px 8px 33px' : '8px 10px 8px 33px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: '#FFFFFF',
                  fontSize: '15px',
                  fontWeight: 500,
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
              {drawerSearch && (
                <button
                  type="button"
                  onClick={() => setDrawerSearch('')}
                  aria-label="Clear search"
                  style={{
                    position: 'absolute',
                    right: '7px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    border: 'none',
                    backgroundColor: 'rgba(255, 255, 255, 0.14)',
                    color: '#E5E7EB',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="submit"
              aria-label="Go to search"
              style={{
                padding: '9px 12px',
                borderRadius: '10px',
                backgroundColor: 'var(--brand-gold, #F5C518)',
                color: '#0E0E12',
                fontSize: '12px',
                fontWeight: 800,
                border: 'none',
                cursor: 'pointer',
                flexShrink: 0,
                touchAction: 'manipulation'
              }}
            >
              Search
            </button>
          </form>
        </div>

        {/* Live Instant Search Suggestions (hides Navigation & Community options while typing) */}
        {isSearchingInDrawer ? (
          <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px' }}>
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Instant Suggestions ({liveSearchSuggestions.length})
              </span>
              <button
                type="button"
                onClick={() => setDrawerSearch('')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--brand-gold, #F5C518)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                Show Menu
              </button>
            </div>

            {liveSearchSuggestions.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: '#9CA3AF', fontSize: '13px', backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div>No titles matched "{drawerSearch.trim()}"</div>
                <button
                  type="button"
                  onClick={handleDrawerSearchSubmit}
                  style={{
                    marginTop: '10px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(245, 197, 24, 0.16)',
                    border: '1px solid rgba(245, 197, 24, 0.4)',
                    color: 'var(--brand-gold, #F5C518)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Open Full Search
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {liveSearchSuggestions.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      width: '100%',
                      padding: '7px 8px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.04)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background-color 90ms ease',
                      touchAction: 'manipulation',
                    }}
                  >
                    <img
                      src={item.posterUrl || item.backdropUrl || ''}
                      alt={item.title}
                      loading="lazy"
                      style={{
                        width: '40px',
                        height: '56px',
                        borderRadius: '6px',
                        objectFit: 'cover',
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', fontSize: '11px', color: '#9CA3AF' }}>
                        <span>{item.releaseYear || '—'}</span>
                        <span>•</span>
                        <span
                          style={{
                            fontSize: '9.5px',
                            fontWeight: 800,
                            padding: '1px 5px',
                            borderRadius: '4px',
                            textTransform: 'uppercase',
                            backgroundColor: item.type === 'series' ? 'rgba(99, 102, 241, 0.22)' : 'rgba(245, 197, 24, 0.16)',
                            color: item.type === 'series' ? '#A5B4FC' : 'var(--brand-gold, #F5C518)',
                          }}
                        >
                          {item.type === 'series' ? 'Series' : 'Movie'}
                        </span>
                        {item.rating ? <span style={{ color: '#F5C518', fontWeight: 700 }}>★ {item.rating.toFixed(1)}</span> : null}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
        <>
        {/* Navigation List */}
        <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.08em', padding: '4px 10px' }}>
            Navigation
          </span>
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: '9px',
                  backgroundColor: isActive ? 'rgba(245, 166, 35, 0.12)' : 'transparent',
                  border: isActive ? '1px solid rgba(245, 166, 35, 0.3)' : '1px solid transparent',
                  color: isActive ? 'var(--brand-gold, #F5C518)' : '#D1D5DB',
                  fontSize: '15px',
                  lineHeight: 1.35,
                  fontWeight: isActive ? 700 : 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.1s cubic-bezier(0.2, 0, 0, 1)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Icon size={16} color={isActive ? 'var(--brand-gold, #F5C518)' : '#9CA3AF'} />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    style={{
                      fontSize: '9px',
                      fontWeight: 800,
                      padding: '2px 5px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(245, 166, 35, 0.2)',
                      color: 'var(--brand-gold, #F5C518)',
                      letterSpacing: '0.04em'
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Community & Socials Section at the Bottom */}
        <div
          style={{
            marginTop: 'auto',
            padding: '18px 16px 28px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            backgroundColor: 'rgba(0, 0, 0, 0.3)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <span style={{ fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Community &amp; Socials
            </span>
            <span style={{ fontSize: '11px', color: '#10B981', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10B981' }} />
              Live Links
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '8px'
            }}
          >
            {socialPlatforms.map(platform => {
              const Icon = platform.icon;
              const platformKey = platform.name.toLowerCase().includes('telegram')
                ? 'telegram'
                : platform.name.toLowerCase().includes('instagram')
                  ? 'instagram'
                  : platform.name.toLowerCase().includes('facebook')
                    ? 'facebook'
                    : platform.name.toLowerCase().includes('youtube')
                      ? 'youtube'
                      : platform.name.toLowerCase().includes('linkedin')
                        ? 'linkedin'
                        : 'twitter';
              const cleanUrl = normalizeSocialUrl(platform.url, platformKey);
              const hasUrl = Boolean(cleanUrl);
              return (
                <a
                  key={platform.name}
                  href={hasUrl ? cleanUrl : '#'}
                  data-social-link="true"
                  target={hasUrl ? '_blank' : undefined}
                  rel={hasUrl ? 'noopener noreferrer' : undefined}
                  onClick={e => {
                    if (!hasUrl) {
                      e.preventDefault();
                      return;
                    }
                    openExternalSocialUrl(cleanUrl, e);
                  }}
                  title={hasUrl ? `Open ${platform.name}` : `${platform.name} link not configured`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: platform.bg,
                    border: `1px solid ${platform.border}`,
                    color: platform.color,
                    textDecoration: 'none',
                    fontSize: '13px',
                    fontWeight: 700,
                    transition: 'all 0.15s ease',
                    opacity: hasUrl ? 1 : 0.6
                  }}
                >
                  <Icon size={14} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {platform.name}
                  </span>
                  <ExternalLink size={10} style={{ opacity: 0.7, flexShrink: 0 }} />
                </a>
              );
            })}
          </div>

          <div style={{ marginTop: '14px', textAlign: 'center', fontSize: '10.5px', color: '#6B7280' }}>
            FLOPSHOW Streaming Platform © {new Date().getFullYear()}
          </div>
        </div>
        </>
        )}
        </div>
      </div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes slideFromLeft {
          from { transform: translateX(-100%); }
          to { transform: translateX(0); }
        }
      `}</style>
    </div>
  );
};
