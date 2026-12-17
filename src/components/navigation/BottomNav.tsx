import React from 'react';
import {
  Menu,
  Compass,
  Home,
  Search,
  Film,
  Tv,
  Crown,
  Bookmark,
  User,
  Gift,
  Sparkles,
  MessageSquarePlus,
  Zap,
  type LucideProps,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { BottomNavIconName, DEFAULT_BOTTOM_NAV } from '../../utils/customizationConfig';

interface BottomNavProps {
  currentTab: string;
  onNavigate: (tab: string) => void;
}

const ICON_MAP: Record<BottomNavIconName, React.ComponentType<LucideProps>> = {
  Menu,
  Compass,
  Home,
  Search,
  Film,
  Tv,
  Crown,
  Bookmark,
  User,
  Gift,
  Sparkles,
  MessageSquarePlus,
  Zap,
};

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onNavigate }) => {
  const {
    plansEnabled,
    isMobileMenuOpen,
    toggleMobileMenu,
    closeMobileMenu,
    bottomNavConfig,
    openRequestModal,
  } = useApp();

  const items = (Array.isArray(bottomNavConfig) && bottomNavConfig.length > 0 ? bottomNavConfig : DEFAULT_BOTTOM_NAV)
    .filter((item) => {
      if (!item.visible) return false;
      if (item.route === 'plans' && !plansEnabled) return false;
      return true;
    })
    .sort((a, b) => a.order - b.order);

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
        touchAction: 'manipulation',
      }}
    >
      {items.map((item) => {
        const Icon = ICON_MAP[item.icon] || Compass;
        const isDrawer = item.type === 'drawer';
        const isActive = isDrawer
          ? isMobileMenuOpen
          : !isMobileMenuOpen && currentTab === item.route;

        const handleClick = () => {
          if (isDrawer) {
            toggleMobileMenu();
            return;
          }
          if (isMobileMenuOpen) closeMobileMenu();
          if (item.route === 'requests') {
            openRequestModal();
            return;
          }
          onNavigate(item.route.replace(/^\//, '') || 'discover');
        };

        return (
          <button
            type="button"
            key={item.id}
            onClick={handleClick}
            className={isDrawer ? 'bottom-nav-hamburger-btn' : undefined}
            aria-label={isDrawer ? 'Open navigation menu' : item.label}
            aria-expanded={isDrawer ? isMobileMenuOpen : undefined}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '6px 2px',
              flex: 1,
              minWidth: 0,
              maxWidth: '92px',
              color: isActive ? 'var(--brand-gold)' : 'var(--text-muted)',
              transition: 'transform var(--transition-fast), color var(--transition-fast)',
              userSelect: 'none',
              touchAction: 'manipulation',
            }}
          >
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'transform var(--transition-fast)',
              }}
            >
              <Icon
                size={21}
                strokeWidth={isActive ? 2.3 : 1.7}
                style={{
                  color: isActive ? 'var(--brand-gold)' : 'currentColor',
                  filter: isActive ? 'drop-shadow(0 0 6px rgba(245, 166, 35, 0.4))' : 'none',
                }}
              />
            </div>
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: isActive ? 700 : 500,
                letterSpacing: '0.01em',
                lineHeight: 1,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '100%',
              }}
            >
              {item.label}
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
