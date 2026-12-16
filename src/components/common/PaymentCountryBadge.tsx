import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2 } from 'lucide-react';
import { CountryFlagSvg } from './CountryFlagSvg';
import { useLanguage } from '../../context/LanguageContext';
import {
  formatPaymentCountryName,
  formatPaymentGatewayName,
  normalizePaymentCountryCode,
  tWithFallback,
} from '../../utils/paymentCountryClient';

export interface PaymentCountryBadgeProps {
  displayCountry?: string | null;
  countries?: string[];
  gateways?: string[];
  verified?: boolean;
  fulfillmentMode?: string | null;
  compact?: boolean;
  className?: string;
}

interface TooltipPosition {
  top: number;
  left: number;
  placement: 'bottom' | 'top';
}

export const PaymentCountryBadge: React.FC<PaymentCountryBadgeProps> = ({
  displayCountry,
  countries,
  gateways,
  verified = false,
  fulfillmentMode,
  compact = false,
  className = '',
}) => {
  const { t, language } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipPosition>({ top: 0, left: 0, placement: 'bottom' });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rawId = useId();
  const tooltipId = `payment-country-tip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const isExternalLink = String(fulfillmentMode || '').trim().toUpperCase() === 'EXTERNAL_LINK';
  const normalizedDisplay = useMemo(
    () => normalizePaymentCountryCode(displayCountry),
    [displayCountry]
  );

  const normalizedCountries = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const rawList = Array.isArray(countries) ? countries : [];
    for (const item of rawList) {
      const c = normalizePaymentCountryCode(item);
      if (c && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    if (normalizedDisplay && !seen.has(normalizedDisplay)) {
      out.unshift(normalizedDisplay);
    }
    return out;
  }, [countries, normalizedDisplay]);

  const normalizedGateways = useMemo(() => {
    const rawList = Array.isArray(gateways) ? gateways : [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const gw of rawList) {
      const label = formatPaymentGatewayName(gw, t);
      if (label && !seen.has(label)) {
        seen.add(label);
        out.push(label);
      }
    }
    return out;
  }, [gateways, t]);

  const cancelScheduledClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelScheduledClose();
    closeTimerRef.current = setTimeout(() => {
      setIsOpen(false);
      closeTimerRef.current = null;
    }, 140);
  }, [cancelScheduledClose]);

  const computeCoords = useCallback((): TooltipPosition => {
    const trig = triggerRef.current;
    if (!trig || typeof window === 'undefined') {
      return { top: 8, left: 8, placement: 'bottom' };
    }
    const rect = trig.getBoundingClientRect();
    const pad = 8;
    const tipWidth = Math.min(248, window.innerWidth - pad * 2);
    const tipHeight = tooltipRef.current?.offsetHeight || 112;
    let left = rect.left;
    if (left + tipWidth > window.innerWidth - pad) {
      left = window.innerWidth - tipWidth - pad;
    }
    left = Math.max(pad, left);

    const spaceBelow = window.innerHeight - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    if (spaceBelow < tipHeight + 6 && spaceAbove > spaceBelow) {
      return {
        top: Math.max(pad, Math.round(rect.top - tipHeight - 6)),
        left: Math.round(left),
        placement: 'top',
      };
    }
    return {
      top: Math.min(window.innerHeight - tipHeight - pad, Math.round(rect.bottom + 6)),
      left: Math.round(left),
      placement: 'bottom',
    };
  }, []);

  const openTooltip = useCallback(() => {
    cancelScheduledClose();
    setCoords(computeCoords());
    setIsOpen(true);
  }, [cancelScheduledClose, computeCoords]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const rafId = requestAnimationFrame(() => {
      setCoords(computeCoords());
    });
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        cancelScheduledClose();
        setIsOpen(false);
      }
    };
    const onPointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!tooltipRef.current || !tooltipRef.current.contains(target))
      ) {
        cancelScheduledClose();
        setIsOpen(false);
      }
    };
    const onViewportChange = () => {
      setCoords(computeCoords());
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
    window.addEventListener('resize', onViewportChange, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [isOpen, cancelScheduledClose, computeCoords]);

  if (isExternalLink || !normalizedDisplay) {
    return null;
  }

  const pillText =
    normalizedDisplay === 'GLOBAL'
      ? tWithFallback(t, 'paymentCountry.globalShort', 'Global')
      : normalizedDisplay;

  const fullDisplayCountryName = formatPaymentCountryName(normalizedDisplay, language, t);
  const supportedTitle = tWithFallback(
    t,
    'paymentCountry.supportedTitle',
    'Supported payment countries'
  );
  const verifiedText = tWithFallback(t, 'paymentCountry.verifiedGateway', 'Verified gateway');
  const gatewaysHeading = tWithFallback(t, 'paymentCountry.gatewaysLabel', 'Gateways');

  const tooltipNode =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            data-testid="payment-country-tooltip"
            onMouseEnter={cancelScheduledClose}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              zIndex: 120,
              maxWidth: 'min(248px, calc(100vw - 16px))',
            }}
            className="pointer-events-auto rounded-xl bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-xl backdrop-blur-sm p-2.5 text-[11px] space-y-2 text-left"
          >
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/80 dark:border-slate-700/80">
              <span className="font-bold text-slate-900 dark:text-white leading-tight">
                {supportedTitle}
              </span>
              {verified && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{verifiedText}</span>
                </span>
              )}
            </div>

            <ul className="flex flex-wrap gap-1">
              {normalizedCountries.map((code) => (
                <li
                  key={code}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 text-[10.5px] font-medium"
                >
                  <CountryFlagSvg code={code} size="xs" decorative />
                  <span>{formatPaymentCountryName(code, language, t)}</span>
                </li>
              ))}
            </ul>

            {normalizedGateways.length > 0 && (
              <div className="pt-1 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {gatewaysHeading}
                </div>
                <div className="flex flex-wrap gap-1">
                  {normalizedGateways.map((gwLabel) => (
                    <span
                      key={gwLabel}
                      className="px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-500/15 text-[#c53719] dark:text-orange-300 border border-orange-200/80 dark:border-orange-500/30 text-[10px] font-semibold"
                    >
                      {gwLabel}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <span className={`inline-flex items-center shrink-0 max-w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        data-testid="payment-country-badge"
        data-payment-country={normalizedDisplay}
        aria-label={`${supportedTitle}: ${fullDisplayCountryName}`}
        aria-describedby={isOpen ? tooltipId : undefined}
        onMouseEnter={openTooltip}
        onMouseLeave={scheduleClose}
        onFocus={openTooltip}
        onBlur={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          cancelScheduledClose();
          setCoords(computeCoords());
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation();
          } else if (e.key === 'Escape' && isOpen) {
            e.stopPropagation();
            cancelScheduledClose();
            setIsOpen(false);
          }
        }}
        className={`inline-flex items-center gap-1 shrink-0 max-w-full rounded-xs border bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d]/70 focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-1 transition-colors cursor-pointer ${
          compact
            ? 'px-1 py-0.5 text-[9px] leading-tight font-semibold'
            : 'px-2 py-0.5 text-[11px] leading-tight font-semibold rounded-md shadow-2xs'
        }`}
      >
        <CountryFlagSvg code={normalizedDisplay} size="xs" decorative />
        <span className="truncate">{pillText}</span>
      </button>
      {tooltipNode}
    </span>
  );
};

export default PaymentCountryBadge;
