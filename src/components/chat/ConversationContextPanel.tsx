import React from 'react';
import {
  ExternalLink,
  Loader2,
  Package,
  Send,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';
import { getClientTrustTier } from '../../utils/trustTier';
import {
  openPublicProductPage,
  type ChatConversationItem,
  type ClientChatActorRole,
  type ConversationContextOrder,
  type ConversationContextProduct,
  type PartnerTrustInfo,
} from '../../hooks/useAdaptiveMessaging';

export interface ConversationContextPanelProps {
  conversation: ChatConversationItem | null;
  viewerRole: ClientChatActorRole;
  orders: ConversationContextOrder[];
  products: ConversationContextProduct[];
  partnerTrust?: PartnerTrustInfo | null;
  loading?: boolean;
  readOnly?: boolean;
  sending?: boolean;
  onSendOrderCard?: (order: ConversationContextOrder) => void;
  onSendProductCard?: (product: ConversationContextProduct) => void;
  onNavigateStore?: (slug: string) => void;
  onNavigateProduct?: (productId: string, sellerSlug?: string | null) => void;
  onCloseMobile?: () => void;
}

export const ConversationContextPanel: React.FC<ConversationContextPanelProps> = ({
  conversation,
  viewerRole,
  orders,
  products,
  partnerTrust = null,
  loading = false,
  readOnly = false,
  sending = false,
  onSendOrderCard,
  onSendProductCard,
  onNavigateStore,
  onNavigateProduct,
  onCloseMobile,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const formatAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);

  if (!conversation) return null;

  const isBlocked = conversation.status === 'BLOCKED';
  const canSendCards = !readOnly && !isBlocked && !conversation.read_only;

  const partnerName =
    conversation.channel_type === 'BUYER_ADMIN'
      ? viewerRole === 'BUYER'
        ? t('messaging.roles.platformSupport')
        : conversation.buyer_name || conversation.buyer_username || t('messaging.roles.buyer')
      : conversation.channel_type === 'SELLER_ADMIN'
      ? viewerRole === 'SELLER'
        ? t('messaging.roles.platformSupport')
        : conversation.seller_name || t('messaging.roles.seller')
      : viewerRole === 'BUYER'
      ? conversation.seller_name || t('messaging.roles.seller')
      : viewerRole === 'SELLER'
      ? conversation.buyer_name || conversation.buyer_username || t('messaging.roles.buyer')
      : `${conversation.buyer_name || t('messaging.roles.buyer')} ↔ ${conversation.seller_name || t('messaging.roles.seller')}`;

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-50/70 dark:bg-slate-900/95">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0">
        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
          {t('messaging.contextPanelTitle')}
        </span>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-4"
        style={{ scrollbarGutter: 'stable' }}
      >
        {/* Partner Card */}
        <div className="rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 p-3 space-y-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-500/15 text-[#ee4d2d] flex items-center justify-center shrink-0">
              {conversation.channel_type === 'BUYER_ADMIN' || conversation.channel_type === 'SELLER_ADMIN' ? (
                <ShieldCheck className="w-4 h-4" />
              ) : viewerRole === 'BUYER' ? (
                <Store className="w-4 h-4" />
              ) : (
                <User className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate" title={partnerName}>
                {partnerName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {conversation.channel_type === 'BUYER_ADMIN'
                  ? t('messaging.channels.buyerAdmin')
                  : conversation.channel_type === 'SELLER_ADMIN'
                  ? t('messaging.channels.sellerAdmin')
                  : t('messaging.channels.buyerSeller')}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                isBlocked
                  ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {isBlocked ? t('messaging.blockedBadge') : t('messaging.activeRoomBadge')}
            </span>

            {conversation.seller_slug && onNavigateStore && viewerRole !== 'SELLER' && (
              <button
                type="button"
                onClick={() => onNavigateStore(conversation.seller_slug!)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] dark:text-orange-300 text-[10px] font-semibold hover:underline cursor-pointer"
              >
                <span>{t('messaging.visitStore')}</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </button>
            )}
          </div>

          {partnerTrust && (
            <div className="pt-2 mt-1 border-t border-slate-100 dark:border-slate-700/70 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">{t('trust.partnerCardTitle')}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    getClientTrustTier(partnerTrust.score, partnerTrust.entityType === 'SELLER' ? 75 : 70).badgeClass
                  }`}
                >
                  {partnerTrust.score}/100 · {t(`trust.tiers.${partnerTrust.tier}`)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span>
                  {t('trust.completedOrdersLabel')} <strong className="text-slate-800 dark:text-slate-200">{partnerTrust.completedOrders}</strong>
                </span>
                {partnerTrust.entityType === 'MEMBER' && (
                  <span>
                    {t('trust.overdueCutsLabel')}{' '}
                    <strong className={partnerTrust.overdueCuts > 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}>
                      {partnerTrust.overdueCuts}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Orders Context */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t('messaging.attachOrdersTitle')}</span>
            </span>
            {loading && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
          </div>

          {!loading && orders.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 py-2 rounded-lg bg-white/70 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center">
              {t('messaging.noOrdersInContext')}
            </p>
          ) : (
            <div className="space-y-2">
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                      #{ord.order_code}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                      {ord.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate" title={ord.product_name}>
                    {ord.product_name}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] font-bold text-[#ee4d2d] dark:text-orange-400">
                      {formatAmount(Number(ord.price_core || 0))}
                    </span>
                    {canSendCards && onSendOrderCard && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onSendOrderCard(ord)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50 transition shrink-0"
                      >
                        <Send className="w-2.5 h-2.5" />
                        <span>{t('messaging.sendCardAction')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Products Context (for BUYER_SELLER or SELLER_ADMIN) */}
        {(conversation.channel_type === 'BUYER_SELLER' || conversation.channel_type === 'SELLER_ADMIN') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[#ee4d2d]" />
                <span>{t('messaging.attachProductsTitle')}</span>
              </span>
            </div>

            {!loading && products.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 py-2 rounded-lg bg-white/70 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center">
                {t('messaging.noProductsInContext')}
              </p>
            ) : (
              <div className="space-y-2">
                {products.map((prod) => (
                  <div
                    key={prod.id}
                    className="rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 hover:border-[#ee4d2d]/45 p-2 flex items-center gap-2 transition"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (onNavigateProduct) {
                          onNavigateProduct(prod.id, prod.seller_slug || conversation?.seller_slug);
                        } else {
                          openPublicProductPage(prod.id);
                        }
                      }}
                      title={t('messaging.openProductTabHint')}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group/ctxprod"
                    >
                      {prod.image_url ? (
                        <img
                          src={sanitizeImageUrl(prod.image_url)}
                          alt={prod.name}
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-white"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-orange-100 dark:bg-orange-500/20 text-[#ee4d2d] flex items-center justify-center shrink-0">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[11px] font-semibold text-slate-900 dark:text-white truncate group-hover/ctxprod:text-[#ee4d2d] group-hover/ctxprod:underline"
                          title={prod.name}
                        >
                          {prod.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] font-bold text-[#ee4d2d] dark:text-orange-400 truncate">
                            {formatAmount(Number(prod.price_core || 0))}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-slate-500 dark:text-slate-400 group-hover/ctxprod:text-[#ee4d2d] shrink-0">
                            <ExternalLink className="w-2.5 h-2.5" />
                            <span>{t('messaging.viewAndBuyCard')}</span>
                          </span>
                        </div>
                      </div>
                    </button>
                    {canSendCards && onSendProductCard && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onSendProductCard(prod)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50 transition shrink-0"
                      >
                        <Send className="w-2.5 h-2.5" />
                        <span>{t('messaging.sendCardAction')}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
