import React from 'react';
import { useApp } from '../../context/AppContext';
import { Logo } from './Logo';
import {
  Mail,
  Phone,
  MapPin,
  Info,
  Tag,
  Shield,
  FileText,
  RotateCcw,
  Compass,
  Film,
  Tv,
  Zap,
  Search,
} from 'lucide-react';

interface FooterProps {
  onNavigate?: (tab: string, param?: string) => void;
  compact?: boolean;
}

export const FOOTER_POLICY_LINKS: Array<{
  tab: string;
  path: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; color?: string }>;
}> = [
  { tab: 'about', path: '/about', label: 'About Us', icon: Info },
  { tab: 'pricing', path: '/pricing', label: 'Pricing', icon: Tag },
  { tab: 'contact', path: '/contact', label: 'Contact Us', icon: Mail },
  { tab: 'privacy-policy', path: '/privacy-policy', label: 'Privacy Policy', icon: Shield },
  { tab: 'terms', path: '/terms', label: 'Terms & Conditions', icon: FileText },
  { tab: 'refund-policy', path: '/refund-policy', label: 'Refund Policy', icon: RotateCcw },
];

const BROWSE_LINKS: Array<{
  tab: string;
  path: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; color?: string }>;
}> = [
  { tab: 'discover', path: '/', label: 'Home & Discover', icon: Compass },
  { tab: 'movies', path: '/movies', label: 'Movies', icon: Film },
  { tab: 'series', path: '/series', label: 'Web Series', icon: Tv },
  { tab: 'plans', path: '/plans', label: 'VIP Plans & Passes', icon: Zap },
  { tab: 'search', path: '/search', label: 'Explore All', icon: Search },
];

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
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

  return (
    <footer
      style={{
        width: '100%',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        background: 'linear-gradient(180deg, rgba(14,14,20,0.96) 0%, #09090b 100%)',
        padding: isAuthenticated
          ? '24px 18px calc(80px + env(safe-area-inset-bottom, 0px))'
          : '24px 18px 24px',
        marginTop: '16px',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: '1240px', margin: '0 auto' }}>
        {/* Compact Top Brand + Support Strip */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px 20px',
            paddingBottom: '16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
            <Logo
              size="sm"
              onClick={() => {
                if (onNavigate) onNavigate('discover');
              }}
            />
            <p
              style={{
                fontSize: '14px',
                color: '#A1A1AA',
                lineHeight: 1.4,
                margin: 0,
              }}
            >
              Ad-free HD streaming for movies &amp; web series.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <a
              href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
              className="bg-white/[0.03] border border-white/10 hover:border-white/25 rounded-xl"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 12px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#F5A623',
                fontSize: '13.5px',
                fontWeight: 600,
                textDecoration: 'none',
                transition: 'border-color 140ms ease, background-color 140ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'rgba(245, 166, 35, 0.45)';
                e.currentTarget.style.backgroundColor = 'rgba(245, 166, 35, 0.08)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
              }}
            >
              <Mail size={14} />
              <span>{supportEmail || 'support@flopshow.tv'}</span>
            </a>

            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 12px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#D4D4D8',
                fontSize: '13.5px',
                fontWeight: 500,
              }}
            >
              <Phone size={14} color="#9CA3AF" />
              <span>{supportPhone || '+91 98120 00000'}</span>
            </div>

            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '7px 12px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                color: '#A1A1AA',
                fontSize: '13.5px',
                fontWeight: 500,
              }}
            >
              <MapPin size={14} color="#9CA3AF" />
              <span>{businessAddress || 'Rohtak, Haryana, India'}</span>
            </div>
          </div>
        </div>

        {/* Compact Glassmorphic Card Grids */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '14px 22px',
            padding: '16px 0',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          {/* Quick Browse Cards */}
          <div>
            <h3
              style={{
                fontSize: '12.5px',
                fontWeight: 800,
                color: '#E5E7EB',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                margin: '0 0 10px',
              }}
            >
              Browse Flopshow
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                gap: '8px',
              }}
            >
              {BROWSE_LINKS.map((link) => {
                const Icon = link.icon;
                return (
                  <a
                    key={link.tab}
                    href={link.path}
                    onClick={(e) => handleClick(e, link.tab, link.path)}
                    className="bg-white/[0.03] border border-white/10 hover:border-white/25 rounded-xl"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '9px 12px',
                      borderRadius: '11px',
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: '#E4E4E7',
                      fontSize: '14px',
                      fontWeight: 600,
                      textDecoration: 'none',
                      transition: 'border-color 140ms ease, background-color 140ms ease, color 140ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = '#F5A623';
                      e.currentTarget.style.borderColor = 'rgba(245, 166, 35, 0.4)';
                      e.currentTarget.style.backgroundColor = 'rgba(245, 166, 35, 0.07)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = '#E4E4E7';
                      e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                      e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
                    }}
                  >
                    <Icon size={15} color="#F5A623" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {link.label}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>

          {/* Legal & Policy Cards */}
          <div>
            <h3
              style={{
                fontSize: '12.5px',
                fontWeight: 800,
                color: '#E5E7EB',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                margin: '0 0 10px',
              }}
            >
              Legal &amp; Policies
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                gap: '8px',
              }}
            >
              {FOOTER_POLICY_LINKS.map((link) => {
                const Icon = link.icon;
                return (
                  <a
                    key={link.path}
                    href={link.path}
                    onClick={(e) => handleClick(e, link.tab, link.path)}
                    className="bg-white/[0.03] border border-white/10 hover:border-white/25 rounded-xl"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '9px 12px',
                      borderRadius: '11px',
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: '#E4E4E7',
                      fontSize: '14px',
                      fontWeight: 600,
                      textDecoration: 'none',
                      transition: 'border-color 140ms ease, background-color 140ms ease, color 140ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = '#F5A623';
                      e.currentTarget.style.borderColor = 'rgba(245, 166, 35, 0.4)';
                      e.currentTarget.style.backgroundColor = 'rgba(245, 166, 35, 0.07)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = '#E4E4E7';
                      e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                      e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
                    }}
                  >
                    <Icon size={15} color="#A1A1AA" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {link.label}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div
          style={{
            paddingTop: '14px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '13px',
            color: '#9CA3AF',
          }}
        >
          <span>
            © {new Date().getFullYear()} <strong style={{ color: '#E4E4E7' }}>Flopshow</strong> (Sole Proprietorship). All rights reserved.
          </span>
          <span>Operated from {businessAddress || 'Rohtak, Haryana, India'}</span>
        </div>
      </div>
    </footer>
  );
};
