import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { User, WatchProgress } from '../types/user';
import { WalletTransaction, PurchaseRecord } from '../types/transaction';
import { ContentItem, Episode } from '../types/content';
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
import { GUEST_USER } from '../data/initialData';
import { loadFromStorage, saveToStorage } from '../utils/storage';
import { formatCurrentDate } from '../utils/formatters';
import { MediaPlayerSource } from '../components/player/MediaPlayer';
import { AdConfig } from '../components/player/AdPreroll';
import { setGlobalAppIconCache } from '../components/common/Logo';
import { exitLandscapeFullscreen } from '../components/player/hooks/usePopupBlocker';
import {
  api,
  tokenStorage,
  API_BASE_URL,
  setClientContentRevision,
  RewardPopupConfig,
  DEFAULT_REWARD_POPUP_CONFIG,
} from '../services/api';
import { saveSocials, SocialLinks } from '../utils/socials';
import {
  normalizeClientSplashConfig,
  readCachedStartupSplashConfig,
  writeCachedStartupSplashConfig,
} from '../utils/startupSplashGate';
import {
  clearPendingCheckoutOrder,
  getPendingCheckoutOrder,
} from '../utils/cashfreeSdk';
import {
  resolveMediaUrl,
  isLegacyOrInvalidPlaybackUrl,
  isDirectMediaStreamUrl,
  PlayerServerOption,
} from '../utils/mediaUrl';
import { buildProviderChain, fromRemoteStreamConfig, saveStoredPublicProviders } from '../../lib/sources/providers';
import {
  extractAllowedHostsFromConfig,
  getCachedRemoteStreamConfig,
  normalizeRemoteStreamConfig,
  saveCachedRemoteStreamConfig,
} from '../../lib/sources/remoteStreamConfig';

const ENTITLEMENT_CACHE_PREFIX = 'flopshow_entitlement_cache_';

interface CachedEntitlement {
  hasActiveSubscription: boolean;
  activeSubscription: any | null;
  hasActiveWatchPass: boolean;
  activeWatchPass: any | null;
}

function readCachedEntitlement(userId?: string | null): CachedEntitlement | null {
  if (!userId || userId === 'guest-user' || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${ENTITLEMENT_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Validate expiry timestamp if present
    const subEnd = parsed.activeSubscription?.end_date ? new Date(parsed.activeSubscription.end_date).getTime() : null;
    const subValid = Boolean(parsed.hasActiveSubscription && (!subEnd || subEnd > Date.now()));
    const passEnd = parsed.activeWatchPass?.expires_at ? new Date(parsed.activeWatchPass.expires_at).getTime() : null;
    const passValid = Boolean(parsed.hasActiveWatchPass && (!passEnd || passEnd > Date.now()));
    return {
      hasActiveSubscription: subValid,
      activeSubscription: subValid ? parsed.activeSubscription : null,
      hasActiveWatchPass: passValid,
      activeWatchPass: passValid ? parsed.activeWatchPass : null,
    };
  } catch {
    return null;
  }
}

function writeCachedEntitlement(userId: string | null | undefined, data: CachedEntitlement): void {
  if (!userId || userId === 'guest-user' || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${ENTITLEMENT_CACHE_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedEntitlement(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      localStorage.removeItem(`${ENTITLEMENT_CACHE_PREFIX}${userId}`);
    }
  } catch {
    // Ignore
  }
}

const CATALOG_CACHE_KEY = 'flopshow_catalog_cache_v1';

function readCatalogCache(): ContentItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCatalogCache(items: ContentItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function withStartupTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Startup request timeout')), ms)),
  ]);
}

const CONTINUE_WATCHING_PREFIX = 'flopshow_continue_watching_';
const WATCHLIST_PREFIX = 'flopshow_watchlist_';
const WATCH_PROGRESS_PREFIX = 'flopshow_watch_progress_';
const PURCHASES_PREFIX = 'flopshow_purchases_';

const LEGACY_UNSCOPED_USER_KEYS = [
  'flopshow_continue_watching_v1',
  'flopshow_continue_watching',
  'continueWatching',
  'watch_progress',
  'my_list',
  'purchases',
  'flops_search_history',
  'flopshow_watch_progress',
];

