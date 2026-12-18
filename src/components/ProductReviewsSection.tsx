import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Star, MessageSquare, CheckCircle, ShieldAlert, Send, LogIn, RefreshCw } from 'lucide-react';
import type { UserProfile } from '../types/game';
import { useLanguage } from '../context/LanguageContext';
import { getStorefrontLocaleTag } from '../i18n/storefrontMultilangText';

export type ProductReviewsLoadState = 'loading' | 'ready' | 'error';

export interface ProductReviewsSectionProps {
  productId: string;
  currentUser?: UserProfile | null;
  onOpenAuth?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onLoadStateChange?: (info: {
    productId: string;
    state: ProductReviewsLoadState;
    averageRating?: number | null;
    totalReviews?: number;
  }) => void;
}

interface ReviewItem {
  id: string;
  product_id: string;
  user_id: string;
  user_name: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
}

interface ReviewSummaryData {
  averageRating: number | null;
  totalReviews: number;
  starDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: ReviewItem[];
  canReview?: boolean;
  hasPurchased?: boolean;
  hasReviewed?: boolean;
}

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  productId,
  currentUser,
  onOpenAuth,
  onShowToast,
  onLoadStateChange,
}) => {
  const [data, setData] = useState<ReviewSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const { t, language } = useLanguage();

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const sectionRootRef = useRef<HTMLDivElement | null>(null);
  const pendingRetryFocusRef = useRef(false);
  const onLoadStateChangeRef = useRef(onLoadStateChange);
  onLoadStateChangeRef.current = onLoadStateChange;

  const fetchReviews = useCallback(
    async (opts?: { isRetryFromButton?: boolean }) => {
      if (!productId) return;
      requestSeqRef.current += 1;
      const seq = requestSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (opts?.isRetryFromButton) {
        pendingRetryFocusRef.current = true;
      }

      setLoading(true);
      setLoadError(false);
      onLoadStateChangeRef.current?.({ productId, state: 'loading' });

      try {
        const token = localStorage.getItem('pine_auth_token') || '';
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`/api/products/${productId}/reviews`, {
          headers,
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;

        if (res.ok) {
          const json = await res.json().catch(() => null);
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          if (json && json.success) {
            setData(json);
            setLoadError(false);
            setLoading(false);
            onLoadStateChangeRef.current?.({
              productId,
              state: 'ready',
              averageRating: typeof json.averageRating === 'number' ? json.averageRating : null,
              totalReviews: Number(json.totalReviews || 0),
            });
            return;
          }
        }
        setLoadError(true);
        setLoading(false);
        onLoadStateChangeRef.current?.({ productId, state: 'error' });
      } catch (err: any) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        console.warn('[Fetch reviews error]', err);
        setLoadError(true);
        setLoading(false);
        onLoadStateChangeRef.current?.({ productId, state: 'error' });
      }
    },
    [productId]
  );

  useEffect(() => {
    setData(null);
    pendingRetryFocusRef.current = false;
    fetchReviews();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchReviews, currentUser?.id]);

  // If user clicked the inline Retry button and hasn't manually moved focus elsewhere while reloading,
  // restore focus inside the reviews section once retry settles (`ready` or `error`).
  useEffect(() => {
    if (loading || !pendingRetryFocusRef.current || typeof document === 'undefined') return;
    const active = document.activeElement as HTMLElement | null;
    const dialog = sectionRootRef.current?.closest('dialog[open]');
    const userMovedElsewhere =
      Boolean(active) &&
      active !== document.body &&
      active !== dialog &&
      !sectionRootRef.current?.contains(active);
    pendingRetryFocusRef.current = false;
    if (userMovedElsewhere) return;

    const raf = window.requestAnimationFrame(() => {
      const root = sectionRootRef.current;
      if (!root) return;
      const candidates = [
        '[data-auth-trigger="reviews-input"]',
        '[data-auth-trigger="reviews"]',
        '[data-auth-trigger="reviews-retry"]',
        '[data-auth-trigger="reviews-heading"]',
      ];
      for (const sel of candidates) {
        const el = root.querySelector<HTMLElement>(sel);
        if (el && !(el as HTMLButtonElement).disabled) {
          try {
            el.focus({ preventScroll: true });
          } catch {}
          break;
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading, loadError, data]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim()) {
      onShowToast?.(t('productReviews.emptyCommentToast'), t('productReviews.emptyCommentToastDesc'), 'error');
      return;
    }

    const token = localStorage.getItem('pine_auth_token') || '';
    if (!token) {
      onOpenAuth?.();
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch(`/api/products/${productId}/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          rating: ratingInput,
          comment: commentInput.trim(),
          userName: currentUser?.displayName || currentUser?.full_name || currentUser?.username || currentUser?.email?.split('@')[0] || t('productReviews.customerDefaultName'),
        }),
      });

      const resJson = await res.json();
      if (res.ok && resJson.success) {
        onShowToast?.(t('productReviews.reviewSuccessToast'), resJson.message || t('productReviews.reviewSuccessDefaultMsg'), 'success');
        setCommentInput('');
        fetchReviews();
      } else {
        onShowToast?.(t('productReviews.reviewErrorToast'), resJson.message || t('productReviews.defaultErrorMsg'), 'error');
      }
    } catch (err: any) {
      onShowToast?.(t('productReviews.connectionErrorToast'), err?.message || t('productReviews.cannotConnectServer'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const totalReviews = data?.totalReviews || 0;
  const averageRating = data?.averageRating;

  const currentSectionState: ProductReviewsLoadState =
    loading && !data ? 'loading' : loadError && !data ? 'error' : 'ready';

  return (
    <div
      ref={sectionRootRef}
      data-reviews-section="true"
      data-reviews-state={currentSectionState}
      className="mt-6 pt-5 border-t border-border/80 space-y-4"
    >
      {/* Reviews Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-secondary" aria-hidden="true" />
          <h4
            data-auth-trigger="reviews-heading"
            tabIndex={-1}
            className="text-sm font-bold text-foreground uppercase tracking-wider rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {t('productReviews.reviewsTitle')}
          </h4>
        </div>
        {totalReviews > 0 && averageRating !== null && (
          <span className="text-xs text-muted-foreground font-mono">
            {t('productReviews.verifiedReviews', { count: totalReviews })}
          </span>
        )}
      </div>

      {loading && !data ? (
        <div className="py-4 text-center text-xs text-muted-foreground animate-pulse">
          {t('productReviews.loadingReviews')}
        </div>
      ) : loadError && !data ? (
        <div
          role="alert"
          data-testid="product-reviews-error"
          className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-400"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('productReviews.loadReviewsError')}</span>
          </div>
          <button
            type="button"
            data-auth-trigger="reviews-retry"
            onClick={() => fetchReviews({ isRetryFromButton: true })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('productReviews.retryLoadBtn')}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Rating Score & Distribution Summary */}
          {totalReviews === 0 || averageRating === null ? (
            <div className="p-4 rounded-xl bg-muted/40 border border-border/60 text-center space-y-1">
              <div className="flex justify-center gap-1 text-slate-500 mb-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star key={s} className="w-4 h-4" />
                ))}
              </div>
              <p className="text-xs font-semibold text-foreground">{t('productReviews.noReviews')}</p>
              <p className="text-[11px] text-muted-foreground">
                {t('productReviews.firstToReview')}
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-muted/30 border border-border/70 flex flex-col sm:flex-row items-center gap-4">
              {/* Average Score */}
              <div className="text-center sm:border-r border-border/60 sm:pr-4 min-w-[110px]">
                <div className="text-3xl font-extrabold text-amber-400 font-mono flex items-center justify-center gap-1">
                  <span>{Number(averageRating ?? 0).toFixed(1)}</span>
                  <span className="text-sm text-muted-foreground font-normal">/ 5</span>
                </div>
                <div className="flex justify-center gap-0.5 my-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-3.5 h-3.5 ${
                        star <= Math.round(Number(averageRating ?? 0))
                          ? 'text-amber-400 fill-amber-400'
                          : 'text-slate-600'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {t('productReviews.totalReviewsCount', { count: totalReviews })}
                </p>
              </div>

              {/* Star Distribution */}
              <div className="flex-1 w-full space-y-1">
                {([5, 4, 3, 2, 1] as const).map((s) => {
                  const count = data?.starDistribution[s] || 0;
                  const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
                  return (
                    <div key={s} className="flex items-center gap-2 text-xs">
                      <span className="w-12 text-[11px] font-mono text-muted-foreground shrink-0 flex items-center gap-0.5">
                        {s} <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
                      </span>
                      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-8 text-[10px] font-mono text-right text-muted-foreground shrink-0">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Submit Review Form (Verified purchase check) */}
          <div className="p-3.5 rounded-xl bg-card border border-border/70 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                {t('productReviews.sendYourReview')}
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">
                {t('productReviews.onePerAccount')}
              </span>
            </div>

            {!currentUser ? (
              <div className="p-3 rounded-lg bg-muted/40 border border-border/50 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t('productReviews.loginToReviewNotice')}
                </span>
                <button
                  type="button"
                  data-auth-trigger="reviews"
                  onClick={onOpenAuth}
                  className="px-3 py-1 rounded-lg bg-secondary text-white text-xs font-bold hover:bg-secondary/90 transition flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {t('productReviews.loginBtn')}
                </button>
              </div>
            ) : data?.hasReviewed ? (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{t('productReviews.alreadyReviewedNotice')}</span>
              </div>
            ) : !data?.hasPurchased ? (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-amber-800 dark:text-amber-300 text-xs">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {t('productReviews.mustPurchaseNotice')}
                </span>
              </div>
            ) : (
              /* Signed in with verified purchase -> Allow review submission */
              <form onSubmit={handleSubmitReview} className="space-y-3">
                {/* Star rating selector */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t('productReviews.ratingScore')}</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatingInput(star)}
                        onMouseEnter={() => setHoverRating(star)}
                        onMouseLeave={() => setHoverRating(null)}
                        className="p-1 text-slate-500 hover:text-amber-400 transition cursor-pointer"
                        aria-label={t('productReviews.starsLabel', { count: star })}
                      >
                        <Star
                          className={`w-5 h-5 ${
                            star <= (hoverRating ?? ratingInput)
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-slate-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-400 font-mono">
                    {t('productReviews.starsLabel', { count: hoverRating ?? ratingInput })}
                  </span>
                </div>

                {/* Review comment input */}
                <textarea
                  data-auth-trigger="reviews-input"
                  rows={2}
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder={t('productReviews.reviewPlaceholder')}
                  className="w-full p-2.5 rounded-lg bg-muted/60 border border-border text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-secondary resize-none"
                  disabled={submitting}
                />

                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-muted-foreground">
                    {t('productReviews.moderationNotice')}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || !commentInput.trim()}
                    className="px-3.5 py-1.5 rounded-lg bg-secondary text-white text-xs font-bold hover:bg-secondary/90 transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {submitting ? t('productReviews.submittingReview') : t('productReviews.submitReview')}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Approved reviews list */}
          {data?.reviews && data.reviews.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <h5 className="text-xs font-bold text-foreground">
                {t('sfCoreExt.recentReviewsHeading', { count: data.reviews.length })}
              </h5>
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1 scrollbar-thin">
                {data.reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3 rounded-lg bg-muted/20 border border-border/50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground">
                          {rev.user_name || t('sfCoreExt.defaultReviewerName')}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-3 h-3 ${
                                s <= rev.rating
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-slate-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {new Date(rev.created_at).toLocaleDateString(getStorefrontLocaleTag(language))}
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                        {rev.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
