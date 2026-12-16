import React from 'react';
import { useApp } from '../../context/AppContext';

interface FooterProps {
  onNavigate?: (tab: string, param?: string) => void;
  compact?: boolean;
}

const FOOTER_LINKS: Array<{ tab: string; path: string; label: string }> = [
  { tab: 'about', path: '/about', label: 'About Us' },
  { tab: 'pricing', path: '/pricing', label: 'Pricing' },
  { tab: 'contact', path: '/contact', label: 'Contact Us' },
  { tab: 'privacy-policy', path: '/privacy-policy', label: 'Privacy Policy' },
  { tab: 'terms', path: '/terms', label: 'Terms & Conditions' },
  { tab: 'refund-policy', path: '/refund-policy', label: 'Refund & Cancellation Policy' },
];

export const Footer: React.FC<FooterProps> = ({ onNavigate, compact = false }) => {
  const { supportEmail, businessAddress, isAuthenticated } = useApp();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, tab: string, path: string) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(tab);
      return;
    }
    if (typeof window !== 'undefined') {
      e.preventDefault();
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  return (
    <footer
      style={{
        width: '100%',
        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
        backgroundColor: compact ? 'transparent' : '#08080C',
        padding: compact
          ? '18px 16px 12px'
          : isAuthenticated
          ? '28px 20px calc(84px + env(safe-area-inset-bottom, 0px))'
          : '28px 20px 28px',
        marginTop: compact ? '16px' : 'auto',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          maxWidth: '1120px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
          textAlign: 'center',
        }}
      >
        <nav
          aria-label="Footer Compliance Links"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px 18px',
          }}
        >
          {FOOTER_LINKS.map((link) => (
            <a
              key={link.path}
              href={link.path}
              onClick={(e) => handleClick(e, link.tab, link.path)}
              style={{
                color: '#D1D5DB',
                fontSize: '12.5px',
                fontWeight: 600,
                textDecoration: 'none',
                transition: 'color 90ms ease',
              }}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div
          style={{
            fontSize: '11.5px',
            color: '#9CA3AF',
            lineHeight: 1.5,
          }}
        >
          © {new Date().getFullYear()} <strong>Flopshow</strong> (Sole Proprietorship) &bull;{' '}
          {businessAddress || 'Rohtak, Haryana, India'} &bull;{' '}
          <a
            href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
            style={{ color: '#F5A623', textDecoration: 'none' }}
          >
            {supportEmail || 'support@flopshow.tv'}
          </a>
        </div>
      </div>
    </footer>
  );
};