function purgeUserStorage(userId?: string | null, removeAllScoped = false): void {
  if (typeof window === 'undefined') return;
  try {
    for (const k of LEGACY_UNSCOPED_USER_KEYS) {
      localStorage.removeItem(k);
    }
    if (userId && userId !== 'guest-user') {
      localStorage.removeItem(`${CONTINUE_WATCHING_PREFIX}${userId}`);
      localStorage.removeItem(`${WATCHLIST_PREFIX}${userId}`);
      localStorage.removeItem(`${WATCH_PROGRESS_PREFIX}${userId}`);
      localStorage.removeItem(`${PURCHASES_PREFIX}${userId}`);
    }
    if (removeAllScoped) {
      const prefixes = [CONTINUE_WATCHING_PREFIX, WATCHLIST_PREFIX, WATCH_PROGRESS_PREFIX, PURCHASES_PREFIX];
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && prefixes.some(p => key.startsWith(p))) {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function readContinueWatchingCache(userId?: string | null): WatchProgress[] {
  if (typeof window === 'undefined' || !userId || userId === 'guest-user') return [];
  try {
    const raw =
      localStorage.getItem(`${CONTINUE_WATCHING_PREFIX}${userId}`) ||
      localStorage.getItem(`${WATCH_PROGRESS_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeContinueWatchingCache(userId: string | null | undefined, items: WatchProgress[]): void {
  if (typeof window === 'undefined' || !userId || userId === 'guest-user') return;
  try {
    const serialized = JSON.stringify(items);
    localStorage.setItem(`${CONTINUE_WATCHING_PREFIX}${userId}`, serialized);
    localStorage.setItem(`${WATCH_PROGRESS_PREFIX}${userId}`, serialized);
  } catch {
    // Ignore storage quota errors
  }
}

function isDemoStreamUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.includes('commondatastorage.googleapis.com') ||
    url.includes('test-streams.mux.dev') ||
    url.includes('vjs.zencdn.net')
  );
}

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'info' | 'error';
}

export type AppTheme = 'flopshow-gold' | 'netflix-red';

export interface AppUpdatePromptState {
  kind: 'apk' | 'web';
  versionName: string;
  downloadUrl?: string;
}

interface AppContextType {
  // Theme
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;

  // Catalog
  catalog: ContentItem[];
  homeRowItemIds: Record<string, string[]>;
  catalogLoading: boolean;
  refreshCatalog: () => Promise<void>;

  // User & Auth
  user: User;
  isAuthenticated: boolean;
  login: (userId: string, name: string, email: string, role?: 'USER' | 'ADMIN', walletBalance?: number, extraFields?: { phone?: string | null; is_super_admin?: boolean; permissions?: string[]; status?: 'ACTIVE' | 'SUSPENDED'; last_login_at?: string | null; appInstallReward?: { granted?: boolean; message?: string; expiresAt?: string | null; rewardLabel?: string; validityDisplay?: string; rewardType?: string; popupConfig?: RewardPopupConfig } }) => void;
  signup: (userId: string, name: string, email: string, serverWalletBalance?: number, phone?: string | null, appInstallReward?: { granted?: boolean; message?: string; expiresAt?: string | null; rewardLabel?: string; validityDisplay?: string; rewardType?: string; popupConfig?: RewardPopupConfig }) => void;
  logout: () => void;
  logoutAllDevices: () => Promise<void>;
  updateProfile: (name: string, email: string, phone?: string | null) => void;
  updateUserPhone: (phone: string) => void;

  // Wallet
  walletBalance: number;
  transactions: WalletTransaction[];
  rechargeWallet: (amount: number) => Promise<void>;
  syncTransactions: () => Promise<void>;

  // Purchases & Library
  purchases: PurchaseRecord[];
  isOwned: (contentId: string) => boolean;
  buyContent: (item: ContentItem) => Promise<{ success: boolean; message: string }>;
  syncPurchases: () => Promise<void>;

  // My List
  myList: string[];
  inMyList: (contentId: string) => boolean;
  toggleMyList: (contentId: string) => void;

  // Watch Progress
  watchProgress: WatchProgress[];
  getProgress: (contentId: string, episodeId?: string) => WatchProgress | undefined;
  saveWatchProgress: (progress: Omit<WatchProgress, 'updatedAt'>) => void;

  // Modals & UI Triggers
  activeModal: 'purchase' | 'recharge' | 'auth' | 'subscription' | 'watchpass' | 'plan_selector' | null;
  purchaseTarget: ContentItem | null;
  watchPassTarget: ContentItem | null;
  planSelectorTarget: ContentItem | null;
  openPlanSelector: (item?: ContentItem | null) => void;
  closePlanSelector: () => void;
  openPurchaseModal: (item: ContentItem) => void;
  closePurchaseModal: () => void;
  openRechargeModal: () => void;
  closeRechargeModal: () => void;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  openSubscriptionModal: (planId?: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', initialStep?: 'choose' | 'pay') => void;
  closeSubscriptionModal: () => void;
  openWatchPassModal: (item?: ContentItem | null, defaultPlan?: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D', initialStep?: 'choose' | 'pay') => void;
  closeWatchPassModal: () => void;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openMobileMenu: () => void;
  closeMobileMenu: () => void;
  toggleMobileMenu: () => void;
  closeAllOverlays: () => void;
  prefetchItemDetails: (itemId: string) => void;
  apkDownloadUrl: string;
  supportEmail: string;
  supportPhone: string;
  businessAddress: string;
  cashfreeEnabled: boolean;
  cashfreeEnvironment: 'production' | 'sandbox';
  footerConfig: FooterConfig;
  setFooterConfig: React.Dispatch<React.SetStateAction<FooterConfig>>;
  freeEpisodesConfig: FreeEpisodesConfig;
  getFreeEpisodeCount: (item?: ContentItem | null) => number;
  isEpisodeFree: (item?: ContentItem | null, episodeIndex?: number) => boolean;
  detailsPageLayout: DetailsLayoutBlock[];
  bottomNavConfig: BottomNavItemConfig[];
  startupSplashConfig: StartupSplashConfig;
  setStartupSplashConfig: React.Dispatch<React.SetStateAction<StartupSplashConfig>>;
  startupSplashLoadedFromServer: boolean;
  appBrandingIconUrl: string;
  setAppBrandingIconUrl: (url: string) => void;
  upgradeOfferConfig: UpgradeOfferConfig;
  upgradeOfferStatus: UpgradeOfferUserStatus | null;
  refreshUpgradeOffer: () => Promise<UpgradeOfferUserStatus | null>;
  isUpgradeOfferOpen: boolean;
  openUpgradeOffer: () => void;
  closeUpgradeOffer: () => void;
  isRequestModalOpen: boolean;
  openRequestModal: () => void;
  closeRequestModal: () => void;
  isApkRewardModalOpen: boolean;
  apkRewardMessage: string;
  apkRewardMeta: {
    rewardLabel?: string;
    validityDisplay?: string;
    rewardType?: string;
    expiresAt?: string | null;
    popupConfig?: RewardPopupConfig;
  } | null;
  rewardPopupConfig: RewardPopupConfig;
  openApkRewardModal: (
    message?: string,
    meta?: {
      rewardLabel?: string;
      validityDisplay?: string;
      rewardType?: string;
      expiresAt?: string | null;
      popupConfig?: RewardPopupConfig;
    } | null
  ) => void;
  closeApkRewardModal: () => void;
  plansCatalog: ManagedPlanItem[];
  isInlinePlayerActive: boolean;
  setIsInlinePlayerActive: React.Dispatch<React.SetStateAction<boolean>>;
  watchPassInitialPlan: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D';
  watchPassInitialStep: 'choose' | 'pay';
  subscriptionTargetPlan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
  subscriptionTargetStep: 'choose' | 'pay';

  // Monetization Mode & Subscriptions
  adsConfig: AdConfig | null;
  plansEnabled: boolean;
  setPlansEnabled: (enabled: boolean) => void;
  canWatch: (item?: ContentItem | null) => boolean;
  monetizationMode: 'PER_CONTENT' | 'SUBSCRIPTION';
  defaultMoviePrice: number;
  defaultSeriesPrice: number;
  currencySymbol: string;
  watchPassPlans: Array<{
    plan: string;
    name: string;
    durationDays: number;
    priceRupees: number;
    originalPriceRupees?: number | null;
    badgeLabel?: string;
    badgeColor?: string;
    description?: string;
    maxResolution?: string;
    downloadAllowed?: boolean;
    maxDevices?: number;
    allowedDevicesLabel?: string;
    popular?: boolean;
    highlight?: string;
  }>;
  subscriptionPlans: Array<{
    id: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
    name: string;
    durationDays: number;
    priceRupees: number;
    originalPriceRupees?: number | null;
    badgeLabel?: string;
    badgeColor?: string;
    description: string;
  }>;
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
  hasActiveSubscription: boolean;
  activeWatchPass: any | null;
  activeWatchPasses: any[];
  hasActiveWatchPass: boolean;
  entitlementLoading: boolean;
  userWatchPasses: { activePasses: any[]; expiredPasses: any[]; pendingPasses: any[] };
  refreshMonetizationConfig: () => Promise<void>;
  refreshSubscriptionStatus: () => Promise<void>;
  refreshWatchPassStatus: () => Promise<void>;
  submitSubscriptionRequest: (plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', utr: string, userName?: string, userEmail?: string, promoCode?: string) => Promise<{ success: boolean; message: string }>;

  // Player State
  activePlayerContent: ContentItem | null;
  activeEpisode: Episode | null;
  activeMediaSource: MediaPlayerSource | null;
  startPlaying: (
    content: ContentItem,
    episode?: Episode,
    skipOwnershipCheck?: boolean,
    options?: { onInlineSource?: (source: MediaPlayerSource) => void }
  ) => Promise<void>;
  playTrailer: (content: ContentItem) => Promise<void>;
  playMedia: (source: MediaPlayerSource) => void;
  closePlayer: () => void;
  hasNextEpisode: boolean;
  hasPrevEpisode: boolean;
  playNextEpisode: () => void;
  playPrevEpisode: () => void;

  // Search History
  searchHistory: string[];
  addSearchHistory: (query: string) => void;
  removeSearchHistoryItem: (query: string) => void;
  clearSearchHistory: () => void;

  // Session
  sessionLoading: boolean;

  // Feedback Toast
  toasts: Toast[];
  showToast: (message: string, type?: 'success' | 'info' | 'error', durationMs?: number) => void;

  // Live App / APK Update Banner
  updateAvailable: AppUpdatePromptState | null;
  dismissUpdatePrompt: () => void;
  applyAppUpdate: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const prefetchedItemIds = new Set<string>();

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // State initialization with localStorage persistence
  // NOTE: isAuthenticated defaults to FALSE — the startup useEffect will restore
  // the session from the stored JWT if one exists and is still valid.
  // Helper to determine if a stored user token exists
  const getStoredUserToken = (): string | null => {
    try {
      return (
        localStorage.getItem('flops_token') ||
        localStorage.getItem('flops_user_token') ||
        localStorage.getItem('flopshow_auth_token')
      );
    } catch {
      return null;
    }
  };

  const getStoredUserProfile = (): User | null => {
    try {
      const u = loadFromStorage<User | null>('flops_user', null) || loadFromStorage<User | null>('user', null);
      if (u && u.id && u.id !== 'guest-user') {
        return u;
      }
    } catch {
      // Ignore
    }
    return null;
  };

  const [theme, setThemeState] = useState<AppTheme>(() => loadFromStorage('app_theme', 'flopshow-gold'));
  const [user, setUser] = useState<User>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    if (token && stored) {
      return stored;
    }
    return GUEST_USER;
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    return Boolean(token && stored);
  });
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => {
    purgeUserStorage(undefined, false);
    const token = getStoredUserToken();
    const cached = getStoredUserProfile();
    if (!token || !cached?.id || cached.id === 'guest-user') return [];
    return loadFromStorage(`${PURCHASES_PREFIX}${cached.id}`, []);
  });
  const [myList, setMyList] = useState<string[]>(() => {
    const token = getStoredUserToken();
    const cached = getStoredUserProfile();
    if (!token || !cached?.id || cached.id === 'guest-user') return [];
    return loadFromStorage(`${WATCHLIST_PREFIX}${cached.id}`, []);
  });
  const [watchProgress, setWatchProgress] = useState<WatchProgress[]>(() => {
    const token = getStoredUserToken();
    const cached = getStoredUserProfile();
    if (!token || !cached?.id || cached.id === 'guest-user') return [];
    return readContinueWatchingCache(cached.id);
  });
  // sessionLoading: only true if token exists but cached user profile is missing and needs fetching
  const [sessionLoading, setSessionLoading] = useState<boolean>(() => {
    return Boolean(getStoredUserToken() && !getStoredUserProfile());
  });

  const setTheme = (newTheme: AppTheme) => {
    setThemeState(newTheme);
    saveToStorage('app_theme', newTheme);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', newTheme);
      document.body.setAttribute('data-theme', newTheme);
    }
  };

  // Ensure DOM attribute is set immediately on render
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
      document.body.setAttribute('data-theme', theme);
    }
  }, [theme]);

  // Catalog hydrates synchronously from localStorage cache (<100ms) then refreshes silently in background
  const [catalog, setCatalog] = useState<ContentItem[]>(() => readCatalogCache());
  const [homeRowItemIds, setHomeRowItemIds] = useState<Record<string, string[]>>(() =>
    loadFromStorage<Record<string, string[]>>('flopshow_home_row_item_ids_v1', {})
  );
  const [catalogLoading, setCatalogLoading] = useState<boolean>(() => readCatalogCache().length === 0);

  // Modal states
  const [activeModal, setActiveModal] = useState<'purchase' | 'recharge' | 'auth' | 'subscription' | 'watchpass' | 'plan_selector' | null>(null);
  const [purchaseTarget, setPurchaseTarget] = useState<ContentItem | null>(null);
  const [watchPassTarget, setWatchPassTarget] = useState<ContentItem | null>(null);
  const [watchPassInitialPlan, setWatchPassInitialPlan] = useState<'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D'>('PASS_7D');
  const [watchPassInitialStep, setWatchPassInitialStep] = useState<'choose' | 'pay'>('choose');
  const [planSelectorTarget, setPlanSelectorTarget] = useState<ContentItem | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [apkDownloadUrl, setApkDownloadUrl] = useState('/app-release.apk');
  const [supportEmail, setSupportEmail] = useState('support@flopshow.tv');
  const [supportPhone, setSupportPhone] = useState('+91 98120 00000');
  const [businessAddress, setBusinessAddress] = useState('Rohtak, Haryana, India');
  const [cashfreeEnabled, setCashfreeEnabled] = useState<boolean>(false);
  const [cashfreeEnvironment, setCashfreeEnvironment] = useState<'production' | 'sandbox'>('production');
  const [footerConfig, setFooterConfig] = useState<FooterConfig>(() => {
    const cached = loadFromStorage<FooterConfig | null>('flopshow_footer_config_v1', null);
    return cached ? normalizeFooterConfig(cached) : DEFAULT_FOOTER_CONFIG;
  });
  const [freeEpisodesConfig, setFreeEpisodesConfig] = useState<FreeEpisodesConfig>(() =>
    loadFromStorage<FreeEpisodesConfig>('flopshow_free_episodes_v1', DEFAULT_FREE_EPISODES_CONFIG)
  );
  const [detailsPageLayout, setDetailsPageLayout] = useState<DetailsLayoutBlock[]>(() => {
    const cached = loadFromStorage<DetailsLayoutBlock[]>('flopshow_details_layout_v1', []);
    return Array.isArray(cached) && cached.length > 0 ? cached : DEFAULT_DETAILS_LAYOUT;
  });
  const [bottomNavConfig, setBottomNavConfig] = useState<BottomNavItemConfig[]>(() => {
    const cached = loadFromStorage<BottomNavItemConfig[]>('flopshow_bottom_nav_v1', []);
    return Array.isArray(cached) && cached.length > 0 ? cached : DEFAULT_BOTTOM_NAV;
  });
  const [startupSplashConfig, setStartupSplashConfig] = useState<StartupSplashConfig>(() =>
    readCachedStartupSplashConfig() || DEFAULT_STARTUP_SPLASH
  );
  const [startupSplashLoadedFromServer, setStartupSplashLoadedFromServer] = useState<boolean>(false);
  const [appBrandingIconUrl, setAppBrandingIconUrlState] = useState<string>(() => {
    const cached = loadFromStorage<string>('flopshow_app_icon_v1', '');
    if (cached) setGlobalAppIconCache(cached);
    return cached;
  });
  const setAppBrandingIconUrl = (nextUrl: string) => {
    const clean = typeof nextUrl === 'string' ? nextUrl.trim() : '';
    setGlobalAppIconCache(clean);
    setAppBrandingIconUrlState(clean);
    saveToStorage('flopshow_app_icon_v1', clean);
    try {
      window.dispatchEvent(new CustomEvent('flopshow_app_icon_updated', { detail: { iconUrl: clean } }));
    } catch {}
  };
  const [upgradeOfferConfig, setUpgradeOfferConfig] = useState<UpgradeOfferConfig>(() =>
    loadFromStorage<UpgradeOfferConfig>('flopshow_upgrade_offer_cfg_v1', DEFAULT_UPGRADE_OFFER)
  );
  const [upgradeOfferStatus, setUpgradeOfferStatus] = useState<UpgradeOfferUserStatus | null>(null);
  const [isUpgradeOfferOpen, setIsUpgradeOfferOpen] = useState(false);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [isApkRewardModalOpen, setIsApkRewardModalOpen] = useState(false);
  const [apkRewardMessage, setApkRewardMessage] = useState('Your free reward has been activated!');
  const [apkRewardMeta, setApkRewardMeta] = useState<{
    rewardLabel?: string;
    validityDisplay?: string;
    rewardType?: string;
    expiresAt?: string | null;
    popupConfig?: RewardPopupConfig;
  } | null>(null);
  const [rewardPopupConfig, setRewardPopupConfig] = useState<RewardPopupConfig>(() =>
    loadFromStorage<RewardPopupConfig>('flopshow_reward_popup_cfg_v1', DEFAULT_REWARD_POPUP_CONFIG)
  );
  const [plansCatalog, setPlansCatalog] = useState<ManagedPlanItem[]>(() =>
    loadFromStorage<ManagedPlanItem[]>('flopshow_plans_catalog_v1', [])
  );
  const [isInlinePlayerActive, setIsInlinePlayerActive] = useState(false);

  const openApkRewardModal = (
    message?: string,
    meta?: {
      rewardLabel?: string;
      validityDisplay?: string;
      rewardType?: string;
      expiresAt?: string | null;
      popupConfig?: RewardPopupConfig;
    } | null
  ) => {
    if (meta?.popupConfig) {
      setRewardPopupConfig(meta.popupConfig);
      saveToStorage('flopshow_reward_popup_cfg_v1', meta.popupConfig);
    }
    setApkRewardMessage(message || 'Your free reward has been activated!');
    setApkRewardMeta(meta || null);
    setIsApkRewardModalOpen(true);
  };
  const closeApkRewardModal = () => {
    setIsApkRewardModalOpen(false);
  };

  const openUpgradeOffer = () => {
    setIsUpgradeOfferOpen(true);
  };
  const closeUpgradeOffer = () => {
    setIsUpgradeOfferOpen(false);
  };
  const openRequestModal = () => {
    if (!isAuthenticated) {
      showToast('Please sign in to request a movie or series.', 'info');
      setActiveModal('auth');
      return;
    }
    setIsRequestModalOpen(true);
  };
  const closeRequestModal = () => {
    setIsRequestModalOpen(false);
  };

  const applyPublicCustomizationSettings = (pub: {
    freeEpisodesConfig?: FreeEpisodesConfig;
    detailsPageLayout?: DetailsLayoutBlock[];
    bottomNavConfig?: BottomNavItemConfig[];
    startupSplashConfig?: StartupSplashConfig;
    appBrandingIconUrl?: string;
    socialLinks?: Partial<SocialLinks>;
    upgradeOfferConfig?: UpgradeOfferConfig;
    plansCatalog?: ManagedPlanItem[];
    rewardPopupConfig?: RewardPopupConfig;
  }) => {
    if (pub.rewardPopupConfig) {
      setRewardPopupConfig(pub.rewardPopupConfig);
      saveToStorage('flopshow_reward_popup_cfg_v1', pub.rewardPopupConfig);
    }
    if (typeof pub.appBrandingIconUrl === 'string') {
      setAppBrandingIconUrl(pub.appBrandingIconUrl);
    }
    if (pub.socialLinks && typeof pub.socialLinks === 'object') {
      saveSocials(pub.socialLinks);
    }
    if (pub.freeEpisodesConfig) {
      setFreeEpisodesConfig(pub.freeEpisodesConfig);
      saveToStorage('flopshow_free_episodes_v1', pub.freeEpisodesConfig);
    }
    if (Array.isArray(pub.detailsPageLayout) && pub.detailsPageLayout.length > 0) {
      setDetailsPageLayout(pub.detailsPageLayout);
      saveToStorage('flopshow_details_layout_v1', pub.detailsPageLayout);
    }
    if (Array.isArray(pub.bottomNavConfig) && pub.bottomNavConfig.length > 0) {
      setBottomNavConfig(pub.bottomNavConfig);
      saveToStorage('flopshow_bottom_nav_v1', pub.bottomNavConfig);
    }
    if (pub.startupSplashConfig) {
      const normalizedSplash = normalizeClientSplashConfig(pub.startupSplashConfig);
      setStartupSplashConfig(normalizedSplash);
      writeCachedStartupSplashConfig(normalizedSplash);
      setStartupSplashLoadedFromServer(true);
    } else {
      setStartupSplashLoadedFromServer(true);
    }
    if (pub.upgradeOfferConfig) {
      setUpgradeOfferConfig(pub.upgradeOfferConfig);
      saveToStorage('flopshow_upgrade_offer_cfg_v1', pub.upgradeOfferConfig);
    }
    if (Array.isArray(pub.plansCatalog) && pub.plansCatalog.length > 0) {
      setPlansCatalog(pub.plansCatalog);
      saveToStorage('flopshow_plans_catalog_v1', pub.plansCatalog);
      const activePasses = pub.plansCatalog
        .filter(p => p.category === 'watch_pass' && p.isActive)
        .sort((a, b) => a.priority - b.priority)
        .map(p => ({
          plan: p.id,
          name: p.name,
          durationDays: p.durationDays,
          priceRupees: p.priceRupees,
          originalPriceRupees: p.originalPriceRupees ?? null,
          badgeLabel: p.badgeLabel || undefined,
          badgeColor: p.badgeColor || undefined,
          description: p.description,
          maxResolution: p.maxResolution,
          downloadAllowed: p.downloadAllowed,
          maxDevices: p.maxDevices,
          allowedDevicesLabel: p.allowedDevicesLabel,
          popular: p.id === 'PASS_7D',
          highlight: p.badgeLabel || undefined,
        }));
      if (activePasses.length > 0) {
        setWatchPassPlans(activePasses);
        saveToStorage('flopshow_watch_pass_plans_v1', activePasses);
      }
      const activeVip = pub.plansCatalog
        .filter(p => p.category === 'vip' && p.isActive)
        .sort((a, b) => a.priority - b.priority)
        .map(p => ({
          id: p.id as 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY',
          name: p.name,
          durationDays: p.durationDays,
          priceRupees: p.priceRupees,
          originalPriceRupees: p.originalPriceRupees ?? null,
          badgeLabel: p.badgeLabel || undefined,
          badgeColor: p.badgeColor || undefined,
          description: p.description,
        }));
      if (activeVip.length > 0) {
        setSubscriptionPlans(activeVip);
      }
      const singleMovie = pub.plansCatalog.find(p => p.id === 'SINGLE_MOVIE');
      const singleSeries = pub.plansCatalog.find(p => p.id === 'SINGLE_SERIES');
      if (singleMovie && singleMovie.isActive) setDefaultMoviePrice(singleMovie.priceRupees);
      if (singleSeries && singleSeries.isActive) setDefaultSeriesPrice(singleSeries.priceRupees);
    }
  };

  const openMobileMenu = () => setIsMobileMenuOpen(true);
  const closeMobileMenu = () => setIsMobileMenuOpen(false);
  const toggleMobileMenu = () => setIsMobileMenuOpen(prev => !prev);

  const prefetchItemDetails = (itemId: string) => {
    if (!itemId || prefetchedItemIds.has(itemId)) return;
    prefetchedItemIds.add(itemId);
    void api.content.getDetails(itemId).catch(() => {
      prefetchedItemIds.delete(itemId);
    });
  };

  const openPlanSelector = (item?: ContentItem | null) => {
    if (!plansEnabled) return;
    setPlanSelectorTarget(item || null);
    setActiveModal('plan_selector');
  };

  const closePlanSelector = () => {
    setActiveModal(null);
    setPlanSelectorTarget(null);
  };

  const openWatchPassModal = (item?: ContentItem | null, defaultPlan?: 'PASS_24H' | 'PASS_3D' | 'PASS_7D' | 'PASS_15D', initialStep: 'choose' | 'pay' = 'choose') => {
    if (!plansEnabled) return;
    setWatchPassTarget(item || null);
    if (defaultPlan) setWatchPassInitialPlan(defaultPlan);
    setWatchPassInitialStep(initialStep);
    setActiveModal('watchpass');
  };

  const closeWatchPassModal = () => {
    setActiveModal(null);
    setWatchPassTarget(null);
    setWatchPassInitialStep('choose');
  };

  // Player state
  const [activePlayerContent, setActivePlayerContent] = useState<ContentItem | null>(null);
  const [activeEpisode, setActiveEpisode] = useState<Episode | null>(null);
  const [activeMediaSource, setActiveMediaSource] = useState<MediaPlayerSource | null>(null);

  // Lock background page scrolling strictly while a modal, mobile menu, or fullscreen player is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (activeModal !== null || isMobileMenuOpen || isRequestModalOpen || isUpgradeOfferOpen || Boolean(activeMediaSource)) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        document.body.style.overscrollBehaviorY = '';
        document.documentElement.style.overscrollBehaviorY = '';
        document.body.style.touchAction = '';
        document.body.style.pointerEvents = '';
        document.documentElement.style.pointerEvents = '';
      };
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.overscrollBehaviorY = '';
      document.documentElement.style.overscrollBehaviorY = '';
      document.body.style.touchAction = '';
      document.body.style.pointerEvents = '';
      document.documentElement.style.pointerEvents = '';
    }
  }, [activeModal, isMobileMenuOpen, activeMediaSource]);

  // Toast state
  const [toasts, setToasts] = useState<Toast[]>([]);

  // First-Party Admin Ads configuration (hydrated from cache for instant availability)
  const [adsConfig, setAdsConfigState] = useState<AdConfig | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('flopshow_ads_config_v1');
      if (!raw) return null;
      return JSON.parse(raw) as AdConfig;
    } catch {
      return null;
    }
  });
  const setAdsConfig = (next: AdConfig | null) => {
    setAdsConfigState(next);
    try {
      if (next) {
        localStorage.setItem('flopshow_ads_config_v1', JSON.stringify(next));
      } else {
        localStorage.removeItem('flopshow_ads_config_v1');
      }
    } catch {
      // Ignore storage error
    }
  };

  const activeMediaSourceRef = useRef<MediaPlayerSource | null>(null);
  useEffect(() => {
    activeMediaSourceRef.current = activeMediaSource;
  }, [activeMediaSource]);

  const isInlinePlayerActiveRef = useRef<boolean>(false);
  useEffect(() => {
    isInlinePlayerActiveRef.current = isInlinePlayerActive;
  }, [isInlinePlayerActive]);

  useEffect(() => {
    try {
      const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : undefined;
      if (bridge && typeof bridge.setPlaybackActive === 'function') {
        bridge.setPlaybackActive(Boolean(isInlinePlayerActive || activeMediaSource));
      }
    } catch {
      // Ignore Android bridge notification errors outside APK WebView
    }
  }, [isInlinePlayerActive, activeMediaSource]);

  const lastSettingsSigRef = useRef<string>('');
  const lastAdsSigRef = useRef<string>('');
  const lastCurationSigRef = useRef<string>('');
  const lastCatalogSigRef = useRef<string>('');
  const lastSourceConfigSigRef = useRef<string>('');
  const lastConfigRevisionRef = useRef<string>('');
  const initialBundleScriptRef = useRef<string | null>(null);
  const lastBundleCheckAtRef = useRef<number>(0);

  const [updateAvailable, setUpdateAvailable] = useState<AppUpdatePromptState | null>(null);

  const dismissUpdatePrompt = () => setUpdateAvailable(null);

  const applyAppUpdate = () => {
    if (!updateAvailable) return;
    const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : undefined;
    if (updateAvailable.kind === 'apk') {
      const targetUrl = updateAvailable.downloadUrl || apkDownloadUrl;
      if (bridge && typeof bridge.installApkUpdate === 'function') {
        bridge.installApkUpdate(targetUrl);
        return;
      }
      window.location.assign(targetUrl);
      return;
    }

    // Clear stale localStorage caches before reloading into the latest bundle
    try {
      localStorage.removeItem('flopshow_catalog_cache_v1');
      localStorage.removeItem('flopshow_hero_carousel_ids');
      localStorage.removeItem('flopshow_home_curation_cache_v1');
      localStorage.removeItem('flopshow_main_hero_cache_v1');
      localStorage.removeItem('flopshow_ads_config_v1');
      localStorage.removeItem('flopshow_top10_ids');
    } catch {
      // Ignore storage errors
    }

    if (bridge && typeof bridge.syncLatestApp === 'function') {
      bridge.syncLatestApp();
      return;
    }
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_v', String(Date.now()));
      window.location.replace(nextUrl.toString());
    } catch {
      window.location.reload();
    }
  };

  // Monetization Mode & Subscription states
  const [plansEnabled, setPlansEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem('flopshow_plans_enabled_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const setPlansEnabled = (enabled: boolean) => {
    setPlansEnabledState(enabled);
    try {
      localStorage.setItem('flopshow_plans_enabled_v1', String(enabled));
    } catch { }
    if (!enabled) {
      setActiveModal(prev => (prev === 'plan_selector' || prev === 'subscription' || prev === 'watchpass' || prev === 'purchase' ? null : prev));
    }
  };
  const [monetizationMode, setMonetizationMode] = useState<'PER_CONTENT' | 'SUBSCRIPTION'>('PER_CONTENT');
  const [defaultMoviePrice, setDefaultMoviePrice] = useState<number>(() => {
    const cached = loadFromStorage<{ defaultMoviePrice?: number }>('flopshow_monetization_rates_v1', {});
    return typeof cached.defaultMoviePrice === 'number' && cached.defaultMoviePrice >= 0 ? cached.defaultMoviePrice : 30;
  });
  const [defaultSeriesPrice, setDefaultSeriesPrice] = useState<number>(() => {
    const cached = loadFromStorage<{ defaultSeriesPrice?: number }>('flopshow_monetization_rates_v1', {});
    return typeof cached.defaultSeriesPrice === 'number' && cached.defaultSeriesPrice >= 0 ? cached.defaultSeriesPrice : 35;
  });
  const [currencySymbol, setCurrencySymbol] = useState<string>(() => {
    const cached = loadFromStorage<{ currencySymbol?: string }>('flopshow_monetization_rates_v1', {});
    return cached.currencySymbol || '₹';
  });

  const DEFAULT_WATCH_PASS_PLANS_FALLBACK: Array<{
    plan: string;
    name: string;
    durationDays: number;
    priceRupees: number;
    originalPriceRupees?: number | null;
    badgeLabel?: string;
    badgeColor?: string;
    description?: string;
    maxResolution?: string;
    downloadAllowed?: boolean;
    maxDevices?: number;
    allowedDevicesLabel?: string;
    popular?: boolean;
    highlight?: string;
  }> = [
    {
      plan: 'PASS_24H',
      name: '24 Hours Pass',
      durationDays: 1,
      priceRupees: 19,
      maxResolution: '720p',
      downloadAllowed: false,
      maxDevices: 1,
      allowedDevicesLabel: '1 Device',
      highlight: 'Quick Trial',
    },
    {
      plan: 'PASS_3D',
      name: '3 Days Pass',
      durationDays: 3,
      priceRupees: 35,
      maxResolution: '720p',
      downloadAllowed: false,
      maxDevices: 1,
      allowedDevicesLabel: '1 Device',
      highlight: 'Weekend Pick',
    },
    {
      plan: 'PASS_7D',
      name: '7 Days Pass',
      durationDays: 7,
      priceRupees: 59,
      maxResolution: '1080p',
      downloadAllowed: true,
      maxDevices: 2,
      allowedDevicesLabel: '1 Tablet + 1 TV',
      popular: true,
      highlight: 'Most Popular',
    },
  ];

  const [watchPassPlans, setWatchPassPlans] = useState(() => {
    const cached = loadFromStorage<any[]>('flopshow_watch_pass_plans_v1', []);
    return Array.isArray(cached) && cached.length > 0 ? cached : DEFAULT_WATCH_PASS_PLANS_FALLBACK;
  });

  const DEFAULT_SUBSCRIPTION_PLANS: Array<{
    id: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
    name: string;
    durationDays: number;
    priceRupees: number;
    originalPriceRupees?: number | null;
    badgeLabel?: string;
    badgeColor?: string;
    description: string;
  }> = [
      { id: 'MONTHLY', name: 'Monthly Plan', durationDays: 30, priceRupees: 89, description: '30 days full catalog access with HD & 1080p playback.' },
      { id: '3_MONTHS', name: '3 Months Plan', durationDays: 90, priceRupees: 189, description: '90 days full catalog access with HD & 1080p playback. Great quarterly value!' },
      { id: 'YEARLY', name: '12 Months / Full Year', durationDays: 365, priceRupees: 449, description: 'Best value! 365 days of unlimited movies and webseries across all devices.' }
    ];

  const [subscriptionPlans, setSubscriptionPlans] = useState<Array<{
    id: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
    name: string;
    durationDays: number;
    priceRupees: number;
    originalPriceRupees?: number | null;
    badgeLabel?: string;
    badgeColor?: string;
    description: string;
  }>>(DEFAULT_SUBSCRIPTION_PLANS);
  const [activeSubscription, setActiveSubscription] = useState<any>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    return token && stored ? (readCachedEntitlement(stored.id)?.activeSubscription ?? null) : null;
  });
  const [pendingSubscription, setPendingSubscription] = useState<any>(null);
  const [hasActiveSubscription, setHasActiveSubscription] = useState<boolean>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    return Boolean(token && stored && readCachedEntitlement(stored.id)?.hasActiveSubscription);
  });
  const [userWatchPasses, setUserWatchPasses] = useState<{ activePasses: any[]; expiredPasses: any[]; pendingPasses: any[] }>({
    activePasses: [],
    expiredPasses: [],
    pendingPasses: []
  });
  const [activeWatchPass, setActiveWatchPass] = useState<any | null>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    return token && stored ? (readCachedEntitlement(stored.id)?.activeWatchPass ?? null) : null;
  });
  const [hasActiveWatchPass, setHasActiveWatchPass] = useState<boolean>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    return Boolean(token && stored && readCachedEntitlement(stored.id)?.hasActiveWatchPass);
  });
  const [entitlementLoading, setEntitlementLoading] = useState<boolean>(() => {
    const token = getStoredUserToken();
    const stored = getStoredUserProfile();
    if (!token) return false;
    return !readCachedEntitlement(stored?.id);
  });
  const [subscriptionTargetPlan, setSubscriptionTargetPlan] = useState<'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY'>('MONTHLY');
  const [subscriptionTargetStep, setSubscriptionTargetStep] = useState<'choose' | 'pay'>('choose');

  const refreshMonetizationConfig = async () => {
    try {
      const [monRes, passRes] = await Promise.allSettled([
        api.monetization.getConfig(),
        api.watchPasses.getPlans(),
      ]);

      if (monRes.status === 'fulfilled' && monRes.value) {
        const res = monRes.value;
        if (res.mode) {
          setMonetizationMode(res.mode);
        }
        const nextMoviePrice =
          typeof res.defaultMoviePrice === 'number' && !isNaN(res.defaultMoviePrice) && res.defaultMoviePrice >= 0
            ? res.defaultMoviePrice
            : undefined;
        const nextSeriesPrice =
          typeof res.defaultSeriesPrice === 'number' && !isNaN(res.defaultSeriesPrice) && res.defaultSeriesPrice >= 0
            ? res.defaultSeriesPrice
            : undefined;
        const nextCurrency = typeof res.currencySymbol === 'string' && res.currencySymbol.trim() ? res.currencySymbol.trim() : undefined;

        if (nextMoviePrice !== undefined) setDefaultMoviePrice(nextMoviePrice);
        if (nextSeriesPrice !== undefined) setDefaultSeriesPrice(nextSeriesPrice);
        if (nextCurrency !== undefined) setCurrencySymbol(nextCurrency);
        saveToStorage('flopshow_monetization_rates_v1', {
          defaultMoviePrice: nextMoviePrice ?? defaultMoviePrice,
          defaultSeriesPrice: nextSeriesPrice ?? defaultSeriesPrice,
          currencySymbol: nextCurrency ?? currencySymbol,
        });

        if (res.plans && Array.isArray(res.plans) && res.plans.length > 0) {
          const normalized = res.plans.map((p: any) => {
            const rawId = String(p.id || p.plan || 'MONTHLY').toUpperCase();
            const id = (rawId === '3_MONTHS' || rawId === 'YEARLY' || rawId === 'WEEKLY' ? rawId : 'MONTHLY') as 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY';
            const defaultRef = DEFAULT_SUBSCRIPTION_PLANS.find(d => d.id === id) || DEFAULT_SUBSCRIPTION_PLANS[0];
            const rawPrice = p.priceRupees ?? p.price_inr ?? p.price;
            const numPrice = Number(rawPrice);
            const rawDays = p.durationDays ?? p.duration_days;
            const numDays = Number(rawDays);
            return {
              id,
              name: p.name || defaultRef.name,
              durationDays: !isNaN(numDays) && numDays > 0 ? numDays : defaultRef.durationDays,
              priceRupees: !isNaN(numPrice) && numPrice >= 0 ? numPrice : defaultRef.priceRupees,
              originalPriceRupees: p.originalPriceRupees ?? null,
              badgeLabel: p.badgeLabel || undefined,
              badgeColor: p.badgeColor || undefined,
              description: p.description || defaultRef.description
            };
          });
          setSubscriptionPlans(normalized);
        }
      }

      if (passRes.status === 'fulfilled' && passRes.value?.plans && Array.isArray(passRes.value.plans) && passRes.value.plans.length > 0) {
        setWatchPassPlans(passRes.value.plans);
        saveToStorage('flopshow_watch_pass_plans_v1', passRes.value.plans);
      }
    } catch {
      // Offline fallback: keep current defaults
    }
  };

  const refreshWatchPassStatus = async () => {
    if (!isAuthenticated) {
      setUserWatchPasses({ activePasses: [], expiredPasses: [], pendingPasses: [] });
      setActiveWatchPass(null);
      setHasActiveWatchPass(false);
      return;
    }
    try {
      const res = await api.watchPasses.getMyPasses();
      if (res) {
        const active = Array.isArray(res.activePasses) ? res.activePasses : [];
        const expired = Array.isArray(res.expiredPasses) ? res.expiredPasses : [];
        const pending = Array.isArray(res.pendingPasses) ? res.pendingPasses : [];
        setUserWatchPasses({ activePasses: active, expiredPasses: expired, pendingPasses: pending });
        setActiveWatchPass(active.length > 0 ? active[0] : null);
        setHasActiveWatchPass(active.length > 0);
      }
    } catch {
      // Offline fallback
    }
  };

  const refreshSubscriptionStatus = async () => {
    if (!isAuthenticated) {
      setActiveSubscription(null);
      setPendingSubscription(null);
      setHasActiveSubscription(false);
      setUserWatchPasses({ activePasses: [], expiredPasses: [], pendingPasses: [] });
      setActiveWatchPass(null);
      setHasActiveWatchPass(false);
      setEntitlementLoading(false);
      return;
    }
    try {
      const [statusRes, passRes] = await Promise.allSettled([
        api.subscriptions.getMyStatus(),
        api.watchPasses.getMyPasses()
      ]);

      let nextHasSub = hasActiveSubscription;
      let nextSub = activeSubscription;
      let nextHasPass = hasActiveWatchPass;
      let nextPass = activeWatchPass;

      if (statusRes.status === 'fulfilled' && statusRes.value) {
        nextHasSub = Boolean(statusRes.value.hasActiveSubscription);
        nextSub = statusRes.value.activeSubscription || null;
        setHasActiveSubscription(nextHasSub);
        setActiveSubscription(nextSub);
        setPendingSubscription(statusRes.value.pendingSubscription || null);
      }

      if (passRes.status === 'fulfilled' && passRes.value) {
        const active = Array.isArray(passRes.value.activePasses) ? passRes.value.activePasses : [];
        const expired = Array.isArray(passRes.value.expiredPasses) ? passRes.value.expiredPasses : [];
        const pending = Array.isArray(passRes.value.pendingPasses) ? passRes.value.pendingPasses : [];
        nextHasPass = active.length > 0;
        nextPass = active.length > 0 ? active[0] : null;
        setUserWatchPasses({ activePasses: active, expiredPasses: expired, pendingPasses: pending });
        setActiveWatchPass(nextPass);
        setHasActiveWatchPass(nextHasPass);
      }

      writeCachedEntitlement(user?.id, {
        hasActiveSubscription: nextHasSub,
        activeSubscription: nextSub,
        hasActiveWatchPass: nextHasPass,
        activeWatchPass: nextPass,
      });
    } catch {
      // Offline fallback
    } finally {
      setEntitlementLoading(false);
    }
  };

  // Search History persistent state (stored in 'flops_search_history')
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('flops_search_history');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.slice(0, 10);
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const addSearchHistory = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) return;
    setSearchHistory(prev => {
      const filtered = prev.filter(item => item.toLowerCase() !== trimmed.toLowerCase());
      const updated = [trimmed, ...filtered].slice(0, 10);
      try {
        localStorage.setItem('flops_search_history', JSON.stringify(updated));
      } catch {
        // Ignore
      }
      return updated;
    });
  };

  const removeSearchHistoryItem = (query: string) => {
    setSearchHistory(prev => {
      const updated = prev.filter(item => item !== query);
      try {
        localStorage.setItem('flops_search_history', JSON.stringify(updated));
      } catch {
        // Ignore
      }
      return updated;
    });
  };

  const clearSearchHistory = () => {
    setSearchHistory([]);
    try {
      localStorage.removeItem('flops_search_history');
    } catch {
      // Ignore
    }
  };

  const submitSubscriptionRequest = async (plan: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', utr: string, userName?: string, userEmail?: string, promoCode?: string) => {
    try {
      const finalName = userName || user.name || 'FLOPSHOW Subscriber';
      const finalEmail = userEmail || user.email || 'subscriber@flopshow.in';
      const res = await api.subscriptions.submitRequest(plan, utr, finalName, finalEmail, promoCode);
      await refreshSubscriptionStatus();
      showToast(res.message || 'Subscription payment submitted! Awaiting administrator verification.', 'success');
      return { success: true, message: res.message };
    } catch (err: any) {
      showToast(err.message || 'Failed to submit subscription request.', 'error');
      return { success: false, message: err.message || 'Submission failed' };
    }
  };

  const openSubscriptionModal = (planId?: 'MONTHLY' | '3_MONTHS' | 'YEARLY' | 'WEEKLY', initialStep: 'choose' | 'pay' = 'choose') => {
    if (!plansEnabled) return;
    if (planId) {
      setSubscriptionTargetPlan(planId);
    }
    setSubscriptionTargetStep(initialStep);
    setActiveModal('subscription');
  };

  const closeSubscriptionModal = () => {
    setActiveModal(null);
  };

  // Fetch slim Home bootstrap payload from backend (replaces heavy 5,500-item download on boot)
  const applyHomeBootstrap = (boot: {
    revision?: number;
    hero?: ContentItem | null;
    heroCarouselIds?: string[];
    spotlights?: ContentItem[];
    curation?: any;
    rowItemIds?: Record<string, string[]>;
    items: ContentItem[];
  }) => {
    const normalized = Array.isArray(boot.items) ? boot.items : [];
    setCatalog(normalized);
    writeCatalogCache(normalized);
    if (boot.rowItemIds && typeof boot.rowItemIds === 'object') {
      setHomeRowItemIds(boot.rowItemIds);
      saveToStorage('flopshow_home_row_item_ids_v1', boot.rowItemIds);
    }

    if (boot.revision) {
      const revStr = String(boot.revision);
      lastConfigRevisionRef.current = revStr;
      setClientContentRevision(revStr);
    }
    if (boot.hero) {
      saveToStorage('flopshow_main_hero_cache_v1', boot.hero);
    }
    if (Array.isArray(boot.spotlights) && boot.spotlights.length > 0) {
      saveToStorage('flopshow_spotlights_cache_v1', boot.spotlights);
      window.dispatchEvent(new Event('flopshow_spotlights_updated'));
    }
    if (boot.curation) {
      const cur = boot.curation;
      saveToStorage('flopshow_home_curation_cache_v1', cur);
      saveToStorage(
        'flopshow_hero_carousel_ids',
        (cur.heroCarouselIds ?? cur.rows?.hero?.pinnedIds ?? boot.heroCarouselIds ?? []).slice(0, 6)
      );
      if (Array.isArray(cur.top10Ids) && cur.top10Ids.length > 0) {
        saveToStorage('flopshow_top10_ids', cur.top10Ids.slice(0, 10));
      }
      if (typeof cur.top10PositionIndex === 'number') {
        saveToStorage('flopshow_top10_position_index', cur.top10PositionIndex);
      }
      window.dispatchEvent(new Event('flopshow_home_curation_updated'));
      window.dispatchEvent(new Event('flopshow_hero_updated'));
      window.dispatchEvent(new Event('flopshow_top10_updated'));
    }
  };

  const refreshCatalog = async () => {
    try {
      const boot = await api.content.getHomeBootstrap();
      applyHomeBootstrap(boot);
    } catch (err) {
      console.warn('[Catalog] Failed to load slim home catalog:', err);
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    const token = tokenStorage.get();

    // Fire all startup requests in parallel with 4s abort timeout on non-critical secondary calls
    const startupTasks: Array<Promise<unknown>> = [
      refreshCatalog(),
      withStartupTimeout(refreshMonetizationConfig(), 4000),
      withStartupTimeout(
        api.content.getPublicSettings().then(pub => {
          lastSettingsSigRef.current = JSON.stringify(pub);
          setPlansEnabled(pub.plansEnabled);
          if (pub.apkDownloadUrl) {
            setApkDownloadUrl(pub.apkDownloadUrl);
          }
          if (pub.supportEmail) setSupportEmail(pub.supportEmail);
          if (pub.supportPhone) setSupportPhone(pub.supportPhone);
          if (pub.businessAddress) setBusinessAddress(pub.businessAddress);
          setCashfreeEnabled(Boolean(pub.cashfreeEnabled));
          setCashfreeEnvironment(pub.cashfreeEnvironment === 'sandbox' ? 'sandbox' : 'production');
          if (pub.app_theme === 'netflix-red' || pub.app_theme === 'flopshow-gold') {
            setTheme(pub.app_theme as AppTheme);
          }
          if (pub.footerConfig) {
            const normFooter = normalizeFooterConfig(pub.footerConfig);
            setFooterConfig(normFooter);
            saveToStorage('flopshow_footer_config_v1', normFooter);
          }
          applyPublicCustomizationSettings(pub);
        }),
        12000
      ),
      withStartupTimeout(
        api.content.getAdsConfig().then(ads => {
          lastAdsSigRef.current = JSON.stringify(ads);
          setAdsConfig(ads);
          saveToStorage('flopshow_ads_config_v1', ads);
        }),
        4000
      ),
      withStartupTimeout(
        api.content.getHomeCuration().then(cur => {
          if (cur) {
            if (cur.configRevision && !lastConfigRevisionRef.current) {
              lastConfigRevisionRef.current = cur.configRevision;
            }
            saveToStorage('flopshow_home_curation_cache_v1', cur);
            saveToStorage(
              'flopshow_hero_carousel_ids',
              (cur.heroCarouselIds ?? cur.rows?.hero?.pinnedIds ?? []).slice(0, 6)
            );
            if (Array.isArray(cur.top10Ids) && cur.top10Ids.length > 0) {
              saveToStorage('flopshow_top10_ids', cur.top10Ids.slice(0, 10));
            }
            if (typeof cur.top10PositionIndex === 'number') {
              saveToStorage('flopshow_top10_position_index', cur.top10PositionIndex);
            }
            lastCurationSigRef.current = JSON.stringify({
              updatedAt: cur.updatedAt,
              configRevision: cur.configRevision || null,
              mainHeroId: cur.mainHeroId || null,
              heroCarouselIds: cur.heroCarouselIds || [],
              rowOrder: cur.rowOrder || [],
              top10Ids: cur.top10Ids || [],
              top10PositionIndex: cur.top10PositionIndex ?? 1,
              trendingTop3Ids: cur.trendingTop3Ids || [],
              rows: cur.rows || {},
            });
            window.dispatchEvent(new Event('flopshow_home_curation_updated'));
            window.dispatchEvent(new Event('flopshow_hero_updated'));
          }
        }),
        4000
      ),
      withStartupTimeout(
        api.content.getConfigRevision().then(revRes => {
          if (revRes?.revision) {
            const revStr = String(revRes.revision);
            lastConfigRevisionRef.current = revStr;
            setClientContentRevision(revStr);
          }
        }),
        4000
      ),
      withStartupTimeout(
        api.content.getAppVersion().then(ver => {
          if (ver?.configRevision && !lastConfigRevisionRef.current) {
            lastConfigRevisionRef.current = ver.configRevision;
          }
          if (
            ver &&
            typeof window !== 'undefined' &&
            (window as any).__FLOPSHOW_ANDROID_APK__ &&
            Number(ver.versionCode || 0) > Number((window as any).__FLOPSHOW_APK_VERSION_CODE__ || 0)
          ) {
            setUpdateAvailable({
              kind: 'apk',
              versionName: ver.versionName || `1.0.${ver.versionCode}`,
              downloadUrl: ver.downloadUrl,
            });
          }
        }),
        4000
      ),
      withStartupTimeout(
        api.content.getTheme().then(serverTheme => {
          if (serverTheme === 'netflix-red' || serverTheme === 'flopshow-gold') {
            setTheme(serverTheme as AppTheme);
          }
        }),
        4000
      ),
      withStartupTimeout(
        api.sources.getPublicConfig().then(res => {
          const remoteCfg = res?.config?.remoteConfig
            ? normalizeRemoteStreamConfig(res.config.remoteConfig)
            : res?.config?.providers?.length
              ? normalizeRemoteStreamConfig({
                  configVersion: res.configVersion ?? 1,
                  featureFlags: res.featureFlags,
                  providers: res.config.providers.map((p: any) => ({
                    id: p.id,
                    name: p.label,
                    enabled: p.enabled,
                    priority: p.priority,
                    baseUrl: p.baseUrl,
                    allowedHosts: p.allowedHosts ?? [],
                    timeoutMs: p.timeoutMs ?? 12000,
                    maxAttempts: p.maxAttempts ?? 2,
                    cooldownMs: p.cooldownMs ?? 600000,
                    defaultParams: p.defaultParams ?? {},
                    ...(typeof p.configured === 'boolean' ? { configured: p.configured } : {}),
                    ...(typeof p.popupShield === 'boolean' ? { popupShield: p.popupShield } : {}),
                  })),
                })
              : null;
          if (remoteCfg) {
            saveCachedRemoteStreamConfig(remoteCfg);
            try {
              const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : undefined;
              if (bridge && typeof bridge.setAllowedEmbedHosts === 'function') {
                bridge.setAllowedEmbedHosts(extractAllowedHostsFromConfig(remoteCfg).join(','));
              }
            } catch {
              // Ignore outside Android APK
            }
          }
          if (res?.config?.providers?.length) {
            lastSourceConfigSigRef.current = JSON.stringify({
              providers: res.config.providers,
              featureFlags: remoteCfg?.featureFlags || null,
            });
            saveStoredPublicProviders(res.config.providers);
            window.dispatchEvent(new Event('flopshow_source_config_updated'));
          }
        }),
        4000
      ),
    ];

    if (token) {
      startupTasks.push(
        withStartupTimeout(api.auth.me(), 4000)
          .then(({ user: serverUser, wallet: serverWallet, purchases: serverPurchases, appInstallReward }) => {
            if (serverUser) {
              const isSuper = Boolean(
                serverUser.is_super_admin === 1 ||
                serverUser.is_super_admin === true ||
                (serverUser.email && serverUser.email.toLowerCase() === 'ashukataria2005@gmail.com')
              );
              const perms = Array.isArray(serverUser.permissions)
                ? serverUser.permissions
                : (isSuper ? ['analytics', 'monetization', 'promos', 'payments', 'catalog', 'users', 'settings'] : []);

              const restoredUser: User = {
                id: serverUser.id,
                name: serverUser.name,
                email: serverUser.email,
                phone: serverUser.phone || null,
                avatarInitials: (serverUser.name || '').trim().split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) || 'U',
                joinedDate: serverUser.createdAt ? new Date(serverUser.createdAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : formatCurrentDate(),
                role: serverUser.role,
                is_super_admin: isSuper,
                permissions: perms,
                status: serverUser.status || 'ACTIVE',
                last_login_at: serverUser.last_login_at || null,
              };
              setUser(restoredUser);
              saveToStorage('flops_user', restoredUser);
              saveToStorage('user', restoredUser);
              if (serverWallet?.balanceRupees !== undefined) {
                setWalletBalance(serverWallet.balanceRupees);
              }
              if (Array.isArray(serverPurchases)) {
                setPurchases(mapBackendPurchasesToLocal(serverPurchases));
              }
              setIsAuthenticated(true);

              // Sync user library/progress in parallel
              Promise.allSettled([
                syncPurchases(),
                syncTransactions(),
                syncMyListFromBackend(),
                syncProgressFromBackend(true),
                ...(appInstallReward?.granted ? [refreshSubscriptionStatus(), refreshWatchPassStatus()] : []),
              ]).catch(() => { });
              if (appInstallReward?.granted) {
                const msg =
                  appInstallReward.message || 'Your free reward has been activated!';
                openApkRewardModal(msg, appInstallReward);
              }
            }
          })
          .catch((err: any) => {
            // Persistent User Session: retain cached session on timeout/cold start
            console.warn('[Auth] Session validation offline or delayed; retaining cached user session.', err);
          })
          .finally(() => {
            setSessionLoading(false);
          })
      );
    } else {
      setSessionLoading(false);
    }

    Promise.allSettled(startupTasks).catch(() => { });
  }, []);

  // Reconcile any pending instant payment on login/app load or tab focus return
  useEffect(() => {
    if (!isAuthenticated) return;
    let syncingPending = false;

    const syncPendingOnce = async () => {
      if (syncingPending || !getPendingCheckoutOrder()) return;
      syncingPending = true;
      try {
        const res = await api.payments.syncPendingCashfreeOrders();
        if (res?.paidCount > 0) {
          clearPendingCheckoutOrder();
          await Promise.allSettled([
            syncPurchases(),
            syncTransactions(),
            refreshSubscriptionStatus(),
            refreshWatchPassStatus(),
            api.auth.me().then(({ wallet }) => {
              if (wallet?.balanceRupees !== undefined) setWalletBalance(wallet.balanceRupees);
            }),
          ]);
          showToast('Payment Successful — Access Activated!', 'success');
        } else if (res?.checkedCount === 0) {
          clearPendingCheckoutOrder();
        }
      } catch {
        // Silent fallback; user or webhook can verify later
      } finally {
        syncingPending = false;
      }
    };

    void syncPendingOnce();

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (getPendingCheckoutOrder()) {
        void syncPendingOnce();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isAuthenticated]);

  // Silent Background Auto-Sync (every 25s + visibilitychange)
  // Updates Admin settings, adsConfig, replayAdOnReopen, home curation & catalog changes without
  // reloading the page, showing spinners, resetting scroll, or interrupting active playback.
  useEffect(() => {
    let cancelled = false;
    let lastRunAt = 0;
    let lastHomeSyncAt = Date.now();

    if (typeof document !== 'undefined' && !initialBundleScriptRef.current) {
      const runningScript = document.querySelector('script[type="module"][src*="/assets/index-"]');
      initialBundleScriptRef.current = runningScript?.getAttribute('src') || null;
    }

    const purgeStaleLocalSnapshots = () => {
      try {
        localStorage.removeItem('flopshow_catalog_cache_v1');
        localStorage.removeItem('flopshow_hero_carousel_ids');
        localStorage.removeItem('flopshow_home_curation_cache_v1');
        localStorage.removeItem('flopshow_main_hero_cache_v1');
        localStorage.removeItem('flopshow_ads_config_v1');
        localStorage.removeItem('flopshow_top10_ids');
      } catch {
        // Ignore storage errors
      }
    };

    const checkWebBundleUpdate = async () => {
      const nowMs = Date.now();
      if (nowMs - lastBundleCheckAtRef.current < 45_000 || typeof window === 'undefined') return;
      lastBundleCheckAtRef.current = nowMs;
      if (!initialBundleScriptRef.current) return;
      try {
        const res = await fetch(`${window.location.origin}/?_v=${nowMs}`, {
          cache: 'no-store',
          headers: { Accept: 'text/html' },
        });
        if (!res.ok) return;
        const html = await res.text();
        const match = html.match(/src="([^"]*\/assets\/index-[^"]+\.js)"/i);
        const liveScript = match?.[1];
        if (liveScript && liveScript !== initialBundleScriptRef.current) {
          setUpdateAvailable(prev =>
            prev?.kind === 'apk'
              ? prev
              : { kind: 'web', versionName: 'Latest Version' }
          );
        }
      } catch {
        // Ignore network errors cleanly
      }
    };

    const runSilentSync = async (forceFullSync = false) => {
      // Never interrupt or re-render active fullscreen/inline video playback, and pause polling when tab is hidden
      if (isInlinePlayerActiveRef.current || activeMediaSourceRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;

      const now = Date.now();
      const minGap = forceFullSync ? 3_000 : 45_000;
      if (now - lastRunAt < minGap || cancelled) return;
      lastRunAt = now;

      // Lightweight revision check (~28 bytes, 0 Neon DB queries on backend)
      let revisionChanged = false;
      try {
        const revData = await withStartupTimeout(api.content.getConfigRevision(), 4000);
        if (revData?.revision !== undefined && revData?.revision !== null) {
          const nextRev = String(revData.revision);
          if (lastConfigRevisionRef.current && nextRev !== lastConfigRevisionRef.current) {
            revisionChanged = true;
            purgeStaleLocalSnapshots();
          }
          lastConfigRevisionRef.current = nextRev;
          setClientContentRevision(nextRev);
        }
      } catch {
        // If revision endpoint is momentarily unreachable, do not hammer heavy DB endpoints
        return;
      }

      const shouldRefreshLiveHome =
        revisionChanged ||
        (forceFullSync && now - lastHomeSyncAt >= 20_000) ||
        now - lastHomeSyncAt >= 180_000;

      // Only pull full catalog/settings/curation when backend revision changed or active screen sync is due
      if (!shouldRefreshLiveHome) {
        void checkWebBundleUpdate();
        return;
      }

      if (cancelled) return;

      const [pubRes, adsRes, curRes, catRes, srcRes] = await Promise.allSettled([
        withStartupTimeout(api.content.getPublicSettings(), 5000),
        withStartupTimeout(api.content.getAdsConfig(), 5000),
        withStartupTimeout(api.content.getHomeCuration(), 5000),
        withStartupTimeout(api.content.getHomeBootstrap(), 8000),
        withStartupTimeout(api.sources.getPublicConfig(), 5000),
      ]);
      void refreshMonetizationConfig().catch(() => {});
      void checkWebBundleUpdate();

      if (cancelled) return;

      if (srcRes.status === 'fulfilled' && srcRes.value?.config?.providers?.length) {
        const val = srcRes.value;
        const remoteCfg = val.config.remoteConfig
          ? normalizeRemoteStreamConfig(val.config.remoteConfig)
          : normalizeRemoteStreamConfig({
              configVersion: val.configVersion ?? 1,
              featureFlags: val.featureFlags,
              providers: val.config.providers.map((p: any) => ({
                id: p.id,
                name: p.label,
                enabled: p.enabled,
                priority: p.priority,
                baseUrl: p.baseUrl,
                allowedHosts: p.allowedHosts ?? [],
                timeoutMs: p.timeoutMs ?? 12000,
                maxAttempts: p.maxAttempts ?? 2,
                cooldownMs: p.cooldownMs ?? 600000,
                defaultParams: p.defaultParams ?? {},
                ...(typeof p.configured === 'boolean' ? { configured: p.configured } : {}),
                ...(typeof p.popupShield === 'boolean' ? { popupShield: p.popupShield } : {}),
              })),
            });
        const sig = JSON.stringify({
          providers: val.config.providers,
          featureFlags: remoteCfg.featureFlags,
        });
        if (revisionChanged || sig !== lastSourceConfigSigRef.current) {
          lastSourceConfigSigRef.current = sig;
          saveCachedRemoteStreamConfig(remoteCfg);
          saveStoredPublicProviders(val.config.providers);
          try {
            const bridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : undefined;
            if (bridge && typeof bridge.setAllowedEmbedHosts === 'function') {
              bridge.setAllowedEmbedHosts(extractAllowedHostsFromConfig(remoteCfg).join(','));
            }
          } catch {
            // Ignore outside Android APK
          }
          window.dispatchEvent(new Event('flopshow_source_config_updated'));
        }
      }

      if (pubRes.status === 'fulfilled' && pubRes.value) {
        const sig = JSON.stringify(pubRes.value);
        if (revisionChanged || sig !== lastSettingsSigRef.current) {
          lastSettingsSigRef.current = sig;
          setPlansEnabled(pubRes.value.plansEnabled);
          if (pubRes.value.apkDownloadUrl) setApkDownloadUrl(pubRes.value.apkDownloadUrl);
          if (pubRes.value.supportEmail) setSupportEmail(pubRes.value.supportEmail);
          if (pubRes.value.supportPhone) setSupportPhone(pubRes.value.supportPhone);
          if (pubRes.value.businessAddress) setBusinessAddress(pubRes.value.businessAddress);
          setCashfreeEnabled(Boolean(pubRes.value.cashfreeEnabled));
          setCashfreeEnvironment(pubRes.value.cashfreeEnvironment === 'sandbox' ? 'sandbox' : 'production');
          if (pubRes.value.app_theme === 'netflix-red' || pubRes.value.app_theme === 'flopshow-gold') {
            setTheme(pubRes.value.app_theme as AppTheme);
          }
          if (pubRes.value.footerConfig) {
            const normFooter = normalizeFooterConfig(pubRes.value.footerConfig);
            setFooterConfig(normFooter);
            saveToStorage('flopshow_footer_config_v1', normFooter);
          }
          applyPublicCustomizationSettings(pubRes.value);
        }
      }

      if (adsRes.status === 'fulfilled' && adsRes.value) {
        const sig = JSON.stringify(adsRes.value);
        if (revisionChanged || sig !== lastAdsSigRef.current) {
          lastAdsSigRef.current = sig;
          setAdsConfig(adsRes.value);
          saveToStorage('flopshow_ads_config_v1', adsRes.value);
        }
      }

      if (curRes.status === 'fulfilled' && curRes.value) {
        if (curRes.value.configRevision) {
          lastConfigRevisionRef.current = curRes.value.configRevision;
        }
        const sig = JSON.stringify({
          updatedAt: curRes.value.updatedAt,
          configRevision: curRes.value.configRevision || null,
          mainHeroId: curRes.value.mainHeroId || null,
          heroCarouselIds: curRes.value.heroCarouselIds || [],
          rowOrder: curRes.value.rowOrder || [],
          top10Ids: curRes.value.top10Ids || [],
          top10PositionIndex: curRes.value.top10PositionIndex ?? 1,
          trendingTop3Ids: curRes.value.trendingTop3Ids || [],
          rows: curRes.value.rows || {},
        });
        if (revisionChanged || sig !== lastCurationSigRef.current) {
          lastCurationSigRef.current = sig;
          saveToStorage('flopshow_home_curation_cache_v1', curRes.value);
          saveToStorage(
            'flopshow_hero_carousel_ids',
            (curRes.value.heroCarouselIds ?? curRes.value.rows?.hero?.pinnedIds ?? []).slice(0, 6)
          );
          if (Array.isArray(curRes.value.top10Ids) && curRes.value.top10Ids.length > 0) {
            saveToStorage('flopshow_top10_ids', curRes.value.top10Ids.slice(0, 10));
          }
          if (typeof curRes.value.top10PositionIndex === 'number') {
            saveToStorage('flopshow_top10_position_index', curRes.value.top10PositionIndex);
          }
          window.dispatchEvent(new Event('flopshow_home_curation_updated'));
          window.dispatchEvent(new Event('flopshow_hero_updated'));
          window.dispatchEvent(new Event('flopshow_top10_updated'));
        }
      }

      if (catRes.status === 'fulfilled' && catRes.value) {
        lastHomeSyncAt = Date.now();
        const bootVal = catRes.value;
        const items = Array.isArray(bootVal) ? bootVal : (bootVal.items || []);
        const catalogSig = items
          .slice(0, 40)
          .map(i => `${i.id}:${i.title}:${i.price}:${i.trendingPosition || ''}:${i.isHero ? 1 : 0}:${i.posterUrl || ''}:${i.backdropUrl || ''}`)
          .join('|');
        const rowIdsSig = !Array.isArray(bootVal) && bootVal.rowItemIds
          ? Object.keys(bootVal.rowItemIds).length
          : 0;
        const sig = `${items.length}:${rowIdsSig}::${catalogSig}`;
        if (revisionChanged || sig !== lastCatalogSigRef.current) {
          lastCatalogSigRef.current = sig;
          if (!Array.isArray(bootVal)) {
            applyHomeBootstrap(bootVal);
          } else {
            setCatalog(items);
            writeCatalogCache(items);
          }
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void runSilentSync(false);
    }, 60_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !isInlinePlayerActiveRef.current && !activeMediaSourceRef.current) {
        void runSilentSync(true);
      }
    };
    const handleFocus = () => {
      if (document.hidden || isInlinePlayerActiveRef.current || activeMediaSourceRef.current) return;
      void runSilentSync(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  // Synchronize subscription status and purchases whenever user authentication changes
  useEffect(() => {
    refreshSubscriptionStatus();
    if (isAuthenticated) {
      syncPurchases();
    }
  }, [isAuthenticated, user?.id]);

  const mapBackendPurchasesToLocal = (backendPurchases: any[]): PurchaseRecord[] =>
    backendPurchases.map((p: any) => ({
      id: p.id,
      contentId: p.content_id || p.contentId,
      canonicalContentId: p.canonical_content_id || p.canonicalContentId || p.content_id || p.contentId,
      slug: p.slug || undefined,
      tmdbId: p.tmdb_id || p.tmdbId ? String(p.tmdb_id || p.tmdbId) : undefined,
      title: p.title || p.content_title || '',
      price: typeof p.amount_paid === 'number' ? p.amount_paid / 100 : (p.price || 0),
      purchasedAt: new Date(p.created_at || p.purchased_at || Date.now()).toLocaleString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
      }),
      expiresAt: p.expires_at || null,
      isExpired: Boolean(p.is_expired),
      daysRemaining: typeof p.days_remaining === 'number' ? p.days_remaining : null,
      contentType: p.content_type || p.type || 'movie',
      poster: p.poster || undefined
    }));

  const syncPurchases = async () => {
    try {
      const backendPurchases = await api.library.getPurchases();
      if (Array.isArray(backendPurchases)) {
        setPurchases(mapBackendPurchasesToLocal(backendPurchases));
      }
      if (isAuthenticated && !hasActiveSubscription) {
        void refreshUpgradeOffer();
      }
    } catch {
      // Keep existing purchases on network error
    }
  };

  const refreshUpgradeOffer = async (): Promise<UpgradeOfferUserStatus | null> => {
    if (!isAuthenticated || hasActiveSubscription) {
      setUpgradeOfferStatus(null);
      return null;
    }
    try {
      const res = await api.payments.getUpgradeOffer();
      if (res?.offer) {
        setUpgradeOfferStatus(res.offer);
        return res.offer;
      }
    } catch {
      // Non-fatal
    }
    return null;
  };

  useEffect(() => {
    if (isAuthenticated && !hasActiveSubscription) {
      void refreshUpgradeOffer();
    } else {
      setUpgradeOfferStatus(null);
    }
  }, [isAuthenticated, user?.id, hasActiveSubscription]);

  // Background tab / bfcache resume recovery + proactive session/entitlement refresh
  useEffect(() => {
    const recoverViewportInteractivity = () => {
      if (typeof document === 'undefined') return;
      if (!activeModal && !activeMediaSource) {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        document.body.style.pointerEvents = 'auto';
        document.documentElement.style.pointerEvents = 'auto';
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        recoverViewportInteractivity();
        if (isAuthenticated) {
          const token = tokenStorage.get();
          if (token) {
            api.auth.refresh().catch(() => { });
            refreshSubscriptionStatus().catch(() => { });
            syncPurchases().catch(() => { });
          }
        }
      }
    };

    const handlePageShow = () => {
      recoverViewportInteractivity();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    let interval: ReturnType<typeof setInterval> | null = null;
    if (isAuthenticated) {
      interval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const token = tokenStorage.get();
        if (token) {
          api.auth.refresh().catch(() => { });
        }
      }, 4 * 60 * 60 * 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [isAuthenticated, activeModal, activeMediaSource]);

  // Real-time entitlement polling:
  // When a user has a pending subscription or watch pass request,
  // poll every 5 seconds while visible so access activates immediately without reload
  useEffect(() => {
    if (!isAuthenticated) return;
    const hasPending = Boolean(pendingSubscription || (userWatchPasses?.pendingPasses && userWatchPasses.pendingPasses.length > 0));
    if (!hasPending) return;

    const pollTimer = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        await refreshSubscriptionStatus();
        await syncPurchases();
      } catch {
        // Ignore polling errors
      }
    }, 5000);

    return () => {
      clearInterval(pollTimer);
    };
  }, [isAuthenticated, Boolean(pendingSubscription), userWatchPasses?.pendingPasses?.length]);

  // Auto-dismiss paywall modal and toast when subscription/pass activates in real time
  useEffect(() => {
    if (isAuthenticated && (hasActiveSubscription || hasActiveWatchPass)) {
      if (activeModal === 'subscription' || activeModal === 'watchpass' || activeModal === 'plan_selector') {
        setActiveModal(null);
        showToast('Your access is now ACTIVE! Enjoy full catalog streaming.', 'success');
      }
    }
  }, [hasActiveSubscription, hasActiveWatchPass]);

  // Sync user-specific data to user-ID scoped localStorage
  useEffect(() => {
    if (isAuthenticated && user.id && user.id !== 'guest-user') {
      saveToStorage(`${PURCHASES_PREFIX}${user.id}`, purchases);
    }
  }, [purchases, isAuthenticated, user.id]);
  useEffect(() => {
    if (isAuthenticated && user.id && user.id !== 'guest-user') {
      saveToStorage(`${WATCHLIST_PREFIX}${user.id}`, myList);
    }
  }, [myList, isAuthenticated, user.id]);
  useEffect(() => {
    if (isAuthenticated && user.id && user.id !== 'guest-user') {
      writeContinueWatchingCache(user.id, watchProgress);
    }
  }, [watchProgress, isAuthenticated, user.id]);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'info', durationMs = 3200) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, durationMs);
  };

  const resetUserSessionState = (toastMessage?: string) => {
    tokenStorage.clear();
    setIsAuthenticated(false);
    setUser(GUEST_USER);
    setWalletBalance(0);
    setTransactions([]);
    setPurchases([]);
    setMyList([]);
    setWatchProgress([]);
    setUserWatchPasses({ activePasses: [], expiredPasses: [], pendingPasses: [] });
    setActiveWatchPass(null);
    setHasActiveWatchPass(false);
    setActiveSubscription(null);
    setPendingSubscription(null);
    setHasActiveSubscription(false);
    setEntitlementLoading(false);
    setUpgradeOfferStatus(null);
    setIsUpgradeOfferOpen(false);
    setIsRequestModalOpen(false);
    setIsApkRewardModalOpen(false);
    clearCachedEntitlement(user?.id);
    purgeUserStorage(user?.id, true);
    setActiveModal(null);
    setPurchaseTarget(null);
    setWatchPassTarget(null);
    setPlanSelectorTarget(null);
    setIsMobileMenuOpen(false);
    saveToStorage('flops_user', GUEST_USER);
    saveToStorage('user', GUEST_USER);
    saveToStorage('wallet_balance', 0);
    if (toastMessage) {
      showToast(toastMessage, 'info');
    }
  };

  const lastAuthExpiredNoticeRef = useRef(0);
  useEffect(() => {
    const handleAuthExpired = (evt: Event) => {
      const detail = (evt as CustomEvent<{ isAdmin?: boolean }>).detail;
      if (detail?.isAdmin) return;
      const now = Date.now();
      const shouldNotify = now - lastAuthExpiredNoticeRef.current > 4000;
      if (shouldNotify) lastAuthExpiredNoticeRef.current = now;
      resetUserSessionState(
        shouldNotify ? 'Your session expired. Please sign in again.' : undefined
      );
      setActiveModal('auth');
    };

    window.addEventListener('flopshow:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('flopshow:auth-expired', handleAuthExpired);
  }, [user?.id]);

  const updateUserPhone = (phone: string) => {
    setUser(prev => {
      const updated: User = { ...prev, phone };
      if (prev.id && prev.id !== 'guest-user') {
        saveToStorage('flops_user', updated);
        saveToStorage('user', updated);
      }
      return updated;
    });
  };

  // Auth actions
  const login = (
    userId: string,
    name: string,
    email: string,
    role: 'USER' | 'ADMIN' = 'USER',
    serverWalletBalance?: number,
    extraFields?: {
      phone?: string | null;
      is_super_admin?: boolean;
      permissions?: string[];
      status?: 'ACTIVE' | 'SUSPENDED';
      last_login_at?: string | null;
      appInstallReward?: {
        granted?: boolean;
        message?: string;
        expiresAt?: string | null;
        rewardLabel?: string;
        validityDisplay?: string;
        rewardType?: string;
        popupConfig?: RewardPopupConfig;
      };
    }
  ) => {
    const initials = name.trim().split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'U';
    const isSuper = Boolean(
      extraFields?.is_super_admin === true ||
      (extraFields as any)?.is_super_admin === 1 ||
      String(extraFields?.is_super_admin) === '1' ||
      String(extraFields?.is_super_admin).toLowerCase() === 'true' ||
      (email && email.toLowerCase() === 'ashukataria2005@gmail.com')
    );
    const perms = Array.isArray(extraFields?.permissions)
      ? extraFields!.permissions
      : (isSuper ? ['analytics', 'monetization', 'promos', 'payments', 'catalog', 'users', 'settings'] : (role === 'ADMIN' ? ['analytics', 'monetization', 'promos', 'payments', 'catalog', 'users', 'settings'] : []));

    if (role === 'ADMIN') {
      try {
        localStorage.removeItem('user');
        localStorage.removeItem('flopshow_auth_token');
      } catch { }
    }

    const newUser: User = {
      id: userId,   // Real backend UUID — never a client-generated timestamp ID
      name,
      email,
      phone: extraFields?.phone || null,
      avatarInitials: initials,
      joinedDate: formatCurrentDate(),
      role,
      is_super_admin: isSuper,
      permissions: perms,
      status: extraFields?.status || 'ACTIVE',
      last_login_at: extraFields?.last_login_at || null,
    };
    setUser(newUser);
    // Persist the real user so a browser refresh restores it correctly
    saveToStorage('flops_user', newUser);
    saveToStorage('user', newUser);
    setIsAuthenticated(true);
    const cachedEnt = readCachedEntitlement(userId);
    if (cachedEnt) {
      setHasActiveSubscription(cachedEnt.hasActiveSubscription);
      setActiveSubscription(cachedEnt.activeSubscription);
      setHasActiveWatchPass(cachedEnt.hasActiveWatchPass);
      setActiveWatchPass(cachedEnt.activeWatchPass);
      setEntitlementLoading(false);
    } else {
      setEntitlementLoading(true);
    }
    // Strictly reset user-specific library & history BEFORE fetching the new account's DB data
    setWalletBalance(typeof serverWalletBalance === 'number' ? serverWalletBalance : 0);
    setPurchases([]);
    setMyList([]);
    setWatchProgress([]);
    setTransactions([]);
    closeAuthModal();
    if (extraFields?.appInstallReward?.granted) {
      const rewardMsg =
        extraFields.appInstallReward.message || 'Your free reward has been activated!';
      openApkRewardModal(rewardMsg, extraFields.appInstallReward);
      void refreshSubscriptionStatus();
      void refreshWatchPassStatus();
      void syncPurchases();
    } else {
      showToast(`Signed in as ${name}`, 'success');
    }
    // Fetch authoritative purchases, watchlist, transactions & watch progress from Neon Postgres
    syncPurchases();
    syncTransactions();
    syncMyListFromBackend();
    syncProgressFromBackend(true);
  };

  const signup = (
    userId: string,
    name: string,
    email: string,
    serverWalletBalance?: number,
    phone?: string | null,
    appInstallReward?: {
      granted?: boolean;
      message?: string;
      expiresAt?: string | null;
      rewardLabel?: string;
      validityDisplay?: string;
      rewardType?: string;
      popupConfig?: RewardPopupConfig;
    }
  ) => {
    login(userId, name, email, 'USER', serverWalletBalance, {
      phone: phone || null,
      appInstallReward,
    });
    if (!appInstallReward?.granted) {
      showToast(`Account created! Welcome to FLOPSHOW.`, 'success');
    }
  };

  const logout = () => {
    api.auth.logout();
    resetUserSessionState('Signed out');
  };

  const logoutAllDevices = async () => {
    try {
      await api.auth.logoutAll();
    } catch {
      // Clear local session regardless of network response
    }
    tokenStorage.clear();
    setIsAuthenticated(false);
    setUser(GUEST_USER);
    setWalletBalance(0);
    setTransactions([]);
    setPurchases([]);
    setMyList([]);
    setWatchProgress([]);
    setUserWatchPasses({ activePasses: [], expiredPasses: [], pendingPasses: [] });
    setActiveWatchPass(null);
    setHasActiveWatchPass(false);
    setActiveSubscription(null);
    setPendingSubscription(null);
    setHasActiveSubscription(false);
    setEntitlementLoading(false);
    setUpgradeOfferStatus(null);
    setIsUpgradeOfferOpen(false);
    setIsRequestModalOpen(false);
    setIsApkRewardModalOpen(false);
    clearCachedEntitlement(user?.id);
    purgeUserStorage(user?.id, true);
    saveToStorage('flops_user', GUEST_USER);
    saveToStorage('user', GUEST_USER);
    saveToStorage('wallet_balance', 0);
    showToast('Signed out from all devices', 'info');
  };

  const updateProfile = (name: string, email: string, phone?: string | null) => {
    const initials = name.trim().split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || user.avatarInitials;
    const updated = {
      ...user,
      name,
      email,
      ...(phone !== undefined ? { phone } : {}),
      avatarInitials: initials,
    };
    setUser(updated);
    saveToStorage('flops_user', updated);
    saveToStorage('user', updated);
    showToast('Profile updated successfully', 'success');
  };

  // Sync transaction audit ledger from backend
  const syncTransactions = async () => {
    try {
      const res = await api.wallet.getTransactions(50);
      if (res?.transactions && Array.isArray(res.transactions)) {
        const mapped: WalletTransaction[] = res.transactions.map((t: any) => {
          const isCredit = t.type === 'RECHARGE' || t.type === 'REFUND';
          const amtRupees = typeof t.amount === 'number' ? t.amount / 100 : 0;
          return {
            id: t.id,
            timestamp: t.created_at
              ? new Date(t.created_at).toLocaleString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              })
              : formatCurrentDate(),
            title: t.description || (isCredit ? 'Wallet Recharge' : 'Content Purchase'),
            amount: amtRupees,
            type: isCredit ? 'credit' : 'debit',
            contentId: t.type === 'PURCHASE' ? t.reference_id : undefined,
            status: 'success',
          };
        });
        setTransactions(mapped);
      }
    } catch {
      // Keep existing transactions in state if network is unavailable
    }
  };

  const syncMyListFromBackend = async () => {
    try {
      const items = await api.library.getMyList();
      if (Array.isArray(items)) {
        setMyList(items.map(i => i.id));
      }
    } catch {
      // Keep current list if offline
    }
  };

  // Sync watch progress from backend database
  const syncProgressFromBackend = async (replaceWithServer = false) => {
    try {
      const records = await api.library.getAllProgress();
      if (records && Array.isArray(records)) {
        const serverProgress: WatchProgress[] = records.map((r: any) => ({
          contentId: r.content_id || r.contentId,
          contentType: r.episode_id ? 'series' : 'movie',
          title: r.title || '',
          posterUrl: r.poster || '',
          percent: typeof r.progress_percent === 'number' ? r.progress_percent : 0,
          currentTime: typeof r.current_time_seconds === 'number' ? r.current_time_seconds : 0,
          duration: typeof r.duration_seconds === 'number' ? r.duration_seconds : 0,
          episodeId: r.episode_id || undefined,
          completed: Boolean(r.completed === 1 || r.completed === true || r.progress_percent >= 90),
          updatedAt: r.updated_at || formatCurrentDate()
        }));

        if (replaceWithServer) {
          setWatchProgress(
            serverProgress
              .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
              .slice(0, 20)
          );
          return;
        }

        setWatchProgress(prev => {
          const map = new Map<string, WatchProgress>();
          const makeKey = (p: WatchProgress) => `${p.contentId}:${p.episodeId || 'movie'}`;

          for (const item of serverProgress) {
            map.set(makeKey(item), item);
          }
          for (const item of prev) {
            const key = makeKey(item);
            const existing = map.get(key);
            if (!existing || new Date(item.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
              map.set(key, item);
            }
          }
          return Array.from(map.values())
            .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
            .slice(0, 20);
        });
      }
    } catch {
      // Keep cached progress if offline
    }
  };


  // Wallet actions
  const rechargeWallet = async (amount: number) => {
    if (amount <= 0) return;

    try {
      const res = await api.wallet.recharge(amount);
      const serverBalance = res?.wallet?.balanceRupees ?? res?.wallet?.balance_rupees;
      const newBalance = typeof serverBalance === 'number' ? serverBalance : walletBalance + amount;
      setWalletBalance(newBalance);
      await syncTransactions();
      showToast(`Added ₹${amount} to wallet. Balance: ₹${newBalance}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Recharge failed', 'error');
    }
    closeRechargeModal();
  };


  // Purchases & Library
  const extractRawTmdbNumeric = (val?: string | number | null): string | null => {
    if (val === undefined || val === null) return null;
    const match = String(val).trim().match(/^(?:tmdb-(?:tv|movie)-)?(\d+)$/i);
    return match ? match[1] : null;
  };

  const isOwned = (contentId: string): boolean => {
    if (!plansEnabled) return true;
    const targetRawTmdb = extractRawTmdbNumeric(contentId);
    const catalogItem = catalog.find(
      c =>
        c.id === contentId ||
        (c as any).slug === contentId ||
        (targetRawTmdb &&
          (extractRawTmdbNumeric(c.tmdbId || (c as any).tmdb_id) === targetRawTmdb ||
            extractRawTmdbNumeric(c.id) === targetRawTmdb))
    );
    if (catalogItem && catalogItem.price === 0) return true; // Free items are always owned

    const targetKeys = new Set<string>([contentId]);
    if (targetRawTmdb) {
      targetKeys.add(targetRawTmdb);
      targetKeys.add(`tmdb-tv-${targetRawTmdb}`);
      targetKeys.add(`tmdb-movie-${targetRawTmdb}`);
    }
    if (catalogItem) {
      targetKeys.add(catalogItem.id);
      if ((catalogItem as any).slug) targetKeys.add(String((catalogItem as any).slug));
      const catTmdb = extractRawTmdbNumeric(catalogItem.tmdbId || (catalogItem as any).tmdb_id || catalogItem.id);
      if (catTmdb) {
        targetKeys.add(catTmdb);
        targetKeys.add(`tmdb-tv-${catTmdb}`);
        targetKeys.add(`tmdb-movie-${catTmdb}`);
      }
    }

    return purchases.some(p => {
      if (p.isExpired) return false;
      const pKeys = [p.contentId, p.canonicalContentId, p.slug, p.tmdbId].filter(Boolean) as string[];
      for (const pk of pKeys) {
        if (targetKeys.has(pk)) return true;
        const pRawTmdb = extractRawTmdbNumeric(pk);
        if (pRawTmdb && targetKeys.has(pRawTmdb)) return true;
      }
      return false;
    });
  };

  const getFreeEpisodeCount = (item?: ContentItem | null): number => {
    if (!item || item.type !== 'series') return 0;
    if (typeof item.freeEpisodesLimit === 'number' && !isNaN(item.freeEpisodesLimit)) {
      return Math.max(0, Math.floor(item.freeEpisodesLimit));
    }
    const overrides = freeEpisodesConfig?.seriesOverrides || {};
    const tmdb = item.tmdbId ? String(item.tmdbId).trim() : '';
    const slug = (item as any).slug ? String((item as any).slug).trim() : '';
    const matched =
      overrides[item.id] ||
      (slug ? overrides[slug] : undefined) ||
      (tmdb ? overrides[tmdb] : undefined) ||
      (tmdb ? overrides[`tmdb-tv-${tmdb}`] : undefined);
    if (matched && typeof matched.freeEpisodes === 'number') {
      return Math.max(0, Math.floor(matched.freeEpisodes));
    }
    return Math.max(0, Math.floor(freeEpisodesConfig?.globalFreeEpisodes || 0));
  };

  const isEpisodeFree = (item?: ContentItem | null, episodeIndex?: number): boolean => {
    if (!item) return false;
    if (item.isFree || item.price === 0) return true;
    if (item.type !== 'series') return false;
    const limit = getFreeEpisodeCount(item);
    if (limit <= 0) return false;
    if (typeof episodeIndex !== 'number' || episodeIndex < 0) return false;
    return episodeIndex < limit;
  };

  const canWatch = (item?: ContentItem | null): boolean => {
    if (!plansEnabled) return true;
    if (!item) return false;
    return Boolean(item.isFree || item.price === 0 || isOwned(item.id) || hasActiveSubscription || hasActiveWatchPass);
  };

  const buyContent = async (item: ContentItem): Promise<{ success: boolean; message: string }> => {
    // Prevent double charge if already actively owned
    if (isOwned(item.id)) {
      return {
        success: true,
        message: 'You already own this title.'
      };
    }

    try {
      const result = await api.purchases.buy(item.id);
      // Update wallet balance from backend
      if (typeof result.remainingBalanceRupees === 'number') {
        setWalletBalance(result.remainingBalanceRupees);
      }
      syncTransactions();

      // Format purchase entry with 30-day validity
      const newPurchaseEntry: PurchaseRecord = {
        id: (result as any).purchase?.id || `pur-${item.id}-${Date.now()}`,
        contentId: item.id,
        title: item.title,
        price: item.price,
        purchasedAt: new Date().toLocaleString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true
        }),
        expiresAt: (result as any).purchase?.expires_at || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        isExpired: false,
        daysRemaining: 30,
        contentType: item.type,
        poster: item.posterUrl
      };

      // Refetch purchases to get the updated list from backend
      try {
        const backendPurchases = await api.library.getPurchases();
        const localPurchases: PurchaseRecord[] = backendPurchases.map((p: any) => ({
          id: p.id,
          contentId: p.content_id || p.contentId,
          title: p.title || p.content_title || item.title,
          price: typeof p.amount_paid === 'number' ? p.amount_paid / 100 : (p.price || item.price),
          purchasedAt: new Date(p.created_at || p.purchased_at || Date.now()).toLocaleString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true
          }),
          expiresAt: p.expires_at || null,
          isExpired: Boolean(p.is_expired),
          daysRemaining: typeof p.days_remaining === 'number' ? p.days_remaining : null,
          contentType: p.content_type || item.type,
          poster: p.poster || item.posterUrl
        }));

        if (!localPurchases.some(p => p.contentId === item.id)) {
          localPurchases.unshift(newPurchaseEntry);
        }
        setPurchases(localPurchases);
      } catch {
        setPurchases(prev => [newPurchaseEntry, ...prev.filter(p => p.contentId !== item.id)]);
      }

      showToast(`Unlocked "${item.title}" for 1 Month! Enjoy streaming.`, 'success');
      void refreshUpgradeOffer().then(offer => {
        if (offer?.eligible && typeof window !== 'undefined') {
          const shownKey = `flopshow_upgrade_offer_shown_${offer.purchaseId || item.id}`;
          if (!sessionStorage.getItem(shownKey)) {
            sessionStorage.setItem(shownKey, '1');
            setTimeout(() => setIsUpgradeOfferOpen(true), 450);
          }
        }
      });
      return { success: true, message: 'Purchase complete.' };
    } catch (err: any) {
      if (err.status === 409) {
        // Backend confirms already actively owned
        if (!purchases.some(p => p.contentId === item.id && !p.isExpired)) {
          await syncPurchases();
        }
        return { success: true, message: 'You already own an active pass for this title.' };
      }
      return { success: false, message: err.message || 'Purchase failed' };
    }
  };

  // My List
  const inMyList = (contentId: string): boolean => {
    return myList.includes(contentId);
  };

  const toggleMyList = (contentId: string) => {
    const item = catalog.find(c => c.id === contentId);
    const title = item ? `"${item.title}"` : 'Title';

    if (inMyList(contentId)) {
      setMyList(prev => prev.filter(id => id !== contentId));
      showToast(`Removed ${title} from My List`, 'info');
    } else {
      setMyList(prev => [...prev, contentId]);
      showToast(`Added ${title} to My List`, 'success');
    }
    if (isAuthenticated) {
      api.library.toggleMyList(contentId).catch(() => {});
    }
  };

  // Watch Progress (Null-Safe Movie vs Episode Specific)
  const getProgress = (contentId: string, episodeId?: string): WatchProgress | undefined => {
    if (episodeId) {
      return watchProgress.find(p => p.contentId === contentId && p.episodeId === episodeId)
        || watchProgress.find(p => p.episodeId === episodeId);
    }
    // For movie or overall series:
    // If movie entry exists (no episodeId), return it
    const movieEntry = watchProgress.find(p => p.contentId === contentId && !p.episodeId);
    if (movieEntry) return movieEntry;
    // Otherwise return the latest progress for this content (e.g. series most recent episode)
    return watchProgress.find(p => p.contentId === contentId);
  };

  const saveWatchProgress = (progressData: Omit<WatchProgress, 'updatedAt'>) => {
    const isCompleted = progressData.completed !== undefined
      ? progressData.completed
      : (progressData.percent >= 90);

    const entry: WatchProgress = {
      ...progressData,
      completed: isCompleted,
      updatedAt: new Date().toISOString()
    };

    setWatchProgress(prev => {
      const filtered = prev.filter(p => {
        if (progressData.episodeId) {
          return !(p.contentId === progressData.contentId && p.episodeId === progressData.episodeId);
        }
        return !(p.contentId === progressData.contentId && !p.episodeId);
      });
      const updated = [entry, ...filtered].slice(0, 20);
      if (isAuthenticated && user.id && user.id !== 'guest-user') {
        writeContinueWatchingCache(user.id, updated);
      }
      return updated;
    });
  };

  // Determine current season's episodes for Previous / Next Episode navigation
  const currentSeasonEpisodes = React.useMemo(() => {
    if (!activePlayerContent || activePlayerContent.type !== 'series' || !activeEpisode) {
      return [];
    }
    const season = activePlayerContent.seasons?.find(s => s.seasonNumber === activeEpisode.seasonNumber);
    return season?.episodes || [];
  }, [activePlayerContent, activeEpisode]);

  const currentEpisodeIndex = React.useMemo(() => {
    if (!activeEpisode || currentSeasonEpisodes.length === 0) return -1;
    return currentSeasonEpisodes.findIndex(e => e.id === activeEpisode.id);
  }, [activeEpisode, currentSeasonEpisodes]);

  const hasPrevEpisode = currentEpisodeIndex > 0;
  const hasNextEpisode = currentEpisodeIndex >= 0 && currentEpisodeIndex < currentSeasonEpisodes.length - 1;

  const playPrevEpisode = () => {
    if (hasPrevEpisode && activePlayerContent) {
      const prevEp = currentSeasonEpisodes[currentEpisodeIndex - 1];
      if (prevEp) {
        startPlaying(activePlayerContent, prevEp);
      }
    }
  };

  const playNextEpisode = () => {
    if (hasNextEpisode && activePlayerContent) {
      const nextEp = currentSeasonEpisodes[currentEpisodeIndex + 1];
      if (nextEp) {
        startPlaying(activePlayerContent, nextEp);
      }
    }
  };

  // Real Media Player controls (Source Engine v2 + direct catalog media fallback)
  const startPlaying = async (
    content: ContentItem,
    episode?: Episode,
    skipOwnershipCheck?: boolean,
    options?: { onInlineSource?: (source: MediaPlayerSource) => void }
  ) => {
    setActivePlayerContent(content);

    let ep = episode;
    let subtitle = '';
    let sourceUrl = '';
    let episodeId = episode?.id;
    let activeMaxResolution: '720p' | '1080p' | undefined = undefined;
    let activeDownloadAllowed: boolean | undefined = undefined;
    let activeSubtitles: Array<{ id?: string; label: string; language: string; url: string; format?: string }> | undefined = undefined;
    let activeAudioTracks: Array<{ index: number; label: string; language: string; name?: string; groupId?: string; isDefault?: boolean; url?: string }> | undefined = undefined;
    let resolvedTmdbId: string | undefined = content.tmdbId || content.tmdb_id;
    let activeFormat: 'hls' | 'mp4' | 'iframe' | undefined = undefined;
    let extractedServers: PlayerServerOption[] = [];
    let preferredServerId = 'direct';

    const resolveSourcesFromEngine = async (
      contentId: string,
      mediaType: 'movie' | 'tv',
      tmdbIdCandidate?: string,
      season = 1,
      episodeNum = 1,
      episodeIdParam?: string,
      progressSeconds = 0
    ): Promise<{
      mode: 'hls' | 'mp4' | 'iframe';
      tmdbId?: string;
      directUrl?: string;
      directKind?: 'hls' | 'mp4' | 'iframe' | null;
      servers: PlayerServerOption[];
      selectedId: string;
      selectedUrl: string;
    }> => {
      try {
        const authRes = await api.sources.authorizeStream({
          contentId,
          season,
          episode: episodeNum,
          episodeId: episodeIdParam,
          progress: Math.floor(progressSeconds),
        });
        const mappedServers: PlayerServerOption[] = (authRes.sources || []).map((item) => ({
          id: item.id,
          label: item.label,
          provider: item.provider,
          quality: item.quality,
          kind: item.kind,
          url: item.url,
          ...(item.isFallback ? { isFallback: true } : {}),
        }));
        return {
          mode: authRes.directKind || mappedServers[0]?.kind || 'iframe',
          tmdbId: authRes.tmdbId || tmdbIdCandidate,
          directUrl: authRes.directUrl || undefined,
          directKind: authRes.directKind,
          servers: mappedServers,
          selectedId: mappedServers[0]?.id || '',
          selectedUrl: authRes.directUrl || mappedServers[0]?.url || '',
        };
      } catch (authErr: any) {
        if (authErr?.status === 401 || authErr?.status === 403 || authErr?.status === 429) {
          throw authErr;
        }
        const lookupId =
          tmdbIdCandidate && /^\d+$/.test(String(tmdbIdCandidate).trim())
            ? String(tmdbIdCandidate).trim()
            : contentId;

        const remoteCfg = getCachedRemoteStreamConfig();
        const servers = buildProviderChain(lookupId, mediaType, season, episodeNum, {
          imdbId: content.extendedDetails?.imdbId,
          customProviders: fromRemoteStreamConfig(remoteCfg).providers,
          forceLegacyVidPrime: remoteCfg.featureFlags.forceLegacyVidPrime,
          enableHindiPrimaryProvider: remoteCfg.featureFlags.enableHindiPrimaryProvider,
        }).map((item) => ({
          id: item.id,
          label: item.label,
          provider: item.provider,
          quality: item.quality,
          kind: item.kind,
          url: item.url,
          ...(item.isFallback ? { isFallback: true } : {}),
        }));
        return {
          mode: 'iframe',
          tmdbId: lookupId,
          servers,
          selectedId: servers[0]?.id || '',
          selectedUrl: servers[0]?.url || '',
        };
      }
    };

    try {
      if (content.type === 'series') {
      // If no specific episode was provided, try to find from progress or first season episode
      if (!ep) {
        if (!content.seasons || content.seasons.length === 0) {
          try {
            const full = await api.content.getDetails(content.id);
            if (full?.seasons && full.seasons.length > 0) {
              content = full;
              resolvedTmdbId = full.tmdbId || full.tmdb_id || resolvedTmdbId;
              setActivePlayerContent(full);
            }
          } catch {
            // Keep existing content
          }
        }

        const seriesProgress = watchProgress.filter(p => p.contentId === content.id && p.episodeId);
        const activeEpProgress = seriesProgress.find(p => !p.completed && (p.percent || 0) < 90) || seriesProgress[0];
        if (activeEpProgress?.episodeId && content.seasons) {
          ep = content.seasons.flatMap(s => s.episodes).find(e => e.id === activeEpProgress.episodeId);
        }
        if (!ep && content.seasons && content.seasons.length > 0) {
          for (const s of content.seasons) {
            if (s.episodes && s.episodes.length > 0) {
              const sorted = [...s.episodes].sort(
                (a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0)
              );
              ep = sorted[0];
              break;
            }
          }
        }
      }

      if (!ep) {
        exitLandscapeFullscreen();
        showToast(`No episodes are currently available for "${content.title}".`, 'info');
        return;
      }

      setActiveEpisode(ep);
      const cleanEpTitle = ep.title ? ep.title.replace(/^Episode\s*\d+\s*[:\-]\s*/i, '').trim() : '';
      subtitle = `S${ep.seasonNumber} E${ep.episodeNumber}: ${cleanEpTitle || ep.title}`;
      episodeId = ep.id;

      // Priority 1: Admin-configured episode media
      try {
        const mediaRes = await api.media.getEpisodeMedia(ep.id, 'MAIN');
        if (mediaRes?.url && mediaRes.url.trim() !== '') {
          sourceUrl = mediaRes.url;
        }
        if (mediaRes?.subtitles) {
          activeSubtitles = mediaRes.subtitles;
        }
        if (mediaRes?.maxResolution) {
          activeMaxResolution = mediaRes.maxResolution;
        }
        if (typeof mediaRes?.downloadAllowed === 'boolean') {
          activeDownloadAllowed = mediaRes.downloadAllowed;
        }
      } catch (err: any) {
        if (plansEnabled && (err?.code === 'SUBSCRIPTION_REQUIRED' || (monetizationMode === 'SUBSCRIPTION' && (err?.code === 'PURCHASE_REQUIRED' || err?.status === 403)))) {
          exitLandscapeFullscreen();
          showToast('Subscribe or get a Watch Pass to watch this title', 'info');
          openPlanSelector(content);
          return;
        }
        if (plansEnabled && (err?.code === 'PURCHASE_REQUIRED' || err?.status === 403)) {
          const allFlatEps = (content.seasons || []).flatMap(s => s.episodes || []);
          const currentEpId = ep?.id;
          const epIdx = currentEpId ? allFlatEps.findIndex(e => e.id === currentEpId) : -1;
          const freeEpAllowed = epIdx >= 0 ? isEpisodeFree(content, epIdx) : false;
          if (!skipOwnershipCheck && !freeEpAllowed && !isOwned(content.id) && !content.isFree) {
            exitLandscapeFullscreen();
            showToast('Subscribe or get a Watch Pass to watch this title', 'info');
            openPlanSelector(content);
            return;
          }
        }
        if (ep.videoUrl && ep.videoUrl.trim() !== '') {
          sourceUrl = ep.videoUrl;
        }
      }

      if (content.trailerUrl && sourceUrl === content.trailerUrl) {
        sourceUrl = '';
      }
      if (isDemoStreamUrl(sourceUrl) || isLegacyOrInvalidPlaybackUrl(sourceUrl)) {
        sourceUrl = '';
      }

      // Source Engine v2 resolution (always query normalized providers; prioritize direct admin URL if set)
      const epSavedProg = getProgress(content.id, ep.id);
      const epProgressSec = epSavedProg && !epSavedProg.completed && (epSavedProg.percent || 0) < 90
        ? Math.floor(epSavedProg.currentTime || 0)
        : 0;
      const resolvedStream = await resolveSourcesFromEngine(
        content.id,
        'tv',
        resolvedTmdbId,
        ep.seasonNumber || 1,
        ep.episodeNumber || 1,
        ep.id,
        epProgressSec
      );
      if (resolvedStream.tmdbId) resolvedTmdbId = resolvedStream.tmdbId;
      if (resolvedStream.servers.length > 0) {
        extractedServers = resolvedStream.servers;
      }
      if (!sourceUrl && resolvedStream.directUrl) {
        sourceUrl = resolvedStream.directUrl;
      }

      if (!sourceUrl || sourceUrl.trim() === '') {
        if (resolvedStream.selectedUrl) {
          sourceUrl = resolvedStream.selectedUrl;
          activeFormat = resolvedStream.mode;
          preferredServerId = resolvedStream.selectedId;
        }
      } else {
        const resolvedDirect = resolveMediaUrl(sourceUrl, API_BASE_URL);
        const directAdminFmt: 'hls' | 'mp4' | 'iframe' = resolvedDirect.toLowerCase().includes('.m3u8')
          ? 'hls'
          : isDirectMediaStreamUrl(resolvedDirect)
            ? 'mp4'
            : 'iframe';
        extractedServers = [
          {
            id: 'direct',
            label: 'Direct HD',
            provider: 'direct',
            quality: activeMaxResolution || '1080p',
            kind: directAdminFmt,
            url: resolvedDirect,
          },
          ...extractedServers,
        ];
        preferredServerId = 'direct';
        activeFormat = directAdminFmt;
      }

      if (!sourceUrl || sourceUrl.trim() === '' || isDemoStreamUrl(sourceUrl)) {
        exitLandscapeFullscreen();
        showToast(`No playable video is currently configured for Episode ${ep.episodeNumber}: "${ep.title}".`, 'info');
        return;
      }
    } else {
      setActiveEpisode(null);

      // Priority 1: Admin-configured movie media
      try {
        const mediaRes = await api.media.getContentMedia(content.id, 'MAIN');
        if (mediaRes?.url && mediaRes.url.trim() !== '') {
          sourceUrl = mediaRes.url;
        }
        if (mediaRes?.subtitles) {
          activeSubtitles = mediaRes.subtitles;
        }
        if (mediaRes?.maxResolution) {
          activeMaxResolution = mediaRes.maxResolution;
        }
        if (typeof mediaRes?.downloadAllowed === 'boolean') {
          activeDownloadAllowed = mediaRes.downloadAllowed;
        }
      } catch (err: any) {
        if (plansEnabled && (err?.code === 'SUBSCRIPTION_REQUIRED' || (monetizationMode === 'SUBSCRIPTION' && (err?.code === 'PURCHASE_REQUIRED' || err?.status === 403)))) {
          exitLandscapeFullscreen();
          showToast('Subscribe or get a Watch Pass to watch this title', 'info');
          openPlanSelector(content);
          return;
        }
        if (plansEnabled && (err?.code === 'PURCHASE_REQUIRED' || err?.status === 403)) {
          if (!skipOwnershipCheck && !isOwned(content.id) && !content.isFree) {
            exitLandscapeFullscreen();
            showToast('Subscribe or get a Watch Pass to watch this title', 'info');
            openPlanSelector(content);
            return;
          }
        }
        if (content.videoUrl && content.videoUrl.trim() !== '') {
          sourceUrl = content.videoUrl;
        }
      }

      if (content.trailerUrl && sourceUrl === content.trailerUrl) {
        sourceUrl = '';
      }
      if (isDemoStreamUrl(sourceUrl) || isLegacyOrInvalidPlaybackUrl(sourceUrl)) {
        sourceUrl = '';
      }

      // Source Engine v2 resolution
      const movieSavedProg = getProgress(content.id);
      const movieProgressSec = movieSavedProg && !movieSavedProg.completed && (movieSavedProg.percent || 0) < 90
        ? Math.floor(movieSavedProg.currentTime || 0)
        : 0;
      const resolvedStream = await resolveSourcesFromEngine(
        content.id,
        'movie',
        resolvedTmdbId,
        1,
        1,
        undefined,
        movieProgressSec
      );
      if (resolvedStream.tmdbId) resolvedTmdbId = resolvedStream.tmdbId;
      if (resolvedStream.servers.length > 0) {
        extractedServers = resolvedStream.servers;
      }
      if (!sourceUrl && resolvedStream.directUrl) {
        sourceUrl = resolvedStream.directUrl;
      }

      if (!sourceUrl || sourceUrl.trim() === '') {
        if (resolvedStream.selectedUrl) {
          sourceUrl = resolvedStream.selectedUrl;
          activeFormat = resolvedStream.mode;
          preferredServerId = resolvedStream.selectedId;
        }
      } else {
        const resolvedDirect = resolveMediaUrl(sourceUrl, API_BASE_URL);
        const directAdminFmt: 'hls' | 'mp4' | 'iframe' = resolvedDirect.toLowerCase().includes('.m3u8')
          ? 'hls'
          : isDirectMediaStreamUrl(resolvedDirect)
            ? 'mp4'
            : 'iframe';
        extractedServers = [
          {
            id: 'direct',
            label: 'Direct HD',
            provider: 'direct',
            quality: activeMaxResolution || '1080p',
            kind: directAdminFmt,
            url: resolvedDirect,
          },
          ...extractedServers,
        ];
        preferredServerId = 'direct';
        activeFormat = directAdminFmt;
      }

      if (!sourceUrl || sourceUrl.trim() === '' || isDemoStreamUrl(sourceUrl)) {
        exitLandscapeFullscreen();
        showToast(`No playable video is currently configured for "${content.title}".`, 'info');
        return;
      }
    }

    const resolvedUrl = resolveMediaUrl(sourceUrl, API_BASE_URL);
    const progress = ep ? getProgress(content.id, ep.id) : getProgress(content.id);

      // If item was already completed (>= 90%), restart from beginning (0s); otherwise resume exact position
      const resumeTime = (progress && !progress.completed && (progress.percent || 0) < 90) ? (progress.currentTime || 0) : 0;

      const mediaSourcePayload: MediaPlayerSource = {
        title: content.title,
        subtitle,
        mediaType: 'MAIN',
        url: resolvedUrl,
        poster: ep?.thumbnailUrl || content.backdropUrl || content.posterUrl,
        contentId: content.id,
        episodeId,
        initialTimeSeconds: resumeTime,
        maxResolution: activeMaxResolution,
        downloadAllowed: activeDownloadAllowed,
        format: activeFormat,
        tmdbId: resolvedTmdbId,
        seasonNumber: ep?.seasonNumber,
        episodeNumber: ep?.episodeNumber,
        servers: extractedServers.length > 0 ? extractedServers : undefined,
        activeServerId: preferredServerId,
        audioTracks: activeAudioTracks,
        subtitles: activeSubtitles
      };

      if (options?.onInlineSource) {
        options.onInlineSource(mediaSourcePayload);
      } else {
        setActiveMediaSource(mediaSourcePayload);
      }
    } catch (playErr: any) {
      exitLandscapeFullscreen();
      if (playErr?.status === 401) {
        showToast('Please sign in to watch this title.', 'info');
        openAuthModal();
      } else if (playErr?.status === 403) {
        showToast(playErr?.message || 'Subscribe or get a Watch Pass to watch this title', 'info');
        openPlanSelector(content);
      } else {
        showToast(playErr?.message || 'Unable to start playback. Please try again.', 'error');
      }
    }
  };

  const playTrailer = async (content: ContentItem) => {
    let trailerUrl = content.trailerUrl || '';

    try {
      const mediaRes = await api.media.getContentMedia(content.id, 'TRAILER');
      if (mediaRes?.url) trailerUrl = mediaRes.url;
    } catch {
      // Keep item trailerUrl
    }

    if (!trailerUrl || trailerUrl.trim() === '') {
      exitLandscapeFullscreen();
      showToast(`Trailer is not currently available for "${content.title}".`, 'info');
      return;
    }

    setActiveMediaSource({
      title: `${content.title} (Official Trailer)`,
      mediaType: 'TRAILER',
      url: resolveMediaUrl(trailerUrl, API_BASE_URL),
      poster: content.backdropUrl || content.posterUrl,
      contentId: content.id
    });
  };

  const playMedia = (source: MediaPlayerSource) => {
    setActiveMediaSource(source);
  };

  const closePlayer = () => {
    exitLandscapeFullscreen();
    setActivePlayerContent(null);
    setActiveEpisode(null);
    setActiveMediaSource(null);
  };

  // Modal controls
  const openPurchaseModal = (item: ContentItem) => {
    setPurchaseTarget(item);
    setActiveModal('purchase');
  };

  const closePurchaseModal = () => {
    setActiveModal(null);
    setPurchaseTarget(null);
  };

  const openRechargeModal = () => {
    setActiveModal('recharge');
  };

  const closeRechargeModal = () => {
    setActiveModal(null);
  };

  const openAuthModal = () => {
    setActiveModal('auth');
  };

  const closeAuthModal = () => {
    setActiveModal(null);
  };

  const closeAllOverlays = () => {
    setIsMobileMenuOpen(false);
    setActiveModal(null);
    setPlanSelectorTarget(null);
    setWatchPassTarget(null);
    setPurchaseTarget(null);
    setIsUpgradeOfferOpen(false);
    setIsRequestModalOpen(false);
    setIsInlinePlayerActive(false);
    if (activeMediaSource) {
      closePlayer();
    }
  };

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme,
        catalog,
        homeRowItemIds,
        catalogLoading,
        refreshCatalog,
        user,
        isAuthenticated,
        login,
        signup,
        logout,
        logoutAllDevices,
        updateProfile,
        updateUserPhone,
        walletBalance,
        transactions,
        rechargeWallet,
        syncTransactions,
        purchases,
        isOwned,
        buyContent,
        syncPurchases,
        myList,
        inMyList,
        toggleMyList,
        watchProgress,
        getProgress,
        saveWatchProgress,
        activeModal,
        purchaseTarget,
        watchPassTarget,
        planSelectorTarget,
        openPlanSelector,
        closePlanSelector,
        openPurchaseModal,
        closePurchaseModal,
        openRechargeModal,
        closeRechargeModal,
        openAuthModal,
        closeAuthModal,
        openSubscriptionModal,
        closeSubscriptionModal,
        openWatchPassModal,
        closeWatchPassModal,
        isMobileMenuOpen,
        setIsMobileMenuOpen,
        openMobileMenu,
        closeMobileMenu,
        toggleMobileMenu,
        closeAllOverlays,
        prefetchItemDetails,
        apkDownloadUrl,
        supportEmail,
        supportPhone,
        businessAddress,
        cashfreeEnabled,
        cashfreeEnvironment,
        footerConfig,
        setFooterConfig,
        freeEpisodesConfig,
        getFreeEpisodeCount,
        isEpisodeFree,
        detailsPageLayout,
        bottomNavConfig,
        startupSplashConfig,
        setStartupSplashConfig,
        startupSplashLoadedFromServer,
        appBrandingIconUrl,
        setAppBrandingIconUrl,
        upgradeOfferConfig,
        upgradeOfferStatus,
        refreshUpgradeOffer,
        isUpgradeOfferOpen,
        openUpgradeOffer,
        closeUpgradeOffer,
        isRequestModalOpen,
        openRequestModal,
        closeRequestModal,
        isApkRewardModalOpen,
        apkRewardMessage,
        apkRewardMeta,
        rewardPopupConfig,
        openApkRewardModal,
        closeApkRewardModal,
        plansCatalog,
        isInlinePlayerActive,
        setIsInlinePlayerActive,
        watchPassInitialPlan,
        watchPassInitialStep,
        subscriptionTargetPlan,
        subscriptionTargetStep,
        adsConfig,
        plansEnabled,
        setPlansEnabled,
        canWatch,
        monetizationMode,
        defaultMoviePrice,
        defaultSeriesPrice,
        currencySymbol,
        watchPassPlans,
        subscriptionPlans,
        activeSubscription,
        pendingSubscription,
        hasActiveSubscription,
        activeWatchPass,
        activeWatchPasses: userWatchPasses.activePasses,
        hasActiveWatchPass,
        entitlementLoading,
        userWatchPasses,
        refreshMonetizationConfig,
        refreshSubscriptionStatus,
        refreshWatchPassStatus,
        submitSubscriptionRequest,
        activePlayerContent,
        activeEpisode,
        activeMediaSource,
        startPlaying,
        playTrailer,
        playMedia,
        closePlayer,
        hasNextEpisode,
        hasPrevEpisode,
        playNextEpisode,
        playPrevEpisode,
        toasts,
        showToast,
        updateAvailable,
        dismissUpdatePrompt,
        applyAppUpdate,
        sessionLoading,
        searchHistory,
        addSearchHistory,
        removeSearchHistoryItem,
        clearSearchHistory
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
