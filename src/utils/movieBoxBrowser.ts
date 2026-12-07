import {
  buildBrowserSignedHeaders,
  generateBrowserClientInfo,
} from './movieBoxCrypto';
import {
  DEFAULT_MOVIEBOX_MOBILE_DOMAINS,
  DEFAULT_MOVIEBOX_STREAM_REFERER,
  DEFAULT_MOVIEBOX_WEB_DOMAINS,
} from './mediaUrl';

const DEFAULT_HOST_POOL = DEFAULT_MOVIEBOX_MOBILE_DOMAINS;
const DEFAULT_WEB_POOL = DEFAULT_MOVIEBOX_WEB_DOMAINS;

const RETRY_STATUS_CODES = new Set([403, 406, 407, 429, 500, 502, 503, 504]);
const DEPRECATION_NOTICE_MARKERS = [
  '1c7de0bd3393702d9191801f15f88f8d',
  '9a0461bc39da389663bf3dbb17091d3f',
  'b164fbfb4347792950bdfbfb563d39d9',
  '/notice.mp4',
];

export interface BrowserMovieBoxCandidate {
  url: string;
  format: 'mp4' | 'hls';
  quality: string;
  resolution: number;
  isHevcHint: boolean;
  sizeBytes?: number;
}

export interface BrowserMovieBoxSubtitle {
  id: string;
  label: string;
  language: string;
  url: string;
  format: 'vtt' | 'srt';
}

export interface BrowserMovieBoxResult {
  subjectId: string;
  matchedTitle: string;
  streamUrl: string;
  format: 'mp4' | 'hls';
  quality: string;
  alternatives: BrowserMovieBoxCandidate[];
  subtitles?: BrowserMovieBoxSubtitle[];
}

export function invalidateBrowserMovieBoxCache(): void {
  browserResolveCache.clear();
}

function buildWorkerOrDirectUrl(
  rawUrl: string,
  proxyBaseUrl: string,
  referer: string,
  convertVtt = false
): string {
  const cleanProxy = (proxyBaseUrl || '').trim();
  if (!cleanProxy) return rawUrl;
  const encodedUrl = encodeURIComponent(rawUrl);
  const encodedRef = encodeURIComponent(referer || DEFAULT_MOVIEBOX_STREAM_REFERER);
  if (cleanProxy.includes('{url}')) {
    return (
      cleanProxy
        .replace(/\{url\}/gi, encodedUrl)
        .replace(/\{referer\}/gi, encodedRef) + (convertVtt ? '&convert=vtt' : '')
    );
  }
  const base = cleanProxy.replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  const params = new URLSearchParams();
  params.set('url', rawUrl);
  if (referer) params.set('referer', referer);
  if (convertVtt) params.set('convert', 'vtt');
  return `${base}${sep}${params.toString()}`;
}

