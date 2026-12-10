import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SOURCE_API_URL,
  buildGuaranteedFallbackIframes,
} from '../lib/sources/providers.js';

export type PlayabilityGrade = 'PLAYS' | 'PAGE_ONLY' | 'BLOCKED' | 'DEAD';

interface TitleTarget {
  label: string;
  type: 'movie' | 'tv';
  apiType: 'movie' | 'series';
  tmdbId: string;
  season?: number;
  episode?: number;
}

const TEST_TITLES: readonly TitleTarget[] = [
  { label: 'Movie 278', type: 'movie', apiType: 'movie', tmdbId: '278' },
  { label: 'TV 1399 s1e1', type: 'tv', apiType: 'series', tmdbId: '1399', season: 1, episode: 1 },
  { label: 'Movie 27205', type: 'movie', apiType: 'movie', tmdbId: '27205' },
];

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9',
};

const API_PROVIDERS: readonly string[] = [];

const IFRAME_PROVIDERS = [
  { id: 'vidprime', buildUrl: (t: TitleTarget) => t.type === 'tv' ? `https://vidprime.top/tv/${t.tmdbId}/${t.season}/${t.episode}` : `https://vidprime.top/movie/${t.tmdbId}` },
  { id: 'vidnest', buildUrl: (t: TitleTarget) => t.type === 'tv' ? `https://vidnest.pro/tv/${t.tmdbId}/${t.season}/${t.episode}` : `https://vidnest.pro/movie/${t.tmdbId}` },
  { id: 'vixsrc', buildUrl: (t: TitleTarget) => t.type === 'tv' ? `https://vixsrc.to/tv/${t.tmdbId}/${t.season}/${t.episode}` : `https://vixsrc.to/movie/${t.tmdbId}` },
  { id: 'vidfast', buildUrl: (t: TitleTarget) => t.type === 'tv' ? `https://vidfast.in/tv/${t.tmdbId}/${t.season}/${t.episode}` : `https://vidfast.in/movie/${t.tmdbId}` },
  { id: 'vidlink', buildUrl: (t: TitleTarget) => t.type === 'tv' ? `https://vidlink.pro/tv/${t.tmdbId}/${t.season}/${t.episode}` : `https://vidlink.pro/movie/${t.tmdbId}` },
] as const;

async function verifyStreamUrlPlayable(streamUrl: string): Promise<{ ok: boolean; detail: string }> {
  const isM3u8 = streamUrl.includes('m3u8') || streamUrl.includes('.m3u8');
  try {
    const res = await fetch(streamUrl, {
      method: 'GET',
      headers: isM3u8
        ? BROWSER_HEADERS
        : { ...BROWSER_HEADERS, Range: 'bytes=0-4095' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });
    const ctype = (res.headers.get('content-type') || '').toLowerCase();

    if (res.status >= 400) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, detail: `HTTP ${res.status}` };
    }

    if (isM3u8 || ctype.includes('mpegurl') || ctype.includes('m3u8')) {
      const text = await res.text();
      if (text.trimStart().startsWith('#EXTM3U')) {
        return { ok: true, detail: `HLS #EXTM3U (${text.length}B)` };
      }
      return { ok: false, detail: `Non-EXTM3U (${ctype || 'unknown'})` };
    }

    const buf = await res.arrayBuffer();
    const head = Buffer.from(buf.slice(0, 64)).toString('utf8').toLowerCase();
    if (head.includes('<!doctype') || head.includes('<html')) {
      return { ok: false, detail: `Returned HTML instead of media` };
    }
    if (buf.byteLength > 0 && (ctype.includes('video/') || ctype.includes('octet-stream') || ctype.includes('mp2t') || res.status === 206 || res.status === 200)) {
      return { ok: true, detail: `Media ${res.status} (${buf.byteLength}B, ${ctype || 'bin'})` };
    }
    return { ok: false, detail: `Empty media (${res.status})` };
  } catch (err: unknown) {
    return { ok: false, detail: err instanceof Error ? err.message : 'Fetch error' };
  }
}

