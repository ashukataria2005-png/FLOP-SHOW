export interface SocialLinks {
  telegram: string;
  instagram: string;
  facebook: string;
  youtube: string;
  twitter: string;
  linkedin: string;
}

export const DEFAULT_SOCIALS: SocialLinks = {
  telegram: 'https://t.me/flopshow_official',
  instagram: 'https://instagram.com/flopshow_official',
  facebook: 'https://facebook.com/flopshow.official',
  youtube: 'https://youtube.com/@flopshow',
  twitter: 'https://x.com/flopshow_app',
  linkedin: 'https://linkedin.com/company/flopshow',
};

export const SOCIAL_ALLOWED_HOSTS = [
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
] as const;

export function normalizeSocialUrl(
  rawUrl?: string | null,
  platform?: keyof SocialLinks
): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('@')) {
    const handle = trimmed.slice(1).trim();
    if (!handle) return '';
    if (platform === 'instagram') return `https://instagram.com/${handle}`;
    if (platform === 'twitter') return `https://x.com/${handle}`;
    if (platform === 'youtube') return `https://youtube.com/@${handle}`;
    return `https://t.me/${handle}`;
  }
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

export function normalizeSocialLinks(input?: Partial<SocialLinks> | null): SocialLinks {
  const merged: SocialLinks = { ...DEFAULT_SOCIALS, ...(input || {}) };
  return {
    telegram: normalizeSocialUrl(merged.telegram, 'telegram') || DEFAULT_SOCIALS.telegram,
    instagram: normalizeSocialUrl(merged.instagram, 'instagram') || DEFAULT_SOCIALS.instagram,
    facebook: normalizeSocialUrl(merged.facebook, 'facebook') || DEFAULT_SOCIALS.facebook,
    youtube: normalizeSocialUrl(merged.youtube, 'youtube') || DEFAULT_SOCIALS.youtube,
    twitter: normalizeSocialUrl(merged.twitter, 'twitter') || DEFAULT_SOCIALS.twitter,
    linkedin: normalizeSocialUrl(merged.linkedin, 'linkedin') || DEFAULT_SOCIALS.linkedin,
  };
}

export function openExternalSocialUrl(
  rawUrl?: string | null,
  event?: { preventDefault?: () => void; stopPropagation?: () => void }
): boolean {
  const normalized = normalizeSocialUrl(rawUrl);
  if (!normalized) {
    event?.preventDefault?.();
    return false;
  }
  if (typeof window !== 'undefined') {
    const bridge = (window as any).AndroidBridge;
    const isApk = Boolean((window as any).__FLOPSHOW_ANDROID_APK__) || Boolean(bridge?.openExternalUrl);
    if (isApk && bridge && typeof bridge.openExternalUrl === 'function') {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      try {
        bridge.openExternalUrl(normalized);
        return true;
      } catch {
        // Fallback to native link navigation below
      }
    }
  }
  return false;
}

export function getSavedSocials(): SocialLinks {
  try {
    const raw = localStorage.getItem('flopshow_social_links');
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeSocialLinks(parsed);
    }
  } catch {}
  return { ...DEFAULT_SOCIALS };
}

export function saveSocials(links: Partial<SocialLinks>): SocialLinks {
  const normalized = normalizeSocialLinks(links);
  try {
    localStorage.setItem('flopshow_social_links', JSON.stringify(normalized));
    if (normalized.telegram) {
      localStorage.setItem('flopshow_telegram_link', normalized.telegram);
    }
    window.dispatchEvent(new CustomEvent('flopshow_socials_updated', { detail: normalized }));
    window.dispatchEvent(new Event('storage'));
  } catch {}
  return normalized;
}
