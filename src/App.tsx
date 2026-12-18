import React, { useState, useEffect, useRef, Suspense } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { api, API_BASE_URL } from './services/api';
import { Header } from './components/navigation/Header';
import { BottomNav } from './components/navigation/BottomNav';
import { DiscoverPage } from './pages/DiscoverPage';
import { SearchPage } from './pages/SearchPage';
import { PurchaseModal } from './components/purchase/PurchaseModal';
import { SubscriptionModal } from './components/subscription/SubscriptionModal';
import { WatchPassModal } from './components/watchpass/WatchPassModal';
import { AuthModal } from './components/auth/AuthModal';
import { PlanSelectionModal } from './components/plans/PlanSelectionModal';
import { StartupSplashOverlay } from './components/common/StartupSplashOverlay';
import { AppInstallPromoModal } from './components/common/AppInstallPromoModal';
import { ApkRewardCelebrationModal } from './components/common/ApkRewardCelebrationModal';
import {
  clearStartupSplashSessionSeen,
  coerceSplashEnabled,
  evaluateStartupSplashGateFromBrowser,
  readStartupSplashSessionSeen,
} from './utils/startupSplashGate';
import { UpgradeOfferModal } from './components/common/UpgradeOfferModal';
import { RequestContentModal } from './components/common/RequestContentModal';
import { Footer } from './components/common/Footer';
import { ContentItem } from './types/content';
import { CheckCircle2, AlertCircle, Info, Crown, RefreshCw, X } from 'lucide-react';

function lazyNamed<T extends React.ComponentType<any>, K extends string>(
  loader: () => Promise<Record<K, T>>,
  exportName: K
): React.LazyExoticComponent<T> {
  return React.lazy(() =>
    loader()
      .then(mod => ({ default: mod[exportName] }))
      .catch(async (err) => {
        // Retry dynamic chunk fetch once in case of transient network or fresh deploy chunk rotation
        await new Promise(r => setTimeout(r, 250));
        try {
          const retryMod = await loader();
          return { default: retryMod[exportName] };
        } catch {
          throw err;
        }
      })
  );
}

const DetailsPage = lazyNamed(() => import('./pages/DetailsPage'), 'DetailsPage');
const LibraryPage = lazyNamed(() => import('./pages/LibraryPage'), 'LibraryPage');
const PlansPage = lazyNamed(() => import('./pages/PlansPage'), 'PlansPage');
const ProfilePage = lazyNamed(() => import('./pages/ProfilePage'), 'ProfilePage');
const PaymentHistoryPage = lazyNamed(() => import('./pages/PaymentHistoryPage'), 'PaymentHistoryPage');
const BonusHubPage = lazyNamed(() => import('./pages/BonusHubPage'), 'BonusHubPage');
const RewardsPage = lazyNamed(() => import('./pages/RewardsPage'), 'RewardsPage');
const MediaPlayer = lazyNamed(() => import('./components/player/MediaPlayer'), 'MediaPlayer');
const PlayerShowcase = lazyNamed(() => import('./components/player/PlayerShowcase'), 'PlayerShowcase');
const CashfreeCallbackPage = lazyNamed(() => import('./pages/CashfreeCallbackPage'), 'CashfreeCallbackPage');

const AboutPage = lazyNamed(() => import('./pages/legal/AboutPage'), 'AboutPage');
const PublicPricingPage = lazyNamed(() => import('./pages/legal/PublicPricingPage'), 'PublicPricingPage');
const ContactPage = lazyNamed(() => import('./pages/legal/ContactPage'), 'ContactPage');
const PrivacyPolicyPage = lazyNamed(() => import('./pages/legal/PrivacyPolicyPage'), 'PrivacyPolicyPage');
const TermsPage = lazyNamed(() => import('./pages/legal/TermsPage'), 'TermsPage');
const RefundPolicyPage = lazyNamed(() => import('./pages/legal/RefundPolicyPage'), 'RefundPolicyPage');

