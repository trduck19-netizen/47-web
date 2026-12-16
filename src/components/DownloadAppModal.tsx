import React, { useState, useEffect } from 'react';
import {
  X,
  Smartphone,
  Download,
  Share2,
  PlusSquare,
  QrCode,
  CheckCircle2,
  Zap,
  Bell,
  ShieldCheck,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import { pwaService } from '../services/pwaService';
import { useBrand } from '../context/BrandContext';
import { useLanguage } from '../context/LanguageContext';
import { useModalEscape } from '../hooks/useModalEscape';
import QRCode from 'qrcode';

interface DownloadAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DownloadAppModal: React.FC<DownloadAppModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { brand } = useBrand();
  const { t } = useLanguage();
  const [platform, setPlatform] = useState<'ios' | 'android' | 'desktop'>('android');
  const [canPromptPwa, setCanPromptPwa] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [installSuccess, setInstallSuccess] = useState(false);
  const [activeTab, setActiveTab] = useState<'pwa' | 'apk' | 'qr'>('pwa');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Mở tính năng tải APK chạy theo cơ chế Live WebView đồng bộ 100% thời gian thực
  const SHOW_APK_DOWNLOAD = true;

  useEffect(() => {
    if (!isOpen) return;
    const detected = pwaService.getPlatform();
    setPlatform(detected);
    setIsInstalled(pwaService.isInstalled());
    setCanPromptPwa(pwaService.canPromptInstall());

    if (detected === 'desktop') {
      setActiveTab('qr');
    } else {
      setActiveTab('pwa');
    }

    // Generate local QR Code with 0 external network requests
    const targetUrl = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
    QRCode.toDataURL(targetUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0B0D19',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => setQrDataUrl(url))
      .catch((err) => console.error('[QRCode error]', err));

    const unsub = pwaService.subscribe((can) => {
      setCanPromptPwa(can);
    });
    return unsub;
  }, [isOpen]);

  useModalEscape(isOpen, onClose);

  if (!isOpen) return null;

  const handleInstallPwa = async () => {
    const success = await pwaService.promptInstall();
    if (success) {
      setInstallSuccess(true);
      setTimeout(() => {
        onClose();
      }, 2500);
    }
  };

  const handleCopyLink = () => {
    const targetUrl = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
    navigator.clipboard?.writeText(targetUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-start justify-center p-3 sm:p-4 pt-20 sm:pt-[180px] bg-black/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-card/95 border border-border/90 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-5.5rem)] sm:max-h-[calc(100vh-192px)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow Header Banner */}
        <div className="relative p-5 sm:p-6 bg-gradient-to-r from-primary/20 via-purple-500/20 to-accent/20 border-b border-border/80 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary via-primary-hover to-accent flex items-center justify-center shadow-glow-primary shrink-0 overflow-hidden border border-white/20">
              <img
                src={brand.logoUrl || '/logo.webp'}
                alt={`${brand.brandName} App`}
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-foreground font-display">
                  {t('sfViewsExt.dlApp_title', { brandName: brand.brandName })}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  {t('sfViewsExt.common_free')}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('sfViewsExt.dlApp_subtitle')}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-foreground hover:bg-white/10 transition-colors cursor-pointer"
            aria-label={t('sfViewsExt.common_close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Value Badges */}
        <div className="grid grid-cols-3 gap-2 px-5 pt-4">
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-muted/60 border border-border/60 text-[11px] text-slate-300">
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-semibold truncate">{t('sfViewsExt.dlApp_badgeOneTap')}</span>
          </div>
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-muted/60 border border-border/60 text-[11px] text-slate-300">
            <Bell className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span className="font-semibold truncate">{t('sfViewsExt.dlApp_badgeCodeAlert')}</span>
          </div>
          <div className="flex items-center gap-1.5 p-2 rounded-xl bg-muted/60 border border-border/60 text-[11px] text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="font-semibold truncate">{t('sfViewsExt.dlApp_badgeLicensed')}</span>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="flex items-center gap-1.5 px-5 pt-4">
          <button
            type="button"
            onClick={() => setActiveTab('pwa')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'pwa'
                ? 'bg-primary text-white shadow-glow-primary'
                : 'bg-muted/50 text-slate-400 hover:text-foreground hover:bg-muted'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{t('sfViewsExt.dlApp_tabPwa')}</span>
          </button>

          {SHOW_APK_DOWNLOAD && (
            <button
              type="button"
              onClick={() => setActiveTab('apk')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'apk'
                  ? 'bg-primary text-white shadow-glow-primary'
                  : 'bg-muted/50 text-slate-400 hover:text-foreground hover:bg-muted'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('sfViewsExt.dlApp_tabApk')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('qr')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'qr'
                ? 'bg-primary text-white shadow-glow-primary'
                : 'bg-muted/50 text-slate-400 hover:text-foreground hover:bg-muted'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t('sfViewsExt.dlApp_tabQr')}</span>
          </button>
        </div>

        {/* Tab Content Area */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* TAB 1: PWA (Instant Install) */}
          {activeTab === 'pwa' && (
            <div className="space-y-4">
              {isInstalled ? (
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-400" />
                  <div className="text-xs">
                    <p className="font-bold">{t('sfViewsExt.dlApp_installedTitle')}</p>
                    <p className="text-slate-400 mt-0.5">
                      {t('sfViewsExt.dlApp_installedDesc', { brandName: brand.brandName })}
                    </p>
                  </div>
                </div>
              ) : installSuccess ? (
                <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center gap-3 animate-fade-in">
                  <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-400" />
                  <div className="text-xs">
                    <p className="font-bold">{t('sfViewsExt.dlApp_successTitle')}</p>
                    <p className="text-slate-300 mt-0.5">
                      {t('sfViewsExt.dlApp_successDesc', { brandName: brand.brandName })}
                    </p>
                  </div>
                </div>
              ) : platform === 'ios' ? (
                /* iOS Safari 2-Step Guide */
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-muted/60 border border-border/80 text-xs space-y-3">
                    <div className="flex items-center gap-2 text-primary-light font-bold">
                      <Smartphone className="w-4 h-4" />
                      <span>{t('sfViewsExt.dlApp_iosGuideTitle')}</span>
                    </div>

                    <div className="flex items-start gap-3 p-2.5 rounded-xl bg-card border border-border/60">
                      <div className="w-6 h-6 rounded-lg bg-primary/20 text-primary-light flex items-center justify-center font-bold text-xs shrink-0">
                        1
                      </div>
                      <div className="text-slate-300 text-xs">
                        <p className="font-semibold text-foreground">
                          {t('sfViewsExt.dlApp_iosStep1Title')}
                        </p>
                        <p className="text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <Share2 className="w-3.5 h-3.5 text-primary-light shrink-0" />
                          <span>{t('sfViewsExt.dlApp_iosStep1Desc')}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-2.5 rounded-xl bg-card border border-border/60">
                      <div className="w-6 h-6 rounded-lg bg-primary/20 text-primary-light flex items-center justify-center font-bold text-xs shrink-0">
                        2
                      </div>
                      <div className="text-slate-300 text-xs">
                        <p className="font-semibold text-foreground">
                          {t('sfViewsExt.dlApp_iosStep2Title')}
                        </p>
                        <p className="text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <PlusSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>{t('sfViewsExt.dlApp_iosStep2Desc')}</span>
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Android / Chrome One-Tap Install */
                <div className="space-y-3">
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-primary/10 via-card to-card border border-primary/30 text-center space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/20 text-primary-light flex items-center justify-center shadow-glow-primary">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-foreground">
                        {t('sfViewsExt.dlApp_pwaCardTitle')}
                      </h4>
                      <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                        {t('sfViewsExt.dlApp_pwaCardDesc')}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleInstallPwa}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-primary via-primary-hover to-accent text-white font-bold text-sm shadow-glow-primary hover:opacity-95 active:scale-98 transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Download className="w-4 h-4" />
                      <span>{canPromptPwa ? t('sfViewsExt.dlApp_pwaBtnOneTap') : t('sfViewsExt.dlApp_pwaBtnAddHome')}</span>
                    </button>
                  </div>

                  {!canPromptPwa && (
                    <div className="p-3 rounded-xl bg-muted/40 border border-border/60 text-[11px] text-slate-400 flex items-start gap-2">
                      <span className="text-amber-400">💡</span>
                      <span>
                        {t('sfViewsExt.dlApp_pwaManualHint')}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Direct APK Download (Tạm thời ẩn, kích hoạt lại khi bật SHOW_APK_DOWNLOAD) */}
          {SHOW_APK_DOWNLOAD && activeTab === 'apk' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-card border border-border text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shadow-sm">
                  <Download className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center justify-center gap-2">
                    <h4 className="font-bold text-sm text-foreground">
                      {t('sfViewsExt.dlApp_apkTitle')}
                    </h4>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-slate-400 border border-border">
                      v1.0.0
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {t('sfViewsExt.dlApp_apkMeta')}
                  </p>
                </div>

                <a
                  href="/download/pine-universal-mall.apk"
                  download="PineUniversalMall-v1.0.apk"
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-sm active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer no-underline"
                >
                  <Download className="w-4 h-4" />
                  <span>{t('sfViewsExt.dlApp_apkDownloadBtn')}</span>
                </a>

                {/* Instant PWA Shortcut Alternative */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('pwa')}
                    className="w-full py-2.5 px-3 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary-light border border-primary/30 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t('sfViewsExt.dlApp_apkRecommendPwa')}</span>
                  </button>
                </div>
              </div>

              {/* 3 Step APK Install Guide */}
              <div className="p-3.5 rounded-2xl bg-muted/50 border border-border/70 text-xs space-y-2">
                <span className="font-bold text-slate-300 block mb-1">
                  {t('sfViewsExt.dlApp_apkGuideTitle')}
                </span>
                <div className="space-y-1.5 text-slate-400 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-primary/20 text-primary-light flex items-center justify-center text-[10px] font-bold shrink-0">1</span>
                    <span>{t('sfViewsExt.dlApp_apkStep1')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-primary/20 text-primary-light flex items-center justify-center text-[10px] font-bold shrink-0">2</span>
                    <span>{t('sfViewsExt.dlApp_apkStep2')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-primary/20 text-primary-light flex items-center justify-center text-[10px] font-bold shrink-0">3</span>
                    <span>{t('sfViewsExt.dlApp_apkStep3', { brandName: brand.brandName })}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: QR Code (for Desktop users) */}
          {activeTab === 'qr' && (
            <div className="text-center space-y-3">
              <div className="p-3 bg-white rounded-2xl w-52 h-52 mx-auto flex items-center justify-center shadow-lg border-2 border-primary/40 relative">
                {qrDataUrl ? (
                  <div className="relative w-full h-full flex items-center justify-center">
                    <img
                      src={qrDataUrl}
                      alt={t('sfViewsExt.dlApp_qrAlt', { brandName: brand.brandName })}
                      className="w-full h-full object-contain"
                    />
                    {/* Micro Brand Badge in center of QR */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-10 h-10 rounded-xl bg-card p-1 shadow-md border border-border flex items-center justify-center">
                        <img
                          src={brand.logoUrl || '/logo.webp'}
                          alt={brand.brandName}
                          className="w-full h-full object-cover rounded-lg"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs font-medium">
                    {t('sfViewsExt.dlApp_qrGenerating')}
                  </div>
                )}
              </div>

              <div>
                <p className="text-xs font-bold text-foreground">
                  {t('sfViewsExt.dlApp_qrHeading')}
                </p>
                <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                  {t('sfViewsExt.dlApp_qrDesc')}
                </p>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/60 hover:bg-muted text-slate-300 hover:text-foreground text-[11px] font-semibold border border-border transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">{t('sfViewsExt.dlApp_linkCopied')}</span>
                    </>
                  ) : (
                    <>
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{t('sfViewsExt.dlApp_copyLinkBtn')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-muted/40 border-t border-border/80 flex items-center justify-between text-xs text-slate-400">
          <span className="flex items-center gap-1.5 text-[11px]">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{t('sfViewsExt.dlApp_safeBadge')}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-400 hover:text-foreground font-semibold px-3 py-1 rounded-lg hover:bg-muted transition-colors cursor-pointer"
          >
            {t('sfViewsExt.common_close')}
          </button>
        </div>
      </div>
    </div>
  );
};
