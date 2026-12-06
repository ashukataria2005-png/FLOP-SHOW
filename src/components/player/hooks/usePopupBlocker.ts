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

    const originalWindowOpen = window.open;
    try {
      Object.defineProperty(window, 'open', {
        configurable: true,
        writable: true,
        value: () => null,
      });
    } catch {
      (window as any).open = () => null;
    }

    const handleWindowBlur = () => {
      try {
        const activeEl = document.activeElement;
        // If focus shifted into an embed iframe and triggered a window blur (pop-under attempt),
        // reclaim focus back onto the parent player window.
        if (activeEl && activeEl.tagName === 'IFRAME') {
          window.setTimeout(() => {
            try {
              window.focus();
            } catch {
              // Ignore focus restriction errors
            }
          }, 0);
        }
      } catch {
        // Ignore
      }
    };

    window.addEventListener('blur', handleWindowBlur);

    return () => {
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

/**
 * Unlocks orientation back to portrait and exits fullscreen.
 */
export async function exitLandscapeFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;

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
