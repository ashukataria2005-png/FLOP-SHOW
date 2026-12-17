import crypto from 'crypto';
import { mediaRepository, MediaRecord } from '../repositories/mediaRepository.js';
import { contentRepository } from '../repositories/contentRepository.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { monetizationService } from './monetizationService.js';
import { subscriptionService } from './subscriptionService.js';
import { watchPassService } from './watchPassService.js';
import { getAdapter } from '../db/adapter.js';
import { adminService } from './adminService.js';
import { customizationConfigService } from './customizationConfigService.js';
import { parseYouTubeUrl, isValidMediaUrl } from '../utils/mediaUrl.js';

export interface MediaPlayableResponse {
  mediaId?: string;
  mediaType: 'MAIN' | 'TRAILER';
  sourceType: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
  url: string;
  embedUrl?: string;
  isYouTube: boolean;
  mimeType?: string | null;
  duration?: string | null;
  title: string;
  poster?: string;
  authorized: boolean;
  maxResolution?: '720p' | '1080p';
  downloadAllowed?: boolean;
  quality?: string;
  subtitles?: Array<{
    id?: string;
    label: string;
    language: string;
    url: string;
    format?: string;
  }>;
}

export const mediaService = {
  /**
   * Attach media to a movie/series content item
   */
  async attachContentMedia(
    contentId: string,
    params: {
      mediaType: 'MAIN' | 'TRAILER';
      sourceType?: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
      url: string;
      mimeType?: string;
      duration?: string;
      durationSeconds?: number;
      thumbnail?: string;
      isActive?: boolean;
    }
  ): Promise<MediaRecord> {
    const content = await contentRepository.findByIdOrSlug(contentId);
    if (!content) {
      const err = new Error('Content not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    const cleanUrl = params.url.trim();
    if (!cleanUrl) {
      const err = new Error('Media URL or upload path is required.');
      (err as any).statusCode = 400;
      throw err;
    }

    let detectedSource = params.sourceType || 'DIRECT_URL';
    const yt = parseYouTubeUrl(cleanUrl);

    if (yt.isYouTube) {
      detectedSource = 'YOUTUBE';
    } else if (cleanUrl.startsWith('/uploads/') || cleanUrl.startsWith('uploads/')) {
      detectedSource = 'UPLOAD';
    } else if (cleanUrl.includes('cloudinary.com') || params.sourceType === 'UPLOAD') {
      detectedSource = 'UPLOAD';
    } else if (detectedSource !== 'UPLOAD' && !isValidMediaUrl(cleanUrl)) {
      const err = new Error('Invalid URL. Please provide a valid http or https URL, or upload a file.');
      (err as any).statusCode = 400;
      throw err;
    }

    const now = new Date().toISOString();
    const mediaId = `med-${crypto.randomUUID()}`;

    await mediaRepository.create({
      id: mediaId,
      contentId: content.id,
      mediaType: params.mediaType,
      sourceType: detectedSource,
      url: cleanUrl,
      mimeType: params.mimeType || (cleanUrl.includes('.m3u8') ? 'application/x-mpegURL' : (detectedSource === 'YOUTUBE' ? 'video/youtube' : 'video/mp4')),
      duration: params.duration || null,
      durationSeconds: params.durationSeconds || 0,
      thumbnail: params.thumbnail || content.poster,
      isActive: params.isActive !== false ? 1 : 0,
      now,
    });

    if (params.mediaType === 'TRAILER') {
      await contentRepository.updateContent(content.id, { trailer_url: cleanUrl });
    } else if (params.mediaType === 'MAIN') {
      await contentRepository.updateContent(content.id, {
        video_url: cleanUrl,
      });
    }

    return (await mediaRepository.findById(mediaId))!;
  },

  /**
   * Attach media to a series episode
   */
  async attachEpisodeMedia(
    episodeId: string,
    params: {
      mediaType: 'MAIN' | 'TRAILER';
      sourceType?: 'UPLOAD' | 'DIRECT_URL' | 'YOUTUBE';
      url: string;
      mimeType?: string;
      duration?: string;
      durationSeconds?: number;
      thumbnail?: string;
      isActive?: boolean;
    }
  ): Promise<MediaRecord> {
    const db = getAdapter();
    const { rows } = await db.query('SELECT * FROM episodes WHERE id = ?', [episodeId]);
    const episode = rows[0] as any;
    if (!episode) {
      const err = new Error('Episode not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    const cleanUrl = params.url.trim();
    if (!cleanUrl) {
      const err = new Error('Media URL or upload path is required.');
      (err as any).statusCode = 400;
      throw err;
    }

    let detectedSource = params.sourceType || 'DIRECT_URL';
    const yt = parseYouTubeUrl(cleanUrl);

    if (yt.isYouTube) {
      detectedSource = 'YOUTUBE';
    } else if (cleanUrl.startsWith('/uploads/') || cleanUrl.startsWith('uploads/')) {
      detectedSource = 'UPLOAD';
    } else if (cleanUrl.includes('cloudinary.com') || params.sourceType === 'UPLOAD') {
      detectedSource = 'UPLOAD';
    } else if (detectedSource !== 'UPLOAD' && !isValidMediaUrl(cleanUrl)) {
      const err = new Error('Invalid URL. Please provide a valid http or https URL, or upload a file.');
      (err as any).statusCode = 400;
      throw err;
    }

    const now = new Date().toISOString();
    const mediaId = `med-${crypto.randomUUID()}`;

    await mediaRepository.create({
      id: mediaId,
      episodeId: episode.id,
      mediaType: params.mediaType,
      sourceType: detectedSource,
      url: cleanUrl,
      mimeType: params.mimeType || (cleanUrl.includes('.m3u8') ? 'application/x-mpegURL' : (detectedSource === 'YOUTUBE' ? 'video/youtube' : 'video/mp4')),
      duration: params.duration || episode.duration,
      durationSeconds: params.durationSeconds || episode.duration_seconds,
      thumbnail: params.thumbnail || episode.thumbnail,
      isActive: params.isActive !== false ? 1 : 0,
      now,
    });

    if (params.mediaType === 'MAIN') {
      await contentRepository.updateEpisode(episode.id, {
        video_url: cleanUrl,
      });
    }

    return (await mediaRepository.findById(mediaId))!;
  },

  /**
   * Get playable media for a movie with access control
   */
  async getPlayableContentMedia(
    contentId: string,
    mediaType: 'MAIN' | 'TRAILER',
    userId?: string,
    userRole?: string
  ): Promise<MediaPlayableResponse> {
    const content = await contentRepository.findByIdOrSlug(contentId);
    if (!content) {
      const err = new Error('Content not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    // 1. Trailers are always publicly authorized
    if (mediaType === 'TRAILER') {
      const trailerMedia = await mediaRepository.getActiveMediaForContent(content.id, 'TRAILER');
      const trailerUrl = trailerMedia ? trailerMedia.url : content.trailer_url;

      if (!trailerUrl) {
        const err = new Error('No trailer has been configured for this title yet.');
        (err as any).statusCode = 404;
        throw err;
      }

      const yt = parseYouTubeUrl(trailerUrl);
      return {
        mediaId: trailerMedia?.id,
        mediaType: 'TRAILER',
        sourceType: yt.isYouTube ? 'YOUTUBE' : (trailerMedia?.source_type || 'DIRECT_URL'),
        url: trailerUrl,
        embedUrl: yt.embedUrl,
        isYouTube: yt.isYouTube,
        mimeType: trailerMedia?.mime_type,
        title: `${content.title} — Official Trailer`,
        poster: content.backdrop || content.poster,
        authorized: true,
      };
    }

    // 2. Main video access control
    // ACCESS PRIORITY / ENTITLEMENT RULES:
    // 1. Admin user -> access allowed
    // 2. Free content -> access allowed
    // 3. Existing permanent/valid individual purchase -> access allowed
    // 4. Active Watch Pass across catalog -> access allowed
    // 5. Active full subscription -> access allowed according to existing subscription rules
    // 6. Otherwise -> access denied
    const settings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
    const plansDisabled = settings.plans_enabled === 'false';
    const isFree = content.price === 0 || plansDisabled;
    const isAdmin = userRole === 'ADMIN';
    const isOwned = isAdmin || (userId ? await purchaseRepository.isOwned(userId, content.id) : false);
    const hasActivePass = userId ? await watchPassService.hasActivePass(userId) : false;
    const hasActiveSub = userId ? await subscriptionService.hasActiveSubscription(userId) : false;

    if (!isAdmin && !isFree && !isOwned && !hasActivePass && !hasActiveSub) {
      const monetizationMode = await monetizationService.getMonetizationMode();
      const err = new Error(
        monetizationMode === 'SUBSCRIPTION'
          ? 'Active subscription or Watch Pass required to watch this movie.'
          : 'Purchase or Watch Pass required to watch this movie.'
      );
      (err as any).statusCode = 403;
      (err as any).code = monetizationMode === 'SUBSCRIPTION' ? 'SUBSCRIPTION_REQUIRED' : 'PURCHASE_REQUIRED';
      throw err;
    }

    // Determine quality and download capabilities
    let maxResolution: '720p' | '1080p' = '1080p';
    let downloadAllowed = true;

    if (!isAdmin && !isFree && !isOwned && !hasActiveSub) {
      if (hasActivePass && userId) {
        const passCaps = await watchPassService.getActivePassCapabilities(userId);
        maxResolution = passCaps.maxResolution;
        downloadAllowed = passCaps.downloadAllowed;
      }
    }

    const mainMedia = await mediaRepository.getActiveMediaForContent(content.id, 'MAIN');
    let mainVideoUrl = mainMedia ? mainMedia.url : content.video_url;

    // Trailer video must remain completely separate from MAIN movie video
    if (!mainMedia && content.trailer_url && mainVideoUrl === content.trailer_url) {
      mainVideoUrl = null;
    }

    if (!mainVideoUrl) {
      const err = new Error('Main video is not available yet. Use the Source Engine v2 endpoint.');
      (err as any).statusCode = 404;
      (err as any).code = 'MEDIA_NOT_CONFIGURED';
      throw err;
    }

    const yt = parseYouTubeUrl(mainVideoUrl);
    return {
      mediaId: mainMedia?.id,
      mediaType: 'MAIN',
      sourceType: yt.isYouTube ? 'YOUTUBE' : (mainMedia?.source_type || 'DIRECT_URL'),
      url: mainVideoUrl,
      embedUrl: yt.embedUrl,
      isYouTube: yt.isYouTube,
      mimeType: mainMedia?.mime_type || (mainVideoUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4'),
      duration: mainMedia?.duration || content.duration,
      title: content.title,
      poster: content.backdrop || content.poster,
      authorized: true,
      maxResolution,
      downloadAllowed,
    };
  },

  /**
   * Get playable media for an episode with access control
   */
  async getPlayableEpisodeMedia(
    episodeId: string,
    mediaType: 'MAIN' | 'TRAILER',
    userId?: string,
    userRole?: string
  ): Promise<MediaPlayableResponse> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT e.*, s.content_id, s.content_id as series_id, s.season_number, c.title as series_title, c.price,
              c.poster as series_poster, c.backdrop as series_backdrop,
              c.trailer_url as series_trailer_url
       FROM episodes e
       JOIN seasons s ON e.season_id = s.id
       JOIN content c ON s.content_id = c.id
       WHERE e.id = ?`,
      [episodeId]
    );
    const episode = rows[0] as any;

    if (!episode) {
      const err = new Error('Episode not found.');
      (err as any).statusCode = 404;
      throw err;
    }

    // Trailers are publicly authorized
    if (mediaType === 'TRAILER') {
      const trailerMedia = await mediaRepository.getActiveMediaForEpisode(episode.id, 'TRAILER');
      if (!trailerMedia || !trailerMedia.url) {
        const err = new Error('No trailer configured for this episode.');
        (err as any).statusCode = 404;
        throw err;
      }

      const yt = parseYouTubeUrl(trailerMedia.url);
      return {
        mediaId: trailerMedia.id,
        mediaType: 'TRAILER',
        sourceType: yt.isYouTube ? 'YOUTUBE' : trailerMedia.source_type,
        url: trailerMedia.url,
        embedUrl: yt.embedUrl,
        isYouTube: yt.isYouTube,
        title: `${episode.series_title} — ${episode.title} (Trailer)`,
        poster: episode.thumbnail || episode.series_backdrop,
        authorized: true,
      };
    }

    // Main episode access control
    // ACCESS PRIORITY / ENTITLEMENT RULES:
    // 1. Admin user -> access allowed
    // 2. Free content -> access allowed
    // 3. Existing permanent/valid individual purchase -> access allowed
    // 4. Active Watch Pass across catalog -> access allowed
    // 5. Active full subscription -> access allowed according to existing subscription rules
    // 6. Otherwise -> access denied
    const epSettings = await adminService.getSettings().catch(() => ({} as Record<string, string>));
    const epPlansDisabled = epSettings.plans_enabled === 'false';
    const isFreeBySetting = await customizationConfigService.isEpisodeUnlockedForFree(
      { id: episode.content_id, type: 'SERIES' },
      Number(episode.season_number || 1),
      Number(episode.episode_number || 1),
      episode.id
    ).catch(() => false);
    const isFree = episode.price === 0 || epPlansDisabled || isFreeBySetting;
    const isAdmin = userRole === 'ADMIN';
    const isOwned = isAdmin || (userId ? await purchaseRepository.isOwned(userId, episode.content_id) : false);
    const hasActivePass = userId ? await watchPassService.hasActivePass(userId) : false;
    const hasActiveSub = userId ? await subscriptionService.hasActiveSubscription(userId) : false;

    if (!isAdmin && !isFree && !isOwned && !hasActivePass && !hasActiveSub) {
      const monetizationMode = await monetizationService.getMonetizationMode();
      const err = new Error(
        monetizationMode === 'SUBSCRIPTION'
          ? 'Active subscription or Watch Pass required to watch this series episode.'
          : 'Purchase or Watch Pass required to watch this series episode.'
      );
      (err as any).statusCode = 403;
      (err as any).code = monetizationMode === 'SUBSCRIPTION' ? 'SUBSCRIPTION_REQUIRED' : 'PURCHASE_REQUIRED';
      throw err;
    }

    // Determine quality and download capabilities
    let maxResolution: '720p' | '1080p' = '1080p';
    let downloadAllowed = true;

    if (!isAdmin && !isFree && !isOwned && !hasActiveSub) {
      if (hasActivePass && userId) {
        const passCaps = await watchPassService.getActivePassCapabilities(userId);
        maxResolution = passCaps.maxResolution;
        downloadAllowed = passCaps.downloadAllowed;
      }
    }

    const mainMedia = await mediaRepository.getActiveMediaForEpisode(episode.id, 'MAIN');
    let videoUrl = mainMedia ? mainMedia.url : episode.video_url;

    // Ensure episode never accidentally uses the series trailer
    if (!mainMedia && episode.series_trailer_url && videoUrl === episode.series_trailer_url) {
      videoUrl = null;
    }

    if (!videoUrl) {
      const err = new Error('Episode video is not available yet.');
      (err as any).statusCode = 404;
      (err as any).code = 'MEDIA_NOT_CONFIGURED';
      throw err;
    }

    const yt = parseYouTubeUrl(videoUrl);
    return {
      mediaId: mainMedia?.id,
      mediaType: 'MAIN',
      sourceType: yt.isYouTube ? 'YOUTUBE' : (mainMedia?.source_type || 'DIRECT_URL'),
      url: videoUrl,
      embedUrl: yt.embedUrl,
      isYouTube: yt.isYouTube,
      mimeType: mainMedia?.mime_type || (videoUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4'),
      duration: episode.duration,
      title: `${episode.series_title}: ${(episode.title || '').replace(/^Episode\s*\d+\s*[:\-]\s*/i, '').trim() || episode.title}`,
      poster: episode.thumbnail || episode.series_backdrop,
      authorized: true,
      maxResolution,
      downloadAllowed,
    };
  },

  async getAllMediaForContent(contentId: string): Promise<MediaRecord[]> {
    return mediaRepository.getMediaForContent(contentId);
  },

  async getAllMediaForEpisode(episodeId: string): Promise<MediaRecord[]> {
    return mediaRepository.getMediaForEpisode(episodeId);
  },

  async deleteMedia(mediaId: string): Promise<void> {
    await mediaRepository.delete(mediaId);
  },
};
