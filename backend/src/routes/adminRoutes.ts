import { Router, Request, Response } from 'express';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { adminService } from '../services/adminService.js';
import { footerConfigService } from '../services/footerConfigService.js';
import { streamingServersService } from '../services/streamingServersService.js';
import { invalidateSourceEngineCache } from '../services/sourceEngineService.js';
import { mediaService } from '../services/mediaService.js';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { requireAdmin, requireSuperAdmin, requirePermission, requireAnyPermission } from '../middlewares/adminMiddleware.js';
import { uploadMediaMiddleware, isVideoFile, isImageFile } from '../middlewares/uploadMiddleware.js';
import { metadataImportService } from '../services/metadataImportService.js';
import { cloudinaryService, isCloudinaryConfigured, cleanupLocalFile } from '../services/cloudinaryService.js';
import { config } from '../config/env.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { mediaRepository } from '../repositories/mediaRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import { promoService } from '../services/promoService.js';
import { ALL_ADMIN_PERMISSIONS, isSuperAdminUser } from '../services/authService.js';
import { getAdapter } from '../db/adapter.js';
import { ingestionService } from '../services/ingestionService.js';
import { metadataCron } from '../jobs/metadataCron.js';
import { telegramService } from '../services/telegramService.js';
import {
  backfillMissingSeriesEpisodes,
  expandCatalogTo2000,
  expandLatestIndianCatalog,
  importCustomCatalog,
  syncAllTmdbMetadata,
  getTmdbDirectory,
} from '../services/catalogSyncService.js';
import {
  homeCurationService,
  HOME_CURATION_ROW_DEFS,
  HeroShuffleMode,
} from '../services/homeCurationService.js';
import { bumpConfigRevision } from '../services/configRevisionService.js';
import { listAdminAuditLogs, recordAdminAuditLog } from '../services/auditLogService.js';
import {
  getEnrichmentStatus,
  resetEnrichmentChecklist,
  runSingleEnrichmentTick,
} from '../services/metadataEnricherWorker.js';
import {
  bulkImporterService,
  BulkJobKind,
  SUPPORTED_BATCH_GENRES,
} from '../services/bulkImporterService.js';
import { cashfreeService, sanitizeCashfreeCredential } from '../services/cashfreeService.js';
import { planCatalogService } from '../services/planCatalogService.js';
import { customizationConfigService } from '../services/customizationConfigService.js';
import { contentRequestsService } from '../services/contentRequestsService.js';
import { appInstallService } from '../services/appInstallService.js';
import { otpService } from '../services/otpService.js';

export const adminRouter = Router();

const param = (p: string | string[] | undefined): string => (Array.isArray(p) ? p[0] : p || '');

// Protect ALL admin routes with Auth + Admin Role Check
adminRouter.use(requireAuth);
adminRouter.use(requireAdmin);

// Bump global config_revision and record immutable admin audit trail on mutations
adminRouter.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) && !req.path.includes('login')) {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        void bumpConfigRevision();
        const actor = (req as AuthenticatedRequest).user;
        if (actor?.id) {
          const cleanPath = req.path.replace(/^\/+/, '');
          const targetType = cleanPath.split('/')[0] || 'admin';
          const rawTargetId = (req.params as Record<string, unknown> | undefined)?.id ?? cleanPath.split('/')[1] ?? null;
          void recordAdminAuditLog({
            adminId: actor.id,
            action: `${req.method.toUpperCase()} /api/admin/${cleanPath}`,
            targetType,
            targetId: rawTargetId ? String(rawTargetId) : null,
            details: req.body && typeof req.body === 'object' ? req.body : undefined,
            req,
          });
        }
      }
    });
  }
  next();
});

// Super-Admin read-only audit log inspection
adminRouter.get('/audit-logs', requireSuperAdmin, async (req, res, next) => {
  try {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
    const logs = await listAdminAuditLogs(limit);
    res.json({ success: true, count: logs.length, logs });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 0. ADMIN SESSION VERIFICATION
// ----------------------------------------------------------------------------
adminRouter.get('/session', async (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user;
  if (!admin) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
    return;
  }
  res.json({
    success: true,
    admin: {
      id: admin.id,
      email: admin.email,
      name: admin.name || 'Admin',
      role: admin.role,
      is_super_admin: isSuperAdminUser(admin) ? 1 : (Number(admin.is_super_admin) === 1 ? 1 : 0),
      permissions: admin.permissions || [],
      status: admin.status || 'ACTIVE'
    }
  });
});

// ----------------------------------------------------------------------------
// 1. DASHBOARD & STATS
// ----------------------------------------------------------------------------
adminRouter.get('/dashboard', requirePermission('analytics'), async (req, res, next) => {
  try {
    const tzOffset = req.query.tzOffset ? parseInt(req.query.tzOffset as string, 10) : undefined;
    const stats = await adminService.getDashboardStats(tzOffset);
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/today-details', requirePermission('analytics'), async (req, res, next) => {
  try {
    const type = String(req.query.type || 'revenue');
    const tzOffset = req.query.tzOffset ? parseInt(req.query.tzOffset as string, 10) : undefined;
    const details = await adminService.getTodayDetails(type, tzOffset);
    res.json({ success: true, ...details });
  } catch (err) {
    next(err);
  }
});


// Unified analytics: all-time breakdown across all hybrid categories
adminRouter.get('/analytics', requirePermission('analytics'), async (req, res, next) => {
  try {
    const filter = ((req.query.filter as string) || 'ALL').toUpperCase() as any;
    const data = await adminService.getUnifiedAnalytics(filter);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// Daily analytics: today figures for each hybrid category
adminRouter.get('/daily-analytics', requirePermission('analytics'), async (req, res, next) => {
  try {
    const filter = ((req.query.filter as string) || 'ALL').toUpperCase() as any;
    const tzOffset = req.query.tzOffset ? parseInt(req.query.tzOffset as string, 10) : undefined;
    const data = await adminService.getDailyAnalytics(filter, tzOffset);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});
adminRouter.get('/users', requirePermission('users'), async (_req, res, next) => {
  try {
    const users = await adminService.getAllUsers();
    res.json({ count: users.length, users });
  } catch (err) {
    next(err);
  }
});

adminRouter.get(['/promos/redemptions', '/promo-redemptions'], requirePermission('promos'), async (req, res, next) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const redemptions = await promoService.getAllRedemptionsAdmin(limit);
    res.json({ success: true, redemptions });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/users', requirePermission('users'), async (req, res, next) => {
  try {
    const { userIds } = req.body;
    const currentAdminId = (req as any).user?.id;
    if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'No users selected for deletion.' } });
      return;
    }
    const result = await adminService.deleteUsers(currentAdminId, userIds);
    res.json({ success: true, ...result });
  } catch (err: any) {
    if (err.statusCode) {
      res.status(err.statusCode).json({ error: { code: 'FORBIDDEN', message: err.message } });
      return;
    }
    next(err);
  }
});


adminRouter.get('/transactions', requirePermission('analytics'), async (req, res, next) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const transactions = await adminService.getAllTransactions(limit);
    res.json({ count: transactions.length, transactions });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/purchases', requirePermission('analytics'), async (req, res, next) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
    const purchases = await adminService.getAllPurchases(limit, offset);
    res.json({ count: purchases.length, purchases });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/users/:id/status', requirePermission('users'), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!status || !['ACTIVE', 'SUSPENDED'].includes(status)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Status must be ACTIVE or SUSPENDED.' } });
      return;
    }
    await adminService.updateUserStatus(param(req.params.id), status);
    res.json({ success: true, message: `User status updated to ${status}.` });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users/:id/purchases', requirePermission('users'), async (req, res, next) => {
  try {
    const purchases = await adminService.getUserPurchases(param(req.params.id));
    res.json({ count: purchases.length, purchases });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users/:id/transactions', requirePermission('users'), async (req, res, next) => {
  try {
    const transactions = await adminService.getUserTransactions(param(req.params.id));
    res.json({ count: transactions.length, transactions });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users/:id', requirePermission('users'), async (req, res, next) => {
  try {
    const user = await adminService.getUserDetails(param(req.params.id));
    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/users/:id/reset-password', requirePermission('users'), async (req, res, next) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'New password is required.' } });
      return;
    }
    await adminService.resetUserPassword(param(req.params.id), newPassword);
    res.json({ success: true, message: 'User password reset successfully.' });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 2. FILE UPLOADS (Videos & Images)
// ----------------------------------------------------------------------------
adminRouter.post('/upload', requirePermission('catalog'), (req: Request, res: Response, next) => {
  uploadMediaMiddleware.single('file')(req, res, async (err: any) => {
    if (err) {
      if (err.name === 'MulterError') {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: {
              code: 'FILE_TOO_LARGE',
              message: 'Video file size exceeds the allowed limit (1GB). Please select a compressed file or stream URL.'
            }
          });
        }
        return res.status(400).json({
          error: {
            code: err.code || 'UPLOAD_ERROR',
            message: err.message || 'File upload failed.'
          }
        });
      }
      return res.status(400).json({
        error: {
          code: 'INVALID_FILE',
          message: err.message || 'The selected file is not supported.'
        }
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: { code: 'NO_FILE', message: 'No file was uploaded.' } });
    }

    const isVid = isVideoFile(req.file);
    const localFilePath = req.file.path;

    try {
      const result = await uploadSingleMediaFile(req.file);
      return res.status(201).json({
        success: true,
        ...result
      });
    } catch (innerErr: any) {
      await cleanupLocalFile(localFilePath);
      return res.status(500).json({
        error: {
          code: 'UPLOAD_FAILED',
          message: innerErr.message || 'Failed to upload media file.',
        },
      });
    }
  });
});

