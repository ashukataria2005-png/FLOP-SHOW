import { useEffect } from 'react';

/**
 * Parent Window Popup & Click-Hijack Blocker Guard
 * - Temporarily overrides `window.open = () => null` while the player is mounted.
 * - Guards against iframe blur / tab-under hijack attempts by reclaiming focus.
 * - Restores original `window.open` cleanly on unmount.
 */
export function usePopupBlocker(active: boolean = true): void {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const isDocumentFullscreen = (): boolean =>
      Boolean(
        document.fullscreenElement ||
          (document as any).webkitFullscreenElement ||
          (document as any).mozFullScreenElement ||
          (document as any).msFullscreenElement
      );

    const originalWindowOpen = window.open;
    const blockedWindowOpen = () => {
      try {
        if (!isDocumentFullscreen()) {
          window.focus();
        }
      } catch {
        // Ignore focus errors
      }
      // Return a stub whose .close() is a safe no-op and never leaves any popup window open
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

    const handlePopupClickHijack = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
      if (anchor) {
        const href = anchor.getAttribute('href') || '';
        const isFirstPartyApp = href.startsWith('/') || href.includes('mystakeindia.com') || href.includes('flop-show');
        const isSponsorClick = Boolean(anchor.closest('[data-first-party-ad="true"]'));
        if (!isFirstPartyApp && !isSponsorClick) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };

    const handleWindowBlur = () => {
      try {
        // Never reclaim focus while the user is in fullscreen (tapping iframe/video controls
        // fires window.blur on mobile WebView/Chrome, and window.focus() drops fullscreen!).
        if (isDocumentFullscreen()) return;
        const activeEl = document.activeElement;
        // If focus shifted into an embed iframe and triggered a window blur (pop-under attempt),
        // reclaim focus back onto the parent player window ONLY outside fullscreen.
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

    document.addEventListener('click', handlePopupClickHijack, true);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('click', handlePopupClickHijack, true);
      window.removeEventListener('blur', handleWindowBlur);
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
  }, [active]);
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
        await elem.requestFullscreen({ navigationUI: 'hide' } as any).catch(() => {});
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
      await (window.screen.orientation as any).lock('landscape').catch(() => {});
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
      await (window.screen.orientation as any).lock('portrait').catch(() => {});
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
        await document.exitFullscreen().catch(() => {});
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
