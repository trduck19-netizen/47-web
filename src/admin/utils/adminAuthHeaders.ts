/**
 * Unified Admin API authentication headers builder.
 * Reads JWT (`pine_auth_token`) and admin sync/API keys from BOTH `localStorage` and `sessionStorage`
 * so Admin Portal works seamlessly across "Remember me", session-only tabs, and API-key modes.
 */
export function getAdminAuthHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (typeof window === 'undefined') return headers;

  const readKey = (k: string): string => {
    try {
      const fromLocal = localStorage.getItem(k);
      if (fromLocal && fromLocal.trim()) return fromLocal.trim();
    } catch {}
    try {
      const fromSession = sessionStorage.getItem(k);
      if (fromSession && fromSession.trim()) return fromSession.trim();
    } catch {}
    return '';
  };

  const token = readKey('pine_admin_token') || readKey('pine_auth_token');
  const syncKey =
    readKey('pine_admin_sync_key') ||
    readKey('wcg_admin_sync_key') ||
    readKey('pine_sync_key');
  const apiKey = readKey('pine_admin_api_key') || readKey('wcg_admin_api_key');

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (syncKey) {
    headers['X-Sync-Key'] = syncKey;
    headers['X-Admin-Key'] = syncKey;
  }
  if (apiKey) {
    headers['X-Api-Key'] = apiKey;
    if (!headers['X-Admin-Key']) {
      headers['X-Admin-Key'] = apiKey;
    }
  }
  return headers;
}
