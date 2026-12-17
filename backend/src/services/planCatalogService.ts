import { getAdapter } from '../db/adapter.js';
import { adminService } from './adminService.js';
import { bumpConfigRevision } from './configRevisionService.js';
import { getOrLoadCached, invalidateResponseCache } from './responseCacheService.js';

export type PlanCategory = 'single_title' | 'watch_pass' | 'vip';

export interface ManagedPlanItem {
  id: string;
  category: PlanCategory;
  planKey: string;
  name: string;
  description: string;
  priceRupees: number;
  originalPriceRupees: number | null;
  durationDays: number;
  durationLabel: string;
  badgeLabel: string;
  badgeColor: string;
  isActive: boolean;
  priority: number;
  maxResolution?: string;
  downloadAllowed?: boolean;
  maxDevices?: number;
  allowedDevicesLabel?: string;
  allowedDeviceTypes?: string[];
  benefits: string[];
}

export const PLANS_CATALOG_CONFIG_KEY = 'plans_catalog_config';

function isRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function buildDefaultPlansCatalog(settings: Record<string, string>): ManagedPlanItem[] {
  const moviePrice = Math.max(1, parseInt(settings.per_movie_price || '30', 10) || 30);
  const seriesPrice = Math.max(1, parseInt(settings.per_series_price || '35', 10) || 35);
  const p24 = Math.max(1, parseInt(settings.watch_pass_price_24h || '19', 10) || 19);
  const p3d = Math.max(1, parseInt(settings.watch_pass_price_3d || '29', 10) || 29);
  const p7d = Math.max(1, parseInt(settings.watch_pass_price_7d || '44', 10) || 44);
  const p15d = Math.max(1, parseInt(settings.watch_pass_price_15d || '69', 10) || 69);
  const pMonthly = Math.max(1, parseInt(settings.subscription_price_monthly || '89', 10) || 89);
  const p3Months = Math.max(1, parseInt(settings.subscription_price_3_months || '189', 10) || 189);
  const pYearly = Math.max(1, parseInt(settings.subscription_price_yearly || '449', 10) || 449);

  return [
    {
      id: 'SINGLE_MOVIE',
      category: 'single_title',
      planKey: 'MOVIE',
      name: 'Single Movie Unlock',
      description: 'Unlock 1 movie with 30-day access & HD playback.',
      priceRupees: moviePrice,
      originalPriceRupees: null,
      durationDays: 30,
      durationLabel: '30 Days',
      badgeLabel: '',
      badgeColor: '#60A5FA',
      isActive: true,
      priority: 1,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 2,
      allowedDevicesLabel: '2 Devices',
      allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
      benefits: ['30 Days Single Movie Access', 'Full HD 1080p', 'Download Available'],
    },
    {
      id: 'SINGLE_SERIES',
      category: 'single_title',
      planKey: 'SERIES',
      name: 'Single Web Series Unlock',
      description: 'Unlock all seasons & episodes of 1 series for 30 days.',
      priceRupees: seriesPrice,
      originalPriceRupees: null,
      durationDays: 30,
      durationLabel: '30 Days',
      badgeLabel: '',
      badgeColor: '#F5C518',
      isActive: true,
      priority: 2,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 2,
      allowedDevicesLabel: '2 Devices',
      allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
      benefits: ['Full Season & Episodes Unlock', 'Full HD 1080p', 'Download Available'],
    },
    {
      id: 'PASS_24H',
      category: 'watch_pass',
      planKey: 'PASS_24H',
      name: '24 Hours Pass',
      description: '24 Hours Access • 720p HD • 1 Device',
      priceRupees: p24,
      originalPriceRupees: null,
      durationDays: 1,
      durationLabel: '24 Hours',
      badgeLabel: 'Quick Pass',
      badgeColor: '#60A5FA',
      isActive: true,
      priority: 1,
      maxResolution: '720p',
      downloadAllowed: false,
      maxDevices: 1,
      allowedDevicesLabel: '1 Device (Mobile / Tablet / TV)',
      allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
      benefits: ['24 Hours Access', 'HD 720p', '1 Device', 'Unlimited catalog streaming'],
    },
    {
      id: 'PASS_3D',
      category: 'watch_pass',
      planKey: 'PASS_3D',
      name: '3 Days Pass',
      description: '3 Days Access • 720p HD • 1 Device',
      priceRupees: p3d,
      originalPriceRupees: null,
      durationDays: 3,
      durationLabel: '3 Days',
      badgeLabel: 'Weekend Pass',
      badgeColor: '#A78BFA',
      isActive: true,
      priority: 2,
      maxResolution: '720p',
      downloadAllowed: false,
      maxDevices: 1,
      allowedDevicesLabel: '1 Device (Mobile / Tablet / TV)',
      allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
      benefits: ['3 Days Access', 'HD 720p', '1 Device', 'Binge Weekend Access'],
    },
    {
      id: 'PASS_7D',
      category: 'watch_pass',
      planKey: 'PASS_7D',
      name: '7 Days Pass',
      description: '7 Days Access • 1080p Full HD • 2 Devices',
      priceRupees: p7d,
      originalPriceRupees: null,
      durationDays: 7,
      durationLabel: '7 Days',
      badgeLabel: 'Most Popular',
      badgeColor: '#10B981',
      isActive: true,
      priority: 3,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 2,
      allowedDevicesLabel: '2 Devices (1 Tablet + 1 TV)',
      allowedDeviceTypes: ['Tablet', 'TV'],
      benefits: ['7 Days Access', 'Full HD 1080p', 'Download Available', '2 Devices'],
    },
    {
      id: 'PASS_15D',
      category: 'watch_pass',
      planKey: 'PASS_15D',
      name: '15 Days Pass',
      description: '15 Days Access • 1080p Full HD • 3 Devices',
      priceRupees: p15d,
      originalPriceRupees: null,
      durationDays: 15,
      durationLabel: '15 Days',
      badgeLabel: 'Optional Pass',
      badgeColor: '#F5C518',
      // Hidden by default; existing 15-day pass owners keep active entitlements
      isActive: false,
      priority: 4,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 3,
      allowedDevicesLabel: '3 Devices (2 Tablets + 1 TV)',
      allowedDeviceTypes: ['Tablet', 'Tablet', 'TV'],
      benefits: ['15 Days Access', 'Full HD 1080p', 'Download Available', '3 Devices'],
    },
    {
      id: 'MONTHLY',
      category: 'vip',
      planKey: 'MONTHLY',
      name: 'Monthly Plan',
      description: '30 days full catalog access with HD & 1080p playback.',
      priceRupees: pMonthly,
      originalPriceRupees: null,
      durationDays: 30,
      durationLabel: '30 Days',
      badgeLabel: 'Starter VIP',
      badgeColor: '#F5C518',
      isActive: true,
      priority: 1,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 4,
      allowedDevicesLabel: '4 Devices',
      benefits: ['30 Days Full Catalog', 'Full HD 1080p', 'Offline Downloads', 'Ad-Free Experience'],
    },
    {
      id: '3_MONTHS',
      category: 'vip',
      planKey: '3_MONTHS',
      name: '3 Months Plan',
      description: '90 days full catalog access with HD & 1080p playback. Great quarterly value!',
      priceRupees: p3Months,
      originalPriceRupees: pMonthly * 3 > p3Months ? pMonthly * 3 : null,
      durationDays: 90,
      durationLabel: '90 Days',
      badgeLabel: 'Most Popular',
      badgeColor: '#10B981',
      isActive: true,
      priority: 2,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 4,
      allowedDevicesLabel: '4 Devices',
      benefits: ['90 Days Full Catalog', 'Full HD 1080p', 'Offline Downloads', 'Quarterly Savings'],
    },
    {
      id: 'YEARLY',
      category: 'vip',
      planKey: 'YEARLY',
      name: '12 Months / Full Year',
      description: 'Best value! 365 days of unlimited movies and webseries across all devices.',
      priceRupees: pYearly,
      originalPriceRupees: pMonthly * 12 > pYearly ? pMonthly * 12 : null,
      durationDays: 365,
      durationLabel: '365 Days',
      badgeLabel: 'Best Value',
      badgeColor: '#F5C518',
      isActive: true,
      priority: 3,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 5,
      allowedDevicesLabel: '5 Devices',
      benefits: ['365 Days Full Catalog', 'Full HD 1080p', 'Offline Downloads', 'Maximum Annual Savings'],
    },
  ];
}

