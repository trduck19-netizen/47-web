import {
  HomepageSectionConfig,
  HomepageSubsectionConfig,
  getDefaultHomepageSectionsState,
  mergeHomepageSectionsConfig,
  isSubsectionEnabled as checkSubEnabled,
  getOrderedSubsections as getSubs,
} from '../config/homepageSections';
import { homepageSectionsPollerGate } from '../utils/pollerBackoff';

const STORAGE_KEY = 'pine_homepage_sections_v1';
const UPDATE_EVENT = 'pine_homepage_sections_updated';

class HomepageSectionsService {
  private sections: HomepageSectionConfig[] = [];
  private isLoaded = false;
  private pollTimer: any = null;
  private lastFetchTime = 0;
  private lastEtag = '';
  private lastLangIsVi: boolean | null = null;

  constructor() {
    this.sections = this.loadInitialFromStorage();
    if (typeof window !== 'undefined') {
      this.initBackgroundSync();
    }
  }

  private isAdminPortalContext(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return (
      host.includes('admin-universal-mall') ||
      path === '/admin' ||
      path.startsWith('/admin/') ||
      path === '/en/admin' ||
      path.startsWith('/en/admin/') ||
      path === '/vi/admin' ||
      path.startsWith('/vi/admin/') ||
      hash.includes('/admin')
    );
  }