function cleanMovieboxTitle(raw: string): string {
  let s = (raw || '').trim();
  if (!s) return '';
  s = s.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
  s = s
    .replace(/\s*-\s*(hindi\s*dub(?:bed)?|dubbed|subbed)\s*$/i, '')
    .replace(/\s*_(?:360|480|720|1080|2160)p\s*$/i, '')
    .replace(/\s*\[(?:19|20)\d{2}\]\s*$/i, '')
    .replace(/\s+(?:S\d{1,2}|Season\s*\d{1,2})\s*$/i, '')
    .replace(/\s*\((?:Director'?s Cut|Extended|Unrated)\)\s*$/i, '')
    .trim();
  return s;
}

function normalizeForMatch(raw: string): string {
  return cleanMovieboxTitle(raw)
    .replace(/\((?:19|20)\d{2}\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isDeprecationNoticeUrl(url: string): boolean {
  const lower = (url || '').toLowerCase();
  return (
    DEPRECATION_NOTICE_MARKERS.some(m => lower.includes(m)) ||
    (lower.includes('macdn.aoneroom.com') && lower.includes('/other/'))
  );
}

function parseResolutionNumber(raw: any): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string') {
    const m = raw.match(/(\d{3,4})/);
    if (m) return parseInt(m[1], 10);
  }
  return 0;
}

function looksHevcHint(url: string, codec?: string): boolean {
  const c = (codec || '').toLowerCase();
  const u = (url || '').toLowerCase();
  return (
    c.includes('hevc') ||
    c.includes('265') ||
    u.includes('/h265/') ||
    u.includes('/265/') ||
    u.includes('atlantic_4k')
  );
}

function parseJwtExpiry(token: string): number | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const norm = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const decoded = JSON.parse(atob(pad));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp : null;
  } catch {
    return null;
  }
}

interface SessionState {
  token: string;
  expiresAt: number | null;
  createdAtSec: number;
}

class BrowserMovieBoxClient {
  private session: SessionState | null = null;
  private initPromise: Promise<string> | null = null;
  private activeBaseIdx = 0;
  private clientInfo = generateBrowserClientInfo();

  private isSessionValid(): boolean {
    if (!this.session || !this.session.token.trim()) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (this.session.expiresAt) {
      return nowSec + 60 < Math.min(this.session.expiresAt, this.session.createdAtSec + 2 * 3600);
    }
    return nowSec < this.session.createdAtSec + 2 * 3600;
  }

  private invalidateSession(): void {
    this.session = null;
    this.clientInfo = generateBrowserClientInfo();
  }

  private async requestHosts(
    method: 'GET' | 'POST',
    pathAndQuery: string,
    body: string | undefined,
    authToken: string | null,
    hostPool: readonly string[] = DEFAULT_HOST_POOL
  ): Promise<any> {
    const activePool = hostPool.length > 0 ? hostPool : DEFAULT_HOST_POOL;
    const startIdx = this.activeBaseIdx % activePool.length;
    for (let i = 0; i < activePool.length; i++) {
      const idx = (startIdx + i) % activePool.length;
      const fullUrl = `${activePool[idx]}${pathAndQuery}`;
      const headers = buildBrowserSignedHeaders(method, fullUrl, body, authToken, this.clientInfo);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const resp = await fetch(fullUrl, {
          method,
          headers,
          body: method === 'POST' ? body : undefined,
          signal: controller.signal,
        });

        if (RETRY_STATUS_CODES.has(resp.status)) {
          this.activeBaseIdx = (idx + 1) % activePool.length;
          if (i === activePool.length - 1) {
            const err: any = new Error(`MovieBox HTTP ${resp.status}`);
            err.statusCode = resp.status;
            throw err;
          }
          continue;
        }

        if (!resp.ok) {
          const err: any = new Error(`MovieBox HTTP ${resp.status}`);
          err.statusCode = resp.status;
          throw err;
        }

        this.activeBaseIdx = idx;
        const json: any = await resp.json();
        if (json && typeof json === 'object' && 'code' in json && Number(json.code) !== 0 && !json.data) {
          const err: any = new Error(`MovieBox BFF code ${json.code}`);
          err.statusCode = 401;
          throw err;
        }
        return json && typeof json === 'object' && 'data' in json ? json.data : json;
      } catch (err: any) {
        if (err?.statusCode === 401) throw err;
        this.activeBaseIdx = (idx + 1) % activePool.length;
        if (i === activePool.length - 1) throw err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('MovieBox browser hosts exhausted');
  }

  private async ensureSession(hostPool: readonly string[] = DEFAULT_HOST_POOL): Promise<string> {
    if (this.isSessionValid()) {
      return this.session!.token;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      try {
        const data = await this.requestHosts(
          'POST',
          '/wefeed-mobile-bff/user-api/visitor-login',
          '{}',
          null,
          hostPool
        );
        const token = typeof data?.token === 'string' ? data.token.trim() : '';
        if (!token) throw new Error('MovieBox missing visitor token');
        this.session = {
          token,
          expiresAt: parseJwtExpiry(token),
          createdAtSec: Math.floor(Date.now() / 1000),
        };
        return token;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  private async request(
    method: 'GET' | 'POST',
    pathAndQuery: string,
    body?: any,
    hostPool: readonly string[] = DEFAULT_HOST_POOL
  ): Promise<any> {
    const bodyStr = body !== undefined ? JSON.stringify(body) : undefined;
    const token = await this.ensureSession(hostPool);
    try {
      return await this.requestHosts(method, pathAndQuery, bodyStr, token, hostPool);
    } catch (err: any) {
      if (err?.statusCode === 401 || err?.statusCode === 403 || String(err?.message || '').includes('exhausted')) {
        this.invalidateSession();
        const fresh = await this.ensureSession(hostPool);
        return this.requestHosts(method, pathAndQuery, bodyStr, fresh, hostPool);
      }
      throw err;
    }
  }

  public search(query: string, hostPool?: readonly string[]): Promise<any> {
    return this.request(
      'POST',
      '/wefeed-mobile-bff/subject-api/search/v2',
      {
        keyword: query,
        page: 1,
        perPage: 15,
        subjectType: 0,
      },
      hostPool
    );
  }

  public getSubjectDetails(subjectId: string, hostPool?: readonly string[]): Promise<any> {
    return this.request(
      'GET',
      `/wefeed-mobile-bff/subject-api/get?subjectId=${encodeURIComponent(subjectId)}`,
      undefined,
      hostPool
    );
  }

  public getResourcesV2(subjectId: string, se: number, ep: number, hostPool?: readonly string[]): Promise<any> {
    return this.request(
      'GET',
      `/wefeed-mobile-bff/subject-api/resource/v2?subjectId=${encodeURIComponent(subjectId)}&page=1&perPage=20&all=0&startPosition=1&endPosition=1&pagerMode=2&resolution=0&se=${se}&epFrom=${ep}&epTo=${ep}&isVip=true`,
      undefined,
      hostPool
    );
  }

  public getResourcesV1(subjectId: string, se: number, ep: number, page = 1, hostPool?: readonly string[]): Promise<any> {
    const path =
      se === 0 && ep === 0
        ? `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(subjectId)}&page=${page}&perPage=20`
        : `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&page=${page}&perPage=20`;
    return this.request('GET', path, undefined, hostPool);
  }

  public getResourcePosition(subjectId: string, resourceId: string, failedUrl: string, hostPool?: readonly string[]): Promise<any> {
    const params = new URLSearchParams({
      subjectId,
      resourceId,
      failUrl: failedUrl,
      failCode: '404',
      resourceNum: '0',
      isVip: 'true',
    });
    return this.request('GET', `/wefeed-mobile-bff/subject-api/resource-position/v2?${params.toString()}`, undefined, hostPool);
  }
}

const browserClient = new BrowserMovieBoxClient();
const browserResolveCache = new Map<string, { expiresAt: number; result: BrowserMovieBoxResult }>();

function extractSearchSubjects(payload: any): any[] {
  const resultsArr = payload?.data?.results ?? payload?.results;
  if (Array.isArray(resultsArr) && resultsArr.length > 0) {
    const combined: any[] = [];
    for (const r of resultsArr) {
      if (Array.isArray(r?.subjects)) combined.push(...r.subjects);
    }
    if (combined.length > 0) return combined;
  }
  const listSubjects = payload?.data?.list ?? payload?.list;
  return Array.isArray(listSubjects) ? listSubjects : [];
}

function scoreSubjectMatch(
  subject: any,
  targetTitle: string,
  targetMediaType: 'movie' | 'tv',
  targetYear?: number
): number {
  const sTitle = String(subject?.title || subject?.name || '');
  const normTarget = normalizeForMatch(targetTitle);
  const normCand = normalizeForMatch(sTitle);
  if (!normCand) return -1000;

  let score = 0;
  if (normCand === normTarget) score += 100;
  else if (normCand.startsWith(normTarget) || normTarget.startsWith(normCand)) score += 65;
  else {
    const tWords = normTarget.split(/\s+/).filter(Boolean);
    const cWords = new Set(normCand.split(/\s+/).filter(Boolean));
    const hits = tWords.filter(w => cWords.has(w)).length;
    score += Math.round((hits / Math.max(1, tWords.length)) * 50);
  }

  const stype = Number(subject?.subjectType ?? subject?.stype ?? 1);
  score += (stype === 2 ? 'tv' : 'movie') === targetMediaType ? 40 : -40;

  const rawYear = String(subject?.releaseDate || subject?.year || subject?.releaseInfo || '');
  const ym = rawYear.match(/\b(19|20)\d{2}\b/);
  if (ym && targetYear) {
    const diff = Math.abs(parseInt(ym[0], 10) - targetYear);
    if (diff === 0) score += 25;
    else if (diff === 1) score += 10;
    else if (diff > 3) score -= 15;
  }
  return score;
}

function resolutionScore(res: number): number {
  if (res === 1080) return 5;
  if (res === 720) return 4;
  if (res === 480) return 3;
  if (res >= 2160) return 2;
  if (res === 360) return 1;
  return 0;
}

function isValidBrowserMediaUrl(rawUrl: string, hasWorkerProxy: boolean): boolean {
  if (!rawUrl || /\s/.test(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (/\.html(?:\/|$)/i.test(parsed.pathname)) return false;
    const host = parsed.hostname.toLowerCase();
    // Proxy-only CDNs return 429 text/html directly in browser without a proxy
    if (!hasWorkerProxy && (host.includes('bcdnxw.hakunaymatata.com') || host.includes('sbcdn'))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function probeBrowserMp4Codecs(
  candidates: BrowserMovieBoxCandidate[],
  allowHevc: boolean
): Promise<BrowserMovieBoxCandidate[]> {
  const toProbe: BrowserMovieBoxCandidate[] = [];
  const untouched: BrowserMovieBoxCandidate[] = [];

  for (const c of candidates) {
    if (c.format === 'mp4' && !c.isHevcHint && toProbe.length < 4) {
      toProbe.push(c);
    } else {
      untouched.push(c);
    }
  }

  if (toProbe.length === 0) {
    return allowHevc ? candidates : candidates.filter(c => !c.isHevcHint);
  }

  const probed = await Promise.all(
    toProbe.map(async (c): Promise<BrowserMovieBoxCandidate | null> => {
      try {
        const resp = await fetch(c.url, {
          method: 'GET',
          headers: { Range: 'bytes=0-32767' },
          signal: AbortSignal.timeout(2000),
        });
        if (!resp.ok) {
          return null;
        }

        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) return null;

        const buf = new Uint8Array(await resp.arrayBuffer());
        let text = '';
        for (let i = 0; i < buf.length; i++) {
          text += String.fromCharCode(buf[i]);
        }
        if (text.trimStart().startsWith('<')) return null;
        const hasAvc1 = text.includes('avc1');
        const hasHevc = text.includes('hvc1') || text.includes('hev1');

        if (hasHevc && !hasAvc1) {
          return { ...c, isHevcHint: true };
        }
        return c;
      } catch {
        // Direct hakunaymatata CDN lacks ACAO:* header so JS fetch hits CORS TypeError even though <video src> plays 206;
        // drop unknown/unreachable domains that error out
        const lower = c.url.toLowerCase();
        if (lower.includes('hakunaymatata.com') && !lower.includes('bcdnxw.hakunaymatata.com')) {
          return c;
        }
        return null;
      }
    })
  );

  const merged = [...probed.filter((x): x is BrowserMovieBoxCandidate => x !== null), ...untouched];
  return allowHevc ? merged : merged.filter(c => !c.isHevcHint);
}

async function resolveFromH5WebHost(
  subjectId: string,
  se: number,
  ep: number,
  webHosts: readonly string[],
  streamReferer: string,
  proxyBaseUrl: string,
  fallbackJsonProxyUrl = ''
): Promise<{ candidates: BrowserMovieBoxCandidate[]; subtitles: BrowserMovieBoxSubtitle[] }> {
  const candidates: BrowserMovieBoxCandidate[] = [];
  const subtitles: BrowserMovieBoxSubtitle[] = [];
  const cleanProxy = proxyBaseUrl.trim();
  const jsonProxy = cleanProxy || fallbackJsonProxyUrl.trim();
  if (!jsonProxy) {
    return { candidates, subtitles };
  }

  const pool = webHosts.length > 0 ? webHosts : DEFAULT_WEB_POOL;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

  for (const host of pool) {
    const cleanHost = host.replace(/\/+$/, '');
    try {
      const detRes = await fetch(
        `${cleanHost}/wefeed-h5-bff/web/subject/detail?subjectId=${encodeURIComponent(subjectId)}`,
        {
          headers: { Accept: 'application/json', 'X-Client-Info': JSON.stringify({ timezone: tz }) },
          signal: AbortSignal.timeout(3000),
        }
      );
      if (!detRes.ok) continue;
      const detJson: any = await detRes.json();
      const detailPath = String(detJson?.data?.subject?.detailPath || '').trim();
      if (!detailPath) continue;

      const rawPlayUrl = `${cleanHost}/wefeed-h5-bff/web/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}`;
      const playPageRef = `${cleanHost}/movies/${detailPath}`;
      const playRes = await fetch(buildWorkerOrDirectUrl(rawPlayUrl, jsonProxy, playPageRef, false), {
        signal: AbortSignal.timeout(4000),
      });
      if (!playRes.ok) continue;
      const playJson: any = await playRes.json();
      const hlsList: any[] = Array.isArray(playJson?.data?.hls) ? playJson.data.hls : [];
      const streamList: any[] = Array.isArray(playJson?.data?.streams) ? playJson.data.streams : [];

      for (const s of [...hlsList, ...streamList]) {
        const rawUrl = String(s?.url || '').trim();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || isDeprecationNoticeUrl(rawUrl)) continue;
        // Stream video URLs go through user Worker proxy if configured; otherwise play directly from browser IP
        const finalUrl = cleanProxy ? buildWorkerOrDirectUrl(rawUrl, cleanProxy, streamReferer, false) : rawUrl;
        const resNum = parseResolutionNumber(s?.resolutions || s?.resolution) || 1080;
        const fmt: 'mp4' | 'hls' =
          String(s?.format || '').toUpperCase() === 'HLS' || rawUrl.toLowerCase().includes('.m3u8')
            ? 'hls'
            : 'mp4';
        candidates.push({
          url: finalUrl,
          format: fmt,
          quality: `${resNum}p`,
          resolution: resNum,
          isHevcHint: looksHevcHint(rawUrl, s?.codecName),
          sizeBytes: Number(s?.size) || undefined,
        });
      }

      if (candidates.length > 0) {
        const firstId = (hlsList[0]?.id || streamList[0]?.id) ? String(hlsList[0]?.id || streamList[0]?.id) : '';
        const capFmt = hlsList.length > 0 ? 'HLS' : 'MP4';
        if (firstId) {
          try {
            const rawCapUrl = `${cleanHost}/wefeed-h5-bff/web/subject/caption?format=${capFmt}&id=${encodeURIComponent(firstId)}&subjectId=${encodeURIComponent(subjectId)}`;
            const capRes = await fetch(
              buildWorkerOrDirectUrl(rawCapUrl, jsonProxy, playPageRef, false),
              { signal: AbortSignal.timeout(3000) }
            );
            if (capRes.ok) {
              const capJson: any = await capRes.json();
              const caps: any[] = Array.isArray(capJson?.data?.captions) ? capJson.data.captions : [];
              for (const c of caps) {
                const subUrl = String(c?.url || '').trim();
                if (!subUrl || !/^https?:\/\//i.test(subUrl)) continue;
                subtitles.push({
                  id: String(c?.id || `mb-sub-${subtitles.length}`),
                  label: String(c?.lanName || c?.lan || 'English'),
                  language: String(c?.lan || 'en').slice(0, 2).toLowerCase(),
                  url: buildWorkerOrDirectUrl(subUrl, jsonProxy, streamReferer, subUrl.toLowerCase().includes('.srt')),
                  format: 'vtt',
                });
              }
            }
          } catch {
            // Optional captions
          }
        }
      }

      // Host responded cleanly with valid JSON; stop once streams were found
      if (candidates.length > 0) break;
    } catch {
      // Try next configured H5 host
    }
  }

  return { candidates, subtitles };
}

/**
 * Browser-side MovieBox live stream resolver.
 * Uses Admin-configured Web (H5) & Mobile API hosts plus optional Stream Proxy URL
 * to return browser-playable H.264/HLS streams first and avoid unplayable HEVC errors.
 */
export async function resolveMovieBoxInBrowser(params: {
  title: string;
  releaseYear?: number;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  webHosts?: string[];
  mobileHosts?: string[];
  streamReferer?: string;
  proxyBaseUrl?: string;
  fallbackJsonProxyUrl?: string;
  allowHevc?: boolean;
}): Promise<BrowserMovieBoxResult | null> {
  const rawTitle = (params.title || '').trim();
  if (!rawTitle || /^TMDB\s+\d+$/i.test(rawTitle)) return null;

  const mobileHosts = params.mobileHosts && params.mobileHosts.length > 0 ? params.mobileHosts : DEFAULT_HOST_POOL;
  const webHosts = params.webHosts && params.webHosts.length > 0 ? params.webHosts : DEFAULT_WEB_POOL;
  const streamReferer = (params.streamReferer || DEFAULT_MOVIEBOX_STREAM_REFERER).trim();
  const proxyBaseUrl = (params.proxyBaseUrl || '').trim();
  const allowHevc = params.allowHevc !== false;

  const se = params.mediaType === 'tv' ? Math.max(1, Number(params.season) || 1) : 0;
  const ep = params.mediaType === 'tv' ? Math.max(1, Number(params.episode) || 1) : 0;
  const cacheKey = `${params.mediaType}:${normalizeForMatch(rawTitle)}:${params.releaseYear || 0}:${se}:${ep}:${proxyBaseUrl}:${allowHevc}`;
  const cached = browserResolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const cleaned = cleanMovieboxTitle(rawTitle);
  const queries = Array.from(
    new Set([cleaned, rawTitle, cleaned.split(':')[0]?.trim()].filter(q => q && q.length >= 2))
  );

  const scored = new Map<string, { subject: any; score: number }>();
  for (const q of queries) {
    try {
      const payload = await browserClient.search(q, mobileHosts);
      for (const s of extractSearchSubjects(payload)) {
        const sid = s?.subjectId !== undefined ? String(s.subjectId) : s?.id !== undefined ? String(s.id) : '';
        if (!sid) continue;
        const sc = scoreSubjectMatch(s, rawTitle, params.mediaType, params.releaseYear);
        const prev = scored.get(sid);
        if (!prev || sc > prev.score) scored.set(sid, { subject: s, score: sc });
      }
      const best = Math.max(-Infinity, ...Array.from(scored.values()).map(v => v.score));
      if (best >= 110) break;
    } catch {
      // Try next query variant
    }
  }

  const topSubjects = Array.from(scored.entries())
    .map(([subjectId, v]) => ({ subjectId, subject: v.subject, score: v.score }))
    .filter(x => x.score >= 15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const cand of topSubjects) {
    const { subjectId, subject } = cand;
    const [h5Res, detRes, resV2] = await Promise.allSettled([
      resolveFromH5WebHost(
        subjectId,
        se,
        ep,
        webHosts,
        streamReferer,
        proxyBaseUrl,
        params.fallbackJsonProxyUrl || ''
      ),
      browserClient.getSubjectDetails(subjectId, mobileHosts),
      browserClient.getResourcesV2(subjectId, se, ep, mobileHosts),
    ]);

    const candidates: BrowserMovieBoxCandidate[] = [];
    const subtitles: BrowserMovieBoxSubtitle[] = [];

    if (h5Res.status === 'fulfilled') {
      candidates.push(...h5Res.value.candidates);
      subtitles.push(...h5Res.value.subtitles);
    }

    const items: any[] = [];
    if (detRes.status === 'fulfilled') {
      const detList = detRes.value?.data?.resourceDetectors || detRes.value?.resourceDetectors || [];
      for (const d of detList) {
        if (Array.isArray(d?.resolutionList) && d.resolutionList.length > 0) {
          items.push(...d.resolutionList);
        } else if (d?.downloadUrl) {
          items.push({
            resourceLink: d.downloadUrl,
            resolution: d.resolution,
            size: d.firstSize,
            resourceId: d.resourceId,
            codecName: d.codecName,
            se: 0,
            ep: 0,
          });
        }
      }
    }

    if (resV2.status === 'fulfilled') {
      const list = resV2.value?.list || resV2.value?.data?.list || [];
      if (Array.isArray(list)) items.push(...list);
    }

    if (items.length === 0 && candidates.length === 0) {
      try {
        const page = ep > 0 ? Math.floor((ep - 1) / 20) + 1 : 1;
        const v1 = await browserClient.getResourcesV1(subjectId, se, ep, page, mobileHosts);
        const list = v1?.list || v1?.data?.list || [];
        if (Array.isArray(list)) items.push(...list);
      } catch {
        // ignore v1 failure
      }
    }

    for (const item of items) {
      const iSe = Number(item?.se ?? 0) || 0;
      const iEp = Number(item?.ep ?? 0) || 0;
      if ((se !== 0 || ep !== 0) && (iSe !== se || iEp !== ep)) continue;

      let link = String(item?.resourceLink || item?.url || '').trim();
      const resId = item?.resourceId || item?.id ? String(item.resourceId || item.id) : undefined;
      const resNum = parseResolutionNumber(item?.resolution) || parseResolutionNumber(link) || 720;
      const codec = typeof item?.codecName === 'string' ? item.codecName : typeof item?.codec === 'string' ? item.codec : undefined;

      if (link && isDeprecationNoticeUrl(link) && resId) {
        try {
          const pos = await browserClient.getResourcePosition(subjectId, resId, link, mobileHosts);
          const posList = pos?.list || pos?.data?.list || [];
          const hit = Array.isArray(posList)
            ? posList.find((p: any) => String(p?.resourceId || p?.id) === resId && Number(p?.se ?? 0) === se && Number(p?.ep ?? 0) === ep)
            : null;
          const rec = String(hit?.resourceLink || hit?.url || '').trim();
          if (rec && /^https?:\/\//i.test(rec) && !isDeprecationNoticeUrl(rec)) {
            link = rec;
          } else {
            link = '';
          }
        } catch {
          link = '';
        }
      }

      if (!link || !isValidBrowserMediaUrl(link, Boolean(proxyBaseUrl)) || isDeprecationNoticeUrl(link)) continue;
      if (link.toLowerCase().includes('.mpd')) continue;

      const isHevc = looksHevcHint(link, codec);
      if (isHevc && !allowHevc) continue;

      const fmt: 'mp4' | 'hls' = link.toLowerCase().includes('.m3u8') ? 'hls' : 'mp4';
      candidates.push({
        url: link,
        format: fmt,
        quality: `${resNum}p`,
        resolution: resNum,
        isHevcHint: isHevc,
        sizeBytes: Number(item?.size) || undefined,
      });
    }

    const dedup = new Map<string, BrowserMovieBoxCandidate>();
    for (const c of candidates) {
      const k = c.url.split('?')[0];
      if (!dedup.has(k)) dedup.set(k, c);
    }

    const preSorted = Array.from(dedup.values())
      .filter(c => isValidBrowserMediaUrl(c.url, Boolean(proxyBaseUrl)))
      .sort((a, b) => {
        if (a.isHevcHint !== b.isHevcHint) return a.isHevcHint ? 1 : -1;
        const aDirect = a.url.toLowerCase().includes('bcdnxw.hakunaymatata.com') ? 0 : 1;
        const bDirect = b.url.toLowerCase().includes('bcdnxw.hakunaymatata.com') ? 0 : 1;
        if (aDirect !== bDirect) return bDirect - aDirect;
        const rDiff = resolutionScore(b.resolution) - resolutionScore(a.resolution);
        if (rDiff !== 0) return rDiff;
        return (a.sizeBytes || 0) - (b.sizeBytes || 0);
      });

    const sorted = await probeBrowserMp4Codecs(preSorted, allowHevc);

    if (sorted.length > 0) {
      const result: BrowserMovieBoxResult = {
        subjectId,
        matchedTitle: String(subject?.title || rawTitle),
        streamUrl: sorted[0].url,
        format: sorted[0].format,
        quality: sorted[0].quality,
        alternatives: sorted,
        subtitles: subtitles.length > 0 ? subtitles : undefined,
      };
      browserResolveCache.set(cacheKey, { expiresAt: Date.now() + 3 * 60 * 1000, result });
      return result;
    }
  }

  return null;
}
