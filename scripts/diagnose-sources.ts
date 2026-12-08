import 'dotenv/config';
import {
  DEFAULT_PROVIDERS,
  ProviderConfig,
  buildGuaranteedFallbackIframes,
} from '../lib/sources/providers.js';

type DiagnosisCategory =
  | 'LIVE'
  | 'DEAD_DOMAIN'
  | 'CLOUDFLARE'
  | 'GEO_BLOCKED'
  | 'SCHEMA_CHANGED'
  | 'ZERO_RESULTS';

interface ProbeResult {
  finalUrl: string;
  status: number | null;
  redirectChain: string[];
  cloudflareChallenge: boolean;
  geoBlocked: boolean;
  networkError?: string;
  bodySnippet: string;
  contentType: string;
}

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
};

function isCloudflareChallenge(status: number, headers: Headers, body: string): boolean {
  const cfMitigated = headers.get('cf-mitigated') || '';
  const server = (headers.get('server') || '').toLowerCase();
  const lower = body.toLowerCase();
  if (cfMitigated.toLowerCase().includes('challenge')) return true;
  if (
    lower.includes('just a moment...') ||
    lower.includes('attention required! | cloudflare') ||
    lower.includes('checking your browser before accessing') ||
    lower.includes('/cdn-cgi/challenge-platform/') ||
    lower.includes('cf_chl_opt')
  ) {
    return true;
  }
  if (server.includes('cloudflare') && (status === 403 || status === 503 || status === 429)) {
    return true;
  }
  return false;
}

function isGeoBlocked(status: number, body: string): boolean {
  const lower = body.toLowerCase();
  return (
    status === 451 ||
    lower.includes('not available in your country') ||
    lower.includes('geo-blocked') ||
    lower.includes('region blocked') ||
    lower.includes('access denied from your region')
  );
}

async function probeUrlWithRedirects(
  startUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 7000
): Promise<ProbeResult> {
  const chain: string[] = [startUrl];
  let currentUrl = startUrl;

  for (let hop = 0; hop < 6; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        headers: { ...BROWSER_HEADERS, ...extraHeaders },
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) {
          const resolved = new URL(loc, currentUrl).toString();
          chain.push(resolved);
          currentUrl = resolved;
          continue;
        }
      }

      const contentType = res.headers.get('content-type') || '';
      const text = await res.text().catch(() => '');
      return {
        finalUrl: currentUrl,
        status: res.status,
        redirectChain: chain,
        cloudflareChallenge: isCloudflareChallenge(res.status, res.headers, text),
        geoBlocked: isGeoBlocked(res.status, text),
        contentType,
        bodySnippet: text.replace(/\s+/g, ' ').slice(0, 300),
      };
    } catch (err: unknown) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      return {
        finalUrl: currentUrl,
        status: null,
        redirectChain: chain,
        cloudflareChallenge: false,
        geoBlocked: false,
        networkError: msg,
        contentType: '',
        bodySnippet: '',
      };
    }
  }

  return {
    finalUrl: currentUrl,
    status: null,
    redirectChain: chain,
    cloudflareChallenge: false,
    geoBlocked: false,
    networkError: 'Too many redirects',
    contentType: '',
    bodySnippet: '',
  };
}

function buildDirectEndpointPaths(provider: ProviderConfig, baseOverride?: string): {
  movie278: string;
  tv1399: string;
  movie27205: string;
} {
  const base = (baseOverride || provider.baseUrl).replace(/\/+$/, '');
  switch (provider.id) {
    case 'vidlink':
      return {
        movie278: `${base}/movie/278`,
        tv1399: `${base}/tv/1399/1/1`,
        movie27205: `${base}/movie/27205`,
      };
    case 'vidfast':
      return {
        movie278: `${base}/movie/278`,
        tv1399: `${base}/tv/1399/1/1`,
        movie27205: `${base}/movie/27205`,
      };
    case 'vixsrc':
      return {
        movie278: `${base}/movie/278`,
        tv1399: `${base}/tv/1399/1/1`,
        movie27205: `${base}/movie/27205`,
      };
    case 'vidsrc':
      return {
        movie278: `${base}/embed/movie/278`,
        tv1399: `${base}/embed/tv/1399/1/1`,
        movie27205: `${base}/embed/movie/27205`,
      };
    case '2embed':
      return {
        movie278: `${base}/embed/278`,
        tv1399: `${base}/embedtv/1399&s=1&e=1`,
        movie27205: `${base}/embed/27205`,
      };
    case 'videasy':
      return {
        movie278: `${base}/movie/278`,
        tv1399: `${base}/tv/1399/1/1`,
        movie27205: `${base}/movie/27205`,
      };
    default:
      return {
        movie278: `${base}/movie/278`,
        tv1399: `${base}/tv/1399/1/1`,
        movie27205: `${base}/movie/27205`,
      };
  }
}