// ----------------------------------------------------------------------------
// 3. CONTENT MANAGEMENT & TRENDING #1
// ----------------------------------------------------------------------------
adminRouter.get('/content', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { status, type, genre, featured, trending, search, sortBy, limit, offset, page, all } = req.query;
    const isAll = all === 'true' || all === '1';
    const parsedLimit = isAll ? 5000 : (limit ? Math.max(1, Math.min(200, parseInt(limit as string, 10))) : 5000);
    const parsedPage = page ? Math.max(1, parseInt(page as string, 10)) : 1;
    const parsedOffset = offset ? Math.max(0, parseInt(offset as string, 10)) : (page ? (parsedPage - 1) * parsedLimit : 0);

    const filterArgs = {
      status: status as any,
      type: type as any,
      genreSlug: genre as string,
      featured: featured !== undefined && featured !== '' ? featured === 'true' : undefined,
      trendingOnly: trending === 'true',
      search: search as string,
    };

    const [items, totalCount] = await Promise.all([
      adminService.listAllContent({
        ...filterArgs,
        sortBy: sortBy as any,
        limit: parsedLimit,
        offset: parsedOffset,
        all: isAll,
      }),
      contentRepository.count({
        ...filterArgs,
        status: filterArgs.status || 'ALL',
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalCount / Math.max(1, parsedLimit)));
    res.json({
      count: items.length,
      totalCount,
      page: parsedPage,
      limit: parsedLimit,
      totalPages,
      items,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/content', requirePermission('catalog'), async (req, res, next) => {
  try {
    const contentId = await adminService.createContent(req.body);
    res.status(201).json({
      success: true,
      message: 'Content created successfully.',
      contentId,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/content/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.updateContent(param(req.params.id), req.body);
    res.json({ success: true, message: `Content ${req.params.id} updated successfully.` });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/content/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.deleteContent(param(req.params.id));
    res.json({ success: true, message: `Content ${req.params.id} deleted successfully.` });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/content/:id/status', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!status || !['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'Status must be one of: DRAFT, PUBLISHED, ARCHIVED.' },
      });
      return;
    }
    await adminService.updateStatus(param(req.params.id), status);
    res.json({ success: true, message: `Status of ${req.params.id} set to ${status}.` });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/content/:id/price', requireAnyPermission('monetization', 'catalog'), async (req, res, next) => {
  try {
    const { priceRupees, customPriceRupees } = req.body;
    if (priceRupees === undefined || isNaN(Number(priceRupees))) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'Valid priceRupees number is required.' },
      });
      return;
    }
    const resolvedCustom = customPriceRupees !== undefined
      ? (customPriceRupees === null || customPriceRupees === '' ? null : Number(customPriceRupees))
      : undefined;
    await adminService.updatePrice(param(req.params.id), Number(priceRupees), resolvedCustom);
    res.json({ success: true, message: `Price of ${req.params.id} updated to ₹${priceRupees}.` });
  } catch (err) {
    next(err);
  }
});

// TRENDING #1 CONTROL
adminRouter.patch('/content/:id/trending', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { position } = req.body;
    const parsedPosition = position === null || position === '' ? null : Number(position);
    await adminService.setTrendingPosition(param(req.params.id), parsedPosition);
    res.json({
      success: true,
      message:
        parsedPosition === 1
          ? `"${req.params.id}" is now set as TRENDING #1.`
          : `Trending position updated to ${parsedPosition ?? 'none'}.`,
    });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 3B. QUICK ADD & AUTO IMPORT (Online Metadata Providers)
// ----------------------------------------------------------------------------
adminRouter.get('/auto-import/search', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { query, year, type } = req.query;
    if (!query || typeof query !== 'string' || query.trim() === '') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Search query is required.' } });
      return;
    }
    const parsedYear = year ? parseInt(year as string, 10) : undefined;
    const parsedType = type === 'SERIES' ? 'SERIES' : 'MOVIE';
    const results = await metadataImportService.search(query, parsedYear, parsedType);
    res.json({ success: true, count: results.length, results });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/auto-import/details', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { providerId, type } = req.query;
    if (!providerId || typeof providerId !== 'string') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'providerId is required.' } });
      return;
    }
    const parsedType = type === 'SERIES' ? 'SERIES' : 'MOVIE';
    const details = await metadataImportService.getDetails(providerId, parsedType);
    res.json({ success: true, details });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/auto-import/import', requirePermission('catalog'), async (req, res, next) => {
  try {
    const result = await metadataImportService.importContent(req.body);
    res.status(201).json({
      success: true,
      message: `"${result.title}" imported successfully to FLOPSHOW catalog.`,
      result,
    });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 3C. AUTOMATED METADATA INGESTION ENGINE
// ----------------------------------------------------------------------------

/** Manual trigger: run ingestion now */
adminRouter.post('/ingest-now', requirePermission('catalog'), async (req, res, next) => {
  try {
    if (ingestionService.isRunning()) {
      res.status(409).json({
        success: false,
        error: { code: 'INGESTION_IN_PROGRESS', message: 'An ingestion run is already in progress.' }
      });
      return;
    }

    const filters = { maxTitlesPerRun: 30, ...(req.body?.filters || {}) };
    const result = await ingestionService.runNow(filters);
    res.json({
      success: true,
      message: `Ingestion complete: ${result.imported} titles imported.`,
      result,
    });
  } catch (err) {
    next(err);
  }
});

/** Get ingestion status (last run info, enabled state, scheduler state) */
const handleGetIngestionStatus = async (_req: any, res: any, next: any) => {
  try {
    const status = await ingestionService.getStatus();
    const schedulerInfo = metadataCron.getInfo();
    res.json({
      success: true,
      status,
      scheduler: schedulerInfo,
    });
  } catch (err) {
    next(err);
  }
};
adminRouter.get('/ingestion/status', requirePermission('catalog'), handleGetIngestionStatus);
adminRouter.get('/ingestion-status', requirePermission('catalog'), handleGetIngestionStatus);

/** Toggle auto-ingestion on/off */
const handleToggleIngestion = async (req: any, res: any, next: any) => {
  try {
    const { enabled } = req.body;
    const newState = enabled !== undefined ? Boolean(enabled) : !(await ingestionService.isEnabled());
    await ingestionService.setEnabled(newState);

    // Restart scheduler to pick up new state
    if (newState) {
      await metadataCron.restart();
    } else {
      metadataCron.stop();
    }

    res.json({
      success: true,
      enabled: newState,
      message: newState ? 'Auto-ingestion enabled. Scheduler started.' : 'Auto-ingestion disabled. Scheduler stopped.',
    });
  } catch (err) {
    next(err);
  }
};
adminRouter.post('/ingestion/toggle', requirePermission('catalog'), handleToggleIngestion);
adminRouter.post('/ingestion-cron-toggle', requirePermission('catalog'), handleToggleIngestion);

/** Start / stop scheduler explicitly */
adminRouter.post('/ingestion/scheduler/:action', requirePermission('catalog'), async (req, res, next) => {
  try {
    const action = req.params.action;
    if (action === 'start') {
      await metadataCron.start();
      res.json({ success: true, message: 'Scheduler started.', scheduler: metadataCron.getInfo() });
    } else if (action === 'stop') {
      metadataCron.stop();
      res.json({ success: true, message: 'Scheduler stopped.', scheduler: metadataCron.getInfo() });
    } else if (action === 'restart') {
      await metadataCron.restart();
      res.json({ success: true, message: 'Scheduler restarted.', scheduler: metadataCron.getInfo() });
    } else {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Invalid action. Use start, stop, or restart.' } });
    }
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 4. MEDIA MANAGEMENT (Attached to Movie or Episode)
// ----------------------------------------------------------------------------
adminRouter.post('/media', requirePermission('catalog'), async (req, res, next) => {
  try {
    const {
      contentId, episodeId, mediaType, sourceType, url, mimeType,
      duration, durationSeconds, thumbnail
    } = req.body;

    if (!mediaType || (!contentId && !episodeId) || !url) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'mediaType, url, and either contentId or episodeId are required.' },
      });
      return;
    }

    let media;
    if (contentId) {
      media = await mediaService.attachContentMedia(contentId, {
        mediaType,
        sourceType,
        url,
        mimeType,
        duration,
        durationSeconds,
        thumbnail,
      });
    } else {
      media = await mediaService.attachEpisodeMedia(episodeId, {
        mediaType,
        sourceType,
        url,
        mimeType,
        duration,
        durationSeconds,
        thumbnail,
      });
    }

    res.status(201).json({ success: true, message: 'Media attached successfully.', media });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/content/:id/media', requirePermission('catalog'), async (req, res, next) => {
  try {
    const media = await mediaService.getAllMediaForContent(param(req.params.id));
    res.json({ count: media.length, media });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/episodes/:episodeId/media', requirePermission('catalog'), async (req, res, next) => {
  try {
    const media = await mediaService.getAllMediaForEpisode(param(req.params.episodeId));
    res.json({ count: media.length, media });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/media/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    const id = param(req.params.id);
    await mediaService.deleteMedia(id);
    res.json({ success: true, message: 'Media record deleted.' });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 5. GENRES, SEASONS & EPISODES
// ----------------------------------------------------------------------------
adminRouter.get('/genres', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const genres = await adminService.getAllGenresWithCounts();
    res.json({ count: genres.length, genres });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/genres', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { name, slug } = req.body;
    if (!name) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Genre name is required.' } });
      return;
    }
    const genreId = await adminService.createGenre(name, slug);
    res.status(201).json({ success: true, message: 'Genre created.', genreId });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/genres/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { name, slug } = req.body;
    if (!name) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Genre name is required.' } });
      return;
    }
    await adminService.updateGenre(param(req.params.id), name, slug);
    res.json({ success: true, message: 'Genre updated.' });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/genres/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.deleteGenre(param(req.params.id));
    res.json({ success: true, message: 'Genre safely deleted.' });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/content/:id/seasons', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { seasonNumber, title } = req.body;
    if (!seasonNumber || !title) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'seasonNumber and title are required.' },
      });
      return;
    }
    const seasonId = await adminService.createSeason(param(req.params.id), Number(seasonNumber), title);
    res.status(201).json({ success: true, message: 'Season created.', seasonId });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/seasons/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { title, seasonNumber } = req.body;
    await adminService.updateSeason(param(req.params.id), title, seasonNumber);
    res.json({ success: true, message: 'Season updated.' });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/seasons/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.deleteSeason(param(req.params.id));
    res.json({ success: true, message: 'Season deleted.' });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/seasons/:seasonId/episodes', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { episodeNumber, title, videoUrl, description, thumbnail, duration, durationSeconds } = req.body;
    if (!episodeNumber || !title) {
      res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'episodeNumber and title are required.' },
      });
      return;
    }

    const episodeId = await adminService.createEpisode(param(req.params.seasonId), {
      episodeNumber: Number(episodeNumber),
      title,
      videoUrl: videoUrl || '',
      description,
      thumbnail,
      duration,
      durationSeconds: durationSeconds ? Number(durationSeconds) : 0,
    });

    res.status(201).json({ success: true, message: 'Episode created.', episodeId });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/episodes/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.updateEpisode(param(req.params.id), req.body);
    res.json({ success: true, message: 'Episode updated.' });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/episodes/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    const epId = param(req.params.id);
    await adminService.deleteEpisode(epId);
    res.json({ success: true, message: 'Episode deleted.' });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 6. APPLICATION SETTINGS