function normalizePlansCatalog(
  rawList: unknown,
  settings: Record<string, string>
): ManagedPlanItem[] {
  const defaults = buildDefaultPlansCatalog(settings);
  const byId = new Map<string, ManagedPlanItem>(defaults.map((p) => [p.id, p]));
  if (!Array.isArray(rawList)) {
    return defaults;
  }

  const parsedMap = new Map<string, ManagedPlanItem>();
  for (const item of rawList) {
    if (!isRecord(item)) continue;
    const rawId = typeof item.id === 'string' ? item.id.trim().toUpperCase() : '';
    const base = byId.get(rawId);
    if (!base) continue;

    const priceNum = Number(item.priceRupees);
    const origNum = item.originalPriceRupees === null || item.originalPriceRupees === undefined || item.originalPriceRupees === ''
      ? null
      : Number(item.originalPriceRupees);
    const durNum = Number(item.durationDays);
    const prioNum = Number(item.priority);

    const benefits = Array.isArray(item.benefits)
      ? item.benefits.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 8)
      : base.benefits;

    parsedMap.set(base.id, {
      ...base,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : base.name,
      description:
        typeof item.description === 'string'
          ? item.description.trim().slice(0, 240)
          : base.description,
      priceRupees: Number.isFinite(priceNum) && priceNum >= 1 ? Math.round(priceNum) : base.priceRupees,
      originalPriceRupees:
        origNum !== null && Number.isFinite(origNum) && origNum > 0 ? Math.round(origNum) : null,
      durationDays: Number.isFinite(durNum) && durNum >= 1 ? Math.round(durNum) : base.durationDays,
      durationLabel:
        typeof item.durationLabel === 'string' && item.durationLabel.trim()
          ? item.durationLabel.trim().slice(0, 40)
          : base.durationLabel,
      badgeLabel: typeof item.badgeLabel === 'string' ? item.badgeLabel.trim().slice(0, 40) : base.badgeLabel,
      badgeColor:
        typeof item.badgeColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.badgeColor.trim())
          ? item.badgeColor.trim()
          : base.badgeColor,
      isActive: typeof item.isActive === 'boolean' ? item.isActive : base.isActive,
      priority: Number.isFinite(prioNum) && prioNum >= 1 ? Math.round(prioNum) : base.priority,
      benefits: benefits.length > 0 ? benefits : base.benefits,
    });
  }

  for (const def of defaults) {
    if (!parsedMap.has(def.id)) {
      parsedMap.set(def.id, def);
    }
  }

  const all = Array.from(parsedMap.values());
  const categories: PlanCategory[] = ['single_title', 'watch_pass', 'vip'];
  const normalized: ManagedPlanItem[] = [];
  for (const cat of categories) {
    const group = all
      .filter((p) => p.category === cat)
      .sort((a, b) => a.priority - b.priority);
    group.forEach((p, idx) => {
      normalized.push({ ...p, priority: idx + 1 });
    });
  }
  return normalized;
}

