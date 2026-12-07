import crypto from 'node:crypto';
import { config } from '../config/env.js';
import { getAdapter } from '../db/adapter.js';

export const DEFAULT_MOVIEBOX_STREAM_REFERER = 'https://123movienow.cc/';
export const DEFAULT_VIDLINK_API_DOMAIN = 'https://vidlink.pro';
export const MOVIEBOX_STREAM_REFERER = 'https://sportslive.wine';

export const DEFAULT_MOVIEBOX_WEB_DOMAINS = [
  'https://h5.aoneroom.com',
  'https://moviebox.pk',
  'https://moviebox.id',
  'https://movieboxapp.in',
] as const;

export const DEFAULT_MOVIEBOX_MOBILE_DOMAINS = [
  'https://api6.aoneroom.com',
  'https://api5.aoneroom.com',
  'https://api4.aoneroom.com',
  'https://api4sg.aoneroom.com',
  'https://api3.aoneroom.com',
  'https://api6sg.aoneroom.com',
  'https://api.inmoviebox.com',
] as const;

export interface DynamicMovieBoxDomainConfig {
  movieboxWebDomains: string[];
  movieboxMobileDomains: string[];
  movieboxStreamReferer: string;
  streamProxyUrl: string;
  vidlinkApiDomain: string;
}

