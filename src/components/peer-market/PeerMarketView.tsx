import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Handshake,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { formatPeerVnd } from './PeerOfferChatCard';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';

interface PeerMarketViewProps {
  currentUser: any | null;
  onOpenAuth: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onOpenChatConversation?: (conversationId: string) => void;
}

interface PublicConfigState {
  config: {
    enabled: boolean;
    allow_create: boolean;
    platform_fee_vnd: number;
    default_hold_hours: number;
    default_offer_ttl_hours: number;
  };
  viewer: {
    authenticated: boolean;
    can_create_listing: boolean;
    has_existing_trades: boolean;
    has_own_listings: boolean;
  };
}

function getBearerToken(): string {
  try {
    return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {
    return '';
  }
}

function buildAuthHeaders(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  const tok = getBearerToken();
  if (tok) h.Authorization = `Bearer ${tok}`;
  return h;
}

export const PeerMarketView: React.FC<PeerMarketViewProps> = ({
  currentUser,
  onOpenAuth,
  onShowToast,
  onOpenChatConversation,
}) => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const formDialogRef = useRef<HTMLDialogElement | null>(null);
  const offerDialogRef = useRef<HTMLDialogElement | null>(null);
  const reportDialogRef = useRef<HTMLDialogElement | null>(null);
  const formHeadingId = useId();
  const offerHeadingId = useId();
  const reportHeadingId = useId();

  const [tab, setTab] = useState<'browse' | 'my_listings' | 'my_trades'>('browse');
  const [configState, setConfigState] = useState<PublicConfigState | null>(null);
  const [loading, setLoading] = useState(true);
  const [listings, setListings] = useState<any[]>([]);
  const [myListings, setMyListings] = useState<any[]>([]);
  const [trades, setTrades] = useState<any[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [conditionFilter, setConditionFilter] = useState('');

  const [selectedListing, setSelectedListing] = useState<any | null>(null);
  const [selectedListingOffers, setSelectedListingOffers] = useState<any[]>([]);
  const [selectedTradeData, setSelectedTradeData] = useState<{ trade: any; events: any[]; reports: any[] } | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [meetingDraft, setMeetingDraft] = useState('');

  // Listing Create/Edit Form State
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formCondition, setFormCondition] = useState('GOOD');
  const [formArea, setFormArea] = useState('');
  const [formDelivery, setFormDelivery] = useState<string[]>(['MEETUP']);
  const [formDescription, setFormDescription] = useState('');
  const [formImages, setFormImages] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [formError, setFormError] = useState('');

  // Offer / Counter Form State
  const [offerMode, setOfferMode] = useState<'create' | 'counter'>('create');
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerDelivery, setOfferDelivery] = useState<'MEETUP' | 'SELF_SHIP'>('MEETUP');
  const [offerPayer, setOfferPayer] = useState<'MEETUP' | 'BUYER' | 'SELLER' | 'SPLIT'>('MEETUP');
  const [offerShipFee, setOfferShipFee] = useState('');
  const [offerHoldHours, setOfferHoldHours] = useState('24');
  const [offerNote, setOfferNote] = useState('');
  const [offerError, setOfferError] = useState('');

  // Report Form State
  const [reportReason, setReportReason] = useState('ITEM_MISMATCH');
  const [reportDetail, setReportDetail] = useState('');
  const [reportError, setReportError] = useState('');

  const translateErr = useCallback(
    (json: any): string => {
      const codeKey = json?.error_code ? `peerMarket.errors.${json.error_code}` : '';
      const localized = codeKey ? t(codeKey) : '';
      if (localized && localized !== codeKey) return localized;
      return json?.error || t('peerMarket.actionFailed');
    },
    [t]
  );

  const labelStatus = useCallback(
    (s: string) => {
      const k = `peerMarket.status.${String(s || '').toUpperCase()}`;
      const v = t(k);
      return v === k ? s : v;
    },
    [t]
  );

  const labelCondition = useCallback(
    (c: string) => {
      const k = `peerMarket.conditions.${String(c || '').toUpperCase()}`;
      const v = t(k);
      return v === k ? c : v;
    },
    [t]
  );

  const labelDelivery = useCallback(
    (d: string) => {
      const k = `peerMarket.deliveryMethod.${String(d || '').toUpperCase()}`;
      const v = t(k);
      return v === k ? d : v;
    },
    [t]
  );

  const labelPayer = useCallback(
    (p: string) => {
      const k = `peerMarket.shippingPayer.${String(p || '').toUpperCase()}`;
      const v = t(k);
      return v === k ? p : v;
    },
    [t]
  );

  const updateUrlQuery = (params: { listing?: string | null; trade?: string | null }) => {
    try {
      const u = new URL(window.location.href);
      if (params.listing) u.searchParams.set('listing', params.listing);
      else u.searchParams.delete('listing');
      if (params.trade) u.searchParams.set('trade', params.trade);
      else u.searchParams.delete('trade');
      window.history.replaceState({}, '', `${u.pathname}${u.search}`);
    } catch {}
  };

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/peer-market/config', { headers: buildAuthHeaders(false) });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setConfigState({ config: json.config, viewer: json.viewer });
      }
    } catch {}
  }, []);

  const loadListings = useCallback(async () => {
    const qs = new URLSearchParams();
    if (searchQ.trim()) qs.set('q', searchQ.trim());
    if (areaFilter.trim()) qs.set('area', areaFilter.trim());
    if (conditionFilter) qs.set('condition', conditionFilter);
    const res = await fetch(`/api/peer-market/listings?${qs.toString()}`, { headers: buildAuthHeaders(false) });
    const json: any = await res.json().catch(() => ({}));
    if (res.ok && json.success) setListings(json.listings || []);
  }, [searchQ, areaFilter, conditionFilter]);

  const loadMyListings = useCallback(async () => {
    if (!getBearerToken()) {
      setMyListings([]);
      return;
    }
    const res = await fetch('/api/peer-market/listings?mine=1', { headers: buildAuthHeaders(false) });
    const json: any = await res.json().catch(() => ({}));
    if (res.ok && json.success) setMyListings(json.listings || []);
  }, []);

  const loadMyTrades = useCallback(async () => {
    if (!getBearerToken()) {
      setTrades([]);
      return;
    }
    const res = await fetch('/api/peer-market/trades', { headers: buildAuthHeaders(false) });
    const json: any = await res.json().catch(() => ({}));
    if (res.ok && json.success) setTrades(json.trades || []);
  }, []);

  const openListingDetail = useCallback(async (listingId: string) => {
    setActionBusy('load-listing');
    try {
      const res = await fetch(`/api/peer-market/listings/${encodeURIComponent(listingId)}`, {
        headers: buildAuthHeaders(false),
      });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.listing) {
        setSelectedTradeData(null);
        setSelectedListing(json.listing);
        setSelectedListingOffers(json.offers || []);
        updateUrlQuery({ listing: listingId, trade: null });
      } else {
        onShowToast?.(t('peerMarket.actionFailed'), translateErr(json), 'error');
      }
    } finally {
      setActionBusy(null);
    }
  }, [onShowToast, t, translateErr]);

  const openTradeDetail = useCallback(async (tradeId: string) => {
    if (!getBearerToken()) {
      onOpenAuth();
      return;
    }
    setActionBusy('load-trade');
    try {
      const res = await fetch(`/api/peer-market/trades/${encodeURIComponent(tradeId)}`, {
        headers: buildAuthHeaders(false),
      });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.trade) {
        setSelectedListing(null);
        setSelectedTradeData({ trade: json.trade, events: json.events || [], reports: json.reports || [] });
        setMeetingDraft(json.trade.meeting_details_private || '');
        setTab('my_trades');
        updateUrlQuery({ trade: tradeId, listing: null });
      } else {
        onShowToast?.(t('peerMarket.actionFailed'), translateErr(json), 'error');
      }
    } finally {
      setActionBusy(null);
    }
  }, [onOpenAuth, onShowToast, t, translateErr]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadConfig(), loadListings(), loadMyListings(), loadMyTrades()]);
    } finally {
      setLoading(false);
    }
  }, [loadConfig, loadListings, loadMyListings, loadMyTrades]);

  useEffect(() => {
    refreshAll().then(() => {
      try {
        const u = new URL(window.location.href);
        const qTrade = u.searchParams.get('trade');
        const qListing = u.searchParams.get('listing');
        if (qTrade) openTradeDetail(qTrade);
        else if (qListing) openListingDetail(qListing);
      } catch {}
    });
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCreateFormModal = (existing?: any) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setFormError('');
    setPreviewMode(false);
    if (existing) {
      setEditingListingId(existing.id);
      setFormTitle(existing.title || '');
      setFormPrice(String(existing.price_vnd || ''));
      setFormCondition(existing.condition_code || 'GOOD');
      setFormArea(existing.area_label || '');
      setFormDelivery(Array.isArray(existing.delivery_options) && existing.delivery_options.length ? existing.delivery_options : ['MEETUP']);
      setFormDescription(existing.description || '');
      setFormImages(Array.isArray(existing.images) ? existing.images : []);
    } else {
      setEditingListingId(null);
      setFormTitle('');
      setFormPrice('');
      setFormCondition('GOOD');
      setFormArea('');
      setFormDelivery(['MEETUP']);
      setFormDescription('');
      setFormImages([]);
    }
    formDialogRef.current?.showModal();
  };

  const closeDialogSafe = (ref: React.RefObject<HTMLDialogElement | null>) => {
    if (ref.current) {
      ref.current.returnValue = '';
      if (ref.current.open) ref.current.close();
    }
  };

  const handleUploadImageFile = async (file: File) => {
    if (formImages.length >= 6) return;
    setUploadingImg(true);
    setFormError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/peer-market/media/upload', {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ data_url: dataUrl }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !json.url) {
        setFormError(translateErr(json));
      } else {
        setFormImages((prev) => Array.from(new Set([...prev, json.url])).slice(0, 6));
      }
    } catch {
      setFormError(t('peerMarket.actionFailed'));
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSubmitListing = async (targetStatus: 'DRAFT' | 'ACTIVE') => {
    setFormError('');
    const trimmedPrice = formPrice.trim();
    if (!/^\d+$/.test(trimmedPrice) || Number(trimmedPrice) < 1000 || Number(trimmedPrice) > 500000000) {
      setFormError(t('peerMarket.fieldPriceError'));
      return;
    }
    if (formTitle.trim().length < 4) {
      setFormError(t('peerMarket.fieldTitleError'));
      return;
    }
    if (formArea.trim().length < 2) {
      setFormError(t('peerMarket.fieldAreaError'));
      return;
    }
    setActionBusy('save-listing');
    try {
      const payload = {
        title: formTitle.trim(),
        price_vnd: Number(trimmedPrice),
        condition_code: formCondition,
        area_label: formArea.trim(),
        delivery_options: formDelivery,
        description: formDescription.trim(),
        images: formImages,
        status: targetStatus,
      };
      const url = editingListingId
        ? `/api/peer-market/listings/${encodeURIComponent(editingListingId)}`
        : '/api/peer-market/listings';
      const res = await fetch(url, {
        method: editingListingId ? 'PATCH' : 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setFormError(translateErr(json));
      } else {
        closeDialogSafe(formDialogRef);
        onShowToast?.(t('peerMarket.actionSuccess'), json.listing?.title || '', 'success');
        await Promise.all([loadListings(), loadMyListings()]);
        if (json.listing?.id) {
          setSelectedListing(json.listing);
          setSelectedListingOffers(json.offers || []);
        }
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleToggleListingStatus = async (listing: any, nextStatus: 'ACTIVE' | 'HIDDEN') => {
    setActionBusy(`status-${listing.id}`);
    try {
      const res = await fetch(`/api/peer-market/listings/${encodeURIComponent(listing.id)}`, {
        method: 'PATCH',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ status: nextStatus }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onShowToast?.(t('peerMarket.actionFailed'), translateErr(json), 'error');
      } else {
        onShowToast?.(t('peerMarket.actionSuccess'), labelStatus(nextStatus), 'success');
        await Promise.all([loadListings(), loadMyListings()]);
        if (selectedListing?.id === listing.id && json.listing) {
          setSelectedListing(json.listing);
        }
      }
    } finally {
      setActionBusy(null);
    }
  };

  const openOfferModal = (mode: 'create' | 'counter', offerObj?: any) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setOfferError('');
    setOfferMode(mode);
    setCounterOfferId(mode === 'counter' && offerObj ? offerObj.id : null);
    setOfferPrice(
      mode === 'counter' && offerObj
        ? String(offerObj.offered_price_vnd || '')
        : String(selectedListing?.price_vnd || '')
    );
    const defaultDeliv =
      mode === 'counter' && offerObj?.delivery_method
        ? offerObj.delivery_method
        : selectedListing?.delivery_options?.[0] === 'SELF_SHIP'
          ? 'SELF_SHIP'
          : 'MEETUP';
    setOfferDelivery(defaultDeliv);
    setOfferPayer(
      mode === 'counter' && offerObj?.shipping_payer
        ? offerObj.shipping_payer
        : defaultDeliv === 'MEETUP'
          ? 'MEETUP'
          : 'BUYER'
    );
    setOfferShipFee(
      mode === 'counter' && offerObj?.shipping_fee_vnd !== null && offerObj?.shipping_fee_vnd !== undefined
        ? String(offerObj.shipping_fee_vnd)
        : ''
    );
    setOfferHoldHours(String(configState?.config.default_hold_hours || 24));
    setOfferNote('');
    offerDialogRef.current?.showModal();
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfferError('');
    const pTrim = offerPrice.trim();
    if (!/^\d+$/.test(pTrim) || Number(pTrim) < 1000 || Number(pTrim) > 500000000) {
      setOfferError(t('peerMarket.fieldPriceError'));
      return;
    }
    const feeTrim = offerShipFee.trim();
    if (feeTrim && !/^\d+$/.test(feeTrim)) {
      setOfferError(t('peerMarket.errors.INVALID_SHIPPING_FEE_VND'));
      return;
    }

    setActionBusy('submit-offer');
    try {
      const payload = {
        offered_price_vnd: Number(pTrim),
        delivery_method: offerDelivery,
        shipping_payer: offerPayer,
        shipping_fee_vnd: feeTrim ? Number(feeTrim) : null,
        hold_hours: Number(offerHoldHours) || 24,
        note: offerNote.trim() || undefined,
      };
      const url =
        offerMode === 'counter' && counterOfferId
          ? `/api/peer-market/offers/${encodeURIComponent(counterOfferId)}/counter`
          : `/api/peer-market/listings/${encodeURIComponent(selectedListing.id)}/offers`;
      const res = await fetch(url, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setOfferError(translateErr(json));
      } else {
        closeDialogSafe(offerDialogRef);
        onShowToast?.(t('peerMarket.actionSuccess'), '', 'success');
        if (selectedListing?.id) await openListingDetail(selectedListing.id);
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleOfferAction = async (offerId: string, action: 'accept' | 'reject' | 'withdraw') => {
    setActionBusy(`${action}-${offerId}`);
    try {
      const res = await fetch(`/api/peer-market/offers/${encodeURIComponent(offerId)}/${action}`, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({}),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onShowToast?.(t('peerMarket.actionFailed'), translateErr(json), 'error');
      } else {
        onShowToast?.(t('peerMarket.actionSuccess'), '', 'success');
        await Promise.all([loadListings(), loadMyListings(), loadMyTrades()]);
        if (action === 'accept' && json.trade?.id) {
          await openTradeDetail(json.trade.id);
        } else if (selectedListing?.id) {
          await openListingDetail(selectedListing.id);
        }
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleTradeAction = async (
    tradeId: string,
    action: 'confirm_delivery' | 'confirm_receipt' | 'cancel' | 'update_meeting' | 'resend_card',
    extraBody: Record<string, any> = {}
  ) => {
    setActionBusy(`${action}-${tradeId}`);
    try {
      const res = await fetch(`/api/peer-market/trades/${encodeURIComponent(tradeId)}/${action}`, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(extraBody),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onShowToast?.(t('peerMarket.actionFailed'), translateErr(json), 'error');
      } else {
        onShowToast?.(
          action === 'resend_card' ? t('peerMarket.cardResentToast') : t('peerMarket.actionSuccess'),
          '',
          'success'
        );
        if (json.trade) {
          setSelectedTradeData({ trade: json.trade, events: json.events || [], reports: json.reports || [] });
          setMeetingDraft(json.trade.meeting_details_private || '');
        }
        await Promise.all([loadMyTrades(), loadListings(), loadMyListings()]);
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTradeData?.trade?.id) return;
    setReportError('');
    if (reportDetail.trim().length < 5) {
      setReportError(t('peerMarket.fieldReportDetail'));
      return;
    }
    setActionBusy('submit-report');
    try {
      const res = await fetch(`/api/peer-market/trades/${encodeURIComponent(selectedTradeData.trade.id)}/report`, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({
          reason_code: reportReason,
          reason_detail: reportDetail.trim(),
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setReportError(translateErr(json));
      } else {
        closeDialogSafe(reportDialogRef);
        setReportDetail('');
        onShowToast?.(t('peerMarket.actionSuccess'), '', 'success');
        if (json.trade) {
          setSelectedTradeData({ trade: json.trade, events: json.events || [], reports: json.reports || [] });
        }
        await loadMyTrades();
      }
    } finally {
      setActionBusy(null);
    }
  };

  const renderTotalsBreakdown = (totals: any) => {
    if (!totals) return null;
    const hasFee = totals.shipping_fee_vnd !== null && totals.shipping_fee_vnd !== undefined;
    return (
      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 space-y-1.5 text-xs">
        <div className="flex justify-between gap-2">
          <span className="text-slate-600 dark:text-slate-300">{t('peerMarket.itemPriceLabel')}</span>
          <span className="font-bold text-slate-900 dark:text-white">{formatPeerVnd(totals.item_price_vnd, language)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-600 dark:text-slate-300">{t('peerMarket.shippingFeeLabel')}</span>
          <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
            {hasFee ? formatPeerVnd(totals.shipping_fee_vnd, language) : t('peerMarket.shippingUndetermined')} ·{' '}
            {labelPayer(totals.shipping_payer)}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-600 dark:text-slate-300">{t('peerMarket.platformFeeLabel')}</span>
          <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{formatPeerVnd(0, language)}</span>
        </div>
        <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
          <span className="font-semibold text-slate-700 dark:text-slate-200">{t('peerMarket.buyerTotalLabel')}</span>
          <span className="font-extrabold text-sm text-[#ee4d2d] dark:text-orange-400 text-right">
            {totals.buyer_total_is_determined
              ? formatPeerVnd(totals.buyer_total_vnd, language)
              : t('peerMarket.buyerTotalUndetermined', { price: formatPeerVnd(totals.item_price_vnd, language) })}
          </span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 leading-relaxed">
          {t('peerMarket.selfArrangedNote')}
        </p>
      </div>
    );
  };

  const canCreate = Boolean(configState?.viewer.can_create_listing);
  const pilotEnabled = Boolean(configState?.config.enabled);
  const createPaused = Boolean(configState && (!configState.config.enabled || !configState.config.allow_create));

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-4">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white p-4 sm:p-5 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold">
              <Handshake className="w-3.5 h-3.5" />
              <span>{t('peerMarket.navBadge')}</span>
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold">{t('peerMarket.title')}</h1>
            <p className="text-xs sm:text-sm text-emerald-50 max-w-3xl leading-relaxed">
              {t('peerMarket.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={refreshAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('peerMarket.refreshBtn')}</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => openCreateFormModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-emerald-700 hover:bg-emerald-50 text-xs font-extrabold shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('peerMarket.createListingBtn')}</span>
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 px-3 py-2 rounded-xl bg-black/15 text-[11px] sm:text-xs text-emerald-50 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('peerMarket.zeroFeeBanner')}</span>
        </div>
      </div>

      {/* Pilot Paused Banner */}
      {createPaused && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('peerMarket.pilotPausedBanner')}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {(['browse', 'my_listings', 'my_trades'] as const).map((tabKey) => {
          const active = tab === tabKey && !selectedListing && !selectedTradeData;
          const label =
            tabKey === 'browse'
              ? t('peerMarket.tabBrowse')
              : tabKey === 'my_listings'
                ? `${t('peerMarket.tabMyListings')} (${myListings.length})`
                : `${t('peerMarket.tabMyTrades')} (${trades.length})`;
          return (
            <button
              key={tabKey}
              type="button"
              onClick={() => {
                setSelectedListing(null);
                setSelectedTradeData(null);
                updateUrlQuery({ listing: null, trade: null });
                setTab(tabKey);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* DETAIL VIEW: TRADE */}
      {selectedTradeData && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setSelectedTradeData(null);
              updateUrlQuery({ trade: null });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-600 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t('peerMarket.backToList')}</span>
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-slate-500">
                    {t('peerMarket.tradeCodeLabel')}: {selectedTradeData.trade.trade_code}
                  </div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    {selectedTradeData.trade.item_title_snapshot}
                  </h2>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
                  {labelStatus(selectedTradeData.trade.status)}
                </span>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                  {t('peerMarket.immutableTermsTitle')}
                </h3>
                {renderTotalsBreakdown(selectedTradeData.trade.totals)}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 text-xs text-slate-600 dark:text-slate-300">
                  <div>
                    <span className="font-semibold">{t('peerMarket.deliveryLabel')}:</span>{' '}
                    {labelDelivery(selectedTradeData.trade.delivery_method)}
                  </div>
                  <div>
                    <span className="font-semibold">{t('peerMarket.publicAreaLabel')}:</span>{' '}
                    {selectedTradeData.trade.item_area_snapshot}
                  </div>
                  <div>
                    <span className="font-semibold">{t('peerMarket.lockedAtLabel')}:</span>{' '}
                    {new Date(selectedTradeData.trade.locked_at).toLocaleString(localeTag)}
                  </div>
                  <div>
                    <span className="font-semibold">{t('peerMarket.holdExpiresLabel')}:</span>{' '}
                    {new Date(selectedTradeData.trade.hold_expires_at).toLocaleString(localeTag)}
                  </div>
                </div>
              </div>

              {/* Private meeting details */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{t('peerMarket.privateMeetingTitle')}</span>
                </h3>
                <textarea
                  value={meetingDraft}
                  onChange={(e) => setMeetingDraft(e.target.value)}
                  disabled={selectedTradeData.trade.status !== 'RESERVED'}
                  rows={2}
                  placeholder={t('peerMarket.privateMeetingPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white disabled:opacity-60"
                />
                {selectedTradeData.trade.status === 'RESERVED' && (
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      handleTradeAction(selectedTradeData.trade.id, 'update_meeting', {
                        meeting_details_private: meetingDraft,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {t('peerMarket.saveMeetingBtn')}
                  </button>
                )}
              </div>

              {/* Two-way confirmations */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {t('peerMarket.confirmationsTitle')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 flex items-center gap-2">
                    {selectedTradeData.trade.seller_confirmed_delivered_at ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <div>
                      <div className="font-bold">
                        {selectedTradeData.trade.seller_confirmed_delivered_at
                          ? t('peerMarket.sellerConfirmedLabel')
                          : t('peerMarket.sellerPendingLabel')}
                      </div>
                      {selectedTradeData.trade.seller_confirmed_delivered_at && (
                        <div className="text-[10px] text-slate-500">
                          {new Date(selectedTradeData.trade.seller_confirmed_delivered_at).toLocaleString(localeTag)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 flex items-center gap-2">
                    {selectedTradeData.trade.buyer_confirmed_received_at ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <div>
                      <div className="font-bold">
                        {selectedTradeData.trade.buyer_confirmed_received_at
                          ? t('peerMarket.buyerConfirmedLabel')
                          : t('peerMarket.buyerPendingLabel')}
                      </div>
                      {selectedTradeData.trade.buyer_confirmed_received_at && (
                        <div className="text-[10px] text-slate-500">
                          {new Date(selectedTradeData.trade.buyer_confirmed_received_at).toLocaleString(localeTag)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('peerMarket.bothRequiredHint')}</p>

                <div className="flex flex-wrap gap-2 pt-1">
                  {selectedTradeData.trade.status === 'RESERVED' &&
                    selectedTradeData.trade.my_role === 'SELLER' &&
                    !selectedTradeData.trade.seller_confirmed_delivered_at && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => handleTradeAction(selectedTradeData.trade.id, 'confirm_delivery')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('peerMarket.confirmDeliveryBtn')}</span>
                      </button>
                    )}
                  {selectedTradeData.trade.status === 'RESERVED' &&
                    selectedTradeData.trade.my_role === 'BUYER' &&
                    !selectedTradeData.trade.buyer_confirmed_received_at && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => handleTradeAction(selectedTradeData.trade.id, 'confirm_receipt')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('peerMarket.confirmReceiptBtn')}</span>
                      </button>
                    )}
                  {selectedTradeData.trade.status === 'RESERVED' &&
                    !selectedTradeData.trade.seller_confirmed_delivered_at &&
                    !selectedTradeData.trade.buyer_confirmed_received_at && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => handleTradeAction(selectedTradeData.trade.id, 'cancel')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{t('peerMarket.cancelTradeBtn')}</span>
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => handleTradeAction(selectedTradeData.trade.id, 'resend_card')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-xs font-bold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t('peerMarket.resendChatCardBtn')}</span>
                  </button>
                  {onOpenChatConversation && selectedTradeData.trade.conversation_id && (
                    <button
                      type="button"
                      onClick={() => onOpenChatConversation(selectedTradeData.trade.conversation_id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{t('messaging.navLabel')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReportError('');
                      reportDialogRef.current?.showModal();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{t('peerMarket.reportIncidentBtn')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Events & Reports */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-3">
                  {t('peerMarket.eventsTitle')}
                </h3>
                <ol className="space-y-2 text-xs">
                  {selectedTradeData.events.map((ev) => (
                    <li key={ev.id} className="border-l-2 border-emerald-500/50 pl-2.5 py-0.5">
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        {ev.event_type} · {ev.actor_role}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(ev.created_at).toLocaleString(localeTag)}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              {selectedTradeData.reports.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/60 p-4 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                    {t('peerMarket.reportsTitle')}
                  </h3>
                  {selectedTradeData.reports.map((rep) => (
                    <div key={rep.id} className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>{t(`peerMarket.reportReasons.${rep.reason_code}`)}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900 text-rose-800 dark:text-rose-200">
                          {t(`peerMarket.reportStatuses.${rep.status}`)}
                        </span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 break-words">{rep.reason_detail}</p>
                      {rep.admin_resolution && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium pt-1 border-t border-rose-200/60">
                          {rep.admin_resolution} ({rep.resolved_by_name || 'Admin'})
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DETAIL VIEW: LISTING */}
      {!selectedTradeData && selectedListing && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setSelectedListing(null);
              updateUrlQuery({ listing: null });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-600 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t('peerMarket.backToList')}</span>
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
              {selectedListing.images?.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selectedListing.images.map((img: string, idx: number) => (
                    <img
                      key={idx}
                      src={sanitizeImageUrl(img)}
                      alt={selectedListing.title}
                      className="w-full h-40 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                  ))}
                </div>
              ) : (
                <div className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                  <Package className="w-10 h-10" />
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white break-words">
                  {selectedListing.title}
                </h2>
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
                  {labelStatus(selectedListing.status)}
                </span>
              </div>

              {renderTotalsBreakdown({
                item_price_vnd: selectedListing.price_vnd,
                platform_fee_vnd: 0,
                shipping_fee_vnd: selectedListing.delivery_options?.includes('SELF_SHIP') ? null : 0,
                shipping_payer: selectedListing.delivery_options?.includes('SELF_SHIP') ? 'BUYER' : 'MEETUP',
                buyer_total_vnd: selectedListing.delivery_options?.includes('SELF_SHIP') ? null : selectedListing.price_vnd,
                buyer_total_is_determined: !selectedListing.delivery_options?.includes('SELF_SHIP'),
              })}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">{t('peerMarket.conditionLabel')}</div>
                  <div className="font-bold mt-0.5">{labelCondition(selectedListing.condition_code)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">{t('peerMarket.publicAreaLabel')}</div>
                  <div className="font-bold mt-0.5">{selectedListing.area_label}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500">{t('peerMarket.deliveryLabel')}</div>
                  <div className="font-bold mt-0.5">
                    {(selectedListing.delivery_options || []).map((d: string) => labelDelivery(d)).join(', ')}
                  </div>
                </div>
              </div>

              {selectedListing.description && (
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {selectedListing.description}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                {!selectedListing.is_owner && selectedListing.status === 'ACTIVE' && (
                  <button
                    type="button"
                    disabled={createPaused}
                    onClick={() => openOfferModal('create')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>{t('peerMarket.makeOfferBtn')}</span>
                  </button>
                )}
                {selectedListing.is_owner && ['DRAFT', 'ACTIVE', 'HIDDEN'].includes(selectedListing.status) && (
                  <>
                    <button
                      type="button"
                      onClick={() => openCreateFormModal(selectedListing)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{t('peerMarket.editListingBtn')}</span>
                    </button>
                    {selectedListing.status !== 'ACTIVE' ? (
                      <button
                        type="button"
                        disabled={createPaused || actionBusy !== null}
                        onClick={() => handleToggleListingStatus(selectedListing, 'ACTIVE')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{t('peerMarket.publishListingBtn')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => handleToggleListingStatus(selectedListing, 'HIDDEN')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{t('peerMarket.hideListingBtn')}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Right Column: Seller Info & Offers on this Listing */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5 text-xs">
                <div className="text-slate-500">{t('peerMarket.sellerLabel')}</div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {selectedListing.seller_display_name}
                </div>
                <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {t('peerMarket.completedPeerCount', { count: selectedListing.seller_completed_peer_trades || 0 })}
                </div>
              </div>

              {selectedListingOffers.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    {t('peerMarket.chatCardBadge')} ({selectedListingOffers.length})
                  </h3>
                  {selectedListingOffers.map((off) => {
                    const isRecipient = currentUser && String(off.recipient_member_id) === String(currentUser.id);
                    const isSender = currentUser && String(off.sender_member_id) === String(currentUser.id);
                    return (
                      <div
                        key={off.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                            {formatPeerVnd(off.offered_price_vnd, language)}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                            {labelStatus(off.status)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {labelDelivery(off.delivery_method)} · {labelPayer(off.shipping_payer)}
                        </div>
                        {off.status === 'PENDING' && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {isRecipient && (
                              <>
                                <button
                                  type="button"
                                  disabled={actionBusy !== null}
                                  onClick={() => handleOfferAction(off.id, 'accept')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {t('peerMarket.acceptOfferBtn')}
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy !== null}
                                  onClick={() => openOfferModal('counter', off)}
                                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {t('peerMarket.counterOfferBtn')}
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy !== null}
                                  onClick={() => handleOfferAction(off.id, 'reject')}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {t('peerMarket.rejectOfferBtn')}
                                </button>
                              </>
                            )}
                            {isSender && (
                              <button
                                type="button"
                                disabled={actionBusy !== null}
                                onClick={() => handleOfferAction(off.id, 'withdraw')}
                                className="px-2.5 py-1 rounded-lg bg-slate-600 text-white text-[11px] font-bold cursor-pointer"
                              >
                                {t('peerMarket.withdrawOfferBtn')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: BROWSE PUBLIC LISTINGS */}
      {!selectedListing && !selectedTradeData && tab === 'browse' && (
        <div className="space-y-4">
          {!pilotEnabled && listings.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
              <Handshake className="w-9 h-9 mx-auto text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('peerMarket.pilotDisabledTitle')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('peerMarket.pilotDisabledDesc')}</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="sm:col-span-2 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadListings()}
                    placeholder={t('peerMarket.searchPlaceholder')}
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={areaFilter}
                  onChange={(e) => setAreaFilter(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadListings()}
                  placeholder={t('peerMarket.areaFilterPlaceholder')}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={conditionFilter}
                    onChange={(e) => setConditionFilter(e.target.value)}
                    aria-label={t('peerMarket.conditionLabel')}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="">{t('peerMarket.allConditions')}</option>
                    {(['LIKE_NEW', 'GOOD', 'FAIR', 'FOR_PARTS'] as const).map((c) => (
                      <option key={c} value={c}>
                        {labelCondition(c)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={loadListings}
                    className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {loading ? (
                <div className="p-10 text-center text-xs text-slate-500">{t('peerMarket.loading')}</div>
              ) : listings.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-xs text-slate-500">
                  {t('peerMarket.emptyListings')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {listings.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openListingDetail(item.id)}
                      className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 overflow-hidden shadow-sm transition cursor-pointer flex flex-col"
                    >
                      {item.images?.[0] ? (
                        <img
                          src={sanitizeImageUrl(item.images[0])}
                          alt={item.title}
                          className="w-full h-44 object-cover bg-slate-100 dark:bg-slate-800"
                        />
                      ) : (
                        <div className="w-full h-44 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                          <Package className="w-8 h-8" />
                        </div>
                      )}
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex items-center justify-between gap-1.5 mb-1">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                              {t('peerMarket.navBadge')}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              {labelCondition(item.condition_code)}
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">{item.title}</h3>
                        </div>
                        <div className="space-y-1">
                          <div className="text-base font-extrabold text-[#ee4d2d] dark:text-orange-400">
                            {formatPeerVnd(item.price_vnd, language)}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">{item.area_label}</span>
                            </span>
                            <span className="truncate max-w-[45%]">{item.seller_display_name}</span>
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB: MY LISTINGS */}
      {!selectedListing && !selectedTradeData && tab === 'my_listings' && (
        <div className="space-y-3">
          {!currentUser ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
              <h2 className="text-sm font-bold">{t('peerMarket.loginRequiredTitle')}</h2>
              <p className="text-xs text-slate-500">{t('peerMarket.loginRequiredDesc')}</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
              >
                {t('peerMarket.loginBtn')}
              </button>
            </div>
          ) : myListings.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              {t('peerMarket.emptyMyListings')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {myListings.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800">
                      {labelStatus(item.status)}
                    </span>
                    <span className="text-xs font-extrabold text-[#ee4d2d]">{formatPeerVnd(item.price_vnd, language)}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">{item.title}</div>
                  <div className="text-[11px] text-slate-500">{item.area_label}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openListingDetail(item.id)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {t('peerMarket.openListingBtn')}
                    </button>
                    {['DRAFT', 'ACTIVE', 'HIDDEN'].includes(item.status) && (
                      <button
                        type="button"
                        onClick={() => openCreateFormModal(item)}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                      >
                        {t('peerMarket.editListingBtn')}
                      </button>
                    )}
                    {item.active_trade_id && (
                      <button
                        type="button"
                        onClick={() => openTradeDetail(item.active_trade_id)}
                        className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
                      >
                        {t('peerMarket.openTradeBtn')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: MY TRADES */}
      {!selectedListing && !selectedTradeData && tab === 'my_trades' && (
        <div className="space-y-3">
          {!currentUser ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
              <h2 className="text-sm font-bold">{t('peerMarket.loginRequiredTitle')}</h2>
              <p className="text-xs text-slate-500">{t('peerMarket.loginRequiredDesc')}</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
              >
                {t('peerMarket.loginBtn')}
              </button>
            </div>
          ) : trades.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              {t('peerMarket.emptyTrades')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {trades.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => openTradeDetail(tr.id)}
                  className="w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono font-bold text-slate-500">{tr.trade_code}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold">
                        {labelStatus(tr.status)}
                      </span>
                      <span className="text-slate-500">
                        {tr.my_role === 'SELLER' ? t('peerMarket.sellerLabel') : t('peerMarket.buyerLabel')}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {tr.item_title_snapshot}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t('peerMarket.itemPriceLabel')}: <strong>{formatPeerVnd(tr.item_price_vnd, language)}</strong> ·{' '}
                      {t('peerMarket.platformFeeLabel')}: <strong className="text-emerald-600">{formatPeerVnd(0, language)}</strong>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shrink-0">
                    {t('peerMarket.openTradeBtn')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NATIVE <dialog> 1: CREATE / EDIT LISTING */}
      <dialog
        ref={formDialogRef}
        aria-labelledby={formHeadingId}
        onClose={() => {
          if (formDialogRef.current) formDialogRef.current.returnValue = '';
        }}
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 p-0 shadow-2xl"
      >
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h1 id={formHeadingId} className="text-base font-extrabold">
              {editingListingId ? t('peerMarket.formEditTitle') : t('peerMarket.formCreateTitle')}
            </h1>
            <button
              type="button"
              onClick={() => closeDialogSafe(formDialogRef)}
              aria-label={t('peerMarket.closeBtn')}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {previewMode ? (
            <div className="space-y-3 text-xs">
              <div className="text-base font-extrabold">{formTitle}</div>
              {renderTotalsBreakdown({
                item_price_vnd: Number(formPrice) || 0,
                platform_fee_vnd: 0,
                shipping_fee_vnd: formDelivery.includes('SELF_SHIP') ? null : 0,
                shipping_payer: formDelivery.includes('SELF_SHIP') ? 'BUYER' : 'MEETUP',
                buyer_total_vnd: formDelivery.includes('SELF_SHIP') ? null : Number(formPrice) || 0,
                buyer_total_is_determined: !formDelivery.includes('SELF_SHIP'),
              })}
              <div>
                <strong>{t('peerMarket.conditionLabel')}:</strong> {labelCondition(formCondition)} ·{' '}
                <strong>{t('peerMarket.publicAreaLabel')}:</strong> {formArea}
              </div>
              <p className="whitespace-pre-wrap text-slate-600 dark:text-slate-300">{formDescription}</p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPreviewMode(false)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                >
                  {t('peerMarket.backToEditBtn')}
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => handleSubmitListing('ACTIVE')}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"
                >
                  {t('peerMarket.publishListingBtn')}
                </button>
              </div>
            </div>
          ) : (
            <form className="peer-form space-y-3 text-xs" onSubmit={(e) => e.preventDefault()}>
              <div>
                <label htmlFor="peer-title" className="block font-bold mb-0.5">
                  {t('peerMarket.fieldTitle')}
                </label>
                <span className="block text-[11px] text-slate-500 mb-1">{t('peerMarket.fieldTitleHint')}</span>
                <input
                  id="peer-title"
                  type="text"
                  required
                  minLength={4}
                  maxLength={140}
                  autoFocus
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
                <div className="peer-field-error text-[11px] text-rose-600 mt-1">{t('peerMarket.fieldTitleError')}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="peer-price" className="block font-bold mb-0.5">
                    {t('peerMarket.fieldPrice')}
                  </label>
                  <span className="block text-[11px] text-slate-500 mb-1">{t('peerMarket.fieldPriceHint')}</span>
                  <input
                    id="peer-price"
                    type="number"
                    required
                    min={1000}
                    max={500000000}
                    step={1}
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                  <div className="peer-field-error text-[11px] text-rose-600 mt-1">{t('peerMarket.fieldPriceError')}</div>
                </div>
                <div>
                  <label htmlFor="peer-condition" className="block font-bold mb-0.5">
                    {t('peerMarket.fieldCondition')}
                  </label>
                  <span className="block text-[11px] text-transparent mb-1 select-none">.</span>
                  <select
                    id="peer-condition"
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {(['LIKE_NEW', 'GOOD', 'FAIR', 'FOR_PARTS'] as const).map((c) => (
                      <option key={c} value={c}>
                        {labelCondition(c)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="peer-area" className="block font-bold mb-0.5">
                  {t('peerMarket.fieldArea')}
                </label>
                <span className="block text-[11px] text-slate-500 mb-1">{t('peerMarket.fieldAreaHint')}</span>
                <input
                  id="peer-area"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={formArea}
                  onChange={(e) => setFormArea(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
                <div className="peer-field-error text-[11px] text-rose-600 mt-1">{t('peerMarket.fieldAreaError')}</div>
              </div>

              <div>
                <div className="font-bold mb-1">{t('peerMarket.fieldDeliveryOptions')}</div>
                <div className="flex flex-wrap gap-3">
                  {(['MEETUP', 'SELF_SHIP'] as const).map((opt) => (
                    <label key={opt} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formDelivery.includes(opt)}
                        onChange={(e) => {
                          setFormDelivery((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, opt]))
                              : prev.length > 1
                                ? prev.filter((x) => x !== opt)
                                : prev
                          );
                        }}
                      />
                      <span>{labelDelivery(opt)}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-bold mb-1">{t('peerMarket.fieldImages')}</div>
                <div className="flex flex-wrap items-center gap-2">
                  {formImages.map((img, i) => (
                    <div key={i} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-300">
                      <img src={sanitizeImageUrl(img)} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setFormImages((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label={t('peerMarket.cancelBtn')}
                        className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/60 text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {formImages.length < 6 && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-400 hover:border-emerald-500 cursor-pointer">
                      {uploadingImg ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                      <span>{uploadingImg ? t('peerMarket.uploadingImage') : t('peerMarket.uploadImageBtn')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={uploadingImg}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadImageFile(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="peer-desc" className="block font-bold mb-1">
                  {t('peerMarket.fieldDescription')}
                </label>
                <textarea
                  id="peer-desc"
                  rows={3}
                  maxLength={2000}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => closeDialogSafe(formDialogRef)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                >
                  {t('peerMarket.cancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode(true)}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer"
                >
                  {t('peerMarket.previewBtn')}
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => handleSubmitListing('DRAFT')}
                  className="px-3 py-2 rounded-xl bg-slate-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {t('peerMarket.saveDraftBtn')}
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => handleSubmitListing('ACTIVE')}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {editingListingId ? t('peerMarket.saveChangesBtn') : t('peerMarket.publishListingBtn')}
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>

      {/* NATIVE <dialog> 2: MAKE OFFER / COUNTER-OFFER */}
      <dialog
        ref={offerDialogRef}
        aria-labelledby={offerHeadingId}
        onClose={() => {
          if (offerDialogRef.current) offerDialogRef.current.returnValue = '';
        }}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 p-0 shadow-2xl"
      >
        <form className="peer-form p-4 sm:p-5 space-y-3 text-xs" onSubmit={handleSubmitOffer}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h1 id={offerHeadingId} className="text-base font-extrabold">
              {offerMode === 'counter' ? t('peerMarket.counterModalTitle') : t('peerMarket.offerModalTitle')}
            </h1>
            <button
              type="button"
              onClick={() => closeDialogSafe(offerDialogRef)}
              aria-label={t('peerMarket.closeBtn')}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label htmlFor="offer-price" className="block font-bold mb-0.5">
              {t('peerMarket.fieldOfferPrice')}
            </label>
            <span className="block text-[11px] text-slate-500 mb-1">{t('peerMarket.fieldPriceHint')}</span>
            <input
              id="offer-price"
              type="number"
              required
              min={1000}
              max={500000000}
              step={1}
              autoFocus
              value={offerPrice}
              onChange={(e) => setOfferPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="offer-delivery" className="block font-bold mb-1">
                {t('peerMarket.fieldDeliveryMethod')}
              </label>
              <select
                id="offer-delivery"
                value={offerDelivery}
                onChange={(e) => {
                  const v = e.target.value as 'MEETUP' | 'SELF_SHIP';
                  setOfferDelivery(v);
                  if (v === 'MEETUP') setOfferPayer('MEETUP');
                  else if (offerPayer === 'MEETUP') setOfferPayer('BUYER');
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="MEETUP">{labelDelivery('MEETUP')}</option>
                <option value="SELF_SHIP">{labelDelivery('SELF_SHIP')}</option>
              </select>
            </div>
            <div>
              <label htmlFor="offer-payer" className="block font-bold mb-1">
                {t('peerMarket.fieldShippingPayer')}
              </label>
              <select
                id="offer-payer"
                value={offerPayer}
                onChange={(e) => setOfferPayer(e.target.value as any)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                {(['MEETUP', 'BUYER', 'SELLER', 'SPLIT'] as const).map((p) => (
                  <option key={p} value={p}>
                    {labelPayer(p)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="offer-ship-fee" className="block font-bold mb-0.5">
                {t('peerMarket.fieldShippingFee')}
              </label>
              <span className="block text-[11px] text-slate-500 mb-1">{t('peerMarket.fieldShippingFeeHint')}</span>
              <input
                id="offer-ship-fee"
                type="number"
                min={0}
                max={50000000}
                step={1}
                value={offerShipFee}
                onChange={(e) => setOfferShipFee(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="offer-hold" className="block font-bold mb-0.5">
                {t('peerMarket.fieldHoldHours')}
              </label>
              <span className="block text-[11px] text-transparent mb-1 select-none">.</span>
              <input
                id="offer-hold"
                type="number"
                required
                min={1}
                max={168}
                step={1}
                value={offerHoldHours}
                onChange={(e) => setOfferHoldHours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label htmlFor="offer-note" className="block font-bold mb-1">
              {t('peerMarket.fieldOfferNote')}
            </label>
            <input
              id="offer-note"
              type="text"
              maxLength={400}
              value={offerNote}
              onChange={(e) => setOfferNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          {offerError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
              {offerError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => closeDialogSafe(offerDialogRef)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {t('peerMarket.cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={actionBusy !== null}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {t('peerMarket.submitOfferBtn')}
            </button>
          </div>
        </form>
      </dialog>

      {/* NATIVE <dialog> 3: REPORT INCIDENT */}
      <dialog
        ref={reportDialogRef}
        aria-labelledby={reportHeadingId}
        onClose={() => {
          if (reportDialogRef.current) reportDialogRef.current.returnValue = '';
        }}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 p-0 shadow-2xl"
      >
        <form className="peer-form p-4 sm:p-5 space-y-3 text-xs" onSubmit={handleSubmitReport}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h1 id={reportHeadingId} className="text-base font-extrabold text-rose-600 dark:text-rose-400">
              {t('peerMarket.reportModalTitle')}
            </h1>
            <button
              type="button"
              onClick={() => closeDialogSafe(reportDialogRef)}
              aria-label={t('peerMarket.closeBtn')}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label htmlFor="report-reason" className="block font-bold mb-1">
              {t('peerMarket.fieldReportReason')}
            </label>
            <select
              id="report-reason"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              {(['NO_SHOW', 'ITEM_MISMATCH', 'NOT_DELIVERED', 'PAYMENT_ISSUE', 'SUSPECTED_SCAM', 'OTHER'] as const).map((r) => (
                <option key={r} value={r}>
                  {t(`peerMarket.reportReasons.${r}`)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="report-detail" className="block font-bold mb-1">
              {t('peerMarket.fieldReportDetail')}
            </label>
            <textarea
              id="report-detail"
              required
              minLength={5}
              maxLength={1000}
              rows={3}
              value={reportDetail}
              onChange={(e) => setReportDetail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          {reportError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
              {reportError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              autoFocus
              onClick={() => closeDialogSafe(reportDialogRef)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {t('peerMarket.cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={actionBusy !== null}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {t('peerMarket.submitReportBtn')}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};

export default PeerMarketView;