function classifyProvider(
  baseProbe: ProbeResult,
  movieProbe: ProbeResult,
  tvProbe: ProbeResult,
  upstreamApiProbe?: ProbeResult
): { category: DiagnosisCategory; reason: string } {
  if (baseProbe.networkError && movieProbe.networkError && tvProbe.networkError) {
    return {
      category: 'DEAD_DOMAIN',
      reason: baseProbe.networkError,
    };
  }
  if (
    baseProbe.cloudflareChallenge ||
    movieProbe.cloudflareChallenge ||
    tvProbe.cloudflareChallenge
  ) {
    return {
      category: 'CLOUDFLARE',
      reason: `CF challenge (HTTP ${movieProbe.status ?? baseProbe.status ?? 'err'})`,
    };
  }
  if (baseProbe.geoBlocked || movieProbe.geoBlocked || tvProbe.geoBlocked) {
    return {
      category: 'GEO_BLOCKED',
      reason: `Geo-blocked (HTTP ${movieProbe.status ?? baseProbe.status ?? 'err'})`,
    };
  }

  const mStatus = movieProbe.status ?? 0;
  const tStatus = tvProbe.status ?? 0;

  if ((baseProbe.status ?? 0) >= 500 && mStatus >= 500) {
    return {
      category: 'DEAD_DOMAIN',
      reason: `Origin error HTTP ${baseProbe.status}`,
    };
  }

  if (upstreamApiProbe && upstreamApiProbe.status === 200) {
    try {
      const parsed = JSON.parse(upstreamApiProbe.bodySnippet) as Record<string, unknown>;
      if (Array.isArray(parsed.streams) && parsed.streams.length === 0) {
        return { category: 'ZERO_RESULTS', reason: 'Upstream API returned count:0 streams:[]' };
      }
      if (!('streams' in parsed) && !('sources' in parsed)) {
        return { category: 'SCHEMA_CHANGED', reason: 'Unexpected upstream JSON shape' };
      }
    } catch {
      // non-JSON or truncated
    }
  }

  const movieLooksOk = mStatus >= 200 && mStatus < 400 && movieProbe.bodySnippet.length > 40;
  const tvLooksOk = tStatus >= 200 && tStatus < 400 && tvProbe.bodySnippet.length > 40;

  if (movieLooksOk || tvLooksOk) {
    const lowerM = movieProbe.bodySnippet.toLowerCase();
    if (
      lowerM.includes('not found') ||
      lowerM.includes('404') ||
      lowerM.includes('no stream') ||
      lowerM.includes('unavailable')
    ) {
      return {
        category: 'ZERO_RESULTS',
        reason: `HTTP ${mStatus} page indicates unavailable/no stream`,
      };
    }
    return {
      category: 'LIVE',
      reason: `Movie HTTP ${mStatus}, TV HTTP ${tStatus}`,
    };
  }

  if (mStatus === 404 && tStatus === 404 && (baseProbe.status ?? 0) === 404) {
    return {
      category: 'DEAD_DOMAIN',
      reason: 'All endpoints returned HTTP 404',
    };
  }

  if (mStatus === 404 || tStatus === 404) {
    return {
      category: 'SCHEMA_CHANGED',
      reason: `Path mismatch (base ${baseProbe.status}, movie ${mStatus}, tv ${tStatus})`,
    };
  }

  if (mStatus === 403 || tStatus === 403) {
    return {
      category: 'CLOUDFLARE',
      reason: `Forbidden HTTP 403`,
    };
  }

  return {
    category: 'ZERO_RESULTS',
    reason: `Base HTTP ${baseProbe.status ?? 'err'}, Movie HTTP ${mStatus}, TV HTTP ${tStatus}`,
  };
}

