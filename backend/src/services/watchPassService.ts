import crypto from 'crypto';
import { adminService } from './adminService.js';
import {
  watchPassRepository,
  WatchPassPlan,
  WatchPassRecord,
  WatchPassStatus,
} from '../repositories/watchPassRepository.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { planCatalogService } from './planCatalogService.js';

export interface WatchPassPlanConfig {
  id: string;
  plan: WatchPassPlan;
  name: string;
  durationLabel: string;
  durationDays: number;
  priceRupees: number;
  originalPriceRupees?: number | null;
  badgeLabel?: string;
  badgeColor?: string;
  isActive?: boolean;
  priority?: number;
  maxResolution: '720p' | '1080p';
  downloadAllowed: boolean;
  maxDevices: number;
  allowedDevicesLabel: string;
  allowedDeviceTypes: string[];
  description: string;
  popular?: boolean;
  highlight?: string;
  benefits: string[];
}

export const WATCH_PASS_DEVICE_LIMITS: Record<WatchPassPlan, { maxDevices: number; allowedDevicesLabel: string; allowedDeviceTypes: string[] }> = {
  PASS_24H: {
    maxDevices: 1,
    allowedDevicesLabel: '1 Device',
    allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
  },
  PASS_3D: {
    maxDevices: 1,
    allowedDevicesLabel: '1 Device',
    allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
  },
  PASS_7D: {
    maxDevices: 2,
    allowedDevicesLabel: '2 Devices (1 Tablet + 1 TV)',
    allowedDeviceTypes: ['Tablet', 'TV'],
  },
  PASS_15D: {
    maxDevices: 3,
    allowedDevicesLabel: '3 Devices (2 Tablets + 1 TV)',
    allowedDeviceTypes: ['Tablet', 'Tablet', 'TV'],
  },
  PASS_30D: {
    maxDevices: 4,
    allowedDevicesLabel: '4 Devices',
    allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
  },
};

const DURATION_DAYS_MAP: Record<string, number> = {
  PASS_24H: 1,
  PASS_3D: 3,
  PASS_7D: 7,
  PASS_15D: 15,
  PASS_30D: 30,
};

const PLAN_NAME_MAP: Record<string, string> = {
  PASS_24H: '24 Hours Pass',
  PASS_3D: '3 Days Pass',
  PASS_7D: '7 Days Pass',
  PASS_15D: '15 Days Pass',
  PASS_30D: '30 Days Pass',
};

const PLAN_DESC_MAP: Record<string, string> = {
  PASS_24H: '24 Hours Access • 720p HD • 1 Device',
  PASS_3D: '3 Days Access • 720p HD • 1 Device',
  PASS_7D: '7 Days Access • 1080p Full HD • 2 Devices',
  PASS_15D: '15 Days Access • 1080p Full HD • 3 Devices',
  PASS_30D: '30 Days Access • 1080p Full HD • 4 Devices',
};

