import { getAdapter } from '../db/adapter.js';
import { bumpConfigRevision } from './configRevisionService.js';

export type FooterColumnPosition = 'left' | 'center' | 'right';
export type FooterSectionKind = 'brand' | 'links' | 'support';
export type FooterItemType = 'link' | 'email' | 'phone' | 'text';

export interface FooterLinkItem {
  id: string;
  label: string;
  href: string;
  tab?: string;
  icon?: string;
  itemType?: FooterItemType;
  visible: boolean;
  order: number;
}

export interface FooterSectionConfig {
  id: string;
  kind: FooterSectionKind;
  title: string;
  visible: boolean;
  showTagline?: boolean;
  tagline?: string;
  column: FooterColumnPosition;
  order: number;
  items: FooterLinkItem[];
}

export interface FooterConfig {
  visible: boolean;
  showCopyright: boolean;
  copyrightText: string;
  locationText: string;
  sections: FooterSectionConfig[];
}

export const FOOTER_CONFIG_KEY = 'footer_config';

export const DEFAULT_FOOTER_CONFIG: FooterConfig = {
  visible: true,
  showCopyright: true,
  copyrightText: '© {year} Flopshow (Sole Proprietorship). All rights reserved.',
  locationText: 'Operated from Rohtak, Haryana, India',
  sections: [
    {
      id: 'brand',
      kind: 'brand',
      title: 'Brand',
      visible: true,
      showTagline: false,
      tagline: '',
      column: 'left',
      order: 0,
      items: [],
    },
    {
      id: 'browse',
      kind: 'links',
      title: 'Browse Flopshow',
      visible: true,
      column: 'center',
      order: 0,
      items: [
        { id: 'browse-home', label: 'Home & Discover', href: '/', tab: 'discover', icon: 'compass', itemType: 'link', visible: true, order: 0 },
        { id: 'browse-movies', label: 'Movies', href: '/movies', tab: 'movies', icon: 'film', itemType: 'link', visible: true, order: 1 },
        { id: 'browse-series', label: 'Web Series', href: '/series', tab: 'series', icon: 'tv', itemType: 'link', visible: true, order: 2 },
        { id: 'browse-plans', label: 'VIP Plans & Passes', href: '/plans', tab: 'plans', icon: 'zap', itemType: 'link', visible: true, order: 3 },
        { id: 'browse-search', label: 'Explore All', href: '/search', tab: 'search', icon: 'search', itemType: 'link', visible: true, order: 4 },
      ],
    },
    {
      id: 'policies',
      kind: 'links',
      title: 'Legal & Policies',
      visible: true,
      column: 'right',
      order: 0,
      items: [
        { id: 'policy-about', label: 'About Us', href: '/about', tab: 'about', icon: 'info', itemType: 'link', visible: true, order: 0 },
        { id: 'policy-pricing', label: 'Pricing', href: '/pricing', tab: 'pricing', icon: 'tag', itemType: 'link', visible: true, order: 1 },
        { id: 'policy-contact', label: 'Contact Us', href: '/contact', tab: 'contact', icon: 'mail', itemType: 'link', visible: true, order: 2 },
        { id: 'policy-privacy', label: 'Privacy Policy', href: '/privacy-policy', tab: 'privacy-policy', icon: 'shield', itemType: 'link', visible: true, order: 3 },
        { id: 'policy-terms', label: 'Terms & Conditions', href: '/terms', tab: 'terms', icon: 'file-text', itemType: 'link', visible: true, order: 4 },
        { id: 'policy-refund', label: 'Refund Policy', href: '/refund-policy', tab: 'refund-policy', icon: 'rotate-ccw', itemType: 'link', visible: true, order: 5 },
      ],
    },
    {
      id: 'support',
      kind: 'support',
      title: 'Support & Help',
      visible: true,
      column: 'left',
      order: 1,
      items: [
        { id: 'support-email', label: 'support@flopshow.tv', href: 'mailto:support@flopshow.tv', icon: 'mail', itemType: 'email', visible: true, order: 0 },
        { id: 'support-phone', label: '+91 98120 00000', href: 'tel:+919812000000', icon: 'phone', itemType: 'phone', visible: true, order: 1 },
        { id: 'support-address', label: 'Rohtak, Haryana, India', href: '', icon: 'map-pin', itemType: 'text', visible: true, order: 2 },
      ],
    },
  ],
};

