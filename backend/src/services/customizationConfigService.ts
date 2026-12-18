import { getAdapter } from '../db/adapter.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { getOrLoadCached, invalidateResponseCache } from './responseCacheService.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { subscriptionService } from './subscriptionService.js';
import { watchPassService } from './watchPassService.js';
import { planCatalogService } from './planCatalogService.js';

export const FREE_EPISODES_CONFIG_KEY = 'free_episodes_config';
export const DETAILS_LAYOUT_CONFIG_KEY = 'details_page_layout';
export const BOTTOM_NAV_CONFIG_KEY = 'bottom_nav_config';
export const STARTUP_SPLASH_CONFIG_KEY = 'startup_splash_config';
export const UPGRADE_OFFER_CONFIG_KEY = 'upgrade_offer_config';
export const APP_BRANDING_ICON_KEY = 'app_branding_icon_url';

export interface SeriesFreeEpisodeOverride {
  contentId: string;
  title: string;
  tmdbId?: string | null;
  freeEpisodes: number;
}

export interface FreeEpisodesConfig {
  globalFreeEpisodes: number;
  seriesOverrides: Record<string, SeriesFreeEpisodeOverride>;
}

export type DetailsLayoutSectionType =
  | 'hero_player'
  | 'title_meta'
  | 'action_buttons'
  | 'buy_banner'
  | 'synopsis'
  | 'episodes_list'
  | 'cast_info'
  | 'recommendations'
  | 'custom';

export interface DetailsLayoutBlock {
  id: string;
  type: DetailsLayoutSectionType;
  label: string;
  visible: boolean;
  order: number;
  isCustom?: boolean;
  heading?: string;
  bodyText?: string;
  buttonLabel?: string;
  buttonUrl?: string;
}

export type BottomNavIconName =
  | 'Menu'
  | 'Compass'
  | 'Home'
  | 'Search'
  | 'Film'
  | 'Tv'
  | 'Crown'
  | 'Bookmark'
  | 'User'
  | 'Gift'
  | 'Sparkles'
  | 'MessageSquarePlus'
  | 'Zap';

export interface BottomNavItemConfig {
  id: string;
  type: 'drawer' | 'route';
  label: string;
  route: string;
  icon: BottomNavIconName;
  visible: boolean;
  order: number;
  isCustom?: boolean;
}

export interface StartupSplashConfig {
  enabled: boolean;
  mode: 'trending_1' | 'custom';
  customContentId?: string;
  customTitle?: string;
  customPosterUrl?: string;
  customTargetRoute?: string;
  durationSeconds: number;
  showSkipButton: boolean;
  frequency: 'once_per_session';
}

export interface ResolvedStartupSplashPayload extends StartupSplashConfig {
  resolvedTitle?: string;
  resolvedSubtitle?: string;
  resolvedPosterUrl?: string;
  resolvedContentId?: string;
  resolvedSlug?: string;
  resolvedTargetRoute?: string;
}

export interface UpgradeOfferConfig {
  enabled: boolean;
  targetPlanId: 'MONTHLY' | '3_MONTHS' | 'YEARLY';
  comparisonPassId: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D';
  discountMode: 'deduct_purchase_amount' | 'fixed_discount';
  discountAmount: number;
  offerDurationHours: number;
  headlineText: string;
  subtext: string;
}

export interface UpgradeOfferUserStatus {
  eligible: boolean;
  reason?: string;
  purchaseId?: string;
  contentId?: string;
  purchaseTitle?: string;
  purchasedAt?: string;
  purchasedAmountRupees: number;
  discountRupees: number;
  originalVipPriceRupees: number;
  finalVipPriceRupees: number;
  targetPlanId: 'MONTHLY' | '3_MONTHS' | 'YEARLY';
  targetPlanName: string;
  comparisonPassId: string;
  comparisonPassName: string;
  comparisonPassPriceRupees: number;
  offerExpiresAt?: string;
  remainingSeconds: number;
  headlineText: string;
  subtext: string;
}