export function parseDomainListSetting(raw: string | undefined | null, fallback: readonly string[]): string[] {
  if (!raw || typeof raw !== 'string') return [...fallback];
  const items = raw
    .split(/[\n,;]+/)
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(s => /^https?:\/\//i.test(s));
  return items.length > 0 ? Array.from(new Set(items)) : [...fallback];
}

let cachedDomainConfig: { expiresAt: number; value: DynamicMovieBoxDomainConfig } | null = null;

export function invalidateMovieBoxDomainConfigCache(): void {
  cachedDomainConfig = null;
  streamResolveCache.clear();
}

export async function getDynamicMovieBoxConfig(): Promise<DynamicMovieBoxDomainConfig> {
  if (cachedDomainConfig && cachedDomainConfig.expiresAt > Date.now()) {
    return cachedDomainConfig.value;
  }

  const result: DynamicMovieBoxDomainConfig = {
    movieboxWebDomains: [...DEFAULT_MOVIEBOX_WEB_DOMAINS],
    movieboxMobileDomains: [...DEFAULT_MOVIEBOX_MOBILE_DOMAINS],
    movieboxStreamReferer: DEFAULT_MOVIEBOX_STREAM_REFERER,
    streamProxyUrl: '',
    vidlinkApiDomain: DEFAULT_VIDLINK_API_DOMAIN,
  };

  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT key, value FROM app_settings WHERE key IN ('moviebox_web_domains', 'moviebox_mobile_domains', 'moviebox_stream_referer', 'stream_proxy_url', 'vidlink_api_domain');`
    );
    const map: Record<string, string> = {};
    for (const r of (rows || []) as Array<{ key?: string; value?: string }>) {
      if (r?.key && typeof r.value === 'string') map[r.key] = r.value;
    }
    result.movieboxWebDomains = parseDomainListSetting(map.moviebox_web_domains, DEFAULT_MOVIEBOX_WEB_DOMAINS);
    result.movieboxMobileDomains = parseDomainListSetting(map.moviebox_mobile_domains, DEFAULT_MOVIEBOX_MOBILE_DOMAINS);
    if (map.moviebox_stream_referer && /^https?:\/\//i.test(map.moviebox_stream_referer.trim())) {
      result.movieboxStreamReferer = map.moviebox_stream_referer.trim();
    }
    if (map.stream_proxy_url && /^https?:\/\//i.test(map.stream_proxy_url.trim())) {
      result.streamProxyUrl = map.stream_proxy_url.trim();
    }
    if (map.vidlink_api_domain && /^https?:\/\//i.test(map.vidlink_api_domain.trim())) {
      result.vidlinkApiDomain = map.vidlink_api_domain.trim().replace(/\/+$/, '');
    }
  } catch {
    // Use defaults if DB unavailable
  }

  cachedDomainConfig = { expiresAt: Date.now() + 30_000, value: result };
  return result;
}

const RETRY_STATUS_CODES = new Set([403, 406, 407, 429, 500, 502, 503, 504]);

const DEFAULT_SECRET_BYTES = Buffer.from([
  0xef, 0xa8, 0x91, 0x97, 0x4e, 0xec, 0xd3, 0x14, 0x8d, 0xf6, 0x3a, 0xa6, 0x11, 0x60, 0x2d, 0xef,
  0xd1, 0x01, 0x25, 0x9b, 0xa5, 0x21, 0x02, 0x2c, 0x57, 0xae, 0x05, 0x66, 0xbd, 0x8e,
]);

const SIGNATURE_BODY_MAX_BYTES = 102_400;
const STOCK_CERT_SHA256 = '03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410';
const BUILD_TAG_SALT = 'oneroom';

const DEPRECATION_NOTICE_MARKERS = [
  '1c7de0bd3393702d9191801f15f88f8d',
  '9a0461bc39da389663bf3dbb17091d3f',
  'b164fbfb4347792950bdfbfb563d39d9',
  '/notice.mp4',
];

export interface MovieBoxSubtitle {
  id: string;
  label: string;
  language: string;
  url: string;
  format: 'vtt' | 'srt';
}

export interface MovieBoxStreamCandidate {
  url: string;
  format: 'mp4' | 'hls' | 'dash';
  quality: string;
  resolution: number;
  codec?: string;
  isH264?: boolean;
  renderProxyBlocked?: boolean;
  sizeBytes?: number;
  resourceId?: string;
  headers: {
    userAgent: string;
    referer?: string;
    origin?: string;
    cookie?: string;
  };
}

export interface MovieBoxDubTrack {
  subjectId: string;
  language: string;
  label: string;
}

export interface MovieBoxResolveResult {
  subjectId: string;
  matchedTitle: string;
  stream: MovieBoxStreamCandidate;
  alternatives: MovieBoxStreamCandidate[];
  subtitles: MovieBoxSubtitle[];
  dubs: MovieBoxDubTrack[];
}

function md5Hex(input: Buffer | string): string {
  return crypto.createHash('md5').update(input).digest('hex');
}

function randomHex(len: number): string {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

function randomUuid(): string {
  return crypto.randomUUID();
}

function randomSpoofedIp(): string {
  const prefixes = ['103.241', '49.36', '117.195', '106.198', '122.162', '157.32', '182.70', '103.58', '27.60', '59.90'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const c = 1 + Math.floor(Math.random() * 253);
  const d = 1 + Math.floor(Math.random() * 253);
  return `${prefix}.${c}.${d}`;
}

function generateClientInfoAndUa(): { userAgent: string; clientInfo: Record<string, any> } {
  const androidVersions: Array<[string, string]> = [
    ['9', 'PQ3A.190605.03081104'],
    ['10', 'QP1A.191005.007.A3'],
    ['11', 'RP1A.200720.011'],
    ['12', 'S1B.220414.015'],
    ['13', 'TQ2A.230405.003'],
  ];
  const redmiDevices: Array<[string, string]> = [
    ['23078RKD5C', 'Redmi'],
    ['2201117TY', 'Redmi'],
    ['2201117TG', 'Redmi'],
    ['22101316G', 'Redmi'],
    ['21121210G', 'Redmi'],
    ['M2012K11AG', 'Redmi'],
    ['M2007J20CG', 'Redmi'],
  ];
  const versionCodes = [50020117, 50020118, 50020119, 50020120, 50020121];
  const networkTypes = ['NETWORK_WIFI', 'NETWORK_MOBILE'];
  const timezones = ['Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'America/New_York', 'Europe/London'];

  const android = androidVersions[Math.floor(Math.random() * androidVersions.length)];
  const device = redmiDevices[Math.floor(Math.random() * redmiDevices.length)];
  const versionCode = versionCodes[Math.floor(Math.random() * versionCodes.length)];
  const network = networkTypes[Math.floor(Math.random() * networkTypes.length)];
  const timezone = timezones[Math.floor(Math.random() * timezones.length)];
  const gaid = randomUuid();
  const deviceId = randomHex(32);

  const userAgent = `com.community.oneroom/${versionCode} (Linux; U; Android ${android[0]}; en_US; ${device[0]}; Build/${android[1]}; Cronet/135.0.7012.3)`;
  const clientInfo = {
    package_name: 'com.community.oneroom',
    version_name: '4.0.01.0813.03',
    version_code: versionCode,
    os: 'android',
    os_version: android[0],
    install_ch: 'ps',
    device_id: deviceId,
    install_store: 'ps',
    gaid,
    brand: device[1],
    model: device[0],
    system_language: 'en',
    net: network,
    region: 'US',
    timezone,
    sp_code: '40401',
    'X-Play-Mode': '2',
  };

  return { userAgent, clientInfo };
}

function generateXClientBuild(tsMs: number): string {
  const randPart = Math.floor(Math.random() * 1000);
  const secs = Math.floor(tsMs / 1000);
  const ms = String(tsMs % 1000).padStart(3, '0');
  const stamp = `${secs}${ms}000${randPart}`;
  const hash = md5Hex(`${STOCK_CERT_SHA256}${BUILD_TAG_SALT}${stamp}`);
  return `${stamp}.${hash}`;
}

function generateXClientToken(tsMs: number): string {
  const tsStr = String(tsMs);
  const reversed = tsStr.split('').reverse().join('');
  return `${tsStr},${md5Hex(reversed)}`;
}

function sortedQueryString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const params = new Map<string, string[]>();
    for (const [k, v] of parsed.searchParams.entries()) {
      const list = params.get(k) || [];
      list.push(v);
      params.set(k, list);
    }
    if (params.size === 0) return '';
    const parts: string[] = [];
    for (const key of Array.from(params.keys()).sort()) {
      for (const val of params.get(key)!) {
        parts.push(`${key}=${val}`);
      }
    }
    return parts.join('&');
  } catch {
    return '';
  }
}

function buildCanonicalString(
  method: string,
  accept: string,
  contentType: string,
  rawUrl: string,
  body: string | undefined,
  tsMs: number
): string {
  let canonicalUrl = rawUrl;
  try {
    const parsed = new URL(rawUrl);
    const query = sortedQueryString(rawUrl);
    canonicalUrl = query ? `${parsed.pathname}?${query}` : parsed.pathname;
  } catch {
    canonicalUrl = rawUrl;
  }

  let bodyHash = '';
  let bodyLength = '';
  if (typeof body === 'string') {
    const buf = Buffer.from(body, 'utf8');
    bodyLength = String(buf.length);
    const truncated = buf.length > SIGNATURE_BODY_MAX_BYTES ? buf.subarray(0, SIGNATURE_BODY_MAX_BYTES) : buf;
    bodyHash = md5Hex(truncated);
  }

  return [
    method.toUpperCase(),
    accept,
    contentType,
    bodyLength,
    String(tsMs),
    bodyHash,
    canonicalUrl,
  ].join('\n');
}

function generateXTrSignature(
  method: string,
  accept: string,
  contentType: string,
  rawUrl: string,
  body: string | undefined,
  tsMs: number
): string {
  const canonical = buildCanonicalString(method, accept, contentType, rawUrl, body, tsMs);
  const sigB64 = crypto
    .createHmac('md5', DEFAULT_SECRET_BYTES)
    .update(Buffer.from(canonical, 'utf8'))
    .digest('base64');
  return `${tsMs}|2|${sigB64}`;
}

export function cleanMovieboxTitle(raw: string): string {
  let s = (raw || '').trim();
  if (!s) return '';
  // Remove leading bracket tags like [Dub], [1080p], [RAW]
  s = s.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
  // Remove trailing quality/season/tag noise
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

function toDashMpd(urlStr: string): string | null {
  const base = (urlStr || '').replace(/[\*\/]+$/, '');
  if (base && /^https?:\/\//i.test(base) && base.includes('/dash/')) {
    return `${base}/index.mpd`;
  }
  return null;
}

function resolveDashManifestFromPolicy(signCookie: string): string | null {
  if (!signCookie) return null;
  for (const part of signCookie.split(';')) {
    const trimmed = part.trim();
    const prefixIdx = trimmed.indexOf('urlprefix=');
    if (prefixIdx >= 0) {
      const b64Token = trimmed.slice(prefixIdx + 'urlprefix='.length).split(':')[0].trim();
      const norm = b64Token.replace(/-/g, '+').replace(/_/g, '/');
      try {
        const decoded = Buffer.from(norm, 'base64').toString('utf8');
        const mpd = toDashMpd(decoded);
        if (mpd) return mpd;
      } catch {
        // ignore
      }
    }
    if (trimmed.startsWith('CloudFront-Policy=')) {
      const policyRaw = trimmed.slice('CloudFront-Policy='.length).trim();
      const norm = policyRaw.replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/');
      try {
        const json = JSON.parse(Buffer.from(norm, 'base64').toString('utf8'));
        const resource = json?.Statement?.[0]?.Resource;
        if (typeof resource === 'string') {
          const mpd = toDashMpd(resource);
          if (mpd) return mpd;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function parseJwtExpiry(token: string): number | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const norm = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const decoded = JSON.parse(Buffer.from(pad, 'base64').toString('utf8'));
    const exp = Number(decoded?.exp);
    return Number.isFinite(exp) && exp > 0 ? exp : null;
  } catch {
    return null;
  }
}

interface MovieBoxSession {
  token: string;
  expiresAt: number | null;
  createdAtSec: number;
}

function isSessionValid(session: MovieBoxSession | null): boolean {
  if (!session || !session.token.trim()) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expiresAt) {
    return nowSec + 60 < Math.min(session.expiresAt, session.createdAtSec + 2 * 3600);
  }
  return nowSec < session.createdAtSec + 2 * 3600;
}

const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  english: 'en',
  en: 'en',
  eng: 'en',
  hindi: 'hi',
  hi: 'hi',
  hin: 'hi',
  spanish: 'es',
  es: 'es',
  french: 'fr',
  fr: 'fr',
  german: 'de',
  de: 'de',
  italian: 'it',
  it: 'it',
  japanese: 'ja',
  ja: 'ja',
  korean: 'ko',
  ko: 'ko',
  chinese: 'zh',
  zh: 'zh',
  portuguese: 'pt',
  pt: 'pt',
  russian: 'ru',
  ru: 'ru',
  arabic: 'ar',
  ar: 'ar',
  turkish: 'tr',
  tr: 'tr',
  bengali: 'bn',
  bn: 'bn',
  tamil: 'ta',
  ta: 'ta',
  telugu: 'te',
  te: 'te',
  malayalam: 'ml',
  ml: 'ml',
  kannada: 'kn',
  kn: 'kn',
  marathi: 'mr',
  mr: 'mr',
  punjabi: 'pa',
  pa: 'pa',
  urdu: 'ur',
  ur: 'ur',
  indonesian: 'id',
  id: 'id',
};

function languageToCode(name?: string): string {
  const lower = (name || '').trim().toLowerCase();
  if (LANGUAGE_NAME_TO_CODE[lower]) return LANGUAGE_NAME_TO_CODE[lower];
  return lower.slice(0, 2) || 'en';
}

function parseResolutionNumber(raw: any): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string') {
    const m = raw.match(/(\d{3,4})/);
    if (m) return parseInt(m[1], 10);
  }
  return 0;
}

let lastMovieBoxDiagnostic = '';
export function getLastMovieBoxDiagnostic(): string {
  return lastMovieBoxDiagnostic;
}

class MovieBoxClient {
  private session: MovieBoxSession | null = null;
  private initPromise: Promise<string> | null = null;
  private activeBaseIdx = 0;
  private userAgent: string;
  private clientInfo: Record<string, any>;
  private spoofedIp: string;

  constructor() {
    const { userAgent, clientInfo } = generateClientInfoAndUa();
    this.userAgent = userAgent;
    this.clientInfo = clientInfo;
    this.spoofedIp = randomSpoofedIp();
  }

  public getUserAgent(): string {
    return this.userAgent;
  }

  private rotateIdentity(): void {
    const { userAgent, clientInfo } = generateClientInfoAndUa();
    this.userAgent = userAgent;
    this.clientInfo = clientInfo;
    this.spoofedIp = randomSpoofedIp();
  }

  private buildSignedHeaders(
    method: string,
    fullUrl: string,
    body: string | undefined,
    authToken: string | null
  ): Record<string, string> {
    const ts = Date.now();
    const accept = 'application/json';
    const contentType = 'application/json';

    const clientToken = generateXClientToken(ts);
    const signature = generateXTrSignature(method, accept, contentType, fullUrl, body, ts);
    const buildTag = generateXClientBuild(ts);
    const taggedInfo = JSON.stringify({
      ...this.clientInfo,
      'X-Client-Build': buildTag,
    });

    const headers: Record<string, string> = {
      'User-Agent': this.userAgent,
      Accept: accept,
      'Content-Type': contentType,
      Connection: 'keep-alive',
      'x-client-token': clientToken,
      'x-tr-signature': signature,
      'x-client-build': buildTag,
      'x-client-info': taggedInfo,
      'x-client-status': '0',
      'x-forwarded-for': this.spoofedIp,
    };

    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken}`;
    }
    return headers;
  }

  private absorbXUser(headers: Headers): void {
    const raw = headers.get('x-user');
    if (!raw) return;
    try {
      const json = JSON.parse(raw);
      const token = typeof json?.token === 'string' ? json.token.trim() : '';
      if (token) {
        this.session = {
          token,
          expiresAt: parseJwtExpiry(token),
          createdAtSec: Math.floor(Date.now() / 1000),
        };
      }
    } catch {
      // ignore invalid x-user header
    }
  }

  private async requestHosts(
    method: 'GET' | 'POST',
    pathAndQuery: string,
    body: string | undefined,
    authToken: string | null,
    signal?: AbortSignal
  ): Promise<any> {
    const dynConfig = await getDynamicMovieBoxConfig();
    const hostPool = dynConfig.movieboxMobileDomains;
    const startIdx = this.activeBaseIdx % hostPool.length;
    let backoffMs = 50;

    for (let i = 0; i < hostPool.length; i++) {
      if (signal?.aborted) {
        throw new Error('MovieBox request aborted');
      }
      if (i > 0) {
        await new Promise(resolve => setTimeout(resolve, backoffMs));
        backoffMs = 50;
      }

      const idx = (startIdx + i) % hostPool.length;
      const base = hostPool[idx];
      const fullUrl = `${base}${pathAndQuery}`;
      const headers = this.buildSignedHeaders(method, fullUrl, body, authToken);

      try {
        const hostTimeout = AbortSignal.timeout(4000);
        const combinedSignal =
          signal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([signal, hostTimeout])
            : hostTimeout;

        const resp = await fetch(fullUrl, {
          method,
          headers,
          body: method === 'POST' ? body : undefined,
          signal: combinedSignal,
        });

        this.absorbXUser(resp.headers);

        if (RETRY_STATUS_CODES.has(resp.status)) {
          lastMovieBoxDiagnostic = `host ${base} HTTP ${resp.status} on ${pathAndQuery.split('?')[0]}`;
          this.activeBaseIdx = (idx + 1) % hostPool.length;
          if (resp.status === 429) {
            const ra = Number(resp.headers.get('retry-after'));
            if (Number.isFinite(ra) && ra > 0) {
              backoffMs = Math.min(3000, ra * 1000);
            } else {
              backoffMs = 400;
            }
          }
          const err: any = new Error(`MovieBox API status ${resp.status}`);
          err.statusCode = resp.status;
          if (i === hostPool.length - 1) throw err;
          continue;
        }

        if (!resp.ok) {
          lastMovieBoxDiagnostic = `host ${base} non-OK HTTP ${resp.status} on ${pathAndQuery.split('?')[0]}`;
          const err: any = new Error(`MovieBox API status ${resp.status}`);
          err.statusCode = resp.status;
          throw err;
        }

        this.activeBaseIdx = idx;
        const json: any = await resp.json();
        if (json && typeof json === 'object' && 'code' in json && Number(json.code) !== 0 && !json.data) {
          const codeNum = Number(json.code);
          lastMovieBoxDiagnostic = `host ${base} BFF code ${codeNum}: ${json.message || 'error'}`;
          const err: any = new Error(`MovieBox BFF error code ${codeNum}: ${json.message || 'error'}`);
          err.statusCode = codeNum === 429 ? 429 : 401;
          throw err;
        }
        return json && typeof json === 'object' && 'data' in json ? json.data : json;
      } catch (err: any) {
        lastMovieBoxDiagnostic = `host ${base} err=${err?.message || String(err)} on ${pathAndQuery.split('?')[0]}`;
        if (err?.statusCode === 401) throw err;
        this.activeBaseIdx = (idx + 1) % hostPool.length;
        if (i === hostPool.length - 1) throw err;
      }
    }

    throw new Error('MovieBox all hosts exhausted');
  }

  private async ensureSession(signal?: AbortSignal): Promise<string> {
    if (isSessionValid(this.session)) {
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
          signal
        );
        const token = typeof data?.token === 'string' ? data.token.trim() : '';
        if (!token) {
          throw new Error('MovieBox visitor-login missing token');
        }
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

  private invalidateSession(): void {
    this.session = null;
    this.rotateIdentity();
  }

  private async request(
    method: 'GET' | 'POST',
    pathAndQuery: string,
    body?: any,
    signal?: AbortSignal
  ): Promise<any> {
    const bodyStr = body !== undefined ? JSON.stringify(body) : undefined;
    const token = await this.ensureSession(signal);

    try {
      return await this.requestHosts(method, pathAndQuery, bodyStr, token, signal);
    } catch (err: any) {
      if (err?.statusCode === 401 || err?.statusCode === 403 || String(err?.message || '').includes('exhausted')) {
        this.invalidateSession();
        const freshToken = await this.ensureSession(signal);
        return this.requestHosts(method, pathAndQuery, bodyStr, freshToken, signal);
      }
      throw err;
    }
  }

  public get(pathAndQuery: string, signal?: AbortSignal): Promise<any> {
    return this.request('GET', pathAndQuery, undefined, signal);
  }

  public post(pathAndQuery: string, body: any, signal?: AbortSignal): Promise<any> {
    return this.request('POST', pathAndQuery, body, signal);
  }

  public search(query: string, page = 1, signal?: AbortSignal): Promise<any> {
    return this.post(
      '/wefeed-mobile-bff/subject-api/search/v2',
      {
        keyword: query,
        page,
        perPage: 15,
        subjectType: 0,
      },
      signal
    );
  }

  public getPlayInfo(subjectId: string, season: number, episode: number, signal?: AbortSignal): Promise<any> {
    const path =
      season === 0 && episode === 0
        ? `/wefeed-mobile-bff/subject-api/play-info/v2?subjectId=${encodeURIComponent(subjectId)}`
        : `/wefeed-mobile-bff/subject-api/play-info/v2?subjectId=${encodeURIComponent(subjectId)}&se=${season}&ep=${episode}`;
    return this.get(path, signal);
  }

  public getSubjectDetails(subjectId: string, signal?: AbortSignal): Promise<any> {
    return this.get(`/wefeed-mobile-bff/subject-api/get?subjectId=${encodeURIComponent(subjectId)}`, signal);
  }

  public getResourcesV1(
    subjectId: string,
    season: number,
    episode: number,
    page = 1,
    signal?: AbortSignal
  ): Promise<any> {
    const path =
      season === 0 && episode === 0
        ? `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(subjectId)}&page=${page}&perPage=20`
        : `/wefeed-mobile-bff/subject-api/resource?subjectId=${encodeURIComponent(subjectId)}&se=${season}&ep=${episode}&page=${page}&perPage=20`;
    return this.get(path, signal);
  }

  public getResourcesV2(subjectId: string, season: number, episode: number, signal?: AbortSignal): Promise<any> {
    return this.get(
      `/wefeed-mobile-bff/subject-api/resource/v2?subjectId=${encodeURIComponent(subjectId)}&page=1&perPage=20&all=0&startPosition=1&endPosition=1&pagerMode=2&resolution=0&se=${season}&epFrom=${episode}&epTo=${episode}&isVip=true`,
      signal
    );
  }

  public getResourcePosition(
    subjectId: string,
    resourceId: string,
    failedUrl: string,
    signal?: AbortSignal
  ): Promise<any> {
    const params = new URLSearchParams({
      subjectId,
      resourceId,
      failUrl: failedUrl,
      failCode: '404',
      resourceNum: '0',
      isVip: 'true',
    });
    return this.get(`/wefeed-mobile-bff/subject-api/resource-position/v2?${params.toString()}`, signal);
  }

  public getExtCaptions(subjectId: string, resourceId: string, signal?: AbortSignal): Promise<any> {
    return this.get(
      `/wefeed-mobile-bff/subject-api/get-ext-captions?subjectId=${encodeURIComponent(subjectId)}&resourceId=${encodeURIComponent(resourceId)}`,
      signal
    );
  }
}