// ----------------------------------------------------------------------------
adminRouter.get('/settings', requireAnyPermission(['settings', 'payments', 'monetization']), async (_req, res, next) => {
  try {
    const rawSettings = await adminService.getSettings();
    const settings = { ...rawSettings };
    if (settings.cashfree_secret_key) {
      settings.cashfree_secret_key = '••••••••';
    }
    res.json({ success: true, settings });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/settings', requireAnyPermission(['settings', 'payments', 'monetization']), async (req, res, next) => {
  try {
    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Settings object is required.' } });
      return;
    }
    const sanitizedSettings: Record<string, string> = { ...settings };
    if (typeof sanitizedSettings.cashfree_app_id === 'string') {
      sanitizedSettings.cashfree_app_id = sanitizeCashfreeCredential(sanitizedSettings.cashfree_app_id);
    }
    if (typeof sanitizedSettings.cashfree_secret_key === 'string') {
      const cleaned = sanitizeCashfreeCredential(sanitizedSettings.cashfree_secret_key);
      if (!cleaned || cleaned.includes('••••')) {
        delete sanitizedSettings.cashfree_secret_key;
      } else {
        sanitizedSettings.cashfree_secret_key = cleaned;
      }
    }
    await adminService.updateSettings(sanitizedSettings);
    const updatedRaw = await adminService.getSettings();
    const updated = { ...updatedRaw };
    if (updated.cashfree_secret_key) updated.cashfree_secret_key = '••••••••';
    res.json({ success: true, message: 'Settings saved successfully.', settings: updated });
  } catch (err) {
    next(err);
  }
});

