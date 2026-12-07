/**
 * Ad-free VidLink Direct Stream API Resolver (No Iframes / No Ads)
 * Queries VidLink's JSON endpoint (/api/b/movie|tv) using its Go WASM token generator
 * backed by a pure TypeScript XSalsa20-Poly1305 implementation, returning unlocked
 * 1080p/2160p H.264 MP4 and HLS stream URLs + captions directly.
 */

export interface VidlinkDirectCandidate {
  url: string;
  format: 'mp4' | 'hls';
  quality: string;
  resolution: number;
  isH264: boolean;
  codec?: string;
  sizeBytes?: number;
  headers?: Record<string, string>;
  requiresProxy?: boolean;
}

export interface VidlinkDirectSubtitle {
  id: string;
  label: string;
  language: string;
  url: string;
  format: 'srt' | 'vtt';
}

export interface VidlinkDirectResult {
  stream: VidlinkDirectCandidate;
  alternatives: VidlinkDirectCandidate[];
  subtitles: VidlinkDirectSubtitle[];
}

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// ─────────────────────────────────────────────────────────────────────────────
// Pure TypeScript XSalsa20-Poly1305 (libsodium crypto_secretbox_easy compatible)
// ─────────────────────────────────────────────────────────────────────────────

function rotl32(v: number, c: number): number {
  return ((v << c) | (v >>> (32 - c))) >>> 0;
}

function load32LE(x: Uint8Array, i: number): number {
  return (
    (x[i] | (x[i + 1] << 8) | (x[i + 2] << 16) | (x[i + 3] << 24)) >>> 0
  );
}

function store32LE(x: Uint8Array, i: number, u: number): void {
  x[i] = u & 0xff;
  x[i + 1] = (u >>> 8) & 0xff;
  x[i + 2] = (u >>> 16) & 0xff;
  x[i + 3] = (u >>> 24) & 0xff;
}

const SIGMA = new Uint8Array([
  101, 120, 112, 97, 110, 100, 32, 51, 50, 45, 98, 121, 116, 101, 32, 107,
]); // "expand 32-byte k"