const singletonClient = new MovieBoxClient();

function extractSearchSubjects(payload: any): any[] {
  const resultsArr = payload?.data?.results ?? payload?.results;
  if (Array.isArray(resultsArr) && resultsArr.length > 0) {
    const combined: any[] = [];
    for (const r of resultsArr) {
      if (Array.isArray(r?.subjects)) {
        combined.push(...r.subjects);
      }
    }
    if (combined.length > 0) return combined;
  }
  const listSubjects = payload?.data?.list ?? payload?.list;
  if (Array.isArray(listSubjects)) {
    return listSubjects;
  }
  return [];
}

function scoreSubjectMatch(
  subject: any,
  targetTitle: string,
  targetMediaType: 'movie' | 'tv',
  targetYear?: number
): number {
  const sTitle = String(subject?.title || subject?.name || '');
  const normTarget = normalizeForMatch(targetTitle);
  const normCandidate = normalizeForMatch(sTitle);
  if (!normCandidate) return -1000;

  let score = 0;
  if (normCandidate === normTarget) {
    score += 100;
  } else if (normCandidate.startsWith(normTarget) || normTarget.startsWith(normCandidate)) {
    score += 65;
  } else {
    const targetWords = normTarget.split(/\s+/).filter(Boolean);
    const candWords = new Set(normCandidate.split(/\s+/).filter(Boolean));
    const hits = targetWords.filter(w => candWords.has(w)).length;
    score += Math.round((hits / Math.max(1, targetWords.length)) * 50);
  }

  const stype = Number(subject?.subjectType ?? subject?.stype ?? 1);
  const candType: 'movie' | 'tv' = stype === 2 ? 'tv' : 'movie';
  if (candType === targetMediaType) {
    score += 40;
  } else {
    score -= 40;
  }

  const rawYear = String(subject?.releaseDate || subject?.year || subject?.releaseInfo || '');
  const yearMatch = rawYear.match(/\b(19|20)\d{2}\b/);
  if (yearMatch && targetYear) {
    const candYear = parseInt(yearMatch[0], 10);
    const diff = Math.abs(candYear - targetYear);
    if (diff === 0) score += 25;
    else if (diff === 1) score += 10;
    else if (diff > 3) score -= 15;
  }

  return score;
}

