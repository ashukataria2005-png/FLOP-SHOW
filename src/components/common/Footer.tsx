import React from 'react';
import { useApp } from '../../context/AppContext';
import { Logo } from './Logo';
import { Mail, Phone, MapPin } from 'lucide-react';

interface FooterProps {
  onNavigate?: (tab: string, param?: string) => void;
  compact?: boolean;
}

export const FOOTER_POLICY_LINKS: Array<{ tab: string; path: string; label: string }> = [
  { tab: 'about', path: '/about', label: 'About Us' },
  { tab: 'pricing', path: '/pricing', label: 'Pricing' },
  { tab: 'contact', path: '/contact', label: 'Contact Us' },
  { tab: 'privacy-policy', path: '/privacy-policy', label: 'Privacy Policy' },
  { tab: 'terms', path: '/terms', label: 'Terms & Conditions' },
  { tab: 'refund-policy', path: '/refund-policy', label: 'Refund & Cancellation Policy' },
];

const BROWSE_LINKS: Array<{ tab: string; path: string; label: string }> = [
  { tab: 'discover', path: '/', label: 'Home & Discover' },
  { tab: 'movies', path: '/movies', label: 'Movies' },
  { tab: 'series', path: '/series', label: 'Web Series' },
  { tab: 'plans', path: '/plans', label: 'VIP Plans & Passes' },
  { tab: 'search', path: '/search', label: 'Explore All' },
];

export const Footer: React.FC<FooterProps> = ({ onNavigate, compact = false }) => {
  const { supportEmail, supportPhone, businessAddress, isAuthenticated } = useApp();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, tab: string, path: string) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(tab);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      return;
    }
    if (typeof window !== 'undefined') {
      e.preventDefault();
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  if (compact) {
    return (
      <footer
        style={{
          width: '100%',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          backgroundColor: '#09090b',
          padding: '18px 16px 14px',
          marginTop: '16px',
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
            gap: '10px',
            textAlign: 'center',
          }}
        >
          <nav
            aria-label="Footer Policy Links"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px 18px',
            }}
          >
            {FOOTER_POLICY_LINKS.map((link) => (
              <a
                key={link.path}
                href={link.path}
                onClick={(e) => handleClick(e, link.tab, link.path)}
                style={{
                  color: '#D1D5DB',
                  fontSize: '12px',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
            © {new Date().getFullYear()} <strong>Flopshow</strong> &bull; {businessAddress || 'Rohtak, Haryana, India'}
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      style={{
        width: '100%',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        backgroundColor: '#09090b',
        padding: isAuthenticated
          ? '42px 24px calc(88px + env(safe-area-inset-bottom, 0px))'
          : '42px 24px 34px',
        marginTop: 'auto',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: '1240px', margin: '0 auto' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '30px',
            paddingBottom: '28px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          {/* Brand Column */}
          <div>
            <div style={{ marginBottom: '12px' }}>
              <Logo
                size="sm"
                onClick={() => {
                  if (onNavigate) onNavigate('discover');
                }}
              />
            </div>
            <p
              style={{
                fontSize: '13px',
                color: '#9CA3AF',
                lineHeight: 1.6,
                margin: 0,
                maxWidth: '280px',
              }}
            >
              Ad-free HD streaming across blockbuster Bollywood, Hollywood, and original web series with instant access.
            </p>
          </div>

          {/* Browse Column */}
          <div>
            <h3
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#FFFFFF',
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                margin: '0 0 12px',
              }}
            >
              Browse
            </h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {BROWSE_LINKS.map((link) => (
                <li key={link.tab}>
                  <a
                    href={link.path}
                    onClick={(e) => handleClick(e, link.tab, link.path)}
                    style={{
                      color: '#A1A1AA',
                      fontSize: '13px',
                      fontWeight: 500,
                      textDecoration: 'none',
                      transition: 'color 120ms ease',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = '#F5A623'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = '#A1A1AA'; }}
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Policies Column */}
          <div>
            <h3
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#FFFFFF',
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                margin: '0 0 12px',
              }}
            >
              Legal &amp; Policies
            </h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {FOOTER_POLICY_LINKS.map((link) => (
                <li key={link.path}>
                  <a
                    href={link.path}
                    onClick={(e) => handleClick(e, link.tab, link.path)}
                    style={{
                      color: '#A1A1AA',
                      fontSize: '13px',
                      fontWeight: 500,
                      textDecoration: 'none',
                      transition: 'color 120ms ease',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = '#F5A623'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = '#A1A1AA'; }}
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Support & Help Column */}
          <div>
            <h3
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#FFFFFF',
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                margin: '0 0 12px',
              }}
            >
              Support &amp; Help
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#A1A1AA' }}>
              <a
                href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: '#F5A623',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                <Mail size={14} />
                <span>{supportEmail || 'support@flopshow.tv'}</span>
              </a>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <Phone size={14} color="#9CA3AF" />
                <span>{supportPhone || '+91 98120 00000'}</span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '8px' }}>
                <MapPin size={14} color="#9CA3AF" style={{ marginTop: '2px', flexShrink: 0 }} />
                <span>{businessAddress || 'Rohtak, Haryana, India'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div
          style={{
            paddingTop: '20px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '12px',
            color: '#71717A',
          }}
        >
          <span>
            © {new Date().getFullYear()} <strong style={{ color: '#D4D4D8' }}>Flopshow</strong> (Sole Proprietorship). All rights reserved.
          </span>
          <span>Operated from {businessAddress || 'Rohtak, Haryana, India'}</span>
        </div>
      </div>
    </footer>
  );
};
