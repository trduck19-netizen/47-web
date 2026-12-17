/**
 * Telegram Client Service for Pine Universal Mall
 * Interacts with /api/telegram/* endpoints and manages client-side caching.
 */

export interface TelegramPublicConfig {
  enabled: boolean;
  bot_username: string | null;
  group_link: string | null;
}

export interface TelegramUserStatus {
  is_linked: boolean;
  telegram_username: string | null;
  telegram_linked_at: string | null;
  subscriptions: {
    game_slug: string;
    notify_types: string;
    created_at: string;
    updated_at: string;
  }[];
  success?: boolean;
  data?: TelegramUserStatus;
  error?: string;
}

class TelegramService {
  private configCache: TelegramPublicConfig | null = null;
  private configPromise: Promise<TelegramPublicConfig> | null = null;

  /**
   * Fetches public Telegram Bot & Group configuration
   */
  async getConfig(): Promise<TelegramPublicConfig> {
    if (this.configCache) return this.configCache;
    if (this.configPromise) return this.configPromise;

    this.configPromise = (async () => {
      try {
        const res = await fetch('/api/telegram/config');
        if (res.ok) {
          const data: any = await res.json();
          this.configCache = {
            enabled: Boolean(data.enabled),
            bot_username: data.bot_username || null,
            group_link: data.group_link || null,
          };
          return this.configCache;
        }
      } catch (err) {
        console.warn('[TelegramService] Failed to fetch config:', err);
      }
      return {
        enabled: false,
        bot_username: null,
        group_link: null,
      };
    })();

    return this.configPromise;
  }

  /**
   * Fetches the Telegram link status for the current user
   */
  async getUserStatus(token: string): Promise<TelegramUserStatus> {
    if (!token) {
      const fallback: TelegramUserStatus = {
        is_linked: false,
        telegram_username: null,
        telegram_linked_at: null,
        subscriptions: [],
        success: false,
        error: 'Not signed in',
      };
      fallback.data = fallback;
      return fallback;
    }
    try {
      const res = await fetch('/api/telegram/user', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data: any = await res.json();
        const status: TelegramUserStatus = {
          is_linked: Boolean(data.is_linked),
          telegram_username: data.telegram_username || null,
          telegram_linked_at: data.telegram_linked_at || null,
          subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : [],
          success: true,
        };
        status.data = status;
        return status;
      }
    } catch (err) {
      console.warn('[TelegramService] Failed to fetch user status:', err);
    }
    const errFallback: TelegramUserStatus = {
      is_linked: false,
      telegram_username: null,
      telegram_linked_at: null,
      subscriptions: [],
      success: false,
      error: 'Server connection error',
    };
    errFallback.data = errFallback;
    return errFallback;
  }

  /**
   * Generates a one-time account link token (expires in 15 minutes)
   */
  async generateLinkToken(token: string): Promise<{
    success: boolean;
    link_url?: string;
    deep_link?: string;
    token?: string;
    bot_username?: string;
    data?: {
      link_url: string;
      deep_link: string;
      token?: string;
      bot_username?: string;
    };
    error?: string;
  }> {
    try {
      const res = await fetch('/api/telegram/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'generate_link' }),
      });
      const data: any = await res.json();
      if (data.success && (data.link_url || data.deep_link)) {
        const linkUrl = data.link_url || data.deep_link;
        const linkData = {
          link_url: linkUrl,
          deep_link: linkUrl,
          token: data.token || '',
          bot_username: data.bot_username || '',
        };
        return {
          success: true,
          ...linkData,
          data: linkData,
        };
      }
      return { success: false, error: data.message || data.error || 'Unable to generate link URL' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while connecting to server' };
    }
  }

  /**
   * Unlinks Telegram from the user account
   */
  async unlinkTelegram(token: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('/api/telegram/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'unlink' }),
      });
      const data: any = await res.json();
      return { success: Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  /**
   * Updates notification preferences
   */
  async updatePreferences(
    token: string,
    notifyTypes: string,
    gameSlug?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('/api/telegram/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'update_preferences',
          notify_types: notifyTypes,
          game_slug: gameSlug,
        }),
      });
      const data: any = await res.json();
      return { success: Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  /**
   * Toggles follow status for a game
   */
  async toggleFollowGame(
    token: string,
    gameSlug: string,
    follow: boolean | 'follow' | 'unfollow'
  ): Promise<{ success: boolean; follow?: boolean; game_slug?: string; error?: string }> {
    const isFollow = typeof follow === 'boolean' ? follow : follow === 'follow';
    try {
      const res = await fetch('/api/telegram/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'toggle_follow_game',
          game_slug: gameSlug,
          follow: isFollow,
        }),
      });
      const data: any = await res.json();
      return {
        success: Boolean(data.success),
        follow: data.follow ?? isFollow,
        game_slug: data.game_slug || gameSlug,
        error: data.message || data.error,
      };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  /**
   * Builds a Telegram share link using https://t.me/share/url
   */
  getShareUrl(url: string, text?: string): string {
    const fullUrl = url.startsWith('http') ? url : `https://universal-mall-shop.pages.dev${url}`;
    const params = new URLSearchParams();
    params.set('url', fullUrl);
    if (text) {
      params.set('text', text);
    }
    return `https://t.me/share/url?${params.toString()}`;
  }
}

export const telegramService = new TelegramService();