function sanitizeColumn(col: unknown): FooterColumnPosition {
  if (col === 'left' || col === 'center' || col === 'right') return col;
  return 'left';
}

function sanitizeKind(kind: unknown): FooterSectionKind {
  if (kind === 'brand' || kind === 'links' || kind === 'support') return kind;
  return 'links';
}

export function normalizeFooterConfig(raw: unknown): FooterConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_FOOTER_CONFIG;
  const obj = raw as Record<string, unknown>;
  const rawSections = Array.isArray(obj.sections) ? obj.sections : DEFAULT_FOOTER_CONFIG.sections;

  const sections: FooterSectionConfig[] = rawSections
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s, sIdx) => {
      const rawItems = Array.isArray(s.items) ? s.items : [];
      const items: FooterLinkItem[] = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it, iIdx): FooterLinkItem => ({
          id: String(it.id || `item-${sIdx}-${iIdx}`),
          label: String(it.label ?? ''),
          href: String(it.href ?? ''),
          tab: typeof it.tab === 'string' && it.tab.trim() ? it.tab.trim() : undefined,
          icon: typeof it.icon === 'string' && it.icon.trim() ? it.icon.trim() : undefined,
          itemType: (
            it.itemType === 'email' || it.itemType === 'phone' || it.itemType === 'text'
              ? it.itemType
              : 'link'
          ) as FooterItemType,
          visible: it.visible !== false,
          order: Number.isFinite(Number(it.order)) ? Number(it.order) : iIdx,
        }))
        .sort((a, b) => a.order - b.order)
        .map((it, idx) => ({ ...it, order: idx }));

      return {
        id: String(s.id || `section-${sIdx}`),
        kind: sanitizeKind(s.kind),
        title: String(s.title ?? ''),
        visible: s.visible !== false,
        showTagline: Boolean(s.showTagline),
        tagline: typeof s.tagline === 'string' ? s.tagline : '',
        column: sanitizeColumn(s.column),
        order: Number.isFinite(Number(s.order)) ? Number(s.order) : sIdx,
        items,
      };
    });

  return {
    visible: obj.visible !== false,
    showCopyright: obj.showCopyright !== false,
    copyrightText:
      typeof obj.copyrightText === 'string' && obj.copyrightText.trim()
        ? obj.copyrightText
        : DEFAULT_FOOTER_CONFIG.copyrightText,
    locationText:
      typeof obj.locationText === 'string'
        ? obj.locationText
        : DEFAULT_FOOTER_CONFIG.locationText,
    sections: sections.length > 0 ? sections : DEFAULT_FOOTER_CONFIG.sections,
  };
}

export const footerConfigService = {
  async getFooterConfig(): Promise<FooterConfig> {
    try {
      const db = getAdapter();
      const { rows } = await db.query(
        'SELECT value FROM app_settings WHERE key = ? LIMIT 1;',
        [FOOTER_CONFIG_KEY]
      );
      if (rows.length > 0 && (rows[0] as any)?.value) {
        const parsed = JSON.parse(String((rows[0] as any).value));
        return normalizeFooterConfig(parsed);
      }
    } catch {
      // Fallback cleanly to default config
    }
    return DEFAULT_FOOTER_CONFIG;
  },

  async saveFooterConfig(rawConfig: unknown): Promise<FooterConfig> {
    const normalized = normalizeFooterConfig(rawConfig);
    const db = getAdapter();
    const now = new Date().toISOString();
    const serialized = JSON.stringify(normalized);
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [FOOTER_CONFIG_KEY, serialized, now]
    );
    bumpConfigRevision();
    return normalized;
  },
};
