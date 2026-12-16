import React, { useState } from 'react';
import { Check, ExternalLink, Handshake, RefreshCw, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { formatCurrency } from '../../utils/formatUtils';

export interface PeerOfferCardMeta {
  offer_id: string;
  listing_id: string;
  trade_id?: string | null;
  trade_code?: string | null;
  trade_status?: string | null;
  title?: string;
  listing_status?: string;
  offered_price_vnd: number;
  platform_fee_vnd?: number;
  shipping_fee_vnd?: number | null;
  shipping_payer?: string;
  delivery_method?: string;
  hold_hours?: number;
  expires_at?: string;
  sender_member_id?: string;
  recipient_member_id?: string;
  status?: string;
}

interface PeerOfferChatCardProps {
  meta: PeerOfferCardMeta;
  isOwn: boolean;
  currentMemberId?: string;
  onUpdated?: () => void;
}

function getAuthToken(): string {
  try {
    return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {
    return '';
  }
}

export function formatPeerVnd(amount: number, lang: string): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return formatCurrency(safe, lang);
}

export const PeerOfferChatCard: React.FC<PeerOfferChatCardProps> = ({
  meta,
  isOwn,
  currentMemberId,
  onUpdated,
}) => {
  const { t, language } = useLanguage();
  const [live, setLive] = useState<PeerOfferCardMeta>(meta);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Keep synced when polling hydrates newer authoritative D1 state
  React.useEffect(() => {
    setLive(meta);
  }, [meta]);

  const effectiveStatus = String(live.trade_status || live.status || 'PENDING').toUpperCase();
  const offerStatus = String(live.status || 'PENDING').toUpperCase();
  const shippingPayer = String(live.shipping_payer || 'MEETUP').toUpperCase();
  const deliveryMethod = String(live.delivery_method || 'MEETUP').toUpperCase();
  const hasShippingFee = live.shipping_fee_vnd !== null && live.shipping_fee_vnd !== undefined;

  const isRecipient = Boolean(
    currentMemberId && live.recipient_member_id && String(currentMemberId) === String(live.recipient_member_id)
  );
  const isSender = Boolean(
    currentMemberId && live.sender_member_id && String(currentMemberId) === String(live.sender_member_id)
  );
  const canAcceptOrReject = offerStatus === 'PENDING' && isRecipient && !live.trade_id;
  const canWithdraw = offerStatus === 'PENDING' && isSender && !live.trade_id;

  const computeBuyerTotalLabel = (): string => {
    const itemPrice = Number(live.offered_price_vnd || 0);
    if (shippingPayer === 'SELLER' || shippingPayer === 'MEETUP') {
      return formatPeerVnd(itemPrice, language);
    }
    if (hasShippingFee) {
      const fee = Number(live.shipping_fee_vnd || 0);
      const total = shippingPayer === 'SPLIT' ? itemPrice + Math.ceil(fee / 2) : itemPrice + fee;
      return formatPeerVnd(total, language);
    }
    return t('peerMarket.buyerTotalUndetermined', { price: formatPeerVnd(itemPrice, language) });
  };

  const refreshLiveState = async () => {
    const token = getAuthToken();
    if (!token || !live.offer_id) return;
    setBusyAction('refresh');
    setErrorMsg('');
    try {
      const res = await fetch(`/api/peer-market/offers/${encodeURIComponent(live.offer_id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.offer) {
        setLive((prev) => ({
          ...prev,
          status: json.offer.status,
          offered_price_vnd: json.offer.offered_price_vnd,
          shipping_fee_vnd: json.offer.shipping_fee_vnd,
          shipping_payer: json.offer.shipping_payer,
          delivery_method: json.offer.delivery_method,
          listing_status: json.listing?.status || prev.listing_status,
          title: json.listing?.title || prev.title,
          trade_id: json.trade?.id || prev.trade_id || null,
          trade_code: json.trade?.trade_code || prev.trade_code || null,
          trade_status: json.trade?.status || prev.trade_status || null,
        }));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOfferAction = async (action: 'accept' | 'reject' | 'withdraw') => {
    const token = getAuthToken();
    if (!token || !live.offer_id) return;
    setBusyAction(action);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/peer-market/offers/${encodeURIComponent(live.offer_id)}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        const codeKey = json?.error_code ? `peerMarket.errors.${json.error_code}` : '';
        const translated = codeKey ? t(codeKey) : '';
        setErrorMsg(translated && translated !== codeKey ? translated : json?.error || t('peerMarket.actionFailed'));
      } else {
        setLive((prev) => ({
          ...prev,
          status: json.offer?.status || (action === 'accept' ? 'ACCEPTED' : action === 'reject' ? 'REJECTED' : 'WITHDRAWN'),
          trade_id: json.trade?.id || prev.trade_id || null,
          trade_code: json.trade?.trade_code || prev.trade_code || null,
          trade_status: json.trade?.status || prev.trade_status || null,
        }));
        onUpdated?.();
      }
    } catch {
      setErrorMsg(t('peerMarket.actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const targetUrl = (() => {
    const prefix = `${getStorefrontLangPrefix(language)}/peer-market`;
    if (live.trade_id) return `${prefix}?trade=${encodeURIComponent(live.trade_id)}`;
    return `${prefix}?listing=${encodeURIComponent(live.listing_id)}`;
  })();

  const statusBadgeText = (() => {
    const k = `peerMarket.status.${effectiveStatus}`;
    const v = t(k);
    return v === k ? effectiveStatus : v;
  })();

  const payerLabel = (() => {
    const k = `peerMarket.shippingPayer.${shippingPayer}`;
    const v = t(k);
    return v === k ? shippingPayer : v;
  })();

  const deliveryLabel = (() => {
    const k = `peerMarket.deliveryMethod.${deliveryMethod}`;
    const v = t(k);
    return v === k ? deliveryMethod : v;
  })();

  return (
    <div
      className={`mb-2 p-2.5 rounded-xl border text-left whitespace-normal ${
        isOwn
          ? 'bg-black/20 border-white/25 text-white'
          : 'bg-emerald-50/70 dark:bg-slate-900 border-emerald-200 dark:border-emerald-700/60 text-slate-900 dark:text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold">
          <Handshake className="w-3.5 h-3.5 shrink-0" />
          <span>{t('peerMarket.chatCardBadge')}</span>
        </span>
        <div className="flex items-center gap-1">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
              effectiveStatus === 'COMPLETED' || effectiveStatus === 'ACCEPTED' || effectiveStatus === 'RESERVED'
                ? isOwn
                  ? 'bg-emerald-400/25 text-emerald-100'
                  : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                : effectiveStatus === 'DISPUTED' || effectiveStatus === 'REJECTED' || effectiveStatus === 'EXPIRED'
                  ? isOwn
                    ? 'bg-rose-400/25 text-rose-100'
                    : 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                  : isOwn
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
            }`}
          >
            {statusBadgeText}
          </span>
          <button
            type="button"
            onClick={refreshLiveState}
            disabled={busyAction !== null}
            title={t('peerMarket.refreshStatus')}
            aria-label={t('peerMarket.refreshStatus')}
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {live.title && <div className="font-semibold text-xs leading-snug mb-1.5 break-words">{live.title}</div>}

      <div className="space-y-0.5 text-[11px] opacity-95">
        <div className="flex items-center justify-between gap-2">
          <span>{t('peerMarket.itemPriceLabel')}:</span>
          <span className="font-bold">{formatPeerVnd(live.offered_price_vnd, language)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>{t('peerMarket.shippingFeeLabel')}:</span>
          <span className="font-medium text-right">
            {hasShippingFee ? formatPeerVnd(Number(live.shipping_fee_vnd), language) : t('peerMarket.shippingUndetermined')} ({payerLabel})
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>{t('peerMarket.platformFeeLabel')}:</span>
          <span className="font-bold">{formatPeerVnd(0, language)}</span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-current/15">
          <span>{t('peerMarket.buyerTotalLabel')}:</span>
          <span className="font-bold text-right">{computeBuyerTotalLabel()}</span>
        </div>
        <div className="text-[10px] opacity-80 pt-0.5">
          {deliveryLabel} · {t('peerMarket.selfArrangedShortNote')}
        </div>
      </div>

      {errorMsg && (
        <div className="mt-1.5 px-2 py-1 rounded bg-rose-500/15 border border-rose-400/40 text-[10px] font-medium">
          {errorMsg}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {canAcceptOrReject && (
          <>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleOfferAction('accept')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3 h-3" />
              <span>{t('peerMarket.acceptOfferBtn')}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleOfferAction('reject')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
            >
              <X className="w-3 h-3" />
              <span>{t('peerMarket.rejectOfferBtn')}</span>
            </button>
          </>
        )}
        {canWithdraw && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleOfferAction('withdraw')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
          >
            <X className="w-3 h-3" />
            <span>{t('peerMarket.withdrawOfferBtn')}</span>
          </button>
        )}
        <a
          href={targetUrl}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition ${
            isOwn
              ? 'bg-white/20 hover:bg-white/30 text-white'
              : 'bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 hover:text-white dark:text-emerald-300'
          }`}
        >
          <span>{live.trade_id ? t('peerMarket.openTradeBtn') : t('peerMarket.openListingBtn')}</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
};