async function runDiagnosis() {
  const checkMode = process.argv.includes('--check');
  const sourceApiUrl = (process.env.SOURCE_API_URL || '').trim().replace(/\/+$/, '');
  const sourceApiKey = (process.env.SOURCE_API_KEY || '').trim();

  console.log(`=== FLOPSHOW Source Engine v2 — ${checkMode ? 'Self-Check (3 titles)' : 'Live Diagnosis'} ===`);
  console.log(`SOURCE_API_URL: ${sourceApiUrl || '(not set in .env)'}`);
  console.log('');

  if (sourceApiUrl) {
    const apiHeaders: Record<string, string> = {};
    if (sourceApiKey) {
      apiHeaders['x-api-key'] = sourceApiKey;
      apiHeaders['Authorization'] = `Bearer ${sourceApiKey}`;
    }
    for (const ep of ['/health', '/api/streams/movie/278', '/api/streams/tv/1399?season=1&episode=1', '/api/streams/movie/27205']) {
      const probe = await probeUrlWithRedirects(`${sourceApiUrl}${ep}`, apiHeaders, 10000);
      console.log(`[SOURCE_API_URL] ${ep} -> HTTP ${probe.status ?? 'ERR'} ${probe.networkError || ''}`);
      console.log(`  Raw (300c): ${probe.bodySnippet || '(empty)'}`);
    }
    console.log('');
  }

  const summary: Array<{
    id: string;
    baseUrl: string;
    baseStatus: string;
    redirects: number;
    cf: string;
    movie278: string;
    tv1399: string;
    movie27205: string;
    classification: DiagnosisCategory;
    reason: string;
  }> = [];

  for (const provider of DEFAULT_PROVIDERS) {
    const hosts =
      provider.fallbackHosts && provider.fallbackHosts.length > 0
        ? provider.fallbackHosts
        : [provider.baseUrl];

    let chosenBase = hosts[0];
    let baseProbe = await probeUrlWithRedirects(chosenBase, {}, 6000);
    for (let i = 1; i < hosts.length && (baseProbe.networkError || (baseProbe.status ?? 0) >= 400); i++) {
      chosenBase = hosts[i];
      baseProbe = await probeUrlWithRedirects(chosenBase, {}, 6000);
    }

    const { movie278, tv1399, movie27205 } = buildDirectEndpointPaths(provider, chosenBase);
    const originHeader = { Referer: `${chosenBase}/`, Origin: chosenBase };

    const [movieProbe, tvProbe, movie27205Probe] = await Promise.all([
      probeUrlWithRedirects(movie278, originHeader, 6000),
      probeUrlWithRedirects(tv1399, originHeader, 6000),
      probeUrlWithRedirects(movie27205, originHeader, 6000),
    ]);

    let upstreamApiProbe: ProbeResult | undefined;
    if (sourceApiUrl) {
      const apiHeaders: Record<string, string> = {};
      if (sourceApiKey) {
        apiHeaders['x-api-key'] = sourceApiKey;
        apiHeaders['Authorization'] = `Bearer ${sourceApiKey}`;
      }
      upstreamApiProbe = await probeUrlWithRedirects(
        `${sourceApiUrl}/api/streams/${provider.id}/movie/278`,
        apiHeaders,
        6000
      );
    }

    if (!checkMode) {
      console.log(`--- Probing ${provider.id} (${chosenBase}) ---`);
      console.log(`  Base: HTTP ${baseProbe.status ?? 'ERR'} | CF=${baseProbe.cloudflareChallenge} | Chain=${baseProbe.redirectChain.join(' -> ')}${baseProbe.networkError ? ` | Err=${baseProbe.networkError}` : ''}`);
      console.log(`  Movie 278 (${movie278}): HTTP ${movieProbe.status ?? 'ERR'} | CF=${movieProbe.cloudflareChallenge}`);
      console.log(`    Raw (300c): ${movieProbe.bodySnippet || movieProbe.networkError || '(empty)'}`);
      console.log(`  TV 1399 s1e1 (${tv1399}): HTTP ${tvProbe.status ?? 'ERR'} | CF=${tvProbe.cloudflareChallenge}`);
      console.log(`    Raw (300c): ${tvProbe.bodySnippet || tvProbe.networkError || '(empty)'}`);
      console.log(`  Movie 27205 (${movie27205}): HTTP ${movie27205Probe.status ?? 'ERR'} | CF=${movie27205Probe.cloudflareChallenge}`);
    }

    const { category, reason } = classifyProvider(baseProbe, movieProbe, tvProbe, upstreamApiProbe);
    if (!checkMode) {
      console.log(`  => CLASSIFICATION: ${category} (${reason})\n`);
    }

    summary.push({
      id: provider.id,
      baseUrl: chosenBase,
      baseStatus: String(baseProbe.status ?? 'ERR'),
      redirects: Math.max(0, baseProbe.redirectChain.length - 1),
      cf: baseProbe.cloudflareChallenge || movieProbe.cloudflareChallenge ? 'YES' : 'no',
      movie278: String(movieProbe.status ?? 'ERR'),
      tv1399: String(tvProbe.status ?? 'ERR'),
      movie27205: String(movie27205Probe.status ?? 'ERR'),
      classification: category,
      reason,
    });
  }

  console.log('=== SUMMARY TABLE ===');
  console.table(summary);

  const liveCount = summary.filter((row) => row.classification === 'LIVE').length;
  const fallbackChecks = [
    buildGuaranteedFallbackIframes('278', 'movie'),
    buildGuaranteedFallbackIframes('1399', 'tv', 1, 1),
    buildGuaranteedFallbackIframes('27205', 'movie'),
  ];
  const hasAllFallbackIframes = fallbackChecks.every(
    (list) =>
      list.some((s) => s.provider === 'videasy' && s.isFallback === true && s.kind === 'iframe') &&
      list.some((s) => s.provider === 'vidlink' && s.isFallback === true && s.kind === 'iframe')
  );

  console.log(`LIVE providers: ${liveCount}/${summary.length} | Guaranteed fallback iframes present: ${hasAllFallbackIframes}`);

  if (checkMode && (liveCount < 2 || !hasAllFallbackIframes)) {
    console.error(
      `[sources:check] FAILED: liveCount=${liveCount} (min 2 required), hasAllFallbackIframes=${hasAllFallbackIframes}`
    );
    process.exit(1);
  }
}

runDiagnosis().catch((err) => {
  console.error('Diagnosis failed:', err);
  process.exit(1);
});