const DEFAULT_FREE_EPISODES_CONFIG: FreeEpisodesConfig = {
  globalFreeEpisodes: 0,
  seriesOverrides: {},
};

export const DEFAULT_DETAILS_LAYOUT: DetailsLayoutBlock[] = [
  { id: 'hero_player', type: 'hero_player', label: 'Hero Backdrop / Video Player', visible: true, order: 1 },
  { id: 'title_meta', type: 'title_meta', label: 'Title, Rating, Badges & Audio Pills', visible: true, order: 2 },
  { id: 'action_buttons', type: 'action_buttons', label: 'Watch Now / Buy / Watch Pass Actions', visible: true, order: 3 },
  { id: 'buy_banner', type: 'buy_banner', label: 'VIP & Watch Pass Promo Banner', visible: true, order: 4 },
  { id: 'synopsis', type: 'synopsis', label: 'Synopsis / Storyline Summary', visible: true, order: 5 },
  { id: 'episodes_list', type: 'episodes_list', label: 'Episodes & Seasons List (Series)', visible: true, order: 6 },
  { id: 'cast_info', type: 'cast_info', label: 'More Details & Cast Tab', visible: true, order: 7 },
  { id: 'recommendations', type: 'recommendations', label: 'More Like This Recommendations', visible: true, order: 8 },
];

export const DEFAULT_BOTTOM_NAV: BottomNavItemConfig[] = [
  { id: 'nav-menu', type: 'drawer', label: 'Menu', route: 'menu', icon: 'Menu', visible: true, order: 1, isCustom: false },
  { id: 'nav-discover', type: 'route', label: 'Discover', route: 'discover', icon: 'Compass', visible: true, order: 2, isCustom: false },
  { id: 'nav-plans', type: 'route', label: 'All Plans', route: 'plans', icon: 'Crown', visible: true, order: 3, isCustom: false },
  { id: 'nav-library', type: 'route', label: 'My Library', route: 'library', icon: 'Bookmark', visible: true, order: 4, isCustom: false },
  { id: 'nav-profile', type: 'route', label: 'Profile', route: 'profile', icon: 'User', visible: true, order: 5, isCustom: false },
];

const ALLOWED_BOTTOM_NAV_ICONS: readonly BottomNavIconName[] = [
  'Menu',
  'Compass',
  'Home',
  'Search',
  'Film',
  'Tv',
  'Crown',
  'Bookmark',
  'User',
  'Gift',
  'Sparkles',
  'MessageSquarePlus',
  'Zap',
];

export const DEFAULT_STARTUP_SPLASH: StartupSplashConfig = {
  enabled: false,
  mode: 'trending_1',
  customContentId: '',
  customTitle: '',
  customPosterUrl: '',
  customTargetRoute: '',
  durationSeconds: 5,
  showSkipButton: true,
  frequency: 'once_per_session',
};

export const DEFAULT_UPGRADE_OFFER: UpgradeOfferConfig = {
  enabled: true,
  targetPlanId: 'MONTHLY',
  comparisonPassId: 'PASS_7D',
  discountMode: 'deduct_purchase_amount',
  discountAmount: 30,
  offerDurationHours: 48,
  headlineText: 'Upgrade to 1 Full Month VIP',
  subtext: 'We deducted what you just paid so you get 30 days of unlimited access for the price of a short pass!',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

async function readSettingJson(key: string): Promise<unknown> {
  try {
    const db = getAdapter();
    const { rows } = await db.query(`SELECT value FROM app_settings WHERE key = ? LIMIT 1;`, [key]);
    const raw = (rows?.[0] as { value?: unknown } | undefined)?.value;
    if (typeof raw === 'string' && raw.trim()) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore missing or malformed setting
  }
  return null;
}

async function writeSettingJson(key: string, payload: unknown): Promise<void> {
  const db = getAdapter();
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
    [key, JSON.stringify(payload), new Date().toISOString()]
  );
  invalidateResponseCache();
  await bumpConfigRevision().catch(() => {});
}