  private loadInitialFromStorage(): HomepageSectionConfig[] {
    if (typeof window === 'undefined') {
      return getDefaultHomepageSectionsState();
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return mergeHomepageSectionsConfig(parsed);
      }
    } catch {}
    return getDefaultHomepageSectionsState();
  }

  private initBackgroundSync(): void {
    // Do not run background /api/homepage-sections polling on the Admin portal
    if (this.isAdminPortalContext()) {
      this.isLoaded = true;
      return;
    }

    // 1. Fetch immediately on startup
    this.fetchSections(true);

    // 2. Periodically poll every 120s +/- 15% jitter (ONLY while tab is visible + cross-tab gate + ETag/304)
    if (!this.pollTimer) {
      const scheduleNextSectionsPoll = () => {
        this.pollTimer = setTimeout(() => {
          try {
            if (
              (typeof document === 'undefined' || document.visibilityState === 'visible') &&
              !this.isAdminPortalContext() &&
              homepageSectionsPollerGate.canRun()
            ) {
              void this.fetchSections(false);
            }
          } finally {
            scheduleNextSectionsPoll();
          }
        }, homepageSectionsPollerGate.getNextDelayMs());
      };
      scheduleNextSectionsPoll();
    }

    // 3. Revalidate when user switches back to the tab or refocuses the window (25s cooldown)
    window.addEventListener('visibilitychange', () => {
      if (
        document.visibilityState === 'visible' &&
        !this.isAdminPortalContext() &&
        homepageSectionsPollerGate.canRun({ isFocusEvent: true })
      ) {
        void this.fetchSections(false);
      }
    });

    window.addEventListener('focus', () => {
      if (!this.isAdminPortalContext() && homepageSectionsPollerGate.canRun({ isFocusEvent: true })) {
        void this.fetchSections(false);
      }
    });

    window.addEventListener('pine_language_changed', (ev: Event) => {
      if (this.isAdminPortalContext()) return;
      const nextLang = String((ev as CustomEvent)?.detail || '').toLowerCase();
      const nextIsVi = nextLang === 'vi';
      if (this.lastLangIsVi !== null && this.lastLangIsVi !== nextIsVi) {
        this.lastEtag = '';
        void this.fetchSections(true);
      }
    });
  }

  public async fetchSections(force = false): Promise<HomepageSectionConfig[]> {
    const now = Date.now();
    if (!force && Date.now() < homepageSectionsPollerGate.getState().backoffUntil) {
      return this.sections;
    }
    if (!force && this.isLoaded && now - this.lastFetchTime < 15000) {
      return this.sections;
    }

    try {
      const isViClient =
        typeof window !== 'undefined' &&
        (/^\/vi(?:\/|$)/i.test(window.location?.pathname || '') ||
          localStorage.getItem('pine_language') === 'vi');
      if (this.lastLangIsVi !== null && this.lastLangIsVi !== isViClient) {
        this.lastEtag = '';
      }
      this.lastLangIsVi = isViClient;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (!force && this.lastEtag) {
        headers['If-None-Match'] = this.lastEtag;
      }
      homepageSectionsPollerGate.markRun(now);
      const res = await fetch(
        isViClient ? '/api/homepage-sections?lang=vi' : '/api/homepage-sections',
        { headers }
      );
      if (res.status === 429 || res.status === 503) {
        homepageSectionsPollerGate.recordBackoff(res, now);
        return this.sections;
      }
      if (res.status === 304) {
        this.isLoaded = true;
        this.lastFetchTime = now;
        homepageSectionsPollerGate.recordSuccess(now);
        return this.sections;
      }
      if (res.ok) {
        homepageSectionsPollerGate.recordSuccess(now);
        const nextEtag = res.headers.get('ETag') || '';
        if (nextEtag) this.lastEtag = nextEtag;
        const data: any = await res.json();
        if (data.success && Array.isArray(data.sections)) {
          const merged = mergeHomepageSectionsConfig(data.sections);
          const changed = JSON.stringify(this.sections) !== JSON.stringify(merged);
          this.sections = merged;
          this.isLoaded = true;
          this.lastFetchTime = now;

          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
            } catch {}

            if (changed) {
              window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: merged }));
            }
          }
          return this.sections;
        }
      }
    } catch (e) {
      console.warn('[HomepageSectionsService] Failed to fetch sections from server, using cached config:', e);
    }

    this.isLoaded = true;
    return this.sections;
  }

  public getSections(): HomepageSectionConfig[] {
    return [...this.sections];
  }

  public getSection(id: string): HomepageSectionConfig | undefined {
    return this.sections.find((s) => s.id === id);
  }

  public getSectionsSnapshot(): HomepageSectionConfig[] {
    return [...this.sections];
  }

  public saveConfigLocally(newSections: HomepageSectionConfig[]): void {
    this.sections = mergeHomepageSectionsConfig(newSections);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.sections));
      } catch {}
      window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: this.sections }));
    }
  }

  public getOrderedSections(): HomepageSectionConfig[] {
    return [...this.sections].sort((a, b) => a.order - b.order);
  }

  public isSectionEnabled(id: string): boolean {
    const item = this.sections.find((s) => s.id === id);
    return item ? item.enabled : true;
  }

  public isSubsectionEnabled(parentId: string, subId: string): boolean {
    return checkSubEnabled(this.sections, parentId, subId);
  }

  public getOrderedSubsections(parentId: string, group?: string): HomepageSubsectionConfig[] {
    return getSubs(this.sections, parentId, group);
  }

  public subscribe(callback: (sections: HomepageSectionConfig[]) => void): () => void {
    if (typeof window === 'undefined') return () => {};

    const handler = (e: any) => {
      callback(e.detail || this.sections);
    };

    window.addEventListener(UPDATE_EVENT, handler);
    return () => {
      window.removeEventListener(UPDATE_EVENT, handler);
    };
  }

  public async saveAdminSections(
    newSections: HomepageSectionConfig[],
    adminToken?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const token =
        adminToken ||
        localStorage.getItem('pine_auth_token') ||
        sessionStorage.getItem('pine_auth_token') ||
        '';

      const res = await fetch('/api/admin/homepage-sections', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
          'X-Admin-Key': token,
        },
        body: JSON.stringify({ sections: newSections }),
      });

      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        this.sections = mergeHomepageSectionsConfig(data.sections || newSections);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.sections));
        } catch {}
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: this.sections }));
        }
        return { success: true };
      }
      return { success: false, error: data.error || 'Unable to save configuration.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Server connection error.' };
    }
  }
}

export const homepageSectionsService = new HomepageSectionsService();
