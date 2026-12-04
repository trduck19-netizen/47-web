/**
 * Single-Domain API Client (Rule 10: zero cross-domain auth fallback)
 */

const ADMIN_TOKEN_KEY = 'scamer_admin_jwt';

export function getStoredAdminToken(): string {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || localStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminToken(token: string): void {
  try {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
  } catch {}
}

export function clearStoredAdminToken(): void {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {}
}

export async function apiFetch<T = any>(
  path: string,
  opts: RequestInit & { adminAuth?: boolean; extraHeaders?: Record<string, string> } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts.extraHeaders || {}),
  };
  if (opts.body && typeof opts.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.adminAuth) {
    const token = getStoredAdminToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...opts,
    headers,
    cache: opts.method && opts.method !== 'GET' ? 'no-store' : opts.cache,
  });

  const data = await res.json().catch(() => ({ ok: false, error: `HTTP_${res.status}` }));
  if (!res.ok) {
    const err: any = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error || `HTTP_${res.status}`;
    err.payload = data;
    throw err;
  }
  return data as T;
}