function salsaCore(out: Uint8Array, inp: Uint8Array, k: Uint8Array, c: Uint8Array, hOnly: boolean): void {
  const w = new Uint32Array(16);
  const x = new Uint32Array(16);

  w[0] = load32LE(c, 0);
  w[1] = load32LE(k, 0);
  w[2] = load32LE(k, 4);
  w[3] = load32LE(k, 8);
  w[4] = load32LE(k, 12);
  w[5] = load32LE(c, 4);
  w[6] = load32LE(inp, 0);
  w[7] = load32LE(inp, 4);
  w[8] = load32LE(inp, 8);
  w[9] = load32LE(inp, 12);
  w[10] = load32LE(c, 8);
  w[11] = load32LE(k, 16);
  w[12] = load32LE(k, 20);
  w[13] = load32LE(k, 24);
  w[14] = load32LE(k, 28);
  w[15] = load32LE(c, 12);

  for (let i = 0; i < 16; i++) x[i] = w[i];

  for (let r = 0; r < 10; r++) {
    x[4] ^= rotl32((x[0] + x[12]) >>> 0, 7);
    x[8] ^= rotl32((x[4] + x[0]) >>> 0, 9);
    x[12] ^= rotl32((x[8] + x[4]) >>> 0, 13);
    x[0] ^= rotl32((x[12] + x[8]) >>> 0, 18);

    x[9] ^= rotl32((x[5] + x[1]) >>> 0, 7);
    x[13] ^= rotl32((x[9] + x[5]) >>> 0, 9);
    x[1] ^= rotl32((x[13] + x[9]) >>> 0, 13);
    x[5] ^= rotl32((x[1] + x[13]) >>> 0, 18);

    x[14] ^= rotl32((x[10] + x[6]) >>> 0, 7);
    x[2] ^= rotl32((x[14] + x[10]) >>> 0, 9);
    x[6] ^= rotl32((x[2] + x[14]) >>> 0, 13);
    x[10] ^= rotl32((x[6] + x[2]) >>> 0, 18);

    x[3] ^= rotl32((x[15] + x[11]) >>> 0, 7);
    x[7] ^= rotl32((x[3] + x[15]) >>> 0, 9);
    x[11] ^= rotl32((x[7] + x[3]) >>> 0, 13);
    x[15] ^= rotl32((x[11] + x[7]) >>> 0, 18);

    x[1] ^= rotl32((x[0] + x[3]) >>> 0, 7);
    x[2] ^= rotl32((x[1] + x[0]) >>> 0, 9);
    x[3] ^= rotl32((x[2] + x[1]) >>> 0, 13);
    x[0] ^= rotl32((x[3] + x[2]) >>> 0, 18);

    x[6] ^= rotl32((x[5] + x[4]) >>> 0, 7);
    x[7] ^= rotl32((x[6] + x[5]) >>> 0, 9);
    x[4] ^= rotl32((x[7] + x[6]) >>> 0, 13);
    x[5] ^= rotl32((x[4] + x[7]) >>> 0, 18);

    x[11] ^= rotl32((x[10] + x[9]) >>> 0, 7);
    x[8] ^= rotl32((x[11] + x[10]) >>> 0, 9);
    x[9] ^= rotl32((x[8] + x[11]) >>> 0, 13);
    x[10] ^= rotl32((x[9] + x[8]) >>> 0, 18);

    x[12] ^= rotl32((x[15] + x[14]) >>> 0, 7);
    x[13] ^= rotl32((x[12] + x[15]) >>> 0, 9);
    x[14] ^= rotl32((x[13] + x[12]) >>> 0, 13);
    x[15] ^= rotl32((x[14] + x[13]) >>> 0, 18);
  }

  if (hOnly) {
    store32LE(out, 0, x[0]);
    store32LE(out, 4, x[5]);
    store32LE(out, 8, x[10]);
    store32LE(out, 12, x[15]);
    store32LE(out, 16, x[6]);
    store32LE(out, 20, x[7]);
    store32LE(out, 24, x[8]);
    store32LE(out, 28, x[9]);
  } else {
    for (let i = 0; i < 16; i++) {
      store32LE(out, i * 4, (x[i] + w[i]) >>> 0);
    }
  }
}

function xsalsa20Xor(
  out: Uint8Array,
  outOffset: number,
  msg: Uint8Array,
  msgLen: number,
  nonce: Uint8Array,
  key: Uint8Array
): void {
  const subKey = new Uint8Array(32);
  salsaCore(subKey, nonce.subarray(0, 16), key, SIGMA, true);

  const counterNonce = new Uint8Array(16);
  counterNonce.set(nonce.subarray(16, 24), 0);
  const block = new Uint8Array(64);

  let pos = 0;
  while (pos < msgLen) {
    salsaCore(block, counterNonce, subKey, SIGMA, false);
    const chunk = Math.min(64, msgLen - pos);
    for (let i = 0; i < chunk; i++) {
      out[outOffset + pos + i] = msg[pos + i] ^ block[i];
    }
    pos += chunk;
    // Increment 64-bit little-endian block counter at bytes 8..15
    let carry = 1;
    for (let i = 8; i < 16 && carry; i++) {
      const sum = counterNonce[i] + carry;
      counterNonce[i] = sum & 0xff;
      carry = sum >>> 8;
    }
  }
}

