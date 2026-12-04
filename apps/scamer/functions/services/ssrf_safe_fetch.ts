/**
 * SSRF-Safe HTTP Client, Streaming Size Guard (<= 1 MB), Manual Redirect Validator (<= 3 hops),
 * and robots.txt + Content Signals Respect Layer (Principle 8 - PROJECT_MEMORY.md).
 */

export const MAX_FETCH_BYTES = 1_048_576; // 1 MB hard ceiling
export const MAX_REDIRECT_HOPS = 3;
export const DEFAULT_TIMEOUT_MS = 10_000;

export class SsrfSecurityError extends Error {
  code: string;
  httpStatus: number;
  constructor(message: string, code = 'SSRF_BLOCKED', httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function isPrivateOrForbiddenHost(hostnameInput: string): boolean {
  const host = String(hostnameInput || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 literal checks
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast/reserved
  }

  // IPv6 private / link-local / mapped IPv4 checks
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }

  return false;
}

export function isSafeCrawlUrl(urlInput: string, allowedHosts?: readonly string[]): boolean {
  try {
    const u = new URL(urlInput);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (isPrivateOrForbiddenHost(u.hostname)) return false;
    if (allowedHosts && allowedHosts.length > 0) {
      const normalizedHost = u.hostname.toLowerCase().replace(/^www\./, '');
      const allowed = allowedHosts.some((h) => {
        const clean = h.toLowerCase().replace(/^www\./, '');
        return normalizedHost === clean || normalizedHost.endsWith(`.${clean}`);
      });
      if (!allowed) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  bodyText: string;
  contentType: string;
  wafBlocked: boolean;
  rateLimited: boolean;
  bytesRead: number;
}

export type FetchLike = typeof fetch;

export async function ssrfSafeFetchText(
  urlInput: string,
  opts: {
    allowedHosts?: readonly string[];
    maxBytes?: number;
    timeoutMs?: number;
    userAgent?: string;
    fetchImpl?: FetchLike;
  } = {}
): Promise<SafeFetchResult> {
  const fetchFn = opts.fetchImpl || fetch;
  const maxBytes = Math.min(MAX_FETCH_BYTES, Math.max(4096, opts.maxBytes || MAX_FETCH_BYTES));
  const timeoutMs = Math.min(15_000, Math.max(2000, opts.timeoutMs || DEFAULT_TIMEOUT_MS));
  const ua = opts.userAgent || 'Mozilla/5.0 (compatible; ScamerAggregator/1.0; +https://scamer.pages.dev/policy)';

  let currentUrl = urlInput;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    if (!isSafeCrawlUrl(currentUrl, opts.allowedHosts)) {
      throw new SsrfSecurityError(`Blocked unsafe or disallowed URL: ${currentUrl}`, 'SSRF_BLOCKED', 403);
    }

    const res = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    // Manual redirect handling with re-validation at every hop
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          bodyText: '',
          contentType: res.headers.get('content-type') || '',
          wafBlocked: false,
          rateLimited: false,
          bytesRead: 0,
        };
      }
      if (hop >= MAX_REDIRECT_HOPS) {
        throw new SsrfSecurityError('Too many redirect hops (> 3).', 'TOO_MANY_REDIRECTS', 400);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    // Stream read with strict <= 1 MB cap and reader.cancel()
    let bodyText = '';
    let bytesRead = 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          bytesRead += value.byteLength;
          if (bytesRead > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new SsrfSecurityError(
              `Upstream payload exceeded streaming limit (${maxBytes} bytes).`,
              'PAYLOAD_TOO_LARGE',
              413
            );
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const merged = new Uint8Array(bytesRead);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      bodyText = new TextDecoder('utf-8', { fatal: false }).decode(merged);
    } else {
      bodyText = await res.text();
      bytesRead = new TextEncoder().encode(bodyText).byteLength;
      if (bytesRead > maxBytes) {
        throw new SsrfSecurityError(
          `Upstream payload exceeded limit (${maxBytes} bytes).`,
          'PAYLOAD_TOO_LARGE',
          413
        );
      }
    }

    const cfMitigated = (res.headers.get('cf-mitigated') || '').toLowerCase();
    const wafBlocked =
      res.status === 403 ||
      cfMitigated.includes('challenge') ||
      /Attention Required!\s*\|\s*Cloudflare|cf-browser-verification|challenges\.cloudflare\.com/i.test(bodyText);
    const rateLimited = res.status === 429;

    return {
      ok: res.ok && !wafBlocked && !rateLimited,
      status: res.status,
      finalUrl: currentUrl,
      bodyText,
      contentType: res.headers.get('content-type') || '',
      wafBlocked,
      rateLimited,
      bytesRead,
    };
  }

  throw new SsrfSecurityError('Redirect loop aborted.', 'TOO_MANY_REDIRECTS', 400);
}

export interface RobotsPolicy {
  disallowPaths: string[];
  allowSearchIndex: boolean;
  allowAiInput: boolean;
}

export function parseRobotsTxt(robotsText: string): RobotsPolicy {
  const disallowPaths: string[] = [];
  let inGlobalAgent = false;
  let allowSearchIndex = true;
  let allowAiInput = false;

  for (const rawLine of String(robotsText || '').split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      inGlobalAgent = val === '*';
    } else if (inGlobalAgent && key === 'disallow' && val) {
      disallowPaths.push(val);
    } else if (key === 'content-signal') {
      if (/search\s*=\s*no/i.test(val)) allowSearchIndex = false;
      if (/ai-input\s*=\s*yes/i.test(val)) allowAiInput = true;
    }
  }
  return { disallowPaths, allowSearchIndex, allowAiInput };
}

export function isPathAllowedByRobots(policy: RobotsPolicy, pathname: string): boolean {
  if (!policy.allowSearchIndex) return false;
  for (const rule of policy.disallowPaths) {
    if (rule === '/') return false;
    if (pathname.startsWith(rule)) return false;
  }
  return true;
}
