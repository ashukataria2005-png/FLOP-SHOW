import { ProviderId } from '../../../lib/sources/StreamSource';
import { ProviderFailureReason } from '../../../lib/sources/ProviderResolver';
import { api } from '../api';

export type PlayerAnalyticsEvent =
  | {
      event: 'provider_attempt';
      contentId: string;
      tmdbId: string | null;
      imdbId?: string | null;
      mediaType: 'movie' | 'tv';
      season?: number;
      episode?: number;
      providerId: ProviderId;
      attemptNumber: number;
    }
  | {
      event: 'provider_failed';
      contentId: string;
      tmdbId: string | null;
      imdbId?: string | null;
      providerId: ProviderId;
      attemptNumber: number;
      reason: ProviderFailureReason;
      durationMs: number;
    }
  | {
      event: 'fallback_triggered';
      contentId: string;
      tmdbId: string | null;
      imdbId?: string | null;
      fromProviderId: ProviderId;
      toProviderId: ProviderId;
      reason: ProviderFailureReason;
    }
  | {
      event: 'all_providers_failed';
      contentId: string;
      tmdbId: string | null;
      imdbId?: string | null;
      attemptedProviders: ProviderId[];
      cooldownsActive: Record<string, boolean>;
    }
  | {
      event: 'server_selected';
      contentId: string;
      tmdbId: string | null;
      providerId: ProviderId;
      server: string;
    }
  | {
      event: 'hindi_unavailable';
      contentId: string;
      tmdbId: string | null;
      mediaType: 'movie' | 'tv';
      providerId: 'moonflix';
      selectedAudio: 'original' | 'none';
      serverUsed?: string;
    }
  | {
      event: 'primary_failed';
      contentId: string;
      tmdbId: string | null;
      mediaType: 'movie' | 'tv';
      providerId: 'moonflix';
      reason: string;
      durationMs: number;
      fallbackTo: 'bingeapi';
    };

const ANALYTICS_BUFFER_KEY = 'flopshow_player_analytics_events_v1';
const MAX_BUFFERED_EVENTS = 40;

export function getRecentPlayerAnalyticsEvents(): Array<PlayerAnalyticsEvent & { timestamp: string }> {
  try {
    if (typeof sessionStorage === 'undefined') return [];
    const raw = sessionStorage.getItem(ANALYTICS_BUFFER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function emitPlayerAnalyticsEvent(payload: PlayerAnalyticsEvent): void {
  const stamped = {
    ...payload,
    timestamp: new Date().toISOString(),
  };

  if (
    payload.event === 'provider_failed' ||
    payload.event === 'all_providers_failed' ||
    payload.event === 'primary_failed'
  ) {
    console.warn(`[PlayerAnalytics:${payload.event}]`, stamped);
  } else {
    console.info(`[PlayerAnalytics:${payload.event}]`, stamped);
  }

  try {
    if (typeof sessionStorage !== 'undefined') {
      const existing = getRecentPlayerAnalyticsEvents();
      const next = [stamped, ...existing].slice(0, MAX_BUFFERED_EVENTS);
      sessionStorage.setItem(ANALYTICS_BUFFER_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }

  api.sources.trackAnalytics(stamped);
}