function inferStreamFormat(rawUrl: string, declaredFormat?: string): 'mp4' | 'hls' | 'dash' {
  const lowerUrl = (rawUrl || '').toLowerCase();
  const lowerFmt = (declaredFormat || '').toLowerCase();
  if (lowerUrl.includes('.m3u8') || lowerFmt === 'hls' || lowerFmt === 'm3u8') return 'hls';
  if (lowerUrl.includes('.mpd') || lowerFmt === 'dash' || lowerFmt === 'mpd') return 'dash';
  return 'mp4';
}

function parseStreamsFromPlayInfo(
  playInfoPayload: any,
  userAgent: string
): MovieBoxStreamCandidate[] {
  const data = playInfoPayload?.data || playInfoPayload;
  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const results: MovieBoxStreamCandidate[] = [];

  for (const s of streams) {
    const streamId = s?.id !== undefined && s?.id !== null ? String(s.id) : undefined;
    const rawUrl = typeof s?.url === 'string' ? s.url.trim() : '';
    const signCookie = typeof s?.signCookie === 'string' ? s.signCookie.trim() : '';
    const formatType = typeof s?.format === 'string' ? s.format : 'MP4';
    const codecName = typeof s?.codecName === 'string' ? s.codecName : typeof s?.codec === 'string' ? s.codec : undefined;

    const resolvedUrl =
      !isDeprecationNoticeUrl(rawUrl) && /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : resolveDashManifestFromPolicy(signCookie);

    if (!resolvedUrl || isDeprecationNoticeUrl(resolvedUrl)) continue;

    const cleanCookie = signCookie
      ? signCookie
          .replace(/;+$/, '')
          .split(';')
          .map((p: string) => p.trim())
          .filter(Boolean)
          .join('; ')
      : undefined;

    const resStr = String(s?.resolutions || data?.displayResolutions || '1080,720,480');
    const parsedRes = resStr
      .split(',')
      .map(v => parseInt(v.trim(), 10))
      .filter(n => Number.isFinite(n) && n > 0)
      .sort((a, b) => b - a);
    const bestRes = parsedRes[0] || parseResolutionNumber(s?.resolution) || 1080;

    const fmt = inferStreamFormat(resolvedUrl, formatType);
    results.push({
      url: resolvedUrl,
      format: fmt,
      quality: `${bestRes}p`,
      resolution: bestRes,
      codec: codecName,
      sizeBytes: Number(s?.size) || undefined,
      resourceId: streamId,
      headers: cleanCookie
        ? {
            userAgent,
            referer: MOVIEBOX_STREAM_REFERER,
            cookie: cleanCookie,
          }
        : { userAgent },
    });
  }

  return results;
}

