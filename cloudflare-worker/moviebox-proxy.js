/**
 * FLOPSHOW Free Cloudflare Worker Stream Relay (Optional)
 * Deploy this single file as a Cloudflare Worker (100,000 free requests/day)
 * and paste your *.workers.dev URL into Admin Panel -> Settings -> Stream Relay Proxy URL
 * to unlock direct 1080p H.264 MovieBox MP4 streaming inside the native FLOPSHOW player
 * across all desktop and mobile browsers without datacenter IP blocks.
 */

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  '.hakunaymatata.com',
  '.aoneroom.com',
  '.inmoviebox.com',
];

function isAllowedTarget(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
  } catch {
    return false;
  }
}

function convertSrtToVtt(srtText) {
  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2.$3'
  );
  return converted.startsWith('WEBVTT') ? converted : `WEBVTT\n\n${converted}\n`;
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
          'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type, Accept-Ranges',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const reqUrl = new URL(request.url);
    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    const referer = (reqUrl.searchParams.get('referer') || 'https://123movienow.cc/').trim();
    const convertVtt =
      reqUrl.searchParams.get('convert') === 'vtt' ||
      targetUrl.toLowerCase().split('?')[0].endsWith('.srt');

    if (!targetUrl || !isAllowedTarget(targetUrl)) {
      return new Response(JSON.stringify({ error: 'Invalid or disallowed media URL' }), {
        status: 400,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    const headers = new Headers();
    headers.set(
      'User-Agent',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    );
    headers.set('Accept', targetUrl.includes('/wefeed-h5-bff/') ? 'application/json' : '*/*');
    if (targetUrl.includes('/wefeed-h5-bff/')) {
      headers.set('X-Client-Info', JSON.stringify({ timezone: 'Asia/Kolkata' }));
    }
    if (referer) {
      headers.set('Referer', referer);
      try {
        headers.set('Origin', new URL(referer).origin);
      } catch {
        // ignore invalid referer origin
      }
    }
    const rangeHeader = request.headers.get('range');
    if (rangeHeader) {
      headers.set('Range', rangeHeader);
    }

    const upstream = await fetch(targetUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      redirect: 'follow',
    });

    if (convertVtt && upstream.ok && request.method !== 'HEAD') {
      const srt = await upstream.text();
      const vtt = convertSrtToVtt(srt);
      return new Response(vtt, {
        status: 200,
        headers: {
          'Content-Type': 'text/vtt; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    const outHeaders = new Headers();
    for (const key of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
      const val = upstream.headers.get(key);
      if (val) outHeaders.set(key, val);
    }
    if (!outHeaders.has('accept-ranges')) outHeaders.set('accept-ranges', 'bytes');
    outHeaders.set('Access-Control-Allow-Origin', '*');
    outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Content-Type, Accept-Ranges');

    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  },
};
