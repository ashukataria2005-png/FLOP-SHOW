import React from 'react';
import { useApp } from '../../context/AppContext';
import { Logo } from './Logo';
import { openExternalSocialUrl } from '../../utils/socials';
import {
  DEFAULT_FOOTER_CONFIG,
  FooterColumnPosition,
  FooterConfig,
  FooterLinkItem,
  FooterSectionConfig,
} from '../../types/footer';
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
  Globe,
  ExternalLink,
} from 'lucide-react';

interface FooterProps {
  onNavigate?: (tab: string, param?: string) => void;
  compact?: boolean;
  configOverride?: FooterConfig;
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

const ICON_MAP: Record<string, React.ComponentType<{ size?: number | string; color?: string }>> = {
  info: Info,
  tag: Tag,
  mail: Mail,
  shield: Shield,
  'file-text': FileText,
  'rotate-ccw': RotateCcw,
  compass: Compass,
  film: Film,
  tv: Tv,
  zap: Zap,
  search: Search,
  phone: Phone,
  'map-pin': MapPin,
  globe: Globe,
  'external-link': ExternalLink,
};

function resolveIcon(iconName?: string) {
  if (!iconName) return Globe;
  return ICON_MAP[iconName.toLowerCase()] || Globe;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate, configOverride }) => {
  const { supportEmail, supportPhone, businessAddress, isAuthenticated, footerConfig, appBrandingIconUrl } = useApp();
  const activeConfig = configOverride || footerConfig || DEFAULT_FOOTER_CONFIG;

  if (!activeConfig.visible) return null;

  const resolveExternalHref = (rawHref: string): { isExternal: boolean; href: string } => {
    const trimmed = (rawHref || '').trim();
    if (!trimmed) return { isExternal: false, href: '' };
    if (/^https?:\/\//i.test(trimmed)) return { isExternal: true, href: trimmed };
    if (trimmed.startsWith('//')) return { isExternal: true, href: `https:${trimmed}` };
    if (
      /^(www\.|t\.me\/|telegram\.(me|org)\/|instagram\.com\/|facebook\.com\/|fb\.com\/|whatsapp\.com\/|wa\.me\/|youtube\.com\/|youtu\.be\/|x\.com\/|twitter\.com\/|linkedin\.com\/)/i.test(
        trimmed
      )
    ) {
      return { isExternal: true, href: `https://${trimmed}` };
    }
    return { isExternal: false, href: trimmed };
  };

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    item: FooterLinkItem
  ) => {
    const href = (item.href || '').trim();
    if (
      item.itemType === 'email' ||
      item.itemType === 'phone' ||
      href.startsWith('mailto:') ||
      href.startsWith('tel:')
    ) {
      return;
    }
    const resolvedExt = resolveExternalHref(href);
    if (resolvedExt.isExternal) {
      openExternalSocialUrl(resolvedExt.href, e);
      return;
    }

    const tab = item.tab;
    const path = href || (tab ? `/${tab === 'discover' ? '' : tab}` : '/');

    if (onNavigate && tab) {
      e.preventDefault();
      onNavigate(tab);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      return;
    }

    if (typeof window !== 'undefined' && path.startsWith('/')) {
      e.preventDefault();
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  const resolveItemDisplay = (item: FooterLinkItem, section: FooterSectionConfig) => {
    if (section.kind === 'support') {
      if (item.id === 'support-email' && item.label === 'support@flopshow.tv' && supportEmail) {
        return { label: supportEmail, href: `mailto:${supportEmail}` };
      }
      if (item.id === 'support-phone' && item.label === '+91 98120 00000' && supportPhone) {
        return { label: supportPhone, href: `tel:${supportPhone.replace(/[^+\d]/g, '')}` };
      }
      if (item.id === 'support-address' && item.label === 'Rohtak, Haryana, India' && businessAddress) {
        return { label: businessAddress, href: '' };
      }
    }
    return { label: item.label, href: item.href };
  };

  const columnOrder: FooterColumnPosition[] = ['left', 'center', 'right'];
  const columns = columnOrder
    .map((colKey) => ({
      colKey,
      sections: (activeConfig.sections || [])
        .filter((s) => s.visible && s.column === colKey)
        .sort((a, b) => a.order - b.order),
    }))
    .filter((col) => col.sections.length > 0);

  const year = String(new Date().getFullYear());
  const resolvedCopyright = (activeConfig.copyrightText || '').replace(/\{year\}/g, year);

  return (
    <footer
      style={{
        width: '100%',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        background: 'linear-gradient(180deg, rgba(14,14,20,0.96) 0%, #09090b 100%)',
        padding:
          !configOverride && isAuthenticated
            ? '22px 18px calc(80px + env(safe-area-inset-bottom, 0px))'
            : '22px 18px 22px',
        marginTop: configOverride ? '0' : '16px',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: '1240px', margin: '0 auto' }}>
        {columns.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '16px 20px',
              paddingBottom: activeConfig.showCopyright ? '16px' : '0',
              borderBottom: activeConfig.showCopyright ? '1px solid rgba(255, 255, 255, 0.08)' : 'none',
            }}
          >
            {columns.map((col) => (
              <div key={col.colKey} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {col.sections.map((section) => {
                  // Brand Box: Centered Logo, no tagline by default
                  if (section.kind === 'brand') {
                    return (
                      <div
                        key={section.id}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          textAlign: 'center',
                          width: '100%',
                          padding: '18px 16px',
                          borderRadius: '14px',
                          backgroundColor: 'rgba(255, 255, 255, 0.03)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          minHeight: '84px',
                          boxSizing: 'border-box',
                        }}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Logo
                            size="md"
                            iconUrlOverride={appBrandingIconUrl}
                            onClick={
                              onNavigate
                                ? () => onNavigate('discover')
                                : undefined
                            }
                          />
                        </div>
                        {section.showTagline && section.tagline?.trim() ? (
                          <p
                            style={{
                              fontSize: '13.5px',
                              color: '#A1A1AA',
                              margin: '8px 0 0',
                              lineHeight: 1.45,
                            }}
                          >
                            {section.tagline}
                          </p>
                        ) : null}
                      </div>
                    );
                  }

                  const visibleItems = (section.items || [])
                    .filter((it) => it.visible)
                    .sort((a, b) => a.order - b.order);

                  if (visibleItems.length === 0) return null;

                  return (
                    <div key={section.id}>
                      {section.title?.trim() && (
                        <h3
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 800,
                            color: '#E5E7EB',
                            textTransform: 'uppercase',
                            letterSpacing: '0.08em',
                            margin: '0 0 9px',
                          }}
                        >
                          {section.title}
                        </h3>
                      )}

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns:
                            section.kind === 'support'
                              ? '1fr'
                              : 'repeat(auto-fill, minmax(145px, 1fr))',
                          gap: '8px',
                        }}
                      >
                        {visibleItems.map((item) => {
                          const Icon = resolveIcon(item.icon);
                          const resolved = resolveItemDisplay(item, section);
                          const isPlainText = item.itemType === 'text' || !resolved.href;

                          if (isPlainText) {
                            return (
                              <div
                                key={item.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '8px 12px',
                                  borderRadius: '11px',
                                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                                  border: '1px solid rgba(255, 255, 255, 0.1)',
                                  color: '#D4D4D8',
                                  fontSize: '14px',
                                  fontWeight: 500,
                                }}
                              >
                                <Icon size={15} color="#9CA3AF" />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {resolved.label}
                                </span>
                              </div>
                            );
                          }

                          const resolvedExt = resolveExternalHref(resolved.href);
                          const finalHref = resolvedExt.href;
                          const isExternal = resolvedExt.isExternal;
                          return (
                            <a
                              key={item.id}
                              href={finalHref}
                              data-social-link={isExternal ? 'true' : undefined}
                              target={isExternal ? '_blank' : undefined}
                              rel={isExternal ? 'noopener noreferrer' : undefined}
                              onClick={(e) => handleLinkClick(e, { ...item, href: finalHref })}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 12px',
                                borderRadius: '11px',
                                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                color: item.itemType === 'email' ? '#F5A623' : '#E4E4E7',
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
                                e.currentTarget.style.color = item.itemType === 'email' ? '#F5A623' : '#E4E4E7';
                                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
                              }}
                            >
                              <Icon size={15} color={section.id === 'browse' || item.itemType === 'email' ? '#F5A623' : '#A1A1AA'} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {resolved.label}
                              </span>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {activeConfig.showCopyright && (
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
            <span>{resolvedCopyright}</span>
            {activeConfig.locationText?.trim() ? (
              <span>{activeConfig.locationText}</span>
            ) : null}
          </div>
        )}
      </div>
    </footer>
  );
};
