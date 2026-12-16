import React from 'react';
import { Logo } from '../../components/common/Logo';
import { Footer } from '../../components/common/Footer';
import { useApp } from '../../context/AppContext';
import { ArrowLeft, LogIn } from 'lucide-react';

interface LegalPageLayoutProps {
  title: string;
  subtitle?: string;
  activePath: string;
  onNavigate: (tab: string, param?: string) => void;
  children: React.ReactNode;
}

const NAV_LINKS: Array<{ tab: string; path: string; label: string }> = [
  { tab: 'about', path: '/about', label: 'About Us' },
  { tab: 'pricing', path: '/pricing', label: 'Pricing' },
  { tab: 'contact', path: '/contact', label: 'Contact Us' },
  { tab: 'privacy-policy', path: '/privacy-policy', label: 'Privacy Policy' },
  { tab: 'terms', path: '/terms', label: 'Terms' },
  { tab: 'refund-policy', path: '/refund-policy', label: 'Refund Policy' },
];

export const LegalPageLayout: React.FC<LegalPageLayoutProps> = ({
  title,
  subtitle,
  activePath,
  onNavigate,
  children,
}) => {
  const { isAuthenticated, openAuthModal } = useApp();

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#07070A',
        color: '#F3F4F6',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Clean Public Header */}
      {!isAuthenticated && (
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 50,
            backgroundColor: 'rgba(7, 7, 10, 0.92)',
            backdropFilter: 'blur(12px)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div
            style={{
              maxWidth: '1120px',
              margin: '0 auto',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                }}
                aria-label="Go to Flopshow Home"
              >
                <Logo size="md" />
              </button>
            </div>

            <nav
              aria-label="Public Compliance Navigation"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                flexWrap: 'wrap',
              }}
            >
              {NAV_LINKS.map((link) => {
                const isActive = activePath === link.path;
                return (
                  <a
                    key={link.path}
                    href={link.path}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(link.tab);
                    }}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: isActive ? 700 : 500,
                      color: isActive ? '#0E0E12' : '#D1D5DB',
                      backgroundColor: isActive ? '#F5A623' : 'transparent',
                      textDecoration: 'none',
                      transition: 'background-color 90ms ease, color 90ms ease',
                    }}
                  >
                    {link.label}
                  </a>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  onNavigate('discover');
                  openAuthModal();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: '1px solid rgba(245, 166, 35, 0.45)',
                  backgroundColor: 'rgba(245, 166, 35, 0.12)',
                  color: '#F5A623',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  marginLeft: '4px',
                }}
              >
                <LogIn size={14} />
                <span>Sign In</span>
              </button>
            </nav>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main
        style={{
          flex: 1,
          width: '100%',
          maxWidth: '960px',
          margin: '0 auto',
          padding: '28px 16px 48px',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ marginBottom: '22px' }}>
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              color: '#D1D5DB',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              marginBottom: '16px',
            }}
          >
            <ArrowLeft size={14} />
            <span>Back to Flopshow</span>
          </button>

          <h1
            style={{
              fontSize: 'clamp(26px, 4vw, 36px)',
              fontWeight: 900,
              color: '#FFFFFF',
              margin: '0 0 8px',
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            {title}
          </h1>
          {subtitle && (
            <p
              style={{
                fontSize: '14.5px',
                color: '#9CA3AF',
                margin: 0,
                lineHeight: 1.6,
              }}
            >
              {subtitle}
            </p>
          )}
        </div>

        <div
          style={{
            backgroundColor: '#111117',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            padding: 'clamp(20px, 3.5vw, 34px)',
            lineHeight: 1.7,
            fontSize: '14.5px',
            color: '#D1D5DB',
          }}
        >
          {children}
        </div>
      </main>

      {!isAuthenticated && <Footer onNavigate={onNavigate} />}
    </div>
  );
};
