import { useEffect } from 'react';
import {
  extractAllowedHostsFromConfig,
  getCachedRemoteStreamConfig,
} from '../../../../lib/sources/remoteStreamConfig';

const FIRST_PARTY_ALLOWED_HOSTS = [
  'mystakeindia.com',
  'flop-show-29a2.onrender.com',
  'flop-show.onrender.com',
];

const SOCIAL_ALLOWED_HOSTS = [
  'facebook.com',
  'fb.com',
  'm.facebook.com',
  'l.facebook.com',
  'fb.watch',
  'instagram.com',
  't.me',
  'telegram.me',
  'telegram.org',
  'whatsapp.com',
  'wa.me',
  'youtube.com',
  'youtu.be',
  'x.com',
  'twitter.com',
  'linkedin.com',
];

export function isHostWhitelisted(hostname: string, allowedHosts: readonly string[]): boolean {
  const cleanHost = hostname.trim().toLowerCase();
  if (!cleanHost) return false;
  return allowedHosts.some((entry) => {
    const cleanAllowed = entry.trim().toLowerCase();
    if (!cleanAllowed) return false;
    return cleanHost === cleanAllowed || cleanHost.endsWith(`.${cleanAllowed}`);
  });
}

export function isAllowedOrigin(origin: string, allowedHosts: readonly string[]): boolean {
  if (!origin || origin === 'null') return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return isHostWhitelisted(parsed.hostname, allowedHosts);
  } catch {
    return false;
  }
}

export function allowTopLevelNavigationTemporarily(): void {
  if (typeof window !== 'undefined') {
    (window as any).__FLOPSHOW_ALLOW_UNLOAD__ = true;
    window.setTimeout(() => {
      try {
        delete (window as any).__FLOPSHOW_ALLOW_UNLOAD__;
      } catch {
        // ignore
      }
    }, 1500);
  }
}

/**
 * Parent Window Popup & Click-Hijack Blocker Guard
 * - Temporarily overrides `window.open = () => null` while the player is mounted.
 * - Blocks middle-click (`auxclick`) and `target="_blank"` navigation outside dynamic `allowedHosts`.
 * - Guards against unexpected top-level `beforeunload` redirects while embed player is mounted.
 * - Guards against iframe blur / tab-under hijack attempts by reclaiming focus outside fullscreen.
 * - Restores original handlers cleanly on unmount.
 */