function normalizeFreeEpisodesConfig(raw: unknown): FreeEpisodesConfig {
  if (!isRecord(raw)) return { ...DEFAULT_FREE_EPISODES_CONFIG, seriesOverrides: {} };
  const globalRaw = Number(raw.globalFreeEpisodes);
  const globalFreeEpisodes = Number.isFinite(globalRaw) ? Math.max(0, Math.min(50, Math.floor(globalRaw))) : 0;

  const seriesOverrides: Record<string, SeriesFreeEpisodeOverride> = {};
  if (isRecord(raw.seriesOverrides)) {
    for (const [k, v] of Object.entries(raw.seriesOverrides)) {
      if (!isRecord(v)) continue;
      const cid = typeof v.contentId === 'string' && v.contentId.trim() ? v.contentId.trim() : k.trim();
      if (!cid) continue;
      const count = Number(v.freeEpisodes);
      if (!Number.isFinite(count)) continue;
      seriesOverrides[cid] = {
        contentId: cid,
        title: typeof v.title === 'string' ? v.title.trim().slice(0, 140) : '',
        tmdbId: typeof v.tmdbId === 'string' && v.tmdbId.trim() ? v.tmdbId.trim() : null,
        freeEpisodes: Math.max(0, Math.min(100, Math.floor(count))),
      };
    }
  }

  return { globalFreeEpisodes, seriesOverrides };
}

function normalizeDetailsLayout(raw: unknown): DetailsLayoutBlock[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_DETAILS_LAYOUT.map((d) => ({ ...d }));
  }

  const defaultsById = new Map(DEFAULT_DETAILS_LAYOUT.map((d) => [d.id, d]));
  const result: DetailsLayoutBlock[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim().slice(0, 64) : '';
    if (!id || seen.has(id)) continue;

    const base = defaultsById.get(id);
    if (base) {
      seen.add(id);
      result.push({
        ...base,
        label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim().slice(0, 80) : base.label,
        visible: typeof entry.visible === 'boolean' ? entry.visible : base.visible,
        order: Number.isFinite(Number(entry.order)) ? Math.floor(Number(entry.order)) : i + 1,
        heading: typeof entry.heading === 'string' ? entry.heading.trim().slice(0, 120) : undefined,
      });
    } else if (entry.type === 'custom' || entry.isCustom) {
      seen.add(id);
      result.push({
        id,
        type: 'custom',
        label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim().slice(0, 80) : 'Custom Block',
        visible: typeof entry.visible === 'boolean' ? entry.visible : true,
        order: Number.isFinite(Number(entry.order)) ? Math.floor(Number(entry.order)) : i + 1,
        isCustom: true,
        heading: typeof entry.heading === 'string' ? entry.heading.trim().slice(0, 120) : '',
        bodyText: typeof entry.bodyText === 'string' ? entry.bodyText.trim().slice(0, 600) : '',
        buttonLabel: typeof entry.buttonLabel === 'string' ? entry.buttonLabel.trim().slice(0, 60) : '',
        buttonUrl: typeof entry.buttonUrl === 'string' ? entry.buttonUrl.trim().slice(0, 300) : '',
      });
    }
  }

  for (const def of DEFAULT_DETAILS_LAYOUT) {
    if (!seen.has(def.id)) {
      result.push({ ...def, order: result.length + 1 });
    }
  }

  return result
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx + 1 }));
}

