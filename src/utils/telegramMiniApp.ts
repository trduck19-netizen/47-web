/**
 * First-party Telegram Mini App initData extractor (Zero third-party CDN script required).
 * Reads `window.Telegram?.WebApp?.initData` if injected by host client, or parses
 * `#tgWebAppData=<encoded>` directly from `window.location.hash`.
 */

export function extractTelegramMiniAppInitData(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined
): string | null {
  if (!win) return null;
  try {
    const tgGlobal = (win as any)?.Telegram?.WebApp;
    const direct = typeof tgGlobal?.initData === 'string' ? tgGlobal.initData.trim() : '';
    if (direct && direct.includes('hash=')) {
      return direct;
    }
    const rawHash = String(win.location?.hash || '').replace(/^#/, '');
    if (rawHash) {
      const hashParams = new URLSearchParams(rawHash);
      const fromHash = String(hashParams.get('tgWebAppData') || '').trim();
      if (fromHash && fromHash.includes('hash=')) {
        return fromHash;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isTelegramMiniAppLaunch(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined
): boolean {
  if (!win) return false;
  if (extractTelegramMiniAppInitData(win)) return true;
  try {
    const params = new URLSearchParams(win.location?.search || '');
    return params.get('src') === 'tg_bot';
  } catch {
    return false;
  }
}