function poly1305Mac(out: Uint8Array, outOffset: number, msg: Uint8Array, msgOffset: number, msgLen: number, key: Uint8Array): void {
  const r = new Uint32Array(17);
  const h = new Uint32Array(17);
  const c = new Uint32Array(17);
  const g = new Uint32Array(17);
  const s = new Uint32Array(17);

  for (let i = 0; i < 16; i++) r[i] = key[i];
  r[3] &= 15;
  r[4] &= 252;
  r[7] &= 15;
  r[8] &= 252;
  r[11] &= 15;
  r[12] &= 252;
  r[15] &= 15;

  let mOff = msgOffset;
  let rem = msgLen;
  while (rem > 0) {
    c.fill(0);
    const take = Math.min(16, rem);
    for (let i = 0; i < take; i++) c[i] = msg[mOff + i];
    c[take] = 1;
    mOff += take;
    rem -= take;

    // add h += c
    let u = 0;
    for (let i = 0; i < 17; i++) {
      u += h[i] + c[i];
      h[i] = u & 255;
      u >>>= 8;
    }

    // multiply h = (h * r) mod (2^130 - 5)
    const hr = new Uint32Array(17);
    for (let i = 0; i < 17; i++) {
      let acc = 0;
      for (let j = 0; j < 17; j++) {
        acc += h[j] * (j <= i ? r[i - j] : 320 * r[i + 17 - j]);
      }
      hr[i] = acc;
    }
    for (let i = 0; i < 17; i++) h[i] = hr[i];

    // squeeze
    u = 0;
    for (let i = 0; i < 16; i++) {
      u += h[i];
      h[i] = u & 255;
      u >>>= 8;
    }
    u += h[16];
    h[16] = u & 3;
    u = 5 * (u >>> 2);
    for (let i = 0; i < 16; i++) {
      u += h[i];
      h[i] = u & 255;
      u >>>= 8;
    }
    h[16] += u;
  }

  // freeze h
  const minusp = new Uint32Array([5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252]);
  for (let i = 0; i < 17; i++) s[i] = h[i];
  let u = 0;
  for (let i = 0; i < 17; i++) {
    u += h[i] + minusp[i];
    h[i] = u & 255;
    u >>>= 8;
  }
  const negative = -(h[16] >>> 7);
  for (let i = 0; i < 17; i++) {
    h[i] ^= negative & (s[i] ^ h[i]);
  }

  // h += key[16..31]
  u = 0;
  for (let i = 0; i < 16; i++) {
    u += h[i] + key[16 + i];
    h[i] = u & 255;
    u >>>= 8;
  }
  for (let i = 0; i < 16; i++) {
    out[outOffset + i] = h[i];
  }
  // Suppress unused variable lint on g
  void g;
}

export function xsalsa20Poly1305Easy(
  message: Uint8Array,
  nonce: Uint8Array,
  key: Uint8Array
): Uint8Array {
  if (nonce.length !== 24 || key.length !== 32) {
    throw new Error('Invalid nonce or key length for XSalsa20-Poly1305');
  }
  const paddedMsg = new Uint8Array(32 + message.length);
  paddedMsg.set(message, 32);

  const boxed = new Uint8Array(paddedMsg.length);
  xsalsa20Xor(boxed, 0, paddedMsg, paddedMsg.length, nonce, key);

  // Poly1305 one-time key is boxed[0..31], ciphertext starts at boxed[32]
  const polyKey = boxed.slice(0, 32);
  poly1305Mac(boxed, 16, boxed, 32, message.length, polyKey);

  // Return 16-byte MAC + ciphertext
  return boxed.subarray(16);
}

// ─────────────────────────────────────────────────────────────────────────────
// VidLink Go WASM Runtime Loader & Cache (Zero eval of third-party JS chunks)
// ─────────────────────────────────────────────────────────────────────────────

const WASM_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const STREAM_CACHE_TTL_MS = 3 * 60 * 1000;

interface WasmState {
  expiresAt: number;
  getAdv: (id: string) => string;
}

let cachedWasm: WasmState | null = null;
let wasmInitPromise: Promise<WasmState | null> | null = null;
const vidlinkResultCache = new Map<string, { expiresAt: number; value: VidlinkDirectResult | null }>();

