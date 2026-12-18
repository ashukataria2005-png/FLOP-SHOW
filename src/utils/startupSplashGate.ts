import { DEFAULT_STARTUP_SPLASH, StartupSplashConfig } from './customizationConfig';

export const STARTUP_SPLASH_CACHE_KEY = 'flopshow_startup_splash_cache_v1';
export const LEGACY_STARTUP_SPLASH_CACHE_KEY = 'flopshow_startup_splash_v1';
export const STARTUP_SPLASH_SESSION_KEY = 'flopshow_startup_splash_seen_v1';

export interface SplashGateDecision {
  shouldShowGate: boolean;
  reason: 'admin_route' | 'no_cache' | 'disabled' | 'already_seen' | 'eligible';
  config: StartupSplashConfig;
}

export function readCachedStartupSplashConfig(): StartupSplashConfig | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return null;
  }
  try {
    const raw =
      localStorage.getItem(STARTUP_SPLASH_CACHE_KEY) ||
      localStorage.getItem(LEGACY_STARTUP_SPLASH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return { ...DEFAULT_STARTUP_SPLASH, ...parsed };
  } catch {
    return null;
  }
}

export function writeCachedStartupSplashConfig(config: StartupSplashConfig): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    const serialized = JSON.stringify(config);
    localStorage.setItem(STARTUP_SPLASH_CACHE_KEY, serialized);
    localStorage.setItem(LEGACY_STARTUP_SPLASH_CACHE_KEY, serialized);
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function readStartupSplashSessionSeen(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return false;
  }
  try {
    return sessionStorage.getItem(STARTUP_SPLASH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markStartupSplashSessionSeen(): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    sessionStorage.setItem(STARTUP_SPLASH_SESSION_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function clearStartupSplashSessionSeen(): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    sessionStorage.removeItem(STARTUP_SPLASH_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function evaluateStartupSplashGate(params: {
  pathname: string;
  cachedConfig: StartupSplashConfig | null;
  sessionSeen: boolean;
}): SplashGateDecision {
  const { pathname, cachedConfig, sessionSeen } = params;
  if ((pathname || '').startsWith('/admin')) {
    return {
      shouldShowGate: false,
      reason: 'admin_route',
      config: cachedConfig || DEFAULT_STARTUP_SPLASH,
    };
  }
  if (!cachedConfig) {
    return {
      shouldShowGate: false,
      reason: 'no_cache',
      config: DEFAULT_STARTUP_SPLASH,
    };
  }
  if (cachedConfig.enabled !== true) {
    return {
      shouldShowGate: false,
      reason: 'disabled',
      config: cachedConfig,
    };
  }
  if (cachedConfig.frequency === 'once_per_session' && sessionSeen) {
    return {
      shouldShowGate: false,
      reason: 'already_seen',
      config: cachedConfig,
    };
  }
  return {
    shouldShowGate: true,
    reason: 'eligible',
    config: cachedConfig,
  };
}

export function evaluateStartupSplashGateFromBrowser(): SplashGateDecision {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  return evaluateStartupSplashGate({
    pathname,
    cachedConfig: readCachedStartupSplashConfig(),
    sessionSeen: readStartupSplashSessionSeen(),
  });
}