export const planCatalogService = {
  async getAllPlans(options?: { includeInactive?: boolean }): Promise<ManagedPlanItem[]> {
    const includeInactive = Boolean(options?.includeInactive);
    const catalog = await getOrLoadCached('plan_catalog:all', async () => {
      const settings = await adminService.getSettings();
      const rawJson = settings[PLANS_CATALOG_CONFIG_KEY];
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          return normalizePlansCatalog(parsed, settings);
        } catch {
          // fallback cleanly
        }
      }
      return buildDefaultPlansCatalog(settings);
    });

    return includeInactive ? catalog : catalog.filter((p) => p.isActive);
  },

  async savePlansCatalog(inputPlans: unknown): Promise<ManagedPlanItem[]> {
    const settings = await adminService.getSettings();
    const normalized = normalizePlansCatalog(inputPlans, settings);
    const db = getAdapter();
    const now = new Date().toISOString();

    const pairs: Record<string, string> = {
      [PLANS_CATALOG_CONFIG_KEY]: JSON.stringify(normalized),
    };

    const byId = new Map(normalized.map((p) => [p.id, p]));
    if (byId.has('SINGLE_MOVIE')) pairs.per_movie_price = String(byId.get('SINGLE_MOVIE')!.priceRupees);
    if (byId.has('SINGLE_SERIES')) pairs.per_series_price = String(byId.get('SINGLE_SERIES')!.priceRupees);
    if (byId.has('PASS_24H')) pairs.watch_pass_price_24h = String(byId.get('PASS_24H')!.priceRupees);
    if (byId.has('PASS_3D')) pairs.watch_pass_price_3d = String(byId.get('PASS_3D')!.priceRupees);
    if (byId.has('PASS_7D')) pairs.watch_pass_price_7d = String(byId.get('PASS_7D')!.priceRupees);
    if (byId.has('PASS_15D')) pairs.watch_pass_price_15d = String(byId.get('PASS_15D')!.priceRupees);
    if (byId.has('MONTHLY')) pairs.subscription_price_monthly = String(byId.get('MONTHLY')!.priceRupees);
    if (byId.has('3_MONTHS')) pairs.subscription_price_3_months = String(byId.get('3_MONTHS')!.priceRupees);
    if (byId.has('YEARLY')) pairs.subscription_price_yearly = String(byId.get('YEARLY')!.priceRupees);

    for (const [k, v] of Object.entries(pairs)) {
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
        [k, v, now]
      );
    }

    invalidateResponseCache();
    await bumpConfigRevision().catch(() => {});
    return normalized;
  },

  /**
   * Sync price changes written through legacy endpoints (`monetization/admin` or `watch-passes/admin/plans`)
   * back into `plans_catalog_config` if it exists so both Admin flows remain 100% consistent.
   */
  async syncPricesIntoCatalog(priceOverrides: Partial<Record<string, number>>): Promise<void> {
    const settings = await adminService.getSettings();
    const rawJson = settings[PLANS_CATALOG_CONFIG_KEY];
    if (!rawJson) return;

    try {
      const current = normalizePlansCatalog(JSON.parse(rawJson), settings);
      let changed = false;
      const updated = current.map((p) => {
        const nextPrice = priceOverrides[p.id];
        if (typeof nextPrice === 'number' && Number.isFinite(nextPrice) && nextPrice >= 1 && nextPrice !== p.priceRupees) {
          changed = true;
          return { ...p, priceRupees: Math.round(nextPrice) };
        }
        return p;
      });
      if (changed) {
        const db = getAdapter();
        await db.run(
          `INSERT INTO app_settings (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`,
          [PLANS_CATALOG_CONFIG_KEY, JSON.stringify(updated), new Date().toISOString()]
        );
        invalidateResponseCache();
      }
    } catch {
      // ignore invalid legacy JSON
    }
  },
};
