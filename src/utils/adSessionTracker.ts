import type { AdConfig } from '../components/player/AdPreroll';

const PLAYED_ADS_SESSION_KEY = 'flopshow_played_ad_ids_v1';

function readPlayedAdIds(): Set<string> {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return new Set();
  }
  try {
    const raw = sessionStorage.getItem(PLAYED_ADS_SESSION_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0))
      : new Set();
  } catch {
    return new Set();
  }
}

export function shouldPlayFirstPartyAd(
  adsConfig: AdConfig | null | undefined,
  contentId?: string | null
): boolean {
  if (!adsConfig || !adsConfig.enabled) return false;
  if (!adsConfig.mediaUrl || adsConfig.mediaUrl.trim() === '') return false;

  // When replayAdOnReopen is true (default), always play pre-roll ad even if returning to same title
  if (adsConfig.replayAdOnReopen !== false) {
    return true;
  }

  // When replayAdOnReopen is false, skip repeating on same contentId within this session
  if (!contentId) return true;
  return !readPlayedAdIds().has(contentId);
}

export function markFirstPartyAdPlayed(contentId?: string | null): void {
  if (!contentId || typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    const set = readPlayedAdIds();
    set.add(contentId);
    sessionStorage.setItem(PLAYED_ADS_SESSION_KEY, JSON.stringify(Array.from(set).slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}