export function usePopupBlocker(
  active: boolean = true,
  options?: { allowedHosts?: readonly string[] }
): void {
  const hostsKey = Array.isArray(options?.allowedHosts)
    ? options!.allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean).sort().join(',')
    : '';

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const dynamicConfigHosts = hostsKey
      ? hostsKey.split(',').filter(Boolean)
      : extractAllowedHostsFromConfig(getCachedRemoteStreamConfig());

    const combinedAllowedHosts = Array.from(
      new Set<string>([
        ...FIRST_PARTY_ALLOWED_HOSTS,
        ...SOCIAL_ALLOWED_HOSTS,
        window.location.hostname.toLowerCase(),
        ...dynamicConfigHosts,
      ])
    );
    const blockedAdHostSuffixes = ['llvpn.com', 'vidly.pro'];

    const isDocumentFullscreen = (): boolean =>
      Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );

    const isUrlWhitelisted = (href: string): boolean => {
      const trimmed = (href || '').trim();
      if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
      try {
        const parsed = new URL(trimmed, window.location.origin);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        const host = parsed.hostname.toLowerCase();
        if (blockedAdHostSuffixes.some((adHost) => host === adHost || host.endsWith(`.${adHost}`))) {
          return false;
        }
        return isHostWhitelisted(host, combinedAllowedHosts);
      } catch {
        return false;
      }
    };

    const originalWindowOpen = window.open;
    const blockedWindowOpen = (url?: string | URL) => {
      if (typeof url === 'string' && isUrlWhitelisted(url) && !isDocumentFullscreen()) {
        // Allow only first-party downloads/app links explicitly opened outside iframe hijack
        const isOwnOrSocial = isHostWhitelisted(
          (() => {
            try {
              return new URL(url, window.location.origin).hostname;
            } catch {
              return '';
            }
          })(),
          [...FIRST_PARTY_ALLOWED_HOSTS, ...SOCIAL_ALLOWED_HOSTS, window.location.hostname.toLowerCase()]
        );
        if (isOwnOrSocial) {
          return originalWindowOpen.call(window, url, '_blank');
        }
      }
      try {
        if (!isDocumentFullscreen()) {
          window.focus();
        }
      } catch {
        // Ignore focus errors
      }
      return null;
    };

    try {
      Object.defineProperty(window, 'open', {
        configurable: true,
        writable: true,
        value: blockedWindowOpen,
      });
    } catch {
      (window as any).open = blockedWindowOpen;
    }

    const handlePopupLinkEvent = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a') as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = anchor.getAttribute('href') || '';
      const isFirstPartyException =
        Boolean(anchor.closest('[data-first-party-ad="true"]')) ||
        Boolean(anchor.closest('[data-social-link="true"]'));
      if (isFirstPartyException) return;

      const targetAttr = (anchor.getAttribute('target') || '').trim().toLowerCase();
      const isMiddleClick = e.type === 'auxclick' || e.button === 1;
      const whitelisted = isUrlWhitelisted(href);

      if (!whitelisted || (isMiddleClick && !href.startsWith('/')) || (targetAttr === '_blank' && !whitelisted)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if ((window as any).__FLOPSHOW_ALLOW_UNLOAD__) return;
      // Only guard top-level document against unexpected off-site redirects while player is active
      e.preventDefault();
      e.returnValue = '';
    };

    const handleWindowBlur = () => {
      try {
        // Never reclaim focus while the user is in fullscreen (tapping iframe/video controls
        // fires window.blur on mobile WebView/Chrome, and window.focus() drops fullscreen!).
        if (isDocumentFullscreen()) return;
        const activeEl = document.activeElement;
        if (activeEl && activeEl.tagName === 'IFRAME') {
          window.setTimeout(() => {
            try {
              if (!isDocumentFullscreen()) {
                window.focus();
              }
            } catch {
              // Ignore focus restriction errors
            }
          }, 0);
        }
      } catch {
        // Ignore
      }
    };

    const navigationObj = (window as any).navigation;
    const handleNavigateEvent = (e: any) => {
      if ((window as any).__FLOPSHOW_ALLOW_UNLOAD__) return;
      try {
        const destUrl = typeof e?.destination?.url === 'string' ? e.destination.url : '';
        if (!destUrl) return;
        const parsed = new URL(destUrl, window.location.origin);
        // Never block SPA history mutations inside our own host
        if (parsed.origin === window.location.origin) return;
        if (
          !isHostWhitelisted(parsed.hostname.toLowerCase(), [
            ...FIRST_PARTY_ALLOWED_HOSTS,
            ...SOCIAL_ALLOWED_HOSTS,
            window.location.hostname.toLowerCase(),
          ])
        ) {
          if (e.cancelable && typeof e.preventDefault === 'function') {
            e.preventDefault();
          }
        }
      } catch {
        // Ignore non-standard navigation events
      }
    };

    document.addEventListener('click', handlePopupLinkEvent, true);
    document.addEventListener('auxclick', handlePopupLinkEvent, true);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('blur', handleWindowBlur);
    if (navigationObj && typeof navigationObj.addEventListener === 'function') {
      navigationObj.addEventListener('navigate', handleNavigateEvent);
    }

    return () => {
      document.removeEventListener('click', handlePopupLinkEvent, true);
      document.removeEventListener('auxclick', handlePopupLinkEvent, true);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('blur', handleWindowBlur);
      if (navigationObj && typeof navigationObj.removeEventListener === 'function') {
        navigationObj.removeEventListener('navigate', handleNavigateEvent);
      }
      try {
        Object.defineProperty(window, 'open', {
          configurable: true,
          writable: true,
          value: originalWindowOpen,
        });
      } catch {
        (window as any).open = originalWindowOpen;
      }
    };
  }, [active, hostsKey]);
}

/**
 * Requests fullscreen + locks mobile orientation to horizontal landscape.
 * Safe to call synchronously inside a user-gesture click handler or on mount.
 */
export async function enterLandscapeFullscreen(targetElem?: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const elem = targetElem || document.documentElement;
  let entered = false;

  try {
    if (!document.fullscreenElement && !(document as any).webkitFullscreenElement) {
      if (elem.requestFullscreen) {
        await elem.requestFullscreen({ navigationUI: 'hide' } as any).catch(() => { });
        entered = true;
      } else if ((elem as any).webkitRequestFullscreen) {
        await (elem as any).webkitRequestFullscreen();
        entered = true;
      } else if ((elem as any).mozRequestFullScreen) {
        await (elem as any).mozRequestFullScreen();
        entered = true;
      } else if ((elem as any).msRequestFullscreen) {
        await (elem as any).msRequestFullscreen();
        entered = true;
      }
    } else {
      entered = true;
    }
  } catch {
    // Ignore fullscreen permission errors
  }

  try {
    if (window.screen?.orientation && 'lock' in window.screen.orientation) {
      await (window.screen.orientation as any).lock('landscape').catch(() => { });
    }
  } catch {
    // Ignore orientation lock errors on unsupported devices/browsers
  }

  return entered;
}