function normalizeBottomNav(raw: unknown): BottomNavItemConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_BOTTOM_NAV.map((d) => ({ ...d }));
  }

  const defaultsById = new Map(DEFAULT_BOTTOM_NAV.map((d) => [d.id, d]));
  const result: BottomNavItemConfig[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim().slice(0, 64) : '';
    if (!id || seen.has(id)) continue;

    const base = defaultsById.get(id);
    const rawIcon = typeof entry.icon === 'string' ? entry.icon.trim() : '';
    const validIcon = ALLOWED_BOTTOM_NAV_ICONS.includes(rawIcon as BottomNavIconName)
      ? (rawIcon as BottomNavIconName)
      : base?.icon || 'Sparkles';

    seen.add(id);
    result.push({
      id,
      type: base ? base.type : entry.type === 'drawer' ? 'drawer' : 'route',
      label:
        typeof entry.label === 'string' && entry.label.trim()
          ? entry.label.trim().slice(0, 30)
          : base?.label || 'Link',
      route:
        base?.type === 'drawer'
          ? 'menu'
          : typeof entry.route === 'string' && entry.route.trim()
            ? entry.route.trim().slice(0, 120)
            : base?.route || 'discover',
      icon: validIcon,
      visible: typeof entry.visible === 'boolean' ? entry.visible : base?.visible ?? true,
      order: Number.isFinite(Number(entry.order)) ? Math.floor(Number(entry.order)) : i + 1,
      isCustom: base ? false : Boolean(entry.isCustom ?? true),
    });
  }

  for (const def of DEFAULT_BOTTOM_NAV) {
    if (!seen.has(def.id)) {
      result.push({ ...def, order: result.length + 1 });
    }
  }

  return result
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx + 1 }));
}

function normalizeSplashPosterUrl(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (trimmed.startsWith('/t/p/')) return `https://image.tmdb.org${trimmed}`;
  if (/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(trimmed)) {
    return `https://image.tmdb.org/t/p/original${trimmed}`;
  }
  return trimmed;
}

function normalizeAppBrandingIconUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1200);
  if (trimmed.startsWith('/uploads/')) return trimmed.slice(0, 600);
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.slice(0, 1_600_000);
  }
  return '';
}

function coerceBooleanSetting(v: unknown): boolean {
  if (v === true || v === 1) return true;
  if (typeof v === 'string') {
    const clean = v.trim().toLowerCase();
    return clean === 'true' || clean === '1' || clean === 'yes';
  }
  return false;
}

function normalizeStartupSplash(raw: unknown): StartupSplashConfig {
  if (!isRecord(raw)) return { ...DEFAULT_STARTUP_SPLASH };
  const dur = Number(raw.durationSeconds);
  return {
    enabled: coerceBooleanSetting(raw.enabled),
    mode: raw.mode === 'custom' ? 'custom' : 'trending_1',
    customContentId: typeof raw.customContentId === 'string' ? raw.customContentId.trim().slice(0, 120) : '',
    customTitle: typeof raw.customTitle === 'string' ? raw.customTitle.trim().slice(0, 140) : '',
    customPosterUrl:
      typeof raw.customPosterUrl === 'string'
        ? normalizeSplashPosterUrl(raw.customPosterUrl).slice(0, 600)
        : '',
    customTargetRoute: typeof raw.customTargetRoute === 'string' ? raw.customTargetRoute.trim().slice(0, 200) : '',
    durationSeconds: Number.isFinite(dur) ? Math.max(2, Math.min(15, Math.round(dur))) : 5,
    showSkipButton: typeof raw.showSkipButton === 'boolean' ? raw.showSkipButton : true,
    frequency: 'once_per_session',
  };
}

