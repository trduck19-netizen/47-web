/**
 * Unified News Publication Visibility Service (A7)
 *
 * Single source of truth enforcing publication gating across:
 * - GET /api/news
 * - GET /api/news/:id
 * - GET /api/sync (specificKey=wcg_news_articles_v1 and full sync)
 * - GET /api/sync-lite
 * - Dynamic sitemap.xml
 *
 * Fail-closed rules for public callers:
 * - Only PUBLISHED articles and SCHEDULED articles with a valid timestamp <= nowMs are visible.
 * - DRAFT, future SCHEDULED, SCHEDULED with missing/invalid timestamp, ARCHIVED, HIDDEN,
 *   and tombstoned IDs/slugs are excluded BEFORE search, pagination, counting, or caching.
 */

export function resolveEffectiveNewsStatus(article: any, nowMs: number = Date.now()): string {
  const rawStatus = String(article?.status || 'PUBLISHED').trim().toUpperCase();
  if (rawStatus === 'SCHEDULED') {
    const rawSched = article?.scheduled_publish_at;
    if (!rawSched || typeof rawSched !== 'string') {
      return 'SCHEDULED';
    }
    const schedTime = new Date(rawSched).getTime();
    if (Number.isFinite(schedTime) && nowMs >= schedTime) {
      return 'PUBLISHED';
    }
    return 'SCHEDULED';
  }
  return rawStatus || 'PUBLISHED';
}

export function isNewsArticleTombstoned(article: any, deletedSet?: Set<string>): boolean {
  if (!article || !article.id) return true;
  if (!deletedSet || deletedSet.size === 0) return false;
  const idStr = String(article.id);
  const slugStr = article.slug ? String(article.slug) : '';
  return deletedSet.has(idStr) || (Boolean(slugStr) && deletedSet.has(slugStr));
}

export function isNewsArticlePubliclyVisible(
  article: any,
  deletedSet?: Set<string>,
  nowMs: number = Date.now()
): boolean {
  if (isNewsArticleTombstoned(article, deletedSet)) return false;
  return resolveEffectiveNewsStatus(article, nowMs) === 'PUBLISHED';
}

export function normalizeNewsArticle(article: any, nowMs: number = Date.now()): any {
  const effectiveStatus = resolveEffectiveNewsStatus(article, nowMs);
  let coverUrl = String(article?.cover_url || article?.coverUrl || '');
  if (coverUrl.includes('clone-drone-in-the-danger-zone.png')) {
    coverUrl = coverUrl.replace(/\.png$/i, '.webp');
  }
  const fallbackIso = new Date(nowMs).toISOString();
  const publishedAt =
    article?.published_at ||
    (effectiveStatus === 'PUBLISHED' && article?.scheduled_publish_at ? article.scheduled_publish_at : null) ||
    article?.created_at ||
    fallbackIso;
  const createdAt = article?.created_at || article?.published_at || fallbackIso;

  return {
    ...article,
    cover_url: coverUrl,
    coverUrl,
    status: effectiveStatus,
    published_at: publishedAt,
    created_at: createdAt,
  };
}

export interface FilterNewsOptions {
  deletedSet?: Set<string>;
  isAdmin?: boolean;
  requestedStatus?: string;
  nowMs?: number;
}

export function filterAndNormalizeNewsArticles(
  articles: any[],
  options: FilterNewsOptions = {}
): any[] {
  const nowMs = options.nowMs ?? Date.now();
  const deletedSet = options.deletedSet;
  const isAdmin = Boolean(options.isAdmin);
  const requestedStatus = String(options.requestedStatus || (isAdmin ? 'ALL' : 'PUBLISHED'))
    .trim()
    .toUpperCase();

  const normalized = (Array.isArray(articles) ? articles : [])
    .filter((a) => !isNewsArticleTombstoned(a, deletedSet))
    .map((a) => normalizeNewsArticle(a, nowMs));

  const visible = isAdmin
    ? requestedStatus === 'ALL'
      ? normalized
      : normalized.filter((a) => a.status === requestedStatus)
    : normalized.filter((a) => a.status === 'PUBLISHED');

  return visible.sort((a, b) => {
    const dateA = new Date(a.published_at || a.created_at || a.updated_at || 0).getTime() || 0;
    const dateB = new Date(b.published_at || b.created_at || b.updated_at || 0).getTime() || 0;
    const diff = dateB - dateA;
    if (diff !== 0) return diff;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });
}