// Streaming Servers Manager Endpoints (Ordered Priority, Custom Display Names, Enable/Disable, NexStream API Key)
adminRouter.get('/streaming-servers', requirePermission('settings'), async (_req, res, next) => {
  try {
    const result = await streamingServersService.getAdminStreamingServers();
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/streaming-servers', requirePermission('settings'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const rawServers = req.body?.servers ?? req.body;
    if (!Array.isArray(rawServers)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'servers array is required.' } });
      return;
    }
    const result = await streamingServersService.saveStreamingServersConfig(rawServers, {
      strategy: req.body?.strategy,
      featureFlags: req.body?.featureFlags,
      testTmdbId: req.body?.testTmdbId,
    });
    invalidateSourceEngineCache();
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'UPDATE_STREAMING_SERVERS',
      targetType: 'app_settings',
      targetId: 'streaming_servers_config',
      details: {
        order: result.servers.map((s) => ({
          id: s.id,
          displayName: s.displayName,
          enabled: s.enabled,
          priority: s.priority,
          popupShield: Boolean(s.popupShield),
        })),
        strategy: result.strategy,
      },
      req,
    });
    res.json({
      success: true,
      message: 'Streaming servers, strategy & keys saved cleanly.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

// Footer Configuration Endpoints
adminRouter.get('/footer-settings', requireAnyPermission(['settings', 'catalog']), async (_req, res, next) => {
  try {
    const footerConfig = await footerConfigService.getFooterConfig();
    res.json({ success: true, footerConfig });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/footer-settings', requireAnyPermission(['settings', 'catalog']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const payload = req.body?.footerConfig ?? req.body;
    const footerConfig = await footerConfigService.saveFooterConfig(payload);
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'UPDATE_FOOTER_SETTINGS',
      targetType: 'app_settings',
      targetId: 'footer_config',
      details: { sectionCount: footerConfig.sections.length, visible: footerConfig.visible },
      req,
    });
    res.json({
      success: true,
      message: 'Footer settings saved successfully.',
      footerConfig,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Full Plans Manager (Features #1 & #2)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/plans-manager', requireAnyPermission(['monetization', 'payments', 'settings']), async (_req, res, next) => {
  try {
    const plans = await planCatalogService.getAllPlans({ includeInactive: true });
    res.json({ success: true, plans });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/plans-manager', requireAnyPermission(['monetization', 'payments', 'settings']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const rawPlans = req.body?.plans ?? req.body;
    if (!Array.isArray(rawPlans)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'plans array is required.' } });
      return;
    }
    const plans = await planCatalogService.savePlansCatalog(rawPlans);
    res.json({
      success: true,
      message: 'All plan prices, tags, names, and visibility saved live!',
      plans,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Free Episodes Manager (Feature #3)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/free-episodes', requireAnyPermission(['catalog', 'settings', 'monetization']), async (_req, res, next) => {
  try {
    const configData = await customizationConfigService.getFreeEpisodesConfig();
    res.json({ success: true, config: configData });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/free-episodes', requireAnyPermission(['catalog', 'settings', 'monetization']), async (req, res, next) => {
  try {
    const payload = req.body?.config ?? req.body;
    const configData = await customizationConfigService.saveFreeEpisodesConfig(payload);
    res.json({
      success: true,
      message: 'Free episodes rules saved successfully.',
      config: configData,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Details Page Layout Manager (Feature #5)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/details-layout', requireAnyPermission(['settings', 'catalog']), async (_req, res, next) => {
  try {
    const layout = await customizationConfigService.getDetailsLayout();
    res.json({ success: true, layout });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/details-layout', requireAnyPermission(['settings', 'catalog']), async (req, res, next) => {
  try {
    const rawLayout = req.body?.layout ?? req.body;
    if (!Array.isArray(rawLayout)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'layout array is required.' } });
      return;
    }
    const layout = await customizationConfigService.saveDetailsLayout(rawLayout);
    res.json({
      success: true,
      message: 'Details Page layout saved successfully.',
      layout,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Bottom Navbar Manager (Feature #6)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/bottom-nav', requireAnyPermission(['settings', 'catalog']), async (_req, res, next) => {
  try {
    const items = await customizationConfigService.getBottomNavConfig();
    res.json({ success: true, items });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/bottom-nav', requireAnyPermission(['settings', 'catalog']), async (req, res, next) => {
  try {
    const rawItems = req.body?.items ?? req.body;
    if (!Array.isArray(rawItems)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'items array is required.' } });
      return;
    }
    const items = await customizationConfigService.saveBottomNavConfig(rawItems);
    res.json({
      success: true,
      message: 'Bottom navigation bar configuration saved live!',
      items,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Startup Splash Banner Config (Feature #7)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/splash-banner', requireAnyPermission(['settings', 'catalog']), async (_req, res, next) => {
  try {
    const splashConfig = await customizationConfigService.getResolvedStartupSplash();
    res.json({ success: true, config: splashConfig });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/splash-banner', requireAnyPermission(['settings', 'catalog']), async (req, res, next) => {
  try {
    const payload = req.body?.config ?? req.body;
    await customizationConfigService.saveStartupSplashConfig(payload);
    const resolved = await customizationConfigService.getResolvedStartupSplash();
    res.json({
      success: true,
      message: 'Startup splash banner saved successfully.',
      config: resolved,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// App Icon & Branding Uploader (PUT /api/admin/app-icon & POST /api/admin/app-icon/upload)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/app-icon', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const iconUrl = await customizationConfigService.getAppBrandingIconUrl();
    res.json({ success: true, iconUrl });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Unified Rewards & Social Tasks Analytics, Rules & Manual Pass Actions
// ─────────────────────────────────────────────────────────────────────────────
const unifiedRewardsHandler = async (_req: Request, res: Response, next: any) => {
  try {
    const data = await appInstallService.getAdminAnalytics();
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};
adminRouter.get('/app-installs', requireAuth, requireAdmin, unifiedRewardsHandler);
adminRouter.get('/rewards', requireAuth, requireAdmin, unifiedRewardsHandler);

adminRouter.put('/rewards/rules', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const rules = await appInstallService.saveRewardRules(req.body?.rules ?? req.body);
    res.json({
      success: true,
      message: 'Reward rules updated successfully.',
      rules,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/rewards/manual-grant', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      userIdentifier,
      rewardType,
      planId,
      passType,
      durationValue,
      durationUnit,
      contentId,
      note,
    } = req.body || {};
    const granted = await appInstallService.adminManualGrantReward({
      userIdentifier,
      rewardType,
      planId,
      passType,
      durationValue,
      durationUnit,
      contentId,
      adminId: req.user?.id || 'ADMIN',
      note,
    });
    res.json({
      success: true,
      message: `Activated ${granted.planId} (${granted.rewardType}) for ${granted.userEmail}.`,
      granted,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/rewards/edit-plan', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      recordType,
      recordId,
      userId,
      rewardType,
      planId,
      durationValue,
      durationUnit,
      contentId,
    } = req.body || {};
    if (!userId || typeof userId !== 'string') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'userId is required to edit plan.' } });
      return;
    }
    const edited = await appInstallService.adminEditUserRewardPlan({
      recordType,
      recordId,
      userId,
      rewardType,
      planId,
      durationValue,
      durationUnit,
      contentId,
      adminId: req.user?.id || 'ADMIN',
    });
    res.json({
      success: true,
      message: `Updated active reward plan to ${edited.planId}.`,
      edited,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/rewards/revoke', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { recordType, recordId, userId } = req.body || {};
    if (!userId || typeof userId !== 'string') {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'userId is required to revoke reward.' } });
      return;
    }
    const result = await appInstallService.adminRevokeReward({
      recordType,
      recordId,
      userId,
      adminId: req.user?.id || 'ADMIN',
    });
    res.json({
      success: true,
      message: `Bonus reward revoked (${result.revokedPassesCount} active entitlement${result.revokedPassesCount === 1 ? '' : 's'} deactivated).`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// OTP / SMS & Email Provider Keys Configuration (Admin Only — never public)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/otp-settings', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const data = await otpService.getAdminProviderConfigView();
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/otp-settings', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await otpService.saveProviderConfig(req.body?.config ?? req.body ?? {});
    const view = await otpService.getAdminProviderConfigView();
    res.json({
      success: true,
      message: 'OTP / SMS & Email settings saved securely.',
      ...view,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/otp-settings/test', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const channel = req.body?.channel === 'sms' ? 'sms' : 'email';
    const target = String(req.body?.target || '').trim();
    const result = await otpService.sendTestOtp({ channel, target });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/app-icon', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const rawIcon = req.body?.iconUrl ?? req.body?.url ?? '';
    const iconUrl = await customizationConfigService.saveAppBrandingIconUrl(rawIcon);
    res.json({
      success: true,
      message: iconUrl ? 'App Icon updated live across Web & Download UI!' : 'Reset App Icon to default brand logo.',
      iconUrl,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/app-icon/upload', requireAuth, requireAdmin, (req: Request, res: Response) => {
  uploadMediaMiddleware.single('file')(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({
        error: {
          code: err.code || 'UPLOAD_ERROR',
          message: err.message || 'Icon file upload failed.',
        },
      });
    }
    if (!req.file) {
      return res.status(400).json({ error: { code: 'NO_FILE', message: 'Please select a PNG, JPG, or WebP icon image.' } });
    }

    const localFilePath = req.file.path;
    try {
      if (!isImageFile(req.file)) {
        await cleanupLocalFile(localFilePath);
        return res.status(400).json({
          error: { code: 'INVALID_IMAGE', message: 'Only PNG, JPG, JPEG, or WebP icon images are allowed.' },
        });
      }

      if (isCloudinaryConfigured()) {
        const uploaded = await cloudinaryService.uploadImage(localFilePath, req.file.originalname);
        await cleanupLocalFile(localFilePath);
        const iconUrl = await customizationConfigService.saveAppBrandingIconUrl(uploaded.url);
        return res.status(201).json({
          success: true,
          message: 'App Icon uploaded & published live!',
          iconUrl,
          url: iconUrl,
        });
      }

      const buf = fs.readFileSync(localFilePath);
      await cleanupLocalFile(localFilePath);
      if (buf.length > 1_100_000) {
        return res.status(413).json({
          error: {
            code: 'ICON_TOO_LARGE',
            message: 'Icon file exceeds 1MB. Please upload a smaller or square (<=512x512) PNG/WebP icon.',
          },
        });
      }

      const rawMime = (req.file.mimetype || 'image/png').toLowerCase().split(';')[0].trim();
      const safeMime = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'].includes(rawMime)
        ? rawMime === 'image/jpg'
          ? 'image/jpeg'
          : rawMime
        : 'image/png';
      const dataUrl = `data:${safeMime};base64,${buf.toString('base64')}`;
      const iconUrl = await customizationConfigService.saveAppBrandingIconUrl(dataUrl);
      return res.status(201).json({
        success: true,
        message: 'App Icon uploaded & saved in PostgreSQL!',
        iconUrl,
        url: iconUrl,
      });
    } catch (uploadErr: any) {
      await cleanupLocalFile(localFilePath);
      return res.status(500).json({
        error: {
          code: 'UPLOAD_FAILED',
          message: uploadErr?.message || 'Failed to upload app icon.',
        },
      });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Single-Title -> Monthly VIP Upgrade Offer Config (Feature #8)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/upgrade-offer', requireAnyPermission(['monetization', 'settings', 'payments']), async (_req, res, next) => {
  try {
    const offerConfig = await customizationConfigService.getUpgradeOfferConfig();
    res.json({ success: true, config: offerConfig });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/upgrade-offer', requireAnyPermission(['monetization', 'settings', 'payments']), async (req, res, next) => {
  try {
    const payload = req.body?.config ?? req.body;
    const offerConfig = await customizationConfigService.saveUpgradeOfferConfig(payload);
    res.json({
      success: true,
      message: 'Upgrade discount offer saved successfully.',
      config: offerConfig,
    });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// User Movie / Web Series Content Requests Queue (Feature #10)
// ─────────────────────────────────────────────────────────────────────────────
adminRouter.get('/requests', requireAnyPermission(['catalog', 'users', 'settings']), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await contentRequestsService.listAdminRequests(status);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/requests/:id', requireAnyPermission(['catalog', 'users', 'settings']), async (req, res, next) => {
  try {
    const id = param(req.params.id);
    const statusRaw = String(req.body?.status || '').trim().toLowerCase();
    if (!['pending', 'added', 'rejected'].includes(statusRaw)) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Status must be pending, added, or rejected.' } });
      return;
    }
    const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote : req.body?.admin_note;
    const updated = await contentRequestsService.updateRequestStatus(
      id,
      statusRaw as 'pending' | 'added' | 'rejected',
      adminNote
    );
    res.json({
      success: true,
      message: `Request marked as ${statusRaw.toUpperCase()}.`,
      request: updated,
    });
  } catch (err) {
    next(err);
  }
});

// Admin Cashfree Connection Diagnostic Endpoint
adminRouter.post('/payments/cashfree/test', requireAnyPermission(['settings', 'payments', 'monetization']), async (req, res, next) => {
  try {
    const result = await cashfreeService.testConnection({
      environment: req.body?.environment === 'sandbox' ? 'sandbox' : req.body?.environment === 'production' ? 'production' : undefined,
      appId: typeof req.body?.appId === 'string' ? req.body.appId : undefined,
      secretKey: typeof req.body?.secretKey === 'string' ? req.body.secretKey : undefined,
    });
    res.json({ success: result.connected, ...result });
  } catch (err) {
    next(err);
  }
});

// Admin Cashfree Reconcile All PAID Orders & Repair Missing Entitlements
adminRouter.post('/payments/cashfree/reconcile-all', requireAnyPermission(['settings', 'payments', 'monetization']), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await cashfreeService.reconcileAllPaidOrders();
    void recordAdminAuditLog({
      adminId: req.user!.id,
      action: 'RECONCILE_CASHFREE_ENTITLEMENTS',
      targetType: 'payment_orders',
      targetId: 'cashfree_all_paid',
      details: {
        scannedCount: result.scannedCount,
        repairedCount: result.repairedCount,
        alreadyActiveCount: result.alreadyActiveCount,
      },
      req,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 6B. ADMIN TELEGRAM BOT MANAGEMENT API (/api/admin/telegram/*)
// ----------------------------------------------------------------------------
adminRouter.get('/telegram/config', requireAnyPermission(['payments', 'settings']), async (_req, res, next) => {
  try {
    const status = await telegramService.getAdminConfigStatus();
    res.json({ success: true, ...status });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/telegram/config', requireAnyPermission(['payments', 'settings']), async (req: Request, res: Response, next) => {
  try {
    const { botToken, chatId, publicBaseUrl } = req.body || {};
    if (!chatId || !String(chatId).trim()) {
      res.status(400).json({ ok: false, error: { code: 'BAD_REQUEST', message: 'Admin Chat ID is required.' } });
      return;
    }

    const hostHeader = req.get('host');
    const derivedOrigin =
      hostHeader && !hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1')
        ? `${req.protocol}://${hostHeader}`
        : undefined;

    const reg = await telegramService.saveConfigAndConnect({
      botToken: typeof botToken === 'string' ? botToken : undefined,
      chatId: String(chatId),
      publicBaseUrl: typeof publicBaseUrl === 'string' && publicBaseUrl.trim() ? publicBaseUrl.trim() : derivedOrigin,
    });

    const status = await telegramService.getAdminConfigStatus();
    if (!reg.ok) {
      res.status(400).json({
        ...status,
        ok: false,
        success: false,
        message: reg.description || 'Failed to bind Telegram webhook.',
        webhookUrl: reg.webhookUrl || status.webhookUrl,
      });
      return;
    }

    res.json({
      ...status,
      ok: true,
      success: true,
      message: 'Telegram Bot credentials saved & webhook connected!',
      webhookUrl: reg.webhookUrl || status.webhookUrl,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/telegram/test', requireAnyPermission(['payments', 'settings']), async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const result = await telegramService.sendPaymentAlert({
      paymentId: `test_${Date.now()}`,
      userId: req.user!.id,
      userName: (req.user as any)?.name || 'Admin Tester',
      userEmail: req.user!.email,
      amountRupees: 99,
      productType: 'SUBSCRIPTION',
      planName: 'Monthly VIP Plan (Test Alert)',
      utr: 'TEST1234567890',
      submittedAt: new Date().toISOString(),
    });

    if (!result) {
      res.status(400).json({
        ok: false,
        success: false,
        error: 'Telegram Bot is disconnected or missing Bot Token / Admin Chat ID.',
      });
      return;
    }

    if (!result.ok) {
      res.status(400).json({
        ok: false,
        success: false,
        error: result.error || 'Telegram API rejected the test message.',
        response: result.response,
      });
      return;
    }

    res.json({
      ok: true,
      success: true,
      messageId: result.messageId,
      message: 'Test payment alert sent to your Telegram Admin chat!',
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/telegram/config', requireAnyPermission(['payments', 'settings']), async (_req, res, next) => {
  try {
    const result = await telegramService.disconnectBot();
    const status = await telegramService.getAdminConfigStatus();
    res.json({
      ok: result.ok,
      success: result.ok,
      message: `Telegram Bot disconnected. ${result.description || ''}`.trim(),
      ...status,
    });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 7. DEDICATED HOME HERO CONTROL
// ----------------------------------------------------------------------------
adminRouter.get('/hero', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const hero = await adminService.getHero();
    res.json({ success: true, hero });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/hero', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { contentId } = req.body;
    await adminService.setHero(contentId ?? null);
    const hero = await adminService.getHero();
    res.json({
      success: true,
      message: contentId ? 'Main Hero updated successfully.' : 'Main Hero cleared successfully.',
      hero,
    });
  } catch (err) {
    next(err);
  }
});

// Rotate Hero Banner Immediately (3 IMDb Top Movies + 3 IMDb Top Web Series = 6 Slides)
adminRouter.post('/hero/rotate-now', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rawMode = String(req.body?.mode || '').trim();
    const mode: HeroShuffleMode | undefined =
      rawMode === 'imdb_top_100' || rawMode === 'random' ? rawMode : undefined;
    const autoRotate =
      typeof req.body?.heroAutoRotate24h === 'boolean' ? req.body.heroAutoRotate24h : undefined;
    const curation = await homeCurationService.rotateHeroNow(mode, autoRotate);
    const hero = await adminService.getHero();
    res.json({
      success: true,
      message: 'Rotated Hero Banner to 3 IMDb Top Movies + 3 IMDb Top Web Series!',
      hero,
      curation,
    });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 7B. DEDICATED CINEMATIC SPOTLIGHT CONTROL
// ----------------------------------------------------------------------------
adminRouter.get('/spotlight', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const spotlight = await adminService.getSpotlight();
    const spotlights = await adminService.getSpotlights();
    res.json({ success: true, spotlight, spotlights });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/spotlights', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const [spotlights, slots, imdbTop200Config] = await Promise.all([
      adminService.getSpotlights(),
      adminService.getSpotlightSlots(),
      adminService.getSpotlightGlobalConfig(),
    ]);
    res.json({ success: true, spotlights, slots, imdbTop200Config });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/spotlight', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { contentId, contentIds } = req.body;
    if (Array.isArray(contentIds)) {
      await adminService.setSpotlights(contentIds);
    } else {
      await adminService.setSpotlight(contentId ?? null);
    }
    const spotlight = await adminService.getSpotlight();
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      message: contentId || (contentIds && contentIds.length > 0)
        ? 'Cinematic Spotlight updated successfully.'
        : 'Cinematic Spotlight cleared successfully.',
      spotlight,
      spotlights,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/spotlights', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { contentIds } = req.body;
    const ids = Array.isArray(contentIds) ? contentIds : [];
    await adminService.setSpotlights(ids);
    const [spotlights, slots] = await Promise.all([
      adminService.getSpotlights(),
      adminService.getSpotlightSlots(),
    ]);
    res.json({
      success: true,
      message: 'Cinematic Spotlight selections updated successfully.',
      spotlights,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/spotlights/imdb-auto', requirePermission('catalog'), async (req, res, next) => {
  try {
    const enabled = Boolean(req.body?.enabled);
    const imdbTop200Config = await adminService.setSpotlightImdbTop200Auto(enabled);
    const [spotlights, slots] = await Promise.all([
      adminService.getSpotlights(),
      adminService.getSpotlightSlots(),
    ]);
    res.json({
      success: true,
      message: enabled
        ? 'IMDb Top 200 Daily 12:00 AM IST Auto-Shuffle enabled (applies strictly to slots with 24 Hours Auto: ON).'
        : 'IMDb Top 200 Daily 12:00 AM IST Auto-Shuffle paused.',
      imdbTop200Config,
      spotlights,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/spotlights/shuffle-now', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const shuffleRes = await adminService.shuffleAutoSpotlightsImdbTop200Now();
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      rotatedCount: shuffleRes.rotatedCount,
      message:
        shuffleRes.rotatedCount > 0
          ? `Shuffled ${shuffleRes.rotatedCount} spotlight slot(s) with 24 Hours Auto: ON using alternating IMDb Top 200 Movie → Series picks!`
          : 'No spotlight slots currently have 24 Hours Auto: ON. Turn ON 24 Hours Auto on slots you want shuffled.',
      imdbTop200Config: shuffleRes.globalConfig,
      spotlights,
      slots: shuffleRes.slots,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/spotlights/:index/auto-rotate', requirePermission('catalog'), async (req, res, next) => {
  try {
    const slotIndex = parseInt(param(req.params.index), 10);
    if (Number.isNaN(slotIndex) || slotIndex < 0) {
      return res.status(400).json({ success: false, message: 'Invalid spotlight slot index.' });
    }
    const autoRotate24h = Boolean(req.body?.autoRotate24h);
    const slots = await adminService.setSpotlightSlotAutoRotate(slotIndex, autoRotate24h);
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      message: autoRotate24h
        ? `Spotlight Slot #${slotIndex + 1} 24H auto-rotation enabled.`
        : `Spotlight Slot #${slotIndex + 1} 24H auto-rotation paused.`,
      spotlights,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/spotlights/:index/rotate-now', requirePermission('catalog'), async (req, res, next) => {
  try {
    const slotIndex = parseInt(param(req.params.index), 10);
    if (Number.isNaN(slotIndex) || slotIndex < 0) {
      return res.status(400).json({ success: false, message: 'Invalid spotlight slot index.' });
    }
    const slots = await adminService.rotateSpotlightSlotNow(slotIndex);
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      message: `Spotlight Slot #${slotIndex + 1} rotated without duplicates.`,
      spotlights,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/spotlights/add', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { contentId } = req.body;
    if (!contentId) {
      return res.status(400).json({ success: false, message: 'contentId is required.' });
    }
    await adminService.addSpotlight(contentId);
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      message: 'Added to Cinematic Spotlight successfully.',
      spotlights,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/spotlights/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    const id = param(req.params.id);
    await adminService.removeSpotlight(id);
    const spotlights = await adminService.getSpotlights();
    res.json({
      success: true,
      message: 'Removed from Cinematic Spotlight successfully.',
      spotlights,
    });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 8. ADVERTISEMENT CONFIGURATION & MEDIA LIBRARY
// ----------------------------------------------------------------------------
adminRouter.get('/ads', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const ads = await adminService.getAdsConfig();
    res.json({ success: true, ads });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/ads', requirePermission('catalog'), async (req, res, next) => {
  try {
    const ads = await adminService.updateAdsConfig(req.body);
    res.json({ success: true, message: 'Advertisement configuration saved successfully.', ads });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/ads/library', requirePermission('catalog'), async (req, res, next) => {
  try {
    const type = req.query.type as ('IMAGE' | 'VIDEO') | undefined;
    const items = await adminService.getAdMediaLibrary(type);
    res.json({ success: true, items });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/ads/library', requirePermission('catalog'), async (req, res, next) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Items array is required.' } });
    }
    const updated = await adminService.addAdMediaItems(items);
    res.json({ success: true, library: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/ads/library/upload', requirePermission('catalog'), (req: Request, res: Response, next) => {
  uploadMediaMiddleware.array('files', 15)(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message || 'File upload error.' } });
    }
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: { code: 'NO_FILES', message: 'No media files were selected.' } });
    }

    const targetType = ((req.query.type || req.body.type || 'IMAGE') as string).toUpperCase() === 'VIDEO' ? 'VIDEO' : 'IMAGE';

    // Strict validation: Photo Ads only accept images; Video Ads only accept videos
    if (targetType === 'IMAGE') {
      for (const file of files) {
        if (!isImageFile(file)) {
          for (const f of files) await cleanupLocalFile(f.path);
          return res.status(400).json({
            error: {
              code: 'INVALID_FILE_TYPE',
              message: `File "${file.originalname}" is not an image file. Photo Ads media library accepts photo/image files only (JPG, PNG, WebP, GIF, AVIF).`
            }
          });
        }
      }
    } else {
      for (const file of files) {
        if (!isVideoFile(file)) {
          for (const f of files) await cleanupLocalFile(f.path);
          return res.status(400).json({
            error: {
              code: 'INVALID_FILE_TYPE',
              message: `File "${file.originalname}" is not a video file. Video Ads media library accepts video files only (MP4, WebM, MOV, M4V).`
            }
          });
        }
      }
    }

    try {
      const addedItems: Array<{ type: 'IMAGE' | 'VIDEO'; url: string; name: string; size: number; mimeType: string }> = [];
      for (const file of files) {
        const uploadResult = await uploadSingleMediaFile(file);
        addedItems.push({
          type: targetType,
          url: uploadResult.url,
          name: file.originalname,
          size: file.size,
          mimeType: uploadResult.mimeType
        });
      }

      const updatedLibrary = await adminService.addAdMediaItems(addedItems);
      res.status(201).json({
        success: true,
        message: `${addedItems.length} media file(s) added to Advertisement Media Library.`,
        added: addedItems,
        library: updatedLibrary
      });
    } catch (uploadErr: any) {
      for (const f of files) await cleanupLocalFile(f.path);
      res.status(500).json({
        error: { code: 'UPLOAD_FAILED', message: uploadErr.message || 'Failed to upload ad media files.' }
      });
    }
  });
});

adminRouter.delete('/ads/library/:id', requirePermission('catalog'), async (req, res, next) => {
  try {
    await adminService.deleteAdMediaItem(param(req.params.id));
    const library = await adminService.getAdMediaLibrary();
    res.json({ success: true, message: 'Media item deleted from library.', library });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 9. FINANCIAL ANALYTICS RESET (RESET PLATFORM REVENUE & TRANSACTION COUNTERS ONLY)
// ----------------------------------------------------------------------------
adminRouter.post('/reset-financial-analytics', requirePermission('settings'), async (_req, res, next) => {
  try {
    const result = await adminService.resetFinancialAnalytics();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 9B. COMPLETE SYSTEM FINANCIAL/TRANSACTION PURGE & RESET
// ----------------------------------------------------------------------------
adminRouter.post('/reset-financials', requirePermission('settings'), async (req, res, next) => {
  try {
    const confirmation = req.body?.confirmation;
    if (confirmation !== 'CONFIRM') {
      return res.status(400).json({
        error: 'Safety verification failed. You must provide confirmation: "CONFIRM" to purge all financial records.'
      });
    }
    const result = await adminService.purgeAllFinancialRecords();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 9C. ADMIN PROMO CODES MANAGEMENT
// ----------------------------------------------------------------------------
adminRouter.get('/promos', requirePermission('promos'), async (_req, res, next) => {
  try {
    const promos = await promoService.getAllPromoCodesAdmin();
    res.json({ success: true, promos });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/promos', requirePermission('promos'), async (req, res, next) => {
  try {
    const promo = await promoService.createPromoCodeAdmin(req.body);
    res.status(201).json({ success: true, message: 'Promo code created successfully.', promo });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/promos/:id', requirePermission('promos'), async (req, res, next) => {
  try {
    const promoId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const promo = await promoService.updatePromoCodeAdmin(promoId, req.body);
    res.json({ success: true, message: `Promo code "${promo.code}" updated successfully.`, promo });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/promos/:id/status', requirePermission('promos'), async (req, res, next) => {
  try {
    const promoId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { status } = req.body;
    const promo = await promoService.setPromoStatusAdmin(promoId, status);
    res.json({ success: true, message: `Promo code set to ${status}.`, promo });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/promos/:id', requirePermission('promos'), async (req, res, next) => {
  try {
    const promoId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await promoService.deletePromoCodeAdmin(promoId);
    res.json({ success: true, message: 'Promo code deleted successfully.' });
  } catch (err) {
    next(err);
  }
});
// ----------------------------------------------------------------------------
// 10. SUB-ADMIN / ROLE-BASED ACCESS CONTROL (SUPER ADMIN ONLY)
// ----------------------------------------------------------------------------
adminRouter.get('/sub-admins', requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response, next) => {
  try {
    const rawAdmins = await userRepository.listAdmins();
    const admins = rawAdmins.map(admin => {
      const isSuper = isSuperAdminUser(admin);
      let perms: string[] = [];
      if (isSuper) {
        perms = ['*'];
      } else if (admin.permissions) {
        try {
          perms = typeof admin.permissions === 'string' ? JSON.parse(admin.permissions) : (admin.permissions as any);
          if (!Array.isArray(perms)) perms = [];
        } catch {
          perms = [];
        }
      }
      return {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        status: admin.status,
        is_super_admin: isSuper,
        permissions: perms,
        last_login_at: admin.last_login_at || null,
        created_at: admin.created_at,
        updated_at: admin.updated_at,
      };
    });

    res.json({ success: true, admins });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/sub-admins', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { name, email, password, permissions, status } = req.body;
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPassword = password || '';

    if (!cleanName) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Name is required.' } });
    }

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'A valid email address is required.' } });
    }

    if (!cleanPassword || cleanPassword.length < 6) {
      return res.status(400).json({
        error: { code: 'INVALID_INPUT', message: 'Password must be at least 6 characters long.' }
      });
    }

    const existing = await userRepository.findByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({
        error: { code: 'USER_EXISTS', message: 'An account with this email address already exists.' }
      });
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(cleanPassword, salt);
    const id = `admin-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const perms = Array.isArray(permissions)
      ? permissions.filter(p => ALL_ADMIN_PERMISSIONS.includes(p))
      : [];

    await userRepository.createAdmin({
      id,
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      isSuperAdmin: false,
      permissions: perms,
      status: status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      now,
    });

    res.status(201).json({
      success: true,
      message: `Sub-Admin "${cleanName}" created successfully.`,
      admin: {
        id,
        name: cleanName,
        email: cleanEmail,
        role: 'ADMIN',
        status: status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        is_super_admin: false,
        permissions: perms,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      }
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/sub-admins/:id', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = param(req.params.id);
    const { name, permissions, password, status } = req.body;

    const existing = await userRepository.findById(id);
    if (!existing || existing.role !== 'ADMIN') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Administrator not found.' } });
    }

    const isSuper = isSuperAdminUser(existing);

    let passwordHash: string | undefined;
    if (password && password.trim()) {
      if (password.trim().length < 6) {
        return res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Password must be at least 6 characters long.' }
        });
      }
      const salt = await bcrypt.genSalt(12);
      passwordHash = await bcrypt.hash(password.trim(), salt);
    }

    let perms = isSuper ? [...ALL_ADMIN_PERMISSIONS] : undefined;
    if (!isSuper && Array.isArray(permissions)) {
      perms = permissions.filter(p => ALL_ADMIN_PERMISSIONS.includes(p));
    }

    const now = new Date().toISOString();
    await userRepository.updateAdmin(id, {
      name: name ? name.trim() : undefined,
      permissions: perms,
      passwordHash,
      status: isSuper ? 'ACTIVE' : (status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE'),
      now,
    });

    const updated = await userRepository.findById(id);
    res.json({
      success: true,
      message: 'Administrator updated successfully.',
      admin: updated ? {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        status: updated.status,
        is_super_admin: isSuper,
        permissions: perms || [],
        last_login_at: updated.last_login_at || null,
        created_at: updated.created_at,
        updated_at: updated.updated_at,
      } : null
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/sub-admins/:id/status', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = param(req.params.id);
    const { status } = req.body;

    const existing = await userRepository.findById(id);
    if (!existing || existing.role !== 'ADMIN') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Administrator not found.' } });
    }

    const isSuper = isSuperAdminUser(existing);

    if (isSuper) {
      return res.status(400).json({
        error: { code: 'FORBIDDEN', message: 'Super Administrator accounts cannot be suspended.' }
      });
    }

    const newStatus = status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const now = new Date().toISOString();
    await userRepository.setAdminStatus(id, newStatus, now);

    res.json({
      success: true,
      message: `Administrator status set to ${newStatus}.`,
      status: newStatus,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete(['/sub-admins/bulk', '/sub-admins'], requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'Array of administrator IDs is required.' }
      });
    }

    const currentUserId = req.user?.id;
    let deletedCount = 0;

    for (const id of ids) {
      if (!id || typeof id !== 'string') continue;
      const targetUser = await userRepository.findById(id);
      if (!targetUser || targetUser.role !== 'ADMIN') continue;

      if (isSuperAdminUser(targetUser) || targetUser.id === currentUserId) {
        return res.status(400).json({
          error: { code: 'FORBIDDEN', message: 'Cannot delete the Super Admin account or your active session account.' }
        });
      }

      await userRepository.deleteAdmin(id);
      deletedCount++;
    }

    res.json({
      success: true,
      message: `Successfully deleted ${deletedCount} administrator${deletedCount === 1 ? '' : 's'}.`,
      deletedCount,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/sub-admins/:id', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const id = param(req.params.id);

    if (req.user?.id === id) {
      return res.status(400).json({
        error: { code: 'FORBIDDEN', message: 'You cannot delete your own administrator account.' }
      });
    }

    const existing = await userRepository.findById(id);
    if (!existing || existing.role !== 'ADMIN') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Administrator not found.' } });
    }

    if (isSuperAdminUser(existing)) {
      return res.status(400).json({
        error: { code: 'FORBIDDEN', message: 'Super Administrator accounts cannot be deleted.' }
      });
    }

    await userRepository.deleteAdmin(id);
    res.json({ success: true, message: `Administrator "${existing.name}" deleted successfully.` });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// 11. ADMIN SECURITY & MASTER CREDENTIALS (SUPER ADMIN ONLY)
// ----------------------------------------------------------------------------
adminRouter.put('/security/credentials', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { currentPassword, newPassword, email } = req.body;
    const currentAdmin = req.user;
    if (!currentAdmin) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated.' } });
    }

    // Verify current password if changing password
    if (newPassword && typeof newPassword === 'string' && newPassword.trim()) {
      if (newPassword.trim().length < 6) {
        return res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'New password must be at least 6 characters long.' }
        });
      }
      if (!currentPassword || typeof currentPassword !== 'string' || !currentPassword.trim()) {
        return res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Current password is required to update admin password.' }
        });
      }

      const adminRecord = await userRepository.findById(currentAdmin.id);
      if (!adminRecord) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Administrator account not found.' } });
      }

      let match = false;
      if (config.adminPassword && currentPassword.trim() === config.adminPassword) {
        match = true;
      } else if (adminRecord.password_hash) {
        match = await bcrypt.compare(currentPassword.trim(), adminRecord.password_hash);
      }

      if (!match) {
        return res.status(401).json({
          error: { code: 'INVALID_CREDENTIALS', message: 'Current master password is incorrect.' }
        });
      }

      const salt = await bcrypt.genSalt(12);
      const newHash = await bcrypt.hash(newPassword.trim(), salt);
      const now = new Date().toISOString();
      await userRepository.updatePassword(currentAdmin.id, newHash, now);
      console.log(`[Admin Security] Master password updated for Super Admin (${currentAdmin.email})`);
    }

    // Update email if provided and different
    let updatedEmail = currentAdmin.email;
    if (email && typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== currentAdmin.email.toLowerCase()) {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        return res.status(400).json({
          error: { code: 'INVALID_INPUT', message: 'Please enter a valid email address.' }
        });
      }

      const existing = await userRepository.findByEmail(cleanEmail);
      if (existing && existing.id !== currentAdmin.id) {
        return res.status(409).json({
          error: { code: 'CONFLICT', message: 'An account with this email address already exists.' }
        });
      }

      const now = new Date().toISOString();
      await userRepository.updateProfileAndEmail(currentAdmin.id, currentAdmin.name || 'Ashu Kataria', cleanEmail, now);
      updatedEmail = cleanEmail;
      console.log(`[Admin Security] Master contact email updated to ${updatedEmail}`);
    }

    res.json({
      success: true,
      message: 'Master Super Admin credentials updated successfully.',
      admin: {
        id: currentAdmin.id,
        email: updatedEmail,
      }
    });
  } catch (err) {
    next(err);
  }
});


adminRouter.get('/tmdb-directory', requirePermission('catalog'), async (req, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const type = req.query.type === 'MOVIE' || req.query.type === 'SERIES' ? req.query.type : undefined;
    const filter = req.query.filter === 'MISSING_TMDB' ? 'MISSING_TMDB' : 'ALL';
    const items = await getTmdbDirectory({ search, type, filter });
    res.json({ count: items.length, items });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/expand-catalog', requirePermission('catalog'), async (req, res, next) => {
  try {
    const targetTotal = Math.max(2000, Math.min(3500, Number(req.body?.targetTotal) || 2080));
    const result = await expandCatalogTo2000(targetTotal);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/expand-indian', requirePermission('catalog'), async (req, res, next) => {
  try {
    const addCount = Math.max(50, Math.min(500, Number(req.body?.addCount) || 220));
    const result = await expandLatestIndianCatalog(addCount);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/sync-tmdb-metadata', requirePermission('catalog'), async (req, res, next) => {
  try {
    const onlyIncomplete = Boolean(req.body?.onlyIncomplete);
    const limit = typeof req.body?.limit === 'number' ? req.body.limit : undefined;
    const result = await syncAllTmdbMetadata({ onlyIncomplete, limit, concurrency: 8 });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/backfill-episodes', requirePermission('catalog'), async (req, res, next) => {
  try {
    const limit = typeof req.body?.limit === 'number' ? req.body.limit : 500;
    const concurrency = typeof req.body?.concurrency === 'number' ? req.body.concurrency : 4;
    const result = await backfillMissingSeriesEpisodes({ limit, concurrency });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// Customizable Catalog Importer (Movies / Web Series / Both, count, year range, region)
adminRouter.post('/import-catalog', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rawType = String(req.body?.type || 'BOTH').toUpperCase();
    const type: 'MOVIE' | 'SERIES' | 'BOTH' =
      rawType === 'MOVIE' || rawType === 'SERIES' ? rawType : 'BOTH';
    const rawRegion = String(req.body?.region || 'INDIAN').toUpperCase();
    const region: 'INDIAN' | 'HOLLYWOOD' | 'ALL' =
      rawRegion === 'INDIAN' || rawRegion === 'HOLLYWOOD' ? rawRegion : 'ALL';
    const count = Math.max(1, Math.min(500, Number(req.body?.count) || 50));
    const yearFrom = Math.max(1950, Math.min(2030, Number(req.body?.yearFrom) || 2022));
    const yearTo = Math.max(yearFrom, Math.min(2030, Number(req.body?.yearTo) || 2026));

    const result = await importCustomCatalog({ type, count, yearFrom, yearTo, region });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// Dedicated Admin Home Row & Hero Slider Curator / Shuffler
adminRouter.get('/home-curation', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const curation = await homeCurationService.getConfig();
    res.json({ rowsMeta: HOME_CURATION_ROW_DEFS, curation });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/home-curation', requirePermission('catalog'), async (req, res, next) => {
  try {
    const curation = await homeCurationService.saveConfig(req.body?.curation || req.body || {});
    res.json({ success: true, curation });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/home-curation/shuffle', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rowKey = String(req.body?.rowKey || '').trim();
    if (!rowKey) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'rowKey is required.' } });
      return;
    }
    const candidateIds = Array.isArray(req.body?.candidateIds) ? req.body.candidateIds : undefined;
    const curation = await homeCurationService.shuffleRow(rowKey, candidateIds);
    res.json({ success: true, curation });
  } catch (err) {
    next(err);
  }
});

// Hero Shuffle (IMDb Top 100 Best Movies/Series/TV Shows or Random 6 + 24h Auto-Rotation)
adminRouter.post('/home-curation/hero-shuffle', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rawMode = String(req.body?.mode || '').trim();
    const mode: HeroShuffleMode | undefined =
      rawMode === 'imdb_top_100' || rawMode === 'random' ? rawMode : undefined;
    const autoRotate =
      typeof req.body?.heroAutoRotate24h === 'boolean' ? req.body.heroAutoRotate24h : undefined;
    const curation = await homeCurationService.rotateHeroNow(mode, autoRotate);
    res.json({ success: true, curation });
  } catch (err) {
    next(err);
  }
});

// Trending #1/#2/#3 IMDb Top 3 24H Auto-Rotation & Immediate Sync
adminRouter.post('/home-curation/trending-top3-rotate', requirePermission('catalog'), async (req, res, next) => {
  try {
    const autoRotate =
      typeof req.body?.trendingTop3AutoRotate24h === 'boolean'
        ? req.body.trendingTop3AutoRotate24h
        : undefined;
    const curation = await homeCurationService.rotateTrendingTop3Now(autoRotate);
    res.json({ success: true, curation });
  } catch (err) {
    next(err);
  }
});

// Top 10 Rankings Configuration & 24H Auto-Rotation Endpoints
adminRouter.get('/top10-config', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const configData = await homeCurationService.getTop10Config();
    res.json({ success: true, ...configData });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/top10-config', requirePermission('catalog'), async (req, res, next) => {
  try {
    const payload = req.body || {};
    const top10AutoRotate24h =
      typeof payload.top10AutoRotate24h === 'boolean' ? payload.top10AutoRotate24h : undefined;
    const top10Ids = Array.isArray(payload.top10Ids) ? payload.top10Ids : undefined;
    const top10PositionIndex =
      typeof payload.top10PositionIndex === 'number' && Number.isFinite(payload.top10PositionIndex)
        ? payload.top10PositionIndex
        : undefined;

    const configData = await homeCurationService.saveTop10Config({
      top10AutoRotate24h,
      top10Ids,
      top10PositionIndex,
    });
    res.json({ success: true, ...configData });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/top10/reshuffle', requirePermission('catalog'), async (req, res, next) => {
  try {
    const autoRotate =
      typeof req.body?.top10AutoRotate24h === 'boolean'
        ? req.body.top10AutoRotate24h
        : undefined;
    const curation = await homeCurationService.reshuffleTop10Now(autoRotate);
    res.json({
      success: true,
      top10AutoRotate24h: curation.top10AutoRotate24h,
      top10LastRotatedAt: curation.top10LastRotatedAt,
      top10Ids: curation.top10Ids,
      top10PositionIndex: curation.top10PositionIndex,
      configRevision: curation.configRevision,
      curation,
    });
  } catch (err) {
    next(err);
  }
});

// 24/7 1-Minute TMDB Background Enricher Status & Controls
adminRouter.get('/enrichment-status', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const status = await getEnrichmentStatus();
    res.json({ success: true, status });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/enrichment-reset', requirePermission('catalog'), async (_req, res, next) => {
  try {
    await resetEnrichmentChecklist();
    const status = await getEnrichmentStatus();
    res.json({ success: true, message: 'Enrichment checklist cleared.', status });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/enrichment-tick', requirePermission('catalog'), async (_req, res, next) => {
  try {
    const result = await runSingleEnrichmentTick();
    const status = await getEnrichmentStatus();
    res.json({ success: true, result, status });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// BULK IMPORTER & SMART BATCH ENRICHER SUITE (Year Range, Multi-Genre, IMDb Top)
// ============================================================================

adminRouter.get('/bulk-importer/meta', requirePermission('catalog'), (_req, res) => {
  res.json({
    success: true,
    supportedGenres: SUPPORTED_BATCH_GENRES.map((g) => g.label),
    jobs: bulkImporterService.getAllJobStatuses(),
  });
});

adminRouter.get('/bulk-importer/jobs', requirePermission('catalog'), (_req, res) => {
  res.json({
    success: true,
    jobs: bulkImporterService.getAllJobStatuses(),
  });
});

adminRouter.post('/bulk-importer/jobs/:kind/stop', requirePermission('catalog'), (req, res) => {
  const kind = param(req.params.kind) as BulkJobKind;
  if (kind !== 'year_import' && kind !== 'smart_enrich' && kind !== 'imdb_top') {
    return res.status(400).json({ error: { code: 'INVALID_JOB_KIND', message: 'Invalid job kind.' } });
  }
  const status = bulkImporterService.stopJob(kind);
  res.json({ success: true, status });
});

// Task 2: 1-Click Year / Time-Range Importer
adminRouter.post('/bulk-importer/year-preview', requirePermission('catalog'), async (req, res, next) => {
  try {
    const data = await bulkImporterService.previewByYearRange({
      type: req.body?.type,
      years: Array.isArray(req.body?.years) ? req.body.years : undefined,
      timeRangePreset: req.body?.timeRangePreset,
      language: req.body?.language,
      minRating: req.body?.minRating,
      minVotes: req.body?.minVotes,
      excludeSerials: req.body?.excludeSerials !== false,
      maxPagesPerType: req.body?.maxPagesPerType,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bulk-importer/year-import', requirePermission('catalog'), (req, res, next) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: { code: 'EMPTY_SELECTION', message: 'Select at least one new title to import.' } });
    }
    const status = bulkImporterService.startYearImportJob(items);
    res.status(202).json({ success: true, jobId: status.jobId, status });
  } catch (err) {
    next(err);
  }
});

// Task 3: Smart Batch Enricher (Multi-Category / Genre Background Importer)
adminRouter.post('/enrich-batch/start', requirePermission('catalog'), (req, res, next) => {
  try {
    const status = bulkImporterService.startSmartBatchEnricher({
      type: req.body?.type,
      targetCount: Number(req.body?.targetCount) || 25,
      genres: Array.isArray(req.body?.genres) ? req.body.genres : [],
      excludeSerials: req.body?.excludeSerials !== false,
    });
    res.status(202).json({ success: true, jobId: status.jobId, status });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/enrich-batch/status', requirePermission('catalog'), (_req, res) => {
  res.json({
    success: true,
    status: bulkImporterService.getJobStatus('smart_enrich'),
  });
});

adminRouter.post('/enrich-batch/stop', requirePermission('catalog'), (_req, res) => {
  const status = bulkImporterService.stopJob('smart_enrich');
  res.json({ success: true, status });
});

// Task 4: IMDb Top 100 / 200 / 500 Importer
adminRouter.post('/bulk-importer/imdb-top/preview', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rawTier = Number(req.body?.tier);
    const tier = rawTier === 500 ? 500 : rawTier === 200 ? 200 : 100;
    const data = await bulkImporterService.previewImdbTop({
      type: req.body?.type,
      tier,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bulk-importer/imdb-top/start', requirePermission('catalog'), async (req, res, next) => {
  try {
    const rawTier = Number(req.body?.tier);
    const tier = rawTier === 500 ? 500 : rawTier === 200 ? 200 : 100;
    const status = await bulkImporterService.startImdbTopImport({
      type: req.body?.type,
      tier,
    });
    res.status(202).json({ success: true, jobId: status.jobId, status });
  } catch (err) {
    next(err);
  }
});

async function uploadSingleMediaFile(file: Express.Multer.File): Promise<{
  url: string;
  playbackUrl?: string;
  embedUrl?: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  provider?: string;
  note?: string;
}> {
  const isVid = isVideoFile(file);
  const localFilePath = file.path;

  if (isCloudinaryConfigured()) {
    const uploadResult = isVid
      ? await cloudinaryService.uploadVideo(localFilePath, file.originalname)
      : await cloudinaryService.uploadImage(localFilePath, file.originalname);
    await cleanupLocalFile(localFilePath);
    return {
      url: uploadResult.url,
      filename: file.filename,
      originalName: file.originalname,
      mimeType: file.mimetype || (isVid ? 'video/mp4' : 'image/jpeg'),
      size: uploadResult.bytes || file.size,
      provider: 'CLOUDINARY',
    };
  }

  // Safe fallback to local storage
  const subfolder = isVid ? 'videos' : 'images';
  const relativeUrl = `/uploads/${subfolder}/${file.filename}`;
  return {
    url: relativeUrl,
    filename: file.filename,
    originalName: file.originalname,
    mimeType: file.mimetype || (isVid ? 'video/mp4' : 'image/jpeg'),
    size: file.size,
    provider: 'LOCAL',
  };
}