export type PlayerOrientationMode = 'landscape' | 'portrait';

export interface OrientationToggleResult {
  orientation: PlayerOrientationMode;
  enteredFullscreen: boolean;
  nativeLocked: boolean;
  cssRotationFallback: boolean;
}

/**
 * Detects whether the current device/browser screen is in landscape orientation.
 */
export function detectCurrentOrientation(): PlayerOrientationMode {
  if (typeof window === 'undefined') return 'landscape';
  const screenType = window.screen?.orientation?.type || '';
  if (screenType.startsWith('portrait')) return 'portrait';
  if (screenType.startsWith('landscape')) return 'landscape';
  return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
}

/**
 * Requests fullscreen if needed and locks screen orientation to landscape or portrait.
 * Falls back to a CSS 90deg viewport rotation when OS orientation lock is blocked/disabled.
 */
export async function togglePlayerOrientation(
  targetOrientation: PlayerOrientationMode,
  targetElem?: HTMLElement | null
): Promise<OrientationToggleResult> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      orientation: targetOrientation,
      enteredFullscreen: false,
      nativeLocked: false,
      cssRotationFallback: false,
    };
  }

  const elem = targetElem || document.documentElement;
  let enteredFullscreen = Boolean(
    document.fullscreenElement ||
    (document as any).webkitFullscreenElement ||
    (document as any).mozFullScreenElement ||
    (document as any).msFullscreenElement
  );

  if (targetOrientation === 'landscape') {
    // 1. Mobile browsers block screen.orientation.lock() outside fullscreen:
    //    enter container fullscreen first before attempting orientation lock.
    if (!enteredFullscreen) {
      try {
        if (elem.requestFullscreen) {
          await elem.requestFullscreen({ navigationUI: 'hide' } as any);
          enteredFullscreen = true;
        } else if ((elem as any).webkitRequestFullscreen) {
          await (elem as any).webkitRequestFullscreen();
          enteredFullscreen = true;
        } else if ((elem as any).mozRequestFullScreen) {
          await (elem as any).mozRequestFullScreen();
          enteredFullscreen = true;
        } else if ((elem as any).msRequestFullscreen) {
          await (elem as any).msRequestFullscreen();
          enteredFullscreen = true;
        }
      } catch {
        // Ignore fullscreen rejection; continue to orientation lock / CSS fallback
      }
    }

    // 2. Attempt native Screen Orientation API lock('landscape')
    let nativeLocked = false;
    try {
      if (window.screen?.orientation && 'lock' in window.screen.orientation) {
        await (window.screen.orientation as any).lock('landscape');
        nativeLocked = true;
      }
    } catch {
      nativeLocked = false;
    }

    // 3. If OS orientation lock is disabled/blocked and viewport is vertical, trigger CSS 90deg fallback
    const isPortraitViewport = window.innerHeight > window.innerWidth;
    const cssRotationFallback = !nativeLocked && isPortraitViewport;

    return {
      orientation: 'landscape',
      enteredFullscreen,
      nativeLocked,
      cssRotationFallback,
    };
  }

  // Switching to portrait
  let nativeLocked = false;
  try {
    if (window.screen?.orientation && 'lock' in window.screen.orientation) {
      await (window.screen.orientation as any).lock('portrait');
      nativeLocked = true;
    }
  } catch {
    nativeLocked = false;
  }

  if (!nativeLocked) {
    try {
      if (window.screen?.orientation && 'unlock' in window.screen.orientation) {
        window.screen.orientation.unlock();
      }
    } catch {
      // Ignore
    }
  }

  return {
    orientation: 'portrait',
    enteredFullscreen,
    nativeLocked,
    cssRotationFallback: false,
  };
}

/**
 * Restores portrait orientation and exits fullscreen.
 */
export async function exitLandscapeFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;

  try {
    if (window.screen?.orientation && 'lock' in window.screen.orientation) {
      await (window.screen.orientation as any).lock('portrait').catch(() => { });
    }
  } catch {
    // Ignore
  }

  try {
    if (window.screen?.orientation && 'unlock' in window.screen.orientation) {
      window.screen.orientation.unlock();
    }
  } catch {
    // Ignore
  }

  try {
    if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
      if (document.exitFullscreen) {
        await document.exitFullscreen().catch(() => { });
      } else if ((document as any).webkitExitFullscreen) {
        await (document as any).webkitExitFullscreen();
      } else if ((document as any).mozCancelFullScreen) {
        await (document as any).mozCancelFullScreen();
      } else if ((document as any).msExitFullscreen) {
        await (document as any).msExitFullscreen();
      }
    }
  } catch {
    // Ignore
  }
}
