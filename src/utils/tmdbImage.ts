/**
 * Rewrites TMDB image URLs to optimal responsive sizes to minimize decode/paint overhead
 * on cards (`w342`), horizontal backdrops (`w780`), and active hero banners (`w1280`).
 */
export function optimizeTmdbImageUrl(
  url: string | undefined | null,
  size: 'w342' | 'w500' | 'w780' | 'w1280'
): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed || !trimmed.includes('image.tmdb.org/t/p/')) return trimmed;
  return trimmed.replace(/\/t\/p\/(?:original|w\d+)\//i, `/t/p/${size}/`);
}