export const watchPassService = {
  /**
   * Return dynamic plan pricing configured by the Administrator in app_settings.
   * Exactly 4 standard plans: 24H, 3D, 7D, 15D.
   */
  async getPlans(options?: { includeInactive?: boolean }): Promise<WatchPassPlanConfig[]> {
    const managed = await planCatalogService.getAllPlans({
      includeInactive: Boolean(options?.includeInactive),
    });
    const passItems = managed
      .filter((p) => p.category === 'watch_pass')
      .sort((a, b) => a.priority - b.priority);

    return passItems.map((item) => {
      const planKey = item.planKey as WatchPassPlan;
      const limits = WATCH_PASS_DEVICE_LIMITS[planKey] || WATCH_PASS_DEVICE_LIMITS.PASS_24H;
      const isPopular =
        planKey === 'PASS_7D' || /popular|recommended/i.test(item.badgeLabel || '');
      return {
        id: item.planKey,
        plan: planKey,
        name: item.name,
        durationLabel: item.durationLabel || `${item.durationDays} Days`,
        durationDays: item.durationDays,
        priceRupees: item.priceRupees,
        originalPriceRupees: item.originalPriceRupees ?? null,
        badgeLabel: item.badgeLabel || '',
        badgeColor: item.badgeColor || '#10B981',
        isActive: item.isActive,
        priority: item.priority,
        maxResolution: (item.maxResolution === '1080p' || item.durationDays >= 7) ? '1080p' : '720p',
        downloadAllowed: item.downloadAllowed ?? (item.durationDays >= 7),
        maxDevices: item.maxDevices ?? limits.maxDevices,
        allowedDevicesLabel: item.allowedDevicesLabel || limits.allowedDevicesLabel,
        allowedDeviceTypes: item.allowedDeviceTypes || limits.allowedDeviceTypes,
        description: item.description || PLAN_DESC_MAP[planKey] || 'FLOPSHOW Watch Pass',
        popular: isPopular,
        highlight: item.badgeLabel || undefined,
        benefits: item.benefits?.length ? item.benefits : ['Unlimited movies & web series'],
      };
    });
  },

  async getPlanConfig(plan: WatchPassPlan): Promise<WatchPassPlanConfig> {
    // Always check including inactive plans so existing PASS_15D owners/renewals remain intact
    const plans = await this.getPlans({ includeInactive: true });
    const found = plans.find(p => p.plan === plan);
    if (found) return found;

    const days = DURATION_DAYS_MAP[plan] || 1;
    const limits = WATCH_PASS_DEVICE_LIMITS[plan] || { maxDevices: 1, allowedDevicesLabel: '1 Device', allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'] };
    return {
      id: plan,
      plan,
      name: PLAN_NAME_MAP[plan] || `${days} Days Pass`,
      durationLabel: `${days} Days`,
      durationDays: days,
      priceRupees: 44,
      maxResolution: days >= 7 ? '1080p' : '720p',
      downloadAllowed: days >= 7,
      maxDevices: limits.maxDevices,
      allowedDevicesLabel: limits.allowedDevicesLabel,
      allowedDeviceTypes: limits.allowedDeviceTypes,
      description: PLAN_DESC_MAP[plan] || 'FLOPSHOW Watch Pass',
      benefits: ['Unlimited movies & web series'],
    };
  },

  /**
   * User submits a manual UPI payment for a catalog-wide Watch Pass.
   * Creates a PENDING request waiting for administrator approval.
   */
  async submitPassRequest(
    userId: string,
    data: {
      contentId?: string | null;
      plan: WatchPassPlan;
      utr: string;
      userName?: string;
      userEmail?: string;
    }
  ): Promise<WatchPassRecord> {
    if (!['PASS_24H', 'PASS_3D', 'PASS_7D', 'PASS_15D', 'PASS_30D'].includes(data.plan)) {
      const err = new Error('Invalid watch pass plan selected. Choose from 24H, 3D, 7D, 15D, or 30D.');
      (err as any).statusCode = 400;
      throw err;
    }

    let finalContentId: string | null = null;
    if (data.contentId && data.contentId !== 'ALL_CATALOG') {
      const content = await contentRepository.findByIdOrSlug(data.contentId);
      if (content) {
        finalContentId = content.id;
      }
    }

    const cleanUtr = (data.utr || '').trim().replace(/[^a-zA-Z0-9]/g, '');
    if (!cleanUtr || cleanUtr.length < 6 || cleanUtr.length > 35) {
      const err = new Error('Please enter a valid 6-35 character alphanumeric UPI UTR / Transaction reference.');
      (err as any).statusCode = 400;
      throw err;
    }

    // Check duplicate UTR across existing passes
    const existingWithUtr = await watchPassRepository.getByPaymentReference(cleanUtr);
    if (existingWithUtr) {
      if (existingWithUtr.status === 'ACTIVE') {
        const err = new Error('This payment UTR has already been approved for an active Watch Pass.');
        (err as any).statusCode = 409;
        throw err;
      }
      if (existingWithUtr.status === 'PENDING') {
        const err = new Error('A Watch Pass request with this UTR is already pending review.');
        (err as any).statusCode = 409;
        throw err;
      }
    }

    // Check if user already has a pending pass request
    const latest = await watchPassRepository.getUserLatestPass(userId);
    if (latest && latest.status === 'PENDING') {
      const err = new Error('You already have a Watch Pass request pending administrator verification.');
      (err as any).statusCode = 409;
      throw err;
    }

    const planConfig = await this.getPlanConfig(data.plan);
    const passId = `wpass_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    const createdPass = await watchPassRepository.createPass({
      id: passId,
      userId,
      contentId: finalContentId,
      plan: data.plan,
      durationDays: planConfig.durationDays,
      amountPaid: planConfig.priceRupees,
      status: 'PENDING',
      paymentMethod: 'MANUAL_UPI',
      paymentReference: cleanUtr,
      submittedAt: now,
    });

    // Check if AUTOMATIC APPROVAL mode is active
    const settings = await adminService.getSettings();
    if (settings.payment_approval_mode === 'AUTOMATIC') {
      try {
        return await this.approvePass(
          'SYSTEM_AUTO',
          createdPass.id,
          'Auto-approved via Automatic Approval mode'
        );
      } catch (autoErr) {
        console.error('[Automatic Approval] Error auto-approving watch pass:', autoErr);
      }
    }

    return createdPass;
  },

  /**
   * Admin approves a pending watch pass request.
   * Activates the pass and calculates expires_at.
   */
  async approvePass(
    adminId: string,
    passId: string,
    adminNote?: string
  ): Promise<WatchPassRecord> {
    const pass = await watchPassRepository.getById(passId);
    if (!pass) {
      const err = new Error('Watch pass request not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    if (pass.status === 'ACTIVE') {
      return pass;
    }

    if (pass.status !== 'PENDING') {
      const err = new Error(`Cannot approve watch pass with status "${pass.status}".`);
      (err as any).statusCode = 400;
      throw err;
    }

    const now = new Date();
    const durationDays = Number(pass.duration_days) || DURATION_DAYS_MAP[pass.plan] || 1;

    // Check if user currently has an active pass to extend validity seamlessly
    const currentActive = await watchPassRepository.getUserActivePass(pass.user_id);
    let baseTime = now.getTime();
    if (currentActive && currentActive.expires_at) {
      const currentExpiryMs = new Date(currentActive.expires_at).getTime();
      if (currentExpiryMs > baseTime) {
        baseTime = currentExpiryMs;
      }
    }

    const expiresAt = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const activatedAt = now.toISOString();

    return watchPassRepository.updateStatus(passId, 'ACTIVE', {
      adminId,
      adminNote: adminNote || 'Payment approved via Admin Ledger.',
      activatedAt,
      expiresAt,
    });
  },

  /**
   * Admin rejects a pending watch pass request.
   */
  async rejectPass(
    adminId: string,
    passId: string,
    adminNote?: string
  ): Promise<WatchPassRecord> {
    const pass = await watchPassRepository.getById(passId);
    if (!pass) {
      const err = new Error('Watch pass request not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    if (pass.status !== 'PENDING') {
      const err = new Error(`Cannot reject watch pass with status "${pass.status}".`);
      (err as any).statusCode = 400;
      throw err;
    }

    return watchPassRepository.updateStatus(passId, 'REJECTED', {
      adminId,
      adminNote: adminNote || 'Payment could not be verified by administrator.'
    });
  },

  /**
   * Check if a user currently has authorized active access via watch pass.
   * Catalog-wide: returns true for all titles while active.
   */
  async hasActivePass(userId: string, _contentId?: string): Promise<boolean> {
    return watchPassRepository.hasActivePass(userId);
  },

  /**
   * Get active pass capabilities (quality cap, download entitlement, time remaining, device limits).
   */
  async getActivePassCapabilities(userId: string): Promise<{
    hasActivePass: boolean;
    plan?: WatchPassPlan;
    maxResolution: '720p' | '1080p';
    downloadAllowed: boolean;
    maxDevices: number;
    allowedDevicesLabel: string;
    allowedDeviceTypes: string[];
    remainingHours: number;
    remainingDays: number;
    expiresAt?: string;
  }> {
    const active = await watchPassRepository.getUserActivePass(userId);
    if (!active || !active.expires_at) {
      return {
        hasActivePass: false,
        maxResolution: '1080p',
        downloadAllowed: false,
        maxDevices: 1,
        allowedDevicesLabel: '1 Device',
        allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'],
        remainingHours: 0,
        remainingDays: 0,
      };
    }

    const now = Date.now();
    const end = new Date(active.expires_at).getTime();
    const diffMs = Math.max(0, end - now);
    const remainingHours = Math.ceil(diffMs / (1000 * 60 * 60));
    const remainingDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    const is1080p = active.plan === 'PASS_7D' || active.plan === 'PASS_15D' || active.plan === 'PASS_30D';
    const limits = WATCH_PASS_DEVICE_LIMITS[active.plan] || { maxDevices: 1, allowedDevicesLabel: '1 Device', allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'] };

    return {
      hasActivePass: true,
      plan: active.plan,
      maxResolution: is1080p ? '1080p' : '720p',
      downloadAllowed: is1080p,
      maxDevices: limits.maxDevices,
      allowedDevicesLabel: limits.allowedDevicesLabel,
      allowedDeviceTypes: limits.allowedDeviceTypes,
      remainingHours,
      remainingDays,
      expiresAt: active.expires_at,
    };
  },

  /**
   * Get pass status for user (for DetailsPage and PlansPage).
   */
  async getContentPassStatus(userId: string, contentId?: string): Promise<{
    hasActivePass: boolean;
    activePass: (WatchPassRecord & {
      remainingHours: number;
      remainingDays: number;
      maxResolution: string;
      downloadAllowed: boolean;
      maxDevices: number;
      allowedDevicesLabel: string;
      allowedDeviceTypes: string[];
    }) | null;
    pendingPass: WatchPassRecord | null;
    latestPass: WatchPassRecord | null;
    isExpired: boolean;
  }> {
    await watchPassRepository.markExpiredPasses();

    const active = await watchPassRepository.getUserActivePass(userId, contentId);
    const latest = await watchPassRepository.getUserLatestPass(userId, contentId);

    let activeWithRemaining = null;
    if (active && active.expires_at) {
      const now = new Date().getTime();
      const end = new Date(active.expires_at).getTime();
      const diffMs = Math.max(0, end - now);
      const remainingHours = Math.ceil(diffMs / (1000 * 60 * 60));
      const remainingDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const is1080p = active.plan === 'PASS_7D' || active.plan === 'PASS_15D' || active.plan === 'PASS_30D';
      const limits = WATCH_PASS_DEVICE_LIMITS[active.plan] || { maxDevices: 1, allowedDevicesLabel: '1 Device', allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'] };

      activeWithRemaining = {
        ...active,
        remainingHours,
        remainingDays,
        maxResolution: is1080p ? '1080p' : '720p',
        downloadAllowed: is1080p,
        maxDevices: limits.maxDevices,
        allowedDevicesLabel: limits.allowedDevicesLabel,
        allowedDeviceTypes: limits.allowedDeviceTypes,
      };
    }

    const pending = latest && latest.status === 'PENDING' ? latest : null;
    const isExpired = Boolean(latest && latest.status === 'EXPIRED' && !activeWithRemaining);

    return {
      hasActivePass: Boolean(activeWithRemaining),
      activePass: activeWithRemaining,
      pendingPass: pending,
      latestPass: latest,
      isExpired,
    };
  },

  /**
   * Get all passes for a user (Active vs Expired vs Pending).
   */
  async getUserPasses(userId: string): Promise<{
    activePasses: Array<WatchPassRecord & {
      remainingHours: number;
      remainingDays: number;
      maxResolution: string;
      downloadAllowed: boolean;
      maxDevices: number;
      allowedDevicesLabel: string;
      allowedDeviceTypes: string[];
    }>;
    expiredPasses: WatchPassRecord[];
    pendingPasses: WatchPassRecord[];
  }> {
    const all = await watchPassRepository.getUserPasses(userId);
    const now = new Date().getTime();

    const activePasses: Array<WatchPassRecord & {
      remainingHours: number;
      remainingDays: number;
      maxResolution: string;
      downloadAllowed: boolean;
      maxDevices: number;
      allowedDevicesLabel: string;
      allowedDeviceTypes: string[];
    }> = [];
    const expiredPasses: WatchPassRecord[] = [];
    const pendingPasses: WatchPassRecord[] = [];

    for (const p of all) {
      if (p.status === 'ACTIVE' && p.expires_at) {
        const end = new Date(p.expires_at).getTime();
        const diffMs = Math.max(0, end - now);
        const is1080p = p.plan === 'PASS_7D' || p.plan === 'PASS_15D' || p.plan === 'PASS_30D';
        const limits = WATCH_PASS_DEVICE_LIMITS[p.plan] || { maxDevices: 1, allowedDevicesLabel: '1 Device', allowedDeviceTypes: ['Mobile', 'Tablet', 'TV', 'Laptop'] };

        activePasses.push({
          ...p,
          remainingHours: Math.ceil(diffMs / (1000 * 60 * 60)),
          remainingDays: Math.ceil(diffMs / (1000 * 60 * 60 * 24)),
          maxResolution: is1080p ? '1080p' : '720p',
          downloadAllowed: is1080p,
          maxDevices: limits.maxDevices,
          allowedDevicesLabel: limits.allowedDevicesLabel,
          allowedDeviceTypes: limits.allowedDeviceTypes,
        });
      } else if (p.status === 'EXPIRED') {
        expiredPasses.push(p);
      } else if (p.status === 'PENDING') {
        pendingPasses.push(p);
      }
    }

    return {
      activePasses,
      expiredPasses,
      pendingPasses,
    };
  },

  /**
   * Admin: get pass requests with optional status filter.
   */
  async getAllPasses(statusFilter?: WatchPassStatus, limit = 100): Promise<WatchPassRecord[]> {
    return watchPassRepository.getAllPasses(statusFilter, limit);
  },

  /**
   * Admin: strictly separated Watch Pass metrics.
   */
  async getAnalytics() {
    return watchPassRepository.getMetrics();
  }
};