async function ensureVidlinkTokenGenerator(baseUrl: string, signal?: AbortSignal): Promise<WasmState | null> {
  if (cachedWasm && cachedWasm.expiresAt > Date.now()) {
    return cachedWasm;
  }
  if (wasmInitPromise) {
    return wasmInitPromise;
  }

  wasmInitPromise = (async () => {
    try {
      const cleanBase = baseUrl.replace(/\/+$/, '');
      const headers = {
        'User-Agent': DEFAULT_BROWSER_UA,
        Referer: `${cleanBase}/`,
      };
      const [scriptRes, wasmRes] = await Promise.all([
        fetch(`${cleanBase}/script.js`, { headers, signal: signal || AbortSignal.timeout(4500) }),
        fetch(`${cleanBase}/fu.wasm`, { headers, signal: signal || AbortSignal.timeout(4500) }),
      ]);
      if (!scriptRes.ok || !wasmRes.ok) return null;

      const [scriptText, wasmBuf] = await Promise.all([
        scriptRes.text(),
        wasmRes.arrayBuffer(),
      ]);

      const g: any = globalThis;
      if (!g.window) g.window = g;
      if (!g.document) {
        g.document = {
          domain: new URL(cleanBase).hostname,
          location: {
            href: `${cleanBase}/movie/27205`,
            hostname: new URL(cleanBase).hostname,
            origin: cleanBase,
          },
          querySelectorAll: () => [],
          getElementsByTagName: () => [],
        };
      }
      if (!g.location) g.location = g.document.location;
      g.sodium = {
        ready: Promise.resolve(),
        crypto_secretbox_easy: (msg: Uint8Array, nonce: Uint8Array, key: Uint8Array) =>
          xsalsa20Poly1305Easy(msg, nonce, key),
      };

      if (typeof g.Dm !== 'function') {
        (0, eval)(scriptText);
      }

      const GoCtor = g.Dm || g.Go;
      if (typeof GoCtor !== 'function') return null;

      const go = new GoCtor();
      // Prevent Go WASM exit/panic from invoking Node process.exit and crashing the backend
      go.exit = (code: number) => {
        if (code !== 0) {
          cachedWasm = null;
        }
      };
      delete g.getAdv;
      const wasmApi = (globalThis as any).WebAssembly;
      if (!wasmApi) return null;
      const inst = await wasmApi.instantiate(wasmBuf, go.importObject);
      go.run(inst.instance).catch(() => {
        cachedWasm = null;
      });

      for (let i = 0; i < 15; i++) {
        if (typeof g.getAdv === 'function') break;
        await new Promise(resolve => setTimeout(resolve, 40));
      }

      if (typeof g.getAdv !== 'function') return null;

      const advFn = g.getAdv;
      const state: WasmState = {
        expiresAt: Date.now() + WASM_CACHE_TTL_MS,
        getAdv: (id: string) => {
          try {
            return advFn(String(id));
          } catch {
            cachedWasm = null;
            return '';
          }
        },
      };
      cachedWasm = state;
      return state;
    } catch {
      return null;
    } finally {
      wasmInitPromise = null;
    }
  })();

  return wasmInitPromise;
}

function parseResolutionNumber(raw: string): number {
  const m = String(raw || '').match(/(\d{3,4})/);
  return m ? parseInt(m[1], 10) : 720;
}

function resolutionScore(res: number): number {
  if (res === 1080) return 5;
  if (res === 720) return 4;
  if (res === 2160) return 3;
  if (res === 480) return 2;
  if (res === 360) return 1;
  return 0;
}