function normalizeUpgradeOffer(raw: unknown): UpgradeOfferConfig {
  if (!isRecord(raw)) return { ...DEFAULT_UPGRADE_OFFER };
  const targetPlanId =
    raw.targetPlanId === '3_MONTHS' || raw.targetPlanId === 'YEARLY' ? raw.targetPlanId : 'MONTHLY';
  const comparisonPassId =
    raw.comparisonPassId === 'PASS_24H' ||
    raw.comparisonPassId === 'PASS_3D' ||
    raw.comparisonPassId === 'PASS_15D'
      ? raw.comparisonPassId
      : 'PASS_7D';
  const discountAmountNum = Number(raw.discountAmount);
  const hoursNum = Number(raw.offerDurationHours);

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_UPGRADE_OFFER.enabled,
    targetPlanId,
    comparisonPassId,
    discountMode: raw.discountMode === 'fixed_discount' ? 'fixed_discount' : 'deduct_purchase_amount',
    discountAmount:
      Number.isFinite(discountAmountNum) && discountAmountNum >= 0
        ? Math.round(discountAmountNum)
        : DEFAULT_UPGRADE_OFFER.discountAmount,
    offerDurationHours:
      Number.isFinite(hoursNum) && hoursNum >= 1
        ? Math.min(720, Math.round(hoursNum))
        : DEFAULT_UPGRADE_OFFER.offerDurationHours,
    headlineText:
      typeof raw.headlineText === 'string' && raw.headlineText.trim()
        ? raw.headlineText.trim().slice(0, 120)
        : DEFAULT_UPGRADE_OFFER.headlineText,
    subtext:
      typeof raw.subtext === 'string' && raw.subtext.trim()
        ? raw.subtext.trim().slice(0, 260)
        : DEFAULT_UPGRADE_OFFER.subtext,
  };
}

