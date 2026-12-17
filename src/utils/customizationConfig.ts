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
  frequency: 'every_app_open' | 'once_per_session';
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

export const DEFAULT_FREE_EPISODES_CONFIG: FreeEpisodesConfig = {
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
