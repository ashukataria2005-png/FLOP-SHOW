import React from 'react';
import { Menu, Compass, Search, Crown, Bookmark, User } from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const { plansEnabled, isMobileMenuOpen, toggleMobileMenu, closeMobileMenu } = useApp();

  const tabs = [
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'search', label: 'Search', icon: Search },
    ...(plansEnabled ? [{ id: 'plans', label: 'All Plans', icon: Crown }] : []),
    { id: 'library', label: 'My Library', icon: Bookmark },
    { id: 'profile', label: 'Profile', icon: User }
  ];

  return (
    <nav
      className="mobile-bottom-nav"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        minHeight: 'var(--bottom-nav-height)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        backgroundColor: 'rgba(10, 10, 15, 0.94)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-around',
        zIndex: 100,
        paddingLeft: '4px',
        paddingRight: '4px',
        touchAction: 'manipulation'
      }}
    >
      {/* Leftmost Hamburger Menu Button */}
      <button
        type="button"
        onClick={toggleMobileMenu}
        className="bottom-nav-hamburger-btn"
        aria-label="Open navigation menu"
        aria-expanded={isMobileMenuOpen}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '4px',
          padding: '6px 2px',
          flex: 1,
          minWidth: 0,
          maxWidth: '84px',
          color: isMobileMenuOpen ? 'var(--brand-gold)' : 'var(--text-muted)',
          transition: 'transform var(--transition-fast), color var(--transition-fast)',
          userSelect: 'none',
          touchAction: 'manipulation'
        }}
      >
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'transform var(--transition-fast)'
          }}
        >
          <Menu
            size={21}
            strokeWidth={isMobileMenuOpen ? 2.3 : 1.7}
            style={{
              color: isMobileMenuOpen ? 'var(--brand-gold)' : 'currentColor',
              filter: isMobileMenuOpen ? 'drop-shadow(0 0 6px rgba(245, 166, 35, 0.4))' : 'none'
            }}
          />
        </div>
        <span
          style={{
            fontSize: '10.5px',
            fontWeight: isMobileMenuOpen ? 700 : 500,
            letterSpacing: '0.01em',
            lineHeight: 1,
            whiteSpace: 'nowrap'
          }}
        >
          Menu
        </span>
      </button>

      {tabs.map(tab => {
        const Icon = tab.icon;
        const isActive = !isMobileMenuOpen && currentTab === tab.id;

        return (
          <button
            type="button"
            key={tab.id}
            onClick={() => {
              if (isMobileMenuOpen) closeMobileMenu();
              onNavigate(tab.id);
            }}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '6px 2px',
              flex: 1,
              minWidth: 0,
              maxWidth: '84px',
              color: isActive ? 'var(--brand-gold)' : 'var(--text-muted)',
              transition: 'transform var(--transition-fast), color var(--transition-fast)',
              userSelect: 'none',
              touchAction: 'manipulation'
            }}
          >
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'transform var(--transition-fast)'
              }}
            >
              <Icon
                size={21}
                strokeWidth={isActive ? 2.3 : 1.7}
                style={{
                  color: isActive ? 'var(--brand-gold)' : 'currentColor',
                  filter: isActive ? 'drop-shadow(0 0 6px rgba(245, 166, 35, 0.4))' : 'none'
                }}
              />
            </div>
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: isActive ? 700 : 500,
                letterSpacing: '0.01em',
                lineHeight: 1,
                whiteSpace: 'nowrap'
              }}
            >
              {tab.label}
            </span>
          </button>
        );
      })}

      <style>{`
        @media (min-width: 900px) {
          .mobile-bottom-nav {
            display: none !important;
          }
        }
      `}</style>
    </nav>
  );
};