export const customizationConfigService = {
  // 1. Free Episodes
  async getFreeEpisodesConfig(): Promise<FreeEpisodesConfig> {
    return getOrLoadCached('custom:free_episodes', async () =>
      normalizeFreeEpisodesConfig(await readSettingJson(FREE_EPISODES_CONFIG_KEY))
    );
  },

  async saveFreeEpisodesConfig(input: unknown): Promise<FreeEpisodesConfig> {
    const normalized = normalizeFreeEpisodesConfig(input);
    await writeSettingJson(FREE_EPISODES_CONFIG_KEY, normalized);
    return normalized;
  },

  async getFreeEpisodeLimitForContent(rawContentOrId: {
    id?: string | null;
    slug?: string | null;
    tmdb_id?: string | number | null;
  }): Promise<number> {
    const cfg = await this.getFreeEpisodesConfig();
    const candidates = [
      rawContentOrId.id ? String(rawContentOrId.id).trim() : '',
      rawContentOrId.slug ? String(rawContentOrId.slug).trim() : '',
      rawContentOrId.tmdb_id ? String(rawContentOrId.tmdb_id).trim() : '',
      rawContentOrId.tmdb_id ? `tmdb-tv-${String(rawContentOrId.tmdb_id).trim()}` : '',
    ].filter(Boolean);

    for (const key of candidates) {
      if (cfg.seriesOverrides[key] !== undefined) {
        return cfg.seriesOverrides[key].freeEpisodes;
      }
    }
    for (const override of Object.values(cfg.seriesOverrides)) {
      if (override.tmdbId && rawContentOrId.tmdb_id && String(override.tmdbId) === String(rawContentOrId.tmdb_id)) {
        return override.freeEpisodes;
      }
    }
    return cfg.globalFreeEpisodes;
  },

  async isEpisodeUnlockedForFree(
    content: { id: string; slug?: string | null; tmdb_id?: string | number | null; type?: string },
    seasonNumber: number,
    episodeNumber: number,
    episodeId?: string
  ): Promise<boolean> {
    if (String(content.type || '').toUpperCase() !== 'SERIES') return false;
    const freeLimit = await this.getFreeEpisodeLimitForContent(content);
    if (freeLimit <= 0) return false;

    try {
      const db = getAdapter();
      const { rows } = await db.query(
        `SELECT e.id, s.season_number, e.episode_number
         FROM episodes e
         JOIN seasons s ON e.season_id = s.id
         WHERE s.content_id = ?
         ORDER BY s.season_number ASC, e.episode_number ASC;`,
        [content.id]
      );
      if (rows.length > 0) {
        const idx = (rows as Array<{ id: string; season_number: number; episode_number: number }>).findIndex(
          (r) =>
            (episodeId && r.id === episodeId) ||
            (Number(r.season_number) === Number(seasonNumber) &&
              Number(r.episode_number) === Number(episodeNumber))
        );
        if (idx >= 0) {
          return idx < freeLimit;
        }
      }
    } catch {
      // fallback cleanly
    }
    return seasonNumber === 1 && episodeNumber >= 1 && episodeNumber <= freeLimit;
  },

  // 2. Details Layout
  async getDetailsLayout(): Promise<DetailsLayoutBlock[]> {
    return getOrLoadCached('custom:details_layout', async () =>
      normalizeDetailsLayout(await readSettingJson(DETAILS_LAYOUT_CONFIG_KEY))
    );
  },

  async saveDetailsLayout(input: unknown): Promise<DetailsLayoutBlock[]> {
    const normalized = normalizeDetailsLayout(input);
    await writeSettingJson(DETAILS_LAYOUT_CONFIG_KEY, normalized);
    return normalized;
  },

  // 3. Bottom Nav
  async getBottomNavConfig(): Promise<BottomNavItemConfig[]> {
    return getOrLoadCached('custom:bottom_nav', async () =>
      normalizeBottomNav(await readSettingJson(BOTTOM_NAV_CONFIG_KEY))
    );
  },

  async saveBottomNavConfig(input: unknown): Promise<BottomNavItemConfig[]> {
    const normalized = normalizeBottomNav(input);
    await writeSettingJson(BOTTOM_NAV_CONFIG_KEY, normalized);
    return normalized;
  },

  // 4. Startup Splash Config & Resolved Banner Payload
  async getStartupSplashConfig(): Promise<StartupSplashConfig> {
    return getOrLoadCached('custom:startup_splash', async () =>
      normalizeStartupSplash(await readSettingJson(STARTUP_SPLASH_CONFIG_KEY))
    );
  },

  async saveStartupSplashConfig(input: unknown): Promise<StartupSplashConfig> {
    const normalized = normalizeStartupSplash(input);
    await writeSettingJson(STARTUP_SPLASH_CONFIG_KEY, normalized);
    return normalized;
  },

  async getResolvedStartupSplash(): Promise<ResolvedStartupSplashPayload> {
    const cfg = await this.getStartupSplashConfig();
    if (!cfg.enabled) {
      return { ...cfg };
    }

    if (cfg.mode === 'trending_1') {
      try {
        const db = getAdapter();
        const { rows } = await db.query(
          `SELECT id, slug, title, description, poster, backdrop
           FROM content
           WHERE status = 'PUBLISHED'
             AND COALESCE(LOWER(type), 'movie') IN ('movie', 'series')
           ORDER BY
             CASE WHEN trending_position = 1 THEN 0 WHEN trending_position IS NOT NULL THEN trending_position ELSE 99 END ASC,
             COALESCE(display_priority, 0) DESC,
             COALESCE(rating, 0) DESC,
             updated_at DESC
           LIMIT 1;`
        );
        const top1 = (rows?.[0] as any) || null;
        if (top1) {
          return {
            ...cfg,
            resolvedContentId: top1.id,
            resolvedSlug: top1.slug || top1.id,
            resolvedTitle: top1.title,
            resolvedSubtitle: 'Trending #1 on FLOPSHOW',
            resolvedPosterUrl: normalizeSplashPosterUrl(top1.backdrop || top1.poster || ''),
            resolvedTargetRoute: `/title/${encodeURIComponent(top1.slug || top1.id)}`,
          };
        }
      } catch {
        // fallback below
      }
    }

    if (cfg.customContentId || cfg.customTitle) {
      let customItem: any = null;
      if (cfg.customContentId) {
        customItem = await contentRepository.findByIdOrSlug(cfg.customContentId).catch(() => null);
      }
      if (!customItem) {
        try {
          const db = getAdapter();
          const lookupId = (cfg.customContentId || '').trim();
          const lookupTitle = (cfg.customTitle || '').trim();
          const { rows } = await db.query(
            `SELECT id, slug, title, poster, backdrop
             FROM content
             WHERE (? <> '' AND (id = ? OR slug = ? OR CAST(tmdb_id AS TEXT) = ?))
                OR (? <> '' AND LOWER(title) = LOWER(?))
             ORDER BY updated_at DESC
             LIMIT 1;`,
            [lookupId, lookupId, lookupId, lookupId, lookupTitle, lookupTitle]
          );
          customItem = (rows?.[0] as any) || null;
        } catch {
          // ignore lookup fallback failure
        }
      }
      if (customItem) {
        const artwork =
          normalizeSplashPosterUrl(cfg.customPosterUrl) ||
          normalizeSplashPosterUrl(customItem.backdrop) ||
          normalizeSplashPosterUrl(customItem.poster) ||
          '';
        return {
          ...cfg,
          resolvedContentId: customItem.id,
          resolvedSlug: customItem.slug || customItem.id,
          resolvedTitle: cfg.customTitle || customItem.title,
          resolvedSubtitle: 'Featured Premiere',
          resolvedPosterUrl: artwork,
          resolvedTargetRoute:
            cfg.customTargetRoute || `/title/${encodeURIComponent(customItem.slug || customItem.id)}`,
        };
      }
    }

    return {
      ...cfg,
      resolvedTitle: cfg.customTitle || 'Featured Premiere',
      resolvedSubtitle: 'Now Streaming',
      resolvedPosterUrl: normalizeSplashPosterUrl(cfg.customPosterUrl) || '',
      resolvedTargetRoute: cfg.customTargetRoute || '',
    };
  },

  // 4B. App Branding Icon URL (Web Favicon, PWA Manifest, Download Card & Header Fallback)
  async getAppBrandingIconUrl(): Promise<string> {
    return getOrLoadCached('custom:app_branding_icon', async () => {
      try {
        const db = getAdapter();
        const { rows } = await db.query(
          `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
          [APP_BRANDING_ICON_KEY]
        );
        const raw = (rows?.[0] as { value?: unknown } | undefined)?.value;
        return normalizeAppBrandingIconUrl(raw);
      } catch {
        return '';
      }
    });
  },

  async saveAppBrandingIconUrl(input: unknown): Promise<string> {
    const normalized = normalizeAppBrandingIconUrl(input);
    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
      [APP_BRANDING_ICON_KEY, normalized, new Date().toISOString()]
    );
    invalidateResponseCache();
    await bumpConfigRevision().catch(() => {});
    return normalized;
  },

  // 5. Upgrade Offer Config & Authoritative Server-Side Discount Calculation
  async getUpgradeOfferConfig(): Promise<UpgradeOfferConfig> {
    return getOrLoadCached('custom:upgrade_offer', async () =>
      normalizeUpgradeOffer(await readSettingJson(UPGRADE_OFFER_CONFIG_KEY))
    );
  },

  async saveUpgradeOfferConfig(input: unknown): Promise<UpgradeOfferConfig> {
    const normalized = normalizeUpgradeOffer(input);
    await writeSettingJson(UPGRADE_OFFER_CONFIG_KEY, normalized);
    return normalized;
  },

  async getUpgradeOfferForUser(
    userId?: string,
    planIdOverride?: 'MONTHLY' | '3_MONTHS' | 'YEARLY'
  ): Promise<UpgradeOfferUserStatus> {
    const cfg = await this.getUpgradeOfferConfig();
    const targetPlanId = planIdOverride || cfg.targetPlanId;
    const allPlans = await planCatalogService.getAllPlans({ includeInactive: true });
    const targetPlan = allPlans.find((p) => p.category === 'vip' && p.planKey === targetPlanId);
    const compPass = allPlans.find((p) => p.category === 'watch_pass' && p.planKey === cfg.comparisonPassId);
    const targetPlanCfg = await subscriptionService.getPlanConfig(targetPlanId);
    const compPassCfg = await watchPassService.getPlanConfig(cfg.comparisonPassId);

    const originalVipPriceRupees = targetPlan?.priceRupees ?? targetPlanCfg.priceRupees;
    const comparisonPassPriceRupees = compPass?.priceRupees ?? compPassCfg.priceRupees;

    const baseResult: UpgradeOfferUserStatus = {
      eligible: false,
      purchasedAmountRupees: 0,
      discountRupees: 0,
      originalVipPriceRupees,
      finalVipPriceRupees: originalVipPriceRupees,
      targetPlanId,
      targetPlanName: targetPlan?.name ?? targetPlanCfg.name,
      comparisonPassId: cfg.comparisonPassId,
      comparisonPassName: compPass?.name ?? compPassCfg.name,
      comparisonPassPriceRupees,
      remainingSeconds: 0,
      headlineText: cfg.headlineText,
      subtext: cfg.subtext,
    };

    if (!cfg.enabled || !userId) {
      return { ...baseResult, reason: !cfg.enabled ? 'Offer disabled' : 'Not authenticated' };
    }

    // Do not offer single-title VIP upgrade if user already holds an active VIP subscription
    const hasActiveSub = await subscriptionService.hasActiveSubscription(userId);
    if (hasActiveSub) {
      return { ...baseResult, reason: 'Already VIP subscriber' };
    }

    const db = getAdapter();
    const nowMs = Date.now();
    const windowStartIso = new Date(nowMs - cfg.offerDurationHours * 60 * 60 * 1000).toISOString();

    const { rows } = await db.query(
      `SELECT p.id, p.content_id, p.amount_paid, p.purchased_at, c.title as content_title
       FROM purchases p
       LEFT JOIN content c ON (p.content_id = c.id OR p.content_id = c.slug)
       WHERE p.user_id = ?
         AND p.status = 'COMPLETED'
         AND p.amount_paid > 0
         AND p.purchased_at >= ?
       ORDER BY p.purchased_at DESC
       LIMIT 1;`,
      [userId, windowStartIso]
    );

    const latestPurchase = rows?.[0] as
      | {
          id: string;
          content_id: string;
          amount_paid: number;
          purchased_at: string;
          content_title?: string | null;
        }
      | undefined;

    if (!latestPurchase) {
      return { ...baseResult, reason: 'No recent single-title purchase within window' };
    }

    const purchasedMs = new Date(latestPurchase.purchased_at).getTime();
    const expiresMs = purchasedMs + cfg.offerDurationHours * 60 * 60 * 1000;
    const remainingSeconds = Math.max(0, Math.floor((expiresMs - nowMs) / 1000));
    if (remainingSeconds <= 0) {
      return { ...baseResult, reason: 'Upgrade offer window expired' };
    }

    // purchases.amount_paid stores paise (e.g. 3000 = ₹30)
    const rawAmt = Number(latestPurchase.amount_paid || 0);
    const purchasedAmountRupees = rawAmt >= 100 ? Math.round(rawAmt / 100) : Math.round(rawAmt);
    if (purchasedAmountRupees <= 0) {
      return { ...baseResult, reason: 'Free unlock not eligible for monetary credit' };
    }

    const rawDiscount =
      cfg.discountMode === 'deduct_purchase_amount'
        ? purchasedAmountRupees
        : cfg.discountAmount;
    const finalVipPriceRupees = Math.max(1, originalVipPriceRupees - Math.max(0, rawDiscount));
    const appliedDiscountRupees = Math.max(0, originalVipPriceRupees - finalVipPriceRupees);

    if (appliedDiscountRupees <= 0) {
      return { ...baseResult, reason: 'No net discount' };
    }

    return {
      ...baseResult,
      eligible: true,
      purchaseId: latestPurchase.id,
      contentId: latestPurchase.content_id,
      purchaseTitle: latestPurchase.content_title || 'Single Title Unlock',
      purchasedAt: latestPurchase.purchased_at,
      purchasedAmountRupees,
      discountRupees: appliedDiscountRupees,
      finalVipPriceRupees,
      offerExpiresAt: new Date(expiresMs).toISOString(),
      remainingSeconds,
    };
  },
};