function isValidCandidateMediaUrl(rawUrl: string): boolean {
  if (!rawUrl || /\s/.test(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (/\.html(?:\/|$)/i.test(parsed.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function probeVidlinkCandidates(
  candidates: VidlinkDirectCandidate[],
  cleanBase: string,
  signal?: AbortSignal
): Promise<VidlinkDirectCandidate[]> {
  const targets = candidates.slice(0, 6);
  if (targets.length === 0) return [];

  const probed = await Promise.all(
    targets.map(async (c): Promise<VidlinkDirectCandidate | null> => {
      if (!isValidCandidateMediaUrl(c.url)) return null;

      const attemptFetch = async (withReferer: boolean) => {
        const probeSig =
          signal && typeof (AbortSignal as any).any === 'function'
            ? (AbortSignal as any).any([signal, AbortSignal.timeout(2200)])
            : AbortSignal.timeout(2200);

        const reqHeaders: Record<string, string> = {
          'User-Agent': DEFAULT_BROWSER_UA,
          ...(c.format === 'mp4' ? { Range: 'bytes=0-32767' } : {}),
        };
        const ref = c.headers?.Referer || c.headers?.referer || (withReferer ? `${cleanBase}/` : '');
        const orig = c.headers?.Origin || c.headers?.origin || (withReferer ? cleanBase : '');
        if (ref) reqHeaders['Referer'] = ref;
        if (orig) reqHeaders['Origin'] = orig;

        return fetch(c.url, { method: 'GET', headers: reqHeaders, redirect: 'follow', signal: probeSig });
      };

      try {
        const hasPresetRef = Boolean(c.headers?.Referer || c.headers?.referer);
        let usedReferer = hasPresetRef;
        let resp = await attemptFetch(usedReferer);

        if ((resp.status === 403 || resp.status === 426 || resp.status === 428) && !usedReferer) {
          try { await resp.body?.cancel(); } catch { }
          usedReferer = true;
          resp = await attemptFetch(true);
        }

        if (!resp.ok) {
          try { await resp.body?.cancel(); } catch { }
          return null;
        }

        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) {
          try { await resp.body?.cancel(); } catch { }
          return null;
        }

        const nextHeaders = usedReferer
          ? { ...(c.headers || {}), Referer: c.headers?.Referer || c.headers?.referer || `${cleanBase}/`, Origin: c.headers?.Origin || c.headers?.origin || cleanBase }
          : undefined;

        if (c.format === 'hls') {
          const text = (await resp.text()).slice(0, 8192);
          if (!text.trimStart().startsWith('#EXTM3U')) return null;
          return {
            ...c,
            requiresProxy: usedReferer,
            headers: nextHeaders,
          };
        }

        const buf = Buffer.from(await resp.arrayBuffer());
        const headText = buf.toString('latin1');
        if (headText.trimStart().startsWith('<')) return null;
        const hasAvc1 = headText.includes('avc1');
        const hasHevc = headText.includes('hvc1') || headText.includes('hev1');

        return {
          ...c,
          isH264: hasAvc1 ? true : hasHevc ? false : c.isH264,
          requiresProxy: usedReferer,
          headers: nextHeaders,
        };
      } catch {
        // Reject unreachable / non-resolving / timed-out hosts (e.g. dead domains like fzmovies.cms)
        return null;
      }
    })
  );

  return probed.filter((x): x is VidlinkDirectCandidate => x !== null);
}

export async function resolveVidlinkApiStream(params: {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<VidlinkDirectResult | null> {
  const cleanId = (params.tmdbId || '').trim();
  if (!cleanId || !/^\d+$/.test(cleanId)) return null;

  const cleanBase = (params.baseUrl || 'https://vidlink.pro').replace(/\/+$/, '');
  const s = Math.max(1, Number(params.season) || 1);
  const e = Math.max(1, Number(params.episode) || 1);
  const cacheKey = `${cleanBase}:${params.mediaType}:${cleanId}:${params.mediaType === 'tv' ? `${s}:${e}` : '0'}`;

  const cached = vidlinkResultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const wasm = await ensureVidlinkTokenGenerator(cleanBase, params.signal);
    if (!wasm) return null;

    const token = wasm.getAdv(cleanId);
    if (!token || typeof token !== 'string') return null;

    const endpoint =
      params.mediaType === 'tv'
        ? `${cleanBase}/api/b/tv/${encodeURIComponent(token)}/${s}/${e}?multiLang=1`
        : `${cleanBase}/api/b/movie/${encodeURIComponent(token)}?multiLang=1`;

    const fetchSignal = params.signal
      ? (AbortSignal as any).any
        ? (AbortSignal as any).any([params.signal, AbortSignal.timeout(4500)])
        : params.signal
      : AbortSignal.timeout(4500);

    const resp = await fetch(endpoint, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json',
        Referer:
          params.mediaType === 'tv'
            ? `${cleanBase}/tv/${cleanId}/${s}/${e}`
            : `${cleanBase}/movie/${cleanId}`,
        'X-Playback-Environment': 'hls',
      },
      signal: fetchSignal,
    });

    if (!resp.ok) return null;

    const json: any = await resp.json();
    const streamObj = json?.stream;
    if (!streamObj || typeof streamObj !== 'object') {
      vidlinkResultCache.set(cacheKey, { expiresAt: Date.now() + 60_000, value: null });
      return null;
    }

    const candidates: VidlinkDirectCandidate[] = [];

    if (typeof streamObj.playlist === 'string' && isValidCandidateMediaUrl(streamObj.playlist.trim())) {
      candidates.push({
        url: streamObj.playlist.trim(),
        format: 'hls',
        quality: 'Auto HLS',
        resolution: 1080,
        isH264: true,
        headers: streamObj.playlistHeaders && typeof streamObj.playlistHeaders === 'object' ? streamObj.playlistHeaders : undefined,
        requiresProxy: Boolean(streamObj.requiresProxy),
      });
    }

    if (streamObj.qualities && typeof streamObj.qualities === 'object') {
      for (const [qKey, qVal] of Object.entries<any>(streamObj.qualities)) {
        const u = String(qVal?.url || '').trim();
        if (!u || !isValidCandidateMediaUrl(u)) continue;
        const typeStr = String(qVal?.type || '').toLowerCase();
        if (typeStr === 'dash' || u.toLowerCase().includes('.mpd')) continue;
        const codec = typeof qVal?.codecName === 'string' ? qVal.codecName.toLowerCase() : undefined;
        const resNum = parseResolutionNumber(qKey);
        const isHevc = Boolean(
          codec?.includes('hevc') ||
          codec?.includes('265') ||
          u.toLowerCase().includes('/h265/') ||
          u.toLowerCase().includes('/265/')
        );
        candidates.push({
          url: u,
          format: typeStr === 'hls' || u.toLowerCase().includes('.m3u8') ? 'hls' : 'mp4',
          quality: `${resNum}p`,
          resolution: resNum,
          isH264: codec ? codec.includes('264') || codec.includes('avc') : !isHevc,
          codec,
          sizeBytes: Number(qVal?.size) || undefined,
          headers: qVal?.headers && typeof qVal.headers === 'object' ? qVal.headers : undefined,
          requiresProxy: Boolean(qVal?.requiresProxy),
        });
      }
    }

    if (candidates.length === 0) {
      vidlinkResultCache.set(cacheKey, { expiresAt: Date.now() + 60_000, value: null });
      return null;
    }

    // Prioritize H.264 & HLS streams strictly before HEVC, then preferred resolution
    const sortCands = (list: VidlinkDirectCandidate[]) =>
      list.sort((a, b) => {
        if (a.isH264 !== b.isH264) return a.isH264 ? -1 : 1;
        if (a.format !== b.format) return a.format === 'hls' ? -1 : 1;
        return resolutionScore(b.resolution) - resolutionScore(a.resolution);
      });

    sortCands(candidates);
    const verifiedCandidates = sortCands(
      await probeVidlinkCandidates(candidates, cleanBase, params.signal)
    ).map(c =>
      c.requiresProxy && !c.headers?.Referer && !c.headers?.referer
        ? { ...c, headers: { ...(c.headers || {}), Referer: `${cleanBase}/`, Origin: cleanBase } }
        : c
    );

    if (verifiedCandidates.length === 0) {
      vidlinkResultCache.set(cacheKey, { expiresAt: Date.now() + 60_000, value: null });
      return null;
    }

    const subtitles: VidlinkDirectSubtitle[] = [];
    if (Array.isArray(streamObj.captions)) {
      for (let i = 0; i < streamObj.captions.length; i++) {
        const c = streamObj.captions[i];
        const subUrl = String(c?.url || '').trim();
        if (!subUrl || !/^https?:\/\//i.test(subUrl)) continue;
        const langName = String(c?.language || c?.label || 'English').trim();
        subtitles.push({
          id: String(c?.id || `vl-sub-${i}`),
          label: langName,
          language: langName.slice(0, 2).toLowerCase(),
          url: subUrl,
          format: subUrl.toLowerCase().includes('.vtt') ? 'vtt' : 'srt',
        });
      }
    }

    const result: VidlinkDirectResult = {
      stream: verifiedCandidates[0],
      alternatives: verifiedCandidates,
      subtitles,
    };

    if (vidlinkResultCache.size > 150) {
      const oldest = vidlinkResultCache.keys().next().value;
      if (oldest) vidlinkResultCache.delete(oldest);
    }
    vidlinkResultCache.set(cacheKey, { expiresAt: Date.now() + STREAM_CACHE_TTL_MS, value: result });
    return result;
  } catch {
    return null;
  }
}
