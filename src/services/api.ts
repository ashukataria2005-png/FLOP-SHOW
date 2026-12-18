/// <reference types="vite/client" />
import { ContentItem, Season, Episode } from '../types/content';
import { FooterConfig, DEFAULT_FOOTER_CONFIG, normalizeFooterConfig } from '../types/footer';
import {
  ManagedPlanItem,
  FreeEpisodesConfig,
  DetailsLayoutBlock,
  BottomNavItemConfig,
  StartupSplashConfig,
  UpgradeOfferConfig,
  UpgradeOfferUserStatus,
  DEFAULT_FREE_EPISODES_CONFIG,
  DEFAULT_DETAILS_LAYOUT,
  DEFAULT_BOTTOM_NAV,
  DEFAULT_STARTUP_SPLASH,
  DEFAULT_UPGRADE_OFFER,
} from '../utils/customizationConfig';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { optimizeTmdbImageUrl } from '../utils/tmdbImage';
import { SocialLinks } from '../utils/socials';
import {
  NormalizedSourceItem,
  ProviderConfig,
  ProviderHealthEntry,
  SourceEngineConfig,
  SourceStrategy,
} from '../../lib/sources/providers';

/**
 * Backend API Base URL Configuration:
 * - In production, routes directly to the live Render backend
 *   (https://flop-show-1.onrender.com/api) so POST requests never hit
 *   static-site /api rewrite failures on mystakeindia.com.
 * - Rejects mystakeindia.com in VITE_API_BASE_URL to avoid static-site rewrites.
 * - Local development falls back to relative '/api' Vite proxy.
 */
function resolveApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !/mystakeindia\.com/i.test(envUrl)) {
    const baseWithoutApi = envUrl.replace(/\/api$/i, '');
    return `${baseWithoutApi}/api`;
  }

  if (
    import.meta.env.PROD ||
    import.meta.env.MODE === 'production' ||
    (typeof window !== 'undefined' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1')
  ) {
    return 'https://flop-show-1.onrender.com/api';
  }

  return '/api';
}

export const API_BASE_URL = resolveApiBaseUrl();

function buildApiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const dedupedEndpoint =
    API_BASE_URL.endsWith('/api') &&
    (normalizedEndpoint === '/api' || normalizedEndpoint.startsWith('/api/'))
      ? normalizedEndpoint.slice(4) || '/'
      : normalizedEndpoint;
  return `${API_BASE_URL}${dedupedEndpoint}`;
}

/**
 * Helper to get and set auth tokens in localStorage
 */
const USER_TOKEN_KEY = 'flops_token';
const USER_TOKEN_ALT_KEY = 'flops_user_token';
const USER_REFRESH_KEY = 'flops_refresh_token';
const LEGACY_USER_TOKEN_KEY = 'flopshow_auth_token';
const ADMIN_TOKEN_KEY = 'flops_admin_token';
const ADMIN_REFRESH_KEY = 'flops_admin_refresh_token';
const LEGACY_ADMIN_TOKEN_KEY = 'flopshow_admin_token';

function dispatchAuthExpiredEvent(isAdmin: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('flopshow:auth-expired', { detail: { isAdmin } }));
  } catch {
    // Ignore event dispatch errors
  }
}