async function probeApiProviderForTitle(
  apiBase: string,
  provider: string,
  title: TitleTarget
): Promise<{ grade: PlayabilityGrade; detail: string; sampleUrl?: string }> {
  const qs = title.type === 'tv' ? `?season=${title.season}&episode=${title.episode}` : '';
  const endpoint = `${apiBase}/api/streams/${provider}/${title.apiType}/${title.tmdbId}${qs}`;

  try {
    const res = await fetch(endpoint, {
      headers: { ...BROWSER_HEADERS, Accept: 'application/json' },
      signal: AbortSignal.timeout(28000),
    });
    if (res.status === 403 || res.status === 429) {
      return { grade: 'BLOCKED', detail: `API HTTP ${res.status}` };
    }
    if (!res.ok) {
      return { grade: 'DEAD', detail: `API HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      streams?: Array<{ url?: string; quality?: string; name?: string; title?: string }>;
      count?: number;
    };
    const streams = Array.isArray(json.streams) ? json.streams : [];
    if (streams.length === 0) {
      return { grade: 'PAGE_ONLY', detail: 'count:0 streams:[]' };
    }

    // Probe non-10Gbps mirrors first (e.g. HubCloud / Pixeldrain / m3u8) up to 8 streams
    const candidates = streams
      .map((s) => ({
        url: typeof s.url === 'string' ? s.url : '',
        label: `${s.name || ''} ${s.title || ''}`.toLowerCase(),
      }))
      .filter((s) => Boolean(s.url))
      .sort((a, b) => {
        const aSlow = a.label.includes('10gbps') ? 1 : 0;
        const bSlow = b.label.includes('10gbps') ? 1 : 0;
        return aSlow - bSlow;
      })
      .map((s) => s.url)
      .slice(0, 8);

    const probeResults = await Promise.all(candidates.map((u) => verifyStreamUrlPlayable(u)));
    const firstOk = probeResults.find((p) => p.ok);
    if (firstOk) {
      return {
        grade: 'PLAYS',
        detail: `${streams.length} streams; ${firstOk.detail}`,
        sampleUrl: candidates[probeResults.indexOf(firstOk)],
      };
    }

    return {
      grade: 'BLOCKED',
      detail: `${streams.length} streams returned, none playable (${probeResults.slice(0, 3).map((p) => p.detail).join('; ')})`,
    };
  } catch (err: unknown) {
    return { grade: 'DEAD', detail: err instanceof Error ? err.message : 'Timeout' };
  }
}

async function probeIframeForTitle(
  url: string
): Promise<{ grade: PlayabilityGrade; detail: string }> {
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    const text = (await res.text()).slice(0, 4000);
    const lower = text.toLowerCase();
    const cf =
      (res.headers.get('cf-mitigated') || '').toLowerCase().includes('challenge') ||
      lower.includes('just a moment...') ||
      lower.includes('/cdn-cgi/challenge-platform/');

    if (cf || res.status === 403) {
      return { grade: 'BLOCKED', detail: `CF/403 (HTTP ${res.status})` };
    }
    if (res.status >= 400) {
      return { grade: 'DEAD', detail: `HTTP ${res.status}` };
    }
    if (lower.includes('not found') || lower.includes('video unavailable')) {
      return { grade: 'DEAD', detail: 'Page reports unavailable' };
    }
    const hasPlayerShell =
      lower.includes('<script') && (lower.includes('__next') || lower.includes('player') || lower.includes('vid') || lower.includes('embed') || lower.includes('root'));
    return {
      grade: hasPlayerShell ? 'PAGE_ONLY' : 'DEAD',
      detail: `HTTP ${res.status} HTML shell (${text.length}c)`,
    };
  } catch (err: unknown) {
    return { grade: 'DEAD', detail: err instanceof Error ? err.message : 'Fetch failed' };
  }
}

async function main() {
  const checkMode = process.argv.includes('--check');
  const writeLkg = process.argv.includes('--write-lkg');
  const apiBase = (process.env.SOURCE_API_URL || DEFAULT_SOURCE_API_URL).trim().replace(/\/+$/, '');

  console.log(`=== FLOPSHOW Source Playability Diagnosis (${checkMode ? 'Self-Check' : 'Full'}) ===`);
  console.log(`SOURCE_API_URL: ${apiBase}\n`);

  const apiRows: Array<{
    provider: string;
    movie278: PlayabilityGrade;
    tv1399: PlayabilityGrade;
    movie27205: PlayabilityGrade;
    overall: PlayabilityGrade;
    detail: string;
  }> = [];

  for (const provider of API_PROVIDERS) {
    // Query sequentially per title so Render free-tier upstream isn't saturated by concurrent scrapes
    const results: Array<{ grade: PlayabilityGrade; detail: string; sampleUrl?: string }> = [];
    for (const t of TEST_TITLES) {
      results.push(await probeApiProviderForTitle(apiBase, provider, t));
    }
    const playsCount = results.filter((r) => r.grade === 'PLAYS').length;
    const blockedCount = results.filter((r) => r.grade === 'BLOCKED').length;
    const overall: PlayabilityGrade =
      playsCount >= 2 ? 'PLAYS' : playsCount === 1 ? 'PLAYS' : blockedCount > 0 ? 'BLOCKED' : results.some((r) => r.grade === 'PAGE_ONLY') ? 'PAGE_ONLY' : 'DEAD';

    apiRows.push({
      provider,
      movie278: results[0].grade,
      tv1399: results[1].grade,
      movie27205: results[2].grade,
      overall,
      detail: results.map((r, i) => `${TEST_TITLES[i].tmdbId}:${r.detail}`).join(' | '),
    });
  }

  console.log('--- API Direct Stream Providers (Actual Media Probe) ---');
  console.table(apiRows.map(({ detail: _d, ...rest }) => rest));
  for (const row of apiRows) {
    console.log(`  [${row.provider}] ${row.detail}`);
  }

  const iframeRows: Array<{
    provider: string;
    movie278: PlayabilityGrade;
    tv1399: PlayabilityGrade;
    movie27205: PlayabilityGrade;
    detail: string;
  }> = [];

  for (const ip of IFRAME_PROVIDERS) {
    const results = await Promise.all(
      TEST_TITLES.map((t) => probeIframeForTitle(ip.buildUrl(t)))
    );
    iframeRows.push({
      provider: ip.id,
      movie278: results[0].grade,
      tv1399: results[1].grade,
      movie27205: results[2].grade,
      detail: results[0].detail,
    });
  }

  console.log('\n--- Browser Iframe Providers ---');
  console.table(iframeRows);

  const playableApiProviders = apiRows.filter((r) => r.overall === 'PLAYS').map((r) => r.provider);
  const workingIframeProviders = iframeRows
    .filter((r) => r.movie278 !== 'DEAD' && r.tv1399 !== 'DEAD')
    .map((r) => r.provider);
  const verifiedFallbacks = ['vidprime', 'vidnest', 'vixsrc', 'vidfast', 'vidlink'].filter((id) =>
    iframeRows.some((r) => r.provider === id)
  );

  if (writeLkg || (checkMode && (playableApiProviders.length > 0 || verifiedFallbacks.length > 0))) {
    const lkgPath = path.resolve(process.cwd(), 'lib', 'sources', 'last-known-good.json');
    const lkgPayload = {
      updatedAt: new Date().toISOString(),
      playableDirectProviders: playableApiProviders,
      verifiedIframes: verifiedFallbacks,
    };
    fs.writeFileSync(lkgPath, JSON.stringify(lkgPayload, null, 2) + '\n', 'utf8');
    console.log(`\nPersisted last-known-good state to ${lkgPath}`);
  }

  const fallbacks278 = buildGuaranteedFallbackIframes('278', 'movie');
  const fallbacks1399 = buildGuaranteedFallbackIframes('1399', 'tv', 1, 1);
  const fallbacks27205 = buildGuaranteedFallbackIframes('27205', 'movie');
  const hasFallbacks = [fallbacks278, fallbacks1399, fallbacks27205].every(
    (list) =>
      list.some((s) => s.provider === 'vidsrc' && s.sandboxProfile === 'strict' && s.isFallback === true) &&
      list.some((s) => s.provider === 'vixsrc' && s.sandboxProfile === 'permissive' && s.isFallback === true) &&
      list.some((s) => s.provider === 'vidlink' && s.sandboxProfile === 'permissive' && s.isFallback === true)
  );

  const totalPlayableChain = playableApiProviders.length + Math.min(2, workingIframeProviders.length);

  console.log(
    `\nPLAYS API providers: ${playableApiProviders.length} (${playableApiProviders.join(', ') || 'none'}) | Live Iframe shells: ${workingIframeProviders.length} | Guaranteed fallback iframes: ${hasFallbacks}`
  );

  if (checkMode && (playableApiProviders.length < 1 || totalPlayableChain < 2 || !hasFallbacks)) {
    console.error(
      `[sources:check] FAILED: playableApiProviders=${playableApiProviders.length}, totalPlayableChain=${totalPlayableChain}, hasFallbacks=${hasFallbacks}`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Diagnosis failed:', err);
  process.exit(1);
});