function parseStreamsFromDetectors(
  detailsPayload: any,
  season: number,
  episode: number,
  userAgent: string
): MovieBoxStreamCandidate[] {
  const data = detailsPayload?.data || detailsPayload;
  const detectors = Array.isArray(data?.resourceDetectors) ? data.resourceDetectors : [];
  const candidates: MovieBoxStreamCandidate[] = [];

  for (const det of detectors) {
    const items =
      Array.isArray(det?.resolutionList) && det.resolutionList.length > 0
        ? det.resolutionList
        : det?.downloadUrl
        ? [
            {
              resourceLink: det.downloadUrl,
              resolution: det.resolution,
              size: det.firstSize,
              resourceId: det.resourceId,
              se: 0,
              ep: 0,
            },
          ]
        : [];

    for (const item of items) {
      const se = Number(item?.se ?? 0) || 0;
      const ep = Number(item?.ep ?? 0) || 0;
      if (se !== season || ep !== episode) continue;

      const link = String(item?.resourceLink || item?.url || '').trim();
      if (!link || !/^https?:\/\//i.test(link) || isDeprecationNoticeUrl(link)) continue;

      const resNum = parseResolutionNumber(item?.resolution) || parseResolutionNumber(link) || 720;
      const codecName = typeof item?.codecName === 'string' ? item.codecName : typeof item?.codec === 'string' ? item.codec : undefined;
      const fmt = inferStreamFormat(link);
      candidates.push({
        url: link,
        format: fmt,
        quality: `${resNum}p`,
        resolution: resNum,
        codec: codecName,
        sizeBytes: Number(item?.size) || undefined,
        resourceId: item?.resourceId ? String(item.resourceId) : undefined,
        headers: { userAgent },
      });
    }
  }

  return candidates;
}

async function parseStreamsFromResourcesV2(
  client: MovieBoxClient,
  subjectId: string,
  resourcesPayload: any,
  season: number,
  episode: number,
  signal?: AbortSignal
): Promise<MovieBoxStreamCandidate[]> {
  const list = Array.isArray(resourcesPayload?.list) ? resourcesPayload.list : [];
  const results: MovieBoxStreamCandidate[] = [];

  for (const item of list) {
    const se = Number(item?.se ?? 0) || 0;
    const ep = Number(item?.ep ?? 0) || 0;
    if ((season !== 0 || episode !== 0) && (se !== season || ep !== episode)) continue;

    const rawLink = String(item?.resourceLink || item?.url || '').trim();
    const resId = item?.resourceId || item?.id ? String(item.resourceId || item.id) : undefined;
    const resNum = parseResolutionNumber(item?.resolution) || parseResolutionNumber(rawLink) || 720;
    const codecName = typeof item?.codecName === 'string' ? item.codecName : typeof item?.codec === 'string' ? item.codec : undefined;

    if (rawLink && /^https?:\/\//i.test(rawLink) && !isDeprecationNoticeUrl(rawLink)) {
      results.push({
        url: rawLink,
        format: inferStreamFormat(rawLink),
        quality: `${resNum}p`,
        resolution: resNum,
        codec: codecName,
        sizeBytes: Number(item?.size) || undefined,
        resourceId: resId,
        headers: { userAgent: client.getUserAgent() },
      });
      continue;
    }

    if (rawLink && isDeprecationNoticeUrl(rawLink) && resId) {
      try {
        const posPayload = await client.getResourcePosition(subjectId, resId, rawLink, signal);
        const posList = Array.isArray(posPayload?.list)
          ? posPayload.list
          : Array.isArray(posPayload?.data?.list)
          ? posPayload.data.list
          : [];
        for (const pItem of posList) {
          const pId = pItem?.resourceId || pItem?.id ? String(pItem.resourceId || pItem.id) : undefined;
          const pSe = Number(pItem?.se ?? 0) || 0;
          const pEp = Number(pItem?.ep ?? 0) || 0;
          if (pId !== resId || pSe !== se || pEp !== ep) continue;
          const recoveredUrl = String(pItem?.resourceLink || pItem?.url || '').trim();
          if (!recoveredUrl || !/^https?:\/\//i.test(recoveredUrl) || isDeprecationNoticeUrl(recoveredUrl)) {
            continue;
          }
          const recCodec =
            typeof pItem?.codecName === 'string'
              ? pItem.codecName
              : typeof pItem?.codec === 'string'
              ? pItem.codec
              : codecName;
          results.push({
            url: recoveredUrl,
            format: inferStreamFormat(recoveredUrl),
            quality: `${resNum}p`,
            resolution: resNum,
            codec: recCodec,
            sizeBytes: Number(pItem?.size || item?.size) || undefined,
            resourceId: resId,
            headers: { userAgent: client.getUserAgent() },
          });
        }
      } catch {
        // ignore individual resource recovery error
      }
    }
  }

  return results;
}

function parseExtCaptions(payload: any): MovieBoxSubtitle[] {
  const captions = payload?.extCaptions || payload?.data?.extCaptions;
  if (!Array.isArray(captions)) return [];

  const seenUrls = new Set<string>();
  const subs: MovieBoxSubtitle[] = [];

  for (const cap of captions) {
    const url = typeof cap?.url === 'string' ? cap.url.trim() : '';
    if (!url || !/^https?:\/\//i.test(url) || url.includes('aa348f2541d13ffe')) continue;
    const size = Number(cap?.size || 0);
    if (size > 0 && size <= 50) continue;

    const rawName = String(cap?.lanName || cap?.lan || 'Unknown').trim() || 'Unknown';
    if (rawName.toLowerCase() === 'in' && (size === 0 || size <= 100)) continue;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const fmt: 'vtt' | 'srt' = url.toLowerCase().includes('.srt') ? 'srt' : 'vtt';
    subs.push({
      id: `mb-sub-${subs.length}`,
      label: rawName,
      language: languageToCode(rawName),
      url,
      format: fmt,
    });
  }

  return subs;
}

function parseDubsFromDetails(detailsPayload: any): MovieBoxDubTrack[] {
  const subject = detailsPayload?.subject || detailsPayload?.data?.subject || detailsPayload;
  const dubs = Array.isArray(subject?.dubs) ? subject.dubs : [];
  return dubs
    .map((d: any) => {
      const subjectId = d?.subjectId !== undefined ? String(d.subjectId) : d?.id !== undefined ? String(d.id) : '';
      const language = String(d?.lanName || d?.language || d?.lang || 'Original').trim();
      const label = String(d?.title || d?.name || d?.lanName || language).trim();
      return { subjectId, language, label };
    })
    .filter((d: MovieBoxDubTrack) => Boolean(d.subjectId));
}

function looksHevcHint(c: MovieBoxStreamCandidate): boolean {
  const codec = (c.codec || '').toLowerCase();
  const url = (c.url || '').toLowerCase();
  return (
    codec.includes('hevc') ||
    codec.includes('265') ||
    url.includes('/h265/') ||
    url.includes('/265/') ||
    url.includes('atlantic_4k')
  );
}

function resolutionPreferenceScore(res: number): number {
  if (res === 1080) return 5;
  if (res === 720) return 4;
  if (res === 480) return 3;
  if (res >= 2160) return 2;
  if (res === 360) return 1;
  return 0;
}

function dedupeAndSortCandidates(candidates: MovieBoxStreamCandidate[]): MovieBoxStreamCandidate[] {
  const seen = new Set<string>();
  const valid: MovieBoxStreamCandidate[] = [];

  for (const c of candidates) {
    const baseKey = c.url.split('?')[0];
    if (!baseKey || seen.has(baseKey)) continue;
    seen.add(baseKey);
    valid.push(c);
  }

  return valid.sort((a, b) => {
    const aPlayableRank = a.format === 'dash' ? 0 : 1;
    const bPlayableRank = b.format === 'dash' ? 0 : 1;
    if (bPlayableRank !== aPlayableRank) return bPlayableRank - aPlayableRank;

    const aH264Rank = a.format === 'hls' || a.isH264 === true ? 2 : a.isH264 === false || looksHevcHint(a) ? 0 : 1;
    const bH264Rank = b.format === 'hls' || b.isH264 === true ? 2 : b.isH264 === false || looksHevcHint(b) ? 0 : 1;
    if (bH264Rank !== aH264Rank) return bH264Rank - aH264Rank;

    // Prefer direct browser-reachable CDN links over Render-blocked/proxy-only links (bcdnxw)
    const aDirect = a.url.toLowerCase().includes('bcdnxw.hakunaymatata.com') || Boolean(a.headers?.referer) ? 0 : 1;
    const bDirect = b.url.toLowerCase().includes('bcdnxw.hakunaymatata.com') || Boolean(b.headers?.referer) ? 0 : 1;
    if (bDirect !== aDirect) return bDirect - aDirect;

    const resDiff = resolutionPreferenceScore(b.resolution) - resolutionPreferenceScore(a.resolution);
    if (resDiff !== 0) return resDiff;

    return (a.sizeBytes || 0) - (b.sizeBytes || 0);
  });
}

/**
 * Probes candidate MP4 headers in parallel (first 32KB) to verify HTTP 200/206 reachability
 * and detect browser-compatible H.264 (avc1) vs HEVC (hvc1/hev1) codecs.
 */
async function probeStreamCodecs(
  candidates: MovieBoxStreamCandidate[],
  signal?: AbortSignal
): Promise<MovieBoxStreamCandidate[]> {
  const probeTargets: MovieBoxStreamCandidate[] = [];
  const untouched: MovieBoxStreamCandidate[] = [];

  for (const c of candidates) {
    if (/\s/.test(c.url) || /\.html(?:\/|$)/i.test(c.url)) continue;
    if (c.format === 'mp4' && probeTargets.length < 8) {
      probeTargets.push(c);
    } else {
      untouched.push(c);
    }
  }

  const probed = await Promise.all(
    probeTargets.map(async (c): Promise<MovieBoxStreamCandidate | null> => {
      const lowerUrl = c.url.toLowerCase();
      const isProxyCdn =
        lowerUrl.includes('bcdnxw.hakunaymatata.com') ||
        lowerUrl.includes('sbcdn') ||
        Boolean(c.headers.referer);

      try {
        const probeSignal =
          signal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([signal, AbortSignal.timeout(2000)])
            : AbortSignal.timeout(2000);

        const headers: Record<string, string> = {
          'User-Agent': c.headers.userAgent,
          Range: 'bytes=0-32767',
        };
        if (c.headers.referer) headers['Referer'] = c.headers.referer;
        if (c.headers.origin) headers['Origin'] = c.headers.origin;
        if (c.headers.cookie) headers['Cookie'] = c.headers.cookie;

        const resp = await fetch(c.url, { method: 'GET', headers, redirect: 'follow', signal: probeSignal });
        if (resp.status === 404 || resp.status === 410) return null;
        const ct = (resp.headers.get('content-type') || '').toLowerCase();

        if (!resp.ok || ct.includes('text/html') || ct.includes('application/json')) {
          try { await resp.body?.cancel(); } catch { }
          // Proxy-only CDNs (bcdnxw) return 426/403 on datacenter IPs; mark so streamExtractorService drops unless CF Worker proxy is set
          if (isProxyCdn && (resp.status === 426 || resp.status === 403 || resp.status === 428)) {
            return { ...c, renderProxyBlocked: true };
          }
          return null;
        }

        const buf = Buffer.from(await resp.arrayBuffer());
        const headText = buf.toString('latin1');
        if (headText.trimStart().startsWith('<')) return null;
        const hasAvc1 = headText.includes('avc1');
        const hasHevc = headText.includes('hvc1') || headText.includes('hev1');

        return {
          ...c,
          renderProxyBlocked: false,
          isH264: hasAvc1 ? true : hasHevc ? false : !looksHevcHint(c),
        };
      } catch {
        // Reject dead/unresolvable links cleanly
        return isProxyCdn ? { ...c, renderProxyBlocked: true } : null;
      }
    })
  );

  const reachable = probed.filter((x): x is MovieBoxStreamCandidate => x !== null);
  return dedupeAndSortCandidates([...reachable, ...untouched]);
}

const STREAM_RESOLVE_CACHE_TTL_MS = 3 * 60 * 1000;
const streamResolveCache = new Map<string, { expiresAt: number; result: MovieBoxResolveResult }>();

async function resolveFromH5WebHostsNode(
  subjectId: string,
  se: number,
  ep: number,
  userAgent: string,
  signal?: AbortSignal
): Promise<MovieBoxStreamCandidate[]> {
  try {
    const dynCfg = await getDynamicMovieBoxConfig();
    const webHosts = (dynCfg.movieboxWebDomains.length > 0 ? dynCfg.movieboxWebDomains : [...DEFAULT_MOVIEBOX_WEB_DOMAINS]).slice(0, 2);
    for (const host of webHosts) {
      const cleanHost = host.replace(/\/+$/, '');
      try {
        const detSig =
          signal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([signal, AbortSignal.timeout(1500)])
            : AbortSignal.timeout(1500);
        const detRes = await fetch(
          `${cleanHost}/wefeed-h5-bff/web/subject/detail?subjectId=${encodeURIComponent(subjectId)}`,
          {
            headers: {
              'User-Agent': userAgent,
              Accept: 'application/json',
              'X-Client-Info': JSON.stringify({ timezone: 'Asia/Kolkata' }),
            },
            signal: detSig,
          }
        );
        if (!detRes.ok) continue;
        const detJson: any = await detRes.json();
        const detailPath = String(detJson?.data?.subject?.detailPath || '').trim();
        if (!detailPath) continue;

        const playSig =
          signal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([signal, AbortSignal.timeout(2500)])
            : AbortSignal.timeout(2500);
        const playRes = await fetch(
          `${cleanHost}/wefeed-h5-bff/web/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}`,
          {
            headers: {
              'User-Agent': userAgent,
              Accept: 'application/json',
              Referer: `${cleanHost}/movies/${detailPath}`,
              'X-Client-Info': JSON.stringify({ timezone: 'Asia/Kolkata' }),
            },
            signal: playSig,
          }
        );
        if (!playRes.ok) continue;
        const playJson: any = await playRes.json();
        const hlsList: any[] = Array.isArray(playJson?.data?.hls) ? playJson.data.hls : [];
        const streamList: any[] = Array.isArray(playJson?.data?.streams) ? playJson.data.streams : [];
        const out: MovieBoxStreamCandidate[] = [];

        for (const s of [...hlsList, ...streamList]) {
          const rawUrl = String(s?.url || '').trim();
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || isDeprecationNoticeUrl(rawUrl)) continue;
          const resNum = parseResolutionNumber(s?.resolutions || s?.resolution) || 1080;
          const fmt = inferStreamFormat(rawUrl, s?.format);
          if (fmt === 'dash') continue;
          const codecName = typeof s?.codecName === 'string' ? s.codecName : typeof s?.codec === 'string' ? s.codec : undefined;
          const hevc = Boolean(
            (codecName && /hevc|265/i.test(codecName)) ||
            rawUrl.toLowerCase().includes('/h265/') ||
            rawUrl.toLowerCase().includes('/265/')
          );
          out.push({
            url: rawUrl,
            format: fmt,
            quality: `${resNum}p`,
            resolution: resNum,
            codec: codecName,
            isH264: fmt === 'hls' ? true : !hevc,
            sizeBytes: Number(s?.size) || undefined,
            headers: {
              userAgent,
              referer: dynCfg.movieboxStreamReferer || DEFAULT_MOVIEBOX_STREAM_REFERER,
            },
          });
        }
        if (out.length > 0) return out;
      } catch {
        // Try next H5 web host
      }
    }
  } catch {
    // Non-fatal
  }
  return [];
}

/**
 * Resolves live stream URL & subtitles from MovieBox (mesamirh/MovieBox-Tui HTTP API engine)
 * for any movie or TV series episode.
 */
export async function resolveMovieBoxStream(params: {
  title: string;
  releaseYear?: number;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  signal?: AbortSignal;
}): Promise<MovieBoxResolveResult | null> {
  const rawTitle = (params.title || '').trim();
  if (!rawTitle || /^TMDB\s+\d+$/i.test(rawTitle)) {
    lastMovieBoxDiagnostic = `missing/raw TMDB title "${rawTitle}"`;
    return null;
  }

  lastMovieBoxDiagnostic = '';
  const se = params.mediaType === 'tv' ? Math.max(1, Number(params.season) || 1) : 0;
  const ep = params.mediaType === 'tv' ? Math.max(1, Number(params.episode) || 1) : 0;
  const cacheKey = `${params.mediaType}:${normalizeForMatch(rawTitle)}:${params.releaseYear || 0}:${se}:${ep}`;
  const cached = streamResolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const cleanedTitle = cleanMovieboxTitle(rawTitle);
  const queries = Array.from(
    new Set(
      [cleanedTitle, rawTitle, cleanedTitle.split(':')[0]?.trim()].filter(
        q => q && q.length >= 2
      )
    )
  );

  const scoredCandidates = new Map<string, { subject: any; score: number }>();

  for (const query of queries) {
    try {
      const searchPayload = await singletonClient.search(query, 1, params.signal);
      const subjects = extractSearchSubjects(searchPayload);
      for (const s of subjects) {
        const sid =
          s?.subjectId !== undefined
            ? String(s.subjectId)
            : s?.id !== undefined
            ? String(s.id)
            : '';
        if (!sid) continue;
        const score = scoreSubjectMatch(s, rawTitle, params.mediaType, params.releaseYear);
        const prev = scoredCandidates.get(sid);
        if (!prev || score > prev.score) {
          scoredCandidates.set(sid, { subject: s, score });
        }
      }
      const maxScore = Math.max(-Infinity, ...Array.from(scoredCandidates.values()).map(v => v.score));
      if (maxScore >= 110) break;
    } catch (err: any) {
      lastMovieBoxDiagnostic = `search(${query}) threw: ${err?.message || String(err)}`;
      if (params.signal?.aborted) return null;
      if (config.nodeEnv !== 'production') {
        console.warn('[MovieBox] Search error:', err);
      }
    }
  }

  const topSubjects = Array.from(scoredCandidates.entries())
    .map(([subjectId, { subject, score }]) => ({ subjectId, subject, score }))
    .filter(item => item.score >= 15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (topSubjects.length === 0 && !lastMovieBoxDiagnostic) {
    lastMovieBoxDiagnostic = `search returned ${scoredCandidates.size} subjects, 0 passed score>=15 for "${rawTitle}"`;
  }

  for (const candidate of topSubjects) {
    const { subjectId, subject } = candidate;
    const [h5Res, detailsRes, playInfoRes, resourcesRes] = await Promise.allSettled([
      resolveFromH5WebHostsNode(subjectId, se, ep, singletonClient.getUserAgent(), params.signal),
      singletonClient.getSubjectDetails(subjectId, params.signal),
      singletonClient.getPlayInfo(subjectId, se, ep, params.signal),
      singletonClient.getResourcesV2(subjectId, se, ep, params.signal),
    ]);

    const rawCandidates: MovieBoxStreamCandidate[] = [];
    let dubs: MovieBoxDubTrack[] = [];

    if (h5Res.status === 'fulfilled' && h5Res.value.length > 0) {
      rawCandidates.push(...h5Res.value);
    }

    if (playInfoRes.status === 'fulfilled') {
      rawCandidates.push(...parseStreamsFromPlayInfo(playInfoRes.value, singletonClient.getUserAgent()));
    }

    if (detailsRes.status === 'fulfilled') {
      dubs = parseDubsFromDetails(detailsRes.value);
      rawCandidates.push(...parseStreamsFromDetectors(detailsRes.value, se, ep, singletonClient.getUserAgent()));
    }

    if (resourcesRes.status === 'fulfilled') {
      const fromResources = await parseStreamsFromResourcesV2(
        singletonClient,
        subjectId,
        resourcesRes.value,
        se,
        ep,
        params.signal
      );
      rawCandidates.push(...fromResources);
    }

    if (rawCandidates.length === 0) {
      try {
        const page = ep > 0 ? Math.floor((ep - 1) / 20) + 1 : 1;
        const v1Res = await singletonClient.getResourcesV1(subjectId, se, ep, page, params.signal);
        const fromV1 = await parseStreamsFromResourcesV2(
          singletonClient,
          subjectId,
          v1Res,
          se,
          ep,
          params.signal
        );
        rawCandidates.push(...fromV1);
      } catch {
        // ignore v1 fallback failure
      }
    }

    const initialSorted = dedupeAndSortCandidates(rawCandidates).filter(c => c.format !== 'dash');
    if (initialSorted.length === 0) {
      continue;
    }

    const sorted = await probeStreamCodecs(initialSorted, params.signal);
    if (sorted.length === 0) {
      continue;
    }

    const primary = sorted[0];
    let subtitles: MovieBoxSubtitle[] = [];
    if (primary.resourceId) {
      try {
        const capPayload = await singletonClient.getExtCaptions(subjectId, primary.resourceId, params.signal);
        subtitles = parseExtCaptions(capPayload);
      } catch {
        // Captions are optional
      }
    }

    const resolvedResult: MovieBoxResolveResult = {
      subjectId,
      matchedTitle: String(subject?.title || rawTitle),
      stream: primary,
      alternatives: sorted,
      subtitles,
      dubs,
    };

    if (streamResolveCache.size > 150) {
      const oldestKey = streamResolveCache.keys().next().value;
      if (oldestKey) streamResolveCache.delete(oldestKey);
    }
    streamResolveCache.set(cacheKey, {
      expiresAt: Date.now() + STREAM_RESOLVE_CACHE_TTL_MS,
      result: resolvedResult,
    });

    return resolvedResult;
  }

  if (!lastMovieBoxDiagnostic) {
    lastMovieBoxDiagnostic = `top ${topSubjects.length} subjects had 0 playable non-dash streams`;
  }
  return null;
}