export const tokenStorage = {
  get: (): string | null => {
    try {
      return (
        localStorage.getItem(USER_TOKEN_KEY) ||
        localStorage.getItem(USER_TOKEN_ALT_KEY) ||
        localStorage.getItem(LEGACY_USER_TOKEN_KEY)
      );
    } catch {
      return null;
    }
  },
  getRefresh: (): string | null => {
    try {
      return localStorage.getItem(USER_REFRESH_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string): void => {
    try {
      localStorage.setItem(USER_TOKEN_KEY, token);
      localStorage.setItem(USER_TOKEN_ALT_KEY, token);
      localStorage.removeItem(LEGACY_USER_TOKEN_KEY);
    } catch {
      // Ignore in non-browser environments
    }
  },
  setRefresh: (refreshToken?: string | null): void => {
    try {
      if (refreshToken && refreshToken.trim()) {
        localStorage.setItem(USER_REFRESH_KEY, refreshToken.trim());
      }
    } catch {
      // Ignore
    }
  },
  clear: (): void => {
    try {
      localStorage.removeItem(USER_TOKEN_KEY);
      localStorage.removeItem(USER_TOKEN_ALT_KEY);
      localStorage.removeItem(USER_REFRESH_KEY);
      localStorage.removeItem(LEGACY_USER_TOKEN_KEY);
      localStorage.removeItem('flops_user');
      localStorage.removeItem('user');
    } catch {
      // Ignore
    }
  }
};

export const adminTokenStorage = {
  get: (): string | null => {
    try {
      return localStorage.getItem(ADMIN_TOKEN_KEY) || localStorage.getItem(LEGACY_ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  getRefresh: (): string | null => {
    try {
      return localStorage.getItem(ADMIN_REFRESH_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string): void => {
    try {
      localStorage.setItem(ADMIN_TOKEN_KEY, token);
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
    } catch {
      // Ignore
    }
  },
  setRefresh: (refreshToken?: string | null): void => {
    try {
      if (refreshToken && refreshToken.trim()) {
        localStorage.setItem(ADMIN_REFRESH_KEY, refreshToken.trim());
      }
    } catch {
      // Ignore
    }
  },
  clear: (): void => {
    try {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_REFRESH_KEY);
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
      localStorage.removeItem('flops_admin_user');
      localStorage.removeItem('flopshow_admin_permissions');
      localStorage.removeItem('flopshow_admin_quick_login');
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.clear();
      }
    } catch {
      // Ignore
    }
  }
};

interface RequestOptions extends RequestInit {
  _isRetry?: boolean;
}

let activeClientRevision = '';
export function setClientContentRevision(rev: string | number | null | undefined): void {
  const clean = rev !== null && rev !== undefined ? String(rev).trim() : '';
  if (clean && /^\d+$/.test(clean)) {
    activeClientRevision = clean;
  }
}

function isPublicEtagCachedEndpoint(endpoint: string): boolean {
  const clean = endpoint.split('?')[0].toLowerCase();
  return (
    clean === '/content' ||
    (clean.startsWith('/content/') && clean !== '/content/settings') ||
    (clean.startsWith('/api/content') && clean !== '/api/content/settings') ||
    clean === '/hero' ||
    clean === '/spotlight' ||
    clean === '/spotlights' ||
    clean === '/ads/active' ||
    clean === '/movies' ||
    clean === '/series' ||
    clean === '/categories'
  );
}

function isCacheBustedEndpoint(endpoint: string): boolean {
  const clean = endpoint.split('?')[0].toLowerCase();
  if (clean === '/config-revision' || clean === '/api/config-revision') {
    return false;
  }
  return (
    clean === '/settings' ||
    clean === '/settings/public' ||
    clean === '/content/settings' ||
    clean === '/api/settings' ||
    clean === '/api/settings/public' ||
    clean === '/api/content/settings' ||
    clean.startsWith('/sources') ||
    clean.startsWith('/api/sources') ||
    clean.startsWith('/plans') ||
    clean.startsWith('/api/plans') ||
    clean.startsWith('/subscriptions') ||
    clean.startsWith('/watch-passes') ||
    clean.startsWith('/monetization') ||
    clean.startsWith('/payments') ||
    clean.startsWith('/api/payments') ||
    clean.startsWith('/library/purchases') ||
    clean.startsWith('/api/library/purchases') ||
    clean.startsWith('/purchases') ||
    clean.startsWith('/api/purchases') ||
    clean === '/auth/me' ||
    clean === '/api/auth/me' ||
    clean.startsWith('/app/version') ||
    clean.startsWith('/api/app/version')
  );
}

function appendCacheBuster(targetUrl: string): string {
  const sep = targetUrl.includes('?') ? '&' : '?';
  return `${targetUrl}${sep}_t=${Date.now()}`;
}

function appendRevisionParam(targetUrl: string, rev: string): string {
  if (!rev || targetUrl.includes('_rev=')) return targetUrl;
  const sep = targetUrl.includes('?') ? '&' : '?';
  return `${targetUrl}${sep}_rev=${encodeURIComponent(rev)}`;
}

interface RefreshOutcome {
  token: string | null;
  explicitRevoked: boolean;
}

let activeUserRefreshPromise: Promise<RefreshOutcome> | null = null;
let activeAdminRefreshPromise: Promise<RefreshOutcome> | null = null;

const EXPLICIT_REVOKED_CODES = new Set([
  'SESSION_REVOKED',
  'INVALID_REFRESH_TOKEN',
  'TOKEN_REUSE_DETECTED',
  'SESSION_EXPIRED',
  'UNAUTHORIZED',
]);

async function performSingleFlightRefresh(
  isAdminEndpoint: boolean,
  failedAccessToken: string | null
): Promise<RefreshOutcome> {
  const latestStored = isAdminEndpoint ? adminTokenStorage.get() : tokenStorage.get();
  if (latestStored && failedAccessToken && latestStored !== failedAccessToken) {
    return { token: latestStored, explicitRevoked: false };
  }

  const existingFlight = isAdminEndpoint ? activeAdminRefreshPromise : activeUserRefreshPromise;
  if (existingFlight) {
    return existingFlight;
  }

  const refreshRun = (async (): Promise<RefreshOutcome> => {
    try {
      const currentAccess = isAdminEndpoint ? adminTokenStorage.get() : tokenStorage.get();
      const scopedRefreshToken = isAdminEndpoint
        ? adminTokenStorage.getRefresh()
        : tokenStorage.getRefresh();

      if (!currentAccess && !scopedRefreshToken) {
        return { token: null, explicitRevoked: false };
      }

      const refreshHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Auth-Scope': isAdminEndpoint ? 'admin' : 'user',
      };
      if (currentAccess) refreshHeaders['Authorization'] = `Bearer ${currentAccess}`;
      if (scopedRefreshToken) refreshHeaders['X-Refresh-Token'] = scopedRefreshToken;

      const refreshResponse = await fetch(buildApiUrl('/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: refreshHeaders,
        body: JSON.stringify(
          scopedRefreshToken
            ? { refreshToken: scopedRefreshToken, scope: isAdminEndpoint ? 'admin' : 'user' }
            : { scope: isAdminEndpoint ? 'admin' : 'user' }
        ),
      });

      if (refreshResponse.ok) {
        const refreshData = await refreshResponse.json().catch(() => ({}));
        if (refreshData?.token) {
          const freshToken = String(refreshData.token);
          if (isAdminEndpoint) {
            adminTokenStorage.set(freshToken);
            if (refreshData.refreshToken) adminTokenStorage.setRefresh(refreshData.refreshToken);
          } else {
            tokenStorage.set(freshToken);
            if (refreshData.refreshToken) tokenStorage.setRefresh(refreshData.refreshToken);
          }
          return { token: freshToken, explicitRevoked: false };
        }
        return { token: null, explicitRevoked: false };
      }

      // Only log out when /auth/refresh explicitly returns HTTP 401 with a revoked/invalid session code
      if (refreshResponse.status === 401) {
        const errBody = await refreshResponse.json().catch(() => ({}));
        const errCode = String(errBody?.error?.code || errBody?.code || 'UNAUTHORIZED').toUpperCase();
        if (EXPLICIT_REVOKED_CODES.has(errCode)) {
          if (isAdminEndpoint) {
            adminTokenStorage.clear();
          } else {
            tokenStorage.clear();
          }
          dispatchAuthExpiredEvent(isAdminEndpoint);
          return { token: null, explicitRevoked: true };
        }
      }

      // Never wipe tokens on 5xx, 429, or transient non-401 responses
      return { token: null, explicitRevoked: false };
    } catch {
      // Never wipe tokens on network errors, cold-start timeouts, or aborted fetches
      return { token: null, explicitRevoked: false };
    }
  })();

  if (isAdminEndpoint) {
    activeAdminRefreshPromise = refreshRun;
  } else {
    activeUserRefreshPromise = refreshRun;
  }

  try {
    return await refreshRun;
  } finally {
    if (isAdminEndpoint && activeAdminRefreshPromise === refreshRun) {
      activeAdminRefreshPromise = null;
    } else if (!isAdminEndpoint && activeUserRefreshPromise === refreshRun) {
      activeUserRefreshPromise = null;
    }
  }
}

export function isAndroidApkClient(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as any).__FLOPSHOW_ANDROID_APK__ ||
      (window as any).AndroidBridge ||
      /MyStakeIndia-Android|;\s*wv\)/i.test(navigator.userAgent || '')
  );
}

/**
 * Standard HTTP Request Wrapper for FLOPSHOW API
 * Robust session handling:
 * - Differentiates admin vs user tokens
 * - Strictly isolates admin and consumer user sessions
 * - Transparently auto-refreshes on 401 before giving up
 * - Never destroys state on transient network/server errors
 */
async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const url = buildApiUrl(endpoint);
  const isAdminEndpoint =
    endpoint.startsWith('/admin') ||
    endpoint.startsWith('admin') ||
    endpoint.includes('/admin') ||
    endpoint === '/sources/config' ||
    endpoint.startsWith('/sources/config?') ||
    endpoint === '/sources/test' ||
    endpoint.startsWith('/sources/test?') ||
    endpoint.includes('admin-quick-login');

  const isAuthLoginEndpoint =
    endpoint === '/auth/login' ||
    endpoint === '/auth/register' ||
    endpoint === '/admin/login' ||
    endpoint === '/auth/admin-login' ||
    endpoint === '/admin-login';

  // Strict Token Separation:
  // Admin endpoints strictly use flops_admin_token.
  // Consumer app endpoints strictly use flops_user_token.
  // Unauthenticated login/register endpoints send no token.
  const token = isAuthLoginEndpoint
    ? null
    : (isAdminEndpoint ? adminTokenStorage.get() : tokenStorage.get());

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const isApk = isAndroidApkClient();
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    'Accept': 'application/json',
    ...(isApk
      ? { 'X-Client-Platform': 'android-apk', 'X-Flopshow-Platform': 'android-apk' }
      : {}),
    ...(options.headers as Record<string, string>)
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const method = String(options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const cleanEndpointPath = endpoint.split('?')[0].toLowerCase();
  const isSettingsGet =
    isGet &&
    (cleanEndpointPath === '/settings' ||
      cleanEndpointPath === '/settings/public' ||
      cleanEndpointPath === '/api/settings' ||
      cleanEndpointPath === '/api/settings/public');
  const isEtagPublicGet = isGet && isPublicEtagCachedEndpoint(endpoint) && !endpoint.startsWith('/content/search');
  const shouldBustGet = isGet && isCacheBustedEndpoint(endpoint);
  const isAuthEndpoint =
    endpoint.startsWith('/auth/') ||
    endpoint === '/admin/login' ||
    endpoint === '/admin-login';

  if (isGet && !isEtagPublicGet) {
    headers['Cache-Control'] = headers['Cache-Control'] || 'no-cache, no-store, must-revalidate';
    headers['Pragma'] = headers['Pragma'] || 'no-cache';
  }

  const canRetryGatewayStatus =
    !options._isRetry &&
    !options.signal?.aborted &&
    (method === 'GET' || method === 'HEAD' || isAuthLoginEndpoint || endpoint.startsWith('/auth/'));

  const retryDelaysMs = [2000];
  let response!: Response;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    const requestUrl = shouldBustGet
      ? appendCacheBuster(url)
      : isEtagPublicGet && activeClientRevision
        ? appendRevisionParam(url, activeClientRevision)
        : url;
    try {
      response = await fetch(requestUrl, {
        ...options,
        cache: options.cache || (isSettingsGet ? 'no-cache' : isGet ? (isEtagPublicGet ? 'default' : 'no-store') : undefined),
        credentials: options.credentials || (isAuthEndpoint ? 'include' : 'omit'),
        headers
      });
    } catch (networkErr: any) {
      const isAborted = Boolean(options.signal?.aborted || networkErr?.name === 'AbortError');
      if (!isAborted && !options._isRetry && attempt < retryDelaysMs.length) {
        await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      const msg = String(networkErr?.message || '');
      if (!isAborted) {
        throw new Error(`Network error reaching ${url}: ${msg || 'Connection failed'}`);
      }
      throw networkErr;
    }

    if (
      canRetryGatewayStatus &&
      (response.status === 502 || response.status === 503 || response.status === 504) &&
      attempt < retryDelaysMs.length
    ) {
      await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
      continue;
    }

    break;
  }

  // Persist sliding refreshed JWT issued by backend authMiddleware when present
  const refreshedHeaderToken = response.headers.get('X-Refreshed-Token');
  if (refreshedHeaderToken && refreshedHeaderToken.trim()) {
    if (isAdminEndpoint) {
      adminTokenStorage.set(refreshedHeaderToken.trim());
    } else {
      tokenStorage.set(refreshedHeaderToken.trim());
    }
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawBody = await response.text().catch(() => '');
  const bodySnippet = rawBody.replace(/\s+/g, ' ').trim().slice(0, 160);

  if (contentType.includes('text/html')) {
    throw new Error(`API route returned HTML instead of JSON (${response.status} ${url}): ${bodySnippet || 'HTML response'}`);
  }

  let data: any = {};
  if (rawBody) {
    try {
      data = JSON.parse(rawBody);
    } catch {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${url}: ${bodySnippet || 'Invalid JSON response'}`);
      }
      throw new Error(`Invalid JSON response from ${url} (${response.status}): ${bodySnippet}`);
    }
  }

  if (!response.ok) {
    // On 401 from a protected endpoint, attempt ONE single-flight silent refresh
    // using a shared promise lock so concurrent requests never race each other.
    const scopedRefreshToken = isAdminEndpoint
      ? adminTokenStorage.getRefresh()
      : tokenStorage.getRefresh();
    if (
      response.status === 401 &&
      !options._isRetry &&
      !isAuthLoginEndpoint &&
      endpoint !== '/auth/refresh' &&
      (token || scopedRefreshToken)
    ) {
      const outcome = await performSingleFlightRefresh(isAdminEndpoint, token);
      if (outcome.token) {
        const retryHeaders = {
          ...headers,
          'Authorization': `Bearer ${outcome.token}`,
        };
        return await request<T>(endpoint, {
          ...options,
          headers: retryHeaders,
          _isRetry: true,
        });
      }
    }

    const message =
      data?.error?.message ||
      data?.message ||
      (response.status === 401 && !isAuthLoginEndpoint
        ? 'Session check could not complete. Please retry.'
        : `HTTP ${response.status} from ${url}: ${bodySnippet || 'Request failed'}`);
    const error = new Error(message);
    (error as any).status = response.status;
    (error as any).code = data?.error?.code;
    throw error;
  }

  return data as T;
}

/**
 * Adapter mapping backend database content schema to frontend ContentItem interface
 */
export function adaptDbContentToFrontend(item: any): ContentItem {
  let cast: string[] = [];
  try {
    cast = typeof item.cast_json === 'string' ? JSON.parse(item.cast_json) : (item.cast || []);
  } catch {
    cast = [];
  }

  const seasons: Season[] = (item.seasons || []).map((s: any) => ({
    seasonNumber: s.season_number ?? s.seasonNumber,
    title: s.title,
    episodes: (s.episodes || []).map((e: any): Episode => {
      const still = resolveMediaUrl(e.thumbnail || e.thumbnail_url || e.thumbnailUrl || e.stillUrl || item.poster || item.posterUrl, API_BASE_URL);
      const stream = e.video_url || e.videoUrl || e.streamUrl ? resolveMediaUrl(e.video_url || e.videoUrl || e.streamUrl, API_BASE_URL) : '';
      const plot = e.description || e.overview || e.synopsis || '';
      return {
        id: e.id,
        seriesId: item.id,
        seasonNumber: s.season_number ?? s.seasonNumber,
        episodeNumber: e.episode_number ?? e.episodeNumber,
        title: e.title,
        duration: e.duration || '45m',
        durationSeconds: e.duration_seconds ?? e.durationSeconds ?? 0,
        thumbnailUrl: still,
        stillUrl: still,
        videoUrl: stream,
        streamUrl: stream,
        synopsis: plot,
        description: plot,
        overview: plot
      };
    })
  }));

  const priceRupees = item.price ? Math.round(item.price / 100) : (item.priceRupees ?? 0);
  const customPriceRupees = item.custom_price !== undefined && item.custom_price !== null
    ? Math.round(Number(item.custom_price) / 100)
    : (item.customPriceRupees !== undefined ? item.customPriceRupees : (item.customPrice !== undefined ? item.customPrice : null));

  const episodesTotalFromSeasons = seasons.reduce(
    (sum, s) => sum + (Array.isArray(s.episodes) ? s.episodes.length : 0),
    0
  );
  const rawEpisodesCount = Number(
    item.episodesCount ?? item.episodes_count ?? item.totalEpisodes ?? item.extendedDetails?.episodeCount ?? 0
  );
  const resolvedEpisodesCount =
    episodesTotalFromSeasons > 0
      ? episodesTotalFromSeasons
      : Number.isFinite(rawEpisodesCount) && rawEpisodesCount > 0
        ? rawEpisodesCount
        : undefined;

  return {
    id: item.id,
    title: item.title,
    type: item.type ? (item.type.toLowerCase() as 'movie' | 'series') : 'movie',
    backdropUrl: optimizeTmdbImageUrl(item.backdrop || item.backdropUrl || item.backdrop_url, 'w780'),
    posterUrl: optimizeTmdbImageUrl(item.poster || item.posterUrl || item.poster_url, 'w342'),
    tagline: item.tagline,
    description: item.description,
    about: item.about || item.description || '',
    rating: Number(item.rating || 8.0),
    releaseYear: Number(item.release_year || item.releaseYear || 2025),
    runtime: item.duration || item.runtime || undefined,
    seasonsCount: seasons.length > 0 ? seasons.length : (item.seasonsCount || item.seasons_count || undefined),
    episodesCount: resolvedEpisodesCount,
    language: item.language || 'Hindi',
    originalLanguage: item.originalLanguage ?? item.original_language ?? null,
    originCountries: Array.isArray(item.originCountries)
      ? item.originCountries
      : Array.isArray(item.origin_countries)
        ? item.origin_countries
        : Array.isArray(item.extendedDetails?.countries)
          ? item.extendedDetails.countries
          : undefined,
    genres: item.genres || [],
    categories: Array.isArray(item.categories) ? item.categories : undefined,
    tags: Array.isArray(item.tags) ? item.tags : undefined,
    collections: Array.isArray(item.collections) ? item.collections : undefined,
    network: item.network ?? item.extendedDetails?.network ?? undefined,
    networks: Array.isArray(item.networks)
      ? item.networks
      : Array.isArray(item.extendedDetails?.networks)
        ? item.extendedDetails.networks
        : undefined,
    studio: item.studio ?? undefined,
    studios: Array.isArray(item.studios)
      ? item.studios
      : Array.isArray(item.extendedDetails?.studios)
        ? item.extendedDetails.studios
        : undefined,
    platform: item.platform ?? item.extendedDetails?.platform ?? undefined,
    ottPlatform: item.ottPlatform ?? item.ott_platform ?? undefined,
    productionCompanies: Array.isArray(item.productionCompanies)
      ? item.productionCompanies
      : Array.isArray(item.production_companies)
        ? item.production_companies
        : undefined,
    categoryLabel: item.category_label ?? item.categoryLabel ?? undefined,
    price: priceRupees,
    customPrice: customPriceRupees,
    isFree: priceRupees === 0,
    isFeatured: Boolean(item.featured ?? item.isFeatured),
    isHero: Boolean(item.is_hero ?? item.isHero),
    director: item.director || undefined,
    cast,
    trailerUrl: item.trailer_url || item.trailerUrl ? resolveMediaUrl(item.trailer_url || item.trailerUrl, API_BASE_URL) : undefined,
    videoUrl: item.video_url || item.videoUrl ? resolveMediaUrl(item.video_url || item.videoUrl, API_BASE_URL) : undefined,
    tmdbId: item.tmdb_id || item.tmdbId || undefined,
    tmdb_id: item.tmdb_id || item.tmdbId || undefined,
    trendingPosition: item.trending_position !== null && item.trending_position !== undefined ? Number(item.trending_position) : (item.trendingPosition !== undefined ? Number(item.trendingPosition) : undefined),
    displayPriority: item.display_priority !== null && item.display_priority !== undefined ? Number(item.display_priority) : (item.displayPriority !== undefined ? Number(item.displayPriority) : undefined),
    seasons: seasons.length > 0 ? seasons : undefined,
    status: (item.status || 'PUBLISHED') as 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED',
    ageRating: item.age_rating || item.ageRating || undefined,
    extendedDetails: item.extendedDetails || null,
    freeEpisodesLimit:
      item.freeEpisodesLimit !== undefined && item.freeEpisodesLimit !== null
        ? Number(item.freeEpisodesLimit)
        : undefined,
  };
}

export type RewardPopupCloseMode = 'manual' | 'timer';

export interface RewardPopupConfig {
  closeMode: RewardPopupCloseMode;
  autoCloseSeconds: number;
}

export const DEFAULT_REWARD_POPUP_CONFIG: RewardPopupConfig = {
  closeMode: 'manual',
  autoCloseSeconds: 15,
};

export interface UnifiedRewardRuleDto {
  enabled: boolean;
  rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
  planId: string;
  durationValue: number;
  durationUnit: 'hours' | 'days' | 'months' | 'years';
  maxPerIp: number;
  actionUrl?: string;
}

export interface UnifiedRewardRulesV2Dto {
  app_login: UnifiedRewardRuleDto;
  instagram: UnifiedRewardRuleDto;
  youtube: UnifiedRewardRuleDto;
  telegram: UnifiedRewardRuleDto;
  facebook: UnifiedRewardRuleDto;
  popupConfig?: RewardPopupConfig;
}

/**
 * FLOPSHOW Central API Service Client
 */
export const api = {
  // --------------------------------------------------------------------------
  // AUTHENTICATION
  // --------------------------------------------------------------------------
  auth: {
    async register(name: string, email?: string, password?: string, phone?: string) {
      const data = await request<{
        user: any;
        token: string;
        refreshToken?: string;
        wallet: any;
        appInstallReward?: { granted?: boolean; message?: string; expiresAt?: string | null };
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          ...(isAndroidApkClient() ? { platform: 'android-apk' } : {}),
        })
      });
      tokenStorage.set(data.token);
      tokenStorage.setRefresh(data.refreshToken);
      return data;
    },

    async login(email: string, password: string) {
      const data = await request<{
        user: any;
        token: string;
        refreshToken?: string;
        wallet: any;
        appInstallReward?: { granted?: boolean; message?: string; expiresAt?: string | null };
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(isAndroidApkClient() ? { platform: 'android-apk' } : {}),
        })
      });
      tokenStorage.set(data.token);
      tokenStorage.setRefresh(data.refreshToken);
      return data;
    },

    async adminLogin(adminId: string, adminPassword: string) {
      // Purge prior admin token and session from storage
      adminTokenStorage.clear();
      try {
        localStorage.removeItem('flops_admin_token');
        localStorage.removeItem('flops_admin_refresh_token');
        localStorage.removeItem('flopshow_admin_token');
        localStorage.removeItem('flopshow_admin_permissions');
        localStorage.removeItem('flopshow_admin_quick_login');
        localStorage.removeItem('flops_admin_user');
      } catch {
        // Ignore
      }

      // Try dedicated /admin/login endpoint first, fallback to /auth/admin-login
      let data: { user: any; token: string; refreshToken?: string };
      try {
        data = await request<{ user: any; token: string; refreshToken?: string }>('/admin/login', {
          method: 'POST',
          body: JSON.stringify({ adminId, adminPassword })
        });
      } catch (err: any) {
        data = await request<{ user: any; token: string; refreshToken?: string }>('/auth/admin-login', {
          method: 'POST',
          body: JSON.stringify({ adminId, adminPassword })
        });
      }

      // Strictly isolated: admin session ONLY gets flops_admin_token + flops_admin_refresh_token
      adminTokenStorage.set(data.token);
      adminTokenStorage.setRefresh(data.refreshToken);
      return data;
    },

    async me() {
      const data = await request<{
        user: any;
        wallet: any;
        token?: string;
        purchases?: any[];
        unlockedContentIds?: string[];
        appInstallReward?: { granted?: boolean; message?: string; expiresAt?: string | null };
      }>('/auth/me');
      if (data && data.token) {
        // Consumer app token only
        tokenStorage.set(data.token);
      }
      return data;
    },

    async refresh() {
      const rt = tokenStorage.getRefresh();
      const data = await request<{ success: boolean; user: any; wallet: any; token: string; refreshToken?: string }>('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify(rt ? { refreshToken: rt, scope: 'user' } : { scope: 'user' })
      });
      if (data && data.token) {
        // Consumer app token only
        tokenStorage.set(data.token);
        tokenStorage.setRefresh(data.refreshToken);
      }
      return data;
    },

    async adminQuickLogin() {
      const data = await request<{ success: boolean; user: any; token: string; refreshToken?: string; message: string }>('/auth/admin-quick-login', {
        method: 'POST'
      });
      if (data && data.token) {
        adminTokenStorage.set(data.token);
        adminTokenStorage.setRefresh(data.refreshToken);
      }
      return data;
    },

    async sendCurrentContactOtp(channel: 'email' | 'sms') {
      return request<{
        success: boolean;
        challengeId: string;
        maskedTarget: string;
        channel: 'email' | 'sms';
        expiresInSeconds: number;
      }>('/auth/profile-change/send-current-otp', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
    },

    async verifyCurrentContactOtp(challengeId: string, otp: string) {
      return request<{
        success: boolean;
        step1Token: string;
      }>('/auth/profile-change/verify-current-otp', {
        method: 'POST',
        body: JSON.stringify({ challengeId, otp }),
      });
    },

    async sendNewContactOtp(step1Token: string, field: 'email' | 'phone', newValue: string) {
      return request<{
        success: boolean;
        challengeId: string;
        maskedTarget: string;
        channel: 'email' | 'sms';
        expiresInSeconds: number;
      }>('/auth/profile-change/send-new-otp', {
        method: 'POST',
        body: JSON.stringify({ step1Token, field, newValue }),
      });
    },

    async completeContactUpdate(challengeId: string, step1Token: string, otp: string) {
      return request<{
        success: boolean;
        message: string;
        field: 'email' | 'phone';
        target: string;
        user: any;
      }>('/auth/profile-change/complete', {
        method: 'POST',
        body: JSON.stringify({ challengeId, step1Token, otp }),
      });
    },

    async changePassword(currentPassword: string, newPassword: string) {
      const res = await request<{ success: boolean; message: string; token?: string; refreshToken?: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (res?.token) tokenStorage.set(res.token);
      if (res?.refreshToken) tokenStorage.setRefresh(res.refreshToken);
      return res;
    },

    async updateProfile(name: string, email?: string, phone?: string) {
      return request<{ success: boolean; user: any }>('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, email, phone })
      });
    },

    async forgotPassword(identifier: string) {
      return request<{
        success: boolean;
        challengeType: 'confirm_phone' | 'confirm_email' | 'confirm_name';
        maskedHint: string;
        message: string;
      }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier })
      });
    },

    async resetPassword(payload: { identifier: string; verificationContact: string; newPassword: string }) {
      return request<{ success: boolean; message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    logout() {
      const rt = tokenStorage.getRefresh();
      if (rt) {
        void fetch(buildApiUrl('/auth/logout'), {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt }),
        }).catch(() => {});
      }
      // Isolated consumer app logout: clears ONLY user token and profile
      tokenStorage.clear();
      try {
        localStorage.removeItem('flops_token');
        localStorage.removeItem('flops_user_token');
        localStorage.removeItem('flops_refresh_token');
        localStorage.removeItem('flopshow_auth_token');
        localStorage.removeItem('flops_user');
        localStorage.removeItem('user');
      } catch {}
    },

    async logoutAll() {
      try {
        return await request<{ success: boolean; message: string }>('/auth/logout-all', {
          method: 'POST',
        });
      } finally {
        tokenStorage.clear();
      }
    },

    adminLogout() {
      // Isolated admin panel logout: clears ONLY admin token & session
      adminTokenStorage.clear();
      try {
        localStorage.removeItem('flops_admin_token');
        localStorage.removeItem('flopshow_admin_token');
        localStorage.removeItem('flopshow_admin_permissions');
        localStorage.removeItem('flopshow_admin_quick_login');
        localStorage.removeItem('flops_admin_user');
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.clear();
        }
      } catch {}
    }
  },

  // --------------------------------------------------------------------------
  // CONTENT & CATALOG
  // --------------------------------------------------------------------------
  content: {
    async getHomeBootstrap(): Promise<{
      revision?: number;
      hero: ContentItem | null;
      mainHeroId: string | null;
      heroCarouselIds: string[];
      spotlights: ContentItem[];
      curation: any;
      rowItemIds?: Record<string, string[]>;
      items: ContentItem[];
    }> {
      const data = await request<{
        revision?: number;
        hero: any | null;
        mainHeroId?: string | null;
        heroCarouselIds?: string[];
        spotlights?: any[];
        curation?: any;
        rowItemIds?: Record<string, string[]>;
        items: any[];
      }>('/content/home', { cache: 'no-store' });
      const hero = data.hero ? adaptDbContentToFrontend(data.hero) : null;
      if (hero && hero.backdropUrl) {
        hero.backdropUrl = optimizeTmdbImageUrl(hero.backdropUrl, 'w1280');
      }
      return {
        revision: data.revision,
        hero,
        mainHeroId: data.mainHeroId || hero?.id || null,
        heroCarouselIds: Array.isArray(data.heroCarouselIds) ? data.heroCarouselIds : [],
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
        curation: data.curation || null,
        rowItemIds: data.rowItemIds && typeof data.rowItemIds === 'object' ? data.rowItemIds : {},
        items: (data.items || []).map(adaptDbContentToFrontend),
      };
    },

    async list(params?: { type?: 'MOVIE' | 'SERIES'; genre?: string; limit?: number; page?: number; all?: boolean }) {
      const query = new URLSearchParams();
      if (params?.type) query.append('type', params.type);
      if (params?.genre && params.genre !== 'All') query.append('genre', params.genre);
      if (params?.limit) query.append('limit', String(params.limit));
      if (params?.page) query.append('page', String(params.page));
      if (params?.all) query.append('all', 'true');

      const qs = query.toString() ? `?${query.toString()}` : '';
      const data = await request<{ items: any[] }>(`/content${qs}`);
      return data.items.map(adaptDbContentToFrontend);
    },

    async featured() {
      const data = await request<{ items: any[] }>('/content/featured');
      return data.items.map(adaptDbContentToFrontend);
    },

    async getHero(): Promise<ContentItem | null> {
      try {
        const data = await request<{ hero: any | null }>('/content/hero');
        return data.hero ? adaptDbContentToFrontend(data.hero) : null;
      } catch {
        return null;
      }
    },

    async getSpotlight(): Promise<ContentItem | null> {
      try {
        const data = await request<{ spotlight: any | null; spotlights?: any[] }>('/content/spotlight');
        return data.spotlight ? adaptDbContentToFrontend(data.spotlight) : null;
      } catch {
        return null;
      }
    },

    async getSpotlights(): Promise<ContentItem[]> {
      try {
        const data = await request<{ spotlights: any[] }>('/content/spotlights');
        return (data.spotlights || []).map(adaptDbContentToFrontend);
      } catch {
        return [];
      }
    },

    async getAdsConfig(): Promise<{
      enabled: boolean;
      type: 'IMAGE' | 'VIDEO';
      mediaUrl: string;
      durationSeconds: number;
      skipEnabled: boolean;
      skipAfterSeconds: number;
      replayAdOnReopen: boolean;
      title: string;
      clickUrl: string;
    }> {
      try {
        const data = await request<{ ads: any }>('/content/ads');
        return {
          ...data.ads,
          replayAdOnReopen: data?.ads?.replayAdOnReopen !== false,
        };
      } catch {
        return {
          enabled: false,
          type: 'IMAGE',
          mediaUrl: '',
          durationSeconds: 10,
          skipEnabled: true,
          skipAfterSeconds: 5,
          replayAdOnReopen: true,
          title: 'Advertisement',
          clickUrl: ''
        };
      }
    },

    async getTheme(): Promise<string> {
      try {
        const data = await request<{ theme: string }>('/content/theme');
        return data.theme || 'flopshow-gold';
      } catch {
        return 'flopshow-gold';
      }
    },

    async getPublicSettings(): Promise<{
      plansEnabled: boolean;
      app_theme?: string;
      maintenance_mode?: boolean;
      allow_guest_browsing?: boolean;
      apkDownloadUrl?: string;
      supportEmail?: string;
      supportPhone?: string;
      businessAddress?: string;
      socialLinks?: Partial<SocialLinks>;
      appBrandingIconUrl?: string;
      configRevision?: number | string;
      cashfreeEnabled?: boolean;
      cashfreeEnvironment?: 'production' | 'sandbox';
      footerConfig?: FooterConfig;
      freeEpisodesConfig?: FreeEpisodesConfig;
      detailsPageLayout?: DetailsLayoutBlock[];
      bottomNavConfig?: BottomNavItemConfig[];
      startupSplashConfig?: StartupSplashConfig;
      upgradeOfferConfig?: UpgradeOfferConfig;
      plansCatalog?: ManagedPlanItem[];
      rewardPopupConfig?: RewardPopupConfig;
    }> {
      const fallbackApkUrl = `${API_BASE_URL.replace(/\/+$/, '')}/app/download-apk`;
      try {
        const data = await request<any>('/settings');
        if (data?.configRevision) {
          setClientContentRevision(data.configRevision);
        }
        const rawUrl = typeof data?.apkDownloadUrl === 'string' ? data.apkDownloadUrl.trim() : '';
        return {
          plansEnabled: data?.plansEnabled !== false && data?.plans_enabled !== false,
          app_theme: data?.app_theme,
          maintenance_mode: Boolean(data?.maintenance_mode),
          allow_guest_browsing: data?.allow_guest_browsing !== false,
          apkDownloadUrl: rawUrl && rawUrl !== '/app-release.apk' ? rawUrl : fallbackApkUrl,
          supportEmail: typeof data?.supportEmail === 'string' && data.supportEmail.trim() ? data.supportEmail.trim() : 'support@flopshow.tv',
          supportPhone: typeof data?.supportPhone === 'string' && data.supportPhone.trim() ? data.supportPhone.trim() : '+91 98120 00000',
          businessAddress: typeof data?.businessAddress === 'string' && data.businessAddress.trim() ? data.businessAddress.trim() : 'Rohtak, Haryana, India',
          socialLinks: data?.socialLinks && typeof data.socialLinks === 'object' ? data.socialLinks : undefined,
          appBrandingIconUrl: typeof data?.appBrandingIconUrl === 'string' ? data.appBrandingIconUrl : '',
          configRevision: data?.configRevision,
          cashfreeEnabled: Boolean(data?.cashfreeEnabled),
          cashfreeEnvironment: data?.cashfreeEnvironment === 'sandbox' ? 'sandbox' : 'production',
          footerConfig: data?.footerConfig ? normalizeFooterConfig(data.footerConfig) : DEFAULT_FOOTER_CONFIG,
          freeEpisodesConfig: data?.freeEpisodesConfig || DEFAULT_FREE_EPISODES_CONFIG,
          detailsPageLayout: Array.isArray(data?.detailsPageLayout) && data.detailsPageLayout.length > 0 ? data.detailsPageLayout : DEFAULT_DETAILS_LAYOUT,
          bottomNavConfig: Array.isArray(data?.bottomNavConfig) && data.bottomNavConfig.length > 0 ? data.bottomNavConfig : DEFAULT_BOTTOM_NAV,
          startupSplashConfig: data?.startupSplashConfig ? { ...DEFAULT_STARTUP_SPLASH, ...data.startupSplashConfig } : DEFAULT_STARTUP_SPLASH,
          upgradeOfferConfig: data?.upgradeOfferConfig ? { ...DEFAULT_UPGRADE_OFFER, ...data.upgradeOfferConfig } : DEFAULT_UPGRADE_OFFER,
          plansCatalog: Array.isArray(data?.plansCatalog) ? data.plansCatalog : undefined,
          rewardPopupConfig: data?.rewardPopupConfig
            ? {
                closeMode: data.rewardPopupConfig.closeMode === 'timer' ? 'timer' : 'manual',
                autoCloseSeconds: Math.min(60, Math.max(5, Number(data.rewardPopupConfig.autoCloseSeconds) || 15)),
              }
            : DEFAULT_REWARD_POPUP_CONFIG,
        };
      } catch {
        // Never overwrite cached startupSplashConfig with DEFAULT_STARTUP_SPLASH on transient timeout/offline errors
        return {
          plansEnabled: true,
          apkDownloadUrl: fallbackApkUrl,
          supportEmail: 'support@flopshow.tv',
          supportPhone: '+91 98120 00000',
          businessAddress: 'Rohtak, Haryana, India',
          cashfreeEnabled: false,
          cashfreeEnvironment: 'production',
          footerConfig: DEFAULT_FOOTER_CONFIG,
          freeEpisodesConfig: DEFAULT_FREE_EPISODES_CONFIG,
          detailsPageLayout: DEFAULT_DETAILS_LAYOUT,
          bottomNavConfig: DEFAULT_BOTTOM_NAV,
          upgradeOfferConfig: DEFAULT_UPGRADE_OFFER,
        };
      }
    },

    async getHomeCuration(): Promise<{
      rows: Record<string, {
        key: string;
        label: string;
        pinnedIds: string[];
        shuffleSeed: number;
        hidden?: boolean;
        updatedAt: string;
      }>;
      rowOrder?: string[];
      heroAutoRotate24h?: boolean;
      heroShuffleMode?: 'imdb_top_100' | 'random';
      heroLastRotatedAt?: string | null;
      heroRotationIstDate?: string | null;
      heroHistoryIds?: string[];
      mainHeroId?: string | null;
      heroCarouselIds?: string[];
      heroBannerRotationFlags?: Record<string, boolean>;
      trendingTop3AutoRotate24h?: boolean;
      trendingTop3LastRotatedAt?: string | null;
      trendingTop3Ids?: string[];
      top10AutoRotate24h?: boolean;
      top10LastRotatedAt?: string | null;
      top10Ids?: string[];
      top10PositionIndex?: number;
      configRevision?: string;
      updatedAt: string;
    } | null> {
      try {
        const data = await request<{ curation: any }>('/content/home-curation');
        return data?.curation || null;
      } catch {
        return null;
      }
    },

    async getConfigRevision(): Promise<{ revision: number } | null> {
      try {
        return await request<{ revision: number }>('/config-revision', { cache: 'no-store' });
      } catch {
        return null;
      }
    },

    async getAppVersion(): Promise<{
      versionCode: number;
      versionName: string;
      downloadUrl: string;
      updatedAt: string;
      configRevision?: string;
    } | null> {
      try {
        return await request('/app/version');
      } catch {
        return null;
      }
    },

    async getDetails(idOrSlug: string): Promise<ContentItem> {
      const data = await request<{ item: any; freeEpisodesLimit?: number }>(`/content/${idOrSlug}`);
      const adapted = adaptDbContentToFrontend(data.item);
      if (data?.freeEpisodesLimit !== undefined) {
        adapted.freeEpisodesLimit = Number(data.freeEpisodesLimit);
      }
      return adapted;
    },

    async searchPaginated(
      query: string,
      options?: { type?: 'MOVIE' | 'SERIES'; genre?: string; price?: 'all' | 'free' | 'paid'; page?: number; limit?: number }
    ): Promise<{
      query: string;
      page: number;
      limit: number;
      total: number;
      freeCount: number;
      hasMore: boolean;
      items: ContentItem[];
    }> {
      const params = new URLSearchParams({ q: query });
      if (options?.type) params.append('type', options.type);
      if (options?.genre && options.genre !== 'All') params.append('genre', options.genre);
      if (options?.price && options.price !== 'all') params.append('price', options.price);
      if (options?.page) params.append('page', String(options.page));
      if (options?.limit) params.append('limit', String(options.limit));

      const data = await request<{
        query: string;
        page: number;
        limit: number;
        total: number;
        freeCount?: number;
        hasMore: boolean;
        items: any[];
      }>(`/content/search?${params.toString()}`);

      return {
        query: data.query ?? query,
        page: Number(data.page || 1),
        limit: Number(data.limit || 30),
        total: Number(data.total ?? data.items?.length ?? 0),
        freeCount: Number(data.freeCount ?? 0),
        hasMore: Boolean(data.hasMore),
        items: (data.items || []).map(adaptDbContentToFrontend),
      };
    },

    async search(query: string, options?: { type?: 'MOVIE' | 'SERIES'; genre?: string; limit?: number }) {
      const res = await this.searchPaginated(query, options);
      return res.items;
    },

    async getGenres(): Promise<{ id: string; name: string; slug: string }[]> {
      const data = await request<{ genres: any[] }>('/content/genres');
      return data.genres;
    }
  },

  // --------------------------------------------------------------------------
  // PURCHASES
  // --------------------------------------------------------------------------
  purchases: {
    async buy(contentId: string) {
      return request<{ success: boolean; remainingBalanceRupees: number; message: string }>(
        '/purchases',
        {
          method: 'POST',
          body: JSON.stringify({ contentId })
        }
      );
    },

    async checkOwnership(contentId: string): Promise<boolean> {
      try {
        const data = await request<{ isOwned: boolean }>(`/purchases/check/${contentId}`);
        return data.isOwned;
      } catch {
        return false;
      }
    }
  },

  // --------------------------------------------------------------------------
  // WALLET
  // --------------------------------------------------------------------------
  wallet: {
    async getBalance() {
      return request<{ balancePaise: number; balanceRupees: number; formattedBalance: string }>('/wallet/balance');
    },

    async getTransactions(limit = 50) {
      return request<{ transactions: any[] }>(`/wallet/transactions?limit=${limit}`);
    },

    async recharge(amountRupees: number) {
      return request<{ message: string; wallet: any }>('/wallet/recharge', {
        method: 'POST',
        body: JSON.stringify({ amount: amountRupees })
      });
    }
  },

  // --------------------------------------------------------------------------
  // UPI PAYMENTS & UTR VERIFICATION
  // --------------------------------------------------------------------------
  payments: {
    async getPublicConfig() {
      return request<{
        success: boolean;
        config: {
          strategy: SourceStrategy;
          providers: ProviderConfig[];
        };
      }>('/sources/public-config');
    },

    async getConfig() {
      return request<{
        upiId: string;
        upiEnabled: boolean;
        merchantName: string;
        approvalMode?: 'MANUAL' | 'AUTOMATIC';
        cashfreeEnabled?: boolean;
        cashfreeEnvironment?: 'production' | 'sandbox';
      }>('/payments/config');
    },

    async getAdminCashfreeConfig() {
      return request<{
        success: boolean;
        config: {
          enabled: boolean;
          environment: 'production' | 'sandbox';
          appId: string;
          hasSecretKey: boolean;
          secretKeyPreview: string;
        };
      }>('/payments/admin/cashfree');
    },

    async updateAdminCashfreeConfig(payload: {
      enabled: boolean;
      environment: 'production' | 'sandbox';
      appId: string;
      secretKey?: string;
    }) {
      return request<{
        success: boolean;
        message: string;
        config: {
          enabled: boolean;
          environment: 'production' | 'sandbox';
          appId: string;
          hasSecretKey: boolean;
          secretKeyPreview: string;
        };
      }>('/payments/admin/cashfree', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async testAdminCashfreeConnection(payload?: {
      environment?: 'production' | 'sandbox';
      appId?: string;
      secretKey?: string;
    }) {
      return request<{
        success: boolean;
        connected: boolean;
        environment: 'production' | 'sandbox';
        httpStatus: number;
        mismatchWarning: string | null;
        code?: string;
        type?: string;
        message: string;
      }>('/admin/payments/cashfree/test', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      });
    },

    async createCashfreeOrder(payload: {
      purpose: 'vip_plan' | 'watch_pass' | 'single_title' | 'wallet_topup';
      planId?: string | null;
      contentId?: string | null;
      amount?: number;
      promoCode?: string | null;
      customerPhone?: string;
    }) {
      return request<{
        success: boolean;
        orderId: string;
        paymentSessionId: string;
        environment: 'production' | 'sandbox';
        amountRupees: number;
        customerPhone?: string;
      }>('/payments/cashfree/create-order', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async verifyCashfreeOrder(orderId: string) {
      return request<{
        success: boolean;
        status: 'PAID' | 'PENDING' | 'FAILED';
        alreadyFulfilled?: boolean;
        message: string;
        order?: any;
      }>('/payments/cashfree/verify', {
        method: 'POST',
        body: JSON.stringify({ orderId }),
      });
    },

    async syncPendingCashfreeOrders() {
      return request<{
        success: boolean;
        checkedCount: number;
        paidCount: number;
        fulfilledOrders: Array<{ orderId: string; status: string; message: string }>;
      }>('/payments/cashfree/sync-pending', {
        method: 'POST',
      });
    },

    async reconcileAllCashfreeOrders() {
      return request<{
        success: boolean;
        scannedCount: number;
        repairedCount: number;
        alreadyActiveCount: number;
        orders: Array<{
          orderId: string;
          userId: string;
          purpose: string;
          contentId: string | null;
          status: 'REPAIRED' | 'ALREADY_ACTIVE';
          message: string;
        }>;
      }>('/admin/payments/cashfree/reconcile-all', {
        method: 'POST',
      });
    },

    async submitRequest(
      amountRupeesOrData: number | { amountRupees?: number; utr: string; userName?: string; userEmail?: string; contentId?: string | null; productType?: string; planId?: string | null; planName?: string | null; promoCode?: string | null },
      utr?: string,
      userName?: string,
      userEmail?: string,
      contentId?: string | null,
      promoCode?: string | null
    ) {
      const payload = typeof amountRupeesOrData === 'object'
        ? {
            amount: amountRupeesOrData.amountRupees,
            utr: amountRupeesOrData.utr,
            userName: amountRupeesOrData.userName,
            userEmail: amountRupeesOrData.userEmail,
            contentId: amountRupeesOrData.contentId || null,
            productType: amountRupeesOrData.productType || 'MOVIE',
            planId: amountRupeesOrData.planId || null,
            planName: amountRupeesOrData.planName || null,
            promoCode: amountRupeesOrData.promoCode || null,
          }
        : {
            amount: amountRupeesOrData,
            utr: utr!,
            userName,
            userEmail,
            contentId: contentId || null,
            productType: 'MOVIE',
            promoCode: promoCode || null,
          };
      return request<{
        success: boolean;
        message: string;
        payment: any;
      }>('/payments/submit-request', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async getMyRequests(limit = 50) {
      return request<{ count: number; requests: any[] }>(`/payments/my-requests?limit=${limit}`);
    },

    async getMyHistory(limit = 100) {
      return request<{
        count: number;
        history: Array<{
          orderId: string;
          itemTitle: string;
          itemType: string;
          amount: number;
          amountPaise: number;
          gateway: 'cashfree' | 'manual';
          status: 'SUCCESS' | 'PENDING' | 'FAILED';
          utr: string | null;
          cfPaymentId: string | null;
          customerName: string | null;
          customerPhone: string | null;
          payerUpiId: string | null;
          failureReason: string | null;
          createdAt: string;
          paidAt: string | null;
        }>;
      }>(`/payments/my-history?limit=${limit}`);
    },

    async getAdminMetrics() {
      return request<{
        pendingCount: number;
        pendingAmountPaise: number;
        approvedCount: number;
        approvedAmountPaise: number;
        rejectedCount: number;
        rejectedAmountPaise: number;
      }>('/payments/admin/metrics');
    },

    async getAdminRequests(status = 'ALL', limit = 150) {
      return request<{ count: number; requests: any[] }>(`/payments/admin/requests?status=${status}&limit=${limit}`);
    },

    async getAdminSettings() {
      return request<{ upiId: string; upiEnabled: boolean; merchantName: string; approvalMode: 'MANUAL' | 'AUTOMATIC' }>('/payments/admin/settings');
    },

    async updateAdminSettings(data: { upiId?: string; enabled?: boolean; merchantName?: string; approvalMode?: 'MANUAL' | 'AUTOMATIC' }) {
      return request<{ success: boolean; message: string; config: any }>('/payments/admin/settings', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    async approvePayment(id: string, adminNote?: string) {
      return request<{
        success: boolean;
        payment: any;
        newBalanceRupees: number;
        message: string;
      }>(`/payments/admin/requests/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ adminNote })
      });
    },

    async rejectPayment(id: string, adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        payment: any;
      }>(`/payments/admin/requests/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ adminNote })
      });
    },

    async getUpgradeOffer() {
      return request<{ success: boolean; offer: UpgradeOfferUserStatus }>('/payments/upgrade-offer');
    }
  },

  // --------------------------------------------------------------------------
  // USER LIBRARY
  // --------------------------------------------------------------------------
  library: {
    async getPurchases() {
      const data = await request<{ purchases: any[] }>('/library/purchases');
      return data.purchases;
    },

    async getMyList(): Promise<ContentItem[]> {
      const data = await request<{ items: any[] }>('/library/my-list');
      return data.items.map(adaptDbContentToFrontend);
    },

    async toggleMyList(contentId: string): Promise<{ inMyList: boolean; contentId: string }> {
      return request<{ inMyList: boolean; contentId: string }>(`/library/my-list/${contentId}`, {
        method: 'POST'
      });
    },

    async getAllProgress() {
      const data = await request<{ count: number; progress: any[] }>('/library/progress');
      return data.progress;
    },

    async getProgress(contentId: string, episodeId?: string) {
      const epParam = episodeId ? `?episodeId=${episodeId}` : '';
      const data = await request<{ progress: any }>(`/library/progress/${contentId}${epParam}`);
      return data.progress;
    },

    async saveProgress(params: {
      contentId: string;
      episodeId?: string;
      progressPercent: number;
      currentTimeSeconds: number;
      durationSeconds: number;
    }) {
      return request<{ success: boolean }>('/library/progress', {
        method: 'POST',
        body: JSON.stringify(params)
      });
    },

    async getHistory(limit = 30) {
      const data = await request<{ history: any[] }>(`/library/history?limit=${limit}`);
      return data.history;
    }
  },

  // --------------------------------------------------------------------------
  // MEDIA & PLAYBACK
  // --------------------------------------------------------------------------
  media: {
    async getContentMedia(contentId: string, mediaType: 'MAIN' | 'TRAILER' = 'MAIN') {
      const res = await request<{
        mediaId?: string;
        mediaType: 'MAIN' | 'TRAILER';
        sourceType: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
        url: string;
        embedUrl?: string;
        isYouTube: boolean;
        title: string;
        poster?: string;
        authorized: boolean;
        maxResolution?: '720p' | '1080p';
        downloadAllowed?: boolean;
        subtitles?: Array<{ id?: string; label: string; language: string; url: string; format?: string }>;
      }>(`/media/content/${contentId}?type=${mediaType}`);
      if (res && res.url) {
        res.url = resolveMediaUrl(res.url, API_BASE_URL);
      }
      return res;
    },

    async getEpisodeMedia(episodeId: string, mediaType: 'MAIN' | 'TRAILER' = 'MAIN') {
      const res = await request<{
        mediaId?: string;
        mediaType: 'MAIN' | 'TRAILER';
        sourceType: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
        url: string;
        embedUrl?: string;
        isYouTube: boolean;
        title: string;
        poster?: string;
        authorized: boolean;
        maxResolution?: '720p' | '1080p';
        downloadAllowed?: boolean;
        subtitles?: Array<{ id?: string; label: string; language: string; url: string; format?: string }>;
      }>(`/media/episode/${episodeId}?type=${mediaType}`);
      if (res && res.url) {
        res.url = resolveMediaUrl(res.url, API_BASE_URL);
      }
      return res;
    },

    async downloadContent(contentId: string) {
      const res = await request<{
        success: boolean;
        downloadUrl: string;
        title: string;
        mimeType?: string;
      }>(`/media/download/content/${contentId}`);
      if (res && res.downloadUrl) {
        res.downloadUrl = resolveMediaUrl(res.downloadUrl, API_BASE_URL);
      }
      return res;
    },

    async downloadEpisode(episodeId: string) {
      const res = await request<{
        success: boolean;
        downloadUrl: string;
        title: string;
        mimeType?: string;
      }>(`/media/download/episode/${episodeId}`);
      if (res && res.downloadUrl) {
        res.downloadUrl = resolveMediaUrl(res.downloadUrl, API_BASE_URL);
      }
      return res;
    }
  },

  // --------------------------------------------------------------------------
  // SOURCE ENGINE V2 (/api/sources/*)
  // --------------------------------------------------------------------------
  sources: {
    async resolveMoonflix(params: {
      contentId?: string;
      tmdbId: string | number;
      type: 'movie' | 'tv';
      season?: number;
      episode?: number;
      bypassCache?: boolean;
    }) {
      const res = await request<{
        success: boolean;
        enabled: boolean;
        skippedByFlag?: boolean;
        tmdbId: string;
        mediaType: 'movie' | 'tv';
        season?: number;
        episode?: number;
        available: boolean;
        hasHindi: boolean;
        hasOriginal: boolean;
        audioLanguages: string[];
        selectedAudio: 'hindi' | 'original' | 'none';
        serverUsed: string;
        hlsUrl: string | null;
        proxiedManifestUrl: string | null;
        embedUrl: string | null;
        servers: Array<{ id: 'nitno' | 'ranger' | 'hexon'; url: string; ok: boolean }>;
        cached: boolean;
        upstreamError: boolean;
      }>('/sources/moonflix/resolve', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      return {
        ...res,
        proxiedManifestUrl: res.proxiedManifestUrl
          ? resolveMediaUrl(res.proxiedManifestUrl, API_BASE_URL)
          : null,
      };
    },

    async authorizeStream(params: {
      contentId: string;
      season?: number;
      episode?: number;
      episodeId?: string;
      providerId?: string;
      progress?: number;
    }, requestOptions?: { signal?: AbortSignal }) {
      const res = await request<{
        success: boolean;
        authorized: boolean;
        playbackToken: string;
        expiresAt: string;
        expiresInSeconds: number;
        contentId: string;
        tmdbId: string | null;
        imdbId: string | null;
        mediaType: 'movie' | 'tv';
        season: number;
        episode: number;
        directUrl: string | null;
        directKind: 'hls' | 'mp4' | 'iframe' | null;
        primarySource: NormalizedSourceItem | null;
        sources: NormalizedSourceItem[];
        fallbackSources: NormalizedSourceItem[];
      }>('/sources/authorize-stream', {
        method: 'POST',
        body: JSON.stringify(params),
        ...(requestOptions?.signal ? { signal: requestOptions.signal } : {}),
      });
      return {
        ...res,
        directUrl: res.directUrl ? resolveMediaUrl(res.directUrl, API_BASE_URL) : null,
        sources: Array.isArray(res.sources)
          ? res.sources.map((s) => ({ ...s, url: resolveMediaUrl(s.url, API_BASE_URL) }))
          : [],
        fallbackSources: Array.isArray(res.fallbackSources)
          ? res.fallbackSources.map((s) => ({ ...s, url: resolveMediaUrl(s.url, API_BASE_URL) }))
          : [],
      };
    },

    async getSources(params: {
      tmdbId: string;
      type: 'movie' | 'tv';
      season?: number;
      episode?: number;
      fast?: boolean;
    }) {
      const qs = new URLSearchParams({
        tmdbId: params.tmdbId,
        type: params.type,
      });
      if (params.type === 'tv') {
        qs.set('season', String(params.season ?? 1));
        qs.set('episode', String(params.episode ?? 1));
      }
      if (params.fast) {
        qs.set('fast', '1');
      }
      const res = await request<{
        tmdbId: string;
        type: 'movie' | 'tv';
        season?: number;
        episode?: number;
        strategy: SourceStrategy;
        cached: boolean;
        upstreamConfigured: boolean;
        sources: NormalizedSourceItem[];
      }>(`/sources?${qs.toString()}`);
      return {
        ...res,
        sources: Array.isArray(res.sources)
          ? res.sources.map((s) => ({
              ...s,
              url: resolveMediaUrl(s.url, API_BASE_URL),
            }))
          : [],
      };
    },

    async getPublicConfig() {
      return request<{
        success: boolean;
        configVersion?: number;
        featureFlags?: {
          enableHindiPrimaryProvider: boolean;
          enableAutoFailover: boolean;
          forceLegacyVidPrime: boolean;
          allowManualServerSwitch: boolean;
        };
        providers?: any[];
        config: {
          strategy: SourceStrategy;
          providers: ProviderConfig[];
          remoteConfig?: import('../../lib/sources/remoteStreamConfig').RemoteStreamConfig;
        };
      }>('/sources/public-config');
    },

    async getConfig() {
      return request<{
        success: boolean;
        upstreamConfigured: boolean;
        config: SourceEngineConfig;
      }>('/sources/config');
    },

    async updateConfig(payload: {
      configVersion?: number;
      strategy?: SourceStrategy;
      featureFlags?: {
        enableHindiPrimaryProvider: boolean;
        enableAutoFailover: boolean;
        forceLegacyVidPrime: boolean;
        allowManualServerSwitch: boolean;
      };
      providers?: Partial<ProviderConfig>[];
      testTmdbId?: string;
    }) {
      return request<{
        success: boolean;
        upstreamConfigured: boolean;
        config: SourceEngineConfig;
      }>('/sources/config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },

    async getAdminStreamingServers() {
      return request<{
        success: boolean;
        envFallbackConfigured: boolean;
        upstreamConfigured?: boolean;
        strategy?: SourceStrategy;
        featureFlags?: {
          enableHindiPrimaryProvider: boolean;
          enableAutoFailover: boolean;
          forceLegacyVidPrime: boolean;
          allowManualServerSwitch: boolean;
        };
        testTmdbId?: string;
        servers: Array<{
          id: 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';
          displayName: string;
          enabled: boolean;
          priority: number;
          apiKey?: string;
          popupShield?: boolean;
          baseUrl?: string;
          timeoutMs?: number;
        }>;
      }>('/admin/streaming-servers');
    },

    async updateAdminStreamingServers(
      payload:
        | Array<{
            id: 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';
            displayName: string;
            enabled: boolean;
            priority: number;
            apiKey?: string;
            popupShield?: boolean;
            baseUrl?: string;
            timeoutMs?: number;
          }>
        | {
            servers: Array<{
              id: 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';
              displayName: string;
              enabled: boolean;
              priority: number;
              apiKey?: string;
              popupShield?: boolean;
              baseUrl?: string;
              timeoutMs?: number;
            }>;
            strategy?: SourceStrategy;
            featureFlags?: {
              enableHindiPrimaryProvider: boolean;
              enableAutoFailover: boolean;
              forceLegacyVidPrime: boolean;
              allowManualServerSwitch: boolean;
            };
            testTmdbId?: string;
          }
    ) {
      const bodyPayload = Array.isArray(payload) ? { servers: payload } : payload;
      return request<{
        success: boolean;
        message: string;
        strategy?: SourceStrategy;
        featureFlags?: {
          enableHindiPrimaryProvider: boolean;
          enableAutoFailover: boolean;
          forceLegacyVidPrime: boolean;
          allowManualServerSwitch: boolean;
        };
        testTmdbId?: string;
        servers: Array<{
          id: 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream';
          displayName: string;
          enabled: boolean;
          priority: number;
          apiKey?: string;
          popupShield?: boolean;
          baseUrl?: string;
          timeoutMs?: number;
        }>;
      }>('/admin/streaming-servers', {
        method: 'PUT',
        body: JSON.stringify(bodyPayload),
      });
    },

    trackAnalytics(payload: Record<string, unknown>): void {
      try {
        void fetch(buildApiUrl('/sources/analytics'), {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Silent telemetry only
      }
    },

    async reportBroken(payload: {
      contentId: string;
      tmdbId?: string | null;
      imdbId?: string | null;
      mediaType: 'movie' | 'tv';
      season?: number;
      episode?: number;
      providerId: string;
      errorReason?: string;
    }) {
      return request<{ success: boolean; message: string }>('/sources/report-broken', {
        method: 'POST',
        body: JSON.stringify({
          contentId: payload.contentId,
          tmdbId: payload.tmdbId || undefined,
          imdbId: payload.imdbId || undefined,
          mediaType: payload.mediaType,
          season: payload.season,
          episode: payload.episode,
          providerId: payload.providerId,
          errorReason: payload.errorReason,
        }),
      });
    },

    async getHealth() {
      return request<{
        success: boolean;
        upstreamOnline: boolean;
        providers: ProviderHealthEntry[];
      }>('/sources/health');
    },

    async testProvider(providerId: string, tmdbId?: string) {
      const qs = new URLSearchParams({ providerId });
      if (tmdbId) qs.set('tmdbId', tmdbId);
      const res = await request<{
        success: boolean;
        tmdbId: string;
        providerId: string | null;
        upstreamConfigured: boolean;
        sources: NormalizedSourceItem[];
      }>(`/sources/test?${qs.toString()}`);
      return {
        ...res,
        sources: Array.isArray(res.sources)
          ? res.sources.map((s) => ({
              ...s,
              url: resolveMediaUrl(s.url, API_BASE_URL),
            }))
          : [],
      };
    },
  },

  // --------------------------------------------------------------------------
  // ADMIN MANAGEMENT
  // --------------------------------------------------------------------------
  admin: {
    async getFooterSettings() {
      const data = await request<{ success: boolean; footerConfig: FooterConfig }>('/admin/footer-settings');
      return {
        ...data,
        footerConfig: normalizeFooterConfig(data?.footerConfig),
      };
    },

    async saveFooterSettings(footerConfig: FooterConfig) {
      const data = await request<{ success: boolean; message: string; footerConfig: FooterConfig }>('/admin/footer-settings', {
        method: 'PUT',
        body: JSON.stringify({ footerConfig }),
      });
      return {
        ...data,
        footerConfig: normalizeFooterConfig(data?.footerConfig ?? footerConfig),
      };
    },

    async verifySession() {
      return request<{
        success: boolean;
        admin: {
          id: string;
          email: string;
          name: string;
          role: string;
          is_super_admin: number;
          permissions: string[];
          status: string;
        };
      }>('/admin/session');
    },

    async getDashboard(tzOffset?: number) {
      const qs = tzOffset !== undefined ? `?tzOffset=${tzOffset}` : '';
      return request<{
        totalUsers: number;
        totalMovies: number;
        totalSeries: number;
        totalPublished: number;
        totalUnpublished: number;
        totalPurchases: number;
        totalRevenueRupees: number;
        walletActivity: {
          totalRechargeRupees: number;
          totalTransactions: number;
        };
        todayStats?: {
          todayRevenueRupees: number;
          todayPurchasesRevenueRupees: number;
          todayUpiRevenueRupees: number;
          todayNewMembersCount: number;
          todayPurchasesCount: number;
          todayUpiApprovedCount: number;
          pendingPaymentRequestsCount: number;
          pendingPaymentAmountRupees: number;
          todayProfitRupees: number;
          profitNote: string;
          calendarDate: string;
          windowStart: string;
          windowEnd: string;
        };
        currentTrending1: any | null;
        recentlyAddedContent: any[];
        recentPurchases: any[];
        recentUsers: any[];
      }>(`/admin/dashboard${qs}`);
    },

    async getTodayDetails(type: string, tzOffset?: number) {
      const offset = tzOffset !== undefined ? tzOffset : new Date().getTimezoneOffset();
      return request<any>(`/admin/today-details?type=${encodeURIComponent(type)}&tzOffset=${offset}`);
    },

    async getUnifiedAnalytics(filter: 'ALL' | 'MOVIE_SERIES' | 'WATCH_PASS' | 'VIP_PLANS' = 'ALL') {
      return request<any>(`/admin/analytics?filter=${encodeURIComponent(filter)}`);
    },

    async getDailyAnalytics(filter: 'ALL' | 'ONE_TITLE' | 'PASS' | 'VIP_PLANS' = 'ALL', tzOffset?: number) {
      const offset = tzOffset !== undefined ? tzOffset : new Date().getTimezoneOffset();
      return request<any>(`/admin/daily-analytics?filter=${encodeURIComponent(filter)}&tzOffset=${offset}`);
    },

    async listContent(filters: {
      status?: string;
      type?: string;
      genre?: string;
      featured?: boolean;
      trending?: boolean;
      search?: string;
      sortBy?: string;
      limit?: number;
      offset?: number;
      all?: boolean;
    } = {}) {
      const params = new URLSearchParams();
      if (filters.status) params.set('status', filters.status);
      if (filters.type && filters.type !== 'ALL') params.set('type', filters.type);
      if (filters.genre && filters.genre !== 'ALL') params.set('genre', filters.genre);
      if (filters.featured !== undefined) params.set('featured', String(filters.featured));
      if (filters.trending) params.set('trending', 'true');
      if (filters.search) params.set('search', filters.search);
      if (filters.sortBy) params.set('sortBy', filters.sortBy);
      if (filters.limit) params.set('limit', String(filters.limit));
      if (filters.offset) params.set('offset', String(filters.offset));
      if (filters.all !== false && !filters.limit) params.set('all', 'true');
      else if (filters.all) params.set('all', 'true');

      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await request<{ count: number; items: any[] }>(`/admin/content${query}`);
      return res.items.map(adaptDbContentToFrontend);
    },

    async listContentPage(filters: {
      status?: string;
      type?: 'MOVIE' | 'SERIES';
      genre?: string;
      featured?: boolean;
      trending?: boolean;
      search?: string;
      sortBy?: string;
      page?: number;
      limit?: number;
    } = {}) {
      const params = new URLSearchParams();
      if (filters.status && filters.status !== 'ALL') params.set('status', filters.status);
      if (filters.type) params.set('type', filters.type);
      if (filters.genre && filters.genre !== 'ALL') params.set('genre', filters.genre);
      if (filters.featured !== undefined) params.set('featured', String(filters.featured));
      if (filters.trending) params.set('trending', 'true');
      if (filters.search) params.set('search', filters.search);
      if (filters.sortBy) params.set('sortBy', filters.sortBy);
      params.set('page', String(filters.page || 1));
      params.set('limit', String(filters.limit || 30));

      const res = await request<{
        count: number;
        totalCount: number;
        page: number;
        limit: number;
        totalPages: number;
        items: any[];
      }>(`/admin/content?${params.toString()}`);

      return {
        items: res.items.map(adaptDbContentToFrontend),
        totalCount: Number(res.totalCount ?? res.count ?? res.items.length),
        page: Number(res.page || 1),
        limit: Number(res.limit || 30),
        totalPages: Number(res.totalPages || 1),
      };
    },

    async importCatalog(options: {
      type: 'MOVIE' | 'SERIES' | 'BOTH';
      count: number;
      yearFrom: number;
      yearTo: number;
      region: 'INDIAN' | 'HOLLYWOOD' | 'ALL';
    }) {
      return request<{
        success: boolean;
        addedCount: number;
        moviesAdded: number;
        seriesAdded: number;
        skippedCount: number;
        beforeCount: number;
        afterCount: number;
      }>('/admin/import-catalog', {
        method: 'POST',
        body: JSON.stringify(options),
      });
    },

    async getHomeCuration() {
      return request<{
        rowsMeta: Array<{ key: string; label: string; description: string }>;
        curation: {
          rows: Record<string, {
            key: string;
            label: string;
            pinnedIds: string[];
            shuffleSeed: number;
            hidden?: boolean;
            updatedAt: string;
          }>;
          rowOrder?: string[];
          heroAutoRotate24h?: boolean;
          heroShuffleMode?: 'imdb_top_100' | 'random';
          heroLastRotatedAt?: string | null;
          heroRotationIstDate?: string | null;
          heroHistoryIds?: string[];
          mainHeroId?: string | null;
          heroCarouselIds?: string[];
          heroBannerRotationFlags?: Record<string, boolean>;
          trendingTop3AutoRotate24h?: boolean;
          trendingTop3LastRotatedAt?: string | null;
          trendingTop3Ids?: string[];
          top10AutoRotate24h?: boolean;
          top10LastRotatedAt?: string | null;
          top10Ids?: string[];
          top10PositionIndex?: number;
          configRevision?: string;
          updatedAt: string;
        };
      }>('/admin/home-curation');
    },

    async saveHomeCuration(curation: any) {
      return request<{ success: boolean; curation: any }>('/admin/home-curation', {
        method: 'PUT',
        body: JSON.stringify({ curation }),
      });
    },

    async shuffleHomeRow(rowKey: string, candidateIds?: string[]) {
      return request<{ success: boolean; curation: any }>('/admin/home-curation/shuffle', {
        method: 'POST',
        body: JSON.stringify({ rowKey, candidateIds }),
      });
    },

    async shuffleHero(mode?: 'imdb_top_100' | 'random', heroAutoRotate24h?: boolean) {
      return request<{ success: boolean; curation: any }>('/admin/home-curation/hero-shuffle', {
        method: 'POST',
        body: JSON.stringify({ mode, heroAutoRotate24h }),
      });
    },

    async rotateTrendingTop3(trendingTop3AutoRotate24h?: boolean) {
      return request<{ success: boolean; curation: any }>('/admin/home-curation/trending-top3-rotate', {
        method: 'POST',
        body: JSON.stringify({ trendingTop3AutoRotate24h }),
      });
    },

    async getTop10Config() {
      return request<{
        success: boolean;
        top10AutoRotate24h: boolean;
        top10LastRotatedAt: string | null;
        top10Ids: string[];
        top10PositionIndex: number;
        configRevision?: string;
      }>('/admin/top10-config');
    },

    async saveTop10Config(payload: {
      top10AutoRotate24h?: boolean;
      top10Ids?: string[];
      top10PositionIndex?: number;
    }) {
      return request<{
        success: boolean;
        top10AutoRotate24h: boolean;
        top10LastRotatedAt: string | null;
        top10Ids: string[];
        top10PositionIndex: number;
        configRevision?: string;
      }>('/admin/top10-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },

    async reshuffleTop10(top10AutoRotate24h?: boolean) {
      return request<{
        success: boolean;
        top10AutoRotate24h: boolean;
        top10LastRotatedAt: string | null;
        top10Ids: string[];
        top10PositionIndex: number;
        configRevision?: string;
        curation?: any;
      }>('/admin/top10/reshuffle', {
        method: 'POST',
        body: JSON.stringify({ top10AutoRotate24h }),
      });
    },

    async getEnrichmentStatus() {
      return request<{
        success: boolean;
        status: {
          totalTitles: number;
          checkedCount: number;
          enrichedCount: number;
          failedCount: number;
          remainingCount: number;
          running: boolean;
          lastCheckedAt: string | null;
          lastTitle: string | null;
          lastStatus: string | null;
        };
      }>('/admin/enrichment-status');
    },

    async resetEnrichmentChecklist() {
      return request<{ success: boolean; message: string; status: any }>('/admin/enrichment-reset', {
        method: 'POST',
      });
    },

    async runEnrichmentTick() {
      return request<{ success: boolean; result: any; status: any }>('/admin/enrichment-tick', {
        method: 'POST',
      });
    },

    async getTmdbDirectory(params?: { search?: string; type?: 'MOVIE' | 'SERIES'; filter?: 'ALL' | 'MISSING_TMDB' }) {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.type) qs.set('type', params.type);
      if (params?.filter) qs.set('filter', params.filter);
      const q = qs.toString() ? `?${qs.toString()}` : '';
      return request<{
        count: number;
        items: Array<{
          id: string;
          title: string;
          slug: string;
          type: 'MOVIE' | 'SERIES';
          mediaType: 'movie' | 'tv';
          tmdbId: string | null;
          releaseYear: number;
          language: string;
          duration: string | null;
          status: string;
          seasonCount: number;
          episodeCount: number;
        }>;
      }>(`/admin/tmdb-directory${q}`);
    },

    async expandCatalog(targetTotal = 2080) {
      return request<{
        success: boolean;
        beforeCount: number;
        afterCount: number;
        addedCount: number;
        backfilledExistingTmdb: number;
        moviesTotal: number;
        seriesTotal: number;
      }>('/admin/expand-catalog', {
        method: 'POST',
        body: JSON.stringify({ targetTotal }),
      });
    },

    async syncTmdbMetadata(options?: { onlyIncomplete?: boolean; limit?: number }) {
      return request<{
        success: boolean;
        totalChecked: number;
        tmdbIdsBackfilled: number;
        moviesUpdated: number;
        seriesUpdated: number;
        seasonsSynced: number;
        episodesSynced: number;
        staleEpisodesRemoved: number;
      }>('/admin/sync-tmdb-metadata', {
        method: 'POST',
        body: JSON.stringify(options || {}),
      });
    },

    async getUsers() {
      return request<{ count: number; users: any[] }>('/admin/users');
    },

    async deleteUsers(userIds: string[]) {
      return request<{ success: boolean; deletedCount: number; message: string }>('/admin/users', {
        method: 'DELETE',
        body: JSON.stringify({ userIds })
      });
    },


    async updateUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED') {
      return request<{ success: boolean; message: string }>(`/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async getUserPurchases(userId: string) {
      return request<{ count: number; purchases: any[] }>(`/admin/users/${userId}/purchases`);
    },

    async getUserTransactions(userId: string) {
      return request<{ count: number; transactions: any[] }>(`/admin/users/${userId}/transactions`);
    },

    async getUserDetails(userId: string) {
      return request<{ success: boolean; user: any }>(`/admin/users/${userId}`);
    },

    async resetUserPassword(userId: string, newPassword: string) {
      return request<{ success: boolean; message: string }>(`/admin/users/${userId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword })
      });
    },

    async getPurchases(limit = 100, offset = 0) {
      return request<{ count: number; purchases: any[] }>(`/admin/purchases?limit=${limit}&offset=${offset}`);
    },

    async getTransactions(limit = 100) {
      return request<{ count: number; transactions: any[] }>(`/admin/transactions?limit=${limit}`);
    },

    async uploadFile(
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{
      success: boolean;
      url: string;
      filename: string;
      mimeType: string;
      size: number;
      provider?: string;
      playbackUrl?: string;
      embedUrl?: string;
    }> {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const url = `${API_BASE_URL}/admin/upload`;

        xhr.open('POST', url, true);
        xhr.timeout = 10 * 60 * 1000; // 10 minutes timeout for large video uploads

        const token = adminTokenStorage.get() || tokenStorage.get();
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }

        if (xhr.upload && onProgress) {
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
              const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
              onProgress(percent);
            }
          };
        }

        xhr.onload = () => {
          let data: any = {};
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            data = {
              error: {
                message: xhr.status === 413
                  ? 'Video file size exceeds the allowed limit (1GB). Please select a compressed file.'
                  : `Server responded with status ${xhr.status}.`
              }
            };
          }

          if (xhr.status >= 200 && xhr.status < 300) {
            // Return the raw relative path or streaming URL as returned by the server.
            resolve({
              ...data,
              url: data.url || data.playbackUrl || ''
            });
          } else {
            const errMsg = data?.error?.message || `Upload failed with status ${xhr.status}.`;
            reject(new Error(errMsg));
          }
        };

        xhr.onerror = () => {
          reject(new Error('Network error during upload. Please verify your connection to the server.'));
        };

        xhr.ontimeout = () => {
          reject(new Error('Upload timed out. The file may be too large for your connection speed.'));
        };

        const formData = new FormData();
        formData.append('file', file, file.name);
        xhr.send(formData);
      });
    },

    async createContent(contentData: any) {
      return request<{ success: boolean; contentId: string }>('/admin/content', {
        method: 'POST',
        body: JSON.stringify(contentData)
      });
    },

    async updateContent(id: string, contentData: any) {
      return request<{ success: boolean; message: string }>(`/admin/content/${id}`, {
        method: 'PUT',
        body: JSON.stringify(contentData)
      });
    },

    async deleteContent(id: string) {
      return request<{ success: boolean; message: string }>(`/admin/content/${id}`, {
        method: 'DELETE'
      });
    },

    async updatePrice(contentId: string, priceRupees: number, customPriceRupees?: number | null) {
      return request<{ success: boolean }>(`/admin/content/${contentId}/price`, {
        method: 'PATCH',
        body: JSON.stringify({ priceRupees, customPriceRupees })
      });
    },

    async updateStatus(contentId: string, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') {
      return request<{ success: boolean }>(`/admin/content/${contentId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async setTrending(contentId: string, position: number | null) {
      return request<{ success: boolean; message: string }>(`/admin/content/${contentId}/trending`, {
        method: 'PATCH',
        body: JSON.stringify({ position })
      });
    },

    async attachMedia(mediaData: {
      contentId?: string;
      episodeId?: string;
      mediaType: 'MAIN' | 'TRAILER';
      sourceType?: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
      url: string;
      mimeType?: string;
      duration?: string;
      thumbnail?: string;
    }) {
      return request<{ success: boolean; media: any }>('/admin/media', {
        method: 'POST',
        body: JSON.stringify(mediaData)
      });
    },

    async getContentMedia(contentId: string) {
      return request<{ count: number; media: any[] }>(`/admin/content/${contentId}/media`);
    },

    async getEpisodeMedia(episodeId: string) {
      return request<{ count: number; media: any[] }>(`/admin/episodes/${episodeId}/media`);
    },

    async deleteMedia(mediaId: string) {
      return request<{ success: boolean; message: string }>(`/admin/media/${mediaId}`, {
        method: 'DELETE'
      });
    },

    async getGenres() {
      return request<{ count: number; genres: Array<{ id: string; name: string; slug: string; contentCount: number }> }>('/admin/genres');
    },

    async createGenre(name: string, slug?: string) {
      return request<{ success: boolean; genreId: string }>('/admin/genres', {
        method: 'POST',
        body: JSON.stringify({ name, slug })
      });
    },

    async updateGenre(id: string, name: string, slug?: string) {
      return request<{ success: boolean; message: string }>(`/admin/genres/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, slug })
      });
    },

    async deleteGenre(id: string) {
      return request<{ success: boolean; message: string }>(`/admin/genres/${id}`, {
        method: 'DELETE'
      });
    },

    // Bulk Importer & Smart Batch Enricher Suite
    async getBulkImporterMeta() {
      return request<{
        success: boolean;
        supportedGenres: string[];
        jobs: Record<'year_import' | 'smart_enrich' | 'imdb_top', any>;
      }>('/admin/bulk-importer/meta');
    },

    async getBulkImporterJobs() {
      return request<{
        success: boolean;
        jobs: Record<'year_import' | 'smart_enrich' | 'imdb_top', any>;
      }>('/admin/bulk-importer/jobs');
    },

    async stopBulkImporterJob(kind: 'year_import' | 'smart_enrich' | 'imdb_top') {
      return request<{ success: boolean; status: any }>(`/admin/bulk-importer/jobs/${kind}/stop`, {
        method: 'POST',
      });
    },

    async previewYearRange(payload: {
      type: 'MOVIE' | 'SERIES' | 'BOTH';
      years?: number[];
      timeRangePreset?: '1Y' | '3Y' | '5Y' | 'CUSTOM';
      language?: string;
      minRating?: number;
      minVotes?: number;
      excludeSerials?: boolean;
      maxPagesPerType?: number;
    }) {
      return request<{
        success: boolean;
        items: Array<{
          tmdbId: string;
          type: 'MOVIE' | 'SERIES';
          title: string;
          year: number;
          posterUrl: string;
          backdropUrl: string;
          rating: number;
          voteCount: number;
          language: string;
          originalLanguage: string;
          genres: string[];
          alreadyInDb: boolean;
          existingContentId?: string;
        }>;
        totalMatched: number;
        newCount: number;
        existingCount: number;
        yearWindow: { minYear: number; maxYear: number; explicitYears: number[] };
      }>('/admin/bulk-importer/year-preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async startYearImport(items: Array<{ tmdbId: string; type: 'MOVIE' | 'SERIES' }>) {
      return request<{ success: boolean; jobId: string; status: any }>('/admin/bulk-importer/year-import', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
    },

    async startSmartBatchEnricher(payload: {
      type: 'MOVIE' | 'SERIES' | 'BOTH';
      targetCount: number;
      genres: string[];
      excludeSerials?: boolean;
    }) {
      return request<{ success: boolean; jobId: string; status: any }>('/admin/enrich-batch/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async getSmartBatchEnricherStatus() {
      return request<{ success: boolean; status: any }>('/admin/enrich-batch/status');
    },

    async stopSmartBatchEnricher() {
      return request<{ success: boolean; status: any }>('/admin/enrich-batch/stop', {
        method: 'POST',
      });
    },

    async previewImdbTop(payload: { type: 'MOVIE' | 'SERIES' | 'BOTH'; tier: 100 | 200 | 500 }) {
      return request<{
        success: boolean;
        items: Array<{
          tmdbId: string;
          type: 'MOVIE' | 'SERIES';
          title: string;
          year: number;
          posterUrl: string;
          rating: number;
          voteCount: number;
          language: string;
          genres: string[];
          alreadyInDb: boolean;
        }>;
        totalMatched: number;
        newCount: number;
        existingCount: number;
        tier: number;
      }>('/admin/bulk-importer/imdb-top/preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async startImdbTopImport(payload: { type: 'MOVIE' | 'SERIES' | 'BOTH'; tier: 100 | 200 | 500 }) {
      return request<{ success: boolean; jobId: string; status: any }>('/admin/bulk-importer/imdb-top/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async getSettings() {
      return request<{ success: boolean; settings: Record<string, string> }>('/admin/settings');
    },

    async updateSettings(settings: Record<string, string>) {
      return request<{ success: boolean; message: string; settings: Record<string, string> }>('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings })
      });
    },

    async getHero(): Promise<ContentItem | null> {
      try {
        const data = await request<{ success: boolean; hero: any | null }>('/admin/hero');
        return data.hero ? adaptDbContentToFrontend(data.hero) : null;
      } catch {
        return null;
      }
    },

    async setHero(contentId: string | null): Promise<{ success: boolean; message: string; hero: ContentItem | null }> {
      const data = await request<{ success: boolean; message: string; hero: any | null }>('/admin/hero', {
        method: 'PUT',
        body: JSON.stringify({ contentId })
      });
      return {
        success: data.success,
        message: data.message,
        hero: data.hero ? adaptDbContentToFrontend(data.hero) : null
      };
    },

    async rotateHeroNow(mode?: 'imdb_top_100' | 'random', heroAutoRotate24h?: boolean): Promise<{
      success: boolean;
      message: string;
      hero: ContentItem | null;
      curation: any;
    }> {
      const data = await request<{ success: boolean; message: string; hero: any | null; curation: any }>(
        '/admin/hero/rotate-now',
        {
          method: 'POST',
          body: JSON.stringify({ mode, heroAutoRotate24h }),
        }
      );
      return {
        success: data.success,
        message: data.message,
        hero: data.hero ? adaptDbContentToFrontend(data.hero) : null,
        curation: data.curation,
      };
    },

    async getSpotlight(): Promise<ContentItem | null> {
      try {
        const data = await request<{ success: boolean; spotlight: any | null }>('/admin/spotlight');
        return data.spotlight ? adaptDbContentToFrontend(data.spotlight) : null;
      } catch {
        return null;
      }
    },

    async getSpotlights(): Promise<ContentItem[]> {
      try {
        const data = await request<{ success: boolean; spotlights: any[]; slots?: any[] }>('/admin/spotlights');
        return (data.spotlights || []).map(adaptDbContentToFrontend);
      } catch {
        return [];
      }
    },

    async getSpotlightSlots(): Promise<{
      spotlights: ContentItem[];
      slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
      imdbTop200Config: {
        spotlightImdbTop200Auto: boolean;
        spotlightRotationIstDate: string | null;
        spotlightLastRotatedAt: string | null;
        spotlightHistoryIds?: string[];
      };
    }> {
      try {
        const data = await request<{
          success: boolean;
          spotlights: any[];
          slots?: any[];
          imdbTop200Config?: {
            spotlightImdbTop200Auto: boolean;
            spotlightRotationIstDate: string | null;
            spotlightLastRotatedAt: string | null;
            spotlightHistoryIds?: string[];
          };
        }>('/admin/spotlights');
        return {
          spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
          slots: Array.isArray(data.slots) ? data.slots : [],
          imdbTop200Config: data.imdbTop200Config || {
            spotlightImdbTop200Auto: false,
            spotlightRotationIstDate: null,
            spotlightLastRotatedAt: null,
            spotlightHistoryIds: [],
          },
        };
      } catch {
        return {
          spotlights: [],
          slots: [],
          imdbTop200Config: {
            spotlightImdbTop200Auto: false,
            spotlightRotationIstDate: null,
            spotlightLastRotatedAt: null,
            spotlightHistoryIds: [],
          },
        };
      }
    },

    async updateSpotlightSlotAutoRotate(slotIndex: number, autoRotate24h: boolean) {
      const data = await request<{
        success: boolean;
        message: string;
        spotlights: any[];
        slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
        imdbTop200Config?: {
          spotlightImdbTop200Auto: boolean;
          spotlightRotationIstDate: string | null;
          spotlightLastRotatedAt: string | null;
          spotlightHistoryIds?: string[];
        };
      }>(`/admin/spotlights/${slotIndex}/auto-rotate`, {
        method: 'PATCH',
        body: JSON.stringify({ autoRotate24h }),
      });
      return {
        ...data,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
      };
    },

    async rotateSpotlightSlotNow(slotIndex: number) {
      const data = await request<{
        success: boolean;
        message: string;
        spotlights: any[];
        slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
        imdbTop200Config?: {
          spotlightImdbTop200Auto: boolean;
          spotlightRotationIstDate: string | null;
          spotlightLastRotatedAt: string | null;
          spotlightHistoryIds?: string[];
        };
      }>(`/admin/spotlights/${slotIndex}/rotate-now`, {
        method: 'POST',
      });
      return {
        ...data,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
      };
    },

    async setSpotlightImdbAuto(enabled: boolean) {
      const data = await request<{
        success: boolean;
        message: string;
        imdbTop200Config: {
          spotlightImdbTop200Auto: boolean;
          spotlightRotationIstDate: string | null;
          spotlightLastRotatedAt: string | null;
          spotlightHistoryIds?: string[];
        };
        spotlights: any[];
        slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
      }>('/admin/spotlights/imdb-auto', {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      return {
        ...data,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
      };
    },

    async shuffleAutoSpotlightsNow() {
      const data = await request<{
        success: boolean;
        rotatedCount: number;
        message: string;
        imdbTop200Config: {
          spotlightImdbTop200Auto: boolean;
          spotlightRotationIstDate: string | null;
          spotlightLastRotatedAt: string | null;
          spotlightHistoryIds?: string[];
        };
        spotlights: any[];
        slots: Array<{ contentId: string; autoRotate24h: boolean; lastRotatedAt: string | null }>;
      }>('/admin/spotlights/shuffle-now', {
        method: 'POST',
      });
      return {
        ...data,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend),
      };
    },

    async setSpotlight(contentId: string | null): Promise<{ success: boolean; message: string; spotlight: ContentItem | null }> {
      const data = await request<{ success: boolean; message: string; spotlight: any | null }>('/admin/spotlight', {
        method: 'PUT',
        body: JSON.stringify({ contentId })
      });
      return {
        success: data.success,
        message: data.message,
        spotlight: data.spotlight ? adaptDbContentToFrontend(data.spotlight) : null
      };
    },

    async setSpotlights(contentIds: string[]): Promise<{ success: boolean; message: string; spotlights: ContentItem[] }> {
      const data = await request<{ success: boolean; message: string; spotlights: any[] }>('/admin/spotlights', {
        method: 'PUT',
        body: JSON.stringify({ contentIds })
      });
      return {
        success: data.success,
        message: data.message,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend)
      };
    },

    async addSpotlight(contentId: string): Promise<{ success: boolean; message: string; spotlights: ContentItem[] }> {
      const data = await request<{ success: boolean; message: string; spotlights: any[] }>('/admin/spotlights/add', {
        method: 'POST',
        body: JSON.stringify({ contentId })
      });
      return {
        success: data.success,
        message: data.message,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend)
      };
    },

    async removeSpotlight(contentId: string): Promise<{ success: boolean; message: string; spotlights: ContentItem[] }> {
      const data = await request<{ success: boolean; message: string; spotlights: any[] }>(`/admin/spotlights/${encodeURIComponent(contentId)}`, {
        method: 'DELETE'
      });
      return {
        success: data.success,
        message: data.message,
        spotlights: (data.spotlights || []).map(adaptDbContentToFrontend)
      };
    },

    async getAdsConfig(): Promise<{
      enabled: boolean;
      type: 'IMAGE' | 'VIDEO';
      mediaUrl: string;
      durationSeconds: number;
      skipEnabled: boolean;
      skipAfterSeconds: number;
      replayAdOnReopen: boolean;
      title: string;
      clickUrl: string;
    }> {
      const data = await request<{ success: boolean; ads: any }>('/admin/ads');
      return {
        ...data.ads,
        replayAdOnReopen: data?.ads?.replayAdOnReopen !== false,
      };
    },

    async updateAdsConfig(payload: {
      enabled?: boolean;
      type?: 'IMAGE' | 'VIDEO';
      mediaUrl?: string;
      durationSeconds?: number;
      skipEnabled?: boolean;
      skipAfterSeconds?: number;
      replayAdOnReopen?: boolean;
      title?: string;
      clickUrl?: string;
    }) {
      const data = await request<{ success: boolean; message: string; ads: any }>('/admin/ads', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      return data;
    },

    async getAdMediaLibrary(type?: 'IMAGE' | 'VIDEO') {
      const qs = type ? `?type=${type}` : '';
      const data = await request<{ success: boolean; items: any[] }>(`/admin/ads/library${qs}`);
      return data.items || [];
    },

    async uploadAdMedia(files: FileList | File[], type: 'IMAGE' | 'VIDEO' = 'IMAGE') {
      const formData = new FormData();
      const fileArray = Array.from(files);
      for (const f of fileArray) {
        formData.append('files', f, f.name);
      }
      return new Promise<{ success: boolean; message: string; added: any[]; library: any[] }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_BASE_URL}/admin/ads/library/upload?type=${type}`, true);
        xhr.timeout = 10 * 60 * 1000;
        const token = adminTokenStorage.get() || tokenStorage.get();
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.onload = () => {
          let data: any = {};
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            data = { error: { message: `Server error ${xhr.status}` } };
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(new Error(data?.error?.message || `Upload failed with status ${xhr.status}.`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error uploading advertisement media.'));
        xhr.ontimeout = () => reject(new Error('Upload timed out.'));
        xhr.send(formData);
      });
    },

    async deleteAdMedia(id: string) {
      return request<{ success: boolean; message: string; library: any[] }>(`/admin/ads/library/${id}`, {
        method: 'DELETE'
      });
    },

    async resetFinancialAnalytics() {
      return request<{ success: boolean; resetAt: string; message: string }>('/admin/reset-financial-analytics', {
        method: 'POST'
      });
    },

    async resetCompleteFinancials(confirmation: string) {
      return request<{ success: boolean; resetAt: string; message: string }>('/admin/reset-financials', {
        method: 'POST',
        body: JSON.stringify({ confirmation })
      });
    },

    async createSeason(contentId: string, seasonNumber: number, title: string) {
      return request<{ success: boolean; seasonId: string }>(`/admin/content/${contentId}/seasons`, {
        method: 'POST',
        body: JSON.stringify({ seasonNumber, title })
      });
    },

    async updateSeason(seasonId: string, title: string, seasonNumber?: number) {
      return request<{ success: boolean }>(`/admin/seasons/${seasonId}`, {
        method: 'PUT',
        body: JSON.stringify({ title, seasonNumber })
      });
    },

    async deleteSeason(seasonId: string) {
      return request<{ success: boolean }>(`/admin/seasons/${seasonId}`, {
        method: 'DELETE'
      });
    },

    async createEpisode(seasonId: string, episodeData: any) {
      return request<{ success: boolean; episodeId: string }>(`/admin/seasons/${seasonId}/episodes`, {
        method: 'POST',
        body: JSON.stringify(episodeData)
      });
    },

    async updateEpisode(episodeId: string, episodeData: any) {
      return request<{ success: boolean }>(`/admin/episodes/${episodeId}`, {
        method: 'PUT',
        body: JSON.stringify(episodeData)
      });
    },

    async deleteEpisode(episodeId: string) {
      return request<{ success: boolean }>(`/admin/episodes/${episodeId}`, {
        method: 'DELETE'
      });
    },

    // ------------------------------------------------------------------------
    // QUICK ADD & AUTO IMPORT
    // ------------------------------------------------------------------------
    async searchMetadata(query: string, year?: number, type: 'MOVIE' | 'SERIES' = 'MOVIE') {
      const params = new URLSearchParams({ query, type });
      if (year) params.append('year', String(year));
      return request<{
        success: boolean;
        count: number;
        results: Array<{
          providerId: string;
          title: string;
          year: number;
          type: 'MOVIE' | 'SERIES';
          poster: string;
          backdrop?: string;
          rating?: number;
          overview?: string;
          alreadyInFlopshow: boolean;
          existingContentId?: string;
        }>;
      }>(`/admin/auto-import/search?${params.toString()}`);
    },

    async getMetadataDetails(providerId: string, type: 'MOVIE' | 'SERIES') {
      const params = new URLSearchParams({ providerId, type });
      return request<{
        success: boolean;
        details: {
          providerId: string;
          title: string;
          slug: string;
          type: 'MOVIE' | 'SERIES';
          releaseYear: number;
          description: string;
          tagline: string;
          about?: string;
          poster: string;
          backdrop: string;
          trailerUrl: string;
          language: string;
          genres: string[];
          runtime: string;
          rating: number;
          director: string;
          cast: string[];
          ageRating: string;
          suggestedPriceRupees: number;
          status: 'DRAFT';
          featured: boolean;
          trending: boolean;
          alreadyExists: boolean;
          existingContentId?: string;
          seasons?: Array<{
            seasonNumber: number;
            title: string;
            episodes: Array<{
              episodeNumber: number;
              title: string;
              description: string;
              thumbnail: string;
              duration: string;
              durationSeconds: number;
            }>;
          }>;
        };
      }>(`/admin/auto-import/details?${params.toString()}`);
    },

    async importContent(payload: any) {
      return request<{
        success: boolean;
        message: string;
        result: {
          success: boolean;
          contentId: string;
          title: string;
          type: 'MOVIE' | 'SERIES';
          seasonsCount: number;
          episodesCount: number;
        };
      }>('/admin/auto-import/import', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    // ------------------------------------------------------------------------
    // AUTOMATED METADATA INGESTION ENGINE
    // ------------------------------------------------------------------------
    async triggerIngestion(filters?: any): Promise<{ success: boolean; result: any; message?: string }> {
      return request<{ success: boolean; result: any; message?: string }>('/admin/ingest-now', {
        method: 'POST',
        body: JSON.stringify({ filters: filters || {} })
      });
    },

    async getIngestionStatus(): Promise<{ success: boolean; status: any; scheduler?: any }> {
      return request<{ success: boolean; status: any; scheduler?: any }>('/admin/ingestion-status');
    },

    async toggleIngestionCron(enabled?: boolean): Promise<{ success: boolean; enabled?: boolean; message?: string }> {
      return request<{ success: boolean; enabled?: boolean; message?: string }>('/admin/ingestion-cron-toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled })
      });
    },

    ingestion: {
      async trigger(filters?: any) {
        return request<{ success: boolean; result: any; message?: string }>('/admin/ingest-now', {
          method: 'POST',
          body: JSON.stringify({ filters: filters || {} })
        });
      },
      async getStatus() {
        return request<{ success: boolean; status: any; scheduler?: any }>('/admin/ingestion-status');
      },
      async toggleCron(enabled?: boolean) {
        return request<{ success: boolean; enabled?: boolean; message?: string }>('/admin/ingestion-cron-toggle', {
          method: 'POST',
          body: JSON.stringify({ enabled })
        });
      }
    },

    subAdmins: {
      async list() {
        return request<{
          count: number;
          admins: Array<{
            id: string;
            name: string;
            email: string;
            role: string;
            status: 'ACTIVE' | 'SUSPENDED';
            is_super_admin: boolean;
            permissions: string[];
            last_login_at: string | null;
            created_at: string;
            updated_at: string;
          }>;
        }>('/admin/sub-admins');
      },

      async create(data: { name: string; email: string; password?: string; permissions: string[] }) {
        return request<{
          success: boolean;
          message: string;
          admin: {
            id: string;
            name: string;
            email: string;
            role: string;
            status: string;
            is_super_admin: boolean;
            permissions: string[];
            created_at: string;
          };
        }>('/admin/sub-admins', {
          method: 'POST',
          body: JSON.stringify(data)
        });
      },

      async update(id: string, data: { name?: string; password?: string; permissions?: string[]; status?: 'ACTIVE' | 'SUSPENDED' }) {
        return request<{
          success: boolean;
          message: string;
          admin: any;
        }>(`/admin/sub-admins/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data)
        });
      },

      async setStatus(id: string, status: 'ACTIVE' | 'SUSPENDED') {
        return request<{
          success: boolean;
          message: string;
          status: 'ACTIVE' | 'SUSPENDED';
        }>(`/admin/sub-admins/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status })
        });
      },

      async delete(id: string) {
        return request<{
          success: boolean;
          message: string;
        }>(`/admin/sub-admins/${id}`, {
          method: 'DELETE'
        });
      },

      async bulkDelete(ids: string[]) {
        return request<{
          success: boolean;
          message: string;
          deletedCount: number;
        }>('/admin/sub-admins/bulk', {
          method: 'DELETE',
          body: JSON.stringify({ ids })
        });
      }
    },

    security: {
      async updateCredentials(data: { currentPassword?: string; newPassword?: string; email?: string }) {
        return request<{
          success: boolean;
          message: string;
          admin?: any;
        }>('/admin/security/credentials', {
          method: 'PUT',
          body: JSON.stringify(data)
        });
      }
    },

    telegram: {
      async getPublicConfig() {
      return request<{
        success: boolean;
        config: {
          strategy: SourceStrategy;
          providers: ProviderConfig[];
        };
      }>('/sources/public-config');
    },

    async getConfig() {
        return request<{
          success: boolean;
          connected: boolean;
          disabled: boolean;
          source: 'database' | 'env' | 'disabled' | 'none';
          maskedToken: string;
          chatId: string;
          webhookUrl: string;
          telegramWebhookInfo: any;
        }>('/admin/telegram/config');
      },

      async saveConfig(data: { botToken?: string; chatId: string; publicBaseUrl?: string }) {
        return request<{
          ok: boolean;
          success: boolean;
          message: string;
          connected: boolean;
          disabled: boolean;
          source: 'database' | 'env' | 'disabled' | 'none';
          maskedToken: string;
          chatId: string;
          webhookUrl: string;
          telegramWebhookInfo: any;
        }>('/admin/telegram/config', {
          method: 'POST',
          body: JSON.stringify(data)
        });
      },

      async sendTest() {
        return request<{
          ok: boolean;
          success: boolean;
          message?: string;
          messageId?: number;
          error?: string;
        }>('/admin/telegram/test', {
          method: 'POST'
        });
      },

      async disconnect() {
        return request<{
          ok: boolean;
          success: boolean;
          message: string;
          connected: boolean;
          disabled: boolean;
          source: 'database' | 'env' | 'disabled' | 'none';
          maskedToken: string;
          chatId: string;
          webhookUrl: string;
          telegramWebhookInfo: any;
        }>('/admin/telegram/config', {
          method: 'DELETE'
        });
      }
    },

    async getPlansManager() {
      return request<{ success: boolean; plans: ManagedPlanItem[] }>('/admin/plans-manager');
    },

    async updatePlansManager(plans: ManagedPlanItem[]) {
      return request<{ success: boolean; message: string; plans: ManagedPlanItem[] }>('/admin/plans-manager', {
        method: 'PUT',
        body: JSON.stringify({ plans }),
      });
    },

    async getFreeEpisodes() {
      return request<{ success: boolean; config: FreeEpisodesConfig }>('/admin/free-episodes');
    },

    async updateFreeEpisodes(config: FreeEpisodesConfig) {
      return request<{ success: boolean; message: string; config: FreeEpisodesConfig }>('/admin/free-episodes', {
        method: 'PUT',
        body: JSON.stringify({ config }),
      });
    },

    async getDetailsLayout() {
      return request<{ success: boolean; layout: DetailsLayoutBlock[] }>('/admin/details-layout');
    },

    async updateDetailsLayout(layout: DetailsLayoutBlock[]) {
      return request<{ success: boolean; message: string; layout: DetailsLayoutBlock[] }>('/admin/details-layout', {
        method: 'PUT',
        body: JSON.stringify({ layout }),
      });
    },

    async getBottomNav() {
      return request<{ success: boolean; items: BottomNavItemConfig[] }>('/admin/bottom-nav');
    },

    async updateBottomNav(items: BottomNavItemConfig[]) {
      return request<{ success: boolean; message: string; items: BottomNavItemConfig[] }>('/admin/bottom-nav', {
        method: 'PUT',
        body: JSON.stringify({ items }),
      });
    },

    async getSplashBanner() {
      return request<{ success: boolean; config: StartupSplashConfig }>('/admin/splash-banner');
    },

    async updateSplashBanner(config: StartupSplashConfig) {
      return request<{ success: boolean; message: string; config: StartupSplashConfig }>('/admin/splash-banner', {
        method: 'PUT',
        body: JSON.stringify({ config }),
      });
    },

    async getAppIcon() {
      return request<{ success: boolean; iconUrl: string }>('/admin/app-icon');
    },

    async updateAppIcon(iconUrl: string) {
      return request<{ success: boolean; message: string; iconUrl: string }>('/admin/app-icon', {
        method: 'PUT',
        body: JSON.stringify({ iconUrl }),
      });
    },

    async uploadAppIcon(file: File) {
      const formData = new FormData();
      formData.append('file', file);
      return request<{ success: boolean; message: string; iconUrl: string; url: string }>('/admin/app-icon/upload', {
        method: 'POST',
        body: formData,
      });
    },

    async getRewardsAnalytics() {
      return request<{
        success: boolean;
        summary: {
          totalDownloads: number;
          apkPassesGranted: number;
          socialPassesGranted: number;
          blockedIpLimit: number;
        };
        rules: UnifiedRewardRulesV2Dto;
        downloadAndApkRecords: Array<{
          id: string;
          recordType: 'app_install' | 'download';
          userId: string | null;
          userName: string | null;
          userEmail: string | null;
          userPhone: string | null;
          ipAddress: string;
          userAgent: string;
          downloadCount: number;
          rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
          rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
          planId: string | null;
          rewardLabel: string | null;
          durationValue: number | null;
          durationUnit: 'hours' | 'days' | 'months' | 'years' | null;
          hasActivePlan: boolean;
          createdAt: string;
          expiresAt: string | null;
        }>;
        socialClaimRecords: Array<{
          id: string;
          recordType: 'social_claim';
          userId: string | null;
          userName: string | null;
          userEmail: string | null;
          userPhone: string | null;
          platform: 'instagram' | 'youtube' | 'telegram' | 'facebook';
          platformLabel: string;
          handleOrId: string;
          ipAddress: string;
          rewardStatus: 'granted' | 'revoked';
          rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
          planId: string;
          rewardLabel: string;
          durationValue: number;
          durationUnit: 'hours' | 'days' | 'months' | 'years';
          hasActivePlan: boolean;
          createdAt: string;
          expiresAt: string | null;
        }>;
      }>('/admin/rewards');
    },

    async updateRewardRules(rules: UnifiedRewardRulesV2Dto) {
      return request<{ success: boolean; message: string; rules: UnifiedRewardRulesV2Dto }>('/admin/rewards/rules', {
        method: 'PUT',
        body: JSON.stringify({ rules }),
      });
    },

    async manualGrantReward(params: {
      userIdentifier: string;
      rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
      planId: string;
      durationValue: number;
      durationUnit: 'hours' | 'days' | 'months' | 'years';
      contentId?: string;
      note?: string;
    }) {
      return request<{ success: boolean; message: string; granted: any }>('/admin/rewards/manual-grant', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    async editUserRewardPlan(params: {
      recordType?: 'app_install' | 'social_claim' | 'download';
      recordId?: string;
      userId: string;
      rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
      planId: string;
      durationValue: number;
      durationUnit: 'hours' | 'days' | 'months' | 'years';
      contentId?: string;
    }) {
      return request<{ success: boolean; message: string; edited: any }>('/admin/rewards/edit-plan', {
        method: 'PUT',
        body: JSON.stringify(params),
      });
    },

    async revokeReward(params: { recordType?: 'app_install' | 'social_claim' | 'download'; recordId?: string; userId: string }) {
      return request<{ success: boolean; message: string; revokedPassesCount: number }>('/admin/rewards/revoke', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    async getOtpSettings() {
      return request<{
        success: boolean;
        config: {
          smsEnabled: boolean;
          smsProvider: '2factor' | 'msg91' | 'custom_http';
          smsSenderId: string;
          smsTemplateId: string;
          smsCustomUrlTemplate: string;
          smsApiKeyMasked: string;
          hasSmsApiKey: boolean;
          emailEnabled: boolean;
          emailProvider: 'resend' | 'brevo' | 'sendgrid' | 'custom_http';
          emailFromAddress: string;
          emailFromName: string;
          emailCustomWebhookUrl: string;
          emailApiKeyMasked: string;
          hasEmailApiKey: boolean;
          otpExpiryMinutes: number;
        };
      }>('/admin/otp-settings');
    },

    async updateOtpSettings(config: Record<string, unknown>) {
      return request<{ success: boolean; message: string; config: any }>('/admin/otp-settings', {
        method: 'PUT',
        body: JSON.stringify({ config }),
      });
    },

    async sendTestOtp(channel: 'sms' | 'email', target: string) {
      return request<{ success: boolean; message: string }>('/admin/otp-settings/test', {
        method: 'POST',
        body: JSON.stringify({ channel, target }),
      });
    },

    async getUpgradeOffer() {
      return request<{ success: boolean; config: UpgradeOfferConfig }>('/admin/upgrade-offer');
    },

    async updateUpgradeOffer(config: UpgradeOfferConfig) {
      return request<{ success: boolean; message: string; config: UpgradeOfferConfig }>('/admin/upgrade-offer', {
        method: 'PUT',
        body: JSON.stringify({ config }),
      });
    },

    contentRequests: {
      async list(status?: 'ALL' | 'pending' | 'added' | 'rejected') {
        const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
        return request<{
          success: boolean;
          requests: Array<{
            id: string;
            user_id: string;
            user_name?: string | null;
            user_email?: string | null;
            user_phone?: string | null;
            title: string;
            type: 'MOVIE' | 'SERIES';
            language: string;
            year_or_note?: string | null;
            status: 'pending' | 'added' | 'rejected';
            admin_note?: string | null;
            created_at: string;
            updated_at: string;
          }>;
          counts: { total: number; pending: number; added: number; rejected: number };
        }>(`/admin/requests${qs}`);
      },

      async updateStatus(id: string, status: 'pending' | 'added' | 'rejected', adminNote?: string) {
        return request<{
          success: boolean;
          message: string;
          request: any;
        }>(`/admin/requests/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, adminNote }),
        });
      },
    }
  },

  // --------------------------------------------------------------------------
  // UNIFIED APP DOWNLOAD TRACKING & SOCIAL REWARDS
  // --------------------------------------------------------------------------
  app: {
    async trackDownload(_source?: string): Promise<void> {
      try {
        await request<{ success: boolean }>('/app/track-download', {
          method: 'POST',
          body: JSON.stringify({ source: 'unified' }),
        });
      } catch {
        // Non-blocking attribution telemetry
      }
    },
  },

  rewards: {
    async getSocialStatus() {
      return request<{
        success: boolean;
        rules: UnifiedRewardRulesV2Dto;
        popupConfig?: RewardPopupConfig;
        appInstallTask?: {
          enabled: boolean;
          label: string;
          rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
          planId: string;
          rewardLabel: string;
          validityDisplay: string;
          completed: boolean;
          status: string | null;
          grantedAt: string | null;
          expiresAt: string | null;
          downloadCount: number;
        };
        availableCredits: Array<{
          id: string;
          sourceType: string;
          durationValue: number;
          durationUnit: 'hours' | 'days' | 'months' | 'years';
          expiresAt: string | null;
          createdAt: string;
        }>;
        platforms: Array<{
          platform: 'instagram' | 'youtube' | 'telegram' | 'facebook';
          label: string;
          enabled: boolean;
          rewardType: 'watch_pass' | 'vip_plan' | 'single_title';
          planId: string;
          passType: string;
          durationValue: number;
          durationUnit: 'hours' | 'days' | 'months' | 'years';
          rewardLabel: string;
          validityDisplay: string;
          actionUrl: string;
          claimed: boolean;
          claimStatus: string | null;
          handleOrId: string | null;
          claimedAt: string | null;
          expiresAt: string | null;
        }>;
      }>('/rewards/social-status');
    },

    async claimSocial(platform: 'instagram' | 'youtube' | 'telegram' | 'facebook', handleOrId: string) {
      return request<{
        success: boolean;
        granted: boolean;
        rewardType: string;
        planId: string;
        passType: string;
        rewardLabel: string;
        validityDisplay: string;
        expiresAt: string;
        message: string;
      }>('/rewards/claim-social', {
        method: 'POST',
        body: JSON.stringify({ platform, handleOrId }),
      });
    },

    async redeemCredit(contentId: string) {
      return request<{
        success: boolean;
        contentTitle: string;
        expiresAt: string;
        remainingCredits: number;
      }>('/rewards/redeem-credit', {
        method: 'POST',
        body: JSON.stringify({ contentId }),
      });
    },
  },

  // --------------------------------------------------------------------------
  // MONETIZATION (DUAL MODE: PER-CONTENT VS SUBSCRIPTION)
  // --------------------------------------------------------------------------
  monetization: {
    async getPublicConfig() {
      return request<{
        success: boolean;
        config: {
          strategy: SourceStrategy;
          providers: ProviderConfig[];
        };
      }>('/sources/public-config');
    },

    async getConfig() {
      return request<{
        mode: 'PER_CONTENT' | 'SUBSCRIPTION';
        plans: Array<{
          id: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
          name: string;
          durationDays: number;
          priceRupees: number;
          description: string;
        }>;
        currencySymbol: string;
        upiId: string;
        merchantName: string;
        defaultMoviePrice: number;
        defaultSeriesPrice: number;
      }>('/monetization/config');
    },

    async getAdminConfig() {
      return request<{
        success: boolean;
        config: {
          mode: 'PER_CONTENT' | 'SUBSCRIPTION';
          weeklyPrice?: number;
          monthlyPrice: number;
          threeMonthsPrice: number;
          yearlyPrice: number;
          defaultMoviePrice: number;
          defaultSeriesPrice: number;
          currencySymbol: string;
          metrics: {
            totalSubscriptions: number;
            activeCount: number;
            pendingCount: number;
            totalRevenueRupees: number;
          };
        };
      }>('/monetization/admin');
    },

    async updateAdminConfig(data: {
      mode?: 'PER_CONTENT' | 'SUBSCRIPTION';
      weeklyPrice?: number;
      monthlyPrice?: number;
      threeMonthsPrice?: number;
      yearlyPrice?: number;
      defaultMoviePrice?: number;
      defaultSeriesPrice?: number;
    }) {
      return request<{
        success: boolean;
        message: string;
        config: {
          mode: 'PER_CONTENT' | 'SUBSCRIPTION';
          weeklyPrice?: number;
          monthlyPrice: number;
          threeMonthsPrice: number;
          yearlyPrice: number;
          defaultMoviePrice: number;
          defaultSeriesPrice: number;
          currencySymbol: string;
          metrics: {
            totalSubscriptions: number;
            activeCount: number;
            pendingCount: number;
            totalRevenueRupees: number;
          };
        };
      }>('/monetization/admin', {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    }
  },

  // --------------------------------------------------------------------------
  // SUBSCRIPTIONS (USER & ADMIN VERIFICATION)
  // --------------------------------------------------------------------------
  subscriptions: {
    async getPlans() {
      return request<{
        plans: Array<{
          id: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
          name: string;
          durationDays: number;
          priceRupees: number;
          description: string;
        }>;
      }>('/subscriptions/plans');
    },

    async getMyStatus() {
      return request<{
        hasActiveSubscription: boolean;
        activeSubscription: {
          id: string;
          plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
          status: 'ACTIVE';
          amount_paid: number;
          start_date: string;
          end_date: string;
          daysRemaining: number;
          payment_reference: string | null;
        } | null;
        pendingSubscription: {
          id: string;
          plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
          status: 'PENDING';
          amount_paid: number;
          payment_reference: string;
          submitted_at: string;
        } | null;
        latestSubscription: any;
      }>('/subscriptions/my-status');
    },

    async submitRequest(plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', utr: string, userName?: string, userEmail?: string, promoCode?: string | null) {
      return request<{
        success: boolean;
        message: string;
        subscription: any;
      }>('/subscriptions/submit-request', {
        method: 'POST',
        body: JSON.stringify({ plan, utr, userName, userEmail, promoCode })
      });
    },

    async getMyHistory(limit = 50) {
      return request<{ count: number; subscriptions: any[] }>(`/subscriptions/my-history?limit=${limit}`);
    },

    // Admin endpoints
    async adminGetRequests(status?: string, limit = 100) {
      const params = new URLSearchParams();
      if (status) params.append('status', status);
      if (limit) params.append('limit', String(limit));
      const query = params.toString() ? `?${params.toString()}` : '';
      return request<{ count: number; requests: any[] }>(`/subscriptions/admin/requests${query}`);
    },

    async adminApprove(subscriptionId: string, adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        subscription: any;
      }>('/subscriptions/admin/approve', {
        method: 'POST',
        body: JSON.stringify({ subscriptionId, adminNote })
      });
    },

    async adminReject(subscriptionId: string, adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        subscription: any;
      }>('/subscriptions/admin/reject', {
        method: 'POST',
        body: JSON.stringify({ subscriptionId, adminNote })
      });
    },

    async adminGrant(userId: string, plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        subscription: any;
      }>('/subscriptions/admin/grant', {
        method: 'POST',
        body: JSON.stringify({ userId, plan, adminNote })
      });
    }
  },

  watchPasses: {
    async getPlans() {
      return request<{
        plans: Array<{
          id: string;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D';
          name: string;
          durationLabel: string;
          durationDays: number;
          priceRupees: number;
          maxResolution?: '720p' | '1080p';
          downloadAllowed?: boolean;
          maxDevices?: number;
          allowedDevicesLabel?: string;
          allowedDeviceTypes?: string[];
          description: string;
          popular?: boolean;
          highlight?: string;
          benefits?: string[];
        }>;
      }>('/watch-passes/plans');
    },

    async getContentStatus(contentId: string) {
      return request<{
        hasActivePass: boolean;
        activePass: {
          id: string;
          content_id: string | null;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D' | 'PASS_30D';
          status: 'ACTIVE';
          amount_paid: number;
          submitted_at: string;
          activated_at: string;
          expires_at: string;
          remainingHours: number;
          remainingDays: number;
          maxResolution?: '720p' | '1080p';
          downloadAllowed?: boolean;
          maxDevices?: number;
          allowedDevicesLabel?: string;
          allowedDeviceTypes?: string[];
          payment_reference: string | null;
        } | null;
        pendingPass: {
          id: string;
          content_id: string | null;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D' | 'PASS_30D';
          status: 'PENDING';
          amount_paid: number;
          payment_reference: string;
          submitted_at: string;
        } | null;
        latestPass: any;
        isExpired: boolean;
      }>(`/watch-passes/content-status/${contentId}`);
    },

    async getMyPasses() {
      return request<{
        activePasses: Array<{
          id: string;
          content_id: string | null;
          content_title?: string;
          content_poster?: string;
          content_type?: string;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D' | 'PASS_30D';
          status: 'ACTIVE';
          amount_paid: number;
          submitted_at: string;
          activated_at: string;
          expires_at: string;
          remainingHours: number;
          remainingDays: number;
          maxResolution?: '720p' | '1080p';
          downloadAllowed?: boolean;
          maxDevices?: number;
          allowedDevicesLabel?: string;
          allowedDeviceTypes?: string[];
          payment_reference: string | null;
        }>;
        expiredPasses: Array<{
          id: string;
          content_id: string | null;
          content_title?: string;
          content_poster?: string;
          content_type?: string;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D' | 'PASS_30D';
          status: 'EXPIRED';
          amount_paid: number;
          submitted_at: string;
          activated_at: string | null;
          expires_at: string | null;
          payment_reference: string | null;
        }>;
        pendingPasses: Array<{
          id: string;
          content_id: string | null;
          content_title?: string;
          content_poster?: string;
          content_type?: string;
          plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D' | 'PASS_30D';
          status: 'PENDING';
          amount_paid: number;
          submitted_at: string;
          payment_reference: string;
        }>;
      }>('/watch-passes/my-passes');
    },

    async submitRequest(data: {
      contentId?: string | null;
      plan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D';
      utr: string;
      userName?: string;
      userEmail?: string;
      promoCode?: string | null;
    }) {
      return request<{
        success: boolean;
        message: string;
        pass: any;
      }>('/watch-passes/submit-request', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    // Admin endpoints
    async adminGetRequests(status?: string, limit = 100) {
      const params = new URLSearchParams();
      if (status) params.append('status', status);
      if (limit) params.append('limit', String(limit));
      const query = params.toString() ? `?${params.toString()}` : '';
      return request<{ count: number; requests: any[] }>(`/watch-passes/admin/requests${query}`);
    },

    async adminApprove(passId: string, adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        pass: any;
      }>('/watch-passes/admin/approve', {
        method: 'POST',
        body: JSON.stringify({ passId, adminNote })
      });
    },

    async adminReject(passId: string, adminNote?: string) {
      return request<{
        success: boolean;
        message: string;
        pass: any;
      }>('/watch-passes/admin/reject', {
        method: 'POST',
        body: JSON.stringify({ passId, adminNote })
      });
    },

    async adminUpdatePlans(prices: {
      price24h?: number;
      price3d?: number;
      price7d?: number;
      price15d?: number;
    }) {
      return request<{
        success: boolean;
        message: string;
        plans: any[];
      }>('/watch-passes/admin/plans', {
        method: 'POST',
        body: JSON.stringify(prices)
      });
    },

    async adminGetAnalytics() {
      return request<{
        totalPasses: number;
        activePasses: number;
        expiredPasses: number;
        pendingPasses: number;
        rejectedPasses: number;
        totalRevenueRupees: number;
        durationBreakdown: Record<string, number>;
        revenueByPlan: Record<string, number>;
        activeByPlan: Record<string, number>;
      }>('/watch-passes/admin/analytics');
    }
  },

  promos: {
    async getHub() {
      return request<{
        success: boolean;
        canRedeem: boolean;
        redemptionCount: number;
        activePromos: any[];
        expiredPromos: any[];
        usedPromos: any[];
      }>('/promos/hub');
    },

    async redeem(code: string, contentId: string) {
      return request<{
        success: boolean;
        message: string;
        unlockedTitle: string;
        expiresAt: string;
        redemption: any;
      }>('/promos/redeem', {
        method: 'POST',
        body: JSON.stringify({ code, contentId })
      });
    },

    async adminGetAll() {
      return request<{
        success: boolean;
        promos: any[];
      }>('/promos/admin/all');
    },

    async adminCreate(data: {
      code: string;
      description?: string;
      validity_days?: number;
      validity_hours?: number;
      expires_at?: string;
      visibility?: 'PUBLIC' | 'PRIVATE';
      discount_enabled?: boolean;
      discount_percent?: number;
      max_uses?: number | null;
      is_lifetime?: boolean;
      campaign_type?: 'general' | 'weekend' | 'festival' | 'telegram';
      active_days?: string[] | null;
      badge_label?: string | null;
      min_plan_category?: 'all' | 'single_title' | 'watch_pass' | 'vip';
    }) {
      return request<{
        success: boolean;
        message: string;
        promo: any;
      }>('/promos/admin/create', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    async adminUpdate(id: string, data: {
      code?: string;
      description?: string;
      validity_days?: number;
      validity_hours?: number;
      expires_at?: string | null;
      visibility?: 'PUBLIC' | 'PRIVATE';
      discount_enabled?: boolean;
      discount_percent?: number;
      max_uses?: number | null;
      is_lifetime?: boolean;
      status?: 'ACTIVE' | 'DISABLED';
      campaign_type?: 'general' | 'weekend' | 'festival' | 'telegram';
      active_days?: string[] | null;
      badge_label?: string | null;
      min_plan_category?: 'all' | 'single_title' | 'watch_pass' | 'vip';
    }) {
      return request<{
        success: boolean;
        message: string;
        promo: any;
      }>(`/admin/promos/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async validate(code: string, amount?: number, planCategory?: 'single_title' | 'watch_pass' | 'vip' | 'all') {
      return request<{
        success: boolean;
        valid: boolean;
        code: string;
        description: string;
        discountPercent: number;
        discountAmountRupees: number;
        finalAmountRupees: number;
        isFreePass: boolean;
        discountEnabled?: boolean;
        maxUses?: number | null;
        timesUsed?: number;
        isLifetime?: boolean;
        perkType?: string;
        campaignType?: string;
        badgeLabel?: string | null;
        message: string;
      }>('/promos/validate', {
        method: 'POST',
        body: JSON.stringify({ code, amount: amount || 0, planCategory })
      });
    },

    async adminSetStatus(id: string, status: 'ACTIVE' | 'DISABLED') {
      return request<{
        success: boolean;
        message: string;
        promo: any;
      }>(`/promos/admin/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async adminDelete(id: string) {
      return request<{
        success: boolean;
        message: string;
      }>(`/promos/admin/${id}`, {
        method: 'DELETE'
      });
    },

    async adminGetRedemptions(limit = 100) {
      return request<{
        success: boolean;
        redemptions: Array<{
          id: string;
          promo_code_id: string;
          promo_code: string;
          user_id: string;
          user_name: string | null;
          user_email: string | null;
          user_phone: string | null;
          item_type: string;
          item_title: string;
          original_price: number;
          discount_percent: number;
          amount_paid: number;
          status: string;
          payment_request_id?: string | null;
          redeemed_at: string;
          created_at: string;
          content_title?: string;
        }>;
      }>(`/promos/admin/redemptions?limit=${limit}`);
    }
  },

  requests: {
    async submit(payload: {
      title: string;
      type: 'MOVIE' | 'SERIES';
      language?: string;
      yearOrNote?: string;
    }) {
      return request<{
        success: boolean;
        message: string;
        request: {
          id: string;
          user_id: string;
          title: string;
          type: 'MOVIE' | 'SERIES';
          language: string;
          year_or_note?: string | null;
          status: 'pending' | 'added' | 'rejected';
          admin_note?: string | null;
          created_at: string;
          updated_at: string;
        };
      }>('/requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async getMine() {
      return request<{
        success: boolean;
        requests: Array<{
          id: string;
          user_id: string;
          title: string;
          type: 'MOVIE' | 'SERIES';
          language: string;
          year_or_note?: string | null;
          status: 'pending' | 'added' | 'rejected';
          admin_note?: string | null;
          created_at: string;
          updated_at: string;
        }>;
      }>('/requests/mine');
    },
  },

  logs: {
    reportClientError(payload: {
      source?: 'client' | 'player';
      context?: string;
      route?: string;
      tmdbId?: string | number;
      provider?: string;
      httpStatus?: number;
      message: string;
      stack?: string;
      meta?: Record<string, unknown>;
    }): void {
      try {
        void fetch(buildApiUrl('/logs/client-error'), {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Silent background logging only
      }
    }
  }
};