// Admin Panel chunks — excluded from consumer initial JS bundle
const AdminLayout = lazyNamed(() => import('./pages/admin/AdminLayout'), 'AdminLayout');
const AdminDashboardPage = lazyNamed(() => import('./pages/admin/AdminDashboardPage'), 'AdminDashboardPage');
const AdminContentPage = lazyNamed(() => import('./pages/admin/AdminContentPage'), 'AdminContentPage');
const AdminContentEditorPage = lazyNamed(() => import('./pages/admin/AdminContentEditorPage'), 'AdminContentEditorPage');
const AdminUsersPage = lazyNamed(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const AdminTransactionsPage = lazyNamed(() => import('./pages/admin/AdminTransactionsPage'), 'AdminTransactionsPage');
const AdminGenresPage = lazyNamed(() => import('./pages/admin/AdminGenresPage'), 'AdminGenresPage');
const AdminSettingsPage = lazyNamed(() => import('./pages/admin/AdminSettingsPage'), 'AdminSettingsPage');
const AdminServersPage = lazyNamed(() => import('./pages/admin/AdminServersPage'), 'AdminServersPage');
const AdminFooterPage = lazyNamed(() => import('./pages/admin/AdminFooterPage'), 'AdminFooterPage');
const AdminPromoCodesPage = lazyNamed(() => import('./pages/admin/AdminPromoCodesPage'), 'AdminPromoCodesPage');
const AdminQuickAddPage = lazyNamed(() => import('./pages/admin/AdminQuickAddPage'), 'AdminQuickAddPage');
const AdminHeroPage = lazyNamed(() => import('./pages/admin/AdminHeroPage'), 'AdminHeroPage');
const AdminTop10Page = lazyNamed(() => import('./pages/admin/AdminTop10Page'), 'AdminTop10Page');
const AdminSpotlightPage = lazyNamed(() => import('./pages/admin/AdminSpotlightPage'), 'AdminSpotlightPage');
const AdminAdsPage = lazyNamed(() => import('./pages/admin/AdminAdsPage'), 'AdminAdsPage');
const AdminPaymentsPage = lazyNamed(() => import('./pages/admin/AdminPaymentsPage'), 'AdminPaymentsPage');
const AdminUpiSettingsPage = lazyNamed(() => import('./pages/admin/AdminUpiSettingsPage'), 'AdminUpiSettingsPage');
const AdminFinancePage = lazyNamed(() => import('./pages/admin/AdminFinancePage'), 'AdminFinancePage');
const AdminFreeContentPage = lazyNamed(() => import('./pages/admin/AdminFreeContentPage'), 'AdminFreeContentPage');
const AdminResetPage = lazyNamed(() => import('./pages/admin/AdminResetPage'), 'AdminResetPage');
const AdminMonetizationPage = lazyNamed(() => import('./pages/admin/AdminMonetizationPage'), 'AdminMonetizationPage');
const AdminWatchPassPage = lazyNamed(() => import('./pages/admin/AdminWatchPassPage'), 'AdminWatchPassPage');
const AdminAnalyticsPage = lazyNamed(() => import('./pages/admin/AdminAnalyticsPage'), 'AdminAnalyticsPage');
const AdminPlansPricingPage = lazyNamed(() => import('./pages/admin/AdminPlansPricingPage'), 'AdminPlansPricingPage');
const AdminAdministratorsPage = lazyNamed(() => import('./pages/admin/AdminAdministratorsPage'), 'AdminAdministratorsPage');
const AdminSecurityPage = lazyNamed(() => import('./pages/admin/AdminSecurityPage'), 'AdminSecurityPage');
const AdminIngestionPage = lazyNamed(() => import('./pages/admin/AdminIngestionPage'), 'AdminIngestionPage');
const AdminBulkImporterPage = lazyNamed(() => import('./pages/admin/AdminBulkImporterPage'), 'AdminBulkImporterPage');
const AdminTelegramBotPage = lazyNamed(() => import('./pages/admin/AdminTelegramBotPage'), 'AdminTelegramBotPage');
const AdminHomeCurationPage = lazyNamed(() => import('./pages/admin/AdminHomeCurationPage'), 'AdminHomeCurationPage');
const AdminTrendingTop3Page = lazyNamed(() => import('./pages/admin/AdminTrendingTop3Page'), 'AdminTrendingTop3Page');
const AdminFreeEpisodesPage = lazyNamed(() => import('./pages/admin/AdminFreeEpisodesPage'), 'AdminFreeEpisodesPage');
const AdminDetailsLayoutPage = lazyNamed(() => import('./pages/admin/AdminDetailsLayoutPage'), 'AdminDetailsLayoutPage');
const AdminBottomNavPage = lazyNamed(() => import('./pages/admin/AdminBottomNavPage'), 'AdminBottomNavPage');
const AdminSplashBannerPage = lazyNamed(() => import('./pages/admin/AdminSplashBannerPage'), 'AdminSplashBannerPage');
const AdminAppIconPage = lazyNamed(() => import('./pages/admin/AdminAppIconPage'), 'AdminAppIconPage');
const AdminRewardsPage = lazyNamed(() => import('./pages/admin/AdminRewardsPage'), 'AdminRewardsPage');
const AdminOtpSettingsPage = lazyNamed(() => import('./pages/admin/AdminOtpSettingsPage'), 'AdminOtpSettingsPage');
const AdminContentRequestsPage = lazyNamed(() => import('./pages/admin/AdminContentRequestsPage'), 'AdminContentRequestsPage');

const RouteFallback: React.FC = () => (
  <div style={{ minHeight: '60vh', backgroundColor: '#07070A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <div
      style={{
        width: '34px',
        height: '34px',
        borderRadius: '50%',
        border: '3px solid rgba(255,255,255,0.1)',
        borderTopColor: 'var(--brand-gold, #F5A623)',
        animation: 'spin 0.8s linear infinite',
      }}
    />
  </div>
);

/**
 * Map browser pathname to app tab state
 */
function pathToTab(pathname: string): { tab: string; param?: string } {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  if (cleanPath === '/admin' || cleanPath === '/admin/' || cleanPath === '/admin/login') {
    return { tab: 'admin' };
  }
  if (cleanPath === '/admin/dashboard') {
    return { tab: 'admin-dashboard' };
  }
  if (cleanPath === '/admin/content') {
    return { tab: 'admin-content' };
  }
  if (cleanPath === '/admin/tmdb-directory' || cleanPath === '/tmdb-directory') {
    return { tab: 'admin-tmdb-directory' };
  }
  if (cleanPath === '/admin/free-content') {
    return { tab: 'admin-free-content' };
  }
  if (cleanPath === '/admin/home-curation' || cleanPath === '/admin/home-rows') {
    return { tab: 'admin-home-curation' };
  }
  if (cleanPath === '/admin/hero') {
    return { tab: 'admin-hero' };
  }
  if (cleanPath === '/admin/top10' || cleanPath === '/admin/top-10') {
    return { tab: 'admin-top10' };
  }
  if (cleanPath === '/admin/spotlight') {
    return { tab: 'admin-spotlight' };
  }
  if (cleanPath === '/admin/ads') {
    return { tab: 'admin-ads' };
  }
  if (cleanPath === '/admin/quick-add') {
    return { tab: 'admin-quick-add' };
  }
  if (cleanPath === '/admin/ingestion' || cleanPath === '/admin/auto-ingestion' || cleanPath === '/admin/ingest') {
    return { tab: 'admin-ingestion' };
  }
  if (cleanPath === '/admin/bulk-importer' || cleanPath === '/admin/year-importer') {
    return { tab: 'admin-bulk-importer', param: 'year' };
  }
  if (cleanPath === '/admin/smart-enricher' || cleanPath === '/admin/enricher') {
    return { tab: 'admin-bulk-importer', param: 'enricher' };
  }
  if (cleanPath === '/admin/imdb-top') {
    return { tab: 'admin-bulk-importer', param: 'imdb' };
  }
  if (cleanPath === '/admin/trending') {
    return { tab: 'admin-trending' };
  }
  if (cleanPath.startsWith('/admin/editor')) {
    const parts = cleanPath.split('/');
    const param = parts[3];
    return { tab: 'admin-editor', param };
  }
  if (cleanPath === '/admin/users') {
    return { tab: 'admin-users' };
  }
  if (cleanPath === '/admin/payments') {
    return { tab: 'admin-payments' };
  }
  if (cleanPath === '/admin/upi-settings') {
    return { tab: 'admin-upi-settings' };
  }
  if (cleanPath === '/admin/pricing' || cleanPath === '/admin/plans') {
    return { tab: 'admin-pricing' };
  }
  if (cleanPath === '/admin/monetization') {
    return { tab: 'admin-monetization' };
  }
  if (cleanPath === '/admin/analytics') {
    return { tab: 'admin-analytics' };
  }
  if (cleanPath === '/admin/analytics/per-movie' || cleanPath === '/admin/per-movie') {
    return { tab: 'admin-analytics-movie' };
  }
  if (cleanPath === '/admin/analytics/vip' || cleanPath === '/admin/vip-plans') {
    return { tab: 'admin-analytics-vip' };
  }
  if (cleanPath === '/admin/watch-pass' || cleanPath === '/admin/watch-passes') {
    return { tab: 'admin-watch-pass' };
  }
  if (cleanPath === '/admin/finance') {
    return { tab: 'admin-finance' };
  }
  if (cleanPath === '/admin/transactions') {
    return { tab: 'admin-transactions' };
  }
  if (cleanPath === '/admin/genres') {
    return { tab: 'admin-genres' };
  }
  if (cleanPath === '/admin/promos' || cleanPath === '/admin/promo-codes' || cleanPath === '/admin/bonus') {
    return { tab: 'admin-promos' };
  }
  if (cleanPath === '/admin/design') {
    return { tab: 'admin-settings' };
  }
  if (cleanPath === '/admin/settings') {
    return { tab: 'admin-settings' };
  }
  if (cleanPath === '/admin/streaming-servers' || cleanPath === '/admin/servers') {
    return { tab: 'admin-servers' };
  }
  if (cleanPath === '/admin/socials' || cleanPath === '/admin/social-links') {
    return { tab: 'admin-socials' };
  }
  if (cleanPath === '/admin/footer') {
    return { tab: 'admin-footer' };
  }
  if (cleanPath === '/admin/free-episodes') {
    return { tab: 'admin-free-episodes' };
  }
  if (cleanPath === '/admin/details-layout') {
    return { tab: 'admin-details-layout' };
  }
  if (cleanPath === '/admin/bottom-nav') {
    return { tab: 'admin-bottom-nav' };
  }
  if (cleanPath === '/admin/splash-banner') {
    return { tab: 'admin-splash-banner' };
  }
  if (cleanPath === '/admin/app-icon') {
    return { tab: 'admin-app-icon' };
  }
  if (cleanPath === '/admin/rewards' || cleanPath === '/admin/app-installs') {
    return { tab: 'admin-rewards' };
  }
  if (cleanPath === '/admin/otp-settings') {
    return { tab: 'admin-otp-settings' };
  }
  if (cleanPath === '/admin/content-requests' || cleanPath === '/admin/requests') {
    return { tab: 'admin-content-requests' };
  }
  if (cleanPath === '/admin/administrators' || cleanPath === '/admin/team') {
    return { tab: 'admin-administrators' };
  }
  if (cleanPath === '/admin/security' || cleanPath === '/admin/admin-security') {
    return { tab: 'admin-security' };
  }
  if (cleanPath === '/admin/reset') {
    return { tab: 'admin-reset' };
  }
  if (cleanPath.startsWith('/admin')) {
    return { tab: 'admin' };
  }
  if (cleanPath === '/rewards') {
    return { tab: 'rewards' };
  }
  if (cleanPath === '/bonus' || cleanPath === '/promo-codes') {
    return { tab: 'bonus' };
  }
  if (cleanPath === '/search') {
    return { tab: 'search' };
  }
  if (cleanPath === '/movies') {
    return { tab: 'movies' };
  }
  if (cleanPath === '/series') {
    return { tab: 'series' };
  }
  if (cleanPath === '/plans') {
    return { tab: 'plans' };
  }
  if (cleanPath === '/about') {
    return { tab: 'about' };
  }
  if (cleanPath === '/pricing') {
    return { tab: 'pricing' };
  }
  if (cleanPath === '/contact') {
    return { tab: 'contact' };
  }
  if (cleanPath === '/privacy-policy') {
    return { tab: 'privacy-policy' };
  }
  if (cleanPath === '/terms') {
    return { tab: 'terms' };
  }
  if (cleanPath === '/refund-policy') {
    return { tab: 'refund-policy' };
  }
  if (cleanPath === '/payment/cashfree/callback') {
    return { tab: 'cashfree-callback' };
  }
  if (cleanPath === '/library' || cleanPath === '/watchlist') {
    return { tab: 'library' };
  }
  if (cleanPath === '/requests') {
    return { tab: 'requests' };
  }
  if (cleanPath === '/payment-history' || cleanPath === '/payments') {
    return { tab: 'payment-history' };
  }
  if (cleanPath === '/wallet' || cleanPath === '/profile/wallet') {
    return { tab: 'profile', param: 'wallet' };
  }
  if (cleanPath === '/player') {
    return { tab: 'player' };
  }
  if (cleanPath === '/profile') {
    return { tab: 'profile' };
  }
  const titleMatch = cleanPath.match(/^\/(?:title|movie|series|watch)\/([^/]+)$/i);
  if (titleMatch && titleMatch[1]) {
    try {
      return { tab: 'details', param: decodeURIComponent(titleMatch[1]) };
    } catch {
      return { tab: 'details', param: titleMatch[1] };
    }
  }
  return { tab: 'discover' };
}

function parseQueryParams(search: string): { play: boolean; season?: number; episode?: number } {
  try {
    const params = new URLSearchParams(search);
    const play = params.get('play') === '1' || params.get('play') === 'true';
    const rawS = params.get('s');
    const rawE = params.get('e');
    const season = rawS ? Math.max(1, parseInt(rawS, 10) || 1) : undefined;
    const episode = rawE ? Math.max(1, parseInt(rawE, 10) || 1) : undefined;
    return { play, season, episode };
  } catch {
    return { play: false };
  }
}

/**
 * Map app tab state to browser URL pathname
 */
export function tabToPath(tab: string, param?: string): string {
  switch (tab) {
    case 'admin':
      return '/admin';
    case 'admin-dashboard':
      return '/admin/dashboard';
    case 'admin-content':
      return '/admin/content';
    case 'admin-tmdb-directory':
      return '/admin/tmdb-directory';
    case 'admin-free-content':
      return '/admin/free-content';
    case 'admin-hero':
      return '/admin/hero';
    case 'admin-home-curation':
      return '/admin/home-curation';
    case 'admin-top10':
      return '/admin/top10';
    case 'admin-spotlight':
      return '/admin/spotlight';
    case 'admin-ads':
      return '/admin/ads';
    case 'admin-quick-add':
      return '/admin/quick-add';
    case 'admin-ingestion':
      return '/admin/ingestion';
    case 'admin-bulk-importer':
      return param === 'enricher'
        ? '/admin/smart-enricher'
        : param === 'imdb'
        ? '/admin/imdb-top'
        : '/admin/bulk-importer';
    case 'admin-trending':
      return '/admin/trending';
    case 'admin-editor':
      return param ? `/admin/editor/${param}` : '/admin/editor';
    case 'admin-users':
      return '/admin/users';
    case 'admin-payments':
      return '/admin/payments';
    case 'admin-upi-settings':
      return '/admin/upi-settings';
    case 'admin-pricing':
      return '/admin/pricing';
    case 'admin-monetization':
      return '/admin/monetization';
    case 'admin-analytics':
      return '/admin/analytics';
    case 'admin-analytics-movie':
      return '/admin/analytics/per-movie';
    case 'admin-analytics-vip':
      return '/admin/analytics/vip';
    case 'admin-watch-pass':
      return '/admin/watch-pass';
    case 'admin-finance':
      return '/admin/finance';
    case 'admin-transactions':
      return '/admin/transactions';
    case 'admin-genres':
      return '/admin/genres';
    case 'admin-promos':
      return '/admin/promos';
    case 'admin-settings':
      return '/admin/settings';
    case 'admin-servers':
      return '/admin/streaming-servers';
    case 'admin-socials':
      return '/admin/socials';
    case 'admin-footer':
      return '/admin/footer';
    case 'admin-free-episodes':
      return '/admin/free-episodes';
    case 'admin-details-layout':
      return '/admin/details-layout';
    case 'admin-bottom-nav':
      return '/admin/bottom-nav';
    case 'admin-splash-banner':
      return '/admin/splash-banner';
    case 'admin-app-icon':
      return '/admin/app-icon';
    case 'admin-rewards':
    case 'admin-app-installs':
      return '/admin/rewards';
    case 'admin-otp-settings':
      return '/admin/otp-settings';
    case 'admin-content-requests':
      return '/admin/content-requests';
    case 'admin-reset':
      return '/admin/reset';
    case 'admin-administrators':
      return '/admin/administrators';
    case 'admin-security':
      return '/admin/security';
    case 'rewards':
      return '/rewards';
    case 'bonus':
      return '/bonus';
    case 'search':
      return '/search';
    case 'movies':
      return '/movies';
    case 'series':
      return '/series';
    case 'plans':
      return '/plans';
    case 'about':
      return '/about';
    case 'pricing':
      return '/pricing';
    case 'contact':
      return '/contact';
    case 'privacy-policy':
      return '/privacy-policy';
    case 'terms':
      return '/terms';
    case 'refund-policy':
      return '/refund-policy';
    case 'cashfree-callback':
      return '/payment/cashfree/callback';
    case 'library':
      return '/library';
    case 'payment-history':
      return '/payment-history';
    case 'wallet':
      return '/profile/wallet';
    case 'details':
      return param ? `/title/${encodeURIComponent(param)}` : '/';
    case 'player':
      return '/player';
    case 'profile':
      return param === 'wallet' ? '/profile/wallet' : '/profile';
    case 'discover':
    default:
      return '/';
  }
}

const AppContent: React.FC = () => {
  const {
    user: _user,
    isAuthenticated,
    sessionLoading,
    toasts,
    activeMediaSource,
    activePlayerContent,
    activeEpisode,
    startPlaying,
    closePlayer,
    catalog,
    hasNextEpisode,
    hasPrevEpisode,
    playNextEpisode,
    playPrevEpisode,
    closeAllOverlays,
    openRequestModal,
    startupSplashConfig,
    startupSplashLoadedFromServer,
    appBrandingIconUrl,
    updateAvailable,
    applyAppUpdate,
    dismissUpdatePrompt
  } = useApp();

  const initialParsed = pathToTab(window.location.pathname);
  const initialQuery = parseQueryParams(window.location.search);

  const [currentTab, setCurrentTab] = useState<string>(() => {
    return initialParsed.tab === 'details' ? 'discover' : initialParsed.tab;
  });
  const [adminParam, setAdminParam] = useState<string | undefined>(() => {
    return initialParsed.tab === 'details' ? undefined : initialParsed.param;
  });
  const [selectedItem, setSelectedItem] = useState<ContentItem | null>(null);
  const [pendingTitleParam, setPendingTitleParam] = useState<string | null>(() =>
    initialParsed.tab === 'details' && initialParsed.param ? initialParsed.param : null
  );
  const [initialSeasonParam, setInitialSeasonParam] = useState<number | undefined>(() => initialQuery.season);
  const [autoResumeContentId, setAutoResumeContentId] = useState<string | null>(null);
  const pendingPlayRef = useRef<{ play: boolean; season?: number; episode?: number }>(initialQuery);
  const wasPlayerOpenRef = useRef<boolean>(false);
  const [splashGateOpen, setSplashGateOpen] = useState<boolean>(
    () => evaluateStartupSplashGateFromBrowser().shouldShowGate
  );
  const shownSplashThisOpenRef = useRef<boolean>(splashGateOpen);

  // Trigger splash once if cache was missing or stale (enabled=false) and /settings returns enabled=true
  // (works regardless of connection/cold-start latency; never repeats within the same open tab).
  useEffect(() => {
    if (
      shownSplashThisOpenRef.current ||
      !startupSplashLoadedFromServer ||
      currentTab.startsWith('admin')
    ) {
      return;
    }
    const enabled = coerceSplashEnabled(startupSplashConfig?.enabled);
    const seen = readStartupSplashSessionSeen();
    console.debug('[SplashGate:App] server-sync check', {
      startupSplashLoadedFromServer,
      enabled,
      seen,
      currentTab,
    });
    if (enabled && !seen) {
      shownSplashThisOpenRef.current = true;
      setSplashGateOpen(true);
    }
  }, [startupSplashLoadedFromServer, startupSplashConfig?.enabled, currentTab]);

  // Listen for Android APK cold-start reset so reopening after closing from recents shows splash reliably
  useEffect(() => {
    const handleColdLaunch = () => {
      if (currentTab.startsWith('admin')) return;
      clearStartupSplashSessionSeen();
      const enabled = coerceSplashEnabled(startupSplashConfig?.enabled);
      console.debug('[SplashGate:App] android cold-launch event', { enabled, currentTab });
      if (enabled) {
        shownSplashThisOpenRef.current = true;
        setSplashGateOpen(true);
      }
    };
    window.addEventListener('flopshow:cold-launch', handleColdLaunch);
    return () => window.removeEventListener('flopshow:cold-launch', handleColdLaunch);
  }, [startupSplashConfig?.enabled, currentTab]);

  // Restore exact /title/:slugOrId (and optional ?play=1&s=...&e=...) cleanly on refresh
  useEffect(() => {
    if (!pendingTitleParam || !isAuthenticated) return;
    let cancelled = false;

    const finishResolve = (resolved: ContentItem | null) => {
      if (cancelled) return;
      if (!resolved) {
        setPendingTitleParam(null);
        window.history.replaceState(null, '', '/');
        return;
      }
      setSelectedItem(resolved);
      setPendingTitleParam(null);

      if (pendingPlayRef.current.play && !activeMediaSource) {
        const wanted = pendingPlayRef.current;
        pendingPlayRef.current = { play: false };
        let epToPlay: any = undefined;
        if (resolved.type === 'series' && Array.isArray(resolved.seasons) && resolved.seasons.length > 0) {
          const targetSeason = wanted.season
            ? (resolved.seasons.find(s => s.seasonNumber === wanted.season) || resolved.seasons[0])
            : resolved.seasons[0];
          const eps = targetSeason?.episodes || [];
          epToPlay = wanted.episode
            ? (eps.find(e => e.episodeNumber === wanted.episode) || eps[0])
            : eps[0];
        }
        startPlaying(resolved, epToPlay);
      }
    };

    const cachedMatch = catalog.find(
      c => c.id === pendingTitleParam || (c as any).slug === pendingTitleParam
    );

    api.content.getDetails(pendingTitleParam)
      .then(full => finishResolve(full || cachedMatch || null))
      .catch(() => {
        if (cachedMatch) {
          finishResolve(cachedMatch);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pendingTitleParam, isAuthenticated, catalog.length]);

  // Keep browser URL synced while player opens, switches episode, or closes
  useEffect(() => {
    if (activeMediaSource && activeMediaSource.mediaType === 'MAIN') {
      wasPlayerOpenRef.current = true;
      const slugOrId = (activePlayerContent as any)?.slug || activePlayerContent?.id || activeMediaSource.contentId || (selectedItem as any)?.slug || selectedItem?.id;
      if (slugOrId) {
        const params = new URLSearchParams(window.location.search);
        params.set('play', '1');
        if (activeEpisode?.seasonNumber || activeMediaSource.seasonNumber) {
          params.set('s', String(activeEpisode?.seasonNumber || activeMediaSource.seasonNumber));
        }
        if (activeEpisode?.episodeNumber || activeMediaSource.episodeNumber) {
          params.set('e', String(activeEpisode?.episodeNumber || activeMediaSource.episodeNumber));
        }
        const nextUrl = `/title/${encodeURIComponent(slugOrId)}?${params.toString()}`;
        if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
          window.history.replaceState(null, '', nextUrl);
        }
      }
    } else if (wasPlayerOpenRef.current) {
      wasPlayerOpenRef.current = false;
      const params = new URLSearchParams(window.location.search);
      if (params.has('play') || params.has('e')) {
        params.delete('play');
        params.delete('e');
        const qs = params.toString();
        const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
        window.history.replaceState(null, '', nextUrl);
      }
    }
  }, [activeMediaSource?.url, activeMediaSource?.episodeId, activeEpisode?.seasonNumber, activeEpisode?.episodeNumber]);

  // Keep website favicon, apple-touch-icon, and dynamic PWA manifest synchronized with Admin App Icon
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const defaultSvg =
      "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23F5A623'/><rect x='6' y='6' width='20' height='20' rx='3' fill='%23121212'/><rect x='8' y='8' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='8' y='14.5' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='8' y='21' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='20' y='8' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='20' y='14.5' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='20' y='21' width='4' height='3' rx='1' fill='%23F5A623'/><rect x='13' y='10' width='6' height='12' rx='1' fill='%23F5A623'/></svg>";
    const cleanCustom = typeof appBrandingIconUrl === 'string' ? appBrandingIconUrl.trim() : '';

    const hashStr = (input: string): string => {
      let h = 2166136261;
      for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(36);
    };

    const versionTag = cleanCustom ? hashStr(cleanCustom) : '';
    const apiBase = API_BASE_URL.replace(/\/+$/, '');
    const publicBinaryIconUrl = cleanCustom
      ? `${apiBase}/app/icon?v=${encodeURIComponent(versionTag)}`
      : defaultSvg;
    const lowerCustom = cleanCustom.toLowerCase();
    const customMimeType = lowerCustom.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(lowerCustom)
      ? 'image/webp'
      : lowerCustom.startsWith('data:image/jpeg') || lowerCustom.startsWith('data:image/jpg') || /\.jpe?g(\?|$)/i.test(lowerCustom)
        ? 'image/jpeg'
        : 'image/png';

    const replaceHeadLink = (rel: string, href: string, typeAttr?: string) => {
      document.querySelectorAll(`link[rel="${rel}"]`).forEach((node) => node.remove());
      const el = document.createElement('link');
      el.rel = rel;
      el.href = href;
      if (typeAttr) {
        el.type = typeAttr;
      }
      document.head.appendChild(el);
    };

    if (cleanCustom) {
      replaceHeadLink('icon', publicBinaryIconUrl, customMimeType);
      replaceHeadLink('shortcut icon', publicBinaryIconUrl, customMimeType);
      replaceHeadLink('apple-touch-icon', publicBinaryIconUrl);
    } else {
      replaceHeadLink('icon', defaultSvg, 'image/svg+xml');
      replaceHeadLink('apple-touch-icon', `${apiBase}/app/icon`);
    }

    const manifestUrl = `${apiBase}/app/manifest.webmanifest${
      versionTag ? `?v=${encodeURIComponent(versionTag)}` : ''
    }`;
    let manifestEl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestEl) {
      manifestEl = document.createElement('link');
      manifestEl.rel = 'manifest';
      document.head.appendChild(manifestEl);
    }
    manifestEl.href = manifestUrl;
  }, [appBrandingIconUrl]);

  // Keep selectedItem synchronized with the latest catalog updates (e.g. poster/backdrop edits)
  useEffect(() => {
    if (selectedItem && catalog.length > 0) {
      const latest = catalog.find(c => c.id === selectedItem.id);
      if (latest && (latest.posterUrl !== selectedItem.posterUrl || latest.backdropUrl !== selectedItem.backdropUrl || latest.title !== selectedItem.title)) {
        setSelectedItem(latest);
      }
    }
  }, [catalog, selectedItem]);

  // Centralized route-change scroll-lock & pointer-events cleanup so page never deadlocks
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      document.body.style.overscrollBehaviorY = '';
      document.documentElement.style.overscrollBehaviorY = '';
      document.body.style.touchAction = '';
      document.body.style.pointerEvents = '';
      document.documentElement.style.pointerEvents = '';
    }
  }, [currentTab, selectedItem, pendingTitleParam]);

  // Sync state when user navigates using browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      // If fullscreen or landscape mode is currently active, Back exits ONLY fullscreen/landscape
      // without navigating away from DetailsPage and without pausing/stopping playback.
      const isDomFs =
        typeof document !== 'undefined' &&
        Boolean(
          document.fullscreenElement ||
          (document as any).webkitFullscreenElement ||
          (document as any).mozFullScreenElement ||
          (document as any).msFullscreenElement
        );
      if (isDomFs || (typeof window !== 'undefined' && (window as any).__FLOPSHOW_FULLSCREEN_ACTIVE__)) {
        try {
          window.dispatchEvent(new Event('flopshow:exit-fullscreen-keep-playing'));
        } catch {
          // ignore dispatch failures
        }
        return;
      }

      const route = pathToTab(window.location.pathname);
      const q = parseQueryParams(window.location.search);
      pendingPlayRef.current = q;

      if (!q.play && activeMediaSource) {
        closePlayer();
      }

      if (route.tab === 'details' && route.param) {
        setInitialSeasonParam(q.season);
        const cached = catalog.find(c => c.id === route.param || (c as any).slug === route.param);
        if (cached) {
          setSelectedItem(cached);
          setPendingTitleParam(null);
        } else {
          setSelectedItem(null);
          setPendingTitleParam(route.param);
        }
      } else {
        setPendingTitleParam(null);
        setSelectedItem(null);
        setCurrentTab(route.tab);
        setAdminParam(route.param);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [catalog, activeMediaSource]);

  const handleNavigate = (tab: string, param?: string) => {
    if (tab === 'requests') {
      openRequestModal();
      return;
    }
    if (tab === 'details' && !param) return;
    if (tab === 'details' && param) {
      const decoded = decodeURIComponent(param);
      const found = (catalog || []).find(
        (c) => c.id === decoded || (c as any).slug === decoded
      );
      if (found) {
        closeAllOverlays();
        handleSelectItem(found);
        return;
      }
    }
    closeAllOverlays();
    pendingPlayRef.current = { play: false };
    setPendingTitleParam(null);
    setSelectedItem(null);
    setInitialSeasonParam(undefined);
    setAdminParam(param);
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

    const targetPath = tabToPath(tab, param);
    if (`${window.location.pathname}${window.location.search}` !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  const handleSelectItem = (
    item: ContentItem,
    options?: { autoResume?: boolean; seasonNumber?: number; episodeNumber?: number }
  ) => {
    pendingPlayRef.current = { play: false };
    setPendingTitleParam(null);
    setInitialSeasonParam(options?.seasonNumber);
    setAutoResumeContentId(options?.autoResume ? item.id : null);
    setSelectedItem(item);
    const slugOrId = encodeURIComponent((item as any).slug || item.id);
    const targetPath = options?.autoResume ? `/title/${slugOrId}?resume=1` : `/title/${slugOrId}`;
    if (`${window.location.pathname}${window.location.search}` !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  const handleBackFromDetails = () => {
    pendingPlayRef.current = { play: false };
    setPendingTitleParam(null);
    setInitialSeasonParam(undefined);
    setSelectedItem(null);
    const targetPath = tabToPath(currentTab, adminParam);
    if (`${window.location.pathname}${window.location.search}` !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  const handleSeasonChange = (seasonNumber: number) => {
    setInitialSeasonParam(seasonNumber);
    if (selectedItem) {
      const params = new URLSearchParams(window.location.search);
      params.set('s', String(seasonNumber));
      const nextUrl = `/title/${encodeURIComponent((selectedItem as any).slug || selectedItem.id)}?${params.toString()}`;
      window.history.replaceState(null, '', nextUrl);
    }
  };

  useEffect(() => {
    if (currentTab === 'requests' && isAuthenticated) {
      openRequestModal();
      setCurrentTab('discover');
      window.history.replaceState(null, '', '/');
    }
  }, [currentTab, isAuthenticated]);

  // ── Startup Splash Gate (1ms synchronous cache check before Home mounts) ──
  // Never blocks /admin/* routes.
  if (splashGateOpen && !currentTab.startsWith('admin')) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#07070A' }}>
        <StartupSplashOverlay
          forceOpen
          configOverride={startupSplashConfig}
          onDismiss={() => setSplashGateOpen(false)}
          onNavigate={handleNavigate}
        />
      </div>
    );
  }

  // ── Auth gate: show full-page login for unauthenticated visitors ──────────
  // This runs AFTER the admin branch so the /admin login flow is unaffected.
  if (sessionLoading) {
    // Session is still being restored from localStorage — show a minimal splash
    return (
      <div style={{
        minHeight: '100vh', backgroundColor: '#07070A',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <div style={{
          width: '40px', height: '40px', borderRadius: '50%',
          border: '3px solid rgba(255,255,255,0.1)',
          borderTopColor: '#F5A623',
          animation: 'spin 0.9s linear infinite',
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  // If viewing admin route, render Admin Layout and Admin Views
  if (currentTab.startsWith('admin')) {
    return (
      <div className="app-container">
        <Suspense fallback={<RouteFallback />}>
          <AdminLayout
          currentTab={currentTab}
          onNavigateTab={handleNavigate}
          onExitAdmin={() => handleNavigate('discover')}
        >
          {currentTab === 'admin-dashboard' && <AdminDashboardPage onNavigateTab={handleNavigate} />}
          {(currentTab === 'admin-content' || currentTab === 'admin-tmdb-directory') && (
            <AdminContentPage
              initialTypeFilter={adminParam === 'movie' ? 'MOVIE' : adminParam === 'series' ? 'SERIES' : 'ALL'}
              initialTrendingFilter={adminParam === 'trending' ? 'TRENDING' : 'ALL'}
              initialViewMode={currentTab === 'admin-tmdb-directory' ? 'tmdb_directory' : 'catalog'}
              onNavigateTab={handleNavigate}
            />
          )}
          {currentTab === 'admin-trending' && <AdminTrendingTop3Page onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-free-content' && <AdminFreeContentPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-home-curation' && <AdminHomeCurationPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-hero' && <AdminHeroPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-top10' && <AdminTop10Page onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-spotlight' && <AdminSpotlightPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-ads' && <AdminAdsPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-editor' && (
            <AdminContentEditorPage contentId={adminParam} onNavigateTab={handleNavigate} />
          )}
          {currentTab === 'admin-users' && <AdminUsersPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-payments' && <AdminPaymentsPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-upi-settings' && <AdminUpiSettingsPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-telegram-bot' && <AdminTelegramBotPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-monetization' && <AdminMonetizationPage onNavigateTab={handleNavigate} />}
          {(currentTab === 'admin-analytics' || currentTab === 'admin-analytics-movie' || currentTab === 'admin-analytics-vip') && (
            <AdminAnalyticsPage
              onNavigateTab={handleNavigate}
              initialFilter={
                currentTab === 'admin-analytics-movie'
                  ? 'MOVIE_SERIES'
                  : currentTab === 'admin-analytics-vip'
                  ? 'VIP_PLANS'
                  : 'ALL'
              }
            />
          )}
          {currentTab === 'admin-pricing' && <AdminPlansPricingPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-watch-pass' && <AdminWatchPassPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-finance' && <AdminFinancePage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-transactions' && <AdminTransactionsPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-genres' && <AdminGenresPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-promos' && <AdminPromoCodesPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-settings' && (
            <AdminSettingsPage key="admin-settings-general" section="general" onNavigateTab={handleNavigate} />
          )}
          {currentTab === 'admin-servers' && (
            <AdminServersPage onNavigateTab={handleNavigate} />
          )}
          {currentTab === 'admin-socials' && (
            <AdminSettingsPage key="admin-socials-community" section="socials" onNavigateTab={handleNavigate} />
          )}
          {currentTab === 'admin-footer' && (
            <AdminFooterPage onNavigateTab={handleNavigate} />
          )}
          {currentTab === 'admin-free-episodes' && <AdminFreeEpisodesPage />}
          {currentTab === 'admin-details-layout' && <AdminDetailsLayoutPage />}
          {currentTab === 'admin-bottom-nav' && <AdminBottomNavPage />}
          {currentTab === 'admin-splash-banner' && <AdminSplashBannerPage />}
          {currentTab === 'admin-app-icon' && <AdminAppIconPage />}
          {(currentTab === 'admin-rewards' || currentTab === 'admin-app-installs') && <AdminRewardsPage />}
          {currentTab === 'admin-otp-settings' && <AdminOtpSettingsPage />}
          {currentTab === 'admin-content-requests' && <AdminContentRequestsPage />}
          {currentTab === 'admin-quick-add' && <AdminQuickAddPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-ingestion' && <AdminIngestionPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-bulk-importer' && (
            <AdminBulkImporterPage
              initialSection={
                adminParam === 'enricher'
                  ? 'enricher'
                  : adminParam === 'imdb'
                  ? 'imdb'
                  : 'year'
              }
              onNavigateTab={handleNavigate}
            />
          )}
          {currentTab === 'admin-reset' && <AdminResetPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-administrators' && <AdminAdministratorsPage onNavigateTab={handleNavigate} />}
          {currentTab === 'admin-security' && <AdminSecurityPage onNavigateTab={handleNavigate} />}
          {!['admin-dashboard', 'admin-content', 'admin-tmdb-directory', 'admin-free-content', 'admin-free-episodes', 'admin-content-requests', 'admin-details-layout', 'admin-bottom-nav', 'admin-splash-banner', 'admin-app-icon', 'admin-rewards', 'admin-app-installs', 'admin-otp-settings', 'admin-home-curation', 'admin-hero', 'admin-top10', 'admin-spotlight', 'admin-ads', 'admin-editor', 'admin-quick-add', 'admin-ingestion', 'admin-bulk-importer', 'admin-users', 'admin-payments', 'admin-upi-settings', 'admin-telegram-bot', 'admin-pricing', 'admin-promos', 'admin-monetization', 'admin-analytics', 'admin-analytics-movie', 'admin-analytics-vip', 'admin-watch-pass', 'admin-finance', 'admin-transactions', 'admin-genres', 'admin-settings', 'admin-servers', 'admin-socials', 'admin-footer', 'admin-reset', 'admin-administrators', 'admin-security'].includes(currentTab) && (
            <AdminDashboardPage onNavigateTab={handleNavigate} />
          )}
          </AdminLayout>
        </Suspense>

        {/* Supports instant live preview when Admin clicks "Reset & Preview Splash" */}
        <StartupSplashOverlay onNavigate={handleNavigate} />

        {/* Real Media Player Overlay */}
        {activeMediaSource && (
          <PlayerErrorBoundary onReset={closePlayer}>
            <Suspense fallback={<RouteFallback />}>
              <MediaPlayer
                source={activeMediaSource}
                onClose={closePlayer}
                onNextEpisode={playNextEpisode}
                onPrevEpisode={playPrevEpisode}
                hasNextEpisode={hasNextEpisode}
                hasPrevEpisode={hasPrevEpisode}
              />
            </Suspense>
          </PlayerErrorBoundary>
        )}

        {/* Toast Notifications */}
        {toasts.length > 0 && (
          <div
            style={{
              position: 'fixed',
              bottom: '24px',
              right: '24px',
              zIndex: 3000,
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              pointerEvents: 'none'
            }}
          >
            {toasts.map(toast => (
              <div
                key={toast.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 18px',
                  borderRadius: '12px',
                  backgroundColor: '#161622',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.6)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  fontWeight: 600,
                  animation: 'fadeIn 90ms cubic-bezier(0.2, 0, 0, 1)'
                }}
              >
                {toast.type === 'success' && <CheckCircle2 size={18} color="var(--brand-gold)" />}
                {toast.type === 'error' && <AlertCircle size={18} color="#F87171" />}
                {toast.type === 'info' && <Info size={18} color="var(--text-secondary)" />}
                <span>{toast.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!isAuthenticated && currentTab === 'cashfree-callback') {
    return (
      <>
        <Suspense fallback={<RouteFallback />}>
          <CashfreeCallbackPage onNavigate={handleNavigate} />
        </Suspense>
        <AuthModal />
      </>
    );
  }

  // Public Compliance & Pricing Pages (accessible without login)
  const isPublicComplianceTab =
    !selectedItem &&
    (currentTab === 'about' ||
      currentTab === 'pricing' ||
      currentTab === 'contact' ||
      currentTab === 'privacy-policy' ||
      currentTab === 'terms' ||
      currentTab === 'refund-policy');

  if (!isAuthenticated && isPublicComplianceTab) {
    return (
      <>
        <Suspense fallback={<RouteFallback />}>
          {currentTab === 'about' && <AboutPage onNavigate={handleNavigate} />}
          {currentTab === 'pricing' && <PublicPricingPage onNavigate={handleNavigate} />}
          {currentTab === 'contact' && <ContactPage onNavigate={handleNavigate} />}
          {currentTab === 'privacy-policy' && <PrivacyPolicyPage onNavigate={handleNavigate} />}
          {currentTab === 'terms' && <TermsPage onNavigate={handleNavigate} />}
          {currentTab === 'refund-policy' && <RefundPolicyPage onNavigate={handleNavigate} />}
        </Suspense>
        <AuthModal />
        <AppInstallPromoModal splashGateActive={splashGateOpen} />
      </>
    );
  }

  // Consumer Customer View
  // ── Auth gate: unauthenticated visitors see the full-page login ───────────
  if (!isAuthenticated) {
    return (
      <>
        <AuthModal
          isFullPage
          onSuccess={() => {
            // After login the context re-renders with isAuthenticated=true;
            // no extra state needed — the gate just disappears.
          }}
        />
        <AppInstallPromoModal splashGateActive={splashGateOpen} />
      </>
    );
  }

  return (
    <div className="app-container">
      {/* Top Header */}
      <Header currentTab={currentTab} onNavigate={handleNavigate} onSelectItem={handleSelectItem} />

      {/* Main Content Area — DiscoverPage stays mounted so Back/Home completes in <16ms */}
      <main className="main-content">
        <div style={{ display: !selectedItem && !pendingTitleParam && currentTab === 'discover' ? 'block' : 'none' }}>
          <DiscoverPage onSelectItem={handleSelectItem} onNavigate={handleNavigate} />
        </div>
        {pendingTitleParam && !selectedItem ? (
          <div style={{
            minHeight: '75vh',
            backgroundColor: '#0a0a0c',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              border: '3px solid rgba(255,255,255,0.1)',
              borderTopColor: 'var(--brand-gold, #F5A623)',
              animation: 'spin 0.9s linear infinite',
            }} />
          </div>
        ) : selectedItem ? (
          <Suspense fallback={<RouteFallback />}>
            <DetailsPage
              item={selectedItem}
              onBack={handleBackFromDetails}
              onSelectItem={handleSelectItem}
              initialSeasonNumber={initialSeasonParam}
              onSeasonChange={handleSeasonChange}
              autoResume={autoResumeContentId === selectedItem.id}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<RouteFallback />}>
            {(currentTab === 'search' || currentTab === 'movies' || currentTab === 'series') && (
              <SearchPage
                onSelectItem={handleSelectItem}
                initialFilter={
                  currentTab === 'movies'
                    ? 'movie'
                    : currentTab === 'series'
                    ? 'series'
                    : adminParam
                }
              />
            )}
            {currentTab === 'plans' && (
              <PlansPage onNavigate={handleNavigate} onSelectItem={handleSelectItem} />
            )}
            {currentTab === 'about' && <AboutPage onNavigate={handleNavigate} />}
            {currentTab === 'pricing' && <PublicPricingPage onNavigate={handleNavigate} />}
            {currentTab === 'contact' && <ContactPage onNavigate={handleNavigate} />}
            {currentTab === 'privacy-policy' && <PrivacyPolicyPage onNavigate={handleNavigate} />}
            {currentTab === 'terms' && <TermsPage onNavigate={handleNavigate} />}
            {currentTab === 'refund-policy' && <RefundPolicyPage onNavigate={handleNavigate} />}
            {currentTab === 'cashfree-callback' && <CashfreeCallbackPage onNavigate={handleNavigate} />}
            {currentTab === 'bonus' && (
              <BonusHubPage onNavigate={handleNavigate} onPlayContent={handleSelectItem} />
            )}
            {currentTab === 'rewards' && (
              <RewardsPage onNavigate={handleNavigate} />
            )}
            {currentTab === 'library' && (
              <LibraryPage onSelectItem={handleSelectItem} onNavigate={handleNavigate} />
            )}
            {currentTab === 'payment-history' && (
              <PaymentHistoryPage onNavigate={handleNavigate} />
            )}
            {currentTab === 'player' && (
              <PlayerShowcase onBackToApp={() => handleNavigate('discover')} />
            )}
            {(currentTab === 'wallet' || currentTab === 'settings' || currentTab === 'profile') && (
              <ProfilePage
                initialSection={
                  currentTab === 'wallet' || adminParam === 'wallet'
                    ? 'wallet'
                    : currentTab === 'settings' || adminParam === 'settings'
                    ? 'settings'
                    : 'profile'
                }
                onNavigate={handleNavigate}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* Home-Only Compact Footer */}
      {!selectedItem && !pendingTitleParam && currentTab === 'discover' && (
        <Footer onNavigate={handleNavigate} />
      )}

      {/* Mobile Fixed Bottom Navigation */}
      <BottomNav currentTab={selectedItem ? '' : currentTab} onNavigate={handleNavigate} />

      {/* Overlays & Modals */}
      <ApkRewardCelebrationModal />
      <AppInstallPromoModal splashGateActive={splashGateOpen} />
      <PlanSelectionModal />
      <PurchaseModal />
      <SubscriptionModal />
      <WatchPassModal />
      <UpgradeOfferModal />
      <RequestContentModal />
      <AuthModal />

      {/* Real Media Player (HTML5, local uploads, direct URLs, YouTube trailers) */}
      {activeMediaSource && (
        <PlayerErrorBoundary onReset={closePlayer}>
          <Suspense fallback={<RouteFallback />}>
            <MediaPlayer
              source={activeMediaSource}
              onClose={closePlayer}
              onNextEpisode={playNextEpisode}
              onPrevEpisode={playPrevEpisode}
              hasNextEpisode={hasNextEpisode}
              hasPrevEpisode={hasPrevEpisode}
            />
          </Suspense>
        </PlayerErrorBoundary>
      )}

      {/* Live Update Prompt Banner (Web Bundle Deploy or New APK Release) */}
      {updateAvailable && (
        <div
          style={{
            position: 'fixed',
            bottom: '74px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 3500,
            width: 'min(92vw, 440px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '12px',
            backgroundColor: '#161624',
            border: '1px solid rgba(245, 197, 24, 0.55)',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.75)',
            color: '#FFFFFF',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <RefreshCw size={16} color="#F5C518" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                New Update Available ({updateAvailable.versionName})
              </div>
              <div style={{ fontSize: '11px', color: '#9CA3AF' }}>
                {updateAvailable.kind === 'apk'
                  ? 'Tap Update Now to install the latest app.'
                  : 'Tap Update Now to load the latest changes.'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={applyAppUpdate}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#F5C518',
                color: '#0E0E12',
                fontSize: '12px',
                fontWeight: 900,
                cursor: 'pointer',
              }}
            >
              Update Now
            </button>
            <button
              type="button"
              onClick={dismissUpdatePrompt}
              aria-label="Dismiss update notification"
              style={{
                padding: '5px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: '#9CA3AF',
                cursor: 'pointer',
                display: 'inline-flex',
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          style={{
            position: 'fixed',
            bottom: '80px',
            right: '20px',
            zIndex: 3000,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            pointerEvents: 'none'
          }}
        >
          {toasts.map(toast => (
            <div
              key={toast.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '12px 18px',
                borderRadius: '12px',
                backgroundColor: '#161622',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.6)',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                animation: 'fadeIn 90ms cubic-bezier(0.2, 0, 0, 1)'
              }}
            >
              {toast.type === 'success' && <CheckCircle2 size={18} color="var(--brand-gold)" />}
              {toast.type === 'error' && <AlertCircle size={18} color="#F87171" />}
              {toast.type === 'info' && <Info size={18} color="var(--text-secondary)" />}
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

class PlayerErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onReset: () => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('PlayerErrorBoundary caught player error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2500,
            backgroundColor: 'rgba(7, 7, 10, 0.96)',
            color: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            textAlign: 'center',
            gap: '12px',
          }}
        >
          <p style={{ fontSize: '18px', fontWeight: 700 }}>Playback encountered an unexpected error</p>
          <p style={{ fontSize: '14px', color: 'rgba(255,255,255,0.68)', maxWidth: '360px' }}>
            The player has been reset safely so the rest of FLOPSHOW stays responsive.
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false });
              this.props.onReset();
            }}
            style={{
              padding: '10px 20px',
              borderRadius: '8px',
              backgroundColor: '#E50914',
              color: '#FFFFFF',
              border: 'none',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Close Player
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('AppErrorBoundary caught an uncaught render error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: '#07070A',
            color: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            textAlign: 'center',
            fontFamily: "'Outfit', sans-serif"
          }}
        >
          <div
            style={{
              width: '60px',
              height: '60px',
              borderRadius: '50%',
              backgroundColor: 'rgba(245, 166, 35, 0.15)',
              border: '1px solid rgba(245, 166, 35, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '20px',
              color: 'var(--brand-gold, #F5C518)'
            }}
          >
            <Crown size={28} />
          </div>
          <h2 style={{ fontSize: '24px', fontWeight: 800, marginBottom: '8px' }}>
            FLOPSHOW Temporary Error
          </h2>
          <p style={{ fontSize: '14px', color: '#9CA3AF', maxWidth: '440px', lineHeight: 1.5, marginBottom: '24px' }}>
            {this.state.error?.message || 'An unexpected rendering error occurred. You can safely reload the platform.'}
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="btn btn-primary"
            style={{ padding: '12px 24px', fontWeight: 700, fontSize: '14px' }}
          >
            Reload FLOPSHOW
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const App: React.FC = () => {
  return (
    <AppErrorBoundary>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AppErrorBoundary>
  );
};

export default App;
